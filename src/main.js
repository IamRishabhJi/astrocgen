// Offline bundled Hindi / Devanagari fonts (zero external CDN or API calls)
import '@fontsource/noto-sans-devanagari/devanagari-400.css';
import '@fontsource/noto-sans-devanagari/devanagari-500.css';
import '@fontsource/noto-sans-devanagari/devanagari-600.css';
import '@fontsource/noto-serif-devanagari/devanagari-600.css';
import '@fontsource/noto-serif-devanagari/devanagari-700.css';

import {
  DEFAULT_PROFILE,
  DISPLAY_PLANET_ORDER,
  SIGN_NAMES,
  HOUSE_NAMES,
  HOUSE_NAMES_HI,
  HOUSE_SIGNIFICATIONS,
  NAKSHATRAS_HI,
  PLANET_META,
} from './engine/vedicConstants.js';
import {
  calculateChart,
  computeSubPeriods,
  findActiveDasha,
  formatShortDate,
  formatDuration,
} from './engine/astroEngine.js';
import { exportChartAsJSON, exportChartAsCSV } from './engine/exportUtils.js';
import {
  loadCityDatabase,
  searchCities,
  findCityExact,
  formatTzOffset,
  resolveTzOffsetHours,
} from './data/cities.js';
import { renderNorthIndianChart } from './components/chartSvg.js';
import { getGrahaSvg } from './components/grahaIcons.js';
import {
  VoiceKundaliAgent,
  GEMINI_MODELS,
  TTS_VOICES,
  DEFAULT_TTS_VOICE,
  downloadVoicePack,
  isVoicePackCached,
  getAIConfig,
  saveAIConfig,
  clearAIConfig,
  clearLocalTtsCache,
  testGeminiKey,
} from './engine/astroVoiceAgent.js';

const STORAGE_KEY_PROFILES = 'astrocgen_saved_kundalis_v1';
const STORAGE_KEY_THEME = 'astrocgen_theme_v1';
const STORAGE_KEY_LANG = 'astrocgen_lang_v1';
const MS_PER_DAY = 86400000;

const I18N = {
  en: {
    brandSub: 'वैदिक ज्योतिष · उत्तर भारतीय · लाहिड़ी',
    heroTitle: 'Janma Kundali',
    heroTitleSub: '· जन्म कुण्डली',
    heroDesc: 'North Indian Vedic Birth Chart · Lahiri Ayanamsa · D1, D9, D10 & Vimshottari Dasha',
    labelName: 'Name',
    placeholderName: 'Enter full name',
    labelDate: 'Date of Birth',
    labelTime: 'Time of Birth',
    labelPlace: 'Place of Birth',
    placeholderPlace: 'Start typing any city or town…',
    generate: 'Generate Kundali',
    generating: 'Generating…',
    tzAuto: 'Timezone auto-set',
    saved: 'Saved',
    save: '+ Save',
    export: 'Export ▾',
    exportJson: 'Download JSON',
    exportCsv: 'Download CSV',
    print: 'Print / Save PDF',
    savedTitle: 'Saved Kundalis',
    savedNote: 'Saved privately on this device. Nothing is sent to any server.',
    footerTag: 'वैदिक ज्योतिष · उत्तर भारतीय · लाहिड़ी अयनांश',
    tabCharts: 'Kundali Charts',
    tabPositions: 'Grahas & Nakshatras',
    tabDasha: 'Vimshottari Dasha',
    tabDivisional: 'Divisional Matrix',
    showDeg: 'Show Degrees',
    hideDeg: 'Hide Degrees',
    tileLagna: 'Lagna (Ascendant)',
    tileMoon: 'Janma Rashi (Moon)',
    tileSun: 'Surya Rashi (Sun)',
    tileDasha: 'Current Mahadasha',
    northBadge: 'North Indian',
    lahiriBadge: 'Lahiri',
    d1Title: 'D1 · Lagna / Rashi',
    d9Title: 'D9 · Navamsa',
    d10Title: 'D10 · Dashamsa',
    legendLagna: 'Lagna',
    legendRetro: 'Vakri (Retro)',
    legendCombust: 'Ast (Combust)',
    legendExalt: 'Uchcha (Exalted)',
    legendDebil: 'Neecha (Debilitated)',
    legendHint: 'Houses 1–12 are fixed in North Indian style; numbers mark Rashis (1 = Mesh … 12 = Meen).',
    inspectLead: 'Select a Graha to inspect across D1, D9 & D10',
    inspectSub: 'Tap inside any Kundali or choose below',
    clear: 'Clear',
    d1Table: 'D1 Bhava Breakdown',
    d9Table: 'D9 Navamsa Breakdown',
    d10Table: 'D10 Dashamsa Breakdown',
    colBhava: 'Bhava',
    colRashi: 'Rashi',
    colGrahas: 'Grahas',
    colNakshatra: 'Nakshatra',
    posTitle: 'Graha Spashta & Nakshatra Positions',
    posSub: 'Nirayana (Sidereal) longitudes · Lahiri Ayanamsa',
    posHint: 'Tap any row to highlight across charts',
    colGraha: 'Graha',
    colDeg: 'Degree',
    colLord: 'Lord',
    colPada: 'Pada',
    colStatus: 'Status',
    dashaTitle: 'Vimshottari Dasha',
    janmaNak: 'Janma Nakshatra',
    birthLord: 'Birth Lord',
    birthBal: 'Balance at Birth',
    checkDate: 'Check date:',
    today: 'Today',
    timelineTitle: '120-Year Mahadasha Timeline',
    timelineHint: 'Tap any period to expand',
    treeTitle: 'Mahadasha → Antardasha → Pratyantardasha → Sookshma',
    mdLabel: 'Mahadasha (MD)',
    adLabel: 'Antardasha (AD)',
    padLabel: 'Pratyantardasha (PAD)',
    skLabel: 'Sookshma',
    elapsed: 'elapsed',
    left: 'left',
    vargoTitle: 'Vargottama Grahas (D1 = D9)',
    vargoSub: 'Planets placed in the same Rashi in both Lagna (D1) and Navamsa (D9) gain exceptional strength.',
    vargoNone: 'No planets occupy the same Rashi in both D1 and D9.',
    matrixTitle: 'Shodashvarga Summary Matrix (D1 · D9 · D10)',
    matrixHint: 'Ex = Uchcha · Ow = Swakshetra · Db = Neecha',
    themeCol: 'D1 Bhava Significance',
    retro: 'Vakri (R)',
    alwaysRetro: 'Retro (Node)',
    combust: 'Combust (Ast)',
    direct: 'Direct',
    yes: 'Yes',
    yrs: 'yrs',
    days: 'days',
    voiceHeading: 'Talk to Astrologer',
    voiceReady: 'Ready · Hindi & English · Low-CPU Local Voice',
    voiceSpeaking: 'Speaking…',
    voiceListening: 'Listening…',
    voiceCall: 'Start Voice Call',
    voiceInCall: 'Open Active Call',
    voiceAsk: 'Mic',
    voiceStop: 'Stop',
    voiceAuto: 'Auto',
    voiceSettings: 'Settings',
    voiceSend: 'Send',
    voiceClear: 'Clear',
    modeChatTitle: 'Chat with Astrologer',
    modeChatDesc: 'Real-time Kundali answers & audio replay',
    modeCallTitle: 'Call Astrologer',
    modeCallDesc: 'Live voice conversation on your chart',
    callStudioTitle: 'Live Voice Consultation',
    callStudioSub: 'Speak naturally with Pt. Devendra Sharma in Hindi or English. Your chart highlights live as he talks.',
    callVoiceSelectLabel: 'Voice (Hindi & English)',
    csFeature1: 'Hands-free Listening',
    csFeature2: 'Live Chart Sync',
    chatEmptyTitle: 'Ask Pt. Devendra Sharma anything about your Kundali.',
    chatEmptySub: 'Instant replies in Hindi & English · Works offline with the one-time local voice pack.',
    voiceYou: 'You',
    voiceAgent: 'Pt. Devendra Sharma',
    headerTalkLabel: 'Talk to Astrologer',
    thsTitle: 'TALK TO ASTROLOGER',
    thsSubtitle: 'Consult Live 24/7 in English & Hindi · Free Voice Call & Instant Kundali Readings',
    thsName: 'Pt. Devendra Sharma',
    thsMetaSpec: 'Vedic, Kundali & Dasha',
    thsMetaExp: 'Traditional Lahiri Jyotish',
    thsMetaPriceHtml: '<strong>Free</strong> · 100% Private',
    thsMetaLang: 'English, Hindi',
    thsRatingCount: '(24/7 Live · Vedic Guidance)',
    heroCallLabel: 'Call Astrologer',
    heroChatLabel: 'Chat with Astrologer',
    thsFooterPill: 'Talk to Astrologer · Chat with Astrologer Live Now',
    backToKundaliLabel: 'Back to Kundali',
    editBirthFromTalkBtn: 'Change',
    talkChartTitle: 'Live D1 Kundali',
    openFullChartsBtn: 'Full Charts →',
    talkChartHint: 'Houses glow live as Panditji explains your chart.',
    quickQ: [
      'Tell me about my personality in simple words',
      'How is my career & job growth?',
      'Marriage & life partner reading (D9)',
      'Do I have Mangal Dosha? Simple remedies',
      'How is my current time & next 2 years?',
      'Money, luck & strongest planets in my chart',
    ],
  },
  hi: {
    brandSub: 'वैदिक ज्योतिष · उत्तर भारतीय · लाहिड़ी',
    heroTitle: 'जन्म कुण्डली',
    heroTitleSub: '· Janma Kundali',
    heroDesc: 'उत्तर भारतीय वैदिक कुण्डली · लाहिड़ी अयनांश · लग्न, नवमांश, दशमांश व विंशोत्तरी दशा',
    labelName: 'नाम',
    placeholderName: 'पूरा नाम लिखें',
    labelDate: 'जन्म तिथि',
    labelTime: 'जन्म समय',
    labelPlace: 'जन्म स्थान',
    placeholderPlace: 'शहर या कस्बे का नाम लिखें…',
    generate: 'कुण्डली बनाएं',
    generating: 'गणना जारी…',
    tzAuto: 'समय-क्षेत्र स्वतः चयनित',
    saved: 'सहेजी',
    save: '+ सहेजें',
    export: 'निर्यात ▾',
    exportJson: 'JSON डाउनलोड करें',
    exportCsv: 'CSV डाउनलोड करें',
    print: 'प्रिंट / PDF सहेजें',
    savedTitle: 'सहेजी गई कुण्डलियाँ',
    savedNote: 'ये कुण्डलियाँ केवल आपके डिवाइस पर सुरक्षित हैं।',
    footerTag: 'वैदिक ज्योतिष · उत्तर भारतीय · लाहिड़ी अयनांश',
    tabCharts: 'कुण्डली चक्र',
    tabPositions: 'ग्रह व नक्षत्र',
    tabDasha: 'विंशोत्तरी दशा',
    tabDivisional: 'वर्ग तालिका',
    showDeg: 'अंश दिखाएँ',
    hideDeg: 'अंश छिपाएँ',
    tileLagna: 'लग्न राशि',
    tileMoon: 'जन्म राशि (चन्द्र)',
    tileSun: 'सूर्य राशि',
    tileDasha: 'वर्तमान महादशा',
    northBadge: 'उत्तर भारतीय',
    lahiriBadge: 'लाहिड़ी',
    d1Title: 'D1 · लग्न कुण्डली',
    d9Title: 'D9 · नवमांश कुण्डली',
    d10Title: 'D10 · दशमांश कुण्डली',
    legendLagna: 'लग्न',
    legendRetro: 'वक्री',
    legendCombust: 'अस्त',
    legendExalt: 'उच्च',
    legendDebil: 'नीच',
    legendHint: 'उत्तर भारतीय शैली में भाव 1–12 स्थिर रहते हैं; अंक राशि दर्शाते हैं (1 = मेष … 12 = मीन)।',
    inspectLead: 'D1, D9 व D10 में किसी ग्रह को देखने के लिए चुनें',
    inspectSub: 'कुण्डली में ग्रह पर टैप करें या नीचे चुनें',
    clear: 'हटाएँ',
    d1Table: 'D1 भाव विवरण',
    d9Table: 'D9 नवमांश विवरण',
    d10Table: 'D10 दशमांश विवरण',
    colBhava: 'भाव',
    colRashi: 'राशि',
    colGrahas: 'ग्रह',
    colNakshatra: 'नक्षत्र',
    posTitle: 'ग्रह स्पष्ट व नक्षत्र स्थिति',
    posSub: 'निरयण देशान्तर · लाहिड़ी अयनांश',
    posHint: 'चक्र में देखने हेतु किसी भी पंक्ति पर टैप करें',
    colGraha: 'ग्रह',
    colDeg: 'अंश',
    colLord: 'स्वामी',
    colPada: 'चरण',
    colStatus: 'अवस्था',
    dashaTitle: 'विंशोत्तरी दशा',
    janmaNak: 'जन्म नक्षत्र',
    birthLord: 'दशा स्वामी',
    birthBal: 'जन्म दशा शेष',
    checkDate: 'तिथि जाँचें:',
    today: 'आज',
    timelineTitle: '120-वर्षीय महादशा कालरेखा',
    timelineHint: 'विस्तार हेतु किसी अवधि पर टैप करें',
    treeTitle: 'महादशा → अन्तर्दशा → प्रत्यन्तर्दशा → सूक्ष्मदशा',
    mdLabel: 'महादशा (MD)',
    adLabel: 'अन्तर्दशा (AD)',
    padLabel: 'प्रत्यन्तर्दशा (PAD)',
    skLabel: 'सूक्ष्मदशा',
    elapsed: 'पूर्ण',
    left: 'शेष',
    vargoTitle: 'वर्गोत्तम ग्रह (D1 = D9)',
    vargoSub: 'जो ग्रह लग्न (D1) और नवमांश (D9) दोनों में एक ही राशि में हों वे अत्यंत बली होते हैं।',
    vargoNone: 'कोई भी ग्रह D1 और D9 दोनों में समान राशि में नहीं है।',
    matrixTitle: 'षोडशवर्ग तुलना तालिका (D1 · D9 · D10)',
    matrixHint: 'उच्च · स्वराशि · नीच स्थिति सहित',
    themeCol: 'D1 भाव कारकत्व',
    retro: 'वक्री (R)',
    alwaysRetro: 'सदा वक्री',
    combust: 'अस्त (C)',
    direct: 'मार्गी',
    yes: 'हाँ',
    yrs: 'वर्ष',
    days: 'दिन',
    voiceHeading: 'पंडितजी से बात करें',
    voiceReady: 'तैयार · हिंदी व अंग्रेज़ी · लोकल लो-CPU आवाज़',
    voiceSpeaking: 'बोल रहा है…',
    voiceListening: 'सुन रहा है…',
    voiceCall: 'वॉइस कॉल शुरू करें',
    voiceInCall: 'चालू कॉल खोलें',
    voiceAsk: 'माइक',
    voiceStop: 'रोकें',
    voiceAuto: 'ऑटो',
    voiceSettings: 'सेटिंग्स',
    voiceSend: 'भेजें',
    voiceClear: 'साफ़ करें',
    modeChatTitle: 'चैट पर बात करें',
    modeChatDesc: 'कुण्डली के सवाल व जवाब तुरंत और ऑडियो सहित',
    modeCallTitle: 'कॉल पर बात करें',
    modeCallDesc: 'अपनी कुण्डली पर लाइव वॉइस बातचीत',
    callStudioTitle: 'लाइव वॉइस परामर्श',
    callStudioSub: 'पं. देवेंद्र शर्मा से हिंदी या अंग्रेज़ी में सहज बात करें। बोलते समय आपकी कुण्डली का भाव लाइव हाइलाइट होगा।',
    callVoiceSelectLabel: 'आवाज़ (हिंदी व अंग्रेज़ी)',
    csFeature1: 'हैंड्स-फ्री सुनना',
    csFeature2: 'लाइव चार्ट हाइलाइट',
    chatEmptyTitle: 'अपनी कुण्डली के बारे में पं. देवेंद्र शर्मा से कुछ भी पूछें।',
    chatEmptySub: 'हिंदी व अंग्रेज़ी में तुरंत जवाब · एक बार डाउनलोड के बाद ऑफलाइन आवाज़।',
    voiceYou: 'आप',
    voiceAgent: 'पं. देवेंद्र शर्मा',
    headerTalkLabel: 'पंडितजी से बात करें',
    thsTitle: 'पंडितजी से बात करें',
    thsSubtitle: '24/7 लाइव परामर्श हिंदी व अंग्रेज़ी में · नि:शुल्क कॉल व तुरंत कुण्डली मार्गदर्शन',
    thsName: 'पं. देवेंद्र शर्मा',
    thsMetaSpec: 'वैदिक, कुण्डली व दशा',
    thsMetaExp: 'पारंपरिक लाहिड़ी ज्योतिष',
    thsMetaPriceHtml: '<strong>नि:शुल्क</strong> · 100% सुरक्षित',
    thsMetaLang: 'अंग्रेज़ी, हिंदी',
    thsRatingCount: '(24/7 लाइव · वैदिक मार्गदर्शन)',
    heroCallLabel: 'कॉल पर बात करें',
    heroChatLabel: 'चैट पर बात करें',
    thsFooterPill: 'पं. देवेंद्र शर्मा · अभी लाइव चैट व कॉल उपलब्ध',
    backToKundaliLabel: 'कुण्डली पर वापस',
    editBirthFromTalkBtn: 'बदलें',
    talkChartTitle: 'लाइव D1 कुण्डली',
    openFullChartsBtn: 'सभी चक्र →',
    talkChartHint: 'व्याख्या के समय संबंधित भाव लाइव चमकेंगे।',
    quickQ: [
      'मेरा स्वभाव और लाइफ कैसी है? आसान शब्दों में बताएं',
      'करियर और नौकरी कैसी रहेगी?',
      'शादी और जीवनसाथी के बारे में बताएं',
      'क्या मंगल दोष है? आसान उपाय बताएं',
      'अभी का समय और आने वाले 2 साल कैसे रहेंगे?',
      'पैसा, किस्मत और सबसे मजबूत ग्रह कौन से हैं?',
    ],
  },
};

