import { DISPLAY_PLANET_ORDER, HOUSE_NAMES, SIGN_NAMES } from './vedicConstants.js';
import { formatShortDate } from './astroEngine.js';

export function exportChartAsJSON(chart) {
  const payload = {
    brand: 'Astrocgen',
    system: 'Vedic Jyotish · North Indian · Lahiri Ayanamsa',
    profile: {
      name: chart.profile.name,
      dateOfBirth: chart.profile.date,
      timeOfBirth: chart.profile.time,
      placeOfBirth: chart.profile.region
        ? `${chart.profile.city}, ${chart.profile.region}`
        : chart.profile.city,
    },
    ayanamsa: chart.ayanamsaFormatted,
    lagna: {
      sign: SIGN_NAMES[chart.lagna.sign].full,
      degree: chart.lagna.formattedDegSec,
      nakshatra: chart.lagna.nakshatra.formatted,
      pada: chart.lagna.pada,
      d9Navamsa: SIGN_NAMES[chart.lagna.navamsa].full,
      d10Dashamsa: SIGN_NAMES[chart.lagna.d10].full,
    },
    planets: DISPLAY_PLANET_ORDER.map((name) => {
      const p = chart.planets[name];
      return {
        name,
        degree: p.formattedDegSec,
        rashi: SIGN_NAMES[p.sign].full,
        houseD1: p.house,
        nakshatra: p.nakshatra.formatted,
        nakshatraLord: p.nakshatra.lord,
        pada: p.pada,
        d9Navamsa: SIGN_NAMES[p.navamsa].full,
        d10Dashamsa: SIGN_NAMES[p.d10].full,
        retrograde: p.retrograde,
        dignity: p.dignity?.label || 'Neutral',
        vargottama: p.vargottama,
      };
    }),
    charts: {
      d1: buildExportHouses(chart.charts.d1),
      d9: buildExportHouses(chart.charts.d9),
      d10: buildExportHouses(chart.charts.d10),
    },
    vimshottariDasha: {
      moonNakshatra: chart.dasha.balance.moonNakshatra,
      birthLord: chart.dasha.balance.lord,
      balanceYears: Number(chart.dasha.balance.balanceYears.toFixed(4)),
      mahadashas: chart.dasha.mahadashas.map((m) => ({
        lord: m.lord,
        years: Number(m.years.toFixed(4)),
        start: formatShortDate(m.startMs),
        end: formatShortDate(m.endMs),
      })),
    },
  };

  downloadBlob(
    JSON.stringify(payload, null, 2),
    `astrocgen-${slugify(chart.profile.name)}-${chart.profile.date}.json`,
    'application/json'
  );
}

function buildExportHouses(chartObj) {
  const rows = [];
  for (let h = 1; h <= 12; h++) {
    rows.push({
      house: HOUSE_NAMES[h],
      rashi: SIGN_NAMES[chartObj.houseSigns[h]].full,
      planets: chartObj.houses[h],
    });
  }
  return rows;
}

export function exportChartAsCSV(chart) {
  const place = chart.profile.region
    ? `${chart.profile.city}, ${chart.profile.region}`
    : chart.profile.city;

  const lines = [
    '# Astrocgen — Vedic Kundali Report (Lahiri · North Indian)',
    `# Name,${escapeCsv(chart.profile.name)}`,
    `# Date of Birth,${chart.profile.date}`,
    `# Time of Birth,${chart.profile.time}`,
    `# Place of Birth,${escapeCsv(place)}`,
    `# Lahiri Ayanamsa,${chart.ayanamsaFormatted}`,
    '',
    'GRAHAS & NAKSHATRAS',
    'Planet,Degree,Rashi,House,Nakshatra,Nakshatra Lord,Pada,D9 Navamsa,D10 Dashamsa,Status',
  ];

  const lag = chart.lagna;
  lines.push([
    'Lagna', lag.formattedDeg, SIGN_NAMES[lag.sign].full, '1st (Lagna)',
    lag.nakshatra.formatted, lag.nakshatra.lord, `Pada ${lag.pada}`,
    SIGN_NAMES[lag.navamsa].full, SIGN_NAMES[lag.d10].full, '-',
  ].map(escapeCsv).join(','));

  for (const name of DISPLAY_PLANET_ORDER) {
    const p = chart.planets[name];
    const status = [
      p.retrograde ? 'Retrograde' : '',
      p.dignity?.label || '',
      p.vargottama ? 'Vargottama' : '',
    ].filter(Boolean).join(' · ') || 'Direct';

    lines.push([
      name, p.formattedDeg, SIGN_NAMES[p.sign].full, HOUSE_NAMES[p.house],
      p.nakshatra.formatted, p.nakshatra.lord, `Pada ${p.pada}`,
      SIGN_NAMES[p.navamsa].full, SIGN_NAMES[p.d10].full, status,
    ].map(escapeCsv).join(','));
  }

  for (const [label, c] of [
    ['D1 (RASHI) CHART', chart.charts.d1],
    ['D9 (NAVAMSA) CHART', chart.charts.d9],
    ['D10 (DASHAMSA) CHART', chart.charts.d10],
  ]) {
    lines.push('', label, 'House,Rashi,Planets');
    for (let h = 1; h <= 12; h++) {
      lines.push([
        HOUSE_NAMES[h],
        SIGN_NAMES[c.houseSigns[h]].full,
        c.houses[h].length ? c.houses[h].join(' & ') : 'Empty',
      ].map(escapeCsv).join(','));
    }
  }

  lines.push('', 'VIMSHOTTARI DASHA (120 YEARS)', 'Mahadasha,Years,Start,End');
  for (const m of chart.dasha.mahadashas) {
    lines.push([m.lord, m.years.toFixed(2), formatShortDate(m.startMs), formatShortDate(m.endMs)].map(escapeCsv).join(','));
  }

  downloadBlob(
    lines.join('\n'),
    `astrocgen-${slugify(chart.profile.name)}-${chart.profile.date}.csv`,
    'text/csv;charset=utf-8'
  );
}

function escapeCsv(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function slugify(s) {
  return String(s || 'kundali').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kundali';
}

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
