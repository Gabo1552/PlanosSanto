// 0.8.57: hoja de perforado de los estantes regulables. Cada lateral o divisor visto por la cara donde van los agujeros,
// a escala. Lo mínimo para marcar: de qué altura a qué altura van los agujeros de cada estante y a qué distancia del frente las
// columnas; lo que vale para toda la hoja (cada cuánto, diámetro, profundidad) se dice una sola vez arriba.
// Va al final de las hojas del mueble y solo si tiene estantes marcados. Las cuentas son de lib/shelfHoles.
import {degrees,rgb,type PDFPage} from 'pdf-lib';
import {plainMm,type Furniture} from '../../lib/model';
import {piecePlaces} from '../../lib/placement';
import {printedName} from '../../lib/pieceGroups';
import {groupDrillings,shelfPlan,type Drilling,type DrillingGroup} from '../../lib/shelfHoles';
import {A4_LAYOUT} from './a4Layout';
import {band,line,linesFor,text,type Fonts,type Metrics} from './pdf';

// 0.8.61: la hoja de bisagras (pdfHingeHoles.ts) usa la misma página: título, notas, dibujos en columnas y avisos.
const L=A4_LAYOUT,MM=72/25.4,PAGE_H=210*MM;
export const LEFT=L.margin*MM,WIDTH=(L.tableX+L.tableWidth-L.margin)*MM,TOP=L.contentTop*MM+2*MM,BOTTOM=L.contentBottom*MM;
export const INK=rgb(8/255,12/255,46/255),BLUE=rgb(31/255,77/255,120/255),GRAY=rgb(0.32,0.39,0.46),RULE=rgb(0.72,0.77,0.82),AMBER=rgb(0.6,0.36,0),BOARD=rgb(0.97,0.96,0.93),SHELF=rgb(0.86,0.83,0.76);
export const TITLE=10,INTRO=9,VALUE=10,FONT=7.5,LEADING=9.5,FRONT=8,FRONT_ROOM=4.5*MM;
const GAP=6*MM,NOTICES=8,PER_DRAWING=12,ROWS_BESIDE=10,ROWS_ALONE=20;
export const COLUMNS=4;
export const SHELF_HOLES_TITLE='AGUJEROS PARA ESTANTES REGULABLES';

type Part=DrillingGroup&{part?:string};
type Shelf=Drilling['shelves'][number];
/** 0.9.3: los estantes de un hueco comparten los agujeros: un solo renglón, «P05 y P06» o «P05 ×2». Antes de esa regla, uno por estante. */
function together(d:Drilling):Shelf[][]{
  const rows:Shelf[][]=[];
  for(const shelf of d.shelves){const same=shelf.bay===undefined?undefined:rows.find(([o])=>o.bay===shelf.bay&&String(o.heights)===String(shelf.heights)&&String(o.fronts)===String(shelf.fronts));if(same)same.push(shelf);else rows.push([shelf]);}
  return rows;
}
function shelvesName(shelves:readonly Shelf[],code:(id:string)=>string):string{
  const count=new Map<string,number>();for(const s of shelves)count.set(code(s.pieceId),(count.get(code(s.pieceId))||0)+1);
  const names=[...count].map(([name,n])=>n>1?`${name} ×${n}`:name);return names.length>1?`${names.slice(0,-1).join(', ')} y ${names[names.length-1]}`:names[0];
}
export type HoleBlock<G>={group:G;title:string[];sub:string[]};
export type HolePage<G>={intro:string[];blocks:HoleBlock<G>[];notices:string[]};
export type ShelfHolePage=HolePage<Part>;
/** Hojas de agujeros: `count` dibujos repartidos en columnas; `block` escribe el título de cada uno en el ancho que le toca. */
export function holePages<G>(groups:readonly G[],introText:string,all:readonly string[],where:string,fonts:Metrics,block:(group:G,lines:(s:string,size:number)=>string[])=>Omit<HoleBlock<G>,'group'>,
  /** 0.9.4: renglones propios, uno por frente: en la primera hoja, abajo del texto; si son muchos, o no hay dibujos, en hojas aparte. */rows:readonly string[]=[]):HolePage<G>[]{
  const size=Math.min(COLUMNS,Math.max(3,groups.length)),width=(WIDTH-(size-1)*GAP)/size,intro=linesFor(introText,WIDTH-4*MM,fonts.regular,INTRO);
  const blocks=groups.map(group=>({group,...block(group,(s,font)=>linesFor(s,width,fonts.regular,font))}));
  // What could not be calculated prints too: without it a missing one would read as nothing to drill.
  const printed=all.slice(0,all.length>NOTICES?NOTICES-1:NOTICES),rest=all.length-printed.length;
  if(rest)printed.push(`Hay ${rest} avisos más en ${where}.`);
  const lines=printed.flatMap(s=>linesFor(s,WIDTH-4*MM,fonts.regular,FONT)),pages:HolePage<G>[]=[];
  for(let i=0;i<blocks.length;i+=size)pages.push({intro,blocks:blocks.slice(i,i+size),notices:i?[]:lines});
  const own=rows.flatMap(s=>linesFor(s,WIDTH-4*MM,fonts.regular,INTRO));
  if(own.length&&pages.length&&own.length<=ROWS_BESIDE)pages[0]={...pages[0],intro:[...intro,...own]};
  else for(let i=0;i<own.length;i+=ROWS_ALONE)pages.push({intro:[...intro,...own.slice(i,i+ROWS_ALONE)],blocks:[],notices:pages.length?[]:lines});
  return pages;
}

