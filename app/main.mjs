// KPA Electrochemistry: application entry point.
import { h, setStatus } from './src/dom.mjs';

const $ = id => document.getElementById(id);

async function quit() {
  try {
    const r = await fetch('/quit', { method: 'POST', headers: { 'X-KPA-Quit': '1' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    document.body.replaceChildren(h('main', { class: 'stopped' }, h('h1', {}, 'KPA Electrochemistry has stopped'), h('p', {}, 'You can close this tab.')));
  } catch (e) { setStatus(`Could not stop the app: ${e.message}. Close its console window instead.`, 'error'); }
}

$('toolbar').append(h('span', { class: 'gap' }), h('button', { type: 'button', id: 'quit', onclick: quit }, 'Quit'));
$('workspace').replaceChildren(h('p', { class: 'empty' }, 'Ready.'));
setStatus('Ready. Everything stays on this computer.');
