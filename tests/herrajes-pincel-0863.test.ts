import {readFileSync,writeFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {bounds,type Furniture} from '../lib/model';
import {computeHardware,type HardwareRoles,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import type {HardwareStatus} from '../sketchup_offline/ui/hardwareState';
import {cutPiece,project} from './fixtures/hardwareFixture';
import {alacena,bajo,board,furnitureOf,place,placard} from './fixtures/armadoFixture';
import {CASES,cajon} from './fixtures/cajonesFixture';
import {RAIL_CASES,placardRieles} from './fixtures/rielesFixture';

// bridge.ts se registra en window al importarse: acá alcanza con un objeto vacío.
vi.hoisted(()=>{(globalThis as {window?:unknown}).window??={};});
const {hasHardware,pieceHasRole,placedIn,validRoles}=await import('../sketchup_offline/ui/hardwareState');

// 0.8.63 · La herramienta Herrajes calcula en Ruby (hardware_plan.rb) lo mismo que la ventana (hardwarePlacement.ts).
// Los muebles SINTÉTICOS y lo que da la ventana quedan en un JSON; sketchup_offline/test/hardware_plan_test.rb los lee y
// compara. Si cambia una regla: FIXTURE=1 npx vitest run tests/herrajes-pincel-0863.test.ts lo escribe de nuevo.
const FILE='tests/fixtures/herrajes-pincel-0863.json';
const reference={upAxis:2 as const,frontAxis:1 as const,frontSign:-1 as const,confirmed:true};
const confirmed=(f:Furniture):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference}});
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
const cajonera=(transform=place.recto)=>furnitureOf('CA','Cajonera',[
  board('CA/li','Lateral',[18,500,700],[0,0,0]),board('CA/ld','Lateral',[18,500,700],[582,0,0]),board('CA/fondo','Fondo',[600,3,700],[0,500,0]),
  ...[0,1].flatMap(i=>[board(`CA/f${i}`,'Frente cajón',[596,18,340],[2,-18,5+i*345]),
    ...[0,1].map(side=>board(`CA/c${i}${side}`,'Lateral cajón',[15,i?450:380,200],[side?554.5:30.5,0,40+i*345]))]),
],transform);
const sinLateral=(f:Furniture):Furniture=>({...f,pieces:f.pieces.filter(p=>p.id!=='RB/ld')});
// 0.8.65: rebatible de alacena: 900 × 400, con techo.
const rebatible=(transform=place.recto)=>furnitureOf('RB','Rebatible',[
  board('RB/li','Lateral',[18,300,400],[0,0,0]),board('RB/ld','Lateral',[18,300,400],[882,0,0]),board('RB/t','Techo',[864,300,18],[18,0,382]),board('RB/f','Fondo',[900,3,400],[0,300,0]),
  board('RB/p','Puerta',[896,18,396],[2,-18,2])],transform);
/** Dos puertas que comparten un divisor (media solapa), una inserta entre laterales y una más con el codo a mano. */
const codos=(transform=place.recto)=>furnitureOf('CO','Codos',[
  board('CO/li','Lateral',[18,560,1500],[0,0,0]),board('CO/d','Divisor',[18,560,1500],[591,0,0]),board('CO/ld','Lateral',[18,560,760],[1182,0,740]),board('CO/r','Regrosado',[18,560,760],[1164,0,740]),
  board('CO/p1','Puerta',[596,18,700],[2,-18,2]),board('CO/p2','Puerta',[590,18,700],[601.5,-18,2]),board('CO/p3','Puerta',[567,18,700],[21,2,750]),board('CO/p4','Puerta',[549,18,700],[612,2,750])],transform);
const rebatibleInserta=(transform=place.recto)=>furnitureOf('RI','Rebatible',[
  board('RI/li','Lateral',[18,300,400],[0,0,0]),board('RI/ld','Lateral',[18,300,400],[882,0,0]),board('RI/t','Techo',[864,300,18],[18,0,382]),
  board('RI/p','Puerta',[858,18,376],[21,0,3])],transform);
/** 0.8.72: los frentes metidos entre los laterales (`by`=18) o detrás de una puerta (`by`=60), y la caja en su propio grupo con nombres de tablero. */
const insertos=(by:number,transform=place.recto)=>furnitureOf('IN','Cajones insertos',[
  board('IN/li','Lateral',[18,560,700],[0,0,0]),board('IN/ld','Lateral',[18,560,700],[582,0,0]),board('IN/fondo','Fondo',[600,3,700],[0,560,0]),
  board('IN/f0','Frente cajón',[558,18,300],[21,by-18,5]),...[0,1].map(s=>board(`IN/c0${s}`,'Lateral cajón',[15,450,200],[s?554.5:30.5,by,40])),
  board('IN/k/f1','Frente cajón',[558,18,300],[21,by-18,350]),...[0,1].map(s=>board(`IN/k/c1${s}`,'Lateral',[15,450,200],[s?554.5:30.5,by,385]))],transform);
