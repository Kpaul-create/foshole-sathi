"""Local-only test of a staged migration. Never sends the real demo database."""
import os
from scripts.migrate_demo import export,check
from src.server.accounts import Login
from src.server.farm_store import FarmStore
from live_site import live_client,request


def test_migrate_session(tmp_path):
    url=os.environ["SATHI_SITE"]
    assert url=="http://127.0.0.1:8776"
    login=Login(tmp_path)
    farmer=login.create()
    cookie=login.register(farmer)
    code=login.new_private_code(farmer.uid)
    store=FarmStore(tmp_path/"farm.sqlite3",tmp_path/"files")
    store.change_language(farmer.uid,"en")
    check(export(tmp_path),url)
    with live_client() as client:
        client.cookies.set("sathi_session",cookie,domain="127.0.0.1",path="/")
        state=request(client,"session")
        assert state["signedIn"] and state["language"]=="en"
        request(client,"logout","POST",{})
        request(client,"recover","POST",{"code":code})
        assert request(client,"forget","POST",{})["forgotten"]
