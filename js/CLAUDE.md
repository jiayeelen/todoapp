# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A personal task manager written as one static HTML page in plain HTML, CSS and vanilla JavaScript (ES6 classes). There is no framework, no build step, no package manager and no test suite. Data is kept in `localStorage`. `PLAN.md` is the design doc: it covers the data model, the class responsibilities, key rules and a manual test checklist. Keep it in sync whenever features change.

## Running

To use the app, open `index.html` directly. The scripts are plain `<script>` tags, not ES modules, so they work on `file://`. Keep it that way.

To test with a browser tool, serve the folder over HTTP. In the Claude desktop browser pane, a `file://` page is a static snapshot, so the scripts don't run. `.claude/launch.json` defines a `todo` config that runs:

```powershell
python -m http.server 8123 --bind 127.0.0.1
```

There are no automated tests. To verify a change, run the "Test checklist" in `PLAN.md` from the browser console. The global `app` is the `TodoApp`, and `app.list` is the `TodoList`, for example `app.list.add({title: "x", dueDate: "2026-12-12"})` followed by `app.render()`.

Clear the test data afterwards with:

```js
["items", "categories", "prefs"].forEach(k => localStorage.removeItem("todo-app." + k))
```

Testing gotchas:
- python http.server responses get cached. After editing files, `fetch(path, {cache: "reload"})` each changed file (including `/`), then reload.
- When the browser pane is hidden, the page is a background tab. `<dialog>` `close` events arrive late, and screenshots can be stale. `TodoApp.confirm()` deliberately resolves from the button click, and ignores a `close` event that fires while the dialog is open again.

## Architecture

The scripts in `js/` load in a fixed order (see the end of `index.html`), and each file only uses the files before it:

`model.js` → `store.js` → `list.js` → `dom.js` → `data-io.js` → `reminders.js` → `calendar.js` → `app.js`

- **model.js**:
  - holds the constants `PRIORITIES`, `STATUSES`, `RECURRENCES`, `LABELS` and `LIMITS`, plus the date helpers;
  - due dates are local `"YYYY-MM-DD"` with an optional `"HH:MM"`, and a date with no time means the end of that day;
  - `TodoItem`'s constructor validates every field and is the single place that migrates old data: version 1 `{done: true}` becomes `status: "completed"`.
- **store.js**:
  - `TodoStore` is the only code that touches `localStorage`. It uses the keys `todo-app.items`, `todo-app.categories` and `todo-app.prefs`;
  - reads never throw, and failed writes call `store.onError`;
  - `cleanPrefs` and `cleanCategories` are also used by Restore.
- **list.js**:
  - `TodoList` holds all the rules and saves after every change;
  - `add` and `update` return `{item}` or `{errors: {field: message}}`, and the field names match the dialog's `name`s and `[data-error]` slots;
  - `setStatus(id, "completed")` on a repeating task creates the next copy, once only (the `spawnedNext` flag);
  - `TodoList.SORTS` drives both the sorting and the sort drop-down.
- **app.js**:
  - `TodoApp` redraws the active view from the data on every change (`render()`). Animations are one-shot through `this.highlight = {id, cls}`;
  - the task list and the mini lists use event delegation with `data-action` attributes;
  - all user text goes through `el()` / `textContent`, never `innerHTML`. The only `innerHTML` is the fixed SVG in `dom.js` `icon()`.
- **ReminderService**: checks every 30 s and reminds once per deadline (the `remindedFor` key).
- **DataIO**: builds the CSV text and the backup file, and checks backup files before Restore.

Things that must stay in step across files:
- the element ids in `index.html` must match `TodoApp.init()`;
- the status and priority values must match the CSS classes `status-*`, `priority-*` and `prio-*`, and the `<option>` values in `index.html`;
- when adding a task field, update `TodoItem` (constructor and `toJSON`), `TodoList.validate`, the dialog form, `DataIO.toCSV` and `PLAN.md`.
