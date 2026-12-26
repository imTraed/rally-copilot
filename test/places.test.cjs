const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const ctx={window:{addEventListener(){}},Date};vm.createContext(ctx);
const src=f=>fs.readFileSync(path.join(__dirname,'../web',f),'utf8');
vm.runInContext(src('app.js')+src('navigation.js')+src('places.js')+'\nthis.api={PlaceMath,RallyPlaces,RallyRoute};',ctx);
const {PlaceMath:P,RallyPlaces,RallyRoute}=ctx.api;
const route=new RallyRoute('r',[{lat:0,lon:0},{lat:0,lon:.02}],[]);
assert.equal(P.detail({lat:.001,lon:.01},null,route),'0.00100, 0.01000 · a 111 m de tu ruta');
assert(P.detail({lat:.001,lon:.01},{lat:0,lon:.01},route).includes('111 m de ti'));
assert.equal(P.detail({lat:1,lon:2},null,null),'1.00000, 2.00000');
assert.equal(P.freeName([]),'Punto 1');assert.equal(P.freeName([{name:'Punto 1'},{name:'Casa'},{name:'Punto 3'}]),'Punto 2');
// Guardar, cambiar de nombre y borrar un pin.
const fields={},s=Object.create(RallyPlaces.prototype);s.$=id=>fields[id]||={value:'',textContent:''};s.render=()=>{};
let saves=0;s.nav={favorites:[],save(){saves++;},renderFavorites(){},drawMarkers(){}};s.place={lat:1,lon:2};s.saved=null;
s.toggleSaved();assert.equal(s.nav.favorites.length,1);assert.equal(s.nav.favorites[0].name,'Punto 1');
fields['place-name'].value='Mirador';s.rename();assert.equal(s.nav.favorites[0].name,'Mirador');
fields['place-name'].value=' ';s.rename();assert.equal(s.nav.favorites[0].name,'Mirador');
s.toggleSaved();assert.equal(s.nav.favorites.length,0);assert.equal(s.place.name,'Mirador');assert.equal(saves,3);
console.log('OK: pin details, names, save, rename and delete.');
