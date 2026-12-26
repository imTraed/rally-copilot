/** Perfil de altitud, vigilancia en segundo plano, ajustes del reloj, Wikiloc y envío de rutas. */
const TrailMath = {
  /** Suma de subida y bajada (m). Ignora oscilaciones menores a 5 m, que suelen ser ruido del GPS. */
  climb(points, step = 5) {
    let up = 0, down = 0, ref = null;
    for (const p of points) {
      if (!Number.isFinite(p.ele)) continue;
      if (ref === null) { ref = p.ele; continue; }
      const d = p.ele - ref;
      if (Math.abs(d) < step) continue;
      if (d > 0) up += d; else down -= d;
      ref = p.ele;
    }
    return { up: Math.round(up), down: Math.round(down) };
  },
  /** Altitud interpolada en `count` puntos a igual distancia; null si el GPX casi no trae altitud. */
  profile(route, count = 120) {
    const known = [];
    route.points.forEach((p, i) => { if (Number.isFinite(p.ele)) known.push([route.cum[i], p.ele]); });
    if (known.length < 2 || known.length < route.n * 0.5) return null;
    const out = [];
    let k = 0;
    for (let i = 0; i < count; i++) {
      const x = route.totalM * i / (count - 1);
      while (k < known.length - 2 && known[k + 1][0] < x) k++;
      const [x0, y0] = known[k], [x1, y1] = known[k + 1];
      out.push(y0 + (y1 - y0) * Math.max(0, Math.min(1, x1 > x0 ? (x - x0) / (x1 - x0) : 0)));
    }
    return out;
  },
  /** Reconoce enlaces de rutas de Wikiloc, también los cortos (loc.wiki/t/123). */
  wikilocId(text) {
    try {
      const url = new URL(text.trim()), host = url.hostname.toLowerCase();
      const ours = host === 'wikiloc.com' || host.endsWith('.wikiloc.com') || host === 'loc.wiki';
      if (!ours || !/^https?:$/.test(url.protocol) || url.username || url.password) return null;
      const id = url.pathname.match(/^\/t\/(\d+)\/?$/)?.[1] || url.pathname.match(/-(\d+)\/?$/)?.[1] || url.searchParams.get('id');
      return /^\d+$/.test(id || '') ? id : null;
    } catch (_) { return null; }
  }
};

class RallyTrail {
  constructor(app) {
    this.app = app;
    this.native = window.AndroidRally;
    this.$ = id => document.getElementById(id);
    this.alerts = { tolerance: 20, rhythm: 'NORMAL', plain: true, sound: true, call: true };
    try { Object.assign(this.alerts, JSON.parse(localStorage.getItem('rally-alerts') || '{}')); } catch (_) {}
    // Antes el recomendado era 40 m: quien no lo cambió pasa al nuevo, una sola vez.
    if (!this.alerts.v2) { if (Number(this.alerts.tolerance) === 40) this.alerts.tolerance = 20; this.alerts.v2 = true; }
    document.body.classList.toggle('is-native', Boolean(this.native?.startGuard));
    for (const key of ['tolerance', 'rhythm']) {
      const input = this.$('alert-' + key);
      input.value = String(this.alerts[key]);
      input.onchange = () => { this.alerts[key] = key === 'tolerance' ? Number(input.value) : input.value; this.saveAlerts(); };
    }
    for (const key of ['plain', 'sound', 'call']) {
      const input = this.$('alert-' + key);
      input.checked = Boolean(this.alerts[key]);
      input.onchange = () => { this.alerts[key] = input.checked; this.saveAlerts(); };
    }
    this.saveAlerts();
    this.$('watch-test').onclick = () => this.testWatch();
    this.$('watch-permission').onclick = () => this.native.notificationSettings();
    this.$('watch-battery').onclick = () => this.native.batterySettings();
    this.$('watch-console').onclick = () => this.native.raceConsole();
    this.$('open-watch').onclick = () => { app.navigation.showPanel(false); app.openModal(false); this.$('customize-panel').hidden = false; this.$('watch-settings').scrollIntoView({ block: 'start' }); };
    this.$('guard-chip').onclick = () => { this.$('open-watch').click(); if (!this.guardOn) this.native?.startGuard?.(); };
    this.$('share-route').onclick = () => this.share();
    this.$('wikiloc-browse').onclick = () => this.native ? this.native.openWikiloc() : window.open('https://es.wikiloc.com/', '_blank', 'noopener');
    setInterval(() => this.refreshGuard(), 1500);
    this.refreshGuard();
  }

