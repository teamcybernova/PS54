// THE SIMULATED CLOCK. Everything that happens is a job with a time. The clock jumps from job to job, waits for
// each one to finish and stands still while it runs. So nothing depends on how fast the computer is, and the
// same seed gives the same run.
//
// install() replaces Date, setTimeout and setInterval in this process only. The backend is started after that, so
// all its timers follow this clock without a change in its code. The real app never loads this file.

const RealDate = globalThis.Date;
const real = {
  setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval,
};
const realNow = () => performance.now();
const MAX_LAG_MS = 1000; // further behind than this: do not try to catch up

export class SimClock {
  #jobs = []; // a heap: the earliest job is the first
  #count = 0; // jobs at the same time run in the order in which they were added
  #wake = null;
  #anchor = { real: 0, sim: 0 };
  #stopped = false;
  #activeMs = 0;

  // speed: simulated seconds in one real second. Infinity: as fast as possible.
  constructor({ startAt, speed = 60, onError = (error) => { throw error; } }) {
    this.startAt = startAt;
    this.now = startAt;
    this.speed = speed;
    this.paused = false;
    this.onError = onError;
  }

  // ---- Jobs ----

  at(time, work) {
    const job = { time: Math.max(time, this.now), order: this.#count++, work, isCancelled: false };
    this.#push(job);
    return job;
  }
  after(ms, work) { return this.at(this.now + ms, work); }
  cancel(job) { if (job) job.isCancelled = true; }

  // Again and again. The next time is counted from the last one, so it never drifts.
  every(ms, work, first = ms) {
    const repeat = { isCancelled: false };
    const plan = (time) => {
      repeat.job = this.at(time, async () => {
        if (repeat.isCancelled) return;
        plan(time + Math.max(1, ms)); // before the work, like a real interval
        await work();
      });
    };
    plan(this.now + first);
    return repeat;
  }

  // ---- Running ----

  async run(until) {
    this.#setAnchor();
    while (!this.#stopped) {
      if (this.paused) {
        await new Promise((resolve) => { this.#wake = resolve; });
        this.#setAnchor();
        continue;
      }
      const job = this.#first();
      const time = Math.min(job?.time ?? until, until);
      if (!(await this.#waitFor(time))) continue; // paused or another speed: look again
      this.now = time;
      if (!job || job.time > until) break;
      this.#pop();
      try {
        await job.work();
      } catch (error) {
        this.onError(error);
      }
      await new Promise(setImmediate); // lets the web page and everything that was started finish
    }
    this.#countActive();
  }

  pause() { this.#countActive(); this.paused = true; this.#ring(); }
  resume() {
    this.#anchor = { real: realNow(), sim: this.now }; // the pause does not count
    this.paused = false;
    this.#ring();
  }
  setSpeed(speed) { this.#setAnchor(); this.speed = speed; this.#ring(); }
  stop() { this.#stopped = true; this.#ring(); }

  // The speed that was really reached, without the pauses.
  get reachedSpeed() {
    const ms = this.#activeMs + (this.paused ? 0 : realNow() - this.#anchor.real);
    return ms > 0 ? (this.now - this.startAt) / ms : 0;
  }

  #ring() { this.#wake?.(); this.#wake = null; }
  #countActive() {
    if (this.paused) return;
    this.#activeMs += realNow() - this.#anchor.real;
    this.#anchor = { real: realNow(), sim: this.now };
  }
  #setAnchor() {
    if (this.#anchor.real && !this.paused) this.#countActive();
    this.#anchor = { real: realNow(), sim: this.now };
  }

  // Returns false when something else must be looked at first.
  async #waitFor(time) {
    if (this.speed === Infinity) return true;
    const ms = (time - this.#anchor.sim) / this.speed - (realNow() - this.#anchor.real);
    if (ms < -MAX_LAG_MS) this.#setAnchor();
    if (ms < 2) return true;
    let timer;
    const isOver = await Promise.race([
      new Promise((resolve) => { timer = real.setTimeout(resolve, ms, true); }),
      new Promise((resolve) => { this.#wake = () => resolve(false); }),
    ]);
    real.clearTimeout(timer);
    return isOver;
  }

  // ---- The heap ----

  #isBefore(a, b) { return a.time < b.time || (a.time === b.time && a.order < b.order); }
  #first() {
    while (this.#jobs[0]?.isCancelled) this.#pop();
    return this.#jobs[0];
  }
  #push(job) {
    const jobs = this.#jobs;
    let i = jobs.push(job) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.#isBefore(jobs[i], jobs[parent])) break;
      [jobs[i], jobs[parent]] = [jobs[parent], jobs[i]];
      i = parent;
    }
  }
  #pop() {
    const jobs = this.#jobs;
    const last = jobs.pop();
    if (jobs.length === 0) return;
    jobs[0] = last;
    for (let i = 0; ;) {
      let least = i;
      for (const child of [2 * i + 1, 2 * i + 2]) if (child < jobs.length && this.#isBefore(jobs[child], jobs[least])) least = child;
      if (least === i) return;
      [jobs[i], jobs[least]] = [jobs[least], jobs[i]];
      i = least;
    }
  }

  // ---- In place of the real clock ----

  install() {
    const clock = this;
    globalThis.Date = new Proxy(RealDate, {
      construct: (target, args) => (args.length > 0 ? new target(...args) : new target(clock.now)),
      apply: () => new RealDate(clock.now).toString(),
      get: (target, name) => (name === "now" ? () => clock.now : target[name]),
    });
    // What Node gives back is an object with these functions.
    const handle = (start) => {
      const timer = { isSimulated: true, job: start(), ref: () => timer, unref: () => timer, hasRef: () => true, refresh: () => { clock.cancel(timer.job); timer.job = start(); return timer; } };
      return timer;
    };
    const clear = (timer) => {
      if (!timer?.isSimulated) return real.clearTimeout(timer);
      clock.cancel(timer.job); // of an interval: the whole repetition
    };
    globalThis.setTimeout = (work, ms = 0, ...args) => handle(() => clock.after(Number(ms) || 1, () => work(...args)));
    globalThis.setInterval = (work, ms = 0, ...args) => handle(() => clock.every(Number(ms) || 1, () => work(...args)));
    globalThis.clearTimeout = clear;
    globalThis.clearInterval = clear;
  }

  uninstall() {
    globalThis.Date = RealDate;
    Object.assign(globalThis, real);
  }
}
