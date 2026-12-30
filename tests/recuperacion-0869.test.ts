import {afterEach,describe,expect,it} from 'vitest';
import {demoDocument} from '../lib/demo';
import {DEFAULT_GUIDE,editsFor,mergeGuide,rememberFoldTable,scopeFold,type Guide} from '../sketchup_offline/ui/guide';
import {withNaming} from '../lib/naming';
import {copySource,offerText,recoveredText,type RecoveryCopy} from '../sketchup_offline/ui/recovery';

// 0.8.69 · Copia de recuperación: qué se arma con ella y qué dicen los avisos.
const EMPTY:Guide={version:1,revision:0,selection:[],furniture:[]};
const generated=(guide=EMPTY)=>({document:structuredClone(demoDocument),guide,fingerprint:'x'}) as never;
const copyOf=(furniture:RecoveryCopy['furniture'],extra:Partial<RecoveryCopy>={}):RecoveryCopy=>({kind:'own',from:'c:/obra/bajo.skp',missing:0,path:'c:/obra/bajo.skp',name:'bajo.skp',at:'2026-12-30T14:05:00',revision:0,workCode:'SC',furniture,...extra});

describe('copySource',()=>{
 it('devuelve lo que la ventana tenía: nombres, códigos, notas y vista',()=>{
  const {project}=mergeGuide(structuredClone(demoDocument),EMPTY),piece=project.furniture[0].pieces[0],f=project.furniture[0]=withNaming(project.furniture[0],'SC',undefined,{id:piece.id,base:'Lateral corto'});
  f.pieces[0].code='P40';f.explosion=0.2;f.presentation={...f.presentation,guide:{...DEFAULT_GUIDE,observations:'Armar en obra'}};
  const edits=editsFor(project,{},new Set([f.id])),back=copySource(generated(),copyOf([edits.find(e=>e.id===f.id)!]));
  expect(back.project.furniture.map(x=>x.id)).toEqual([f.id]);
  const same=back.project.furniture[0];
  expect(same.pieces.find(p=>p.id===piece.id)).toMatchObject({name:f.pieces[0].name,code:'P40'});expect(f.pieces[0].name).toContain('Lateral corto');
  expect(same.explosion).toBe(0.2);expect(same.presentation?.guide?.observations).toBe('Armar en obra');expect([...back.renumbered]).toEqual([f.id]);
 });
 it('manda lo de la copia sobre lo guardado y deja afuera los muebles que no estaban en ella',()=>{
  const {project}=mergeGuide(structuredClone(demoDocument),EMPTY),[a,b]=project.furniture;
  const old=editsFor(project,{},new Set()),saved:Guide={...EMPTY,revision:1,furniture:old};
  const mine=withNaming(a,'SC',undefined,{id:a.pieces[0].id,base:'De la copia'}),back=copySource(generated(saved),copyOf(editsFor({...project,furniture:[mine]},{},new Set()),{revision:1}));
  expect(back.project.furniture.map(f=>f.id)).toEqual([a.id]);expect(back.project.furniture[0].pieces.find(p=>p.id===a.pieces[0].id)!.name).toContain('De la copia');expect(b.id).not.toBe(a.id);
 });
 it('un mueble que ya no está en el modelo no rompe nada',()=>{
  const {project}=mergeGuide(structuredClone(demoDocument),EMPTY),edits=editsFor(project,{},new Set());
  const back=copySource(generated(),copyOf([edits[0],{...edits[1],id:'borrado'}]));
  expect(back.project.furniture.map(f=>f.id)).toEqual([edits[0].id]);
 });
});

describe('avisos',()=>{
 it('dicen cuándo, qué falta hacer y de qué archivo',()=>{
  expect(recoveredText(copyOf([]))).toBe('Volvió lo que no se había guardado el 30/12 a las 14:05. Guardá la guía para que quede en el archivo.');
  expect(recoveredText(copyOf([],{missing:2}))).toContain('2 muebles no están en este archivo: siguen en la copia. Probá abrir el autoguardado de SketchUp.');
  expect(offerText(copyOf([],{kind:'older'}))).toBe('Hay cambios sin guardar del 30/12 a las 14:05, pero la guía de este archivo se guardó después o en otra computadora.');
  expect(offerText(copyOf([],{kind:'changed'}))).toContain('pero los muebles cambiaron de medidas después.');
  expect(offerText(copyOf([],{kind:'other',name:''}))).toContain('de un modelo sin nombre, con estos mismos muebles.');
  expect(recoveredText(copyOf([],{at:'x'}))).toBe('Volvió lo que no se había guardado. Guardá la guía para que quede en el archivo.');
 });
});

describe('Agrupar por medidas',()=>{
 afterEach(()=>{scopeFold(undefined);delete (globalThis as {localStorage?:unknown}).localStorage;});
 it('sigue puesto después de guardar el SKP, que le cambia el GUID al modelo',()=>{
  const data=new Map<string,string>();(globalThis as {localStorage?:unknown}).localStorage={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};
  const doc=(modelGuid:string)=>({...structuredClone(demoDocument),exporter:{name:'Planos Santo Ruby',version:'0.8.69',sketchupVersion:'26',modelGuid,modelName:'Cocina',exportedAt:'2026-12-30T10:00:00.000Z',selectionPaths:['modulo'],reviewed:true,warnings:[]}}) as unknown as typeof demoDocument;
  scopeFold('c:/obra/cocina.skp');rememberFoldTable('c:/obra/cocina.skp','modulo',true);
  for(const guid of ['antes','despues'])expect(mergeGuide(doc(guid),EMPTY).project.furniture.find(f=>f.id==='modulo')!.presentation?.guide?.foldTable).toBe(true);
  scopeFold('c:/obra/otra.skp');expect(mergeGuide(doc('despues'),EMPTY).project.furniture.find(f=>f.id==='modulo')!.presentation?.guide?.foldTable).toBeUndefined();
 });
});
