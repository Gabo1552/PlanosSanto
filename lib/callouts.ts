import type {Point} from './paintOrder';
import {segmentHitsRect,type DimensionSegment,type Rect} from './dimensions';

/**
 * Codes of the printed sheet outside the drawing (0.8.55): two tidy columns, left and right of the furniture, each code
 * with a thin line to a visible part of its piece. All of them or none: a code that would cover the drawing, a cota or a
 * note is not a solution, and the caller decides what to do without it.
 */
export type CalloutItem={key:string;width:number;
  /** Points of the drawing where the pieces of this code can be pointed at. */
  spots:readonly {pieceId:string;point:Point}[]};
export type Callout={key:string;pieceId:string;anchor:Point;rect:Rect};
type Texts={rects:readonly Rect[];marks:readonly DimensionSegment[]};
type Side=-1|1;
/**
 * 0.8.63: dónde termina la línea de un código: en el medio del lado de la etiqueta que mira a la pieza, no en su centro.
 * Así no pasa por detrás de su propio código ni de los de la misma columna. La usan el visor y el PDF.
 */
export function labelEnd(r:{x:number;y:number;w:number},at:Point):Point{
  if(at.x<r.x||at.x>r.x+r.w)return {x:at.x<r.x?r.x:r.x+r.w,y:r.y+HEIGHT/2};
  return {x:r.x+r.w/2,y:at.y<r.y?r.y:at.y>r.y+HEIGHT?r.y+HEIGHT:r.y+HEIGHT/2};
}
/** Scene units: height of a code, distance between two of them, gap to the drawing, step of the search. */
const HEIGHT=24,PITCH=28,GAP=16,STEP=4,MARGIN=10,FOOTER=40;
/** More codes than this in a column and the lines crowd over the drawing. */
export const MAX_CALLOUTS=24;
const clear=(r:Rect,texts:Texts)=>!texts.rects.some(o=>r.x<o.x+o.w+4&&r.x+r.w+4>o.x&&r.y<o.y+o.h+4&&r.y+r.h+4>o.y)&&!texts.marks.some(s=>segmentHitsRect(s.a,s.b,r,2));
const crosses=(a:Point,b:Point,c:Point,d:Point)=>{const o=(p:Point,q:Point,r:Point)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);return o(a,b,c)*o(a,b,d)<0&&o(c,d,a)*o(c,d,b)<0;};

