// Injected before any page script (plain JS, not compiled).
// Fake clock + deterministic Math.random + localStorage preset.
(() => {
  const STEP = 1000 / 60;
  const BASE = Date.UTC(2026, 0, 15, 12, 0, 0); // midday UTC: avoids the "owl" (night) achievement
  const clock = { t: 0, rafQueued: 0 };
  window.__clock = clock;
  window.__frozenClock = true;   // the app draws the newest tick (alpha 1), no blend between ticks

  try {
    const preset = window.__preset || {};
    for (const k of Object.keys(preset)) localStorage.setItem(k, preset[k]);
  } catch (e) { /* storage unavailable */ }

  Math.random = () => 0.5;
  performance.now = () => clock.t;

  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(BASE + clock.t);
      else super(...args);
    }
    static now() { return BASE + clock.t; }
  }
  window.Date = FakeDate;

  // The footer shows the VERSION file (index.html %VERSION%). A release bump must not
  // move the pixel references, so every captured page shows the same placeholder.
  document.addEventListener('DOMContentLoaded', () => {
    const v = document.getElementById('version');
    if (v) v.textContent = 'v0.0.0';
  });

  let rafId = 0;
  let rafQueue = [];
  window.requestAnimationFrame = (cb) => {
    rafQueue.push({ id: ++rafId, cb });
    clock.rafQueued = rafQueue.length;
    return rafId;
  };
  window.cancelAnimationFrame = (id) => {
    rafQueue = rafQueue.filter((e) => e.id !== id);
    clock.rafQueued = rafQueue.length;
  };

  let timerId = 0;
  const timers = new Map();
  const addTimer = (cb, ms, args, repeat) => {
    const delay = Math.max(0, Number(ms) || 0);
    const id = ++timerId;
    timers.set(id, { id, cb, args, delay, repeat, due: clock.t + delay, seq: id });
    return id;
  };
  window.setTimeout = (cb, ms, ...args) => addTimer(cb, ms, args, false);
  window.setInterval = (cb, ms, ...args) => addTimer(cb, Math.max(1, Number(ms) || 0), args, true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };

  function runTimers() {
    for (let guard = 0; ; guard++) {
      if (guard > 10000) throw new Error('__tick: >10000 timers in one frame (self-re-arming setTimeout(fn, 0)?)');
      let next = null;
      for (const tm of timers.values()) {
        if (tm.due <= clock.t && (!next || tm.due < next.due || (tm.due === next.due && tm.seq < next.seq))) next = tm;
      }
      if (!next) return;
      if (next.repeat) { next.due += next.delay; next.seq = ++timerId; } else timers.delete(next.id);
      next.cb(...next.args);
    }
  }

  window.__tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const wall = RealDate.now();
      clock.t += STEP;
      runTimers();
      const q = rafQueue;
      rafQueue = [];
      for (const e of q) e.cb(clock.t);
      clock.rafQueued = rafQueue.length;
      if (RealDate.now() - wall > 2000) throw new Error('__tick: frame took >2s wall time (infinite loop?)');
    }
  };
})();
