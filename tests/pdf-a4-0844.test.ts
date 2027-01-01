import {HANDLE_DEFAULTS,handleChoice} from '../sketchup_offline/ui/handles';
import {AMOUNT_DEFAULTS} from '../sketchup_offline/ui/amounts';
import {describe,expect,it} from 'vitest';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {A4_LAYOUT,HARDWARE_TITLE,NOTES_TITLE,composeA4,createOfflinePdfPages,exportTableTsv,listRows,metricFont} from '../sketchup_offline/ui/pdf';
import {furnitureHardware,hardwareQuantity} from '../sketchup_offline/ui/a4Hardware';
import {computeHardware,manualLines,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {createDemo,box} from '../lib/demo';
import type {Furniture,Project} from '../lib/model';
import {data,project as hardwareFurniture} from './fixtures/hardwareFixture';

// 0.8.44 · Hoja A4: herrajes por mueble (FUN-07), listado que se compacta antes de pasar a la hoja 2 (SAL-08) y nombres de
// filas agrupadas (SAL-09). Muebles SINTÉTICOS (tests/fixtures/hardwareFixture.ts, lib/demo.ts); no es SketchUp.
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
const fonts={regular:metricFont(regular),mono:metricFont(mono)};
const MM=72/25.4,toMm=(pt:number)=>pt/MM;
function pdftotext(bytes:Uint8Array,page?:number){
 const dir=mkdtempSync(join(tmpdir(),'ps-a4-0844-'));
 try{const path=join(dir,'hoja.pdf');writeFileSync(path,bytes);return execFileSync('pdftotext',['-raw',...(page?['-f',String(page),'-l',String(page)]:[]),path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');}
 finally{rmSync(dir,{recursive:true,force:true});}
}
const item=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});
const placard=()=>hardwareFurniture().find(f=>f.id==='202')!;
const bajo=()=>hardwareFurniture().find(f=>f.id==='101')!;
const single=(f:Furniture):Project=>({...createDemo(),name:'Obra SINTÉTICA',furniture:[f]});
/** The furniture with `count` more distinct boards, stacked and hidden in the interior view: only the list grows. */
function longer(f:Furniture,count:number):Furniture{
 const template=f.pieces[0],extra=Array.from({length:count},(_,i)=>({...template,definition:undefined,id:`${f.id}/extra-${i}`,code:`E${String(i+1).padStart(2,'0')}`,name:`Estante ${i+1}`,mesh:box(18,300+i,500),dimensions:[500,300+i,18] as [number,number,number]}));
 const pieces=[...f.pieces,...extra];
 return {...f,pieces,presentation:{guide:{mode:'interior',hiddenPieceIds:pieces.slice(1).map(p=>p.id),sharedCamera:true,observations:''}}};
}
/** Smallest `longer` count for which `check` holds on the composed sheet. */
function first(f:Furniture,check:(c:ReturnType<typeof composeA4>)=>boolean,from=5,to=60){
 for(let count=from;count<=to;count++){const g=longer(f,count),c=composeA4(single(g),g,fonts);if(check(c))return {f:g,composed:c,count};}
 throw new Error('Ningún largo cumple la condición');
}

describe('FUN-07 · herrajes en la hoja A4 de cada mueble',()=>{
 it('las cuentas son las mismas que Herrajes y el CSV: por mueble, con unidad, y lo agregado a mano',()=>{
  const catalog=[item('h1','Bisagra cazoleta codo 0'),item('r500','Corredera telescópica 500',{lengthMm:500}),item('t1','Manija aluminio')];
  for(const f of hardwareFurniture()){
   const f2={...f,hardware:[{id:'m1',name:'Tornillo 4 × 30',quantity:24},{id:'m2',name:'Pistón',quantity:2,catalogId:'p1'}]};
   const fromList=computeHardware({pieces:data().pieces.filter(p=>p.furnitureId===f.id)},[f],catalog).lines.map(l=>[l.ficha?.name||l.name,l.quantity,l.unit]);
   const manual=manualLines(f2.hardware,catalog).map(l=>[l.name,l.quantity,'u']);
   expect(furnitureHardware(f2,{catalog}).map(l=>[l.name,l.quantity,l.unit])).toEqual([...fromList,...manual]);
  }
  expect(furnitureHardware(placard()).map(l=>[l.name,hardwareQuantity(l)])).toEqual([['Bisagra cazoleta 35 mm','7 u'],['Tirador','2 u']]);
  expect(furnitureHardware(bajo()).map(l=>[l.name,hardwareQuantity(l)])).toEqual([['Par de correderas telescópicas 500 mm','2 pares'],['Tirador','2 u']]);
  expect(hardwareQuantity({quantity:1,unit:'par'})).toBe('1 par');
 });
 it('lo elegido por pieza manda sobre el nombre; sin leerlo, salen por el nombre como el CSV',async()=>{
  // «Ninguno» en una puerta: sin bisagras ni tirador para esa puerta.
  expect(furnitureHardware(placard(),{roles:{'202/3':'none'}}).map(l=>[l.name,l.quantity])).toEqual([['Bisagra cazoleta 35 mm',5],['Tirador',1]]);
  // A lateral chosen as a door counts as one.
  expect(furnitureHardware(placard(),{roles:{'202/1':'door'}}).find(l=>l.name==='Tirador')!.quantity).toBe(3);
  (globalThis as {window?:unknown}).window??={}; // bridge.ts se registra en window al importarse
  const {loadA4Hardware}=await import('../sketchup_offline/ui/hardwareState');
  const failing=await loadA4Hardware(()=>Promise.reject(new Error('falla sintética')),()=>Promise.reject(new Error('sin biblioteca')));
  expect(failing).toEqual({roles:{},catalog:[],setups:{},sides:{},amounts:AMOUNT_DEFAULTS,handles:handleChoice(HANDLE_DEFAULTS,[])});
  expect(furnitureHardware(placard(),failing)).toEqual(furnitureHardware(placard()));
  const read=await loadA4Hardware(async()=>({status:[],roles:{'202/3':'none'}}),async()=>[item('h1','Bisagra cazoleta codo 0')]);
  expect(furnitureHardware(placard(),read).map(l=>[l.name,l.quantity])).toEqual([['Bisagra cazoleta codo 0',5],['Tirador',1]]);
 });
 it('la hoja trae el bloque «Herrajes» entre el listado y «Notas del armador», con las mismas cantidades',async()=>{
  const f={...placard(),hardware:[{id:'m1',name:'Tornillo 4 × 30',quantity:24}]},project=single(f);
  const composed=composeA4(project,f,fonts);
  expect(composed.hardwareBox).toBeDefined();expect(composed.detailSheets).toBeUndefined();
  expect(composed.hardwareBox!.top).toBeGreaterThan(composed.tableBottom);
  expect(composed.notesBox.top).toBeGreaterThan(composed.hardwareBox!.top+composed.hardwareBox!.height);
  expect(toMm(composed.notesBox.top+composed.notesBox.height)).toBeCloseTo(A4_LAYOUT.contentBottom,6);
  const {bytes,pages}=await createOfflinePdfPages(project,regular,mono);
  expect(pages.map(p=>p.label)).toEqual(['1']);
  const text=pdftotext(bytes);
  expect(text).toContain(HARDWARE_TITLE);
  for(const value of ['Bisagra cazoleta 35 mm 7 u','Tirador 2 u','Tornillo 4 × 30 24 u'])expect(text).toContain(value);
  expect(text.indexOf('Tirador 2 u')).toBeLessThan(text.indexOf(NOTES_TITLE));
  // Correderas en pares; lo elegido y las fichas llegan por las opciones del PDF.
  const drawers=await createOfflinePdfPages(single(bajo()),regular,mono,undefined,undefined,{hardware:{catalog:[item('r500','Corredera telescópica 500',{lengthMm:500})]}});
  expect(pdftotext(drawers.bytes)).toContain('Corredera telescópica 500 2 pares');
  const chosen=await createOfflinePdfPages(project,regular,mono,undefined,undefined,{hardware:{roles:{'202/2':'none','202/3':'none'}}});
  expect(pdftotext(chosen.bytes)).not.toContain('Bisagra');expect(pdftotext(chosen.bytes)).toContain('Tornillo 4 × 30 24 u');
  // A furniture without hardware prints no block.
  const plain=createDemo();plain.furniture=[plain.furniture[0]];
  expect(composeA4(plain,plain.furniture[0],fonts).hardwareBox).toBeUndefined();
  expect(pdftotext((await createOfflinePdfPages(plain,regular,mono)).bytes)).not.toContain(HARDWARE_TITLE);
 });
 it('si el listado no deja lugar, los herrajes pasan a la hoja de continuación y la hoja 1 lo dice',async()=>{
  const {f,composed}=first(placard(),c=>c.detailMode==='hardware');
  expect(composed.pageRows).toHaveLength(composed.rows.length);expect(composed.hardwareBox).toBeUndefined();
  expect(composed.continuation!.join(' ')).toBe('Los herrajes siguen en la hoja 1b.');
  const {bytes,pages}=await createOfflinePdfPages(single(f),regular,mono);
  expect(pages.map(p=>p.label)).toEqual(['1a','1b']);expect(pages[0].fit?.lead).toBe('Los herrajes siguen en la hoja 2.');
  const one=pdftotext(bytes,1),two=pdftotext(bytes,2);
  expect(one).toContain('Los herrajes siguen en la hoja 1b.');expect(one).not.toContain('Bisagra');expect(one).not.toContain('sigue en la hoja 1b, agrupado');
  expect(two).toContain('HERRAJES DEL MUEBLE');expect(two).toContain('Bisagra cazoleta 35 mm');expect(two).toContain('7 u');expect(two).not.toMatch(/\bE01\b/);
 },60000);
 it('con el despiece completo en la hoja 2, los herrajes quedan en la hoja 1 bajo el aviso',async()=>{
  const f=longer(placard(),45),composed=composeA4(single(f),f,fonts);
  expect(composed.detailMode).toBe('full');expect(composed.notice).toBeDefined();expect(composed.hardwareBox).toBeDefined();
  expect(composed.hardwareBox!.top).toBeGreaterThan(composed.tableBottom);
  const {bytes}=await createOfflinePdfPages(single(f),regular,mono);
  expect(pdftotext(bytes,1)).toContain('Bisagra cazoleta 35 mm 7 u');
 },60000);
});

describe('SAL-08 · el listado se compacta antes de pasar a la hoja 2 y solo pasan las filas que no entran',()=>{
 it('un listado que se pasa por poco queda en la hoja 1 con «Notas del armador» más bajo',async()=>{
  const {f,composed}=first(bajo(),c=>!c.detailSheets&&toMm(c.notesBox.height)<A4_LAYOUT.notesMin);
  expect(toMm(composed.notesBox.height)).toBeGreaterThanOrEqual(A4_LAYOUT.notesCompact-1e-9);
  expect(composed.pageRows).toHaveLength(composed.rows.length);expect(composed.hardwareBox).toBeDefined();
  const {bytes,pages}=await createOfflinePdfPages(single(f),regular,mono);
  expect(pages.map(p=>p.label)).toEqual(['1']);
  const text=pdftotext(bytes);expect(text).toContain(NOTES_TITLE);expect(text).toContain('Par de correderas telescópicas 500 mm 2 pares');
 },60000);
 it('si aun así no entra, pasan solo las últimas filas y la hoja 1 dice cuáles siguen',async()=>{
  const {f,composed}=first(bajo(),c=>c.detailMode==='rows');
  const kept=composed.pageRows.length,left=composed.rows.slice(kept);
  expect(kept).toBeGreaterThan(0);expect(left.length).toBeGreaterThan(0);expect(left.length).toBeLessThanOrEqual(composed.rows.length/3);
  expect(toMm(composed.notesBox.height)).toBeGreaterThanOrEqual(A4_LAYOUT.notesCompact-1e-9);
  const codes=left.length>1?`${left[0].piece.code} a ${left[left.length-1].piece.code}`:left[0].piece.code;
  expect(composed.continuation!.join(' ')).toBe(`Siguen en la hoja 1b: ${left.length===1?'1 fila más':`${left.length} filas más`} (${codes}) y los herrajes.`);
  const {bytes,pages}=await createOfflinePdfPages(single(f),regular,mono);
  expect(pages.map(p=>p.label)).toEqual(['1a','1b']);
  expect(pages[0].fit?.detail).toMatch(new RegExp(`^Necesita \\d+ mm de 147 mm: en la hoja 1a entran ${kept} de ${composed.rows.length} filas; `));
  const one=pdftotext(bytes,1),two=pdftotext(bytes,2);
  expect(one).not.toContain('El despiece completo');expect(one).toContain(composed.continuation!.join(' '));
  expect(two).toContain('LISTADO DE PIEZAS · CONTINUACIÓN');expect(two).not.toContain('AGRUPADO POR PLACA');expect(two).toContain('Herrajes');expect(two).toContain('2 pares');
  // Each code prints once across the two pages (besides the continuation line): page 1 the first rows, hoja 1b the rest.
  // 0.8.55: los códigos del dibujo también son texto de la hoja 1; acá se cuenta solo el listado.
  const listOnly=pdftotext((await createOfflinePdfPages(single({...f,presentation:{...f.presentation,hideIds:true}}),regular,mono)).bytes,1);
  const all=composed.rows.map(r=>r.piece.code),rowsOne=listOnly.replace(composed.continuation!.join(' '),'');
  for(const code of all){const pattern=new RegExp(`(?<![\\w·])${code}(?![\\w·])`,'g');expect((rowsOne.match(pattern)?.length??0)+(two.match(pattern)?.length??0),code).toBe(1);}
  for(const {piece} of left)expect(two).toContain(piece.name);
  for(const {piece} of composed.pageRows.slice(1))expect(two).not.toContain(` ${piece.name} `);
 },60000);
 it('un listado mucho más largo que la hoja sigue pasando entero a la hoja 2',()=>{
  const f=longer(bajo(),45),composed=composeA4(single(f),f,fonts);
  expect(composed.detailMode).toBe('full');expect(composed.pageRows).toEqual([]);expect(composed.notice?.join(' ')).toContain('sigue en la hoja 1b.');
 });
});

describe('SAL-09 · fila agrupada con nombres distintos',()=>{
 it('«Agrupar componentes iguales» imprime todos los nombres: «Techo / Piso ×2»',async()=>{
  const project=createDemo();project.furniture=[project.furniture[0]];const f=project.furniture[0];
  f.groupIdentical=true;f.presentation={guide:{mode:'exterior',hiddenPieceIds:[],sharedCamera:true,observations:''}};
  const base=f.pieces.find(p=>p.name==='Base')!,tapa=f.pieces.find(p=>p.name==='Tapa')!;
  expect(base.definition).toBe(tapa.definition);
  base.name='Piso';tapa.name='Techo';
  const row=listRows(f).find(r=>r.piece.memberIds.includes(base.id))!;
  expect(row.piece.memberIds).toEqual(expect.arrayContaining([base.id,tapa.id]));expect(row.piece.quantity).toBe(2);
  expect(row.piece.name.split(' / ').sort()).toEqual(['Piso','Techo']);
  expect(exportTableTsv(project).text).toContain(`\t${row.piece.name}\t`);
  expect(pdftotext((await createOfflinePdfPages(project,regular,mono)).bytes)).toContain(row.piece.name);
  // The same name twice (also with other spaces or case) prints once.
  tapa.name=' piso ';
  expect(listRows(f).find(r=>r.piece.memberIds.includes(base.id))!.piece.name).toBe('Piso');
  // Without grouping each piece keeps its own row and name.
  f.groupIdentical=false;base.name='Piso';tapa.name='Techo';
  expect(listRows(f).map(r=>r.piece.name)).toEqual(expect.arrayContaining(['Piso','Techo']));
 });
});

describe('SAL-11 · medidas sin separador de miles en todo el PDF',()=>{
 it('el listado, el corte y los herrajes usan «2400», nunca «2.400»',async()=>{
  const f=placard();f.pieces[0].dimensions=[2400,600,18];
  const project=single(f),text=pdftotext((await createOfflinePdfPages(project,regular,mono,undefined,{[f.pieces[0].id]:{text:'TEST-18',board:'TEST-18',edgeMap:[1,1,0,0],principal:'EDGE-P',secondary:null,base:2400,height:600}})).bytes);
  expect(text).toContain('2400');expect(text).not.toMatch(/\b\d\.\d{3}\b/);
 });
});
