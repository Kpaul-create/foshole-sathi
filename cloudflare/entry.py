from workers import WorkerEntrypoint, DurableObject, Response
from pyodide.ffi import run_sync, to_js
import js
import asyncio, base64, json, os, sys, re, time, traceback
from pathlib import Path
from libdata import BUNDLE
lib=Path("/tmp/farm.zip")
lib.write_bytes(base64.b64decode(BUNDLE))
sys.path.insert(0,str(lib))
# /tmp is request-scoped in workerd. Import the full lazy dependency set
# while creating the Python snapshot, before the temporary archive expires.
import api, records
import src.server.growing
import edge_tts.config, edge_tts.protocol, edge_tts.drm, edge_tts.constants
from src.server import agent
from edge_http import offload
agent._KB = records.KB
api.offload=offload

import hmac, inspect, secrets
from types import SimpleNamespace
from urllib.parse import urlsplit, parse_qs
from src.server.accounts import require, Problem
from storage import Accounts, Farms, Tickets, import_records

def response(data, status=200, headers=None):
    return Response(json.dumps(data, ensure_ascii=False), status=status,
                    headers={"Content-Type":"application/json","Cache-Control":"private, no-store",
                             "X-Content-Type-Options":"nosniff","X-Sathi-Origin":"cloud",**(headers or {})})

def bodyless(method, path):
    # Workers can expose an empty stream even when the browser sends no
    # Content-Length. These handlers never need to consume the body.
    return method == "DELETE" or (method == "POST" and (
        path in ("/api/forget", "/api/private-code", "/api/logout", "/internal/probe")
        or re.fullmatch(r"/api/tasks/[A-Za-z0-9_-]{1,64}/done", path) is not None
    ))


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        path=urlsplit(request.url).path
        admin=getattr(self.env,"DEPLOY_TOKEN","") or ""
        authorised=bool(admin and hmac.compare_digest(request.headers.get("X-Deploy") or "",admin))
        if path.startswith("/internal/") or getattr(self.env,"STAGING","")!="0":
            if not authorised:
                return response({"error":"missing"},404)
        origin=request.headers.get("origin")
        if (origin and origin!=urlsplit(request.url).scheme+"://"+urlsplit(request.url).netloc) or request.headers.get("Sec-Fetch-Site")=="cross-site":
            return response({"error":"origin"},403)
        if path.startswith("/internal/") and getattr(self.env,"STAGING","")!="1":
            return response({"error":"missing"},404)
        if getattr(self.env,'LIMIT',None) and not authorised:
            rate=await self.env.LIMIT.limit(to_js({"key":request.headers.get("CF-Connecting-IP") or "shared"},dict_converter=js.Object.fromEntries))
            if not rate.success:
                return response({"error":"slow_down"},429)
        size=int(request.headers.get("Content-Length") or "0")
        maximum=670000 if path in ("/api/transcribe","/api/scans","/internal/import") else 24576
        if size>maximum or (request.body and not size and not bodyless(request.method, path)):
            return response({"error":"size"},413)
        return await self.env.DB.get(self.env.DB.idFromName("main")).fetch(request.js_object)

class Reply:
    def __init__(self):
        self.headers={}
    def set_cookie(self,name,value,*,max_age,**kw):
        self.headers["Set-Cookie"]=f"sathi_session={value}; HttpOnly; Path=/; Secure; SameSite=Lax; Max-Age={max_age}"
    def delete_cookie(self,name,**kw):
        self.set_cookie(name,"",max_age=0)

class Input:
    def __init__(self, req, payload):
        self.payload=payload
        self.headers=req.headers
        self.method=req.method
        self.url=urlsplit(req.url)
        self.cookies={}
        token=re.search(r"(?:^|;\s*)sathi_session=([\w-]{1,128})(?:;|$)",req.headers.get("Cookie") or "")
        if token:
            self.cookies["sathi_session"]=token[1]

    async def json(self):
        return self.payload

