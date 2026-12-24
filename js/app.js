/* ==========================================================================
   Via Romana — Application State, Empire Map Dashboard & Profile Manager
   Persistence Key: localStorage["via_romana_progress_v1"]
   ========================================================================== */

import {
  MASTERY_THRESHOLD,
  escapeHtml,
  genderBadgeHtml,
  getWordAccuracy,
  isCardDue,
  isWordMastered,
  recordWordAttempt,
  renderBuilderDrill,
  renderDerivativeDrill,
  renderFlashcardsDrill,
  speakLatin,
  waxSealSvg,
} from './engine.js?v=3';

const STORAGE_KEY = 'via_romana_progress_v1';

const state = {
  registry: null,
  lessonCache: new Map(),
  store: null,
  view: 'dashboard', // 'dashboard' | 'drill'
  selectedCityId: 'roma',
  activeLessonId: null,
  activeMode: 'flashcards', // 'flashcards' | 'builder' | 'derivatives'
  vocabExpandedIds: new Set(),
  activeDrillCleanup: null,
  drillLaunchSeq: 0,
};

/* ==========================================================================
   Persistence & Profile Management
   ========================================================================== */

function createProfile(name) {
  const cleanName = String(name || 'Discipulus').trim().slice(0, 24) || 'Discipulus';
  const id = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: cleanName,
    createdAt: Date.now(),
    cards: {},
    mastery: {},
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
    version: 1,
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

  for (const id of ids) {
    const p = raw.profiles[id];
    if (!p || typeof p !== 'object') {
      delete raw.profiles[id];
      continue;
    }
    p.id = p.id || id;
    p.name = String(p.name || 'Discipulus').slice(0, 24);
    p.cards = p.cards && typeof p.cards === 'object' ? p.cards : {};
    p.mastery = p.mastery && typeof p.mastery === 'object' ? p.mastery : {};
    p.unlockedThroughLesson = Math.max(1, Number(p.unlockedThroughLesson) || 1);
    p.unlockAll = Boolean(p.unlockAll);
    p.lessons = p.lessons && typeof p.lessons === 'object' ? p.lessons : {};
    p.stats = p.stats && typeof p.stats === 'object'
      ? {
          totalReviews: Number(p.stats.totalReviews) || 0,
          streakDays: Number(p.stats.streakDays) || 0,
          lastStudyDate: p.stats.lastStudyDate || null,
        }
      : { totalReviews: 0, streakDays: 0, lastStudyDate: null };
  }

  const remaining = Object.keys(raw.profiles);
  if (remaining.length === 0) return defaultStore();
  if (!raw.activeProfileId || !raw.profiles[raw.activeProfileId]) {
    raw.activeProfileId = remaining[0];
  }
  raw.version = 1;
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
      drillsCompleted: {
        flashcards: false,
        builder: false,
        derivatives: false,
      },
      sealedAt: null,
      lastStudiedAt: null,
      bestScores: {},
    };
  }
  const lp = profile.lessons[lessonId];
  if (!lp.drillsCompleted) {
    lp.drillsCompleted = { flashcards: false, builder: false, derivatives: false };
  }
  if (!lp.bestScores) lp.bestScores = {};
  return lp;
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

function countDrillsDone(profile, lessonId) {
  const lp = profile.lessons[lessonId];
  if (!lp?.drillsCompleted) return 0;
  return ['flashcards', 'builder', 'derivatives'].filter((m) => lp.drillsCompleted[m]).length;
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

  // Tally mastered words per lesson directly from profile.mastery (zero network fetches)
  for (const [entryId, rec] of Object.entries(profile.mastery || {})) {
    if (!isWordMastered(rec)) continue;
    const m = entryId.match(/^l(\d+)_/);
    if (!m) continue;
    const lessonId = `lesson_${String(Number(m[1])).padStart(3, '0')}`;
    perLessonMastered.set(lessonId, (perLessonMastered.get(lessonId) || 0) + 1);
  }

  // Monotonic high-water mark stored on profile
  let highWater = Math.max(1, Number(profile.unlockedThroughLesson) || 1);
  if (totalLessons > 0) highWater = Math.min(highWater, totalLessons);

  // Advance sequentially whenever BOTH frontier lesson >= 80% AND cumulative bank >= 80%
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
  state.lessonCache.set(lessonId, data);
  return data;
}

