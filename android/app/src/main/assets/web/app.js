/**
 * Rally Copilot - Motor GPS Off-Road con Renderizado Vectorial 3D (MapLibre GL)
 * Estilo Wikiloc / OsmAnd con aceleración por hardware WebGL
 */

const EARTH_RADIUS = 6371000.0; // metros

function toRad(deg) { return deg * Math.PI / 180.0; }
function toDeg(rad) { return rad * 180.0 / Math.PI; }

function haversine(lat1, lon1, lat2, lon2) {
  const p1 = toRad(lat1), p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1.0, Math.sqrt(a)));
}

function calcBearing(lat1, lon1, lat2, lon2) {
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
            Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  const b = toDeg(Math.atan2(y, x));
  return (b + 360) % 360;
}

function distanceText(m) { return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`; }

function bearingToCardinal(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round(deg / 45) % 8;
  return dirs[idx];
}

// ======================================================================
// ROUTE DATA STRUCTURE
// ======================================================================
class RallyRoute {
  constructor(name, rawPoints, rawWaypoints) {
    this.name = name || 'Ruta Rally';
    
    const pts = [];
    for (const p of rawPoints) {
      if (pts.length === 0) {
        pts.push(p);
      } else {
        const last = pts[pts.length - 1];
        if (haversine(last.lat, last.lon, p.lat, p.lon) >= 0.5) {
          pts.push(p);
        }
      }
    }
    
    if (pts.length < 2) {
      throw new Error('La ruta debe contener al menos 2 puntos válidos');
    }

    this.points = pts;
    this.n = pts.length;
    this.cum = new Float64Array(this.n);
    this.cum[0] = 0;
    for (let i = 1; i < this.n; i++) {
      this.cum[i] = this.cum[i - 1] + haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
    }
    this.totalM = this.cum[this.n - 1];

    // Project waypoints
    this.waypoints = (rawWaypoints || []).map(wp => {
      const proj = this.project(wp.lat, wp.lon);
      return {
        name: wp.name || 'CP',
        desc: wp.desc || '',
        lat: wp.lat,
        lon: wp.lon,
        alongM: proj.alongM,
        offRouteM: proj.distM
      };
    }).sort((a, b) => a.alongM - b.alongM);
  }

  project(qLat, qLon, hintSeg = -1, window = -1) {
    const kx = toRad(1.0) * EARTH_RADIUS * Math.cos(toRad(qLat));
    const ky = toRad(1.0) * EARTH_RADIUS;

    let from = 0;
    let to = this.n - 2;
    if (hintSeg >= 0 && window > 0) {
      from = Math.max(0, hintSeg - window);
      to = Math.min(this.n - 2, hintSeg + window);
    }

    let bestDist = Infinity;
    let bestSeg = from;
    let bestT = 0;
    let bestLat = 0, bestLon = 0;

    for (let i = from; i <= to; i++) {
      const p1 = this.points[i];
      const p2 = this.points[i + 1];

      const ax = (p1.lon - qLon) * kx, ay = (p1.lat - qLat) * ky;
      const bx = (p2.lon - qLon) * kx, by = (p2.lat - qLat) * ky;

      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 === 0 ? 0 : (-ax * dx - ay * dy) / len2;
      t = Math.max(0, Math.min(1, t));

      const px = ax + t * dx;
      const py = ay + t * dy;
      const d = Math.sqrt(px * px + py * py);

      if (d < bestDist) {
        bestDist = d;
        bestSeg = i;
        bestT = t;
        bestLat = p1.lat + t * (p2.lat - p1.lat);
        bestLon = p1.lon + t * (p2.lon - p1.lon);
      }
    }

    // Reacquire anywhere on the GPX after a jump or a mid-route start.
    // The local search is only an optimisation, never proof of deviation.
    if (hintSeg >= 0 && window > 0 && bestDist > 20) {
      return this.project(qLat, qLon);
    }
    const alongM = this.cum[bestSeg] + bestT * (this.cum[bestSeg + 1] - this.cum[bestSeg]);
    return {
      distM: bestDist,
      seg: bestSeg,
      alongM: alongM,
      trackLat: bestLat,
      trackLon: bestLon
    };
  }
}

// ======================================================================
// AUDIO RALLY SIREN
// ======================================================================
class RallyAudioSiren {
  constructor() {
    this.ctx = null;
    this.isPlaying = false;
    this.muted = false;
    this.osc = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  start() {
    if (this.muted || this.isPlaying) return;
    this.init();
    if (!this.ctx) return;

    try {
      this.isPlaying = true;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(850, t);
      osc.frequency.linearRampToValueAtTime(1450, t + 0.25);
      osc.frequency.linearRampToValueAtTime(850, t + 0.5);

      gain.gain.setValueAtTime(0.3, t);
      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(t);
      this.osc = osc;

      this.pulseTimer = setInterval(() => {
        if (!this.isPlaying || !this.ctx) return;
        const now = this.ctx.currentTime;
        osc.frequency.cancelScheduledValues(now);
        osc.frequency.setValueAtTime(850, now);
        osc.frequency.linearRampToValueAtTime(1450, now + 0.25);
        osc.frequency.linearRampToValueAtTime(850, now + 0.5);
      }, 550);
    } catch (e) {
      console.warn('Audio error:', e);
    }
  }

  stop() {
    this.isPlaying = false;
    if (this.pulseTimer) clearInterval(this.pulseTimer);
    if (this.osc) {
      try { this.osc.stop(); this.osc.disconnect(); } catch (e) {}
      this.osc = null;
    }
  }

  playPositive() {
    if (this.muted || this.isPlaying) return;
    this.init();
    if (!this.ctx) return;
    const start = this.ctx.currentTime;
    for (const [offset, frequency] of [[0, 660], [.23, 880], [.48, 1100]]) {
      const tone = this.ctx.createOscillator(), gain = this.ctx.createGain();
      tone.type = 'sine'; tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start + offset);
      gain.gain.linearRampToValueAtTime(.1, start + offset + .03);
      gain.gain.exponentialRampToValueAtTime(.001, start + offset + .45);
      tone.connect(gain); gain.connect(this.ctx.destination);
      tone.start(start + offset); tone.stop(start + offset + .5);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stop();
    return this.muted;
  }
}

// ======================================================================
// SMARTWATCH NOTIFIER (Infinix Watch 1, HK10 Pro Max)
// ======================================================================
class SmartwatchSpamNotifier {
  constructor() {
    this.active = false;
    this.timer = null;
    this.nextId = 10000;
    this.lastDist = 0;
    this.lastDir = '';
    this.lastBearing = 0;
  }

  async requestPermission() {
    if ('Notification' in window) {
      const res = await Notification.requestPermission();
      return (res === 'granted');
    }
    return false;
  }

  startSpam(distM, direction, bearingDeg) {
    this.lastDist = distM;
    this.lastDir = direction;
    this.lastBearing = bearingDeg;
    if (this.active) return;
    this.active = true;

    this.fireSingleAlert();
    this.timer = setInterval(() => {
      if (!this.active) return;
      this.fireSingleAlert();
    }, 6000);
  }

  updateData(distM, direction, bearingDeg) {
    this.lastDist = distM;
    this.lastDir = direction;
    this.lastBearing = bearingDeg;
  }

  stopSpam() {
    if (!this.active) return;
    this.active = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.sendNotification(
      'Ruta recuperada',
      'Sigues la traza oficial de carrera.',
      'rally_back'
    );
  }

  fireSingleAlert() {
    const d = Math.round(this.lastDist);
    const now = new Date().toTimeString().split(' ')[0];
    const title = `⚠️ ¡FUERA DE RUTA! · ${d} m`;
    const body = `Vuelve rumbo ${this.lastDir} (${Math.round(this.lastBearing)}°) · ${now}`;
    this.sendNotification(title, body, `rally_off_${this.nextId++}`);

    if ('vibrate' in navigator) navigator.vibrate([400, 200, 400, 200, 600]);
  }

  sendNotification(title, body, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      new Notification(title, {
        body: body,
        tag: tag,
        renotify: true,
        requireInteraction: true
      });
    } catch (e) {
      console.warn(e);
    }
  }

  sendTestSpam() {
    this.requestPermission().then(() => {
      let count = 1;
      const doSend = () => {
        const now = new Date().toTimeString().split(' ')[0];
        this.sendNotification(
          `🔔 PRUEBA RELOJ ${count}/3`,
          `Vibración comprobada a las ${now}.`,
          `rally_test_${count}`
        );
        if ('vibrate' in navigator) navigator.vibrate([300, 150, 300]);
        count++;
        if (count <= 3) setTimeout(doSend, 6000);
      };
      doSend();
    });
  }
}

// ======================================================================
// GHOST TRACKER (MODO FANTASMA)
// ======================================================================
class RallyGhostTracker {
  constructor() {
    this.times = [];
    this.rivalBib = '';
    this.rivalTimes = [];
    this.route = null;
  }

  setData(route, timesCsvRows) {
    this.route = route;
    this.times = timesCsvRows || [];
    if (this.rivalBib) this.selectRival(this.rivalBib);
  }

  selectRival(bib) {
    this.rivalBib = (bib || '').trim();
    if (!this.rivalBib || !this.route) {
      this.rivalTimes = [];
      return;
    }

    const matches = this.times.filter(r => String(r.dorsal).trim() === this.rivalBib);
    const resolved = [];

    for (const row of matches) {
      let alongM = null;
      if (row.checkpoint) {
        const cNorm = row.checkpoint.trim().toLowerCase();
        const wp = this.route.waypoints.find(w => w.name.trim().toLowerCase() === cNorm);
        if (wp) alongM = wp.alongM;
      }
      if (alongM === null && row.km !== undefined && !isNaN(row.km)) {
        alongM = parseFloat(row.km) * 1000.0;
      }

      if (alongM !== null && row.secOfDay !== undefined) {
        resolved.push({
          dorsal: row.dorsal,
          piloto: row.piloto || `Dorsal #${row.dorsal}`,
          checkpoint: row.checkpoint || 'CP',
          alongM: alongM,
          secOfDay: row.secOfDay
        });
      }
    }

    resolved.sort((a, b) => a.alongM - b.alongM);
    this.rivalTimes = resolved;
  }

  computeStatus(myAlongM, nowSecOfDay, myCurrentSpeedKmh) {
    if (!this.rivalBib || this.rivalTimes.length === 0) {
      return { active: false, text: 'Modo fantasma sin rival activo' };
    }

    const pilotName = this.rivalTimes[0].piloto;
    const lastCP = this.rivalTimes[this.rivalTimes.length - 1];
    if (myAlongM >= lastCP.alongM) {
      return {
        active: true,
        finished: true,
        text: `Pasaste el último checkpoint (${lastCP.checkpoint})`
      };
    }

    const nextCP = this.rivalTimes.find(cp => cp.alongM > myAlongM);
    if (!nextCP) return { active: true, text: 'Tramo final hacia la meta' };

    let prevCP = null;
    for (let i = this.rivalTimes.length - 1; i >= 0; i--) {
      if (this.rivalTimes[i].alongM <= myAlongM) {
        prevCP = this.rivalTimes[i];
        break;
      }
    }

    let rivalSecAtMyPos;
    const reference = prevCP || this.rivalTimes[0];
    const end = prevCP ? nextCP : this.rivalTimes[1];
    if (!end || end.alongM <= reference.alongM || end.secOfDay <= reference.secOfDay) {
      return { active: false, text: 'Faltan dos checkpoints con tiempos válidos para estimar la brecha' };
    }
    const frac = (myAlongM - reference.alongM) / (end.alongM - reference.alongM);
    rivalSecAtMyPos = reference.secOfDay + frac * (end.secOfDay - reference.secOfDay);

    const gapSec = Math.round(nowSecOfDay - rivalSecAtMyPos);
    const distToNextCP = nextCP.alongM - myAlongM;
    const secUntilRivalCP = nextCP.secOfDay - nowSecOfDay;

    let requiredKmh = null;
    if (secUntilRivalCP > 0) {
      requiredKmh = Math.round((distToNextCP / secUntilRivalCP) * 3.6 * 100) / 100;
    }

    const absGap = Math.abs(gapSec);
    const min = Math.floor(absGap / 60);
    const sec = absGap % 60;
    const gapFmt = `${min}:${sec < 10 ? '0' : ''}${sec}`;
    const distKmFmt = (distToNextCP / 1000.0).toFixed(1);

    let speedAdvice, pace;
    if (secUntilRivalCP <= 0 || !Number.isFinite(requiredKmh) || requiredKmh > 160) {
      pace = 'unreachable';
      speedAdvice = 'Su paso por este CP ya no es alcanzable al ritmo estimado';
    } else if ((myCurrentSpeedKmh || 0) >= requiredKmh) {
      pace = 'good';
      speedAdvice = `BUEN RITMO · a esta velocidad ${gapSec > 0 ? 'recuperarías la brecha' : 'conservarías la ventaja'} al CP`;
    } else {
      pace = 'behind';
      speedAdvice = `FALTAN ${Math.ceil(requiredKmh - (myCurrentSpeedKmh || 0))} km/h de promedio · objetivo estimado ${Math.ceil(requiredKmh)} km/h hasta el CP`;
    }

    const relation = gapSec > 0 ? `Vas +${gapFmt} atrás` : `Vas -${gapFmt} adelante`;
    const summary = `${relation} de #${this.rivalBib} (${pilotName}) · ${nextCP.checkpoint} en ${distKmFmt} km · ${speedAdvice}`;

    return {
      active: true,
      pilotName: pilotName,
      pace: pace,
      extrapolated: !prevCP,
      gapSec: gapSec,
      gapFmt: gapFmt,
      isBehind: gapSec > 0,
      nextCPName: nextCP.checkpoint,
      distToNextKm: distKmFmt,
      requiredKmh: requiredKmh,
      speedAdvice: speedAdvice,
      text: summary
    };
  }
}

