# Astrocgen

Production-ready static Vedic Astrology website featuring **North Indian Kundali** charts (**D1 Rashi**, **D9 Navamsa**, **D10 Dashamsa**), **Grahas & Nakshatras**, **4-level Vimshottari Dasha**, and **Lahiri Ayanamsa** calculations.

## Features

- **Simple Input:** Name, Date of Birth, Time of Birth, and Place of Birth only.
- **Offline City Search:** Instant search across **10,941 cities** (4,243 Indian cities & towns + 6,698 major cities worldwide) with automatic DST-aware timezone offset resolution.
- **Pure Vedic North Indian Style:** D1, D9, and D10 diamond Kundali charts with degree toggle, cross-chart Graha highlighting, Bhava breakdown tables, Nakshatra Padas, Vargottama detector, and Shodashvarga summary matrix.
- **Vimshottari Dasha:** Live 4-level Mahadasha → Antardasha → Pratyantardasha → Sookshma explorer, 120-year timeline bar, and date lookup.
- **Zero APIs / Free Static Hosting:** Builds cleanly to `dist/` with relative paths (`base: './'`) for GitHub Pages, Cloudflare Pages, Netlify, or Vercel.

## Commands

```bash
npm install
npm run dev      # local development
npm run build    # production static build -> dist/
```

## Copyright & Open-Source Attribution

© 2026 Astrocgen. All rights reserved.

Built with `@kuntay/swisseph` (Swiss Ephemeris 2.10.03, GNU AGPL-3.0-or-later). See `node_modules/@kuntay/swisseph/LICENSE` and `NOTICE` for upstream license terms.
