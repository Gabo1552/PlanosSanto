// Herrajes en 3D (0.8.37): dónde va cada bisagra (codo 0) y cada corredera en el mueble armado. Lógica pura sobre
// los muebles generados (mismas cotas totales que el A4: alto, ancho a la derecha mirando el frente y profundidad
// hacia afuera) y las filas de Piezas que ya suman herrajes (hardwareModel.ts). Ruby solo construye lo que esto
// calcula, en un grupo propio fuera de los muebles.
import {Matrix4,Vector3} from 'three';
import {bounds,plainMm,type Furniture} from '../../lib/model';
import {furnitureEnvelope,type Envelope} from '../../lib/scene';
import type {CutlistPiece} from './cutlistModel';
import {DRAWER_BOX,HARDWARE_RULES,computeHardware,doorOf,hingeCount,setupOf,unionRanges,type HardwareRoles,type HardwareSetup,type HardwareSetups,type PistonSides,type RunnerType} from './hardwareModel';

/** Bisagra codo 0 (puerta que tapa el lateral entero): cazoleta Ø35 a `cupCenterFromEdgeMm` del canto y la primera
 * y la última a `endMarginMm` de las puntas (criterio del taller, 0.8.61); en puertas chicas se acercan hasta `endMarginMinMm`. Corredera: `aboveFrontBottomMm` sobre el borde inferior del frente. */
export const PLACEMENT_RULES={cupCenterFromEdgeMm:22,endMarginMm:110,endMarginMinMm:65,runnerAboveFrontBottomMm:30,runnerHeightMm:35,runnerThicknessMm:12.5,sidePanelMaxMm:40,hingeReachMm:10,hingeSetbackMm:30,
  /** 0.8.61: diámetro de la cazoleta y distancia del frente del lateral al centro de la base (las del taller). */
  cupDiameterMm:35,baseFromFrontMm:37,
  /** Lo más cerca de una punta de la puerta y de otra bisagra que se puede poner una. */
  hingeEndMm:30,hingeApartMm:60} as const;
/** 0.8.65: correderas y pistones, iguales a RUNNER_TYPES y PISTON de hardware_plan.rb. `above`: altura del borde de abajo de la
 * corredera sobre el canto de abajo del frente. Pistón: desde el canto de arriba de la puerta, en el lateral y en la puerta. */
export const RUNNER_TYPES:Record<RunnerType,{above:number;height:number;thickness:number}>={telescopic:{above:30,height:35,thickness:12.5},hidden:{above:10,height:30,thickness:45}};
export const PISTON={side:250,door:90,sideBack:45,doorBack:10,inset:12,apart:100,longest:600,edge:20} as const;

export type HingeSide='left'|'right';
/** `matrix`: local → mundo, column-major, mm (como el paquete de obra). Bisagra: origen en el canto de la bisagra,
 * cara interior de la puerta, a la altura de la bisagra; x hacia adentro de la puerta, y hacia el interior del
 * mueble. Corredera: origen en la cara del lateral (más medio espesor de corredera), frente del cuerpo y borde
 * inferior; x hacia el fondo, z arriba. */
export type HardwarePlacement={pieceId:string;kind:'hinge'|'runner'|'piston';side:HingeSide|'top';lengthMm:number|null;matrix:number[];
  /** 0.8.61: solo bisagras: altura desde el canto de abajo de la puerta. Queda en lo dibujado para avisar si después cambia. */
  heightMm?:number;
  /** 0.8.65: corredera oculta. `spec`: con qué se dibujó, para avisar si después cambia. */
  type?:'hidden';spec?:string};
/** 0.8.61: dónde va la base de una bisagra: la pieza que la lleva, la cara que se agujerea (hacia dónde mira, con el mueble de
 * frente), la altura desde el canto de abajo de esa pieza y la distancia desde su frente. */
