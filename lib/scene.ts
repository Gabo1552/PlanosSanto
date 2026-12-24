import {explodedOffsets} from './explosion';
import { Matrix4, Ray, Vector3 } from 'three';
import { bounds, TOTAL_DIMENSIONS, type Furniture, type Mesh, type Note, type Piece, type TotalDimension, type Vec3 } from './model';
import {defaultCamera,type CameraAngles,type Presentation} from './presentation';
import type {NamingReference} from './naming';
import {exteriorFromOrientation,proposeOrientation} from './nameSuggestions';
import {pieceCodeMap,pieceRows,groupedNameIssues,groupedPieces,sheetCodeMap} from './pieceGroups';
import { dimensionText,makeDimensions } from './dimensions';
import {convexHull,paintOrder,type Solid} from './paintOrder';
import {seenPieces,type Seen} from './visiblePieces';
import {MAX_CALLOUTS,placeCallouts,type CalloutItem} from './callouts';

export const WIDTH = 960, HEIGHT = 580;
export type View = 'front'|'back';
/**
 * `camera`, `offsets`, `explosion`, `zoom`, `pan` and `frame` serve the interactive viewer of Muebles: angles and
 * pieces moved only on screen (never stored). `labels`/`notes`/`dimensions` false skip that layer; a set of ids
 * labels only those pieces.
 * `frame: 'sphere'` fits the bounding sphere, so the drawing keeps its size while it turns.
 */
/**
 * `groups` (sheet layout of a guide, 0.8.29): the rows of the printed list as piece ids, first the row's representative.
 * Each row is labelled once with its code and «×N» visible pieces, as «Agrupar componentes iguales» does.
 */
/** Whether the interior has few enough codes to try them outside the drawing (0.8.55): known without composing the scene. */
export function fitsCallouts(f:Furniture,groups:readonly (readonly string[])[]):boolean{
  const hidden=new Set(interiorHidden(f));
  return groups.filter(group=>group.some(id=>!hidden.has(id))).length<=MAX_CALLOUTS;
}
/** `codes: 'auto'` (0.8.55): the guide never chose whether to print the codes: they are drawn only when all of them fit outside the drawing. */
export type SceneOptions = {codes?:'auto';view?:View;layout?:'editor'|'sheet';width?:number;height?:number;camera?:CameraAngles;offsets?:ReadonlyMap<string,Vector3>;explosion?:number;zoom?:number;pan?:[number,number];frame?:'bounds'|'sphere';labels?:boolean|ReadonlySet<string>;notes?:boolean;dimensions?:boolean;groups?:readonly (readonly string[])[]};
export function cameraBasis(view:View='front',angles?:CameraAngles){
  const sign=view==='front'?1:-1;
  const right=new Vector3(sign,sign,0).normalize();
  const forward=new Vector3(sign,-sign,0.85).normalize();
  if(angles){
    right.applyAxisAngle(new Vector3(0,0,1),angles.yaw*Math.PI/180);
    const yaw=angles.yaw*Math.PI/180+(view==='front'?-Math.PI/4:3*Math.PI/4),pitch=angles.pitch*Math.PI/180;
    forward.set(Math.cos(yaw)*Math.cos(pitch),Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch));
  }
  const up=new Vector3().crossVectors(forward,right).normalize();
  return {right,forward,up};
}
/** Front saved in Muebles («Proponer nombres»), in the group's local axes; a furniture never marked has none. */
export function markedFront(f:Furniture):NamingReference|undefined{
  const r=f.naming?.reference;
  return r&&r.frontAxis!==r.upAxis?r:undefined;
}
const wrapYaw=(yaw:number)=>((yaw+540)%360)-180;
export const oppositeCamera=(c:CameraAngles):CameraAngles=>({...c,yaw:wrapYaw(c.yaw+180)});
/**
 * Soft ¾ of the plans (0.8.20): the front faces the reader, turned 30° (instead of 45°) and tilted 25° so the
 * depth still reads. yaw is relative to the default camera, which looks at the −Y face from 45°.
 */
export const FRONT_VIEW:CameraAngles={yaw:-15,pitch:25};
// proposeOrientation reads every piece: cached per pieces array (pieces are replaced, never mutated, on edits).
const frontCache=new WeakMap<object,{marked:NamingReference|undefined;reference:Furniture['referenceTransform'];front:ReturnType<typeof exteriorFromOrientation>}>();
/** The front the plans look at: the one marked in Muebles or, when never marked, the proposed one (geometry, then axes). */
export function furnitureFront(f:Furniture){
  const hit=frontCache.get(f.pieces);
  if(hit&&hit.marked===f.naming?.reference&&hit.reference===f.referenceTransform)return hit.front;
  const front=exteriorFromOrientation(markedFront(f)||proposeOrientation(f).orientation,f.referenceTransform);
  frontCache.set(f.pieces,{marked:f.naming?.reference,reference:f.referenceTransform,front});
  return front;
}
/** Exterior camera of a guide: the soft ¾ turned by the front's yaw (marked, or proposed when never marked). */
export function frontCamera(f:Furniture):CameraAngles{
  return {yaw:wrapYaw(FRONT_VIEW.yaw+Math.round(furnitureFront(f).yaw)),pitch:FRONT_VIEW.pitch};
}
/** The camera sees the front face of the furniture: its horizontal direction within 80° of the front's normal. */
export function seesFront(f:Furniture,angles:CameraAngles):boolean{
  const forward=cameraBasis('front',angles).forward,[x,y]=furnitureFront(f).exterior.world,flat=Math.hypot(forward.x,forward.y),side=Math.hypot(x,y);
  if(flat<1e-6||side<1e-6)return true;
  return (forward.x*x+forward.y*y)/flat/side>Math.cos(80*Math.PI/180);
}
/**
 * Guide cameras (absolute angles): a stored camera wins; otherwise both views face the front. Since 0.8.20 the
 * interior also looks at the front, with the pieces that cover it hidden (interiorHidden). With a shared
 * orientation the interior uses the exterior camera.
 */