const STORAGE_KEY_VOICE_LANG = 'astrocgen_voice_lang_v1';
const STORAGE_KEY_AUTO_SPEAK = 'astrocgen_auto_speak_v1';

const state = {
  activePage: 'kundali',
  lang: 'en',
  voiceLang: 'en',
  astroMode: 'chat',
  autoSpeak: false,
  callMinimized: false,
  chatMessages: [],
  playingMsgId: null,
  profile: { ...DEFAULT_PROFILE },
  selectedCity: {
    name: DEFAULT_PROFILE.city,
    region: DEFAULT_PROFILE.region,
    lat: DEFAULT_PROFILE.lat,
    lon: DEFAULT_PROFILE.lon,
    tz: DEFAULT_PROFILE.tzName,
  },
  chart: null,
  activeTab: 'charts',
  showDegrees: false,
  selectedPlanet: null,
  voiceHighlight: { house: null, planet: null, chartKey: 'd1' },
  dashaTargetDate: toInputDate(new Date()),
  expandedMd: new Set(),
  expandedAd: new Set(),
  expandedPad: new Set(),
  cityHighlightIndex: -1,
};

function t(key) {
  return I18N[state.lang]?.[key] || I18N.en[key] || key;
}

function pName(name) {
  return state.lang === 'hi' ? (PLANET_META[name]?.hi || name) : name;
}

function pSub(name) {
  return state.lang === 'hi' ? (PLANET_META[name]?.sa || '') : (PLANET_META[name]?.hi || '');
}

function sLabel(signId) {
  const s = SIGN_NAMES[signId];
  return state.lang === 'hi' ? `${s.hi} (${s.sa})` : `${s.sa} (${s.hi})`;
}

function sShort(signId) {
  const s = SIGN_NAMES[signId];
  return state.lang === 'hi' ? s.hi : s.sa;
}

function nakName(enName) {
  return state.lang === 'hi' ? (NAKSHATRAS_HI[enName] || enName) : enName;
}

function houseName(h) {
  return state.lang === 'hi' ? HOUSE_NAMES_HI[h] : HOUSE_NAMES[h];
}

function toInputDate(dateObj) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-visible');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('is-visible'), 2500);
}

// ==================== Language ====================
function applyVoiceLanguage(vLang, { resetCard = true } = {}) {
  const mode = vLang === 'hi' ? 'hi' : 'en';
  state.voiceLang = mode;
  localStorage.setItem(STORAGE_KEY_VOICE_LANG, mode);

  document.getElementById('voiceLangEn')?.classList.toggle('is-active', mode === 'en');
  document.getElementById('voiceLangHi')?.classList.toggle('is-active', mode === 'hi');
  document.getElementById('callLangEn')?.classList.toggle('is-active', mode === 'en');
  document.getElementById('callLangHi')?.classList.toggle('is-active', mode === 'hi');

  if (typeof voiceAgent !== 'undefined') {
    if (resetCard && !voiceAgent.isCallActive()) {
      voiceAgent.stop();
      voiceAgent.resetHistory();
    }
    voiceAgent.setLanguage(mode);
  }

  const vti = document.getElementById('voiceTextInput');
  if (vti) {
    vti.placeholder = mode === 'hi'
      ? 'कोई भी सवाल लिखें (जैसे शादी, करियर, मंगल दोष)…'
      : 'Type any Kundali question (e.g. career, marriage, Mangal dosha)…';
  }
  const cti = document.getElementById('callTypeInput');
  if (cti) {
    cti.placeholder = mode === 'hi'
      ? 'बोल नहीं सकते? कॉल के दौरान यहाँ लिखें…'
      : "Can't talk? Type here during the call…";
  }
  const vsb = document.getElementById('voiceSendBtn');
  if (vsb) vsb.textContent = mode === 'hi' ? 'भेजें' : 'Send';
  const clr = document.getElementById('chatClearBtn');
  if (clr) clr.textContent = mode === 'hi' ? 'साफ़' : 'Clear';

  const vst = document.getElementById('voiceStatus');
  if (vst && (typeof voiceAgent === 'undefined' || (!voiceAgent.speaking && !voiceAgent.listening && !voiceAgent.isCallActive()))) {
    vst.textContent = getVoiceReadyLabel();
  }
  populateVoiceSelects();
  refreshVoicePackUi();
  renderVoiceQuickChips();
}

function applyLanguage(lang, syncVoice = true) {
  state.lang = lang === 'hi' ? 'hi' : 'en';
  document.documentElement.lang = state.lang;
  document.documentElement.setAttribute('data-lang', state.lang);
  localStorage.setItem(STORAGE_KEY_LANG, state.lang);

  document.getElementById('langEnBtn')?.classList.toggle('is-active', state.lang === 'en');
  document.getElementById('langHiBtn')?.classList.toggle('is-active', state.lang === 'hi');

  // Update static chrome text
  document.getElementById('brandSub').textContent = t('brandSub');
  document.getElementById('heroTitle').innerHTML = `${escapeHtml(t('heroTitle'))} <span class="title-hi">${escapeHtml(t('heroTitleSub'))}</span>`;
  document.getElementById('heroDesc').textContent = t('heroDesc');
  document.getElementById('labelName').textContent = t('labelName');
  document.getElementById('inputName').placeholder = t('placeholderName');
  document.getElementById('labelDate').textContent = t('labelDate');
  document.getElementById('labelTime').textContent = t('labelTime');
  document.getElementById('labelPlace').textContent = t('labelPlace');
  document.getElementById('inputCity').placeholder = t('placeholderPlace');
  document.getElementById('calculateBtn').textContent = t('generate');
  document.getElementById('savedBtn').textContent = t('saved');
  document.getElementById('saveCurrentBtn').textContent = t('save');
  document.getElementById('exportBtn').textContent = t('export');
  document.getElementById('exportJsonBtn').textContent = t('exportJson');
  document.getElementById('exportCsvBtn').textContent = t('exportCsv');
  document.getElementById('printBtn').textContent = t('print');
  document.getElementById('savedModalTitle').textContent = t('savedTitle');
  document.getElementById('savedModalNote').textContent = t('savedNote');
  document.getElementById('footerTag').textContent = t('footerTag');
  document.getElementById('tab-charts').textContent = t('tabCharts');
  document.getElementById('tab-positions').textContent = t('tabPositions');
  document.getElementById('tab-dasha').textContent = t('tabDasha');
  document.getElementById('tab-divisional').textContent = t('tabDivisional');
  document.getElementById('toggleDegrees').textContent = state.showDegrees ? t('hideDeg') : t('showDeg');

  const vh = document.getElementById('voiceHeading');
  if (vh) vh.textContent = t('voiceHeading');
  const vc = document.getElementById('voiceCallLabel');
  if (vc) vc.textContent = (typeof voiceAgent !== 'undefined' && voiceAgent.isCallActive()) ? t('voiceInCall') : t('voiceCall');
  const va = document.getElementById('voiceAskLabel');
  if (va) va.textContent = t('voiceAsk');
  const vs = document.getElementById('voiceStopLabel');
  if (vs) vs.textContent = t('voiceStop');
  const vauto = document.getElementById('chatAutoSpeakLabel');
  if (vauto) vauto.textContent = t('voiceAuto');
  const vset = document.getElementById('aiBtnLabel');
  if (vset) vset.textContent = t('voiceSettings');

  const mapText = {
    modeChatTitle: 'modeChatTitle',
    modeChatDesc: 'modeChatDesc',
    modeCallTitle: 'modeCallTitle',
    modeCallDesc: 'modeCallDesc',
    callStudioTitle: 'callStudioTitle',
    callStudioSub: 'callStudioSub',
    callVoiceSelectLabel: 'callVoiceSelectLabel',
    csFeature1: 'csFeature1',
    csFeature2: 'csFeature2',
    chatEmptyTitle: 'chatEmptyTitle',
    chatEmptySub: 'chatEmptySub',
    headerTalkLabel: 'headerTalkLabel',
    thsTitle: 'thsTitle',
    thsSubtitle: 'thsSubtitle',
    thsName: 'thsName',
    thsMetaSpec: 'thsMetaSpec',
    thsMetaExp: 'thsMetaExp',
    thsMetaLang: 'thsMetaLang',
    thsRatingCount: 'thsRatingCount',
    heroCallLabel: 'heroCallLabel',
    heroChatLabel: 'heroChatLabel',
    thsFooterPill: 'thsFooterPill',
    backToKundaliLabel: 'backToKundaliLabel',
    editBirthFromTalkBtn: 'editBirthFromTalkBtn',
    talkChartTitle: 'talkChartTitle',
    openFullChartsBtn: 'openFullChartsBtn',
    talkChartHint: 'talkChartHint',
    astroLiveTag: 'voiceAgent',
    callTitle: 'voiceAgent',
    callMiniName: 'voiceAgent',
  };
  for (const [id, key] of Object.entries(mapText)) {
    const el = document.getElementById(id);
    if (el) el.textContent = t(key);
  }
  const priceEl = document.getElementById('thsMetaPrice');
  if (priceEl) priceEl.innerHTML = t('thsMetaPriceHtml');

  if (syncVoice) applyVoiceLanguage(state.lang);
  else applyVoiceLanguage(state.voiceLang, { resetCard: false });

  updatePlaceHint();
  if (state.chatMessages.length) {
    renderChatThread({ scrollToBottom: false });
  }
  if (state.chart) {
    updateSummaryBanner(state.chart);
    updateSummaryStrip(state.chart);
    updateCallStudioBadge(state.chart);
    updateTalkPageChartInfo(state.chart);
    renderLiveTalkChart(state.chart);
    renderActiveTab();
  }
}

