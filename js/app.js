/* ==========================================================================
   Via Romana — Application State, Empire Map Dashboard, Daily Drills & Profiles
   Persistence Key: localStorage["via_romana_progress_v1"] (Schema v2)
   ========================================================================== */

import {
  BATCH_SIZE,
  DAILY_DRILL_SIZE,
  GENDER_TARGET,
  MASTERY_THRESHOLD,
  MAX_NEW_PER_DAILY,
  clearRemediationFlag,
  escapeHtml,
  genderBadgeHtml,
  getWordAccuracy,
  getWordProgressSteps,
  getWordRecord,
  isWordDue,
  isWordMastered,
  isWordProblem,
  markWordIntroduced,
  recordSkillResult,
  renderPracticeDrill,
  renderWordLesson,
  speakLatin,
  splitLessonIntoBatches,
  waxSealSvg,
} from './engine.js?v=7';

const STORAGE_KEY = 'via_romana_progress_v1';
const SCHEMA_VERSION = 3;

const state = {
  registry: null,
  lessonCache: new Map(),
  store: null,
  view: 'dashboard', // 'dashboard' | 'drill'
  selectedCityId: 'roma',
  activeLessonId: null,
  activeBatchIndex: null,
  activeMode: 'practice', // 'learn' | 'practice' | 'daily' | 'problems'
  vocabExpandedIds: new Set(),
  activeDrillCleanup: null,
  drillLaunchSeq: 0,
};

/* ==========================================================================
   Persistence, Clean v2 Migration & Profile Management
   ========================================================================== */

function createProfile(name) {
  const cleanName = String(name || 'Discipulus').trim().slice(0, 24) || 'Discipulus';
  const id = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: cleanName,
    createdAt: Date.now(),
    autoAudio: true,
    words: {},
    unlockedThroughLesson: 1,
    unlockAll: false,
    lessons: {},
    stats: {
      totalReviews: 0,
      streakDays: 0,
      lastStudyDate: null,
    },
  };
}

function defaultStore() {
  const first = createProfile('Discipulus');
  first.id = 'default';
  return {
    version: SCHEMA_VERSION,
    activeProfileId: first.id,
    profiles: {
      [first.id]: first,
    },
  };
}

function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object' || !raw.profiles || typeof raw.profiles !== 'object') {
    return defaultStore();
  }
  const ids = Object.keys(raw.profiles);
  if (ids.length === 0) return defaultStore();

  const fromLegacyV1 = Number(raw.version) < 2;
  const fromV2 = Number(raw.version) === 2;

  for (const id of ids) {
    const p = raw.profiles[id];
    if (!p || typeof p !== 'object') {
      delete raw.profiles[id];
      continue;
    }
    p.id = p.id || id;
    p.name = String(p.name || 'Discipulus').slice(0, 24);
    p.createdAt = Number(p.createdAt) || Date.now();
    p.unlockAll = Boolean(p.unlockAll);
    p.autoAudio = p.autoAudio === undefined ? true : Boolean(p.autoAudio);

    if (fromLegacyV1) {
      p.words = {};
      p.lessons = {};
      p.unlockedThroughLesson = 1;
      p.stats = { totalReviews: 0, streakDays: 0, lastStudyDate: null };
      delete p.cards;
      delete p.mastery;
    } else {
      p.words = p.words && typeof p.words === 'object' ? p.words : {};
      if (fromV2) {
        // Carry forward v2 objective records into the v3 atomic form fields
        for (const w of Object.values(p.words)) {
          if (!w || typeof w !== 'object') continue;
          const legacyForm = Number(w.formStreak) || 0;
          if (w.nomStreak === undefined) w.nomStreak = legacyForm;
          if (w.genStreak === undefined) w.genStreak = legacyForm;
          if (w.genderStreak === undefined) w.genderStreak = 0;
        }
      }
      p.lessons = p.lessons && typeof p.lessons === 'object' ? p.lessons : {};
      p.unlockedThroughLesson = Math.max(1, Number(p.unlockedThroughLesson) || 1);
      p.stats =
        p.stats && typeof p.stats === 'object'
          ? {
              totalReviews: Number(p.stats.totalReviews) || 0,
              streakDays: Number(p.stats.streakDays) || 0,
              lastStudyDate: p.stats.lastStudyDate || null,
            }
          : { totalReviews: 0, streakDays: 0, lastStudyDate: null };
    }
  }

  const remaining = Object.keys(raw.profiles);
  if (remaining.length === 0) return defaultStore();
  if (!raw.activeProfileId || !raw.profiles[raw.activeProfileId]) {
    raw.activeProfileId = remaining[0];
  }
  raw.version = SCHEMA_VERSION;
  return raw;
}

function loadStore() {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return defaultStore();
    return normalizeStore(JSON.parse(text));
  } catch {
    return defaultStore();
  }
}

function saveStore() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.store));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

function getActiveProfile() {
  return state.store.profiles[state.store.activeProfileId] || Object.values(state.store.profiles)[0];
}

function getLessonProgress(profile, lessonId) {
  if (!profile.lessons[lessonId]) {
    profile.lessons[lessonId] = {
      sealedAt: null,
      lastStudiedAt: null,
    };
  }
  return profile.lessons[lessonId];
}

