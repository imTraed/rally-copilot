/** Modo carrera: solo la ruta y tres datos. Negro puro de día y blanco tenue de noche, siempre a la vista. */
const RouteAhead = {
  /** Punto de la ruta a cierta distancia del inicio. */
  at(route, m) {
    const c = route.cum; let lo = 0, hi = route.n - 1;
    m = Math.max(0, Math.min(route.totalM, m));
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (c[mid] <= m) lo = mid; else hi = mid; }
    const a = route.points[lo], b = route.points[hi], t = (m - c[lo]) / (c[hi] - c[lo] || 1);
    return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
  },

  /** Curvas de 40° o más. Se mide el rumbo 25 m antes y después, para que el ruido del GPS no invente curvas. */
  turns(route) {
    const step = 5, reach = 25, found = [];
    const heading = (a, b) => { const p = this.at(route, a), q = this.at(route, b);
      return Math.atan2((q.lon - p.lon) * Math.cos(p.lat * Math.PI / 180), q.lat - p.lat) * 180 / Math.PI; };
    for (let m = reach; m <= route.totalM - reach; m += step) {
      const angle = ((heading(m, m + reach) - heading(m - reach, m)) % 360 + 540) % 360 - 180;
      if (Math.abs(angle) < 40) continue;
      const last = found[found.length - 1];
      // Una vuelta en U puede salir como +179 y luego −179: es la misma curva.
      if (last && m - last.alongM <= 40 && (Math.sign(last.angle) === Math.sign(angle) || Math.min(Math.abs(last.angle), Math.abs(angle)) > 135)) {
        if (Math.abs(angle) > Math.abs(last.angle)) Object.assign(last, { alongM: m, angle });
      } else found.push({ alongM: m, angle });
    }
    return found;
  },

  /** Lo primero que viene: una curva, un punto marcado en el GPX o el final. */
  next(route, turns, alongM) {
    const ahead = x => x.alongM > alongM + 5;
    const turn = turns.find(ahead), point = route.waypoints.find(w => w.offRouteM <= 100 && ahead(w));
    if (point && (!turn || point.alongM <= turn.alongM)) return { distM: point.alongM - alongM, text: point.name, kind: 'point' };
    if (!turn) return { distM: Math.max(0, route.totalM - alongM), text: 'Final de la ruta', kind: 'end' };
    const side = turn.angle > 0 ? 'derecha' : 'izquierda', size = Math.abs(turn.angle);
    return { distM: turn.alongM - alongM, angle: turn.angle, kind: 'turn',
      text: size >= 135 ? `Vuelta cerrada a la ${side}` : size >= 75 ? `Curva cerrada a la ${side}` : `Curva a la ${side}` };
  },

  /** Negro de día y blanco de noche. */
  autoColor(hour) { return hour >= 6 && hour < 18 ? 'black' : 'white'; }
};