// ==================== Dedicated Page Navigation & Live Talk Chart ====================
function updateTalkPageChartInfo(chart) {
  const el = document.getElementById('talkPageChartInfo');
  if (!el || !chart) return;
  const name = chart.profile?.name || 'Kundali';
  const lag = sShort(chart.lagna.sign);
  const moon = sShort(chart.planets.Moon.sign);
  el.textContent = state.lang === 'hi'
    ? `${name} · ${lag} लग्न · ${moon} राशि`
    : `${name} · ${lag} Lagna · ${moon} Moon`;
}

function updateTalkChartHintText() {
  const el = document.getElementById('talkChartHint');
  if (!el) return;
  const sel = state.selectedPlanet;
  if (!sel || !state.chart) {
    el.textContent = t('talkChartHint');
    return;
  }
  const info = sel === 'Lagna' ? state.chart.lagna : state.chart.planets[sel];
  if (!info) {
    el.textContent = t('talkChartHint');
    return;
  }
  el.textContent = state.lang === 'hi'
    ? `${pName(sel)}: भाव ${info.house} · ${sShort(info.sign)} ${info.formattedDeg}`
    : `${pName(sel)}: H${info.house} · ${sShort(info.sign)} ${info.formattedDeg}`;
}

function renderLiveTalkChart(chart) {
  const wrap = document.getElementById('astroLiveChartWrap');
  if (!wrap || !chart) return;
  const vh = state.voiceHighlight;
  const selected = state.selectedPlanet || vh.planet || null;
  wrap.innerHTML = renderNorthIndianChart(chart.charts.d1, chart, 'd1', {
    title: 'D1',
    subtitle: t('d1Title'),
    selectedPlanet: selected,
    highlightedHouse: vh.chartKey === 'd1' ? vh.house : null,
    showDegrees: false,
    lang: state.lang,
  });
  wrap.querySelectorAll('.k-planet-node').forEach((node) => {
    const handler = () => {
      const name = node.getAttribute('data-planet');
      state.voiceHighlight = { house: null, planet: null, chartKey: 'd1' };
      state.selectedPlanet = state.selectedPlanet === name ? null : name;
      renderLiveTalkChart(state.chart);
      updateTalkChartHintText();
      renderActiveTab();
    };
    node.addEventListener('click', handler);
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handler();
      }
    });
  });
  updateTalkChartHintText();
}

function openAstrologerPage(mode = 'chat', { updateHash = true } = {}) {
  state.activePage = 'talk';
  const kPage = document.getElementById('kundaliPage');
  const aPage = document.getElementById('astrologerPage');
  if (kPage) kPage.hidden = true;
  if (aPage) aPage.hidden = false;

  switchAstroMode(mode);
  if (state.chart) {
    updateCallStudioBadge(state.chart);
    updateTalkPageChartInfo(state.chart);
    renderLiveTalkChart(state.chart);
  }
  refreshVoicePackUi();

  if (updateHash && window.location.hash !== '#talk') {
    window.history.pushState(null, '', '#talk');
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openKundaliPage({ focusForm = false, scrollToCharts = false, updateHash = true } = {}) {
  state.activePage = 'kundali';
  const kPage = document.getElementById('kundaliPage');
  const aPage = document.getElementById('astrologerPage');
  if (kPage) kPage.hidden = false;
  if (aPage) aPage.hidden = true;

  if (state.chart) {
    renderActiveTab();
  }
  if (updateHash && window.location.hash === '#talk') {
    window.history.pushState(null, '', '#kundali');
  }
  if (focusForm) {
    document.querySelector('.birth-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => document.getElementById('inputName')?.focus(), 220);
  } else if (scrollToCharts) {
    ensureChartsTabVisible();
    document.getElementById('workspaceContent')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

// ==================== Talk to Astrologer (Chat, Call & Voice Pack) ====================
function switchAstroMode(mode) {
  const next = mode === 'call' ? 'call' : 'chat';
  state.astroMode = next;
  const chatBtn = document.getElementById('modeChatBtn');
  const callBtn = document.getElementById('modeCallBtn');
  const chatPane = document.getElementById('astroChatPane');
  const callPane = document.getElementById('astroCallPane');

  chatBtn?.classList.toggle('is-active', next === 'chat');
  chatBtn?.setAttribute('aria-selected', String(next === 'chat'));
  callBtn?.classList.toggle('is-active', next === 'call');
  callBtn?.setAttribute('aria-selected', String(next === 'call'));

  if (chatPane) chatPane.hidden = next !== 'chat';
  if (callPane) callPane.hidden = next !== 'call';
}

function populateVoiceSelects() {
  const cfg = getAIConfig();
  const useHi = state.lang === 'hi';
  const html = TTS_VOICES.map((v) =>
    `<option value="${v.id}">${escapeHtml(useHi && v.labelHi ? v.labelHi : v.label)}</option>`
  ).join('');
  for (const id of ['aiVoiceSelect', 'callVoiceSelect']) {
    const sel = document.getElementById(id);
    if (!sel) continue;
    sel.innerHTML = html;
    sel.value = TTS_VOICES.some((v) => v.id === cfg.ttsVoice) ? cfg.ttsVoice : DEFAULT_TTS_VOICE;
  }
}

function updateCallStudioBadge(chart) {
  const el = document.getElementById('csChartBadge');
  if (!el || !chart) return;
  const lag = sShort(chart.lagna.sign);
  const moon = sShort(chart.planets.Moon.sign);
  el.textContent = state.lang === 'hi'
    ? `${lag} लग्न · ${moon} राशि`
    : `${lag} Lagna · ${moon} Moon`;
}

let _voicePackBusy = false;
async function refreshVoicePackUi() {
  if (_voicePackBusy) return;
  const bar = document.getElementById('voicePackBar');
  const title = document.getElementById('vpTitle');
  const sub = document.getElementById('vpSub');
  const dlBtn = document.getElementById('vpDownloadBtn');
  const testBtn = document.getElementById('vpTestBtn');
  const track = document.getElementById('vpProgressTrack');
  if (!bar || !title || !sub) return;

  const cached = await isVoicePackCached();
  bar.classList.toggle('is-ready', cached);
  if (track) track.hidden = true;
  if (dlBtn) {
    dlBtn.disabled = false;
    dlBtn.textContent = state.lang === 'hi' ? 'एक बार डाउनलोड करें' : 'Download Once';
  }
  if (testBtn) {
    testBtn.hidden = !cached;
    testBtn.textContent = state.lang === 'hi' ? 'आवाज़ सुनें' : 'Test Voice';
  }

  if (cached) {
    title.textContent = state.lang === 'hi'
      ? 'लोकल आवाज़ तैयार (ऑफलाइन उपलब्ध)'
      : 'Offline Voice Ready · Hindi & English';
    sub.textContent = state.lang === 'hi'
      ? '8.5 MB हल्का न्यूरल मॉडल · लो-CPU डिवाइस पर तेज़ · 24 kHz'
      : 'Ultra-light 8.5 MB model cached on device · Fast on low-CPU · 24 kHz';
  } else {
    title.textContent = state.lang === 'hi'
      ? 'लोकल वॉइस पैक · हिंदी व अंग्रेज़ी'
      : 'Local Voice Pack · Hindi & English';
    sub.textContent = state.lang === 'hi'
      ? 'सिर्फ एक बार ~8.5 MB आवाज़ + ~18 MB भाषा डेटा · बिना API key ऑफलाइन'
      : 'One-time ~8.5 MB voice + ~18 MB language data · Offline & low-CPU';
  }
}

async function handleDownloadVoicePack() {
  if (_voicePackBusy) return;
  _voicePackBusy = true;
  const dlBtn = document.getElementById('vpDownloadBtn');
  const title = document.getElementById('vpTitle');
  const sub = document.getElementById('vpSub');
  const track = document.getElementById('vpProgressTrack');
  const fill = document.getElementById('vpProgressFill');

  if (dlBtn) {
    dlBtn.disabled = true;
    dlBtn.textContent = state.lang === 'hi' ? 'डाउनलोड…' : 'Downloading…';
  }
  if (track) track.hidden = false;
  if (fill) fill.style.width = '4%';

  try {
    await downloadVoicePack((info) => {
      const pct = info?.percent || 0;
      if (fill) fill.style.width = `${Math.max(4, pct)}%`;
      if (title) {
        title.textContent = state.lang === 'hi'
          ? `लोकल आवाज़ डाउनलोड हो रही है… ${pct}%`
          : `Downloading local voice pack… ${pct}%`;
      }
      if (sub && info?.label) sub.textContent = info.label;
    });
    _voicePackBusy = false;
    await refreshVoicePackUi();
    voiceAgent.warmUpThinkingCue();
    showToast(state.lang === 'hi' ? 'लोकल आवाज़ तैयार! अब ऑफलाइन भी चलेगी।' : 'Local voice ready for offline use!');
  } catch (err) {
    _voicePackBusy = false;
    if (track) track.hidden = true;
    if (dlBtn) {
      dlBtn.disabled = false;
      dlBtn.textContent = state.lang === 'hi' ? 'फिर कोशिश करें' : 'Retry Download';
    }
    if (sub) sub.textContent = `Download error: ${err?.message || 'Check internet'}`;
    showToast(`Voice download failed: ${err?.message || 'Error'}`);
  }
}

function renderVoiceQuickChips() {
  const row = document.getElementById('voiceQuickRow');
  if (!row) return;
  const questions = state.voiceLang === 'hi' ? I18N.hi.quickQ : I18N.en.quickQ;
  row.innerHTML = questions.map((q) =>
    `<button type="button" class="voice-chip" data-quick-q="${escapeHtml(q)}">${escapeHtml(q)}</button>`
  ).join('');
  row.querySelectorAll('[data-quick-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.chart) return;
      ensureChartsTabVisible();
      voiceAgent.askText(btn.getAttribute('data-quick-q'), state.chart, {
        isCall: voiceAgent.isCallActive(),
        speak: voiceAgent.isCallActive() || state.autoSpeak,
      });
    });
  });
}

function ensureChartsTabVisible() {
  if (state.activeTab === 'charts') return;
  state.activeTab = 'charts';
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const active = b.getAttribute('data-tab') === 'charts';
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-selected', String(active));
  });
  renderActiveTab();
}

