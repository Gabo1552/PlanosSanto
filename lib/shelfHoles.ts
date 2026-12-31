import {Vector3} from 'three';
import {plainMm,type Furniture,type Piece,type ShelfHoles} from './model';
import {piecePlaces} from './placement';
import {furnitureEnvelope,worldVertices} from './scene';

/**
 * Holes for adjustable shelves (0.8.57), to mark each lateral or divider before assembling. Every measure is taken on the
 * piece that is drilled, with the tape on its own edges:
 * - `height`: from the lower edge of the piece to the center of the hole;
 * - `front`: from its front edge.
 * Nothing is written in the model.
 *
 * 0.9.3, `rule:'middle'`: the heights come from the free space between the fixed boards under and over the shelf, not from
 * where it is drawn: one hole 11 mm under the middle (a shelf of 18 rests on it centered) and the same number up and down,
 * until the first and the last are between 200 and 250 mm from the ends. The adjustable shelves of one space share them.
 * Guides saved before that have no `rule`: `up` and `down` holes from the lower face of each shelf as drawn, as always.
 */
export const SHELF_HOLES_DEFAULT={stepMm:64,diameterMm:5,depthMm:10} as const;
/** `drop`: under the middle. `ends`: from the half of the space to the first and last holes. `edge`: of the shelf to each column. */
export const SHELF_RULE={drop:11,ends:[200,250],deepMm:350,edge:50,shallowEdge:40} as const;
/** Same limits as guide_store.rb. */
export const SHELF_HOLES_LIMITS={up:[0,20],down:[0,20],stepMm:[10,200],edgeMm:[10,300],diameterMm:[3,12],depthMm:[3,30]} as const;
export const SHELF_HOLES_MAX=200;
/** Four per shelf: two columns on each side. */
export const SUPPORTS_PER_SHELF=4;

/** Millimetres. SIDE: how far a shelf may end from the piece that holds it. PLAY: what it needs to go in and out. */
const SQUARE=.5,SIDE=10,PLAY=1,TOUCH=1,PIN=8,WEB=3,MIN_DEEP=100;
type Range=[number,number];
type Box={up:Range;across:Range;deep:Range};
type Flat=readonly [number,number];
export type Row={p:Piece;box:Box;faces:Map<string,(readonly [Flat,Flat,Flat])[]>;points:{up:number;across:number;deep:number}[]};
export type ShelfHole={height:number;front:number;shelfId:string;drawn:boolean};
/** What one face of a piece carries. `face`: the side of the furniture it looks to, seen from the front. */
export type Drilling={panelId:string;face:'left'|'right';width:number;height:number;thickness:number;
  /** Outline of the face, as segments [front, height] in millimetres: a notch shows. */
  outline:(readonly [Flat,Flat])[];
  holes:ShelfHole[];
  /** Each shelf as drawn, on this face. `heights`: its holes, from the bottom. `regular`: none was left out between them. */
  shelves:{pieceId:string;bottom:number;thickness:number;from:number;to:number;heights:number[];fronts:[number,number];regular:boolean;/** 0.9.3: the space it shares with others: one line for all of them. */bay?:number}[]};
export type ShelfIssue={pieceId:string;text:string};
/** 0.9.3: a space with its adjustable shelves. Its measures go from `ref`, the lower edge of the panel that starts lower. */
export type ShelfBay={ids:string[];gap:Range;heights:number[];
  /** Written by hand; `stale`: for a space of another size. */
  manual:boolean;stale:boolean;
  /** No number of steps leaves the ends between 200 and 250: from the half of the space, from the floor and from the ceiling. */
  ends?:{half:number;floor:number;ceiling:number};
  /** The two pieces that hold it, from the left, and how much higher than `ref` each one starts. */
  panels:[{id:string;lift:number},{id:string;lift:number}]};
export type ShelfPlan={drillings:Drilling[];issues:ShelfIssue[];bays:ShelfBay[]};
/** A piece that can be marked as adjustable. `named`: its name already says so. `left`: from the left lateral, when it is known. */
export type ShelfCandidate={piece:Piece;height:number;left?:number;named:boolean};

