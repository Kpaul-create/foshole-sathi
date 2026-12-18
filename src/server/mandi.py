"""Dated West Bengal wholesale quotes. Only fixed commodity slugs go upstream."""
import asyncio
from datetime import datetime, timedelta
from html.parser import HTMLParser
import logging
import re
from zoneinfo import ZoneInfo

import httpx

from .markets import _distance_km

log = logging.getLogger("farm.mandi")
IST = ZoneInfo("Asia/Kolkata")
BASE = "https://www.voiceofvillage.com/mandi/commodity/"
# Public market names are separate from the words retained by the farmer.
CROPS = {
    "paddy-common": ("Paddy (common)", "ধান", "dhan", "dhaan", "aman", "আমন", "বোরো", "boro", "aus", "আউশ", "paddy", "rice", "চাল", "swarna", "স্বর্ণ"),
    "paddy-fine-superfine-grade-a": ("Paddy (fine)", "সরু ধান", "gobindobhog", "গোবিন্দভোগ", "minikit", "মিনিকিট"),
    "potato": ("Potato", "আলু", "alu", "aloo", "potatoes"),
    "tomato": ("Tomato", "টমেটো", "tomatoes", "tomato nursery"),
    "brinjal": ("Brinjal", "বেগুন", "begun", "eggplant"),
    "jute": ("Jute", "পাট", "paat", "pat"),
    "mustard": ("Mustard", "সরিষা", "সরষে", "sorisha"),
    "onion": ("Onion", "পেঁয়াজ", "onions", "piyaj"),
    "green-chilli": ("Green Chilli", "কাঁচা লঙ্কা", "chilli", "লঙ্কা", "লংকা"),
    "cauliflower": ("Cauliflower", "ফুলকপি"),
    "cabbage": ("Cabbage", "বাঁধাকপি"),
    "guava": ("Guava", "পেয়ারা", "পেয়ারা", "peyara"),
    "banana": ("Banana", "কলা"),
    "bottle-gourd": ("Bottle gourd", "লাউ", "lau"),
    "bitter-gourd": ("Bitter gourd", "করলা", "উচ্ছে"),
    "cucumbar-kheera": ("Cucumbar(Kheera)", "শসা", "cucumber"),
    "pointed-gourd-parval": ("Pointed gourd(Parval)", "পটল", "potol"),
    "bhindi-ladies-finger": ("Bhindi(Ladies Finger)", "ঢেঁড়স", "okra", "bhindi"),
    "pumpkin": ("Pumpkin", "কুমড়ো"),
    "wheat": ("Wheat", "গম"),
    "maize": ("Maize", "ভুট্টা", "corn"),
    "spinach": ("Spinach", "পালং শাক"),
    "carrot": ("Carrot", "গাজর"),
    "garlic": ("Garlic", "রসুন"),
    "capsicum": ("Capsicum", "ক্যাপসিকাম"),
}
# Approximate town anchors for ordering districts, never claimed as route or parcel distances.
TOWNS = {
    "North 24 Parganas": (22.72,88.48), "South 24 Parganas": (22.36,88.43),
    "Kolkata": (22.57,88.36), "Jalpaiguri": (26.52,88.73), "Kalimpong": (27.06,88.47),
    "Howrah": (22.59,88.31), "Hooghly": (22.90,88.39), "Purba Bardhaman": (23.24,87.86),
    "Paschim Bardhaman": (23.53,87.29), "Uttar Dinajpur": (25.62,88.12),
    "Dakshin Dinajpur": (25.22,88.77), "Darjeeling": (26.72,88.43), "Nadia": (23.4,88.50),
    "Malda": (25.01,88.14), "Birbhum": (23.91,87.53), "Murshidabad": (24.1,88.25),
    "Bankura": (23.23,87.07), "Purulia": (23.33,86.36), "Alipurduar": (26.49,89.53),
    "Cooch Behar": (26.33,89.45), "Jhargram": (22.45,86.99),
    "Purba Medinipur": (22.30,87.92), "Paschim Medinipur": (22.42,87.32),
}
VEG = set(CROPS) - {"paddy-common","paddy-fine-superfine-grade-a","jute","mustard","wheat","maize","guava","banana"}
PADDY = {"paddy-common","paddy-fine-superfine-grade-a"}
FPC = "https://nstiam.org/nstiam/pdf_upload_file/10842228_2023-06-19_FPC_directory_V3.pdf#page="
# Role, public business name, region, telephone, advertised crops, source.
CONTACTS = [
    ("purchase","Santi Rice Group","Purba Bardhaman","9434333640",PADDY,"https://www.santiricegroup.com/contact"),
    ("purchase","Root Valley Farms","Howrah","9147093079",VEG,"https://www.rootvalleyfarms.in/"),
    ("trader","A Ansari Traders","Malda","9614238378",{"potato","onion","mango"},"https://aansaritraders.co.in/"),
    ("producer","Bhangar Vegetable Producer Company","South 24 Parganas","8926133164",VEG,FPC+"419"),
    ("producer","Inchura Agro Producer Company","Hooghly","7063148148",VEG|PADDY,FPC+"162"),
    ("producer","Sukanya Agro Farmers Producer Company","Kolkata","9434979897",{"potato","tomato"},"https://sukanyaagrofarmers.com/"),
]
# Marketing committees provide introductions. They are never classified as buyers.
RMC = {"Uttar Dinajpur":"9434601123","Darjeeling":"8926500449","South 24 Parganas":"9830473245","North 24 Parganas":"9475272788",
       "Cooch Behar":"9002239394","Alipurduar":"8179069819","Jalpaiguri":"8967155496",
       "Kalimpong":"7908337236","Dakshin Dinajpur":"9647213558","Malda":"9732967045",
       "Murshidabad":"9674849263","Nadia":"9641533619"}


