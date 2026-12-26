class RallyCockpit {
  constructor(app) {
    this.app=app;this.driving=false;this.setupActive=false;this.pendingDestination=false;this.pendingDemo=false;this.voice=true;this.lastSpoken='';this.lastSpeechAt=0;this.lastFixAt=0;
    this.$=id=>document.getElementById(id);
    try{this.voice=localStorage.getItem('rally-voice')!=='off';}catch(_){}
    this.$('setup-voice').checked=this.voice;
    this.$('setup-voice').onchange=()=>{this.voice=this.$('setup-voice').checked;if(this.$('pref-voice'))this.$('pref-voice').checked=this.voice;try{localStorage.setItem('rally-voice',this.voice?'on':'off');}catch(_){}};
    this.$('setup-start').onclick=()=>this.startRally();
    for(const id of ['setup-close','btn-close-modal'])this.$(id).onclick=()=>{this.setupActive=false;app.openModal(false);};
    this.$('btn-open-load').onclick=()=>this.prepareRally();
    this.$('hide-sim-controls').onclick=()=>{this.$('sim-toolbar').hidden=true;};
    app.map.on('dragend',()=>{clearTimeout(this.recenterTimer);if(this.driving&&this.preferences.follow)this.recenterTimer=setTimeout(()=>{if(this.driving)this.center();},8000);});
    this.simplifyNavigation();
    this.initMapInterface();
    const startPrime=app.race.start.bind(app.race);app.race.start=()=>{const previous=app.race.session;startPrime();if(app.race.session&&app.race.session!==previous){this.setupActive=false;this.enterDrive(app.simulating?'demo':'rally');}};
    document.addEventListener('visibilitychange',()=>this.keepAwake());
    this.refreshTimer=setInterval(()=>this.refresh(),700);this.refresh();
  }
  hideHome(){}
  home(){this.$('customize-panel').hidden=false;}
  /** Rutas usadas antes, a un toque. */
  showSavedRoutes(names){
    this.savedRoutes=names;const list=this.$('saved-routes-list');this.$('saved-routes').hidden=!names.length;
    list.replaceChildren(...names.map(name=>{const b=document.createElement('button');b.type='button';b.textContent=name.replace(/\.gpx$/i,'').replace(/_/g,' ');b.onclick=()=>this.app.loadServerRoute(name);return b;}));
  }
  async refreshSavedRoutes(){try{const r=await fetch('/api/routes');if(r.ok)this.showSavedRoutes((await r.json()).routes);}catch(_){}}
  /** Sin rutas guardadas se abre directamente el selector de archivos. */
  chooseRoute(){if(this.savedRoutes?.length)this.prepareRally();else this.$('file-gpx-input').click();}
  /** El navegador suelta el bloqueo de pantalla al cambiar de pestaña: hay que pedirlo otra vez al volver. */
  async keepAwake(){
    if(!this.driving||document.visibilityState!=='visible'||!('wakeLock' in navigator)||(this.awake&&!this.awake.released))return;
    try{const lock=await navigator.wakeLock.request('screen');if(this.driving)this.awake=lock;else lock.release();}catch(e){console.warn('Pantalla:',e.message);}
  }
  prepareRally(){this.refreshSavedRoutes();this.routeDialog(false);this.$('route-picker').open=!this.app.route;this.$('customize-panel').hidden=true;this.setupActive=true;this.app.navigation.showPanel(false);this.app.openModal(true);this.refresh();}
  routeDialog(race){this.$('route-main-view').hidden=race;this.$('route-tools').hidden=race;this.$('race-options').hidden=!race;this.$('race-options').open=race;this.$('route-dialog-back').hidden=!race;this.$('route-dialog-title').textContent=race?'Mi carrera':'Mi ruta';this.$('modal-load').querySelector('.modal-box').scrollTop=0;}
  /** resume: el servicio ya seguía la ruta; se vuelve a su pantalla sin preguntar otra vez. */
  async startRally(resume=false){
    if(!this.app.route){this.$('setup-start-status').textContent='Elige primero tu archivo GPX.';return;}
    if(!resume&&this.app.recording?.enabled&&!await this.app.recording.before())return;
    if(this.app.simulating)this.app.stopSimulation();
    if(this.app.navigation.active)this.app.navigation.returnToRally();
    this.pendingDestination=false;this.setupActive=false;this.app.openModal(false);this.app.armed=null;this.enterDrive('rally');
    this.app.raceView?.start(resume);this.app.siren.init();if(this.app.watchId===null)this.app.toggleLiveGps();
    if(!resume)this.say('Salida iniciada. Esperando posición GPS.','start',true);
  }
  demo(){
    if(!this.app.route){this.pendingDemo=true;this.prepareRally();this.$('setup-start-status').textContent='Carga un GPX para probarlo en el simulador.';return;}
    this.pendingDemo=false;this.hideHome();this.app.navigation.showPanel(false);this.app.openModal(false);
    if(!this.app.simulating)this.app.startSimulation();this.enterDrive('demo');this.$('sim-toolbar').hidden=false;
    this.say('Simulación iniciada. Ajusta la velocidad para probar.','demo',true);
  }
  enterDrive(mode){this.app.places?.close();this.mode=mode;this.driving=true;this.keepAwake();this.app.trail?.setMode(mode);this.hideHome();document.body.classList.add('focus-driving');this.$('drive-status').hidden=false;this.$('sim-toolbar').hidden=mode!=='demo';if(this.preferences.follow)this.center();this.refresh();}
  exitDrive(){this.driving=false;this.app.raceView?.leave();this.awake?.release();this.awake=null;this.app.trail?.setMode(null);document.body.classList.remove('focus-driving');this.$('drive-status').hidden=true;clearTimeout(this.recenterTimer);}
  center(){const app=this.app;app.followVehicle=true;if(app.raceView?.on){if(app.currentLat)app.raceView.follow(app.currentLon,app.currentLat,app.currentHeading,app.currentSpeed);return;}app.dom.btnFollow.classList.add('active');if(this.lastFixAt || app.simulating)app.map.easeTo({center:[app.currentLon,app.currentLat],offset:app.viewOffset(),zoom:Math.max(15,app.map.getZoom()),pitch:app.cockpit3D?50:0,duration:0});}
  say(text,key,urgent=false){if(!this.driving||!this.voice||this.app.siren.muted||(!window.AndroidRally?.speak&&(!('speechSynthesis'in window)||!('SpeechSynthesisUtterance'in window))))return;if(key===this.lastSpoken)return;const now=Date.now();if(!urgent&&now-this.lastSpeechAt<8000)return;if(window.AndroidRally?.speak){AndroidRally.speak(text);this.lastSpoken=key;this.lastSpeechAt=now;return;}window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.lang='es';utterance.rate=1;window.speechSynthesis.speak(utterance);this.lastSpoken=key;this.lastSpeechAt=now;}
  position(){
    const first=!this.lastFixAt;this.lastFixAt=Date.now();if(first&&this.driving&&this.preferences.follow)this.center();
    if(this.pendingDestination && this.app.navigation.recentFix()){this.pendingDestination=false;this.finishDestination();}
    if(this.driving && this.app.navigation.active){const text=this.$('nav-turn').textContent;if(text&&!text.includes('Esperando'))this.say(text,'turn:'+text);}
  }
  refresh(){
    const app=this.app, route=app.route;
    this.$('setup-route-name').textContent=route?route.name:'Elige tu recorrido';
    this.$('setup-route-detail').textContent=route?`${(route.totalM/1000).toFixed(1)} km de recorrido`:'Carga un archivo GPX para comenzar.';
    this.$('setup-start').disabled=!route;this.$('route-picker-label').textContent=route?'Cambiar ruta':'Elegir ruta';
    if(route&&this.previousRoute!==route){this.previousRoute=route;this.$('route-picker').open=false;this.$('setup-start-status').textContent='';}
    if(this.pendingDemo && route)this.demo();
    this.$('settings-stop').hidden=!(this.driving||app.simulating||app.navigation.active||app.watchId!==null||app.trail?.guardOn);document.body.classList.toggle('trip-live',!this.$('settings-stop').hidden);
    this.$('route-action').hidden=this.driving||app.navigation.active;this.$('route-action-label').textContent=route?'Seguir ruta':'Elegir ruta';
    this.$('route-action-name').textContent=app.navigation.active?app.navigation.destination?.name||'Destino':route?.name||'¿Qué ruta harás hoy?';
    this.$('settings-sound').textContent=app.siren.muted?'Activar sonido':'Silenciar sonido';
    document.body.classList.toggle('show-race-tower',Boolean(this.preferences.rivals&&app.race?.enabled));
    this.$('map-race').hidden=!(this.driving&&this.mode==='rally'&&!app.navigation.active);
    if(!this.driving)return;
    if(app.isOffRoute)app.places?.close();   // un desvío siempre queda a la vista
    const status=this.$('drive-status');
    status.textContent=app.simulating?'Simulación':app.isOffRoute?'Fuera de ruta':app.watchId===null?'GPS · OFF':Date.now()-this.lastFixAt>15000?'Buscando GPS':'GPS · ON';
    status.dataset.state=app.isOffRoute?'danger':app.simulating?'demo':app.watchId===null?'waiting':Date.now()-this.lastFixAt>15000?'waiting':'ready';
  }
  collapse(first,last,title){if(!first||!last)return;const details=document.createElement('details');details.className='simple-extra';const summary=document.createElement('summary');summary.textContent=title;details.append(summary);first.before(details);let node=first;while(node){const next=node.nextSibling;details.append(node);if(node===last)break;node=next;}return details;}
  simplifyNavigation(){
    const nav=this.app.navigation,panel=this.$('navigation-panel');
    panel.querySelector('h3').textContent='¿A dónde quieres ir?';
    this.$('nav-query').placeholder='Buscar lugar o pegar enlace de Wikiloc';
    this.$('nav-as-end').textContent='Ir aquí';this.$('nav-as-end').onclick=()=>this.goSelected();
    this.$('nav-close').onclick=()=>{this.pendingDestination=false;nav.showPanel(false);};
    this.$('nav-start').textContent='Ir al destino';this.$('nav-start').onclick=()=>this.goDestination();
    this.collapse(this.$('nav-coordinate-form'),this.$('nav-coordinate-form'),'Introducir coordenadas');
    const start=panel.querySelector('hr'),end=this.$('nav-clear-plan');
    const planner=this.collapse(start,end,'Planificar con origen y paradas');planner.querySelector('summary').after(this.$('nav-selected'));
    // Keep the existing final action and feedback outside the advanced form.
    const status=this.$('nav-status');status.before(this.$('nav-start'));this.$('nav-start').classList.add('nav-primary-go');
    const firstNote=panel.querySelector('.race-note');if(firstNote)this.collapse(firstNote,firstNote,'Sobre la búsqueda y la conexión');
    this.collapse(this.$('nav-export').parentElement,panel.lastElementChild,'Importar puntos y grabar recorridos');
    this.$('nav-as-start').textContent='Usar como origen';this.$('nav-as-via').textContent='Añadir parada';
    // The selected point's extra actions stay discoverable but are not the primary flow.
    const extras=document.createElement('details');extras.className='simple-extra';const summary=document.createElement('summary');summary.textContent='Guardar o añadir a un recorrido';extras.append(summary);this.$('nav-selected').append(extras);for(const id of ['nav-as-start','nav-as-via','nav-save'])extras.append(this.$(id));
    const originalStart=nav.start.bind(nav);nav.start=async()=>{await originalStart();if(nav.active&&nav.following)this.enterDrive('navigation');};
  }
  initMapInterface(){
    const app=this.app,nav=app.navigation;
    document.body.classList.add('map-first');
    this.preferences={rivals:false,speed:true,distance:true,route:false,color:'#d8f34a',width:6,tilt:false,follow:true,layer:'lite'};
    try{Object.assign(this.preferences,JSON.parse(localStorage.getItem('rally-display')||'{}'));}catch(_){}
    this.$('map-search-slot').append(this.$('nav-search-form'));
    this.$('nav-query').setAttribute('aria-label','Buscar lugar o enlace de Wikiloc');
    const panel=this.$('navigation-panel'),options=document.createElement('details'),summary=document.createElement('summary');
    options.className='simple-extra';summary.textContent='Mis puntos y más opciones';options.append(summary);
    for(const child of [...panel.children])if(child.tagName!=='HEADER'&&!['nav-selected','nav-search-results','nav-status','nav-start'].includes(child.id))options.append(child);
    options.querySelectorAll('h4').forEach(h=>{if(h.textContent==='Mis puntos'){h.textContent='Mis lugares';panel.append(h,options.querySelector('#nav-favorites'));}});summary.textContent='Más opciones';
    panel.append(options);
    this.$('settings-map-slot').append(this.$('select-layer-style'));
    this.$('nav-search-form').onsubmit=e=>{e.preventDefault();const q=this.$('nav-query').value.trim();if(/^https?:/i.test(q)){this.prepareRally();this.$('route-picker').open=true;this.$('wikiloc-import').open=true;this.$('wikiloc-url').value=q;this.prepareWikiloc();}else{this.$('customize-panel').hidden=true;nav.showPanel(true);nav.search();}};
    // Al tocar el buscador vacío salen los lugares guardados.
    this.$('nav-query').onfocus=()=>{if(nav.favorites.length&&!this.$('nav-query').value&&panel.hidden){nav.status('');this.$('nav-search-results').replaceChildren();this.$('customize-panel').hidden=true;nav.showPanel(true);}};
    this.$('open-customize').onclick=()=>{app.places?.close();this.$('customize-panel').hidden=!this.$('customize-panel').hidden;nav.showPanel(false);app.openModal(false);};
    this.$('close-customize').onclick=()=>{this.$('customize-panel').hidden=true;};
    this.$('route-dialog-back').onclick=()=>this.routeDialog(false);
    this.$('drop-zone').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();this.$('file-gpx-input').click();}};
    this.$('map-import').onclick=()=>this.prepareRally();
    this.$('map-center').onclick=()=>{if(!app.simulating&&app.watchId===null)app.toggleLiveGps();this.preferences.follow=true;this.$('pref-follow').checked=true;this.savePreferences();this.center();};
    this.$('route-action-start').onclick=()=>app.route?this.startRally():this.chooseRoute();
    this.$('settings-race').onclick=()=>{this.prepareRally();this.routeDialog(true);};
    this.$('settings-sim').onclick=()=>{this.$('customize-panel').hidden=true;app.openModal(false);if(app.simulating)this.$('sim-toolbar').hidden=false;else this.demo();};
    this.$('settings-sound').onclick=()=>{app.dom.btnMute.click();if(app.siren.muted){window.speechSynthesis?.cancel();window.AndroidRally?.stopSpeech?.();}this.refresh();};
    this.$('settings-stop').onclick=()=>{this.pendingDestination=false;if(app.simulating)app.stopSimulation();nav.returnToRally();if(app.watchId!==null)app.toggleLiveGps();this.exitDrive();this.$('sim-toolbar').hidden=true;this.$('customize-panel').hidden=true;};
    for(const key of ['rivals','speed','distance','route','tilt','follow']){const input=this.$('pref-'+key);input.checked=Boolean(this.preferences[key]);input.onchange=()=>{this.preferences[key]=input.checked;this.savePreferences();this.applyPreferences();};}
    for(const key of ['color','width']){const input=this.$('pref-'+key);input.value=this.preferences[key];input.oninput=()=>{this.preferences[key]=key==='width'?Number(input.value):input.value;this.savePreferences();this.applyPreferences();};}
    this.$('pref-voice').checked=this.voice;this.$('pref-voice').onchange=()=>{this.$('setup-voice').checked=this.$('pref-voice').checked;this.$('setup-voice').onchange();if(!this.voice){window.speechSynthesis?.cancel();window.AndroidRally?.stopSpeech?.();}};
    if(this.preferences.layer==='dark'||!app.styles[this.preferences.layer])this.preferences.layer='lite';
    const modes=[...document.querySelectorAll('[data-mode-option]')],showMode=()=>modes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.modeOption===rallyMode.mode)));
    modes.forEach(b=>b.onclick=()=>{rallyMode.set(b.dataset.modeOption);showMode();});showMode();
    this.$('select-layer-style').value=this.preferences.layer;
    const cards=[...document.querySelectorAll('[data-map-option]')],showMap=()=>{cards.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mapOption===this.preferences.layer)));this.$('select-layer-style').value=this.preferences.layer;};
    const useMap=name=>{this.preferences.layer=name;app.setBaseMap(name);this.savePreferences();showMap();};
    this.$('select-layer-style').onchange=e=>useMap(e.target.value);cards.forEach(b=>b.onclick=()=>useMap(b.dataset.mapOption));showMap();
    this.$('open-map').onclick=()=>{nav.showPanel(false);app.openModal(false);this.$('customize-panel').hidden=false;this.$('customize-panel').scrollTop=0;};
    this.$('save-map').onclick=async()=>{
      const status=this.$('save-map-status'),button=this.$('save-map');
      if(!app.route){status.textContent='Carga primero una ruta.';return;}
      button.disabled=true;
      try{const r=await RallyMaps.save(app.route.points,(done,total)=>{status.textContent=`Guardando ${Math.round(done/total*100)} %`;});
        status.textContent=`Mapa guardado (${r.megabytes.toFixed(1)} MB). El mapa Ligero funcionará sin internet en esta ruta.`;useMap('lite');
      }catch(e){status.textContent=e.message;}finally{button.disabled=false;}
    };
    app.map.on('style.load',()=>this.applyTrackStyle());
    const drawNavigation=nav.draw.bind(nav);nav.draw=(...args)=>{drawNavigation(...args);this.applyTrackStyle();};
    const redraw=app.reapplyRouteLayers.bind(app);app.reapplyRouteLayers=(...args)=>{redraw(...args);this.applyTrackStyle();};
    this.$('wikiloc-form').onsubmit=e=>{e.preventDefault();this.prepareWikiloc();};
    this.$('wikiloc-file').onclick=()=>this.$('file-gpx-input').click();
    this.applyPreferences();
  }
  savePreferences(){try{localStorage.setItem('rally-display',JSON.stringify(this.preferences));}catch(_){}}
  applyPreferences(){
    const p=this.preferences,app=this.app;
    for(const key of ['rivals','speed','distance','route'])document.body.classList.toggle('hide-'+key,!p[key]);
    app.followVehicle=Boolean(p.follow);app.cockpit3D=Boolean(p.tilt);app.map.easeTo({pitch:p.tilt?50:0,duration:300});
    this.applyTrackStyle();
  }
  applyTrackStyle(){const p=this.preferences,m=this.app.map;if(!p)return;const color=/^#[0-9a-f]{6}$/i.test(p.color)?p.color:'#d8f34a',width=Math.max(3,Math.min(12,Number(p.width)||6));if(m.getLayer('rally-route-line')){m.setPaintProperty('rally-route-line','line-color',color);m.setPaintProperty('rally-route-line','line-width',width);}if(m.getLayer('rally-route-casing'))m.setPaintProperty('rally-route-casing','line-width',width+4);if(m.getLayer('navigation-line')){m.setPaintProperty('navigation-line','line-color',color);m.setPaintProperty('navigation-line','line-width',width);}if(m.getLayer('navigation-casing'))m.setPaintProperty('navigation-casing','line-width',width+4);}
  prepareWikiloc(){
    const text=this.$('wikiloc-url').value.trim(),id=TrailMath.wikilocId(text);
    this.$('wikiloc-download').hidden=true;
    if(!id){this.$('wikiloc-status').textContent='Pega el enlace completo de una ruta de Wikiloc.';return;}
    if(window.AndroidRally?.openWikilocLink){this.$('wikiloc-status').textContent='En Wikiloc toca Compartir → «Compartir ruta como archivo» → Rally Copilot.';AndroidRally.openWikilocLink(text);return;}
    this.$('wikiloc-open').href='https://es.wikiloc.com/wikiloc/download.do?id='+id+'&event=file';
    this.$('wikiloc-download').hidden=false;
    this.$('wikiloc-status').textContent='Ruta #'+id+' identificada. Falta descargar el archivo.';
  }
  goSelected(){if(!this.app.navigation.selected)return;this.app.navigation.assign('destination');this.goDestination();}
  goDestination(){
    const nav=this.app.navigation;if(!nav.destination){nav.status('Busca un lugar o marca un punto y pulsa Ir aquí.');return;}
    if(this.app.simulating)this.app.stopSimulation();
    this.app.siren.init();
    if(nav.recentFix()){this.finishDestination();return;}
    this.pendingDestination=true;nav.status('Buscando tu posición. El recorrido se calculará automáticamente al recibir GPS.');
    if(this.app.watchId===null)this.app.toggleLiveGps();
  }
  async finishDestination(){const nav=this.app.navigation;if(!nav.useGps())return;const places=this.app.places,place=places.place;if(!await nav.calculate()||places.place!==place)return;if(place&&NavigationMath.hard(nav.result)){places.ready();return;}await nav.start();}
}
