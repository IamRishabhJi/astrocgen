// Astrocgen — Ornate Gold-on-Maroon Royal Vedic Navagraha Medallion Symbols
// Designed to match Astrocgen's warm saffron, sindoor-maroon & antique gold theme.
// Uses solid gold silhouettes + concentric engraved rings with zero duplicate SVG def IDs.

const GOLD = '#F5CF74';
const GOLD_DEEP = '#C99028';
const GOLD_SOFT = '#FCE4A2';

// Subtle jewel-tinted deep maroon backgrounds per planet matching website Vedic palette
const COIN_BG = {
  Lagna:   '#4E1210', // Deep Sindoor Maroon
  Sun:     '#5A190B', // Royal Surya Maroon-Saffron
  Moon:    '#1E2144', // Deep Chandra Night-Indigo
  Mars:    '#571117', // Deep Mangal Crimson
  Mercury: '#15382B', // Deep Budh Emerald-Pine
  Jupiter: '#4D2B08', // Deep Guru Amber-Bronze
  Venus:   '#4F1634', // Deep Shukra Rose-Wine
  Saturn:  '#1E2242', // Deep Shani Neelam-Indigo
  Rahu:    '#311B45', // Deep Rahu Cosmic-Plum
  Ketu:    '#4A2512', // Deep Ketu Copper-Umber
};