  saveAlerts() {
    try { localStorage.setItem('rally-alerts', JSON.stringify(this.alerts)); } catch (_) {}
    this.app.thresholdM = Number(this.alerts.tolerance) || 20;
    this.native?.saveAlerts?.(JSON.stringify(this.alerts));
  }

  testWatch() {
    const status = this.$('watch-status');
    if (this.native) {
      if (this.app.recording?.status().recording || this.native.guardRunning?.()) { status.textContent = 'Estás siguiendo una ruta. Termínala antes de hacer la prueba.'; return; }
      if (this.app.drill?.start()) return;
      const stopping = this.native.testingWatch?.();
      this.native.testWatch();
      status.textContent = stopping ? 'Prueba detenida.' : !this.alerts.call ? 'Enviando avisos durante 30 segundos. Bloquea la pantalla y mira tu reloj.'
        : this.native.watchConnected?.() ? 'Tu reloj sonará 30 segundos, igual que si te salieras de la ruta. Recházala en el reloj o toca otra vez el botón para parar.'
        : 'No veo ningún reloj conectado por Bluetooth para llamadas. Conéctalo en los ajustes del teléfono y repite.';
      return;
    }
    if (!('Notification' in window)) { status.textContent = 'Este navegador no puede enviar avisos. Usa la app de Android.'; return; }
    this.app.notifier.sendTestSpam();
    status.textContent = 'Si aceptas las notificaciones llegarán 3 avisos. Con la pantalla apagada solo es fiable la app de Android.';
  }

  /** La vigilancia nativa acompaña al recorrido real; nunca a una simulación ni a otro destino. */
  setMode(mode) {
    if (mode === 'rally') this.native?.startGuard?.();
    // Con un recorrido grabándose, ir a otro destino o abrir el simulador no lo corta: solo «Detener».
    else if (!mode || !this.app.recording?.enabled || !this.app.recording.status().recording) this.native?.stopGuard?.();
    this.refreshGuard();
  }

  refreshGuard() {
    if (!this.native?.guardRunning) return;
    this.guardOn = this.native.guardRunning();
    // Que siempre se sepa si los avisos llegarán con la pantalla apagada.
    const chip = this.$('guard-chip'), riding = this.app.cockpit?.driving && this.app.cockpit.mode === 'rally';
    chip.hidden = !this.guardOn && !riding;
    const sees = this.guardOn && (this.native.guardWatching?.() ?? true);   // sin posición no puede avisar
    chip.dataset.state = sees ? 'on' : 'off';
    chip.textContent = sees ? (this.app.recording?.state.recording ? `Grabando · ${RecordingText.km(this.app.recording.state.meters)}` : 'Avisos activos') : this.guardOn ? 'Avisos: buscando señal' : 'Avisos: revisar';
  }

  async share() {
    const status = this.$('setup-start-status');
    if (!this.app.routeXml) { status.textContent = 'Carga primero una ruta.'; return; }
    if (this.native?.shareRoute) { this.native.shareRoute(); return; }
    const name = (this.app.route.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'ruta') + '.gpx';
    const file = new File([this.app.routeXml], name, { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: this.app.route.name }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file); link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    status.textContent = 'GPX guardado en tus descargas. Envíalo a quien quieras.';
  }

  /** Tras recibir una ruta de Wikiloc o de otra persona, dejarla a un toque de empezar. */
  routeReady() {
    if (!this.native?.consumeImport?.()) return;
    this.app.cockpit.prepareRally();
    this.$('setup-start-status').textContent = 'Ruta recibida. Al empezar puedes apagar la pantalla o volver a Wikiloc.';
  }

  routeChanged() {
    const route = this.app.route, box = this.$('elevation'), heights = TrailMath.profile(route);
    box.toggleAttribute('hidden', !heights);   // en SVG no existe la propiedad .hidden
    this.$('climb').textContent = '—';
    if (!heights) return;
    const { up } = TrailMath.climb(route.points);
    this.$('climb').textContent = `${up} m`;
    const min = Math.min(...heights), span = Math.max(30, Math.max(...heights) - min);
    const line = heights.map((h, i) => `${(i / (heights.length - 1) * 300).toFixed(1)},${(44 - (h - min) / span * 38).toFixed(1)}`).join(' L');
    for (const id of ['elevation-all', 'elevation-done']) this.$(id).setAttribute('d', `M0,48 L${line} L300,48 Z`);
    this.progress(0);
  }

  progress(fraction) { this.$('elevation-clip').setAttribute('width', String(300 * Math.max(0, Math.min(1, fraction)))); }
}
