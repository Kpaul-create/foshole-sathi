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

export default function SoilPage() {
  const { state, locale, soilCards, refreshSoil, setNotice, speak, autoSpeak } = useFarm();
  const fields = state.fields || [];
  const [slot, setSlot] = useState(state.active ?? fields[0]?.slot ?? 0);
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
        </> : <Empty icon={Droplets}>{t(locale, 'soilSub')}</Empty>}
      </div>
    </div>}
  </section>;
}
