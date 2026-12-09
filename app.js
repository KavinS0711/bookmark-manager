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

/** Builds the card for one bookmark. */
function createBookmarkCard(bookmark) {
  const item = document.createElement('li');

  const card = document.createElement('article');
  card.className = 'bookmark-card';

  // --- Top: monogram, then title link and short URL ---
  const top = document.createElement('div');
  top.className = 'card-top';

  // First letter of the title. [...title] splits by character, so a title
  // starting with an emoji keeps the whole emoji. Decoration only.
  const monogram = document.createElement('span');
  monogram.className = 'monogram';
  monogram.setAttribute('aria-hidden', 'true');
  monogram.textContent = ([...bookmark.title][0] || '?').toUpperCase();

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
  top.append(monogram, meta);

  // --- Footer: category chip and delete button ---
  const footer = document.createElement('footer');
  footer.className = 'card-footer';

  // Pressing the chip shows only this category (pressing again shows all).
  // aria-pressed tells screen readers whether that filter is on.
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.dataset.category = bookmark.category;
  chip.textContent = bookmark.category;
  chip.setAttribute('aria-label', `Filter by category: ${bookmark.category}`);
  chip.setAttribute('aria-pressed', String(filters.category === bookmark.category));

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

/**
 * Redraws the bookmark grid. Shows the welcoming empty state when nothing has
 * been saved yet, or a short "no matches" message when the search or filter
 * hides every bookmark.
 */
function renderBookmarks(visible) {
  bookmarkList.replaceChildren(...visible.map(createBookmarkCard));

  emptyState.hidden = bookmarks.length > 0;
  noResults.hidden = bookmarks.length === 0 || visible.length > 0;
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
  const visible = getVisibleBookmarks();
  renderBookmarks(visible);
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
 * the active filter. The cards are redrawn, so focus goes back to the same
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

  bookmarks = loadBookmarks();

  form.addEventListener('submit', handleAddBookmark);
  validators.forEach((validator) => {
    validator.input.addEventListener('input', () => handleFieldInput(validator));
    validator.input.addEventListener('blur', () => handleFieldBlur(validator));
  });
  bookmarkList.addEventListener('click', handleListClick);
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
