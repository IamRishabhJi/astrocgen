// Astrocgen — Vedic Jyotish Constants (Lahiri Sidereal · English & Hindi Devanagari)

export const SIGN_NAMES = {
  1:  { en: 'Aries',       sa: 'Mesh',     hi: 'मेष',     full: 'Mesh (Aries)',        short: 'Ari', abbr: 'Ar', hiAbbr: 'मे', lord: 'Mars',    element: 'Fire',  modality: 'Movable' },
  2:  { en: 'Taurus',      sa: 'Vrishabh', hi: 'वृषभ',    full: 'Vrishabh (Taurus)',   short: 'Tau', abbr: 'Ta', hiAbbr: 'वृ', lord: 'Venus',   element: 'Earth', modality: 'Fixed' },
  3:  { en: 'Gemini',      sa: 'Mithun',   hi: 'मिथुन',   full: 'Mithun (Gemini)',     short: 'Gem', abbr: 'Ge', hiAbbr: 'मि', lord: 'Mercury', element: 'Air',   modality: 'Dual' },
  4:  { en: 'Cancer',      sa: 'Kark',     hi: 'कर्क',    full: 'Kark (Cancer)',       short: 'Can', abbr: 'Cn', hiAbbr: 'क',  lord: 'Moon',    element: 'Water', modality: 'Movable' },
  5:  { en: 'Leo',         sa: 'Singh',    hi: 'सिंह',    full: 'Singh (Leo)',         short: 'Leo', abbr: 'Le', hiAbbr: 'सिं', lord: 'Sun',     element: 'Fire',  modality: 'Fixed' },
  6:  { en: 'Virgo',       sa: 'Kanya',    hi: 'कन्या',   full: 'Kanya (Virgo)',       short: 'Vir', abbr: 'Vi', hiAbbr: 'कन्या', lord: 'Mercury', element: 'Earth', modality: 'Dual' },
  7:  { en: 'Libra',       sa: 'Tula',     hi: 'तुला',    full: 'Tula (Libra)',        short: 'Lib', abbr: 'Li', hiAbbr: 'तु', lord: 'Venus',   element: 'Air',   modality: 'Movable' },
  8:  { en: 'Scorpio',     sa: 'Vrishchik',hi: 'वृश्चिक', full: 'Vrishchik (Scorpio)', short: 'Sco', abbr: 'Sc', hiAbbr: 'वृश्चि', lord: 'Mars',    element: 'Water', modality: 'Fixed' },
  9:  { en: 'Sagittarius', sa: 'Dhanu',    hi: 'धनु',     full: 'Dhanu (Sagittarius)', short: 'Sag', abbr: 'Sg', hiAbbr: 'ध',  lord: 'Jupiter', element: 'Fire',  modality: 'Dual' },
  10: { en: 'Capricorn',   sa: 'Makar',    hi: 'मकर',     full: 'Makar (Capricorn)',   short: 'Cap', abbr: 'Cp', hiAbbr: 'म',  lord: 'Saturn',  element: 'Earth', modality: 'Movable' },
  11: { en: 'Aquarius',    sa: 'Kumbh',    hi: 'कुम्भ',   full: 'Kumbh (Aquarius)',    short: 'Aqu', abbr: 'Aq', hiAbbr: 'कुं', lord: 'Saturn',  element: 'Air',   modality: 'Fixed' },
  12: { en: 'Pisces',      sa: 'Meen',     hi: 'मीन',     full: 'Meen (Pisces)',       short: 'Pis', abbr: 'Pi', hiAbbr: 'मी', lord: 'Jupiter', element: 'Water', modality: 'Dual' },
};

export const HOUSE_NAMES = {
  1: '1st (Lagna)', 2: '2nd', 3: '3rd', 4: '4th',
  5: '5th', 6: '6th', 7: '7th', 8: '8th',
  9: '9th', 10: '10th', 11: '11th', 12: '12th',
};

export const HOUSE_NAMES_HI = {
  1: 'प्रथम (लग्न)', 2: 'द्वितीय', 3: 'तृतीय', 4: 'चतुर्थ',
  5: 'पञ्चम', 6: 'षष्ठ', 7: 'सप्तम', 8: 'अष्टम',
  9: 'नवम', 10: 'दशम', 11: 'एकादश', 12: 'द्वादश',
};

