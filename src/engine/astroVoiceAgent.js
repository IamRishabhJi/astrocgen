// Astrocgen — Zero-API Interactive Voice Kundali Reader (Web Speech API)
// Speaks 100% directly from computed Lahiri chart JSON — zero hallucinations, zero API keys.

import {
  DISPLAY_PLANET_ORDER,
  SIGN_NAMES,
  NAKSHATRAS_HI,
  PLANET_META,
  HOUSE_SIGNIFICATIONS,
} from './vedicConstants.js';
import { findActiveDasha, formatShortDate } from './astroEngine.js';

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
  Sun: ['sun', 'surya', 'soorya', 'surya dev', 'सूर्य', 'सूरज', 'रवि'],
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
  { h: 1, terms: ['1st', 'first house', 'house 1', 'house one', 'bhava 1', '1st house', 'प्रथम', 'पहला भाव', 'पहले भाव', 'पहला घर'] },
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
    if (info.dignity.key === 'debilitated') return ' यह नीच अवस्था में है, अतः धैर्य और उपाय लाभकारी रहते हैं।';
    return '';
  }
  if (info.dignity.key === 'exalted') return ' It is exalted and carries strong dignity.';
  if (info.dignity.key === 'own') return ' It occupies its own sign, giving steady strength.';
  if (info.dignity.key === 'debilitated') return ' It is debilitated here, inviting patience and balanced effort.';
  return '';
}

function buildPlanetAnswer(planetName, chart, lang) {
  const info = chart.planets[planetName];
  const d = degRounded(info.degInSign);
  const h = info.house;
  const s = signSpoken(info.sign, lang);
  const nak = nakSpoken(info.nakshatra.name, lang);
  const d9 = signSpoken(info.navamsa, lang);
  const lord = planetSpoken(info.nakshatra.lord, lang);

  if (lang === 'hi') {
    const retro = info.retrograde ? ' वक्री अवस्था में' : '';
    const vargo = info.vargottama ? ' यह वर्गोत्तम भी है, जो इसे विशेष बल देता है।' : '';
    return {
      text: `${planetSpoken(planetName, 'hi')} आपकी कुण्डली के ${HOUSE_HI_ORDINALS[h]} भाव में ${s} राशि में ${d} अंश पर${retro} स्थित है। यह ${nak} नक्षत्र के चरण ${info.pada} में है, जिसके स्वामी ${lord} हैं। इस भाव से ${HOUSE_THEME_SHORT_HI[h]} देखा जाता है। नवमांश (D9) में यह ${d9} राशि में है।${dignityText(info, 'hi')}${vargo}`,
      house: h,
      planet: planetName,
      chartKey: 'd1',
    };
  }

  const retro = info.retrograde ? ', retrograde,' : '';
  const vargo = info.vargottama ? ' It is also Vargottama, sharing the same sign in D1 and D9 for extra resilience.' : '';
  return {
    text: `${planetSpoken(planetName, 'en')} is placed in your ${ORDINAL_WORDS[h]} house in ${s} at ${d} degrees${retro} in ${nak} nakshatra, Pada ${info.pada}, ruled by ${info.nakshatra.lord}. This house governs ${HOUSE_THEME_SHORT_EN[h]}. In the Navamsa D9 chart, it sits in ${d9}.${dignityText(info, 'en')}${vargo}`,
    house: h,
    planet: planetName,
    chartKey: 'd1',
  };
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
      : 'यह भाव खाली है, इसलिए इसके स्वामी की स्थिति महत्वपूर्ण है।';
    return {
      text: `आपका ${HOUSE_HI_ORDINALS[h]} भाव ${HOUSE_THEME_SHORT_HI[h]} से जुड़ा है। यहाँ ${s} राशि है, जिसके स्वामी ${PLANET_META[lord].hi} हैं। ${occText} भावेश ${PLANET_META[lord].hi} ${HOUSE_HI_ORDINALS[lordInfo.house]} भाव में ${SIGN_NAMES[lordInfo.sign].hi} राशि में स्थित हैं।`,
      house: h,
      planet: occ[0] || (h === 1 ? 'Lagna' : lord),
      chartKey: 'd1',
    };
  }

  const occText = occ.length
    ? `It holds ${occ.join(' and ')}.`
    : 'It is currently unoccupied, so its ruler plays the leading role.';
  return {
    text: `Your ${ORDINAL_WORDS[h]} house represents ${HOUSE_THEME_SHORT_EN[h]}. It falls in ${s}, ruled by ${lord}. ${occText} Its ruler ${lord} is placed in your ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en}.`,
    house: h,
    planet: occ[0] || (h === 1 ? 'Lagna' : lord),
    chartKey: 'd1',
  };
}

