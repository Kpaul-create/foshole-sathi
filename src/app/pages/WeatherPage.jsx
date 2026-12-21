import React, { useEffect, useState } from 'react';
import { CloudLightning, CloudSun, Droplets, Map, RefreshCw, Thermometer, Umbrella, Volume2, Wind } from 'lucide-react';
import { useFarm } from '../context.js';
import { api } from '../lib.js';
import { PageHeader } from '../ui.jsx';

export default function WeatherPage() {
  const { state, locale, t, sendAction, geo, soilCards, setPage, selectPlot, speak, chatBusy } = useFarm();
  const fields = state.fields || [];
  const slot = state.active ?? fields[0]?.slot ?? 0;
  const field = fields.find((entry) => entry.slot === slot);
  const boundary = field && geo?.[slot];
  const card = soilCards?.[slot];
  const soil = card?.soilType && card.soilType !== 'other' ? t(card.soilType) : field?.soil;
  const [request, reload] = useState(0);
  const [result, setResult] = useState(null);
  const [switching, setSwitching] = useState(false);
  const key = boundary ? `${slot}/${boundary.updatedAt}/${request}` : '';
  const busy = !!key && result?.key !== key;
  const data = key && result?.key === key ? result?.data : null;
  const en = locale === 'en';
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    api(`/api/weather?slot=${slot}`, { signal: controller.signal })
      .then((forecast) => { if (!controller.signal.aborted) setResult({ key, data: forecast }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key, data: null }); });
    return () => controller.abort();
  }, [key, slot]);

  async function select(next) {
    setSwitching(true);
    try { await selectPlot(next); }
    finally { setSwitching(false); }
  }

  const label = (entry) => (locale === 'bn' ? entry.bn : entry.en);
  const value = (num, unit) => Number.isFinite(num) ? `${num}${unit}` : '—';
  const spoken = data && [field.name, label(data.label), value(data.temperature, '°C'),
    t('humidity'), value(data.humidity, '%'), t('rain'), value(data.precipitation, ' mm'),
    t('wind'), value(data.wind, ' km/h')].join('. ');
  return <section className="workspace-page">
    <PageHeader icon={CloudSun} title={t('weatherTitle')} subtitle={boundary ? `${field.name} · ${field.crop} · ${boundary.areaHa} ha` : t('weatherSub')}
      actions={<>
        {!!fields.length && <select className="header-select" value={slot} aria-label={t('selectPlot')}
          disabled={switching || fields.length < 2} onChange={(event) => select(Number(event.target.value))}>
          {fields.map((field) => <option value={field.slot} key={field.slot}>{field.name}</option>)}
        </select>}
        {boundary && <button className="secondary-button" type="button" onClick={() => reload(request + 1)} disabled={busy || switching}>
          <RefreshCw size={16} className={busy ? 'spin' : ''} />{en ? 'Refresh' : 'আবার দেখুন'}
        </button>}
      </>} />
    {!boundary && <div className="info-panel"><Map size={30} />
      <p>{field ? t('noBoundary') : t('setupSub')}</p>
      <button className="secondary-button" type="button" onClick={() => setPage(field ? 'map' : 'fields')}>
        {t(field ? 'startDraw' : 'addPlot')}
      </button></div>}
    {busy && <p role="status">{en ? 'Loading field forecast…' : 'জমির আবহাওয়া আনা হচ্ছে…'}</p>}
    {boundary && !busy && !data && <div className="info-panel" role="alert"><CloudSun size={30} />
      <p>{t('weatherUnavailable')}</p></div>}
    {data && <>
      <article className="weather-now">
        <div className="weather-temp">
          <strong>{value(data.temperature, '°C')}</strong>
          <span>{label(data.label)}</span>
        </div>
        <div className="weather-facts">
          <span><Droplets size={17} />{t('humidity')} · {value(data.humidity, '%')}</span>
          <span><Wind size={17} />{t('wind')} · {value(data.wind, ' km/h')}</span>
          <span><Umbrella size={17} />{t('rain')} · {value(data.precipitation, ' mm')}</span>
          <span><Thermometer size={17} />{en ? 'Soil surface' : 'মাটির উপরিভাগ'} · {value(data.soilTemperature, '°C')}</span>
          <span><Droplets size={17} />{en ? 'Soil moisture (0–1 cm)' : 'মাটির আর্দ্রতা (০–১ সেমি)'} · {value(data.soilMoisture, ' m³/m³')}</span>
        </div>
        <small className="weather-source">{t('weatherSource')} · {en ? 'Model estimates' : 'মডেলের অনুমান'} · {data.time?.replace('T', ' ')} IST</small>
      </article>
      <button className="listen-button" type="button" onClick={() => speak(spoken, locale)}><Volume2 size={16} />{t('hear')}</button>
      {soil && <p>{field.name} · {t('soilType')} · {soil}</p>}
      <h2 className="weather-days-title">{t('nextDays')}</h2>
      <div className="weather-days">
        {data.days.map((day, index) => <article className="weather-day" key={day.date}>
          <span>{index === 0 ? t('today') : day.date.slice(5)}</span>
          <CloudSun size={20} />
          <strong>{value(day.max, '°')} <small>/ {value(day.min, '°')}</small></strong>
          <p>{label(day.label)}</p>
          <small><Umbrella size={13} />{value(day.rain, ' mm')}</small>
        </article>)}
      </div>
    </>}
    {field && <div className="weather-actions">
        <button className="action-chip" type="button" disabled={chatBusy || switching}
          onClick={async () => {
            if (state.storm || await sendAction('warning', { words: locale === 'bn' ? 'ঝড়ের সতর্কতা' : 'Cyclone warning' })) setPage('farm');
          }}>
          <CloudLightning size={17} />{state.storm ? (en ? 'View cyclone plan' : 'ঝড়ের পরিকল্পনা দেখুন') :
            (en ? 'Report a cyclone warning' : 'ঝড়ের সতর্কতা জানান')}
        </button>
      </div>}
  </section>;
}
