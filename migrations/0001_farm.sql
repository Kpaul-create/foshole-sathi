CREATE TABLE IF NOT EXISTS farm_profiles (
    uid TEXT PRIMARY KEY CHECK(length(uid) = 64),
    area_value REAL,
    area_unit TEXT NOT NULL DEFAULT 'acre'
        CHECK(area_unit IN ('acre', 'bigha', 'hectare')),
    area_words TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'bn'
        CHECK(language IN ('bn', 'en')),
    gemini_allowed INTEGER NOT NULL DEFAULT 0
        CHECK(gemini_allowed IN (0, 1)),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL CHECK(length(uid) = 64),
    item TEXT NOT NULL,
    quantity TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    storage TEXT NOT NULL DEFAULT '',
    statement TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS crop_photos (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL CHECK(length(uid) = 64),
    plot_slot INTEGER NOT NULL,
    plot_name TEXT NOT NULL,
    crop TEXT NOT NULL,
    season TEXT NOT NULL,
    stage TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    model_category TEXT NOT NULL,
    model_label TEXT NOT NULL,
    confidence REAL NOT NULL,
    object_key TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS farm_memory_sources (
    uid TEXT NOT NULL CHECK(length(uid) = 64),
    item_key TEXT NOT NULL,
    record TEXT NOT NULL,
    source TEXT NOT NULL,
    PRIMARY KEY(uid, item_key)
);

CREATE INDEX IF NOT EXISTS inventory_owner_updated
    ON inventory(uid, updated_at DESC);
CREATE INDEX IF NOT EXISTS crop_photos_owner_season
    ON crop_photos(uid, season, created_at DESC);
CREATE INDEX IF NOT EXISTS crop_photos_owner_plot
    ON crop_photos(uid, plot_slot, created_at DESC);