class RallyRaceView {
  constructor(app) {
    this.app = app; this.on = false; this.bearing = 0; this.movedAt = 0; this.screen = null;
    this.$ = id => document.getElementById(id);
    this.color = this.read('rally-race-color') || 'auto';
    this.$('race-color').onclick = () => {
      const next = this.shown() === 'black' ? 'white' : 'black';
      this.color = next === RouteAhead.autoColor(new Date().getHours()) ? 'auto' : next;
      this.store('rally-race-color', this.color); this.paint();
    };
    this.$('race-map').onclick = () => this.leave();
    this.$('race-end').onclick = () => this.$('settings-stop').onclick();
    this.$('map-race').onclick = () => this.enter();
    for (const id of ['race-wikiloc', 'race-check-open']) this.$(id).onclick = () => { this.$('race-check').hidden = true; window.AndroidRally?.openWikiloc?.(); };
    this.$('race-check-yes').onclick = () => { this.$('race-check').hidden = true; };
    this.$('race-hud').addEventListener('pointerdown', () => { this.movedAt = Date.now(); this.light(); });
    setInterval(() => { if (this.on) { this.paint(); this.light(); } }, 15000);
  }
  read(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  store(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }
  shown() { return this.color === 'auto' ? RouteAhead.autoColor(new Date().getHours()) : this.color; }

  /** Al empezar a seguir un GPX. Siempre se abre esta pantalla; «Mapa» muestra el completo (con rivales) solo durante esa salida. */
  start(resume) {
    this.$('race-check').hidden = resume || !window.AndroidRally?.openWikiloc;
    this.enter();
  }

  enter() {
    if (this.on || !this.app.route) return;
    this.on = true; this.painted = null; this.movedAt = Date.now();
    this.$('customize-panel').hidden = true;
    document.body.classList.add('race-view'); this.$('race-hud').hidden = false;
    this.app.setBaseMap('race'); this.paint(); this.light();
    this.app.followVehicle = true;
    if (this.app.currentLat) this.follow(this.app.currentLon, this.app.currentLat, this.app.currentHeading, 0);
    this.update(this.last || { alongM: 0, distM: null });
  }

  leave() {
    if (!this.on) return;
    this.on = false;
    document.body.classList.remove('race-view'); this.$('race-hud').hidden = true;
    const app = this.app, map = app.map;
    app.setBaseMap(app.dom.selectLayer.value);
    if (map.getLayer('rally-route-casing')) map.setPaintProperty('rally-route-casing', 'line-opacity', 0.8);
    app.cockpit.applyTrackStyle();
    map.jumpTo({ bearing: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    if (app.cockpit.driving) app.cockpit.center();
    this.screen = null; window.AndroidRally?.raceScreen?.(false, -1);
  }

  paint() {
    const color = this.shown(), map = this.app.map;
    if (this.painted === color || !map.getLayer('race-land')) return;
    this.painted = color; document.body.dataset.race = color;
    for (const layer of RallyMaps.raceLayers(color === 'black')) for (const [k, v] of Object.entries(layer.paint)) map.setPaintProperty(layer.id, k, v);
    if (map.getLayer('rally-route-line')) {
      map.setPaintProperty('rally-route-line', 'line-color', color === 'black' ? '#d8f34a' : '#1d5c00');
      map.setPaintProperty('rally-route-line', 'line-width', 8);
      map.setPaintProperty('rally-route-casing', 'line-opacity', 0);
    }
    this.$('race-color').setAttribute('aria-label', color === 'black' ? 'Cambiar a fondo blanco' : 'Cambiar a fondo negro');
    this.light();
  }

  /** Brillo solo de esta pantalla: tenue en blanco, para no deslumbrar, y más bajo tras un minuto parado. */
  light() {
    if (!this.on) return;
    const still = Date.now() - this.movedAt > 60000 && !this.app.isOffRoute;
    const level = this.shown() === 'black' ? (still ? 0.3 : -1) : (still ? 0.08 : 0.25);
    if (level === this.screen) return;
    this.screen = level; window.AndroidRally?.raceScreen?.(true, level);
  }

  /** El rumbo queda hacia arriba y tú en el tercio inferior. Un solo dibujo por posición: animar gastaría batería. */
  follow(lon, lat, heading, speed) {
    if (speed > 3 || !this.last) this.bearing = heading || 0;
    if (speed > 3) { this.movedAt = Date.now(); this.light(); }
    if (!this.app.followVehicle) return;
    const box = this.app.map.getContainer(), h = box.clientHeight, side = h <= 520 && box.clientWidth > h ? 330 : 0;   // horizontal: datos a la izquierda
    this.app.map.jumpTo({ center: [lon, lat], bearing: this.bearing, pitch: 0, zoom: speed > 70 ? 14.6 : speed > 35 ? 15.3 : 16,
      padding: { top: h * 0.3, bottom: 0, left: side, right: 0 } });
  }

  update(proj) {
    this.last = proj;
    if (!this.on) return;
    const route = this.app.route;
    if (this.turnsOf !== route) { this.turnsOf = route; this.turns = RouteAhead.turns(route); }
    // Lejos de la ruta, la próxima curva no sirve: lo que importa es hacia dónde queda la ruta.
    const away = proj.distM > 500, next = away ? { distM: proj.distM, text: 'Hasta la ruta', kind: 'away',
      angle: this.app.onScreen(calcBearing(this.app.currentLat, this.app.currentLon, proj.trackLat, proj.trackLon)) } : RouteAhead.next(route, this.turns, proj.alongM);
    const text = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
    this.$('race-next').textContent = text(next.distM);
    this.$('race-next-text').textContent = next.text;
    const arrow = this.$('race-arrow'); arrow.dataset.kind = next.kind;
    arrow.style.setProperty('--turn', `${away ? next.angle : Math.max(-150, Math.min(150, next.angle || 0))}deg`);
    this.$('race-left').textContent = (Math.max(0, route.totalM - proj.alongM) / 1000).toFixed(1);
    this.$('race-speed').textContent = Math.round(this.app.currentSpeed || 0);
    this.$('race-off').textContent = proj.distM === null ? '—' : proj.distM < 1000 ? `${Math.round(proj.distM)} m` : `${(proj.distM / 1000).toFixed(1)} km`;
  }
}
if (typeof module !== 'undefined') module.exports = RouteAhead;
