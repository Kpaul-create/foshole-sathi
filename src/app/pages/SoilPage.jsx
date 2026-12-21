import React, { useEffect, useState } from 'react';
import { Droplets, Layers, Save, Sprout, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api } from '../lib.js';
import { t } from '../i18n.js';
import { Empty, PageHeader } from '../ui.jsx';

const TYPES = ['alluvial', 'black', 'clay', 'loam', 'red', 'sandy', 'silty', 'peat', 'other'];
const CHOICES = ['low', 'medium', 'high', 'unknown'];
const DRAIN = ['poor', 'moderate', 'good', 'unknown'];
const MOIST = ['dry', 'moist', 'wet', 'unknown'];
const EMPTY = { soilType: 'other', color: '', texture: '', ph: '', drainage: 'unknown', organicMatter: 'unknown', moisture: 'unknown', notes: '' };

function MappedSoil({slot, locale}) {
  const {boundary, activeField, setPage, speak} = useFarm();
  const [estimate, setEstimate] = useState();
  const [retry, setRetry] = useState(0);
  const bn = locale === 'bn';
  useEffect(() => {
    if (!boundary) return;
    const ctrl = new AbortController();
    setEstimate(undefined);
    api('/api/growing?slot=' + slot, {signal:ctrl.signal})
      .then(data => { if (!ctrl.signal.aborted) setEstimate(data.estimate ?? null); })
      .catch(() => { if (!ctrl.signal.aborted) setEstimate(null); });
    return () => ctrl.abort();
  }, [slot, boundary?.updatedAt, retry]);
  if (!boundary) return <button className="secondary-button" type="button" onClick={()=>setPage('map')}>
    {bn ? 'মাটি জানতে সীমানা আঁকুন' : 'Draw a boundary for a soil estimate'}</button>;
  const parts = estimate ? [[estimate.clay,'Clay','কাদা'],[estimate.silt,'Silt','পলি'],[estimate.sand,'Sand','বালি']] : [];
  const spoken = estimate && [activeField.name, bn?'মানচিত্রের অনুমান':'Map estimate',
    estimate.texture[locale], ...parts.map(p=>p[bn?2:1]+' '+p[0]+'%')].join('. ');
  return <section className="soil-estimate">
    <header><strong>{bn?'মানচিত্রের অনুমান':'Map estimate'} · {activeField.name}</strong>
      <span>{boundary.areaHa} ha</span></header>
    {estimate === undefined ? <p role="status">{bn?'মাটির তথ্য আসছে…':'Checking SoilGrids…'}</p>
      : estimate ? <>
        <h2>{estimate.texture[locale]}</h2>
        <div className="texture-strip" aria-hidden="true">{parts.map(([value,name])=>
          <i key={name} style={{flex:value}}/>)}</div>
        <div className="texture-legend">{parts.map(([value,en,bengali])=>
          <span key={en}>{bn?bengali:en} {value}%</span>)}</div>
        <small>SoilGrids · 0–5 cm · {bn?'২৫০ মিটার এলাকার অনুমান। নিজের পরীক্ষাকে অগ্রাধিকার দিন।':'250 m grid. Use your own soil test first.'}</small>
        <button type="button" className="icon-button" aria-label={t(locale,'hear')} onClick={()=>speak(spoken,locale)}><Volume2 size={18}/></button>
      </> : <button type="button" className="secondary-button" onClick={()=>setRetry(n=>n+1)}>
        {bn?'মাটির অনুমান পাওয়া যায়নি। আবার দেখুন':'Estimate unavailable. Retry'}</button>}
  </section>;
}

