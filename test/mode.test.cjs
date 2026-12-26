const assert = require('assert'), fs = require('fs'), vm = require('vm'), path = require('path');
const code = fs.readFileSync(path.join(__dirname, '../web/mode.js'), 'utf8');
function open({ saved, system, android }) {
  const store = { 'rally-mode': saved }, events = [], root = { dataset: {} };
  const media = { matches: system, addEventListener: (_, fn) => { media.change = fn; } };
  const window = { matchMedia: () => media, dispatchEvent: e => events.push(e.type), AndroidRally: android };
  vm.runInNewContext(code, { window, AndroidRally: android, Event: class { constructor(t) { this.type = t; } },
    document: { documentElement: root, querySelector: () => null },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } });
  return { mode: window.rallyMode, root, media, events, store };
}
let t = open({ system: false });
assert.equal(t.root.dataset.mode, 'light');
t.media.matches = true; t.media.change();
assert.equal(t.root.dataset.mode, 'dark', 'sigue al sistema cuando cambia');
t.mode.set('light');
assert.equal(t.root.dataset.mode, 'light'); assert.equal(t.store['rally-mode'], 'light');
t.media.change();
assert.equal(t.root.dataset.mode, 'light', 'un modo fijo ignora al sistema');
assert.equal(open({ saved: 'dark', system: false }).root.dataset.mode, 'dark');
assert.equal(open({ saved: 'roto', system: false }).mode.mode, 'auto');
const saved = [];
t = open({ system: false, android: { systemDark: () => true, saveMode: m => saved.push(m) } });
assert.equal(t.root.dataset.mode, 'dark', 'en el APK manda Android');
t.mode.set('light'); assert.deepEqual(saved, ['light']);
console.log('mode ok');