// ======================================================================
// MAIN RALLY COPILOT WITH MAPLIBRE GL (VECTOR 3D ENGINE)
// ======================================================================
class RallyApp {
  constructor() {
    this.map = null;
    this.route = null;
    this.wpMarkers = [];
    this.racerMarker = null;

    this.siren = new RallyAudioSiren();
    this.notifier = new SmartwatchSpamNotifier();
    this.ghost = new RallyGhostTracker();

    // Off-route hysteresis logic
    this.thresholdM = 20;
    this.offRouteConsecutive = 0;
    this.onRouteConsecutive = 0;
    this.isOffRoute = false;
    this.lastSeg = -1;

    // 3D Cockpit & Following
    this.cockpit3D = false;
    this.followVehicle = true;

    // Simulation state
    this.simulating = false;
    this.simIndex = 0;
    this.simAlongM = 0;
    this.simElapsedSec = 0;
    this.simClockBase = null;
    this.simSpeedKmh = 65;
    this.simTimer = null;
    this.simOffsetM = 0;

    // GPS Live state
    this.watchId = null;
    this.currentLat = 0;
    this.currentLon = 0;
    this.currentSpeed = 0;
    this.currentHeading = 0;

    // Límites territoriales estrictos de Ecuador
    const ECUADOR_BOX = [
      [-81.5, -5.2], // [lon, lat] suroeste
      [-75.0, 1.6]   // [lon, lat] noreste
    ];
    const ecuadorBounds = [-81.5, -5.2, -75.0, 1.6];
    const origin = window.location.origin;

    // Servidor de teselas local ultra-rápido (< 10ms desde disco duro) 100% LIBRE (SIN API KEY)
    this.styles = {
      gpx: {version:8, sources:{}, layers:[{id:'gpx-background',type:'background',paint:{'background-color':'#17191e'}}]},
      satellite: {
        version: 8,
        sources: {
          'ecuador-sat': {
            type: 'raster',
            tiles: [origin + '/api/tiles/satellite/{z}/{x}/{y}.png?v=12'],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© Google',
            bounds: [-180, -85.051129, 180, 85.051129]
          }
        },
        layers: [{ id: 'sat-layer', type: 'raster', source: 'ecuador-sat' }]
      },
      topo: {
        version: 8,
        sources: {
          'ecuador-topo': {
            type: 'raster',
            tiles: [origin + '/api/tiles/topo/{z}/{x}/{y}.png?v=12'],
            tileSize: 256,
            maxzoom: 16,
            attribution: 'Tiles © Esri · Sources: Esri, HERE, Garmin, USGS, OpenStreetMap contributors',
            bounds: [-180, -85.051129, 180, 85.051129]
          }
        },
        layers: [{ id: 'topo-layer', type: 'raster', source: 'ecuador-topo' }]
      },
      terrain: {
        version: 8,
        sources: {
          'ecuador-terrain': {
            type: 'raster',
            tiles: [origin + '/api/tiles/terrain/{z}/{x}/{y}.png?v=12'],
            tileSize: 256,
            maxzoom: 15,
            attribution: '© Google',
            bounds: [-180, -85.051129, 180, 85.051129]
          }
        },
        layers: [{ id: 'terrain-layer', type: 'raster', source: 'ecuador-terrain' }]
      },
      osm: {
        version: 8,
        sources: {
          'ecuador-osm': {
            type: 'raster',
            tiles: [origin + '/api/tiles/osm/{z}/{x}/{y}.png?v=12'],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© OpenStreetMap contributors',
            bounds: [-180, -85.051129, 180, 85.051129]
          }
        },
        layers: [{ id: 'osm-layer', type: 'raster', source: 'ecuador-osm' }]
      }
    };

    // Callejero que acompaña al modo de color; en oscuro se invierte la misma imagen, sin otro proveedor.
    this.styles.auto = {
      version: 8,
      sources: { 'auto-osm': { ...this.styles.osm.sources['ecuador-osm'] } },
      layers: [
        { id: 'auto-background', type: 'background', paint: { 'background-color': '#17191e' } },
        { id: 'auto-layer', type: 'raster', source: 'auto-osm', paint: {} }
      ]
    };

    Object.assign(this.styles, RallyMaps.styles(origin));
    this.applyMode();
    window.addEventListener('rallymode', () => this.applyMode());
    this.initElements();
    this.initMap(ECUADOR_BOX);
    this.attachEvents();
    this.race = new RallyRacePanel(this);
    this.navigation = new RallyNavigation(this);
    this.cockpit = new RallyCockpit(this);
    this.trail = new RallyTrail(this);
    this.places = new RallyPlaces(this);
    this.raceView = new RallyRaceView(this);
    this.recording = new RallyRecording(this);
    this.drill = new RallyDrill(this);
    this.loadSampleOrServer();
  }