export type HingeBase={panelId:string;face:HingeSide;height:number;front:number;panelWidth:number;panelHeight:number;across:number};
/** `heights`: del canto de abajo de la puerta al centro de cada bisagra, como se guardaron (al editar pueden no estar en orden);
 * `automatic`: las que calcula la extensión; `custom`: se usan las escritas. `bases`: una por altura, o nada si ahí no hay lateral. */
export type DoorHinges={pieceId:string;name:string;code:string;suggested:HingeSide;side:HingeSide;hinges:number;
  /** `leftMm` y `bottomMm`: de la izquierda y de la base del mueble a la puerta: distinguen las que comparten código. */
  leftMm:number;bottomMm:number;widthMm:number;heightMm:number;heights:number[];automatic:number[];custom:boolean;bases:(HingeBase|undefined)[];issues:string[];
  /** 0.8.62: las piezas que forman la puerta, si son varias. */parts?:string[]};
/** 0.8.65: la corredera de un cajón (`height`, desde el canto de abajo del frente; `limits`, entre cuánto y cuánto puede ir) y una
 * puerta que abre hacia arriba (`at`, las puntas del pistón desde el canto de arriba; null si no entra). */
export type DrawerRunner={pieceId:string;name:string;code:string;type:RunnerType;lengthMm:number|null;height:number;automatic:number;custom:boolean;frontMm:number;limits:[number,number]};
export type LiftDoor={pieceId:string;name:string;code:string;hinges:number;pistons:PistonSides;at:[number,number]|null;custom:boolean;heightMm:number;parts?:string[]};
export type FurniturePlan={furnitureId:string;furnitureName:string;placements:HardwarePlacement[];doors:DoorHinges[];drawers:DrawerRunner[];lifts:LiftDoor[];notes:string[]};

type Range=[number,number];
type Ranges={alto:Range;ancho:Range;profundidad:Range};
const AXES=['alto','ancho','profundidad'] as const;

function ranges(envelope:Envelope,f:Furniture,id:string):Ranges|null{
  const piece=f.pieces.find(p=>p.id===id);
  if(!piece)return null;
  const box=bounds(piece.mesh),matrix=new Matrix4().fromArray(piece.transform);
  const result={alto:[Infinity,-Infinity],ancho:[Infinity,-Infinity],profundidad:[Infinity,-Infinity]} as Ranges;
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
    const point=new Vector3(x,y,z).applyMatrix4(matrix);
    for(const axis of AXES){const d=point.dot(envelope.axes[axis]);result[axis][0]=Math.min(result[axis][0],d);result[axis][1]=Math.max(result[axis][1],d);}
  }
  return result;
}
const round=(value:number,digits:number)=>{const factor=10**digits,result=Math.round(value*factor)/factor;return Object.is(result,-0)?0:result;};
/** Punto del mundo con coordenadas en los ejes del mueble (ortonormales). */
function point(envelope:Envelope,alto:number,ancho:number,profundidad:number){
  const {axes}=envelope;
  return new Vector3().addScaledVector(axes.alto,alto).addScaledVector(axes.ancho,ancho).addScaledVector(axes.profundidad,profundidad);
}
function matrix(x:Vector3,y:Vector3,z:Vector3,origin:Vector3):number[]{
  return new Matrix4().makeBasis(x,y,z).setPosition(origin).toArray().map((value,index)=>round(value,index>=12&&index<=14?2:6));
}
/** Alturas de las bisagras: la primera y la última a 100 mm de las puntas (menos en puertas muy bajas), el resto parejo. */
export function hingeHeights(bottom:number,top:number,count:number):number[]{
  // En una puerta muy baja, menos todavía: que entre las dos queden `hingeApartMm`.
  const door=top-bottom,{endMarginMm:most,endMarginMinMm:least,hingeApartMm:apart}=PLACEMENT_RULES;
  const margin=Math.min(most,Math.max(door/4,Math.min(least,(door-apart)/2))),span=door-2*margin;
  return Array.from({length:count},(_,i)=>bottom+margin+(count>1?span*i/(count-1):span/2));
}

