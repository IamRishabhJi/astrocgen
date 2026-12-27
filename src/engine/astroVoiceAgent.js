// Astrocgen — Professional Vedic Astrologer (Acharya) AI, Full-Text Narration & Neural Human TTS
// - Zero-API local engine always available
// - Optional BYOK Gemini AI + Gemini Human Neural Voice (key stored ONLY in user's browser localStorage)

import {
  DISPLAY_PLANET_ORDER,
  SIGN_NAMES,
  NAKSHATRAS_HI,
  PLANET_META,
} from './vedicConstants.js';
import { findActiveDasha, computeSubPeriods, formatShortDate } from './astroEngine.js';

export const AI_STORAGE_KEY = 'astrocgen_ai_cfg_v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_TTS_VOICE = 'Charon';
export const DEFAULT_AUDIO_QUALITY = 'low';

export const AUDIO_QUALITIES = [
  { id: 'low', label: 'Low Data · 8 kHz (6× smaller · Best for slow internet)' },
  { id: 'hd', label: 'HD Studio · 24 kHz (Best on Wi-Fi / fast 5G)' },
];

export const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Recommended)' },
  { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite Latest (Fast Backup)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Detailed)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
];

export const TTS_VOICES = [
  { id: 'Charon', label: 'Acharya — Charon (Deep, Calm, Wise · Recommended)' },
  { id: 'Sadaltager', label: 'Guru — Sadaltager (Scholarly & Warm)' },
  { id: 'Orus', label: 'Pandit — Orus (Steady & Clear Male)' },
  { id: 'Kore', label: 'Acharya — Kore (Warm & Dignified Female)' },
  { id: 'Sulafat', label: 'Vani — Sulafat (Gentle & Soothing Female)' },
  { id: 'browser', label: 'Browser Built-in Voice (Instant · Zero data)' },
];

// Prioritize GA low-latency Gemini 3.8 Flash-Lite TTS, with automatic fallback to legacy previews.
const TTS_MODELS = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
];

let cachedWorkingTtsModel = null;
let supportsMulawFormat = true;
const isV38TtsModel = (model) => model.startsWith('gemini-3.8-');

export function normalizeVoiceLang(lang) {
  if (lang === 'hi') return 'hi';
  if (lang === 'hinglish') return 'hinglish';
  return 'en';
}

// Short, friendly everyday ~1.5-2s cues (zero heavy Sanskrit, zero robotic feel!)
const THINKING_CUES = {
  hi: [
    'जी, मैं आपकी कुण्डली देख रहा हूँ, बस एक पल रुकिए।',
    'अच्छा सवाल है, ग्रह देखकर अभी बताता हूँ।',
    'एक सेकंड रुकिए, आपकी कुण्डली देख रहा हूँ।',
  ],
  en: [
    'One second, let me check your chart.',
    'Good question, looking at your Kundali now.',
    'Just a moment, checking your planets.',
  ],
  hinglish: [
    'Haan ji, main aapki kundali dekh raha hoon, bas ek second.',
    'Achha question hai, planets check karke abhi batata hoon.',
    'Ek moment ruko, aapka chart dekh raha hoon.',
  ],
};

// In-memory cache of real human Gemini TTS thinking cue PCM (key = `${lang}:${voice}:${quality}:${cue}`)
const cuePcmCache = new Map();

let thinkingCueIdx = 0;
function nextThinkingCue(lang) {
  const key = normalizeVoiceLang(lang);
  const list = THINKING_CUES[key];
  const cue = list[thinkingCueIdx % list.length];
  thinkingCueIdx += 1;
  return cue;
}

export function getAIConfig() {
  try {
    const raw = localStorage.getItem(AI_STORAGE_KEY);
    if (!raw) return { apiKey: '', model: DEFAULT_GEMINI_MODEL, ttsVoice: DEFAULT_TTS_VOICE, audioQuality: DEFAULT_AUDIO_QUALITY };
    const parsed = JSON.parse(raw);
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model: GEMINI_MODELS.some((m) => m.id === parsed.model) ? parsed.model : DEFAULT_GEMINI_MODEL,
      ttsVoice: TTS_VOICES.some((v) => v.id === parsed.ttsVoice) ? parsed.ttsVoice : DEFAULT_TTS_VOICE,
      audioQuality: AUDIO_QUALITIES.some((q) => q.id === parsed.audioQuality) ? parsed.audioQuality : DEFAULT_AUDIO_QUALITY,
    };
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL, ttsVoice: DEFAULT_TTS_VOICE, audioQuality: DEFAULT_AUDIO_QUALITY };
  }
}

export function saveAIConfig({ apiKey, model, ttsVoice, audioQuality }) {
  const cleanKey = (apiKey || '').trim();
  const cleanModel = GEMINI_MODELS.some((m) => m.id === model) ? model : DEFAULT_GEMINI_MODEL;
  const cleanVoice = TTS_VOICES.some((v) => v.id === ttsVoice) ? ttsVoice : DEFAULT_TTS_VOICE;
  const cleanQuality = AUDIO_QUALITIES.some((q) => q.id === audioQuality) ? audioQuality : DEFAULT_AUDIO_QUALITY;
  const cfg = { apiKey: cleanKey, model: cleanModel, ttsVoice: cleanVoice, audioQuality: cleanQuality };
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(cfg));
  return cfg;
}

export function clearAIConfig() {
  localStorage.removeItem(AI_STORAGE_KEY);
  cachedWorkingTtsModel = null;
  supportsMulawFormat = true;
}

/**
 * Test a Gemini API key via x-goog-api-key header (supports AQ. and AIza keys).
 */
export async function testGeminiKey(apiKey) {
  const key = (apiKey || '').trim();
  if (!key) throw new Error('Please enter an API key first.');
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=3', {
    method: 'GET',
    headers: { 'x-goog-api-key': key },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data?.error?.message || detail;
    } catch { /* ignore */ }
    throw new Error(detail);
  }
  return true;
}

// ==================== Real-Time PCM Decoding & Gapless Web Audio Player ====================
function parseSampleRate(mimeType = '') {
  const m = mimeType.match(/rate=(\d+)/i);
  return m ? Number(m[1]) : 24000;
}

function base64ToUint8(base64Data) {
  const binary = atob(base64Data);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function hasRiffHeader(bytes) {
  return bytes && bytes.length >= 44
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46; // "RIFF"
}

// ==================== G.711 μ-law / A-law Low-Bandwidth Decoders (6× smaller!) ====================
function buildMulawTable() {
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let mu = ~i & 0xff;
    const sign = mu & 0x80;
    const exp = (mu >> 4) & 0x07;
    const mant = mu & 0x0f;
    let sample = ((mant << 3) + 0x84) << exp;
    sample -= 0x84;
    table[i] = (sign ? -sample : sample) / 32768;
  }
  return table;
}

function buildAlawTable() {
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let a = i ^ 0x55;
    const sign = a & 0x80;
    const exp = (a >> 4) & 0x07;
    const mant = a & 0x0f;
    let sample = mant << 4;
    if (exp === 0) sample += 8;
    else { sample += 0x108; sample <<= (exp - 1); }
    table[i] = (sign ? sample : -sample) / 32768;
  }
  return table;
}

const MULAW_TO_FLOAT = buildMulawTable();
const ALAW_TO_FLOAT = buildAlawTable();

function detectAudioEncoding(mimeType = '') {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('mulaw') || m.includes('pcmu')) return 'mulaw';
  if (m.includes('alaw') || m.includes('pcma')) return 'alaw';
  return 'l16';
}

function ensureWavBlobUrl(bytes, mimeType = 'audio/L16;rate=24000') {
  // Gemini 3.8 unary returns complete WAV (RIFF header already present — never double-wrap!).
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('wav') || hasRiffHeader(bytes)) {
    return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  }
  if (lower.includes('mp3') || lower.includes('mpeg')) {
    return URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  }
  const encoding = detectAudioEncoding(mimeType);
  const sampleRate = encoding === 'l16' ? parseSampleRate(mimeType) : 8000;
  const wavFormatCode = encoding === 'mulaw' ? 7 : encoding === 'alaw' ? 6 : 1;
  const bytesPerSample = encoding === 'l16' ? 2 : 1;
  const bitsPerSample = bytesPerSample * 8;
  const pcmLen = bytes.length;
  const buffer = new ArrayBuffer(44 + pcmLen);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, wavFormatCode, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmLen, true);
  new Uint8Array(buffer, 44).set(bytes);
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function stripRiffIfFirst(bytes, state) {
  if (!state.checkedHeader) {
    state.checkedHeader = true;
    if (hasRiffHeader(bytes)) {
      return bytes.subarray(44);
    }
  }
  return bytes;
}

class PcmStreamPlayer {
  constructor(audioCtx, sampleRate = 24000, leadInSec = 0.48) {
    this.ctx = audioCtx;
    this.sampleRate = sampleRate;
    this.leadInSec = leadInSec; // ~480ms jitter buffer + gentle pause for low-internet stability
    this.nextTime = 0;
    this.pendingByte = null;
    this.headerState = { checkedHeader: false };
    this.sources = new Set();
    this.startedAny = false;
    this.fadedFirst = false;
    this.stopped = false;
  }

  pushBytes(rawBytes, sampleRate = this.sampleRate, mimeType = 'audio/L16') {
    if (this.stopped || !rawBytes || !rawBytes.length) return false;
    const encoding = detectAudioEncoding(mimeType);
    const effectiveRate = encoding === 'l16'
      ? (sampleRate || this.sampleRate)
      : (sampleRate || 8000);
    this.sampleRate = effectiveRate;

    let bytes = stripRiffIfFirst(rawBytes, this.headerState);
    if (!bytes.length) return false;

    let buffer;
    let sampleCount;
    if (encoding === 'mulaw' || encoding === 'alaw') {
      const lut = encoding === 'mulaw' ? MULAW_TO_FLOAT : ALAW_TO_FLOAT;
      sampleCount = bytes.length;
      buffer = this.ctx.createBuffer(1, sampleCount, effectiveRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) channel[i] = lut[bytes[i]];
    } else {
      // Preserve odd trailing byte across SSE chunk boundaries to prevent Int16 misalignment clicks
      if (this.pendingByte !== null) {
        const merged = new Uint8Array(1 + bytes.length);
        merged[0] = this.pendingByte;
        merged.set(bytes, 1);
        bytes = merged;
        this.pendingByte = null;
      }
      if (bytes.length % 2 === 1) {
        this.pendingByte = bytes[bytes.length - 1];
        bytes = bytes.subarray(0, bytes.length - 1);
      }
      if (bytes.length < 2) return false;

      sampleCount = bytes.length / 2;
      buffer = this.ctx.createBuffer(1, sampleCount, effectiveRate);
      const channel = buffer.getChannelData(0);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < sampleCount; i++) {
        channel[i] = view.getInt16(i * 2, true) / 32768;
      }
    }

    // Soft 12ms fade-in on the very first chunk to prevent pop/click
    if (!this.fadedFirst) {
      this.fadedFirst = true;
      const ch = buffer.getChannelData(0);
      const fadeSamples = Math.min(sampleCount, Math.round(effectiveRate * 0.012));
      for (let i = 0; i < fadeSamples; i++) ch[i] *= i / fadeSamples;
    }

    return this.scheduleBuffer(buffer);
  }

  scheduleBuffer(buffer) {
    if (this.stopped || !buffer) return false;
    // Recover automatically if mobile Chrome/Safari suspended the AudioContext during buffering
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);

    const now = this.ctx.currentTime;
    const pad = this.startedAny ? 0.06 : this.leadInSec;
    const startAt = Math.max(now + pad, this.nextTime);
    src.start(startAt);
    this.nextTime = startAt + buffer.duration;
    this.startedAny = true;

    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
    };
    return true;
  }

  playRaw(bytes, sampleRate = 24000, mimeType = 'audio/L16') {
    this.headerState.checkedHeader = true;
    return this.pushBytes(bytes, sampleRate, mimeType);
  }

  waitUntilDrained() {
    if (this.stopped || !this.startedAny) return Promise.resolve();
    const remainingMs = Math.max(0, (this.nextTime - this.ctx.currentTime) * 1000) + 60;
    return new Promise((resolve) => {
      setTimeout(resolve, remainingMs);
    });
  }

  stop() {
    this.stopped = true;
    for (const src of this.sources) {
      try { src.stop(); } catch { /* ignore */ }
      try { src.disconnect(); } catch { /* ignore */ }
    }
    this.sources.clear();
    this.nextTime = 0;
  }
}

