import {describe,expect,it} from 'vitest';
import {parseObra} from '../lib/obra';
import {demoDocument,createDemo} from '../lib/demo';
import {MANUAL_HARDWARE_MAX,type ManualHardware} from '../lib/model';
import {buildObra} from '../sketchup_offline/ui/obra';
import {cutlistCsv} from '../sketchup_offline/ui/cutlistModel';
import {editsFor,mergeGuide,withoutCodeHistory,type Guide} from '../sketchup_offline/ui/guide';
import {addManual,hardwareFichas,manualLines,manualName,manualQuantity,newManualId,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {data,project} from './fixtures/hardwareFixture';

// 0.8.41: herrajes agregados a mano en el módulo Herrajes. Muebles SINTÉTICOS (tests/fixtures/hardwareFixture.ts y lib/demo).
const ficha=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});
const catalog=[ficha('bis','Bisagra codo 0'),ficha('sop','Soporte estante',{favorite:true}),{id:'mel',name:'Melamina',kind:'sheet'}];

describe('Herrajes a mano: modelo',()=>{
  it('las fichas para elegir son solo de herraje, la favorita primero',()=>{
    expect(hardwareFichas(catalog).map(item=>item.id)).toEqual(['sop','bis']);
  });
  it('valida cantidad y nombre como guide_store.rb',()=>{
    expect(['1','24','9999','2,0',' 3 '].map(manualQuantity)).toEqual([1,24,9999,2,3]);
    expect(['0','-1','1.5','10000','','x'].map(manualQuantity)).toEqual([null,null,null,null,null,null]);
    expect(manualName('  Tornillo   4 × 16 ')).toBe('Tornillo 4 × 16');
    expect([' ','x'.repeat(81)].map(manualName)).toEqual([null,null]);
    expect(newManualId()).toMatch(/^[0-9A-Za-z_-]{1,64}$/);
    expect(newManualId()).not.toBe(newManualId());
  });
  it('agregar suma a la misma ficha o al mismo nombre libre y respeta el tope por mueble',()=>{
    let rows=addManual(undefined,{name:'Bisagra codo 0',quantity:2,catalogId:'bis'},'a');
    rows=addManual(rows,{name:'Bisagra codo 0',quantity:3,catalogId:'bis'},'b');
    rows=addManual(rows,{name:'Tornillo',quantity:10},'c');
    rows=addManual(rows,{name:'tornillo',quantity:5},'d');
    expect(rows).toEqual([{id:'a',name:'Bisagra codo 0',quantity:5,catalogId:'bis'},{id:'c',name:'Tornillo',quantity:15}]);
    const full=Array.from({length:MANUAL_HARDWARE_MAX},(_,i)=>({id:`x${i}`,name:`Item ${i}`,quantity:1}));
    expect(()=>addManual(full,{name:'Otro',quantity:1})).toThrow(/hasta 30/);
    expect(addManual(full,{name:'Item 3',quantity:2})[3].quantity).toBe(3);
  });
  it('el nombre de la ficha manda si sigue en la biblioteca; si no, el guardado',()=>{
    const rows:ManualHardware[]=[{id:'a',name:'Bisagra vieja',quantity:4,catalogId:'bis'},{id:'b',name:'Clavo',quantity:2},{id:'c',name:'Ficha borrada',quantity:1,catalogId:'gone'}];
    expect(manualLines(rows,catalog).map(line=>[line.name,line.quantity,line.ficha?.sku??null,line.catalogId])).toEqual([['Bisagra codo 0',4,'BIS','bis'],['Clavo',2,null,null],['Ficha borrada',1,null,'gone']]);
    expect(manualLines(undefined,catalog)).toEqual([]);
  });
});