function buildLagnaAnswer(chart, lang) {
  const lag = chart.lagna;
  const lord = SIGN_NAMES[lag.sign].lord;
  const lordInfo = chart.planets[lord];

  if (lang === 'hi') {
    return {
      text: `आपका लग्न ${SIGN_NAMES[lag.sign].hi} (${SIGN_NAMES[lag.sign].sa}) है, ${degRounded(lag.degInSign)} अंश पर, ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र के चरण ${lag.pada} में। लग्नेश ${PLANET_META[lord].hi} ${HOUSE_HI_ORDINALS[lordInfo.house]} भाव में ${SIGN_NAMES[lordInfo.sign].hi} राशि में विराजमान हैं।`,
      house: 1,
      planet: 'Lagna',
      chartKey: 'd1',
    };
  }

  return {
    text: `Your Lagna or Ascendant is ${SIGN_NAMES[lag.sign].en} (${SIGN_NAMES[lag.sign].sa}) at ${degRounded(lag.degInSign)} degrees, in ${lag.nakshatra.name} nakshatra, Pada ${lag.pada}. Your Lagna lord is ${lord}, placed in the ${ORDINAL_WORDS[lordInfo.house]} house in ${SIGN_NAMES[lordInfo.sign].en}.`,
    house: 1,
    planet: 'Lagna',
    chartKey: 'd1',
  };
}

function buildMoonAnswer(chart, lang) {
  const moon = chart.planets.Moon;
  const bal = chart.dasha.balance;
  if (lang === 'hi') {
    return {
      text: `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है। चन्द्रमा ${HOUSE_HI_ORDINALS[moon.house]} भाव में ${degRounded(moon.degInSign)} अंश पर, ${nakSpoken(moon.nakshatra.name, 'hi')} नक्षत्र के चरण ${moon.pada} में स्थित है, जिसके स्वामी ${PLANET_META[moon.nakshatra.lord].hi} हैं। जन्म के समय ${PLANET_META[bal.lord].hi} महादशा का ${bal.balanceYears.toFixed(1)} वर्ष शेष था।`,
      house: moon.house,
      planet: 'Moon',
      chartKey: 'd1',
    };
  }
  return {
    text: `Your Moon sign or Janma Rashi is ${SIGN_NAMES[moon.sign].en} (${SIGN_NAMES[moon.sign].sa}). The Moon sits in your ${ORDINAL_WORDS[moon.house]} house at ${degRounded(moon.degInSign)} degrees, in ${moon.nakshatra.name} nakshatra, Pada ${moon.pada}, ruled by ${moon.nakshatra.lord}. At birth, ${bal.balanceYears.toFixed(1)} years of ${bal.lord} Mahadasha remained.`,
    house: moon.house,
    planet: 'Moon',
    chartKey: 'd1',
  };
}