export const HOUSE_SIGNIFICATIONS = {
  1:  { en: 'Tanu · Self, Body & Vitality',           hi: 'तनु · शरीर, व्यक्तित्व और आरोग्य' },
  2:  { en: 'Dhana · Wealth, Family & Speech',        hi: 'धन · संपत्ति, कुटुम्ब और वाणी' },
  3:  { en: 'Sahaja · Courage, Effort & Siblings',    hi: 'सहज · पराक्रम, प्रयास और भाई-बहन' },
  4:  { en: 'Sukha · Home, Mother & Inner Peace',     hi: 'सुख · माता, गृह, वाहन और शान्ति' },
  5:  { en: 'Putra · Intellect, Merit & Creativity',  hi: 'पुत्र · बुद्धि, विद्या और सन्तान' },
  6:  { en: 'Ari · Health, Service & Discipline',     hi: 'अरि · रोग, ऋण, शत्रु और सेवा' },
  7:  { en: 'Yuvati · Marriage & Partnerships',       hi: 'युवति · विवाह, जीवनसाथी और व्यापार' },
  8:  { en: 'Randhra · Transformation & Longevity',   hi: 'रन्ध्र · आयु, परिवर्तन और गूढ़ ज्ञान' },
  9:  { en: 'Dharma · Fortune, Wisdom & Guru',        hi: 'धर्म · भाग्य, धर्म और गुरु कृपा' },
  10: { en: 'Karma · Career, Status & Action',        hi: 'कर्म · कार्यक्षेत्र, पद और प्रतिष्ठा' },
  11: { en: 'Labha · Gains, Income & Networks',       hi: 'लाभ · आय, सफलता और मित्र' },
  12: { en: 'Vyaya · Liberation, Rest & Foreign Lands', hi: 'व्यय · मोक्ष, व्यय और विदेश' },
};

export const NAKSHATRAS = [
  'Ashwini', 'Bharani', 'Krittika', 'Rohini', 'Mrigashira',
  'Ardra', 'Punarvasu', 'Pushya', 'Ashlesha',
  'Magha', 'Purva Phalguni', 'Uttara Phalguni',
  'Hasta', 'Chitra', 'Swati', 'Vishakha',
  'Anuradha', 'Jyeshtha', 'Mula', 'Purva Ashadha',
  'Uttara Ashadha', 'Shravana', 'Dhanishta',
  'Shatabhisha', 'Purva Bhadrapada', 'Uttara Bhadrapada', 'Revati',
];

export const NAKSHATRAS_HI = {
  Ashwini: 'अश्विनी', Bharani: 'भरणी', Krittika: 'कृत्तिका', Rohini: 'रोहिणी', Mrigashira: 'मृगशिरा',
  Ardra: 'आर्द्रा', Punarvasu: 'पुनर्वसु', Pushya: 'पुष्य', Ashlesha: 'अश्लेषा',
  Magha: 'मघा', 'Purva Phalguni': 'पूर्वाफाल्गुनी', 'Uttara Phalguni': 'उत्तराफाल्गुनी',
  Hasta: 'हस्त', Chitra: 'चित्रा', Swati: 'स्वाति', Vishakha: 'विशाखा',
  Anuradha: 'अनुराधा', Jyeshtha: 'ज्येष्ठा', Mula: 'मूल', 'Purva Ashadha': 'पूर्वाषाढ़ा',
  'Uttara Ashadha': 'उत्तराषाढ़ा', Shravana: 'श्रवण', Dhanishta: 'धनिष्ठा',
  Shatabhisha: 'शतभिषा', 'Purva Bhadrapada': 'पूर्वभाद्रपद', 'Uttara Bhadrapada': 'उत्तरभाद्रपद', Revati: 'रेवती',
};

export const NAKSHATRA_LORDS = [
  'Ketu', 'Venus', 'Sun', 'Moon', 'Mars',
  'Rahu', 'Jupiter', 'Saturn', 'Mercury',
  'Ketu', 'Venus', 'Sun', 'Moon', 'Mars',
  'Rahu', 'Jupiter', 'Saturn', 'Mercury',
  'Ketu', 'Venus', 'Sun', 'Moon', 'Mars',
  'Rahu', 'Jupiter', 'Saturn', 'Mercury',
];

export const PLANET_ORDER = [
  'Ketu', 'Venus', 'Sun', 'Moon', 'Mars', 'Rahu', 'Jupiter', 'Saturn', 'Mercury',
];

export const PLANET_YEARS = {
  Ketu: 7,
  Venus: 20,
  Sun: 6,
  Moon: 10,
  Mars: 7,
  Rahu: 18,
  Jupiter: 16,
  Saturn: 19,
  Mercury: 17,
};

export const DISPLAY_PLANET_ORDER = [
  'Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn', 'Rahu', 'Ketu',
];

