// Runs fits (or other calculations: `url` names the worker) one after another in a worker. A run that was stopped, or whose settings changed meanwhile, is thrown away.
export class FitRunner {
  constructor(changed, url = new URL('./fit_worker.mjs', import.meta.url)) { this.changed = changed; this.url = url; this.queue = []; this.now = null; this.worker = null; }
  get busy() { return this.now ? 1 + this.queue.length : 0; }
  /* tasks: [{id, job, done(answer)}] */
  add(tasks) { this.queue.push(...tasks); if (!this.now) this.next(); }
  next() {
    this.now = this.queue.shift() || null;
    if (!this.now) { this.changed(); return; }
    if (!this.worker) this.worker = new Worker(this.url, { type: 'module' });
    const task = this.now, end = answer => { if (this.now !== task) return; this.now = null; task.done(answer); this.next(); };
    this.worker.onmessage = e => { if (e.data?.progress !== undefined) { if (this.now === task) task.progress?.(e.data.progress); } else end(e.data); };
    this.worker.onerror = e => { e.preventDefault?.(); this.worker?.terminate(); this.worker = null; end({ error: `The calculation stopped: ${e.message || 'the calculation could not start'}.` }); };
    this.worker.postMessage(task.job);
    this.changed();
  }
  cancel() { this.worker?.terminate(); this.worker = null; this.queue = []; this.now = null; this.changed(); }
}
