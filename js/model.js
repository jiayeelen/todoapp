// =====================================================================
// model.js — constants, date helpers and the TodoItem class.
// Loaded first; every other script uses what is defined here.
// =====================================================================

/** Allowed values for each task field. The array order is also the sort order. */
const PRIORITIES = ["high", "medium", "low"];
const STATUSES = ["todo", "inprogress", "pending", "completed"];
const RECURRENCES = ["none", "daily", "weekly", "monthly"];

const LABELS = {
  priority: { high: "High", medium: "Medium", low: "Low" },
  status: { todo: "To Do", inprogress: "In Progress", pending: "Pending Reply", completed: "Completed" },
  recurrence: { none: "Does not repeat", daily: "Daily", weekly: "Weekly", monthly: "Monthly" },
};

const DEFAULT_CATEGORIES = ["Work", "Study", "Personal"];

/** Input limits, used both by the form and by data validation. */
const LIMITS = { title: 200, description: 2000, subtask: 200, category: 30, subtasks: 50 };

// ---------- Date helpers (all dates are local time) ----------

/** Pads a number to two digits: 5 → "05". */
const pad2 = (n) => String(n).padStart(2, "0");

/** Formats a Date as "YYYY-MM-DD" in local time (what <input type="date"> uses). */
function toDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** True when the value is a real calendar date written as "YYYY-MM-DD". */
function isValidDateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** True when the value is a time written as "HH:MM" (24-hour). */
function isValidTime(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Turns "YYYY-MM-DD" (+ optional "HH:MM") into a Date. A date with no time means the end of that day. */
function parseDue(dateKey, time) {
  if (!isValidDateKey(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  if (isValidTime(time)) {
    const [hh, mm] = time.split(":").map(Number);
    return new Date(y, m - 1, d, hh, mm);
  }
  return new Date(y, m - 1, d, 23, 59, 59);
}

/** Adds whole days to a "YYYY-MM-DD" key and returns a new key. */
function addDays(dateKey, days) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return toDateKey(new Date(y, m - 1, d + days));
}

/** Adds one month, keeping the day where possible (31 Jan → 28/29 Feb). */
function addOneMonth(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const lastDay = new Date(y, m + 1, 0).getDate(); // last day of the next month
  return toDateKey(new Date(y, m, Math.min(d, lastDay)));
}

/** Short readable date, e.g. "Tue, 10 Dec 2026" (adds the time if given). */
function formatDue(dateKey, time) {
  const date = parseDue(dateKey, time);
  if (!date) return "";
  const day = date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  return isValidTime(time) ? `${day}, ${time}` : day;
}

/** Creates a short unique id. */
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- TodoItem: one task ----------

class TodoItem {
  /**
   * Builds a task from a plain object. Every field is checked, so data from
   * localStorage, older app versions or a backup file can never break the app:
   * unknown or invalid values fall back to safe defaults.
   */
  constructor(data = {}) {
    this.id = typeof data.id === "string" && data.id ? data.id : newId();
    this.title = String(data.title ?? "").trim().slice(0, LIMITS.title);
    this.description = String(data.description ?? "").slice(0, LIMITS.description);
    this.priority = PRIORITIES.includes(data.priority) ? data.priority : "medium";

    // Version 1 of the app only had done: true/false. Map it onto the new statuses.
    if (STATUSES.includes(data.status)) this.status = data.status;
    else this.status = data.done === true ? "completed" : "todo";

    this.category = typeof data.category === "string" ? data.category.slice(0, LIMITS.category) : "";
    this.dueDate = isValidDateKey(data.dueDate) ? data.dueDate : "";
    this.dueTime = this.dueDate && isValidTime(data.dueTime) ? data.dueTime : "";
    this.recurrence = RECURRENCES.includes(data.recurrence) && this.dueDate ? data.recurrence : "none";

    this.subtasks = Array.isArray(data.subtasks)
      ? data.subtasks
          .filter((s) => s && typeof s.text === "string" && s.text.trim())
          .slice(0, LIMITS.subtasks)
          .map((s) => ({
            id: typeof s.id === "string" && s.id ? s.id : newId(),
            text: s.text.trim().slice(0, LIMITS.subtask),
            done: s.done === true,
          }))
      : [];

    this.createdAt = Number.isFinite(data.createdAt) ? data.createdAt : Date.now();
    this.completedAt = this.status === "completed" && Number.isFinite(data.completedAt) ? data.completedAt : null;
    // Remembers which due date+time a reminder was already shown for, so it is shown once.
    this.remindedFor = typeof data.remindedFor === "string" ? data.remindedFor : "";
    // For recurring tasks: true once the next copy was created, so it is only created once.
    this.spawnedNext = data.spawnedNext === true;
  }

  get done() {
    return this.status === "completed";
  }

  /** The due moment as a Date, or null when the task has no due date. */
  get dueAt() {
    return parseDue(this.dueDate, this.dueTime);
  }

  /** A task is overdue when it has a due date in the past and is not completed. */
  isOverdue(now = new Date()) {
    const due = this.dueAt;
    return !this.done && due !== null && due < now;
  }

  /** Sets the status and records when the task was completed. */
  setStatus(status) {
    if (!STATUSES.includes(status)) return;
    this.status = status;
    this.completedAt = status === "completed" ? Date.now() : null;
  }

  /** Kept from version 1: switches between completed and to do. */
  toggle() {
    this.setStatus(this.done ? "todo" : "completed");
  }

  setPriority(priority) {
    if (PRIORITIES.includes(priority)) this.priority = priority;
  }

  /** Subtask progress, e.g. { done: 2, total: 5 }. */
  get subtaskProgress() {
    return { done: this.subtasks.filter((s) => s.done).length, total: this.subtasks.length };
  }

  toJSON() {
    return {
      id: this.id,
      title: this.title,
      description: this.description,
      priority: this.priority,
      status: this.status,
      category: this.category,
      dueDate: this.dueDate,
      dueTime: this.dueTime,
      recurrence: this.recurrence,
      subtasks: this.subtasks.map((s) => ({ ...s })),
      createdAt: this.createdAt,
      completedAt: this.completedAt,
      remindedFor: this.remindedFor,
      spawnedNext: this.spawnedNext,
    };
  }

  static fromJSON(obj) {
    return new TodoItem(obj);
  }
}
