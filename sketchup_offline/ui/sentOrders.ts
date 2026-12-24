// 0.8.56 «Cambios desde el TXT»: lo que se mandó en el último TXT de cada placa contra las piezas de hoy. Lógica pura, sin
// React ni puente. Ruby (SentOrders, workshop.rb) guarda lo mandado y decide si es la misma obra; acá solo se compara.
import {mm} from '../../lib/model';

/** Cantos en el orden del TXT: arriba y abajo (largo), izquierda y derecha (ancho). Cada uno, su ficha o nada. */
export type SentPiece={id:string;code:string;name:string;base:number;height:number;edges:(string|null)[];/** Salió en un TXT anterior al de su placa. */at?:string};
type BoardId={key:string;name:string;sku:string;thicknessMm:number;grain:boolean|null};
export type SentBoard=BoardId&{savedAt:string;edgeNames:Record<string,string>;pieces:SentPiece[]};
export type SentStatus='none'|'ok'|'other_file'|'different'|'damaged'|'newer'|'unreadable';
export type Sent={status:SentStatus;boards:SentBoard[];/** Piezas de muebles que siguen en el modelo y hoy no están en la guía. */outside?:string[];file?:string;unsaved?:boolean;setAside?:boolean};
export type NowBoard=BoardId&{pieces:SentPiece[]};
export type NowOrder={boards:NowBoard[];outside:{id:string;reason:string}[];edgeNames:Record<string,string>};

export type ChangeTag='Nueva'|'Cambió'|'Otra placa'|'Sacada';
export type ChangeRow={tag:ChangeTag;name:string;codes:string[];count:number;text:string};
export type BoardChanges={key:string;label:string;savedAt:string;notes:string[];rows:ChangeRow[]};
export type SentComparison={boards:BoardChanges[];counts:{added:number;changed:number;moved:number;removed:number};/** Placas que cambiaron de veta. */grain:string[];
  /** Nombres o códigos distintos: no cambian el pedido. */renamed:number;/** Piezas que no se comparan. */outside:number;/** Placas de hoy que nunca se exportaron. */unsent:string[];dates:string[];sentBoards:number};

const TOLERANCE=0.05,ORDER:ChangeTag[]=['Nueva','Cambió','Otra placa','Sacada'];
const collator=new Intl.Collator('es',{numeric:true});
const same=(a:number,b:number)=>Math.abs(a-b)<=TOLERANCE;
const label=(board:Pick<BoardId,'name'|'thicknessMm'>)=>`${board.name} · ${mm(board.thicknessMm)} mm`;
const size=(piece:Pick<SentPiece,'base'|'height'>)=>`${mm(piece.base)} × ${mm(piece.height)}`;
const leaf=(id:string)=>id.slice(id.lastIndexOf('/')+1);
const inside=(long:string,short:string)=>long.endsWith('/'+short);
const pair=(a:string|null,b:string|null)=>[a||'',b||''].sort().join('|');
const turned=(piece:SentPiece):SentPiece=>({...piece,base:piece.height,height:piece.base,edges:[piece.edges[2],piece.edges[3],piece.edges[0],piece.edges[1]]});
const sameEdges=(a:SentPiece,b:SentPiece)=>pair(a.edges[0],a.edges[1])===pair(b.edges[0],b.edges[1])&&pair(a.edges[2],a.edges[3])===pair(b.edges[2],b.edges[3]);
const join=(list:string[])=>list.length>1?`${list.slice(0,-1).join(', ')} y ${list[list.length-1]}`:list.join('');

