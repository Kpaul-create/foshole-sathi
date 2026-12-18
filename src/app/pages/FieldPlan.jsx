import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft, CloudSun, Layers, MapPin, Pause, Sprout, Volume2 } from 'lucide-react';
import { Brand, LanguageSwitch } from '../ui.jsx';
import { BuyerLeads, TractorBudget } from '../Planning.jsx';
import field from './east-field.json';
import './field-plan.css';

function Boundary({ bn }) {
  const node = useRef();
  useEffect(() => {
    const map = L.map(node.current, { scrollWheelZoom:false, maxZoom:19 });
    const shape = L.polygon(field.geometry, {color:'#ffe269',weight:3,fillOpacity:0.22}).addTo(map);
    map.fitBounds(shape.getBounds(), {padding:[22,22]});
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution:'Tiles © Esri', maxZoom:19,
    }).addTo(map);
    return () => map.remove();
  }, []);
  return <div className="east-map" ref={node} aria-label={bn ? 'জমির আনুমানিক সীমানা' : 'Approximate field boundary'}/>;
}

export default function FieldPlan() {
  const [locale, setLocale] = useState(new URLSearchParams(location.search).get('lang') === 'bn' ? 'bn' : 'en');
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const audio = useRef();
  const bn = locale === 'bn';
  const t = (en, bengali) => bn ? bengali : en;
  const { weather, market, soil } = field;
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = t('East field · Foshole Sathi', 'পূর্বের জমি · ফসল সাথী');
    const url = new URL(location.href);
    url.searchParams.set('lang',locale);
    history.replaceState(null,'',url);
  }, [locale]);
  async function listen() {
    setFailed(false);
    if (playing) return audio.current.pause();
    try { await audio.current.play(); } catch { setFailed(true); }
  }
  return <main className="east">
    <header><Brand locale={locale}/><LanguageSwitch locale={locale} onChange={lang=>{
      audio.current.pause();setPlaying(false);setFailed(false);setLocale(lang);
    }}/></header>
    <div className="east-body">
      <div className="east-nav"><a href="/"><ArrowLeft size={17}/>{t('My farm','আমার খামার')}</a>
        <span>{t('Sample report · 19 Dec 2026','নমুনা প্রতিবেদন · ১৯ ডিসেম্বর ২০২৬')}</span></div>
      <section className="east-hero">
        <div className="east-copy">
          <span><Sprout size={18}/> {t('East field','পূর্বের জমি')} · {field.areaHa} ha · 1,274 m²</span>
          <h1>{t('Try tomatoes on a small raised bed','অল্প জমিতে উঁচু বীজতলায় টমেটোর চারা')}</h1>
          <p>{t('After the demo dhan harvest, check for standing water after rain. Only trial a nursery if water drains well and a local buyer confirms interest.', 'নমুনা জমিতে ধান কাটার পরে বৃষ্টির জল জমে কি না দেখুন। জল বেরোলে আর স্থানীয় ক্রেতা আগ্রহী হলে তবেই অল্প চারা তৈরি করে দেখুন।')}</p>
          <audio ref={audio} preload="none" src={'/voice/east-'+locale+'.mp3'} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} />
          <button onClick={listen}>{playing ? <Pause size={18}/> : <Volume2 size={18}/>}{playing ? t('Pause','থামুন') : t('Listen to the plan','পরামর্শ শুনুন')}</button>
          {failed && <small role="alert">{t('Could not play audio. Try again.','আবার চেষ্টা করুন।')}</small>}
          <details><summary>{t('See the original AI reply','এআইয়ের মূল ইংরেজি উত্তর')}</summary><p lang="en">{field.reply}</p>
            {field.sources.map((url,i)=><a key={url} href={url} target="_blank" rel="noreferrer">[{i+1}] NHB ↗ </a>)}
          </details>
        </div>
        <div className="east-plot"><Boundary bn={bn}/>
          <a href={'https://maps.google.com/?q='+field.centerLat+','+field.centerLon} target="_blank" rel="noreferrer"><MapPin size={15}/>{t('Approximate boundary','আনুমানিক সীমানা')} · 22.43005, 88.50917 ↗</a>
        </div>
      </section>
      <section className="east-grid">
        <article className="plan-box">
          <h2><Layers size={21}/>{soil.texture[locale]}</h2>
          <p>{t('Top 5 cm of soil · 250 m grid estimate. Check drainage and test pH before planting.', 'ওপরের ৫ সেমি মাটি · ২৫০ মিটারের ঘরের অনুমান। আগে জল নিষ্কাশন ও পিএইচ পরীক্ষা করুন।')}</p>
          <div className="east-mix">{['clay','silt','sand'].map((k,i)=><span key={k} style={{flex:soil[k]}}/>)}</div>
          <strong>{soil.clay}% {t('clay','কাদা')} · {soil.silt}% {t('silt','পলি')} · {soil.sand}% {t('sand','বালি')}</strong>
          <a href="https://isric.org/explore/soilgrids/" target="_blank" rel="noreferrer">ISRIC SoilGrids · CC BY 4.0 ↗</a>
        </article>
        <article className="plan-box">
          <h2><CloudSun size={22}/>{weather.temperature} °C · {weather.humidity}% {t('humidity','আর্দ্রতা')}</h2>
          <p>{t('High humidity is a risk for tomatoes. This short forecast cannot establish a planting season.', 'বেশি আর্দ্রতায় টমেটোর ঝুঁকি থাকে। শুধু এই পূর্বাভাস দেখে চাষের মরসুম ঠিক করবেন না।')}</p>
          {weather.days.map(d=><strong key={d.date}>{d.date.slice(8)} {t('Dec','ডিসে')} · {d.min}–{d.max} °C · {d.rain} {t('mm rain','মিমি বৃষ্টি')}</strong>)}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo · {weather.time.replace('T',' ')} IST ↗</a>
        </article>
        <TractorBudget area={field.areaHa} bn={bn}/>
        <div className="east-stack">
          <article className="plan-box">
            <h2><MapPin size={21}/>{t('Demand unconfirmed','চাহিদা নিশ্চিত নয়')}</h2>
            <a target="_blank" rel="noreferrer" href={market.sourceUrl}>{bn?market.nameBn:market.name} · {market.distanceKm} km {t('straight line','সোজাসুজি')} ↗</a>
            <p>{t('Baruipur (Canning) reported a modal wholesale tomato price of ₹2,300 per quintal on 14 Dec 2026. Stock and buyer orders at Rajpur are unknown.', '১৪ ডিসেম্বর ২০২৬ বারুইপুর (ক্যানিং) বাজারে টমেটোর প্রচলিত পাইকারি দর ছিল কুইন্টালে ২৩০০ টাকা। রাজপুরে মজুত বা অর্ডারের তথ্য নেই।')}</p>
            <a href="https://www.voiceofvillage.com/mandi/commodity/tomato/west-bengal" target="_blank" rel="noreferrer">{t('Check newer mandi prices','নতুন বাজারদর দেখুন')} ↗</a>
          </article>
          <BuyerLeads bn={bn}/>
        </div>
      </section>
      <footer>{t('This dated AI example is separate from your records. For your own plot, choose Advisory and ask what to grow next.', 'এই নমুনা আপনার খাতায় জমা হয় না। নিজের জমির জন্য পরামর্শ পাতায় পরের ফসলের কথা জিজ্ঞেস করুন।')} · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></footer>
    </div>
  </main>;
}
