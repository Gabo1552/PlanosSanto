// 0.8.61: hoja de agujeros de los herrajes, después de la de estantes. 0.8.70: también las correderas, los pistones y las puertas que abren
// hacia arriba, si se pidió la hoja; cada lateral va una sola vez, con todo lo que lleva. Cada puerta vista por la cara de adentro, con la altura de sus
// cazoletas, y cada lateral o divisor por la cara que se agujerea, con la altura de las bases. Sale si a alguna puerta se le
// cambió una altura o si se pidió en Herrajes; trae todas las puertas con bisagras del mueble. Las cuentas son de hardwarePlacement.
import {degrees,rgb,type PDFPage} from 'pdf-lib';
import {plainMm,type Furniture} from '../../lib/model';
import {printedName} from '../../lib/pieceGroups';
import {pieceRows,type A4HardwareSource} from './a4Hardware';
import {PLACEMENT_RULES,doorPosition,planFurniture,sortedHeights,type DoorHinges,type HingeBase,type HingeSide,type LeafHandle} from './hardwarePlacement';
import {line,text,type Fonts,type Metrics} from './pdf';
import {BLUE,BOARD,FONT,FRONT,FRONT_ROOM,GRAY,INK,LEADING,TITLE,VALUE,drawHolePage,holePages,spread,where,type HoleBox,type HolePage} from './pdfShelfHoles';

export const HINGE_HOLES_TITLE='AGUJEROS PARA BISAGRAS',HARDWARE_HOLES_TITLE='AGUJEROS PARA HERRAJES';
const MM=72/25.4,PAGE_H=210*MM;
/** `edge`: el canto desde donde se mide, y de qué lado queda en el dibujo. `front`: distancia de ese canto al centro. */
type Kind='cup'|'base'|'piston'|'runner'|'screw';
type Hole={height:number;front:number;door?:string;kind?:Kind;
  /** 0.8.70: una corredera: de dónde a dónde va, desde el frente. Sin `front` propio en la telescópica: se atornilla por sus agujeros. */line?:[number,number]};
type Board={kind:'door'|'panel'|'lift'|'roof';id:string;side:HingeSide;width:number;height:number;edge:'BISAGRAS'|'FRENTE';edgeLeft:boolean;diameter:number;holes:Hole[];/** 0.9.3: los agujeros del tirador y la cerradura; sus medidas van escritas abajo del título. */marks?:Mark[];notes?:string[];/** 0.8.66: el codo de sus bisagras. */codo?:number|null};
/** `front`, desde el canto de las bisagras, como en `Hole`. */
type Mark={front:number;height:number;lock?:true};
export type HingeGroup={board:Board;also:Board[];part?:string};
/** Alturas que se leen al lado de un dibujo aunque la hoja lleve todos los avisos que entran. */
const PER_DRAWING=16;
export type HingeHolePage=HolePage<HingeGroup>;

