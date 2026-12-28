import type {Furniture,Piece} from './model';

export type PieceRow=Omit<Piece,'quantity'> & {quantity:number;memberIds:string[]};
const order=(a:Piece,b:Piece)=>a.code.localeCompare(b.code,undefined,{numeric:true})||a.id.localeCompare(b.id);

/** Only equivalent instances of one definition, inside this furniture. Physical IDs stay unique. */
export function identicalGroups(f:Furniture):Piece[][]{
  const groups:{pieces:Piece[];signature:string;scales:number[];mirrored:boolean}[]=[];
  for(const p of [...f.pieces].sort(order)){
    const t=p.transform;
    const scales=axisScales(t);
    const mirrored=isMirrored(t);
    const signature=JSON.stringify([p.definition,p.mesh,p.metadata?.material||null,p.metadata?.grainAxis??null]);
    const match=p.definition&&groups.find(g=>g.signature===signature&&g.mirrored===mirrored&&scales.every((v,i)=>Math.abs(v-g.scales[i])<=1e-8)&&p.dimensions.every((v,i)=>Math.abs(v-g.pieces[0].dimensions[i])<=1e-6));
    if(match)match.pieces.push(p);else groups.push({pieces:[p],signature,scales,mirrored});
  }
  return groups.map(g=>g.pieces);
}
const axisScales=(t:number[])=>[0,4,8].map(i=>Math.hypot(...t.slice(i,i+3)));
const isMirrored=(t:number[])=>t[0]*(t[5]*t[10]-t[6]*t[9])-t[4]*(t[1]*t[10]-t[2]*t[9])+t[8]*(t[1]*t[6]-t[2]*t[5])<0;

/** Tolerances of the physical equivalence used to group name suggestions (0.8.26). */
export const PHYSICAL_TOLERANCE_MM=0.5,SHAPE_TOLERANCE=0.002;
/** Share of its box that a board has to lack to be compared by where it lacks it: over the noise of a drawing, under a hinge cup. */
const SMALLEST_CUT=0.0005;
type Physical={piece:Piece;scales:number[];mirrored:boolean;material:string;grain:number|null;rectangular:boolean|null;fill:number;skin:number;size:number[];missing?:Missing};
/** 0.8.58: what a shaped board lacks of its box: where its middle is, from the middle of the box, and how it spreads (mm and mm²). */
type Missing={middle:number[];spread:number[][]};
/** Shape invariants in the piece's own scaled axes: how much of its box the solid fills and how much of the box
 *  surface it has. Rectangular boards give 1 and 1; a notch, a bevel or a hole lowers them. Independent of
 *  vertex order and of the local origin, so equal boards drawn as different definitions still match. */
