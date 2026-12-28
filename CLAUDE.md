# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A personal bookmark manager: a front-end-only single-page app written in plain HTML, CSS, and vanilla JavaScript.

## Structure

All code lives in three files:

- `index.html`: the page markup
- `style.css`: all styles
- `app.js`: all application logic

Keep it that way. Don't split code into extra files or modules unless the user asks.

## Rules

- Use vanilla JavaScript only. No frameworks, libraries, build tools, bundlers, package managers, or transpilers, and no `package.json`.
- Use semantic HTML5 elements (`<header>`, `<main>`, `<nav>`, `<section>`, `<article>`, `<form>`, `<button>`, and so on) rather than generic `<div>`s where a semantic element fits.
- Persist all data in `localStorage`. There is no backend.
- Write clear comments that explain what the code does and why.
- After every change, run the app in a browser and confirm the change works.

## Running

Open `index.html` directly in a browser. No server or build step is needed.

## Testing

Run `node --test` (Node.js 20 or later). `tests/app.test.js` loads the real `app.js` with a stand-in page, using only what Node includes. It doesn't check rendering, so still look at changes in a browser. There is no linter.
