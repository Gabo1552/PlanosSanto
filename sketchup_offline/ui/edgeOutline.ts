// 0.8.43 Cantos en la tabla de Muebles: un rectángulo chico por pieza (como en la planilla de corte de la maderera)
// con los lados que llevan canto en trazo grueso. Lógica pura sobre la respuesta `cutlist` de Ruby; sin React.
import type {CutlistEdge,CutlistPiece,CutlistSide} from './cutlistModel';

export type OutlineSide='top'|'bottom'|'left'|'right';
/** edge: canto · review: hay algo pintado que Maderera no toma como canto · none: sin canto · unknown: no se pudo leer. */
export type OutlineState='edge'|'review'|'none'|'unknown';
/** 0.8.62: una línea por canto (o por lo que haya que revisar), con los lados que lo llevan. */
export type OutlineLine={state:'edge'|'review'|'none'|'unknown';text:string};
export type EdgeOutline={sides:Record<OutlineSide,OutlineState>;placed:Record<OutlineSide,CutlistEdge>;lines:OutlineLine[];text:string;label:string;width:number;height:number;untyped:string[]};

export const OUTLINE_SIDES:OutlineSide[]=['top','bottom','left','right'];
export const SIDE_LABELS:Record<OutlineSide,string>={top:'largo superior',bottom:'largo inferior',left:'ancho izquierdo',right:'ancho derecho'};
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
/** Lados de un canto, como se dicen en el taller: «Los 4 lados», «Los 2 largos y ancho izquierdo». */
export function sidesText(sides:readonly OutlineSide[]):string{
  const has=(side:OutlineSide)=>sides.includes(side),pair=(a:OutlineSide,b:OutlineSide,both:string)=>has(a)&&has(b)?[both]:[a,b].filter(has).map(side=>SIDE_LABELS[side]);
  const text=sides.length===4?'los 4 lados':[...pair('top','bottom','los 2 largos'),...pair('left','right','los 2 anchos')].join(' y ');
  return text.charAt(0).toUpperCase()+text.slice(1);
}
const bandOf=(edge:CutlistEdge)=>namesOf([edge]).join(' + ');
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
  const having=(state:OutlineState)=>OUTLINE_SIDES.filter(side=>sides[side]===state),byBand=(found:OutlineSide[])=>{const groups=new Map<string,OutlineSide[]>();for(const side of found){const name=bandOf(placed[side]);groups.set(name,[...(groups.get(name)||[]),side]);}return [...groups];};
  const review=having('review'),unread=having('unknown'),lower=(value:string)=>value.charAt(0).toLowerCase()+value.slice(1);
  const untyped=namesOf(review.map(side=>placed[side]).filter(edge=>edge.reason==='untyped'));
  const why=[...(untyped.length?['el material no es de tipo canto']:[]),...(review.some(side=>placed[side].reason==='board')?['es una placa, no un canto']:[]),...(review.some(side=>!['untyped','board'].includes(placed[side].reason||''))?['Maderera no pudo tomar el canto de ese lado']:[])].join('; ');
  // «Revisar» va primero: es lo que no se puede perder.
  const doubts:OutlineLine[]=byBand(review).map(([name,at])=>({state:'review',text:`Revisar ${lower(sidesText(at))}${name?`: ${name}`:''}`}));
  const bands:OutlineLine[]=byBand(having('edge')).map(([name,at])=>({state:'edge',text:`${sidesText(at)}: ${name||'con canto'}`}));
  const rest:OutlineLine[]=unread.length===4?[{state:'unknown',text:'Cantos sin leer'}]:[...(doubts.length||bands.length?[]:[{state:'none' as const,text:'Sin canto'}]),...(unread.length?[{state:'unknown' as const,text:`Sin leer: ${lower(sidesText(unread))}`}]:[])];
  const lines=[...doubts,...bands,...rest];
  return {sides,placed,lines,text:lines.map(line=>line.text).join(' · '),label:[...lines.map(line=>line.text),...(why?[why.charAt(0).toUpperCase()+why.slice(1)]:[])].join('. '),width:WIDTH,height,untyped};
}
/** Mapa por id de pieza física: una fila agrupada de Piezas lleva todos sus ids. */
export function edgesByPiece(pieces:readonly CutlistPiece[]){
  return new Map(pieces.flatMap(piece=>(piece.ids?.length?piece.ids:[piece.id]).map(id=>[id,piece] as const)));
}
