/* ==========================================================================
   Bookmark Manager
   Adds, edits, deletes, sorts, filters and searches bookmarks, exports and
   imports them, and keeps them in localStorage.

   A bookmark looks like this:
     { id: "lq3k9x2a7f", title: "MDN", url: "https://developer.mozilla.org/",
       category: "Learning", createdAt: 1765224000000 }
   ========================================================================== */

'use strict';

/* --------------------------------------------------------------------------
   Constants and page elements
   -------------------------------------------------------------------------- */

// The localStorage key the bookmark list is saved under
const STORAGE_KEY = 'bookmarks';

// The localStorage key for the chosen theme: 'light' or 'dark'. When it's
// missing, the app follows the system setting. The inline script in
// index.html's <head> reads the same key, so keep the two in step.
const THEME_KEY = 'theme';

// How long the theme fade lasts. Must match the 0.3s in style.css's
// .theme-transition rule.
const THEME_FADE_MS = 300;

// The localStorage key that remembers the scenery was paused ('paused' or missing)
const MOTION_KEY = 'motion';

// The localStorage key for the chosen sort order (a key of SORTS below)
const SORT_KEY = 'sort';

// The localStorage key for each category's color number, so a category keeps
// its color however the bookmarks around it change
const HUES_KEY = 'categoryHues';

// Reports whether the user asked their system for less movement
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

// Reports the system's light/dark setting, and fires when it changes
const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

// Look up every element once, at start-up, instead of on every render
const form = document.getElementById('bookmark-form');
const titleInput = document.getElementById('title-input');
const urlInput = document.getElementById('url-input');
const categoryInput = document.getElementById('category-input');
const formError = document.getElementById('form-error');
const categoryList = document.getElementById('category-list');
const searchInput = document.getElementById('search-input');
const categoryFilter = document.getElementById('category-filter');
const bookmarkList = document.getElementById('bookmark-list');
const emptyState = document.getElementById('empty-state');
const emptyAddButton = document.getElementById('empty-add-button');
const emptyImportButton = document.getElementById('empty-import-button');
const sortSelect = document.getElementById('sort-select');
const exportButton = document.getElementById('export-button');
const importButton = document.getElementById('import-button');
const importInput = document.getElementById('import-input');
const duplicateWarning = document.getElementById('duplicate-warning');
const duplicateText = document.getElementById('duplicate-text');
const duplicateShow = document.getElementById('duplicate-show');
const duplicateAdd = document.getElementById('duplicate-add');
const editDialog = document.getElementById('edit-dialog');
const editForm = document.getElementById('edit-form');
const editTitle = document.getElementById('edit-title');
const editUrl = document.getElementById('edit-url');
const editCategory = document.getElementById('edit-category');
const editMessage = document.getElementById('edit-message');
const editSave = document.getElementById('edit-save');
const editCancel = document.getElementById('edit-cancel');
const editPreview = document.getElementById('edit-preview');
const editPreviewTitle = document.getElementById('edit-preview-title');
const toast = document.getElementById('toast');
const toastText = document.getElementById('toast-text');
const toastAction = document.getElementById('toast-action');
const toastClose = document.getElementById('toast-close');
const announcer = document.getElementById('announcer');
const themeColorMeta = document.querySelector('meta[name="theme-color"]');
const noResults = document.getElementById('no-results');
const noResultsClear = document.getElementById('no-results-clear');
const clearFiltersButton = document.getElementById('clear-filters');
const resultCount = document.getElementById('result-count');
const themeToggle = document.getElementById('theme-toggle');
const themeLabel = document.getElementById('theme-label');
const motionToggle = document.getElementById('motion-toggle');
const sky = document.getElementById('sky');
const shelfBooks = document.getElementById('shelf-books');
const cat = document.getElementById('cat');
const catHead = document.getElementById('cat-head');
const catPupils = document.getElementById('cat-pupils');

/* --------------------------------------------------------------------------
   State
   Everything the page shows is derived from these values by render().
   -------------------------------------------------------------------------- */

let bookmarks = [];

const filters = {
  search: '',   // text typed in the search box
  category: '', // selected category; '' means "All categories"
};

let sortOrder = 'newest'; // a key of SORTS

/* --------------------------------------------------------------------------
   Storage
   -------------------------------------------------------------------------- */

/** True if a value has every field the app relies on, and a safe address. */
function isBookmark(item) {
  return Boolean(
    item &&
      typeof item.id === 'string' &&
      typeof item.title === 'string' &&
      typeof item.url === 'string' &&
      typeof item.category === 'string' &&
      isSafeUrl(item.url)
  );
}

/**
 * Reads the saved bookmarks from localStorage.
 * Returns an empty list if nothing is saved yet or the saved data is damaged,
 * so one bad value can't stop the app from starting.
 */
function loadBookmarks() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(saved)) {
      return [];
    }
    return saved.filter(isBookmark); // skip damaged or unsafe entries
  } catch (error) {
    console.warn('Could not read saved bookmarks, starting with an empty list.', error);
    return [];
  }
}

/**
 * Writes the current bookmark list to localStorage.
 * Returns false if the browser refused (for example, storage is full or
 * disabled); the caller then undoes its change and shows SAVE_ERROR.
 */
function saveBookmarks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bookmarks));
    return true;
  } catch (error) {
    console.error('Could not save bookmarks.', error);
    return false;
  }
}

const SAVE_ERROR =
  'That change could not be saved. Browser storage may be full or turned off. ' +
  'Check this site\u2019s storage settings, or export a backup and delete some bookmarks, then try again.';

/* --------------------------------------------------------------------------
   Theme
   The page's theme is the data-theme attribute on <html>: 'light' or 'dark'.
   The inline script in index.html sets it before the page is drawn; the
   functions here keep it, the toggle button and the saved choice in step.
   -------------------------------------------------------------------------- */

/**
 * Returns the theme the user chose, or null if they haven't chosen one
 * (or the saved value is damaged, or storage is turned off).
 */
function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null;
  }
}

/** The theme to show: the user's choice if there is one, otherwise the system's. */
function getPreferredTheme() {
  return getSavedTheme() || (systemDarkQuery.matches ? 'dark' : 'light');
}

/** The theme currently on the page. */
function getCurrentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

// Timer that removes the fade class; kept so a quick second switch restarts it
let themeFadeTimer;

/**
 * Puts a theme on the page and updates the toggle to match.
 * With fade: true, colors fade over THEME_FADE_MS instead of jumping. The
 * fade class is only on <html> during the switch, so page load and normal
 * hover effects are never slowed down by it.
 */
function applyTheme(theme, { fade = false } = {}) {
  const root = document.documentElement;

  if (fade && theme !== getCurrentTheme()) {
    root.classList.add('theme-transition');
    clearTimeout(themeFadeTimer);
    themeFadeTimer = setTimeout(() => root.classList.remove('theme-transition'), THEME_FADE_MS);
  }

  root.dataset.theme = theme;
  themeColorMeta.content = theme === 'dark' ? '#0b0e24' : '#9ed3ea'; // the top of the sky

  // The toggle names the theme it switches TO. Its visible word ("Dark")
  // is part of its accessible name ("Switch to dark theme"), so voice
  // control users can say what they see.
  const other = theme === 'dark' ? 'light' : 'dark';
  themeLabel.textContent = other === 'dark' ? 'Dark' : 'Light';
  themeToggle.setAttribute('aria-label', `Switch to ${other} theme`);
}

