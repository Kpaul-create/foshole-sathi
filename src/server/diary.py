"""Only farmer-confirmed words go into the remote text journal."""
from __future__ import annotations

from datetime import date, timedelta
import hashlib
import json
import re

from .accounts import Account, require, Problem
from .language import classify, done, normal
from src.memory.memory import recall, remember

FIELDS = ("name", "crop", "season", "soil", "sown", "stage")
STAGES = {"young", "growing", "flower", "ripe"}
ACTIONS = {"profile", "select", "report", "done", "outcome", "damage", "undamaged", "inventory"}


def exact(text, limit=64):
    # Reject invalid input rather than silently rewriting words or spacing.
    require(isinstance(text, str) and text.strip() and len(text) <= limit, "words")
    require(not re.search(r"[\x00-\x1f\x7f\u2028\u2029]", text), "words")
    return text


def quoted(text):
    return json.dumps(text, ensure_ascii=False)


def sentence(day, words, plot):
    return f"On {day} farmer said {quoted(words)} about {quoted(plot)}."


def profile_sentence(day, field):
    body = ", ".join(f"{key} {quoted(field[key])}" for key in FIELDS)
    return f'On {day} farmer said {body} about {quoted(field["name"])}.'


def completed_action(words):
    """Only explicit confirmation of an approved spray earns the approval label."""
    answer = normal(words)
    if answer in ("i used the approved spray", "অনুমোদিত স্প্রে করেছি"):
        return "approved_spray"
    if answer in ("i sprayed", "spray done", "স্প্রে করেছি", "আমি স্প্রে করেছি"):
        return "spray"
    # The sole task proposed for leaf spots is to show a leaf to an adviser.
    return "adviser"


def read_diary(account, lines):
    # Join only by committed sequence number. Do not substitute generated summaries
    # for original words, even if a provider has not yet finished learning them.
    require(len(lines) == len(account.index), "journal", 502)
    events = []
    fields = {}
    for meta, raw in zip(account.index, lines):
        require(hashlib.sha256(raw.encode()).hexdigest() == meta["sha"], "journal", 502)
        values = [json.loads(token) for token in re.findall(r'"(?:[^"\\]|\\.)*"', raw)]
        kind, slot = meta["kind"], meta["slot"]
        if kind == "profile":
            require(len(values) == len(FIELDS)+1, "journal", 502)
            field = dict(zip(FIELDS, values))
            field.update(slot=slot, stageCode=meta["stage"], sownDate=meta["sown"])
            fields[slot] = field
        else:
            require(len(values) == 2 and slot in fields, "journal", 502)
        events.append({"kind": kind, "date": meta["date"], "slot": slot, "newCycle": meta.get("newCycle", False),
                       "words": values[0], "plot": values[-1]})
        if kind == "done":
            events[-1]["action"] = completed_action(values[0])
    return list(fields.values()), events


def next_day(iso, n):
    return (date.fromisoformat(iso) + timedelta(days=n)).isoformat()


def latest_for(events, slot):
    for event in reversed(events):
        if event["slot"] != slot:
            continue
        if event.get("newCycle", False):
            return None
        if event["kind"] not in {"profile", "damage", "undamaged", "select", "weather", "inventory"}:
            return event
    return None


def scheduled(events, day):
    visits = []
    for slot in sorted({e["slot"] for e in events}):
        event = latest_for(events, slot)
        if event and event["kind"] == "done":
            due = next_day(event["date"], 10)
            visits.append({"slot": slot, "due": due, "ready": day >= due})
    return sorted(visits, key=lambda v: v["due"])


def remaining_damage_slots(fields, events):
    """The most recent weather entry is the all-clear when the account is in 'hit'."""
    answered = set()
    for event in reversed(events):
        if event["kind"] == "weather":
            break
        if event["kind"] in {"damage", "undamaged"}:
            answered.add(event["slot"])
    return [f["slot"] for f in fields if f["slot"] not in answered]


def current_history(events, slot):
    """The historical log stays intact, but a new crop starts with a clean summary."""
    history = []
    for event in reversed(events):
        if event["slot"] != slot:
            continue
        if event.get("newCycle"):
            break
        history.append(event)
    return history


def focused_slot(account):
    """Use the diary's focus for record lookups without fetching the transcript again."""
    _, _, slot = report_stage(account, account.index, account.index)
    return account.active if slot is None else slot


def report_stage(account, fields, events):
    day = account.day.isoformat()
    if not fields:
        return "setup", day, None
    if account.storm:
        return account.storm, day, account.active
    visits = scheduled(events, day)
    if visits and visits[0]["ready"]:
        return "due", day, visits[0]["slot"]
    latest = latest_for(events, account.active)
    if not latest:
        return "listen", day, account.active
    kind = latest["kind"]
    if kind == "done":
        return "wait", next_day(latest["date"], 10), account.active
    if kind == "better":
        check = next_day(latest["date"], 2)
        return ("check", day, account.active) if check <= day else ("better", check, account.active)
    return kind, day, account.active


