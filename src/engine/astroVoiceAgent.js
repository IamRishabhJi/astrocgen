// Astrocgen — Professional Vedic Astrologer (Acharya) AI & Voice Reader
// - Local Zero-API deterministic engine (always available)
// - Optional BYOK Gemini AI mode (key stored ONLY in user's browser localStorage — never hardcoded)

import {
  DISPLAY_PLANET_ORDER,
  SIGN_NAMES,
  NAKSHATRAS_HI,
  PLANET_META,
} from './vedicConstants.js';
import { findActiveDasha, computeSubPeriods, formatShortDate } from './astroEngine.js';

export const AI_STORAGE_KEY = 'astrocgen_ai_cfg_v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Recommended)' },
  { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite Latest (Fast Backup)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Detailed)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
];

export function getAIConfig() {
  try {
    const raw = localStorage.getItem(AI_STORAGE_KEY);
    if (!raw) return { apiKey: '', model: DEFAULT_GEMINI_MODEL };
    const parsed = JSON.parse(raw);
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model: GEMINI_MODELS.some((m) => m.id === parsed.model) ? parsed.model : DEFAULT_GEMINI_MODEL,
    };
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL };
  }
}

export function saveAIConfig({ apiKey, model }) {
  const cleanKey = (apiKey || '').trim();
  const cleanModel = GEMINI_MODELS.some((m) => m.id === model) ? model : DEFAULT_GEMINI_MODEL;
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify({ apiKey: cleanKey, model: cleanModel }));
  return { apiKey: cleanKey, model: cleanModel };
}

export function clearAIConfig() {
  localStorage.removeItem(AI_STORAGE_KEY);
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

// ==================== Astrological Analysis Helpers (Deterministic) ====================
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

  // House lords map: house (1..12) -> ruler planet name
  const houseLord = {};
  for (let h = 1; h <= 12; h++) {
    houseLord[h] = SIGN_NAMES[d1.houseSigns[h]].lord;
  }

  // 1. Budhaditya Yoga (Sun + Mercury same house)
  if (p.Sun.house === p.Mercury.house) {
    yogas.push(`Budhaditya Yoga in House ${p.Sun.house} (${SIGN_NAMES[p.Sun.sign].en}) — sharp intellect, communication, leadership`);
  }

  // 2. Gajakesari Yoga (Jupiter in Kendra 1/4/7/10 from Moon)
  const jupFromMoon = ((p.Jupiter.house - p.Moon.house + 12) % 12) + 1;
  if ([1, 4, 7, 10].includes(jupFromMoon)) {
    yogas.push(`Gajakesari Yoga (Jupiter in ${jupFromMoon}th house from Moon) — wisdom, respect, resilience`);
  }

  // 3. Chandra-Mangala Yoga (Moon + Mars conjunct or 7th mutual aspect)
  const marsFromMoon = ((p.Mars.house - p.Moon.house + 12) % 12) + 1;
  if (marsFromMoon === 1 || marsFromMoon === 7) {
    yogas.push(`Chandra-Mangala Yoga (Moon-Mars link in H${p.Moon.house}/H${p.Mars.house}) — drive, ambition, financial initiative`);
  }

  // 4. Mangal Dosha check (from Lagna and Moon)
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

  // 5. Kendra-Trikona Raja Yogas (conjunction of Kendra 1,4,7,10 and Trikona 1,5,9 lords)
  const kendraHouses = [1, 4, 7, 10];
  const trikonaHouses = [5, 9];
  const rajaSeen = new Set();
  for (const kh of kendraHouses) {
    for (const th of trikonaHouses) {
      const kl = houseLord[kh];
      const tl = houseLord[th];
      if (kl !== tl && p[kl]?.house === p[tl]?.house) {
        const pairKey = [kl, tl].sort().join('+');
        if (!rajaSeen.has(pairKey)) {
          rajaSeen.add(pairKey);
          yogas.push(`Kendra-Trikona Raja Yoga (${kl} [${kh}L] + ${tl} [${th}L] conjunct in House ${p[kl].house})`);
        }
      }
    }
  }

  // 6. Dhana Yogas (2nd/11th lords conjunct 1st/5th/9th or each other)
  const dhanaSeen = new Set();
  for (const dh of [2, 11]) {
    for (const wh of [1, 2, 5, 9, 11]) {
      const dl = houseLord[dh];
      const wl = houseLord[wh];
      if (dl !== wl && p[dl]?.house === p[wl]?.house) {
        const key = [dl, wl].sort().join('+');
        if (!dhanaSeen.has(key)) {
          dhanaSeen.add(key);
          yogas.push(`Dhana Yoga (${dl} [${dh}L] + ${wl} [${wh}L] conjunct in House ${p[dl].house})`);
        }
      }
    }
  }

  // 7. Vargottama Planets
  const vargo = DISPLAY_PLANET_ORDER.filter((n) => p[n].vargottama);
  if (vargo.length) {
    yogas.push(`Vargottama Planets (same sign in D1 & D9): ${vargo.join(', ')}`);
  }

  return yogas;
}