function physical(p:Piece):Physical{
  const t=p.transform,scales=axisScales(t),v=p.mesh.vertices.map(x=>x.map((c,i)=>c*scales[i]));
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const x of v)for(let i=0;i<3;i++){if(x[i]<min[i])min[i]=x[i];if(x[i]>max[i])max[i]=x[i];}
  const size=max.map((m,i)=>m-min[i]);
  const center=min.map((m,i)=>(m+max[i])/2),first=[0,0,0],second=[[0,0,0],[0,0,0],[0,0,0]];
  let volume=0,area=0;
  for(const [a,b,c] of p.mesh.triangles){
    const [ax,ay,az]=v[a],[bx,by,bz]=v[b],[cx,cy,cz]=v[c];
    volume+=(ax*(by*cz-bz*cy)-ay*(bx*cz-bz*cx)+az*(bx*cy-by*cx))/6;
    // Moments of the tetrahedron from the middle of the box: they do not depend on how the faces are triangulated.
    const q=[v[a],v[b],v[c]].map(x=>x.map((n,i)=>n-center[i])),[A,B,C]=q,part=(A[0]*(B[1]*C[2]-B[2]*C[1])-A[1]*(B[0]*C[2]-B[2]*C[0])+A[2]*(B[0]*C[1]-B[1]*C[0]))/6;
    const sum=[0,1,2].map(i=>A[i]+B[i]+C[i]);
    for(let i=0;i<3;i++){first[i]+=part*sum[i]/4;for(let j=0;j<3;j++)second[i][j]+=part*(sum[i]*sum[j]+A[i]*A[j]+B[i]*B[j]+C[i]*C[j])/20;}
    const ux=bx-ax,uy=by-ay,uz=bz-az,wx=cx-ax,wy=cy-ay,wz=cz-az;
    area+=Math.hypot(uy*wz-uz*wy,uz*wx-ux*wz,ux*wy-uy*wx)/2;
  }
  const box=size[0]*size[1]*size[2],skin=2*(size[0]*size[1]+size[1]*size[2]+size[0]*size[2]);
  // The box has its middle at the origin: what is missing weighs the opposite of what is there.
  const sign=volume<0?-1:1,gone=box-Math.abs(volume);
  const missing=box>0&&gone/box>SMALLEST_CUT?{middle:first.map(n=>-sign*n/gone),spread:second.map((row,i)=>row.map((n,j)=>((i===j?box*size[i]**2/12:0)-sign*n)/gone))}:undefined;
  const faces=[...new Set((p.mesh.faceMaterials||[]).flatMap(m=>[m.front?.id,m.back?.id]).filter(Boolean))].sort();
  const axis=p.metadata?.grainAxis;
  return {piece:p,scales,mirrored:isMirrored(t),material:JSON.stringify([p.metadata?.material?.id??null,faces]),
    grain:axis===undefined?null:size[axis],rectangular:p.metadata?.rectangular??null,fill:box>0?Math.abs(volume)/box:0,skin:skin>0?area/skin:0,size,missing};
}
/** Every way of laying one box over another of the same size without mirroring it: where each axis goes and its sense. */
const TURNS=[[0,1,2],[1,2,0],[2,0,1],[0,2,1],[2,1,0],[1,0,2]].flatMap((axes,n)=>[1,-1].flatMap(x=>[1,-1].map(y=>({axes,senses:[x,y,x*y*(n<3?1:-1)]}))));
/** Millimetres that the middle and the spread of the missing part may move for two boards to be the same one. */
const CUT_TOLERANCE=1;
/** 0.8.58: the same amount of notch or hole in another place is another board. */
function sameCut(a:Physical,b:Physical):boolean{
  if(!a.missing||!b.missing)return !a.missing===!b.missing;
  const m=a.missing,n=b.missing;
  return TURNS.some(({axes,senses})=>axes.every((to,i)=>Math.abs(a.size[i]-b.size[to])<=PHYSICAL_TOLERANCE_MM)
    &&axes.every((to,i)=>Math.abs(m.middle[i]-senses[i]*n.middle[to])<=CUT_TOLERANCE)
    &&axes.every((to,i)=>axes.every((too,j)=>Math.abs(m.spread[i][j]-senses[i]*senses[j]*n.spread[to][too])<=CUT_TOLERANCE*(a.size[i]+a.size[j])/2)));
}
/** A board that fills its whole box: its mirrored copy is the same board to cut. */
const plainBoard=(a:Physical)=>Math.abs(a.fill-1)<=SHAPE_TOLERANCE&&Math.abs(a.skin-1)<=SHAPE_TOLERANCE;
/** `anyHand`: the printed list (0.8.29) joins a plain board with its mirrored copy; name suggestions never do. */
function equivalent(a:Physical,b:Physical,anyHand=false){
  const near=(x:number,y:number)=>Math.abs(x-y)<=PHYSICAL_TOLERANCE_MM;
  if((a.mirrored!==b.mirrored&&!(anyHand&&plainBoard(a)&&plainBoard(b)))||a.material!==b.material||a.rectangular!==b.rectangular)return false;
  if(!a.piece.dimensions.every((v,i)=>near(v,b.piece.dimensions[i])))return false;
  if((a.grain===null)!==(b.grain===null)||(a.grain!==null&&!near(a.grain,b.grain!)))return false;
  // Instances of one definition with the same scale share their mesh: equal shape by construction.
  if(a.piece.definition&&a.piece.definition===b.piece.definition&&a.scales.every((v,i)=>Math.abs(v-b.scales[i])<=1e-8))return true;
  return Math.abs(a.fill-b.fill)<=SHAPE_TOLERANCE&&Math.abs(a.skin-b.skin)<=SHAPE_TOLERANCE&&sameCut(a,b);
}
/**
 * Physical equivalence for name suggestions (0.8.26), across definitions: sorted measures within ±0,5 mm,
 * the same material (piece and painted faces), the same length along the grain when the grain axis is known,
 * the same handedness (mirror) and the same shape. `units` are kept whole (guide groups that must share a name);
 * a unit joins the first group whose first unit is equivalent to it.
 */
