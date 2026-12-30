import { SIGN_NAMES, PLANET_META } from '../engine/vedicConstants.js';

// Canonical centroids and Rashi-number anchors for classic North Indian diamond Kundali (420x420)
const NORTH_HOUSES = {
  1:  { cx: 210, cy: 102, sx: 210, sy: 180 },
  2:  { cx: 106, cy: 50,  sx: 106, sy: 88  },
  3:  { cx: 52,  cy: 106, sx: 89,  sy: 106 },
  4:  { cx: 106, cy: 210, sx: 182, sy: 210 },
  5:  { cx: 52,  cy: 314, sx: 89,  sy: 314 },
  6:  { cx: 106, cy: 370, sx: 106, sy: 332 },
  7:  { cx: 210, cy: 318, sx: 210, sy: 240 },
  8:  { cx: 314, cy: 370, sx: 314, sy: 332 },
  9:  { cx: 368, cy: 314, sx: 331, sy: 314 },
  10: { cx: 314, cy: 210, sx: 238, sy: 210 },
  11: { cx: 368, cy: 106, sx: 331, sy: 106 },
  12: { cx: 314, cy: 50,  sx: 314, sy: 88  },
};

// Exact polygonal regions for all 12 bhavas inside the 420x420 North Indian grid (12..408)
const NORTH_HOUSE_POLYGONS = {
  1:  '210,12 309,111 210,210 111,111',
  2:  '12,12 210,12 111,111',
  3:  '12,12 111,111 12,210',
  4:  '111,111 210,210 111,309 12,210',
  5:  '12,210 111,309 12,408',
  6:  '12,408 111,309 210,408',
  7:  '111,309 210,210 309,309 210,408',
  8:  '210,408 309,309 408,408',
  9:  '408,408 309,309 408,210',
  10: '210,210 309,111 408,210 309,309',
  11: '408,12 408,210 309,111',
  12: '210,12 408,12 309,111',
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPlanetToken(name, chartData, chartKey, showDegrees = false, lang = 'en') {
  const meta = PLANET_META[name] || { abbr: name.slice(0, 2), hiAbbr: name.slice(0, 2), sa: name, hi: name, color: '#333', darkColor: '#eee' };
  const abbr = lang === 'hi' ? meta.hiAbbr : meta.abbr;
  if (name === 'Lagna') {
    const deg = showDegrees ? ` ${Math.floor(chartData.lagna.degInSign)}°` : '';
    const s = SIGN_NAMES[chartData.lagna.sign];
    return {
      text: `${abbr}${deg}`,
      color: meta.color,
      darkColor: meta.darkColor || meta.color,
      isCombust: false,
      isRetro: false,
      title: lang === 'hi'
        ? `लग्न · ${chartData.lagna.formattedDeg} · ${s.hi}`
        : `Lagna (Ascendant) · ${chartData.lagna.formattedDeg} · ${s.full}`,
    };
  }
  const p = chartData.planets[name];
  const retro = p.retrograde ? '*' : '';
  const combustMark = p.combust ? '^' : '';
  const deg = showDegrees && chartKey === 'd1' ? ` ${Math.floor(p.degInSign)}°` : '';
  const dignityMark = p.dignity?.key === 'exalted' && chartKey === 'd1' ? '↑'
    : p.dignity?.key === 'debilitated' && chartKey === 'd1' ? '↓'
    : '';
  const signId = chartKey === 'd1' ? p.sign : chartKey === 'd9' ? p.navamsa : p.d10;
  const s = SIGN_NAMES[signId];
  const retroTip = p.retrograde
    ? (lang === 'hi' ? ' · वक्री' : ' · Retrograde')
    : (p.alwaysRetrograde ? (lang === 'hi' ? ' · सदा वक्री (छाया ग्रह)' : ' · Always Retrograde (Node)') : '');
  const combustTip = p.combust
    ? (lang === 'hi'
      ? ` · अस्त (सूर्य से ${p.sunDistance?.toFixed(1)}°)`
      : ` · Combust (${p.sunDistance?.toFixed(1)}° from Sun)`)
    : '';
  const dignityTip = p.dignity && chartKey === 'd1'
    ? (lang === 'hi' ? ` · ${p.dignity.labelHi}` : ` · ${p.dignity.label}`)
    : '';

  return {
    text: `${abbr}${retro}${combustMark}${dignityMark}${deg}`,
    color: meta.color,
    darkColor: meta.darkColor || meta.color,
    isCombust: Boolean(p.combust),
    isRetro: Boolean(p.retrograde),
    title: lang === 'hi'
      ? `${meta.hi} · ${p.formattedDeg} · ${s.hi}${dignityTip}${retroTip}${combustTip}`
      : `${name} (${meta.sa}) · ${p.formattedDeg} · ${s.full}${dignityTip}${retroTip}${combustTip}`,
  };
}

/**
 * Classic North Indian Diamond Kundali SVG Renderer (Vedic Jyotish style · EN & Hindi)
 */
export function renderNorthIndianChart(chartObj, chartData, chartKey, options = {}) {
  const {
    title = 'D1',
    subtitle = 'Rashi',
    selectedPlanet = null,
    highlightedHouse = null,
    showDegrees = false,
    lang = 'en',
  } = options;

  // Background house highlight polygons (rendered beneath grid lines & labels)
  let housePolys = '';
  for (let h = 1; h <= 12; h++) {
    const isVoiceActive = highlightedHouse === h;
    housePolys += `<polygon points="${NORTH_HOUSE_POLYGONS[h]}" class="k-house-poly ${h === 1 ? 'is-lagna-poly' : ''} ${isVoiceActive ? 'is-voice-active' : ''}" data-house-poly="${h}" />`;
  }

  let houseNodes = '';
  for (let h = 1; h <= 12; h++) {
    const pos = NORTH_HOUSES[h];
    const signNum = chartObj.houseSigns[h];
    const signInfo = SIGN_NAMES[signNum];
    const occupants = [...chartObj.houses[h]];
    const hasHighlight = selectedPlanet && (occupants.includes(selectedPlanet) || (selectedPlanet === 'Lagna' && h === 1));
    const isVoiceHouse = highlightedHouse === h;

    const items = [];
    if (h === 1) {
      items.push({ name: 'Lagna', ...formatPlanetToken('Lagna', chartData, chartKey, showDegrees, lang) });
    }
    for (const pName of occupants) {
      items.push({ name: pName, ...formatPlanetToken(pName, chartData, chartKey, showDegrees, lang) });
    }

    const isNarrow = h === 3 || h === 5 || h === 9 || h === 11;
    const cols = isNarrow
      ? (showDegrees && chartKey === 'd1' ? 1 : (items.length > 3 ? 2 : 1))
      : (items.length === 1 ? 1 : 2);
    const actualCols = Math.max(1, Math.min(cols, items.length));
    const rows = Math.ceil(items.length / actualCols);
    const colGap = isNarrow ? 38 : (showDegrees && chartKey === 'd1' ? 62 : 48);
    const rowGap = isNarrow ? (showDegrees && chartKey === 'd1' ? 20 : 22) : 25;
    const fontSize = isNarrow ? (items.length > 3 ? 11.5 : 13) : (showDegrees && chartKey === 'd1' ? 11.8 : 13.8);
    const startY = pos.cy - ((rows - 1) * rowGap) / 2;

    let planetSvg = '';
    items.forEach((item, idx) => {
      const r = Math.floor(idx / actualCols);
      const c = idx % actualCols;
      const itemsInRow = r === rows - 1 ? items.length - r * actualCols : actualCols;
      const rowStartX = pos.cx - ((itemsInRow - 1) * colGap) / 2;
      const x = rowStartX + c * colGap;
      const y = startY + r * rowGap;
      const isSelected = selectedPlanet === item.name;
      const isLagna = item.name === 'Lagna';
      const fillClass = isSelected ? 'k-planet-selected' : isLagna ? 'k-planet-lagna' : 'k-planet-text';
      const estW = Math.max(36, Math.round(item.text.length * (showDegrees && chartKey === 'd1' ? 7.4 : 8.8) + 12));
      const maxPillW = actualCols > 1 ? colGap - 3 : (showDegrees && chartKey === 'd1' ? 64 : 50);
      const pillW = Math.min(estW, maxPillW);
      const pillH = Math.min(22, Math.max(17, rowGap - 2));
      const extraCls = `${item.isCombust ? 'is-combust' : ''} ${item.isRetro ? 'is-retro' : ''}`.trim();

      planetSvg += `
        <g class="k-planet-node ${isSelected ? 'is-selected' : ''} ${extraCls}" data-planet="${item.name}" style="--p-color:${item.color};--p-color-dark:${item.darkColor};" tabindex="0" role="button" aria-pressed="${isSelected ? 'true' : 'false'}" aria-label="${escapeXml(item.title)}">
          <title>${escapeXml(item.title)}</title>
          <rect x="${x - pillW / 2}" y="${y - pillH / 2}" width="${pillW}" height="${pillH}" rx="6" class="k-highlight-pill" />
          <text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" class="${fillClass} ${lang === 'hi' ? 'k-devanagari' : ''}" font-size="${fontSize}">${escapeXml(item.text)}</text>
        </g>`;
    });

    houseNodes += `
      <g class="k-house-group ${hasHighlight ? 'is-active-house' : ''} ${isVoiceHouse ? 'is-voice-active' : ''}" data-house="${h}" data-sign="${signNum}">
        <text x="${pos.sx}" y="${pos.sy}" text-anchor="middle" dominant-baseline="central" class="k-sign-num" pointer-events="none" aria-label="House ${h}, ${escapeXml(lang === 'hi' ? signInfo.hi : signInfo.full)}">
          <title>House ${h} · ${escapeXml(signInfo.hi)} (${escapeXml(signInfo.full)})</title>${signNum}
        </text>
        ${planetSvg}
      </g>`;
  }

  return `
    <svg viewBox="0 0 420 420" class="kundali-svg" data-chart-key="${escapeXml(chartKey)}" role="img" aria-label="${escapeXml(title)} ${escapeXml(subtitle)} North Indian Vedic Kundali">
      <rect x="6" y="6" width="408" height="408" rx="4" class="k-outer-rim" pointer-events="none" />
      <rect x="12" y="12" width="396" height="396" class="k-bg" pointer-events="none" />
      <g class="k-house-polys" pointer-events="none">${housePolys}</g>
      <rect x="12" y="12" width="396" height="396" class="k-frame" pointer-events="none" />
      <polygon points="210,12 408,210 210,408 12,210" class="k-inner-diamond" pointer-events="none" />
      <line x1="12" y1="12" x2="408" y2="408" class="k-line" pointer-events="none" />
      <line x1="408" y1="12" x2="12" y2="408" class="k-line" pointer-events="none" />
      <path d="M201,21 L210,12 L219,21" class="k-lagna-apex" pointer-events="none" />
      ${houseNodes}
    </svg>`;
}
