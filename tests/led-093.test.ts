import {describe,expect,it,vi} from 'vitest';
import type {Furniture} from '../lib/model';
import {furnitureHardware,pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {AMOUNT_DEFAULTS,readAmount} from '../sketchup_offline/ui/amounts';
import {computeHardware,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {ledsIn,powerFor,withLeds,type LedRun} from '../sketchup_offline/ui/led';
import {placedIn,validLeds,type HardwareStatus} from '../sketchup_offline/ui/hardwareState';
import {buildObra} from '../sketchup_offline/ui/obra';
import type {CutlistData} from '../sketchup_offline/ui/cutlistModel';
import {board,furnitureOf} from './fixtures/armadoFixture';

// 0.9.3 · LED. Muebles SINTÉTICOS; no es SketchUp.
vi.hoisted(()=>{(globalThis as {window?:unknown}).window??={};});
const estante=(id:string,name:string,...more:[string,number][])=>furnitureOf(id,name,[board(`${id}/e`,'Estante',[900,300,18],[0,0,0]),...more.map(([label,mm],i)=>board(`${id}/p${i}`,label,[mm,17,8],[0,400+i*100,0]))]);
const runs=(id:string,...lengths:number[]):LedRun[]=>lengths.map(lengthMm=>({pieceId:`${id}/e`,side:'bottom',lengthMm}));
const card=(f:Furniture,leds:LedRun[]=[],catalog:HardwareCatalogItem[]=[])=>{const pieces=pieceRows(f);return {id:f.id,name:f.name,lines:withLeds(computeHardware({pieces},[f],catalog),leds,pieces,catalog).lines,manual:[]};};
const item=(id:string,name:string,more:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',...more});
const short=(list:ReturnType<typeof shoppingList>)=>list.map(i=>[i.name,i.quantity]);

describe('compra de LED',()=>{
  it('perfil por barra, tira por rollo, dos tapas por tramo, clips y la fuente con su margen',()=>{
    const list=shoppingList([card(estante('A','Alacena'),runs('A',864,864)),card(estante('B','Bajo'),runs('B',564))]);
    expect(short(list)).toEqual([['Perfil LED 17 × 8 mm',1],['Tira LED 12 V, 10 W/m',1],['Tapa para perfil LED',6],['Clip para perfil LED',6],['Fuente LED 12 V, 36 W',1]]);
    expect(list[0].bars!.cuts).toEqual([[864,864,564]]);
    expect(list[1]).toMatchObject({lengthMm:5000,pending:['Sin ficha'],furniture:[{name:'Alacena',quantity:2},{name:'Bajo',quantity:1}],bars:{roll:true,cuts:[[864,864,564]]}});
    // 2,292 m × 10 W/m = 22,9 W; con 20 % son 27,5 W.
    expect(list[4].detail).toBe('22,9 W + 20 % = 27,5 W');
  });
  it('un «Perfil LED» dibujado suma tira y fuente igual, una sola vez',()=>{
    const drawn=estante('A','Alacena',['Perfil LED',864]);
    expect(short(shoppingList([card(drawn)]))).toEqual(short(shoppingList([card(estante('A','Alacena'),runs('A',864))])));
    const both=shoppingList([card(drawn,runs('A',564))]);
    expect(both.filter(i=>i.name.startsWith('Perfil LED'))).toHaveLength(1);expect(both[0].bars!.cuts).toEqual([[864,564]]);expect(both.find(i=>i.name.startsWith('Tapa'))!.quantity).toBe(4);
  });
  it('sin LED no aparece nada',()=>expect(shoppingList([card(estante('A','Alacena'))])).toEqual([]));
  it('la fuente: la menor que alcanza; si pasa de la más grande, varias sin partir un tramo',()=>{
    expect([10,20,24,24.1,30,36.5,83,125,180].map(w=>powerFor([w]))).toEqual([[24],[24],[24],[36],[36],[60],[100],[150],[200]]);
    expect(powerFor([150,150])).toEqual([150,150]);expect(powerFor([90,90,90])).toEqual([200,100]);expect(powerFor([])).toEqual([]);
    expect(powerFor([450])).toEqual([200,200,60]);
    // Diecisiete metros: 204 W con el margen.
    const list=shoppingList([card(estante('A','Alacena'),runs('A',...Array.from({length:6},()=>2850)))]);
    expect(short(list).slice(-2)).toEqual([['Fuente LED 12 V, 200 W',1],['Fuente LED 12 V, 36 W',1]]);
  });
  it('avisa el tramo que no entra en una barra y el que no entra en un rollo',()=>{
    const own=(mm:number)=>shoppingList([card(estante('A','Alacena'),runs('A',mm))]);
    expect(own(3400)[0].pending).toContain('Un tramo de más de 3000 mm: va empalmado');expect(own(3400)[1].pending).toEqual(['Sin ficha']);
    expect(own(5200)[1]).toMatchObject({quantity:2,pending:['Sin ficha','Un tramo de más de 5000 mm: no entra en un rollo']});
  });
  it('las cantidades del taller mandan; el clip en 0 no se compra',()=>{
    const amounts={...AMOUNT_DEFAULTS,ledWattsM:14.4,ledVolts:24,ledRollMm:10000,ledMargin:0,ledClipsM:0};
    expect(short(shoppingList([card(estante('A','Alacena'),runs('A',2000,2000))],[],amounts))).toEqual([['Perfil LED 17 × 8 mm',2],['Tira LED 24 V, 14,4 W/m',1],['Tapa para perfil LED',4],['Fuente LED 24 V, 60 W',1]]);
    expect([readAmount('ledWattsM','14,4'),readAmount('ledWattsM','0'),readAmount('ledVolts','24'),readAmount('ledRollMm','5.000'),readAmount('ledMargin','101')]).toEqual([14.4,undefined,24,5000,undefined]);
  });
  it('las fichas: el perfil vale con cualquier sección, y la tira dice sus W/m y su rollo',()=>{
    const catalog=[item('p','Perfil LED de aplicar 19,6 × 8,5 mm, 2 m',{sku:'PLC'}),item('t','Tira LED 12 V, 12 W/m, rollo de 10 m',{sku:'TL'}),item('t24','Tira LED 24 V, 5 W/m'),item('c','Tapa para perfil LED',{sku:'TP'}),item('g','Grampa para perfil LED',{sku:'GR'}),item('f','Fuente LED 12 V 60 W',{sku:'F60'}),item('f2','Fuente LED 12 V 100 W')];
    const list=shoppingList([card(estante('A','Alacena'),runs('A',1900,1900),catalog)],catalog);
    // 3,8 m × 12 W/m + 20 % = 54,7 W.
    expect(list.map(i=>[i.sku,i.quantity,i.lengthMm,i.pending])).toEqual([['PLC',2,2000,[]],['TL',1,10000,[]],['TP',4,null,[]],['GR',8,null,[]],['F60',1,null,[]]]);
    const two=[item('t','Tira LED cálida 12 V'),item('u','Tira LED fría 12 V')];
    expect(shoppingList([card(estante('A','Alacena'),runs('A',900),two)],two)[1].pending).toEqual(['Elegir ficha']);
  });
  it('una fuente o una tira agregada a mano va en el mismo renglón que su ficha',()=>{
    const catalog=[item('c','Tapa para perfil LED',{sku:'TP'})],own=card(estante('A','Alacena'),runs('A',900),catalog);
    const list=shoppingList([{...own,manual:[{id:'h1',name:'Tapa para perfil LED',quantity:3,unit:'u',ficha:{id:'c',name:'Tapa para perfil LED',sku:'TP'},catalogId:'c'}]}],catalog);
    expect(list.filter(i=>i.sku==='TP').map(i=>i.quantity)).toEqual([5]);
  });
  it('el CSV dice los cortes del rollo y la cuenta de la fuente',()=>{
    const csv=shoppingCsv(shoppingList([card(estante('A','Alacena'),runs('A',864,864))]));
    expect(csv).toContain('Rollo 1: 864 · 864 (sobran 3272)');expect(csv).toContain('17,3 W + 20 % = 20,7 W');expect(csv).toContain('Alacena (2 tramos)');
  });
});

describe('LED de cada mueble',()=>{
  const f=estante('A','Alacena');
  it('junta los iguales, con su pieza, y no pierde uno de una pieza que ya no está en el listado',()=>{
    expect(card(f,runs('A',864,864,300)).lines.map(l=>[l.name,l.quantity,l.sources[0].ids])).toEqual([['Perfil LED 17 × 8 mm, tramo de 300 mm',1,['A/e']],['Perfil LED 17 × 8 mm, tramo de 864 mm',2,['A/e']]]);
    expect(card(f,[{pieceId:'A/otra',side:'top',lengthMm:500}]).lines).toEqual([]);
  });
  it('sale en la hoja A4 y en el paquete de obra, sin el código de la barra entera',()=>{
    const leds=runs('A',864),catalog=[item('p','Perfil LED, 3 m',{sku:'PL'})];
    expect(furnitureHardware(f,{catalog,leds}).map(l=>[l.name,l.quantity])).toEqual([['Perfil LED, 3 m, tramo de 864 mm',1]]);
    expect(furnitureHardware(f,{catalog})).toEqual([]);
    const data={modelName:'Obra',sections:[],furniture:[{id:'A',name:'Alacena'}],pieces:pieceRows(f).map(row=>({...row,lengthMm:900,widthMm:300,thicknessMm:18}))} as unknown as CutlistData;
    expect(buildObra({version:'0.9.3',exportedAt:'2026-01-01T00:00:00Z',data,furniture:[f],catalog,leds}).muebles[0].herrajes).toMatchObject([{nombre:'Perfil LED, 3 m, tramo de 864 mm',sku:null,cantidad:1,largo:864,piezas:['A/e']}]);
  });
  it('lee lo dibujado en el modelo, también en un módulo de adentro, y descarta lo dañado',()=>{
    const row=(furnitureId:string,leds?:unknown)=>({furnitureId,furnitureName:'Alacena',hinges:0,runners:0,sides:{},...(leds?{leds}:{})}) as HardwareStatus;
    const status=[row('A',runs('A',864)),row('A/7',[{pieceId:'A/7/e',side:'top',lengthMm:500},{pieceId:3,lengthMm:'x'}]),row('B')];
    expect(ledsIn(status).map(l=>l.lengthMm)).toEqual([864,500]);
    expect(placedIn(status,'A')!.leds).toHaveLength(2);expect(placedIn([row('B')],'B')).not.toHaveProperty('leds');
    expect(validLeds(undefined)).toEqual([]);
  });
});
