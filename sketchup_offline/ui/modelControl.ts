// 0.8.53 «Que no falte ninguna pieza»: qué hay en el modelo y no llega a la guía ni al TXT. Lógica pura, sin React ni
// puente. Cuenta piezas físicas (cada instancia con geometría), con los mismos ids del árbol analizado, la guía y las
// filas de Maderera: así la cuenta cierra siempre, aunque la guía y el modelo se lean en momentos distintos.
import type {RawNode} from '../../lib/model';
import type {OutsidePiece,ProjectBoard} from './SheetOptimizationView';

const count=(n:number,one:string,many:string)=>`${n} ${n===1?one:many}`;
type NamedPiece={id:string;name:string;dimensions?:readonly number[]};
/** Algo del modelo que no está en la guía. `loose`: pieza suelta. `inside`: parte nueva de un mueble que sí está. */
export type OutsideNode={id:string;name:string;kind:'furniture'|'loose'|'inside';hidden:boolean;pieces:NamedPiece[]};

function piecesOf(node:RawNode):NamedPiece[]{
  return [...(node.mesh?[{id:node.id,name:node.name}]:[]),...node.children.flatMap(piecesOf)];
}
/** Lo que no está en `covered` (ids de piezas), en el nivel más alto en que falta entero: un ambiente con un solo mueble
 * en la guía devuelve los otros muebles, no el ambiente. */
export function outsideModel(roots:readonly RawNode[],covered:ReadonlySet<string>,guideIds:ReadonlySet<string>=new Set()):OutsideNode[]{
  const out:OutsideNode[]=[];
  const add=(node:RawNode,pieces:NamedPiece[],inside:boolean,loose:boolean)=>out.push({id:node.id,name:node.name.trim()||'Sin nombre',
    kind:inside?'inside':loose?'loose':'furniture',hidden:node.metadata?.effectiveVisible===false,pieces});
  (function visit(nodes:readonly RawNode[],inside:boolean){
    for(const node of nodes){
      const pieces=piecesOf(node),within=inside||guideIds.has(node.id),missing=pieces.filter(piece=>!covered.has(piece.id)).length;
      if(!missing)continue;
      if(missing===pieces.length&&![...guideIds].some(id=>id.startsWith(node.id+'/'))){add(node,pieces,within,!node.children.length);continue;}
      if(node.mesh&&!covered.has(node.id))add(node,[{id:node.id,name:node.name}],within,true);
      visit(node.children,within);
    }
  })(roots,false);
  return out;
}

const named=(list:readonly string[],max=3)=>{const shown=list.slice(0,max),rest=list.length-shown.length;
  return rest?`${shown.join(', ')} y ${rest} más`:shown.length>1?`${shown.slice(0,-1).join(', ')} y ${shown[shown.length-1]}`:shown.join('');};
/** «Falta 1 mueble del modelo: Bajo (7 piezas).» Las piezas sueltas van aparte. */
export function missingText(nodes:readonly OutsideNode[]):string{
  const furniture=nodes.filter(node=>node.kind==='furniture'),loose=nodes.filter(node=>node.kind==='loose');
  const names=named(furniture.map(node=>`${node.name} (${count(node.pieces.length,'pieza','piezas')}${node.hidden?', oculto':''})`)),looseNames=named(loose.map(node=>`${node.name}${node.hidden?' (oculta)':''}`));
  if(!furniture.length)return loose.length?`Hay ${count(loose.length,'pieza suelta','piezas sueltas')} fuera de los muebles: ${looseNames}.`:'';
  return `${furniture.length===1?'Falta 1 mueble':`Faltan ${furniture.length} muebles`} del modelo: ${names}.${loose.length?` Además, ${count(loose.length,'pieza suelta','piezas sueltas')}: ${looseNames}.`:''}`;
}

export type OutPiece={id:string;name:string;furniture:string;reason:string};
/** `hardware` (0.9.4): herrajes dibujados, que no van a la maderera ni faltan. */
export type PieceControl={total:number;inTxt:number;hardware:number;out:OutPiece[]};
type Boards={rows:readonly {id:string;detail:string}[];boards:readonly Pick<ProjectBoard,'rowIds'|'problems'|'blocker'|'fichas'>[];outside:readonly Pick<OutsidePiece,'id'|'reason'>[]};
export type ControlModel={roots:readonly RawNode[];furniture:readonly {id:string;name:string;pieces:readonly NamedPiece[]}[]};
export const REASONS:Record<OutsidePiece['reason'],string>={no_board:'Sin placa',two_boards:'Muestra placas distintas',not_rectangular:'No rectangular',no_axes:'Sin base ni altura',excluded:'Excluida',hardware:'Herraje: no va a la maderera'};
const OUTSIDE:Record<OutsideNode['kind'],string>={furniture:'Mueble fuera de la guía',loose:'Pieza suelta',inside:'Falta actualizar desde el modelo'};

