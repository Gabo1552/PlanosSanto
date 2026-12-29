// 0.8.62 · Menú de cantos de una pieza en Muebles: qué queda en cada lado y qué se pide a SketchUp. Sin React.
import type {CutlistPiece,CutlistSide} from './cutlistModel';
import {OUTLINE_SIDES,type EdgeOutline,type OutlineSide} from './edgeOutline';

export type EdgeBand={catalogId:string;name:string;color?:number[]|null;project?:boolean};
export type EdgeStatus={pieceIds:string[];affectedPaths:string[];uniqueAvailable:boolean;items:EdgeBand[]};
/** Lado → canto elegido ('' = sin canto). Un lado que no está queda como en el modelo. */
export type EdgeDraft=Partial<Record<OutlineSide,string>>;
const CUT_SIDES:CutlistSide[]=['arr','aba','izq','der'];

const current=(outline:EdgeOutline,side:OutlineSide)=>outline.sides[side]==='edge'?outline.placed[side].catalogId:outline.sides[side]==='none'?'':undefined;
/** Tocar un lado: le pone el canto elegido; si ya lo tiene, se lo saca. Volver a lo que hay en el modelo no es un cambio. */
export function toggleSide(draft:EdgeDraft,outline:EdgeOutline,side:OutlineSide,band:string):EdgeDraft{
  const now=side in draft?draft[side]:current(outline,side),value=now===band&&band?'':band;
  return withSide(draft,outline,side,value);
}
function withSide(draft:EdgeDraft,outline:EdgeOutline,side:OutlineSide,value:string):EdgeDraft{
  const next={...draft};delete next[side];
  return value===current(outline,side)?next:{...next,[side]:value};
}
export const allSides=(draft:EdgeDraft,outline:EdgeOutline,band:string):EdgeDraft=>OUTLINE_SIDES.reduce((next,side)=>withSide(next,outline,side,band),draft);
/** Canto con que abre el menú: el que ya tiene la pieza, o el primero del proyecto. */
export function firstBand(outline:EdgeOutline,items:readonly EdgeBand[]):string{
  const own=OUTLINE_SIDES.map(side=>current(outline,side)).find(id=>id&&items.some(item=>item.catalogId===id));
  return own||(items.find(item=>item.project)||items[0])?.catalogId||'';
}
/** Pedido `piece_edges_apply`, o undefined si la lectura no dice qué cara es cada lado. */
export function edgeRequest(piece:CutlistPiece,pieceId:string,outline:EdgeOutline,draft:EdgeDraft,only:boolean){
  const at=piece.edgeSides?.[pieceId];
  if(at?.length!==4)return undefined;
  const sides=OUTLINE_SIDES.filter(side=>side in draft).map(side=>{const [axis,bound]=at[CUT_SIDES.indexOf(outline.placed[side].side)];return {axis,bound,catalogId:draft[side]||null};});
  return sides.length?{scope:only?'unique':'all',targets:[{pieceId,sides}]}:undefined;
}
