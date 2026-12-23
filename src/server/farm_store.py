"""Structured farm data. The SQLite schema is portable to Cloudflare D1."""
from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
import math
import re
import sqlite3
from pathlib import Path
import uuid

from .accounts import Problem, require

ROOT = Path(__file__).resolve().parents[2]
UNITS = {"acre", "bigha", "hectare"}
CATEGORIES = {"seed", "fertilizer", "tool", "produce", "other"}


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _owner(uid):
    require(isinstance(uid, str) and re.fullmatch(r"[0-9a-f]{64}", uid), "signed_out", 401)


def _camel(value):
    """New endpoints speak camelCase, matching the React client."""
    if isinstance(value, dict):
        return {re.sub(r"_([a-z])", lambda m: m.group(1).upper(), key): _camel(item)
                for key, item in value.items() if key != "uid"}
    if isinstance(value, list):
        return [_camel(item) for item in value]
    return value


def _text(value, *, limit, allow_empty=False):
    require(isinstance(value, str) and len(value) <= limit, "words")
    require(allow_empty or value.strip(), "words")
    require(not re.search(r"[\x00-\x1f\x7f\u2028\u2029]", value), "words")
    return value


class FarmStore:
    def __init__(self, path: Path, photo_root: Path):
        self.path = Path(path)
        self.photo_root = Path(photo_root)
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self.connection() as db:
            for name in ("0001_farm.sql", "0002_farm_extensions.sql", "0003_plot_records.sql"):
                db.executescript((ROOT / "migrations" / name).read_text(encoding="utf-8"))

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def profile(self, uid):
        _owner(uid)
        with self.connection() as db:
            row = db.execute("SELECT * FROM farm_profiles WHERE uid=?", (uid,)).fetchone()
        return dict(row) if row else {
            "uid": uid, "area_value": None, "area_unit": "acre", "area_words": "",
            "language": "bn", "gemini_allowed": 0, "updated_at": "",
        }

    def change_language(self, uid, language):
        """Changing the display language must not restore old consent or acreage data."""
        _owner(uid)
        require(isinstance(language, str) and language in {"bn", "en"}, "language")
        with self.connection() as db:
            db.execute(
                "INSERT INTO farm_profiles(uid,language,updated_at) VALUES(?,?,?) "
                "ON CONFLICT(uid) DO UPDATE SET language=excluded.language,updated_at=excluded.updated_at",
                (uid, language, _now()),
            )
        return self.profile(uid)

    def save_profile(self, uid, payload, *, on_area_change=None):
        _owner(uid)
        require(type(payload) is dict, "invalid")
        allowed = {"areaValue", "areaUnit", "areaWords", "language", "geminiAllowed"}
        require(set(payload) <= allowed, "invalid")
        value = payload.get("areaValue")
        if value in ("", None):
            value = None
        else:
            require(type(value) in (int, float) and 0 < value <= 100000, "area")
            value = float(value)
        unit = payload.get("areaUnit", "acre")
        require(isinstance(unit, str) and unit in UNITS, "area")
        words = _text(payload.get("areaWords", ""), limit=120, allow_empty=True)
        language = payload.get("language", "bn")
        require(isinstance(language, str) and language in {"bn", "en"}, "language")
        consent = payload.get("geminiAllowed", False)
        require(type(consent) is bool, "consent")
        old = self.profile(uid)
        previous = (old["area_value"], old["area_unit"], old["area_words"])
        changed = (previous != (value, unit, words)
                   and bool(previous[0] or previous[2] or value or words))
        # Do the fallible remote operation before persisting local changes. Keep the
        # item and its source pointer in the same SQLite transaction.
        source = on_area_change(value, unit, words) if changed and on_area_change else None
        with self.connection() as db:
            db.execute(
                "INSERT INTO farm_profiles(uid,area_value,area_unit,area_words,language,gemini_allowed,updated_at) "
                "VALUES(?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET "
                "area_value=excluded.area_value,area_unit=excluded.area_unit,area_words=excluded.area_words,"
                "language=excluded.language,gemini_allowed=excluded.gemini_allowed,updated_at=excluded.updated_at",
                (uid, value, unit, words, language, int(consent), _now()),
            )
            if source is not None:
                if words or value:
                    self._store_source(db, uid, "land-size", source)
                else:
                    db.execute("DELETE FROM farm_memory_sources WHERE uid=? AND item_key='land-size'", (uid,))
        return self.profile(uid)

    def memory_source(self, uid, item_key):
        _owner(uid)
        require(isinstance(item_key, str) and item_key, "invalid")
        with self.connection() as db:
            row = db.execute(
                "SELECT record,source FROM farm_memory_sources WHERE uid=? AND item_key=?",
                (uid, item_key),
            ).fetchone()
        return dict(row) if row else None

    def save_memory_source(self, uid, item_key, saved):
        _owner(uid)
        with self.connection() as db:
            self._store_source(db, uid, item_key, saved)

    @staticmethod
    def _store_source(db, uid, item_key, saved):
        require(isinstance(item_key, str) and item_key, "invalid")
        require(type(saved) is dict and isinstance(saved.get("record"), str)
                and isinstance(saved.get("source"), str), "invalid")
        db.execute(
            "INSERT INTO farm_memory_sources(uid,item_key,record,source) VALUES(?,?,?,?) "
            "ON CONFLICT(uid,item_key) DO UPDATE SET record=excluded.record,source=excluded.source",
            (uid, item_key, saved["record"], saved["source"]),
        )

    def delete_memory_source(self, uid, item_key):
        _owner(uid)
        with self.connection() as db:
            db.execute("DELETE FROM farm_memory_sources WHERE uid=? AND item_key=?",
                       (uid, item_key))

    def inventory(self, uid):
        _owner(uid)
        with self.connection() as db:
            rows = db.execute(
                "SELECT id,item,quantity,category,storage,statement,created_at,updated_at "
                "FROM inventory WHERE uid=? ORDER BY updated_at DESC",
                (uid,),
            ).fetchall()
        return [dict(row) for row in rows]

    def save_inventory(self, uid, payload, item_id=None, *, before_save=None):
        _owner(uid)
        require(type(payload) is dict, "invalid")
        require(set(payload) == {"item", "quantity", "category", "storage", "statement"}, "invalid")
        item = _text(payload["item"], limit=100)
        quantity = _text(payload["quantity"], limit=100, allow_empty=True)
        category = payload["category"]
        require(isinstance(category, str) and category in CATEGORIES, "category")
        storage = _text(payload["storage"], limit=160, allow_empty=True)
        statement = _text(payload["statement"], limit=300)
        now = _now()
        creating = item_id is None
        if creating:
            item_id = uuid.uuid4().hex
        else:
            require(isinstance(item_id, str) and re.fullmatch(r"[0-9a-f]{32}", item_id), "invalid")
            with self.connection() as db:
                old = db.execute("SELECT id,item,quantity,category,storage,statement,created_at,updated_at "
                                 "FROM inventory WHERE uid=? AND id=?", (uid, item_id)).fetchone()
            require(old, "inventory_not_found", 404)
            if all(old[k] == v for k, v in payload.items()) and self.memory_source(uid, "inventory-" + item_id):
                return dict(old)
        source = before_save(item_id, statement) if before_save else None
        with self.connection() as db:
            if creating:
                db.execute(
                    "INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?,?)",
                    (item_id, uid, item, quantity, category, storage, statement, now, now),
                )
            else:
                changed = db.execute(
                    "UPDATE inventory SET item=?,quantity=?,category=?,storage=?,statement=?,updated_at=? "
                    "WHERE id=? AND uid=? RETURNING id",
                    (item, quantity, category, storage, statement, now, item_id, uid),
                ).fetchone()
                require(changed is not None, "inventory_not_found", 404)
            if source is not None:
                self._store_source(db, uid, "inventory-" + item_id, source)
        return next(row for row in self.inventory(uid) if row["id"] == item_id)

    def delete_inventory(self, uid, item_id):
        _owner(uid)
        require(isinstance(item_id, str) and re.fullmatch(r"[0-9a-f]{32}", item_id), "invalid")
        with self.connection() as db:
            removed = db.execute("DELETE FROM inventory WHERE id=? AND uid=? RETURNING id",
                                 (item_id, uid)).fetchone()
            require(removed is not None, "inventory_not_found", 404)
            db.execute("DELETE FROM farm_memory_sources WHERE uid=? AND item_key=?",
                       (uid, "inventory-" + item_id))

    def save_photo(self, uid, *, slot, plot_name, crop, season, stage, caption, image_bytes, guess,
                   before_save=None):
        _owner(uid)
        require(type(slot) is int and 0 <= slot < 8, "field")
        caption = _text(caption, limit=300, allow_empty=True)
        photo_id = uuid.uuid4().hex
        folder = self.photo_root / uid
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        target = folder / f"{photo_id}.jpg"
        temporary = folder / f"{photo_id}.part"
        try:
            temporary.write_bytes(image_bytes)
            if caption and before_save:
                before_save(photo_id, caption)
            with self.connection() as db:
                db.execute(
                    "INSERT INTO crop_photos VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (photo_id, uid, slot, plot_name, crop, season, stage, caption,
                     guess["category"], guess["label"], guess["confidence"],
                     target.name, _now()),
                )
                temporary.replace(target)
        except Exception:
            temporary.unlink(missing_ok=True)
            target.unlink(missing_ok=True)
            raise
        return self.photo(uid, photo_id)

    def photos(self, uid, *, slot=None, season=None):
        _owner(uid)
        query = "SELECT * FROM crop_photos WHERE uid=?"
        params = [uid]
        if slot is not None:
            query += " AND plot_slot=?"
            params.append(slot)
        if season is not None:
            query += " AND season=?"
            params.append(season)
        query += " ORDER BY created_at DESC LIMIT 100"
        with self.connection() as db:
            return [dict(row) for row in db.execute(query, params).fetchall()]

    def photo(self, uid, photo_id):
        _owner(uid)
        require(isinstance(photo_id, str) and re.fullmatch(r"[0-9a-f]{32}", photo_id), "invalid")
        with self.connection() as db:
            row = db.execute("SELECT * FROM crop_photos WHERE id=? AND uid=?", (photo_id, uid)).fetchone()
        require(row is not None, "photo_not_found", 404)
        return dict(row)

    def photo_path(self, uid, photo_id):
        record = self.photo(uid, photo_id)
        path = (self.photo_root / uid / record["object_key"]).resolve()
        require(path.parent == (self.photo_root / uid).resolve() and path.is_file(), "photo_not_found", 404)
        return path

    # ---- Field geometry, soil cards, scans and agent tasks -----------------

    @staticmethod
    def _geometry(geometry):
        require(isinstance(geometry, list) and 3 <= len(geometry) <= 200, "geometry")
        points = []
        for point in geometry:
            require(isinstance(point, (list, tuple)) and len(point) == 2, "geometry")
            require(all(type(item) in (float, int) for item in point), "geometry")
            require(-90 <= point[0] <= 90 and -180 <= point[1] <= 180, "geometry")
            lat, lon = float(point[0]), float(point[1])
            points.append([round(lat, 7), round(lon, 7)])
        if points[0] == points[-1]:
            points.pop()
        require(len({tuple(p) for p in points}) == len(points) and len(points) >= 3, "geometry")
        # A field boundary must be a simple ring. Signed area alone accepts
        # asymmetric figure-eights. Compare exact integers at stored precision.
        ring = [(round(x * 10**7), round(y * 10**7)) for x, y in points]
        for axis in zip(*points):
            require(max(axis) - min(axis) <= 1, "geometry_extent")
        def side(a, b, c):
            return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])
        edges = list(zip(ring, ring[1:] + ring[:1]))
        for i, (a, b) in enumerate(edges):
            p = ring[i-1]
            require(side(p, a, b) or sum((p[k]-a[k])*(b[k]-a[k]) for k in (0, 1)) < 0,
                    "geometry_crossing")
            for j in range(i+2, len(edges)):
                if i == 0 and j == len(edges)-1:
                    continue
                c, d = edges[j]
                if any(max(a[k], b[k]) < min(c[k], d[k]) or
                       max(c[k], d[k]) < min(a[k], b[k]) for k in (0, 1)):
                    continue
                require(side(a,b,c) * side(a,b,d) > 0 or side(c,d,a) * side(c,d,b) > 0,
                        "geometry_crossing")
        require(0 < FarmStore._area_hectares(points) <= 100000, "geometry")
        return points

    @staticmethod
    def _area_hectares(points):
        # Equirectangular approximation, adequate for a field-scale demo.
        lat0 = sum(p[0] for p in points) / len(points)
        cos_lat = math.cos(math.radians(lat0))
        # Use a local origin so small plots don't lose precision to cancellation.
        y0, x0 = points[0]
        xy = [((x - x0) * 111320 * cos_lat, (y - y0) * 110540) for y, x in points]
        twice = 0.0
        for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]):
            twice += x1 * y2 - x2 * y1
        return round(abs(twice) / 2 / 10000, 4)

    def geometry(self, uid):
        _owner(uid)
        with self.connection() as db:
            rows = db.execute("SELECT * FROM field_geometries WHERE uid=?", (uid,)).fetchall()
        result = {}
        for row in rows:
            item = dict(row)
            item["geometry"] = json.loads(item["geometry"])
            result[item["slot"]] = _camel(item)
        return result

    def check_boundary(self, uid, slot, expected):
        # Called under the farmer lock, before any Geniffy or SQLite write.
        # Older API clients omit this precondition. "absent" is create-only.
        if expected is None:
            return
        with self.connection() as db:
            row = db.execute("SELECT updated_at FROM field_geometries WHERE uid=? AND slot=?",
                             (uid, slot)).fetchone()
        require(expected == (row[0] if row else "absent"), "map_changed", 409)

    def save_geometry(self, uid, slot, geometry):
        _owner(uid)
        require(type(slot) is int and 0 <= slot < 8, "field")
        points = self._geometry(geometry)
        lat = round(sum(p[0] for p in points) / len(points), 7)
        lon = round(sum(p[1] for p in points) / len(points), 7)
        area = self._area_hectares(points)
        # Boundary revisions must distinguish fast consecutive edits.
        now = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        with self.connection() as db:
            db.execute(
                "INSERT INTO field_geometries(uid,slot,geometry,center_lat,center_lon,area_ha,updated_at) "
                "VALUES(?,?,?,?,?,?,?) ON CONFLICT(uid,slot) DO UPDATE SET "
                "geometry=excluded.geometry,center_lat=excluded.center_lat,center_lon=excluded.center_lon,"
                "area_ha=excluded.area_ha,updated_at=excluded.updated_at",
                (uid, slot, json.dumps(points), lat, lon, area, now),
            )
        return {"slot": slot, "geometry": points, "centerLat": lat, "centerLon": lon,
                "areaHa": area, "updatedAt": now}

    def delete_geometry(self, uid, slot):
        _owner(uid)
        with self.connection() as db:
            db.execute("DELETE FROM field_geometries WHERE uid=? AND slot=?", (uid, slot))

    def soil(self, uid, slot=None):
        _owner(uid)
        query = "SELECT * FROM soil_profiles WHERE uid=?"
        params = [uid]
        if slot is not None:
            require(type(slot) is int and 0 <= slot < 8, "field")
            query += " AND slot=?"
            params.append(slot)
        with self.connection() as db:
            rows = db.execute(query, params).fetchall()
        result = {}
        for row in rows:
            item = dict(row)
            result[item["slot"]] = _camel(item)
        return result if slot is None else result.get(slot)

    def save_soil(self, uid, slot, card):
        _owner(uid)
        require(type(slot) is int and 0 <= slot < 8, "field")
        now = _now()
        with self.connection() as db:
            db.execute(
                "INSERT INTO soil_profiles(uid,slot,soil_type,color,texture,ph,drainage,organic_matter,"
                "moisture,notes,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) "
                "ON CONFLICT(uid,slot) DO UPDATE SET soil_type=excluded.soil_type,color=excluded.color,"
                "texture=excluded.texture,ph=excluded.ph,drainage=excluded.drainage,"
                "organic_matter=excluded.organic_matter,moisture=excluded.moisture,notes=excluded.notes,"
                "updated_at=excluded.updated_at",
                (uid, slot, card["soil_type"], card["color"], card["texture"], card["ph"],
                 card["drainage"], card["organic_matter"], card["moisture"], card["notes"], now),
            )
        return self.soil(uid, slot)

    def save_scan(self, uid, slot, *, object_key, result, note, crop_match):
        _owner(uid)
        require(type(slot) is int and 0 <= slot < 8, "field")
        photo_id = uuid.uuid4().hex
        top = result["predictions"][0]
        now = _now()
        with self.connection() as db:
            db.execute(
                "INSERT INTO crop_scans(id,uid,slot,object_key,top_label,top_confidence,crop_match,"
                "is_healthy,prediction,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (photo_id, uid, slot, object_key, top["label"], top["confidence"],
                 int(crop_match), int(top["healthy"]), json.dumps(result, ensure_ascii=False),
                 note, now),
            )
        return self.scan(uid, photo_id)

    def scan(self, uid, scan_id):
        _owner(uid)
        require(isinstance(scan_id, str) and re.fullmatch(r"[0-9a-f]{32}", scan_id), "invalid")
        with self.connection() as db:
            row = db.execute("SELECT * FROM crop_scans WHERE id=? AND uid=?", (scan_id, uid)).fetchone()
        require(row is not None, "scan_not_found", 404)
        return _camel(dict(row))

    def scans(self, uid, slot=None):
        _owner(uid)
        query = "SELECT * FROM crop_scans WHERE uid=?"
        params = [uid]
        if slot is not None:
            require(type(slot) is int and 0 <= slot < 8, "field")
            query += " AND slot=?"
            params.append(slot)
        query += " ORDER BY created_at DESC, rowid DESC LIMIT 60"
        with self.connection() as db:
            return [_camel(dict(row)) for row in db.execute(query, params).fetchall()]

    def save_task(self, uid, title, detail="", due="", slot=None, source="agent"):
        _owner(uid)
        title = _text(title, limit=200)
        detail = _text(detail, limit=500, allow_empty=True)
        due = _text(due, limit=40, allow_empty=True)
        if slot is not None:
            require(type(slot) is int and 0 <= slot < 8, "field")
        task_id = uuid.uuid4().hex
        now = _now()
        with self.connection() as db:
            db.execute(
                "INSERT INTO agent_tasks(id,uid,slot,title,detail,due,status,source,created_at) "
                "VALUES(?,?,?,?,?,?,'open',?,?)",
                (task_id, uid, slot, title, detail, due, source, now),
            )
        return next(row for row in self.tasks(uid, only_open=False) if row["id"] == task_id)

    def tasks(self, uid, only_open=True):
        _owner(uid)
        query = "SELECT * FROM agent_tasks WHERE uid=?"
        if only_open:
            query += " AND status='open'"
        query += " ORDER BY created_at DESC, rowid DESC LIMIT 60"
        with self.connection() as db:
            return [_camel(dict(row)) for row in db.execute(query, (uid,)).fetchall()]

    def finish_task(self, uid, task_id):
        _owner(uid)
        require(isinstance(task_id, str) and re.fullmatch(r"[0-9a-f]{32}", task_id), "invalid")
        with self.connection() as db:
            # Durable Object rowsWritten includes index changes. RETURNING
            # identifies the actual owned task even when indexes also change.
            changed = db.execute(
                "UPDATE agent_tasks SET status='done' WHERE id=? AND uid=? RETURNING id", (task_id, uid)
            ).fetchone()
        require(changed is not None, "task_not_found", 404)

    def plot_records(self, uid, slot, kind):
        _owner(uid)
        require(type(slot) is int and 0 <= slot < 8 and kind in ("fuel", "market"), "field")
        with self.connection() as db:
            rows = db.execute(
                "SELECT id, payload, created_at FROM plot_records WHERE uid=? AND slot=? AND kind=? "
                "ORDER BY created_at DESC, rowid DESC LIMIT 40", (uid, slot, kind)
            ).fetchall()
        return [{**json.loads(row["payload"]), "id": row["id"], "slot": slot,
                 "createdAt": row["created_at"]} for row in rows]

    def record_plot(self, uid, slot, kind, payload):
        _owner(uid)
        require(type(slot) is int and 0 <= slot < 8 and kind in ("fuel", "market"), "field")
        now, key = _now(), uuid.uuid4().hex
        with self.connection() as db:
            db.execute("INSERT INTO plot_records (id, uid, slot, kind, payload, created_at) VALUES(?,?,?,?,?,?)",
                       (key, uid, slot, kind, json.dumps(payload, ensure_ascii=False), now))
        return {**payload, "slot": slot, "createdAt": now, "id": key}

    def forget(self, uid):
        _owner(uid)
        folder = self.photo_root / uid
        with self.connection() as db:
            db.execute("DELETE FROM inventory WHERE uid=?", (uid,))
            db.execute("DELETE FROM crop_photos WHERE uid=?", (uid,))
            db.execute("DELETE FROM farm_profiles WHERE uid=?", (uid,))
            db.execute("DELETE FROM farm_memory_sources WHERE uid=?", (uid,))
            db.execute("DELETE FROM field_geometries WHERE uid=?", (uid,))
            db.execute("DELETE FROM soil_profiles WHERE uid=?", (uid,))
            db.execute("DELETE FROM crop_scans WHERE uid=?", (uid,))
            db.execute("DELETE FROM agent_tasks WHERE uid=?", (uid,))
            db.execute("DELETE FROM plot_records WHERE uid=?", (uid,))
        scans_root = Path(self.photo_root) / uid / "scans"
        if scans_root.is_dir():
            for path in scans_root.glob("*.jpg"):
                path.unlink()
            scans_root.rmdir()
        if folder.is_dir():
            for path in folder.glob("*.jpg"):
                path.unlink()
            folder.rmdir()
