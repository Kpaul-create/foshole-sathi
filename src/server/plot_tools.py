"""Plot calculations and record-backed answers shared by the web and bot."""
from __future__ import annotations

import asyncio
import logging
import re
import time
from collections import OrderedDict
from threading import Lock

from .accounts import Problem, require
from .fuel import plan
from .weather import forecast

log = logging.getLogger("farm.plots")


def owned_slot(account, slot):
    require(type(slot) is int and any(e["kind"] == "profile" and e["slot"] == slot
                                       for e in account.index), "field")
    return slot


def named_plot(question, fields, default):
    """Match complete names. A 'Pond' inside 'North Pond' is not another request."""
    text = question.casefold()
    matches = []
    for field in fields:
        name = re.escape(field["name"].strip().casefold())
        for match in re.finditer(r"(?<!\w)" + name + r"(?!\w)", text):
            matches.append((*match.span(), field))
    found = {field["slot"]: field for start, end, field in matches
             if not any(a <= start and end <= b and (a, b) != (start, end)
                        for a, b, _ in matches)}
    require(len(found) <= 1, "choose_plot", 409)
    return next(iter(found.values()), default)


def saved_plan(store, uid, slot, point):
    rows = store.plot_records(uid, slot, "fuel")
    if not rows:
        return None
    inputs = rows[0]["inputs"]
    # Recalculate against the current outline. A removed boundary invalidates
    # an area-derived estimate until another area has been confirmed.
    if not point and not inputs.get("areaHa"):
        return None
    return {**plan(inputs, point and point["areaHa"]), "createdAt": rows[0]["createdAt"]}


def summary(store, uid, field):
    slot = field["slot"]
    return _records(store, uid, slot, store.geometry(uid).get(slot))


def _records(store, uid, slot, point):
    return {
        "area_ha": point["areaHa"] if point else None,
        "soil": store.soil(uid, slot),
        "fuel_estimate": saved_plan(store, uid, slot, point),
        "market_reports": store.plot_records(uid, slot, "market")[:6],
    }


async def conditions(point):
    if not point:
        return None
    try:
        async with asyncio.timeout(8):
            return await forecast(point["centerLat"], point["centerLon"])
    except (Problem, TimeoutError) as exc:
        log.warning("Weather lookup unavailable (%s)", type(exc).__name__)
        return None


async def growing_info(field, point, soil, weather):
    from .growing import guidance
    return await guidance(point and point["centerLat"], point and point["centerLon"],
                          field, soil, weather)


def crop_planning(question):
    """A crop choice needs several records. Keep single-fact shortcuts separate."""
    return bool(re.search(
        r"\b(?:what|which)\s+(?:(?:next|other|new|winter|summer|vegetable)\s+)?crop(?:s)?\b"
        r".{0,65}\b(?:next|grow|plant|sow|recommend|suitable|trial|choose|best|should|could)\b|"
        r"\b(?:what|which)\b.{0,40}\b(?:grow|plant|sow|trial)\b|"
        r"\b(?:next crop|crop (?:plan|choice|recommendation)|recommend (?:a )?crop)\b|"
        r"(?:কী|কি|কোন|পরের|পরবর্তী).{0,22}(?:ফসল|চাষ কর|লাগাব|বুনব)",
        question, re.I))


# Only reuse a panel's environmental lookups for the immediate AI request.
# The farmer's journal and briefing are always read fresh.
_previews = OrderedDict()
_preview_lock = Lock()


def preview_key(uid, field, revision, soil):
    return (uid, field["slot"], revision, tuple(sorted(field.items())), repr(soil))


def save_preview(uid, field, revision, card, weather, soil, trade, places):
    with _preview_lock:
        key = preview_key(uid, field, revision, card)
        _previews[key] = (time.monotonic()+60, weather, soil, trade, places)
        _previews.move_to_end(key)
        while len(_previews)>32:
            _previews.popitem(last=False)


