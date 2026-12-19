const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const ctx={window:{addEventListener(){}},performance:{now:()=>1000}};vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8')+fs.readFileSync(path.join(__dirname,'../web/race.js'),'utf8')+'\nthis.api={RaceMath,RaceTrack,RallyRoute,RallyRacePanel};',ctx);
const {RaceMath:M,RaceTrack,RallyRoute,RallyRacePanel}=ctx.api;
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../web/race-example.json'),'utf8'));
for(const [n,pos,gap] of [[1,5,874],[2,7,69330],[3,4,59521]]){
 const b=M.standings(data,'56',n,'category');assert.equal(b.self.position,pos);
 assert.equal(b.self.accumulated-M.target(b,'next').accumulated,gap);
}
const b=M.standings(data,'56',2,'category'), kevin=b.rows.find(r=>r.bib==='23');
assert.equal(b.self.accumulated-kevin.accumulated,74234);
assert.equal(M.objective(b.self,kevin,kevin.stages[2]),1522870);
assert.equal(M.parseTime('25:22.871'),1522871);assert.equal(M.parseTime('25:99'),null);
const straight=new RallyRoute('Straight',[{lat:0,lon:0},{lat:0,lon:.001},{lat:0,lon:.002}],[]);
const bend=new RallyRoute('Bend',[{lat:0,lon:0},{lat:0,lon:.001},{lat:.001,lon:.001}],[]);
assert(new RaceTrack(bend).effort[2]>new RaceTrack(straight).effort[2]);
assert(M.pace(10000,100,1000,120000).good);
assert(!M.pace(20000,100,1000,120000).good);
assert(M.pace(130000,100,1000,120000).expired);
// Automatic target follows projected placement without rewriting official standings.
const p=Object.create(RallyRacePanel.prototype);
p.data={stages:['Prime 1','Prime 2'],riders:Array.from({length:6},(_,i)=>({bib:String(i+1),category:'Q',stages:[10000+i*1000,100000],total:110000+i*1000}))};
const fields={'race-stage':'1','race-self':'6','race-scope':'category','race-target':'next','race-reference':'official'};
p.$=id=>({value:fields[id]});p.app={simulating:true,simElapsedSec:50,isOffRoute:false};p.lastFix=1000;p.lastAlong=500;p.track={between:(a,b)=>b-a};p.session={start:0,end:1000,clock:0,sim:true,finished:null};
let c=p.context();assert.equal(c.board.self.position,6);assert.equal(c.projected,6);assert.equal(c.target.position,5);
p.app.simElapsedSec=48.25;c=p.context();assert.equal(c.projected,3);assert.equal(c.target.position,2);assert.equal(c.board.self.position,6);
p.app.simElapsedSec=45;c=p.context();assert.equal(c.projected,1);assert.equal(c.target.position,1);
console.log('OK: official ranks 5/7/4, gaps, target time, curve weighting, pace and automatic target advancement.');
// Unconfigured simulator starts a clearly labelled rehearsal, then resumes it.
p.session=null;p.app.route=straight;p.app.simElapsedSec=0;p.track=null;
p.message=()=>{};p.render=()=>{};p.effortFor=()=>null;
p.beginSimulation();assert.equal(p.demo,true);assert.equal(p.session.start,0);assert.equal(p.session.end,straight.totalM);
p.app.simElapsedSec=12;const session=p.session;p.beginSimulation();assert.strictEqual(p.session,session);assert.equal(p.app.simElapsedSec,12);
console.log('OK: automatic rehearsal and simulation resume preserve race progress.');
// Timing tower stays within four rows and includes the user at either edge.
for (const bib of ['1','3','6']) {
 const all=p.data.riders.map((r,i)=>({...r,position:i+1}));
 const nearby=M.nearby(all,bib);
 assert(nearby.length<=4);assert(nearby.some(r=>r.bib===bib));
 assert(nearby.every((r,i)=>!i || r.position>nearby[i-1].position));
}
console.log('OK: timing tower includes the driver, stays ordered and has at most four rows.');
// A slow P5 never targets P6 or P13; a better goal cannot retreat mid-prime.
p.demo=false;p.data=data;fields['race-self']='56';fields['race-stage']='1';
p.track={between:(a,b)=>b-a};p.lastAlong=500;p.lastFix=1000;p.app.simElapsedSec=2000;
p.session={start:0,end:1000,clock:0,sim:true,finished:null};
c=p.context();assert.equal(c.board.self.position,5);assert.equal(c.target.position,4);
p.app.simElapsedSec=1;c=p.context();assert.equal(c.target.position,1);
p.app.simElapsedSec=2000;c=p.context();assert.equal(c.target.position,1);
fields['race-self']='119';p.session={start:0,end:1000,clock:0,sim:true,finished:null};
c=p.context();assert.equal(c.board.self.position,1);assert(c.target && c.target.bib!=='119');
console.log('OK: slow P5 targets P4, goals only improve, and the leader defends first.');
// The tower compares remaining required average with observed stage progress.
const own={bib:'56',position:5,accumulated:20000};
const ahead={bib:'23',position:4,accumulated:10000};
const follower={bib:'7',position:6,accumulated:30000};
const observed={valid:true,elapsed:60000,travelled:1000,distance:2000};
let tower=M.towerPace(own,ahead,120001,observed);
assert.equal(tower.text,'+12,0 km/h');assert.equal(tower.requiredKmh,72);assert.equal(tower.increaseKmh,12);
assert.equal(M.towerPace(own,own,null,observed).text,'60,0 km/h');
assert.equal(M.towerPace(own,follower,150001,observed).text,'Mantén');
assert(M.towerPace(own,follower,150001,observed).title.includes('conservar tu ventaja'));
assert.equal(M.towerPace(own,ahead,null,observed).text,'Sin datos');
assert.equal(M.towerPace(own,ahead,50000,observed).text,'Sin margen');
assert.equal(M.towerPace(own,ahead,120001,{valid:false,reason:'GPS antiguo'}).text,'Sin datos');
assert.equal(M.requiredIncrease(1000,10,2000,120000),null);
assert.equal(M.requiredIncrease(60000,2000,2000,120000),null);
// Stopping increases the required catch-up average; it is not replaced by the speed slider.
const stopped=M.towerPace(own,ahead,120001,{...observed,elapsed:90000});
assert.equal(stopped.requiredKmh,180);assert.equal(stopped.increaseKmh,140);
p.app.simulating=true;p.app.simElapsedSec=60;p.app.currentSpeed=150;p.app.isOffRoute=false;
p.lastAlong=1000;p.lastFix=1000;p.session={start:0,end:2000,clock:0,sim:true,finished:null};
assert.equal(p.observedPace().valid,true);
assert.equal(M.towerPace(own,own,null,p.observedPace()).text,'60,0 km/h');
p.lastFix=-10000;assert.equal(p.observedPace().valid,false);
p.lastFix=1000;p.app.isOffRoute=true;assert.equal(p.observedPace().valid,false);
p.app.isOffRoute=false;p.app.simulating=false;assert.equal(p.observedPace().valid,false);
p.app.simulating=true;p.session.finished=60000;assert.equal(p.observedPace().valid,false);
p.session=null;assert.equal(p.observedPace().valid,false);
// A single manual time belongs only to its selected rival, not every tower row.
fields['race-self']='56';fields['race-reference']='forecast';fields['race-forecast']='25:00';
c=p.context();assert(Number.isFinite(c.references.get(c.target.bib)));
assert([...c.references].every(([bib,ref])=>bib===c.target.bib || ref===null));
console.log('OK: km/h tower uses observed pace, never invents missing references, and suppresses paused/stale/off-route estimates.');
// Automatic recovery uses measured initial pace, published gaps and remaining GPX.
fields['race-stage']='1';fields['race-reference']='track';fields['race-target']='next';
p.app.route={totalM:10000};p.app.simulating=true;p.app.simElapsedSec=0;p.app.isOffRoute=false;
p.session=null;p.lastAlong=0;p.lastFix=1000;
p.startAutomatic(0);assert.equal(p.session.automatic,true);
p.app.simElapsedSec=60;p.lastAlong=1000;
let autoSample=p.observedPace();assert.equal(autoSample.valid,true);
p.session.baselineMs=autoSample.elapsed*autoSample.distance/autoSample.travelled;
let autoContext=p.context();assert.equal(autoContext.estimated,true);assert.equal(autoContext.references.get(autoContext.target.bib),600000);
assert.equal(autoContext.projected,null);
assert.equal(M.towerPace(autoContext.board.self,autoContext.target,600000,autoSample).text.startsWith('+'),true);
p.app.isOffRoute=true;assert.equal(p.observedPace().valid,false);
console.log('OK: automatic recovery starts without stage ranges, uses measured pace and does not invent live standings.');
