// Herrajes en 3D (0.8.37): dónde va cada bisagra (0.8.66: codo 0, 9 o 18) y cada corredera en el mueble armado. Lógica pura sobre
// los muebles generados (mismas cotas totales que el A4: alto, ancho a la derecha mirando el frente y profundidad
// hacia afuera) y las filas de Piezas que ya suman herrajes (hardwareModel.ts). Ruby solo construye lo que esto
// calcula, en un grupo propio fuera de los muebles.
import {Matrix4,Vector3} from 'three';
import {bounds,plainMm,type Furniture} from '../../lib/model';
import {furnitureEnvelope,type Envelope} from '../../lib/scene';
import type {CutlistPiece} from './cutlistModel';
import {MIDDLE_LEAF,handleHoles,handleLimits,handleSpot,hangs,lockLimits,lockSpot,type HandleChoice,type HandleColor,type HandlePlace,type HandleSpot,type Leaf,type LeafKind} from './handles';
import {HARDWARE_RULES,bodyPanels,bodyRoom,computeHardware,doorOf,drawerBox,handleFits,handleName,hingeCount,hingeSideOf,leafPlaceOf,leafSize,leafTurn,openingOf,pistonLoad,roofBoards,roofOf,setupOf,topBoards,unionRanges,type DrawerBox,type HardwareRoles,type HardwareSetup,type HardwareSetups,type HingeElbow,type PistonLoad,type PistonSides,type RunnerType,type Turn} from './hardwareModel';
import {drawerSpecs,type DrawerSpecs,type RunnerRule} from './drawerSpecs';
import {openingRail,railsAt,type RailType} from './slidingRails';

/** Bisagra: cazoleta Ø35 a `cupCenterFromEdgeMm` del canto y la primera
 * y la última a `endMarginMm` de las puntas (criterio del taller, 0.8.61); en puertas chicas se acercan hasta `endMarginMinMm`. Corredera: `aboveFrontBottomMm` sobre el borde inferior del frente. */
export const PLACEMENT_RULES={cupCenterFromEdgeMm:22,endMarginMm:110,endMarginMinMm:65,runnerAboveFrontBottomMm:30,runnerHeightMm:35,runnerThicknessMm:12.5,sidePanelMaxMm:40,hingeReachMm:10,hingeSetbackMm:30,
  /** 0.8.61: diámetro de la cazoleta y distancia del frente del lateral al centro de la base (las del taller). */
  cupDiameterMm:35,baseFromFrontMm:37,
  /** Lo más cerca de una punta de la puerta y de otra bisagra que se puede poner una. */
  hingeEndMm:30,hingeApartMm:60} as const;
/** 0.8.65: correderas y pistones, iguales a RUNNER_TYPES, HIDDEN y PISTON de hardware_plan.rb. `above`: altura del borde de abajo
 * de la corredera sobre el canto de abajo del frente, si no se ve la caja. */
export const RUNNER_TYPES:Record<RunnerType,{above:number;height:number;thickness:number}>={telescopic:{above:30,height:35,thickness:12.5},hidden:{above:10,height:22,thickness:45}};
/** 0.8.66: telescópica: la caja mide el ancho interior menos esto (criterio del taller), con `tolerance` de más o de menos. */
export const TELESCOPIC={less:25.4,tolerance:1,/** 0.9.1: su eje, donde van los tornillos, por lo menos a esto de los cantos de la caja. */hold:8} as const;
/** 0.8.66: corredera oculta de la ficha de Häfele (Dynapro, catálogo US, FC 8.63 y FC 8.66; no se consiguió una de Grupo Euro): el ancho
 * INTERIOR de la caja es el del mueble menos 42 con laterales de hasta 16, o menos 50 con laterales de hasta 19 (son dos modelos),
 * +0/−1,5. La caja va `below` por encima de la base de la corredera, que arranca a `setback` del frente del lateral; los tornillos
 * van a `screwUp` de su base y el primero a `screwBack` del frente. La Matrix UM A50 (catálogo UK 10.227B) coincide en 42, 4 y 37 del
 * frente, pero pide menos 49 con laterales de 19 (de ahí `over`) y lleva los tornillos a otra altura. */
export const HIDDEN={sides:[{upTo:16,less:42},{upTo:19,less:50}],over:1,under:2,below:10,setback:4,screwUp:37,screwBack:37} as const;
/** 0.8.66: pistón de la ficha de Häfele (373.82.906 a 910, catálogo US FC 9.149; el UK 9.276 da 25, 236 y 80; tampoco hay una de Grupo Euro), puerta solapada a 90°: en
 * el lateral, `belowRoof` por debajo del techo y a `sideBack` de su frente; en la puerta, a `door` de su canto de arriba. La ficha da
 * puertas de 305 a 610 de alto. */
export const PISTON={belowRoof:238,roof:18,door:80,sideBack:25,doorBack:20,inset:12,apart:100,longest:600,edge:20,from:305,to:610,/** 0.9.1: lo que ocupa la base en el lateral, desde su centro. */base:12} as const;

export type HingeSide='left'|'right';
/** `matrix`: local → mundo, column-major, mm (como el paquete de obra). Bisagra: origen en el canto de la bisagra,
 * cara interior de la puerta, a la altura de la bisagra; x hacia adentro de la puerta, y hacia el interior del
 * mueble. Corredera: origen en la cara del lateral (más medio espesor de corredera), frente del cuerpo y borde
 * inferior; x hacia el fondo, z arriba. */
export type HardwarePlacement={pieceId:string;kind:'hinge'|'runner'|'piston'|'rail'|'handle'|'lock';side:HingeSide|'top'|'bottom'|'center';lengthMm:number|null;matrix:number[];
  /** 0.8.61: solo bisagras: altura desde el canto de abajo de la puerta. Queda en lo dibujado para avisar si después cambia. */
  heightMm?:number;
  /** 0.8.66: bisagra de media solapa o inserta. */
  codo?:9|18;
  /** 0.8.65: corredera oculta. `spec`: con qué se dibujó, para avisar si después cambia. 0.9.3: o la guía de placard o de oficina, y cuánto ocupa el riel en la profundidad; o el color del tirador. */
  type?:'hidden'|RailType|HandleColor;spec?:string;widthMm?:number};
/** 0.8.61: dónde va la base de una bisagra: la pieza que la lleva, la cara que se agujerea (hacia dónde mira, con el mueble de
 * frente), la altura desde el canto de abajo de esa pieza y la distancia desde su frente. */
export type HingeBase={panelId:string;face:HingeSide;height:number;front:number;panelWidth:number;panelHeight:number;across:number;
  /** 0.9.4: la base de una puerta que no mira al frente. `back`: `front` sigue siendo desde el frente del tablero y se mide mejor desde su canto de atrás. De
   * costado, la cara y `front` son las de quien mira de ese lado. */turn?:Turn};