const EMBLEM_PATHS = {
  // Lagna: Rising sun over sacred temple horizon & diamond apex
  Lagna: `
    <path d="M9.5 29.5h29" stroke="${GOLD}" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M12.5 33.2h23" stroke="${GOLD_DEEP}" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M16.2 29.2a7.8 7.8 0 0 1 15.6 0z" fill="${GOLD}"/>
    <path d="M24 12.2v5.2M17.2 14.8l2.6 4.1M30.8 14.8l-2.6 4.1M12.4 20.6l3.9 2.4M35.6 20.6l-3.9 2.4" stroke="${GOLD_SOFT}" stroke-width="2" stroke-linecap="round"/>
    <polygon points="24,18.2 27.6,23.5 24,25.6 20.4,23.5" fill="${GOLD_DEEP}"/>
    <circle cx="24" cy="23" r="1.4" fill="#fff8e0"/>
  `,

  // Sun (Surya): Royal radiant solar disc with bold flame rays & sacred bindu
  Sun: `
    <path d="M24 8.2l2.1 5.2 5.3-2-1.8 5.3 5.4 1.6-4.5 3.4 3.4 4.5-5.4-1.6-1.8 5.3-2.7-4.9-2.7 4.9-1.8-5.3-5.4 1.6 3.4-4.5-4.5-3.4 5.4-1.6-1.8-5.3 5.3 2z" fill="${GOLD_DEEP}"/>
    <path d="M24 10.6l1.7 4.6 4.4-2.1-1.1 4.8 4.8 1.1-3.5 3.3 3.5 3.3-4.8 1.1 1.1 4.8-4.4-2.1-1.7 4.6-1.7-4.6-4.4 2.1 1.1-4.8-4.8-1.1 3.5-3.3-3.5-3.3 4.8-1.1-1.1-4.8 4.4 2.1z" fill="${GOLD}"/>
    <circle cx="24" cy="24" r="6.4" fill="#5A190B" stroke="${GOLD_SOFT}" stroke-width="1.3"/>
    <circle cx="24" cy="24" r="4.6" fill="${GOLD}"/>
    <circle cx="24" cy="24" r="1.8" fill="#5A190B"/>
  `,

  // Moon (Chandra): Ornate crescent moon cradled with twinkling stars
  Moon: `
    <path d="M26.8 10.5c-7.5-.4-13.8 5.4-14.2 13-.4 7.5 5.4 13.8 13 14.2 4.6.2 8.9-1.8 11.6-5.2-1.6.6-3.3.9-5.1.8-6.4-.3-11.3-5.8-11-12.2.3-4.6 3.1-8.5 7-10.3-.4-.2-.9-.3-1.3-.3z" fill="${GOLD}"/>
    <path d="M29.8 15.2l1 2.4 2.5.2-1.9 1.6.6 2.5-2.2-1.3-2.2 1.3.6-2.5-1.9-1.6 2.5-.2z" fill="${GOLD_SOFT}"/>
    <circle cx="34.2" cy="24.2" r="1.4" fill="${GOLD_SOFT}"/>
    <circle cx="29.4" cy="27.2" r="1" fill="${GOLD}"/>
    <path d="M18.8 14.6c-2.6 2.1-4.2 5.4-4 9" stroke="#fff6d6" stroke-width="1" stroke-linecap="round" opacity="0.55"/>
  `,

  // Mars (Mangal): Bold warrior shield-orb with crisp spearhead arrow
  Mars: `
    <circle cx="20.2" cy="27.4" r="8.2" fill="none" stroke="${GOLD}" stroke-width="3"/>
    <circle cx="20.2" cy="27.4" r="4.6" fill="${GOLD_DEEP}"/>
    <circle cx="20.2" cy="27.4" r="2.2" fill="${GOLD_SOFT}"/>
    <path d="M25.8 21.8l8.8-8.8" stroke="${GOLD}" stroke-width="3" stroke-linecap="round"/>
    <polygon points="36.6,11 35.8,20.8 26.8,11.8" fill="${GOLD}"/>
    <path d="M15.8 22.8l-2-2.2M24.6 32l2 2" stroke="${GOLD_SOFT}" stroke-width="1.3" stroke-linecap="round" opacity="0.7"/>
  `,

  // Mercury (Budha): Ornate winged-crown Budh crest over sacred cross
  Mercury: `
    <path d="M15.6 10.6c1.6 3.1 4.8 4.8 8.4 4.8s6.8-1.7 8.4-4.8" stroke="${GOLD_SOFT}" stroke-width="2.5" stroke-linecap="round" fill="none"/>
    <path d="M15.6 10.6c-1.8 1.4-2.2 3.4-.6 4.7 1.3 1 3 1.4 4.8 1.4M32.4 10.6c1.8 1.4 2.2 3.4.6 4.7-1.3 1-3 1.4-4.8 1.4" stroke="${GOLD}" stroke-width="1.5" stroke-linecap="round" fill="none"/>
    <circle cx="24" cy="21.4" r="6.2" fill="${GOLD}"/>
    <circle cx="24" cy="21.4" r="3" fill="#15382B"/>
    <circle cx="24" cy="21.4" r="1.4" fill="${GOLD_SOFT}"/>
    <path d="M24 27.6v9.2M18.4 32.6h11.2" stroke="${GOLD}" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="24" cy="36.8" r="1.6" fill="${GOLD_SOFT}"/>
  `,

  // Jupiter (Guru): Regal sacred Guru glyph adorned with lotus crown & flame tip
  Jupiter: `
    <path d="M14.2 19.8c0-5 3.4-8.4 7.8-8.4 4.1 0 6.6 2.8 6.6 6.8 0 4.8-3.4 8.2-7.8 10.4h13.8" stroke="${GOLD}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <path d="M29.4 11.4v24.4" stroke="${GOLD}" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M25.6 35.8h7.6" stroke="${GOLD_SOFT}" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="14.2" cy="19.8" r="2.2" fill="${GOLD_SOFT}"/>
    <path d="M29.4 8.2l1.6 2.8h-3.2z" fill="${GOLD_SOFT}"/>
    <circle cx="21.4" cy="17.8" r="1.8" fill="${GOLD_DEEP}"/>
  `,

  // Venus (Shukra): Elegant golden lotus-mirror Shukra symbol with side sparkles
  Venus: `
    <circle cx="24" cy="19.2" r="8.2" fill="${GOLD}"/>
    <circle cx="24" cy="19.2" r="4.8" fill="#4F1634"/>
    <polygon points="24,15.6 26.8,19.2 24,22.8 21.2,19.2" fill="${GOLD_SOFT}"/>
    <path d="M24 27.4v9.4M18 32.4h12" stroke="${GOLD}" stroke-width="2.9" stroke-linecap="round"/>
    <path d="M12.4 18.2l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8zM35.6 18.2l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z" fill="${GOLD_SOFT}"/>
  `,

  // Saturn (Shani): Iconic tilted ringed planet Saturn with crisp golden rings
  Saturn: `
    <ellipse cx="24" cy="24.2" rx="14.2" ry="4.4" transform="rotate(-24 24 24.2)" fill="none" stroke="${GOLD_DEEP}" stroke-width="2.8" opacity="0.9"/>
    <circle cx="24" cy="24" r="7.8" fill="${GOLD}"/>
    <path d="M17.2 21.2c4.1 1.6 9.3 1.4 13.6-.8" stroke="#1E2242" stroke-width="1.3" stroke-linecap="round" opacity="0.65"/>
    <path d="M17 26.8c4.4 1.6 9.4 1.3 13.8-.9" stroke="#1E2242" stroke-width="1.1" stroke-linecap="round" opacity="0.5"/>
    <path d="M11 29.8c2.6 2.8 10 2.6 17.5-.7 7.1-3.2 10.6-7.8 9.2-10.2" fill="none" stroke="${GOLD_SOFT}" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="14.6" cy="14.6" r="1.2" fill="${GOLD_SOFT}"/>
    <circle cx="34.8" cy="33.4" r="1.1" fill="${GOLD_SOFT}"/>
  `,

  // Rahu (North Node): Coiled rising serpent-hood crown with golden lunar nodes
  Rahu: `
    <path d="M14.2 30.8c-3.4-5.4-2.8-13.2 2.2-17.2 4.6-3.7 10.6-3.7 15.2 0 5 4 5.6 11.8 2.2 17.2" fill="none" stroke="${GOLD}" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M17.8 27.6c-1.8-4-.8-8.9 2.4-11.2 2.2-1.6 5.4-1.6 7.6 0 3.2 2.3 4.2 7.2 2.4 11.2" fill="none" stroke="${GOLD_DEEP}" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="14.2" cy="31.8" r="3.4" fill="${GOLD}"/>
    <circle cx="33.8" cy="31.8" r="3.4" fill="${GOLD}"/>
    <circle cx="14.2" cy="31.8" r="1.4" fill="#311B45"/>
    <circle cx="33.8" cy="31.8" r="1.4" fill="#311B45"/>
    <polygon points="24,14 27.6,20.8 24,25.2 20.4,20.8" fill="${GOLD_SOFT}"/>
    <circle cx="24" cy="20.4" r="1.4" fill="#311B45"/>
  `,

  // Ketu (South Node): Mystic descending flag-comet arc with star crest
  Ketu: `
    <path d="M14.2 17.2c-3.4 5.4-2.8 13.2 2.2 17.2 4.6 3.7 10.6 3.7 15.2 0 5-4 5.6-11.8 2.2-17.2" fill="none" stroke="${GOLD}" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M17.8 20.4c-1.8 4-.8 8.9 2.4 11.2 2.2 1.6 5.4 1.6 7.6 0 3.2-2.3 4.2-7.2 2.4-11.2" fill="none" stroke="${GOLD_DEEP}" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="14.2" cy="16.2" r="3.4" fill="${GOLD}"/>
    <circle cx="33.8" cy="16.2" r="3.4" fill="${GOLD}"/>
    <circle cx="14.2" cy="16.2" r="1.4" fill="#4A2512"/>
    <circle cx="33.8" cy="16.2" r="1.4" fill="#4A2512"/>
    <path d="M24 12.6v15.2" stroke="${GOLD_SOFT}" stroke-width="2.1" stroke-linecap="round"/>
    <polygon points="24,12.6 30.2,15.8 24,19" fill="${GOLD_SOFT}"/>
  `,
};

