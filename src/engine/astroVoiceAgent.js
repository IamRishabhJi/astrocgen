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
  { id: 'browser', label: 'Browser Built-in Voice (Instant · No TTS quota)' },
];

// Prioritize GA low-latency Gemini 3.8 Flash-Lite TTS, with automatic fallback to legacy previews.
const TTS_MODELS = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
];

let cachedWorkingTtsModel = null;
const isV38TtsModel = (model) => model.startsWith('gemini-3.8-');

// Short, crisp ~1.5-2s Acharya cues (never block real audio for 7 seconds!)
const THINKING_CUES = {
  hi: [
    'जी, मैं आपकी कुण्डली देख रहा हूँ। एक क्षण।',
    'कृपया रुकिए, ग्रह और दशा देख रहा हूँ।',
    'आपकी जन्म पत्रिका देख रहा हूँ, अभी बताता हूँ।',
  ],
  en: [
    'Checking your Kundali now, one moment.',
    'Let me read your chart, just a second.',
    'Looking at your planets and dasha now.',
  ],
};

// In-memory cache of real human Gemini TTS thinking cue PCM (key = `${lang}:${voice}:${cue}`)
const cuePcmCache = new Map();

let thinkingCueIdx = 0;
function nextThinkingCue(lang) {
  const list = THINKING_CUES[lang === 'hi' ? 'hi' : 'en'];
  const cue = list[thinkingCueIdx % list.length];
  thinkingCueIdx += 1;
  return cue;
}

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
  return cfg;
}

