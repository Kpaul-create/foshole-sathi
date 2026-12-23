"""Local test login. There are no request-supplied farmer IDs or phone numbers."""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo


def today():
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


class Problem(Exception):
    def __init__(self, key, status=422):
        self.key = key
        self.status = status
        super().__init__(key)


class ConsentTickets:
    def __init__(self):
        self.lock = threading.Lock()
        self.tickets = {}

    def issue(self):
        ticket = secrets.token_urlsafe(32)
        now = time.monotonic()
        with self.lock:
            self.tickets = {value: expiry for value, expiry in self.tickets.items() if expiry > now}
            self.tickets[ticket] = now + 120
        return ticket

    def consume(self, ticket):
        if not isinstance(ticket, str):
            return False
        with self.lock:
            expiry = self.tickets.pop(ticket, 0)
        return expiry > time.monotonic()


def require(condition, key="invalid", status=422):
    if not condition:
        raise Problem(key, status)


@dataclass
class Account:
    uid: str
    began: str = field(default_factory=lambda: today().isoformat())
    version: int = 0
    offset: int = 0
    active: int = 0
    storm: str = ""
    # Indexes, never the farmer's transcript. Same order as the Geniffy journal.
    index: list[dict] = field(default_factory=list)

    @property
    def day(self):
        return today() + timedelta(days=self.offset)

    @property
    def age(self):
        return (self.day - date.fromisoformat(self.began)).days


