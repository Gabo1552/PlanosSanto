import {describe,expect,it} from 'vitest';
import type {Furniture} from '../lib/model';
import {computeHardware,elbowFor,matchFicha,type HardwareCatalogItem,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {pistonAt,planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {cutPiece} from './fixtures/hardwareFixture';
import {board,furnitureOf,place} from './fixtures/armadoFixture';

// 0.8.66 · Codo 0, 9 y 18, control de la caja y medidas de ficha (Häfele). Muebles SINTÉTICOS; no es SketchUp.
const confirmed=(f:Furniture):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference:{upAxis:2,frontAxis:1,frontSign:-1,confirmed:true}}});
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
type Sides=Record<string,'left'|'right'>;
const named=(f:Furniture,setups:HardwareSetups={},sides:Sides={},catalog:HardwareCatalogItem[]=[])=>computeHardware({pieces:rowsOf(f)},[f],catalog,{},setups,sides).lines.filter(l=>l.kind!=='handle').map(l=>[l.ficha?.name||l.name,l.quantity]);
const plan=(f:Furniture,setups:HardwareSetups={},sides:Sides={})=>planFurniture(f,rowsOf(f),sides,{},undefined,setups);
const item=(id:string,name:string):HardwareCatalogItem=>({id,name,kind:'hardware'});
const body=[board('M/li','Lateral',[18,560,720],[0,0,0]),board('M/ld','Lateral',[18,560,720],[582,0,0])];
const puerta=(x:number,width:number,y=-18)=>confirmed(furnitureOf('M','Bajo',[...body,board('M/p','Puerta',[width,18,700],[x,y,2])],place.recto));
/** Cajón con caja de `outer` de ancho total y laterales de `thick`; entre laterales del mueble hay 564. */
const cajon=(outer:number,thick:number,long=450)=>confirmed(furnitureOf('M','Cajonera',[...body,board('M/f','Frente cajón',[596,18,200],[2,-18,5]),
  ...[0,1].map(i=>board(`M/c${i}`,'Lateral cajón',[thick,long,120],[i?300+outer/2-thick:300-outer/2,0,40]))],place.recto));