export function clearAIConfig() {
  localStorage.removeItem(AI_STORAGE_KEY);
  cachedWorkingTtsModel = null;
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

function ensureWavBlobUrl(bytes, mimeType = 'audio/L16;rate=24000') {
  // Gemini 3.8 unary returns complete WAV (RIFF header already present — never double-wrap!).
  if (mimeType.toLowerCase().includes('wav') || hasRiffHeader(bytes)) {
    return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  }
  const pcmLen = bytes.length;
  const sampleRate = parseSampleRate(mimeType);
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
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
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
  constructor(audioCtx, sampleRate = 24000) {
    this.ctx = audioCtx;
    this.sampleRate = sampleRate;
    this.nextTime = 0;
    this.pendingByte = null;
    this.headerState = { checkedHeader: false };
    this.sources = new Set();
    this.startedAny = false;
    this.stopped = false;
  }

  pushBytes(rawBytes, sampleRate = this.sampleRate) {
    if (this.stopped || !rawBytes || !rawBytes.length) return false;
    this.sampleRate = sampleRate || this.sampleRate;
    let bytes = stripRiffIfFirst(rawBytes, this.headerState);
    if (!bytes.length) return false;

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

    const sampleCount = bytes.length / 2;
    const buffer = this.ctx.createBuffer(1, sampleCount, this.sampleRate);
    const channel = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < sampleCount; i++) {
      channel[i] = view.getInt16(i * 2, true) / 32768;
    }

    return this.scheduleBuffer(buffer);
  }

  scheduleBuffer(buffer) {
    if (this.stopped || !buffer) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);

    const now = this.ctx.currentTime;
    const startAt = Math.max(now + 0.03, this.nextTime);
    src.start(startAt);
    this.nextTime = startAt + buffer.duration;
    this.startedAny = true;

    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
    };
    return true;
  }

  playInt16(pcmBytes, sampleRate = 24000) {
    this.headerState.checkedHeader = true;
    return this.pushBytes(pcmBytes, sampleRate);
  }

  waitUntilDrained() {
    if (this.stopped || !this.startedAny) return Promise.resolve();
    const remainingMs = Math.max(0, (this.nextTime - this.ctx.currentTime) * 1000) + 40;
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

function splitIntoSpeechChunks(fullText, maxLen = 360, firstMaxLen = maxLen, lang = 'en') {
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

function buildTtsRequestBody(model, text, lang, voiceName) {
  const cleanText = sanitizeForSpeech(text, lang);
  const styleDesc = lang === 'hi'
    ? 'warm, calm, natural human Indian Hindi Jyotish Acharya speaking directly with gentle clear pacing'
    : 'warm, calm, natural human Indian English Jyotish Acharya speaking directly with clear authentic Sanskrit pronunciation';

  if (isV38TtsModel(model)) {
    // Gemini 3.8 TTS reads text verbatim; put delivery style in speechMetadata (never in text!)
    return JSON.stringify({
      contents: [{
        role: 'user',
        parts: [{
          text: cleanText,
          speechMetadata: { style: styleDesc },
        }],
      }],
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

  // Legacy 2.5/3.1 preview models reject speechMetadata & systemInstruction
  const director = lang === 'hi'
    ? `Read warmly in a natural human Indian Hindi Acharya voice without extra words:\n\n${cleanText}`
    : `Read warmly in a natural human Indian English Acharya voice without extra words:\n\n${cleanText}`;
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

/**
 * Streams raw 24 kHz PCM chunks via SSE directly into PcmStreamPlayer for near-instant TTFA.
 * Calls onFirstAudio() the exact moment the first audio sample is scheduled!
 */
async function streamGeminiTtsChunk(text, lang, cfg, player, signal, onFirstAudio = null) {
  const voiceName = cfg.ttsVoice && cfg.ttsVoice !== 'browser' ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
  const cleanText = sanitizeForSpeech(text, lang);
  if (!cleanText) return { ok: true, bytes: new Uint8Array(0), sampleRate: 24000 };

  let lastErr = null;
  let notifiedFirst = false;

  for (const model of getOrderedTtsModels()) {
    const collected = [];
    let totalBytes = 0;
    let sampleRate = 24000;
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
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
          const mime = p.inlineData.mimeType || 'audio/L16;rate=24000';
          sampleRate = parseSampleRate(mime);
          const rawBytes = base64ToUint8(data);
          const pcmBytes = stripRiffIfFirst(rawBytes, chunkHeaderState);
          if (!pcmBytes.length) continue;

          if (!notifiedFirst) {
            notifiedFirst = true;
            onFirstAudio?.();
          }
          if (player) player.pushBytes(pcmBytes, sampleRate);
          else {
            collected.push(pcmBytes);
            totalBytes += pcmBytes.length;
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuf += decoder.decode(value, { stream: true });
        const lines = sseBuf.split(/\r?\n/);
        sseBuf = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;
          try {
            handleEventData(jsonStr);
          } catch { /* ignore malformed partial frame */ }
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
        return { ok: true, model, bytes: combined, sampleRate };
      }
      throw new Error('Empty audio stream');
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      // If audio ALREADY started playing from this model, don't retry and duplicate it!
      if (notifiedFirst) return { ok: true, model, bytes: null, sampleRate };
      lastErr = err;
    }
  }
  throw lastErr || new Error('Gemini TTS stream unavailable');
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

  const langRule = lang === 'hi'
    ? 'LANGUAGE RULE: Write in warm, respectful, natural, flowing **Hindi (Devanagari script)** exactly as an experienced Indian Jyotish Acharya speaks in person (use natural terms: लग्न, लग्नेश, भावेश, दृष्टि, योग, नवमांश, दशमांश, महादशा, अन्तर्दशा, उपाय). Write smoothly so EVERY SINGLE WORD sounds natural when read aloud!'
    : 'LANGUAGE RULE: Write in warm, eloquent, natural **Indian English** blending classic Vedic terms naturally (Lagna, Bhava, Rashi, Nakshatra, Drishti, Yoga, Navamsa D9, Dashamsa D10, Mahadasha, Antardasha, Upay). Write smoothly so EVERY SINGLE WORD sounds natural when read aloud!';

  const systemPrompt = [
    'You are Acharya Astrocgen, a deeply learned, compassionate, senior North Indian Vedic Astrologer (Parashari Jyotish, Lahiri Siddhanta) with 25+ years of consultation mastery.',
    'STRICT ACCURACY RULES:',
    '1. Rely ONLY on the exact computed Lahiri Chart Dossier JSON provided. NEVER invent, alter, or guess any sign, degree, house, nakshatra, pada, aspect, yoga, or dasha date.',
    '2. Perform genuine, deep, multi-layered Jyotish synthesis — NEVER give short 2-line answers! Explain the "WHY" using house lords, planetary dignities, nakshatras, conjunctions, Parashari Drishti, combustion/retrograde status, Vargottama strength, and D9/D10 confirmation.',
    '3. STRUCTURE your reading cleanly using plain-text natural paragraph headings separated by blank lines (NO markdown ** asterisks **, NO # hashes, NO bullet lists, NO JSON wrapper around your answer):',
    '   - Warm Greeting & Core Insight (directly answer the question in the very first 1-2 crisp sentences so voice can begin immediately)',
    '   - Detailed Chart Analysis (exact houses, signs, degrees, house lords, conjunctions, Drishti, Nakshatras/Padas, Yogas/Doshas)',
    '   - Divisional Chart Confirmation (D9 Navamsa and D10 Dashamsa whenever relevant)',
    '   - Timing & Vimshottari Dasha Outlook (exact active MD/AD/PAD dates and upcoming Antardasha shifts relative to todayDate)',
    '   - Practical Guidance & Traditional Vedic Upay (balanced, grounded advice + gentle safe remedies — NEVER fear-mongering)',
    '4. Target length: 190 to 290 words — rich, personal, and reassuring, written in smooth spoken sentences because the ENTIRE answer will be read aloud word-for-word.',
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

  const bodyObj = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature: 0.55,
      maxOutputTokens: 1600,
    },
  };

  // Track completed sentences for overlapped real-time TTS synthesis!
  let emittedOffset = 0;
  let sentenceCount = 0;
  const flushSentences = (visibleText, isFinal = false) => {
    const remaining = visibleText.slice(emittedOffset);
    if (!remaining.trim()) return;
    if (isFinal) {
      emittedOffset = visibleText.length;
      onSentenceReady?.(remaining.trim(), sentenceCount++, true);
      return;
    }
    // First chunk fires fast (at first sentence end >= 45 chars, or 180 chars safety);
    // subsequent chunks batch cleanly (~220-340 chars) for super natural prosody and fewer HTTP calls!
    const minLen = sentenceCount === 0 ? 45 : 220;
    if (remaining.length < minLen) return;
    const match = remaining.match(/^([\s\S]*?[.।!?](?:\s+|$))/);
    if (match && match[1].trim().length >= minLen) {
      const piece = match[1].trim();
      emittedOffset += match[1].length;
      onSentenceReady?.(piece, sentenceCount++, false);
    } else if (remaining.length >= (sentenceCount === 0 ? 180 : 380)) {
      const cut = remaining.lastIndexOf(' ', sentenceCount === 0 ? 160 : 340);
      if (cut > 30) {
        const piece = remaining.slice(0, cut).trim();
        emittedOffset += cut;
        onSentenceReady?.(piece, sentenceCount++, false);
      }
    }
  };

  const candidates = [...new Set([cfg.model, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])];
  let fullRaw = null;
  let lastErr = null;
  let usedModel = cfg.model;

  for (const model of candidates) {
    const localAbort = new AbortController();
    const timer = setTimeout(() => localAbort.abort(), 22000);
    const onParentAbort = () => localAbort.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    emittedOffset = 0;
    sentenceCount = 0;

    try {
      fullRaw = await fetchGeminiStream(model, cfg.apiKey, bodyObj, localAbort.signal, (rawSoFar) => {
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
      clearTimeout(timer);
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
function signSpoken(signId, lang) { const s = SIGN_NAMES[signId]; return lang === 'hi' ? s.hi : `${s.en} (${s.sa})`; }
function nakSpoken(enName, lang) { return lang === 'hi' ? (NAKSHATRAS_HI[enName] || enName) : enName; }
function planetSpoken(name, lang) { const m = PLANET_META[name]; return m ? (lang === 'hi' ? m.hi : (name === 'Lagna' ? 'Lagna' : `${name} (${m.sa})`)) : name; }
function dignityText(info, lang) {
  if (!info.dignity) return '';
  if (lang === 'hi') {
    if (info.dignity.key === 'exalted') return ' यह उच्च अवस्था में अत्यंत बलवान है।';
    if (info.dignity.key === 'own') return ' यह अपनी स्वराशि में शुभ स्थिति में है।';
    if (info.dignity.key === 'debilitated') return ' यह नीच अवस्था में है, अतः धैर्य और नियमित उपाय लाभकारी रहते हैं।';
    return '';
  }
  if (info.dignity.key === 'exalted') return ' It is exalted and carries strong dignity.';
  if (info.dignity.key === 'own') return ' It occupies its own sign, giving steady strength.';
  if (info.dignity.key === 'debilitated') return ' It is debilitated here, inviting patience and steady remedies.';
  return '';
}

function buildPlanetAnswer(planetName, chart, lang) {
  const info = chart.planets[planetName];
  const d = degRounded(info.degInSign), h = info.house;
  const s = signSpoken(info.sign, lang), nak = nakSpoken(info.nakshatra.name, lang);
  const d9 = signSpoken(info.navamsa, lang), d10 = signSpoken(info.d10, lang);
  const lord = planetSpoken(info.nakshatra.lord, lang);
  const aspects = getAspectedHouses(planetName, h).map((ah) => `H${ah}`).join(', ');
  const combust = isCombust(planetName, info.degree, chart.planets.Sun.degree);

  if (lang === 'hi') {
    const text = `${planetSpoken(planetName, 'hi')} आपकी कुण्डली के ${HOUSE_HI_ORDINALS[h]} भाव में ${s} राशि में ${d} अंश पर${info.retrograde ? ' वक्री अवस्था में' : ''} स्थित है।\n\nयह ${nak} नक्षत्र के चरण ${info.pada} में है, जिसके स्वामी ${lord} हैं। इस भाव से ${HOUSE_THEME_SHORT_HI[h]} देखा जाता है। इसकी दृष्टि ${aspects} भावों पर पड़ रही है।${dignityText(info, 'hi')}${combust ? ' यह सूर्य के निकट होने से अस्त है।' : ''}${info.vargottama ? ' यह वर्गोत्तम भी है, जो इसे विशेष बल देता है।' : ''}\n\nवर्ग स्थिति: नवमांश (D9) में यह ${d9} राशि (भाव ${info.d9House}) और दशमांश (D10) में ${d10} राशि (भाव ${info.d10House}) में है।`;
    return { text, house: h, planet: planetName, chartKey: 'd1' };
  }
  const text = `${planetSpoken(planetName, 'en')} sits in your ${ORDINAL_WORDS[h]} house in ${s} at ${d} degrees${info.retrograde ? ', retrograde,' : ''} in ${nak} nakshatra, Pada ${info.pada} (ruled by ${info.nakshatra.lord}).\n\nThis house governs ${HOUSE_THEME_SHORT_EN[h]}, and from here it casts its Parashari aspect on ${aspects}.${dignityText(info, 'en')}${combust ? ' It is also combust (close to the Sun).' : ''}${info.vargottama ? ' It is Vargottama across D1 and D9 for remarkable stability.' : ''}\n\nDivisional confirmation: In D9 Navamsa it occupies ${d9} (H${info.d9House}), and in D10 Dashamsa it sits in ${d10} (H${info.d10House}).`;
  return { text, house: h, planet: planetName, chartKey: 'd1' };
}

function buildHouseAnswer(h, chart, lang) {
  const signId = chart.charts.d1.houseSigns[h];
  const s = signSpoken(signId, lang), lord = SIGN_NAMES[signId].lord;
  const occ = chart.charts.d1.houses[h], lordInfo = chart.planets[lord];
  if (lang === 'hi') {
    const occText = occ.length ? `इस भाव में ${occ.map((p) => PLANET_META[p].hi).join(' और ')} स्थित ${occ.length > 1 ? 'हैं' : 'है'}।` : 'यह भाव खाली है, इसलिए भावेश की स्थिति मुख्य परिणाम देगी।';
    return { text: `आपका ${HOUSE_HI_ORDINALS[h]} भाव ${HOUSE_THEME_SHORT_HI[h]} से जुड़ा है। यहाँ ${s} राशि है, जिसके स्वामी ${PLANET_META[lord].hi} हैं।\n\n${occText} भावेश ${PLANET_META[lord].hi} ${HOUSE_HI_ORDINALS[lordInfo.house]} भाव में ${SIGN_NAMES[lordInfo.sign].hi} राशि में ${degRounded(lordInfo.degInSign)} अंश पर स्थित हैं।${dignityText(lordInfo, 'hi')}`, house: h, planet: occ[0] || (h === 1 ? 'Lagna' : lord), chartKey: 'd1' };
  }
  const occText = occ.length ? `It holds ${occ.join(' and ')}.` : 'It is unoccupied, so its lord plays the decisive role.';
  return { text: `Your ${ORDINAL_WORDS[h]} house governs ${HOUSE_THEME_SHORT_EN[h]}. It falls in ${s}, ruled by ${lord}.\n\n${occText} House lord ${lord} sits in your ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en} at ${degRounded(lordInfo.degInSign)} degrees.${dignityText(lordInfo, 'en')}`, house: h, planet: occ[0] || (h === 1 ? 'Lagna' : lord), chartKey: 'd1' };
}

function buildLagnaAnswer(chart, lang) {
  const lag = chart.lagna, lord = SIGN_NAMES[lag.sign].lord, lordInfo = chart.planets[lord];
  return lang === 'hi'
    ? { text: `आपका लग्न ${SIGN_NAMES[lag.sign].hi} (${SIGN_NAMES[lag.sign].sa}) है, ${degRounded(lag.degInSign)} अंश पर, ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र के चरण ${lag.pada} में। लग्नेश ${PLANET_META[lord].hi} ${HOUSE_HI_ORDINALS[lordInfo.house]} भाव में ${SIGN_NAMES[lordInfo.sign].hi} राशि में विराजमान हैं।`, house: 1, planet: 'Lagna', chartKey: 'd1' }
    : { text: `Your Lagna or Ascendant is ${SIGN_NAMES[lag.sign].en} (${SIGN_NAMES[lag.sign].sa}) at ${degRounded(lag.degInSign)} degrees, in ${lag.nakshatra.name} nakshatra, Pada ${lag.pada}. Your Lagna lord is ${lord}, placed in the ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en}.`, house: 1, planet: 'Lagna', chartKey: 'd1' };
}

function buildMoonAnswer(chart, lang) {
  const moon = chart.planets.Moon, bal = chart.dasha.balance;
  return lang === 'hi'
    ? { text: `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है। चन्द्रमा ${HOUSE_HI_ORDINALS[moon.house]} भाव में ${degRounded(moon.degInSign)} अंश पर, ${nakSpoken(moon.nakshatra.name, 'hi')} नक्षत्र के चरण ${moon.pada} में स्थित है, जिसके स्वामी ${PLANET_META[moon.nakshatra.lord].hi} हैं। जन्म के समय ${PLANET_META[bal.lord].hi} महादशा का ${bal.balanceYears.toFixed(1)} वर्ष शेष था।`, house: moon.house, planet: 'Moon', chartKey: 'd1' }
    : { text: `Your Moon sign or Janma Rashi is ${SIGN_NAMES[moon.sign].en} (${SIGN_NAMES[moon.sign].sa}). The Moon sits in your ${ORDINAL_WORDS[moon.house]} house at ${degRounded(moon.degInSign)} degrees, in ${moon.nakshatra.name} nakshatra, Pada ${moon.pada}, ruled by ${moon.nakshatra.lord}. At birth, ${bal.balanceYears.toFixed(1)} years of ${bal.lord} Mahadasha remained.`, house: moon.house, planet: 'Moon', chartKey: 'd1' };
}

function buildDashaAnswer(chart, lang) {
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
  if (!active) return { text: lang === 'hi' ? 'आज की तिथि इस दशा चक्र से बाहर है।' : 'Today falls outside this 120-year Vimshottari Dasha cycle.', house: null, planet: null, chartKey: 'd1' };
  const mdHouse = chart.planets[active.md.lord]?.house || 1;
  return lang === 'hi'
    ? { text: `वर्तमान में आपकी ${PLANET_META[active.md.lord].hi} महादशा में ${PLANET_META[active.ad.lord].hi} अन्तर्दशा और ${PLANET_META[active.pad.lord].hi} प्रत्यन्तर्दशा चल रही है। यह अन्तर्दशा ${formatShortDate(active.ad.endMs)} तक रहेगी। महादशा स्वामी ${PLANET_META[active.md.lord].hi} ${HOUSE_HI_ORDINALS[mdHouse]} भाव में स्थित हैं।`, house: mdHouse, planet: active.md.lord, chartKey: 'd1' }
    : { text: `You are currently running ${active.md.lord} Mahadasha, ${active.ad.lord} Antardasha, and ${active.pad.lord} Pratyantardasha. This Antardasha runs until ${formatShortDate(active.ad.endMs)}. Your Mahadasha lord ${active.md.lord} sits in the ${ORDINAL_WORDS[mdHouse]} house.`, house: mdHouse, planet: active.md.lord, chartKey: 'd1' };
}

function buildMangalDoshaAnswer(chart, lang) {
  const mars = chart.planets.Mars, moonHouse = chart.planets.Moon.house;
  const doshaHouses = [1, 2, 4, 7, 8, 12];
  const fromLagna = doshaHouses.includes(mars.house);
  const relFromMoon = ((mars.house - moonHouse + 12) % 12) + 1;
  const fromMoon = doshaHouses.includes(relFromMoon);
  if (lang === 'hi') {
    const status = fromLagna ? `मंगल आपकी कुण्डली के ${HOUSE_HI_ORDINALS[mars.house]} भाव में ${SIGN_NAMES[mars.sign].hi} राशि में स्थित है, अतः लग्न से मंगल दोष बनता है।${fromMoon ? ' चन्द्र कुण्डली से भी मंगल दोष दिखता है।' : ''}` : `मंगल आपकी कुण्डली के ${HOUSE_HI_ORDINALS[mars.house]} भाव में है, इसलिए लग्न से मंगल दोष नहीं है।`;
    return { text: `${status}\n\nवास्तविक प्रभाव शुभ गुरु दृष्टि, नवमांश बल और गुण मिलान देखकर ही तय किया जाता है। मंगलवार का अनुशासन, हनुमान चालीसा पाठ और धैर्यपूर्ण संवाद शुभ फल देते हैं।`, house: mars.house, planet: 'Mars', chartKey: 'd1' };
  }
  const status = fromLagna ? `Mars sits in your ${ORDINAL_WORDS[mars.house]} house in ${SIGN_NAMES[mars.sign].en}, so Mangal Dosha is indicated from Lagna.${fromMoon ? ` It is also ${ORDINAL_WORDS[relFromMoon]} from the Moon.` : ''}` : `Mars is placed in your ${ORDINAL_WORDS[mars.house]} house in ${SIGN_NAMES[mars.sign].en}, so there is no Mangal Dosha from Lagna.`;
  return { text: `${status}\n\nIn classical Parashari Jyotish, Jupiter's aspect, Mars's dignity, and D9 Navamsa strength always weigh heavily before reaching conclusions.`, house: mars.house, planet: 'Mars', chartKey: 'd1' };
}

export function buildFullReadingSegments(chart, lang = 'en') {
  const name = chart.profile.name || (lang === 'hi' ? 'आपकी' : 'your');
  const lag = chart.lagna, moon = chart.planets.Moon, sun = chart.planets.Sun;
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
  const segments = [];
  if (lang === 'hi') {
    segments.push({ text: `नमस्कार। आइए ${name} की उत्तर भारतीय जन्म कुण्डली का वैदिक विश्लेषण सुनते हैं। आपका लग्न ${SIGN_NAMES[lag.sign].hi} राशि में ${degRounded(lag.degInSign)} अंश पर ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र के चरण ${lag.pada} में है।`, house: 1, planet: 'Lagna', chartKey: 'd1' });
    segments.push({ text: `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है। चन्द्रमा ${HOUSE_HI_ORDINALS[moon.house]} भाव में ${nakSpoken(moon.nakshatra.name, 'hi')} नक्षत्र, चरण ${moon.pada} में स्थित है।`, house: moon.house, planet: 'Moon', chartKey: 'd1' });
    segments.push({ text: `सूर्य ${HOUSE_HI_ORDINALS[sun.house]} भाव में ${SIGN_NAMES[sun.sign].hi} राशि में ${degRounded(sun.degInSign)} अंश पर विराजमान है।`, house: sun.house, planet: 'Sun', chartKey: 'd1' });
    segments.push(buildHouseAnswer(7, chart, 'hi'));
    segments.push(buildHouseAnswer(10, chart, 'hi'));
    if (active) segments.push(buildDashaAnswer(chart, 'hi'));
    segments.push({ text: 'गहन विस्तृत परामर्श के लिए नीचे कोई भी प्रश्न लिखें या माइक बटन दबाएं।', house: null, planet: null, chartKey: 'd1' });
    return segments;
  }
  segments.push({ text: `Namaste. Here is the Vedic Kundali reading for ${name}. Your Lagna is ${SIGN_NAMES[lag.sign].en} at ${degRounded(lag.degInSign)} degrees, in ${lag.nakshatra.name} nakshatra, Pada ${lag.pada}.`, house: 1, planet: 'Lagna', chartKey: 'd1' });
  segments.push({ text: `Your Moon sign or Janma Rashi is ${SIGN_NAMES[moon.sign].en}. The Moon sits in your ${ORDINAL_WORDS[moon.house]} house in ${moon.nakshatra.name} nakshatra, Pada ${moon.pada}, ruled by ${moon.nakshatra.lord}.`, house: moon.house, planet: 'Moon', chartKey: 'd1' });
  segments.push({ text: `The Sun is placed in your ${ORDINAL_WORDS[sun.house]} house in ${SIGN_NAMES[sun.sign].en} at ${degRounded(sun.degInSign)} degrees.`, house: sun.house, planet: 'Sun', chartKey: 'd1' });
  segments.push(buildHouseAnswer(7, chart, 'en'));
  segments.push(buildHouseAnswer(10, chart, 'en'));
  if (active) segments.push(buildDashaAnswer(chart, 'en'));
  segments.push({ text: 'Type any detailed question below or tap Ask by Voice for a deeper consultation.', house: null, planet: null, chartKey: 'd1' });
  return segments;
}

export function answerVoiceQuestion(rawQuery, chart, lang = 'en') {
  const q = (rawQuery || '').toLowerCase().trim();
  if (!q) return { text: lang === 'hi' ? 'कृपया अपना प्रश्न लिखें या बोलें।' : 'Please type or speak your question.', house: null, planet: null, chartKey: 'd1' };
  if (/(read|overview|summary|full chart|poori kundali|पूरी कुण्डली|पढ़ो|सुनाओ|बताओ कुंडली)/.test(q)) return { isFullReading: true, segments: buildFullReadingSegments(chart, lang) };
  if (/(mangal dosh|manglik|kuja dosh|मंगल दोष|मांगलिक)/.test(q)) return buildMangalDoshaAnswer(chart, lang);
  if (/(personality|nature|swabhav|about me|character|स्वभाव|व्यक्तित्व|मेरे बारे)/.test(q)) {
    const lag = buildLagnaAnswer(chart, lang), moon = buildMoonAnswer(chart, lang);
    return { text: `${lag.text}\n\n${moon.text}`, house: 1, planet: 'Lagna', chartKey: 'd1' };
  }
  if (/(dasha|mahadasha|antardasha|period|timing|दशा|महादशा|अन्तर्दशा|अंतर्दशा|समय)/.test(q)) return buildDashaAnswer(chart, lang);
  if (/(nakshatra|star|pada|moon sign|janma rashi|my rashi|meri rashi|rashi|नक्षत्र|चरण|जन्म राशि|मेरी राशि)/.test(q) && !/(sun|surya|सूर्य)/.test(q)) return buildMoonAnswer(chart, lang);
  if (/(lagna|ascendant|rising|first house|1st house|लग्न|उदित)/.test(q)) return buildLagnaAnswer(chart, lang);
  for (const [planet, terms] of Object.entries(PLANET_SYNONYMS)) {
    if (terms.some((term) => q.includes(term))) return buildPlanetAnswer(planet, chart, lang);
  }
  for (const entry of HOUSE_WORDS) {
    if (entry.terms.some((term) => q.includes(term))) return buildHouseAnswer(entry.h, chart, lang);
  }
  const numMatch = q.match(/(?:house|bhava|भाव|घर)\s*(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)/);
  if (numMatch) {
    const h = Number(numMatch[1] || numMatch[2]);
    if (h >= 1 && h <= 12) return buildHouseAnswer(h, chart, lang);
  }
  if (/(marriage|shaadi|shadi|partner|spouse|wife|husband|love|relationship|विवाह|शादी|जीवनसाथी|रिश्ता)/.test(q)) {
    const base = buildHouseAnswer(7, chart, lang);
    const d9Lag = signSpoken(chart.charts.d9.lagnaSign, lang);
    return { ...base, text: `${base.text}\n\n${lang === 'hi' ? `नवमांश (D9) लग्न ${d9Lag} राशि में है।` : `Your D9 Navamsa Lagna is ${d9Lag}.`}`, chartKey: 'd1' };
  }
  if (/(career|job|work|business|profession|naukri|promotion|करियर|नौकरी|व्यवसाय|काम|कर्म)/.test(q)) {
    const base = buildHouseAnswer(10, chart, lang);
    const d10Lag = signSpoken(chart.charts.d10.lagnaSign, lang);
    return { ...base, text: `${base.text}\n\n${lang === 'hi' ? `दशमांश (D10) लग्न ${d10Lag} राशि में है।` : `Your D10 Dashamsa Lagna is ${d10Lag}.`}`, chartKey: 'd1' };
  }
  if (/(foreign|abroad|travel|settlement|videsh|विदेश|यात्रा)/.test(q)) return buildHouseAnswer(12, chart, lang);
  if (/(wealth|money|finance|income|paisa|salary|धन|पैसा|आय|संपत्ति)/.test(q)) return buildHouseAnswer(2, chart, lang);
  if (/(education|study|school|college|exam|padhai|पढ़ाई|शिक्षा|विद्या)/.test(q)) return buildHouseAnswer(5, chart, lang);
  if (/(health|body|fitness|disease|illness|स्वास्थ्य|तबीयत|रोग)/.test(q)) return buildHouseAnswer(6, chart, lang);
  if (/(luck|fortune|bhagya|destiny|dharma|भाग्य|किस्मत|धर्म)/.test(q)) return buildHouseAnswer(9, chart, lang);
  if (/(vargottama|वर्गोत्तम)/.test(q)) {
    const list = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].vargottama);
    return list.length
      ? { text: lang === 'hi' ? `वर्गोत्तम ग्रह: ${list.map((n) => PLANET_META[n].hi).join(', ')}।` : `Vargottama planets: ${list.join(', ')}.`, house: chart.planets[list[0]].house, planet: list[0], chartKey: 'd1' }
      : { text: lang === 'hi' ? 'कोई ग्रह वर्गोत्तम नहीं है।' : 'No Vargottama planets in this chart.', house: null, planet: null, chartKey: 'd1' };
  }
  return {
    text: lang === 'hi'
      ? 'विस्तृत वैदिक विश्लेषण के लिए आप किसी भी ग्रह, भाव (1–12), मंगल दोष, विवाह (D9), करियर (D10), धन, विदेश यात्रा या दशा के बारे में पूछ सकते हैं।'
      : 'Ask about any planet, house (1–12), Mangal Dosha, personality, marriage (D9), career (D10), wealth, foreign travel, or current Dasha for an in-depth reading.',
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
    this.lang = lang === 'hi' ? 'hi' : 'en';
  }

  stopThinkingCue() {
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
   * Plays a crisp ~1.5s thinking cue instantly:
   * - Uses cached real human Gemini Neural TTS PCM (0ms!) whenever already cached.
   * - Otherwise plays quick browser cue immediately AND caches human PCM in background
   *   so every subsequent turn uses the EXACT same human voice instantly.
   * Never blocks real audio once the answer stream delivers its first PCM sample!
   */
  startThinkingCue(text, cfg, activeSession) {
    const voiceName = cfg.ttsVoice && cfg.ttsVoice !== 'browser' ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
    const cacheKey = `${this.lang}:${voiceName}:${text}`;
    const cached = cuePcmCache.get(cacheKey);
    const ctx = this.audioCtx;

    if (cached && ctx && cfg.ttsVoice !== 'browser') {
      try {
        const player = new PcmStreamPlayer(ctx, cached.sampleRate);
        this.cuePlayer = player;
        player.playInt16(cached.bytes, cached.sampleRate);
        return;
      } catch { /* fall through */ }
    }

    // Immediate crisp browser cue on first ever turn while caching human voice for next turn
    if (this.speechSupported) {
      try {
        window.speechSynthesis.cancel();
        const bcp47 = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
        const voice = this.pickBestVoice(bcp47);
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = bcp47;
        if (voice) utter.voice = voice;
        utter.rate = this.lang === 'hi' ? 1.0 : 1.02;
        utter.pitch = 0.98;
        if (activeSession === this.sessionId) {
          window.speechSynthesis.speak(utter);
        }
      } catch { /* ignore */ }
    }

    // Warm up & cache the human voice cue silently in background (once per voice/cue)
    if (cfg.apiKey && cfg.ttsVoice !== 'browser' && !cuePcmCache.has(cacheKey)) {
      const dummy = new AbortController();
      streamGeminiTtsChunk(text, this.lang, cfg, null, dummy.signal)
        .then((res) => {
          if (res?.bytes?.length) {
            cuePcmCache.set(cacheKey, { bytes: res.bytes, sampleRate: res.sampleRate || 24000 });
          }
        })
        .catch(() => { /* ignore warmup errors */ });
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
        // Real-time SSE streaming straight into Web Audio!
        const chunks = splitIntoSpeechChunks(fullText, 550, 180, this.lang);
        const player = new PcmStreamPlayer(ctx, 24000);
        this.pcmPlayer = player;
        let startedAny = false;

        try {
          for (const chunk of chunks) {
            if (activeSession !== this.sessionId) return;
            await streamGeminiTtsChunk(
              chunk,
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
              }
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
              this.cleanupAudio();
              this.speaking = false;
              this.onStateChange({ status: 'idle' });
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
      try {
        window.speechSynthesis.speak(utter);
      } catch {
        this.speaking = false;
        this.onStateChange({ status: 'idle' });
      }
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
      try { window.speechSynthesis.speak(utter); } catch { this.speaking = false; }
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
      const streamPlayer = ctx ? new PcmStreamPlayer(ctx, 24000) : null;
      if (streamPlayer) this.pcmPlayer = streamPlayer;

      let audioStarted = false;
      let ttsFailed = false;
      let spokenChunks = 0;
      let audioQueue = Promise.resolve();
      const emittedSentences = [];
      let streamedText = '';

      const enqueueSentenceAudio = (sentenceText) => {
        if (!useGeminiTts || !streamPlayer || ttsFailed) return;
        audioQueue = audioQueue.then(async () => {
          if (currentSession !== this.sessionId || ttsFailed) return;
          try {
            await streamGeminiTtsChunk(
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
              }
            );
            spokenChunks += 1;
          } catch (err) {
            if (err.name === 'AbortError' || currentSession !== this.sessionId) return;
            ttsFailed = true;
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
