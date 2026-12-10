# My Tasks — Plan (version 2)

A personal task manager that runs as one HTML page in the browser, with no server,
build step or external libraries. Version 2 grows the simple version 1 to-do list
(text, done/not done, priority) into a dashboard, task list and calendar.

## 1. Goals

- Manage personal tasks: title, description, due date/time, priority, category,
  status, checklist and repeat rule.
- Show where things stand: dashboard counts, completion bar, today's tasks and upcoming deadlines.
- Find tasks fast: search, filters (category, priority, status) and sorting.
- See tasks by date in a monthly calendar, and get reminders while the page is open.
- Keep data safe: autosave, CSV export for Excel, JSON backup and restore.
- Still opens by double-clicking `index.html`. Version 1 data loads automatically.

### Not in scope
- Syncing across devices or browsers, user accounts or sharing
- Reminders while the page is closed (that would need a server or a service worker)

## 2. Technology

| Layer     | Choice                                  | Reason                                        |
|-----------|-----------------------------------------|-----------------------------------------------|
| Structure | HTML5 (`index.html`), `<dialog>` forms  | Opens straight in a browser; built-in modals  |
| Styling   | Plain CSS with variables (`style.css`)  | Light/dark themes swap variable values only   |
| Logic     | Vanilla JavaScript, ES6 classes (`js/`) | No tooling; plain `<script>` tags work on `file://` |
| Storage   | Browser `localStorage`                  | Keeps data between visits; no database        |
| Reminders | In-page toasts + optional Notification API | No server or paid service needed           |

## 3. File structure

```
ToDo/
├── index.html        # page layout: top bar, 3 views, dialogs
├── style.css         # theme variables, layout, responsive rules, animations
├── js/
│   ├── model.js      # constants, date helpers, TodoItem
│   ├── store.js      # TodoStore (localStorage), preference/category cleaning
│   ├── list.js       # TodoList: rules, filters, sorting, stats, recurrence, categories
│   ├── dom.js        # el() element helper, icons
│   ├── data-io.js    # DataIO: CSV export, backup, restore checks
│   ├── reminders.js  # ReminderService
│   ├── calendar.js   # CalendarView
│   └── app.js        # TodoApp: page wiring, rendering, dialogs, toasts; starts the app
├── PLAN.md
└── CLAUDE.md
```
Scripts load in that order; each file only uses the ones before it.

## 4. Data model

`localStorage` keys:

| Key                   | Holds |
|-----------------------|-------|
| `todo-app.items`      | Array of tasks (same key as version 1) |
| `todo-app.categories` | Array of category names (default: Work, Study, Personal) |
| `todo-app.prefs`      | `{ theme, view, sort, filterCategory, filterPriority, filterStatus }` |

```json
{
  "id": "m1x2y3abc", "title": "Submit report", "description": "Q4 numbers",
  "priority": "high", "status": "inprogress", "category": "Work",
  "dueDate": "2026-12-12", "dueTime": "14:00", "recurrence": "weekly",
  "subtasks": [{ "id": "s1", "text": "Collect data", "done": true }],
  "createdAt": 1796880000000, "completedAt": null,
  "remindedFor": "", "spawnedNext": false
}
```

- `status`: `todo`, `inprogress`, `pending` (Pending Reply) or `completed`.
- `priority`: `high` (red), `medium` (orange), `low` (green).
- A due date with no time counts as due at the end of that day.
- **Version 1 tasks** (`{id, title, done, priority}`) are read as `todo`/`completed`;
  a missing priority becomes `medium`.
- Every value is checked when loaded or restored; anything invalid falls back to a safe default.

## 5. Class design

```
TodoApp ──uses──► TodoList ──uses──► TodoStore
   │                 └── owns 0..* ──► TodoItem
   ├──uses──► CalendarView
   ├──uses──► ReminderService
   └──uses──► DataIO
```

