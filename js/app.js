/*
 * Kana Keiko — Core Application Logic
 * Copyright (C) 2026 Francisco de los Ríos
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

// ============================================================================
// 1. I18N HELPERS
// ============================================================================
function detectDefaultLang() {
  try {
    const saved = localStorage.getItem('kana_keiko_lang');
    if (saved && KANA_I18N.supported.includes(saved)) return saved;
  } catch (_) {}
  const nav = (navigator.language || 'en').toLowerCase();
  return nav.startsWith('es') ? 'es' : 'en';
}

let currentLang = detectDefaultLang();

function t(key, vars) {
  const dict = KANA_I18N.strings[currentLang] || KANA_I18N.strings.en;
  let str = dict[key] !== undefined ? dict[key] : (KANA_I18N.strings.en[key] || key);
  if (vars) {
    for (const k of Object.keys(vars)) {
      str = str.replaceAll('{' + k + '}', String(vars[k]));
    }
  }
  return str;
}

function loc(val) {
  if (val && typeof val === 'object') {
    return val[currentLang] !== undefined ? val[currentLang] : (val.en || val.es || '');
  }
  return val || '';
}

function applyStaticI18n() {
  document.documentElement.lang = currentLang;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key);
  });
  const btnLang = document.getElementById('btnLang');
  if (btnLang) {
    btnLang.textContent = currentLang.toUpperCase();
    btnLang.title = t('titleLang');
  }
  document.getElementById('scriptSwitcher').title = t('titleScriptSwitcher');
  document.getElementById('btnOpenSubset').title = t('titleSelection');
  document.getElementById('btnToggleMobileSettings').title = t('titleSettings');
  document.getElementById('btnAutoAudio').title = t('titleAutoAudio');
  document.getElementById('btnSfx').title = t('titleSfx');
  document.getElementById('btnTheme').title = t('titleTheme');
  document.getElementById('btnSmartReview').title = t('titleSmartReview');
  updateSyncBadge();
  if (typeof detectJapaneseVoice === 'function') detectJapaneseVoice();
}

// ============================================================================
// 2. STATE & PERSISTENCE (file:// | launcher | api.php | static localStorage)
// ============================================================================
const DEFAULT_HIRAGANA = ['a','i','u','e','o','ka','ki','ku','ke','ko','sa','shi','su','se','so'];
const DEFAULT_KATAKANA = DEFAULT_HIRAGANA.map(id => 'kt_' + id);

const state = {
  script: 'hiragana', // hiragana | katakana | mixed
  mode: 'romaji-table', // romaji-table | kana-table | typing | listen | draw | explore
  selected: new Set(DEFAULT_HIRAGANA),
  selectedKatakana: new Set(DEFAULT_KATAKANA),
  stats: {},
  bestStreak: 0,
  settings: {
    lang: currentLang,
    theme: 'light',
    font: 'sans',
    voiceName: '',
    autoAudio: true,
    sfx: true,
    smartReview: true,
    dimUnselected: true,
    kanaTableStyle: 'table',
    typingSubmode: 'char',
    wordsDifficulty: 'all',
    wordsAutoAdvance: true,
    wordsShowKanji: true,
    listenStyle: 'table',
    listenSlow: false,
    drawGhost: true,
    penOnly: false,
  }
};

const session = {
  streak: 0,
  ok: 0,
  total: 0,
  current: null,
  currentWord: null,
  recentIds: [],
  recentWords: [],
  seenWordKeys: new Set(),
  wrongThisTurn: new Set(),
  answered: false,
  revealedAnswer: false,
  choices: [],
  choices10: [],
  exploreScript: 'hiragana',
  exploreId: 'a',
  modalScript: 'hiragana',
  modalTab: 'basic',
  randomFontForTurn: 'sans',
  pendingTimer: null,
  listenAutoTimer: null,
};

let saveTimer = null;
let lastSyncedAt = 0;
let pendingPayload = null;

function getSelectedSetForScript(sc) {
  return sc === 'katakana' ? state.selectedKatakana : state.selected;
}

function getActiveSelectedIds() {
  if (state.script === 'hiragana') return Array.from(state.selected);
  if (state.script === 'katakana') return Array.from(state.selectedKatakana);
  return [...state.selected, ...state.selectedKatakana];
}

function isIdInActivePool(id) {
  if (state.script === 'hiragana') return state.selected.has(id);
  if (state.script === 'katakana') return state.selectedKatakana.has(id);
  return state.selected.has(id) || state.selectedKatakana.has(id);
}

const IS_FILE_PROTOCOL = location.protocol === 'file:';
const IS_LOCAL_HOST = !IS_FILE_PROTOCOL && (location.hostname === '127.0.0.1' || location.hostname === 'localhost') && location.port !== '';
let syncMode = IS_FILE_PROTOCOL ? 'file' : (IS_LOCAL_HOST ? 'desktop' : 'detecting'); // file | desktop | php | local

function getStateEndpoint() {
  if (syncMode === 'desktop') return '/api/state';
  if (syncMode === 'php') return './api.php';
  return null;
}

function updateSyncBadge() {
  const b = document.getElementById('syncBadge');
  const desc = document.getElementById('syncPopoverDesc');
  if (!b) return;
  b.classList.remove('hidden');
  if (syncMode === 'desktop') {
    b.classList.add('ok');
    b.textContent = t('syncDesktop');
    b.title = t('syncDesktopTitle');
    if (desc) desc.textContent = t('syncDesktopTitle');
  } else if (syncMode === 'php') {
    b.classList.add('ok');
    b.textContent = t('syncServer');
    b.title = t('syncServerTitle');
    if (desc) desc.textContent = t('syncServerTitle');
  } else {
    b.classList.remove('ok');
    b.textContent = t('syncLocal');
    const info = syncMode === 'file' ? t('syncFileTitle') : t('syncLocalTitle');
    b.title = info;
    if (desc) desc.textContent = info;
  }
}

function applyLoadedObject(loaded) {
  if (!loaded || typeof loaded !== 'object') return;
  if (['hiragana','katakana','mixed'].includes(loaded.script)) {
    state.script = loaded.script;
  }
  if (Array.isArray(loaded.selected) && loaded.selected.length > 0) {
    const valid = loaded.selected.filter(id => KANA_BY_ID[id] && KANA_BY_ID[id].script === 'hiragana');
    if (valid.length > 0) state.selected = new Set(valid);
  }
  if (Array.isArray(loaded.selectedKatakana) && loaded.selectedKatakana.length > 0) {
    const validK = loaded.selectedKatakana.filter(id => KANA_BY_ID[id] && KANA_BY_ID[id].script === 'katakana');
    if (validK.length > 0) state.selectedKatakana = new Set(validK);
  }
  if (loaded.stats && typeof loaded.stats === 'object') state.stats = loaded.stats;
  if (typeof loaded.bestStreak === 'number') state.bestStreak = loaded.bestStreak;
  if (loaded.settings && typeof loaded.settings === 'object') {
    Object.assign(state.settings, loaded.settings);
    if (state.settings.lang && KANA_I18N.supported.includes(state.settings.lang)) {
      currentLang = state.settings.lang;
      try { localStorage.setItem('kana_keiko_lang', currentLang); } catch (_) {}
    }
  }
  if (typeof loaded.updatedAt === 'number') lastSyncedAt = loaded.updatedAt;
}

async function fetchRemoteState() {
  if (IS_FILE_PROTOCOL) return null;
  const url = IS_LOCAL_HOST ? '/api/state' : './api.php';
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!IS_LOCAL_HOST && !ct.includes('json') && !res.headers.get('x-kanakeiko-sync')) {
      return null;
    }
    const text = await res.text();
    if (!IS_LOCAL_HOST) syncMode = 'php';
    if (text && text.trim().length > 2) {
      return JSON.parse(text);
    }
    return {};
  } catch (_) {
    return null;
  }
}

async function loadState() {
  let localObj = null;
  try {
    const raw = localStorage.getItem('kana_keiko_state_v1');
    if (raw) localObj = JSON.parse(raw);
  } catch (_) {}

  const remoteObj = await fetchRemoteState();
  if (!IS_FILE_PROTOCOL && !IS_LOCAL_HOST && syncMode !== 'php') syncMode = 'local';
  if (IS_LOCAL_HOST && remoteObj === null) syncMode = 'local';
  updateSyncBadge();

  if (remoteObj && Object.keys(remoteObj).length > 0) {
    const remoteTs = typeof remoteObj.updatedAt === 'number' ? remoteObj.updatedAt : 1;
    const localTs = localObj && typeof localObj.updatedAt === 'number' ? localObj.updatedAt : 0;
    applyLoadedObject(remoteTs >= localTs ? remoteObj : localObj);
    if (localTs > remoteTs) scheduleSave();
  } else if (localObj) {
    applyLoadedObject(localObj);
    if (syncMode === 'php' || syncMode === 'desktop') scheduleSave();
  }

  session.exploreScript = state.script === 'katakana' ? 'katakana' : 'hiragana';
  session.exploreId = session.exploreScript === 'katakana' ? 'kt_a' : 'a';
  applyStaticI18n();
  applyThemeAndFont();
  updateScriptHeaderUI();
}

function buildPayload(force = false) {
  const now = Date.now();
  lastSyncedAt = now;
  state.settings.lang = currentLang;
  const obj = {
    updatedAt: now,
    script: state.script,
    selected: Array.from(state.selected),
    selectedKatakana: Array.from(state.selectedKatakana),
    stats: state.stats,
    bestStreak: state.bestStreak,
    settings: state.settings
  };
  if (force) obj.force = true;
  return JSON.stringify(obj);
}

function flushSaveNow() {
  if (!pendingPayload) return;
  const endpoint = getStateEndpoint();
  const body = pendingPayload;
  pendingPayload = null;
  clearTimeout(saveTimer);
  if (!endpoint) return;
  try {
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true
    }).catch(() => {});
  } catch (_) {}
}

function scheduleSave(force = false) {
  const localPayload = buildPayload(false);
  pendingPayload = force ? JSON.stringify({ ...JSON.parse(localPayload), force: true }) : localPayload;
  try { localStorage.setItem('kana_keiko_state_v1', localPayload); } catch (_) {}

  clearTimeout(saveTimer);
  const endpoint = getStateEndpoint();
  if (!endpoint) { pendingPayload = null; return; }
  saveTimer = setTimeout(() => {
    const body = pendingPayload;
    pendingPayload = null;
    if (!body) return;
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body
    }).catch(() => {});
  }, 350);
}

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') {
    flushSaveNow();
  } else if (document.visibilityState === 'visible' && syncMode === 'php') {
    const remote = await fetchRemoteState();
    if (remote && typeof remote.updatedAt === 'number' && remote.updatedAt > lastSyncedAt) {
      applyLoadedObject(remote);
      applyStaticI18n();
      applyThemeAndFont();
      updateScriptHeaderUI();
      updateStatsBar();
      renderMode();
    }
  }
});

if (IS_LOCAL_HOST) {
  setInterval(() => {
    if (syncMode === 'desktop') fetch('/api/ping', { method: 'POST' }).catch(() => {});
  }, 3000);
  window.addEventListener('pagehide', () => {
    flushSaveNow();
    if (syncMode === 'desktop') {
      try { navigator.sendBeacon('/api/close'); } catch (_) {}
    }
  });
} else {
  window.addEventListener('pagehide', flushSaveNow);
}

// ============================================================================
// 3. AUDIO: NATIVE MP3s + JAPANESE TTS FALLBACK + iOS-SAFE SFX
// ============================================================================
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const VOICE_MP3_MODE = '__mp3__';
let jpVoice = null;
let jpVoicesList = [];
let lastVoiceSelectSig = '';
let speakDelayTimer = null;
let localVoiceName = '';
try { localVoiceName = localStorage.getItem('kana_keiko_voice_local') || ''; } catch (_) {}

function ensurePlaybackAudioSession() {
  if ('audioSession' in navigator) {
    try {
      if (navigator.audioSession.type !== 'playback') {
        navigator.audioSession.type = 'playback';
      }
    } catch (_) {}
  }
}
ensurePlaybackAudioSession();

const KANA_TTS_OVERRIDE = {
  i:  { text: 'イー', rateBoost: 1.12 },
  ha: { text: 'ハー', rateBoost: 1.10 },
  he: { text: 'ヘー', rateBoost: 1.10 },
  wo: { text: 'お',   rateBoost: 1.00 },
  n:  { text: 'んー', rateBoost: 1.05 },
};

function shortVoiceLabel(name) {
  return name
    .replace(/^Microsoft\s+/i, '')
    .replace(/\s+Online\s*\(Natural\)/i, '')
    .replace(/\s*-\s*Japanese.*$/i, '')
    .trim();
}

function detectJapaneseVoice() {
  if ('speechSynthesis' in window) {
    const voices = window.speechSynthesis.getVoices() || [];
    jpVoicesList = voices.filter(v => (v.lang || '').toLowerCase().startsWith('ja'));
  } else {
    jpVoicesList = [];
  }

  jpVoice = null;
  if (localVoiceName !== VOICE_MP3_MODE) {
    const savedRemote = (!IS_IOS && state.settings.voiceName && state.settings.voiceName !== VOICE_MP3_MODE)
      ? state.settings.voiceName
      : '';
    const prefName = localVoiceName || savedRemote;
    if (prefName) {
      jpVoice = jpVoicesList.find(v => v.name === prefName) || null;
    }
    if (!jpVoice) {
      if (IS_IOS) {
        jpVoice = jpVoicesList.find(v => v.localService && /kyoko|hattori|o-ren/i.test(v.name))
          || jpVoicesList.find(v => v.localService)
          || jpVoicesList[0]
          || null;
      } else {
        jpVoice = jpVoicesList.find(v => /nanami|keita|kyoko|hattori|o-ren|natural|enhanced|google/i.test(v.name))
          || jpVoicesList[0]
          || null;
      }
    }
  }

  const sel = document.getElementById('voiceSelect');
  if (sel) {
    sel.classList.remove('hidden');
    sel.title = t('titleVoiceSelect');
    const sig = currentLang + '|' + jpVoicesList.map(v => v.name).join(',');
    if (sig !== lastVoiceSelectSig) {
      lastVoiceSelectSig = sig;
      sel.innerHTML = '';
      jpVoicesList.forEach(v => {
        const opt = document.createElement('option');
        opt.value = v.name;
        opt.textContent = t('voicePrefix') + shortVoiceLabel(v.name);
        sel.appendChild(opt);
      });
      const mp3Opt = document.createElement('option');
      mp3Opt.value = VOICE_MP3_MODE;
      mp3Opt.textContent = t('voiceMp3Option');
      sel.appendChild(mp3Opt);
    }
    sel.value = (localVoiceName === VOICE_MP3_MODE || !jpVoice) ? VOICE_MP3_MODE : jpVoice.name;
  }
}

detectJapaneseVoice();
if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = detectJapaneseVoice;
}

function speakJapanese(text, slow = false, onEnd = null, rateMultiplier = 1.0, onStart = null, onError = null) {
  if (!('speechSynthesis' in window)) return false;
  ensurePlaybackAudioSession();
  detectJapaneseVoice();
  clearTimeout(speakDelayTimer);
  try {
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.volume = 1.0;
    if (jpVoice && (!IS_IOS || jpVoice.localService || localVoiceName)) {
      u.voice = jpVoice;
    }
    u.rate = Math.min(1.3, (slow ? 0.68 : 0.94) * rateMultiplier);
    u.pitch = 1.0;
    u.onstart = () => { if (onStart) onStart(); };
    u.onend = () => { window._activeUtterance = null; if (onEnd) onEnd(); };
    u.onerror = () => { window._activeUtterance = null; if (onError) onError(); if (onEnd) onEnd(); };
    window._activeUtterance = u;
    window.speechSynthesis.speak(u);
    return true;
  } catch (_) {
    return false;
  }
}

let kanaAudioEl = null;
let useNativeMp3 = true;
let wordPlaySeq = 0;

function getKanaAudioEl() {
  if (!kanaAudioEl) {
    kanaAudioEl = new Audio();
    kanaAudioEl.playsInline = true;
    kanaAudioEl.preload = 'auto';
  }
  return kanaAudioEl;
}

function speakKana(item, slow = false, onEnd = null, delayMs = 0) {
  if (!item) return false;
  wordPlaySeq++;
  const run = () => {
    ensurePlaybackAudioSession();
    if (useNativeMp3 && item.baseId) {
      try {
        const el = getKanaAudioEl();
        const url = `./audio/${encodeURIComponent(item.baseId)}.mp3`;
        el.onended = () => { if (onEnd) onEnd(); };
        el.onerror = () => {
          const ov = KANA_TTS_OVERRIDE[item.baseId];
          const baseHira = KANA_BY_ID[item.baseId] ? KANA_BY_ID[item.baseId].k : item.k;
          speakJapanese(ov ? ov.text : baseHira, slow, onEnd, ov ? ov.rateBoost : 1.0);
        };
        el.pause();
        if (!el.src || !el.src.endsWith('/audio/' + encodeURIComponent(item.baseId) + '.mp3')) {
          el.src = url;
        } else {
          el.currentTime = 0;
        }
        el.playbackRate = slow ? 0.72 : 1.0;
        const p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => { if (onEnd) onEnd(); });
        }
        return true;
      } catch (_) {}
    }

    const ov = KANA_TTS_OVERRIDE[item.baseId];
    const baseHira = KANA_BY_ID[item.baseId] ? KANA_BY_ID[item.baseId].k : item.k;
    return speakJapanese(ov ? ov.text : baseHira, slow, onEnd, ov ? ov.rateBoost : 1.0);
  };

  if (delayMs > 0) {
    clearTimeout(speakDelayTimer);
    speakDelayTimer = setTimeout(run, delayMs);
    return true;
  }
  return run();
}

// --- WORD AUDIO ENGINE (native MP3 stitching with Web Audio decode -> HTMLAudio WAV, plus TTS when available) ---
const KANA_GLYPH_TO_BASEID = (() => {
  const map = {};
  for (const item of ALL_KANA) map[item.k] = item.baseId;
  return map;
})();
const VOWEL_TO_BASEID = { a: 'a', i: 'i', u: 'u', e: 'e', o: 'o' };
const syllablePcmCache = new Map();
const syllablePcmPending = new Map();
const wordWavCache = new Map();
let decodeAudioCtx = null;

function getDecodeAudioCtx() {
  if (!decodeAudioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) decodeAudioCtx = new Ctx();
  }
  return decodeAudioCtx;
}

function kanaTextToAudioSteps(text) {
  const steps = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === 'っ' || ch === 'ッ') {
      steps.push({ isPause: true });
      i += 1;
      continue;
    }
    if (ch === 'ー') {
      const prev = steps.length > 0 ? steps[steps.length - 1] : null;
      const prevItem = prev && prev.baseId ? KANA_BY_ID[prev.baseId] : null;
      const vowel = prevItem ? prevItem.r.slice(-1) : null;
      if (vowel && VOWEL_TO_BASEID[vowel]) {
        steps.push({ baseId: VOWEL_TO_BASEID[vowel], isLong: true });
      }
      i += 1;
      continue;
    }
    if (i + 2 <= text.length && KANA_GLYPH_TO_BASEID[text.slice(i, i + 2)]) {
      steps.push({ baseId: KANA_GLYPH_TO_BASEID[text.slice(i, i + 2)], isLong: false });
      i += 2;
      continue;
    }
    if (KANA_GLYPH_TO_BASEID[ch]) {
      steps.push({ baseId: KANA_GLYPH_TO_BASEID[ch], isLong: false });
    }
    i += 1;
  }
  return steps;
}

function wordToAudioSteps(wordOrText) {
  if (!wordOrText) return [];
  if (typeof wordOrText === 'string') return kanaTextToAudioSteps(wordOrText);
  if (Array.isArray(wordOrText.tokens)) {
    return wordOrText.tokens
      .map(tk => {
        const k = KANA_BY_ID[tk.id];
        return k ? { baseId: k.baseId, isLong: !!tk.isLong } : null;
      })
      .filter(Boolean);
  }
  return wordOrText.kanaStr ? kanaTextToAudioSteps(wordOrText.kanaStr) : [];
}

function getWordStepsKey(steps) {
  return steps.map(s => (s.isPause ? '_' : (s.isLong ? s.baseId + '+' : s.baseId))).join('|');
}

function loadSyllablePcm(baseId) {
  if (syllablePcmCache.has(baseId)) return Promise.resolve(syllablePcmCache.get(baseId));
  if (syllablePcmPending.has(baseId)) return syllablePcmPending.get(baseId);
  if (IS_FILE_PROTOCOL) return Promise.resolve(null);

  const ctx = getDecodeAudioCtx();
  if (!ctx) return Promise.resolve(null);

  const p = fetch(`./audio/${encodeURIComponent(baseId)}.mp3`)
    .then(r => (r.ok ? r.arrayBuffer() : null))
    .then(buf => {
      if (!buf) return null;
      return new Promise((resolve, reject) => {
        const dec = ctx.decodeAudioData(buf, resolve, reject);
        if (dec && typeof dec.then === 'function') dec.then(resolve, reject);
      });
    })
    .then(audioBuf => {
      if (!audioBuf) return null;
      const sr = audioBuf.sampleRate;
      const ch = audioBuf.getChannelData(0);
      let maxAbs = 0;
      for (let i = 0; i < ch.length; i++) {
        const a = Math.abs(ch[i]);
        if (a > maxAbs) maxAbs = a;
      }
      const thresh = Math.max(0.016, maxAbs * 0.045);
      let start = 0;
      while (start < ch.length - 1 && Math.abs(ch[start]) < thresh) start++;
      let end = ch.length - 1;
      while (end > start && Math.abs(ch[end]) < thresh) end--;
      const padStart = Math.round(sr * 0.010);
      const padEnd = Math.round(sr * 0.020);
      start = Math.max(0, start - padStart);
      end = Math.min(ch.length - 1, end + padEnd);
      const len = Math.max(1, end - start + 1);
      const pcm = new Float32Array(len);
      pcm.set(ch.subarray(start, end + 1));

      const fadeN = Math.min(Math.round(sr * 0.008), Math.floor(len / 4));
      for (let i = 0; i < fadeN; i++) {
        const g = i / fadeN;
        pcm[i] *= g;
        pcm[len - 1 - i] *= g;
      }
      const entry = { pcm, sr };
      syllablePcmCache.set(baseId, entry);
      syllablePcmPending.delete(baseId);
      return entry;
    })
    .catch(() => {
      syllablePcmPending.delete(baseId);
      return null;
    });

  syllablePcmPending.set(baseId, p);
  return p;
}

function encodePcmToWavBlobUrl(pcm, sr) {
  const n = pcm.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + n * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const c = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(44 + i * 2, Math.round(c * 32767), true);
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

async function buildStitchedWordWavUrl(steps) {
  if (!steps || steps.length === 0) return null;
  const key = getWordStepsKey(steps);
  if (wordWavCache.has(key)) return wordWavCache.get(key);

  const uniqueIds = [...new Set(steps.filter(s => s.baseId).map(s => s.baseId))];
  const loaded = await Promise.all(uniqueIds.map(id => loadSyllablePcm(id)));
  if (loaded.some(x => !x)) return null;

  const firstValid = loaded.find(Boolean);
  const sr = firstValid.sr;
  const segs = [];
  for (const s of steps) {
    if (s.isPause) {
      segs.push({ pause: Math.round(sr * 0.085) });
    } else if (s.baseId) {
      const entry = syllablePcmCache.get(s.baseId);
      if (!entry) return null;
      segs.push({ pcm: entry.pcm, isLong: !!s.isLong });
    }
  }
  if (segs.length === 0) return null;

  const normalOverlap = Math.round(sr * 0.028);
  const longOverlap = Math.round(sr * 0.045);
  let totalLen = 0;
  const offsets = [];
  let cursor = 0;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (seg.pause) {
      cursor += seg.pause;
      offsets.push(-1);
    } else {
      if (i > 0 && !segs[i - 1].pause) {
        const ov = Math.min(seg.isLong ? longOverlap : normalOverlap, Math.floor(seg.pcm.length / 3), Math.floor(segs[i - 1].pcm.length / 3));
        cursor = Math.max(0, cursor - ov);
      }
      offsets.push(cursor);
      cursor += seg.pcm.length;
    }
    if (cursor > totalLen) totalLen = cursor;
  }

  const out = new Float32Array(totalLen + Math.round(sr * 0.02));
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (seg.pause) continue;
    const off = offsets[i];
    const gain = seg.isLong ? 0.85 : 1.0;
    const pcm = seg.pcm;
    for (let j = 0; j < pcm.length; j++) {
      out[off + j] += pcm[j] * gain;
    }
  }

  const url = encodePcmToWavBlobUrl(out, sr);
  if (wordWavCache.size >= 120) {
    const oldestKey = wordWavCache.keys().next().value;
    const oldestUrl = wordWavCache.get(oldestKey);
    wordWavCache.delete(oldestKey);
    try { URL.revokeObjectURL(oldestUrl); } catch (_) {}
  }
  wordWavCache.set(key, url);
  return url;
}

function prefetchWordAudio(wordOrText) {
  if (!useNativeMp3 || IS_FILE_PROTOCOL) return;
  const steps = wordToAudioSteps(wordOrText);
  if (steps.length > 0) buildStitchedWordWavUrl(steps).catch(() => {});
}

function playSequentialMp3Fallback(steps, seqId) {
  const playable = steps.filter(s => s.baseId);
  if (playable.length === 0) return;
  let idx = 0;
  const next = () => {
    if (seqId !== wordPlaySeq || idx >= playable.length) return;
    const st = playable[idx++];
    const el = getKanaAudioEl();
    el.pause();
    el.src = `./audio/${encodeURIComponent(st.baseId)}.mp3`;
    el.playbackRate = st.isLong ? 1.05 : 1.25;
    el.onended = next;
    el.onerror = next;
    const p = el.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  };
  next();
}

function playWordAudioUrl(url, seqId) {
  if (seqId !== wordPlaySeq || !url) return;
  ensurePlaybackAudioSession();
  const el = getKanaAudioEl();
  el.pause();
  el.onended = null;
  el.onerror = null;
  el.src = url;
  el.playbackRate = 1.0;
  const p = el.play();
  if (p && typeof p.catch === 'function') p.catch(() => {});
}

function playWordFromMp3(steps, seqId) {
  if (!steps || steps.length === 0) return;
  const key = getWordStepsKey(steps);
  if (wordWavCache.has(key)) {
    playWordAudioUrl(wordWavCache.get(key), seqId);
    return;
  }
  buildStitchedWordWavUrl(steps).then(url => {
    if (seqId !== wordPlaySeq) return;
    if (url) playWordAudioUrl(url, seqId);
    else playSequentialMp3Fallback(steps, seqId);
  });
}

function speakWord(wordOrText) {
  const text = typeof wordOrText === 'string' ? wordOrText : (wordOrText && wordOrText.kanaStr ? wordOrText.kanaStr : '');
  const steps = wordToAudioSteps(wordOrText);
  const seqId = ++wordPlaySeq;
  ensurePlaybackAudioSession();
  detectJapaneseVoice();

  // Use bundled native MP3 audio directly if selected by user or when no Japanese TTS voice is available
  if (localVoiceName === VOICE_MP3_MODE || !('speechSynthesis' in window) || jpVoicesList.length === 0) {
    playWordFromMp3(steps, seqId);
    return;
  }

  // Try ja-JP TTS first (e.g. Kyoko on iOS/macOS, Nanami/Haruka on Windows), with automatic MP3 fallback if silent/blocked
  let started = false;
  let fellBack = false;
  const fallback = () => {
    if (started || fellBack || seqId !== wordPlaySeq) return;
    fellBack = true;
    try { window.speechSynthesis.cancel(); } catch (_) {}
    playWordFromMp3(steps, seqId);
  };
  const watchdog = setTimeout(fallback, IS_IOS ? 750 : 450);
  const ok = speakJapanese(
    text,
    false,
    null,
    1.0,
    () => { started = true; clearTimeout(watchdog); },
    () => { clearTimeout(watchdog); fallback(); }
  );
  if (!ok) {
    clearTimeout(watchdog);
    fallback();
  }
}

function buildChimeWavUri(type) {
  const sr = 22050;
  const dur = type === 'ok' ? 0.28 : 0.20;
  const n = Math.floor(sr * dur);
  const buf = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + n * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, n * 2, true);

  for (let i = 0; i < n; i++) {
    const tSec = i / sr;
    let sample = 0;
    if (type === 'ok') {
      const e1 = Math.exp(-tSec * 14) * Math.min(1, tSec / 0.01);
      sample += Math.sin(2 * Math.PI * 587.33 * tSec) * e1 * 0.26;
      if (tSec >= 0.065) {
        const t2 = tSec - 0.065;
        const e2 = Math.exp(-t2 * 13) * Math.min(1, t2 / 0.01);
        sample += Math.sin(2 * Math.PI * 880 * t2) * e2 * 0.28;
      }
    } else {
      const f = 210 - (55 * tSec / dur);
      const env = Math.exp(-tSec * 15) * Math.min(1, tSec / 0.01);
      sample = Math.sin(2 * Math.PI * f * tSec) * env * 0.30;
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'data:audio/wav;base64,' + btoa(bin);
}

let iosAudioOk = null;
let iosAudioErr = null;
function initIosHtmlAudio() {
  if (iosAudioOk) return;
  try {
    iosAudioOk = new Audio(buildChimeWavUri('ok'));
    iosAudioErr = new Audio(buildChimeWavUri('err'));
    iosAudioOk.playsInline = true;
    iosAudioErr.playsInline = true;
  } catch (_) {}
}

let audioCtx = null;
function getAudioCtx() {
  ensurePlaybackAudioSession();
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function playSfx(type) {
  if (!state.settings.sfx) return;
  ensurePlaybackAudioSession();

  if (IS_IOS) {
    initIosHtmlAudio();
    const el = type === 'ok' ? iosAudioOk : iosAudioErr;
    if (el) {
      try {
        el.currentTime = 0;
        el.play().catch(() => {});
        return;
      } catch (_) {}
    }
  }

  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  if (type === 'ok') {
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.22);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.24);
    });
  } else if (type === 'err') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(155, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }
}

// ============================================================================
// 4. ADAPTIVE SELECTION & MASTERY TRACKING
// ============================================================================
function getKanaStat(id) {
  if (!state.stats[id]) {
    state.stats[id] = { ok: 0, bad: 0, streak: 0, mastery: 0, lastSeen: 0 };
  }
  return state.stats[id];
}

function recordResult(id, isCorrect) {
  const st = getKanaStat(id);
  st.lastSeen = Date.now();
  session.total++;
  if (isCorrect) {
    st.ok++;
    st.streak++;
    const gain = st.mastery < 50 ? 22 : (st.mastery < 80 ? 15 : 10);
    st.mastery = Math.min(100, st.mastery + gain);
    session.ok++;
    session.streak++;
    if (session.streak > state.bestStreak) state.bestStreak = session.streak;
  } else {
    st.bad++;
    st.streak = 0;
    st.mastery = Math.max(0, st.mastery - 25);
    session.streak = 0;
  }
  updateStatsBar();
  scheduleSave();
}

function pickNextKana() {
  const pool = getActiveSelectedIds().map(id => KANA_BY_ID[id]).filter(Boolean);
  if (pool.length === 0) return HIRAGANA_DATA[0];
  if (pool.length === 1) return pool[0];

  let chosen;
  if (state.settings.smartReview) {
    // Adaptive cooldown: mastered characters wait longer before repeating, while weak ones can return sooner
    const avoidDom = Math.min(Math.floor(pool.length * 0.45), 11);
    const avoidWeak = Math.min(Math.floor(pool.length / 3), 4);
    const recentDomSet = new Set(avoidDom > 0 ? session.recentIds.slice(-avoidDom) : []);
    const recentWeakSet = new Set(avoidWeak > 0 ? session.recentIds.slice(-avoidWeak) : []);

    let candidates = pool.filter(k => {
      const st = getKanaStat(k.id);
      return st.mastery < 60 ? !recentWeakSet.has(k.id) : !recentDomSet.has(k.id);
    });
    if (candidates.length === 0) {
      candidates = pool.filter(k => !recentWeakSet.has(k.id));
    }
    if (candidates.length === 0) candidates = pool;

    // Recency rank across the active pool using lastSeen (random tie-break for unseen characters)
    const ranked = pool
      .map(k => ({ id: k.id, seen: getKanaStat(k.id).lastSeen || 0, tie: Math.random() }))
      .sort((a, b) => (a.seen - b.seen) || (a.tie - b.tie));
    const denom = Math.max(1, pool.length - 1);
    const stalenessRank = {};
    ranked.forEach((entry, idx) => {
      stalenessRank[entry.id] = 1 - (idx / denom); // 1.0 = oldest / unseen, 0.0 = most recent
    });

    const weights = candidates.map(k => {
      const st = getKanaStat(k.id);
      const base = Math.max(12, 115 - st.mastery);
      const errBoost = st.bad > st.ok ? 35 : 0;
      const unseenBoost = (st.ok + st.bad === 0) ? 20 : 0;
      const rank = stalenessRank[k.id] ?? 0.5;
      const stalenessFactor = 0.15 + 3.85 * (rank * rank * rank);
      return (base + errBoost + unseenBoost) * stalenessFactor;
    });
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    chosen = candidates[candidates.length - 1];
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) { chosen = candidates[i]; break; }
    }
  } else {
    const avoidCount = Math.min(Math.floor(pool.length / 3), 5);
    const recentSet = new Set(avoidCount > 0 ? session.recentIds.slice(-avoidCount) : []);
    let candidates = pool.filter(k => !recentSet.has(k.id));
    if (candidates.length === 0) candidates = pool;
    chosen = candidates[Math.floor(Math.random() * candidates.length)];
  }

  session.recentIds.push(chosen.id);
  if (session.recentIds.length > 30) session.recentIds.shift();
  session.randomFontForTurn = Math.random() < 0.5 ? 'sans' : 'serif';
  return chosen;
}

function wordMatchesDifficulty(word, diff) {
  const len = word.ids.length;
  if (diff === 'easy') return len <= 2;
  if (diff === 'medium') return len === 3;
  if (diff === 'hard') return len >= 4;
  return true;
}

function getWordKey(word) {
  return word.script + ':' + word.ids.join(',') + (word.longAfter ? ':' + word.longAfter.join(',') : '');
}

function getAvailableWords(diff = 'all') {
  const list = [];
  if (state.script === 'hiragana' || state.script === 'mixed') {
    for (const w of HIRAGANA_WORDS) {
      if (w.ids.every(id => state.selected.has(id)) && wordMatchesDifficulty(w, diff)) list.push(w);
    }
  }
  if (state.script === 'katakana' || state.script === 'mixed') {
    for (const w of KATAKANA_WORDS) {
      if (getRequiredWordKanaIds(w).every(id => state.selectedKatakana.has(id)) && wordMatchesDifficulty(w, diff)) list.push(w);
    }
  }
  return list;
}

function pickNextWord() {
  const diff = state.settings.wordsDifficulty || 'all';
  const words = getAvailableWords(diff);
  if (words.length === 0) return null;

  const curKey = session.currentWord ? getWordKey(session.currentWord) : null;

  // Shuffle-bag per session: prefer words not yet seen in this session
  let candidates = words.filter(w => !session.seenWordKeys.has(getWordKey(w)));
  if (candidates.length === 0) {
    // Full deck completed for this pool: clear these keys and start a fresh round
    for (const w of words) session.seenWordKeys.delete(getWordKey(w));
    const avoidCount = Math.min(Math.floor(words.length * 0.4), 12);
    const recentSet = new Set(avoidCount > 0 ? session.recentWords.slice(-avoidCount) : []);
    if (curKey) recentSet.add(curKey);
    candidates = words.filter(w => !recentSet.has(getWordKey(w)));
    if (candidates.length === 0 && words.length > 1 && curKey) {
      candidates = words.filter(w => getWordKey(w) !== curKey);
    }
    if (candidates.length === 0) candidates = words;
  } else if (curKey && candidates.length > 1) {
    candidates = candidates.filter(w => getWordKey(w) !== curKey);
  }

  let chosen;
  if (state.settings.smartReview && candidates.length > 1) {
    // Rank active kanas by lastSeen so words containing stale or weak kanas surface first
    const activeIds = getActiveSelectedIds();
    const ranked = activeIds
      .map(id => ({ id, seen: getKanaStat(id).lastSeen || 0, tie: Math.random() }))
      .sort((a, b) => (a.seen - b.seen) || (a.tie - b.tie));
    const denom = Math.max(1, ranked.length - 1);
    const stalenessRank = {};
    ranked.forEach((entry, idx) => {
      stalenessRank[entry.id] = 1 - (idx / denom); // 1.0 = oldest / unseen, 0.0 = most recent
    });

    const weights = candidates.map(w => {
      const reqIds = getRequiredWordKanaIds(w);
      let minMastery = 100;
      let sumMastery = 0;
      let maxStale = 0;
      let hasErr = false;
      let hasUnseen = false;
      for (const id of reqIds) {
        const st = getKanaStat(id);
        if (st.mastery < minMastery) minMastery = st.mastery;
        sumMastery += st.mastery;
        const rk = stalenessRank[id] ?? 0.5;
        if (rk > maxStale) maxStale = rk;
        if (st.bad > st.ok) hasErr = true;
        if (st.ok + st.bad === 0) hasUnseen = true;
      }
      const avgMastery = reqIds.length > 0 ? (sumMastery / reqIds.length) : 100;
      const blendedMastery = 0.75 * minMastery + 0.25 * avgMastery;
      const base = Math.max(12, 115 - blendedMastery);
      const errBoost = hasErr ? 30 : 0;
      const unseenBoost = hasUnseen ? 20 : 0;
      const stalenessFactor = 0.30 + 2.20 * (maxStale * maxStale);
      return (base + errBoost + unseenBoost) * stalenessFactor;
    });

    const sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    chosen = candidates[candidates.length - 1];
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) { chosen = candidates[i]; break; }
    }
  } else {
    chosen = candidates[Math.floor(Math.random() * candidates.length)];
  }

  const chosenKey = getWordKey(chosen);
  session.seenWordKeys.add(chosenKey);
  session.recentWords.push(chosenKey);
  if (session.recentWords.length > 30) session.recentWords.shift();
  session.randomFontForTurn = Math.random() < 0.5 ? 'sans' : 'serif';

  const tokens = buildWordTokens(chosen);
  return {
    ...chosen,
    tokens,
    kanaStr: tokens.map(tk => tk.display).join(''),
    romajiStr: tokens.map(tk => tk.romaji).join('')
  };
}

function getActiveFontFamily() {
  if (state.settings.font === 'serif') return 'var(--font-kana-serif)';
  if (state.settings.font === 'random') {
    return session.randomFontForTurn === 'serif' ? 'var(--font-kana-serif)' : 'var(--font-kana-sans)';
  }
  return 'var(--font-kana-sans)';
}

// ============================================================================
// 5. UI HELPERS & HEADER UPDATES
// ============================================================================
function updateScriptHeaderUI() {
  const hanko = document.getElementById('brandHanko');
  const sub = document.getElementById('brandSub');
  const pill = document.getElementById('btnOpenSubset');

  hanko.classList.remove('is-katakana', 'is-mixed');
  pill.classList.remove('is-katakana');

  if (state.script === 'hiragana') {
    hanko.textContent = 'あ';
    sub.textContent = 'ひらがな稽古';
  } else if (state.script === 'katakana') {
    hanko.textContent = 'ア';
    hanko.classList.add('is-katakana');
    pill.classList.add('is-katakana');
    sub.textContent = 'カタカナ稽古';
  } else {
    hanko.textContent = '仮';
    hanko.classList.add('is-mixed');
    sub.textContent = 'ひらがな・カタカナ';
  }

  document.querySelectorAll('#scriptSwitcher .script-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.script === state.script);
  });
}

function applyThemeAndFont() {
  document.documentElement.setAttribute('data-theme', state.settings.theme);
  const metaTheme = document.getElementById('metaThemeColor');
  if (metaTheme) metaTheme.setAttribute('content', state.settings.theme === 'dark' ? '#131518' : '#F6F2EA');
  document.getElementById('btnTheme').textContent = state.settings.theme === 'dark' ? '☀️' : '🌙';
  document.getElementById('fontSelect').value = state.settings.font;
  document.getElementById('btnAutoAudio').classList.toggle('active', state.settings.autoAudio);
  document.getElementById('btnAutoAudio').textContent = state.settings.autoAudio ? '🔊' : '🔇';
  document.getElementById('btnSfx').classList.toggle('active', state.settings.sfx);
  document.getElementById('btnSfx').textContent = state.settings.sfx ? '🔔' : '🔕';
  const smartBtn = document.getElementById('btnSmartReview');
  smartBtn.classList.toggle('on', state.settings.smartReview);
  smartBtn.textContent = state.settings.smartReview ? t('smartReviewOn') : t('smartReviewOff');
  document.documentElement.style.setProperty(
    '--font-kana',
    state.settings.font === 'serif' ? 'var(--font-kana-serif)' : 'var(--font-kana-sans)'
  );
}

function updateStatsBar() {
  const activeIds = getActiveSelectedIds();
  const totalPossible = state.script === 'mixed' ? ALL_KANA.length : HIRAGANA_DATA.length;
  document.getElementById('subsetCountBadge').textContent = `${activeIds.length} / ${totalPossible}`;
  document.getElementById('statStreak').textContent = session.streak;
  document.getElementById('statBest').textContent = state.bestStreak;
  const pct = session.total > 0 ? Math.round((session.ok / session.total) * 100) : 0;
  document.getElementById('statSession').textContent = `${pct}% (${session.ok}/${session.total})`;
  let mastered = 0;
  for (const id of activeIds) {
    if (getKanaStat(id).mastery >= 80) mastered++;
  }
  document.getElementById('statMastered').textContent = `${mastered} / ${activeIds.length}`;
}

function getMasteryInfo(id) {
  const st = getKanaStat(id);
  if (st.ok + st.bad === 0) return { label: t('masteryNew'), cls: '' };
  if (st.mastery >= 80) return { label: t('masteryMastered', { p: st.mastery }), cls: 'mastered' };
  return { label: t('masteryLearning', { p: st.mastery }), cls: 'learning' };
}

function getCategoriesForIds(ids) {
  let hasBasic = false, hasDakuten = false, hasYoon = false;
  for (const id of ids) {
    const k = KANA_BY_ID[id];
    if (!k) continue;
    if (k.cat === 'basic') hasBasic = true;
    else if (k.cat === 'dakuten') hasDakuten = true;
    else if (k.cat === 'yoon') hasYoon = true;
  }
  return { hasBasic, hasDakuten, hasYoon };
}

function scriptTagHtml(sc) {
  return sc === 'katakana'
    ? '<span class="script-tag katakana">Katakana</span>'
    : '<span class="script-tag hiragana">Hiragana</span>';
}

// ============================================================================
// 6. SHARED TABLE BUILDER (Romaji Table OR Hiragana/Katakana Table)
// ============================================================================
function buildInteractiveTables({ face, tableScript, onPick }) {
  const dataList = getKanaList(tableScript);
  const activeIds = (face === 'romaji' && state.script === 'mixed')
    ? getActiveSelectedIds()
    : Array.from(getSelectedSetForScript(tableScript));
  const { hasBasic, hasDakuten, hasYoon } = getCategoriesForIds(activeIds);
  const showBasic = hasBasic || (!hasDakuten && !hasYoon);

  const activeBaseSet = new Set(activeIds.map(id => KANA_BY_ID[id]?.baseId).filter(Boolean));
  const scriptLabel = face === 'kana' ? (tableScript === 'katakana' ? 'Katakana' : 'Hiragana') : 'Romaji';

  const wrapper = document.createElement('div');
  const layoutClasses = ['tables-layout'];
  if (showBasic) layoutClasses.push('has-basic');
  if (hasDakuten) layoutClasses.push('has-dakuten');
  if (hasYoon) layoutClasses.push('has-yoon');
  wrapper.className = layoutClasses.join(' ');

  if (showBasic) {
    const p = create5ColTable(t('tblBasic', { s: scriptLabel }), ROW_DEFS.basic, 'basic', dataList, activeBaseSet, face, onPick);
    p.classList.add('panel-basic');
    wrapper.appendChild(p);
  }
  if (hasDakuten) {
    const p = create5ColTable(t('tblDakuten', { s: scriptLabel }), ROW_DEFS.dakuten, 'dakuten', dataList, activeBaseSet, face, onPick);
    p.classList.add('panel-dakuten');
    wrapper.appendChild(p);
  }
  if (hasYoon) {
    const p = createYoonTable(t('tblYoon', { s: scriptLabel }), ROW_DEFS.yoon, dataList, activeBaseSet, face, onPick);
    p.classList.add('panel-yoon');
    wrapper.appendChild(p);
  }
  return wrapper;
}

function create5ColTable(title, rows, cat, dataList, activeBaseSet, face, onPick) {
  const panel = document.createElement('div');
  panel.className = 'table-panel';

  const head = document.createElement('div');
  head.className = 'table-panel-header';
  head.innerHTML = `<span class="table-panel-title">${title}</span>`;
  panel.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'kana-grid-5';
  grid.innerHTML = `<div></div><div class="col-hdr">A</div><div class="col-hdr">I</div><div class="col-hdr">U</div><div class="col-hdr">E</div><div class="col-hdr">O</div>`;

  for (const rdef of rows) {
    const items = dataList.filter(x => x.cat === cat && x.row === rdef.row);
    const rh = document.createElement('div');
    rh.className = 'row-hdr';
    rh.textContent = rdef.hdr;
    grid.appendChild(rh);

    for (let col = 0; col < 5; col++) {
      const item = items.find(x => x.col === col);
      if (!item) {
        const empty = document.createElement('div');
        empty.className = 'cell-empty';
        grid.appendChild(empty);
      } else {
        grid.appendChild(createPhonemeButton(item, activeBaseSet.has(item.baseId), face, onPick));
      }
    }
  }
  panel.appendChild(grid);
  return panel;
}

function createYoonTable(title, rows, dataList, activeBaseSet, face, onPick) {
  const panel = document.createElement('div');
  panel.className = 'table-panel';

  const head = document.createElement('div');
  head.className = 'table-panel-header';
  head.innerHTML = `<span class="table-panel-title">${title}</span>`;
  panel.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'kana-grid-3';

  for (const rdef of rows) {
    const items = dataList.filter(x => x.cat === 'yoon' && x.row === rdef.row);
    const box = document.createElement('div');
    box.className = 'yoon-row-box';
    const rh = document.createElement('div');
    rh.className = 'row-hdr';
    rh.textContent = rdef.hdr;
    box.appendChild(rh);

    for (let col = 0; col < 3; col++) {
      const item = items.find(x => x.col === col);
      if (item) box.appendChild(createPhonemeButton(item, activeBaseSet.has(item.baseId), face, onPick));
    }
    grid.appendChild(box);
  }
  panel.appendChild(grid);
  return panel;
}

function createPhonemeButton(item, inSub, face, onPick) {
  const btn = document.createElement('button');
  btn.className = 'phoneme-btn';
  btn.dataset.id = item.id;
  btn.dataset.baseId = item.baseId;
  if (face === 'kana') {
    btn.classList.add('kana-face');
    if (item.cat === 'yoon') btn.classList.add('yoon-face');
    btn.style.fontFamily = getActiveFontFamily();
    btn.textContent = item.k;
  } else {
    const label = item.disp || item.r;
    if (item.sub) {
      btn.innerHTML = `<span>${label}</span><span class="sub-alt">(${item.sub})</span>`;
    } else {
      btn.textContent = label;
    }
  }

  if (state.settings.dimUnselected && !inSub) {
    btn.classList.add('out-of-subset');
  } else if (inSub) {
    btn.classList.add('in-subset-highlight');
  }

  btn.addEventListener('click', () => onPick(item, btn));
  return btn;
}

function buildChoices(target, count) {
  const sameScriptSet = getSelectedSetForScript(target.script);
  const pool = Array.from(sameScriptSet).map(id => KANA_BY_ID[id]).filter(x => x && x.id !== target.id);
  const fallback = getKanaList(target.script).filter(x => x.id !== target.id && !sameScriptSet.has(x.id));
  const combined = [...shuffle(pool), ...shuffle(fallback)].slice(0, count - 1);
  return shuffle([target, ...combined]);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ============================================================================
// 7. MODE RENDERERS
// ============================================================================
function startTurn(keepCurrent = false) {
  clearTimeout(session.pendingTimer);
  clearTimeout(session.listenAutoTimer);
  session.wrongThisTurn.clear();
  session.answered = false;
  session.revealedAnswer = false;

  if (state.mode !== 'explore') {
    if (!keepCurrent || !session.current || !isIdInActivePool(session.current.id)) {
      session.current = pickNextKana();
    }
    session.choices = buildChoices(session.current, 4);
    session.choices10 = buildChoices(session.current, 10);
  }
  renderMode();
}

function renderMode() {
  clearTimeout(session.listenAutoTimer);
  const main = document.getElementById('mainContainer');
  const statsBar = document.getElementById('statsBar');
  statsBar.classList.toggle('hidden', state.mode === 'explore');
  main.innerHTML = '';

  if (state.mode === 'romaji-table') renderRomajiTableMode(main);
  else if (state.mode === 'kana-table') renderKanaTableMode(main);
  else if (state.mode === 'typing') renderTypingMode(main);
  else if (state.mode === 'listen') renderListenMode(main);
  else if (state.mode === 'draw') renderDrawMode(main);
  else if (state.mode === 'explore') renderExploreMode(main);
}

// --- MODE 1: KANA -> ROMAJI TABLE ---
function renderRomajiTableMode(main) {
  const item = session.current;
  const mi = getMasteryInfo(item.id);
  const tableScript = item.script;

  const promptHtml = document.createElement('section');
  promptHtml.className = 'prompt-section';
  promptHtml.innerHTML = `
    <div class="kana-card paper-grid script-${item.script}" id="promptCard">
      <span class="card-group-tag">${scriptTagHtml(item.script)}</span>
      <span class="mastery-badge ${mi.cls}">${mi.label}</span>
      <div class="kana-glyph ${item.cat === 'yoon' ? 'yoon' : ''}" style="font-family:${getActiveFontFamily()}">${item.k}</div>
    </div>
    <div class="prompt-side">
      <div class="prompt-actions">
        <button class="btn" id="btnSpeakPrompt">${t('btnListen')}</button>
        <button class="btn" id="btnHintPrompt">${t('btnHint')}</button>
        <button class="btn" id="btnRevealPrompt">${t('btnReveal')}</button>
        <button class="btn" id="btnSkipPrompt">${t('btnSkip')}</button>
      </div>
      <div class="feedback-box" id="feedbackBox">
        <div class="feedback-title">${t('romajiPromptTitle')}</div>
        <div class="feedback-sub">${t('romajiPromptSub')}</div>
      </div>
    </div>
  `;
  main.appendChild(promptHtml);

  const toolbar = document.createElement('div');
  toolbar.className = 'table-toolbar';
  toolbar.innerHTML = `
    <div class="table-hint">${t('romajiTableHint')}</div>
    <div class="table-controls">
      <button class="toggle-chip ${state.settings.dimUnselected ? 'on' : ''}" id="btnToggleDim">
        ${state.settings.dimUnselected ? t('dimOn') : t('dimOff')}
      </button>
    </div>
  `;
  main.appendChild(toolbar);

  const onPick = (picked, btnEl) => {
    if (session.answered) return;
    const card = document.getElementById('promptCard');
    const fb = document.getElementById('feedbackBox');

    if (picked.baseId === item.baseId) {
      session.answered = true;
      const firstTry = session.wrongThisTurn.size === 0 && !session.revealedAnswer;
      if (firstTry) recordResult(item.id, true);
      playSfx('ok');
      if (state.settings.autoAudio) speakKana(item);

      btnEl.classList.remove('state-reveal');
      btnEl.classList.add('state-correct');
      card.classList.remove('flash-wrong');
      card.classList.add('flash-correct');
      fb.className = 'feedback-box ok';
      fb.innerHTML = `
        <div class="feedback-title">${t('romajiOk', { k: item.k, r: item.r, sub: item.sub ? ` (${item.sub})` : '' })}</div>
        <div class="feedback-sub">${t('romajiExample', { ex: loc(item.ex) })}</div>
      `;
      session.pendingTimer = setTimeout(() => startTurn(), 820);
    } else {
      if (session.wrongThisTurn.has(picked.baseId)) return;
      session.wrongThisTurn.add(picked.baseId);
      if (session.wrongThisTurn.size === 1 && !session.revealedAnswer) recordResult(item.id, false);
      playSfx('err');
      btnEl.classList.add('state-wrong');
      card.classList.remove('flash-wrong');
      void card.offsetWidth;
      card.classList.add('flash-wrong');
      fb.className = 'feedback-box err';
      fb.innerHTML = `
        <div class="feedback-title">${t('romajiWrong', { r: picked.r, k: picked.k })}</div>
        <div class="feedback-sub">${t('romajiHintSub', { m: loc(item.mnem) })}</div>
      `;
      if (session.wrongThisTurn.size >= 2) {
        const rightBtn = main.querySelector(`.phoneme-btn[data-base-id="${item.baseId}"]`);
        if (rightBtn) rightBtn.classList.add('state-reveal');
      }
    }
  };

  main.appendChild(buildInteractiveTables({ face: 'romaji', tableScript, onPick }));

  document.getElementById('btnSpeakPrompt').onclick = () => speakKana(item);
  document.getElementById('btnHintPrompt').onclick = () => {
    const fb = document.getElementById('feedbackBox');
    fb.className = 'feedback-box hint';
    fb.innerHTML = `<div class="feedback-title">${t('romajiHintTitle')}</div><div class="feedback-sub">${loc(item.mnem)}</div>`;
  };
  document.getElementById('btnRevealPrompt').onclick = () => {
    if (session.answered) return;
    if (!session.revealedAnswer && session.wrongThisTurn.size === 0) recordResult(item.id, false);
    session.revealedAnswer = true;
    const rightBtn = main.querySelector(`.phoneme-btn[data-base-id="${item.baseId}"]`);
    if (rightBtn) rightBtn.classList.add('state-reveal');
    const fb = document.getElementById('feedbackBox');
    fb.className = 'feedback-box hint';
    fb.innerHTML = `
      <div class="feedback-title">${t('romajiRevealTitle', { k: item.k, r: item.r, sub: item.sub ? ` (${item.sub})` : '' })}</div>
      <div class="feedback-sub">${loc(item.mnem)} · ${loc(item.ex)}</div>
    `;
    speakKana(item);
  };
  document.getElementById('btnSkipPrompt').onclick = () => startTurn();
  document.getElementById('btnToggleDim').onclick = () => {
    state.settings.dimUnselected = !state.settings.dimUnselected;
    scheduleSave();
    renderMode();
  };
}

// --- MODE 2: ROMAJI -> KANA TABLE (Table / 4 / 10 choices) ---
function renderKanaTableMode(main) {
  const item = session.current;
  const mi = getMasteryInfo(item.id);
  const displayRomaji = item.sub ? `${item.r} (${item.sub})` : item.r;
  const scName = item.script === 'katakana' ? 'Katakana' : 'Hiragana';

  const promptHtml = document.createElement('section');
  promptHtml.className = 'prompt-section';
  promptHtml.innerHTML = `
    <div class="kana-card script-${item.script}" id="promptCard">
      <span class="card-group-tag">${scriptTagHtml(item.script)}</span>
      <span class="mastery-badge ${mi.cls}">${mi.label}</span>
      <div class="kana-glyph romaji-prompt">${displayRomaji}</div>
    </div>
    <div class="prompt-side">
      <div class="prompt-actions">
        <button class="btn" id="btnSpeakPrompt">${t('btnListen')}</button>
        <button class="btn" id="btnHintPrompt">${t('btnHint')}</button>
        <button class="btn" id="btnRevealPrompt">${t('btnReveal')}</button>
        <button class="btn" id="btnSkipPrompt">${t('btnSkip')}</button>
      </div>
      <div class="feedback-box" id="feedbackBox">
        <div class="feedback-title">${t('kanaPromptTitle', { sc: scName, r: displayRomaji })}</div>
        <div class="feedback-sub">${loc(item.tip)}</div>
      </div>
    </div>
  `;
  main.appendChild(promptHtml);

  const canQuiz10 = getSelectedSetForScript(item.script).size >= 10;
  const activeStyle = (state.settings.kanaTableStyle === 'quiz10' && !canQuiz10)
    ? 'quiz4'
    : state.settings.kanaTableStyle;

  const toolbar = document.createElement('div');
  toolbar.className = 'table-toolbar';
  toolbar.innerHTML = `
    <div class="segmented" id="kanaStyleSeg">
      <button class="${activeStyle === 'table' ? 'active' : ''}" data-style="table">${t('kanaStyleTable', { sc: scName })}</button>
      <button class="${activeStyle === 'quiz4' ? 'active' : ''}" data-style="quiz4">${t('kanaStyle4')}</button>
      <button class="${activeStyle === 'quiz10' ? 'active' : ''}" data-style="quiz10" ${canQuiz10 ? '' : `disabled title="${t('kanaStyle10Disabled')}"`}>${t('kanaStyle10')}</button>
    </div>
    <div class="table-controls">
      ${activeStyle === 'table' ? `
      <button class="toggle-chip ${state.settings.dimUnselected ? 'on' : ''}" id="btnToggleDim">
        ${state.settings.dimUnselected ? t('dimOn') : t('dimOff')}
      </button>` : ''}
    </div>
  `;
  main.appendChild(toolbar);

  const onPick = (picked, btnEl) => {
    if (session.answered) return;
    const card = document.getElementById('promptCard');
    const fb = document.getElementById('feedbackBox');

    if (picked.id === item.id) {
      session.answered = true;
      const firstTry = session.wrongThisTurn.size === 0 && !session.revealedAnswer;
      if (firstTry) recordResult(item.id, true);
      playSfx('ok');
      if (state.settings.autoAudio) speakKana(item);

      btnEl.classList.remove('state-reveal');
      btnEl.classList.add('state-correct');
      card.classList.add('flash-correct');
      fb.className = 'feedback-box ok';
      fb.innerHTML = `
        <div class="feedback-title">${t('kanaOk', { r: displayRomaji, sc: scName, k: item.k })}</div>
        <div class="feedback-sub">${t('romajiExample', { ex: loc(item.ex) })}</div>
      `;
      session.pendingTimer = setTimeout(() => startTurn(), 820);
    } else {
      if (session.wrongThisTurn.has(picked.id)) return;
      session.wrongThisTurn.add(picked.id);
      if (session.wrongThisTurn.size === 1 && !session.revealedAnswer) recordResult(item.id, false);
      playSfx('err');
      btnEl.classList.add('state-wrong');
      card.classList.remove('flash-wrong');
      void card.offsetWidth;
      card.classList.add('flash-wrong');
      fb.className = 'feedback-box err';
      fb.innerHTML = `
        <div class="feedback-title">${t('kanaWrong', { k: picked.k, r: picked.r })}</div>
        <div class="feedback-sub">${t('kanaWrongHint', { r: displayRomaji, m: loc(item.mnem) })}</div>
      `;
      if (session.wrongThisTurn.size >= 2) {
        const rightBtn = main.querySelector(`[data-id="${item.id}"]`);
        if (rightBtn) rightBtn.classList.add('state-reveal');
      }
    }
  };

  if (activeStyle === 'table') {
    main.appendChild(buildInteractiveTables({ face: 'kana', tableScript: item.script, onPick }));
  } else {
    const is10 = activeStyle === 'quiz10';
    const list = is10 ? (session.choices10 || buildChoices(item, 10)) : session.choices;
    const grid = document.createElement('div');
    grid.className = 'choices-grid' + (is10 ? ' grid-10' : '');
    list.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.className = 'choice-card';
      btn.dataset.id = ch.id;
      const keyLbl = is10 ? String(idx) : String(idx + 1);
      btn.innerHTML = `<span class="choice-key">${keyLbl}</span><span class="choice-main" style="font-family:${getActiveFontFamily()}">${ch.k}</span>`;
      btn.onclick = () => onPick(ch, btn);
      grid.appendChild(btn);
    });
    main.appendChild(grid);
  }

  toolbar.querySelectorAll('#kanaStyleSeg button').forEach(b => {
    b.onclick = () => {
      if (b.disabled) return;
      state.settings.kanaTableStyle = b.dataset.style;
      scheduleSave();
      renderMode();
    };
  });
  const dimBtn = document.getElementById('btnToggleDim');
  if (dimBtn) {
    dimBtn.onclick = () => {
      state.settings.dimUnselected = !state.settings.dimUnselected;
      scheduleSave();
      renderMode();
    };
  }
  document.getElementById('btnSpeakPrompt').onclick = () => speakKana(item);
  document.getElementById('btnHintPrompt').onclick = () => {
    const fb = document.getElementById('feedbackBox');
    fb.className = 'feedback-box hint';
    fb.innerHTML = `<div class="feedback-title">${t('romajiHintTitle')}</div><div class="feedback-sub">${loc(item.mnem)}</div>`;
  };
  document.getElementById('btnRevealPrompt').onclick = () => {
    if (session.answered) return;
    if (!session.revealedAnswer && session.wrongThisTurn.size === 0) recordResult(item.id, false);
    session.revealedAnswer = true;
    const rightBtn = main.querySelector(`[data-id="${item.id}"]`);
    if (rightBtn) rightBtn.classList.add('state-reveal');
    const fb = document.getElementById('feedbackBox');
    fb.className = 'feedback-box hint';
    fb.innerHTML = `<div class="feedback-title">${t('kanaRevealTitle', { r: displayRomaji, k: item.k })}</div><div class="feedback-sub">${loc(item.mnem)}</div>`;
    speakKana(item);
  };
  document.getElementById('btnSkipPrompt').onclick = () => startTurn();
}

// --- MODE 3: TYPING (Single Kana OR Real Words) ---
function renderTypingMode(main) {
  const stage = document.createElement('div');
  stage.className = 'typing-stage';

  const availWords = getAvailableWords();
  const sub = state.settings.typingSubmode;

  const seg = document.createElement('div');
  seg.className = 'segmented';
  seg.innerHTML = `
    <button class="${sub === 'char' ? 'active' : ''}" data-sub="char">${t('typingSingle')}</button>
    <button class="${sub === 'word' ? 'active' : ''}" data-sub="word">${t('typingWords', { n: availWords.length })}</button>
  `;
  seg.querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      state.settings.typingSubmode = b.dataset.sub;
      scheduleSave();
      if (b.dataset.sub === 'word') session.currentWord = pickNextWord();
      startTurn(true);
    };
  });
  stage.appendChild(seg);

  if (sub === 'char') {
    const item = session.current;
    const mi = getMasteryInfo(item.id);
    const card = document.createElement('div');
    card.className = `kana-card paper-grid script-${item.script}`;
    card.id = 'promptCard';
    card.style.minWidth = '232px';
    card.style.minHeight = '166px';
    card.innerHTML = `
      <span class="card-group-tag">${scriptTagHtml(item.script)}</span>
      <span class="mastery-badge ${mi.cls}">${mi.label}</span>
      <div class="kana-glyph ${item.cat === 'yoon' ? 'yoon' : ''}" style="font-family:${getActiveFontFamily()};font-size:84px;">${item.k}</div>
    `;
    stage.appendChild(card);

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'typing-input';
    inp.placeholder = t('typingPlaceholderChar');
    inp.autocomplete = 'off';
    inp.autocapitalize = 'off';
    inp.setAttribute('autocorrect', 'off');
    inp.setAttribute('inputmode', 'latin');
    inp.setAttribute('enterkeyhint', 'done');
    inp.spellcheck = false;
    stage.appendChild(inp);

    const fb = document.createElement('div');
    fb.className = 'feedback-box';
    fb.style.width = '100%';
    fb.style.maxWidth = '460px';
    fb.style.textAlign = 'center';
    fb.innerHTML = `<div class="feedback-title">${t('typingPromptTitle')}</div><div class="feedback-sub">${t('typingPromptSub')}</div>`;
    stage.appendChild(fb);

    const acts = document.createElement('div');
    acts.className = 'prompt-actions';
    acts.innerHTML = `
      <button class="btn" id="btnTypeSpeak">${t('btnListen')}</button>
      <button class="btn" id="btnTypeHint">${t('btnHint')}</button>
      <button class="btn" id="btnTypeReveal">${t('btnShowAnswer')}</button>
    `;
    stage.appendChild(acts);

    const checkInput = (fromEnter) => {
      if (session.answered) return;
      const val = inp.value.trim().toLowerCase();
      if (!val) {
        inp.classList.remove('err', 'err-shake');
        return;
      }
      if (item.alt.includes(val)) {
        session.answered = true;
        if (!session.revealedAnswer && session.wrongThisTurn.size === 0) recordResult(item.id, true);
        playSfx('ok');
        if (state.settings.autoAudio) speakKana(item);
        inp.classList.remove('err', 'err-shake');
        inp.classList.add('ok');
        card.classList.add('flash-correct');
        fb.className = 'feedback-box ok';
        fb.innerHTML = `<div class="feedback-title">✓ ${item.k} = "${item.r}"</div><div class="feedback-sub">${loc(item.ex)}</div>`;
        session.pendingTimer = setTimeout(() => startTurn(), 700);
      } else {
        const isPrefix = item.alt.some(a => a.startsWith(val));
        if (!isPrefix || fromEnter) {
          if (!session.wrongThisTurn.has(val)) {
            session.wrongThisTurn.add(val);
            if (session.wrongThisTurn.size === 1 && !session.revealedAnswer) recordResult(item.id, false);
          }
          playSfx('err');
          inp.classList.remove('err-shake');
          void inp.offsetWidth;
          inp.classList.add('err', 'err-shake');
          fb.className = 'feedback-box err';
          fb.innerHTML = `<div class="feedback-title">${t('typingWrongPrefix', { v: val })}</div><div class="feedback-sub">${t('romajiHintSub', { m: loc(item.mnem) })}</div>`;
          if (fromEnter) inp.select();
        } else {
          inp.classList.remove('err', 'err-shake');
        }
      }
    };

    inp.addEventListener('input', () => checkInput(false));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); checkInput(true); }
    });

    main.appendChild(stage);
    document.getElementById('btnTypeSpeak').onclick = () => { speakKana(item); inp.focus(); };
    document.getElementById('btnTypeHint').onclick = () => {
      fb.className = 'feedback-box hint';
      fb.innerHTML = `<div class="feedback-title">${t('romajiHintTitle')}</div><div class="feedback-sub">${loc(item.mnem)}</div>`;
      inp.focus();
    };
    document.getElementById('btnTypeReveal').onclick = () => {
      if (!session.revealedAnswer && session.wrongThisTurn.size === 0) recordResult(item.id, false);
      session.revealedAnswer = true;
      fb.className = 'feedback-box hint';
      fb.innerHTML = `<div class="feedback-title">${t('typingRevealTitle', { r: item.r, k: item.k })}</div><div class="feedback-sub">${t('typingRevealSub')}</div>`;
      speakKana(item);
      inp.focus();
    };
    setTimeout(() => inp.focus(), 30);

  } else {
    if (availWords.length === 0) {
      const box = document.createElement('div');
      box.className = 'feedback-box hint';
      box.style.maxWidth = '480px';
      box.style.textAlign = 'center';
      box.innerHTML = `<div class="feedback-title">${t('wordsNeedMoreTitle')}</div><div class="feedback-sub">${t('wordsNeedMoreSub')}</div>`;
      stage.appendChild(box);
      main.appendChild(stage);
      return;
    }

    const diff = state.settings.wordsDifficulty || 'all';
    const easyWords = availWords.filter(w => wordMatchesDifficulty(w, 'easy'));
    const medWords = availWords.filter(w => wordMatchesDifficulty(w, 'medium'));
    const hardWords = availWords.filter(w => wordMatchesDifficulty(w, 'hard'));
    const filteredWords = diff === 'all' ? availWords : availWords.filter(w => wordMatchesDifficulty(w, diff));

    const diffBar = document.createElement('div');
    diffBar.className = 'segmented word-diff-bar';
    diffBar.innerHTML = `
      <button class="${diff === 'all' ? 'active' : ''}" data-diff="all">${t('wordsDiffAll', { n: availWords.length })}</button>
      <button class="${diff === 'easy' ? 'active' : ''}" data-diff="easy" ${easyWords.length === 0 ? 'disabled' : ''}>${t('wordsDiffEasy', { n: easyWords.length })}</button>
      <button class="${diff === 'medium' ? 'active' : ''}" data-diff="medium" ${medWords.length === 0 ? 'disabled' : ''}>${t('wordsDiffMedium', { n: medWords.length })}</button>
      <button class="${diff === 'hard' ? 'active' : ''}" data-diff="hard" ${hardWords.length === 0 ? 'disabled' : ''}>${t('wordsDiffHard', { n: hardWords.length })}</button>
    `;
    diffBar.querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        if (b.disabled) return;
        state.settings.wordsDifficulty = b.dataset.diff;
        scheduleSave();
        session.currentWord = pickNextWord();
        startTurn(true);
      };
    });
    stage.appendChild(diffBar);

    if (filteredWords.length === 0) {
      const box = document.createElement('div');
      box.className = 'feedback-box hint';
      box.style.maxWidth = '480px';
      box.style.textAlign = 'center';
      box.innerHTML = `<div class="feedback-title">${t('wordsDiffEmptyTitle')}</div><div class="feedback-sub">${t('wordsDiffEmptySub')}</div>`;
      stage.appendChild(box);
      main.appendChild(stage);
      return;
    }

    const wordValid = session.currentWord
      && (state.script === 'mixed' || session.currentWord.script === state.script)
      && wordMatchesDifficulty(session.currentWord, diff)
      && getRequiredWordKanaIds(session.currentWord).every(id => getSelectedSetForScript(session.currentWord.script).has(id));
    if (!wordValid) session.currentWord = pickNextWord();
    const word = session.currentWord;
    prefetchWordAudio(word);
    const hasLongMark = word.tokens.some(tk => tk.isLong);

    const wordBox = document.createElement('div');
    wordBox.className = 'word-display';
    wordBox.id = 'wordDisplay';
    wordBox.innerHTML = `<span class="word-script-tag">${scriptTagHtml(word.script)}</span>`;
    word.tokens.forEach((tok, i) => {
      const sp = document.createElement('span');
      sp.className = 'word-syl' + (i === 0 ? ' current' : '');
      sp.style.fontFamily = getActiveFontFamily();
      sp.textContent = tok.display;
      if (tok.isLong) sp.title = t('wordsLongTooltip');
      wordBox.appendChild(sp);
    });
    stage.appendChild(wordBox);

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'typing-input';
    inp.placeholder = t('typingPlaceholderWord');
    inp.autocomplete = 'off';
    inp.autocapitalize = 'off';
    inp.setAttribute('autocorrect', 'off');
    inp.setAttribute('inputmode', 'latin');
    inp.setAttribute('enterkeyhint', 'done');
    inp.spellcheck = false;
    stage.appendChild(inp);

    const fb = document.createElement('div');
    fb.className = 'feedback-box';
    fb.style.width = '100%';
    fb.style.maxWidth = '480px';
    fb.style.textAlign = 'center';
    fb.innerHTML = `
      <div class="feedback-title">${t('wordsPromptTitle', { sc: word.script === 'katakana' ? 'Katakana' : 'Hiragana' })}</div>
      <div class="feedback-sub">${hasLongMark ? t('wordsPromptLong') : t('wordsPromptSub')}</div>
    `;
    stage.appendChild(fb);

    const acts = document.createElement('div');
    acts.className = 'prompt-actions';
    acts.innerHTML = `
      <button class="btn" id="btnWordSpeak">${t('btnListenWord')}</button>
      <button class="btn" id="btnWordReveal">${t('btnReveal')}</button>
      <button class="btn" id="btnWordSkip">${t('btnSkipWord')}</button>
      <label class="btn auto-adv-label" for="chkWordsAutoAdvance" title="${t('wordsAutoAdvTitle')}">
        <input type="checkbox" id="chkWordsAutoAdvance" ${state.settings.wordsAutoAdvance ? 'checked' : ''}>
        <span>${t('wordsAutoAdvLabel')}</span>
      </label>
      ${state.script !== 'katakana' ? `
      <label class="btn auto-adv-label" for="chkWordsShowKanji" title="${t('wordsShowKanjiTitle')}">
        <input type="checkbox" id="chkWordsShowKanji" ${state.settings.wordsShowKanji ? 'checked' : ''}>
        <span>${t('wordsShowKanjiLabel')}</span>
      </label>` : ''}
    `;
    stage.appendChild(acts);

    const getWordKanjiBadge = () => (
      state.settings.wordsShowKanji && word.kj
        ? ` <span class="word-kanji-badge">${word.kj}</span>`
        : ''
    );
    const renderWordOkTitle = () => `✓ ${word.kanaStr}${getWordKanjiBadge()} (${word.romajiStr}) = "${loc(word.m)}"`;
    const renderWordRevealTitle = () => `${word.kanaStr}${getWordKanjiBadge()} = "${word.romajiStr}" (${loc(word.m)})`;

    const advanceToNextWord = () => {
      wordPlaySeq++;
      clearTimeout(session.pendingTimer);
      session.pendingTimer = null;
      session.currentWord = pickNextWord();
      startTurn(true);
    };

    function matchWordProgress(raw) {
      const clean = raw.toLowerCase().replace(/\s+/g, '');
      const toks = word.tokens;
      let bestMatched = 0;
      let anyValid = false;
      let isDone = false;

      function dfs(ti, pos) {
        if (isDone) return;
        if (ti === toks.length) {
          if (pos === clean.length) { isDone = true; bestMatched = toks.length; anyValid = true; }
          return;
        }
        const rem = clean.slice(pos);
        if (rem.length === 0) {
          anyValid = true;
          if (ti > bestMatched) bestMatched = ti;
          return;
        }
        const tok = toks[ti];
        const alts = [...tok.alts].sort((a, b) => b.length - a.length);
        let matchedAnyNonEmpty = false;
        for (const a of alts) {
          if (a === '') continue;
          if (rem.startsWith(a)) {
            matchedAnyNonEmpty = true;
            if (ti + 1 > bestMatched) bestMatched = ti + 1;
            dfs(ti + 1, pos + a.length);
          } else if (a.startsWith(rem)) {
            anyValid = true;
            if (ti > bestMatched) bestMatched = ti;
          }
        }
        if (tok.isLong && !matchedAnyNonEmpty) dfs(ti + 1, pos);
      }

      dfs(0, 0);
      return { matchedCount: bestMatched, valid: anyValid || isDone, done: isDone };
    }

    inp.addEventListener('input', () => {
      if (session.answered) return;
      const res = matchWordProgress(inp.value);
      const spans = wordBox.querySelectorAll('.word-syl');
      spans.forEach((sp, idx) => {
        sp.classList.toggle('done', idx < res.matchedCount);
        sp.classList.toggle('current', idx === res.matchedCount);
      });

      if (res.done) {
        session.answered = true;
        getRequiredWordKanaIds(word).forEach(id => recordResult(id, !session.revealedAnswer));
        playSfx('ok');
        if (state.settings.autoAudio) speakWord(word);
        inp.classList.remove('err', 'err-shake');
        inp.classList.add('ok');
        fb.className = 'feedback-box ok';
        fb.innerHTML = `
          <div class="feedback-title">${renderWordOkTitle()}</div>
          <div class="feedback-sub">${state.settings.wordsAutoAdvance ? t('wordsOkSub') : t('wordsOkManualSub')}</div>
        `;
        if (state.settings.wordsAutoAdvance) {
          session.pendingTimer = setTimeout(advanceToNextWord, 2600);
        } else {
          const skipBtn = document.getElementById('btnWordSkip');
          if (skipBtn) skipBtn.classList.add('success');
        }
      } else if (!res.valid) {
        inp.classList.remove('err-shake');
        void inp.offsetWidth;
        inp.classList.add('err', 'err-shake');
      } else {
        inp.classList.remove('err', 'err-shake');
      }
    });

    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && session.answered) {
        e.preventDefault();
        advanceToNextWord();
      }
    });

    main.appendChild(stage);
    document.getElementById('btnWordSpeak').onclick = () => { speakWord(word); inp.focus(); };
    document.getElementById('btnWordReveal').onclick = () => {
      session.revealedAnswer = true;
      fb.className = 'feedback-box hint';
      fb.innerHTML = `<div class="feedback-title">${renderWordRevealTitle()}</div><div class="feedback-sub">${t('typingRevealSub')}</div>`;
      speakWord(word);
      inp.focus();
    };
    document.getElementById('btnWordSkip').onclick = advanceToNextWord;
    document.getElementById('chkWordsAutoAdvance').onchange = (e) => {
      state.settings.wordsAutoAdvance = e.target.checked;
      scheduleSave();
      if (!state.settings.wordsAutoAdvance && session.pendingTimer) {
        clearTimeout(session.pendingTimer);
        session.pendingTimer = null;
        if (session.answered) {
          const subEl = fb.querySelector('.feedback-sub');
          if (subEl) subEl.innerHTML = t('wordsOkManualSub');
          const skipBtn = document.getElementById('btnWordSkip');
          if (skipBtn) skipBtn.classList.add('success');
        }
      }
      inp.focus();
    };
    const chkKanji = document.getElementById('chkWordsShowKanji');
    if (chkKanji) {
      chkKanji.onchange = (e) => {
        state.settings.wordsShowKanji = e.target.checked;
        scheduleSave();
        const titleEl = fb.querySelector('.feedback-title');
        if (titleEl && session.answered) {
          titleEl.innerHTML = renderWordOkTitle();
        } else if (titleEl && session.revealedAnswer) {
          titleEl.innerHTML = renderWordRevealTitle();
        }
        inp.focus();
      };
    }
    setTimeout(() => inp.focus(), 30);
  }
}

// --- MODE 4: LISTEN ---
function renderListenMode(main) {
  const item = session.current;
  const scName = item.script === 'katakana' ? 'Katakana' : 'Hiragana';

  if (!useNativeMp3 && !jpVoice) {
    const warn = document.createElement('div');
    warn.className = 'voice-banner';
    warn.textContent = t('listenAudioWarn');
    main.appendChild(warn);
  }

  const promptHtml = document.createElement('section');
  promptHtml.className = 'prompt-section';
  promptHtml.innerHTML = `
    <button class="listen-orb ${item.script === 'katakana' ? 'is-katakana' : ''}" id="btnListenOrb">
      🔊
      <span>${t('listenOrb')}</span>
    </button>
    <div class="prompt-side">
      <div class="prompt-actions">
        ${scriptTagHtml(item.script)}
        <button class="toggle-chip ${state.settings.listenSlow ? 'on' : ''}" id="btnListenSlow">${t('listenSlow')}</button>
        <button class="btn" id="btnListenReveal">${t('btnReveal')}</button>
        <button class="btn" id="btnListenSkip">${t('btnSkip')}</button>
      </div>
      <div class="feedback-box" id="feedbackBox">
        <div class="feedback-title">${t('listenPromptTitle', { sc: scName })}</div>
        <div class="feedback-sub">${t('listenPromptSub')}</div>
      </div>
    </div>
  `;
  main.appendChild(promptHtml);

  const toolbar = document.createElement('div');
  toolbar.className = 'table-toolbar';
  toolbar.innerHTML = `
    <div class="segmented" id="listenStyleSeg">
      <button class="${state.settings.listenStyle === 'table' ? 'active' : ''}" data-style="table">${t('kanaStyleTable', { sc: scName })}</button>
      <button class="${state.settings.listenStyle === 'quiz4' ? 'active' : ''}" data-style="quiz4">${t('kanaStyle4')}</button>
    </div>
    <div class="table-hint">${useNativeMp3 ? t('listenAudioNative') : (jpVoice ? t('listenVoiceActive', { v: jpVoice.name }) : t('listenVoiceSystem'))}</div>
  `;
  main.appendChild(toolbar);

  const playCurrent = () => {
    if (state.mode !== 'listen') return;
    const orb = document.getElementById('btnListenOrb');
    if (orb) orb.classList.add('speaking');
    speakKana(item, state.settings.listenSlow, () => {
      if (orb) orb.classList.remove('speaking');
    });
    setTimeout(() => { if (orb) orb.classList.remove('speaking'); }, 950);
  };

  const onPick = (picked, btnEl) => {
    if (session.answered) return;
    const fb = document.getElementById('feedbackBox');
    const isMatch = picked.id === item.id || picked.r === item.r;
    if (isMatch) {
      session.answered = true;
      if (session.wrongThisTurn.size === 0 && !session.revealedAnswer) recordResult(item.id, true);
      playSfx('ok');
      btnEl.classList.remove('state-reveal');
      btnEl.classList.add('state-correct');
      fb.className = 'feedback-box ok';
      fb.innerHTML = `<div class="feedback-title">${t('listenOk', { k: item.k, r: item.r })}</div><div class="feedback-sub">${t('romajiExample', { ex: loc(item.ex) })}</div>`;
      session.pendingTimer = setTimeout(() => startTurn(), 950);
    } else {
      if (session.wrongThisTurn.has(picked.id)) return;
      session.wrongThisTurn.add(picked.id);
      if (session.wrongThisTurn.size === 1 && !session.revealedAnswer) recordResult(item.id, false);
      playSfx('err');
      btnEl.classList.add('state-wrong');
      fb.className = 'feedback-box err';
      fb.innerHTML = `<div class="feedback-title">${t('listenWrong', { k: picked.k, r: picked.r })}</div><div class="feedback-sub">${t('listenWrongSub')}</div>`;
      if (session.wrongThisTurn.size >= 2) {
        const rightBtn = main.querySelector(`[data-id="${item.id}"]`);
        if (rightBtn) rightBtn.classList.add('state-reveal');
      }
      clearTimeout(session.listenAutoTimer);
      session.listenAutoTimer = setTimeout(playCurrent, 220);
    }
  };

  if (state.settings.listenStyle === 'table') {
    main.appendChild(buildInteractiveTables({ face: 'kana', tableScript: item.script, onPick }));
  } else {
    const grid = document.createElement('div');
    grid.className = 'choices-grid';
    session.choices.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.className = 'choice-card';
      btn.dataset.id = ch.id;
      btn.innerHTML = `<span class="choice-key">${idx + 1}</span><span class="choice-main" style="font-family:${getActiveFontFamily()}">${ch.k}</span>`;
      btn.onclick = () => onPick(ch, btn);
      grid.appendChild(btn);
    });
    main.appendChild(grid);
  }

  document.getElementById('btnListenOrb').onclick = playCurrent;
  document.getElementById('btnListenSlow').onclick = () => {
    state.settings.listenSlow = !state.settings.listenSlow;
    scheduleSave();
    renderMode();
  };
  document.getElementById('btnListenReveal').onclick = () => {
    if (session.answered) return;
    if (!session.revealedAnswer && session.wrongThisTurn.size === 0) recordResult(item.id, false);
    session.revealedAnswer = true;
    const rightBtn = main.querySelector(`[data-id="${item.id}"]`);
    if (rightBtn) rightBtn.classList.add('state-reveal');
    const fb = document.getElementById('feedbackBox');
    fb.className = 'feedback-box hint';
    fb.innerHTML = `<div class="feedback-title">${t('listenRevealTitle', { k: item.k, r: item.r })}</div><div class="feedback-sub">${loc(item.mnem)}</div>`;
  };
  document.getElementById('btnListenSkip').onclick = () => startTurn();
  toolbar.querySelectorAll('#listenStyleSeg button').forEach(b => {
    b.onclick = () => {
      state.settings.listenStyle = b.dataset.style;
      scheduleSave();
      renderMode();
    };
  });

  session.listenAutoTimer = setTimeout(playCurrent, 180);
}

// --- MODE 5: DRAW (Touch + Apple Pencil Pressure & Palm Rejection) ---
function renderDrawMode(main) {
  const item = session.current;
  const displayRomaji = item.sub ? `${item.r} (${item.sub})` : item.r;
  const scName = item.script === 'katakana' ? 'Katakana' : 'Hiragana';
  const accentColor = item.script === 'katakana' ? 'var(--kata)' : 'var(--accent)';

  const layout = document.createElement('div');
  layout.className = 'draw-layout';
  layout.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;">
      <div class="draw-mobile-head">
        <div style="display:flex;align-items:center;gap:9px;">
          <span class="draw-mobile-romaji" style="color:${accentColor};">${displayRomaji}</span>
          ${scriptTagHtml(item.script)}
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button class="btn sm" id="btnDrawSpeakMob" title="${t('listenOrb')}">🔊</button>
          <button class="btn sm" id="btnDrawHintMob">${t('btnHint')}</button>
        </div>
      </div>

      <div class="canvas-frame">
        <div class="canvas-ghost ${state.settings.drawGhost ? '' : 'hidden'} ${item.cat === 'yoon' ? 'yoon' : ''}" id="canvasGhost" style="font-family:${getActiveFontFamily()}">${item.k}</div>
        <canvas id="drawCanvas" width="640" height="640"></canvas>
      </div>

      <div class="prompt-actions" style="justify-content:center;gap:6px;">
        <button class="toggle-chip ${state.settings.drawGhost ? 'on' : ''}" id="btnToggleGhost">${t('drawGhostLabel', { v: state.settings.drawGhost ? t('yes') : t('no') })}</button>
        <button class="toggle-chip ${state.settings.penOnly ? 'on' : ''}" id="btnTogglePenOnly" title="${t('drawPenTitle')}">${t('drawPenLabel', { v: state.settings.penOnly ? t('yes') : t('no') })}</button>
        <button class="btn sm" id="btnDrawUndo" title="${t('drawUndoTitle')}">↩️</button>
        <button class="btn sm" id="btnDrawClear" title="${t('drawClearTitle')}">🧹</button>
      </div>

      <div class="draw-mobile-action" id="drawActionAreaMob">
        <button class="btn primary" id="btnDrawRevealMob" style="justify-content:center;padding:10px;width:100%;">${t('drawRevealBtn')}</button>
      </div>
    </div>

    <div class="draw-info-card mobile-collapsed" id="drawInfoCard">
      <div class="draw-desktop-only" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:7px;">
          <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-faint);">${t('drawIn')}</span>
          ${scriptTagHtml(item.script)}
        </div>
        <button class="btn sm" id="btnDrawSpeak">${t('btnListen')}</button>
      </div>
      <div class="draw-desktop-only" style="font-size:52px;font-weight:800;line-height:1;letter-spacing:-0.02em;color:${accentColor};">${displayRomaji}</div>
      <div class="info-block">
        <div class="ib-label">${t('drawVisualHint', { sc: scName })}</div>
        <div>${loc(item.mnem)}</div>
      </div>
      <div class="info-block">
        <div class="ib-label">${t('drawPronExample')}</div>
        <div>${loc(item.tip)}<br><strong style="color:var(--text);">${loc(item.ex)}</strong></div>
      </div>

      <div class="draw-desktop-only" id="drawActionArea" style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
        <button class="btn primary" id="btnDrawReveal" style="justify-content:center;padding:10px;">${t('drawRevealBtnLong')}</button>
      </div>
    </div>
  `;
  main.appendChild(layout);

  const canvas = document.getElementById('drawCanvas');
  const ctx = canvas.getContext('2d');
  const strokes = [];
  let activeStroke = null;
  let activePointerId = null;

  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  function redrawCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const inkColor = state.settings.theme === 'dark' ? '#F2EDE4' : '#1A1C1E';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = inkColor;

    for (const s of strokes) {
      if (s.length === 1) {
        ctx.fillStyle = inkColor;
        ctx.beginPath();
        ctx.arc(s[0].x, s[0].y, s[0].w / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (s.length === 2) {
        ctx.beginPath();
        ctx.lineWidth = (s[0].w + s[1].w) * 0.5;
        ctx.moveTo(s[0].x, s[0].y);
        ctx.lineTo(s[1].x, s[1].y);
        ctx.stroke();
        continue;
      }
      for (let i = 1; i < s.length - 1; i++) {
        const p0 = s[i - 1], p1 = s[i], p2 = s[i + 1];
        const m1x = (p0.x + p1.x) * 0.5, m1y = (p0.y + p1.y) * 0.5;
        const m2x = (p1.x + p2.x) * 0.5, m2y = (p1.y + p2.y) * 0.5;
        ctx.beginPath();
        ctx.lineWidth = p1.w;
        ctx.moveTo(i === 1 ? p0.x : m1x, i === 1 ? p0.y : m1y);
        ctx.quadraticCurveTo(p1.x, p1.y, i === s.length - 2 ? p2.x : m2x, i === s.length - 2 ? p2.y : m2y);
        ctx.stroke();
      }
    }
  }

  function getPt(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height),
      t: performance.now(),
      pressure: typeof e.pressure === 'number' ? e.pressure : 0,
      pointerType: e.pointerType || 'mouse'
    };
  }

  function computeBrushWidth(p, prev) {
    if (p.pointerType === 'pen' && p.pressure > 0 && p.pressure !== 0.5) {
      const target = 6 + Math.pow(Math.min(1, p.pressure), 0.85) * 24;
      return prev ? prev.w * 0.55 + target * 0.45 : target;
    }
    if (!prev) return 18;
    const dist = Math.hypot(p.x - prev.x, p.y - prev.y);
    const dt = Math.max(1, p.t - prev.t);
    const speed = dist / dt;
    const target = Math.max(9, Math.min(23, 22 - speed * 3.4));
    return prev.w * 0.65 + target * 0.35;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (state.settings.penOnly && e.pointerType === 'touch') return;
    if (activePointerId !== null) return;
    e.preventDefault();
    activePointerId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    const p = getPt(e);
    p.w = computeBrushWidth(p, null);
    activeStroke = [p];
    strokes.push(activeStroke);
    redrawCanvas();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!activeStroke || e.pointerId !== activePointerId) return;
    e.preventDefault();
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    let added = false;
    for (const ev of events) {
      const p = getPt(ev);
      const prev = activeStroke[activeStroke.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) < 1.8) continue;
      p.w = computeBrushWidth(p, prev);
      activeStroke.push(p);
      added = true;
    }
    if (added) redrawCanvas();
  });

  const endStroke = (e) => {
    if (e.pointerId === activePointerId) { activeStroke = null; activePointerId = null; }
  };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  document.getElementById('btnDrawUndo').onclick = () => { strokes.pop(); redrawCanvas(); };
  document.getElementById('btnDrawClear').onclick = () => { strokes.length = 0; redrawCanvas(); };
  document.getElementById('btnDrawSpeak').onclick = () => speakKana(item);
  document.getElementById('btnDrawSpeakMob').onclick = () => speakKana(item);
  document.getElementById('btnDrawHintMob').onclick = () => {
    document.getElementById('drawInfoCard').classList.toggle('mobile-collapsed');
  };
  document.getElementById('btnToggleGhost').onclick = () => {
    state.settings.drawGhost = !state.settings.drawGhost;
    scheduleSave();
    const g = document.getElementById('canvasGhost');
    const b = document.getElementById('btnToggleGhost');
    g.classList.toggle('hidden', !state.settings.drawGhost);
    b.classList.toggle('on', state.settings.drawGhost);
    b.textContent = t('drawGhostLabel', { v: state.settings.drawGhost ? t('yes') : t('no') });
  };
  document.getElementById('btnTogglePenOnly').onclick = () => {
    state.settings.penOnly = !state.settings.penOnly;
    scheduleSave();
    const b = document.getElementById('btnTogglePenOnly');
    b.classList.toggle('on', state.settings.penOnly);
    b.textContent = t('drawPenLabel', { v: state.settings.penOnly ? t('yes') : t('no') });
  };

  const handleDrawReveal = () => {
    const g = document.getElementById('canvasGhost');
    g.classList.remove('hidden');
    g.classList.add('revealed');
    if (state.settings.autoAudio) speakKana(item);
    const gradeMarkup = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <button class="btn draw-grade-bad" style="justify-content:center;padding:10px;border-color:var(--error);color:var(--error);">${t('drawGradeBad')}</button>
        <button class="btn success draw-grade-ok" style="justify-content:center;padding:10px;">${t('drawGradeOk')}</button>
      </div>
    `;
    const areaDesk = document.getElementById('drawActionArea');
    const areaMob = document.getElementById('drawActionAreaMob');
    if (areaDesk) areaDesk.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted);text-align:center;">${t('drawCompareSub')}</div>` + gradeMarkup;
    if (areaMob) areaMob.innerHTML = gradeMarkup;
    layout.querySelectorAll('.draw-grade-ok').forEach(b => {
      b.onclick = () => { recordResult(item.id, true); playSfx('ok'); startTurn(); };
    });
    layout.querySelectorAll('.draw-grade-bad').forEach(b => {
      b.onclick = () => { recordResult(item.id, false); playSfx('err'); startTurn(); };
    });
  };
  document.getElementById('btnDrawReveal').onclick = handleDrawReveal;
  document.getElementById('btnDrawRevealMob').onclick = handleDrawReveal;
}

// --- HIRAGANA GLYPH VARIANTS (Handwritten vs. Printed, OS-independent inline SVG) ---
const HIRAGANA_VARIANT_SHAPES = {
  ki: {
    leftLabel: 'exploreVarHand', rightLabel: 'exploreVarPrint', noteKey: 'exploreVarNoteKi',
    left:  ['M 25 32 Q 48 30 72 25', 'M 22 49 Q 48 47 75 42', 'M 44 14 Q 51 35 60 57 Q 57 60 52 59', 'M 31 66 Q 26 76 37 82 Q 52 86 67 81'],
    right: ['M 25 32 Q 48 30 72 25', 'M 22 49 Q 48 47 75 42', 'M 44 14 Q 52 38 64 62 Q 51 59 38 62 Q 26 67 31 77 Q 38 86 67 82'],
  },
  sa: {
    leftLabel: 'exploreVarHand', rightLabel: 'exploreVarPrint', noteKey: 'exploreVarNoteSa',
    left:  ['M 23 36 Q 49 34 76 28', 'M 45 15 Q 53 36 63 58 Q 60 61 54 60', 'M 30 66 Q 25 76 37 82 Q 53 86 68 81'],
    right: ['M 23 36 Q 49 34 76 28', 'M 45 15 Q 54 38 65 62 Q 52 59 38 62 Q 26 67 31 77 Q 38 86 68 82'],
  },
  so: {
    leftLabel: 'exploreVarSo1', rightLabel: 'exploreVarSo2', noteKey: 'exploreVarNoteSo',
    left:  ['M 31 21 L 64 19 L 27 48 Q 52 44 74 44 Q 44 50 41 67 Q 40 82 65 82'],
    right: ['M 38 18 L 57 25', 'M 25 46 Q 50 44 74 43 Q 44 50 41 67 Q 40 82 65 82'],
  },
  fu: {
    leftLabel: 'exploreVarHand', rightLabel: 'exploreVarPrint', noteKey: 'exploreVarNoteFu',
    left:  ['M 43 16 Q 51 20 57 25', 'M 46 37 Q 62 46 60 63 Q 58 76 47 79 Q 41 78 37 74', 'M 27 56 Q 21 67 20 77', 'M 72 52 Q 80 61 84 73'],
    right: ['M 41 18 Q 52 21 55 28 Q 48 34 45 38 Q 62 47 60 64 Q 58 77 46 80 Q 40 79 36 74', 'M 26 56 Q 21 67 20 77', 'M 72 52 Q 80 61 84 73'],
  },
  ri: {
    leftLabel: 'exploreVarHand', rightLabel: 'exploreVarPrint', noteKey: 'exploreVarNoteRi',
    left:  ['M 34 20 Q 28 42 32 62 Q 36 59 41 52', 'M 66 17 Q 71 42 66 60 Q 60 76 44 85'],
    right: ['M 31 20 Q 27 42 32 54 Q 38 40 50 24 Q 61 13 68 25 Q 73 43 66 64 Q 58 78 43 85'],
  },
};

const HIRAGANA_VARIANT_MAP = {
  ki: { base: 'ki', mark: '' },
  gi: { base: 'ki', mark: 'dakuten' },
  sa: { base: 'sa', mark: '' },
  za: { base: 'sa', mark: 'dakuten' },
  so: { base: 'so', mark: '' },
  zo: { base: 'so', mark: 'dakuten' },
  fu: { base: 'fu', mark: '' },
  bu: { base: 'fu', mark: 'dakuten' },
  pu: { base: 'fu', mark: 'handakuten' },
  ri: { base: 'ri', mark: '' },
};

function renderVariantSvg(paths, mark) {
  const pathTags = paths.map(d => `<path d="${d}"/>`).join('');
  const body = mark
    ? `<g transform="translate(-4 5) scale(0.9)">${pathTags}</g>`
    : pathTags;
  let markTag = '';
  if (mark === 'dakuten') {
    markTag = '<path d="M 79 13 L 86 22 M 89 9 L 96 18" stroke-width="6.2"/>';
  } else if (mark === 'handakuten') {
    markTag = '<circle cx="85" cy="18" r="6.5" stroke-width="5.5"/>';
  }
  return `<svg class="variant-svg" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="7.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}${markTag}</svg>`;
}

function buildExploreVariantsHtml(sel) {
  if (!sel || sel.script !== 'hiragana') return '';
  const ref = HIRAGANA_VARIANT_MAP[sel.id];
  if (!ref) return '';
  const def = HIRAGANA_VARIANT_SHAPES[ref.base];
  if (!def) return '';
  return `
    <div class="info-block">
      <div class="ib-label">${t('exploreVariantsLabel')}</div>
      <div class="variant-pair">
        <div class="variant-box">
          ${renderVariantSvg(def.left, ref.mark)}
          <div class="fb-label">${t(def.leftLabel)}</div>
        </div>
        <div class="variant-box">
          ${renderVariantSvg(def.right, ref.mark)}
          <div class="fb-label">${t(def.rightLabel)}</div>
        </div>
      </div>
      <div class="variant-note">${t(def.noteKey)}</div>
    </div>
  `;
}

// --- MODE 6: EXPLORE ---
function renderExploreMode(main) {
  const activeSc = state.script === 'mixed' ? session.exploreScript : state.script;
  const dataList = getKanaList(activeSc);
  const selSet = getSelectedSetForScript(activeSc);

  if (!KANA_BY_ID[session.exploreId] || KANA_BY_ID[session.exploreId].script !== activeSc) {
    session.exploreId = activeSc === 'katakana' ? 'kt_a' : 'a';
  }

  if (state.script === 'mixed') {
    const bar = document.createElement('div');
    bar.className = 'table-toolbar';
    bar.innerHTML = `
      <div class="segmented" id="exploreScriptSeg">
        <button class="${activeSc === 'hiragana' ? 'active' : ''}" data-esc="hiragana">${t('exploreHiraTab')}</button>
        <button class="${activeSc === 'katakana' ? 'active' : ''}" data-esc="katakana">${t('exploreKataTab')}</button>
      </div>
      <div class="table-hint">${t('exploreHint')}</div>
    `;
    bar.querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        const cur = KANA_BY_ID[session.exploreId];
        session.exploreScript = b.dataset.esc;
        session.exploreId = cur
          ? (b.dataset.esc === 'katakana' ? 'kt_' + cur.baseId : cur.baseId)
          : (b.dataset.esc === 'katakana' ? 'kt_a' : 'a');
        renderMode();
      };
    });
    main.appendChild(bar);
  }

  const layout = document.createElement('div');
  layout.className = 'explore-layout';
  const left = document.createElement('div');
  left.className = 'tables-container';
  const scTitle = activeSc === 'katakana' ? 'Katakana' : 'Hiragana';

  const makeExploreSection = (title, rows, cat, isYoon) => {
    const panel = document.createElement('div');
    panel.className = 'table-panel';
    panel.innerHTML = `<div class="table-panel-header"><span class="table-panel-title">${title}</span></div>`;

    if (!isYoon) {
      const grid = document.createElement('div');
      grid.className = 'kana-grid-5';
      grid.innerHTML = `<div></div><div class="col-hdr">A</div><div class="col-hdr">I</div><div class="col-hdr">U</div><div class="col-hdr">E</div><div class="col-hdr">O</div>`;
      for (const rdef of rows) {
        const items = dataList.filter(x => x.cat === cat && x.row === rdef.row);
        const rh = document.createElement('div');
        rh.className = 'row-hdr';
        rh.textContent = rdef.hdr;
        grid.appendChild(rh);
        for (let col = 0; col < 5; col++) {
          const item = items.find(x => x.col === col);
          if (!item) {
            const e = document.createElement('div'); e.className = 'cell-empty'; e.style.height = '62px';
            grid.appendChild(e);
          } else {
            grid.appendChild(makeExploreTile(item));
          }
        }
      }
      panel.appendChild(grid);
    } else {
      const grid = document.createElement('div');
      grid.className = 'kana-grid-3';
      for (const rdef of rows) {
        const items = dataList.filter(x => x.cat === 'yoon' && x.row === rdef.row);
        const box = document.createElement('div');
        box.className = 'yoon-row-box';
        const rh = document.createElement('div'); rh.className = 'row-hdr'; rh.textContent = rdef.hdr;
        box.appendChild(rh);
        items.forEach(item => box.appendChild(makeExploreTile(item)));
        grid.appendChild(box);
      }
      panel.appendChild(grid);
    }
    return panel;
  };

  function makeExploreTile(item) {
    const st = getKanaStat(item.id);
    const tile = document.createElement('button');
    tile.className = 'explore-tile';
    if (session.exploreId === item.id) tile.classList.add('selected');
    if (!selSet.has(item.id)) tile.classList.add('not-in-subset');
    const barCls = st.mastery >= 80 ? '' : (st.mastery >= 40 ? 'mid' : 'low');
    tile.innerHTML = `
      <span class="t-kana" style="font-size:${item.cat === 'yoon' ? '18px' : '24px'}">${item.k}</span>
      <span class="t-romaji">${item.r}${item.sub ? '/' + item.sub : ''}</span>
      <span class="t-bar"><span class="t-bar-fill ${barCls}" style="width:${st.mastery}%"></span></span>
    `;
    tile.onclick = () => {
      session.exploreId = item.id;
      speakKana(item);
      renderMode();
    };
    return tile;
  }

  left.appendChild(makeExploreSection(t('tblExploreBasic', { s: scTitle }), ROW_DEFS.basic, 'basic', false));
  left.appendChild(makeExploreSection(t('tblExploreDakuten', { s: scTitle }), ROW_DEFS.dakuten, 'dakuten', false));
  left.appendChild(makeExploreSection(t('tblExploreYoon', { s: scTitle }), ROW_DEFS.yoon, 'yoon', true));

  const sel = KANA_BY_ID[session.exploreId] || dataList[0];
  const twin = getTwinKana(sel);
  const st = getKanaStat(sel.id);
  const inSub = selSet.has(sel.id);
  const acc = (st.ok + st.bad) > 0 ? Math.round((st.ok / (st.ok + st.bad)) * 100) + '%' : '—';
  const twinScName = twin.script === 'katakana' ? 'Katakana' : 'Hiragana';

  const inspector = document.createElement('aside');
  inspector.className = 'inspector';
  inspector.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <div>
        <div style="display:flex;align-items:center;gap:7px;">
          <span style="font-size:28px;font-weight:800;line-height:1;">${sel.r}${sel.sub ? ` <span style="font-size:14px;color:var(--text-muted)">(${sel.sub})</span>` : ''}</span>
          ${scriptTagHtml(sel.script)}
        </div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">${t('exploreMastery', { m: st.mastery, a: acc })}</div>
      </div>
      <button class="btn primary" id="btnInspSpeak">${t('exploreHear')}</button>
    </div>

    <div class="inspector-fonts">
      <div class="font-box">
        <div class="fb-char sans" style="font-size:${sel.cat === 'yoon' ? '38px' : '52px'}">${sel.k}</div>
        <div class="fb-label">${t('exploreSans')}</div>
      </div>
      <div class="font-box">
        <div class="fb-char serif" style="font-size:${sel.cat === 'yoon' ? '38px' : '52px'}">${sel.k}</div>
        <div class="fb-label">${t('exploreSerif')}</div>
      </div>
    </div>

    ${buildExploreVariantsHtml(sel)}

    <div class="twin-card" id="btnJumpTwin">
      <div>
        <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-faint);">
          ${t('exploreTwinLabel', { sc: twinScName })}
        </div>
        <div style="font-size:12px;color:var(--text-muted);">${t('exploreTwinSub')}</div>
      </div>
      <span class="twin-glyph">${twin.k}</span>
    </div>

    <div class="info-block">
      <div class="ib-label">${t('exploreMnem')}</div>
      <div>${loc(sel.mnem)}</div>
      ${currentLang === 'es' && sel.mnemClassic ? `<div class="ib-classic"><span>${t('exploreMnemClassic')}</span> ${sel.mnemClassic}</div>` : ''}
    </div>
    <div class="info-block">
      <div class="ib-label">${t('explorePron')}</div>
      <div>${loc(sel.tip)}</div>
    </div>
    <div class="info-block" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <div>
        <div class="ib-label">${t('exploreExample')}</div>
        <div style="font-weight:600;">${loc(sel.ex)}</div>
      </div>
      <button class="btn sm" id="btnInspWord" title="${t('btnListenWord')}">🔊</button>
    </div>

    <button class="btn ${inSub ? '' : 'primary'}" id="btnInspToggleSub" style="justify-content:center;">
      ${inSub ? t('exploreInPractice') : t('exploreAddPractice')}
    </button>
  `;

  layout.appendChild(left);
  layout.appendChild(inspector);
  main.appendChild(layout);

  document.getElementById('btnInspSpeak').onclick = () => speakKana(sel);
  const exKanaWord = loc(sel.ex).split(' ')[0];
  prefetchWordAudio(exKanaWord);
  document.getElementById('btnInspWord').onclick = () => speakWord(exKanaWord);
  document.getElementById('btnJumpTwin').onclick = () => {
    if (state.script !== 'mixed') {
      state.script = twin.script;
      updateScriptHeaderUI();
      scheduleSave();
    }
    session.exploreScript = twin.script;
    session.exploreId = twin.id;
    updateStatsBar();
    renderMode();
  };
  document.getElementById('btnInspToggleSub').onclick = () => {
    if (selSet.has(sel.id)) {
      if (selSet.size <= 1) return;
      selSet.delete(sel.id);
    } else {
      selSet.add(sel.id);
    }
    updateStatsBar();
    scheduleSave();
    renderMode();
  };
}

// ============================================================================
// 8. SUBSET SELECTOR & EXPORT / IMPORT PROGRESS MODAL
// ============================================================================
const modalEl = document.getElementById('subsetModal');

function openSubsetModal() {
  session.modalScript = state.script === 'katakana' ? 'katakana' : 'hiragana';
  modalEl.classList.add('open');
  renderSubsetModalBody();
}

function closeSubsetModal() {
  modalEl.classList.remove('open');
  updateStatsBar();
  scheduleSave();
  if (!session.current || !isIdInActivePool(session.current.id)) {
    startTurn();
  } else {
    session.choices = buildChoices(session.current, 4);
    session.choices10 = buildChoices(session.current, 10);
    renderMode();
  }
}

function renderSubsetModalBody() {
  const msc = session.modalScript;
  const isKata = msc === 'katakana';
  const dataList = getKanaList(msc);
  const targetSet = getSelectedSetForScript(msc);

  document.querySelectorAll('#modalScriptTabs button').forEach(b => {
    b.classList.toggle('active', b.dataset.mscript === msc);
  });
  document.querySelectorAll('#subsetTabs button').forEach(b => {
    b.classList.toggle('active', b.dataset.cat === session.modalTab);
  });

  const presetsWrap = document.getElementById('presetsWrap');
  const presets = isKata ? [
    { key:'vowels',        label: t('presetVowelsK') },
    { key:'beginner',      label: t('presetBegK') },
    { key:'mid',           label: t('presetMidK') },
    { key:'basic',         label: t('presetBasic') },
    { key:'basic_dakuten', label: t('presetBasicDak') },
    { key:'all',           label: t('presetAllK') },
    { key:'confusing',     label: t('presetConfK') },
    { key:'weak',          label: t('presetWeak') },
  ] : [
    { key:'vowels',        label: t('presetVowelsH') },
    { key:'beginner',      label: t('presetBegH') },
    { key:'mid',           label: t('presetMidH') },
    { key:'basic',         label: t('presetBasic') },
    { key:'basic_dakuten', label: t('presetBasicDak') },
    { key:'all',           label: t('presetAllH') },
    { key:'confusing',     label: t('presetConfH') },
    { key:'weak',          label: t('presetWeak') },
  ];
  presetsWrap.innerHTML = '';
  presets.forEach(p => {
    const b = document.createElement('button');
    b.className = 'preset-chip';
    b.textContent = p.label;
    b.onclick = () => applyPreset(p.key, msc);
    presetsWrap.appendChild(b);
  });

  const container = document.getElementById('subsetRowsContainer');
  container.innerHTML = '';
  const cat = session.modalTab;
  const rows = ROW_DEFS[cat];

  for (const rdef of rows) {
    const items = dataList.filter(x => x.cat === cat && x.row === rdef.row);
    const allOn = items.every(x => targetSet.has(x.id));
    const someOn = items.some(x => targetSet.has(x.id));

    const rowEl = document.createElement('div');
    rowEl.className = 'subset-row';

    const lbl = document.createElement('label');
    lbl.className = 'subset-row-toggle';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = allOn;
    cb.indeterminate = !allOn && someOn;
    cb.onchange = () => {
      if (cb.checked) {
        items.forEach(x => targetSet.add(x.id));
      } else {
        const remaining = Array.from(targetSet).filter(id => !items.some(x => x.id === id));
        if (remaining.length > 0) items.forEach(x => targetSet.delete(x.id));
      }
      renderSubsetModalBody();
    };
    lbl.appendChild(cb);
    const span = document.createElement('span');
    span.textContent = rdef.labelKey ? t(rdef.labelKey) : rdef.label;
    lbl.appendChild(span);
    rowEl.appendChild(lbl);

    const chips = document.createElement('div');
    chips.className = 'subset-chips';
    items.forEach(item => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'kana-chip' + (targetSet.has(item.id) ? ' active' : '') + (isKata ? ' is-katakana' : '');
      chip.innerHTML = `<span class="kc-k">${item.k}</span><span>${item.r}${item.sub ? '/' + item.sub : ''}</span>`;
      chip.onclick = () => {
        if (targetSet.has(item.id)) {
          if (targetSet.size > 1) targetSet.delete(item.id);
        } else {
          targetSet.add(item.id);
        }
        renderSubsetModalBody();
      };
      chips.appendChild(chip);
    });
    rowEl.appendChild(chips);
    container.appendChild(rowEl);
  }

  document.getElementById('modalSelectedSummary').textContent = t('modalSummary', {
    sc: isKata ? 'Katakana' : 'Hiragana',
    n: targetSet.size,
    t: dataList.length,
    a: getActiveSelectedIds().length
  });
  updateStatsBar();
}

function applyPreset(name, msc) {
  const dataList = getKanaList(msc);
  const prefix = msc === 'katakana' ? 'kt_' : '';
  let ids = [];

  if (name === 'vowels') ids = dataList.filter(x => x.row === 'a').map(x => x.id);
  else if (name === 'beginner') ids = dataList.filter(x => ['a','k','s'].includes(x.row)).map(x => x.id);
  else if (name === 'mid') ids = dataList.filter(x => ['a','k','s','t','n'].includes(x.row)).map(x => x.id);
  else if (name === 'basic') ids = dataList.filter(x => x.cat === 'basic').map(x => x.id);
  else if (name === 'basic_dakuten') ids = dataList.filter(x => x.cat === 'basic' || x.cat === 'dakuten').map(x => x.id);
  else if (name === 'all') ids = dataList.map(x => x.id);
  else if (name === 'confusing') {
    const base = msc === 'katakana'
      ? ['shi','tsu','so','n','ku','ke','ta','fu','wa','u','ra','ko','yu','yo','me']
      : ['nu','me','wa','re','ne','ha','ho','ma','ru','ro','sa','chi','ki','i','ri'];
    ids = base.map(b => prefix + b);
  } else if (name === 'weak') {
    const practiced = dataList.filter(x => {
      const st = getKanaStat(x.id);
      return (st.ok + st.bad > 0) && (st.mastery < 65 || st.bad > st.ok);
    });
    if (practiced.length === 0) { alert(t('alertNoWeak')); return; }
    ids = practiced.map(x => x.id);
  }

  if (ids.length > 0) {
    if (msc === 'katakana') state.selectedKatakana = new Set(ids);
    else state.selected = new Set(ids);
    renderSubsetModalBody();
  }
}

function exportProgressJson() {
  const payload = JSON.stringify(JSON.parse(buildPayload()), null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `kana-keiko-progress-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importProgressJson(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.selected) && !parsed.stats)) {
        alert(t('alertImportBad'));
        return;
      }
      applyLoadedObject(parsed);
      session.seenWordKeys.clear();
      session.recentIds = [];
      session.recentWords = [];
      session.currentWord = null;
      applyStaticI18n();
      applyThemeAndFont();
      updateScriptHeaderUI();
      updateStatsBar();
      scheduleSave(true);
      flushSaveNow();
      if (modalEl.classList.contains('open')) renderSubsetModalBody();
      startTurn(false);
      alert(t('alertImportOk'));
    } catch (_) {
      alert(t('alertImportBad'));
    }
  };
  reader.readAsText(file);
}

// ============================================================================
// 9. EVENT WIRING & KEYBOARD SHORTCUTS
// ============================================================================
document.querySelectorAll('#scriptSwitcher .script-btn').forEach(btn => {
  btn.onclick = () => {
    const sc = btn.dataset.script;
    if (state.script === sc) return;
    state.script = sc;
    if (sc !== 'mixed') {
      session.exploreScript = sc;
      const cur = KANA_BY_ID[session.exploreId];
      session.exploreId = cur ? (sc === 'katakana' ? 'kt_' + cur.baseId : cur.baseId) : (sc === 'katakana' ? 'kt_a' : 'a');
    }
    session.recentIds = [];
    session.currentWord = null;
    updateScriptHeaderUI();
    updateStatsBar();
    scheduleSave();
    startTurn(false);
  };
});

document.querySelectorAll('#navModes .mode-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#navModes .mode-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.mode = btn.dataset.mode;
    startTurn(false);
  };
});

document.getElementById('btnOpenSubset').onclick = openSubsetModal;
document.getElementById('btnCloseSubset').onclick = closeSubsetModal;
document.getElementById('btnApplySubset').onclick = closeSubsetModal;
modalEl.addEventListener('click', (e) => { if (e.target === modalEl) closeSubsetModal(); });

document.querySelectorAll('#modalScriptTabs button').forEach(b => {
  b.onclick = () => { session.modalScript = b.dataset.mscript; renderSubsetModalBody(); };
});
document.querySelectorAll('#subsetTabs button').forEach(b => {
  b.onclick = () => { session.modalTab = b.dataset.cat; renderSubsetModalBody(); };
});

function triggerImportFile() {
  const inp = document.getElementById('importFileInput');
  inp.value = '';
  inp.click();
}

function handleResetProgress() {
  if (confirm(t('confirmReset'))) {
    state.stats = {};
    state.bestStreak = 0;
    session.streak = 0;
    session.ok = 0;
    session.total = 0;
    session.seenWordKeys.clear();
    session.recentIds = [];
    session.recentWords = [];
    session.currentWord = null;
    updateStatsBar();
    scheduleSave(true);
    flushSaveNow();
    if (modalEl.classList.contains('open')) renderSubsetModalBody();
    startTurn(false);
  }
}

function closeSyncPopover() {
  const pop = document.getElementById('syncPopover');
  const btn = document.getElementById('syncBadge');
  if (pop) pop.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

document.getElementById('syncBadge').onclick = (e) => {
  e.stopPropagation();
  const pop = document.getElementById('syncPopover');
  const btn = document.getElementById('syncBadge');
  const willOpen = pop.classList.contains('hidden');
  pop.classList.toggle('hidden', !willOpen);
  btn.setAttribute('aria-expanded', String(willOpen));
};

document.addEventListener('click', (e) => {
  const wrap = document.getElementById('syncMenuWrap');
  if (wrap && !wrap.contains(e.target)) closeSyncPopover();
});

document.getElementById('btnPopExport').onclick = () => { closeSyncPopover(); exportProgressJson(); };
document.getElementById('btnPopImport').onclick = () => { closeSyncPopover(); triggerImportFile(); };
document.getElementById('btnPopReset').onclick = () => { closeSyncPopover(); handleResetProgress(); };

document.getElementById('btnExportProgress').onclick = exportProgressJson;
document.getElementById('btnImportProgress').onclick = triggerImportFile;
document.getElementById('importFileInput').onchange = (e) => {
  if (e.target.files && e.target.files[0]) importProgressJson(e.target.files[0]);
};

document.getElementById('btnResetProgress').onclick = handleResetProgress;

document.getElementById('btnToggleMobileSettings').onclick = () => {
  const panel = document.getElementById('settingsInline');
  const btn = document.getElementById('btnToggleMobileSettings');
  const open = panel.classList.toggle('open');
  btn.classList.toggle('active', open);
};

document.getElementById('btnLang').onclick = () => {
  const idx = KANA_I18N.supported.indexOf(currentLang);
  currentLang = KANA_I18N.supported[(idx + 1) % KANA_I18N.supported.length];
  state.settings.lang = currentLang;
  try { localStorage.setItem('kana_keiko_lang', currentLang); } catch (_) {}
  applyStaticI18n();
  applyThemeAndFont();
  detectJapaneseVoice();
  scheduleSave();
  if (modalEl.classList.contains('open')) renderSubsetModalBody();
  renderMode();
};

function unlockIosAudioOnce() {
  ensurePlaybackAudioSession();
  try { getAudioCtx(); } catch (_) {}
  if (IS_IOS) {
    initIosHtmlAudio();
    getKanaAudioEl();
    if ('speechSynthesis' in window) {
      try {
        detectJapaneseVoice();
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      } catch (_) {}
    }
  }
  window.removeEventListener('touchend', unlockIosAudioOnce);
  window.removeEventListener('click', unlockIosAudioOnce);
}
window.addEventListener('touchend', unlockIosAudioOnce, { passive: true });
window.addEventListener('click', unlockIosAudioOnce, { passive: true });

document.getElementById('btnTheme').onclick = () => {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  applyThemeAndFont();
  scheduleSave();
  if (state.mode === 'draw') renderMode();
};

document.getElementById('voiceSelect').onchange = (e) => {
  localVoiceName = e.target.value;
  try { localStorage.setItem('kana_keiko_voice_local', localVoiceName); } catch (_) {}
  if (!IS_IOS && e.target.value !== VOICE_MP3_MODE) {
    state.settings.voiceName = e.target.value;
    scheduleSave();
  }
  detectJapaneseVoice();
  if (state.mode === 'typing' && state.settings.typingSubmode === 'word' && session.currentWord) {
    speakWord(session.currentWord);
  } else {
    speakWord('さくら');
  }
};

document.getElementById('fontSelect').onchange = (e) => {
  state.settings.font = e.target.value;
  applyThemeAndFont();
  scheduleSave();
  renderMode();
};

document.getElementById('btnAutoAudio').onclick = () => {
  state.settings.autoAudio = !state.settings.autoAudio;
  applyThemeAndFont();
  scheduleSave();
};

document.getElementById('btnSfx').onclick = () => {
  state.settings.sfx = !state.settings.sfx;
  applyThemeAndFont();
  scheduleSave();
};

document.getElementById('btnSmartReview').onclick = () => {
  state.settings.smartReview = !state.settings.smartReview;
  applyThemeAndFont();
  scheduleSave();
};

let quickTypeBuf = '';
let quickTypeTimer = null;

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSyncPopover();
  if (modalEl.classList.contains('open')) {
    if (e.key === 'Escape') closeSubsetModal();
    return;
  }
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

  if (e.key === 'Enter' && state.mode === 'typing' && state.settings.typingSubmode === 'word' && session.answered) {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag !== 'BUTTON' && tag !== 'SELECT') {
      e.preventDefault();
      const skipBtn = document.getElementById('btnWordSkip');
      if (skipBtn) skipBtn.click();
      return;
    }
  }

  if (e.code === 'Space') {
    e.preventDefault();
    if (state.mode === 'typing' && state.settings.typingSubmode === 'word' && session.currentWord) {
      speakWord(session.currentWord);
    } else if (session.current) {
      speakKana(session.current, state.mode === 'listen' && state.settings.listenSlow);
    }
    return;
  }
  if (e.key === 'ArrowRight') {
    if (state.mode === 'typing' && state.settings.typingSubmode === 'word') {
      const skipBtn = document.getElementById('btnWordSkip');
      if (skipBtn) skipBtn.click();
    } else if (state.mode !== 'explore') {
      startTurn();
    }
    return;
  }
  if (e.key.toLowerCase() === 'h' && (state.mode === 'romaji-table' || state.mode === 'kana-table')) {
    const hb = document.getElementById('btnHintPrompt');
    if (hb) hb.click();
    return;
  }

  if (/^[0-9]$/.test(e.key)) {
    const grid = document.querySelector('.choices-grid');
    if (grid) {
      const cards = grid.querySelectorAll('.choice-card');
      const idx = grid.classList.contains('grid-10')
        ? parseInt(e.key, 10)
        : (e.key === '0' ? -1 : parseInt(e.key, 10) - 1);
      if (idx >= 0 && cards[idx]) cards[idx].click();
      return;
    }
  }

  if (state.mode === 'romaji-table' && /^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
    clearTimeout(quickTypeTimer);
    quickTypeBuf += e.key.toLowerCase();
    quickTypeTimer = setTimeout(() => { quickTypeBuf = ''; }, 900);

    if (session.current && session.current.alt.includes(quickTypeBuf)) {
      const btn = document.querySelector(`.phoneme-btn[data-base-id="${session.current.baseId}"]`);
      quickTypeBuf = '';
      if (btn) btn.click();
    }
  }
});

// ============================================================================
// 10. BOOTSTRAP
// ============================================================================
(async function init() {
  applyStaticI18n();
  await loadState();
  updateStatsBar();
  startTurn();
})();