/* ==========================================================================
   Profile UI
   ========================================================================== */

function renderProfileHeader() {
  const profile = getActiveProfile();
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
    profile.cards = {};
    profile.mastery = {};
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

  // Label offsets so no two labels collide on the map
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

      <!-- Mediterranean Sea -->
      <rect width="880" height="480" fill="url(#seaGrad)"/>

      <!-- Subtle cartographic graticule lines -->
      <g stroke="#2C4A63" stroke-opacity="0.11" stroke-width="1">
        <line x1="0" y1="120" x2="880" y2="120"/>
        <line x1="0" y1="240" x2="880" y2="240"/>
        <line x1="0" y1="360" x2="880" y2="360"/>
        <line x1="176" y1="0" x2="176" y2="480"/>
        <line x1="352" y1="0" x2="352" y2="480"/>
        <line x1="528" y1="0" x2="528" y2="480"/>
        <line x1="704" y1="0" x2="704" y2="480"/>
      </g>

      <!-- Stylized Roman Empire Landmasses -->
      <g fill="url(#landGrad)" stroke="#9B8969" stroke-width="1.6" stroke-linejoin="round">
        <!-- Britannia -->
        <path d="M185 32 L226 18 L254 46 L262 84 L245 108 L206 114 L182 94 L196 64 Z"/>
        <!-- Hibernia edge -->
        <path d="M142 54 L168 48 L174 86 L150 96 L136 78 Z"/>
        <!-- Continental Europe (Hispania, Gallia, Italia, Illyricum, Achaea, Asia Minor) -->
        <path d="M72 286 L112 228 L172 194 L208 156 L224 126 L282 118 L342 106 L418 118 L484 114 L548 136 L608 158 L674 176 L760 198 L850 184 L880 188 L880 288 L818 292 L768 274 L732 252 L690 250 L668 278 L664 316 L644 338 L616 320 L598 282 L568 242 L536 226 L498 214 L468 228 L496 266 L528 302 L552 332 L534 344 L506 324 L478 292 L442 262 L408 224 L366 206 L332 214 L298 222 L272 248 L244 274 L216 312 L176 328 L128 320 L86 308 Z"/>
        <!-- Sicilia, Sardinia, Corsica -->
        <path d="M474 344 L518 338 L508 362 L478 358 Z"/>
        <path d="M382 284 L402 282 L404 324 L382 326 Z"/>
        <path d="M386 248 L402 246 L404 272 L386 274 Z"/>
        <!-- Creta -->
        <path d="M642 366 L706 364 L708 378 L644 380 Z"/>
        <!-- North Africa & Aegyptus -->
        <path d="M88 480 L94 386 L154 366 L224 374 L298 378 L368 372 L426 376 L458 408 L516 426 L588 422 L658 416 L732 414 L778 412 L826 392 L880 356 L880 480 Z"/>
      </g>

      <!-- Sea Label -->
      <text x="530" y="392" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="14" letter-spacing="4" fill="#2C4A63" opacity="0.48">MARE NOSTRUM</text>

      <!-- Decorative Compass Rose -->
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

      <!-- Province Region Watermarks -->
      <g font-family="Georgia, serif" font-size="11" letter-spacing="2.2" fill="#665B50" opacity="0.62" text-anchor="middle">
        <text x="292" y="148">GALLIA</text>
        <text x="172" y="274">HISPANIA</text>
        <text x="438" y="182">ITALIA</text>
        <text x="646" y="246">ACHAEA</text>
        <text x="284" y="438">AFRICA</text>
        <text x="772" y="458">AEGYPTUS</text>
        <text x="225" y="64" font-size="9.5" letter-spacing="1.2">BRITANNIA</text>
      </g>

      <!-- Roman Roads -->
      ${roadsSvg}

      <!-- City Nodes -->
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

function summarizeProfileCards(profile, now = Date.now()) {
  const byEntry = new Map();
  for (const [key, card] of Object.entries(profile.cards || {})) {
    const sep = key.lastIndexOf('__');
    if (sep <= 0 || !card) continue;
    const entryId = key.slice(0, sep);
    let rec = byEntry.get(entryId);
    if (!rec) {
      rec = { studied: false, due: false };
      byEntry.set(entryId, rec);
    }
    if (Number(card.lastReviewed) > 0) rec.studied = true;
    if (isCardDue(card, now)) rec.due = true;
  }

  let totalDue = 0;
  let totalWordsStudied = 0;
  const perLesson = new Map();
  let firstDueLessonId = null;

  for (const [entryId, rec] of byEntry.entries()) {
    const m = entryId.match(/^l(\d+)_/);
    const lessonId = m ? `lesson_${String(Number(m[1])).padStart(3, '0')}` : null;
    if (rec.studied) totalWordsStudied += 1;
    if (rec.due) {
      totalDue += 1;
      if (lessonId && !firstDueLessonId) firstDueLessonId = lessonId;
    }
    if (lessonId) {
      let lr = perLesson.get(lessonId);
      if (!lr) {
        lr = { studied: 0, due: 0 };
        perLesson.set(lessonId, lr);
      }
      if (rec.studied) lr.studied += 1;
      if (rec.due) lr.due += 1;
    }
  }

  return { totalDue, totalWordsStudied, perLesson, firstDueLessonId };
}

async function renderDashboard() {
  const app = document.getElementById('app');
  const profile = getActiveProfile();
  const cities = state.registry.cities;
  const selectedCity = cities.find((c) => c.id === state.selectedCityId) || cities[0];
  state.selectedCityId = selectedCity.id;

  // Compute due/studied stats directly from profile.cards without fetching all 94 lesson shards
  const unlockState = computeUnlockState(profile, state.registry);
  saveStore();
  const { totalDue, perLesson, firstDueLessonId } = summarizeProfileCards(profile);

  const sealedCitiesCount = cities.filter((c) => getCityStatus(profile, c, unlockState) === 'sealed').length;
  const cityLessons = getCityLessons(selectedCity);
  const cityStatus = getCityStatus(profile, selectedCity, unlockState);
  const citySealedLessons = cityLessons.filter((l) => isLessonSealed(profile, l.id)).length;
  const cityUnlockedLessons = cityLessons.filter((l) => unlockState.isLessonUnlocked(l.lessonNumber)).length;
  const dueLessonMeta = firstDueLessonId
    ? state.registry.lessons.find((l) => l.id === firstDueLessonId && unlockState.isLessonUnlocked(l.lessonNumber))
    : null;

  const cityLessonsHtml = cityLessons.length
    ? cityLessons
        .map((meta) => {
          const unlocked = unlockState.isLessonUnlocked(meta.lessonNumber);
          const masteredCount = unlockState.perLessonMastered.get(meta.id) || 0;
          const masteredPct = meta.entryCount > 0 ? Math.round((masteredCount / meta.entryCount) * 100) : 0;
          const neededCount = Math.ceil(MASTERY_THRESHOLD * meta.entryCount);

          if (!unlocked) {
            const prevMeta = state.registry.lessons.find((l) => l.lessonNumber === meta.lessonNumber - 1);
            const unlockHint = prevMeta
              ? `Reach 80% word mastery in Lesson ${prevMeta.lessonNumber} (${prevMeta.title}) and your unlocked word bank to open.`
              : 'Reach 80% mastery in earlier lessons to unlock.';
            return `
              <article class="lesson-card is-locked" data-lesson-id="${escapeHtml(meta.id)}">
                <div class="lesson-card-top">
                  <div>
                    <div class="lesson-meta">Lesson ${meta.lessonNumber} · ${meta.entryCount} words</div>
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
          const lp = profile.lessons[meta.id]?.drillsCompleted || {};
          const doneCount = countDrillsDone(profile, meta.id);
          const sealed = isLessonSealed(profile, meta.id);
          const pct = Math.round((doneCount / 3) * 100);
          const lr = perLesson.get(meta.id) || { studied: 0, due: 0 };
          const dueInLesson = lr.due;
          const studiedInLesson = lr.studied;
          const lessonSubText =
            dueInLesson > 0
              ? `${dueInLesson} due for review · ${studiedInLesson} / ${meta.entryCount} studied`
              : studiedInLesson > 0
                ? `All caught up · ${studiedInLesson} / ${meta.entryCount} studied`
                : `New lesson · ${meta.entryCount} words to learn`;

          const vocabRows = lessonData
            ? lessonData.entries
                .map((entry) => {
                  const mrec = profile.mastery?.[entry.id];
                  const isMast = isWordMastered(mrec);
                  const hasAtt = Array.isArray(mrec?.recent) && mrec.recent.length > 0;
                  const accPct = hasAtt ? Math.round(getWordAccuracy(mrec) * 100) : 0;
                  const mastBadge = isMast
                    ? `<span class="mastery-pill is-mastered">★ ${accPct}%</span>`
                    : hasAtt
                      ? `<span class="mastery-pill is-learning">${accPct}%</span>`
                      : `<span class="mastery-pill is-new">New</span>`;
                  return `
                  <tr>
                    <td><span class="vocab-lemma">${escapeHtml(entry.nom)}</span></td>
                    <td><span class="vocab-gen">${escapeHtml(entry.gen || '—')}</span></td>
                    <td>${genderBadgeHtml(entry.gender) || '—'}</td>
                    <td>${escapeHtml(entry.english)}</td>
                    <td>${(entry.derivatives || []).map((d) => `<span class="derivative-chip">${escapeHtml(d)}</span>`).join(' ')}</td>
                    <td>${mastBadge}</td>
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
                  <div class="lesson-meta">Lesson ${meta.lessonNumber} · ${meta.entryCount} words</div>
                  <h3 class="lesson-title">${escapeHtml(meta.title)}</h3>
                  <div class="lesson-sub">${escapeHtml(lessonSubText)}</div>
                  <div class="lesson-mastery-row">
                    <span class="mastery-label">Mastery: <strong>${masteredCount} / ${meta.entryCount}</strong> (${masteredPct}%)</span>
                    <span class="mastery-target">${masteredCount >= neededCount ? '✓ Unlock threshold met' : `Need ${neededCount} (80%) to unlock next`}</span>
                  </div>
                </div>
                <div class="lesson-progress-wrap">
                  <div class="lesson-progress-labels">
                    <span>${sealed ? 'Imperial Seal Earned' : `${doneCount} / 3 drills`}</span>
                    <span>${pct}%</span>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill" style="width:${pct}%"></div>
                  </div>
                </div>
              </div>

              <div class="drill-checklist">
                <span class="drill-check-pill ${lp.flashcards ? 'is-done' : ''}">${lp.flashcards ? '✓' : '1.'} Flashcards</span>
                <span class="drill-check-pill ${lp.derivatives ? 'is-done' : ''}">${lp.derivatives ? '✓' : '2.'} Derivative Bridge</span>
                <span class="drill-check-pill ${lp.builder ? 'is-done' : ''}">${lp.builder ? '✓' : '3.'} Form &amp; Gender</span>
              </div>

              <div class="drill-launch-grid">
                <button type="button" class="drill-launch-btn drill-launch-btn--primary" data-launch-lesson="${escapeHtml(meta.id)}" data-launch-mode="flashcards">
                  <span class="drill-launch-title">1. SRS Flashcards</span>
                  <span class="drill-launch-desc">EN ↔ LA recall, derivatives &amp; audio</span>
                </button>
                <button type="button" class="drill-launch-btn drill-launch-btn--gold" data-launch-lesson="${escapeHtml(meta.id)}" data-launch-mode="derivatives">
                  <span class="drill-launch-title">2. Derivative Bridge</span>
                  <span class="drill-launch-desc">Match English words to Latin stems</span>
                </button>
                <button type="button" class="drill-launch-btn drill-launch-btn--slate" data-launch-lesson="${escapeHtml(meta.id)}" data-launch-mode="builder">
                  <span class="drill-launch-title">3. Form &amp; Gender Builder</span>
                  <span class="drill-launch-desc">Build Nominative, Genitive &amp; Gender step by step</span>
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
                             <th>Derivatives</th>
                             <th>Mastery</th>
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
           <strong>Locked Province:</strong> Reach <strong>80% mastery</strong> in your unlocked word bank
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
        <p class="dashboard-lead">Master classical Latin nouns, stems, and English derivatives along the roads of the Roman Empire. Complete all three drills for a lesson to stamp its Imperial wax seal.</p>
      </div>
      ${
        dueLessonMeta && totalDue > 0
          ? `<button type="button" class="btn btn-primary" id="quick-review-btn">Review Due Cards (${totalDue})</button>`
          : ''
      }
    </section>

    <section class="stats-ribbon" aria-label="Progress summary">
      <div class="stat-tile">
        <span class="stat-value" data-testid="mastered-stat">${unlockState.bankMastered} / ${unlockState.bankTotal}</span>
        <span class="stat-label">Words Mastered (${Math.round(unlockState.bankPct * 100)}%)</span>
      </div>
      <div class="stat-tile stat-tile--slate">
        <span class="stat-value">${totalDue}</span>
        <span class="stat-label">Due Today</span>
      </div>
      <div class="stat-tile stat-tile--gold">
        <span class="stat-value">${sealedCitiesCount} / ${cities.length}</span>
        <span class="stat-label">Sealed Cities</span>
      </div>
      <div class="stat-tile stat-tile--olive">
        <span class="stat-value">${profile.stats.streakDays || 0}d</span>
        <span class="stat-label">Study Streak</span>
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

  // Wire Quick Review button
  document.getElementById('quick-review-btn')?.addEventListener('click', () => {
    if (dueLessonMeta) startDrill(dueLessonMeta.id, 'flashcards');
  });

  // Wire SVG map city clicks & keyboard activation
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

  // Wire accessible city strip buttons
  app.querySelectorAll('[data-select-city]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCityId = btn.dataset.selectCity;
      renderDashboard();
    });
  });

  // Wire drill launchers
  app.querySelectorAll('[data-launch-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      startDrill(btn.dataset.launchLesson, btn.dataset.launchMode);
    });
  });

  // Wire vocab preview toggles (lazy-load lesson JSON on demand)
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

  // Wire table audio buttons
  app.querySelectorAll('[data-speak-word]').forEach((btn) => {
    btn.addEventListener('click', () => {
      speakLatin(btn.dataset.speakWord);
    });
  });
}

