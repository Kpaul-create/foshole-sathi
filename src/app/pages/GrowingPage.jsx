import React, { useEffect, useState } from 'react';
import { Apple, ArrowUpRight, Layers, MapPin, RefreshCw, Sprout, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api } from '../lib.js';
import { PageHeader } from '../ui.jsx';
import '../growing.css';

const fractions = [
  ['sand', 'Sand', 'বালি'], ['silt', 'Silt', 'পলি'], ['clay', 'Clay', 'কাদা'],
];

function SoilMix({ mix, locale }) {
  const formatter = new Intl.NumberFormat(locale === 'bn' ? 'bn-IN' : 'en-IN');
  return <>
    <div className="grow-bar" aria-hidden="true">
      {fractions.map(([key]) => <span key={key} className={key} style={{ flexGrow: mix[key] }} />)}
    </div>
    <dl className="grow-mix">
      {fractions.map(([key, en, bn]) => <div key={key}>
        <dt><i className={key} />{locale === 'bn' ? bn : en}</dt>
        <dd>{formatter.format(mix[key])}%</dd>
      </div>)}
    </dl>
  </>;
}

export default function GrowingPage() {
  const { state, geo, soilCards, locale, t, speak, speakBusy, setPage, runTurn } = useFarm();
  const bn = locale === 'bn';
  const say = (en, bengali) => bn ? bengali : en;
  const fields = state.fields || [];
  const field = fields.find((f) => f.slot === state.active) ?? fields[0];
  const slot = field?.slot;
  const [refresh, setRefresh] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [loaded, setLoaded] = useState(null);
  const key = field ? JSON.stringify([slot, field.crop, field.soil, geo?.[slot]?.updatedAt,
    soilCards?.[slot]?.updatedAt, refresh]) : '';
  const data = loaded?.key === key ? loaded.data : null;
  const loading = !!key && loaded?.key !== key;

  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    api('/api/growing?slot=' + slot, { signal: controller.signal, cache: 'no-store' })
      .then((result) => { if (!controller.signal.aborted) setLoaded({ key, data: result }); })
      .catch(() => { if (!controller.signal.aborted) setLoaded({ key, data: null }); });
    return () => controller.abort();
  }, [key, slot]);

  async function select(next) {
    setSwitching(true);
    try { await runTurn('select', { slot: next }, { speakReply: false }); }
    finally { setSwitching(false); }
  }

  const mapped = data?.estimate;
  const reported = data?.reported;
  const texture = data?.measured?.texture[locale] || (reported && reported === soilCards?.[slot]?.soilType
    ? t(reported) : reported) || mapped?.texture[locale];
  const origin = {
    reported: say('Your soil record', 'আপনার মাটির তথ্য'),
    measured: say('Your soil test', 'আপনার মাটি পরীক্ষা'),
    mapped: say('Estimated topsoil', 'মাটির উপরের স্তরের অনুমান'),
    unknown: say('Soil texture unknown', 'মাটির গঠন জানা যায়নি'),
  }[data?.source];
  const speakButton = (text, title) => <button className="listen-button" type="button" disabled={speakBusy}
    aria-label={t('hear') + ' · ' + title} onClick={() => speak(text, locale)}>
    <Volume2 size={18} />{t('hear')}
  </button>;
  const title = say('Growing guide', 'চাষের পরামর্শ');
  return <section className="workspace-page grow-page">
    <PageHeader icon={Sprout} title={title} subtitle={say('Soil, water and crop care', 'মাটি, জল আর ফসলের যত্ন')}
      actions={field && <>
        <select className="header-select" value={slot} aria-label={t('selectPlot')}
          disabled={switching || fields.length < 2} onChange={(event) => select(Number(event.target.value))}>
          {fields.map((item) => <option value={item.slot} key={item.slot}>{item.name}</option>)}
        </select>
        <button className="icon-button" aria-label={t('retry')} type="button" disabled={loading || switching}
          onClick={() => setRefresh((count) => count + 1)}><RefreshCw size={18} /></button>
      </>} />
    <a className="sample-entry" href={'/?plot=east&lang=' + locale}><MapPin size={16}/>{say('See a sample field plan', 'নমুনা জমির পরিকল্পনা দেখুন')}<ArrowUpRight size={16}/></a>
    {!field && <div className="info-panel"><Sprout size={28} /><p>{t('setupSub')}</p>
      <button className="secondary-button" type="button" onClick={() => setPage('fields')}>{t('addPlot')}</button>
    </div>}
    {loading && <p role="status">{say('Checking your plot…', 'আপনার জমির তথ্য দেখা হচ্ছে…')}</p>}
    {field && !loading && !data && <div className="info-panel" role="alert">
      <p>{say('The guide could not load.', 'চাষের পরামর্শ আনা যায়নি।')}</p>
      <button className="secondary-button" type="button" onClick={() => setRefresh((count) => count + 1)}>{t('retry')}</button>
    </div>}
    {field && data && <>
      <div className="grow-grid">
        <article className="grow-card grow-focus">
          <span>{field.name} · {field.crop}</span>
          <h2>{data.step[locale]}</h2>
          {data.rain != null && <p>{say('Rain forecast today', 'আজ বৃষ্টির পূর্বাভাস')} · {data.rain} {say('mm', 'মিমি')} · Open-Meteo</p>}
          <div>{speakButton([field.name, field.crop, origin, texture, data.step[locale]].filter(Boolean).join('. '), title)}</div>
        </article>
        <article className="grow-card">
          <span>{origin}</span>
          {texture && <h2>{texture}</h2>}
          <div className="grow-facts">
            {data.ph != null && <span>pH {data.ph}</span>}
            {['poor', 'moderate', 'good'].includes(data.drainage) && <span>{t('drainage')} · {t(data.drainage)}</span>}
            {['wet', 'moist', 'dry'].includes(data.moisture) && <span>{t('moisture')} · {t(data.moisture)}</span>}
          </div>
          {data.measured && <SoilMix mix={data.measured} locale={locale} />}
          {mapped ? <>
            {data.source !== 'mapped' && <p>{say('Map estimate', 'মানচিত্রের অনুমান')} · {mapped.texture[locale]}</p>}
            <SoilMix mix={mapped} locale={locale} />
            <p>{say('The map estimates the top 5 cm around the plot centre. A 250 m grid cell may cover several plots. Use your own soil test first.',
              'জমির মাঝের উপরের ৫ সেমি মাটির অনুমান। মানচিত্রের ২৫০ মিটার ঘরে একাধিক জমি থাকতে পারে। নিজের মাটি পরীক্ষার ফল আগে দেখুন।')}</p>
            <div className="grow-links">
              <a href="https://isric.org/explore/soilgrids/" rel="noreferrer" target="_blank">ISRIC SoilGrids · CC BY 4.0</a>
              <a href="https://www.nrcs.usda.gov/resources/education-and-teaching-materials/soil-texture-calculator"
                rel="noreferrer" target="_blank">USDA</a>
            </div>
          </> : <p>{data.located ? say('No soil map reading is available for this plot.', 'এই জমির মাটির মানচিত্রের তথ্য পাওয়া যাচ্ছে না।')
            : say('Draw the plot boundary for a soil estimate.', 'মাটির অনুমানের জন্য জমির সীমানা আঁকুন।')}</p>}
          <div className="grow-links">
            <button className="secondary-button" type="button" onClick={() => setPage('soil')}><Layers size={16} />{t('soilTitle')}</button>
            {!data.located && <button className="secondary-button" type="button" onClick={() => setPage('map')}>
              <MapPin size={16} />{t('startDraw')}</button>}
          </div>
        </article>
      </div>
      <h2 className="grow-examples">{say('Fruit and vegetable examples', 'ফল ও সবজি চাষের উদাহরণ')}</h2>
      <div className="grow-grid">{data.examples.map((example, index) => {
        const Icon = index === 0 ? Apple : Sprout;
        const name = example.name[locale];
        return <article key={example.url} className="grow-card">
          <h3><Icon size={20} />{name}</h3>
          <p>{example.tip[locale]}</p>
          <div className="grow-links">
            {speakButton(name + '. ' + example.tip[locale], name)}
            <a href={example.url} rel="noreferrer" target="_blank">{say('National Horticulture Board', 'জাতীয় উদ্যানপালন বোর্ড')}<ArrowUpRight size={15} /></a>
          </div>
        </article>;
      })}</div>
    </>}
  </section>;
}
