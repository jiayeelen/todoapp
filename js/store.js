// =====================================================================
// store.js — TodoStore, the only class that touches localStorage.
// Saves three things under separate keys: tasks, categories and preferences.
// =====================================================================

class TodoStore {
  constructor(prefix = "todo-app") {
    // "todo-app.items" is the same key version 1 used, so old tasks load automatically.
    this.keys = {
      items: `${prefix}.items`,
      categories: `${prefix}.categories`,
      prefs: `${prefix}.prefs`,
    };
    /** Called with a message when saving fails (for example, storage is full or blocked). */
    this.onError = () => {};
  }

  /** Reads and parses one key. Returns `fallback` if the key is missing, unreadable or broken. */
  read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  /** Writes one key as JSON. Returns false (and reports the error) if the browser refuses. */
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      this.onError("Could not save your data. Browser storage may be full or turned off.");
      return false;
    }
  }

  /** Loads tasks. Entries without a usable title are skipped; every field is validated by TodoItem. */
  load() {
    const data = this.read(this.keys.items, []);
    if (!Array.isArray(data)) return [];
    return data
      .filter((obj) => obj && typeof obj === "object" && typeof obj.title === "string" && obj.title.trim())
      .map((obj) => TodoItem.fromJSON(obj));
  }

  save(items) {
    return this.write(this.keys.items, items);
  }

  /** Loads the user's categories; the defaults are used the first time. */
  loadCategories() {
    const data = this.read(this.keys.categories, null);
    if (!Array.isArray(data)) return [...DEFAULT_CATEGORIES];
    return cleanCategories(data);
  }

  saveCategories(categories) {
    return this.write(this.keys.categories, categories);
  }

  /** Loads preferences (theme, view, sort, filters), keeping only known keys. */
  loadPrefs() {
    const data = this.read(this.keys.prefs, {});
    return cleanPrefs(data && typeof data === "object" ? data : {});
  }

  savePrefs(prefs) {
    return this.write(this.keys.prefs, prefs);
  }
}

/** Removes blanks and duplicates (ignoring case) from a list of category names. */
function cleanCategories(list) {
  const seen = new Set();
  const result = [];
  for (const value of list) {
    if (typeof value !== "string") continue;
    const name = value.trim().slice(0, LIMITS.category);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    result.push(name);
  }
  return result;
}

/** The default preferences, also used to check saved or restored preferences. */
const DEFAULT_PREFS = {
  theme: "", // "" = follow the system setting, otherwise "light" or "dark"
  view: "dashboard", // "dashboard", "tasks" or "calendar"
  sort: "deadline", // see TodoList.SORTS
  filterCategory: "all",
  filterPriority: "all",
  filterStatus: "all",
};

/** Keeps only known preference keys with allowed values. */
function cleanPrefs(data) {
  const prefs = { ...DEFAULT_PREFS };
  if (["light", "dark"].includes(data.theme)) prefs.theme = data.theme;
  if (["dashboard", "tasks", "calendar"].includes(data.view)) prefs.view = data.view;
  if (Object.keys(TodoList.SORTS).includes(data.sort)) prefs.sort = data.sort;
  if (typeof data.filterCategory === "string") prefs.filterCategory = data.filterCategory;
  if (["all", ...PRIORITIES].includes(data.filterPriority)) prefs.filterPriority = data.filterPriority;
  if (["all", "open", "overdue", ...STATUSES].includes(data.filterStatus)) prefs.filterStatus = data.filterStatus;
  return prefs;
}
