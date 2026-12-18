"""Explicit real-service test. No fake client, no alternative memory."""
from datetime import timedelta
import logging

from dotenv import load_dotenv
import pytest

from src.memory.memory import recall, forget
from src.server.accounts import Login, Problem
from src.server.diary import inspect, turn
from src.server.trace import CallLog

load_dotenv()


def test_farm_survives_return_and_corrects(tmp_path):
    logging.basicConfig(level=logging.INFO)
    db = Login(tmp_path)
    a = db.create()
    token = db.register(a)
    other = db.create()
    trace = CallLog()
    publish = trace.for_user(a.uid)

    def act(op, **kw):
        item = db.get(a.uid)
        out = turn(item, {"op": op, "version": item.version, **kw}, publish)
        db.save(item)
        return out

    sowing = (a.day - timedelta(days=49)).isoformat()
    field = dict(name="the field by the pond", crop="dhan", season="aman", soil="কাদা মাটি",
                 sownDate=sowing, sown=sowing, stageCode="growing", stage="কুশি গজাচ্ছে")
    try:
        assert act("profile", field=field)["field"]["crop"] == "dhan"
        inventory = act("inventory", words="দুই বস্তা গোবর সার")
        assert inventory["step"] == "listen"
        assert inventory["inventory"]["words"] == "দুই বস্তা গোবর সার"
        assert not recall(other.uid, "What do you remember about the field by the pond?").briefing.strip()
        note = 'white  spots on leaves, "shada daag"'
        assert act("report", words=note)["step"] == "spots"
        with pytest.raises(Problem):
            act("outcome", words="👍")
        assert act("done", words="done", confirmed=True)["step"] == "wait"
        code = db.issue_code(a.uid)
        db.logout(token)
        assert not db.authenticate(token)
        db = Login(tmp_path)
        recovered = db.redeem(code)
        assert db.authenticate(recovered) == a.uid
        with pytest.raises(Problem):
            db.redeem(code)
        assert act("clock", days=10)["step"] == "due"
        returned = inspect(db.get(a.uid), publish, context=True)
        assert returned["step"] == "due" and returned["context"]
        assert returned["problem"]["words"] == note
        assert returned["applied"]["words"] == "done"
        assert returned["applied"]["action"] == "adviser"
        assert returned["field"]["name"] == field["name"]
        assert act("outcome", words="👍")["step"] == "better"
        changed = dict(field, crop="dhan local", season="aman 2")
        updated = act("profile", field=changed, slot=0)
        assert updated["field"]["crop"] == "dhan local"
        assert updated["problem"] is None and updated["applied"] is None
        p2 = dict(field, crop="আলু", name="উত্তরের মাঠ", season="রবি", stage="চারা", stageCode="young")
        assert len(act("profile", field=p2)["fields"]) == 2
        assert act("warning", words="ঝড়ের সতর্কতা")["step"] == "warning"
        assert act("clear", confirmed=True, words="ঝড় কেটে গেছে")["step"] == "hit"
        assert act("damage", slot=0, words="ধান মাটিতে শুয়ে গেছে")["remainingDamageSlots"] == [1]
        assert act("undamaged", slot=1, words="ক্ষতি হয়নি")["step"] == "undamaged"
        log = trace.since(a.uid, 0)
        assert any(r["name"].endswith("correct") and r["status"] == "ok" for r in log)
        assert all(r["rid"] for r in log if r["status"] == "ok")
        assert not trace.since(other.uid, 0)
    finally:
        forget(a.uid, publish=publish)
        db.delete(a.uid)
        for row in trace.since(a.uid, 0):
            if row["status"] != "pending":
                print(row["name"], row["status"], row["rid"], row["ms"])