def target(req,reply):
    route=req.method+" "+req.url.path
    for template,name in api.ROUTES.items():
        match=re.fullmatch(re.sub(r"{(\w+)}",r"(?P<\1>[A-Za-z0-9_-]{1,64})",template), route)
        if match:
            break
    else:
        raise Problem("missing",404)
    fn=getattr(api,name)
    values={"request":req,"response":reply,"payload":req.payload}
    query=parse_qs(req.url.query, max_num_fields=10)
    for key in ("slot","prices","commodity","q","language","after","overview"):
        if key in query and key not in match.groupdict():
            values[key]=query[key][0]
    values.update(match.groupdict())
    for key in ("slot","after"):
        if key in values:
            require(values[key].isascii() and values[key].isdigit() and len(values[key])<=17,"invalid")
            values[key]=int(values[key])
    for key in ("prices","overview"):
        if key in values:
            require(values[key] in ("true","false","1","0"),"invalid")
            values[key]=values[key] in ("true","1")
    args={}
    for k,p in inspect.signature(fn).parameters.items():
        if k in values:
            args[k]=values[k]
        elif p.default is inspect.Parameter.empty:
            raise Problem("invalid")
    return fn,args

class Farm(DurableObject):
    def initialize(self):
        sql=self.ctx.storage.sql
        api.accounts=Accounts(sql)
        api.farms=Farms(sql)
        api.calls=api.CallLog()
        api.consent_tickets=Tickets(sql)
        self.locks=[asyncio.Lock() for _ in range(128)]
        for key in ("GENIFFY_API_KEY","GEMINI_API_KEY","GEMINI_MODEL"):
            if value:=getattr(self.env,key,None):
                os.environ[key]=value
        self.ready=True

    async def fetch(self, request):
        try:
            if not getattr(self,"ready",False):
                self.initialize()
            url=urlsplit(request.url)
            if url.path=="/health":
                api.accounts.execute("SELECT 1")
                return response({"status":"ok"})
            if url.path=="/internal/probe" and request.method=="POST":
                api.prove_connection()
                return response({"ok":True})
            if url.path=="/internal/import" and request.method=="POST":
                data=json.loads(await request.text())
                stats=self.ctx.storage.transactionSync(lambda:json.dumps(import_records(api.accounts,data)))
                api.accounts.secret=bytes.fromhex(data['secret'])
                return response(json.loads(stats))
            if url.path=="/api/transcribe" and request.method=="POST":
                from media import transcribe
                return await transcribe(self.env,request,Input(request,{}))
            if bodyless(request.method, url.path):
                raw=""
            else:
                raw=await request.text() if request.method in ("POST","PATCH","PUT") else ""
            body=json.loads(raw) if raw else {}
            require(type(body) is dict, "invalid")
            req=Input(request,body)
            reply=Reply()
            uid=api.accounts.authenticate(req.cookies.get("sathi_session"))
            # Network responses may interleave at await points. Serialize a
            # farmer's changes while allowing other sessions and live logs.
            if url.path=="/api/memory-log":
                fn,args=target(req,reply)
                return response(fn(**args))
            lock=self.locks[int((uid or "0")[:4],16)%len(self.locks)]
            async with lock:
                if (url.path in ("/api/speak","/api/scans") and req.method=="POST") or url.path.endswith("/image"):
                    from media import handle
                    return await handle(self.env,req)
                fn,args=target(req,reply)
                data=fn(**args)
                if inspect.isawaitable(data):
                    data=await data
                if url.path in ("/api/session","/api/turn") and isinstance(data,dict):
                    data["deviceScans"]=True
                return response(data,headers=reply.headers)
        except Problem as exc:
            return response({"error":exc.key},exc.status)
        except (json.JSONDecodeError,UnicodeDecodeError):
            return response({"error":"invalid"},422)
        except Exception as exc:
            # Log locations, never payloads, provider responses, or credentials.
            frames=[(f.name,f.lineno) for f in traceback.extract_tb(exc.__traceback__)[-7:]]
            print(type(exc).__name__,frames)
            if getattr(self.env,"STAGING","")=="1":
                return response({"error":type(exc).__name__,"module":exc.name if isinstance(exc,ModuleNotFoundError) else None,"at":frames},502)
            return response({"error":"dependency"},502)
