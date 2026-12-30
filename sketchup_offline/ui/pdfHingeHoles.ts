// 0.8.61: hoja de agujeros de las bisagras, última del mueble. Cada puerta vista por la cara de adentro, con la altura de sus
// cazoletas, y cada lateral o divisor por la cara que se agujerea, con la altura de las bases. Sale si a alguna puerta se le
// cambió una altura o si se pidió en Herrajes; trae todas las puertas con bisagras del mueble. Las cuentas son de hardwarePlacement.
import {degrees,rgb,type PDFPage} from 'pdf-lib';
import {plainMm,type Furniture} from '../../lib/model';
import {printedName} from '../../lib/pieceGroups';
import {pieceRows,type A4HardwareSource} from './a4Hardware';
import {PLACEMENT_RULES,doorPosition,planFurniture,sortedHeights,type DoorHinges,type HingeBase,type HingeSide} from './hardwarePlacement';
import {line,text,type Fonts,type Metrics} from './pdf';
import {BLUE,BOARD,FONT,FRONT,FRONT_ROOM,GRAY,INK,LEADING,TITLE,VALUE,drawHolePage,holePages,spread,where,type HoleBox,type HolePage} from './pdfShelfHoles';

export const HINGE_HOLES_TITLE='AGUJEROS PARA BISAGRAS';
const MM=72/25.4,PAGE_H=210*MM;
/** `edge`: el canto desde donde se mide, y de qué lado queda en el dibujo. `front`: distancia de ese canto al centro. */
type Hole={height:number;front:number;door?:string};
type Board={kind:'door'|'panel';id:string;side:HingeSide;width:number;height:number;edge:'BISAGRAS'|'FRENTE';edgeLeft:boolean;diameter:number;holes:Hole[];/** 0.8.66: el codo de sus bisagras. */codo?:number|null};
export type HingeGroup={board:Board;also:Board[];part?:string};
/** Alturas que se leen al lado de un dibujo aunque la hoja lleve todos los avisos que entran. */
const PER_DRAWING=16;
export type HingeHolePage=HolePage<HingeGroup>;