describe('Herrajes a mano: CSV y paquete de obra',()=>{
  it('el CSV suma una fila por herraje agregado, con su mueble',()=>{
    const rows=cutlistCsv([],[],[],[{name:'Tornillo 4 × 16',quantity:24,furnitureName:'Placard'},{name:'Soporte estante',quantity:8,furnitureName:'Placard',furnitureId:'202',sku:'SOP'}]).trim().split('\r\n').slice(1);
    // 0.8.44: ID mueble y SKU de la ficha si los hay; unidad «u».
    expect(rows).toEqual(['Herraje;Tornillo 4 × 16;;A;Tornillo 4 × 16 – agregado a mano;Placard;;24;;;;No;;;;u;;;;;',
      'Herraje;Soporte estante;;A;Soporte estante – agregado a mano;Placard;;8;;;;No;;202;SOP;u;;;;;']);
  });
  it('el paquete de obra lleva lo agregado como herraje del mueble, sin piezas y con origen manual',()=>{
    const furniture=project();furniture[1].hardware=[{id:'a',name:'Soporte',quantity:8,catalogId:'sop'},{id:'b',name:'Tornillo',quantity:24}];
    const obra=buildObra({version:'0.8.41',exportedAt:'2026-12-16T12:00:00.000Z',data:data(),furniture,catalog});
    expect(obra.muebles[0].herrajes?.some(h=>h.origen==='manual')).toBe(false);
    expect(obra.muebles[1].herrajes?.filter(h=>h.origen==='manual')).toEqual([
      {nombre:'Soporte estante',sku:'SOP',cantidad:8,unidad:'u',largo:null,piezas:[],origen:'manual'},
      {nombre:'Tornillo',sku:null,cantidad:24,unidad:'u',largo:null,piezas:[],origen:'manual'}]);
    expect(()=>parseObra(JSON.parse(JSON.stringify(obra)))).not.toThrow();
    // Un herraje calculado sigue necesitando sus piezas.
    const broken=structuredClone(obra);const calc=broken.muebles[1].herrajes!.find(h=>!h.origen)!;calc.piezas=[];
    expect(()=>parseObra(broken)).toThrow(/piezas que lo llevan/);
  });
});

describe('Herrajes a mano: guía (compatibilidad)',()=>{
  const saved=():Guide=>({version:1,revision:1,selection:['modulo','mesa'],furniture:editsFor(createDemo(),{})});
  it('una guía vieja, sin el campo, abre igual y se vuelve a enviar sin el campo',()=>{
    const guide=saved();
    expect(guide.furniture.every(f=>!('hardware' in f))).toBe(true);
    const merged=mergeGuide(demoDocument,guide);
    expect(merged.project.furniture.every(f=>f.hardware===undefined)).toBe(true);
    const edits=editsFor(merged.project,merged.orphans);
    expect(edits.every(f=>!('hardware' in f))).toBe(true);
    // Lo que se envía no gana campos respecto de lo guardado (guide_store.rb guarda lo mismo que antes de 0.8.41).
    for(const f of edits)expect(Object.keys(f).filter(key=>!(key in withoutCodeHistory(guide.furniture.find(g=>g.id===f.id))!))).toEqual([]);
  });
  it('lo agregado vuelve de la guía guardada y se envía; vaciarlo manda una lista vacía para borrarlo',()=>{
    const guide=saved();const rows=[{id:'h1',name:'Tornillo',quantity:24},{id:'h2',name:'Bisagra codo 0',quantity:4,catalogId:'bis'}];
    guide.furniture[0]={...guide.furniture[0],hardware:rows};
    const merged=mergeGuide(demoDocument,guide);
    expect(merged.project.furniture[0].hardware).toEqual(rows);
    expect(merged.project.furniture[0].hardware).not.toBe(rows);
    const edits=editsFor(merged.project,merged.orphans);
    expect(edits[0].hardware).toEqual(rows);
    // Al final, como lo devuelve guide_store.rb (mismo orden de claves: la comparación de «sin guardar» es por JSON).
    expect(Object.keys(edits[0]).at(-1)).toBe('hardware');
    merged.project.furniture[0].hardware=[];
    expect(editsFor(merged.project,merged.orphans)[0].hardware).toEqual([]);
  });
});
