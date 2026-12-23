import { useCallback, useEffect, useRef, useState } from 'react';

// Only the HttpOnly cookie grants access. This tab-local marker prevents an
// old screen from writing to a different cookie after sign-out or recovery.
let sessionTag;
let leaving = false;
function resetView() {
  if (leaving) return;
  leaving = true;
  document.getElementById('root')?.setAttribute('hidden', '');
  window.speechSynthesis?.cancel();
  window.location.reload();
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === 'sathi-access') resetView();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) resetView(); });
}

export async function api(path, options = {}) {
  if (leaving) throw Error('session_changed');
  const startedWith = sessionTag;
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
      ...(startedWith ? { 'X-Sathi-Session': startedWith } : {}),
    },
  });
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : await response.blob();
  if (leaving || startedWith !== sessionTag) throw Error('session_changed');
  if (body?.error === 'session_changed' || body?.error === 'signed_in' ||
      (startedWith && (body?.error === 'signed_out' || body?.signedIn === false))) {
    resetView();
    throw Error('session_changed');
  }
  if (!response.ok) throw new Error(body?.error || `request_${response.status}`);
  if (body?.sessionTag) sessionTag = body.sessionTag;
  if (['/api/logout', '/api/forget', '/api/onboard', '/api/recover'].includes(path)) {
    // No private data, cookies or recovery codes are put in local storage.
    try { localStorage.setItem('sathi-access', crypto.randomUUID()); } catch { /* storage may be disabled */ }
  }
  return body;
}

export function advisoryError(code, locale, fallback) {
  const bn = locale === 'bn';
  if (code === 'choose_plot') return bn ? 'একবারে একটি জমির নাম বলুন।' : 'Please ask about one plot at a time.';
  if (code === 'stale') return bn ? 'জমির তথ্য বদলেছে। জমি দেখে আবার বলুন।' : 'The plot changed. Check the selection and try again.';
  if (code === 'gemini_unavailable') return bn ? 'পরামর্শ এখন পাওয়া যাচ্ছে না। আবার চেষ্টা করুন।' : 'The advisory service is unavailable. Try again.';
  return fallback;
}

export function isQuestion(text) {
  return /[?？]/.test(text)
    || /\b(what|how|why|when|where|which|who|tell me|advise)\b/i.test(text)
    || /(?:^|[.!,:]\s*)(?:please\s+)?(?:can|could|should|would|do|does|did|is|are|will|has|have|was|were)\b/i.test(text.trim())
    || /(?:^|[\s,])(?:কিভাবে|কীভাবে|কেন|কী|কি|কোন|কত|কবে|কোথায়|কেমন)(?=$|[\s,?।])/.test(text);
}

const SMALL_TALK = /^(?:kemon|kem ?acho|kemn|hello|hi|hey|namaskar|নমস্কার|হ্যালো|কেমন|ধন্যবাদ|thanks|thank you|good (?:morning|evening|afternoon)|শুভ)(?=$|[\s,.!?।])/i;

export function isSmallTalk(text) {
  const trimmed = String(text || '').trim();
  return trimmed.length > 0 && trimmed.length <= 48 && SMALL_TALK.test(trimmed);
}

export function pcmFromAudioBuffer(buffer) {
  const input = buffer.getChannelData(0);
  const ratio = buffer.sampleRate / 16000;
  const length = Math.floor(input.length / ratio);
  const samples = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const position = i * ratio;
    const left = Math.floor(position);
    const fraction = position - left;
    const sample = input[left] * (1 - fraction) + (input[Math.min(left + 1, input.length - 1)] || 0) * fraction;
    samples[i] = Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767);
  }
  return samples;
}

export function useVoice(onText, purpose = 'report', language = 'bn', scope = '') {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const capture = useRef(null);

  const stop = useCallback(() => {
    const media = capture.current?.media;
    if (media?.state === 'recording') media.stop();
  }, []);
  const start = useCallback(async () => {
    if (capture.current) return;
    const session = { controller: new AbortController() };
    const { signal } = session.controller;
    capture.current = session;
    setBusy(true);
    setError('');
    try {
      const liveStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      session.stream = liveStream;
      if (signal.aborted) {
        liveStream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus' : '';
      const media = new MediaRecorder(liveStream, mimeType ? { mimeType } : undefined);
      session.media = media;
      const chunks = [];
      media.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      media.onstop = async () => {
        window.clearTimeout(session.timer);
        liveStream.getTracks().forEach((track) => track.stop());
        if (signal.aborted) return;
        setRecording(false);
        setBusy(true);
        try {
          const blob = new Blob(chunks, { type: media.mimeType });
          if (!blob.size) throw new Error('silent');
          const context = new AudioContext();
          let pcm;
          try {
            pcm = pcmFromAudioBuffer(await context.decodeAudioData(await blob.arrayBuffer()));
          } finally {
            await context.close();
          }
          if (signal.aborted) return;
          if (pcm.length < 4000) throw new Error('unclear');
          const response = await api(`/api/transcribe?purpose=${purpose}&language=${language}`, {
            method: 'POST', body: pcm, headers: { 'Content-Type': 'application/octet-stream' }, signal,
          });
          if (signal.aborted) return;
          if (purpose === 'consent' && !response.consentToken) {
            setError(language === 'bn' ? 'রাজি থাকলে শুধু “হ্যাঁ” বলুন' : 'Say “yes” if you agree');
            return;
          }
          await onText(response.text, response.consentToken);
        } catch (caught) {
          if (signal.aborted) return;
          setError(caught.message === 'unclear' || caught.message === 'silent'
            ? (language === 'bn' ? 'শুনতে পাইনি—আবার বলুন' : 'I could not hear that. Please try again.')
            : (language === 'bn' ? 'কথা পাঠানো যায়নি—আবার চেষ্টা করুন' : 'Could not send your voice. Please try again.'));
        } finally {
          if (capture.current === session) {
            capture.current = null;
            setBusy(false);
          }
        }
      };
      media.start();
      setBusy(false);
      setRecording(true);
      session.timer = window.setTimeout(() => {
        if (media.state === 'recording') media.stop();
      }, 12000);
    } catch {
      session.stream?.getTracks().forEach((track) => track.stop());
      if (signal.aborted) return;
      capture.current = null;
      setError(language === 'bn' ? 'মাইক্রোফোন চালু করতে অনুমতি দিন' : 'Allow microphone access to record your voice.');
      setBusy(false);
    }
  }, [onText, purpose, language]);

  useEffect(() => {
    setBusy(false);
    setRecording(false);
    setError('');
    return () => {
      const session = capture.current;
      if (!session) return;
      capture.current = null;
      session.controller.abort();
      window.clearTimeout(session.timer);
      if (session.media?.state === 'recording') session.media.stop();
      session.stream?.getTracks().forEach((track) => track.stop());
    };
  }, [language, purpose, scope]);

  return { recording, busy, error, start, stop };
}

export function spokenDate(text) {
  const bengaliDigits = '০১২৩৪৫৬৭৮৯';
  const normalized = text.replace(/[০-৯]/g, (digit) => String(bengaliDigits.indexOf(digit))).trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    const date = new Date(normalized);
    return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(normalized) ? normalized : '';
  }
  const now = new Date();
  const relative = normalized.match(/(?:^|\D)(\d{1,3})\s*(?:দিন\s*আগে|days?\s*ago)/);
  if (relative) {
    now.setDate(now.getDate() - Number(relative[1]));
  } else if (!/\btoday\b|আজ/.test(normalized)) {
    return '';
  }
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}
