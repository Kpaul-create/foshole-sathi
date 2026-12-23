import { LivePlan } from './PlotPage.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Check, Crosshair, Layers, Map as MapIcon, Pencil, Satellite, Trash2, Undo2, X,
} from 'lucide-react';
import { useFarm } from '../context.js';
import { api } from '../lib.js';
import { areaLabel, draftArea } from '../boundary.js';
import { t } from '../i18n.js';
import { Empty, PageHeader } from '../ui.jsx';

const COLORS = ['#2e7752', '#c9772f', '#3b6ea5', '#9b4d6a', '#6b7f2f', '#7a5aa6', '#2b7f86', '#a8543c'];
const IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const STREETS = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_CENTER = [22.5726, 88.3639];

function readPoint(input) {
  const parts = input.trim().replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).split(/\s*,\s*|\s+/);
  if (parts.length !== 2 || !parts.every((part) => /^[+-]?\d+(?:\.\d+)?$/.test(part))) return null;
  const [lat, lon] = parts.map(Number);
  return Math.abs(lat) <= 85.0511 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}


const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]
));

export default function MapPage() {
  const { state, locale, geo, commitBoundary, refreshGeo, speak, soilCards, scans, tasks, setNotice, selectPlot, setPage } = useFarm();
  const fields = state.fields || [];
  const [editingSlot, setEditingSlot] = useState(null);
  const slot = editingSlot ?? state.active ?? fields[0]?.slot ?? 0;
  const current = geo?.[slot];
  const field = fields.find((item) => item.slot === slot);
  const en = locale === 'en';
  const [draft, setDraft] = useState(null);
  const isDrawing = draft !== null;
  const estimate = React.useMemo(() => draftArea(draft), [draft]);
  const revision = useRef(null);
  const [conflict, setConflict] = useState(false);
  const outdated = conflict || (isDrawing && revision.current !== (current?.updatedAt ?? 'absent'));
  const preview = estimate ? areaLabel(estimate, locale) : draft?.length >= 3
    ? (en ? 'Check for crossing lines or overlapping corners.' : 'রেখা কেটেছে বা কোণা মিলে গেছে কি না দেখুন।')
    : (en ? 'Mark at least three corners.' : 'অন্তত তিনটি কোণা চিহ্নিত করুন।');
  function begin(target, points) {
    revision.current = geo[target]?.updatedAt ?? 'absent';
    setConflict(false);
    setEditingSlot(target);
    setDraft(points);
  }
  function cancel() {
    setConflict(false);
    setDraft(null);
    setEditingSlot(null);
    setNotice('');
  }
  const planNode = useRef(null);
  const afterSave = useRef(false);
  useEffect(() => {
    if (current && afterSave.current && !isDrawing) {
      afterSave.current = false;
      planNode.current?.scrollIntoView({block:'start'});
    }
  }, [current, isDrawing]);
  const node = useRef(null);
  const map = useRef(null);
  const tile = useRef(null);
  const shapes = useRef(null);
  const draftLayer = useRef(null);
  const coords = useRef(null);

  const [busy, setBusy] = useState(false);
  const [location, setLocation] = useState('');
  const [locating, setLocating] = useState(false);
  const [base, setBase] = useState('satellite');

  useEffect(() => {
    if (!node.current || map.current) return undefined;
    const instance = L.map(node.current, {
      zoomControl: false, preferCanvas: true, doubleClickZoom: false, maxZoom: 19,
    }).setView(DEFAULT_CENTER, 15);
    L.control.zoom({ position: 'topright' }).addTo(instance);
    L.control.scale({ position: 'bottomright', imperial: false }).addTo(instance);
    shapes.current = L.layerGroup().addTo(instance);
    draftLayer.current = L.layerGroup().addTo(instance);
    map.current = instance;
    instance.on('mousemove moveend', (event) => {
      if (coords.current) {
        const point = event.latlng || instance.getCenter();
        coords.current.textContent = `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)} · z${instance.getZoom()}`;
      }
    });
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(node.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (tile.current) instance.removeLayer(tile.current);
    tile.current = L.tileLayer(base === 'satellite' ? IMAGERY : STREETS, {
      maxZoom: 19,
      attribution: base === 'satellite' ? 'Tiles &copy; Esri' : '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap contributors</a>',
    }).addTo(instance);
    tile.current.bringToBack();
  }, [base]);

  const drawFields = useCallback(() => {
    const instance = map.current;
    if (!shapes.current || !instance) return;
    shapes.current.clearLayers();
    const fields = state.fields || [];
    Object.values(geo || {}).forEach((item) => {
      const field = fields.find((entry) => entry.slot === item.slot);
      if (!field || (isDrawing && item.slot === slot)) return;
      const color = COLORS[item.slot % COLORS.length];
      const card = soilCards?.[item.slot];
      const scanCount = (scans || []).filter((scan) => scan.slot === item.slot).length;
      const openTasks = (tasks || []).filter((task) => task.slot === item.slot).length;
      const polygon = L.polygon(item.geometry, {
        color, weight: item.slot === slot ? 4 : 2, fillColor: color, fillOpacity: 0.26,
        interactive: !isDrawing,
      });
      polygon.bindTooltip(`${esc(field?.name || 'Plot')} · ${item.areaHa} ha`, { sticky: true });
      polygon.bindPopup(`<div class="plot-popup">
        <strong>${esc(field?.name || 'Plot')}</strong>
        <span>${esc(field?.crop || '')} · ${esc(field?.season || '')}</span>
        <span>${esc(field?.stage || '')}</span>
        <dl>
          <dt>${en ? 'Area' : 'আয়তন'}</dt><dd>${item.areaHa} ha</dd>
          <dt>${en ? 'Soil pH' : 'মাটির pH'}</dt><dd>${card?.ph ? esc(card.ph) : '—'}</dd>
          <dt>${t(locale, 'scans')}</dt><dd>${scanCount}</dd>
          <dt>${t(locale, 'tasks')}</dt><dd>${openTasks}</dd>
        </dl>
      </div>`);
      if (item.slot !== slot) polygon.on('click', () => selectPlot(item.slot));
      polygon.addTo(shapes.current);
    });
  }, [geo, state.fields, soilCards, scans, tasks, slot, isDrawing, en, locale, selectPlot]);

  useEffect(() => { drawFields(); }, [drawFields]);

  useEffect(() => {
    if (current && !isDrawing) map.current?.fitBounds(current.geometry, { padding: [35, 35], maxZoom: 18 });
  }, [current, isDrawing]);

  function addCorner(point) {
    setDraft((points) => {
      if (!points || points.length >= 200 || points.some(([lat, lon]) => (
        Math.abs(lat - point[0]) < 1e-7 && Math.abs(lon - point[1]) < 1e-7
      ))) return points;
      return [...points, point];
    });
  }

  useEffect(() => {
    const instance = map.current;
    if (!instance || !isDrawing || busy) return undefined;
    const onClick = ({ latlng }) => addCorner([latlng.lat, latlng.wrap().lng]);
    instance.on('click', onClick);
    return () => instance.off('click', onClick);
  }, [busy, isDrawing]);

  useEffect(() => {
    const instance = map.current;
    if (!draftLayer.current || !instance) return;
    draftLayer.current.clearLayers();
    if (!draft) return;
    if (draft.length >= 2) {
      const shape = draft.length >= 3 ? L.polygon : L.polyline;
      shape(draft, { color: '#f4b740', dashArray: '7 6', weight: 3, interactive: false }).addTo(draftLayer.current);
    }
    const icon = L.divIcon({
      className: 'map-corner', iconSize: [24, 24],
      html: '<span style="display:block;border:3px solid #e69700;background:#fff;border-radius:50%;width:16px;height:16px;margin:4px;box-shadow:0 1px 4px #2228"></span>',
    });
    draft.forEach((point, index) => {
      const marker = L.marker(point, { icon, draggable: !busy, keyboard: false }).addTo(draftLayer.current);
      marker.on('dragend', () => {
        const moved = marker.getLatLng().wrap();
        setDraft((points) => points?.map((p, i) => i === index ? [moved.lat, moved.lng] : p) ?? null);
      });
    });
  }, [draft, busy]);

  const choosePlot = async (target, edit = false) => {
    if (busy || isDrawing) return;
    setBusy(true);
    try {
      if (target !== slot && !await selectPlot(target)) return;
      setNotice('');
      map.current?.closePopup();
      const boundary = geo?.[target];
      if (boundary) map.current?.fitBounds(boundary.geometry, { padding: [35, 35], maxZoom: 18 });
      if (edit && boundary) {
        begin(target, boundary.geometry);
      }
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (busy || !estimate || outdated) return;
    setBusy(true);
    try {
      if (slot !== state.active && !await selectPlot(slot)) return;
      const saved = await api(`/api/geo/${slot}`, {
        method: 'PUT', headers: { 'X-Sathi-Boundary': revision.current },
        body: JSON.stringify({ geometry: draft }),
      });
      commitBoundary(slot, saved);
      afterSave.current = true;
      setDraft(null);
      setEditingSlot(null);
      setNotice(t(locale, 'boundarySaved'));
    } catch (err) {
      if (err.message === 'map_changed') {
        setConflict(true);
        await refreshGeo();
        return;
      }
      setNotice(err.message.startsWith('geometry') ?
        (en ? 'Check the corners. Keep the boundary small and avoid crossing lines.' : 'কোণগুলি দেখুন। সীমানার রেখা যেন একে অপরকে না কাটে।') : t(locale, 'sendError'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (target) => {
    if (busy || isDrawing || !window.confirm(en ? 'Remove this boundary?' : 'এই সীমানা মুছবেন?')) return;
    setBusy(true);
    try {
      await api(`/api/geo/${target}`, {
        method: 'DELETE', headers: { 'X-Sathi-Boundary': geo[target].updatedAt },
      });
      commitBoundary(target, null);
      setNotice('');
    } catch (err) {
      if (err.message === 'map_changed') {
        await refreshGeo();
        setNotice(en ? 'The boundary changed. Review it before removing it.' : 'সীমানা বদলেছে। মোছার আগে আবার দেখুন।');
        return;
      }
      setNotice(err.message.startsWith('geometry') ?
        (en ? 'Check the corners. Keep the boundary small and avoid crossing lines.' : 'কোণগুলি দেখুন। সীমানার রেখা যেন একে অপরকে না কাটে।') : t(locale, 'sendError'));
    } finally {
      setBusy(false);
    }
  };
  const goTo = (point) => {
    setNotice('');
    map.current?.setView(point, 18);
  };
  const manualLocation = (event) => {
    event.preventDefault();
    const point = readPoint(location);
    if (!point) {
      setNotice(en ? 'Enter latitude and longitude, e.g. 22.57, 88.36.' : 'অক্ষাংশ ও দ্রাঘিমাংশ লিখুন, যেমন ২২.৫৭, ৮৮.৩৬।');
      return;
    }
    goTo(point);
    if (isDrawing) {
      addCorner(point);
      setLocation('');
    }
  };
  const locate = () => {
    const failed = () => {
      setLocating(false);
      setNotice(en ? 'Location unavailable. Enter coordinates or move the map.' : 'অবস্থান পাওয়া যায়নি। স্থানাঙ্ক লিখুন বা মানচিত্র সরান।');
    };
    if (!navigator.geolocation) return failed();
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => {
        setLocating(false);
        setLocation(`${latitude.toFixed(7)}, ${longitude.toFixed(7)}`);
        goTo([latitude, longitude]);
      },
      failed, { enableHighAccuracy: true, timeout: 12000 },
    );
  };
  return <section className="workspace-page map-page">
    <PageHeader icon={MapIcon} title={t(locale, 'mapTitle')} subtitle={t(locale, 'mapSub')}
      actions={<>
        <div className="map-mode-switch" role="group" aria-label={t(locale, 'mapTitle')}>
          <button type="button" className={base === 'satellite' ? 'active' : ''} onClick={() => setBase('satellite')}>
            <Satellite size={15} />{t(locale, 'satellite')}</button>
          <button type="button" className={base === 'streets' ? 'active' : ''} onClick={() => setBase('streets')}>
            <Layers size={15} />{t(locale, 'streets')}</button>
        </div>
        <button className="secondary-button" type="button" disabled={locating} onClick={locate}>
          <Crosshair size={16} />{locating ? '…' : t(locale, 'myLocation')}</button>
      </>} />
    <form className="map-location-form" onSubmit={manualLocation}>
      <input value={location} onChange={(event) => setLocation(event.target.value)}
        aria-label={en ? 'Latitude, longitude' : 'অক্ষাংশ, দ্রাঘিমাংশ'}
        placeholder={en ? 'Latitude, longitude' : 'অক্ষাংশ, দ্রাঘিমাংশ'} />
      <button className="secondary-button" type="submit" disabled={busy || !location.trim()}>
        <Crosshair size={16} />{isDrawing ? (en ? 'Add corner' : 'কোণা যোগ করুন') : (en ? 'Go to point' : 'এখানে যান')}
      </button>
    </form>
    {!field ? <Empty icon={MapIcon}>{t(locale, 'setupSub')}
      <button className="secondary-button" type="button" onClick={() => setPage('fields')}>{t(locale, 'addPlot')}</button>
    </Empty> :
      <div className="map-toolbar" style={{ position: 'static' }} role="toolbar" aria-label={t(locale, 'mapTitle')}>
        {!isDrawing ? <>
          <label className="map-plot-select">{t(locale, 'selectPlot')}
            <select value={slot} disabled={busy} onChange={(event) => choosePlot(Number(event.target.value))}>
              {fields.map((item) => <option value={item.slot} key={item.slot}>{item.name} · {item.crop}</option>)}
            </select>
          </label>
          <button type="button" className="map-tool primary" disabled={busy} onClick={() => {
            setNotice(''); map.current?.closePopup(); begin(slot, []);
          }}><Pencil size={16} />{t(locale, 'startDraw')}</button>
          {current && <button type="button" className="map-tool" onClick={()=>setPage('plan')}>{t(locale,'plan')} ↗</button>}
          {current && <button type="button" className="map-tool" disabled={busy} onClick={() => choosePlot(slot, true)}>
            <Pencil size={16} />{t(locale, 'editBoundary')}</button>}
          <span className="map-tool-hint">{current ? `${current.areaHa} ha` : t(locale, 'noBoundary')}</span>
        </> : <>
          <strong className="map-tool-hint">{field.name}</strong>
          <button type="button" className="map-tool" disabled={busy} onClick={() => speak(t(locale, 'drawHint') +
            (en ? ' Corners marked: ' : ' চিহ্নিত কোণ ') + draft.length + '. ' + preview, locale)}>{t(locale, 'hear')}</button>
          <button type="button" className="map-tool" disabled={busy || draft.length>=200} onClick={()=>{
            const point = map.current.getCenter().wrap();
            addCorner([point.lat,point.lng]);
          }}>{en ? 'Add centre point' : 'মাঝের বিন্দু যোগ করুন'}</button>
          <button type="button" className="map-tool primary" disabled={busy || !estimate || outdated} onClick={save}>
            <Check size={16} />{busy ? (en ? 'Saving…' : 'রাখা হচ্ছে…') : t(locale, 'finishDraw')}</button>
          <button type="button" className="map-tool" disabled={busy || !draft.length} onClick={() => setDraft(draft.slice(0, -1))}>
            <Undo2 size={16} />{en ? 'Undo' : 'ফিরিয়ে নিন'}</button>
          <button type="button" className="map-tool" disabled={busy} onClick={() => setDraft([])}>{t(locale, 'clearDraw')}</button>
          <button type="button" className="map-tool" disabled={busy} onClick={cancel}>
            <X size={16} />{t(locale, 'cancelDraw')}</button>
          <span className="map-tool-hint">{t(locale, 'drawHint')} {en ? 'Drag a corner to move it.' : 'কোণা টেনে সরান।'}</span>
          <output className="draft-measure" aria-live="polite">
            <strong>{draft.length}/200</strong> {preview}
          </output>
          {outdated && <p className="draft-conflict" role="alert">
            {en ? 'This outline changed elsewhere. Your draft has not replaced it. Cancel to see the saved boundary.'
              : 'অন্য জায়গায় সীমানা বদলেছে। এই খসড়া রাখা হয়নি। বাতিল করে নতুন সীমানা দেখুন।'}
          </p>}
        </>}
      </div>}
    <div className="map-frame">
      {isDrawing && <span className="centre-target" aria-hidden="true">+</span>}
      <div ref={node} className={isDrawing ? 'map-canvas is-drawing' : 'map-canvas'} />
      {field && !isDrawing && <div className="map-legend">
        <span className="map-legend-title">{t(locale, 'legend')}</span>
        {(state.fields || []).map((field) => <span key={field.slot} className="map-legend-row">
          <i style={{ background: COLORS[field.slot % COLORS.length] }} />{field.name}
        </span>)}
      </div>}
      <div className="map-coords" ref={coords} />
    </div>
    {field && current && !isDrawing && <div ref={planNode} className="plan-target">
      <LivePlan compact key={slot} field={field} boundary={current}/>
    </div>}
    {current && !isDrawing && <div className="map-links">
      {['weather','soil','growing','fuel','markets'].map(page => <button className="secondary-button" key={page}
        type="button" onClick={() => setPage(page)}>{t(locale,page)}</button>)}
    </div>}
    {!!Object.keys(geo || {}).length && <div className="boundary-list">
      {Object.values(geo).map((item) => {
        const field = (state.fields || []).find((entry) => entry.slot === item.slot);
        return <article className="boundary-row" key={item.slot}>
          <span className="boundary-dot" style={{ background: COLORS[item.slot % COLORS.length] }} />
          <button className="boundary-pick" type="button" aria-pressed={slot===item.slot}
            disabled={!field || busy || isDrawing} onClick={() => choosePlot(item.slot)}>
            <strong>{field?.name || `Plot ${item.slot + 1}`}</strong>
            <small>{item.areaHa} ha · {field?.crop}</small>
          </button>
          <button className="icon-button tiny" type="button" disabled={!field || busy || isDrawing} aria-label={t(locale, 'editBoundary')}
            onClick={() => choosePlot(item.slot, true)}>
            <Pencil size={15} /></button>
          <button className="icon-button tiny" type="button" disabled={busy || isDrawing} aria-label={t(locale, 'remove')} onClick={() => remove(item.slot)}>
            <Trash2 size={15} /></button>
        </article>;
      })}
    </div>}
  </section>;
}
