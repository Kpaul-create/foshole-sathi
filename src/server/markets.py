"""West Bengal market directory. Locations come from public map features.

Each N/W id is a source reference, e.g. https://mapcarta.com/N11256960241
or https://www.openstreetmap.org/node/11256960241. Directory coordinates
© OpenStreetMap contributors (ODbL), https://www.openstreetmap.org/copyright.
Bengali names are display labels. The directory has no economic data.
"""
from __future__ import annotations

import math
import re

from .accounts import require

# OSM id, display name, Bengali label, latitude, longitude. Keep ids stable
# for past reports. A listed marketplace does not imply a buyer or open stall.
_SITES = {
    "N11256960241": ("Kole Market, Sealdah", "কোলে মার্কেট, শিয়ালদহ", 22.56623, 88.36820),
    "W455979083": ("Flower Market, Kolkata", "ফুলের বাজার, কলকাতা", 22.58346, 88.34905),
    "W213852696": ("New Market, Kolkata", "নিউ মার্কেট, কলকাতা", 22.56024, 88.35297),
    "N1659494613": ("Behala Market", "বেহালা বাজার", 22.50015, 88.31749),
    "W1168321131": ("NKDA Market, Rajarhat", "এনকেডিএ বাজার, রাজারহাট", 22.58527, 88.45151),
    "W237574415": ("Tegharia Bazar", "তেঘরিয়া বাজার", 22.62159, 88.43229),
    "W964212865": ("Ramchandrapur Municipal Market, Sonarpur", "রামচন্দ্রপুর পৌর বাজার, সোনারপুর", 22.43837, 88.39261),
    "W451016702": ("Rajpur Bazar", "রাজপুর বাজার", 22.42279, 88.41062),
    "N1618709475": ("Anandamath Bazar", "আনন্দমঠ বাজার", 22.79814, 88.37667),
    "N9031216924": ("Ramchandrapur Bazar, Swarupnagar", "রামচন্দ্রপুর বাজার, স্বরূপনগর", 22.79321, 88.83457),
    "N7076755412": ("Boyarghata Bazar", "বয়ারঘাটা বাজার", 22.82071, 88.92523),
    "W803344413": ("Netaji Market, Bongaon", "নেতাজি মার্কেট, বনগাঁ", 23.04612, 88.83497),
    "W1418671785": ("Nagarukhra Regulated Market", "নগরউখড়া নিয়ন্ত্রিত বাজার", 22.94149, 88.63550),
    "W345730447": ("A-Block Market, Kalyani", "এ ব্লক বাজার, কল্যাণী", 22.97350, 88.46348),
    "N12250477402": ("Coopers Camp Market", "কুপার্স ক্যাম্প বাজার", 23.16337, 88.58524),
    "N6774912386": ("Janai Bazar", "জনাই বাজার", 22.71805, 88.24997),
    "N12463612448": ("Krishnanagar Market, Khanakul", "কৃষ্ণনগর বাজার, খানাকুল", 22.73004, 87.86847),
    "W359994879": ("Khudiram Market, Haldia", "ক্ষুদিরাম বাজার, হলদিয়া", 22.05087, 88.06422),
    "W133352356": ("Gole Bazaar, Kharagpur", "গোলবাজার, খড়গপুর", 22.34225, 87.31726),
    "W1069506832": ("Garhbeta Bazar", "গড়বেতা বাজার", 22.85818, 87.35677),
    "N3826320967": ("Purulia Haat Tala Bazar", "পুরুলিয়া হাটতলা বাজার", 23.32829, 86.36325),
    "N2623595812": ("Neamatpur Vegetable Market", "নিয়ামতপুর সবজি বাজার", 23.71743, 86.87908),
    "W1260648291": ("Sabzi Mandi Bidhannagar, Durgapur", "বিধাননগর সবজি মান্ডি, দুর্গাপুর", 23.52817, 87.34213),
    "W1371229361": ("Ganeshtala Market, Bardhaman", "গণেশতলা বাজার, বর্ধমান", 23.24179, 87.86502),
    "W808157299": ("Vegetable and Fish Market, Katwa", "সবজি ও মাছের বাজার, কাটোয়া", 23.58135, 88.22790),
    "N14079796427": ("Bharattirtha, Bolpur", "ভারততীর্থ, বোলপুর", 23.68319, 87.68710),
    "N9360095299": ("Swarnamoyee Market, Berhampore", "স্বর্ণময়ী বাজার, বহরমপুর", 24.08757, 88.25977),
    "N8374500343": ("Daralhat Biplabi Market, Tapan", "দাঁড়ালহাট বিপ্লবী বাজার, তপন", 25.29833, 88.63224),
    "N9858006136": ("Pamol Hat, Islampur", "পামল হাট, ইসলামপুর", 26.13250, 88.08428),
    "W1062499467": ("Islampur Regulated Marketing Complex", "ইসলামপুর নিয়ন্ত্রিত বাজার", 26.25767, 88.19336),
    "W877946183": ("Matigara Sabji Market", "মাটিগাড়া সবজি বাজার", 26.72107, 88.38558),
    "W1204002796": ("Station Bazar, Jalpaiguri", "স্টেশন বাজার, জলপাইগুড়ি", 26.51859, 88.72485),
    "N13201217983": ("Bandher Bazar, Jalpaiguri", "বাঁধের বাজার, জলপাইগুড়ি", 26.53784, 88.73250),
    "W1239059493": ("Dakshin Khayer Bari Bazar", "দক্ষিণ খয়েরবাড়ি বাজার", 26.52375, 89.03005),
    "W1245889431": ("Machh Bazar, Dhupguri", "মাছ বাজার, ধূপগুড়ি", 26.58665, 89.00648),
    "W453789013": ("Deshbandhu Market, Cooch Behar", "দেশবন্ধু বাজার, কোচবিহার", 26.31839, 89.44643),
}

