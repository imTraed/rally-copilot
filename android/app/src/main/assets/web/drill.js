/** Simulacro de desvío: recorre tu ruta, se sale, espera a que suenen app y reloj, vuelve y comprueba que callan. */
const DrillPlan = {
  steps: [
    { until: 6, offset: 0, text: 'Vas por la ruta. Todo en silencio.' },
    { until: 30, offset: 1, text: 'Te saliste. Deben sonar la app y el reloj.' },
    { until: 39, offset: 0, text: 'Volviste a la ruta. Deben callarse.' }
  ],
  at(seconds) { return this.steps.find(s => seconds < s.until) || null; },

  /** Un tramo donde apartarse sea de verdad salirse: en una curva cerrada se caería otra vez en la ruta. */
  spot(route, travelM, awayM = 85) {
    let best = { alongM: 0, side: 1, clear: -1 };
    const last = Math.max(0, route.totalM - travelM), step = Math.max(100, last / 60);
    for (let m = 0; m <= last; m += step) for (const side of [1, -1]) {
      let clear = Infinity;
      for (let k = 0; k <= 6; k++) {
        const p = RouteAhead.at(route, m + travelM * k / 6), q = RouteAhead.at(route, m + travelM * k / 6 + 5);
        const c = Math.cos(p.lat * Math.PI / 180), h = Math.atan2((q.lon - p.lon) * c, q.lat - p.lat) + Math.PI / 2 * side;
        const deg = awayM / 111195;
        clear = Math.min(clear, route.project(p.lat + deg * Math.cos(h), p.lon + deg * Math.sin(h) / c).distM);
      }
      if (clear > best.clear) best = { alongM: m, side, clear };
      if (clear >= awayM * 0.88) return best;
    }
    return best;
  },

  result(r, wantsCall, connected) {
    if (!r.alerts) return ['No salió ningún aviso', 'Revisa el permiso de notificaciones en «Reloj».'];
    if (!wantsCall) return ['Avisos enviados', 'El aviso como llamada está apagado: al reloj solo llegan las notificaciones.'];
    if (!connected || !r.rang) return ['El reloj no está conectado', 'La app avisó, pero no hay un reloj conectado para llamadas en Bluetooth. Conéctalo y repite.'];
    if (!r.quiet) return ['El reloj siguió sonando', 'Sonó al salirte, pero no se detuvo al volver. Repite la prueba.'];
    return ['Todo funcionó', 'Al salirte sonaron la app y el reloj, y al volver a la ruta se callaron.'];
  }
};

class RallyDrill {
  constructor(app) {
    this.app = app; this.native = window.AndroidRally; this.$ = id => document.getElementById(id);
    this.$('drill-stop').onclick = () => this.finish(false);
  }
  get running() { return Boolean(this.timer); }

  /** false si ahora no se puede hacer: entonces se usa la prueba simple. */
  start() {
    const app = this.app;
    if (!this.native?.drillFix || !app.route || app.route.totalM < 600) return false;
    if (this.running) return true;
    if (app.simulating) app.stopSimulation();
    this.gps = app.watchId !== null; this.pauseRivals(true);
    this.saved = { simAlongM: app.simAlongM, simIndex: app.simIndex, simSpeedKmh: app.simSpeedKmh, simOffsetM: app.simOffsetM, simElapsedSec: app.simElapsedSec, simClockBase: app.simClockBase };
    const speed = 20, away = this.away = app.thresholdM + 15, spot = DrillPlan.spot(app.route, 250, away);
    Object.assign(app, { simAlongM: spot.alongM, simIndex: 0, simSpeedKmh: speed, simOffsetM: 0 });
    app.updateStatusOnRoute(); app.isOffRoute = false; app.offRouteConsecutive = app.onRouteConsecutive = 0;
    this.$('customize-panel').hidden = true;
    app.cockpit.hideHome(); app.startSimulation(); app.cockpit.enterDrive('demo'); this.$('sim-toolbar').hidden = true;
    app.raceView?.start(true);
    this.native.drillReset(); this.side = spot.side; this.began = Date.now(); this.$('drill').hidden = false;
    this.timer = setInterval(() => this.tick(), 1000); this.tick();
    return true;
  }

  /** El modo rival no debe cronometrar un recorrido inventado. */
  pauseRivals(pause) {
    const race = this.app.race, box = this.$('race-enabled'); if (!race) return;
    if (pause) { this.rivals = box.checked; box.checked = false; race.beginSimulation = () => {}; }
    else { delete race.beginSimulation; box.checked = this.rivals; }
  }

  tick() {
    const app = this.app, step = DrillPlan.at((Date.now() - this.began) / 1000);
    if (!step) { this.finish(true); return; }
    if (!app.simulating) { this.finish(false); return; }        // lo detuvieron desde otra parte
    app.simOffsetM = step.offset * this.side * this.away;
    this.$('drill-text').textContent = step.text;
    if (app.currentLat) this.native.drillFix(app.currentLat, app.currentLon, app.currentHeading || 0);
  }

  async finish(done) {
    if (!this.running) return;
    clearInterval(this.timer); this.timer = null; this.$('drill').hidden = true;
    const app = this.app, report = JSON.parse(this.native.drillReport() || '{}');
    this.native.drillStop();
    app.stopSimulation(); app.cockpit.exitDrive(); app.isOffRoute = false; app.updateStatusOnRoute();
    Object.assign(app, this.saved); app.currentLat = app.currentLon = null; app.racerMarker?.remove(); app.racerMarker = null; app.raceView && (app.raceView.last = null);
    this.$('sim-toolbar').hidden = true;
    if (app.navigation?.lastFix?.sim) app.navigation.lastFix = null;
    this.last = report;
    this.pauseRivals(false);
    if (this.gps) app.toggleLiveGps();
    if (!done) return;
    const [title, text] = DrillPlan.result(report, app.trail.alerts.call, this.native.watchConnected());
    if (await app.recording.sheet(title, text, 'Listo', 'Repetir') === false) this.start();
  }
}
if (typeof module !== 'undefined') module.exports = DrillPlan;
