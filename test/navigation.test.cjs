const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const ctx={window:{addEventListener(){}},Date};vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8')+fs.readFileSync(path.join(__dirname,'../web/navigation.js'),'utf8')+'\nthis.api={NavigationMath,RallyNavigation,RallyRoute};',ctx);
const {NavigationMath:M,RallyNavigation,RallyRoute}=ctx.api;
assert(M.coordinate('-1.17, -78.53'));assert.equal(M.coordinate('200, 20'),null);assert.equal(M.coordinate('no, 3'),null);
assert(M.instruction({name:'Calle A',maneuver:{type:'turn',modifier:'right'}}).includes('derecha'));
assert(M.gpx([{lat:1,lon:2,name:'A < B & C'}]).includes('A &lt; B &amp; C'));
const n=Object.create(RallyNavigation.prototype),fields={};n.$=id=>fields[id] ||= {textContent:'',style:{}};
n.route=new RallyRoute('road',[{lat:0,lon:0},{lat:0,lon:.01}],[]);n.steps=[{alongM:n.route.totalM,maneuver:{type:'arrive'}}];
n.destination={lat:0,lon:.0107,name:'Punto fuera de la vía'};n.active=true;n.following=true;n.lastSeg=-1;n.result={};n.recording=false;
const official=new RallyRoute('race',[{lat:1,lon:1},{lat:1,lon:2}],[]);
n.app={route:official,dom:{progressBar:{style:{}},progressPct:{},progressKm:{}}};
n.updatePosition(0,.01,0,false);assert.equal(fields['nav-turn'].textContent,'Sin camino: ve al este');assert(fields['nav-detail'].textContent.includes('en línea recta'));assert.strictEqual(n.app.route,official);
n.destination={lat:0,lon:.01,name:'Llegada'};n.updatePosition(0,.01,0,false);assert.equal(fields['nav-turn'].textContent,'Llegaste al destino');
n.updatePosition(0,.005,20,false);n.updatePosition(.002,.005,20,false);assert.equal(fields['nav-turn'].textContent,'Fuera del recorrido calculado');
n.result={bearing:true};n.updatePosition(0,.005,0,false);assert(fields['nav-detail'].textContent.includes('en línea recta'));
// Tras el final del camino sigue guiando hacia el pin, y avisa al llegar aunque no haya vía.
n.result={};n.destination={lat:.005,lon:.01,name:'Cumbre'};n.updatePosition(0,.01,0,false);n.updatePosition(.002,.01,0,false);assert.equal(fields['nav-turn'].textContent,'Sin camino: ve al norte');
n.updatePosition(.005,.01,0,false);assert.equal(fields['nav-turn'].textContent,'Llegaste al destino');
// Salida lejos de cualquier camino.
n.joined=false;n.offTrail=false;n.result={gapStart:500,gapEnd:0};n.updatePosition(-.005,0,0,false);assert.equal(fields['nav-turn'].textContent,'Sin camino: ve al norte');n.result={};
console.log('OK: coordinates, instructions, GPX escaping, road-end handling, deviation, compass and rally preservation.');
// Pending starts cannot take over after switching back to rally/simulation.
(async()=>{
 const pending=Object.create(RallyNavigation.prototype);pending.startEpoch=0;pending.app={simulating:false};pending.result=null;pending.status=()=>{};
 let finish;pending.calculate=()=>new Promise(resolve=>finish=resolve);
 const run=pending.start();pending.startEpoch++;pending.app.simulating=true;finish(true);await run;assert(!pending.active);
 const compass=Object.create(RallyNavigation.prototype);compass.origin={lat:0,lon:0};compass.destination={lat:0,lon:1};compass.vias=[{lat:0,lon:.5}];compass.$=()=>({value:'bearing'});compass.status=t=>compass.message=t;
 assert.equal(await compass.calculate(),false);assert(compass.message.includes('sin paradas'));
 n.following=true;n.markUncertain();assert.equal(fields['nav-turn'].textContent,'Esperando GPS preciso');
 // Pin en la montaña: carretera + sendero + tramo sin camino, cada uno por separado.
 const line=(c,d)=>({geometry:{coordinates:c},distance:d,duration:60,steps:[{distance:d,maneuver:{type:'depart'}},{distance:0,maneuver:{type:'arrive'}}]});
 const A={lat:0,lon:0},Z={lat:0,lon:.05},car=line([[0,0],[.02,0]],2224),foot=line([[.02,0],[.045,0]],2780),seen=[];
 let r=await M.plan([A,Z],async(p,profile)=>{seen.push(profile);return profile==='car'?car:foot;});
 assert.equal(seen.join(),'car,foot');assert.equal(r.parts.map(p=>p.mode).join(),'car,foot');assert(Math.abs(r.gapEnd-556)<2);assert.equal(r.gapStart,0);
 assert.equal(r.steps.map(s=>s.maneuver.type).join(),'depart,trail,arrive');assert(M.hard(r));assert(M.summary(r).includes('556 m sin camino'));
 r=await M.plan([A,{lat:0,lon:.02}],async()=>car);assert(!M.hard(r));assert(!M.summary(r).includes('sin camino'));
 r=await M.plan([A,Z],async(p,profile)=>{if(profile==='foot')throw Error('x');return car;});assert.equal(r.parts.length,1);assert(r.gapEnd>3000);
 r=await M.plan([A,Z],async(p,profile)=>profile==='car'?car:line([[.02,0],[.045,0]],90000));assert.equal(r.parts.length,1);
 // El sendero no toca la carretera: ese hueco también se marca.
 r=await M.plan([A,Z],async(p,profile)=>profile==='car'?car:line([[.022,0],[.045,0]],2558));assert.equal(r.parts.map(p=>p.mode).join(),'car,gap,foot');
 assert.equal(r.steps.map(s=>s.maneuver.type).join(),'depart,cross,trail,arrive');assert.equal(r.parts[1].from,1);assert.equal(r.parts[2].from,2);assert(M.summary(r).includes('778 m sin camino'));
 await assert.rejects(M.plan([A,Z],async()=>{throw Error('sin red');}),/sin red/);
 console.log('OK: cancelled starts, unsupported compass stops and stale GPS guidance.');
})().catch(e=>{console.error(e);process.exitCode=1;});