/** Where a drilled piece stands, seen from the front: two equal laterals print the same code. */
export function where(f:Furniture,d:Pick<Drilling,'panelId'|'face'>):string{
  const place=piecePlaces(f).pieces.get(d.panelId),inside=d.face==='right'?'derecha':'izquierda';
  if(place?.divider&&place.left!==undefined)return `a ${plainMm(Number(place.left.toFixed(1)))} de la izquierda, cara ${inside}`;
  if(place?.upright&&place.left!==undefined)return d.face==='right'?'lado izquierdo':'lado derecho';
  return `cara ${inside}`;
}
/** A board with more shelves than can be read beside it takes several drawings, from the lowest ones up. */
function split(group:DrillingGroup):Part[]{
  const d=group.drilling,rows=together(d),total=Math.ceil(rows.length/PER_DRAWING);if(total<2)return [group];
  return Array.from({length:total},(_,i)=>{
    const shelves=rows.slice(i*PER_DRAWING,(i+1)*PER_DRAWING).flat(),own=new Set(shelves.map(s=>s.pieceId));
    return {...group,drilling:{...d,shelves,holes:d.holes.filter(h=>own.has(h.shelfId))},part:`${i+1} de ${total}`};
  });
}
/** «286 a 414» for the holes that follow one another, apart from the ones after a height that was left out. */
function heightsRange(heights:readonly number[],step:number):string{
  const runs:number[][]=[];
  for(const h of heights){const run=runs[runs.length-1];if(run&&Math.abs(h-run[run.length-1]-step)<.11)run.push(h);else runs.push([h]);}
  return runs.map(run=>run.length>2?`${plainMm(run[0])} a ${plainMm(run[run.length-1])}`:run.map(plainMm).join(' · ')).join(' · ');
}
/** Pages of holes of a furniture, without drawing them; none when no shelf is marked. `code`: the printed one. */
export function shelfHolePages(f:Furniture,fonts:Metrics,code:(id:string)=>string):{pages:ShelfHolePage[];notices:string[]}{
  const holes=f.shelfHoles;if(!holes?.shelves.length)return {pages:[],notices:[]};
  const {drillings,issues,bays}=shelfPlan(f,code),groups=groupDrillings(drillings,code).flatMap(split),notices=issues.map(i=>i.text);
  const name=new Map(f.pieces.map(p=>[p.id,printedName(p.name)]));
  // 0.9.3: con alturas puestas a mano, «cada 64» vale solo para las que van seguidas («286 a 414»).
  const every=`${bays.some(b=>b.manual)?'; donde dice «a»':''}, un agujero cada ${plainMm(holes.stepMm)} mm`;
  // La columna se mide en el lateral y la regla es desde el estante: si está metido 20 mm, 50 del estante son 70 del lateral.
  const edges=holes.rule?[...new Set(drillings.flatMap(d=>d.shelves.map(s=>Number((s.fronts[0]-s.from).toFixed(1)))))].sort((a,b)=>b-a):[];
  const intro=`Alturas desde el canto de abajo de cada pieza${every}. Distancias desde el canto marcado FRENTE. Agujeros de Ø${plainMm(holes.diameterMm)} y ${plainMm(holes.depthMm)} mm de profundidad${edges.length?`, a ${edges.map(plainMm).join(' o ')} mm del borde del estante`:''}.`;
  const pages=holePages<Part>(groups,intro,notices,'Planos A4',fonts,(group,lines)=>{
    const d=group.drilling,also=(mirrored:boolean)=>{const own=group.also.filter(a=>a.mirrored===mirrored);return own.length?[`${mirrored?'Igual y espejado':'Igual'}: ${own.map(a=>`${code(a.drilling.panelId)} ${where(f,a.drilling)}`).join('; ')}`]:[];};
    return {title:lines(`${code(d.panelId)} ${name.get(d.panelId)}`,TITLE),
      sub:[`${where(f,d)}${group.part?` · parte ${group.part}`:''}`,...also(false),...also(true)].flatMap(s=>lines(s[0].toLocaleUpperCase('es')+s.slice(1),FONT))};
  });
  return {pages,notices};
}