  initElements() {
    this.dom = {
      alertBanner: document.getElementById('alert-banner'),
      alertTitle: document.getElementById('alert-title'),
      alertSub: document.getElementById('alert-subtitle'),
      alertArrow: document.getElementById('alert-arrow'),
      alertBearing: document.getElementById('alert-bearing'),
      statStatus: document.getElementById('stat-status'),
      statOffM: document.getElementById('stat-off-m'),
      statSpeed: document.getElementById('stat-speed'),
      bigSpeed: document.getElementById('big-speed'),
      progressBar: document.getElementById('progress-bar'),
      progressPct: document.getElementById('progress-pct'),
      progressKm: document.getElementById('progress-km'),
      ghostHud: document.getElementById('ghost-hud'),
      rivalBadge: document.getElementById('rival-badge'),
      ghostDelta: document.getElementById('ghost-delta'),
      ghostTargetCP: document.getElementById('ghost-target-cp'),
      ghostReqSpeed: document.getElementById('ghost-req-speed'),
      btnSimToggle: document.getElementById('btn-sim-toggle'),
      btnSimDeviate: document.getElementById('btn-sim-deviate'),
      btnSimReturn: document.getElementById('btn-sim-return'),
      btn3d: document.getElementById('btn-3d'),
      btnMute: document.getElementById('btn-mute'),
      btnFollow: document.getElementById('btn-follow'),
      btnTestWatch: document.getElementById('btn-test-watch'),
      modalLoad: document.getElementById('modal-load'),
      selectRoutes: document.getElementById('select-server-routes'),
      selectRival: document.getElementById('select-rival'),
      selectLayer: document.getElementById('select-layer-style')
    };
  }

  initMap(ECUADOR_BOX) {
    this.baseStyleReady = false;
    this.activeBaseMap = 'gpx';
    // MapLibre GL configurado con Satélite Híbrido HD y Topográfico 100% Libre sin marcas de agua
    this.map = new maplibregl.Map({
      container: 'map',
      style: { ...this.styles.gpx, glyphs: RallyMaps.glyphs },   // el fondo elegido se añade al cargar
      center: [-78.53, -1.17],
      zoom: 12.5,
      minZoom: 2,
      maxZoom: 18,

      pitch: this.cockpit3D ? 50 : 0,
      bearing: 0,
      attributionControl: { compact: true }
    });

    // Al girar el teléfono cambia lo que tapa la tarjeta: volver a encuadrar.
    const reframe = () => {
      if (this.raceView?.on) { this.raceView.follow(this.currentLon, this.currentLat, this.currentHeading, this.currentSpeed); return; }
      if (!this.route || !this.followVehicle || this.viewTouched || this.navigation?.previewRoute) return;
      if (document.body.classList.contains('trip-live')) {
        if (this.currentLat) this.map.jumpTo({ center: [this.currentLon, this.currentLat] }).panBy(this.viewOffset().map(v => -v), { duration: 0 });
      } else this.fitRoute();
    };
    this.map.on('resize', reframe);
    new ResizeObserver(reframe).observe(document.getElementById('trip-card'));
    // El mapa ignora el primer cambio de tamaño: si se gira el teléfono al abrir, quedaría a medias.
    new ResizeObserver(() => this.map.resize()).observe(this.map.getContainer());
    this.map.on('movestart', e => { if (e.originalEvent) this.viewTouched = true; });
    this.map.on('dragstart', () => { this.followVehicle=false; this.dom.btnFollow.classList.remove('active'); });
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    this.map.on('error', event => {
      const sourceIds = Object.keys(this.styles[this.activeBaseMap].sources);
      if (sourceIds.includes(event.sourceId) || sourceIds.includes(event.error?.sourceId)) {
        const status = document.getElementById('map-layer-status');
        status.textContent = 'No se pudo cargar esta capa. Revisa la conexión; tu ruta y los avisos siguen funcionando.';
        status.hidden = false;
      }
    });
    this.map.on('style.load', () => {
      this.baseStyleReady = true;
      this.setBaseMap(this.dom.selectLayer.value);
      this.reapplyRouteLayers();
    });

    this.map.on('load', () => {
      this.reapplyRouteLayers();
      this.navigation?.draw();
    });
  }

