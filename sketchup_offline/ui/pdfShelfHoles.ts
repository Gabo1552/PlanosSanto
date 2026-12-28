// 0.8.57: hoja de perforado de los estantes regulables. Cada lateral o divisor visto por la cara donde van los agujeros,
// a escala, con la altura de cada uno desde su canto de abajo y la distancia de cada columna desde su canto del frente.
// Va al final de las hojas del mueble y solo si tiene estantes marcados. Las cuentas son de lib/shelfHoles.
import {rgb,type PDFPage} from 'pdf-lib';
import {plainMm,type Furniture} from '../../lib/model';
import {piecePlaces} from '../../lib/placement';
import {printedName} from '../../lib/pieceGroups';
import {groupDrillings,holeCount,shelfPlan,type Drilling,type DrillingGroup} from '../../lib/shelfHoles';
import {A4_LAYOUT} from './a4Layout';
import {band,line,linesFor,text,type Fonts,type Metrics} from './pdf';

const L=A4_LAYOUT,MM=72/25.4,PAGE_H=210*MM,LEFT=L.margin*MM,WIDTH=(L.tableX+L.tableWidth-L.margin)*MM,TOP=L.contentTop*MM+2*MM,BOTTOM=L.contentBottom*MM;
const INK=rgb(8/255,12/255,46/255),BLUE=rgb(31/255,77/255,120/255),GRAY=rgb(0.32,0.39,0.46),RULE=rgb(0.72,0.77,0.82),AMBER=rgb(0.6,0.36,0),BOARD=rgb(0.97,0.96,0.93);
const TITLE=9,FONT=7.5,LEADING=9.5,GAP=6*MM,COLUMNS=4,NOTICES=8;
export const SHELF_HOLES_TITLE='AGUJEROS PARA ESTANTES REGULABLES';

type Block={group:DrillingGroup;title:string[];sub:string[]};
export type ShelfHolePage={intro:string[];blocks:Block[];notices:string[]};

/** Where a drilled piece stands, seen from the front: two equal laterals print the same code. */
function where(f:Furniture,d:Drilling):string{
  const place=piecePlaces(f).pieces.get(d.panelId),inside=d.face==='right'?'derecha':'izquierda';
  if(place?.divider&&place.left!==undefined)return `a ${plainMm(Number(place.left.toFixed(1)))} de la izquierda, cara ${inside}`;
  if(place?.upright&&place.left!==undefined)return d.face==='right'?'lado izquierdo, cara de adentro':'lado derecho, cara de adentro';
  return `cara ${inside}`;
}
/** Pages of holes of a furniture, without drawing them; none when no shelf is marked. `code`: the printed one. */
export function shelfHolePages(f:Furniture,fonts:Metrics,code:(id:string)=>string):{pages:ShelfHolePage[];notices:string[]}{
  const holes=f.shelfHoles;if(!holes?.shelves.length)return {pages:[],notices:[]};
  const {drillings,issues}=shelfPlan(f,code),groups=groupDrillings(drillings,code),notices=issues.map(i=>i.text),size=Math.min(COLUMNS,Math.max(3,groups.length));
  const width=(WIDTH-(size-1)*GAP)/size,name=new Map(f.pieces.map(p=>[p.id,printedName(p.name)]));
  const intro=linesFor(`Cada pieza se ve por la cara que se agujerea. Alturas: desde su canto de abajo al centro del agujero. Distancias: desde su canto del frente. Ø${plainMm(holes.diameterMm)} mm, ${plainMm(holes.depthMm)} mm de profundidad, ${plainMm(holes.stepMm)} mm entre alturas. En línea de puntos, el estante como está dibujado: apoya en la altura marcada en azul con su código.`,WIDTH-4*MM,fonts.regular,FONT);
  const blocks=groups.map((group):Block=>{
    const d=group.drilling,also=(mirrored:boolean)=>{const own=group.also.filter(a=>a.mirrored===mirrored);return own.length?[`${mirrored?'Igual pero espejado':'Igual'}: ${own.map(a=>`${code(a.drilling.panelId)} (${where(f,a.drilling)})`).join('; ')}.`]:[];};
    return {group,title:linesFor(`${code(d.panelId)} ${name.get(d.panelId)}`,width,fonts.regular,TITLE),
      sub:[where(f,d),`${holeCount(d)} agujeros Ø${plainMm(holes.diameterMm)} · prof. ${plainMm(holes.depthMm)}`,...also(false),...also(true)].flatMap(s=>linesFor(s[0].toLocaleUpperCase('es')+s.slice(1),width,fonts.regular,FONT))};
  });
  // What could not be calculated prints too: without it a missing shelf would read as a fixed one.
  const printed=notices.slice(0,notices.length>NOTICES?NOTICES-1:NOTICES),rest=notices.length-printed.length;
  if(rest)printed.push(`Hay ${rest} avisos más en Planos A4.`);
  const lines=printed.flatMap(s=>linesFor(s,WIDTH-4*MM,fonts.regular,FONT)),pages:ShelfHolePage[]=[];
  for(let i=0;i<blocks.length;i+=size)pages.push({intro,blocks:blocks.slice(i,i+size),notices:i?[]:lines});
  return {pages,notices};
}

