import {describe,expect,it} from 'vitest';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {A4FitError,composeA4,createOfflinePdf,createOfflinePdfPages,metricFont,type A4FitKind,type OrderReference} from '../sketchup_offline/ui/pdf';
import {fixPlace} from '../sketchup_offline/ui/a4Fix';
import {needsSavedGuide,noteNotices,viewWarnings} from '../sketchup_offline/ui/exportChecks';
import {layoutWarnings,makeScene} from '../lib/scene';
import {dimensionCaption} from '../lib/dimensions';
import {createDemo,box} from '../lib/demo';
import type {Project} from '../lib/model';

// 0.8.50 · Planos A4 (hallazgos 2 a 9). Muebles SINTÉTICOS (lib/demo.ts); no es SketchUp.
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
const fonts={regular:metricFont(regular),mono:metricFont(mono)};
function text(bytes:Uint8Array){const dir=mkdtempSync(join(tmpdir(),'ps-0850-'));try{const path=join(dir,'hoja.pdf');writeFileSync(path,bytes);return execFileSync('pdftotext',['-raw',path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');}finally{rmSync(dir,{recursive:true,force:true});}}
const guide=(mode:'interior'|'both'|'exterior',hiddenPieceIds:string[]=[])=>({guide:{mode,hiddenPieceIds,sharedCamera:true,observations:'',modeChosen:true as const}});
/** The first furniture with a note on a piece hidden in the interior view. */
function hiddenNote(mode:'interior'|'both'='interior',count=1):Project{
 const project=createDemo(),f=project.furniture[0],hidden=f.pieces.slice(0,count);
 f.presentation=guide(mode,hidden.map(p=>p.id));f.notes=hidden.map((p,i)=>({id:crypto.randomUUID(),pieceId:p.id,anchor:[0,0,0],position:[100,100],text:`Bisagra a 90 mm ${i+1}`}));
 return project;
}
/** `count` distinct boards, stacked and hidden in the interior view: only the list grows. */
function many(count:number,name=(i:number)=>`Pieza ${i+1}`):Project{
 const project=createDemo();project.furniture=[project.furniture[0]];const f=project.furniture[0],template=f.pieces[0];
 f.pieces=Array.from({length:count},(_,i)=>({...template,definition:undefined,id:`p/${i}`,code:`P${String(i+1).padStart(2,'0')}`,name:name(i),mesh:box(18,300+i,700),dimensions:[700,300+i,18] as [number,number,number]}));
 f.presentation=guide('interior',f.pieces.slice(1).map(p=>p.id));return project;
}
const board=(name:string,edgeMap:[number,number,number,number]=[1,1,0,2]):OrderReference=>({text:name,board:name,edgeMap,principal:'EDGE-P',secondary:'EDGE-S',base:700,height:300}) as OrderReference;

describe('3 · una nota de una pieza que no se ve no frena el PDF',()=>{
 it('exporta todos los muebles, imprime el texto de la nota y avisa cuál es',async()=>{
  const project=hiddenNote(),f=project.furniture[0],before=JSON.stringify(project);
  const {bytes,pages}=await createOfflinePdfPages(project,regular,mono);
  expect(pages.map(p=>p.furnitureId)).toEqual(project.furniture.map(p=>p.id));
  expect(text(bytes)).toContain('1 · P01 · Bisagra a 90 mm 1 (la pieza no se ve en el dibujo)');
  expect(noteNotices(pages)).toBe(`${f.name}: Nota 1 (P01 ${f.pieces[0].name}) sin flecha: su pieza no se ve en Interior. El texto sale igual en la hoja.`);
  expect(JSON.stringify(project)).toBe(before);
 });
 it('con Exterior + interior la nota sale con flecha en la exterior y no hay aviso',async()=>{
  const project=hiddenNote('both'),{bytes,pages}=await createOfflinePdfPages(project,regular,mono);
  expect(noteNotices(pages)).toBe('');expect(text(bytes)).not.toContain('no se ve en el dibujo');
 });
 it('una pieza visible no cambia y un interior vacío sigue frenando',async()=>{
  const project=hiddenNote(),f=project.furniture[0];f.presentation=guide('interior');
  expect(noteNotices((await createOfflinePdfPages(project,regular,mono)).pages)).toBe('');
  f.presentation=guide('interior',f.pieces.map(p=>p.id));await expect(createOfflinePdf(project,regular,mono)).rejects.toMatchObject({kind:'view'});
 });
 it('resume varias notas y varios muebles',()=>{
  const f=hiddenNote('interior',5).furniture[0],notice=makeScene(f,{view:'back',layout:'sheet'}).warnings.find(w=>/sin flecha/.test(w))!;
  expect(notice).toMatch(/^Notas 1 \(P01 .+\), 2 \(P02 .+\), 3 \(P03 .+\) y 2 más sin flecha: sus piezas no se ven en Interior\./);
  const page=(name:string)=>({name,notices:['Vista interior: otra cosa',notice]});
  expect(noteNotices([page('A'),page('B'),page('C')])).toBe(`A: ${notice} B: ${notice} Y 1 mueble más con notas sin flecha.`);expect(noteNotices([{name:'A'}])).toBe('');
 });
});

describe('4 · la hoja 2 dice por qué no hay placa',()=>{
 it('opción apagada: no dice «sin placa»; opción prendida: la pieza quedó fuera de Maderera',async()=>{
  const project=many(45),off=text(await createOfflinePdf(project,regular,mono));
  expect(off).toContain('Placa y cantos: no se imprimen');expect(off).not.toContain('no se imprimen · 45');expect(off).not.toMatch(/sin placa/i);expect(off).not.toContain('agrupado por placa');expect(off).not.toContain('AGRUPADO POR PLACA');
  const on=text(await createOfflinePdf(project,regular,mono,undefined,{[project.furniture[0].pieces[0].id]:board('TEST-18')}));
  expect(on).toContain('Fuera de Maderera, sin placa · 44 piezas');expect(on).toContain('agrupado por placa');
  // The option is on and no piece of this furniture is in Maderera: it is not «no se imprimen».
  const none=text(await createOfflinePdf(project,regular,mono,undefined,{}));expect(none).toContain('Fuera de Maderera, sin placa · 45 piezas');expect(none).not.toContain('no se imprimen');
 },30000);
});

describe('5 · «Ir a corregir» sabe adónde ir, o no aparece',()=>{
 const project=createDemo(),f=project.furniture[0];
 const at=(kind:A4FitKind,extra:{reason?:string;action?:string;character?:string}={},source=project)=>fixPlace(new A4FitError(undefined,{furniture:source.furniture[0].name,furnitureId:source.furniture[0].id,reason:extra.reason||'x',kind,action:extra.action,character:extra.character}),source);
 it('cada motivo lleva a su control',()=>{
  expect(at('legend')).toEqual({place:'observations'});expect(at('scale')).toEqual({place:'views'});expect(at('scale',{action:'Reducí el zoom o la cantidad de cotas y etiquetas.'})).toEqual({place:'zoom'});
  expect(at('header',{reason:'El nombre del mueble no entra en el encabezado.'})).toEqual({place:'furniture',field:'name'});
  expect(at('order')).toEqual({place:'furniture',field:'group'});expect(at('table')).toEqual({place:'furniture',field:'codes'});
  const unnamed=createDemo();unnamed.furniture[0].pieces[2].name=' ';expect(at('names',{},unnamed)).toEqual({place:'furniture',field:'piece',pieceId:unnamed.furniture[0].pieces[2].id});
 });
 it('sin campo que lo arregle no hay destino',()=>{
  expect(at('header',{reason:'El nombre del proyecto no entra en el encabezado.'})).toBeUndefined();expect(at('size')).toBeUndefined();expect(at('empty')).toBeUndefined();
  expect(fixPlace(new A4FitError(undefined,{reason:'x',kind:'legend'}),project)).toBeUndefined();
 });
 it('un carácter que no se puede imprimir lleva a donde está escrito',()=>{
  const glyph=(change:(p:Project)=>void)=>{const p=createDemo();change(p);return at('glyph',{character:'漢'},p);};
  expect(glyph(p=>{p.furniture[0].presentation={guide:{mode:'interior',hiddenPieceIds:[],sharedCamera:true,observations:'漢'}};})).toEqual({place:'observations'});
  expect(glyph(p=>{p.furniture[0].notes=[{id:'n1',pieceId:f.pieces[0].id,anchor:[0,0,0],position:[1,1],text:'漢'}];})).toEqual({place:'note',noteId:'n1'});
  expect(glyph(p=>{p.furniture[0].pieces[1].name='漢';})).toEqual({place:'furniture',field:'piece',pieceId:f.pieces[1].id});
  expect(glyph(p=>{p.furniture[0].name='漢';})).toEqual({place:'furniture',field:'name'});expect(glyph(()=>{})).toBeUndefined();
 });
 it('los motivos reales del dibujo tienen destino: zoom y piezas ocultas',()=>{
  const failure=(change:(p:Project)=>void)=>{const p=createDemo();change(p);try{composeA4(p,p.furniture[0],fonts);}catch(error){return fixPlace(error as A4FitError,p);}throw new Error('Se esperaba un bloqueo');};
  expect(failure(p=>{p.furniture[0].presentation=guide('interior',p.furniture[0].pieces.map(x=>x.id));})).toEqual({place:'hidden'});
  expect(failure(p=>{p.furniture[0].presentation=guide('exterior');p.furniture[0].zoom=3;})).toEqual({place:'zoom'});
 });
 it('un nombre de archivo demasiado largo dice dónde se cambia',async()=>{
  const p=createDemo();p.name='Proyecto de cocina integral con isla central, alacenas superiores, despensa, lavadero, vestidor y placard del dormitorio principal';
  await expect(createOfflinePdf(p,regular,mono)).rejects.toMatchObject({kind:'header',action:'Acortá el nombre del archivo de SketchUp.'});
 });
});

describe('7 · el consejo del listado alcanza por sí solo',()=>{
 const fit=(project:Project,references?:Record<string,OrderReference>)=>composeA4(project,project.furniture[0],fonts,references);
 it('acortar los nombres que nombra deja el listado en una hoja',()=>{
  const project=many(26,i=>i%9===0?`Pieza ${i+1} con un nombre bastante más largo que la columna`:`Pieza ${i+1}`),action=fit(project).fit!.action;
  expect(action).toMatch(/^Acortá los nombres más largos: P\d+(, P\d+)*\.$/);
  for(const code of action.match(/P\d+/g)!)project.furniture[0].pieces.find(p=>p.code===code)!.name='Corto';
  expect(fit(project).detailSheets).toBeUndefined();
 });
 it('si nada alcanza dice separar el mueble, aunque haya nombres largos y placas',()=>{
  const project=many(60,i=>i===0?'Pieza con un nombre bastante más largo que la columna':`Pieza ${i+1}`),references=Object.fromEntries(project.furniture[0].pieces.map(p=>[p.id,board('TEST-18')]));
  expect(fit(project,references).fit!.action).toBe('Separá el mueble en dos grupos de SketchUp para imprimir cada uno en su hoja.');
 });
 it('apagar placa y cantos se aconseja solo si con eso entra',()=>{
  const project=many(22),references=Object.fromEntries(project.furniture[0].pieces.map(p=>[p.id,board('TEST-18')]));
  expect(fit(project,references).fit!.action).toBe('Desactivá «Imprimir placa y cantos» en Opciones de guardado.');expect(fit(project).detailSheets).toBeUndefined();
 });
});

describe('8 · leyenda de cantos',()=>{
 const legend=(references:OrderReference[])=>{const project=createDemo(),f=project.furniture[0];return composeA4(project,f,fonts,Object.fromEntries(references.map((r,i)=>[f.pieces[i].id,r]))).legendLines.flat().map(line=>typeof line==='string'?line:JSON.stringify(line)).join(' ');};
 it('sin jerga y sin placas vacías',()=>{
  const value=legend([board('MEL-18'),{...board('FON-3 / 3 mm',[0,0,0,0]),principal:null,secondary:null} as OrderReference,{...board('ROB-18'),principal:'EDGE-R'} as OrderReference]);
  expect(value).toContain('Cantos por placa: MEL-18: 1 = EDGE-P, 2 = EDGE-S · ROB-18: 1 = EDGE-R, 2 = EDGE-S · 0 = sin canto.');
  expect(value).toContain('Lados: arriba, abajo, izquierda, derecha. Línea gruesa: canto 1; de trazos: canto 2.');
  expect(value).not.toMatch(/FON-3|TXT|Arr·Aba|principal|secundario/);
 });
 it('explica el trazo solo si algún lado lo lleva',()=>{
  const value=legend([board('MEL-18',[1,1,0,0])]);expect(value).toContain('Línea gruesa: lado con canto.');expect(value).not.toMatch(/trazos|EDGE-S/);
 });
});

describe('9 · sin datos engañosos',()=>{
 it('el pie cuenta las cotas que están en el dibujo',()=>{
  const total={total:'width' as const},f=createDemo().furniture[0];
  expect(dimensionCaption(f,[total as never,{} as never,{} as never])).toBe('COTAS EN mm · 1 TOTAL · 2 DE PIEZA');
  expect(dimensionCaption(f)).toBe('COTAS EN mm · TOTALES DEL MUEBLE · PIEZAS EN LA TABLA');
 });
 it('un aviso sale una sola vez y el del listado largo ya no aparece',()=>{
  expect(viewWarnings(['A','A','B'],['Interior: A','Exterior: C','El listado no cabe con los márgenes A4 definidos.'])).toEqual(['A','B','Exterior: C']);
  expect(viewWarnings([],layoutWarnings(many(60).furniture[0])).join()).not.toMatch(/listado/);
 });
});

it('2 · reconoce el freno de Ruby por guía sin guardar y no otros errores',()=>{
 const ruby=readFileSync('sketchup_offline/offline.rb','utf8'),message=/'(Guardá los cambios de la guía antes de leer[^']*)'/.exec(ruby)?.[1];
 expect(message).toBeTruthy();expect(needsSavedGuide(message!)).toBe(true);expect(needsSavedGuide('El modelo cambió. Actualizá la guía.')).toBe(false);
});
