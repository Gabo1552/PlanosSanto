import {Vector3} from 'three';
import {plainMm,type Furniture,type Piece} from './model';
import {nameSuggestions,proposeOrientation} from './nameSuggestions';
import {camerasAwayFromFront,frontPieceIds,furnitureEnvelope,worldVertices} from './scene';

/**
 * Where each piece goes when assembling (0.8.55), so the sheet is enough on the bench. Two references only, both from the
 * outside of the furniture, where the tape is hooked:
 * - `height`: from the base of the body (legs and zócalo count, doors do not) to the lower face of a horizontal piece;
 * - `left`: from the outer face of the left lateral, looking at the front, to the left face of the piece.
 * They come from the real vertices in the front frame of the drawing (furnitureEnvelope), so a turned, moved or mirrored
 * furniture gives the same numbers. A piece that is not square to that frame has none: never a doubtful value.
 */
export type PiecePlace={height?:number;left?:number;
  /** A shelf, a rail or a raised piso: its height is worth printing. The top and what stands on the base are not. */
  shelf:boolean;
  /** An upright panel, and whether it stands between the two laterals. */
  upright:boolean;divider:boolean};
export type Places={pieces:ReadonlyMap<string,PiecePlace>;
  /** 0.8.68: pieces of a drawer box. They have no place. */
  drawers:ReadonlySet<string>;
  /** Legs or a zócalo lift the lowest board. */
  raised:boolean;
  /** Doors that hang below the body: the total height counts them and these heights do not. */
  hangingDoors:boolean};

/** Millimetres. A board is square to the frame when its extent along an axis is its own thickness. */
const SQUARE=.5,FLUSH=1,RAIL=200,OVERHANG=100,RAISED=30;
type Range=[number,number];
const size=(r:Range)=>r[1]-r[0];
const cache=new WeakMap<object,{key:string;places:Places}>();