function applyVoiceHighlight({ house = null, planet = null, chartKey = 'd1' } = {}) {
  state.voiceHighlight = { house, planet, chartKey };
  const targetChartKey = chartKey || 'd1';

  // Update SVG polygons & planet pills in-place so speech synthesis is never interrupted
  document.querySelectorAll('.kundali-svg').forEach((svg) => {
    const key = svg.getAttribute('data-chart-key');
    const highlightThisHouse = Boolean(house && key === targetChartKey);
    const activePlanet = planet || state.selectedPlanet || null;

    svg.querySelectorAll('[data-house-poly]').forEach((poly) => {
      const h = Number(poly.getAttribute('data-house-poly'));
      poly.classList.toggle('is-voice-active', Boolean(highlightThisHouse && h === house));
    });
    svg.querySelectorAll('.k-house-group').forEach((grp) => {
      const h = Number(grp.getAttribute('data-house'));
      const hasSelectedInHouse = Boolean(
        activePlanet && grp.querySelector(`.k-planet-node[data-planet="${activePlanet}"]`)
      );
      grp.classList.toggle('is-voice-active', Boolean(highlightThisHouse && h === house));
      grp.classList.toggle('is-active-house', hasSelectedInHouse);
    });
    svg.querySelectorAll('.k-planet-node').forEach((node) => {
      const name = node.getAttribute('data-planet');
      const active = Boolean(activePlanet && name === activePlanet);
      node.classList.toggle('is-selected', active);
      node.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  });

  // Also subtly highlight matching row on table tabs if user switches tabs while listening
  document.querySelectorAll('tr[data-planet]').forEach((row) => {
    const name = row.getAttribute('data-planet');
    row.classList.toggle('is-voice-row', Boolean(planet && name === planet));
  });
}

function getVoiceReadyLabel() {
  const cfg = getAIConfig();
  if (cfg.apiKey) {
    return state.lang === 'hi'
      ? 'AI चैट व लोकल आवाज़ तैयार'
      : 'AI Chat & Local Low-CPU Voice Ready';
  }
  return t('voiceReady');
}

function updateAiBadge() {
  const cfg = getAIConfig();
  const hasKey = Boolean(cfg.apiKey);
  document.getElementById('aiActiveDot')?.classList.toggle('is-on', hasKey);
  const btn = document.getElementById('aiSettingsBtn');
  btn?.classList.toggle('is-configured', hasKey);
  const statusEl = document.getElementById('voiceStatus');
  if (statusEl && !voiceAgent.speaking && !voiceAgent.listening && !voiceAgent.isCallActive()) {
    statusEl.textContent = getVoiceReadyLabel();
  }
}

function updateAutoSpeakUi() {
  const btn = document.getElementById('chatAutoSpeakBtn');
  if (!btn) return;
  btn.classList.toggle('is-on', state.autoSpeak);
  btn.setAttribute('aria-pressed', String(state.autoSpeak));
}

function formatCallDuration(sec) {
  const m = Math.floor((sec || 0) / 60);
  const s = Math.floor((sec || 0) % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatMsgTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatChartHintLabel(hint) {
  if (!hint || (!hint.house && !hint.planet)) return '';
  const parts = [];
  if (hint.house) parts.push(state.lang === 'hi' ? `भाव ${hint.house}` : `H${hint.house}`);
  if (hint.planet) parts.push(pName(hint.planet));
  const chartTag = (hint.chartKey || 'd1').toUpperCase();
  return `${parts.join(' · ')} (${chartTag})`;
}

function formatConsultationHtml(rawText) {
  const clean = String(rawText || '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim();
  if (!clean) return '';
  const blocks = clean.split(/\n{2,}|\n(?=[A-Z\u0900-\u097F][^\n]{2,55}:)/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block) => {
    const headingMatch = block.match(/^([^\n:]{3,65}):\s*([\s\S]*)$/);
    if (headingMatch && !headingMatch[1].includes('.')) {
      const heading = escapeHtml(headingMatch[1].trim());
      const rest = escapeHtml(headingMatch[2].trim()).replace(/\n/g, '<br>');
      return `<div class="vt-section"><div class="vt-section-title">${heading}</div>${rest ? `<p class="vt-para">${rest}</p>` : ''}</div>`;
    }
    return `<p class="vt-para">${escapeHtml(block).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}

let _chatRaf = 0;
function buildChatMessageHtml(msg) {
  const isUser = msg.role === 'user';
  const name = isUser ? t('voiceYou') : t('voiceAgent');
  const avatar = isUser ? (state.lang === 'hi' ? 'आ' : 'Y') : 'ॐ';
  const timeStr = formatMsgTime(msg.ts);
  const callTag = msg.isCall ? (state.lang === 'hi' ? ' · कॉल' : ' · Call') : '';

  if (isUser) {
    return `
      <div class="chat-msg is-user" data-msg-id="${escapeHtml(msg.id)}">
        <span class="chat-avatar" aria-hidden="true">${avatar}</span>
        <div class="chat-bubble">
          <div class="chat-bubble-meta"><span>${escapeHtml(name)}${callTag}</span><span>${escapeHtml(timeStr)}</span></div>
          <div class="chat-bubble-body"><p class="vt-para">${escapeHtml(msg.text)}</p></div>
        </div>
      </div>`;
  }

  const bodyHtml = msg.text
    ? formatConsultationHtml(msg.text)
    : `<div class="chat-typing-dots" aria-label="Thinking"><span></span><span></span><span></span></div>`;

  const hintLabel = formatChartHintLabel({ house: msg.house, planet: msg.planet, chartKey: msg.chartKey });
  const isPlaying = state.playingMsgId === msg.id;
  const playLabel = isPlaying
    ? (state.lang === 'hi' ? '■ रोकें' : '■ Stop')
    : (state.lang === 'hi' ? '▶ सुनें' : '▶ Listen');

  return `
    <div class="chat-msg is-agent" data-msg-id="${escapeHtml(msg.id)}">
      <span class="chat-avatar" aria-hidden="true">${avatar}</span>
      <div class="chat-bubble">
        <div class="chat-bubble-meta">
          <span>${escapeHtml(name)}${callTag}</span>
          <span>${msg.streaming ? `<span class="chat-stream-badge">${state.lang === 'hi' ? 'लाइव…' : 'Live…'}</span>` : escapeHtml(timeStr)}</span>
        </div>
        <div class="chat-bubble-body">${bodyHtml}</div>
        ${msg.text && !msg.streaming ? `
          <div class="chat-msg-footer">
            <button type="button" class="chat-msg-btn ${isPlaying ? 'is-playing' : ''}" data-chat-play="${escapeHtml(msg.id)}">${playLabel}</button>
            <button type="button" class="chat-msg-btn" data-chat-copy="${escapeHtml(msg.id)}">${state.lang === 'hi' ? 'कॉपी' : 'Copy'}</button>
            ${hintLabel ? `<button type="button" class="chat-chart-tag" data-chat-focus="${escapeHtml(msg.id)}">✦ ${escapeHtml(hintLabel)}</button>` : ''}
          </div>` : ''}
      </div>
    </div>`;
}

function renderChatThread({ scrollToBottom = true } = {}) {
  const thread = document.getElementById('chatThread');
  const clearBtn = document.getElementById('chatClearBtn');
  if (!thread) return;

  if (!state.chatMessages.length) {
    thread.innerHTML = `
      <div class="chat-empty" id="chatEmpty">
        <span class="chat-empty-title" id="chatEmptyTitle">${escapeHtml(t('chatEmptyTitle'))}</span>
        <span class="chat-empty-sub" id="chatEmptySub">${escapeHtml(t('chatEmptySub'))}</span>
      </div>`;
    if (clearBtn) clearBtn.hidden = true;
    return;
  }

  if (clearBtn) clearBtn.hidden = false;
  thread.innerHTML = state.chatMessages.map(buildChatMessageHtml).join('');

  thread.querySelectorAll('[data-chat-play]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-chat-play');
      const m = state.chatMessages.find((x) => x.id === id);
      if (!m || !m.text) return;
      voiceAgent.speakMessageById(
        m.id,
        m.text,
        { house: m.house, planet: m.planet, chartKey: m.chartKey || 'd1' },
        state.chart
      );
    });
  });

  thread.querySelectorAll('[data-chat-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-chat-copy');
      const m = state.chatMessages.find((x) => x.id === id);
      if (!m?.text) return;
      try {
        await navigator.clipboard.writeText(m.text);
        showToast(state.lang === 'hi' ? 'जवाब कॉपी हो गया' : 'Reply copied');
      } catch {
        showToast(state.lang === 'hi' ? 'कॉपी नहीं हो सका' : 'Could not copy');
      }
    });
  });

  thread.querySelectorAll('[data-chat-focus]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-chat-focus');
      const m = state.chatMessages.find((x) => x.id === id);
      if (!m) return;
      state.selectedPlanet = null;
      openKundaliPage({ scrollToCharts: true });
      applyVoiceHighlight({ house: m.house, planet: m.planet, chartKey: m.chartKey || 'd1' });
    });
  });

  if (scrollToBottom) {
    thread.scrollTop = thread.scrollHeight;
  }
}

function scheduleChatRender(scrollToBottom = true) {
  if (_chatRaf) return;
  _chatRaf = requestAnimationFrame(() => {
    _chatRaf = 0;
    renderChatThread({ scrollToBottom });
  });
}

function handleChatEvent({ type, msg }) {
  if (type === 'clear') {
    state.chatMessages = [];
    state.playingMsgId = null;
    renderChatThread();
    return;
  }
  if (type === 'add' && msg) {
    state.chatMessages.push(msg);
    if (state.chatMessages.length > 60) state.chatMessages = state.chatMessages.slice(-60);
    renderChatThread({ scrollToBottom: true });
    return;
  }
  if (type === 'update' && msg) {
    const idx = state.chatMessages.findIndex((m) => m.id === msg.id);
    if (idx !== -1) state.chatMessages[idx] = msg;
    else state.chatMessages.push(msg);
    scheduleChatRender(true);
  }
}

function callStateLabel(cs, voiceName, msg) {
  const mode = state.voiceLang;
  if (cs === 'connecting') return mode === 'hi' ? 'कॉल जुड़ रही है…' : 'Connecting…';
  if (cs === 'listening') return mode === 'hi' ? 'सुन रहा हूँ… बोलिए' : 'Listening… speak now';
  if (cs === 'thinking') return mode === 'hi' ? 'कुण्डली देख रहा हूँ…' : 'Checking your Kundali…';
  if (cs === 'synthesizing') return msg || (mode === 'hi' ? 'लोकल आवाज़ तैयार हो रही है…' : 'Preparing local voice…');
  if (cs === 'speaking') {
    const base = mode === 'hi' ? 'पं. देवेंद्र शर्मा बोल रहे हैं…' : 'Panditji speaking…';
    return voiceName ? `${base} (${voiceName})` : base;
  }
  if (cs === 'muted') return mode === 'hi' ? 'माइक म्यूट है' : 'Mic muted';
  if (cs === 'ready') return msg || (mode === 'hi' ? 'Speak दबाकर बोलें या टाइप करें' : 'Tap Speak to talk or type below');
  if (cs === 'error') return msg || 'Voice error';
  return mode === 'hi' ? 'कॉल समाप्त' : 'Call ended';
}

function syncCallUi(info) {
  const overlay = document.getElementById('callOverlay');
  const miniPill = document.getElementById('callMiniPill');
  const callBtn = document.getElementById('voiceCallBtn');
  const callLabel = document.getElementById('voiceCallLabel');

  if (!info.active) {
    state.callMinimized = false;
    if (overlay) overlay.hidden = true;
    if (miniPill) miniPill.hidden = true;
    callBtn?.classList.remove('is-in-call');
    if (callLabel) callLabel.textContent = t('voiceCall');
    return;
  }

  callBtn?.classList.add('is-in-call');
  if (callLabel) callLabel.textContent = t('voiceInCall');

  if (overlay) overlay.hidden = state.callMinimized;
  if (miniPill) miniPill.hidden = !state.callMinimized;

  const timerStr = formatCallDuration(info.durationSec);
  const stateTxt = callStateLabel(info.state, info.voiceName, info.message);

  const timerEl = document.getElementById('callTimer');
  if (timerEl) timerEl.textContent = timerStr;

  const miniStatus = document.getElementById('callMiniStatus');
  if (miniStatus) miniStatus.textContent = `${timerStr} · ${stateTxt}`;

  const orbStage = document.getElementById('callOrbStage');
  if (orbStage) orbStage.setAttribute('data-state', info.state);

  const statePill = document.getElementById('callStatePill');
  if (statePill) statePill.textContent = stateTxt;

  const uCap = document.getElementById('callUserCaption');
  if (uCap) {
    uCap.textContent = info.userCaption ? `${t('voiceYou')}: ${info.userCaption}` : '';
    uCap.hidden = !info.userCaption;
  }

  const aCap = document.getElementById('callAgentCaption');
  if (aCap) {
    aCap.textContent = info.agentCaption || '';
    const capWrap = document.getElementById('callCaptions');
    if (capWrap) capWrap.scrollTop = capWrap.scrollHeight;
  }

  const chartChip = document.getElementById('callChartChip');
  const chartChipText = document.getElementById('callChartChipText');
  const hintLabel = formatChartHintLabel(info.chartHint);
  if (chartChip && chartChipText) {
    chartChip.hidden = !hintLabel;
    chartChipText.textContent = hintLabel
      ? (state.lang === 'hi' ? `चार्ट देखें: ${hintLabel}` : `View on chart: ${hintLabel}`)
      : '';
  }

  const muteMicBtn = document.getElementById('callMuteMicBtn');
  const muteMicLabel = document.getElementById('callMuteMicLabel');
  muteMicBtn?.classList.toggle('is-active', info.micMuted);
  muteMicBtn?.setAttribute('aria-pressed', String(info.micMuted));
  if (muteMicLabel) muteMicLabel.textContent = info.micMuted ? (state.lang === 'hi' ? 'अनम्यूट' : 'Unmute') : (state.lang === 'hi' ? 'म्यूट' : 'Mute');

  const miniMuteBtn = document.getElementById('callMiniMuteBtn');
  miniMuteBtn?.classList.toggle('is-muted', info.micMuted);

  const muteSpkBtn = document.getElementById('callMuteSpkBtn');
  const muteSpkLabel = document.getElementById('callMuteSpkLabel');
  muteSpkBtn?.classList.toggle('is-active', info.speakerMuted);
  muteSpkBtn?.setAttribute('aria-pressed', String(info.speakerMuted));
  if (muteSpkLabel) muteSpkLabel.textContent = info.speakerMuted ? (state.lang === 'hi' ? 'म्यूट' : 'Muted') : (state.lang === 'hi' ? 'स्पीकर' : 'Speaker');

  const speakLabel = document.getElementById('callSpeakLabel');
  if (speakLabel) {
    speakLabel.textContent = (info.state === 'speaking' || info.state === 'thinking' || info.state === 'synthesizing')
      ? (state.lang === 'hi' ? 'टोकें' : 'Interrupt')
      : (state.lang === 'hi' ? 'बोलें' : 'Speak');
  }
}

const voiceAgent = new VoiceKundaliAgent({
  onStateChange: ({ status, source, voiceName, message, msgId }) => {
    const bar = document.getElementById('astrologerSection');
    const statusEl = document.getElementById('voiceStatus');
    const stopBtn = document.getElementById('voiceStopBtn');
    const askBtn = document.getElementById('voiceAskBtn');

    bar?.classList.toggle('is-speaking', status === 'speaking');
    bar?.classList.toggle('is-listening', status === 'listening');
    bar?.classList.toggle('is-thinking', status === 'thinking' || status === 'synthesizing');
    askBtn?.classList.toggle('is-listening', status === 'listening');

    const prevPlaying = state.playingMsgId;
    state.playingMsgId = status === 'speaking' ? (msgId || null) : null;
    if (prevPlaying !== state.playingMsgId && state.chatMessages.length) {
      scheduleChatRender(false);
    }

    if (stopBtn) stopBtn.disabled = status === 'idle' && !voiceAgent.isCallActive();
    if (!statusEl) return;

    if (status === 'thinking') {
      statusEl.textContent = state.lang === 'hi'
        ? 'कुण्डली देखी जा रही है… कृपया प्रतीक्षा करें'
        : 'Examining your Kundali… please wait';
    } else if (status === 'synthesizing') {
      statusEl.textContent = message || (state.lang === 'hi'
        ? 'लोकल आवाज़ तैयार हो रही है…'
        : 'Preparing local voice…');
    } else if (status === 'speaking') {
      const base = t('voiceSpeaking');
      statusEl.textContent = source === 'local-tts' && voiceName ? `${base} (${voiceName})` : base;
    } else if (status === 'listening') statusEl.textContent = t('voiceListening');
    else if (status === 'unsupported' || status === 'error') statusEl.textContent = message || getVoiceReadyLabel();
    else {
      statusEl.textContent = getVoiceReadyLabel();
      refreshVoicePackUi();
    }
  },
  onChatEvent: handleChatEvent,
  onCallChange: syncCallUi,
  onHighlight: (payload) => applyVoiceHighlight(payload),
});

// ==================== Saved Kundalis ====================
function loadSavedProfiles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROFILES);
    if (!raw) return [{ ...DEFAULT_PROFILE }];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : [{ ...DEFAULT_PROFILE }];
  } catch {
    return [{ ...DEFAULT_PROFILE }];
  }
}

function persistSavedProfiles(list) {
  try {
    localStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(list));
  } catch {
    showToast('Unable to save locally on this browser.');
  }
}

// ==================== Theme ====================
function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEY_THEME);
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEY_THEME, theme);
  const icon = document.getElementById('themeIcon');
  if (icon) icon.textContent = theme === 'dark' ? '☀' : '☾';
}

// ==================== Form ====================
function fillForm(profile) {
  document.getElementById('inputName').value = profile.name || '';
  document.getElementById('inputDate').value = profile.date;
  document.getElementById('inputTime').value = profile.time;
  document.getElementById('inputCity').value = profile.region ? `${profile.city}, ${profile.region}` : profile.city;
  state.selectedCity = {
    name: profile.city,
    region: profile.region || '',
    lat: profile.lat,
    lon: profile.lon,
    tz: profile.tzName || 'Asia/Kolkata',
  };
  updatePlaceHint();
}

function updatePlaceHint() {
  const el = document.getElementById('selectedPlaceHint');
  if (!el) return;
  const c = state.selectedCity;
  if (!c) {
    el.textContent = '';
    return;
  }
  const dateStr = document.getElementById('inputDate').value || DEFAULT_PROFILE.date;
  const timeStr = document.getElementById('inputTime').value || DEFAULT_PROFILE.time;
  const offset = resolveTzOffsetHours(c.tz, dateStr, timeStr);
  el.textContent = `${t('tzAuto')}: ${formatTzOffset(offset)}`;
}

function readForm() {
  const name = document.getElementById('inputName').value.trim() || 'Janma Kundali';
  const date = document.getElementById('inputDate').value;
  const time = document.getElementById('inputTime').value;
  const cityText = document.getElementById('inputCity').value.trim();

  let cityObj = state.selectedCity;
  const expectedLabel = cityObj ? (cityObj.region ? `${cityObj.name}, ${cityObj.region}` : cityObj.name) : '';
  if (!cityObj || (cityText.toLowerCase() !== expectedLabel.toLowerCase() && cityText.toLowerCase() !== cityObj.name.toLowerCase())) {
    const matched = findCityExact(cityText) || searchCities(cityText, 1)[0];
    if (!matched) {
      throw new Error(state.lang === 'hi'
        ? 'कृपया सूची में से सही शहर या कस्बा चुनें।'
        : 'Please choose a valid city or town from the suggestions list.');
    }
    cityObj = matched;
    state.selectedCity = matched;
    document.getElementById('inputCity').value = matched.region ? `${matched.name}, ${matched.region}` : matched.name;
    updatePlaceHint();
  }

  return {
    id: `kundali-${Date.now()}`,
    name,
    date,
    time,
    city: cityObj.name,
    region: cityObj.region || '',
    lat: cityObj.lat,
    lon: cityObj.lon,
    tzName: cityObj.tz || 'Asia/Kolkata',
  };
}

function formatBirthDisplayDate(dateStr) {
  const [y, m, d] = dateStr.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[Number(m) - 1]} ${y}`;
}

function formatTime12h(timeStr) {
  const [hh, mm] = timeStr.split(':').map(Number);
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${period}`;
}

function updateSummaryBanner(chart) {
  const p = chart.profile;
  const place = p.region ? `${p.city}, ${p.region}` : p.city;

  document.getElementById('ayanamsaReadout').textContent = `${t('lahiriBadge')} · ${chart.ayanamsaFormatted}`;

  document.getElementById('birthSummary').innerHTML = `
    <div class="kb-left">
      <span class="kb-name">${escapeHtml(p.name)}</span>
      <span class="kb-sep">·</span>
      <span class="kb-detail">${formatBirthDisplayDate(p.date)} · ${formatTime12h(p.time)} (${formatTzOffset(p.tzHours)})</span>
      <span class="kb-sep">·</span>
      <span class="kb-detail">${escapeHtml(place)}</span>
    </div>
    <div class="kb-right">
      <span class="kb-tag">${escapeHtml(t('northBadge'))}</span>
      <span class="kb-tag">${escapeHtml(t('lahiriBadge'))}</span>
    </div>
  `;
}

function updateSummaryStrip(chart) {
  const lag = chart.lagna;
  const moon = chart.planets.Moon;
  const sun = chart.planets.Sun;
  const active = findActiveDasha(chart.dasha.mahadashas, Date.now());

  const dashaValue = active ? `${pName(active.md.lord)} · ${pName(active.ad.lord)}` : '—';
  const dashaSub = active
    ? `${pName(active.pad.lord)} · ${formatShortDate(active.ad.endMs)}`
    : `${pName(chart.dasha.balance.lord)}`;

  document.getElementById('summaryStrip').innerHTML = `
    <div class="summary-tile">
      <div class="tile-head">
        <span class="tile-label">${escapeHtml(t('tileLagna'))}</span>
        <span class="tile-icon" style="color:${PLANET_META.Lagna.color};">${getGrahaSvg('Lagna')}</span>
      </div>
      <div class="tile-value">${escapeHtml(sShort(lag.sign))} <span class="tile-en">${escapeHtml(state.lang === 'hi' ? SIGN_NAMES[lag.sign].sa : SIGN_NAMES[lag.sign].hi)}</span></div>
      <div class="tile-sub">${escapeHtml(lag.formattedDeg)} · ${escapeHtml(nakName(lag.nakshatra.name))} P${lag.pada}</div>
    </div>
    <div class="summary-tile">
      <div class="tile-head">
        <span class="tile-label">${escapeHtml(t('tileMoon'))}</span>
        <span class="tile-icon" style="color:${PLANET_META.Moon.color};">${getGrahaSvg('Moon')}</span>
      </div>
      <div class="tile-value">${escapeHtml(sShort(moon.sign))} <span class="tile-en">${escapeHtml(state.lang === 'hi' ? SIGN_NAMES[moon.sign].sa : SIGN_NAMES[moon.sign].hi)}</span></div>
      <div class="tile-sub">${escapeHtml(nakName(moon.nakshatra.name))} · P${moon.pada} (${escapeHtml(pName(moon.nakshatra.lord))})</div>
    </div>
    <div class="summary-tile">
      <div class="tile-head">
        <span class="tile-label">${escapeHtml(t('tileSun'))}</span>
        <span class="tile-icon" style="color:${PLANET_META.Sun.color};">${getGrahaSvg('Sun')}</span>
      </div>
      <div class="tile-value">${escapeHtml(sShort(sun.sign))} <span class="tile-en">${escapeHtml(state.lang === 'hi' ? SIGN_NAMES[sun.sign].sa : SIGN_NAMES[sun.sign].hi)}</span></div>
      <div class="tile-sub">${escapeHtml(sun.formattedDeg)} · H${sun.house} · ${escapeHtml(nakName(sun.nakshatra.name))}</div>
    </div>
    <div class="summary-tile">
      <div class="tile-head">
        <span class="tile-label">${escapeHtml(t('tileDasha'))}</span>
        <span class="tile-icon" style="color:${active ? PLANET_META[active.md.lord]?.color : 'var(--gold)'};">${getGrahaSvg(active ? active.md.lord : 'Jupiter')}</span>
      </div>
      <div class="tile-value">${escapeHtml(dashaValue)}</div>
      <div class="tile-sub">${escapeHtml(dashaSub)}</div>
    </div>
  `;
}

// ==================== Calculation ====================
async function runCalculation(profile) {
  voiceAgent.stop();
  voiceAgent.resetHistory();
  const errEl = document.getElementById('formError');
  errEl.hidden = true;
  const btn = document.getElementById('calculateBtn');
  btn.disabled = true;
  btn.textContent = t('generating');

  try {
    const chart = await calculateChart(profile);
    state.profile = chart.profile;
    state.chart = chart;
    state.selectedPlanet = null;
    state.voiceHighlight = { house: null, planet: null, chartKey: 'd1' };

    const active = findActiveDasha(chart.dasha.mahadashas, getDashaTargetMs());
    if (active && state.expandedMd.size === 0) {
      state.expandedMd.add(active.md.index);
      state.expandedAd.add(`${active.md.index}-${active.ad.lord}`);
    }

    updateSummaryBanner(chart);
    updateSummaryStrip(chart);
    updateCallStudioBadge(chart);
    updateTalkPageChartInfo(chart);
    renderLiveTalkChart(chart);
    renderActiveTab();
  } catch (err) {
    errEl.textContent = err?.message || 'Unable to generate Kundali.';
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = t('generate');
  }
}

function getDashaTargetMs() {
  if (!state.dashaTargetDate) return Date.now();
  const [y, m, d] = state.dashaTargetDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

// ==================== Tab Renderers ====================
function renderActiveTab() {
  if (!state.chart) return;
  const controls = document.getElementById('chartControls');
  controls.style.display = state.activeTab === 'charts' ? 'flex' : 'none';

  const container = document.getElementById('workspaceContent');
  if (state.activeTab === 'charts') {
    container.innerHTML = renderChartsView(state.chart);
    bindChartInteractions(container);
  } else if (state.activeTab === 'positions') {
    container.innerHTML = renderPositionsView(state.chart);
    bindChartInteractions(container);
  } else if (state.activeTab === 'dasha') {
    container.innerHTML = renderDashaView(state.chart);
    bindDashaInteractions(container);
  } else if (state.activeTab === 'divisional') {
    container.innerHTML = renderDivisionalView(state.chart);
    bindChartInteractions(container);
  }
}

function renderSingleChartCard(chartObj, chartData, chartKey, title, code) {
  const vh = state.voiceHighlight;
  const svg = renderNorthIndianChart(chartObj, chartData, chartKey, {
    title: code,
    subtitle: title,
    selectedPlanet: state.selectedPlanet || vh.planet,
    highlightedHouse: vh.chartKey === chartKey ? vh.house : null,
    showDegrees: state.showDegrees,
    lang: state.lang,
  });

  return `
    <article class="chart-card">
      <div class="chart-card-head">
        <div>
          <h2 class="chart-card-title">${escapeHtml(title)}</h2>
          <span class="chart-card-meta">${escapeHtml(pName('Lagna'))}: ${escapeHtml(sLabel(chartObj.lagnaSign))}</span>
        </div>
      </div>
      <div class="chart-svg-wrap">${svg}</div>
    </article>`;
}

function renderInspectorBar(chart) {
  const sel = state.selectedPlanet;
  const chipList = ['Lagna', ...DISPLAY_PLANET_ORDER].map((name) => {
    const active = sel === name ? 'is-active' : '';
    const meta = PLANET_META[name];
    return `<button type="button" class="planet-chip ${active}" data-planet="${name}" aria-pressed="${sel === name ? 'true' : 'false'}">
      <span class="chip-icon" style="color:${active ? '#fff' : meta.color};">${getGrahaSvg(name, 'chip-svg')}</span>
      <span>${escapeHtml(state.lang === 'hi' ? meta.hi : meta.sa)}</span>
    </button>`;
  }).join('');

  if (!sel) {
    return `
      <div class="inspector-bar">
        <div class="planet-chip-row inspector-chip-row-top">${chipList}</div>
        <div class="inspector-lead inspector-lead-inline">
          <strong>${escapeHtml(t('inspectLead'))}</strong>
          <span class="muted">${escapeHtml(t('inspectSub'))}</span>
        </div>
      </div>`;
  }

  const info = sel === 'Lagna' ? chart.lagna : chart.planets[sel];
  const meta = PLANET_META[sel];
  const dignityLabel = info.dignity ? (state.lang === 'hi' ? info.dignity.labelHi : info.dignity.label) : '';

  return `
    <div class="inspector-bar is-highlighted">
      <div class="planet-chip-row inspector-chip-row-top">${chipList}</div>
      <div class="inspector-main">
        <div class="inspector-title-group">
          <span class="graha-medallion">
            ${getGrahaSvg(sel, 'medallion-svg')}
          </span>
          <div>
            <strong>${escapeHtml(pName(sel))} <span class="muted" style="font-weight:400;">(${escapeHtml(pSub(sel))})</span></strong>
            <div class="muted inspector-role">${escapeHtml(state.lang === 'hi' ? meta.roleHi : meta.role)}</div>
          </div>
          ${info.retrograde ? `<span class="badge badge-retro">${escapeHtml(t('retro'))}</span>` : ''}
          ${info.alwaysRetrograde ? `<span class="badge badge-always-retro">${escapeHtml(t('alwaysRetro'))}</span>` : ''}
          ${info.combust ? `<span class="badge badge-combust" title="${info.sunDistance?.toFixed(1)}° from Sun">${escapeHtml(t('combust'))}${info.sunDistance != null ? ` · ${info.sunDistance.toFixed(1)}°` : ''}</span>` : ''}
          ${info.dignity ? `<span class="badge badge-${info.dignity.key}">${escapeHtml(dignityLabel)}</span>` : ''}
          ${info.vargottama && sel !== 'Lagna' ? `<span class="badge badge-vargottama">${state.lang === 'hi' ? 'वर्गोत्तम' : 'Vargottama'}</span>` : ''}
        </div>
        <button type="button" class="btn btn-sm btn-ghost" id="clearPlanetBtn">${escapeHtml(t('clear'))}</button>
      </div>

      <div class="inspector-grid">
        <div class="inspector-kv"><span>D1 ${escapeHtml(t('colRashi'))}</span><strong>${escapeHtml(sShort(info.sign))} ${escapeHtml(info.formattedDegSec)}</strong></div>
        <div class="inspector-kv"><span>${escapeHtml(t('colBhava'))} (D1)</span><strong>${escapeHtml(houseName(info.house))}</strong></div>
        <div class="inspector-kv"><span>${escapeHtml(t('colNakshatra'))}</span><strong>${escapeHtml(nakName(info.nakshatra.name))} · P${info.pada} (${escapeHtml(pName(info.nakshatra.lord))})</strong></div>
        <div class="inspector-kv"><span>D9</span><strong>${escapeHtml(sShort(info.navamsa))} (H${sel === 'Lagna' ? 1 : info.d9House})</strong></div>
        <div class="inspector-kv"><span>D10</span><strong>${escapeHtml(sShort(info.d10))} (H${sel === 'Lagna' ? 1 : info.d10House})</strong></div>
      </div>
    </div>`;
}

function renderHouseTable(chartObj, title, includeNakshatra = false, chartData = null) {
  let rows = '';
  for (let h = 1; h <= 12; h++) {
    const occ = chartObj.houses[h];
    const pStr = occ.length
      ? occ.map((n) => {
          const meta = PLANET_META[n];
          const pInfo = chartData?.planets?.[n];
          const marks = pInfo ? `${pInfo.retrograde ? '*' : ''}${pInfo.combust ? '^' : ''}` : '';
          return `<span class="pcl-item" style="--p-color:${meta?.color || 'inherit'};--p-color-dark:${meta?.darkColor || meta?.color || 'inherit'};">${escapeHtml(pName(n))}${marks}</span>`;
        }).join(' · ')
      : '<span class="muted">—</span>';
    const nakCell = includeNakshatra
      ? `<td class="muted" style="font-size:0.78rem;">${occ.length ? occ.map((n) => escapeHtml(nakName(chartData.planets[n].nakshatra.name))).join(' · ') : '—'}</td>`
      : '';
    rows += `
      <tr>
        <td class="cell-nowrap" style="font-weight:600;">${escapeHtml(houseName(h))}</td>
        <td class="cell-nowrap">${escapeHtml(sLabel(chartObj.houseSigns[h]))}</td>
        <td class="${occ.length ? 'mono-strong' : ''}">${pStr}</td>
        ${nakCell}
      </tr>`;
  }

  return `
    <div class="table-panel">
      <div class="table-header"><h3 class="table-title">${escapeHtml(title)}</h3></div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>${escapeHtml(t('colBhava'))}</th>
              <th>${escapeHtml(t('colRashi'))}</th>
              <th>${escapeHtml(t('colGrahas'))}</th>
              ${includeNakshatra ? `<th>${escapeHtml(t('colNakshatra'))}</th>` : ''}
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

function renderChartsView(chart) {
  const colorLegendHtml = ['Lagna', ...DISPLAY_PLANET_ORDER].map((name) => {
    const meta = PLANET_META[name];
    const lbl = state.lang === 'hi' ? `${meta.hiAbbr} ${meta.hi}` : `${meta.abbr} ${meta.sa}`;
    return `<span class="pcl-item" style="--p-color:${meta.color};--p-color-dark:${meta.darkColor || meta.color};"><span class="pcl-dot"></span>${escapeHtml(lbl)}</span>`;
  }).join('');

  return `
    <section class="charts-layout">
      ${renderSingleChartCard(chart.charts.d1, chart, 'd1', t('d1Title'), 'D1')}
      ${renderSingleChartCard(chart.charts.d9, chart, 'd9', t('d9Title'), 'D9')}
      ${renderSingleChartCard(chart.charts.d10, chart, 'd10', t('d10Title'), 'D10')}
    </section>

    <div class="chart-legend-strip">
      <span><strong>${state.lang === 'hi' ? 'ल' : 'As'}</strong> ${escapeHtml(t('legendLagna'))}</span>
      <span><strong>*</strong> ${escapeHtml(t('legendRetro'))}</span>
      <span><strong>^</strong> ${escapeHtml(t('legendCombust'))}</span>
      <span><strong>↑</strong> ${escapeHtml(t('legendExalt'))}</span>
      <span><strong>↓</strong> ${escapeHtml(t('legendDebil'))}</span>
      <span class="muted legend-note">${escapeHtml(t('legendHint'))}</span>
    </div>

    <div class="planet-color-legend" aria-label="Planet colors">${colorLegendHtml}</div>

    ${renderInspectorBar(chart)}

    <section class="house-tables-grid">
      ${renderHouseTable(chart.charts.d1, t('d1Table'), true, chart)}
      ${renderHouseTable(chart.charts.d9, t('d9Table'), false, chart)}
      ${renderHouseTable(chart.charts.d10, t('d10Table'), false, chart)}
    </section>
  `;
}

function renderPositionsView(chart) {
  const entries = [chart.lagna, ...DISPLAY_PLANET_ORDER.map((n) => chart.planets[n])];

  const rows = entries.map((p) => {
    const meta = PLANET_META[p.name];
    const isSel = state.selectedPlanet === p.name ? 'is-selected-row' : '';
    const badges = [];
    if (p.retrograde) badges.push(`<span class="badge badge-retro">${escapeHtml(t('retro'))}</span>`);
    if (p.alwaysRetrograde) badges.push(`<span class="badge badge-always-retro">${escapeHtml(t('alwaysRetro'))}</span>`);
    if (p.combust) badges.push(`<span class="badge badge-combust" title="${p.sunDistance?.toFixed(1)}° from Sun">${escapeHtml(t('combust'))}${p.sunDistance != null ? ` ${p.sunDistance.toFixed(1)}°` : ''}</span>`);
    if (p.dignity) badges.push(`<span class="badge badge-${p.dignity.key}">${escapeHtml(state.lang === 'hi' ? p.dignity.labelHi : p.dignity.label)}</span>`);
    if (p.vargottama && p.name !== 'Lagna') badges.push(`<span class="badge badge-vargottama">${state.lang === 'hi' ? 'वर्गोत्तम' : 'Vargottama'}</span>`);

    return `
      <tr class="is-clickable ${isSel}" data-planet="${p.name}">
        <td>
          <div class="planet-cell">
            <span class="graha-medallion sm">
              ${getGrahaSvg(p.name, 'medallion-svg')}
            </span>
            <div>
              <strong class="pcl-item" style="--p-color:${meta.color};--p-color-dark:${meta.darkColor || meta.color};">${escapeHtml(pName(p.name))}</strong>
              <span class="planet-sa">${escapeHtml(pSub(p.name))}</span>
            </div>
          </div>
        </td>
        <td class="mono cell-nowrap"><strong>${escapeHtml(p.formattedDegSec)}</strong><br><span class="muted" style="font-size:0.74rem;">${p.degree.toFixed(2)}°</span></td>
        <td class="cell-nowrap">${escapeHtml(sLabel(p.sign))}</td>
        <td class="mono cell-nowrap"><strong>H${p.house}</strong></td>
        <td class="cell-nowrap"><strong>${escapeHtml(nakName(p.nakshatra.name))}</strong><br><span class="mono muted" style="font-size:0.74rem;">${escapeHtml(p.nakshatra.formattedDeg)}</span></td>
        <td class="cell-nowrap">${escapeHtml(pName(p.nakshatra.lord))}</td>
        <td class="mono cell-nowrap">P${p.pada} · ${escapeHtml(sShort(p.padaSign))}</td>
        <td class="cell-nowrap">${escapeHtml(sShort(p.navamsa))}</td>
        <td class="cell-nowrap">${escapeHtml(sShort(p.d10))}</td>
        <td class="cell-nowrap">${badges.length ? badges.join(' ') : `<span class="badge badge-direct">${escapeHtml(t('direct'))}</span>`}</td>
      </tr>`;
  }).join('');

  return `
    <section class="table-panel">
      <div class="table-header">
        <div>
          <h2 class="table-title">${escapeHtml(t('posTitle'))}</h2>
          <span class="muted" style="font-size:0.8rem;">${escapeHtml(t('posSub'))} ${escapeHtml(chart.ayanamsaFormatted)}</span>
        </div>
        <span class="muted table-hint">${escapeHtml(t('posHint'))}</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>${escapeHtml(t('colGraha'))}</th>
              <th>${escapeHtml(t('colDeg'))}</th>
              <th>${escapeHtml(t('colRashi'))} (D1)</th>
              <th>${escapeHtml(t('colBhava'))}</th>
              <th>${escapeHtml(t('colNakshatra'))}</th>
              <th>${escapeHtml(t('colLord'))}</th>
              <th>${escapeHtml(t('colPada'))}</th>
              <th>D9</th>
              <th>D10</th>
              <th>${escapeHtml(t('colStatus'))}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderDashaView(chart) {
  const targetMs = getDashaTargetMs();
  const active = findActiveDasha(chart.dasha.mahadashas, targetMs);
  const bal = chart.dasha.balance;
  const totalStart = chart.dasha.mahadashas[0].startMs;
  const totalEnd = chart.dasha.mahadashas[8].endMs;
  const totalSpan = totalEnd - totalStart;

  const activeCardsHtml = active ? [
    [t('mdLabel'), active.md, true],
    [t('adLabel'), active.ad, false],
    [t('padLabel'), active.pad, false],
    [t('skLabel'), active.sk, false],
  ].map(([label, item, isPrimary]) => {
    const pct = Math.min(100, Math.max(0, ((targetMs - item.startMs) / (item.endMs - item.startMs)) * 100));
    const remDays = Math.max(0, Math.ceil((item.endMs - targetMs) / MS_PER_DAY));
    const meta = PLANET_META[item.lord];
    return `
      <div class="dasha-level-card ${isPrimary ? 'is-primary' : ''}">
        <div class="dasha-card-top">
          <span class="dasha-level-label">${escapeHtml(label)}</span>
          <span class="tile-icon" style="color:${meta.color};">${getGrahaSvg(item.lord)}</span>
        </div>
        <div class="dasha-level-lord">${escapeHtml(pName(item.lord))} <span class="tile-en">${escapeHtml(pSub(item.lord))}</span></div>
        <div class="dasha-level-dates">${formatShortDate(item.startMs)} → ${formatShortDate(item.endMs)}</div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct.toFixed(1)}%;"></div></div>
        <div class="dasha-level-rem">
          <span>${pct.toFixed(0)}% ${escapeHtml(t('elapsed'))}</span>
          <span>${remDays.toLocaleString()}d ${escapeHtml(t('left'))}</span>
        </div>
      </div>`;
  }).join('') : `<div class="muted" style="grid-column:1/-1;">${formatShortDate(totalStart)} – ${formatShortDate(totalEnd)}</div>`;

  const timelineSegs = chart.dasha.mahadashas.map((md) => {
    const widthPct = ((md.endMs - md.startMs) / totalSpan) * 100;
    const isCur = active && active.md.index === md.index;
    const color = PLANET_META[md.lord]?.color || '#666';
    return `
      <button type="button" class="timeline-seg ${isCur ? 'is-current' : ''}" data-jump-md="${md.index}"
              style="width:${widthPct.toFixed(3)}%;background:${color};"
              title="${escapeHtml(pName(md.lord))} · ${md.years.toFixed(2)} ${t('yrs')} (${formatShortDate(md.startMs)} – ${formatShortDate(md.endMs)})">
        ${widthPct > 6.5 ? escapeHtml(pName(md.lord)) : (widthPct > 4 ? escapeHtml(state.lang === 'hi' ? PLANET_META[md.lord].hiAbbr : PLANET_META[md.lord].abbr) : '')}
      </button>`;
  }).join('');

  const treeHtml = chart.dasha.mahadashas.map((md) => {
    const isOpen = state.expandedMd.has(md.index);
    const isCurrentMd = active && active.md.index === md.index;
    let adHtml = '';
    if (isOpen) {
      const ads = computeSubPeriods(md.lord, md.years, md.startMs, 2);
      adHtml = `<div class="sub-container">` + ads.map((ad) => {
        const adKey = `${md.index}-${ad.lord}`;
        const adOpen = state.expandedAd.has(adKey);
        const isCurrentAd = isCurrentMd && active.ad.lord === ad.lord;
        let padHtml = '';
        if (adOpen) {
          const pads = computeSubPeriods(ad.lord, ad.years, ad.startMs, 3);
          padHtml = `<div class="sub-container">` + pads.map((pad) => {
            const padKey = `${adKey}-${pad.lord}`;
            const padOpen = state.expandedPad.has(padKey);
            const isCurrentPad = isCurrentAd && active.pad.lord === pad.lord;
            let skHtml = '';
            if (padOpen) {
              const sks = computeSubPeriods(pad.lord, pad.years, pad.startMs, 4);
              skHtml = `<div class="sookshma-grid">` + sks.map((sk) => {
                const isCurrentSk = isCurrentPad && active.sk.lord === sk.lord;
                return `
                  <div class="sk-item ${isCurrentSk ? 'is-current' : ''}">
                    <strong><span>${escapeHtml(pName(sk.lord))}</span><span class="muted">${formatDuration(sk.years)}</span></strong>
                    <span>${formatShortDate(sk.startMs)} – ${formatShortDate(sk.endMs)}</span>
                  </div>`;
              }).join('') + `</div>`;
            }
            return `
              <div class="sub-row ${isCurrentPad ? 'is-current' : ''} ${padOpen ? 'is-open' : ''}">
                <button type="button" class="sub-trigger" data-toggle-pad="${padKey}">
                  <span class="chevron">▸</span>
                  <span class="dasha-name-cell">${escapeHtml(pName(md.lord))} · ${escapeHtml(pName(ad.lord))} · <strong>${escapeHtml(pName(pad.lord))}</strong></span>
                  <span class="mono col-hide-sm">${formatDuration(pad.years)}</span>
                  <span class="mono muted dasha-date-cell">${formatShortDate(pad.startMs)} → ${formatShortDate(pad.endMs)}</span>
                  <span class="mono col-hide-sm muted">${Math.round(pad.days)}d</span>
                </button>
                ${skHtml}
              </div>`;
          }).join('') + `</div>`;
        }
        return `
          <div class="sub-row ${isCurrentAd ? 'is-current' : ''} ${adOpen ? 'is-open' : ''}">
            <button type="button" class="sub-trigger" data-toggle-ad="${adKey}">
              <span class="chevron">▸</span>
              <span class="dasha-name-cell">${escapeHtml(pName(md.lord))} · <strong>${escapeHtml(pName(ad.lord))}</strong></span>
              <span class="mono col-hide-sm">${formatDuration(ad.years)}</span>
              <span class="mono muted dasha-date-cell">${formatShortDate(ad.startMs)} → ${formatShortDate(ad.endMs)}</span>
              <span class="mono col-hide-sm muted">${Math.round(ad.days)}d</span>
            </button>
            ${padHtml}
          </div>`;
      }).join('') + `</div>`;
    }

    return `
      <div class="md-row ${isCurrentMd ? 'is-current' : ''} ${isOpen ? 'is-open' : ''}" id="md-row-${md.index}">
        <button type="button" class="md-trigger" data-toggle-md="${md.index}">
          <span class="chevron">▸</span>
          <span class="dasha-name-cell">
            <span class="md-inline-icon" style="color:${PLANET_META[md.lord].color};">${getGrahaSvg(md.lord, 'chip-svg')}</span>
            <strong>${escapeHtml(pName(md.lord))}</strong>
            ${md.isBirthBalance ? `<span class="badge badge-node">${state.lang === 'hi' ? 'शेष' : 'Balance'}</span>` : ''}
            ${isCurrentMd ? `<span class="badge badge-retro">${state.lang === 'hi' ? 'सक्रिय' : 'Active'}</span>` : ''}
          </span>
          <span class="mono col-hide-sm">${md.years.toFixed(2)} ${escapeHtml(t('yrs'))}</span>
          <span class="mono muted dasha-date-cell">${formatShortDate(md.startMs)} → ${formatShortDate(md.endMs)}</span>
          <span class="mono col-hide-sm muted">${Math.round(md.days).toLocaleString()}d</span>
        </button>
        ${adHtml}
      </div>`;
  }).join('');

  return `
    <section class="panel dasha-active-card">
      <div class="dasha-header-row">
        <div>
          <h2 class="table-title" style="font-size:1.3rem;">${escapeHtml(t('dashaTitle'))}</h2>
          <p class="modal-note" style="margin:0.2rem 0 0;">
            ${escapeHtml(t('janmaNak'))}: <strong>${escapeHtml(nakName(bal.moonNakshatra))}</strong> ·
            ${escapeHtml(t('birthLord'))}: <strong>${escapeHtml(pName(bal.lord))}</strong> ·
            ${escapeHtml(t('birthBal'))}: <span class="mono">${bal.balanceYears.toFixed(2)} ${escapeHtml(t('yrs'))} (${Math.round(bal.balanceDays).toLocaleString()} ${escapeHtml(t('days'))})</span>
          </p>
        </div>
        <div class="dasha-date-lookup">
          <label for="dashaDateInput">${escapeHtml(t('checkDate'))}</label>
          <input type="date" id="dashaDateInput" value="${escapeHtml(state.dashaTargetDate)}" />
          <button type="button" class="btn btn-sm" id="dashaTodayBtn">${escapeHtml(t('today'))}</button>
        </div>
      </div>
      <div class="dasha-chain-grid">${activeCardsHtml}</div>
    </section>

    <section class="panel timeline-card">
      <div class="timeline-head">
        <h3 class="table-title" style="font-size:1.05rem;">${escapeHtml(t('timelineTitle'))}</h3>
        <span class="muted" style="font-size:0.78rem;">${escapeHtml(t('timelineHint'))}</span>
      </div>
      <div class="timeline-bar">${timelineSegs}</div>
      <div class="timeline-legend">
        <span>${formatShortDate(totalStart)}</span>
        <span>${formatShortDate(totalEnd)}</span>
      </div>
    </section>

    <section class="table-panel">
      <div class="table-header">
        <h3 class="table-title">${escapeHtml(t('treeTitle'))}</h3>
      </div>
      <div class="dasha-tree">${treeHtml}</div>
    </section>
  `;
}

function renderDivisionalView(chart) {
  const vargottamaPlanets = DISPLAY_PLANET_ORDER.filter((n) => chart.planets[n].vargottama);
  const vargoHtml = vargottamaPlanets.length
    ? vargottamaPlanets.map((n) => `<span class="badge badge-vargottama">${escapeHtml(pName(n))} · ${escapeHtml(sShort(chart.planets[n].sign))}</span>`).join('')
    : `<span class="muted" style="font-size:0.86rem;">${escapeHtml(t('vargoNone'))}</span>`;

  const matrixRows = ['Lagna', ...DISPLAY_PLANET_ORDER].map((name) => {
    const info = name === 'Lagna' ? chart.lagna : chart.planets[name];
    const meta = PLANET_META[name];
    const d1Dig = info.dignity ? `<span class="badge badge-${info.dignity.key}">${escapeHtml(state.lang === 'hi' ? info.dignity.labelHi : info.dignity.short)}</span>` : '';
    const d1State = `${info.retrograde ? `<span class="badge badge-retro">R</span>` : ''}${info.combust ? `<span class="badge badge-combust" title="${info.sunDistance?.toFixed(1)}° from Sun">C</span>` : ''}`;
    const d9Dig = info.d9Dignity ? `<span class="badge badge-${info.d9Dignity.key}">${escapeHtml(state.lang === 'hi' ? info.d9Dignity.labelHi : info.d9Dignity.short)}</span>` : '';
    const theme = state.lang === 'hi' ? HOUSE_SIGNIFICATIONS[info.house].hi : HOUSE_SIGNIFICATIONS[info.house].en;

    return `
      <tr class="is-clickable ${state.selectedPlanet === name ? 'is-selected-row' : ''}" data-planet="${name}">
        <td>
          <div class="planet-cell">
            <span class="graha-medallion sm">
              ${getGrahaSvg(name, 'medallion-svg')}
            </span>
            <div>
              <strong class="pcl-item" style="--p-color:${meta.color};--p-color-dark:${meta.darkColor || meta.color};">${escapeHtml(pName(name))}</strong>
              <span class="planet-sa">${escapeHtml(pSub(name))}</span>
            </div>
          </div>
        </td>
        <td class="mono cell-nowrap">${escapeHtml(sShort(info.sign))} <span class="muted">(H${info.house})</span> ${d1Dig} ${d1State}</td>
        <td class="mono cell-nowrap">${escapeHtml(sShort(info.navamsa))} <span class="muted">(H${name === 'Lagna' ? 1 : info.d9House})</span> ${d9Dig}</td>
        <td class="mono cell-nowrap">${escapeHtml(sShort(info.d10))} <span class="muted">(H${name === 'Lagna' ? 1 : info.d10House})</span></td>
        <td class="cell-nowrap">${info.vargottama ? `<span class="badge badge-vargottama">${escapeHtml(t('yes'))}</span>` : '<span class="muted">—</span>'}</td>
        <td class="muted">${escapeHtml(theme)}</td>
      </tr>`;
  }).join('');

  return `
    <section class="panel div-grid-card">
      <h2 class="table-title">${escapeHtml(t('vargoTitle'))}</h2>
      <p class="modal-note" style="margin:0.15rem 0 0;">${escapeHtml(t('vargoSub'))}</p>
      <div class="vargottama-list">${vargoHtml}</div>
    </section>

    <section class="table-panel">
      <div class="table-header">
        <h3 class="table-title">${escapeHtml(t('matrixTitle'))}</h3>
        <span class="muted" style="font-size:0.78rem;">${escapeHtml(t('matrixHint'))}</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>${escapeHtml(t('colGraha'))}</th>
              <th>D1 ${escapeHtml(t('colRashi'))}</th>
              <th>D9</th>
              <th>D10</th>
              <th>${state.lang === 'hi' ? 'वर्गोत्तम' : 'Vargottama'}</th>
              <th>${escapeHtml(t('themeCol'))}</th>
            </tr>
          </thead>
          <tbody>${matrixRows}</tbody>
        </table>
      </div>
    </section>
  `;
}

// ==================== Event Wiring ====================
function bindChartInteractions(container) {
  container.querySelectorAll('[data-planet]').forEach((el) => {
    const handler = () => {
      const name = el.getAttribute('data-planet');
      const prevY = window.scrollY;
      state.voiceHighlight = { house: null, planet: null, chartKey: 'd1' };
      state.selectedPlanet = state.selectedPlanet === name ? null : name;
      renderActiveTab();
      renderLiveTalkChart(state.chart);
      window.scrollTo({ top: prevY, behavior: 'instant' });
    };
    el.addEventListener('click', handler);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handler();
      }
    });
  });

  container.querySelector('#clearPlanetBtn')?.addEventListener('click', () => {
    const prevY = window.scrollY;
    state.voiceHighlight = { house: null, planet: null, chartKey: 'd1' };
    state.selectedPlanet = null;
    renderActiveTab();
    renderLiveTalkChart(state.chart);
    window.scrollTo({ top: prevY, behavior: 'instant' });
  });
}

function bindDashaInteractions(container) {
  container.querySelector('#dashaDateInput')?.addEventListener('change', (e) => {
    if (e.target.value) {
      state.dashaTargetDate = e.target.value;
      const active = findActiveDasha(state.chart.dasha.mahadashas, getDashaTargetMs());
      if (active) {
        state.expandedMd.add(active.md.index);
        state.expandedAd.add(`${active.md.index}-${active.ad.lord}`);
      }
      renderActiveTab();
    }
  });

  container.querySelector('#dashaTodayBtn')?.addEventListener('click', () => {
    state.dashaTargetDate = toInputDate(new Date());
    renderActiveTab();
  });

  container.querySelectorAll('[data-jump-md]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-jump-md'));
      state.expandedMd.add(idx);
      renderActiveTab();
      document.getElementById(`md-row-${idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

  container.querySelectorAll('[data-toggle-md]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-toggle-md'));
      state.expandedMd.has(idx) ? state.expandedMd.delete(idx) : state.expandedMd.add(idx);
      renderActiveTab();
    });
  });

  container.querySelectorAll('[data-toggle-ad]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-toggle-ad');
      state.expandedAd.has(key) ? state.expandedAd.delete(key) : state.expandedAd.add(key);
      renderActiveTab();
    });
  });

  container.querySelectorAll('[data-toggle-pad]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-toggle-pad');
      state.expandedPad.has(key) ? state.expandedPad.delete(key) : state.expandedPad.add(key);
      renderActiveTab();
    });
  });
}

