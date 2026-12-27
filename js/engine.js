/* ==========================================================================
   Via Romana — Objective Mastery Engine, Word Lessons & Daily Drills
   Replaces self-reported flashcards with provable multi-skill evidence:
     - Word Lesson (Introduction & English Derivative Mnemonics)
     - Meaning Match (LA → EN Recognition)
     - Latin Recall Stage 1 (EN → LA Tap Recognition)
     - Form & Gender Builder (Incremental Nominative → Genitive → Gender)
     - Latin Recall Stage 2 (EN → LA Typed Production)
   ========================================================================== */

const DAY_MS = 24 * 60 * 60 * 1000;

export const MASTERY_THRESHOLD = 0.8;
export const MASTERY_WINDOW = 10;
export const MEANING_TARGET = 2;
export const RECALL_TAP_TARGET = 1;
export const RECALL_TYPE_TARGET = 1;
export const FORM_TARGET = 1;
export const DAILY_DRILL_SIZE = 10;
export const MAX_NEW_PER_DAILY = 4;

/* ==========================================================================
   Word Evidence Records & SRS Scheduler
   ========================================================================== */

export function defaultWordRecord() {
  return {
    state: 'new', // 'new' | 'learning' | 'mastered'
    introducedAt: 0,
    meaningStreak: 0,
    recallTapStreak: 0,
    recallTypeStreak: 0,
    formStreak: 0,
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
  return {
    ...base,
    ...stored,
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

export function getWordProgressSteps(rec) {
  const r = rec || defaultWordRecord();
  const meaning = (Number(r.meaningStreak) || 0) >= MEANING_TARGET;
  const recallTap = (Number(r.recallTapStreak) || 0) >= RECALL_TAP_TARGET;
  const form = (Number(r.formStreak) || 0) >= FORM_TARGET;
  const recallType = (Number(r.recallTypeStreak) || 0) >= RECALL_TYPE_TARGET;
  const done = [meaning, recallTap, form, recallType].filter(Boolean).length;
  return {
    done,
    total: 4,
    skills: { meaning, recallTap, form, recallType },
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
  if (skill === 'form') return 'form';
  return 'recall';
}

export function recordSkillResult(profile, entryId, skill, isCorrect, now = Date.now()) {
  if (!profile || !entryId) return { rec: null, becameMastered: false };
  const rec = ensureProfileWord(profile, entryId);
  const wasMastered = rec.state === 'mastered';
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
    else if (skill === 'recall_type') rec.recallTypeStreak = (Number(rec.recallTypeStreak) || 0) + 1;
    else if (skill === 'form') rec.formStreak = (Number(rec.formStreak) || 0) + 1;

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

    const steps = getWordProgressSteps(rec);
    rec.state = steps.done === steps.total ? 'mastered' : 'learning';
  } else {
    if (skill === 'meaning') rec.meaningStreak = 0;
    else if (skill === 'recall_tap') rec.recallTapStreak = 0;
    else if (skill === 'recall_type') rec.recallTypeStreak = 0; // Keeps Stage 2 unlocked
    else if (skill === 'form') rec.formStreak = 0;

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
  };
}

export function pickSkillForWord(rec, focusMode = 'auto') {
  const r = rec || defaultWordRecord();
  if (focusMode === 'meaning') return 'meaning';
  if (focusMode === 'recall') {
    return (Number(r.recallTapStreak) || 0) < RECALL_TAP_TARGET ? 'recall_tap' : 'recall_type';
  }
  if (focusMode === 'form') return 'form';

  if (r.state === 'new') return 'learn';
  if ((Number(r.consecutiveMisses) || 0) >= 2) return 'remediate';

  if (r.state !== 'mastered') {
    if ((Number(r.meaningStreak) || 0) < MEANING_TARGET) return 'meaning';
    if ((Number(r.recallTapStreak) || 0) < RECALL_TAP_TARGET) return 'recall_tap';
    if ((Number(r.formStreak) || 0) < FORM_TARGET) return 'form';
    if ((Number(r.recallTypeStreak) || 0) < RECALL_TYPE_TARGET) return 'recall_type';
  }

  // Mastered SRS review: rotate across the 3 strong skills, biased by weakSkills
  const candidates = [
    { skill: 'recall_type', weight: Number(r.weakSkills?.recall) || 0 },
    { skill: 'meaning', weight: Number(r.weakSkills?.meaning) || 0 },
    { skill: 'form', weight: Number(r.weakSkills?.form) || 0 },
  ];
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
  if (skill === 'recall_tap') return 'Latin Recall · Stage 1 (Tap)';
  if (skill === 'recall_type') return 'Latin Recall · Stage 2 (Type)';
  if (skill === 'form') return 'Form & Gender Builder';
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
    utterance.rate = 0.88;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

function mnemonicHtml(entry, heading = 'Memory Bridge (English Derivatives)') {
  if (!Array.isArray(entry?.derivatives) || entry.derivatives.length === 0) return '';
  const chips = entry.derivatives
    .map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`)
    .join('');
  return `
    <div class="mnemonic-box">
      <div class="mnemonic-label">${escapeHtml(heading)}</div>
      <div class="derivatives-row mnemonic-chips">${chips}</div>
    </div>
  `;
}

export function computeLessonMasteryBreakdown(entries, profile) {
  const list = Array.isArray(entries) ? entries : [];
  const totalWords = list.length;
  const neededWords = Math.ceil(MASTERY_THRESHOLD * totalWords);
  const perWordTarget = MEANING_TARGET + RECALL_TAP_TARGET + FORM_TARGET + RECALL_TYPE_TARGET;
  const evidenceTotal = totalWords * perWordTarget;

  let masteredWords = 0;
  let evidenceDone = 0;
  const skills = { meaning: 0, recallTap: 0, form: 0, recallType: 0 };

  for (const entry of list) {
    const rec = getWordRecord(profile, entry.id);
    if (isWordMastered(rec)) masteredWords += 1;
    const m = Math.min(Number(rec.meaningStreak) || 0, MEANING_TARGET);
    const rt = Math.min(Number(rec.recallTapStreak) || 0, RECALL_TAP_TARGET);
    const f = Math.min(Number(rec.formStreak) || 0, FORM_TARGET);
    const ry = Math.min(Number(rec.recallTypeStreak) || 0, RECALL_TYPE_TARGET);
    evidenceDone += m + rt + f + ry;
    if (m >= MEANING_TARGET) skills.meaning += 1;
    if (rt >= RECALL_TAP_TARGET) skills.recallTap += 1;
    if (f >= FORM_TARGET) skills.form += 1;
    if (ry >= RECALL_TYPE_TARGET) skills.recallType += 1;
  }

  return {
    totalWords,
    masteredWords,
    neededWords,
    masteredPct: totalWords > 0 ? Math.round((masteredWords / totalWords) * 100) : 0,
    evidenceDone,
    evidenceTotal,
    evidencePct: evidenceTotal > 0 ? Math.round((evidenceDone / evidenceTotal) * 100) : 0,
    skills,
  };
}

function skillDotsHtml(rec, activeSkill = null) {
  const r = rec || defaultWordRecord();
  const steps = getWordProgressSteps(r);
  const meaningCur = Math.min(Number(r.meaningStreak) || 0, MEANING_TARGET);
  const items = [
    {
      key: 'meaning',
      label: steps.skills.meaning ? 'Meaning' : `Meaning ${meaningCur}/${MEANING_TARGET}`,
      done: steps.skills.meaning,
      current: activeSkill === 'meaning',
      title: `Meaning Match (${meaningCur}/${MEANING_TARGET})`,
    },
    {
      key: 'recallTap',
      label: 'Tap',
      done: steps.skills.recallTap,
      current: activeSkill === 'recall_tap',
      title: `Recall Stage 1: Tap (${Math.min(Number(r.recallTapStreak) || 0, RECALL_TAP_TARGET)}/${RECALL_TAP_TARGET})`,
    },
    {
      key: 'form',
      label: 'Form',
      done: steps.skills.form,
      current: activeSkill === 'form',
      title: `Form & Gender (${Math.min(Number(r.formStreak) || 0, FORM_TARGET)}/${FORM_TARGET})`,
    },
    {
      key: 'recallType',
      label: 'Type',
      done: steps.skills.recallType,
      current: activeSkill === 'recall_type',
      title: `Recall Stage 2: Type (${Math.min(Number(r.recallTypeStreak) || 0, RECALL_TYPE_TARGET)}/${RECALL_TYPE_TARGET})`,
    },
  ];
  const starBadge = isWordMastered(r)
    ? `<span class="skill-dot-pill is-mastered-star">★ Mastered</span>`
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
    </div>
  `;
}

function renderMasteryBreakdownHtml(breakdown, { heading = 'Lesson Mastery', summaryMode = false } = {}) {
  const sealed = breakdown.masteredWords >= breakdown.neededWords && breakdown.totalWords > 0;
  const subText = sealed
    ? '✓ 80% reached — Imperial Seal earned!'
    : `Need ${breakdown.neededWords} (80%) for Wax Seal`;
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
        <span class="mastery-skill-chip ${breakdown.skills.meaning >= breakdown.totalWords && breakdown.totalWords > 0 ? 'is-done' : ''}">Meaning <strong>${breakdown.skills.meaning}/${breakdown.totalWords}</strong></span>
        <span class="mastery-skill-chip ${breakdown.skills.recallTap >= breakdown.totalWords && breakdown.totalWords > 0 ? 'is-done' : ''}">Tap <strong>${breakdown.skills.recallTap}/${breakdown.totalWords}</strong></span>
        <span class="mastery-skill-chip ${breakdown.skills.form >= breakdown.totalWords && breakdown.totalWords > 0 ? 'is-done' : ''}">Form <strong>${breakdown.skills.form}/${breakdown.totalWords}</strong></span>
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
    .map((w) => {
      if (w.length <= 1) return w;
      return `${w[0]}${'_'.repeat(Math.min(w.length - 1, 8))}`;
    })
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
   Distractor Generation (Weighted toward Same Lesson & Problem Words)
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

/* ==========================================================================
   Form & Gender Distractor Generator (Same-Stem Swapped Latin Endings)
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

export function getBuilderStepsForEntry(entry) {
  const steps = ['nom'];
  if (entry.gen && entry.gen !== 'indecl.' && ['m', 'f', 'n', 'c'].includes(entry.gender)) {
    steps.push('gen');
  }
  if (['m', 'f', 'n'].includes(entry.gender)) {
    steps.push('gender');
  }
  return steps;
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
   Stage 1: Word Lesson (Introduction & English Derivatives as Mnemonics)
   Does NOT credit mastery — marks words as Introduced ('new' -> 'learning').
   ========================================================================== */

export function renderWordLesson(container, ctx) {
  const { lesson, sidebarSlot = null, getProfile, onIntroduceWord, onSwitchMode, onBackToMap } = ctx;
  const unmasteredEntries = lesson.entries.filter((e) => !isWordMastered(getWordRecord(getProfile(), e.id)));
  let filterMode = unmasteredEntries.length > 0 ? 'unmastered' : 'all';
  let list = filterMode === 'unmastered' ? unmasteredEntries.slice() : lesson.entries.slice();
  let index = 0;
  let destroyed = false;

  function applyFilter(nextFilter) {
    filterMode = nextFilter;
    const latestUnmastered = lesson.entries.filter((e) => !isWordMastered(getWordRecord(getProfile(), e.id)));
    list = nextFilter === 'unmastered' && latestUnmastered.length > 0 ? latestUnmastered : lesson.entries.slice();
    index = 0;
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
      render();
    }
  }

  function render() {
    if (destroyed) return;
    const unmasteredNow = lesson.entries.filter((e) => !isWordMastered(getWordRecord(getProfile(), e.id))).length;
    const filterAndProgressHtml = (pct, metaLeft, metaRight) => {
      const breakdown = computeLessonMasteryBreakdown(lesson.entries, getProfile());
      return `
      <div class="drill-nav-group">
        <div class="drill-nav-label">Filter</div>
        <div class="segmented" role="group" aria-label="Word lesson filter">
          <button type="button" data-lesson-filter="unmastered" class="${filterMode === 'unmastered' ? 'is-active' : ''}" ${unmasteredNow === 0 ? 'disabled' : ''}>Unmastered (${unmasteredNow})</button>
          <button type="button" data-lesson-filter="all" class="${filterMode === 'all' ? 'is-active' : ''}">All (${lesson.entries.length})</button>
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
      ${renderMasteryBreakdownHtml(breakdown, { heading: 'Lesson Mastery' })}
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
      const summaryBreakdown = computeLessonMasteryBreakdown(lesson.entries, getProfile());
      renderSummaryCard({
        container,
        title: 'Lesson Preview Complete',
        scoreText: `${list.length} ${list.length === 1 ? 'word' : 'words'} studied`,
        subtitle: 'Previewing introduces each word and its memory bridges. Prove mastery next with Meaning Match, Tap → Type Recall, and Form drills.',
        masteryPanelHtml: renderMasteryBreakdownHtml(summaryBreakdown, { heading: 'Lesson Mastery', summaryMode: true }),
        cityName: lesson.city,
        primaryLabel: 'Start Practice & Prove Mastery →',
        onPrimary: () => onSwitchMode('practice'),
        secondaryLabel: 'Review Lesson Again',
        onSecondary: () => {
          index = 0;
          render();
        },
        onMap: onBackToMap,
      });
      return;
    }

    const entry = list[index];
    const rec = getWordRecord(getProfile(), entry.id);
    const hasGen = Boolean(entry.gen && entry.gen !== 'indecl.');
    const speakPhrase = hasGen ? `${entry.nom}, ${entry.gen}` : entry.nom;
    const badge = genderBadgeHtml(entry.gender);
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
          <button type="button" data-lesson-filter="all" class="${filterMode === 'all' ? 'is-active' : ''}">All (${lesson.entries.length})</button>
        </div>
        <span class="lesson-study-notice">Study aid · does not count toward mastery</span>
      </div>

      <div class="drill-progress-bar">
        <div class="drill-progress-meta">
          <span>Word ${index + 1} of ${list.length}</span>
          <span>${escapeHtml(statusText)}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>`;

    container.innerHTML = `
      ${inlineHeader}

      <div class="marble-card marble-card--gold lesson-word-card" data-testid="word-lesson-card">
        <div class="lesson-card-head">
          <span class="card-direction-pill lesson-pill-inline">Word Lesson · ${escapeHtml(statusText)}</span>
          <button type="button" class="btn-audio" data-action="speak" aria-label="Read Latin aloud">🔊 Read Aloud</button>
        </div>

        <div class="lesson-word-main">
          <div class="lesson-latin latin-text">${escapeHtml(entry.nom)}</div>
          ${
            entry.gen || badge
              ? `<div class="lesson-gen-row latin-text">
                   ${entry.gen ? `<span>${escapeHtml(entry.gen)}</span>` : ''}
                   ${badge}
                   ${genderFullName(entry.gender) ? `<span class="gender-choice-sub">${escapeHtml(genderFullName(entry.gender))}</span>` : ''}
                 </div>`
              : ''
          }
          <div class="lesson-english">${escapeHtml(entry.english)}</div>
        </div>

        ${mnemonicHtml(entry)}

        ${entry.note ? `<p class="lesson-stem-note">${escapeHtml(entry.note)}</p>` : ''}

        <div class="lesson-skill-row">
          <span class="lesson-skill-caption">Mastery evidence:</span>
          ${skillDotsHtml(rec)}
        </div>

        <div class="lesson-card-actions">
          ${index > 0 ? `<button type="button" class="btn btn-ghost" data-action="prev">← Previous</button>` : ''}
          <button type="button" class="btn btn-primary" data-action="next" style="min-width:230px;">${index + 1 >= list.length ? 'Finish Lesson & Practice' : 'Mark Studied & Next →'} ${kbdHtml('Enter')}</button>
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
   Stage 2: Objective Practice & Mastery Engine
   Powers Lesson Practice (Auto / Meaning / Recall / Form), Daily Drill (10),
   and Problem Areas Workout.
   ========================================================================== */

export function renderPracticeDrill(container, ctx) {
  const {
    items,
    distractorPool,
    lessonEntries = null,
    getBankProgress = null,
    sidebarSlot = null,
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
  let active = null; // { item, skill, phase, ... }
  let destroyed = false;

  const STEP_LABELS = {
    nom: 'Nominative',
    gen: 'Genitive',
    gender: 'Gender',
  };

  function buildQueueForMode() {
    if (sessionKind !== 'lesson') {
      queue = items.slice();
    } else {
      const profile = getProfile();
      const unmastered = [];
      const mastered = [];
      for (const item of items) {
        const rec = getWordRecord(profile, item.entry.id);
        if (isWordMastered(rec)) mastered.push(item);
        else unmastered.push(item);
      }
      // Prioritize unmastered words first when practicing a lesson
      const base = focusMode === 'auto'
        ? [...shuffle(unmastered), ...shuffle(mastered)].slice(0, unmastered.length > 0 ? unmastered.length : items.length)
        : shuffle(items);
      queue = base;
    }
    initialTotal = queue.length;
    completedCount = 0;
    cleanCount = 0;
    missTotal = 0;
    masteredInSession = 0;
    active = null;
    loadNextActive();
  }

  function prepareActiveForItem(item) {
    const profile = getProfile();
    const rec = getWordRecord(profile, item.entry.id);
    const skill = pickSkillForWord(rec, focusMode);
    const { entry } = item;

    if (skill === 'meaning') {
      const distractors = selectWordDistractors(entry, distractorPool, profile, 3);
      return {
        item,
        skill,
        options: shuffle([entry, ...distractors]),
        selectedId: null,
        checked: false,
        lastCorrect: false,
      };
    }

    if (skill === 'recall_tap') {
      const distractors = selectWordDistractors(entry, distractorPool, profile, 3);
      return {
        item,
        skill,
        options: shuffle([entry, ...distractors]),
        selectedId: null,
        checked: false,
        lastCorrect: false,
        needsReinforce: false,
        spellInput: '',
        spellError: null,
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
        needsReinforce: false,
        spellInput: '',
        spellError: null,
      };
    }

    if (skill === 'form') {
      const nomDistractors = generateFormDistractors(entry, distractorPool, 'nom');
      const genDistractors = generateFormDistractors(entry, distractorPool, 'gen');
      return {
        item,
        skill,
        nomOptions: shuffle([entry.nom, ...nomDistractors]),
        genOptions: shuffle([entry.gen, ...genDistractors]),
        genderOptions: ['m', 'f', 'n'],
        step: 'nom',
        stepWrongChoice: null,
        stepMistakes: false,
        spellInput: '',
        spellError: null,
      };
    }

    // 'learn' or 'remediate'
    return {
      item,
      skill,
    };
  }

  function loadNextActive() {
    if (queue.length === 0) {
      active = null;
      return;
    }
    const nextItem = queue.shift();
    active = prepareActiveForItem(nextItem);
  }

  function requeueItem(item, offset = 2) {
    const insertAt = Math.min(offset, queue.length);
    queue.splice(insertAt, 0, item);
  }

  function finishCurrentItem({ advanceCount = true, isClean = true, becameMastered = false } = {}) {
    if (becameMastered) masteredInSession += 1;
    if (advanceCount) {
      completedCount += 1;
      if (isClean) cleanCount += 1;
    }
    loadNextActive();
    render();
  }

  function getBuilderStepMeta(entry) {
    const keys = getBuilderStepsForEntry(entry);
    return keys.map((key, idx) => {
      const nextKey = keys[idx + 1] || 'done';
      const nextLabel = nextKey === 'done' ? 'Continue →' : `Continue to ${STEP_LABELS[nextKey]} →`;
      return {
        key,
        num: idx + 1,
        label: `${idx + 1}. ${STEP_LABELS[key]}`,
        next: nextKey,
        nextLabel,
      };
    });
  }

  function recordOutcome(entryId, skill, isCorrect) {
    const result = onRecordSkill?.(entryId, skill, isCorrect) || { becameMastered: false };
    if (isCorrect) {
      if (result.becameMastered) masteredInSession += 1;
    } else {
      missTotal += 1;
    }
    return result;
  }

  function renderModeTabs() {
    if (sessionKind !== 'lesson') return '';
    const modes = [
      { id: 'auto', label: 'Auto-Rotate' },
      { id: 'meaning', label: 'Meaning (LA→EN)' },
      { id: 'recall', label: 'Recall (EN→LA)' },
      { id: 'form', label: 'Form & Gender' },
    ];
    return `
      <div class="drill-nav-group">
        ${sidebarSlot ? '<div class="drill-nav-label">Drill Focus</div>' : ''}
        <div class="segmented" role="group" aria-label="Practice skill filter">
          ${modes
            .map(
              (m) =>
                `<button type="button" data-focus-mode="${m.id}" class="${focusMode === m.id ? 'is-active' : ''}">${escapeHtml(m.label)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderProgressBlock(progressPct, currentDisplay, isComplete = false) {
    const labelLeft = isComplete
      ? `${sessionTitle} · Complete`
      : `${sessionTitle} · Item ${currentDisplay} of ${initialTotal}`;
    return `
      <div class="drill-progress-bar">
        <div class="drill-progress-meta">
          <span>${escapeHtml(labelLeft)}</span>
          <span>Clean: ${cleanCount} · Missed: ${missTotal}${masteredInSession > 0 ? ` · ★ ${masteredInSession}` : ''}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>
    `;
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
    const troubleBadge = isWordProblem(rec)
      ? `<span class="stage-pill-tag stage-pill-tag--problem">Problem Area</span>`
      : '';
    const stageBadge =
      skill === 'recall_tap'
        ? `<span class="stage-pill-tag stage-pill-tag--slate">Stage 1 of 2 · Tap</span>`
        : skill === 'recall_type'
          ? `<span class="stage-pill-tag stage-pill-tag--gold">Stage 2 of 2 · Type to Master</span>`
          : skill === 'remediate'
            ? `<span class="stage-pill-tag stage-pill-tag--problem">Refresher After 2 Misses</span>`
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

  function renderMasteryWidget(summaryMode = false) {
    if (sessionKind === 'lesson') {
      const sourceEntries = Array.isArray(lessonEntries) && lessonEntries.length > 0
        ? lessonEntries
        : items.map((it) => it.entry);
      const breakdown = computeLessonMasteryBreakdown(sourceEntries, getProfile());
      return renderMasteryBreakdownHtml(breakdown, { heading: 'Lesson Mastery', summaryMode });
    }
    if (typeof getBankProgress === 'function') {
      return renderBankProgressHtml(getBankProgress(), { summaryMode });
    }
    return '';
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
          ? 'Problem Areas Workout Complete!'
          : 'Practice Round Complete!';
    const subtitle =
      masteredInSession > 0
        ? `You proved ${masteredInSession} newly mastered ${masteredInSession === 1 ? 'word' : 'words'} with objective answers.`
        : 'Every clean answer advances your mastery streaks and spaced-review intervals.';

    const primaryLabel =
      sessionKind === 'daily' && hasMoreDaily
        ? 'Continue Another 10 →'
        : sessionKind === 'lesson'
          ? 'Practice Another Round'
          : 'Run Another Session';
    const onPrimary =
      sessionKind === 'daily' && hasMoreDaily && typeof onContinueMore === 'function'
        ? onContinueMore
        : () => {
            buildQueueForMode();
            render();
          };
    const secondaryLabel = sessionKind === 'lesson' ? 'Open Word Lesson' : null;
    const onSecondary = sessionKind === 'lesson' ? () => onSwitchMode?.('learn') : null;

    renderSummaryCard({
      container,
      title: summaryTitle,
      scoreText: `${cleanCount} clean · ${missTotal} missed (${pct}%)`,
      subtitle,
      masteryPanelHtml: renderMasteryWidget(true),
      lessonSealedNow: result?.sealedNow,
      lessonAlreadySealed: result?.alreadySealed,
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
    const hasGen = Boolean(entry.gen && entry.gen !== 'indecl.');
    const speakPhrase = hasGen ? `${entry.nom}, ${entry.gen}` : entry.nom;
    const badge = genderBadgeHtml(entry.gender);
    const fullEntryText = [entry.nom, entry.gen, genderLabel(entry.gender)].filter(Boolean).join(', ');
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
          <div class="lesson-word-main">
            <div class="lesson-latin latin-text">${escapeHtml(entry.nom)}</div>
            ${
              entry.gen || badge
                ? `<div class="lesson-gen-row latin-text">
                     ${entry.gen ? `<span>${escapeHtml(entry.gen)}</span>` : ''}
                     ${badge}
                     ${genderFullName(entry.gender) ? `<span class="gender-choice-sub">${escapeHtml(genderFullName(entry.gender))}</span>` : ''}
                   </div>`
                : ''
            }
            <div class="lesson-english">${escapeHtml(entry.english)}</div>
          </div>
          ${mnemonicHtml(entry, isRem ? 'Memory Hook — Lock It In' : 'Memory Bridge (English Derivatives)')}
          ${entry.note ? `<p class="lesson-stem-note">${escapeHtml(entry.note)}</p>` : ''}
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
            <div class="builder-kicker">Choose the Correct English Meaning</div>
            <div class="lesson-latin latin-text">${escapeHtml(entry.nom)}</div>
            ${
              entry.gen || badge
                ? `<div class="lesson-gen-row latin-text" style="margin-top:4px;">
                     ${entry.gen ? `<span>${escapeHtml(entry.gen)}</span>` : ''}
                     ${badge}
                   </div>`
                : ''
            }
          </div>

          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, skill)}
          </div>

          <div class="choice-grid">
            ${active.options
              .map(
                (opt, i) =>
                  `<button type="button" class="choice-tile ${optClass(opt)}" data-meaning-id="${escapeHtml(opt.id)}" ${active.checked ? 'disabled' : ''}>${kbdHtml(String(i + 1), 'kbd-badge--corner')}${escapeHtml(opt.english)}</button>`
              )
              .join('')}
          </div>

          ${
            active.checked
              ? `<div class="feedback-banner ${active.lastCorrect ? 'feedback-banner--correct' : 'feedback-banner--wrong'}" data-testid="practice-feedback">
                   <div class="feedback-title">
                     <span>${active.lastCorrect ? '✓ Correct Meaning!' : `✕ Not Quite — "${escapeHtml(entry.english)}"`} ${masteredBadgeHtml(active.becameMastered)}</span>
                     <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                   </div>
                   <div class="feedback-body">
                     <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}
                     ${entry.note ? `<br><span style="color:var(--ink-muted)">${escapeHtml(entry.note)}</span>` : ''}
                     ${mnemonicHtml(entry)}
                   </div>
                 </div>
                 <div class="drill-footer-actions">
                   <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Session' : 'Next Word →'} ${kbdHtml('Enter')}</button>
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
          <div class="builder-prompt-card">
            <div class="builder-kicker">Choose the Matching Latin Word</div>
            <div class="builder-english">${escapeHtml(entry.english)}</div>
          </div>

          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, skill)}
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
                     <span>✓ Stage 1 Cleared — Typed Recall Unlocked! ${masteredBadgeHtml(active.becameMastered)}</span>
                     <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                   </div>
                   <div class="feedback-body">
                     <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}
                     ${mnemonicHtml(entry)}
                   </div>
                 </div>
                 <div class="drill-footer-actions">
                   <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Session' : 'Next Word →'} ${kbdHtml('Enter')}</button>
                 </div>`
              : active.checked && !active.lastCorrect
                ? `<div class="feedback-banner feedback-banner--wrong" data-testid="practice-feedback">
                     <div class="feedback-title">
                       <span>✕ Correct Answer: <span class="latin-text">${escapeHtml(entry.nom)}</span></span>
                       <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                     </div>
                     <div class="feedback-body">
                       <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}
                       ${mnemonicHtml(entry)}
                     </div>
                     <form class="reinforce-form" data-testid="reinforce-form" novalidate>
                       <p class="spell-prompt">Type <strong class="latin-text">${escapeHtml(entry.nom)}</strong> without accents to reinforce it:</p>
                       <label for="practice-reinforce-input" class="sr-only">Type the correct Latin word without accents</label>
                       <input id="practice-reinforce-input" class="spell-input latin-text" data-testid="reinforce-input" type="text" value="${escapeHtml(active.spellInput)}" placeholder="Type without accents..." autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false">
                       ${active.spellError ? `<div class="spell-error" role="alert">${escapeHtml(active.spellError)}</div>` : ''}
                       <div class="spell-actions">
                         <button type="submit" class="btn btn-primary" style="min-width:190px;">Confirm Spelling ${kbdHtml('Enter')}</button>
                         <button type="button" class="btn btn-ghost" data-action="skip-reinforce">Skip</button>
                       </div>
                     </form>
                   </div>`
                : ''
          }
        </div>
      `;
    } else if (skill === 'recall_type') {
      const wordCount = String(entry.nom || '').trim().split(/\s+/).filter(Boolean).length;
      const multiHint = wordCount > 1 ? `<div class="hint-chip">${wordCount} words</div>` : '';
      const hintLine = active.hintUsed && !active.checked
        ? `<div class="hint-chip hint-chip--active">Hint: <span class="latin-text">${escapeHtml(buildFirstLetterHint(entry.nom))}</span></div>`
        : '';

      bodyHtml = `
        <div class="marble-card marble-card--gold" data-testid="recall-type-card">
          ${renderMetaRow(item, skill, rec)}
          <div class="builder-prompt-card">
            <div class="builder-kicker">Type the Latin Nominative (No Accents Needed)</div>
            <div class="builder-english">${escapeHtml(entry.english)}</div>
            <div class="hint-row">${multiHint}${hintLine}</div>
          </div>

          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, skill)}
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
                          placeholder="Type Latin nominative..."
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
                       <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}
                       ${mnemonicHtml(entry)}
                     </div>
                   </div>
                   <div class="drill-footer-actions">
                     <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Session' : 'Next Word →'} ${kbdHtml('Enter')}</button>
                   </div>`
                : active.outcome === 'hinted'
                  ? `<div class="feedback-banner feedback-banner--review" data-testid="practice-feedback">
                       <div class="feedback-title">
                         <span>✓ Correct with Hint — Try Again Without One</span>
                         <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                       </div>
                       <div class="feedback-body">
                         <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}. We'll bring this word back soon so you can prove it unassisted.
                         ${mnemonicHtml(entry)}
                       </div>
                     </div>
                     <div class="drill-footer-actions">
                       <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">Continue → ${kbdHtml('Enter')}</button>
                     </div>`
                  : `<div class="feedback-banner feedback-banner--wrong" data-testid="practice-feedback">
                       <div class="feedback-title">
                         <span>✕ ${active.revealed ? 'Answer Revealed' : 'Not Quite'} — <span class="latin-text">${escapeHtml(entry.nom)}</span></span>
                         <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                       </div>
                       <div class="feedback-body">
                         <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}
                         ${mnemonicHtml(entry)}
                       </div>
                       <form class="reinforce-form" data-testid="reinforce-form" novalidate>
                         <p class="spell-prompt">Type <strong class="latin-text">${escapeHtml(entry.nom)}</strong> without accents to reinforce the spelling:</p>
                         <label for="practice-reinforce-input" class="sr-only">Type the correct Latin word without accents</label>
                         <input id="practice-reinforce-input" class="spell-input latin-text" data-testid="reinforce-input" type="text" value="${escapeHtml(active.spellInput)}" placeholder="Type without accents..." autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false">
                         ${active.spellError ? `<div class="spell-error" role="alert">${escapeHtml(active.spellError)}</div>` : ''}
                         <div class="spell-actions">
                           <button type="submit" class="btn btn-primary" style="min-width:190px;">Confirm Spelling ${kbdHtml('Enter')}</button>
                           <button type="button" class="btn btn-ghost" data-action="skip-reinforce">Skip</button>
                         </div>
                       </form>
                     </div>`
          }
        </div>
      `;
    } else if (skill === 'form') {
      const stepMetaList = getBuilderStepMeta(entry);
      const activeKeys = stepMetaList.map((s) => s.key);
      const stepOrder = [...activeKeys, 'done'];
      const stepIdx = stepOrder.indexOf(active.step);
      const currentMeta = stepMetaList.find((s) => s.key === active.step);
      const reviewingWrong = active.stepWrongChoice !== null;
      const hasGenStep = activeKeys.includes('gen');
      const hasGenderStep = activeKeys.includes('gender');

      const optionClass = (opt, target) => {
        if (!reviewingWrong) return '';
        if (opt === target) return 'is-correct';
        if (active.stepWrongChoice === opt) return 'is-wrong';
        return '';
      };

      const previewSlots = [];
      if (stepIdx === 0) previewSlots.push(`<span class="preview-slot">${hasGenStep ? 'Nominative' : 'Latin Form'}</span>`);
      else previewSlots.push(`<span class="preview-slot is-solved latin-text">✓ ${escapeHtml(entry.nom)}</span>`);
      if (hasGenStep) {
        const genIdx = activeKeys.indexOf('gen');
        previewSlots.push(
          stepIdx > genIdx
            ? `<span class="preview-slot is-solved latin-text">✓ ${escapeHtml(entry.gen)}</span>`
            : `<span class="preview-slot">Genitive</span>`
        );
      } else if (entry.gen) {
        previewSlots.push(`<span class="preview-slot is-solved latin-text">${escapeHtml(entry.gen)}</span>`);
      }
      if (hasGenderStep) {
        const genderIdx = activeKeys.indexOf('gender');
        previewSlots.push(
          stepIdx > genderIdx
            ? `<span class="preview-slot is-solved">${escapeHtml(`✓ ${genderLabel(entry.gender)}`)}</span>`
            : `<span class="preview-slot">gender</span>`
        );
      } else if (genderLabel(entry.gender)) {
        previewSlots.push(`<span class="preview-slot is-solved">${escapeHtml(genderLabel(entry.gender))}</span>`);
      }

      const stepsBarHtml = `
        <div class="builder-steps-bar" aria-label="Word build progress">
          ${stepMetaList
            .map((meta, i) => {
              const isDone = stepIdx > i || active.step === 'done';
              const isActive = active.step === meta.key;
              return `<span class="builder-step-pill ${isDone ? 'is-done' : isActive ? 'is-active' : ''}">${isDone ? '✓ ' : ''}${escapeHtml(meta.label)}</span>`;
            })
            .join('')}
        </div>
      `;

      let stepBody = '';
      if (active.step === 'nom') {
        stepBody = `
          <div class="builder-section">
            <div class="builder-section-label">Step ${currentMeta.num} · Choose the ${hasGenStep ? 'Nominative Singular' : 'Latin Form'}</div>
            <div class="choice-grid">
              ${active.nomOptions
                .map(
                  (opt, i) =>
                    `<button type="button" class="choice-tile latin-text ${optionClass(opt, entry.nom)}" data-nom="${escapeHtml(opt)}" ${reviewingWrong ? 'disabled' : ''}>${kbdHtml(String(i + 1), 'kbd-badge--corner')}${escapeHtml(opt)}</button>`
                )
                .join('')}
            </div>
          </div>
          ${
            reviewingWrong
              ? `<div class="feedback-banner feedback-banner--wrong" data-testid="step-feedback">
                   <div class="feedback-title"><span>✕ Correct ${hasGenStep ? 'Nominative' : 'Form'}: <span class="latin-text">${escapeHtml(entry.nom)}</span></span></div>
                   <form class="reinforce-form" data-testid="reinforce-form" novalidate>
                     <p class="spell-prompt">Type <strong class="latin-text">${escapeHtml(entry.nom)}</strong> without accents to reinforce the proper ending:</p>
                     <label for="builder-reinforce-input" class="sr-only">Type the correct Latin form without accents</label>
                     <input id="builder-reinforce-input" class="spell-input latin-text" data-testid="reinforce-input" type="text" value="${escapeHtml(active.spellInput)}" placeholder="Type without accents..." autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false">
                     ${active.spellError ? `<div class="spell-error" role="alert">${escapeHtml(active.spellError)}</div>` : ''}
                     <div class="spell-actions">
                       <button type="submit" class="btn btn-primary" style="min-width:190px;">Confirm Spelling ${kbdHtml('Enter')}</button>
                       <button type="button" class="btn btn-ghost" data-action="skip-reinforce">Skip</button>
                     </div>
                   </form>
                 </div>`
              : ''
          }
        `;
      } else if (active.step === 'gen') {
        stepBody = `
          <div class="builder-section">
            <div class="builder-section-label">Step ${currentMeta.num} · Choose the Genitive Singular</div>
            <div class="choice-grid">
              ${active.genOptions
                .map(
                  (opt, i) =>
                    `<button type="button" class="choice-tile latin-text ${optionClass(opt, entry.gen)}" data-gen="${escapeHtml(opt)}" ${reviewingWrong ? 'disabled' : ''}>${kbdHtml(String(i + 1), 'kbd-badge--corner')}${escapeHtml(opt)}</button>`
                )
                .join('')}
            </div>
          </div>
          ${
            reviewingWrong
              ? `<div class="feedback-banner feedback-banner--wrong" data-testid="step-feedback">
                   <div class="feedback-title"><span>✕ Correct Genitive: <span class="latin-text">${escapeHtml(entry.gen)}</span></span></div>
                   <form class="reinforce-form" data-testid="reinforce-form" novalidate>
                     <p class="spell-prompt">Type <strong class="latin-text">${escapeHtml(entry.gen)}</strong> without accents to reinforce the genitive ending:</p>
                     <label for="builder-reinforce-input" class="sr-only">Type the correct Latin genitive without accents</label>
                     <input id="builder-reinforce-input" class="spell-input latin-text" data-testid="reinforce-input" type="text" value="${escapeHtml(active.spellInput)}" placeholder="Type without accents..." autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false">
                     ${active.spellError ? `<div class="spell-error" role="alert">${escapeHtml(active.spellError)}</div>` : ''}
                     <div class="spell-actions">
                       <button type="submit" class="btn btn-primary" style="min-width:190px;">Confirm Spelling ${kbdHtml('Enter')}</button>
                       <button type="button" class="btn btn-ghost" data-action="skip-reinforce">Skip</button>
                     </div>
                   </form>
                 </div>`
              : ''
          }
        `;
      } else if (active.step === 'gender') {
        stepBody = `
          <div class="builder-section">
            <div class="builder-section-label">Step ${currentMeta.num} · Choose the Gender</div>
            <div class="choice-grid choice-grid--gender">
              ${active.genderOptions
                .map(
                  (opt, i) =>
                    `<button type="button" class="choice-tile ${optionClass(opt, entry.gender)}" data-gender="${opt}" ${reviewingWrong ? 'disabled' : ''}>
                       ${kbdHtml(String(i + 1), 'kbd-badge--corner')}
                       ${escapeHtml(genderLabel(opt))}
                       <span class="gender-choice-sub">${escapeHtml(genderFullName(opt))}</span>
                     </button>`
                )
                .join('')}
            </div>
          </div>
          ${
            reviewingWrong
              ? `<div class="feedback-banner feedback-banner--wrong" data-testid="step-feedback">
                   <div class="feedback-title"><span>✕ Correct Gender: ${escapeHtml(genderLabel(entry.gender))} (${escapeHtml(genderFullName(entry.gender))})</span></div>
                   <div class="feedback-body">Remember: <strong class="latin-text">${escapeHtml(fullEntryText)}</strong>.</div>
                 </div>
                 <div class="drill-footer-actions">
                   <button type="button" class="btn btn-primary" data-action="continue-step" style="min-width:210px;">${escapeHtml(currentMeta.nextLabel)} ${kbdHtml('Enter')}</button>
                 </div>`
              : ''
          }
        `;
      } else {
        stepBody = `
          <div class="feedback-banner ${active.stepMistakes ? 'feedback-banner--review' : 'feedback-banner--correct'}" data-testid="builder-feedback">
            <div class="feedback-title">
              <span>${active.stepMistakes ? '✓ Word Completed — Review the Form' : '✓ Exact Form!'} ${masteredBadgeHtml(active.becameMastered)}</span>
              <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
            </div>
            <div class="feedback-body">
              <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}
              ${entry.note ? `<br><span style="color:var(--ink-muted)">${escapeHtml(entry.note)}</span>` : ''}
              ${mnemonicHtml(entry)}
            </div>
          </div>
          <div class="drill-footer-actions">
            <button type="button" class="btn btn-primary" data-action="next-item" style="min-width:210px;">${queue.length === 0 ? 'Finish Session' : 'Next Word →'} ${kbdHtml('Enter')}</button>
          </div>
        `;
      }

      bodyHtml = `
        <div class="marble-card marble-card--slate" data-testid="form-builder-card">
          ${renderMetaRow(item, skill, rec)}
          ${stepsBarHtml}
          <div class="builder-prompt-card">
            <div class="builder-kicker">Build the Latin Dictionary Entry</div>
            <div class="builder-english">${escapeHtml(entry.english)}</div>
            <div class="builder-preview" aria-live="polite">${previewSlots.join(', ')}</div>
          </div>
          <div class="word-progress-strip" data-testid="word-progress-strip">
            <span class="word-progress-label">This word:</span>
            ${skillDotsHtml(rec, skill)}
          </div>
          ${stepBody}
        </div>
      `;
    }

    if (sidebarSlot) {
      sidebarSlot.innerHTML = `${renderModeTabs()}${renderProgressBlock(progressPct, currentDisplay, false)}${renderMasteryWidget(false)}`;
      wireFocusModeButtons(sidebarSlot);
    }

    container.innerHTML = sidebarSlot
      ? bodyHtml
      : `
      <div class="drill-controls-row">${renderModeTabs()}</div>
      ${renderProgressBlock(progressPct, currentDisplay, false)}
      ${bodyHtml}
    `;

    if (!sidebarSlot) wireFocusModeButtons(container);

    container.querySelectorAll('[data-action="speak"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        speakLatin(speakPhrase);
      });
    });

    // Learn / Remediate continue
    container.querySelector('[data-action="ready-practice"]')?.addEventListener('click', () => {
      if (skill === 'learn') {
        onIntroduceWord?.(entry.id);
      } else {
        onClearRemediation?.(entry.id);
      }
      // Put right back at the front so the student proves it immediately!
      requeueItem(item, 0);
      loadNextActive();
      render();
    });

    // Meaning Match
    container.querySelectorAll('[data-meaning-id]').forEach((btn) => {
      btn.addEventListener('click', () => handleMeaningChoice(btn.dataset.meaningId));
    });

    // Recall Stage 1 Tap
    container.querySelectorAll('[data-recall-id]').forEach((btn) => {
      btn.addEventListener('click', () => handleRecallTapChoice(btn.dataset.recallId));
    });

    // Recall Stage 2 Typed
    const recallForm = container.querySelector('[data-testid="recall-type-form"]');
    const recallInput = container.querySelector('[data-testid="recall-type-input"]');
    if (recallInput) {
      recallInput.addEventListener('input', () => {
        active.input = recallInput.value;
      });
      focusLater(recallInput, () => destroyed);
    }
    recallForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!active || active.checked) return;
      const val = recallInput ? recallInput.value : active.input;
      active.input = val;
      if (!val.trim()) {
        recallInput?.focus();
        return;
      }
      if (normalizeSpell(val) === normalizeSpell(entry.nom)) {
        if (active.hintUsed) {
          active.checked = true;
          active.outcome = 'hinted';
          requeueItem(item, 2);
        } else {
          active.checked = true;
          active.outcome = 'correct';
          const res = recordOutcome(entry.id, 'recall_type', true);
          active.becameMastered = Boolean(res?.becameMastered);
        }
      } else {
        active.checked = true;
        active.outcome = 'wrong';
        active.needsReinforce = true;
        recordOutcome(entry.id, 'recall_type', false);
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
      active.needsReinforce = true;
      recordOutcome(entry.id, 'recall_type', false);
      requeueItem(item, 2);
      render();
    });

    // Form & Gender Builder choices
    if (skill === 'form') {
      const currentMeta = getBuilderStepMeta(entry).find((s) => s.key === active.step);
      container.querySelectorAll('[data-nom]').forEach((btn) => {
        btn.addEventListener('click', () => handleFormChoice('nom', btn.dataset.nom, entry.nom, currentMeta.next, entry));
      });
      container.querySelectorAll('[data-gen]').forEach((btn) => {
        btn.addEventListener('click', () => handleFormChoice('gen', btn.dataset.gen, entry.gen, currentMeta.next, entry));
      });
      container.querySelectorAll('[data-gender]').forEach((btn) => {
        btn.addEventListener('click', () => handleFormChoice('gender', btn.dataset.gender, entry.gender, currentMeta.next, entry));
      });
      container.querySelector('[data-action="continue-step"]')?.addEventListener('click', () => {
        if (currentMeta) advanceFormStep(currentMeta.next, entry);
      });
    }

    // Shared reinforcement input (Recall Tap miss, Recall Type miss, Form Nom/Gen miss)
    const reinforceForm = container.querySelector('[data-testid="reinforce-form"]');
    const reinforceInput = container.querySelector('[data-testid="reinforce-input"]');
    if (reinforceInput) {
      reinforceInput.addEventListener('input', () => {
        active.spellInput = reinforceInput.value;
      });
      focusLater(reinforceInput, () => destroyed);
    }

    reinforceForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const expected = skill === 'form' && active.step === 'gen' ? entry.gen : entry.nom;
      const val = reinforceInput ? reinforceInput.value : active.spellInput;
      active.spellInput = val;
      if (normalizeSpell(val) === normalizeSpell(expected)) {
        if (skill === 'form') {
          const currentMeta = getBuilderStepMeta(entry).find((s) => s.key === active.step);
          if (currentMeta) advanceFormStep(currentMeta.next, entry);
        } else {
          finishCurrentItem({ advanceCount: false, isClean: false });
        }
      } else {
        active.spellError = `Not quite — type "${stripDiacritics(expected)}" (no accents needed).`;
        render();
      }
    });

    container.querySelector('[data-action="skip-reinforce"]')?.addEventListener('click', () => {
      if (skill === 'form') {
        const currentMeta = getBuilderStepMeta(entry).find((s) => s.key === active.step);
        if (currentMeta) advanceFormStep(currentMeta.next, entry);
      } else {
        finishCurrentItem({ advanceCount: false, isClean: false });
      }
    });

    container.querySelector('[data-action="next-item"]')?.addEventListener('click', () => {
      advanceAfterFeedback();
    });
  }

  function advanceAfterFeedback() {
    if (!active) return;
    if (active.skill === 'meaning') {
      finishCurrentItem({ advanceCount: active.lastCorrect, isClean: active.lastCorrect });
    } else if (active.skill === 'recall_tap') {
      finishCurrentItem({ advanceCount: active.lastCorrect, isClean: active.lastCorrect });
    } else if (active.skill === 'recall_type') {
      finishCurrentItem({ advanceCount: active.outcome === 'correct', isClean: active.outcome === 'correct' });
    } else if (active.skill === 'form') {
      finishCurrentItem({ advanceCount: !active.stepMistakes, isClean: !active.stepMistakes });
    }
  }

  function handleMeaningChoice(chosenId) {
    if (!active || active.skill !== 'meaning' || active.checked) return;
    const { entry } = active.item;
    active.selectedId = chosenId;
    active.checked = true;
    active.lastCorrect = chosenId === entry.id;
    const res = recordOutcome(entry.id, 'meaning', active.lastCorrect);
    active.becameMastered = Boolean(res?.becameMastered);
    if (!active.lastCorrect) {
      requeueItem(active.item, 2);
    }
    render();
  }

  function handleRecallTapChoice(chosenId) {
    if (!active || active.skill !== 'recall_tap' || active.checked) return;
    const { entry } = active.item;
    active.selectedId = chosenId;
    active.checked = true;
    active.lastCorrect = chosenId === entry.id;
    const res = recordOutcome(entry.id, 'recall_tap', active.lastCorrect);
    active.becameMastered = Boolean(res?.becameMastered);
    if (!active.lastCorrect) {
      active.needsReinforce = true;
      requeueItem(active.item, 2);
    }
    render();
  }

  function advanceFormStep(nextStep, entry) {
    active.step = nextStep;
    active.stepWrongChoice = null;
    active.spellInput = '';
    active.spellError = null;
    if (nextStep === 'done') {
      const res = recordOutcome(entry.id, 'form', !active.stepMistakes);
      active.becameMastered = Boolean(res?.becameMastered);
      if (active.stepMistakes) {
        requeueItem(active.item, 2);
      }
    }
    render();
  }

  function handleFormChoice(stepKey, chosen, target, nextStep, entry) {
    if (!active || active.skill !== 'form' || active.step !== stepKey || active.stepWrongChoice !== null) return;
    if (chosen === target) {
      advanceFormStep(nextStep, entry);
    } else {
      active.stepWrongChoice = chosen;
      active.stepMistakes = true;
      active.spellInput = '';
      active.spellError = null;
      render();
    }
  }

  function onKeyDown(e) {
    if (destroyed) return false;
    if (!active) {
      if (isEnterKey(e)) {
        if (sessionKind === 'daily' && hasMoreDaily && typeof onContinueMore === 'function') {
          onContinueMore();
        } else {
          buildQueueForMode();
          render();
        }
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

    if (skill === 'meaning') {
      if (!active.checked) {
        const digit = getDigitIndex(e);
        if (digit >= 0 && digit < active.options.length) {
          handleMeaningChoice(active.options[digit].id);
          return true;
        }
      } else if (isEnterKey(e) || isSpaceKey(e)) {
        advanceAfterFeedback();
        return true;
      }
      return false;
    }

    if (skill === 'recall_tap') {
      if (!active.checked) {
        const digit = getDigitIndex(e);
        if (digit >= 0 && digit < active.options.length) {
          handleRecallTapChoice(active.options[digit].id);
          return true;
        }
      } else if (active.lastCorrect && (isEnterKey(e) || isSpaceKey(e))) {
        advanceAfterFeedback();
        return true;
      } else if (!active.lastCorrect && isEnterKey(e)) {
        const reinforceInput = container.querySelector('[data-testid="reinforce-input"]');
        const reinforceForm = container.querySelector('[data-testid="reinforce-form"]');
        if (reinforceInput && reinforceInput.value.trim().length > 0 && reinforceForm) {
          reinforceForm.requestSubmit?.();
          return true;
        }
        if (reinforceInput) {
          reinforceInput.focus();
          return true;
        }
      }
      return false;
    }

    if (skill === 'recall_type') {
      if (!active.checked && isEnterKey(e)) {
        const recallInput = container.querySelector('[data-testid="recall-type-input"]');
        const recallForm = container.querySelector('[data-testid="recall-type-form"]');
        if (recallInput && recallInput.value.trim().length > 0 && recallForm) {
          recallForm.requestSubmit?.();
          return true;
        }
        if (recallInput) {
          recallInput.focus();
          return true;
        }
      }
      if (active.checked && (active.outcome === 'correct' || active.outcome === 'hinted') && (isEnterKey(e) || isSpaceKey(e))) {
        advanceAfterFeedback();
        return true;
      }
      if (active.checked && active.outcome === 'wrong' && isEnterKey(e)) {
        const reinforceInput = container.querySelector('[data-testid="reinforce-input"]');
        const reinforceForm = container.querySelector('[data-testid="reinforce-form"]');
        if (reinforceInput && reinforceInput.value.trim().length > 0 && reinforceForm) {
          reinforceForm.requestSubmit?.();
          return true;
        }
        if (reinforceInput) {
          reinforceInput.focus();
          return true;
        }
      }
      return false;
    }

    if (skill === 'form') {
      const meta = getBuilderStepMeta(entry).find((s) => s.key === active.step);
      if (active.step === 'done' && (isEnterKey(e) || isSpaceKey(e))) {
        advanceAfterFeedback();
        return true;
      }
      if (active.stepWrongChoice !== null) {
        if (active.step === 'gender' && meta && (isEnterKey(e) || isSpaceKey(e))) {
          advanceFormStep(meta.next, entry);
          return true;
        }
        if ((active.step === 'nom' || active.step === 'gen') && isEnterKey(e)) {
          const reinforceInput = container.querySelector('[data-testid="reinforce-input"]');
          const reinforceForm = container.querySelector('[data-testid="reinforce-form"]');
          if (reinforceInput && reinforceInput.value.trim().length > 0 && reinforceForm) {
            reinforceForm.requestSubmit?.();
            return true;
          }
          if (reinforceInput) {
            reinforceInput.focus();
            return true;
          }
        }
        return false;
      }
      if (!meta) return false;
      const digit = getDigitIndex(e);
      if (active.step === 'nom' && digit >= 0 && digit < active.nomOptions.length) {
        handleFormChoice('nom', active.nomOptions[digit], entry.nom, meta.next, entry);
        return true;
      }
      if (active.step === 'gen' && digit >= 0 && digit < active.genOptions.length) {
        handleFormChoice('gen', active.genOptions[digit], entry.gen, meta.next, entry);
        return true;
      }
      if (active.step === 'gender') {
        const genderKey = getGenderKey(e);
        if (digit >= 0 && digit < active.genderOptions.length) {
          handleFormChoice('gender', active.genderOptions[digit], entry.gender, meta.next, entry);
          return true;
        }
        if (genderKey) {
          handleFormChoice('gender', genderKey, entry.gender, meta.next, entry);
          return true;
        }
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
