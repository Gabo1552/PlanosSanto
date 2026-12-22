// 0.8.43 Cantos en la tabla de Muebles: un rectángulo chico por pieza (como en la planilla de corte de la maderera)
// con los lados que llevan canto en trazo grueso. Lógica pura sobre la respuesta `cutlist` de Ruby; sin React.
import type {CutlistEdge,CutlistPiece,CutlistSide} from './cutlistModel';

export type OutlineSide='top'|'bottom'|'left'|'right';
export type OutlineState='edge'|'none'|'unknown';
export type EdgeOutline={sides:Record<OutlineSide,OutlineState>;names:string[];label:string;width:number;height:number};

export const OUTLINE_SIDES:OutlineSide[]=['top','bottom','left','right'];
const SIDE_LABELS:Record<OutlineSide,string>={top:'largo superior',bottom:'largo inferior',left:'ancho izquierdo',right:'ancho derecho'};
const WIDTH=48,MIN_HEIGHT=12,MAX_HEIGHT=30;
const banded=(edge:CutlistEdge)=>edge.status==='catalog'||edge.status==='observed';

/**
 * Lados del dibujo para la pieza de la fila. El rectángulo pone el largo de la fila (dimensions[0]) en horizontal: los
 * largos arriba y abajo, los anchos a izquierda y derecha. En Ruby (Cutlist.piece) «arr» y «aba» corren a lo largo de
 * `lengthMm` (el eje del pedido, que puede ser el ancho si la veta lo giró) e «izq» y «der» a lo largo de `widthMm`; se
 * ubican según cuál de las medidas de la fila coincide. Sin datos, no rectangular o con todos los lados sin leer: null
 * (la fila no muestra nada antes que inventar cantos).
 */
export function edgeOutline(dimensions:readonly number[],piece:CutlistPiece|undefined):EdgeOutline|null{
  if(!piece||!piece.rectangular||!Array.isArray(piece.edges))return null;
  const by=new Map<CutlistSide,CutlistEdge>(piece.edges.map(edge=>[edge.side,edge]));
  if(!(['arr','aba','izq','der'] as const).every(side=>by.has(side)))return null;
  if(piece.edges.every(edge=>edge.status==='unknown'))return null;
  const [largo=0,ancho=0]=dimensions,along=piece.lengthMm;
  const straight=Math.abs(along-largo)<=Math.abs(along-ancho);
  const placed:Record<OutlineSide,CutlistEdge>=straight?{top:by.get('arr')!,bottom:by.get('aba')!,left:by.get('izq')!,right:by.get('der')!}
    :{left:by.get('arr')!,right:by.get('aba')!,top:by.get('izq')!,bottom:by.get('der')!};
  const sides=Object.fromEntries(OUTLINE_SIDES.map(side=>[side,banded(placed[side])?'edge':placed[side].status==='unknown'?'unknown':'none'])) as Record<OutlineSide,OutlineState>;
  const names=[...new Set(OUTLINE_SIDES.filter(side=>sides[side]==='edge').map(side=>(placed[side].name||'').trim()).filter(Boolean))];
  const withEdge=OUTLINE_SIDES.filter(side=>sides[side]==='edge'),unread=OUTLINE_SIDES.filter(side=>sides[side]==='unknown');
  const label=[withEdge.length?`Canto en: ${withEdge.map(side=>SIDE_LABELS[side]).join(', ')}`:'Sin canto',
    ...(names.length?[names.join(', ')]:[]),...(unread.length?[`Sin leer: ${unread.map(side=>SIDE_LABELS[side]).join(', ')}`]:[])].join('. ');
  const ratio=largo>0?ancho/largo:.5,height=Math.round(Math.min(MAX_HEIGHT,Math.max(MIN_HEIGHT,WIDTH*ratio)));
  return {sides,names,label,width:WIDTH,height};
}
/** Nombres de canto para la fila: abreviados si no entran; el texto completo va en `title`. */
export function edgeNamesText(names:readonly string[],limit=34){
  const full=names.join(' · ');
  return {full,short:full.length>limit?`${full.slice(0,limit-1).trimEnd()}…`:full};
}
/** Mapa por id de pieza física: una fila agrupada de Piezas lleva todos sus ids. */
export function edgesByPiece(pieces:readonly CutlistPiece[]){
  return new Map(pieces.flatMap(piece=>(piece.ids?.length?piece.ids:[piece.id]).map(id=>[id,piece] as const)));
}
