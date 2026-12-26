const NavigationMath = {
  valid(p) { return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat)<=85.051129 && Math.abs(p.lon)<=180; },
  coordinate(text) {
    const match=/^\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
    const p=match ? {lat:+match[1],lon:+match[2]} : null;
    return this.valid(p) ? p : null;
  },
  distance(m) { return m<1000 ? `${Math.round(m)} m` : `${(m/1000).toFixed(1)} km`; },
  instruction(step) {
    const m=step?.maneuver || {}, direction={left:'izquierda',right:'derecha','slight left':'ligeramente a la izquierda','slight right':'ligeramente a la derecha','sharp left':'cerrado a la izquierda','sharp right':'cerrado a la derecha',uturn:'media vuelta',straight:'recto'}[m.modifier] || '';
    const type=m.type;
    if(type==='trail')return 'Sigue por el sendero';if(type==='cross')return 'Sin camino: cruza hasta el sendero o la carretera';if(type==='road')return 'Sigue por la carretera';
    let text=type==='arrive'?'Llegada al punto':type==='depart'?'Inicia el recorrido':type==='roundabout'||type==='rotary'?`En la rotonda, salida ${m.exit || 'indicada'}`:type==='merge'?`Incorpórate ${direction}`:type==='fork'?`En la bifurcación, sigue ${direction}`:type==='turn'||type==='end of road'?`Gira ${direction}`:`Continúa ${direction}`;
    if(step?.name && type!=='arrive') text+=` · ${step.name}`;
    return text;
  },
  /**
   * Siempre intenta llegar: carretera hasta donde se pueda, después sendero, y lo que quede
   * se devuelve como tramo sin camino (gapStart / gapEnd), nunca mezclado con la ruta.
   */
  async plan(points, ask) {
    const at=c=>({lat:c[1],lon:c[0]}),gap=(a,b)=>haversine(a.lat,a.lon,b.lat,b.lon),start=points[0],end=points.at(-1);
    const leg=(mode,data)=>{const c=data.geometry.coordinates;return {mode,data,from:at(c[0]),to:at(c.at(-1))};};
    const foot=async pts=>{try{return leg('foot',await ask(pts,'foot'));}catch(_){return null;}};
    let legs=[],failure;
    try{legs=[leg('car',await ask(points,'car'))];}catch(e){failure=e;}
    // Todo lo que queda sin camino: al salir, al llegar y al pasar de carretera a sendero.
    const NEAR=60,gaps=l=>l.length?gap(start,l[0].from)+gap(l.at(-1).to,end)+l.slice(1).reduce((s,x,i)=>s+gap(l[i].to,x.from),0):Infinity;
    if(legs.length){
      const car=legs[0],before=gap(start,car.from),after=gap(car.to,end);
      // El sendero solo compensa si acerca de verdad y no da un rodeo enorme.
      if(before>NEAR){const f=await foot([start,car.from]);if(f&&f.data.distance>20&&f.data.distance<8*before&&gap(start,f.from)+gap(f.to,car.from)<.8*before)legs.unshift(f);}
      if(after>NEAR){const f=await foot([car.to,end]);if(f&&f.data.distance>20&&f.data.distance<8*after&&gap(car.to,f.from)+gap(f.to,end)<.8*after)legs.push(f);}
      if(before>NEAR&&after>NEAR&&gap(start,end)<20000){
        const f=await foot(points),walk=l=>gaps(l)+l.filter(x=>x.mode==='foot').reduce((s,x)=>s+x.data.distance,0);
        if(f&&gaps([f])<=gaps(legs)+50&&walk([f])<=1.3*walk(legs))legs=[f];
      }
    }else{const f=await foot(points);if(!f)throw failure;legs=[f];}
    legs=legs.filter(l=>l.data.distance>5);
    if(!legs.length||gaps(legs)>gap(start,end)*1.5)throw Error('No hay caminos en el mapa entre esos puntos.');
    const coordinates=[],parts=[],steps=[];let distance=0,duration=0;
    legs.forEach((l,i)=>{
      const from=coordinates.length,join=i?gap(legs[i-1].to,l.from):0,cross=join>NEAR;
      coordinates.push(...l.data.geometry.coordinates);
      if(cross){parts.push({mode:'gap',from:from-1,to:from,distance:join});steps.push({distance:join,maneuver:{type:'cross'}});distance+=join;}
      parts.push({mode:l.mode,from:from&&!cross?from-1:from,to:coordinates.length-1,distance:l.data.distance});
      const list=[...(l.data.steps||[])];
      if(i&&list.length)list[0]={...list[0],maneuver:{...list[0].maneuver,type:l.mode==='foot'?'trail':'road'}};
      if(i<legs.length-1&&list.at(-1)?.maneuver?.type==='arrive')list.pop();
      steps.push(...list);distance+=l.data.distance;duration+=l.data.duration;
    });
    return {geometry:{type:'LineString',coordinates},parts,steps,distance,duration,gapStart:gap(start,legs[0].from),gapEnd:gap(legs.at(-1).to,end)};
  },
  time(s) { const m=Math.max(1,Math.round(s/60));return m<60?`${m} min`:`${Math.floor(m/60)} h ${m%60} min`; },
  /** Hay sendero o tramo sin camino: conviene verlo antes de salir. */
  hard(r) { return Boolean(r?.parts)&&(r.parts.some(p=>p.mode!=='car')||r.gapStart>60||r.gapEnd>60); },
  summary(r) {
    const sum=mode=>r.parts.filter(p=>p.mode===mode).reduce((s,p)=>s+p.distance,0),car=sum('car'),foot=sum('foot'),off=sum('gap')+(r.gapStart>60?r.gapStart:0)+(r.gapEnd>60?r.gapEnd:0),bits=[];
    if(car)bits.push(`${this.distance(car)} por carretera`);if(foot)bits.push(`${this.distance(foot)} por sendero a pie`);if(off)bits.push(`${this.distance(off)} sin camino`);
    return `${bits.join(' + ')} · ${this.time(r.duration)}${off?` hasta donde acaba el camino.${foot?' El sendero puede ser difícil y no servir para moto.':''} Los puntos rojos no son camino: cuidado con quebradas y ríos.`:foot?'. El sendero puede ser difícil y no servir para moto.':'. No certifica que una trocha sea transitable.'}`;
  },
  heading(deg) { return ['norte','noreste','este','sureste','sur','suroeste','oeste','noroeste'][Math.round(deg/45)%8]; },
  escape(s) { return String(s).replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c])); },
  gpx(points,track=false) {
    const body=points.map(p=>track?`<trkpt lat="${p.lat}" lon="${p.lon}">${p.time?`<time>${this.escape(p.time)}</time>`:''}</trkpt>`:`<wpt lat="${p.lat}" lon="${p.lon}"><name>${this.escape(p.name || 'Punto')}</name></wpt>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Rally Copilot" xmlns="http://www.topografix.com/GPX/1/1">${track?'<trk><name>Mi recorrido</name><trkseg>'+body+'</trkseg></trk>':body}</gpx>`;
  }
};

