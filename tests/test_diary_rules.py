from datetime import date, timedelta
import hashlib

import pytest

from src.server.accounts import Account, ConsentTickets, Login, Problem
from src.server.diary import profile_sentence, read_diary, scheduled
from src.server.farm_store import FarmStore
from src.server.language import issue_text_consent


def test_day_ten_followup_is_derived_from_the_confirmed_action():
    today = date.today()
    events = [
        {"kind": "profile", "slot": 0, "date": (today - timedelta(days=12)).isoformat(), "newCycle": False},
        {"kind": "done", "slot": 0, "date": (today - timedelta(days=10)).isoformat(), "newCycle": False},
        {"kind": "inventory", "slot": 0, "date": (today - timedelta(days=1)).isoformat(), "newCycle": False},
    ]

    due = scheduled(events, today.isoformat())

    assert due == [{"slot": 0, "due": today.isoformat(), "ready": True}]


def test_verbatim_plot_words_are_reconstructed_from_the_geniffy_journal():
    said = {
        "name": "the field by the pond",
        "crop": "dhan",
        "season": "aman",
        "soil": "কাদা মাটি",
        "sown": "বর্ষার শুরুতে",
        "stage": "কুশি গজাচ্ছে",
    }
    note = profile_sentence("2026-12-16", said)
    account = Account(uid="a" * 64)
    account.index = [{
        "kind": "profile",
        "slot": 0,
        "date": "2026-12-16",
        "stage": "growing",
        "sown": "2026-10-28",
        "sha": hashlib.sha256(note.encode()).hexdigest(),
    }]

    fields, events = read_diary(account, (note,))

    assert fields[0]["name"] == "the field by the pond"
    assert fields[0]["crop"] == "dhan"
    assert fields[0]["stage"] == "কুশি গজাচ্ছে"
    assert events[0]["words"] == "the field by the pond"


def test_telegram_pairing_uses_a_short_lived_code_from_the_local_login(tmp_path):
    login = Login(tmp_path)
    farmer = login.create()
    browser_session = login.register(farmer)
    code = login.issue_code(farmer.uid)

    paired_session = login.redeem(code)
    assert login.authenticate(paired_session) == farmer.uid
    login.bind_telegram(farmer.uid, "123456789")
    assert login.telegram_owner("123456789") == farmer.uid
    assert login.authenticate(browser_session) == farmer.uid

    with pytest.raises(Problem):
        login.redeem(code)


def test_spoken_consent_ticket_is_single_use():
    consent = ConsentTickets()
    ticket = consent.issue()

    assert consent.consume(ticket)
    assert not consent.consume(ticket)
    assert not consent.consume("not-a-spoken-consent")


@pytest.mark.parametrize(("answer", "language"), [("yes", "en"), ("হ্যাঁ", "bn")])
def test_typed_consent_issues_single_use_ticket(answer, language):
    consent = ConsentTickets()

    ticket = issue_text_consent(consent, answer, language)

    assert consent.consume(ticket)
    assert not consent.consume(ticket)


def test_typed_consent_requires_an_explicit_supported_answer():
    consent = ConsentTickets()

    with pytest.raises(Problem):
        issue_text_consent(consent, "maybe", "en")
    with pytest.raises(Problem):
        issue_text_consent(consent, "yes", "fr")


def test_farm_profile_keeps_area_words_and_requires_explicit_gemini_consent(tmp_path):
    store = FarmStore(tmp_path / "farm.sqlite3", tmp_path / "photos")
    owner = "a" * 64

    profile = store.save_profile(owner, {
        "areaValue": 2.5, "areaUnit": "acre", "areaWords": "about two and a half acres",
        "language": "en", "geminiAllowed": True,
    })

    assert profile["area_value"] == 2.5
    assert profile["area_words"] == "about two and a half acres"
    assert profile["gemini_allowed"] == 1
    assert store.profile("b" * 64)["gemini_allowed"] == 0


def test_inventory_statements_remain_verbatim_and_private(tmp_path):
    store = FarmStore(tmp_path / "farm.sqlite3", tmp_path / "photos")
    owner = "a" * 64
    statement = "আমার কাছে ২ বস্তা dhan আছে, রান্নাঘরের পাশে শুকনো জায়গায় রেখেছি"

    item = store.save_inventory(owner, {
        "item": "dhan", "quantity": "২ বস্তা", "category": "seed",
        "storage": "রান্নাঘরের পাশে শুকনো জায়গা", "statement": statement,
    })

    assert item["statement"] == statement
    assert store.inventory("b" * 64) == []
    store.delete_inventory(owner, item["id"])
    assert store.inventory(owner) == []


def test_geniffy_source_links_are_private_and_erased_with_the_farm(tmp_path):
    store = FarmStore(tmp_path / "farm.sqlite3", tmp_path / "photos")
    owner = "a" * 64
    store.save_memory_source(owner, "inventory-seed", {
        "record": "stock-seed", "source": "geniffy-source-id",
    })

    assert store.memory_source(owner, "inventory-seed") == {
        "record": "stock-seed", "source": "geniffy-source-id",
    }
    assert store.memory_source("b" * 64, "inventory-seed") is None
    store.forget(owner)
    assert store.memory_source(owner, "inventory-seed") is None


def test_photo_records_are_owner_scoped_and_deleted_with_their_files(tmp_path):
    store = FarmStore(tmp_path / "farm.sqlite3", tmp_path / "photos")
    owner = "a" * 64
    photo = store.save_photo(
        owner, slot=0, plot_name="the field by the pond", crop="dhan", season="aman",
        stage="growing", caption="white spots on leaves", image_bytes=b"test-image",
        guess={"category": "plant", "label": "leaf", "confidence": 0.81},
    )

    assert store.photos("b" * 64) == []
    assert store.photo_path(owner, photo["id"]).read_bytes() == b"test-image"
    store.forget(owner)
    assert not (tmp_path / "photos" / owner).exists()