const size=(r:Range)=>r[1]-r[0],mm=(value:number)=>Number(value.toFixed(1)),print=(value:number)=>plainMm(mm(value));
const thick=(p:Piece)=>p.dimensions[2],near=(a:number,b:number)=>Math.abs(a-b)<=SQUARE;
const overlap=(a:Range,b:Range)=>Math.min(a[1],b[1])-Math.max(a[0],b[0]);
const FIXED=/^(?:pisos?|techos?|tapas?|mesadas?|bases?|travesa[ñn]os?|listones|list[oó]n|list|refuerzos?|fajas?)(?![\p{L}\p{N}])/iu,NAMED=/(?<![\p{L}\p{N}])(?:regulables?|m[oó]vil(?:es)?|ajustables?)(?![\p{L}\p{N}])/iu;
/** The base name, without obra and module: «VF M01 Piso» is a piso, also when the guide has no naming yet (0.9.1). */
const baseName=(f:Furniture,p:Piece)=>{const name=(f.naming?.bases.find(b=>b.id===p.id)?.base??p.name).trim();return /^.*(?<![\p{L}\p{N}])m\d+(?![\p{L}\p{N}])[\s_·.–-]*(\p{L}.*)$/iu.exec(name)?.[1]??name;};

export function measured(f:Furniture):Map<string,Row>|undefined{
  const envelope=furnitureEnvelope(f);if(!envelope)return undefined;
  const {alto,ancho,profundidad}=envelope.axes;
  return new Map(f.pieces.map(p=>{
    const points=worldVertices(p).map((v:Vector3)=>({up:v.dot(alto),across:v.dot(ancho),deep:v.dot(profundidad)}));
    const range=(axis:keyof Box):Range=>{let min=Infinity,max=-Infinity;for(const q of points){if(q[axis]<min)min=q[axis];if(q[axis]>max)max=q[axis];}return [min,max];};
    return [p.id,{p,points,faces:new Map(),box:{up:range('up'),across:range('across'),deep:range('deep')}}];
  }));
}
/** A board lying flat and square to the furniture: its three extents are its own measures. */
export function flatBoard({p,box}:Row):boolean{
  const [a,b]=[p.dimensions[0],p.dimensions[1]],w=size(box.across),d=size(box.deep);
  return p.dimensions[1]>=3*thick(p)&&near(size(box.up),thick(p))&&((near(w,a)&&near(d,b))||(near(w,b)&&near(d,a)));
}
/** A board standing square to the front, its thickness across. */
export function standingBoard({p,box}:Row):boolean{
  const [a,b]=[p.dimensions[0],p.dimensions[1]],h=size(box.up),d=size(box.deep);
  return p.dimensions[1]>=3*thick(p)&&near(size(box.across),thick(p))&&((near(h,a)&&near(d,b))||(near(h,b)&&near(d,a)));
}
/** Triangles of the plane `axis`=`at`, in the other two axes (deep first, or across for a horizontal plane). */
function faceAt(row:Row,axis:'across'|'up',at:number){
  const key=`${axis}|${at.toFixed(2)}`,hit=row.faces.get(key);if(hit)return hit;
  const flat=(i:number):Flat=>{const q=row.points[i];return axis==='across'?[q.deep,q.up]:[q.across,q.deep];};
  const found=row.p.mesh.triangles.filter(t=>t.every(i=>Math.abs(row.points[i][axis]-at)<=SQUARE)).map(t=>[flat(t[0]),flat(t[1]),flat(t[2])] as const);
  row.faces.set(key,found);return found;
}
function covers(triangles:readonly (readonly [Flat,Flat,Flat])[],x:number,y:number):boolean{
  const side=(a:Flat,b:Flat)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
  return triangles.some(([a,b,c])=>{const s=[side(a,b),side(b,c),side(c,a)];return s.every(v=>v>=-1e-6)||s.every(v=>v<=1e-6);});
}
const intersects=(a:Box,b:Box)=>overlap(a.up,b.up)>TOUCH&&overlap(a.across,b.across)>TOUCH&&overlap(a.deep,b.deep)>TOUCH;

