// 0.8.69 «No perder trabajo»: lo editado y sin guardar queda copiado en la computadora (recovery_store.rb) y vuelve al abrir
// el mismo archivo. Lógica pura; la copia se aplica por ids con keepWindowEdits, como «Actualizar y conservar cambios».
import type {Note,Project} from '../../lib/model';
import {mergeGuide,type Generated,type GuideFurniture} from './guide';

/** own: de este archivo, vuelve sola · changed: los muebles cambiaron de medidas · older: la guía se guardó después · other: los mismos muebles en otro archivo · absent (0.8.72): este archivo no tiene ninguno; solo se avisa.
 * `from` identifica la copia en el disco; `missing`, los muebles que tenía y este archivo no (siguen en la copia). */
export type RecoveryCopy={kind:'own'|'changed'|'older'|'other'|'absent';from:string;missing:number;path:string;name:string;at:string;revision:number;workCode?:string|null;furniture:GuideFurniture[]};
export type CopySource={project:Project;orphans:Record<string,Note[]>;renumbered:ReadonlySet<string>};

/** Las guías como estaban en la ventana, sobre las piezas que el modelo tiene ahora. */
export function copySource(result:Generated,copy:RecoveryCopy):CopySource{
  const saved=new Map(copy.furniture.map(f=>[f.id,f])),read=mergeGuide(result.document,{...result.guide,workCode:copy.workCode??result.guide.workCode,furniture:[...result.guide.furniture.filter(f=>!saved.has(f.id)),...copy.furniture]},new Set(saved.keys()));
  return {orphans:read.orphans,renumbered:new Set(copy.furniture.filter(f=>f.renumber).map(f=>f.id)),
    project:{...read.project,furniture:read.project.furniture.filter(f=>saved.has(f.id)).map(f=>{
      const mine=saved.get(f.id)!,name=mine.groupName;
      return {...f,...(name===undefined?{}:{name,groupName:name}),naming:f.naming&&{...f.naming,moduleCode:mine.naming?.moduleCode??f.naming.moduleCode}};
    })}};
}
const when=(at:string)=>{const date=new Date(at);return Number.isNaN(date.getTime())?'':`${String(date.getDate()).padStart(2,'0')}/${String(date.getMonth()+1).padStart(2,'0')} a las ${copyTime(at)}`;};
export const copyTime=(at:string)=>{const date=new Date(at);return Number.isNaN(date.getTime())?'':`${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`;};
/** Los que este archivo no tiene siguen en la copia. */
const missingText=(missing:number)=>missing?` ${missing===1?'1 mueble no está en este archivo: sigue en la copia':`${missing} muebles no están en este archivo: siguen en la copia`}. Probá abrir el autoguardado de SketchUp.`:'';
export function recoveredText(copy:RecoveryCopy):string{
  return `Volvió lo que no se había guardado${when(copy.at)&&` el ${when(copy.at)}`}. Guardá la guía para que quede en el archivo.${missingText(copy.missing)}`;
}
export function offerText(copy:RecoveryCopy):string{
  const from=when(copy.at)&&` del ${when(copy.at)}`;
  if(copy.kind==='absent')return `Hay cambios sin guardar${from} de ${copy.missing===1?'1 mueble que no está en este archivo: sigue en la copia':`${copy.missing} muebles que no están en este archivo: siguen en la copia`}. Probá abrir el autoguardado de SketchUp.`;
  // 0.9.1: la de este archivo vuelve sola; si no se pudo traer, se dice eso y no que hay una guía más nueva.
  if(copy.kind==='own')return `Hay cambios sin guardar${from} que no se pudieron traer. Probá «Recuperar» de nuevo.`;
  return copy.kind==='other'?`Hay cambios sin guardar${from} de ${copy.name?`«${copy.name}»`:'un modelo sin nombre'}, con estos mismos muebles.`
    :copy.kind==='changed'?`Hay cambios sin guardar${from}, pero los muebles cambiaron de medidas después.${missingText(copy.missing)}`:`Hay cambios sin guardar${from}, pero la guía de este archivo se guardó después o en otra computadora.${missingText(copy.missing)}`;
}
