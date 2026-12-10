// =====================================================================
// reminders.js — ReminderService: checks deadlines while the app is open.
// A reminder is shown once per deadline, REMIND_BEFORE_MIN minutes before
// it (or as soon as the app sees it, if that moment has already passed).
// =====================================================================

class ReminderService {
  static REMIND_BEFORE_MIN = 15;
  static CHECK_EVERY_MS = 30 * 1000;

  /**
   * @param list   the TodoList
   * @param notify function(title, message, task) that shows the reminder on the page
   */
  constructor(list, notify) {
    this.list = list;
    this.notify = notify;
    this.timer = null;
  }

  start() {
    this.check();
    this.timer = setInterval(() => this.check(), ReminderService.CHECK_EVERY_MS);
  }

  /** True when the browser supports desktop notifications. */
  get supported() {
    return "Notification" in window;
  }

  /** Asks the user for desktop notification permission. Returns the result. */
  async requestPermission() {
    if (!this.supported) return "unsupported";
    try {
      return await Notification.requestPermission();
    } catch {
      return "denied";
    }
  }

  /**
   * Finds open tasks whose deadline is within the reminder window and that
   * have not been reminded for that deadline yet. Tasks overdue by more than
   * a day are not reminded again; the dashboard already shows them as overdue.
   */
  check(now = new Date()) {
    const windowMs = ReminderService.REMIND_BEFORE_MIN * 60 * 1000;
    const dayMs = 24 * 60 * 60 * 1000;
    let changed = false;

    for (const task of this.list.items) {
      const due = task.dueAt;
      if (task.done || !due) continue;
      const key = `${task.dueDate} ${task.dueTime}`;
      if (task.remindedFor === key) continue;
      const msLeft = due - now;
      if (msLeft > windowMs || msLeft < -dayMs) continue;

      const minutes = Math.round(msLeft / 60000);
      const when =
        msLeft <= 0 ? "is now overdue" : minutes <= 1 ? "is due in about a minute" : `is due in ${minutes} minutes`;
      this.notify("Deadline reminder", `"${task.title}" ${when}.`, task);
      this.showDesktop(`"${task.title}" ${when}.`);
      task.remindedFor = key;
      changed = true;
    }
    if (changed) this.list.save();
  }

  /** Shows a system notification too, if the user allowed it. */
  showDesktop(message) {
    try {
      if (this.supported && Notification.permission === "granted") {
        new Notification("Task reminder", { body: message });
      }
    } catch {
      // Some browsers only allow notifications from a service worker; the in-page reminder still shows.
    }
  }
}
