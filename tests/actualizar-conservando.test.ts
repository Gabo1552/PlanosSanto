import {describe,it,expect} from 'vitest';
import {createDemo,demoDocument} from '../lib/demo';
import {withNaming} from '../lib/naming';
import type {Project,RawDocument,RawNode} from '../lib/model';
import {editsFor,keepWindowEdits,mergeGuide,type Generated,type Guide} from '../sketchup_offline/ui/guide';

// 0.8.46 (UX-04) «Actualizar y conservar cambios»: qué se conserva de lo editado en la ventana cuando el modelo cambió
// (piezas agregadas y borradas). Fixtures sintéticos de la demo; no ejecuta SketchUp.
// La guía guardada tal como queda después de generar (nombres por módulo y opciones de la hoja ya completas).
function saved():Guide{
  const first:Guide={version:1,revision:3,selection:['modulo','mesa'],furniture:editsFor(createDemo(),{})};
  const generatedOnce=keepWindowEdits({document:demoDocument,guide:first,fingerprint:'huella'},['modulo','mesa'],undefined,{},'');
  return {...first,furniture:editsFor(generatedOnce.project,{})};
}
const generated=(document:RawDocument,guide=saved()):Generated=>({document,guide,fingerprint:'huella-nueva'});
function windowProject(guide:Guide):Project{
  const project=mergeGuide(demoDocument,guide).project;
  const index=project.furniture.findIndex(f=>f.id==='modulo');
  // El nombre de una pieza se edita como en la tabla de Muebles: por su base (withNaming).
  const modulo=project.furniture[index]=withNaming(project.furniture[index],'',undefined,{id:'m-base',base:'Base corregida'});
  // Lo editado sin guardar: nombre del mueble y de una pieza, notas, piezas ocultas en el A4, frente marcado y un herraje a mano.
  modulo.groupName='M04 Bajo mesada corregido';
  modulo.notes=[
    {id:'nota-base',pieceId:'m-base',anchor:[1,2,3],position:[700,30],text:'Perforar para el desagüe'},
    {id:'nota-tapa',pieceId:'m-tapa',anchor:[4,5,6],position:[700,60],text:'Tapa con canto grueso'}];
  modulo.presentation={...modulo.presentation,guide:{mode:'both',hiddenPieceIds:['m-fondo','m-tapa'],sharedCamera:true,observations:'Armar en obra'}};
  modulo.naming={...modulo.naming!,reference:{upAxis:2,upSign:1,frontAxis:1,frontSign:-1,confirmed:true}};
  modulo.hardware=[{id:'manual-1',name:'Tirador barral',quantity:2}];
  return project;
}
// El modelo cambió en SketchUp: se borró la tapa y se agregó un estante.
function changedDocument():RawDocument{
  const document=structuredClone(demoDocument),modulo=document.furniture[0];
  modulo.children=modulo.children.filter(node=>node.id!=='m-tapa');
  const shelf:RawNode={...structuredClone(modulo.children.find(node=>node.id==='m-base')!),id:'m-estante-nuevo',name:'Estante nuevo'};
  modulo.children.push(shelf);
  return document;
}