export const PLANET_META = {
  Lagna:   { sa: 'Lagna',   hi: 'लग्न',  abbr: 'As', hiAbbr: 'ल',  color: '#D4441A', darkColor: '#FF8659', role: 'Ascendant',          roleHi: 'उदय राशि' },
  Sun:     { sa: 'Surya',   hi: 'सूर्य',  abbr: 'Su', hiAbbr: 'सू', color: '#D95B00', darkColor: '#FF9B42', role: 'Soul & Vitality',    roleHi: 'आत्मा व तेज' },
  Moon:    { sa: 'Chandra', hi: 'चन्द्र', abbr: 'Mo', hiAbbr: 'चं', color: '#1E5AA8', darkColor: '#74B5FF', role: 'Mind & Emotions',    roleHi: 'मन व भावना' },
  Mars:    { sa: 'Mangal',  hi: 'मंगल',  abbr: 'Ma', hiAbbr: 'मं', color: '#C82333', darkColor: '#FF6B6B', role: 'Energy & Courage',   roleHi: 'ऊर्जा व पराक्रम' },
  Mercury: { sa: 'Budha',   hi: 'बुध',   abbr: 'Me', hiAbbr: 'बु', color: '#138A4B', darkColor: '#4ADE80', role: 'Intellect & Speech', roleHi: 'बुद्धि व वाणी' },
  Jupiter: { sa: 'Guru',    hi: 'गुरु',  abbr: 'Ju', hiAbbr: 'गु', color: '#B87900', darkColor: '#FACC15', role: 'Wisdom & Grace',     roleHi: 'ज्ञान व कृपा' },
  Venus:   { sa: 'Shukra',  hi: 'शुक्र', abbr: 'Ve', hiAbbr: 'शु', color: '#B5267A', darkColor: '#F472B6', role: 'Harmony & Arts',     roleHi: 'सौन्दर्य व सुख' },
  Saturn:  { sa: 'Shani',   hi: 'शनि',   abbr: 'Sa', hiAbbr: 'श',  color: '#3F4694', darkColor: '#98A6FF', role: 'Discipline & Karma', roleHi: 'कर्म व अनुशासन' },
  Rahu:    { sa: 'Rahu',    hi: 'राहु',  abbr: 'Ra', hiAbbr: 'रा', color: '#5F4B8B', darkColor: '#C0A6FF', role: 'North Lunar Node',   roleHi: 'छाया ग्रह' },
  Ketu:    { sa: 'Ketu',    hi: 'केतु',  abbr: 'Ke', hiAbbr: 'के', color: '#8C4F1E', darkColor: '#E5A36B', role: 'South Lunar Node',   roleHi: 'छाया ग्रह' },
};

// Classical Parashari / Surya Siddhanta combustion (Ast) orbs in degrees from Sun
export const COMBUSTION_ORBS = {
  Moon:    { direct: 12, retro: 12 },
  Mars:    { direct: 17, retro: 17 },
  Mercury: { direct: 14, retro: 12 },
  Jupiter: { direct: 11, retro: 11 },
  Venus:   { direct: 10, retro: 8 },
  Saturn:  { direct: 15, retro: 15 },
};

// Classical Parashari dignities (sign indices 1..12)
const EXALTATION = {
  Sun: 1, Moon: 2, Mars: 10, Mercury: 6, Jupiter: 4, Venus: 12, Saturn: 7, Rahu: 2, Ketu: 8,
};
const DEBILITATION = {
  Sun: 7, Moon: 8, Mars: 4, Mercury: 12, Jupiter: 10, Venus: 6, Saturn: 1, Rahu: 8, Ketu: 2,
};
const OWN_SIGNS = {
  Sun: [5],
  Moon: [4],
  Mars: [1, 8],
  Mercury: [3, 6],
  Jupiter: [9, 12],
  Venus: [2, 7],
  Saturn: [10, 11],
  Rahu: [11],
  Ketu: [8],
};

export function getDignity(planet, sign) {
  if (!planet || planet === 'Lagna') return null;
  if (EXALTATION[planet] === sign) return { key: 'exalted', label: 'Exalted', labelHi: 'उच्च', short: 'Ex' };
  if (DEBILITATION[planet] === sign) return { key: 'debilitated', label: 'Debilitated', labelHi: 'नीच', short: 'Db' };
  if (OWN_SIGNS[planet]?.includes(sign)) return { key: 'own', label: 'Own Sign', labelHi: 'स्वराशि', short: 'Ow' };
  return null;
}

export const DEFAULT_PROFILE = {
  id: 'default-kundali',
  name: 'Rishabh',
  date: '2006-08-29',
  time: '19:46',
  city: 'Jalandhar',
  region: 'Punjab, India',
  lat: 31.3260,
  lon: 75.5762,
  tzName: 'Asia/Kolkata',
};
