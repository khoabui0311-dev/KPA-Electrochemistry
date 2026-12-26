// Runs one workflow away from the page, so the page stays usable and a long run can be stopped (the worker is ended).
import { workflow } from './registry.mjs';
import { execute } from './workflow.mjs';
self.onmessage = async e => {
  try { self.postMessage({ result: await execute(workflow(e.data.id), e.data, progress => self.postMessage({ progress })) }); } catch (err) { self.postMessage({ error: err.message }); }
};