const spec=(...parts:(string|number)[])=>parts.map(part=>typeof part==='number'?String(round(part,1)).replace('.',','):part).join(' ');
export const pistonFits=([side,door]:readonly number[],doorMm:number)=>door>=PISTON.edge&&side<=doorMm-PISTON.edge&&side-door>=PISTON.apart&&side-door<=PISTON.longest;
/** Las puntas del pistón si nadie las cambió; null si la puerta es muy baja. */
export function pistonAt(doorMm:number):[number,number]|null{
  const side=Math.min(PISTON.side,doorMm-40),door=Math.max(side-160,40);return side-door>=PISTON.apart?[side,door]:null;
}
export const runnerLimits=(frontMm:number,type:RunnerType):[number,number]=>[0,round(Math.max(frontMm-RUNNER_TYPES[type].height,0),1)];
/** Entre qué alturas se puede poner una bisagra en una puerta de ese alto. */
export const hingeLimits=(doorMm:number):[number,number]=>{const end=Math.min(PLACEMENT_RULES.hingeEndMm,doorMm/4);return [round(end,1),round(doorMm-end,1)];};
/** Lo escrito como altura: hasta un decimal, con coma o punto; null si no vale para esa puerta. */
export function hingeHeightValue(value:string,doorMm:number):number|null{
  const text=value.trim().replace(',','.'),number=/^\d+(\.\d+)?$/.test(text)?Math.round(Number(text)*10)/10:NaN,[min,max]=hingeLimits(doorMm);
  return number>=min&&number<=max?number:null;
}
export const sortedHeights=(heights:readonly number[])=>[...heights].sort((a,b)=>a-b);
const written=(value:number)=>String(value).replace('.',',');
/** Dónde está una puerta que comparte código con `twins`: la altura se dice solo si hay otra justo arriba o abajo. */
export const doorPosition=(door:DoorHinges,twins:readonly DoorHinges[])=>`a ${plainMm(door.leftMm)} de la izquierda${twins.some(d=>d.pieceId!==door.pieceId&&Math.abs(d.leftMm-door.leftMm)<.5)?` y ${plainMm(door.bottomMm)} de la base`:''}`;

/**
 * Herrajes de un mueble: `rows`, sus filas de Piezas; `sides`, el lado de las bisagras elegido por puerta (si no,
 * el sugerido: del lado del costado más cercano del mueble o, si ahí no hay un lateral o divisor detrás del canto y del
 * otro sí, 0.8.55, del otro). Lo guardado en `f.hingeHoles` (0.8.61: lado y alturas) manda. Sin frente confirmado o sin geometría, no hay nada que colocar.
 */
