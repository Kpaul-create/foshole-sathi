import React, { useState } from 'react';
import { Mail, Phone, Store, Tractor } from 'lucide-react';
import './planning.css';

const benchmark = 'https://teagasc.ie/wp-content/uploads/media/website/publications/2008/National-Tillage-Conference-2008.pdf#page=34';
const directory = 'https://nstiam.org/nstiam/pdf_upload_file/10842228_2023-06-19_FPC_directory_V3.pdf#page=419';
const committee = 'https://wbagrimarketingboard.gov.in/South%2024%20Parganas%20RMC.html';

export function TractorBudget({ area, bn }) {
  const [rates, setRates] = useState(['21', '4']);
  const [includeSeed, setIncludeSeed] = useState(false);
  const t = (en, bengali) => bn ? bengali : en;
  const fmt = new Intl.NumberFormat(bn ? 'bn-IN' : 'en-IN', {minimumFractionDigits:2,maximumFractionDigits:2});
  const parse = v => Number(v.replace(/[০-৯]/g, c => '০১২৩৪৫৬৭৮৯'.indexOf(c)));
  const litres = rates.map(s => {
    const n = parse(s);
    return Number.isFinite(n) && n > 0 && n <= 1000 ? area * n : null;
  });
  const valid = litres[0] !== null && (!includeSeed || litres[1] !== null);
  const unit = t(' L',' লি');
  return <article className="plan-box budget">
    <h2><Tractor size={22}/>{t('Tractor diesel','ট্র্যাক্টরের ডিজেল')}</h2>
    <p>{area} {t('ha · one pass per job','হেক্টর · প্রতি কাজ একবার')}</p>
    <div className="budget-total" aria-live="polite"><span>{t('Estimated total','আনুমানিক মোট')}</span>
      <output>{valid ? fmt.format(litres[0] + (includeSeed ? litres[1] : 0)) + unit : '—'}</output></div>
    {[t('Ploughing','জমি চাষ'), t('Grain drill','বীজ বোনার যন্ত্র')].map((label,i) =>
      <label className="job-line" key={i}><span>{label}<small>{t('Litres per hectare','প্রতি হেক্টরে লিটার')}</small></span>
        <input inputMode="decimal" value={rates[i]} maxLength={8} aria-label={label + ' L/ha'} disabled={i === 1 && !includeSeed}
          onChange={e => setRates(rates.map((s,j) => i === j ? e.target.value : s))}/>
        <strong>{litres[i] && (!i || includeSeed) ? fmt.format(litres[i]) + unit : '—'}</strong>
      </label>)}
    <label className="drill-option"><input type="checkbox" checked={includeSeed} onChange={e=>setIncludeSeed(e.target.checked)}/>
      {t('Include one mechanical grain-seeding pass','যন্ত্রে একবার দানা শস্য বোনা যোগ করুন')}</label>
    {!valid && <p role="alert">{t('Enter a positive rate up to 1,000 L/ha.','প্রতি হেক্টরে শূন্যের বেশি, সর্বোচ্চ ১০০০ লিটার দিন।')}</p>}
    <p>{t('Leave this off for hand sowing or tomato transplants. Travel and idling are extra.','হাতে বুনলে বা টমেটোর চারা বসালে এটি বাদ দিন। যাতায়াত আর দাঁড়িয়ে ইঞ্জিন চলার খরচ আলাদা।')}</p>
    <small><a href={benchmark} target="_blank" rel="noreferrer">{t('UK reference rates','যুক্তরাজ্যের নমুনা হার')}</a>
      {t(' · Replace with your tractor’s measurements. This preview is never saved.',' · নিজের ট্র্যাক্টরের মাপ দিন। এই হিসাব সংরক্ষণ করা হয় না।')}</small>
  </article>;
}

export function BuyerLeads({ bn }) {
  const t = (en, bengali) => bn ? bengali : en;
  return <article className="plan-box leads">
    <h2><Store size={21}/>{t('South 24 Parganas contacts','দক্ষিণ ২৪ পরগনার যোগাযোগ')}</h2>
    <p>{t('Ask about the crop, grade, quantity and pickup date. These public contacts have not confirmed any order.','ফসল, মান, পরিমাণ ও সংগ্রহের দিন জেনে নিন। এখানে কোনও অর্ডার নিশ্চিত হয়নি।')}</p>
    <strong>Bhangar Vegetable Producer Company</strong>
    <div className="lead-links">
      <a href="tel:+918926133164"><Phone size={16}/>8926133164</a>
      <a href="mailto:bvpcl2012@gmail.com"><Mail size={16}/>Email</a>
      <a href={directory} target="_blank" rel="noreferrer">{t('2023 directory','২০২৩ সালের তালিকা')} ↗</a>
    </div>
    <strong>{t('District market committee','জেলা নিয়ন্ত্রিত বাজার সমিতি')}</strong>
    <div className="lead-links">
      <a href="tel:+919830473245"><Phone size={16}/>9830473245</a>
      <a href={committee} target="_blank" rel="noreferrer">{t('Official listing','সরকারি তালিকা')} ↗</a>
    </div>
    <a href="https://www.exportersindia.com/smn-fresh-agro-developers/about-us.htm" target="_blank" rel="noreferrer">SMN Fresh Agro · Sonarpur ↗</a>
  </article>;
}