const dosTablas=(transform=place.recto)=>furnitureOf('DT','Dos tablas',[
  board('DT/li','Lateral',[18,300,400],[0,0,0]),board('DT/ld','Lateral',[18,300,400],[882,0,0]),board('DT/t1','Techo',[432,300,25],[18,0,375]),board('DT/t2','Techo',[432,300,25],[450,0,375]),board('DT/p','Puerta',[896,18,396],[2,-18,2])],transform);
/** Un lateral retirado 20 del frente: cajones (telescópica y oculta) y una rebatible arriba. */
const retirado=(transform=place.recto)=>furnitureOf('RE','Retirado',[
  board('RE/li','Lateral',[18,560,1100],[0,0,0]),board('RE/d','Divisor',[18,540,1100],[582,20,0]),board('RE/t','Techo',[564,560,18],[18,0,1082]),
  ...[0,1].flatMap(i=>[board(`RE/f${i}`,'Frente cajón',[596,18,340],[2,-18,5+i*345]),...[0,1].map(s=>board(`RE/c${i}${s}`,'Lateral cajón',[15,450,200],[s?554.5:30.5,0,40+i*345]))]),
  board('RE/p','Puerta',[596,18,396],[2,-18,700])],transform);
const cases:[string,Furniture,HardwareSetups?][]=[
  ...project().map((f):[string,Furniture]=>[`base ${f.id}`,f]),
  ...(['recto','girado','espejado','espejadoGirado'] as const).flatMap((where):typeof cases=>[
    [`bajo ${where}`,confirmed(bajo(place[where]))],[`placard ${where}`,confirmed(placard(place[where]))],[`alacena ${where}`,confirmed(alacena(place[where]))],[`cajonera ${where}`,confirmed(cajonera(place[where]))],
    [`ocultas ${where}`,confirmed(cajonera(place[where])),{'CA/f0':{runner:'hidden',close:'soft'},'CA/f1':{runner:'hidden',height:42.5}}],
    [`telescópicas a otra altura ${where}`,confirmed(cajonera(place[where])),{'CA/f0':{height:120},'CA/f1':{height:9999}}],
    [`bisagras a mano ${where}`,confirmed(bajo(place[where])),{'BM/p1':{heights:[90,500.5],close:'soft'},'BM/p2':{heights:[1,2]}}],
    [`rebatible ${where}`,confirmed(rebatible(place[where])),{'RB/p':{lift:true,pistons:'both'}}],
    [`rebatible sin un lateral ${where}`,confirmed(sinLateral(rebatible(place[where]))),{'RB/p':{lift:true,pistons:where.startsWith('espejado')?'right':'left'}}],
    // 0.8.66: media solapa contra un divisor, puerta inserta, codo elegido a mano y caja que se mide para una oculta.
    [`codos ${where}`,confirmed(codos(place[where])),{'CO/p3':{codo:0}}],
    [`rebatible inserta ${where}`,confirmed(rebatibleInserta(place[where])),{'RI/p':{lift:true}}],
    // 0.8.72
    [`cajones insertos ${where}`,confirmed(insertos(18,place[where])),{'IN/k/f1':{runner:'hidden'}}],[`cajones detrás de una puerta ${where}`,confirmed(insertos(60,place[where]))],
    [`lateral retirado ${where}`,confirmed(retirado(place[where])),{'RE/f1':{runner:'hidden'},'RE/p':{lift:true}}],
    [`rebatible con techo de dos tablas ${where}`,confirmed(dosTablas(place[where])),{'DT/p':{lift:true}}],
    [`rebatible un pistón ${where}`,confirmed(rebatible(place[where])),{'RB/p':{lift:true,pistons:'left',pistonAt:[300,120]}}],
    // 0.9.3: cajones armados de muchas maneras y un par de rieles por hueco.
    ...(where==='recto'||where==='espejadoGirado'?[...CASES.map((c):typeof cases[number]=>[`${c.name} ${where}`,cajon(c,place[where])]),...RAIL_CASES.map((c):typeof cases[number]=>[`${c.name} ${where}`,placardRieles(c,place[where]),c.setups])]:[])]),
];
const fixture=()=>cases.map(([name,f,setups])=>{
  const plan=planFurniture(f,rowsOf(f),{},{},undefined,setups),round=(n:number)=>Math.round(n*1e6)/1e6+0;
  return {name,furniture:f.id,...(setups?{setups}:{}),boxes:f.pieces.map(p=>{const box=bounds(p.mesh);return {id:p.id,name:p.name,min:box.min.toArray().map(round),max:box.max.toArray().map(round),matrix:p.transform.map(round)};}),
    ...(plan.rails.length?{rails:plan.rails.map(({ids,issues})=>({ids,issues}))}:{}),...(plan.drawers.some(d=>d.issues.length)?{issues:Object.fromEntries(plan.drawers.map(d=>[d.pieceId,d.issues]))}:{}),placements:plan.placements};
});

