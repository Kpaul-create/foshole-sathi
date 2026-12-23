import { Recover, DeviceAccess, useDialogFocus } from './Access.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Check, Keyboard, Pause, AudioLines, BookOpen, Boxes, Camera, ChevronRight, ClipboardList, CloudLightning,
  LayoutDashboard, Layers, Map, Menu, MessageSquareText, Send, Settings, Sprout, Trash2, Volume2, X, Store, Tractor, Leaf,
} from 'lucide-react';
const PlotPage = React.lazy(() => import('./pages/PlotPage.jsx'));
import '@fontsource-variable/dm-sans/standard.css';
import '@fontsource-variable/noto-sans-bengali';
import './style.css';
import './polish.css';
import './appearance.css';
import './design.css';

import { FarmContext, useFarm } from './context.js';
import { t as translate } from './i18n.js';
import { advisoryError, api, isQuestion, isSmallTalk, useVoice } from './lib.js';
import { Brand, IconButton, LanguageSwitch, MicControl, SpotlightCard } from './ui.jsx';
import FarmPage from './pages/FarmPage.jsx';
import FieldsPage, { ProfileForm } from './pages/FieldsPage.jsx';
const MapPage = React.lazy(() => import('./pages/MapPage.jsx'));
const SoilPage = React.lazy(() => import('./pages/SoilPage.jsx'));
const FuelPage = React.lazy(() => import('./pages/FuelPage.jsx'));
const MarketsPage = React.lazy(() => import('./pages/MarketsPage.jsx'));
const GrowingPage = React.lazy(() => import('./pages/GrowingPage.jsx'));
const ScansPage = React.lazy(() => import('./pages/ScansPage.jsx'));
const WeatherPage = React.lazy(() => import('./pages/WeatherPage.jsx'));
const AdvisorPage = React.lazy(() => import('./pages/AdvisorPage.jsx'));
import { InfoPage, InventoryPage, ReportsPage, TasksPage } from './pages/WorkspacePages.jsx';

const NAV = [
  { label: 'Main', items: [['farm', LayoutDashboard], ['fields', Layers], ['map', Map], ['plan', Leaf], ['stores', Boxes]] },
  { label: 'Agronomy', items: [['weather', CloudLightning], ['soil', Layers], ['growing', Leaf], ['scans', Camera], ['advisory', MessageSquareText]] },
  { label: 'Management', items: [['fuel', Tractor], ['markets', Store], ['tasks', ClipboardList], ['reports', BookOpen]] },
];

function Onboarding({ onComplete, locale, onLocaleChange }) {
  const [message, setMessage] = useState('');
  const [consentText, setConsentText] = useState('');
  const [textBusy, setTextBusy] = useState(false);
  const en = locale === 'en';
  async function complete(consentToken) {
    setMessage('');
    await api('/api/onboard', { method: 'POST', body: JSON.stringify({ consentToken }) });
    // The account exists now. A failed language preference must never
    // lead the farmer back to consent and a second empty account.
    try {
      await api('/api/farm', { method: 'PATCH', body: JSON.stringify({ language: locale }) });
    } finally {
      await onComplete();
    }
  }
  const voice = useVoice(async (_, consentToken) => complete(consentToken), 'consent', locale);
  async function submitText(event, answer = consentText) {
    event.preventDefault();
    if (!answer.trim() || textBusy || voice.busy || voice.recording) return;
    stop();
    setTextBusy(true); setMessage('');
    try {
      const { consentToken } = await api('/api/consent', {
        method: 'POST', body: JSON.stringify({ answer, language: locale }),
      });
      await complete(consentToken);
    } catch (caught) {
      setMessage(caught.message === 'consent'
        ? (en ? 'Type “yes” to give consent' : 'সম্মতি দিতে “হ্যাঁ” লিখুন')
        : translate(locale,'sendError'));
    } finally { setTextBusy(false); }
  }
  const intro = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [typing, setTyping] = useState(false);
  const stop = () => { if (intro.current) intro.current.pause(); setPlaying(false); };
  const listen = async () => {
    if (playing) return stop();
    try {
      await intro.current.play();
      setPlaying(true);
    } catch { setMessage(translate(locale, 'sendError')); }
  };
  useEffect(() => () => { intro.current?.pause(); }, []);
  return <main className="welcome">
    <header><Brand locale={locale} /><LanguageSwitch locale={locale}
      onChange={language => { stop(); setMessage(''); onLocaleChange(language); }} /></header>
    <section className="welcome-center">
      <h1>{en ? 'Talk to your farm companion' : 'বলুন, শুনছি'}</h1>
      <p>{en ? 'May I remember your plot and crop details in Geniffy?' : 'আপনার জমি ও ফসলের কথা জেনিফিতে মনে রাখব?'}</p>
      <audio ref={intro} preload="none" src={'/voice/intro-' + locale + '.mp3'} onEnded={stop} />
      <MicControl voice={voice} onPress={() => {
        stop(); setMessage('');
        if (!textBusy) voice.recording ? voice.stop() : voice.start();
      }} label={en ? 'Tap and say “yes” to agree' : 'রাজি থাকলে চাপ দিয়ে “হ্যাঁ” বলুন'} locale={locale} />
      <div className="welcome-tools">
        <button type="button" onClick={listen} disabled={voice.recording}>
          {playing ? <Pause size={19}/> : <Volume2 size={19}/>}
          {playing ? (en ? 'Pause' : 'থামুন') : (en ? 'Listen' : 'শুনুন')}
        </button>
        <button type="button" onClick={() => setTyping(!typing)} aria-expanded={typing}>
          <Keyboard size={19}/>{en ? 'Type' : 'লিখুন'}
        </button>
      </div>
      {voice.error && !typing && <button className="consent-retry" type="button"
        disabled={textBusy || voice.busy || voice.recording}
        onClick={event => submitText(event, en ? 'yes' : 'হ্যাঁ')}>
        <Check size={21} aria-hidden="true"/>
        {textBusy ? '…' : (en ? 'Yes, remember my plot details' : 'হ্যাঁ, জমির তথ্য মনে রাখুন')}
      </button>}
      {typing && <form className="typed-consent" onSubmit={submitText}>
        <div><input autoFocus id="typed-consent" type="text" maxLength={40} value={consentText}
          aria-label={en ? 'Type yes' : 'হ্যাঁ লিখুন'} placeholder={en ? 'Type yes' : 'হ্যাঁ লিখুন'}
          disabled={textBusy || voice.busy || voice.recording} onChange={e => setConsentText(e.target.value)} />
        <button className="typed-consent-submit" type="submit"
          disabled={!consentText.trim() || textBusy || voice.busy || voice.recording}>
          {textBusy ? '…' : translate(locale, 'consentAgree')}</button></div>
      </form>}
      {message && <p className="error-note" role="alert">{message}</p>}
      <Recover en={en} onComplete={onComplete}/>
      <small>{en ? 'Use non-sensitive details. On the hosted site Cloudflare transcribes speech. Erase your saved details in Settings.' : 'ব্যক্তিগত তথ্য দেবেন না। অনলাইন সাইটে ক্লাউডফ্লেয়ার আপনার কথা লিখে দেয়। সেটিংস থেকে তথ্য মুছতে পারবেন।'}</small>
    </section>
  </main>;
}

