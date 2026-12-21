"""Run Login and FarmStore on Durable Object SQLite, using bound parameters only."""
from contextlib import contextmanager
from pathlib import Path
import secrets
import time
import records
import api
from src.server.accounts import require

class Row(dict):
    def __getitem__(self, key):
        return tuple(self.values())[key] if isinstance(key,int) else super().__getitem__(key)

class Cursor(list):
    def fetchall(self):
        return self
    def fetchone(self):
        return self[0] if self else None

class SQL:
    @contextmanager
    def connection(self):
        # Cloudflare commits synchronous writes together before the next I/O.
        yield self

    def execute(self, query, values=()):
        values=[v.hex() if isinstance(v,bytes) else v for v in values]
        result=self.sql.exec(query,*values)
        rows=Cursor(Row(row) for row in result.toArray().to_py())
        rows.rowcount=result.rowsWritten
        return rows

    def executescript(self, script):
        for part in script.split(";"):
            if part.strip():
                self.sql.exec(part)

class Accounts(SQL,api.Login):
    def __init__(self, sql):
        self.sql=sql
        super().__init__(Path('/tmp'))
        self.secret=bytes.fromhex(self.secret)

class Farms(SQL,api.FarmStore):
    def __init__(self, sql):
        self.sql=sql
        self.photo_root=Path("/tmp/crops")
        for schema in records.SCHEMA:
            self.executescript(schema)
        self.sql.exec("CREATE TABLE IF NOT EXISTS thumbnails(uid TEXT, id TEXT PRIMARY KEY, jpeg TEXT)")
    def forget(self,uid):
        super().forget(uid)
        self.execute("DELETE FROM thumbnails WHERE uid=?",(uid,))

class Tickets(SQL):
    def __init__(self, sql):
        self.sql=sql
        self.sql.exec("CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY, expires INTEGER)")
    def issue(self):
        value=secrets.token_urlsafe(32)
        self.execute("DELETE FROM tickets WHERE expires<=?",(int(time.time()),))
        self.execute("INSERT INTO tickets VALUES(?,?)",(value,int(time.time())+120))
        return value
    def consume(self,value):
        return type(value) is str and bool(self.execute(
            "DELETE FROM tickets WHERE id=? AND expires>? RETURNING id",(value,int(time.time()))))

TABLES=("accounts","sessions","private_codes","farm_profiles","farm_memory_sources","inventory","field_geometries",
        "soil_profiles","agent_tasks","plot_records")

def import_records(accounts, snapshot):
    """Single cutover. Never merge accounts from different sign-in keys."""
    db=accounts
    require(set(snapshot)==set(TABLES)|{"secret"}, "tables")
    require(not db.execute("SELECT 1 FROM accounts LIMIT 1"),"occupied",409)
    key=bytes.fromhex(snapshot["secret"])
    require(len(key)==32, "secret")
    for table in TABLES:
        cols=[row["name"] for row in db.execute(f"PRAGMA table_info({table})")]
        for record in snapshot[table]:
            require(set(record)==set(cols), "schema")
            db.execute(f"INSERT INTO {table} VALUES("+",".join("?" for _ in cols)+")",
                       tuple(record[col] for col in cols))
    db.execute("UPDATE settings SET secret=?",(key.hex(),))
    return {table:db.execute("SELECT COUNT(*) FROM "+table)[0][0] for table in TABLES}
