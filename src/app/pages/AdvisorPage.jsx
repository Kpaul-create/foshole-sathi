import React, { useRef, useState } from 'react';
import { BookOpen, CheckCircle2, Mic, Plus, Send, ShieldCheck, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api, useVoice } from '../lib.js';
import { t } from '../i18n.js';
import { MicControl, PageHeader } from '../ui.jsx';

export default function AdvisorPage() {
  const { locale, setNotice, speak, refreshTasks, state, autoSpeak, selectPlot, askPlot, geo } = useFarm();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const asking = useRef(false);
  const pending = useRef(null);
  React.useEffect(() => () => pending.current?.abort(), []);
  const latest = messages[messages.length - 1];
  const playback = (message) => [message.reply, message.action, message.when].filter(Boolean).join(' ');

  async function ask(text) {
    if (!text?.trim() || asking.current) return;
    asking.current = true;
    setNotice('');
    setBusy(true);
    setQuestion('');
    setMessages((old) => [...old, { role: 'farmer', text }]);
    const controller = new AbortController();
    pending.current = controller;
    try {
      const answer = await askPlot(text, controller.signal);
      if (controller.signal.aborted) return;
      setMessages((old) => [...old, { role: 'agent', ...answer, locale, slot: answer.slot ?? state.active }]);
      window.setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      if (autoSpeak) speak(playback(answer), locale);
      await refreshTasks();
    } catch (caught) {
      if (controller.signal.aborted) return;
      const message = caught.message === 'gemini_unavailable'
        ? (locale === 'bn' ? 'পরামর্শ সংযোগ হচ্ছে না—আবার চেষ্টা করুন।' : 'The advisory service is unavailable. Try again.')
        : t(locale, 'sendError');
      setNotice(message);
      setQuestion((old) => old || text);
    } finally {
      asking.current = false;
      setBusy(false);
    }
  }

  const voice = useVoice((text) => ask(text), 'report', locale);

  async function saveTask(message, index) {
    if (message.saved || message.saving) return;
    const update = (flags) => setMessages((old) => old.map((item, i) => i === index ? { ...item, ...flags } : item));
    const line = (text, limit) => (text || '').replace(/\s+/g, ' ').trim().slice(0, limit);
    update({ saving: true });
    try {
      await api('/api/tasks', { method: 'POST', body: JSON.stringify({
        slot: message.slot, title: line(message.action || message.reply, 200),
        detail: line(message.reply, 500), due: line(message.when, 40),
      }) });
      update({ saved: true, saving: false });
      await refreshTasks();
      setNotice(t(locale, 'taskSaved'));
    } catch {
      update({ saving: false });
      setNotice(t(locale, 'sendError'));
    }
  }

  return <section className="workspace-page advisor-page">
    <PageHeader icon={BookOpen} title={t(locale, 'advisorTitle')} subtitle={t(locale, 'advisorSub')}
      actions={latest?.evidence?.length > 0 && <span className="grounded-badge"><ShieldCheck size={16} />
        {t(locale, latest.offline ? 'offline' : 'grounded')}</span>} />
    {state.fields.length > 0 && <div className="plot-context">
      <label>{t(locale,'selectPlot')}
        <select className="header-select" value={state.active} disabled={busy || voice.recording || voice.busy}
          onChange={e => selectPlot(Number(e.target.value))}>
          {state.fields.map(f => <option value={f.slot} key={f.slot}>{f.name} · {f.crop}</option>)}
        </select>
      </label>
      {geo[state.active] && <small>{geo[state.active].areaHa} ha</small>}
    </div>}
    <div className="chat-panel">
      <div className="chat-stream">
        {!messages.length && <div className="chat-welcome">
          <span className="chat-welcome-icon"><BookOpen size={26} /></span>
          <h2>{t(locale, 'advisorTitle')}</h2>
          <p>{t(locale, 'advisorSub')}</p>
          <div className="chat-suggestions">
            {(locale === 'bn'
              ? ['আমার জমির মাটি কেমন?', 'কত জ্বালানি লাগবে?', 'কাছের বাজার কোথায়?', 'সবজি চাষ কীভাবে করব?', 'মাটি, আবহাওয়া আর বাজারের চাহিদা দেখে পরের ফসল কী চাষ করব?']
              : ['What is my soil like?', 'How much fuel will I need?', 'Which markets are nearby?', 'How can I grow vegetables?', 'What should I grow next given my soil, weather and buyer demand?'])
              .map((suggestion) => <button type="button" key={suggestion} onClick={() => ask(suggestion)}>{suggestion}</button>)}
          </div>
        </div>}
        {messages.map((message, index) => message.role === 'farmer'
          ? <div className="chat-bubble farmer" key={index}>{message.text}</div>
          : <article className="chat-bubble agent" key={index}>
              <p className="chat-answer">{message.reply}</p>
              {message.action && <div className="agent-action"><CheckCircle2 size={18} />
                <span><strong>{t(locale, 'suggestedTask')}</strong>{message.action}</span></div>}
              {message.when && <div className="agent-action"><Volume2 size={18} />
                <span><strong>{t(locale, 'when')}</strong>{message.when}</span></div>}
              {!!message.evidence?.length && <details className="chat-evidence">
                <summary><BookOpen size={15} />{t(locale, 'evidence')} · {message.evidence.length}</summary>
                {message.evidence.map((entry, i) => <p key={i}><strong>{entry.q}</strong><br />{entry.a}
                  {entry.url && <a href={entry.url} target="_blank" rel="noreferrer"> · NHB ↗</a>}</p>)}
              </details>}
              <div className="chat-actions">
                <button className="listen-button" type="button" onClick={() => speak(playback(message), message.locale)}><Volume2 size={16} />{t(locale, 'hear')}</button>
                {message.action && <button className="secondary-button" type="button" disabled={message.saved || message.saving}
                  onClick={() => saveTask(message, index)}><Plus size={16} />{message.saved ? t(locale, 'taskSaved') : t(locale, 'saveTask')}</button>}
              </div>
            </article>)}
        <div ref={end} />
      </div>
      <form className="chat-compose" onSubmit={(event) => { event.preventDefault(); ask(question); }}>
        <textarea maxLength={1200} aria-label={t(locale, 'advisorTitle')} value={question}
          placeholder={t(locale, 'askPlaceholder')}
          onChange={(event) => setQuestion(event.target.value)} />
        <div className="chat-compose-actions">
          <MicControl voice={voice} onPress={voice.recording ? voice.stop : voice.start}
            label={t(locale, 'speakQuestion')} locale={locale} />
          <button className="primary-button" type="submit" disabled={!question.trim() || busy || voice.recording || voice.busy}>
            <Send size={18} />{busy ? t(locale, 'thinking') : t(locale, 'askButton')}
          </button>
        </div>
      </form>
    </div>
  </section>;
}