function buildDashaAnswer(chart, lang) {
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());
  if (!active) {
    return {
      text: lang === 'hi'
        ? 'आज की तिथि इस 120 वर्षीय विंशोत्तरी दशा चक्र से बाहर है।'
        : 'Today falls outside this 120-year Vimshottari Dasha cycle.',
      house: null,
      planet: null,
      chartKey: 'd1',
    };
  }
  const mdHouse = chart.planets[active.md.lord]?.house || 1;
  if (lang === 'hi') {
    return {
      text: `वर्तमान में आपकी ${PLANET_META[active.md.lord].hi} महादशा में ${PLANET_META[active.ad.lord].hi} अन्तर्दशा और ${PLANET_META[active.pad.lord].hi} प्रत्यन्तर्दशा चल रही है। यह अन्तर्दशा ${formatShortDate(active.ad.endMs)} तक रहेगी। महादशा स्वामी ${PLANET_META[active.md.lord].hi} आपकी कुण्डली के ${HOUSE_HI_ORDINALS[mdHouse]} भाव में स्थित हैं।`,
      house: mdHouse,
      planet: active.md.lord,
      chartKey: 'd1',
    };
  }
  return {
    text: `You are currently running ${active.md.lord} Mahadasha, ${active.ad.lord} Antardasha, and ${active.pad.lord} Pratyantardasha. This Antardasha runs until ${formatShortDate(active.ad.endMs)}. Your Mahadasha lord ${active.md.lord} sits in the ${ORDINAL_WORDS[mdHouse]} house.`,
    house: mdHouse,
    planet: active.md.lord,
    chartKey: 'd1',
  };
}

/**
 * Generates ordered, synced reading segments for automated "Read Kundali".
 */
