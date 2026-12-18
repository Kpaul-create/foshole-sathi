import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Calculator, CheckCircle2, Fuel, Map, Mic, Save, Sprout, Square, Tractor, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api, useVoice } from '../lib.js';
import { t } from '../i18n.js';
import { TractorBudget } from '../Planning.jsx';
import { Empty, PageHeader } from '../ui.jsx';
import '../fuel.css';

const blank = { vehicle: '', task: '', areaHa: '', workedHa: '', fuelLitres: '', passes: '1', pricePerLitre: '' };
const digits = '০১২৩৪৫৬৭৮৯';

function quantity(raw) {
  const text = String(raw).trim().replace(/[০-৯]/g, (ch) => String(digits.indexOf(ch)));
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function formatted(value, bn) {
  if (value > 0 && value < 0.0001) return bn ? '০.০০০১ এর কম' : 'under 0.0001';
  return value.toLocaleString(bn ? 'bn-IN' : 'en-IN', { maximumFractionDigits: 4 });
}

function comparisonText(result, bn) {
  const c = result.comparison;
  if (!c) return '';
  if (!c.comparable) return bn ? 'একই কাজের মাপ দিয়ে তুলনা করুন।' : 'Compare measurements for the same task.';
  if (c.lowerUse === 'equal') return bn ? 'দুটির আনুমানিক জ্বালানি সমান।' : 'The two readings give the same fuel estimate.';
  const litres = formatted(c.differenceLitres, bn);
  const money = c.differenceCost ? formatted(c.differenceCost, bn) : '';
  const vehicle = c.lowerUse === 'current' ? result.inputs.vehicle : c.vehicle;
  const choice = c.vehicle !== result.inputs.vehicle ? vehicle
    : c.lowerUse === 'current' ? (bn ? 'নতুন মাপ' : 'New reading') : (bn ? 'আগের মাপ' : 'Earlier reading');
  return bn ? `${choice} · প্রায় ${litres} লিটার${money ? ` ও ${money} টাকা` : ''} কম লাগতে পারে।`
    : `${choice} · about ${litres} L less${money ? ` (₹${money})` : ''}.`;
}

function narration(result, field, bn) {
  const { vehicle, task, passes } = result.inputs;
  const litres = formatted(result.totalLitres, bn);
  const price = result.totalCost == null ? '' : formatted(result.totalCost, bn);
  const area = formatted(result.areaHa, bn);
  const text = bn
    ? `${field.name} জমিতে ${vehicle} দিয়ে ${task}। ${area} হেক্টরে ${formatted(passes, bn)} বার কাজ করতে প্রায় ${litres} লিটার জ্বালানি লাগতে পারে। ${price ? `আনুমানিক খরচ ${price} টাকা।` : ''}`
    : `${field.name}. ${task} with ${vehicle}. For ${passes} ${passes === 1 ? 'pass' : 'passes'} over ${area} hectares, allow about ${litres} litres. ${price ? `Estimated fuel cost is ${price} rupees.` : ''}`;
  return [text, comparisonText(result, bn), bn ? 'আজ কাজ শেষে আসলে কতটা জ্বালানি লাগল লিখে রাখুন।'
    : 'After work today, record how much fuel you actually used.'].filter(Boolean).join(' ');
}

function FuelResult({ result, field, bn, onCompare, busy, onSave, saved, consent, setConsent, saving }) {
  const { speak, locale } = useFarm();
  const fmt = (number) => formatted(number, bn);
  const c = result.comparison;
  const inputs = result.inputs;
  return <section className="fuel-estimate" aria-live="polite">
    <div className="fuel-total">
      <div className="fuel-row">
        <span><Fuel size={19} />{bn ? 'আনুমানিক জ্বালানি' : 'Estimated fuel'}</span>
        <button className="secondary-button" type="button" disabled={busy}
          onClick={() => speak(narration(result, field, bn), locale)}><Volume2 size={17} />{t(locale, 'hear')}</button>
      </div>
      <strong>{fmt(result.totalLitres)} <small>{bn ? 'লিটার' : 'L'}</small></strong>
      <p>{inputs.vehicle} · {inputs.task}</p>
      <p>{fmt(result.areaHa)} {bn ? 'হেক্টর' : 'ha'} × {fmt(inputs.passes)} {bn ? 'বার' : inputs.passes === 1 ? 'pass' : 'passes'}</p>
      <div className="fuel-breakdown">
        <span>{bn ? 'প্রতি হেক্টরে একবার' : 'Per hectare per pass'}<b>{fmt(result.litresPerHa)} {bn ? 'লিটার' : 'L'}</b></span>
        {result.totalCost != null && <span>{bn ? 'জ্বালানির খরচ' : 'Fuel cost'}<b>₹{fmt(result.totalCost)}</b></span>}
      </div>
    </div>
    {c && <div className="fuel-comparison">
      <h3>{bn ? 'একই কাজের তুলনা' : 'Same job comparison'}</h3>
      {c.comparable && [[c.vehicle, c.referenceLitres], [inputs.vehicle, result.totalLitres]].map(([name, value], index) =>
        <div className="fuel-bar" key={index}>
          <div className="fuel-row"><span>{name}</span><b>{fmt(value)} {bn ? 'লিটার' : 'L'}</b></div>
          <div><i style={{ width: `${value / Math.max(c.referenceLitres, result.totalLitres) * 100}%` }} /></div>
        </div>)}
      <strong>{comparisonText(result, bn)}</strong>
      {c.comparable && <p>{bn ? 'একই জমি, একই বার কাজ ও একই দামে হিসাব। মাটি ও কাজের গভীরতা মিললে তুলনা করুন।'
        : 'Same area, pass count and unit price. Compare only for similar soil and working depth.'}</p>}
    </div>}
    <button className="secondary-button" type="button" disabled={busy} onClick={onCompare}>
      <ArrowLeftRight size={18} />{bn ? 'অন্য গাড়ির সঙ্গে তুলনা' : 'Compare another vehicle'}
    </button>
    {saved ? <div className="fuel-saved"><CheckCircle2 size={18} />{bn ? 'এই জমির মাপ রাখা আছে' : 'Measurement saved for this plot'}</div>
      : <div className="fuel-consent">
        <label><input type="checkbox" checked={consent} disabled={busy} onChange={(e) => setConsent(e.target.checked)} />
          {bn ? 'এই মাপ আমার। এই জমির আগের মাপের জায়গায় এটি মনে রাখুন।'
            : 'I confirm these inputs. Remember them as the latest reading for this plot.'}</label>
        <button type="button" className="primary-button" disabled={!consent || busy} onClick={onSave}>
          <Save size={17} />{saving ? (bn ? 'রাখছি…' : 'Saving…') : (bn ? 'মাপ রাখুন' : 'Save reading')}</button>
      </div>}
  </section>;
}

function PlotPlanner({ field, fields, setSlot, area, bn }) {
  const { locale, speak, autoSpeak } = useFarm();
  const [form, setForm] = useState(blank);
  const [result, setResult] = useState(null);
  const [reference, setReference] = useState(null);
  const [saved, setSaved] = useState(false);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState('load');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const speechField = useRef(null);
  const vehicle = useRef(null);
  const output = useRef(null);
  const labels = bn ? {
    vehicle: 'গাড়ি বা যন্ত্রের নাম', task: 'কাজের নাম', areaHa: 'জমির মাপ (হেক্টর)',
    workedHa: 'কাজের মাপ (হেক্টর)', fuelLitres: 'লেগেছিল (লিটার)', passes: 'এবার কত বার',
    pricePerLitre: 'প্রতি লিটার ₹ (ঐচ্ছিক)',
  } : {
    vehicle: 'Vehicle or machine', task: 'Field task', areaHa: 'Plot area (ha)',
    workedHa: 'Area worked (ha)', fuelLitres: 'Fuel used (L)', passes: 'Passes planned',
    pricePerLitre: '₹ per litre (optional)',
  };

  useEffect(() => {
    const controller = new AbortController();
    setPhase('load');
    api(`/api/fuel?slot=${field.slot}`, { signal: controller.signal, cache: 'no-store' }).then(({ plan }) => {
      if (controller.signal.aborted) return;
      if (plan) {
        setForm({ ...blank, ...plan.inputs, pricePerLitre: plan.inputs.pricePerLitre ?? '' });
        setResult(plan);
        setReference(plan.inputs);
        setSaved(true);
      }
      setPhase('');
    }).catch(() => { if (!controller.signal.aborted) setPhase('failed'); });
    return () => controller.abort();
  }, [field.slot, retry]);

  function update(key, value) {
    setForm((old) => ({ ...old, [key]: value }));
    setError('');
    setConsent(false);
    setResult(null);
    setSaved(false);
  }
  const voice = useVoice((words) => update(speechField.current, words), 'report', locale);
  const busy = Boolean(phase) || voice.busy || voice.recording;

  function compare() {
    setReference(result.inputs);
    setForm({ ...form, vehicle: '', fuelLitres: '', workedHa: '' });
    setResult(null);
    setConsent(false);
    setSaved(false);
    setError('');
    vehicle.current?.focus();
  }

  async function calculate(save) {
    if (busy || (save && (!result || !consent))) return;
    const payload = { slot: field.slot, save, vehicle: form.vehicle, task: form.task };
    for (const key of ['workedHa', 'fuelLitres', 'passes', 'pricePerLitre', ...(!area ? ['areaHa'] : [])]) {
      if (key === 'pricePerLitre' && !String(form[key]).trim()) continue;
      payload[key] = quantity(form[key]);
      if (!payload[key] || (key === 'passes' && !Number.isInteger(payload[key]))) return setError(key);
    }
    if (reference && !(save && !result.comparison)) payload.reference = reference;
    setError('');
    setPhase(save ? 'save' : 'calculate');
    try {
      const answer = await api('/api/fuel', { method: 'POST', body: JSON.stringify(payload) });
      setResult(answer);
      setSaved(save);
      setConsent(false);
      if (save) setReference(answer.inputs);
      if (!save && autoSpeak) speak(narration(answer, field, bn), locale);
      if (!save) requestAnimationFrame(() => output.current?.scrollIntoView({ block: 'nearest' }));
    } catch (caught) {
      setError(Object.hasOwn(labels, caught.message) ? caught.message : 'send');
    } finally { setPhase(''); }
  }

  function input(key, text = false) {
    const active = voice.recording && speechField.current === key;
    return <div className="fuel-field">
      <label htmlFor={`fuel-${key}`}>{labels[key]}</label>
      <div>
        <input id={`fuel-${key}`} ref={key === 'vehicle' ? vehicle : null} value={form[key]} disabled={busy}
          required={key !== 'pricePerLitre'} maxLength={text ? 44 : 14} aria-invalid={error === key}
          inputMode={text ? 'text' : key === 'passes' ? 'numeric' : 'decimal'} autoComplete="off"
          onChange={(e) => update(key, e.target.value)} />
        {text && <button className={`field-mic ${active ? 'recording' : ''}`} type="button"
          disabled={busy && !active} aria-label={`${labels[key]} · ${active ? (bn ? 'থামুন' : 'Stop') : (bn ? 'বলুন' : 'Speak')}`}
          aria-pressed={active} onClick={() => {
            if (active) voice.stop();
            else { speechField.current = key; voice.start(); }
          }}>{active ? <Square size={17} fill="currentColor" /> : <Mic size={17} />}</button>}
      </div>
    </div>;
  }

  return <div className="fuel-layout">
    <form className="workspace-form fuel-form" onSubmit={(e) => { e.preventDefault(); calculate(false); }}>
      <label>{t(locale, 'selectPlot')}
        <select value={field.slot} disabled={busy && phase !== 'failed'} onChange={(e) => setSlot(Number(e.target.value))}>
          {fields.map((f) => <option key={f.slot} value={f.slot}>{f.name} · {f.crop}</option>)}
        </select>
      </label>
      {phase === 'failed' ? <div role="alert">
        <p>{bn ? 'আগের মাপ পাওয়া যায়নি।' : 'Could not load the saved reading.'}</p>
        <button type="button" className="secondary-button" onClick={() => setRetry(retry + 1)}>{t(locale, 'retry')}</button>
      </div> : <>
        {area ? <div className="fuel-mapped"><Map size={18} />
          {bn ? 'মানচিত্রের মাপ' : 'Mapped area'} <b>{formatted(area, bn)} {bn ? 'হেক্টর' : 'ha'}</b>
        </div> : input('areaHa')}
        <div className="fuel-pair">{input('vehicle', true)}{input('task', true)}</div>
        <h2>{bn ? 'আগে একবার কাজের মাপ' : 'One measured pass'}</h2>
        <div className="fuel-pair">{input('workedHa')}{input('fuelLitres')}</div>
        <div className="fuel-pair">{input('passes')}{input('pricePerLitre')}</div>
        {voice.error && <p className="form-error" role="alert">{voice.error}</p>}
        {error && <p className="form-error" role="alert">{error === 'send' ? t(locale, 'sendError')
          : (bn ? `${labels[error]} আবার দেখুন।` : `Check the value for ${labels[error]}.`)}</p>}
        <button className="primary-button" type="submit" disabled={busy || saved}>
          <Calculator size={18} />{phase === 'load' ? (bn ? 'মাপ খুঁজছি…' : 'Loading reading…')
            : phase === 'calculate' ? (bn ? 'হিসাব করছি…' : 'Calculating…') : (bn ? 'হিসাব করুন' : 'Calculate fuel')}
        </button>
      </>}
    </form>
    <div ref={output} className="fuel-output">
      {result ? <FuelResult {...{ result, field, bn, busy, saved, consent, setConsent }}
        onCompare={compare} onSave={() => calculate(true)} saving={phase === 'save'} />
        : <div className="fuel-guide"><Tractor size={42} />
          {reference ? <>
            <h2>{bn ? 'তুলনার জন্য' : 'Comparing against'}</h2>
            <strong>{reference.vehicle} · {reference.task}</strong>
            <p>{formatted(reference.fuelLitres, bn)} {bn ? 'লিটার' : 'L'} / {formatted(reference.workedHa, bn)} {bn ? 'হেক্টর' : 'ha'}</p>
          </> : <h2>{bn ? 'নিজের মাপ দিয়ে শুরু করুন' : 'Use your own measurements'}</h2>}
          <p>{bn ? 'একবার একই কাজ করতে কত জমিতে কত লিটার জ্বালানি লেগেছিল বলুন। রাস্তার যাত্রা আলাদা রাখুন।'
            : 'Enter fuel used and area covered for one pass of the same task. Exclude road travel.'}</p>
          <small>{bn ? 'লিটার ÷ কাজের মাপ × জমির মাপ × বার' : 'Litres ÷ area worked × plot area × passes'}</small>
        </div>}
    </div>
  </div>;
}

export default function FuelPage() {
  const { state, locale, geo, speak, setPage } = useFarm();
  const fields = state.fields || [];
  const [slot, setSlot] = useState(state.active ?? fields[0]?.slot);
  const field = fields.find((item) => item.slot === slot) || fields[0];
  const area = geo?.[field?.slot]?.areaHa;
  const bn = locale === 'bn';
  const instructions = bn
    ? 'জমি বেছে নিন। গাড়ি আর কাজের নাম বলুন। আগে একবার একই কাজ করতে কত হেক্টরে কত লিটার লেগেছিল লিখুন। এবার কত বার কাজ করবেন লিখে হিসাব করুন।'
    : 'Choose a plot. Say the vehicle and job. Enter hectares worked and litres used in one previous pass. Enter the number of passes planned, then calculate.';
  return <section className="workspace-page fuel-page">
    <PageHeader icon={Fuel} title={bn ? 'জ্বালানির হিসাব' : 'Fuel planner'}
      subtitle={bn ? 'জমির মাপ অনুযায়ী খরচ ও গাড়ির তুলনা' : 'Estimate fieldwork fuel and compare vehicles'}
      actions={<button type="button" className="secondary-button" onClick={() => speak(instructions, locale)}>
        <Volume2 size={18} />{bn ? 'নিয়ম শুনুন' : 'Hear instructions'}</button>} />
    {area > 0 && <details className="plan-extra"><summary>{bn ? 'জমি চাষ ও বীজ বোনার নমুনা হিসাব' : 'Estimate ploughing and seeding'}</summary>
      <TractorBudget key={field.slot} area={area} bn={bn} /></details>}
    {!field ? <Empty icon={Sprout}><button type="button" className="primary-button"
      onClick={() => setPage('fields')}>{t(locale, 'addPlot')}</button></Empty>
      : <PlotPlanner key={`${field.slot}-${area || ''}`} {...{ field, fields, setSlot, area, bn }} />}
  </section>;
}
