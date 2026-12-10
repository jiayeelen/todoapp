// =====================================================================
// list.js — TodoList: all the task rules (create, edit, filter, sort,
// statistics, recurring tasks, categories). It knows nothing about the page.
// Every method that changes data saves straight away.
// =====================================================================

class TodoList {
  /** The sort options: label shown in the menu + compare function. */
  static SORTS = {
    deadline: { label: "Sort: Deadline", compare: (a, b) => compareDue(a, b) || comparePriority(a, b) },
    priority: { label: "Sort: Priority", compare: (a, b) => comparePriority(a, b) || compareDue(a, b) },
    newest: { label: "Sort: Newest", compare: (a, b) => b.createdAt - a.createdAt },
    oldest: { label: "Sort: Oldest", compare: (a, b) => a.createdAt - b.createdAt },
  };

  constructor(store) {
    this.store = store;
    this.items = store.load();
    this.categories = store.loadCategories();
  }

  save() {
    return this.store.save(this.items);
  }

  find(id) {
    return this.items.find((item) => item.id === id) || null;
  }

  // ---------- Validation ----------

  /**
   * Checks task form data. Returns an object of { field: message };
   * an empty object means the data is valid.
   */
  validate(data) {
    const errors = {};
    const title = String(data.title ?? "").trim();
    if (!title) errors.title = "Please enter a task title.";
    else if (title.length > LIMITS.title) errors.title = `The title can be at most ${LIMITS.title} characters.`;

    if (String(data.description ?? "").length > LIMITS.description) {
      errors.description = `The description can be at most ${LIMITS.description} characters.`;
    }
    if (data.dueDate && !isValidDateKey(data.dueDate)) errors.dueDate = "Please enter a valid date.";
    if (data.dueTime && !isValidTime(data.dueTime)) errors.dueTime = "Please enter a valid time.";
    if (data.dueTime && !data.dueDate) errors.dueDate = "Please pick a date for this time.";
    if (data.recurrence && data.recurrence !== "none" && !data.dueDate) {
      errors.recurrence = "A repeating task needs a due date.";
    }
    if (!PRIORITIES.includes(data.priority)) errors.priority = "Please choose a priority.";
    if (!STATUSES.includes(data.status)) errors.status = "Please choose a status.";
    if (data.category && !this.categories.includes(data.category)) errors.category = "Please choose a category from the list.";
    if (Array.isArray(data.subtasks) && data.subtasks.length > LIMITS.subtasks) {
      errors.subtasks = `A task can have at most ${LIMITS.subtasks} checklist items.`;
    }
    return errors;
  }

  // ---------- Create, edit, delete ----------

  /**
   * Adds a task. `data` can be just a title string (as in version 1) or form data.
   * Returns { item } on success or { errors } when the data is invalid.
   */
  add(data, priority) {
    if (typeof data === "string") data = { title: data, priority: priority || "medium", status: "todo" };
    const input = { priority: "medium", status: "todo", recurrence: "none", ...data };
    const errors = this.validate(input);
    if (Object.keys(errors).length) return { errors };

    const item = new TodoItem({ ...input, id: newId(), createdAt: Date.now() });
    if (item.done) item.completedAt = Date.now();
    this.items.push(item);
    this.save();
    return { item };
  }

  /** Changes a task's fields from form data. Returns { item } or { errors }. */
  update(id, data) {
    const item = this.find(id);
    if (!item) return { errors: { title: "This task no longer exists." } };
    const errors = this.validate(data);
    if (Object.keys(errors).length) return { errors };

    const wasDone = item.done;
    const dueChanged = item.dueDate !== data.dueDate || item.dueTime !== (data.dueTime || "");
    const updated = new TodoItem({ ...item.toJSON(), ...data, id: item.id, createdAt: item.createdAt });
    if (dueChanged) updated.remindedFor = ""; // a new deadline gets a new reminder
    if (!wasDone && updated.done) updated.completedAt = Date.now();
    this.items[this.items.indexOf(item)] = updated;
    if (!wasDone && updated.done) this.spawnNextIfRecurring(updated);
    this.save();
    return { item: updated };
  }

  remove(id) {
    this.items = this.items.filter((item) => item.id !== id);
    this.save();
  }

  /** Copies a task. The copy starts as To Do, with its checklist unticked. */
  duplicate(id) {
    const item = this.find(id);
    if (!item) return null;
    const copy = new TodoItem({
      ...item.toJSON(),
      id: newId(),
      title: `${item.title} (copy)`.slice(0, LIMITS.title),
      status: "todo",
      createdAt: Date.now(),
      completedAt: null,
      remindedFor: "",
      spawnedNext: false,
      subtasks: item.subtasks.map((s) => ({ text: s.text, done: false })),
    });
    this.items.splice(this.items.indexOf(item) + 1, 0, copy);
    this.save();
    return copy;
  }

  // ---------- Status, priority, checklist ----------

  /** Kept from version 1: switches a task between completed and to do. */
  toggle(id) {
    const item = this.find(id);
    if (!item) return null;
    return this.setStatus(id, item.done ? "todo" : "completed");
  }

  /**
   * Changes a task's status. Completing a repeating task creates its next
   * copy; the new copy is returned so the page can mention it.
   */
  setStatus(id, status) {
    const item = this.find(id);
    if (!item || !STATUSES.includes(status) || item.status === status) return null;
    item.setStatus(status);
    const next = status === "completed" ? this.spawnNextIfRecurring(item) : null;
    this.save();
    return next;
  }