/** The horizontal boards that may be adjustable: between the base and the top, and not a piso or a techo by name. */
export function shelfCandidates(f:Furniture):ShelfCandidate[]{
  const places=piecePlaces(f).pieces,rows=places.size?measured(f):undefined;if(!rows)return [];
  return f.pieces.flatMap(piece=>{
    const place=places.get(piece.id),base=baseName(f,piece);
    return place?.shelf&&place.height!==undefined&&flatBoard(rows.get(piece.id)!)&&size(rows.get(piece.id)!.box.deep)>=MIN_DEEP&&!FIXED.test(base)?[{piece,height:mm(place.height),...(place.left===undefined?{}:{left:mm(place.left)}),named:NAMED.test(base)}]:[];
  }).sort((a,b)=>a.height-b.height||(a.left??0)-(b.left??0));
}
/** 0.9.3: from the front and back edges of the shelf to each column: 50, or 40 when the shelf is less than 350 deep. */
export const automaticEdge=(depth:number)=>depth>=SHELF_RULE.deepMm-.05?SHELF_RULE.edge:SHELF_RULE.shallowEdge;
/** How many holes go up and down from the middle, and how far from the half of the space the last one is. */
export function middleSteps(space:number,step:number):{count:number;half:number}{
  const [from,to]=SHELF_RULE.ends,off=(d:number)=>d>to?d-to:d<from?from-d:0;let count=0;
  for(let k=1;space/2-step*k>0;k++)if(off(space/2-step*k)<=off(space/2-step*count)+1e-6)count=k;
  return {count,half:space/2-step*count};
}
export const isAdjustable=(f:Furniture,id:string)=>!!f.shelfHoles?.shelves.some(s=>s.pieceId===id);