export function piecePlaces(f:Furniture):Places{
  const away=camerasAwayFromFront(f).length>0,key=JSON.stringify([f.naming?.reference??null,f.referenceTransform??null,away]),hit=cache.get(f.pieces);
  if(hit&&hit.key===key)return hit.places;
  const places=measure(f,away);cache.set(f.pieces,{key,places});return places;
}
function measure(f:Furniture,away:boolean):Places{
  const pieces=new Map<string,PiecePlace>(),none:Places={pieces,drawers:new Set(),raised:false,hangingDoors:false};
  const envelope=furnitureEnvelope(f),orientation=proposeOrientation(f);
  // An oblique group whose front was never marked: nobody said which way is up.
  if(!envelope||orientation.askUp)return none;
  const range=(vertices:readonly Vector3[],axis:Vector3):Range=>{let min=Infinity,max=-Infinity;for(const v of vertices){const d=v.dot(axis);if(d<min)min=d;if(d>max)max=d;}return [min,max];};
  const fronts=new Set(frontPieceIds(f)),drawers=drawerPieces(f,orientation.orientation);
  const rows=f.pieces.map(p=>{const v=worldVertices(p),{alto,ancho,profundidad}=envelope.axes;return {p,up:range(v,alto),across:range(v,ancho),deep:range(v,profundidad)};});
  const body=rows.filter(r=>!fronts.has(r.p.id));if(!body.length)return none;
  const low=(list:typeof rows,axis:'up'|'across')=>Math.min(...list.map(r=>r[axis][0])),high=(list:typeof rows,axis:'up'|'across')=>Math.max(...list.map(r=>r[axis][1]));
  const base=low(body,'up'),top=high(body,'up'),leftEdge=low(body,'across'),rightEdge=high(body,'across');
  const thick=(p:Piece)=>p.dimensions[2],is=(value:number,wanted:number)=>Math.abs(value-wanted)<=SQUARE;
  const flat=(r:typeof rows[number])=>is(size(r.up),thick(r.p))&&size(r.across)>=size(r.up)-SQUARE&&size(r.deep)>=size(r.up)-SQUARE&&!(is(size(r.across),thick(r.p))&&is(size(r.deep),thick(r.p)));
  const slab=(p:Piece)=>p.dimensions[1]>=3*thick(p);
  const upright=(r:typeof rows[number])=>slab(r.p)&&is(size(r.across),thick(r.p))&&!flat(r);
  // A rail on edge (travesaño, listón de apoyo): it lies along the furniture and its lower edge is what gets marked.
  const rail=(r:typeof rows[number])=>{
    if(flat(r)||size(r.up)>RAIL)return false;
    const [thin,long]=is(size(r.deep),thick(r.p))?[r.deep,r.across]:[r.across,r.deep];
    return is(size(thin),thick(r.p))&&is(size(r.up),r.p.dimensions[1])&&is(size(long),r.p.dimensions[0])&&size(long)>=2*size(r.up);
  };
  const own=(r:typeof rows[number])=>!fronts.has(r.p.id)&&!drawers.has(r.p.id);
  const sides=body.filter(r=>own(r)&&upright(r)&&size(r.up)>=Math.max(150,(top-base)*.4)).sort((a,b)=>a.across[0]-b.across[0]);
  const first=sides[0],reference=!away&&first&&first.across[0]-leftEdge<=OVERHANG?first.across[0]:undefined;
  const lastRight=sides.length?Math.max(...sides.map(r=>r.across[1])):-Infinity;
  for(const r of rows){
    if(!own(r))continue;
    const level=flat(r),stands=upright(r),bar=rail(r),place:PiecePlace={shelf:false,upright:stands,divider:false};
    if(level||bar){
      place.height=r.up[0]-base;
      place.shelf=place.height>FLUSH&&r.up[1]<top-FLUSH;
    }
    if(reference!==undefined&&(level||stands||bar)&&r.across[0]>=reference-FLUSH){
      place.left=Math.max(0,r.across[0]-reference);
      place.divider=stands&&place.left>FLUSH&&!(r.across[1]>=lastRight-FLUSH&&rightEdge-r.across[1]<=OVERHANG);
    }
    if(place.height!==undefined||place.left!==undefined)pieces.set(r.p.id,place);
  }
  const boards=body.filter(r=>flat(r)&&slab(r.p));
  return {pieces,drawers,raised:boards.length>0&&low(boards,'up')-base>=RAISED,hangingDoors:low(rows,'up')<base-FLUSH};
}
/** «Lateral izq», «Piso», «Estante 2»; no «Lateral cajón». */
const CARCASS_PIECE=/^\s*(?:lateral(?:es)?|costados?|divisor(?:es)?|pisos?|bases?|techos?|tapas?|estantes?|z[oó]calos?|banquinas?)(?![\p{L}\p{N}])(?!.*(?<![\p{L}])caj)/iu;
/** Pieces of a drawer box: it hangs from its runners, so the height of its boards is not an assembly measure. */
function drawerPieces(f:Furniture,orientation:Parameters<typeof nameSuggestions>[1]):Set<string>{
  const parent=(id:string)=>id.includes('/')?id.slice(0,id.lastIndexOf('/')):'',found=new Set<string>();
  for(const row of nameSuggestions({...f,groupIdentical:false,naming:undefined},orientation,true))if(/^(Lateral|Fondo|Trasera|Delantera|Divisor) cajón$/.test(row.proposed||''))for(const id of row.ids)found.add(id);
  // 0.8.72: un módulo con las piezas de un cajón sueltas adentro no es un cajón: tiene tableros del cuerpo, más largos que esas piezas.
  const longest=(id:string)=>Math.max(...f.pieces.filter(p=>found.has(p.id)&&parent(p.id)===id).map(p=>p.dimensions[0]));
  const holds=(id:string)=>f.pieces.some(p=>parent(p.id)===id&&!found.has(p.id)&&CARCASS_PIECE.test(p.name)&&p.dimensions[0]>longest(id)+20);
  const groups=new Set([...found].map(parent).filter(id=>id&&id!==f.id&&parent(id)!==''&&!holds(id)));
  for(const p of f.pieces)if(groups.has(parent(p.id)))found.add(p.id);
  return found;
}