function todayKey(now = Date.now()) {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function touchStreak(profile, now = Date.now()) {
  const today = todayKey(now);
  const prev = profile.stats.lastStudyDate;
  if (prev === today) return;
  const yesterday = todayKey(now - 24 * 60 * 60 * 1000);
  if (prev === yesterday) {
    profile.stats.streakDays = (profile.stats.streakDays || 0) + 1;
  } else {
    profile.stats.streakDays = 1;
  }
  profile.stats.lastStudyDate = today;
}

function lessonIdFromEntryId(entryId) {
  const m = String(entryId || '').match(/^l(\d+)_/);
  if (!m) return null;
  return `lesson_${String(Number(m[1])).padStart(3, '0')}`;
}

function isLessonSealed(profile, lessonId) {
  return Boolean(profile.lessons[lessonId]?.sealedAt);
}

function getCityLessons(city) {
  if (!state.registry?.lessons) return [];
  const [start, end] = city.lessonRange;
  return state.registry.lessons.filter(
    (meta) =>
      meta.city.toLowerCase() === city.name.toLowerCase() ||
      (meta.lessonNumber >= start && meta.lessonNumber <= end)
  );
}

function computeUnlockState(profile, registry) {
  const lessons = registry?.lessons || [];
  const totalLessons = lessons.length;
  const perLessonMastered = new Map();

  for (const [entryId, rec] of Object.entries(profile.words || {})) {
    if (!isWordMastered(rec)) continue;
    const lessonId = lessonIdFromEntryId(entryId);
    if (!lessonId) continue;
    perLessonMastered.set(lessonId, (perLessonMastered.get(lessonId) || 0) + 1);
  }

  let highWater = Math.max(1, Number(profile.unlockedThroughLesson) || 1);
  if (totalLessons > 0) highWater = Math.min(highWater, totalLessons);

  while (highWater < totalLessons) {
    const frontier = lessons.find((l) => l.lessonNumber === highWater);
    if (!frontier) break;
    const frontierMastered = perLessonMastered.get(frontier.id) || 0;
    const frontierPct = frontier.entryCount > 0 ? frontierMastered / frontier.entryCount : 1;

    let cumMastered = 0;
    let cumTotal = 0;
    for (const l of lessons) {
      if (l.lessonNumber <= highWater) {
        cumMastered += perLessonMastered.get(l.id) || 0;
        cumTotal += l.entryCount || 0;
      }
    }
    const cumPct = cumTotal > 0 ? cumMastered / cumTotal : 1;

    if (frontierPct >= MASTERY_THRESHOLD && cumPct >= MASTERY_THRESHOLD) {
      highWater += 1;
    } else {
      break;
    }
  }

  profile.unlockedThroughLesson = highWater;
  const effectiveUnlocked = profile.unlockAll ? totalLessons : highWater;

  let bankMastered = 0;
  let bankTotal = 0;
  for (const l of lessons) {
    if (l.lessonNumber <= effectiveUnlocked) {
      bankMastered += perLessonMastered.get(l.id) || 0;
      bankTotal += l.entryCount || 0;
    }
  }

  const frontierLesson = lessons.find((l) => l.lessonNumber === highWater) || null;
  const frontierMastered = frontierLesson ? perLessonMastered.get(frontierLesson.id) || 0 : 0;
  const frontierTotal = frontierLesson?.entryCount || 0;
  const frontierNeeded = Math.ceil(MASTERY_THRESHOLD * frontierTotal);
  const frontierPct = frontierTotal > 0 ? frontierMastered / frontierTotal : 0;
  const nextLesson = lessons.find((l) => l.lessonNumber === highWater + 1) || null;

  const isLessonUnlocked = (lessonNumber) => Boolean(profile.unlockAll) || lessonNumber <= highWater;
  const isCityUnlocked = (city) => {
    const cityLessons = getCityLessons(city);
    if (cityLessons.length === 0) return false;
    return cityLessons.some((l) => isLessonUnlocked(l.lessonNumber));
  };

  return {
    highWater,
    unlockedThroughLesson: effectiveUnlocked,
    perLessonMastered,
    bankMastered,
    bankTotal,
    bankPct: bankTotal > 0 ? bankMastered / bankTotal : 0,
    frontierLesson,
    frontierMastered,
    frontierTotal,
    frontierNeeded,
    frontierPct,
    nextLesson,
    isLessonUnlocked,
    isCityUnlocked,
  };
}

function getCityStatus(profile, city, unlockState) {
  const lessons = getCityLessons(city);
  if (lessons.length === 0) return 'upcoming';
  if (unlockState && !unlockState.isCityUnlocked(city)) return 'locked';
  const allSealed = lessons.every((l) => isLessonSealed(profile, l.id));
  if (allSealed) return 'sealed';
  return 'available';
}

function summarizeProfileWords(profile, unlockState, now = Date.now()) {
  const perLesson = new Map();
  const problemIds = [];
  const dueIds = [];
  const learningIds = [];
  let totalMastered = 0;

  for (const [entryId, rec] of Object.entries(profile.words || {})) {
    const lessonId = lessonIdFromEntryId(entryId);
    const meta = lessonId ? state.registry.lessons.find((l) => l.id === lessonId) : null;
    if (meta && !unlockState.isLessonUnlocked(meta.lessonNumber)) continue;

    if (lessonId) {
      let lr = perLesson.get(lessonId);
      if (!lr) {
        lr = { mastered: 0, learning: 0, problems: 0, due: 0 };
        perLesson.set(lessonId, lr);
      }
      if (isWordMastered(rec)) {
        lr.mastered += 1;
        totalMastered += 1;
      } else if (rec.state === 'learning') {
        lr.learning += 1;
        learningIds.push(entryId);
      }
      if (isWordProblem(rec)) {
        lr.problems += 1;
        problemIds.push(entryId);
      }
      if (isWordDue(rec, now)) {
        lr.due += 1;
        dueIds.push(entryId);
      }
    }
  }

  // Sort problem IDs worst-first
  problemIds.sort((a, b) => {
    const ra = getWordRecord(profile, a);
    const rb = getWordRecord(profile, b);
    if (rb.consecutiveMisses !== ra.consecutiveMisses) return rb.consecutiveMisses - ra.consecutiveMisses;
    if (rb.missCount !== ra.missCount) return rb.missCount - ra.missCount;
    return getWordAccuracy(ra) - getWordAccuracy(rb);
  });

  // Sort due IDs oldest-due first
  dueIds.sort((a, b) => {
    const ra = getWordRecord(profile, a);
    const rb = getWordRecord(profile, b);
    return (Number(ra.dueAt) || 0) - (Number(rb.dueAt) || 0);
  });

  const frontier = unlockState.frontierLesson;
  const frontierRec = frontier ? perLesson.get(frontier.id) || { mastered: 0, learning: 0 } : null;
  const frontierNewCount = frontier
    ? Math.max(0, frontier.entryCount - frontierRec.mastered - frontierRec.learning)
    : 0;

  return {
    totalMastered,
    totalProblemWords: problemIds.length,
    totalDue: dueIds.length,
    problemIds,
    dueIds,
    learningIds,
    frontierNewCount,
    perLesson,
  };
}

/* ==========================================================================
   Lesson Data Loader
   ========================================================================== */

async function loadRegistry() {
  const res = await fetch('data/lessons/index.json');
  if (!res.ok) throw new Error(`Failed to load lesson index (${res.status})`);
  return res.json();
}

async function loadLesson(lessonId) {
  if (state.lessonCache.has(lessonId)) return state.lessonCache.get(lessonId);
  const meta = state.registry.lessons.find((l) => l.id === lessonId);
  if (!meta) throw new Error(`Lesson ${lessonId} not found in registry`);
  const res = await fetch(meta.file);
  if (!res.ok) throw new Error(`Failed to load ${meta.file} (${res.status})`);
  const data = await res.json();
  // Stamp lessonId onto entries for same-lesson distractor weighting
  if (Array.isArray(data.entries)) {
    for (const e of data.entries) {
      if (!e.lessonId) e.lessonId = data.id;
    }
  }
  state.lessonCache.set(lessonId, data);
  return data;
}

/* ==========================================================================
   Profile UI
   ========================================================================== */

function renderAutoAudioButton() {
  const btn = document.getElementById('auto-audio-btn');
  const icon = document.getElementById('auto-audio-icon');
  if (!btn || !icon) return;
  const on = Boolean(getActiveProfile().autoAudio);
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('is-muted', !on);
  icon.textContent = on ? '🔊' : '🔇';
}

function renderProfileHeader() {
  const profile = getActiveProfile();
  renderAutoAudioButton();
  const avatar = document.getElementById('profile-avatar');
  const label = document.getElementById('profile-name-label');
  const list = document.getElementById('profile-list');
  if (avatar) avatar.textContent = (profile.name[0] || 'D').toUpperCase();
  if (label) label.textContent = profile.name;
  const unlockToggle = document.getElementById('profile-unlock-all-toggle');
  if (unlockToggle) unlockToggle.checked = Boolean(profile.unlockAll);

  if (!list) return;
  const profiles = Object.values(state.store.profiles);
  list.innerHTML = profiles
    .map(
      (p) => `
      <div class="profile-item">
        <button type="button" class="profile-select-btn ${p.id === profile.id ? 'is-active' : ''}" data-switch-profile="${escapeHtml(p.id)}">
          <span>${escapeHtml(p.name)}</span>
          ${p.id === profile.id ? '<span class="profile-active-tag">Active</span>' : ''}
        </button>
        ${
          profiles.length > 1
            ? `<button type="button" class="profile-delete-btn" data-delete-profile="${escapeHtml(p.id)}" aria-label="Remove profile ${escapeHtml(p.name)}" title="Remove profile">×</button>`
            : ''
        }
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-switch-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.store.activeProfileId = btn.dataset.switchProfile;
      saveStore();
      toggleProfileMenu(false);
      renderProfileHeader();
      renderCurrentView();
    });
  });

  list.querySelectorAll('[data-delete-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.deleteProfile;
      const keys = Object.keys(state.store.profiles);
      if (keys.length <= 1) return;
      delete state.store.profiles[targetId];
      if (state.store.activeProfileId === targetId) {
        state.store.activeProfileId = Object.keys(state.store.profiles)[0];
      }
      saveStore();
      renderProfileHeader();
      renderCurrentView();
    });
  });
}

function toggleProfileMenu(force) {
  const menu = document.getElementById('profile-menu');
  const btn = document.getElementById('profile-toggle-btn');
  if (!menu || !btn) return;
  const show = typeof force === 'boolean' ? force : menu.hidden;
  menu.hidden = !show;
  btn.setAttribute('aria-expanded', String(show));
  if (show) {
    renderProfileHeader();
  } else {
    const control = document.getElementById('profile-control');
    const active = document.activeElement;
    if (control && active instanceof HTMLElement && control.contains(active)) {
      active.blur();
    }
  }
}

function wireHeaderControls() {
  document.getElementById('brand-home-btn')?.addEventListener('click', () => {
    navigateToDashboard();
  });

  document.getElementById('auto-audio-btn')?.addEventListener('click', (e) => {
    e.currentTarget.blur();
    const profile = getActiveProfile();
    profile.autoAudio = !profile.autoAudio;
    saveStore();
    renderAutoAudioButton();
  });

  document.getElementById('profile-toggle-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleProfileMenu();
  });

  document.getElementById('profile-close-btn')?.addEventListener('click', () => {
    toggleProfileMenu(false);
  });

  document.getElementById('profile-create-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('profile-new-name');
    const name = input?.value.trim();
    if (!name) return;
    const p = createProfile(name);
    state.store.profiles[p.id] = p;
    state.store.activeProfileId = p.id;
    saveStore();
    input.value = '';
    toggleProfileMenu(false);
    renderProfileHeader();
    renderCurrentView();
  });

  document.getElementById('profile-reset-btn')?.addEventListener('click', () => {
    const profile = getActiveProfile();
    profile.words = {};
    profile.unlockedThroughLesson = 1;
    profile.unlockAll = false;
    profile.lessons = {};
    profile.stats = { totalReviews: 0, streakDays: 0, lastStudyDate: null };
    saveStore();
    toggleProfileMenu(false);
    renderProfileHeader();
    renderCurrentView();
  });

  document.getElementById('profile-unlock-all-toggle')?.addEventListener('change', (e) => {
    const profile = getActiveProfile();
    profile.unlockAll = Boolean(e.target.checked);
    saveStore();
    renderCurrentView();
  });

  document.addEventListener('click', (e) => {
    const control = document.getElementById('profile-control');
    const menu = document.getElementById('profile-menu');
    if (menu && !menu.hidden && control && !control.contains(e.target)) {
      toggleProfileMenu(false);
    }
  });
}

/* ==========================================================================
   Inline SVG Empire Map
   ========================================================================== */

function buildEmpireMapSvg(profile, unlockState) {
  const cities = state.registry.cities;
  const cityById = Object.fromEntries(cities.map((c) => [c.id, c]));

  const roadPairs = [
    ['roma', 'ostia'],
    ['roma', 'capua'],
    ['capua', 'pompeii'],
    ['pompeii', 'carthago'],
    ['carthago', 'alexandria'],
    ['alexandria', 'athenae'],
    ['athenae', 'capua'],
    ['roma', 'massilia'],
    ['massilia', 'londinium'],
  ];

  const roadsSvg = roadPairs
    .map(([aId, bId]) => {
      const a = cityById[aId];
      const b = cityById[bId];
      if (!a || !b) return '';
      const mx = Math.round((a.x + b.x) / 2);
      const my = Math.round((a.y + b.y) / 2 + (aId === 'carthago' && bId === 'alexandria' ? -18 : aId === 'athenae' && bId === 'capua' ? -22 : -8));
      const completed =
        getCityStatus(profile, a, unlockState) === 'sealed' &&
        getCityStatus(profile, b, unlockState) === 'sealed';
      const stroke = completed ? '#8C2323' : '#9B8969';
      const dash = completed ? 'none' : '5 5';
      return `<path d="M${a.x} ${a.y} Q${mx} ${my} ${b.x} ${b.y}" fill="none" stroke="${stroke}" stroke-width="${completed ? '3' : '2'}" stroke-dasharray="${dash}" stroke-linecap="round" opacity="0.78"/>`;
    })
    .join('');

  const labelOffsets = {
    roma: { dx: 18, dy: -16, anchor: 'start' },
    ostia: { dx: -16, dy: 4, anchor: 'end' },
    capua: { dx: 18, dy: -8, anchor: 'start' },
    pompeii: { dx: 18, dy: 14, anchor: 'start' },
    carthago: { dx: -16, dy: 16, anchor: 'end' },
    alexandria: { dx: -16, dy: -16, anchor: 'end' },
    athenae: { dx: 16, dy: -6, anchor: 'start' },
    massilia: { dx: -14, dy: -14, anchor: 'end' },
    londinium: { dx: 16, dy: 4, anchor: 'start' },
  };

  const cityNodesSvg = cities
    .map((city) => {
      const status = getCityStatus(profile, city, unlockState);
      const isSelected = state.selectedCityId === city.id;
      const off = labelOffsets[city.id] || { dx: 14, dy: 4, anchor: 'start' };
      const labelW = Math.max(58, city.name.length * 8 + 16);
      const rectX = off.anchor === 'end' ? off.dx - labelW : off.dx;
      const textX = rectX + labelW / 2;

      const markerSvg =
        status === 'sealed'
          ? `
            <g class="map-wax-seal">
              <circle cx="0" cy="0" r="13" fill="#8C2323" stroke="#C59B27" stroke-width="2"/>
              <circle cx="0" cy="0" r="9.5" fill="none" stroke="#F7EED3" stroke-width="0.9" opacity="0.7"/>
              <text x="0" y="4" text-anchor="middle" font-family="Georgia, serif" font-size="9.5" font-weight="700" fill="#FFFDF8">VR</text>
            </g>`
          : status === 'available'
            ? `
              <circle cx="0" cy="0" r="10.5" fill="#FFFDF8" stroke="#8C2323" stroke-width="2.5"/>
              <circle cx="0" cy="0" r="4.5" fill="#C59B27"/>`
            : `
              <circle cx="0" cy="0" r="9.5" fill="#EAE2D1" stroke="#8A7D6F" stroke-width="1.8"/>
              <rect x="-3.6" y="-0.6" width="7.2" height="5.2" rx="1" fill="#8A7D6F"/>
              <path d="M-2.2 -0.6 V-2.2 A2.2 2.2 0 0 1 2.2 -2.2 V-0.6" fill="none" stroke="#8A7D6F" stroke-width="1.4"/>`;

      return `
        <g class="map-city-node ${isSelected ? 'is-selected' : ''} ${status === 'sealed' ? 'is-sealed' : status === 'locked' ? 'is-locked' : ''}"
           transform="translate(${city.x}, ${city.y})"
           role="button"
           tabindex="0"
           aria-label="${escapeHtml(city.name)}, ${escapeHtml(city.province)} (${status})"
           data-city-id="${escapeHtml(city.id)}">
          <circle class="city-ring" cx="0" cy="0" r="18"/>
          <g class="map-city-marker">${markerSvg}</g>
          <rect class="map-city-label-bg" x="${rectX}" y="${off.dy - 12}" width="${labelW}" height="19" rx="5"/>
          <text class="map-city-label" x="${textX}" y="${off.dy + 1.5}" text-anchor="middle">${escapeHtml(city.name)}</text>
        </g>`;
    })
    .join('');

  return `
    <svg class="empire-map-svg" viewBox="0 0 880 480" role="img" aria-label="Interactive Map of the Roman Empire">
      <defs>
        <linearGradient id="seaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#D2E0EB"/>
          <stop offset="50%" stop-color="#DCE6EE"/>
          <stop offset="100%" stop-color="#C8D7E4"/>
        </linearGradient>
        <linearGradient id="landGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#F6F0E1"/>
          <stop offset="100%" stop-color="#EAE0C8"/>
        </linearGradient>
      </defs>

      <rect width="880" height="480" fill="url(#seaGrad)"/>

      <g stroke="#2C4A63" stroke-opacity="0.11" stroke-width="1">
        <line x1="0" y1="120" x2="880" y2="120"/>
        <line x1="0" y1="240" x2="880" y2="240"/>
        <line x1="0" y1="360" x2="880" y2="360"/>
        <line x1="176" y1="0" x2="176" y2="480"/>
        <line x1="352" y1="0" x2="352" y2="480"/>
        <line x1="528" y1="0" x2="528" y2="480"/>
        <line x1="704" y1="0" x2="704" y2="480"/>
      </g>

      <g fill="url(#landGrad)" stroke="#9B8969" stroke-width="1.6" stroke-linejoin="round">
        <path d="M185 32 L226 18 L254 46 L262 84 L245 108 L206 114 L182 94 L196 64 Z"/>
        <path d="M142 54 L168 48 L174 86 L150 96 L136 78 Z"/>
        <path d="M72 286 L112 228 L172 194 L208 156 L224 126 L282 118 L342 106 L418 118 L484 114 L548 136 L608 158 L674 176 L760 198 L850 184 L880 188 L880 288 L818 292 L768 274 L732 252 L690 250 L668 278 L664 316 L644 338 L616 320 L598 282 L568 242 L536 226 L498 214 L468 228 L496 266 L528 302 L552 332 L534 344 L506 324 L478 292 L442 262 L408 224 L366 206 L332 214 L298 222 L272 248 L244 274 L216 312 L176 328 L128 320 L86 308 Z"/>
        <path d="M474 344 L518 338 L508 362 L478 358 Z"/>
        <path d="M382 284 L402 282 L404 324 L382 326 Z"/>
        <path d="M386 248 L402 246 L404 272 L386 274 Z"/>
        <path d="M642 366 L706 364 L708 378 L644 380 Z"/>
        <path d="M88 480 L94 386 L154 366 L224 374 L298 378 L368 372 L426 376 L458 408 L516 426 L588 422 L658 416 L732 414 L778 412 L826 392 L880 356 L880 480 Z"/>
      </g>

      <text x="530" y="392" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="14" letter-spacing="4" fill="#2C4A63" opacity="0.48">MARE NOSTRUM</text>

      <g transform="translate(86, 412)" opacity="0.82">
        <circle cx="0" cy="0" r="34" fill="#FFFDF8" fill-opacity="0.72" stroke="#9B8969" stroke-width="1.2"/>
        <circle cx="0" cy="0" r="28" fill="none" stroke="#C59B27" stroke-width="0.9"/>
        <polygon points="0,-29 5,-6 0,-11 -5,-6" fill="#8C2323"/>
        <polygon points="0,29 5,6 0,11 -5,6" fill="#2C4A63"/>
        <polygon points="29,0 6,5 11,0 6,-5" fill="#2C4A63"/>
        <polygon points="-29,0 -6,5 -11,0 -6,-5" fill="#2C4A63"/>
        <circle cx="0" cy="0" r="3" fill="#C59B27"/>
        <text x="0" y="-38" text-anchor="middle" font-family="Georgia, serif" font-size="10" font-weight="700" fill="#2A2420">N</text>
      </g>

      <g font-family="Georgia, serif" font-size="11" letter-spacing="2.2" fill="#665B50" opacity="0.62" text-anchor="middle">
        <text x="292" y="148">GALLIA</text>
        <text x="172" y="274">HISPANIA</text>
        <text x="438" y="182">ITALIA</text>
        <text x="646" y="246">ACHAEA</text>
        <text x="284" y="438">AFRICA</text>
        <text x="772" y="458">AEGYPTUS</text>
        <text x="225" y="64" font-size="9.5" letter-spacing="1.2">BRITANNIA</text>
      </g>

      ${roadsSvg}
      ${cityNodesSvg}
    </svg>
  `;
}

function columnIconSvg() {
  return `
    <svg class="city-column-icon" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 10h32M10 14h28M12 14c-2 0-3.5-2-3.5-3.5S10 7 12 7M36 14c2 0 3.5-2 3.5-3.5S38 7 36 7"/>
      <path d="M15 14v22M24 14v22M33 14v22"/>
      <path d="M10 36h28M8 41h32"/>
    </svg>
  `;
}

/* ==========================================================================
   Dashboard Renderer
   ========================================================================== */

async function renderDashboard() {
  const app = document.getElementById('app');
  const profile = getActiveProfile();
  const cities = state.registry.cities;
  const selectedCity = cities.find((c) => c.id === state.selectedCityId) || cities[0];
  state.selectedCityId = selectedCity.id;

  const unlockState = computeUnlockState(profile, state.registry);
  saveStore();
  const summary = summarizeProfileWords(profile, unlockState);
  const sealedCitiesCount = cities.filter((c) => getCityStatus(profile, c, unlockState) === 'sealed').length;
  const cityLessons = getCityLessons(selectedCity);
  const cityStatus = getCityStatus(profile, selectedCity, unlockState);
  const citySealedLessons = cityLessons.filter((l) => isLessonSealed(profile, l.id)).length;
  const cityUnlockedLessons = cityLessons.filter((l) => unlockState.isLessonUnlocked(l.lessonNumber)).length;

  const dailyParts = [];
  if (summary.totalProblemWords > 0) dailyParts.push(`${summary.totalProblemWords} problem`);
  if (summary.totalDue > 0) dailyParts.push(`${summary.totalDue} due`);
  if (summary.frontierNewCount > 0) dailyParts.push(`${Math.min(summary.frontierNewCount, MAX_NEW_PER_DAILY)} new`);
  const dailyMetaText = dailyParts.length > 0 ? dailyParts.join(' · ') : `${DAILY_DRILL_SIZE} review words ready`;

  const cityLessonsHtml = cityLessons.length
    ? cityLessons
        .map((meta) => {
          const unlocked = unlockState.isLessonUnlocked(meta.lessonNumber);
          const masteredCount = unlockState.perLessonMastered.get(meta.id) || 0;
          const masteredPct = meta.entryCount > 0 ? Math.round((masteredCount / meta.entryCount) * 100) : 0;
          const neededCount = Math.ceil(MASTERY_THRESHOLD * meta.entryCount);
          const numGroups = Math.max(1, Math.ceil(meta.entryCount / BATCH_SIZE));
          const groupsNote = numGroups > 1 ? ` · ${numGroups} small groups` : '';

          if (!unlocked) {
            const prevMeta = state.registry.lessons.find((l) => l.lessonNumber === meta.lessonNumber - 1);
            const unlockHint = prevMeta
              ? `Reach 80% provable mastery in Lesson ${prevMeta.lessonNumber} (${prevMeta.title}) and your unlocked word bank to open.`
              : 'Reach 80% mastery in earlier lessons to unlock.';
            return `
              <article class="lesson-card is-locked" data-lesson-id="${escapeHtml(meta.id)}">
                <div class="lesson-card-top">
                  <div>
                    <div class="lesson-meta">Lesson ${meta.lessonNumber} · ${meta.entryCount} words${groupsNote}</div>
                    <h3 class="lesson-title">${escapeHtml(meta.title)}</h3>
                    <div class="lesson-sub">${escapeHtml(unlockHint)}</div>
                  </div>
                  <span class="seal-status-badge seal-status-badge--locked">🔒 Locked</span>
                </div>
              </article>
            `;
          }

          const vocabOpen = state.vocabExpandedIds.has(meta.id);
          const lessonData = vocabOpen ? state.lessonCache.get(meta.id) : null;
          const sealed = isLessonSealed(profile, meta.id);
          const lr = summary.perLesson.get(meta.id) || { mastered: 0, learning: 0, problems: 0, due: 0 };
          const lessonSubParts = [];
          if (lr.problems > 0) lessonSubParts.push(`${lr.problems} trouble spot${lr.problems === 1 ? '' : 's'}`);
          if (lr.due > 0) lessonSubParts.push(`${lr.due} due`);
          if (lr.learning > 0) lessonSubParts.push(`${lr.learning} in progress`);
          const lessonSubText = lessonSubParts.length > 0 ? lessonSubParts.join(' · ') : `New lesson · ${meta.entryCount} words to learn`;

          const vocabRows = lessonData
            ? lessonData.entries
                .map((entry) => {
                  const rec = getWordRecord(profile, entry.id);
                  const steps = getWordProgressSteps(rec, entry);
                  let badgeHtml;
                  if (isWordMastered(rec)) {
                    badgeHtml = steps.genderBonus
                      ? `<span class="mastery-pill is-mastered">✦ Mastered + Gender</span>`
                      : `<span class="mastery-pill is-mastered">★ Mastered</span>`;
                  } else if (isWordProblem(rec)) {
                    badgeHtml = `<span class="mastery-pill is-problem">⚠ Trouble (${rec.missCount} miss${rec.missCount === 1 ? '' : 'es'})</span>`;
                  } else if (rec.state === 'learning') {
                    badgeHtml = `<span class="mastery-pill is-learning">${steps.done}/${steps.total} proven</span>`;
                  } else {
                    badgeHtml = `<span class="mastery-pill is-new">New</span>`;
                  }
                  return `
                  <tr>
                    <td><span class="vocab-lemma">${escapeHtml(entry.nom)}</span></td>
                    <td><span class="vocab-gen">${escapeHtml(entry.gen || '—')}</span></td>
                    <td>${genderBadgeHtml(entry.gender) || '—'}</td>
                    <td>${escapeHtml(entry.english)}${entry.kidGloss ? ` <small class="table-kid-gloss">(${escapeHtml(entry.kidGloss)})</small>` : ''}</td>
                    <td>${(entry.derivatives || []).map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`).join(' ') || (entry.mnemonic ? `<span class="table-mnemonic">${escapeHtml(entry.mnemonic)}</span>` : '<span class="muted-dash">—</span>')}</td>
                    <td>${badgeHtml}</td>
                    <td>
                      <button type="button" class="btn-audio btn-sm" data-speak-word="${escapeHtml(entry.gen && entry.gen !== 'indecl.' ? `${entry.nom}, ${entry.gen}` : entry.nom)}" aria-label="Read ${escapeHtml(entry.nom)} aloud">🔊</button>
                    </td>
                  </tr>`;
                })
                .join('')
            : '';

          return `
            <article class="lesson-card ${sealed ? 'is-sealed' : ''}" data-lesson-id="${escapeHtml(meta.id)}">
              <div class="lesson-card-top">
                <div>
                  <div class="lesson-meta">Lesson ${meta.lessonNumber} · ${meta.entryCount} words${groupsNote}</div>
                  <h3 class="lesson-title">${escapeHtml(meta.title)}</h3>
                  <div class="lesson-sub">${escapeHtml(lessonSubText)}</div>
                  <div class="lesson-mastery-row">
                    <span class="mastery-label">Mastered: <strong>${masteredCount} / ${meta.entryCount}</strong> (${masteredPct}%)</span>
                    <span class="mastery-target">${masteredCount >= neededCount ? '✓ Seal earned (80%+)' : `Need ${neededCount} (80%) to seal & unlock`}</span>
                  </div>
                </div>
                <div class="lesson-progress-wrap">
                  <div class="lesson-progress-labels">
                    <span>${sealed ? 'Imperial Seal Earned' : 'Provable Mastery'}</span>
                    <span>${masteredPct}%</span>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill" style="width:${masteredPct}%"></div>
                  </div>
                </div>
              </div>

              <div class="drill-checklist">
                <span class="drill-check-pill ${lr.mastered > 0 ? 'is-done' : ''}">★ ${lr.mastered} Mastered</span>
                <span class="drill-check-pill">${lr.learning} In Progress</span>
                ${lr.problems > 0 ? `<span class="drill-check-pill is-problem">⚠ ${lr.problems} Trouble Spot${lr.problems === 1 ? '' : 's'}</span>` : ''}
              </div>

              <div class="drill-launch-grid drill-launch-grid--two">
                <button type="button" class="drill-launch-btn drill-launch-btn--gold" data-launch-lesson="${escapeHtml(meta.id)}" data-launch-mode="learn">
                  <span class="drill-launch-title">1. Word Lesson</span>
                  <span class="drill-launch-desc">Study forms, audio &amp; English derivative memory tricks</span>
                </button>
                <button type="button" class="drill-launch-btn drill-launch-btn--primary" data-launch-lesson="${escapeHtml(meta.id)}" data-launch-mode="practice">
                  <span class="drill-launch-title">2. Practice &amp; Prove Mastery</span>
                  <span class="drill-launch-desc">Meaning Match, Tap → Type Recall &amp; Form Builder</span>
                </button>
              </div>

              <div class="vocab-drawer-toggle">
                <button type="button" class="btn btn-sm btn-ghost" data-toggle-vocab="${escapeHtml(meta.id)}" aria-expanded="${vocabOpen}">
                  ${vocabOpen ? '▾ Hide Vocabulary Table' : `▸ Preview All ${meta.entryCount} Words`}
                </button>
              </div>

              ${
                vocabOpen
                  ? `<div class="vocab-table-wrap">
                       <table class="vocab-table">
                         <thead>
                           <tr>
                             <th>Nominative</th>
                             <th>Genitive</th>
                             <th>Gen.</th>
                             <th>English</th>
                             <th>Memory Bridge</th>
                             <th>Evidence</th>
                             <th>Audio</th>
                           </tr>
                         </thead>
                         <tbody>${vocabRows}</tbody>
                       </table>
                     </div>`
                  : ''
              }
            </article>
          `;
        })
        .join('')
    : `
      <div class="upcoming-box">
        ${columnIconSvg()}
        <h3>Lessons ${selectedCity.lessonRange[0]}–${selectedCity.lessonRange[1]} · Upcoming Milestone</h3>
        <p>The road to <strong>${escapeHtml(selectedCity.name)}</strong> (${escapeHtml(selectedCity.province)}) is charted on your map.</p>
      </div>
    `;

  const statusBadgeHtml =
    cityStatus === 'sealed'
      ? `<span class="seal-status-badge seal-status-badge--sealed">● Wax Seal Stamped</span>`
      : cityStatus === 'locked'
        ? `<span class="seal-status-badge seal-status-badge--locked">🔒 Locked</span>`
        : cityStatus === 'available'
          ? `<span class="seal-status-badge seal-status-badge--active">◐ ${
              citySealedLessons > 0
                ? `${citySealedLessons} / ${cityLessons.length} Lessons Sealed`
                : `${cityUnlockedLessons} / ${cityLessons.length} Unlocked`
            }</span>`
          : `<span class="seal-status-badge">○ Lessons ${selectedCity.lessonRange[0]}–${selectedCity.lessonRange[1]}</span>`;

  const lockedCityBannerHtml =
    cityStatus === 'locked' && unlockState.frontierLesson
      ? `<div class="lesson-locked-banner" data-testid="locked-city-banner">
           <strong>Locked Province:</strong> Reach <strong>80% provable mastery</strong> in your unlocked word bank
           (currently <strong>${unlockState.bankMastered} / ${unlockState.bankTotal}</strong> mastered, ${Math.round(unlockState.bankPct * 100)}%)
           and frontier <strong>Lesson ${unlockState.frontierLesson.lessonNumber}</strong>
           (${unlockState.frontierMastered} / ${unlockState.frontierTotal} mastered, need ${unlockState.frontierNeeded})
           to advance toward <strong>${escapeHtml(selectedCity.name)}</strong>.
         </div>`
      : '';

  app.innerHTML = `
    <section class="dashboard-intro">
      <div>
        <h1>Empire Map &amp; Study Log</h1>
        <p class="dashboard-lead">Prove mastery of classical Latin nouns, meanings, and forms across the Roman Empire. Preview derivatives as memory tricks, then earn each Imperial wax seal through objective drills.</p>
        <div class="hero-meta-row">
          <span class="streak-pill">Streak: <strong>${profile.stats.streakDays || 0}d</strong></span>
          <span class="daily-breakdown">${escapeHtml(dailyMetaText)}</span>
        </div>
      </div>
      <div class="hero-actions">
        <button type="button" class="btn btn-primary" id="daily-drill-btn">Start Daily Drill (${DAILY_DRILL_SIZE})</button>
        ${
          summary.totalProblemWords > 0
            ? `<button type="button" class="btn btn-gold" id="problem-drill-btn">Drill Problem Areas (${summary.totalProblemWords})</button>`
            : ''
        }
      </div>
    </section>

    <section class="stats-ribbon" aria-label="Progress summary">
      <div class="stat-tile">
        <span class="stat-value" data-testid="mastered-stat">${unlockState.bankMastered} / ${unlockState.bankTotal}</span>
        <span class="stat-label">Words Mastered (${Math.round(unlockState.bankPct * 100)}%)</span>
      </div>
      <div class="stat-tile stat-tile--problem">
        <span class="stat-value" data-testid="problem-stat">${summary.totalProblemWords}</span>
        <span class="stat-label">Problem Areas</span>
      </div>
      <div class="stat-tile stat-tile--slate">
        <span class="stat-value" data-testid="due-stat">${summary.totalDue}</span>
        <span class="stat-label">Due Today</span>
      </div>
      <div class="stat-tile stat-tile--gold">
        <span class="stat-value">${sealedCitiesCount} / ${cities.length}</span>
        <span class="stat-label">Sealed Cities</span>
      </div>
    </section>

    <section class="marble-card map-card" aria-label="Roman Empire progression map">
      <div class="map-header">
        <div class="map-title-group">
          <h2>Tabula Imperii Romani</h2>
        </div>
        <div class="map-legend">
          <span class="legend-item"><span class="legend-dot legend-dot--sealed"></span> Sealed</span>
          <span class="legend-item"><span class="legend-dot legend-dot--active"></span> Unlocked</span>
          <span class="legend-item"><span class="legend-dot legend-dot--locked"></span> Locked</span>
        </div>
      </div>

      <div class="empire-map-frame">
        ${buildEmpireMapSvg(profile, unlockState)}
      </div>

      <div class="city-strip" role="tablist" aria-label="Empire provinces and cities">
        ${cities
          .map((city) => {
            const st = getCityStatus(profile, city, unlockState);
            const selected = city.id === selectedCity.id;
            return `
              <button type="button"
                      role="tab"
                      aria-selected="${selected}"
                      class="city-pill ${selected ? 'is-selected' : ''} ${st === 'sealed' ? 'is-sealed' : st === 'available' ? 'is-available' : 'is-locked'}"
                      data-select-city="${escapeHtml(city.id)}">
                <span class="city-pill-top">
                  <span class="city-pill-name">${escapeHtml(city.name)}</span>
                  <span class="city-pill-dot" aria-hidden="true"></span>
                </span>
                <span class="city-pill-province">${escapeHtml(city.province)}</span>
              </button>`;
          })
          .join('')}
      </div>
    </section>

    <section class="marble-card marble-card--crimson" id="city-detail-panel" aria-live="polite">
      <div class="city-panel-header">
        <div>
          <div class="city-heading-block">
            ${cityStatus === 'sealed' ? waxSealSvg('city-column-icon') : columnIconSvg()}
            <div>
              <div class="city-kicker">${escapeHtml(selectedCity.province)} · Lessons ${selectedCity.lessonRange[0]}–${selectedCity.lessonRange[1]}</div>
              <h2>${escapeHtml(selectedCity.name)}</h2>
              <div class="city-motto">“${escapeHtml(selectedCity.motto)}”</div>
            </div>
          </div>
          <p class="city-description">${escapeHtml(selectedCity.description)}</p>
        </div>
        ${statusBadgeHtml}
      </div>

      ${lockedCityBannerHtml}
      <div class="lesson-list">
        ${cityLessonsHtml}
      </div>
    </section>
  `;

  document.getElementById('daily-drill-btn')?.addEventListener('click', () => startDailyDrill());
  document.getElementById('problem-drill-btn')?.addEventListener('click', () => startProblemAreasDrill());

  app.querySelectorAll('[data-city-id]').forEach((node) => {
    const activate = () => {
      state.selectedCityId = node.dataset.cityId;
      renderDashboard();
      document.getElementById('city-detail-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    node.addEventListener('click', activate);
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });

  app.querySelectorAll('[data-select-city]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCityId = btn.dataset.selectCity;
      renderDashboard();
    });
  });

  app.querySelectorAll('[data-launch-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      startLessonView(btn.dataset.launchLesson, btn.dataset.launchMode);
    });
  });

  app.querySelectorAll('[data-toggle-vocab]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.toggleVocab;
      if (state.vocabExpandedIds.has(id)) {
        state.vocabExpandedIds.delete(id);
        renderDashboard();
      } else {
        btn.disabled = true;
        try {
          await loadLesson(id);
          state.vocabExpandedIds.add(id);
        } catch {
          btn.disabled = false;
          return;
        }
        renderDashboard();
      }
    });
  });

  app.querySelectorAll('[data-speak-word]').forEach((btn) => {
    btn.addEventListener('click', () => {
      speakLatin(btn.dataset.speakWord);
    });
  });
}