export function guideCamera(f:Furniture,view:View):CameraAngles{
  const cameras=f.presentation?.cameras,exterior=cameras?.front||frontCamera(f);
  if(view==='front'||f.presentation?.guide?.sharedCamera)return exterior;
  return cameras?.back||exterior;
}
/**
 * Printed views whose stored camera does not face the front (saved before 0.8.20, or turned on purpose). They are
 * never reoriented silently: Planos offers «Mirar desde el frente». Views never turned have no stored camera and
 * always follow the front.
 */
export function camerasAwayFromFront(f:Furniture):View[]{
  const guide=f.presentation?.guide;if(!guide)return [];
  return guideViews(f).filter(view=>{const stored=view==='front'||guide.sharedCamera?f.presentation?.cameras?.front:f.presentation?.cameras?.back;return !!stored&&!seesFront(f,stored);});
}
/** Angles shown for `view`: guides use guideCamera, the web editor stores them relative to each view. */
export const viewCamera=(f:Furniture,view:View)=>f.presentation?.guide?guideCamera(f,view):f.presentation?.cameras?.[view]||defaultCamera;
/** Stores `angles` for `view`; a shared guide stores the same camera for both views. */
export function withViewCamera(f:Furniture,view:View,angles:CameraAngles):Presentation{
  const cameras=f.presentation?.cameras;
  if(!f.presentation?.guide?.sharedCamera)return {...f.presentation,cameras:{...cameras,[view]:angles}};
  return {...f.presentation,cameras:{...cameras,front:angles,back:angles}};
}
const FRONT_TOLERANCE=20;
/**
 * Pieces that cover the interior from the front: boards whose thickness faces the front, whose outer face lies on
 * the front plane of the candidate panels (within 20 mm) and that have a crosswise piece behind them (a shelf, a divider,
 * the sides of a drawer): doors and drawer fronts. A zócalo with nothing behind it, the laterals, the shelves and
 * the fondo stay. The interior hides them to be seen from the front.
 */
export function frontPieceIds(f:Furniture):string[]{
  if(!f.pieces.length)return [];
  const front=furnitureFront(f),outward=new Vector3(...front.exterior.world).normalize(),up=new Vector3(...front.up.world).normalize(),across=new Vector3().crossVectors(up,outward);
  const rows=f.pieces.map(p=>{
    const data=prepared(p),range=(axis:Vector3)=>{let min=Infinity,max=-Infinity;for(const v of data.world){const d=v.dot(axis);if(d<min)min=d;if(d>max)max=d;}return [min,max] as const;};
    return {id:p.id,depth:range(outward),up:range(up),across:range(across),facing:Math.abs(data.thin.dot(outward))>.9};
  });
  const overlaps=(a:readonly [number,number],b:readonly [number,number])=>Math.min(a[1],b[1])-Math.max(a[0],b[0])>1;
  // A projecting worktop or non-front-facing protrusion must not push the front plane past the doors.
  // Only panels facing the front and covering a crosswise interior piece can establish that plane;
  // rear panels and a zócalo with no interior behind it remain visible.
  const candidates=rows.filter(r=>r.facing&&rows.some(o=>o!==r&&!o.facing&&o.depth[1]<=r.depth[0]+1&&overlaps(o.up,r.up)&&overlaps(o.across,r.across)));
  if(!candidates.length)return [];
  const plane=Math.max(...candidates.map(r=>r.depth[1]));
  return candidates.filter(r=>r.depth[1]>=plane-FRONT_TOLERANCE).map(r=>r.id);
}
/**
 * Pieces hidden in the interior view. The stored choice wins; a guide that never chose (empty list) hides the front
 * pieces by itself, since the interior looks from the front.
 */
export function interiorHidden(f:Furniture):string[]{
  const guide=f.presentation?.guide;if(!guide)return [];
  return guide.hiddenPieceIds.length?guide.hiddenPieceIds:frontPieceIds(f);
}
/** A stored interior (chosen for the view from behind) that hides no front piece: the doors cover the interior. */
export function interiorCovered(f:Furniture):string[]{
  const stored=f.presentation?.guide?.hiddenPieceIds||[],front=frontPieceIds(f);
  return stored.length&&!front.some(id=>stored.includes(id))?front:[];
}
/**
 * Box of the whole assembled furniture in its front frame (0.8.31, cotas totales): alto along the front's vertical,
 * profundidad along its exterior normal, ancho across. Every piece counts, also those hidden in the interior view
 * and whatever the explosion, because it is the size of the furniture. The extents come from the local vertices
 * through each piece's transform (millimetres), never from the drawing; a rotated piece counts by its real corners.
 */
export type Envelope={axes:Record<TotalDimension,Vector3>;min:Record<TotalDimension,number>;max:Record<TotalDimension,number>;size:Record<TotalDimension,number>};
const envelopeCache=new WeakMap<object,{marked:NamingReference|undefined;reference:Furniture['referenceTransform'];envelope:Envelope|undefined}>();
export function furnitureEnvelope(f:Furniture):Envelope|undefined{
  const hit=envelopeCache.get(f.pieces);
  if(hit&&hit.marked===f.naming?.reference&&hit.reference===f.referenceTransform)return hit.envelope;
  let envelope:Envelope|undefined;
  if(f.pieces.length){
    const front=furnitureFront(f),up=new Vector3(...front.up.world).normalize(),out=new Vector3(...front.exterior.world);
    out.addScaledVector(up,-out.dot(up)).normalize();
    const axes={alto:up,ancho:new Vector3().crossVectors(up,out).normalize(),profundidad:out};
    const min={alto:Infinity,ancho:Infinity,profundidad:Infinity},max={alto:-Infinity,ancho:-Infinity,profundidad:-Infinity};
    for(const p of f.pieces)for(const v of prepared(p).world)for(const role of TOTAL_DIMENSIONS){const d=v.dot(axes[role]);if(d<min[role])min[role]=d;if(d>max[role])max[role]=d;}
    envelope={axes,min,max,size:{alto:max.alto-min.alto,ancho:max.ancho-min.ancho,profundidad:max.profundidad-min.profundidad}};
  }
  envelopeCache.set(f.pieces,{marked:f.naming?.reference,reference:f.referenceTransform,envelope});
  return envelope;
}
/**
 * 0.8.51: the depth total counts the doors and drawer fronts the interior hides. When the pieces left without them are
 * less deep, names what adds to it («puertas», «frentes» or both) for the footer; the measure itself never changes.
 */
