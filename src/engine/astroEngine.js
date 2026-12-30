import { createSwissEph, Body, Flag, HouseSystem, Ayanamsa } from '@kuntay/swisseph';
import {
  SIGN_NAMES,
  HOUSE_NAMES,
  NAKSHATRAS,
  NAKSHATRA_LORDS,
  PLANET_ORDER,
  PLANET_YEARS,
  DISPLAY_PLANET_ORDER,
  COMBUSTION_ORBS,
  getDignity,
} from './vedicConstants.js';
import { resolveTzOffsetHours } from '../data/cities.js';

const MS_PER_DAY = 86400000;
const DAYS_PER_YEAR = 365.25;
const NAK_SIZE = 360 / 27;
const PADA_SIZE = NAK_SIZE / 4;

let sweInstance = null;
let initPromise = null;
const loadedFiles = new Set();

async function fetchDataFile(filename) {
  const res = await fetch(`./ephemeris/${filename}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function getEngine(year = 2000) {
  if (!initPromise) {
    initPromise = (async () => {
      const files = {};
      try {
        const results = await Promise.allSettled(
          ['sepl_18.se1', 'semo_18.se1'].map(async (name) => ({
            name,
            bytes: await fetchDataFile(name),
          }))
        );
        for (const r of results) {
          if (r.status === 'fulfilled') {
            files[r.value.name] = r.value.bytes;
            loadedFiles.add(r.value.name);
          }
        }
      } catch {
        // Fallback handled internally
      }
      sweInstance = await createSwissEph({ files });
      return sweInstance;
    })();
  }

  const swe = await initPromise;

  if (year < 0) {
    const negFiles = ['seplm18.se1', 'semom18.se1'].filter((f) => !loadedFiles.has(f));
    if (negFiles.length) {
      const extra = {};
      for (const name of negFiles) {
        try {
          extra[name] = await fetchDataFile(name);
          loadedFiles.add(name);
        } catch {
          // ignore
        }
      }
      if (Object.keys(extra).length) swe.mountEphemeris(extra);
    }
  }

  return swe;
}

export function normalizeDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

export function getSign(deg) {
  return Math.floor(normalizeDeg(deg) / 30) + 1;
}

export function formatDegMin(deg) {
  const totalSec = Math.floor(Math.max(0, deg) * 3600 + 1e-6);
  const d = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  return `${String(d).padStart(2, '0')}°${String(m).padStart(2, '0')}′`;
}

export function formatDegMinSec(deg) {
  const totalSec = Math.floor(Math.max(0, deg) * 3600 + 1e-6);
  const d = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(d).padStart(2, '0')}°${String(m).padStart(2, '0')}′${String(s).padStart(2, '0')}″`;
}

export function getNakshatraInfo(deg) {
  const d = normalizeDeg(deg);
  const index = Math.floor(d / NAK_SIZE) % 27;
  const degInNak = d - index * NAK_SIZE;
  const pada = Math.min(4, Math.floor(degInNak / PADA_SIZE + 1e-9) + 1);
  const lord = NAKSHATRA_LORDS[index];
  return {
    index,
    name: NAKSHATRAS[index],
    lord,
    degInNak,
    formattedDeg: formatDegMin(degInNak),
    formatted: `${NAKSHATRAS[index]} (${formatDegMin(degInNak)})`,
    pada,
    padaLabel: `Pada ${pada}`,
    nakStart: index * NAK_SIZE,
    nakEnd: (index + 1) * NAK_SIZE,
  };
}

/**
 * D9 (Navamsa) sign — classical Parashari calculation
 */
export function getNavamsaSign(deg) {
  const d = normalizeDeg(deg);
  const sign = Math.floor(d / 30) + 1;
  const degInSign = d % 30;
  const navIndex = Math.floor((degInSign * 9) / 30 + 1e-6);

  let start;
  if (sign === 1 || sign === 4 || sign === 7 || sign === 10) {
    start = sign;
  } else if (sign === 2 || sign === 5 || sign === 8 || sign === 11) {
    start = ((sign + 8 - 1) % 12) + 1;
  } else {
    start = ((sign + 4 - 1) % 12) + 1;
  }
  return ((start + navIndex - 1) % 12) + 1;
}

/**
 * D10 (Dashamsa) sign — Career & Profession chart
 */
export function getD10Sign(deg) {
  const d = normalizeDeg(deg);
  const sign = Math.floor(d / 30) + 1;
  const degInSign = d % 30;
  const index = Math.floor(degInSign / 3 + 1e-6);

  const start = sign % 2 === 1 ? sign : ((sign + 8 - 1) % 12) + 1;
  return ((start + index - 1) % 12) + 1;
}

function buildDivisionalChart(lagnaSign, planetData, signKey) {
  const houseSigns = {};
  for (let h = 1; h <= 12; h++) {
    houseSigns[h] = ((lagnaSign + h - 2) % 12) + 1;
  }

  const houses = {};
  const planetHouse = {};
  for (let h = 1; h <= 12; h++) {
    houses[h] = [];
  }

  for (const name of DISPLAY_PLANET_ORDER) {
    const pSign = planetData[name][signKey];
    for (let h = 1; h <= 12; h++) {
      if (pSign === houseSigns[h]) {
        houses[h].push(name);
        planetHouse[name] = h;
        break;
      }
    }
  }

  return { lagnaSign, houseSigns, houses, planetHouse };
}

export function getBalanceDasha(moonDeg) {
  const nak = getNakshatraInfo(moonDeg);
  const remainingDeg = nak.nakEnd - normalizeDeg(moonDeg);
  const portion = remainingDeg / NAK_SIZE;
  const totalYears = PLANET_YEARS[nak.lord];
  const balanceYears = portion * totalYears;
  return {
    moonNakshatra: nak.name,
    moonNakIndex: nak.index,
    lord: nak.lord,
    startingLordIndex: PLANET_ORDER.indexOf(nak.lord),
    totalYears,
    balanceYears,
    balanceDays: balanceYears * DAYS_PER_YEAR,
    remainingPortion: portion,
    nakStart: nak.nakStart,
    nakEnd: nak.nakEnd,
  };
}

export function computeSubPeriods(parentLord, parentYears, parentStartMs, level = 1) {
  const lordIdx = PLANET_ORDER.indexOf(parentLord);
  const periods = [];
  let cursor = parentStartMs;
  for (let i = 0; i < 9; i++) {
    const lord = PLANET_ORDER[(lordIdx + i) % 9];
    const years = (parentYears * PLANET_YEARS[lord]) / 120;
    const days = years * DAYS_PER_YEAR;
    const endMs = cursor + days * MS_PER_DAY;
    periods.push({ lord, years, days, startMs: cursor, endMs, level });
    cursor = endMs;
  }
  return periods;
}

export function computeMahadashas(balanceInfo, birthMs) {
  const list = [];
  let cursor = birthMs;
  for (let i = 0; i < 9; i++) {
    const lord = PLANET_ORDER[(balanceInfo.startingLordIndex + i) % 9];
    const years = i === 0 ? balanceInfo.balanceYears : PLANET_YEARS[lord];
    const days = years * DAYS_PER_YEAR;
    const endMs = cursor + days * MS_PER_DAY;
    list.push({
      index: i,
      lord,
      fullYears: PLANET_YEARS[lord],
      years,
      days,
      startMs: cursor,
      endMs,
      isBirthBalance: i === 0,
    });
    cursor = endMs;
  }
  return list;
}

export function findActiveDasha(mahadashas, targetMs) {
  const md = mahadashas.find((m) => targetMs >= m.startMs && targetMs <= m.endMs);
  if (!md) return null;

  const ads = computeSubPeriods(md.lord, md.years, md.startMs, 2);
  const ad = ads.find((a) => targetMs >= a.startMs && targetMs <= a.endMs) || ads[ads.length - 1];

  const pads = computeSubPeriods(ad.lord, ad.years, ad.startMs, 3);
  const pad = pads.find((p) => targetMs >= p.startMs && targetMs <= p.endMs) || pads[pads.length - 1];

  const sookshmas = computeSubPeriods(pad.lord, pad.years, pad.startMs, 4);
  const sk = sookshmas.find((s) => targetMs >= s.startMs && targetMs <= s.endMs) || sookshmas[sookshmas.length - 1];

  return { md, ad, pad, sk, targetMs };
}

/**
 * Calculate complete Vedic Kundali using Lahiri Ayanamsa (Chitra Paksha),
 * Mean Lunar Nodes, Placidus Ascendant, and Whole Sign Bhavas.
 */
export async function calculateChart(profile) {
  const [year, month, day] = profile.date.split('-').map(Number);
  const [hour, minute] = profile.time.split(':').map(Number);
  const lat = Number(profile.lat);
  const lon = Number(profile.lon);
  const tzName = profile.tzName || 'Asia/Kolkata';

  if ([year, month, day, hour, minute, lat, lon].some((v) => Number.isNaN(v))) {
    throw new Error('Please enter a valid date, time, and select a place of birth from the list.');
  }

  const tzHours = resolveTzOffsetHours(tzName, profile.date, profile.time);
  const swe = await getEngine(year);

  const localHour = hour + minute / 60;
  const utcHour = localHour - tzHours;
  const jd = swe.julianDay(year, month, day, utcHour);

  // Strictly Lahiri (Chitra Paksha) Sidereal Ayanamsa
  swe.setSiderealMode(Ayanamsa.Lahiri);
  const ayanamsaDeg = swe.ayanamsa(jd);

  const houseResult = swe.houses(jd, lat, lon, HouseSystem.Placidus, { flags: Flag.Sidereal });
  const lagnaDeg = normalizeDeg(houseResult.ascendant);
  const lagnaSign = getSign(lagnaDeg);
  const lagnaNak = getNakshatraInfo(lagnaDeg);
  const lagnaNavamsa = getNavamsaSign(lagnaDeg);
  const lagnaD10 = getD10Sign(lagnaDeg);

  const lagna = {
    name: 'Lagna',
    degree: lagnaDeg,
    degInSign: lagnaDeg % 30,
    formattedDeg: formatDegMin(lagnaDeg % 30),
    formattedDegSec: formatDegMinSec(lagnaDeg % 30),
    sign: lagnaSign,
    signName: SIGN_NAMES[lagnaSign].full,
    nakshatra: lagnaNak,
    navamsa: lagnaNavamsa,
    d10: lagnaD10,
    pada: lagnaNak.pada,
    padaSign: lagnaNavamsa,
    speed: null,
    retrograde: false,
    house: 1,
    dignity: null,
    vargottama: lagnaSign === lagnaNavamsa,
  };

  const bodyMap = [
    ['Sun', Body.Sun],
    ['Moon', Body.Moon],
    ['Mars', Body.Mars],
    ['Mercury', Body.Mercury],
    ['Jupiter', Body.Jupiter],
    ['Venus', Body.Venus],
    ['Saturn', Body.Saturn],
    ['Rahu', Body.MeanNode],
  ];

  const planets = {};
  for (const [name, bodyId] of bodyMap) {
    const pos = swe.calc(jd, bodyId, { flags: Flag.Sidereal | Flag.Speed });
    const deg = normalizeDeg(pos.longitude);
    const sign = getSign(deg);
    const nak = getNakshatraInfo(deg);
    const navamsa = getNavamsaSign(deg);
    const d10 = getD10Sign(deg);
    const isNode = name === 'Rahu';
    const isLuminary = name === 'Sun' || name === 'Moon';
    const retrograde = !isNode && !isLuminary && pos.longitudeSpeed < 0;

    planets[name] = {
      name,
      degree: deg,
      degInSign: deg % 30,
      formattedDeg: formatDegMin(deg % 30),
      formattedDegSec: formatDegMinSec(deg % 30),
      sign,
      signName: SIGN_NAMES[sign].full,
      nakshatra: nak,
      navamsa,
      d10,
      pada: nak.pada,
      padaSign: navamsa,
      speed: pos.longitudeSpeed,
      retrograde,
      alwaysRetrograde: isNode,
      combust: false,
      sunDistance: null,
      combustOrb: null,
      isNode,
      dignity: getDignity(name, sign),
      d9Dignity: getDignity(name, navamsa),
      vargottama: sign === navamsa,
    };
  }

  // Ketu is always 180° opposite Rahu
  const ketuDeg = normalizeDeg(planets.Rahu.degree + 180);
  const ketuSign = getSign(ketuDeg);
  const ketuNak = getNakshatraInfo(ketuDeg);
  const ketuNavamsa = getNavamsaSign(ketuDeg);
  const ketuD10 = getD10Sign(ketuDeg);

  planets.Ketu = {
    name: 'Ketu',
    degree: ketuDeg,
    degInSign: ketuDeg % 30,
    formattedDeg: formatDegMin(ketuDeg % 30),
    formattedDegSec: formatDegMinSec(ketuDeg % 30),
    sign: ketuSign,
    signName: SIGN_NAMES[ketuSign].full,
    nakshatra: ketuNak,
    navamsa: ketuNavamsa,
    d10: ketuD10,
    pada: ketuNak.pada,
    padaSign: ketuNavamsa,
    speed: planets.Rahu.speed,
    retrograde: false,
    alwaysRetrograde: true,
    combust: false,
    sunDistance: null,
    combustOrb: null,
    isNode: true,
    dignity: getDignity('Ketu', ketuSign),
    d9Dignity: getDignity('Ketu', ketuNavamsa),
    vargottama: ketuSign === ketuNavamsa,
  };

  // Classical Parashari / Surya Siddhanta combustion (Ast) from Sun
  const sunDeg = planets.Sun.degree;
  for (const name of DISPLAY_PLANET_ORDER) {
    const p = planets[name];
    const orbSpec = COMBUSTION_ORBS[name];
    if (!orbSpec) {
      p.combust = false;
      p.sunDistance = name === 'Sun' ? 0 : null;
      p.combustOrb = null;
      continue;
    }
    const rawDiff = Math.abs(p.degree - sunDeg) % 360;
    const dist = rawDiff > 180 ? 360 - rawDiff : rawDiff;
    const orb = p.retrograde ? orbSpec.retro : orbSpec.direct;
    p.sunDistance = dist;
    p.combustOrb = orb;
    p.combust = dist <= orb;
  }

  const d1 = buildDivisionalChart(lagnaSign, planets, 'sign');
  const d9 = buildDivisionalChart(lagnaNavamsa, planets, 'navamsa');
  const d10 = buildDivisionalChart(lagnaD10, planets, 'd10');

  for (const name of DISPLAY_PLANET_ORDER) {
    planets[name].house = d1.planetHouse[name];
    planets[name].d9House = d9.planetHouse[name];
    planets[name].d10House = d10.planetHouse[name];
  }

  const birthMs = Date.UTC(year, month - 1, day, 0, 0, 0) + utcHour * 3600000;
  const dashaBalance = getBalanceDasha(planets.Moon.degree);
  const mahadashas = computeMahadashas(dashaBalance, birthMs);

  return {
    profile: { ...profile, tzHours, tzName },
    ayanamsaFormatted: formatDegMinSec(ayanamsaDeg),
    lagna,
    planets,
    charts: { d1, d9, d10 },
    dasha: { balance: dashaBalance, mahadashas, birthMs },
    houseNames: HOUSE_NAMES,
  };
}

export function formatShortDate(ms) {
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatDuration(years) {
  const totalDays = years * DAYS_PER_YEAR;
  if (totalDays >= 365.25) {
    const y = Math.floor(years);
    const remMonths = Math.round((years - y) * 12);
    if (remMonths === 12) return `${y + 1}y`;
    if (remMonths > 0) return `${y}y ${remMonths}m`;
    return `${y}y`;
  }
  if (totalDays >= 30) {
    const m = Math.floor(totalDays / 30.4375);
    const d = Math.round(totalDays - m * 30.4375);
    return d > 0 ? `${m}m ${d}d` : `${m}m`;
  }
  return `${Math.max(1, Math.round(totalDays))}d`;
}
