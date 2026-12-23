// 0.8.43 Cantos en la tabla de Muebles: un rectángulo chico por pieza (como en la planilla de corte de la maderera)
// con los lados que llevan canto en trazo grueso. Lógica pura sobre la respuesta `cutlist` de Ruby; sin React.
import type {CutlistEdge,CutlistPiece,CutlistSide} from './cutlistModel';

export type OutlineSide='top'|'bottom'|'left'|'right';
/** edge: canto · review: hay algo pintado que Maderera no toma como canto · none: sin canto · unknown: no se pudo leer. */
export type OutlineState='edge'|'review'|'none'|'unknown';
export type EdgeOutline={sides:Record<OutlineSide,OutlineState>;names:string[];text:string;label:string;width:number;height:number;untyped:string[]};

export const OUTLINE_SIDES:OutlineSide[]=['top','bottom','left','right'];
const SIDE_LABELS:Record<OutlineSide,string>={top:'largo superior',bottom:'largo inferior',left:'ancho izquierdo',right:'ancho derecho'};
const WIDTH=48,MIN_HEIGHT=12,MAX_HEIGHT=30;
function stateOf(edge:CutlistEdge,rectangular:boolean):OutlineState{
  if(edge.status==='catalog'||edge.status==='observed')return 'edge';
  // 0.8.49: Maderera lo manda sin canto, pero el lado está pintado con una placa distinta: hay que mirarlo.
  if(edge.reason==='board')return 'review';
  if(edge.status==='none')return 'none';
  switch(edge.reason){
    case 'unpainted':case 'same':return 'none';
    // Una pieza con calados no va a Maderera como placa rectangular, pero su canto pintado se muestra.
    case 'painted':return rectangular?'review':'edge';
    case 'untyped':case 'partial':return 'review';
    default:return 'unknown';
  }
}
const namesOf=(edges:CutlistEdge[])=>[...new Set(edges.flatMap(edge=>edge.name?[edge.name]:edge.paintedNames||[]).map(name=>name.trim()).filter(Boolean))];

/**
 * Lados del dibujo para la pieza de la fila. El rectángulo pone el largo de la fila (dimensions[0]) en horizontal: los
 * largos arriba y abajo, los anchos a izquierda y derecha. En Ruby (Cutlist.piece) «arr» y «aba» corren a lo largo de
 * `lengthMm` (el eje del pedido, que puede ser el ancho si la veta lo giró) e «izq» y «der» a lo largo de `widthMm`; se
 * ubican según cuál de las medidas de la fila coincide. 0.8.48: siempre devuelve algo; sin datos, los cuatro lados
 * quedan «sin leer» (nunca se inventa un canto, y la fila nunca queda muda).
 */
export function edgeOutline(dimensions:readonly number[],piece:CutlistPiece|undefined):EdgeOutline{
  const [largo=0,ancho=0]=dimensions,ratio=largo>0?ancho/largo:.5,height=Math.round(Math.min(MAX_HEIGHT,Math.max(MIN_HEIGHT,WIDTH*ratio)));
  const by=new Map<CutlistSide,CutlistEdge>((Array.isArray(piece?.edges)?piece.edges:[]).map(edge=>[edge.side,edge]));
  const at=(side:CutlistSide):CutlistEdge=>by.get(side)||{side,status:'unknown',lengthMm:0};
  const along=piece?.lengthMm??largo,straight=Math.abs(along-largo)<=Math.abs(along-ancho),rectangular=piece?.rectangular!==false;
  const placed:Record<OutlineSide,CutlistEdge>=straight?{top:at('arr'),bottom:at('aba'),left:at('izq'),right:at('der')}
    :{left:at('arr'),right:at('aba'),top:at('izq'),bottom:at('der')};
  const sides=Object.fromEntries(OUTLINE_SIDES.map(side=>[side,stateOf(placed[side],rectangular)])) as Record<OutlineSide,OutlineState>;
  const having=(state:OutlineState)=>OUTLINE_SIDES.filter(side=>sides[side]===state),list=(found:OutlineSide[])=>found.map(side=>SIDE_LABELS[side]).join(', ');
  const edges=having('edge'),review=having('review'),unread=having('unknown');
  const names=namesOf(edges.map(side=>placed[side])),doubtful=namesOf(review.map(side=>placed[side]));
  const untyped=namesOf(review.map(side=>placed[side]).filter(edge=>edge.reason==='untyped'));
  const why=[...(untyped.length?['el material no es de tipo canto']:[]),...(review.some(side=>placed[side].reason==='board')?['es una placa, no un canto']:[]),...(review.some(side=>!['untyped','board'].includes(placed[side].reason||''))?['Maderera no pudo tomar el canto de ese lado']:[])].join('; ');
  const label=[edges.length?`Canto en: ${list(edges)}`:unread.length===4?'Cantos sin leer':review.length?'':'Sin canto',
    ...(names.length?[names.join(', ')]:[]),
    ...(review.length?[`Revisar: ${list(review)}${doubtful.length?`, pintado con ${doubtful.join(', ')}`:''} (${why})`]:[]),
    ...(unread.length&&unread.length<4?[`Sin leer: ${list(unread)}`]:[])].filter(Boolean).join('. ');
  // 0.8.50: «Revisar» va primero: la fila corta el texto largo y es lo que no se puede perder.
  const text=[review.length?`Revisar${doubtful.length?`: ${doubtful.join(', ')}`:''}`:'',names.join(' · ')||(edges.length?'Con canto':'')].filter(Boolean).join(' · ')
    ||(unread.length===4?'Cantos sin leer':unread.length?'Sin canto · un lado sin leer':'Sin canto');
  return {sides,names,text,label,width:WIDTH,height,untyped};
}
/** Texto de la fila: abreviado si no entra; el completo va en `title`. */
export function edgeNamesText(names:readonly string[],limit=34){
  const full=names.join(' · ');
  return {full,short:full.length>limit?`${full.slice(0,limit-1).trimEnd()}…`:full};
}
/** Mapa por id de pieza física: una fila agrupada de Piezas lleva todos sus ids. */
export function edgesByPiece(pieces:readonly CutlistPiece[]){
  return new Map(pieces.flatMap(piece=>(piece.ids?.length?piece.ids:[piece.id]).map(id=>[id,piece] as const)));
}