export function hiddenFrontsInDepth(f:Furniture,envelope:Envelope,hidden:ReadonlySet<string>):string|undefined{
  const fronts=new Set(hidden.size?frontPieceIds(f).filter(id=>hidden.has(id)):[]);if(!fronts.size)return undefined;
  const axis=envelope.axes.profundidad,ranges=f.pieces.map(p=>{const d=prepared(p).world.map(v=>v.dot(axis));return {p,min:Math.min(...d),max:Math.max(...d)};});
  const rest=ranges.filter(({p})=>!fronts.has(p.id));if(!rest.length)return undefined;
  const min=Math.min(...rest.map(r=>r.min)),max=Math.max(...rest.map(r=>r.max));
  if(dimensionText(max-min)===dimensionText(envelope.size.profundidad))return undefined;
  const names=ranges.filter(r=>fronts.has(r.p.id)&&(r.min<min||r.max>max)).map(({p})=>/\bpuertas?\b/i.test(p.name));
  return [names.includes(true)&&'puertas',names.includes(false)&&'frentes'].filter(Boolean).join(' y ');
}
export const SHEET_VIEW={width:320,height:450,widthMm:86,topMm:42,xMm:[8,99]} as const;
/** front/back are stable storage keys: exterior/interior in configurable guides. */
export function guideViews(f:Furniture):View[]{return f.presentation?.guide?.mode==='exterior'?['front']:f.presentation?.guide?.mode==='interior'?['back']:['front','back'];}
/**
 * 0.8.54: what the exterior shows of a guide, with its own camera and without the pieces painted over. One answer per
 * furniture and camera, whatever the size of the drawing: the views, the notices and the text of the sheet agree.
 * Points are along the camera's right and up axes, in millimetres.
 */
const seenCache=new WeakMap<object,Map<View,{key:string;seen:Seen}>>();
export const exteriorSeen=(f:Furniture):Seen=>viewSeen(f,'front');
/** 0.8.55: the same for the interior, without the pieces it hides: the codes point at a part of the piece that shows. */
export function viewSeen(f:Furniture,view:View):Seen{
  const angles=guideCamera(f,view),hidden=new Set(view==='back'?interiorHidden(f):[]),key=`${angles.yaw}/${angles.pitch}/${JSON.stringify([...hidden])}`,hit=seenCache.get(f.pieces)?.get(view);
  if(hit&&hit.key===key)return hit.seen;
  const {right,up,forward}=cameraBasis('front',angles),all=f.pieces.map(p=>prepared(p).world.map(v=>({x:v.dot(right),y:v.dot(up)})));
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const points of all)for(const p of points){if(p.x<x0)x0=p.x;if(p.x>x1)x1=p.x;if(p.y<y0)y0=p.y;if(p.y>y1)y1=p.y;}
  // The size the piece has on the sheet with both views: the smallest drawing that is printed.
  const unit=Math.min(SHEET_VIEW.width*.7/(x1-x0||1),SHEET_VIEW.height*.72/(y1-y0||1));
  const seen=seenPieces(f.pieces.flatMap((p,i)=>{
    if(hidden.has(p.id))return [];
    const data=prepared(p),screen=all[i].map(q=>({x:q.x*unit,y:q.y*unit})),vertices=data.world;
    return [{id:p.id,convex:data.convex,faces:data.groups.filter(g=>g.normal.dot(forward)>.00001).map(g=>g.ring.map(j=>screen[j])),
      solid:{vertices,axes:data.axes,hull:convexHull(screen),depth:vertices.reduce((s,v)=>s+v.dot(forward),0)/vertices.length}}];
  }),forward);
  const flat=(p:{x:number;y:number})=>({x:p.x/unit,y:p.y/unit});
  const result:Seen={points:new Map([...seen.points].map(([id,p])=>[id,flat(p)])),spots:new Map([...seen.spots].map(([id,list])=>[id,list.map(flat)])),covered:(id,p)=>seen.covered(id,{x:p.x*unit,y:p.y*unit})};
  const views=seenCache.get(f.pieces)||new Map<View,{key:string;seen:Seen}>();views.set(view,{key,seen:result});seenCache.set(f.pieces,views);
  return result;
}
/**
 * Notes no printed view can point at: the interior hides their piece (0.8.50) or the exterior covers it (0.8.54).
 * Their text still prints.
 */
