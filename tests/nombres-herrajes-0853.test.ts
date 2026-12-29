import {Matrix4} from 'three';
import {describe,expect,it} from 'vitest';
import {box} from '../lib/demo';
import {importDocument,type Furniture,type RawDocument,type RawNode} from '../lib/model';
import {nameSuggestions,proposeOrientation} from '../lib/nameSuggestions';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {cutlistCsv,type CutlistData,type CutlistPiece} from '../sketchup_offline/ui/cutlistModel';
import {computeHardware,manualLines,matchFicha,runnerName,shapeSuggestions,sourceIds,sourceText,type HardwareCatalogItem,type HardwareRoles} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {buildObra} from '../sketchup_offline/ui/obra';
import {cutPiece} from './fixtures/hardwareFixture';

// 0.8.53 «Que no falte ninguna pieza»: nombres por la forma y los herrajes que salen de ellos. Muebles SINTÉTICOS con el
// frente hacia −Y, vertical Z, en mm; las piezas llegan sin nombre («Componente#N») y se compara con el nombre de taller.
type V=[number,number,number];
type Board={real:string;size:V;at:V};
type Part=Board|{group:Board[]};
const p=(real:string,size:V,at:V):Board=>({real,size,at});
const move=(parts:Board[],x:number,y=0,z=0):Board[]=>parts.map(b=>({...b,at:[b.at[0]+x,b.at[1]+y,b.at[2]+z]}));
/** Cuerpo de W × D × H apoyado en z: laterales, piso, fondo de 3 y, si se pide, tapa. */
const body=(W:number,D:number,H:number,z=0,lid=true):Board[]=>[p('Lateral',[18,D,H],[0,0,z]),p('Lateral',[18,D,H],[W-18,0,z]),p('Piso',[W-36,D,18],[18,0,z]),p('Fondo',[W,3,H],[0,D,z]),...(lid?[p('Tapa',[W-36,D,18],[18,0,z+H-18])]:[])];
/** Un cajón: frente de w × h en (x, z) y su caja de L de largo, a `gap` del cuerpo. */
const drawer=(x:number,w:number,z:number,h:number,{L=450,y=0,gap=14,side=h-60,inner=false}={}):Board[]=>[p('Frente cajón',[w,18,h],[x,y-18,z]),
 p('Lateral cajón',[15,L,side],[x+16+gap,y,z+30]),p('Lateral cajón',[15,L,side],[x+w-31-gap,y,z+30]),p('Trasera cajón',[w-62-2*gap,15,side],[x+31+gap,y+L-15,z+30]),
 ...(inner?[p('Delantera cajón',[w-62-2*gap,15,side],[x+31+gap,y,z+30])]:[]),p('Fondo cajón',[w-32-2*gap,L,3],[x+16+gap,y,z+27])];
function build(name:string,parts:Part[],named=false,transform=new Matrix4()){
 const real=new Map<string,string>();let count=0;
 const node=(b:Board,parent:string):RawNode=>{const id=`${parent}/${++count}`;real.set(id,b.real);
  return {id,name:named?b.real:`Componente#${count}`,kind:'component',definition:`d${count}`,transform:new Matrix4().makeTranslation(...b.at).toArray(),mesh:box(...b.size),children:[]};};
 const children=parts.map((part):RawNode=>{if(!('group' in part))return node(part,'1');const id=`1/${++count}`;return {id,name:'Grupo#1',kind:'group',transform:new Matrix4().toArray(),children:part.group.map(b=>node(b,id))};});
 const raw:RawDocument={version:1,units:'mm',name:'SINTÉTICO',furniture:[{id:'1',name,kind:'group',transform:transform.toArray(),children}]};
 const bare=importDocument(raw,'sketchup-ruby').furniture[0],reference=proposeOrientation(bare).orientation;
 const f:Furniture={...bare,naming:{moduleCode:'',bases:[],reference}};
 return {f,real};
}
const rows=(f:Furniture,nameOf:(id:string)=>string):CutlistPiece[]=>f.pieces.map(q=>cutPiece([q.id],{name:nameOf(q.id),furnitureId:f.id,furnitureName:f.name,lengthMm:q.dimensions[0],widthMm:q.dimensions[1],thicknessMm:q.dimensions[2]}));
const proposed=(f:Furniture)=>new Map(nameSuggestions(f,f.naming!.reference!,true).flatMap(s=>s.ids.map(id=>[id,s.base] as const)));
/** Aceptar todo lo propuesto → herrajes: [bisagras, pares, tiradores]. */
function accepted(f:Furniture,roles:HardwareRoles={},names=proposed(f)){
 const {lines}=computeHardware({pieces:rows(f,id=>names.get(id)!)},[f],[],roles),sum=(kind:string)=>lines.filter(l=>l.kind===kind).reduce((n,l)=>n+l.quantity,0);
 return [sum('hinge'),sum('runner'),sum('handle')];
}
/** Lo que se propone distinto del nombre de taller, sin contar los travesaños (Listón o Tapa, no llevan herrajes). */
const wrong=({f,real}:ReturnType<typeof build>)=>{const names=proposed(f);return f.pieces.filter(q=>real.get(q.id)!=='Travesaño'&&names.get(q.id)!==real.get(q.id)).map(q=>`${real.get(q.id)} → ${names.get(q.id)}`);};

