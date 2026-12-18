"""Per-plot fieldwork estimates from measured fuel and area for one pass."""
from decimal import Decimal, ROUND_HALF_UP
import re

from .accounts import require


def _number(value, key, low=0.0001, high=100_000):
    # Bound both ends before decimal conversion. This excludes NaN, infinities and booleans.
    require(type(value) in (int, float) and low <= value <= high, key)
    return Decimal(str(value))


def _label(value, key):
    require(isinstance(value, str) and value.strip() and len(value) <= 44, key)
    require(not re.search(r"[\x00-\x1f\x7f\u2028\u2029\ud800-\udfff]", value), key)
    return value


def _reading(data):
    require(type(data) is dict, "fuel")
    vehicle = _label(data.get("vehicle"), "vehicle")
    task = _label(data.get("task"), "task")
    fuel = _number(data.get("fuelLitres"), "fuelLitres", low=0.001)
    worked = _number(data.get("workedHa"), "workedHa")
    return vehicle, task, fuel, worked


def _display(value, precision="0.0001"):
    rounded = value.quantize(Decimal(precision), rounding=ROUND_HALF_UP)
    # Tiny plots can still need non-zero amounts of fuel.
    return float(rounded if rounded or precision == "0.01" else value)


def _comparison(data, task, fuel, worked, coverage, price):
    if data is None:
        return None
    vehicle, previous_task, ref_fuel, ref_worked = _reading(data)
    if task != previous_task:
        return {"comparable": False}
    # Hold area, pass count and price constant. Compare the raw measurements,
    # without multiplying a previously rounded L/ha value by the new area.
    baseline = ref_fuel * coverage / ref_worked
    difference = coverage * (ref_fuel * worked - fuel * ref_worked) / (ref_worked * worked)
    return {
        "comparable": True,
        "vehicle": vehicle,
        "referenceLitres": _display(baseline),
        "differenceLitres": _display(abs(difference)),
        "differenceCost": _display(abs(difference) * price, "0.01") if price is not None else None,
        "lowerUse": "current" if difference > 0 else "reference" if difference < 0 else "equal",
    }


def plan(payload, area_ha):
    """Use the owner's mapped area if available. Only confirmed inputs go into a note."""
    vehicle, task, fuel, worked = _reading(payload)
    passes = payload.get("passes")
    require(type(passes) is int and 1 <= passes <= 100, "passes")
    save = payload.get("save", False)
    require(type(save) is bool, "save")
    price = payload.get("pricePerLitre")
    if price is not None:
        price = _number(price, "pricePerLitre", low=0.01, high=10_000)
    manual = area_ha is None or (type(area_ha) in (float, int) and area_ha == 0)
    area = _number(payload.get("areaHa") if manual else area_ha, "areaHa")
    inputs = {
        "vehicle": vehicle, "task": task, "fuelLitres": payload["fuelLitres"],
        "workedHa": payload["workedHa"], "passes": passes,
        "pricePerLitre": payload.get("pricePerLitre"),
    }
    if manual:
        inputs["areaHa"] = payload["areaHa"]
    coverage = area * passes
    total = fuel * coverage / worked
    statement = None
    if save:
        statement = (f'Vehicle “{vehicle}”, task “{task}”, {fuel} L on {worked} ha in one pass, '
                     f'{passes} planned pass(es)')
        if manual:
            statement += f", plot {area} ha"
        if price is not None:
            statement += f", ₹{price}/L"
    return {
        "inputs": inputs, "areaHa": float(area),
        "litresPerHa": _display(fuel / worked, "0.000001"),
        "totalLitres": _display(total),
        "totalCost": _display(total * price, "0.01") if price is not None else None,
        "comparison": _comparison(payload.get("reference"), task, fuel, worked, coverage, price),
        "statement": statement,
    }
