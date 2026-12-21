import React, { useEffect, useState } from 'react';
import { BookOpen, Boxes, CheckCircle2, ClipboardList, CloudLightning, Pencil, Radio, Sprout, Trash2, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api, useVoice } from '../lib.js';
import { t } from '../i18n.js';
import { Empty, IconButton, PageHeader } from '../ui.jsx';

function PlotFilter() {
  const { state, activeField, boundary, selectPlot, t } = useFarm();
  if (!activeField) return null;
  return <div className="plot-filter">
    <select className="header-select" aria-label={t('selectPlot')} value={state.active}
      onChange={e => selectPlot(Number(e.target.value))}>
      {state.fields.map(f => <option key={f.slot} value={f.slot}>{f.name} · {f.crop}</option>)}
    </select>
    {boundary && <span>{boundary.areaHa} ha</span>}
  </div>;
}

export function InventoryPage() {
  const { locale, setNotice } = useFarm();
  const empty = { item: '', quantity: '', category: 'other', storage: '', statement: '' };
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const voice = useVoice((text) => setForm((old) => ({
    ...old, statement: text, item: old.item || (text.length <= 100 ? text : ''),
  })), 'report', locale);
  const locked = busy || voice.recording || voice.busy;

  const refresh = React.useCallback(async () => {
    try { setItems((await api('/api/inventory')).items); }
    catch { setNotice(t(locale, 'sendError')); }
  }, [locale, setNotice]);
  useEffect(() => { refresh(); }, [refresh]);

  async function submit(event) {
    event.preventDefault();
    if (locked) return;
    setBusy(true); setError('');
    try {
      const saved = await api(editing ? `/api/inventory/${editing}` : '/api/inventory', {
        method: editing ? 'PUT' : 'POST', body: JSON.stringify(form),
      });
      setItems((old) => [saved, ...old.filter((item) => item.id !== saved.id)]);
      setForm(empty); setEditing('');
    } catch { setError(t(locale, 'sendError')); }
    finally { setBusy(false); }
  }
  async function remove(id) {
    if (locked) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/inventory/${id}`, { method: 'DELETE' });
      setItems((old) => old.filter((item) => item.id !== id));
      if (editing === id) { setEditing(''); setForm(empty); }
      setConfirm('');
    } catch { setError(t(locale, 'sendError')); }
    finally { setBusy(false); }
  }
  const label = (category) => t(locale, `category${category[0].toUpperCase()}${category.slice(1)}`);

  return <section className="workspace-page">
    <PageHeader icon={Boxes} title={t(locale, 'inventory')}
      subtitle={locale === 'bn' ? 'সব জমির জন্য মজুত। আপনার নিজের নামে লিখুন।' : 'Shared supplies for all plots. Keep the names you use.'} />
    <PlotFilter />
    <div className="workspace-grid">
      <form className="workspace-form" onSubmit={submit}>
        <h2>{t(locale, editing ? 'edit' : 'addItem')}</h2>
        <label>{t(locale, 'item')}<input required maxLength={100} value={form.item}
          onChange={(event) => setForm({ ...form, item: event.target.value })} /></label>
        <div className="inline-fields">
          <label>{t(locale, 'quantity')}<input maxLength={100} value={form.quantity}
            onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
          <label>{t(locale, 'category')}<select value={form.category}
            onChange={(event) => setForm({ ...form, category: event.target.value })}>
            {['seed', 'fertilizer', 'tool', 'produce', 'other'].map((value) => <option value={value} key={value}>{label(value)}</option>)}
          </select></label>
        </div>
        <label>{t(locale, 'storage')}<input maxLength={160} value={form.storage}
          onChange={(event) => setForm({ ...form, storage: event.target.value })} /></label>
        <label>{t(locale, 'statement')}<textarea required maxLength={300} value={form.statement}
          onChange={(event) => setForm({ ...form, statement: event.target.value })} /></label>
        <button className="listen-button" type="button" disabled={voice.busy || busy}
          onClick={voice.recording ? voice.stop : voice.start}><Radio size={17} />
          {voice.recording ? (locale === 'bn' ? 'রেকর্ডিং থামান' : 'Stop recording') : t(locale, 'saySomething')}</button>
        {(error || voice.error) && <p className="form-error" role="alert">{error || voice.error}</p>}
        <div className="workspace-actions">
          {editing && <button className="secondary-button" disabled={locked} type="button" onClick={() => { setEditing(''); setForm(empty); }}>{t(locale, 'cancel')}</button>}
          <button className="primary-button" type="submit" disabled={locked}><CheckCircle2 size={17} />{t(locale, 'saveItem')}</button>
        </div>
      </form>
      <div className="inventory-list">
        {!items.length && <Empty icon={Boxes}>{t(locale, 'emptyInventory')}</Empty>}
        {items.map((item) => <article className="inventory-item" key={item.id}>
          <div className="inventory-item-icon"><Sprout size={19} /></div>
          <div className="inventory-item-content"><h2>{item.item}</h2>
            <p>{item.quantity && <span>{item.quantity} · </span>}{label(item.category)}</p>
            {item.storage && <small>{item.storage}</small>}
            <blockquote>{item.statement}</blockquote>
          </div>
          <div className="item-actions">
            <IconButton icon={Pencil} label={t(locale, 'edit')} onClick={() => {
              if (locked) return;
              setConfirm(''); setError('');
              setEditing(item.id);
              setForm({ item: item.item, quantity: item.quantity, category: item.category,
                storage: item.storage, statement: item.statement });
            }} />
            <IconButton icon={Trash2} label={t(locale, 'remove')} onClick={() => !locked && setConfirm(item.id)} />
          </div>
          {confirm === item.id && <div className="inline-confirm" role="alert">
            <span>{locale === 'bn' ? 'এই তথ্য মুছবেন?' : 'Delete this item?'}</span>
            <button type="button" disabled={locked} onClick={() => remove(item.id)}>{t(locale, 'remove')}</button>
            <button type="button" onClick={() => setConfirm('')}>{t(locale, 'cancel')}</button>
          </div>}
        </article>)}
      </div>
    </div>
  </section>;
}

export function ReportsPage() {
  const { state, locale, setPage, openLog, speak } = useFarm();
  const events = (state.events || []).filter(e => e.slot === state.active).reverse().slice(0, 10);
  return <section className="workspace-page">
    <PageHeader icon={BookOpen} title={t(locale, 'reports')} subtitle={t(locale, 'reportHelp')} />
    <PlotFilter />
    <div className="report-actions">
      <button className="report-action" type="button" onClick={()=>setPage('plan')}><BookOpen size={20} /><span>{t(locale, 'plan')}</span></button>
      <button className="report-action" type="button" onClick={openLog}><ClipboardList size={20} /><span>{t(locale, 'memoryActivity')}</span></button>
    </div>
    <div className="report-list">
      {events.length ? events.map((event, index) => <article className="report-row" key={`${event.date}-${event.kind}-${index}`}>
        <span className="event-icon"><Sprout size={17} /></span>
        <div><strong>{event.plot}</strong><p>{event.words}</p><small>{event.date}</small></div>
        <IconButton icon={Volume2} label={t(locale, 'hear')} onClick={() => speak(event.words, locale)} />
      </article>) : <Empty icon={BookOpen}>{t(locale, 'noReports')}</Empty>}
    </div>
  </section>;
}

export function TasksPage() {
  const { locale, plotTasks: tasks, refreshTasks, setNotice, state, speak } = useFarm();
  const [finishing, setFinishing] = useState('');
  async function finish(id) {
    if (finishing) return;
    setFinishing(id);
    try {
      await api(`/api/tasks/${id}/done`, { method: 'POST' });
      await refreshTasks();
    } catch { setNotice(t(locale, 'sendError')); }
    finally { setFinishing(''); }
  }
  return <section className="workspace-page">
    <PageHeader icon={ClipboardList} title={t(locale, 'tasks')} subtitle={t(locale, 'activitySub')} />
    <PlotFilter />
    {!tasks.length ? <Empty icon={ClipboardList}>{t(locale, 'noTasks')}</Empty> : <div className="task-list">
      {tasks.map((task) => <article className="task-row" key={task.id}>
        <span className="task-dot" />
        <div><strong>{task.title}</strong><p>{task.detail}</p><small>
          {[state.fields?.find((field) => field.slot === task.slot)?.name, task.due || task.createdAt?.slice(0, 10)].filter(Boolean).join(' · ')}
        </small></div>
        <IconButton icon={Volume2} label={t(locale, 'hear')} onClick={() => speak([task.title, task.due].filter(Boolean).join('. '), locale)} />
        <button className="secondary-button" type="button" disabled={!!finishing} onClick={() => finish(task.id)}><CheckCircle2 size={17} />{t(locale, 'taskDone')}</button>
      </article>)}
    </div>}
  </section>;
}

export function InfoPage({ kind }) {
  const { locale, setPage } = useFarm();
  const config = {
    weather: { icon: CloudLightning, title: 'weatherTitle', subtitle: 'weatherSub', action: 'advisory' },
    sensors: { icon: Radio, title: 'sensorsTitle', subtitle: 'sensorsSub', action: 'soil' },
    planning: { icon: Sprout, title: 'planningTitle', subtitle: 'planningSub', action: 'advisory' },
    notes: { icon: BookOpen, title: 'activityTitle', subtitle: 'activitySub', action: 'reports' },
    activities: { icon: ClipboardList, title: 'activityTitle', subtitle: 'activitySub', action: 'reports' },
  }[kind] || { icon: BookOpen, title: 'activityTitle', subtitle: 'activitySub', action: 'reports' };
  const Icon = config.icon;
  return <section className="workspace-page">
    <PageHeader icon={Icon} title={t(locale, config.title)} subtitle={t(locale, config.subtitle)} />
    <div className="info-panel">
      <span className="info-icon"><Icon size={30} /></span>
      <p>{t(locale, config.subtitle)}</p>
      <button className="primary-button" type="button" onClick={() => setPage(config.action)}>
        {t(locale, config.action === 'soil' ? 'soil' : config.action === 'reports' ? 'reports' : 'advisory')}
      </button>
    </div>
  </section>;
}