const BAJO:Part[]=[...body(1200,560,720,100,false),p('Divisor',[18,560,702],[591,0,118]),p('Travesaño',[1164,100,18],[18,0,802]),p('Travesaño',[1164,100,18],[18,460,802]),p('Estante',[570,500,18],[19,40,450]),
 p('Puerta',[296,18,716],[2,-18,102]),p('Puerta',[296,18,716],[301,-18,102]),...[582,342,102].map(z=>({group:drawer(601,597,z,236)})),p('Zócalo',[1200,18,100],[0,50,0])];
const CACEROLERO:Part[]=[...body(800,560,720,100,false),p('Travesaño',[764,100,18],[18,0,802]),p('Travesaño',[764,100,18],[18,460,802]),{group:drawer(2,796,462,356,{L:500})},{group:drawer(2,796,102,356,{L:500})}];
const VANITORY:Part[]=[...body(800,450,500,300),{group:drawer(2,796,552,246,{L:400})},{group:drawer(2,796,302,246,{L:400})}];
const TORRE:Part[]=[...body(600,580,2100,100),p('Estante',[564,560,18],[18,0,800]),p('Estante',[564,560,18],[18,0,1400]),p('Puerta',[596,18,696],[2,-18,102]),p('Puerta',[596,18,796],[2,-18,1402])];
const PLACARD:Part[]=[p('Lateral',[18,600,2400],[0,0,0]),p('Lateral',[18,600,2400],[1782,0,0]),p('Piso',[1764,600,18],[18,0,80]),p('Tapa',[1764,600,18],[18,0,2382]),p('Fondo',[1800,3,2400],[0,600,0]),p('Divisor',[18,500,2284],[891,100,98]),
 p('Puerta corrediza',[910,18,2270],[20,5,105]),p('Puerta corrediza',[910,18,2270],[870,45,105])];
const MESA:Part[]=[...body(450,300,500),...[335,170,5].map(z=>p('Frente cajón',[446,18,160],[2,-18,z]))];
const ALACENA:Part[]=[...body(800,320,720),p('Estante',[762,300,18],[19,10,350]),p('Puerta',[396,18,716],[2,-18,2]),p('Puerta',[396,18,716],[402,-18,2])];