/** Texts one under another without overlapping, each as near as possible to its own point. `heights`: of each one. */
export function spread(wanted:number[],heights:number[],from:number,to:number):number[]{
  const at=[...wanted];
  for(let i=0;i<at.length;i++)at[i]=Math.max(at[i],i?at[i-1]+heights[i-1]:from);
  for(let i=at.length-1;i>=0;i--)at[i]=Math.min(at[i],(i<at.length-1?at[i+1]:to)-heights[i]);
  return at;
}
export type HoleBox={x:number;top:number;width:number;bottom:number};
export function drawShelfHoles(page:PDFPage,sheet:ShelfHolePage,fonts:Fonts,code:(id:string)=>string,step:number,diameter:number){
  drawHolePage(page,SHELF_HOLES_TITLE,sheet,fonts,(group,box)=>panel(page,group.drilling,box,fonts,code,step,diameter));
}
export function drawHolePage<G>(page:PDFPage,title:string,{intro,blocks,notices}:HolePage<G>,fonts:Fonts,draw:(group:G,box:HoleBox)=>void){
  band(page,LEFT,WIDTH,title,fonts);
  let top=TOP;intro.forEach((s,i)=>text(page,s,LEFT+2*MM,top+i*(INTRO+3),INTRO,fonts.regular,INK));top+=intro.length*(INTRO+3)+4*MM;
  const noticeTop=notices.length?BOTTOM-(notices.length+1)*LEADING:BOTTOM;
  if(notices.length){text(page,'PARA REVISAR ANTES DE AGUJEREAR',LEFT+2*MM,noticeTop,FONT,fonts.regular,AMBER);notices.forEach((s,i)=>text(page,s,LEFT+2*MM,noticeTop+(i+1)*LEADING,FONT,fonts.regular));}
  const size=Math.max(3,blocks.length),width=(WIDTH-(size-1)*GAP)/size,head=Math.max(0,...blocks.map(b=>b.title.length*(TITLE+2)+b.sub.length*LEADING));
  blocks.forEach((block,i)=>{
    const x=LEFT+i*(width+GAP);let y=top;
    for(const s of block.title){text(page,s,x,y,TITLE,fonts.regular,INK);y+=TITLE+2;}
    for(const s of block.sub){text(page,s,x,y,FONT,fonts.regular,GRAY);y+=LEADING;}
    draw(block.group,{x,top:top+head+3*MM,width,bottom:noticeTop-3*MM});
  });
}
/** What is written beside the board for each shelf: its code, small, and its heights. */
type Beside={shelf:Shelf;small:string[];big:string[];size:number;height:number};
function panel(page:PDFPage,d:Drilling,box:HoleBox,fonts:Fonts,code:(id:string)=>string,step:number,diameter:number){
  const font=fonts.regular,wide=(s:string,size=FONT)=>font.widthOfTextAtSize(s,size),fronts=[...new Set(d.holes.map(h=>h.front))].sort((a,b)=>a-b);
  // Shelves of different depth have their own columns: each one says its distances beside its heights, not under the board.
  const uneven=new Set(d.shelves.map(s=>s.fronts.join('|'))).size>1,under=uneven?2*MM:(fronts.length+1)*LEADING+2*MM;
  const drawTop=box.top+1*MM,room=box.bottom-under-drawTop,sideMax=box.width*.62-7*MM;
  const range=(s:Shelf)=>heightsRange(s.heights,step);
  const rows=together(d).reverse();
  const write=(size:number,inline:boolean)=>rows.map((own):Beside=>{const [shelf]=own;
    const name=`${shelvesName(own,code)}${uneven?`: a ${shelf.fronts.map(plainMm).join(' y ')}`:''}`;
    const small=inline?[]:linesFor(name,sideMax,font,FONT),big=linesFor(inline?`${name}${uneven?' · ':': '}${range(shelf)}`:range(shelf),sideMax,font,size);
    return {shelf,small,big,size,height:small.length*LEADING+big.length*(size+2)+3};
  });
  const roomy=write(VALUE,false),beside=roomy.reduce((sum,b)=>sum+b.height,0)<=room?roomy:write(FONT,true);
  const side=Math.min(box.width*.62,Math.max(16*MM,...beside.flatMap(b=>[...b.small.map(s=>wide(s)),...b.big.map(s=>wide(s,b.size))]))+7*MM);
  const scale=Math.min((box.width-side-FRONT_ROOM)/d.width,room/d.height),w=d.width*scale,h=d.height*scale,base=drawTop+h;
  // The front goes on the side where it is seen when looking at that face from inside the furniture.
  const frontLeft=d.face==='right',boardX=frontLeft?box.x+FRONT_ROOM:box.x+box.width-FRONT_ROOM-w,X=(front:number)=>frontLeft?boardX+front*scale:boardX+w-front*scale,Y=(height:number)=>base-height*scale;
  page.drawRectangle({x:boardX,y:PAGE_H-base,width:w,height:h,color:BOARD});
  for(const s of d.shelves){
    const x1=X(Math.max(0,s.from)),x2=X(Math.min(d.width,s.to));
    page.drawRectangle({x:Math.min(x1,x2),y:PAGE_H-Y(s.bottom),width:Math.abs(x2-x1),height:s.thickness*scale,color:SHELF});
  }
  for(const [a,b] of d.outline)line(page,X(a[0]),Y(a[1]),X(b[0]),Y(b[1]),INK,0.8);
  // 0.8.58: along the front edge, thick: written over the board it read as the name of the upper edge.
  const frontX=X(0),word=wide('FRENTE',FRONT);
  line(page,frontX,drawTop,frontX,base,BLUE,2.4);
  page.drawText('FRENTE',{x:frontLeft?frontX-3:frontX+3+FRONT*.72,y:PAGE_H-(drawTop+base)/2-word/2,size:FRONT,font,color:BLUE,rotate:degrees(90)});
  const seen=new Set<string>();
  for(const o of d.holes){
    const key=`${o.height}|${o.front}`;if(seen.has(key))continue;seen.add(key);
    page.drawCircle({x:X(o.front),y:PAGE_H-Y(o.height),size:Math.max(1.1,diameter*scale/2),color:INK});
  }
  // On the side of the back, a bracket from the lowest to the highest hole of each shelf and its heights.
  const edge=frontLeft?boardX+w:boardX,out=frontLeft?1:-1,labelX=edge+out*6*MM;
  const middle=(s:Shelf)=>(Y(s.heights[0])+Y(s.heights[s.heights.length-1]))/2;
  const tops=spread(beside.map(b=>middle(b.shelf)-b.height/2),beside.map(b=>b.height),drawTop-2,Math.max(base+2,drawTop-2+beside.reduce((sum,b)=>sum+b.height,0)));
  let above=-Infinity,shifted=false;
  beside.forEach((b,i)=>{
    const high=Y(b.shelf.heights[b.shelf.heights.length-1]),low=Y(b.shelf.heights[0]);shifted=high<above+1&&!shifted;above=low;
    const x=edge+out*(shifted?3.2:2)*MM,at=tops[i]+b.height/2;
    line(page,x,high,x,low,BLUE,0.6);for(const y of [high,low])line(page,x-out*2,y,x,y,BLUE,0.6);
    line(page,x,(high+low)/2,edge+out*5*MM,at,BLUE,0.4);
    let y=tops[i]+1;const put=(s:string,size:number,color:typeof INK)=>{text(page,s,frontLeft?labelX:labelX-wide(s,size),y,size,font,color);};
    for(const s of b.small){put(s,FONT,GRAY);y+=LEADING;}
    for(const s of b.big){put(s,b.size,INK);y+=b.size+2;}
  });
  if(uneven)return;
  fronts.forEach((v,i)=>line(page,X(v),base+1,X(v),base+3*MM+i*LEADING,RULE,0.4,[1,1]));
  fronts.forEach((v,i)=>{
    const s=plainMm(v),y=base+3*MM+i*LEADING,x1=X(0),x2=X(v);
    line(page,x1,y,x2,y,BLUE,0.6);
    for(const x of [x1,x2])line(page,x,y-2,x,y+2,BLUE,0.6);
    const inside=Math.abs(x2-x1)>wide(s,9)+8,from=inside?(x1+x2)/2-wide(s,9)/2:frontLeft?x2+3:x2-3-wide(s,9);
    page.drawRectangle({x:from-(inside?2:.5),y:PAGE_H-y-4.5,width:wide(s,9)+(inside?4:1),height:9,color:rgb(1,1,1)});
    text(page,s,from,y-5.4,9,font);
  });
}
