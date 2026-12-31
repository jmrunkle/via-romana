/* ==========================================================================
   Via Romana — Atomic Mastery Engine, 7-Word Batches & Trace-Typing
   Kid-friendly single-fact ladder (applied globally):
     1. Word Lesson (inline SVG illustration, kid mnemonic, color-coded endings)
     2. Meaning Match (LA → EN, clean Nominative only, ×2)
     3. Latin Recall · Stage 1 (EN → LA Tap, ×1)
     4. Nominative Ending (stem + ending split, ×1)
     5. Genitive Ending (separate atomic fact, ×1 — skipped for indeclinables)
     6. Latin Recall · Stage 2 (EN → LA Typed Capstone, ×1)
     ★ Post-Mastery Bonus: Gender (separate standalone 1-tap skill)
   Wrong answers reveal a faded dotted-outline trace-typing guide.
   ========================================================================== */

import { getIllustrationSvg } from './illustrations.js?v=7';

const DAY_MS = 24 * 60 * 60 * 1000;

export const MASTERY_THRESHOLD = 0.8;
export const MASTERY_WINDOW = 10;
export const BATCH_SIZE = 7;
export const MEANING_TARGET = 2;
export const RECALL_TAP_TARGET = 1;
export const NOM_TARGET = 1;
export const GEN_TARGET = 1;
export const RECALL_TYPE_TARGET = 1;
export const GENDER_TARGET = 1;
export const DAILY_DRILL_SIZE = 10;
export const MAX_NEW_PER_DAILY = 4;

/* ==========================================================================
   Entry Classification & 7-Word Balanced Batching
   ========================================================================== */

export function entryHasGenitive(entry) {
  const gen = String(entry?.gen ?? '').trim().toLowerCase();
  if (!gen || gen === 'indecl.' || gen === 'indecl') return false;
  return ['m', 'f', 'n', 'c'].includes(entry?.gender);
}

export function entryHasGender(entry) {
  return ['m', 'f', 'n'].includes(entry?.gender);
}

export function splitLessonIntoBatches(entries, maxSize = BATCH_SIZE) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return [];
  const numBatches = Math.max(1, Math.ceil(list.length / maxSize));
  const base = Math.floor(list.length / numBatches);
  const rem = list.length % numBatches;
  const batches = [];
  let cursor = 0;
  for (let i = 0; i < numBatches; i++) {
    const size = base + (i < rem ? 1 : 0);
    const slice = list.slice(cursor, cursor + size);
    const startNum = cursor + 1;
    const endNum = cursor + slice.length;
    batches.push({
      index: i,
      startNum,
      endNum,
      label: numBatches === 1 ? `All (${slice.length})` : `Group ${i + 1} · ${startNum}–${endNum}`,
      shortLabel: numBatches === 1 ? 'All' : `Group ${i + 1}`,
      entries: slice,
    });
    cursor += size;
  }
  return batches;
}

/* ==========================================================================
   Word Evidence Records & SRS Scheduler
   ========================================================================== */

export function defaultWordRecord() {
  return {
    state: 'new', // 'new' | 'learning' | 'mastered'
    introducedAt: 0,
    meaningStreak: 0,
    recallTapStreak: 0,
    nomStreak: 0,
    genStreak: 0,
    recallTypeStreak: 0,
    genderStreak: 0, // Separate post-mastery bonus skill
    attempts: 0,
    correct: 0,
    recent: [],
    missCount: 0,
    consecutiveMisses: 0,
    weakSkills: { meaning: 0, recall: 0, form: 0 },
    reps: 0,
    intervalDays: 0,
    ease: 2.5,
    dueAt: 0,
    lastReviewedAt: 0,
  };
}

export function getWordRecord(profile, entryId) {
  const stored = profile?.words?.[entryId];
  if (!stored || typeof stored !== 'object') return defaultWordRecord();
  const base = defaultWordRecord();
  const legacyForm = Number(stored.formStreak) || 0;
  return {
    ...base,
    ...stored,
    nomStreak: stored.nomStreak !== undefined ? Number(stored.nomStreak) || 0 : legacyForm,
    genStreak: stored.genStreak !== undefined ? Number(stored.genStreak) || 0 : legacyForm,
    genderStreak: Number(stored.genderStreak) || 0,
    recent: Array.isArray(stored.recent) ? stored.recent.slice(-MASTERY_WINDOW) : [],
    weakSkills: {
      meaning: Number(stored.weakSkills?.meaning) || 0,
      recall: Number(stored.weakSkills?.recall) || 0,
      form: Number(stored.weakSkills?.form) || 0,
    },
  };
}

function ensureProfileWord(profile, entryId) {
  if (!profile.words || typeof profile.words !== 'object') {
    profile.words = {};
  }
  const rec = getWordRecord(profile, entryId);
  profile.words[entryId] = rec;
  return rec;
}

export function getWordAccuracy(rec) {
  const recent = Array.isArray(rec?.recent) ? rec.recent : [];
  if (recent.length === 0) return 0;
  const hits = recent.reduce((acc, v) => acc + (v ? 1 : 0), 0);
  return hits / recent.length;
}

export function isWordMastered(rec) {
  return Boolean(rec && rec.state === 'mastered');
}

export function isWordProblem(rec) {
  if (!rec || (Number(rec.attempts) || 0) <= 0) return false;
  if ((Number(rec.consecutiveMisses) || 0) >= 1) return true;
  return (Number(rec.missCount) || 0) >= 2 && getWordAccuracy(rec) < 0.75;
}

export function isWordDue(rec, now = Date.now()) {
  return Boolean(
    rec &&
      Number(rec.lastReviewedAt) > 0 &&
      Number(rec.dueAt) > 0 &&
      Number(rec.dueAt) <= now
  );
}

export function getWordProgressSteps(rec, entry = null) {
  const r = rec || defaultWordRecord();
  const hasGen = entry ? entryHasGenitive(entry) : true;
  const meaning = (Number(r.meaningStreak) || 0) >= MEANING_TARGET;
  const recallTap = (Number(r.recallTapStreak) || 0) >= RECALL_TAP_TARGET;
  const nom = (Number(r.nomStreak) || 0) >= NOM_TARGET;
  const gen = !hasGen || (Number(r.genStreak) || 0) >= GEN_TARGET;
  const recallType = (Number(r.recallTypeStreak) || 0) >= RECALL_TYPE_TARGET;
  const genderBonus = (Number(r.genderStreak) || 0) >= GENDER_TARGET;
  const coreList = hasGen ? [meaning, recallTap, nom, gen, recallType] : [meaning, recallTap, nom, recallType];
  const done = coreList.filter(Boolean).length;
  return {
    done,
    total: coreList.length,
    hasGen,
    genderBonus,
    skills: { meaning, recallTap, nom, gen, recallType },
  };
}

export function markWordIntroduced(profile, entryId, now = Date.now()) {
  if (!profile || !entryId) return null;
  const rec = ensureProfileWord(profile, entryId);
  if (rec.state === 'new') {
    rec.state = 'learning';
    rec.introducedAt = rec.introducedAt || now;
  }
  return rec;
}

export function clearRemediationFlag(profile, entryId) {
  if (!profile || !entryId) return null;
  const rec = ensureProfileWord(profile, entryId);
  if (rec.consecutiveMisses >= 2) {
    rec.consecutiveMisses = 1;
  }
  return rec;
}

function skillGroupFor(skill) {
  if (skill === 'meaning') return 'meaning';
  if (skill === 'nom' || skill === 'gen' || skill === 'form' || skill === 'gender') return 'form';
  return 'recall';
}

export function recordSkillResult(profile, entryId, skill, isCorrect, now = Date.now(), entry = null) {
  if (!profile || !entryId) return { rec: null, becameMastered: false, earnedGenderBonus: false };
  const rec = ensureProfileWord(profile, entryId);
  const wasMastered = rec.state === 'mastered';
  const hadGender = (Number(rec.genderStreak) || 0) >= GENDER_TARGET;

  if (skill === 'gender') {
    // Gender is an optional post-mastery bonus skill; it never blocks or demotes core mastery
    rec.lastReviewedAt = now;
    if (isCorrect) {
      rec.genderStreak = (Number(rec.genderStreak) || 0) + 1;
    } else {
      rec.genderStreak = 0;
    }
    return {
      rec,
      becameMastered: false,
      lostMastery: false,
      earnedGenderBonus: !hadGender && rec.genderStreak >= GENDER_TARGET,
    };
  }

  if (rec.state === 'new') {
    rec.state = 'learning';
    rec.introducedAt = rec.introducedAt || now;
  }

  rec.attempts = (Number(rec.attempts) || 0) + 1;
  rec.recent = Array.isArray(rec.recent) ? rec.recent.slice(-(MASTERY_WINDOW - 1)) : [];
  rec.recent.push(isCorrect ? 1 : 0);
  rec.lastReviewedAt = now;

  if (isCorrect) {
    rec.correct = (Number(rec.correct) || 0) + 1;
    rec.consecutiveMisses = 0;

    if (skill === 'meaning') rec.meaningStreak = (Number(rec.meaningStreak) || 0) + 1;
    else if (skill === 'recall_tap') rec.recallTapStreak = (Number(rec.recallTapStreak) || 0) + 1;
    else if (skill === 'nom') rec.nomStreak = (Number(rec.nomStreak) || 0) + 1;
    else if (skill === 'gen') rec.genStreak = (Number(rec.genStreak) || 0) + 1;
    else if (skill === 'recall_type') rec.recallTypeStreak = (Number(rec.recallTypeStreak) || 0) + 1;

    const reps = Number(rec.reps) || 0;
    let nextInterval;
    if (reps === 0) nextInterval = 1;
    else if (reps === 1) nextInterval = 3;
    else if (reps === 2) nextInterval = 7;
    else if (reps === 3) nextInterval = 14;
    else nextInterval = Math.min(30, Math.round(Math.max(14, Number(rec.intervalDays) || 14) * (Number(rec.ease) || 2.5)));

    rec.reps = reps + 1;
    rec.intervalDays = nextInterval;
    rec.ease = Math.min(2.8, +((Number(rec.ease) || 2.5) + 0.05).toFixed(2));
    rec.dueAt = now + nextInterval * DAY_MS;

    const steps = getWordProgressSteps(rec, entry);
    rec.state = steps.done === steps.total ? 'mastered' : 'learning';
  } else {
    if (skill === 'meaning') rec.meaningStreak = 0;
    else if (skill === 'recall_tap') rec.recallTapStreak = 0;
    else if (skill === 'nom') rec.nomStreak = 0;
    else if (skill === 'gen') rec.genStreak = 0;
    else if (skill === 'recall_type') rec.recallTypeStreak = 0;

    const group = skillGroupFor(skill);
    rec.missCount = (Number(rec.missCount) || 0) + 1;
    rec.consecutiveMisses = (Number(rec.consecutiveMisses) || 0) + 1;
    rec.weakSkills[group] = (Number(rec.weakSkills[group]) || 0) + 1;
    rec.reps = 0;
    rec.intervalDays = 0;
    rec.ease = Math.max(1.3, +((Number(rec.ease) || 2.5) - 0.2).toFixed(2));
    rec.dueAt = now;
    rec.state = 'learning';
  }

  return {
    rec,
    becameMastered: !wasMastered && rec.state === 'mastered',
    lostMastery: wasMastered && rec.state !== 'mastered',
    earnedGenderBonus: false,
  };
}