function MemoryPanel({ data, onClose, locale, speak }) {
  const [forgetError, setForgetError] = useState('');
  const [armed, setArmed] = useState(false);
  const context = data?.context;
  const events = [...(data?.events || [])].reverse().slice(0, 6);
  const narration = context || (data?.field ? `${data.field.name}. ${data.field.crop}. ${data.field.stage}.`
    : locale === 'bn' ? 'এখনও কিছু মনে রাখা হয়নি।' : 'Nothing has been remembered yet.');
  return <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="memory-title">
      <header className="sheet-head"><div><h2 id="memory-title">{locale==='bn'?'আমার তথ্য':'My data'}</h2></div>
        <IconButton icon={X} label={translate(locale,'close')} onClick={onClose} /></header>
      <button className="listen-memory" disabled={!data} type="button" onClick={() => speak(narration, locale)}><Volume2 size={19} />{translate(locale,'hear')}</button>
      {data?.error && <p className="form-error" role="alert">{data.error}</p>}
      <div className="memory-context"><BookOpen size={20} /><p>{context || (locale === 'bn'
        ? 'আপনার বলা জমির কথা এখানে দেখা যাবে।' : 'The things you say about your farm will appear here.')}</p></div>
      {!data && <p role="status">{translate(locale,'loading')}</p>}
      <div className="memory-events">{events.map((event, index) => <div className="memory-event" key={`${event.date}-${index}`}>
        <span className="event-icon"><Sprout size={18} /></span>
        <div><strong>{event.plot}</strong><p>{event.words}</p><small>{event.date}</small></div>
      </div>)}</div>
      {forgetError && <p className="form-error" role="alert">{forgetError}</p>}
      {armed && <div className="forget-confirm" role="alert">
        <p>{translate(locale,'forgetConfirm')}</p>
        <button type="button" onClick={async () => {
          try {
            await api('/api/forget', { method: 'POST', body: '{}' });
            window.location.reload();
          } catch {
            setForgetError(translate(locale,'sendError')); setArmed(false);
          }
        }}>{translate(locale,'yesDelete')}</button>
        <button type="button" onClick={() => setArmed(false)}>{translate(locale,'cancel')}</button>
      </div>}
      <button className="forget-button" type="button" onClick={() => setArmed(true)}><Trash2 size={18} />{translate(locale,'forgetMe')}</button>
    </section>
  </div>;
}