export default function SoilPage() {
  const { state, locale, selectPlot: setSlot, soilCards, refreshSoil, setNotice, speak, autoSpeak } = useFarm();
  const fields = state.fields || [];
  const slot = state.active;
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(null);
  const card = soilCards?.[slot];
  const reading = saved?.slot === slot ? saved.reading : card?.reading;
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm(card ? {
      soilType: card.soilType || 'other', color: card.color || '', texture: card.texture || '',
      ph: card.ph || '', drainage: card.drainage || 'unknown',
      organicMatter: card.organicMatter || 'unknown', moisture: card.moisture || 'unknown',
      notes: card.notes || '',
    } : EMPTY);
  }, [slot, card]);

  const field = (key, label, options) => <label key={key}>{label}
    <select value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })}>
      {options.map((value) => <option value={value} key={value}>{t(locale, value)}</option>)}
    </select>
  </label>;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api(`/api/soil/${slot}`, {
        method: 'PUT',
        body: JSON.stringify({ ...form, ph: form.ph === '' ? null : Number(form.ph) }),
      });
      setSaved({ slot, reading: result.reading });
      await refreshSoil();
      setNotice(locale === 'bn' ? 'মাটির কার্ড রাখা হয়েছে' : 'Soil card saved');
      if (autoSpeak) speak(locale === 'bn' ? result.reading.notes[0].text_bn : result.reading.notes[0].text_en, locale);
    } catch {
      setNotice(t(locale, 'sendError'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="workspace-page">
    <PageHeader icon={Layers} title={t(locale, 'soilTitle')} subtitle={t(locale, 'soilSub')} />
    {fields.length > 0 && <MappedSoil slot={slot} locale={locale}/>}
    {!fields.length ? <Empty icon={Sprout}>{t(locale, 'setupSub')}</Empty> : <div className="workspace-grid">
      <form className="workspace-form" onSubmit={submit}>
        <h2>{t(locale, 'selectPlot')}</h2>
        <select value={slot} disabled={busy} aria-label={t(locale, 'selectPlot')}
          onChange={(event) => { setNotice(''); setSlot(Number(event.target.value)); }}>
          {fields.map((item) => <option value={item.slot} key={item.slot}>{item.name} · {item.crop}</option>)}
        </select>
        {field('soilType', t(locale, 'soilType'), TYPES)}
        <div className="inline-fields">
          <label>{t(locale, 'color')}<input maxLength={80} value={form.color}
            onChange={(event) => setForm({ ...form, color: event.target.value })} /></label>
          <label>{t(locale, 'texture')}<input maxLength={80} value={form.texture}
            onChange={(event) => setForm({ ...form, texture: event.target.value })} /></label>
        </div>
        <label>{t(locale, 'ph')}<input type="number" min="0" max="14" step="0.1" value={form.ph}
          onChange={(event) => setForm({ ...form, ph: event.target.value })} /></label>
        {field('drainage', t(locale, 'drainage'), DRAIN)}
        <div className="inline-fields">
          {field('organicMatter', t(locale, 'organic'), CHOICES)}
          {field('moisture', t(locale, 'moisture'), MOIST)}
        </div>
        <label>{t(locale, 'ownWords')}<textarea maxLength={400} value={form.notes}
          onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
        <button className="primary-button" type="submit" disabled={busy}><Save size={18} />{t(locale, 'save')}</button>
      </form>
      <div className="soil-reading">
        {reading ? <>
          <h2>{t(locale, 'soilReading')}</h2>
          <div className="note-list">{reading.notes.map((note, index) => <article className={`note-item ${note.level}`} key={index}>
            <Droplets size={18} /><p>{locale === 'bn' ? note.text_bn : note.text_en}</p>
          </article>)}</div>
          <p className="source-note">{locale === 'bn' ? reading.source_bn : reading.source}</p>
          <button className="listen-button" type="button"
            onClick={() => speak(reading.notes.map((note) => locale === 'bn' ? note.text_bn : note.text_en).join(' '), locale)}>
            <Volume2 size={17} />{t(locale, 'hear')}
          </button>
        </> : <Empty icon={Droplets}>{locale==='bn'?'নিজের পরীক্ষার ফল এখানে দেখুন।':'Your own soil readings will appear here.'}</Empty>}
      </div>
    </div>}
  </section>;
}