describe('Actualizar y conservar cambios (UX-04)',()=>{
  it('conserva nombres, códigos, notas, frente, piezas ocultas y herrajes de lo que sigue en el modelo',()=>{
    const guide=saved(),source=windowProject(guide);
    const kept=keepWindowEdits(generated(changedDocument(),guide),['modulo','mesa'],source,{},'');
    const modulo=kept.project.furniture.find(f=>f.id==='modulo')!;
    expect(modulo.name).toBe('M04 Bajo mesada corregido');
    expect(modulo.groupName).toBe('M04 Bajo mesada corregido');
    expect(modulo.naming?.moduleCode).toBe('M04');
    const base=modulo.pieces.find(p=>p.id==='m-base')!;
    expect(base.name).toBe('Base corregida');
    expect(base.code).toBe(source.furniture[0].pieces.find(p=>p.id==='m-base')!.code);
    expect(modulo.notes.map(n=>n.id)).toEqual(['nota-base']);
    expect(modulo.naming?.reference).toEqual({upAxis:2,upSign:1,frontAxis:1,frontSign:-1,confirmed:true});
    expect(modulo.presentation?.guide?.hiddenPieceIds).toEqual(['m-fondo']);
    expect(modulo.presentation?.guide?.observations).toBe('Armar en obra');
    expect(modulo.hardware).toEqual([{id:'manual-1',name:'Tirador barral',quantity:2}]);
    expect(kept.changed).toBe(true);
    // El otro mueble no se tocó: sale igual que la guía guardada.
    expect(kept.project.furniture.find(f=>f.id==='mesa')!.pieces.map(p=>[p.id,p.code])).toEqual(guide.furniture.find(f=>f.id==='mesa')!.pieces.map(p=>[p.id,p.code]));
  });

  it('una pieza nueva entra con el nombre de SketchUp y el próximo código libre; la borrada sale con su nota',()=>{
    const guide=saved(),source=windowProject(guide);
    const kept=keepWindowEdits(generated(changedDocument(),guide),['modulo','mesa'],source,{},'');
    const modulo=kept.project.furniture.find(f=>f.id==='modulo')!,codes=modulo.pieces.map(p=>p.code);
    expect(modulo.pieces.some(p=>p.id==='m-tapa')).toBe(false);
    const shelf=modulo.pieces.find(p=>p.id==='m-estante-nuevo')!;
    expect(shelf.name).toBe('Estante nuevo');
    // P01…P06 eran de la guía (también el de la tapa borrada): el nuevo no reutiliza ninguno.
    const used=guide.furniture.find(f=>f.id==='modulo')!.pieces.map(p=>p.code);
    expect(used).not.toContain(shelf.code);
    expect(shelf.code).toBe('P07');
    expect(new Set(codes).size).toBe(codes.length);
    expect(kept.unsaved.modulo).toEqual(['m-estante-nuevo']);
    // La nota de la tapa no estaba guardada sin pieza: no puede quedar huérfana y se cuenta para avisar.
    expect(kept.dropped).toBe(1);
    expect(kept.orphans.modulo).toEqual([]);
  });

  it('una nota que ya estaba guardada sin pieza se conserva',()=>{
    const guide=saved(),orphan={id:'nota-vieja',pieceId:'pieza-borrada-antes',anchor:[0,0,0] as [number,number,number],position:[700,90] as [number,number],text:'Revisar en obra'};
    guide.furniture.find(f=>f.id==='modulo')!.notes=[orphan];
    const merged=mergeGuide(demoDocument,guide);
    const kept=keepWindowEdits(generated(changedDocument(),guide),['modulo','mesa'],merged.project,merged.orphans,'');
    expect(kept.orphans.modulo).toEqual([orphan]);
    expect(kept.dropped).toBe(0);
  });

  it('un mueble que ya no está en el modelo no se reconstruye y sin ediciones no queda nada sin guardar',()=>{
    const guide=saved(),source=windowProject(guide),document=changedDocument();
    document.furniture=document.furniture.filter(f=>f.id==='mesa');
    const kept=keepWindowEdits(generated(document,guide),['mesa'],source,{},'');
    expect(kept.project.furniture.map(f=>f.id)).toEqual(['mesa']);
    expect(kept.changed).toBe(false);
  });

  it('con la obra escrita, los nombres llevan obra y módulo como al generar',()=>{
    const guide=saved(),source=windowProject(guide);
    const kept=keepWindowEdits(generated(changedDocument(),guide),['modulo','mesa'],source,{},'VF');
    const modulo=kept.project.furniture.find(f=>f.id==='modulo')!;
    expect(modulo.pieces.find(p=>p.id==='m-estante-nuevo')!.name).toBe('VF M04 Estante nuevo');
    expect(kept.project.furniture.find(f=>f.id==='mesa')!.naming?.moduleCode).toMatch(/^M\d{2}$/);
  });
});