def identify(words):
    value = str(words).strip().casefold()
    aliases = [(alias.casefold(), slug) for slug, names in CROPS.items() for alias in names]
    for alias, slug in sorted(aliases, key=lambda pair: -len(pair[0])):
        if alias == value or re.search(r"(?:^|[\s,()/-])" + re.escape(alias) + r"(?:$|[\s,()/-])", value):
            return slug
    return None


def leads(lat, lon, slug):
    def distance(d):
        return _distance_km(lat, lon, *TOWNS[d])
    choices = sorted([row for row in CONTACTS if slug in row[4]],
                     key=lambda row: (row[0] not in {"purchase","trader"}, distance(row[2])))
    out = [dict(role=kind, name=name, district=d, phone=phone, url=url)
           for kind, name, d, phone, _, url in choices[:3]]
    district = min(RMC, key=distance)
    out.append(dict(role="referral", name="Siliguri RMC" if district=="Darjeeling" else district+" RMC",
                    district=district, phone=RMC[district], url=(
                        "https://wbagrimarketingboard.gov.in/South%2024%20Parganas%20RMC.html"
                        if district=="South 24 Parganas" else "https://wbagrimarketingboard.gov.in/ZRMC.html")))
    return out


class Prices(HTMLParser):
    def __init__(self, slug, today):
        super().__init__()
        self.today = today
        self.slug = slug
        self.rows = []
        self.row = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "tr":
            self.row = attrs if attrs.get("data-st") == "West Bengal" else None
            self.cells = []
        elif self.row and tag == "td":
            self.cells.append(attrs.get("data-v"))

    def handle_endtag(self, tag):
        if tag != "tr" or not self.row:
            return
        r, self.row = self.row, None
        try:
            crop, district, market = r["data-c"], r["data-d"], r["data-m"]
            day = datetime.strptime(r["data-date"], "%Y-%m-%d").date()
            if not 0 <= (self.today - day).days <= 14 or district not in TOWNS:
                return
            if not re.fullmatch(r"[A-Za-z0-9 .,&()/'-]{2,85}",market):
                return
            if self.cells[:2] != [market, district] or self.cells[5] != day.isoformat():
                return
            commodity = re.sub("[^a-z0-9]+","-",crop.lower()).strip("-")
            if commodity != self.slug:
                return
            low, high, modal = map(int, self.cells[2:5])
            if 0 < low <= modal <= high <= 1_000_000:
                self.rows.append(dict(market=market, district=district, commodity=crop,
                                      date=day.isoformat(), low=low, high=high, modal=modal))
        except (ValueError, TypeError, KeyError, IndexError):
            return


_cache = {}
_locks = {}


async def quotes(slug, now):
    """Cache only commodity pages. Never submit a name, coordinates or diary words."""
    async with _locks.setdefault(slug, asyncio.Lock()):
        previous = _cache.get(slug)
        if previous and previous[0] > now:
            return previous[1:]
        source = BASE + slug + "/west-bengal"
        try:
            async with asyncio.timeout(9), httpx.AsyncClient(trust_env=False,timeout=8) as client:
                async with client.stream("GET", source) as response:
                    response.raise_for_status()
                    parser = Prices(slug, now.date())
                    size = 0
                    async for chunk in response.aiter_text():
                        size += len(chunk)
                        if size > 2_500_000:
                            raise ValueError("oversized feed")
                        parser.feed(chunk)
                    parser.close()
            if not parser.rows:
                raise ValueError("no current rows")
            record = (now + timedelta(minutes=45), parser.rows, now.isoformat(), False)
        except (httpx.HTTPError, TimeoutError, ValueError) as exc:
            log.warning("WB mandi lookup %s failed (%s)", slug, type(exc).__name__)
            record = (now + timedelta(minutes=3), [], None, True)
            if previous and previous[2] and now - datetime.fromisoformat(previous[2]) < timedelta(hours=24):
                record = (record[0], previous[1], previous[2], True)
        _cache[slug] = record
        return record[1:]


async def trade(point, crop, commodity=None):
    lat, lon = point["centerLat"], point["centerLon"]
    slug = commodity or identify(crop)
    data = dict(slug=slug, contacts=leads(lat,lon,slug or ("mango" if crop.casefold() in {"mango","আম"} else "")),
                prices=[], source=None, checked=None, stale=False,
                choices={k:v[:2] for k,v in CROPS.items()})
    if slug not in CROPS:
        return data
    now = datetime.now(IST)
    rows, checked, stale = await quotes(slug, now)
    rows = [row for row in rows if row["date"] >= (now.date()-timedelta(days=14)).isoformat()]
    # Prefer current reports over older ones, then nearer reporting districts.
    def rank(row):
        age = (now.date()-datetime.fromisoformat(row["date"]).date()).days
        return (age>3, _distance_km(lat,lon,*TOWNS[row["district"]]), age)
    unique = {}
    for row in sorted(rows, key=rank):
        unique.setdefault((row["district"],row["market"]),row)
    return {**data, "source":BASE+slug+"/west-bengal","checked":checked,
            "stale":stale, "prices":list(unique.values())[:4]}