/** The toggle button: switch theme and remember the choice. */
function handleThemeToggle() {
  const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (error) {
    // Still switch for this visit; it just won't be remembered next time
    console.warn('Could not save the theme choice.', error);
  }
  applyTheme(next, { fade: true });
}

/**
 * The system switched between light and dark (for example at sunset).
 * Follow it only if the user hasn't picked a theme themselves.
 */
function handleSystemThemeChange() {
  if (!getSavedTheme()) {
    applyTheme(getPreferredTheme(), { fade: true });
  }
}

/* --------------------------------------------------------------------------
   Scenery
   The looping background (clouds, stars, cat) is CSS animation. The functions
   here pause it, and make the cat watch the pointer.
   -------------------------------------------------------------------------- */

/** Pauses or resumes the looping scenery and updates the button to match. */
function applyMotionPaused(paused) {
  document.documentElement.dataset.motion = paused ? 'paused' : 'playing';
  const label = paused ? 'Play background motion' : 'Pause background motion';
  motionToggle.setAttribute('aria-label', label);
  motionToggle.title = label;
}

/** True if the user paused the scenery on this or an earlier visit. */
function getSavedMotionPaused() {
  try {
    return localStorage.getItem(MOTION_KEY) === 'paused';
  } catch {
    return false;
  }
}

/** The pause button: switch the scenery on or off and remember the choice. */
function handleMotionToggle() {
  const paused = document.documentElement.dataset.motion !== 'paused';
  try {
    if (paused) {
      localStorage.setItem(MOTION_KEY, 'paused');
    } else {
      localStorage.removeItem(MOTION_KEY);
    }
  } catch (error) {
    console.warn('Could not save the motion choice.', error);
  }
  applyMotionPaused(paused);
}

/** Stops the loops while the header is scrolled out of view, to save battery. */
function watchSceneVisibility() {
  new IntersectionObserver(([entry]) => {
    document.documentElement.classList.toggle('scene-offscreen', !entry.isIntersecting);
  }).observe(sky);
}

// True while an eye movement is waiting for the next frame, so a fast pointer
// causes at most one update per frame
let catLookPending = false;

/** Turns the cat's pupils toward the pointer. */
function handleCatLook(event) {
  const still = reducedMotionQuery.matches || document.documentElement.dataset.motion === 'paused';
  if (still || catLookPending) {
    return;
  }
  catLookPending = true;
  requestAnimationFrame(() => {
    catLookPending = false;
    const box = cat.getBoundingClientRect();
    // From the middle of the cat's face to the pointer
    const dx = event.clientX - (box.left + box.width * 0.35);
    const dy = event.clientY - (box.top + box.height * 0.45);
    const distance = Math.hypot(dx, dy) || 1;
    catPupils.style.transform = `translate(${(dx / distance) * 2.4}px, ${(dy / distance) * 2}px)`;
  });
}

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */

/**
 * Creates a short unique ID from the current time plus random characters.
 * (crypto.randomUUID isn't used because some browsers block it on file:// pages.)
 */
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/**
 * Returns true only for http and https addresses.
 * This blocks links such as "javascript:..." that would run code when clicked.
 * Used when loading saved data, so existing bookmarks are never silently dropped.
 */
function isSafeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false; // new URL() throws on text that isn't a URL at all
  }
}

/**
 * The stricter check for new bookmarks: a safe URL whose host is a real domain
 * such as "example.com", "localhost", or an IP address. Without this,
 * "https://hello" would pass.
 */
function isValidUrl(value) {
  if (!isSafeUrl(value)) {
    return false;
  }
  // new URL() has already rejected malformed IPs such as "999.1.1.1" and
  // rewritten short forms such as "10.1" to the full four-part address
  const { hostname } = new URL(value);
  const isIPv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  const isIPv6 = hostname.startsWith('['); // e.g. "[::1]"
  // A domain must end in a dot and a top-level domain that starts with a letter
  const hasDomainEnding = /\.[a-z][a-z0-9-]+$/i.test(hostname);
  return hostname === 'localhost' || isIPv4 || isIPv6 || hasDomainEnding;
}

/**
 * Lets the user type "example.com" by adding "https://" when no scheme is given.
 * "localhost:3000" and "example.com:8080" look like they start with a scheme,
 * so text is only treated as having a scheme when the colon is NOT followed by
 * a digit (a digit means it's a port number).
 */
function normalizeUrl(value) {
  const trimmed = value.trim();
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed);
  return hasScheme ? trimmed : `https://${trimmed}`;
}

/**
 * Trims extra spaces and reuses the spelling of an existing category when the
 * only difference is capitalization, so "work" joins an existing "Work".
 * When editing, pass the other bookmarks as `list`, so the only bookmark in
 * "work" can still be corrected to "Work".
 */
function normalizeCategory(value, list = bookmarks) {
  const cleaned = value.trim().replace(/\s+/g, ' ');
  const existing = getCategories(list).find(
    (category) => category.toLowerCase() === cleaned.toLowerCase()
  );
  return existing || cleaned;
}

/**
 * Boils a URL down to what makes it the same page, to spot duplicates:
 * http and https, "www.", and a "/" at the end make no difference.
 */
function getUrlKey(value) {
  const url = new URL(value);
  const host = url.host.replace(/^www\./, '');
  return host + url.pathname.replace(/\/+$/, '') + url.search + url.hash;
}

/** Finds a saved bookmark for the same page, ignoring the one with exceptId. */
function findDuplicate(url, exceptId) {
  const key = getUrlKey(url);
  return bookmarks.find((bookmark) => bookmark.id !== exceptId && getUrlKey(bookmark.url) === key);
}

/**
 * A short, readable form of a URL for the cards: no scheme, no "www.", and
 * no trailing "/" on the home page. "https://www.example.com/" → "example.com".
 * The link itself still goes to the full URL.
 */
function formatDisplayUrl(value) {
  try {
    const url = new URL(value);
    const host = url.host.replace(/^www\./, ''); // .host keeps the port, e.g. "localhost:3000"
    const path = url.pathname === '/' ? '' : url.pathname;
    return host + path;
  } catch {
    return value;
  }
}

/** True while a search or category filter is narrowing the list. */
function isFiltering() {
  return Boolean(filters.search.trim() || filters.category);
}

/** Returns the distinct categories in use, sorted alphabetically. */
function getCategories(list = bookmarks) {
  const unique = new Set(list.map((bookmark) => bookmark.category));
  return [...unique].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

// Compares titles the way people expect: ignoring capitals, and with "Part 2"
// before "Part 10". Built once, because creating it is slow.
const titleCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// The sort orders in the Sort menu. "|| 0" guards entries missing a date.
const SORTS = {
  newest: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
  oldest: (a, b) => (a.createdAt || 0) - (b.createdAt || 0),
  title: (a, b) => titleCollator.compare(a.title, b.title),
};

/** The sort order chosen on an earlier visit, or newest first. */
function getSavedSort() {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return Object.hasOwn(SORTS, saved) ? saved : 'newest';
  } catch {
    return 'newest';
  }
}

/**
 * Applies the category filter, the search text and the sort order together.
 * Search ignores capitalization and matches the title, URL or category.
 */
