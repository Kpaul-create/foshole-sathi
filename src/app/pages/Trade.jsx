import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Phone, Store, Volume2 } from 'lucide-react';
import { useFarm } from '../context.js';
import { api } from '../lib.js';

export default function Trade({ field, initial }) {
  const {locale, speak, speakBusy} = useFarm();
  const bn = locale === 'bn';
  const t = (en, bengali) => bn ? bengali : en;
  const [slug, setSlug] = useState('');
  const [other, setOther] = useState(null);
  const [retry, setRetry] = useState(0);
  const selected = initial && !slug ? initial : other;
  useEffect(()=>{
    if (initial && !slug) return;
    const ctrl = new AbortController();
    setOther(null);
    api('/api/markets?prices=true&slot='+field.slot+'&commodity='+encodeURIComponent(slug), {signal:ctrl.signal})
      .then(data=>{if (!ctrl.signal.aborted) setOther(data);})
      .catch(()=>{if (!ctrl.signal.aborted) setOther({failed:true});});
    return ()=>ctrl.abort();
  }, [field.slot, field.crop, slug, initial, retry]);
  const currency = new Intl.NumberFormat(bn ? 'bn-IN' : 'en-IN');
  const roles = {purchase:t('Procurement','কেনার যোগাযোগ'),trader:t('Wholesale trader','পাইকার'),producer:t('Producer group','উৎপাদক সংস্থা'),referral:t('Market referral','বাজার সমিতি')};
  const price = selected?.prices?.[0];
  const unit = t('per quintal','প্রতি কুইন্টালে');
  const label = selected?.choices?.[selected.slug]?.[bn ? 1 : 0];
  const read = [price && [label, price.market, price.date, unit, price.modal, t('rupees','টাকা')].join(' '),
    t('Call to verify demand before travelling.', 'যাওয়ার আগে ফোন করে চাহিদা জেনে নিন।'),
    ...(selected?.contacts||[]).map(c=>c.name+' '+c.phone.split('').join(' '))].filter(Boolean).join('. ');
  return <section className="wb-trade plan-box">
    <header><h2><Store size={21}/>{t('West Bengal markets','পশ্চিমবঙ্গের বাজার')}</h2>
      {selected?.contacts && <button className="icon-button" disabled={speakBusy} aria-label={t('Listen to markets','বাজারের কথা শুনুন')} onClick={()=>speak(read,locale)}><Volume2 size={19}/></button>}</header>
    {!selected ? <p role="status">{t('Checking mandi reports…','বাজারদর খোঁজা হচ্ছে…')}</p>
      : selected.failed ? <button className="secondary-button" onClick={()=>{setSlug('');setRetry(x=>x+1);}}>{t('Retry prices','আবার দর দেখুন')}</button>
      : <>
        <label className="commodity-pick">{t('Compare prices','বাজারদর দেখুন')}
          <select value={slug} onChange={e=>{setOther(null);setSlug(e.target.value);}}>
            <option value="">{field.crop} · {t('My crop','আমার ফসল')}</option>
            {Object.entries(selected.choices).map(([id,names])=><option key={id} value={id}>{names[bn?1:0]}</option>)}
          </select>
        </label>
        {price ? <>
          <p>{label} · {t('Modal wholesale price per quintal','প্রতি কুইন্টালের প্রচলিত পাইকারি দর')}</p>
          <div className="quote-list">{selected.prices.map(row=><div key={row.market+row.district}>
            <span>{row.market}<small>{row.district} · {row.date}</small></span>
            <strong>₹{currency.format(row.modal)}</strong>
          </div>)}</div>
          {selected.stale && <p role="status">{t('Refresh failed. Showing the last available report.','নতুন দর পাওয়া যায়নি। আগের দর দেখানো হচ্ছে।')}</p>}
        </> : <p>{selected.slug ? t('No recent verified quote available. Check with the market.', 'সাম্প্রতিক দর নেই। বাজারে জেনে নিন।') :
          t('Choose a commodity above to check prices. Your crop name stays unchanged.','দর দেখতে উপরে ফসল বাছুন। আপনার দেওয়া নাম বদলাবে না।')}</p>}
        {selected.source && <a target="_blank" rel="noreferrer" href={selected.source}>AGMARKNET · Voice of Village ↗</a>}
        <h3>{t('Buyers & trade contacts','ক্রেতা ও ব্যবসায়ীর যোগাযোগ')}</h3>
        <p>{t('These are public leads. Confirm quantity, grade and pickup before travelling.', 'এগুলি প্রকাশিত যোগাযোগ। যাওয়ার আগে পরিমাণ, মান আর সংগ্রহের দিন নিশ্চিত করুন।')}</p>
        <div className="contact-list">{selected.contacts.map(row=><div key={row.name}>
          <span><a href={row.url} target="_blank" rel="noreferrer">{row.name} <ArrowUpRight size={13}/></a>
            <small>{roles[row.role]} · {row.district}</small></span>
          <a className="dial" href={'tel:+91'+row.phone}><Phone size={15}/>{row.phone}</a>
        </div>)}</div>
        {selected.slug?.startsWith('paddy-') && <a href="https://epaddy.wb.gov.in/" target="_blank" rel="noreferrer">{t('Find a government paddy centre','সরকারি ধান ক্রয় কেন্দ্র খুঁজুন')} ↗</a>}
      </>}
  </section>;
}
