// Astrocgen — Vedic Astrologer (Acharya) AI, Full-Text Narration & Call-Style Human Voice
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

export const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Recommended)' },
  { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite Latest (Fast Backup)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Detailed)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
];

// Official Gemini Neural prebuilt voices ONLY (no browser voice fallback)
export const TTS_VOICES = [
  { id: 'Charon', label: 'Acharya — Charon (Deep, Calm, Wise · Recommended)' },
  { id: 'Sadaltager', label: 'Guru — Sadaltager (Scholarly & Warm)' },
  { id: 'Orus', label: 'Pandit — Orus (Steady & Clear Male)' },
  { id: 'Kore', label: 'Acharya — Kore (Warm & Dignified Female)' },
  { id: 'Sulafat', label: 'Vani — Sulafat (Gentle & Soothing Female)' },
];

// Official Gemini TTS routes & models in priority order:
// 1. Gemini 3.8 TTS via /v1beta/interactions (returns ready-to-play 24 kHz audio/wav)
// 2. Legacy Gemini TTS via /v1beta/models/{model}:generateContent (returns audio/L16 or audio/wav)
const TTS_TARGETS = [
  { route: 'interactions', model: 'gemini-3.8-flash-lite-tts' },
  { route: 'interactions', model: 'gemini-3.8-flash-tts' },
  { route: 'generateContent', model: 'gemini-3.1-flash-tts-preview' },
  { route: 'generateContent', model: 'gemini-2.5-flash-preview-tts' },
];

let cachedWorkingTtsTarget = null;

export function normalizeVoiceLang(lang) {
  if (lang === 'hi') return 'hi';
  if (lang === 'hinglish') return 'hinglish';
  return 'en';
}

// Exact warm call-style acknowledgment cues requested by the user
const THINKING_CUES = {
  hi: [
    'मैं आपकी कुण्डली देख रहा हूँ, कृपया करके थोड़ा समय दीजिए।',
  ],
  hinglish: [
    'Main aapki kundali dekh raha hoon, kripya karke thoda samay dijiye.',
  ],
  en: [
    'I am looking at your Kundali, please give me a little time.',
  ],
};

// In-memory cache of normal Gemini TTS thinking cue WAV blobs (key = `${lang}:${voice}:${cue}`)
const cueBlobCache = new Map();

function getThinkingCue(lang) {
  const mode = normalizeVoiceLang(lang);
  return THINKING_CUES[mode][0];
}

// Tiny valid silent WAV URI used strictly to unlock HTML5 <audio> inside user gestures on iOS/Android
const SILENT_WAV_DATA_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export function getAIConfig() {
  try {
    const raw = localStorage.getItem(AI_STORAGE_KEY);
    if (!raw) return { apiKey: '', model: DEFAULT_GEMINI_MODEL, ttsVoice: DEFAULT_TTS_VOICE };
    const parsed = JSON.parse(raw);
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model: GEMINI_MODELS.some((m) => m.id === parsed.model) ? parsed.model : DEFAULT_GEMINI_MODEL,
      ttsVoice: TTS_VOICES.some((v) => v.id === parsed.ttsVoice) ? parsed.ttsVoice : DEFAULT_TTS_VOICE,
    };
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL, ttsVoice: DEFAULT_TTS_VOICE };
  }
}

export function saveAIConfig({ apiKey, model, ttsVoice }) {
  const cleanKey = (apiKey || '').trim();
  const cleanModel = GEMINI_MODELS.some((m) => m.id === model) ? model : DEFAULT_GEMINI_MODEL;
  const cleanVoice = TTS_VOICES.some((v) => v.id === ttsVoice) ? ttsVoice : DEFAULT_TTS_VOICE;
  const cfg = { apiKey: cleanKey, model: cleanModel, ttsVoice: cleanVoice };
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(cfg));
  cachedWorkingTtsTarget = null;
  return cfg;
}

