// 0.9.4 · Los herrajes dibujados como piezas (un tirador, un riel, un barral) no van a la maderera: Maderera los dice aparte, sin pedir que se
// pinten. Lógica pura, con los nombres que ya reconoce Herrajes. Sacar del pedido una pieza de placa es peor que avisar de más: en la duda, no es.
import {barName,barOf,BAR_RULES,legOf,pieceName,railName} from './bars';
import {handleName,hingeName,lockName,pistonName} from './hardwareModel';
import {ledFicha,runnerName} from './hardwareNames';
import type {ControlModel} from './modelControl';
import type {OutsidePiece,ProjectBoard} from './SheetOptimizationView';

const fold=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
/** El nombre arranca con el herraje: «Frente con tirador» es un frente. */
const LEADS=/^(?:[^a-z]|(?:par(?:es)?|juegos?|de|barras?)(?![a-z]))*(?:tirador|manija|riel|carril|perfil|gola|barral|bisagra|corredera|guia|piston|amortiguador|resorte|brazo|cerradura|pata|tira|cinta|led)/;
const BOARD=/(?<![a-z0-9])(?:melaminas?|melaminic[oa]s?|mdf|fibrofacil|aglomerados?|multilaminados?|terciados?|fenolicos?|osb|enchapad[oa]s?|placas?|maderas?|maciz[oa]s?)(?![a-z0-9])/,METAL=/(?<![a-z0-9])(?:alum[a-z]*|acero|metal(?:ic[oa]s?)?|hierro|chapa|inox[a-z]*|cromad[oa]s?|zamak|bronce)(?![a-z0-9])/;
/** Tiene el espesor de una placa y el ancho de una tira: puede ser cortada. */
const strip=([,wide,thick]:readonly number[])=>(thick>=14.5&&thick<=19.5&&wide>=25)||(wide>=40&&((thick>=11.5&&thick<=12.5)||(thick>=24.5&&thick<=25.5)));

/** La pieza es un herraje. `size`: sus medidas, en cualquier orden. */
export function hardwarePiece(name:string,size:readonly number[]):boolean{
  const dims=[...size].sort((a,b)=>b-a),[long,wide,thick]=dims,own=pieceName(name),text=fold(own);
  if(!(thick>0)||!LEADS.test(text)||BOARD.test(text)||wide>BAR_RULES.sectionMaxMm)return false;
  // Estos nombres no los lleva una tira de placa.
  if(runnerName(own))return long<=1500&&wide<=75;
  if(hingeName(own)||lockName(own))return long<=300;
  if(pistonName(own))return long<=800;
  if(ledFicha({name:own,kind:'hardware'},'tape'))return wide<=30&&thick<=15;
  if(legOf(own,dims))return true;
  const kind=barOf(own,dims)?barName(own):null;
  if(kind==='Barral'||(kind==='Perfil LED'&&!strip(dims)))return true;
  return (!strip(dims)||METAL.test(text))&&(!!kind||(railName(own)&&long>=2*wide)||handleName(own));
}

type Read={plan:{rows:readonly {id:string;detail:string}[]};boards:readonly Pick<ProjectBoard,'key'|'rowIds'|'thicknessInList'>[];outside:readonly OutsidePiece[]};
/** Las placas y lo de afuera, con los herrajes aparte. Una placa de un espesor que su ficha no tiene y con solo herrajes es un tirador pintado: no
 * es un TXT (`skip`: las que «Exportar todos» no tiene que escribir). */
export function hardwareApart<T extends Read>(data:T,model?:ControlModel):Omit<T,'boards'|'outside'>&{boards:T['boards'][number][];outside:OutsidePiece[];skip:string[]}{
  const found=new Set((model?.furniture||[]).flatMap(f=>f.pieces.filter(p=>p.dimensions&&hardwarePiece(p.name,p.dimensions)).map(p=>p.id)));
  const painted=data.boards.filter(board=>board.thicknessInList===false&&board.rowIds.length>0&&board.rowIds.every(id=>found.has(id))),detail=new Map(data.plan.rows.map(row=>[row.id,row.detail]));
  return {...data,boards:data.boards.filter(board=>!painted.includes(board)),skip:painted.map(board=>board.key),
    outside:[...data.outside.map(item=>found.has(item.id)&&item.reason!=='excluded'&&item.reason!=='no_axes'?{id:item.id,detail:item.detail,reason:'hardware' as const}:item),
      ...painted.flatMap(board=>board.rowIds.map(id=>({id,detail:detail.get(id)||'',reason:'hardware' as const})))]};
}
