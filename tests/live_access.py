"""A real throwaway farm session, including revocation and a reopened diary."""
from live_site import live_client, request


def test_shared_phone():
    with live_client() as first, live_client() as second:
        request(first,"onboard","POST",request(first,"consent","POST",{"answer":"yes","language":"en"}))
        active=first
        try:
            code=request(first,"private-code","POST",{})["code"]
            fresh=request(first,"private-code","POST",{})["code"]
            assert second.post("/api/recover",json={"code":code}).status_code==403
            day=request(first,"session")["day"]
            field=dict(name="by the pond",crop="dhan",season="aman",stage="young",soil="clay",
                       sown="today",sownDate=day,stageCode="young")
            def update(version,op,**values):
                return request(active,"turn","POST",dict(version=version,op=op,**values))
            update(0,"profile",field=field)
            assert first.put("/api/geo/0",json={"geometry":[[22,88],[22.001,88.002],[22,88.002],[22.002,88]]}).status_code==422
            assert not request(first,"geo")["fields"]
            assert update(1,"report",words="white spots on leaves")["step"]=="spots"
            assert update(2,"done",confirmed=True,words="done")["step"]=="wait"
            request(second,"recover","POST",{"code":fresh})
            active=second
            assert not request(first,"session")["signedIn"]
            assert request(second,"session")["field"]["name"]=="by the pond"
            assert update(3,"clock",days=10)["step"]=="due"
            assert update(4,"outcome",words="👍")["step"]=="better"
            assert update(5,"warning",words="cyclone warning")["step"]=="warning"
            update(6,"clear",words="official all-clear",confirmed=True)
            update(7,"damage",slot=0,words="water in my field")
            request(second,"logout","POST",{})
            assert not request(second,"session")["signedIn"]
            request(second,"recover","POST",{"code":fresh})
            assert request(second,"session")["events"][-1]["words"]=="water in my field"
        finally:
            if request(active,"session")["signedIn"]:
                request(active,"forget","POST",{})
        assert first.post("/api/recover",json={"code":fresh}).status_code==403