describe('0.8.53 · aceptar todos los nombres propuestos da los herrajes contados a mano',()=>{
 const cases:[string,Part[],number[]][]=[['Bajo mesada',BAJO,[4,3,5]],['Cacerolero',CACEROLERO,[0,2,2]],['Vanitory',VANITORY,[0,2,2]],['Torre de horno',TORRE,[4,0,2]],['Placard corredizo',PLACARD,[0,0,2]],['Mesa de luz',MESA,[0,3,3]],['Alacena',ALACENA,[4,0,2]]];
 for(const [name,parts,expected] of cases)it(name,()=>{
  const model=build(name,parts);
  expect(wrong(model)).toEqual([]);
  expect(accepted(model.f)).toEqual(expected);
  // Lo mismo con el mueble espejado y girado en planta.
  expect(accepted(build(name,parts,false,new Matrix4().makeRotationZ(1.1).multiply(new Matrix4().makeScale(-1,1,1))).f)).toEqual(expected);
  // Lo que toca puertas y cajones siempre queda para revisar, con su motivo.
  for(const s of nameSuggestions(model.f,model.f.naming!.reference!,true).filter(s=>/puerta|cajón/i.test(s.base)))expect(s).toMatchObject({confidence:'review',reason:expect.stringMatching(/.{20,}/)});
 });
 it('los seis muebles del informe: 8 bisagras, 10 pares y 16 tiradores',()=>{
  const all=[BAJO,CACEROLERO,PLACARD,TORRE,VANITORY,MESA].map((parts,i)=>accepted(build(`M${i}`,parts).f));
  expect(all.reduce((a,b)=>a.map((n,i)=>n+b[i]))).toEqual([8,10,16]);
 });
 it('«Sugeridos por la forma» suma lo mismo, y una hoja corrediza elegida como puerta no lleva bisagras',()=>{
  const total=[BAJO,CACEROLERO,PLACARD,TORRE,VANITORY,MESA].map((parts,i)=>{
   const {f}=build(`M${i}`,parts),pieces=rows(f,()=>'Tablero'),{suggestions}=shapeSuggestions([f],pieces);
   if(parts===PLACARD)expect(suggestions.map(s=>[s.role,s.sliding])).toEqual([['door',true],['door',true]]);
   return accepted(f,Object.fromEntries(suggestions.flatMap(s=>s.ids.map(id=>[id,s.role]))),new Map(pieces.map(row=>[row.id,row.name])));
  }).reduce((a,b)=>a.map((n,i)=>n+b[i]));
  expect(total).toEqual([8,10,16]);
 });
});

describe('0.8.53 · cajones por lo que tienen detrás',()=>{
 const inside=(parts:Part[])=>wrong(build('Mueble',parts));
 it('sin agrupar, con delantera de caja, con el frente suelto o en dos columnas sin divisor',()=>{
  expect(inside([...body(800,560,720),...drawer(2,796,2,356),...drawer(2,796,362,356)])).toEqual([]);
  expect(inside([...body(600,560,720),{group:drawer(2,596,20,340,{inner:true})},{group:drawer(2,596,370,340,{inner:true})}])).toEqual([]);
  const [front,...rest]=drawer(2,596,2,356),[other,...box2]=drawer(2,596,362,356);
  expect(inside([...body(600,560,720),front,other,{group:rest},{group:box2}])).toEqual([]);
  expect(inside([...body(1200,560,720),...[2,602].flatMap(x=>[20,370].flatMap(z=>drawer(x,596,z,340)))])).toEqual([]);
 });
 it('una puerta delante de cajones interiores sigue siendo puerta',()=>{
  expect(inside([...body(600,560,720),p('Puerta',[596,18,716],[2,-18,2]),...drawer(18,564,20,200,{y:60,gap:0}),...drawer(18,564,240,200,{y:60,gap:0})])).toEqual([]);
  expect(inside([...body(600,560,720),p('Puerta',[596,18,716],[2,-18,2]),...drawer(18,564,20,340,{y:18,gap:0})])).toEqual([]);
 });
 it('un módulo anidado con puertas no es un cajón',()=>{
  const doors=[p('Puerta',[396,18,716],[2,-18,2]),p('Puerta',[396,18,716],[402,-18,2])];
  expect(accepted(build('Bajo y alacena',[{group:[...body(800,560,720,0,false),...doors]},{group:move([...body(800,320,720),...doors],0,0,1400)}]).f)).toEqual([8,0,4]);
 });
 it('un mueble que ya salía bien sigue igual: puertas de abrir, rebatibles y cajonera angosta',()=>{
  expect(inside([...body(1800,600,2400),...[0,1,2,3].map(i=>p('Puerta',[446,18,2396],[2+i*450,-18,2]))])).toEqual([]);
  expect(inside([...body(900,320,720),p('Puerta',[896,18,356],[2,-18,2]),p('Puerta',[896,18,356],[2,-18,362])])).toEqual([]);
  expect(inside([...body(200,560,720),...[2,242,482].map(z=>p('Frente cajón',[196,18,236],[2,-18,z]))])).toEqual([]);
 });
 it('sin caja a la vista no inventa certeza: propone y dice por qué hay que revisar',()=>{
  const {f,real}=build('Cajonera',[...body(600,560,720),p('Frente cajón',[596,18,236],[2,-18,2])]),s=nameSuggestions(f,f.naming!.reference!,true).find(row=>real.get(row.ids[0])==='Frente cajón')!;
  expect(s).toMatchObject({base:'Frente cajón',confidence:'review'});expect(s.reason).toContain('no se ve la caja del cajón');
 });
});

