import {describe,it,expect} from 'vitest';
import {optimizeBoards,type BoardGroup,type MaterialOptimization} from '../sketchup_offline/ui/sheetOptimizer';
import {edgeReviewText,lastSheetNotice,placedM2,toMaterials,trimText,txtBadge,unplacedCount,usableRect} from '../sketchup_offline/ui/SheetOptimizationView';
import {allowanceText,edgeToBuy,edgeWithAllowance} from '../sketchup_offline/ui/workshopRules';
import type {Catalog,CatalogItem,Geometry,OrderPlan,OrderRow} from '../sketchup_offline/ui/WorkshopPanel';

// 0.8.44 «Salidas»: visor de placas (SAL-06), sobrante de canto (SAL-07), última placa casi vacía (SAL-15) y el
// distintivo del TXT con cantos sin vincular (FUN-08). Datos sintéticos.
const item=(patch:Partial<CatalogItem>):CatalogItem=>({id:'mel',name:'Melamina de prueba',kind:'sheet',sku:'MEL-SINT',supplier:'',thicknessMm:18,widthMm:1830,lengthMm:2600,grain:false,compatibleIds:[],price:null,favorite:false,approved:false,updatedAt:'',sourceHash:'',observed:{},...patch});
const catalog:Catalog={schema:2,revision:1,items:[item({})]};
const row=(id:string):OrderRow=>({id,include:true,excludeReason:'',detail:`Pieza ${id}`,axes:[0,1],flipX:false,flipY:false,frontSign:1,materialId:'mel',principalId:null,secondaryId:null,edgeMap:[0,0,0,0],grainPolicy:'locked',dimensionRule:'finished_accepted',cutBase:null,cutHeight:null,edgeBindings:[]});
const geom=(a:number,b:number):Geometry=>({lengths:[a,b,18],bounds:{min:[0,0,0],max:[a,b,18]},scales:[1,1,1],mirrored:false,rectangular:true,vertices:[],triangles:[]});
const plan=(rows:OrderRow[],geometry:Record<string,Geometry>):OrderPlan=>({schema:1,fingerprint:'f',catalogRevision:1,profile:{encoding:'utf8',decimal:'.',header:false},rows,geometry});
const board=(ids:string[]):BoardGroup=>({key:'mel|180',materialId:'mel',name:'Melamina de prueba',sku:'MEL-SINT',thicknessMm:18,rowIds:ids});

describe('SAL-06 · zona útil del visor como la usa el optimizador',()=>{
 it('Experto refila 10 mm solo arriba y a la izquierda: la zona útil llega al borde final',()=>{
  const ids=['a'],m=optimizeBoards(plan([row('a')],{a:geom(2590,1820)}),catalog,[board(ids)],{method:'experto',kerfMm:4.4,trimMm:10,allowRotate:true}).materials[0];
  expect(m.status).toBe('ok');const p=m.sheets[0].placements[0];
  expect(usableRect(m)).toEqual({x:10,y:10,length:2590,width:1820});
  const zone=usableRect(m);expect(p.x).toBe(zone.x);expect(p.y).toBe(zone.y);
  expect(p.x+p.w).toBe(zone.x+zone.length);expect(p.y+p.h).toBe(zone.y+zone.width);expect(zone.x+zone.length).toBe(2600);
  expect(trimText(m)).toBe('Refilado 10 mm arriba e izquierda');
 });
 it('General refila por lado: la zona útil va de refilado a largo − refilado',()=>{
  const m=optimizeBoards(plan([row('a')],{a:geom(2580,1810)}),catalog,[board(['a'])],{method:'general',kerfMm:4,trimMm:10,allowRotate:false}).materials[0];
  const p=m.sheets[0].placements[0],zone=usableRect(m);
  expect(zone).toEqual({x:10,y:10,length:2580,width:1810});expect(p.x+p.w).toBeLessThanOrEqual(zone.x+zone.length);expect(zone.x+zone.length).toBe(2590);
  expect(trimText(m)).toBe('Refilado 10 mm por lado');
 });
});

describe('SAL-07 · sobrante de canto por tira',()=>{
 it('General suma el sobrante por lado con canto; Experto mantiene el 15 %',()=>{
  const line={metres:3.8,sides:5};
  expect(edgeWithAllowance(line,{kind:'strip',mm:30})).toBeCloseTo(3.95,9);expect(edgeToBuy(edgeWithAllowance(line,{kind:'strip',mm:30}))).toBe(4);
  expect(edgeToBuy(edgeWithAllowance({metres:3.9,sides:5},{kind:'strip',mm:30}))).toBe(5);
  expect(edgeWithAllowance(line,{kind:'strip',mm:0})).toBe(3.8);
  expect(edgeWithAllowance(line,{kind:'percent',factor:1.15})).toBeCloseTo(4.37,9);
  expect(allowanceText({kind:'strip',mm:30})).toBe('+30 mm por tira');expect(allowanceText({kind:'percent',factor:1.15})).toBe('+15 %');
 });
});