/**
 * Builds a complete, professional-grade Lahiri Vedic chart dossier JSON for Gemini AI.
 */
export function serializeChartForAI(chart) {
  const nowMs = Date.now();
  const active = findActiveDasha(chart.dasha.mahadashas, nowMs);
  const sunDeg = chart.planets.Sun.degree;
  const d1 = chart.charts.d1;

  // Planets with full Parashari attributes + aspects + combustion
  const planets = {};
  for (const name of DISPLAY_PLANET_ORDER) {
    const p = chart.planets[name];
    const aspectsHouses = getAspectedHouses(name, p.house);
    const conjunctWith = d1.houses[p.house].filter((n) => n !== name);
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
      conjunctWith,
      aspectsHouses,
      d9Sign: SIGN_NAMES[p.navamsa].en,
      d9House: p.d9House,
      d10Sign: SIGN_NAMES[p.d10].en,
      d10House: p.d10House,
    };
  }

  // Full 12-house Bhava & Lord table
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

  // Active & upcoming Vimshottari Antardashas (including transition into next Mahadasha!)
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

  const mahadashaTimeline = chart.dasha.mahadashas.map((m) =>
    `${m.lord} (${formatShortDate(m.startMs)} to ${formatShortDate(m.endMs)})`
  );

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
      mahadashaTimeline,
    },
  };
}

const VALID_PLANETS = new Set(['Lagna', ...DISPLAY_PLANET_ORDER]);

async function fetchGeminiModel(model, apiKey, bodyObj, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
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
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error('Request timed out');
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function parseGeminiPayload(rawText) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) throw new Error('Empty AI response.');
  const stripped = trimmed.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const answerMatch = stripped.match(/"answer"\s*:\s*"((?:\\.|[^"\\])*)"/);
    const plain = answerMatch
      ? answerMatch[1].replace(/\\"/g, '"').replace(/\\n/g, '\n')
      : stripped;
    return { answer: plain, spokenSummary: '', house: null, planet: null, chartKey: 'd1' };
  }
}

/**
 * Call Gemini as a seasoned, scholarly Parashari Vedic Astrologer ("Acharya Astrocgen").
 * Sends complete D1/D9/D10 dossier, house lords, aspects, combustion, yogas, dashas, and recent conversation history.
 */