describe('0.8.53 · corregir un nombre no contagia mal',()=>{
 const correct=({f,real}:ReturnType<typeof build>,from:string,base:string)=>{
  const target=f.pieces.find(q=>real.get(q.id)===from)!,was=nameSuggestions(f,f.naming!.reference!,true).find(s=>s.ids.includes(target.id))!;
  const g={...f,naming:{...f.naming!,reviews:[{id:target.id,proposed:was.proposed!,base}]}};
  const names=proposed(g);return (name:string)=>[...new Set(g.pieces.filter(q=>real.get(q.id)===name).map(q=>names.get(q.id)))];
 };
 it('una trasera corregida vale para las otras traseras y no para los frentes',()=>{
  for(const base of ['Fondo cajón','Trasera cajón']){const after=correct(build('Bajo',BAJO),'Trasera cajón',base);expect(after('Trasera cajón')).toEqual([base]);expect(after('Frente cajón')).toEqual(['Frente cajón']);}
 });
 it('con la corrección guardada por 0.8.52 (la trasera era «Frente cajón») los frentes no cambian y la pieza conserva su nombre',()=>{
  const {f,real}=build('Bajo',BAJO),back=f.pieces.find(q=>real.get(q.id)==='Trasera cajón')!;
  const names=proposed({...f,naming:{...f.naming!,reviews:[{id:back.id,proposed:'Frente cajón',base:'Fondo cajón'}]}});
  expect(names.get(back.id)).toBe('Fondo cajón');
  expect(f.pieces.filter(q=>real.get(q.id)==='Frente cajón').map(q=>names.get(q.id))).toEqual(['Frente cajón','Frente cajón','Frente cajón']);
  // Una propuesta equivocada que se aceptó sin tocar no se arrastra.
  expect(proposed({...f,naming:{...f.naming!,reviews:[{id:back.id,proposed:'Frente cajón',base:'Frente cajón'}]}}).get(back.id)).toBe('Trasera cajón');
 });
 it('una puerta corregida no toca frentes de otra medida; dos frentes iguales sí aprenden',()=>{
  // Sin cajas dibujadas: dos frentes de 196 y una puerta baja de 296 de alto, que se propone como frente.
  const torre=build('Torre',[...body(600,580,2100),p('Frente cajón',[596,18,196],[2,-18,2]),p('Frente cajón',[596,18,196],[2,-18,202]),p('Puerta',[596,18,296],[2,-18,1002])]);
  const after=correct(torre,'Puerta','Puerta');expect(after('Puerta')).toEqual(['Puerta']);expect(after('Frente cajón')).toEqual(['Frente cajón']);
  expect(correct(torre,'Frente cajón','Puerta')('Frente cajón')).toEqual(['Puerta']);
  expect(correct(torre,'Frente cajón','Fte')('Puerta')).toEqual(['Fte']);
 });
 it('un estante corregido a «Piso» no cambia los otros estantes; «Est» sí',()=>{
  const model=build('Biblioteca',[...body(800,300,1800),...[500,900,1300].map(z=>p('Estante',[764,280,18],[18,0,z]))]);
  expect(correct(model,'Estante','Piso')('Estante')).toEqual(['Piso','Estante']);
  expect(correct(model,'Estante','Est')('Estante')).toEqual(['Est']);
 });
});