  /** Lleva el modo claro u oscuro al mapa, también en marcha y sin recargarlo. */
  applyMode() {
    const dark = window.rallyMode?.dark ?? true, background = { 'background-color': dark ? '#17191e' : '#f1f3ea' };
    const paints = {
      'gpx-background': background,
      'auto-background': background,
      'auto-layer': dark
        ? { 'raster-saturation': -1, 'raster-brightness-min': 0.95, 'raster-brightness-max': 0.09 }
        : { 'raster-saturation': -0.45, 'raster-brightness-min': 0, 'raster-brightness-max': 1 },
      // Invertirlo estropearía el relieve: de noche solo se atenúa.
      'tecnico-layer': { 'raster-brightness-max': dark ? 0.72 : 1 }
    };
    for (const layer of RallyMaps.liteLayers(dark)) paints[layer.id] = layer.paint;
    for (const layer of ['gpx', 'auto', 'tecnico', 'lite'].flatMap(name => this.styles[name].layers)) {
      layer.paint = paints[layer.id];
      if (this.map?.getLayer(layer.id)) for (const [key, value] of Object.entries(layer.paint)) this.map.setPaintProperty(layer.id, key, value);
    }
  }

  setBaseMap(name) {
    const base = this.styles[name];
    if (!base || !this.baseStyleReady) return;
    this.activeBaseMap = name;
    const status = document.getElementById('map-layer-status');
    status.hidden = true;
    if (name === 'topo' || name === 'terrain') {
      status.textContent = name === 'topo' ? 'Topográfico · detalle regional ampliado' : 'Relieve regional · puede omitir caminos y trochas';
      status.hidden = false;
    }

    // Only replace the background; GPX, markers and camera stay untouched.
    for (const [id, source] of Object.entries(base.sources)) {
      if (!this.map.getSource(id)) this.map.addSource(id, source);
    }
    for (const layer of base.layers) {
      if (!this.map.getLayer(layer.id)) {
        // Siempre por debajo de cualquier línea de ruta: la del GPX y la de «Ir aquí».
        const line = this.map.getStyle().layers.find(l => /^(rally-route|navigation)-/.test(l.id));
        this.map.addLayer(layer, line?.id);
      }
    }
    for (const [key, style] of Object.entries(this.styles)) {
      for (const layer of style.layers) {
        if (this.map.getLayer(layer.id)) {
          this.map.setLayoutProperty(layer.id, 'visibility', key === name ? 'visible' : 'none');
        }
      }
    }
  }

