import React, { useCallback, useRef, useState } from 'react';
import { Clock3, Leaf, Map, Mic, Pencil, Sprout, Square, Volume2, Waves } from 'lucide-react';
import { useFarm } from '../context.js';
import { useVoice, spokenDate } from '../lib.js';
import { t } from '../i18n.js';
import { Empty, PageHeader, Sheet } from '../ui.jsx';

export function ProfileForm({ field, isNew = false, onSave, onClose, speak, locale }) {
  const { state } = useFarm();
  const bn = locale === 'bn';
  const current = isNew ? {} : (field || {});
  const openedAt = useRef(state.version);
  const [form, setForm] = useState({
    name: current.name || '', crop: current.crop || '', season: current.season || '',
    soil: current.soil || '', sown: current.sown || '', stage: current.stage || '',
    sownDate: current.sownDate || '', stageCode: current.stageCode || '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const target = useRef(null);
  const chipWord = useRef('');
  const autoDate = useRef(current.sownDate || '');
  const setWords = useCallback((key, words) => {
    if (key === 'stage') chipWord.current = '';
    if (key === 'sown') autoDate.current = '';
    const date = key === 'sown' && spokenDate(words);
    setForm((old) => ({ ...old, [key]: words, ...(date ? { sownDate: date } : {}) }));
    setError('');
  }, []);
  const receive = useCallback(async (words) => {
    const key = target.current;
    target.current = null;
    if (!key) return;
    if (key === 'sownDate') {
      const date = spokenDate(words);
      if (!date) {
        setError(locale === 'bn' ? 'তারিখটি বুঝিনি—ক্যালেন্ডার থেকে বেছে নিন' : 'Could not understand the date. Choose it from the calendar.');
        return;
      }
      setForm((old) => ({ ...old, sown: old.sown || words, sownDate: date }));
      return;
    }
    setWords(key, words);
  }, [locale, setWords]);
  const voice = useVoice(receive, 'report', locale);
  const busy = saving || voice.busy || voice.recording;
  const labels = locale === 'en'
    ? { name: 'Plot name', crop: 'Crop name', season: 'Season', soil: 'Soil', sown: 'Sowing time, in your words', stage: 'How the plants look' }
    : { name: 'জমির নাম', crop: 'ফসলের নাম', season: 'মৌসুম', soil: 'মাটির কথা', sown: 'বোনার সময় যেভাবে বলেন', stage: 'গাছের অবস্থা যেভাবে বলেন' };
  const prompts = locale === 'en'
    ? { name: 'Say the name you use for this plot', crop: 'Say the crop name you use', season: 'Say the season name you use',
        soil: 'Describe your soil in your own words', sown: 'Say when you planted it, in your own words',
        stage: 'Describe how the plants look now', sownDate: 'Say when you planted it, such as today or 12 days ago' }
    : { name: 'আপনার জমির নাম বলুন', crop: 'আপনার ফসলের নাম বলুন', season: 'আপনার মৌসুমের নাম বলুন',
        soil: 'আপনার মাটির কথা বলুন', sown: 'কখন বুনেছেন নিজের ভাষায় বলুন',
        stage: 'গাছ এখন কেমন নিজের ভাষায় বলুন', sownDate: 'বোনার দিন বলুন, যেমন আজ বা ১২ দিন আগে' };
  const capture = (key) => {
    if (voice.busy || saving) return;
    if (voice.recording) { voice.stop(); return; }
    target.current = key;
    setError('');
    voice.start();
  };
  const fieldInput = (key, label, Icon) => <div className="profile-field" key={key}>
    <div className="field-label-row"><label htmlFor={`profile-${key}`}><span className="field-label"><Icon size={17} />{label}</span></label>
      <button className="field-speak" type="button" disabled={busy} aria-label={`${label} · ${t(locale, 'hear')}`}
        onClick={() => speak(form[key] ? `${label}. ${form[key]}` : prompts[key], locale)}><Volume2 size={16} /></button></div>
    <div className="field-input-row">
      {key === 'sownDate'
        ? <input id="profile-sownDate" required type="date" value={form.sownDate} max={state.day} disabled={busy}
          min={state.day ? new Date(Date.parse(state.day) - 730 * 86400000).toISOString().slice(0, 10) : undefined}
          onChange={(event) => {
            const date = event.target.value;
            const fill = !form.sown || form.sown === autoDate.current;
            if (fill) autoDate.current = date;
            setForm({ ...form, sownDate: date, ...(fill ? { sown: date } : {}) });
            setError('');
          }} />
        : <input id={`profile-${key}`} required value={form[key]} maxLength={58} disabled={busy}
          onChange={(event) => setWords(key, event.target.value)} />}
      <button className={`field-mic ${voice.recording && target.current === key ? 'recording' : ''}`} type="button"
        disabled={saving || voice.busy || (voice.recording && target.current !== key)}
        aria-pressed={voice.recording && target.current === key}
        aria-label={`${label} · ${voice.recording && target.current === key ? (bn ? 'থামুন' : 'Stop') : t(locale, 'saySomething')}`}
        onClick={() => capture(key)}>{voice.recording && target.current === key
          ? <Square size={16} fill="currentColor" /> : <Mic size={17} />}</button>
    </div>
  </div>;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (state.version !== openedAt.current) {
      return setError(bn ? 'তথ্য বদলেছে। বন্ধ করে জমিটি আবার খুলুন।' : 'The farm changed. Close this form and reopen the plot before editing.');
    }
    if (!form.stageCode) return setError(bn ? 'গাছের অবস্থা বেছে নিন' : 'Choose a growth stage.');
    const invalid = Object.keys(labels).find((key) => !form[key].trim() || form[key].length > 58);
    if (invalid) return setError(bn ? `${labels[invalid]} · ১ থেকে ৫৮ অক্ষরে বলুন` : `${labels[invalid]} · Use 1–58 characters.`);
    const slot = isNew ? undefined : field?.slot;
    if (state.fields?.some((item) => item.slot !== slot && item.name === form.name)) {
      return setError(bn ? 'এই নামে জমি আছে। অন্য নাম বলুন।' : 'That plot name is already in use.');
    }
    if (!isNew && Object.keys(form).every((key) => form[key] === field[key])) return onClose();
    if (!isNew && state.visits?.some((v) => v.slot === slot)
      && ['season', 'crop', 'sownDate'].some((key) => form[key] !== field[key])) {
      return setError(bn ? 'ফসল বদলানোর আগে আগের কাজের ফল বলুন।' : 'Complete the pending check before changing the crop cycle.');
    }
    setSaving(true);
    setError('');
    try {
      if (await onSave(form, slot) === false) return setError(t(locale, 'sendError'));
      onClose();
    } catch {
      setError(t(locale, 'sendError'));
    } finally { setSaving(false); }
  }
  const stages = locale === 'en'
    ? [['young', 'Seedling'], ['growing', 'Growing'], ['flower', 'Flowering'], ['ripe', 'Ripe']]
    : [['young', 'চারা'], ['growing', 'বাড়ছে'], ['flower', 'ফুল'], ['ripe', 'পাকা']];

  return <Sheet title={t(locale, isNew ? (state.fields?.length ? 'addPlot' : 'setupTitle') : 'edit')}
    eyebrow={t(locale, 'fields')} onClose={() => { if (!saving) onClose(); }}>
    <p className="sheet-help">{locale === 'bn' ? 'নিজের কথার মতো লিখুন—আপনার শব্দ বদলানো হবে না।' : 'Use the names you say. Your words will not be replaced.'}</p>
    <form className="profile-form" onSubmit={submit}>
      {fieldInput('name', labels.name, Sprout)}
      {fieldInput('crop', labels.crop, Leaf)}
      {fieldInput('season', labels.season, Waves)}
      {fieldInput('soil', labels.soil, Waves)}
      {!form.soil && <button type="button" className="secondary-button" onClick={() => setWords('soil', bn ? 'জানি না' : 'unknown')}>
        {bn ? 'মাটি চিনি না' : 'I don’t know the soil type'}</button>}
      {fieldInput('sown', labels.sown, Clock3)}
      {fieldInput('sownDate', t(locale, 'plantingDate'), Clock3)}
      {fieldInput('stage', labels.stage, Sprout)}
      <div className="stage-options" role="group" aria-label={t(locale, 'stage')}>
        {stages.map(([value, label]) => <button type="button" key={value} aria-pressed={form.stageCode === value}
          className={form.stageCode === value ? 'stage-chip selected' : 'stage-chip'} disabled={busy}
          onClick={() => {
            const fill = !form.stage || form.stage === chipWord.current;
            if (fill) chipWord.current = label;
            setForm({ ...form, stageCode: value, ...(fill ? { stage: label } : {}) });
            setError('');
            speak(label, locale);
          }}>{label}</button>)}
      </div>
      {(error || voice.error) && <p className="form-error" role="alert">{error || voice.error}</p>}
      <button className="primary-button save-profile" type="submit" disabled={busy}>
        <Sprout size={18} />{saving ? (bn ? 'জমির তথ্য রাখছি…' : 'Saving plot…') : t(locale, 'savePlot')}</button>
    </form>
  </Sheet>;
}

export default function FieldsPage({ onAdd }) {
  const { state, locale, geo, soilCards, speak, sendAction, selectPlot: activate, setPage, chatBusy, voice } = useFarm();
  const [editing, setEditing] = useState(null);
  const fields = state.fields || [];
  const busy = chatBusy || voice.busy || voice.recording;
  const pending = ['due', 'hit', 'warning'].includes(state.step);
  async function selectPlot(slot, openMap = false) {
    if (busy || pending) return;
    if (slot !== state.active && !await activate(slot)) return;
    if (openMap) setPage('map');
  }

  return <section className="workspace-page">
    <PageHeader icon={Sprout} title={t(locale, 'fields')} subtitle={t(locale, 'setupSub')}
      actions={pending ? <button className="primary-button compact" type="button" onClick={() => setPage('farm')}>
          <Mic size={17} />{locale === 'bn' ? 'আগের প্রশ্নের উত্তর দিন' : 'Finish check-in'}</button>
        : fields.length < 8 && <button className="primary-button compact" type="button" onClick={onAdd} disabled={busy}>
          <Sprout size={17} />{t(locale, 'addPlot')}</button>} />
    {!fields.length ? <Empty icon={Sprout}>{t(locale, 'setupSub')}</Empty> : <div className="field-grid">
      {fields.map((field) => {
        const boundary = geo?.[field.slot];
        const card = soilCards?.[field.slot];
        return <article className={`field-card ${state.active === field.slot ? 'active' : ''}`} key={field.slot}>
          <header><span className="field-card-icon"><Sprout size={22} /></span>
            <span className="field-card-status">{state.active === field.slot ? (locale === 'bn' ? 'নির্বাচিত' : 'Selected') : ''}</span></header>
          <h2>{field.name}</h2>
          <p className="field-card-crop">{field.crop} · {field.season}</p>
          <p className="field-card-stage">{field.stage}</p>
          <div className="field-card-meta">
            <span><Map size={15} />{boundary ? `${boundary.areaHa} ha` : (locale === 'bn' ? 'সীমানা নেই' : 'No boundary')}</span>
            <span><Waves size={15} />{card ? (card.ph ? `pH ${card.ph}` : (locale === 'bn' ? 'মাটির কার্ড আছে' : 'Soil card')) : (locale === 'bn' ? 'মাটির পরীক্ষা যোগ করুন' : 'No soil test recorded')}</span>
          </div>
          <div className="field-card-actions">
            <button className="secondary-button" type="button" disabled={busy}
              onClick={() => speak([field.name, field.crop, field.season, boundary && boundary.areaHa + (locale === 'bn' ? ' হেক্টর' : ' hectares'), field.soil, field.sown, field.stage].join('. '), locale)}>
              <Volume2 size={16} />{t(locale, 'hear')}</button>
            {!pending && <>
              {state.active !== field.slot && <button className="primary-button compact" type="button"
                disabled={busy} onClick={() => selectPlot(field.slot)}>{locale === 'bn' ? 'বেছে নিন' : 'Select'}</button>}
              <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditing(field)}>
                <Pencil size={16} />{t(locale, 'edit')}</button>
              <button className="secondary-button" type="button" disabled={busy} onClick={() => selectPlot(field.slot, true)}>
                <Map size={16} />{t(locale, boundary ? 'map' : 'startDraw')}</button>
            </>}
          </div>
        </article>;
      })}
    </div>}
    {editing && <ProfileForm key={editing.slot} field={editing} locale={locale} speak={speak}
      onClose={() => setEditing(null)} onSave={(field, slot) => sendAction('profile', { field, slot })} />}
  </section>;
}