function sanitizeForSpeech(text, lang = 'en') {
  return String(text || '')
    .replace(/\*\*/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/[`_~]/g, '')
    .replace(/→/g, lang === 'hi' ? ' से ' : ' to ')
    .replace(/•/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoSpeechChunks(fullText, maxLen = 260, firstMaxLen = 140, lang = 'en') {
  const paragraphs = String(fullText || '')
    .replace(/\*\*/g, '')
    .replace(/^#+\s*/gm, '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks = [];
  for (const para of paragraphs) {
    const sentences = para.match(/[^.।!?]+[.।!?]*/g) || [para];
    let buf = '';
    for (const s of sentences) {
      const piece = s.trim();
      if (!piece) continue;
      const limit = chunks.length === 0 ? firstMaxLen : maxLen;
      if ((buf + ' ' + piece).trim().length <= limit) {
        buf = (buf + ' ' + piece).trim();
      } else {
        if (buf) chunks.push(buf);
        buf = piece;
      }
    }
    if (buf) chunks.push(buf);
  }
  return chunks.length ? chunks : [sanitizeForSpeech(fullText, lang)].filter(Boolean);
}

function buildTtsRequestBody(model, text, lang, voiceName, useMulaw = false) {
  const mode = normalizeVoiceLang(lang);
  const cleanText = sanitizeForSpeech(text, mode);
  const styleDesc = mode === 'hi'
    ? 'warm, friendly, natural everyday Indian Hindi speaker talking calmly to a friend, simple clear pronunciation and relaxed pacing'
    : mode === 'hinglish'
      ? 'warm, friendly, modern young Indian speaker talking naturally in everyday Hinglish (smooth mix of Hindi and English in a real Indian accent), completely relaxed and human'
      : 'warm, friendly, natural everyday Indian English speaker talking calmly and clearly like a helpful friend';

  if (isV38TtsModel(model)) {
    const genCfg = {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    };
    if (useMulaw) {
      // 8 kHz G.711 μ-law = 6× less bandwidth than 24 kHz PCM!
      genCfg.responseFormat = {
        audio: { mimeType: 'AUDIO_MULAW' },
      };
    }
    return JSON.stringify({
      contents: [{
        role: 'user',
        parts: [{
          text: cleanText,
          speechMetadata: { style: styleDesc },
        }],
      }],
      generationConfig: genCfg,
    });
  }

  // Legacy 2.5/3.1 preview models reject speechMetadata, systemInstruction, and responseFormat
  const director = mode === 'hi'
    ? `Read warmly in a natural everyday human Indian Hindi voice without extra words:\n\n${cleanText}`
    : mode === 'hinglish'
      ? `Read warmly in a natural modern Indian Hinglish voice (Hindi-English mix) without extra words:\n\n${cleanText}`
      : `Read warmly in a natural everyday human Indian English voice without extra words:\n\n${cleanText}`;
  return JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: director }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });
}

function getOrderedTtsModels() {
  return cachedWorkingTtsModel
    ? [cachedWorkingTtsModel, ...TTS_MODELS.filter((m) => m !== cachedWorkingTtsModel)]
    : [...TTS_MODELS];
}

function sleepMs(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}

/**
 * Streams raw audio chunks (8 kHz μ-law in Low Data mode = 6× smaller, or 24 kHz L16 in HD)
 * via SSE directly into PcmStreamPlayer with an 18s idle watchdog so slow connections never hang silently.
 */
async function streamGeminiTtsChunk(text, lang, cfg, player, signal, onFirstAudio = null) {
  const voiceName = cfg.ttsVoice && cfg.ttsVoice !== 'browser' ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
  const cleanText = sanitizeForSpeech(text, lang);
  if (!cleanText) return { ok: true, bytes: new Uint8Array(0), sampleRate: 24000, mimeType: 'audio/L16' };

  const wantMulaw = cfg.audioQuality !== 'hd';
  let lastErr = null;
  let notifiedFirst = false;

  for (const model of getOrderedTtsModels()) {
    const formatAttempts = (isV38TtsModel(model) && wantMulaw && supportsMulawFormat)
      ? [true, false]
      : [false];

    for (const tryMulaw of formatAttempts) {
      const collected = [];
      let totalBytes = 0;
      let sampleRate = tryMulaw ? 8000 : 24000;
      let lastMime = tryMulaw ? 'audio/mulaw;rate=8000' : 'audio/L16;rate=24000';

      const chunkAbort = new AbortController();
      let idleTimer = setTimeout(() => chunkAbort.abort(), 18000);
      const bumpIdle = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => chunkAbort.abort(), 18000);
      };
      const onParentAbort = () => chunkAbort.abort();
      signal?.addEventListener('abort', onParentAbort, { once: true });

      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': cfg.apiKey,
            },
            body: buildTtsRequestBody(model, cleanText, lang, voiceName, tryMulaw),
            signal: chunkAbort.signal,
          }
        );
        if (!res.ok) {
          let msg = `HTTP ${res.status}`;
          try {
            const err = await res.json();
            msg = err?.error?.message || msg;
          } catch { /* ignore */ }
          // Remember if model doesn't support AUDIO_MULAW responseFormat and fall back seamlessly
          if (tryMulaw && (res.status === 400 || res.status === 422)) {
            supportsMulawFormat = false;
            continue;
          }
          const e = new Error(msg);
          e.status = res.status;
          throw e;
        }

        if (!res.body) throw new Error('Streaming unsupported');
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuf = '';
        let chunkHeaderState = { checkedHeader: false };

        const handleEventData = (jsonStr) => {
          const payload = JSON.parse(jsonStr);
          const parts = payload?.candidates?.[0]?.content?.parts || [];
          for (const p of parts) {
            const data = p?.inlineData?.data;
            if (!data) continue;
            const mime = p.inlineData.mimeType || lastMime;
            lastMime = mime;
            const enc = detectAudioEncoding(mime);
            sampleRate = enc === 'l16' ? parseSampleRate(mime) : 8000;
            const rawBytes = base64ToUint8(data);
            const pcmBytes = stripRiffIfFirst(rawBytes, chunkHeaderState);
            if (!pcmBytes.length) continue;

            if (!notifiedFirst) {
              notifiedFirst = true;
              onFirstAudio?.();
            }
            if (player) player.pushBytes(pcmBytes, sampleRate, mime);
            else {
              collected.push(pcmBytes);
              totalBytes += pcmBytes.length;
            }
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bumpIdle();
          sseBuf += decoder.decode(value, { stream: true });
          const lines = sseBuf.split(/\r?\n/);
          sseBuf = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr || jsonStr === '[DONE]') continue;
            try { handleEventData(jsonStr); } catch { /* ignore malformed partial frame */ }
          }
        }
        if (sseBuf.startsWith('data:')) {
          const tail = sseBuf.slice(5).trim();
          if (tail && tail !== '[DONE]') {
            try { handleEventData(tail); } catch { /* ignore */ }
          }
        }

        if (notifiedFirst) {
          cachedWorkingTtsModel = model;
          let combined = null;
          if (!player && totalBytes > 0) {
            combined = new Uint8Array(totalBytes);
            let off = 0;
            for (const b of collected) { combined.set(b, off); off += b.length; }
          }
          return { ok: true, model, bytes: combined, sampleRate, mimeType: lastMime };
        }
        throw new Error('Empty audio stream');
      } catch (err) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (notifiedFirst) return { ok: true, model, bytes: null, sampleRate, mimeType: lastMime };
        lastErr = err.name === 'AbortError' ? Object.assign(new Error('Audio chunk timed out'), { status: 504 }) : err;
      } finally {
        clearTimeout(idleTimer);
        signal?.removeEventListener('abort', onParentAbort);
      }
    }
  }
  throw lastErr || new Error('Gemini TTS stream unavailable');
}

/**
 * Retries a transient TTS chunk up to 2 times with short backoff so slow mobile internet
 * never drops the whole consultation silently!
 */
async function streamGeminiTtsChunkWithRetry(text, lang, cfg, player, signal, onFirstAudio = null, maxRetries = 2) {
  let attempt = 0;
  while (true) {
    try {
      return await streamGeminiTtsChunk(text, lang, cfg, player, signal, onFirstAudio);
    } catch (err) {
      if (signal?.aborted || err.name === 'AbortError') throw err;
      attempt += 1;
      if (attempt > maxRetries) throw err;
      await sleepMs(attempt * 500, signal);
    }
  }
}

async function synthesizeGeminiTtsUnary(text, lang, cfg, signal) {
  const voiceName = cfg.ttsVoice && cfg.ttsVoice !== 'browser' ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
  const cleanText = sanitizeForSpeech(text, lang);
  if (!cleanText) throw new Error('Empty speech text');

  let lastErr = null;
  for (const model of getOrderedTtsModels()) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': cfg.apiKey,
          },
          body: buildTtsRequestBody(model, cleanText, lang, voiceName),
          signal,
        }
      );
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const err = await res.json();
          msg = err?.error?.message || msg;
        } catch { /* ignore */ }
        const e = new Error(msg);
        e.status = res.status;
        throw e;
      }
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find((p) => p?.inlineData?.data);
      if (!audioPart) throw new Error('No audio returned by TTS model.');
      cachedWorkingTtsModel = model;
      const bytes = base64ToUint8(audioPart.inlineData.data);
      const mime = audioPart.inlineData.mimeType || 'audio/L16;rate=24000';
      return { url: ensureWavBlobUrl(bytes, mime), bytes, mime, model };
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      lastErr = err;
    }
  }
  throw lastErr || new Error('Gemini TTS unavailable');
}

// ==================== Astrological Analysis Helpers ====================
function angularDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function getAspectedHouses(planetName, fromHouse) {
  const offsets = [7];
  if (planetName === 'Mars') offsets.push(4, 8);
  else if (planetName === 'Jupiter' || planetName === 'Rahu' || planetName === 'Ketu') offsets.push(5, 9);
  else if (planetName === 'Saturn') offsets.push(3, 10);
  return offsets.map((o) => ((fromHouse + o - 2) % 12) + 1);
}

function isCombust(name, planetDeg, sunDeg) {
  const orbs = { Moon: 12, Mars: 17, Mercury: 14, Jupiter: 11, Venus: 10, Saturn: 15 };
  if (!(name in orbs)) return false;
  return angularDiff(planetDeg, sunDeg) <= orbs[name];
}

function detectYogasAndDoshas(chart) {
  const yogas = [];
  const p = chart.planets;
  const d1 = chart.charts.d1;

  const houseLord = {};
  for (let h = 1; h <= 12; h++) houseLord[h] = SIGN_NAMES[d1.houseSigns[h]].lord;

  if (p.Sun.house === p.Mercury.house) {
    yogas.push(`Budhaditya Yoga in House ${p.Sun.house} (${SIGN_NAMES[p.Sun.sign].en}) — sharp intellect, communication, leadership`);
  }

  const jupFromMoon = ((p.Jupiter.house - p.Moon.house + 12) % 12) + 1;
  if ([1, 4, 7, 10].includes(jupFromMoon)) {
    yogas.push(`Gajakesari Yoga (Jupiter in ${jupFromMoon}th house from Moon) — wisdom, respect, resilience`);
  }

  const marsFromMoon = ((p.Mars.house - p.Moon.house + 12) % 12) + 1;
  if (marsFromMoon === 1 || marsFromMoon === 7) {
    yogas.push(`Chandra-Mangala Yoga (Moon-Mars link in H${p.Moon.house}/H${p.Mars.house}) — drive, ambition, initiative`);
  }

  const doshaHouses = [1, 2, 4, 7, 8, 12];
  const marsFromLagna = doshaHouses.includes(p.Mars.house);
  const marsFromMoonDosha = doshaHouses.includes(marsFromMoon);
  const jupAspectsMars = getAspectedHouses('Jupiter', p.Jupiter.house).includes(p.Mars.house) || p.Jupiter.house === p.Mars.house;
  if (marsFromLagna || marsFromMoonDosha) {
    const cancelNotes = [];
    if (p.Mars.dignity?.key === 'own' || p.Mars.dignity?.key === 'exalted') cancelNotes.push('Mars has strong dignity');
    if (jupAspectsMars) cancelNotes.push('Jupiter influences Mars (mitigating effect)');
    yogas.push(
      `Mangal Dosha Check: ${marsFromLagna ? `Present from Lagna (Mars H${p.Mars.house})` : 'Absent from Lagna'}; ${marsFromMoonDosha ? `Present from Moon (${marsFromMoon}th from Moon)` : 'Absent from Moon'}${cancelNotes.length ? ` — Cancellation notes: ${cancelNotes.join(', ')}` : ''}`
    );
  } else {
    yogas.push('Mangal Dosha Check: Absent from both Lagna and Moon');
  }

  const rajaSeen = new Set();
  for (const kh of [1, 4, 7, 10]) {
    for (const th of [5, 9]) {
      const kl = houseLord[kh], tl = houseLord[th];
      if (kl !== tl && p[kl]?.house === p[tl]?.house) {
        const key = [kl, tl].sort().join('+');
        if (!rajaSeen.has(key)) {
          rajaSeen.add(key);
          yogas.push(`Kendra-Trikona Raja Yoga (${kl} [${kh}L] + ${tl} [${th}L] conjunct in House ${p[kl].house})`);
        }
      }
    }
  }

  const dhanaSeen = new Set();
  for (const dh of [2, 11]) {
    for (const wh of [1, 2, 5, 9, 11]) {
      const dl = houseLord[dh], wl = houseLord[wh];
      if (dl !== wl && p[dl]?.house === p[wl]?.house) {
        const key = [dl, wl].sort().join('+');
        if (!dhanaSeen.has(key)) {
          dhanaSeen.add(key);
          yogas.push(`Dhana Yoga (${dl} [${dh}L] + ${wl} [${wh}L] conjunct in House ${p[dl].house})`);
        }
      }
    }
  }

  const vargo = DISPLAY_PLANET_ORDER.filter((n) => p[n].vargottama);
  if (vargo.length) yogas.push(`Vargottama Planets (same sign in D1 & D9): ${vargo.join(', ')}`);
  return yogas;
}

export function serializeChartForAI(chart) {
  const nowMs = Date.now();
  const active = findActiveDasha(chart.dasha.mahadashas, nowMs);
  const sunDeg = chart.planets.Sun.degree;
  const d1 = chart.charts.d1;

  const planets = {};
  for (const name of DISPLAY_PLANET_ORDER) {
    const p = chart.planets[name];
    planets[name] = {
      sign: SIGN_NAMES[p.sign].en,
      sanskritSign: SIGN_NAMES[p.sign].sa,
      degreeInSign: p.formattedDeg,
      houseD1: p.house,
      nakshatra: p.nakshatra.name,
      pada: p.pada,
      nakshatraLord: p.nakshatra.lord,
      dignity: p.dignity?.label || 'Neutral',
      retrograde: p.retrograde,
      combust: isCombust(name, p.degree, sunDeg),
      vargottama: p.vargottama,
      conjunctWith: d1.houses[p.house].filter((n) => n !== name),
      aspectsHouses: getAspectedHouses(name, p.house),
      d9Sign: SIGN_NAMES[p.navamsa].en,
      d9House: p.d9House,
      d10Sign: SIGN_NAMES[p.d10].en,
      d10House: p.d10House,
    };
  }

  const houses = {};
  for (let h = 1; h <= 12; h++) {
    const signId = d1.houseSigns[h];
    const lord = SIGN_NAMES[signId].lord;
    houses[`H${h}`] = {
      sign: SIGN_NAMES[signId].en,
      lord,
      lordPlacedIn: `H${chart.planets[lord].house} (${SIGN_NAMES[chart.planets[lord].sign].en})`,
      occupants: d1.houses[h],
    };
  }

  let upcomingAntardashas = [];
  if (active) {
    const ads = computeSubPeriods(active.md.lord, active.md.years, active.md.startMs, 2);
    upcomingAntardashas = ads
      .filter((a) => a.endMs >= nowMs)
      .map((a) => `${active.md.lord}-${a.lord}: ${formatShortDate(a.startMs)} to ${formatShortDate(a.endMs)}`);
    if (upcomingAntardashas.length < 4 && active.md.index < 8) {
      const nextMd = chart.dasha.mahadashas[active.md.index + 1];
      const nextAds = computeSubPeriods(nextMd.lord, nextMd.years, nextMd.startMs, 2);
      for (const na of nextAds) {
        if (upcomingAntardashas.length >= 4) break;
        upcomingAntardashas.push(`${nextMd.lord}-${na.lord}: ${formatShortDate(na.startMs)} to ${formatShortDate(na.endMs)}`);
      }
    }
    upcomingAntardashas = upcomingAntardashas.slice(0, 4);
  }

  return {
    todayDate: new Date(nowMs).toISOString().slice(0, 10),
    native: {
      name: chart.profile.name,
      dateOfBirth: chart.profile.date,
      timeOfBirth: chart.profile.time,
      placeOfBirth: chart.profile.region ? `${chart.profile.city}, ${chart.profile.region}` : chart.profile.city,
    },
    ayanamsa: `Lahiri (${chart.ayanamsaFormatted})`,
    d1Lagna: {
      sign: SIGN_NAMES[chart.lagna.sign].en,
      sanskritSign: SIGN_NAMES[chart.lagna.sign].sa,
      degreeInSign: chart.lagna.formattedDeg,
      lord: SIGN_NAMES[chart.lagna.sign].lord,
      nakshatra: chart.lagna.nakshatra.name,
      pada: chart.lagna.pada,
    },
    d9NavamsaLagna: SIGN_NAMES[chart.charts.d9.lagnaSign].en,
    d10DashamsaLagna: SIGN_NAMES[chart.charts.d10.lagnaSign].en,
    houses,
    planets,
    detectedYogasAndDoshas: detectYogasAndDoshas(chart),
    vimshottariDasha: {
      birthBalance: `${chart.dasha.balance.lord} (${chart.dasha.balance.balanceYears.toFixed(2)} yrs)`,
      activeNow: active ? {
        mahadasha: `${active.md.lord} (${formatShortDate(active.md.startMs)} to ${formatShortDate(active.md.endMs)})`,
        antardasha: `${active.ad.lord} (${formatShortDate(active.ad.startMs)} to ${formatShortDate(active.ad.endMs)})`,
        pratyantardasha: `${active.pad.lord} (${formatShortDate(active.pad.startMs)} to ${formatShortDate(active.pad.endMs)})`,
        sookshma: `${active.sk.lord} (${formatShortDate(active.sk.startMs)} to ${formatShortDate(active.sk.endMs)})`,
      } : null,
      upcomingAntardashas,
      mahadashaTimeline: chart.dasha.mahadashas.map((m) =>
        `${m.lord} (${formatShortDate(m.startMs)} to ${formatShortDate(m.endMs)})`
      ),
    },
  };
}

const VALID_PLANETS = new Set(['Lagna', ...DISPLAY_PLANET_ORDER]);

function stripMetaMarker(raw) {
  const idx = raw.indexOf('[[META:');
  if (idx !== -1) return raw.slice(0, idx).trim();
  const partialIdx = raw.indexOf('[[M');
  if (partialIdx !== -1 && raw.length - partialIdx < 12) return raw.slice(0, partialIdx).trim();
  return raw;
}

function extractMetaMarker(raw) {
  const m = String(raw || '').match(/\[\[META:\s*(\{[\s\S]*?\})\s*\]\]/);
  if (!m) return { house: null, planet: null, chartKey: 'd1' };
  try {
    const parsed = JSON.parse(m[1]);
    return {
      house: Number.isInteger(parsed.house) && parsed.house >= 1 && parsed.house <= 12 ? parsed.house : null,
      planet: VALID_PLANETS.has(parsed.planet) ? parsed.planet : null,
      chartKey: ['d1', 'd9', 'd10'].includes(parsed.chartKey) ? parsed.chartKey : 'd1',
    };
  } catch {
    return { house: null, planet: null, chartKey: 'd1' };
  }
}

async function fetchGeminiStream(model, apiKey, bodyObj, signal, onTextChunk) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(bodyObj),
    signal,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errData = await res.json();
      msg = errData?.error?.message || msg;
    } catch { /* ignore */ }
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  if (!res.body) throw new Error('Streaming unavailable');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let sseBuf = '';
  let full = '';

  const processLine = (line) => {
    if (!line.startsWith('data:')) return;
    const jsonStr = line.slice(5).trim();
    if (!jsonStr || jsonStr === '[DONE]') return;
    try {
      const data = JSON.parse(jsonStr);
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const piece = parts.map((p) => p.text || '').join('');
      if (piece) {
        full += piece;
        onTextChunk?.(full);
      }
    } catch { /* ignore malformed frame */ }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    sseBuf += decoder.decode(value, { stream: true });
    const lines = sseBuf.split(/\r?\n/);
    sseBuf = lines.pop() || '';
    for (const line of lines) processLine(line);
  }
  if (sseBuf.trim()) processLine(sseBuf);
  if (!full.trim()) throw new Error('Empty AI stream');
  return full;
}

export async function askGeminiWithChart(query, chart, lang = 'en', config = null, history = [], callbacks = {}) {
  const cfg = config || getAIConfig();
  if (!cfg.apiKey) throw new Error('NO_KEY');
  const { onDelta, onSentenceReady, signal } = callbacks;

  const chartJson = serializeChartForAI(chart);

  const mode = normalizeVoiceLang(lang);
  const langRule = mode === 'hi'
    ? 'LANGUAGE RULE: Write in SIMPLE, EASY, everyday spoken Hindi (Devanagari script) that any normal person understands instantly! AVOID heavy or old-fashioned Sanskrit words (do NOT use words like विराजमान, दृष्टिगोचर, कारकत्व, अतएव, सन्तान, तदनुपरांत, प्रखर). Use normal daily Hindi words (जैसे: बैठा है, असर डालता है, नौकरी, करियर, शादी, पैसा, परिवार, सेहत, किस्मत, पढ़ाई, छोटा उपाय). Whenever you mention an astrology word like लग्न, नवमांश, दशमांश, या महादशा, explain it briefly in simple words.'
    : mode === 'hinglish'
      ? 'LANGUAGE RULE: Write in NATURAL, EVERYDAY HINGLISH (clean Roman script — Hindi + English mix exactly like today\'s young Indian generation speaks in real life!). Example tone: "Namaste! Aapki kundali dekh kar lagta hai ki aapka career graph kaafi strong hai. 10th house mein Saturn baitha hai, jo thoda patience maangta hai lekin steady growth aur achhi respect zaroor deta hai. Abhi aapki Jupiter Mahadasha chal rahi hai jo 2028 tak hai — is time mein focus rakhein to badhiya results milenge." AVOID heavy shuddh Hindi and AVOID overly formal English. Spell Hindi words clearly in easy Roman letters so natural human TTS pronounces them smoothly like a real Indian speaker.'
      : 'LANGUAGE RULE: Write in SIMPLE, EASY, everyday conversational Indian English that any normal person understands easily! AVOID heavy jargon or difficult Sanskrit terms. Whenever you mention a Vedic term (like Lagna, Mahadasha, Navamsa D9, Dashamsa D10, Drishti), explain it quickly in plain everyday words (for example: "your Lagna, which is your rising sign", "Mahadasha, your main life phase").';

  const systemPrompt = [
    'You are Acharya Astrocgen, a warm, friendly, experienced North Indian Vedic Astrologer (Lahiri system) who explains kundalis in SIMPLE, EASY everyday language that anyone can understand.',
    'STRICT ACCURACY RULES:',
    '1. Rely ONLY on the exact computed Lahiri Chart Dossier JSON provided. NEVER invent, alter, or guess any sign, degree, house, nakshatra, pada, aspect, yoga, or dasha date.',
    '2. Give a genuinely helpful, detailed, and personal reading — never a lazy 2-line answer! Explain clearly WHY things work this way using house lords, planet strength, conjunctions, Drishti (aspects), Nakshatras, and D9/D10 charts — but explain everything in plain, easy words like you are talking kindly to a friend or family member.',
    '3. STRUCTURE your reading cleanly using simple plain-text paragraph headings separated by blank lines (NO markdown ** asterisks **, NO # hashes, NO bullet lists, NO JSON wrapper around your answer):',
    '   - Warm Greeting & Direct Answer (give the clear main takeaway in the very first 1-2 short sentences so voice can begin smoothly)',
    '   - What Your Chart Shows (exact houses, signs, degrees, planets sitting together, aspects, and yogas/doshas in easy words)',
    '   - Marriage / Career Check (D9 for marriage/life direction, D10 for career whenever relevant)',
    '   - Current Time & Next Few Months (exact active Dasha/Antardasha dates relative to todayDate and what changes next)',
    '   - Simple Practical Advice & Easy Remedies (realistic day-to-day advice + gentle simple traditional upay — NEVER scare the user or push costly gemstones)',
    '4. NO WORD LIMIT: Give as complete, thorough, and natural an explanation as the question genuinely deserves — never cut short or rush! Write in smooth, easy spoken sentences because the ENTIRE answer will be narrated aloud word-for-word from start to finish.',
    langRule,
    '5. OUTPUT FORMAT: Write ONLY the plain-text consultation first. On the very last line, append exactly one metadata tag in this form:',
    '[[META:{"house":10,"planet":"Saturn","chartKey":"d1"}]]',
    '(house = integer 1-12 or null, planet = Lagna/Sun/Moon/Mars/Mercury/Jupiter/Venus/Saturn/Rahu/Ketu or null, chartKey = "d1"|"d9"|"d10").',
  ].join('\n');

  const recentHistory = Array.isArray(history) ? history.slice(-4) : [];
  const contents = [
    {
      role: 'user',
      parts: [{ text: `Complete Computed Lahiri Kundali Dossier (JSON):\n${JSON.stringify(chartJson)}\n\nPlease remember this exact chart for our consultation.` }],
    },
    {
      role: 'model',
      parts: [{ text: 'Understood. I will base every detail strictly on this computed Lahiri Kundali dossier without altering any placement or dasha date.' }],
    },
    ...recentHistory.map((turn) => ({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    })),
    { role: 'user', parts: [{ text: `Question: ${query}` }] },
  ];

  // No maxOutputTokens cap so Gemini uses its natural maximum without artificial truncation.
  const bodyObj = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature: 0.55,
    },
  };

  // Track completed sentences for overlapped real-time TTS synthesis — zero chunk limit!
  let emittedOffset = 0;
  let sentenceCount = 0;
  const flushSentences = (visibleText, isFinal = false) => {
    if (isFinal) {
      const remaining = visibleText.slice(emittedOffset);
      if (remaining.trim()) {
        emittedOffset = visibleText.length;
        // Split very long final tail into safe ~380-char segments so TTS never truncates
        const tailChunks = splitIntoSpeechChunks(remaining.trim(), 380, sentenceCount === 0 ? 180 : 380, mode);
        for (const chunk of tailChunks) {
          onSentenceReady?.(chunk, sentenceCount++, true);
        }
      }
      return;
    }

    // Drain every completed chunk in this delta (no backlog, zero dropped sentences)
    while (true) {
      const remaining = visibleText.slice(emittedOffset);
      const minLen = sentenceCount === 0 ? 45 : 220;
      const hardMax = sentenceCount === 0 ? 180 : 360;
      if (remaining.length < minLen) break;

      const match = remaining.match(/^([\s\S]*?[.।!?](?:\s+|$))/);
      if (match && match[1].trim().length >= minLen && match[1].length <= 380) {
        const piece = match[1].trim();
        emittedOffset += match[1].length;
        onSentenceReady?.(piece, sentenceCount++, false);
        continue;
      }
      if (remaining.length >= hardMax) {
        const cut = remaining.lastIndexOf(' ', hardMax - 20);
        const splitAt = cut > 30 ? cut : hardMax;
        const piece = remaining.slice(0, splitAt).trim();
        if (piece) {
          emittedOffset += splitAt;
          onSentenceReady?.(piece, sentenceCount++, false);
          continue;
        }
      }
      break;
    }
  };

  const candidates = [...new Set([cfg.model, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])];
  let fullRaw = null;
  let lastErr = null;
  let usedModel = cfg.model;

  for (const model of candidates) {
    const localAbort = new AbortController();
    // Idle timeout resets on every streamed chunk so long unlimited answers never time out mid-way
    let idleTimer = setTimeout(() => localAbort.abort(), 30000);
    const bumpIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => localAbort.abort(), 30000);
    };
    const onParentAbort = () => localAbort.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    emittedOffset = 0;
    sentenceCount = 0;

    try {
      fullRaw = await fetchGeminiStream(model, cfg.apiKey, bodyObj, localAbort.signal, (rawSoFar) => {
        bumpIdle();
        const visible = stripMetaMarker(rawSoFar);
        onDelta?.(visible);
        if (!rawSoFar.includes('[[META:')) flushSentences(visible, false);
      });
      usedModel = model;
      break;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err.name === 'AbortError' ? Object.assign(new Error('Request timed out'), { status: 504 }) : err;
      const retryable = !lastErr.status || [404, 429, 500, 503, 504].includes(lastErr.status);
      if (!retryable) throw lastErr;
    } finally {
      clearTimeout(idleTimer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  if (!fullRaw) throw lastErr || new Error('AI request failed.');

  const cleanText = stripMetaMarker(fullRaw);
  const meta = extractMetaMarker(fullRaw);
  onDelta?.(cleanText);
  flushSentences(cleanText, true);

  return {
    text: cleanText,
    house: meta.house,
    planet: meta.planet,
    chartKey: meta.chartKey,
    source: 'gemini',
    model: usedModel,
  };
}

// ==================== Deterministic Local Vedic Engine ====================
const ORDINAL_WORDS = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th', 7: '7th', 8: '8th', 9: '9th', 10: '10th', 11: '11th', 12: '12th' };
const HOUSE_HI_ORDINALS = { 1: 'प्रथम (लग्न)', 2: 'द्वितीय', 3: 'तृतीय', 4: 'चतुर्थ', 5: 'पञ्चम', 6: 'षष्ठ', 7: 'सप्तम', 8: 'अष्टम', 9: 'नवम', 10: 'दशम', 11: 'एकादश', 12: 'द्वादश' };
const HOUSE_THEME_SHORT_EN = {
  1: 'self, personality, and vitality', 2: 'wealth, family, and speech', 3: 'courage, siblings, and effort',
  4: 'home, mother, and inner peace', 5: 'intellect, education, and creativity', 6: 'health, service, and discipline',
  7: 'marriage, partnerships, and relationships', 8: 'transformation, longevity, and research', 9: 'fortune, dharma, and higher wisdom',
  10: 'career, profession, and public status', 11: 'gains, income, and friendships', 12: 'spirituality, rest, and foreign travel',
};
const HOUSE_THEME_SHORT_HI = {
  1: 'व्यक्तित्व, शरीर और आरोग्य', 2: 'धन, कुटुम्ब और वाणी', 3: 'पराक्रम, भाई-बहन और प्रयास',
  4: 'गृह सुख, माता और मन की शान्ति', 5: 'बुद्धि, शिक्षा और सन्तान', 6: 'स्वास्थ्य, सेवा और अनुशासन',
  7: 'विवाह, जीवनसाथी और साझेदारी', 8: 'आयु, परिवर्तन और गूढ़ ज्ञान', 9: 'भाग्य, धर्म और उच्च ज्ञान',
  10: 'करियर, कर्म और प्रतिष्ठा', 11: 'लाभ, आय और मित्र वर्ग', 12: 'आध्यात्म, व्यय और विदेश यात्रा',
};
const PLANET_SYNONYMS = {
  Sun: ['sun', 'surya', 'soorya', 'सूर्य', 'सूरज', 'रवि'],
  Moon: ['moon', 'chandra', 'chander', 'चन्द्र', 'चंद्र', 'चाँद', 'चांद', 'सोम'],
  Mars: ['mars', 'mangal', 'mangala', 'kuja', 'मंगल', 'भौम'],
  Mercury: ['mercury', 'budh', 'budha', 'बुध'],
  Jupiter: ['jupiter', 'guru', 'brihaspati', 'gurudev', 'गुरु', 'बृहस्पति'],
  Venus: ['venus', 'shukra', 'sukra', 'शुक्र'],
  Saturn: ['saturn', 'shani', 'sani', 'shanidev', 'शनि'],
  Rahu: ['rahu', 'north node', 'राहु'],
  Ketu: ['ketu', 'south node', 'केतु'],
};
const HOUSE_WORDS = [
  { h: 1, terms: ['1st', 'first house', 'house 1', 'house one', 'bhava 1', 'प्रथम', 'पहला भाव', 'पहले भाव', 'पहला घर'] },
  { h: 2, terms: ['2nd', 'second house', 'house 2', 'house two', 'bhava 2', 'द्वितीय', 'दूसरा भाव', 'दूसरे भाव', 'दूसरा घर'] },
  { h: 3, terms: ['3rd', 'third house', 'house 3', 'house three', 'bhava 3', 'तृतीय', 'तीसरा भाव', 'तीसरे भाव', 'तीसरा घर'] },
  { h: 4, terms: ['4th', 'fourth house', 'house 4', 'house four', 'bhava 4', 'चतुर्थ', 'चौथा भाव', 'चौथे भाव', 'चौथा घर'] },
  { h: 5, terms: ['5th', 'fifth house', 'house 5', 'house five', 'bhava 5', 'पञ्चम', 'पंचम', 'पांचवां भाव', 'पाँचवाँ भाव', 'पांचवे भाव'] },
  { h: 6, terms: ['6th', 'sixth house', 'house 6', 'house six', 'bhava 6', 'षष्ठ', 'छठा भाव', 'छठे भाव', 'छठा घर'] },
  { h: 7, terms: ['7th', 'seventh house', 'house 7', 'house seven', 'bhava 7', 'सप्तम', 'सातवां भाव', 'सातवाँ भाव', 'सातवें भाव', 'सातवां घर'] },
  { h: 8, terms: ['8th', 'eighth house', 'house 8', 'house eight', 'bhava 8', 'अष्टम', 'आठवां भाव', 'आठवाँ भाव', 'आठवें भाव', 'आठवां घर'] },
  { h: 9, terms: ['9th', 'ninth house', 'house 9', 'house nine', 'bhava 9', 'नवम', 'नौवां भाव', 'नौवाँ भाव', 'नौवें भाव', 'नवां भाव'] },
  { h: 10, terms: ['10th', 'tenth house', 'house 10', 'house ten', 'bhava 10', 'दशम', 'दसवां भाव', 'दसवाँ भाव', 'दसवें भाव', 'दसवां घर'] },
  { h: 11, terms: ['11th', 'eleventh house', 'house 11', 'house eleven', 'bhava 11', 'एकादश', 'ग्यारहवां भाव', 'ग्यारहवाँ भाव', 'ग्यारहवें भाव'] },
  { h: 12, terms: ['12th', 'twelfth house', 'house 12', 'house twelve', 'bhava 12', 'द्वादश', 'बारहवां भाव', 'बारहवाँ भाव', 'बारहवें भाव'] },
];

function degRounded(val) { return Math.floor(val % 30); }
function signSpoken(signId, lang) {
  const s = SIGN_NAMES[signId];
  const m = normalizeVoiceLang(lang);
  if (m === 'hi') return s.hi;
  if (m === 'hinglish') return `${s.en} (${s.sa})`;
  return s.en;
}
function nakSpoken(enName, lang) { return normalizeVoiceLang(lang) === 'hi' ? (NAKSHATRAS_HI[enName] || enName) : enName; }
function planetSpoken(name, lang) {
  const p = PLANET_META[name];
  const m = normalizeVoiceLang(lang);
  if (!p) return name;
  if (m === 'hi') return p.hi;
  if (m === 'hinglish') return name === 'Lagna' ? 'Lagna' : `${name} (${p.sa})`;
  return name;
}
function dignityText(info, lang) {
  if (!info.dignity) return '';
  const m = normalizeVoiceLang(lang);
  if (m === 'hi') {
    if (info.dignity.key === 'exalted') return ' यह यहाँ बहुत मजबूत है और अच्छा फल देता है।';
    if (info.dignity.key === 'own') return ' यह अपने खुद के घर में है, जो अच्छा सहारा देता है।';
    if (info.dignity.key === 'debilitated') return ' यह यहाँ थोड़ा कमज़ोर है, इसलिए धैर्य और छोटे उपाय काम आते हैं।';
    return '';
  }
  if (m === 'hinglish') {
    if (info.dignity.key === 'exalted') return ' Yahan ye kaafi strong position mein hai aur achhe results deta hai.';
    if (info.dignity.key === 'own') return ' Ye apne khud ke sign mein hai, jo steady support deta hai.';
    if (info.dignity.key === 'debilitated') return ' Yahan ye thoda weak hai, isliye patience aur simple upay helpful rehte hain.';
    return '';
  }
  if (info.dignity.key === 'exalted') return ' It is very strong here and gives positive support.';
  if (info.dignity.key === 'own') return ' It sits in its own sign, giving steady strength.';
  if (info.dignity.key === 'debilitated') return ' It is a little weak here, so patience and simple remedies help.';
  return '';
}

function buildPlanetAnswer(planetName, chart, lang) {
  const m = normalizeVoiceLang(lang);
  const info = chart.planets[planetName];
  const d = degRounded(info.degInSign), h = info.house;
  const s = signSpoken(info.sign, m), nak = nakSpoken(info.nakshatra.name, m);
  const d9 = signSpoken(info.navamsa, m), d10 = signSpoken(info.d10, m);
  const aspects = getAspectedHouses(planetName, h).map((ah) => `${ORDINAL_WORDS[ah]}`).join(', ');
  const combust = isCombust(planetName, info.degree, chart.planets.Sun.degree);

  if (m === 'hi') {
    const text = `आपकी कुण्डली में ${planetSpoken(planetName, 'hi')} ${h}वें घर में ${s} राशि में ${d} डिग्री पर${info.retrograde ? ' (उलटी चाल यानी वक्री)' : ''} बैठा है।\n\nयह घर ${HOUSE_THEME_SHORT_HI[h]} से जुड़ा है। यहाँ से यह ${getAspectedHouses(planetName, h).map((ah) => `${ah}वें`).join(', ')} घर पर अपनी नज़र डाल रहा है।${dignityText(info, 'hi')}${combust ? ' सूर्य के पास होने से इसका असर थोड़ा हल्का है।' : ''}${info.vargottama ? ' यह डी-1 और डी-9 दोनों में एक ही राशि में है, जो बहुत अच्छी बात है।' : ''}\n\nयह ${nak} नक्षत्र (चरण ${info.pada}) में है। शादी वाले चार्ट (D9) में यह ${d9} और काम वाले चार्ट (D10) में ${d10} में है।`;
    return { text, house: h, planet: planetName, chartKey: 'd1' };
  }
  if (m === 'hinglish') {
    const text = `Aapki kundali mein ${planetSpoken(planetName, 'hinglish')} ${ORDINAL_WORDS[h]} house mein ${s} sign mein ${d} degrees par${info.retrograde ? ' (retrograde)' : ''} baitha hai.\n\nYe house ${HOUSE_THEME_SHORT_EN[h]} se juda hai. Yahan se ye ${aspects} house par asar daal raha hai.${dignityText(info, 'hinglish')}${combust ? ' Sun ke close hone ki wajah se iska effect thoda soft hai.' : ''}${info.vargottama ? ' Ye D1 aur D9 dono mein same sign mein hai, jo isse kaafi strong banata hai.' : ''}\n\nYe ${nak} nakshatra (Pada ${info.pada}) mein hai. Marriage chart (D9) mein ${d9} aur career chart (D10) mein ${d10} mein hai.`;
    return { text, house: h, planet: planetName, chartKey: 'd1' };
  }
  const text = `${planetSpoken(planetName, 'en')} sits in your ${ORDINAL_WORDS[h]} house in ${s} at ${d} degrees${info.retrograde ? ', moving retrograde' : ''}.\n\nThis house covers ${HOUSE_THEME_SHORT_EN[h]}. From here, it also influences your ${aspects} houses.${dignityText(info, 'en')}${combust ? ' It sits close to the Sun, so its expression is slightly muted.' : ''}${info.vargottama ? ' It is in the same sign in both D1 and D9 charts, making it extra steady.' : ''}\n\nIt is in ${nak} star, Pada ${info.pada}. In your marriage chart (D9) it is in ${d9}, and in your career chart (D10) it is in ${d10}.`;
  return { text, house: h, planet: planetName, chartKey: 'd1' };
}

function buildHouseAnswer(h, chart, lang) {
  const m = normalizeVoiceLang(lang);
  const signId = chart.charts.d1.houseSigns[h];
  const s = signSpoken(signId, m), lord = SIGN_NAMES[signId].lord;
  const occ = chart.charts.d1.houses[h], lordInfo = chart.planets[lord];
  if (m === 'hi') {
    const occText = occ.length ? `इस घर में ${occ.map((p) => PLANET_META[p].hi).join(' और ')} बैठे हैं।` : 'यह घर खाली है, इसलिए इस घर के मालिक ग्रह का असर ज़्यादा चलेगा।';
    return { text: `आपका ${h}वाँ घर ${HOUSE_THEME_SHORT_HI[h]} बताता है। यहाँ ${s} राशि है और इसके मालिक ${PLANET_META[lord].hi} हैं।\n\n${occText} ${PLANET_META[lord].hi} अभी ${lordInfo.house}वें घर में ${SIGN_NAMES[lordInfo.sign].hi} राशि में बैठा है।${dignityText(lordInfo, 'hi')}`, house: h, planet: occ[0] || (h === 1 ? 'Lagna' : lord), chartKey: 'd1' };
  }
  if (m === 'hinglish') {
    const occText = occ.length ? `Is house mein ${occ.join(' aur ')} baithe hain.` : 'Ye house khali hai, isliye iske lord planet ka role sabse important hai.';
    return { text: `Aapka ${ORDINAL_WORDS[h]} house ${HOUSE_THEME_SHORT_EN[h]} ke baare mein batata hai. Yahan ${s} sign hai aur iska lord ${lord} hai.\n\n${occText} Lord ${lord} abhi ${ORDINAL_WORDS[lordInfo.house]} house mein ${SIGN_NAMES[lordInfo.sign].en} sign mein baitha hai.${dignityText(lordInfo, 'hinglish')}`, house: h, planet: occ[0] || (h === 1 ? 'Lagna' : lord), chartKey: 'd1' };
  }
  const occText = occ.length ? `It holds ${occ.join(' and ')}.` : 'This house is empty, so its ruling planet guides the results.';
  return { text: `Your ${ORDINAL_WORDS[h]} house covers ${HOUSE_THEME_SHORT_EN[h]}. It is in ${s}, ruled by ${lord}.\n\n${occText} ${lord} is placed in your ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en}.${dignityText(lordInfo, 'en')}`, house: h, planet: occ[0] || (h === 1 ? 'Lagna' : lord), chartKey: 'd1' };
}

function buildLagnaAnswer(chart, lang) {
  const m = normalizeVoiceLang(lang);
  const lag = chart.lagna, lord = SIGN_NAMES[lag.sign].lord, lordInfo = chart.planets[lord];
  if (m === 'hi') {
    return { text: `आपका लग्न (पहला घर) ${SIGN_NAMES[lag.sign].hi} राशि में है, ${degRounded(lag.degInSign)} डिग्री पर, ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र में। आपके लग्न के मालिक ${PLANET_META[lord].hi} ${lordInfo.house}वें घर में ${SIGN_NAMES[lordInfo.sign].hi} राशि में हैं।`, house: 1, planet: 'Lagna', chartKey: 'd1' };
  }
  if (m === 'hinglish') {
    return { text: `Aapka Lagna (rising sign) ${SIGN_NAMES[lag.sign].en} (${SIGN_NAMES[lag.sign].sa}) hai, ${degRounded(lag.degInSign)} degrees par. Aapke Lagna lord ${lord} abhi ${ORDINAL_WORDS[lordInfo.house]} house mein ${SIGN_NAMES[lordInfo.sign].en} sign mein baithe hain.`, house: 1, planet: 'Lagna', chartKey: 'd1' };
  }
  return { text: `Your Lagna, or rising sign, is ${SIGN_NAMES[lag.sign].en} at ${degRounded(lag.degInSign)} degrees in ${lag.nakshatra.name} star. Its ruling planet ${lord} sits in your ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en}.`, house: 1, planet: 'Lagna', chartKey: 'd1' };
}

function buildMoonAnswer(chart, lang) {
  const m = normalizeVoiceLang(lang);
  const moon = chart.planets.Moon, bal = chart.dasha.balance;
  if (m === 'hi') {
    return { text: `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है। चन्द्रमा ${moon.house}वें घर में ${nakSpoken(moon.nakshatra.name, 'hi')} नक्षत्र में है। जन्म के समय ${PLANET_META[bal.lord].hi} दशा के ${bal.balanceYears.toFixed(1)} साल बाकी थे।`, house: moon.house, planet: 'Moon', chartKey: 'd1' };
  }
  if (m === 'hinglish') {
    return { text: `Aapki Moon sign (rashi) ${SIGN_NAMES[moon.sign].en} (${SIGN_NAMES[moon.sign].sa}) hai. Moon ${ORDINAL_WORDS[moon.house]} house mein ${moon.nakshatra.name} nakshatra mein hai. Birth ke time ${bal.lord} Dasha ke ${bal.balanceYears.toFixed(1)} years baaki the.`, house: moon.house, planet: 'Moon', chartKey: 'd1' };
  }
  return { text: `Your Moon sign is ${SIGN_NAMES[moon.sign].en}. The Moon sits in your ${ORDINAL_WORDS[moon.house]} house in ${moon.nakshatra.name} star, Pada ${moon.pada}. At birth, ${bal.balanceYears.toFixed(1)} years of ${bal.lord} phase remained.`, house: moon.house, planet: 'Moon', chartKey: 'd1' };
}

function buildDashaAnswer(chart, lang) {
  const m = normalizeVoiceLang(lang);
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
  if (!active) {
    return {
      text: m === 'hi' ? 'आज की तारीख इस 120 साल के चक्र से बाहर है।' : m === 'hinglish' ? 'Aaj ki date is 120-year dasha cycle ke bahar hai.' : 'Today falls outside this 120-year cycle.',
      house: null, planet: null, chartKey: 'd1',
    };
  }
  const mdHouse = chart.planets[active.md.lord]?.house || 1;
  if (m === 'hi') {
    return { text: `अभी आपकी ${PLANET_META[active.md.lord].hi} महादशा में ${PLANET_META[active.ad.lord].hi} का समय चल रहा है, जो ${formatShortDate(active.ad.endMs)} तक रहेगा। ${PLANET_META[active.md.lord].hi} आपकी कुण्डली के ${mdHouse}वें घर में है।`, house: mdHouse, planet: active.md.lord, chartKey: 'd1' };
  }
  if (m === 'hinglish') {
    return { text: `Abhi aapki ${active.md.lord} Mahadasha aur ${active.ad.lord} Antardasha chal rahi hai, jo ${formatShortDate(active.ad.endMs)} tak rahegi. ${active.md.lord} aapke ${ORDINAL_WORDS[mdHouse]} house mein baitha hai.`, house: mdHouse, planet: active.md.lord, chartKey: 'd1' };
  }
  return { text: `Right now you are in the ${active.md.lord} main phase (Mahadasha) with ${active.ad.lord} sub-phase (Antardasha), running until ${formatShortDate(active.ad.endMs)}. ${active.md.lord} sits in your ${ORDINAL_WORDS[mdHouse]} house.`, house: mdHouse, planet: active.md.lord, chartKey: 'd1' };
}

function buildMangalDoshaAnswer(chart, lang) {
  const m = normalizeVoiceLang(lang);
  const mars = chart.planets.Mars, moonHouse = chart.planets.Moon.house;
  const doshaHouses = [1, 2, 4, 7, 8, 12];
  const fromLagna = doshaHouses.includes(mars.house);
  const relFromMoon = ((mars.house - moonHouse + 12) % 12) + 1;
  const fromMoon = doshaHouses.includes(relFromMoon);
  if (m === 'hi') {
    const status = fromLagna ? `मंगल आपके ${mars.house}वें घर में ${SIGN_NAMES[mars.sign].hi} राशि में है, इसलिए लग्न से मंगल दोष दिखता है।${fromMoon ? ' चन्द्र कुण्डली से भी ऐसा ही है।' : ''}` : `मंगल आपके ${mars.house}वें घर में है, इसलिए लग्न से मंगल दोष नहीं है।`;
    return { text: `${status}\n\nघबराने की बात नहीं है — इसका असली असर गुरु की नज़र और शादी वाले चार्ट (D9) से तय होता है। मंगलवार को हनुमान चालीसा पढ़ना और शांत रहकर बात करना अच्छा उपाय है।`, house: mars.house, planet: 'Mars', chartKey: 'd1' };
  }
  if (m === 'hinglish') {
    const status = fromLagna ? `Mars aapke ${ORDINAL_WORDS[mars.house]} house mein ${SIGN_NAMES[mars.sign].en} sign mein hai, isliye Lagna se Mangal Dosha dikh raha hai.${fromMoon ? ' Moon chart se bhi hai.' : ''}` : `Mars aapke ${ORDINAL_WORDS[mars.house]} house mein hai, so Lagna se Mangal Dosha nahi hai.`;
    return { text: `${status}\n\nTension lene ki zaroorat nahi hai — asli effect Jupiter ki aspect aur D9 marriage chart dekh kar hi pata chalta hai. Calm communication aur Tuesday ko Hanuman Chalisa helpful rehta hai.`, house: mars.house, planet: 'Mars', chartKey: 'd1' };
  }
  const status = fromLagna ? `Mars sits in your ${ORDINAL_WORDS[mars.house]} house in ${SIGN_NAMES[mars.sign].en}, so Mangal Dosha shows up from your rising sign.${fromMoon ? ' It also shows from your Moon sign.' : ''}` : `Mars sits in your ${ORDINAL_WORDS[mars.house]} house in ${SIGN_NAMES[mars.sign].en}, so there is no Mangal Dosha from your rising sign.`;
  return { text: `${status}\n\nThere is no need to worry — Jupiter's support, Mars's strength, and your marriage chart (D9) always matter much more than a simple yes or no.`, house: mars.house, planet: 'Mars', chartKey: 'd1' };
}

export function buildFullReadingSegments(chart, lang = 'en') {
  const m = normalizeVoiceLang(lang);
  const name = chart.profile.name || (m === 'hi' ? 'आपकी' : m === 'hinglish' ? 'aapki' : 'your');
  const lag = chart.lagna, moon = chart.planets.Moon, sun = chart.planets.Sun;
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
  const segments = [];
  if (m === 'hi') {
    segments.push({ text: `नमस्ते! आइए ${name} की कुण्डली को आसान भाषा में समझते हैं। आपका लग्न ${SIGN_NAMES[lag.sign].hi} राशि में है, ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र के साथ।`, house: 1, planet: 'Lagna', chartKey: 'd1' });
    segments.push({ text: `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है और चन्द्रमा ${moon.house}वें घर में बैठा है।`, house: moon.house, planet: 'Moon', chartKey: 'd1' });
    segments.push({ text: `सूर्य ${sun.house}वें घर में ${SIGN_NAMES[sun.sign].hi} राशि में है।`, house: sun.house, planet: 'Sun', chartKey: 'd1' });
    segments.push(buildHouseAnswer(7, chart, 'hi'));
    segments.push(buildHouseAnswer(10, chart, 'hi'));
    if (active) segments.push(buildDashaAnswer(chart, 'hi'));
    segments.push({ text: 'कुछ और जानना हो तो नीचे अपना सवाल लिखें या बोलकर पूछें।', house: null, planet: null, chartKey: 'd1' });
    return segments;
  }
  if (m === 'hinglish') {
    segments.push({ text: `Namaste! Chaliye ${name} ki kundali ko simple words mein samajhte hain. Aapka Lagna ${SIGN_NAMES[lag.sign].en} sign mein hai.`, house: 1, planet: 'Lagna', chartKey: 'd1' });
    segments.push({ text: `Aapki Moon sign ${SIGN_NAMES[moon.sign].en} hai aur Moon ${ORDINAL_WORDS[moon.house]} house mein baitha hai.`, house: moon.house, planet: 'Moon', chartKey: 'd1' });
    segments.push({ text: `Sun aapke ${ORDINAL_WORDS[sun.house]} house mein ${SIGN_NAMES[sun.sign].en} sign mein hai.`, house: sun.house, planet: 'Sun', chartKey: 'd1' });
    segments.push(buildHouseAnswer(7, chart, 'hinglish'));
    segments.push(buildHouseAnswer(10, chart, 'hinglish'));
    if (active) segments.push(buildDashaAnswer(chart, 'hinglish'));
    segments.push({ text: 'Aur detail mein jaanna ho to neeche apna question type karein ya mic dabakar poochein.', house: null, planet: null, chartKey: 'd1' });
    return segments;
  }
  segments.push({ text: `Hello! Let us walk through ${name}'s chart in simple words. Your rising sign (Lagna) is ${SIGN_NAMES[lag.sign].en} at ${degRounded(lag.degInSign)} degrees.`, house: 1, planet: 'Lagna', chartKey: 'd1' });
  segments.push({ text: `Your Moon sign is ${SIGN_NAMES[moon.sign].en}, placed in your ${ORDINAL_WORDS[moon.house]} house in ${moon.nakshatra.name} star.`, house: moon.house, planet: 'Moon', chartKey: 'd1' });
  segments.push({ text: `Your Sun sits in your ${ORDINAL_WORDS[sun.house]} house in ${SIGN_NAMES[sun.sign].en}.`, house: sun.house, planet: 'Sun', chartKey: 'd1' });
  segments.push(buildHouseAnswer(7, chart, 'en'));
  segments.push(buildHouseAnswer(10, chart, 'en'));
  if (active) segments.push(buildDashaAnswer(chart, 'en'));
  segments.push({ text: 'Type any question below or tap Ask by Voice to explore further.', house: null, planet: null, chartKey: 'd1' });
  return segments;
}

