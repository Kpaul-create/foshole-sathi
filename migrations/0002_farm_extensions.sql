-- Field geometry, soil cards, crop scans and agent tasks.
-- SQLite/D1 compatible: no foreign keys across services, no JSON1-only features.

CREATE TABLE IF NOT EXISTS field_geometries (
    uid TEXT NOT NULL CHECK(length(uid) = 64),
    slot INTEGER NOT NULL,
    geometry TEXT NOT NULL,
    center_lat REAL NOT NULL,
    center_lon REAL NOT NULL,
    area_ha REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(uid, slot)
);

CREATE TABLE IF NOT EXISTS soil_profiles (
    uid TEXT NOT NULL CHECK(length(uid) = 64),
    slot INTEGER NOT NULL,
    soil_type TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    texture TEXT NOT NULL DEFAULT '',
    ph REAL NOT NULL DEFAULT 0,
    drainage TEXT NOT NULL DEFAULT '',
    organic_matter TEXT NOT NULL DEFAULT '',
    moisture TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    PRIMARY KEY(uid, slot)
);

CREATE TABLE IF NOT EXISTS crop_scans (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL CHECK(length(uid) = 64),
    slot INTEGER NOT NULL,
    object_key TEXT NOT NULL,
    top_label TEXT NOT NULL,
    top_confidence REAL NOT NULL,
    crop_match INTEGER NOT NULL DEFAULT 0,
    is_healthy INTEGER NOT NULL DEFAULT 0,
    prediction TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_tasks (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL CHECK(length(uid) = 64),
    slot INTEGER,
    title TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    due TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done')),
    source TEXT NOT NULL DEFAULT 'agent',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS crop_scans_owner_time
    ON crop_scans(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_tasks_owner_status
    ON agent_tasks(uid, status, created_at DESC);
