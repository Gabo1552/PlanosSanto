import {pieceCodeMap} from './pieceGroups';
import type { Furniture } from './model';
import {dimensionCaption,frontsCaption,type Dimension} from './dimensions';
import {notesWithoutArrow} from './scene';

/**
 * Footer under each printed view; the editor viewer shows the same line. 0.8.60: only what the drawing and the sheet do
 * not say by themselves (the title names the view, the header says mm and each cota its role): cotas hidden by hand, a
 * depth that includes fronts that are not drawn (0.8.51) and the dashed line of a covered piece (0.8.55). Often empty.
 * `drawn`: the cotas of that view; `codes`: its drawn codes.
 */
export const sheetCaption=(f:Furniture,view:'front'|'back',drawn?:readonly Pick<Dimension,'total'|'fronts'>[],codes:readonly {hidden?:boolean}[]=[])=>{
  const measured=view==='front'||f.presentation?.guide?.mode==='interior',all=measured?dimensionCaption(f,drawn):'';
  return [all.startsWith('COTAS OCULTAS')&&all,measured&&frontsCaption(drawn),codes.some(c=>c.hidden)&&'TRAZOS: PIEZA TAPADA'].filter(Boolean).join(' · ');
};

/** 0.8.63: lo que escribió el taller (notas y observaciones) y lo que agrega la guía sola, cada cosa por su lado. */
export type SheetLegend={own:string[];auto:string[]};
/**
 * One legend shared by both projections; numbers refer to the same local anchors.
 * `printed` (A4 since 0.8.29): the codes of the always-grouped list (sheetCodeMap) and whether a row joins pieces.
 * Notes and warnings then name the code of the row; the shared code is explained only when codes are drawn.
 * 0.8.60: that sheet already says mm in its header and «no medir» in its footer, so the legend does not repeat it.
 * 0.8.63: lo del taller va primero; las observaciones salen sin repetir el título que tienen arriba.
 */
export function sheetLegend(f:Furniture,printed?:{codes:ReadonlyMap<string,string>;merged:boolean}):SheetLegend{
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
    const shared=printed?(printed.merged&&!f.presentation.hideIds?['Mismo código: piezas iguales. «×2» cuenta las que se ven; el total está en el listado.']:[]):f.groupIdentical?[f.presentation.hideIds?'ID compartido: piezas de la misma definición, medidas y material; cantidad total en la tabla.':'ID compartido: piezas de la misma definición, medidas y material. × en la vista indica instancias visibles; cantidad total en la tabla.']:[];
    const observations=guide.observations.trim();
    return {own:[...notes,...(observations?[observations]:[])],auto:[...shared,...warnings,...(guide.hiddenPieceIds.length&&guide.mode!=='exterior'?['Las piezas ocultas en la vista interior permanecen incluidas en el listado.']:[]),...(!printed&&!notes.length&&!warnings.length?['Guía de armado · medidas en mm · no medir a escala.']:[])]};
  }
  return {own:[],auto:[...(f.presentation?.compact?[f.presentation?.hideIds?'Plano compacto: cotas por referencia de ID de la tabla; IDs ocultos en las vistas.':'Plano compacto: cotas por referencia de ID; una etiqueta por tipo en la trasera (× cantidad).']:[]),...(f.groupIdentical?['ID compartido: piezas iguales de la misma definición, medidas y material; cantidad en la tabla.']:[]),...notes,...warnings,...(!notes.length&&!warnings.length?[f.presentation?.hideIds?'IDs ocultos en el dibujo. Códigos y medidas en la tabla. Despiece ilustrativo: no medir a escala.':f.presentation?.compact?'Cotas en la delantera; espesor en la tabla. Despiece ilustrativo: no medir a escala.':'Mismos códigos en ambas vistas. Cotas en la delantera; espesor en la tabla. Despiece ilustrativo: no medir a escala.']:[])]};
}
export const sheetEntries=(...args:Parameters<typeof sheetLegend>):string[]=>{const {own,auto}=sheetLegend(...args);return [...own,...auto];};
