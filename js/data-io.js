// =====================================================================
// data-io.js — CSV export, backup and restore. Files are made and read
// entirely in the browser; nothing is uploaded anywhere.
// =====================================================================

const DataIO = {
  BACKUP_APP: "todo-app",
  BACKUP_VERSION: 2,

  /**
   * Makes one CSV cell. Quotes are doubled and the cell is wrapped in quotes.
   * Cells that start with = + - @ get a leading ' so Excel shows them as text
   * and never runs them as a formula.
   */
  csvCell(value) {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  },

  /** Builds the CSV text for a list of tasks (one row per task). */
  toCSV(items) {
    const header = [
      "Title", "Description", "Category", "Priority", "Status", "Due date", "Due time",
      "Overdue", "Repeats", "Checklist done", "Checklist total", "Checklist items", "Created", "Completed",
    ];
    const date = (ms) => (ms ? new Date(ms).toLocaleString() : "");
    const now = new Date();
    const rows = items.map((item) => [
      item.title,
      item.description,
      item.category,
      LABELS.priority[item.priority],
      LABELS.status[item.status],
      item.dueDate,
      item.dueTime,
      item.isOverdue(now) ? "Yes" : "No",
      item.recurrence === "none" ? "" : LABELS.recurrence[item.recurrence],
      item.subtaskProgress.done,
      item.subtaskProgress.total,
      item.subtasks.map((s) => `${s.done ? "[x]" : "[ ]"} ${s.text}`).join("; "),
      date(item.createdAt),
      date(item.completedAt),
    ]);
    // ﻿ (byte order mark) tells Excel the file is UTF-8, so accents and emoji show correctly.
    return "﻿" + [header, ...rows].map((row) => row.map((cell) => this.csvCell(cell)).join(",")).join("\r\n");
  },

  /** Builds the backup object: every task, category and preference. */
  makeBackup(list, prefs) {
    return {
      app: this.BACKUP_APP,
      version: this.BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      tasks: list.items.map((item) => item.toJSON()),
      categories: [...list.categories],
      prefs: { ...prefs },
    };
  },

  /**
   * Reads backup file text and checks it. Returns { tasks, categories, prefs }
   * or throws an Error with a message for the user. Also accepts a plain array
   * of tasks (the version 1 storage format).
   */
  parseBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("This file is not a valid backup (it is not JSON).");
    }
    let rawTasks;
    let rawCategories = null;
    let rawPrefs = {};
    if (Array.isArray(data)) {
      rawTasks = data;
    } else if (data && typeof data === "object" && data.app === this.BACKUP_APP && Array.isArray(data.tasks)) {
      rawTasks = data.tasks;
      rawCategories = Array.isArray(data.categories) ? data.categories : null;
      rawPrefs = data.prefs && typeof data.prefs === "object" ? data.prefs : {};
    } else {
      throw new Error("This file is not a backup from this app.");
    }

    const tasks = rawTasks
      .filter((obj) => obj && typeof obj === "object" && typeof obj.title === "string" && obj.title.trim())
      .map((obj) => TodoItem.fromJSON(obj));
    if (rawTasks.length > 0 && tasks.length === 0) throw new Error("The backup contains no readable tasks.");

    // Keep task ids unique, even if the file was edited by hand.
    const ids = new Set();
    for (const task of tasks) {
      if (ids.has(task.id)) task.id = newId();
      ids.add(task.id);
    }
    // Every category used by a task must exist in the category list.
    const categories = cleanCategories([...(rawCategories || DEFAULT_CATEGORIES), ...tasks.map((t) => t.category)]);
    return { tasks, categories, prefs: cleanPrefs(rawPrefs), skipped: rawTasks.length - tasks.length };
  },

  /** Makes the browser download a text file. */
  download(filename, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /** Today's date for file names, e.g. "2026-12-10". */
  stamp() {
    return toDateKey(new Date());
  },
};
