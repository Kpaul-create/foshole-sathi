import asyncio
from datetime import datetime
from socket import socket

import pytest

from src.server import markets
from src.server.accounts import Problem
from src.server.farm_store import FarmStore


def test_plot_locations_are_ranked_without_network_or_market_claims(monkeypatch):
    def offline(*args):
        pytest.fail("Market discovery must not disclose the plot to external services")

    async def discover():
        # Windows opens its own loopback socket while creating the event loop.
        with monkeypatch.context() as guard:
            guard.setattr(socket, "connect", offline)
            guard.setattr(socket, "connect_ex", offline)
            return await markets.nearby(22.56623, 88.36820)

    result = asyncio.run(discover())
    distances = [site["distanceKm"] for site in result["markets"]]
    assert distances == sorted(distances)
    assert distances[0] == 0 and distances[-1] <= result["radiusKm"]
    assert result["markets"][0]["id"] == "N11256960241"
    assert not result["farther"]
    for site in result["markets"]:
        assert site["name"] and site["nameBn"]
        assert site["sourceUrl"].startswith("https://www.openstreetmap.org/")
        assert not {"stock", "demand", "price"} & site.keys()


def test_distance_and_non_local_coverage():
    assert markets._distance_km(0, 0, 0, 1) == pytest.approx(111.195, abs=0.01)
    north = asyncio.run(markets.nearby(26.72107, 88.38558))
    assert north["markets"][0]["id"] == "W877946183"
    sparse = asyncio.run(markets.nearby(24.95, 88.00))
    assert sparse["farther"]
    assert all(item["distanceKm"] > sparse["radiusKm"] for item in sparse["markets"])
    assert asyncio.run(markets.nearby(0, 0))["markets"] == []


@pytest.mark.parametrize("point", [(91, 0), (0, -181), (True, 88), (0, float("nan")), (22, "88")])
def test_reject_invalid_coordinates(point):
    with pytest.raises(Problem, match="location"):
        asyncio.run(markets.nearby(*point))


def report(**changes):
    return dict({"slot": 0, "marketId": "N11256960241", "produce": "aman ধান",
                 "stock": "চার বস্তা", "demand": "", "confirmed": True}, **changes)


def test_report_preserves_farmer_words_and_never_infers_missing_data():
    saved = markets.validate(report())
    assert saved["stock"] == "চার বস্তা" and saved["demand"] == ""
    assert "aman ধান" in saved["statement"] and "চার বস্তা" in saved["statement"]
    assert "Demand" not in saved["statement"]
    assert "createdAt" not in saved
    demand = markets.validate(report(stock="", demand="  buyers asked for aman today  "))
    assert demand["demand"] == "  buyers asked for aman today  "
    assert "Stock" not in demand["statement"]


@pytest.mark.parametrize("changes", [
    {"confirmed": False}, {"confirmed": 1}, {"marketId": "unknown"}, {"marketId": []},
    {"produce": " "}, {"slot": True}, {"stock": " ", "demand": ""},
    {"stock": "a" * 161}, {"demand": 4}, {"produce": "rice\nfake"},
    {"uid": "different"}, {"createdAt": "2024-01-01"}, {"statement": "made up"},
])
def test_reject_forged_or_incomplete_reports(changes):
    with pytest.raises(Problem):
        markets.validate(report(**changes))


def test_confirmed_reports_remain_dated_and_private(tmp_path):
    store = FarmStore(tmp_path / "markets.sqlite3", tmp_path / "photos")
    owner, other = "a" * 64, "b" * 64
    first = store.record_plot(owner, 0, "market", markets.validate(report()))
    second = store.record_plot(owner, 0, "market", markets.validate(report(stock="এক বস্তা")))
    assert first["id"] != second["id"]
    assert datetime.fromisoformat(second["createdAt"]).tzinfo is not None
    assert store.plot_records(owner, 0, "market") == [second, first]
    assert not store.plot_records(other, 0, "market")
    assert not store.plot_records(owner, 1, "market")
    store.forget(owner)
    assert not store.plot_records(owner, 0, "market")