/** «2 largos y 1 ancho»; con `names`, de qué canto es cada lado. */
function edgesText(edges:SentPiece['edges'],names?:Record<string,string>):string{
  const parts=(list:(string|null)[],suffix='')=>{const long=list.slice(0,2).filter(Boolean).length,wide=list.slice(2).filter(Boolean).length;
    return [long?`${long} ${long===1?'largo':'largos'}${suffix}`:'',wide?`${wide} ${wide===1?'ancho':'anchos'}${suffix}`:''].filter(Boolean);};
  if(!edges.some(Boolean))return 'ninguno';
  return names?join([...new Set(edges.filter((id):id is string=>!!id))].flatMap(id=>parts(edges.map(edge=>edge===id?id:null),` de ${names[id]||'otro canto'}`))):join(parts(edges));
}
/** Lo que cambió para cortarla. En una placa sin veta vale la posición más parecida: girarla no es un cambio. */
function differences(a:SentPiece,b:SentPiece,noGrain:boolean,names:Record<string,string>):string[]{
  const between=(now:SentPiece)=>{const out:string[]=[];
    if(!same(a.base,now.base))out.push(`largo ${mm(a.base)} → ${mm(now.base)}`);
    if(!same(a.height,now.height))out.push(`ancho ${mm(a.height)} → ${mm(now.height)}`);
    if(!sameEdges(a,now)){const before=edgesText(a.edges),after=edgesText(now.edges),product=before===after;out.push(`cantos: ${product?edgesText(a.edges,names):before} → ${product?edgesText(now.edges,names):after}`);}
    return out;};
  const direct=between(b);if(!direct.length)return direct;
  const other=turned(b),flipped=between(other);
  if(noGrain)return flipped.length<direct.length?flipped:direct;
  // Con veta, las medidas cruzadas son la misma pieza cortada en el otro sentido.
  if(!same(a.base,a.height)&&same(a.base,b.height)&&same(a.height,b.base))return [`veta girada: ${size(a)} → ${size(b)}`,...flipped];
  return direct;
}
const sentence=(parts:string[])=>{const text=parts.join(', ');return text.charAt(0).toUpperCase()+text.slice(1);};
/** Dos piezas con la misma clave son el mismo renglón de un pedido. */
function content(piece:SentPiece,noGrain:boolean):string{
  const key=(p:SentPiece)=>JSON.stringify([p.name.trim(),Math.round(p.base*10),Math.round(p.height*10),pair(p.edges[0],p.edges[1]),pair(p.edges[2],p.edges[3])]);
  return noGrain?[key(piece),key(turned(piece))].sort()[0]:key(piece);
}
type Placed={piece:SentPiece;board?:NowBoard;reason?:string};

/** Empareja lo mandado con las piezas de hoy por identidad: el mismo id; el mismo id adentro de otro grupo o fuera del que tenía; o la
 * misma pieza en otra copia del mueble. Se resuelve el pedido entero de una vez, siempre una con una: si hay dos candidatas, ninguna.
 * `away`: siguen en el modelo, fuera de la guía. Ninguna pieza de hoy ocupa su lugar. */
function matchPieces(sentIds:readonly string[],now:ReadonlyMap<string,Placed>,away:ReadonlySet<string>):Map<string,Placed>{
  const found=new Map<string,Placed>(),used=new Set<string>();
  for(const id of sentIds){const hit=now.get(id);if(hit){found.set(id,hit);used.add(id);}}
  for(const fits of [(a:string,b:string)=>inside(a,b)||inside(b,a),()=>true]){
    const byLeaf=new Map<string,string[]>(),wanted=new Map<string,number>();
    for(const id of now.keys())if(!used.has(id)){const key=leaf(id),list=byLeaf.get(key);if(list)list.push(id);else byLeaf.set(key,[id]);}
    const options=sentIds.filter(id=>!found.has(id)&&!away.has(id)).map(sentId=>({sentId,ids:(byLeaf.get(leaf(sentId))||[]).filter(id=>fits(id,sentId))}));
    for(const {ids} of options)for(const id of ids)wanted.set(id,(wanted.get(id)||0)+1);
    for(const {sentId,ids} of options)if(ids.length===1&&wanted.get(ids[0])===1){found.set(sentId,now.get(ids[0])!);used.add(ids[0]);}
  }
  return found;
}

