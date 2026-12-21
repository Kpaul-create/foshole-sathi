"""Build a secret-free Python Worker package using this project's installed SDK."""
import ast
import base64
from io import BytesIO
import json
from pathlib import Path
from importlib.util import find_spec
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]).resolve()
OUT.mkdir(parents=True,exist_ok=True)
buf = BytesIO()
bundle = zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED)
def add(path, data):
    if path.endswith(".py"):
        compile(data, path, "exec")
    bundle.writestr(path, data)

for name in ("httpx","httpcore","certifi","typing_extensions","sniffio","h11","anyio","idna","geniffy","tzdata"):
    spec = find_spec(name)
    if not spec:
        continue
    path=Path(spec.origin)
    if not spec.submodule_search_locations:
        add(path.name,path.read_bytes())
        continue
    for item in path.parent.rglob("*"):
        key = item.relative_to(path.parent.parent).as_posix()
        if item.suffix != ".py" and key != "tzdata/zoneinfo/Asia/Kolkata":
            continue
        if name == "geniffy" and item.stem not in ("__init__","_client","_errors","_types"):
            continue
        add(key,item.read_bytes())

# edge-tts supplies the same SSML and protocol implementation as the desktop.
# Workers provides the WebSocket transport instead of aiohttp.
tts=Path(find_spec("edge_tts").origin).parent
add("edge_tts/__init__.py","")
for name in ("exceptions","drm","constants","config","protocol"):
    module=(tts/(name+".py")).read_text("utf8")
    if name=="drm":
        module="from __future__ import annotations\n"+module.replace("import aiohttp","")
    add("edge_tts/"+name+".py",module)

# Reuse the same pure Python routes without pulling in Windows model runners,
# local bot polling, desktop ASGI startup or native image libraries.
server = (ROOT/"server.py").read_text("utf8")
tree = ast.parse(server)
shared = {"account_from","describe","describe_english","saved_step","state_for",
          "_farm_account","_public_profile","_stock_note","run_agent","_plot_note",
          "_plot_input","_grow_inputs","_prepare_question"}
exclude = {"speak","speech_to_text","telegram_link","telegram_webhook",
           "add_scan","scan_image","add_crop_photo","crop_photo_image","crop_photos"}
nodes=[]
routes={}
for node in tree.body:
    if isinstance(node,ast.ImportFrom) and node.module and node.module.startswith("src.") and node.module not in ("src.server.disease","src.server.vision"):
        nodes.append(node)
    if not isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)) or node.name in exclude:
        continue
    for d in node.decorator_list:
        if isinstance(d,ast.Call) and isinstance(d.func,ast.Attribute) and d.func.attr in ("get","post","put","patch","delete"):
            routes[d.func.attr.upper()+" "+d.args[0].value]=node.name
            shared.add(node.name)
    if node.name in shared:
        node.decorator_list=[d for d in node.decorator_list if isinstance(d,ast.Name)]
        nodes.append(node)
prefix="""from __future__ import annotations
import asyncio, logging, json, uuid, os
from contextlib import contextmanager
from pathlib import Path
from src.server.disease import advice as scan_advice
log=logging.getLogger('farm')
"""
api=prefix+"\n".join(ast.unparse(n) for n in nodes)+"\nROUTES="+repr(routes)
add("api.py",api.replace("asyncio.to_thread(", "offload("))
for file in [ROOT/"src/__init__.py",ROOT/"src/memory/__init__.py",ROOT/"src/memory/memory.py",*(ROOT/"src/server").glob("*.py")]:
    if not file.exists() or file.name=="vision.py":
        continue
    src=file.read_text("utf8")
    if file.name=="disease.py":
        src="import re\n"+src[src.index("_GUIDANCE ="):src.index("def _session")]+src[src.index("def crop_of"):src.index("def screen")]+src[src.index("def advice"):]
    if file.name in ("weather.py","agent.py","adviser.py","mandi.py","growing.py"):
        src=src.replace("import httpx","import httpx\nfrom edge_http import client as edge_client, offload").replace("httpx.AsyncClient(","edge_client(").replace("asyncio.to_thread(","offload(")
    add(file.relative_to(ROOT).as_posix(),src)
# Select a compact set of location-relevant, verbatim references for the edge.
kb=json.loads((ROOT/"src/server/data/agronomy_kb.json").read_text("utf8"))
relevant=[r for r in kb if any(w in r['q'].lower() for w in ('paddy','rice','potato','vegetable','tomato','jute','flood','cyclone'))]
labels=json.loads((ROOT/".models/plant-disease-config.json").read_text("utf8"))['id2label']
add("records.py","KB="+repr(relevant[:240])+"\nLABELS="+repr(labels)+"\nSCHEMA="+repr([p.read_text("utf8") for p in sorted((ROOT/"migrations").glob("*.sql"))]))
bundle.close()
(OUT/"libdata.py").write_text("BUNDLE="+repr(base64.b64encode(buf.getvalue())),encoding="utf8")
for filename in ("entry.py","storage.py","edge_http.py","media.py"):
    f=ROOT/"cloudflare"/filename
    if f.exists():
        compile(f.read_bytes(),filename,"exec")
        (OUT/filename).write_bytes(f.read_bytes())
print(len(routes),"shared routes,",len(buf.getvalue()),"bytes")
