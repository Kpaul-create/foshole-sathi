import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines, BookOpen, Camera, CheckCircle2, ChevronRight, ClipboardList, Clock3,
  CloudLightning, Leaf, Map, Mic, Send, Sprout, Square, Volume2, VolumeX, Waves,
} from 'lucide-react';
import { useFarm } from '../context.js';
import { t as translate } from '../i18n.js';

export default function FarmPage() {
  const {
    state, locale, geo, plotTasks: tasks, chat, chatBusy, sendChat, sendAction,
    voice, speak, setPage, setProfileOpen, setNewProfile,
    autoSpeak, toggleAutoSpeak, damageSlot, setDamageSlot,
  } = useFarm();
  const t = (key) => translate(locale, key);
  const [draft, setDraft] = useState('');
  const thread = useRef(null);
  const bn = locale === 'bn';
  const { field, step, fields = [] } = state;
  const busy = chatBusy || voice.busy || voice.recording;
  const storm = step === 'warning' || step === 'hit';
  const canAdd = !storm && step !== 'due' && fields.length < 8;
  const addPlot = () => { setNewProfile(true); setProfileOpen(true); };
  const pending = step === 'hit'
    ? fields.filter((item) => state.remainingDamageSlots?.includes(item.slot)) : [];
  const selected = pending.find((item) => item.slot === damageSlot);
  const nextPlot = selected ?? pending[0];
  const damagePending = step === 'hit' && !selected;
  const nextDate = [state.when, ...(state.visits || []).map((visit) => visit.due)]
    .filter((date) => date > state.day).sort()[0];
  const days = (Date.parse(nextDate) - Date.parse(state.day)) / 86400000;
  const alert = bn ? 'ঝড়ের সতর্কতা' : 'Cyclone warning';
  const allClear = bn ? 'কর্তৃপক্ষ বিপদ কেটে যাওয়ার ঘোষণা করেছে' : 'Officials gave the all-clear';
  const undamaged = bn ? 'ক্ষতি দেখিনি' : 'I saw no damage';
  const prompt = {
    setup: t('setupTitle'),
    spots: bn ? 'কাজটি হয়ে গেলে বলুন' : 'Tell me when you’ve done it',
    due: bn ? 'পাতার দাগ এখন কেমন?' : 'How are the spots now?',
    hit: bn ? `${nextPlot?.name || ''} · কী ক্ষতি দেখেছেন?` : `${nextPlot?.name || ''} · What damage did you see?`,
    warning: bn ? 'জমির নামে চাপ দিয়ে সতর্কতা শুনুন' : 'Tap a plot to hear its warning',
  }[step] || (bn ? 'চাপ দিয়ে বলুন' : 'Tap to speak');
  const micLabel = voice.recording ? (bn ? 'থামাতে চাপ দিন' : 'Tap to stop')
    : voice.busy || chatBusy ? t('typing') : prompt;

  useEffect(() => {
    if (step === 'hit' && !selected && nextPlot) setDamageSlot(nextPlot.slot);
    if (step !== 'hit' && damageSlot != null) setDamageSlot(null);
  }, [step, selected, nextPlot, damageSlot, setDamageSlot]);

  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [chat, chatBusy]);

  const submit = async (event) => {
    event.preventDefault();
    if (!draft.trim() || busy || damagePending) return;
    if (await sendChat(draft) !== false) setDraft('');
  };

  return <section className="chat-home">
    <header className="chat-head">
      <div className="chat-head-main">
        <span className="chat-avatar"><Sprout size={22} /></span>
        <div>
          <h1>{t('agentName')}</h1>
          <p>{t('chatSub')}</p>
        </div>
      </div>
      <div className="chat-head-chips">
        <button className={`chip toggle ${autoSpeak ? 'on' : ''}`} type="button"
          aria-pressed={autoSpeak} onClick={toggleAutoSpeak}>
          {autoSpeak ? <Volume2 size={14} /> : <VolumeX size={14} />}{t('readReplies')}
        </button>
        <span className="chip"><Clock3 size={14} />{state.day}</span>
        {field && <button className="chip" type="button" disabled={busy} onClick={() => setPage('fields')}>
          <Leaf size={14} />{field.name} · {field.crop}<ChevronRight size={14} /></button>}
        {field && geo[field.slot] && <button className="chip dashboard-area" type="button" onClick={() => setPage('map')}>
          <Map size={14} />{geo[field.slot].areaHa} ha</button>}
      </div>
    </header>

    <div className="chat-layout">
      <div className="chat-main">
        <div className="farm-voice">
          <button className={`farm-mic${voice.recording ? ' listening' : voice.busy || chatBusy ? ' busy' : ''}`}
            type="button" aria-label={micLabel} aria-pressed={voice.recording}
            disabled={voice.busy || chatBusy || damagePending}
            onClick={voice.recording ? voice.stop : field ? voice.start : addPlot}>
            {voice.recording ? <Square size={36} fill="currentColor" />
              : voice.busy || chatBusy ? <AudioLines size={38} /> : <Mic size={38} />}
          </button>
          <strong className="farm-prompt" role="status">{micLabel}</strong>
          {voice.error && <p className="error-note" role="alert">{voice.error}</p>}
        </div>
        <div className="quick-actions">
          {!field && <button type="button" className="primary-button compact" onClick={addPlot}>
            <Sprout size={17} />{t('addPlot')}</button>}
          {step === 'spots' && <>
            {[bn ? 'করেছি' : 'Done', bn ? 'অনুমোদিত স্প্রে করেছি' : 'I used the approved spray'].map((words) =>
              <button className="action-chip" key={words} type="button" disabled={busy}
                onClick={() => sendAction('done', { confirmed: true, words })}>
                <CheckCircle2 size={17} />{words}</button>)}
            <button className="action-chip" type="button" disabled={busy} onClick={() => setPage('scans')}>
              <Camera size={17} />{t('scanTitle')}</button>
          </>}
          {step === 'due' && [['👍', bn ? 'কমেছে' : 'Better'], ['👎', bn ? 'বেড়েছে' : 'Worse']].map(([thumb, label]) =>
            <button className="action-chip" key={thumb} type="button" disabled={busy}
              onClick={() => sendAction('outcome', { words: thumb })}>{thumb} {label}</button>)}
          {step === 'warning' && <>
            {state.warningSteps?.map(({ slot, reply }) => <button className="action-chip" key={slot} type="button"
              disabled={busy} onClick={() => speak(reply, locale)}>
              <Volume2 size={17} />{fields.find((item) => item.slot === slot)?.name}</button>)}
            <button className="action-chip" type="button" disabled={busy}
              onClick={() => sendAction('clear', { confirmed: true, words: allClear })}>
              <CheckCircle2 size={17} />{allClear}</button>
          </>}
          {step === 'hit' && <>
            {pending.map((item) => <button className="action-chip" key={item.slot} type="button"
              disabled={busy} aria-pressed={item.slot === damageSlot}
              onClick={() => { setDamageSlot(item.slot); speak(item.name, locale); }}>
              <Leaf size={17} />{item.name}</button>)}
            {selected && <button className="action-chip" type="button" disabled={busy}
              onClick={() => sendAction('undamaged', { slot: selected.slot, words: undamaged })}>
              <CheckCircle2 size={17} />{undamaged} · {selected.name}</button>}
          </>}
          {!storm && step !== 'due' && days > 0 && <button className="action-chip" type="button" disabled={busy}
            onClick={() => sendAction('clock', { days })}><Clock3 size={17} />
            {bn ? `ডেমো · ${days.toLocaleString('bn-IN')} দিন এগোন` : `Demo · advance ${days} day${days === 1 ? '' : 's'}`}</button>}
          {field && !storm && <button className="action-chip" type="button" disabled={busy}
            onClick={() => sendAction('warning', { words: alert })}>
            <CloudLightning size={17} />{alert}</button>}
          {field && !storm && step !== 'due' && <button className="action-chip" type="button" disabled={busy}
            onClick={() => setPage('map')}><Map size={17} />{geo?.[field.slot] ? t('map') : t('startDraw')}</button>}
        </div>
        <div ref={thread} className="chat-thread" aria-live="polite">
          {chat.map((message, index) => message.role === 'farmer'
            ? <div className="msg farmer" key={index}><p>{message.text}</p></div>
            : <article className={`msg agent ${message.failed ? 'failed' : ''}`} key={index}>
              <span className="msg-avatar"><Sprout size={15} /></span>
              <div className="msg-body">
                <p>{message.text}</p>
                {message.action && <div className="msg-meta"><CheckCircle2 size={15} />{message.action}</div>}
                {message.when && <div className="msg-meta"><Clock3 size={15} />{message.when}</div>}
                {!!message.evidence?.length && <details className="msg-evidence">
                  <summary><BookOpen size={14} />{t('evidence')} · {message.evidence.length}</summary>
                  {message.evidence.map((entry, i) => <p key={i}><strong>{entry.q}</strong><br />{entry.a}</p>)}
                </details>}
                {message.offline && <small className="msg-offline">{t('offline')}</small>}
                <div className="msg-tools">
                  <button type="button" disabled={busy}
                    onClick={() => speak([message.text, message.action, message.when].filter(Boolean).join(' '), locale)}>
                    <Volume2 size={12} />{t('playReply')}
                  </button>
                </div>
              </div>
            </article>)}
          {chatBusy && <div className="msg agent typing"><span className="dot" /><span className="dot" /><span className="dot" />{t('typing')}</div>}
        </div>

        <form className="chat-composer" onSubmit={submit}>
          <textarea rows={1} maxLength={260} value={draft} placeholder={step === 'hit' ? prompt : t('agentPlaceholder')}
            aria-label={step === 'hit' ? prompt : t('agentPlaceholder')} disabled={busy || damagePending}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit(event);
            }} />
          <button className="composer-send" type="submit" aria-label={t('textSend')}
            disabled={!draft.trim() || busy || damagePending}><Send size={19} /></button>
        </form>
      </div>

      <aside className="chat-rail">
        <section className="side-card">
          <button className="text-link" type="button" disabled={busy} onClick={() => setPage('fields')}>
            <Sprout size={16} />{t('fields')} · {fields.length}<ChevronRight size={16} /></button>
          {canAdd && <button className="text-link add-field" type="button" disabled={busy} onClick={addPlot}>
            <Sprout size={16} />{t('addPlot')}</button>}
          {field && <button className="text-link" type="button" disabled={busy} onClick={() => setPage('stores')}>
            <Leaf size={16} />{t('stores')}<ChevronRight size={16} /></button>}
        </section>
        <section className="side-card">
          <header className="card-title"><span><ClipboardList size={18} />{t('openTasks')}</span>
            <button className="icon-button tiny" type="button" aria-label={t('tasks')} onClick={() => setPage('tasks')}><ChevronRight size={16} /></button></header>
          {tasks?.length ? tasks.slice(0, 3).map((task) => <div className="mini-task" key={task.id}>
            <span className="task-dot" /><span>{task.title}</span>
          </div>) : <p className="empty-note">{t('noTasks')}</p>}
        </section>
        <section className="side-card">
          <header className="card-title"><span><Map size={18} />{t('plan')}</span>
            <button className="icon-button tiny" type="button" aria-label={t('plan')} onClick={()=>setPage('plan')}><ChevronRight size={16} /></button></header>
          {field ? <>
            <div className="memory-field-title"><span className="memory-icon"><Sprout size={18} /></span>
              <div><strong>{field.name}</strong><small>{field.crop} · {field.season}</small></div></div>
            {state.problem && <div className="memory-detail"><Waves size={16} /><span>{state.problem.words}</span></div>}
            {state.applied && <div className="memory-detail"><CheckCircle2 size={16} /><span>{state.applied.words}</span></div>}
          </> : <p className="empty-note">{locale === 'bn' ? 'প্রথমে জমি যোগ করুন' : 'Add your first plot'}</p>}
          <button className="text-link" type="button" onClick={()=>setPage(field ? (geo?.[field.slot] ? 'plan':'map') : 'fields')}>
            {t(!field?'addPlot':geo?.[field.slot]?'plan':'startDraw')}<ChevronRight size={16} /></button>
        </section>
      </aside>
    </div>
  </section>;
}
