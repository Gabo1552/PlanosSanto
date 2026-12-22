import {describe,it,expect} from 'vitest';
import {createDemo,demoDocument} from '../lib/demo';
import {withNaming} from '../lib/naming';
import {guideViews,makeScene,sheetView} from '../lib/scene';
import type {Project,RawDocument} from '../lib/model';
import {ensureGuide,shownView} from '../sketchup_offline/ui/GuideViews';
import {editsFor,keepWindowEdits,mergeGuide,readNames,withoutCodeHistory,type Generated,type Guide} from '../sketchup_offline/ui/guide';

// 0.8.47: la guía abre en el interior con cotas, las guías viejas también, y un refresco automático no devuelve el
// nombre viejo a una pieza renombrada en SketchUp. Fixtures sintéticos de la demo; no ejecuta SketchUp.
const blank=():Guide=>({version:1,revision:0,selection:['modulo','mesa'],furniture:[]});
const generated=(document:RawDocument,guide=blank()):Generated=>({document,guide,fingerprint:'huella'});
const open=(document=demoDocument,guide=blank())=>keepWindowEdits(generated(document,guide),['modulo','mesa'],undefined,{},'');
type Mode={mode:'exterior'|'interior'|'both';modeChosen?:true};
function stored(mode:Mode):Guide{
 const project=createDemo();for(const f of project.furniture)f.presentation={guide:{...mode,hiddenPieceIds:[],sharedCamera:true,observations:''}};
 return {...blank(),revision:3,furniture:editsFor(project,{})};
}

describe('Interior con cotas por defecto (0.8.47)',()=>{
 it('una guía nueva muestra solo el interior, a todo el ancho y con los tres totales',()=>{
  const f=ensureGuide(createDemo().furniture[0]);
  expect(guideViews(f)).toEqual(['back']);expect(sheetView(f).width).toBe(640);expect(shownView(f,'front',false)).toBe('back');
  const totals=makeScene(f,{view:'back',layout:'sheet'}).dimensions.map(d=>d.role).sort();
  expect(totals).toEqual(['alto','ancho','profundidad']);
 });
 it('«Exterior + interior» guardado de fábrica abre como interior y no cuenta como cambio sin guardar',()=>{
  const guide=stored({mode:'both'}),merged=mergeGuide(demoDocument,guide).project;
  expect(merged.furniture.map(f=>f.presentation?.guide?.mode)).toEqual(['interior','interior']);
  const edits=editsFor(merged,{});
  for(const [i,edit] of edits.entries())expect(edit.presentation).toEqual(withoutCodeHistory(guide.furniture[i])!.presentation);
 });
 it('lo elegido a propósito se respeta: las dos vistas marcadas, o solo exterior',()=>{
  for(const mode of [{mode:'both',modeChosen:true},{mode:'exterior'}] as Mode[]){
   const guide=stored(mode),merged=mergeGuide(demoDocument,guide).project.furniture[0];
   expect(merged.presentation?.guide).toEqual(guide.furniture[0].presentation?.guide);
  }
 });
 it('el visor muestra lo elegido; con las dos vistas, la última pedida; al ocultar piezas, el interior',()=>{
  const f=createDemo().furniture[0],as=(mode:Mode['mode'])=>({...f,presentation:{guide:{mode,hiddenPieceIds:[],sharedCamera:true,observations:''}}});
  expect(shownView(as('exterior'),'back',false)).toBe('front');expect(shownView(as('exterior'),'front',true)).toBe('back');
  expect(shownView(as('both'),'front',false)).toBe('front');expect(shownView(as('both'),'back',false)).toBe('back');
 });
});

describe('Nombres al refrescar solo (0.8.47)',()=>{
 function renamedInSketchUp():RawDocument{
  const document=structuredClone(demoDocument);
  for(const id of ['m-tapa','m-base'])document.furniture[0].children.find(node=>node.id===id)!.name=`${id} renombrada en SketchUp`;
  return document;
 }
 const base=(project:Project,id:string)=>project.furniture[0].naming!.bases.find(b=>b.id===id)!.base;
 it('la pieza que no se tocó en la ventana toma el nombre de SketchUp; la editada conserva el suyo',()=>{
  const first=open(),source=structuredClone(first.project);
  source.furniture[0]=withNaming(source.furniture[0],'',undefined,{id:'m-base',base:'Base corregida'});
  const kept=keepWindowEdits(generated(renamedInSketchUp()),['modulo','mesa'],source,{},'',undefined,first.names);
  expect(base(kept.project,'m-tapa')).toBe('m-tapa renombrada en SketchUp');
  expect(kept.project.furniture[0].pieces.find(p=>p.id==='m-tapa')!.name).toBe('m-tapa renombrada en SketchUp');
  expect(base(kept.project,'m-base')).toBe('Base corregida');
  // El refresco siguiente sigue sabiendo cuál se editó: lo leído queda aparte de lo escrito en la ventana.
  const again=keepWindowEdits(generated(renamedInSketchUp()),['modulo','mesa'],kept.project,{},'',undefined,kept.names);
  expect(base(again.project,'m-base')).toBe('Base corregida');expect(base(again.project,'m-tapa')).toBe('m-tapa renombrada en SketchUp');
 });
 it('escribir la obra cambia el prefijo de todas, pero no las vuelve editadas',()=>{
  const first=open(),source=structuredClone(first.project);
  source.furniture=source.furniture.map(f=>withNaming(f,'VF','M01'));
  const kept=keepWindowEdits(generated(renamedInSketchUp()),['modulo','mesa'],source,{},'VF',undefined,first.names);
  expect(base(kept.project,'m-tapa')).toBe('m-tapa renombrada en SketchUp');
 });
 it('sin nombres leídos se conserva todo lo de la ventana, como en la 0.8.46',()=>{
  const first=open(),kept=keepWindowEdits(generated(renamedInSketchUp()),['modulo','mesa'],first.project,{},'');
  expect(readNames(kept.project)).toEqual(readNames(first.project));
 });
});