function getVisibleBookmarks() {
  const query = filters.search.trim().toLowerCase();

  return bookmarks
    .filter((bookmark) => !filters.category || bookmark.category === filters.category)
    .filter(
      (bookmark) =>
        !query ||
        [bookmark.title, bookmark.url, bookmark.category].some((text) =>
          text.toLowerCase().includes(query)
        )
    )
    .sort(SORTS[sortOrder]);
}

/* --------------------------------------------------------------------------
   Rendering
   All bookmark text is set with textContent, never innerHTML, so a title such
   as "<script>" is shown as plain text instead of being run as HTML.
   -------------------------------------------------------------------------- */

/**
 * Builds a line icon like the ones in index.html, from one or more SVG paths.
 * The first path gets the class "icon-part", so CSS can move it on hover.
 * aria-hidden: the button or text next to it already says what it means.
 */
function createIcon(paths, size) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  paths.forEach((pathData, index) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathData);
    if (index === 0) {
      path.setAttribute('class', 'icon-part');
    }
    svg.append(path);
  });
  return svg;
}

// A trash can for the Delete buttons (the lid first, so it can open), and a
// pencil for the Edit buttons
const TRASH_ICON = ['M4 7h16M9 7V4h6v3', 'M10 11v6M14 11v6M6 7l1 13h10l1-13'];
const PENCIL_ICON = ['M4 20l1-4L16 5l3 3L8 19z'];

/** A whole number worked out from some text; the same text always gives the same number. */
function hashText(text) {
  let hash = 0;
  for (const character of text) {
    hash = (hash * 31 + character.codePointAt(0)) >>> 0; // >>> 0 keeps it a positive 32-bit number
  }
  return hash;
}

// How many category colors style.css defines (data-hue 0 to 7)
const HUE_COUNT = 8;

// The color number of every category seen so far, by name. Categories that
// were deleted stay in here, so undoing a delete brings the color back too.
let savedHues = new Map();

function loadHues() {
  try {
    const saved = Object.entries(JSON.parse(localStorage.getItem(HUES_KEY)) || {});
    savedHues = new Map(
      saved.filter(([, hue]) => Number.isInteger(hue) && hue >= 0 && hue < HUE_COUNT)
    );
  } catch {
    savedHues = new Map(); // damaged or unavailable: colors are simply picked again
  }
}

/** Remembers the colors in use. Losing them only changes colors, so errors are ignored. */
function rememberHues(hues) {
  if ([...hues].every(([category, hue]) => savedHues.get(category) === hue)) {
    return;
  }
  hues.forEach((hue, category) => savedHues.set(category, hue));
  try {
    localStorage.setItem(HUES_KEY, JSON.stringify(Object.fromEntries(savedHues)));
  } catch (error) {
    console.warn('Could not save the category colors.', error);
  }
}

/**
 * Gives every category in the list a color number: the one it had before, or
 * for a new category one picked from its name. If another category already has
 * that one, it takes the next free color. Colors repeat only when there are
 * more than HUE_COUNT categories.
 */
function getCategoryHues(list = bookmarks) {
  const hues = new Map();
  const taken = new Set();
  // Categories that already have a color go first, so a new one can't take it
  for (const category of new Set(list.map((bookmark) => bookmark.category))) {
    const hue = savedHues.get(category);
    if (hue !== undefined && (!taken.has(hue) || taken.size >= HUE_COUNT)) {
      hues.set(category, hue);
      taken.add(hue);
    }
  }
  for (const { category } of list) {
    if (hues.has(category)) {
      continue;
    }
    let hue = hashText(category) % HUE_COUNT;
    while (taken.has(hue) && taken.size < HUE_COUNT) {
      hue = (hue + 1) % HUE_COUNT;
    }
    taken.add(hue);
    hues.set(category, hue);
  }
  return hues;
}

/** The first letter of a title. [...title] splits by character, so a title
 *  starting with an emoji keeps the whole emoji. */
function getInitial(title) {
  return ([...title][0] || '?').toUpperCase();
}

// Only the first items in a list are animated; the rest are usually below the
// screen, and measuring hundreds of cards would slow down typing in search
const MAX_ANIMATED = 40;

// The movement each list item is currently making, so it can be cancelled
// (asking the browser with getAnimations() is slow for many items)
const runningMoves = new WeakMap();

const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * Changes what a list contains and animates the difference: items that stay
 * travel from their old place to the new one, new items use motion.enter, and
 * removed items leave with motion.exit. With motion.lift, items hop up to that
 * many pixels on the way, so books jump over each other when sorted.
 */
function replaceItems(list, items, motion) {
  const current = [...list.children];
  if (current.length === items.length && current.every((item, i) => item === items[i])) {
    return; // nothing changed, so leave focus and running animations alone
  }
  if (reducedMotionQuery.matches) {
    list.replaceChildren(...items);
    return;
  }

  // Measure first. An item caught mid-glide is measured where it is right
  // now, so a quick second change carries on smoothly from there.
  const before = new Map(
    current.slice(0, MAX_ANIMATED).map((item) => [item, item.getBoundingClientRect()])
  );
  before.forEach((box, item) => runningMoves.get(item)?.cancel());

  list.replaceChildren(...items);

  // Read every new position before starting any animation, so the browser
  // works out the layout once instead of once per item
  const moves = items
    .slice(0, MAX_ANIMATED)
    .map((item) => ({ item, from: before.get(item), to: item.getBoundingClientRect() }));

  let entering = 0;
  moves.forEach(({ item, from, to }) => {
    if (!from) {
      // A short stagger when several arrive together, capped so nobody waits
      runningMoves.set(item, item.animate(motion.enter.keyframes, {
        duration: motion.enter.duration,
        delay: Math.min(entering * 30, 300),
        easing: EASE_OUT,
        fill: 'backwards',
      }));
      entering += 1;
    } else if (from.left !== to.left || from.top !== to.top) {
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      // Short moves get a small hop, long ones the full height
      const lift = Math.min(motion.lift || 0, Math.abs(dx) * 0.4);
      const path = [`translate(${dx}px, ${dy}px)`, 'none'];
      if (lift) {
        path.splice(1, 0, `translate(${dx * 0.4}px, ${dy * 0.4 - lift}px)`);
      }
      runningMoves.set(item, item.animate(
        { transform: path },
        { duration: lift ? 600 : 380, easing: lift ? 'ease-in-out' : EASE_OUT }
      ));
    }
  });

  // Removed items are already gone from the list. A copy fades out in the
  // same spot; "inert" keeps it away from the keyboard and screen readers.
  const kept = new Set(items);
  before.forEach((box, item) => {
    if (kept.has(item) || box.bottom < 0 || box.top > window.innerHeight) {
      return;
    }
    const ghost = item.cloneNode(true);
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'fixed',
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      margin: '0',
      listStyle: 'none',
      pointerEvents: 'none',
    });
    document.body.append(ghost);
    ghost
      .animate(motion.exit.keyframes, { duration: motion.exit.duration, easing: 'ease-out' })
      .finished.finally(() => ghost.remove());
  });
}