class Login:
    """A device login with optional one-time recovery. Use verified identities in production."""

    def __init__(self, folder: Path):
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path = folder / "accounts.sqlite3"
        self.locks = [threading.RLock() for _ in range(64)]
        self.gate = threading.Lock()
        self.failed = []
        with self.connection() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS settings(secret BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS accounts(
                uid TEXT PRIMARY KEY, state TEXT NOT NULL, recovery TEXT UNIQUE,
                recovery_expires INTEGER);
            CREATE TABLE IF NOT EXISTS pending_turns(
                uid TEXT PRIMARY KEY REFERENCES accounts(uid) ON DELETE CASCADE, operation TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS private_codes(
                uid TEXT PRIMARY KEY REFERENCES accounts(uid) ON DELETE CASCADE, digest TEXT UNIQUE NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions(
                token TEXT PRIMARY KEY, uid TEXT REFERENCES accounts(uid) ON DELETE CASCADE,
                expires INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS telegram_bindings(
                telegram_hash TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES accounts(uid) ON DELETE CASCADE,
                pending TEXT NOT NULL DEFAULT '');
            CREATE TABLE IF NOT EXISTS telegram_updates(
                update_id INTEGER PRIMARY KEY, state TEXT NOT NULL, created INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS telegram_deliveries(
                update_id INTEGER PRIMARY KEY REFERENCES telegram_updates(update_id) ON DELETE CASCADE,
                uid TEXT NOT NULL REFERENCES accounts(uid) ON DELETE CASCADE,
                telegram_hash TEXT NOT NULL, operation TEXT NOT NULL, version INTEGER NOT NULL);
            """)
            columns = {row[1] for row in db.execute("PRAGMA table_info(accounts)")}
            if "recovery_expires" not in columns:
                db.execute("ALTER TABLE accounts ADD COLUMN recovery_expires INTEGER")
            db.execute("INSERT INTO settings SELECT ? WHERE NOT EXISTS(SELECT 1 FROM settings)",
                       (secrets.token_bytes(32),))
            self.secret = db.execute("SELECT secret FROM settings").fetchone()[0]

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=10)
        try:
            db.execute("PRAGMA foreign_keys=ON")
            with db:
                yield db
        finally:
            db.close()

    def digest(self, purpose, value):
        return hmac.new(self.secret, (purpose + ":" + value).encode(), hashlib.sha256).hexdigest()

    def lock(self, uid):
        return self.locks[int(uid[:4], 16) % len(self.locks)]

    def create(self):
        # 000 prefix is deliberately non-dialable. No personal numbers in the demo.
        phone = "+91000" + "".join(secrets.choice("0123456789") for _ in range(12))
        return Account(self.digest("phone", phone))

    def _session(self, db, uid):
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM sessions WHERE expires <= ?", (int(time.time()),))
        db.execute("INSERT INTO sessions VALUES (?,?,?)",
                   (self.digest("cookie", token), uid, int(time.time()) + 90 * 86400))
        return token

    def register(self, account):
        with self.connection() as db:
            db.execute("INSERT INTO accounts(uid,state) VALUES (?,?)",
                       (account.uid, json.dumps(asdict(account))))
            return self._session(db, account.uid)

    def authenticate(self, token):
        if not token:
            return None
        with self.connection() as db:
            row = db.execute("SELECT uid FROM sessions WHERE token=? AND expires>?",
                             (self.digest("cookie", token), int(time.time()))).fetchone()
        return row[0] if row else None

    def tab_tag(self, token):
        # A non-authenticating marker for detecting cookie replacement in another tab.
        return self.digest("tab", token)[:32]

    def check_tab(self, token, expected):
        if expected is not None:
            require(token and expected == self.tab_tag(token), "session_changed", 409)

    def new_private_code(self, uid):
        # Separate from the short-lived Telegram pairing code. 128 bits of entropy.
        code = secrets.token_hex(16)
        with self.connection() as db:
            db.execute("INSERT OR REPLACE INTO private_codes(uid,digest) VALUES (?,?)",
                       (uid, self.digest("private-login", code)))
        return "-".join(code[i:i+4] for i in range(0, 32, 4))

    def recover_session(self, code):
        require(type(code) is str and len(code) <= 48, "bad_code", 403)
        code = code.strip().replace("-", "").lower()
        require(len(code) == 32 and all(c in "0123456789abcdef" for c in code), "bad_code", 403)
        with self.connection() as db:
            row = db.execute("SELECT uid FROM private_codes WHERE digest=?",
                             (self.digest("private-login", code),)).fetchone()
            require(row, "bad_code", 403)
            db.execute("DELETE FROM sessions WHERE uid=?", (row[0],))
            return self._session(db, row[0])

    def stage(self, account, note, meta, record, previous):
        payload = dict(state=asdict(account), note=note, meta=meta, record=record, previous=previous)
        with self.connection() as db:
            db.execute("INSERT INTO pending_turns VALUES(?,?)", (account.uid, json.dumps(payload)))

    def pending(self, uid):
        with self.connection() as db:
            row = db.execute("SELECT operation FROM pending_turns WHERE uid=?", (uid,)).fetchone()
        return json.loads(row[0]) if row else None

    def issue_code(self, uid):
        # A fresh, single-use sign-in code for the other device. It expires in ten minutes.
        code = "".join(secrets.choice("0123456789") for _ in range(12))
        with self.connection() as db:
            db.execute("UPDATE accounts SET recovery=?, recovery_expires=? WHERE uid=?",
                       (self.digest("recovery", code), int(time.time()) + 600, uid))
        return code

    def redeem(self, code, *, pairing=None):
        with self.gate:
            now = time.monotonic()
            self.failed = [t for t in self.failed if now - t < 60]
            require(len(self.failed) < 6, "slow", 429)
            with self.connection() as db:
                row = db.execute(
                    "UPDATE accounts SET recovery=NULL, recovery_expires=NULL "
                    "WHERE recovery=? AND recovery_expires>? RETURNING uid",
                    (self.digest("recovery", code), int(time.time())),
                ).fetchone()
                if not row:
                    self.failed.append(now)
                    raise Problem("bad_code", 403)
                if pairing is not None:
                    # Pairing is atomic with consuming the code. It never creates a web session.
                    update_id, sender = pairing
                    self._bind_telegram(db, row[0], sender)
                    self._stage_delivery(db, update_id, sender, row[0], "paired", 0)
                    return row[0]
                return self._session(db, row[0])

    def bind_telegram(self, uid, telegram_user_id):
        with self.connection() as db:
            self._bind_telegram(db, uid, telegram_user_id)

    def _bind_telegram(self, db, uid, telegram_user_id):
        require(telegram_user_id.isdecimal(), "telegram")
        telegram_hash = self.digest("telegram", telegram_user_id)
        db.execute(
            "INSERT INTO telegram_bindings(telegram_hash,uid) VALUES (?,?) "
            "ON CONFLICT(telegram_hash) DO UPDATE SET uid=excluded.uid,pending=''",
            (telegram_hash, uid),
        )

    def telegram_owner(self, telegram_user_id):
        require(telegram_user_id.isdecimal(), "telegram")
        telegram_hash = self.digest("telegram", telegram_user_id)
        with self.connection() as db:
            row = db.execute("SELECT uid FROM telegram_bindings WHERE telegram_hash=?",
                             (telegram_hash,)).fetchone()
        return row[0] if row else None

    def telegram_mode(self, telegram_user_id):
        telegram_hash = self.digest("telegram", telegram_user_id)
        with self.connection() as db:
            row = db.execute("SELECT pending FROM telegram_bindings WHERE telegram_hash=?",
                             (telegram_hash,)).fetchone()
        return row[0] if row else ""

    def set_telegram_mode(self, telegram_user_id, mode):
        telegram_hash = self.digest("telegram", telegram_user_id)
        with self.connection() as db:
            db.execute("UPDATE telegram_bindings SET pending=? WHERE telegram_hash=?",
                       (mode, telegram_hash))

    def claim_telegram_update(self, update_id):
        """Claim a new message or its pending delivery. Never execute a saved turn twice."""
        now = int(time.time())
        with self.connection() as db:
            db.execute("DELETE FROM telegram_updates WHERE created<?", (now - 30 * 86400,))
            cursor = db.execute("INSERT OR IGNORE INTO telegram_updates VALUES (?, 'processing', ?)",
                                (update_id, now))
            if cursor.rowcount:
                return "new"
            state, created = db.execute("SELECT state,created FROM telegram_updates WHERE update_id=?",
                                        (update_id,)).fetchone()
            if state == "done":
                return "duplicate"
            # A concurrent request must not acknowledge a message the first worker may fail.
            if state != "retry" and now - created < 600:
                return "busy"
            saved = state != "processing"
            db.execute("UPDATE telegram_updates SET state=?, created=? WHERE update_id=?",
                       ("sending" if saved else "processing", now, update_id))
            return "deliver" if saved else "new"

    def _stage_delivery(self, db, update_id, sender, uid, operation, version):
        """Keep only a pointer to the saved turn. No plaintext or model reply in the queue."""
        owner = self.digest("telegram", sender)
        count = db.execute(
            "UPDATE telegram_bindings SET pending='' WHERE telegram_hash=? AND uid=?", (owner, uid)
        ).rowcount
        require(count == 1, "signed_out", 401)
        count = db.execute(
            "UPDATE telegram_updates SET state='sending',created=? WHERE update_id=? AND state='processing'",
            (int(time.time()), update_id),
        ).rowcount
        require(count == 1, "stale", 409)
        db.execute("INSERT INTO telegram_deliveries VALUES (?, ?, ?, ?, ?)",
                   (update_id, uid, owner, operation, version))

    def telegram_delivery(self, update_id, sender):
        # A removed farm, or a sender paired to another farm, must not get an old reply.
        with self.connection() as db:
            return db.execute(
                "SELECT d.uid,d.operation,d.version FROM telegram_deliveries d "
                "JOIN telegram_bindings b ON d.telegram_hash=b.telegram_hash AND d.uid=b.uid "
                "WHERE d.update_id=? AND d.telegram_hash=?",
                (update_id, self.digest("telegram", sender)),
            ).fetchone()

    def finish_telegram_update(self, update_id):
        with self.connection() as db:
            db.execute("UPDATE telegram_updates SET state='done' WHERE update_id=?", (update_id,))
            db.execute("DELETE FROM telegram_deliveries WHERE update_id=?", (update_id,))

    def release_telegram_update(self, update_id):
        with self.connection() as db:
            db.execute("DELETE FROM telegram_updates WHERE update_id=? AND state='processing'",
                       (update_id,))
            db.execute("UPDATE telegram_updates SET state='retry' WHERE update_id=? AND state='sending'",
                       (update_id,))

    def logout(self, token):
        with self.connection() as db:
            db.execute("DELETE FROM sessions WHERE token=?", (self.digest("cookie", token),))

    def get(self, uid):
        with self.connection() as db:
            row = db.execute("SELECT state FROM accounts WHERE uid=?", (uid,)).fetchone()
        require(row, "signed_out", 401)
        return Account(**json.loads(row[0]))

    def farmers(self):
        with self.connection() as db:
            return [row[0] for row in db.execute("SELECT uid FROM accounts")]

    def save(self, account, *, delivery=None):
        account.version += 1
        with self.connection() as db:
            count = db.execute("UPDATE accounts SET state=? WHERE uid=?",
                               (json.dumps(asdict(account)), account.uid)).rowcount
            require(count == 1, "signed_out", 401)
            db.execute("DELETE FROM pending_turns WHERE uid=?", (account.uid,))
            if delivery is not None:
                update_id, sender, operation = delivery
                self._stage_delivery(db, update_id, sender, account.uid, operation, account.version)

    def delete(self, uid):
        with self.connection() as db:
            db.execute("DELETE FROM accounts WHERE uid=?", (uid,))
