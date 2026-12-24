import {Vector3} from 'three';
import {paintOrder,type Point,type Solid} from './paintOrder';

/**
 * Which pieces of an orthographic drawing can be seen (0.8.54): notes, codes and cotas of the exterior only point at
 * those. It follows the painter's order of the drawing itself (lib/paintOrder), so what counts as covered is what the
 * sheet paints over. Every face that looks at the reader is sampled and each sample is tested against the outlines of
 * the pieces painted later: exact for thin edges, and a few milliseconds for a piece of furniture of 60 pieces.
 *
 * All lengths are drawing units: the caller scales the millimetres of the furniture to the size of the sheet.
 */
export type SeenPiece={id:string;solid:Solid;
  /** Outline of each face towards the reader. */
  faces:Point[][];
  /** A convex piece covers with its hull; any other one with its faces. */
  convex:boolean};
export type Seen={
  /** Seen pieces with a point of the drawing where the piece itself is visible. */
  points:ReadonlyMap<string,Point>;
  /** 0.8.55: every sampled point of those pieces where a line can end without doubt about which piece it points at. */
  spots:ReadonlyMap<string,readonly Point[]>;
  /** Whether a nearer piece is painted over that point of `id`. */
  covered:(id:string,point:Point)=>boolean;
};
/** Drawing units: distance between samples, narrowest strip the pen still shows, and the patch that is enough by itself. */
const STEP=6,MIN_WIDTH=.6,PATCH=6,SHARE=.35,MARGIN=.05;

/** Inside an outline drawn counter-clockwise or clockwise, more than MARGIN from its border when it is convex. */
function insideConvex(hull:readonly Point[],p:Point){
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length],dx=b.x-a.x,dy=b.y-a.y;
    if(dx*(p.y-a.y)-dy*(p.x-a.x)<=MARGIN*Math.hypot(dx,dy))return false;
  }
  return hull.length>2;
}
function insidePolygon(ring:readonly Point[],p:Point){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j];
    if(a.y>p.y!==b.y>p.y&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
  }
  return inside;
}
const box=(points:readonly Point[])=>{let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;for(const p of points){if(p.x<x0)x0=p.x;if(p.x>x1)x1=p.x;if(p.y<y0)y0=p.y;if(p.y>y1)y1=p.y;}return {x0,x1,y0,y1};};
type Box=ReturnType<typeof box>;
const inBox=(b:Box,p:Point)=>p.x>=b.x0&&p.x<=b.x1&&p.y>=b.y0&&p.y<=b.y1;
const area=(ring:readonly Point[])=>{let sum=0;for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length];sum+=a.x*b.y-b.x*a.y;}return Math.abs(sum)/2;};
/** Mean width of an outline: the short side of a strip. */
const meanWidth=(ring:readonly Point[])=>{let length=0;for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length];length+=Math.hypot(b.x-a.x,b.y-a.y);}return length?2*area(ring)/length:0;};
/**
 * Points spread over an outline with the area each one stands for: rows along its longest side, at least five rows of
 * five, so the visible share of a thin edge is as reliable as that of a door.
 */