function LogPanel({ calls, onClose, locale }) {
  return <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="log-title">
      <header className="sheet-head"><div><p className="eyebrow">Geniffy · live</p><h2 id="log-title">{translate(locale,'memoryActivity')}</h2></div>
        <IconButton icon={X} label={translate(locale,'close')} onClick={onClose} /></header>
      <SpotlightCard className="call-spotlight">
        <div className="call-list" aria-live="polite">
          {!calls.length && <p className="empty-note">{locale === 'bn' ? 'কথা বললে স্মৃতির কাজ এখানে দেখা যাবে।' : 'Memory calls will appear here.'}</p>}
          {[...calls].reverse().map((item) => <div className="call-row" key={item.id}>
            <AudioLines size={18} aria-hidden="true" />
            <div className="call-description"><strong>{item.name}</strong><span>{item.status === 'ok'
              ? (locale === 'bn' ? 'সম্পন্ন' : 'Done') : item.status === 'pending'
                ? (locale === 'bn' ? 'চলছে' : 'Working') : (locale === 'bn' ? 'সমস্যা' : 'Error')}</span></div>
            <small>{item.rid || item.http || ''}</small>
          </div>)}
        </div>
      </SpotlightCard>
    </section>
  </div>;
}

function TelegramPanel({ onClose, speak, locale }) {
  const [link, setLink] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    api('/api/telegram/link', { method: 'POST' })
      .then((result) => { if (active) setLink(result); })
      .catch(() => { if (active) setError(locale === 'bn'
        ? 'Telegram চালু করতে সার্ভারে Bot token যোগ করতে হবে।' : 'Add a Telegram bot token on the server to enable this.'); });
    return () => { active = false; };
  }, [locale]);
  const spoken = link ? (locale === 'bn'
    ? `Telegram-এ ${link.bot.split('/').pop()} খুঁজুন। বারো অঙ্কের কোডটি পাঠান।`
    : `Find ${link.bot.split('/').pop()} on Telegram and send the twelve-digit code.`) : '';
  return <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="telegram-title">
      <header className="sheet-head"><div><p className="eyebrow">{locale === 'bn' ? 'কথার আরেকটি পথ' : 'Another way to talk'}</p><h2 id="telegram-title">Telegram</h2></div>
        <IconButton icon={X} label={translate(locale,'close')} onClick={onClose} /></header>
      {error ? <p className="form-error" role="alert">{error}</p> : link ? <>
        <p className="sheet-help">{locale === 'bn' ? 'এই কোডটি শুধু আপনার Telegram account যুক্ত করবে।' : 'This one-time code only pairs your Telegram account.'}</p>
        <a className="telegram-bot-link" href={link.bot} target="_blank" rel="noreferrer"><Send size={18} />{locale === 'bn' ? 'Bot খুলুন' : 'Open bot'}</a>
        <div className="pair-code" aria-label={translate(locale,'connectTelegram')}>{link.code}</div>
        <button className="listen-memory" type="button" onClick={() => speak(spoken, locale)}><Volume2 size={19} />{translate(locale,'hear')}</button>
        <button className="copy-code" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(link.code); setCopied(true); }
          catch { setError(locale === 'bn' ? 'কোড কপি হয়নি' : 'Could not copy the code'); }
        }}><ChevronRight size={18} />{copied ? (locale === 'bn' ? 'কপি হয়েছে' : 'Copied') : (locale === 'bn' ? 'কোড কপি করুন' : 'Copy code')}</button>
      </> : <p className="empty-note">{locale === 'bn' ? 'কোড তৈরি হচ্ছে…' : 'Creating code…'}</p>}
    </section>
  </div>;
}