_RADIUS_KM = 60


def _distance_km(lat, lon, market_lat, market_lon):
    a = math.sin(math.radians(market_lat - lat) / 2) ** 2
    b = math.sin(math.radians(market_lon - lon) / 2) ** 2
    h = a + b * math.cos(math.radians(lat)) * math.cos(math.radians(market_lat))
    return 6371.0088 * 2 * math.asin(math.sqrt(min(1.0, h)))


async def nearby(lat: float, lon: float) -> dict:
    """Rank locally. A farmer's plot coordinates never leave our server."""
    for value, limit in ((lat, 90), (lon, 180)):
        require(type(value) in (int, float) and -limit <= value <= limit, "location")
    ranked = sorted(
        (_distance_km(lat, lon, site[2], site[3]), key) for key, site in _SITES.items()
    )
    in_range = [pair for pair in ranked if pair[0] <= _RADIUS_KM]
    # Sparse rural coverage: show farther locations only with an explicit flag.
    choices = in_range[:8] or [pair for pair in ranked[:3] if pair[0] <= 150]
    markets = []
    for distance, key in choices:
        name, name_bn, mlat, mlon = _SITES[key]
        feature = "node" if key[0] == "N" else "way"
        markets.append({
            "id": key, "name": name, "nameBn": name_bn, "lat": mlat, "lon": mlon,
            "distanceKm": round(distance, 2),
            "sourceUrl": f"https://www.openstreetmap.org/{feature}/{key[1:]}",
        })
    return {
        "markets": markets, "radiusKm": _RADIUS_KM, "farther": bool(choices and not in_range),
        "source": "© OpenStreetMap contributors",
        "sourceUrl": "https://www.openstreetmap.org/copyright",
    }


def _words(value, limit):
    require(isinstance(value, str) and len(value) <= limit, "words")
    require(not re.search(r"[\x00-\x1f\x7f\u2028\u2029\ud800-\udfff]", value), "words")
    return value if value.strip() else ""


def validate(payload: dict) -> dict:
    """Build only from a directory choice and the farmer's confirmed words.

    Account, observation time and storage identifiers are assigned by the server.
    """
    require(isinstance(payload, dict) and set(payload) <= {
        "slot", "marketId", "produce", "stock", "demand", "confirmed",
    }, "invalid")
    if "slot" in payload:
        require(type(payload["slot"]) is int and 0 <= payload["slot"] < 8, "field")
    require(payload.get("confirmed") is True, "confirm")
    key = payload.get("marketId")
    require(isinstance(key, str) and key in _SITES, "market")
    produce = _words(payload.get("produce"), 100)
    stock = _words(payload.get("stock", ""), 160)
    demand = _words(payload.get("demand", ""), 160)
    require(produce and (stock or demand), "words")
    name = _SITES[key][0]
    details = [name, produce]
    if stock:
        details.append(f"Stock — {stock}")
    if demand:
        details.append(f"Demand — {demand}")
    return {
        "marketId": key, "marketName": name, "produce": produce,
        "stock": stock, "demand": demand, "statement": " · ".join(details),
    }
