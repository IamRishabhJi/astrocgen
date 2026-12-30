// Astrocgen — Local In-Browser Neural TTS Engine (Hindi, Hinglish & English)
// - Runs 100% client-side in WebAssembly (ONNX Runtime + eSpeak-NG phonemizer)
// - Zero API keys, zero server, zero ongoing cost
// - One-time voice download cached permanently in browser Cache Storage

import * as ortModule from 'onnxruntime-web/wasm';
import { createPiperPhonemize } from './piperPhonemize.js';

const HF_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';
const ONNX_WASM_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/';
const PIPER_WASM_URL = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm';
const PIPER_DATA_URL = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data';
const CACHE_NAME = 'astrocgen-local-tts-v1';

export const DEFAULT_VOICE_PREF = 'auto';
export const DEFAULT_LOCAL_VOICE_HI = 'hi_IN-rohan-medium';
export const DEFAULT_LOCAL_VOICE_EN = 'en_US-lessac-medium';

export const LOCAL_TTS_VOICES = [
  {
    id: 'auto',
    label: 'Auto Match Language (Rohan for HI/Hinglish · Lessac for EN)',
    lang: 'auto',
    sizeMB: 60,
  },
  {
    id: 'hi_IN-rohan-medium',
    label: 'Rohan — Hindi / Hinglish (Male · Clear · ~60 MB)',
    lang: 'hi',
    path: 'hi/hi_IN/rohan/medium/hi_IN-rohan-medium.onnx',
    sizeMB: 60,
  },
  {
    id: 'hi_IN-priyamvada-medium',
    label: 'Priyamvada — Hindi / Hinglish (Female · Warm · ~60 MB)',
    lang: 'hi',
    path: 'hi/hi_IN/priyamvada/medium/hi_IN-priyamvada-medium.onnx',
    sizeMB: 60,
  },
  {
    id: 'hi_IN-pratham-medium',
    label: 'Pratham — Hindi / Hinglish (Male · Classic · ~60 MB)',
    lang: 'hi',
    path: 'hi/hi_IN/pratham/medium/hi_IN-pratham-medium.onnx',
    sizeMB: 60,
  },
  {
    id: 'en_US-lessac-medium',
    label: 'Lessac — English (Female · Natural · ~60 MB)',
    lang: 'en',
    path: 'en/en_US/lessac/medium/en_US-lessac-medium.onnx',
    sizeMB: 60,
  },
  {
    id: 'en_GB-alan-medium',
    label: 'Alan — English (Male · Calm UK · ~60 MB)',
    lang: 'en',
    path: 'en/en_GB/alan/medium/en_GB-alan-medium.onnx',
    sizeMB: 60,
  },
];

const VOICE_MAP = new Map(LOCAL_TTS_VOICES.filter((v) => v.path).map((v) => [v.id, v]));

export function resolveVoiceId(pref, lang = 'en') {
  if (pref && pref !== 'auto' && VOICE_MAP.has(pref)) return pref;
  return lang === 'en' ? DEFAULT_LOCAL_VOICE_EN : DEFAULT_LOCAL_VOICE_HI;
}

export function getVoiceMeta(voiceId) {
  return VOICE_MAP.get(voiceId) || VOICE_MAP.get(DEFAULT_LOCAL_VOICE_HI);
}

// Persistent session/asset caches in memory so repeated sentences run in ~0.2s
let ortConfigured = false;
let phonemizerUrlsPromise = null;
const sessionCache = new Map(); // voiceId -> { session, config, sampleRate }
const loadingPromises = new Map(); // voiceId -> Promise

