// Astrocgen — Vedic Astrologer (Acharya) AI + 100% Local In-Browser Neural Voice
// - Local neural TTS (Hindi, Hinglish & English) runs in WebAssembly — ZERO API key needed for voice or calls!
// - Optional BYOK Gemini API strictly for detailed streaming text astrology answers (key stored ONLY in localStorage)

import {
  DISPLAY_PLANET_ORDER,
  SIGN_NAMES,
  NAKSHATRAS_HI,
  PLANET_META,
} from './vedicConstants.js';
import { findActiveDasha, computeSubPeriods, formatShortDate } from './astroEngine.js';
import {
  LOCAL_TTS_VOICES,
  DEFAULT_VOICE_PREF,
  resolveVoiceId,
  getVoiceMeta,
  synthesizeLocalSpeech,
  ensureLocalVoiceReady,
  isVoiceCached,
  clearLocalTtsCache,
} from './localTts.js';

export {
  LOCAL_TTS_VOICES as TTS_VOICES,
  DEFAULT_VOICE_PREF as DEFAULT_TTS_VOICE,
  resolveVoiceId,
  getVoiceMeta,
  ensureLocalVoiceReady,
  isVoiceCached,
  clearLocalTtsCache,
};

export const AI_STORAGE_KEY = 'astrocgen_ai_cfg_v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Recommended)' },
  { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite Latest (Fast Backup)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Detailed)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
];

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

// In-memory cache of synthesized local Float32 cue audio (key = `${voiceId}:${cue}`)
const cuePcmCache = new Map();

function getThinkingCue(lang) {
  const mode = normalizeVoiceLang(lang);
  return THINKING_CUES[mode][0];
}

export function getAIConfig() {
  try {
    const raw = localStorage.getItem(AI_STORAGE_KEY);
    if (!raw) return { apiKey: '', model: DEFAULT_GEMINI_MODEL, ttsVoice: DEFAULT_VOICE_PREF };
    const parsed = JSON.parse(raw);
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model: GEMINI_MODELS.some((m) => m.id === parsed.model) ? parsed.model : DEFAULT_GEMINI_MODEL,
      ttsVoice: LOCAL_TTS_VOICES.some((v) => v.id === parsed.ttsVoice) ? parsed.ttsVoice : DEFAULT_VOICE_PREF,
    };
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL, ttsVoice: DEFAULT_VOICE_PREF };
  }
}

export function saveAIConfig({ apiKey, model, ttsVoice }) {
  const cleanKey = (apiKey || '').trim();
  const cleanModel = GEMINI_MODELS.some((m) => m.id === model) ? model : DEFAULT_GEMINI_MODEL;
  const cleanVoice = LOCAL_TTS_VOICES.some((v) => v.id === ttsVoice) ? ttsVoice : DEFAULT_VOICE_PREF;
  const cfg = { apiKey: cleanKey, model: cleanModel, ttsVoice: cleanVoice };
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(cfg));
  return cfg;
}

export function clearAIConfig() {
  const prev = getAIConfig();
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify({
    apiKey: '',
    model: DEFAULT_GEMINI_MODEL,
    ttsVoice: prev.ttsVoice || DEFAULT_VOICE_PREF,
  }));
}

/**
 * Test a Gemini API key (for text astrology answers only — voice is 100% local!).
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

// ==================== Gapless Local Web Audio Scheduler ====================
class RealtimePcmPlayer {
  constructor(audioCtx, { muted = false } = {}) {
    this.ctx = audioCtx;
    this.gainNode = null;
    try {
      if (this.ctx?.createGain) {
        this.gainNode = this.ctx.createGain();
        this.gainNode.gain.value = muted ? 0 : 1;
        this.gainNode.connect(this.ctx.destination);
      }
    } catch {
      this.gainNode = null;
    }
    this.nextStartTime = 0;
    this.activeSources = new Set();
    this.captionTimers = new Set();
    this.startedAny = false;
    this.stopped = false;
  }

  setMuted(muted) {
    if (this.gainNode && this.ctx) {
      try {
        this.gainNode.gain.setValueAtTime(muted ? 0 : 1, this.ctx.currentTime);
      } catch {
        this.gainNode.gain.value = muted ? 0 : 1;
      }
    }
  }

  pushFloat32(floats, sampleRate = 22050, { onFirstAudio, onChunkStart, leadInSec = 0.16 } = {}) {
    if (this.stopped || !this.ctx || !floats || !floats.length) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume?.().catch(() => {});
    }

    const buffer = this.ctx.createBuffer(1, floats.length, sampleRate || 22050);
    buffer.getChannelData(0).set(floats);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.gainNode || this.ctx.destination);

    const minStart = this.ctx.currentTime + (this.startedAny ? 0.03 : leadInSec);
    if (this.nextStartTime < minStart) this.nextStartTime = minStart;

    const startAt = this.nextStartTime;
    const delayMs = Math.max(0, Math.round((startAt - this.ctx.currentTime) * 1000));
    this.nextStartTime += buffer.duration;
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
    };

    try {
      src.start(startAt);
      if (onChunkStart) {
        if (delayMs <= 20) {
          onChunkStart();
        } else {
          const t = setTimeout(() => {
            this.captionTimers.delete(t);
            if (!this.stopped) onChunkStart();
          }, delayMs);
          this.captionTimers.add(t);
        }
      }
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
      await new Promise((r) => setTimeout(r, Math.min(200, Math.max(25, Math.ceil(rem * 1000) + 15))));
    }
  }

  stop() {
    this.stopped = true;
    for (const t of this.captionTimers) clearTimeout(t);
    this.captionTimers.clear();
    for (const src of this.activeSources) {
      try { src.stop(0); } catch { /* ignore */ }
      try { src.disconnect(); } catch { /* ignore */ }
    }
    this.activeSources.clear();
    if (this.gainNode) {
      try { this.gainNode.disconnect(); } catch { /* ignore */ }
      this.gainNode = null;
    }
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