export function compareSent(sent:Sent,now:NowOrder):SentComparison{
  const result:SentComparison={boards:[],counts:{added:0,changed:0,moved:0,removed:0},grain:[],renamed:0,outside:0,unsent:[],dates:[],sentBoards:0};
  if(sent.status!=='ok'||!sent.boards.length)return result;
  const names={...Object.assign({},...sent.boards.map(board=>board.edgeNames)) as Record<string,string>,...now.edgeNames};
  // Una ficha de canto rehecha con el mismo nombre es el mismo canto.
  const edgeByName=new Map(Object.entries(now.edgeNames).map(([id,name])=>[name,id])),edgeNow=(id:string|null)=>id&&!(id in now.edgeNames)&&edgeByName.get(names[id])||id;
  const places=new Map<string,Placed>();
  for(const board of now.boards)for(const piece of board.pieces)places.set(piece.id,{piece,board});
  for(const {id,reason} of now.outside)if(!places.has(id))places.set(id,{piece:{id,code:'',name:'',base:0,height:0,edges:[]},reason});
  // La misma placa: la misma ficha y espesor; o, si esa ya no está, otra ficha con el mismo nombre, código y espesor.
  const byKey=new Map(now.boards.map(board=>[board.key,board])),sentKeys=new Set(sent.boards.map(board=>board.key));
  const alike=(a:BoardId,b:BoardId)=>a.name===b.name&&a.sku===b.sku&&a.thicknessMm===b.thicknessMm;
  const pairs=sent.boards.map(board=>({board:{...board,pieces:board.pieces.map(piece=>({...piece,edges:piece.edges.map(edgeNow)}))},today:byKey.get(board.key)||now.boards.find(item=>!sentKeys.has(item.key)&&alike(item,board))}));
  // Una pieza puede figurar en dos TXT (salió en una placa y después en otra): es una sola.
  const away=new Set(sent.outside),all=matchPieces([...new Set(sent.boards.flatMap(board=>board.pieces.map(piece=>piece.id)))],places,away);
  const matches=pairs.map(({board})=>new Map(board.pieces.flatMap(piece=>{const hit=all.get(piece.id);return hit?[[piece,hit] as const]:[];})));
  const origin=new Map<string,SentBoard[]>();
  matches.forEach((found,index)=>{for(const {piece} of found.values()){const list=origin.get(piece.id);if(list)list.push(pairs[index].board);else origin.set(piece.id,[pairs[index].board]);}});
  const moved=new Set<string>(),renamed=new Set<string>(),outside=new Set<string>(),paired=new Set<NowBoard>();
  pairs.forEach(({board,today},index)=>{
    const found=matches[index],noGrain=board.grain===false&&(!today||today.grain===false),rows=new Map<string,ChangeRow>(),notes:string[]=[];
    if(today)paired.add(today);
    const add=(tag:ChangeTag,piece:SentPiece,text:string)=>{const key=JSON.stringify([tag,piece.name,text]),row=rows.get(key);
      if(row){row.count++;if(piece.code)row.codes.push(piece.code);}else rows.set(key,{tag,name:piece.name.trim()||'Sin nombre',codes:piece.code?[piece.code]:[],count:1,text});};
    const removed:{piece:SentPiece;reason?:string}[]=[];
    for(const piece of board.pieces){
      const hit=found.get(piece);
      if(!hit){if(away.has(piece.id))outside.add(piece.id);else removed.push({piece});continue;}
      if(!hit.board){removed.push({piece,reason:hit.reason});continue;}
      const changes=differences(piece,hit.piece,hit.board===today?noGrain:board.grain===false||hit.board.grain===false,names);
      if(hit.board!==today){moved.add(hit.piece.id);add('Otra placa',hit.piece,`Pasó a ${label(hit.board)}${changes.length?`. ${sentence(changes)}`:''}`);}
      else if(changes.length){result.counts.changed++;add('Cambió',hit.piece,sentence(changes));}
      if(piece.name!==hit.piece.name||piece.code!==hit.piece.code)renamed.add(hit.piece.id);
    }
    const mine=new Set([...found.values()].map(hit=>hit.piece.id)),fresh:SentPiece[]=[];
    for(const piece of today?.pieces||[]){
      if(mine.has(piece.id))continue;
      const from=origin.get(piece.id);
      if(from){moved.add(piece.id);add('Otra placa',piece,`Viene de ${label(from[0])}. ${size(piece)}`);}else fresh.push(piece);
    }
    // Mismo nombre, medidas y cantos con otro id (se rehízo la pieza): para el pedido es la misma.
    const spare=new Map<string,number>();for(const item of removed)if(!item.reason){const key=content(item.piece,noGrain);spare.set(key,(spare.get(key)||0)+1);}
    const replaced=new Map<string,number>(),added=fresh.filter(piece=>{const key=content(piece,noGrain),free=spare.get(key)||0;if(!free)return true;spare.set(key,free-1);replaced.set(key,(replaced.get(key)||0)+1);return false;});
    const gone=removed.filter(item=>{const key=content(item.piece,noGrain),free=item.reason?0:replaced.get(key)||0;if(!free)return true;replaced.set(key,free-1);return false;});
    const tally=(pieces:readonly SentPiece[])=>{const map=new Map<string,number>();for(const piece of pieces){const key=content(piece,noGrain);map.set(key,(map.get(key)||0)+1);}return map;};
    const before=tally(board.pieces),after=tally(today?.pieces||[]),extra=tally(added),missing=tally(gone.map(item=>item.piece));
    const amount=(key:string,step:number)=>{const a=before.get(key)||0,b=after.get(key)||0;return a&&b&&b-a===step?`Cantidad ${a} → ${b}`:'';};
    for(const piece of added){const key=content(piece,noGrain);result.counts.added++;add('Nueva',piece,amount(key,extra.get(key)!)||size(piece));}
    for(const {piece,reason} of gone){const key=content(piece,noGrain);result.counts.removed++;add('Sacada',piece,reason||amount(key,-missing.get(key)!)||size(piece));}
    if(!today)notes.push('Ya no está en el proyecto.');
    else if((today.grain===false)!==(board.grain===false)){notes.push(today.grain===false?'La ficha ahora dice sin veta.':'La ficha ahora dice con veta.');result.grain.push(label(today));}
    // Una placa que ya no está y de la que no falta nada (sus muebles no están en la guía) no es un cambio.
    if(rows.size||(today&&notes.length))result.boards.push({key:board.key,label:label(board),savedAt:board.savedAt,notes,rows:[...rows.values()].sort((a,b)=>ORDER.indexOf(a.tag)-ORDER.indexOf(b.tag)||collator.compare(a.name,b.name)||collator.compare(a.text,b.text))});
  });
  result.counts.moved=moved.size;result.renamed=renamed.size;result.outside=outside.size;result.sentBoards=sent.boards.length;
  result.unsent=now.boards.filter(board=>!paired.has(board)).map(label);result.dates=[...new Set(sent.boards.map(board=>board.savedAt.slice(0,10)))];
  return result;
}