export function clearAIConfig() {
  localStorage.removeItem(AI_STORAGE_KEY);
  cachedWorkingTtsTarget = null;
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

// ==================== Normal Gemini WAV Audio Helpers ====================
function parseSampleRate(mimeType = '') {
  const m = String(mimeType || '').match(/rate=(\d+)/i);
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

function stripRiffHeaderIfPresent(bytes) {
  if (!hasRiffHeader(bytes)) return bytes;
  // Find "data" subchunk safely instead of blindly assuming 44 bytes
  for (let i = 12; i <= Math.min(bytes.length - 8, 256); i++) {
    if (bytes[i] === 0x64 && bytes[i + 1] === 0x61 && bytes[i + 2] === 0x74 && bytes[i + 3] === 0x61) {
      return bytes.subarray(i + 8);
    }
  }
  return bytes.subarray(44);
}

function mergeUint8Arrays(arrays) {
  if (!arrays.length) return new Uint8Array(0);
  if (arrays.length === 1) return arrays[0];
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

function wrapPcm16AsWavBlob(pcmBytes, sampleRate = 24000) {
  const pcmLen = pcmBytes.length;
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
  view.setUint16(20, 1, true); // Standard Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmLen, true);
  new Uint8Array(buffer, 44).set(pcmBytes);
  return new Blob([buffer], { type: 'audio/wav' });
}

function buildNormalWavBlob(bytes, mimeType = 'audio/wav') {
  if (!bytes || !bytes.length) return null;
  if (hasRiffHeader(bytes)) return new Blob([bytes], { type: 'audio/wav' });
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('wav')) return new Blob([bytes], { type: 'audio/wav' });
  return wrapPcm16AsWavBlob(bytes, parseSampleRate(mimeType));
}

/**
 * Gapless real-time Web Audio scheduler for 24 kHz mono signed Int16 LE PCM streams.
 * - Handles odd-byte carryover across SSE boundaries (zero static/clicks).
 * - Strips accidental WAV header on packet #1.
 * - Tracks all active AudioBufferSourceNodes for instant 0ms stop().
 */
class RealtimePcmPlayer {
  constructor(audioCtx) {
    this.ctx = audioCtx;
    this.nextStartTime = 0;
    this.activeSources = new Set();
    this.pendingOddByte = null;
    this.startedAny = false;
    this.firstChunkOfStream = true;
    this.stopped = false;
  }

  prepareNewStream(leadInSec = 0.06) {
    this.pendingOddByte = null;
    this.firstChunkOfStream = true;
    if (!this.startedAny && this.ctx) {
      this.nextStartTime = Math.max(this.ctx.currentTime + leadInSec, 0);
    }
  }

  pushPcm(rawBytes, sampleRate = 24000, { onFirstAudio, leadInSec = 0.22 } = {}) {
    if (this.stopped || !this.ctx || !rawBytes || !rawBytes.length) return;
    let bytes = rawBytes;
    if (this.firstChunkOfStream) {
      this.firstChunkOfStream = false;
      bytes = stripRiffHeaderIfPresent(bytes);
    }
    if (!bytes.length) return;

    // Maintain strict 2-byte alignment for Int16 LE samples across SSE chunk splits
    let aligned = bytes;
    if (this.pendingOddByte !== null) {
      aligned = new Uint8Array(1 + bytes.length);
      aligned[0] = this.pendingOddByte;
      aligned.set(bytes, 1);
      this.pendingOddByte = null;
    }
    if (aligned.length % 2 === 1) {
      this.pendingOddByte = aligned[aligned.length - 1];
      aligned = aligned.subarray(0, aligned.length - 1);
    }
    const sampleCount = aligned.length >> 1;
    if (sampleCount <= 0) return;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume?.().catch(() => {});
    }

    const floats = new Float32Array(sampleCount);
    const view = new DataView(aligned.buffer, aligned.byteOffset, aligned.byteLength);
    for (let i = 0; i < sampleCount; i++) {
      floats[i] = view.getInt16(i * 2, true) / 32768;
    }

    const buffer = this.ctx.createBuffer(1, sampleCount, sampleRate || 24000);
    buffer.getChannelData(0).set(floats);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);

    const minStart = this.ctx.currentTime + (this.startedAny ? 0.025 : leadInSec);
    if (this.nextStartTime < minStart) this.nextStartTime = minStart;

    const startAt = this.nextStartTime;
    this.nextStartTime += buffer.duration;
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
    };

    try {
      src.start(startAt);
      if (!this.startedAny) {
        this.startedAny = true;
        onFirstAudio?.();
      }
    } catch {
      this.activeSources.delete(src);
    }
  }

  getRemainingSeconds() {
    if (!this.ctx || !this.startedAny) return 0;
    return Math.max(0, this.nextStartTime - this.ctx.currentTime);
  }

  async waitUntilDrained() {
    while (!this.stopped) {
      const rem = this.getRemainingSeconds();
      if (rem <= 0.03 && this.activeSources.size === 0) break;
      await new Promise((r) => setTimeout(r, Math.min(250, Math.max(25, Math.ceil(rem * 1000) + 15))));
    }
  }

  stop() {
    this.stopped = true;
    this.pendingOddByte = null;
    for (const src of this.activeSources) {
      try { src.stop(0); } catch { /* ignore */ }
      try { src.disconnect(); } catch { /* ignore */ }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.startedAny = false;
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

function splitIntoSpeechChunks(fullText, maxLen = 280, firstMaxLen = 160, lang = 'en') {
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
        if (piece.length > maxLen) {
          let rest = piece;
          while (rest.length > maxLen) {
            let cut = rest.lastIndexOf(' ', maxLen);
            if (cut < 40) cut = maxLen;
            chunks.push(rest.slice(0, cut).trim());
            rest = rest.slice(cut).trim();
          }
          buf = rest;
        } else {
          buf = piece;
        }
      }
    }
    if (buf) chunks.push(buf);
  }
  return chunks.length ? chunks : [sanitizeForSpeech(fullText, lang)].filter(Boolean);
}

function getSpeechStyleDescription(lang) {
  const mode = normalizeVoiceLang(lang);
  if (mode === 'hi') {
    return 'warm, friendly, natural everyday Indian Hindi speaker talking calmly on a phone call, simple clear pronunciation';
  }
  if (mode === 'hinglish') {
    return 'warm, friendly, modern young Indian speaker talking naturally on a call in everyday Hinglish (smooth mix of Hindi and English in a real Indian accent)';
  }
  return 'warm, friendly, natural everyday Indian English speaker talking calmly and clearly on a phone call';
}

function getOrderedTtsTargets() {
  if (!cachedWorkingTtsTarget) return [...TTS_TARGETS];
  return [
    cachedWorkingTtsTarget,
    ...TTS_TARGETS.filter((t) => !(t.route === cachedWorkingTtsTarget.route && t.model === cachedWorkingTtsTarget.model)),
  ];
}

function sleepMs(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}

function extractInteractionsAudio(data) {
  const direct = data?.output_audio;
  if (direct?.data) {
    return { bytes: base64ToUint8(direct.data), mimeType: direct.mime_type || direct.mimeType || 'audio/wav' };
  }
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  const audioItems = [];
  for (const step of steps) {
    if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const item of step.content) {
      if (item?.type === 'audio' && item.data) audioItems.push(item);
    }
  }
  if (!audioItems.length) return null;
  const last = audioItems[audioItems.length - 1];
  return {
    bytes: base64ToUint8(last.data),
    mimeType: last.mime_type || last.mimeType || 'audio/wav',
  };
}

function extractGenerateContentAudio(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const audioParts = parts.filter((p) => p?.inlineData?.data);
  if (!audioParts.length) return null;
  const mimeType = audioParts[0].inlineData.mimeType || 'audio/L16;rate=24000';
  const byteArrays = audioParts.map((p) => base64ToUint8(p.inlineData.data));
  return { bytes: mergeUint8Arrays(byteArrays), mimeType };
}

