// Herrajes calculados por nombre (0.8.36): cada pieza llamada Puerta o Frente cajón lleva sus herrajes según las
// reglas del taller. Lógica pura sobre el listado de Piezas (nombres, cantidades y códigos) y los muebles generados
// (alto de la puerta y profundidad del mueble medidos con el frente confirmado). No toca el modelo.
import {Matrix4,Vector3} from 'three';
import {MANUAL_HARDWARE_MAX,MANUAL_HARDWARE_QUANTITY_MAX,bounds,type Furniture,type ManualHardware} from '../../lib/model';
import {nameSuggestions} from '../../lib/nameSuggestions';
import {furnitureEnvelope} from '../../lib/scene';
import type {CutlistData,CutlistPiece} from './cutlistModel';

/** Reglas del taller (a confirmar en uso real). Bisagras: hasta `upTo` mm de alto, `count` bisagras.
 * Correderas: el largo comercial más grande que entra en la profundidad del mueble menos `runnerMarginMm`
 * (frente y fondo) y que no supera el largo de la caja del cajón, si se puede medir (0.8.50). */
export const HARDWARE_RULES={
  hinges:[{upTo:900,count:2},{upTo:1500,count:3},{upTo:2000,count:4},{upTo:Infinity,count:5}],
  runnerLengthsMm:[300,350,400,450,500],
  runnerMarginMm:50,
  /** Laterales de la caja del cajón: tableros finos en el ancho que arrancan detrás del frente. */
  boxSideMaxMm:40,boxGapMm:60,
} as const;

export type HardwareKind='hinge'|'runner'|'handle';
export type HardwareRole='door'|'drawer';
/** Ficha de la biblioteca (solo lo que se usa acá). */
export type HardwareCatalogItem={id:string;name:string;kind:string;sku?:string|null;lengthMm?:number|null;favorite?:boolean};
export type HardwareFicha={id:string;name:string;sku:string|null};
/** Una fila del listado que lleva este herraje: `ids`, sus piezas físicas que lo llevan; `perPiece` por pieza, `quantity` en total. */
export type HardwareSource={piece:CutlistPiece;ids:string[];perPiece:number;quantity:number};
/** 0.8.39: lo elegido en Piezas para cada pieza física (guardado en el modelo): puerta, frente de cajón o ninguno.
 * Manda sobre el nombre. */
export type HardwareChoice=HardwareRole|'none';
export type HardwareRoles=Record<string,HardwareChoice>;
export type HardwareLine={key:string;kind:HardwareKind;name:string;unit:'u'|'par';lengthMm:number|null;quantity:number;
  ficha:HardwareFicha|null;warning:string|null;sources:HardwareSource[]};
export type HardwareResult={lines:HardwareLine[];notes:string[]};

const word=(text:string)=>new RegExp(`(?<![\\p{L}\\p{N}])(?:${text})(?![\\p{L}\\p{N}])`,'iu');
const DOOR=word('Puertas?');
// 0.8.49: «Frente cajón», «Frente de cajón», «Frentes de cajones», «Frente caj», «Fte». «Contra frente» es la trasera.
const FRONT=new RegExp('(?<![\\p{L}\\p{N}])(?<!(?<![\\p{L}\\p{N}])contra[\\s_-]*)(?:Frentes?[\\s_-]+(?:de\\s+los\\s+|del?\\s+)?caj(?:[oó]n(?:es)?)?\\d*|Ftes?)(?![\\p{L}\\p{N}])','iu');
const INNER=word('Del\\s+Caj');
// 0.8.49: otra parte nombrada antes de «puerta» o «frente» («Refuerzo puerta», «Marco de la puerta»): la pieza solo los
// menciona. Un código con números en el medio corta («Placard fondo M1 Puerta» es una puerta).
const PARTS='refuerzos?|(?:contra)?marcos?|bastidor(?:es)?|travesa[ñn]os?|largueros?|parantes?|montantes?|list(?:[oó]n(?:es)?)?|laterales|lateral|lat|divisor(?:es)?|estantes?|est|pisos?|fondos?|traseras?|techos?|z[oó]calos?|vidrios?|espejos?|cantos?|tirador(?:es)?|manijas?|bisagras?|riel(?:es)?|gu[ií]as?|topes?|molduras?|cenefas?|jambas?|soportes?|suplementos?|tapajuntas?|fals[oa]s?|sin|entre';
const mention=(parts:string,target:string)=>word(`(?:${parts})(?:[\\s._-]+\\p{L}+)*[\\s._-]+(?:${target})`);
const DOOR_MENTION=mention(`${PARTS}|tapas?`,'Puertas?'),FRONT_MENTION=mention(PARTS,'Frentes?|Ftes?');
const SLIDING=word('corrediz[oa]s?|correderas?|deslizantes?');
const BACK=word('contra[\\s_-]*frentes?|traser[oa]s?|fondos?|respaldos?');
// SketchUp en Mac puede dar los acentos separados de la letra.
const plain=(name:string)=>name.normalize('NFC');
const isFront=(name:string)=>FRONT.test(plain(name))&&!FRONT_MENTION.test(plain(name));
const isInner=(name:string)=>INNER.test(plain(name));

