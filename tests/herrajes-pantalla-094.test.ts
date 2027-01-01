import {describe,expect,it} from 'vitest';
import {leftBehind} from '../sketchup_offline/ui/HingeDoors';
import {frontsChanged,frontsMissing} from '../sketchup_offline/ui/HandlesPanel';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {computeHardware,type HardwareRoles,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import type {HardwareStatus} from '../sketchup_offline/ui/hardwareState';
import {HANDLE_DEFAULTS,handleChoice} from '../sketchup_offline/ui/handles';
import type {Furniture} from '../lib/model';
import {board,furnitureOf} from './fixtures/armadoFixture';
import {confirmed} from './fixtures/cajonesFixture';
import {cutPiece} from './fixtures/hardwareFixture';
import {RAIL_CASES,placardRieles} from './fixtures/rielesFixture';

// 0.9.4 · Qué falta colocar, qué quedó de más en el modelo y una sola puerta sin tirador. Muebles SINTÉTICOS.
const handles=handleChoice(HANDLE_DEFAULTS,[]),off=handleChoice({...HANDLE_DEFAULTS,on:false},[]);
/** Dos puertas iguales: en Piezas son una sola fila. */
const bajo=()=>confirmed(furnitureOf('BM','Bajo',[board('BM/li','Lateral',[18,560,720],[0,0,0]),board('BM/ld','Lateral',[18,560,720],[882,0,0]),board('BM/piso','Piso',[864,560,18],[18,0,0]),
  board('BM/p1','Puerta',[448,18,716],[2,-18,2]),board('BM/p2','Puerta',[448,18,716],[450,-18,2])]));
const rowsOf=(f:Furniture)=>{const named=new Map<string,string[]>();for(const p of f.pieces)named.set(p.name,[...(named.get(p.name)||[]),p.id]);return [...named].map(([name,ids])=>cutPiece(ids,{name,furnitureId:f.id,furnitureName:f.name}));};
const plan=(f:Furniture,setups:HardwareSetups={},roles:HardwareRoles={},choice=handles)=>planFurniture(f,rowsOf(f),{},roles,undefined,setups,undefined,choice);
/** Lo que Ruby cuenta de lo dibujado. */
function drawn(from:ReturnType<typeof plan>):HardwareStatus{
  const row:HardwareStatus={furnitureId:from.furnitureId,furnitureName:from.furnitureName,hinges:0,runners:0,sides:{},specs:{}};
  for(const p of from.placements){
    if(p.kind==='hinge'){row.hinges++;row.sides[p.pieceId]=p.side as 'left';}
    else if(p.kind==='handle'){row.handles=(row.handles||0)+1;(row.handleSpecs||={})[p.pieceId]=p.spec!;}
    else if(p.kind==='lock'){row.locks=(row.locks||0)+1;(row.lockSpecs||={})[p.pieceId]=p.spec!;}
    else{if(p.kind==='rail')row.rails=(row.rails||0)+1;row.specs![p.pieceId]=p.spec!;}
  }
  return row;
}

describe('0.9.4 · falta colocar',()=>{
  const f=bajo();
  it('de «No» a «Sí», y una cerradura de más: cuántos faltan; sin diferencias, nada',()=>{
    const row=drawn(plan(f,{},{},off));
    expect(row.hinges).toBeGreaterThan(0);expect(frontsMissing(row,plan(f,{},{},off))).toEqual({handles:0,locks:0});
    expect(frontsMissing(row,plan(f))).toEqual({handles:2,locks:0});expect(frontsChanged(row,plan(f))).toBe(false);
    expect(frontsMissing(row,plan(f,{'BM/p1':{lock:true}}))).toEqual({handles:2,locks:1});
    const all=drawn(plan(f,{'BM/p1':{lock:true}}));expect(frontsMissing(all,plan(f,{'BM/p1':{lock:true}}))).toEqual({handles:0,locks:0});expect(frontsChanged(all,plan(f,{'BM/p1':{lock:true}}))).toBe(false);
    // Sin tirador a propósito no falta.
    expect(frontsMissing(row,plan(f,{'BM/p1':{handle:'none'}}))).toEqual({handles:1,locks:0});
  });
  it('0,1 mm entre lo que midió Ruby y la ventana no es un cambio; 1 mm, otro color u otro largo, sí',()=>{
    const now=plan(f),row=drawn(now),spec=row.handleSpecs!['BM/p1'];expect(spec).toBe('128 negro 418 x 592');
    const changed=(text:string)=>frontsChanged({...row,handleSpecs:{...row.handleSpecs,'BM/p1':text}},now);
    expect(['128 negro 418,1 x 591,9','128 negro 417,9 x 592','128 negro 418 x 593','128 aluminio 418 x 592','160 negro 418 x 592',''].map(changed)).toEqual([false,false,true,true,true,true]);
  });
  it('una puerta de varias piezas dibujada por otra de sus piezas no falta',()=>{
    const now=plan(f),[first]=now.handles,row=drawn(now),spec=row.handleSpecs!['BM/p1'],parted={...now,handles:[{...first,parts:['BM/p1','BM/otra']},now.handles[1]]};
    const moved={...row,handleSpecs:{'BM/otra':spec,'BM/p2':row.handleSpecs!['BM/p2']}};
    expect(frontsMissing(moved,parted)).toEqual({handles:0,locks:0});expect(frontsChanged(moved,parted)).toBe(false);
  });
});

describe('0.9.4 · lo que quedó de más en el modelo',()=>{
  const none=(...ids:string[]):HardwareRoles=>Object.fromEntries(ids.map(id=>[id,'none' as const]));
  it('todas las puertas sin herrajes, o una sola; lo que sigue llevando, no',()=>{
    const f=bajo(),now=plan(f),row=drawn(now),names=(roles:HardwareRoles)=>({roles,nameOf:()=>'Puerta'});
    expect(leftBehind(row,now,names({}))).toBe(false);
    expect(leftBehind(row,plan(f,{},none('BM/p1')),names(none('BM/p1')))).toBe(true);
    expect(leftBehind(row,undefined,names(none('BM/p1','BM/p2')))).toBe(true);
    expect(leftBehind({...row,hinges:0,sides:{},specs:{},handles:0,handleSpecs:{},leds:[{pieceId:'BM/piso',side:'top',lengthMm:864}] as HardwareStatus['leds']},undefined,names({}))).toBe(false);
  });
  it('los rieles que volver a colocar deja no se cuentan; los de hojas sin herrajes, sí',()=>{
    const f=placardRieles(RAIL_CASES[0]),now=plan(f),row=drawn(now),nameOf=()=>'Puerta corrediza';
    // Con 0 rieles en Cantidades del taller los dibujados quedan.
    const noRails=planFurniture(f,rowsOf(f),{},{},undefined,{},0,off);
    expect([leftBehind(row,now,{roles:{},nameOf}),leftBehind({...row,handles:0,handleSpecs:{}},noRails,{roles:{},nameOf})]).toEqual([false,false]);
    expect(leftBehind(row,undefined,{roles:none('R/h1','R/h2'),nameOf})).toBe(true);
  });
});

it('0.9.4 · una sola de dos puertas iguales sin tirador: compra, modelo y hoja',()=>{
  const f=bajo(),setups:HardwareSetups={'BM/p2':{handle:'none'}},result=computeHardware({pieces:rowsOf(f)},[f],[],{},setups,{},2,handles);
  expect(result.lines.find(l=>l.kind==='handle')).toMatchObject({quantity:1,sources:[{ids:['BM/p1']}]});expect(result.withoutHandle!.map(s=>s.ids)).toEqual([['BM/p2']]);
  const now=plan(f,setups);expect(now.placements.filter(p=>p.kind==='handle').map(p=>p.pieceId)).toEqual(['BM/p1']);expect(now.placements.filter(p=>p.kind==='hinge').map(p=>p.pieceId)).toEqual(['BM/p1','BM/p1','BM/p2','BM/p2']);
  expect(furnitureHardware(f,{setups,handles}).filter(l=>l.name==='Tirador').map(l=>l.quantity)).toEqual([1]);
});