def clear_previews(uid):
    with _preview_lock:
        for key in list(_previews):
            if key[0]==uid:
                del _previews[key]


async def enriched_context(store, uid, question, context, *, revision=None):
    field = context.get("active_plot")
    if not field:
        return
    slot = field["slot"]
    point = store.geometry(uid).get(slot)
    context["crop_planning"] = crop_planning(question)
    # Direct measurements do not need weather, market or soil network lookups.
    # Resolve them after Geniffy recall, using the same rules as local_answer.
    if not context["crop_planning"] and _fuel_question(question):
        context["fuel_estimate"] = saved_plan(store, uid, slot, point)
        return
    if not context["crop_planning"] and _area_question(question):
        context["area_ha"] = point["areaHa"] if point else None
        return
    context.update(_records(store, uid, slot, point))
    context["inventory"] = [i["statement"] for i in store.inventory(uid)[:12]]
    context["open_tasks"] = [t["title"] for t in store.tasks(uid) if t["slot"] in (slot, None)][:8]
    preview = None
    if point and revision and revision == point.get("updatedAt"):
        key = preview_key(uid, field, revision, context["soil"])
        with _preview_lock:
            preview = _previews.pop(key, None)
        if preview and preview[0] <= time.monotonic():
            preview = None
    if preview:
        _, weather, info, market, near = preview
        context["wb_trade"] = {k: market[k] for k in ("prices", "stale", "checked", "contacts")}
    elif point and (context["crop_planning"] or re.search(
            r"market|buyers?|dealer|mandi|price|rate|sell|বাজার|ক্রেতা|দর|দাম", question, re.I)):
        from .mandi import trade
        market, weather = await asyncio.gather(trade(point, field["crop"]), conditions(point))
        context["wb_trade"] = {k: market[k] for k in ("prices", "stale", "checked", "contacts")}
    else:
        weather = await conditions(point)
    if weather:
        context["weather_estimates"] = {k: weather.get(k) for k in (
            "source", "time", "temperature", "humidity", "precipitation", "soilMoisture",
            "soilTemperature", "wind", "days")}
    if context["crop_planning"] or re.search(r"soil|grow|cultivat|plant|fruit|vegetable|crop|harvest|yield|মাটি|মাটির|চাষ|ফল|সবজি|ফসল", question, re.I):
        try:
            async with asyncio.timeout(12):
                if not preview:
                    info = await growing_info(field, point, context.get("soil"), weather)
                context["growing_guidance"] = info.get("summary")
                context["crop_examples"] = info.get("examples", [])
                context["soil_check"] = {k: info.get(k) for k in (
                    "source", "reported", "estimate", "measured", "step", "ph")}
        except (Problem, TimeoutError) as exc:
            log.warning("Plot guidance unavailable (%s)", type(exc).__name__)
    if point and (context["crop_planning"] or re.search(r"market|stock|demand|mandi|sell|buyer|হাট|মজুত|মজুদ|বাজার|বিক্রি|চাহিদা", question, re.I)):
        from .markets import nearby
        try:
            async with asyncio.timeout(8):
                if not preview:
                    near = await nearby(point["centerLat"], point["centerLon"])
                context["nearby_markets"] = [
                    {k: item.get(k) for k in ("name", "nameBn", "distanceKm")}
                    for item in near["markets"][:5]]
        except (Problem, TimeoutError) as exc:
            log.warning("Market lookup unavailable (%s)", type(exc).__name__)


def _fuel_question(question):
    return re.search(r"\b(fuel|diesel|petrol|litres?|liters?)\b|তেল|ডিজেল|জ্বালানি", question, re.I)


def _area_question(question):
    if re.search(r"\b(market\w*|buyers?|demand|weather|humidity|rain\w*|soil|price\w*|nearby|grow|plant)\b|"
                 r"বাজার|হাট|চাহিদা|দাম|আবহাওয়া|মাটি|চাষ", question, re.I):
        return False
    return re.search(r"\b(area|hectares?|acres?|how big)\b|আয়তন|আয়তন|জমির মাপ|হেক্টর|একর", question, re.I)


