/* Published durations and positional objectives, independent of GPS clock time. */
const RaceMath = {
  normalize(text) { return String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); },
  parsePublished(markup,url) {
    const doc=new DOMParser().parseFromString(markup,'text/html');
    const rows=[...doc.querySelectorAll('tr')].map(row=>[...row.querySelectorAll('th,td')].map(cell=>cell.textContent.replace(/\s+/g,' ').trim()));
    const header=rows.find(row=>row.some(c=>/^(?:prime|p)\s*\d+$/i.test(c))&&row.some(c=>this.normalize(c)==='nombre'));
    if(!header)throw Error('No se encontró una tabla de tiempos compatible.');
    const h=header.map(c=>this.normalize(c)),index=(...names)=>h.findIndex(c=>names.includes(c));
    const bib=index('nº','n°','numero'),name=index('nombre'),category=index('categoria'),total=index('total'),penalty=h.findIndex(c=>c.includes('penas'));
    if([bib,name,category,total].some(i=>i<0))throw Error('Faltan columnas de los resultados.');
    const stages=header.map((label,i)=>({label,i})).filter(s=>/^(?:prime|p)\s*\d+$/i.test(s.label));
    const duration=text=>/^0+:00:00(?:[.,]0+)?$/.test(text)?0:this.parseTime(text);
    const riders=rows.filter(r=>r.length===header.length&&/^\d+$/.test(r[bib])).map(r=>({bib:r[bib],name:r[name],category:r[category],total:duration(r[total]),stages:stages.map(s=>duration(r[s.i])),penalty:penalty<0?'':r[penalty]}));
    if(!riders.length)throw Error('No hay participantes legibles.');
    return {url,title:doc.querySelector('h1')?.textContent.trim()||doc.title,stages:stages.map(s=>s.label),riders,importedAt:new Date().toISOString(),publishedAt:doc.body.textContent.match(/Última actualización:\s*([\d-]+\s+[\d:]+)/)?.[1]||'No indicada'};
  },
  nearby(rows, bib, limit = 4) {
    const i=rows.findIndex(r=>r.bib===bib);
    if(i<0) return [];
    const start=Math.max(0,Math.min(i-2,rows.length-limit));
    return rows.slice(start,start+limit);
  },
  gapLabel(ms) {
    if(!Number.isFinite(ms))return 'Sin tiempo';
    const seconds=Math.round(Math.abs(ms)/1000);
    if(!seconds&&ms)return 'menos de 1 s';
    const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),rest=seconds%60;
    return [hours?hours+' h':'',minutes?minutes+' min':'',rest||(!hours&&!minutes)?rest+' s':''].filter(Boolean).join(' ');
  },
  seconds(ms) { return (ms / 1000).toLocaleString('es', {maximumFractionDigits: 3}); },
  time(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '—';
    const n = Math.round(ms), minutes = Math.floor(n / 60000);
    return `${minutes}:${String(Math.floor(n % 60000 / 1000)).padStart(2, '0')}.${String(n % 1000).padStart(3, '0')}`;
  },
  parseTime(text) {
    const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
    if (!m || +m[3] >= 60 || (m[1] && +m[2] >= 60)) return null;
    const result = ((+(m[1] || 0)*3600) + +m[2]*60 + +m[3])*1000 + +(m[4] || '').padEnd(3, '0');
    return result > 0 ? result : null;
  },
  standings(data, bib, count, scope) {
    const self = data.riders.find(r => r.bib === bib);
    if (!self) return null;
    const eligible = data.riders.filter(r => scope === 'general' || r.category === self.category);
    const rows = eligible.filter(r => (count < data.stages.length || Number.isFinite(r.total)) && r.stages.slice(0, count).length === count && r.stages.slice(0, count).every(Number.isFinite))
      .map(r => ({...r, accumulated: count === data.stages.length && Number.isFinite(r.total) ? r.total : r.stages.slice(0, count).reduce((a,b) => a+b, 0)}))
      .sort((a,b) => a.accumulated - b.accumulated);
    rows.forEach((r,i) => { r.position = i && r.accumulated === rows[i-1].accumulated ? rows[i-1].position : i+1; });
    return { rows, self: rows.find(r => r.bib === bib), missing: eligible.length - rows.length,
      provisional: count < data.stages.length && eligible.some(r => r.penalty && r.penalty !== '-' && r.penalty !== '0') };
  },
  target(board, choice) {
    if (!board?.self) return null;
    const i = board.rows.indexOf(board.self);
    if (board.self.position === 1) return board.rows.find(r => r.bib !== board.self.bib) || null;
    if (choice === 'leader') return board.rows[0];
    if (choice === 'podium') return board.rows[Math.min(2, i-1)];
    if (choice.startsWith('position:')) return board.rows.find(r => r.position === +choice.split(':')[1] && r.bib !== board.self.bib) || null;
    return board.rows[i-1];
  },
  objective(self, target, referenceMs) {
    if (!self || !target || !Number.isFinite(referenceMs)) return null;
    // One millisecond below the tie, also when defending first position.
    return referenceMs - (self.accumulated - target.accumulated) - 1;
  },
  requiredIncrease(elapsedMs, travelledM, distanceM, budgetMs) {
    if (![elapsedMs, travelledM, distanceM, budgetMs].every(Number.isFinite)
        || elapsedMs < 5000 || travelledM < 20 || distanceM <= travelledM) return null;
    const averageKmh = travelledM / elapsedMs * 3600;
    const leftMs = budgetMs - elapsedMs;
    if (leftMs <= 0) return { averageKmh, expired: true, requiredKmh: null, increaseKmh: null };
    const requiredKmh = (distanceM - travelledM) / leftMs * 3600;
    return { averageKmh, expired: false, requiredKmh, increaseKmh: Math.max(0, requiredKmh - averageKmh) };
  },
  towerPace(self, rider, referenceMs, sample) {
    const missing = reason => ({ text: 'Sin datos', title: reason });
    if (!sample?.valid) return missing(sample?.reason || 'Inicia el prime para medir tu promedio observado.');
    const format = n => n.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const averageKmh = sample.travelled / sample.elapsed * 3600;
    if (rider.bib === self.bib) return {
      text: `${format(averageKmh)} km/h`,
      title: 'Tu promedio de avance por el GPX desde la salida del prime, incluyendo las paradas.'
    };
    const budget = this.objective(self, rider, referenceMs);
    if (budget === null) return missing('Falta el tiempo de referencia de esta posición para el próximo prime.');
    const pace = this.requiredIncrease(sample.elapsed, sample.travelled, sample.distance, budget);
    if (!pace) return missing('Aún no hay suficiente avance para estimar este objetivo.');
    if (pace.expired) return { text: 'Sin margen', title: 'El tiempo de esta referencia ya se agotó; no se puede recuperar aumentando la velocidad restante.' };
    const intent = rider.accumulated < self.accumulated ? `alcanzar P${rider.position}` : `conservar tu ventaja ante P${rider.position}`;
    const title = `Para ${intent}: promedio restante estimado ${format(pace.requiredKmh)} km/h; tu promedio observado es ${format(averageKmh)} km/h. Es un cálculo de tiempos, no una velocidad segura ni una indicación de acelerar en una curva.`;
    return {
      text: pace.increaseKmh > .05 ? `+${format(Math.ceil(pace.increaseKmh * 10 - 1e-9) / 10)} km/h` : 'Mantén',
      title,
      requiredKmh: pace.requiredKmh,
      increaseKmh: pace.increaseKmh
    };
  },
  pace(elapsedMs, travelledM, distanceM, budgetMs) {
    const remaining = Math.max(0, distanceM - travelledM), left = budgetMs - elapsedMs;
    const eta = travelledM >= 20 && elapsedMs > 0 ? elapsedMs * distanceM / travelledM : null;
    return { eta, requiredKmh: left > 0 ? remaining / left * 3600 : null,
      good: eta !== null && eta <= budgetMs, expired: left <= 0 && remaining > 0 };
  }
};

