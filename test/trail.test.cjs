const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = { URL, window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '../web/trail.js'), 'utf8') + '\nthis.T = TrailMath;', context);
const { T } = context;
const route = eles => ({ n: eles.length, totalM: (eles.length - 1) * 100, cum: eles.map((_, i) => i * 100), points: eles.map(ele => ({ ele })) });

const c = T.climb([100, 102, 99, 101, 150, 148, 120].map(ele => ({ ele })));
assert.equal(c.up, 50); assert.equal(c.down, 30);
assert.equal(T.profile(route([null, null, null, 5])), null);
const p = T.profile(route([0, 100, null, 300]), 4);
assert.deepEqual([...p].map(Math.round), [0, 100, 200, 300]);
console.log('OK: desnivel sin ruido y perfil con huecos de altitud.');

assert.equal(T.wikilocId('https://loc.wiki/t/123?wa=sc'), '123');
assert.equal(T.wikilocId('https://es.wikiloc.com/rutas-senderismo/quilotoa-456'), '456');
for (const bad of ['https://wikiloc.com.malo.com/a-1', 'https://es.wikiloc.com/', 'hola', 'javascript:alert(1)']) assert.equal(T.wikilocId(bad), null);
console.log('OK: enlaces de Wikiloc largos, cortos y falsos.');
