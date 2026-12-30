// 0.8.53: un mueble de la guía que desaparece del modelo (agrupar, borrar) puede volver con Deshacer, con los mismos ids.
// Mientras no está se guarda acá, solo en la ventana, lo que tenía; al volver entra de nuevo en su lugar. Lógica pura.
import type {Note,Project} from '../../lib/model';
import {editsFor,withoutCodeHistory,type GuideFurniture,type ReadNames} from './guide';
import {sameBranch} from './chooserLists';

export type LostFurniture={name:string;index:number;/** Con ediciones de la ventana sin guardar. */unsaved:boolean;/** Ya se avisó que ese guardado no las incluye. */told?:boolean;
  /** Lo de la ventana; sin esto (nadie editó nada) el mueble se lee de nuevo de la guía guardada y del modelo. */
  kept?:{source:Project;orphans:Note[];names:Record<string,string>;renumbered:boolean}};
export type Lost=Map<string,LostFurniture>;
export type WindowGuides={project?:Project;orphans:Record<string,Note[]>;edited:boolean;names:ReadNames;renumbered:ReadonlySet<string>};

/** Anota los muebles de `selection` que ya no están, con lo que tenían en la ventana. */
export function rememberLost(lost:Lost,selection:readonly string[],available:ReadonlySet<string>,win:WindowGuides,saved:readonly GuideFurniture[]):void{
  selection.forEach((id,index)=>{
    if(available.has(id))return;
    const f=win.project?.furniture.find(item=>item.id===id);
    if(!f||!win.project){if(!lost.has(id))lost.set(id,{name:'',index,unsaved:false});return;}
    const source={...win.project,furniture:[f]},orphans=win.orphans[id]||[];
    const unsaved=win.edited&&JSON.stringify(editsFor(source,{[id]:orphans})[0])!==JSON.stringify(withoutCodeHistory(saved.find(item=>item.id===id)));
    lost.set(id,{name:(f.groupName??f.name).trim()||'Mueble sin nombre',index,unsaved,...(win.edited?{kept:{source,orphans,names:win.names[id]||{},renumbered:win.renumbered.has(id)}}:{})});
  });
}
/** Los que quedan de `selection` y, en su lugar, los perdidos que volvieron (salvo que ya entren dentro de otro elegido). */
export function withReturned(selection:readonly string[],available:ReadonlySet<string>,lost:Lost):{chosen:string[];back:string[]}{
  const chosen=selection.filter(id=>available.has(id)),back:string[]=[];
  for(const [id,item] of [...lost].sort((a,b)=>a[1].index-b[1].index)){
    if(!available.has(id))continue;
    if(chosen.includes(id)){back.push(id);continue;}
    if(chosen.some(other=>sameBranch(id,other)))continue;
    chosen.splice(Math.min(item.index,chosen.length),0,id);back.push(id);
  }
  return {chosen,back};
}
/** Los que ya están otra vez en el modelo dejan de esperar: entraron a la guía o la persona ve la lista y elige. */
export function forgetReturned(lost:Lost,available:ReadonlySet<string>):void{for(const id of [...lost.keys()])if(available.has(id))lost.delete(id);}
/** Las guías de la ventana más lo editado de los que volvieron, para keepWindowEdits. */
export function withKept(back:readonly string[],lost:Lost,win:{source?:Project;orphans:Record<string,Note[]>;names:ReadNames;renumbered:ReadonlySet<string>}):typeof win&{restored:boolean}{
  const items=back.flatMap(id=>{const kept=lost.get(id)?.kept;return kept?[{id,kept}]:[];});
  if(!items.length)return {...win,restored:false};
  const ids=new Set(items.map(item=>item.id)),base=win.source??{...items[0].kept.source,furniture:[]};
  return {restored:true,source:{...base,furniture:[...base.furniture.filter(f=>!ids.has(f.id)),...items.flatMap(item=>item.kept.source.furniture)]},
    orphans:{...win.orphans,...Object.fromEntries(items.map(item=>[item.id,item.kept.orphans]))},names:{...win.names,...Object.fromEntries(items.map(item=>[item.id,item.kept.names]))},
    renumbered:new Set([...win.renumbered,...items.filter(item=>item.kept.renumbered).map(item=>item.id)])};
}
/** 0.8.72: lo editado y sin guardar de los que faltan, para la copia de recuperación: el archivo puede tenerlos todavía. */
export const lostEdits=(lost:Lost):GuideFurniture[]=>[...lost].flatMap(([id,{unsaved,told,kept}])=>unsaved&&!told&&kept?editsFor(kept.source,{[id]:kept.orphans},new Set(kept.renumbered?[id]:[])):[]);
/** Descartar lo que no se guardó también descarta lo de los muebles que faltan. */
export function discardKept(lost:Lost):void{for(const [id,{kept:_kept,...item}] of lost){void _kept;lost.set(id,{...item,unsaved:false});}}

const quoted=(names:readonly string[])=>{const shown=names.slice(0,3).map(name=>`«${name}»`),rest=names.length-shown.length;return rest?`${shown.join(', ')} y ${rest} más`:shown.length>1?`${shown.slice(0,-1).join(', ')} y ${shown[shown.length-1]}`:shown[0];};
/** «Bajo M01» ya no está en el modelo. Si vuelve, entra solo con lo que editaste. */
export function goneText(items:readonly LostFurniture[]):string{
  const list=items.filter(item=>item.name);if(!list.length)return '';
  const one=list.length===1;
  return `${quoted(list.map(item=>item.name))} ya no ${one?'está':'están'} en el modelo. Si ${one?'vuelve, entra solo':'vuelven, entran solos'}${list.some(item=>item.unsaved)?' con lo que editaste':''}.`;
}
/** Al guardar: lo editado en un mueble que no está no entra en la guía guardada, pero sigue en la ventana. */
export function unsavedLostText(items:readonly LostFurniture[]):string{
  const list=items.filter(item=>item.unsaved&&!item.told);
  return list.length?` Lo que editaste en ${quoted(list.map(item=>item.name))} no se guardó: ${list.length===1?'ya no está':'ya no están'} en el modelo. Sigue en esta ventana por si ${list.length===1?'vuelve':'vuelven'}.`:'';
}
/** Los avisos de arriba, para sacarlos cuando el mueble vuelve. */
export const isGoneNotice=(text:string)=>/ya no están? en el modelo|muebles de la guía ya no/.test(text);