export function placeCallouts(items:readonly CalloutItem[],drawing:Rect,page:{width:number;height:number},texts:Texts):Callout[]|undefined{
  if(!items.length)return [];
  if(items.length>MAX_CALLOUTS||items.some(item=>!item.spots.length))return undefined;
  const width=Math.max(...items.map(i=>i.width)),rows=Math.floor((page.height-FOOTER-MARGIN-HEIGHT)/STEP)+1,step=Math.ceil(PITCH/STEP);
  // The end of the piece nearest to that side, a little inside it, so the line crosses as little drawing as possible.
  const near=(item:CalloutItem,side:Side)=>{const sorted=[...item.spots].sort((a,b)=>side*(b.point.x-a.point.x)),edge=sorted[Math.floor(sorted.length*.12)];
    const band=sorted.filter(s=>Math.abs(s.point.x-edge.point.x)<=8).sort((a,b)=>a.point.y-b.point.y);return band[Math.floor(band.length/2)];};
  const aim=new Map(items.map(item=>[item.key,{[-1]:near(item,-1),1:near(item,1)} as Record<Side,ReturnType<typeof near>>]));
  /** The nearest column of one side that holds `list` (already from top to bottom), or none. */
  const memo=new Map<string,{cost:number;callouts:Callout[]}|undefined>();
  const costs=new Map<string,number[]>();
  function column(list:readonly CalloutItem[],side:Side){
    const id=`${side}|${list.map(i=>i.key).join('|')}`;if(memo.has(id))return memo.get(id);
    let best:{cost:number;callouts:Callout[]}|undefined;
    const ordered=[...list].sort((a,b)=>aim.get(a.key)![side].point.y-aim.get(b.key)![side].point.y);
    for(let shift=0;ordered.length;shift+=8){
      const x=side<0?drawing.x-GAP-width-shift:drawing.x+drawing.w+GAP+shift;
      if(x<MARGIN||x+width>page.width-MARGIN)break;
      if(best&&shift*ordered.length>=best.cost)break;
      const rect=(item:CalloutItem,row:number):Rect=>({x:side<0?x+width-item.width:x,y:MARGIN+row*STEP,w:item.width,h:HEIGHT});
      // What a code costs in each row of a column does not depend on the other codes: measured once for every split.
      const cost=ordered.map(item=>{
        const known=`${side}|${shift}|${item.key}`;let row=costs.get(known);
        if(!row)costs.set(known,row=Array.from({length:rows},(_,index)=>{
          const r=rect(item,index),at=aim.get(item.key)![side].point,from={x:side<0?r.x+r.w:r.x,y:r.y+HEIGHT/2};
          if(!clear(r,texts)||texts.rects.some(o=>segmentHitsRect(from,at,o,2)))return Infinity;
          const rise=Math.abs(from.y-at.y);return rise+rise*rise/200+shift+Math.abs(from.x-at.x)*.35;
        }));
        return row;
      });
      // A code without a single free row: no order of the others helps this column.
      if(cost.some(row=>!row.some(Number.isFinite)))continue;
      // Best rows for the codes in order, at least `step` apart.
      const total=cost.map(()=>new Array<number>(rows).fill(Infinity)),back=cost.map(()=>new Array<number>(rows).fill(-1));
      cost.forEach((row,i)=>{let least=i?Infinity:0,from=-1;for(let r=0;r<rows;r++){if(i&&r>=step&&total[i-1][r-step]<least){least=total[i-1][r-step];from=r-step;}total[i][r]=row[r]+least;back[i][r]=from;}});
      let at=total[total.length-1].reduce((b,v,i,all)=>v<all[b]?i:b,0);const sum=total[total.length-1][at];
      if(!Number.isFinite(sum)||(best&&sum>=best.cost))continue;
      const callouts:Callout[]=[];
      for(let i=ordered.length-1;i>=0;i--){const spot=aim.get(ordered[i].key)![side];callouts.unshift({key:ordered[i].key,pieceId:spot.pieceId,anchor:spot.point,rect:rect(ordered[i],at)});at=back[i][at];}
      best={cost:sum,callouts};
    }
    if(!ordered.length)best={cost:0,callouts:[]};
    memo.set(id,best);return best;
  }
  const lean=(item:CalloutItem)=>{const a=aim.get(item.key)!;return (a[-1].point.x-drawing.x)-(drawing.x+drawing.w-a[1].point.x);};
  const bySide=[...items].sort((a,b)=>lean(a)-lean(b));
  let found:{cost:number;callouts:Callout[]}|undefined;
  for(let split=0;split<=bySide.length;split++){
    const left=column(bySide.slice(0,split),-1),right=column(bySide.slice(split),1);
    if(left&&right&&(!found||left.cost+right.cost<found.cost))found={cost:left.cost+right.cost,callouts:[...left.callouts,...right.callouts]};
  }
  if(!found)return undefined;
  // Two lines of one column that cross read worse than the same two codes swapped.
  const out=found.callouts.map(c=>({...c,rect:{...c.rect}})),start=(c:Callout)=>labelEnd(c.rect,c.anchor);
  for(let turn=0,again=true;again&&turn<8;turn++){
    again=false;
    for(let i=0;i<out.length;i++)for(let j=i+1;j<out.length;j++){
      const a=out[i],b=out[j];if((a.rect.x<drawing.x)!==(b.rect.x<drawing.x)||!crosses(start(a),a.anchor,start(b),b.anchor))continue;
      const y=a.rect.y;a.rect.y=b.rect.y;b.rect.y=y;
      if(crosses(start(a),a.anchor,start(b),b.anchor)||[a,b].some(c=>texts.rects.some(o=>segmentHitsRect(start(c),c.anchor,o,2)))){b.rect.y=a.rect.y;a.rect.y=y;}else again=true;
    }
  }
  return out;
}