/** Texts one under another without overlapping, each as near as possible to its own point. `heights`: of each one. */
function spread(wanted:number[],heights:number[],from:number,to:number):number[]{
  const at=[...wanted];
  for(let i=0;i<at.length;i++)at[i]=Math.max(at[i],i?at[i-1]+heights[i-1]:from);
  for(let i=at.length-1;i>=0;i--)at[i]=Math.min(at[i],(i<at.length-1?at[i+1]:to)-heights[i]);
  return at;
}
export function drawShelfHoles(page:PDFPage,{intro,blocks,notices}:ShelfHolePage,fonts:Fonts,code:(id:string)=>string,step:number,diameter:number){
  band(page,LEFT,WIDTH,SHELF_HOLES_TITLE,fonts);
  let top=TOP;intro.forEach((s,i)=>text(page,s,LEFT+2*MM,top+i*LEADING,FONT,fonts.regular,GRAY));top+=intro.length*LEADING+3*MM;
  const noticeTop=notices.length?BOTTOM-(notices.length+1)*LEADING:BOTTOM;
  if(notices.length){text(page,'PARA REVISAR ANTES DE AGUJEREAR',LEFT+2*MM,noticeTop,FONT,fonts.regular,AMBER);notices.forEach((s,i)=>text(page,s,LEFT+2*MM,noticeTop+(i+1)*LEADING,FONT,fonts.regular));}
  const size=Math.max(3,blocks.length),width=(WIDTH-(size-1)*GAP)/size,head=Math.max(0,...blocks.map(b=>b.title.length*(TITLE+2)+b.sub.length*LEADING));
  blocks.forEach((block,i)=>{
    const x=LEFT+i*(width+GAP);let y=top;
    for(const s of block.title){text(page,s,x,y,TITLE,fonts.regular,INK);y+=TITLE+2;}
    for(const s of block.sub){text(page,s,x,y,FONT,fonts.regular,GRAY);y+=LEADING;}
    panel(page,block.group.drilling,{x,top:top+head+3*MM,width,bottom:noticeTop-3*MM},fonts,code,step,diameter);
  });
}
/** What is written beside the board: every height on its own line or, when they do not fit, one entry per shelf. */
type Beside={at:number;lines:string[];drawn:boolean;point?:number};
function panel(page:PDFPage,d:Drilling,box:{x:number;top:number;width:number;bottom:number},fonts:Fonts,code:(id:string)=>string,step:number,diameter:number){
  const font=fonts.regular,wide=(s:string,size=FONT)=>font.widthOfTextAtSize(s,size),fronts=[...new Set(d.holes.map(h=>h.front))].sort((a,b)=>a-b);
  const marks=new Map<number,string[]>();for(const h of d.holes){const list=marks.get(h.height)||[];if(h.drawn&&!list.includes(code(h.shelfId)))list.push(code(h.shelfId));marks.set(h.height,list);}
  const heights=[...marks.keys()].sort((a,b)=>b-a);
  // Shelves of different depth have their own columns: each distance says whose it is.
  const uneven=new Set(d.shelves.map(s=>s.fronts.join('|'))).size>1;
  const distances=fronts.map(v=>{const own=d.shelves.filter(s=>s.fronts.includes(v));return {v,s:`${plainMm(v)} del frente${uneven&&own.length<d.shelves.length?` (${[...new Set(own.map(s=>code(s.pieceId)))].join(', ')})`:''}`};});
  const under=(fronts.length+1)*LEADING+2*MM,drawTop=box.top+LEADING+1*MM,room=box.bottom-under-drawTop,reserve=LEADING*1.6;
  const fits=(list:Beside[])=>list.reduce((sum,b)=>sum+b.lines.length*LEADING,0)<=room-reserve;
  const each:Beside[]=heights.map(v=>({at:v,point:v,drawn:marks.get(v)!.length>0,lines:[`${plainMm(v)}${marks.get(v)!.length?` · ${marks.get(v)!.join(', ')}`:''}`]}));
  const byShelf=(value:(s:Drilling['shelves'][number])=>string,width:number):Beside[]=>[...d.shelves].reverse().map(s=>({at:s.bottom,drawn:false,lines:linesFor(`${code(s.pieceId)}: ${value(s)}`,width,font,FONT)}));
  const wideSide=box.width*.62,listed=byShelf(s=>s.heights.map(plainMm).join(' · '),wideSide-7*MM);
  const beside=fits(each)?each:fits(listed)?listed:byShelf(s=>s.regular&&s.heights.length>2?`${plainMm(s.heights[0])} a ${plainMm(s.heights[s.heights.length-1])} c/${plainMm(step)}`:s.heights.map(plainMm).join(' · '),wideSide-7*MM);
  const side=beside===each?Math.min(box.width*.5,Math.max(...each.map(b=>wide(b.lines[0])),16*MM)+7*MM):wideSide;
  const scale=Math.min((box.width-side)/d.width,room/d.height),w=d.width*scale,h=d.height*scale,base=drawTop+h;
  // The front goes on the side where it is seen when looking at that face from inside the furniture.
  const frontLeft=d.face==='right',boardX=frontLeft?box.x:box.x+box.width-w,X=(front:number)=>frontLeft?boardX+front*scale:boardX+w-front*scale,Y=(height:number)=>base-height*scale;
  page.drawRectangle({x:boardX,y:PAGE_H-base,width:w,height:h,color:BOARD});
  for(const [a,b] of d.outline)line(page,X(a[0]),Y(a[1]),X(b[0]),Y(b[1]),INK,0.8);
  const front='FRENTE',back='FONDO';
  text(page,front,frontLeft?boardX:boardX+w-wide(front,7),drawTop-LEADING,7,font,BLUE);
  if(w>wide(front,7)+wide(back,7)+6)text(page,back,frontLeft?boardX+w-wide(back,7):boardX,drawTop-LEADING,7,font,GRAY);
  for(const s of d.shelves){
    const x1=X(Math.max(0,s.from)),x2=X(Math.min(d.width,s.to)),y1=Y(s.bottom),y2=Y(s.bottom+s.thickness);
    for(const [ax,ay,bx,by] of [[x1,y1,x2,y1],[x2,y1,x2,y2],[x2,y2,x1,y2],[x1,y2,x1,y1]])line(page,ax,ay,bx,by,GRAY,0.5,[2,1.5]);
  }
  const drawn=new Set(d.holes.filter(o=>o.drawn).map(o=>o.height)),seen=new Set<string>();
  for(const o of d.holes){
    const key=`${o.height}|${o.front}`;if(seen.has(key))continue;seen.add(key);
    page.drawCircle({x:X(o.front),y:PAGE_H-Y(o.height),size:Math.max(1.1,diameter*scale/2),color:drawn.has(o.height)?BLUE:INK});
  }
  // Heights on the side of the back, with a line from the nearest column.
  const edge=frontLeft?boardX+w:boardX,out=frontLeft?1:-1,far=X(fronts[fronts.length-1]),labelX=edge+out*6*MM;
  const put=(s:string,y:number,color=INK)=>text(page,s,frontLeft?labelX:labelX-wide(s),y,FONT,font,color);
  const last=Math.max(base-FONT*.6,drawTop+beside.reduce((sum,b)=>sum+b.lines.length*LEADING,0)),tops=spread(beside.map(b=>Y(b.at)-FONT*.6),beside.map(b=>b.lines.length*LEADING),drawTop-2,last-LEADING*.6);
  beside.forEach((b,i)=>{
    const y=Y(b.at),to=tops[i]+FONT*.6;
    if(b.point!==undefined)line(page,far+out*2,y,edge+out*1.5*MM,y,RULE,0.4);
    line(page,edge+out*1.5*MM,y,edge+out*5*MM,to,RULE,0.4);
    b.lines.forEach((s,k)=>put(s,tops[i]+k*LEADING,b.drawn?BLUE:INK));
  });
  put('0 = abajo',last,GRAY);
  distances.forEach(({v},i)=>line(page,X(v),base+1,X(v),base+3*MM+i*LEADING,RULE,0.4,[1,1]));
  distances.forEach(({v,s},i)=>{
    const y=base+3*MM+i*LEADING,x1=X(0),x2=X(v);
    line(page,x1,y,x2,y,BLUE,0.6);
    for(const x of [x1,x2])line(page,x,y-2,x,y+2,BLUE,0.6);
    const inside=Math.abs(x2-x1)>wide(s)+8,from=inside?(x1+x2)/2-wide(s)/2:frontLeft?x2+3:x2-3-wide(s);
    page.drawRectangle({x:from-(inside?2:.5),y:PAGE_H-y-FONT/2,width:wide(s)+(inside?4:1),height:FONT,color:rgb(1,1,1)});
    text(page,s,from,y-FONT*.6,FONT,font);
  });
}