export async function askGeminiWithChart(query, chart, lang = 'en', config = null, history = []) {
  const cfg = config || getAIConfig();
  if (!cfg.apiKey) throw new Error('NO_KEY');

  const chartJson = serializeChartForAI(chart);

  const langRule = lang === 'hi'
    ? [
        'LANGUAGE RULE: Write BOTH "answer" and "spokenSummary" in rich, warm, respectful, natural **Hindi (Devanagari script)** as an experienced Indian Jyotish Acharya speaks to a client (use authentic terms: लग्न, लग्नेश, भावेश, दृष्टि, योग, नवमांश, दशमांश, महादशा, अन्तर्दशा, उपाय).',
      ].join(' ')
    : [
        'LANGUAGE RULE: Write in warm, eloquent, clear **Indian English** blending classic Vedic terms naturally (Lagna, Lagna lord, Bhava, Rashi, Nakshatra, Drishti, Yoga, Navamsa D9, Dashamsa D10, Mahadasha, Antardasha, Upay). If the user asks in Hinglish, keep the tone relatable and crystal clear with familiar Hindi/Vedic expressions.',
      ].join(' ');

  const systemPrompt = [
    'You are Acharya Astrocgen, a deeply learned, compassionate, senior North Indian Vedic Astrologer (Parashari Jyotish, Lahiri Siddhanta) with 25+ years of chart-reading mastery.',
    'STRICT ACCURACY RULES:',
    '1. Rely ONLY on the exact computed Lahiri Chart Dossier JSON provided. NEVER invent, alter, or guess any sign, degree, house, nakshatra, pada, aspect, yoga, or dasha date.',
    '2. Perform genuine, deep, multi-layered Jyotish synthesis — NEVER give short or vague 2-line answers! Always explain the "WHY" behind every insight using exact house lords, planetary dignities, nakshatra lords, conjunctions, Parashari aspects (Drishti), combustion/retrograde status, Vargottama strength, and D9/D10 confirmation.',
    '3. STRUCTURE your detailed "answer" clearly using natural plain-text section headings separated by blank lines (NO markdown ** asterisks ** or # hashes or code blocks):',
    '   - Warm Greeting & Core Insight (2–3 sentences directly answering the user\'s exact question)',
    '   - Detailed Chart Analysis (cite exact houses, signs, degrees, house lords, conjunctions, Drishti, Nakshatras/Padas, and relevant Yogas/Doshas)',
    '   - Divisional Chart Confirmation (check D9 Navamsa for inner strength/marriage and D10 Dashamsa for career/status whenever relevant)',
    '   - Timing & Vimshottari Dasha Outlook (connect directly to active MD/AD/PAD dates and upcoming Antardasha shifts relative to todayDate)',
    '   - Practical Guidance & Traditional Vedic Upay (balanced, grounded life advice + gentle, safe classic remedies like simple mantras, charity/daan, weekday discipline, or mindfulness — NEVER fear-mongering, fatalistic, or pushing expensive gemstones/rituals)',
    '4. Target length for "answer": 220 to 360 words — thorough, insightful, reassuring, deeply personalized like a real paid consultation.',
    '5. Provide "spokenSummary": a warm, concise, natural 2–3 sentence summary (40–60 words) ideal for reading aloud immediately via voice synthesis, without headings or bullet points.',
    '6. Set "house" (1–12), "planet" (Lagna/Sun/Moon/Mars/Mercury/Jupiter/Venus/Saturn/Rahu/Ketu), and "chartKey" ("d1"|"d9"|"d10") to the single most relevant chart placement so the North Indian Kundali highlights in sync.',
    langRule,
    'Respond STRICTLY as valid JSON: {"answer": string, "spokenSummary": string, "house": integer 1-12 or null, "planet": string or null, "chartKey": "d1"|"d9"|"d10"}.',
  ].join('\n');

  // Include last 4 turns of conversation for natural follow-up Q&A
  const recentHistory = Array.isArray(history) ? history.slice(-4) : [];
  const contents = [
    {
      role: 'user',
      parts: [
        { text: `Complete Computed Lahiri Kundali Dossier (JSON):\n${JSON.stringify(chartJson)}\n\nPlease remember this exact chart for our consultation.` },
      ],
    },
    {
      role: 'model',
      parts: [
        { text: 'Understood. I will base every detail strictly on this computed Lahiri Kundali dossier without altering any placement or dasha date.' },
      ],
    },
    ...recentHistory.map((turn) => ({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: `Question: ${query}` }],
    },
  ];

  const bodyObj = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature: 0.55,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
    },
  };

  const candidates = [...new Set([cfg.model, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])];
  let data = null;
  let lastErr = null;
  let usedModel = cfg.model;

  for (const model of candidates) {
    try {
      data = await fetchGeminiModel(model, cfg.apiKey, bodyObj, 25000);
      usedModel = model;
      break;
    } catch (err) {
      lastErr = err;
      const retryable = !err.status || [404, 429, 500, 503, 504].includes(err.status);
      if (!retryable) throw err;
    }
  }

  if (!data) throw lastErr || new Error('AI request failed.');

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const rawText = parts.map((p) => p.text || '').join('').trim();
  const parsed = parseGeminiPayload(rawText);

  const answerText = String(parsed.answer || '').trim();
  const spokenText = String(parsed.spokenSummary || '').trim()
    || answerText.split(/\n+/).slice(0, 2).join(' ').slice(0, 260);

  const house = Number.isInteger(parsed.house) && parsed.house >= 1 && parsed.house <= 12
    ? parsed.house
    : null;
  const planet = VALID_PLANETS.has(parsed.planet) ? parsed.planet : null;
  const chartKey = ['d1', 'd9', 'd10'].includes(parsed.chartKey) ? parsed.chartKey : 'd1';

  return {
    text: answerText,
    spokenText,
    house,
    planet,
    chartKey,
    source: 'gemini',
    model: usedModel,
  };
}

// ==================== Deterministic Local Vedic Engine (Offline Fallback) ====================
const ORDINAL_WORDS = {
  1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th',
  7: '7th', 8: '8th', 9: '9th', 10: '10th', 11: '11th', 12: '12th',
};

const HOUSE_HI_ORDINALS = {
  1: 'प्रथम (लग्न)', 2: 'द्वितीय', 3: 'तृतीय', 4: 'चतुर्थ',
  5: 'पञ्चम', 6: 'षष्ठ', 7: 'सप्तम', 8: 'अष्टम',
  9: 'नवम', 10: 'दशम', 11: 'एकादश', 12: 'द्वादश',
};

const HOUSE_THEME_SHORT_EN = {
  1: 'self, personality, and vitality',
  2: 'wealth, family, and speech',
  3: 'courage, siblings, and effort',
  4: 'home, mother, and inner peace',
  5: 'intellect, education, and creativity',
  6: 'health, service, and discipline',
  7: 'marriage, partnerships, and relationships',
  8: 'transformation, longevity, and research',
  9: 'fortune, dharma, and higher wisdom',
  10: 'career, profession, and public status',
  11: 'gains, income, and friendships',
  12: 'spirituality, rest, and foreign travel',
};

