import {describe,it,expect} from 'vitest';
import {createDemo,demoDocument} from '../lib/demo';
import {withNaming} from '../lib/naming';
import {frontCamera,makeScene} from '../lib/scene';
import {bench as benchFixture} from './synthetic-furniture';
import type {RawDocument} from '../lib/model';
import {editsFor,keepWindowEdits,mergeGuide,readNames,type Guide} from '../sketchup_offline/ui/guide';
import {pieceCovered} from '../sketchup_offline/ui/pieceCovered';

// 0.8.50 · Muebles: nombres cambiados en SketchUp después de guardar y pieza tapada en el visor. Fixtures sintéticos.
const ids=['modulo','mesa'];
function saved():Guide{
  const first:Guide={version:1,revision:3,selection:ids,furniture:editsFor(createDemo(),{})};
  return {...first,furniture:editsFor(keepWindowEdits({document:demoDocument,guide:first,fingerprint:'h'},ids,undefined,{},'').project,{})};
}
const meta=(originalName:string,appliedName:string)=>({persistentId:'9',instancePath:['modulo','m-base'],originalName,appliedName,definitionName:originalName,hidden:false,effectiveVisible:true,tag:'',
  material:null,worldTransform:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],warnings:[]});
const guideName=(guide:Guide)=>guide.furniture[0].pieces.find(p=>p.id==='m-base')!.name;
function renamed(guide:Guide,name='Base con zócalo',applied=guideName(guide)):RawDocument{
  const document=structuredClone(demoDocument),node=document.furniture[0].children.find(n=>n.id==='m-base')!;
  node.name=name;node.metadata=meta(name,applied);
  return document;
}
const base=(project:{furniture:{id:string;pieces:{id:string;name:string;code:string}[]}[]})=>project.furniture.find(f=>f.id==='modulo')!.pieces.find(p=>p.id==='m-base')!;

describe('una pieza renombrada en SketchUp después de guardar',()=>{
  it('la guía toma el nombre nuevo con su mismo código y recuerda el anterior',()=>{
    const guide=saved(),merged=mergeGuide(renamed(guide),guide);
    expect(base(merged.project).name).toBe('Base con zócalo');
    expect(base(merged.project).code).toBe(guide.furniture[0].pieces.find(p=>p.id==='m-base')!.code);
    expect(merged.renamed).toEqual({modulo:[{id:'m-base',base:guideName(guide)}]});
  });
  it('con obra y módulo, el nombre nuevo no acumula prefijos',()=>{
    const guide=saved(),document=renamed(guide,'VF M01 Base nueva'),kept=keepWindowEdits({document,guide,fingerprint:'h'},ids,undefined,{},'VF');
    expect(base(kept.project).name).toMatch(/^VF M\d+ Base nueva$/);expect(kept.changed).toBe(true);
  });
  it('un nombre escrito en la ventana le gana al de SketchUp y no se avisa',()=>{
    const guide=saved(),project=mergeGuide(demoDocument,guide).project,names=readNames(project);
    project.furniture[0]=withNaming(project.furniture[0],'',undefined,{id:'m-base',base:'Escrito en la ventana'});
    const kept=keepWindowEdits({document:renamed(guide),guide,fingerprint:'h'},ids,project,{},'',undefined,names);
    expect(base(kept.project).name).toBe('Escrito en la ventana');expect(kept.renamed.modulo||[]).toEqual([]);
  });
  it('sin tocar esa pieza, una guía con otras ediciones también toma el nombre nuevo',()=>{
    const guide=saved(),project=mergeGuide(demoDocument,guide).project,names=readNames(project);
    project.furniture[0]=withNaming(project.furniture[0],'',undefined,{id:'m-tapa',base:'Tapa editada'});
    const kept=keepWindowEdits({document:renamed(guide),guide,fingerprint:'h'},ids,project,{},'',undefined,names);
    expect(base(kept.project).name).toBe('Base con zócalo');expect(kept.renamed.modulo).toHaveLength(1);
    expect(kept.project.furniture[0].pieces.find(p=>p.id==='m-tapa')!.name).toBe('Tapa editada');
  });
  it('un nombre distinto que no escribió Planos Santo no se toca, y lo recién guardado gana',()=>{
    const guide=saved();
    expect(base(mergeGuide(renamed(guide,'Otro','Nombre de otra guía'),guide).project).name).toBe(guideName(guide));
    const own=mergeGuide(renamed(guide),guide,'all');expect(base(own.project).name).toBe(guideName(guide));expect(own.renamed).toEqual({});
  });
});

describe('pieza tapada en el visor',()=>{
  it('dice que está tapada solo si otra pieza se dibuja sobre su código',()=>{
    const bench=benchFixture(),first=(id:string)=>makeScene(bench,{camera:frontCamera(bench),explosion:0,frame:'sphere',labels:new Set([id]),notes:false,dimensions:false});
    const covered=(id:string)=>pieceCovered(first(`BANCO/${id}`),`BANCO/${id}`);
    expect(covered('divisor')).toBe(true);expect(covered('fondo')).toBe(true);
    expect(covered('puerta-izq')).toBe(false);expect(covered('puerta-der')).toBe(false);expect(covered('tapa')).toBe(false);
    expect(pieceCovered(first('BANCO/divisor'),undefined)).toBe(false);expect(pieceCovered({faces:[],labels:[]},'m-base')).toBe(false);
  });
});