| Class | Responsibility |
|---|---|
| `TodoItem` | One task. Validates its fields; `isOverdue()`, `setStatus()`, `toggle()`, `setPriority()`, `toJSON()` / `fromJSON()` |
| `TodoStore` | Only class that touches `localStorage`. Reads safely (broken data → defaults); reports save failures |
| `TodoList` | `add`, `update`, `remove`, `duplicate`, `toggle`, `setStatus`, `setPriority`, `toggleSubtask`, `clearCompleted`, `query` (search/filter/sort), `stats`, `tasksOn`, `upcoming`, categories. Validates input and saves after every change. Completing a repeating task adds its next copy |
| `TodoApp` | Builds the page from the data on every change (`render()`), handles events, dialogs, toasts, theme and preferences |
| `CalendarView` | Monthly grid (Monday first), task chips on due dates, click to open or add |
| `ReminderService` | Every 30 s, reminds once per deadline, 15 min before it |
| `DataIO` | CSV text (Excel-safe), backup object, backup file checks, file download |

### How a change flows
User action → `TodoApp` → `TodoList` updates and saves through `TodoStore` → `TodoApp.render()`.

## 6. Key rules

- **Overdue**: has a due date/time in the past and is not completed. Shown with a red
  card, an "Overdue" badge and on the dashboard. The page redraws every minute.
- **Repeating tasks**: completing one adds a copy with the next due date (daily +1 day,
  weekly +7 days, monthly same day, clamped to the month's end). The date moves on
  until it is today or later. A repeating task needs a due date. Only one copy is ever
  created per task, even if it is reopened and completed again.
- **Duplicate**: copy named "… (copy)", status To Do, checklist unticked.
- **Delete** has an Undo toast; **Clear completed** and **Restore** ask for confirmation.
- **Deleting a category** keeps its tasks (they become "No category"); asks first if it is in use.
- **CSV**: UTF-8 with a byte-order mark so Excel shows accents correctly; cells starting with
  `= + - @` get a leading `'` so Excel never runs them as formulas.

## 7. Test checklist

Data and storage
- [ ] Version 1 data (`{id,title,done,priority}`) loads with the right status and priority.
- [ ] Broken data in any key: the page still opens (empty list, default categories).
- [ ] Reloading keeps tasks, categories, theme, view, filters and sort.

Tasks
- [ ] Quick add adds a To Do task with the chosen priority; blank text is rejected.
- [ ] Dialog: empty title, time without a date, and repeat without a date each show an error.
- [ ] Add/edit saves every field; edit, duplicate, delete (with Undo) all work.
- [ ] Checkbox completes/reopens; status and priority pills change and save.
- [ ] Checklist: add/remove/tick in the dialog; tick on the card updates "n/m".
- [ ] Completing a repeating task adds the next one once (not again when reopened and recompleted).
- [ ] Overdue tasks are highlighted. Task text with HTML shows as plain text.

Dashboard, search and filters
- [ ] Counts, percentage bar, today's tasks (with earlier overdue) and next-7-days list are right.
- [ ] Clicking a count opens the task list filtered to it.
- [ ] Search matches title, description, category and checklist text.
- [ ] Category, priority and status filters combine; Reset clears them.
- [ ] Sort by deadline (no date last), priority, newest, oldest.
- [ ] Clear completed: Cancel keeps them, Confirm deletes them.

Calendar and reminders
- [ ] Tasks show on their due date; "+N more" opens the day list.
- [ ] Clicking a date opens a new task with that date; clicking a task opens it.
- [ ] Previous / next / today navigation works.
- [ ] A task due within 15 min shows one reminder (not repeated).

Data
- [ ] CSV export downloads with all tasks; formulas are neutralised.
- [ ] Backup downloads JSON; Restore checks the file (bad JSON / wrong file → error),
      asks for confirmation, and Cancel changes nothing.

Look and feel
- [ ] Light/dark toggle works and is remembered.
- [ ] No horizontal scrolling at phone width (375 px); tablet and desktop layouts.