/** Las iguales comparten el dibujo: misma medida y mismos agujeros, aunque una sea espejo de la otra. */
function grouped(boards:Board[],code:(id:string)=>string):HingeGroup[]{
  const groups=new Map<string,HingeGroup>();
  for(const board of boards){
    const key=JSON.stringify([board.kind,board.width,board.height,board.holes.map(h=>[h.height,h.front,h.kind,h.line,board.kind==='panel'||board.kind==='roof'?h.door:'']),board.kind==='door'||board.kind==='lift'?board.codo??'':code(board.id),board.marks,board.notes]),same=groups.get(key);
    if(same)same.also.push(board);else groups.set(key,{board,also:[]});
  }
  return [...groups.values()];
}
/** Un lateral con muchas puertas apiladas va en varios dibujos, de abajo hacia arriba: en uno solo los números se encimaban. */
function split(group:HingeGroup):HingeGroup[]{
  const {holes}=group.board,total=Math.ceil(holes.length/PER_DRAWING);if(total<2)return [group];
  return Array.from({length:total},(_,i)=>({...group,board:{...group.board,holes:holes.slice(i*PER_DRAWING,(i+1)*PER_DRAWING)},part:`${i+1} de ${total}`}));
}
/** 0.9.3: dónde van el tirador y la cerradura, desde los bordes más cercanos. Un agujero que cae afuera de la pieza no se manda a hacer. */
function frontHoles(own:LeafHandle):{points:[number,number][];notes:string[]}{
  const {handle,lock,widthMm:width,heightMm:height}=own,notes:string[]=[],mm=(value:number)=>plainMm(Number(value.toFixed(1))),up=(y:number)=>y>height/2+.05;
  const inside=!!handle?.holes.every(([x,y])=>x>0&&y>0&&x<width&&y<height),points=inside?handle!.holes:[];
  const across=(x:number)=>Math.abs(x-width/2)<.5?'al medio del ancho':`a ${mm(Math.min(x,width-x))} del canto libre`,along=(y:number,top=up(y))=>`${mm(top?height-y:y)} del canto de ${top?'arriba':'abajo'}`;
  if(handle&&inside){
    const [first,last]=points,word=points.length>1?'agujeros':'agujero';
    if(handle.vertical){const top=up(handle.y),values=points.map(([,y])=>top?height-y:y).sort((a,b)=>a-b).map(mm).join(' y ');notes.push(`Tirador: ${word} a ${values} del canto de ${top?'arriba':'abajo'}, ${across(handle.x)}`);}
    else notes.push(`Tirador: ${word} ${last?`a ${mm(first[0])} y ${mm(last[0])} de la punta izquierda`:across(first[0])}, a ${along(first[1])}`);
  }
  if(lock)notes.push(`Cerradura: centro a ${along(lock.y,!lock.vertical&&up(lock.y))}, ${lock.vertical?across(lock.x):Math.abs(lock.x-width/2)<.5?'al medio del ancho':`a ${mm(lock.x)} de la punta izquierda`}`);
  return {points,notes};
}
const sideText=(side:HingeSide)=>side==='left'?'a la izquierda':'a la derecha';
/** Hojas de bisagras de un mueble, sin dibujarlas; ninguna si no se pidió ni se cambió nada. `code`: el que se imprime. */
export function hingeHolePages(f:Furniture,fonts:Metrics,code:(id:string)=>string,{roles={},setups={},sides:chosen={},handles}:A4HardwareSource={}):{pages:HingeHolePage[];notices:string[];title:string}{
  const title=HINGE_HOLES_TITLE;
  // 0.8.65: también si las alturas se escribieron con la herramienta Herrajes.
  if(!f.hingeHoles?.length&&!f.pieces.some(p=>setups[p.id]?.heights?.length&&!setups[p.id].lift))return {pages:[],notices:[],title};
  let plan:ReturnType<typeof planFurniture>;
  try{plan=planFurniture(f,pieceRows(f),chosen,roles,code,setups,undefined,handles);}
  catch{return {pages:[],notices:['No se pudo calcular la hoja de agujeros de las bisagras. Revisá las puertas en Herrajes.'],title};}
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
  const listed=(items:readonly {pieceId:string}[])=>[...new Set(items.map(d=>code(d.pieceId)))].join(', '),{lifts,drawers}=plan;
  // 0.8.72: también lo que el pistón elegido no sostiene y lo que la corredera no cumple.
  for(const d of [...lifts,...drawers])for(const issue of d.issues)notices.push(`${code(d.pieceId)}: ${issue}.`);
  const unheld=lifts.filter(d=>!d.holes.pistons.length),open=lifts.filter(d=>!d.holes.roofs.length),loose=drawers.filter(d=>!d.bases.length);
  if(unheld.length)notices.push(`${listed(unheld)}: sin los agujeros de los pistones; revisala en Herrajes.`);
  if(open.length)notices.push(`${listed(open)}: no encontré el techo donde van las bases de las bisagras.`);
  if(loose.length)notices.push(`${listed(loose)}: sin correderas en esta hoja; revisalo en Herrajes.`);
  if(!doors.length&&!lifts.length&&!drawers.some(d=>d.bases.length))return {pages:[],notices:notices.length?notices:['Se pidió la hoja de agujeros y el mueble no tiene bisagras ni correderas.'],title};
  // 0.9.3: el tirador y la cerradura van en el dibujo de su puerta; los frentes de cajón y las corredizas, que no tienen dibujo, en un renglón.
  const own=new Map(plan.handles.map(h=>[h.pieceId,{leaf:h,...frontHoles(h)}])),loner=new Map<string,Set<string>>();
  for(const {leaf,points,notes:said} of own.values()){
    for(const issue of [...leaf.handle?.issues||[],...leaf.lock?.issues||[]])notices.push(`${code(leaf.pieceId)}: ${issue}.`);
    if(leaf.handle&&!points.length)notices.push(`${code(leaf.pieceId)}: sin los agujeros del tirador en esta hoja.`);
    if(leaf.tight)notices.push(`${code(leaf.pieceId)}: sin los agujeros del tirador en esta hoja: no entra en la pieza.`);
    if(leaf.leaf==='drawer'||leaf.leaf==='sliding')for(const note of said){const key=(note.charAt(0).toLowerCase()+note.slice(1)).replace(': ',', ');loner.set(key,(loner.get(key)||new Set()).add(code(leaf.pieceId)));}
  }
  const marked=(id:string,place:(x:number,y:number)=>[number,number]):Pick<Board,'marks'|'notes'>=>{
    const found=own.get(id);if(!found?.notes.length)return {};
    // Las bisagras de esa puerta están dichas mirando el mueble de frente.
    const at=(lock?:true)=>([x,y]:[number,number]):Mark=>{const [front,height]=place(found.leaf.back?found.leaf.widthMm-x:x,y).map(v=>Number(v.toFixed(1)));return {front,height,...(lock?{lock}:{})};};
    return {marks:[...found.points.map(at()),...(found.leaf.lock?[at(true)([found.leaf.lock.x,found.leaf.lock.y])]:[])].sort((a,b)=>a.height-b.height||a.front-b.front),notes:found.notes};
  };
  const cups=doors.map((d):Board=>({kind:'door',id:d.pieceId,side:d.side,codo:d.codo,width:d.widthMm,height:d.heightMm,edge:'BISAGRAS',
    // Vista por adentro: las bisagras de la izquierda quedan a la derecha del dibujo.
    edgeLeft:d.side==='right',diameter:PLACEMENT_RULES.cupDiameterMm,holes:sortedHeights(d.heights).map(height=>({height,front:PLACEMENT_RULES.cupCenterFromEdgeMm})),...marked(d.pieceId,(x,y)=>[d.side==='left'?x:d.widthMm-x,y])}));
  // La que abre hacia arriba va acostada: el canto de arriba a la derecha y su costado izquierdo, mirando de frente, abajo.
  const raised=lifts.map((d):Board=>({kind:'lift',id:d.pieceId,side:'left',codo:d.codo,width:d.heightMm,height:d.holes.widthMm,edge:'BISAGRAS',edgeLeft:false,diameter:PLACEMENT_RULES.cupDiameterMm,
    holes:[...d.holes.cups.map((height):Hole=>({height,front:PLACEMENT_RULES.cupCenterFromEdgeMm,kind:'cup'})),...(d.at?d.holes.ends.map((height):Hole=>({height,front:d.at![1],kind:'piston',door:'pistón'})):[])].sort((a,b)=>a.height-b.height),...marked(d.pieceId,(x,y)=>[d.heightMm-y,x])}));
  // El techo, desde abajo: con la punta izquierda abajo, el frente queda a la izquierda.
  const roofs=new Map<string,Board>();
  for(const d of lifts)for(const roof of d.holes.roofs){
    let board=roofs.get(roof.panelId);
    if(!board)roofs.set(roof.panelId,board={kind:'roof',id:roof.panelId,side:'left',width:roof.depth,height:roof.width,edge:'FRENTE',edgeLeft:true,diameter:PLACEMENT_RULES.cupDiameterMm/3,holes:[]});
    board.holes.push(...roof.at.map((height):Hole=>({height,front:roof.front,kind:'base',door:code(d.pieceId)})));
  }
  for(const board of roofs.values())board.holes.sort((a,b)=>a.height-b.height);
  const panels=new Map<string,Board&{across:number}>();
  const boardOf=(base:Pick<HingeBase,'panelId'|'face'|'panelWidth'|'panelHeight'|'across'>)=>{
    const key=`${base.panelId}|${base.face}`;
    let board=panels.get(key);
    // Mirando la cara que da a la derecha, el frente queda a la izquierda.
    if(!board)panels.set(key,board={kind:'panel',id:base.panelId,side:base.face,width:base.panelWidth,height:base.panelHeight,edge:'FRENTE',edgeLeft:base.face==='right',diameter:PLACEMENT_RULES.cupDiameterMm/3,holes:[],across:base.across+(base.face==='right'?.1:0)});
    return board;
  };
  for(const d of doors)for(const base of d.bases)if(base)boardOf(base).holes.push({height:base.height,front:base.front,kind:'base',door:code(d.pieceId)});
  for(const d of lifts)for(const base of d.holes.pistons)boardOf(base).holes.push({height:base.height,front:base.front,kind:'piston',door:code(d.pieceId)});
  for(const d of drawers)for(const base of d.bases)boardOf(base).holes.push({height:base.height,front:base.screw??base.from,kind:base.screw==null?'runner':'screw',door:code(d.pieceId),line:[base.from,Math.min(base.panelWidth,base.from+base.length)]});
  const sides=[...panels.values()].sort((a,b)=>a.across-b.across);
  for(const board of sides)board.holes.sort((a,b)=>a.height-b.height);
  const types=new Set(drawers.filter(d=>d.bases.length).map(d=>d.type)),wider=lifts.length>0||types.size>0;
  const intro=[
    doors.length?`Puertas: vistas por la cara de adentro, cazoletas de Ø${plainMm(PLACEMENT_RULES.cupDiameterMm)}, altura desde el canto de abajo de la puerta.`:'',
    lifts.length?`Puertas que abren hacia arriba y su techo: acostados, vistos desde adentro del mueble; las distancias son desde la punta izquierda, mirando el mueble de frente.${doors.length?'':` Cazoletas de Ø${plainMm(PLACEMENT_RULES.cupDiameterMm)}.`}`:'',
    `Laterales y divisores: ${doors.length?'centro de cada base, ':''}altura desde el canto de abajo de esa pieza.`,
    types.has('telescopic')?'Corredera telescópica: la línea es el centro de la guía, desde donde arranca; atornillá por sus agujeros.':'',
    types.has('hidden')?'Corredera oculta: la línea es la de los tornillos y el círculo, el primero.':'',
    types.has('hidden')||lifts.some(d=>d.holes.pistons.length)?`${types.has('hidden')?lifts.length?'Ocultas y pistones':'Ocultas':'Pistones'}: medidas de Häfele; con otra marca cambian.`:'',
    ...[...loner].map(([note,codes])=>`${[...codes].join(', ')}: ${note}.`),
    wider?'Confirmá con tu herraje antes de agujerear.':'Confirmá con tu bisagra las distancias al canto antes de agujerear.'].filter(Boolean).join(' ');
  const doorGroups=grouped(cups,code);
  // Un código con más de un dibujo: cada puerta dice dónde va. Un par con bisagras a cada lado ya se distingue por el lado.
  const apart=(id:string)=>{
    const drawn=doorGroups.map(g=>[g.board,...g.also].filter(b=>code(b.id)===code(id))).filter(g=>g.length),all=drawn.flat();
    return drawn.length>1||all.length>2&&new Set(all.map(b=>b.side)).size>1;
  };
  // Rebatibles del mismo código con dibujos distintos (el pistón cae en otro lado): se dice cuál es cada una.
  const raisedGroups=grouped(raised,code),place=(id:string)=>{
    const own=(o:string)=>code(o)===code(id);
    return raisedGroups.filter(g=>[g.board,...g.also].some(b=>own(b.id))).length>1?doorPosition(lifts.find(d=>d.pieceId===id)!,lifts.filter(d=>own(d.pieceId))):'';
  };
  const pages=holePages<HingeGroup>([...doorGroups,...raisedGroups,...grouped(sides,code),...grouped([...roofs.values()],code)].flatMap(split),intro,notices,'Herrajes',fonts,({board,also,part},lines)=>{
    const own=(b:Board)=>b.kind==='lift'?`abre hacia arriba, bisagras ${b.codo==null?'':`codo ${b.codo} `}en el canto de arriba; la punta izquierda, abajo`:b.kind==='roof'?'visto desde abajo; la punta izquierda, abajo':b.kind==='door'?`bisagras ${b.codo==null?'':`codo ${b.codo} `}${sideText(b.side)}, mirando de frente`:where(f,{panelId:b.id,face:b.side});
    const door=board.kind==='door'?doors.find(d=>d.pieceId===board.id):undefined,raisedDoor=board.kind==='lift'?lifts.find(d=>d.pieceId===board.id):undefined;
    const same=(mirrored:boolean)=>{
      const list=also.filter(b=>(b.side!==board.side)===mirrored);if(!list.length)return [];
      if(board.kind==='lift')return [`${list.length>1?`${list.length} iguales`:'Otra igual'}${list.some(b=>code(b.id)!==code(board.id)||place(b.id))?`: ${[...new Set(list.map(b=>[code(b.id),place(b.id)].filter(Boolean).join(' ')))].join('; ')}`:''}`];
      if(board.kind!=='door')return [`${mirrored?'Igual y espejado':'Igual'}: ${list.map(b=>`${code(b.id)} ${own(b)}`).join('; ')}`];
      // Puertas iguales pueden llevar el mismo código: se dice cuántas son y, si ese código tiene otro dibujo, cuáles.
      const names=[...new Set(list.map(b=>[code(b.id)===code(board.id)?'':code(b.id),apart(b.id)?position(doors.find(d=>d.pieceId===b.id)!):''].filter(Boolean).join(' ')))].filter(Boolean),count=list.length>1?`${list.length} iguales`:'Otra igual';
      return [`${count}${mirrored?` y espejada${list.length>1?'s':''}`:''}${names.length?`: ${names.join('; ')}`:''}${mirrored?`, bisagras ${sideText(list[0].side)}`:''}`];
    };
    const whole=door||raisedDoor,parts=whole&&whole.name!==f.pieces.find(p=>p.id===board.id)?.name;
    return {title:lines(`${code(board.id)} ${parts?printedName(whole!.name):name.get(board.id)}`,TITLE),
      sub:[`${own(board)}${part?` · parte ${part}`:''}`,...(door&&apart(board.id)?[position(door)]:[]),...(raisedDoor&&place(board.id)?[place(board.id)]:[]),...same(false),...same(true),...(board.notes||[])].flatMap(s=>lines(s[0].toLocaleUpperCase('es')+s.slice(1),FONT))};
  });
  return {pages,notices,title:wider?HARDWARE_HOLES_TITLE:title};
}

