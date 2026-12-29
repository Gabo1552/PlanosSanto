import {Box3,Matrix3,Matrix4,Triangle,Vector3} from 'three';
import {bounds,type Furniture,type Piece,type Vec3} from './model';
import {groupedPieces,physicalGroups} from './pieceGroups';
import type {NamingReference} from './naming';
export type NamingOrientation=NamingReference;
export type NameSuggestion={ids:string[];code:string;previous:string;base:string;confidence:'high'|'review'|'unclassified';reason:string;position?:string;proposed?:string};
const generic=/^(sin nombre\b|grupo(?:#|\s|$)|group(?:#|\s|$)|componente(?:#|\s|$)|component(?:#|\s|$)|pieza\s+\d+)/i;
// Tolerances in mm: contact between boards, how far a piso may sit above its zócalo and the tallest zócalo.
const TOUCH=2,SEAT=20,PLINTH=150,THIN_BACK=10;
// 0.8.53 · Cajones y puertas por lo que tienen detrás (mm). `boxGap`: del frente a su caja; `runnerGap`: de la caja al
// cuerpo. `doorHeight`: un frente así de alto y más alto que ancho no es un cajón, y ninguno pasa de `tallFront`;
// `reach`: un cajón no se usa por encima de esa altura; `lowDrawer`: dos o más frentes bajos en columna son cajones.
const DRAWER={sideMax:40,sideMin:40,boxGap:60,runnerGap:80,doorHeight:400,tallFront:500,reach:1500,lowDrawer:260} as const;
/** Hoja que corre por delante o por detrás de otra: entre sus planos hay luz, y se pisan hasta la mitad. */
const SLIDING={planeGap:120,tall:1500} as const;
export function namingFrame(f:Furniture){return new Matrix4().fromArray(f.referenceTransform||new Matrix4().toArray()).invert();}
/**
 * El frente, según la cara tocada en el visor. 0.8.61: con `back` se tocó el fondo (mueble abierto, sin puertas): el
 * frente es el lado opuesto al que está esa cara en el mueble, se la toque por adentro o por atrás. Un canto no vale: el
 * de adelante de un estante, tocado por error, daría el frente al revés.
 */
export function frontFromPick(f:Furniture,id:string,anchor:Vec3,upAxis:number,back=false){
 const p=f.pieces.find(piece=>piece.id===id);if(!p)throw Error('Pieza desconocida.');
 const point=new Vector3(...anchor),triangle=p.mesh.triangles.map(indices=>new Triangle(...indices.map(i=>new Vector3(...p.mesh.vertices[i])) as [Vector3,Vector3,Vector3])).sort((a,b)=>a.closestPointToPoint(point,new Vector3()).distanceToSquared(point)-b.closestPointToPoint(point,new Vector3()).distanceToSquared(point))[0];
 if(!triangle||triangle.closestPointToPoint(point,new Vector3()).distanceTo(point)>.1)throw Error(back?'Tocá una cara del panel del fondo.':'Tocá una cara vertical del frente.');
 const frame=namingFrame(f),local=frame.clone().multiply(new Matrix4().fromArray(p.transform));
 const normal=triangle.getNormal(new Vector3()).applyMatrix3(new Matrix3().getNormalMatrix(local)).normalize();
 const axis=normal.toArray().map(Math.abs).indexOf(Math.max(...normal.toArray().map(Math.abs)));
 if(axis===upAxis||Math.abs(normal.getComponent(axis))<.95)throw Error('Elegí una cara vertical alineada con los ejes del grupo.');
 if(!back)return {frontAxis:axis,frontSign:normal.getComponent(axis)>0?1:-1};
 const size=bounds(p.mesh).applyMatrix4(local).getSize(new Vector3()).toArray();
 if(size[axis]>Math.min(...size)*1.01)throw Error('Eso es un canto. Tocá una cara grande del fondo. Si el mueble no tiene fondo, usá «Marcar frente» y tocá el canto de adelante de un lateral.');
 const box=f.pieces.reduce((all,piece)=>all.union(bounds(piece.mesh).applyMatrix4(frame.clone().multiply(new Matrix4().fromArray(piece.transform)))),new Box3());
 const from=box.min.getComponent(axis),depth=box.max.getComponent(axis)-from,at=depth>0?(point.applyMatrix4(local).getComponent(axis)-from)/depth:.5;
 if(at>.35&&at<.65)throw Error('Esa cara queda en el medio del mueble. Tocá el panel del fondo o usá «Marcar frente».');
 return {frontAxis:axis,frontSign:at<.5?1:-1};
}
// Every piece in the furniture's own axes (the group's frame), with its thin-axis normal.
function pieceContexts(f:Furniture){
 const frame=namingFrame(f);
 return f.pieces.map(p=>{
  const m=frame.clone().multiply(new Matrix4().fromArray(p.transform)),box=bounds(p.mesh).applyMatrix4(m);
  const sizes=bounds(p.mesh).getSize(new Vector3()).toArray().map((size,i)=>size*new Vector3().setFromMatrixColumn(m,i).length()),thin=sizes.indexOf(Math.min(...sizes));
  return {p,m,box,sizes,ordered:[...sizes].sort((a,b)=>b-a),center:box.getCenter(new Vector3()),normal:new Vector3().setComponent(thin,1).applyMatrix3(new Matrix3().getNormalMatrix(m)).normalize(),
   irregular:p.metadata?.rectangular===false||p.warnings.some(w=>/subgrupos|caras propias/i.test(w)),parent:p.id.includes('/')?p.id.slice(0,p.id.lastIndexOf('/')):f.id};
 });
}
const corners=(box:Box3)=>[...Array(8)].map((_,i)=>new Vector3(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z));
const range=(box:Box3,axis:Vector3)=>{const values=corners(box).map(p=>p.dot(axis));return [Math.min(...values),Math.max(...values)];};
const span=(box:Box3,axis:Vector3)=>{const [a,b]=range(box,axis);return b-a;};
const unit=(axis:number,sign=1)=>new Vector3().setComponent(axis,sign);
const nearestAxis=(v:Vector3,skip?:number)=>{const values=v.toArray(),axis=[0,1,2].filter(i=>i!==skip).sort((a,b)=>Math.abs(values[b])-Math.abs(values[a]))[0];return {axis,sign:values[axis]<0?-1:1,cos:Math.abs(values[axis])};};
const localOf=(f:Furniture,world:Vector3)=>world.clone().applyMatrix3(new Matrix3().setFromMatrix4(namingFrame(f))).normalize();
const worldOf=(transform:number[]|undefined,local:Vector3)=>local.clone().applyMatrix3(new Matrix3().setFromMatrix4(new Matrix4().fromArray(transform||new Matrix4().toArray()))).normalize();
/**
 * Vertical by default: SketchUp's blue axis (world +Z) expressed in the group's axes.
 * Criterion «claramente rotado»: the blue axis is more than 10° away from every
 * axis of the group (an oblique group). Only then the vertical is asked (null).
 * A group turned in 90° steps keeps an automatic vertical on the matching axis.
 */
export function uprightFromTransform(f:Furniture){
 const up=nearestAxis(localOf(f,new Vector3(0,0,1)));
 return up.cos>=Math.cos(Math.PI/18)?{upAxis:up.axis,upSign:up.sign}:null;
}
export type FrontCue='fondo'|'frentes';
/**
 * Proposes the front only when the geometry says so without contradiction: the side
 * opposite a thin back (≤10 mm, covering half the width and 40% of the height) and/or
 * the side with flush boards (doors, drawer fronts) that has no flush boards opposite
 * (two laterales cancel each other). Any disagreement returns null: the operator marks it.
 */
export function proposeFront(f:Furniture,upAxis:number):{frontAxis:number;frontSign:number;cue:FrontCue}|null{
 // Extremes come from the vertical boards: an overhanging tapa does not hide flush doors.
 const all=pieceContexts(f).filter(c=>!c.irregular),total=new Box3();all.filter(c=>Math.abs(c.normal.getComponent(upAxis))<.95).forEach(c=>total.union(c.box));
 if(total.isEmpty())return null;
 const votes=new Map<string,{frontAxis:number;frontSign:number;cue:FrontCue}>();
 const height=span(total,unit(upAxis))||1;
 for(const axis of [0,1,2].filter(a=>a!==upAxis)){
  const other=3-axis-upAxis,[lo,hi]=[total.min.getComponent(axis),total.max.getComponent(axis)],depth=hi-lo||1,width=span(total,unit(other))||1;
  const facing=all.filter(c=>Math.abs(c.normal.getComponent(axis))>.95);
  const side=(c:typeof all[number],sign:number)=>sign<0?c.center.getComponent(axis)-lo<=depth*.15:hi-c.center.getComponent(axis)<=depth*.15;
  const flush=(c:typeof all[number],sign:number)=>sign<0?c.box.min.getComponent(axis)-lo<=TOUCH:hi-c.box.max.getComponent(axis)<=TOUCH;
  const back=(sign:number)=>facing.some(c=>side(c,sign)&&c.ordered[2]<=THIN_BACK&&span(c.box,unit(other))>=width*.5&&span(c.box,unit(upAxis))>=height*.4);
  const covers=(sign:number)=>facing.some(c=>flush(c,sign)&&c.ordered[2]>THIN_BACK);
  for(const sign of [-1,1]){
   if(back(-sign)&&!back(sign))votes.set(`${axis},${sign}`,{frontAxis:axis,frontSign:sign,cue:votes.get(`${axis},${sign}`)?.cue||'fondo'});
   if(covers(sign)&&!covers(-sign))votes.set(`${axis},${sign}`,{frontAxis:axis,frontSign:sign,cue:'frentes'});
  }
 }
 return votes.size===1?[...votes.values()][0]:null;
}
export type OrientationSource='guardado'|FrontCue|'ejes';
/**
 * Initial orientation for «Proponer nombres»: the front saved in the guide (marked once),
 * otherwise the geometric proposal, otherwise the group axes (front −Y, vertical +Z).
 * Always confirmed: marking only the front is enough. askUp: the group is oblique to the blue axis.
 */
export function proposeOrientation(f:Furniture):{orientation:NamingOrientation;source:OrientationSource;askUp:boolean}{
 const saved=f.naming?.reference;
 if(saved&&saved.upAxis!==saved.frontAxis)return {orientation:{...saved,confirmed:true},source:'guardado',askUp:false};
 const upright=uprightFromTransform(f),up=upright||{upAxis:2,upSign:1},cue=proposeFront(f,up.upAxis);
 const axes=nearestAxis(localOf(f,new Vector3(0,-1,0)),up.upAxis),fallback=upright?{frontAxis:axes.axis,frontSign:axes.sign}:{frontAxis:1,frontSign:-1};
 // upSign is only written when negative: the saved reference keeps the 0.8.18 shape.
 return {orientation:{upAxis:up.upAxis,...(up.upSign<0?{upSign:-1}:{}),...(cue?{frontAxis:cue.frontAxis,frontSign:cue.frontSign}:fallback),confirmed:true},source:cue?.cue||'ejes',askUp:!upright};
}
export type ViewSide={axis:number;sign:number;world:Vec3};
/**
 * The front marked when naming, reused by the plans: the exterior view looks at the
 * front and the interior view at the opposite side. axis/sign are the group's axes;
 * world is the outward direction in SketchUp's axes. yaw (degrees, −180..180) is what
 * the default 'front' camera (which looks at the world −Y face) must turn around the
 * blue axis to look at this front; the 'back' camera turns the same angle.
 */
export function exteriorFromOrientation(orientation:NamingOrientation,referenceTransform?:number[]):{exterior:ViewSide;interior:ViewSide;up:ViewSide;yaw:number}{
 const side=(axis:number,sign:number):ViewSide=>({axis,sign,world:worldOf(referenceTransform,unit(axis,sign)).toArray() as Vec3});
 const exterior=side(orientation.frontAxis,orientation.frontSign),interior=side(orientation.frontAxis,-orientation.frontSign),up=side(orientation.upAxis,orientation.upSign||1);
 const flat=Math.hypot(exterior.world[0],exterior.world[1]);
 let yaw=flat<1e-6?0:Math.atan2(exterior.world[1],exterior.world[0])*180/Math.PI+90;
 if(yaw>180)yaw-=360;if(yaw<=-180)yaw+=360;
 return {exterior,interior,up,yaw:Math.abs(yaw)<1e-9?0:yaw};
}
/** Same, from the furniture: its saved front, or the proposal when it was never marked. */
export function furnitureExterior(f:Furniture){
 const proposal=proposeOrientation(f);
 return {...exteriorFromOrientation(proposal.orientation,f.referenceTransform),saved:proposal.source==='guardado'};
}
type Context=ReturnType<typeof pieceContexts>[number];
type Span=[number,number];
/** 0.8.62: ancho de un listón (el del taller es de 80) y espesor máximo, en mm; `end`: hasta dónde llega a los laterales (un frente embutido deja 2 o 3 de luz). */
const RAIL={min:40,max:120,thick:40,end:1} as const;
/** Una pieza en los ejes del mueble: x a la derecha, y hacia el frente, z hacia arriba. */
type Placed={c:Context;x:Span;y:Span;z:Span;w:number;d:number;h:number;facing:'side'|'front'|'flat'|null};
type DrawerRole='Frente cajón'|'Delantera cajón'|'Trasera cajón'|'Divisor cajón'|'Lateral cajón'|'Fondo cajón';
type DrawerBox={left:Placed;right:Placed;x:Span;y:Span;z:Span;group:string|null};
const overlap=(a:Span,b:Span)=>Math.min(a[1],b[1])-Math.max(a[0],b[0]);
const middle=(a:Span)=>(a[0]+a[1])/2;
/**
 * 0.8.53: las cajas de cajón del mueble y qué es cada una de sus piezas. Una caja son dos laterales iguales con su fondo
 * (o, en un grupo propio, con un frente), abierta arriba y metida entre dos paneles más altos del cuerpo; un grupo bajo
 * no necesita verlos. El frente es el panel que la tapa a ella sola; una puerta delante de cajones interiores no lo es.
 * `groups`: los grupos que son un cajón entero.
 */
function drawerParts(placed:Placed[],rootId:string,bodyHeight:number,totalHeight:number):{roles:Map<Context,DrawerRole>;groups:Set<string>}{
 const roles=new Map<Context,DrawerRole>(),groups=new Set<string>(),boxes:DrawerBox[]=[];
 const sides=placed.filter(p=>p.facing==='side'&&p.w<=DRAWER.sideMax&&p.d>=100&&p.h>=DRAWER.sideMin),flat=placed.filter(p=>p.facing==='flat'),fronts=placed.filter(p=>p.facing==='front'&&p.d<=DRAWER.sideMax&&p.h>=DRAWER.sideMin);
 const nested=new Map<string,Placed[]>();for(const p of placed)if(p.c.parent!==rootId)nested.set(p.c.parent,[...(nested.get(p.c.parent)||[]),p]);
 const spanOf=(list:Placed[],axis:'x'|'y'|'z'):Span=>[Math.min(...list.map(p=>p[axis][0])),Math.max(...list.map(p=>p[axis][1]))];
 const low=(group:string)=>{const list=nested.get(group);if(!list||list.length<3)return false;const z=spanOf(list,'z');return z[1]-z[0]<Math.min(totalHeight*.45,DRAWER.tallFront);};
 // Con una tapa o un estante arriba del fondo es un módulo, no un cajón.
 const closed=(box:DrawerBox,bottom?:Placed)=>flat.some(p=>p!==bottom&&p.z[0]>(bottom?bottom.z[1]:middle(box.z))+TOUCH&&p.z[0]<=box.z[1]+TOUCH&&overlap(p.x,box.x)>=(box.x[1]-box.x[0])*.6&&overlap(p.y,box.y)>=40);
 // Panel del cuerpo pegado a ese costado: más alto que la caja y a la distancia de una corredera.
 const flank=(box:DrawerBox,left:boolean,taller=10)=>placed.find(p=>p.facing==='side'&&p!==box.left&&p!==box.right&&p.w<=60&&p.h>=box.z[1]-box.z[0]+taller&&p.z[0]<=box.z[0]+5&&p.z[1]>=box.z[1]-5&&overlap(p.y,box.y)>=(box.y[1]-box.y[0])*.5
  &&(gap=>gap>=-TOUCH&&gap<=DRAWER.runnerGap)(left?box.x[0]-p.x[1]:p.x[0]-box.x[1]));
 function accept(left:Placed,right:Placed,bottom?:Placed){
  if(left===right||left.x[1]>=right.x[0]||Math.abs(left.z[0]-right.z[0])>30||Math.abs(left.z[1]-right.z[1])>30||Math.abs(left.y[1]-right.y[1])>40)return false;
  if(boxes.some(b=>b.left===left||b.right===right))return false;
  const group=left.c.parent===rootId?null:left.c.parent,box:DrawerBox={left,right,x:[left.x[0],right.x[1]],y:spanOf([left,right],'y'),z:spanOf([left,right],'z'),group};
  if(closed(box,bottom))return false;
  const around=[flank(box,true),flank(box,false)];
  // Entre dos columnas de cajones sin divisor, de un lado está la caja vecina en vez del cuerpo.
  const between=around.every(Boolean)||(around.some(Boolean)&&!!flank(box,!around[0],-10));
  if(!(group&&low(group))&&(box.z[1]-box.z[0]>=bodyHeight*.92||!between))return false;
  boxes.push(box);
  // El grupo entero es el cajón si no trae también el cuerpo que lo rodea.
  if(group&&!around.some(p=>p?.c.parent===group))groups.add(group);
  return true;
 }
 for(const bottom of flat.filter(p=>p.w>=100&&p.d>=100)){
  const near=(edge:number)=>sides.filter(s=>s.c.parent===bottom.c.parent&&edge>=s.x[0]-5&&edge<=s.x[1]+5&&bottom.z[0]>=s.z[0]-25&&bottom.z[0]<=s.z[0]+s.h*.35&&overlap(s.y,bottom.y)>=Math.min(s.d,bottom.d)*.6).sort((a,b)=>Math.abs(a.z[0]-bottom.z[0])-Math.abs(b.z[0]-bottom.z[0]))[0];
  const left=near(bottom.x[0]),right=near(bottom.x[1]);
  if(left&&right&&accept(left,right,bottom))roles.set(bottom.c,'Fondo cajón');
 }
 // Sin fondo dibujado: solo en un grupo propio con algún panel paralelo al frente.
 for(const [group,list] of nested){
  const own=sides.filter(s=>s.c.parent===group).sort((a,b)=>middle(a.x)-middle(b.x));
  if(own.length>1&&!boxes.some(b=>b.group===group)&&list.some(p=>fronts.includes(p)))accept(own[0],own[own.length-1]);
 }
 // Un grupo con varias cajas es una cajonera: valen sus piezas una por una.
 for(const group of [...groups])if(boxes.filter(b=>b.group===group).length>1)groups.delete(group);
 for(const box of boxes){
  roles.set(box.left.c,'Lateral cajón');roles.set(box.right.c,'Lateral cajón');
  const w=box.x[1]-box.x[0],h=box.z[1]-box.z[0],[back,face]=box.y;
  const facing=fronts.filter(p=>overlap(p.x,box.x)>=w*.6&&overlap(p.z,box.z)>=Math.min(p.h,h)*.5);
  const own=facing.filter(p=>p.c.parent===box.left.c.parent&&p.x[0]>=box.x[0]-3&&p.x[1]<=box.x[1]+3&&p.h<=h*1.3&&middle(p.y)>=back-30&&middle(p.y)<=face+30);
  const depthOf=(p:Placed)=>(middle(p.y)-back)/((face-back)||1),inner=own.filter(p=>depthOf(p)>.75).sort((a,b)=>b.y[1]-a.y[1]);
  for(const p of own)roles.set(p.c,depthOf(p)<.25?'Trasera cajón':depthOf(p)>.75?'Delantera cajón':'Divisor cajón');
  const served=(p:Placed)=>boxes.filter(b=>overlap(p.x,b.x)>=(b.x[1]-b.x[0])*.6&&overlap(p.z,b.z)>=(b.z[1]-b.z[0])*.6&&b.y[1]<=p.y[0]+5&&b.y[1]>=p.y[0]-200).length;
  const ahead=facing.filter(p=>!own.includes(p)&&p.y[0]>=face-5&&p.y[0]<=face+DRAWER.boxGap&&h/p.h>=1/3&&served(p)===1
   &&(!inner.length||p.y[0]-Math.max(face,inner[0].y[1])<=TOUCH||h/p.h>=.5)).sort((a,b)=>a.y[0]-b.y[0]);
  let front:Placed|undefined=ahead[0];
  // La delantera de la caja puede tapar los cantos de los laterales: el frente es el que está pegado adelante.
  if(front&&ahead[1]&&front.w<=w+6&&Math.abs(ahead[1].y[0]-front.y[1])<=TOUCH){roles.set(front.c,'Delantera cajón');front=ahead[1];}
  front=front||inner[0]||(box.group&&groups.has(box.group)?fronts.filter(p=>p.c.parent===box.group&&middle(p.y)>middle(box.y)&&overlap(p.x,box.x)>=w*.5).sort((a,b)=>b.y[1]-a.y[1])[0]:undefined);
  if(front)roles.set(front.c,'Frente cajón');
 }
 // Grupos bajos sin los dos laterales a la vista: el grupo entero, como antes; el frente es el de más adelante.
 for(const [group,list] of nested){
  if(groups.has(group)||boxes.some(b=>b.group===group)||!low(group))continue;
  const across=list.filter(p=>p.facing==='side'),parallel=list.filter(p=>p.facing==='front'),level=list.filter(p=>p.facing==='flat'),z=spanOf(list,'z'),x=spanOf(list,'x');
  if(!across.length&&!(parallel.length>1&&level.length))continue;
  if(across.length>1&&level.length>1&&level.some(p=>p.z[0]>middle(z)&&p.w>=(x[1]-x[0])*.6))continue;
  groups.add(group);
  const depth=spanOf(across.length?across:list,'y');
  for(const p of parallel){
   const covered=parallel.some(q=>q!==p&&q.y[0]>=p.y[1]-TOUCH&&overlap(q.x,p.x)>=p.w*.5&&overlap(q.z,p.z)>=Math.min(p.h,q.h)*.5),behind=middle(p.y)<middle(depth);
   roles.set(p.c,behind&&(covered||across.length)?'Trasera cajón':covered?'Delantera cajón':'Frente cajón');
  }
 }
 return {roles,groups};
}
/** Hojas corredizas: dos paneles del mismo alto en planos distintos que se pisan en parte del ancho. */
function slidingLeaves(leaves:Placed[],bodyFace:number|null):Set<Context>{
 const found=new Set<Context>();
 // Una puerta de abrir por fuera del cuerpo y un panel fijo adentro también se pisan: las dos hojas van del mismo lado.
 const outside=(p:Placed)=>bodyFace!==null&&middle(p.y)>bodyFace;
 leaves.forEach((a,i)=>leaves.slice(i+1).forEach(b=>{
  const step=Math.max(a.y[0],b.y[0])-Math.min(a.y[1],b.y[1]),cross=overlap(a.x,b.x),tall=Math.max(a.h,b.h),narrow=Math.min(a.w,b.w);
  if(outside(a)!==outside(b)||step>SLIDING.planeGap||!(step>TOUCH||(step>=-1&&tall>=SLIDING.tall)))return;
  if(tall-Math.min(a.h,b.h)>tall*.05||overlap(a.z,b.z)<tall*.9||narrow<Math.max(a.w,b.w)*.5||cross<5||cross>narrow*.5)return;
  found.add(a.c);found.add(b.c);
 }));
 return found;
}
type SidePanel='Puerta'|'Frente cajón'|'Fondo';
/** Luz de una puerta apoyada, hueco hasta el canto que tapa, y brazo mínimo y profundidad máxima de un módulo que abre al costado (mm). */
const APPLIED={luz:.9,gap:5,arm:200,depth:700} as const;
/** Un canto de una placa horizontal que mira al costado. `far`: la otra punta de la placa a esa altura; `empty`: en un piso en L, de qué lado falta el cuarto de adelante. */
type SideEdge={at:number;y:Span;z:Span;far:{left:number;right:number};empty:-1|0|1};
function sideEdges(c:Context,right:Vector3,front:Vector3,up:Vector3):SideEdge[]{
 const vertices=c.p.mesh.vertices.map(v=>{const q=new Vector3(...v).applyMatrix4(c.m);return [q.dot(right),q.dot(front),q.dot(up)];}),planes=new Map<number,{at:number;y:Span;z:Span}>();
 for(const t of c.p.mesh.triangles){
  const [a,b,d]=t.map(i=>vertices[i]);if(Math.abs(a[0]-b[0])>.05||Math.abs(a[0]-d[0])>.05)continue;
  const key=Math.round(a[0]*2),plane=planes.get(key)||{at:a[0],y:[Infinity,-Infinity] as Span,z:[Infinity,-Infinity] as Span};planes.set(key,plane);
  for(const v of [a,b,d]){plane.y=[Math.min(plane.y[0],v[1]),Math.max(plane.y[1],v[1])];plane.z=[Math.min(plane.z[0],v[2]),Math.max(plane.z[1],v[2])];}
 }
 const edges=[...planes.values()].filter(e=>e.y[1]-e.y[0]>=50),x=range(c.box,right),y=range(c.box,front);
 return edges.map(e=>{
  const level=edges.filter(o=>overlap(o.y,e.y)>50).map(o=>o.at),left=Math.min(...level),far=Math.max(...level),long=e.y[1]-e.y[0];
  // Los dos brazos y el cuarto que falta son anchos: una muesca o el encastre de un divisor no hacen un esquinero.
  const inner=y[1]-e.y[1]<=TOUCH&&long>=APPLIED.arm&&y[1]-y[0]-long>=APPLIED.arm&&e.at-x[0]>=APPLIED.arm&&x[1]-e.at>=APPLIED.arm;
  return {...e,far:{left,right:far},empty:!inner?0:e.at-left<1?-1:far-e.at<1?1:0};
 });
}
/**
 * 0.8.58: paneles que miran al costado y no son un lateral ni un divisor: la puerta (o el frente) y el fondo de un módulo que
 * abre hacia ese lado, como el brazo de un esquinero o la punta de una península. Un lateral también tapa los cantos del
 * piso y del techo, pero enteros. La puerta apoyada por fuera deja a la vista una parte (la luz), o cierra el rincón de un
 * piso en L. Un fondo es fino, o es el panel de enfrente de esa puerta. Lo que está parado sobre una placa es del cuerpo.
 */
function sidePanels(sides:Placed[],boards:Context[],right:Vector3,front:Vector3,up:Vector3):Map<Context,SidePanel>{
 const found=new Map<Context,SidePanel>();if(!sides.length)return found;
 const flat=boards.map(c=>({x:range(c.box,right) as Span,y:range(c.box,front) as Span,z:range(c.box,up) as Span,edges:sideEdges(c,right,front,up)})),edges=flat.flatMap(b=>b.edges),lowest=Math.min(...flat.map(b=>b.z[0]));
 const over=(b:typeof flat[number],p:Placed)=>middle(p.x)>b.x[0]&&middle(p.x)<b.x[1]&&middle(p.y)>b.y[0]&&middle(p.y)<b.y[1];
 const loose=sides.filter(p=>!flat.some(b=>Math.abs(b.z[1]-p.z[0])<=1&&over(b,p)));
 const doorName=(p:Placed):SidePanel=>p.d>p.h&&p.h<DRAWER.lowDrawer?'Frente cajón':'Puerta';
 // Tapa ese canto desde afuera: 1 si está a la derecha de la placa, −1 si está a la izquierda, 0 si no lo tapa.
 const covers=(p:Placed,e:SideEdge):-1|0|1=>{
  if(overlap(p.y,e.y)<Math.min(p.d,e.y[1]-e.y[0])*.5||overlap(p.z,e.z)<Math.min(5,(e.z[1]-e.z[0])*.5))return 0;
  const near=(gap:number)=>gap>=-1&&gap<=APPLIED.gap;
  return near(p.x[0]-e.at)&&e.at-e.far.left>50?1:near(e.at-p.x[1])&&e.far.right-e.at>50?-1:0;
 };
 // El panel del otro lado de la placa que cierra una puerta: el fondo de ese módulo.
 const across=(e:SideEdge,side:-1|1,y:Span,tall:number)=>{
  const far=side>0?e.far.left:e.far.right;if(Math.abs(far-e.at)>APPLIED.depth)return [];
  // El más pegado a esa punta: detrás puede estar el lateral del módulo de al lado.
  const away=(q:Placed)=>Math.max(0,q.x[0]-far,far-q.x[1]),near=sides.filter(q=>away(q)<=25&&q.h>=tall*.5&&overlap(q.y,y)>=(y[1]-y[0])*.5).sort((a,b)=>away(a)-away(b)||a.w-b.w);
  return near.filter(q=>Math.abs(middle(q.x)-middle(near[0].x))<=1);
 };
 const backs=new Set<Placed>();
 for(const p of loose)for(const e of edges){
  const side=covers(p,e);if(!side)continue;
  if(e.empty===side||p.z[0]-e.z[0]>=APPLIED.luz||e.z[1]-p.z[1]>=APPLIED.luz){found.set(p.c,doorName(p));across(e,side,p.y,p.h).forEach(q=>backs.add(q));}
  else if(p.w<=THIN_BACK){backs.add(p);across(e,side,p.y,p.h).filter(q=>edges.some(o=>covers(q,o))).forEach(q=>found.set(q.c,doorName(q)));}
 }
 // El fondo del brazo de un esquinero, aunque la puerta no esté dibujada.
 const bodyHeight=Math.max(...sides.map(p=>p.z[1]))-lowest;
 for(const e of edges)if(e.empty&&e.z[0]-lowest<=TOUCH)across(e,e.empty,e.y,bodyHeight).forEach(q=>backs.add(q));
 // Apoyada en la cara de afuera de un lateral, con luz arriba y abajo y sin nada del cuerpo de su lado.
 for(const p of loose)for(const q of sides){
  if(p===q||found.has(p.c))continue;
  const side=Math.abs(p.x[0]-q.x[1])<=APPLIED.gap?1:Math.abs(q.x[0]-p.x[1])<=APPLIED.gap?-1:0,outer=side>0?p.x[1]:p.x[0];
  if(!side||p.z[0]-q.z[0]<APPLIED.luz||q.z[1]-p.z[1]<APPLIED.luz||p.h<q.h*.5||overlap(p.y,q.y)<p.d*.98)continue;
  if(!flat.some(b=>overlap(b.z,p.z)>=-1&&overlap(b.y,p.y)>50&&(side>0?b.x[1]>outer+APPLIED.gap:b.x[0]<outer-APPLIED.gap)))found.set(p.c,doorName(p));
 }
 // Los frentes de la misma columna: el del medio no tapa ningún canto.
 for(const p of loose)if(!found.has(p.c)&&sides.some(q=>found.has(q.c)&&!backs.has(q)&&overlap(p.z,q.z)<=0&&[p.x[0]-q.x[0],p.x[1]-q.x[1],p.y[0]-q.y[0],p.y[1]-q.y[1]].every(n=>Math.abs(n)<=1)))found.set(p.c,doorName(p));
 for(const p of backs)if(!found.has(p.c))found.set(p.c,'Fondo');
 return found;
}
/**
 * Name proposals, one row per set of pieces that will share a name.
 * groupEqual (0.8.26): physically equal pieces (see physicalGroups: measures ±0,5 mm, material, grain, mirror and shape,
 * also across definitions) share a row only when they also get the same classification, carry the same saved correction
 * and the same own name, and `separate` (manual edits of the open dialog, by piece id) does not keep them apart.
 * Guide groups («Agrupar componentes iguales») are never split: their pieces share one name in the guide.
 */
export function nameSuggestions(f:Furniture,orientation:NamingOrientation,includeNamed=false,groupEqual=false,separate:Record<string,string>={}):NameSuggestion[]{
 const mirrored=new Matrix4().fromArray(f.referenceTransform||new Matrix4().toArray()).determinant()<0;
 const up=unit(orientation.upAxis,orientation.upSign||1),front=unit(orientation.frontAxis,orientation.frontSign),right=new Vector3().crossVectors(up,front).normalize().multiplyScalar(mirrored?-1:1);
 const contexts=pieceContexts(f);
 const total=new Box3();contexts.forEach(c=>total.union(c.box));
 const zRange=range(total,up),xRange=range(total,right),yRange=range(total,front),width=xRange[1]-xRange[0],depth=yRange[1]-yRange[0];
 const horizontal=(c:Context)=>Math.abs(c.normal.dot(up))>.95,flat=contexts.filter(c=>!c.irregular&&horizontal(c));
 const inside=(outer:Context,inner:Context)=>[right,front].every(axis=>{const [a,b]=range(outer.box,axis),v=inner.center.dot(axis);return v>=a-TOUCH&&v<=b+TOUCH;});
 // Zócalo: low vertical strips standing on the floor of the box, longer than tall, with
 // a horizontal board seated on them and none below their top (a drawer front at floor
 // level has the piso behind or under it). The bands of the body start above it.
 const plinth=new Set(contexts.filter(c=>{
  if(c.irregular||Math.abs(c.normal.dot(up))>.05)return false;
  const [z0,z1]=range(c.box,up),h=z1-z0;
  return z0-zRange[0]<=TOUCH&&h<=Math.min(PLINTH,(zRange[1]-zRange[0])*.35)&&Math.max(span(c.box,right),span(c.box,front))>h&&flat.every(o=>range(o.box,up)[0]>=z1-TOUCH)&&flat.some(o=>{const seat=range(o.box,up)[0];return seat>=z1-TOUCH&&seat<=z1+SEAT&&inside(o,c);});
 }));
 const plinthTop=plinth.size?Math.max(...[...plinth].map(c=>range(c.box,up)[1])):zRange[0],body=[plinthTop,zRange[1]],bodyHeight=body[1]-body[0];
 const placed=contexts.filter(c=>!c.irregular&&!plinth.has(c)).map((c):Placed=>{
  const [x,y,z]=[right,front,up].map(axis=>range(c.box,axis) as Span),along=(axis:Vector3)=>Math.abs(c.normal.dot(axis))>.95;
  return {c,x,y,z,w:x[1]-x[0],d:y[1]-y[0],h:z[1]-z[0],facing:along(up)?'flat':along(right)?'side':along(front)?'front':null};
 });
 const {roles:drawerRoles,groups:drawerGroups}=drawerParts(placed,f.id,bodyHeight,zRange[1]-zRange[0]);
 const drawer=(context:Context)=>drawerRoles.has(context)||drawerGroups.has(context.parent);
 // Paneles paralelos al frente que no son de un cajón: puertas, hojas corredizas o frentes sin caja dibujada.
 const panels=placed.filter(p=>p.facing==='front'&&!drawer(p.c)&&(middle(p.y)-yRange[0])/(depth||1)>=.15),bodySides=placed.filter(p=>p.facing==='side'&&!drawer(p.c));
 const sliding=slidingLeaves(panels.filter(p=>p.h>=bodyHeight*.45||p.h>=DRAWER.doorHeight),bodySides.length?Math.max(...bodySides.map(p=>p.y[1])):null);
 const lowFront=(p:Placed)=>p.w>p.h&&p.h<DRAWER.lowDrawer;
 // Levels of the body's horizontal boards: the lowest is the piso, the highest the tapa.
 const levels=flat.filter(c=>!plinth.has(c)&&!drawer(c)),lowest=Math.min(...levels.map(c=>range(c.box,up)[0])),highest=Math.max(...levels.map(c=>range(c.box,up)[1]));
 const structural=bodyHeight>100&&new Set(levels.map(c=>Math.round(range(c.box,up)[0]))).size>1;
 /**
  * 0.8.62: listones: tiras angostas que atan el cuerpo. A lo ancho, de un lateral al otro (acostadas o de canto) o contra el
  * fondo para amurar; a lo profundo, pegadas a un lateral para apoyar un estante. Las que llegan a los dos laterales no dejan dudas.
  */
 const rails=new Map<Context,'high'|'review'>();
 for(const p of placed){
  const [long,strip,thick]=p.c.ordered;
  if(drawer(p.c)||!p.facing||strip<RAIL.min||strip>RAIL.max||thick>RAIL.thick||long<strip*2||bodyHeight<strip*3)continue;
  const ends=bodySides.length>1&&[p.x[0],p.x[1]].every((at,i)=>bodySides.some(s=>s!==p&&Math.abs((i?s.x[0]:s.x[1])-at)<=RAIL.end&&overlap(s.z,p.z)>0&&overlap(s.y,p.y)>0));
  if(p.facing==='flat'){if(p.w>p.d&&depth>=strip*2.5)rails.set(p.c,ends?'high':'review');}
  else if(p.facing==='front'){
   if(p.w<p.h||thick<=THIN_BACK)continue;
   const back=(middle(p.y)-yRange[0])/(depth||1)<.15;
   // Frentes de cajón embutidos, uno pegado al otro.
   const stacked=placed.some(q=>q!==p&&q.facing==='front'&&Math.abs(q.x[0]-p.x[0])<=5&&Math.abs(q.x[1]-p.x[1])<=5&&Math.abs(q.y[1]-p.y[1])<=5&&overlap(q.z,p.z)<=0&&overlap(q.z,p.z)>=-10);
   if((ends||back)&&!stacked)rails.set(p.c,ends?'high':'review');
  }
  else if(p.d>p.h&&bodySides.some(s=>s!==p&&s.h>=p.h*2&&(Math.abs(s.x[1]-p.x[0])<=RAIL.end||Math.abs(p.x[1]-s.x[0])<=RAIL.end)&&overlap(s.y,p.y)>=p.d*.9&&overlap(s.z,p.z)>=p.h*.9))rails.set(p.c,'review');
 }
 const sideways=sidePanels(bodySides,contexts.filter(c=>horizontal(c)&&!plinth.has(c)&&!drawer(c)),right,front,up);
 function classify(p:Piece){
  if(!orientation.confirmed||orientation.upAxis===orientation.frontAxis)return {base:'Sin clasificar',confidence:'unclassified' as const,reason:'Falta confirmar vertical y frente del mueble.',position:'Sin frente confirmado'};
  const context=contexts.find(c=>c.p.id===p.id)!,{center,normal,ordered,irregular}=context;
  const pos=(axis:Vector3,r:number[])=>((center.dot(axis)-r[0])/(r[1]-r[0]||1));
  const x=pos(right,xRange),z=pos(up,body),y=pos(front,yRange),position=`${x<.2?'Izquierda':x>.8?'Derecha':'Centro'} · ${z<.2?'abajo':z>.8?'arriba':'intermedio'} · ${y<.2?'atrás':y>.8?'adelante':'interior'}`;
  const result=(base:string,confidence:'high'|'review'|'unclassified',reason:string)=>({base,confidence,reason,position});
  if(plinth.has(context))return result('Zócalo','high','Pieza baja apoyada en el piso con el piso del mueble encima; las franjas del mueble se miden sin el zócalo.');
  const role=drawerRoles.get(context);
  if(role)return result(role,'review',({
   'Frente cajón':'Panel paralelo al frente con la caja del cajón detrás. Confirmar.',
   'Delantera cajón':'Delantera de la caja, detrás del frente del cajón. No lleva herrajes propios.',
   'Trasera cajón':'Panel de atrás de la caja del cajón. No es un frente: no lleva correderas ni tirador.',
   'Divisor cajón':'Panel en el medio de la caja del cajón. Confirmar.',
   'Lateral cajón':'Costado de la caja del cajón, entre los paneles del mueble. Confirmar.',
   'Fondo cajón':'Panel horizontal entre los laterales de la caja del cajón. Confirmar.'} as const)[role]);
  const rail=rails.get(context);
  if(rail)return result('Listón',rail,rail==='high'?'Tira angosta entre los dos laterales: ata el cuerpo (List).':'Tira angosta que ata o apoya; confirmar listón/travesaño (List).');
  // A long piece is a listón even when its section is not thin (40×18): check it before the thin-board filter.
  if(!irregular&&ordered[0]/ordered[1]>8)return result('Listón','review','Pieza alargada; confirmar listón/travesaño/refuerzo (List).');
  if(irregular||ordered[2]/ordered[1]>.2)return result('Sin clasificar','unclassified','Geometría irregular o proporciones ajenas a un tablón fino; revisar sin adivinar su función.');
  const inDrawer=drawer(context);
  if(horizontal(context)){
   if(inDrawer)return result('Fondo cajón','review','Panel horizontal en conjunto anidado bajo; podría ser piso/fondo de cajón. Confirmar con las piezas vecinas.');
   const [z0,z1]=range(context.box,up),bottom=Math.abs(z0-lowest)<=TOUCH,top=Math.abs(z1-highest)<=TOUCH,wide=span(context.box,right)>=width*.6&&span(context.box,front)>=depth*.6;
   if(z<.15||(structural&&bottom&&!top&&z<.35)){
    // Seated on the zócalo, at the bottom of the body or between laterales that reach it.
    const sides=[-1,1].every(s=>contexts.some(c=>c!==context&&Math.abs(c.normal.dot(right))>.95&&(c.center.dot(right)-center.dot(right))*s>0&&range(c.box,up)[0]<=z0+TOUCH&&range(c.box,up)[1]>z1));
    const seated=plinth.size?z0<=plinthTop+SEAT:z0-body[0]<=SEAT+5||sides;
    return bottom&&wide&&seated?result('Piso','high',`Panel horizontal más bajo del mueble, apoyado ${plinth.size?'sobre el zócalo':'en la base o entre laterales'}.`):result('Piso','review','Panel horizontal inferior; confirmar Piso/base y relación con zócalo.');
   }
   if(z>.85||(structural&&top&&!bottom&&z>.65))return top&&wide?result('Tapa','high','Panel horizontal más alto del mueble y del ancho del mueble.'):result('Tapa','review','Panel horizontal superior; confirmar tapa o techo.');
   return result('Estante','review','Panel horizontal intermedio (Est); también puede ser piso de otro módulo. Requiere revisión.');
  }
  if(Math.abs(normal.dot(right))>.95){if(inDrawer)return result('Lateral cajón','review','Panel vertical en conjunto anidado bajo con vecinos; revisar si es lateral de cajón.');
   const applied=sideways.get(context);
   if(applied)return result(applied,'review',applied==='Fondo'?'Panel que mira al costado, en el fondo de un módulo que abre hacia el otro lado: parece fondo. Confirmar.':`Panel que mira al costado, apoyado por fuera sobre el cuerpo: parece ${applied==='Puerta'?'puerta':'frente de cajón'}. Confirmar.`);
   return result(x<.15||x>.85?'Lateral':'Divisor','high',x<.15||x>.85?'Panel vertical extremo (Lat) con frente confirmado; posición referida al mueble.':'Panel vertical interior que divide el ancho, con frente confirmado.');}
  if(Math.abs(normal.dot(front))>.95){
   if(inDrawer)return result('Divisor cajón','review','Panel dentro del grupo del cajón, detrás de su frente. Confirmar.');
   if(y<.15)return ordered[2]<=THIN_BACK&&span(context.box,right)>=width*.5&&span(context.box,up)>=bodyHeight*.4?result('Fondo','high','Panel delgado detrás, opuesto al frente elegido.'):result('Fondo','review','Panel posterior respecto al frente elegido; confirmar Fondo o respaldo.');
   // Con una mesada que sobresale atrás o un módulo menos profundo, el fondo no queda contra el extremo del mueble.
   if(y<.5&&ordered[2]<=THIN_BACK)return result('Fondo','review','Panel delgado en la mitad de atrás; confirmar Fondo o respaldo.');
   const panel=placed.find(item=>item.c===context)!,{w,h}=panel,also='Panel paralelo al frente; puerta, frente de cajón o revestimiento son alternativas.';
   if(sliding.has(context))return result('Puerta corrediza','review','Dos hojas en planos distintos que se pisan: parece puerta corrediza, sin bisagras. Confirmar.');
   if(panel.z[0]-zRange[0]>DRAWER.reach)return result('Puerta','review',`${also} Está demasiado alto para un cajón: parece puerta.`);
   if((h>=DRAWER.doorHeight&&h>=w)||h>=DRAWER.tallFront)return result('Puerta','review',`${also} Es alto y sin caja de cajón detrás: parece puerta.`);
   if(h<=bodyHeight*.45)return result('Frente cajón','review',`${also} Es bajo, pero no se ve la caja del cajón detrás.`);
   const column=panels.filter(p=>Math.abs(p.x[0]-panel.x[0])<=5&&Math.abs(p.x[1]-panel.x[1])<=5&&Math.abs(p.y[1]-panel.y[1])<=5&&lowFront(p));
   if(lowFront(panel)&&column.length>1)return result('Frente cajón','review',`${also} Frentes bajos en columna, sin la caja del cajón a la vista.`);
   return result('Puerta','review',`${also} Ocupa casi todo el alto y no se ve una caja de cajón detrás.`);
  }
  return result('Sin clasificar','unclassified','Pieza oblicua respecto a los ejes elegidos; no hay clasificación confiable.');
 }
 const reviewed=(p:Piece)=>f.naming?.reviews?.find(r=>r.id===p.id),source=(p:Piece)=>p.metadata?.originalName??f.naming?.bases.find(b=>b.id===p.id)?.base??p.name;
 const unnamed=(p:Piece)=>!reviewed(p)&&(source(p)===''||generic.test(source(p)));
 const classes=new Map(f.pieces.map(p=>[p.id,classify(p)]));
 const pieceKey=(p:Piece)=>JSON.stringify([classes.get(p.id)!.base,reviewed(p)?.base??'',unnamed(p)?'':source(p),separate[p.id]??'']);
 const units=groupedPieces(f),rows=(groupEqual?physicalGroups(f,units):units.map(unit=>[unit])).flatMap(group=>{
  const parts=new Map<string,Piece[]>();
  for(const unit of group){const keys=new Set(unit.map(pieceKey)),key=keys.size===1?[...keys][0]:`unidad:${unit[0].id}`;parts.set(key,[...(parts.get(key)||[]),...unit]);}
  return [...parts.values()];
 });
 // 0.8.53: una corrección que cambia la función (una trasera que pasa a «Fondo cajón») vale solo para piezas con la misma
 // función propuesta, las mismas medidas y en el mismo plano; una abreviatura del mismo nombre sigue valiendo para todas.
 const synonyms:Record<string,RegExp>={Lateral:/^Lat$/i,Estante:/^Est$/i,Listón:/^List$/i,Zócalo:/^Zoc(alo)?$/i,'Frente cajón':/^Fte$/i};
 const sameWord=(proposed:string,base:string)=>base.toLocaleLowerCase('es')===proposed.toLocaleLowerCase('es')||!!synonyms[proposed]?.test(base);
 const contextOf=new Map(contexts.map(c=>[c.p.id,c]));
 function alike(id:string,p:Piece){
  const a=contextOf.get(id),b=contextOf.get(p.id)!;
  return !!a&&classes.get(id)!.base===classes.get(p.id)!.base&&a.ordered.every((n,i)=>Math.abs(n-b.ordered[i])<=.5)&&Math.abs(a.normal.dot(b.normal))>.95&&Math.abs(a.center.clone().sub(b.center).dot(b.normal))<=SEAT;
 }
 // Hasta 0.8.52 a una trasera de cajón o a una puerta de torre se le proponía otra cosa: lo que se corrigió en esa pieza vale igual.
 const reclassified=new Set(['Frente cajón','Puerta','Fondo','Lateral','Divisor','Estante','Piso']);
 const renewed=(r:{id:string;proposed:string;base:string})=>r.base!==r.proposed&&reclassified.has(r.proposed)&&(contextOf.has(r.id)&&(drawerRoles.has(contextOf.get(r.id)!)||['Puerta','Puerta corrediza'].includes(classes.get(r.id)!.base)));
 const rank={high:0,review:1,unclassified:2} as const;
 return rows.filter(group=>includeNamed||group.some(unnamed)).map(group=>{
  const proposals=group.map(p=>classes.get(p.id)!),same=proposals.every(p=>p.base===proposals[0].base),worst=proposals.reduce((a,b)=>rank[b.confidence]>rank[a.confidence]?b:a);
  const proposal:NameSuggestion={ids:group.map(p=>p.id),code:group[0].code,previous:group[0].name,base:same?proposals[0].base:'Panel',confidence:same?worst.confidence:'review',reason:same?worst.reason:'Piezas con ID compartido en la guía y funciones distintas: comparten nombre mientras «Agrupar componentes iguales» esté activo en la guía. Desactivalo para nombrarlas por separado.',position:[...new Set(proposals.map(p=>p.position))].join(' / ')};
  proposal.proposed=proposal.base;
  const source=group.map(p=>p.metadata?.definitionName||p.name).join(' ');
  const vocabulary=[{pattern:/\bLat\b/i,base:'Lat',roles:['Lateral']},{pattern:/\bPiso\b/i,base:'Piso',roles:['Piso']},{pattern:/\bList\b/i,base:'List',roles:['Listón']},{pattern:/\bFondo\b/i,base:'Fondo',roles:['Fondo']},{pattern:/\bEst\b/i,base:'Est',roles:['Estante']},{pattern:/\bPuerta\b/i,base:'Puerta',roles:['Puerta']},{pattern:/\bDel\s+Caj\b/i,base:'Del Caj',roles:['Frente cajón','Delantera cajón']},{pattern:/\bFte\b/i,base:'Fte',roles:['Frente cajón']},{pattern:/(?<![\p{L}\p{N}])Z[oó]calo(?![\p{L}\p{N}])/iu,base:'Zócalo',roles:['Zócalo']}].find(v=>v.pattern.test(source)&&!(v.base==='Puerta'&&proposal.base==='Puerta corrediza'));
  if(orientation.confirmed&&vocabulary){if(vocabulary.roles.includes(proposal.base)){proposal.base=vocabulary.base;proposal.reason+=' Se conserva abreviatura observada del taller: '+vocabulary.base+'.';}else{proposal.confidence='review';proposal.reason+=' Abreviatura observada '+vocabulary.base+' sin coincidencia geométrica suficiente; no se impone como función.';}}
  if(/\b(PT|Banq|Ranu)\b/i.test(source)){proposal.confidence=orientation.confirmed?'review':'unclassified';proposal.reason+=' PT/Banq/Ranu son abreviaturas ambiguas del taller; no se expanden automáticamente.';}
  const own=(f.naming?.reviews||[]).filter(r=>group.some(p=>p.id===r.id)&&(r.proposed===proposal.proposed||renewed(r)));
  // Position-specific edits belong to their physical piece. Only known generic
  // workshop vocabulary can be proposed for a different instance.
  const portable=/^(Lat|Lateral|Divisor|Piso|Tapa|Est|Estante|Fondo|List|Listón|Puerta|Puerta corrediza|Fte|Frente|Del Caj|Frente cajón|Lateral cajón|Fondo cajón|Trasera cajón|Delantera cajón|Zócalo|Zocalo|Zoc)$/iu;
  const learned=proposal.confidence==='unclassified'?[]:(f.naming?.reviews||[]).filter(r=>r.proposed===proposal.proposed&&portable.test(r.base)&&(sameWord(proposal.proposed!,r.base)||group.every(p=>alike(r.id,p))));
  const corrections=[...new Set((own.length?own:learned).map(r=>r.base))];
  if(orientation.confirmed&&corrections.length===1){proposal.base=corrections[0];proposal.confidence='review';proposal.reason+=' Vocabulario corregido anteriormente en este mueble; revisar antes de aplicar.';}
  return proposal;
 });
}