export function answerVoiceQuestion(rawQuery, chart, lang = 'en') {
  const m = normalizeVoiceLang(lang);
  const q = (rawQuery || '').toLowerCase().trim();
  if (!q) return { text: m === 'hi' ? 'कृपया अपना सवाल लिखें या बोलें।' : m === 'hinglish' ? 'Please apna question type ya bolkar poochein.' : 'Please type or speak your question.', house: null, planet: null, chartKey: 'd1' };
  if (/(read|overview|summary|full chart|poori kundali|पूरी कुण्डली|पढ़ो|सुनाओ|बताओ कुंडली)/.test(q)) return { isFullReading: true, segments: buildFullReadingSegments(chart, m) };
  if (/(mangal dosh|manglik|kuja dosh|मंगल दोष|मांगलिक)/.test(q)) return buildMangalDoshaAnswer(chart, m);
  if (/(personality|nature|swabhav|about me|character|स्वभाव|व्यक्तित्व|मेरे बारे)/.test(q)) {
    const lag = buildLagnaAnswer(chart, m), moon = buildMoonAnswer(chart, m);
    return { text: `${lag.text}\n\n${moon.text}`, house: 1, planet: 'Lagna', chartKey: 'd1' };
  }
  if (/(dasha|mahadasha|antardasha|period|timing|दशा|महादशा|अन्तर्दशा|अंतर्दशा|समय)/.test(q)) return buildDashaAnswer(chart, m);
  if (/(nakshatra|star|pada|moon sign|janma rashi|my rashi|meri rashi|rashi|नक्षत्र|चरण|जन्म राशि|मेरी राशि)/.test(q) && !/(sun|surya|सूर्य)/.test(q)) return buildMoonAnswer(chart, m);
  if (/(lagna|ascendant|rising|first house|1st house|लग्न|उदित)/.test(q)) return buildLagnaAnswer(chart, m);
  for (const [planet, terms] of Object.entries(PLANET_SYNONYMS)) {
    if (terms.some((term) => q.includes(term))) return buildPlanetAnswer(planet, chart, m);
  }
  for (const entry of HOUSE_WORDS) {
    if (entry.terms.some((term) => q.includes(term))) return buildHouseAnswer(entry.h, chart, m);
  }
  const numMatch = q.match(/(?:house|bhava|भाव|घर)\s*(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)/);
  if (numMatch) {
    const h = Number(numMatch[1] || numMatch[2]);
    if (h >= 1 && h <= 12) return buildHouseAnswer(h, chart, m);
  }
  if (/(marriage|shaadi|shadi|partner|spouse|wife|husband|love|relationship|विवाह|शादी|जीवनसाथी|रिश्ता)/.test(q)) {
    const base = buildHouseAnswer(7, chart, m);
    const d9Lag = signSpoken(chart.charts.d9.lagnaSign, m);
    const extra = m === 'hi' ? `शादी वाले चार्ट (D9) का लग्न ${d9Lag} है।` : m === 'hinglish' ? `Aapke marriage chart (D9) ka Lagna ${d9Lag} hai.` : `Your marriage chart (D9) rising sign is ${d9Lag}.`;
    return { ...base, text: `${base.text}\n\n${extra}`, chartKey: 'd1' };
  }
  if (/(career|job|work|business|profession|naukri|promotion|करियर|नौकरी|व्यवसाय|काम|कर्म)/.test(q)) {
    const base = buildHouseAnswer(10, chart, m);
    const d10Lag = signSpoken(chart.charts.d10.lagnaSign, m);
    const extra = m === 'hi' ? `करियर वाले चार्ट (D10) का लग्न ${d10Lag} है।` : m === 'hinglish' ? `Aapke career chart (D10) ka Lagna ${d10Lag} hai.` : `Your career chart (D10) rising sign is ${d10Lag}.`;
    return { ...base, text: `${base.text}\n\n${extra}`, chartKey: 'd1' };
  }
  if (/(foreign|abroad|travel|settlement|videsh|विदेश|यात्रा)/.test(q)) return buildHouseAnswer(12, chart, m);
  if (/(wealth|money|finance|income|paisa|salary|धन|पैसा|आय|संपत्ति)/.test(q)) return buildHouseAnswer(2, chart, m);
  if (/(education|study|school|college|exam|padhai|पढ़ाई|शिक्षा|विद्या)/.test(q)) return buildHouseAnswer(5, chart, m);
  if (/(health|body|fitness|disease|illness|स्वास्थ्य|तबीयत|रोग)/.test(q)) return buildHouseAnswer(6, chart, m);
  if (/(luck|fortune|bhagya|destiny|dharma|भाग्य|किस्मत|धर्म)/.test(q)) return buildHouseAnswer(9, chart, m);
  if (/(vargottama|वर्गोत्तम)/.test(q)) {
    const list = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].vargottama);
    return list.length
      ? { text: m === 'hi' ? `मजबूत वर्गोत्तम ग्रह: ${list.map((n) => PLANET_META[n].hi).join(', ')}।` : m === 'hinglish' ? `Strong Vargottama planets: ${list.join(', ')}.` : `Strong Vargottama planets: ${list.join(', ')}.`, house: chart.planets[list[0]].house, planet: list[0], chartKey: 'd1' }
      : { text: m === 'hi' ? 'कोई भी ग्रह वर्गोत्तम नहीं है।' : m === 'hinglish' ? 'Koi bhi planet Vargottama nahi hai.' : 'No planets are Vargottama in this chart.', house: null, planet: null, chartKey: 'd1' };
  }
  return {
    text: m === 'hi'
      ? 'आप किसी भी ग्रह, घर (1–12), शादी, करियर, पैसा, पढ़ाई, मंगल दोष या दशा के बारे में पूछ सकते हैं।'
      : m === 'hinglish'
        ? 'Aap kisi bhi planet, house (1–12), shaadi, career, paisa, padhai, Mangal Dosha ya dasha ke baare mein pooch sakte ho.'
        : 'You can ask about any planet, house (1–12), marriage, career, money, study, Mangal Dosha, or current phase.',
    house: null, planet: null, chartKey: 'd1',
  };
}