export function notesWithoutArrow(f:Furniture):Note[]{
  if(!f.presentation?.guide||!f.notes.length)return [];
  const views=guideViews(f),hidden=new Set(views.includes('back')?interiorHidden(f):[]);
  return f.notes.filter(n=>!(views.includes('back')&&!hidden.has(n.pieceId))&&!(views.includes('front')&&noteSeen(f,n)));
}
/** The exterior shows the point of the note, or at least a part of its piece. */
function noteSeen(f:Furniture,note:Note):boolean{
  return exteriorSeen(f).points.has(note.pieceId)||!noteCovered(f,note);
}
function noteCovered(f:Furniture,note:Note):boolean{
  const piece=f.pieces.find(p=>p.id===note.pieceId);if(!piece)return true;
  const {right,up}=cameraBasis('front',guideCamera(f,'front')),point=new Vector3(...note.anchor).applyMatrix4(new Matrix4().fromArray(piece.transform));
  return exteriorSeen(f).covered(piece.id,{x:point.dot(right),y:point.dot(up)});
}
/** Names those notes: «Nota 2 (P08 Puerta) sin flecha: …». An advice, never a block. */
function noteNotice(f:Furniture,codes:ReadonlyMap<string,string>):string|undefined{
  const notes=notesWithoutArrow(f),max=3;if(!notes.length)return undefined;
  const one=notes.length===1,views=guideViews(f),hidden=views.includes('back')?undefined:new Set(interiorHidden(f));
  const names=notes.slice(0,max).map(n=>`${f.notes.indexOf(n)+1} (${codes.get(n.pieceId)||'?'} ${f.pieces.find(p=>p.id===n.pieceId)?.name||''}`.trim()+')').join(', ');
  const where=views.length>1?'en ninguna de las dos vistas':views[0]==='front'?'en Exterior':'en Interior';
  const add=hidden&&notes.every(n=>!hidden.has(n.pieceId))?` Para señalarla${one?'':'s'}, imprimí también Interior.`:'';
  return `${one?'Nota':'Notas'} ${names}${notes.length>max?` y ${notes.length-max} más`:''} sin flecha: ${one?'su pieza no se ve':'sus piezas no se ven'} ${where}. El texto sale igual en la hoja.${add}`;
}
export const isNoteNotice=(warning:string)=>/^Notas? \d+ \(.* sin flecha: /.test(warning);
export function sheetView(f:Furniture){if(!f.presentation?.guide)return {width:460,height:640,widthMm:139,topMm:57,xMm:[10,156]};return guideViews(f).length===1?{width:640,height:450,widthMm:177,topMm:42,xMm:[8,8]}:SHEET_VIEW;}

export type Point = { x: number; y: number };
type Rect = Point & { w: number; h: number };
/** `convex`: the face belongs to a convex board, whose faces never cover each other (one outline per piece suffices). */
/** 0.8.40: the real texture of a face: `id` is the material id, `matrix` the SVG affine (a b c d e f) from texture space (u,v;
 * one tile per unit, v up as in SketchUp) to scene space, `shade` the darkening the flat `fill` already carries (0–1). */
export type FaceTexture = { id: string; matrix: [number,number,number,number,number,number]; shade: number };
/** `fill` stays the flat color: what a face without its texture image draws. */
export type Face = { key: string; pieceId: string; points: string; fill: string; depth: number; outline:string[]; convex?:boolean; texture?:FaceTexture };
/** `hidden` (0.8.55): no part of the piece shows in this view; its line goes to where it is and is drawn dashed. */
export type Label = Rect & { hidden?:boolean;  quantity?:number; pieceId: string; code: string; anchor: Point };
export const noteLines = (text: string): string[] => text.split('\n').flatMap(line => {
  const lines: string[] = []; let current = '';
  for (const word of line.split(/\s+/).filter(Boolean)) {
    for (const segment of word.match(/.{1,24}/gu) || []) {
      if ((current + ' ' + segment).trim().length > 24) { lines.push(current); current = segment; }
      else current = (current + ' ' + segment).trim();
    }
  }
  return [...lines, current || ''];
});
export const noteRect = (n: Note): Rect => ({ x:n.position[0], y:n.position[1], w:210, h:38+noteLines(n.text).length*17 });
const overlaps = (a: Rect,b: Rect,gap=5) => a.x < b.x+b.w+gap && a.x+a.w+gap > b.x && a.y < b.y+b.h+gap && a.y+a.h+gap > b.y;

/**
 * Camera-independent geometry of a piece, cached per piece (pieces are replaced, not mutated, by edits): world
 * vertices without offsets, oriented triangle normals and fills, the outline edges, the face normals that can
 * separate it from another piece, its thickness normal and whether the board is convex.
 */
type Prepared={world:Vector3[];normals:Vector3[];groups:{tris:number[];ring:number[];normal:Vector3;fill:string;texture?:{id:string;uv:number[];shade:number}}[];groupOf:number[];edges:{a:number;b:number;tris:number[];feature:boolean}[];axes:Vector3[];thin:Vector3;convex:boolean};
const preparedCache=new WeakMap<Piece,{transform:number[];mesh:Mesh;data:Prepared}>();
const LIGHT=new Vector3(-0.3,-0.5,1).normalize();
function prepared(p:Piece):Prepared{
  const hit=preparedCache.get(p);
  if(hit&&hit.transform===p.transform&&hit.mesh===p.mesh)return hit.data;
  const m=new Matrix4().fromArray(p.transform),handedness=Math.sign(m.determinant())||1;
  const world=p.mesh.vertices.map(v=>new Vector3(...v).applyMatrix4(m));
  const area:number[]=[];
  const normals=p.mesh.triangles.map(([i,j,k])=>{const n=world[j].clone().sub(world[i]).cross(world[k].clone().sub(world[i]));area.push(n.length());return n.normalize().multiplyScalar(handedness);});
  const fills=normals.map((normal,i)=>{
    const shade=Math.round(81+normal.dot(LIGHT)*9),material=p.mesh.faceMaterials?.[i].front,light=0.82+normal.dot(LIGHT)*0.15;
    return material?`rgb(${material.color.map(v=>Math.round(Math.max(0,Math.min(255,v*light)))).join(' ')})`:`hsl(37 27% ${shade}%)`;
  });
  // 0.8.40: a textured triangle keeps its UV; its mapping (UV gradient on the plane) joins the plane key, so two faces of
  // one plane with differently placed textures are never merged into one polygon.
  const textures=normals.map((normal,i)=>{
    const material=p.mesh.faceMaterials?.[i].front,uv=p.mesh.faceUVs?.[i];
    if(!material?.textured||!uv||!uv.every(Number.isFinite))return undefined;
    if(Math.abs((uv[2]-uv[0])*(uv[5]-uv[1])-(uv[4]-uv[0])*(uv[3]-uv[1]))<1e-12)return undefined;
    const [a,b,c]=p.mesh.triangles[i].map(j=>world[j]),e1=b.clone().sub(a),e2=c.clone().sub(a);
    const g11=e1.dot(e1),g12=e1.dot(e2),g22=e2.dot(e2),det=g11*g22-g12*g12;
    if(!(det>1e-12*g11*g22))return undefined;
    const gradient=(d1:number,d2:number)=>e1.clone().multiplyScalar((d1*g22-d2*g12)/det).add(e2.clone().multiplyScalar((d2*g11-d1*g12)/det));
    const gu=gradient(uv[2]-uv[0],uv[4]-uv[0]),gv=gradient(uv[3]-uv[1],uv[5]-uv[1]);
    const key=`${material.id}|${[...gu.toArray(),...gv.toArray()].map(v=>Math.round(v*1e7)).join(',')}|${Math.round((uv[0]-gu.dot(a))*1e4)},${Math.round((uv[1]-gv.dot(a))*1e4)}`;
    return {id:material.id,uv:[...uv],shade:Math.max(0,Math.min(1,1-(0.82+normal.dot(LIGHT)*0.15))),key};
  });
  // Coplanar triangles with the same fill are drawn as one polygon (no hairline seams, half the SVG nodes); a plane
  // whose border is not a single loop keeps its triangles. All triangles of a plane are visible or hidden together.
  const byPlane=new Map<string,number[]>();
  normals.forEach((n,i)=>{const key=`${n.toArray().map(v=>Math.round(v*1e4)).join(',')}|${Math.round(world[p.mesh.triangles[i][0]].dot(n)*100)}|${fills[i]}|${textures[i]?.key??''}`,list=byPlane.get(key);if(list)list.push(i);else byPlane.set(key,[i]);});
  const groups:Prepared['groups']=[],groupOf:number[]=[];
  for(const list of byPlane.values()){
    const ring=outlineLoop(list.map(i=>p.mesh.triangles[i]));
    for(const part of ring?[{tris:list,ring}]:list.map(i=>({tris:[i],ring:[...p.mesh.triangles[i]]}))){
      for(const i of part.tris)groupOf[i]=groups.length;
      const texture=textures[part.tris[0]];
      groups.push({...part,normal:normals[part.tris[0]],fill:fills[part.tris[0]],...(texture?{texture:{id:texture.id,uv:texture.uv,shade:texture.shade}}:{})});
    }
  }
  const edgeMap=new Map<string,{a:number;b:number;tris:number[];feature:boolean}>();
  p.mesh.triangles.forEach((tri,i)=>{
    for(const [j,k] of [[tri[0],tri[1]],[tri[1],tri[2]],[tri[2],tri[0]]]){
      const key=j<k?`${j}-${k}`:`${k}-${j}`,edge=edgeMap.get(key)||{a:j,b:k,tris:[],feature:false};
      edge.tris.push(i);edgeMap.set(key,edge);
    }
  });
  for(const edge of edgeMap.values())edge.feature=edge.tris.length===1||edge.tris.some(t=>normals[t].dot(normals[edge.tris[0]])<0.999);
  // Separating axes: the distinct face directions, largest faces first (a board has three).
  const directions:{axis:Vector3;area:number}[]=[];
  normals.forEach((n,i)=>{const same=directions.find(d=>Math.abs(d.axis.dot(n))>0.9999);if(same)same.area+=area[i];else directions.push({axis:n.clone(),area:area[i]});});
  directions.sort((a,b)=>b.area-a.area);
  const axes=directions.slice(0,12).map(d=>d.axis);
  const size=Math.max(1,...world.map(v=>v.length()))*1e-7;
  const convex=p.mesh.triangles.every((tri,i)=>{const d=world[tri[0]].dot(normals[i]);return world.every(v=>v.dot(normals[i])-d<=Math.max(1e-4,size));});
  // Thickness normal: the box axis along which the piece is thinnest.
  const local=bounds(p.mesh).getSize(new Vector3()).toArray(),columns=[0,1,2].map(i=>new Vector3().setFromMatrixColumn(m,i));
  const lengths=columns.map((c,i)=>c.length()*local[i]),thinAxis=lengths.indexOf(Math.min(...lengths));
  const data={world,normals,groups,groupOf,edges:[...edgeMap.values()],axes,thin:columns[thinAxis].clone().normalize(),convex};
  preparedCache.set(p,{transform:p.transform,mesh:p.mesh,data});
  return data;
}
/** Vertices of a piece in the furniture's world, in millimetres (0.8.55, lib/placement). */
export const worldVertices=(p:Piece):readonly Vector3[]=>prepared(p).world;
/** The affine map from texture space to scene space fixed by one triangle's corners (UV) and their projections. */
export function faceTexture(texture:{id:string;uv:readonly number[];shade:number},corners:readonly Point[]):FaceTexture|undefined{
  const [u0,v0,u1,v1,u2,v2]=texture.uv,du1=u1-u0,dv1=v1-v0,du2=u2-u0,dv2=v2-v0,det=du1*dv2-du2*dv1;
  if(Math.abs(det)<1e-12)return undefined;
  const dx1=corners[1].x-corners[0].x,dy1=corners[1].y-corners[0].y,dx2=corners[2].x-corners[0].x,dy2=corners[2].y-corners[0].y;
  const a=(dx1*dv2-dx2*dv1)/det,c=(dx2*du1-dx1*du2)/det,b=(dy1*dv2-dy2*dv1)/det,d=(dy2*du1-dy1*du2)/det;
  const matrix:FaceTexture['matrix']=[a,b,c,d,corners[0].x-a*u0-c*v0,corners[0].y-b*u0-d*v0];
  return matrix.every(Number.isFinite)?{id:texture.id,matrix,shade:texture.shade}:undefined;
}
/** Boundary loop of a set of coplanar triangles; undefined when it is not a single loop (a hole, a split face). */
function outlineLoop(triangles:readonly (readonly number[])[]):number[]|undefined{
  if(triangles.length===1)return [...triangles[0]];
  const count=new Map<string,number>(),next=new Map<number,number>();
  for(const [a,b,c] of triangles)for(const [i,j] of [[a,b],[b,c],[c,a]]){const key=i<j?`${i}-${j}`:`${j}-${i}`;count.set(key,(count.get(key)||0)+1);}
  for(const [a,b,c] of triangles)for(const [i,j] of [[a,b],[b,c],[c,a]]){
    if(count.get(i<j?`${i}-${j}`:`${j}-${i}`)!==1)continue;
    if(next.has(i))return undefined;next.set(i,j);
  }
  const start=next.keys().next().value;if(start===undefined)return undefined;
  const loop:number[]=[];let at:number|undefined=start;
  while(at!==undefined&&loop.length<=next.size){loop.push(at);at=next.get(at);if(at===start)break;}
  return at===start&&loop.length===next.size?loop:undefined;
}

export type Scene = ReturnType<typeof makeScene>;
export function makeScene(f: Furniture,options:SceneOptions={}) {
  // Codes and groups are only needed for the ID labels: a viewer frame without labels skips them.
  const view=options.view||'front',sheet=options.layout==='sheet',printed=sheet&&!!f.presentation?.guide?options.groups:undefined;
  const labelling=options.labels!==false&&!f.presentation?.hideIds,codes=labelling?printed?sheetCodeMap(f,printed):pieceCodeMap(f):new Map<string,string>();
  const config=sheetView(f);
  const width=options.width??(sheet?config.width:WIDTH),height=options.height??(sheet?config.height:HEIGHT);
  const guide=f.presentation?.guide;
  const hidden=new Set(view==='back'?interiorHidden(f):[]);
  const visiblePieces=f.pieces.filter(p=>!hidden.has(p.id));
  const visibleFurniture={...f,pieces:visiblePieces};
  // 0.8.54: the exterior of a guide names, notes and measures only the pieces it shows; worked out when something needs it.
  const exterior=!!guide&&view==='front'&&!options.camera&&!options.offsets&&options.explosion===undefined;
  const seenNow=()=>exterior?exteriorSeen(f):undefined;
  const compact=!!f.presentation?.compact&&!guide,compactFront=compact&&view==='front';
  const pan=options.pan||[0,0];
  const origin={x:(sheet?width/2:options.frame==='sphere'?width/2:350)+pan[0],y:(compactFront?105:sheet?height/2-10:options.frame==='sphere'?height/2:290)+pan[1]};
  const {right,forward,up}=options.camera?cameraBasis('front',options.camera):cameraBasis(guide?'front':view,guide?guideCamera(f,view):f.presentation?.cameras?.[view]);
  const offsets = explodedOffsets(options.explosion!==undefined?{...f,explosion:options.explosion}:guide?{...f,explosion:0}:f);
  const transforms = new Map<string,Matrix4>();
  const world=new Map<string,Vector3[]>();
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  const lo=new Vector3(Infinity,Infinity,Infinity),hi=new Vector3(-Infinity,-Infinity,-Infinity);
  for (const p of f.pieces) {
    const offset = offsets.get(p.id)!.clone(),moved=options.offsets?.get(p.id);
    if(moved)offset.add(moved);
    transforms.set(p.id,new Matrix4().makeTranslation(...offset.toArray()).multiply(new Matrix4().fromArray(p.transform)));
    const base=prepared(p).world,vertices=offset.lengthSq()?base.map(v=>v.clone().add(offset)):base;
    world.set(p.id,vertices);
    // The fit ignores pieces moved by hand: the drawing never rescales under the pointer.
    const framed=moved?base.map(v=>v.clone().add(offsets.get(p.id)!)):vertices;
    for(const v of framed){const x=v.dot(right),y=v.dot(up);if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;lo.min(v);hi.max(v);}
  }
  let scale:number,cx:number,cy:number;
  if(options.frame==='sphere'&&Number.isFinite(lo.x)){
    // Rotation-invariant fit: the bounding sphere of the assembly.
    const center=lo.clone().add(hi).multiplyScalar(.5),radius=Math.max(1,hi.distanceTo(lo)/2);
    scale=Math.min(width,height)*.46/radius*(options.zoom??1);cx=center.dot(right);cy=center.dot(up);
  }else{
    scale = Math.min((sheet?(guide?width*.70:compact?400:270):540)/(maxX-minX || 1),(compactFront?180:sheet?(guide?height*.72:460):420)/(maxY-minY || 1)) * (options.zoom??f.zoom);
    cx = (minX+maxX)/2;cy=(minY+maxY)/2;
  }
  const projectFlat=(p:Point):Point=>({x:origin.x+(p.x-cx)*scale,y:origin.y-(p.y-cy)*scale});
  function project(world: Vector3): Point { return projectFlat({x:world.dot(right),y:world.dot(up)}); }
  function anchor(pieceId: string, local: Vec3) { return project(new Vector3(...local).applyMatrix4(transforms.get(pieceId)!)); }
  const edges: { pieceId:string; a:Point; b:Point }[] = [];
  // Faces of each piece, then the pieces in painter's order (lib/paintOrder): the same order for viewer and PDF.
  const pieceFaces:Face[][]=[],solids:Solid[]=[];
  for (const p of visiblePieces) {
    const data=prepared(p),vertices=world.get(p.id)!,screen=vertices.map(project);
    const faces:Face[]=[],faceOf:(Face|undefined)[]=data.groups.map(group=>{
      if(group.normal.dot(forward)<=0.00001)return undefined;
      const depth=group.tris.reduce((sum,i)=>sum+p.mesh.triangles[i].reduce((s,j)=>s+vertices[j].dot(forward),0)/3,0)/group.tris.length;
      const texture=group.texture&&faceTexture(group.texture,p.mesh.triangles[group.tris[0]].map(j=>screen[j]));
      const face:Face={key:`${p.id}-${group.tris[0]}`,pieceId:p.id,points:group.ring.map(j=>`${screen[j].x},${screen[j].y}`).join(' '),fill:group.fill,depth,outline:[],...(data.convex?{convex:true}:{}),...(texture?{texture}:{})};
      faces.push(face);return face;
    });
    for(const edge of data.edges){
      if(!edge.feature||!edge.tris.some(i=>faceOf[data.groupOf[i]]))continue;
      const a=screen[edge.a],b=screen[edge.b],path=`M${a.x},${a.y} L${b.x},${b.y}`;
      edges.push({pieceId:p.id,a,b});
      for(const group of new Set(edge.tris.map(i=>data.groupOf[i])))faceOf[group]?.outline.push(path);
    }
    if(!faces.length)continue;
    // A convex board never covers itself; another mesh keeps the depth order among its own faces.
    if(!data.convex)faces.sort((a,b)=>a.depth-b.depth);
    pieceFaces.push(faces);
    solids.push({vertices,axes:data.axes,hull:convexHull(screen),depth:vertices.reduce((s,v)=>s+v.dot(forward),0)/vertices.length});
  }
  const faces:Face[]=paintOrder(solids,forward).flatMap(i=>pieceFaces[i]);
  const markerRects:Rect[]=[];
  // What the interior printed next to this exterior draws.
  const inside=exterior&&f.notes.length&&guideViews(f).includes('back')?new Set(f.pieces.map(p=>p.id)):undefined;
  if(inside)for(const id of interiorHidden(f))inside.delete(id);
  const pointed=options.notes===false?[]:f.notes.flatMap((n,index)=>{
    if(hidden.has(n.pieceId))return [];
    let target=anchor(n.pieceId,n.anchor);
    // The exterior covers that spot: the interior points at it; printed alone, the arrow goes to the part of the piece that shows.
    if(exterior&&noteCovered(f,n)){
      const point=inside?.has(n.pieceId)?undefined:seenNow()!.points.get(n.pieceId);if(!point)return [];
      target=projectFlat(point);
    }
    return [{n,index,target}];
  });
  const notes=pointed.map(({n,index,target})=>{
    let rect=noteRect(n);
    if(sheet){
      // 0.8.55: the circle (radius 12) leaves its whole arrow in sight and never sits on the point of another note.
      let found:Rect|undefined;
      for(let radius=36;radius<260&&!found;radius+=18)for(let a=0;a<Math.PI*2;a+=Math.PI/8){
        const r={x:target.x+Math.cos(a)*radius-12,y:target.y+Math.sin(a)*radius-12,w:24,h:24};
        if(r.x>=12&&r.y>=12&&r.x+r.w<=width-12&&r.y+r.h<=height-40&&!markerRects.some(other=>overlaps(r,other))&&!pointed.some(({target:p})=>overlaps(r,{...p,w:0,h:0},9))){found=r;break;}
      }
      rect=found||{x:-30,y:-30,w:24,h:24};markerRects.push(rect);
    }
    return {...n,number:index+1,marker:sheet,rect,lines:noteLines(n.text),target};
  });
  const occupied: Rect[] = notes.map(n=>n.rect);
  const labels: Label[] = [];
  let labelsFit = true;
  // Totals measure the assembled furniture: they are drawn on its box without explosion or hand offsets, once per
  // sheet (in the exterior view, or in the interior when it is the only view printed).
  const envelope=view==='front'||!guideViews(f).includes('front')?furnitureEnvelope(f):undefined;
  const totals=envelope&&{envelope,project:(p:Vec3)=>project(new Vector3(...p))};
  const measure=(codes:Rect[])=>options.dimensions===false||(sheet&&view==='back'&&!guide)?{dimensions:[],warnings:[]}:makeDimensions(visibleFurniture,anchor,[...notes.map(n=>n.rect),...codes],notes.map(n=>({a:{x:n.rect.x+(n.marker?12:0),y:n.rect.y+(n.marker?12:20)},b:n.target,kind:'leader'})),notes.map(n=>n.rect),{width,height},view,totals,f.dimensionDisplay?.shownPieces?.length?seenNow()?.points:undefined);
  let dimensionLayout:ReturnType<typeof measure>|undefined;
  const seen=labelling?seenNow():undefined,shownPieces=seen?visiblePieces.filter(p=>seen.points.has(p.id)):visiblePieces,shownFurniture=seen?{...f,pieces:shownPieces}:visibleFurniture;
  const byId=new Map(shownPieces.map(p=>[p.id,p]));
  const printedGroups=printed?.map(ids=>ids.flatMap(id=>byId.get(id)||[])).filter(group=>group.length);
  const groupedSheet=!!guide&&sheet&&(!!f.groupIdentical||!!printedGroups);
  // A sheet labels one visible occurrence of each interchangeable type; the table retains total quantity.
  const quantities=new Map(labelling?(printedGroups||groupedPieces(groupedSheet?shownFurniture:f)).map(group=>[group[0].id,group.length]):[]);
  const labelled=options.labels instanceof Set?options.labels:undefined;
  // 0.8.55: the codes of the printed sheet go outside the drawing whenever they fit there, once the cotas have their place.
  const callouts=labelling&&!labelled&&printedGroups&&!compactFront&&!options.camera&&!options.offsets&&options.explosion===undefined?outsideLabels():undefined;
  function outsideLabels():Label[]|undefined{
    if(printedGroups!.length>MAX_CALLOUTS)return undefined;
    const layout=measure([]),visible=viewSeen(f,view),corners=visiblePieces.flatMap(p=>world.get(p.id)!.map(project));
    const x=Math.min(...corners.map(p=>p.x)),y=Math.min(...corners.map(p=>p.y)),covered=new Set<string>();
    const items=printedGroups!.map((group):CalloutItem=>{
      const spots=group.flatMap(p=>(visible.spots.get(p.id)||[]).map(point=>({pieceId:p.id,point:projectFlat(point)})));
      if(!spots.length)covered.add(group[0].id);
      return {key:group[0].id,width:group.length>1?70:46,spots:spots.length?spots:[{pieceId:group[0].id,point:anchor(group[0].id,bounds(group[0].mesh).getCenter(new Vector3()).toArray())}]};
    });
    const placed=placeCallouts(items,{x,y,w:Math.max(...corners.map(p=>p.x))-x,h:Math.max(...corners.map(p=>p.y))-y},{width,height},{
      rects:[...notes.map(n=>n.rect),...layout.dimensions.map(d=>d.label.rect)],marks:layout.dimensions.flatMap(d=>d.segments.filter(s=>s.kind!=='leader'))});
    if(!placed)return undefined;
    dimensionLayout=layout;
    return placed.map(c=>({...c.rect,pieceId:c.pieceId,code:codes.get(c.key)!,quantity:quantities.get(c.key)||1,anchor:c.anchor,...(covered.has(c.key)?{hidden:true}:{})}));
  }
  if(callouts)labels.push(...callouts);
  else if(options.codes!=='auto')for (const p of (options.labels===false||f.presentation?.hideIds||compactFront?[]:printedGroups?printedGroups.map(group=>group[0]):compact||groupedSheet?pieceRows(shownFurniture):shownPieces).filter(p=>!labelled||labelled.has(p.id))) {
    const quantity=compact||groupedSheet?quantities.get(p.id)||1:1,labelWidth=quantity>1?70:46;
    let a = anchor(p.id,bounds(p.mesh).getCenter(new Vector3()).toArray());
    // The middle of the piece lies under another one: its line goes to the part that shows.
    if(seen?.covered(p.id,{x:(a.x-origin.x)/scale+cx,y:(origin.y-a.y)/scale+cy}))a=projectFlat(seen.points.get(p.id)!);
    let best: Rect | undefined;
    for (let radius=25;radius<430 && !best;radius+=22) {
      for(let angle=0;angle<Math.PI*2;angle+=Math.PI/8) {
        const candidate = {x:a.x+Math.cos(angle)*radius-labelWidth/2,y:a.y+Math.sin(angle)*radius-12,w:labelWidth,h:24};
        if(candidate.x>=12 && candidate.x+labelWidth<=width-12 && candidate.y>=12 && candidate.y+24<=(compactFront?205:height-(sheet?40:12)) && !occupied.some(r=>overlaps(candidate,r))) {best=candidate;break;}
      }
    }
    if(!best&&compact){
      const candidates:Rect[]=[];
      for(let y=12;y+24<=(compactFront?205:height-(sheet?40:12));y+=4)for(let x=12;x+labelWidth<=width-12;x+=4){
        const candidate={x,y,w:labelWidth,h:24};if(!occupied.some(r=>overlaps(candidate,r)))candidates.push(candidate);
      }
      best=candidates.sort((left,right)=>Math.hypot(left.x+left.w/2-a.x,left.y+12-a.y)-Math.hypot(right.x+right.w/2-a.x,right.y+12-a.y))[0];
    }
    if (!best) { labelsFit=false; best={x:12,y:12,w:labelWidth,h:24}; }
    occupied.push(best);labels.push({...best,pieceId:p.id,code:codes.get(p.id)!,quantity,anchor:a});
  }
  if(!labelsFit&&compact){
    // Retry on a regular lattice instead of retaining a fragmented greedy pack.
    const used=notes.map(n=>n.rect),cells:Point[]=[];
    for(let y=12;y+24<=(compactFront?205:height-(sheet?40:12));y+=30)for(let x=12;x+70<=width-12;x+=82)cells.push({x,y});
    labelsFit=true;
    for(const label of labels){
      const cell=cells.filter(p=>!used.some(r=>overlaps({...p,w:label.w,h:24},r))).sort((a,b)=>Math.hypot(a.x+label.w/2-label.anchor.x,a.y+12-label.anchor.y)-Math.hypot(b.x+label.w/2-label.anchor.x,b.y+12-label.anchor.y))[0];
      if(!cell){labelsFit=false;break;}label.x=cell.x;label.y=cell.y;used.push({...cell,w:label.w,h:24});
    }
  }
  const warnings: string[] = [];
  if(guide&&visiblePieces.length===0)warnings.push('La vista interior no tiene piezas visibles. Restaurá al menos una pieza.');
  // A door hidden by itself in the interior never blocks the sheet: with the exterior printed its note is drawn there.
  // Said once, by the last view that prints.
  const noteWarning=view===guideViews(f).slice(-1)[0]&&options.notes!==false?noteNotice(f,sheet&&options.groups?sheetCodeMap(f,options.groups):pieceCodeMap(f)):undefined;
  if(noteWarning)warnings.push(noteWarning);
  if(!labelsFit) warnings.push('No hay espacio legible para todas las etiquetas.');
  if (Number.isFinite(minX)&&(origin.x+(minX-cx)*scale<8||origin.x+(maxX-cx)*scale>width-8||origin.y-(maxY-cy)*scale<8||origin.y-(minY-cy)*scale>height-(sheet?40:8))) warnings.push('La vista queda fuera de la hoja. Reducí el zoom.');
  for(let i=0;i<notes.length;i++) {
    const a=notes[i].rect;
    if(a.x<8 || a.y<8 || a.x+a.w>width-8 || a.y+a.h>height-8) warnings.push('Una nota queda fuera de la vista. Movela hacia adentro.');
    if(notes.slice(i+1).some(b=>overlaps(a,b.rect,0))) warnings.push('Hay notas superpuestas. Separalas antes de imprimir.');
  }
  dimensionLayout??=measure(labels);
  warnings.push(...dimensionLayout.warnings);
  const depth=envelope&&dimensionLayout.dimensions.find(d=>d.total==='profundidad'),fronts=depth&&hiddenFrontsInDepth(f,envelope,hidden);
  if(depth&&fronts)depth.fronts=fronts;
  return {view,width,height,sheet,origin,camera:{right,forward,up},faces,edges,labels,notes,dimensions:dimensionLayout.dimensions,warnings:[...new Set(warnings)],anchor,transforms,scale,cx,cy,offsets};
}
export function pickAnchor(f: Furniture,p: Piece,screen:Point,options:SceneOptions={}): Vec3 {
  const scene=makeScene(f,options),{right,forward,up}=scene.camera;
  const origin=right.clone().multiplyScalar((screen.x-scene.origin.x)/scene.scale+scene.cx).add(up.clone().multiplyScalar((scene.origin.y-screen.y)/scene.scale+scene.cy)).add(forward.clone().multiplyScalar(1e7));
  const ray=new Ray(origin,forward.clone().negate()).applyMatrix4(scene.transforms.get(p.id)!.clone().invert());
  let nearest: Vector3 | undefined;
  for(const tri of p.mesh.triangles) {
    const hit=ray.intersectTriangle(...tri.map(i=>new Vector3(...p.mesh.vertices[i])) as [Vector3,Vector3,Vector3],false,new Vector3());
    if(hit && (!nearest || hit.distanceTo(ray.origin)<nearest.distanceTo(ray.origin))) nearest=hit.clone();
  }
  return (nearest || bounds(p.mesh).getCenter(new Vector3())).toArray();
}
export function layoutWarnings(f: Furniture): string[] {
  const warnings=[...groupedNameIssues(f),...(!f.presentation?.guide?makeScene(f).warnings:[]),...guideViews(f).flatMap(view=>makeScene(f,{view,layout:'sheet'}).warnings.map(w=>`${f.presentation?.guide?(view==='front'?'Exterior':'Interior'):(view==='front'?'Delantera':'Trasera')}: ${w}`))];
  // A4 leaves 145 mm for the table; names wrap at approximately 26 characters at 9 pt.
  const tableHeight=pieceRows(f).reduce((h,p)=>h+Math.max(f.presentation?.guide?6:7,Math.ceil(p.name.length/(f.presentation?.guide?26:24))*4.3+2),12);
  if(tableHeight>(f.presentation?.guide?145:226)) warnings.push('El listado no cabe con texto legible en una sola hoja A4. Abreviá nombres, agrupá piezas iguales o ajustá la composición. Una hoja adicional requiere aprobación.');
  return warnings;
}