def local_answer(question, language, context):
    """Answer numeric lookups from the selected plot, even with Gemini turned off."""
    field = context.get("active_plot")
    if not field:
        return None
    if context.get("crop_planning"):
        return None
    name = field["name"]
    bn = language == "bn"
    def result(reply, action):
        return {"reply": f"{name} · {reply}", "action": action, "when": "আজ" if bn else "Today",
                "evidence": [], "citations": [], "offline": False, "source": "plot"}
    if _fuel_question(question):
        estimate = context.get("fuel_estimate")
        if not estimate:
            return result("জ্বালানির মাপ রাখা নেই।" if bn else "I don't have a fuel measurement yet.",
                          "জ্বালানি পাতায় একবারের মাপ দিন।" if bn else "Enter a measured pass in Fuel.")
        inputs = estimate["inputs"]
        amount = estimate["totalLitres"]
        passes = inputs["passes"]
        vehicle = inputs["vehicle"]
        area = estimate["areaHa"]
        return result(
            f"{vehicle} দিয়ে {area} হেক্টরে {passes} বারে প্রায় {amount} লিটার লাগবে।" if bn else
            f"{vehicle} needs an estimated {amount} L for {passes} pass(es) over {area} ha.",
            "জ্বালানি পাতায় একই কাজের আরেকটি মাপ মিলিয়ে দেখুন।" if bn else
            "Compare another measurement for the same job in Fuel.")
    if _area_question(question):
        area = context.get("area_ha")
        if not area:
            return result("এই জমির সীমানা নেই।" if bn else "This plot has no saved boundary.",
                          "মানচিত্রে সীমানা আঁকুন।" if bn else "Draw the boundary on the map.")
        metres = round(area * 10000)
        acres = round(area * 2.471054, 4)
        return result(f"প্রায় {area} হেক্টর, {metres} বর্গমিটার বা {acres} একর।" if bn else
                      f"About {area} ha, {metres:,} m² or {acres} acres.",
                      "মানচিত্রে সীমানা যাচাই করুন।" if bn else "Verify the corners on the map.")
    if re.search(r"buyer|dealer|whom to call|ক্রেতা|ব্যবসায়ী", question, re.I) and context.get("wb_trade"):
        lead = context["wb_trade"]["contacts"][0]
        label = ("বাজার সমিতি" if bn else "Market referral") if lead["role"] == "referral" else ("যোগাযোগ" if bn else "Trade enquiry")
        return result(f"{label} · {lead['name']} · {lead['district']} · {lead['phone']}",
                      "গিয়ে বিক্রির আগে ফোনে চাহিদা জেনে নিন।" if bn else "Call to verify buying interest before travel.")
    if re.search(r"price|mandi rate|বাজারদর|দাম", question, re.I) and context.get("wb_trade"):
        from .mandi import identify
        asked = identify(question.strip("?!।"))
        if asked and asked != identify(field["crop"]):
            return result("অন্য ফসলের দর জানতে বাজার খুলুন।" if bn else "That is a different commodity.",
                          "বাজারে ফসল বেছে নিন।" if bn else "Choose that commodity in Markets.")
        rows = context["wb_trade"]["prices"]
        if rows:
            row = rows[0]
            unit = "প্রতি কুইন্টালে" if bn else "per quintal"
            return result(f"{field['crop']} · {row['commodity']} · {row['market']} · {row['date']} · ₹{row['modal']} {unit}",
                          "আজকের দর ফোনে মিলিয়ে নিন।" if bn else "Verify the price with the market before selling.")
        return result("সাম্প্রতিক দর নেই।" if bn else "No recent West Bengal quote for this crop.",
                      "বাজারে ফোন করুন।" if bn else "Contact a market before selling.")
    if re.search(r"market|mandi|demand|nearby|হাট|বাজার|চাহিদা", question, re.I):
        reports = context.get("market_reports") or []
        near = context.get("nearby_markets") or []
        matched = [r for r in reports if r.get("produce", "").casefold() in question.casefold()]
        entry = (matched or reports or [None])[0]
        if entry and not re.search(r"nearby|nearest|closest|কাছের|কাছাকাছি", question, re.I):
            stamp = entry["createdAt"][:10]
            reply = f"{stamp} · {entry['marketName']} · {entry['produce']}. "
            reply += (f"আপনার খবর। মজুত {entry['stock'] or 'অজানা'}। চাহিদা {entry['demand'] or 'অজানা'}।"
                      if bn else f"Your report listed stock as {entry['stock'] or 'unknown'} and demand as {entry['demand'] or 'unknown'}.")
        elif near:
            market = near[0]
            reply = f"{market.get('nameBn') or market['name'] if bn else market['name']} · {market['distanceKm']} km. "
            reply += ("আজকের মজুত ও চাহিদার সরাসরি তথ্য নেই।" if bn else "I have no live stock or demand feed.")
        else:
            reply = "কোনও বাজারের তথ্য নেই।" if bn else "No matching market data is available."
        return result(reply, "যাওয়ার আগে ক্রেতার কাছে যাচাই করুন।" if bn else "Check with the buyer before travelling.")
    if re.search(r"\b(humidity|weather|forecast|temperature)\b|আর্দ্রতা|আবহাওয়া|তাপমাত্রা", question, re.I):
        data = context.get("weather_estimates")
        if data and data.get("humidity") is not None:
            return result(
                f"আনুমানিক তাপমাত্রা {data['temperature']}°C, বাতাসের আর্দ্রতা {data['humidity']}%।" if bn else
                f"Open-Meteo estimates {data['temperature']}°C and {data['humidity']}% relative humidity.",
                "বেরোনোর আগে পূর্বাভাস দেখুন।" if bn else "Check the forecast before going out.")
    check = context.get("soil_check")
    if check and re.search(r"soil|মাটি", question, re.I) and not re.search(
            r"grow|vegetables?|fruit|চাষ|ফল|সবজি", question, re.I):
        reported = check.get("reported")
        mapped = check.get("estimate")
        pieces = []
        if reported:
            pieces.append(f"আপনার কথা অনুযায়ী {reported}।" if bn else f"You reported {reported}.")
        if check.get("ph"):
            pieces.append(f"pH {check['ph']}.")
        if mapped:
            texture = mapped["texture"][language]
            pieces.append(f"মানচিত্রের অনুমান {texture}।" if bn else f"SoilGrids estimates {texture} at 0–5 cm.")
        return result(" ".join(pieces) or ("মাটি সম্পর্কে তথ্য নেই।" if bn else "The texture is unknown."),
                      check["step"][language])
    if context.get("crop_examples") and re.search(
            r"tomato|guava|vegetable|fruit|টমেটো|পেয়ারা|সবজি|ফল চাষ", question, re.I):
        examples = context["crop_examples"]
        tip = examples[0 if re.search("guava|fruit|পেয়ারা|ফল", question, re.I) else 1]
        title = tip["name"][language]
        response = result((f"উদাহরণ হিসেবে {title}।" if bn else f"One example to consider is {title}."),
                          tip["tip"][language])
        response["when"] = ""
        response["evidence"] = [{"q": title, "a": tip["tip"][language], "url": tip["url"]}]
        return response
    if re.search(r"\b(inventory|stock|supplies)\b|মজুত|মজুদ", question, re.I):
        items = context.get("inventory", [])
        return result(" · ".join(items[:3]) or ("মজুতের তথ্য নেই।" if bn else "No farm stock is recorded."),
                      "মজুতের তালিকা মিলিয়ে নিন।" if bn else "Check the count in Stores.")
    return None
