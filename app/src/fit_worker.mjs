// Runs one circuit fit away from the page, so the page stays usable and a fit can be stopped.
import { solve } from './fit.mjs';
self.onmessage = e => { try { self.postMessage(solve(e.data)); } catch (err) { self.postMessage({ error: err.message }); } };