class RallyRacePanel {
  constructor(app) {
    this.app = app; this.data = null; this.session = null; this.lastAlong = null; this.lastFix = 0; this.ranges = []; this.track = null;
    this.$ = id => document.getElementById(id);
    this.$('race-use-goal').onclick=()=>{
      if(!this.context().board?.self)return;
      this.$('race-enabled').checked=true;this.save();this.render();
      if(this.app.cockpit){this.app.cockpit.preferences.rivals=true;this.app.cockpit.$('pref-rivals').checked=true;this.app.cockpit.savePreferences();this.app.cockpit.applyPreferences();this.app.cockpit.setupActive=false;}
      this.app.openModal(false);
    };
    this.importTicket=0;
    this.$('race-import').onclick = () => this.importResults();
    this.$('race-category-filter').onchange=()=>{this.$('race-rider-search').value='';this.renderEntries();};
    this.$('race-rider-search').oninput=()=>this.renderEntries();
    this.$('race-url').oninput=()=>{if(this.data&&this.$('race-url').value.trim()!==this.data.url){this.stop('Enlace cambiado: carga los participantes de esta carrera.');this.$('race-entry-table').replaceChildren();this.$('race-self').disabled=true;this.$('race-event-title').textContent='Nueva carrera pendiente de cargar';this.$('race-source').textContent='Pulsa Actualizar resultados para cargar este enlace.';}};
    for (const id of ['race-self','race-scope','race-stage','race-target','race-reference','race-forecast','race-start','race-end','race-enabled']) {
      this.$(id).onchange = () => { this.stop('Configuración cambiada; inicia de nuevo el prime.'); if(id==='race-self'){const rider=this.data?.riders.find(r=>r.bib===this.$('race-self').value);let completed=0;for(const time of rider?.stages||[]){if(!Number.isFinite(time))break;completed++;}this.$('race-stage').value=String(Math.max(1,completed));this.$('race-scope').value='category';this.$('race-target').value='next';this.syncRange();} if (id === 'race-stage') this.syncRange(); if (id === 'race-start' || id === 'race-end') this.storeNextRange(); this.render(); this.renderEntries(); this.save(); };
    }
    this.$('race-whole-route').onclick = () => {
      if (!app.route) return this.message('Carga primero el GPX.');
      this.$('race-start').value = 0; this.$('race-end').value = (app.route.totalM/1000).toFixed(6);
      this.storeNextRange(); this.drawRanges(); this.stop('Tramo asignado; inicia su cronómetro en la salida.'); this.render(); this.save();
    };
    this.$('race-start-clock').onclick = () => this.start();
    this.$('race-stop-clock').onclick = () => this.stop('Cronómetro detenido; los resultados oficiales se conservan.');
    this.timer = setInterval(() => { if (this.session) this.render(); }, 1000);
    this.restore();
  }
  get enabled() { return this.$('race-enabled').checked; }
  message(text) { this.$('race-session').textContent = text; }
  save() {
    try { localStorage.setItem('rally-race-v1', JSON.stringify({data:this.data, self:this.$('race-self').value,
      stage:this.$('race-stage').value, scope:this.$('race-scope').value, target:this.$('race-target').value, ranges:this.ranges, routeKey:this.routeKey})); } catch (_) {}
  }
  async restore() {
    try {
      const saved = JSON.parse(localStorage.getItem('rally-race-v1') || 'null');
      if (saved?.data?.riders?.length) { this.accept(saved.data, saved); return; }
      if(saved){this.$('race-source').textContent='Importa el enlace para cargar los participantes de tu carrera.';return;}
    } catch (_) {}
    try {
      const res = await fetch('race-example.json');
      if (!res.ok) throw Error();
      const example=await res.json();if(this.importTicket)return;example.example=true;this.accept(example, {self:'56', stage:'1'});
    } catch (_) { this.$('race-source').textContent = 'Importa el enlace para cargar la clasificación.'; }
    this.render();
  }
  accept(data, preferences = {}) {
    if (!Array.isArray(data.riders) || !data.riders.length || !Array.isArray(data.stages)) throw Error('Resultados no compatibles.');
    this.stop('Resultados cargados. Configura el próximo prime antes de iniciar.');
    this.data = data; this.demo=false;
    if (preferences.ranges) this.pendingRanges = preferences;
    this.drawRanges();
    this.$('race-url').value = data.url;
    this.$('race-self').disabled=false;
    this.$('race-self').replaceChildren(new Option('Selecciona tu nombre en la tabla',''),...data.riders.map(r => new Option(`#${r.bib} · ${r.name} · ${r.category}`, r.bib)));
    this.$('race-self').value = data.riders.some(r => r.bib === preferences.self) ? preferences.self : '';
    this.$('race-stage').replaceChildren(...data.stages.map((name,i) => new Option(name, String(i+1))));
    this.$('race-stage').value = String(Math.max(1,Math.min(data.stages.length,Number(preferences.stage)||1)));
    if (preferences.scope) this.$('race-scope').value = preferences.scope;
    if(preferences.target){if(![...this.$('race-target').options].some(o=>o.value===preferences.target))this.$('race-target').add(new Option('Objetivo guardado',preferences.target));this.$('race-target').value=preferences.target;}
    this.$('race-event-title').textContent=data.title||data.url.split('/').pop().replaceAll('-',' ');
    const selected=data.riders.find(r=>r.bib===this.$('race-self').value);
    this.$('race-category-filter').replaceChildren(new Option('Todas las categorías',''),...Array.from(new Set(data.riders.map(r=>r.category))).sort((a,b)=>a.localeCompare(b,'es')).map(c=>new Option(c,c)));
    this.$('race-category-filter').value=selected?.category||'';this.$('race-rider-search').value='';
    this.$('race-source').textContent = `${data.example?'EJEMPLO · ':''}Copia guardada · publicación ${data.publishedAt} · ${data.riders.length} pilotos. No es seguimiento en directo.`;
    this.restoreRanges(); this.syncRange(); if (this.app.simulating) this.beginSimulation(); this.render(); this.renderEntries(); this.save();
  }
  async importResults() {
    const button=this.$('race-import'),url=this.$('race-url').value.trim(),ticket=++this.importTicket;
    const same=this.data?.url===url,preferences=same?{self:this.$('race-self').value,stage:this.$('race-stage').value,scope:this.$('race-scope').value,target:this.$('race-target').value}:{};
    this.stop('Actualizando clasificación…');
    if(!same){this.data=null;this.ranges=[];this.pendingRanges=null;this.demo=false;this.$('race-self').replaceChildren();this.$('race-stage').replaceChildren();this.$('race-category-filter').replaceChildren(new Option('Todas las categorías',''));this.$('race-entry-table').replaceChildren();this.$('race-event-title').textContent='Cargando nueva carrera…';this.render();this.save();}
    button.disabled=true;this.$('race-self').disabled=true;this.$('race-source').textContent='Consultando al organizador…';
    try{
      const res=await fetch('/api/race-results',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
      if(!(res.headers.get('content-type')||'').includes('application/json'))throw Error('Actualiza la aplicación o reinicia el servidor para importar resultados.');
      let data=await res.json();if(!res.ok)throw Error(data.error||'No se pudo importar.');
      if(data.markup)data=RaceMath.parsePublished(data.markup,data.url);
      if(ticket!==this.importTicket||url!==this.$('race-url').value.trim())return;
      this.accept(data,preferences);
    }catch(e){if(ticket===this.importTicket){this.$('race-source').textContent=e.message+(same?' La copia anterior NO se ha actualizado.':' No se han cargado participantes de este enlace.');if(!same)this.$('race-event-title').textContent='No se pudo cargar la carrera';}}
    finally{if(ticket===this.importTicket){button.disabled=false;this.$('race-self').disabled=!this.data;}}
  }
  renderEntries(){
    const box=this.$('race-entry-table');if(!box)return;box.replaceChildren();if(!this.data)return;
    const category=this.$('race-category-filter').value,q=RaceMath.normalize(this.$('race-rider-search').value),count=+this.$('race-stage').value||1;
    const pool=this.data.riders.filter(r=>!category||r.category===category);
    const board=pool.length?RaceMath.standings({...this.data,riders:pool},pool[0].bib,count,'general'):null;
    const ranked=board?.rows||[],missing=pool.filter(r=>!ranked.some(x=>x.bib===r.bib)).map(r=>({...r,position:null,accumulated:null}));
    const visible=[...ranked,...missing].filter(r=>RaceMath.normalize(r.name+' '+r.bib+' '+r.category).includes(q));
    this.$('race-table-status').textContent=`${category||'General'} · ${this.data.stages[count-1]} · ${visible.length} pilotos. Toca tu nombre para seleccionarte.`;
    const table=document.createElement('table'),head=document.createElement('tr');for(const text of ['Pos.','Piloto','Tiempo']){const th=document.createElement('th');th.textContent=text;head.append(th);}table.append(head);
    for(const r of visible){const row=document.createElement('tr');row.classList.toggle('selected',r.bib===this.$('race-self').value);const pos=document.createElement('td');pos.textContent=r.position||'—';const who=document.createElement('td'),button=document.createElement('button');button.type='button';button.textContent=`#${r.bib} · ${r.name}`;button.onclick=()=>{this.$('race-self').value=r.bib;this.$('race-self').onchange();};who.append(button);if(!category){const label=document.createElement('small');label.textContent=r.category;who.append(label);}const time=document.createElement('td');time.textContent=Number.isFinite(r.accumulated)?RaceMath.time(r.accumulated):'Sin tiempo';row.append(pos,who,time);table.append(row);}
    box.append(table);
  }
  restoreRanges() {
    if (this.pendingRanges && this.routeKey === this.pendingRanges.routeKey) {
      this.ranges = this.pendingRanges.ranges || []; this.pendingRanges = null; this.drawRanges();
    }
  }
  drawRanges() {
    const container = this.$('race-segments'); container.replaceChildren();
    if (!this.data) return;
    this.data.stages.forEach((name,i) => {
      const row = document.createElement('div'); row.className='race-grid';
      for (const [j,label] of [[0,'Inicio'],[1,'Fin']]) {
        const box=document.createElement('label'); box.textContent=`${name} · ${label} km`;
        const input=document.createElement('input'); input.type='number';input.min=0;input.step='0.001';input.className='form-input';
        input.value=Number.isFinite(this.ranges[i]?.[j]) ? this.ranges[i][j]/1000 : '';
        input.onchange=()=>{this.ranges[i] ||= [null,null];this.ranges[i][j]=input.value===''?null:Number(input.value)*1000;this.stop('Límites cambiados; reinicia el prime.');this.syncRange();this.render();this.save();};
        box.append(input);row.append(box);
      }
      container.append(row);
    });
  }
  syncRange() {
    const range=this.ranges[+this.$('race-stage').value];
    this.$('race-start').value=Number.isFinite(range?.[0])?range[0]/1000:0;
    this.$('race-end').value=Number.isFinite(range?.[1])?range[1]/1000:'';
  }
  storeNextRange() {
    this.ranges[+this.$('race-stage').value]=[Number(this.$('race-start').value)*1000,this.$('race-end').value===''?null:Number(this.$('race-end').value)*1000];
  }
  effortFor(i) {
    const r=this.ranges[i];
    return this.track && r && r.every(Number.isFinite) && r[0]>=0 && r[1]>r[0] && r[1]<=this.app.route.totalM+.01 ? this.track.between(r[0],r[1]) : null;
  }
  referenceFor(r, count, mode) {
    if (mode==='official') return Number.isFinite(r.stages[count]) ? r.stages[count] : null;
    if (mode==='forecast') return RaceMath.parseTime(this.$('race-forecast').value);
    const next=this.effortFor(count); if (!next) return null;
    let effort=0, time=0;
    for(let i=0;i<count;i++){const e=this.effortFor(i);if(e && Number.isFinite(r.stages[i])){effort+=e;time+=r.stages[i];}}
    return effort>0 ? Math.round(time/effort*next) : null;
  }
  context() {
    if (!this.data) return {};
    const count = this.demo ? 1 : +this.$('race-stage').value;
    const board = RaceMath.standings(this.data, this.$('race-self').value, count, this.$('race-scope').value);
    let target = RaceMath.target(board, this.$('race-target').value);
    const mode = this.demo ? 'official' : this.$('race-reference').value;
    const published = mode === 'official';
    const references = new Map((board?.rows || []).map(r => [r.bib, mode==='forecast' && r.bib!==target?.bib ? null : this.referenceFor(r, count, mode)]));
    let projected = null;
    const s = this.session;
    if (s && !s.automatic && board?.self && this.track && mode !== 'forecast' && (s.sim === this.app.simulating || s.finished!==null) && !this.app.isOffRoute && (s.finished!==null || performance.now()-this.lastFix<10000)) {
      const elapsed = s.finished ?? Math.max(0,(s.sim ? this.app.simElapsedSec*1000 : performance.now())-s.clock);
      const along = Math.max(s.start,Math.min(s.end,this.lastAlong ?? s.start));
      const fraction = this.track.between(s.start,along)/this.track.between(s.start,s.end);
      if (along-s.start>=20 && fraction>0 && elapsed>0 && [...references.values()].every(Number.isFinite)) {
        const estimate = board.self.accumulated + elapsed/fraction;
        const opponents = board.rows.filter(r=>r.bib!==board.self.bib).map(r=>({r,total:r.accumulated+references.get(r.bib)})).sort((a,b)=>a.total-b.total);
        projected = 1+opponents.filter(r=>r.total<=estimate).length;
      }
    }
    if (s && board?.self && this.$('race-target').value === 'next' && board.self.position > 1) {
      // Aim ahead of the published position, never at a slower projected rival.
      // Once a better objective is reached, keep it for this prime.
      const position = Math.min(board.self.position - 1,
        Math.max(1, (projected ?? board.self.position) - 1),
        s.targetPosition ?? Infinity);
      target = board.rows.filter(r => r.bib !== board.self.bib && r.position <= position).at(-1)
        || board.rows[0];
      s.targetPosition = target.position;
    }
    const estimated=Boolean(s?.automatic&&Number.isFinite(s.baselineMs));
    if(estimated)for(const rider of board?.rows||[])references.set(rider.bib,s.baselineMs);
    const reference = references.get(target?.bib);
    return {board, target, count, published, mode, projected, references, estimated, budget:RaceMath.objective(board?.self, target, reference)};
  }
  routeChanged() {
    this.stop('GPX cambiado: vuelve a asignar inicio y fin del próximo prime.');
    this.$('race-start').value = 0; this.$('race-end').value = ''; this.lastAlong = null;
    this.track = new RaceTrack(this.app.route);
    this.routeKey = JSON.stringify([this.app.route.name,this.app.route.n,this.app.route.totalM,this.app.route.points[0],this.app.route.points.at(-1)]);
    this.ranges = []; this.restoreRanges(); this.drawRanges(); this.syncRange(); this.render();
  }
  stop(message) { this.session = null; this.demo = false; this.goodSince = null; if (message) this.message(message); }
  beginSimulation() {
    if (!this.data || !this.app.route) return;
    this.$('race-enabled').checked = true;
    if (this.session?.sim && this.session.finished === null) return;
    const context = this.context();
    if (context.budget > 0 && this.effortFor(context.count)) { this.start(); return; }
    // Explicit rehearsal: use historical Prime 2 durations on the loaded test GPX.
    // Do not overwrite the actual stage boundaries or the user's real settings.
    this.demo = true;
    const c = this.context();
    if (!(c.budget > 0)) { this.demo=false; this.startAutomatic(this.app.simAlongM||0); return; }
    this.track ||= new RaceTrack(this.app.route);
    this.app.simAlongM=0; this.app.simIndex=0; this.app.lastSeg=0; this.app.simElapsedSec=0;
    this.lastAlong=0; this.lastFix=performance.now();
    this.session={start:0,end:this.app.route.totalM,budget:c.budget,sim:true,clock:0,finished:null};
    this.message(`Ensayo #${this.$('race-self').value} · después de Prime 1 · GPX de prueba, no recorrido oficial confirmado.`);
    this.render();
  }
  start() {
    const c = this.context(), route = this.app.route;
    const start = Number(this.$('race-start').value)*1000, end = Number(this.$('race-end').value)*1000;
    if (!route || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > route.totalM + .01) return this.message('Carga el GPX y asigna límites válidos del próximo prime.');
    if (!c.board?.self || c.count >= this.data.stages.length || !(c.budget > 0)) return this.message('Selecciona un objetivo y un tiempo de referencia válido para el próximo prime.');
    if (!this.app.simulating && this.app.watchId === null) return this.message('Activa GPS o inicia el simulador antes del cronómetro.');
    if (this.app.simulating) {
      this.app.simAlongM = start; this.app.simIndex = 0; this.app.lastSeg = 0;
      while (this.app.simIndex < route.n-2 && route.cum[this.app.simIndex+1] < start) this.app.simIndex++;
      this.lastAlong = start; this.lastFix = performance.now();
    } else if (this.lastAlong === null || Math.abs(this.lastAlong-start) > 100 || performance.now()-this.lastFix > 10000) {
      return this.message('Espera una posición GPS reciente cerca de la salida del prime (100 m).');
    }
    this.session = {start, end, budget:c.budget, sim:this.app.simulating, clock:this.app.simulating ? this.app.simElapsedSec*1000 : performance.now(), finished:null};
    this.message('Prime en marcha · objetivo estimado ' + RaceMath.time(c.budget));
    this.app.openModal(false); this.render();
  }
  startAutomatic(along){
    const c=this.context(),route=this.app.route;
    if(!c.board?.self||!route||c.count>=this.data.stages.length||route.totalM-along<20)return;
    this.session={start:along,end:route.totalM,automatic:true,baselineMs:null,sim:this.app.simulating,clock:this.app.simulating?this.app.simElapsedSec*1000:performance.now(),finished:null};
    this.message('Estimación automática hasta el final del GPX. Midiendo tu ritmo inicial…');
  }
  updatePosition(along) {
    this.lastAlong=along;this.lastFix=performance.now();
    if(this.enabled&&!this.session&&!this.app.isOffRoute&&!this.app.navigation?.active&&(this.app.simulating||this.app.watchId!==null))this.startAutomatic(along);
    if(this.session?.automatic&&!Number.isFinite(this.session.baselineMs)){
      const sample=this.observedPace();if(sample.valid)this.session.baselineMs=sample.elapsed*sample.distance/sample.travelled;
    }
    if(this.enabled)this.render();
  }
  observedPace() {
    const s = this.session;
    const invalid = reason => ({valid:false, reason});
    if (!s) return invalid('Inicia el prime para medir tu promedio observado.');
    if (s.finished !== null) return invalid('El prime terminó; espera la actualización de los resultados.');
    if (this.app.isOffRoute) return invalid('Fuera de ruta: retoma el GPX antes de comparar el ritmo.');
    if (s.sim !== this.app.simulating) return invalid('La simulación está pausada o cambió el modo de ubicación.');
    if (!Number.isFinite(this.lastAlong) || performance.now()-this.lastFix > 10000) return invalid('Esperando una posición reciente para medir el ritmo.');
    const elapsed = Math.max(0, (s.sim ? this.app.simElapsedSec*1000 : performance.now()) - s.clock);
    const distance = s.end-s.start;
    const travelled = Math.max(0, Math.min(distance, this.lastAlong-s.start));
    if (elapsed < 5000 || travelled < 20) return invalid('Midiendo ritmo: se necesitan al menos 5 segundos y 20 metros de avance.');
    if (travelled >= distance) return invalid('Prime completado; espera la clasificación oficial.');
    return {valid:true, elapsed, travelled, distance};
  }
  choose(position) {
    const select = this.$('race-target');
    for (const option of [...select.options]) if (option.value.startsWith('position:')) option.remove();
    select.add(new Option(`Llegar a P${position}`, `position:${position}`)); select.value = `position:${position}`;
    this.stop('Objetivo cambiado; vuelve a iniciar el cronómetro.'); this.render(); this.save();
  }
  render() {
    if (!this.enabled) return;
    const dom = this.app.dom, c = this.context();
    dom.ghostHud.dataset.pace = 'idle';
    this.$('race-forecast').disabled = c.mode !== 'forecast';
    const ladder = this.$('race-ladder'); ladder.replaceChildren();
    const compact = this.$('race-positions'); compact.replaceChildren();
    if(this.$('race-use-goal'))this.$('race-use-goal').disabled=!c.board?.self;
    if (!c.board?.self) {
      dom.rivalBadge.textContent = 'SIN CLASIFICACIÓN'; dom.ghostDelta.textContent = '—';
      dom.ghostTargetCP.textContent = 'Selecciona tu dorsal y un prime terminado';
      dom.ghostReqSpeed.textContent = this.data ? 'Faltan tiempos completos para este corte.' : 'Importa los resultados en Rutas.'; return;
    }
    const me = c.board.self, i = c.board.rows.indexOf(me), behind = c.board.rows[i+1];
    dom.rivalBadge.textContent = `#${me.bib} · ${this.$('race-scope').value === 'general' ? 'GENERAL' : me.category} · P${me.position}`;
    dom.ghostDelta.className = 'ghost-delta ' + (me.position===1 ? 'ahead' : 'behind');
    dom.ghostDelta.textContent = '';
    const final = c.count === this.data.stages.length;
    dom.ghostTargetCP.textContent = final ? 'Final publicado' : c.estimated?'Aumento estimado · km/h':'Aumento de promedio · km/h';
    dom.ghostTargetCP.title = `Puestos publicados tras ${this.data.stages[c.count-1]}. Cada fila compara el promedio restante requerido con tu promedio de avance observado; no es la velocidad instantánea.`;
    const selector=this.$('race-target'),previous=selector.value;
    const automatic=new Option(me.position===1?'Mantener el primer puesto':'Al competidor de delante · automático','next');
    const ahead=c.board.rows.slice(0,i);
    const signature=JSON.stringify([me.bib,...ahead.map(r=>[r.position,r.bib,r.name])]);
    if(selector.dataset.signature!==signature){selector.replaceChildren(automatic,...ahead.map(r=>new Option(`Puesto ${r.position} · ${r.name}`,`position:${r.position}`)));selector.dataset.signature=signature;}
    const chosen=previous==='leader'?'position:1':previous==='podium'?`position:${Math.min(3,me.position-1)}`:previous;
    selector.value=[...selector.options].some(o=>o.value===chosen)?chosen:'next';
    const target=RaceMath.target(c.board,selector.value);
    const goalSummary=document.createElement('p');goalSummary.className='race-goal-summary';
    goalSummary.textContent=target?`Vas en el puesto ${me.position}. ${me.position===1?'Tu ventaja sobre':'Para alcanzar a'} ${target.name} (P${target.position})${me.position===1?' es de ':': recupera '}${RaceMath.gapLabel(me.accumulated-target.accumulated)}.`:`Vas en el puesto ${me.position}. No hay otro piloto con tiempos comparables.`;
    const caption=document.createElement('p');caption.className='race-note';caption.textContent=`Diferencia acumulada publicada tras ${this.data.stages[c.count-1]}.`;
    ladder.append(goalSummary,caption);
    const observed = final ? {valid:false,reason:'Carrera terminada; no hay un próximo prime para estimar el ritmo.'} : this.observedPace();
    for (const r of RaceMath.nearby(c.board.rows,me.bib)) {
      const row=document.createElement('div');row.className='timing-row'+(r.bib===me.bib?' timing-self':'');
      const pace = RaceMath.towerPace(me, r, c.references.get(r.bib), observed);
      if(!observed.valid&&!final){pace.text=this.app.isOffRoute?'Fuera de ruta':this.session?'Midiendo…':'Activa GPS';}
      if(c.estimated)pace.title+=' Estimación hasta el fin del GPX: se supone que los rivales mantienen tu ritmo inicial. No mide su velocidad real.';
      row.title=pace.title;
      row.setAttribute('aria-label', `${r.bib===me.bib ? 'Tu promedio' : 'Posición '+r.position}: ${pace.text}. ${pace.title}`);
      for (const [cls,text] of [['timing-pos',String(r.position)],['timing-driver',r.bib===me.bib?'TÚ':`P${r.position}`],['timing-gap',pace.text]]) {
        const cell=document.createElement('span');cell.className=cls;cell.textContent=text;row.append(cell);
      }
      compact.append(row);
    }
    if (final || !c.target) { dom.ghostReqSpeed.textContent = final ? 'Carrera terminada · clasificación oficial publicada' : 'Sin otra posición con tiempos comparables.'; return; }
    const gap = me.accumulated-c.target.accumulated;
    const aim = c.projected===1 ? 'P1 proyectada · conservar la ventaja estimada' : me.position===1 ? `Defender P1 · margen ${RaceMath.seconds(-gap)} s` : `Objetivo P${c.target.position} · recuperar ${RaceMath.seconds(gap)} s`;
    let advice = c.budget === null ? 'Asigna los límites del GPX para un prime anterior y el siguiente; o elige una referencia manual/publicada.' : c.budget<=0 ? 'Esa referencia no permite alcanzar el objetivo en un solo prime.' : `Próximo prime: ${RaceMath.time(c.budget)} o menos`;
    const s = this.session;
    if (s && !s.automatic) {
      if (s.sim !== this.app.simulating && s.finished===null && !(s.sim && this.app.watchId===null)) { this.stop('Modo GPS/simulador cambiado. Inicia de nuevo el prime.'); }
      else {
        const elapsed = s.finished ?? Math.max(0, (s.sim ? this.app.simElapsedSec*1000 : performance.now()) - s.clock);
        const travelled = Math.max(0, Math.min(s.end-s.start, (this.lastAlong ?? s.start)-s.start));
        const fraction = this.track ? this.track.between(s.start,s.start+travelled)/this.track.between(s.start,s.end) : travelled/(s.end-s.start);
        const budget = c.budget;
        const pace = RaceMath.pace(elapsed, travelled, s.end-s.start, budget);
        pace.eta = travelled>=20 && fraction>0 && elapsed>0 ? elapsed/fraction : null;
        pace.good = pace.eta!==null && pace.eta<=budget;
        if (this.app.isOffRoute) advice = 'FUERA DE RUTA · retoma la traza';
        else if (performance.now()-this.lastFix > 10000 && s.finished===null) advice = 'Esperando una posición GPS reciente para estimar el ritmo';
        else if (travelled >= s.end-s.start) {
          if (s.finished===null) s.finished = elapsed;
          advice = `Prime completado en ${RaceMath.time(s.finished)} · ${s.finished<=budget ? 'objetivo estimado conseguido' : 'objetivo estimado no conseguido'}. Espera el resultado oficial.`;
        } else if (pace.expired) advice = 'El tiempo objetivo se agotó · el resultado final depende de los tiempos oficiales';
        else if (pace.eta===null) advice = 'Midiendo ritmo · avanza al menos 20 m desde la salida';
        else {
          dom.ghostHud.dataset.pace = pace.good ? 'good' : 'behind';
          advice = pace.good ? 'Buen ritmo para el objetivo' : `Tiempo estimado por recuperar: ${RaceMath.gapLabel(pace.eta-budget)}`;

        }
      }
    }
    const good = dom.ghostHud.dataset.pace === 'good' && !this.app.isOffRoute && this.app.simulating === Boolean(this.session?.sim);
    if (good) {
      this.goodSince ??= performance.now();
      if (!this.goodAnnounced && performance.now()-this.goodSince >= 3000 && performance.now()-(this.lastGoodSound ?? -Infinity)>20000) {
        this.app.siren.playPositive?.(); this.goodAnnounced=true; this.lastGoodSound=performance.now();
      }
    } else { this.goodSince=null; this.goodAnnounced=false; }
    const label = this.demo ? 'Simulación' : 'Objetivo';
    const recovery=c.estimated?RaceMath.towerPace(me,c.target,c.references.get(c.target.bib),observed):null;
    const summary = s?.automatic ? (observed.valid?`Hasta el fin del GPX: ${recovery?.text||'Midiendo…'}. Rivales al ritmo inicial supuesto.`:observed.reason) : c.budget === null ? `Diferencia publicada: ${RaceMath.gapLabel(gap)}${me.position===1?' de ventaja':' por recuperar'}. Ritmo aún no disponible.` : advice;
    dom.ghostReqSpeed.textContent = `${label} · ${me.position === 1 ? 'defender P1' : 'alcanzar P'+c.target.position}\n${summary}`;
  }
}
/* Heuristic geometry weighting, not a grip/safe-speed model. Samples over 60 m
   suppress small GPS zigzags; historical stage times calibrate time per effort. */
class RaceTrack {
  constructor(route) {
    this.route = route; this.effort = new Float64Array(route.n);
    for (let i=1; i<route.n; i++) {
      // Integrate in <=10 m slices so sparse GPX vertices do not hide corners.
      const length=route.cum[i]-route.cum[i-1], slices=Math.max(1,Math.ceil(length/10));
      let weighted=0;
      for(let j=0;j<slices;j++) {
        const middle=route.cum[i-1]+length*(j+.5)/slices;
        const a=this.pointAt(Math.max(0,middle-30)), b=this.pointAt(middle), c=this.pointAt(Math.min(route.totalM,middle+30));
        const first=calcBearing(a.lat,a.lon,b.lat,b.lon), second=calcBearing(b.lat,b.lon,c.lat,c.lon);
        const turn=Math.abs(((second-first+540)%360)-180);
        const span=Math.min(route.totalM,middle+30)-Math.max(0,middle-30);
        const grade=Number.isFinite(a.ele)&&Number.isFinite(c.ele)&&span>0 ? Math.min(.3,Math.abs(c.ele-a.ele)/span) : 0;
        weighted += length/slices*(1+Math.min(turn/90,2)*.7+grade*4);
      }
      this.effort[i]=this.effort[i-1]+weighted;
    }
  }

  segment(m) {
    let lo=0,hi=this.route.n-2;
    while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(this.route.cum[mid]<=m)lo=mid;else hi=mid-1;}
    return lo;
  }
  pointAt(m) {
    const i=this.segment(m), a=this.route.points[i], b=this.route.points[i+1];
    const f=(m-this.route.cum[i])/(this.route.cum[i+1]-this.route.cum[i]);
    return {lat:a.lat+(b.lat-a.lat)*f,lon:a.lon+(b.lon-a.lon)*f,
      ele:Number.isFinite(a.ele)&&Number.isFinite(b.ele)?a.ele+(b.ele-a.ele)*f:null};
  }
  at(m) {
    m=Math.max(0,Math.min(this.route.totalM,m));const i=this.segment(m);
    return this.effort[i]+(this.effort[i+1]-this.effort[i])*(m-this.route.cum[i])/(this.route.cum[i+1]-this.route.cum[i]);
  }
  between(start,end){return this.at(end)-this.at(start);}
}
