"""Crash recovery using a genuine isolated Geniffy account. No intercepted network calls."""
from dotenv import load_dotenv
from src.server.accounts import Login
from src.server.diary import turn, inspect, recover_pending
from src.server.trace import CallLog
from src.memory.memory import forget


def test_crash_between_remote_write_and_local_commit(tmp_path):
    load_dotenv()
    db=Login(tmp_path)
    account=db.create()
    db.register(account)
    uid=account.uid
    publish=CallLog().for_user(uid)
    try:
        profile=dict(name="the pond plot",crop="dhan",season="aman",soil="unknown",
                     stage="new",stageCode="young",sown="today",sownDate=account.day.isoformat())
        persisted=db.get(uid)
        turn(persisted,dict(op="profile",version=0,field=profile),publish,stage=db.stage)
        # Reopen without saving the returned account, as if the process died here.
        db=Login(tmp_path)
        assert db.pending(uid) and not db.get(uid).index
        recover_pending(db,uid,publish)
        assert db.pending(uid) is None
        restored=db.get(uid)
        assert len(restored.index)==1 and inspect(restored,publish)["field"]["name"]==profile["name"]
        turn(restored,dict(op="inventory",words="one bag of seeds",version=1),publish,stage=db.stage)
        db=Login(tmp_path)
        recover_pending(db,uid,publish)
        recover_pending(db,uid,publish)
        assert len(db.get(uid).index)==2
        assert inspect(db.get(uid),publish)["events"][-1]["words"]=="one bag of seeds"
    finally:
        forget(uid,publish=publish)
        db.delete(uid)