export function drawHingeHoles(page:PDFPage,sheet:HingeHolePage,fonts:Fonts,title:string=HINGE_HOLES_TITLE){
  drawHolePage(page,title,sheet,fonts,({board},box)=>drawBoard(page,board,box,fonts));
}
const KIND:Record<Kind,string>={cup:'',base:'bisagra',piston:'pistón',runner:'corredera',screw:'corredera'},FRONT_OF:Record<Kind,string>={cup:'cazoletas',base:'bisagras',piston:'pistón',runner:'arranque',screw:'correderas'};
function drawBoard(page:PDFPage,d:Board,box:HoleBox,fonts:Fonts){
  const font=fonts.regular,wide=(s:string,size:number)=>font.widthOfTextAtSize(s,size);
  // Con una sola puerta en el lateral su código sobra. Con herrajes distintos, cada número dice de cuál es.
  const kinds=new Set(d.holes.map(h=>h.kind)),mixed=d.kind!=='door'&&kinds.size>1,several=new Set(d.holes.map(h=>h.door)).size>1||d.holes.some(h=>h.line);
  const labels=d.holes.map(h=>({value:plainMm(h.height),door:d.kind==='lift'?h.door?` ${h.door}`:'':mixed?` ${kinds.has('runner')&&kinds.has('screw')&&h.line?h.kind==='screw'?'oculta':'telescópica':KIND[h.kind!]} ${h.door}`:several?` ${h.door}`:''}));
  // La telescópica que arranca en el frente no tiene distancia que marcar.
  const measured=d.holes.filter(h=>h.kind!=='runner'||h.front>=1),fronts=[...new Set(measured.map(h=>h.front))].sort((a,b)=>a-b),side=Math.max(14*MM,...labels.map(l=>wide(l.value,VALUE)+wide(l.door,FONT)))+7*MM;
  const top=box.top+1*MM,room=box.bottom-(fronts.length+1)*LEADING-2*MM-top,scale=Math.min((box.width-side-FRONT_ROOM)/d.width,room/d.height),w=d.width*scale,h=d.height*scale,base=top+h;
  const boardX=d.edgeLeft?box.x+FRONT_ROOM:box.x+box.width-FRONT_ROOM-w,X=(front:number)=>d.edgeLeft?boardX+front*scale:boardX+w-front*scale,Y=(height:number)=>base-height*scale;
  page.drawRectangle({x:boardX,y:PAGE_H-base,width:w,height:h,color:BOARD,borderColor:INK,borderWidth:.8});
  for(const m of d.marks||[])page.drawCircle({x:X(m.front),y:PAGE_H-Y(m.height),size:Math.max(m.lock?2.2:1.4,(m.lock?20:5)*scale/2),color:rgb(1,1,1),borderColor:INK,borderWidth:.8});
  const edge=X(0),far=X(d.width),out=d.edgeLeft?1:-1,word=wide(d.edge,FRONT);
  line(page,edge,top,edge,base,BLUE,2.4);
  page.drawText(d.edge,{x:d.edgeLeft?edge-3:edge+3+FRONT*.72,y:PAGE_H-(top+base)/2-word/2,size:FRONT,font,color:BLUE,rotate:degrees(90)});
  const row=VALUE+3,tops=spread(d.holes.map(o=>Y(o.height)-row/2).reverse(),d.holes.map(()=>row),top-2,Math.max(base+2,top-2+row*d.holes.length)).reverse();
  d.holes.forEach((o,i)=>{
    const x=X(o.front),y=Y(o.height),at=tops[i]+row/2,radius=Math.max(1.8,(o.kind==='piston'?PLACEMENT_RULES.cupDiameterMm/3:d.diameter)*scale/2);
    line(page,o.line?X(o.line[1]):x+out*radius,y,far+out*2*MM,y,BLUE,.4,[2,2]);line(page,far+out*2*MM,y,far+out*5*MM,at,BLUE,.4);
    if(o.line)line(page,X(o.line[0]),y,X(o.line[1]),y,INK,o.kind==='runner'?2:.9);
    if(o.kind!=='runner'){page.drawCircle({x,y:PAGE_H-y,size:radius,color:rgb(1,1,1),borderColor:INK,borderWidth:.9});
    line(page,x-1.4,y,x+1.4,y,INK,.5);line(page,x,y-1.4,x,y+1.4,INK,.5);}
    const {value,door}=labels[i],total=wide(value,VALUE)+wide(door,FONT),from=d.edgeLeft?far+6*MM:far-6*MM-total;
    text(page,value,from,at-VALUE*.6,VALUE,font,INK);if(door)text(page,door,from+wide(value,VALUE),at-VALUE*.6+2,FONT,font,GRAY);
  });
  // Del canto al centro: el dibujo es chico, el número va al lado.
  fronts.forEach((v,i)=>{
    const own=[...new Set(measured.filter(h=>h.front===v).map(h=>FRONT_OF[h.kind||'base']))],s=`${plainMm(v)}${mixed&&fronts.length>1?` ${own.join(' y ')}`:''}`,y=base+3*MM+i*LEADING,x2=X(v);
    line(page,edge,y,x2,y,BLUE,.6);for(const x of [edge,x2])line(page,x,y-2,x,y+2,BLUE,.6);
    text(page,s,d.edgeLeft?Math.max(x2,edge)+3:Math.min(x2,edge)-3-wide(s,9),y-5.4,9,font);
  });
}