function initCityAutocomplete() {
  const input = document.getElementById('inputCity');
  const dropdown = document.getElementById('cityDropdown');
  let currentMatches = [];

  function selectCity(city) {
    state.selectedCity = city;
    input.value = city.region ? `${city.name}, ${city.region}` : city.name;
    dropdown.hidden = true;
    state.cityHighlightIndex = -1;
    updatePlaceHint();
  }

  function renderDropdown(query) {
    const cleanQuery = query.includes(',') ? query.split(',')[0].trim() : query;
    currentMatches = searchCities(cleanQuery, 12);
    state.cityHighlightIndex = -1;

    if (!currentMatches.length) {
      dropdown.innerHTML = `<div class="city-empty">${state.lang === 'hi' ? 'कोई शहर नहीं मिला। निकटवर्ती प्रमुख शहर लिखें।' : 'No matching city found. Try a nearby town or city.'}</div>`;
      dropdown.hidden = false;
      return;
    }

    dropdown.innerHTML = currentMatches.map((c, idx) => `
      <button type="button" class="city-option" role="option" data-city-idx="${idx}">
        <span class="city-option-name"><strong>${escapeHtml(c.name)}</strong>, <span class="muted">${escapeHtml(c.region)}</span></span>
      </button>`).join('');
    dropdown.hidden = false;

    dropdown.querySelectorAll('[data-city-idx]').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        selectCity(currentMatches[Number(btn.getAttribute('data-city-idx'))]);
      });
    });
  }

  function updateHighlight() {
    dropdown.querySelectorAll('.city-option').forEach((el, i) => {
      el.classList.toggle('is-highlighted', i === state.cityHighlightIndex);
      if (i === state.cityHighlightIndex) el.scrollIntoView({ block: 'nearest' });
    });
  }

  input.addEventListener('focus', () => {
    loadCityDatabase().then(() => {
      if (document.activeElement === input) renderDropdown(input.value);
    });
    renderDropdown(input.value);
  });

  input.addEventListener('input', () => {
    state.selectedCity = null;
    renderDropdown(input.value);
  });

  input.addEventListener('keydown', (e) => {
    if (dropdown.hidden || !currentMatches.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.cityHighlightIndex = (state.cityHighlightIndex + 1) % currentMatches.length;
      updateHighlight();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      state.cityHighlightIndex = (state.cityHighlightIndex - 1 + currentMatches.length) % currentMatches.length;
      updateHighlight();
    } else if (e.key === 'Enter' && state.cityHighlightIndex >= 0) {
      e.preventDefault();
      selectCity(currentMatches[state.cityHighlightIndex]);
    } else if (e.key === 'Escape') {
      dropdown.hidden = true;
    }
  });

  input.addEventListener('blur', () => {
    setTimeout(() => { dropdown.hidden = true; }, 180);
  });

  document.getElementById('inputDate').addEventListener('change', updatePlaceHint);
  document.getElementById('inputTime').addEventListener('change', updatePlaceHint);
}