/** Puerta o frente de cajón según el nombre de la pieza (con o sin obra y módulo delante). */
export function hardwareRole(name:string):HardwareRole|null{
  if(DOOR.test(plain(name))&&!DOOR_MENTION.test(plain(name)))return 'door';
  if(isFront(name)||isInner(name))return 'drawer';
  return null;
}
/** Puerta corrediza por su nombre: lleva tirador pero no bisagras. */
export const slidingDoor=(name:string)=>SLIDING.test(plain(name));
export const hingeCount=(heightMm:number)=>HARDWARE_RULES.hinges.find(rule=>Math.round(heightMm)<=rule.upTo)!.count;
/** Largo de corredera para esa profundidad; null si no entra ni la más corta. */
export function runnerLength(depthMm:number):number|null{
  const room=Math.round(depthMm)-HARDWARE_RULES.runnerMarginMm;
  const fits=HARDWARE_RULES.runnerLengthsMm.filter(length=>length<=room);
  return fits.length?fits[fits.length-1]:null;
}

type Ranges=Record<'alto'|'ancho'|'profundidad',number[]>;
/** Desde y hasta dónde va una pieza a lo alto, a lo ancho y en profundidad (crece hacia el frente) del mueble armado. */
function pieceRanges(f:Furniture,id:string):Ranges|null{
  const envelope=furnitureEnvelope(f),piece=f.pieces.find(p=>p.id===id);
  if(!envelope||!piece)return null;
  const box=bounds(piece.mesh),matrix=new Matrix4().fromArray(piece.transform),range:Ranges={alto:[Infinity,-Infinity],ancho:[Infinity,-Infinity],profundidad:[Infinity,-Infinity]};
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
    const point=new Vector3(x,y,z).applyMatrix4(matrix);
    for(const axis of ['alto','ancho','profundidad'] as const){const d=point.dot(envelope.axes[axis]);range[axis][0]=Math.min(range[axis][0],d);range[axis][1]=Math.max(range[axis][1],d);}
  }
  return range;
}
/** Alto y ancho de una pieza en el mueble armado. */
function pieceExtent(f:Furniture,id:string):{alto:number;ancho:number}|null{
  const range=pieceRanges(f,id);
  return range&&{alto:range.alto[1]-range.alto[0],ancho:range.ancho[1]-range.ancho[0]};
}
// Piezas de la caja del cajón por su nombre: «Lateral cajón», «Lat Caj», «Del Caj».
export const DRAWER_BOX=/caj(?:[oó]n(?:es)?)?(?![\p{L}\p{N}])/iu;
/** Largo de la caja de un cajón, medido en sus dos laterales: tableros finos en el ancho, dentro del alto y el ancho del
 * frente, que arrancan detrás de él y están en su mismo grupo. Sueltos en el mueble se reconocen solo por el nombre: sin
 * un grupo del cajón podrían ser otra cosa. null si no se ven los dos costados. */