/** Builds the card for one bookmark. */
function createBookmarkCard(bookmark) {
  const card = document.createElement('article');
  card.className = 'bookmark-card';

  // --- Top: ribbon, then title link and short URL ---
  const top = document.createElement('div');
  top.className = 'card-top';

  // Ribbon with the title's first letter. Decoration only. The outer part is
  // a window that the inner part slides down in on hover.
  const ribbon = document.createElement('span');
  ribbon.className = 'ribbon';
  ribbon.setAttribute('aria-hidden', 'true');
  const ribbonBody = document.createElement('span');
  ribbonBody.className = 'ribbon-body';
  ribbonBody.textContent = getInitial(bookmark.title);
  ribbon.append(ribbonBody);

  const meta = document.createElement('div');
  meta.className = 'card-meta';

  const title = document.createElement('h3');
  title.className = 'card-title';

  // The title is the link. Open in a new tab; "noopener noreferrer" stops
  // the new page from controlling this one. title= shows the full text on
  // hover when a long title is cut short with "…".
  const link = document.createElement('a');
  link.href = bookmark.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.title = bookmark.title;
  link.textContent = bookmark.title;

  // Hidden on screen but read by screen readers, so the new tab isn't a surprise
  const newTabHint = document.createElement('span');
  newTabHint.className = 'visually-hidden';
  newTabHint.textContent = ' (opens in new tab)';
  link.append(newTabHint);
  title.append(link);

  const url = document.createElement('p');
  url.className = 'card-url';
  url.textContent = formatDisplayUrl(bookmark.url);

  meta.append(title, url);
  top.append(ribbon, meta);

  // --- Footer: category chip and delete button ---
  const footer = document.createElement('footer');
  footer.className = 'card-footer';

  // Pressing the chip shows only this category (pressing again shows all).
  // getCard() sets aria-pressed.
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.dataset.category = bookmark.category;
  chip.textContent = bookmark.category;
  chip.setAttribute('aria-label', `Filter by category: ${bookmark.category}`);

  // data-id tells the shared click handler which bookmark to edit or delete
  const editButton = document.createElement('button');
  editButton.type = 'button';
  editButton.className = 'btn-icon btn-edit';
  editButton.dataset.id = bookmark.id;
  editButton.setAttribute('aria-label', `Edit bookmark ${bookmark.title}`);
  editButton.title = 'Edit';
  editButton.append(createIcon(PENCIL_ICON, 16));

  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'btn-icon btn-delete';
  deleteButton.dataset.id = bookmark.id;
  deleteButton.setAttribute('aria-label', `Delete bookmark ${bookmark.title}`);
  deleteButton.title = 'Delete';
  deleteButton.append(createIcon(TRASH_ICON, 16));

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(editButton, deleteButton);

  footer.append(chip, actions);
  card.append(top, footer);
  return card;
}

// Cards already built, by bookmark ID. Reusing them is what lets a card glide
// to its new place, and makes searching a long list much faster.
const cardCache = new Map();

/** Returns the bookmark's card, reusing the existing one, with its color and filter state current. */
function getCard(bookmark, hues) {
  // The text a card shows. If it was edited, here or in another tab, the card's
  // contents are rebuilt inside the same list item, so it stays in place.
  const content = JSON.stringify([bookmark.title, bookmark.url, bookmark.category]);
  let cached = cardCache.get(bookmark.id);
  if (!cached) {
    cached = { item: document.createElement('li') };
    cardCache.set(bookmark.id, cached);
  }
  if (cached.content !== content) {
    cached.content = content;
    cached.item.replaceChildren(createBookmarkCard(bookmark));
    cached.chip = cached.item.querySelector('.chip');
  }
  cached.item.dataset.hue = hues.get(bookmark.category);
  // aria-pressed tells screen readers whether this category's filter is on
  cached.chip.setAttribute('aria-pressed', String(filters.category === bookmark.category));
  return cached.item;
}

/** Forgets the cards and books of bookmarks that no longer exist. */
function pruneCaches() {
  const ids = new Set(bookmarks.map((bookmark) => bookmark.id));
  for (const cache of [cardCache, bookCache]) {
    for (const id of cache.keys()) {
      if (!ids.has(id)) {
        cache.delete(id);
      }
    }
  }
}

// False until the first render, so cards don't animate when the page opens
let hasRendered = false;

const CARD_MOTION = {
  enter: {
    duration: 450,
    keyframes: { opacity: [0, 1], transform: ['translateY(-18px) scale(0.97)', 'none'] },
  },
  exit: {
    duration: 180,
    keyframes: { opacity: [1, 0], transform: ['none', 'scale(0.92)'] },
  },
};

/**
 * Redraws the bookmark grid. Shows the welcoming empty state when nothing has
 * been saved yet, or a short "no matches" message when the search or filter
 * hides every bookmark.
 */
function renderBookmarks(visible, hues) {
  const items = visible.map((bookmark) => getCard(bookmark, hues));
  if (hasRendered) {
    replaceItems(bookmarkList, items, CARD_MOTION);
  } else {
    bookmarkList.replaceChildren(...items);
    hasRendered = true;
  }

  emptyState.hidden = bookmarks.length > 0;
  noResults.hidden = bookmarks.length === 0 || visible.length > 0;
}

/* --- The bookshelf --- */

// Books already built, by bookmark ID
const bookCache = new Map();

const BOOK_GAP = 2;    // must match .shelf-books gap in style.css
const LEAN_SPACE = 11; // must match the last book's margin in style.css

const BOOK_MOTION = {
  // A new book drops onto the shelf, lands, and settles
  enter: {
    duration: 650,
    keyframes: {
      opacity: [0, 1, 1],
      transform: ['translateY(-130px) rotate(9deg)', 'translateY(-20px) rotate(2deg)', 'none'],
    },
  },
  // A deleted book is pulled out, tips over and fades
  exit: {
    duration: 420,
    keyframes: {
      opacity: [1, 1, 0],
      transform: ['none', 'translateY(-34px) rotate(-6deg)', 'translateY(-64px) rotate(-24deg)'],
    },
  },
  lift: 44,
};

/** Builds one book. Its size and binding come from its ID, so it always looks the same. */
function createBook(bookmark) {
  const hash = hashText(bookmark.id);
  const book = document.createElement('span');
  book.className = 'book';
  book.dataset.id = bookmark.id;
  book.dataset.binding = hash % 2;
  book.style.width = `${22 + (hash % 5) * 3}px`;
  book.style.height = `${58 + (hash % 7) * 5}px`;

  const body = document.createElement('span');
  body.className = 'book-body';
  book.append(body);
  return book;
}

/**
 * Makes a book hop where it stands, to point it out. Uses `translate`, which
 * adds to the transform a travelling book may already have.
 */
function hopBook(id, delay = 0) {
  const book = bookCache.get(id);
  if (!book || !book.isConnected || book.classList.contains('is-sunk') || reducedMotionQuery.matches) {
    return;
  }
  book.firstChild.animate(
    { translate: ['0 0', '0 -26px', '0 0', '0 -9px', '0 0'] },
    { duration: 620, delay, easing: 'ease-in-out' }
  );
}

/** The cat looks up, for example as a new book lands. */
function perkCat() {
  if (!reducedMotionQuery.matches) {
    catHead.animate(
      { transform: ['none', 'translateY(-5px) rotate(-3deg)', 'none'] },
      { duration: 700, delay: 150, easing: 'ease-in-out' }
    );
  }
}

/**
 * Puts the newest bookmarks that fit on the shelf, in the chosen sort order:
 * A to Z reads left to right, and otherwise the first in the list stands
 * nearest the cat. Books hidden by the search or filter stay in the row but sink behind the panel.
 */