/** «12/12», con el año si no es el de hoy. La fecha es la de la computadora que exportó. */
export function dayText(iso:string,today=new Date()):string{
  const [year,month,day]=iso.slice(0,10).split('-');return `${day}/${month}${Number(year)===today.getFullYear()?'':`/${year}`}`;
}
/** La línea que se ve siempre. */
export function summaryText({counts,grain,boards,dates,sentBoards}:SentComparison,today=new Date()):string{
  const one=sentBoards===1,day=dates.length===1?dayText(dates[0],today):'';
  if(!boards.length)return day?`Igual ${one?'al TXT':'a los TXT'} del ${day}.`:'Igual al último TXT de cada placa.';
  const count=(n:number,single:string,many:string)=>n?[`${n} ${n===1?single:many}`]:[];
  const parts=[...count(counts.added,'nueva','nuevas'),...count(counts.changed,'cambiada','cambiadas'),...count(counts.moved,'pasó a otra placa','pasaron a otra placa'),...count(counts.removed,'sacada','sacadas'),...(grain.length?[`la veta de ${join(grain)}`]:[])];
  return `Cambió desde ${day?`${one?'el TXT':'los TXT'} del ${day}`:'el último TXT de cada placa'}: ${join(parts)}.`;
}
/** Cuando no hay con qué comparar, por qué. Vacío si nunca se exportó un TXT. */
export function noComparisonText({status,file}:Pick<Sent,'status'|'file'>):string{
  if(status==='other_file')return `Los TXT de estos muebles salieron de otro archivo (${file}): no se comparan.`;
  if(status==='different')return 'El último TXT de este archivo parece de otra obra: no se compara.';
  if(status==='newer')return 'El último TXT se guardó con una versión más nueva de Planos Santo: no se compara.';
  if(status==='damaged'||status==='unreadable')return 'No se pudo leer qué se mandó en el último TXT: no se compara.';
  return '';
}
