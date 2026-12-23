import {describe,expect,it} from 'vitest';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {composeA4,createOfflinePdf,metricFont} from '../sketchup_offline/ui/pdf';
import {frontPieceIds,makeScene} from '../lib/scene';
import {sheetCaption} from '../lib/sheet';
import {box} from '../lib/demo';
import {identity,importDocument,type Project,type RawNode} from '../lib/model';

// 0.8.51 · Planos A4: la profundidad total con puertas se aclara en la hoja, sin cambiar la medida. Mueble SINTÉTICO.
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
const fonts={regular:metricFont(regular),mono:metricFont(mono)};
const piece=(id:string,name:string,size:[number,number,number],at:[number,number,number]):RawNode=>({id,name,kind:'component',definition:id,transform:[1,0,0,0,0,1,0,0,0,0,1,0,...at,1],mesh:box(...size),children:[]});
type Front={name:string;y?:number};
/** Cuerpo de 563 de fondo (560 + 3) y frentes de 18 por delante, salvo que `y` los meta adentro. */
function cabinet(fronts:Front[],mode:'interior'|'exterior'|'both'='interior',hiddenPieceIds:string[]=[]):Project{
 const width=796/Math.max(1,fronts.length);
 const project=importDocument({version:1,units:'mm',name:'Obra',furniture:[{id:'m',name:'Bajo',kind:'group',transform:identity(),children:[
  piece('izq','Lateral izq',[18,560,720],[0,0,0]),piece('der','Lateral der',[18,560,720],[782,0,0]),piece('piso','Piso',[764,560,18],[18,0,0]),
  piece('est','Estante',[764,500,18],[18,40,350]),piece('fondo','Fondo',[800,3,720],[0,560,0]),
  ...fronts.map(({name,y=-18},i)=>piece(`f${i}`,name,[width-4,18,716],[2+i*width,y,2]))]}]},'demo');
 project.furniture[0].presentation={guide:{mode,hiddenPieceIds,sharedCamera:true,observations:'',modeChosen:true}};
 return project;
}
const back=(project:Project)=>makeScene(project.furniture[0],{view:'back',layout:'sheet'});
const caption=(project:Project,view:'front'|'back'='back')=>sheetCaption(project.furniture[0],view,makeScene(project.furniture[0],{view,layout:'sheet'}).dimensions);
const doors=[{name:'Puerta izq'},{name:'Puerta der'}];

describe('4 · la profundidad con puertas se aclara, no cambia',()=>{
 it('el pie lo dice en el visor y en el PDF, con la misma medida',async()=>{
  const project=cabinet(doors),f=project.furniture[0];expect(frontPieceIds(f)).toHaveLength(2);
  expect(back(project).dimensions.find(d=>d.total==='profundidad')).toMatchObject({text:'profundidad 581 mm',valueMm:581});
  expect(caption(project)).toBe('INTERIOR · COTAS EN mm · TOTALES DEL MUEBLE · PIEZAS EN LA TABLA · PROF. CON PUERTAS');
  const dir=mkdtempSync(join(tmpdir(),'ps-0851-'));try{const path=join(dir,'h.pdf');writeFileSync(path,await createOfflinePdf(project,regular,mono));
   const text=execFileSync('pdftotext',['-raw',path,'-'],{encoding:'utf8'});expect(text.match(/PROF\. CON PUERTAS/g)).toHaveLength(1);expect(text).toContain('profundidad 581 mm');
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('nombra lo que tapa: frentes de cajón, o las dos cosas',()=>{
  expect(caption(cabinet([{name:'Frente cajón 1'},{name:'Frente cajón 2'}]))).toMatch(/ · PROF\. CON FRENTES$/);
  expect(caption(cabinet([{name:'Puerta'},{name:'Frente cajón'}]))).toMatch(/ · PROF\. CON PUERTAS Y FRENTES$/);
 });
 it('no aparece si la medida no cambia, si se dibujan o si la cota no está',()=>{
  expect(caption(cabinet([]))).not.toContain('PROF.');
  // Una puerta que asoma no se aclara si otra pieza dibujada llega igual de adelante: la medida es la misma sin ella.
  const flush=cabinet(doors);flush.furniture[0].pieces.find(p=>p.name==='Piso')!.transform[13]=-18;expect(caption(flush)).not.toContain('PROF.');
  expect(caption(cabinet(doors,'exterior'),'front')).not.toContain('PROF.');
  const both=cabinet(doors,'both');expect(caption(both,'front')).not.toContain('PROF.');expect(caption(both)).not.toContain('PROF.');
  const covered=cabinet(doors),drawn=covered.furniture[0].pieces.find(p=>p.name==='Estante')!.id;covered.furniture[0].presentation!.guide!.hiddenPieceIds=[drawn];expect(caption(covered)).not.toContain('PROF.');
  const off=cabinet(doors);off.furniture[0].dimensionDisplay={hiddenTotals:['profundidad']};expect(caption(off)).not.toContain('PROF.');
 });
 it('no mueve ni cambia ninguna cota de la hoja',()=>{
  const project=cabinet(doors),scene=composeA4(project,project.furniture[0],fonts).scenes[0].scene;
  expect(scene.dimensions.map(d=>d.text).sort()).toEqual(['alto 720 mm','ancho 800 mm','profundidad 581 mm']);
 });
});