function FarmDetailsPanel({ profile, locale, onSave, onClose, changeLocale, autoSpeak, toggleAutoSpeak, openPrivacy }) {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'light');
  const bn = locale === 'bn';
  function appearance(value) {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    localStorage.setItem('sathi-theme', value);
  }
  const {geo, state} = useFarm();
  const mapped = state.fields.filter(field => geo[field.slot]);
  const mappedHa = mapped.reduce((sum,field)=>sum+geo[field.slot].areaHa,0);
  const [form, setForm] = useState({
    areaValue: profile?.area_value ?? '', areaUnit: profile?.area_unit || 'acre',
    areaWords: profile?.area_words || '', language: locale,
    geminiAllowed: Boolean(profile?.gemini_allowed),
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await onSave({ ...form, areaValue: form.areaValue === '' ? null : Number(form.areaValue), language: locale });
      onClose();
    } catch (caught) { setError(caught.message || translate(locale,'sendError')); }
    finally { setBusy(false); }
  }
  return <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="sheet preferences" role="dialog" aria-modal="true" aria-labelledby="farm-details-title">
      <header className="sheet-head"><div><h2 id="farm-details-title">{bn?'সেটিংস':'Settings'}</h2></div>
        <IconButton icon={X} label={translate(locale,'close')} onClick={onClose} /></header>
      <section className="preference-list">
        <div><strong>{bn?'ভাষা':'Language'}</strong><LanguageSwitch locale={locale} onChange={changeLocale}/></div>
        <div><strong>{bn?'ডার্ক মোড':'Dark mode'}</strong>
          <button type="button" className="pref-switch" role="switch" aria-checked={theme==='dark'} aria-label={bn?'ডার্ক মোড':'Dark mode'}
            onClick={()=>appearance(theme==='dark'?'light':'dark')}><span/></button></div>
        <div><strong>{bn?'উত্তর পড়ে শোনান':'Read replies aloud'}</strong>
          <button type="button" className="pref-switch" role="switch" aria-checked={autoSpeak} aria-label={bn?'উত্তর পড়ে শোনান':'Read replies aloud'}
            onClick={toggleAutoSpeak}><span/></button></div>
        <div><strong>{bn?'গোপনীয়তা':'Privacy'}</strong><button type="button" className="text-link" onClick={openPrivacy}>
          {bn?'তথ্য দেখুন বা মুছুন':'View or erase my data'}<ChevronRight size={17}/></button></div>
      </section>
      <DeviceAccess bn={bn}/>
      <form className="workspace-form" onSubmit={submit}>
        <h3>{bn?'খামার ও এআই':'Farm & AI'}</h3>
        {mapped.length>0 && <p className="mapped-total">
          {bn?'মানচিত্রে মোট':'Mapped total'} · {Number(mappedHa.toFixed(4))} ha
          <small>{mapped.length}/{state.fields.length} {bn?'জমির সীমানা আঁকা হয়েছে':'plots mapped'} · {bn?'আপনার নিজের মাপ আলাদা থাকবে।':'Your own farm measurement stays separate.'}</small>
        </p>}
        <label>{translate(locale,'area')}<div className="inline-fields">
          <input type="number" min="0.01" max="100000" step="any" value={form.areaValue}
            onChange={(event) => setForm({ ...form, areaValue: event.target.value })} />
          <select value={form.areaUnit} onChange={(event) => setForm({ ...form, areaUnit: event.target.value })}>
            <option value="acre">acre</option><option value="bigha">bigha</option><option value="hectare">hectare</option>
          </select>
        </div></label>
        <label>{translate(locale,'areaWords')}<input maxLength={120} value={form.areaWords}
          onChange={(event) => setForm({ ...form, areaWords: event.target.value })} /></label>
        <label className="consent-check"><input type="checkbox" checked={form.geminiAllowed}
          onChange={(event) => setForm({ ...form, geminiAllowed: event.target.checked })} />
          <span>{translate(locale,'gemini')}<small>{translate(locale,'consentNote')}</small></span></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="workspace-actions">
          <button type="button" className="secondary-button" onClick={onClose}>{translate(locale,'cancel')}</button>
          <button className="primary-button" type="submit" disabled={busy}>{translate(locale,'save')}</button>
        </div>
      </form>
    </section>
  </div>;
}

class ToolBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    const bn = this.props.locale === 'bn';
    return <section className="workspace-empty" role="alert">
      <p>{bn ? 'পাতাটি খোলা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'
        : 'This page could not load. Check your connection and reload.'}</p>
      <button className="primary-button" type="button" onClick={() => window.location.reload()}>
        {bn ? 'আবার খুলুন' : 'Reload app'}
      </button>
    </section>;
  }
}