export function buildFullReadingSegments(chart, lang = 'en') {
  const name = chart.profile.name || (lang === 'hi' ? 'आपकी' : 'your');
  const lag = chart.lagna;
  const moon = chart.planets.Moon;
  const sun = chart.planets.Sun;
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());

  const segments = [];

  if (lang === 'hi') {
    segments.push({
      text: `नमस्कार। आइए ${name} की उत्तर भारतीय जन्म कुण्डली का संक्षिप्त वैदिक विश्लेषण सुनते हैं। आपका लग्न ${SIGN_NAMES[lag.sign].hi} राशि में ${degRounded(lag.degInSign)} अंश पर है, जो ${nakSpoken(lag.nakshatra.name, 'hi')} नक्षत्र के चरण ${lag.pada} में आता है।`,
      house: 1,
      planet: 'Lagna',
      chartKey: 'd1',
    });

    segments.push({
      text: `आपकी जन्म राशि ${SIGN_NAMES[moon.sign].hi} है। चन्द्रमा ${HOUSE_HI_ORDINALS[moon.house]} भाव में ${nakSpoken(moon.nakshatra.name, 'hi')} नक्षत्र, चरण ${moon.pada} में स्थित है।`,
      house: moon.house,
      planet: 'Moon',
      chartKey: 'd1',
    });

    segments.push({
      text: `सूर्य ${HOUSE_HI_ORDINALS[sun.house]} भाव में ${SIGN_NAMES[sun.sign].hi} राशि में ${degRounded(sun.degInSign)} अंश पर विराजमान है।`,
      house: sun.house,
      planet: 'Sun',
      chartKey: 'd1',
    });

    const highlights = DISPLAY_PLANET_ORDER.filter((n) => {
      const p = chart.planets[n];
      return p.dignity?.key === 'exalted' || p.dignity?.key === 'own' || p.vargottama;
    }).slice(0, 2);

    for (const hName of highlights) {
      const p = chart.planets[hName];
      const note = p.dignity?.key === 'exalted'
        ? 'उच्च अवस्था में विशेष बलवान'
        : p.dignity?.key === 'own'
          ? 'अपनी स्वराशि में स्थित'
          : 'वर्गोत्तम होकर शुभ बल प्राप्त';
      segments.push({
        text: `विशेष ग्रह स्थिति: ${PLANET_META[hName].hi} ${HOUSE_HI_ORDINALS[p.house]} भाव में ${SIGN_NAMES[p.sign].hi} राशि में ${note} है।`,
        house: p.house,
        planet: hName,
        chartKey: 'd1',
      });
    }

    const h7 = buildHouseAnswer(7, chart, 'hi');
    segments.push({ text: h7.text, house: 7, planet: h7.planet, chartKey: 'd1' });

    const h10 = buildHouseAnswer(10, chart, 'hi');
    segments.push({ text: h10.text, house: 10, planet: h10.planet, chartKey: 'd1' });

    if (active) {
      const dAns = buildDashaAnswer(chart, 'hi');
      segments.push(dAns);
    }

    segments.push({
      text: 'आप माइक बटन दबाकर किसी भी ग्रह, भाव, विवाह, करियर या दशा के बारे में पूछ सकते हैं।',
      house: null,
      planet: null,
      chartKey: 'd1',
    });

    return segments;
  }

  // English (en-IN)
  segments.push({
    text: `Namaste. Here is the Vedic Kundali reading for ${name}. Your Lagna is ${SIGN_NAMES[lag.sign].en} (${SIGN_NAMES[lag.sign].sa}) at ${degRounded(lag.degInSign)} degrees, in ${lag.nakshatra.name} nakshatra, Pada ${lag.pada}.`,
    house: 1,
    planet: 'Lagna',
    chartKey: 'd1',
  });

  segments.push({
    text: `Your Moon sign or Janma Rashi is ${SIGN_NAMES[moon.sign].en}. The Moon sits in your ${ORDINAL_WORDS[moon.house]} house in ${moon.nakshatra.name} nakshatra, Pada ${moon.pada}, ruled by ${moon.nakshatra.lord}.`,
    house: moon.house,
    planet: 'Moon',
    chartKey: 'd1',
  });

  segments.push({
    text: `The Sun is placed in your ${ORDINAL_WORDS[sun.house]} house in ${SIGN_NAMES[sun.sign].en} at ${degRounded(sun.degInSign)} degrees.`,
    house: sun.house,
    planet: 'Sun',
    chartKey: 'd1',
  });

  const highlights = DISPLAY_PLANET_ORDER.filter((n) => {
    const p = chart.planets[n];
    return p.dignity?.key === 'exalted' || p.dignity?.key === 'own' || p.vargottama;
  }).slice(0, 2);

  for (const hName of highlights) {
    const p = chart.planets[hName];
    const reason = p.dignity?.key === 'exalted'
      ? 'exalted for strong expression'
      : p.dignity?.key === 'own'
        ? 'in its own sign'
        : 'Vargottama across D1 and D9';
    segments.push({
      text: `Notable placement: ${hName} sits in your ${ORDINAL_WORDS[p.house]} house in ${SIGN_NAMES[p.sign].en}, ${reason}.`,
      house: p.house,
      planet: hName,
      chartKey: 'd1',
    });
  }

  const h7 = buildHouseAnswer(7, chart, 'en');
  segments.push({ text: h7.text, house: 7, planet: h7.planet, chartKey: 'd1' });

  const h10 = buildHouseAnswer(10, chart, 'en');
  segments.push({ text: h10.text, house: 10, planet: h10.planet, chartKey: 'd1' });

  if (active) {
    segments.push(buildDashaAnswer(chart, 'en'));
  }

  segments.push({
    text: 'Tap Ask by Voice to inquire about any planet, house, career, marriage, or dasha.',
    house: null,
    planet: null,
    chartKey: 'd1',
  });

  return segments;
}

/**
 * Deterministic intent matcher answering English, Hinglish, and Hindi questions directly from chart JSON.
 */
