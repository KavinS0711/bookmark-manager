/* Tests for app.js. Run them with:  node --test
   (Node.js 20 or later. Nothing to install.)

   app.js is written for a browser, so each test loads the real, unchanged file
   into a sandbox with a stand-in page. The stand-in remembers simple things
   such as input values, but doesn't draw anything: render() is switched off,
   and how the page looks still needs checking in a browser. */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

/** A stand-in for a page element. */
function createElement() {
  const attributes = new Map();
  const classes = new Set();
  return {
    value: '', textContent: '', hidden: false, files: [], children: [], dataset: {}, style: {},
    maxLength: 200,
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, on = !classes.has(name)) => (on ? classes.add(name) : classes.delete(name)),
    },
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, String(value)),
    removeAttribute: (name) => attributes.delete(name),
    addEventListener() {}, focus() {}, reset() {}, close() {},
    matches: () => false,
    querySelector: () => createElement(),
    querySelectorAll: () => [],
  };
}

/** Loads a fresh copy of the app. Pass `saved` to fill localStorage first. */
function loadApp(saved = {}) {
  const store = new Map(Object.entries(saved));
  const elements = new Map();
  const storage = {
    full: false, // set to true to act like a browser that refuses to save
    getItem: (key) => store.get(key) ?? null,
    setItem(key, value) {
      if (storage.full) throw new Error('QuotaExceededError');
      store.set(key, String(value));
    },
    removeItem: (key) => store.delete(key),
  };
  const getElementById = (id) => {
    if (!elements.has(id)) elements.set(id, createElement());
    return elements.get(id);
  };
  const context = vm.createContext({
    URL, URLSearchParams, Blob, performance,
    console: { log() {}, warn() {}, error() {} }, // the app logs the damage these tests cause
    setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame() {},
    localStorage: storage,
    document: {
      getElementById, querySelector: createElement, querySelectorAll: () => [],
      createElement, createElementNS: createElement, addEventListener() {},
      documentElement: createElement(), body: createElement(),
    },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { hash: '' },
    addEventListener() {},
  });
  context.window = context;

  // Leave out the init() call on the last line: it wires up the real page
  assert.match(source, /\ninit\(\);\s*$/, 'app.js should end by calling init()');
  vm.runInContext(source.replace(/\ninit\(\);\s*$/, '\n'), context, { filename: 'app.js' });
  vm.runInContext('render = perkCat = hopBook = () => {};', context);

  getElementById('category-input').maxLength = 50; // as in index.html

  const run = (code) => vm.runInContext(code, context);
  return {
    element: getElementById,
    storage,
    run,
    call: (name, ...args) => run(name)(...args),
    // Copied through JSON, because objects made in the sandbox never count as deepEqual
    get bookmarks() { return JSON.parse(run('JSON.stringify(bookmarks)')); },
    set bookmarks(list) { run(`bookmarks = ${JSON.stringify(list)}`); },
    get saved() { return JSON.parse(store.get('bookmarks') ?? 'null'); },
    async importText(text) {
      getElementById('import-input').files = [{ text: async () => text }];
      await run('handleImport()');
      return getElementById('toast-text').textContent;
    },
    submit(title, url, category, options) {
      getElementById('title-input').value = title;
      getElementById('url-input').value = url;
      getElementById('category-input').value = category;
      run('handleAddBookmark')({ preventDefault() {} }, options);
    },
  };
}

const mdn = { id: 'a', title: 'MDN', url: 'https://developer.mozilla.org/', category: 'Learning', createdAt: 1 };
const news = { id: 'b', title: 'News', url: 'https://news.example.com/', category: 'Reading', createdAt: 2 };
const ids = (list) => Array.from(list, (item) => item.id);

/* --- Addresses --- */

test('only http and https addresses are safe', () => {
  const app = loadApp();
  for (const url of ['https://example.com', 'http://localhost:3000']) {
    assert.equal(app.call('isSafeUrl', url), true, url);
  }
  for (const url of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>', 'file:///C:/secret.txt', 'hello', '', null]) {
    assert.equal(app.call('isSafeUrl', url), false, String(url));
  }
});

