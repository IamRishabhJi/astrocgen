// Astrocgen — Ultra-Light Local Neural TTS Engine (Paradee-8M v1.3 int8 · 24 kHz)
// - Distilled from Kokoro-82M into ONE single 8.5 MB int8 ONNX model for Hindi + English
// - Apache 2.0 · Runs smoothly on low-hardware phones & laptops (single-threaded WASM CPU)
// - One-time download cached permanently in browser Cache Storage for offline use
// - Zero API key, zero server, zero ongoing cost

import * as ortModule from 'onnxruntime-web/wasm';
import { createPiperPhonemize } from './espeakPhonemize.js';

const MODEL_BASE = 'https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.3/resolve/main';
const MODEL_URL = `${MODEL_BASE}/onnx/paradee_int8.onnx`;
const CONFIG_URL = `${MODEL_BASE}/config.json`;
const ONNX_WASM_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/';
const ESPEAK_WASM_URL = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm';
const ESPEAK_DATA_URL = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data';

const CACHE_NAME = 'astrocgen-voice-pack-v2';
const LEGACY_CACHE_NAME = 'astrocgen-local-tts-v1';

export const DEFAULT_VOICE_PREF = 'auto';
export const DEFAULT_LOCAL_VOICE_HI = 'hm_omega';
export const DEFAULT_LOCAL_VOICE_EN = 'af_heart';
export const VOICE_PACK_SIZE_LABEL = '~8.5 MB voice + ~18 MB language data (one-time)';

// Strictly Hindi & English voices included inside the single 8.5 MB Paradee-8M v1.3 int8 model
export const LOCAL_TTS_VOICES = [
  {
    id: 'auto',
    label: 'Auto Match (Calm Male HI · Natural Female EN)',
    labelHi: 'ऑटो चुनें (शांत पुरुष हिंदी · प्राकृतिक महिला अंग्रेज़ी)',
    lang: 'auto',
    voiceIndex: -1,
    sizeMB: 8.5,
  },
  {
    id: 'hm_omega',
    label: 'Hindi · Male (Calm & Clear)',
    labelHi: 'हिंदी · पुरुष (शांत व स्पष्ट)',
    lang: 'hi',
    espeakLang: 'hi',
    voiceIndex: 5,
    sizeMB: 8.5,
  },
  {
    id: 'hf_alpha',
    label: 'Hindi · Female (Warm & Soft)',
    labelHi: 'हिंदी · महिला (सौम्य व मधुर)',
    lang: 'hi',
    espeakLang: 'hi',
    voiceIndex: 4,
    sizeMB: 8.5,
  },
  {
    id: 'af_heart',
    label: 'English (US) · Female (Natural)',
    labelHi: 'अंग्रेज़ी (US) · महिला (प्राकृतिक)',
    lang: 'en',
    espeakLang: 'en-us',
    voiceIndex: 0,
    sizeMB: 8.5,
  },
  {
    id: 'am_puck',
    label: 'English (US) · Male (Friendly)',
    labelHi: 'अंग्रेज़ी (US) · पुरुष (सहज)',
    lang: 'en',
    espeakLang: 'en-us',
    voiceIndex: 2,
    sizeMB: 8.5,
  },
  {
    id: 'bf_isabella',
    label: 'English (UK) · Female (Calm)',
    labelHi: 'अंग्रेज़ी (UK) · महिला (शांत)',
    lang: 'en',
    espeakLang: 'en-gb',
    voiceIndex: 1,
    sizeMB: 8.5,
  },
  {
    id: 'bm_fable',
    label: 'English (UK) · Male (Warm)',
    labelHi: 'अंग्रेज़ी (UK) · पुरुष (सौम्य)',
    lang: 'en',
    espeakLang: 'en-gb',
    voiceIndex: 3,
    sizeMB: 8.5,
  },
];

const VOICE_MAP = new Map(LOCAL_TTS_VOICES.filter((v) => v.voiceIndex >= 0).map((v) => [v.id, v]));

export function resolveVoiceId(pref, lang = 'en') {
  if (pref && pref !== 'auto' && VOICE_MAP.has(pref)) return pref;
  return lang === 'hi' ? DEFAULT_LOCAL_VOICE_HI : DEFAULT_LOCAL_VOICE_EN;
}

