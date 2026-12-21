from live_site import live_client, request
def test_cloud_speak():
    with live_client() as c:
        request(c,'onboard','POST',request(c,'consent','POST',{'answer':'yes','language':'bn'}))
        try:
            r=c.post('/api/speak',json={'language':'bn','text':'আমার জমির কথা বলুন।'})
            print('Voice',r.status_code,len(r.content),r.text[:220] if r.status_code!=200 else 'ok')
            assert r.status_code==200 and len(r.content)>1500
        finally:
            request(c,'forget','POST',{})