function drawerBoxLength(f:Furniture,id:string,nameOf:(id:string)=>string):number|null{
  const front=pieceRanges(f,id),group=id.slice(0,id.lastIndexOf('/')+1);
  if(!front)return null;
  const {boxSideMaxMm:thin,boxGapMm:gap}=HARDWARE_RULES,size=([from,to]:number[])=>to-from,middle=([from,to]:number[])=>(from+to)/2;
  const sides=f.pieces.filter(p=>p.id!==id&&p.id.startsWith(group)).flatMap(p=>{
    const r=pieceRanges(f,p.id);
    if(!r||size(r.ancho)>thin||size(r.profundidad)<100||r.profundidad[1]>front.profundidad[1]+1||r.profundidad[1]<front.profundidad[0]-gap)return [];
    if(Math.min(front.alto[1],r.alto[1])-Math.max(front.alto[0],r.alto[0])<size(r.alto)*.6)return [];
    if(r.ancho[0]<front.ancho[0]-thin||r.ancho[1]>front.ancho[1]+thin)return [];
    return [{named:DRAWER_BOX.test(plain(nameOf(p.id))),left:middle(r.ancho)<middle(front.ancho),length:size(r.profundidad)}];
  });
  // De cada lado, el más largo (un separador adentro del cajón es más corto que su lateral).
  const measure=(found:typeof sides)=>{const [left,right]=[true,false].map(side=>Math.max(0,...found.filter(s=>s.left===side).map(s=>s.length)));return left&&right?Math.min(left,right):null;};
  return measure(sides.filter(side=>side.named))??(group.length>f.id.length+1?measure(sides):null);
}
/** `front` tapa buena parte de `piece` mirando el mueble de frente, y `piece` está detrás. Una puerta por delante de un
 * cajón interior no es parte de ese cajón. */
const covers=(front:Ranges,piece:Ranges)=>piece.profundidad[1]<=front.profundidad[0]+1&&(['alto','ancho'] as const).every(axis=>Math.min(front[axis][1],piece[axis][1])-Math.max(front[axis][0],piece[axis][0])>(piece[axis][1]-piece[axis][0])*.25);

const fold=(text:string)=>text.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const NAMES:Record<HardwareKind,(length:number|null)=>string>={
  hinge:()=>'Bisagra cazoleta 35 mm',
  runner:length=>length?`Par de correderas ${length} mm`:'Par de correderas (largo a definir)',
  handle:()=>'Tirador',
};
/** Fichas que pueden nombrar herrajes: las de la biblioteca menos las archivadas (que `catalog_load` también trae). */
export const activeCatalog=(items:HardwareCatalogItem[],archivedIds:readonly string[]=[])=>{const archived=new Set(archivedIds);return items.filter(item=>!archived.has(item.id));};
// Una corredera por su nombre («Corredera telescópica 450», «Par de correderas»), no lo que va con ella («Tornillo para
// corredera») ni un sistema corredizo («Corredera para puerta»).
const RUNNER_PART=/(?<![a-z0-9])(?:para|p\/|tornillos?|soportes?|topes?|tapas?|fijacion(?:es)?|adaptador(?:es)?|separador(?:es)?|suplementos?)(?![a-z0-9])/;
export function runnerName(name:string):boolean{
  const text=fold(name),match=/(?<![a-z0-9])correderas?(?![a-z0-9])/.exec(text);
  if(!match)return false;
  return !RUNNER_PART.test(text.slice(0,match.index))&&!/(?<![a-z0-9])puertas?(?![a-z0-9])/.test(text);
}
/** Aviso de un herraje que no tiene ficha de donde sacar nombre y SKU. */
export const NO_FICHA='Sin ficha en la biblioteca';
/** Ficha de herraje de la biblioteca: por palabra del nombre (y largo en correderas). Con varias, la favorita. */
export function matchFicha(items:HardwareCatalogItem[],kind:HardwareKind,lengthMm:number|null):{ficha:HardwareFicha|null;warning:string|null}{
  const named={hinge:(name:string)=>/bisagra/.test(fold(name)),runner:runnerName,handle:(name:string)=>/tirador|manija/.test(fold(name))}[kind];
  let found=items.filter(item=>item.kind==='hardware'&&named(item.name));
  if(kind==='runner'){
    if(lengthMm==null)return {ficha:null,warning:'Sin largo de corredera'};
    found=found.filter(item=>item.lengthMm===lengthMm||new RegExp(`(?<!\\d)${lengthMm}(?!\\d)`).test(item.name));
  }
  if(found.length>1){const favorites=found.filter(item=>item.favorite);if(favorites.length===1)found=favorites;}
  if(found.length===1)return {ficha:{id:found[0].id,name:found[0].name,sku:found[0].sku||null},warning:null};
  if(!found.length)return {ficha:null,warning:NO_FICHA};
  return {ficha:null,warning:`${found.length} fichas posibles: marcá una como favorita`};
}

/**
 * Herrajes de las filas del listado (ya filtradas por mueble). `furniture`: los muebles generados, para medir el alto
 * de cada puerta y la profundidad de cada mueble; sin ellos se usa el lado más largo de la puerta y la corredera
 * queda sin largo.
 */