/** Por qué una pieza de una placa que no se exporta queda afuera: lo suyo primero, después lo que frena a la placa. */
function boardReason(id:string,board:Boards['boards'][number]):string{
  const fichas=board.fichas||[],known=new Set(fichas.map(ficha=>ficha.reason)),own=board.problems.find(problem=>problem.id===id)?.reasons.filter(reason=>!known.has(reason))||[];
  if(own.some(reason=>/no entra en la /.test(reason)))return 'No entra en la placa';
  if(own.length)return own[0];
  if(fichas.length)return `Ficha incompleta: ${fichas.map(ficha=>ficha.name).join(', ')}`;
  return board.blocker?'Su placa lleva más de dos cantos o tiene un problema':'Otra pieza frena el TXT de su placa';
}
/** Todas las piezas del modelo, repartidas: las que van en un TXT y las de afuera con su motivo. `inTxt + hardware + out = total`. */
export function pieceControl({rows,boards,outside}:Boards,model:ControlModel):PieceControl{
  const owner=new Map(model.furniture.flatMap(f=>f.pieces.map(piece=>[piece.id,{furniture:f.name.trim()||'Sin nombre',name:piece.name}] as const)));
  const board=new Map(boards.flatMap(item=>item.rowIds.map(id=>[id,item] as const))),reasons=new Map(outside.map(item=>[item.id,item.reason]));
  const out:OutPiece[]=[];let inTxt=0,hardware=0;
  for(const row of rows){
    const on=board.get(row.id);
    if(on&&!on.problems.length&&!on.blocker){inTxt++;continue;}
    if(reasons.get(row.id)==='hardware'){hardware++;continue;}
    const known=owner.get(row.id),reason=reasons.get(row.id);
    out.push({id:row.id,name:row.detail.trim()||known?.name||'Sin detalle',furniture:known?.furniture||'—',reason:on?boardReason(row.id,on):reason&&REASONS[reason]||'Fuera de las placas'});
  }
  for(const node of outsideModel(model.roots,new Set(rows.map(row=>row.id)),new Set(model.furniture.map(f=>f.id))))
    for(const piece of node.pieces)out.push({id:piece.id,name:piece.name.trim()||'Sin nombre',furniture:node.kind==='furniture'?node.name:'—',reason:OUTSIDE[node.kind]});
  return {total:inTxt+hardware+out.length,inTxt,hardware,out};
}
/** «33 piezas en el modelo: 27 en el TXT y 6 afuera.» */
export function controlText({total,inTxt,hardware,out}:PieceControl):string{
  const pieces=`${count(total,'pieza','piezas')} en el modelo`;
  if(hardware)return `${pieces}: ${inTxt} en el TXT${out.length?', ':' y '}${count(hardware,'herraje','herrajes')}${out.length?` y ${out.length} afuera`:`, que no ${hardware===1?'va':'van'} a la maderera`}.`;
  return out.length?`${pieces}: ${inTxt} en el TXT y ${out.length} afuera.`:total===1?`${pieces}, en el TXT.`:`${pieces}, las ${total} en el TXT.`;
}
/** Lo que el mensaje de una exportación repite cuando quedan piezas afuera. */
export const missingPieces=(n:number)=>n>0?`${n===1?'Falta 1 pieza: no va':`Faltan ${n} piezas: no van`} en ningún TXT.`:'';
/** Un renglón por nombre, mueble y motivo, con cuántas son. */
export function groupOut(out:readonly OutPiece[]):(Omit<OutPiece,'id'>&{key:string;count:number})[]{
  const rows=new Map<string,Omit<OutPiece,'id'>&{key:string;count:number}>();
  for(const {name,furniture,reason} of out){const key=JSON.stringify([name,furniture,reason]),row=rows.get(key);if(row)row.count++;else rows.set(key,{key,name,furniture,reason,count:1});}
  return [...rows.values()];
}
