// =====================================================================
// app.js — TodoApp: connects the page to the logic.
// Flow for every change: user action → TodoList updates and saves →
// TodoApp.render() redraws the page from the data.
// =====================================================================

class TodoApp {
  constructor(list, store) {
    this.list = list;
    this.store = store;
    this.prefs = store.loadPrefs();
    this.search = ""; // search text is not saved between visits
    this.expanded = new Set(); // ids of tasks whose checklist is open
    this.highlight = null; // { id, cls }: animation to play on the next render
    this.editingId = null; // task open in the dialog (null = new task)
    this.draftSubtasks = []; // checklist being edited in the dialog
    this.lastDeleted = null; // for Undo
  }

  // =================================================================
  // Start-up
  // =================================================================

  init() {
    const $ = (id) => document.getElementById(id);
    this.dom = {
      tabs: document.querySelectorAll(".tab"),
      views: { dashboard: $("view-dashboard"), tasks: $("view-tasks"), calendar: $("view-calendar") },
      themeToggle: $("theme-toggle"),
      menuBtn: $("data-menu-btn"),
      menuList: $("data-menu-list"),
      // dashboard
      todayLabel: $("today-label"),
      stats: $("stats"),
      progressBar: $("progress-bar"),
      progressFill: $("progress-fill"),
      progressPercent: $("progress-percent"),
      progressText: $("progress-text"),
      todayList: $("today-list"),
      todayEmpty: $("today-empty"),
      upcomingList: $("upcoming-list"),
      upcomingEmpty: $("upcoming-empty"),
      // tasks view
      addForm: $("add-form"),
      newTask: $("new-task"),
      newPriority: $("new-priority"),
      search: $("search"),
      filterCategory: $("filter-category"),
      filterPriority: $("filter-priority"),
      filterStatus: $("filter-status"),
      sort: $("sort"),
      taskList: $("task-list"),
      empty: $("empty-message"),
      counter: $("counter"),
      clearDone: $("clear-done"),
      // calendar
      calGrid: $("cal-grid"),
      calMonth: $("cal-month"),
      // dialogs
      taskDialog: $("task-dialog"),
      taskForm: $("task-form"),
      taskDialogTitle: $("task-dialog-title"),
      taskCategory: $("task-category"),
      taskDelete: $("task-delete"),
      taskDuplicate: $("task-duplicate"),
      subtaskEditor: $("subtask-editor"),
      subtaskInput: $("subtask-input"),
      confirmDialog: $("confirm-dialog"),
      categoriesDialog: $("categories-dialog"),
      categoryList: $("category-list"),
      categoryInput: $("category-input"),
      categoryError: $("category-error"),
      dayDialog: $("day-dialog"),
      dayTitle: $("day-title"),
      dayList: $("day-list"),
      restoreFile: $("restore-file"),
      toasts: $("toasts"),
    };

    this.store.onError = (message) => this.toast(message, { type: "error" });

    // Sort menu options come from TodoList.SORTS, so there is one list to maintain.
    for (const [value, { label }] of Object.entries(TodoList.SORTS)) {
      this.dom.sort.append(el("option", { value, text: label }));
    }

    this.calendar = new CalendarView(this.dom.calGrid, this.list, {
      onOpenTask: (id) => this.openTaskDialog(id),
      onAddOnDate: (date) => this.openTaskDialog(null, { dueDate: date }),
      onShowDay: (date) => this.openDayDialog(date),
    });
    this.calendar.attach();

    this.bindEvents();
    this.applyTheme();
    this.setView(this.prefs.view);

    // Deadline reminders, plus a once-a-minute refresh so overdue highlighting stays current.
    this.reminders = new ReminderService(this.list, (title, message) =>
      this.toast(message, { title, type: "reminder", timeout: 0 })
    );
    this.reminders.start();
    setInterval(() => this.refreshIfIdle(), 60 * 1000);

    const overdue = this.list.stats().overdue;
    if (overdue > 0) {
      this.toast(`You have ${overdue} overdue ${overdue === 1 ? "task" : "tasks"}.`, {
        type: "error",
        action: { label: "View", run: () => this.showFiltered("overdue") },
      });
    }
  }

