// Offline global & India city directory (10,941 cities including 4,243 Indian cities & towns).
// Instant seed list covers common queries immediately while ./data/cities.json loads in the background.

const SEED_CITIES = [
  { name: 'Jalandhar', region: 'Punjab, India', lat: 31.3260, lon: 75.5762, tz: 'Asia/Kolkata' },
  { name: 'New Delhi', region: 'Delhi, India', lat: 28.6139, lon: 77.2090, tz: 'Asia/Kolkata' },
  { name: 'Mumbai', region: 'Maharashtra, India', lat: 19.0760, lon: 72.8777, tz: 'Asia/Kolkata' },
  { name: 'Bengaluru', region: 'Karnataka, India', lat: 12.9716, lon: 77.5946, tz: 'Asia/Kolkata' },
  { name: 'Hyderabad', region: 'Telangana, India', lat: 17.3850, lon: 78.4867, tz: 'Asia/Kolkata' },
  { name: 'Chennai', region: 'Tamil Nadu, India', lat: 13.0827, lon: 80.2707, tz: 'Asia/Kolkata' },
  { name: 'Kolkata', region: 'West Bengal, India', lat: 22.5726, lon: 88.3639, tz: 'Asia/Kolkata' },
  { name: 'Pune', region: 'Maharashtra, India', lat: 18.5204, lon: 73.8567, tz: 'Asia/Kolkata' },
  { name: 'Jaipur', region: 'Rajasthan, India', lat: 26.9124, lon: 75.7873, tz: 'Asia/Kolkata' },
  { name: 'Ahmedabad', region: 'Gujarat, India', lat: 23.0225, lon: 72.5714, tz: 'Asia/Kolkata' },
  { name: 'Chandigarh', region: 'Chandigarh, India', lat: 30.7333, lon: 76.7794, tz: 'Asia/Kolkata' },
  { name: 'Amritsar', region: 'Punjab, India', lat: 31.6340, lon: 74.8723, tz: 'Asia/Kolkata' },
  { name: 'Ludhiana', region: 'Punjab, India', lat: 30.9010, lon: 75.8573, tz: 'Asia/Kolkata' },
  { name: 'Lucknow', region: 'Uttar Pradesh, India', lat: 26.8467, lon: 80.9462, tz: 'Asia/Kolkata' },
  { name: 'London', region: 'United Kingdom', lat: 51.5072, lon: -0.1276, tz: 'Europe/London' },
  { name: 'New York', region: 'New York, United States', lat: 40.7128, lon: -74.0060, tz: 'America/New_York' },
  { name: 'Toronto', region: 'Ontario, Canada', lat: 43.6532, lon: -79.3832, tz: 'America/Toronto' },
  { name: 'Dubai', region: 'United Arab Emirates', lat: 25.2048, lon: 55.2708, tz: 'Asia/Dubai' },
  { name: 'Sydney', region: 'New South Wales, Australia', lat: -33.8688, lon: 151.2093, tz: 'Australia/Sydney' },
  { name: 'Singapore', region: 'Singapore', lat: 1.3521, lon: 103.8198, tz: 'Asia/Singapore' },
];

let allCities = SEED_CITIES;
let citySearchIndex = SEED_CITIES.map((c) => ({
  city: c,
  nameL: c.name.toLowerCase(),
  regionL: c.region.toLowerCase(),
}));
let loadPromise = null;

export function loadCityDatabase() {
  if (!loadPromise) {
    loadPromise = fetch('./data/cities.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((rows) => {
        if (!Array.isArray(rows) || !rows.length) return allCities;
        allCities = rows.map(([name, region, lat, lon, tz]) => ({ name, region, lat, lon, tz }));
        citySearchIndex = allCities.map((c) => ({
          city: c,
          nameL: c.name.toLowerCase(),
          regionL: c.region.toLowerCase(),
        }));
        return allCities;
      })
      .catch(() => allCities);
  }
  return loadPromise;
}

export function searchCities(query, limit = 10) {
  const q = query.trim().toLowerCase();
  if (!q) return allCities.slice(0, limit);

  const exact = [];
  const starts = [];
  const wordMatch = [];
  const contains = [];

  for (let i = 0; i < citySearchIndex.length; i++) {
    const item = citySearchIndex[i];
    if (item.nameL === q) {
      exact.push(item.city);
    } else if (item.nameL.startsWith(q)) {
      starts.push(item.city);
    } else if (item.nameL.includes(` ${q}`)) {
      wordMatch.push(item.city);
    } else if (item.nameL.includes(q) || item.regionL.includes(q)) {
      contains.push(item.city);
    }
    if (exact.length + starts.length >= limit * 4) break;
  }

  return [...exact, ...starts, ...wordMatch, ...contains].slice(0, limit);
}

export function findCityExact(query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return null;
  const cityPart = q.split(',')[0].trim();
  const exactFull = citySearchIndex.find((i) => `${i.nameL}, ${i.regionL}` === q);
  if (exactFull) return exactFull.city;
  const exactName = citySearchIndex.find((i) => i.nameL === cityPart);
  if (exactName) return exactName.city;
  return null;
}

/**
 * Resolve exact UTC offset (in hours, DST-aware) for an IANA timezone at a given local date & time.
 * Uses only built-in browser Intl APIs — zero network requests.
 */
export function resolveTzOffsetHours(tzName, dateStr, timeStr) {
  if (!tzName || tzName === 'UTC') return 0;
  if (tzName === 'Asia/Kolkata' || tzName === 'Asia/Calcutta') return 5.5;

  const [y, m, d] = (dateStr || '2000-01-01').split('-').map(Number);
  const [hh, mm] = (timeStr || '12:00').split(':').map(Number);

  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tzName,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });

    const getOffsetMin = (utcMs) => {
      const parts = fmt.formatToParts(new Date(utcMs));
      const map = {};
      for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = Number(p.value);
      }
      const hour = map.hour === 24 ? 0 : map.hour;
      const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
      return Math.round((asUtc - utcMs) / 60000);
    };

    const roughUtc = Date.UTC(y, m - 1, d, hh, mm, 0);
    const off1 = getOffsetMin(roughUtc);
    const refinedUtc = roughUtc - off1 * 60000;
    const off2 = getOffsetMin(refinedUtc);
    return off2 / 60;
  } catch {
    return 5.5;
  }
}

export function formatTzOffset(tzHours) {
  const sign = tzHours >= 0 ? '+' : '-';
  const abs = Math.abs(tzHours);
  const h = Math.floor(abs);
  const m = Math.round((abs - h) * 60);
  return `UTC${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