/* ==========================================================================
   Shared Evidence Callbacks & Session Navigation
   ========================================================================== */

function cleanupActiveDrill() {
  if (typeof state.activeDrillCleanup === 'function') {
    state.activeDrillCleanup();
    state.activeDrillCleanup = null;
  }
}

function blurNonInputFocus() {
  if (
    document.activeElement instanceof HTMLElement &&
    !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
  ) {
    document.activeElement.blur();
  }
}

function navigateToDashboard() {
  state.drillLaunchSeq += 1;
  cleanupActiveDrill();
  state.view = 'dashboard';
  renderDashboard();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function createEvidenceTracker(focusLessonId = null) {
  const unlockedLessons = [];
  const unlockedCities = [];
  let sealedLessonNow = false;
  const focusAlreadySealed = focusLessonId ? isLessonSealed(getActiveProfile(), focusLessonId) : false;

  const checkLessonSeal = (profile, lessonId) => {
    const meta = state.registry?.lessons.find((l) => l.id === lessonId);
    if (!meta || meta.entryCount <= 0) return false;
    const lp = getLessonProgress(profile, lessonId);
    if (lp.sealedAt) return false;
    let mastered = 0;
    for (const [entryId, rec] of Object.entries(profile.words || {})) {
      if (lessonIdFromEntryId(entryId) === lessonId && isWordMastered(rec)) {
        mastered += 1;
      }
    }
    if (mastered / meta.entryCount >= MASTERY_THRESHOLD) {
      lp.sealedAt = Date.now();
      return true;
    }
    return false;
  };

  return {
    onIntroduceWord(entryId) {
      const profile = getActiveProfile();
      markWordIntroduced(profile, entryId);
      const lessonId = lessonIdFromEntryId(entryId);
      if (lessonId) getLessonProgress(profile, lessonId).lastStudiedAt = Date.now();
      saveStore();
    },
    onClearRemediation(entryId) {
      const profile = getActiveProfile();
      clearRemediationFlag(profile, entryId);
      saveStore();
    },
    onRecordSkill(entryId, skill, isCorrect, entry = null) {
      const profile = getActiveProfile();
      const before = computeUnlockState(profile, state.registry);
      const beforeMax = before.highWater;
      const beforeCities = new Set(
        state.registry.cities.filter((c) => before.isCityUnlocked(c)).map((c) => c.name)
      );

      const result = recordSkillResult(profile, entryId, skill, isCorrect, Date.now(), entry);
      if (skill !== 'gender') {
        profile.stats.totalReviews = (profile.stats.totalReviews || 0) + 1;
      }
      touchStreak(profile);

      const lessonId = lessonIdFromEntryId(entryId);
      if (lessonId) {
        getLessonProgress(profile, lessonId).lastStudiedAt = Date.now();
        const sealedNow = checkLessonSeal(profile, lessonId);
        if (sealedNow && (!focusLessonId || focusLessonId === lessonId)) {
          sealedLessonNow = true;
        }
      }

      const after = computeUnlockState(profile, state.registry);
      if (after.highWater > beforeMax) {
        for (const l of state.registry.lessons) {
          if (l.lessonNumber > beforeMax && l.lessonNumber <= after.highWater) {
            if (!unlockedLessons.some((u) => u.id === l.id)) {
              unlockedLessons.push(l);
            }
          }
        }
        for (const c of state.registry.cities) {
          if (!beforeCities.has(c.name) && after.isCityUnlocked(c) && !unlockedCities.includes(c.name)) {
            unlockedCities.push(c.name);
          }
        }
      }

      saveStore();
      return result;
    },
    onComplete() {
      saveStore();
      return {
        sealedNow: sealedLessonNow,
        alreadySealed: !sealedLessonNow && focusAlreadySealed,
        unlockedLessons: unlockedLessons.slice(),
        unlockedCities: unlockedCities.slice(),
      };
    },
  };
}

async function startLessonView(lessonId, mode = 'practice', batchIndex = null) {
  const launchSeq = (state.drillLaunchSeq += 1);
  cleanupActiveDrill();

  const profileCheck = getActiveProfile();
  const metaCheck = state.registry?.lessons.find((l) => l.id === lessonId);
  const preUnlock = computeUnlockState(profileCheck, state.registry);
  if (metaCheck && !preUnlock.isLessonUnlocked(metaCheck.lessonNumber)) {
    state.selectedCityId =
      state.registry.cities.find((c) => c.name.toLowerCase() === metaCheck.city.toLowerCase())?.id ||
      state.selectedCityId;
    navigateToDashboard();
    return;
  }

  const lesson = await loadLesson(lessonId);
  let distractorPool = lesson.entries.slice();
  if (distractorPool.length < 4 && lessonId !== 'lesson_001') {
    const l1 = await loadLesson('lesson_001');
    distractorPool = [...distractorPool, ...l1.entries];
  }
  if (launchSeq !== state.drillLaunchSeq) return;
  cleanupActiveDrill();
  blurNonInputFocus();

  // Compute balanced 7-word groups and progressive group unlocking
  const profileNow = getActiveProfile();
  const batches = splitLessonIntoBatches(lesson.entries, BATCH_SIZE);
  const batchStatuses = batches.map((b, i) => {
    const mastered = b.entries.filter((e) => isWordMastered(getWordRecord(profileNow, e.id))).length;
    const needed = Math.ceil(MASTERY_THRESHOLD * b.entries.length);
    const done = mastered >= needed && b.entries.length > 0;
    return { mastered, needed, done, index: i };
  });
  const isBatchUnlocked = (idx) => {
    if (profileNow.unlockAll || idx === 0) return true;
    return Boolean(batchStatuses[idx - 1]?.done);
  };

  let chosenBatch = batchIndex;
  if (chosenBatch === null || chosenBatch < 0 || chosenBatch >= batches.length) {
    const firstOpen = batchStatuses.find((st, i) => isBatchUnlocked(i) && !st.done);
    chosenBatch = firstOpen ? firstOpen.index : 0;
  }
  if (mode === 'practice' && !isBatchUnlocked(chosenBatch)) {
    const lastUnlocked = batches.reduce((acc, _b, i) => (isBatchUnlocked(i) ? i : acc), 0);
    chosenBatch = lastUnlocked;
  }

  const activeBatch = batches[chosenBatch] || { index: 0, label: 'All', shortLabel: 'All', entries: lesson.entries };
  const nextBatchIdx = chosenBatch + 1;
  const hasNextBatch = nextBatchIdx < batches.length;

  state.view = 'drill';
  state.activeLessonId = lessonId;
  state.activeBatchIndex = chosenBatch;
  state.activeMode = mode;

  const batchPillsHtml =
    batches.length > 1
      ? `<div class="drill-nav-group">
           <div class="drill-nav-label">Word Groups (${BATCH_SIZE} max)</div>
           <div class="batch-pills-row" role="group" aria-label="Word groups">
             ${batches
               .map((b, i) => {
                 const st = batchStatuses[i];
                 const unlocked = mode === 'learn' || isBatchUnlocked(i);
                 const selected = i === chosenBatch;
                 const prefix = st.done ? '★ ' : !unlocked ? '🔒 ' : '';
                 return `<button type="button" class="batch-pill ${selected ? 'is-active' : ''}${st.done ? ' is-done' : ''}" data-select-batch="${i}" ${!unlocked ? 'disabled title="Master 80% of the previous group to unlock"' : ''} title="${escapeHtml(b.label)}">${prefix}G${i + 1}</button>`;
               })
               .join('')}
           </div>
         </div>`
      : '';

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="drill-workspace">
      <aside class="drill-sidebar" aria-label="Lesson navigation and controls">
        <div class="drill-sidebar-head">
          <button type="button" class="btn btn-sm btn-ghost drill-back-btn" id="back-to-map-btn">← Empire Map</button>
          <div class="drill-sidebar-title-wrap">
            <span class="drill-city-tag">${escapeHtml(lesson.city)}</span>
            <span class="drill-lesson-tag">Lesson ${lesson.lessonNumber}: ${escapeHtml(lesson.title)}</span>
          </div>
        </div>

        <div class="drill-nav-group">
          <div class="drill-nav-label">Stage</div>
          <div class="mode-tabs drill-sidebar-tabs" role="tablist" aria-label="Lesson stage">
            <button type="button" role="tab" aria-selected="${mode === 'learn'}" class="mode-tab ${mode === 'learn' ? 'is-active' : ''}" data-switch-mode="learn">1. Word Lesson</button>
            <button type="button" role="tab" aria-selected="${mode === 'practice'}" class="mode-tab ${mode === 'practice' ? 'is-active' : ''}" data-switch-mode="practice">2. Practice &amp; Prove Mastery</button>
          </div>
        </div>

        ${batchPillsHtml}

        <div id="drill-sidebar-slot" class="drill-sidebar-slot"></div>
      </aside>

      <section id="drill-mount" class="drill-stage"></section>
    </div>
  `;

  document.getElementById('back-to-map-btn')?.addEventListener('click', navigateToDashboard);
  app.querySelectorAll('[data-switch-mode]').forEach((btn) => {
    btn.addEventListener('click', () => startLessonView(lessonId, btn.dataset.switchMode, chosenBatch));
  });
  app.querySelectorAll('[data-select-batch]').forEach((btn) => {
    btn.addEventListener('click', () => startLessonView(lessonId, mode, Number(btn.dataset.selectBatch)));
  });

  const mount = document.getElementById('drill-mount');
  const sidebarSlot = document.getElementById('drill-sidebar-slot');
  const tracker = createEvidenceTracker(lessonId);
  const autoAudioFn = () => Boolean(getActiveProfile().autoAudio);

  if (mode === 'learn') {
    state.activeDrillCleanup = renderWordLesson(mount, {
      lesson,
      batchEntries: activeBatch.entries,
      batchLabel: batches.length > 1 ? activeBatch.shortLabel : null,
      sidebarSlot,
      isAutoAudio: autoAudioFn,
      getProfile: () => getActiveProfile(),
      onIntroduceWord: tracker.onIntroduceWord,
      onSwitchMode: (nextMode) => startLessonView(lessonId, nextMode, chosenBatch),
      onBackToMap: navigateToDashboard,
    });
  } else {
    state.activeDrillCleanup = renderPracticeDrill(mount, {
      items: activeBatch.entries.map((entry) => ({ entry, lessonMeta: metaCheck })),
      lessonEntries: activeBatch.entries,
      batchLabel: batches.length > 1 ? activeBatch.shortLabel : null,
      distractorPool,
      sidebarSlot,
      isAutoAudio: autoAudioFn,
      sessionKind: 'lesson',
      sessionTitle: batches.length > 1 ? `L${lesson.lessonNumber} · ${activeBatch.shortLabel}` : `Lesson ${lesson.lessonNumber}`,
      cityName: lesson.city,
      getProfile: () => getActiveProfile(),
      onIntroduceWord: tracker.onIntroduceWord,
      onClearRemediation: tracker.onClearRemediation,
      onRecordSkill: tracker.onRecordSkill,
      onComplete: tracker.onComplete,
      nextBatchLabel: hasNextBatch ? batches[nextBatchIdx].label : null,
      onNextBatch: hasNextBatch ? () => startLessonView(lessonId, 'learn', nextBatchIdx) : null,
      onSwitchMode: (nextMode) => startLessonView(lessonId, nextMode, chosenBatch),
      onBackToMap: navigateToDashboard,
    });
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function resolveItemsByIds(ids, loadedLessonsMap) {
  const needed = new Set();
  for (const id of ids) {
    const lid = lessonIdFromEntryId(id);
    if (lid) needed.add(lid);
  }
  await Promise.all(
    Array.from(needed).map(async (lid) => {
      const data = await loadLesson(lid);
      loadedLessonsMap.set(lid, data);
    })
  );
  const items = [];
  for (const id of ids) {
    const lid = lessonIdFromEntryId(id);
    const data = lid ? loadedLessonsMap.get(lid) : null;
    const entry = data?.entries.find((e) => e.id === id);
    const lessonMeta = state.registry.lessons.find((l) => l.id === lid);
    if (entry && lessonMeta) items.push({ entry, lessonMeta });
  }
  return items;
}

async function startDailyDrill(excludeIds = new Set()) {
  const launchSeq = (state.drillLaunchSeq += 1);
  cleanupActiveDrill();

  const profile = getActiveProfile();
  const unlockState = computeUnlockState(profile, state.registry);
  const summary = summarizeProfileWords(profile, unlockState);

  const pickedIds = [];
  const seen = new Set(excludeIds);
  const addId = (id) => {
    if (pickedIds.length >= DAILY_DRILL_SIZE || seen.has(id)) return false;
    seen.add(id);
    pickedIds.push(id);
    return true;
  };

  // 1. Problem areas first
  for (const id of summary.problemIds) addId(id);
  // 2. Due SRS reviews
  for (const id of summary.dueIds) addId(id);
  // 3. In-progress learning words
  for (const id of summary.learningIds) addId(id);

  // Load frontier lesson (+ Lesson 1 for distractor safety)
  const loadedLessons = new Map();
  const frontier = unlockState.frontierLesson || state.registry.lessons[0];
  if (frontier) {
    loadedLessons.set(frontier.id, await loadLesson(frontier.id));
  }
  if (!loadedLessons.has('lesson_001')) {
    loadedLessons.set('lesson_001', await loadLesson('lesson_001'));
  }

  // 4. Add brand-new words from frontier (capped at MAX_NEW_PER_DAILY first)
  const frontierData = frontier ? loadedLessons.get(frontier.id) : null;
  const frontierNewEntries = frontierData
    ? frontierData.entries.filter((e) => getWordRecord(profile, e.id).state === 'new' && !seen.has(e.id))
    : [];

  let newAdded = 0;
  for (const e of frontierNewEntries) {
    if (newAdded >= MAX_NEW_PER_DAILY || pickedIds.length >= DAILY_DRILL_SIZE) break;
    if (addId(e.id)) newAdded += 1;
  }

  // 5. Top up if fewer than 10 items using remaining frontier new words or unmastered/all frontier words
  if (pickedIds.length < DAILY_DRILL_SIZE && frontierData) {
    for (const e of frontierNewEntries) {
      if (pickedIds.length >= DAILY_DRILL_SIZE) break;
      addId(e.id);
    }
  }
  if (pickedIds.length < DAILY_DRILL_SIZE && frontierData) {
    for (const e of frontierData.entries) {
      if (pickedIds.length >= DAILY_DRILL_SIZE) break;
      addId(e.id);
    }
  }
  // Fallback: top up from lesson_001 if still short (e.g. small frontier lesson)
  if (pickedIds.length < DAILY_DRILL_SIZE && loadedLessons.has('lesson_001')) {
    for (const e of loadedLessons.get('lesson_001').entries) {
      if (pickedIds.length >= DAILY_DRILL_SIZE) break;
      addId(e.id);
    }
  }

  const items = await resolveItemsByIds(pickedIds, loadedLessons);
  if (launchSeq !== state.drillLaunchSeq) return;
  cleanupActiveDrill();
  blurNonInputFocus();

  const distractorPool = [];
  for (const data of loadedLessons.values()) {
    distractorPool.push(...data.entries);
  }

  const nextExclude = new Set(seen);
  const totalUnlockedCandidates =
    summary.problemIds.length + summary.dueIds.length + summary.learningIds.length + frontierNewEntries.length;
  const hasMoreDaily = totalUnlockedCandidates > nextExclude.size || frontierNewEntries.length > newAdded;

  state.view = 'drill';
  state.activeLessonId = null;
  state.activeMode = 'daily';

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="drill-workspace">
      <aside class="drill-sidebar" aria-label="Daily Drill navigation and progress">
        <div class="drill-sidebar-head">
          <button type="button" class="btn btn-sm btn-ghost drill-back-btn" id="back-to-map-btn">← Empire Map</button>
          <div class="drill-sidebar-title-wrap">
            <span class="drill-city-tag">${items.length} Words</span>
            <span class="drill-lesson-tag">Daily Drill</span>
          </div>
        </div>
        <div id="drill-sidebar-slot" class="drill-sidebar-slot"></div>
      </aside>
      <section id="drill-mount" class="drill-stage"></section>
    </div>
  `;
  document.getElementById('back-to-map-btn')?.addEventListener('click', navigateToDashboard);

  const getBankProgress = () => {
    const p = getActiveProfile();
    const u = computeUnlockState(p, state.registry);
    const s = summarizeProfileWords(p, u);
    return {
      bankMastered: u.bankMastered,
      bankTotal: u.bankTotal,
      frontierLesson: u.frontierLesson,
      frontierMastered: u.frontierMastered,
      frontierTotal: u.frontierTotal,
      frontierNeeded: u.frontierNeeded,
      problemCount: s.totalProblemWords,
      dueCount: s.totalDue,
    };
  };

  const tracker = createEvidenceTracker(null);
  state.activeDrillCleanup = renderPracticeDrill(document.getElementById('drill-mount'), {
    items,
    distractorPool,
    getBankProgress,
    sidebarSlot: document.getElementById('drill-sidebar-slot'),
    isAutoAudio: () => Boolean(getActiveProfile().autoAudio),
    sessionKind: 'daily',
    sessionTitle: 'Daily Drill',
    cityName: frontier?.city || 'Roma',
    getProfile: () => getActiveProfile(),
    onIntroduceWord: tracker.onIntroduceWord,
    onClearRemediation: tracker.onClearRemediation,
    onRecordSkill: tracker.onRecordSkill,
    onComplete: tracker.onComplete,
    hasMoreDaily,
    onContinueMore: () => startDailyDrill(nextExclude),
    onBackToMap: navigateToDashboard,
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function startProblemAreasDrill() {
  const launchSeq = (state.drillLaunchSeq += 1);
  cleanupActiveDrill();

  const profile = getActiveProfile();
  const unlockState = computeUnlockState(profile, state.registry);
  const summary = summarizeProfileWords(profile, unlockState);
  if (summary.problemIds.length === 0) {
    navigateToDashboard();
    return;
  }

  const pickedIds = summary.problemIds.slice(0, DAILY_DRILL_SIZE);
  const loadedLessons = new Map();
  const items = await resolveItemsByIds(pickedIds, loadedLessons);
  if (!loadedLessons.has('lesson_001')) {
    loadedLessons.set('lesson_001', await loadLesson('lesson_001'));
  }

  if (launchSeq !== state.drillLaunchSeq) return;
  cleanupActiveDrill();
  blurNonInputFocus();

  const distractorPool = [];
  for (const data of loadedLessons.values()) {
    distractorPool.push(...data.entries);
  }

  state.view = 'drill';
  state.activeLessonId = null;
  state.activeMode = 'problems';

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="drill-workspace">
      <aside class="drill-sidebar" aria-label="Problem Areas navigation and progress">
        <div class="drill-sidebar-head">
          <button type="button" class="btn btn-sm btn-ghost drill-back-btn" id="back-to-map-btn">← Empire Map</button>
          <div class="drill-sidebar-title-wrap">
            <span class="drill-city-tag">${items.length} Trouble ${items.length === 1 ? 'Word' : 'Words'}</span>
            <span class="drill-lesson-tag">Problem Areas Workout</span>
          </div>
        </div>
        <div id="drill-sidebar-slot" class="drill-sidebar-slot"></div>
      </aside>
      <section id="drill-mount" class="drill-stage"></section>
    </div>
  `;
  document.getElementById('back-to-map-btn')?.addEventListener('click', navigateToDashboard);

  const getBankProgress = () => {
    const p = getActiveProfile();
    const u = computeUnlockState(p, state.registry);
    const s = summarizeProfileWords(p, u);
    return {
      bankMastered: u.bankMastered,
      bankTotal: u.bankTotal,
      frontierLesson: u.frontierLesson,
      frontierMastered: u.frontierMastered,
      frontierTotal: u.frontierTotal,
      frontierNeeded: u.frontierNeeded,
      problemCount: s.totalProblemWords,
      dueCount: s.totalDue,
    };
  };

  const tracker = createEvidenceTracker(null);
  state.activeDrillCleanup = renderPracticeDrill(document.getElementById('drill-mount'), {
    items,
    distractorPool,
    getBankProgress,
    sidebarSlot: document.getElementById('drill-sidebar-slot'),
    isAutoAudio: () => Boolean(getActiveProfile().autoAudio),
    sessionKind: 'problems',
    sessionTitle: 'Problem Areas',
    cityName: 'Roma',
    getProfile: () => getActiveProfile(),
    onIntroduceWord: tracker.onIntroduceWord,
    onClearRemediation: tracker.onClearRemediation,
    onRecordSkill: tracker.onRecordSkill,
    onComplete: tracker.onComplete,
    onBackToMap: navigateToDashboard,
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderCurrentView() {
  if (state.view === 'drill') {
    if (state.activeMode === 'daily') startDailyDrill();
    else if (state.activeMode === 'problems') startProblemAreasDrill();
    else if (state.activeLessonId) startLessonView(state.activeLessonId, state.activeMode, state.activeBatchIndex);
    else renderDashboard();
  } else {
    renderDashboard();
  }
}

/* ==========================================================================
   Boot
   ========================================================================== */

async function init() {
  state.store = loadStore();
  saveStore();
  wireHeaderControls();
  renderProfileHeader();

  try {
    state.registry = await loadRegistry();
    await renderDashboard();
  } catch (err) {
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `
        <div class="marble-card marble-card--crimson">
          <h2>Could Not Load Vocabulary Data</h2>
          <p style="margin-top:8px;color:var(--ink-muted);">${escapeHtml(err.message)}</p>
          <p style="margin-top:8px;color:var(--ink-muted);">If opening locally, serve this folder over HTTP (for example, GitHub Pages or a local static server) so ES modules and JSON lesson shards can load.</p>
        </div>
      `;
    }
  }
}

init();