/** 0.8.70: dónde va una corredera en un lateral, para la hoja de agujeros. `height`: del canto de abajo del lateral al centro de la
 * telescópica, o a los tornillos de la oculta; `from`: del frente del lateral a donde arranca; `screw`: al primer tornillo, si se sabe. */
export type RunnerBase=Omit<HingeBase,'front'>&{from:number;length:number;screw:number|null};
/** 0.8.70: lo que se agujerea para una puerta que abre hacia arriba. `cups`: de su costado izquierdo, mirando de frente, a cada
 * cazoleta; `ends`: ídem, a la punta de cada pistón en la puerta. `roof`: las bases en el techo, desde su punta izquierda. */
export type LiftHoles={widthMm:number;cups:number[];ends:number[];pistons:HingeBase[];/** 0.8.72: uno por tablero: un techo puede ser de dos. */roofs:{panelId:string;width:number;depth:number;front:number;at:number[];/** 0.9.4: la puerta no mira al frente: el techo, visto desde ese lado. */turn?:Turn}[]};
/** `heights`: del canto de abajo de la puerta al centro de cada bisagra, como se guardaron (al editar pueden no estar en orden);
 * `automatic`: las que calcula la extensión; `custom`: se usan las escritas. `bases`: una por altura, o nada si ahí no hay lateral. */
export type DoorHinges={pieceId:string;name:string;code:string;suggested:HingeSide;side:HingeSide;hinges:number;
  /** `leftMm` y `bottomMm`: de la izquierda y de la base del mueble a la puerta: distinguen las que comparten código. 0.9.4 `turn`: no mira al frente marcado;
   * su izquierda y su derecha, las bisagras incluidas, son las de quien la mira de ese lado, como en la herramienta de tocar. */turn?:Turn;
  leftMm:number;bottomMm:number;widthMm:number;heightMm:number;heights:number[];automatic:number[];custom:boolean;bases:(HingeBase|undefined)[];issues:string[];
  /** 0.8.66: el codo que lleva y el que sale de cómo tapa la puerta (null: no se ve el lateral). */codo:HingeElbow|null;codoAuto:HingeElbow|null;
  /** 0.8.62: las piezas que forman la puerta, si son varias. */parts?:string[]};
/** 0.8.65: la corredera de un cajón (`height`, desde el canto de abajo del frente; `limits`, entre cuánto y cuánto puede ir) y una
 * puerta que abre hacia arriba (`at`, las puntas del pistón desde el canto de arriba; null si no entra). */
export type DrawerRunner={pieceId:string;name:string;code:string;type:RunnerType;lengthMm:number|null;height:number;automatic:number;custom:boolean;frontMm:number;limits:[number,number];
  /** 0.8.66: lo que la caja no cumple, y dónde se atornilla una oculta: altura desde el canto de abajo del lateral. */issues:string[];screwsMm:number|null;bases:RunnerBase[];/** 0.9.3: lo que mide y lo que tendría que medir. */specs:DrawerSpecs};
export type LiftDoor={pieceId:string;name:string;code:string;hinges:number;pistons:PistonSides;at:[number,number]|null;custom:boolean;heightMm:number;codo:HingeElbow|null;codoAuto:HingeElbow|null;issues:string[];/** 0.8.67: lo que pesa y la fuerza que lleva cada pistón. */load:PistonLoad;/** 0.8.70: como en `DoorHinges`. */turn?:Turn;leftMm:number;bottomMm:number;holes:LiftHoles;parts?:string[]};
/** 0.9.3: el tirador y la cerradura de una puerta o un frente, en milímetros desde su costado izquierdo y su canto de abajo, vista de frente.
 * `holes`: los agujeros del tirador. `drawn`: ya hay uno dibujado como pieza; no se pone otro. */
export type LeafHandle={pieceId:string;name:string;code:string;leaf:LeafKind;widthMm:number;heightMm:number;leftMm:number;bottomMm:number;handle?:HandleSpot&{place:HandlePlace|undefined;holes:[number,number][];limits:[number,number]};lock?:HandleSpot&{limits:[number,number]};drawn?:true;
  /** 0.9.4: la hoja del medio de una corrediza (sin `handle`, va sin tirador automático), o una pieza donde el tirador no entra. */middle?:true;tight?:true;/** 0.9.4: como en `DoorHinges`. */turn?:Turn;parts?:string[]};
/** 0.9.3: los rieles de un hueco de corredizas: `leaves`, sus hojas con código o nombre. */
export type SlidingRails={pieceId:string;ids:string[];leaves:string[];type:RailType;lengthMm:number;issues:string[]};
export type FurniturePlan={furnitureId:string;furnitureName:string;placements:HardwarePlacement[];doors:DoorHinges[];drawers:DrawerRunner[];lifts:LiftDoor[];/** 0.9.3 */rails:SlidingRails[];handles:LeafHandle[];notes:string[]};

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
/** 0.8.72: «del frente» se mide desde un solo plano, el de los tableros que llegan más adelante (en una puerta inserta, la cara de
 * adentro de la puerta), y no desde el canto de cada tablero: a un divisor retirado 20 se le descuentan esos 20. */
const frontPlane=(inner:number,list:readonly Ranges[])=>list.length?Math.min(inner,Math.max(...list.map(p=>p.profundidad[1]))):inner;
/** Cuánto sale (o, en negativo, está retirado) un tablero de ese plano; hasta 3 mm de retiro es juego del dibujo. */
const ahead=(p:Ranges,plane:number)=>{const value=p.profundidad[1]-plane;return value>=1||value<-3?value:0;};
/** Más cerca que esto del canto no entra un tornillo. */
const EDGE_MIN=12;
const round=(value:number,digits:number)=>{const factor=10**digits,result=Math.round(value*factor)/factor;return Object.is(result,-0)?0:result;};
/** Punto del mundo con coordenadas en los ejes del mueble (ortonormales). */
function point(envelope:Envelope,alto:number,ancho:number,profundidad:number){
  const {axes}=envelope;
  return new Vector3().addScaledVector(axes.alto,alto).addScaledVector(axes.ancho,ancho).addScaledVector(axes.profundidad,profundidad);
}
/** 0.9.3: el mueble mirado de atrás o de costado, con la izquierda y la derecha de quien mira de ese lado. */
function turned(envelope:Envelope,turn:Turn):Envelope{
  if(turn==='front')return envelope;
  const {axes:{alto,ancho,profundidad},min,max,size}=envelope,back=(v:Vector3)=>v.clone().negate();
  const make=(across:'ancho'|'profundidad',flipAcross:boolean,out:'ancho'|'profundidad',flipOut:boolean):Envelope=>{
    const span=(axis:'ancho'|'profundidad',flip:boolean)=>flip?[-max[axis],-min[axis]]:[min[axis],max[axis]],a=span(across,flipAcross),o=span(out,flipOut),own={ancho,profundidad};
    return {axes:{alto,ancho:flipAcross?back(own[across]):own[across],profundidad:flipOut?back(own[out]):own[out]},min:{alto:min.alto,ancho:a[0],profundidad:o[0]},max:{alto:max.alto,ancho:a[1],profundidad:o[1]},size:{alto:size.alto,ancho:size[across],profundidad:size[out]}};
  };
  return turn==='back'?make('ancho',true,'profundidad',true):turn==='right'?make('profundidad',true,'ancho',false):make('profundidad',false,'ancho',true);
}
const turnOf=(envelope:Envelope,f:Furniture,parts:readonly string[],isFront:(id:string)=>boolean)=>leafTurn(f,parts,isFront,id=>ranges(envelope,f,id));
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

