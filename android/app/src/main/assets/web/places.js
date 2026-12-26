const PlaceMath = {
  /** Datos de un lugar listos para leer: coordenadas y, si se sabe, a qué distancia queda. */
  detail(p, fix, route) {
    const parts = [`${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`];
    if (fix) parts.push(`a ${NavigationMath.distance(haversine(fix.lat, fix.lon, p.lat, p.lon))} de ti en línea recta`);
    else if (route) parts.push(`a ${NavigationMath.distance(route.project(p.lat, p.lon).distM)} de tu ruta`);
    return parts.join(' · ');
  },
  /** "Punto 1", "Punto 2"… el primero que esté libre. */
  freeName(favorites) {
    const used = new Set(favorites.map(p => p.name));
    let i = 1;
    while (used.has(`Punto ${i}`)) i++;
    return `Punto ${i}`;
  }
};

/** Pines al estilo de un mapa normal: tocar, ver la ficha, guardar o ir. */
class RallyPlaces {
  constructor(app) {
    this.app = app; this.nav = app.navigation; this.place = null; this.saved = null; this.planning = false; this.savedMarkers = [];
    this.$ = id => document.getElementById(id);
    this.$('place-close').onclick = () => this.close();
    this.$('place-go').onclick = () => this.go('road');
    this.$('place-compass').onclick = () => this.go('bearing');
    this.$('place-from').onclick = () => this.from();
    this.$('place-save').onclick = () => this.toggleSaved();
    this.$('place-name').onchange = () => this.rename();
    this.$('place-name').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.close(); });

    // Un toque pone el pin; dos toques acercan el mapa, así que se espera un momento.
    // En marcha solo vale mantener pulsado: un roce no debe tapar los datos de la ruta.
    app.map.doubleClickZoom.enable();
    app.map.on('click', e => {
      clearTimeout(this.tap);
      if (e.originalEvent.detail > 1 || (app.cockpit.driving && !this.nav.picking)) return;
      this.tap = setTimeout(() => this.open({ lat: e.lngLat.lat, lon: e.lngLat.lng }), 260);
    });
    app.map.on('dblclick', () => clearTimeout(this.tap));

    // Al girar el teléfono, el pin elegido sigue a la vista.
    app.map.on('resize', () => { if (this.place) app.map.jumpTo({ center: [this.place.lon, this.place.lat] }).panBy(app.viewOffset().map(v => -v), { duration: 0 }); });

    // La ficha puede ser más alta que la tarjeta: los botones del mapa suben con ella.
    new ResizeObserver(() => {
      const card = this.$('place-card').getBoundingClientRect(), trip = this.$('trip-card').getBoundingClientRect();
      const up = this.place && trip.width > innerWidth * .7 ? Math.max(0, trip.top - card.top) : 0;
      this.$('map-quick-actions').style.translate = `0 ${-up}px`;
    }).observe(this.$('place-card'));

    // Los mensajes de la navegación también se ven en la ficha.
    const status = this.nav.status.bind(this.nav);
    this.nav.status = text => { status(text); this.$('place-status').textContent = text; };
    this.renderSaved();
  }

  open(p, { fly = false } = {}) {
    const nav = this.nav;
    if (!NavigationMath.valid(p)) return;
    clearTimeout(this.tap); clearTimeout(this.gpsWait);
    nav.picking = false; this.app.map.getCanvas().style.cursor = '';
    this.app.cockpit.pendingDestination = false;
    this.saved = nav.favorites.includes(p) ? p : null; this.start = false; this.$('place-credit').hidden = true;
    this.place = p;
    nav.select({ ...p, name: p.name || 'Punto marcado' }, fly);
    nav.showPanel(false); this.$('customize-panel').hidden = true;
    this.$('place-name').value = p.name || '';
    this.$('place-status').textContent = this.planning ? 'Toca «Ver recorrido» para unir la salida con este punto.' : '';
    this.$('place-compass').hidden = true;
    this.$('place-card').hidden = false; document.body.classList.add('place-open');
    this.render();
  }

  close() {
    clearTimeout(this.tap); clearTimeout(this.gpsWait);
    if (!this.place) return;
    this.place = null; this.saved = null; this.planning = false;
    this.app.cockpit.pendingDestination = false;
    this.nav.selected = null; this.nav.drawMarkers(); this.renderSaved();
    if (!this.nav.active) { this.nav.previewRoute = false; this.nav.draw(); }
    this.$('place-card').hidden = true; document.body.classList.remove('place-open');
  }

  render() {
    const fix = this.nav.recentFix() ? this.nav.lastFix : null;
    this.$('place-detail').textContent = PlaceMath.detail(this.place, fix, this.app.route);
    this.$('place-go').textContent = this.start ? 'Empezar' : this.planning ? 'Ver recorrido' : 'Ir aquí';
    this.$('place-save').textContent = this.saved ? 'Borrar' : 'Guardar';
    this.renderSaved();
  }

  async go(method) {
    const nav = this.nav, place = this.place;
    if (this.start && method === 'road') { nav.start(); return; }
    this.$('nav-method').value = method; this.$('place-compass').hidden = true;
    nav.vias = []; this.$('place-credit').hidden = false;   // antes de encuadrar: cambia el alto de la ficha
    if (this.planning) {
      nav.assign('destination');
      await nav.calculate();
      return;
    }
    this.app.cockpit.goSelected();
    clearTimeout(this.gpsWait);
    this.gpsWait = setTimeout(() => {
      if (this.place === place && this.app.cockpit.pendingDestination)
        this.$('place-status').textContent = 'Aún no hay GPS. Para planificar sin él, toca el punto de salida en el mapa y pulsa «Salir de aquí».';
    }, 8000);
  }

  /** El camino incluye sendero o monte: se enseña antes de salir. */
  ready() { this.start = true; this.render(); }

  /** Si no hay camino calculable (sin señal o fuera de vías), queda la brújula. */
  routeFailed() { if (this.place && !this.planning) this.$('place-compass').hidden = false; }

  from() {
    this.nav.vias = []; this.nav.destination = null;
    this.planning = true; this.start = false;
    this.nav.assign('origin'); this.render();
    this.$('place-status').textContent = 'Salida marcada. Ahora toca el destino en el mapa.';
  }

  rename() {
    const name = this.$('place-name').value.trim();
    this.$('nav-point-name').value = name || 'Punto marcado';
    if (this.saved && name) { this.saved.name = name; this.nav.save(); this.nav.renderFavorites(); }
    else if (this.saved) this.$('place-name').value = this.saved.name;
  }

  toggleSaved() {
    const nav = this.nav;
    if (this.saved) {
      nav.favorites = nav.favorites.filter(f => f !== this.saved);
      this.place = { ...this.saved }; this.saved = null;
      this.$('place-status').textContent = 'Borrado. Toca Guardar si fue sin querer.';
    } else {
      const name = this.$('place-name').value.trim() || PlaceMath.freeName(nav.favorites);
      this.saved = this.place = { lat: this.place.lat, lon: this.place.lon, name };
      nav.favorites.push(this.saved);
      this.$('place-name').value = name; this.$('nav-point-name').value = name;
      this.$('place-status').textContent = 'Guardado en Mis lugares.';
    }
    nav.save(); nav.renderFavorites(); nav.drawMarkers(); this.render();
  }

  /** El pin elegido se puede arrastrar para afinar el sitio; los guardados no se mueven. */
  moved(lngLat) { this.open({ lat: lngLat.lat, lon: lngLat.lng, name: this.$('place-name').value.trim() }); }

  renderSaved() {
    for (const m of this.savedMarkers) m.remove();
    this.savedMarkers = this.nav.favorites.filter(p => p !== this.saved).map(p => {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'saved-pin'; el.title = p.name; el.setAttribute('aria-label', p.name);
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.3-5.6-3.1-5.6 3.1 1.2-6.3L3 9.6l6.3-.8Z"/></svg>';
      el.onclick = e => { e.stopPropagation(); this.open(p); };
      return new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(this.app.map);
    });
  }
}
