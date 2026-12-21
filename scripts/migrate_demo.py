"""Copy the public demo only over authenticated HTTPS to an empty staging Worker."""
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import httpx

ROOT=Path(__file__).resolve().parents[1]
TARGET="https://fsathi-runtime.kpaul-create.workers.dev"
TABLES={"accounts":("accounts","sessions"),
        "farm":("farm_profiles","farm_memory_sources","inventory","field_geometries",
                "soil_profiles","agent_tasks","plot_records")}

def export(folder):
    data={}
    for name,tables in TABLES.items():
        with sqlite3.connect((folder/(name+".sqlite3")).as_uri()+"?mode=ro",uri=True) as db:
            db.row_factory=sqlite3.Row
            db.execute("BEGIN")
            if name=="accounts":
                for table in ("private_codes","pending_turns"):
                    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",(table,)).fetchone():
                        if table=="pending_turns" and db.execute("SELECT 1 FROM pending_turns").fetchone():
                            raise RuntimeError("Recover interrupted turns before copying the database.")
                        if table=="private_codes":
                            data[table]=[dict(row) for row in db.execute("SELECT * FROM private_codes ORDER BY rowid")]
                data.setdefault("private_codes",[])
                data["secret"]=db.execute("SELECT secret FROM settings").fetchone()[0].hex()
            else:
                if any(db.execute("SELECT 1 FROM "+table+" LIMIT 1").fetchone()
                       for table in ("crop_scans","crop_photos")):
                    raise RuntimeError("Stop and migrate image files before cutover.")
            for table in tables:
                data[table]=[dict(row) for row in db.execute("SELECT * FROM "+table+" ORDER BY rowid")]
    return data

def check(data, base=TARGET):
    token=(ROOT/".data/cloud-staging.token").read_text().strip() if base==TARGET else "local"
    assert base in (TARGET,"http://127.0.0.1:8776")
    with httpx.Client(base_url=base,headers={"X-Deploy":token},timeout=45,trust_env=False) as c:
        result=c.post("/internal/import",json=data)
        if result.status_code!=200:
            raise RuntimeError(f"Import rejected ({result.status_code}). Do not switch traffic.")
        assert result.json()=={k:len(v) for k,v in data.items() if k!="secret"}
        print("Verified row counts",result.json())

def fingerprint(data):
    return hashlib.sha256(json.dumps(data,sort_keys=True).encode()).hexdigest()

if __name__=="__main__":
    folder=ROOT/".data/public-demo"
    data=export(folder)
    marker=ROOT/".data/migration.sha256"
    if sys.argv[1:]==["--import"]:
        check(data)
        marker.write_text(fingerprint(data))
    elif sys.argv[1:]!=["--verify"]:
        sys.exit("Specify --import or --verify")
    if fingerprint(export(folder))!=marker.read_text():
        sys.exit("Local records changed. Reconcile before accepting writes.")
    print("Source snapshot unchanged.")
