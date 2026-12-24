import {describe,expect,it,vi} from 'vitest';
import {PDFPage} from 'pdf-lib';
import {readFileSync} from 'node:fs';
import {composeA4,createOfflinePdf,createOfflinePdfPages,metricFont} from '../sketchup_offline/ui/pdf';
import {noteNotices} from '../sketchup_offline/ui/exportChecks';
import {exteriorSeen,makeScene,notesWithoutArrow} from '../lib/scene';
import {allDimensions} from './helpers/cotas';
import {bench,chest,wardrobe,wardrobeRun} from './synthetic-furniture';
import type {Furniture,Project} from '../lib/model';

// 0.8.54 · Exterior: notas, códigos y cotas por pieza solo de lo que se ve. Muebles SINTÉTICOS; no es SketchUp.
const fonts={regular:metricFont(readFileSync('sketchup_offline/assets/DejaVuSans.ttf')),mono:metricFont(readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf'))};
type Mode='exterior'|'interior'|'both';
const mode=(f:Furniture,value:Mode,hiddenPieceIds:string[]=[]):Furniture=>({...f,groupIdentical:false,presentation:{hideIds:false,guide:{mode:value,hiddenPieceIds,sharedCamera:true,observations:''}}});
const note=(f:Furniture,name:RegExp,anchor?:[number,number,number])=>{const p=f.pieces.find(p=>name.test(p.name))!,v=p.mesh.vertices[0];return {id:crypto.randomUUID(),pieceId:p.id,anchor:anchor||[...v] as [number,number,number],position:[100,100] as [number,number],text:`Nota de ${p.name}`};};
const sheet=(f:Furniture,view:'front'|'back')=>makeScene(f,{view,layout:'sheet'});
const names=(f:Furniture,ids:Iterable<string>)=>[...new Set([...ids].map(id=>f.pieces.find(p=>p.id===id)!.name))].sort();

describe('qué se ve en Exterior',()=>{
 it('las puertas y los frentes tapan el armado; los costados y la tapa se ven',()=>{
  expect(names(bench(),exteriorSeen(mode(bench(),'both')).points.keys())).toEqual(['Lateral','Puerta','Tapa','Zócalo']);
  const f=mode(wardrobe(),'both'),seen=exteriorSeen(f).points;
  expect([...seen.keys()].filter(id=>/estante|divisor|fondo|piso/.test(id))).toEqual([]);
  expect([...seen.keys()]).toEqual(expect.arrayContaining(['PLACARD/puerta-izq','PLACARD/puerta-der']));
  expect([...exteriorSeen(mode(chest(),'both')).points.keys()].filter(id=>/cajon/.test(id))).toEqual([1,2,3,4].map(i=>`CAJONERA/cajon-${i}/frente`));
 });
 it('sin las puertas se ven los estantes, el divisor y el fondo',()=>{
  const base=wardrobe(),f=mode({...base,pieces:base.pieces.filter(p=>!/puerta/.test(p.id))},'both'),seen=exteriorSeen(f).points;
  for(const id of ['PLACARD/estante-izq-0','PLACARD/estante-der-2','PLACARD/divisor','PLACARD/fondo'])expect(seen.has(id),id).toBe(true);
 });
 it('60 piezas: pocos milisegundos',()=>{
  const f=mode(wardrobeRun(4),'both');expect(f.pieces.length).toBeGreaterThanOrEqual(60);
  exteriorSeen(mode(wardrobeRun(4),'both'));// carga
  const times=Array.from({length:7},()=>{const g=mode(wardrobeRun(4),'both');makeScene(g,{layout:'sheet',labels:false,notes:false});const at=performance.now();exteriorSeen(g);return performance.now()-at;}).sort((a,b)=>a-b);
  console.info(`exteriorSeen ${f.pieces.length} piezas: ${times[3].toFixed(1)} ms`);
  expect(times[3]).toBeLessThan(100);
 });
});

describe('Exterior dibuja solo lo que se ve',()=>{
 it('códigos: ninguno de una pieza tapada, y todos en Interior',()=>{
  const f=mode(wardrobe(),'both'),seen=exteriorSeen(f).points;
  expect(sheet(f,'front').labels.map(l=>l.pieceId).sort()).toEqual([...seen.keys()].sort());
  const inner=new Set(sheet(f,'back').labels.map(l=>l.pieceId));
  expect(f.pieces.filter(p=>!seen.has(p.id)&&!inner.has(p.id))).toEqual([]);
 });
 it('la línea de cada código llega a una parte visible de su pieza',()=>{
  const f=mode(wardrobe(),'both'),scene=sheet(f,'front');
  for(const l of scene.labels)expect(exteriorSeen(f).covered(l.pieceId,{x:(l.anchor.x-scene.origin.x)/scene.scale+scene.cx,y:(scene.origin.y-l.anchor.y)/scene.scale+scene.cy}),l.code).toBe(false);
 });
 it('cotas por pieza: solo de lo visible; las totales no cambian',()=>{
  const f=mode(wardrobe(),'both'),seen=exteriorSeen(f).points,totals=(g:Furniture)=>sheet(g,'front').dimensions.filter(d=>d.total).map(d=>`${d.total} ${d.valueMm}`).sort();
  const plain=totals(f);f.dimensionDisplay=allDimensions(f);
  const drawn=sheet(f,'front').dimensions;
  expect(drawn.filter(d=>!d.total).length).toBeGreaterThan(0);expect(drawn.filter(d=>!d.total&&!seen.has(d.pieceId))).toEqual([]);
  expect(plain).toHaveLength(3);expect(totals(f)).toEqual(plain);
 });
 it('una medida que comparten una pieza tapada y otra a la vista se acota en la que se ve',()=>{
  const base=bench(),f=mode(base,'exterior'),covered=f.pieces.find(p=>p.id==='BANCO/piso')!,front=f.pieces.find(p=>p.id==='BANCO/tapa')!;
  covered.dimensions=[...front.dimensions];f.pieces=[covered,...f.pieces.filter(p=>p!==covered)];covered.code='P00';
  f.dimensionDisplay={shownPieces:[{pieceId:covered.id,role:'largo'}]};
  expect(sheet(f,'front').dimensions.filter(d=>!d.total).map(d=>d.pieceId)).toEqual([front.id]);
 });
});

describe('ninguna nota se pierde en silencio',()=>{
 const project=(f:Furniture):Project=>({id:'p',name:'SINTÉTICO',source:'demo',createdAt:'',updatedAt:'',revision:0,furniture:[f]});
 it('con las dos vistas, la nota de un estante sale en Interior y no en Exterior',()=>{
  const f=mode(wardrobe(),'both');f.notes=[note(f,/Estante/),note(f,/Puerta/)];
  expect(sheet(f,'front').notes.map(n=>n.number)).toEqual([2]);expect(sheet(f,'back').notes.map(n=>n.number)).toEqual([1]);
  expect(notesWithoutArrow(f)).toEqual([]);expect(composeA4(project(f),f,fonts).notices.join()).not.toMatch(/sin flecha/);
 });
 it('solo Exterior: exporta, el texto sale y el aviso nombra la pieza',async()=>{
  const f=mode(wardrobe(),'exterior');f.notes=[note(f,/Estante/),note(f,/Puerta/)];const code=f.pieces.find(p=>p.id===f.notes[0].pieceId)!.code;
  expect(sheet(f,'front').notes.map(n=>n.number)).toEqual([2]);
  const {pages}=await createOfflinePdfPages(project(f),readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf'));
  expect(noteNotices(pages)).toBe(`${f.name}: Nota 1 (${code} Estante) sin flecha: su pieza no se ve en Exterior. El texto sale igual en la hoja. Para señalarla, imprimí también Interior.`);
  expect(composeA4(project(f),f,fonts).legendLines.join(' ')).toContain('(la pieza no se ve en el dibujo)');
 });
 it('tapada en Exterior y oculta en Interior: lo dice',()=>{
  const base=wardrobe(),shelf=base.pieces.find(p=>/Estante/.test(p.name))!,f=mode(base,'both',[shelf.id,'PLACARD/puerta-izq','PLACARD/puerta-der']);f.notes=[note(f,/Estante/)];
  expect(composeA4(project(f),f,fonts).notices.filter(n=>/sin flecha/.test(n))).toEqual([`Nota 1 (${shelf.code} Estante) sin flecha: su pieza no se ve en ninguna de las dos vistas. El texto sale igual en la hoja.`]);
 });
 it('un punto tapado de una pieza que se ve: con Interior va ahí; solo, la flecha llega a la parte visible',()=>{
  const f=mode(wardrobe(),'exterior'),side=f.pieces.find(p=>p.id==='PLACARD/divisor')!;
  // El lateral que mira a la cámara se ve por fuera; el otro solo asoma: se busca una nota tapada de una pieza visible.
  const seen=exteriorSeen(f),visible=f.pieces.filter(p=>seen.points.has(p.id)&&p.id!==side.id);
  const hiddenSpot=visible.flatMap(p=>p.mesh.vertices.map(v=>({p,v}))).find(({p,v})=>{const g={...f,notes:[{id:crypto.randomUUID(),pieceId:p.id,anchor:v,position:[100,100] as [number,number],text:'x'}],presentation:{...f.presentation,guide:{...f.presentation!.guide!,mode:'both' as const}}};return sheet(g,'front').notes.length===0;})!;
  expect(hiddenSpot).toBeTruthy();
  f.notes=[{id:crypto.randomUUID(),pieceId:hiddenSpot.p.id,anchor:hiddenSpot.v,position:[100,100],text:'x'}];
  const scene=sheet(f,'front'),target=scene.notes[0].target;expect(scene.notes).toHaveLength(1);expect(notesWithoutArrow(f)).toEqual([]);
  expect(seen.covered(hiddenSpot.p.id,{x:(target.x-scene.origin.x)/scene.scale+scene.cx,y:(scene.origin.y-target.y)/scene.scale+scene.cy})).toBe(false);
 });
});

it('PDF: todas las líneas de códigos y notas antes que todos los recuadros y círculos',async()=>{
 const f=mode(wardrobeRun(1),'interior');f.notes=[note(f,/Fondo/),note(f,/Lateral/)];
 const events:string[]=[],line=PDFPage.prototype.drawLine,circle=PDFPage.prototype.drawCircle,box=PDFPage.prototype.drawRectangle;
 const spies=[vi.spyOn(PDFPage.prototype,'drawLine').mockImplementation(function(this:PDFPage,o){if(Math.abs((o.color as {red:number}).red-31/255)<1e-6)events.push('línea');return line.call(this,o);}),
  vi.spyOn(PDFPage.prototype,'drawCircle').mockImplementation(function(this:PDFPage,o){events.push('círculo');return circle.call(this,o);}),
  vi.spyOn(PDFPage.prototype,'drawRectangle').mockImplementation(function(this:PDFPage,o){if(o?.borderWidth===.9)events.push('recuadro');return box.call(this,o);})];
 try{await createOfflinePdf({id:'p',name:'SINTÉTICO',source:'demo',createdAt:'',updatedAt:'',revision:0,furniture:[f]},readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf'));}finally{spies.forEach(s=>s.mockRestore());}
 const order=events.filter((e,i)=>e!==events[i-1]);
 expect(events.filter(e=>e==='recuadro').length).toBeGreaterThan(3);
 expect(order).toEqual(['línea','círculo','recuadro']);
});
