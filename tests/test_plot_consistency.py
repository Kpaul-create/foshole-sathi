from datetime import timedelta
import asyncio

import pytest

from src.server.accounts import Account, Login, Problem
from src.server.diary import focused_slot, snapshot
from src.server.farm_store import FarmStore
from src.server.plot_tools import enriched_context, local_answer, named_plot

FIELDS = [{"slot": 0, "name": "Pond"}, {"slot": 1, "name": "North Pond"}]
RING = [[22.43, 88.51], [22.431, 88.51], [22.431, 88.511], [22.43, 88.511]]
OWNER = "b" * 64


def test_reminder_and_other_tools_focus_the_same_plot():
    account = Account(uid=OWNER, active=1)
    day = (account.day - timedelta(days=10)).isoformat()
    account.index = [{"slot": s, "kind": "profile", "date": day} for s in range(2)]
    account.index.append({"slot": 0, "kind": "done", "date": day})
    view = snapshot(account, FIELDS, account.index)
    assert view["step"] == "due"
    assert focused_slot(account) == view["active"] == view["field"]["slot"] == 0
    account.storm = "warning"
    assert focused_slot(account) == snapshot(account, FIELDS, account.index)["active"] == 1


def test_longest_plot_match_and_ambiguous_question():
    assert named_plot("Area of NORTH POND?", FIELDS, FIELDS[0]) == FIELDS[1]
    assert named_plot("What about pond?", FIELDS, FIELDS[1]) == FIELDS[0]
    assert named_plot("What about pondside?", FIELDS, FIELDS[1]) == FIELDS[1]
    with pytest.raises(Problem, match="choose_plot"):
        named_plot("Pond and North Pond?", FIELDS, FIELDS[0])


def test_shared_phone_tab_marker_is_session_specific(tmp_path):
    login = Login(tmp_path)
    a = login.register(login.create())
    b = login.register(login.create())
    marker = login.tab_tag(a)
    assert marker != a and login.authenticate(marker) is None
    login.check_tab(a, marker)
    for changed in (b, None):
        with pytest.raises(Problem, match="session_changed"):
            login.check_tab(changed, marker)


def test_outline_revisions_are_scoped_to_the_plot_and_owner(tmp_path):
    store = FarmStore(tmp_path / "farm.db", tmp_path / "images")
    store.check_boundary(OWNER, 0, "absent")
    first = store.save_geometry(OWNER, 0, RING)
    store.check_boundary(OWNER, 0, first["updatedAt"])
    second = store.save_geometry(OWNER, 0, RING[:3])
    for stale in (first["updatedAt"], "absent"):
        with pytest.raises(Problem, match="map_changed"):
            store.check_boundary(OWNER, 0, stale)
    store.check_boundary("a" * 64, 0, "absent")
    store.check_boundary(OWNER, 1, "absent")
    assert store.geometry(OWNER)[0]["areaHa"] == second["areaHa"]
    store.delete_geometry(OWNER, 0)
    with pytest.raises(Problem, match="map_changed"):
        store.check_boundary(OWNER, 0, second["updatedAt"])


def test_tiny_and_extreme_coordinates():
    assert FarmStore._area_hectares(RING) == 1.1374
    with pytest.raises(Problem, match="geometry"):
        FarmStore._geometry([[10**500, 88], *RING])


@pytest.mark.parametrize("question", ["What is my area?", "কত একর?", "How big is the plot?"])
def test_measurements_do_not_require_weather_or_market_lookups(tmp_path, question):
    store = FarmStore(tmp_path / "farm.db", tmp_path / "images")
    store.save_geometry(OWNER, 0, RING)
    for slot in range(2):
        context = {"active_plot": FIELDS[slot]}
        asyncio.run(enriched_context(store, OWNER, question, context))
        assert set(context) == {"active_plot", "area_ha", "crop_planning"}
        response = local_answer(question, "en", context)
        assert ("1.1374 ha" if slot == 0 else "no saved boundary") in response["reply"]


def test_unchanged_inventory_and_completed_tasks_stay_private(tmp_path):
    store = FarmStore(tmp_path / "farm.db", tmp_path / "images")
    stock = dict(item="dhan", quantity="2", category="seed", storage="dry bag", statement="two bags")
    item = store.save_inventory(OWNER, stock)
    store.save_memory_source(OWNER, "inventory-" + item["id"], {"record": "example", "source": "source"})
    assert store.save_inventory(OWNER, stock, item["id"]) == item
    assert "uid" not in item
    task = store.save_task(OWNER, "Check leaf")
    with pytest.raises(Problem, match="task_not_found"):
        store.finish_task("a" * 64, task["id"])
    store.finish_task(OWNER, task["id"])
    store.finish_task(OWNER, task["id"])
    assert not store.tasks(OWNER)


def test_area_in_a_market_question_is_not_a_size_request():
    answer = local_answer("Any markets in my area?", "en",
                          {"active_plot": FIELDS[0], "area_ha": 1.5})
    assert "market" in answer["reply"]