function App() {
  const [state, setState] = useState(null);
  const [locale, setLocale] = useState(() => localStorage.getItem('sathi-language') || 'bn');
  const [page, setPage] = useState(() => new URLSearchParams(location.search).get('view') === 'plan' ? 'plan' : 'farm');
  const [sidebar, setSidebar] = useState(false);
  React.useLayoutEffect(() => { window.scrollTo({top:0, behavior:'instant'}); }, [page]);
  const [farmProfile, setFarmProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [modal, setModal] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [newProfile, setNewProfile] = useState(false);
  useDialogFocus(modal);
  const [memory, setMemory] = useState(null);
  const [callLog, setCallLog] = useState([]);
  const [damageSlot, setDamageSlot] = useState(null);
  const [notice, setNotice] = useState('');
  const [geo, setGeo] = useState({});
  const [switching, setSwitching] = useState(false);
  const selecting = useRef(false);
  const latestGeo = useRef(geo);
  latestGeo.current = geo;
  const [soilCards, setSoilCards] = useState({});
  const [scans, setScans] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [chat, setChat] = useState([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [speechBusy, setSpeechBusy] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(() => localStorage.getItem('sathi-autospeak') !== 'off');
  const audioRef = useRef(null);
  const stateRef = useRef(null);
  const chatBusyRef = useRef(false);
  const turnError = useRef('');
  const greeted = useRef(false);
  const autoSpeakRef = useRef(autoSpeak);
  autoSpeakRef.current = autoSpeak;
  stateRef.current = state;
  const t = (key) => translate(locale, key);

  const refresh = useCallback(async () => {
    try {
      const startRevision=geoRevision.current;
      const response = await api('/api/session');
      if (response.signedIn && stateRef.current?.version > response.version) return;
      if (stateRef.current?.signedIn && (stateRef.current.active !== response.active ||
          stateRef.current.version !== response.version || stateRef.current.day !== response.day)) {
        greeted.current = false;
      }
      if (response.bootstrap) {
        const {farm, geometry, tasks} = response.bootstrap;
        setFarmProfile(farm);
        if (startRevision===geoRevision.current) setGeo(geometry || {});
        setTasks(tasks || []);
        delete response.bootstrap;
      }
      if (response.language) setLocale(response.language);
      setLoadError('');
      setState(response.signedIn ? response : { signedIn: false });
    } catch (error) {
      if (stateRef.current?.signedIn) setNotice(translate(document.documentElement.lang, 'connectionError'));
      else setLoadError(error.message || 'connection');
    }
    finally { setLoading(false); }
  }, []);

  const geoRevision = useRef(0);
  const commitBoundary = useCallback((slot, saved) => {
    ++geoRevision.current;
    if (stateRef.current?.active === slot) {
      setChat([{role:'agent', text:stateRef.current.reply}]);
    }
    setGeo(old => {
      const updated = {...old};
      if (saved) updated[slot] = saved;
      else delete updated[slot];
      return updated;
    });
  }, []);
  const refreshGeo = useCallback(async () => {
    const revision = ++geoRevision.current;
    try { const next = await api('/api/geo'); if (revision === geoRevision.current) setGeo(next.fields || {}); } catch { setNotice(translate(document.documentElement.lang, 'sendError')); }
  }, []);
  const refreshSoil = useCallback(async () => {
    try { setSoilCards((await api('/api/soil')).cards || {}); } catch { setNotice(translate(document.documentElement.lang, 'sendError')); }
  }, []);
  const refreshScans = useCallback(async () => {
    try { setScans((await api('/api/scans')).scans || []); } catch { setNotice(translate(document.documentElement.lang, 'sendError')); }
  }, []);
  const refreshTasks = useCallback(async () => {
    try { setTasks((await api('/api/tasks')).tasks || []); } catch { setNotice(translate(document.documentElement.lang, 'sendError')); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!loadError) return;
    let alive = true, timer;
    const recover = async () => {
      if (!document.hidden) await refresh();
      if (alive) timer = setTimeout(recover, 12000);
    };
    timer = setTimeout(recover, 7000);
    window.addEventListener('online', refresh);
    return () => { alive = false; clearTimeout(timer); window.removeEventListener('online', refresh); };
  }, [loadError, refresh]);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => {
    if (!state?.signedIn) return;
    if (['fields','map','soil','growing','weather','reports'].includes(page)) refreshSoil();
    if (['map','scans','reports'].includes(page)) refreshScans();
    // Session bootstrap already contains open tasks.
    if (['map','tasks','reports'].includes(page)) refreshTasks();
  }, [page, state?.signedIn, refreshSoil, refreshScans, refreshTasks]);
  useEffect(() => {
    if (state?.signedIn && state.reply && !greeted.current) {
      greeted.current = true;
      setChat([{ role: 'agent', text: state.reply }]);
      if (autoSpeakRef.current && ['due', 'warning', 'hit'].includes(state.step)) speak(state.reply, state.language || locale);
    }
  }, [state?.signedIn, state?.reply, state?.language, state?.version]);
  useEffect(() => {
    if (!state?.signedIn || farmProfile) return undefined;
    let active = true;
    api('/api/farm').then((profile) => {
      if (!active) return;
      setFarmProfile(profile);
      setLocale(profile.language || 'bn');
    }).catch(() => { if (active) setNotice(t('sendError')); });
    return () => { active = false; };
  }, [state?.signedIn]);
  useEffect(() => {
    if (!state?.signedIn || modal !== 'log') return undefined;
    let active = true;
    let timer;
    const controller = new AbortController();
    setCallLog([]);
    let cursor = 0;
    const poll = async () => {
      try {
        if (document.hidden) return;
        const { calls } = await api('/api/memory-log?after=' + cursor, { signal: controller.signal, cache: 'no-store' });
        if (active && calls.length) {
          cursor = calls[calls.length-1].id;
          setCallLog(rows => [...rows, ...calls].slice(-60));
        }
      } catch {
        if (active && !controller.signal.aborted) setNotice(t('connectionError'));
      } finally {
        if (active) timer = window.setTimeout(poll, 2000);
      }
    };
    void poll();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [state?.signedIn, modal]);

  const playSerial = useRef(0);
  const stopSpeaking = useCallback(() => {
    playSerial.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      URL.revokeObjectURL(audioRef.current.src);
      audioRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setSpeechBusy(false);
  }, []);
  useEffect(() => stopSpeaking, [page, stopSpeaking]);

  const speak = useCallback(async (text, language = locale) => {
    if (!text) return;
    stopSpeaking();
    const ticket = playSerial.current;
    setSpeechBusy(true);
    try {
      const audio = await api('/api/speak', { method: 'POST', body: JSON.stringify({ text: text.slice(0,1600), language }) });
      if (ticket !== playSerial.current) return;
      const url = URL.createObjectURL(audio);
      const player = new Audio(url);
      audioRef.current = player;
      player.onended = () => { URL.revokeObjectURL(url); audioRef.current = null; };
      await player.play();
    } catch {
      if (ticket !== playSerial.current) return;
      if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = language === 'bn' ? 'bn-IN' : 'en-IN';
        utterance.onerror = () => {
          if (ticket === playSerial.current) setNotice(language === 'en' ? 'Tap Play to hear this reply.' : 'শুনতে প্লে চাপুন।');
        };
        window.speechSynthesis.speak(utterance);
      } else setNotice(translate(language, 'sendError'));
    } finally { if (ticket === playSerial.current) setSpeechBusy(false); }
  }, [locale, stopSpeaking]);

  useEffect(() => {
    if (!state?.signedIn) return;
    const check = async () => {
      if (document.hidden || chatBusyRef.current || selecting.current || profileOpen) return;
      try {
        const now = await api('/api/changes');
        const last = stateRef.current;
        if (now.version !== last.version || now.day !== last.day || now.language !== last.language) {
          greeted.current = false;
          await refresh();
        } else if (now.boundaries && (Object.keys(now.boundaries).length !== Object.keys(latestGeo.current).length ||
            Object.entries(now.boundaries).some(([slot, rev]) => latestGeo.current[slot]?.updatedAt !== rev))) {
          await refreshGeo();
        }
      } catch (error) {
        if (error.message === 'signed_out') window.location.reload();
        else setNotice(translate(locale,'connectionError'));
      }
    };
    const interval = window.setInterval(check, 120000);
    window.addEventListener('focus', check);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', check); };
  }, [state?.signedIn, profileOpen, refresh, refreshGeo, locale]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5500);
    return () => clearTimeout(timer);
  }, [notice]);

  async function changeLocale(next) {
    if (next === locale) return;
    stopSpeaking();
    try {
      if (state?.signedIn) {
        setFarmProfile(await api('/api/farm', { method: 'PATCH', body: JSON.stringify({language: next}) }));
        greeted.current = false;
        await refresh();
      }
      setLocale(next);
      localStorage.setItem('sathi-language', next);
    } catch { setNotice(t('sendError')); }
  }
  async function saveFarmDetails(profile) {
    const saved = await api('/api/farm', { method: 'PUT', body: JSON.stringify(profile) });
    setFarmProfile(saved);
  }
  const runTurn = useCallback(async (op, extra = {}, options = {}) => {
    setNotice('');
    turnError.current = '';
    try {
      const next = await api('/api/turn', { method: 'POST', body: JSON.stringify({
        op, version: stateRef.current?.version, language: locale, ...extra,
      }) });
      if (stateRef.current?.active !== next.active || op === 'profile') setChat([]);
      stateRef.current = { signedIn: true, ...next };
      setState(stateRef.current);
      if (options.speakReply !== false && autoSpeakRef.current) speak(next.reply, locale);
      return next;
    } catch (error) {
      const messages = locale === 'bn' ? {
        pending: 'আগের কাজের ফল আগে বলুন', confirm: 'কাজটি করে থাকলে নিজের কথায় বলুন',
        stale: 'নতুন তথ্য এসেছে—আবার চেষ্টা করুন', words: 'কথাটা আবার বলুন',
        warning: 'আগে ঝড় কেটে গেছে কি না বলুন',
      } : {
        pending: 'Tell me what happened after the last step first.',
        confirm: 'Tell me when you have completed the step.',
        stale: 'New information arrived. Please try again.',
        words: 'Please say that again.', warning: 'Confirm the storm has passed first.',
      };
      turnError.current = messages[error.message] || t('sendError');
      setNotice(turnError.current);
      if (error.message === 'stale') {
        greeted.current = false;
        await refresh();
      }
      return false;
    }
  }, [refresh, speak, locale]);

  // Commit one server-confirmed selection before any tool can use the new plot.
  const selectPlot = useCallback(async slot => {
    if (selecting.current) return false;
    if (chatBusyRef.current) {
      setNotice(locale==='bn'?'উত্তর আসা পর্যন্ত অপেক্ষা করুন।':'Wait for the current answer before switching plots.');
      return false;
    }
    if (stateRef.current.active === slot) return true;
    selecting.current = true;
    setSwitching(true);
    stopSpeaking();
    try {
      const next = await runTurn('select', {slot}, {speakReply:false});
      if (!next) return false;
      setChat([{role:'agent', text:next.reply}]);
      return next.active === slot;
    } finally {
      selecting.current = false;
      setSwitching(false);
    }
  }, [runTurn, stopSpeaking, locale]);

  const askPlot = useCallback(async (question, signal) => {
    const {active, version} = stateRef.current;
    const revision = latestGeo.current[active]?.updatedAt ?? null;
    try {
      const reply = await api('/api/agent', {method:'POST', signal, body:JSON.stringify({
        question, language:locale, selection:{slot:active, version, revision},
      })});
      if (stateRef.current.active !== active || stateRef.current.version !== version ||
          (latestGeo.current[active]?.updatedAt ?? null) !== revision)
        throw Error('stale');
      return reply;
    } catch (error) {
      if (error.message === 'stale') await refresh();
      throw error;
    }
  }, [locale, refresh]);

  const appendChat = useCallback((message) => setChat((old) => [...old, message]), []);

  const sendAction = useCallback(async (op, extra = {}) => {
    if (chatBusyRef.current) return false;
    chatBusyRef.current = true;
    setChatBusy(true);
    try {
      const next = await runTurn(op, extra);
      appendChat(next
        ? { role: 'agent', text: next.reply }
        : { role: 'agent', text: turnError.current || t('sendError'), failed: true });
      return Boolean(next);
    } finally {
      chatBusyRef.current = false;
      setChatBusy(false);
    }
  }, [runTurn, appendChat, t]);

  const sendChat = useCallback(async (raw) => {
    const text = String(raw || '');
    if (!text.trim() || chatBusyRef.current || selecting.current) return false;
    appendChat({ role: 'farmer', text });
    const current = stateRef.current;
    const lookup = /^(?:area|fuel|weather|soil|market|markets|diesel|demand|জমির মাপ|জ্বালানি|বাজার|আবহাওয়া|মাটি)[?।!\s]*$/iu.test(text);
    if (!lookup && !isQuestion(text) && !isSmallTalk(text)) {
      if (current.step === 'hit') {
        const slot = current.remainingDamageSlots.includes(damageSlot) ? damageSlot : current.remainingDamageSlots[0];
        return sendAction('damage', { words: text, slot });
      }
      if (!current.fields.length) {
        setNewProfile(true);
        setProfileOpen(true);
        return false;
      }
      if (current.step === 'spots') return sendAction('done', {words: text, confirmed:true});
      return sendAction(current.step === 'due' ? 'outcome' : 'report', { words: text });
    }
    chatBusyRef.current = true;
    setChatBusy(true);
    setNotice('');
    try {
      const answer = await askPlot(text);
      appendChat({
        role: 'agent', text: answer.reply, action: answer.action, when: answer.when,
        evidence: answer.evidence, offline: answer.offline,
      });
      if (autoSpeakRef.current) speak([answer.reply, answer.action, answer.when].filter(Boolean).join(' '), locale);
      if (answer.source !== 'plot') void refreshTasks();
      return true;
    } catch (error) {
      appendChat({ role: 'agent', failed: true, text: advisoryError(error.message, locale, t('sendError')) });
      return false;
    } finally {
      chatBusyRef.current = false;
      setChatBusy(false);
    }
  }, [appendChat, sendAction, speak, locale, t, damageSlot, refreshTasks, askPlot]);

  const capture = useVoice(sendChat, 'report', locale,
    JSON.stringify([page, modal, profileOpen, sidebar, state?.active, state?.version, damageSlot]));
  const voice = { ...capture, start: () => { stopSpeaking(); capture.start(); } };
  useEffect(() => {
    const close = e => {
      if (e.key === 'Escape') { setModal(''); setSidebar(false); stopSpeaking(); }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [stopSpeaking]);

  async function saveProfile(form, slot) {
    const chosen = slot ?? state.fields.length;
    const saved = await runTurn('profile', { field: form, slot: chosen });
    if (!saved) throw new Error('profile');
    appendChat({ role: 'agent', text: saved.reply });
  }
  async function loadMemory() {
    setMemory(null);
    setModal('memory');
    try { setMemory(await api('/api/memories')); }
    catch { setMemory({ error: locale === 'bn' ? ' Geniffy থেকে স্মৃতি আনা যায়নি।' : 'Could not load memories.' }); }
  }

  if (loading) return <div className="loading-screen"><span className="loading-mark"><Sprout size={28} /></span><span>{t('loading')}</span></div>;
  if (loadError) return <main className="welcome">
    <header><Brand locale={locale}/><LanguageSwitch locale={locale} onChange={changeLocale}/></header>
    <section className="reconnect">
      <h1>{locale === 'en' ? 'Reconnecting…' : 'আবার সংযোগ করছি…'}</h1>
      <p role="alert">{loadError === 'origin_offline'
        ? (locale === 'en' ? 'The server is offline. This page will retry automatically.' : 'সার্ভার এখন বন্ধ। একটু পরেই আবার চেষ্টা করব।')
        : (locale === 'en' ? 'We could not load your farm. We will try again automatically.' : 'জমির খাতা খুলতে পারিনি। একটু পরেই আবার চেষ্টা করব।')}</p>
      <button className="primary-button" onClick={refresh}>{t('retry')}</button>
    </section>
  </main>;
  if (!state?.signedIn) return <Onboarding onComplete={refresh} locale={locale} onLocaleChange={changeLocale} />;

  const toggleAutoSpeak = () => {
    if (autoSpeak) stopSpeaking();
    setAutoSpeak((old) => {
      const next = !old;
      localStorage.setItem('sathi-autospeak', next ? 'on' : 'off');
      return next;
    });
  };

  const activeField = state.fields.find(f => f.slot === state.active);
  const boundary = geo[state.active];
  const plotKey = JSON.stringify([state.active, boundary?.updatedAt, activeField?.name, activeField?.crop, activeField?.season]);
  const plotTasks = tasks.filter(task => task.slot == null || task.slot === state.active);
  const value = {
    activeField, boundary, selectPlot, askPlot, switching, plotTasks,
    damageSlot, setDamageSlot, state, locale, t, setNotice, speak, speakBusy: speechBusy, runTurn, voice,
    chat, chatBusy, sendChat, sendAction, autoSpeak, toggleAutoSpeak,
    farmProfile, geo, refreshGeo, commitBoundary, soilCards, refreshSoil, scans, refreshScans,
    tasks, refreshTasks, callLog, setPage, setProfileOpen, setNewProfile,
    openSettings: () => setModal('farm-details'), openLog: () => setModal('log'),
  };

  let content;
  if (page === 'farm') content = <FarmPage key={state.active} />;
  else if (page === 'fields') content = <FieldsPage onAdd={() => { setNewProfile(true); setProfileOpen(true); }} />;
  else if (page === 'map') content = <MapPage />;
  else if (page === 'plan') content = <PlotPage />;
  else if (page === 'soil') content = <SoilPage key={plotKey} />;
  else if (page === 'growing') content = <GrowingPage />;
  else if (page === 'fuel') content = <FuelPage />;
  else if (page === 'markets') content = <MarketsPage />;
  else if (page === 'scans') content = <ScansPage key={plotKey} />;
  else if (page === 'advisory') content = <AdvisorPage key={plotKey} />;
  else if (page === 'weather') content = <WeatherPage />;
  else if (page === 'stores') content = <InventoryPage />;
  else if (page === 'reports') content = <ReportsPage />;
  else if (page === 'tasks') content = <TasksPage />;
  else content = <InfoPage kind={page} />;

  return <FarmContext.Provider value={value}>
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <IconButton icon={Menu} label={t('menu')} onClick={() => setSidebar((old) => !old)} />
          <Brand locale={locale} />
        </div>
        <nav className="top-actions" aria-label={locale==='bn'?'পছন্দ':'Preferences'}>
          <LanguageSwitch locale={locale} onChange={changeLocale} />
          <IconButton icon={AudioLines} label={t('memoryActivity')} onClick={() => setModal('log')} />
          {location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? <IconButton icon={Send} label={t('connectTelegram')} onClick={() => setModal('telegram')} /> : null}
          <IconButton icon={Settings} label={locale==='bn'?'সেটিংস':'Settings'} onClick={() => setModal('farm-details')} />
        </nav>
      </header>
      <div className="body-layout">
        {sidebar && <button className="sidebar-scrim" type="button" aria-label={t('close')} onClick={() => setSidebar(false)} />}
        <aside className={`sidebar ${sidebar ? 'open' : ''}`}>
          <LanguageSwitch locale={locale} onChange={changeLocale} />
          {NAV.map((group) => <div className="nav-group" key={group.label}>
            <p className="nav-label">{locale === 'bn' ? ({ Main: 'প্রধান', Agronomy: 'কৃষি', Management: 'ব্যবস্থাপনা' }[group.label]) : group.label}</p>
            {group.items.map(([key, Icon]) => <button type="button" key={key} aria-current={page === key ? 'page' : undefined} className={page === key ? 'active' : ''}
              onClick={() => { setPage(key); setSidebar(false); }}>
              <Icon size={18} aria-hidden="true" /><span>{t(key)}</span>
            </button>)}
          </div>)}
        </aside>
        <div className="content-area" aria-busy={switching} inert={switching} data-plot={activeField?.slot}>
          <ToolBoundary key={page} locale={locale}>
            <React.Suspense fallback={<p role="status">{t('loading')}</p>}>{content}</React.Suspense>
          </ToolBoundary>
        </div>
      </div>
    </main>

    {profileOpen && <ProfileForm field={state.field} isNew={newProfile} onSave={saveProfile} speak={speak}
      locale={locale} onClose={() => { setProfileOpen(false); setNewProfile(false); }} />}
    {modal === 'farm-details' && <FarmDetailsPanel key={farmProfile ? "ready":"loading"} profile={farmProfile} changeLocale={changeLocale} openPrivacy={loadMemory} autoSpeak={autoSpeak} toggleAutoSpeak={toggleAutoSpeak} locale={locale} onSave={saveFarmDetails} onClose={() => setModal('')} />}
    {modal === 'memory' && <MemoryPanel data={memory} onClose={() => setModal('')} locale={locale} speak={speak} />}
    {modal === 'log' && <LogPanel calls={callLog} onClose={() => setModal('')} locale={locale} />}
    {modal === 'telegram' && <TelegramPanel onClose={() => setModal('')} speak={speak} locale={locale} />}
    {switching && <p className="workspace-notice" role="status">{locale==='bn'?'জমি বদল হচ্ছে…':'Switching plots…'}</p>}
    {notice && <p className="workspace-notice" role="status">{notice}</p>}
  </FarmContext.Provider>;
}

document.documentElement.dataset.theme = localStorage.getItem('sathi-theme') === 'dark' ? 'dark' : 'light';
createRoot(document.getElementById('root')).render(<App />);
