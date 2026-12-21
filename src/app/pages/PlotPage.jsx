import React, { useEffect, useState } from 'react';
import { ArrowUpRight, CloudSun, Layers, Map, RefreshCw, Sprout, Store, Tractor, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api } from '../lib.js';
import { PageHeader } from '../ui.jsx';

export function LivePlan({ field, boundary, compact=false }) {
  const {locale, speak, speakBusy, farmProfile, openSettings, t:tr, setPage} = useFarm();
  const [tick, refresh] = useState(0);
  const bn = locale === 'bn';
  const t = (en, bengali) => bn ? bengali : en;
  const {slot} = field;
  const [result, setResult] = useState({});
  const key = JSON.stringify([slot, field.name, field.crop, field.season, field.sownDate, field.stage, field.soil, boundary.updatedAt, locale, farmProfile?.gemini_allowed, tick]);
  const {data, answer, error, pending, aiFailed} = result.key === key ? result : {};
  useEffect(()=>{
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    async function load() {
      try {
        const data = await api('/api/growing?overview=true&slot='+slot,{signal,cache:'no-store'});
        if (signal.aborted) return;
        if (data.slot !== slot || data.revision !== boundary.updatedAt || data.crop !== field.crop) throw Error('changed');
        setResult({key,data,pending:data.gemini});
        if (!data.gemini) return;
        try {
          const answer = await api('/api/agent',{signal,method:'POST',body:JSON.stringify({
            purpose:'plot_plan',slot,revision:data.revision,language:locale
          })});
          if (!signal.aborted) setResult(answer.slot===slot && !answer.offline ? {key,data,answer} : {key,data,aiFailed:true});
        } catch { if (!signal.aborted) setResult({key,data,aiFailed:true}); }
      } catch { if (!signal.aborted) setResult({key,error:true}); }
    }
    load();
    return ()=>ctrl.abort();
  },[key,slot,field.crop,boundary.updatedAt,locale]);
  const soil = data?.soil;
  const weather = data?.weather;
  const mix = soil?.measured || soil?.estimate;
  const texture = soil?.measured?.texture[locale] || soil?.reported || mix?.texture[locale];
  const advice = answer ? [answer.reply,answer.action,answer.when].filter(Boolean).join(' ') : soil?.step[locale];
  const today = weather?.days.filter(day=>day.date>=weather.time.slice(0,10)) || [];
  const measured = data?.fuel;
  const quote = data?.trade?.prices?.[0];
  if (compact) return <section className="boundary-summary" aria-label={field.name}>
    <div>
      <strong>{field.name} · {field.crop}</strong>
      <p>{boundary.areaHa} ha · {Math.round(boundary.areaHa * 10000).toLocaleString(bn?'bn-IN':'en-IN')} m² · {(boundary.areaHa*2.471054).toFixed(2)} {t('acres','একর')}</p>
      <small role="status">{error ? t('Open the plan to retry.','আবার চেষ্টা করতে পরিকল্পনা খুলুন।')
        : !data || pending ? t('Checking field conditions…','জমির তথ্য দেখা হচ্ছে…')
        : advice}</small>
    </div>
    <button type="button" className="primary-button compact" onClick={()=>setPage('plan')}>{tr('plan')}<ArrowUpRight size={17}/></button>
  </section>;
  return <section className="live-plan" aria-label={tr('plan')}>
    <header className="plan-identity">
      <div><h2>{field.name}</h2><span>{field.crop} · {field.season} · {boundary.areaHa} ha</span></div>
      <button className="secondary-button" type="button" disabled={(!data && !error)||pending} onClick={()=>refresh(x=>x+1)}>
        <RefreshCw size={16}/>{t('Refresh','আবার দেখুন')}</button>
    </header>
    {!data && <p role="status">{error ? t('Could not load this plot. Refresh or reopen the map.','তথ্য আসেনি। আবার চেষ্টা করুন।') : t('Checking your field records, weather and mandi reports…','জমির তথ্য, আবহাওয়া এবং বাজারদর দেখা হচ্ছে…')}</p>}
    {data && <>
      <article className="live-step">
        <span><Sprout size={18}/>{answer ? t('AI recommendation','এআই পরামর্শ') : t('Field check','জমি পরীক্ষা')}</span>
        <p aria-live="polite">{advice}</p>
        {pending && <small role="status">{t('Preparing AI advice…','এআই পরামর্শ তৈরি হচ্ছে…')}</small>}
        {aiFailed && <small role="alert">{t('AI unavailable. Refresh to retry.','এআই এখন পাওয়া যাচ্ছে না। আবার চেষ্টা করুন।')}</small>}
        <div><button type="button" disabled={speakBusy} onClick={()=>speak(advice,locale)}><Volume2 size={17}/>{tr('hear')}</button>
          {!data.gemini && <button type="button" onClick={openSettings}>{t('Enable AI in Settings','সেটিংসে এআই চালু করুন')}</button>}
          {answer?.citations?.map((r,i)=>r.url?.startsWith('https://nhb.gov.in/') && <a key={i} target="_blank" rel="noreferrer" href={r.url}>NHB · {r.q} ↗</a>)}
        </div>
      </article>
      <div className="live-grid">
        <article className="plan-box">
          <h2><CloudSun size={21}/>{tr('weather')}</h2>
          {weather ? <>
            <strong>{weather.temperature} °C · {weather.humidity}% {t('humidity','আর্দ্রতা')}</strong>
            {today.map(d=><span key={d.date}>{d.date} · {d.min ?? '—'}–{d.max ?? '—'} °C · {d.rain ?? '—'} mm</span>)}
            <small>Open-Meteo · {weather.time.replace('T',' ')} IST</small>
            <button type="button" className="secondary-button" onClick={()=>setPage('weather')}>{tr('weather')}<ArrowUpRight size={16}/></button>
          </> : <p>{t('Weather unavailable.','আবহাওয়া পাওয়া যায়নি।')}</p>}
        </article>
        <article className="plan-box">
          <h2><Layers size={20}/>{texture || tr('soil')}</h2>
          {(soil.reported || soil.measured) && <strong>{t('Your observation','আপনার তথ্য')}</strong>}
          {soil.ph && <span>pH {soil.ph}</span>}
          {mix ? <>
            <p>{!soil.measured && t('Map estimate · ','মানচিত্রের অনুমান · ')}{mix.clay}% {t('clay','কাদা')} · {mix.silt}% {t('silt','পলি')} · {mix.sand}% {t('sand','বালি')}</p>
            {!soil.measured && <a href="https://isric.org/explore/soilgrids/" target="_blank" rel="noreferrer">{t('Map estimate','মানচিত্রের অনুমান')} · {mix.texture[locale]} · SoilGrids 0–5 cm / 250 m ↗</a>}
          </> : <small>{t('No soil composition available.','মাটির গঠন জানা যায়নি।')}</small>}
          <button type="button" className="secondary-button" onClick={()=>setPage('soil')}>{t('Add a soil reading','মাটির তথ্য দিন')}</button>
        </article>
      </div>
      <div className="live-grid lower">
        <article className="plan-box">
          <h2><Tractor size={20}/>{tr('fuel')}</h2>
          {measured ? <>
            <strong>{measured.totalLitres} L · {measured.inputs.vehicle}</strong>
            <p>{measured.inputs.task} · {measured.inputs.passes} {t('passes','বার')}</p>
          </> : <p>{t('Use your last tractor reading to estimate litres for','আগের মাপ দিয়ে জ্বালানি হিসাব করুন')} {data.area} ha</p>}
          <button type="button" className="secondary-button" onClick={()=>setPage('fuel')}>{t('Plan fuel','জ্বালানির হিসাব')}<ArrowUpRight size={16}/></button>
        </article>
        <article className="plan-box plan-market">
          <h2><Store size={20}/>{tr('markets')}</h2>
          {quote ? <>
            <strong>{data.trade.choices?.[data.trade.slug]?.[bn?1:0] || field.crop} · ₹{quote.modal} / {t('quintal','কুইন্টাল')}</strong>
            <span>{quote.market} · {quote.date}</span>
            {data.trade.stale && <small>{t('Last available report','শেষ পাওয়া দর')}</small>}
          </> : <span>{t('No verified quote for this crop.','এই ফসলের নিশ্চিত দর নেই।')}</span>}
          {data.markets.slice(0,1).map(m=><small key={m.id}>{bn ? m.nameBn : m.name} · {m.distanceKm} km · {t('straight line','সরল দূরত্ব')}</small>)}
          <button type="button" className="secondary-button" onClick={()=>setPage('markets')}>{t('Prices and buyers','দর ও ক্রেতা')}<ArrowUpRight size={16}/></button>
        </article>
      </div>
    </>}
  </section>;
}

export default function PlotPage() {
  const {state,geo,locale,setPage,selectPlot,t} = useFarm();
  const field = state.fields?.find(f=>f.slot===state.active);
  return <section className="workspace-page">
    <PageHeader icon={Sprout} title={t('plan')} subtitle={locale==='bn'?'আপনার সীমানা থেকে হিসাব':'Based on your saved boundary'}
      actions={field && <select aria-label={t('selectPlot')} className="header-select" value={field.slot}
        onChange={e=>selectPlot(Number(e.target.value))}>
        {state.fields.map(f=><option key={f.slot} value={f.slot}>{f.name} · {f.crop}</option>)}
      </select>}/>
    {field && geo[field.slot] ? <LivePlan key={field.slot} field={field} boundary={geo[field.slot]}/> :
      <button className="primary-button" onClick={()=>setPage(field?'map':'fields')}><Map size={18}/>{t(field?'startDraw':'addPlot')}</button>}
  </section>;
}
