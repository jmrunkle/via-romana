/* ==========================================================================
   Via Romana — Drill Engine & SRS Scheduler
   Modes:
     1. Bidirectional SRS Flashcards (EN→LA, LA→EN, Mixed)
     2. Form & Gender Builder (Tap-Only)
     3. Derivative Bridge (English derivative → Latin root)
   ========================================================================== */

const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MIN_MS = 10 * 60 * 1000;

export const MASTERY_THRESHOLD = 0.8;
export const MIN_MASTERY_ATTEMPTS = 2;
export const MASTERY_WINDOW = 10;

export function recordWordAttempt(profile, entryId, isCorrect) {
  if (!profile || !entryId) return null;
  if (!profile.mastery || typeof profile.mastery !== 'object') {
    profile.mastery = {};
  }
  const prev = profile.mastery[entryId];
  const recent = Array.isArray(prev?.recent) ? prev.recent.slice(-(MASTERY_WINDOW - 1)) : [];
  recent.push(isCorrect ? 1 : 0);
  const rec = {
    attempts: (Number(prev?.attempts) || 0) + 1,
    correct: (Number(prev?.correct) || 0) + (isCorrect ? 1 : 0),
    recent,
  };
  profile.mastery[entryId] = rec;
  return rec;
}

export function getWordAccuracy(rec) {
  const recent = Array.isArray(rec?.recent) ? rec.recent : [];
  if (recent.length === 0) return 0;
  const hits = recent.reduce((acc, v) => acc + (v ? 1 : 0), 0);
  return hits / recent.length;
}

export function isWordMastered(rec) {
  const recent = Array.isArray(rec?.recent) ? rec.recent : [];
  return recent.length >= MIN_MASTERY_ATTEMPTS && getWordAccuracy(rec) >= MASTERY_THRESHOLD;
}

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

/* ==========================================================================
   Speech Synthesis Helper
   ========================================================================== */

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

/* ==========================================================================
   SRS Scheduler (Leitner / SM-2 Lite)
   ========================================================================== */

export function cardKey(entryId, direction) {
  return `${entryId}__${direction}`;
}

export function defaultCardState() {
  return {
    reps: 0,
    interval: 0,
    ease: 2.5,
    due: 0,
    lapses: 0,
    lastReviewed: 0,
  };
}

export function getCardState(profile, entryId, direction) {
  const stored = profile?.cards?.[cardKey(entryId, direction)];
  if (!stored) return defaultCardState();
  return {
    reps: Number(stored.reps) || 0,
    interval: Number(stored.interval) || 0,
    ease: Number(stored.ease) || 2.5,
    due: Number(stored.due) || 0,
    lapses: Number(stored.lapses) || 0,
    lastReviewed: Number(stored.lastReviewed) || 0,
  };
}

export function scheduleCard(cardState, rating, now = Date.now()) {
  const state = {
    reps: Number(cardState?.reps) || 0,
    interval: Number(cardState?.interval) || 0,
    ease: Number(cardState?.ease) || 2.5,
    due: Number(cardState?.due) || 0,
    lapses: Number(cardState?.lapses) || 0,
    lastReviewed: now,
  };

  if (rating === 'needs_work' || rating === 'again') {
    return {
      reps: 0,
      interval: 0,
      ease: Math.max(1.3, +(state.ease - 0.2).toFixed(2)),
      due: now,
      lapses: state.lapses + 1,
      lastReviewed: now,
    };
  }

  // Default: 'got_it'
  const interval =
    state.reps === 0
      ? 1
      : state.reps === 1
        ? 3
        : Math.round(Math.max(1, state.interval * state.ease));
  return {
    reps: state.reps + 1,
    interval,
    ease: Math.min(3.0, +(state.ease + 0.05).toFixed(2)),
    due: now + interval * DAY_MS,
    lapses: state.lapses,
    lastReviewed: now,
  };
}

export function formatInterval(nextState, now = Date.now()) {
  const diffMs = Math.max(0, nextState.due - now);
  if (diffMs < 60 * 60 * 1000) return '<10m';
  const days = Math.max(1, Math.round(diffMs / DAY_MS));
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  return `${months}mo`;
}

export function previewIntervals(cardState, now = Date.now()) {
  return {
    needs_work: formatInterval(scheduleCard(cardState, 'needs_work', now), now),
    got_it: formatInterval(scheduleCard(cardState, 'got_it', now), now),
  };
}

export function isCardDue(cardState, now = Date.now()) {
  return Boolean(cardState && cardState.lastReviewed > 0 && cardState.due <= now);
}

export function getDueEntries(entries, profile, direction = 'en_la', now = Date.now()) {
  const dirs = direction === 'mixed' ? ['en_la', 'la_en'] : [direction];
  return entries.filter((entry) =>
    dirs.some((dir) => isCardDue(getCardState(profile, entry.id, dir), now))
  );
}