describe('codo de las bisagras',()=>{
  it('sale de cuánto tapa la puerta del lateral, del lado de las bisagras',()=>{
    expect([elbowFor(16,false),elbowFor(12,false),elbowFor(8,false),elbowFor(3,false),elbowFor(-3,true),elbowFor(0,false)]).toEqual([0,0,9,9,18,null]);
    expect([puerta(2,596),puerta(12,576),puerta(20,560,2),puerta(20,560)].map(f=>plan(f).doors[0].codo)).toEqual([0,9,18,null]);
    // Media solapa a la izquierda y solapada a la derecha: cambia con el lado, también en la compra.
    const f=puerta(12,586);
    expect((['left','right'] as const).map(side=>plan(f,{},{'M/p':side}).doors[0].codo)).toEqual([9,0]);
    expect((['left','right'] as const).map(side=>named(f,{},{'M/p':side})[0][0])).toEqual(['Bisagra cazoleta 35 mm codo 9','Bisagra cazoleta 35 mm codo 0']);
  });
  it('el elegido manda en el dibujo y en la compra; el 0 no se escribe',()=>{
    const {doors,placements}=plan(puerta(2,596),{'M/p':{codo:18}});
    expect([doors[0].codo,doors[0].codoAuto,placements.map(p=>p.codo)]).toEqual([18,0,[18,18]]);
    expect(named(puerta(2,596),{'M/p':{codo:18}})).toEqual([['Bisagra cazoleta 35 mm codo 18',2]]);
    expect(plan(puerta(2,596)).placements.some(p=>'codo' in p)).toBe(false);
  });
  it('la ficha tiene que ser de ese codo; una que no lo dice vale solo para el 0',()=>{
    const all=[item('a','Bisagra codo 0'),item('b','Bisagra codo 9'),item('c','Bisagra codo 18')];
    expect(([0,9,18] as const).map(codo=>matchFicha(all,'hinge',null,null,{codo}).ficha?.id)).toEqual(['a','b','c']);
    const plain=[item('s','Bisagra cazoleta 35 mm')];
    expect(([0,9] as const).map(codo=>matchFicha(plain,'hinge',null,null,{codo}).ficha?.id)).toEqual(['s',undefined]);
  });
});
describe('caja del cajón contra la corredera',()=>{
  const issues=(f:Furniture,runner?:'hidden')=>plan(f,runner?{'M/f':{runner}}:{}).drawers[0].issues;
  it('telescópica: ancho interior menos 25,4, con 1 mm de más o de menos',()=>{
    expect([issues(cajon(538.6,15)),issues(cajon(539.5,15))]).toEqual([[],[]]);
    expect(issues(cajon(545,15))).toEqual(['la caja mide 545 mm de ancho y para esta corredera va de 538,6: le sobran 6,4']);
    expect(issues(cajon(520,15))[0]).toContain('le faltan 18,6');
    // Más ancha que el hueco: es cuando más falta hace el aviso.
    expect([566,600].map(outer=>issues(cajon(outer,15))[0])).toEqual([expect.stringContaining('le sobran 27,4'),expect.stringContaining('le sobran 61,4')]);
    expect(issues(cajon(566,25),'hidden')).toEqual(['los laterales de la caja son de 25 mm y la oculta lleva hasta 19']);
  });
  it('oculta: por el ancho interior de la caja, el espesor y el largo',()=>{
    expect(issues(cajon(552,15),'hidden')).toEqual([]);
    expect(issues(cajon(550,18),'hidden')).toEqual(['con laterales de 18 mm hace falta una oculta para caja de 19; la común es hasta 16']);
    // Otro modelo de la misma marca pide 1 mm más: no es un error de la caja.
    expect(issues(cajon(551,18),'hidden')).toHaveLength(1);expect(issues(cajon(552,18),'hidden')).toHaveLength(2);
    expect(issues(cajon(550,18,472),'hidden').at(-1)).toBe('la caja mide 472 mm de largo y la oculta de 450 pide una de 450');
    expect(issues(cajon(538.6,18),'hidden')[0]).toContain('va de 550: le faltan 11,4');
    expect(issues(cajon(550,25),'hidden')).toEqual(['los laterales de la caja son de 25 mm y la oculta lleva hasta 19']);
  });
  it('sin la caja modelada no dice nada',()=>{
    const f=cajon(545,15);expect(issues({...f,pieces:f.pieces.filter(p=>!p.name.includes('cajón')||p.name.startsWith('Frente'))})).toEqual([]);
  });
});
describe('medidas de ficha',()=>{
  it('la oculta va 10 por debajo de la caja, a 4 del frente, y dice dónde van sus tornillos',()=>{
    const {drawers,placements}=plan(cajon(552,15),{'M/f':{runner:'hidden'}});
    // La caja empieza a 40 del piso y el frente a 5: 40 − 10 − 5 = 25; tornillos a 30 + 37.
    expect(drawers[0]).toMatchObject({height:25,custom:false,screwsMm:67});
    expect(placements.map(p=>[p.spec,p.matrix[13],p.matrix[14]])).toEqual([['hidden 25 a 4',4,30],['hidden 25 a 4',4,30]]);
    expect(plan(cajon(538.6,15)).drawers[0].screwsMm).toBeNull();
  });
  it('el pistón se mide desde el techo y avisa fuera de los altos de la ficha',()=>{
    expect([pistonAt(400,16),pistonAt(400),pistonAt(250)]).toEqual([[254,80],[256,80],[210,55]]);
    const lift=(tall:number,y=-18)=>plan(confirmed(furnitureOf('M','Alacena',[board('M/li','Lateral',[18,300,tall+4],[0,0,0]),board('M/ld','Lateral',[18,300,tall+4],[882,0,0]),board('M/t','Techo',[864,300,18],[18,0,tall-14]),
      board('M/p','Puerta',[y<0?896:858,18,y<0?tall:tall-20],[y<0?2:21,y,2])],place.recto)),{'M/p':{lift:true}}).lifts[0];
    expect([lift(396).issues,lift(396).at]).toEqual([[],[254,80]]);
    expect(lift(280).issues.join()).toContain('empieza en puertas de 305');expect(lift(700).issues.join()).toContain('llega a puertas de 610');
    expect([lift(396,0).codo,lift(396,0).issues.join()]).toEqual([18,expect.stringContaining('puerta solapada')]);
  });
});
