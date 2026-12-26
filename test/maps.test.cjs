const assert = require('assert');
global.location = { origin: 'http://localhost' };
const maps = require('../web/maps.js');
const ids = d => maps.liteLayers(d).map(l => l.id);
assert.deepEqual(ids(true), ids(false), 'ambos modos comparten capas');
assert.equal(new Set(ids(true)).size, ids(true).length);
const tiles = maps.tilesAlong([{ lat: -0.93, lon: -78.61 }, { lat: -0.6, lon: -78.4 }], [14]);
assert(tiles.includes('14/4614/8234'), 'cubre el inicio');
// Sin huecos: con solo dos puntos, cada columna intermedia tiene imágenes.
const cols = new Set(tiles.map(t => +t.split('/')[1]));
for (let x = Math.min(...cols); x <= Math.max(...cols); x++) assert(cols.has(x), 'columna ' + x);
assert(tiles.length < 200);
const run = async () => {
  let active = 0, peak = 0, seen = 0;
  global.fetch = async () => { peak = Math.max(peak, ++active); await new Promise(r => setTimeout(r, 1)); active--; return { ok: true, arrayBuffer: async () => new ArrayBuffer(10) }; };
  const r = await maps.save([{ lat: -0.93, lon: -78.61 }], d => { seen = d; });
  assert(peak <= 4); assert.equal(seen, r.tiles + 6);
  global.fetch = async () => ({ ok: false });
  await assert.rejects(maps.save([{ lat: -0.93, lon: -78.61 }], () => {}), /conexión/);
  console.log('maps ok');
};
run();