export function computeHardware(data:Pick<CutlistData,'pieces'>,furniture:Furniture[]=[],catalog:HardwareCatalogItem[]=[],roles:HardwareRoles={}):HardwareResult{
  const byId=new Map(furniture.map(f=>[f.id,f])),lines=new Map<string,HardwareLine>(),notes:string[]=[];
  // Un cajón se cuenta por su frente: si el mueble tiene «Fte» o «Frente cajón», o una pieza que no es una «Del Caj»
  // elegida como frente de cajón (en Piezas o por la forma, FUN-03), la «Del Caj» es la delantera de la caja. Una
  // «Del Caj» elegida a mano como cajón no es un frente aparte: no deja sin contar a las otras «Del Caj».
  const withFront=new Set(data.pieces.filter(piece=>isFront(piece.name)||(!isInner(piece.name)&&piece.ids.some(id=>roles[id]==='drawer'))).map(piece=>piece.furnitureId));
  const names=new Map(data.pieces.flatMap(piece=>piece.ids.map(id=>[id,piece.name] as const)));
  const add=(kind:HardwareKind,lengthMm:number|null,piece:CutlistPiece,perPiece:number,ids:string[])=>{
    const key=`${kind}:${lengthMm??''}`;
    let line=lines.get(key);
    if(!line){const match=matchFicha(catalog,kind,lengthMm);line={key,kind,name:NAMES[kind](lengthMm),unit:kind==='runner'?'par':'u',lengthMm,quantity:0,...match,sources:[]};lines.set(key,line);}
    line.quantity+=perPiece*ids.length;
    const same=line.sources.find(source=>source.piece===piece&&source.perPiece===perPiece);
    if(same){same.quantity+=perPiece*ids.length;same.ids.push(...ids);}else line.sources.push({piece,ids:[...ids],perPiece,quantity:perPiece*ids.length});
  };
  for(const piece of data.pieces){
    // Cada pieza física: lo elegido en Piezas o, si no, el nombre («Del Caj» no suma si el mueble tiene otro frente).
    const doors:string[]=[],drawers:string[]=[];
    for(const id of piece.ids){
      const chosen=roles[id];
      let role:HardwareRole|null=chosen==='none'?null:chosen||hardwareRole(piece.name);
      if(!chosen&&role==='drawer'&&!isFront(piece.name)&&withFront.has(piece.furnitureId))role=null;
      if(role==='door')doors.push(id);else if(role==='drawer')drawers.push(id);
    }
    const f=byId.get(piece.furnitureId);
    const sliding=slidingDoor(piece.name);
    if(doors.length&&sliding)notes.push(`${piece.furnitureName}: las puertas corredizas van sin bisagras; agregá a mano el sistema corredizo.`);
    if(doors.length&&!sliding){
      // Piezas iguales agrupadas en una fila pueden tener distinto alto en el mueble (una girada): se mide cada una.
      const counts=new Map<number,string[]>();
      for(const id of doors){
        const extent=f?pieceExtent(f,id):null,height=extent?extent.alto:piece.lengthMm,count=hingeCount(height);
        counts.set(count,[...(counts.get(count)||[]),id]);
        if(extent&&extent.ancho>extent.alto+1)notes.push(`${piece.name} (${piece.furnitureName}) es más ancha que alta: si es rebatible, las bisagras van arriba; revisá la cantidad.`);
      }
      if(!f)notes.push(`${piece.name} (${piece.furnitureName}): sin el mueble generado, las bisagras se cuentan por el lado más largo.`);
      for(const [count,ids] of counts)add('hinge',null,piece,count,ids);
    }
    if(doors.length)add('handle',null,piece,1,doors);
    if(drawers.length){
      const depth=f?furnitureEnvelope(f)?.size.profundidad:undefined,length=depth==null?null:runnerLength(depth);
      // 0.8.50: cada cajón mide su caja (piezas iguales de una fila pueden ser de cajones distintos). El par se cuenta igual.
      const lengths=new Map<number|null,string[]>();
      for(const id of drawers){
        const box=f&&length!=null?drawerBoxLength(f,id,other=>names.get(other)??f.pieces.find(p=>p.id===other)?.name??''):null;
        const own=box==null?length:runnerLength(Math.min(depth!,box+HARDWARE_RULES.runnerMarginMm));
        if(own==null&&box!=null)notes.push(`${piece.name} (${piece.furnitureName}): la caja mide ${Math.round(box)} mm de largo y no entra una corredera de ${HARDWARE_RULES.runnerLengthsMm[0]} mm.`);
        lengths.set(own,[...(lengths.get(own)||[]),id]);
      }
      if(depth==null)notes.push(`${piece.name} (${piece.furnitureName}): sin la profundidad del mueble no se elige el largo de la corredera.`);
      else if(length==null)notes.push(`${piece.furnitureName}: ${Math.round(depth)} mm de profundidad no alcanzan para una corredera de ${HARDWARE_RULES.runnerLengthsMm[0]} mm.`);
      if(depth==null||length!=null)for(const [own,ids] of lengths)add('runner',own,piece,1,ids);
      add('handle',null,piece,1,drawers);
    }
  }
  const order:HardwareKind[]=['hinge','runner','handle'];
  return {lines:[...lines.values()].sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||(a.lengthMm??0)-(b.lengthMm??0)),notes:[...new Set(notes)]};
}

