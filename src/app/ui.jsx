import React, { useEffect, useRef } from 'react';
import { X, Mic, AudioLines, Sprout } from 'lucide-react';
import { t } from './i18n.js';
import { createPortal } from 'react-dom';
import { useDialogFocus } from './Access.jsx';

export function IconButton({ icon: Icon, label, onClick, className = '', size = 20 }) {
  return <button className={`icon-button ${className}`} type="button" aria-label={label} title={label} onClick={onClick}>
    <Icon aria-hidden="true" size={size} strokeWidth={1.9} />
  </button>;
}

export function LanguageSwitch({ locale, onChange }) {
  return <div className="language-switch" role="group" aria-label={t(locale, 'language')}>
    {['bn', 'en'].map((item) => <button key={item} type="button" aria-pressed={locale === item}
      className={locale === item ? 'active' : ''} onClick={() => onChange(item)}>
      {item === 'bn' ? 'বাংলা' : 'English'}
    </button>)}
  </div>;
}

export function Brand({ locale = 'bn', compact = false }) {
  return <a className="brand" href="/" aria-label="Foshole Sathi">
    <span className="brand-mark"><img alt="" width="40" height="40" src="/favicon.svg"/></span>
    {!compact && <span>{locale === 'bn' ? 'ফসল সাথী' : 'Foshole Sathi'}</span>}
  </a>;
}

export function MicControl({ voice, onPress, label, locale = 'bn' }) {
  return <div className="mic-wrap">
    <button className={`mic-control ${voice.recording ? 'is-recording' : ''} ${voice.busy ? 'is-busy' : ''}`}
      type="button" aria-label={label} aria-pressed={voice.recording} disabled={voice.busy} onClick={onPress}>
      {voice.busy ? <AudioLines size={34} /> : <Mic size={38} strokeWidth={1.9} />}
    </button>
    <span className="mic-caption">{voice.recording
      ? (locale === 'bn' ? 'শুনছি · শেষ করতে চাপ দিন' : 'Listening · tap to stop')
      : voice.busy ? (locale === 'bn' ? 'কথা বুঝছি' : 'Transcribing') : label}</span>
    {voice.error && <span className="mic-error" role="alert">{voice.error}</span>}
  </div>;
}

export function SpotlightCard({ children, className = '' }) {
  const cardRef = useRef(null);
  useEffect(() => {
    const card = cardRef.current;
    if (!card || !window.matchMedia('(hover: hover) and (pointer: fine)').matches
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let frame = 0;
    let x = 0;
    let y = 0;
    const move = (event) => {
      if (event.pointerType !== 'mouse') return;
      const bounds = card.getBoundingClientRect();
      x = event.clientX - bounds.left;
      y = event.clientY - bounds.top;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        card.style.setProperty('--spotlight-x', `${x}px`);
        card.style.setProperty('--spotlight-y', `${y}px`);
        card.dataset.spotlight = 'active';
      });
    };
    const leave = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      card.dataset.spotlight = '';
    };
    card.addEventListener('pointermove', move, { passive: true });
    card.addEventListener('pointerleave', leave);
    return () => {
      card.removeEventListener('pointermove', move);
      card.removeEventListener('pointerleave', leave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return <div ref={cardRef} className={`spotlight-card ${className}`.trim()}>
    <span className="spotlight-card__light" aria-hidden="true" />
    <div className="spotlight-card__content">{children}</div>
  </div>;
}

export function Sheet({ title, eyebrow, onClose, children, wide = false, labelledBy = 'sheet-title' }) {
  useDialogFocus(true);
  useEffect(() => {
    const escape = event => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);
  return createPortal(<div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className={`sheet ${wide ? 'sheet-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <header className="sheet-head"><div><p className="eyebrow">{eyebrow}</p><h2 id={labelledBy}>{title}</h2></div>
        <IconButton icon={X} label={document.documentElement.lang === 'bn' ? 'বন্ধ করুন' : 'Close'} onClick={onClose} /></header>
      {children}
    </section>
  </div>, document.body);
}

export function PageHeader({ icon: Icon, title, subtitle, actions }) {
  return <header className="workspace-heading">
    <span className="workspace-icon">{Icon && <Icon size={25} />}</span>
    <div className="workspace-heading-copy"><h1>{title}</h1><p>{subtitle}</p></div>
    {actions && <div className="workspace-heading-actions">{actions}</div>}
  </header>;
}

export function StatCard({ icon: Icon, label, value, small }) {
  return <article className="stat-card">
    <span className="stat-label">{Icon && <Icon size={16} />}{label}</span>
    <strong>{value || '—'}</strong>
    {small && <small>{small}</small>}
  </article>;
}

export function Empty({ icon: Icon, children }) {
  return <div className="workspace-empty">{Icon && <Icon size={28} />}<p>{children}</p></div>;
}

export function ConfidenceBar({ value }) {
  return <span className="confidence-bar"><span style={{ width: `${Math.round(value * 100)}%` }} /></span>;
}
