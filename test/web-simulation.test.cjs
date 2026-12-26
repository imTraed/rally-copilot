const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const classes = new Set();
const context = {
  window: { addEventListener() {} },
  document: { body: { classList: { add: v => classes.add(v), remove: v => classes.delete(v) } } },
  setTimeout() {},
  clearTimeout() {},
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '../web/app.js'), 'utf8') +
  '\nthis.api = { RallyApp, RallyRoute, RallyGhostTracker };', context);
const { RallyApp, RallyRoute, RallyGhostTracker } = context.api;
const route = new RallyRoute('Test', [{ lat: 0, lon: 0 }, { lat: 0, lon: .1 }], []);
const app = Object.create(RallyApp.prototype);
Object.assign(app, { route, simElapsedSec: 0, simAlongM: 0, simIndex: 0, simSpeedKmh: 36, simOffsetM: 0 });
app.onPositionUpdate = (lat, lon, speed) => { app.position = { lat, lon, speed }; };
app.advanceSimulation(10);
assert.equal(app.simAlongM, 100);
const firstLon = app.position.lon;
app.simSpeedKmh = 72;
app.advanceSimulation(10);
assert.equal(app.simAlongM, 300);
assert(Math.abs(app.position.lon / firstLon - 3) < .00001);
app.simSpeedKmh = 0;
app.advanceSimulation(10);
assert.equal(app.simAlongM, 300);
assert.equal(app.simElapsedSec, 30);
app.simOffsetM = 85;
app.advanceSimulation(1);
assert(Math.abs(route.project(app.position.lat, app.position.lon).distM - 85) < .1);

const ghost = new RallyGhostTracker();
ghost.rivalBib = '12';
ghost.rivalTimes = [
  { piloto: 'Rival', checkpoint: 'CP1', alongM: 1000, secOfDay: 100 },
  { piloto: 'Rival', checkpoint: 'CP2', alongM: 2000, secOfDay: 200 },
];
let g = ghost.computeStatus(1500, 170, 36);
assert.equal(g.gapSec, 20);
assert.equal(g.requiredKmh, 60);
assert.equal(g.pace, 'behind');
g = ghost.computeStatus(1500, 170, 72);
assert.equal(g.pace, 'good');
assert.equal(ghost.computeStatus(1500, 140, 36).gapSec, -10);
assert.equal(ghost.computeStatus(1500, 210, 72).pace, 'unreachable');
assert.equal(ghost.computeStatus(500, 80, 36).gapSec, 30);
ghost.rivalTimes.pop();
assert.equal(ghost.computeStatus(500, 80, 36).active, false);

const field = () => ({ style: {} });
app.dom = Object.fromEntries(['statStatus', 'alertBanner', 'alertTitle', 'alertSub', 'alertArrow', 'alertBearing'].map(k => [k, field()]));
app.siren = { start() {}, stop() {} };
app.notifier = { startSpam() {}, stopSpam() {} };
app.triggerOffRouteAlert(85, 'N', 0);
assert(classes.has('off-route-active'));
app.clearOffRouteAlert();
assert(!classes.has('off-route-active'));
app.triggerOffRouteAlert(85, 'N', 0);
app.updateStatusOnRoute();
assert(!classes.has('off-route-active'));
// Empezar lejos no es un desvío; llegar a la ruta activa los avisos.
app.simulating = false; app.thresholdM = 40; app.armed = null;
assert(app.approaching(4684)); assert(app.approaching(300)); assert(!app.approaching(30)); assert(!app.approaching(300));
app.armed = null; assert(!app.approaching(200));
app.triggerOffRouteAlert(4684, 'E', 85); assert.equal(app.dom.alertTitle.innerText, 'Fuera de ruta · 4.7 km'); app.updateStatusOnRoute();
console.log('OK: movement, speed changes, stopped clock, deviation, rival gap, pace and full-screen alert.');

// Reacquire a real GPS fix far beyond the old local search window.
const longRoute = new RallyRoute('Long', Array.from({length:500},(_,i)=>({lat:0,lon:i*.0001})), []);
const reacquired = longRoute.project(0,.04,0,60);
assert(reacquired.distM < .01);
assert(reacquired.seg >= 399);
assert(longRoute.project(.001,.04,0,60).distM > 100);
console.log('OK: reacquisition compares against the full GPX without hiding genuine deviation.');