function renderShelf(visible, hues) {
  const visibleIds = new Set(visible.map((bookmark) => bookmark.id));
  const newestFirst = [...bookmarks].sort(SORTS.newest);

  const shown = [];
  let space = shelfBooks.clientWidth - LEAN_SPACE;
  for (const bookmark of newestFirst) {
    let book = bookCache.get(bookmark.id);
    if (!book) {
      book = createBook(bookmark);
      bookCache.set(bookmark.id, book);
    }
    space -= parseInt(book.style.width, 10) + BOOK_GAP;
    if (space < 0) {
      break; // the shelf is full
    }
    book.title = bookmark.title;
    book.dataset.hue = hues.get(bookmark.category);
    book.firstChild.textContent = getInitial(bookmark.title);
    book.classList.toggle('is-sunk', !visibleIds.has(bookmark.id));
    shown.push(bookmark);
  }

  const leftToRight = { newest: SORTS.oldest, oldest: SORTS.newest, title: SORTS.title }[sortOrder];
  const books = shown.sort(leftToRight).map((bookmark) => bookCache.get(bookmark.id));
  replaceItems(shelfBooks, books, BOOK_MOTION);
}

/** Refreshes the filter dropdown and the category suggestions in the add form. */
function renderCategoryOptions() {
  const categories = getCategories();

  // If the selected category no longer has any bookmarks, go back to "All categories"
  if (filters.category && !categories.includes(filters.category)) {
    filters.category = '';
  }

  const allOption = new Option('All categories', '');
  const categoryOptions = categories.map((category) => new Option(category, category));
  categoryFilter.replaceChildren(allOption, ...categoryOptions);
  categoryFilter.value = filters.category;

  categoryList.replaceChildren(...categories.map((category) => new Option(category)));
}

/** Shows how many bookmarks are visible, for example "Showing 3 of 10". */
function renderCount(visibleCount) {
  const total = bookmarks.length;
  if (total === 0) {
    resultCount.textContent = '';
  } else if (visibleCount === total) {
    resultCount.textContent = countBookmarks(total);
  } else {
    resultCount.textContent = `Showing ${visibleCount.toLocaleString()} of ${total.toLocaleString()}`;
  }

  // "Clear filters" appears only while a search or filter is active
  clearFiltersButton.hidden = !isFiltering();
}

/** Redraws everything from the current state. Called after every change. */
function render() {
  renderCategoryOptions(); // first, because it may reset filters.category
  pruneCaches();
  const visible = getVisibleBookmarks();
  const hues = getCategoryHues();
  rememberHues(hues);
  renderBookmarks(visible, hues);
  renderShelf(visible, hues);
  renderCount(visible.length);
}

/* --------------------------------------------------------------------------
   Form validation
   Each field has a rule that returns an error message, or '' when the value
   is fine. Errors appear under a field once the user has left it (or tried
   to submit), then update live as they type. The Add button is always
   enabled: a disabled button can't be reached with the keyboard and gives
   no reason, so instead pressing it shows every error and focuses the first.
   -------------------------------------------------------------------------- */

const TITLE_MIN_LENGTH = 2;

/** The rules for one form's fields, in the order they appear. Add and Edit share them. */
function createValidators(title, url, category) {
  const getError = (input) => document.getElementById(input.getAttribute('aria-describedby'));
  return [
    {
      input: title,
      error: getError(title),
      validate(value) {
        const text = value.trim();
        if (!text) return 'Please enter a title.';
        if (text.length < TITLE_MIN_LENGTH) {
          return `Title must be at least ${TITLE_MIN_LENGTH} characters.`;
        }
        return '';
      },
    },
    {
      input: url,
      error: getError(url),
      validate(value) {
        if (!value.trim()) return 'Please enter a URL.';
        if (!isValidUrl(normalizeUrl(value))) {
          return 'Please enter a valid URL, such as https://example.com.';
        }
        return '';
      },
    },
    {
      input: category,
      error: getError(category),
      validate(value) {
        return value.trim() ? '' : 'Please enter a category.';
      },
    },
  ];
}

const validators = createValidators(titleInput, urlInput, categoryInput);
const editValidators = createValidators(editTitle, editUrl, editCategory);

// Fields the user has left at least once. Errors are only shown for these,
// so the form doesn't greet a new user with a wall of red.
const touchedFields = new Set();

/** Shows or clears one field's inline error. Returns true if the field is valid. */
function showFieldError(validator) {
  const message = validator.validate(validator.input.value);
  validator.error.textContent = message;
  if (message) {
    validator.input.setAttribute('aria-invalid', 'true');
  } else {
    validator.input.removeAttribute('aria-invalid');
  }
  return !message;
}

/**
 * Checks every field of a form, shows all errors at once, and moves focus to
 * the first problem so keyboard and screen reader users land right on it.
 * Returns true if the whole form is valid.
 */
function validateForm(formValidators) {
  formValidators.forEach((v) => touchedFields.add(v.input));
  const results = formValidators.map(showFieldError);
  const firstInvalid = formValidators[results.indexOf(false)];
  if (firstInvalid) {
    firstInvalid.input.focus();
  }
  return !firstInvalid;
}

/** Clears a form's inline errors and touched markers, for example after a successful add. */
function resetValidation(formValidators) {
  formValidators.forEach((v) => {
    touchedFields.delete(v.input);
    v.error.textContent = '';
    v.input.removeAttribute('aria-invalid');
  });
}

/** Shows a message that isn't about one field, such as storage being full. */
function showFormError(message) {
  formError.textContent = message;
  formError.hidden = false;
}

function clearFormError() {
  formError.hidden = true;
  formError.textContent = '';
}

/* --------------------------------------------------------------------------
   Event handlers
   -------------------------------------------------------------------------- */

/**
 * Validates the form, then adds and saves the new bookmark. If the page is
 * already saved, it warns first; "Add anyway" calls this with allowDuplicate.
 */
function handleAddBookmark(event, { allowDuplicate = false } = {}) {
  event.preventDefault(); // stop the browser from reloading the page
  clearFormError();
  if (!validateForm(validators)) {
    return;
  }

  const title = titleInput.value.trim();
  const url = normalizeUrl(urlInput.value);
  const category = normalizeCategory(categoryInput.value);

  const duplicate = findDuplicate(url);
  if (duplicate && !allowDuplicate) {
    showDuplicateWarning(duplicate);
    duplicateShow.focus();
    return;
  }

  bookmarks.push({ id: generateId(), title, url, category, createdAt: Date.now() });

  if (!saveBookmarks()) {
    bookmarks.pop(); // undo, so the page never shows a bookmark that wasn't saved
    showFormError(SAVE_ERROR);
    return;
  }

  form.reset();
  resetValidation(validators);
  hideDuplicateWarning();
  titleInput.focus(); // ready for the next bookmark
  render();
  perkCat();
}

/* --- Duplicate warning --- */

// The saved bookmark the warning is about, or null while it's hidden
let duplicateId = null;

/** Says where the page is already saved, and makes that book hop on the shelf. */
function showDuplicateWarning(duplicate) {
  const message = `You already saved this page as \u201c${duplicate.title}\u201d in ${duplicate.category}.`;
  if (duplicateId !== duplicate.id) {
    announce(message);
  }
  duplicateId = duplicate.id;
  duplicateText.textContent = message;
  duplicateWarning.dataset.hue = getCategoryHues().get(duplicate.category);
  duplicateWarning.hidden = false;
  hopBook(duplicate.id);
}