function buildTargetPayload(target, cleanText, lang, voiceName, stream = false) {
  const styleDesc = getSpeechStyleDescription(lang);
  const mode = normalizeVoiceLang(lang);
  if (target.route === 'interactions') {
    const body = {
      model: target.model,
      input: [{
        type: 'user_input',
        content: [{
          type: 'text',
          text: cleanText,
          annotations: [{
            type: 'speech_metadata',
            style: styleDesc,
          }],
        }],
      }],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [{ voice: voiceName }],
      },
    };
    if (stream) body.stream = true;
    return body;
  }

  const director = mode === 'hi'
    ? `Read warmly in a natural everyday human Indian Hindi voice without extra words:\n\n${cleanText}`
    : mode === 'hinglish'
      ? `Read warmly in a natural modern Indian Hinglish voice (Hindi-English mix) without extra words:\n\n${cleanText}`
      : `Read warmly in a natural everyday human Indian English voice without extra words:\n\n${cleanText}`;
  return {
    contents: [{ role: 'user', parts: [{ text: director }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  };
}

function extractAudioPacketsFromSsePayload(payload, route) {
  const out = [];
  if (!payload || typeof payload !== 'object') return out;
  if (route === 'interactions') {
    const d = payload.delta;
    if (payload.event_type === 'step.delta' && d?.type === 'audio' && d.data) {
      out.push({ data: d.data, mimeType: d.mime_type || d.mimeType || 'audio/l16;rate=24000' });
    } else if (d?.type === 'audio' && d.data) {
      out.push({ data: d.data, mimeType: d.mime_type || d.mimeType || 'audio/l16;rate=24000' });
    } else if (payload.output_audio?.data) {
      out.push({ data: payload.output_audio.data, mimeType: payload.output_audio.mime_type || 'audio/wav' });
    }
    return out;
  }
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  for (const p of parts) {
    if (p?.inlineData?.data) {
      out.push({ data: p.inlineData.data, mimeType: p.inlineData.mimeType || 'audio/L16;rate=24000' });
    }
  }
  return out;
}

/**
 * Streams raw 24 kHz PCM audio in REAL TIME using SSE with a 20s idle-reset watchdog
 * (NO wall-clock timeout — never cuts off long responses while bytes keep flowing!).
 */
async function streamSingleTtsTarget(target, cleanText, lang, voiceName, apiKey, signal, onPcmChunk) {
  const url = target.route === 'interactions'
    ? 'https://generativelanguage.googleapis.com/v1beta/interactions'
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(target.model)}:streamGenerateContent?alt=sse`;
  const body = buildTargetPayload(target, cleanText, lang, voiceName, true);

  const localAbort = new AbortController();
  let idleTimer = setTimeout(() => localAbort.abort(), 20000);
  const bumpIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => localAbort.abort(), 20000);
  };
  const onParentAbort = () => localAbort.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  let emittedBytes = 0;
  let lastSampleRate = 24000;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: localAbort.signal,
    });

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errData = await res.json();
        msg = errData?.error?.message || msg;
      } catch { /* ignore */ }
      throw Object.assign(new Error(`${target.model}: ${msg}`), { status: res.status });
    }

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    // Handle unary JSON response transparently if server ignores stream=true
    if (!ctype.includes('text/event-stream') && !res.body) {
      const data = await res.json();
      const extracted = target.route === 'interactions'
        ? extractInteractionsAudio(data)
        : extractGenerateContentAudio(data);
      if (!extracted) throw new Error(`${target.model}: No audio returned`);
      const pcm = stripRiffHeaderIfPresent(extracted.bytes);
      const sr = parseSampleRate(extracted.mimeType);
      lastSampleRate = sr;
      emittedBytes += pcm.length;
      onPcmChunk(pcm, sr);
      return { ok: true, emittedBytes, sampleRate: sr, model: target.model, route: target.route, streaming: false };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let nonSseText = '';
    let sawSseData = false;

    const processLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) {
        if (!sawSseData && line) nonSseText += line;
        return;
      }
      sawSseData = true;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') return;
      let payload;
      try {
        payload = JSON.parse(dataStr);
      } catch {
        return;
      }
      if (payload?.error?.message) {
        throw Object.assign(new Error(`${target.model}: ${payload.error.message}`), { status: payload.error.code || 500 });
      }
      const packets = extractAudioPacketsFromSsePayload(payload, target.route);
      for (const pkt of packets) {
        const bytes = base64ToUint8(pkt.data);
        const sr = parseSampleRate(pkt.mimeType);
        lastSampleRate = sr;
        if (bytes.length) {
          emittedBytes += bytes.length;
          onPcmChunk(bytes, sr);
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bumpIdle();
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) processLine(line);
    }
    buffer += decoder.decode();
    if (buffer.trim()) processLine(buffer);

    // If the server returned plain JSON instead of SSE lines
    if (!sawSseData && emittedBytes === 0 && nonSseText.trim()) {
      try {
        const data = JSON.parse(nonSseText);
        const extracted = target.route === 'interactions'
          ? extractInteractionsAudio(data)
          : extractGenerateContentAudio(data);
        if (extracted) {
          const pcm = stripRiffHeaderIfPresent(extracted.bytes);
          const sr = parseSampleRate(extracted.mimeType);
          lastSampleRate = sr;
          emittedBytes += pcm.length;
          onPcmChunk(pcm, sr);
        }
      } catch { /* ignore */ }
    }

    if (emittedBytes === 0) throw new Error(`${target.model}: No audio streamed`);
    return { ok: true, emittedBytes, sampleRate: lastSampleRate, model: target.model, route: target.route, streaming: true };
  } catch (err) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (err.name === 'AbortError') {
      throw Object.assign(new Error(`${target.model}: Audio stream stalled`), { status: 504, emittedBytes });
    }
    err.emittedBytes = emittedBytes;
    throw err;
  } finally {
    clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function callSingleTtsTarget(target, cleanText, lang, voiceName, apiKey, signal) {
  const url = target.route === 'interactions'
    ? 'https://generativelanguage.googleapis.com/v1beta/interactions'
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(target.model)}:generateContent`;
  const body = buildTargetPayload(target, cleanText, lang, voiceName, false);
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errData = await res.json();
      msg = errData?.error?.message || msg;
    } catch { /* ignore */ }
    throw Object.assign(new Error(`${target.model}: ${msg}`), { status: res.status });
  }
  const data = await res.json();
  const extracted = target.route === 'interactions'
    ? extractInteractionsAudio(data)
    : extractGenerateContentAudio(data);
  if (!extracted) throw new Error(`${target.model}: No audio returned`);
  const blob = buildNormalWavBlob(extracted.bytes, extracted.mimeType);
  if (!blob) throw new Error(`${target.model}: Invalid WAV audio bytes`);
  return {
    ok: true,
    blob,
    pcmBytes: stripRiffHeaderIfPresent(extracted.bytes),
    sampleRate: parseSampleRate(extracted.mimeType),
    mimeType: 'audio/wav',
    model: target.model,
    route: target.route,
  };
}