function samples(ring:readonly Point[]):{p:Point;weight:number}[]{
  let u={x:1,y:0},longest=0;
  for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length],l=Math.hypot(b.x-a.x,b.y-a.y);if(l>longest){longest=l;u={x:(b.x-a.x)/l,y:(b.y-a.y)/l};}}
  if(!longest)return [];
  const local=ring.map(p=>({x:p.x*u.x+p.y*u.y,y:p.y*u.x-p.x*u.y})),{y0,y1}=box(local),rows=Math.max(5,Math.ceil((y1-y0)/STEP)),height=(y1-y0)/rows,out:{p:Point;weight:number}[]=[];
  for(let r=0;r<rows;r++){
    const y=y0+(r+.5)*height,cuts:number[]=[];
    for(let i=0,j=local.length-1;i<local.length;j=i++){const a=local[i],b=local[j];if(a.y>y!==b.y>y)cuts.push((b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x);}
    cuts.sort((a,b)=>a-b);
    for(let c=0;c+1<cuts.length;c+=2){
      const width=cuts[c+1]-cuts[c],n=Math.max(5,Math.ceil(width/STEP));
      for(let k=0;k<n;k++){const x=cuts[c]+(k+.5)*width/n;out.push({p:{x:x*u.x-y*u.y,y:x*u.y+y*u.x},weight:width*height/n});}
    }
  }
  return out;
}
export function seenPieces(pieces:readonly SeenPiece[],forward:Vector3):Seen{
  const order=paintOrder(pieces.map(p=>p.solid),forward),rank=new Map(order.map((index,at)=>[index,at] as const));
  const covers=pieces.map(p=>p.convex?[{ring:p.solid.hull,box:box(p.solid.hull)}]:p.faces.map(ring=>({ring,box:box(ring)})));
  const boxes=pieces.map(p=>box(p.solid.hull)),sizes=pieces.map(p=>area(p.solid.hull));
  // Nearer pieces that reach the outline, the biggest first: a covered sample is settled by the first or second one.
  const above=pieces.map((_,i)=>pieces.map((_piece,j)=>j).filter(j=>rank.get(j)!>rank.get(i)!&&boxes[j].x0<boxes[i].x1&&boxes[j].x1>boxes[i].x0&&boxes[j].y0<boxes[i].y1&&boxes[j].y1>boxes[i].y0).sort((a,b)=>sizes[b]-sizes[a]));
  const hidden=(i:number,p:Point)=>above[i].some(j=>covers[j].some(cover=>inBox(cover.box,p)&&(pieces[j].convex?insideConvex(cover.ring,p):insidePolygon(cover.ring,p))));
  const points=new Map<string,Point>(),spots=new Map<string,readonly Point[]>();
  pieces.forEach((piece,i)=>{
    let total=0,shown=0,strip=false,best:{area:number;open:Point[]}|undefined;const all:Point[]=[];
    for(const ring of piece.faces){
      let faceTotal=0,faceShown=0;const open:Point[]=[];
      for(const {p,weight} of samples(ring)){faceTotal+=weight;if(!hidden(i,p)){faceShown+=weight;open.push(p);}}
      total+=faceTotal;shown+=faceShown;all.push(...open);
      if(open.length&&(!best||faceShown>best.area))best={area:faceShown,open};
      if(faceShown>=faceTotal*SHARE&&faceShown>0&&meanWidth(ring)>=MIN_WIDTH)strip=true;
    }
    if(!best)return;
    const inOutline=(p:Point)=>piece.convex?insideConvex(piece.solid.hull,p):piece.faces.some(ring=>insidePolygon(ring,p));
    const patch=(p:Point)=>[[-.5,-.5],[.5,-.5],[-.5,.5],[.5,.5]].every(([x,y])=>{const q={x:p.x+x*PATCH,y:p.y+y*PATCH};return inOutline(q)&&!hidden(i,q);});
    let clear=best.open.filter(patch);if(!clear.length&&!strip)clear=all.filter(patch);
    if(!clear.length&&!strip&&!(shown>=total*SHARE&&meanWidth(piece.solid.hull)>=MIN_WIDTH))return;
    // The visible point nearest to the middle of what is seen of the face that shows most.
    const pool=clear.length?clear:best.open,middle={x:pool.reduce((s,p)=>s+p.x,0)/pool.length,y:pool.reduce((s,p)=>s+p.y,0)/pool.length};
    spots.set(piece.id,pool);
    points.set(piece.id,pool.reduce((a,b)=>Math.hypot(b.x-middle.x,b.y-middle.y)<Math.hypot(a.x-middle.x,a.y-middle.y)?b:a));
  });
  const index=new Map(pieces.map((p,i)=>[p.id,i] as const));
  return {points,spots,covered:(id,point)=>{const i=index.get(id);return i===undefined||hidden(i,point);}};
}