class RallyNavigation {
  constructor(app) {
    this.app=app;this.active=false;this.following=false;this.selected=null;this.origin=null;this.destination=null;this.vias=[];this.favorites=[];this.markers=[];this.recorded=[];this.recording=false;this.result=null;this.route=null;this.lastSeg=-1;this.lastFix=null;this.requestId=0;this.startEpoch=0;this.picking=false;
    this.$=id=>document.getElementById(id);
    this.bind();this.restore();this.previewRoute=false;this.renderPlan();this.renderFavorites();
    this.gpsTimer=setInterval(()=>{if(this.active && this.following && !this.recentFix())this.markUncertain();},2000);
    app.map.on('contextmenu',e=>{e.preventDefault();app.places.open({lat:e.lngLat.lat,lon:e.lngLat.lng});});
    app.map.on('style.load',()=>this.draw());
    // A long press selects on touch screens without interrupting a map drag.
    const canvas=app.map.getCanvas();let hold=null, first=null;
    canvas.addEventListener('touchstart',e=>{if(e.touches.length!==1)return;first=[e.touches[0].clientX,e.touches[0].clientY];hold=setTimeout(()=>{const rect=canvas.getBoundingClientRect(),p=app.map.unproject([first[0]-rect.left,first[1]-rect.top]);app.places.open({lat:p.lat,lon:p.lng});},650);},{passive:true});
    canvas.addEventListener('touchmove',e=>{if(!first || e.touches.length!==1 || Math.hypot(e.touches[0].clientX-first[0],e.touches[0].clientY-first[1])>12)clearTimeout(hold);},{passive:true});
    for(const event of ['touchend','touchcancel'])canvas.addEventListener(event,()=>clearTimeout(hold),{passive:true});
  }
  status(text){this.$('nav-status').textContent=text;}
  showPanel(open){if(open)this.app.places?.close();this.$('navigation-panel').hidden=!open;if(open && this.route){this.previewRoute=true;this.draw();}this.drawMarkers();}
  bind(){
    const click=(id,fn)=>this.$(id).onclick=fn;
    click('btn-open-navigation',()=>this.showPanel(this.$('navigation-panel').hidden));click('nav-close',()=>this.showPanel(false));
    click('nav-pick',()=>{this.picking=true;this.app.followVehicle=false;this.app.dom.btnFollow.classList.remove('active');this.app.map.getCanvas().style.cursor='crosshair';this.showPanel(false);});
    this.$('nav-coordinate-form').onsubmit=e=>{e.preventDefault();const p=NavigationMath.coordinate(this.$('nav-coordinates').value);if(p)this.app.places.open({...p},{fly:true});else this.status('Usa latitud, longitud. Ejemplo: -1.17, -78.53');};
    this.$('nav-search-form').onsubmit=e=>{e.preventDefault();this.search();};
    for(const [id,role] of [['nav-as-start','origin'],['nav-as-end','destination'],['nav-as-via','via']])click(id,()=>this.assign(role));
    click('nav-save',()=>{if(!this.selected)return;this.favorites.push({...this.selected,name:this.$('nav-point-name').value.trim()||'Punto',id:crypto.randomUUID()});this.save();this.renderFavorites();this.app.places.renderSaved();this.status('Punto guardado en este dispositivo.');});
    click('nav-use-gps',()=>this.useGps());click('nav-calculate',()=>this.calculate());click('nav-start',()=>this.start());
    click('nav-back-rally',()=>this.returnToRally());
    click('nav-clear-plan',()=>{this.invalidate();this.origin=null;this.destination=null;this.vias=[];this.renderPlan();this.save();});
    click('nav-recalculate',async()=>{if(!this.useGps())return;if(await this.calculate())await this.start();});
    this.$('nav-method').onchange=()=>this.invalidate();
    click('nav-export',()=>this.download('mis-puntos.gpx',NavigationMath.gpx(this.favorites)));
    this.$('nav-import').onchange=e=>{if(e.target.files[0])this.importPoints(e.target.files[0]);};
    click('nav-record',()=>{
      if(this.app.simulating)return this.status('Detén la simulación para grabar posiciones reales.');
      if(!this.recording && !this.recentFix())return this.status('Activa GPS y espera una posición precisa antes de grabar.');
      this.recording=!this.recording;if(!this.recording)this.saveRecording();this.$('nav-record').textContent=this.recording?'Detener grabación GPS':'Continuar grabación GPS';this.status(this.recording?'Grabando posiciones GPS reales.':'Grabación detenida. Puedes exportarla.');
    });
    click('nav-export-track',()=>this.recorded.length>=2?this.download('mi-recorrido.gpx',NavigationMath.gpx(this.recorded,true)):this.status('Todavía no hay al menos dos posiciones grabadas.'));
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){this.picking=false;this.app.map.getCanvas().style.cursor='';this.showPanel(false);}});
  }
  markUncertain(){ if(this.lastFix)this.lastFix.at=0; if(this.active && this.following){this.$('nav-turn').textContent='Esperando GPS preciso';this.$('nav-detail').textContent='Indicaciones pausadas hasta recuperar una posición reciente.';} }
  recentFix(){return this.lastFix && !this.lastFix.sim && Date.now()-this.lastFix.at<15000 && this.app.watchId!==null;}
  useGps(){if(!this.recentFix()){this.status('Activa GPS y espera una posición reciente.');return false;}this.origin={lat:this.lastFix.lat,lon:this.lastFix.lon,name:'Mi posición'};this.invalidate();this.renderPlan();this.save();return true;}
  async search(){
    const q=this.$('nav-query').value.trim();if(q.length<3)return this.status('Escribe al menos tres caracteres.');
    const button=this.$('nav-search-form').querySelector('button');button.disabled=true;this.status('Buscando…');
    try{const data=await this.api('/api/navigation/search?q='+encodeURIComponent(q));const list=this.$('nav-search-results');list.replaceChildren();
      for(const p of data.results){const b=document.createElement('button');b.className='nav-result';b.textContent=p.name;b.onclick=()=>this.app.places.open({...p,name:p.name.split(',')[0]},{fly:true});list.append(b);}this.status(data.results.length?'Selecciona un lugar.':'Sin resultados. Puedes marcar el punto en el mapa.');
    }catch(e){this.status(e.message);}finally{button.disabled=false;}
  }
  async api(url,body){const res=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});if(!(res.headers.get('content-type')||'').includes('application/json'))throw Error('Reinicia abrir_gps.bat para activar navegación y búsqueda.');const data=await res.json();if(!res.ok)throw Error(data.error||'No se pudo completar la consulta.');return data;}
  select(p,fly=true){if(!NavigationMath.valid(p))return;this.selected={lat:p.lat,lon:p.lon,name:p.name||'Punto'};this.$('nav-selected').hidden=false;this.$('nav-point-name').value=this.selected.name;this.$('nav-point-location').textContent=`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`;this.app.followVehicle=false;this.app.dom.btnFollow.classList.remove('active');if(fly)this.app.map.flyTo({center:[p.lon,p.lat],zoom:Math.max(14,this.app.map.getZoom()),offset:this.app.viewOffset(),pitch:0});this.drawMarkers();}
  assign(role){if(!this.selected)return;const p={...this.selected,name:this.$('nav-point-name').value.trim()||'Punto'};if(role==='via'){if(this.vias.length>=6)return this.status('Máximo seis paradas.');this.vias.push(p);}else this[role]=p;this.invalidate();this.renderPlan();this.save();}
  invalidate(){this.startEpoch++;this.requestId++;this.result=null;this.route=null;this.following=false;this.draw();this.status('Recorrido cambiado. Calcula de nuevo antes de navegar.');if(this.active){this.$('nav-turn').textContent='Recorrido por calcular';this.$('nav-detail').textContent='Revisa tus puntos.';}}
  renderPlan(){const plan=this.$('nav-plan');plan.replaceChildren();for(const [p,label,index] of [[this.origin,'Origen',-1],...this.vias.map((p,i)=>[p,`Parada ${i+1}`,i]),[this.destination,'Destino',-2]]){const row=document.createElement('div');row.className='nav-plan-row';const t=document.createElement('span');t.textContent=`${label}: ${p?.name||'Sin elegir'}`;row.append(t);if(index>=0){const b=document.createElement('button');b.textContent='Quitar';b.onclick=()=>{this.vias.splice(index,1);this.invalidate();this.renderPlan();this.save();};row.append(b);}plan.append(row);}this.drawMarkers();}
  async calculate(){
    if(!this.origin || !this.destination){this.status('Elige origen y destino.');return false;}
    if(this.$('nav-method').value==='bearing'){if(this.vias.length){this.status('La brújula admite un destino sin paradas. Quita las paradas o elige Por caminos.');return false;}this.status('Brújula lista: orienta al destino en línea recta, no dibuja un camino.');this.result={bearing:true};this.route=null;this.draw();this.save();return true;}
    const ticket=++this.requestId;this.status('Buscando camino por carretera y sendero…');const button=this.$('nav-calculate');button.disabled=true;
    try{const data=await NavigationMath.plan([this.origin,...this.vias,this.destination],(points,profile)=>this.api('/api/navigation/route',{points,profile}));if(ticket!==this.requestId)return false;this.installRoute(data);this.save();this.draw();this.status(NavigationMath.summary(data));this.fit();return true;}catch(e){if(ticket===this.requestId){this.status(e.message);this.app.places?.routeFailed();}return false;}finally{button.disabled=false;}
  }
  installRoute(data){
    if(!Array.isArray(data.geometry?.coordinates)||data.geometry.coordinates.length<2||data.geometry.coordinates.length>100000)throw Error('Recorrido no válido.');
    const points=data.geometry.coordinates.map(c=>({lon:c[0],lat:c[1]}));if(!points.every(NavigationMath.valid))throw Error('Coordenadas del recorrido no válidas.');
    this.route=new RallyRoute('Navegación',points,[]);this.result=data;this.lastSeg=-1;this.previewRoute=true;
    // Step lengths form an ordered progression, even on a route that crosses itself.
    let cumulative=0;const factor=this.route.totalM/(data.distance||this.route.totalM);
    this.steps=(data.steps||[]).map(s=>{const step={...s,alongM:cumulative*factor};cumulative+=Number(s.distance)||0;return step;});
    const list=this.$('nav-steps');list.replaceChildren();for(const s of this.steps){const li=document.createElement('li');li.textContent=NavigationMath.instruction(s);list.append(li);}
  }
  async start(){
    const epoch=++this.startEpoch;
    if(this.app.simulating)return this.status('Pausa el simulador de carrera para navegar con GPS real.');
    if(!this.result && !await this.calculate())return;
    if(epoch!==this.startEpoch || this.app.simulating)return;
    this.active=true;this.previewRoute=true;this.following=true;this.lastSeg=-1;this.joined=false;this.offTrail=false;this.app.isOffRoute=false;this.app.offRouteConsecutive=0;this.app.onRouteConsecutive=0;this.app.updateStatusOnRoute();this.app.race?.stop('Navegación normal activa; la carrera queda pausada.');
    document.body.classList.add('navigation-active');this.$('nav-instruction').hidden=false;this.$('nav-kind').textContent=this.result.bearing?'BRÚJULA · SIN RUTA CALCULADA':'NAVEGACIÓN';
    this.$('nav-turn').textContent=this.result.bearing?'Rumbo al destino':'Esperando tu posición GPS';this.$('nav-detail').textContent=this.destination.name;
    this.app.followVehicle=true;this.app.dom.btnFollow.classList.add('active');this.draw();this.showPanel(false);
    if(this.app.watchId===null)this.app.toggleLiveGps();
    if(this.recentFix())this.updatePosition(this.lastFix.lat,this.lastFix.lon,this.lastFix.speed,false);
  }
  returnToRally(){this.startEpoch++;this.requestId++;this.previewRoute=false;this.active=false;this.following=false;document.body.classList.remove('navigation-active');this.$('nav-instruction').hidden=true;this.app.lastSeg=-1;this.app.updateStatusOnRoute();this.draw();this.drawMarkers();if(this.app.route)this.app.renderRouteOnMap();this.app.race?.render();}
  draw(){
    const map=this.app.map;if(!this.app.baseStyleReady)return;
    const feature={type:'FeatureCollection',features:this.route?this.features():[]};
    if(map.getSource('navigation-route'))map.getSource('navigation-route').setData(feature);
    else{map.addSource('navigation-route',{type:'geojson',data:feature,tolerance:0});map.addLayer({id:'navigation-casing',type:'line',source:'navigation-route',layout:{'line-cap':'round','line-join':'round'},filter:['!=',['get','mode'],'gap'],paint:{'line-color':'#15170d','line-width':10}});map.addLayer({id:'navigation-line',type:'line',source:'navigation-route',layout:{'line-cap':'round','line-join':'round'},filter:['==',['get','mode'],'car'],paint:{'line-color':'#ad4b00','line-width':6}});
      map.addLayer({id:'navigation-foot',type:'line',source:'navigation-route',layout:{'line-join':'round'},filter:['==',['get','mode'],'foot'],paint:{'line-color':'#ffffff','line-width':5,'line-dasharray':[1.4,.9]}});
      map.addLayer({id:'navigation-gap',type:'line',source:'navigation-route',layout:{'line-cap':'round'},filter:['==',['get','mode'],'gap'],paint:{'line-color':'#ff5a36','line-width':5,'line-dasharray':[.1,2]}});}
    for(const id of ['rally-route-casing','rally-route-line'])if(map.getLayer(id))map.setLayoutProperty(id,'visibility',this.active?'none':'visible');
    for(const marker of this.app.wpMarkers)marker.getElement().hidden=this.active;
    for(const id of ['navigation-casing','navigation-line','navigation-foot','navigation-gap'])map.setLayoutProperty(id,'visibility',this.route && this.previewRoute?'visible':'none');
  }
  /** Carretera, sendero y tramos sin camino por separado, para que cada uno se dibuje distinto. */
  features(){
    const c=this.result.geometry.coordinates,f=(mode,coordinates)=>({type:'Feature',properties:{mode},geometry:{type:'LineString',coordinates}}),r=this.result;
    const list=(r.parts||[{mode:'car',from:0,to:c.length-1}]).map(p=>f(p.mode,c.slice(p.from,p.to+1)));
    if(r.gapStart>60&&this.origin)list.push(f('gap',[[this.origin.lon,this.origin.lat],c[0]]));
    if(r.gapEnd>60&&this.destination)list.push(f('gap',[c.at(-1),[this.destination.lon,this.destination.lat]]));
    return list;
  }
  drawMarkers(){if(!this.app.map)return;for(const m of this.markers)m.remove();this.markers=[];for(const [p,label] of [[this.origin,'A'],...this.vias.map((p,i)=>[p,String(i+1)]),[this.destination,'B']]){if(!p||(!this.active&&!this.app.places?.planning&&this.$('navigation-panel').hidden)||(this.selected&&p.lat===this.selected.lat&&p.lon===this.selected.lon))continue;const el=document.createElement('div');el.className='nav-map-pin';el.textContent=label;el.title=p.name;this.markers.push(new maplibregl.Marker({element:el}).setLngLat([p.lon,p.lat]).addTo(this.app.map));}
    if(!this.selected)return;const pin=document.createElement('div');pin.className='drop-pin';pin.innerHTML='<svg viewBox="0 0 32 42" aria-hidden="true"><path d="M16 40C8 28 3 22 3 15a13 13 0 0 1 26 0c0 7-5 13-13 25Z"/><circle cx="16" cy="15" r="5"/></svg>';
    const marker=new maplibregl.Marker({element:pin,anchor:'bottom',draggable:!this.app.places?.saved}).setLngLat([this.selected.lon,this.selected.lat]).addTo(this.app.map);marker.on('dragend',()=>this.app.places.moved(marker.getLngLat()));this.markers.push(marker);}
  fit(){if(!this.route)return;const coords=this.result.geometry.coordinates,bounds=coords.reduce((b,c)=>b.extend(c),new maplibregl.LngLatBounds(coords[0],coords[0]));for(const p of [this.origin,this.destination])if(p)bounds.extend([p.lon,p.lat]);this.app.followVehicle=false;this.app.dom.btnFollow.classList.remove('active');this.app.map.fitBounds(bounds,{padding:this.app.viewPadding(),pitch:0,duration:700});}
  updatePosition(lat,lon,speed,sim){
    this.lastFix={lat,lon,speed,sim,at:Date.now()};
    if(this.recording && !sim){const last=this.recorded.at(-1);if(!last || haversine(last.lat,last.lon,lat,lon)>=3){this.recorded.push({lat,lon,time:new Date().toISOString()});if(this.recorded.length%10===0)this.saveRecording();}}
    if(!this.active||!this.following||!this.destination)return;
    if(this.result?.bearing){const distance=haversine(lat,lon,this.destination.lat,this.destination.lon),bearing=calcBearing(lat,lon,this.destination.lat,this.destination.lon);this.$('nav-turn').textContent=distance<25?'Cerca del punto':`${Math.round(bearing)}° ${bearingToCardinal(bearing)}`;this.$('nav-detail').textContent=`${NavigationMath.distance(distance)} en línea recta · busca un paso transitable`;return;}
    if(!this.route)return;
    const p=this.route.project(lat,lon,this.lastSeg,60);this.lastSeg=p.seg;
    if(p.distM<=60)this.joined=true;
    if(!this.joined&&this.result?.gapStart>60){   // sales de un sitio sin camino: primero hay que llegar a él
      this.lastSeg=-1;const first=this.route.points[0],d=haversine(lat,lon,first.lat,first.lon);
      this.$('nav-turn').textContent=`Sin camino: ve al ${NavigationMath.heading(calcBearing(lat,lon,first.lat,first.lon))}`;
      this.$('nav-detail').textContent=`${NavigationMath.distance(d)} en línea recta hasta el camino · busca un paso seguro`;return;
    }
    const remaining=Math.max(0,this.route.totalM-p.alongM);const next=this.steps.find(s=>s.alongM>=p.alongM-5)||this.steps.at(-1);
    const endpoint=this.route.points.at(-1), destinationDistance=haversine(lat,lon,this.destination.lat,this.destination.lon), roadEnd=remaining<35&&haversine(lat,lon,endpoint.lat,endpoint.lon)<35, arrived=(roadEnd||this.offTrail)&&destinationDistance<35;
    // Se acabó el camino: desde aquí solo hay dirección, hasta llegar o volver atrás por la ruta.
    if(roadEnd&&!arrived)this.offTrail=true;else if(p.distM<30&&remaining>120)this.offTrail=false;
    if(this.offTrail&&!arrived){
      this.$('nav-turn').textContent=`Sin camino: ve al ${NavigationMath.heading(calcBearing(lat,lon,this.destination.lat,this.destination.lon))}`;
      this.$('nav-detail').textContent=`${NavigationMath.distance(destinationDistance)} en línea recta · busca un paso seguro`;this.$('remaining-km').textContent=NavigationMath.distance(destinationDistance);return;
    }
    this.$('nav-turn').textContent=arrived?'Llegaste al destino':p.distM>60?'Fuera del recorrido calculado':NavigationMath.instruction(next);
    this.$('nav-detail').textContent=arrived?this.destination.name:p.distM>60?`A ${NavigationMath.distance(p.distM)} del recorrido · pulsa Recalcular`:`${NavigationMath.distance(Math.max(0,(next?.alongM||0)-p.alongM))} hasta la indicación · ${NavigationMath.distance(remaining+(this.result?.gapEnd>60?this.result.gapEnd:0))} restantes`;
    this.app.dom.progressBar.style.width=`${100*p.alongM/this.route.totalM}%`;this.app.dom.progressPct.textContent=`${Math.round(100*p.alongM/this.route.totalM)}%`;this.app.dom.progressKm.textContent=`${(p.alongM/1000).toFixed(1)} / ${(this.route.totalM/1000).toFixed(1)} km`;
    this.$('remaining-km').textContent=NavigationMath.distance(remaining+(this.result?.gapEnd>60?this.result.gapEnd:0));
  }
  save(){try{localStorage.setItem('rally-navigation-v1',JSON.stringify({origin:this.origin,destination:this.destination,vias:this.vias,favorites:this.favorites,result:this.result,method:this.$('nav-method').value}));}catch(_){this.status('Sin espacio para guardar; exporta tus puntos.');}}
  restore(){try{this.recorded=JSON.parse(localStorage.getItem('rally-recording-v1')||'[]').filter(NavigationMath.valid);const d=JSON.parse(localStorage.getItem('rally-navigation-v1')||'null');if(!d)return;this.origin=NavigationMath.valid(d.origin)?d.origin:null;this.destination=NavigationMath.valid(d.destination)?d.destination:null;this.vias=(d.vias||[]).filter(NavigationMath.valid).slice(0,6);this.favorites=(d.favorites||[]).filter(NavigationMath.valid).slice(0,1000);this.$('nav-method').value=d.method==='bearing'?'bearing':'road';if(d.result?.geometry)this.installRoute(d.result);else if(d.result?.bearing)this.result=d.result;this.recorded=JSON.parse(localStorage.getItem('rally-recording-v1')||'[]').filter(NavigationMath.valid);this.status('Puntos y último recorrido recuperados del dispositivo.');}catch(_){this.status('No se pudo recuperar la copia local. Puedes importar tus puntos GPX.');}}
  saveRecording(){try{localStorage.setItem('rally-recording-v1',JSON.stringify(this.recorded));}catch(_){this.status('No hay espacio para guardar la grabación; expórtala.');}}
  renderFavorites(){const list=this.$('nav-favorites');list.replaceChildren();for(const p of this.favorites){const row=document.createElement('div');row.className='nav-plan-row';const b=document.createElement('button');b.className='nav-result';b.textContent=p.name;b.onclick=()=>this.app.places.open(p,{fly:true});const remove=document.createElement('button');remove.textContent='Quitar';remove.onclick=()=>{this.favorites=this.favorites.filter(f=>f!==p);this.save();this.renderFavorites();this.app.places.renderSaved();};row.append(b,remove);list.append(row);}}
  async importPoints(file){try{const doc=new DOMParser().parseFromString(await file.text(),'application/xml');if(doc.querySelector('parsererror'))throw Error('GPX no válido.');const points=[...doc.querySelectorAll('wpt')].map(n=>({lat:n.hasAttribute('lat')?Number(n.getAttribute('lat')):NaN,lon:n.hasAttribute('lon')?Number(n.getAttribute('lon')):NaN,name:n.querySelector('name')?.textContent||'Punto GPX',id:crypto.randomUUID()})).filter(NavigationMath.valid);if(!points.length)throw Error('El GPX no contiene puntos guardados (wpt). Los tracks se cargan en Rutas.');this.favorites.push(...points.slice(0,Math.max(0,1000-this.favorites.length)));this.save();this.renderFavorites();this.app.places.renderSaved();this.status('Puntos importados.');}catch(e){this.status(e.message);}}
  download(name,text){if(window.AndroidRally?.exportGpx){AndroidRally.exportGpx(name,text);return;}const url=URL.createObjectURL(new Blob([text],{type:'application/gpx+xml'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
