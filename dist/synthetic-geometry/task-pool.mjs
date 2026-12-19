// A limit change never interrupts an active task. Pending tasks keep FIFO order.
export function createTaskPool({ limit = 1, onChange = () => {} } = {}) {
  let maximum = 1, active = 0, paused = false, cancelled = false;
  const pending = [];
  const notify = () => onChange({ active, pending:pending.length, limit:maximum, paused, cancelled });
  function pump() {
    while (!paused && !cancelled && active < maximum && pending.length) {
      const task = pending.shift();
      active++;
      Promise.resolve().then(task.run).then(task.resolve, task.reject).finally(() => { active--; notify(); pump(); });
    }
    notify();
  }
  function setLimit(value) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) throw RangeError('parallelism must be an integer from 1 to 10');
    maximum = parsed; pump();
  }
  setLimit(limit);
  return {
    enqueue(run) { if (cancelled) return Promise.resolve({ cancelled:true }); return new Promise((resolve,reject) => { pending.push({ run,resolve,reject }); pump(); }); },
    setLimit,
    pause() { paused = true; notify(); },
    resume() { if (!cancelled) { paused = false; pump(); } },
    cancel() { cancelled = true; while (pending.length) pending.shift().resolve({ cancelled:true }); notify(); },
  };
}