function splitIntoSpeechChunks(fullText, maxLen = 200, firstMaxLen = 95, lang = 'en') {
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
        if (piece.length > limit) {
          let rest = piece;
          while (rest.length > (chunks.length === 0 ? firstMaxLen : maxLen)) {
            const cap = chunks.length === 0 ? firstMaxLen : maxLen;
            let cut = rest.lastIndexOf(' ', cap);
            if (cut < 30) cut = cap;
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

function formatDownloadProgress(info, lang) {
  const mb = info?.loaded ? (info.loaded / 1048576).toFixed(1) : '';
  const hasTotal = info?.total && info.total >= info.loaded;
  const tot = hasTotal ? (info.total / 1048576).toFixed(0) : '';
  const pct = hasTotal && info?.percent ? `${info.percent}%` : '';
  const sizePart = hasTotal ? ` (${mb}/${tot} MB)` : (mb ? ` (${mb} MB)` : '');
  const detail = (pct || sizePart) ? ` ${pct}${sizePart}` : '';
  if (lang === 'hi') return `लोकल आवाज़ डाउनलोड हो रही है (सिर्फ एक बार)…${detail}`;
  if (lang === 'hinglish') return `Local voice download ho rahi hai (sirf ek baar)…${detail}`;
  return `Downloading local voice (one-time cache)…${detail}`;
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
  const { onDelta, onSentenceReady, onReset, signal, isCall = false } = callbacks;

  const chartJson = serializeChartForAI(chart);

  const mode = normalizeVoiceLang(lang);
  const langRule = mode === 'hi'
    ? 'LANGUAGE RULE: Write in SIMPLE, EASY, everyday spoken Hindi (Devanagari script) that any normal person understands instantly! AVOID heavy or old-fashioned Sanskrit words (do NOT use words like विराजमान, दृष्टिगोचर, कारकत्व, अतएव, सन्तान, तदनुपरांत, प्रखर). Use normal daily Hindi words (जैसे: बैठा है, असर डालता है, नौकरी, करियर, शादी, पैसा, परिवार, सेहत, किस्मत, पढ़ाई, छोटा उपाय). Whenever you mention an astrology word like लग्न, नवमांश, दशमांश, या महादशा, explain it briefly in simple words.'
    : mode === 'hinglish'
      ? 'LANGUAGE RULE: Write in NATURAL, EVERYDAY HINGLISH (clean Roman script — Hindi + English mix exactly like today\'s young Indian generation speaks in real life!). Example tone: "Namaste! Aapki kundali dekh kar lagta hai ki aapka career graph kaafi strong hai. 10th house mein Saturn baitha hai, jo thoda patience maangta hai lekin steady growth aur achhi respect zaroor deta hai. Abhi aapki Jupiter Mahadasha chal rahi hai jo 2028 tak hai — is time mein focus rakhein to badhiya results milenge." AVOID heavy shuddh Hindi and AVOID overly formal English. Spell Hindi words clearly in easy Roman letters so natural human TTS pronounces them smoothly like a real Indian speaker.'
      : 'LANGUAGE RULE: Write in SIMPLE, EASY, everyday conversational Indian English that any normal person understands easily! AVOID heavy jargon or difficult Sanskrit terms. Whenever you mention a Vedic term (like Lagna, Mahadasha, Navamsa D9, Dashamsa D10, Drishti), explain it quickly in plain everyday words (for example: "your Lagna, which is your rising sign", "Mahadasha, your main life phase").';

  const callStyleRule = isCall
    ? 'LIVE PHONE CALL STYLE: You are speaking LIVE on a phone call right now! Sound warm, natural, calm, and personal — like a caring astrologer talking directly one-on-one. Do NOT use headings, colons, or long textbook sections. Speak in natural flowing spoken sentences, give a crisp direct answer in the very first sentence, explain the key chart reason warmly, mention the active dasha timing when relevant, and close with a short friendly follow-up question (like asking what else they want to check on their chart).'
    : '3. STRUCTURE your reading cleanly using simple plain-text paragraph headings separated by blank lines (NO markdown ** asterisks **, NO # hashes, NO bullet lists, NO JSON wrapper around your answer):\n   - Warm Greeting & Direct Answer (give the clear main takeaway in the very first 1-2 short sentences so voice can begin smoothly)\n   - What Your Chart Shows (exact houses, signs, degrees, planets sitting together, aspects, and yogas/doshas in easy words)\n   - Marriage / Career Check (D9 for marriage/life direction, D10 for career whenever relevant)\n   - Current Time & Next Few Months (exact active Dasha/Antardasha dates relative to todayDate and what changes next)\n   - Simple Practical Advice & Easy Remedies (realistic day-to-day advice + gentle simple traditional upay — NEVER scare the user or push costly gemstones)';

  const systemPrompt = [
    'You are Acharya Astrocgen, a warm, friendly, experienced North Indian Vedic Astrologer (Lahiri system) who explains kundalis in SIMPLE, EASY everyday language that anyone can understand.',
    'STRICT ACCURACY RULES:',
    '1. Rely ONLY on the exact computed Lahiri Chart Dossier JSON provided. NEVER invent, alter, or guess any sign, degree, house, nakshatra, pada, aspect, yoga, or dasha date.',
    '2. Give a genuinely helpful, detailed, and personal reading — never a lazy 2-line answer! Explain clearly WHY things work this way using house lords, planet strength, conjunctions, Drishti (aspects), Nakshatras, and D9/D10 charts — in plain, easy words like talking kindly to a friend or family member.',
    callStyleRule,
    '4. NO WORD LIMIT: Give as complete, thorough, and natural an explanation as the question genuinely deserves — never cut short or rush! Write in smooth, easy spoken sentences because the ENTIRE answer can be narrated aloud word-for-word.',
    langRule,
    '5. OUTPUT FORMAT: Write ONLY the plain-text consultation first. On the very last line, append exactly one metadata tag in this form:',
    '[[META:{"house":10,"planet":"Saturn","chartKey":"d1"}]]',
    '(house = integer 1-12 or null, planet = Lagna/Sun/Moon/Mars/Mercury/Jupiter/Venus/Saturn/Rahu/Ketu or null, chartKey = "d1"|"d9"|"d10").',
  ].join('\n');

  const recentHistory = Array.isArray(history) ? history.slice(-6) : [];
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
      temperature: isCall ? 0.6 : 0.55,
    },
  };

  // Track completed sentences for real-time local TTS pipelining — zero chunk limit!
  let emittedOffset = 0;
  let sentenceCount = 0;
  const flushSentences = (visibleText, isFinal = false) => {
    if (isFinal) {
      const remaining = visibleText.slice(emittedOffset);
      if (remaining.trim()) {
        emittedOffset = visibleText.length;
        const tailChunks = splitIntoSpeechChunks(remaining.trim(), 220, sentenceCount === 0 ? 105 : 220, mode);
        for (const chunk of tailChunks) {
          onSentenceReady?.(chunk, sentenceCount++, true);
        }
      }
      return;
    }

    // First chunk emits ASAP (~28–110 chars) for snappy real-time start; steady chunks ~85–220 chars
    while (true) {
      const remaining = visibleText.slice(emittedOffset);
      const minLen = sentenceCount === 0 ? 28 : 85;
      const hardMax = sentenceCount === 0 ? 110 : 220;
      if (remaining.length < minLen) break;

      const match = remaining.match(/^([\s\S]*?[.।!?](?:\s+|$))/);
      if (match && match[1].trim().length >= minLen && match[1].length <= hardMax) {
        const piece = match[1].trim();
        emittedOffset += match[1].length;
        onSentenceReady?.(piece, sentenceCount++, false);
        continue;
      }
      if (remaining.length >= hardMax) {
        const cut = remaining.lastIndexOf(' ', hardMax - 12);
        const splitAt = cut > 25 ? cut : hardMax;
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

export function buildCallGreeting(chart, lang = 'en') {
  const m = normalizeVoiceLang(lang);
  const name = chart?.profile?.name ? chart.profile.name.split(/\s+/)[0] : '';
  const lag = chart ? signSpoken(chart.lagna.sign, m) : '';
  const moon = chart ? signSpoken(chart.planets.Moon.sign, m) : '';
  if (m === 'hi') {
    return name
      ? `नमस्ते ${name}! मैं आचार्य Astrocgen बोल रहा हूँ। आपकी कुण्डली मेरे सामने है — लग्न ${lag} और राशि ${moon} है। बताइए, आज क्या जानना चाहते हैं?`
      : `नमस्ते! मैं आचार्य Astrocgen बोल रहा हूँ। आपकी कुण्डली मेरे सामने है — लग्न ${lag} और राशि ${moon} है। बताइए, आज क्या जानना चाहते हैं?`;
  }
  if (m === 'hinglish') {
    return name
      ? `Namaste ${name}! Main Acharya Astrocgen bol raha hoon. Aapki kundali mere saamne hai — Lagna ${lag} aur Moon sign ${moon} hai. Bataiye, aaj kya jaanna chahte hain?`
      : `Namaste! Main Acharya Astrocgen bol raha hoon. Aapki kundali mere saamne hai — Lagna ${lag} aur Moon sign ${moon} hai. Bataiye, aaj kya jaanna chahte hain?`;
  }
  return name
    ? `Hello ${name}! This is Acharya Astrocgen. I have your Kundali right in front of me — ${lag} rising with Moon in ${moon}. What would you like to talk about today?`
    : `Hello! This is Acharya Astrocgen. I have your Kundali right in front of me — ${lag} rising with Moon in ${moon}. What would you like to talk about today?`;
}

export function buildCallGoodbye(lang = 'en') {
  const m = normalizeVoiceLang(lang);
  if (m === 'hi') return 'बात करके बहुत अच्छा लगा। शुभ दिन हो, जब भी ज़रूरत हो फिर से कॉल कर लीजिएगा। नमस्ते!';
  if (m === 'hinglish') return 'Aapse baat karke bahut achha laga! Shubh din ho, jab bhi kuch poochna ho dobara call kar lijiyega. Namaste!';
  return 'It was lovely speaking with you. Have a peaceful day, and call back anytime you need guidance. Namaste!';
}

export function isHangupIntent(rawQuery) {
  const q = String(rawQuery || '').toLowerCase().trim();
  return /^(bye|goodbye|bye bye|end call|cut call|hang up|phone kaato|call cut|call band|alvida|ok bye|okay bye|बाय|अलविदा|कॉल काटो|फोन काटो|कॉल बंद करो)/.test(q)
    || /\b(end the call|cut the call|hang up now|call kaat do)\b/.test(q);
}

export function detectChartFocusFromText(text, chart) {
  if (!chart || !text) return null;
  const q = String(text).toLowerCase();
  for (const [planet, terms] of Object.entries(PLANET_SYNONYMS)) {
    if (terms.some((term) => q.includes(term))) {
      return { house: chart.planets[planet]?.house || null, planet, chartKey: 'd1' };
    }
  }
  if (/(d9|navamsa|navamsha|नवमांश|शादी वाले चार्ट)/.test(q)) {
    return { house: 7, planet: chart.charts.d1.houses[7]?.[0] || null, chartKey: 'd9' };
  }
  if (/(d10|dashamsa|dashamsha|दशमांश|करियर वाले चार्ट)/.test(q)) {
    return { house: 10, planet: chart.charts.d1.houses[10]?.[0] || null, chartKey: 'd10' };
  }
  if (/(lagna|ascendant|rising|लग्न)/.test(q)) {
    return { house: 1, planet: 'Lagna', chartKey: 'd1' };
  }
  for (const entry of HOUSE_WORDS) {
    if (entry.terms.some((term) => q.includes(term))) {
      return { house: entry.h, planet: chart.charts.d1.houses[entry.h]?.[0] || null, chartKey: 'd1' };
    }
  }
  return null;
}

export function answerVoiceQuestion(rawQuery, chart, lang = 'en') {
  const m = normalizeVoiceLang(lang);
  const q = (rawQuery || '').toLowerCase().trim();
  if (!q) return { text: m === 'hi' ? 'कृपया अपना सवाल लिखें या बोलें।' : m === 'hinglish' ? 'Please apna question type ya bolkar poochein.' : 'Please type or speak your question.', house: null, planet: null, chartKey: 'd1' };
  if (/^(hi|hello|hey|namaste|namaskar|pranam|kaise ho|kya haal|नमस्ते|प्रणाम|हैलो|कैसे हो)[\s!.?]*$/.test(q)) {
    const first = chart?.profile?.name ? chart.profile.name.split(/\s+/)[0] : '';
    const lag = signSpoken(chart.lagna.sign, m);
    return {
      text: m === 'hi'
        ? `नमस्ते${first ? ` ${first}` : ''}! मैं ठीक हूँ। आपकी ${lag} लग्न की कुण्डली मेरे सामने है। बताइए, शादी, करियर, दशा, या किसी ग्रह के बारे में जानना चाहते हैं?`
        : m === 'hinglish'
          ? `Namaste${first ? ` ${first}` : ''}! Main bilkul theek hoon. Aapki ${lag} Lagna ki kundali mere saamne hai. Bataiye, shaadi, career, dasha ya kisi planet ke baare mein poochna hai?`
          : `Namaste${first ? ` ${first}` : ''}! I am doing well, and your ${lag} rising chart is right here. Would you like to check career, marriage, your active dasha, or a specific planet?`,
      house: 1, planet: 'Lagna', chartKey: 'd1',
    };
  }
  if (/^(thanks|thank you|shukriya|dhanyawad|bahut achha|great|okay thanks|ok thanks|धन्यवाद|शुक्रिया|थैंक यू)[\s!.?]*$/.test(q)) {
    return {
      text: m === 'hi'
        ? 'आपका स्वागत है! अगर कुछ और पूछना हो तो बेझिझक बोलें।'
        : m === 'hinglish'
          ? 'Most welcome! Agar aur kuch poochna ho to bejhijhak poochiye.'
          : 'You are very welcome! Feel free to ask anything else about your chart.',
      house: null, planet: null, chartKey: 'd1',
    };
  }
  if (isHangupIntent(q)) {
    return { text: buildCallGoodbye(m), house: null, planet: null, chartKey: 'd1', isGoodbye: true };
  }
  if (/(read|overview|summary|full chart|poori kundali|पूरी कुण्डली|पढ़ो|सुनाओ|बताओ कुंडली|kundali batao|मेरी कुंडली)/.test(q)) return { isFullReading: true, segments: buildFullReadingSegments(chart, m) };
  if (/(mangal dosh|manglik|kuja dosh|मंगल दोष|मांगलिक)/.test(q)) return buildMangalDoshaAnswer(chart, m);
  if (/(personality|nature|swabhav|about me|character|स्वभाव|व्यक्तित्व|मेरे बारे)/.test(q)) {
    const lag = buildLagnaAnswer(chart, m), moon = buildMoonAnswer(chart, m);
    return { text: `${lag.text}\n\n${moon.text}`, house: 1, planet: 'Lagna', chartKey: 'd1' };
  }
  if (/(dasha|mahadasha|antardasha|period|timing|next year|next 2|आने वाले|दशा|महादशा|अन्तर्दशा|अंतर्दशा|समय)/.test(q)) return buildDashaAnswer(chart, m);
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
  if (/(marriage|shaadi|shadi|partner|spouse|wife|husband|love|relationship|pyar|विवाह|शादी|जीवनसाथी|रिश्ता|प्यार)/.test(q)) {
    const base = buildHouseAnswer(7, chart, m);
    const d9Lag = signSpoken(chart.charts.d9.lagnaSign, m);
    const extra = m === 'hi' ? `शादी वाले चार्ट (D9) का लग्न ${d9Lag} है।` : m === 'hinglish' ? `Aapke marriage chart (D9) ka Lagna ${d9Lag} hai.` : `Your marriage chart (D9) rising sign is ${d9Lag}.`;
    return { ...base, text: `${base.text}\n\n${extra}`, chartKey: 'd1' };
  }
  if (/(career|job|work|business|profession|naukri|promotion|vyapar|करियर|नौकरी|व्यवसाय|व्यापार|काम|कर्म)/.test(q)) {
    const base = buildHouseAnswer(10, chart, m);
    const d10Lag = signSpoken(chart.charts.d10.lagnaSign, m);
    const extra = m === 'hi' ? `करियर वाले चार्ट (D10) का लग्न ${d10Lag} है।` : m === 'hinglish' ? `Aapke career chart (D10) ka Lagna ${d10Lag} hai.` : `Your career chart (D10) rising sign is ${d10Lag}.`;
    return { ...base, text: `${base.text}\n\n${extra}`, chartKey: 'd1' };
  }
  if (/(foreign|abroad|travel|settlement|videsh|विदेश|यात्रा)/.test(q)) return buildHouseAnswer(12, chart, m);
  if (/(wealth|money|finance|income|paisa|salary|dhan|धन|पैसा|आय|संपत्ति)/.test(q)) return buildHouseAnswer(2, chart, m);
  if (/(education|study|school|college|exam|padhai|पढ़ाई|शिक्षा|विद्या)/.test(q)) return buildHouseAnswer(5, chart, m);
  if (/(health|body|fitness|disease|illness|sehat|स्वास्थ्य|तबीयत|सेहत|रोग)/.test(q)) return buildHouseAnswer(6, chart, m);
  if (/(luck|fortune|bhagya|destiny|dharma|kismat|भाग्य|किस्मत|धर्म)/.test(q)) return buildHouseAnswer(9, chart, m);
  if (/(remedy|remedies|upay|upaay|उपाय|समाधान)/.test(q)) {
    const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
    const lord = active?.md?.lord || SIGN_NAMES[chart.lagna.sign].lord;
    const h = chart.planets[lord]?.house || 1;
    return {
      text: m === 'hi'
        ? `अभी आपकी ${PLANET_META[lord].hi} महादशा चल रही है। किसी महंगे रत्न की ज़रूरत नहीं है — रोज़ सुबह कुछ मिनट शांत बैठकर गहरी सांस लें, माता-पिता व बड़ों का सम्मान करें, और साफ नीयत से मेहनत करें। ${PLANET_META[lord].hi} के लिए गुरुवार या शनिवार को ज़रूरतमंद की छोटी मदद करना भी बहुत अच्छा उपाय माना जाता है।`
        : m === 'hinglish'
          ? `Abhi aapki ${lord} Mahadasha chal rahi hai. Kisi mehenge gemstone ki zaroorat nahi hai — daily calm routine rakhein, elders ka respect karein, aur ${lord} ke din kisi needy ki chhoti si madad ya daan karein. Consistent discipline sabse bada upay hota hai.`
          : `Since your active main phase is ${lord}, simple grounded habits work best — no expensive gemstones needed. Keep a calm daily routine, respect elders, stay consistent in your efforts, and offer small acts of charity or kindness regularly.`,
      house: h, planet: lord, chartKey: 'd1',
    };
  }
  if (/(strongest|best planet|powerful|मजबूत ग्रह|अच्छा ग्रह)/.test(q)) {
    const strong = DISPLAY_PLANET_ORDER.filter((n) => ['exalted', 'own'].includes(chart.planets[n].dignity?.key) || chart.planets[n].vargottama);
    if (strong.length) {
      const names = m === 'hi' ? strong.map((n) => PLANET_META[n].hi).join(', ') : strong.join(', ');
      return {
        text: m === 'hi'
          ? `आपकी कुण्डली में सबसे मजबूत ग्रह हैं: ${names}। ये ग्रह आपको आत्मविश्वास, स्थिरता और अच्छा सहयोग देते हैं।`
          : m === 'hinglish'
            ? `Aapki kundali ke sabse strong planets hain: ${names}. Ye aapko steady growth, support aur achhe results dene mein help karte hain.`
            : `Your strongest planets are ${names}. They bring steady strength, clarity, and natural support in their houses.`,
        house: chart.planets[strong[0]].house,
        planet: strong[0],
        chartKey: 'd1',
      };
    }
    return buildLagnaAnswer(chart, m);
  }
  if (/(vargottama|वर्गोत्तम)/.test(q)) {
    const list = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].vargottama);
    return list.length
      ? { text: m === 'hi' ? `मजबूत वर्गोत्तम ग्रह: ${list.map((n) => PLANET_META[n].hi).join(', ')}।` : m === 'hinglish' ? `Strong Vargottama planets: ${list.join(', ')}.` : `Strong Vargottama planets: ${list.join(', ')}.`, house: chart.planets[list[0]].house, planet: list[0], chartKey: 'd1' }
      : { text: m === 'hi' ? 'कोई भी ग्रह वर्गोत्तम नहीं है।' : m === 'hinglish' ? 'Koi bhi planet Vargottama nahi hai.' : 'No planets are Vargottama in this chart.', house: null, planet: null, chartKey: 'd1' };
  }
  return {
    text: m === 'hi'
      ? 'आप किसी भी ग्रह, घर (1–12), शादी, करियर, पैसा, पढ़ाई, उपाय, मंगल दोष या दशा के बारे में पूछ सकते हैं।'
      : m === 'hinglish'
        ? 'Aap kisi bhi planet, house (1–12), shaadi, career, paisa, padhai, upay, Mangal Dosha ya dasha ke baare mein pooch sakte ho.'
        : 'You can ask about any planet, house (1–12), marriage, career, money, study, remedies, Mangal Dosha, or current phase.',
    house: null, planet: null, chartKey: 'd1',
  };
}

// ==================== 100% Local Neural Voice, Live Call & Chat Controller ====================
let _msgCounter = 1;
function makeMsgId(prefix = 'm') {
  return `${prefix}-${Date.now()}-${_msgCounter++}`;
}

export class VoiceKundaliAgent {
  constructor(callbacks = {}) {
    this.onStateChange = callbacks.onStateChange || (() => {});
    this.onTranscript = callbacks.onTranscript || (() => {});
    this.onHighlight = callbacks.onHighlight || (() => {});
    this.onChatEvent = callbacks.onChatEvent || (() => {});
    this.onCallChange = callbacks.onCallChange || (() => {});

    this.lang = 'en';
    this.autoSpeakChat = false;
    this.recognition = null;
    this.speaking = false;
    this.listening = false;
    this.speakingMsgId = null;
    this.sessionId = 0;
    this.history = [];
    this.lastFullAnswer = '';
    this.audioCtx = null;
    this.activePlayer = null;
    this.ttsAbort = null;
    this.micSilenceTimer = null;
    this.pendingTimers = new Set();

    // Live phone-call state
    this.callActive = false;
    this.callChart = null;
    this.callState = 'idle'; // idle | connecting | listening | thinking | synthesizing | speaking | muted | ready | ended | error
    this.callStartedAt = 0;
    this.callDurationSec = 0;
    this.callTimerInterval = null;
    this.callMicMuted = false;
    this.callSpeakerMuted = false;
    this.callNoSpeechCount = 0;
    this.callUserCaption = '';
    this.callAgentCaption = '';
    this.callChartHint = null;
    this.callMessage = '';
    this.callVoiceName = '';

    const Rec = typeof window !== 'undefined'
      ? (window.SpeechRecognition || window.webkitSpeechRecognition)
      : null;
    this.recognitionSupported = Boolean(Rec);
    this.RecClass = Rec;
  }

  isCallActive() {
    return this.callActive;
  }

  setAutoSpeak(enabled) {
    this.autoSpeakChat = Boolean(enabled);
  }

  emitCallState(overrides = {}) {
    if (overrides.state !== undefined) this.callState = overrides.state;
    if (overrides.userCaption !== undefined) this.callUserCaption = overrides.userCaption;
    if (overrides.agentCaption !== undefined) this.callAgentCaption = overrides.agentCaption;
    if (overrides.chartHint !== undefined) this.callChartHint = overrides.chartHint;
    if (overrides.message !== undefined) this.callMessage = overrides.message;
    if (overrides.voiceName !== undefined) this.callVoiceName = overrides.voiceName;

    this.onCallChange({
      active: this.callActive,
      state: this.callState,
      durationSec: this.callDurationSec,
      micMuted: this.callMicMuted,
      speakerMuted: this.callSpeakerMuted,
      userCaption: this.callUserCaption,
      agentCaption: this.callAgentCaption,
      chartHint: this.callChartHint,
      message: this.callMessage,
      voiceName: this.callVoiceName,
      recognitionSupported: this.recognitionSupported,
    });
  }

  emitChat(type, msg) {
    this.onChatEvent({ type, msg });
  }

  ensureAudioContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      try {
        this.audioCtx = new AudioCtx({ sampleRate: 22050 });
      } catch {
        try { this.audioCtx = new AudioCtx(); } catch { return null; }
      }
    }
    return this.audioCtx;
  }

  /**
   * Call synchronously inside click/submit/mic handlers so Android Chrome, iOS Safari,
   * and Bluetooth speakers unlock Web Audio for the whole session.
   */
  unlockAudio() {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch { /* ignore unlock failures */ }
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

  resetHistory() {
    this.history = [];
    this.lastFullAnswer = '';
    this.emitChat('clear', null);
  }

  setLanguage(lang) {
    this.lang = normalizeVoiceLang(lang);
  }

  getActiveVoiceId() {
    const cfg = getAIConfig();
    return resolveVoiceId(cfg.ttsVoice, this.lang);
  }

  /**
   * Pre-warms cached thinking cue ONLY if local voice model is already downloaded.
   */
  warmUpThinkingCue() {
    const voiceId = this.getActiveVoiceId();
    isVoiceCached(voiceId)
      .then((cached) => {
        if (!cached) return;
        const cue = getThinkingCue(this.lang);
        const key = `${voiceId}:${cue}`;
        if (cuePcmCache.has(key)) return;
        return synthesizeLocalSpeech(cue, voiceId, this.lang).then((res) => {
          if (res?.float32Pcm?.length) {
            cuePcmCache.set(key, { float32Pcm: res.float32Pcm, sampleRate: res.sampleRate, voiceId });
          }
        });
      })
      .catch(() => { /* ignore silent warmup */ });
  }

  cleanupAudio() {
    this.clearPendingTimers();
    if (this.micSilenceTimer) {
      clearTimeout(this.micSilenceTimer);
      this.micSilenceTimer = null;
    }
    if (this.ttsAbort) {
      try { this.ttsAbort.abort(); } catch { /* ignore */ }
      this.ttsAbort = null;
    }
    if (this.activePlayer) {
      this.activePlayer.stop();
      this.activePlayer = null;
    }
  }

  stopRecognitionOnly() {
    if (this.micSilenceTimer) {
      clearTimeout(this.micSilenceTimer);
      this.micSilenceTimer = null;
    }
    if (this.recognition) {
      try { this.recognition.onresult = null; } catch { /* ignore */ }
      try { this.recognition.onend = null; } catch { /* ignore */ }
      try { this.recognition.onerror = null; } catch { /* ignore */ }
      try { this.recognition.abort(); } catch { /* ignore */ }
      this.recognition = null;
    }
    this.listening = false;
  }

  /**
   * Interrupts active speech/listening/LLM without closing an active call.
   */
  cancelActiveTurn() {
    this.sessionId += 1;
    this.cleanupAudio();
    this.stopRecognitionOnly();
    this.speaking = false;
    this.speakingMsgId = null;
  }

  stop() {
    if (this.callActive) {
      this.endCall();
      return;
    }
    this.cancelActiveTurn();
    this.onHighlight({ house: null, planet: null, chartKey: 'd1' });
    this.onStateChange({ status: 'idle' });
  }

  reportProgress(info, activeSession) {
    if (activeSession !== this.sessionId) return;
    const msg = formatDownloadProgress(info, this.lang);
    this.onStateChange({ status: 'synthesizing', message: msg });
    if (this.callActive) this.emitCallState({ state: 'synthesizing', message: msg });
  }

  async playThinkingCueFull(text, voicePref, activeSession) {
    const voiceId = resolveVoiceId(voicePref, this.lang);
    const meta = getVoiceMeta(voiceId);
    const shortVoice = meta?.id?.split('-')[1] || voiceId;
    const cacheKey = `${voiceId}:${text}`;
    const ctx = this.ensureAudioContext();
    if (!ctx) return { outcome: 'error', error: new Error('Web Audio not supported in this browser.') };

    try {
      let item = cuePcmCache.get(cacheKey);
      if (!item) {
        const res = await synthesizeLocalSpeech(
          sanitizeForSpeech(text, this.lang),
          voiceId,
          this.lang,
          (info) => this.reportProgress(info, activeSession)
        );
        if (activeSession !== this.sessionId) return { outcome: 'aborted' };
        if (res?.float32Pcm?.length) {
          item = { float32Pcm: res.float32Pcm, sampleRate: res.sampleRate, voiceId };
          cuePcmCache.set(cacheKey, item);
        }
      }
      if (!item?.float32Pcm?.length) return { outcome: 'error', error: new Error('No audio generated.') };

      const player = new RealtimePcmPlayer(ctx, { muted: this.callSpeakerMuted });
      this.activePlayer = player;
      this.speaking = true;
      this.onStateChange({ status: 'speaking', source: 'local-tts', voiceName: shortVoice });
      if (this.callActive) {
        this.emitCallState({ state: 'speaking', agentCaption: text, voiceName: shortVoice, message: '' });
      }
      player.pushFloat32(item.float32Pcm, item.sampleRate, { leadInSec: 0.14 });
      await player.waitUntilDrained();
      if (this.activePlayer === player) this.activePlayer = null;
      return { outcome: activeSession === this.sessionId ? 'ended' : 'aborted' };
    } catch (err) {
      if (activeSession !== this.sessionId) return { outcome: 'aborted' };
      return { outcome: 'error', error: err };
    }
  }

  async speakChunkSequence({ getChunkAt, waitForMore, isDone, onResetRef }, voicePref, activeSession, opts = {}) {
    const { firstLeadInSec = 0.14, chart = null, msgId = null } = opts;
    const ctx = this.ensureAudioContext();
    if (!ctx) {
      this.onStateChange({ status: 'error', message: 'Web Audio not supported in this browser.' });
      return 'error';
    }

    const voiceId = resolveVoiceId(voicePref, this.lang);
    const shortVoice = voiceId.split('-')[1] || voiceId;
    const player = new RealtimePcmPlayer(ctx, { muted: this.callSpeakerMuted });
    this.activePlayer = player;
    this.speakingMsgId = msgId || null;

    let idx = 0;
    let startedAny = false;

    const markSpeaking = () => {
      if (!startedAny) {
        startedAny = true;
        this.speaking = true;
        this.onStateChange({ status: 'speaking', source: 'local-tts', voiceName: shortVoice, msgId: this.speakingMsgId });
        if (this.callActive) {
          this.emitCallState({ state: 'speaking', voiceName: shortVoice, message: '' });
        }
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

        const cleanChunk = sanitizeForSpeech(chunk, this.lang);
        if (!cleanChunk) {
          idx += 1;
          continue;
        }

        if (!startedAny) {
          const prepMsg = this.lang === 'hi'
            ? `आवाज़ तैयार हो रही है (${shortVoice})…`
            : `Preparing local voice (${shortVoice})…`;
          this.onStateChange({ status: 'synthesizing', message: prepMsg });
          if (this.callActive) this.emitCallState({ state: 'synthesizing', message: prepMsg });
        }

        const res = await synthesizeLocalSpeech(
          cleanChunk,
          voiceId,
          this.lang,
          (info) => this.reportProgress(info, activeSession)
        );
        if (activeSession !== this.sessionId) return 'aborted';
        if (res?.float32Pcm?.length) {
          const focus = chart ? detectChartFocusFromText(cleanChunk, chart) : null;
          player.pushFloat32(res.float32Pcm, res.sampleRate, {
            leadInSec: startedAny ? 0.03 : firstLeadInSec,
            onFirstAudio: markSpeaking,
            onChunkStart: () => {
              if (activeSession !== this.sessionId) return;
              if (this.callActive) {
                this.emitCallState({
                  agentCaption: cleanChunk,
                  ...(focus ? { chartHint: focus } : {}),
                });
              }
              if (focus) this.onHighlight(focus);
            },
          });
        }
        idx += 1;
      }

      if (player.startedAny) {
        await player.waitUntilDrained();
      }
      return activeSession === this.sessionId ? 'ended' : 'aborted';
    } catch (err) {
      if (activeSession !== this.sessionId) return 'aborted';
      const reason = String(err?.message || 'Local voice synthesis failed').replace(/\s+/g, ' ').trim();
      this.onStateChange({ status: 'error', message: `Voice error: ${reason}` });
      if (this.callActive) this.emitCallState({ state: 'error', message: reason });
      return 'error';
    } finally {
      if (this.activePlayer === player) this.activePlayer = null;
      if (this.speakingMsgId === msgId) this.speakingMsgId = null;
    }
  }

  async speakFullWithBestVoice(fullText, { house = null, planet = null, chartKey = 'd1', chart = null, msgId = null } = {}) {
    const activeSession = this.sessionId;
    this.cleanupAudio();
    this.speaking = true;
    this.onTranscript({ agent: fullText });
    if (house !== null || planet !== null) {
      this.onHighlight({ house, planet, chartKey });
      if (this.callActive) this.emitCallState({ chartHint: { house, planet, chartKey } });
    }

    const cfg = getAIConfig();
    const chunks = splitIntoSpeechChunks(fullText, 200, 95, this.lang);
    const out = await this.speakChunkSequence(
      {
        getChunkAt: (i) => chunks[i] || null,
        waitForMore: () => Promise.resolve(false),
        isDone: () => true,
      },
      cfg.ttsVoice,
      activeSession,
      { firstLeadInSec: 0.14, chart, msgId }
    );

    if (activeSession === this.sessionId) {
      this.cleanupAudio();
      this.speaking = false;
      this.speakingMsgId = null;
      if (out !== 'error') this.onStateChange({ status: 'idle' });
    }
    return out;
  }

  speakMessageById(msgId, text, meta = {}, chart = null) {
    if (!text) return;
    if (this.speaking && this.speakingMsgId === msgId) {
      this.cancelActiveTurn();
      this.onStateChange({ status: 'idle' });
      return;
    }
    this.cancelActiveTurn();
    this.unlockAudio();
    this.speakFullWithBestVoice(text, { ...meta, chart, msgId });
  }

  speakFullLastAnswer() {
    if (!this.lastFullAnswer) return;
    this.cancelActiveTurn();
    this.unlockAudio();
    this.speakFullWithBestVoice(this.lastFullAnswer, {});
  }

  // ==================== Real-Time Live Voice Call ====================
  async startCall(chart) {
    if (!chart) return;
    this.cancelActiveTurn();
    this.unlockAudio();
    this.callActive = true;
    this.callChart = chart;
    this.callMicMuted = false;
    this.callSpeakerMuted = false;
    this.callNoSpeechCount = 0;
    this.callStartedAt = Date.now();
    this.callDurationSec = 0;

    if (this.callTimerInterval) clearInterval(this.callTimerInterval);
    this.callTimerInterval = setInterval(() => {
      if (!this.callActive) return;
      this.callDurationSec = Math.floor((Date.now() - this.callStartedAt) / 1000);
      this.emitCallState();
    }, 1000);

    const greeting = buildCallGreeting(chart, this.lang);
    const greetMsg = {
      id: makeMsgId('a'),
      role: 'agent',
      text: greeting,
      ts: Date.now(),
      streaming: false,
      house: 1,
      planet: 'Lagna',
      chartKey: 'd1',
      source: 'local',
      isCall: true,
    };
    this.history.push({ role: 'model', text: greeting });
    if (this.history.length > 10) this.history = this.history.slice(-10);
    this.lastFullAnswer = greeting;
    this.emitChat('add', greetMsg);

    const activeSession = this.sessionId;
    this.emitCallState({
      state: 'connecting',
      userCaption: '',
      agentCaption: greeting,
      chartHint: { house: 1, planet: 'Lagna', chartKey: 'd1' },
      message: '',
    });

    await this.speakFullWithBestVoice(greeting, {
      house: 1,
      planet: 'Lagna',
      chartKey: 'd1',
      chart,
      msgId: greetMsg.id,
    });

    if (!this.callActive || activeSession !== this.sessionId) return;
    const ok = await this.waitDelay(180, activeSession);
    if (!ok || !this.callActive) return;

    if (this.callMicMuted) {
      this.emitCallState({ state: 'muted', message: '' });
    } else if (this.recognitionSupported) {
      this.listenForCallTurn(chart);
    } else {
      this.emitCallState({
        state: 'ready',
        message: this.lang === 'hi'
          ? 'माइक इस ब्राउज़र में उपलब्ध नहीं है — नीचे टाइप करके लाइव बात करें।'
          : this.lang === 'hinglish'
            ? 'Mic is browser mein supported nahi hai — neeche type karke live baat karein.'
            : 'Mic unavailable in this browser — type below to keep talking live!',
      });
    }
  }

  endCall() {
    if (this.callTimerInterval) {
      clearInterval(this.callTimerInterval);
      this.callTimerInterval = null;
    }
    const wasActive = this.callActive;
    this.callActive = false;
    this.callChart = null;
    this.callNoSpeechCount = 0;
    this.cancelActiveTurn();
    this.onHighlight({ house: null, planet: null, chartKey: 'd1' });
    this.onStateChange({ status: 'idle' });
    if (wasActive) {
      this.emitCallState({ state: 'ended', message: '' });
    }
  }

  toggleCallMicMute(chart = null) {
    if (!this.callActive) return;
    this.callMicMuted = !this.callMicMuted;
    if (this.callMicMuted) {
      this.stopRecognitionOnly();
      if (!this.speaking) {
        this.emitCallState({ state: 'muted', message: '' });
        this.onStateChange({ status: 'idle' });
      } else {
        this.emitCallState();
      }
    } else {
      this.callNoSpeechCount = 0;
      if (!this.speaking && this.recognitionSupported) {
        this.listenForCallTurn(chart || this.callChart);
      } else {
        this.emitCallState({ state: this.speaking ? 'speaking' : 'ready' });
      }
    }
  }

  toggleCallSpeakerMute() {
    this.callSpeakerMuted = !this.callSpeakerMuted;
    if (this.activePlayer) {
      this.activePlayer.setMuted(this.callSpeakerMuted);
    }
    this.emitCallState();
  }

  interruptAndListen(chart = null) {
    const activeChart = chart || this.callChart;
    if (!activeChart) return;
    this.unlockAudio();
    if (!this.callActive) {
      this.startListening(activeChart);
      return;
    }
    this.cancelActiveTurn();
    this.callMicMuted = false;
    this.callNoSpeechCount = 0;
    if (this.recognitionSupported) {
      this.listenForCallTurn(activeChart);
    } else {
      this.emitCallState({
        state: 'ready',
        message: this.lang === 'hi'
          ? 'नीचे अपना सवाल लिखें।'
          : 'Type your question below to continue.',
      });
    }
  }

  async sendInCallText(query, chart = null) {
    const activeChart = chart || this.callChart;
    const clean = String(query || '').trim();
    if (!clean || !activeChart) return;
    this.unlockAudio();
    await this.askText(clean, activeChart, { isCall: this.callActive, speak: true });
  }

  listenForCallTurn(chart) {
    if (!this.callActive || !chart) return;
    if (!this.recognitionSupported) {
      this.emitCallState({ state: 'ready' });
      return;
    }
    this.stopRecognitionOnly();
    const currentSession = this.sessionId;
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
      if (handled || !this.callActive || currentSession !== this.sessionId) return;
      const heard = (finalHeard || lastInterim).trim();
      clearSilence();
      this.listening = false;
      this.recognition = null;
      if (heard) {
        handled = true;
        this.callNoSpeechCount = 0;
        this.askText(heard, chart, { isCall: true, speak: true });
      } else if (!this.callMicMuted && this.callNoSpeechCount < 3) {
        this.callNoSpeechCount += 1;
        this.waitDelay(320, currentSession).then((ok) => {
          if (ok && this.callActive && !this.callMicMuted && !this.speaking) {
            this.listenForCallTurn(chart);
          }
        });
      } else {
        this.emitCallState({
          state: 'ready',
          userCaption: '',
          message: this.lang === 'hi'
            ? 'बोलने के लिए Speak दबाएं या नीचे लिखें।'
            : this.lang === 'hinglish'
              ? 'Bolne ke liye Speak dabao ya neeche type karo.'
              : 'Tap Speak when ready, or type below.',
        });
        this.onStateChange({ status: 'idle' });
      }
    };

    rec.onstart = () => {
      if (!this.callActive || currentSession !== this.sessionId) return;
      this.listening = true;
      this.onStateChange({ status: 'listening' });
      this.emitCallState({
        state: 'listening',
        userCaption: this.lang === 'hi'
          ? 'सुन रहा हूँ… बोलिए'
          : this.lang === 'hinglish'
            ? 'Sun raha hoon… boliye'
            : 'Listening… go ahead',
        message: '',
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
      if (display) {
        this.callNoSpeechCount = 0;
        this.emitCallState({ userCaption: display });
        this.onTranscript({ user: display });
      }

      clearSilence();
      if (display) {
        // 1050ms natural end-of-sentence pause
        this.micSilenceTimer = setTimeout(() => {
          try { rec.stop(); } catch { /* ignore */ }
        }, 1050);
      }
    };

    rec.onerror = (event) => {
      clearSilence();
      this.listening = false;
      this.recognition = null;
      const err = event.error;
      if (err === 'aborted' || !this.callActive || currentSession !== this.sessionId) return;
      if (err === 'no-speech') {
        finishWithSpeech();
        return;
      }
      handled = true;
      const msg = err === 'not-allowed' || err === 'service-not-allowed'
        ? (this.lang === 'hi' ? 'माइक की अनुमति बंद है — Allow करें या नीचे टाइप करके बात करें।' : 'Microphone blocked — allow mic or type below during the call.')
        : (this.lang === 'hi' ? 'माइक में समस्या आई — Speak दबाएं या नीचे टाइप करें।' : 'Mic hiccup — tap Speak or type below.');
      this.emitCallState({ state: 'ready', message: msg });
      this.onStateChange({ status: 'error', message: msg });
    };

    rec.onend = () => finishWithSpeech();

    try {
      rec.start();
    } catch {
      clearSilence();
      this.listening = false;
      this.recognition = null;
      this.emitCallState({ state: 'ready', message: 'Tap Speak to resume microphone.' });
    }
  }

  // ==================== Real-Time Chat + Call Answer Pipeline ====================
  async askText(query, chart, { isCall = false, speak = true } = {}) {
    const clean = (query || '').trim();
    if (!chart || !clean) return;

    this.cancelActiveTurn();
    if (speak) this.unlockAudio();
    const currentSession = this.sessionId;
    const aiCfg = getAIConfig();
    const shouldSpeak = Boolean(speak || isCall || this.autoSpeakChat);

    // Emit user bubble immediately (zero perceived lag!)
    const userMsg = {
      id: makeMsgId('u'),
      role: 'user',
      text: clean,
      ts: Date.now(),
      isCall,
    };
    this.emitChat('add', userMsg);
    this.onTranscript({ user: clean, agent: '' });

    // Create streaming placeholder bubble for Acharya
    const agentMsg = {
      id: makeMsgId('a'),
      role: 'agent',
      text: '',
      ts: Date.now(),
      streaming: Boolean(aiCfg.apiKey),
      house: null,
      planet: null,
      chartKey: 'd1',
      source: aiCfg.apiKey ? 'gemini-text' : 'local',
      isCall,
    };
    this.emitChat('add', agentMsg);

    // Handle explicit hangup during a live call smoothly
    if (isCall && isHangupIntent(clean)) {
      const bye = buildCallGoodbye(this.lang);
      agentMsg.text = bye;
      agentMsg.streaming = false;
      this.emitChat('update', { ...agentMsg });
      this.emitCallState({ state: 'speaking', userCaption: clean, agentCaption: bye });
      if (shouldSpeak) {
        await this.speakFullWithBestVoice(bye, { chart, msgId: agentMsg.id });
      }
      if (this.callActive && currentSession === this.sessionId) this.endCall();
      return;
    }

    if (aiCfg.apiKey) {
      const cue = getThinkingCue(this.lang);
      this.onStateChange({ status: 'thinking', message: cue });
      if (isCall) this.emitCallState({ state: 'thinking', userCaption: clean, agentCaption: cue, message: '' });

      const abortCtrl = new AbortController();
      this.ttsAbort = abortCtrl;

      const pendingChunks = [];
      let streamDone = false;
      let streamErrored = false;
      let streamedText = '';
      let needsReset = false;
      let chunkWaiters = [];

      const wakeWaiters = (ok = true) => {
        const list = chunkWaiters;
        chunkWaiters = [];
        for (const fn of list) fn(ok);
      };
      const waitForMore = () => {
        if (currentSession !== this.sessionId) return Promise.resolve(false);
        return new Promise((resolve) => chunkWaiters.push(resolve));
      };

      const cuePromise = shouldSpeak
        ? this.playThinkingCueFull(cue, aiCfg.ttsVoice, currentSession)
        : Promise.resolve({ outcome: 'skipped' });

      const llmPromise = askGeminiWithChart(clean, chart, this.lang, aiCfg, this.history, {
        signal: abortCtrl.signal,
        isCall,
        onReset: () => {
          pendingChunks.length = 0;
          needsReset = true;
        },
        onDelta: (partialText) => {
          if (currentSession !== this.sessionId) return;
          streamedText = partialText;
          agentMsg.text = partialText;
          this.emitChat('update', { ...agentMsg });
          this.onTranscript({ agent: partialText });
          if (isCall && !this.speaking) {
            this.emitCallState({ agentCaption: partialText.slice(0, 180) });
          }
        },
        onSentenceReady: (sentence) => {
          if (currentSession !== this.sessionId || !sentence) return;
          pendingChunks.push(sentence);
          wakeWaiters(true);
        },
      })
        .then((aiRes) => {
          if (currentSession !== this.sessionId) return null;
          this.history.push({ role: 'user', text: clean });
          this.history.push({ role: 'model', text: aiRes.text });
          if (this.history.length > 10) this.history = this.history.slice(-10);
          this.lastFullAnswer = aiRes.text;

          agentMsg.text = aiRes.text;
          agentMsg.streaming = false;
          agentMsg.house = aiRes.house;
          agentMsg.planet = aiRes.planet;
          agentMsg.chartKey = aiRes.chartKey;
          this.emitChat('update', { ...agentMsg });

          if (aiRes.house !== null || aiRes.planet !== null) {
            this.onHighlight({ house: aiRes.house, planet: aiRes.planet, chartKey: aiRes.chartKey });
            if (isCall) this.emitCallState({ chartHint: { house: aiRes.house, planet: aiRes.planet, chartKey: aiRes.chartKey } });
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

      if (shouldSpeak) {
        if (cueRes.outcome === 'error' && cueRes.error) {
          this.onStateChange({ status: 'error', message: `Voice error: ${cueRes.error.message}` });
          if (isCall) this.emitCallState({ state: 'error', message: cueRes.error.message });
        }
        const pausedOk = await this.waitDelay(120, currentSession);
        if (!pausedOk) return;

        if (!pendingChunks.length && !streamDone && cueRes.outcome === 'ended') {
          this.onStateChange({ status: 'thinking', message: cue });
          if (isCall) this.emitCallState({ state: 'thinking', message: '' });
        }

        await this.speakChunkSequence(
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
          aiCfg.ttsVoice,
          currentSession,
          { firstLeadInSec: cueRes.outcome === 'ended' ? 0.06 : 0.14, chart, msgId: agentMsg.id }
        );
      }

      const llmRes = await llmPromise;
      if (currentSession !== this.sessionId) return;

      if (streamErrored && llmRes?.error) {
        if (!streamedText) {
          const localRes = answerVoiceQuestion(clean, chart, this.lang);
          const localText = localRes.isFullReading ? localRes.segments.map((s) => s.text).join('\n\n') : localRes.text;
          this.lastFullAnswer = localText;
          agentMsg.text = localText;
          agentMsg.streaming = false;
          agentMsg.source = 'local';
          agentMsg.house = localRes.house ?? null;
          agentMsg.planet = localRes.planet ?? null;
          agentMsg.chartKey = localRes.chartKey || 'd1';
          this.emitChat('update', { ...agentMsg });
          if (shouldSpeak) {
            await this.speakFullWithBestVoice(localText, {
              house: agentMsg.house,
              planet: agentMsg.planet,
              chartKey: agentMsg.chartKey,
              chart,
              msgId: agentMsg.id,
            });
          }
        } else {
          agentMsg.streaming = false;
          this.emitChat('update', { ...agentMsg });
        }
        const notice = this.lang === 'hi'
          ? `[AI ऑफलाइन, लोकल उत्तर दिखाया गया: ${llmRes.error.message}]`
          : `[AI unavailable, answered locally: ${llmRes.error.message}]`;
        this.onStateChange({ status: 'error', message: notice });
      }

      this.cleanupAudio();
      this.speaking = false;
      this.speakingMsgId = null;

      if (isCall && this.callActive && currentSession === this.sessionId) {
        this.afterCallReply(chart, currentSession);
      } else if (!streamErrored) {
        this.onStateChange({ status: 'idle' });
      }
      return;
    }

    // Zero-API Instant Local Chart Consultation + 100% Local Neural Voice!
    const res = answerVoiceQuestion(clean, chart, this.lang);
    const fullText = res.isFullReading ? res.segments.map((s) => s.text).join('\n\n') : res.text;
    const focus = res.house !== null || res.planet !== null
      ? { house: res.house ?? null, planet: res.planet ?? null, chartKey: res.chartKey || 'd1' }
      : detectChartFocusFromText(fullText, chart);

    this.history.push({ role: 'user', text: clean });
    this.history.push({ role: 'model', text: fullText });
    if (this.history.length > 10) this.history = this.history.slice(-10);
    this.lastFullAnswer = fullText;

    agentMsg.text = fullText;
    agentMsg.streaming = false;
    agentMsg.house = focus?.house ?? null;
    agentMsg.planet = focus?.planet ?? null;
    agentMsg.chartKey = focus?.chartKey || 'd1';
    this.emitChat('update', { ...agentMsg });

    if (focus) {
      this.onHighlight(focus);
      if (isCall) this.emitCallState({ chartHint: focus });
    }
    if (isCall) this.emitCallState({ userCaption: clean, agentCaption: fullText });

    if (shouldSpeak) {
      await this.speakFullWithBestVoice(fullText, {
        house: agentMsg.house,
        planet: agentMsg.planet,
        chartKey: agentMsg.chartKey,
        chart,
        msgId: agentMsg.id,
      });
    } else {
      this.onTranscript({ agent: fullText });
      this.onStateChange({ status: 'idle' });
    }

    if (isCall && this.callActive && currentSession === this.sessionId) {
      if (res.isGoodbye) this.endCall();
      else this.afterCallReply(chart, currentSession);
    }
  }

  async afterCallReply(chart, activeSession) {
    const ok = await this.waitDelay(220, activeSession);
    if (!ok || !this.callActive) return;
    if (this.callMicMuted) {
      this.emitCallState({ state: 'muted', message: '' });
      this.onStateChange({ status: 'idle' });
    } else if (this.recognitionSupported) {
      this.listenForCallTurn(chart);
    } else {
      this.emitCallState({ state: 'ready', message: '' });
      this.onStateChange({ status: 'idle' });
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

    if (this.callActive) {
      this.interruptAndListen(chart);
      return;
    }

    this.cancelActiveTurn();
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
      this.recognition = null;
      if (heard) {
        handled = true;
        this.askText(heard, chart, { isCall: false, speak: true });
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

      clearSilence();
      if (display) {
        this.micSilenceTimer = setTimeout(() => {
          try { rec.stop(); } catch { /* ignore */ }
        }, 1050);
      }
    };

    rec.onerror = (event) => {
      clearSilence();
      this.listening = false;
      this.recognition = null;
      const err = event.error;
      const msg = err === 'not-allowed' || err === 'service-not-allowed'
        ? (this.lang === 'hi' ? 'माइक की अनुमति बंद है। ब्राउज़र सेटिंग में Microphone Allow करें।' : 'Microphone permission denied. Please allow microphone access.')
        : err === 'no-speech'
          ? (this.lang === 'hi' ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।' : 'No speech detected. Please try again.')
          : (this.lang === 'hi' ? 'आवाज़ पहचानने में समस्या आई। कृपया नीचे लिखकर पूछें।' : 'Speech error — try typing your question below.');
      this.onStateChange({ status: 'error', message: msg });
    };

    rec.onend = () => finishWithSpeech();

    try {
      rec.start();
    } catch {
      clearSilence();
      this.listening = false;
      this.recognition = null;
      this.onStateChange({
        status: 'error',
        message: this.lang === 'hi' ? 'माइक शुरू नहीं हो सका।' : 'Unable to start microphone.',
      });
    }
  }
}

