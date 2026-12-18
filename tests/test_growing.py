import asyncio
import os

import pytest

from src.server.accounts import Problem
from src.server.growing import _plan, composition, guidance


@pytest.mark.parametrize("sand,silt,clay,expected", [
    (92, 5, 3, "Sand"), (82, 12, 6, "Loamy sand"), (60, 25, 15, "Sandy loam"),
    (40, 40, 20, "Loam"), (25, 65, 10, "Silt loam"), (5, 90, 5, "Silt"),
    (54, 24, 22, "Sandy clay loam"), (35, 35, 30, "Clay loam"),
    (10, 56, 34, "Silty clay loam"), (50, 10, 40, "Sandy clay"),
    (10, 45, 45, "Silty clay"), (20, 25, 55, "Clay"),
])
def test_usda_triangle(sand, silt, clay, expected):
    assert composition(sand, silt, clay)["texture"]["en"] == expected


@pytest.mark.parametrize("values", [(None, 50, 50), (40, -1, 61), (0, 0, 0), (40, 50, 50),
                                    (10, True, 89), (40, 60, float("nan"))])
def test_rejects_incomplete_samples(values):
    assert composition(*values) is None


def test_farmer_words_and_readings_take_priority_over_the_map():
    field = {"name": "pond plot", "crop": "dhan", "soil": "river bank soil"}
    estimate = composition(12, 31, 57)
    plan = _plan(field, {"soilType": "sandy", "texture": "my loose sand", "ph": 6.4},
                 None, estimate)
    assert plan["source"] == "reported"
    assert "my loose sand" in plan["summary"] and "6.4" in plan["summary"]
    assert "Clay" not in plan["summary"] and plan["estimate"] == estimate
    assert "river bank soil" in _plan(field, {}, None, estimate)["summary"]
    lab = _plan(field, {"sand": 40, "silt": 40, "clay": 20}, None, estimate)
    assert lab["source"] == "measured" and lab["measured"]["texture"]["en"] == "Loam"


def test_map_is_identified_as_prediction_and_forecast_is_distinct():
    plan = _plan({}, {}, {"days": [{"rain": 1.2}]}, composition(12, 31, 57))
    assert plan["source"] == "mapped" and "prediction" in plan["summary"]
    assert plan["rain"] == 1.2 and "rain" in plan["step"]["en"]
    assert plan["moisture"] is None
    assert all(item["tip"]["bn"] and item["tip"]["en"] for item in plan["examples"])


def test_unmapped_plot_has_no_invented_soil_or_weather():
    plan = asyncio.run(guidance(None, None, {}, None, None))
    assert not plan["located"] and plan["source"] == "unknown"
    assert plan["estimate"] is plan["ph"] is plan["rain"] is None


@pytest.mark.parametrize("lat,lon", [(91, 88), (22, 181), (None, 88), (True, 88)])
def test_rejects_bad_coordinates_before_lookup(lat, lon):
    with pytest.raises(Problem):
        asyncio.run(guidance(lat, lon, {}, None, None))


@pytest.mark.skipif(os.getenv("LIVE_SOIL") != "1", reason="Explicit external SoilGrids check")
def test_real_soilgrids_bengal_point():
    result = asyncio.run(guidance(22.43, 88.51, {"crop": "tomato"}, None, None))
    assert result["source"] == "mapped"
    assert abs(sum(result["estimate"][part] for part in ("sand", "silt", "clay")) - 100) < 0.2
