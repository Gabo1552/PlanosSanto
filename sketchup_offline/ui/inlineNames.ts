// 0.8.43 «Proponer nombres» en la tabla de Muebles: las propuestas se completan en las mismas filas, sin diálogo.
// Lógica pura (sin React ni puente): la prueba vitest la ejercita directamente.
import type {Furniture} from '../../lib/model';
import {nameSuggestions,type NameSuggestion,type NamingOrientation,type OrientationSource} from '../../lib/nameSuggestions';
import {fullPieceName,withNaming} from '../../lib/naming';
import {carryEdits,carryNotice,FULL_NAME_LIMIT} from './names';

/** De dónde salió el frente: guardado, geometría o ejes (lib/nameSuggestions), marcado en el visor o elegido en los selects. */
export type ProposalSource=OrientationSource|'marcado'|'manual';
/**
 * Propuestas abiertas de un mueble. `chosen`, por id de pieza (como el diálogo de 0.8.26): el valor que se aplica en
 * esa fila; una fila sin valor muestra la sugerencia para revisar. `dismissed`: filas ya aplicadas o descartadas una
 * por una (por el primer id de la fila), que no vuelven a proponerse mientras las propuestas sigan abiertas.
 */
export type InlineProposals={furnitureId:string;includeNamed:boolean;chosen:Record<string,string>;dismissed:string[];source?:'marcado'|'manual';notice:string};

export const SOURCE_TEXT:Record<ProposalSource,string>={guardado:'guardado en este mueble.',fondo:'propuesto: el lado opuesto al fondo delgado.',frentes:'propuesto: el lado con puertas o frentes de cajón.',ejes:'tomado de los ejes del grupo.',marcado:'marcado en el visor. Las propuestas se recalcularon con este frente.',manual:'elegido a mano.'};

/** Una fila por unidad de la tabla (grupos de «Agrupar componentes iguales»): nunca junta filas distintas de la tabla. */
export function rowSuggestions(f:Furniture,orientation:NamingOrientation,state:Pick<InlineProposals,'includeNamed'|'dismissed'>):NameSuggestion[]{
  return nameSuggestions(f,orientation,state.includeNamed,false).filter(s=>!state.dismissed.includes(s.ids[0]));
}
/** Las propuestas geométricas (confianza alta) vienen completadas; las demás esperan que el operario las use o escriba. */
export function geometric(list:readonly NameSuggestion[]):Record<string,string>{
  return Object.fromEntries(list.filter(s=>s.confidence==='high').flatMap(s=>s.ids.map(id=>[id,s.base])));
}
export function withRow(chosen:Record<string,string>,s:Pick<NameSuggestion,'ids'>,value:string|undefined):Record<string,string>{
  const next={...chosen};for(const id of s.ids){if(value===undefined)delete next[id];else next[id]=value;}return next;
}
export function startProposals(f:Furniture,orientation:NamingOrientation,includeNamed=false):InlineProposals{
  const state={furnitureId:f.id,includeNamed,dismissed:[] as string[]};
  return {...state,chosen:geometric(rowSuggestions(f,orientation,state)),notice:''};
}
/**
 * Otro frente u otra lista (incluir piezas con nombre): las propuestas automáticas se recalculan y las ediciones
 * manuales se conservan por pieza (carryEdits, igual que el diálogo anterior).
 */
export function recalculate(state:InlineProposals,before:readonly NameSuggestion[],after:readonly NameSuggestion[]):InlineProposals{
  const carried=carryEdits(state.chosen,[...before],[...after]),merged={...geometric(after),...carried.chosen};
  // «Agrupar componentes iguales» puede juntar piezas en una fila: la fila toma el nombre de su primera pieza con valor
  // y se avisa si sus piezas tenían nombres distintos (al aplicar, todas reciben el mismo).
  let chosen:Record<string,string>={},mixed=0;
  for(const s of after){
    const values=s.ids.map(id=>merged[id]).filter((value):value is string=>value!==undefined);
    if(!values.length)continue;
    if(new Set(values).size>1)mixed++;
    chosen=withRow(chosen,s,values[0]);
  }
  const notice=[carryNotice(carried,true),...(mixed?[`${mixed===1?'1 fila de componentes iguales tenía':`${mixed} filas de componentes iguales tenían`} nombres distintos: quedó el de la primera pieza.`]:[])].filter(Boolean).join(' ');
  return {...state,chosen,notice};
}
/** Nombre final de SketchUp: obra y módulo delante (fullPieceName), con el mismo límite que la guía. */
export function finalName(workCode:string,moduleCode:string,base:string){return fullPieceName(workCode,moduleCode,base.trim());}
/** Filas elegidas que no se pueden aplicar: vacías o con nombre final largo. */
export function proposalIssues(chosen:Record<string,string>,suggestions:readonly NameSuggestion[],workCode:string,moduleCode:string){
  const picked=suggestions.filter(s=>chosen[s.ids[0]]!==undefined);
  return {picked,empty:picked.filter(s=>!chosen[s.ids[0]].trim()),long:picked.filter(s=>finalName(workCode,moduleCode,chosen[s.ids[0]]).length>FULL_NAME_LIMIT)};
}
export function issueTexts({empty,long}:{empty:readonly unknown[];long:readonly unknown[]}){
  return [...(empty.length?[`Completá o descartá ${empty.length===1?'1 propuesta vacía':`${empty.length} propuestas vacías`}.`]:[]),
    ...(long.length?[`Acortá ${long.length===1?'1 propuesta':`${long.length} propuestas`}: el nombre final supera ${FULL_NAME_LIMIT} caracteres.`]:[])];
}
/**
 * Aplica las filas elegidas como lo hacía «Confirmar y guardar nombres»: el nombre de cada pieza (withNaming, con obra y
 * módulo al guardar), la revisión {propuesto, elegido} que recuerda la corrección y el frente usado para proponer.
 */
export function applyProposals(f:Furniture,workCode:string,orientation:NamingOrientation,suggestions:readonly NameSuggestion[],chosen:Record<string,string>):Furniture{
  let result=withNaming(f,workCode);
  const reviews=[...(result.naming?.reviews||[])];
  for(const suggestion of suggestions){
    const base=chosen[suggestion.ids[0]]?.trim();if(!base)continue;
    for(const id of suggestion.ids){
      result=withNaming(result,workCode,undefined,{id,base});
      const index=reviews.findIndex(r=>r.id===id);if(index>=0)reviews.splice(index,1);
      reviews.push({id,proposed:suggestion.proposed||suggestion.base,base});
    }
  }
  return {...result,naming:{...result.naming!,reference:orientation,reviews}};
}
/** Saca filas de las propuestas abiertas (aplicadas o descartadas una por una). */
export function dismissRows(state:InlineProposals,rows:readonly Pick<NameSuggestion,'ids'>[]):InlineProposals{
  let chosen=state.chosen;for(const s of rows)chosen=withRow(chosen,s,undefined);
  return {...state,chosen,dismissed:[...new Set([...state.dismissed,...rows.map(s=>s.ids[0])])]};
}
