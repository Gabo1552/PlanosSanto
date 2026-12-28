import {describe,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {box,createDemo} from '../lib/demo';
import {sheetCaption} from '../lib/sheet';
import {boardLine,createOfflinePdfPages,type OrderReference} from '../sketchup_offline/ui/pdf';

// 0.8.60 · Hoja más simple: el corte se imprime solo cuando no es el Largo × Ancho de la fila, y los avisos técnicos una sola vez.
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
function cabinet(count:number){
 const project=createDemo();project.furniture=[project.furniture[0]];const f=project.furniture[0],template=f.pieces[0];
 f.presentation={guide:{mode:'interior',hiddenPieceIds:[],sharedCamera:true,observations:''}};f.notes=[];
 f.pieces=Array.from({length:count},(_,i)=>({...template,warnings:[],id:`pieza/${i}`,definition:`def-${i}`,code:`P${String(i+1).padStart(2,'0')}`,name:`Estante ${i+1}`,dimensions:[720+i,560,18] as [number,number,number],mesh:box(18,560,720+i)}));
 return project;
}
const board=(base:number,height:number):OrderReference=>({text:'PLACA-18 / 18 mm',board:'PLACA-18 / 18 mm',edgeMap:[1,0,0,0],principal:'CANTO-A',secondary:null,base,height});
async function sheets(project:ReturnType<typeof cabinet>,references?:Record<string,OrderReference>){
 const {bytes,pages}=await createOfflinePdfPages(project,regular,mono,undefined,references),dir=mkdtempSync(join(tmpdir(),'ps-0860-'));
 try{const path=join(dir,'g.pdf');writeFileSync(path,bytes);return pages.map((_,i)=>execFileSync('pdftotext',['-raw','-f',String(i+1),'-l',String(i+1),path,'-'],{encoding:'utf8'}).replace(/\s+/g,' '));}
 finally{rmSync(dir,{recursive:true,force:true});}
}
describe('0.8.60 · hoja más simple',()=>{
 it('el corte se calla solo cuando se lee igual que el Largo × Ancho de la fila',()=>{
  expect(boardLine(board(720,560),[720,560,18])).toBe('PLACA-18 / 18 mm');
  expect(boardLine(board(560,720),[720,560,18])).toBe('PLACA-18 / 18 mm · corte 560 × 720');
  expect(boardLine(board(720,559.5),[720,560,18])).toBe('PLACA-18 / 18 mm · corte 720 × 559,5');
 });
 it('hoja 1: calla los cortes repetidos y deja el que es distinto',async()=>{
  const project=cabinet(3),pieces=project.furniture[0].pieces;
  const [page]=await sheets(project,Object.fromEntries(pieces.map((p,i)=>[p.id,i===2?board(700,560):board(720+i,560)])));
  expect(page.match(/corte/g)).toHaveLength(1);expect(page).toContain('PLACA-18 / 18 mm · corte 700 × 560');
  for(const value of ['PLACA-18 / 18 mm 720 560 18 1','PLACA-18 / 18 mm 721 560 18 1'])expect(page).toContain(value);
 });
 it('hoja 2: la columna Corte aparece solo si algún corte es distinto',async()=>{
  const project=cabinet(40),pieces=project.furniture[0].pieces,equal=Object.fromEntries(pieces.map((p,i)=>[p.id,board(720+i,560)]));
  const same=(await sheets(project,equal)).slice(1).join(' ');expect(same).toContain('Cantos');expect(same).not.toContain('Corte');expect(same).toContain('P40 Estante 40 759 560 18 1');
  const other=(await sheets(project,{...equal,[pieces[5].id]:board(700,560)})).slice(1).join(' ');expect(other).toContain('Corte Cantos');expect(other).toContain('700 × 560');
 });
 it('mm, «no medir» y la vista se dicen una sola vez por hoja; sin nada que anotar no hay título suelto',async()=>{
  const [page]=await sheets(cabinet(3));
  expect(page.match(/medidas en mm/gi)).toHaveLength(1);expect(page.match(/no medir/gi)).toHaveLength(1);expect(page.match(/INTERIOR/g)).toHaveLength(1);
  for(const gone of ['COTAS EN mm','TOTALES DEL MUEBLE','PIEZAS EN LA TABLA','297 × 210','NOTAS Y OBSERVACIONES'])expect(page).not.toContain(gone);
  expect(page).toContain('Imprimir al 100 %');
 });
 it('lo que el dibujo no dice solo se sigue avisando',async()=>{
  const hidden=cabinet(3),f=hidden.furniture[0];f.dimensionDisplay={hiddenTotals:['alto','ancho','profundidad']};
  expect((await sheets(hidden))[0]).toContain('COTAS OCULTAS · MEDIDAS EN LA TABLA');
  expect(sheetCaption(f,'back',[],[{hidden:true}])).toBe('COTAS OCULTAS · MEDIDAS EN LA TABLA · TRAZOS: PIEZA TAPADA');
  // Con las dos vistas, las cotas van en la exterior: la interior no dice que están ocultas.
  f.presentation!.guide!.mode='both';expect(sheetCaption(f,'back',[])).toBe('');
  const covered=cabinet(3),g=covered.furniture[0];g.presentation!.guide!.hiddenPieceIds=[g.pieces[2].id];
  expect((await sheets(covered))[0]).toContain('Las piezas ocultas en la vista interior permanecen incluidas en el listado.');
 });
});