export function answerVoiceQuestion(rawQuery, chart, lang = 'en') {
  const q = (rawQuery || '').toLowerCase().trim();
  if (!q) {
    return {
      text: lang === 'hi'
        ? 'कृपया अपना प्रश्न फिर से पूछें, जैसे गुरु कहाँ है या मेरी राशि क्या है?'
        : 'Please ask a question, such as "Where is my Jupiter?" or "Tell me about my Lagna."',
      house: null,
      planet: null,
      chartKey: 'd1',
    };
  }

  // Full reading / overview
  if (/(read|overview|summary|full chart|poori kundali|पूरी कुण्डली|पढ़ो|सुनाओ|बताओ कुंडली)/.test(q)) {
    const segs = buildFullReadingSegments(chart, lang);
    return { isFullReading: true, segments: segs };
  }

  // Dasha intent
  if (/(dasha|mahadasha|antardasha|period|timing|दशा|महादशा|अन्तर्दशा|अंतर्दशा)/.test(q)) {
    return buildDashaAnswer(chart, lang);
  }

  // Moon / Rashi / Nakshatra intent
  if (/(nakshatra|star|pada|moon sign|janma rashi|my rashi|meri rashi|rashi|नक्षत्र|चरण|जन्म राशि|मेरी राशि)/.test(q) && !/(sun|surya|सूर्य)/.test(q)) {
    return buildMoonAnswer(chart, lang);
  }

  // Lagna / Ascendant intent
  if (/(lagna|ascendant|rising|first house|1st house|लग्न|उदित)/.test(q)) {
    return buildLagnaAnswer(chart, lang);
  }

  // Specific planets
  for (const [planet, terms] of Object.entries(PLANET_SYNONYMS)) {
    if (terms.some((term) => q.includes(term))) {
      return buildPlanetAnswer(planet, chart, lang);
    }
  }

  // Specific numbered house (1..12)
  for (const entry of HOUSE_WORDS) {
    if (entry.terms.some((term) => q.includes(term))) {
      return buildHouseAnswer(entry.h, chart, lang);
    }
  }
  const numMatch = q.match(/(?:house|bhava|भाव|घर)\s*(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)/);
  if (numMatch) {
    const h = Number(numMatch[1] || numMatch[2]);
    if (h >= 1 && h <= 12) return buildHouseAnswer(h, chart, lang);
  }

  // Life topics
  if (/(marriage|shaadi|shadi|partner|spouse|wife|husband|love|विवाह|शादी|जीवनसाथी)/.test(q)) {
    const base = buildHouseAnswer(7, chart, lang);
    const d9Lag = signSpoken(chart.charts.d9.lagnaSign, lang);
    const extra = lang === 'hi'
      ? ` नवमांश (D9) लग्न ${d9Lag} राशि में है।`
      : ` Your D9 Navamsa Lagna is ${d9Lag}.`;
    return { ...base, text: base.text + extra, chartKey: 'd9' };
  }

  if (/(career|job|work|business|profession|naukri|promotion|करियर|नौकरी|व्यवसाय|काम|कर्म)/.test(q)) {
    const base = buildHouseAnswer(10, chart, lang);
    const d10Lag = signSpoken(chart.charts.d10.lagnaSign, lang);
    const extra = lang === 'hi'
      ? ` दशमांश (D10) लग्न ${d10Lag} राशि में है।`
      : ` Your D10 Dashamsa Lagna is ${d10Lag}.`;
    return { ...base, text: base.text + extra, chartKey: 'd10' };
  }

  if (/(wealth|money|finance|income|paisa|salary|धन|पैसा|आय|संपत्ति)/.test(q)) {
    return buildHouseAnswer(2, chart, lang);
  }
  if (/(education|study|school|college|exam|padhai|पढ़ाई|शिक्षा|विद्या)/.test(q)) {
    return buildHouseAnswer(5, chart, lang);
  }
  if (/(health|body|fitness|disease|illness|स्वास्थ्य|तबीयत|रोग)/.test(q)) {
    return buildHouseAnswer(6, chart, lang);
  }
  if (/(luck|fortune|bhagya|destiny|dharma|भाग्य|किस्मत|धर्म)/.test(q)) {
    return buildHouseAnswer(9, chart, lang);
  }

  // Condition queries (Vargottama / Retrograde / Exalted / Debilitated)
  if (/(vargottama|वर्गोत्तम)/.test(q)) {
    const list = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].vargottama);
    if (!list.length) {
      return {
        text: lang === 'hi' ? 'आपकी कुण्डली में कोई ग्रह वर्गोत्तम नहीं है।' : 'There are no Vargottama planets in this chart.',
        house: null, planet: null, chartKey: 'd1',
      };
    }
    const p0 = list[0];
    return {
      text: lang === 'hi'
        ? `आपकी कुण्डली में ${list.map((n) => PLANET_META[n].hi).join(' और ')} वर्गोत्तम हैं, अर्थात लग्न व नवमांश दोनों में एक ही राशि में हैं।`
        : `Your Vargottama planets are ${list.join(' and ')}, occupying the same sign in both D1 and D9.`,
      house: chart.planets[p0].house, planet: p0, chartKey: 'd1',
    };
  }

  if (/(retrograde|vakri|वक्री)/.test(q)) {
    const list = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].retrograde);
    if (!list.length) {
      return {
        text: lang === 'hi' ? 'इस कुण्डली में कोई मुख्य ग्रह वक्री नहीं है।' : 'No planets are retrograde in this chart.',
        house: null, planet: null, chartKey: 'd1',
      };
    }
    const p0 = list[0];
    return {
      text: lang === 'hi'
        ? `इस कुण्डली में ${list.map((n) => PLANET_META[n].hi).join(' और ')} वक्री अवस्था में हैं।`
        : `The retrograde planets in this chart are ${list.join(' and ')}.`,
      house: chart.planets[p0].house, planet: p0, chartKey: 'd1',
    };
  }

  if (/(exalted|uchcha|strong|उच्च|बलवान)/.test(q)) {
    const list = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].dignity?.key === 'exalted');
    if (!list.length) {
      return {
        text: lang === 'hi' ? 'लग्न कुण्डली में कोई ग्रह उच्च राशि में नहीं है।' : 'No planets are exalted in the D1 chart.',
        house: null, planet: null, chartKey: 'd1',
      };
    }
    const p0 = list[0];
    return {
      text: lang === 'hi'
        ? `उच्च राशि में स्थित ग्रह: ${list.map((n) => PLANET_META[n].hi).join(' और ')}।`
        : `Exalted planets in your D1 chart: ${list.join(' and ')}.`,
      house: chart.planets[p0].house, planet: p0, chartKey: 'd1',
    };
  }

  if (/(debilitated|neecha|weak|नीच|कमजोर)/.test(q)) {
    const list = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].dignity?.key === 'debilitated');
    if (!list.length) {
      return {
        text: lang === 'hi' ? 'लग्न कुण्डली में कोई ग्रह नीच राशि में नहीं है।' : 'No planets are debilitated in the D1 chart.',
        house: null, planet: null, chartKey: 'd1',
      };
    }
    const p0 = list[0];
    return {
      text: lang === 'hi'
        ? `नीच राशि में स्थित ग्रह: ${list.map((n) => PLANET_META[n].hi).join(' और ')}।`
        : `Debilitated planets in your D1 chart: ${list.join(' and ')}.`,
      house: chart.planets[p0].house, planet: p0, chartKey: 'd1',
    };
  }

  // Fallback
  return {
    text: lang === 'hi'
      ? 'मैं किसी भी ग्रह जैसे गुरु, शनि, मंगल, या किसी भी भाव, लग्न, नक्षत्र, विवाह, करियर या विंशोत्तरी दशा का उत्तर दे सकता हूँ।'
      : 'I can answer questions about any planet like Jupiter, Saturn, or Mars, any house from 1st to 12th, your Lagna, Moon Nakshatra, marriage, career, or current Dasha.',
    house: null,
    planet: null,
    chartKey: 'd1',
  };
}