function hideDuplicateWarning() {
  duplicateId = null;
  duplicateWarning.hidden = true;
}

/** After the URL is typed or pasted: warn early, before the rest is filled in. */
function handleUrlChange() {
  const url = normalizeUrl(urlInput.value);
  const duplicate = urlInput.value.trim() && isValidUrl(url) && findDuplicate(url);
  if (duplicate) {
    showDuplicateWarning(duplicate);
  }
}

/* --- Messages at the bottom of the screen --- */

/** Has screen readers read out a message. */
function announce(message) {
  // Emptied first, so the same message twice in a row is still read out
  announcer.textContent = '';
  setTimeout(() => {
    announcer.textContent = message;
  }, 50);
}

const TOAST_MS = 6000; // must match the toast-timer animation in style.css

let toastTimer;
let toastRemaining = 0; // milliseconds left when the countdown was last started
let toastStartedAt = 0;
let onToastAction = null;

/**
 * Shows a message for a few seconds, with an optional action such as Undo.
 * hue colors the little book next to the text.
 */
function showToast(message, { action = '', onAction = null, hue = '' } = {}) {
  toastText.textContent = message;
  toastAction.textContent = action;
  toastAction.hidden = !action;
  onToastAction = onAction;
  deletedItems = []; // a new message replaces the old one, and its Undo
  toast.dataset.hue = hue;

  // Hiding and re-showing restarts the entrance and the ribbon's countdown.
  // Reading offsetWidth makes the browser notice the hidden state in between.
  toast.hidden = true;
  void toast.offsetWidth;
  toast.hidden = false;

  toastRemaining = TOAST_MS;
  toastStartedAt = 0;
  toast.classList.remove('is-held');
  updateToastHold();
  announce(action ? `${message} ${action} is available.` : message);
}

function hideToast() {
  clearTimeout(toastTimer);
  toast.hidden = true;
  onToastAction = null;
  deletedItems = []; // too late to undo
}

/**
 * Runs the countdown, but holds it while the pointer or keyboard focus is on
 * the message, so nobody has to race the clock.
 */
function updateToastHold() {
  if (toast.hidden) {
    return;
  }
  const held = toast.matches(':hover, :focus-within');
  if (held && !toast.classList.contains('is-held')) {
    toastRemaining -= toastStartedAt ? performance.now() - toastStartedAt : 0;
  }
  toast.classList.toggle('is-held', held);
  clearTimeout(toastTimer);
  toastStartedAt = 0;
  if (!held) {
    toastStartedAt = performance.now();
    toastTimer = setTimeout(hideToast, Math.max(toastRemaining, 1000));
  }
}

function handleToastAction() {
  const action = onToastAction;
  if (action) {
    action();
  }
}

/* --- Export and import --- */