def snapshot(account, fields, events, *, override=None):
    day = account.day.isoformat()
    key, when, slot = report_stage(account, fields, events)
    if override and not account.storm and key != "due":
        key, when = override, day
    selected = next((f for f in fields if f["slot"] == slot), None)
    history = current_history(events, slot)
    problem = next((e for e in history if e["kind"] in {"spots", "pests", "water", "dry"}), None)
    applied = None
    for entry in history:
        if entry is problem:
            break
        if entry["kind"] == "done":
            applied = entry
            break
    inventory = next((e for e in history if e["kind"] == "inventory"), None)
    remaining = remaining_damage_slots(fields, events) if account.storm == "hit" else []
    return {"joined": True, "day": day, "age": account.age, "version": account.version,
            "fields": fields, "active": slot if selected else account.active, "field": selected, "step": key,
            "when": when, "visits": scheduled(events, day), "storm": account.storm,
            "remainingDamageSlots": remaining, "warningSteps": [],
            "problem": problem, "applied": applied, "inventory": inventory, "events": events[-60:]}


def inspect(account, publish, *, cue="Recall the farmer's current plots, crops and last completed work.",
            context=False, include_briefing=False):
    result = recall(account.uid, cue, journal=bool(account.index), context=context, publish=publish)
    fields, events = read_diary(account, result.lines)
    state = snapshot(account, fields, events)
    if context:
        state["context"] = result.context
    if include_briefing:
        state["briefing"] = result.briefing
    return state


def clock(account, days):
    require(type(days) is int and 1 <= days <= 365 and account.offset + days <= 3650, "clock")
    account.offset += days


def profile(account, payload, fields):
    item = payload.get("field")
    require(type(item) is dict, "field")
    require(set(item) == set(FIELDS) | {"stageCode", "sownDate"}, "field")
    for key in FIELDS:
        exact(item[key], 58)
    require(isinstance(item["stageCode"], str) and item["stageCode"] in STAGES, "field")
    try:
        sowing = date.fromisoformat(item["sownDate"])
    except (ValueError, TypeError) as exc:
        raise Problem("date") from exc
    require(sowing <= account.day and (account.day - sowing).days <= 730, "date")
    slot = payload.get("slot", len(fields))
    require(type(slot) is int and 0 <= slot <= len(fields) and slot < 8, "field")
    require(not any(f["slot"] != slot and f["name"] == item["name"] for f in fields), "duplicate")
    return item, slot


def recover_pending(login, uid, publish):
    """Under the farmer lock, reconcile an interrupted remote append before reading."""
    op = login.pending(uid)
    if not op:
        return
    target = Account(**op["state"])
    current = login.get(uid)
    require(current.version == target.version and current.index == target.index, "stale", 409)
    note = op["note"]
    # A first-ever append has no predecessor file. Replaying its exact one-line PUT is safe.
    result = recall(uid, note, journal=bool(target.index), publish=publish)
    count = len(target.index)
    lines = result.lines
    read_diary(target, lines[:count])
    require(lines[count:] in ((), (note,)), "journal", 502)
    saved = remember(uid, note, record=op["record"], previous=op["previous"],
                     lines=lines[:count], publish=publish)
    target.index.append({**op["meta"], **saved})
    login.save(target)