test('a new address needs a real host', () => {
  const app = loadApp();
  for (const url of ['https://example.com', 'http://localhost', 'http://127.0.0.1:8080', 'http://[::1]/']) {
    assert.equal(app.call('isValidUrl', url), true, url);
  }
  for (const url of ['https://hello', 'http://999.1.1.1', 'javascript:alert(1)']) {
    assert.equal(app.call('isValidUrl', url), false, url);
  }
});

test('https:// is added only when there is no scheme', () => {
  const app = loadApp();
  assert.equal(app.call('normalizeUrl', '  example.com '), 'https://example.com');
  assert.equal(app.call('normalizeUrl', 'localhost:3000'), 'https://localhost:3000');
  assert.equal(app.call('normalizeUrl', 'http://example.com'), 'http://example.com');
  // Must stay as it is, so that isValidUrl can refuse it
  assert.equal(app.call('normalizeUrl', 'javascript:alert(1)'), 'javascript:alert(1)');
});

/* --- Duplicates --- */

test('the same page is spotted despite http, www and a slash at the end', () => {
  const app = loadApp();
  app.bookmarks = [{ ...mdn, url: 'https://www.example.com/docs/' }];
  assert.equal(app.call('findDuplicate', 'http://example.com/docs').id, 'a');
  for (const url of ['https://example.com/docs?page=2', 'https://example.com/docs#top',
    'https://example.com/other', 'https://blog.example.com/docs']) {
    assert.equal(app.call('findDuplicate', url), undefined, url);
  }
});

test('a bookmark being edited is not a duplicate of itself', () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  assert.equal(app.call('findDuplicate', mdn.url, 'a'), undefined);
});

/* --- Adding --- */

test('adding saves the bookmark at the front', () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  app.submit(' Example ', 'example.com', ' learning ');
  const [added, ...rest] = app.saved;
  assert.equal(added.title, 'Example');
  assert.equal(added.url, 'https://example.com');
  assert.equal(added.category, 'Learning', 'joins the existing category');
  assert.deepEqual(rest, [mdn]);
});

test('adding refuses missing or unsafe input', () => {
  const app = loadApp();
  app.submit('', 'example.com', 'Work');
  app.submit('Example', 'javascript:alert(1)', 'Work');
  app.submit('Example', 'example.com', '  ');
  assert.deepEqual(app.bookmarks, []);
});

test('a duplicate is added only after "Add anyway"', () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  app.submit('MDN again', mdn.url, 'Learning');
  assert.equal(app.bookmarks.length, 1);
  assert.equal(app.element('duplicate-warning').hidden, false);
  app.submit('MDN again', mdn.url, 'Learning', { allowDuplicate: true });
  assert.equal(app.bookmarks.length, 2);
});

test('nothing is added when the browser refuses to save', () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  app.storage.full = true;
  app.submit('Example', 'example.com', 'Work');
  assert.deepEqual(app.bookmarks, [mdn]);
  assert.match(app.element('form-error').textContent, /could not be saved/);
});

/* --- Loading saved bookmarks --- */

test('damaged storage gives an empty list instead of a crash', () => {
  for (const bookmarks of ['{not json', '{"a":1}', 'null', '42']) {
    assert.equal(loadApp({ bookmarks }).call('loadBookmarks').length, 0, bookmarks);
  }
});

test('damaged and unsafe entries are skipped, the rest are kept', () => {
  const list = [mdn, null, { id: 'x' }, { ...mdn, url: 'javascript:alert(1)' }, news];
  const app = loadApp({ bookmarks: JSON.stringify(list) });
  assert.deepEqual(ids(app.call('loadBookmarks')), ['a', 'b']);
});

/* --- Backups --- */

test('text that is not a backup is refused', () => {
  const app = loadApp();
  for (const text of ['', 'hello', '{"bookmarks": [', '{}', 'null', '{"bookmarks": "none"}']) {
    assert.equal(app.call('parseBackup', text), null, text);
  }
});

