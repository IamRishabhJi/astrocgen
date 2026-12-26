// Custom cohesive Vedic Navagraha SVG symbols (thin brass/ink engraving style)
// Scales crisply at any size and adapts to both light & dark themes.

const SVG_PATHS = {
  Lagna: `
    <path d="M5 17h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M12 6l4.5 7.5h-9L12 6z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none"/>
    <circle cx="12" cy="11.2" r="1.3" fill="currentColor"/>
  `,
  Sun: `
    <circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.5" fill="none"/>
    <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
    <path d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2M5.8 5.8l1.6 1.6M16.6 16.6l1.6 1.6M18.2 5.8l-1.6 1.6M7.4 16.6l-1.6 1.6" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/>
  `,
  Moon: `
    <path d="M15.4 4.8a7.4 7.4 0 1 0 3.8 11.4A6.1 6.1 0 0 1 15.4 4.8z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none"/>
    <circle cx="16.8" cy="7.6" r="1" fill="currentColor"/>
  `,
  Mars: `
    <circle cx="10.2" cy="13.8" r="5" stroke="currentColor" stroke-width="1.55" fill="none"/>
    <path d="M13.8 10.2l5.2-5.2M14.5 5h4.5v4.5" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  `,
  Mercury: `
    <circle cx="12" cy="10.6" r="3.9" stroke="currentColor" stroke-width="1.5" fill="none"/>
    <path d="M8.6 4.4c.8 1.5 2 2.3 3.4 2.3s2.6-.8 3.4-2.3" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" fill="none"/>
    <path d="M12 14.5v6M9.1 17.8h5.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
  `,
  Jupiter: `
    <path d="M7 9.6c0-2.6 1.6-4.2 3.7-4.2 2.2 0 3.5 1.5 3.5 3.7 0 2.7-2 4.6-4.4 5.9h8.2" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <path d="M15.4 5.2v14.2" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/>
  `,
  Venus: `
    <circle cx="12" cy="9.2" r="4.8" stroke="currentColor" stroke-width="1.55" fill="none"/>
    <path d="M12 14v6M8.8 17.4h6.4" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/>
  `,
  Saturn: `
    <path d="M7.5 4.4v10.2M5.2 7.2h5.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M7.5 11.4c1.3-1.4 3-2 4.6-1.6 2 .5 2.7 2.4 1.6 4.5-.8 1.5-.7 3.1.4 4.1 1 .9 2.6.8 3.7-.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/>
  `,
  Rahu: `
    <path d="M7.2 16.5a2.1 2.1 0 1 1 0 .01M16.8 16.5a2.1 2.1 0 1 1 0 .01" stroke="currentColor" stroke-width="1.45" fill="none"/>
    <path d="M8.5 14.8c-1.8-2.6-1.5-6.6 1-8.5 1.5-1.1 3.5-1.1 5 0 2.5 1.9 2.8 5.9 1 8.5" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" fill="none"/>
  `,
  Ketu: `
    <path d="M7.2 7.5a2.1 2.1 0 1 1 0 .01M16.8 7.5a2.1 2.1 0 1 1 0 .01" stroke="currentColor" stroke-width="1.45" fill="none"/>
    <path d="M8.5 9.2c-1.8 2.6-1.5 6.6 1 8.5 1.5 1.1 3.5 1.1 5 0 2.5-1.9 2.8-5.9 1-8.5" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" fill="none"/>
  `,
};

export function getGrahaSvg(name, className = 'graha-svg-icon') {
  const inner = SVG_PATHS[name] || SVG_PATHS.Sun;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${inner}</svg>`;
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
