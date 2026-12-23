// 0.8.43 «01 Elegí los muebles»: arriba lo seleccionado en SketchUp y lo elegido para generar; el resto del modelo
// queda plegado. En cada lista, los grupos (posibles muebles) separados de las piezas sueltas. Lógica pura.
import type {RawNode} from '../../lib/model';

export type ChooserNode={node:RawNode;context:string[]};
export type ChooserList={groups:ChooserNode[];loose:ChooserNode[]};

const split=(items:ChooserNode[]):ChooserList=>({groups:items.filter(item=>item.node.children.length>0),loose:items.filter(item=>item.node.children.length===0)});
/** Saca del árbol los nodos fijados arriba (a cualquier profundidad) para que no aparezcan dos veces. */
function prune(nodes:readonly RawNode[],pinned:ReadonlySet<string>):RawNode[]{
  return nodes.filter(node=>!pinned.has(node.id)).map(node=>{const children=prune(node.children,pinned);return children.length===node.children.length&&children.every((child,i)=>child===node.children[i])?node:{...node,children};});
}
/**
 * `pinned`: ids que van arriba (la selección de SketchUp al analizar y lo elegido en ese momento). Se fija al analizar
 * y no se recalcula al tildar: una casilla no salta de lista mientras se usa (el foco no se pierde).
 */
export function chooserLists(roots:readonly RawNode[],pinned:readonly string[]):{top:ChooserList;rest:ChooserList;restCount:number}{
  const wanted=new Set(pinned),found:ChooserNode[]=[];
  (function visit(nodes:readonly RawNode[],context:string[]){for(const node of nodes){if(wanted.has(node.id))found.push({node,context});visit(node.children,[...context,node.name]);}})(roots,[]);
  const ids=new Set(found.map(item=>item.node.id));
  const rest=prune(roots,ids).map(node=>({node,context:[]}));
  return {top:split(found),rest:split(rest),restCount:rest.length};
}
/** Ids del resto que están elegidos para generar (también dentro de un grupo plegado). */
export function chosenIn(list:ChooserList,ids:readonly string[]):number{
  const chosen=new Set(ids);let count=0;
  (function visit(nodes:readonly RawNode[]){for(const node of nodes){if(chosen.has(node.id))count++;visit(node.children);}})([...list.groups,...list.loose].map(item=>item.node));
  return count;
}

/** 0.8.49: who chose the furniture: the operator («hand»), the guide saved in the model or nobody (what the scan proposes). */
export type FurnitureChoice='hand'|'guide'|'default';
export const sameBranch=(a:string,b:string)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
/**
 * What opens on entering Muebles with something selected in SketchUp. Before 0.8.49 the selection replaced what was
 * chosen, and saving left the guide with fewer furniture. Now what the operator marked is respected as it is; the saved
 * guide opens whole, plus what is selected and was not in it; with nothing chosen, only the selection.
 */
export function furnitureToOpen(choice:FurnitureChoice,chosen:readonly string[],selected:readonly string[]):string[]{
  if(choice==='hand')return [...chosen];
  if(choice==='default')return [...selected];
  return [...chosen,...selected.filter(id=>!chosen.some(other=>sameBranch(id,other)))];
}