/** Downloads every bookmark as a JSON file, while a wave runs along the shelf. */
function handleExport() {
  if (bookmarks.length === 0) {
    showToast('There is nothing to export yet. Add a bookmark first.');
    return;
  }
  const now = new Date();
  const backup = { app: 'bookmark-manager', version: 1, exportedAt: now.toISOString(), bookmarks };
  const file = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });

  // A link with "download" is how a page saves a file it made itself.
  // The date in the name is the user's own, not UTC: "2026-12-24".
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `bookmarks-${day}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000); // free the memory once it's saved

  [...shelfBooks.children].forEach((book, index) => hopBook(book.dataset.id, index * 45));
  showToast(`Exported ${countBookmarks(bookmarks.length)} to ${link.download}.`);
}

/** "1 bookmark", "2 bookmarks", "1,000 bookmarks" */
function countBookmarks(count) {
  return `${count.toLocaleString()} bookmark${count === 1 ? '' : 's'}`;
}

/**
 * Reads the bookmarks out of a backup file's text. Accepts this app's export
 * or a plain list. Returns null if it's neither. Entries that couldn't be
 * added by hand (no title, unsafe address) are left out.
 */
function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(data) ? data : data && data.bookmarks;
  if (!Array.isArray(list)) {
    return null;
  }
  const usable = list
    .filter((item) => isBookmark(item) && item.title.trim() && item.category.trim())
    .map((item) => ({
      id: item.id || generateId(),
      title: item.title.trim().slice(0, titleInput.maxLength),
      url: item.url,
      category: item.category.trim().slice(0, categoryInput.maxLength),
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
    }));
  return { usable, unusable: list.length - usable.length };
}

/**
 * Adds the bookmarks from the chosen file to the ones already here. Nothing
 * is replaced: pages that are already saved are skipped.
 */
async function handleImport() {
  const [file] = importInput.files;
  if (!file) {
    return;
  }
  let backup = null;
  try {
    backup = parseBackup(await file.text());
  } catch (error) {
    console.warn('Could not read the chosen file.', error);
  }
  importInput.value = ''; // so choosing the same file again still counts as a change
  if (!backup) {
    showToast('That file is not a bookmarks backup. Choose a .json file exported from this app.');
    return;
  }

  const knownIds = new Set(bookmarks.map((bookmark) => bookmark.id));
  const knownUrls = new Set(bookmarks.map((bookmark) => getUrlKey(bookmark.url)));
  const previous = bookmarks;
  const added = [];
  for (const item of backup.usable) {
    // knownUrls isn't added to here: copies inside the file were kept on purpose
    if (knownIds.has(item.id) || knownUrls.has(getUrlKey(item.url))) {
      continue;
    }
    knownIds.add(item.id);
    item.category = normalizeCategory(item.category, [...previous, ...added]);
    added.push(item);
  }

  const notes = [];
  const alreadySaved = backup.usable.length - added.length;
  if (alreadySaved) notes.push(`${alreadySaved.toLocaleString()} already saved`);
  if (backup.unusable) notes.push(`${backup.unusable.toLocaleString()} not usable`);
  const skipped = notes.length ? ` Skipped: ${notes.join(', ')}.` : '';

  if (added.length === 0) {
    showToast(`No new bookmarks in that file.${skipped}`);
    return;
  }

  bookmarks = [...previous, ...added];
  if (!saveBookmarks()) {
    bookmarks = previous;
    showToast(SAVE_ERROR);
    return;
  }
  render();
  perkCat();
  showToast(`Imported ${countBookmarks(added.length)}.${skipped}`, {
    action: 'Undo',
    onAction: () => undoImport(added),
  });
}

/** Takes the just-imported bookmarks out again. */
function undoImport(added) {
  const addedIds = new Set(added.map((bookmark) => bookmark.id));
  const previous = bookmarks;
  bookmarks = bookmarks.filter((bookmark) => !addedIds.has(bookmark.id));
  if (!saveBookmarks()) {
    bookmarks = previous;
    showToast(SAVE_ERROR);
    return;
  }
  hideToast();
  render();
  announce('Import undone.');
  (bookmarks.length ? importButton : emptyImportButton).focus();
}

/* --- Editing --- */

let editingId = null;          // the bookmark in the edit window
let confirmedDuplicate = null; // a duplicate URL the user was already warned about

/** Shows a message inside the edit window. */
function showEditMessage(message) {
  editMessage.textContent = message;
  editMessage.hidden = !message;
}

/** Opens the edit window, filled in with one bookmark. */
function openEditDialog(id) {
  const bookmark = bookmarks.find((item) => item.id === id);
  if (!bookmark) {
    return;
  }
  editingId = id;
  editTitle.value = bookmark.title;
  editUrl.value = bookmark.url;
  editCategory.value = bookmark.category;
  resetValidation(editValidators);
  clearEditWarning();
  updateEditPreview();
  editDialog.showModal(); // also moves focus to the first field
}

function clearEditWarning() {
  confirmedDuplicate = null;
  editSave.textContent = 'Save changes';
  showEditMessage('');
}

/** What the bookmark would become with what's typed in the edit window now. */
function getEditedBookmark(bookmark) {
  const others = bookmarks.filter((item) => item.id !== bookmark.id);
  return {
    ...bookmark,
    title: editTitle.value.trim(),
    category: normalizeCategory(editCategory.value, others),
  };
}

/** Repaints the book on the left page as the user types: its title and category color. */
function updateEditPreview() {
  const bookmark = bookmarks.find((item) => item.id === editingId);
  if (!bookmark) {
    return;
  }
  const edited = getEditedBookmark(bookmark);
  const list = bookmarks.map((item) => (item === bookmark ? edited : item));
  editPreview.dataset.hue = getCategoryHues(list).get(edited.category);
  editPreviewTitle.textContent = edited.title;
}

/** Checks and saves the edit, then the book hops on the shelf. */
function handleEditSubmit(event) {
  event.preventDefault();
  if (!validateForm(editValidators)) {
    return;
  }
  const index = bookmarks.findIndex((item) => item.id === editingId);
  if (index === -1) {
    showEditMessage('This bookmark was deleted in another tab. Close this window and add it again to keep it.');
    return;
  }

  const original = bookmarks[index];
  const url = normalizeUrl(editUrl.value);
  // Warn once if the new address is already saved; saving again accepts it
  const duplicate = getUrlKey(url) !== getUrlKey(original.url) && findDuplicate(url, original.id);
  if (duplicate && confirmedDuplicate !== url) {
    confirmedDuplicate = url;
    showEditMessage(`You already saved this page as \u201c${duplicate.title}\u201d in ${duplicate.category}.`);
    editSave.textContent = 'Save anyway';
    return;
  }

  const previous = bookmarks;
  bookmarks = bookmarks.with(index, { ...getEditedBookmark(original), url });
  if (!saveBookmarks()) {
    bookmarks = previous;
    showEditMessage(SAVE_ERROR);
    return;
  }
  render();
  editDialog.close();
  hopBook(original.id, 120);
  announce('Changes saved.');

  // The card's buttons were rebuilt, so put focus back on the new Edit button.
  // The card may be hidden now, if it no longer matches the filter.
  const { item } = cardCache.get(original.id) || {};
  if (item && item.isConnected) {
    item.querySelector('.btn-edit').focus();
  } else {
    document.getElementById('list-heading').focus();
  }
}

/* --- Form fields --- */

/** As the user types: update the error if the field was already left once. */
function handleFieldInput(validator) {
  if (touchedFields.has(validator.input)) {
    showFieldError(validator);
  }
}

/** When the user leaves a field: mark it touched and show its error, if any. */
function handleFieldBlur(validator) {
  touchedFields.add(validator.input);
  showFieldError(validator);
}

/**
 * Handles clicks anywhere in the grid. One listener covers every category
 * chip, Edit and Delete button, including those on cards added later.
 */
function handleListClick(event) {
  const chip = event.target.closest('.chip');
  if (chip) {
    handleChipClick(chip);
    return;
  }

  const editButton = event.target.closest('.btn-edit');
  if (editButton) {
    openEditDialog(editButton.dataset.id);
    return;
  }

  const button = event.target.closest('.btn-delete');
  if (!button) {
    return;
  }

  // Delete straight away, without asking: the message offers Undo
  const index = bookmarks.findIndex((item) => item.id === button.dataset.id);
  if (index === -1) {
    return;
  }
  const bookmark = bookmarks[index];
  const hue = getCategoryHues().get(bookmark.category);

  // Remember where the card was, so focus can stay in the same spot afterwards
  const deleteButtons = [...bookmarkList.querySelectorAll('.btn-delete')];
  const position = deleteButtons.indexOf(button);

  const previous = bookmarks;
  bookmarks = bookmarks.filter((item) => item.id !== bookmark.id);

  if (!saveBookmarks()) {
    bookmarks = previous; // keep the page in step with what is actually saved
    showToast(SAVE_ERROR);
    return;
  }
  if (duplicateId === bookmark.id) {
    hideDuplicateWarning(); // it's not a duplicate any more
  }
  render();
  restoreFocusAfterDelete(position);

  // Deletes made while the message is still showing are undone together
  const items = [...deletedItems, { bookmark, index }];
  const message =
    items.length === 1
      ? `Deleted \u201c${bookmark.title}\u201d.`
      : `Deleted ${countBookmarks(items.length)}.`;
  showToast(message, { action: 'Undo', onAction: undoDelete, hue });
  deletedItems = items; // after showToast(), which empties it
}

// Bookmarks that can still be brought back with Undo, and where they were
let deletedItems = [];

/** Puts the deleted bookmarks back where they were; their books drop onto the shelf again. */
function undoDelete() {
  const restored = [...bookmarks];
  // Last deleted first, so each saved position is right again when it's used
  for (const { bookmark, index } of [...deletedItems].reverse()) {
    if (!restored.some((item) => item.id === bookmark.id)) {
      restored.splice(index, 0, bookmark);
    }
  }
  const firstId = deletedItems[0].bookmark.id;
  const message = `Restored ${countBookmarks(deletedItems.length)}.`;

  const previous = bookmarks;
  bookmarks = restored;
  if (!saveBookmarks()) {
    bookmarks = previous;
    // Leave the message up, so Undo can be tried again
    announce(SAVE_ERROR);
    toastText.textContent = SAVE_ERROR;
    return;
  }
  hideToast();
  render();
  perkCat();
  announce(message);

  const { item } = cardCache.get(firstId);
  (item.isConnected ? item.querySelector('.card-title a') : searchInput).focus();
}

/** Pointing at a card, or tabbing into it, lifts its book on the shelf. */
function handleCardHighlight(event) {
  const card = event.target.closest('li');
  const id = card && card.querySelector('.btn-delete').dataset.id;
  bookCache.forEach((book, bookId) => book.classList.toggle('is-lifted', bookId === id));
}

function clearCardHighlight() {
  bookCache.forEach((book) => book.classList.remove('is-lifted'));
}

/** Scrolls to a bookmark's card and outlines it for a moment. */
function showCard(id) {
  const { item } = cardCache.get(id) || {};
  if (!item || !item.isConnected) {
    return;
  }
  item.scrollIntoView({
    behavior: reducedMotionQuery.matches ? 'auto' : 'smooth',
    block: 'center',
  });
  const card = item.firstChild;
  card.classList.add('is-found');
  setTimeout(() => card.classList.remove('is-found'), 1600);
}

/**
 * Clicking a book shows its card. This is an extra for mouse and touch;
 * keyboard users go straight to the cards.
 */
function handleBookClick(event) {
  const book = event.target.closest('.book');
  if (book) {
    showCard(book.dataset.id);
  }
}

/** The duplicate warning's "Show it": go to the bookmark that's already saved. */
function handleDuplicateShow() {
  const id = duplicateId;
  const { item } = cardCache.get(id) || {};
  if (!item || !item.isConnected) {
    resetFilters(); // the search or filter is hiding it
  }
  showCard(id);
  hopBook(id);
  // preventScroll: showCard() is already scrolling there smoothly
  cardCache.get(id)?.item.querySelector('.card-title a').focus({ preventScroll: true });
}

/**
 * The deleted card took its focused Delete button with it, which would drop
 * keyboard focus back to the top of the page. Instead, focus the card that
 * moved into its place (or the one before it if the last card was deleted),
 * or the list heading when no cards are left.
 */
function restoreFocusAfterDelete(position) {
  const remaining = bookmarkList.querySelectorAll('.btn-delete');
  if (remaining.length > 0) {
    remaining[Math.min(position, remaining.length - 1)].focus();
  } else {
    document.getElementById('list-heading').focus();
  }
}

/**
 * A category chip: show only that category, or all of them if it's already
 * the active filter. The cards are rearranged, so focus goes back to the same
 * card's chip (if it's still shown) instead of falling to the top of the page.
 */
function handleChipClick(chip) {
  const category = chip.dataset.category;
  const card = chip.closest('li');
  const bookmarkId = card.querySelector('.btn-delete').dataset.id;

  filters.category = filters.category === category ? '' : category;
  render();

  const sameCard = bookmarkList.querySelector(`.btn-delete[data-id="${CSS.escape(bookmarkId)}"]`);
  if (sameCard) {
    sameCard.closest('li').querySelector('.chip').focus();
  }
}

/**
 * Both "Clear filters" buttons: empty the search and show every category.
 * The button that was pressed disappears, so focus moves to the search box.
 */
function handleClearFilters() {
  resetFilters();
  searchInput.focus();
}

function resetFilters() {
  filters.search = '';
  filters.category = '';
  searchInput.value = '';
  render();
}

/**
 * Keyboard shortcuts: "/" jumps to the search box, and Ctrl+Z (Cmd+Z) undoes a
 * delete while its message is showing. Both are ignored while typing in a
 * field, where they do their normal job, and while the edit window is open.
 */
function handleShortcut(event) {
  const active = document.activeElement;
  const isTyping = active && (active.matches('input, textarea, select') || active.isContentEditable);
  if (isTyping || editDialog.open || event.altKey) {
    return;
  }
  const withCtrl = event.ctrlKey || event.metaKey;

  if (event.key === '/' && !withCtrl) {
    event.preventDefault(); // don't type the "/" into the search box
    searchInput.focus();
  } else if (event.key === 'z' && withCtrl && deletedItems.length > 0) {
    event.preventDefault();
    undoDelete();
  }
}

/** Puts the list and the shelf in a new order, and remembers the choice. */
function handleSortChange() {
  sortOrder = sortSelect.value;
  try {
    localStorage.setItem(SORT_KEY, sortOrder);
  } catch (error) {
    console.warn('Could not save the sort order.', error);
  }
  render();
}

/** Updates the results on every keystroke in the search box. */
function handleSearch() {
  filters.search = searchInput.value;
  render();
}

/** Updates the results when a different category is chosen. */
function handleFilterChange() {
  filters.category = categoryFilter.value;
  render();
}

/**
 * Fires when ANOTHER tab changes localStorage (never for this tab's own saves).
 * Reloading the list keeps every open tab in step, so a save in one tab can't
 * overwrite bookmarks added in another; a theme switch in one tab switches
 * them all. key is null when storage was cleared.
 */
function handleStorageChange(event) {
  if (event.key === STORAGE_KEY || event.key === null) {
    bookmarks = loadBookmarks();
    loadHues();
    if (duplicateId && !bookmarks.some((bookmark) => bookmark.id === duplicateId)) {
      hideDuplicateWarning();
    }
    render();
  }
  if (event.key === THEME_KEY || event.key === null) {
    applyTheme(getPreferredTheme(), { fade: true });
  }
  if (event.key === MOTION_KEY || event.key === null) {
    applyMotionPaused(getSavedMotionPaused());
  }
}

/** The empty state's button: jump to the form so the user can start typing. */
function handleEmptyAddClick() {
  titleInput.focus(); // the browser scrolls the field into view
}

/* --------------------------------------------------------------------------
   Start-up
   -------------------------------------------------------------------------- */

function init() {
  // The <head> script already set the theme; this syncs the toggle's
  // label with it (no fade on page load)
  applyTheme(getCurrentTheme());
  themeToggle.addEventListener('click', handleThemeToggle);
  systemDarkQuery.addEventListener('change', handleSystemThemeChange);

  applyMotionPaused(getSavedMotionPaused());
  motionToggle.addEventListener('click', handleMotionToggle);
  watchSceneVisibility();
  document.addEventListener('pointermove', handleCatLook, { passive: true });

  bookmarks = loadBookmarks();
  loadHues();

  sortOrder = getSavedSort();
  sortSelect.value = sortOrder;
  sortSelect.addEventListener('change', handleSortChange);

  form.addEventListener('submit', handleAddBookmark);
  urlInput.addEventListener('input', hideDuplicateWarning);
  urlInput.addEventListener('change', handleUrlChange);
  duplicateShow.addEventListener('click', handleDuplicateShow);
  duplicateAdd.addEventListener('click', (event) => handleAddBookmark(event, { allowDuplicate: true }));

  exportButton.addEventListener('click', handleExport);
  importButton.addEventListener('click', () => importInput.click());
  emptyImportButton.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', handleImport);

  editForm.addEventListener('submit', handleEditSubmit);
  editForm.addEventListener('input', updateEditPreview);
  editUrl.addEventListener('input', clearEditWarning);
  editCancel.addEventListener('click', () => editDialog.close());

  toastAction.addEventListener('click', handleToastAction);
  toastClose.addEventListener('click', hideToast);
  toast.addEventListener('pointerenter', updateToastHold);
  toast.addEventListener('pointerleave', updateToastHold);
  toast.addEventListener('focusin', updateToastHold);
  // Wait a moment: during focusout the browser hasn't moved the focus yet
  toast.addEventListener('focusout', () => setTimeout(updateToastHold));

  [...validators, ...editValidators].forEach((validator) => {
    validator.input.addEventListener('input', () => handleFieldInput(validator));
    validator.input.addEventListener('blur', () => handleFieldBlur(validator));
  });
  bookmarkList.addEventListener('click', handleListClick);
  bookmarkList.addEventListener('pointerover', handleCardHighlight);
  bookmarkList.addEventListener('pointerleave', clearCardHighlight);
  bookmarkList.addEventListener('focusin', handleCardHighlight);
  bookmarkList.addEventListener('focusout', clearCardHighlight);
  shelfBooks.addEventListener('click', handleBookClick);
  window.addEventListener('resize', render); // a wider shelf fits more books
  emptyAddButton.addEventListener('click', handleEmptyAddClick);
  searchInput.addEventListener('input', handleSearch);
  categoryFilter.addEventListener('change', handleFilterChange);
  clearFiltersButton.addEventListener('click', handleClearFilters);
  noResultsClear.addEventListener('click', handleClearFilters);
  document.addEventListener('keydown', handleShortcut);
  window.addEventListener('storage', handleStorageChange);

  render();
}

init();