export function getGrahaSvg(name, className = 'graha-svg-icon') {
  const bg = COIN_BG[name] || COIN_BG.Lagna;
  const inner = EMBLEM_PATHS[name] || EMBLEM_PATHS.Sun;
  return `
    <svg class="graha-coin-svg ${className}" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="${bg}" stroke="${GOLD_DEEP}" stroke-width="1.4"/>
      <circle cx="24" cy="24" r="20.6" fill="none" stroke="${GOLD}" stroke-width="1.5"/>
      <circle cx="24" cy="24" r="18.3" fill="none" stroke="${GOLD_DEEP}" stroke-width="0.9" stroke-dasharray="1.8 1.6"/>
      ${inner}
    </svg>`.trim();
}

// Delicate 12-petal Vedic lotus / solar emblem for section headers & brand accent
export const LOTUS_DIVIDER_SVG = `
  <svg class="vedic-ornament" viewBox="0 0 120 20" fill="none" aria-hidden="true">
    <line x1="0" y1="10" x2="44" y2="10" stroke="currentColor" stroke-width="0.9" opacity="0.45"/>
    <polygon points="60,2 67,10 60,18 53,10" stroke="currentColor" stroke-width="1.1" fill="none"/>
    <circle cx="60" cy="10" r="2.2" fill="currentColor"/>
    <circle cx="48" cy="10" r="1.4" fill="currentColor" opacity="0.7"/>
    <circle cx="72" cy="10" r="1.4" fill="currentColor" opacity="0.7"/>
    <line x1="76" y1="10" x2="120" y2="10" stroke="currentColor" stroke-width="0.9" opacity="0.45"/>
  </svg>
`;