/** 0.9.3: «30 x 540»: dónde quedó un tirador, para avisar si después cambia. */
const spotSpec=({x,y}:{x:number;y:number})=>spec(x,'x',y);
const spec=(...parts:(string|number)[])=>parts.map(part=>typeof part==='number'?String(round(part,1)).replace('.',','):part).join(' ');
export const pistonFits=([side,door]:readonly number[],doorMm:number)=>door>=PISTON.edge&&side<=doorMm-PISTON.edge&&side-door>=PISTON.apart&&side-door<=PISTON.longest;
/** Las puntas del pistón si nadie las cambió; null si la puerta es muy baja. */
export function pistonAt(doorMm:number,roofMm:number=PISTON.roof):[number,number]|null{
  const side=round(Math.min(PISTON.belowRoof+roofMm,doorMm-40),1),door=round(Math.max(Math.min(side-155,PISTON.door),40),1);return side-door>=PISTON.apart?[side,door]:null;
}
/** Lo que la ficha del pistón no cubre de esa puerta. */
export const pistonIssues=(doorMm:number,codo:HingeElbow|null):string[]=>[
  ...(doorMm<PISTON.from?[`la ficha del pistón empieza en puertas de ${PISTON.from} mm de alto: probá antes de agujerear`]:doorMm>PISTON.to?[`la ficha del pistón llega a puertas de ${PISTON.to} mm de alto: confirmá la fuerza`]:[]),
  ...(codo?['la ficha del pistón es para puerta solapada: probá antes de agujerear']:[])];
/** 0.8.66: lo que esa caja no cumple para esa corredera. `faces`: los laterales del mueble; si son los de la
 * propia caja (un cajón suelto, sin mueble), no hay contra qué comparar. 0.9.1: `at`, el canto de abajo del frente y la altura de la
 * corredera sobre él. Igual que box_issues de hardware_plan.rb. */
export function boxIssues(type:RunnerType,box:DrawerBox|null,faces:readonly [Ranges,Ranges],lengthMm:number|null,at?:readonly [number,number]):string[]{
  const same=(a:{ancho:number[]},b:{ancho:number[]})=>Math.abs(a.ancho[0]-b.ancho[0])<=.5&&Math.abs(a.ancho[1]-b.ancho[1])<=.5;
  if(!box||same(box.left,faces[0])||same(box.right,faces[1]))return [];
  const mm=(value:number)=>String(round(value,1)).replace('.',','),own=box.right.ancho[1]-box.left.ancho[0],inside=faces[1].ancho[0]-faces[0].ancho[1];
  const width=(wanted:number,under:number,over:number)=>own-wanted>over||wanted-own>under?[`la caja mide ${mm(own)} mm de ancho y para esta corredera va de ${mm(wanted)}: le ${own>wanted?'sobran':'faltan'} ${mm(Math.abs(own-wanted))}`]:[];
  if(type==='telescopic'){
    const half=RUNNER_TYPES.telescopic.height/2,low=Math.max(box.left.alto[0],box.right.alto[0]),high=Math.min(box.left.alto[1],box.right.alto[1]),reach=at?[low+TELESCOPIC.hold,high-TELESCOPIC.hold].map(edge=>Math.max(edge-half-at[0],0)):[];
    return [...(at&&reach[1]>reach[0]&&(at[1]<reach[0]-.5||at[1]>reach[1]+.5)?[`la corredera a ${mm(at[1])} mm del canto de abajo del frente queda fuera de la caja: va entre ${mm(reach[0])} y ${mm(reach[1])}`]:[]),...width(inside-TELESCOPIC.less,TELESCOPIC.tolerance,TELESCOPIC.tolerance)];
  }
  const thick=[box.left,box.right].map(side=>side.ancho[1]-side.ancho[0]),most=Math.max(...thick),rule=HIDDEN.sides.find(side=>most<=side.upTo+.3);
  if(!rule)return [`los laterales de la caja son de ${mm(most)} mm y la oculta lleva hasta 19`];
  return [...width(inside-rule.less+thick[0]+thick[1],HIDDEN.under,HIDDEN.over),
    ...(rule.upTo>16?[`con laterales de ${mm(most)} mm hace falta una oculta para caja de 19; la común es hasta 16`]:[]),
    ...(lengthMm!=null&&(box.length>lengthMm+2||box.length<lengthMm-12)?[`la caja mide ${mm(box.length)} mm de largo y la oculta de ${lengthMm} pide una de ${lengthMm}`]:[])];
}
/** 0.8.72: las dos correderas arrancan a la par. Con un lateral más atrás que el otro, las telescópicas se corren las dos hasta ahí; una
 * oculta engancha en el frente de la caja y no se puede correr. `plane`: desde dónde; null, cada una desde su frente, como siempre. */