export function physicalGroups(f:Furniture,units:Piece[][]=f.pieces.map(p=>[p])):Piece[][][]{
  const groups:{key:Physical;units:Piece[][]}[]=[];
  for(const unit of [...units].sort((a,b)=>order(a[0],b[0]))){
    const key=physical(unit[0]),match=groups.find(g=>equivalent(g.key,key));
    if(match)match.units.push(unit);else groups.push({key,units:[unit]});
  }
  return groups.map(g=>g.units);
}
/** The name a printed row shows, compared as printed: NFC, trimmed, inner spaces collapsed (case is kept). */
export const printedName=(name:string)=>name.normalize('NFC').trim().replace(/\s+/g,' ');
/**
 * Rows of the printed A4 list (0.8.29), always grouped: `units` (the guide groups that already share an ID, see
 * groupedPieces) join when they print the same name and are physically equal as physicalGroups defines it (measures
 * ±0,5 mm, material of the piece and of its painted faces, length along the grain, shape), across definitions. Unlike
 * the name suggestions, a plain board and its mirrored copy are the same row (a shaped piece keeps its hand).
 * `key` adds what the sheet prints besides the model (the order assignment: board and edges per side, pending state):
 * units with another key never join. Units keep their order; each row's first piece is its representative.
 */
export function sheetGroups(f:Furniture,key:(unit:Piece[])=>string=()=>'',units:Piece[][]=groupedPieces(f)):Piece[][][]{
  const groups:{physical:Physical;name:string;key:string;units:Piece[][]}[]=[];
  for(const unit of units){
    const candidate={physical:physical(unit[0]),name:printedName(unit[0].name),key:key(unit)};
    const match=groups.find(g=>g.name===candidate.name&&g.key===candidate.key&&equivalent(g.physical,candidate.physical,true));
    if(match)match.units.push(unit);else groups.push({...candidate,units:[unit]});
  }
  return groups.map(g=>g.units);
}
/** Each piece id of the printed groups to the code of its row (the first piece of the group). */
export function sheetCodeMap(f:Furniture,groups:readonly (readonly string[])[]):Map<string,string>{
  const code=new Map(f.pieces.map(p=>[p.id,p.code]));
  return new Map(groups.flatMap(group=>group.map(id=>[id,code.get(group[0])||id] as const)));
}
export function groupedPieces(f:Furniture):Piece[][]{
  return f.groupIdentical?identicalGroups(f):f.pieces.map(p=>[p]);
}
export function pieceRows(f:Furniture):PieceRow[]{
  return groupedPieces(f).map(members=>({...members[0],quantity:members.length,memberIds:members.map(p=>p.id)}));
}
export function pieceCodeMap(f:Furniture):Map<string,string>{
  return new Map(groupedPieces(f).flatMap(group=>group.map(p=>[p.id,group[0].code] as const)));
}
export function renamePieceGroup(f:Furniture,id:string,name:string):Furniture{
  const members=new Set(groupedPieces(f).find(group=>group.some(p=>p.id===id))?.map(p=>p.id)||[id]);
  return {...f,pieces:f.pieces.map(p=>members.has(p.id)?{...p,name}:p)};
}
export function synchronizeGroupedNames(f:Furniture):Furniture{
  if(!f.groupIdentical)return f;
  const names=new Map(identicalGroups(f).flatMap(group=>group.map(p=>[p.id,group[0].name] as const)));
  return {...f,pieces:f.pieces.map(p=>({...p,name:names.get(p.id)!}))};
}
export function groupedNameIssues(f:Furniture):string[]{
  return f.groupIdentical&&pieceRows(f).some(row=>!row.name.trim()||row.name.length>80)?['Completá un nombre de referencia de hasta 80 caracteres para cada fila agrupada.']:[];
}
