import {readFileSync,writeFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import type {Furniture} from '../lib/model';
import {computeHardware,matchFicha,NO_FORCE,PISTON_FORCES,pistonHolds,pistonLoad,saysForce,type HardwareCatalogItem,type HardwareSetups,type PistonForce} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {cutPiece} from './fixtures/hardwareFixture';
import {board,furnitureOf,place} from './fixtures/armadoFixture';

// 0.8.67 · Fuerza de los pistones según el peso y el alto de la puerta (tabla de Häfele, UK 9.276). Muebles SINTÉTICOS; no es SketchUp.
// La grilla la compara también Ruby (hardware_plan_test.rb). Si cambia la regla: FIXTURE=1 npx vitest run tests/herrajes-0867.test.ts
const FILE='tests/fixtures/pistones-0867.json';
const grid=[250,300,356,396,450,500,560,600,608,611,700].flatMap(tall=>[446,596,896].flatMap(wide=>[18,36,60].flatMap(thick=>[1,2].flatMap(count=>([undefined,60,150] as const).map(chosen=>({size:[tall,wide,thick] as [number,number,number],count,chosen,custom:tall===396}))))))
  .map(({size,count,chosen,custom})=>{const {kg,force,issues}=pistonLoad(size,count,chosen,custom);return {size,count,chosen:chosen??null,custom,kg:kg==null?null:Math.round(kg*1e6)/1e6,force,issues};});
const confirmed=(f:Furniture):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference:{upAxis:2,frontAxis:1,frontSign:-1,confirmed:true}}});
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
const alacena=(id:string,wide:number,tall=396)=>confirmed(furnitureOf(id,'Alacena',[board(`${id}/li`,'Lateral',[18,300,tall+4],[0,0,0]),board(`${id}/ld`,'Lateral',[18,300,tall+4],[wide-14,0,0]),board(`${id}/t`,'Techo',[wide-32,300,18],[18,0,tall-14]),board(`${id}/p`,'Puerta',[wide,18,tall],[2,-18,2])],place.recto));
const lines=(fs:Furniture[],setups:HardwareSetups,catalog:HardwareCatalogItem[]=[])=>computeHardware({pieces:fs.flatMap(rowsOf)},fs,catalog,{},setups).lines.filter(l=>l.kind==='piston');
const item=(id:string,name:string):HardwareCatalogItem=>({id,name,kind:'hardware'});

describe('fuerza del pistón',()=>{
  it('la grilla que compara Ruby está al día',()=>{
    if(process.env.FIXTURE)writeFileSync(FILE,`[\n${grid.map(row=>JSON.stringify(row)).join(',\n')}\n]\n`);
    expect(JSON.parse(readFileSync(FILE,'utf8'))).toEqual(JSON.parse(JSON.stringify(grid)));
  });
  it('sostiene lo que dice la tabla y, entre dos altos, nunca más que el alto menor ni menos que el mayor',()=>{
    expect([300,400,500,600].map(h=>+pistonHolds(100,h,1).toFixed(6))).toEqual([3,2.2,1.8,1.5]);
    expect(+pistonHolds(150,600,2).toFixed(6)).toBe(4.2);expect(pistonHolds(80,250,1)).toBeCloseTo(2.4,6);
    for(const force of PISTON_FORCES)for(let h=300;h<610;h+=5)expect(pistonHolds(force,h+5,1)).toBeLessThanOrEqual(pistonHolds(force,h,1)+1e-9);
  });
  it('elige la más chica que sostiene la puerta',()=>{
    const load=pistonLoad([396,896,18],2);
    // 396 × 896 × 18 a 720 kg/m³ son 4,6 kg, más 200 g de tirador.
    expect(load.kg).toBeCloseTo(4.798,3);expect([load.force,load.issues]).toEqual([120,[]]);
    expect(pistonHolds(100,396,2)).toBeLessThan(load.kg!);expect(pistonHolds(120,396,2)).toBeGreaterThan(load.kg!);
    expect(pistonLoad([396,596,18],2).force).toBe(80);
  });
  it('si no alcanza dice cuánto falta y qué hacer; la elegida a mano manda',()=>{
    expect(pistonLoad([396,896,18],1)).toMatchObject({force:null,issues:['la puerta pesa unos 4,8 kg y un pistón de 150 N sostiene hasta 3,2: poné dos']});
    expect(pistonLoad([600,896,18],2)).toMatchObject({force:null,issues:['la puerta pesa unos 7,2 kg y dos pistones de 150 N sostienen hasta 4,2: hace falta otro elevador']});
    expect(pistonLoad([396,896,18],2,80)).toMatchObject({force:80,forceAuto:120,issues:['la puerta pesa unos 4,8 kg y dos pistones de 80 N sostienen hasta 3,6: va de 120 N']});
    expect(pistonLoad([396,896,18],2,150)).toMatchObject({force:150,issues:[]});
  });
  it('fuera de la tabla o si no es una hoja de melamina no inventa',()=>{
    expect(pistonLoad([700,596,18],2)).toMatchObject({force:null,holdsKg:null,issues:[]});
    expect(pistonLoad([396,596,60],2)).toMatchObject({kg:null,force:null,issues:[expect.stringContaining('según su peso')]});
    expect(pistonLoad([396,596,18],2,undefined,true).issues).toEqual([expect.stringContaining('con otras puntas')]);
  });
  it('va en el plano de la puerta con los avisos de la ficha',()=>{
    const f=alacena('A',896,700),{lifts}=planFurniture(f,rowsOf(f),{},{},undefined,{'A/p':{lift:true}});
    expect([lifts[0].load.force,lifts[0].issues]).toEqual([null,[expect.stringContaining('confirmá la fuerza')]]);
  });
});
describe('fuerza en la compra',()=>{
  const setups=(force?:PistonForce):HardwareSetups=>({'A/p':{lift:true,...(force?{force}:{})},'B/p':{lift:true}});
  it('cada fuerza es un artículo; la que falta definir lo dice',()=>{
    const fs=[alacena('A',896),alacena('B',596)];
    expect(lines(fs,setups()).map(l=>[l.name,l.quantity])).toEqual([['Pistón a gas 120 N para rebatible',2],['Pistón a gas 80 N para rebatible',2]]);
    expect(lines(fs,setups(80)).map(l=>[l.name,l.quantity])).toEqual([['Pistón a gas 80 N para rebatible',4]]);
    const heavy=lines([alacena('A',896,600)],setups());expect([heavy[0].name,heavy[0].warning]).toEqual(['Pistón a gas para rebatible (fuerza a definir)',NO_FORCE]);
    expect(shoppingList([{id:'A',name:'Alacena',lines:heavy,manual:[]}],[])[0].pending).toEqual(['Definir fuerza']);
  });
  it('la ficha tiene que decir esa fuerza, en newtons o en kilos',()=>{
    expect(['Pistón a gas 80N','Pistón 100 N negro','Pistón a gas 12 kg','Pistón a gas','Pistón 250 mm'].map(saysForce)).toEqual([80,100,120,undefined,undefined]);
    const all=[item('a','Pistón a gas 80N'),item('b','Pistón a gas 12 kg')],ficha=(force:PistonForce,catalog=all)=>matchFicha(catalog,'piston',null,null,{force});
    expect([ficha(80).ficha?.id,ficha(120).ficha?.id,ficha(100).ficha]).toEqual(['a','b',null]);
    expect(ficha(80,[item('s','Pistón a gas')])).toEqual({ficha:null,warning:'La ficha «Pistón a gas» no dice la fuerza: agregala al nombre'});
  });
});
