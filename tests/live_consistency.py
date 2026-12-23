"""Exercise the deployed proxy and real Geniffy using one disposable farm."""
from live_site import live_client, request


def test_tab_fence_edit_conflicts_and_cross_plot_reminder():
    with live_client() as client:
        created = request(client, "onboard", "POST",
                          request(client, "consent", "POST", {"answer": "yes", "language": "en"}))
        try:
            tag = created["sessionTag"]
            client.headers["X-Sathi-Session"] = tag
            state = request(client, "session")
            assert state["sessionTag"] == tag
            for path in ("turn", "logout", "forget"):
                response = client.post("/api/" + path, json={}, headers={"X-Sathi-Session": "older-tab"})
                assert response.status_code == 409 and response.json()["error"] == "session_changed"
            assert client.post("/api/onboard", json={}).status_code == 409

            def turn(op, **kwargs):
                nonlocal state
                state = request(client, "turn", "POST",
                                dict(op=op, version=state["version"], language="en", **kwargs))

            def ask(question):
                return request(client, "agent", "POST", {
                    "question": question, "language": "en",
                    "selection": dict(slot=0, version=state["version"], revision=revision),
                })

            field = dict(name="Pond", crop="dhan", season="aman", stage="young",
                         stageCode="young", soil="clay", sown="today", sownDate=state["day"])
            invalid = client.post("/api/turn", json=dict(version=0, op="profile", field=field, language=[]))
            assert invalid.status_code == 422
            turn("profile", field=field, slot=0)
            ring = [[22.43, 88.51], [22.431, 88.51], [22.431, 88.511], [22.43, 88.511]]
            first = client.put("/api/geo/0", json={"geometry": ring}, headers={"X-Sathi-Boundary": "absent"})
            assert first.status_code == 200 and first.json()["areaHa"] == 1.1374
            revision = first.json()["updatedAt"]
            stale = {"X-Sathi-Boundary": "absent"}
            assert client.put("/api/geo/0", json={"geometry": ring[:3]}, headers=stale).status_code == 409
            assert client.delete("/api/geo/0", headers=stale).status_code == 409
            assert request(client, "geo")["fields"]["0"]["updatedAt"] == revision

            turn("report", words="white spots on leaves")
            turn("done", words="done", confirmed=True)
            turn("profile", field=dict(field, name="North Pond", crop="alu"), slot=1)
            assert state["active"] == 1
            turn("clock", days=10)
            assert state["step"] == "due" and state["active"] == 0
            state = request(client, "session")
            assert state["active"] == state["field"]["slot"] == 0
            assert "1.1374 ha" in ask("What is my area?")["reply"]
            other = ask("What is the area of North Pond?")
            assert other["slot"] == 1 and "no saved boundary" in other["reply"]
            assert request(client, "session")["active"] == 0
            turn("outcome", words="👍")
            assert state["step"] == "better"
            task = request(client, "tasks", "POST", dict(slot=0, title="Check the leaves", detail="", due="Today"))
            assert client.post("/api/tasks/" + task["id"] + "/done").status_code == 200
            assert not request(client, "tasks")["tasks"]
            assert client.post("/api/tasks/" + task["id"] + "/done").status_code == 200
            stock = dict(item="dhan", quantity="2", category="seed", storage="dry bag",
                         statement="two bags of dhan")
            item = request(client, "inventory", "POST", stock)
            target = "inventory/" + item["id"]
            assert "uid" not in request(client, target, "PUT", stock)
            edited = request(client, target, "PUT", dict(stock, quantity="3", statement="three bags of dhan"))
            assert edited["quantity"] == "3"
            assert client.delete("/api/" + target).status_code == 200
            assert not request(client, "inventory")["items"]
            headers = {"X-Sathi-Boundary": revision}
            assert client.delete("/api/geo/0", headers=headers).status_code == 200
            assert not request(client, "geo")["fields"]
            logs = request(client, "memory-log")["calls"]
            assert any(c["rid"] and "briefing" in c["name"] for c in logs)
            print("Stale sessions, stale outlines, Day 10 plot focus and named questions passed.")
        finally:
            client.headers.pop("X-Sathi-Session", None)
            assert request(client, "forget", "POST", {})["forgotten"]
