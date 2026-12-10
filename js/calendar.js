// =====================================================================
// calendar.js — CalendarView: draws a monthly grid with each task on its
// due date. Clicking a task opens it; clicking a day adds a task on that day.
// =====================================================================

class CalendarView {
  static MAX_CHIPS = 3; // tasks shown per day before "+N more"

  /**
   * @param container  element to draw into
   * @param list       the TodoList
   * @param handlers   { onOpenTask(id), onAddOnDate(dateKey) }
   */
  constructor(container, list, handlers) {
    this.container = container;
    this.list = list;
    this.handlers = handlers;
    const now = new Date();
    this.year = now.getFullYear();
    this.month = now.getMonth(); // 0–11
  }

  /** Moves by `delta` months (−1 = previous, +1 = next). */
  shift(delta) {
    const d = new Date(this.year, this.month + delta, 1);
    this.year = d.getFullYear();
    this.month = d.getMonth();
    this.render();
  }

  goToday() {
    const now = new Date();
    this.year = now.getFullYear();
    this.month = now.getMonth();
    this.render();
  }

  /** Title for the header, e.g. "December 2026". */
  get title() {
    return new Date(this.year, this.month, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }

  render() {
    const grid = this.container;
    grid.replaceChildren();

    // Weekday headings, Monday first.
    const monday = new Date(2024, 0, 1); // a known Monday
    for (let i = 0; i < 7; i++) {
      const name = new Date(monday.getFullYear(), 0, 1 + i).toLocaleDateString(undefined, { weekday: "short" });
      grid.append(el("div", { className: "cal-weekday", text: name }));
    }

    // Start on the Monday on or before the 1st, and fill 6 weeks.
    const first = new Date(this.year, this.month, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(this.year, this.month, 1 - offset);
    const today = toDateKey(new Date());
    const now = new Date();

    for (let i = 0; i < 42; i++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = toDateKey(date);
      const tasks = this.list.tasksOn(key);
      const cell = el("div", {
        className:
          "cal-day" + (date.getMonth() !== this.month ? " other-month" : "") + (key === today ? " today" : ""),
        dataset: { date: key },
      });

      const addBtn = el("button", {
        type: "button",
        className: "cal-date",
        text: String(date.getDate()),
        title: "Add a task on this day",
        attrs: { "aria-label": `Add a task on ${formatDue(key)}` },
        dataset: { action: "add-on", date: key },
      });
      cell.append(addBtn);

      tasks.slice(0, CalendarView.MAX_CHIPS).forEach((task) => {
        cell.append(
          el("button", {
            type: "button",
            className:
              `cal-chip prio-${task.priority}` + (task.done ? " done" : "") + (task.isOverdue(now) ? " overdue" : ""),
            text: (task.dueTime ? task.dueTime + " " : "") + task.title,
            title: `${task.title} — ${LABELS.status[task.status]}`,
            dataset: { action: "open", id: task.id },
          })
        );
      });
      if (tasks.length > CalendarView.MAX_CHIPS) {
        cell.append(
          el("button", {
            type: "button",
            className: "cal-more",
            text: `+${tasks.length - CalendarView.MAX_CHIPS} more`,
            dataset: { action: "day", date: key },
          })
        );
      }
      grid.append(cell);
    }
  }

  /** One click listener on the grid handles every button inside it. */
  attach() {
    this.container.addEventListener("click", (event) => {
      const btn = event.target.closest("button[data-action]");
      if (!btn) return;
      if (btn.dataset.action === "open") this.handlers.onOpenTask(btn.dataset.id);
      else if (btn.dataset.action === "add-on") this.handlers.onAddOnDate(btn.dataset.date);
      else if (btn.dataset.action === "day") this.handlers.onShowDay(btn.dataset.date);
    });
  }
}