/** Where every hole goes, and what has to be known before drilling. `code`: how the sheet names each piece. */
export function shelfPlan(f:Furniture,code:(id:string)=>string=id=>f.pieces.find(p=>p.id===id)?.code||id):ShelfPlan{
  const holes=f.shelfHoles,plan:ShelfPlan={drillings:[],issues:[],bays:[]};
  if(!holes?.shelves.length)return plan;
  const rows=measured(f),drillings=new Map<string,Drilling>(),movable=new Set(holes.shelves.map(s=>s.pieceId));
  const issue=(pieceId:string,text:string)=>{if(!plan.issues.some(i=>i.text===text))plan.issues.push({pieceId,text});};
  const radius=holes.diameterMm/2,fixed=rows?[...rows.values()].filter(r=>!movable.has(r.p.id)):[];
  // Two shelves of one code: the height says which one a notice is about.
  const named=(id:string)=>{const own=code(id),at=rows&&piecePlaces(f).pieces.get(id)?.height;return at!==undefined&&holes.shelves.some(s=>s.pieceId!==id&&rows!.has(s.pieceId)&&code(s.pieceId)===own)?`${own} a ${print(at)} mm`:own;};
  // Drawing a shelf as wide as its gap is the usual thing: one notice for all of them. A shelf wider than its gap says both measures.
  const tight=new Map<string,{pieceId:string;names:Set<string>;count:number}>();
  type Ready={pieceId:string;name:string;shelf:Row;left:Row;right:Row;columns:number[]};
  const sidesOf=({left,right}:Ready)=>[{panel:left,inner:left.box.across[1],toward:1 as const},{panel:right,inner:right.box.across[0],toward:-1 as const}];
  /** The shelf with what holds it and its two columns; undefined, with the reason, when its holes cannot be calculated. */
  const ready=({pieceId,edgeMm}:ShelfHoles['shelves'][number]):Ready|undefined=>{
    const shelf=rows?.get(pieceId);if(!rows||!shelf)return undefined;
    const own=code(pieceId),{box}=shelf,name=named(pieceId),edge=holes.rule?edgeMm??automaticEdge(size(box.deep)):holes.edgeMm!;
    if(piecePlaces(f).pieces.get(pieceId)?.height===undefined||!flatBoard(shelf)){issue(pieceId,`${name}: no está horizontal o derecho respecto del frente; no se calculan sus agujeros.`);return undefined;}
    if(size(box.deep)<2*edge+2*holes.diameterMm){issue(pieceId,`${name}: tiene ${print(size(box.deep))} mm de fondo y no entran dos agujeros a ${print(edge)} mm del frente y del fondo.`);return undefined;}
    const columns=[box.deep[1]-edge,box.deep[0]+edge];
    /** The board that holds one end of the shelf: the nearest one, and among those the one that covers more of it. */
    const holder=(side:-1|1)=>{
      const gap=(r:Row)=>side<0?box.across[0]-r.box.across[1]:r.box.across[0]-box.across[1];
      return fixed.filter(r=>standingBoard(r)&&gap(r)>=-SQUARE&&gap(r)<=SIDE&&overlap(r.box.up,box.up)>TOUCH&&overlap(r.box.deep,box.deep)>TOUCH)
        .sort((a,b)=>gap(a)-gap(b)||overlap(b.box.deep,box.deep)-overlap(a.box.deep,box.deep))[0];
    };
    const left=holder(-1),right=holder(1);
    if(!left||!right){issue(pieceId,`${name}: no hay un lateral o divisor al lado ${!left&&!right?'de sus puntas':!left?'de su punta izquierda':'de su punta derecha'}; no se calculan sus agujeros.`);return undefined;}
    const play=right.box.across[0]-left.box.across[1]-size(box.across);
    if(play<PLAY-.05){const key=Math.abs(play)<=.05?'':`${print(size(box.across))} mm y el hueco ${print(size(box.across)+play)}`,same=tight.get(key);if(same){same.names.add(own);same.count++;}else tight.set(key,{pieceId,names:new Set([own]),count:1});}
    // The shelf has to rest on every pin: a notch over a column leaves it in the air.
    const under=faceAt(shelf,'up',box.up[0]),ends=[box.across[0]+TOUCH,box.across[1]-TOUCH];
    if(!ends.every(x=>columns.every(y=>covers(under,x,y)))){issue(pieceId,`${name}: tiene un recorte justo sobre un agujero; no se calculan.`);return undefined;}
    return {pieceId,name,shelf,left,right,columns};
  };
  /** Why the shelf cannot rest at `h`. */
  const shelfBlocked=({shelf:{box}}:Ready,h:number):string|undefined=>{
    const move=h-box.up[0],moved:Box={...box,up:[box.up[0]+move,box.up[1]+move]};
    for(const r of fixed)if(intersects(moved,r.box)&&!intersects(box,r.box))return `el estante choca con ${code(r.p.id)}`;
    // A fixed shelf or the piso in between: the hole would be in another compartment.
    const way:Box={...box,up:[box.up[0]+Math.min(0,move),box.up[1]+Math.max(0,move)]},wall=fixed.find(r=>flatBoard(r)&&2*overlap(r.box.deep,box.deep)>=size(box.deep)&&intersects(way,r.box)&&!intersects(box,r.box));
    return wall&&`el estante queda del otro lado de ${code(wall.p.id)}`;
  };
  /** Why a hole of the shelf cannot be drilled at `h`. */
  const holeBlocked=(own:Ready,h:number):string|undefined=>{
    for(const {panel,inner,toward} of sidesOf(own))for(const d of own.columns){
      const face=faceAt(panel,'across',inner);
      if(![[0,0],[radius+1,0],[-radius-1,0],[0,radius+1],[0,-radius-1]].every(([x,y])=>covers(face,d+x,h+y)))return `el agujero cae fuera de ${code(panel.p.id)} o en un recorte`;
      const pin:Box={up:[h-radius-TOUCH,h+radius+TOUCH],deep:[d-radius-TOUCH,d+radius+TOUCH],across:toward>0?[inner,inner+PIN]:[inner-PIN,inner]};
      const hit=fixed.find(r=>r!==panel&&intersects(pin,r.box));if(hit)return `el agujero cae sobre ${code(hit.p.id)}`;
    }
    return undefined;
  };
  /** The holes of one shelf at `ups`, on the two pieces that hold it. */
  const drill=(own:Ready,ups:readonly number[],regular:boolean,bay?:number)=>{
    const {pieceId,shelf:{box},columns}=own;
    for(const {panel,inner,toward} of sidesOf(own)){
      const id=panel.p.id,face=toward>0?'right' as const:'left' as const,key=`${id}|${face}`,b=panel.box;
      let drilling=drillings.get(key);
      if(!drilling)drillings.set(key,drilling={panelId:id,face,width:mm(size(b.deep)),height:mm(size(b.up)),thickness:mm(size(b.across)),outline:outline(faceAt(panel,'across',inner),b),holes:[],shelves:[]});
      const heights=ups.map(h=>mm(h-b.up[0])),fronts=columns.map(d=>mm(b.deep[1]-d)) as [number,number];
      drilling.shelves.push({pieceId,bottom:mm(box.up[0]-b.up[0]),thickness:mm(size(box.up)),from:mm(b.deep[1]-box.deep[1]),to:mm(b.deep[1]-box.deep[0]),heights,fronts,regular,...(bay===undefined?{}:{bay})});
      for(const [i,height] of heights.entries())for(const front of fronts)drilling.holes.push({height,front,shelfId:pieceId,drawn:Math.abs(ups[i]-box.up[0])<.05});
      // The tape hooks on the lower and front edges: where the piece has a notch there, say from where to measure.
      const skin=faceAt(panel,'across',inner),low=columns.every(d=>covers(skin,d,b.up[0]+TOUCH)),straight=ups.every(h=>covers(skin,b.deep[1]-TOUCH,h));
      if(!low)issue(id,`${code(id)}: tiene un recorte abajo. Las alturas se miden desde su punto más bajo, no desde el recorte.`);
      if(!straight)issue(id,`${code(id)}: su canto del frente no es recto a la altura de los agujeros. Las distancias se miden desde su punto más saliente.`);
      if(holes.depthMm>drilling.thickness-2)issue(id,`${code(id)}: con ${print(holes.depthMm)} mm de profundidad el agujero pasa una placa de ${print(drilling.thickness)}.`);
    }
  };
  const removed=(count:number,why:string)=>`${count===1?'se sacó 1 altura':`se sacaron ${count} alturas`} porque ${why}`;
  if(!holes.rule)for(const row of holes.shelves){
    const own=ready(row);if(!own)continue;
    const {up=0,down=0}=row,at=(k:number)=>own.shelf.box.up[0]+k*holes.stepMm;
    const steps=Array.from({length:up+down+1},(_,i)=>i-down),free:number[]=[],reasons=new Map<string,number[]>();
    for(const k of steps){const why=shelfBlocked(own,at(k))??holeBlocked(own,at(k));if(why)reasons.set(why,[...(reasons.get(why)||[]),k]);else free.push(k);}
    for(const [why,list] of reasons)issue(own.pieceId,`${own.name}: ${removed(list.length,why)}${list.includes(0)?'; una es la que está dibujada':''}.`);
    if(free.length)drill(own,free.map(at),free[free.length-1]-free[0]===free.length-1);
  }else{
    const spaces=new Map<string,{list:Ready[];space:Range}>();
    for(const row of holes.shelves){
      const own=ready(row);if(!own)continue;
      const space=spaceOf(own,fixed,piecePlaces(f).drawers),key=[own.left.p.id,own.right.p.id,...space.map(mm)].join('|'),same=spaces.get(key);
      if(same)same.list.push(own);else spaces.set(key,{list:[own],space});
    }
    for(const {list,space} of spaces.values()){
      const [{left,right}]=list,index=plan.bays.length,ref=Math.min(left.box.up[0],right.box.up[0]),ids=list.map(o=>o.pieceId),first=ids[0];
      const gap:Range=[mm(space[0]-ref),mm(space[1]-ref)],saved=holes.shelves.filter(s=>ids.includes(s.pieceId)&&s.heights),manual=saved.length>0;
      const names=[...new Set(list.map(o=>o.name))],who=names.length>1?`${names.slice(0,-1).join(', ')} y ${names[names.length-1]}`:names[0];
      const {count,half}=middleSteps(size(space),holes.stepMm),middle=(space[0]+space[1])/2-SHELF_RULE.drop;
      const wanted=manual?[...new Set(saved.flatMap(s=>s.heights!))].sort((a,b)=>a-b).map(h=>ref+h):Array.from({length:2*count+1},(_,i)=>middle+(i-count)*holes.stepMm);
      const stale=saved.some(s=>s.gap!.some((v,i)=>Math.abs(v-gap[i])>SQUARE)),[from,to]=SHELF_RULE.ends;
      if(stale)issue(first,`${who}: cambió el hueco del estante. Revisá las alturas puestas a mano.`);
      // One height is of the whole space: it goes out when no shelf can use it. By hand it stays, and what is in the way is said.
      const kept:number[]=[],reasons=new Map<string,number[]>(),noted=new Map<string,number[]>(),add=(map:Map<string,number[]>,why:string,h:number)=>map.set(why,[...(map.get(why)||[]),h]);
      for(const h of wanted){
        const whys=list.map(o=>holeBlocked(o,h)??(manual?undefined:shelfBlocked(o,h)));
        if(whys.every(Boolean)){add(reasons,whys[0]!,h);continue;}
        kept.push(h);
        if(manual){const why=list.map(o=>shelfBlocked(o,h)).find(Boolean);if(why)add(noted,why,h);}
      }
      for(const [why,own] of reasons)issue(first,`${who}: ${removed(own.length,why)}.`);
      for(const [why,own] of noted)issue(first,`${who}: a ${own.map(h=>print(h-left.box.up[0])).join(' · ')} mm ${why}.`);
      if(manual&&kept.some((h,i)=>i&&h-kept[i-1]<holes.diameterMm+WEB-.05))issue(first,`${who}: hay alturas a menos de ${print(holes.diameterMm+WEB)} mm una de otra; los agujeros quedan casi encimados.`);
      plan.bays.push({ids,gap,heights:kept.map(h=>mm(h-ref)),manual,stale,panels:[left,right].map(r=>({id:r.p.id,lift:mm(r.box.up[0]-ref)})) as ShelfBay['panels'],
        ...(!manual&&size(space)/2>=from&&(half<from-.05||half>to+.05)?{ends:{half:mm(half),floor:mm(half-SHELF_RULE.drop),ceiling:mm(half+SHELF_RULE.drop)}}:{})});
      for(const own of list){
        const ups=kept.filter(h=>!holeBlocked(own,h));
        if(ups.length)drill(own,ups,ups.every((h,i)=>!i||Math.abs(h-ups[i-1]-holes.stepMm)<.05),index);
      }
    }
  }
  for(const [text,{pieceId,names,count}] of tight){
    const list=[...names].sort(),many=list.length>1||count>1,who=list.length>6?`${count} estantes`:list.length>1?`${list.slice(0,-1).join(', ')} y ${list[list.length-1]}`:list[0];
    issue(pieceId,text?`${who}: ${many?'miden':'mide'} ${text}. Un estante regulable necesita algo de juego para entrar.`:`${who}: ${many?'miden':'mide'} lo mismo que el hueco. Un estante regulable necesita algo de juego para entrar.`);
  }
  for(const d of drillings.values()){
    // Two shelves of one column: holes that touch each other weaken the board and the pin moves.
    const bay=(id:string)=>d.shelves.find(s=>s.pieceId===id)?.bay;
    for(const [i,a] of d.holes.entries())for(const b of d.holes.slice(i+1)){
      // In one space the heights are shared: only two different columns can come too close.
      if(a.shelfId===b.shelfId||(a.front===b.front&&bay(a.shelfId)!==undefined&&bay(a.shelfId)===bay(b.shelfId)))continue;
      const apart=Math.hypot(a.height-b.height,a.front-b.front);
      if(apart>.05&&apart<holes.diameterMm+WEB)issue(d.panelId,`${code(d.panelId)}: agujeros de ${named(a.shelfId)} y ${named(b.shelfId)} quedan casi encimados. ${holes.rule?'Dejalos a la misma distancia del borde.':'Cambiá cuántos llevan hacia arriba o hacia abajo.'}`);
    }
    // A divider drilled from both faces at the same place.
    const other=d.face==='right'?drillings.get(`${d.panelId}|left`):undefined;
    if(other&&2*holes.depthMm>d.thickness-1&&d.holes.some(a=>other.holes.some(b=>Math.hypot(a.height-b.height,a.front-b.front)<holes.diameterMm)))
      issue(d.panelId,`${code(d.panelId)}: los agujeros de las dos caras se encuentran dentro de la placa. Usá ${print(Math.max(SHELF_HOLES_LIMITS.depthMm[0],Math.floor((d.thickness-2)/2)))} mm de profundidad o menos.`);
  }
  // The same for the holes of one shelf: the step is of the whole furniture, one notice says it.
  const close=holes.stepMm<holes.diameterMm+WEB?[...drillings.values()].flatMap(d=>d.shelves).find(s=>s.heights.length>1&&(s.bay===undefined||!plan.bays[s.bay].manual)):undefined;
  if(close)issue(close.pieceId,`Con Ø${print(holes.diameterMm)} cada ${print(holes.stepMm)} mm los agujeros quedan casi encimados. Dejá ${print(holes.diameterMm+WEB)} mm o más entre alturas.`);
  // From left to right, as the furniture is seen from the front.
  const at=(d:Drilling)=>rows!.get(d.panelId)!.box.across[0]+(d.face==='right'?.1:0);
  plan.drillings=[...drillings.values()].sort((a,b)=>at(a)-at(b));
  for(const d of plan.drillings)d.shelves.sort((a,b)=>a.bottom-b.bottom);
  return plan;
}
/** The free space of a shelf, between the fixed boards under and over it (0.9.3): a board that covers half of its depth and
 * width or, without one, the ends of the panels. The rails that lie against it (the two of a bajo, under the mesada) count too. */