const HOUSE_THEME_SHORT_HI = {
  1: 'व्यक्तित्व, शरीर और आरोग्य',
  2: 'धन, कुटुम्ब और वाणी',
  3: 'पराक्रम, भाई-बहन और प्रयास',
  4: 'गृह सुख, माता और मन की शान्ति',
  5: 'बुद्धि, शिक्षा और सन्तान',
  6: 'स्वास्थ्य, सेवा और अनुशासन',
  7: 'विवाह, जीवनसाथी और साझेदारी',
  8: 'आयु, परिवर्तन और गूढ़ ज्ञान',
  9: 'भाग्य, धर्म और उच्च ज्ञान',
  10: 'करियर, कर्म और प्रतिष्ठा',
  11: 'लाभ, आय और मित्र वर्ग',
  12: 'आध्यात्म, व्यय और विदेश यात्रा',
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

function degRounded(val) {
  return Math.floor(val % 30);
}

function signSpoken(signId, lang) {
  const s = SIGN_NAMES[signId];
  return lang === 'hi' ? s.hi : `${s.en} (${s.sa})`;
}

function nakSpoken(enName, lang) {
  return lang === 'hi' ? (NAKSHATRAS_HI[enName] || enName) : enName;
}

function planetSpoken(name, lang) {
  const m = PLANET_META[name];
  if (!m) return name;
  return lang === 'hi' ? m.hi : (name === 'Lagna' ? 'Lagna' : `${name} (${m.sa})`);
}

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
  const d = degRounded(info.degInSign);
  const h = info.house;
  const s = signSpoken(info.sign, lang);
  const nak = nakSpoken(info.nakshatra.name, lang);
  const d9 = signSpoken(info.navamsa, lang);
  const d10 = signSpoken(info.d10, lang);
  const lord = planetSpoken(info.nakshatra.lord, lang);
  const aspects = getAspectedHouses(planetName, h).map((ah) => `H${ah}`).join(', ');
  const combust = isCombust(planetName, info.degree, chart.planets.Sun.degree);

  if (lang === 'hi') {
    const retro = info.retrograde ? ' वक्री अवस्था में' : '';
    const comb = combust ? ' यह सूर्य के निकट होने से अस्त है।' : '';
    const vargo = info.vargottama ? ' यह वर्गोत्तम भी है, जो इसे विशेष बल देता है।' : '';
    const text = `${planetSpoken(planetName, 'hi')} आपकी कुण्डली के ${HOUSE_HI_ORDINALS[h]} भाव में ${s} राशि में ${d} अंश पर${retro} स्थित है।\n\nयह ${nak} नक्षत्र के चरण ${info.pada} में है, जिसके स्वामी ${lord} हैं। इस भाव से ${HOUSE_THEME_SHORT_HI[h]} देखा जाता है। इसकी दृष्टि ${aspects} भावों पर पड़ रही है।${dignityText(info, 'hi')}${comb}${vargo}\n\nवर्ग स्थिति: नवमांश (D9) में यह ${d9} राशि (भाव ${info.d9House}) और दशमांश (D10) में ${d10} राशि (भाव ${info.d10House}) में है।`;
    return { text, spokenText: text.replace(/\n+/g, ' '), house: h, planet: planetName, chartKey: 'd1' };
  }

  const retro = info.retrograde ? ', retrograde,' : '';
  const comb = combust ? ' It is also combust (close to the Sun), making its qualities more internalized.' : '';
  const vargo = info.vargottama ? ' It is Vargottama across D1 and D9 for remarkable stability.' : '';
  const text = `${planetSpoken(planetName, 'en')} sits in your ${ORDINAL_WORDS[h]} house in ${s} at ${d} degrees${retro} in ${nak} nakshatra, Pada ${info.pada} (ruled by ${info.nakshatra.lord}).\n\nThis house governs ${HOUSE_THEME_SHORT_EN[h]}, and from here it casts its Parashari aspect on ${aspects}.${dignityText(info, 'en')}${comb}${vargo}\n\nDivisional confirmation: In D9 Navamsa it occupies ${d9} (H${info.d9House}), and in D10 Dashamsa it sits in ${d10} (H${info.d10House}).`;
  return { text, spokenText: text.replace(/\n+/g, ' '), house: h, planet: planetName, chartKey: 'd1' };
}

function buildHouseAnswer(h, chart, lang) {
  const signId = chart.charts.d1.houseSigns[h];
  const s = signSpoken(signId, lang);
  const lord = SIGN_NAMES[signId].lord;
  const occ = chart.charts.d1.houses[h];
  const lordInfo = chart.planets[lord];

  if (lang === 'hi') {
    const occText = occ.length
      ? `इस भाव में ${occ.map((p) => PLANET_META[p].hi).join(' और ')} स्थित ${occ.length > 1 ? 'हैं' : 'है'}।`
      : 'यह भाव खाली है, इसलिए भावेश की स्थिति मुख्य परिणाम देगी।';
    const text = `आपका ${HOUSE_HI_ORDINALS[h]} भाव ${HOUSE_THEME_SHORT_HI[h]} से जुड़ा है। यहाँ ${s} राशि है, जिसके स्वामी ${PLANET_META[lord].hi} हैं।\n\n${occText} भावेश ${PLANET_META[lord].hi} ${HOUSE_HI_ORDINALS[lordInfo.house]} भाव में ${SIGN_NAMES[lordInfo.sign].hi} राशि में ${degRounded(lordInfo.degInSign)} अंश पर स्थित हैं (${nakSpoken(lordInfo.nakshatra.name, 'hi')}, चरण ${lordInfo.pada})।${dignityText(lordInfo, 'hi')}`;
    return { text, spokenText: text.replace(/\n+/g, ' '), house: h, planet: occ[0] || (h === 1 ? 'Lagna' : lord), chartKey: 'd1' };
  }

  const occText = occ.length
    ? `It holds ${occ.join(' and ')}.`
    : 'It is unoccupied, so its lord plays the decisive role.';
  const text = `Your ${ORDINAL_WORDS[h]} house governs ${HOUSE_THEME_SHORT_EN[h]}. It falls in ${s}, ruled by ${lord}.\n\n${occText} House lord ${lord} sits in your ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en} at ${degRounded(lordInfo.degInSign)} degrees (${lordInfo.nakshatra.name}, Pada ${lordInfo.pada}).${dignityText(lordInfo, 'en')}`;
  return { text, spokenText: text.replace(/\n+/g, ' '), house: h, planet: occ[0] || (h === 1 ? 'Lagna' : lord), chartKey: 'd1' };
}

