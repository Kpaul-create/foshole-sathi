"""Fuel estimates must use real, comparable readings and preserve only confirmed inputs."""
import pytest

from src.server.accounts import Problem
from src.server.farm_store import FarmStore
from src.server.fuel import plan
from src.server.plot_tools import saved_plan


READING = {
    "vehicle": "আমার  ট্রাক্টর", "task": "জমি চাষ", "fuelLitres": 7.5,
    "workedHa": 1.5, "passes": 2, "pricePerLitre": 91.75,
}


def test_mapped_area_is_authoritative_and_preview_has_no_note():
    original = dict(READING, areaHa=99, slot=0, save=False)
    preview = plan(original, 2.25)
    assert preview["inputs"] == READING
    assert preview["areaHa"] == 2.25 and preview["litresPerHa"] == 5
    assert preview["totalLitres"] == 22.5 and preview["totalCost"] == 2064.38
    assert preview["comparison"] is None and preview["statement"] is None
    assert original["areaHa"] == 99


def test_confirmation_keeps_words_and_omits_estimates_and_reference():
    prior = dict(READING, vehicle="other vehicle", fuelLitres=9)
    result = plan(dict(READING, save=True, reference=prior, areaHa=77, totalLitres=500), 2.25)
    note = result["statement"]
    assert READING["vehicle"] in note and READING["task"] in note
    assert "7.5 L" in note and "1.5 ha" in note and "₹91.75/L" in note
    assert all(word not in note for word in ("22.5", "2064", "other vehicle", "2.25", "77", "500"))
    assert result["inputs"] == READING


@pytest.mark.parametrize("area", [None, 0])
def test_manual_area_round_trip_without_fuel_price(area):
    payload = dict(READING, save=True, areaHa=1.25, pricePerLitre=None)
    result = plan(payload, area)
    assert result["inputs"]["areaHa"] == 1.25
    assert "1.25 ha" in result["statement"] and "₹" not in result["statement"]
    assert result["totalCost"] is None
    assert plan(result["inputs"], area)["totalLitres"] == 12.5
    assert plan(result["inputs"], 2)["totalLitres"] == 20


def test_comparison_applies_same_field_passes_and_price_to_both_vehicles():
    old = dict(READING, vehicle="power tiller", workedHa=0.5, fuelLitres=3, passes=1,
               pricePerLitre=40, areaHa=30)
    comparison = plan(dict(READING, reference=old), 2)["comparison"]
    assert comparison == {
        "comparable": True, "vehicle": "power tiller", "referenceLitres": 24,
        "differenceLitres": 4, "differenceCost": 367, "lowerUse": "current",
    }
    reverse = plan(dict(old, reference=READING, pricePerLitre=None), 2)["comparison"]
    assert reverse["lowerUse"] == "reference"
    assert reverse["differenceLitres"] == 2 and reverse["differenceCost"] is None
    equal = plan(dict(READING, reference=dict(old, fuelLitres=2.5)), 2)["comparison"]
    assert equal["lowerUse"] == "equal" and equal["differenceLitres"] == 0


def test_unlike_tasks_do_not_claim_savings():
    other = dict(READING, task="harvest")
    assert plan(dict(READING, reference=other), 2)["comparison"] == {"comparable": False}


def test_no_premature_rounding():
    result = plan(dict(READING, workedHa=3, fuelLitres=1, pricePerLitre=99.99), 1.5)
    assert result["totalLitres"] == 1 and result["totalCost"] == 99.99
    assert plan(dict(READING, fuelLitres=0.001), 0.0001)["totalLitres"] > 0


@pytest.mark.parametrize("key,value", [
    ("workedHa", 0), ("fuelLitres", -1), ("workedHa", "0.5"), ("passes", True), ("passes", 1.5),
    ("passes", 101), ("vehicle", "  "), ("task", "till\nnow"), ("vehicle", "a" * 45),
    ("pricePerLitre", float("inf")), ("fuelLitres", float("nan")), ("fuelLitres", True),
    ("pricePerLitre", 0), ("save", "true"), ("reference", {}), ("reference", "car"),
])
def test_reject_invalid_inputs(key, value):
    with pytest.raises(Problem):
        plan({**READING, key: value}, 1)


@pytest.mark.parametrize("area", [None, 0, -1, True, float("inf"), float("nan")])
def test_reject_invalid_or_missing_plot_area(area):
    with pytest.raises(Problem, match="areaHa"):
        plan(READING, area)


def test_reopened_plot_uses_current_boundary_and_only_its_own_readings(tmp_path):
    owner = "a" * 64
    db = tmp_path / "farm.sqlite3"
    store = FarmStore(db, tmp_path / "photos")
    first = plan(dict(READING, save=True), 2)
    store.record_plot(owner, 0, "fuel", {"inputs": first["inputs"]})
    second = plan(dict(READING, save=True, areaHa=0.25), None)
    store.record_plot(owner, 1, "fuel", {"inputs": second["inputs"]})
    store = FarmStore(db, tmp_path / "photos")
    point = {"areaHa": 3}
    assert saved_plan(store, owner, 0, point)["totalLitres"] == 30
    assert saved_plan(store, owner, 0, None) is None
    assert saved_plan(store, owner, 1, None)["totalLitres"] == 2.5
    assert saved_plan(store, owner, 2, point) is None
    assert saved_plan(store, "b" * 64, 0, point) is None
