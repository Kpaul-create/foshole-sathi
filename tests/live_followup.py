"""Opt-in integration test. Writes and erases an isolated synthetic Geniffy space."""
from datetime import timedelta

from dotenv import load_dotenv
import pytest

from src.memory.memory import forget
from src.server.accounts import Login, Problem
from src.server.diary import inspect, turn
from src.server.trace import CallLog


def test_approved_spray_weather_and_reopened_diary(tmp_path):
    load_dotenv()
    db = Login(tmp_path)
    farmer = db.create()
    uid = farmer.uid
    token = db.register(farmer)
    log = CallLog()
    publish = log.for_user(uid)

    def act(op, **payload):
        account = db.get(uid)
        data = turn(account, dict(op=op, version=account.version, **payload), publish)
        db.save(account)
        return data

    sowing = (farmer.day - timedelta(days=35)).isoformat()
    pond = dict(name="the field by the pond", crop="dhan", season="aman", soil="এঁটেল",
                sown="৩৫ দিন আগে", sownDate=sowing, stage="গাছ বাড়ছে", stageCode="growing")
    east = dict(pond, name="পূবের মাঠ", crop="আলু", season="রবি", stage="চারা", stageCode="young")
    try:
        act("profile", field=pond, slot=0)
        act("profile", field=east, slot=1)
        assert act("select", slot=0)["field"]["crop"] == "dhan"
        assert act("report", words="white spots on leaves")["step"] == "spots"
        approved = "I used the approved spray"
        assert act("done", words=approved, confirmed=True)["step"] == "wait"
        act("inventory", words="I have one bag of seed")
        warning = act("warning", words="Cyclone warning")
        assert warning["step"] == "warning" and len(warning["visits"]) == 1
        assert act("select", slot=1)["step"] == "warning"
        assert act("clear", confirmed=True, words="Official all-clear")["remainingDamageSlots"] == [0, 1]
        damage = act("damage", slot=1, words="চারাগুলো শুয়ে গেছে")
        assert damage["step"] == "hit" and damage["remainingDamageSlots"] == [0]
        db = Login(tmp_path)
        assert db.authenticate(token) == uid
        after = inspect(db.get(uid), publish)
        assert after["remainingDamageSlots"] == [0]
        assert after["events"][-1]["date"] == farmer.day.isoformat()
        with pytest.raises(Problem, match="duplicate"):
            act("undamaged", slot=1, words="No damage")
        assert act("undamaged", slot=0, words="No damage")["remainingDamageSlots"] == []
        # Leave a different plot selected when the ten-day reminder arrives.
        assert act("select", slot=1)["active"] == 1
        reminder = act("clock", days=10)
        assert reminder["step"] == "due" and reminder["active"] == 0
        due = inspect(db.get(uid), publish)
        assert due["active"] == due["field"]["slot"] == 0
        assert due["field"]["name"] == pond["name"]
        assert due["problem"]["words"] == "white spots on leaves"
        assert due["applied"]["words"] == approved
        assert due["applied"]["action"] == "approved_spray"
        assert act("outcome", words="👎")["step"] == "worse"
    finally:
        forget(uid, publish=publish)
        db.delete(uid)
        completed = [c for c in log.since(uid, 0) if c["status"] == "ok"]
        print(len(completed), "Geniffy calls, including final erase", completed[-1]["rid"] if completed else "")
