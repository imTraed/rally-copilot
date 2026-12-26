const assert = require('assert');
const M = require('../web/race-view.js');
// Ruta en metros: 300 al norte, 300 al este y 300 al sur, con puntos cada 10 m.
const k = 111195, raw = [];
for (let i = 0; i <= 30; i++) raw.push([i * 10, 0]);
for (let i = 1; i <= 30; i++) raw.push([300, i * 10]);
for (let i = 1; i <= 30; i++) raw.push([300 - i * 10, 300]);
const points = raw.map(([n, e]) => ({ lat: n / k, lon: e / k }));
const route = { points, n: points.length, cum: points.map((_, i) => i * 10), totalM: 900, waypoints: [{ name: 'Control 1', alongM: 450, offRouteM: 3 }, { name: 'Lejos', alongM: 100, offRouteM: 800 }] };
const turns = M.turns(route);
assert.equal(turns.length, 2, JSON.stringify(turns));
assert(turns.every(t => t.angle > 80 && t.angle < 100)); assert(Math.abs(turns[0].alongM - 300) <= 15);
let n = M.next(route, turns, 0);
assert.equal(n.text, 'Curva cerrada a la derecha'); assert(Math.abs(n.distM - 300) <= 15);
assert.equal(M.next(route, turns, 330).text, 'Control 1');
assert.equal(M.next(route, turns, 700).kind, 'end');
// El zigzag del GPS en una recta no son curvas.
const noisy = Array.from({ length: 60 }, (_, i) => ({ lat: i * 10 / k, lon: (i % 2 ? 2 : -2) / k }));
assert.equal(M.turns({ points: noisy, n: 60, cum: noisy.map((_, i) => i * 10), totalM: 590 }).length, 0);
assert.equal(M.autoColor(12), 'black'); assert.equal(M.autoColor(22), 'white'); assert.equal(M.autoColor(5), 'white');
console.log('OK: curvas, controles, final y color por hora.');
// La página carga todos los archivos juntos: un nombre global repetido descarta el archivo entero.
const fs = require('fs'), path = require('path'), web = path.join(__dirname, '../web');
const files = [...fs.readFileSync(path.join(web, 'index.html'), 'utf8').matchAll(/<script src="([\w-]+\.js)\?/g)].map(m => m[1]), owner = {};
assert(files.includes('race-view.js') && files.length > 8);
for (const file of files) for (const [, name] of fs.readFileSync(path.join(web, file), 'utf8').matchAll(/^(?:const|let|class|function)\s+([\w$]+)/gm)) {
  assert(!owner[name], `${name} está en ${owner[name]} y en ${file}`); owner[name] = file;
}
console.log('OK: sin nombres repetidos entre archivos.');