function buildLagnaAnswer(chart, lang) {
  const lag = chart.lagna;
  const lord = SIGN_NAMES[lag.sign].lord;
  const lordInfo = chart.planets[lord];
  if (lang === 'hi') {
    const text = `आपका लग्न ${SIGN_NAMES[lag.sign].hi} (${SIGN_NAMES[lag.sign].sa}) है, ${degRounded(lag.degInSign)} अंश पर, ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र के चरण ${lag.pada} में। लग्नेश ${PLANET_META[lord].hi} ${HOUSE_HI_ORDINALS[lordInfo.house]} भाव में ${SIGN_NAMES[lordInfo.sign].hi} राशि में विराजमान हैं।`;
    return { text, spokenText: text, house: 1, planet: 'Lagna', chartKey: 'd1' };
  }
  const text = `Your Lagna or Ascendant is ${SIGN_NAMES[lag.sign].en} (${SIGN_NAMES[lag.sign].sa}) at ${degRounded(lag.degInSign)} degrees, in ${lag.nakshatra.name} nakshatra, Pada ${lag.pada}. Your Lagna lord is ${lord}, placed in the ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en}.`;
  return { text, spokenText: text, house: 1, planet: 'Lagna', chartKey: 'd1' };
}

function buildMoonAnswer(chart, lang) {
  const moon = chart.planets.Moon;
  const bal = chart.dasha.balance;
  if (lang === 'hi') {
    const text = `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है। चन्द्रमा ${HOUSE_HI_ORDINALS[moon.house]} भाव में ${degRounded(moon.degInSign)} अंश पर, ${nakSpoken(moon.nakshatra.name, 'hi')} नक्षत्र के चरण ${moon.pada} में स्थित है, जिसके स्वामी ${PLANET_META[moon.nakshatra.lord].hi} हैं। जन्म के समय ${PLANET_META[bal.lord].hi} महादशा का ${bal.balanceYears.toFixed(1)} वर्ष शेष था।`;
    return { text, spokenText: text, house: moon.house, planet: 'Moon', chartKey: 'd1' };
  }
  const text = `Your Moon sign or Janma Rashi is ${SIGN_NAMES[moon.sign].en} (${SIGN_NAMES[moon.sign].sa}). The Moon sits in your ${ORDINAL_WORDS[moon.house]} house at ${degRounded(moon.degInSign)} degrees, in ${moon.nakshatra.name} nakshatra, Pada ${moon.pada}, ruled by ${moon.nakshatra.lord}. At birth, ${bal.balanceYears.toFixed(1)} years of ${bal.lord} Mahadasha remained.`;
  return { text, spokenText: text, house: moon.house, planet: 'Moon', chartKey: 'd1' };
}

function buildDashaAnswer(chart, lang) {
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
  if (!active) {
    return { text: lang === 'hi' ? 'आज की तिथि इस 120 वर्षीय विंशोत्तरी दशा चक्र से बाहर है।' : 'Today falls outside this 120-year Vimshottari Dasha cycle.', house: null, planet: null, chartKey: 'd1' };
  }
  const mdHouse = chart.planets[active.md.lord]?.house || 1;
  if (lang === 'hi') {
    const text = `वर्तमान में आपकी ${PLANET_META[active.md.lord].hi} महादशा में ${PLANET_META[active.ad.lord].hi} अन्तर्दशा और ${PLANET_META[active.pad.lord].hi} प्रत्यन्तर्दशा चल रही है। यह अन्तर्दशा ${formatShortDate(active.ad.endMs)} तक रहेगी। महादशा स्वामी ${PLANET_META[active.md.lord].hi} आपकी कुण्डली के ${HOUSE_HI_ORDINALS[mdHouse]} भाव में स्थित हैं।`;
    return { text, spokenText: text, house: mdHouse, planet: active.md.lord, chartKey: 'd1' };
  }
  const text = `You are currently running ${active.md.lord} Mahadasha, ${active.ad.lord} Antardasha, and ${active.pad.lord} Pratyantardasha. This Antardasha runs until ${formatShortDate(active.ad.endMs)}. Your Mahadasha lord ${active.md.lord} sits in the ${ORDINAL_WORDS[mdHouse]} house.`;
  return { text, spokenText: text, house: mdHouse, planet: active.md.lord, chartKey: 'd1' };
}