export function pickSkillForWord(rec, focusMode = 'auto', entry = null) {
  const r = rec || defaultWordRecord();
  const hasGen = entry ? entryHasGenitive(entry) : true;

  if (focusMode === 'meaning') return 'meaning';
  if (focusMode === 'recall') {
    return (Number(r.recallTapStreak) || 0) < RECALL_TAP_TARGET ? 'recall_tap' : 'recall_type';
  }
  if (focusMode === 'nom') return 'nom';
  if (focusMode === 'gen') return hasGen ? 'gen' : 'nom';
  if (focusMode === 'gender') return 'gender';

  if (r.state === 'new') return 'learn';
  if ((Number(r.consecutiveMisses) || 0) >= 2) return 'remediate';

  if (r.state !== 'mastered') {
    if ((Number(r.meaningStreak) || 0) < MEANING_TARGET) return 'meaning';
    if ((Number(r.recallTapStreak) || 0) < RECALL_TAP_TARGET) return 'recall_tap';
    if ((Number(r.nomStreak) || 0) < NOM_TARGET) return 'nom';
    if (hasGen && (Number(r.genStreak) || 0) < GEN_TARGET) return 'gen';
    if ((Number(r.recallTypeStreak) || 0) < RECALL_TYPE_TARGET) return 'recall_type';
  }

  // Mastered SRS review: rotate core atomic skills, biased by weakSkills (never ambushes with Gender)
  const candidates = [
    { skill: 'recall_type', weight: Number(r.weakSkills?.recall) || 0 },
    { skill: 'meaning', weight: Number(r.weakSkills?.meaning) || 0 },
    { skill: 'nom', weight: Number(r.weakSkills?.form) || 0 },
  ];
  if (hasGen) candidates.push({ skill: 'gen', weight: Number(r.weakSkills?.form) || 0 });
  const maxWeak = Math.max(...candidates.map((c) => c.weight));
  if (maxWeak > 0) {
    const top = candidates.filter((c) => c.weight === maxWeak);
    return top[(Number(r.reps) || 0) % top.length].skill;
  }
  return candidates[(Number(r.reps) || 0) % candidates.length].skill;
}

export function skillLabel(skill) {
  if (skill === 'learn') return 'Word Lesson';
  if (skill === 'remediate') return 'Quick Refresher';
  if (skill === 'meaning') return 'Meaning Match (LA → EN)';
  if (skill === 'recall_tap') return 'Latin Recall · Tap';
  if (skill === 'nom') return 'Nominative Ending';
  if (skill === 'gen') return 'Genitive Ending';
  if (skill === 'recall_type') return 'Latin Recall · Type';
  if (skill === 'gender') return 'Gender Bonus';
  return 'Practice';
}

/* ==========================================================================
   Shared Utilities, Badges & Capture-Phase Keyboard Shortcuts
   ========================================================================== */

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function kbdHtml(label, extraClass = '') {
  return `<kbd class="kbd-badge${extraClass ? ` ${extraClass}` : ''}" aria-hidden="true">${escapeHtml(label)}</kbd>`;
}

function shouldIgnoreShortcut(e) {
  if (e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return true;
  if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return true;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (
    active &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      active.tagName === 'SELECT' ||
      active.isContentEditable)
  ) {
    return true;
  }
  const menu = typeof document !== 'undefined' ? document.getElementById('profile-menu') : null;
  if (menu && !menu.hidden) return true;
  return false;
}

function isSpaceKey(e) {
  return e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar' || e.keyCode === 32;
}

function isEnterKey(e) {
  return e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.keyCode === 13;
}

function getDigitIndex(e) {
  if (e.key >= '1' && e.key <= '4') return Number(e.key) - 1;
  if (e.code === 'Numpad1') return 0;
  if (e.code === 'Numpad2') return 1;
  if (e.code === 'Numpad3') return 2;
  if (e.code === 'Numpad4') return 3;
  if (!e.shiftKey) {
    if (e.code === 'Digit1') return 0;
    if (e.code === 'Digit2') return 1;
    if (e.code === 'Digit3') return 2;
    if (e.code === 'Digit4') return 3;
    if (e.keyCode >= 49 && e.keyCode <= 52) return e.keyCode - 49;
  }
  if (e.keyCode >= 97 && e.keyCode <= 100) return e.keyCode - 97;
  return -1;
}

function getGenderKey(e) {
  const lower = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  if (lower === 'm' || lower === 'f' || lower === 'n') return lower;
  if (e.code === 'KeyM') return 'm';
  if (e.code === 'KeyF') return 'f';
  if (e.code === 'KeyN') return 'n';
  return null;
}

let activeShortcutHandler = null;
let shortcutListenersInstalled = false;
let suppressNextSpaceKeyUp = false;

