const assert = require('assert');
global.RouteAhead = require('../web/race-view.js');
const D = require('../web/drill.js');
// Horquilla: ida y vuelta paralelas a 85 m y luego una recta limpia. Salirse en la horquilla caería en la otra pista.
const pts = [], lat0 = -1.2, m = 1 / 111195, add = (x, y) => pts.push({ lat: lat0 + y * m, lon: -78.5 + x * m / Math.cos(lat0 * Math.PI / 180) });
for (let y = 0; y <= 1000; y += 20) add(0, y); for (let y = 1000; y >= 0; y -= 20) add(85, y); for (let x = 105; x <= 2000; x += 20) add(x, -300);
const xy = p => [(p.lon + 78.5) / m * Math.cos(lat0 * Math.PI / 180), (p.lat - lat0) / m], cum = [0];
for (let i = 1; i < pts.length; i++) { const [a, b] = xy(pts[i - 1]), [c, d] = xy(pts[i]); cum.push(cum[i - 1] + Math.hypot(c - a, d - b)); }
const route = { points: pts, cum, n: pts.length, totalM: cum.at(-1), project(lat, lon) {
  const [x, y] = xy({ lat, lon }); let distM = Infinity;
  for (let i = 1; i < pts.length; i++) { const [a, b] = xy(pts[i - 1]), [c, d] = xy(pts[i]), l = (c - a) ** 2 + (d - b) ** 2 || 1, t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / l)); distM = Math.min(distM, Math.hypot(x - a - t * (c - a), y - b - t * (d - b))); }
  return { distM }; } };
const s = D.spot(route, 250); assert(s.clear >= 75, 'elige un sitio donde salirse sea salirse: ' + JSON.stringify(s));
assert.equal(D.at(0).offset, 0); assert.equal(D.at(10).offset, 1); assert(D.spot(route, 250, 35).clear >= 30); assert.equal(D.at(31).offset, 0); assert.equal(D.at(40), null);
const ok = { alerts: 5, rang: true, back: true, quiet: true };
assert.equal(D.result(ok, true, true)[0], 'Todo funcionó');
assert.equal(D.result({ ...ok, quiet: false }, true, true)[0], 'El reloj siguió sonando');
assert.equal(D.result({ ...ok, rang: false }, true, true)[0], 'El reloj no está conectado');
assert.equal(D.result({}, true, true)[0], 'No salió ningún aviso');
console.log('OK: simulacro de desvío.');