  setPriority(id, priority) {
    const item = this.find(id);
    if (item) {
      item.setPriority(priority);
      this.save();
    }
  }

  toggleSubtask(id, subtaskId) {
    const item = this.find(id);
    const sub = item && item.subtasks.find((s) => s.id === subtaskId);
    if (sub) {
      sub.done = !sub.done;
      this.save();
    }
  }

  /** Deletes all completed tasks and returns how many were removed. */
  clearCompleted() {
    const before = this.items.length;
    this.items = this.items.filter((item) => !item.done);
    this.save();
    return before - this.items.length;
  }

  // ---------- Recurring tasks ----------

  /**
   * When a repeating task is completed, add the next copy with the next due
   * date. The date moves forward one step at a time until it is today or
   * later, so a task completed late does not create a copy that is already overdue.
   */
  spawnNextIfRecurring(item) {
    if (item.recurrence === "none" || !item.dueDate || item.spawnedNext) return null;
    const step = (key) =>
      item.recurrence === "daily" ? addDays(key, 1) : item.recurrence === "weekly" ? addDays(key, 7) : addOneMonth(key);
    const today = toDateKey(new Date());
    let nextDate = step(item.dueDate);
    while (nextDate < today) nextDate = step(nextDate);

    const next = new TodoItem({
      ...item.toJSON(),
      id: newId(),
      status: "todo",
      dueDate: nextDate,
      createdAt: Date.now(),
      completedAt: null,
      remindedFor: "",
      spawnedNext: false,
      subtasks: item.subtasks.map((s) => ({ text: s.text, done: false })),
    });
    item.spawnedNext = true;
    this.items.push(next);
    return next;
  }

  // ---------- Reading: filters, sorting, statistics ----------

  /** Kept from version 1. */
  getAll() {
    return this.query({});
  }
  getActive() {
    return this.items.filter((item) => !item.done);
  }
  getCompleted() {
    return this.items.filter((item) => item.done);
  }

  /**
   * Returns the tasks that match the search text and filters, sorted.
   * status can be a status, "open" (not completed), "overdue" or "all".
   */
  query({ search = "", category = "all", priority = "all", status = "all", sort = "deadline" } = {}) {
    const text = search.trim().toLowerCase();
    const now = new Date();
    const result = this.items.filter((item) => {
      if (category !== "all" && item.category !== (category === "none" ? "" : category)) return false;
      if (priority !== "all" && item.priority !== priority) return false;
      if (status === "open" && item.done) return false;
      if (status === "overdue" && !item.isOverdue(now)) return false;
      if (STATUSES.includes(status) && item.status !== status) return false;
      if (text) {
        const haystack = [item.title, item.description, item.category, ...item.subtasks.map((s) => s.text)]
          .join("\n")
          .toLowerCase();
        if (!haystack.includes(text)) return false;
      }
      return true;
    });
    const compare = (TodoList.SORTS[sort] || TodoList.SORTS.deadline).compare;
    return result.sort(compare); // Array.sort is stable, so ties keep their order
  }

  /** Numbers for the dashboard cards and progress bar. */
  stats(now = new Date()) {
    const count = (status) => this.items.filter((item) => item.status === status).length;
    const total = this.items.length;
    const completed = count("completed");
    return {
      total,
      todo: count("todo"),
      inprogress: count("inprogress"),
      pending: count("pending"),
      completed,
      overdue: this.items.filter((item) => item.isOverdue(now)).length,
      percent: total ? Math.round((completed / total) * 100) : 0,
    };
  }

  /** Tasks due on one day ("YYYY-MM-DD"), sorted by time then priority. */
  tasksOn(dateKey) {
    return this.items.filter((item) => item.dueDate === dateKey).sort(TodoList.SORTS.deadline.compare);
  }

  /** Open tasks due after today, within the next `days` days. */
  upcoming(days = 7, now = new Date()) {
    const today = toDateKey(now);
    const last = addDays(today, days);
    return this.items
      .filter((item) => !item.done && item.dueDate > today && item.dueDate <= last)
      .sort(TodoList.SORTS.deadline.compare);
  }

  // ---------- Categories ----------

  /** Adds a category. Returns an error message, or "" on success. */
  addCategory(name) {
    const clean = String(name ?? "").trim();
    if (!clean) return "Please enter a category name.";
    if (clean.length > LIMITS.category) return `A category name can be at most ${LIMITS.category} characters.`;
    if (this.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) return "That category already exists.";
    this.categories.push(clean);
    this.store.saveCategories(this.categories);
    return "";
  }

  /** Deletes a category. Its tasks are kept, without a category. Returns how many tasks were affected. */
  deleteCategory(name) {
    this.categories = this.categories.filter((c) => c !== name);
    let affected = 0;
    for (const item of this.items) {
      if (item.category === name) {
        item.category = "";
        affected++;
      }
    }
    this.store.saveCategories(this.categories);
    this.save();
    return affected;
  }

  countInCategory(name) {
    return this.items.filter((item) => item.category === name).length;
  }

  /** Replaces everything (used by Restore). Data must already be checked. */
  replaceAll(items, categories) {
    this.items = items;
    this.categories = categories;
    this.store.saveCategories(this.categories);
    this.save();
  }
}

// ---------- Compare helpers used by the sorts ----------

/** Earliest due first; tasks without a due date go last. */
function compareDue(a, b) {
  const da = a.dueAt;
  const db = b.dueAt;
  if (da && db) return da - db;
  if (da) return -1;
  if (db) return 1;
  return 0;
}

/** High → medium → low. */
function comparePriority(a, b) {
  return PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority);
}
