import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, MapPin, Mic, RefreshCw, Square, Store, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api, useVoice } from '../lib.js';
import { BuyerLeads } from '../Planning.jsx';
import { PageHeader } from '../ui.jsx';
import '../markets.css';

function MarketDetails({ market, slot, reports, onSaved }) {
  const { locale, speak, t, setNotice } = useFarm();
  const en = locale === 'en';
  const name = en ? market.name : market.nameBn;
  const [form, setForm] = useState({ produce: '', stock: '', demand: '' });
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const target = useRef(null);
  const change = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    setConfirmed(false);
    setError('');
  };
  const voice = useVoice((text) => change(target.current, text), 'report', locale);
  const locked = voice.recording || voice.busy || saving;
  const labels = en ? { produce: 'Produce', stock: 'Stock', demand: 'Demand' }
    : { produce: 'ফসল', stock: 'মজুত', demand: 'চাহিদা' };
  const ready = form.produce.trim() && (form.stock.trim() || form.demand.trim());
  const time = (date) => new Intl.DateTimeFormat(en ? 'en-IN' : 'bn-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
  }).format(new Date(date));
  const narrate = (item) => {
    const words = [name, item.produce, item.stock && labels.stock + ' ' + item.stock,
      item.demand && labels.demand + ' ' + item.demand, item.createdAt && time(item.createdAt)];
    speak(words.filter(Boolean).join('. '), locale);
  };
  const ownReports = reports.filter((entry) => entry.marketId === market.id)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const crops = [...new Set(ownReports.map((entry) => entry.produce))];
  const visible = ownReports.filter((entry) => !filter || filter === entry.produce);

  async function submit(event) {
    event.preventDefault();
    if (!confirmed || !ready || locked) return;
    setSaving(true);
    setError('');
    try {
      const saved = await api('/api/markets', { method: 'POST', body: JSON.stringify({
        slot, marketId: market.id, ...form, confirmed,
      }) });
      onSaved(saved);
      setForm({ produce: '', stock: '', demand: '' });
      setConfirmed(false);
      setFilter(saved.produce);
      setNotice(en ? 'Market report saved.' : 'বাজারের তথ্য রাখা হয়েছে।');
    } catch {
      setError(t('sendError'));
    } finally { setSaving(false); }
  }
  return <article className="market-details">
    <header>
      <h2>{name}</h2>
      <a href={market.sourceUrl} target="_blank" rel="noreferrer">
        {en ? 'View map' : 'মানচিত্র দেখুন'}<ArrowUpRight size={16} />
      </a>
    </header>
    <div className="market-history">
      <h3>{en ? 'Your dated reports' : 'আপনার দেওয়া তথ্য'}</h3>
      {crops.length > 1 && <select value={filter} aria-label={labels.produce} onChange={(event) => setFilter(event.target.value)}>
        <option value="">{en ? 'All produce' : 'সব ফসল'}</option>
        {crops.map((crop) => <option key={crop} value={crop}>{crop}</option>)}
      </select>}
      {!visible.length && <p>{en ? 'No stock or demand reports yet.' : 'মজুত বা চাহিদার তথ্য এখনও নেই।'}</p>}
      {visible.map((entry, index) => <div className="market-entry" key={entry.id || index}>
        <div>
          <strong>{entry.produce}</strong>
          <time dateTime={entry.createdAt}>{time(entry.createdAt)} IST</time>
          {entry.stock && <p>{labels.stock} · {entry.stock}</p>}
          {entry.demand && <p>{labels.demand} · {entry.demand}</p>}
        </div>
        <button className="icon-button" type="button" aria-label={t('hear')} onClick={() => narrate(entry)}>
          <Volume2 size={18} />
        </button>
      </div>)}
    </div>
    <form className="market-form" onSubmit={submit}>
      <h3>{en ? 'Add a report' : 'নতুন তথ্য দিন'}</h3>
      <p>{en ? 'Use your own words. Leave anything you don’t know blank.' : 'নিজের কথায় বলুন। যা জানেন না তা ফাঁকা রাখুন।'}</p>
      {Object.entries(labels).map(([key, label]) => {
        const recording = target.current === key && voice.recording;
        return <div className="market-field" key={key}>
          <label htmlFor={`report-${key}`}>{label}</label>
          <input id={`report-${key}`} required={key === 'produce'} value={form[key]} disabled={locked}
            maxLength={key === 'produce' ? 100 : 160} onChange={(event) => change(key, event.target.value)} />
          <button type="button" className="icon-button" aria-pressed={recording}
            aria-label={(en ? 'Speak ' : 'বলুন ') + label} disabled={locked && !recording}
            onClick={() => {
              if (recording) voice.stop();
              else { target.current = key; setConfirmed(false); voice.start(); }
            }}>
            {recording ? <Square size={18} /> : <Mic size={18} />}
          </button>
        </div>;
      })}
      {voice.recording && <p role="status">{en ? 'Tap again to stop.' : 'থামাতে আবার চাপুন।'}</p>}
      {voice.busy && <p role="status">{en ? 'Listening…' : 'শুনছি…'}</p>}
      <label className="market-consent">
        <input type="checkbox" checked={confirmed} disabled={!ready || locked}
          onChange={(event) => setConfirmed(event.target.checked)} />
        {en ? 'I confirm this report for ' : 'এই বাজারের তথ্য আমি নিশ্চিত করছি · '}{name}
      </label>
      {(voice.error || error) && <p className="form-error" role="alert">{voice.error || error}</p>}
      <footer>
        <button type="button" className="secondary-button" onClick={() => narrate(form)} disabled={!ready || locked}>
          <Volume2 size={17} />{t('hear')}
        </button>
        <button type="submit" className="primary-button" disabled={!confirmed || !ready || locked}>
          <Check size={17} />{saving ? '…' : t('save')}
        </button>
      </footer>
    </form>
  </article>;
}

