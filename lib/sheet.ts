import {pieceCodeMap} from './pieceGroups';
import type { Furniture } from './model';
import {dimensionCaption,type Dimension} from './dimensions';
import {notesWithoutArrow} from './scene';

/** Footer under each printed view; the editor viewer shows the same line. */
/** An interior printed alone carries the cotas (0.8.47: it is the default view), so its footer says so. */
/** `codes` (0.8.55): the drawn codes, to explain the dashed line of a piece that another one covers. */
/** `drawn`: the cotas of that view, so the footer counts what is on the paper (0.8.50). */
export const sheetCaption=(f:Furniture,view:'front'|'back',drawn?:readonly Pick<Dimension,'total'|'fronts'>[],codes:readonly {hidden?:boolean}[]=[])=>`${viewCaption(f,view,drawn)}${codes.some(c=>c.hidden)?' · TRAZOS: PIEZA TAPADA':''}`;
const viewCaption=(f:Furniture,view:'front'|'back',drawn?:readonly Pick<Dimension,'total'|'fronts'>[])=>view==='front'?dimensionCaption(f,drawn):f.presentation?.guide?.mode==='interior'?`INTERIOR · ${dimensionCaption(f,drawn)}`:'INTERIOR · LAS PIEZAS OCULTAS SIGUEN EN LA TABLA';

/**
 * One legend shared by both projections; numbers refer to the same local anchors.
 * `printed` (A4 since 0.8.29): the codes of the always-grouped list (sheetCodeMap) and whether a row joins pieces.
 * Notes and warnings then name the code of the row; «ID compartido» is explained only when IDs are drawn.
 */
export function sheetEntries(f:Furniture,printed?:{codes:ReadonlyMap<string,string>;merged:boolean}):string[]{
  const codes=printed?.codes||pieceCodeMap(f);
  const loose=new Set(notesWithoutArrow(f));
  const notes=f.notes.map((n,i)=>`${i+1} · ${codes.get(n.pieceId)||'?'} · ${n.text}${loose.has(n)?' (la pieza no se ve en el dibujo)':''}`);
  const warningCodes=new Map<string,Set<string>>();
  for(const p of f.pieces)for(const warning of p.warnings){
    const ids=warningCodes.get(warning)||new Set<string>();ids.add(codes.get(p.id)||p.code);warningCodes.set(warning,ids);
  }
  const warnings=[...warningCodes].map(([warning,ids])=>`${[...ids].join(', ')}: ${warning}`);
  if(f.presentation?.guide){
    const guide=f.presentation.guide;
    const shared=printed?(printed.merged&&!f.presentation.hideIds?['ID compartido: piezas iguales en nombre, medidas, material y cantos. × en la vista indica instancias visibles; cantidad total en la tabla.']:[]):f.groupIdentical?[f.presentation.hideIds?'ID compartido: piezas de la misma definición, medidas y material; cantidad total en la tabla.':'ID compartido: piezas de la misma definición, medidas y material. × en la vista indica instancias visibles; cantidad total en la tabla.']:[];
    return [...shared,...notes,...warnings,...(guide.hiddenPieceIds.length&&guide.mode!=='exterior'?['Las piezas ocultas en la vista interior permanecen incluidas en el listado.']:[]),...(guide.observations.trim()?[`Observaciones de armado: ${guide.observations.trim()}`]:[]),...(!notes.length&&!warnings.length?['Guía de armado · medidas en mm · no medir a escala.']:[])];
  }
  return [...(f.presentation?.compact?[f.presentation?.hideIds?'Plano compacto: cotas por referencia de ID de la tabla; IDs ocultos en las vistas.':'Plano compacto: cotas por referencia de ID; una etiqueta por tipo en la trasera (× cantidad).']:[]),...(f.groupIdentical?['ID compartido: piezas iguales de la misma definición, medidas y material; cantidad en la tabla.']:[]),...notes,...warnings,...(!notes.length&&!warnings.length?[f.presentation?.hideIds?'IDs ocultos en el dibujo. Códigos y medidas en la tabla. Despiece ilustrativo: no medir a escala.':f.presentation?.compact?'Cotas en la delantera; espesor en la tabla. Despiece ilustrativo: no medir a escala.':'Mismos códigos en ambas vistas. Cotas en la delantera; espesor en la tabla. Despiece ilustrativo: no medir a escala.']:[])];
}