const ficha=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});
describe('0.8.53 · fichas de herraje',()=>{
 it('un tornillo, una base o una plantilla no reemplazan a la bisagra ni al tirador: falta la ficha',()=>{
  const none={ficha:null,warning:'Sin ficha en la biblioteca'};
  for(const name of ['Tornillo para bisagra 3,5 x 16','Tornillos bisagra','Base para bisagra codo 0','Base bisagra clip','Placa de montaje para bisagra','Tapa bisagra'])expect([name,matchFicha([ficha('x',name,{favorite:true})],'hinge',null)]).toEqual([name,none]);
  for(const name of ['Tornillo para tirador 4x25','Tornillo manija','Plantilla para tirador'])expect([name,matchFicha([ficha('x',name)],'handle',null)]).toEqual([name,none]);
 });
 it('con la bisagra, su base y su tornillo cargados queda la bisagra, sin ambigüedad',()=>{
  expect(matchFicha([ficha('h','Bisagra codo 0 con base y tornillos'),ficha('b','Base para bisagra'),ficha('t','Tornillo para bisagra')],'hinge',null)).toEqual({ficha:{id:'h',name:'Bisagra codo 0 con base y tornillos',sku:'H'},warning:null});
  expect(matchFicha([ficha('p','Perfil tirador'),ficha('t','Tornillo para tirador')],'handle',null).ficha?.id).toBe('p');
  expect(matchFicha([ficha('v','Bisagra para puerta de vidrio')],'hinge',null).ficha?.id).toBe('v');
 });
 it('«Guía telescópica», «Riel telescópico» y variantes son correderas, por par; otras guías no',()=>{
  const yes=['Guía telescópica 450 mm','Guías telescópicas 450','Riel telescópico 450','Par de guías telescópicas 45 cm','Guía lateral telescópica 450','GUÍA TELESCÓPICA','Guía para cajón 400','Rieles de cajón 400','Guía p/ cajón'];
  const no=['Guía de corte','Guía','Guía inferior placard','Guía para puerta corrediza','Riel telescópico para puerta','Riel de aluminio','Riel cortina telescópico','Barral telescópico','Tornillo para guía telescópica','Tope guía de cajón','Guía de perforación','Guía telescópica para mesa','Pata telescópica'];
  for(const name of yes)expect([name,runnerName(name)]).toEqual([name,true]);
  for(const name of no)expect([name,runnerName(name)]).toEqual([name,false]);
  expect(matchFicha([ficha('g','Guía telescópica 450 mm'),ficha('t','Tornillo para guía telescópica 450')],'runner',450).ficha?.id).toBe('g');
  expect(manualLines([{id:'m',name:'Riel telescópico 450',quantity:3}])).toMatchObject([{quantity:3,unit:'par'}]);
 });
});

describe('0.8.53 · mueble poco profundo',()=>{
 it('el par va en Herrajes, CSV, paquete de obra y hoja A4, sin SKU ni largo y con el motivo',()=>{
  const {f,real}=build('Mesa de luz',MESA,true),pieces=rows(f,id=>real.get(id)!),catalog=[ficha('c','Corredera telescópica 300 mm'),ficha('t','Tirador')],name='Par de correderas telescópicas (largo a definir: no entra la de 300 mm)';
  const {lines,notes}=computeHardware({pieces},[f],catalog),line=lines.find(l=>l.kind==='runner')!;
  expect(line).toMatchObject({name,quantity:3,unit:'par',lengthMm:null,ficha:null,warning:'Sin largo de corredera'});
  expect(notes).toEqual(['Mesa de luz: 321 mm de profundidad no alcanzan para una corredera de 300 mm.']);
  const csv=cutlistCsv([],[],lines).trim().split('\r\n').slice(1).map(row=>row.split(';')).filter(row=>row[1]===name);
  expect(csv.map(row=>[row[4],row[7],row[8],row[12],row[14],row[15]])).toEqual(Array.from({length:3},()=>[`${name} – Frente cajón`,'1','','Sin largo de corredera','','par']));
  const data:CutlistData={schema:1,complete:true,readOnly:true,modelName:'SINTÉTICO',unit:'mm',furniture:[{id:'1',name:'Mesa de luz'}],sections:[],edgeSections:[],pieces};
  const obra=buildObra({version:'0.8.53',exportedAt:'2026-12-24T12:00:00.000Z',data,furniture:[f],catalog});
  expect(obra.muebles[0].herrajes?.[0]).toMatchObject({nombre:name,sku:null,cantidad:3,unidad:'par',largo:null});
  expect(furnitureHardware(f,{catalog})[0]).toEqual({name,quantity:3,unit:'par',manual:false});
  expect(planFurniture(f,pieces).placements).toEqual([]);
 });
});