  /** Attaches every event listener. Lists use one listener each (event delegation). */
  bindEvents() {
    const d = this.dom;

    d.tabs.forEach((tab) => tab.addEventListener("click", () => this.setView(tab.dataset.view)));
    document.getElementById("new-task-btn").addEventListener("click", () => this.openTaskDialog(null));
    d.themeToggle.addEventListener("click", () => this.toggleTheme());

    // "More" menu
    d.menuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleMenu();
    });
    d.menuList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-menu]");
      if (!btn) return;
      this.toggleMenu(false);
      this.runMenuAction(btn.dataset.menu);
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#data-menu")) this.toggleMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.toggleMenu(false);
    });

    // Dashboard: stat cards open the task list filtered by that status.
    d.stats.addEventListener("click", (e) => {
      const card = e.target.closest("[data-stat]");
      if (card) this.showFiltered(card.dataset.stat);
    });
    for (const list of [d.todayList, d.upcomingList, d.dayList]) this.bindMiniList(list);

    // Quick add (kept from version 1)
    d.addForm.addEventListener("submit", (e) => this.handleAdd(e));
    document.getElementById("add-details").addEventListener("click", () => {
      this.openTaskDialog(null, { title: d.newTask.value.trim(), priority: d.newPriority.value });
      d.newTask.value = "";
    });

    // Search, filters, sort
    d.search.addEventListener("input", () => {
      this.search = d.search.value;
      this.renderTasks();
    });
    const prefSelect = (select, key) =>
      select.addEventListener("change", () => {
        this.prefs[key] = select.value;
        this.savePrefs();
        this.renderTasks();
      });
    prefSelect(d.filterCategory, "filterCategory");
    prefSelect(d.filterPriority, "filterPriority");
    prefSelect(d.filterStatus, "filterStatus");
    prefSelect(d.sort, "sort");
    document.getElementById("reset-filters").addEventListener("click", () => this.resetFilters());

    // Task list: changes (checkbox, priority, status, checklist) and clicks (buttons)
    d.taskList.addEventListener("change", (e) => this.handleTaskChange(e));
    d.taskList.addEventListener("click", (e) => this.handleTaskClick(e));
    d.clearDone.addEventListener("click", () => this.handleClearCompleted());

    // Calendar navigation
    document.getElementById("cal-prev").addEventListener("click", () => this.shiftCalendar(-1));
    document.getElementById("cal-next").addEventListener("click", () => this.shiftCalendar(1));
    document.getElementById("cal-today").addEventListener("click", () => {
      this.calendar.goToday();
      d.calMonth.textContent = this.calendar.title;
    });

    // Task dialog
    d.taskForm.addEventListener("submit", (e) => this.handleTaskSubmit(e));
    d.subtaskInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault(); // Enter adds a checklist item instead of saving the task
        this.addDraftSubtask();
      }
    });
    document.getElementById("subtask-add-btn").addEventListener("click", () => this.addDraftSubtask());
    d.subtaskEditor.addEventListener("input", (e) => this.handleDraftSubtaskInput(e));
    d.subtaskEditor.addEventListener("change", (e) => this.handleDraftSubtaskInput(e));
    d.subtaskEditor.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-remove]");
      if (!btn) return;
      this.draftSubtasks = this.draftSubtasks.filter((s) => s.id !== btn.dataset.remove);
      this.renderSubtaskEditor();
    });
    d.taskDelete.addEventListener("click", () => {
      const id = this.editingId;
      d.taskDialog.close();
      this.deleteTask(id);
    });
    d.taskDuplicate.addEventListener("click", () => {
      const id = this.editingId;
      d.taskDialog.close();
      this.duplicateTask(id);
    });

    // Categories dialog
    document.getElementById("category-form").addEventListener("submit", (e) => this.handleAddCategory(e));
    d.categoryList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-delete-category]");
      if (btn) this.handleDeleteCategory(btn.dataset.deleteCategory);
    });

    // Every [data-close] button closes its dialog.
    document.querySelectorAll("dialog").forEach((dialog) => {
      dialog.addEventListener("click", (e) => {
        if (e.target.closest("[data-close]")) dialog.close();
        else if (e.target === dialog && dialog.id !== "task-dialog") dialog.close(); // click on the backdrop
      });
    });

    // Restore: read the chosen file
    d.restoreFile.addEventListener("change", () => this.handleRestoreFile());
  }

  // =================================================================
  // Views, theme, menu, preferences
  // =================================================================

  setView(view) {
    if (!this.dom.views[view]) view = "dashboard";
    this.prefs.view = view;
    this.savePrefs();
    for (const [name, section] of Object.entries(this.dom.views)) section.hidden = name !== view;
    this.dom.tabs.forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.view === view);
      tab.setAttribute("aria-current", tab.dataset.view === view ? "page" : "false");
    });
    this.render();
  }

  savePrefs() {
    this.store.savePrefs(this.prefs);
  }

  /** The theme in use: the saved choice, or the system setting if there is none. */
  get effectiveTheme() {
    if (this.prefs.theme) return this.prefs.theme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  toggleTheme() {
    this.prefs.theme = this.effectiveTheme === "dark" ? "light" : "dark";
    this.savePrefs();
    this.applyTheme();
  }

  applyTheme() {
    const theme = this.effectiveTheme;
    document.documentElement.dataset.theme = theme;
    const next = theme === "dark" ? "light" : "dark";
    this.dom.themeToggle.textContent = theme === "dark" ? "☀" : "☾";
    this.dom.themeToggle.setAttribute("aria-label", `Switch to ${next} mode`);
  }

  toggleMenu(open = this.dom.menuList.hidden) {
    this.dom.menuList.hidden = !open;
    this.dom.menuBtn.setAttribute("aria-expanded", String(open));
  }

  runMenuAction(action) {
    if (action === "categories") this.openCategoriesDialog();
    else if (action === "notifications") this.enableDesktopReminders();
    else if (action === "export-csv") this.exportCSV();
    else if (action === "backup") this.backup();
    else if (action === "restore") this.dom.restoreFile.click();
  }

  /** Opens the task list filtered to one status ("all", a status or "overdue"). */
  showFiltered(status) {
    this.search = "";
    this.dom.search.value = "";
    Object.assign(this.prefs, { filterCategory: "all", filterPriority: "all", filterStatus: status });
    this.setView("tasks");
  }

  resetFilters() {
    this.search = "";
    this.dom.search.value = "";
    Object.assign(this.prefs, { filterCategory: "all", filterPriority: "all", filterStatus: "all", sort: "deadline" });
    this.savePrefs();
    this.renderTasks();
  }

  /** Redraws once a minute (overdue may change), but not while the user is typing or a dialog is open. */
  refreshIfIdle() {
    const active = document.activeElement;
    const busy = document.querySelector("dialog[open]") || (active && active.matches('input:not([type="checkbox"]), select, textarea'));
    if (!busy) this.render();
  }

  // =================================================================
  // Rendering
  // =================================================================

  /** Redraws the view that is showing. Every view reads straight from the list. */
  render() {
    this.renderCategoryOptions();
    if (this.prefs.view === "dashboard") this.renderDashboard();
    if (this.prefs.view === "tasks") this.renderTasks();
    if (this.prefs.view === "calendar") {
      this.calendar.render();
      this.dom.calMonth.textContent = this.calendar.title;
    }
  }

  renderDashboard() {
    const d = this.dom;
    const now = new Date();
    const stats = this.list.stats(now);
    d.todayLabel.textContent = now.toLocaleDateString(undefined, {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    });
    for (const [key, value] of Object.entries(stats)) {
      const node = d.stats.querySelector(`[data-count="${key}"]`);
      if (node) node.textContent = value;
    }
    d.stats.querySelector(".stat-overdue").classList.toggle("has-overdue", stats.overdue > 0);

    d.progressFill.style.width = `${stats.percent}%`;
    d.progressPercent.textContent = `${stats.percent}%`;
    d.progressBar.setAttribute("aria-valuenow", stats.percent);
    d.progressText.textContent = stats.total
      ? `${stats.completed} of ${stats.total} ${stats.total === 1 ? "task" : "tasks"} completed`
      : "Add your first task to start tracking progress.";

    // Today: open tasks that are overdue from earlier days, then everything due today.
    const today = toDateKey(now);
    const earlierOverdue = this.list.items
      .filter((t) => t.isOverdue(now) && t.dueDate < today)
      .sort(TodoList.SORTS.deadline.compare);
    const todays = [...earlierOverdue, ...this.list.tasksOn(today)];
    d.todayList.replaceChildren(...todays.map((t) => this.renderMiniItem(t, now)));
    d.todayEmpty.hidden = todays.length > 0;

    const upcoming = this.list.upcoming(7, now);
    d.upcomingList.replaceChildren(...upcoming.map((t) => this.renderMiniItem(t, now)));
    d.upcomingEmpty.hidden = upcoming.length > 0;
  }

  /** A compact task row with a checkbox and a title that opens the task. */
  renderMiniItem(task, now = new Date()) {
    const overdue = task.isOverdue(now);
    const today = toDateKey(now);
    let when = task.dueDate === today ? task.dueTime || "Today" : formatDue(task.dueDate, task.dueTime);
    if (overdue) when = `Overdue · ${task.dueDate === today ? task.dueTime : formatDue(task.dueDate, task.dueTime)}`;
    return el(
      "li",
      {
        className: `mini-item prio-${task.priority}` + (task.done ? " done" : "") + (overdue ? " overdue" : ""),
        dataset: { id: task.id },
      },
      [
        el("input", {
          type: "checkbox",
          className: "task-check",
          checked: task.done,
          attrs: { "aria-label": `Mark "${task.title}" as completed` },
        }),
        el("button", {
          type: "button",
          className: "mini-title",
          text: task.title,
          title: "Open task",
          dataset: { action: "open" },
        }),
        el("span", { className: `badge badge-${task.priority}`, text: LABELS.priority[task.priority] }),
        el("span", { className: "mini-when", text: when }),
      ]
    );
  }

  /** Mini lists (dashboard, day dialog): ticking completes, clicking the title opens. */
  bindMiniList(listEl) {
    listEl.addEventListener("change", (e) => {
      if (!e.target.matches(".task-check")) return;
      this.completeOrReopen(e.target.closest("li").dataset.id);
      if (listEl === this.dom.dayList) this.openDayDialog(this.dayDialogDate);
    });
    listEl.addEventListener("click", (e) => {
      if (!e.target.closest('[data-action="open"]')) return;
      if (listEl === this.dom.dayList) this.dom.dayDialog.close();
      this.openTaskDialog(e.target.closest("li").dataset.id);
    });
  }

  /** Fills every category drop-down from the list's categories. */
  renderCategoryOptions() {
    const cats = this.list.categories;
    if (this.prefs.filterCategory !== "all" && this.prefs.filterCategory !== "none" && !cats.includes(this.prefs.filterCategory)) {
      this.prefs.filterCategory = "all";
    }
    this.dom.filterCategory.replaceChildren(
      el("option", { value: "all", text: "All categories" }),
      ...cats.map((c) => el("option", { value: c, text: c })),
      el("option", { value: "none", text: "No category" })
    );
    this.dom.filterCategory.value = this.prefs.filterCategory;
  }

  renderTasks() {
    const d = this.dom;
    d.filterPriority.value = this.prefs.filterPriority;
    d.filterStatus.value = this.prefs.filterStatus;
    d.sort.value = this.prefs.sort;
    d.filterCategory.value = this.prefs.filterCategory;

    const items = this.list.query({
      search: this.search,
      category: this.prefs.filterCategory,
      priority: this.prefs.filterPriority,
      status: this.prefs.filterStatus,
      sort: this.prefs.sort,
    });
    const now = new Date();
    d.taskList.replaceChildren(...items.map((item) => this.renderTaskCard(item, now)));
    this.highlight = null; // the animation has been applied once

    const filtered = this.search.trim() || ["filterCategory", "filterPriority", "filterStatus"].some((k) => this.prefs[k] !== "all");
    d.empty.hidden = items.length > 0;
    d.empty.textContent = this.list.items.length === 0
      ? "No tasks yet. Add one above to get started."
      : filtered ? "No tasks match your search or filters." : "No tasks here.";

    const left = this.list.getActive().length;
    const shown = filtered ? ` · showing ${items.length} of ${this.list.items.length}` : "";
    d.counter.textContent = `${left} ${left === 1 ? "item" : "items"} left${shown}`;
    d.clearDone.hidden = this.list.getCompleted().length === 0;
  }

  /** Builds one task card for the Tasks view. */
  renderTaskCard(item, now) {
    const overdue = item.isOverdue(now);
    let cls = `task prio-${item.priority}` + (item.done ? " done" : "") + (overdue ? " overdue" : "");
    if (this.highlight && this.highlight.id === item.id) cls += ` ${this.highlight.cls}`;
    const li = el("li", { className: cls, dataset: { id: item.id } });

    const check = el("input", {
      type: "checkbox",
      className: "task-check",
      checked: item.done,
      attrs: { "aria-label": `Mark "${item.title}" as completed` },
    });

    // Meta row: priority, status, category, due date, repeat
    const meta = el("div", { className: "task-meta" });
    meta.append(this.pillSelect("priority", item.priority, PRIORITIES, LABELS.priority, `priority priority-${item.priority}`));
    meta.append(this.pillSelect("status", item.status, STATUSES, LABELS.status, `status status-${item.status}`));
    if (item.category) meta.append(el("span", { className: "badge", text: item.category }));
    if (item.dueDate) {
      const due = el("span", { className: "badge badge-due" + (overdue ? " is-overdue" : "") }, [
        icon("clock"),
        document.createTextNode(formatDue(item.dueDate, item.dueTime)),
      ]);
      meta.append(due);
    }
    if (overdue) meta.append(el("span", { className: "badge badge-overdue", text: "Overdue" }));
    if (item.recurrence !== "none") {
      meta.append(el("span", { className: "badge" }, [icon("repeat"), document.createTextNode(LABELS.recurrence[item.recurrence])]));
    }

    const main = el("div", { className: "task-main" }, [
      el("div", { className: "task-title", text: item.title }),
      item.description ? el("p", { className: "task-desc", text: item.description }) : null,
      meta,
    ]);

    const actions = el("div", { className: "task-actions" }, [
      this.iconButton("edit", "Edit task", "edit"),
      this.iconButton("copy", "Duplicate task", "duplicate"),
      this.iconButton("trash", "Delete task", "delete", "delete"),
    ]);

    li.append(check, main, actions);
    if (item.subtasks.length) li.append(this.renderSubtasks(item));
    return li;
  }

  /** A small coloured drop-down on a task card (priority or status). */
  pillSelect(name, value, values, labels, cls) {
    const select = el("select", { className: `pill-select ${cls}`, attrs: { "aria-label": name === "status" ? "Status" : "Priority" } });
    for (const v of values) select.append(el("option", { value: v, text: labels[v], selected: v === value }));
    return select;
  }

  iconButton(iconName, label, action, extraCls = "") {
    const btn = el("button", {
      type: "button",
      className: `icon-btn ${extraCls}`.trim(),
      title: label,
      attrs: { "aria-label": label },
      dataset: { action },
    });
    btn.append(icon(iconName));
    return btn;
  }

  /** The checklist part of a task card: a progress toggle and the items. */
  renderSubtasks(item) {
    const { done, total } = item.subtaskProgress;
    const open = this.expanded.has(item.id);
    const bar = el("span", { className: "subtask-bar" }, [el("span", { style: `width:${(done / total) * 100}%` })]);
    const chev = icon("chevron");
    chev.classList.add("chev");
    const toggle = el(
      "button",
      { type: "button", className: "subtask-toggle", dataset: { action: "subtasks" }, attrs: { "aria-expanded": String(open) } },
      [icon("list"), document.createTextNode(`Checklist ${done}/${total}`), bar, chev]
    );
    const list = el("ul", { className: "sub-list", hidden: !open });
    for (const sub of item.subtasks) {
      list.append(
        el("li", {}, [
          el("label", { className: "sub-check" + (sub.done ? " done" : "") }, [
            el("input", { type: "checkbox", checked: sub.done, dataset: { sub: sub.id } }),
            el("span", { text: sub.text }),
          ]),
        ])
      );
    }
    return el("div", { className: "task-subtasks" }, [toggle, list]);
  }

  // =================================================================
  // Task actions
  // =================================================================

  /** Quick add (kept from version 1): title + priority, Enter or Add. */
  handleAdd(event) {
    event.preventDefault();
    const d = this.dom;
    const result = this.list.add({ title: d.newTask.value, priority: d.newPriority.value, status: "todo" });
    if (result.errors) {
      d.newTask.classList.add("invalid");
      this.toast(Object.values(result.errors)[0], { type: "error" });
      setTimeout(() => d.newTask.classList.remove("invalid"), 1500);
    } else {
      d.newTask.value = "";
      this.highlight = { id: result.item.id, cls: "anim-add" };
      this.render();
    }
    d.newTask.focus();
  }

  handleTaskChange(event) {
    const target = event.target;
    const li = target.closest("li.task");
    if (!li) return;
    const id = li.dataset.id;
    if (target.matches(".task-check")) this.completeOrReopen(id);
    else if (target.matches(".priority")) {
      this.list.setPriority(id, target.value);
      this.render();
    } else if (target.matches(".status")) {
      this.changeStatus(id, target.value);
    } else if (target.dataset.sub) {
      this.list.toggleSubtask(id, target.dataset.sub);
      this.render();
    }
  }

  handleTaskClick(event) {
    const btn = event.target.closest("button[data-action]");
    if (!btn) return;
    const id = btn.closest("li.task").dataset.id;
    const action = btn.dataset.action;
    if (action === "edit") this.openTaskDialog(id);
    else if (action === "duplicate") this.duplicateTask(id);
    else if (action === "delete") this.deleteTask(id);
    else if (action === "subtasks") {
      if (this.expanded.has(id)) this.expanded.delete(id);
      else this.expanded.add(id);
      this.render();
    }
  }

  /** Checkbox: completed ↔ to do (the version 1 toggle). */
  completeOrReopen(id) {
    const task = this.list.find(id);
    if (!task) return;
    this.changeStatus(id, task.done ? "todo" : "completed");
  }

  /** Sets a status, plays the completion animation and reports a new repeating copy. */
  changeStatus(id, status) {
    const next = this.list.setStatus(id, status);
    if (status === "completed") this.highlight = { id, cls: "anim-complete" };
    this.render();
    if (next) {
      this.toast(`Next "${next.title}" added for ${formatDue(next.dueDate, next.dueTime)}.`, { type: "success" });
    }
  }

  duplicateTask(id) {
    const copy = this.list.duplicate(id);
    if (!copy) return;
    this.highlight = { id: copy.id, cls: "anim-add" };
    this.render();
    this.toast(`Duplicated as "${copy.title}".`, { type: "success" });
  }

  /** Deletes with a slide-out animation and offers Undo. */
  deleteTask(id) {
    const task = this.list.find(id);
    if (!task) return;
    const index = this.list.items.indexOf(task);
    const finish = () => {
      this.list.remove(id);
      this.expanded.delete(id);
      this.lastDeleted = { task, index };
      this.render();
      this.toast(`Deleted "${task.title}".`, { action: { label: "Undo", run: () => this.undoDelete() } });
    };
    const li = this.dom.taskList.querySelector(`li[data-id="${CSS.escape(id)}"]`);
    if (li && !this.dom.views.tasks.hidden && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      li.style.maxHeight = `${li.offsetHeight}px`;
      void li.offsetHeight; // apply the height before animating it to 0
      li.classList.add("anim-remove");
      setTimeout(finish, 320);
    } else {
      finish();
    }
  }

  undoDelete() {
    if (!this.lastDeleted) return;
    const { task, index } = this.lastDeleted;
    if (!this.list.find(task.id)) {
      this.list.items.splice(Math.min(index, this.list.items.length), 0, task);
      this.list.save();
    }
    this.lastDeleted = null;
    this.highlight = { id: task.id, cls: "anim-add" };
    this.render();
  }

  /** Clears completed tasks after the user confirms. */
  async handleClearCompleted() {
    const count = this.list.getCompleted().length;
    if (!count) return;
    const ok = await this.confirm(
      "Clear completed tasks?",
      `This permanently deletes ${count} completed ${count === 1 ? "task" : "tasks"}. This cannot be undone.`,
      "Delete completed"
    );
    if (!ok) return;
    const removed = this.list.clearCompleted();
    this.render();
    this.toast(`Cleared ${removed} completed ${removed === 1 ? "task" : "tasks"}.`, { type: "success" });
  }

  // =================================================================
  // Add / edit dialog
  // =================================================================

  /**
   * Opens the task dialog. With an id it edits that task; without one it
   * creates a new task, optionally pre-filled (e.g. a date from the calendar).
   */
  openTaskDialog(id, preset = {}) {
    const task = id ? this.list.find(id) : null;
    if (id && !task) return;
    const d = this.dom;
    const form = d.taskForm;
    this.editingId = task ? task.id : null;

    // Category options, with "No category" first.
    d.taskCategory.replaceChildren(
      el("option", { value: "", text: "No category" }),
      ...this.list.categories.map((c) => el("option", { value: c, text: c }))
    );

    const defaultCategory = ["all", "none"].includes(this.prefs.filterCategory) ? "" : this.prefs.filterCategory;
    const data = task
      ? task.toJSON()
      : { title: "", description: "", dueDate: "", dueTime: "", priority: "medium", status: "todo", category: defaultCategory, recurrence: "none", subtasks: [], ...preset };
    for (const name of ["title", "description", "dueDate", "dueTime", "priority", "status", "category", "recurrence"]) {
      form.elements[name].value = data[name] ?? "";
    }
    this.draftSubtasks = (data.subtasks || []).map((s) => ({ ...s }));
    this.renderSubtaskEditor();
    this.clearErrors();

    d.taskDialogTitle.textContent = task ? "Edit task" : "New task";
    d.taskDelete.hidden = !task;
    d.taskDuplicate.hidden = !task;
    d.subtaskInput.value = "";
    d.taskDialog.showModal();
    form.elements.title.focus();
  }

  renderSubtaskEditor() {
    this.dom.subtaskEditor.replaceChildren(
      ...this.draftSubtasks.map((sub) =>
        el("li", { dataset: { id: sub.id } }, [
          el("input", { type: "checkbox", checked: sub.done, attrs: { "aria-label": "Done" } }),
          el("input", { type: "text", value: sub.text, maxLength: LIMITS.subtask, attrs: { "aria-label": "Checklist item" } }),
          el("button", { type: "button", className: "icon-btn delete", text: "✕", title: "Remove", attrs: { "aria-label": `Remove "${sub.text}"` }, dataset: { remove: sub.id } }),
        ])
      )
    );
  }

  addDraftSubtask() {
    const input = this.dom.subtaskInput;
    const text = input.value.trim();
    if (!text) {
      input.focus();
      return;
    }
    if (this.draftSubtasks.length >= LIMITS.subtasks) {
      this.showErrors({ subtasks: `A task can have at most ${LIMITS.subtasks} checklist items.` });
      return;
    }
    this.draftSubtasks.push({ id: newId(), text: text.slice(0, LIMITS.subtask), done: false });
    input.value = "";
    this.renderSubtaskEditor();
    input.focus();
  }

  /** Keeps the draft checklist in step with what is typed or ticked in the dialog. */
  handleDraftSubtaskInput(event) {
    const li = event.target.closest("li");
    const sub = li && this.draftSubtasks.find((s) => s.id === li.dataset.id);
    if (!sub) return;
    if (event.target.type === "checkbox") sub.done = event.target.checked;
    else sub.text = event.target.value;
  }

  handleTaskSubmit(event) {
    event.preventDefault();
    const form = this.dom.taskForm;
    const get = (name) => form.elements[name].value;

    // An item typed in the checklist box but not yet added is added too.
    if (this.dom.subtaskInput.value.trim()) this.addDraftSubtask();

    const data = {
      title: get("title").trim(),
      description: get("description").trim(),
      dueDate: get("dueDate"),
      dueTime: get("dueTime"),
      priority: get("priority"),
      status: get("status"),
      category: get("category"),
      recurrence: get("recurrence"),
      subtasks: this.draftSubtasks.filter((s) => s.text.trim()).map((s) => ({ ...s, text: s.text.trim() })),
    };

    // A date field holding text the browser cannot read reports "" plus a bad-input flag.
    if (form.elements.dueDate.validity.badInput) return this.showErrors({ dueDate: "Please enter a valid date." });
    if (form.elements.dueTime.validity.badInput) return this.showErrors({ dueTime: "Please enter a valid time." });

    const editing = this.editingId;
    const before = editing ? this.list.find(editing) : null;
    const wasDone = before ? before.done : false;
    const result = editing ? this.list.update(editing, data) : this.list.add(data);
    if (result.errors) return this.showErrors(result.errors);

    this.dom.taskDialog.close();
    this.highlight = { id: result.item.id, cls: editing ? (!wasDone && result.item.done ? "anim-complete" : "") : "anim-add" };
    this.render();
    this.toast(editing ? "Task saved." : `Added "${result.item.title}".`, { type: "success" });
  }

  showErrors(errors) {
    this.clearErrors();
    const form = this.dom.taskForm;
    let first = null;
    for (const [field, message] of Object.entries(errors)) {
      const slot = form.querySelector(`[data-error="${field}"]`);
      if (slot) slot.textContent = message;
      const input = form.elements[field];
      if (input && input.classList) {
        input.classList.add("invalid");
        first = first || input;
      }
    }
    (first || form.elements.title).focus();
  }

  clearErrors() {
    const form = this.dom.taskForm;
    form.querySelectorAll("[data-error]").forEach((n) => (n.textContent = ""));
    form.querySelectorAll(".invalid").forEach((n) => n.classList.remove("invalid"));
  }

  // =================================================================
  // Calendar day dialog
  // =================================================================

  shiftCalendar(delta) {
    this.calendar.shift(delta);
    this.dom.calMonth.textContent = this.calendar.title;
  }

  openDayDialog(dateKey) {
    this.dayDialogDate = dateKey;
    const tasks = this.list.tasksOn(dateKey);
    const now = new Date();
    this.dom.dayTitle.textContent = formatDue(dateKey);
    this.dom.dayList.replaceChildren(...tasks.map((t) => this.renderMiniItem(t, now)));
    if (!this.dom.dayDialog.open) this.dom.dayDialog.showModal();
  }

  // =================================================================
  // Categories
  // =================================================================

  openCategoriesDialog() {
    this.renderCategoryList();
    this.dom.categoryError.textContent = "";
    this.dom.categoryInput.value = "";
    this.dom.categoriesDialog.showModal();
    this.dom.categoryInput.focus();
  }

  renderCategoryList() {
    const cats = this.list.categories;
    this.dom.categoryList.replaceChildren(
      ...(cats.length
        ? cats.map((c) => {
            const n = this.list.countInCategory(c);
            return el("li", {}, [
              el("span", { text: c }),
              el("span", { className: "count", text: `${n} ${n === 1 ? "task" : "tasks"}` }),
              el("button", { type: "button", className: "icon-btn delete", text: "✕", title: "Delete category", attrs: { "aria-label": `Delete category ${c}` }, dataset: { deleteCategory: c } }),
            ]);
          })
        : [el("li", {}, [el("span", { className: "muted", text: "No categories yet." })])])
    );
  }

  handleAddCategory(event) {
    event.preventDefault();
    const error = this.list.addCategory(this.dom.categoryInput.value);
    this.dom.categoryError.textContent = error;
    if (error) return this.dom.categoryInput.focus();
    this.dom.categoryInput.value = "";
    this.renderCategoryList();
    this.render();
    this.dom.categoryInput.focus();
  }

  async handleDeleteCategory(name) {
    const count = this.list.countInCategory(name);
    if (count > 0) {
      this.dom.categoriesDialog.close();
      const ok = await this.confirm(
        `Delete "${name}"?`,
        `${count} ${count === 1 ? "task uses" : "tasks use"} this category. The tasks are kept, but will have no category.`,
        "Delete category"
      );
      this.openCategoriesDialog();
      if (!ok) return;
    }
    this.list.deleteCategory(name);
    this.renderCategoryList();
    this.render();
  }

  // =================================================================
  // Data: CSV, backup, restore, notifications
  // =================================================================

  exportCSV() {
    if (!this.list.items.length) return this.toast("There are no tasks to export yet.", { type: "error" });
    const items = this.list.query({ sort: "deadline" });
    DataIO.download(`tasks-${DataIO.stamp()}.csv`, DataIO.toCSV(items), "text/csv;charset=utf-8");
    this.toast(`Exported ${items.length} ${items.length === 1 ? "task" : "tasks"} to CSV.`, { type: "success" });
  }

  backup() {
    const data = DataIO.makeBackup(this.list, this.prefs);
    DataIO.download(`tasks-backup-${DataIO.stamp()}.json`, JSON.stringify(data, null, 2), "application/json");
    this.toast("Backup downloaded. Keep the file somewhere safe.", { type: "success" });
  }

  /** Reads the chosen backup file, checks it, asks for confirmation, then replaces all data. */
  async handleRestoreFile() {
    const input = this.dom.restoreFile;
    const file = input.files && input.files[0];
    input.value = ""; // allows choosing the same file again later
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return this.toast("That file is too large to be a backup (over 5 MB).", { type: "error" });

    try {
      const parsed = DataIO.parseBackup(await file.text());
      const current = this.list.items.length;
      const ok = await this.confirm(
        "Restore this backup?",
        `This replaces your ${current} current ${current === 1 ? "task" : "tasks"} with ${parsed.tasks.length} from "${file.name}". Tip: back up your current data first.`,
        "Restore"
      );
      if (!ok) return;
      this.list.replaceAll(parsed.tasks, parsed.categories);
      this.prefs = { ...parsed.prefs, theme: this.prefs.theme, view: this.prefs.view };
      this.savePrefs();
      this.expanded.clear();
      this.render();
      const skipped = parsed.skipped
        ? ` (${parsed.skipped} unreadable ${parsed.skipped === 1 ? "entry" : "entries"} skipped)`
        : "";
      this.toast(`Restored ${parsed.tasks.length} tasks${skipped}.`, { type: "success" });
    } catch (error) {
      this.toast(error.message || "Could not read that file.", { type: "error" });
    }
  }

  async enableDesktopReminders() {
    const result = await this.reminders.requestPermission();
    const messages = {
      granted: ["Desktop reminders are on.", "success"],
      denied: ["Desktop reminders are blocked. You can allow them in your browser's site settings. Reminders still appear on this page.", "error"],
      default: ["Desktop reminders were not turned on. Reminders still appear on this page.", "info"],
      unsupported: ["This browser does not support desktop reminders. Reminders still appear on this page.", "error"],
    };
    const [message, type] = messages[result] || messages.default;
    this.toast(message, { type });
  }

  // =================================================================
  // Confirm dialog and toasts
  // =================================================================

  /** Shows the confirm dialog and resolves to true if the user confirms. */
  confirm(title, text, okLabel = "Confirm") {
    const dialog = this.dom.confirmDialog;
    dialog.querySelector("#confirm-title").textContent = title;
    dialog.querySelector("#confirm-text").textContent = text;
    dialog.querySelector("#confirm-ok").textContent = okLabel;
    dialog.returnValue = "";
    dialog.showModal();
    dialog.querySelector('button[value="cancel"]').focus(); // the safe choice has focus
    return new Promise((resolve) => {
      // The answer is taken from the button click itself. Waiting for the dialog's
      // "close" event is not enough on its own: browsers can deliver it late.
      const finish = (answer) => {
        dialog.removeEventListener("click", onClick);
        dialog.removeEventListener("close", onClose);
        if (dialog.open) dialog.close();
        resolve(answer);
      };
      const onClick = (e) => {
        const btn = e.target.closest("button[value]");
        if (btn) {
          e.preventDefault();
          finish(btn.value === "ok");
        }
      };
      // Esc or a click on the backdrop. A late "close" event left over from the
      // previous question arrives while the dialog is open again, so it is ignored.
      const onClose = () => {
        if (!dialog.open) finish(false);
      };
      dialog.addEventListener("click", onClick);
      dialog.addEventListener("close", onClose);
    });
  }

  /**
   * Shows a small message in the corner.
   * options: { title, type: "info"|"success"|"error"|"reminder", timeout (ms, 0 = stays), action: { label, run } }
   */
  toast(message, { title = "", type = "info", timeout = 5000, action = null } = {}) {
    const body = el("div", { className: "toast-body" }, [title ? el("strong", { text: title }) : null, el("span", { text: message })]);
    const node = el("div", { className: `toast ${type}`, attrs: { role: type === "error" ? "alert" : "status" } }, [body]);
    const close = () => {
      node.classList.add("leaving");
      setTimeout(() => node.remove(), 250);
    };
    if (action) {
      node.append(
        el("button", {
          type: "button",
          className: "btn btn-ghost",
          text: action.label,
          onclick: () => {
            action.run();
            close();
          },
        })
      );
    }
    node.append(el("button", { type: "button", className: "toast-close", text: "✕", attrs: { "aria-label": "Dismiss" }, onclick: close }));
    this.dom.toasts.append(node);
    while (this.dom.toasts.children.length > 4) this.dom.toasts.firstElementChild.remove();
    if (timeout) setTimeout(close, timeout);
  }
}

// ===== Start the app =====
const store = new TodoStore();
const app = new TodoApp(new TodoList(store), store);
app.init();