describe('FUN-08 · distintivo del TXT con cantos sin vincular',()=>{
 it('listo pero en advertencia mientras haya cantos sin vincular',()=>{
  expect(txtBadge(true,false,{edgeNotes:0,unlinkedSides:0})).toEqual({text:'TXT listo',warning:false});
  expect(txtBadge(true,false,{edgeNotes:2,unlinkedSides:3})).toEqual({text:'TXT listo · 3 cantos sin vincular',warning:true});
  expect(txtBadge(true,false,{edgeNotes:1,unlinkedSides:1})).toEqual({text:'TXT listo · 1 canto sin vincular',warning:true});
  expect(txtBadge(true,false,{edgeNotes:1})).toEqual({text:'TXT listo · revisar cantos',warning:true});
  expect(txtBadge(false,false,{edgeNotes:0,unlinkedSides:2}).text).toBe('TXT bloqueado');expect(txtBadge(true,true,{edgeNotes:0,unlinkedSides:2}).text).toBe('Revisar optimización');
 });
});

describe('0.8.49 · cantos por resolver y piezas sin ubicar',()=>{
 const pieces=(...names:string[])=>names.map((detail,i)=>({id:`p${i}`,detail}));
 it('nombra el material pintado y las piezas; a Materiales se va solo si sirve',()=>{
  const untyped={reason:'untyped' as const,materialId:'106',name:'Blanco pintado a mano',sides:4,pieces:pieces('SB M7 Lat','SB M7 Lat','SB M7 PT','SB M7 PT')};
  expect(edgeReviewText(untyped)).toBe('«Blanco pintado a mano» está pintado en un canto, pero no es de tipo canto: 4 piezas (SB M7 Lat ×2, SB M7 PT ×2). Esos lados van sin canto en el TXT.');expect(toMaterials(untyped)).toBe(true);
  const loose={reason:'unlinked' as const,materialId:'108',name:'Canto suelto',sides:1,pieces:pieces('Tapa')};
  expect(edgeReviewText(loose)).toBe('«Canto suelto» no está vinculado a un canto de Materiales: 1 pieza (Tapa). Ese lado va sin canto en el TXT.');
  const unread={reason:'unread' as const,materialId:null,name:'',sides:2,pieces:pieces('A','B','C','D','E','')};
  expect(edgeReviewText(unread)).toBe('Lados que no se pudieron leer: 6 piezas (A, B, C, D y 2 más). Esos lados van sin canto en el TXT.');expect(toMaterials(unread)).toBe(false);
 });
 it('cuenta lo que no entra y lo que no tiene medidas, y el neto es solo de lo ubicado',()=>{
  const m=optimizeBoards(plan(['a','b','c'].map(row),{a:geom(1000,500),b:geom(2745,500)}),catalog,[board(['a','b','c'])],{method:'general',kerfMm:4,trimMm:10,allowRotate:false}).materials[0];
  expect(m.sheets).toHaveLength(1);expect(unplacedCount(m)).toBe(2);expect(placedM2(m)).toBeCloseTo(.5,9);expect(m.utilization).toBeCloseTo(placedM2(m)/m.boughtM2,9);
 });
});

describe('SAL-15 · última placa casi vacía',()=>{
 const run=(rows:OrderRow[],geometry:Record<string,Geometry>)=>optimizeBoards(plan(rows,geometry),catalog,[board(rows.map(r=>r.id))],{method:'general',kerfMm:4,trimMm:10,allowRotate:false}).materials[0] as MaterialOptimization;
 it('avisa con las piezas de la última placa cuando usa menos del 15 %',()=>{
  const rows=['a','b','c'].map(row),m=run(rows,{a:geom(2500,1700),b:geom(2500,1700),c:geom(400,300)});
  expect(m.sheets).toHaveLength(3);
  const text=lastSheetNotice(m)!;expect(text).toMatch(/^La placa 3 usa solo el 3[\s\u00a0]?%: revisá si esa pieza va en un retazo o en otro material \(B Pieza c\)\.$/);
 });
 it('sin aviso con una sola placa o si la última está bien usada',()=>{
  expect(lastSheetNotice(run([row('a')],{a:geom(400,300)}))).toBeNull();
  expect(lastSheetNotice(run(['a','b'].map(row),{a:geom(2500,1700),b:geom(2500,1700)}))).toBeNull();
 });
});
