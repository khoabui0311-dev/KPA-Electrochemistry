// A copy of unsaved work, kept in this browser on this computer, for a crash, a closed tab or a power cut. It is a project
// file like that of Save project and is opened with the same checks. Every window keeps its own copy and holds a lock while
// it lives: a copy without a window is work that was left behind. A browser does not tell whether a download was written, so a copy goes
// only when the user confirms the saved file, when that file is opened, or after a confirmed "without saving".
const DB = 'kpa-electrochemistry', STORE = 'recovery', LOCK = 'kpa-recovery-';
const KEEP_DAYS = 30, WAIT = 1500;

/* the copies that no living window owns, newest first; those past their time are named for removal */
export function leftBehind(copies, alive, now = Date.now()) {
  const free = copies.filter(c => !alive.includes(c.id)).sort((a, b) => b.at - a.at), old = c => now - c.at > KEEP_DAYS * 864e5;
  return { offer: free.filter(c => !old(c)), expired: free.filter(old).map(c => c.id) };
}

const request = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
/* IndexedDB as {list, get, put, remove}; list leaves the project text out */
export async function browserStore(idb = globalThis.indexedDB) {
  const open = idb.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
  const db = await request(open);
  const run = (mode, fn) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode); let out;
    tx.oncomplete = () => resolve(out); tx.onerror = tx.onabort = () => reject(tx.error || new Error('storage failed'));
    fn(tx.objectStore(STORE), v => { out = v; });
  });
  return {
    list: () => run('readonly', (s, give) => { const all = []; s.openCursor().onsuccess = e => { const c = e.target.result; if (!c) return give(all); const { text, ...rest } = c.value; all.push(rest); c.continue(); }; }),
    get: id => run('readonly', (s, give) => { s.get(id).onsuccess = e => give(e.target.result || null); }),
    put: c => run('readwrite', s => { s.put(c); }), remove: id => run('readwrite', s => { s.delete(id); }),
  };
}
const browserLocks = { hold: name => new Promise(resolve => { navigator.locks.request(name, () => { resolve(); return new Promise(() => {}); }); }), held: async () => (await navigator.locks.query()).held.map(l => l.name) };

/* make(): {name, about, text} of the present work, asked for only when a copy is written.
   changed({at} | {pending} | {error} | {}): what the screen should say about the copy. {at} is said only when the copy holds the
   latest state; a failure stays until a copy was written */
export function createRecovery({ make, changed, store = browserStore, locks = browserLocks, id = crypto.randomUUID(), wait = WAIT }) {
  let turn = 0, timer = null, last = null, pause = wait, want, failed = false;
  // one step after the other: a removal never overtakes the writing before it
  let line = (async () => { const s = await store(); await locks.hold(LOCK + id); return s; })();
  const ready = line;
  ready.catch(() => {});
  const next = fn => { const p = line.then(() => ready).then(fn); line = p.catch(() => {}); return p; };
  const write = () => { timer = null; const mine = turn; return next(async s => {
    if (mine !== turn) return false;
    const from = Date.now(), state = want, c = { id, at: from, ...make() };
    pause = Math.max(wait, 20 * (Date.now() - from));                          // a large project is copied less often
    await s.put(c);
    if (mine !== turn) return false;
    failed = false; last = c.at; changed(state === want ? { at: c.at } : { pending: true }); return true;
  }).catch(error => { if (mine === turn) { failed = true; changed({ error }); } return false; }); };
  return {
    /* the work may have changed: a copy follows shortly, at most one per wait. state: a text that differs when the work does */
    touch(state) { const news = last === null || state !== want; want = state; if (news && !failed) changed({ pending: true }); timer ??= setTimeout(write, pause); },
    pending: () => timer !== null,
    /* -> true when the copy was written */
    flush() { clearTimeout(timer); return write(); },
    /* nothing is unsaved any more */
    clear() { turn++; clearTimeout(timer); timer = null; changed({}); last = null; want = undefined; failed = false; return next(s => s.remove(id)).catch(() => {}); },
    async offers() {
      return next(async s => { const alive = (await locks.held()).filter(n => n.startsWith(LOCK)).map(n => n.slice(LOCK.length)), r = leftBehind(await s.list(), alive); for (const x of r.expired) await s.remove(x); return r.offer; });
    },
    get: which => next(s => s.get(which)),
    remove: which => next(s => s.remove(which)),
  };
}
