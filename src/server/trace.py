"""Per-login live call feed. Never keep request bodies, farmer names or credentials."""
from collections import deque
from datetime import datetime
from itertools import count
from time import time
import threading
from zoneinfo import ZoneInfo


class CallLog:
    def __init__(self):
        self.calls = {}
        self.lock = threading.Lock()
        self.ids = count(int(time()*1000))

    def for_user(self, uid):
        def publish(name, status, rid, ms, http):
            with self.lock:
                rows = self.calls.setdefault(uid, deque(maxlen=90))
                now = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%H:%M:%S")
                rows.append({"id": next(self.ids), "name": name, "status": status,
                             "rid": rid, "ms": ms, "http": http, "time": now})
        return publish

    def since(self, uid, cursor):
        with self.lock:
            return [entry for entry in self.calls.get(uid, ()) if entry["id"] > cursor]

    def clear(self, uid):
        with self.lock:
            self.calls.pop(uid, None)
