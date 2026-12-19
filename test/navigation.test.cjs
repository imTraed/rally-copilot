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
n.updatePosition(0,.01,0,false);assert.equal(fields['nav-turn'].textContent,'Fin de la vía cartografiada');assert.strictEqual(n.app.route,official);
n.destination={lat:0,lon:.01,name:'Llegada'};n.updatePosition(0,.01,0,false);assert.equal(fields['nav-turn'].textContent,'Llegaste al destino');
n.updatePosition(.002,.005,20,false);assert.equal(fields['nav-turn'].textContent,'Fuera del recorrido calculado');
n.result={bearing:true};n.updatePosition(0,.005,0,false);assert(fields['nav-detail'].textContent.includes('en línea recta'));
console.log('OK: coordinates, instructions, GPX escaping, road-end handling, deviation, compass and rally preservation.');
// Pending starts cannot take over after switching back to rally/simulation.
(async()=>{
 const pending=Object.create(RallyNavigation.prototype);pending.startEpoch=0;pending.app={simulating:false};pending.result=null;pending.status=()=>{};
 let finish;pending.calculate=()=>new Promise(resolve=>finish=resolve);
 const run=pending.start();pending.startEpoch++;pending.app.simulating=true;finish(true);await run;assert(!pending.active);
 const compass=Object.create(RallyNavigation.prototype);compass.origin={lat:0,lon:0};compass.destination={lat:0,lon:1};compass.vias=[{lat:0,lon:.5}];compass.$=()=>({value:'bearing'});compass.status=t=>compass.message=t;
 assert.equal(await compass.calculate(),false);assert(compass.message.includes('sin paradas'));
 n.following=true;n.markUncertain();assert.equal(fields['nav-turn'].textContent,'Esperando GPS preciso');
 console.log('OK: cancelled starts, unsupported compass stops and stale GPS guidance.');
})().catch(e=>{console.error(e);process.exitCode=1;});