describe('Herramienta Herrajes: el mismo cálculo que la ventana',()=>{
  it('el JSON que comparan las pruebas de Ruby está al día',()=>{
    const value=fixture();
    if(process.env.FIXTURE)writeFileSync(FILE,`[\n${value.map(row=>JSON.stringify(row)).join(',\n')}\n]\n`);
    expect(value.every(row=>row.placements.length)).toBe(true);
    expect(JSON.parse(readFileSync(FILE,'utf8'))).toEqual(JSON.parse(JSON.stringify(value)));
  });
});

describe('Puerta corrediza elegida con la herramienta',()=>{
  const f=confirmed(bajo()),rows=rowsOf(f),roles:HardwareRoles={'BM/p1':'sliding'};
  it('lleva tirador, no bisagras, y avisa que falta el sistema',()=>{
    const result=computeHardware({pieces:rows},[f],[],roles),of=(kind:string)=>result.lines.filter(line=>line.kind===kind).flatMap(line=>line.sources.flatMap(source=>source.ids));
    expect(of('hinge')).toEqual(['BM/p2']);expect(of('handle')).toEqual(['BM/p1','BM/p2']);
    expect(result.notes.join()).toContain('agregá a mano los carros, las guías y los topes');
    // 0.9.3: la ventana también pone los rieles.
    expect(planFurniture(f,rows,{},roles).placements.map(item=>[item.pieceId,item.kind])).toEqual([['BM/p2','hinge'],['BM/p2','hinge'],['BM/p1','rail'],['BM/p1','rail']]);
  });
  it('vale también en una pieza sin nombre de puerta y se lee del modelo',()=>{
    const unnamed=rows.map(row=>({...row,name:'Tablero'}));
    expect(hasHardware(unnamed,{})).toBe(false);expect(hasHardware(unnamed,roles)).toBe(true);
    expect(computeHardware({pieces:unnamed},[f],[],roles).lines.map(line=>line.kind)).toEqual(['handle','bar','bar']);
    expect(validRoles({a:'sliding',b:'door',c:'otra'})).toEqual({a:'sliding',b:'door'});
  });
});

describe('Lo dibujado en un mueble',()=>{
  const row=(furnitureId:string,extra:Partial<HardwareStatus>):HardwareStatus=>({furnitureId,furnitureName:furnitureId,hinges:0,runners:0,sides:{},...extra});
  it('suma lo que la herramienta puso en un módulo de adentro, y no lo de otro mueble',()=>{
    const status=[row('1',{hinges:2,sides:{'1/2':'left'}}),row('1/7',{runners:2}),row('1/8',{rails:2}),row('12',{hinges:9})];
    expect(placedIn(status,'1')).toMatchObject({furnitureId:'1',hinges:2,runners:2,rails:2,sides:{'1/2':'left'}});
    expect(placedIn(status,'12')).toBe(status[3]);expect(placedIn(status,'3')).toBeUndefined();
  });
});

describe('Lo que la herramienta puso y la ventana vuelve a calcular',()=>{
  const body=[board('M/li','Lateral',[18,560,720],[0,0,0]),board('M/ld','Lateral',[18,560,720],[582,0,0]),board('M/fondo','Fondo',[600,3,720],[0,560,0])];
  it('una puerta de marco se mide entera por las partes guardadas, sin nombres de puerta',()=>{
    const f=confirmed(furnitureOf('M','M',[...body,board('M/p/l','Larguero',[60,18,700],[2,-18,4]),board('M/p/r','Larguero',[60,18,700],[538,-18,4]),
      board('M/p/a','Travesaño',[476,18,60],[62,-18,4]),board('M/p/b','Travesaño',[476,18,60],[62,-18,644]),board('M/p/pn','Panel',[476,6,580],[62,-12,64])],place.recto)),rows=rowsOf(f);
    const roles=validRoles({'M/p/l':'door','M/p/r':'part:M/p/l','M/p/a':'part:M/p/l','M/p/b':'part:M/p/l','M/p/pn':'part:M/p/l'});
    const plan=planFurniture(f,rows,{'M/p/l':'right'},roles);
    expect(plan.placements.map(p=>[p.pieceId,p.side,p.matrix[12]])).toEqual([['M/p/l','right',598],['M/p/l','right',598]]);
    expect(plan.doors.map(d=>[d.widthMm,d.parts?.length])).toEqual([[596,5]]);
    expect(rows.filter(row=>pieceHasRole(row,roles)).map(row=>row.id)).toEqual([rows[3].id]);
    // Marcada sin herrajes, sus partes tampoco llevan.
    expect(computeHardware({pieces:rows},[f],[],{...roles,'M/p/l':'none'}).lines).toEqual([]);
  });
  it('las correderas van contra los laterales, no adentro de una caja armada en su grupo',()=>{
    const f=confirmed(furnitureOf('M','M',[...body,board('M/c/f','Frente',[596,18,200],[2,-18,4]),board('M/c/a','Costado',[15,450,150],[44,0,30]),board('M/c/b','Costado',[15,450,150],[541,0,30])],place.recto));
    expect(planFurniture(f,rowsOf(f),{},{'M/c/f':'drawer'}).placements.map(p=>p.matrix[12])).toEqual([24.25,575.75]);
  });
});
