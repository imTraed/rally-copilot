const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const fields={};const el=id=>fields[id]||=( {value:'',disabled:false,textContent:'',replaceChildren(){this.value='';}} );
const ctx={Option:function(t,v){this.value=v;},fetch:null};vm.createContext(ctx);vm.runInContext(fs.readFileSync('web/race.js','utf8')+'\nthis.Panel=RallyRacePanel;',ctx);
const panel=Object.create(ctx.Panel.prototype);Object.assign(panel,{$:el,data:{url:'https://old',riders:[{bib:'56',name:'Anterior'}]},importTicket:0,stop(){this.session=null;},render(){},save(){},accept(data,prefs){this.data=data;this.prefs=prefs;}});
(async()=>{
 el('race-url').value='https://new';ctx.fetch=async()=>({headers:{get:()=> 'application/json'},ok:false,json:async()=>({error:'Sin conexión'})});
 await panel.importResults();assert.equal(panel.data,null);assert.equal(el('race-self').disabled,true);assert.match(el('race-source').textContent,/No se han cargado/);
 ctx.fetch=async()=>({headers:{get:()=> 'application/json'},ok:true,json:async()=>({url:'https://new',riders:[{bib:'56',name:'Otro piloto'}]})});
 await panel.importResults();assert.equal(panel.data.url,'https://new');assert.equal(panel.prefs.self,undefined);
 console.log('OK: un enlace nuevo no conserva pilotos antiguos ni reutiliza el dorsal como identidad.');
})().catch(e=>{console.error(e);process.exitCode=1;});