  attachEvents() {
    const simPanel = document.getElementById('sim-toolbar');
    document.getElementById('btn-sim-panel').onclick = (e) => {
      simPanel.hidden = !simPanel.hidden;
      e.currentTarget.setAttribute('aria-expanded', String(!simPanel.hidden));
    };
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { this.openModal(false); simPanel.hidden = true; document.getElementById('btn-sim-panel').setAttribute('aria-expanded', 'false'); }
    });
    // 3D Cockpit toggle
    this.dom.btn3d.onclick = () => {
      this.cockpit3D = !this.cockpit3D;
      this.dom.btn3d.classList.toggle('active', this.cockpit3D);
      this.dom.btn3d.innerText = this.cockpit3D ? '3D' : '2D';
      
      this.map.easeTo({
          offset: this.viewOffset(),
        pitch: this.cockpit3D ? 55 : 0,
        bearing: this.cockpit3D ? this.currentHeading : 0,
        duration: 500
      });
    };

    // Layer style switcher
    this.dom.selectLayer.onchange = (e) => {
      this.setBaseMap(e.target.value);
    };

    // Modal
    document.getElementById('btn-open-load').onclick = () => this.openModal(true);
    document.getElementById('btn-close-modal').onclick = () => this.openModal(false);

    // Audio & follow
    this.dom.btnMute.onclick = () => {
      const isMuted = this.siren.toggleMute();
      this.dom.btnMute.innerHTML = isMuted ? '×♪' : '♪';
      this.dom.btnMute.setAttribute('aria-label', isMuted ? 'Activar alarma sonora' : 'Silenciar alarma sonora');
      if (!isMuted && this.isOffRoute) this.siren.start();
      this.dom.btnMute.classList.toggle('active', !isMuted);
    };

    this.dom.btnFollow.onclick = () => {
      this.followVehicle = !this.followVehicle;
      this.dom.btnFollow.classList.toggle('active', this.followVehicle);
      if (this.followVehicle && this.currentLat) {
        this.map.flyTo({ center: [this.currentLon, this.currentLat], offset: this.viewOffset() });
      }
    };

    this.dom.btnTestWatch.onclick = () => {
      this.notifier.sendTestSpam();
      alert('¡Comprobación enviada!\nRevisa tu reloj: llegarán 3 notificaciones con vibración.');
    };

    // Simulator
    const speedInput = document.getElementById('sim-speed');
    const setSpeed = value => {
      this.simSpeedKmh = Math.max(0, Math.min(160, Number(value)));
      speedInput.value = this.simSpeedKmh;
      document.getElementById('sim-speed-value').textContent = `${this.simSpeedKmh} km/h`;
    };
    speedInput.oninput = e => setSpeed(e.target.value);
    document.getElementById('sim-speed-down').onclick = () => setSpeed(this.simSpeedKmh - 5);
    document.getElementById('sim-speed-up').onclick = () => setSpeed(this.simSpeedKmh + 5);
    this.dom.btnSimToggle.onclick = () => this.toggleSimulation();
    this.dom.btnSimDeviate.onclick = () => this.simulateDeviation();
    this.dom.btnSimReturn.onclick = () => this.simulateReturn();

    // Drag and Drop
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-gpx-input');
    dropZone.onclick = () => fileInput.click();

    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (file) this.readGpxFile(file);
      e.target.value = '';   // permite volver a elegir el mismo archivo
    };

    window.ondragover = (e) => { e.preventDefault(); dropZone.classList.add('dragover'); };
    window.ondragleave = (e) => { e.preventDefault(); dropZone.classList.remove('dragover'); };
    window.ondrop = (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        this.readGpxFile(e.dataTransfer.files[0]);
      }
    };

    // Server route select
    this.dom.selectRoutes.onchange = (e) => {
      if (e.target.value) this.loadServerRoute(e.target.value);
    };

    // Rival select
    this.dom.selectRival.onchange = (e) => {
      const bib = e.target.value;
      this.ghost.selectRival(bib);
      if (!this.race?.enabled) this.dom.rivalBadge.innerText = `#${bib || '--'}`;
    };

    // CSV input
    document.getElementById('file-csv-input').onchange = (e) => {
      const file = e.target.files[0];
      if (file) this.readCsvFile(file);
    };

    // Real GPS toggle
    document.getElementById('btn-gps-toggle').onclick = () => this.toggleLiveGps();

  }

  openModal(show) {
    this.dom.modalLoad.classList.toggle('open', show);
  }

  // ------------------------------------------------------------------
  // GPX PARSING & DISPLAY IN MAPLIBRE GL
  // ------------------------------------------------------------------
  readGpxFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        this.loadGpxXml(e.target.result, file.name);
        if (!this.cockpit?.setupActive) this.openModal(false);
      } catch (err) {
        alert('Error al leer GPX: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  loadGpxXml(xmlText, fallbackName) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'text/xml');

    let name = fallbackName || 'Ruta Rally';
    // El mismo orden que usa Android al guardarla en «Mis rutas».
    const nameEl = doc.querySelector('trk > name') || doc.querySelector('metadata > name');
    if (nameEl?.textContent.trim()) name = nameEl.textContent.trim();

    const trkpts = doc.querySelectorAll('trkpt, rtept');
    if (!trkpts || trkpts.length < 2) {
      throw new Error('El archivo no contiene puntos de track (<trkpt>) válidos.');
    }

    const rawPoints = [];
    trkpts.forEach(pt => {
      const lat = parseFloat(pt.getAttribute('lat'));
      const lon = parseFloat(pt.getAttribute('lon'));
      if (!isNaN(lat) && !isNaN(lon)) rawPoints.push({ lat, lon, ele: pt.querySelector('ele') ? parseFloat(pt.querySelector('ele').textContent) : null });
    });

    const wpts = doc.querySelectorAll('wpt');
    const rawWaypoints = [];
    wpts.forEach(wp => {
      const lat = parseFloat(wp.getAttribute('lat'));
      const lon = parseFloat(wp.getAttribute('lon'));
      const wName = wp.querySelector('name') ? wp.querySelector('name').textContent : 'CP';
      const wDesc = wp.querySelector('desc') ? wp.querySelector('desc').textContent : '';
      if (!isNaN(lat) && !isNaN(lon)) rawWaypoints.push({ lat, lon, name: wName, desc: wDesc });
    });

    const nextRoute = new RallyRoute(name, rawPoints, rawWaypoints);
    if (this.simulating) this.stopSimulation();
    this.simIndex = 0;
    this.simAlongM = 0;
    this.simElapsedSec = 0;
    this.simClockBase = null;
    if (this.navigation) this.navigation.returnToRally();
    this.route = nextRoute;
    this.simOffsetM = 0;
    this.dom.btnSimDeviate.classList.remove('active');
    this.dom.btnSimReturn.classList.remove('active');
    if (this.racerMarker && this.watchId === null) {
      this.racerMarker.setLngLat([nextRoute.points[0].lon, nextRoute.points[0].lat]);
    }
    if (this.race) this.race.routeChanged();
    document.getElementById('route-name').textContent = this.route.name;
    document.getElementById('route-total').textContent = (this.route.totalM / 1000).toFixed(1) + ' km';
    document.getElementById('remaining-km').textContent = (this.route.totalM / 1000).toFixed(1) + ' km';
    this.dom.progressBar.style.width = '0%';
    this.dom.progressPct.innerText = '0%';
    this.dom.progressKm.innerText = `0.0 / ${(this.route.totalM / 1000).toFixed(1)} km`;
    this.routeXml = xmlText;
    this.trail?.routeChanged();
    this.renderRouteOnMap();
    if(window.AndroidRally?.saveRoute)AndroidRally.saveRoute(xmlText);
    this.ghost.setData(this.route, this.ghost.times);

    // Reset status
    this.lastSeg = -1;
    this.armed = null;
    this.isOffRoute = false;
    this.offRouteConsecutive = 0;
    this.onRouteConsecutive = 0;
    this.updateStatusOnRoute();

    console.log(`Ruta lista: ${this.route.name} (${Math.round(this.route.totalM / 1000)} km)`);
  }

  /** Espacio del mapa que tapan la barra superior, los botones y la tarjeta del recorrido. */
  viewPadding() {
    const map = this.map.getContainer().getBoundingClientRect();
    const card = document.getElementById(this.places?.place ? 'place-card' : 'trip-card').getBoundingClientRect();
    if (card.width > map.width * 0.7) {   // teléfono en vertical: la tarjeta tapa la parte baja
      const bottom = Math.min(map.bottom - card.top + 30, map.height - 220);
      const guide = document.getElementById('nav-instruction').getBoundingClientRect();   // 0 si no se navega
      return { top: Math.max(120, Math.min(guide.bottom - map.top + 40, map.height - bottom - 90)), right: 80, bottom, left: 60 };
    }
    const top = map.height > 600 ? 110 : 60;
    return { top, right: 90, bottom: 50, left: Math.min(card.right - map.left + 50, map.width - 200) };
  }

  fitRoute() {
    const coords = this.route.points.map(p => [p.lon, p.lat]);
    const bounds = coords.reduce((b, coord) => b.extend(coord), new maplibregl.LngLatBounds(coords[0], coords[0]));
    // En el siguiente cuadro la tarjeta ya tiene su tamaño final. Sin animación: otro movimiento la cortaría a medias.
    requestAnimationFrame(() => this.map.fitBounds(bounds, {
      padding: this.viewPadding(), pitch: this.cockpit3D ? 50 : 0, duration: 0
    }));
  }

  /** Desplaza el centro para que la posición quede en medio de la zona visible, nunca bajo la tarjeta. */
  viewOffset() {
    const p = this.viewPadding();
    return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
  }

  renderRouteOnMap() {
    if (!this.route || !this.map) return;
    this.reapplyRouteLayers();

    this.viewTouched = false;
    this.fitRoute();
  }

  reapplyRouteLayers() {
    if (!this.route || !this.baseStyleReady) return;

    // GeoJSON Data
    const geojsonData = {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: this.route.points.map(p => [p.lon, p.lat])
      }
    };

    // Remove existing if any
    if (this.map.getSource('rally-route-src')) {
      if (this.map.getLayer('rally-route-casing')) this.map.removeLayer('rally-route-casing');
      if (this.map.getLayer('rally-route-line')) this.map.removeLayer('rally-route-line');
      this.map.removeSource('rally-route-src');
    }

    // Add source
    this.map.addSource('rally-route-src', {
      type: 'geojson',
      tolerance: 0,
      data: geojsonData
    });

    // Dark outline casing
    this.map.addLayer({
      id: 'rally-route-casing',
      type: 'line',
      source: 'rally-route-src',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#15170d',
        'line-width': 10,
        'line-opacity': 0.8
      }
    });

    // High-visibility glowing neon route line
    this.map.addLayer({
      id: 'rally-route-line',
      type: 'line',
      source: 'rally-route-src',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#d8f34a',
        'line-width': 6,
        'line-opacity': 1.0
      }
    });

    // Render Waypoints markers
    this.wpMarkers.forEach(m => m.remove());
    this.wpMarkers = [];

    this.route.waypoints.forEach((wp, idx) => {
      let pinClass = 'waypoint-pin';
      if (idx === 0) pinClass += ' start';
      else if (idx === this.route.waypoints.length - 1) pinClass += ' finish';

      const el = document.createElement('div');
      el.className = pinClass;
      // El GPX puede venir de otra persona: sus textos nunca se interpretan como HTML.
      el.textContent = `${wp.name} · ${(wp.alongM / 1000).toFixed(1)}k`;
      const info = document.createElement('div'), infoName = document.createElement('b');
      infoName.textContent = wp.name;
      info.append(infoName);
      for (const text of [wp.desc, `Km ${(wp.alongM / 1000).toFixed(2)}`]) {
        if (!text) continue;
        const row = document.createElement('div');
        row.textContent = text;
        info.append(row);
      }

      const m = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([wp.lon, wp.lat])
        .setPopup(new maplibregl.Popup({ offset: 25 }).setDOMContent(info))
        .addTo(this.map);

      this.wpMarkers.push(m);
    });

    this.ensureRacerMarker(this.route.points[0].lon, this.route.points[0].lat);
  }

  ensureRacerMarker(lon, lat) {
    if (this.racerMarker || !this.map) return;
    const racerEl = document.createElement('div');
    racerEl.className = 'racer-marker-icon'; racerEl.id = 'racer-pin';
    racerEl.innerHTML = '<div class="racer-heading-cone" id="racer-cone"></div>';
    this.racerMarker = new maplibregl.Marker({element:racerEl,anchor:'center',rotationAlignment:'map',pitchAlignment:'map'})
      .setLngLat([lon,lat]).addTo(this.map);
  }

  // ------------------------------------------------------------------
  // POSITION UPDATE & ENGINE CORE
  // ------------------------------------------------------------------
  onPositionUpdate(lat, lon, speedKmh, headingDeg, accuracyM = null) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    if (!this.simulating && Number.isFinite(accuracyM) && accuracyM > Math.max(50, this.thresholdM)) {
      this.offRouteConsecutive = 0;
      this.onRouteConsecutive = 0;
      this.navigation?.markUncertain();
      document.getElementById('mode-indicator').textContent = `GPS IMPRECISO · ±${Math.round(accuracyM)} m`;
      if (!this.isOffRoute) this.dom.statStatus.innerText = 'ESPERANDO PRECISIÓN';
      return;
    }
    this.currentLat = lat;
    this.currentLon = lon;
    this.currentSpeed = Math.max(0, speedKmh || 0);
    this.currentHeading = headingDeg || 0;

    this.ensureRacerMarker(lon, lat);
    // Update racer pin on map
    if (this.racerMarker) {
      this.racerMarker.setLngLat([lon, lat]);
      this.racerMarker.setRotation(this.currentHeading);
    }

    // Follow vehicle in 3D Cockpit or 2D mode
    if (this.raceView?.on) this.raceView.follow(lon, lat, headingDeg, this.currentSpeed);
    else if (this.followVehicle && this.map) {
      if (this.cockpit3D) {
        this.map.easeTo({
          offset: this.viewOffset(),
          center: [lon, lat],
          bearing: headingDeg,
          pitch: 55,
          duration: 300
        });
      } else {
        this.map.easeTo({
          offset: this.viewOffset(),
          center: [lon, lat],
          duration: 300
        });
      }
    }

    document.getElementById('mode-indicator').textContent = this.simulating ? 'SIMULACIÓN' : 'GPS · POSICIÓN';
    if (!this.isOffRoute) { this.dom.statStatus.innerText = 'EN RUTA'; }
    // Update HUD
    this.dom.bigSpeed.innerText = Math.round(this.currentSpeed);
    this.dom.statSpeed.innerText = Math.round(this.currentSpeed);

    if (this.navigation) this.navigation.updatePosition(lat, lon, this.currentSpeed, this.simulating);
    this.cockpit?.position();
    if (this.navigation?.active) {
      document.getElementById('mode-indicator').textContent = 'GPS · NAVEGACIÓN';
      return;
    }
    if (!this.route) return;

    // Project onto route
    const proj = this.route.project(lat, lon, this.lastSeg, 60);
    this.lastSeg = proj.seg;

    // Progress bar
    const pct = Math.min(100, Math.round((proj.alongM / this.route.totalM) * 100));
    this.dom.progressBar.style.width = `${pct}%`;
    this.dom.progressPct.innerText = `${pct}%`;
    this.trail?.progress(proj.alongM / this.route.totalM);
    this.dom.progressKm.innerText = `${(proj.alongM / 1000).toFixed(1)} / ${(this.route.totalM / 1000).toFixed(1)} km`;

    document.getElementById('remaining-km').textContent = (Math.max(0, this.route.totalM - proj.alongM) / 1000).toFixed(1) + ' km';

    this.raceView?.update(proj);

    // Off-route check with hysteresis
    const distM = proj.distM;
    this.dom.statOffM.innerText = distM < 1000 ? `${Math.round(distM)} m` : `${(distM / 1000).toFixed(1)} km`;

    // Las mismas reglas que usa el reloj (OffRouteDetector): con GPS impreciso se exige más distancia.
    const errorM = Number.isFinite(accuracyM) ? accuracyM : 0, limitM = Math.max(this.thresholdM, errorM * 1.5);
    const backM = Math.max(this.thresholdM * 0.625, Math.min(this.thresholdM * 0.8, 12), errorM);

    this.growing = distM - this.lastOffM >= 3 ? (this.growing || 0) + 1 : 0;
    this.lastOffM = distM;
    const leaving = this.growing >= 2 && this.thresholdM >= 20 && errorM <= 8;

    if (this.approaching(distM)) {
      const back = calcBearing(lat, lon, proj.trackLat, proj.trackLon);
      this.showApproach(distM, bearingToCardinal(back), back);
    } else if (distM > (this.isOffRoute ? backM : limitM)) {
      this.offRouteConsecutive++;
      this.onRouteConsecutive = 0;

      // Tres lecturas seguidas, dos si ya estás claramente lejos, o una si vienes alejándote
      if (this.isOffRoute || this.offRouteConsecutive >= 3 || (this.offRouteConsecutive === 2 && distM > limitM * 1.5) || leaving) {
        const bearingBack = calcBearing(lat, lon, proj.trackLat, proj.trackLon);
        const cardDir = bearingToCardinal(bearingBack);

        if (!this.isOffRoute) {
          this.isOffRoute = true;
          this.triggerOffRouteAlert(distM, cardDir, bearingBack);
        } else {
          this.updateOffRouteAlert(distM, cardDir, bearingBack);
        }
      }
    } else {
      this.onRouteConsecutive++;
      this.offRouteConsecutive = 0;

      // 2 consecutive good readings clear ALARM
      if (this.onRouteConsecutive >= 2 && this.isOffRoute) {
        this.isOffRoute = false;
        this.clearOffRouteAlert();
      }
    }

    // Position objectives take priority over the legacy CSV ghost.
    if (this.race) this.race.updatePosition(proj.alongM);
    if (this.race?.enabled) return;

    // Ghost status
    const nowSec = this.getCurrentSecOfDay();
    const gStatus = this.ghost.computeStatus(proj.alongM, nowSec, this.currentSpeed);
    this.updateGhostHud(gStatus);
  }

  getCurrentSecOfDay() {
    if (this.simulating && this.simClockBase !== null) return this.simClockBase + this.simElapsedSec;
    const d = new Date();
    return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  }

  // ------------------------------------------------------------------
  // ALERTS & SMARTWATCH SPAM
  // ------------------------------------------------------------------
  /** Si empiezas lejos, aún vas hacia la ruta: no es un desvío. La misma regla que usa el reloj (AlertPolicy). */
  approaching(distM) {
    if (this.simulating) return false;
    if (this.armed === null) this.armed = distM <= 500;
    if (!this.armed && distM <= Math.max(this.thresholdM, 30)) { this.armed = true; this.clearOffRouteAlert(); this.dom.alertTitle.innerText = 'Llegaste a la ruta'; }
    return !this.armed;
  }

  /** Rumbo tal como se ve: si el mapa gira contigo, la flecha gira igual. */
  onScreen(bearingDeg) {
    // En la vista inclinada el mapa aún está girando hacia tu rumbo: cuenta el giro final, no el del momento.
    const turning = this.cockpit3D && this.followVehicle && !this.raceView?.on;
    return Math.round(bearingDeg - (turning ? this.currentHeading : this.map?.getBearing?.() || 0));
  }

  showApproach(distM, cardDir, bearingDeg) {
    this.dom.statStatus.innerText = 'HACIA LA RUTA';
    this.dom.alertBanner.className = 'approach';
    this.dom.alertBanner.style.display = this.cockpit?.driving ? 'flex' : 'none';
    this.dom.alertTitle.innerText = `Ruta a ${distanceText(distM)}`;
    this.dom.alertSub.innerText = `Está hacia el ${cardDir}. Te avisaré cuando llegues y te salgas`;
    this.dom.alertArrow.style.transform = `rotate(${this.onScreen(bearingDeg)}deg)`;
    this.dom.alertBearing.innerText = `${Math.round(bearingDeg)}° ${cardDir}`;
  }

  triggerOffRouteAlert(distM, cardDir, bearingDeg) {
    clearTimeout(this.recoveryTimer);
    document.body.classList.add('nav-notice-active');
    document.body.classList.add('off-route-active');
    this.dom.statStatus.innerText = 'FUERA';
    this.dom.statStatus.style.color = 'var(--danger-ink)';

    this.dom.alertBanner.className = 'off-route';
    this.dom.alertBanner.style.display = 'flex';
    this.dom.alertTitle.innerText = `Fuera de ruta · ${distanceText(distM)}`;
    this.dom.alertSub.innerText = `Vuelve hacia el ${cardDir} para retomar la traza`;
    this.dom.alertArrow.style.transform = `rotate(${this.onScreen(bearingDeg)}deg)`;
    this.dom.alertBearing.innerText = `${Math.round(bearingDeg)}° ${cardDir}`;

    this.siren.start();
    this.cockpit?.say('Fuera de ruta. Revisa la traza.', 'off-route', true);
    if (!this.simulating) this.notifier.startSpam(distM, cardDir, bearingDeg);
  }

  updateOffRouteAlert(distM, cardDir, bearingDeg) {
    this.dom.alertTitle.innerText = `Fuera de ruta · ${distanceText(distM)}`;
    this.dom.alertSub.innerText = `Vuelve hacia el ${cardDir} para retomar la traza`;
    this.dom.alertArrow.style.transform = `rotate(${this.onScreen(bearingDeg)}deg)`;
    this.dom.alertBearing.innerText = `${Math.round(bearingDeg)}° ${cardDir}`;
    this.notifier.updateData(distM, cardDir, bearingDeg);
  }

  clearOffRouteAlert() {
    clearTimeout(this.recoveryTimer);
    document.body.classList.add('nav-notice-active');
    document.body.classList.remove('off-route-active');
    this.dom.statStatus.innerText = 'EN RUTA';
    this.dom.statStatus.style.color = 'var(--success)';

    this.dom.alertBanner.className = 'on-route-recovered';
    this.dom.alertTitle.innerText = 'Ruta recuperada';
    this.dom.alertSub.innerText = 'En la traza · continúa tu recorrido';
    this.dom.alertArrow.style.transform = 'rotate(0deg)';
    this.dom.alertBearing.innerText = 'OK';

    this.recoveryTimer = setTimeout(() => {
      if (!this.isOffRoute) {
        this.dom.alertBanner.style.display = 'none';
        document.body.classList.remove('nav-notice-active');
      }
    }, 4000);

    this.siren.stop();
    this.siren.playPositive?.();
    this.cockpit?.say('De nuevo en ruta.', 'recovered', true);
    this.notifier.stopSpam();
  }

  updateStatusOnRoute() {
    clearTimeout(this.recoveryTimer);
    document.body.classList.remove('nav-notice-active');
    document.body.classList.remove('off-route-active');
    this.siren.stop();
    this.notifier.stopSpam();
    this.dom.statStatus.innerText = 'RUTA CARGADA';
    this.dom.statStatus.style.color = 'var(--success)';
    this.dom.alertBanner.style.display = 'none';
  }

  // ------------------------------------------------------------------
  // GHOST HUD
  // ------------------------------------------------------------------
  updateGhostHud(g) {
    if (this.race?.enabled) return;
    if (!g.active) {
      this.dom.ghostDelta.innerText = '--:--';
      this.dom.ghostTargetCP.innerText = g.text || 'Sin rival seleccionado';
      this.dom.ghostHud.dataset.pace = 'idle';
      this.dom.ghostReqSpeed.innerText = 'Carga el CSV del organizador';
      return;
    }

    if (g.finished) {
      this.dom.ghostHud.dataset.pace = 'idle';
      this.dom.ghostDelta.innerText = 'FIN';
      this.dom.ghostDelta.className = 'ghost-delta ahead';
      this.dom.ghostTargetCP.innerText = g.text;
      this.dom.ghostReqSpeed.innerText = 'Especial completado';
      return;
    }

    this.dom.rivalBadge.innerText = `#${this.ghost.rivalBib} ${g.pilotName}`;
    this.dom.ghostDelta.innerText = `${g.gapSec > 0 ? '+' : g.gapSec < 0 ? '−' : ''}${Math.abs(g.gapSec)} s`;
    this.dom.ghostDelta.className = 'ghost-delta ' + (g.isBehind ? 'behind' : 'ahead');
    const relation = g.gapSec > 0 ? 'detrás' : g.gapSec < 0 ? 'por delante' : 'a la par';
    this.dom.ghostTargetCP.innerText = `${relation} de #${this.ghost.rivalBib} · ${g.nextCPName} a ${g.distToNextKm} km`;
    this.dom.ghostHud.dataset.pace = this.isOffRoute ? 'off-route' : g.pace;
    this.dom.ghostReqSpeed.innerText = this.isOffRoute
      ? 'FUERA DE RUTA · retoma la traza antes de comparar el ritmo'
      : `${g.speedAdvice}\n${g.extrapolated ? 'Proyección antes del primer CP' : 'Según horas del CSV'} · estimación, no velocidad segura`;

  }

  // ------------------------------------------------------------------
  // SIMULATION MODE
  // ------------------------------------------------------------------
  toggleSimulation() {
    if (this.simulating) this.stopSimulation();
    else this.startSimulation();
  }

  startSimulation() {
    if (this.navigation) this.navigation.returnToRally();
    if (!this.route) {
      alert('Carga primero una ruta para simular.');
      return;
    }
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
      document.getElementById('btn-gps-toggle').innerText = 'Activar GPS';
      document.getElementById('btn-gps-toggle').classList.remove('active');
    }
    if (this.simAlongM >= this.route.totalM) { this.simAlongM = 0; this.simIndex = 0; this.simElapsedSec = 0; this.simClockBase = null; }
    if (this.simClockBase === null) {
      const [first, second] = this.ghost.rivalTimes;
      this.simClockBase = first && second && second.alongM > first.alongM && second.secOfDay > first.secOfDay
        ? first.secOfDay - first.alongM * (second.secOfDay - first.secOfDay) / (second.alongM - first.alongM) + 30
        : this.getCurrentSecOfDay();
    }
    this.siren.init();
    this.simulating = true;
    this.race?.beginSimulation();
    this.dom.btnSimToggle.innerText = 'Pausar simulación';
    document.getElementById('mode-indicator').textContent = 'SIMULACIÓN';
    this.dom.btnSimToggle.classList.add('active');

    this.simLastTick = performance.now();
    this.simTimer = setInterval(() => {
      const now = performance.now();
      const dt = Math.max(0, (now - this.simLastTick) / 1000);
      this.simLastTick = now;
      this.advanceSimulation(dt);
    }, 250);
  }

  advanceSimulation(dt) {
    if (!this.route) return;
    this.simElapsedSec += dt;
    this.simAlongM = Math.min(this.route.totalM, this.simAlongM + this.simSpeedKmh / 3.6 * dt);
    while (this.simIndex < this.route.n - 2 && this.route.cum[this.simIndex + 1] < this.simAlongM) this.simIndex++;
    const p1 = this.route.points[this.simIndex], p2 = this.route.points[this.simIndex + 1];
    const segmentM = this.route.cum[this.simIndex + 1] - this.route.cum[this.simIndex];
    const t = segmentM > 0 ? (this.simAlongM - this.route.cum[this.simIndex]) / segmentM : 0;
    let lat = p1.lat + (p2.lat - p1.lat) * t;
    let lon = p1.lon + (p2.lon - p1.lon) * t;
    const bearing = calcBearing(p1.lat, p1.lon, p2.lat, p2.lon);
    if (this.simOffsetM !== 0) {
      const perpendicular = toRad((bearing + 90) % 360);
      lon += this.simOffsetM * Math.sin(perpendicular) / (toRad(1) * EARTH_RADIUS * Math.cos(toRad(lat)));
      lat += this.simOffsetM * Math.cos(perpendicular) / (toRad(1) * EARTH_RADIUS);
    }
    this.lastSeg = this.simIndex;
    this.onPositionUpdate(lat, lon, this.simSpeedKmh, bearing);
    if (this.simAlongM >= this.route.totalM) {
      this.stopSimulation();
      document.getElementById('mode-indicator').textContent = 'SIMULACIÓN COMPLETADA';
    }
  }

  stopSimulation() {
    this.simulating = false;
    if (this.simTimer) clearInterval(this.simTimer);
    this.simTimer = null;
    this.dom.btnSimToggle.innerText = 'Iniciar simulación';
    document.getElementById('mode-indicator').textContent = 'SIMULACIÓN PAUSADA';
    this.dom.btnSimToggle.classList.remove('active');
  }

  simulateDeviation() {
    this.simOffsetM = 85.0; // 85 metros fuera de pista
    this.dom.btnSimDeviate.classList.add('active');
    this.dom.btnSimReturn.classList.remove('active');
  }

  simulateReturn() {
    this.simOffsetM = 0.0;
    this.dom.btnSimReturn.classList.add('active');
    this.dom.btnSimDeviate.classList.remove('active');
  }

  // ------------------------------------------------------------------
  // REAL DEVICE GPS
  // ------------------------------------------------------------------
  toggleLiveGps() {
    if (this.simulating) this.stopSimulation();
    const btn = document.getElementById('btn-gps-toggle');
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
      btn.innerText = 'Activar GPS';
      btn.classList.remove('active');
    } else {
      if (!('geolocation' in navigator)) {
        alert('Este dispositivo no soporta geolocalización.');
        return;
      }
      btn.innerText = 'Buscando GPS';
      btn.classList.add('active');

      this.lastSeg = -1;
      const onFix = (pos) => {
        if (this.simulating || Date.now() - pos.timestamp > 15000) return;
        btn.innerText = 'GPS activo';
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const speed = (pos.coords.speed !== null && pos.coords.speed >= 0) ? (pos.coords.speed * 3.6) : 0;
        const heading = pos.coords.heading || 0;
        this.onPositionUpdate(lat, lon, speed, heading, pos.coords.accuracy);
      };

      const onErr = (err) => {
        console.warn('GPS Info:', err.message);
        btn.innerText = 'Activar GPS';
      };

      // 1. Obtener fix instantáneo de caché del teléfono (0.1s)
      navigator.geolocation.getCurrentPosition(onFix, onErr, {
        enableHighAccuracy: false,
        maximumAge: 10000,
        timeout: 2000
      });

      // 2. Mantener seguimiento de alta precisión en tiempo real
      this.watchId = navigator.geolocation.watchPosition(onFix, onErr, {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 5000
      });
    }
  }

  // ------------------------------------------------------------------
  // SERVER SYNC
  // ------------------------------------------------------------------
  async loadSampleOrServer() {
    try {
      const res = await fetch('/api/routes');
      if (res.ok) {
        const data = await res.json();
        this.dom.selectRoutes.innerHTML = '<option value="">Elegir una ruta guardada</option>';
        data.routes.forEach(r => {
          const opt = document.createElement('option');
          opt.value = r;
          opt.innerText = r;
          this.dom.selectRoutes.appendChild(opt);
        });

        this.cockpit?.showSavedRoutes(data.routes);
        const first = data.active || data.routes[0];
        if (first) this.loadServerRoute(first);
      }
    } catch (e) {
      console.warn('Servidor local:', e);
    }

    try {
      const resCsv = await fetch('/api/times');
      if (resCsv.ok) {
        const csvText = await resCsv.text();
        this.parseCsvText(csvText);
      }
    } catch (e) {}
  }

  async loadServerRoute(filename) {
    try {
      const res = await fetch('/api/routes/' + encodeURIComponent(filename));
      if (res.ok) {
        const text = await res.text();
        this.loadGpxXml(text, filename);
        this.trail?.routeReady();
      }
    } catch (e) {
      console.error(e);
    }
  }

  readCsvFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => this.parseCsvText(e.target.result);
    reader.readAsText(file);
  }

  parseCsvText(text) {
    const lines = text.split(/\r?\n/);
    if (lines.length < 2) return;

    const rows = [];
    const rivalsSet = new Map();
    const sep = lines[0].includes(';') ? ';' : ',';
    const header = lines[0].split(sep).map(h => h.trim().toLowerCase());

    const idxBib = header.findIndex(h => h === 'dorsal' || h === 'bib');
    const idxPilot = header.findIndex(h => h === 'piloto' || h === 'name');
    const idxCP = header.findIndex(h => h === 'checkpoint' || h === 'cp');
    const idxKm = header.findIndex(h => h === 'km');
    const idxTime = header.findIndex(h => h === 'hora' || h === 'time');

    for (let i = 1; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l) continue;
      const parts = l.split(sep);
      if (parts.length <= 2) continue;

      const bib = (parts[idxBib] || '').trim();
      const pilot = idxPilot >= 0 ? (parts[idxPilot] || '').trim() : `Piloto #${bib}`;
      const cp = idxCP >= 0 ? (parts[idxCP] || '').trim() : '';
      const km = idxKm >= 0 ? parseFloat(parts[idxKm]) : undefined;
      const timeStr = idxTime >= 0 ? (parts[idxTime] || '').trim() : '';

      let secOfDay = 0;
      if (timeStr) {
        const tparts = timeStr.split(':').map(Number);
        if (tparts.length >= 2) secOfDay = tparts[0] * 3600 + tparts[1] * 60 + (tparts[2] || 0);
      }

      rows.push({ dorsal: bib, piloto: pilot, checkpoint: cp, km: km, secOfDay: secOfDay });
      if (bib) rivalsSet.set(bib, pilot);
    }

    this.dom.selectRival.innerHTML = '<option value="">-- Elige rival objetivo --</option>';
    rivalsSet.forEach((name, bib) => {
      const opt = document.createElement('option');
      opt.value = bib;
      opt.innerText = `#${bib} - ${name}`;
      this.dom.selectRival.appendChild(opt);
    });

    this.ghost.setData(this.route, rows);

    if (rivalsSet.size > 0) {
      const firstBib = rivalsSet.keys().next().value;
      this.dom.selectRival.value = firstBib;
      this.ghost.selectRival(firstBib);
      if (!this.race?.enabled) this.dom.rivalBadge.innerText = `#${firstBib}`;
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.rallyApp = new RallyApp();
});