describe('0.8.53 · puerta hecha de varias piezas',()=>{
 // Puerta de marco y panel de 446 × H: largueros de 60, travesaños entre ellos y panel de 6 al medio.
 const framed=(x:number,H=716,z=2):Board[]=>[p('Puerta larguero izq',[60,18,H],[x,-18,z]),p('Puerta larguero der',[60,18,H],[x+386,-18,z]),p('Puerta travesaño sup',[326,18,60],[x+60,-18,z+H-60]),p('Puerta travesaño inf',[326,18,60],[x+60,-18,z]),p('Puerta panel',[326,6,H-120],[x+60,-12,z+60])];
 const count=(parts:Part[],roles:HardwareRoles={},W=900,H=720)=>{const {f,real}=build('Alacena',[...body(W,320,H),...parts],true),pieces=rows(f,id=>real.get(id)!);return {f,pieces,...computeHardware({pieces},[f],[],roles)};};
 const totals=(lines:{kind:string;quantity:number}[])=>['hinge','handle'].map(kind=>lines.filter(l=>l.kind===kind).reduce((n,l)=>n+l.quantity,0));
 it('una sola puerta: 2 bisagras y 1 tirador, con su nombre y sus piezas',()=>{
  const {lines,notes,f,pieces}=count(framed(2),{},450);
  expect(totals(lines)).toEqual([2,1]);expect(notes).toEqual([]);
  expect(lines[0].sources.map(sourceText)).toEqual(['Puerta de 5 piezas: 2 c/u']);expect(sourceIds(lines[0].sources[0])).toHaveLength(5);
  const plan=planFurniture(f,pieces);
  expect(plan.doors).toMatchObject([{name:'Puerta de 5 piezas',hinges:2}]);
  expect(plan.placements.map(q=>q.matrix.slice(12,15))).toEqual([[2,0,112],[2,0,608]]);
 });
 it('el alto es el de la puerta entera, también si travesaños y largueros van al revés',()=>{
  expect(totals(count(framed(2,1700),{},450,1704).lines)).toEqual([4,1]);
  const rails:Board[]=[p('Puerta travesaño sup',[446,18,60],[2,-18,860]),p('Puerta travesaño inf',[446,18,60],[2,-18,2]),p('Puerta larguero izq',[60,18,798],[2,-18,62]),p('Puerta larguero der',[60,18,798],[388,-18,62]),p('Puerta vidrio',[326,4,798],[62,-10,62])];
  expect(totals(count(rails,{},450,922).lines)).toEqual([3,1]);
 });
 it('dos puertas vecinas siguen siendo dos, aun dibujadas sin luz entre ellas o una sobre otra',()=>{
  for(const step of [450,446])expect([step,totals(count([...framed(2),...framed(2+step)]).lines)]).toEqual([step,[4,2]]);
  expect(totals(count([...framed(2,716,2),...framed(2,716,718)],{},450,1436).lines)).toEqual([4,2]);
  for(const name of ['Puerta','Puerta vidrio','Puerta panel'])expect(totals(count([p(name,[446,18,716],[2,-18,2]),p(name,[446,18,716],[448,-18,2])]).lines)).toEqual([4,2]);
 });
 // Los travesaños tapan la punta de los largueros; `mixed`: el de arriba los tapa y el de abajo va entre ellos.
 const capped=(x:number,H=716,z=2,mixed=false):Board[]=>{const low=mixed?0:60;return [p('Puerta travesaño sup',[446,18,60],[x,-18,z+H-60]),p('Puerta travesaño inf',mixed?[326,18,60]:[446,18,60],[mixed?x+60:x,-18,z]),p('Puerta larguero izq',[60,18,H-60-low],[x,-18,z+low]),p('Puerta larguero der',[60,18,H-60-low],[x+386,-18,z+low]),p('Puerta panel',[326,6,H-120],[x+60,-12,z+60])];};
 it('dos puertas vecinas con encuentros distintos siguen siendo dos, al lado o una sobre otra',()=>{
  const makes={framed,capped,mixed:(x:number,H?:number,z?:number)=>capped(x,H,z,true)};
  for(const make of Object.values(makes))expect(totals(count(make(2),{},450).lines)).toEqual([2,1]);
  for(const [a,first] of Object.entries(makes))for(const [b,second] of Object.entries(makes))for(const gap of [0,2]){
   expect([a,b,gap,'al lado',totals(count([...first(2),...second(448+gap)]).lines)]).toEqual([a,b,gap,'al lado',[4,2]]);
   expect([a,b,gap,'más alta',totals(count([...first(2,716),...second(448+gap,500)]).lines)]).toEqual([a,b,gap,'más alta',[4,2]]);
   expect([a,b,gap,'encima',totals(count([...first(2),...second(2,716,718+gap)],{},450,1438).lines)]).toEqual([a,b,gap,'encima',[4,2]]);
  }
  // Dos abajo y una ancha arriba: el travesaño ancho pasa por encima de los largueros de las otras.
  const wide=[p('Puerta larguero izq',[60,18,400],[2,-18,720]),p('Puerta larguero der',[60,18,400],[836,-18,720]),p('Puerta travesaño sup',[774,18,60],[62,-18,1060]),p('Puerta travesaño inf',[774,18,60],[62,-18,720]),p('Puerta panel',[774,6,280],[62,-12,780])];
  expect(totals(count([...framed(2),...framed(450),...wide],{},900,1122).lines)).toEqual([6,3]);
 });
 it('una puerta de vidrio sin marco al lado de una con marco es otra puerta',()=>{
  const glass=(x:number,z=2)=>p('Puerta vidrio',[446,6,716],[x,-12,z]);
  for(const make of [framed,capped]){
   expect(totals(count([...make(2),glass(450)]).lines)).toEqual([4,2]);expect(totals(count([glass(2),...make(450)]).lines)).toEqual([4,2]);
   expect(totals(count([...make(2),glass(450),...make(898)],{},1346).lines)).toEqual([6,3]);
   expect(totals(count([...make(2),glass(2,720)],{},450,1438).lines)).toEqual([4,2]);
  }
 });
 it('molduras sobre la hoja y dos placas pegadas son una puerta; dos hojas corredizas, dos',()=>{
  expect(totals(count([p('Puerta',[446,18,716],[2,-18,2]),p('Puerta moldura izq',[40,9,716],[2,-27,2]),p('Puerta moldura sup',[446,9,40],[2,-27,678])],{},450).lines)).toEqual([2,1]);
  expect(totals(count([p('Puerta',[446,18,716],[2,-18,2]),p('Puerta',[446,18,716],[2,-36,2])],{},450).lines)).toEqual([2,1]);
  expect(totals(count([p('Puerta izq',[446,18,716],[2,-18,2]),p('Puerta der',[446,18,716],[22,-18,2])],{},490).lines)).toEqual([4,2]);
  expect(totals(count([p('Puerta corrediza vidrio',[460,6,680],[18,5,20]),p('Puerta corrediza vidrio',[460,6,680],[422,14,20])]).lines)).toEqual([0,2]);
 });
 it('sacar la puerta saca todas sus piezas; con una sola que quede sigue contando entera',()=>{
  const {lines}=count(framed(2),{},450),ids=sourceIds(lines[0].sources[0]);
  expect(count(framed(2),Object.fromEntries(ids.map(id=>[id,'none'])),450).lines).toEqual([]);
  expect(totals(count(framed(2,1700),Object.fromEntries(ids.slice(0,4).map(id=>[id,'none'])),450,1704).lines)).toEqual([4,1]);
 });
});