function buildMangalDoshaAnswer(chart, lang) {
  const mars = chart.planets.Mars;
  const moonHouse = chart.planets.Moon.house;
  const doshaHouses = [1, 2, 4, 7, 8, 12];
  const fromLagna = doshaHouses.includes(mars.house);
  const relFromMoon = ((mars.house - moonHouse + 12) % 12) + 1;
  const fromMoon = doshaHouses.includes(relFromMoon);

  if (lang === 'hi') {
    const status = fromLagna
      ? `मंगल आपकी कुण्डली के ${HOUSE_HI_ORDINALS[mars.house]} भाव में ${SIGN_NAMES[mars.sign].hi} राशि में स्थित है, अतः लग्न से मंगल दोष बनता है।${fromMoon ? ' चन्द्र कुण्डली से भी मंगल दोष दिखता है।' : ''}`
      : `मंगल आपकी कुण्डली के ${HOUSE_HI_ORDINALS[mars.house]} भाव में है, इसलिए लग्न से मंगल दोष नहीं है।${fromMoon ? ` हालांकि चन्द्रमा से यह ${HOUSE_HI_ORDINALS[relFromMoon]} भाव में है।` : ' चन्द्र कुण्डली से भी मंगल दोष नहीं है।'}`;
    const text = `${status}\n\nवास्तविक प्रभाव शुभ गुरु दृष्टि, नवमांश बल और गुण मिलान देखकर ही तय किया जाता है। मंगलवार का अनुशासन, हनुमान चालीसा पाठ और धैर्यपूर्ण संवाद शुभ फल देते हैं।`;
    return { text, spokenText: status, house: mars.house, planet: 'Mars', chartKey: 'd1' };
  }
  const status = fromLagna
    ? `Mars sits in your ${ORDINAL_WORDS[mars.house]} house in ${SIGN_NAMES[mars.sign].en}, so Mangal Dosha is indicated from Lagna.${fromMoon ? ` It is also ${ORDINAL_WORDS[relFromMoon]} from the Moon.` : ''}`
    : `Mars is placed in your ${ORDINAL_WORDS[mars.house]} house in ${SIGN_NAMES[mars.sign].en}, so there is no Mangal Dosha from Lagna.${fromMoon ? ` From the Moon it is in the ${ORDINAL_WORDS[relFromMoon]} house.` : ' It is absent from the Moon too.'}`;
  const text = `${status}\n\nIn classical Parashari Jyotish, Jupiter's aspect, Mars's dignity, and D9 Navamsa strength always weigh heavily before reaching conclusions. Calm communication and regular Tuesday discipline harmonize Mars energy.`;
  return { text, spokenText: status, house: mars.house, planet: 'Mars', chartKey: 'd1' };
}

export function buildFullReadingSegments(chart, lang = 'en') {
  const name = chart.profile.name || (lang === 'hi' ? 'आपकी' : 'your');
  const lag = chart.lagna;
  const moon = chart.planets.Moon;
  const sun = chart.planets.Sun;
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
  const segments = [];

  if (lang === 'hi') {
    segments.push({ text: `नमस्कार। आइए ${name} की उत्तर भारतीय जन्म कुण्डली का वैदिक विश्लेषण सुनते हैं। आपका लग्न ${SIGN_NAMES[lag.sign].hi} राशि में ${degRounded(lag.degInSign)} अंश पर ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र के चरण ${lag.pada} में है।`, house: 1, planet: 'Lagna', chartKey: 'd1' });
    segments.push({ text: `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है। चन्द्रमा ${HOUSE_HI_ORDINALS[moon.house]} भाव में ${nakSpoken(moon.nakshatra.name, 'hi')} नक्षत्र, चरण ${moon.pada} में स्थित है।`, house: moon.house, planet: 'Moon', chartKey: 'd1' });
    segments.push({ text: `सूर्य ${HOUSE_HI_ORDINALS[sun.house]} भाव में ${SIGN_NAMES[sun.sign].hi} राशि में ${degRounded(sun.degInSign)} अंश पर विराजमान है।`, house: sun.house, planet: 'Sun', chartKey: 'd1' });
    const h7 = buildHouseAnswer(7, chart, 'hi');
    segments.push({ text: h7.spokenText, house: 7, planet: h7.planet, chartKey: 'd1' });
    const h10 = buildHouseAnswer(10, chart, 'hi');
    segments.push({ text: h10.spokenText, house: 10, planet: h10.planet, chartKey: 'd1' });
    if (active) segments.push(buildDashaAnswer(chart, 'hi'));
    segments.push({ text: 'गहन विस्तृत परामर्श के लिए नीचे कोई भी प्रश्न लिखें या माइक बटन दबाएं।', house: null, planet: null, chartKey: 'd1' });
    return segments;
  }

  segments.push({ text: `Namaste. Here is the Vedic Kundali reading for ${name}. Your Lagna is ${SIGN_NAMES[lag.sign].en} at ${degRounded(lag.degInSign)} degrees, in ${lag.nakshatra.name} nakshatra, Pada ${lag.pada}.`, house: 1, planet: 'Lagna', chartKey: 'd1' });
  segments.push({ text: `Your Moon sign or Janma Rashi is ${SIGN_NAMES[moon.sign].en}. The Moon sits in your ${ORDINAL_WORDS[moon.house]} house in ${moon.nakshatra.name} nakshatra, Pada ${moon.pada}, ruled by ${moon.nakshatra.lord}.`, house: moon.house, planet: 'Moon', chartKey: 'd1' });
  segments.push({ text: `The Sun is placed in your ${ORDINAL_WORDS[sun.house]} house in ${SIGN_NAMES[sun.sign].en} at ${degRounded(sun.degInSign)} degrees.`, house: sun.house, planet: 'Sun', chartKey: 'd1' });
  const h7 = buildHouseAnswer(7, chart, 'en');
  segments.push({ text: h7.spokenText, house: 7, planet: h7.planet, chartKey: 'd1' });
  const h10 = buildHouseAnswer(10, chart, 'en');
  segments.push({ text: h10.spokenText, house: 10, planet: h10.planet, chartKey: 'd1' });
  if (active) segments.push(buildDashaAnswer(chart, 'en'));
  segments.push({ text: 'Type any detailed question below or tap Ask by Voice for a deeper consultation.', house: null, planet: null, chartKey: 'd1' });
  return segments;
}

