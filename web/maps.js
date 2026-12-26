/* Fondos de mapa. «Ligero» es un diseño propio sobre los datos libres de OpenFreeMap (OpenStreetMap). */
const RallyMaps = {
  glyphs: location.origin + '/api/glyphs/{fontstack}/{range}.pbf',

  /** Pocas capas, caminos y senderos bien visibles: lo que hace falta para no perderse. */
  liteLayers(dark) {
    const c = dark
      ? { land: '#17191e', wood: '#1d2620', ice: '#2b323b', water: '#22384a', build: '#23262d', minor: '#4a505b', major: '#7b8290', edge: '#17191e', track: '#c39a68', path: '#d9b48a', text: '#d5d9e0', halo: '#17191e', wtext: '#8fb4d0' }
      : { land: '#f3f4ec', wood: '#d9e6c8', ice: '#e8f1f5', water: '#a9d0e6', build: '#dfe0d6', minor: '#ffffff', major: '#ffd27a', edge: '#b9bcae', track: '#8a5a22', path: '#7a4a18', text: '#2a2d24', halo: '#f3f4ec', wtext: '#2b6485' };
    const src = { source: 'lite-src' }, zoom = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
    const cls = (...names) => ['match', ['get', 'class'], names, true, false], round = { 'line-cap': 'round', 'line-join': 'round' };
    const road = (id, names, color, width, extra = {}) => ({ id, type: 'line', ...src, 'source-layer': 'transportation', filter: cls(...names), layout: { ...round }, paint: { 'line-color': color, 'line-width': width }, ...extra });
    const minor = ['minor', 'service', 'tertiary'], major = ['motorway', 'trunk', 'primary', 'secondary'];
    const minorW = zoom(9, 0.5, 13, 1.6, 17, 9), majorW = zoom(6, 0.8, 11, 2.2, 17, 13);
    const label = (id, layer, size, color, extra) => ({ id, type: 'symbol', ...src, 'source-layer': layer,
      paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.6 }, ...extra,
      layout: { 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': size, 'text-max-width': 8, ...extra?.layout } });
    return [
      { id: 'lite-land', type: 'background', paint: { 'background-color': c.land } },
      { id: 'lite-wood', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('wood', 'grass', 'wetland'), paint: { 'fill-color': c.wood, 'fill-opacity': ['match', ['get', 'class'], 'wood', 1, 0.45] } },
      { id: 'lite-ice', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('ice'), paint: { 'fill-color': c.ice } },
      { id: 'lite-water', type: 'fill', ...src, 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'lite-river', type: 'line', ...src, 'source-layer': 'waterway', layout: { ...round }, paint: { 'line-color': c.water, 'line-width': zoom(8, 0.6, 14, 2, 17, 5) } },
      { id: 'lite-build', type: 'fill', ...src, 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.build } },
      road('lite-minor-edge', minor, c.edge, zoom(9, 0.8, 13, 2.8, 17, 11), { minzoom: 10 }),
      road('lite-major-edge', major, c.edge, zoom(6, 1.4, 11, 3.6, 17, 15)),
      road('lite-minor', minor, c.minor, minorW, { minzoom: 9 }),
      road('lite-major', major, c.major, majorW),
      road('lite-track', ['track'], c.track, zoom(11, 1, 14, 2, 17, 4), { minzoom: 11, paint: { 'line-color': c.track, 'line-width': zoom(11, 1, 14, 2, 17, 4), 'line-dasharray': [4, 2] }, layout: {} }),
      road('lite-path', ['path'], c.path, 1, { minzoom: 12, paint: { 'line-color': c.path, 'line-width': zoom(12, 1, 14, 1.8, 17, 3.2), 'line-dasharray': [1.6, 1.4] }, layout: {} }),
      label('lite-road-name', 'transportation_name', 12, c.text, { minzoom: 13, layout: { 'symbol-placement': 'line' } }),
      label('lite-water-name', 'waterway', 12, c.wtext, { minzoom: 12, layout: { 'symbol-placement': 'line' } }),
      label('lite-peak', 'mountain_peak', 12, c.text, { minzoom: 10, layout: { 'text-field': ['concat', '▲ ', ['coalesce', ['get', 'name'], ''], ['case', ['has', 'ele'], ['concat', '\n', ['to-string', ['get', 'ele']], ' m'], '']] } }),
      label('lite-place', 'place', zoom(8, 12, 14, 17), c.text, { filter: cls('city', 'town', 'village', 'hamlet', 'suburb'), layout: { 'text-font': ['Noto Sans Bold'] } })
    ];
  },

  /** Modo carrera: solo caminos, sin nombres ni rellenos. En pantallas AMOLED lo negro apenas gasta. */
  raceLayers(black) {
    const c = black ? { land: '#000000', road: '#4a4f58', trail: '#6b6250' } : { land: '#ffffff', road: '#8f959e', trail: '#a08a66' };
    const line = (id, names, color, ...width) => ({ id, type: 'line', source: 'lite-src', 'source-layer': 'transportation', filter: ['match', ['get', 'class'], names, true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], ...width] } });
    return [
      { id: 'race-land', type: 'background', paint: { 'background-color': c.land } },
      line('race-trail', ['track', 'path'], c.trail, 12, 0.6, 17, 3),
      line('race-road', ['minor', 'service', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'], c.road, 9, 0.6, 17, 5)
    ];
  },

  styles(origin) {
    const world = [-180, -85.051129, 180, 85.051129];
    const all = {
      lite: { sources: { 'lite-src': { type: 'vector', tiles: [origin + '/api/tiles/lite/{z}/{x}/{y}.pbf'], maxzoom: 14, bounds: world, attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · Datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' } },
        layers: this.liteLayers(true) },
      race: { layers: this.raceLayers(true) },
      tecnico: { sources: { 'tecnico-src': { type: 'raster', tiles: [origin + '/api/tiles/tecnico/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 17, bounds: world, attribution: 'Datos: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, SRTM | Mapa: © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC-BY-SA</a>)' } },
        layers: [{ id: 'tecnico-layer', type: 'raster', source: 'tecnico-src', paint: {} }] }
    };
    all.race.sources = all.lite.sources;   // mismos caminos: sirve el mapa guardado sin señal
    return all;
  },

  /** Imágenes del mapa ligero que cubren la ruta y sus alrededores, de lejos a cerca. */
  tilesAlong(points, zooms = [6, 7, 8, 9, 10, 11, 12, 13, 14]) {
    const found = new Set();
    const at = (lat, lon, z) => { const n = 2 ** z, r = lat * Math.PI / 180;
      return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n)]; };
    for (const z of zooms) {
      const cell = 360 / 2 ** z;
      points.forEach((p, i) => {
        // Entre dos puntos lejanos también hay que cubrir el tramo intermedio.
        const q = points[i + 1] || p, steps = Math.max(1, Math.ceil(Math.max(Math.abs(q.lat - p.lat), Math.abs(q.lon - p.lon)) / (cell / 2)));
        for (let s = 0; s < steps; s++) {
          const [x, y] = at(p.lat + (q.lat - p.lat) * s / steps, p.lon + (q.lon - p.lon) * s / steps, z), n = 2 ** z;
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (y + dy >= 0 && y + dy < n) found.add(`${z}/${(x + dx + n) % n}/${y + dy}`);
        }
      });
    }
    return [...found];
  },

  /** Límites que OpenFreeMap permite en cada descarga: 3000 imágenes, 50 MB y 4 a la vez. */
  async save(points, onProgress) {
    const tiles = this.tilesAlong(points);
    if (tiles.length > 3000) throw new Error('La ruta es muy larga para guardarla de una vez. Divídela en etapas.');
    const fonts = ['Noto Sans Regular', 'Noto Sans Bold'].flatMap(f => ['0-255', '256-511', '9472-9727'].map(r => `/api/glyphs/${encodeURIComponent(f)}/${r}.pbf`));
    const queue = [...fonts, ...tiles.map(t => `/api/tiles/lite/${t}.pbf`)], total = queue.length;
    let done = 0, bytes = 0, failed = 0;
    const worker = async () => {
      while (queue.length) {
        const url = queue.shift();
        try { const res = await fetch(url); if (!res.ok) throw 0; bytes += (await res.arrayBuffer()).byteLength; } catch (_) { failed++; }
        if (bytes > 50e6) { queue.length = 0; throw new Error('Se alcanzó el máximo de 50 MB. Divide la ruta en etapas.'); }
        if (failed > 20) { queue.length = 0; throw new Error('No hay buena conexión. Lo ya guardado se conserva: vuelve a intentarlo.'); }
        onProgress(++done, total);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (failed) throw new Error(`Faltaron ${failed} partes. Vuelve a tocar el botón para completarlas.`);
    return { tiles: tiles.length, megabytes: bytes / 1e6 };
  }
};
if (typeof module !== 'undefined') module.exports = RallyMaps;
