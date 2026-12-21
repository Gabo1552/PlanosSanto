import {describe,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOfflinePdfPages,exportTableTsv,sheetNumber,type OrderReference} from '../sketchup_offline/ui/pdf';
import {createDemo} from '../lib/demo';
import {mm,plainMm,type Project} from '../lib/model';

// SAL-01 / SAL-11 (0.8.42): medidas de 1000 mm o más con decimales. El PDF entero fallaba con «P03: una medida o
// cantidad no entra en su columna» y la hoja 2 imprimía «2.400» en Largo y «2400 × 600» en Corte.
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf');
const mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
function pdfText(bytes:Uint8Array,page?:number){
 const dir=mkdtempSync(join(tmpdir(),'ps-medidas-'));
 try{const path=join(dir,'guia.pdf');writeFileSync(path,bytes);return execFileSync('pdftotext',[...(page?['-f',String(page),'-l',String(page)]:[]),'-raw',path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');}
 finally{rmSync(dir,{recursive:true,force:true});}
}
/** Módulo bajo del demo, solo, con anchos (y espesores) largos y con decimales. */
function wide(values:number[]):Project{
 const project=createDemo();project.furniture=[project.furniture[0]];const f=project.furniture[0];
 f.presentation={guide:{mode:'exterior',hiddenPieceIds:[],sharedCamera:true,observations:''}};
 values.forEach((value,i)=>{const piece=f.pieces[i];piece.dimensions=[2364.5,value,i===3?10000:18];});
 return project;
}

describe('SAL-01: medidas de cuatro o más cifras con decimales en el PDF A4',()=>{
 it('el listado imprime 1200,5 · 1193,05 · 2364,5 · 10000 sin separador de miles y sin bloquear',async()=>{
  const project=wide([1200.5,1193.05,2364.5,10000]);
  const {bytes,pages}=await createOfflinePdfPages(project,regular,mono);
  expect(pages.map(p=>p.label)).toEqual(['1']);
  const text=pdfText(bytes);
  for(const value of ['2364,5','1200,5','1193,05','10000'])expect(text).toContain(value);
  expect(text).not.toMatch(/\b\d{1,3}\.\d{3}\b/);
 },60000);
 it('una medida que ni achicada entra en la hoja 1 manda el listado a la hoja 2 en vez de fallar',async()=>{
  const project=wide([1200.5,1193.05,2364.5,10000]);project.furniture[0].pieces[0].dimensions=[2364.5,123456.75,18];
  const {bytes,pages}=await createOfflinePdfPages(project,regular,mono);
  expect(pages.map(p=>p.label)).toEqual(['1a','1b']);
  expect(pages[0].fit?.detail).toMatch(/una medida o cantidad no entra en su columna del listado/);
  expect(pdfText(bytes,2)).toContain('123456,75');
 },60000);
 it('en la hoja 2 Largo y Corte usan el mismo formato: «2400» y «2400 × 600», nunca «2.400»',async()=>{
  const project=createDemo();project.furniture=[project.furniture[0]];const f=project.furniture[0];
  f.presentation={guide:{mode:'exterior',hiddenPieceIds:[],sharedCamera:true,observations:''}};
  f.pieces=Array.from({length:45},(_,i)=>({...f.pieces[0],definition:undefined,id:`g/${i}`,code:`P${String(i+1).padStart(2,'0')}`,name:`Pieza ${i+1}`,dimensions:[2400,600+i,18] as [number,number,number]}));
  const references=Object.fromEntries(f.pieces.map(p=>[p.id,{text:'MDF',board:'MDF 18',edgeMap:[1,1,0,0],principal:'PVC',secondary:null,base:2400,height:600} satisfies OrderReference]));
  const {bytes,pages}=await createOfflinePdfPages(project,regular,mono,undefined,references);
  expect(pages.length).toBeGreaterThan(1);
  const detail=pdfText(bytes,2);
  expect(detail).toContain('2400 × 600');expect(detail).toMatch(/P01 Pieza 1 2400 600 18 1/);
  expect(detail).not.toContain('2.400');
  expect(exportTableTsv(project,references).text).not.toContain('2.400');
 },60000);
 it('plainMm es el formato de las salidas; mm (pantalla) sigue agrupando miles',()=>{
  expect([1200.5,1193.05,2364.5,10000,2400,19.05,0].map(plainMm)).toEqual(['1200,5','1193,05','2364,5','10000','2400','19,05','0']);
  expect(mm(2400)).toBe('2.400');
 });
});

describe('SAL-10: numeración de hojas',()=>{
 it('«de N» cuenta las hojas del PDF y la etiqueta 1b se conserva cuando no es el número de página',()=>{
  expect(sheetNumber('1',1,1)).toBe('Hoja 1 de 1');expect(sheetNumber('2',2,2)).toBe('Hoja 2 de 2');
  expect(sheetNumber('1b',2,2)).toBe('Hoja 1b (2 de 2)');expect(sheetNumber('2',4,4)).toBe('Hoja 2 (4 de 4)');
 });
});