/* ==========================================================================
   Shared Summary Renderer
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
  cityName,
  primaryLabel,
  onPrimary,
  nextModeLabel,
  onNextMode,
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
      ${unlockHtml}
      ${
        lessonSealedNow
          ? `<div class="summary-seal-notice">
               Imperial Wax Seal earned! <strong>${escapeHtml(cityName)}</strong> has been stamped on your Empire Map.
             </div>`
          : lessonAlreadySealed
            ? `<div class="summary-seal-notice">
                 All three drills are complete — this lesson carries the Imperial Wax Seal.
               </div>`
            : ''
      }
      <div class="summary-actions">
        ${nextModeLabel ? `<button type="button" class="btn btn-primary" data-action="next-mode">${escapeHtml(nextModeLabel)} ${kbdHtml('Enter')}</button>` : ''}
        <button type="button" class="btn btn-gold" data-action="retry">${escapeHtml(primaryLabel)}</button>
        <button type="button" class="btn btn-slate" data-action="map">Return to Empire Map</button>
      </div>
    </div>
  `;

  container.querySelector('[data-action="retry"]')?.addEventListener('click', onPrimary);
  container.querySelector('[data-action="next-mode"]')?.addEventListener('click', onNextMode);
  container.querySelector('[data-action="map"]')?.addEventListener('click', onMap);
}

/* ==========================================================================
   Mode 1: Bidirectional SRS Flashcards
   ========================================================================== */

export function createFlashcardsSession(entries, profile, options = {}) {
  const direction = options.direction || 'en_la';
  const now = Date.now();
  const duePairs = [];
  const allPairs = [];

  for (const entry of entries) {
    const dirs = direction === 'mixed' ? ['en_la', 'la_en'] : [direction];
    for (const dir of dirs) {
      const pair = { entry, dir };
      allPairs.push(pair);
      if (isCardDue(getCardState(profile, entry.id, dir), now)) {
        duePairs.push(pair);
      }
    }
  }

  let deckFilter = options.deckFilter || 'due';
  if (deckFilter === 'due' && duePairs.length === 0) {
    deckFilter = 'all';
  }

  const sourceQueue = deckFilter === 'due' ? duePairs : allPairs;
  return {
    direction,
    deckFilter,
    dueCount: duePairs.length,
    totalPool: allPairs.length,
    queue: shuffle(sourceQueue),
    initialTotal: sourceQueue.length,
    completedCount: 0,
    flipped: false,
    ratings: { needs_work: 0, got_it: 0 },
  };
}