function openSavedModal() {
  const modal = document.getElementById('savedModal');
  const listEl = document.getElementById('savedList');
  const profiles = loadSavedProfiles();

  listEl.innerHTML = profiles.map((p, idx) => `
    <div class="saved-item">
      <div class="saved-item-text">
        <strong>${escapeHtml(p.name)}</strong>
        <div class="mono muted" style="font-size:0.75rem;">${formatBirthDisplayDate(p.date)} · ${formatTime12h(p.time)} · ${escapeHtml(p.city)}</div>
      </div>
      <div class="saved-item-btns">
        <button type="button" class="btn btn-sm btn-primary" data-load-idx="${idx}">${state.lang === 'hi' ? 'खोलें' : 'Open'}</button>
        ${profiles.length > 1 ? `<button type="button" class="btn btn-sm btn-ghost" data-del-idx="${idx}" aria-label="Delete">✕</button>` : ''}
      </div>
    </div>`).join('');

  listEl.querySelectorAll('[data-load-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = profiles[Number(btn.getAttribute('data-load-idx'))];
      modal.hidden = true;
      fillForm(p);
      state.expandedMd.clear();
      state.expandedAd.clear();
      state.expandedPad.clear();
      runCalculation(p);
      showToast(state.lang === 'hi' ? `"${p.name}" खोली गई` : `Opened "${p.name}"`);
    });
  });

  listEl.querySelectorAll('[data-del-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      profiles.splice(Number(btn.getAttribute('data-del-idx')), 1);
      persistSavedProfiles(profiles);
      openSavedModal();
    });
  });

  modal.hidden = false;
}