export function answerVoiceQuestion(rawQuery, chart, lang = 'en') {
  const q = (rawQuery || '').toLowerCase().trim();
  if (!q) {
    return { text: lang === 'hi' ? 'कृपया अपना प्रश्न लिखें या बोलें।' : 'Please type or speak your question.', house: null, planet: null, chartKey: 'd1' };
  }
  if (/(read|overview|summary|full chart|poori kundali|पूरी कुण्डली|पढ़ो|सुनाओ|बताओ कुंडली)/.test(q)) {
    return { isFullReading: true, segments: buildFullReadingSegments(chart, lang) };
  }
  if (/(mangal dosh|manglik|kuja dosh|मंगल दोष|मांगलिक)/.test(q)) return buildMangalDoshaAnswer(chart, lang);
  if (/(personality|nature|swabhav|about me|character|स्वभाव|व्यक्तित्व|मेरे बारे)/.test(q)) {
    const lag = buildLagnaAnswer(chart, lang);
    const moon = buildMoonAnswer(chart, lang);
    return { text: `${lag.text}\n\n${moon.text}`, spokenText: `${lag.text} ${moon.text}`, house: 1, planet: 'Lagna', chartKey: 'd1' };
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
    const extra = lang === 'hi' ? `नवमांश (D9) लग्न ${d9Lag} राशि में है।` : `Your D9 Navamsa Lagna is ${d9Lag}.`;
    return { ...base, text: `${base.text}\n\n${extra}`, chartKey: 'd1' };
  }
  if (/(career|job|work|business|profession|naukri|promotion|करियर|नौकरी|व्यवसाय|काम|कर्म)/.test(q)) {
    const base = buildHouseAnswer(10, chart, lang);
    const d10Lag = signSpoken(chart.charts.d10.lagnaSign, lang);
    const extra = lang === 'hi' ? `दशमांश (D10) लग्न ${d10Lag} राशि में है।` : `Your D10 Dashamsa Lagna is ${d10Lag}.`;
    return { ...base, text: `${base.text}\n\n${extra}`, chartKey: 'd1' };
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

// ==================== Web Speech + Conversation Controller ====================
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
        this.voices.find((v) => v.lang.toLowerCase() === 'hi-in' && /google|microsoft|natural|lekha/i.test(v.name))
        || this.voices.find((v) => v.lang.toLowerCase() === 'hi-in')
        || this.voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
        || this.voices.find((v) => /hindi/i.test(v.name))
        || null
      );
    }
    return (
      this.voices.find((v) => v.lang.toLowerCase() === 'en-in' && /google|microsoft|natural|rishi|veena|heera|neerja/i.test(v.name))
      || this.voices.find((v) => v.lang.toLowerCase() === 'en-in')
      || this.voices.find((v) => v.lang.toLowerCase() === 'en-gb')
      || this.voices.find((v) => v.lang.toLowerCase().startsWith('en'))
      || null
    );
  }

  setLanguage(lang) {
    this.lang = lang === 'hi' ? 'hi' : 'en';
  }

  stop() {
    this.sessionId += 1;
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

  speakFullLastAnswer() {
    if (!this.lastFullAnswer) return;
    // Break long paragraphs into comfortable utterances so Android/Chrome never truncates TTS at ~15s!
    const chunks = this.lastFullAnswer
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .flatMap((para) => {
        if (para.length <= 220) return [para];
        return para.match(/[^.।!?]+[.।!?]*/g)?.map((x) => x.trim()).filter(Boolean) || [para];
      });
    this.speakSegments(chunks.map((c) => ({ text: c, displayText: this.lastFullAnswer, source: 'gemini' })));
  }

  speakSegments(segments) {
    this.stop();
    if (!segments || !segments.length) return;
    const activeSession = this.sessionId;
    this.speaking = true;
    const bcp47 = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
    const voice = this.pickBestVoice(bcp47);

    if (!this.speechSupported) {
      this.playTextOnly(segments, activeSession);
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
      const speakText = seg.spokenText || seg.text;
      const shownText = seg.displayText || seg.text;
      const utter = new SpeechSynthesisUtterance(speakText);
      utter.lang = bcp47;
      if (voice) utter.voice = voice;
      utter.rate = this.lang === 'hi' ? 0.96 : 0.98;
      utter.pitch = 1;

      utter.onstart = () => {
        if (activeSession !== this.sessionId) return;
        this.onStateChange({ status: 'speaking', source: seg.source || 'local', model: seg.model });
        this.onTranscript({ agent: shownText });
        if (seg.house !== undefined || seg.planet !== undefined) {
          this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });
        }
      };

      utter.onend = () => {
        if (activeSession !== this.sessionId) return;
        setTimeout(() => speakNext(idx + 1), 180);
      };

      utter.onerror = () => {
        if (activeSession !== this.sessionId) return;
        this.speaking = false;
        this.onStateChange({
          status: 'error',
          message: this.lang === 'hi' ? 'आवाज़ उपलब्ध नहीं — पूरा उत्तर नीचे पढ़ें।' : 'Audio unavailable — read the full consultation below.',
        });
      };

      this.onStateChange({ status: 'speaking', source: seg.source || 'local', model: seg.model });
      this.onTranscript({ agent: shownText });
      if (seg.house !== undefined || seg.planet !== undefined) {
        this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });
      }

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        this.playTextOnly(segments.slice(idx), activeSession);
      }
    };

    speakNext(0);
  }

  playTextOnly(segments, activeSession) {
    let idx = 0;
    const step = () => {
      if (activeSession !== this.sessionId || idx >= segments.length) {
        this.speaking = false;
        this.onStateChange({ status: 'idle' });
        return;
      }
      const seg = segments[idx++];
      this.onStateChange({ status: 'speaking', source: seg.source || 'local', model: seg.model });
      this.onTranscript({ agent: seg.displayText || seg.text });
      this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });
      setTimeout(step, 3400);
    };
    step();
  }

  readKundali(chart) {
    if (!chart) return;
    this.speakSegments(buildFullReadingSegments(chart, this.lang));
  }

  async askText(query, chart) {
    const clean = (query || '').trim();
    if (!chart || !clean) return;

    this.stop();
    const currentSession = this.sessionId;
    this.onTranscript({ user: clean, agent: '' });

    const aiCfg = getAIConfig();
    let fallbackNotice = '';

    if (aiCfg.apiKey) {
      this.onStateChange({ status: 'thinking' });
      try {
        const aiRes = await askGeminiWithChart(clean, chart, this.lang, aiCfg, this.history);
        if (currentSession !== this.sessionId) return;

        // Persist turn in short consultation memory for natural follow-up questions
        this.history.push({ role: 'user', text: clean });
        this.history.push({ role: 'model', text: aiRes.text });
        if (this.history.length > 8) this.history = this.history.slice(-8);
        this.lastFullAnswer = aiRes.text;

        this.speakSegments([aiRes]);
        return;
      } catch (err) {
        if (currentSession !== this.sessionId) return;
        fallbackNotice = this.lang === 'hi'
          ? `[AI त्रुटि: ${err.message}]`
          : `[AI unavailable: ${err.message}]`;
      }
    }

    const res = answerVoiceQuestion(clean, chart, this.lang);
    if (res.isFullReading) {
      this.speakSegments(res.segments);
    } else {
      this.lastFullAnswer = res.text;
      this.speakSegments([res]);
      if (fallbackNotice) {
        this.onStateChange({ status: 'error', message: fallbackNotice });
      }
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
    const rec = new this.RecClass();
    rec.lang = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    this.recognition = rec;

    let finalHeard = '';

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
      this.onTranscript({ user: (finalHeard || interim).trim() });
    };

    rec.onerror = (event) => {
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
      const heard = finalHeard.trim();
      this.listening = false;
      if (heard) {
        this.askText(heard, chart);
      } else if (!this.speaking) {
        this.onStateChange({ status: 'idle' });
      }
    };

    try {
      rec.start();
    } catch {
      this.listening = false;
      this.onStateChange({
        status: 'error',
        message: this.lang === 'hi' ? 'माइक शुरू नहीं हो सका।' : 'Unable to start microphone.',
      });
    }
  }
}
