import React, { useRef, useState } from 'react';
import { Camera, CheckCircle2, Images, ShieldAlert, Upload, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api } from '../lib.js';
import { t } from '../i18n.js';
import { ConfidenceBar, Empty, PageHeader } from '../ui.jsx';

export default function ScansPage() {
  const { state, locale, scans, refreshScans, setNotice, speak, autoSpeak } = useFarm();
  const fields = state.fields || [];
  const [slot, setSlot] = useState(state.active ?? fields[0]?.slot ?? 0);
  const photo = useRef(null);
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const history = scans.filter((scan) => scan.slot === slot);
  const matched = result?.advice?.cropMatch ?? result?.cropMatch;
  const healthy = Boolean(matched && result?.isHealthy);
  const safety = t(locale, 'scanDisclaimer');
  const playback = (scan) => [scan.advice?.advice || (!scan.cropMatch && t(locale, 'mismatch')), safety].filter(Boolean).join(' ');

  function clearPhoto() {
    if (photo.current) photo.current.value = '';
    setFile(null);
    setNote('');
  }

  async function upload(event) {
    event.preventDefault();
    if (!file || busy) return;
    if (file.size > 5_900_000 && location.hostname.endsWith('.pages.dev')) {
      setNotice(locale === 'en' ? 'Please choose a smaller photo, under 5.9 MB.' : '৫.৯ এমবির কম ছবি বাছুন।');
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('slot', String(slot));
      body.append('note', note);
      const payload=state.deviceScans ? await (await import('../leaf.js')).leaf(file,slot,note) : body;
      const saved = await api('/api/scans', { method: 'POST', body:payload });
      setResult(saved);
      clearPhoto();
      await refreshScans();
      if (autoSpeak) speak(playback(saved), locale);
    } catch (caught) {
      if (state.deviceScans && caught.message === 'model') {
        setNotice(locale==='en'?'Could not load the leaf model. Check your connection and retry.':'মডেলটি আসেনি। সংযোগ দেখে আবার চেষ্টা করুন।');
        return;
      }
      setNotice(caught.message === 'photo_type' || caught.message === 'photo_size'
        ? (locale === 'bn' ? 'ছবিটি JPG, PNG, WebP, AVIF বা HEIC হতে হবে এবং ৩২ এমবির কম।' : 'Choose a JPG, PNG, WebP, AVIF or HEIC image under 32 MB.')
        : t(locale, 'sendError'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="workspace-page">
    <PageHeader icon={Camera} title={t(locale, 'scanTitle')} subtitle={t(locale, 'scanSub')} />
    {!fields.length ? <Empty icon={Camera}>{t(locale, 'setupSub')}</Empty> : <div className="workspace-grid">
      <form className="workspace-form" onSubmit={upload}>
        <h2>{t(locale, 'uploadPhoto')}</h2>
        <label>{t(locale, 'selectPlot')}
          <select value={slot} disabled={busy} onChange={(event) => {
            setSlot(Number(event.target.value)); setResult(null); clearPhoto(); setNotice('');
          }}>
            {fields.map((field) => <option value={field.slot} key={field.slot}>{field.name} · {field.crop}</option>)}
          </select>
        </label>
        <label>{locale === 'bn' ? 'ছবি' : 'Photo'}
          <input ref={photo} required disabled={busy} type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.avif,.heic,.heif"
            onChange={(event) => setFile(event.target.files?.[0] || null)} />
        </label>
        <label>{t(locale, 'optionalNote')}<input maxLength={300} disabled={busy} value={note}
          onChange={(event) => setNote(event.target.value)} /></label>
        {state.deviceScans && <small>{locale==='en'?'First scan downloads about 21 MB. This device screens the leaf and saves a thumbnail with the result.':'প্রথমবার প্রায় ২১ এমবি লাগবে। এই যন্ত্রে ছবি পরীক্ষা করে ছোট ছবি ও ফল রাখা হবে।'}</small>}
        <button className="primary-button" type="submit" disabled={!file || busy}>
          <Upload size={18} />{busy ? t(locale, 'scanning') : t(locale, 'uploadPhoto')}
        </button>
      </form>
      <div className="scan-results">
        {result && <article className="scan-result">
          <header><img src={result.url} alt={result.topLabel} />
            <div>
              <span className={`verdict ${healthy ? 'looks_healthy' : 'needs_check'}`}>
                {healthy ? <CheckCircle2 size={16} /> : <ShieldAlert size={16} />}
                {t(locale, healthy ? 'looksHealthy' : 'needsCheck')}
              </span>
              <h2>{matched ? result.topLabel : t(locale, 'mismatch')}</h2>
              <small>{matched ? `${t(locale, 'confidence')} ${Math.round(result.topConfidence * 100)}% · ` : ''}
                {result.prediction.model || 'MobileNetV2'}</small>
            </div>
          </header>
          {result.note && <p>{result.note}</p>}
          {matched && <div className="prediction-list">{result.prediction.predictions.map((item) => <div className="prediction-row" key={item.label}>
            <span>{item.label}</span><ConfidenceBar value={item.confidence} /><strong>{Math.round(item.confidence * 100)}%</strong>
          </div>)}</div>}
          {result.advice && <p className="advice-text">{result.advice.advice}</p>}
          <button className="listen-button" type="button" onClick={() => speak(playback(result), locale)}>
            <Volume2 size={17} />{t(locale, 'hear')}
          </button>
          <p className="disclaimer">{safety}</p>
        </article>}
        {!result && !history.length && <Empty icon={Images}>{t(locale, 'noScans')}</Empty>}
        {!!history.length && <div className="scan-history">
          <h2>{t(locale, 'recentScans')}</h2>
          {history.slice(0, 8).map((scan) => <button className="scan-history-row" type="button" key={scan.id} disabled={busy}
            onClick={() => setResult(scan)}>
            <img src={scan.url} alt="" loading="lazy" />
            <div><strong>{scan.cropMatch ? scan.topLabel : t(locale, 'needsCheck')}</strong>
              <small>{scan.cropMatch ? `${Math.round(scan.topConfidence * 100)}% · ` : ''}{scan.createdAt?.slice(0, 10)}</small></div>
          </button>)}
        </div>}
      </div>
    </div>}
  </section>;
}