/** Cuántos hay de cada uno, para los totales de Herrajes y de Piezas (0.8.50: unidades, no renglones). Lo agregado a mano
 * suma a su clase si es el mismo herraje que uno calculado o una corredera; lo demás va junto, también por unidades (0.8.51). */
export function hardwareTotals(lines:Pick<HardwareLine,'kind'|'quantity'|'name'|'ficha'>[],manual:Pick<ManualLine,'name'|'quantity'|'unit'>[]):string[]{
  const kinds=new Map(lines.map(line=>[line.ficha?.name||line.name,line.kind])),total={hinge:0,runner:0,handle:0,other:0};
  for(const line of lines)total[line.kind]+=line.quantity;
  for(const line of manual){const kind=line.unit==='par'?'runner':kinds.get(line.name);if(kind)total[kind]+=line.quantity;else total.other+=line.quantity;}
  return ([[total.hinge,'bisagra','bisagras'],[total.runner,'par de correderas','pares de correderas'],[total.handle,'tirador','tiradores'],[total.other,'agregado a mano','agregados a mano']] as const)
    .filter(([count])=>count>0).map(([count,one,many])=>`${count.toLocaleString('es-AR')} ${count===1?one:many}`);
}

/** «Puerta ×2: 3 c/u» para la columna de origen. */
export function sourceText(source:HardwareSource):string{
  const count=source.quantity/source.perPiece;
  return `${source.piece.name}${count>1?` ×${count}`:''}${source.perPiece>1?`: ${source.perPiece} c/u`:''}`;
}

/** Piezas que por su forma y posición parecen puerta o frente de cajón (la misma clasificación de Sugerencias de
 * nombres, con el frente confirmado) pero su nombre no lo dice y no se eligió nada para ellas en Piezas. Una por fila
 * del listado y función. 0.8.49: ni la trasera («Contrafrente», «Fondo») ni otra pieza de un cajón que ya tiene frente. `unconfirmed`: muebles sin frente confirmado, donde no se puede sugerir. */
export type ShapeSuggestion={key:string;piece:CutlistPiece;ids:string[];role:HardwareRole;reason:string};
export function shapeSuggestions(furniture:Furniture[],rows:CutlistPiece[],roles:HardwareRoles={}):{suggestions:ShapeSuggestion[];unconfirmed:string[]}{
  const rowOf=new Map(rows.flatMap(row=>row.ids.map(id=>[id,row] as const))),found=new Map<string,ShapeSuggestion>(),unconfirmed:string[]=[];
  for(const f of furniture){
    if(!rows.some(row=>row.furnitureId===f.id))continue;
    const orientation=f.naming?.reference;
    if(!orientation?.confirmed){unconfirmed.push(rows.find(row=>row.furnitureId===f.id)!.furnitureName);continue;}
    const fronts=f.pieces.flatMap(({id})=>{const row=rowOf.get(id),own=row&&(roles[id]||hardwareRole(row.name))==='drawer';const range=own?pieceRanges(f,id):null;return range?[{range,group:id.slice(0,id.lastIndexOf('/')+1)}]:[];});
    // Del mismo cajón: dentro del grupo donde está el frente (o del mueble, si el frente está suelto).
    const solved=(id:string)=>{const range=fronts.length?pieceRanges(f,id):null;return !!range&&fronts.some(front=>id.startsWith(front.group)&&covers(front.range,range));};
    for(const proposal of nameSuggestions(f,orientation,true)){
      const role=hardwareRole(proposal.base);
      if(!role)continue;
      for(const id of proposal.ids){
        const row=rowOf.get(id);
        if(!row||roles[id]||hardwareRole(row.name)||BACK.test(plain(row.name))||solved(id))continue;
        const key=`${row.id}:${role}`,entry=found.get(key);
        // Solo la primera frase: el resto del motivo habla de nombres, no de herrajes.
        if(entry)entry.ids.push(id);else found.set(key,{key,piece:row,ids:[id],role,reason:proposal.reason.split(/(?<=\.)\s/)[0]});
      }
    }
  }
  return {suggestions:[...found.values()],unconfirmed};
}

