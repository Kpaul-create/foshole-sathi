CREATE TABLE IF NOT EXISTS plot_records (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 7),
    kind TEXT NOT NULL CHECK (kind IN ('fuel', 'market')),
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plot_records_lookup ON plot_records (uid, slot, kind, created_at DESC);