test('unusable entries in a backup are counted and long text is cut', () => {
  const app = loadApp();
  const { usable, unusable } = app.call('parseBackup', JSON.stringify([
    { ...mdn, title: 'x'.repeat(500), category: 'y'.repeat(500), createdAt: 'yesterday' },
    { ...mdn, title: '   ' },
    { ...mdn, url: 'javascript:alert(1)' },
  ]));
  assert.equal(usable.length, 1);
  assert.equal(unusable, 2);
  assert.equal(usable[0].title.length, 200);
  assert.equal(usable[0].category.length, 50);
  assert.equal(Number.isFinite(usable[0].createdAt), true);
});

test('importing adds new bookmarks and skips saved ones', async () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  const message = await app.importText(JSON.stringify({ bookmarks: [
    { ...mdn, title: 'Same id', url: 'https://moved.example.com' },
    { ...news, id: 'c', url: 'http://www.developer.mozilla.org' },
    { ...news, category: 'LEARNING' },
    { id: 'broken' },
  ] }));
  assert.deepEqual(app.bookmarks, [mdn, { ...news, category: 'Learning' }]);
  assert.deepEqual(app.saved, app.bookmarks);
  assert.equal(message, 'Imported 1 bookmark. Skipped: 2 already saved, 1 not usable.');
});

test('importing a damaged file changes nothing', async () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  assert.match(await app.importText('{"bookmarks": [{'), /not a bookmarks backup/);
  assert.deepEqual(app.bookmarks, [mdn]);
});

test('importing is undone in full when the browser refuses to save', async () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  app.storage.full = true;
  assert.match(await app.importText(JSON.stringify([news])), /could not be saved/);
  assert.deepEqual(app.bookmarks, [mdn]);
});

test('Undo after an import removes only what was imported', async () => {
  const app = loadApp();
  app.bookmarks = [mdn];
  await app.importText(JSON.stringify([news]));
  app.submit('Added later', 'example.com', 'Work');
  app.run('handleToastAction()');
  assert.deepEqual(app.saved.map((item) => item.title), ['Added later', 'MDN']);
});

/* --- Finding and ordering --- */

test('search ignores capitals and looks in the title, address and category', () => {
  const app = loadApp();
  app.bookmarks = [mdn, news];
  for (const [text, expected] of [['mdn', ['a']], ['NEWS.EXAMPLE', ['b']], ['read', ['b']], ['zzz', []]]) {
    app.run(`filters.search = ${JSON.stringify(text)}`);
    assert.deepEqual(ids(app.call('getVisibleBookmarks')), expected, text);
  }
  app.run("filters.search = 'n'; filters.category = 'Learning'");
  assert.deepEqual(ids(app.call('getVisibleBookmarks')), ['a'], 'search and category together');
});

test('sorting by title puts "Part 2" before "Part 10"', () => {
  const app = loadApp();
  app.bookmarks = ['Part 10', 'part 2', 'Alpha'].map((title, i) => ({ ...mdn, id: String(i), title, createdAt: i }));
  const order = (sort) => {
    app.run(`sortOrder = '${sort}'`);
    return ids(app.call('getVisibleBookmarks')).join('');
  };
  assert.equal(order('title'), '210');
  assert.equal(order('newest'), '210');
  assert.equal(order('oldest'), '012');
  assert.equal(order('custom'), '012');
});

test('moving a bookmark changes only its own place', () => {
  const app = loadApp();
  app.run("sortOrder = 'custom'");
  app.bookmarks = ['a', 'b', 'c', 'd'].map((id) => ({ ...mdn, id }));
  app.call('moveBookmark', 'a', 'c', 'd');
  assert.deepEqual(ids(app.saved), ['b', 'c', 'a', 'd']);
  app.call('moveBookmark', 'd', null, 'b');
  assert.deepEqual(ids(app.saved), ['d', 'b', 'c', 'a']);
});