// ==================== Web Speech API Controller ====================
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

  refreshVoices() {
    if (!this.speechSupported) return;
    this.voices = window.speechSynthesis.getVoices() || [];
  }

  pickBestVoice(bcp47) {
    if (!this.voices.length) this.refreshVoices();
    const lower = bcp47.toLowerCase();
    if (lower.startsWith('hi')) {
      return (
        this.voices.find((v) => v.lang.toLowerCase() === 'hi-in' && /google|microsoft|natural|female|lekha/i.test(v.name))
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

  speakSegments(segments) {
    this.stop();
    if (!segments || !segments.length) return;
    const activeSession = this.sessionId;
    this.speaking = true;
    const bcp47 = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
    const voice = this.pickBestVoice(bcp47);

    // If TTS is unsupported, still run live text & visual chart highlight playback!
    if (!this.speechSupported) {
      this.playTextOnly(segments, activeSession);
      return;
    }

    const speakNext = (idx) => {
      if (activeSession !== this.sessionId) return;
      if (idx >= segments.length) {
        this.speaking = false;
        this.onHighlight({ house: null, planet: null, chartKey: 'd1' });
        this.onStateChange({ status: 'idle' });
        return;
      }

      const seg = segments[idx];
      const utter = new SpeechSynthesisUtterance(seg.text);
      utter.lang = bcp47;
      if (voice) utter.voice = voice;
      utter.rate = this.lang === 'hi' ? 0.96 : 0.98;
      utter.pitch = 1;

      utter.onstart = () => {
        if (activeSession !== this.sessionId) return;
        this.onStateChange({ status: 'speaking' });
        this.onTranscript({ agent: seg.text });
        this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });
      };

      utter.onend = () => {
        if (activeSession !== this.sessionId) return;
        setTimeout(() => speakNext(idx + 1), 180);
      };

      utter.onerror = () => {
        if (activeSession !== this.sessionId) return;
        this.speaking = false;
        this.onHighlight({ house: null, planet: null, chartKey: 'd1' });
        this.onStateChange({ status: 'error', message: this.lang === 'hi' ? 'आवाज़ चलाने में समस्या आई। पाठ नीचे दिख रहा है।' : 'Audio playback unavailable — showing transcript.' });
      };

      // Update immediately too in case some mobile browsers skip onstart
      this.onStateChange({ status: 'speaking' });
      this.onTranscript({ agent: seg.text });
      this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });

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
        this.onHighlight({ house: null, planet: null, chartKey: 'd1' });
        this.onStateChange({ status: 'idle' });
        return;
      }
      const seg = segments[idx++];
      this.onStateChange({ status: 'speaking' });
      this.onTranscript({ agent: seg.text });
      this.onHighlight({ house: seg.house ?? null, planet: seg.planet ?? null, chartKey: seg.chartKey || 'd1' });
      setTimeout(step, 3400);
    };
    step();
  }

  readKundali(chart) {
    if (!chart) return;
    const segs = buildFullReadingSegments(chart, this.lang);
    this.speakSegments(segs);
  }

  askText(query, chart) {
    if (!chart) return;
    this.onTranscript({ user: query });
    const res = answerVoiceQuestion(query, chart, this.lang);
    if (res.isFullReading) {
      this.speakSegments(res.segments);
    } else {
      this.speakSegments([res]);
    }
  }

  startListening(chart) {
    if (!this.recognitionSupported) {
      this.onStateChange({
        status: 'unsupported',
        message: this.lang === 'hi'
          ? 'इस ब्राउज़र में माइक सुविधा उपलब्ध नहीं है। नीचे दिए गए त्वरित प्रश्नों का उपयोग करें।'
          : 'Voice recognition is not supported in this browser (try Chrome/Edge). Use the quick questions below!',
      });
      return;
    }

    this.stop();
    const bcp47 = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
    const rec = new this.RecClass();
    rec.lang = bcp47;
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
      let msg;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        msg = this.lang === 'hi'
          ? 'माइक की अनुमति बंद है। ब्राउज़र सेटिंग में Microphone Allow करें।'
          : 'Microphone permission denied. Please allow microphone access in your browser.';
      } else if (err === 'no-speech') {
        msg = this.lang === 'hi'
          ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
          : 'No speech detected. Please tap Ask by Voice and try again.';
      } else {
        msg = this.lang === 'hi'
          ? 'आवाज़ पहचानने में समस्या आई। नीचे त्वरित प्रश्न चुनें।'
          : 'Could not recognize speech. Please try again or tap a quick question.';
      }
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