// ==================== Ultra-Fast Streaming Human Voice & STT Controller ====================
export class VoiceKundaliAgent {
  constructor(callbacks = {}) {
    this.onStateChange = callbacks.onStateChange || (() => {});
    this.onTranscript = callbacks.onTranscript || (() => {});
    this.onHighlight = callbacks.onHighlight || (() => {});
    this.lang = 'en';
    this.recognition = null;
    this.speaking = false;
    this.listening = false;
    this.sessionId = 0;
    this.voices = [];
    this.history = [];
    this.lastFullAnswer = '';
    this.activeAudio = null;
    this.activeAudioUrls = [];
    this.ttsAbort = null;
    this.audioCtx = null;
    this.pcmPlayer = null;
    this.cuePlayer = null;
    this.micSilenceTimer = null;

    this.speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    const Rec = typeof window !== 'undefined'
      ? (window.SpeechRecognition || window.webkitSpeechRecognition)
      : null;
    this.recognitionSupported = Boolean(Rec);
    this.RecClass = Rec;

    if (this.speechSupported) {
      this.refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', () => this.refreshVoices());
    }
  }

  /**
   * Call synchronously inside click/submit handlers to unlock Web Audio on iOS/Android.
   */
  unlockAudioContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      try {
        this.audioCtx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  resetHistory() {
    this.history = [];
    this.lastFullAnswer = '';
  }

  refreshVoices() {
    if (!this.speechSupported) return;
    this.voices = window.speechSynthesis.getVoices() || [];
  }

  pickBestVoice(bcp47) {
    if (!this.voices.length) this.refreshVoices();
    const lower = bcp47.toLowerCase();
    if (lower.startsWith('hi')) {
      return (
        this.voices.find((v) => /microsoft\s*(swara|madhur).*online|natural/i.test(v.name) && v.lang.toLowerCase().startsWith('hi'))
        || this.voices.find((v) => /google/i.test(v.name) && v.lang.toLowerCase() === 'hi-in')
        || this.voices.find((v) => v.lang.toLowerCase() === 'hi-in' && /lekha|neural|natural/i.test(v.name))
        || this.voices.find((v) => v.lang.toLowerCase() === 'hi-in')
        || this.voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
        || this.voices.find((v) => /hindi/i.test(v.name))
        || null
      );
    }
    return (
      this.voices.find((v) => /microsoft\s*(neerja|prabhat).*online|natural/i.test(v.name))
      || this.voices.find((v) => /google/i.test(v.name) && v.lang.toLowerCase() === 'en-in')
      || this.voices.find((v) => v.lang.toLowerCase() === 'en-in' && /rishi|veena|heera|neural|natural/i.test(v.name))
      || this.voices.find((v) => v.lang.toLowerCase() === 'en-in')
      || this.voices.find((v) => /google.*uk english male|microsoft.*online/i.test(v.name))
      || this.voices.find((v) => v.lang.toLowerCase() === 'en-gb')
      || this.voices.find((v) => v.lang.toLowerCase().startsWith('en'))
      || null
    );
  }

  setLanguage(lang) {
    this.lang = normalizeVoiceLang(lang);
  }

  /**
   * Silently pre-warms the short human thinking cue PCM when user focuses input / saves key,
   * so even turn #1 plays the exact human voice in 0ms with zero robotic browser voice.
   */
  warmUpThinkingCue() {
    const cfg = getAIConfig();
    if (!cfg.apiKey || cfg.ttsVoice === 'browser') return;
    const mode = normalizeVoiceLang(this.lang);
    const voiceName = cfg.ttsVoice || DEFAULT_TTS_VOICE;
    const qual = cfg.audioQuality || DEFAULT_AUDIO_QUALITY;
    const text = THINKING_CUES[mode][0];
    const cacheKey = `${mode}:${voiceName}:${qual}:${text}`;
    if (cuePcmCache.has(cacheKey) || this._warmingKey === cacheKey) return;
    this._warmingKey = cacheKey;
    const dummy = new AbortController();
    streamGeminiTtsChunk(text, mode, cfg, null, dummy.signal)
      .then((res) => {
        if (res?.bytes?.length) {
          cuePcmCache.set(cacheKey, {
            bytes: res.bytes,
            sampleRate: res.sampleRate || (qual === 'low' ? 8000 : 24000),
            mimeType: res.mimeType || (qual === 'low' ? 'audio/mulaw;rate=8000' : 'audio/L16;rate=24000'),
          });
        }
      })
      .catch(() => { /* ignore warmup failures */ })
      .finally(() => {
        if (this._warmingKey === cacheKey) this._warmingKey = null;
      });
  }

  stopThinkingCue() {
    this.cueCancelled = true;
    if (this.cueAbort) {
      try { this.cueAbort.abort(); } catch { /* ignore */ }
      this.cueAbort = null;
    }
    if (this.cuePlayer) {
      this.cuePlayer.stop();
      this.cuePlayer = null;
    }
    if (this.speechSupported) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
  }

  cleanupAudio() {
    if (this.micSilenceTimer) {
      clearTimeout(this.micSilenceTimer);
      this.micSilenceTimer = null;
    }
    if (this.cueAbort) {
      try { this.cueAbort.abort(); } catch { /* ignore */ }
      this.cueAbort = null;
    }
    if (this.ttsAbort) {
      try { this.ttsAbort.abort(); } catch { /* ignore */ }
      this.ttsAbort = null;
    }
    if (this.pcmPlayer) {
      this.pcmPlayer.stop();
      this.pcmPlayer = null;
    }
    if (this.cuePlayer) {
      this.cuePlayer.stop();
      this.cuePlayer = null;
    }
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
        this.activeAudio.src = '';
      } catch { /* ignore */ }
      this.activeAudio = null;
    }
    while (this.activeAudioUrls.length) {
      const u = this.activeAudioUrls.pop();
      try { URL.revokeObjectURL(u); } catch { /* ignore */ }
    }
  }

  stop() {
    this.sessionId += 1;
    this.cueCancelled = true;
    this.cleanupAudio();
    if (this.listening && this.recognition) {
      try { this.recognition.abort(); } catch { /* ignore */ }
      this.listening = false;
    }
    if (this.speechSupported) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    this.speaking = false;
    this.onHighlight({ house: null, planet: null, chartKey: 'd1' });
    this.onStateChange({ status: 'idle' });
  }

  /**
   * Plays a crisp ~1.5s thinking cue ONLY in real human voice when Gemini TTS is enabled.
   */
  startThinkingCue(text, cfg, activeSession) {
    this.cueCancelled = false;
    const mode = normalizeVoiceLang(this.lang);
    const voiceName = cfg.ttsVoice && cfg.ttsVoice !== 'browser' ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
    const qual = cfg.audioQuality || DEFAULT_AUDIO_QUALITY;
    const cacheKey = `${mode}:${voiceName}:${qual}:${text}`;
    const ctx = this.audioCtx;

    if (cfg.apiKey && cfg.ttsVoice !== 'browser' && ctx) {
      const cached = cuePcmCache.get(cacheKey)
        || cuePcmCache.get(`${mode}:${voiceName}:${qual}:${THINKING_CUES[mode][0]}`);
      if (cached) {
        try {
          const player = new PcmStreamPlayer(ctx, cached.sampleRate, 0.3);
          this.cuePlayer = player;
          player.playRaw(cached.bytes, cached.sampleRate, cached.mimeType);
          return;
        } catch { /* fall through to streaming cue */ }
      }

      // Stream the real human cue right now (zero robotic browser voice!)
      const cueAbort = new AbortController();
      this.cueAbort = cueAbort;
      const cuePlayer = new PcmStreamPlayer(ctx, qual === 'low' ? 8000 : 24000, 0.3);
      this.cuePlayer = cuePlayer;
      const captured = [];
      let capturedLen = 0;
      let capturedMime = qual === 'low' ? 'audio/mulaw;rate=8000' : 'audio/L16;rate=24000';
      const origPush = cuePlayer.pushBytes.bind(cuePlayer);
      cuePlayer.pushBytes = (rawBytes, sr, mime) => {
        if (rawBytes?.length) {
          captured.push(new Uint8Array(rawBytes));
          capturedLen += rawBytes.length;
          if (mime) capturedMime = mime;
        }
        return origPush(rawBytes, sr, mime);
      };

      streamGeminiTtsChunk(text, mode, cfg, cuePlayer, cueAbort.signal, () => {
        if (this.cueCancelled || activeSession !== this.sessionId) {
          cuePlayer.stop();
        }
      })
        .then((res) => {
          if (res?.ok && capturedLen > 0 && !this.cueCancelled && activeSession === this.sessionId) {
            const merged = new Uint8Array(capturedLen);
            let off = 0;
            for (const c of captured) { merged.set(c, off); off += c.length; }
            cuePcmCache.set(cacheKey, {
              bytes: merged,
              sampleRate: res.sampleRate || (qual === 'low' ? 8000 : 24000),
              mimeType: res.mimeType || capturedMime,
            });
          }
        })
        .catch(() => { /* silently skip if cue unavailable — real answer starts shortly */ });
      return;
    }

    // Only use browser TTS cue when user explicitly selected 'browser' voice
    if (cfg.ttsVoice === 'browser' && this.speechSupported) {
      setTimeout(() => {
        if (this.cueCancelled || activeSession !== this.sessionId) return;
        try {
          window.speechSynthesis.cancel();
          const bcp47 = mode === 'hi' ? 'hi-IN' : 'en-IN';
          const voice = this.pickBestVoice(bcp47);
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = bcp47;
          if (voice) utter.voice = voice;
          utter.rate = mode === 'hi' ? 0.98 : 1.0;
          utter.pitch = 0.98;
          window.speechSynthesis.speak(utter);
        } catch { /* ignore */ }
      }, 280);
    }
  }

  playWavUrl(url, activeSession) {
    return new Promise((resolve) => {
      if (activeSession !== this.sessionId) {
        resolve('aborted');
        return;
      }
      const audio = new Audio(url);
      audio.preload = 'auto';
      this.activeAudio = audio;
      this.activeAudioUrls.push(url);

      audio.onended = () => {
        if (this.activeAudio === audio) this.activeAudio = null;
        resolve('ended');
      };
      audio.onerror = () => {
        if (this.activeAudio === audio) this.activeAudio = null;
        resolve('error');
      };
      audio.play().catch(() => {
        if (this.activeAudio === audio) this.activeAudio = null;
        resolve('error');
      });
    });
  }

  /**
   * Streams full text using Gemini 3.8 Neural TTS over SSE directly into Web Audio
   * for near-instant TTFA (~0.8–1.5s), falling back to unary WAV/PCM or natural browser TTS.
   */
  async speakFullWithBestVoice(fullText, { house = null, planet = null, chartKey = 'd1', source = 'gemini', model = '' } = {}) {
    const activeSession = this.sessionId;
    this.cleanupAudio();
    this.unlockAudioContext();

    this.speaking = true;
    this.onTranscript({ agent: fullText });
    if (house !== null || planet !== null) {
      this.onHighlight({ house, planet, chartKey });
    }

    const cfg = getAIConfig();
    const useGeminiTts = Boolean(cfg.apiKey && cfg.ttsVoice !== 'browser');

    if (useGeminiTts) {
      const abortCtrl = new AbortController();
      this.ttsAbort = abortCtrl;
      this.onStateChange({
        status: 'synthesizing',
        message: this.lang === 'hi'
          ? `तेज़ मानवीय आवाज़ तैयार हो रही है (${cfg.ttsVoice})…`
          : `Streaming natural voice (${cfg.ttsVoice})…`,
      });

      const ctx = this.audioCtx;
      if (ctx) {
        // Real-time low-data SSE streaming straight into Web Audio — compact 260-char chunks, unlimited count!
        const chunks = splitIntoSpeechChunks(fullText, 260, 140, this.lang);
        const player = new PcmStreamPlayer(ctx, cfg.audioQuality === 'hd' ? 24000 : 8000, 0.48);
        this.pcmPlayer = player;
        let startedAny = false;
        let chunkIdx = 0;

        try {
          for (; chunkIdx < chunks.length; chunkIdx++) {
            if (activeSession !== this.sessionId) return;
            await streamGeminiTtsChunkWithRetry(
              chunks[chunkIdx],
              this.lang,
              cfg,
              player,
              abortCtrl.signal,
              () => {
                if (activeSession !== this.sessionId) return;
                if (!startedAny) {
                  startedAny = true;
                  this.stopThinkingCue();
                  this.onStateChange({ status: 'speaking', source: 'gemini-tts', voiceName: cfg.ttsVoice, model });
                }
              },
              2
            );
          }
          if (startedAny) {
            await player.waitUntilDrained();
            if (activeSession === this.sessionId) {
              this.cleanupAudio();
              this.speaking = false;
              this.onStateChange({ status: 'idle' });
            }
            return;
          }
        } catch (err) {
          if (err.name === 'AbortError' || activeSession !== this.sessionId) return;
          if (startedAny) {
            await player.waitUntilDrained();
            if (activeSession === this.sessionId) {
              const rest = chunks.slice(chunkIdx);
              if (rest.length) {
                this.speakBrowserChunks(rest, fullText, activeSession, source);
              } else {
                this.cleanupAudio();
                this.speaking = false;
                this.onStateChange({ status: 'idle' });
              }
            }
            return;
          }
          // Fall through to unary WAV/PCM fallback below
        }
      }

      // Unary WAV/PCM fallback with tiny first chunk for fast TTFA
      const unaryChunks = splitIntoSpeechChunks(fullText, 320, 140, this.lang);
      try {
        let nextPromise = synthesizeGeminiTtsUnary(unaryChunks[0], this.lang, cfg, abortCtrl.signal);
        for (let i = 0; i < unaryChunks.length; i++) {
          const item = await nextPromise;
          if (activeSession !== this.sessionId) return;
          if (i === 0) this.stopThinkingCue();

          if (i + 1 < unaryChunks.length) {
            nextPromise = synthesizeGeminiTtsUnary(unaryChunks[i + 1], this.lang, cfg, abortCtrl.signal)
              .catch(() => null);
          }

          this.onStateChange({ status: 'speaking', source: 'gemini-tts', voiceName: cfg.ttsVoice, model: item.model || model });
          const outcome = await this.playWavUrl(item.url, activeSession);
          if (activeSession !== this.sessionId || outcome === 'aborted') return;
          if (outcome === 'error') throw new Error('Audio playback blocked');
          if (i + 1 < unaryChunks.length) {
            const prefetched = await nextPromise;
            if (!prefetched) {
              this.speakBrowserChunks(unaryChunks.slice(i + 1), fullText, activeSession, source);
              return;
            }
            nextPromise = Promise.resolve(prefetched);
          }
        }
        this.cleanupAudio();
        this.speaking = false;
        this.onStateChange({ status: 'idle' });
        return;
      } catch (err) {
        if (err.name === 'AbortError' || activeSession !== this.sessionId) return;
        // Fall through cleanly to natural browser TTS
      }
    }

    this.stopThinkingCue();
    const chunks = splitIntoSpeechChunks(fullText, 180, 150, this.lang);
    this.speakBrowserChunks(chunks, fullText, activeSession, source);
  }

  speakBrowserChunks(chunks, displayText, activeSession, source = 'local') {
    if (!this.speechSupported) {
      this.speaking = false;
      this.onStateChange({ status: 'idle' });
      return;
    }

    const bcp47 = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
    const voice = this.pickBestVoice(bcp47);

    const speakIdx = (idx) => {
      if (activeSession !== this.sessionId) return;
      if (idx >= chunks.length) {
        this.speaking = false;
        this.onStateChange({ status: 'idle' });
        return;
      }
      const utter = new SpeechSynthesisUtterance(sanitizeForSpeech(chunks[idx], this.lang));
      utter.lang = bcp47;
      if (voice) utter.voice = voice;
      utter.rate = this.lang === 'hi' ? 0.98 : 1.0;
      utter.pitch = 0.98;

      utter.onstart = () => {
        if (activeSession !== this.sessionId) return;
        this.onStateChange({ status: 'speaking', source });
        this.onTranscript({ agent: displayText });
      };
      utter.onend = () => {
        if (activeSession !== this.sessionId) return;
        setTimeout(() => speakIdx(idx + 1), 120);
      };
      utter.onerror = () => {
        if (activeSession !== this.sessionId) return;
        this.speaking = false;
        this.onStateChange({
          status: 'error',
          message: this.lang === 'hi' ? 'आवाज़ उपलब्ध नहीं — पूरा उत्तर नीचे पढ़ें।' : 'Audio unavailable — read the full consultation below.',
        });
      };

      this.onStateChange({ status: 'speaking', source });
      this.onTranscript({ agent: displayText });
      const launch = () => {
        if (activeSession !== this.sessionId) return;
        try {
          window.speechSynthesis.speak(utter);
        } catch {
          this.speaking = false;
          this.onStateChange({ status: 'idle' });
        }
      };
      if (idx === 0) setTimeout(launch, 300);
      else launch();
    };

    speakIdx(0);
  }

  speakFullLastAnswer() {
    if (!this.lastFullAnswer) return;
    this.stop();
    this.unlockAudioContext();
    this.speakFullWithBestVoice(this.lastFullAnswer, { source: 'gemini' });
  }

  speakSegments(segments) {
    this.stop();
    this.unlockAudioContext();
    if (!segments || !segments.length) return;
    const activeSession = this.sessionId;
    this.speaking = true;
    const fullCombined = segments.map((s) => s.text).join('\n\n');
    this.lastFullAnswer = fullCombined;

    const cfg = getAIConfig();
    if (cfg.apiKey && cfg.ttsVoice !== 'browser') {
      this.speakFullWithBestVoice(fullCombined, {
        house: segments[0].house ?? null,
        planet: segments[0].planet ?? null,
        chartKey: segments[0].chartKey || 'd1',
        source: 'gemini-tts',
      });
      return;
    }

    const bcp47 = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
    const voice = this.pickBestVoice(bcp47);

    if (!this.speechSupported) {
      this.onTranscript({ agent: fullCombined });
      this.speaking = false;
      this.onStateChange({ status: 'idle' });
      return;
    }

    const speakNext = (idx) => {
      if (activeSession !== this.sessionId) return;
      if (idx >= segments.length) {
        this.speaking = false;
        this.onStateChange({ status: 'idle' });
        return;
      }
      const seg = segments[idx];
      const utter = new SpeechSynthesisUtterance(sanitizeForSpeech(seg.text, this.lang));
      utter.lang = bcp47;
      if (voice) utter.voice = voice;
      utter.rate = this.lang === 'hi' ? 0.98 : 1.0;
      utter.pitch = 0.98;

      utter.onstart = () => {
        if (activeSession !== this.sessionId) return;
        this.onStateChange({ status: 'speaking', source: seg.source || 'local' });
        this.onTranscript({ agent: seg.text });
        this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });
      };
      utter.onend = () => {
        if (activeSession !== this.sessionId) return;
        setTimeout(() => speakNext(idx + 1), 120);
      };
      utter.onerror = () => {
        if (activeSession !== this.sessionId) return;
        this.speaking = false;
        this.onStateChange({ status: 'idle' });
      };

      this.onStateChange({ status: 'speaking', source: seg.source || 'local' });
      this.onTranscript({ agent: seg.text });
      this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });
      const launch = () => {
        if (activeSession !== this.sessionId) return;
        try { window.speechSynthesis.speak(utter); } catch { this.speaking = false; }
      };
      if (idx === 0) setTimeout(launch, 300);
      else launch();
    };
    speakNext(0);
  }

  readKundali(chart) {
    if (!chart) return;
    this.speakSegments(buildFullReadingSegments(chart, this.lang));
  }

  /**
   * Overlapped Ultra-Fast Consultation:
   *  t=0.0s: Instant cached human thinking cue starts (0ms after first turn).
   *  t=0.05s: Gemini SSE text stream starts & renders live word-by-word.
   *  t=~0.6s: First sentence completes -> IMMEDIATELY opens Gemini 3.8 Flash-Lite TTS SSE stream!
   *  t=~1.2s: First PCM audio sample arrives -> stops cue & plays real human voice gaplessly!
   */
  async askText(query, chart) {
    const clean = (query || '').trim();
    if (!chart || !clean) return;

    this.stop();
    this.unlockAudioContext();
    const currentSession = this.sessionId;
    const aiCfg = getAIConfig();

    if (aiCfg.apiKey) {
      const cue = nextThinkingCue(this.lang);
      this.onStateChange({ status: 'thinking', message: cue });
      this.onTranscript({ user: clean, agent: cue });
      this.startThinkingCue(cue, aiCfg, currentSession);

      const abortCtrl = new AbortController();
      this.ttsAbort = abortCtrl;

      const useGeminiTts = Boolean(aiCfg.ttsVoice !== 'browser');
      const ctx = useGeminiTts ? this.audioCtx : null;
      const streamPlayer = ctx
        ? new PcmStreamPlayer(ctx, aiCfg.audioQuality === 'hd' ? 24000 : 8000, 0.48)
        : null;
      if (streamPlayer) this.pcmPlayer = streamPlayer;

      let audioStarted = false;
      let ttsFailed = false;
      let spokenChunks = 0;
      let consecutiveFailures = 0;
      let audioQueue = Promise.resolve();
      const emittedSentences = [];
      let streamedText = '';

      const enqueueSentenceAudio = (sentenceText) => {
        if (!useGeminiTts || !streamPlayer || ttsFailed) return;
        audioQueue = audioQueue.then(async () => {
          if (currentSession !== this.sessionId || ttsFailed) return;
          try {
            await streamGeminiTtsChunkWithRetry(
              sentenceText,
              this.lang,
              aiCfg,
              streamPlayer,
              abortCtrl.signal,
              () => {
                if (currentSession !== this.sessionId) return;
                if (!audioStarted) {
                  audioStarted = true;
                  this.speaking = true;
                  this.stopThinkingCue();
                  this.onStateChange({ status: 'speaking', source: 'gemini-tts', voiceName: aiCfg.ttsVoice });
                }
              },
              2
            );
            spokenChunks += 1;
            consecutiveFailures = 0;
          } catch (err) {
            if (err.name === 'AbortError' || currentSession !== this.sessionId) return;
            consecutiveFailures += 1;
            // Only fall back to browser voice if retries fail completely
            if (consecutiveFailures >= 1) ttsFailed = true;
          }
        });
      };

      try {
        const aiRes = await askGeminiWithChart(clean, chart, this.lang, aiCfg, this.history, {
          signal: abortCtrl.signal,
          onDelta: (partialText) => {
            if (currentSession !== this.sessionId) return;
            streamedText = partialText;
            this.onTranscript({ agent: partialText });
          },
          onSentenceReady: (sentence) => {
            if (currentSession !== this.sessionId || !sentence) return;
            emittedSentences.push(sentence);
            enqueueSentenceAudio(sentence);
          },
        });

        if (currentSession !== this.sessionId) return;

        this.history.push({ role: 'user', text: clean });
        this.history.push({ role: 'model', text: aiRes.text });
        if (this.history.length > 8) this.history = this.history.slice(-8);
        this.lastFullAnswer = aiRes.text;

        if (aiRes.house !== null || aiRes.planet !== null) {
          this.onHighlight({ house: aiRes.house, planet: aiRes.planet, chartKey: aiRes.chartKey });
        }

        if (useGeminiTts && streamPlayer) {
          // Wait for remaining overlapped sentence streams to enqueue & finish playing
          await audioQueue;
          if (currentSession !== this.sessionId) return;

          if (audioStarted && !ttsFailed) {
            await streamPlayer.waitUntilDrained();
            if (currentSession === this.sessionId) {
              this.cleanupAudio();
              this.speaking = false;
              this.onStateChange({ status: 'idle' });
            }
            return;
          }
          if (audioStarted && ttsFailed) {
            await streamPlayer.waitUntilDrained();
            if (currentSession === this.sessionId) {
              this.stopThinkingCue();
              const spokenLen = emittedSentences.slice(0, spokenChunks).join(' ').length;
              const remainder = aiRes.text.slice(spokenLen).trim();
              if (remainder) {
                this.speakBrowserChunks(splitIntoSpeechChunks(remainder, 180, 150, this.lang), aiRes.text, currentSession, 'gemini');
              } else {
                this.cleanupAudio();
                this.speaking = false;
                this.onStateChange({ status: 'idle' });
              }
            }
            return;
          }
          // Streaming TTS failed before first sample -> fall back to unary/browser smoothly!
          await this.speakFullWithBestVoice(aiRes.text, {
            house: aiRes.house,
            planet: aiRes.planet,
            chartKey: aiRes.chartKey,
            source: 'gemini',
            model: aiRes.model,
          });
          return;
        }

        // User picked 'browser' voice explicitly: speak full answer with enhanced browser voice
        this.stopThinkingCue();
        this.speaking = true;
        this.speakBrowserChunks(splitIntoSpeechChunks(aiRes.text, 180, 150, this.lang), aiRes.text, currentSession, 'gemini');
        return;
      } catch (err) {
        if (currentSession !== this.sessionId || err.name === 'AbortError') return;
        const localRes = answerVoiceQuestion(clean, chart, this.lang);
        const notice = this.lang === 'hi'
          ? `[AI त्रुटि: ${err.message}]`
          : `[AI unavailable: ${err.message}]`;
        if (streamedText) {
          this.onStateChange({ status: 'error', message: notice });
          return;
        }
        if (localRes.isFullReading) {
          this.speakSegments(localRes.segments);
          this.onStateChange({ status: 'error', message: notice });
        } else {
          this.lastFullAnswer = localRes.text;
          this.speakFullWithBestVoice(localRes.text, {
            house: localRes.house,
            planet: localRes.planet,
            chartKey: localRes.chartKey,
            source: 'local',
          });
          this.onStateChange({ status: 'error', message: notice });
        }
        return;
      }
    }

    // No API key: instant full deterministic response
    this.onTranscript({ user: clean, agent: '' });
    const res = answerVoiceQuestion(clean, chart, this.lang);
    if (res.isFullReading) {
      this.speakSegments(res.segments);
    } else {
      this.lastFullAnswer = res.text;
      await this.speakFullWithBestVoice(res.text, {
        house: res.house,
        planet: res.planet,
        chartKey: res.chartKey,
        source: 'local',
      });
    }
  }

  startListening(chart) {
    if (!this.recognitionSupported) {
      this.onStateChange({
        status: 'unsupported',
        message: this.lang === 'hi'
          ? 'इस ब्राउज़र में माइक उपलब्ध नहीं है। नीचे प्रश्न लिखें या त्वरित प्रश्न चुनें।'
          : 'Voice recognition is not supported in this browser (try Chrome/Edge). Type your question below!',
      });
      return;
    }

    this.stop();
    this.unlockAudioContext();
    const rec = new this.RecClass();
    rec.lang = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    this.recognition = rec;

    let finalHeard = '';
    let lastInterim = '';
    let handled = false;

    const clearSilence = () => {
      if (this.micSilenceTimer) {
        clearTimeout(this.micSilenceTimer);
        this.micSilenceTimer = null;
      }
    };

    const finishWithSpeech = () => {
      if (handled) return;
      const heard = (finalHeard || lastInterim).trim();
      clearSilence();
      this.listening = false;
      if (heard) {
        handled = true;
        this.askText(heard, chart);
      } else if (!this.speaking) {
        this.onStateChange({ status: 'idle' });
      }
    };

    rec.onstart = () => {
      this.listening = true;
      this.onStateChange({ status: 'listening' });
      this.onTranscript({
        user: this.lang === 'hi' ? 'सुन रहा हूँ… अपना प्रश्न बोलें' : 'Listening… speak your question',
        agent: '',
      });
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalHeard += piece;
        else interim += piece;
      }
      if (interim.trim()) lastInterim = interim.trim();
      const display = (finalHeard || interim).trim();
      this.onTranscript({ user: display });

      // Fast 1.1s endpointing so Android Chrome stops waiting 3+ seconds after you finish speaking!
      clearSilence();
      if (display) {
        this.micSilenceTimer = setTimeout(() => {
          try { rec.stop(); } catch { /* ignore */ }
        }, 1100);
      }
    };

    rec.onerror = (event) => {
      clearSilence();
      this.listening = false;
      const err = event.error;
      const msg = err === 'not-allowed' || err === 'service-not-allowed'
        ? (this.lang === 'hi' ? 'माइक की अनुमति बंद है। ब्राउज़र सेटिंग में Microphone Allow करें।' : 'Microphone permission denied. Please allow microphone access.')
        : err === 'no-speech'
          ? (this.lang === 'hi' ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।' : 'No speech detected. Please try again.')
          : (this.lang === 'hi' ? 'आवाज़ पहचानने में समस्या आई। कृपया नीचे लिखकर पूछें।' : 'Speech error — try typing your question below.');
      this.onStateChange({ status: 'error', message: msg });
    };

    rec.onend = () => {
      finishWithSpeech();
    };

    try {
      rec.start();
    } catch {
      clearSilence();
      this.listening = false;
      this.onStateChange({
        status: 'error',
        message: this.lang === 'hi' ? 'माइक शुरू नहीं हो सका।' : 'Unable to start microphone.',
      });
    }
  }
}