function Directory({ slot }) {
  const { locale, speak, t } = useFarm();
  const en = locale === 'en';
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api(`/api/markets?slot=${slot}`, { signal: controller.signal, cache: 'no-store' })
      .then((response) => { if (!controller.signal.aborted) setData(response); })
      .catch(() => { if (!controller.signal.aborted) setData({ error: true }); });
    return () => controller.abort();
  }, [slot, attempt]);

  if (!data) return <p role="status">{en ? 'Finding markets…' : 'বাজার খোঁজা হচ্ছে…'}</p>;
  if (data.error) return <div className="info-panel" role="alert"><p>{t('sendError')}</p>
    <button type="button" className="secondary-button" onClick={() => { setData(null); setAttempt(attempt + 1); }}>
      <RefreshCw size={16} />{t('retry')}
    </button></div>;
  if (!data.markets.length) return <div className="info-panel">
    <MapPin size={24} /><p>{en ? 'No markets in this directory near your plot.' : 'এই তালিকায় জমির কাছে কোনো বাজার মেলেনি।'}</p>
  </div>;
  const current = data.markets.find((item) => item.id === selected) || data.markets[0];
  const name = (market) => en ? market.name : market.nameBn;
  const distance = (market) => new Intl.NumberFormat(en ? 'en-IN' : 'bn-IN', {
    maximumFractionDigits: 2,
  }).format(market.distanceKm) + (en ? ' km' : ' কিমি');
  return <div className="market-grid">
    <section className="market-list">
      <header>
        <h2>{en ? 'From your plot' : 'আপনার জমি থেকে'}</h2>
        <button className="icon-button" type="button" aria-label={t('hear')}
          onClick={() => speak(data.markets.map((item) => name(item) + ', ' + distance(item)).join('. '), locale)}>
          <Volume2 size={18} />
        </button>
      </header>
      {data.farther && <p>{en ? `No listings within ${data.radiusKm} km. Showing farther markets.`
        : `${data.radiusKm} কিমির মধ্যে বাজার নেই। দূরের বাজার দেখানো হচ্ছে।`}</p>}
      <p>{en ? 'Straight-line distance. Check the route and trading hours before travelling.'
        : 'সোজাসুজি দূরত্ব। যাওয়ার আগে রাস্তা আর বাজারের সময় জেনে নিন।'}</p>
      <div className="market-choices">
        {data.markets.map((market) => <button type="button" key={market.id}
          aria-pressed={current.id === market.id} onClick={() => setSelected(market.id)}>
          <MapPin size={17} /><span>{name(market)}</span><strong>{distance(market)}</strong>
        </button>)}
      </div>
      <a className="market-source" href={data.sourceUrl} target="_blank" rel="noreferrer">{data.source}</a>
    </section>
    <MarketDetails key={current.id} market={current} slot={slot} reports={data.reports || []}
      onSaved={(entry) => setData((old) => ({ ...old, reports: [entry, ...(old.reports || [])] }))} />
  </div>;
}

export default function MarketsPage() {
  const { state, locale, t, geo, setPage } = useFarm();
  const fields = state.fields || [];
  const [slot, setSlot] = useState(state.active ?? fields[0]?.slot ?? 0);
  const field = fields.find((entry) => entry.slot === slot);
  const en = locale === 'en';
  return <section className="workspace-page markets-page">
    <PageHeader icon={Store} title={en ? 'Nearby markets' : 'কাছের বাজার'}
      subtitle={en ? 'West Bengal market directory and your own stock and demand reports. No live market feed.'
        : 'পশ্চিমবঙ্গের বাজারের তালিকা আর আপনার দেওয়া মজুত ও চাহিদার তথ্য। সরাসরি বাজারের খবর নয়।'}
      actions={fields.length > 0 && <select className="header-select" value={slot} aria-label={t('selectPlot')}
        onChange={(event) => setSlot(Number(event.target.value))}>
        {fields.map((item) => <option value={item.slot} key={item.slot}>{item.name}</option>)}
      </select>} />
    <details className="plan-extra"><summary>{en ? 'Vegetable trade contacts · South 24 Parganas' : 'সবজি ব্যবসার যোগাযোগ · দক্ষিণ ২৪ পরগনা'}</summary>
      <BuyerLeads bn={!en} /></details>
    {field && geo?.[slot] ? <Directory key={`${slot}-${geo[slot].updatedAt}`} slot={slot} />
      : <div className="info-panel"><MapPin size={26} /><p>{t(field ? 'noBoundary' : 'setupSub')}</p>
        <button type="button" className="primary-button" onClick={() => setPage(field ? 'map' : 'fields')}>
          {t(field ? 'startDraw' : 'addPlot')}
        </button></div>}
  </section>;
}
