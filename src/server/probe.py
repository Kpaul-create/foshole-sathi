"""Live and mandatory. This runs before the HTTP socket accepts requests."""
import logging
import secrets
from datetime import date

from src.memory.memory import forget, recall, remember


def prove_connection():
    uid = secrets.token_hex(32)
    marker = "Nodi" + secrets.token_hex(5)
    note = f'On {date.today()} farmer said "My test rice plot is named {marker}" about "{marker}".'
    from src.memory.memory import space_for
    space_for(uid)
    try:
        remember(uid, note, record="startup-" + marker, wait=True)
        result = recall(uid, "What is the name of my test rice plot?")
        if marker.lower() not in result.briefing.lower():
            raise RuntimeError("Geniffy briefing did not contain the unique test plot name")
    finally:
        forget(uid)
    logging.getLogger("farm").info("Geniffy startup proof passed. Temporary test space erased.")