def turn(account: Account, payload: dict, publish, *, stage=None):
    op = payload.get("op")
    require(type(payload.get("version")) is int and payload.get("version") == account.version, "stale", 409)
    require(isinstance(op, str) and op in ACTIONS | {"clock", "warning", "clear", "resume"}, "invalid")
    words = payload.get("words")
    # Free speech goes to briefing unmodified. Buttons use their confirmed labels.
    if words is not None:
        exact(words, 260)
    if op == "profile":
        require(isinstance(payload.get("field"), dict), "field")
        cue = " · ".join(exact(payload["field"].get(k)) for k in FIELDS)
    else:
        cue = words or {"clock": "Recall the plot and what the farmer did for the next visit",
                        "warning": "Recall all my plots, their crops, sowing dates and stages for a cyclone",
                        "clear": "Which plots could have storm damage?",
                        "select": "Recall my selected field", "resume": "Recall my current diary"}.get(op, op)
    result = recall(account.uid, cue, journal=bool(account.index), publish=publish)
    fields, events = read_diary(account, result.lines)
    step, _, focused = report_stage(account, fields, events)
    day = account.day.isoformat()
    if op == "clock":
        clock(account, payload.get("days"))
        return snapshot(account, fields, events)
    require(fields or op == "profile", "field")
    if op == "warning":
        require(words, "words")
        account.storm = "warning"
        slot = account.active
        meta = {"date": day, "kind": "weather", "slot": slot}
        note = sentence(day, words, fields[slot]["name"])
        meta["sha"] = hashlib.sha256(note.encode()).hexdigest()
        record = f"fact-{len(account.index)}-{meta['sha'][:14]}"
        if stage:
            stage(account, note, meta, record, None)
        saved = remember(account.uid, note, record=record, lines=result.lines, publish=publish)
        account.index.append({**meta, **saved})
        fields, events = read_diary(account, result.lines + (note,))
        return snapshot(account, fields, events)
    if op == "clear":
        require(account.storm == "warning" and payload.get("confirmed") is True and words, "warning")
        account.storm = "hit"
        slot = account.active
        meta = {"date": day, "kind": "weather", "slot": slot}
        note = sentence(day, words, fields[slot]["name"])
        meta["sha"] = hashlib.sha256(note.encode()).hexdigest()
        record = f"fact-{len(account.index)}-{meta['sha'][:14]}"
        if stage:
            stage(account, note, meta, record, None)
        saved = remember(account.uid, note, record=record, lines=result.lines, publish=publish)
        account.index.append({**meta, **saved})
        fields, events = read_diary(account, result.lines + (note,))
        return snapshot(account, fields, events)
    if account.storm == "warning":
        require(op == "select", "warning", 409)
    elif account.storm == "hit":
        require(op in ("damage", "undamaged"), "warning", 409)
    else:
        require(op not in ("damage", "undamaged"), "warning")
    require(step != "due" or op == "outcome", "pending", 409)
    if op == "resume":
        require(step not in {"wait", "spots"}, "pending", 409)
        return snapshot(account, fields, events, override="listen")
    meta = {"date": day, "kind": op}
    previous = None
    override = None
    slot = account.active
    if op == "select":
        slot = payload.get("slot")
        require(type(slot) is int and 0 <= slot < len(fields), "field")
        require(account.active != slot, "duplicate")
        account.active = slot
        return snapshot(account, fields, events)
    if op == "profile":
        item, slot = profile(account, payload, fields)
        if slot < len(fields) and op == "profile":
            prior = fields[slot]
            require(any(prior[k] != item[k] for k in (*FIELDS, "stageCode", "sownDate")), "duplicate")
            if any(prior[k] != item[k] for k in ("season", "crop", "sownDate")):
                # A different crop cycle on the same plot must never inherit an old spray.
                require(not any(v["slot"] == slot for v in scheduled(events, day)), "pending", 409)
                meta["newCycle"] = True
            if any(prior[k] != item[k] for k in ("season", "crop", "name")):
                previous = next(
                    (entry for entry in reversed(account.index)
                     if entry["kind"] == "profile" and entry["slot"] == slot),
                    None,
                )
        account.active = slot
        meta.update(kind="profile", sown=item["sownDate"], stage=item["stageCode"])
        note = profile_sentence(day, item)
    else:
        require(words, "words")
        if op == "report":
            require(step not in ("wait", "due"), "pending", 409)
            field = fields[slot]
            kind = classify(words, result.briefing, field["name"] + " · " + field["crop"])
            if kind == "warning":
                account.storm = "warning"
                kind = "weather"
            meta["kind"] = kind
        elif op == "done":
            require(step == "spots" and done(words) and payload.get("confirmed") is True, "confirm")
        elif op == "outcome":
            require(step == "due", "early", 409)
            slot = focused
            if words in ("👍", "👎"):
                outcome = "better" if words == "👍" else "worse"
            else:
                outcome = classify(words, result.briefing, fields[slot]["name"], followup=True)
                require(outcome in ("better", "same", "worse"), "outcome")
            meta["kind"] = outcome
            account.active = slot
        elif op in ("damage", "undamaged"):
            slot = payload.get("slot")
            require(type(slot) is int and 0 <= slot < len(fields), "field")
            remaining = remaining_damage_slots(fields, events)
            require(slot in remaining, "duplicate", 409)
            remaining.remove(slot)
            account.storm = "hit" if remaining else ""
            account.active = remaining[0] if remaining else slot
            override = op
        note = sentence(day, words, fields[slot]["name"])
    meta["slot"] = slot
    meta["sha"] = hashlib.sha256(note.encode()).hexdigest()
    record = f"fact-{len(account.index)}-{meta['sha'][:14]}"
    if stage:
        stage(account, note, meta, record, previous)
    saved = remember(account.uid, note, record=record, lines=result.lines, previous=previous, publish=publish)
    account.index.append({**meta, **saved})
    fields, events = read_diary(account, result.lines + (note,))
    return snapshot(account, fields, events, override=override)