export function planFurniture(f:Furniture,rows:CutlistPiece[],sides:Record<string,HingeSide>={},roles:HardwareRoles={},nameOf?:(id:string)=>string,setups:HardwareSetups={}):FurniturePlan{
  const plan:FurniturePlan={furnitureId:f.id,furnitureName:rows[0]?.furnitureName||f.name,placements:[],doors:[],drawers:[],lifts:[],notes:[]};
  const envelope=furnitureEnvelope(f);
  if(!envelope)return plan;
  const {axes}=envelope,middle=(envelope.min.ancho+envelope.max.ancho)/2;
  const {lines}=computeHardware({pieces:rows},[f],[],roles,setups);
  // Piezas físicas con bisagras y con correderas (por nombre o elegidas en Piezas), con su fila del listado.
  const doors=new Map<string,{row:CutlistPiece;parts?:string[]}>(),drawers=new Map<string,{row:CutlistPiece;length:number|null}>();
  for(const line of lines){
    if(line.kind==='hinge')line.sources.forEach(source=>source.ids.forEach(id=>doors.set(id,{row:source.piece,parts:source.parts?.[id]})));
    if(line.kind==='runner')line.sources.forEach(source=>source.ids.forEach(id=>drawers.set(id,{row:source.piece,length:line.lengthMm})));
  }
  // Laterales y divisores del cuerpo: piezas finas en el ancho, de alto y profundidad de tablero. Las piezas de la caja
  // del cajón («Lateral cajón», «Del Caj») quedan afuera: la corredera va entre el cuerpo y la caja.
  const names=new Map(rows.flatMap(row=>row.ids.map(id=>[id,row.name] as const)));
  const panels=f.pieces.filter(p=>!DRAWER_BOX.test(names.get(p.id)||p.name)).map(p=>({id:p.id,r:ranges(envelope,f,p.id)!})).filter(({r})=>r.ancho[1]-r.ancho[0]<=PLACEMENT_RULES.sidePanelMaxMm&&r.alto[1]-r.alto[0]>100&&r.profundidad[1]-r.profundidad[0]>100);
  /** Hay dónde atornillar la bisagra: un lateral o divisor que llega hasta la puerta, a la altura de su canto. */
  const holds=(door:Record<typeof AXES[number],number[]>,edge:number)=>panels.some(({r:p})=>p.ancho[0]<=edge+PLACEMENT_RULES.hingeReachMm&&p.ancho[1]>=edge-PLACEMENT_RULES.hingeReachMm
    &&p.profundidad[1]>=door.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm&&p.profundidad[0]<door.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm
    &&Math.min(p.alto[1],door.alto[1])-Math.max(p.alto[0],door.alto[0])>=(door.alto[1]-door.alto[0])/2);
  const called=(id:string)=>nameOf?.(id)||names.get(id)||f.pieces.find(p=>p.id===id)?.name||id;
  const doorPieces=new Set([...doors].flatMap(([id,{parts}])=>parts||[id])),others=doors.size?f.pieces.filter(p=>!doorPieces.has(p.id)).map(p=>({id:p.id,r:ranges(envelope,f,p.id)!})):[];
  /** 0.8.61: el lateral o divisor donde se atornilla la base de una bisagra a esa altura: el que está detrás del canto o, si lleva otro pegado del lado de adentro, ese. */
  const baseAt=(door:Record<typeof AXES[number],number[]>,side:HingeSide,height:number):{id:string;r:Ranges}|undefined=>{
    const left=side==='left',edge=left?door.ancho[0]:door.ancho[1],inner=(r:Ranges)=>left?r.ancho[1]:-r.ancho[0];
    const there=panels.filter(({r:p})=>p.alto[0]<=height-20&&p.alto[1]>=height+20&&p.profundidad[1]>=door.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm&&p.profundidad[0]<door.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm);
    let found=there.filter(({r:p})=>p.ancho[0]<=edge+PLACEMENT_RULES.hingeReachMm&&p.ancho[1]>=edge-PLACEMENT_RULES.hingeReachMm).sort((a,b)=>inner(b.r)-inner(a.r))[0];
    for(let next=found;next;){found=next;next=there.filter(({r:p})=>Math.abs((left?p.ancho[0]:-p.ancho[1])-inner(found!.r))<=1&&inner(p)>inner(found!.r)+1)[0];}
    return found;
  };
  const codeOf=(row:CutlistPiece,id:string)=>row.idCodes?.[row.ids.indexOf(id)]||(row.ids.length===1?row.code:'');
  /** 0.8.65: una rebatible: las bisagras en el canto de arriba, según el ancho, y los pistones contra los laterales (`lift` en Ruby). */
  function placeLift(id:string,row:CutlistPiece,r:NonNullable<ReturnType<typeof unionRanges>>,setup:HardwareSetup,parts?:string[]){
    const [bottom,top]=r.alto,inner=r.profundidad[0],doorMm=top-bottom,center=(r.ancho[0]+r.ancho[1])/2,wide=r.ancho[1]-r.ancho[0];
    const name=parts?doorOf(parts):row.name,custom=!!setup.pistonAt&&pistonFits(setup.pistonAt,doorMm),at=custom?setup.pistonAt!:pistonAt(doorMm),pistons=setup.pistons||'both',count=hingeCount(wide);
    plan.lifts.push({pieceId:id,name,code:codeOf(row,id),hinges:count,pistons,at,custom,heightMm:round(doorMm,1),...(parts?{parts}:{})});
    if(!at){plan.notes.push(`${name} (${plan.furnitureName}): mide ${plainMm(round(doorMm,1))} mm de alto y no entra un pistón.`);return;}
    const height=top-at[0],near=panels.filter(({id:other,r:p})=>!(parts||[id]).includes(other)&&p.alto[0]<=height&&p.alto[1]>=height&&p.profundidad[1]>=inner-PLACEMENT_RULES.hingeSetbackMm&&p.profundidad[0]<inner-PISTON.sideBack).map(p=>p.r);
    const lefts=near.map(p=>p.ancho[1]).filter(face=>face<=center&&Math.abs(face-r.ancho[0])<=HARDWARE_RULES.boxGapMm),rights=near.map(p=>p.ancho[0]).filter(face=>face>=center&&Math.abs(face-r.ancho[1])<=HARDWARE_RULES.boxGapMm);
    // Con un solo pistón alcanza con el lateral de su lado.
    const sides=pistons==='both'?['left','right'] as const:[pistons];
    if(sides.some(side=>!(side==='left'?lefts:rights).length)){plan.notes.push(`${name} (${plan.furnitureName}): ${pistons==='both'?'no hay laterales a los dos costados donde atornillar los pistones; no se colocan':`no hay un lateral a la ${pistons==='left'?'izquierda':'derecha'} donde atornillar el pistón; no se coloca`}.`);return;}
    const x=axes.alto.clone().negate(),y=axes.profundidad.clone().negate();
    for(const w of hingeHeights(0,wide,count))plan.placements.push({pieceId:id,kind:'hinge',side:'top',lengthMm:null,matrix:matrix(x,y,axes.ancho,point(envelope!,top,r.ancho[0]+w,inner))});
    const rise=at[0]-at[1],out=PISTON.sideBack-PISTON.doorBack,length=Math.hypot(rise,out),dir=axes.alto.clone().multiplyScalar(rise).addScaledVector(axes.profundidad,out).divideScalar(length);
    for(const side of sides)
      plan.placements.push({pieceId:id,kind:'piston',side,lengthMm:Math.round(length),matrix:matrix(dir,axes.ancho,dir.clone().cross(axes.ancho),point(envelope!,height,side==='left'?Math.max(...lefts)+PISTON.inset:Math.min(...rights)-PISTON.inset,inner-PISTON.sideBack)),spec:spec(pistons,...at)});
  }
  for(const [id,{row,parts}] of doors){
    const index=row.ids.indexOf(id);
    // 0.8.53: una puerta de varias piezas se mide entera.
    const r=unionRanges((parts||[id]).map(part=>ranges(envelope,f,part)));
    if(!r)continue;
    const setup=setupOf(setups,id,parts);
    if(setup.lift){placeLift(id,row,r,setup,parts);continue;}
    const guide=f.hingeHoles?.find(h=>h.pieceId===id)||f.hingeHoles?.find(h=>parts?.includes(h.pieceId));
    // 0.8.65: las alturas escritas con la herramienta mandan sobre las de la guía mientras sirvan para esta puerta.
    const fitting=(heights?:readonly number[])=>{const door=r.alto[1]-r.alto[0],[from,to]=hingeLimits(door);return !!heights&&(!heights.length||heights.length===hingeCount(door)&&heights.every(h=>h>=from&&h<=to));};
    const own=fitting(setup.heights)?{side:guide?.side,heights:setup.heights!.length?setup.heights:undefined}:guide;
    const center=(r.ancho[0]+r.ancho[1])/2,nearest:HingeSide=center>middle+1?'right':'left',other:HingeSide=nearest==='left'?'right':'left',edgeOf={left:r.ancho[0],right:r.ancho[1]};
    const suggested=!holds(r,edgeOf[nearest])&&holds(r,edgeOf[other])?other:nearest,side=own?.side||sides[id]||suggested;
    const doorMm=r.alto[1]-r.alto[0],[low,high]=hingeLimits(doorMm);
    const count=hingeCount(r.alto[1]-r.alto[0]),code=row.idCodes?.[index]||(row.ids.length===1?row.code:'');
    const exact=hingeHeights(0,doorMm,count),automatic=exact.map(h=>round(h,1));
    // Lo escrito vale mientras la puerta lleve esa cantidad de bisagras y entren todas; si no, vuelven las automáticas y se avisa.
    const custom=!!own?.heights&&own.heights.length===count&&own.heights.every(h=>h>=low&&h<=high),heights=custom?[...own!.heights!]:automatic;
    const face:HingeSide=side==='left'?'right':'left',bases=heights.map((h):HingeBase|undefined=>{
      const base=baseAt(r,side,r.alto[0]+h);if(!base)return undefined;
      const {r:p}=base,recess=p.profundidad[1]-r.profundidad[0];
      // Una puerta metida entre los laterales corre la base lo que la puerta entra.
      return {panelId:base.id,face,height:round(r.alto[0]+h-p.alto[0],1),front:round(PLACEMENT_RULES.baseFromFrontMm+(recess>=1?recess:0),1),panelWidth:round(p.profundidad[1]-p.profundidad[0],1),panelHeight:round(p.alto[1]-p.alto[0],1),across:p.ancho[0]};
    });
    const issues:string[]=[],at=(list:number[])=>sortedHeights(list).map(written).join(', ').replace(/, ([^,]*)$/,' y $1');
    if(own?.heights&&!custom)issues.push('cambió la puerta y las alturas escritas ya no sirven; se usan las automáticas');
    const loose=heights.filter((_,i)=>!bases[i]);
    if(loose.length)issues.push(loose.length===heights.length?'no encontré el lateral donde van las bases':`a ${at(loose)} mm no hay lateral donde atornillar la base`);
    const hit=new Map<string,number[]>();
    heights.forEach((h,i)=>{
      const base=bases[i],p=base&&panels.find(panel=>panel.id===base.panelId)!.r;if(!p)return;
      const height=r.alto[0]+h,from=side==='left'?p.ancho[1]:p.ancho[0]-40,back=r.profundidad[0];
      // Lo que ocupan la base y el brazo dentro del mueble: un estante o un travesaño ahí no deja atornillar.
      for(const {id:other,r:o} of others)if(other!==base!.panelId&&Math.min(o.alto[1],height+25)-Math.max(o.alto[0],height-25)>1&&Math.min(o.ancho[1],from+40)-Math.max(o.ancho[0],from)>1&&Math.min(o.profundidad[1],back-5)-Math.max(o.profundidad[0],back-60)>1){const name=called(other);hit.set(name,[...new Set([...(hit.get(name)||[]),h])]);}
    });
    for(const [name,list] of hit)issues.push(`${list.length===1?`la bisagra a ${at(list)} mm choca`:`las bisagras a ${at(list)} mm chocan`} con ${name}`);
    if(sortedHeights(heights).some((h,i,all)=>i>0&&h-all[i-1]<PLACEMENT_RULES.hingeApartMm))issues.push(`hay dos bisagras a menos de ${PLACEMENT_RULES.hingeApartMm} mm una de otra`);
    plan.doors.push({pieceId:id,name:parts?doorOf(parts):row.name,code,suggested,side,hinges:count,leftMm:round(r.ancho[0]-envelope.min.ancho,1),bottomMm:round(r.alto[0]-envelope.min.alto,1),widthMm:round(r.ancho[1]-r.ancho[0],1),heightMm:round(doorMm,1),heights,automatic,custom,bases,issues,...(parts?{parts}:{})});
    // Codo 0: la bisagra queda en el canto del lado elegido. Ejes derechos en los dos lados (la bisagra es simétrica en z).
    const left=side==='left',edge=left?r.ancho[0]:r.ancho[1];
    const x=axes.ancho.clone().multiplyScalar(left?1:-1),y=axes.profundidad.clone().negate(),z=axes.alto.clone().multiplyScalar(left?1:-1);
    for(const [i,height] of (custom?sortedHeights(heights):exact).entries())
      plan.placements.push({pieceId:id,kind:'hinge',side,lengthMm:null,matrix:matrix(x,y,z,point(envelope,r.alto[0]+height,edge,r.profundidad[0])),heightMm:custom?height:automatic[i]});
  }
  for(const [id,{row,length}] of drawers){
    const r=ranges(envelope,f,id);
    if(!r)continue;
    // 0.8.65: telescópica al costado de la caja u oculta debajo, y la altura escrita si entra en el frente.
    const setup=setups[id]||{},type=setup.runner||'telescopic',rule=RUNNER_TYPES[type],limits=runnerLimits(r.alto[1]-r.alto[0],type);
    const custom=setup.height!=null&&setup.height>=limits[0]&&setup.height<=limits[1],automatic=Math.min(rule.above,limits[1]),above=custom?setup.height!:automatic;
    plan.drawers.push({pieceId:id,name:row.name,code:codeOf(row,id),type,lengthMm:length,height:above,automatic,custom,frontMm:r.alto[1]-r.alto[0],limits});
    if(length==null)continue;
    const inner=r.profundidad[0],center=(r.ancho[0]+r.ancho[1])/2;
    const bottom=Math.max(r.alto[0],Math.min(r.alto[0]+PLACEMENT_RULES.runnerAboveFrontBottomMm,r.alto[1]-PLACEMENT_RULES.runnerHeightMm));
    // Paneles detrás del frente que cubren la altura de la corredera.
    const behind=panels.filter(({id:other,r:p})=>other!==id&&p.profundidad[1]<=inner+2&&p.profundidad[1]>=inner-100&&p.alto[0]<=bottom&&p.alto[1]>=bottom+PLACEMENT_RULES.runnerHeightMm);
    // 0.8.63: los costados de una caja armada en el mismo grupo que su frente, aunque no se llamen «caj», no son los
    // laterales: esos quedan afuera, a la distancia de una corredera (runner_faces en hardware_plan.rb).
    const group=id.slice(0,id.lastIndexOf('/')+1),pick=(list:typeof behind):[Ranges,Ranges]|null=>{
      const lefts=list.filter(({r:p})=>p.ancho[1]<=center).sort((a,b)=>b.r.ancho[1]-a.r.ancho[1]),rights=list.filter(({r:p})=>p.ancho[0]>=center).sort((a,b)=>a.r.ancho[0]-b.r.ancho[0]);
      return lefts[0]&&rights[0]?[lefts[0].r,rights[0].r]:null;
    };
    const own=pick(behind.filter(p=>p.id.startsWith(group))),out=pick(behind.filter(p=>!p.id.startsWith(group))),air=(gap:number)=>gap>=4&&gap<=50;
    const faces=own&&out&&air(own[0].ancho[0]-out[0].ancho[1])&&air(out[1].ancho[0]-own[1].ancho[1])?out:pick(behind);
    if(!faces){plan.notes.push(`${row.name} (${plan.furnitureName}): no encontré los laterales a los costados del cajón; sus correderas no se colocan.`);continue;}
    const half=rule.thickness/2,x=axes.profundidad.clone().negate(),y=axes.ancho.clone().negate(),z=axes.alto.clone();
    for(const [side,face] of [['left',faces[0].ancho[1]+half],['right',faces[1].ancho[0]-half]] as const)
      plan.placements.push({pieceId:id,kind:'runner',side,lengthMm:length,matrix:matrix(x,y,z,point(envelope,r.alto[0]+above,face,inner)),...(type==='hidden'?{type}:{}),spec:spec(type,above)});
  }
  plan.notes=[...new Set(plan.notes)];
  return plan;
}