// ==================== Init ====================
function init() {
  initTheme();
  const savedLang = localStorage.getItem(STORAGE_KEY_LANG) || 'en';
  const savedVoiceLang = localStorage.getItem(STORAGE_KEY_VOICE_LANG) || savedLang;
  state.autoSpeak = localStorage.getItem(STORAGE_KEY_AUTO_SPEAK) === '1';
  voiceAgent.setAutoSpeak(state.autoSpeak);
  updateAutoSpeakUi();
  fillForm(DEFAULT_PROFILE);
  applyLanguage(savedLang, false);
  applyVoiceLanguage(savedVoiceLang, { resetCard: false });
  renderChatThread();
  voiceAgent.warmUpThinkingCue();
  initCityAutocomplete();
  loadCityDatabase();

  document.getElementById('langEnBtn').addEventListener('click', () => applyLanguage('en'));
  document.getElementById('langHiBtn').addEventListener('click', () => applyLanguage('hi'));

  document.getElementById('themeToggle').addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('birthForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const errEl = document.getElementById('formError');
    errEl.hidden = true;
    try {
      const profile = readForm();
      state.expandedMd.clear();
      state.expandedAd.clear();
      state.expandedPad.clear();
      runCalculation(profile);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  document.getElementById('saveCurrentBtn').addEventListener('click', () => {
    try {
      const p = readForm();
      const list = loadSavedProfiles();
      list.unshift({ ...p, id: `saved-${Date.now()}` });
      persistSavedProfiles(list.slice(0, 30));
      showToast(state.lang === 'hi' ? `"${p.name}" सहेजी गई` : `Saved "${p.name}"`);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('savedBtn').addEventListener('click', openSavedModal);
  document.getElementById('closeSavedModal').addEventListener('click', () => {
    document.getElementById('savedModal').hidden = true;
  });
  document.getElementById('savedModal').addEventListener('click', (e) => {
    if (e.target.id === 'savedModal') e.target.hidden = true;
  });

  const exportBtn = document.getElementById('exportBtn');
  const exportMenu = document.getElementById('exportMenu');
  exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = exportMenu.hidden;
    exportMenu.hidden = !open;
    exportBtn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', () => {
    exportMenu.hidden = true;
    exportBtn.setAttribute('aria-expanded', 'false');
  });
  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    if (state.chart) { exportChartAsJSON(state.chart); showToast('Downloaded JSON'); }
  });
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    if (state.chart) { exportChartAsCSV(state.chart); showToast('Downloaded CSV'); }
  });
  document.getElementById('printBtn').addEventListener('click', () => window.print());

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      state.activeTab = tab;
      document.querySelectorAll('.tab-btn').forEach((b) => {
        const active = b.getAttribute('data-tab') === tab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      renderActiveTab();
    });
  });

  const degBtn = document.getElementById('toggleDegrees');
  degBtn.addEventListener('click', () => {
    state.showDegrees = !state.showDegrees;
    degBtn.setAttribute('aria-pressed', String(state.showDegrees));
    degBtn.textContent = state.showDegrees ? t('hideDeg') : t('showDeg');
    renderActiveTab();
  });

  // Live Voice Call controls (replaces Read Kundali)
  document.getElementById('voiceCallBtn')?.addEventListener('click', () => {
    if (!state.chart) return;
    ensureChartsTabVisible();
    if (voiceAgent.isCallActive()) {
      state.callMinimized = false;
      document.getElementById('callOverlay').hidden = false;
      document.getElementById('callMiniPill').hidden = true;
      return;
    }
    state.callMinimized = false;
    voiceAgent.startCall(state.chart);
  });

  document.getElementById('callMinimizeBtn')?.addEventListener('click', () => {
    if (!voiceAgent.isCallActive()) return;
    state.callMinimized = true;
    document.getElementById('callOverlay').hidden = true;
    document.getElementById('callMiniPill').hidden = false;
  });

  document.getElementById('callExpandBtn')?.addEventListener('click', () => {
    if (!voiceAgent.isCallActive()) return;
    state.callMinimized = false;
    document.getElementById('callOverlay').hidden = false;
    document.getElementById('callMiniPill').hidden = true;
  });

  document.getElementById('callChartChip')?.addEventListener('click', () => {
    state.callMinimized = true;
    document.getElementById('callOverlay').hidden = true;
    document.getElementById('callMiniPill').hidden = false;
    openKundaliPage({ scrollToCharts: true });
  });

  document.getElementById('callMuteMicBtn')?.addEventListener('click', () => {
    voiceAgent.toggleCallMicMute(state.chart);
  });
  document.getElementById('callMiniMuteBtn')?.addEventListener('click', () => {
    voiceAgent.toggleCallMicMute(state.chart);
  });
  document.getElementById('callMuteSpkBtn')?.addEventListener('click', () => {
    voiceAgent.toggleCallSpeakerMute();
  });
  document.getElementById('callSpeakBtn')?.addEventListener('click', () => {
    voiceAgent.interruptAndListen(state.chart);
  });
  document.getElementById('callEndBtn')?.addEventListener('click', () => {
    voiceAgent.endCall();
  });
  document.getElementById('callMiniEndBtn')?.addEventListener('click', () => {
    voiceAgent.endCall();
  });

  document.getElementById('callTypeForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('callTypeInput');
    const q = input?.value.trim();
    if (!q || !state.chart) return;
    voiceAgent.sendInCallText(q, state.chart);
    input.value = '';
  });

  document.getElementById('voiceAskBtn')?.addEventListener('click', () => {
    if (!state.chart) return;
    ensureChartsTabVisible();
    voiceAgent.warmUpThinkingCue();
    voiceAgent.startListening(state.chart);
  });

  document.getElementById('voiceStopBtn')?.addEventListener('click', () => {
    voiceAgent.stop();
  });

  document.getElementById('chatAutoSpeakBtn')?.addEventListener('click', () => {
    state.autoSpeak = !state.autoSpeak;
    localStorage.setItem(STORAGE_KEY_AUTO_SPEAK, state.autoSpeak ? '1' : '0');
    voiceAgent.setAutoSpeak(state.autoSpeak);
    updateAutoSpeakUi();
    showToast(state.autoSpeak
      ? (state.lang === 'hi' ? 'ऑटो लोकल आवाज़ चालू' : 'Auto local voice enabled for chat')
      : (state.lang === 'hi' ? 'ऑटो आवाज़ बंद (▶ सुनें से चलाएँ)' : 'Auto voice off (tap ▶ Listen anytime)'));
  });

  const switchLang = (lang) => {
    applyVoiceLanguage(lang, { resetCard: false });
    voiceAgent.warmUpThinkingCue();
  };
  document.getElementById('voiceLangEn')?.addEventListener('click', () => switchLang('en'));
  document.getElementById('voiceLangHi')?.addEventListener('click', () => switchLang('hi'));
  document.getElementById('callLangEn')?.addEventListener('click', () => switchLang('en'));
  document.getElementById('callLangHi')?.addEventListener('click', () => switchLang('hi'));

  // Talk to Astrologer mode switcher (Chat vs Call)
  document.getElementById('modeChatBtn')?.addEventListener('click', () => switchAstroMode('chat'));
  document.getElementById('modeCallBtn')?.addEventListener('click', () => {
    switchAstroMode('call');
    if (state.chart) updateCallStudioBadge(state.chart);
    refreshVoicePackUi();
  });

  // One-time local voice pack controls
  document.getElementById('vpDownloadBtn')?.addEventListener('click', handleDownloadVoicePack);
  document.getElementById('vpTestBtn')?.addEventListener('click', () => {
    voiceAgent.cancelActiveTurn();
    voiceAgent.unlockAudio();
    const sample = state.voiceLang === 'hi'
      ? 'नमस्ते! मैं पंडित देवेंद्र शर्मा हूँ। आपकी लोकल आवाज़ पूरी तरह तैयार है।'
      : 'Namaste! I am Pandit Devendra Sharma. Your local offline voice is ready.';
    voiceAgent.speakFullWithBestVoice(sample, { chart: state.chart });
  });

  document.getElementById('callVoiceSelect')?.addEventListener('change', (e) => {
    const cfg = getAIConfig();
    const ttsVoice = e.target.value || DEFAULT_TTS_VOICE;
    saveAIConfig({ apiKey: cfg.apiKey, model: cfg.model, ttsVoice });
    populateVoiceSelects();
    showToast(state.lang === 'hi' ? 'आवाज़ बदली गई' : 'Voice updated');
  });

  document.getElementById('voiceTextInput')?.addEventListener('focus', () => {
    voiceAgent.warmUpThinkingCue();
  });

  // Real-time chat composer (works zero-API locally OR streaming Gemini text + local voice)
  document.getElementById('voiceTextForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('voiceTextInput');
    const q = input?.value.trim();
    if (!q || !state.chart) return;
    ensureChartsTabVisible();
    voiceAgent.askText(q, state.chart, {
      isCall: voiceAgent.isCallActive(),
      speak: voiceAgent.isCallActive() || state.autoSpeak,
    });
    input.value = '';
  });

  // Private BYOK AI Settings Modal (stored strictly in localStorage)
  const aiModal = document.getElementById('aiModal');
  const aiKeyInput = document.getElementById('aiKeyInput');
  const aiModelSelect = document.getElementById('aiModelSelect');
  const aiVoiceSelect = document.getElementById('aiVoiceSelect');
  const aiTestStatus = document.getElementById('aiTestStatus');

  if (aiModelSelect) {
    aiModelSelect.innerHTML = GEMINI_MODELS.map(
      (m) => `<option value="${m.id}">${escapeHtml(m.label)}</option>`
    ).join('');
  }
  populateVoiceSelects();

  function setAiTestMsg(msg, ok = true) {
    if (!aiTestStatus) return;
    aiTestStatus.hidden = false;
    aiTestStatus.textContent = msg;
    aiTestStatus.className = `ai-test-status ${ok ? 'is-ok' : 'is-err'}`;
  }

  document.getElementById('aiSettingsBtn')?.addEventListener('click', () => {
    const cfg = getAIConfig();
    if (aiKeyInput) aiKeyInput.value = cfg.apiKey;
    if (aiModelSelect) aiModelSelect.value = cfg.model;
    populateVoiceSelects();
    if (aiTestStatus) aiTestStatus.hidden = true;
    aiModal.hidden = false;
  });

  document.getElementById('closeAiModal')?.addEventListener('click', () => {
    aiModal.hidden = true;
  });
  aiModal?.addEventListener('click', (e) => {
    if (e.target.id === 'aiModal') aiModal.hidden = true;
  });

  document.getElementById('aiTestBtn')?.addEventListener('click', async () => {
    const key = aiKeyInput?.value.trim();
    if (!key) {
      setAiTestMsg('Please paste a Gemini API key first.', false);
      return;
    }
    setAiTestMsg('Testing connection…', true);
    try {
      await testGeminiKey(key);
      setAiTestMsg('Connected! Your key works with the Gemini API.', true);
    } catch (err) {
      setAiTestMsg(`Auth failed: ${err.message}`, false);
    }
  });

  document.getElementById('aiSaveBtn')?.addEventListener('click', () => {
    const key = aiKeyInput?.value.trim() || '';
    const model = aiModelSelect?.value;
    const ttsVoice = aiVoiceSelect?.value || DEFAULT_TTS_VOICE;
    saveAIConfig({ apiKey: key, model, ttsVoice });
    populateVoiceSelects();
    updateAiBadge();
    aiModal.hidden = true;
    voiceAgent.warmUpThinkingCue();
    showToast(key ? `Saved (${model})` : 'Local voice preferences saved');
  });

  document.getElementById('aiClearVoiceBtn')?.addEventListener('click', async () => {
    voiceAgent.stop();
    await clearLocalTtsCache();
    await refreshVoicePackUi();
    setAiTestMsg('Cleared cached local voice pack from browser storage.', true);
    showToast('Cleared cached voice pack');
  });

  document.getElementById('aiClearBtn')?.addEventListener('click', () => {
    clearAIConfig();
    if (aiKeyInput) aiKeyInput.value = '';
    if (aiTestStatus) aiTestStatus.hidden = true;
    updateAiBadge();
    showToast('Removed saved API key from browser');
  });

  document.getElementById('chatClearBtn')?.addEventListener('click', () => {
    if (!voiceAgent.isCallActive()) voiceAgent.stop();
    voiceAgent.resetHistory();
    showToast(state.lang === 'hi' ? 'चैट साफ़ हो गई' : 'Chat cleared');
  });

  // Dedicated Page Navigation (Kundali Home <-> Talk to Astrologer)
  document.getElementById('headerTalkBtn')?.addEventListener('click', () => openAstrologerPage('chat'));
  document.getElementById('heroCallBtn')?.addEventListener('click', () => openAstrologerPage('call'));
  document.getElementById('heroChatBtn')?.addEventListener('click', () => openAstrologerPage('chat'));
  document.getElementById('backToKundaliBtn')?.addEventListener('click', () => openKundaliPage());
  document.getElementById('editBirthFromTalkBtn')?.addEventListener('click', () => openKundaliPage({ focusForm: true }));
  document.getElementById('openFullChartsBtn')?.addEventListener('click', () => openKundaliPage({ scrollToCharts: true }));
  document.getElementById('brandLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    openKundaliPage();
  });
  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#talk') {
      openAstrologerPage(state.astroMode || 'chat', { updateHash: false });
    } else if (state.activePage === 'talk') {
      openKundaliPage({ updateHash: false });
    }
  });

  if (window.location.hash === '#talk') {
    openAstrologerPage('chat', { updateHash: false });
  }

  updateAiBadge();
  refreshVoicePackUi();
  runCalculation(DEFAULT_PROFILE);
}

init();