async function openVoiceCache() {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

export async function isVoiceCached(voiceId) {
  const meta = VOICE_MAP.get(voiceId);
  if (!meta) return false;
  const cache = await openVoiceCache();
  if (!cache) return false;
  try {
    const modelUrl = `${HF_BASE}/${meta.path}`;
    const hit = await cache.match(modelUrl);
    return Boolean(hit);
  } catch {
    return false;
  }
}

export async function clearLocalTtsCache() {
  sessionCache.clear();
  loadingPromises.clear();
  if (phonemizerUrlsPromise) {
    try {
      const urls = await phonemizerUrlsPromise;
      if (urls?.wasmUrl) URL.revokeObjectURL(urls.wasmUrl);
      if (urls?.dataUrl) URL.revokeObjectURL(urls.dataUrl);
    } catch { /* ignore */ }
    phonemizerUrlsPromise = null;
  }
  if (typeof caches !== 'undefined') {
    try { await caches.delete(CACHE_NAME); } catch { /* ignore */ }
  }
}

async function fetchCachedArrayBuffer(url, onProgress, label = '') {
  const cache = await openVoiceCache();
  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        return await cached.arrayBuffer();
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
    // GitHub Pages has no COOP/COEP headers, so stay single-threaded when not cross-origin isolated.
    ort.env.wasm.numThreads = (typeof self !== 'undefined' && self.crossOriginIsolated)
      ? Math.min(4, navigator.hardwareConcurrency || 1)
      : 1;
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
      fetchCachedArrayBuffer(PIPER_WASM_URL, null, 'Voice engine'),
      fetchCachedArrayBuffer(PIPER_DATA_URL, onProgress, 'Language data'),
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
 * Ensures the chosen local neural voice & shared phonemizer are downloaded, cached, and ready.
 */
export async function ensureLocalVoiceReady(voiceId, onProgress) {
  const meta = getVoiceMeta(voiceId);
  if (sessionCache.has(meta.id)) return sessionCache.get(meta.id);
  if (loadingPromises.has(meta.id)) return loadingPromises.get(meta.id);

  const p = (async () => {
    let failed = false;
    const safeProgress = onProgress
      ? (info) => { if (!failed) onProgress(info); }
      : null;

    try {
      const ort = getOrt();
      const [urls, configBuf, modelBuf] = await Promise.all([
        getPhonemizerUrls(safeProgress),
        fetchCachedArrayBuffer(`${HF_BASE}/${meta.path}.json`, null, `${meta.id} config`),
        fetchCachedArrayBuffer(`${HF_BASE}/${meta.path}`, safeProgress, meta.id),
      ]);

      const config = JSON.parse(new TextDecoder().decode(configBuf));
      const session = await ort.InferenceSession.create(modelBuf, {
        executionProviders: ['wasm'],
      });
      const entry = {
        id: meta.id,
        session,
        config,
        sampleRate: config?.audio?.sample_rate || 22050,
        espeakVoice: config?.espeak?.voice || (meta.lang === 'hi' ? 'hi' : 'en-us'),
        urls,
      };
      sessionCache.set(meta.id, entry);
      return entry;
    } catch (err) {
      failed = true;
      throw err;
    }
  })();

  loadingPromises.set(meta.id, p);
  try {
    return await p;
  } finally {
    loadingPromises.delete(meta.id);
  }
}

async function phonemizeText(text, espeakVoice, urls) {
  const inputJson = JSON.stringify([{ text: String(text || '').trim() }]);
  return new Promise((resolve, reject) => {
    let stdoutJson = '';
    const errLines = [];
    let settled = false;

    const finish = (err, ids) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(ids);
    };

    createPiperPhonemize({
      print: (line) => {
        if (line && String(line).trim().startsWith('{')) stdoutJson = String(line).trim();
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
            espeakVoice,
            '--input',
            inputJson,
            '--espeak_data',
            '/espeak-ng-data',
          ]);
        } catch (err) {
          if (!stdoutJson) {
            finish(err instanceof Error ? err : new Error(errLines.join(' ') || 'Phonemization failed'));
            return;
          }
        }
        if (!stdoutJson) {
          finish(new Error(errLines.join(' ') || 'No phonemes generated'));
          return;
        }
        try {
          const parsed = JSON.parse(stdoutJson);
          const ids = parsed?.phoneme_ids;
          if (!Array.isArray(ids) || !ids.length) {
            finish(new Error('Empty phoneme sequence'));
            return;
          }
          finish(null, ids);
        } catch (e) {
          finish(e);
        }
      })
      .catch(finish);
  });
}

/**
 * Synthesizes a single text chunk locally into Float32 mono PCM audio (zero network after 1-time cache!).
 */
export async function synthesizeLocalSpeech(text, voicePref, lang = 'en', onProgress) {
  const clean = String(text || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[*_`~#<>|[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || !/[\p{L}\p{N}]/u.test(clean)) {
    return { float32Pcm: new Float32Array(0), sampleRate: 22050, voiceId: '' };
  }

  const voiceId = resolveVoiceId(voicePref, lang);
  const entry = await ensureLocalVoiceReady(voiceId, onProgress);
  const ort = await getOrt();

  // For Hinglish using a Hindi voice, espeak 'hi' reads both Devanagari & Latin naturally.
  const phonemeIds = await phonemizeText(clean, entry.espeakVoice, entry.urls);
  const idsBigInt = BigInt64Array.from(phonemeIds, (v) => BigInt(v));

  const noiseScale = entry.config?.inference?.noise_scale ?? 0.667;
  const lengthScale = entry.config?.inference?.length_scale ?? 1.0;
  const noiseW = entry.config?.inference?.noise_w ?? 0.8;

  const feeds = {
    input: new ort.Tensor('int64', idsBigInt, [1, idsBigInt.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(idsBigInt.length)])),
    scales: new ort.Tensor('float32', Float32Array.from([noiseScale, lengthScale, noiseW])),
  };

  if (entry.config?.num_speakers > 1) {
    feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  }

  const results = await entry.session.run(feeds);
  const outputTensor = results.output || Object.values(results)[0];
  const float32Pcm = outputTensor?.data instanceof Float32Array
    ? outputTensor.data
    : Float32Array.from(outputTensor?.data || []);

  return {
    float32Pcm,
    sampleRate: entry.sampleRate,
    voiceId: entry.id,
  };
}
