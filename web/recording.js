/** Respaldo del recorrido: pregunta al empezar, muestra que está grabando y enseña el resultado. Lo graba el servicio de Android. */
const RecordingText = {
  km(m) { return `${((m || 0) / 1000).toFixed(1)} km`; },
  time(s) { const m = Math.round((s || 0) / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; },
  /** Solo dice «completa» si la grabación pasó por casi toda la ruta y por la meta. */
  title(t) { return t.finished ? 'Ruta completa' : 'Recorrido guardado'; },
  detail(t) {
    const parts = [this.km(t.meters), this.time(t.seconds)];
    if (Number.isFinite(t.percent)) parts.push(`pasaste por el ${t.percent} % de la ruta`);
    return parts.join(' · ');
  }
};

class RallyRecording {
  constructor(app) {
    this.app = app; this.native = window.AndroidRally; this.$ = id => document.getElementById(id);
    this.enabled = Boolean(this.native?.recordStatus);
    this.state = {};
    if (!this.enabled) return;
    const stop = this.$('settings-stop').onclick;
    this.$('settings-stop').onclick = () => this.finish(stop);
    this.$('ask-sheet').onclick = e => { if (e.target === this.$('ask-sheet')) this.answer(null); };
    setInterval(() => this.refresh(), 1500); this.refresh(); this.showTracks();
    setTimeout(() => this.fromNotification(), 800);
    // Al abrir la app o tocar la notificación con una ruta en marcha, volver a su pantalla.
    this.returnUntil = Date.now() + 10000;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.returnUntil = Date.now() + 10000; });
  }
  status() { try { return JSON.parse(this.native.recordStatus()); } catch (_) { return {}; } }
  tracks() { try { return JSON.parse(this.native.tracks()); } catch (_) { return []; } }

  /** Devuelve true, false o null si se cierra sin elegir. */
  sheet(title, text, yes, no) {
    this.answer(null);
    this.$('ask-title').textContent = title; this.$('ask-text').textContent = text;
    this.$('ask-yes').textContent = yes; this.$('ask-no').textContent = no;
    this.$('ask-sheet').hidden = false;
    return new Promise(done => {
      this.pending = done;
      this.$('ask-yes').onclick = () => this.answer(true);
      this.$('ask-no').onclick = () => this.answer(false);
    });
  }
  answer(value) { this.$('ask-sheet').hidden = true; const done = this.pending; this.pending = null; done?.(value); }

  /** Antes de seguir una ruta. false: el usuario cerró la pregunta y no hay que empezar. */
  async before() {
    if (!this.enabled) return true;
    const s = this.status();
    if (s.recording && s.same) return true;       // ya se estaba grabando desde Wikiloc
    const go = s.unfinished
      ? await this.sheet('¿Continuar la grabación?', 'Quedó un recorrido de esta ruta sin terminar.', 'Continuar grabando', 'Solo seguir la ruta')
      : await this.sheet('¿Grabar también aquí?', 'Es una copia de respaldo por si Wikiloc falla. La de Wikiloc se inicia allí: «Sigue esta ruta» y después «Iniciar».', 'Grabar y seguir', 'Solo seguir la ruta');
    if (go === null) return false;
    this.native.wantRecording(go);
    return true;
  }

  async finish(stop) {
    if (!this.status().recording) { stop(); return; }
    if (await this.sheet('¿Terminar el recorrido?', 'Se guarda en este teléfono y se detienen los avisos. Wikiloc sigue grabando hasta que lo pares allí.', 'Terminar y guardar', 'Seguir grabando') !== true) return;
    stop();
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 400));
      const s = this.status();
      if (!s.recording && !s.saving) break;
    }
    this.showTracks();
    const s = this.status(), last = this.tracks()[0];
    if (s.saving || s.recording || !last) { await this.sheet('Aún se está guardando', 'Lo grabado está a salvo. Aparecerá en «Mi ruta», en Mis recorridos.', 'Entendido', 'Cerrar'); return; }
    if (await this.sheet(RecordingText.title(last), `${last.name}\n${RecordingText.detail(last)}`, 'Enviar GPX', 'Listo')) this.native.shareTrack(last.file);
  }

  /** «Terminar» en la notificación. */
  fromNotification() { if (this.native.consumeFinish?.()) this.$('settings-stop').onclick(); }

  refresh() {
    const s = this.state = this.status(), el = this.$('race-rec');
    const seen = this.native.guardWatching?.() ?? true;
    el.dataset.state = !s.recording ? 'off' : s.failing || !seen ? 'warn' : 'on';
    el.textContent = !s.recording ? 'Sin grabar aquí' : s.failing ? 'No se puede grabar: revisa el espacio' : seen ? `Grabando · ${RecordingText.km(s.meters)}` : 'Grabación sin señal GPS';
    // Al convertirse en segundo plano, la lista se actualiza sola.
    if (this.wasSaving && !s.saving) this.showTracks();
    this.wasSaving = s.saving;
    this.backToRide(s);
  }

  backToRide(s) {
    const app = this.app, c = app.cockpit;
    if (Date.now() > this.returnUntil || !this.native.guardRunning?.() || !app.route || app.route.name !== s.route) return;
    if (c.driving || app.simulating || app.navigation?.active || !this.$('ask-sheet').hidden) return;
    this.returnUntil = 0; c.startRally(true);
  }

  showTracks() {
    const all = this.tracks(); this.$('my-tracks').hidden = !all.length;
    this.$('my-tracks-list').replaceChildren(...all.map(t => {
      const row = document.createElement('div'), info = document.createElement('p'), name = document.createElement('b'), detail = document.createElement('span');
      name.textContent = `${t.finished ? '✓ ' : ''}${t.name}`;
      detail.textContent = `${new Date(t.start).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${RecordingText.detail(t)}`;
      info.append(name, detail);
      const send = document.createElement('button'), drop = document.createElement('button');
      send.type = drop.type = 'button'; send.textContent = 'Enviar'; drop.textContent = 'Borrar';
      send.onclick = () => this.native.shareTrack(t.file);
      drop.onclick = async () => { if (await this.sheet('¿Borrar este recorrido?', `${t.name}\nNo se puede recuperar.`, 'Conservar', 'Borrar') === false) { this.native.deleteTrack(t.file); this.showTracks(); } };
      row.append(info, send, drop); return row;
    }));
  }
}
if (typeof module !== 'undefined') module.exports = { RecordingText, RallyRecording };