/**
 * Real-time Gemini TTS streamer (SSE raw 24 kHz PCM first, automatic unary WAV fallback if needed).
 * Never falls back to browser speechSynthesis. Caches winning route/model for instant subsequent chunks.
 */
async function streamTtsChunk(text, lang, cfg, signal, onPcmChunk, { maxRetries = 1 } = {}) {
  const voiceName = TTS_VOICES.some((v) => v.id === cfg.ttsVoice) ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
  const cleanText = sanitizeForSpeech(text, lang);
  if (!cleanText) return { ok: true, emittedBytes: 0, sampleRate: 24000, model: '' };
  if (!cfg.apiKey) throw new Error('Gemini API key required for Gemini TTS.');

  let lastErr = null;
  for (let retry = 0; retry <= maxRetries; retry++) {
    if (retry > 0) await sleepMs(350 * retry, signal);

    for (const target of getOrderedTtsTargets()) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        const res = await streamSingleTtsTarget(target, cleanText, lang, voiceName, cfg.apiKey, signal, onPcmChunk);
        cachedWorkingTtsTarget = target;
        return res;
      } catch (err) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        lastErr = err;
        // Stop immediately if auth fails OR if audio already started playing (never duplicate mid-sentence!)
        if (err.status === 401 || err.status === 403 || (err.emittedBytes || 0) > 0) throw err;

        // If SSE streaming rejected with 400/404/405/501 on this model, try unary once right away
        if ([400, 404, 405, 501].includes(err.status)) {
          try {
            const unary = await callSingleTtsTarget(target, cleanText, lang, voiceName, cfg.apiKey, signal);
            if (unary?.pcmBytes?.length) {
              cachedWorkingTtsTarget = target;
              onPcmChunk(unary.pcmBytes, unary.sampleRate || 24000);
              return { ok: true, emittedBytes: unary.pcmBytes.length, sampleRate: unary.sampleRate || 24000, model: target.model, route: target.route };
            }
          } catch (uErr) {
            if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
            lastErr = uErr;
            if (uErr.status === 401 || uErr.status === 403) throw uErr;
          }
        }
      }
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
  const { onDelta, onSentenceReady, onReset, signal } = callbacks;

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

  // Track completed sentences for real-time SSE PCM streaming — zero chunk limit!
  let emittedOffset = 0;
  let sentenceCount = 0;
  const flushSentences = (visibleText, isFinal = false) => {
    if (isFinal) {
      const remaining = visibleText.slice(emittedOffset);
      if (remaining.trim()) {
        emittedOffset = visibleText.length;
        const tailChunks = splitIntoSpeechChunks(remaining.trim(), 260, sentenceCount === 0 ? 150 : 260, mode);
        for (const chunk of tailChunks) {
          onSentenceReady?.(chunk, sentenceCount++, true);
        }
      }
      return;
    }

    // First chunk emits ASAP (~35–150 chars) for near-instant TTFA; steady chunks ~100–260 chars for smooth prosody
    while (true) {
      const remaining = visibleText.slice(emittedOffset);
      const minLen = sentenceCount === 0 ? 35 : 100;
      const hardMax = sentenceCount === 0 ? 150 : 260;
      if (remaining.length < minLen) break;

      const match = remaining.match(/^([\s\S]*?[.।!?](?:\s+|$))/);
      if (match && match[1].trim().length >= minLen && match[1].length <= hardMax) {
        const piece = match[1].trim();
        emittedOffset += match[1].length;
        onSentenceReady?.(piece, sentenceCount++, false);
        continue;
      }
      if (remaining.length >= hardMax) {
        const cut = remaining.lastIndexOf(' ', hardMax - 15);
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

  for (let ci = 0; ci < candidates.length; ci++) {
    const model = candidates[ci];
    const localAbort = new AbortController();
    // Idle timeout resets on every streamed chunk so long unlimited answers never time out mid-way
    let idleTimer = setTimeout(() => localAbort.abort(), 30000);
    const bumpIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => localAbort.abort(), 30000);
    };
    const onParentAbort = () => localAbort.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    if (ci > 0) onReset?.();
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

// ==================== Real-Time Pure Gemini TTS Streaming Controller ====================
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
    this.history = [];
    this.lastFullAnswer = '';
    this.audioCtx = null;
    this.activePlayer = null;
    this.sharedAudio = null;
    this.activeBlobUrl = null;
    this.audioCleanupFn = null;
    this.cueAbort = null;
    this.ttsAbort = null;
    this.micSilenceTimer = null;
    this.pendingTimers = new Set();
    this._warmingKey = null;

    const Rec = typeof window !== 'undefined'
      ? (window.SpeechRecognition || window.webkitSpeechRecognition)
      : null;
    this.recognitionSupported = Boolean(Rec);
    this.RecClass = Rec;
  }

  ensureAudioContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      try {
        this.audioCtx = new AudioCtx({ sampleRate: 24000 });
      } catch {
        try { this.audioCtx = new AudioCtx(); } catch { return null; }
      }
    }
    return this.audioCtx;
  }

  ensureAudioElement() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.sharedAudio) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.playsInline = true;
      audio.setAttribute?.('playsinline', '');
      this.sharedAudio = audio;
    }
    return this.sharedAudio;
  }

  /**
   * Call synchronously inside click/submit/mic handlers so Android Chrome, iOS Safari,
   * and Bluetooth speakers unlock BOTH Web Audio and HTML5 <audio> for the whole turn.
   */
  unlockAudio() {
    const ctx = this.ensureAudioContext();
    if (ctx) {
      try {
        if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch { /* ignore unlock failures */ }
    }
    const audio = this.ensureAudioElement();
    if (audio) {
      try {
        audio.src = SILENT_WAV_DATA_URI;
        audio.volume = 1;
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore unlock failures */ }
    }
  }

  waitDelay(ms, activeSession) {
    if (!ms || ms <= 0) return Promise.resolve(activeSession === this.sessionId);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingTimers.delete(timer);
        resolve(activeSession === this.sessionId);
      }, ms);
      this.pendingTimers.add(timer);
    });
  }

  clearPendingTimers() {
    for (const timer of this.pendingTimers) clearTimeout(timer);
    this.pendingTimers.clear();
  }

  releaseActiveBlobUrl() {
    if (this.activeBlobUrl) {
      try { URL.revokeObjectURL(this.activeBlobUrl); } catch { /* ignore */ }
      this.activeBlobUrl = null;
    }
  }

  resetHistory() {
    this.history = [];
    this.lastFullAnswer = '';
  }

  setLanguage(lang) {
    this.lang = normalizeVoiceLang(lang);
  }

  getCueCacheKey(mode, cfg, text) {
    const voiceName = TTS_VOICES.some((v) => v.id === cfg.ttsVoice) ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
    return `${mode}:${voiceName}:${text}`;
  }

  /**
   * Silently pre-warms the short Gemini TTS thinking cue PCM bytes so turn #1 plays in 0ms!
   */
  warmUpThinkingCue() {
    const cfg = getAIConfig();
    if (!cfg.apiKey) return;
    const mode = normalizeVoiceLang(this.lang);
    const text = getThinkingCue(mode);
    const cacheKey = this.getCueCacheKey(mode, cfg, text);
    if (cueBlobCache.has(cacheKey) || this._warmingKey === cacheKey) return;
    this._warmingKey = cacheKey;
    const dummy = new AbortController();
    const parts = [];
    let sr = 24000;
    streamTtsChunk(text, mode, cfg, dummy.signal, (bytes, sampleRate) => {
      if (bytes?.length) parts.push(new Uint8Array(bytes));
      if (sampleRate) sr = sampleRate;
    }, { maxRetries: 0 })
      .then((res) => {
        if (parts.length) {
          cueBlobCache.set(cacheKey, {
            pcmBytes: mergeUint8Arrays(parts),
            sampleRate: res?.sampleRate || sr,
            model: res?.model || '',
          });
        }
      })
      .catch(() => { /* ignore warmup failures */ })
      .finally(() => {
        if (this._warmingKey === cacheKey) this._warmingKey = null;
      });
  }

  cleanupAudio() {
    this.clearPendingTimers();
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
    if (this.activePlayer) {
      this.activePlayer.stop();
      this.activePlayer = null;
    }
    if (this.audioCleanupFn) {
      const fn = this.audioCleanupFn;
      this.audioCleanupFn = null;
      fn('aborted');
    }
    if (this.sharedAudio) {
      try {
        this.sharedAudio.pause();
        this.sharedAudio.removeAttribute?.('src');
      } catch { /* ignore */ }
    }
    this.releaseActiveBlobUrl();
  }

  stop() {
    this.sessionId += 1;
    this.cleanupAudio();
    if (this.listening && this.recognition) {
      try { this.recognition.abort(); } catch { /* ignore */ }
      this.listening = false;
    }
    this.speaking = false;
    this.onHighlight({ house: null, planet: null, chartKey: 'd1' });
    this.onStateChange({ status: 'idle' });
  }

  getNoKeyMessage() {
    if (this.lang === 'hi') return 'Gemini TTS आवाज़ के लिए कृपया AI Key जोड़ें।';
    if (this.lang === 'hinglish') return 'Gemini TTS voice ke liye kripya AI Key add karein.';
    return 'Please add your Gemini API key to enable Gemini TTS voice.';
  }

  /**
   * HTML5 WAV fallback player (only used if Web Audio AudioContext is unavailable in a browser).
   */
  async playBlob(blob, activeSession, { leadInMs = 0 } = {}) {
    if (!blob) return 'error';
    if (activeSession !== this.sessionId) return 'aborted';
    if (leadInMs > 0) {
      const ok = await this.waitDelay(leadInMs, activeSession);
      if (!ok) return 'aborted';
    }
    const audio = this.ensureAudioElement();
    if (!audio) return 'error';
    if (this.audioCleanupFn) {
      const prev = this.audioCleanupFn;
      this.audioCleanupFn = null;
      prev('aborted');
    }
    this.releaseActiveBlobUrl();
    const url = URL.createObjectURL(blob);
    this.activeBlobUrl = url;

    return new Promise((resolve) => {
      let settled = false;
      let watchdog = null;
      const finish = (outcome) => {
        if (settled) return;
        settled = true;
        if (watchdog) { clearTimeout(watchdog); watchdog = null; }
        audio.removeEventListener('ended', onEnded);
        audio.removeEventListener('error', onError);
        audio.removeEventListener('loadedmetadata', onMeta);
        if (this.audioCleanupFn === finish) this.audioCleanupFn = null;
        if (this.activeBlobUrl === url) this.releaseActiveBlobUrl();
        resolve(outcome);
      };
      const onEnded = () => finish('ended');
      const onError = () => finish('error');
      const onMeta = () => {
        if (settled) return;
        if (watchdog) clearTimeout(watchdog);
        const durMs = Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.ceil(audio.duration * 1000) + 10000
          : 60000;
        watchdog = setTimeout(() => finish('error'), durMs);
      };
      this.audioCleanupFn = finish;
      audio.addEventListener('ended', onEnded, { once: true });
      audio.addEventListener('error', onError, { once: true });
      audio.addEventListener('loadedmetadata', onMeta, { once: true });
      watchdog = setTimeout(() => finish('error'), 60000);
      try {
        audio.src = url;
        audio.load?.();
        audio.volume = 1;
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => finish('error'));
      } catch {
        finish('error');
      }
    });
  }

  /**
   * Step 1: Plays the FULL acknowledgment cue in REAL TIME via Gemini TTS (0ms when cached!).
   * Returns { outcome: 'ended' | 'error' | 'aborted', error?: Error }.
   */
  async playThinkingCueFull(text, cfg, activeSession) {
    const mode = normalizeVoiceLang(this.lang);
    const cacheKey = this.getCueCacheKey(mode, cfg, text);
    const cached = cueBlobCache.get(cacheKey);
    const ctx = this.ensureAudioContext();

    if (cached?.pcmBytes?.length) {
      this.speaking = true;
      this.onStateChange({ status: 'speaking', source: 'gemini-tts', voiceName: cfg.ttsVoice, model: cached.model || '' });
      if (ctx) {
        const player = new RealtimePcmPlayer(ctx);
        this.activePlayer = player;
        player.prepareNewStream(0.22);
        player.pushPcm(cached.pcmBytes, cached.sampleRate || 24000, { leadInSec: 0.22 });
        await player.waitUntilDrained();
        if (this.activePlayer === player) this.activePlayer = null;
        return { outcome: activeSession === this.sessionId ? 'ended' : 'aborted' };
      }
      const out = await this.playBlob(wrapPcm16AsWavBlob(cached.pcmBytes, cached.sampleRate || 24000), activeSession, { leadInMs: 220 });
      return { outcome: out };
    }

    const cueAbort = new AbortController();
    this.cueAbort = cueAbort;
    const collected = [];
    let lastSr = 24000;

    if (ctx) {
      const player = new RealtimePcmPlayer(ctx);
      this.activePlayer = player;
      player.prepareNewStream(0.22);
      try {
        const res = await streamTtsChunk(text, mode, cfg, cueAbort.signal, (bytes, sr) => {
          if (activeSession !== this.sessionId) return;
          if (bytes?.length) collected.push(new Uint8Array(bytes));
          if (sr) lastSr = sr;
          player.pushPcm(bytes, sr || 24000, {
            leadInSec: 0.22,
            onFirstAudio: () => {
              if (activeSession !== this.sessionId) return;
              this.speaking = true;
              this.onStateChange({ status: 'speaking', source: 'gemini-tts', voiceName: cfg.ttsVoice });
            },
          });
        }, { maxRetries: 0 });
        if (activeSession !== this.sessionId) return { outcome: 'aborted' };
        if (collected.length) {
          cueBlobCache.set(cacheKey, {
            pcmBytes: mergeUint8Arrays(collected),
            sampleRate: res?.sampleRate || lastSr,
            model: res?.model || '',
          });
        }
        await player.waitUntilDrained();
        if (this.activePlayer === player) this.activePlayer = null;
        return { outcome: activeSession === this.sessionId ? 'ended' : 'aborted' };
      } catch (err) {
        if (this.activePlayer === player) { player.stop(); this.activePlayer = null; }
        if (err.name === 'AbortError' || activeSession !== this.sessionId) return { outcome: 'aborted' };
        return { outcome: 'error', error: err };
      } finally {
        if (this.cueAbort === cueAbort) this.cueAbort = null;
      }
    }

    // No AudioContext fallback
    try {
      const res = await streamTtsChunk(text, mode, cfg, cueAbort.signal, (bytes, sr) => {
        if (bytes?.length) collected.push(new Uint8Array(bytes));
        if (sr) lastSr = sr;
      }, { maxRetries: 0 });
      if (activeSession !== this.sessionId) return { outcome: 'aborted' };
      const merged = mergeUint8Arrays(collected);
      if (!merged.length) return { outcome: 'error', error: new Error('Gemini TTS returned empty audio.') };
      cueBlobCache.set(cacheKey, { pcmBytes: merged, sampleRate: res?.sampleRate || lastSr, model: res?.model || '' });
      this.speaking = true;
      this.onStateChange({ status: 'speaking', source: 'gemini-tts', voiceName: cfg.ttsVoice, model: res?.model || '' });
      const out = await this.playBlob(wrapPcm16AsWavBlob(merged, res?.sampleRate || lastSr), activeSession, { leadInMs: 220 });
      return { outcome: out };
    } catch (err) {
      if (err.name === 'AbortError' || activeSession !== this.sessionId) return { outcome: 'aborted' };
      return { outcome: 'error', error: err };
    } finally {
      if (this.cueAbort === cueAbort) this.cueAbort = null;
    }
  }

  /**
   * Streams ALL chunks seamlessly into a single gapless RealtimePcmPlayer.
   * Each chunk streams live over SSE AND the next chunk begins streaming the instant
   * the previous SSE stream completes (while Web Audio is still playing buffered seconds!).
   * Zero gaps, zero wall-clock timeouts, zero browser voice fallback!
   */
  async streamChunkSequence({ getChunkAt, waitForMore, isDone, onResetRef }, cfg, activeSession, opts = {}) {
    const {
      firstLeadInSec = 0.22,
      displayText = null,
      prebuffer0 = null,
      ttsAbortCtrl = null,
    } = opts;

    if (!cfg.apiKey) {
      this.onStateChange({ status: 'error', message: this.getNoKeyMessage() });
      return 'error';
    }

    const abortCtrl = ttsAbortCtrl || new AbortController();
    if (!ttsAbortCtrl) this.ttsAbort = abortCtrl;

    const ctx = this.ensureAudioContext();
    const player = ctx ? new RealtimePcmPlayer(ctx) : null;
    if (player) {
      this.activePlayer = player;
      player.prepareNewStream(firstLeadInSec);
    }

    let idx = 0;
    let startedAny = false;

    const markSpeaking = (model = '') => {
      if (!startedAny) {
        startedAny = true;
        this.speaking = true;
        this.onStateChange({
          status: 'speaking',
          source: 'gemini-tts',
          voiceName: cfg.ttsVoice,
          model,
        });
        if (displayText !== null) this.onTranscript({ agent: displayText });
      }
    };

    try {
      while (activeSession === this.sessionId) {
        if (onResetRef?.consumeReset()) {
          idx = 0;
        }

        const chunk = getChunkAt(idx);
        if (!chunk) {
          if (isDone()) break;
          const woke = await waitForMore();
          if (!woke || activeSession !== this.sessionId) return 'aborted';
          continue;
        }

        if (!startedAny && !prebuffer0) {
          this.onStateChange({
            status: 'synthesizing',
            message: this.lang === 'hi'
              ? `रीयल-टाइम आवाज़ शुरू हो रही है (${cfg.ttsVoice})…`
              : `Streaming real-time voice (${cfg.ttsVoice})…`,
          });
        }

        if (player) {
          player.prepareNewStream(startedAny ? 0.03 : firstLeadInSec);

          // Fast path for chunk 0 already pre-buffered in parallel while the cue spoke!
          if (idx === 0 && prebuffer0 && !prebuffer0.invalidated) {
            prebuffer0.attach((bytes, sr) => {
              if (activeSession !== this.sessionId) return;
              player.pushPcm(bytes, sr || 24000, {
                leadInSec: firstLeadInSec,
                onFirstAudio: () => markSpeaking(prebuffer0.model || ''),
              });
            });
            const p0Res = await prebuffer0.promise;
            if (activeSession !== this.sessionId) return 'aborted';
            if (p0Res?.error && !player.startedAny) {
              throw p0Res.error;
            }
            if (p0Res?.model) markSpeaking(p0Res.model);
            idx += 1;
            continue;
          }

          // Stream chunk directly into Web Audio in REAL TIME (0ms waiting for full chunk!)
          const res = await streamTtsChunk(chunk, this.lang, cfg, abortCtrl.signal, (bytes, sr) => {
            if (activeSession !== this.sessionId) return;
            player.pushPcm(bytes, sr || 24000, {
              leadInSec: startedAny ? 0.03 : firstLeadInSec,
              onFirstAudio: () => markSpeaking(''),
            });
          }, { maxRetries: 1 });
          if (activeSession !== this.sessionId) return 'aborted';
          if (res?.model) markSpeaking(res.model);
          idx += 1;
          continue;
        }

        // Rare no-AudioContext fallback: collect raw PCM into WAV Blob and play sequentially
        const parts = [];
        let sr = 24000;
        const res = await streamTtsChunk(chunk, this.lang, cfg, abortCtrl.signal, (bytes, sampleRate) => {
          if (bytes?.length) parts.push(new Uint8Array(bytes));
          if (sampleRate) sr = sampleRate;
        }, { maxRetries: 1 });
        if (activeSession !== this.sessionId) return 'aborted';
        const merged = mergeUint8Arrays(parts);
        if (!merged.length) throw new Error('Gemini TTS returned empty audio.');
        markSpeaking(res?.model || '');
        const outcome = await this.playBlob(wrapPcm16AsWavBlob(merged, res?.sampleRate || sr), activeSession, {
          leadInMs: idx === 0 ? Math.round(firstLeadInSec * 1000) : 40,
        });
        if (activeSession !== this.sessionId || outcome === 'aborted') return 'aborted';
        if (outcome !== 'ended') {
          throw new Error(this.lang === 'hi'
            ? 'ऑडियो प्लेबैक ब्राउज़र द्वारा रोक दिया गया।'
            : 'Audio playback blocked by browser.');
        }
        idx += 1;
      }

      if (player && player.startedAny) {
        await player.waitUntilDrained();
      }
      return activeSession === this.sessionId ? 'ended' : 'aborted';
    } catch (err) {
      if (err.name === 'AbortError' || activeSession !== this.sessionId) return 'aborted';
      const reason = String(err?.message || 'Gemini TTS failed').replace(/\s+/g, ' ').trim();
      this.onStateChange({ status: 'error', message: `Gemini TTS error: ${reason}` });
      return 'error';
    } finally {
      if (player && this.activePlayer === player) {
        this.activePlayer = null;
      }
    }
  }

  /**
   * Streams any complete text string immediately in REAL TIME using Gemini TTS only.
   */
  async speakFullWithBestVoice(fullText, { house = null, planet = null, chartKey = 'd1' } = {}) {
    const activeSession = this.sessionId;
    this.cleanupAudio();
    this.speaking = true;
    this.onTranscript({ agent: fullText });
    if (house !== null || planet !== null) {
      this.onHighlight({ house, planet, chartKey });
    }

    const cfg = getAIConfig();
    if (!cfg.apiKey) {
      this.speaking = false;
      this.onStateChange({ status: 'error', message: this.getNoKeyMessage() });
      return;
    }

    const chunks = splitIntoSpeechChunks(fullText, 260, 150, this.lang);
    const out = await this.streamChunkSequence(
      {
        getChunkAt: (i) => chunks[i] || null,
        waitForMore: () => Promise.resolve(false),
        isDone: () => true,
      },
      cfg,
      activeSession,
      { firstLeadInSec: 0.22, displayText: fullText }
    );

    if (activeSession === this.sessionId) {
      this.cleanupAudio();
      this.speaking = false;
      if (out !== 'error') this.onStateChange({ status: 'idle' });
    }
  }

  speakFullLastAnswer() {
    if (!this.lastFullAnswer) return;
    this.stop();
    this.unlockAudio();
    this.speakFullWithBestVoice(this.lastFullAnswer, {});
  }

  async speakSegments(segments) {
    this.stop();
    this.unlockAudio();
    if (!segments || !segments.length) return;
    const fullCombined = segments.map((s) => s.text).join('\n\n');
    this.lastFullAnswer = fullCombined;
    await this.speakFullWithBestVoice(fullCombined, {
      house: segments[0].house ?? null,
      planet: segments[0].planet ?? null,
      chartKey: segments[0].chartKey || 'd1',
    });
  }

  readKundali(chart) {
    if (!chart) return;
    this.speakSegments(buildFullReadingSegments(chart, this.lang));
  }

  /**
   * Real-Time Zero-Lag 3-Step Phone-Call Flow:
   *   1. Speak FULL acknowledgment cue via Gemini TTS (0ms when cached, ~0.6s live stream).
   *   2. In parallel, stream unlimited LLM text live AND pre-stream chunk 0's raw PCM into memory!
   *   3. The instant the cue finishes (+160ms pause), flush chunk 0 straight into Web Audio (0ms!)
   *      and continuously stream chunks 1..N back-to-back with 0ms gap & NO wall-clock timeout!
   */
  async askText(query, chart) {
    const clean = (query || '').trim();
    if (!chart || !clean) return;

    this.stop();
    this.unlockAudio();
    const currentSession = this.sessionId;
    const aiCfg = getAIConfig();

    if (aiCfg.apiKey) {
      const cue = getThinkingCue(this.lang);
      this.onStateChange({ status: 'thinking', message: cue });
      this.onTranscript({ user: clean, agent: cue });

      // Step 1: Full acknowledgment cue (real-time PCM stream / 0ms cache)
      const cuePromise = this.playThinkingCueFull(cue, aiCfg, currentSession);

      // Step 2: Stream FULL unlimited LLM answer in parallel + live pre-buffer chunk 0 PCM!
      const abortCtrl = new AbortController();
      this.ttsAbort = abortCtrl;

      const pendingChunks = [];
      let streamDone = false;
      let streamErrored = false;
      let streamedText = '';
      let needsReset = false;
      let chunkWaiters = [];

      // Tiny zero-lag relay for chunk 0 while the cue is still playing
      let prebuffer0 = null;
      const createPrebuffer0 = (sentence) => {
        const packets = [];
        let liveFn = null;
        const relay = {
          invalidated: false,
          model: '',
          attach(fn) {
            liveFn = fn;
            while (packets.length) {
              const p = packets.shift();
              fn(p.bytes, p.sr);
            }
          },
          promise: null,
        };
        relay.promise = streamTtsChunk(sentence, this.lang, aiCfg, abortCtrl.signal, (bytes, sr) => {
          if (relay.invalidated || currentSession !== this.sessionId) return;
          if (liveFn) liveFn(bytes, sr);
          else packets.push({ bytes: new Uint8Array(bytes), sr });
        }, { maxRetries: 1 })
          .then((res) => {
            relay.model = res?.model || '';
            return { ok: true, model: res?.model || '' };
          })
          .catch((err) => ({ ok: false, error: err }));
        return relay;
      };

      const wakeWaiters = (ok = true) => {
        const list = chunkWaiters;
        chunkWaiters = [];
        for (const fn of list) fn(ok);
      };

      const waitForMore = () => {
        if (currentSession !== this.sessionId) return Promise.resolve(false);
        return new Promise((resolve) => chunkWaiters.push(resolve));
      };

      const llmPromise = askGeminiWithChart(clean, chart, this.lang, aiCfg, this.history, {
        signal: abortCtrl.signal,
        onReset: () => {
          pendingChunks.length = 0;
          if (prebuffer0) prebuffer0.invalidated = true;
          prebuffer0 = null;
          needsReset = true;
        },
        onDelta: (partialText) => {
          if (currentSession !== this.sessionId) return;
          streamedText = partialText;
          this.onTranscript({ agent: partialText });
        },
        onSentenceReady: (sentence) => {
          if (currentSession !== this.sessionId || !sentence) return;
          const idx = pendingChunks.length;
          pendingChunks.push(sentence);
          if (idx === 0 && !prebuffer0) {
            prebuffer0 = createPrebuffer0(sentence);
          }
          wakeWaiters(true);
        },
      })
        .then((aiRes) => {
          if (currentSession !== this.sessionId) return null;
          this.history.push({ role: 'user', text: clean });
          this.history.push({ role: 'model', text: aiRes.text });
          if (this.history.length > 8) this.history = this.history.slice(-8);
          this.lastFullAnswer = aiRes.text;
          if (aiRes.house !== null || aiRes.planet !== null) {
            this.onHighlight({ house: aiRes.house, planet: aiRes.planet, chartKey: aiRes.chartKey });
          }
          streamDone = true;
          wakeWaiters(true);
          return aiRes;
        })
        .catch((err) => {
          streamErrored = true;
          streamDone = true;
          wakeWaiters(true);
          if (err.name === 'AbortError' || currentSession !== this.sessionId) return null;
          return { error: err };
        });

      const cueRes = await cuePromise;
      if (cueRes.outcome === 'aborted' || currentSession !== this.sessionId) return;

      if (cueRes.outcome === 'error' && cueRes.error) {
        this.onStateChange({ status: 'error', message: `Gemini TTS error: ${cueRes.error.message}` });
      }

      // Crisp 160ms natural breath pause between cue and answer
      const pausedOk = await this.waitDelay(160, currentSession);
      if (!pausedOk) return;

      if (!pendingChunks.length && !streamDone && cueRes.outcome === 'ended') {
        this.onStateChange({ status: 'thinking', message: cue });
      }

      // Step 3: Stream ALL answer chunks seamlessly back-to-back in REAL TIME
      const playOut = await this.streamChunkSequence(
        {
          getChunkAt: (i) => pendingChunks[i] || null,
          waitForMore,
          isDone: () => streamDone,
          onResetRef: {
            consumeReset: () => {
              if (needsReset) { needsReset = false; return true; }
              return false;
            },
          },
        },
        aiCfg,
        currentSession,
        {
          firstLeadInSec: cueRes.outcome === 'ended' ? 0.08 : 0.22,
          prebuffer0,
          ttsAbortCtrl: abortCtrl,
        }
      );

      const llmRes = await llmPromise;
      if (currentSession !== this.sessionId) return;

      if (streamErrored && llmRes?.error) {
        const notice = this.lang === 'hi'
          ? `[AI त्रुटि: ${llmRes.error.message}]`
          : `[AI unavailable: ${llmRes.error.message}]`;
        if (!streamedText) {
          const localRes = answerVoiceQuestion(clean, chart, this.lang);
          const localText = localRes.isFullReading ? localRes.segments.map((s) => s.text).join('\n\n') : localRes.text;
          this.lastFullAnswer = localText;
          this.onTranscript({ agent: localText });
        }
        this.onStateChange({ status: 'error', message: notice });
        return;
      }

      this.cleanupAudio();
      this.speaking = false;
      if (playOut !== 'error') this.onStateChange({ status: 'idle' });
      return;
    }

    // No API key: render deterministic local text answer + explain Gemini TTS requires API key
    const res = answerVoiceQuestion(clean, chart, this.lang);
    const fullText = res.isFullReading ? res.segments.map((s) => s.text).join('\n\n') : res.text;
    this.lastFullAnswer = fullText;
    this.onTranscript({ user: clean, agent: fullText });
    if (res.house !== null || res.planet !== null) {
      this.onHighlight({ house: res.house, planet: res.planet, chartKey: res.chartKey || 'd1' });
    }
    this.onStateChange({ status: 'error', message: this.getNoKeyMessage() });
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
    this.unlockAudio();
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