/* ==========================================================================
   Drill View & Navigation
   ========================================================================== */

function cleanupActiveDrill() {
  if (typeof state.activeDrillCleanup === 'function') {
    state.activeDrillCleanup();
    state.activeDrillCleanup = null;
  }
}

function navigateToDashboard() {
  state.drillLaunchSeq += 1;
  cleanupActiveDrill();
  state.view = 'dashboard';
  renderDashboard();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function startDrill(lessonId, mode) {
  const launchSeq = (state.drillLaunchSeq += 1);
  cleanupActiveDrill();
  const profileCheck = getActiveProfile();
  const metaCheck = state.registry?.lessons.find((l) => l.id === lessonId);
  const preUnlock = computeUnlockState(profileCheck, state.registry);
  if (metaCheck && !preUnlock.isLessonUnlocked(metaCheck.lessonNumber)) {
    state.selectedCityId = state.registry.cities.find((c) => c.name.toLowerCase() === metaCheck.city.toLowerCase())?.id || state.selectedCityId;
    navigateToDashboard();
    return;
  }

  const lesson = await loadLesson(lessonId);
  if (launchSeq !== state.drillLaunchSeq) return;
  cleanupActiveDrill();
  if (
    document.activeElement instanceof HTMLElement &&
    !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
  ) {
    document.activeElement.blur();
  }
  state.view = 'drill';
  state.activeLessonId = lessonId;
  state.activeMode = mode;

  // Track any newly unlocked lessons/cities earned during this drill session
  const sessionUnlockedLessons = [];
  const sessionUnlockedCities = [];

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="drill-topbar">
      <div class="drill-breadcrumb">
        <button type="button" class="btn btn-sm btn-ghost" id="back-to-map-btn">← Empire Map</button>
        <span class="drill-lesson-tag">Lesson ${lesson.lessonNumber}: ${escapeHtml(lesson.title)}</span>
        <span class="drill-city-tag">${escapeHtml(lesson.city)}</span>
      </div>
    </div>

    <div class="mode-tabs" role="tablist" aria-label="Drill mode">
      <button type="button" role="tab" aria-selected="${mode === 'flashcards'}" class="mode-tab ${mode === 'flashcards' ? 'is-active' : ''}" data-switch-mode="flashcards">1. SRS Flashcards</button>
      <button type="button" role="tab" aria-selected="${mode === 'derivatives'}" class="mode-tab ${mode === 'derivatives' ? 'is-active' : ''}" data-switch-mode="derivatives">2. Derivative Bridge</button>
      <button type="button" role="tab" aria-selected="${mode === 'builder'}" class="mode-tab ${mode === 'builder' ? 'is-active' : ''}" data-switch-mode="builder">3. Form &amp; Gender Builder</button>
    </div>

    <div id="drill-mount"></div>
  `;

  document.getElementById('back-to-map-btn')?.addEventListener('click', navigateToDashboard);
  app.querySelectorAll('[data-switch-mode]').forEach((btn) => {
    btn.addEventListener('click', () => startDrill(lessonId, btn.dataset.switchMode));
  });

  const mount = document.getElementById('drill-mount');
  const ctx = {
    lesson,
    getProfile: () => getActiveProfile(),
    onWordAttempt: (entryId, isCorrect) => {
      const profile = getActiveProfile();
      const before = computeUnlockState(profile, state.registry);
      const beforeMax = before.highWater;
      const beforeCities = new Set(
        state.registry.cities.filter((c) => before.isCityUnlocked(c)).map((c) => c.name)
      );
      recordWordAttempt(profile, entryId, isCorrect);
      const after = computeUnlockState(profile, state.registry);
      if (after.highWater > beforeMax) {
        for (const l of state.registry.lessons) {
          if (l.lessonNumber > beforeMax && l.lessonNumber <= after.highWater) {
            if (!sessionUnlockedLessons.some((u) => u.id === l.id)) {
              sessionUnlockedLessons.push(l);
            }
          }
        }
        for (const c of state.registry.cities) {
          if (!beforeCities.has(c.name) && after.isCityUnlocked(c) && !sessionUnlockedCities.includes(c.name)) {
            sessionUnlockedCities.push(c.name);
          }
        }
      }
      saveStore();
    },
    onRateCard: (entryId, dir, nextState) => {
      const profile = getActiveProfile();
      profile.cards[`${entryId}__${dir}`] = nextState;
      profile.stats.totalReviews = (profile.stats.totalReviews || 0) + 1;
      touchStreak(profile);
      const lp = getLessonProgress(profile, lesson.id);
      lp.lastStudiedAt = Date.now();
      saveStore();
    },
    onComplete: ({ mode: completedMode, correct, total }) => {
      const profile = getActiveProfile();
      const lp = getLessonProgress(profile, lesson.id);
      const alreadySealed = Boolean(lp.sealedAt);
      lp.drillsCompleted[completedMode] = true;
      lp.lastStudiedAt = Date.now();
      if (typeof correct === 'number' && typeof total === 'number' && total > 0) {
        const pct = Math.round((correct / total) * 100);
        lp.bestScores[completedMode] = Math.max(lp.bestScores[completedMode] || 0, pct);
      }
      touchStreak(profile);

      let sealedNow = false;
      if (
        !alreadySealed &&
        lp.drillsCompleted.flashcards &&
        lp.drillsCompleted.builder &&
        lp.drillsCompleted.derivatives
      ) {
        lp.sealedAt = Date.now();
        sealedNow = true;
      }
      saveStore();
      return {
        sealedNow,
        alreadySealed,
        unlockedLessons: sessionUnlockedLessons.slice(),
        unlockedCities: sessionUnlockedCities.slice(),
      };
    },
    onSwitchMode: (nextMode) => startDrill(lessonId, nextMode),
    onBackToMap: navigateToDashboard,
  };

  if (mode === 'flashcards') {
    state.activeDrillCleanup = renderFlashcardsDrill(mount, ctx);
  } else if (mode === 'builder') {
    state.activeDrillCleanup = renderBuilderDrill(mount, ctx);
  } else if (mode === 'derivatives') {
    state.activeDrillCleanup = renderDerivativeDrill(mount, ctx);
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderCurrentView() {
  if (state.view === 'drill' && state.activeLessonId) {
    startDrill(state.activeLessonId, state.activeMode);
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