function spaceOf({shelf:{box},left,right}:{shelf:Row;left:Row;right:Row},fixed:readonly Row[],drawers:ReadonlySet<string>):Range{
  const level=fixed.filter(r=>!drawers.has(r.p.id)&&near(size(r.box.up),thick(r.p))&&2*overlap(r.box.across,box.across)>=size(box.across)&&overlap(r.box.deep,box.deep)>TOUCH);
  const under=level.filter(r=>r.box.up[1]<=box.up[0]+TOUCH),over=level.filter(r=>r.box.up[0]>=box.up[1]-TOUCH),wide=(r:Row)=>2*overlap(r.box.deep,box.deep)>=size(box.deep);
  let from=Math.max(left.box.up[0],right.box.up[0],...under.filter(wide).map(r=>r.box.up[1])),to=Math.min(left.box.up[1],right.box.up[1],...over.filter(wide).map(r=>r.box.up[0]));
  for(const r of [...under].sort((a,b)=>a.box.up[0]-b.box.up[0]))if(Math.abs(r.box.up[0]-from)<=TOUCH)from=r.box.up[1];
  for(const r of [...over].sort((a,b)=>b.box.up[1]-a.box.up[1]))if(Math.abs(r.box.up[1]-to)<=TOUCH)to=r.box.up[0];
  return [from,to];
}
/** Edges of the face that belong to one triangle only, from the front and lower edges of the piece. */
function outline(triangles:readonly (readonly [Flat,Flat,Flat])[],box:Box):(readonly [Flat,Flat])[]{
  const key=(p:Flat)=>`${p[0].toFixed(1)},${p[1].toFixed(1)}`,edges=new Map<string,{count:number;edge:readonly [Flat,Flat]}>();
  const local=(p:Flat):Flat=>[mm(box.deep[1]-p[0]),mm(p[1]-box.up[0])];
  for(const t of triangles)for(const [a,b] of [[t[0],t[1]],[t[1],t[2]],[t[2],t[0]]] as const){
    const id=[key(a),key(b)].sort().join('|'),same=edges.get(id);
    if(same)same.count++;else edges.set(id,{count:1,edge:[local(a),local(b)]});
  }
  return [...edges.values()].filter(e=>e.count===1).map(e=>e.edge);
}
/** Pieces drilled the same way share one drawing: `mirrored` when its front is on the other side. `code`: how the drawing names each shelf. */
export type DrillingGroup={drilling:Drilling;also:{drilling:Drilling;mirrored:boolean}[]};
export function groupDrillings(drillings:readonly Drilling[],code:(id:string)=>string=()=>''):DrillingGroup[]{
  const groups=new Map<string,DrillingGroup>();
  for(const d of drillings){
    const key=JSON.stringify([d.width,d.height,[...new Set(d.holes.map(h=>`${h.height}|${h.front}`))].sort(),d.outline.map(([a,b])=>[a,b].map(String).sort().join('/')).sort(),d.shelves.map(s=>[code(s.pieceId),s.bottom,s.thickness,s.from,s.to])]),same=groups.get(key);
    if(same)same.also.push({drilling:d,mirrored:d.face!==same.drilling.face});else groups.set(key,{drilling:d,also:[]});
  }
  return [...groups.values()];
}
/** «5 alturas, de 286 a 414 cada 32», or all of them when some was left out. */
export function heightsText(heights:readonly number[],regular:boolean,step:number):string{
  const list=heights.map(plainMm);
  if(list.length===1)return `1 altura, ${list[0]}`;
  return regular&&list.length>2?`${list.length} alturas, de ${list[0]} a ${list[list.length-1]} cada ${plainMm(step)}`:`${list.length} alturas: ${list.join(' · ')}`;
}

