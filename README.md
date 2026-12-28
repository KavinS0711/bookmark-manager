# Bookmark Manager

Save, organise and find your links on a living bookshelf. Every bookmark becomes a book, and everything stays in your browser.

![The bookmark manager: a row of colored books and a cat under a morning sky, above the bookmark cards](docs/screenshot.png)

## Features

**Bookmarks**

- Add, edit and delete bookmarks, grouped by category
- Undo a delete with the button or `Ctrl+Z` while its message is showing
- Search by title, URL or category (press `/` to jump to search) and filter by category
- Sort by newest, oldest or A to Z
- Drag cards or books into your own custom order, or move them with the arrow keys or the grip's menu
- Reload without losing your search or category filter
- Get a warning when a page is already saved, with the choice to add it anyway
- Export everything to a JSON file, and import it back without creating copies
- Clear error messages when something in the form needs fixing
- Get a warning before leaving the page with something typed but not saved

**The bookshelf**

- Each category gets its own color, shared by its books, card ribbons and labels
- New books drop onto the shelf, and books that don't match your search sink out of sight
- Point at a card to lift its book, or click a book to jump to its card
- Books hop into their new order when you sort, tip off the shelf when you delete, and drop back when you undo
- Editing opens a book, with a live preview of its spine as you type
- The shelf shows your newest bookmarks, as many as fit your screen, in the same order as the cards

**The scenery**

- Light and dark themes that follow your system until you choose one: the sun sets and the moon rises when you switch
- Drifting clouds, twinkling stars, and a cat that watches your pointer by day and sleeps at night
- A pause button for the background motion, which remembers your choice

**Accessibility**

- Built for keyboard and screen reader use
- Follows your system's reduced-motion setting

## Built with

Plain HTML, CSS and JavaScript, with no frameworks, libraries or build step. All the artwork is drawn in SVG and CSS, so the app makes no network requests. Bookmarks are saved in `localStorage`. Developed with Claude Code.

## Run it

Download the repository and open `index.html` in a browser.

## Test it

With Node.js 20 or later, run `node --test`. There is nothing to install. The tests cover unsafe links, duplicates, damaged data, backups, undo, search and sorting.

---

Started from a [NextWork](https://nextwork.ai/projects/be382513-80e8-451b-b4ed-56b8b41c3fe2) guided project.
