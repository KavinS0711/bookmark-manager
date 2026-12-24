/* ==========================================================================
   Bookmark Manager
   Adds, deletes, filters and searches bookmarks, and keeps them in localStorage.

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

/* --------------------------------------------------------------------------
   Storage
   -------------------------------------------------------------------------- */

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
    // Keep only entries that have every field the app relies on
    return saved.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.url === 'string' &&
        typeof item.category === 'string' &&
        isSafeUrl(item.url)
    );
  } catch (error) {
    console.warn('Could not read saved bookmarks, starting with an empty list.', error);
    return [];
  }
}

/**
 * Writes the current bookmark list to localStorage.
 * Returns false if the browser refused (for example, storage is full or disabled).
 */
function saveBookmarks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bookmarks));
    return true;
  } catch (error) {
    console.error('Could not save bookmarks.', error);
    showFormError('Your bookmarks could not be saved. Browser storage may be full or turned off.');
    return false;
  }
}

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
 */
function normalizeCategory(value) {
  const cleaned = value.trim().replace(/\s+/g, ' ');
  const existing = getCategories().find(
    (category) => category.toLowerCase() === cleaned.toLowerCase()
  );
  return existing || cleaned;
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
function getCategories() {
  const unique = new Set(bookmarks.map((bookmark) => bookmark.category));
  return [...unique].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

/**
 * Applies the category filter and the search text together, newest first.
 * Search ignores capitalization and matches either the title or the URL.
 */
function getVisibleBookmarks() {
  const query = filters.search.trim().toLowerCase();

  return bookmarks
    .filter((bookmark) => !filters.category || bookmark.category === filters.category)
    .filter(
      (bookmark) =>
        !query ||
        bookmark.title.toLowerCase().includes(query) ||
        bookmark.url.toLowerCase().includes(query)
    )
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); // || 0 guards entries missing a date
}

/* --------------------------------------------------------------------------
   Rendering
   All bookmark text is set with textContent, never innerHTML, so a title such
   as "<script>" is shown as plain text instead of being run as HTML.
   -------------------------------------------------------------------------- */

/**
 * Builds a line icon like the ones in index.html. pathData is the SVG path.
 * aria-hidden: the button or text next to it already says what it means.
 */
function createIcon(pathData, size) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

// A trash can, for the Delete buttons
const TRASH_ICON = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3';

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

/**
 * Gives every category a color number. A category's name picks its color; if
 * another category already has that one, it takes the next free color. Colors
 * repeat only when there are more than HUE_COUNT categories.
 */
function getCategoryHues() {
  const hues = new Map();
  const taken = new Set();
  // In the order the categories were first used, so a new one never
  // changes the color of an older one
  for (const { category } of bookmarks) {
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
 * glide from their old place to the new one, new items use the `enter`
 * keyframes, and removed items fade out.
 */
function replaceItems(list, items, enter) {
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
      runningMoves.set(item, item.animate(enter.keyframes, {
        duration: enter.duration,
        delay: Math.min(entering * 30, 300),
        easing: EASE_OUT,
        fill: 'backwards',
      }));
      entering += 1;
    } else if (from.left !== to.left || from.top !== to.top) {
      runningMoves.set(item, item.animate(
        { transform: [`translate(${from.left - to.left}px, ${from.top - to.top}px)`, 'none'] },
        { duration: 380, easing: EASE_OUT }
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
      .animate({ opacity: [1, 0], transform: ['none', 'scale(0.92)'] }, { duration: 180, easing: 'ease-out' })
      .finished.finally(() => ghost.remove());
  });
}

/** Builds the card for one bookmark. */
function createBookmarkCard(bookmark) {
  const item = document.createElement('li');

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
  // updateCard() sets aria-pressed.
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.dataset.category = bookmark.category;
  chip.textContent = bookmark.category;
  chip.setAttribute('aria-label', `Filter by category: ${bookmark.category}`);

  // data-id tells the shared click handler which bookmark to delete
  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'btn-delete';
  deleteButton.dataset.id = bookmark.id;
  deleteButton.setAttribute('aria-label', `Delete bookmark ${bookmark.title}`);
  deleteButton.title = 'Delete';
  deleteButton.append(createIcon(TRASH_ICON, 16));

  footer.append(chip, deleteButton);
  card.append(top, footer);
  item.append(card);
  return item;
}

// Cards already built, by bookmark ID. Reusing them is what lets a card glide
// to its new place, and makes searching a long list much faster.
const cardCache = new Map();

/** Returns the bookmark's card, reusing the existing one, with its color and filter state current. */
function getCard(bookmark, hues) {
  // The text a card shows. If another tab changed it, the card is rebuilt.
  const content = JSON.stringify([bookmark.title, bookmark.url, bookmark.category]);
  let cached = cardCache.get(bookmark.id);
  if (!cached || cached.content !== content) {
    cached = { content, item: createBookmarkCard(bookmark) };
    cached.chip = cached.item.querySelector('.chip');
    cardCache.set(bookmark.id, cached);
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

const CARD_ENTER = {
  duration: 450,
  keyframes: { opacity: [0, 1], transform: ['translateY(-18px) scale(0.97)', 'none'] },
};

/**
 * Redraws the bookmark grid. Shows the welcoming empty state when nothing has
 * been saved yet, or a short "no matches" message when the search or filter
 * hides every bookmark.
 */
function renderBookmarks(visible, hues) {
  const items = visible.map((bookmark) => getCard(bookmark, hues));
  if (hasRendered) {
    replaceItems(bookmarkList, items, CARD_ENTER);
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

// A new book drops onto the shelf, lands, and settles
const BOOK_ENTER = {
  duration: 650,
  keyframes: { opacity: [0, 1, 1], transform: ['translateY(-130px) rotate(9deg)', 'translateY(-20px) rotate(2deg)', 'none'] },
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
 * Puts the newest bookmarks that fit on the shelf, oldest on the left. Books
 * hidden by the search or filter stay in the row but sink behind the panel.
 */
function renderShelf(visible, hues) {
  const visibleIds = new Set(visible.map((bookmark) => bookmark.id));
  const newestFirst = [...bookmarks].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const books = [];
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
    books.unshift(book);
  }
  replaceItems(shelfBooks, books, BOOK_ENTER);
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
    resultCount.textContent = `${total} bookmark${total === 1 ? '' : 's'}`;
  } else {
    resultCount.textContent = `Showing ${visibleCount} of ${total}`;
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

/** The rule for each form field, in the order the fields appear. */
const validators = [
  {
    input: titleInput,
    error: document.getElementById('title-error'),
    validate(value) {
      const title = value.trim();
      if (!title) return 'Please enter a title.';
      if (title.length < TITLE_MIN_LENGTH) {
        return `Title must be at least ${TITLE_MIN_LENGTH} characters.`;
      }
      return '';
    },
  },
  {
    input: urlInput,
    error: document.getElementById('url-error'),
    validate(value) {
      if (!value.trim()) return 'Please enter a URL.';
      if (!isValidUrl(normalizeUrl(value))) {
        return 'Please enter a valid URL, such as https://example.com.';
      }
      return '';
    },
  },
  {
    input: categoryInput,
    error: document.getElementById('category-error'),
    validate(value) {
      return value.trim() ? '' : 'Please enter a category.';
    },
  },
];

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

/** Clears every inline error and touched marker, for example after a successful add. */
function resetValidation() {
  touchedFields.clear();
  validators.forEach((v) => {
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

/** Validates the form, then adds and saves the new bookmark. */
function handleAddBookmark(event) {
  event.preventDefault(); // stop the browser from reloading the page
  clearFormError();

  // Check every field, show all errors at once, and move focus to the first
  // problem so keyboard and screen reader users land right on it.
  validators.forEach((v) => touchedFields.add(v.input));
  const results = validators.map(showFieldError);
  const firstInvalid = validators[results.indexOf(false)];
  if (firstInvalid) {
    firstInvalid.input.focus();
    return;
  }

  const title = titleInput.value.trim();
  const url = normalizeUrl(urlInput.value);
  const category = normalizeCategory(categoryInput.value);

  bookmarks.push({ id: generateId(), title, url, category, createdAt: Date.now() });

  if (!saveBookmarks()) {
    bookmarks.pop(); // undo, so the page never shows a bookmark that wasn't saved
    return;
  }

  form.reset();
  resetValidation();
  titleInput.focus(); // ready for the next bookmark
  render();

  // The cat looks up as the new book lands
  if (!reducedMotionQuery.matches) {
    catHead.animate(
      { transform: ['none', 'translateY(-5px) rotate(-3deg)', 'none'] },
      { duration: 700, delay: 150, easing: 'ease-in-out' }
    );
  }
}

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
 * chip and Delete button, including those on cards added later.
 */
function handleListClick(event) {
  const chip = event.target.closest('.chip');
  if (chip) {
    handleChipClick(chip);
    return;
  }

  const button = event.target.closest('.btn-delete');
  if (!button) {
    return;
  }

  // Delete straight away, without asking for confirmation
  const bookmark = bookmarks.find((item) => item.id === button.dataset.id);
  if (!bookmark) {
    return;
  }

  // Remember where the card was, so focus can stay in the same spot afterwards
  const deleteButtons = [...bookmarkList.querySelectorAll('.btn-delete')];
  const position = deleteButtons.indexOf(button);

  const previous = bookmarks;
  bookmarks = bookmarks.filter((item) => item.id !== bookmark.id);

  if (!saveBookmarks()) {
    bookmarks = previous; // keep the page in step with what is actually saved
    return;
  }
  render();
  restoreFocusAfterDelete(position);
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

/**
 * Clicking a book scrolls to its card and outlines it for a moment. This is
 * an extra for mouse and touch; keyboard users go straight to the cards.
 */
function handleBookClick(event) {
  const book = event.target.closest('.book');
  const cached = book && cardCache.get(book.dataset.id);
  if (!cached || !cached.item.isConnected) {
    return;
  }
  cached.item.scrollIntoView({
    behavior: reducedMotionQuery.matches ? 'auto' : 'smooth',
    block: 'center',
  });
  const card = cached.item.firstChild;
  card.classList.add('is-found');
  setTimeout(() => card.classList.remove('is-found'), 1600);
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
  filters.search = '';
  filters.category = '';
  searchInput.value = '';
  render();
  searchInput.focus();
}

/**
 * The "/" shortcut jumps to the search box, as on many sites. It's ignored
 * while typing in a field, or with Ctrl/Cmd/Alt held, so "/" can still be typed.
 */
function handleShortcut(event) {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  const active = document.activeElement;
  const isTyping = active && (active.matches('input, textarea, select') || active.isContentEditable);
  if (isTyping) {
    return;
  }
  event.preventDefault(); // don't type the "/" into the search box
  searchInput.focus();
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

  form.addEventListener('submit', handleAddBookmark);
  validators.forEach((validator) => {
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
