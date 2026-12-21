import React, { useState, useLayoutEffect } from 'react';
import { api } from './lib.js';

export function Recover({en, onComplete}) {
  const [open, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function recover(event) {
    event.preventDefault();
    const code = event.currentTarget.elements.code.value;
    setBusy(true);
    try {
      await api('/api/recover', {method:'POST',body:JSON.stringify({code})});
      await onComplete();
    } catch(e) {
      setError(e.message === 'bad_code' ? (en?'Check your private code.':'গোপন কোডটি মিলিয়ে নিন।')
        : (en?'Unable to sign in. Try again.':'প্রবেশ করা যায়নি। আবার চেষ্টা করুন।'));
    } finally {setBusy(false)}
  }
  return <div className="access-panel">
    <button className="text-link" aria-expanded={open} onClick={()=>show(!open)}>
      {en?'Use a recovery code':'গোপন কোড দিয়ে ফিরুন'}
    </button>
    {open && <form onSubmit={recover}>
      <label>{en?'Private recovery code':'গোপন কোড'}
        <input autoFocus type="password" autoComplete="off" required maxLength={48} name="code"/>
      </label>
      <button disabled={busy} className="primary-button">{en?'Sign in':'প্রবেশ করুন'}</button>
      {error && <div role="alert">{error}</div>}
    </form>}
  </div>
}

export function DeviceAccess({bn}) {
  const [code,setCode]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function run(action) {
    if (busy) return;
    const logout = action==='logout';
    if (!window.confirm(logout
      ? (bn?'ফিরতে আপনার গোপন কোড লাগবে। কোডটি রেখেছেন?':'You will need your recovery code to return. Have you saved it?')
      : (bn?'পুরনো কোড বাতিল হয়ে যাবে। নতুন কোড বানাবেন?':'Replace any previous recovery code?'))) return;
    setBusy(true); setError('');
    try {
      const response=await api('/api/'+action,{method:'POST',body:'{}'});
      if (logout) window.location.reload();
      else setCode(response.code);
    } catch {
      setError(bn?'আবার চেষ্টা করুন।':'Please try again.');
    } finally {setBusy(false)}
  }
  return <div className="access-panel">
    <button type="button" disabled={busy} className="text-link" onClick={()=>run('private-code')}>
      {bn?'গোপন কোড তৈরি করুন':'Create recovery code'}
    </button>
    {code && <section role="status">
      <p>{bn?'কোডটি নিরাপদে রাখুন। কাউকে দেবেন না।':'Save this code privately. Anyone with it can open your farm. It will only be shown here once.'}</p>
      <code dir="ltr">{code}</code>
      <button className="secondary-button" type="button" onClick={()=>setCode('')}>{bn?'লুকান':'Hide code'}</button>
    </section>}
    <button type="button" disabled={busy} className="secondary-button" onClick={()=>run('logout')}>
      {bn?'সাইন আউট':'Sign out'}
    </button>
    {error && <span role="alert">{error}</span>}
  </div>
}

export function useDialogFocus(open) {
  useLayoutEffect(()=>{
    if (!open) return;
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return;
    const before = document.activeElement;
    const outside = [...document.querySelectorAll('main.app-shell, main.app-shell > *')]
      .filter(node => !node.contains(dialog) && !node.inert && (!node.parentElement.closest('main.app-shell') || node.parentElement.contains(dialog)));
    outside.forEach(node=>node.inert=true);
    const elements=()=>[...dialog.querySelectorAll('button:enabled,input:enabled,textarea:enabled,select:enabled,a[href],[tabindex="0"]')]
      .filter(node=>node.getClientRects().length);
    elements()[0]?.focus();
    function trap(event) {
      if (event.key!=='Tab') return;
      const items=elements();
      const first=items[0], last=items.at(-1);
      if (!dialog.contains(document.activeElement) || (event.shiftKey ? document.activeElement===first : document.activeElement===last)) {
        event.preventDefault(); (event.shiftKey ? last : first)?.focus();
      }
    }
    document.addEventListener('keydown', trap);
    return ()=>{
      document.removeEventListener('keydown', trap);
      outside.forEach(node=>node.inert=false);
      if (before?.isConnected) before.focus();
    };
  },[open]);
}