function ensureShortcutListeners() {
  if (shortcutListenersInstalled || typeof document === 'undefined') return;
  shortcutListenersInstalled = true;

  document.addEventListener(
    'keydown',
    (e) => {
      if (!activeShortcutHandler || shouldIgnoreShortcut(e)) return;
      const prevActive = document.activeElement;
      const handled = activeShortcutHandler(e);
      if (handled === true) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (isSpaceKey(e)) {
          suppressNextSpaceKeyUp = true;
        }
        if (
          prevActive &&
          prevActive === document.activeElement &&
          typeof HTMLElement !== 'undefined' &&
          prevActive instanceof HTMLElement &&
          !['INPUT', 'TEXTAREA', 'SELECT'].includes(prevActive.tagName) &&
          !prevActive.isContentEditable
        ) {
          prevActive.blur();
        }
      }
    },
    { capture: true }
  );

  document.addEventListener(
    'keyup',
    (e) => {
      if (suppressNextSpaceKeyUp && isSpaceKey(e)) {
        suppressNextSpaceKeyUp = false;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    { capture: true }
  );
}

function registerDrillShortcut(handler) {
  ensureShortcutListeners();
  activeShortcutHandler = handler;
  return () => {
    if (activeShortcutHandler === handler) {
      activeShortcutHandler = null;
      suppressNextSpaceKeyUp = false;
    }
  };
}

export function stripDiacritics(text) {
  return String(text ?? '')
    .replaceAll('Æ', 'AE')
    .replaceAll('æ', 'ae')
    .replaceAll('Œ', 'OE')
    .replaceAll('œ', 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeSpell(text) {
  return stripDiacritics(String(text ?? '').normalize('NFC'))
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function genderLabel(code) {
  if (code === 'm') return 'm.';
  if (code === 'f') return 'f.';
  if (code === 'n') return 'n.';
  if (code === 'c') return 'c.';
  if (code === 'adj') return 'adj.';
  if (code === 'indecl') return 'indecl.';
  if (code === 'v') return 'v.';
  return '';
}

export function genderFullName(code) {
  if (code === 'm') return 'Masculine';
  if (code === 'f') return 'Feminine';
  if (code === 'n') return 'Neuter';
  if (code === 'c') return 'Common';
  if (code === 'adj') return 'Adjective';
  if (code === 'indecl') return 'Indeclinable';
  if (code === 'v') return 'Verb';
  return '';
}

export function genderBadgeHtml(code) {
  const valid = ['m', 'f', 'n', 'c', 'adj', 'indecl', 'v'];
  if (!valid.includes(code)) return '';
  return `<span class="gender-badge gender-badge--${code}">${escapeHtml(genderLabel(code))}</span>`;
}

export function waxSealSvg(className = 'summary-seal') {
  return `
    <svg class="${escapeHtml(className)}" viewBox="0 0 64 64" role="img" aria-label="Imperial Wax Seal">
      <defs>
        <radialGradient id="sealGradEng" cx="38%" cy="32%" r="68%">
          <stop offset="0%" stop-color="#B03030"/>
          <stop offset="62%" stop-color="#8C2323"/>
          <stop offset="100%" stop-color="#5E1414"/>
        </radialGradient>
      </defs>
      <path d="M32 3c2.4 0 4.2 2 6.5 2.4s4.8-1 6.9.2 2.9 3.6 4.9 4.9 4.6 1.1 5.8 3.2.5 4.9 1.7 6.9 3.6 3.5 3.6 5.9-2 4.2-2.4 6.5 1 4.8-.2 6.9-3.6 2.9-4.9 4.9-1.1 4.6-3.2 5.8-4.9.5-6.9 1.7-3.5 3.6-5.9 3.6-4.2-2-6.5-2.4-4.8 1-6.9-.2-2.9-3.6-4.9-4.9-4.6-1.1-5.8-3.2-.5-4.9-1.7-6.9S2.6 36.4 2.6 34s2-4.2 2.4-6.5-1-4.8.2-6.9 3.6-2.9 4.9-4.9 1.1-4.6 3.2-5.8 4.9-.5 6.9-1.7S29.6 3 32 3z" fill="url(#sealGradEng)" stroke="#5E1414" stroke-width="1"/>
      <circle cx="32" cy="32" r="22" fill="none" stroke="#C59B27" stroke-width="1.6"/>
      <circle cx="32" cy="32" r="19" fill="none" stroke="#5E1414" stroke-width="0.9" opacity="0.6"/>
      <g fill="#C59B27">
        <path d="M18 40c-2.2-1.8-3.2-4.2-3.4-6.8 1.9.8 3.3 2.5 3.8 4.6z"/>
        <path d="M15.1 33.4c-.9-2.5-.6-5.2.6-7.6 1.5 1.5 2.1 3.7 1.7 5.8z"/>
        <path d="M16.2 25.9c.3-2.6 1.8-5 4-6.5.6 2 .1 4.2-1.2 5.9z"/>
        <path d="M46 40c2.2-1.8 3.2-4.2 3.4-6.8-1.9.8-3.3 2.5-3.8 4.6z"/>
        <path d="M48.9 33.4c.9-2.5.6-5.2-.6-7.6-1.5 1.5-2.1 3.7-1.7 5.8z"/>
        <path d="M47.8 25.9c-.3-2.6-1.8-5-4-6.5-.6 2-.1 4.2 1.2 5.9z"/>
      </g>
      <text x="32" y="38.5" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="18" font-weight="700" fill="#F7F3EA">VR</text>
    </svg>
  `;
}

export function shuffle(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function speakLatin(text) {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const cleaned = stripDiacritics(text).trim();
    if (!cleaned) return false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    const voices = window.speechSynthesis.getVoices?.() || [];
    const preferred =
      voices.find((v) => /^la\b/i.test(v.lang)) ||
      voices.find((v) => /^it\b/i.test(v.lang)) ||
      voices.find((v) => /^en\b/i.test(v.lang));
    if (preferred) {
      utterance.voice = preferred;
      utterance.lang = preferred.lang;
    } else {
      utterance.lang = 'la';
    }
    utterance.rate = 0.85;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/* ==========================================================================
   Stem + Ending Color-Coding & Kid-Friendly Visual Helpers
   ========================================================================== */

const NOM_ENDINGS_STRIP = ['ium', 'ius', 'ens', 'io', 'er', 'es', 'is', 'us', 'um', 'a', 'o', 's'];
const GEN_ENDINGS_STRIP = ['eris', 'onis', 'tis', 'ii', 'ei', 'ae', 'is', 'us', 'i'];
const NOM_SWAP_POOL = ['us', 'a', 'um', 'is', 'ius', 'ium', 'ēs', 'ēr', 'io', 'ens'];
const GEN_SWAP_POOL = ['ae', 'ī', 'is', 'iī', 'ūs', 'ēī', 'tis', 'ĕris', 'ōnis'];

function plainLower(text) {
  return stripDiacritics(String(text ?? '').normalize('NFC')).toLowerCase();
}

export function extractEndingFromWord(word, stripList) {
  const nfc = String(word ?? '').trim().normalize('NFC');
  const chars = Array.from(nfc);
  const plain = stripDiacritics(nfc).toLowerCase();
  for (const suffix of stripList) {
    if (plain.endsWith(suffix) && chars.length - suffix.length >= 2) {
      const cut = chars.length - suffix.length;
      return {
        stem: chars.slice(0, cut).join(''),
        ending: chars.slice(cut).join(''),
      };
    }
  }
  return { stem: nfc, ending: '' };
}

function endingFamilyClass(ending) {
  const e = plainLower(ending);
  if (e === 'a' || e === 'ae') return 'a';
  if (e === 'us' || e === 'ius' || e === 'i' || e === 'ii') return 'u';
  if (e === 'um' || e === 'ium') return 'n';
  return 'c';
}

export function splitLemmaHtml(phrase, field = 'nom') {
  const stripList = field === 'gen' ? GEN_ENDINGS_STRIP : NOM_ENDINGS_STRIP;
  const words = String(phrase ?? '').trim().split(/\s+/).filter(Boolean);
  return words
    .map((w) => {
      const { stem, ending } = extractEndingFromWord(w, stripList);
      if (!ending) return `<span class="lemma-stem">${escapeHtml(w)}</span>`;
      const fam = endingFamilyClass(ending);
      return `<span class="lemma-stem">${escapeHtml(stem)}</span><span class="lemma-ending lemma-ending--${fam}">${escapeHtml(ending)}</span>`;
    })
    .join(' ');
}

function stemBlankCueHtml(entry, field = 'nom') {
  const stripList = field === 'gen' ? GEN_ENDINGS_STRIP : NOM_ENDINGS_STRIP;
  const target = field === 'gen' ? entry.gen : entry.nom;
  const words = String(target ?? '').trim().split(/\s+/).filter(Boolean);
  return words
    .map((w) => {
      const { stem, ending } = extractEndingFromWord(w, stripList);
      if (!ending) return `<span class="stem-cue-blank">___</span>`;
      const blank = '_'.repeat(Math.max(2, Array.from(ending).length));
      return `<span class="lemma-stem">${escapeHtml(stem)}</span><span class="stem-cue-blank">${blank}</span>`;
    })
    .join(' ');
}

function englishDisplayHtml(entry, { compact = false } = {}) {
  const main = escapeHtml(entry.english);
  if (!entry.kidGloss) return main;
  return `${main}<span class="kid-gloss${compact ? ' kid-gloss--compact' : ''}">(${escapeHtml(entry.kidGloss)})</span>`;
}

function illustrationHtml(entry, sizeClass = '') {
  const svg = getIllustrationSvg(entry?.icon, `word-illus-svg${sizeClass ? ` ${sizeClass}` : ''}`);
  if (!svg) return '';
  return `<div class="word-illus-wrap">${svg}</div>`;
}

function mnemonicHtml(entry, heading = 'Memory Trick') {
  const hasMnemonic = Boolean(entry?.mnemonic);
  const hasDerivs = Array.isArray(entry?.derivatives) && entry.derivatives.length > 0;
  if (!hasMnemonic && !hasDerivs) return '';
  const chips = hasDerivs
    ? `<div class="derivatives-row mnemonic-chips">${entry.derivatives.map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`).join('')}</div>`
    : '';
  return `
    <div class="mnemonic-box">
      <div class="mnemonic-label">${escapeHtml(heading)}</div>
      ${hasMnemonic ? `<p class="mnemonic-text">${escapeHtml(entry.mnemonic)}</p>` : ''}
      ${chips}
    </div>
  `;
}

/* ==========================================================================
   Ghost-Outline Trace-Typing Guide
   Renders the exact target word in faded dotted-outline characters right
   under the student's typing cursor; letters light up green or red live!
   ========================================================================== */

function buildTraceGhostInner(expectedPlain, typedRaw) {
  const exp = String(expectedPlain || '');
  const typed = stripDiacritics(String(typedRaw || ''));
  let html = '';
  for (let i = 0; i < exp.length; i++) {
    const ch = exp[i];
    const shown = ch === ' ' ? '&nbsp;' : escapeHtml(ch);
    if (i < typed.length) {
      const ok = typed[i].toLowerCase() === ch.toLowerCase();
      html += `<span class="trace-ch ${ok ? 'trace-ch--match' : 'trace-ch--wrong'}">${shown}</span>`;
    } else {
      html += `<span class="trace-ch trace-ch--ghost">${shown}</span>`;
    }
  }
  return html;
}

function buildTraceFormHtml(expectedAccented, currentVal, inputId = 'trace-reinforce-input', promptLabel = null) {
  const expectedPlain = stripDiacritics(expectedAccented).trim().replace(/\s+/g, ' ');
  const isDone = normalizeSpell(currentVal) === normalizeSpell(expectedAccented);
  const label = promptLabel || `Trace the letters right over the outline to lock it in:`;
  return `
    <form class="reinforce-form trace-form" data-testid="reinforce-form" novalidate>
      <p class="spell-prompt">${escapeHtml(label)}</p>
      <div class="trace-input-wrap ${isDone ? 'is-matched' : ''}" data-testid="trace-input-wrap">
        <div class="trace-ghost-layer" data-trace-ghost aria-hidden="true">${buildTraceGhostInner(expectedPlain, currentVal)}</div>
        <label for="${escapeHtml(inputId)}" class="sr-only">Type ${escapeHtml(expectedPlain)} over the outline</label>
        <input id="${escapeHtml(inputId)}"
               class="trace-real-input"
               data-testid="reinforce-input"
               type="text"
               value="${escapeHtml(currentVal)}"
               maxlength="${Math.max(expectedPlain.length + 4, 24)}"
               autocomplete="off"
               autocorrect="off"
               autocapitalize="none"
               spellcheck="false">
      </div>
      <div class="trace-status" data-trace-status aria-live="polite">${isDone ? '✓ Perfect match — press Enter!' : `${expectedPlain.length} letters · no accents needed`}</div>
      <div class="spell-actions">
        <button type="submit" class="btn btn-primary" style="min-width:190px;">Confirm Spelling ${kbdHtml('Enter')}</button>
        <button type="button" class="btn btn-ghost" data-action="skip-reinforce">Skip</button>
      </div>
    </form>
  `;
}

function wireTraceForm(container, expectedAccented, active, destroyedCheck, onMatch) {
  const form = container.querySelector('[data-testid="reinforce-form"]');
  const input = container.querySelector('[data-testid="reinforce-input"]');
  const ghost = container.querySelector('[data-trace-ghost]');
  const wrap = container.querySelector('[data-testid="trace-input-wrap"]');
  const status = container.querySelector('[data-trace-status]');
  if (!form || !input) return;

  const expectedPlain = stripDiacritics(expectedAccented).trim().replace(/\s+/g, ' ');

  const refresh = () => {
    const val = input.value;
    active.spellInput = val;
    if (ghost) ghost.innerHTML = buildTraceGhostInner(expectedPlain, val);
    const matched = normalizeSpell(val) === normalizeSpell(expectedAccented);
    wrap?.classList.toggle('is-matched', matched);
    if (status) {
      if (matched) {
        status.textContent = '✓ Perfect match — press Enter!';
        status.className = 'trace-status is-matched';
      } else {
        const hasWrong = Array.from(stripDiacritics(val)).some(
          (ch, idx) => idx < expectedPlain.length && ch.toLowerCase() !== expectedPlain[idx].toLowerCase()
        );
        status.textContent = hasWrong
          ? 'Check the red letter and keep tracing!'
          : `${expectedPlain.length} letters · no accents needed`;
        status.className = hasWrong ? 'trace-status is-wrong' : 'trace-status';
      }
    }
  };

  input.addEventListener('input', refresh);
  refresh();
  focusLater(input, destroyedCheck);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = input.value;
    active.spellInput = val;
    if (normalizeSpell(val) === normalizeSpell(expectedAccented)) {
      onMatch();
    } else {
      if (status) {
        status.textContent = `Almost! Trace "${expectedPlain}" right over the outline.`;
        status.className = 'trace-status is-wrong';
      }
      input.focus();
    }
  });
}

/* ==========================================================================
   Mastery Breakdown & Progress Strip Helpers
   ========================================================================== */

export function computeLessonMasteryBreakdown(entries, profile) {
  const list = Array.isArray(entries) ? entries : [];
  const totalWords = list.length;
  const neededWords = Math.ceil(MASTERY_THRESHOLD * totalWords);

  let masteredWords = 0;
  let evidenceDone = 0;
  let evidenceTotal = 0;
  let genderBonusCount = 0;
  const skills = { meaning: 0, recallTap: 0, nom: 0, gen: 0, recallType: 0 };
  let genTotal = 0;

  for (const entry of list) {
    const rec = getWordRecord(profile, entry.id);
    const hasGen = entryHasGenitive(entry);
    if (isWordMastered(rec)) masteredWords += 1;
    if ((Number(rec.genderStreak) || 0) >= GENDER_TARGET) genderBonusCount += 1;

    const m = Math.min(Number(rec.meaningStreak) || 0, MEANING_TARGET);
    const rt = Math.min(Number(rec.recallTapStreak) || 0, RECALL_TAP_TARGET);
    const nm = Math.min(Number(rec.nomStreak) || 0, NOM_TARGET);
    const gn = hasGen ? Math.min(Number(rec.genStreak) || 0, GEN_TARGET) : 0;
    const ry = Math.min(Number(rec.recallTypeStreak) || 0, RECALL_TYPE_TARGET);

    evidenceDone += m + rt + nm + gn + ry;
    evidenceTotal += MEANING_TARGET + RECALL_TAP_TARGET + NOM_TARGET + (hasGen ? GEN_TARGET : 0) + RECALL_TYPE_TARGET;

    if (m >= MEANING_TARGET) skills.meaning += 1;
    if (rt >= RECALL_TAP_TARGET) skills.recallTap += 1;
    if (nm >= NOM_TARGET) skills.nom += 1;
    if (hasGen) {
      genTotal += 1;
      if (gn >= GEN_TARGET) skills.gen += 1;
    }
    if (ry >= RECALL_TYPE_TARGET) skills.recallType += 1;
  }

  return {
    totalWords,
    genTotal,
    masteredWords,
    neededWords,
    masteredPct: totalWords > 0 ? Math.round((masteredWords / totalWords) * 100) : 0,
    evidenceDone,
    evidenceTotal,
    evidencePct: evidenceTotal > 0 ? Math.round((evidenceDone / evidenceTotal) * 100) : 0,
    genderBonusCount,
    skills,
  };
}

function skillDotsHtml(rec, entry = null, activeSkill = null) {
  const r = rec || defaultWordRecord();
  const steps = getWordProgressSteps(r, entry);
  const meaningCur = Math.min(Number(r.meaningStreak) || 0, MEANING_TARGET);
  const items = [
    {
      label: steps.skills.meaning ? 'Meaning' : `Mean ${meaningCur}/${MEANING_TARGET}`,
      done: steps.skills.meaning,
      current: activeSkill === 'meaning',
      title: `Meaning Match (${meaningCur}/${MEANING_TARGET})`,
    },
    {
      label: 'Tap',
      done: steps.skills.recallTap,
      current: activeSkill === 'recall_tap',
      title: `Latin Recall · Tap (${steps.skills.recallTap ? 1 : 0}/1)`,
    },
    {
      label: 'Nom',
      done: steps.skills.nom,
      current: activeSkill === 'nom',
      title: `Nominative Ending (${steps.skills.nom ? 1 : 0}/1)`,
    },
  ];
  if (steps.hasGen) {
    items.push({
      label: 'Gen',
      done: steps.skills.gen,
      current: activeSkill === 'gen',
      title: `Genitive Ending (${steps.skills.gen ? 1 : 0}/1)`,
    });
  }
  items.push({
    label: 'Type',
    done: steps.skills.recallType,
    current: activeSkill === 'recall_type',
    title: `Latin Recall · Type (${steps.skills.recallType ? 1 : 0}/1)`,
  });

  const starBadge = isWordMastered(r)
    ? `<span class="skill-dot-pill is-mastered-star">★ Mastered</span>`
    : '';
  const genderBadge = steps.genderBonus
    ? `<span class="skill-dot-pill is-gender-bonus" title="Gender Bonus earned">✦ ${escapeHtml(genderLabel(entry?.gender || ''))}</span>`
    : '';

  return `
    <div class="skill-dots" aria-label="Word mastery steps ${steps.done} of ${steps.total}">
      ${starBadge}
      ${items
        .map(
          (item) =>
            `<span class="skill-dot-pill ${item.done ? 'is-done' : ''}${item.current ? ' is-current' : ''}" title="${escapeHtml(item.title)}">${item.done ? '✓ ' : ''}${escapeHtml(item.label)}</span>`
        )
        .join('')}
      ${genderBadge}
    </div>
  `;
}

function renderMasteryBreakdownHtml(breakdown, { heading = 'Group Mastery', summaryMode = false } = {}) {
  const sealed = breakdown.masteredWords >= breakdown.neededWords && breakdown.totalWords > 0;
  const subText = sealed
    ? '✓ 80% reached — milestone unlocked!'
    : `Need ${breakdown.neededWords} of ${breakdown.totalWords} (80%)`;
  return `
    <div class="${summaryMode ? 'summary-mastery-panel' : 'mastery-tracker-box'}" data-testid="${summaryMode ? 'summary-mastery-panel' : 'mastery-tracker'}">
      <div class="mastery-tracker-head">
        <span class="mastery-tracker-title">${escapeHtml(heading)}</span>
        <span class="mastery-tracker-count">${breakdown.masteredWords} / ${breakdown.totalWords} <small>(${breakdown.masteredPct}%)</small></span>
      </div>
      <div class="mastery-tracker-sub">${escapeHtml(subText)}</div>
      <div class="mastery-evidence-wrap">
        <div class="mastery-evidence-meta">
          <span>Proof checks</span>
          <strong>${breakdown.evidenceDone} / ${breakdown.evidenceTotal} (${breakdown.evidencePct}%)</strong>
        </div>
        <div class="progress-track mastery-evidence-track">
          <div class="progress-fill mastery-evidence-fill" style="width:${breakdown.evidencePct}%"></div>
          <span class="mastery-goal-tick" style="left:80%" title="80% goal" aria-hidden="true"></span>
        </div>
      </div>
      <div class="mastery-skill-grid">
        <span class="mastery-skill-chip ${breakdown.skills.meaning >= breakdown.totalWords && breakdown.totalWords > 0 ? 'is-done' : ''}">Mean <strong>${breakdown.skills.meaning}/${breakdown.totalWords}</strong></span>
        <span class="mastery-skill-chip ${breakdown.skills.recallTap >= breakdown.totalWords && breakdown.totalWords > 0 ? 'is-done' : ''}">Tap <strong>${breakdown.skills.recallTap}/${breakdown.totalWords}</strong></span>
        <span class="mastery-skill-chip ${breakdown.skills.nom >= breakdown.totalWords && breakdown.totalWords > 0 ? 'is-done' : ''}">Nom <strong>${breakdown.skills.nom}/${breakdown.totalWords}</strong></span>
        ${breakdown.genTotal > 0 ? `<span class="mastery-skill-chip ${breakdown.skills.gen >= breakdown.genTotal ? 'is-done' : ''}">Gen <strong>${breakdown.skills.gen}/${breakdown.genTotal}</strong></span>` : ''}
        <span class="mastery-skill-chip ${breakdown.skills.recallType >= breakdown.totalWords && breakdown.totalWords > 0 ? 'is-done' : ''}">Type <strong>${breakdown.skills.recallType}/${breakdown.totalWords}</strong></span>
      </div>
    </div>
  `;
}

function renderBankProgressHtml(bank, { summaryMode = false } = {}) {
  if (!bank) return '';
  const bankPct = bank.bankTotal > 0 ? Math.round((bank.bankMastered / bank.bankTotal) * 100) : 0;
  const frontierText = bank.frontierLesson
    ? `Lesson ${bank.frontierLesson.lessonNumber}: ${bank.frontierMastered}/${bank.frontierTotal} (need ${bank.frontierNeeded})`
    : '';
  return `
    <div class="${summaryMode ? 'summary-mastery-panel' : 'mastery-tracker-box'}" data-testid="${summaryMode ? 'summary-mastery-panel' : 'mastery-tracker'}">
      <div class="mastery-tracker-head">
        <span class="mastery-tracker-title">Unlocked Bank</span>
        <span class="mastery-tracker-count">${bank.bankMastered} / ${bank.bankTotal} <small>(${bankPct}%)</small></span>
      </div>
      ${frontierText ? `<div class="mastery-tracker-sub">${escapeHtml(frontierText)}</div>` : ''}
      <div class="mastery-evidence-wrap">
        <div class="progress-track mastery-evidence-track">
          <div class="progress-fill mastery-evidence-fill" style="width:${bankPct}%"></div>
          <span class="mastery-goal-tick" style="left:80%" title="80% unlock goal" aria-hidden="true"></span>
        </div>
      </div>
      <div class="mastery-skill-grid">
        <span class="mastery-skill-chip ${bank.problemCount > 0 ? 'is-problem' : 'is-done'}">Trouble <strong>${bank.problemCount}</strong></span>
        <span class="mastery-skill-chip">Due <strong>${bank.dueCount}</strong></span>
      </div>
    </div>
  `;
}

function masteredBadgeHtml(becameMastered) {
  return becameMastered ? `<span class="skill-dot-pill is-mastered-star" data-testid="word-mastered-pill">★ Word Mastered!</span>` : '';
}

function buildFirstLetterHint(text) {
  const words = stripDiacritics(text).trim().split(/\s+/).filter(Boolean);
  return words
    .map((w) => (w.length <= 1 ? w : `${w[0]}${'_'.repeat(Math.min(w.length - 1, 8))}`))
    .join('  ');
}

function focusLater(el, destroyedCheck) {
  if (!el) return;
  setTimeout(() => {
    if (destroyedCheck() || !el.isConnected) return;
    el.focus();
    const len = el.value?.length || 0;
    try {
      el.setSelectionRange(len, len);
    } catch {
      // Ignore selection errors
    }
  }, 0);
}

/* ==========================================================================
   Distractor Generators
   ========================================================================== */

export function selectWordDistractors(target, pool, profile, count = 3) {
  const targetEng = normalizeSpell(target.english);
  const targetNom = normalizeSpell(target.nom);
  const seenEng = new Set([targetEng]);
  const seenNom = new Set([targetNom]);

  const candidates = [];
  const seenIds = new Set([target.id]);
  for (const item of pool) {
    if (!item || !item.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    const engKey = normalizeSpell(item.english);
    const nomKey = normalizeSpell(item.nom);
    if (!engKey || !nomKey) continue;
    if (seenEng.has(engKey) || seenNom.has(nomKey)) continue;
    const rec = profile?.words?.[item.id];
    const missWeight = (Number(rec?.missCount) || 0) * 2;
    const sameLessonBonus = item.lessonId && target.lessonId && item.lessonId === target.lessonId ? 4 : 0;
    const prefixBonus = String(item.id).split('_')[0] === String(target.id).split('_')[0] ? 4 : 0;
    candidates.push({
      item,
      engKey,
      nomKey,
      weight: 1 + missWeight + Math.max(sameLessonBonus, prefixBonus),
    });
  }

  const picked = [];
  const remaining = candidates.slice();
  while (picked.length < count && remaining.length > 0) {
    const totalWeight = remaining.reduce((sum, c) => sum + c.weight, 0);
    let roll = Math.random() * totalWeight;
    let idx = remaining.length - 1;
    for (let i = 0; i < remaining.length; i++) {
      roll -= remaining[i].weight;
      if (roll <= 0) {
        idx = i;
        break;
      }
    }
    const chosen = remaining.splice(idx, 1)[0];
    if (seenEng.has(chosen.engKey) || seenNom.has(chosen.nomKey)) continue;
    seenEng.add(chosen.engKey);
    seenNom.add(chosen.nomKey);
    picked.push(chosen.item);
  }

  return picked;
}

export function combineStemAndEnding(stem, ending) {
  if (!stem || !ending) return null;
  const stemPlain = plainLower(stem);
  const endPlain = plainLower(ending);
  const stemLast = stemPlain.slice(-1);

  if (stemLast === 'i' && endPlain.startsWith('i') && endPlain !== 'i') return null;
  if (stemLast === 'r' && (endPlain.startsWith('r') || endPlain.startsWith('er'))) return null;
  if (stemLast === 't' && endPlain.startsWith('t')) return null;
  if (stemLast === 'n' && endPlain.startsWith('on')) return null;
  if (stemLast === 'e' && endPlain.startsWith('e')) return null;

  return `${stem}${ending}`;
}

export function collectLessonEndings(entries, field, stripList, fallbackPool) {
  const seen = new Set();
  const observed = [];
  for (const item of entries) {
    const words = String(item[field] ?? '').trim().split(/\s+/).filter(Boolean);
    for (const w of words) {
      const { ending } = extractEndingFromWord(w, stripList);
      if (!ending) continue;
      const key = plainLower(ending);
      if (key === 's' || key === 'tis') continue;
      if (!seen.has(key)) {
        seen.add(key);
        observed.push(ending);
      }
    }
  }

  const backup = [];
  for (const ending of fallbackPool) {
    const key = plainLower(ending);
    if (key === 's' || key === 'tis') continue;
    if (!seen.has(key)) {
      seen.add(key);
      backup.push(ending);
    }
  }

  return [...shuffle(observed), ...shuffle(backup)];
}

export function generateFormDistractors(entry, entries, field) {
  const isGen = field === 'gen';
  const stripList = isGen ? GEN_ENDINGS_STRIP : NOM_ENDINGS_STRIP;
  const fallbackPool = isGen ? GEN_SWAP_POOL : NOM_SWAP_POOL;
  const target = String(entry[field] ?? '').trim().normalize('NFC');
  const words = target.split(/\s+/).filter(Boolean);
  const parts = words.map((w) => extractEndingFromWord(w, stripList));

  const seenPlain = new Set([plainLower(target)]);
  const distractors = [];

  const tryAdd = (candidate) => {
    if (!candidate) return false;
    const key = plainLower(candidate);
    if (!key || seenPlain.has(key)) return false;
    seenPlain.add(key);
    distractors.push(candidate);
    return true;
  };

  if (isGen) {
    const nomWords = String(entry.nom ?? '').trim().normalize('NFC').split(/\s+/).filter(Boolean);
    if (nomWords.length === words.length && nomWords.length > 0) {
      const nomParts = nomWords.map((w) => extractEndingFromWord(w, NOM_ENDINGS_STRIP));
      const stemDiffers = nomParts.some((np, i) => plainLower(np.stem) !== plainLower(parts[i].stem));
      if (stemDiffers) {
        const genPool = shuffle(collectLessonEndings(entries, 'gen', GEN_ENDINGS_STRIP, GEN_SWAP_POOL));
        for (const ending of genPool) {
          const builtWords = nomParts.map((np) => combineStemAndEnding(np.stem, ending));
          if (builtWords.every(Boolean) && tryAdd(builtWords.join(' '))) {
            break;
          }
        }
      }
    }
  }

  const candidateEndings = collectLessonEndings(entries, field, stripList, fallbackPool);
  for (const ending of candidateEndings) {
    if (distractors.length >= 3) break;
    const builtWords = parts.map((p) => combineStemAndEnding(p.stem, ending));
    if (builtWords.every(Boolean)) {
      tryAdd(builtWords.join(' '));
    }
  }

  if (distractors.length < 3) {
    for (const ending of fallbackPool) {
      if (distractors.length >= 3) break;
      const builtWords = parts.map((p) => `${p.stem}${ending}`);
      tryAdd(builtWords.join(' '));
    }
  }

  return distractors.slice(0, 3);
}

/* ==========================================================================
   Shared Summary Card
   ========================================================================== */

function renderSummaryCard({
  container,
  title,
  scoreText,
  subtitle,
  lessonSealedNow,
  lessonAlreadySealed,
  batchUnlockedNow,
  unlockedLessons = [],
  unlockedCities = [],
  masteryPanelHtml = '',
  cityName,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
  onMap,
}) {
  const showSeal = lessonSealedNow || lessonAlreadySealed;
  const unlockItems = [];
  for (const l of unlockedLessons) unlockItems.push(`Lesson ${l.lessonNumber}: ${l.title}`);
  for (const c of unlockedCities) unlockItems.push(`City Unlocked: ${c}`);
  const unlockHtml = unlockItems.length
    ? `<div class="summary-unlock-notice" data-testid="unlock-notice">
         <strong>80% Mastery Reached!</strong> Unlocked ${unlockItems.map((u) => escapeHtml(u)).join(' · ')}
       </div>`
    : batchUnlockedNow
      ? `<div class="summary-unlock-notice" data-testid="unlock-notice">
           <strong>Group Milestone Earned!</strong> The next word group is now open!
         </div>`
      : '';

  container.innerHTML = `
    <div class="marble-card marble-card--crimson summary-card" data-testid="drill-summary">
      ${showSeal ? waxSealSvg('summary-seal') : ''}
      <h2>${escapeHtml(title)}</h2>
      <div class="summary-score">${escapeHtml(scoreText)}</div>
      <p class="card-note">${escapeHtml(subtitle)}</p>
      ${masteryPanelHtml}
      ${unlockHtml}
      ${
        lessonSealedNow
          ? `<div class="summary-seal-notice">
               Imperial Wax Seal earned! <strong>${escapeHtml(cityName)}</strong> has been stamped on your Empire Map.
             </div>`
          : lessonAlreadySealed
            ? `<div class="summary-seal-notice">
                 80%+ of this lesson is objectively mastered — it carries the Imperial Wax Seal.
               </div>`
            : ''
      }
      <div class="summary-actions">
        ${primaryLabel ? `<button type="button" class="btn btn-primary" data-action="summary-primary">${escapeHtml(primaryLabel)} ${kbdHtml('Enter')}</button>` : ''}
        ${secondaryLabel ? `<button type="button" class="btn btn-gold" data-action="summary-secondary">${escapeHtml(secondaryLabel)}</button>` : ''}
        <button type="button" class="btn btn-slate" data-action="map">Return to Empire Map</button>
      </div>
    </div>
  `;

  container.querySelector('[data-action="summary-primary"]')?.addEventListener('click', onPrimary);
  container.querySelector('[data-action="summary-secondary"]')?.addEventListener('click', onSecondary);
  container.querySelector('[data-action="map"]')?.addEventListener('click', onMap);
}

/* ==========================================================================
   Stage 1: Word Lesson (Illustrations, Color-Coded Endings & Kid Mnemonics)
   ========================================================================== */

export function renderWordLesson(container, ctx) {
  const {
    lesson,
    batchEntries = null,
    batchLabel = null,
    sidebarSlot = null,
    isAutoAudio = () => false,
    getProfile,
    onIntroduceWord,
    onSwitchMode,
    onBackToMap,
  } = ctx;

  const scopeEntries = Array.isArray(batchEntries) && batchEntries.length > 0 ? batchEntries : lesson.entries;
  const unmasteredEntries = scopeEntries.filter((e) => !isWordMastered(getWordRecord(getProfile(), e.id)));
  let filterMode = unmasteredEntries.length > 0 ? 'unmastered' : 'all';
  let list = filterMode === 'unmastered' ? unmasteredEntries.slice() : scopeEntries.slice();
  let index = 0;
  let lastSpokenId = null;
  let destroyed = false;

  function applyFilter(nextFilter) {
    filterMode = nextFilter;
    const latestUnmastered = scopeEntries.filter((e) => !isWordMastered(getWordRecord(getProfile(), e.id)));
    list = nextFilter === 'unmastered' && latestUnmastered.length > 0 ? latestUnmastered : scopeEntries.slice();
    index = 0;
    lastSpokenId = null;
    render();
  }

  function advance() {
    const entry = list[index];
    if (entry) onIntroduceWord?.(entry.id);
    index += 1;
    render();
  }

  function goPrev() {
    if (index > 0) {
      index -= 1;
      lastSpokenId = null;
      render();
    }
  }

  function render() {
    if (destroyed) return;
    const unmasteredNow = scopeEntries.filter((e) => !isWordMastered(getWordRecord(getProfile(), e.id))).length;
    const heading = batchLabel ? `${batchLabel} Mastery` : 'Lesson Mastery';
    const filterAndProgressHtml = (pct, metaLeft, metaRight) => {
      const breakdown = computeLessonMasteryBreakdown(scopeEntries, getProfile());
      return `
      <div class="drill-nav-group">
        <div class="drill-nav-label">Filter</div>
        <div class="segmented" role="group" aria-label="Word lesson filter">
          <button type="button" data-lesson-filter="unmastered" class="${filterMode === 'unmastered' ? 'is-active' : ''}" ${unmasteredNow === 0 ? 'disabled' : ''}>Unmastered (${unmasteredNow})</button>
          <button type="button" data-lesson-filter="all" class="${filterMode === 'all' ? 'is-active' : ''}">All (${scopeEntries.length})</button>
        </div>
      </div>
      <div class="drill-progress-bar">
        <div class="drill-progress-meta">
          <span>${escapeHtml(metaLeft)}</span>
          <span>${escapeHtml(metaRight)}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
      </div>
      ${renderMasteryBreakdownHtml(breakdown, { heading })}
      <p class="lesson-study-notice">Study aid · does not count toward mastery</p>
    `;
    };

    const wireFilterButtons = (scope) => {
      scope.querySelectorAll('[data-lesson-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          btn.blur();
          applyFilter(btn.dataset.lessonFilter);
        });
      });
    };

    if (index >= list.length) {
      if (sidebarSlot) {
        sidebarSlot.innerHTML = filterAndProgressHtml(100, `${list.length} of ${list.length}`, 'Complete');
        wireFilterButtons(sidebarSlot);
      }
      const summaryBreakdown = computeLessonMasteryBreakdown(scopeEntries, getProfile());
      renderSummaryCard({
        container,
        title: 'Lesson Preview Complete',
        scoreText: `${list.length} ${list.length === 1 ? 'word' : 'words'} studied`,
        subtitle: 'Previewing introduces each word, picture, and memory trick. Next, prove one small fact at a time!',
        masteryPanelHtml: renderMasteryBreakdownHtml(summaryBreakdown, { heading, summaryMode: true }),
        cityName: lesson.city,
        primaryLabel: 'Start Practice & Prove Mastery →',
        onPrimary: () => onSwitchMode('practice'),
        secondaryLabel: 'Review Group Again',
        onSecondary: () => {
          index = 0;
          lastSpokenId = null;
          render();
        },
        onMap: onBackToMap,
      });
      return;
    }

    const entry = list[index];
    const rec = getWordRecord(getProfile(), entry.id);
    const hasGen = entryHasGenitive(entry);
    const speakPhrase = hasGen ? `${entry.nom}, ${entry.gen}` : entry.nom;
    const progressPct = Math.round(((index + 1) / list.length) * 100);
    const statusText =
      rec.state === 'mastered'
        ? 'Mastered'
        : isWordProblem(rec)
          ? 'Trouble Spot'
          : rec.state === 'learning'
            ? 'Learning'
            : 'New Word';

    if (sidebarSlot) {
      sidebarSlot.innerHTML = filterAndProgressHtml(progressPct, `Word ${index + 1} of ${list.length}`, statusText);
      wireFilterButtons(sidebarSlot);
    }

    const inlineHeader = sidebarSlot
      ? ''
      : `
      <div class="drill-controls-row">
        <div class="segmented" role="group" aria-label="Word lesson filter">
          <button type="button" data-lesson-filter="unmastered" class="${filterMode === 'unmastered' ? 'is-active' : ''}" ${unmasteredNow === 0 ? 'disabled' : ''}>Unmastered (${unmasteredNow})</button>
          <button type="button" data-lesson-filter="all" class="${filterMode === 'all' ? 'is-active' : ''}">All (${scopeEntries.length})</button>
        </div>
        <span class="lesson-study-notice">Study aid · does not count toward mastery</span>
      </div>`;

    container.innerHTML = `
      ${inlineHeader}
      <div class="marble-card marble-card--gold lesson-word-card" data-testid="word-lesson-card">
        <div class="lesson-card-head">
          <span class="card-direction-pill lesson-pill-inline">${escapeHtml(batchLabel ? `${batchLabel} · ` : '')}${escapeHtml(statusText)}</span>
          <button type="button" class="btn-audio" data-action="speak" aria-label="Read Latin aloud">🔊 Read Aloud</button>
        </div>

        <div class="lesson-hero-flex">
          ${illustrationHtml(entry, 'word-illus-svg--hero')}
          <div class="lesson-word-main">
            <div class="lesson-latin latin-text">${splitLemmaHtml(entry.nom, 'nom')}</div>
            ${
              entry.gen && hasGen
                ? `<div class="lesson-gen-row latin-text"><span>${splitLemmaHtml(entry.gen, 'gen')}</span></div>`
                : entry.gen
                  ? `<div class="lesson-gen-row latin-text"><span>${escapeHtml(entry.gen)}</span></div>`
                  : ''
            }
            <div class="lesson-english">${englishDisplayHtml(entry)}</div>
          </div>
        </div>

        ${mnemonicHtml(entry)}

        <div class="lesson-skill-row">
          <span class="lesson-skill-caption">Mastery steps:</span>
          ${skillDotsHtml(rec, entry)}
        </div>

        <div class="lesson-card-actions">
          ${index > 0 ? `<button type="button" class="btn btn-ghost" data-action="prev">← Previous</button>` : ''}
          <button type="button" class="btn btn-primary" data-action="next" style="min-width:230px;">${index + 1 >= list.length ? 'Finish Group & Practice' : 'Mark Studied & Next →'} ${kbdHtml('Enter')}</button>
        </div>
      </div>
    `;

    if (!sidebarSlot) wireFilterButtons(container);

    container.querySelector('[data-action="speak"]')?.addEventListener('click', (e) => {
      e.currentTarget.blur();
      speakLatin(speakPhrase);
    });
    container.querySelector('[data-action="prev"]')?.addEventListener('click', goPrev);
    container.querySelector('[data-action="next"]')?.addEventListener('click', advance);

    if (isAutoAudio() && lastSpokenId !== entry.id) {
      lastSpokenId = entry.id;
      speakLatin(speakPhrase);
    }
  }

  function onKeyDown(e) {
    if (destroyed) return false;
    if (index >= list.length) {
      if (isEnterKey(e)) {
        onSwitchMode('practice');
        return true;
      }
      return false;
    }
    if (isEnterKey(e) || isSpaceKey(e)) {
      advance();
      return true;
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      goPrev();
      return true;
    }
    return false;
  }

  const unregisterShortcut = registerDrillShortcut(onKeyDown);
  render();

  return () => {
    destroyed = true;
    unregisterShortcut();
  };
}

/* ==========================================================================
   Stage 2: Atomic Objective Practice Engine
   Single-fact screens: Meaning | Recall Tap | Nom Ending | Gen Ending |
   Typed Recall | Post-Mastery Gender Bonus.
   ========================================================================== */

export function renderPracticeDrill(container, ctx) {
  const {
    items,
    distractorPool,
    lessonEntries = null,
    batchLabel = null,
    getBankProgress = null,
    sidebarSlot = null,
    isAutoAudio = () => false,
    sessionKind = 'lesson', // 'lesson' | 'daily' | 'problems'
    sessionTitle = 'Practice',
    cityName = 'Roma',
    initialFocusMode = 'auto',
    getProfile,
    onIntroduceWord,
    onClearRemediation,
    onRecordSkill,
    onComplete,
    onContinueMore,
    hasMoreDaily = false,
    onNextBatch = null,
    nextBatchLabel = null,
    onSwitchMode,
    onBackToMap,
  } = ctx;

  let focusMode = sessionKind === 'lesson' ? initialFocusMode : 'auto';
  let queue = [];
  let initialTotal = 0;
  let completedCount = 0;
  let cleanCount = 0;
  let missTotal = 0;
  let masteredInSession = 0;
  let active = null;
  let lastAutoSpokenKey = null;
  let destroyed = false;

  function buildQueueForMode() {
    if (sessionKind !== 'lesson') {
      queue = items.slice();
    } else {
      const profile = getProfile();
      if (focusMode === 'gender') {
        const eligible = items.filter((it) => entryHasGender(it.entry));
        const unbonused = eligible.filter((it) => (getWordRecord(profile, it.entry.id).genderStreak || 0) < GENDER_TARGET);
        queue = unbonused.length > 0 ? shuffle(unbonused) : shuffle(eligible);
      } else if (focusMode === 'gen') {
        const eligible = items.filter((it) => entryHasGenitive(it.entry));
        queue = shuffle(eligible.length > 0 ? eligible : items);
      } else {
        const unmastered = [];
        const mastered = [];
        for (const item of items) {
          const rec = getWordRecord(profile, item.entry.id);
          if (isWordMastered(rec)) mastered.push(item);
          else unmastered.push(item);
        }
        queue = focusMode === 'auto'
          ? (unmastered.length > 0 ? shuffle(unmastered) : shuffle(mastered))
          : shuffle(items);
      }
    }
    initialTotal = queue.length;
    completedCount = 0;
    cleanCount = 0;
    missTotal = 0;
    masteredInSession = 0;
    active = null;
    lastAutoSpokenKey = null;
    loadNextActive();
  }

  function prepareActiveForItem(item) {
    const profile = getProfile();
    const rec = getWordRecord(profile, item.entry.id);
    const { entry } = item;
    const skill = pickSkillForWord(rec, focusMode, entry);

    if (skill === 'meaning' || skill === 'recall_tap') {
      const distractors = selectWordDistractors(entry, distractorPool, profile, 3);
      return {
        item,
        skill,
        options: shuffle([entry, ...distractors]),
        selectedId: null,
        checked: false,
        lastCorrect: false,
        becameMastered: false,
        spellInput: '',
      };
    }

    if (skill === 'nom' || skill === 'gen') {
      const target = skill === 'gen' ? entry.gen : entry.nom;
      const distractors = generateFormDistractors(entry, distractorPool, skill);
      return {
        item,
        skill,
        target,
        options: shuffle([target, ...distractors]),
        selectedVal: null,
        checked: false,
        lastCorrect: false,
        becameMastered: false,
        spellInput: '',
      };
    }

    if (skill === 'gender') {
      return {
        item,
        skill,
        options: ['m', 'f', 'n'],
        selectedVal: null,
        checked: false,
        lastCorrect: false,
        earnedGenderBonus: false,
      };
    }

    if (skill === 'recall_type') {
      return {
        item,
        skill,
        input: '',
        hintUsed: false,
        revealed: false,
        checked: false,
        outcome: null, // 'correct' | 'hinted' | 'wrong'
        becameMastered: false,
        spellInput: '',
      };
    }

    return { item, skill }; // 'learn' | 'remediate'
  }

  function loadNextActive() {
    if (queue.length === 0) {
      active = null;
      return;
    }
    active = prepareActiveForItem(queue.shift());
  }

  function requeueItem(item, offset = 2) {
    queue.splice(Math.min(offset, queue.length), 0, item);
  }

  function finishCurrentItem({ advanceCount = true, isClean = true } = {}) {
    if (advanceCount) {
      completedCount += 1;
      if (isClean) cleanCount += 1;
    }
    loadNextActive();
    render();
  }

  function recordOutcome(entry, skill, isCorrect) {
    const result = onRecordSkill?.(entry.id, skill, isCorrect, entry) || { becameMastered: false, earnedGenderBonus: false };
    if (isCorrect) {
      if (result.becameMastered) masteredInSession += 1;
    } else if (skill !== 'gender') {
      missTotal += 1;
    }
    return result;
  }

  function renderModeTabs() {
    if (sessionKind !== 'lesson') return '';
    const profile = getProfile();
    const sourceEntries = Array.isArray(lessonEntries) && lessonEntries.length > 0 ? lessonEntries : items.map((i) => i.entry);
    const hasAnyMastered = sourceEntries.some((e) => isWordMastered(getWordRecord(profile, e.id)));
    const modes = [
      { id: 'auto', label: 'Auto-Rotate' },
      { id: 'meaning', label: 'Meaning' },
      { id: 'recall', label: 'Recall' },
      { id: 'nom', label: 'Nom. Ending' },
      { id: 'gen', label: 'Gen. Ending' },
      { id: 'gender', label: hasAnyMastered ? '✦ Gender' : 'Gender Bonus' },
    ];
    return `
      <div class="drill-nav-group">
        ${sidebarSlot ? '<div class="drill-nav-label">Drill Focus</div>' : ''}
        <div class="segmented" role="group" aria-label="Practice skill filter">
          ${modes
            .map(
              (m) =>
                `<button type="button" data-focus-mode="${m.id}" class="${focusMode === m.id ? 'is-active' : ''}${m.id === 'gender' ? ' is-bonus-tab' : ''}">${escapeHtml(m.label)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderProgressBlock(progressPct, currentDisplay, isComplete = false) {
    const labelLeft = isComplete
      ? `${sessionTitle} · Complete`
      : `${sessionTitle} · ${currentDisplay}/${initialTotal}`;
    return `
      <div class="drill-progress-bar">
        <div class="drill-progress-meta">
          <span>${escapeHtml(labelLeft)}</span>
          <span>Clean: ${cleanCount} · Miss: ${missTotal}${masteredInSession > 0 ? ` · ★${masteredInSession}` : ''}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>
    `;
  }

  function renderMasteryWidget(summaryMode = false) {
    if (sessionKind === 'lesson') {
      const sourceEntries = Array.isArray(lessonEntries) && lessonEntries.length > 0 ? lessonEntries : items.map((it) => it.entry);
      const breakdown = computeLessonMasteryBreakdown(sourceEntries, getProfile());
      const heading = batchLabel ? `${batchLabel} Mastery` : 'Lesson Mastery';
      return renderMasteryBreakdownHtml(breakdown, { heading, summaryMode });
    }
    if (typeof getBankProgress === 'function') {
      return renderBankProgressHtml(getBankProgress(), { summaryMode });
    }
    return '';
  }

  function wireFocusModeButtons(scope) {
    scope.querySelectorAll('[data-focus-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.blur();
        const nextMode = btn.dataset.focusMode;
        if (nextMode === focusMode) return;
        focusMode = nextMode;
        buildQueueForMode();
        render();
      });
    });
  }

  function renderMetaRow(item, skill, rec) {
    const lessonTag =
      sessionKind !== 'lesson' && item.lessonMeta
        ? `<span class="skill-meta-lesson">L${item.lessonMeta.lessonNumber} · ${escapeHtml(item.lessonMeta.title)}</span>`
        : '';
    const troubleBadge = skill !== 'gender' && isWordProblem(rec)
      ? `<span class="stage-pill-tag stage-pill-tag--problem">Problem Area</span>`
      : '';
    const stageBadge =
      skill === 'recall_tap'
        ? `<span class="stage-pill-tag stage-pill-tag--slate">Step 1 of 2 · Tap</span>`
        : skill === 'recall_type'
          ? `<span class="stage-pill-tag stage-pill-tag--gold">Step 2 of 2 · Type</span>`
          : skill === 'gender'
            ? `<span class="stage-pill-tag stage-pill-tag--gold">✦ Optional Bonus</span>`
            : skill === 'remediate'
              ? `<span class="stage-pill-tag stage-pill-tag--problem">Refresher</span>`
              : '';
    return `
      <div class="practice-card-meta">
        <span class="card-direction-pill lesson-pill-inline">${escapeHtml(skillLabel(skill))}</span>
        ${stageBadge}
        ${troubleBadge}
        ${lessonTag}
      </div>
    `;
  }

  function renderSummary() {
    if (sidebarSlot) {
      sidebarSlot.innerHTML = `${renderModeTabs()}${renderProgressBlock(100, initialTotal, true)}${renderMasteryWidget(false)}`;
      wireFocusModeButtons(sidebarSlot);
    }
    const totalChecks = cleanCount + missTotal;
    const pct = totalChecks > 0 ? Math.round((cleanCount / totalChecks) * 100) : 100;
    const result = onComplete?.({
      kind: sessionKind,
      completed: completedCount,
      clean: cleanCount,
      misses: missTotal,
      masteredInSession,
    });

    const summaryTitle =
      sessionKind === 'daily'
        ? 'Daily Drill Complete!'
        : sessionKind === 'problems'
          ? 'Problem Areas Complete!'
          : focusMode === 'gender'
            ? 'Gender Bonus Round Complete!'
            : 'Practice Round Complete!';
    const subtitle =
      masteredInSession > 0
        ? `Awesome work! You proved ${masteredInSession} newly mastered ${masteredInSession === 1 ? 'word' : 'words'}.`
        : 'Every clean step moves you closer to mastery and unlocks the next word group!';

    const canAdvanceBatch = sessionKind === 'lesson' && typeof onNextBatch === 'function' && nextBatchLabel;
    const primaryLabel =
      sessionKind === 'daily' && hasMoreDaily
        ? 'Continue Another 10 →'
        : canAdvanceBatch
          ? `Next: ${nextBatchLabel} →`
          : sessionKind === 'lesson'
            ? 'Practice Again'
            : 'Run Another Session';
    const onPrimary =
      sessionKind === 'daily' && hasMoreDaily && typeof onContinueMore === 'function'
        ? onContinueMore
        : canAdvanceBatch
          ? onNextBatch
          : () => {
              buildQueueForMode();
              render();
            };
    const secondaryLabel = sessionKind === 'lesson' ? (canAdvanceBatch ? 'Practice Again' : 'Open Word Lesson') : null;
    const onSecondary =
      sessionKind === 'lesson'
        ? canAdvanceBatch
          ? () => { buildQueueForMode(); render(); }
          : () => onSwitchMode?.('learn')
        : null;

    renderSummaryCard({
      container,
      title: summaryTitle,
      scoreText: `${cleanCount} clean · ${missTotal} missed (${pct}%)`,
      subtitle,
      masteryPanelHtml: renderMasteryWidget(true),
      lessonSealedNow: result?.sealedNow,
      lessonAlreadySealed: result?.alreadySealed,
      batchUnlockedNow: Boolean(canAdvanceBatch),
      unlockedLessons: result?.unlockedLessons,
      unlockedCities: result?.unlockedCities,
      cityName,
      primaryLabel,
      onPrimary,
      secondaryLabel,
      onSecondary,
      onMap: onBackToMap,
    });
  }

  function render() {
    if (destroyed) return;
    if (!active) {
      renderSummary();
      return;
    }

    const { item, skill } = active;
    const { entry } = item;
    const profile = getProfile();
    const rec = getWordRecord(profile, entry.id);
    const hasGen = entryHasGenitive(entry);
    const speakPhrase = skill === 'meaning' || skill === 'recall_tap' || !hasGen ? entry.nom : `${entry.nom}, ${entry.gen}`;
    const fullEntryText = [entry.nom, hasGen ? entry.gen : ''].filter(Boolean).join(', ');
    const progressPct = initialTotal > 0 ? Math.min(100, Math.round((completedCount / initialTotal) * 100)) : 0;
    const currentDisplay = Math.min(completedCount + 1, Math.max(initialTotal, completedCount + 1));

    let bodyHtml = '';

    if (skill === 'learn' || skill === 'remediate') {
      const isRem = skill === 'remediate';
      bodyHtml = `
        <div class="marble-card ${isRem ? 'marble-card--crimson' : 'marble-card--gold'} lesson-word-card" data-testid="${isRem ? 'remediate-card' : 'intro-card'}">
          <div class="lesson-card-head">
            ${renderMetaRow(item, skill, rec)}
            <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
          </div>
          <div class="lesson-hero-flex">
            ${illustrationHtml(entry, 'word-illus-svg--hero')}
            <div class="lesson-word-main">
              <div class="lesson-latin latin-text">${splitLemmaHtml(entry.nom, 'nom')}</div>
              ${hasGen ? `<div class="lesson-gen-row latin-text"><span>${splitLemmaHtml(entry.gen, 'gen')}</span></div>` : ''}
              <div class="lesson-english">${englishDisplayHtml(entry)}</div>
            </div>
          </div>
          ${mnemonicHtml(entry, isRem ? 'Memory Hook — Lock It In' : 'Memory Trick')}
          <div class="lesson-card-actions">
            <button type="button" class="btn btn-primary" data-action="ready-practice" style="min-width:230px;">${isRem ? 'Got It — Try Again →' : 'Ready to Practice →'} ${kbdHtml('Enter')}</button>
          </div>
        </div>
      `;
    } else if (skill === 'meaning') {
      const optClass = (opt) => {
        if (!active.checked) return '';
        if (opt.id === entry.id) return 'is-correct';
        if (active.selectedId === opt.id) return 'is-wrong';
        return '';
      };

      bodyHtml = `
        <div class="marble-card" data-testid="meaning-card">
          <div class="lesson-card-head">
            ${renderMetaRow(item, skill, rec)}
            <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
          </div>
          <div class="builder-prompt-card">
            <div class="builder-kicker">What does this Latin word mean?</div>
            <div class="lesson-latin latin-text">${escapeHtml(entry.nom)}</div>
          </div>
          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, entry, skill)}
          </div>
          <div class="choice-grid">
            ${active.options
              .map(
                (opt, i) =>
                  `<button type="button" class="choice-tile ${optClass(opt)}" data-meaning-id="${escapeHtml(opt.id)}" ${active.checked ? 'disabled' : ''}>${kbdHtml(String(i + 1), 'kbd-badge--corner')}${englishDisplayHtml(opt, { compact: true })}</button>`
              )
              .join('')}
          </div>
          ${
            active.checked
              ? `<div class="feedback-banner ${active.lastCorrect ? 'feedback-banner--correct' : 'feedback-banner--wrong'}" data-testid="practice-feedback">
                   <div class="feedback-title">
                     <span>${active.lastCorrect ? '✓ Nice Job!' : `✕ That means "${escapeHtml(entry.kidGloss || entry.english)}"`} ${masteredBadgeHtml(active.becameMastered)}</span>
                     <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                   </div>
                   <div class="feedback-body feedback-with-illus">
                     ${illustrationHtml(entry, 'word-illus-svg--sm')}
                     <div>
                       <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${englishDisplayHtml(entry, { compact: true })}
                       ${mnemonicHtml(entry)}
                     </div>
                   </div>
                 </div>
                 <div class="drill-footer-actions">
                   <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Round' : 'Next Word →'} ${kbdHtml('Enter')}</button>
                 </div>`
              : ''
          }
        </div>
      `;
    } else if (skill === 'recall_tap') {
      const optClass = (opt) => {
        if (!active.checked) return '';
        if (opt.id === entry.id) return 'is-correct';
        if (active.selectedId === opt.id) return 'is-wrong';
        return '';
      };

      bodyHtml = `
        <div class="marble-card marble-card--slate" data-testid="recall-tap-card">
          ${renderMetaRow(item, skill, rec)}
          <div class="builder-prompt-card prompt-with-illus">
            ${illustrationHtml(entry, 'word-illus-svg--md')}
            <div>
              <div class="builder-kicker">Pick the Latin Word</div>
              <div class="builder-english">${englishDisplayHtml(entry)}</div>
            </div>
          </div>
          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, entry, skill)}
          </div>
          <div class="choice-grid">
            ${active.options
              .map(
                (opt, i) =>
                  `<button type="button" class="choice-tile latin-text ${optClass(opt)}" data-recall-id="${escapeHtml(opt.id)}" ${active.checked ? 'disabled' : ''}>${kbdHtml(String(i + 1), 'kbd-badge--corner')}${escapeHtml(opt.nom)}</button>`
              )
              .join('')}
          </div>
          ${
            active.checked && active.lastCorrect
              ? `<div class="feedback-banner feedback-banner--correct" data-testid="practice-feedback">
                   <div class="feedback-title">
                     <span>✓ Great Recall! ${masteredBadgeHtml(active.becameMastered)}</span>
                     <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                   </div>
                   <div class="feedback-body">
                     <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${englishDisplayHtml(entry, { compact: true })}
                     ${mnemonicHtml(entry)}
                   </div>
                 </div>
                 <div class="drill-footer-actions">
                   <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Round' : 'Next Word →'} ${kbdHtml('Enter')}</button>
                 </div>`
              : active.checked && !active.lastCorrect
                ? `<div class="feedback-banner feedback-banner--wrong" data-testid="practice-feedback">
                     <div class="feedback-title">
                       <span>Let's Practice: <span class="latin-text">${escapeHtml(entry.nom)}</span></span>
                       <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                     </div>
                     ${buildTraceFormHtml(entry.nom, active.spellInput)}
                   </div>`
                : ''
          }
        </div>
      `;
    } else if (skill === 'nom' || skill === 'gen') {
      const isGen = skill === 'gen';
      const optClass = (opt) => {
        if (!active.checked) return '';
        if (opt === active.target) return 'is-correct';
        if (active.selectedVal === opt) return 'is-wrong';
        return '';
      };

      bodyHtml = `
        <div class="marble-card marble-card--slate" data-testid="${isGen ? 'gen-ending-card' : 'nom-ending-card'}">
          ${renderMetaRow(item, skill, rec)}
          <div class="builder-prompt-card prompt-with-illus">
            ${illustrationHtml(entry, 'word-illus-svg--md')}
            <div>
              <div class="builder-kicker">${isGen ? 'Pick the Right Genitive Ending' : 'Pick the Right Nominative Ending'}</div>
              <div class="builder-english">${englishDisplayHtml(entry)}</div>
              <div class="stem-cue-pill latin-text">
                ${
                  isGen
                    ? `<span class="stem-cue-known">${splitLemmaHtml(entry.nom, 'nom')}</span> <span class="stem-cue-arrow">→</span> ${stemBlankCueHtml(entry, 'gen')}`
                    : stemBlankCueHtml(entry, 'nom')
                }
              </div>
            </div>
          </div>
          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, entry, skill)}
          </div>
          <div class="choice-grid">
            ${active.options
              .map(
                (opt, i) =>
                  `<button type="button" class="choice-tile latin-text ${optClass(opt)}" data-ending-opt="${escapeHtml(opt)}" ${active.checked ? 'disabled' : ''}>${kbdHtml(String(i + 1), 'kbd-badge--corner')}${splitLemmaHtml(opt, skill)}</button>`
              )
              .join('')}
          </div>
          ${
            active.checked && active.lastCorrect
              ? `<div class="feedback-banner feedback-banner--correct" data-testid="practice-feedback">
                   <div class="feedback-title">
                     <span>✓ Exact Ending! ${masteredBadgeHtml(active.becameMastered)}</span>
                     <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                   </div>
                   <div class="feedback-body">
                     <strong class="latin-text">${splitLemmaHtml(entry.nom, 'nom')}${hasGen ? `, ${splitLemmaHtml(entry.gen, 'gen')}` : ''}</strong>
                   </div>
                 </div>
                 <div class="drill-footer-actions">
                   <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Round' : 'Next Word →'} ${kbdHtml('Enter')}</button>
                 </div>`
              : active.checked && !active.lastCorrect
                ? `<div class="feedback-banner feedback-banner--wrong" data-testid="practice-feedback">
                     <div class="feedback-title">
                       <span>Let's Trace the ${isGen ? 'Genitive' : 'Nominative'}: <span class="latin-text">${splitLemmaHtml(active.target, skill)}</span></span>
                       <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                     </div>
                     ${buildTraceFormHtml(active.target, active.spellInput)}
                   </div>`
                : ''
          }
        </div>
      `;
    } else if (skill === 'recall_type') {
      const wordCount = String(entry.nom || '').trim().split(/\s+/).filter(Boolean).length;
      const multiHint = wordCount > 1 ? `<span class="hint-chip">${wordCount} words</span>` : '';
      const hintLine = active.hintUsed && !active.checked
        ? `<span class="hint-chip hint-chip--active">Hint: <span class="latin-text">${escapeHtml(buildFirstLetterHint(entry.nom))}</span></span>`
        : '';

      bodyHtml = `
        <div class="marble-card marble-card--gold" data-testid="recall-type-card">
          ${renderMetaRow(item, skill, rec)}
          <div class="builder-prompt-card prompt-with-illus">
            ${illustrationHtml(entry, 'word-illus-svg--md')}
            <div>
              <div class="builder-kicker">Type the Latin Word (No Accents Needed)</div>
              <div class="builder-english">${englishDisplayHtml(entry)}</div>
              ${multiHint || hintLine ? `<div class="hint-row">${multiHint}${hintLine}</div>` : ''}
            </div>
          </div>
          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, entry, skill)}
          </div>
          ${
            !active.checked
              ? `<form class="recall-type-form" data-testid="recall-type-form" novalidate>
                   <label for="recall-type-input" class="sr-only">Type the Latin nominative without accents</label>
                   <input id="recall-type-input"
                          class="spell-input latin-text"
                          data-testid="recall-type-input"
                          type="text"
                          value="${escapeHtml(active.input)}"
                          placeholder="Type Latin word..."
                          autocomplete="off"
                          autocorrect="off"
                          autocapitalize="none"
                          spellcheck="false">
                   <div class="spell-actions">
                     <button type="submit" class="btn btn-primary" style="min-width:180px;">Check Answer ${kbdHtml('Enter')}</button>
                     <button type="button" class="btn btn-gold" data-action="show-hint" ${active.hintUsed ? 'disabled' : ''}>Hint (1st Letter)</button>
                     <button type="button" class="btn btn-ghost" data-action="reveal-answer">Show Answer</button>
                   </div>
                 </form>`
              : active.outcome === 'correct'
                ? `<div class="feedback-banner feedback-banner--correct" data-testid="practice-feedback">
                     <div class="feedback-title">
                       <span>✓ Exact Recall! ${masteredBadgeHtml(active.becameMastered)}</span>
                       <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                     </div>
                     <div class="feedback-body">
                       <strong class="latin-text">${splitLemmaHtml(entry.nom, 'nom')}${hasGen ? `, ${splitLemmaHtml(entry.gen, 'gen')}` : ''}</strong> — ${englishDisplayHtml(entry, { compact: true })}
                       ${mnemonicHtml(entry)}
                     </div>
                   </div>
                   <div class="drill-footer-actions">
                     <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Round' : 'Next Word →'} ${kbdHtml('Enter')}</button>
                   </div>`
                : active.outcome === 'hinted'
                  ? `<div class="feedback-banner feedback-banner--review" data-testid="practice-feedback">
                       <div class="feedback-title">
                         <span>✓ Nice with a Hint — Try Without One Soon!</span>
                         <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                       </div>
                       <div class="feedback-body">
                         <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${englishDisplayHtml(entry, { compact: true })}.
                         ${mnemonicHtml(entry)}
                       </div>
                     </div>
                     <div class="drill-footer-actions">
                       <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">Continue → ${kbdHtml('Enter')}</button>
                     </div>`
                  : `<div class="feedback-banner feedback-banner--wrong" data-testid="practice-feedback">
                       <div class="feedback-title">
                         <span>${active.revealed ? 'Here It Is' : 'Good Try'} — Trace <span class="latin-text">${escapeHtml(entry.nom)}</span></span>
                         <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                       </div>
                       ${buildTraceFormHtml(entry.nom, active.spellInput)}
                     </div>`
          }
        </div>
      `;
    } else if (skill === 'gender') {
      const optClass = (opt) => {
        if (!active.checked) return '';
        if (opt === entry.gender) return 'is-correct';
        if (active.selectedVal === opt) return 'is-wrong';
        return '';
      };

      bodyHtml = `
        <div class="marble-card marble-card--gold" data-testid="gender-bonus-card">
          ${renderMetaRow(item, skill, rec)}
          <div class="builder-prompt-card prompt-with-illus">
            ${illustrationHtml(entry, 'word-illus-svg--md')}
            <div>
              <div class="builder-kicker">Optional Bonus · Pick the Noun's Gender</div>
              <div class="lesson-latin latin-text">${splitLemmaHtml(entry.nom, 'nom')}</div>
              <div class="lesson-gen-row latin-text">${hasGen ? splitLemmaHtml(entry.gen, 'gen') : ''} · ${englishDisplayHtml(entry, { compact: true })}</div>
            </div>
          </div>
          <div class="choice-grid choice-grid--gender">
            ${active.options
              .map(
                (opt, i) =>
                  `<button type="button" class="choice-tile ${optClass(opt)}" data-gender-opt="${opt}" ${active.checked ? 'disabled' : ''}>
                     ${kbdHtml(String(i + 1), 'kbd-badge--corner')}
                     ${escapeHtml(genderLabel(opt))}
                     <span class="gender-choice-sub">${escapeHtml(genderFullName(opt))}</span>
                   </button>`
              )
              .join('')}
          </div>
          ${
            active.checked
              ? `<div class="feedback-banner ${active.lastCorrect ? 'feedback-banner--correct' : 'feedback-banner--review'}" data-testid="practice-feedback">
                   <div class="feedback-title">
                     <span>${active.lastCorrect ? `✓ Bonus Earned! ${escapeHtml(genderFullName(entry.gender))}` : `Good Try — It's ${escapeHtml(genderLabel(entry.gender))} (${escapeHtml(genderFullName(entry.gender))})`}</span>
                     ${active.earnedGenderBonus ? '<span class="skill-dot-pill is-gender-bonus">✦ Gender Bonus!</span>' : ''}
                   </div>
                 </div>
                 <div class="drill-footer-actions">
                   <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Bonus Round' : 'Next Word →'} ${kbdHtml('Enter')}</button>
                 </div>`
              : ''
          }
        </div>
      `;
    }

    if (sidebarSlot) {
      sidebarSlot.innerHTML = `${renderModeTabs()}${renderProgressBlock(progressPct, currentDisplay, false)}${renderMasteryWidget(false)}`;
      wireFocusModeButtons(sidebarSlot);
    }

    container.innerHTML = sidebarSlot
      ? bodyHtml
      : `<div class="drill-controls-row">${renderModeTabs()}</div>${renderProgressBlock(progressPct, currentDisplay, false)}${bodyHtml}`;

    if (!sidebarSlot) wireFocusModeButtons(container);

    container.querySelectorAll('[data-action="speak"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        speakLatin(speakPhrase);
      });
    });

    // Auto-speak audio on word lesson / refresher / reveal if enabled
    const spokenKey = `${entry.id}:${skill}:${active.checked ? 'fb' : 'q'}`;
    if (isAutoAudio() && lastAutoSpokenKey !== spokenKey) {
      if (skill === 'learn' || skill === 'remediate' || skill === 'meaning' || (active.checked && skill !== 'gender')) {
        lastAutoSpokenKey = spokenKey;
        speakLatin(speakPhrase);
      }
    }

    container.querySelector('[data-action="ready-practice"]')?.addEventListener('click', () => {
      if (skill === 'learn') onIntroduceWord?.(entry.id);
      else onClearRemediation?.(entry.id);
      requeueItem(item, 0);
      loadNextActive();
      render();
    });

    container.querySelectorAll('[data-meaning-id]').forEach((btn) => {
      btn.addEventListener('click', () => handleWordChoice('meaning', btn.dataset.meaningId));
    });

    container.querySelectorAll('[data-recall-id]').forEach((btn) => {
      btn.addEventListener('click', () => handleWordChoice('recall_tap', btn.dataset.recallId));
    });

    container.querySelectorAll('[data-ending-opt]').forEach((btn) => {
      btn.addEventListener('click', () => handleEndingChoice(btn.dataset.endingOpt));
    });

    container.querySelectorAll('[data-gender-opt]').forEach((btn) => {
      btn.addEventListener('click', () => handleGenderChoice(btn.dataset.genderOpt));
    });

    // Typed recall Stage 2
    const recallForm = container.querySelector('[data-testid="recall-type-form"]');
    const recallInput = container.querySelector('[data-testid="recall-type-input"]');
    if (recallInput) {
      recallInput.addEventListener('input', () => { active.input = recallInput.value; });
      focusLater(recallInput, () => destroyed);
    }
    recallForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!active || active.checked) return;
      const val = recallInput ? recallInput.value : active.input;
      active.input = val;
      if (!val.trim()) { recallInput?.focus(); return; }
      if (normalizeSpell(val) === normalizeSpell(entry.nom)) {
        if (active.hintUsed) {
          active.checked = true;
          active.outcome = 'hinted';
          requeueItem(item, 2);
        } else {
          active.checked = true;
          active.outcome = 'correct';
          const res = recordOutcome(entry, 'recall_type', true);
          active.becameMastered = Boolean(res?.becameMastered);
        }
      } else {
        active.checked = true;
        active.outcome = 'wrong';
        recordOutcome(entry, 'recall_type', false);
        requeueItem(item, 2);
      }
      render();
    });

    container.querySelector('[data-action="show-hint"]')?.addEventListener('click', (e) => {
      e.currentTarget.blur();
      active.hintUsed = true;
      render();
    });

    container.querySelector('[data-action="reveal-answer"]')?.addEventListener('click', (e) => {
      e.currentTarget.blur();
      active.checked = true;
      active.revealed = true;
      active.outcome = 'wrong';
      recordOutcome(entry, 'recall_type', false);
      requeueItem(item, 2);
      render();
    });

    // Wire ghost trace-typing remediation whenever present
    if (container.querySelector('[data-testid="reinforce-form"]')) {
      const traceTarget = skill === 'gen' ? entry.gen : entry.nom;
      wireTraceForm(container, traceTarget, active, () => destroyed, () => {
        finishCurrentItem({ advanceCount: false, isClean: false });
      });
    }

    container.querySelector('[data-action="skip-reinforce"]')?.addEventListener('click', () => {
      finishCurrentItem({ advanceCount: false, isClean: false });
    });

    container.querySelector('[data-action="next-item"]')?.addEventListener('click', () => {
      advanceAfterFeedback();
    });
  }

  function advanceAfterFeedback() {
    if (!active) return;
    if (active.skill === 'meaning' || active.skill === 'recall_tap' || active.skill === 'nom' || active.skill === 'gen') {
      finishCurrentItem({ advanceCount: active.lastCorrect, isClean: active.lastCorrect });
    } else if (active.skill === 'recall_type') {
      finishCurrentItem({ advanceCount: active.outcome === 'correct', isClean: active.outcome === 'correct' });
    } else if (active.skill === 'gender') {
      finishCurrentItem({ advanceCount: true, isClean: active.lastCorrect });
    }
  }

  function handleWordChoice(skillKey, chosenId) {
    if (!active || active.skill !== skillKey || active.checked) return;
    const { entry } = active.item;
    active.selectedId = chosenId;
    active.checked = true;
    active.lastCorrect = chosenId === entry.id;
    const res = recordOutcome(entry, skillKey, active.lastCorrect);
    active.becameMastered = Boolean(res?.becameMastered);
    if (!active.lastCorrect) requeueItem(active.item, 2);
    render();
  }

  function handleEndingChoice(chosenVal) {
    if (!active || (active.skill !== 'nom' && active.skill !== 'gen') || active.checked) return;
    const { entry } = active.item;
    active.selectedVal = chosenVal;
    active.checked = true;
    active.lastCorrect = chosenVal === active.target;
    const res = recordOutcome(entry, active.skill, active.lastCorrect);
    active.becameMastered = Boolean(res?.becameMastered);
    if (!active.lastCorrect) requeueItem(active.item, 2);
    render();
  }

  function handleGenderChoice(chosen) {
    if (!active || active.skill !== 'gender' || active.checked) return;
    const { entry } = active.item;
    active.selectedVal = chosen;
    active.checked = true;
    active.lastCorrect = chosen === entry.gender;
    const res = recordOutcome(entry, 'gender', active.lastCorrect);
    active.earnedGenderBonus = Boolean(res?.earnedGenderBonus);
    render();
  }

  function onKeyDown(e) {
    if (destroyed) return false;
    if (!active) {
      if (isEnterKey(e)) {
        if (sessionKind === 'daily' && hasMoreDaily && typeof onContinueMore === 'function') onContinueMore();
        else if (sessionKind === 'lesson' && typeof onNextBatch === 'function' && nextBatchLabel) onNextBatch();
        else { buildQueueForMode(); render(); }
        return true;
      }
      return false;
    }

    const { item, skill } = active;
    const { entry } = item;

    if (skill === 'learn' || skill === 'remediate') {
      if (isEnterKey(e) || isSpaceKey(e)) {
        if (skill === 'learn') onIntroduceWord?.(entry.id);
        else onClearRemediation?.(entry.id);
        requeueItem(item, 0);
        loadNextActive();
        render();
        return true;
      }
      return false;
    }

    if (skill === 'meaning' || skill === 'recall_tap') {
      if (!active.checked) {
        const digit = getDigitIndex(e);
        if (digit >= 0 && digit < active.options.length) {
          handleWordChoice(skill, active.options[digit].id);
          return true;
        }
      } else if (skill === 'meaning' || active.lastCorrect) {
        if (isEnterKey(e) || isSpaceKey(e)) { advanceAfterFeedback(); return true; }
      } else if (isEnterKey(e)) {
        const input = container.querySelector('[data-testid="reinforce-input"]');
        const form = container.querySelector('[data-testid="reinforce-form"]');
        if (input && input.value.trim() && form) { form.requestSubmit?.(); return true; }
        if (input) { input.focus(); return true; }
      }
      return false;
    }

    if (skill === 'nom' || skill === 'gen') {
      if (!active.checked) {
        const digit = getDigitIndex(e);
        if (digit >= 0 && digit < active.options.length) {
          handleEndingChoice(active.options[digit]);
          return true;
        }
      } else if (active.lastCorrect && (isEnterKey(e) || isSpaceKey(e))) {
        advanceAfterFeedback();
        return true;
      } else if (!active.lastCorrect && isEnterKey(e)) {
        const input = container.querySelector('[data-testid="reinforce-input"]');
        const form = container.querySelector('[data-testid="reinforce-form"]');
        if (input && input.value.trim() && form) { form.requestSubmit?.(); return true; }
        if (input) { input.focus(); return true; }
      }
      return false;
    }

    if (skill === 'recall_type') {
      if (!active.checked && isEnterKey(e)) {
        const input = container.querySelector('[data-testid="recall-type-input"]');
        const form = container.querySelector('[data-testid="recall-type-form"]');
        if (input && input.value.trim() && form) { form.requestSubmit?.(); return true; }
        if (input) { input.focus(); return true; }
      }
      if (active.checked && (active.outcome === 'correct' || active.outcome === 'hinted') && (isEnterKey(e) || isSpaceKey(e))) {
        advanceAfterFeedback();
        return true;
      }
      if (active.checked && active.outcome === 'wrong' && isEnterKey(e)) {
        const input = container.querySelector('[data-testid="reinforce-input"]');
        const form = container.querySelector('[data-testid="reinforce-form"]');
        if (input && input.value.trim() && form) { form.requestSubmit?.(); return true; }
        if (input) { input.focus(); return true; }
      }
      return false;
    }

    if (skill === 'gender') {
      if (!active.checked) {
        const digit = getDigitIndex(e);
        const gKey = getGenderKey(e);
        if (digit >= 0 && digit < active.options.length) { handleGenderChoice(active.options[digit]); return true; }
        if (gKey) { handleGenderChoice(gKey); return true; }
      } else if (isEnterKey(e) || isSpaceKey(e)) {
        advanceAfterFeedback();
        return true;
      }
    }

    return false;
  }

  buildQueueForMode();
  const unregisterShortcut = registerDrillShortcut(onKeyDown);
  render();

  return () => {
    destroyed = true;
    unregisterShortcut();
  };
}
