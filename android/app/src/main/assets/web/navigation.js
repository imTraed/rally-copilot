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
    let text=type==='arrive'?'Llegada al punto':type==='depart'?'Inicia el recorrido':type==='roundabout'||type==='rotary'?`En la rotonda, salida ${m.exit || 'indicada'}`:type==='merge'?`Incorpórate ${direction}`:type==='fork'?`En la bifurcación, sigue ${direction}`:type==='turn'||type==='end of road'?`Gira ${direction}`:`Continúa ${direction}`;
    if(step?.name && type!=='arrive') text+=` · ${step.name}`;
    return text;
  },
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
    app.map.on('click',e=>{if(this.picking){this.picking=false;app.map.getCanvas().style.cursor='';this.select({lat:e.lngLat.lat,lon:e.lngLat.lng,name:'Punto marcado'});this.showPanel(true);}});
    app.map.on('contextmenu',e=>{e.preventDefault();this.select({lat:e.lngLat.lat,lon:e.lngLat.lng,name:'Punto marcado'});this.showPanel(true);});
    app.map.on('style.load',()=>this.draw());
    // A long press selects on touch screens without interrupting a map drag.
    const canvas=app.map.getCanvas();let hold=null, first=null;
    canvas.addEventListener('touchstart',e=>{if(e.touches.length!==1)return;first=[e.touches[0].clientX,e.touches[0].clientY];hold=setTimeout(()=>{const rect=canvas.getBoundingClientRect(),p=app.map.unproject([first[0]-rect.left,first[1]-rect.top]);this.select({lat:p.lat,lon:p.lng,name:'Punto marcado'});this.showPanel(true);},650);},{passive:true});
    canvas.addEventListener('touchmove',e=>{if(!first || e.touches.length!==1 || Math.hypot(e.touches[0].clientX-first[0],e.touches[0].clientY-first[1])>12)clearTimeout(hold);},{passive:true});
    for(const event of ['touchend','touchcancel'])canvas.addEventListener(event,()=>clearTimeout(hold),{passive:true});
  }
  status(text){this.$('nav-status').textContent=text;}
  showPanel(open){this.$('navigation-panel').hidden=!open;if(open && this.route){this.previewRoute=true;this.draw();}}
  bind(){
    const click=(id,fn)=>this.$(id).onclick=fn;
    click('btn-open-navigation',()=>this.showPanel(this.$('navigation-panel').hidden));click('nav-close',()=>this.showPanel(false));
    click('nav-pick',()=>{this.picking=true;this.app.followVehicle=false;this.app.dom.btnFollow.classList.remove('active');this.app.map.getCanvas().style.cursor='crosshair';this.showPanel(false);});
    this.$('nav-coordinate-form').onsubmit=e=>{e.preventDefault();const p=NavigationMath.coordinate(this.$('nav-coordinates').value);if(p)this.select({...p,name:'Coordenadas'});else this.status('Usa latitud, longitud. Ejemplo: -1.17, -78.53');};
    this.$('nav-search-form').onsubmit=e=>{e.preventDefault();this.search();};
    for(const [id,role] of [['nav-as-start','origin'],['nav-as-end','destination'],['nav-as-via','via']])click(id,()=>this.assign(role));
    click('nav-save',()=>{if(!this.selected)return;this.favorites.push({...this.selected,name:this.$('nav-point-name').value.trim()||'Punto',id:crypto.randomUUID()});this.save();this.renderFavorites();this.status('Punto guardado en este dispositivo.');});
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
      for(const p of data.results){const b=document.createElement('button');b.className='nav-result';b.textContent=p.name;b.onclick=()=>this.select(p);list.append(b);}this.status(data.results.length?'Selecciona un lugar.':'Sin resultados. Puedes marcar el punto en el mapa.');
    }catch(e){this.status(e.message);}finally{button.disabled=false;}
  }
  async api(url,body){const res=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});if(!(res.headers.get('content-type')||'').includes('application/json'))throw Error('Reinicia abrir_gps.bat para activar navegación y búsqueda.');const data=await res.json();if(!res.ok)throw Error(data.error||'No se pudo completar la consulta.');return data;}
  select(p){if(!NavigationMath.valid(p))return;this.selected={lat:p.lat,lon:p.lon,name:p.name||'Punto'};this.$('nav-selected').hidden=false;this.$('nav-point-name').value=this.selected.name;this.$('nav-point-location').textContent=`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`;this.app.followVehicle=false;this.app.dom.btnFollow.classList.remove('active');this.app.map.flyTo({center:[p.lon,p.lat],zoom:Math.max(14,this.app.map.getZoom()),pitch:0});this.drawMarkers();}
  assign(role){if(!this.selected)return;const p={...this.selected,name:this.$('nav-point-name').value.trim()||'Punto'};if(role==='via'){if(this.vias.length>=6)return this.status('Máximo seis paradas.');this.vias.push(p);}else this[role]=p;this.invalidate();this.renderPlan();this.save();}
  invalidate(){this.startEpoch++;this.requestId++;this.result=null;this.route=null;this.following=false;this.draw();this.status('Recorrido cambiado. Calcula de nuevo antes de navegar.');if(this.active){this.$('nav-turn').textContent='Recorrido por calcular';this.$('nav-detail').textContent='Revisa tus puntos.';}}
  renderPlan(){const plan=this.$('nav-plan');plan.replaceChildren();for(const [p,label,index] of [[this.origin,'Origen',-1],...this.vias.map((p,i)=>[p,`Parada ${i+1}`,i]),[this.destination,'Destino',-2]]){const row=document.createElement('div');row.className='nav-plan-row';const t=document.createElement('span');t.textContent=`${label}: ${p?.name||'Sin elegir'}`;row.append(t);if(index>=0){const b=document.createElement('button');b.textContent='Quitar';b.onclick=()=>{this.vias.splice(index,1);this.invalidate();this.renderPlan();this.save();};row.append(b);}plan.append(row);}this.drawMarkers();}
  async calculate(){
    if(!this.origin || !this.destination){this.status('Elige origen y destino.');return false;}
    if(this.$('nav-method').value==='bearing'){if(this.vias.length){this.status('La brújula admite un destino sin paradas. Quita las paradas o elige Por caminos.');return false;}this.status('Brújula lista: orienta al destino en línea recta, no dibuja un camino.');this.result={bearing:true};this.route=null;this.draw();this.save();return true;}
    const ticket=++this.requestId;this.status('Calculando por vías cartografiadas…');const button=this.$('nav-calculate');button.disabled=true;
    try{const data=await this.api('/api/navigation/route',{points:[this.origin,...this.vias,this.destination]});if(ticket!==this.requestId)return false;this.installRoute(data);this.save();this.draw();this.fit();this.status(`${NavigationMath.distance(data.distance)} · ${Math.round(data.duration/60)} min estimados. ${data.notice}`);return true;}catch(e){if(ticket===this.requestId)this.status(e.message);return false;}finally{button.disabled=false;}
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
    this.active=true;this.previewRoute=true;this.following=true;this.lastSeg=-1;this.app.isOffRoute=false;this.app.offRouteConsecutive=0;this.app.onRouteConsecutive=0;this.app.updateStatusOnRoute();this.app.race?.stop('Navegación normal activa; la carrera queda pausada.');
    document.body.classList.add('navigation-active');this.$('nav-instruction').hidden=false;this.$('nav-kind').textContent=this.result.bearing?'BRÚJULA · SIN RUTA CALCULADA':'NAVEGACIÓN · COCHE';
    this.$('nav-turn').textContent=this.result.bearing?'Rumbo al destino':'Esperando tu posición GPS';this.$('nav-detail').textContent=this.destination.name;
    this.app.followVehicle=true;this.app.dom.btnFollow.classList.add('active');this.draw();this.showPanel(false);
    if(this.app.watchId===null)this.app.toggleLiveGps();
    if(this.recentFix())this.updatePosition(this.lastFix.lat,this.lastFix.lon,this.lastFix.speed,false);
  }
  returnToRally(){this.startEpoch++;this.requestId++;this.previewRoute=false;this.active=false;this.following=false;document.body.classList.remove('navigation-active');this.$('nav-instruction').hidden=true;this.app.lastSeg=-1;this.app.updateStatusOnRoute();this.draw();if(this.app.route)this.app.renderRouteOnMap();this.app.race?.render();}
  draw(){
    const map=this.app.map;if(!this.app.baseStyleReady)return;
    const empty={type:'FeatureCollection',features:[]},feature=this.route?{type:'Feature',properties:{},geometry:this.result.geometry}:empty;
    if(map.getSource('navigation-route'))map.getSource('navigation-route').setData(feature);
    else{map.addSource('navigation-route',{type:'geojson',data:feature,tolerance:0});map.addLayer({id:'navigation-casing',type:'line',source:'navigation-route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#fff','line-width':10}});map.addLayer({id:'navigation-line',type:'line',source:'navigation-route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#ad4b00','line-width':6}});}
    for(const id of ['rally-route-casing','rally-route-line'])if(map.getLayer(id))map.setLayoutProperty(id,'visibility',this.active?'none':'visible');
    for(const marker of this.app.wpMarkers)marker.getElement().hidden=this.active;
    for(const id of ['navigation-casing','navigation-line'])map.setLayoutProperty(id,'visibility',this.route && this.previewRoute?'visible':'none');
  }
  drawMarkers(){if(!this.app.map)return;for(const m of this.markers)m.remove();this.markers=[];for(const [p,label] of [[this.origin,'A'],...this.vias.map((p,i)=>[p,String(i+1)]),[this.destination,'B'],[this.selected,'+']]){if(!p)continue;const el=document.createElement('div');el.className='nav-map-pin';el.textContent=label;el.title=p.name;this.markers.push(new maplibregl.Marker({element:el}).setLngLat([p.lon,p.lat]).addTo(this.app.map));}}
  fit(){if(!this.route)return;const coords=this.result.geometry.coordinates,bounds=coords.reduce((b,c)=>b.extend(c),new maplibregl.LngLatBounds(coords[0],coords[0]));this.app.followVehicle=false;this.app.dom.btnFollow.classList.remove('active');this.app.map.fitBounds(bounds,{padding:80,pitch:0,duration:700});}
  updatePosition(lat,lon,speed,sim){
    this.lastFix={lat,lon,speed,sim,at:Date.now()};
    if(this.recording && !sim){const last=this.recorded.at(-1);if(!last || haversine(last.lat,last.lon,lat,lon)>=3){this.recorded.push({lat,lon,time:new Date().toISOString()});if(this.recorded.length%10===0)this.saveRecording();}}
    if(!this.active||!this.following||!this.destination)return;
    if(this.result?.bearing){const distance=haversine(lat,lon,this.destination.lat,this.destination.lon),bearing=calcBearing(lat,lon,this.destination.lat,this.destination.lon);this.$('nav-turn').textContent=distance<25?'Cerca del punto':`${Math.round(bearing)}° ${bearingToCardinal(bearing)}`;this.$('nav-detail').textContent=`${NavigationMath.distance(distance)} en línea recta · busca un paso transitable`;return;}
    if(!this.route)return;
    const p=this.route.project(lat,lon,this.lastSeg,60);this.lastSeg=p.seg;
    const remaining=Math.max(0,this.route.totalM-p.alongM);const next=this.steps.find(s=>s.alongM>=p.alongM-5)||this.steps.at(-1);
    const endpoint=this.route.points.at(-1), destinationDistance=haversine(lat,lon,this.destination.lat,this.destination.lon), roadEnd=remaining<35&&haversine(lat,lon,endpoint.lat,endpoint.lon)<35, arrived=roadEnd&&destinationDistance<35;
    this.$('nav-turn').textContent=p.distM>60?'Fuera del recorrido calculado':arrived?'Llegaste al destino':roadEnd?'Fin de la vía cartografiada':NavigationMath.instruction(next);
    this.$('nav-detail').textContent=p.distM>60?`A ${NavigationMath.distance(p.distM)} del recorrido · pulsa Recalcular`:arrived?this.destination.name:roadEnd?`El punto queda a ${NavigationMath.distance(destinationDistance)}; no hay camino calculado hasta él`:`${NavigationMath.distance(Math.max(0,(next?.alongM||0)-p.alongM))} hasta la indicación · ${NavigationMath.distance(remaining)} restantes`;
    this.app.dom.progressBar.style.width=`${100*p.alongM/this.route.totalM}%`;this.app.dom.progressPct.textContent=`${Math.round(100*p.alongM/this.route.totalM)}%`;this.app.dom.progressKm.textContent=`${(p.alongM/1000).toFixed(1)} / ${(this.route.totalM/1000).toFixed(1)} km`;
    this.$('remaining-km').textContent=NavigationMath.distance(remaining)+' restantes';
  }
  save(){try{localStorage.setItem('rally-navigation-v1',JSON.stringify({origin:this.origin,destination:this.destination,vias:this.vias,favorites:this.favorites,result:this.result,method:this.$('nav-method').value}));}catch(_){this.status('Sin espacio para guardar; exporta tus puntos.');}}
  restore(){try{this.recorded=JSON.parse(localStorage.getItem('rally-recording-v1')||'[]').filter(NavigationMath.valid);const d=JSON.parse(localStorage.getItem('rally-navigation-v1')||'null');if(!d)return;this.origin=NavigationMath.valid(d.origin)?d.origin:null;this.destination=NavigationMath.valid(d.destination)?d.destination:null;this.vias=(d.vias||[]).filter(NavigationMath.valid).slice(0,6);this.favorites=(d.favorites||[]).filter(NavigationMath.valid).slice(0,1000);this.$('nav-method').value=d.method==='bearing'?'bearing':'road';if(d.result?.geometry)this.installRoute(d.result);else if(d.result?.bearing)this.result=d.result;this.recorded=JSON.parse(localStorage.getItem('rally-recording-v1')||'[]').filter(NavigationMath.valid);this.status('Puntos y último recorrido recuperados del dispositivo.');}catch(_){this.status('No se pudo recuperar la copia local. Puedes importar tus puntos GPX.');}}
  saveRecording(){try{localStorage.setItem('rally-recording-v1',JSON.stringify(this.recorded));}catch(_){this.status('No hay espacio para guardar la grabación; expórtala.');}}
  renderFavorites(){const list=this.$('nav-favorites');list.replaceChildren();for(const p of this.favorites){const row=document.createElement('div');row.className='nav-plan-row';const b=document.createElement('button');b.className='nav-result';b.textContent=p.name;b.onclick=()=>this.select(p);const remove=document.createElement('button');remove.textContent='Quitar';remove.onclick=()=>{this.favorites=this.favorites.filter(f=>f!==p);this.save();this.renderFavorites();};row.append(b,remove);list.append(row);}}
  async importPoints(file){try{const doc=new DOMParser().parseFromString(await file.text(),'application/xml');if(doc.querySelector('parsererror'))throw Error('GPX no válido.');const points=[...doc.querySelectorAll('wpt')].map(n=>({lat:n.hasAttribute('lat')?Number(n.getAttribute('lat')):NaN,lon:n.hasAttribute('lon')?Number(n.getAttribute('lon')):NaN,name:n.querySelector('name')?.textContent||'Punto GPX',id:crypto.randomUUID()})).filter(NavigationMath.valid);if(!points.length)throw Error('El GPX no contiene puntos guardados (wpt). Los tracks se cargan en Rutas.');this.favorites.push(...points.slice(0,Math.max(0,1000-this.favorites.length)));this.save();this.renderFavorites();this.status('Puntos importados.');}catch(e){this.status(e.message);}}
  download(name,text){if(window.AndroidRally?.exportGpx){AndroidRally.exportGpx(name,text);return;}const url=URL.createObjectURL(new Blob([text],{type:'application/gpx+xml'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
