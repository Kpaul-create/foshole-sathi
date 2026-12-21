"""The only Geniffy boundary. No offline store or alternative memory provider."""
from __future__ import annotations

import logging
import os
import re
import threading
import time
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Callable

import httpx
from geniffy import Geniffy

__all__ = ("space_for", "recall", "remember", "forget")

_JOURNAL = "/memories/field-sentences.txt"
_client: Geniffy | None = None
_lock = threading.Lock()
_trace = ContextVar("trace", default=None)
_log = logging.getLogger("farm.geniffy")


@dataclass(frozen=True)
class Recall:
    briefing: str
    lines: tuple[str, ...]
    context: str | None


class _TrackedHTTP(httpx.Client):
    """Measure every wire request, including SDK retries and sources.wait polls."""

    def request(self, method, url, **kwargs):
        operation, publish = _trace.get()
        started = time.monotonic()
        publish(operation, "pending", None, None, None)
        try:
            response = super().request(method, url, **kwargs)
        except Exception as exc:
            ms = round(1000 * (time.monotonic() - started))
            _log.error("%s %s X-Request-ID=unavailable %dms", operation, type(exc).__name__, ms)
            publish(operation, "failed", None, ms, None)
            raise
        ms = round(1000 * (time.monotonic() - started))
        rid = response.headers.get("X-Request-ID")
        ok = response.is_success
        level = logging.INFO if ok else logging.ERROR
        _log.log(level, "%s HTTP %s X-Request-ID=%s %dms", operation,
                 response.status_code, rid or "unavailable", ms)
        publish(operation, "ok" if ok else "failed", rid, ms, response.status_code)
        return response


def _perform(name, publish, fn, *args, **kwargs):
    token = _trace.set((name, publish or (lambda *args: None)))
    try:
        return fn(*args, **kwargs)
    except Exception as exc:
        _log.error("%s failed (%s), X-Request-ID=%s", name, type(exc).__name__,
                   getattr(exc, "request_id", None) or "see HTTP trace")
        raise
    finally:
        _trace.reset(token)


def _shared():
    global _client
    with _lock:
        if _client is None:
            if not os.getenv("GENIFFY_API_KEY", "").strip():
                raise RuntimeError("FATAL: GENIFFY_API_KEY is missing. Set it in the server environment or .env.")
            import sys
            options = {}
            if sys.platform == "emscripten":
                from edge_http import SyncFetch
                options["transport"] = SyncFetch()
            _client = Geniffy(http_client=_TrackedHTTP(timeout=40, trust_env=False, **options),
                              max_retries=0 if options else 1,
                              base_url="https://api.geniffy.com")
        return _client


def _space_name(hashed_phone):
    if not isinstance(hashed_phone, str) or not re.fullmatch(r"[0-9a-f]{64}", hashed_phone):
        raise ValueError("Expected a server-issued phone digest")
    return f"user_{hashed_phone}"


def space_for(hashed_phone: str):
    """The digest comes from the local login record, never the HTTP payload."""
    return _shared().space(_space_name(hashed_phone))


def recall(hashed_phone: str, cue: str, *, journal=False, context=False, publish=None) -> Recall:
    mem = space_for(hashed_phone)
    brief = _perform("recall · briefing", publish, mem.briefing, cue=cue, budget_chars=900)
    lines = ()
    if journal:
        page = _perform("recall · files.get", publish, mem.files.get, _JOURNAL)
        lines = tuple(page.text.split("\n"))
    checked = None
    if context:
        checked = _perform("recall · context", publish, mem.context, cue, limit=12)
    return Recall(brief, lines, checked)


def _learn(mem, source_id, publish):
    source = _perform("remember · sources.wait", publish, mem.sources.wait,
                      source_id, timeout=40)
    if source.status != "learned":
        raise RuntimeError(f"Geniffy did not learn the source ({source.status}). Check the Requests page.")
    return source


def _correct(mem, previous, sentence, publish):
    # Only modify a learned fact with provenance matching this farmer's prior field.
    _learn(mem, previous["source"], publish)
    page = _perform("remember · memories.list", publish, mem.memories.list,
                    labels={"record": previous["record"]}, limit=100)
    facts = [fact for fact in page.memories
             if fact.source is not None and fact.source.id == previous["source"]]
    if not facts:
        # Geniffy can learn a coordinate-only source without extracting a fact.
        # The new dated statement is still written below. Never correct a different source.
        _log.warning("Learned source has no traceable fact. Recording the updated statement as a new source.")
        return
    fact = max(facts, key=lambda f: len(f.text))
    _perform("remember · memories.correct", publish, mem.memories.correct, fact.id, sentence)


def remember(hashed_phone: str, sentence: str, *, record: str, lines=None,
             previous=None, wait=False, publish: Callable | None = None) -> dict:
    """Persist a dated farmer statement. No assistant output, account data or model scores."""
    if not sentence or "\n" in sentence or "\r" in sentence:
        raise ValueError("Expected one dated sentence")
    mem = space_for(hashed_phone)
    if previous is not None:
        _correct(mem, previous, sentence, publish)
    source = _perform("remember · memories.add", publish, mem.memories.add,
                      sentence, external_id=record, labels={"record": record})
    if wait:
        _learn(mem, source.id, publish)
    if lines is not None:
        # Learned facts can be paraphrased. This separate verbatim file is the source
        # for names, speech, dates and history. It contains only farmer sentences.
        _perform("remember · files.put", publish, mem.files.put,
                 _JOURNAL, "\n".join((*lines, sentence)))
    return {"record": record, "source": source.id}


def forget(hashed_phone: str, *, publish=None):
    return _perform("forget · forget_space", publish, _shared().forget_space, _space_name(hashed_phone))