/** Las iguales comparten el dibujo: misma medida y mismos agujeros, aunque una sea espejo de la otra. */
function grouped(boards:Board[],code:(id:string)=>string):HingeGroup[]{
  const groups=new Map<string,HingeGroup>();
  for(const board of boards){
    const key=JSON.stringify([board.kind,board.width,board.height,board.holes.map(h=>[h.height,h.front,board.kind==='panel'?h.door:'']),board.kind==='door'?board.codo??'':code(board.id)]),same=groups.get(key);
    if(same)same.also.push(board);else groups.set(key,{board,also:[]});
  }
  return [...groups.values()];
}
/** Un lateral con muchas puertas apiladas va en varios dibujos, de abajo hacia arriba: en uno solo los números se encimaban. */
function split(group:HingeGroup):HingeGroup[]{
  const {holes}=group.board,total=Math.ceil(holes.length/PER_DRAWING);if(total<2)return [group];
  return Array.from({length:total},(_,i)=>({...group,board:{...group.board,holes:holes.slice(i*PER_DRAWING,(i+1)*PER_DRAWING)},part:`${i+1} de ${total}`}));
}
const sideText=(side:HingeSide)=>side==='left'?'a la izquierda':'a la derecha';
/** Hojas de bisagras de un mueble, sin dibujarlas; ninguna si no se pidió ni se cambió nada. `code`: el que se imprime. */
export function hingeHolePages(f:Furniture,fonts:Metrics,code:(id:string)=>string,{roles={},setups={},sides:chosen={}}:A4HardwareSource={}):{pages:HingeHolePage[];notices:string[]}{
  // 0.8.65: también si las alturas se escribieron con la herramienta Herrajes.
  if(!f.hingeHoles?.length&&!f.pieces.some(p=>setups[p.id]?.heights?.length&&!setups[p.id].lift))return {pages:[],notices:[]};
  let plan:ReturnType<typeof planFurniture>;
  try{plan=planFurniture(f,pieceRows(f),chosen,roles,code,setups);}
  catch{return {pages:[],notices:['No se pudo calcular la hoja de agujeros de las bisagras. Revisá las puertas en Herrajes.']};}
  const {doors}=plan,name=new Map(f.pieces.map(p=>[p.id,printedName(p.name)]));
  // Dos puertas con el mismo código se distinguen por dónde están.
  const twin=(d:DoorHinges)=>doors.some(o=>o!==d&&code(o.pieceId)===code(d.pieceId)),position=(d:DoorHinges)=>doorPosition(d,doors.filter(o=>code(o.pieceId)===code(d.pieceId)));
  const notices=doors.flatMap(d=>d.issues.map(issue=>`${code(d.pieceId)}${twin(d)?` ${position(d)}`:''}: ${issue}.`));
  // Una rebatible lleva las bisagras arriba, y acá se calculan de costado (Herrajes también lo avisa).
  const wide=doors.filter(d=>d.widthMm>d.heightMm+.5),wideCodes=[...new Set(wide.map(d=>code(d.pieceId)))].join(', ');
  if(wide.length)notices.push(wide.length===1?`${wideCodes}: es más ancha que alta. Si es rebatible, no uses esta hoja para esa puerta.`:`${wideCodes}: son más anchas que altas. Si son rebatibles, no uses esta hoja para esas puertas.`);
  // Alturas escritas en una pieza que hoy no lleva bisagras: sin decirlo, la puerta faltaría en la hoja.
  const lost=(f.hingeHoles||[]).filter(h=>h.heights&&!plan.lifts.some(d=>(d.parts||[d.pieceId]).includes(h.pieceId))&&f.pieces.some(p=>p.id===h.pieceId)&&!doors.some(d=>d.pieceId===h.pieceId));
  if(lost.length)notices.push(`${[...new Set(lost.map(h=>code(h.pieceId)))].join(', ')}: tiene alturas de bisagras escritas y hoy no lleva bisagras. Revisala en Herrajes.`);
  if(plan.lifts.length)notices.push(`${[...new Set(plan.lifts.map(d=>code(d.pieceId)))].join(', ')}: abre hacia arriba, con las bisagras arriba. No está en esta hoja.`);
  if(!doors.length)return {pages:[],notices:notices.length?notices:['Se pidió la hoja de agujeros de bisagras y el mueble no tiene puertas con bisagras.']};
  const cups=doors.map((d):Board=>({kind:'door',id:d.pieceId,side:d.side,codo:d.codo,width:d.widthMm,height:d.heightMm,edge:'BISAGRAS',
    // Vista por adentro: las bisagras de la izquierda quedan a la derecha del dibujo.
    edgeLeft:d.side==='right',diameter:PLACEMENT_RULES.cupDiameterMm,holes:sortedHeights(d.heights).map(height=>({height,front:PLACEMENT_RULES.cupCenterFromEdgeMm}))}));
  const panels=new Map<string,Board&{across:number}>();
  for(const d of doors)for(const base of d.bases.filter((b):b is HingeBase=>!!b)){
    const key=`${base.panelId}|${base.face}`;
    let board=panels.get(key);
    // Mirando la cara que da a la derecha, el frente queda a la izquierda.
    if(!board)panels.set(key,board={kind:'panel',id:base.panelId,side:base.face,width:base.panelWidth,height:base.panelHeight,edge:'FRENTE',edgeLeft:base.face==='right',diameter:PLACEMENT_RULES.cupDiameterMm/3,holes:[],across:base.across+(base.face==='right'?.1:0)});
    board.holes.push({height:base.height,front:base.front,door:code(d.pieceId)});
  }
  const sides=[...panels.values()].sort((a,b)=>a.across-b.across);
  for(const board of sides)board.holes.sort((a,b)=>a.height-b.height);
  const intro=`Puertas: vistas por la cara de adentro, cazoletas de Ø${plainMm(PLACEMENT_RULES.cupDiameterMm)}, altura desde el canto de abajo de la puerta. Laterales y divisores: centro de cada base, altura desde el canto de abajo de esa pieza. Confirmá con tu bisagra las distancias al canto antes de agujerear.`;
  const doorGroups=grouped(cups,code);
  // Un código con más de un dibujo: cada puerta dice dónde va. Un par con bisagras a cada lado ya se distingue por el lado.
  const apart=(id:string)=>{
    const drawn=doorGroups.map(g=>[g.board,...g.also].filter(b=>code(b.id)===code(id))).filter(g=>g.length),all=drawn.flat();
    return drawn.length>1||all.length>2&&new Set(all.map(b=>b.side)).size>1;
  };
  const pages=holePages<HingeGroup>([...doorGroups,...grouped(sides,code)].flatMap(split),intro,notices,'Herrajes',fonts,({board,also,part},lines)=>{
    const own=(b:Board)=>b.kind==='door'?`bisagras ${b.codo==null?'':`codo ${b.codo} `}${sideText(b.side)}, mirando de frente`:where(f,{panelId:b.id,face:b.side});
    const door=doors.find(d=>d.pieceId===board.id);
    const same=(mirrored:boolean)=>{
      const list=also.filter(b=>(b.side!==board.side)===mirrored);if(!list.length)return [];
      if(board.kind==='panel')return [`${mirrored?'Igual y espejado':'Igual'}: ${list.map(b=>`${code(b.id)} ${own(b)}`).join('; ')}`];
      // Puertas iguales pueden llevar el mismo código: se dice cuántas son y, si ese código tiene otro dibujo, cuáles.
      const names=[...new Set(list.map(b=>[code(b.id)===code(board.id)?'':code(b.id),apart(b.id)?position(doors.find(d=>d.pieceId===b.id)!):''].filter(Boolean).join(' ')))].filter(Boolean),count=list.length>1?`${list.length} iguales`:'Otra igual';
      return [`${count}${mirrored?` y espejada${list.length>1?'s':''}`:''}${names.length?`: ${names.join('; ')}`:''}${mirrored?`, bisagras ${sideText(list[0].side)}`:''}`];
    };
    const parts=board.kind==='door'&&door&&door.name!==f.pieces.find(p=>p.id===board.id)?.name;
    return {title:lines(`${code(board.id)} ${parts?printedName(door!.name):name.get(board.id)}`,TITLE),
      sub:[`${own(board)}${part?` · parte ${part}`:''}`,...(door&&apart(board.id)?[position(door)]:[]),...same(false),...same(true)].flatMap(s=>lines(s[0].toLocaleUpperCase('es')+s.slice(1),FONT))};
  });
  return {pages,notices};
}

