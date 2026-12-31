// 0.9.2: se trabaja con lo seleccionado en SketchUp; sin nada seleccionado, con todo el modelo. Con una guía armada, otra
// selección no la cambia sola: se ofrece volver a generar. Lógica pura.
import type {RawNode} from '../../lib/model';
import {sameBranch} from './chooserLists';
import {countPieces} from './guide';

/** Lo último que se sabe de la selección. `entered`: los muebles que tenía
 * el modelo al abrir la ventana o volver a entrar con ella; `inside`: hay un
 * grupo abierto para editar, así que «nada seleccionado» no quiere decir nada; `kept`: ya se eligió seguir como estaba. */
export type Picked={paths:string[];entered?:string[];inside:boolean;kept:boolean};
export const NOTHING_PICKED:Picked={paths:[],inside:false,kept:false};
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&[...a].sort().every((id,i)=>id===[...b].sort()[i]);
export const sameIds=same;
/** Con otra selección se vuelve a preguntar; con la misma, vale lo que ya se contestó. */
export function nextPicked(old:Picked,paths:string[],entered?:string[],inside=false):Picked{
  if(!same(old.paths,paths))return {paths,entered,inside,kept:false};
  return entered||old.inside!==inside?{...old,entered:entered??old.entered,inside}:old;
}

/** «Todo el modelo»: los grupos de primer nivel que tienen piezas. */
export const wholeModel=(roots:readonly RawNode[])=>roots.filter(node=>node.children.length>0&&countPieces(node)>0).map(node=>node.id);

function lineage(roots:readonly RawNode[],path:string):RawNode[]{
  const found:RawNode[]=[];let level:readonly RawNode[]=roots;
  for(;;){const node=level.find(item=>path===item.id||path.startsWith(item.id+'/'));if(!node)return [];found.push(node);if(node.id===path)return found;level=node.children;}
}
/** Los muebles de una selección. Un grupo con piezas es un mueble; una pieza suelta de adentro cuenta como el mueble que la
 * contiene: el de la guía si está ahí (`own`, solo la están mirando) o el grupo más cercano. Lo que no se analizó no cuenta. */
export function selectionTargets(paths:readonly string[],roots:readonly RawNode[],guide:readonly string[]=[]):{ids:string[];own:boolean}{
  let own=true;const ids=new Set<string>();
  for(const path of paths){
    const line=lineage(roots,path),node=line[line.length-1];if(!node||!countPieces(node))continue;
    const inGuide=node.children.length?undefined:guide.find(id=>path===id||path.startsWith(id+'/'));
    if(!inGuide)own=false;
    ids.add(inGuide??(node.children.length||line.length===1?node.id:line[line.length-2].id));
  }
  return {ids:[...ids].filter(id=>![...ids].some(other=>id.startsWith(other+'/'))),own:own&&ids.size>0};
}
/** Con qué se trabaja si nadie eligió otra cosa. */
export function scopeOf(paths:readonly string[],roots:readonly RawNode[],guide:readonly string[]=[]):string[]{const {ids}=selectionTargets(paths,roots,guide);return ids.length?ids:wholeModel(roots);}

/** Lo que queda afuera al trabajar con `ids`, en el nivel más alto: se dejó afuera a propósito, no se avisa que falta. */
export function othersOf(roots:readonly RawNode[],ids:readonly string[]):string[]{
  return roots.flatMap(node=>ids.includes(node.id)?[]:ids.some(id=>id.startsWith(node.id+'/'))?othersOf(node.children,ids):[node.id]);
}

export type ScopeOffer={kind:'selection'|'all';ids:string[];/** Ninguno está en la guía: también se pueden sumar. */extra?:boolean};
/** Lo que se ofrece generar en lugar de `current` (los muebles de la guía), o nada. Todo el modelo se ofrece solo al
 * entrar: ni al deseleccionar con la ventana abierta ni porque después se agregó un mueble (eso lo dice «Falta 1 mueble»). */
export function scopeOffer(picked:Picked,roots:readonly RawNode[],current:readonly string[]):ScopeOffer|undefined{
  if(picked.kept||!current.length)return undefined;
  const {ids,own}=selectionTargets(picked.paths,roots,current);
  if(ids.length)return own||same(ids,current)?undefined:{kind:'selection',ids,extra:!ids.some(id=>current.some(other=>sameBranch(id,other)))};
  if(picked.paths.length||picked.inside||!picked.entered||same(picked.entered,current))return undefined;
  const all=wholeModel(roots);return !all.length||same(all,current)?undefined:{kind:'all',ids:all};
}

const quoted=(names:readonly string[])=>{const shown=names.slice(0,2).map(name=>`«${name}»`),rest=names.length-shown.length;return rest?`${shown.join(', ')} y ${rest} más`:shown.join(' y ');};
export function nodeNames(roots:readonly RawNode[],ids:readonly string[]):string[]{
  return ids.map(id=>{const line=lineage(roots,id);return line[line.length-1]?.name.trim()||'Sin nombre';});
}
export function offerScopeText(offer:ScopeOffer,roots:readonly RawNode[],guide:readonly string[]):string{
  return offer.kind==='all'?`No hay nada seleccionado en SketchUp. La guía es de ${quoted(guide)}.`
    :`Seleccionaste algo distinto en SketchUp: ${quoted(nodeNames(roots,offer.ids))}. La guía es de ${quoted(guide)}.`;
}
