"""Cloud speech I/O and on-device PlantVillage scan records."""
import asyncio
import base64
import io
import json
import html
import secrets
import wave
from urllib.parse import parse_qs
import js
from pyodide.ffi import to_js, create_proxy
from workers import Response
from entry import response
from src.server.accounts import require, Problem
from src.server.disease import advice, crop_of, healthy
from src.server.plot_tools import owned_slot
import api
import records

def object_js(mapping):
    return to_js(mapping, dict_converter=js.Object.fromEntries)

async def transcribe(env, request, req):
    args=parse_qs(req.url.query)
    language=args.get("language",["bn"])[0]
    purpose=args.get("purpose",["report"])[0]
    require(language in ("bn","en") and purpose in ("consent","report"))
    if purpose!="consent":
        api.account_from(req)
    pcm=bytes(await request.bytes())
    require(8000<=len(pcm)<=640000 and len(pcm)%2==0,"audio")
    samples=memoryview(pcm).cast("h")[::16]
    require(max(samples)-min(samples)>1100,"silent")
    buf=io.BytesIO()
    with wave.open(buf,"wb") as audio:
        audio.setparams((1,2,16000,0,"NONE","NONE"))
        audio.writeframes(pcm)
    result=await env.AI.run("@cf/openai/whisper-large-v3-turbo", object_js({
        "audio":base64.b64encode(buf.getvalue()).decode(), "language":language, "vad_filter":True
    }))
    text=result.text.strip()
    require(bool(text),"unclear")
    return response({"text":text,"consentToken":api.consent_tickets.issue() if purpose=="consent" and api.yes(text) else None})

async def audio_bytes(text, language):
    from edge_tts.config import TTSConfig
    from edge_tts.constants import WSS_URL, WSS_HEADERS, SEC_MS_GEC_VERSION
    from edge_tts.drm import DRM
    from edge_tts.protocol import connect_id, date_to_string, mkssml, ssml_headers_plus_data

    tts=TTSConfig(api.speech_voice(text,language),"-10%","+0%","+0Hz","SentenceBoundary")
    url=(WSS_URL.replace("wss://","https://")+"&ConnectionId="+connect_id()
         +"&Sec-MS-GEC="+DRM.generate_sec_ms_gec()+"&Sec-MS-GEC-Version="+SEC_MS_GEC_VERSION)
    headers=DRM.headers_with_muid(WSS_HEADERS)
    result=await js.fetch(url,object_js({"headers":{**headers,"Upgrade":"websocket"}}))
    require(result.status==101,"speech_"+str(result.status),503)
    ws=result.webSocket
    chunks=[]
    finished=asyncio.Event()
    complete=False
    def message(event):
        nonlocal complete
        if isinstance(event.data,str):
            if "Path:turn.end" in event.data:
                complete=True
                finished.set()
        else:
            frame=bytes(js.Uint8Array.new(event.data).to_py())
            size=int.from_bytes(frame[:2],"big")+2
            if b"Path:audio" in frame[:size]:
                chunks.append(frame[size:])
    listeners={"message":create_proxy(message),"close":create_proxy(lambda event:finished.set()),
               "error":create_proxy(lambda event:finished.set())}
    ws.binaryType="arraybuffer"
    ws.accept()
    try:
        for name,fn in listeners.items():
            ws.addEventListener(name,fn)
        config={"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"true",
            "wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}
        ws.send(f"X-Timestamp:{date_to_string()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n"+json.dumps(config)+"\r\n")
        ws.send(ssml_headers_plus_data(connect_id(),date_to_string(),mkssml(tts,html.escape(text))))
        await asyncio.wait_for(finished.wait(),20)
        require(complete and chunks,"speech_incomplete",503)
        return b"".join(chunks)
    finally:
        for name,fn in listeners.items():
            ws.removeEventListener(name,fn)
            fn.destroy()
        ws.close()

async def handle(env, req):
    account=api.account_from(req)
    uid=account.uid
    body=req.payload
    if req.url.path=="/api/speak":
        value=body.get("text")
        lang=body.get("language","bn")
        require(isinstance(value,str) and 0<len(value)<=1600 and lang in ("en","bn"),"words")
        return Response(await audio_bytes(value,lang),headers={"content-type":"audio/mpeg","cache-control":"no-store"})
    if req.url.path.endswith("/image"):
        require(req.method=="GET" and req.url.path.startswith("/api/scans/"),"missing",404)
        row=api.farms.execute("SELECT jpeg FROM thumbnails WHERE uid=? AND id=?",(uid,req.url.path.split("/")[-2])).fetchone()
        require(row,"missing",404)
        return Response(base64.b64decode(row[0]),headers={"content-type":"image/jpeg","cache-control":"private,no-store","X-Content-Type-Options":"nosniff"})
    slot=owned_slot(account,body.get("slot"))
    note=body.get("note","")
    pred=body.get("predictions")
    thumb=body.get("jpeg","")
    require(type(note) is str and len(note)<=260 and type(thumb) is str and len(thumb)<480000 and thumb.startswith("/9j/"),"photo_type")
    require(type(pred) is list and len(pred)==3)
    predictions=[]
    for row in pred:
        require(type(row) is dict and str(row.get("index")) in records.LABELS)
        confidence=row.get("confidence")
        require(type(confidence) in (int,float) and 0<=confidence<=1)
        label=records.LABELS[str(row["index"])]
        predictions.append(dict(label=label,confidence=confidence,crop=crop_of(label),healthy=healthy(label)))
    diary=api.inspect(account,api.calls.for_user(uid),cue="Which crop is on my field?")
    field=next(f for f in diary["fields"] if f["slot"]==slot)
    assessment=advice(predictions[0],field["crop"],api.farms.profile(uid)["language"])
    if note.strip():
        api._plot_note(account,slot,"scan",note,append=True)
    result=dict(predictions=predictions,model="MobileNetV2-PlantVillage-int8 (device)")
    saved=api.farms.save_scan(uid,slot,object_key=secrets.token_hex(16),result=result,note=note,crop_match=assessment["cropMatch"])
    api.farms.execute("INSERT INTO thumbnails VALUES(?,?,?)",(uid,saved["id"],thumb))
    return response({**saved,"prediction":result,"advice":assessment,"url":f"/api/scans/{saved['id']}/image"})