export function drawHingeHoles(page:PDFPage,sheet:HingeHolePage,fonts:Fonts){
  drawHolePage(page,HINGE_HOLES_TITLE,sheet,fonts,({board},box)=>drawBoard(page,board,box,fonts));
}
function drawBoard(page:PDFPage,d:Board,box:HoleBox,fonts:Fonts){
  const font=fonts.regular,wide=(s:string,size:number)=>font.widthOfTextAtSize(s,size);
  // Con una sola puerta en el lateral su código sobra.
  const several=new Set(d.holes.map(h=>h.door)).size>1,labels=d.holes.map(h=>({value:plainMm(h.height),door:several?` ${h.door}`:''}));
  const fronts=[...new Set(d.holes.map(h=>h.front))].sort((a,b)=>a-b),side=Math.max(14*MM,...labels.map(l=>wide(l.value,VALUE)+wide(l.door,FONT)))+7*MM;
  const top=box.top+1*MM,room=box.bottom-(fronts.length+1)*LEADING-2*MM-top,scale=Math.min((box.width-side-FRONT_ROOM)/d.width,room/d.height),w=d.width*scale,h=d.height*scale,base=top+h;
  const boardX=d.edgeLeft?box.x+FRONT_ROOM:box.x+box.width-FRONT_ROOM-w,X=(front:number)=>d.edgeLeft?boardX+front*scale:boardX+w-front*scale,Y=(height:number)=>base-height*scale;
  page.drawRectangle({x:boardX,y:PAGE_H-base,width:w,height:h,color:BOARD,borderColor:INK,borderWidth:.8});
  const edge=X(0),far=X(d.width),out=d.edgeLeft?1:-1,word=wide(d.edge,FRONT);
  line(page,edge,top,edge,base,BLUE,2.4);
  page.drawText(d.edge,{x:d.edgeLeft?edge-3:edge+3+FRONT*.72,y:PAGE_H-(top+base)/2-word/2,size:FRONT,font,color:BLUE,rotate:degrees(90)});
  const row=VALUE+3,tops=spread(d.holes.map(o=>Y(o.height)-row/2).reverse(),d.holes.map(()=>row),top-2,Math.max(base+2,top-2+row*d.holes.length)).reverse();
  d.holes.forEach((o,i)=>{
    const x=X(o.front),y=Y(o.height),at=tops[i]+row/2,radius=Math.max(1.8,d.diameter*scale/2);
    line(page,x+out*radius,y,far+out*2*MM,y,BLUE,.4,[2,2]);line(page,far+out*2*MM,y,far+out*5*MM,at,BLUE,.4);
    page.drawCircle({x,y:PAGE_H-y,size:radius,color:rgb(1,1,1),borderColor:INK,borderWidth:.9});
    line(page,x-1.4,y,x+1.4,y,INK,.5);line(page,x,y-1.4,x,y+1.4,INK,.5);
    const {value,door}=labels[i],total=wide(value,VALUE)+wide(door,FONT),from=d.edgeLeft?far+6*MM:far-6*MM-total;
    text(page,value,from,at-VALUE*.6,VALUE,font,INK);if(door)text(page,door,from+wide(value,VALUE),at-VALUE*.6+2,FONT,font,GRAY);
  });
  // Del canto al centro: el dibujo es chico, el número va al lado.
  fronts.forEach((v,i)=>{
    const s=plainMm(v),y=base+3*MM+i*LEADING,x2=X(v);
    line(page,edge,y,x2,y,BLUE,.6);for(const x of [edge,x2])line(page,x,y-2,x,y+2,BLUE,.6);
    text(page,s,d.edgeLeft?Math.max(x2,edge)+3:Math.min(x2,edge)-3-wide(s,9),y-5.4,9,font);
  });
}