type Marks=ShelfHoles['shelves'][number];
/** Every shelf of a space carries what was written by hand for it: removing one of them does not lose it. */
function shared(f:Furniture,holes:ShelfHoles):ShelfHoles{
  const byHand=shelfPlan({...f,shelfHoles:holes}).bays.filter(b=>b.manual);if(!byHand.length)return holes;
  return {...holes,shelves:holes.shelves.map(s=>{
    const bay=byHand.find(b=>b.ids.includes(s.pieceId));if(!bay)return s;
    const rows=holes.shelves.filter(o=>bay.ids.includes(o.pieceId)&&o.heights);
    return {...s,heights:[...new Set(rows.flatMap(o=>o.heights!))].sort((a,b)=>a-b),gap:rows[0].gap};
  })};
}
/** The marks after turning `ids` adjustable or fixed; an empty list when none is left. A furniture with marks of an earlier
 * version keeps its way of calculating (`withRule` changes it); a new one starts with the rule of 0.9.3. */
export function markShelves(f:Furniture,ids:readonly string[],adjustable:boolean,defaults:Pick<ShelfHoles,'diameterMm'|'depthMm'>):ShelfHoles{
  const current=f.shelfHoles,base:ShelfHoles=current&&(current.rule||current.shelves.length)?current:{rule:'middle',stepMm:SHELF_HOLES_DEFAULT.stepMm,...defaults,shelves:[]},kept=base.shelves.filter(s=>adjustable||!ids.includes(s.pieceId));
  if(!adjustable)return {...base,shelves:kept};
  const added=ids.filter(id=>!kept.some(s=>s.pieceId===id)).map((pieceId):Marks=>base.rule?{pieceId}:{pieceId,up:kept[0].up,down:kept[0].down}),next={...base,shelves:[...kept,...added]};
  return base.rule?shared(f,next):next;
}
/** The same shelves with the rule of 0.9.3. */
export const withRule=({diameterMm,depthMm,shelves}:ShelfHoles):ShelfHoles=>({rule:'middle',stepMm:SHELF_HOLES_DEFAULT.stepMm,diameterMm,depthMm,shelves:shelves.map(({pieceId})=>({pieceId}))});
/** Heights written by hand for the space of a shelf, from `ref` (ShelfBay); without them, the calculated ones again. */
export function setBayHeights(holes:ShelfHoles,bay:ShelfBay,heights?:readonly number[]):ShelfHoles{
  const list=heights&&[...new Set(heights.map(mm))].sort((a,b)=>a-b);
  return {...holes,shelves:holes.shelves.map(s=>{
    if(!bay.ids.includes(s.pieceId))return s;
    const row:Marks={pieceId:s.pieceId,...(s.edgeMm===undefined?{}:{edgeMm:s.edgeMm})};
    return list?.length?{...row,heights:list,gap:[...bay.gap]}:row;
  })};
}
/** The distance to the edge of these shelves; without it, the one of their depth. */
export const setShelfEdge=(holes:ShelfHoles,ids:readonly string[],edgeMm?:number):ShelfHoles=>({...holes,shelves:holes.shelves.map(s=>{
  if(!ids.includes(s.pieceId))return s;
  const row:Marks={...s,edgeMm};if(edgeMm===undefined)delete row.edgeMm;return row;
})});