export function runnerShift(type:RunnerType,inner:number,fronts:readonly [number,number]):{plane:number|null;issues:string[]}{
  const [low,high]=[Math.min(...fronts),Math.max(...fronts)].map(front=>Math.min(front,inner)),gap=high-low,mm=String(round(gap,1)).replace('.',',');
  if(gap<=3)return {plane:null,issues:[]};
  return type==='hidden'?{plane:high,issues:[`un lateral está ${mm} mm más atrás que el otro y la oculta arranca en el frente: emparejalos`]}
    :{plane:low,issues:[`un lateral está ${mm} mm más atrás que el otro: las dos correderas arrancan ahí, y en la caja también van ${mm} más atrás`]};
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
type Placed=Pick<DoorHinges,'pieceId'|'leftMm'|'bottomMm'|'turn'>;
/** 0.9.4: de qué lado del mueble está una puerta o un frente. */
export const TURN_NAMES:Record<Turn,string>={front:'adelante',back:'atrás',right:'costado derecho',left:'costado izquierdo'};
/** Dónde está una puerta que comparte código con `twins`: la altura se dice solo si hay otra justo arriba o abajo. */
export const doorPosition=(door:Placed,twins:readonly Placed[])=>`${twins.some(d=>d.turn!==door.turn)?`${TURN_NAMES[door.turn||'front']}, `:''}a ${plainMm(door.leftMm)} de la izquierda${twins.some(d=>d.pieceId!==door.pieceId&&d.turn===door.turn&&Math.abs(d.leftMm-door.leftMm)<.5)?` y ${plainMm(door.bottomMm)} de la base`:''}`;

/**
 * Herrajes de un mueble: `rows`, sus filas de Piezas; `sides`, el lado de las bisagras elegido por puerta (si no,
 * el sugerido: del lado del costado más cercano del mueble o, si ahí no hay un lateral o divisor detrás del canto y del
 * otro sí, 0.8.55, del otro). Lo guardado en `f.hingeHoles` (0.8.61: lado y alturas) manda. Sin frente confirmado o sin geometría, no hay nada que colocar.
 * `handles` (0.9.3): el tirador de la obra; sin esto no se colocan tiradores.
 */
export function planFurniture(f:Furniture,rows:CutlistPiece[],sides:Record<string,HingeSide>={},roles:HardwareRoles={},nameOf?:(id:string)=>string,setups:HardwareSetups={},rails?:number,handles?:HandleChoice):FurniturePlan{
  const plan:FurniturePlan={furnitureId:f.id,furnitureName:rows[0]?.furnitureName||f.name,placements:[],doors:[],drawers:[],lifts:[],rails:[],handles:[],notes:[]};
  const envelope=furnitureEnvelope(f);
  if(!envelope)return plan;
  const {axes}=envelope;
  const {lines,fronts:all=[],noHandle={},turns={}}=computeHardware({pieces:rows},[f],[],roles,setups,sides,rails,handles);
  // Piezas físicas con bisagras y con correderas (por nombre o elegidas en Piezas), con su fila del listado.
  const doors=new Map<string,{row:CutlistPiece;parts?:string[]}>(),drawers=new Map<string,{row:CutlistPiece;length:number|null}>();
  for(const line of lines){
    if(line.kind==='hinge')line.sources.forEach(source=>source.ids.forEach(id=>doors.set(id,{row:source.piece,parts:source.parts?.[id]})));
    if(line.kind==='runner')line.sources.forEach(source=>source.ids.forEach(id=>drawers.set(id,{row:source.piece,length:line.lengthMm})));
  }
  // En el orden del listado: el codo o el cierre no cambian de lugar una puerta.
  const order=new Map(rows.flatMap(row=>row.ids).map((id,index)=>[id,index])),listed=<T,>(found:Map<string,T>)=>[...found].sort((a,b)=>order.get(a[0])!-order.get(b[0])!);
  // Laterales y divisores del cuerpo: piezas finas en el ancho, de alto y profundidad de tablero. Las piezas de la caja
  // del cajón («Lateral cajón», «Del Caj») quedan afuera: la corredera va entre el cuerpo y la caja.
  const names=new Map(rows.flatMap(row=>row.ids.map(id=>[id,row.name] as const)));
  const rawName=(id:string)=>names.get(id)||f.pieces.find(p=>p.id===id)?.name||'',panels=bodyPanels(f,rawName) as {id:string;r:Ranges}[];
  const called=(id:string)=>nameOf?.(id)||names.get(id)||f.pieces.find(p=>p.id===id)?.name||id;
  const doorPieces=new Set([...doors].flatMap(([id,{parts}])=>parts||[id])),others=doors.size?f.pieces.filter(p=>!doorPieces.has(p.id)).map(p=>({id:p.id,r:ranges(envelope,f,p.id)!})):[];
  /** 0.9.4: el mueble mirado desde el lado de esa puerta: todo lo que sigue se mide igual que en una de adelante. */
  const sees=(turn:Turn)=>{
    const view=turned(envelope,turn),front=turn==='front';
    return {turn,view,middle:(view.min.ancho+view.max.ancho)/2,panels:front?panels:bodyPanels(f,rawName,id=>ranges(view,f,id)) as typeof panels,others:front?others:others.map(({id})=>({id,r:ranges(view,f,id)!}))};
  };
  /** La base como se dice en el tablero, que siempre se mira con el mueble de frente. */
  const toFront=(base:HingeBase,turn:Turn):HingeBase=>turn==='front'?base:turn==='back'?{...base,turn,face:base.face==='left'?'right':'left',front:round(base.panelWidth-base.front,1),across:ranges(envelope,f,base.panelId)!.ancho[0]}:{...base,turn};
  /** 0.8.61: el lateral o divisor donde se atornilla la base de una bisagra a esa altura: el que está detrás del canto o, si lleva otro pegado del lado de adentro, ese. */
  const baseAt=(door:Record<typeof AXES[number],number[]>,side:HingeSide,height:number,panels:{id:string;r:Ranges}[]):{id:string;r:Ranges}|undefined=>{
    const left=side==='left',edge=left?door.ancho[0]:door.ancho[1],inner=(r:Ranges)=>left?r.ancho[1]:-r.ancho[0];
    const there=panels.filter(({r:p})=>p.alto[0]<=height-20&&p.alto[1]>=height+20&&p.profundidad[1]>=door.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm&&p.profundidad[0]<door.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm);
    let found=there.filter(({r:p})=>p.ancho[0]<=edge+PLACEMENT_RULES.hingeReachMm&&p.ancho[1]>=edge-PLACEMENT_RULES.hingeReachMm).sort((a,b)=>inner(b.r)-inner(a.r))[0];
    for(let next=found;next;){found=next;next=there.filter(({r:p})=>Math.abs((left?p.ancho[0]:-p.ancho[1])-inner(found!.r))<=1&&inner(p)>inner(found!.r)+1)[0];}
    return found;
  };
  const codeOf=(row:CutlistPiece,id:string)=>row.idCodes?.[row.ids.indexOf(id)]||(row.ids.length===1?row.code:'');
  /** 0.8.65: una rebatible: las bisagras en el canto de arriba, según el ancho, y los pistones contra los laterales (`lift` en Ruby). */
  function placeLift(id:string,row:CutlistPiece,r:NonNullable<ReturnType<typeof unionRanges>>,setup:HardwareSetup,parts:string[]|undefined,{turn,view:envelope,panels}:ReturnType<typeof sees>){
    const {axes}=envelope;
    const [bottom,top]=r.alto,inner=r.profundidad[0],doorMm=top-bottom,center=(r.ancho[0]+r.ancho[1])/2,wide=r.ancho[1]-r.ancho[0];
    const name=parts?doorOf(parts):row.name,custom=!!setup.pistonAt&&pistonFits(setup.pistonAt,doorMm),around=f.pieces.flatMap(p=>(parts||[id]).includes(p.id)?[]:[{...ranges(envelope!,f,p.id)!,id:p.id}]),roof=roofOf(r,around),at=custom?setup.pistonAt!:pistonAt(doorMm,roof?.cover),pistons=setup.pistons||'both',count=hingeCount(wide),codoAuto=roof?.codo??null,codo=setup.codo??codoAuto,load=pistonLoad(leafSize(r),pistons==='both'?2:1,setup.force,custom);
    const near=panels.filter(({id:other,r:p})=>!(parts||[id]).includes(other)&&!!at&&p.alto[0]<=top-at[0]&&p.alto[1]>=top-at[0]&&p.profundidad[1]>=inner-PLACEMENT_RULES.hingeSetbackMm&&p.profundidad[0]<inner-PISTON.sideBack).map(p=>({...p.r,id:p.id}));
    const lefts=near.filter(({ancho:[,face]})=>face<=center&&Math.abs(face-r.ancho[0])<=HARDWARE_RULES.boxGapMm).sort((a,b)=>b.ancho[1]-a.ancho[1]),rights=near.filter(({ancho:[face]})=>face>=center&&Math.abs(face-r.ancho[1])<=HARDWARE_RULES.boxGapMm).sort((a,b)=>a.ancho[0]-b.ancho[0]);
    // Un techo que vuela por encima de la puerta no dice dónde está el frente del cuerpo.
    const tops=roofBoards(r,around).sort((a,b)=>a.alto[0]-b.alto[0]),plane=frontPlane(inner,[...lefts.slice(0,1),...rights.slice(0,1),...tops.filter(p=>p.profundidad[1]<=inner+1)]);
    // 0.8.72: cada base, en el tablero que tiene arriba: un techo de dos tablas no lleva todas en una.
    const along=hingeHeights(0,wide,count),over=(w:number)=>(p:Ranges)=>p.ancho[0]<=r.ancho[0]+w-EDGE_MIN&&p.ancho[1]>=r.ancho[0]+w+EDGE_MIN,lying=tops.length?topBoards(r,around):[],roofAt=(w:number)=>tops.find(over(w))||lying.find(over(w)),roofs=[...new Set(along.map(roofAt))].filter((p):p is typeof tops[number]=>!!p);
    const holes:LiftHoles={widthMm:round(wide,1),cups:along.map(w=>round(w,1)),ends:[],pistons:[],
      roofs:roofs.map(p=>({panelId:p.id,width:round(p.ancho[1]-p.ancho[0],1),depth:round(p.profundidad[1]-p.profundidad[0],1),front:round(PLACEMENT_RULES.baseFromFrontMm+ahead(p,plane),1),at:along.filter(w=>roofAt(w)===p).map(w=>round(r.ancho[0]+w-p.ancho[0],1)),...(turn==='front'?{}:{turn})}))};
    const issues=[...load.issues,...pistonIssues(doorMm,codoAuto)],bare=along.filter(w=>!roofAt(w)).map(w=>plainMm(round(w,1)));
    if(setup.pistonAt&&!custom)issues.push('cambió la puerta y el lugar elegido para el pistón ya no sirve; va en el automático');
    if(tops.length&&bare.length)issues.push(`a ${bare.join(' y ')} mm de la punta izquierda no hay techo donde atornillar la bisagra`);
    if(holes.roofs.some(p=>p.front<EDGE_MIN))issues.push(`el techo está retirado del frente y la base de la bisagra queda a menos de ${EDGE_MIN} mm de su canto`);
    plan.lifts.push({pieceId:id,name,...(turn==='front'?{}:{turn}),holes,code:codeOf(row,id),hinges:count,pistons,at,custom,leftMm:round(r.ancho[0]-envelope!.min.ancho,1),bottomMm:round(bottom-envelope!.min.alto,1),heightMm:round(doorMm,1),codo,codoAuto,load,issues,...(parts?{parts}:{})});
    if(!at){plan.notes.push(`${name} (${plan.furnitureName}): mide ${plainMm(round(doorMm,1))} mm de alto y no entra un pistón.`);return;}
    const height=top-at[0];
    // Con un solo pistón alcanza con el lateral de su lado.
    const sides=pistons==='both'?['left','right'] as const:[pistons];
    if(sides.some(side=>!(side==='left'?lefts:rights).length)){plan.notes.push(`${name} (${plan.furnitureName}): ${pistons==='both'?'no hay laterales a los dos costados donde atornillar los pistones; no se colocan':`no hay un lateral a la ${pistons==='left'?'izquierda':'derecha'} donde atornillar el pistón; no se coloca`}.`);return;}
    const x=axes.alto.clone().negate(),y=axes.profundidad.clone().negate();
    for(const w of hingeHeights(0,wide,count))plan.placements.push({pieceId:id,kind:'hinge',side:'top',lengthMm:null,matrix:matrix(x,y,axes.ancho,point(envelope!,top,r.ancho[0]+w,inner)),...(codo?{codo}:{})});
    for(const side of sides){
      // La base va desde el frente del cuerpo; en una puerta inserta, desde la cara de adentro de la puerta.
      const panel=(side==='left'?lefts:rights)[0],depth=plane-PISTON.sideBack,front=round(PISTON.sideBack+ahead(panel,plane),1),rise=at[0]-at[1],out=inner-PISTON.doorBack-depth,length=Math.hypot(rise,out);
      const face=side==='left'?panel.ancho[1]+PISTON.inset:panel.ancho[0]-PISTON.inset;
      holes.ends.push(round(face-r.ancho[0],1));
      holes.pistons.push(toFront({panelId:panel.id,face:side==='left'?'right':'left',height:round(height-panel.alto[0],1),front,panelWidth:round(panel.profundidad[1]-panel.profundidad[0],1),panelHeight:round(panel.alto[1]-panel.alto[0],1),across:panel.ancho[0]},turn));
      if(front<EDGE_MIN)issues.push(`el lateral de la ${side==='left'?'izquierda':'derecha'} está retirado y la base del pistón queda a ${plainMm(front)} mm de su canto`);
      // 0.9.1: un estante o un travesaño justo ahí no deja atornillar la base.
      const spot:Ranges={alto:[height-PISTON.base,height+PISTON.base],ancho:side==='left'?[panel.ancho[1],face]:[face,panel.ancho[0]],profundidad:[depth-PISTON.base,depth+PISTON.base]};
      for(const o of around)if(o.id!==panel.id&&AXES.every(axis=>Math.min(o[axis][1],spot[axis][1])-Math.max(o[axis][0],spot[axis][0])>1))issues.push(`la base del pistón de la ${side==='left'?'izquierda':'derecha'} cae sobre ${called(o.id)}: cambiá su altura o corré esa pieza`);
      const dir=axes.alto.clone().multiplyScalar(rise).addScaledVector(axes.profundidad,out).divideScalar(length);
      plan.placements.push({pieceId:id,kind:'piston',side,lengthMm:Math.round(length),matrix:matrix(dir,axes.ancho,dir.clone().cross(axes.ancho),point(envelope!,height,face,depth)),spec:spec(pistons,...at,'a',PISTON.sideBack)});
    }
  }
  for(const [id,{row,parts}] of listed(doors)){
    const index=row.ids.indexOf(id);
    // 0.8.53: una puerta de varias piezas se mide entera.
    const setup=setupOf(setups,id,parts),own=sees(turns[id]||'front'),{turn,view,middle,panels,others}=own,{axes}=view,r=unionRanges((parts||[id]).map(part=>ranges(view,f,part)));
    if(!r)continue;
    if(setup.lift){placeLift(id,row,r,setup,parts,own);continue;}
    const guide=f.hingeHoles?.find(h=>h.pieceId===id)||f.hingeHoles?.find(h=>parts?.includes(h.pieceId));
    // 0.8.65: las alturas escritas con la herramienta mandan sobre las de la guía mientras sirvan para esta puerta.
    const fitting=(heights?:readonly number[])=>{const door=r.alto[1]-r.alto[0],[from,to]=hingeLimits(door);return !!heights&&(!heights.length||heights.length===hingeCount(door)&&heights.every(h=>h>=from&&h<=to));};
    const kept=fitting(setup.heights)?{side:guide?.side,heights:setup.heights!.length?setup.heights:undefined}:guide;
    const {suggested,side,codo:codoAuto}=hingeSideOf(r,panels,middle,kept?.side,sides[id]),codo=setup.codo??codoAuto;
    const doorMm=r.alto[1]-r.alto[0],[low,high]=hingeLimits(doorMm);
    const count=hingeCount(r.alto[1]-r.alto[0]),code=row.idCodes?.[index]||(row.ids.length===1?row.code:'');
    const exact=hingeHeights(0,doorMm,count),automatic=exact.map(h=>round(h,1));
    // Lo escrito vale mientras la puerta lleve esa cantidad de bisagras y entren todas; si no, vuelven las automáticas y se avisa.
    const custom=!!kept?.heights&&kept.heights.length===count&&kept.heights.every(h=>h>=low&&h<=high),heights=custom?[...kept!.heights!]:automatic;
    const lapsed=!!setup.heights?.length&&!fitting(setup.heights),plane=frontPlane(r.profundidad[0],panels.map(p=>p.r).filter(p=>p.alto[1]>r.alto[0]+20&&p.alto[0]<r.alto[1]-20&&p.ancho[1]>=r.ancho[0]-PLACEMENT_RULES.sidePanelMaxMm&&p.ancho[0]<=r.ancho[1]+PLACEMENT_RULES.sidePanelMaxMm
      &&p.profundidad[1]>=r.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm&&p.profundidad[0]<r.profundidad[0]-PLACEMENT_RULES.hingeSetbackMm));
    const face:HingeSide=side==='left'?'right':'left',bases=heights.map((h):HingeBase|undefined=>{
      const base=baseAt(r,side,r.alto[0]+h,panels);if(!base)return undefined;
      const {r:p}=base;
      // Una puerta metida entre los laterales corre la base lo que la puerta entra; un tablero retirado, al revés.
      return {panelId:base.id,face,height:round(r.alto[0]+h-p.alto[0],1),front:round(PLACEMENT_RULES.baseFromFrontMm+ahead(p,plane),1),panelWidth:round(p.profundidad[1]-p.profundidad[0],1),panelHeight:round(p.alto[1]-p.alto[0],1),across:p.ancho[0]};
    });
    const issues:string[]=[],at=(list:number[])=>sortedHeights(list).map(written).join(', ').replace(/, ([^,]*)$/,' y $1');
    if(kept?.heights&&!custom||lapsed)issues.push(`cambió la puerta y las alturas escritas ya no sirven; se usan las ${custom?'de la guía':'automáticas'}`);
    const tight=heights.filter((_,i)=>bases[i]&&bases[i]!.front<EDGE_MIN);
    if(tight.length)issues.push(`a ${at(tight)} mm la base queda a menos de ${EDGE_MIN} mm del canto: el lateral está retirado del frente`);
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
    plan.doors.push({pieceId:id,name:parts?doorOf(parts):row.name,code,suggested,side,hinges:count,...(turn==='front'?{}:{turn}),leftMm:round(r.ancho[0]-view.min.ancho,1),bottomMm:round(r.alto[0]-envelope.min.alto,1),widthMm:round(r.ancho[1]-r.ancho[0],1),heightMm:round(doorMm,1),heights,automatic,custom,bases:turn==='front'?bases:bases.map(base=>base&&toFront(base,turn)),issues,codo,codoAuto,...(parts?{parts}:{})});
    // La bisagra queda en el canto del lado elegido. Ejes derechos en los dos lados (la bisagra es simétrica en z).
    const left=side==='left',edge=left?r.ancho[0]:r.ancho[1];
    const x=axes.ancho.clone().multiplyScalar(left?1:-1),y=axes.profundidad.clone().negate(),z=axes.alto.clone().multiplyScalar(left?1:-1);
    for(const [i,height] of (custom?sortedHeights(heights):exact).entries())
      plan.placements.push({pieceId:id,kind:'hinge',side,lengthMm:null,matrix:matrix(x,y,z,point(view,r.alto[0]+height,edge,r.profundidad[0])),heightMm:custom?height:automatic[i],...(codo?{codo}:{})});
  }
  /** 0.9.3: las medidas de un cajón contra las que pide su corredera. */
  function specsOf(id:string,front:Ranges,box:DrawerBox|null,faces:readonly [Ranges,Ranges]|null,type:RunnerType,length:number|null):DrawerSpecs{
    const thick=box?[box.left,box.right].map(side=>side.ancho[1]-side.ancho[0]):[],hidden=HIDDEN.sides.find(side=>Math.max(...thick)<=side.upTo+.3);
    const rule:RunnerRule|null=type==='telescopic'?{less:TELESCOPIC.less,under:TELESCOPIC.tolerance,over:TELESCOPIC.tolerance,behind:HARDWARE_RULES.runnerBodyMarginMm,exact:false}
      :!box||hidden?{less:(hidden?.less??0)-thick.reduce((sum,n)=>sum+n,0),under:HIDDEN.under,over:HIDDEN.over,behind:HARDWARE_RULES.hiddenBodyMarginMm,exact:true}:null;
    return drawerSpecs({front,box,faces,boards:f.pieces.flatMap(p=>p.id===id?[]:[ranges(envelope!,f,p.id)!]),rule,lengthMm:length,room:bodyRoom(f,id,rawName,own=>ranges(envelope!,f,own)),shortest:HARDWARE_RULES.runnerLengthsMm[0]});
  }
  for(const [id,{row,length}] of listed(drawers)){
    const r=ranges(envelope,f,id);
    if(!r)continue;
    // 0.8.65: telescópica al costado de la caja u oculta debajo, y la altura escrita si entra en el frente.
    const setup=setups[id]||{},type=setup.runner||'telescopic',rule=RUNNER_TYPES[type],limits=runnerLimits(r.alto[1]-r.alto[0],type);
    // 0.8.66: una oculta va debajo de la caja: su altura sale de ahí.
    const box=drawerBox(f,id,rawName),under=type==='hidden'&&box?round(Math.max(Math.min(box.left.alto[0],box.right.alto[0])-HIDDEN.below-r.alto[0],0),1):rule.above;
    const custom=setup.height!=null&&setup.height>=limits[0]&&setup.height<=limits[1],lapsed=setup.height!=null&&!custom?['cambió el frente y la altura escrita ya no sirve; va en la automática']:[],automatic=Math.min(under,limits[1]),above=custom?setup.height!:automatic;
    const entry:DrawerRunner={pieceId:id,name:row.name,code:codeOf(row,id),type,lengthMm:length,height:above,automatic,custom,frontMm:r.alto[1]-r.alto[0],limits,issues:lapsed,screwsMm:null,bases:[],specs:specsOf(id,r,box,null,type,length)};plan.drawers.push(entry);
    if(length==null)continue;
    const inner=r.profundidad[0],center=(r.ancho[0]+r.ancho[1])/2;
    const bottom=Math.max(r.alto[0],Math.min(r.alto[0]+PLACEMENT_RULES.runnerAboveFrontBottomMm,r.alto[1]-PLACEMENT_RULES.runnerHeightMm));
    // Paneles que siguen detrás del frente y cubren la altura de la corredera. 0.8.72: también si salen por delante (un frente
    // inserto, un cajón detrás de una puerta). Los costados de la caja no son laterales, salvo en un cajón suelto, sin mueble.
    const sameBoard=(p:Ranges,q:DrawerBox['left'])=>AXES.every(axis=>Math.abs(p[axis][0]-q[axis][0])<=.5&&Math.abs(p[axis][1]-q[axis][1])<=.5),/* 0.9.3: ni lo que hay adentro de la caja (un separador). */boxed=({r:p}:{r:Ranges})=>!!box&&(sameBoard(p,box.left)||sameBoard(p,box.right)||(p.ancho[0]>=box.left.ancho[1]-.5&&p.ancho[1]<=box.right.ancho[0]+.5&&p.alto[1]-p.alto[0]<=box.left.alto[1]-box.left.alto[0]+3)),bodies=panels.filter(p=>p.id!==id&&!boxed(p));
    const behind=(bodies.length?bodies:panels).filter(({id:other,r:p})=>other!==id&&p.profundidad[0]<inner-100&&p.profundidad[1]>=inner-100&&p.alto[0]<=bottom&&p.alto[1]>=bottom+PLACEMENT_RULES.runnerHeightMm);
    // 0.8.63: los costados de una caja armada en el mismo grupo que su frente, aunque no se llamen «caj», no son los
    // laterales: esos quedan afuera, a la distancia de una corredera (runner_faces en hardware_plan.rb).
    const group=id.slice(0,id.lastIndexOf('/')+1),pick=(list:typeof behind):[Ranges,Ranges]|null=>{
      const lefts=list.filter(({r:p})=>p.ancho[1]<=center).sort((a,b)=>b.r.ancho[1]-a.r.ancho[1]),rights=list.filter(({r:p})=>p.ancho[0]>=center).sort((a,b)=>a.r.ancho[0]-b.r.ancho[0]);
      return lefts[0]&&rights[0]?[lefts[0].r,rights[0].r]:null;
    };
    const own=pick(behind.filter(p=>p.id.startsWith(group))),out=pick(behind.filter(p=>!p.id.startsWith(group))),air=(gap:number)=>gap>=4&&gap<=50;
    const faces=own&&out&&air(own[0].ancho[0]-out[0].ancho[1])&&air(out[1].ancho[0]-own[1].ancho[1])?out:pick(behind);
    if(!faces){plan.notes.push(`${row.name} (${plan.furnitureName}): no encontré los laterales a los costados del cajón; sus correderas no se colocan.`);continue;}
    const shift=runnerShift(type,inner,faces.map(p=>p.profundidad[1]) as [number,number]);
    entry.specs=specsOf(id,r,box,faces,type,length);
    entry.issues=[...lapsed,...boxIssues(type,box,[faces[0],faces[1]],length,[r.alto[0],above]),...shift.issues];
    if(type==='hidden'&&Math.abs(faces[0].alto[0]-faces[1].alto[0])<=.5)entry.screwsMm=round(r.alto[0]+above+HIDDEN.screwUp-faces[0].alto[0],1);
    const half=rule.thickness/2,x=axes.profundidad.clone().negate(),y=axes.ancho.clone().negate(),z=axes.alto.clone();
    for(const [side,face,panel] of [['left',faces[0].ancho[1]+half,faces[0]],['right',faces[1].ancho[0]-half,faces[1]]] as const){
      const hidden=type==='hidden',front=shift.plane??Math.min(inner,panel.profundidad[1]),from=panel.profundidad[1]-front;
      if(!hidden||from+HIDDEN.screwBack>=EDGE_MIN)entry.bases.push({panelId:panels.find(p=>p.r===panel)!.id,face:side==='left'?'right':'left',height:round(r.alto[0]+above+(hidden?HIDDEN.screwUp:rule.height/2)-panel.alto[0],1),from:round(Math.max(from+(hidden?HIDDEN.setback:0),0),1),length,
        screw:hidden?round(from+HIDDEN.screwBack,1):null,panelWidth:round(panel.profundidad[1]-panel.profundidad[0],1),panelHeight:round(panel.alto[1]-panel.alto[0],1),across:panel.ancho[0]});
      plan.placements.push({pieceId:id,kind:'runner',side,lengthMm:length,matrix:matrix(x,y,z,point(envelope,r.alto[0]+above,face,type==='hidden'?front-HIDDEN.setback:shift.plane??inner)),...(type==='hidden'?{type}:{}),spec:spec(type,above,...(type==='hidden'?['a',HIDDEN.setback]:[]))});
    }
  }
  // 0.9.3: un riel arriba y otro abajo por hueco, los mismos que cuenta la compra (`sliding` en Ruby).
  const railLines=lines.filter(line=>line.bar?.rail),rowOf=new Map(rows.flatMap(row=>row.ids.map(id=>[id,row] as const)));
  for(const id of [...new Set(railLines.flatMap(line=>line.sources.flatMap(source=>source.ids)))]){
    const source=railLines.flatMap(line=>line.sources).find(s=>s.ids.includes(id))!,opening=openingOf(f,id,source.parts?.[id],rawName)!,type=openingRail(opening,setups),at=railsAt(opening,type)!;
    const leaves=opening.ids.filter(own=>!roles[own]?.startsWith('part:')&&rowOf.has(own)).map(own=>codeOf(rowOf.get(own)!,own)||rowOf.get(own)!.name);
    plan.rails.push({pieceId:opening.lead,ids:opening.ids,leaves,type,lengthMm:at.lengthMm,issues:at.issues});
    for(const [side,place,alto] of [['top','superior',at.top],['bottom','inferior',at.bottom]] as const)if(railLines.some(line=>line.key.startsWith(`rail:${place}:`)))
      plan.placements.push({pieceId:opening.lead,kind:'rail',side,lengthMm:at.lengthMm,matrix:matrix(axes.ancho,axes.profundidad.clone().negate(),axes.alto,point(envelope,alto,at.start,at.middle)),type,spec:spec('riel',type,at.lengthMm,at.widthMm),widthMm:at.widthMm});
  }
  // 0.9.3: tiradores y cerraduras, sobre la cara de afuera. Igual que `fronts` de hardware_plan.rb.
  const fronts=new Map<string,{row:CutlistPiece;parts?:string[];handle?:true;lock?:true}>();
  // Con el tirador de la obra dicho van todas las puertas y frentes, también las que no llevan nada: en la ventana se les puede sumar.
  for(const source of all)for(const id of source.ids)fronts.set(id,{row:source.piece,parts:source.parts?.[id]});
  for(const line of lines)if(line.kind==='lock'||(line.kind==='handle'&&handles))for(const source of line.sources)for(const id of source.ids)fronts.set(id,{row:source.piece,parts:source.parts?.[id],...fronts.get(id),[line.kind]:true});
  const leafPieces=new Set([...fronts].flatMap(([id,{parts}])=>parts||[id])),isFront=(id:string)=>leafPieces.has(id),pieceNames=f.pieces.map(p=>rawName(p.id));
  for(const [id,{row,parts,...has}] of listed(fronts)){
    // Una isla o una península tiene frentes que no miran al frente marcado: cada uno se mide desde su propio lado de afuera.
    const name=parts?doorOf(parts):row.name,turn=turns[id]||turnOf(envelope,f,parts||[id],isFront);
    if(!turn){if(has.handle||has.lock)plan.notes.push(`${name} (${plan.furnitureName}): está en diagonal; su tirador o su cerradura no se coloca. Ponelo con Poner tocando.`);continue;}
    const view=turned(envelope,turn),r=unionRanges((parts||[id]).map(part=>ranges(view,f,part)));if(!r)continue;
    const setup=setupOf(setups,id,parts),width=r.ancho[1]-r.ancho[0],height=r.alto[1]-r.alto[0],outer=r.profundidad[1];
    const kind:LeafKind=drawers.has(id)?'drawer':!doors.has(id)?'sliding':setup.lift?'lift':'door',seen=plan.doors.find(door=>door.pieceId===id)?.side;
    // 0.9.4: el lado de las bisagras ya está dicho mirando esa puerta de frente, del lado que sea.
    const hinged:HingeSide|undefined=seen;
    // 0.9.4: la corrediza se agarra del costado que queda hacia la punta de su hueco.
    const place=kind==='sliding'?leafPlaceOf(f,id,parts,rawName,own=>ranges(view,f,own)):null,free:HingeSide=kind==='door'?hinged==='left'?'right':'left':place?.side||'left';
    const leaf:Leaf={kind,width,height,z:r.alto[0],free,...hangs(plan.furnitureName,{bottom:view.min.alto,top:view.max.alto,depth:view.size.profundidad},pieceNames)},centers=handles?.centers??0,color=handles?.color??'negro';
    // Un tirador que ya está dibujado como pieza delante de la puerta no se repite.
    const drawn=!!has.handle&&f.pieces.some(p=>{
      if((parts||[id]).includes(p.id)||!handleName(rawName(p.id)))return false;
      const own=ranges(view,f,p.id)!;return Math.min(own.alto[1],r.alto[1])-Math.max(own.alto[0],r.alto[0])>1&&Math.min(own.ancho[1],r.ancho[1])-Math.max(own.ancho[0],r.ancho[0])>1&&own.profundidad[1]>r.profundidad[0]&&own.profundidad[0]<outer+60;
    });
    const spot=has.handle&&!drawn&&handleFits(centers,kind==='door'||kind==='sliding'?height:width)?handleSpot(leaf,centers,setup.handle):undefined;if(spot&&place?.middle)spot.issues.push(MIDDLE_LEAF);
    const lock=has.lock?lockSpot(leaf,setup.lock!,spot?{...spot,centers}:null):undefined;
    if(drawn)plan.notes.push(`${name} (${plan.furnitureName}): ya tiene un tirador dibujado; no se coloca otro.`);
    plan.handles.push({pieceId:id,name,code:codeOf(row,id),leaf:kind,widthMm:round(width,1),heightMm:round(height,1),leftMm:round(r.ancho[0]-view.min.ancho,1),bottomMm:round(r.alto[0]-envelope.min.alto,1),
      ...(spot?{handle:{...spot,place:setup.handle,holes:handleHoles(spot,centers),limits:handleLimits(leaf,centers)}}:{}),...(lock?{lock:{...lock,limits:lockLimits(height)}}:{}),...(drawn?{drawn}:{}),...(place?.middle?{middle:true as const}:{}),...(noHandle[id]==='tight'?{tight:true as const}:{}),...(turn==='front'?{}:{turn}),...(parts?{parts}:{})});
    const put=(kind:'handle'|'lock',at:HandleSpot,lengthMm:number|null,more:Partial<HardwarePlacement>)=>{
      const {axes}=view,along=kind==='handle'&&at.vertical?axes.alto:axes.ancho;
      plan.placements.push({pieceId:id,kind,side:Math.abs(at.x-width/2)<.5?'center':at.x<width/2?'left':'right',lengthMm,matrix:matrix(along,axes.profundidad,along.clone().cross(axes.profundidad),point(view,r.alto[0]+at.y,r.ancho[0]+at.x,outer)),...more});
    };
    if(spot)put('handle',spot,centers,{type:color,spec:spec(centers,color,spotSpec(spot))});
    if(lock)put('lock',lock,null,{spec:spec(spotSpec(lock))});
  }
  plan.notes=[...new Set(plan.notes)];
  return plan;
}
