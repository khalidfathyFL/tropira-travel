"""Storage for agent data (customers, quotes).

MongoDB when MONGODB_URI is set (e.g. a free MongoDB Atlas M0 cluster, shared by every agent's
app); otherwise JSON files in the data folder, so the app works before a database is set up.
"""

import json
import os
import re
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

COLLECTIONS = {"customers", "quotes"}
_lock = threading.Lock()
_store = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class LocalStore:
    kind = "local"

    def __init__(self, folder: Path):
        self.folder = folder
        folder.mkdir(parents=True, exist_ok=True)

    def _path(self, coll: str) -> Path:
        return self.folder / f"{coll}.json"

    def _read(self, coll: str) -> list[dict]:
        p = self._path(coll)
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else []

    def _write(self, coll: str, docs: list[dict]) -> None:
        tmp = self._path(coll).with_suffix(".tmp")
        tmp.write_text(json.dumps(docs, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self._path(coll))

    def find(self, coll: str, where: dict | None = None, text: str | None = None) -> list[dict]:
        with _lock:
            docs = self._read(coll)
        if where:
            docs = [d for d in docs if all(d.get(k) == v for k, v in where.items())]
        if text:
            t = text.lower()
            docs = [d for d in docs if t in " ".join(str(d.get(k, "")) for k in ("name", "phone", "email", "title", "customer_name")).lower()]
        return sorted(docs, key=lambda d: d.get("updated", ""), reverse=True)

    def get(self, coll: str, doc_id: str) -> dict | None:
        with _lock:
            return next((d for d in self._read(coll) if d["id"] == doc_id), None)

    def save(self, coll: str, doc: dict) -> dict:
        with _lock:
            docs = self._read(coll)
            docs = [d for d in docs if d["id"] != doc["id"]] + [doc]
            self._write(coll, docs)
        return doc

    def delete(self, coll: str, doc_id: str) -> bool:
        with _lock:
            docs = self._read(coll)
            kept = [d for d in docs if d["id"] != doc_id]
            self._write(coll, kept)
        return len(kept) != len(docs)


class MongoStore:
    kind = "mongodb"

    def __init__(self, uri: str):
        from pymongo import MongoClient

        self.client = MongoClient(uri, serverSelectionTimeoutMS=6000, appname="TropiraTravel")
        self.client.admin.command("ping")  # fail fast on a bad URI or blocked network
        self.db = self.client[os.getenv("MONGODB_DB", "tropira")]
        self.db.customers.create_index("updated")
        self.db.quotes.create_index([("customer_id", 1), ("updated", -1)])

    def find(self, coll: str, where: dict | None = None, text: str | None = None) -> list[dict]:
        q = dict(where or {})
        if text:
            rx = {"$regex": re.escape(text), "$options": "i"}
            q["$or"] = [{"name": rx}, {"phone": rx}, {"email": rx}, {"title": rx}, {"customer_name": rx}]
        return list(self.db[coll].find(q, {"_id": 0}).sort("updated", -1).limit(500))

    def get(self, coll: str, doc_id: str) -> dict | None:
        return self.db[coll].find_one({"id": doc_id}, {"_id": 0})

    def save(self, coll: str, doc: dict) -> dict:
        self.db[coll].replace_one({"id": doc["id"]}, doc, upsert=True)
        return doc

    def delete(self, coll: str, doc_id: str) -> bool:
        return self.db[coll].delete_one({"id": doc_id}).deleted_count > 0


def data_dir() -> Path:
    return Path(os.getenv("TROPIRA_DATA_DIR") or Path(__file__).parent / "data")


def store():
    """The active store: MongoDB if MONGODB_URI works, else local files."""
    global _store
    if _store is None:
        uri = os.getenv("MONGODB_URI", "").strip()
        if uri:
            try:
                _store = MongoStore(uri)
            except Exception:
                _store = LocalStore(data_dir() / "db")
                _store.error = "Couldn't connect to MongoDB; saving on this PC for now."
        else:
            _store = LocalStore(data_dir() / "db")
    return _store


def reset() -> None:
    """Reconnect after the settings change."""
    global _store
    _store = None


def test_uri(uri: str) -> str | None:
    """None if the URI connects, else a short reason."""
    try:
        MongoStore(uri)
        return None
    except Exception as e:
        msg = str(e).split("\n")[0]
        return msg[:160]


def new_doc(coll: str, fields: dict) -> dict:
    assert coll in COLLECTIONS
    now = _now()
    return {**fields, "id": uuid.uuid4().hex[:12], "created": now, "updated": now}


def touch(doc: dict, fields: dict) -> dict:
    keep = {k: doc[k] for k in ("id", "created") if k in doc}
    return {**doc, **fields, **keep, "updated": _now()}