export function renderFlashcardsDrill(container, ctx) {
  const { lesson, getProfile, onRateCard, onComplete, onSwitchMode, onBackToMap } = ctx;
  let session = createFlashcardsSession(lesson.entries, getProfile(), {
    direction: ctx.initialDirection || 'en_la',
    deckFilter: ctx.initialDeckFilter || 'due',
  });
  let destroyed = false;

  function render() {
    if (destroyed) return;
    if (session.queue.length === 0) {
      const result = onComplete({
        mode: 'flashcards',
        reviewed: session.completedCount,
        ratings: session.ratings,
      });
      renderSummaryCard({
        container,
        title: 'Optime! Flashcards Complete',
        scoreText: `${session.completedCount} cards reviewed`,
        subtitle: `Needs Work: ${session.ratings.needs_work} · Got It: ${session.ratings.got_it}. Intervals saved for your next return.`,
        lessonSealedNow: result?.sealedNow,
        lessonAlreadySealed: result?.alreadySealed,
        unlockedLessons: result?.unlockedLessons,
        unlockedCities: result?.unlockedCities,
        cityName: lesson.city,
        primaryLabel: 'Study Deck Again',
        onPrimary: () => {
          session = createFlashcardsSession(lesson.entries, getProfile(), {
            direction: session.direction,
            deckFilter: 'all',
          });
          render();
        },
        nextModeLabel: 'Next: Derivative Bridge →',
        onNextMode: () => onSwitchMode('derivatives'),
        onMap: onBackToMap,
      });
      return;
    }

    const current = session.queue[0];
    const { entry, dir } = current;
    const cardState = getCardState(getProfile(), entry.id, dir);
    const intervals = previewIntervals(cardState);
    const progressPct = session.initialTotal
      ? Math.min(100, Math.round((session.completedCount / session.initialTotal) * 100))
      : 0;
    const dirLabel = dir === 'en_la' ? 'EN → LA' : 'LA → EN';
    const hasGen = Boolean(entry.gen && entry.gen !== 'indecl.');
    const speakPhrase = hasGen ? `${entry.nom}, ${entry.gen}` : entry.nom;
    const badge = genderBadgeHtml(entry.gender);
    const fullFormText = entry.gen ? `${entry.nom}, ${entry.gen}` : entry.nom;

    const frontHtml =
      dir === 'en_la'
        ? `
          <div class="card-prompt">${escapeHtml(entry.english)}</div>
          <div class="card-hint">${hasGen ? 'Recall the Latin nominative, genitive, and gender aloud.' : 'Recall the Latin form aloud.'}</div>
        `
        : `
          <div class="card-prompt latin-text">${escapeHtml(entry.nom)}</div>
          ${entry.gen || badge ? `<div class="card-prompt-gen latin-text">${entry.gen ? escapeHtml(entry.gen) : ''}${entry.gen && badge ? ' · ' : ''}${badge}</div>` : ''}
          <div class="card-hint">Recall the English meaning and derivatives.</div>
        `;

    const backHtml =
      dir === 'en_la'
        ? `
          <div class="card-answer-main latin-text">${escapeHtml(entry.nom)}</div>
          ${
            entry.gen || badge
              ? `<div class="card-answer-sub latin-text">
                   ${entry.gen ? `<span>${escapeHtml(entry.gen)}</span>` : ''}
                   ${badge}
                   ${genderFullName(entry.gender) ? `<span class="gender-choice-sub">${escapeHtml(genderFullName(entry.gender))}</span>` : ''}
                 </div>`
              : ''
          }
          ${
            entry.derivatives?.length
              ? `<div class="derivatives-row">${entry.derivatives
                  .map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`)
                  .join('')}</div>`
              : ''
          }
          ${entry.note ? `<p class="card-note">${escapeHtml(entry.note)}</p>` : ''}
        `
        : `
          <div class="card-answer-main">${escapeHtml(entry.english)}</div>
          <div class="card-answer-sub latin-text">
            <span>${escapeHtml(fullFormText)}</span>
            ${badge}
          </div>
          ${
            entry.derivatives?.length
              ? `<div class="derivatives-row">${entry.derivatives
                  .map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`)
                  .join('')}</div>`
              : ''
          }
          ${entry.note ? `<p class="card-note">${escapeHtml(entry.note)}</p>` : ''}
        `;

    container.innerHTML = `
      <div class="drill-controls-row">
        <div class="segmented" role="group" aria-label="Flashcard direction">
          <button type="button" data-dir="en_la" class="${session.direction === 'en_la' ? 'is-active' : ''}">EN → LA</button>
          <button type="button" data-dir="la_en" class="${session.direction === 'la_en' ? 'is-active' : ''}">LA → EN</button>
          <button type="button" data-dir="mixed" class="${session.direction === 'mixed' ? 'is-active' : ''}">Mixed</button>
        </div>
        <div class="segmented" role="group" aria-label="Card selection">
          <button type="button" data-filter="due" class="${session.deckFilter === 'due' ? 'is-active' : ''}" ${session.dueCount === 0 ? 'disabled' : ''}>Due (${session.dueCount})</button>
          <button type="button" data-filter="all" class="${session.deckFilter === 'all' ? 'is-active' : ''}">All (${session.totalPool})</button>
        </div>
      </div>

      <div class="drill-progress-bar">
        <div class="drill-progress-meta">
          <span>Card ${Math.min(session.completedCount + 1, Math.max(session.initialTotal, session.completedCount + 1))} of ${session.initialTotal}</span>
          <span>${session.queue.length} remaining in round</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>

      <div class="flashcard-stage">
        <div class="flashcard ${session.flipped ? 'is-flipped' : ''}" role="button" tabindex="0" aria-label="Flashcard — click or press Space to flip" data-testid="flashcard">
          <div class="flashcard-face flashcard-face--front">
            <span class="card-direction-pill">${escapeHtml(dirLabel)}</span>
            <button type="button" class="btn-audio card-audio-corner" data-action="speak" aria-label="Read Latin aloud">🔊 Read Aloud</button>
            ${frontHtml}
          </div>
          <div class="flashcard-face flashcard-face--back">
            <span class="card-direction-pill">${escapeHtml(dirLabel)} · Answer</span>
            <button type="button" class="btn-audio card-audio-corner" data-action="speak" aria-label="Read Latin aloud">🔊 Read Aloud</button>
            ${backHtml}
          </div>
        </div>
      </div>

      <div class="flashcard-actions">
        ${
          !session.flipped
            ? `<button type="button" class="btn btn-primary" data-action="flip" style="min-width:220px;">${kbdHtml('Space')} Show Answer</button>`
            : `<div class="rating-bar" role="group" aria-label="Rate your recall">
                 <button type="button" class="rating-btn rating-btn--needs-work" data-rate="needs_work">
                   <span class="rating-btn-label">${kbdHtml('1')} Needs Work</span>
                   <small>${escapeHtml(intervals.needs_work)} · re-queue</small>
                 </button>
                 <button type="button" class="rating-btn rating-btn--got-it" data-rate="got_it">
                   <span class="rating-btn-label">${kbdHtml('2')} Got It</span>
                   <small>${escapeHtml(intervals.got_it)}</small>
                 </button>
               </div>`
        }
      </div>
    `;

    // Direction toggles
    container.querySelectorAll('[data-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.blur();
        const nextDir = btn.dataset.dir;
        if (nextDir === session.direction) return;
        session = createFlashcardsSession(lesson.entries, getProfile(), {
          direction: nextDir,
          deckFilter: session.deckFilter,
        });
        render();
      });
    });

    // Deck filter toggles
    container.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.blur();
        const nextFilter = btn.dataset.filter;
        session = createFlashcardsSession(lesson.entries, getProfile(), {
          direction: session.direction,
          deckFilter: nextFilter,
        });
        render();
      });
    });

    // Audio buttons (stop propagation so card doesn't flip)
    container.querySelectorAll('[data-action="speak"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.blur();
        speakLatin(speakPhrase);
      });
    });

    const cardEl = container.querySelector('[data-testid="flashcard"]');
    const flipCard = () => {
      session.flipped = !session.flipped;
      render();
    };
    cardEl?.addEventListener('click', flipCard);

    container.querySelector('[data-action="flip"]')?.addEventListener('click', flipCard);

    container.querySelectorAll('[data-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        rateCurrent(btn.dataset.rate);
      });
    });
  }

  function rateCurrent(rating) {
    if (!session.flipped || session.queue.length === 0) return;
    const current = session.queue.shift();
    const prev = getCardState(getProfile(), current.entry.id, current.dir);
    const next = scheduleCard(prev, rating);
    onRateCard(current.entry.id, current.dir, next, rating);
    ctx.onWordAttempt?.(current.entry.id, rating !== 'needs_work');

    session.ratings[rating] = (session.ratings[rating] || 0) + 1;
    if (rating === 'needs_work') {
      const insertAt = Math.min(3, session.queue.length);
      session.queue.splice(insertAt, 0, current);
    } else {
      session.completedCount += 1;
    }
    session.flipped = false;
    render();
  }

  function onKeyDown(e) {
    if (destroyed) return false;
    if (session.queue.length === 0) {
      if (isEnterKey(e)) {
        onSwitchMode('derivatives');
        return true;
      }
      return false;
    }
    if (isSpaceKey(e)) {
      session.flipped = !session.flipped;
      render();
      return true;
    }
    if (isEnterKey(e) && !session.flipped) {
      session.flipped = true;
      render();
      return true;
    }
    if (session.flipped) {
      const digit = getDigitIndex(e);
      if (digit === 0) {
        rateCurrent('needs_work');
        return true;
      }
      if (digit === 1) {
        rateCurrent('got_it');
        return true;
      }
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
   Mode 2: Form & Gender Builder (Tap-Only)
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
      // Skip consonant-only / cluster endings (like bare "s" or "tis") that attach awkwardly to arbitrary stems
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

  // For genitives of stem-changing nouns, offer up to 1 false-regular form built from nominative stem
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

  // Final safety pass with unshuffled fallback pool if collision filters left fewer than 3
  if (distractors.length < 3) {
    for (const ending of fallbackPool) {
      if (distractors.length >= 3) break;
      const builtWords = parts.map((p) => `${p.stem}${ending}`);
      tryAdd(builtWords.join(' '));
    }
  }

  return distractors.slice(0, 3);
}

function normalizeSpell(text) {
  return stripDiacritics(String(text ?? '').normalize('NFC'))
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function createBuilderSession(entries) {
  const ordered = shuffle(entries);
  const questions = ordered.map((entry) => {
    const nomDistractors = generateFormDistractors(entry, entries, 'nom');
    const genDistractors = generateFormDistractors(entry, entries, 'gen');

    return {
      entry,
      nomOptions: shuffle([entry.nom, ...nomDistractors]),
      genOptions: shuffle([entry.gen, ...genDistractors]),
      genderOptions: ['m', 'f', 'n'],
    };
  });

  return {
    questions,
    index: 0,
    correct: 0,
    step: 'nom', // 'nom' | 'gen' | 'gender' | 'spell' | 'done'
    stepWrongChoice: null,
    stepMistakes: false,
    spellInput: '',
    spellError: null,
  };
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

export function renderBuilderDrill(container, ctx) {
  const { lesson, onComplete, onSwitchMode, onBackToMap } = ctx;
  let session = createBuilderSession(lesson.entries);
  let destroyed = false;

  const STEP_LABELS = {
    nom: 'Nominative',
    gen: 'Genitive',
    gender: 'Gender',
  };

  function getStepMeta(entry) {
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

  function render() {
    if (destroyed) return;
    if (session.index >= session.questions.length) {
      const result = onComplete({
        mode: 'builder',
        correct: session.correct,
        total: session.questions.length,
      });
      const pct = Math.round((session.correct / session.questions.length) * 100);
      renderSummaryCard({
        container,
        title: 'Bene Factum! Form Builder Complete',
        scoreText: `${session.correct} / ${session.questions.length} clean builds (${pct}%)`,
        subtitle: 'You built each Latin form, stem, and gender step by step.',
        lessonSealedNow: result?.sealedNow,
        lessonAlreadySealed: result?.alreadySealed,
        unlockedLessons: result?.unlockedLessons,
        unlockedCities: result?.unlockedCities,
        cityName: lesson.city,
        primaryLabel: 'Practice Again',
        onPrimary: () => {
          session = createBuilderSession(lesson.entries);
          render();
        },
        nextModeLabel: 'Review Flashcards',
        onNextMode: () => onSwitchMode('flashcards'),
        onMap: onBackToMap,
      });
      return;
    }

    const q = session.questions[session.index];
    const { entry } = q;
    const stepMetaList = getStepMeta(entry);
    const activeKeys = stepMetaList.map((s) => s.key);
    const stepOrder = [...activeKeys, 'done'];
    const stepIdx = stepOrder.indexOf(session.step);
    const totalSteps = activeKeys.length;
    const progressPct = Math.round(((session.index + Math.min(stepIdx, totalSteps) / totalSteps) / session.questions.length) * 100);
    const currentMeta = stepMetaList.find((s) => s.key === session.step);
    const reviewingWrong = session.stepWrongChoice !== null;
    const hasGenStep = activeKeys.includes('gen');
    const hasGenderStep = activeKeys.includes('gender');

    const optionClass = (opt, target) => {
      if (!reviewingWrong) return '';
      if (opt === target) return 'is-correct';
      if (session.stepWrongChoice === opt) return 'is-wrong';
      return '';
    };

    const previewSlots = [];
    if (stepIdx === 0) {
      previewSlots.push(`<span class="preview-slot">${hasGenStep ? 'Nominative' : 'Latin Form'}</span>`);
    } else {
      previewSlots.push(`<span class="preview-slot is-solved latin-text">✓ ${escapeHtml(entry.nom)}</span>`);
    }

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
        ${stepMetaList.map((meta, i) => {
          const isDone = stepIdx > i || session.step === 'done';
          const isActive = session.step === meta.key;
          return `<span class="builder-step-pill ${isDone ? 'is-done' : isActive ? 'is-active' : ''}">${isDone ? '✓ ' : ''}${escapeHtml(meta.label)}</span>`;
        }).join('')}
      </div>
    `;

    const fullEntryText = [entry.nom, entry.gen, genderLabel(entry.gender)].filter(Boolean).join(', ');
    let bodyHtml = '';

    if (session.step === 'nom') {
      bodyHtml = `
        <div class="builder-section">
          <div class="builder-section-label">Step ${currentMeta.num} · Choose the ${hasGenStep ? 'Nominative Singular' : 'Latin Form'}</div>
          <div class="choice-grid">
            ${q.nomOptions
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
                   <input id="builder-reinforce-input"
                          class="spell-input latin-text"
                          data-testid="reinforce-input"
                          type="text"
                          value="${escapeHtml(session.spellInput)}"
                          placeholder="Type without accents..."
                          autocomplete="off"
                          autocorrect="off"
                          autocapitalize="none"
                          spellcheck="false">
                   ${session.spellError ? `<div class="spell-error" role="alert">${escapeHtml(session.spellError)}</div>` : ''}
                   <div class="spell-actions">
                     <button type="submit" class="btn btn-primary" data-action="check-reinforce" style="min-width:190px;">Confirm Spelling ${kbdHtml('Enter')}</button>
                     <button type="button" class="btn btn-ghost" data-action="skip-reinforce">Skip</button>
                   </div>
                 </form>
               </div>`
            : ''
        }
      `;
    } else if (session.step === 'gen') {
      bodyHtml = `
        <div class="builder-section">
          <div class="builder-section-label">Step ${currentMeta.num} · Choose the Genitive Singular</div>
          <div class="choice-grid">
            ${q.genOptions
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
                   <input id="builder-reinforce-input"
                          class="spell-input latin-text"
                          data-testid="reinforce-input"
                          type="text"
                          value="${escapeHtml(session.spellInput)}"
                          placeholder="Type without accents..."
                          autocomplete="off"
                          autocorrect="off"
                          autocapitalize="none"
                          spellcheck="false">
                   ${session.spellError ? `<div class="spell-error" role="alert">${escapeHtml(session.spellError)}</div>` : ''}
                   <div class="spell-actions">
                     <button type="submit" class="btn btn-primary" data-action="check-reinforce" style="min-width:190px;">Confirm Spelling ${kbdHtml('Enter')}</button>
                     <button type="button" class="btn btn-ghost" data-action="skip-reinforce">Skip</button>
                   </div>
                 </form>
               </div>`
            : ''
        }
      `;
    } else if (session.step === 'gender') {
      bodyHtml = `
        <div class="builder-section">
          <div class="builder-section-label">Step ${currentMeta.num} · Choose the Gender</div>
          <div class="choice-grid choice-grid--gender">
            ${q.genderOptions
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
      bodyHtml = `
        <div class="feedback-banner ${session.stepMistakes ? 'feedback-banner--review' : 'feedback-banner--correct'}" data-testid="builder-feedback">
          <div class="feedback-title">
            <span>${session.stepMistakes ? '✓ Word Completed — Review the Form' : '✓ Exact Form!'}</span>
            <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
          </div>
          <div class="feedback-body">
            <strong class="latin-text">${escapeHtml(fullEntryText)}</strong> — ${escapeHtml(entry.english)}
            ${entry.note ? `<br><span style="color:var(--ink-muted)">${escapeHtml(entry.note)}</span>` : ''}
            ${
              entry.derivatives?.length
                ? `<div class="derivatives-row" style="justify-content:flex-start;margin-top:8px;">${entry.derivatives
                    .map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`)
                    .join('')}</div>`
                : ''
            }
          </div>
        </div>
        <div class="drill-footer-actions">
          <button type="button" class="btn btn-primary" data-action="next" style="min-width:210px;">${session.index + 1 >= session.questions.length ? 'Finish Drill' : 'Next Word →'} ${kbdHtml('Enter')}</button>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="drill-progress-bar">
        <div class="drill-progress-meta">
          <span>Word ${session.index + 1} of ${session.questions.length}</span>
          <span>Clean builds: ${session.correct}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>

      <div class="marble-card marble-card--slate">
        ${stepsBarHtml}
        <div class="builder-prompt-card">
          <div class="builder-kicker">Build the Latin Dictionary Entry</div>
          <div class="builder-english">${escapeHtml(entry.english)}</div>
          <div class="builder-preview" aria-live="polite">
            ${previewSlots.join(', ')}
          </div>
        </div>

        ${bodyHtml}
      </div>
    `;

    // Wire choice buttons for current step
    container.querySelectorAll('[data-nom]').forEach((btn) => {
      btn.addEventListener('click', () => handleChoice('nom', btn.dataset.nom, entry.nom, currentMeta.next, entry));
    });
    container.querySelectorAll('[data-gen]').forEach((btn) => {
      btn.addEventListener('click', () => handleChoice('gen', btn.dataset.gen, entry.gen, currentMeta.next, entry));
    });
    container.querySelectorAll('[data-gender]').forEach((btn) => {
      btn.addEventListener('click', () => handleChoice('gender', btn.dataset.gender, entry.gender, currentMeta.next, entry));
    });

    container.querySelector('[data-action="continue-step"]')?.addEventListener('click', () => {
      if (!currentMeta) return;
      advanceToStep(currentMeta.next, entry);
    });

    const reinforceForm = container.querySelector('[data-testid="reinforce-form"]');
    const reinforceInput = container.querySelector('[data-testid="reinforce-input"]');
    if (reinforceInput) {
      reinforceInput.addEventListener('input', () => {
        session.spellInput = reinforceInput.value;
      });
      setTimeout(() => {
        if (destroyed || !reinforceInput.isConnected) return;
        reinforceInput.focus();
        const len = reinforceInput.value.length;
        try {
          reinforceInput.setSelectionRange(len, len);
        } catch {
          // Ignore selection errors on unsupported input states
        }
      }, 0);
    }

    reinforceForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!currentMeta) return;
      const expected = session.step === 'gen' ? entry.gen : entry.nom;
      const value = reinforceInput ? reinforceInput.value : session.spellInput;
      session.spellInput = value;
      if (normalizeSpell(value) === normalizeSpell(expected)) {
        advanceToStep(currentMeta.next, entry);
      } else {
        session.spellError = `Not quite — type "${stripDiacritics(expected)}" (no accents needed).`;
        render();
      }
    });

    container.querySelector('[data-action="skip-reinforce"]')?.addEventListener('click', () => {
      if (!currentMeta) return;
      advanceToStep(currentMeta.next, entry);
    });

    container.querySelector('[data-action="next"]')?.addEventListener('click', nextWord);
    container.querySelector('[data-action="speak"]')?.addEventListener('click', (e) => {
      e.currentTarget.blur();
      speakLatin(entry.gen && entry.gen !== 'indecl.' ? `${entry.nom}, ${entry.gen}` : entry.nom);
    });
  }

  function advanceToStep(nextStep, entry) {
    session.step = nextStep;
    session.stepWrongChoice = null;
    session.spellInput = '';
    session.spellError = null;
    if (nextStep === 'done') {
      if (!session.stepMistakes) session.correct += 1;
      ctx.onWordAttempt?.(entry.id, !session.stepMistakes);
    }
    render();
  }

  function handleChoice(stepKey, chosen, target, nextStep, entry) {
    if (session.step !== stepKey || session.stepWrongChoice !== null) return;
    if (chosen === target) {
      advanceToStep(nextStep, entry);
    } else {
      session.stepWrongChoice = chosen;
      session.stepMistakes = true;
      session.spellInput = '';
      session.spellError = null;
      render();
    }
  }

  function nextWord() {
    session.index += 1;
    session.step = 'nom';
    session.stepWrongChoice = null;
    session.stepMistakes = false;
    session.spellInput = '';
    session.spellError = null;
    render();
  }

  function onKeyDown(e) {
    if (destroyed) return false;
    if (session.index >= session.questions.length) {
      if (isEnterKey(e)) {
        onSwitchMode('flashcards');
        return true;
      }
      return false;
    }
    const q = session.questions[session.index];
    const { entry } = q;
    const meta = getStepMeta(entry).find((s) => s.key === session.step);

    if (session.step === 'done' && (isEnterKey(e) || isSpaceKey(e))) {
      nextWord();
      return true;
    }

    if (session.stepWrongChoice !== null) {
      if (session.step === 'gender' && meta && (isEnterKey(e) || isSpaceKey(e))) {
        advanceToStep(meta.next, entry);
        return true;
      }
      if ((session.step === 'nom' || session.step === 'gen') && isEnterKey(e)) {
        const reinforceInput = container.querySelector('[data-testid="reinforce-input"]');
        const reinforceForm = container.querySelector('[data-testid="reinforce-form"]');
        if (reinforceInput && reinforceInput.value.trim().length > 0 && reinforceForm) {
          if (typeof reinforceForm.requestSubmit === 'function') {
            reinforceForm.requestSubmit();
          } else {
            reinforceForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          }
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
    if (session.step === 'nom' && digit >= 0 && digit < q.nomOptions.length) {
      handleChoice('nom', q.nomOptions[digit], entry.nom, meta.next, entry);
      return true;
    }
    if (session.step === 'gen' && digit >= 0 && digit < q.genOptions.length) {
      handleChoice('gen', q.genOptions[digit], entry.gen, meta.next, entry);
      return true;
    }
    if (session.step === 'gender') {
      const genderKey = getGenderKey(e);
      if (digit >= 0 && digit < q.genderOptions.length) {
        handleChoice('gender', q.genderOptions[digit], entry.gender, meta.next, entry);
        return true;
      }
      if (genderKey) {
        handleChoice('gender', genderKey, entry.gender, meta.next, entry);
        return true;
      }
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
   Mode 3: Derivative Bridge
   ========================================================================== */

export function createDerivativeSession(entries) {
  const eligible = entries.filter((e) => Array.isArray(e.derivatives) && e.derivatives.length > 0);
  const questions = shuffle(eligible).map((entry) => {
    const chosen = entry.derivatives[Math.floor(Math.random() * entry.derivatives.length)];
    const chosenLower = chosen.toLowerCase();

    // Ensure distractors do not share the chosen derivative
    const distractorPool = shuffle(
      entries.filter(
        (other) =>
          other.id !== entry.id &&
          !(other.derivatives || []).some((d) => d.toLowerCase() === chosenLower)
      )
    );
    const distractors = distractorPool.slice(0, 3);

    return {
      entry,
      derivative: chosen,
      options: shuffle([entry, ...distractors]),
    };
  });

  return {
    questions,
    index: 0,
    correct: 0,
    selectedId: null,
    checked: false,
    lastWasCorrect: false,
  };
}

export function renderDerivativeDrill(container, ctx) {
  const { lesson, onComplete, onSwitchMode, onBackToMap } = ctx;
  let session = createDerivativeSession(lesson.entries);
  let destroyed = false;

  function render() {
    if (destroyed) return;
    if (session.questions.length === 0) {
      const result = onComplete({
        mode: 'derivatives',
        correct: 0,
        total: 0,
      });
      renderSummaryCard({
        container,
        title: 'No Derivatives Listed for This Lesson',
        scoreText: 'Derivative Bridge marked complete',
        subtitle: 'Continue straight to the Form & Gender Builder to practice spellings and endings.',
        lessonSealedNow: result?.sealedNow,
        lessonAlreadySealed: result?.alreadySealed,
        cityName: lesson.city,
        primaryLabel: 'Check Again',
        onPrimary: () => {
          session = createDerivativeSession(lesson.entries);
          render();
        },
        nextModeLabel: 'Next: Form & Gender Builder →',
        onNextMode: () => onSwitchMode('builder'),
        onMap: onBackToMap,
      });
      return;
    }

    if (session.index >= session.questions.length) {
      const result = onComplete({
        mode: 'derivatives',
        correct: session.correct,
        total: session.questions.length,
      });
      const pct = session.questions.length
        ? Math.round((session.correct / session.questions.length) * 100)
        : 100;
      renderSummaryCard({
        container,
        title: 'Eximie! Derivative Bridge Complete',
        scoreText: `${session.correct} / ${session.questions.length} roots matched (${pct}%)`,
        subtitle: 'You bridged English vocabulary directly back to its classical Latin stems.',
        lessonSealedNow: result?.sealedNow,
        lessonAlreadySealed: result?.alreadySealed,
        unlockedLessons: result?.unlockedLessons,
        unlockedCities: result?.unlockedCities,
        cityName: lesson.city,
        primaryLabel: 'Run Bridge Again',
        onPrimary: () => {
          session = createDerivativeSession(lesson.entries);
          render();
        },
        nextModeLabel: 'Next: Form & Gender Builder →',
        onNextMode: () => onSwitchMode('builder'),
        onMap: onBackToMap,
      });
      return;
    }

    const q = session.questions[session.index];
    const { entry } = q;
    const progressPct = Math.round((session.index / session.questions.length) * 100);

    const optClass = (opt) => {
      if (!session.checked) return '';
      if (opt.id === entry.id) return 'is-correct';
      if (session.selectedId === opt.id) return 'is-wrong';
      return '';
    };

    container.innerHTML = `
      <div class="drill-progress-bar">
        <div class="drill-progress-meta">
          <span>Bridge ${session.index + 1} of ${session.questions.length}</span>
          <span>Correct: ${session.correct}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>

      <div class="marble-card">
        <div class="derivative-keystone">
          <div class="builder-kicker">Which Latin Root Yields This English Word?</div>
          <div class="derivative-word">${escapeHtml(q.derivative)}</div>
        </div>

        <div class="derivative-options">
          ${q.options
            .map(
              (opt, i) => `
                <button type="button" class="root-card ${optClass(opt)}" data-root-id="${escapeHtml(opt.id)}" ${session.checked ? 'disabled' : ''}>
                  ${kbdHtml(String(i + 1), 'kbd-badge--corner')}
                  <span class="root-card-nom latin-text">${escapeHtml(opt.nom)}</span>
                  <span class="root-card-gen latin-text">${escapeHtml(opt.gen || '')}${opt.gen && genderBadgeHtml(opt.gender) ? ' ' : ''}${genderBadgeHtml(opt.gender)}</span>
                </button>
              `
            )
            .join('')}
        </div>

        ${
          session.checked
            ? `<div class="feedback-banner ${session.lastWasCorrect ? 'feedback-banner--correct' : 'feedback-banner--wrong'}" data-testid="derivative-feedback">
                 <div class="feedback-title">
                   <span>${session.lastWasCorrect ? '✓ Bridge Connected!' : '✕ Not Quite — See the Root'}</span>
                   <button type="button" class="btn-audio" data-action="speak">🔊 Read Aloud</button>
                 </div>
                 <div class="feedback-body">
                   <strong>${escapeHtml(q.derivative)}</strong> comes from
                   <strong class="latin-text">${escapeHtml(entry.nom)}, ${escapeHtml(entry.gen)}</strong>
                   ${genderBadgeHtml(entry.gender)} (<em>${escapeHtml(entry.english)}</em>).
                   ${entry.note ? `<br><span style="color:var(--ink-muted)">${escapeHtml(entry.note)}</span>` : ''}
                   <div class="derivatives-row" style="justify-content:flex-start;margin-top:8px;">
                     ${entry.derivatives
                       .map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`)
                       .join('')}
                   </div>
                 </div>
               </div>
               <div class="drill-footer-actions">
                 <button type="button" class="btn btn-primary" data-action="next" style="min-width:200px;">${session.index + 1 >= session.questions.length ? 'Finish Bridge' : 'Next Bridge →'} ${kbdHtml('Enter')}</button>
               </div>`
            : ''
        }
      </div>
    `;

    container.querySelectorAll('[data-root-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectOption(btn.dataset.rootId));
    });

    container.querySelector('[data-action="speak"]')?.addEventListener('click', (e) => {
      e.currentTarget.blur();
      speakLatin(`${entry.nom}, ${entry.gen}`);
    });

    container.querySelector('[data-action="next"]')?.addEventListener('click', nextBridge);
  }

  function selectOption(id) {
    if (session.checked) return;
    const { entry } = session.questions[session.index];
    session.selectedId = id;
    session.checked = true;
    session.lastWasCorrect = id === entry.id;
    if (session.lastWasCorrect) session.correct += 1;
    ctx.onWordAttempt?.(entry.id, session.lastWasCorrect);
    render();
  }

  function nextBridge() {
    session.index += 1;
    session.selectedId = null;
    session.checked = false;
    session.lastWasCorrect = false;
    render();
  }

  function onKeyDown(e) {
    if (destroyed) return false;
    if (session.questions.length === 0 || session.index >= session.questions.length) {
      if (isEnterKey(e)) {
        onSwitchMode('builder');
        return true;
      }
      return false;
    }
    const q = session.questions[session.index];
    if (!session.checked) {
      const digit = getDigitIndex(e);
      if (digit >= 0 && digit < q.options.length) {
        selectOption(q.options[digit].id);
        return true;
      }
    } else if (isEnterKey(e) || isSpaceKey(e)) {
      nextBridge();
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