export function getVoiceMeta(voiceId) {
  return VOICE_MAP.get(voiceId) || VOICE_MAP.get(DEFAULT_LOCAL_VOICE_EN);
}

// Persistent in-memory session & asset caches
let ortConfigured = false;
let phonemizerUrlsPromise = null;
let sharedEnginePromise = null;
let sharedEngine = null; // { session, config, vocab, sampleRate, urls }

async function openVoiceCache() {
  if (typeof caches === 'undefined') return null;
  try {
    // Clean up old larger Piper voice cache once if it exists
    caches.delete(LEGACY_CACHE_NAME).catch(() => {});
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

export async function isVoicePackCached() {
  const cache = await openVoiceCache();
  if (!cache) return false;
  try {
    const [m, c, d] = await Promise.all([
      cache.match(MODEL_URL),
      cache.match(CONFIG_URL),
      cache.match(ESPEAK_DATA_URL),
    ]);
    return Boolean(m && c && d);
  } catch {
    return false;
  }
}

// Compatibility helper kept for callers
export async function isVoiceCached() {
  return isVoicePackCached();
}

export async function clearLocalTtsCache() {
  sharedEngine = null;
  sharedEnginePromise = null;
  if (phonemizerUrlsPromise) {
    try {
      const urls = await phonemizerUrlsPromise;
      if (urls?.wasmUrl) URL.revokeObjectURL(urls.wasmUrl);
      if (urls?.dataUrl) URL.revokeObjectURL(urls.dataUrl);
    } catch { /* ignore */ }
    phonemizerUrlsPromise = null;
  }
  if (typeof caches !== 'undefined') {
    try {
      await Promise.all([caches.delete(CACHE_NAME), caches.delete(LEGACY_CACHE_NAME)]);
    } catch { /* ignore */ }
  }
}

async function fetchCachedArrayBuffer(url, onProgress, label = '') {
  const cache = await openVoiceCache();
  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        const buf = await cached.arrayBuffer();
        if (onProgress) onProgress({ label, loaded: buf.byteLength, total: buf.byteLength, percent: 100, cached: true });
        return buf;
      }
    } catch { /* fall through to network */ }
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}): ${label || url}`);

  const total = Number(res.headers.get('content-length')) || 0;
  let buffer;

  if (res.body && onProgress) {
    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      // Guard against gzipped CDN responses where decoded bytes > Content-Length
      const reliableTotal = total > 0 && loaded <= total ? total : 0;
      onProgress({
        label,
        loaded,
        total: reliableTotal,
        percent: reliableTotal ? Math.min(99, Math.round((loaded / reliableTotal) * 100)) : 0,
      });
    }
    const merged = new Uint8Array(loaded);
    let off = 0;
    for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
    buffer = merged.buffer;
  } else {
    buffer = await res.arrayBuffer();
    if (onProgress) onProgress({ label, loaded: buffer.byteLength, total: buffer.byteLength, percent: 100 });
  }

  if (cache) {
    try {
      await cache.put(
        url,
        new Response(buffer, {
          status: 200,
          headers: { 'Content-Type': res.headers.get('content-type') || 'application/octet-stream' },
        })
      );
    } catch { /* storage quota full — still works in memory */ }
  }

  return buffer;
}

function getOrt() {
  const ort = ortModule.default || ortModule;
  if (!ortConfigured && ort.env?.wasm) {
    ort.env.wasm.wasmPaths = ONNX_WASM_BASE;
    // Stay single-threaded for ultra-low RAM & GitHub Pages compatibility (no COOP/COEP headers)
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.simd = true;
    ort.env.wasm.proxy = false;
    ortConfigured = true;
  }
  return ort;
}

async function getPhonemizerUrls(onProgress) {
  if (phonemizerUrlsPromise) return phonemizerUrlsPromise;
  phonemizerUrlsPromise = (async () => {
    const [wasmBuf, dataBuf] = await Promise.all([
      fetchCachedArrayBuffer(ESPEAK_WASM_URL, null, 'Pronunciation engine'),
      fetchCachedArrayBuffer(ESPEAK_DATA_URL, onProgress, 'Language data'),
    ]);
    return {
      wasmUrl: URL.createObjectURL(new Blob([wasmBuf], { type: 'application/wasm' })),
      dataUrl: URL.createObjectURL(new Blob([dataBuf], { type: 'application/octet-stream' })),
    };
  })().catch((err) => {
    phonemizerUrlsPromise = null;
    throw err;
  });
  return phonemizerUrlsPromise;
}

/**
 * Downloads, caches permanently, and initializes the single 8.5 MB Paradee-8M v1.3 int8 model.
 * Reports unified 0..100% progress across the model + language data pack.
 */
export async function ensureLocalVoiceReady(voiceId = DEFAULT_LOCAL_VOICE_EN, onProgress) {
  void voiceId;
  if (sharedEngine) return sharedEngine;
  if (sharedEnginePromise) return sharedEnginePromise;

  const p = (async () => {
    let failed = false;
    let modelLoaded = 0;
    let modelTotal = 8462503;
    let dataLoaded = 0;
    let dataTotal = 18000000;

    const emitCombined = (label) => {
      if (failed || !onProgress) return;
      const tot = modelTotal + dataTotal;
      const got = Math.min(tot, modelLoaded + dataLoaded);
      const percent = Math.min(99, Math.max(1, Math.round((got / tot) * 100)));
      onProgress({ label, loaded: got, total: tot, percent });
    };

    try {
      const ort = getOrt();
      const [urls, configBuf, modelBuf] = await Promise.all([
        getPhonemizerUrls((info) => {
          dataLoaded = info.loaded || dataLoaded;
          if (info.total) dataTotal = info.total;
          emitCombined('Language data');
        }),
        fetchCachedArrayBuffer(CONFIG_URL, null, 'Voice config'),
        fetchCachedArrayBuffer(MODEL_URL, (info) => {
          modelLoaded = info.loaded || modelLoaded;
          if (info.total) modelTotal = info.total;
          emitCombined('Voice model (8.5 MB)');
        }, 'Voice model (8.5 MB)'),
      ]);

      const config = JSON.parse(new TextDecoder().decode(configBuf));
      const session = await ort.InferenceSession.create(modelBuf, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });

      sharedEngine = {
        session,
        config,
        vocab: config.vocab || {},
        voices: config.voices || [],
        sampleRate: config.sample_rate || 24000,
        urls,
      };
      if (onProgress) onProgress({ label: 'Ready', loaded: modelTotal + dataTotal, total: modelTotal + dataTotal, percent: 100 });
      return sharedEngine;
    } catch (err) {
      failed = true;
      throw err;
    }
  })();

  sharedEnginePromise = p;
  try {
    return await p;
  } finally {
    sharedEnginePromise = null;
  }
}

export async function downloadVoicePack(onProgress) {
  return ensureLocalVoiceReady(DEFAULT_LOCAL_VOICE_HI, onProgress);
}

/**
 * Converts text into IPA string using bundled eSpeak-NG WASM, then maps to Kokoro/Paradee token IDs.
 */
async function textToParadeeIds(text, espeakLang, vocab, urls) {
  const inputJson = JSON.stringify([{ text: String(text || '').trim() }]);
  const rawIpa = await new Promise((resolve, reject) => {
    let ipa = '';
    const errLines = [];
    let settled = false;

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };

    createPiperPhonemize({
      print: (line) => {
        if (!line || !String(line).trim().startsWith('{')) return;
        try {
          const parsed = JSON.parse(String(line).trim());
          if (Array.isArray(parsed?.phonemes)) {
            ipa = parsed.phonemes.join('');
          }
        } catch { /* ignore non-JSON lines */ }
      },
      printErr: (msg) => {
        if (msg) errLines.push(String(msg));
      },
      locateFile: (file) => {
        if (file.endsWith('.wasm')) return urls.wasmUrl;
        if (file.endsWith('.data')) return urls.dataUrl;
        return file;
      },
    })
      .then((mod) => {
        try {
          mod.callMain([
            '-l',
            espeakLang,
            '--input',
            inputJson,
            '--espeak_data',
            '/espeak-ng-data',
          ]);
        } catch (err) {
          if (!ipa) {
            finish(err instanceof Error ? err : new Error(errLines.join(' ') || 'Phonemization failed'));
            return;
          }
        }
        if (!ipa) {
          finish(new Error(errLines.join(' ') || 'No phonemes generated'));
          return;
        }
        finish(null, ipa);
      })
      .catch(finish);
  });

  // Apply Kokoro/Paradee IPA normalization rules
  let norm = rawIpa
    .replace(/d\u0292/g, '\u02a4') // dʒ -> ʤ
    .replace(/t\u0283/g, '\u02a7') // tʃ -> ʧ
    .replace(/dz/g, '\u02a3')      // dz -> ʣ
    .replace(/ts/g, '\u02a6')      // ts -> ʦ
    .replace(/-/g, '');

  if (espeakLang === 'en-us' || espeakLang === 'en-gb') {
    norm = norm
      .replace(/eɪ/g, 'A')
      .replace(/aɪ/g, 'I')
      .replace(/aʊ/g, 'W')
      .replace(/ɔɪ/g, 'Y')
      .replace(/əʊ/g, 'Q')
      .replace(/oʊ/g, 'O')
      .replace(/(\S)\u0329/g, 'ᵊ$1');
    if (espeakLang === 'en-us') {
      norm = norm
        .replace(/ɚ/g, 'əɹ')
        .replace(/ɜː(?!ɹ)/g, 'ɜɹ')
        .replace(/ː/g, '')
        .replace(/ɾ/g, 'T');
    }
  } else {
    norm = norm.replace(/[ɭɫ]/g, 'l');
  }

  norm = norm.trim();
  const ids = [];
  for (const ch of norm) {
    const id = vocab[ch];
    if (id !== undefined) ids.push(id);
  }
  if (!ids.length) return null;
  // Cap at 509 content tokens + [0, ...ids, 0] = 511 (Paradee max 512)
  const clipped = ids.length > 509 ? ids.slice(0, 509) : ids;
  return [0, ...clipped, 0];
}

/**
 * Synthesizes a text chunk locally into 24 kHz Float32 mono PCM using Paradee-8M v1.3 int8.
 */
export async function synthesizeLocalSpeech(text, voicePref, lang = 'en', onProgress, speed = 1.0) {
  const clean = String(text || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[*_`~#<>|[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || !/[\p{L}\p{N}]/u.test(clean)) {
    return { float32Pcm: new Float32Array(0), sampleRate: 24000, voiceId: '' };
  }

  const voiceId = resolveVoiceId(voicePref, lang);
  const meta = getVoiceMeta(voiceId);
  const engine = await ensureLocalVoiceReady(voiceId, onProgress);
  const ort = getOrt();

  const ids = await textToParadeeIds(clean, meta.espeakLang, engine.vocab, engine.urls);
  if (!ids || !ids.length) {
    return { float32Pcm: new Float32Array(0), sampleRate: engine.sampleRate, voiceId: meta.id };
  }

  const feeds = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, (v) => BigInt(v)), [1, ids.length]),
    speed: new ort.Tensor('float32', Float32Array.from([Math.max(0.75, Math.min(1.3, Number(speed) || 1.0))])),
    voice: new ort.Tensor('int64', BigInt64Array.from([BigInt(meta.voiceIndex)])),
  };

  const results = await engine.session.run(feeds);
  const outputTensor = results.waveform || Object.values(results)[0];
  const float32Pcm = outputTensor?.data instanceof Float32Array
    ? outputTensor.data
    : Float32Array.from(outputTensor?.data || []);

  // Gentle peak normalization so voices sound balanced on phone speakers
  let peak = 0;
  for (let i = 0; i < float32Pcm.length; i++) {
    const a = Math.abs(float32Pcm[i]);
    if (a > peak) peak = a;
  }
  let normalized = float32Pcm;
  if (peak > 0.01 && (peak < 0.65 || peak > 0.98)) {
    const gain = Math.min(1.8, 0.92 / peak);
    normalized = new Float32Array(float32Pcm.length);
    for (let i = 0; i < float32Pcm.length; i++) normalized[i] = float32Pcm[i] * gain;
  }

  return {
    float32Pcm: normalized,
    sampleRate: engine.sampleRate,
    voiceId: meta.id,
  };
}