const mm=(value:number)=>plainMm(Number(value.toFixed(1)));
const listed=(values:number[])=>{const all=[...new Set([...values].sort((a,b)=>a-b).map(mm))];return all.length>1?`${all.slice(0,-1).join(', ')} y ${all[all.length-1]}`:all[0];};
const counted=(text:string,measured:number,total:number)=>measured<total?`${text} (${measured} de ${total})`:text;
export type RowPlace={
  /** «450, 850 y 1250», with the column when the equal pieces of the row sit at different heights in each one. */
  height?:string;
  /** Dividers: «600 y 1300». */
  left?:string;
  /** The same distance for a shelf: only the wide list of hoja 2 has room for it. */
  shelfLeft?:string};
/** What a row of the list prints. `parts`: its pieces by the code each one prints (more than one in a folded row). */
export function rowPlace(places:Places,parts:readonly {code:string;ids:readonly string[]}[]):RowPlace|undefined{
  const each=parts.map(part=>({code:part.code,...groupPlace(places,part.ids)}));
  const join=(key:keyof RowPlace)=>{const own=each.filter(e=>e[key]);return !own.length?undefined:each.length===1?own[0][key]:own.map(e=>`${e.code} ${e[key]}`).join('; ');};
  const row={height:join('height'),left:join('left'),shelfLeft:join('shelfLeft')};
  return row.height||row.left?row:undefined;
}
function groupPlace(places:Places,ids:readonly string[]):RowPlace{
  const all=ids.flatMap(id=>places.pieces.get(id)||[]),row:RowPlace={},shelves=all.filter(p=>p.height!==undefined),uprights=all.filter(p=>p.upright&&p.left!==undefined);
  if(uprights.some(p=>p.divider))row.left=counted(listed(uprights.map(p=>p.left!)),uprights.length,ids.length);
  if(!shelves.some(p=>p.shelf))return row;
  // Equal shelves in several columns: one list when it is the same in all of them, otherwise the heights of each column.
  const columns:{left?:number;heights:number[]}[]=[];
  for(const p of shelves){
    const column=columns.find(c=>c.left===undefined?p.left===undefined:p.left!==undefined&&Math.abs(c.left-p.left)<=FLUSH);
    if(column)column.heights.push(p.height!);else columns.push({left:p.left,heights:[p.height!]});
  }
  columns.sort((a,b)=>(a.left??0)-(b.left??0));
  const same=new Set(columns.map(c=>listed(c.heights))).size===1,known=columns.every(c=>c.left!==undefined);
  const text=same?`${listed(columns[0].heights)}${columns.length>1?' en cada columna':''}`
    :known?columns.map((c,i)=>`${listed(c.heights)} (a ${mm(c.left!)}${i?'':' de la izquierda'})`).join('; '):listed(shelves.map(p=>p.height!));
  row.height=counted(text,shelves.length,ids.length);
  if(known&&(same||columns.length===1)&&!row.left)row.shelfLeft=listed(columns.map(c=>c.left!));
  return row;
}
/** How the two measures are taken, for the sheet that prints them. */
export function placeReference(places:Places,{height,left}:{height:boolean;left:boolean}):{height?:string;left?:string}{
  return {...(height?{height:`de la base del mueble${places.raised?', con patas o zócalo,':''} a la cara de abajo de la pieza${places.hangingDoors?'; las puertas bajan más':''}`}:{}),
    ...(left?{left:'de la cara de afuera del lateral izquierdo a la cara izquierda de la pieza, mirando el frente'}:{})};
}
