"""httpx transports using Workers fetch. Redirects never forward credential headers."""
import asyncio
from workers import fetch
from pyodide.ffi import run_sync
import httpx

async def offload(fn,*args,**kw):
    return fn(*args,**kw)

async def send(request):
    headers = {k:v for k,v in request.headers.items() if k not in
               ("host","content-length","accept-encoding","connection")}
    options = {"method":request.method, "headers":headers, "redirect":"manual"}
    if request.content:
        options["body"] = request.content
    try:
        async with asyncio.timeout(40):
            result=await fetch(str(request.url), **options)
            content=await result.bytes()
            # Fetch already decodes content encodings.
            return httpx.Response(result.status, content=bytes(content),
                headers={k:v for k,v in result.headers.items() if k.lower() not in
                         ("content-encoding","content-length","transfer-encoding")})
    except Exception as exc:
        raise httpx.TransportError(type(exc).__name__) from exc

class SyncFetch(httpx.BaseTransport):
    def handle_request(self, request):
        return run_sync(send(request))

class AsyncFetch(httpx.AsyncBaseTransport):
    async def handle_async_request(self, request):
        await request.aread()
        return await send(request)

def client(**options):
    return httpx.AsyncClient(transport=AsyncFetch(), **options)