// --- Herrajes agregados a mano (0.8.41) ------------------------------------------------------------------------
/** Línea agregada a mano en el módulo Herrajes, con su ficha de la biblioteca si sigue activa. 0.8.50: las correderas van
 * por par, como las calculadas. */
export type ManualLine={id:string;name:string;quantity:number;unit:'u'|'par';ficha:HardwareFicha|null;catalogId:string|null};
/** Fichas de herraje que se pueden elegir al agregar (activas, ordenadas por nombre; la favorita primero). */
export const hardwareFichas=(items:HardwareCatalogItem[])=>items.filter(item=>item.kind==='hardware')
  .sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)||a.name.localeCompare(b.name,'es'));
/** Lo agregado a mano de un mueble: el nombre de la ficha manda si sigue en la biblioteca; si no, el guardado. */
export function manualLines(rows:readonly ManualHardware[]|undefined,catalog:HardwareCatalogItem[]=[]):ManualLine[]{
  const byId=new Map(catalog.filter(item=>item.kind==='hardware').map(item=>[item.id,item]));
  return (rows||[]).map(row=>{const item=row.catalogId?byId.get(row.catalogId):undefined;
    const name=item?.name||row.name;
    return {id:row.id,name,quantity:row.quantity,unit:runnerName(name)?'par':'u',ficha:item?{id:item.id,name:item.name,sku:item.sku||null}:null,catalogId:row.catalogId||null};});
}
/** El mismo herraje que una línea calculada: va en su renglón, como en la hoja A4 (0.8.50). */
export const sameHardware=(line:HardwareLine,manual:ManualLine)=>(line.ficha?.name||line.name)===manual.name&&line.unit===manual.unit&&!(manual.catalogId&&!manual.ficha);
/** Cantidad válida para guardar: entero de 1 a MANUAL_HARDWARE_QUANTITY_MAX; null si no lo es. */
export function manualQuantity(value:string|number):number|null{
  const number=typeof value==='number'?value:Number(String(value).trim().replace(',','.'));
  return Number.isInteger(number)&&number>=1&&number<=MANUAL_HARDWARE_QUANTITY_MAX?number:null;
}
/** Nombre libre válido: sin espacios de más, de 1 a 80 caracteres y sin caracteres de control. */
export function manualName(value:string):string|null{
  const text=value.replace(/\s+/g,' ').trim();
  return text&&text.length<=80&&!/[\x00-\x1f]/.test(text)?text:null;
}
let manualSequence=0;
/** Identificador corto para una línea nueva (letras, números y guiones, como pide guide_store.rb). */
export const newManualId=()=>`h${Date.now().toString(36)}${(manualSequence++).toString(36)}${Math.floor(Math.random()*1296).toString(36)}`;
/** Agrega una línea: con ficha, suma a la misma ficha si ya estaba; sin ficha, a la del mismo nombre. */
export function addManual(rows:readonly ManualHardware[]|undefined,entry:{name:string;quantity:number;catalogId?:string},id=newManualId()):ManualHardware[]{
  const list=[...(rows||[])];
  const same=list.findIndex(row=>entry.catalogId?row.catalogId===entry.catalogId:!row.catalogId&&row.name.toLocaleLowerCase('es')===entry.name.toLocaleLowerCase('es'));
  if(same>=0){list[same]={...list[same],quantity:Math.min(MANUAL_HARDWARE_QUANTITY_MAX,list[same].quantity+entry.quantity)};return list;}
  if(list.length>=MANUAL_HARDWARE_MAX)throw new Error(`Un mueble admite hasta ${MANUAL_HARDWARE_MAX} herrajes agregados.`);
  return [...list,{id,name:entry.name,quantity:entry.quantity,...(entry.catalogId?{catalogId:entry.catalogId}:{})}];
}
