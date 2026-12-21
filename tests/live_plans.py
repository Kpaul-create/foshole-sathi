"""Run explicitly against the deployed API. No farmer credentials are used."""
from datetime import date,timedelta

import httpx

from live_site import live_client, request


def test_two_automatic_plans():
    with live_client() as c:
        request(c,'onboard','POST',request(c,'consent','POST',{'answer':'yes','language':'en'}))
        try:
            request(c,'farm','PATCH',{'language':'en'})
            state=request(c,'session')
            day=date.fromisoformat(state['day'])
            plans=[]
            for slot,(name,crop,y,x) in enumerate([('River test','dhan',22.43,88.51),('North test','alu',25.01,88.14)]):
                field=dict(name=name,crop=crop,season='winter',stage='growing',stageCode='growing',
                           soil='unknown',sown='last month',sownDate=(day-timedelta(days=30)).isoformat())
                state=request(c,'turn','POST',dict(op='profile',version=state['version'],slot=slot,field=field))
                ring=[[y,x],[y+.001,x],[y+.001,x+.001],[y,x+.001]]
                old=request(c,'geo/'+str(slot),'PUT',{'geometry':ring})
                if slot:
                    ring[2][1]+=.0004
                    request(c,'geo/1','PUT',{'geometry':ring})
                    stale=dict(purpose='plot_plan',slot=slot,revision=old['updatedAt'],language='en')
                    assert c.post('/api/agent',json=stale).status_code==409
                plan=request(c,'growing?overview=true&slot='+str(slot))
                plans.append(plan)
                trade=plan['trade']
                print(name,plan['area'],plan['weather']['time'],trade['slug'],len(trade['prices']),trade['contacts'][0]['name'],flush=True)
                assert plan['slot']==slot and plan['crop']==crop
                assert trade['prices'] and trade['slug']==['paddy-common','potato'][slot]
                assert plan['soil']['located'] and not plan['reports']
                assert abs(plan['weather']['location']['lat']-y)<.002
            assert plans[0]['area']!=plans[1]['area']
            changes=request(c,'changes')
            assert changes['boundaries']=={str(i):p['revision'] for i,p in enumerate(plans)}
            def lookup(slot):
                return dict(question='What is the area?',language='en',
                            selection=dict(slot=slot,version=state['version'],revision=plans[slot]['revision']))
            previous=lookup(1)
            answer=request(c,'agent','POST',previous)
            assert answer['slot']==1 and str(plans[1]['area']) in answer['reply']
            state=request(c,'turn','POST',dict(op='select',slot=0,version=state['version']))
            assert request(c,'session')['active']==0
            assert c.post('/api/agent',json=previous).status_code==409
            invalid=lookup(0)
            invalid['selection']['revision']=plans[1]['revision']
            assert c.post('/api/agent',json=invalid).status_code==409
            answer=request(c,'agent','POST',lookup(0))
            assert answer['slot']==0 and str(plans[0]['area']) in answer['reply']
            named=request(c,'agent','POST',{**lookup(0),'question':'What is the area of North test?'})
            assert named['slot']==1 and str(plans[1]['area']) in named['reply']
            assert request(c,'session')['active']==0
            assert c.get('/api/markets?prices=true&slot=0&commodity=anything').status_code==422
            payload=dict(purpose='plot_plan',slot=0,revision=plans[0]['revision'],language='en')
            assert c.post('/api/agent',json=payload).status_code==403
            request(c,'farm','PUT',dict(areaValue=None,areaUnit='acre',areaWords='',language='en',geminiAllowed=True))
            answer=request(c,'agent','POST',payload)
            print('AI',answer['reply'][:190],flush=True)
            assert not answer['offline'] and answer['slot']==0 and 'North test' not in answer['reply']
            logs=request(c,'memory-log')['calls']
            assert any(x['rid'] and 'briefing' in x['name'] for x in logs)
        finally:
            assert request(c,'forget','POST',{})['forgotten']
