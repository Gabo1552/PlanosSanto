// Estado de herrajes que comparten Piezas (CSV y paquete de obra) y el módulo Herrajes (0.8.41): fichas de la
// biblioteca, lo elegido por pieza (puerta, frente de cajón o ninguno, guardado en el modelo), lo dibujado en el modelo
// y el lado de las bisagras. Las acciones Ruby son las de 0.8.36 a 0.8.39; acá solo se leen y se avisan los cambios.
import {useCallback,useEffect,useState,type SetStateAction} from 'react';
import {request} from './bridge';
import type {Furniture} from '../../lib/model';
import type {CutlistData,CutlistPiece} from './cutlistModel';
import {PART_OF,activeCatalog,hardwareRole,type HardwareCatalogItem,type HardwareChoice,type HardwareRoles,type HardwareSetup,type HardwareSetups} from './hardwareModel';
import type {HardwarePlacement,HingeSide} from './hardwarePlacement';
import type {A4HardwareSource} from './a4Hardware';
import {AMOUNTS_CHANGED,savedAmounts,type Amounts} from './amounts';
import {HANDLES_CHANGED,handleChoice,savedHandles,type HandlePrefs} from './handles';
import {ledsIn,validLeds,type LedRun} from './led';
export {validLeds};

/** Un pedido de colocar: todo lo de ese mueble. */
export type PlaceRequest={id:string;placements:HardwarePlacement[]};
/** Herrajes dibujados en el modelo, por mueble (HardwareModel.status en Ruby). `orphan` (0.8.55): ese mueble ya no está. */
export type HardwareStatus={furnitureId:string;furnitureName:string;hinges:number;runners:number;/** 0.8.63: rieles de puertas corredizas, solo si hay. */rails?:number;/** 0.8.65: pistones, y con qué tipo y altura se dibujó cada cajón y cada pistón ('' antes de esta versión). */pistons?:number;specs?:Record<string,string>;/** 0.9.3: tiradores y cerraduras, y cómo se dibujó el de cada pieza; solo si hay. */handles?:number;locks?:number;handleSpecs?:Record<string,string>;lockSpecs?:Record<string,string>;sides:Record<string,HingeSide>;/** 0.8.66: codo con que se dibujaron las bisagras de cada puerta, si no es 0. */codos?:Record<string,number>;/** 0.8.61: altura de cada bisagra dibujada, desde el canto de abajo de su puerta. */heights?:Record<string,number[]>;/** 0.9.3: los tramos de LED puestos con la herramienta Herrajes, solo si hay. */leds?:LedRun[];orphan?:boolean};
export type HardwareStatusReply={status:HardwareStatus[];roles:HardwareRoles;setups?:HardwareSetups};
/** 0.8.65: lo que cambia por pieza; null saca ese dato (vuelve lo automático o «sin definir»). */
export type SetupChanges=Record<string,{[K in keyof HardwareSetup]?:HardwareSetup[K]|null}>;
export const validSetups=(value:unknown):HardwareSetups=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).filter(([,setup])=>setup&&typeof setup==='object'&&!Array.isArray(setup))) as HardwareSetups:{};
export const changedSetups=(setups:HardwareSetups,changes:SetupChanges):HardwareSetups=>{
  const next={...setups};
  for(const [id,change] of Object.entries(changes)){const own=Object.fromEntries(Object.entries({...next[id],...change}).filter(([,value])=>value!=null)) as HardwareSetup;if(Object.keys(own).length)next[id]=own;else delete next[id];}
  return next;
};
export const defaultChooseSetup=(changes:SetupChanges)=>request<{setups?:unknown}>('hardware_setup',{changes}).then(result=>({setups:validSetups(result?.setups)}));

export const validRoles=(value:unknown):HardwareRoles=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value as Record<string,unknown>).filter(([,role])=>typeof role==='string'&&(['door','drawer','sliding','none'].includes(role)||role.startsWith(PART_OF)))) as HardwareRoles:{};
export const defaultHardwareStatus=()=>request<{status?:HardwareStatus[];roles?:unknown;setups?:unknown}>('hardware_status').then(result=>({status:Array.isArray(result?.status)?result.status:[],roles:validRoles(result?.roles),setups:validSetups(result?.setups)}));
export const defaultChooseHardware=(pieceIds:string[],role:HardwareChoice|null)=>request<{roles?:unknown}>('hardware_role',{pieceIds,role}).then(result=>({roles:validRoles(result?.roles)}));
export const defaultPlaceHardware=(furniture:PlaceRequest[])=>request<{placed:number;status:HardwareStatus[]}>('hardware_place',{furniture});
/** 0.8.63 «Poner tocando»: prende y apaga la herramienta Herrajes de SketchUp, la misma de la barra. */
export const defaultStartPick=()=>request<unknown>('hardware_pick_start');
export const defaultStopPick=()=>request<unknown>('smart_tool_stop');
export const defaultRemoveHardware=(furnitureIds:string[])=>request<{removed:number;status:HardwareStatus[]}>('hardware_remove',{furnitureIds});
/** 0.9.3: saca solo el LED de esas piezas (una operación); los demás herrajes quedan. */
export const defaultRemoveLed=(pieceIds:string[])=>request<{removed:number;status:HardwareStatus[]}>('hardware_led_remove',{pieceIds});
// Las fichas archivadas se guardan aparte (`material_extras`) y `catalog_load` las trae: se sacan antes de emparejar.
export const defaultLoadCatalog=async()=>{
  const [library,extras]=await Promise.all([request<{catalog?:{items?:HardwareCatalogItem[]}}>('catalog_load'),request<{archivedIds?:unknown}>('material_extras').catch(()=>undefined)]);
  const archived=Array.isArray(extras?.archivedIds)?extras.archivedIds.filter((id):id is string=>typeof id==='string'):[];
  return activeCatalog(Array.isArray(library?.catalog?.items)?library.catalog.items:[],archived);
};

/** 0.8.63: lo dibujado en ese mueble: lo que colocó la ventana y lo que puso la herramienta Herrajes en un módulo de adentro. */
export function placedIn(status:readonly HardwareStatus[],furnitureId:string):HardwareStatus|undefined{
  const rows=status.filter(row=>row.furnitureId===furnitureId||row.furnitureId.startsWith(`${furnitureId}/`));
  if(rows.length<2&&rows[0]?.furnitureId===furnitureId)return rows[0];
  if(!rows.length)return undefined;
  const sum=(key:'hinges'|'runners'|'rails'|'pistons'|'handles'|'locks')=>rows.reduce((total,row)=>total+(row[key]||0),0),rails=sum('rails'),pistons=sum('pistons'),handles=sum('handles'),locks=sum('locks'),leds=ledsIn(rows);
  return {furnitureId,furnitureName:rows[0].furnitureName,hinges:sum('hinges'),runners:sum('runners'),...(rails?{rails}:{}),...(pistons?{pistons}:{}),...(handles?{handles,handleSpecs:Object.assign({},...rows.map(row=>row.handleSpecs))}:{}),...(locks?{locks,lockSpecs:Object.assign({},...rows.map(row=>row.lockSpecs))}:{}),...(leds.length?{leds}:{}),specs:Object.assign({},...rows.map(row=>row.specs)),sides:Object.assign({},...rows.map(row=>row.sides)),codos:Object.assign({},...rows.map(row=>row.codos)),heights:Object.assign({},...rows.map(row=>row.heights))};
}

/** La pieza lleva herrajes: elegida como puerta o frente de cajón o, sin elección, por su nombre. */
export const pieceHasRole=(piece:CutlistPiece,roles:HardwareRoles)=>piece.ids.some(id=>['door','drawer','sliding'].includes(roles[id])||(!roles[id]&&!!hardwareRole(piece.name)));

/** 0.8.58: hay herrajes para calcular: una puerta, un frente de cajón o un estante marcado como regulable en Planos A4. */
export const hasHardware=(pieces:readonly CutlistPiece[],roles:HardwareRoles,furniture:readonly Pick<Furniture,'shelfHoles'>[]=[])=>{
  const shelves=new Set(furniture.flatMap(f=>f.shelfHoles?.shelves.map(shelf=>shelf.pieceId)||[]));
  return pieces.some(piece=>pieceHasRole(piece,roles)||piece.ids.some(id=>shelves.has(id)));
};

/** FUN-06: el lado de las bisagras elegido en esta sesión vive fuera del panel, para que no se pierda al ir a otro
 * módulo y volver (el modelo solo guarda el lado de lo ya colocado). Por pieza física; dura lo que dura el diálogo. */
let sessionSides:Record<string,HingeSide>={},sessionModel:string|undefined;
/** 0.8.63: el lado dibujado de cada puerta la última vez que se leyó; sin leer todavía, undefined. */
let sessionDrawn:Record<string,HingeSide>|undefined;
const drawnSides=(status:readonly HardwareStatus[]):Record<string,HingeSide>=>Object.assign({},...status.map(row=>row.sides));
/** Las puertas que se dibujaron o cambiaron de lado en SketchUp desde esa lectura: eso es lo último que se eligió. */
const redrawn=(now:Record<string,HingeSide>)=>sessionDrawn?Object.fromEntries(Object.entries(now).filter(([id,side])=>sessionDrawn![id]!==side)):{};
/** 0.8.50: el herraje a medio escribir de cada mueble tampoco se pierde al ir a otro módulo y volver. */
export type HardwareDraft={choice:string;name:string;quantity:string};
const sessionDrafts=new Map<string,HardwareDraft>();
export const hardwareDraft=(furnitureId:string)=>sessionDrafts.get(furnitureId);
export const keepHardwareDraft=(furnitureId:string,draft?:HardwareDraft)=>{if(draft)sessionDrafts.set(furnitureId,draft);else sessionDrafts.delete(furnitureId);};
/** 0.8.55: «Por mueble» o «Lista de compra», para volver a la misma vista después de cargar una ficha en Materiales. */
export type HardwareView='furniture'|'shopping';
let sessionView:HardwareView='furniture';
export const hardwareView=()=>sessionView;
export const keepHardwareView=(view:HardwareView)=>{sessionView=view;};
/** Solo para pruebas: olvida los lados elegidos en la sesión. */
export const resetSessionSides=()=>{sessionSides={};sessionDrawn=undefined;sessionDrafts.clear();sessionModel=undefined;sessionView='furniture';};
/** Los ids de pieza son del modelo analizado: al analizar otro modelo (otro GUID) se olvidan los lados elegidos. */
export const scopeSessionSides=(modelGuid:string|undefined)=>{if(!modelGuid||modelGuid===sessionModel)return;if(sessionModel!==undefined){sessionSides={};sessionDrawn=undefined;sessionDrafts.clear();}sessionModel=modelGuid;};
/** Solo para pruebas: los lados elegidos en la sesión. */
export const sessionSidesSnapshot=()=>({...sessionSides});
/** Solo para pruebas: elige un lado como lo haría el panel. */
export const rememberSessionSide=(id:string,side:HingeSide)=>{sessionSides={...sessionSides,[id]:side};};

export type HardwareStateOptions={hardwareStatus:()=>Promise<HardwareStatusReply>;loadCatalog:()=>Promise<HardwareCatalogItem[]>;
  /** Leer la biblioteca aunque ninguna pieza lleve herrajes (lo agregado a mano o el selector de fichas la necesitan). */
  wantCatalog?:boolean;
  /** 0.8.58: los muebles generados, para contar también los soportes de los estantes regulables. */
  furniture?:readonly Furniture[]};
export function useHardwareState(data:CutlistData|undefined,{hardwareStatus,loadCatalog,wantCatalog=false,furniture}:HardwareStateOptions){
  // Fichas de la biblioteca: sin ellas los herrajes salen igual, con el nombre genérico y el aviso «Sin ficha».
  const [catalog,setCatalog]=useState<HardwareCatalogItem[]>([]);
  // Lo dibujado en el modelo, el lado de las bisagras elegido por puerta y lo elegido por pieza.
  const [placed,setPlacedState]=useState<HardwareStatus[]>([]),[sides,setSidesState]=useState<Record<string,HingeSide>>(()=>sessionSides),[roles,setRoles]=useState<HardwareRoles>({}),[setups,setSetups]=useState<HardwareSetups>({});
  const setPlaced=useCallback((status:HardwareStatus[])=>{sessionDrawn=drawnSides(status);setPlacedState(status);},[]);
  const setSides=useCallback((update:SetStateAction<Record<string,HingeSide>>)=>setSidesState(old=>{const next=typeof update==='function'?update(old):update;sessionSides=next;return next;}),[]);
  // Lo elegido se lee con cada listado: hasta tenerlo, lo que depende de los herrajes (CSV, paquete, colocar) espera.
  const [rolesState,setRolesState]=useState<{ready:boolean;error:string}>({ready:false,error:''});
  const needsHardware=!!data&&(hasHardware(data.pieces,roles,furniture)||ledsIn(placed).length>0);
  const catalogNeeded=needsHardware||wantCatalog;
  useEffect(()=>{
    if(!data||!catalogNeeded)return;
    let live=true;
    loadCatalog().then(items=>{if(live)setCatalog(items);},()=>{});
    return()=>{live=false;};
  },[catalogNeeded,data,loadCatalog]);
  // Lo ya colocado, aunque ya no queden puertas ni cajones (para poder quitarlo). Trae el lado de cada puerta; lo que
  // se eligió en esta sesión manda.
  useEffect(()=>{
    if(!data)return;
    let live=true;
    setRolesState({ready:false,error:''});
    hardwareStatus().then(({status,roles:chosen,setups:kept})=>{if(!live)return;const now=drawnSides(status),moved=redrawn(now);setPlaced(status);setRoles(chosen);setSetups(kept||{});setRolesState({ready:true,error:''});setSides(old=>({...now,...old,...moved}));},
      // Sin poder leer lo elegido, los herrajes salen por el nombre: no se usa lo leído antes (podía estar viejo).
      value=>{if(live){setRoles({});setSetups({});setRolesState({ready:false,error:`No se pudo leer lo elegido para los herrajes: ${value instanceof Error?value.message:String(value)}`});}});
    return()=>{live=false;};
  },[data,hardwareStatus,setPlaced,setSides]);
  // Deshacer o Rehacer en SketchUp: Ruby avisa el estado nuevo.
  useEffect(()=>{
    const changed=(event:Event)=>{const detail=(event as CustomEvent<{status?:HardwareStatus[];roles?:unknown;setups?:unknown}>).detail;if(Array.isArray(detail?.status)){
      // 0.8.63: el lado de una puerta que se acaba de tocar en SketchUp vale como elegirlo acá; el de las demás no cambia.
      const moved=redrawn(drawnSides(detail.status));
      if(Object.keys(moved).length)setSides(old=>({...old,...moved}));
      setPlaced(detail.status);}if(detail?.roles)setRoles(validRoles(detail.roles));if(detail?.setups)setSetups(validSetups(detail.setups));};
    window.addEventListener('planos-santo-hardware-changed',changed);return()=>window.removeEventListener('planos-santo-hardware-changed',changed);
  },[setPlaced,setSides]);
  return {catalog,placed,setPlaced,sides,setSides,roles,setRoles,setups,setSetups,rolesState,needsHardware,hasRole:(piece:CutlistPiece)=>pieceHasRole(piece,roles)};
}

/** FUN-07 (0.8.44): lo que el bloque «Herrajes» del PDF A4 necesita: lo elegido por pieza y las fichas. Si no se puede
 * leer lo elegido, los herrajes salen por el nombre de cada pieza, como el CSV; sin fichas, con el nombre genérico.
 * Nunca falla. */
export async function loadA4Hardware(hardwareStatus:()=>Promise<HardwareStatusReply>=defaultHardwareStatus,loadCatalog:()=>Promise<HardwareCatalogItem[]>=defaultLoadCatalog):Promise<A4HardwareSource>{
  // El lado dibujado y, sobre ese, el elegido en esta sesión: los mismos que usa Herrajes.
  const [{roles,setups,sides,leds},catalog]=await Promise.all([hardwareStatus().then(reply=>({roles:reply.roles,setups:reply.setups||{},sides:{...drawnSides(reply.status),...sessionSides},leds:ledsIn(reply.status)}),()=>({roles:{},setups:{},sides:{...sessionSides},leds:[] as LedRun[]})),loadCatalog().catch(()=>[] as HardwareCatalogItem[])]);
  return {roles,catalog,setups,sides,...(leds.length?{leds}:{}),amounts:savedAmounts(),handles:handleChoice(savedHandles(),catalog)};
}
/** Lo mismo para la vista previa de la hoja: se lee al mostrarla y otra vez si Deshacer o Rehacer cambian lo elegido. */
export function useA4Hardware(active:boolean,load:()=>Promise<A4HardwareSource>=loadA4Hardware){
  const [value,setValue]=useState<A4HardwareSource>();
  useEffect(()=>{
    if(!active)return;
    let live=true;
    const read=()=>{void load().then(next=>{if(live)setValue(next);});};
    read();window.addEventListener('planos-santo-hardware-changed',read);window.addEventListener(AMOUNTS_CHANGED,read);window.addEventListener(HANDLES_CHANGED,read);
    return()=>{live=false;window.removeEventListener(HANDLES_CHANGED,read);window.removeEventListener(AMOUNTS_CHANGED,read);window.removeEventListener('planos-santo-hardware-changed',read);};
  },[active,load]);
  return value;
}
/** 0.9.1: lo elegido en Herrajes por pieza, para controlar las medidas. `reading` cambia con cada lectura del modelo. */
export function useHardwareChoices(active:boolean,reading:string,load:()=>Promise<HardwareStatusReply>=defaultHardwareStatus){
  const [value,setValue]=useState<{roles:HardwareRoles;setups:HardwareSetups}>({roles:{},setups:{}});
  useEffect(()=>{
    if(!active||!reading)return;
    let live=true;
    const read=()=>{void load().then(({roles,setups})=>{if(live)setValue({roles,setups:setups||{}});},()=>{/* queda lo último leído */});};
    read();window.addEventListener('planos-santo-hardware-changed',read);
    return()=>{live=false;window.removeEventListener('planos-santo-hardware-changed',read);};
  },[active,reading,load]);
  return value;
}
/** 0.8.72: las cantidades del taller, al día aunque se cambien en otra sección. */
export function useAmounts():Amounts{
  const [value,setValue]=useState(savedAmounts);
  useEffect(()=>{const read=()=>setValue(savedAmounts());window.addEventListener(AMOUNTS_CHANGED,read);return()=>window.removeEventListener(AMOUNTS_CHANGED,read);},[]);
  return value;
}
/** 0.9.3: el tirador de la obra, al día aunque se cambie en otra sección. */
export function useHandles():HandlePrefs{
  const [value,setValue]=useState(savedHandles);
  useEffect(()=>{const read=()=>setValue(savedHandles());window.addEventListener(HANDLES_CHANGED,read);return()=>window.removeEventListener(HANDLES_CHANGED,read);},[]);
  return value;
}
/** Avisa a SketchUp qué tirador se usa, para la herramienta de tocar. */
export const defaultSendHandles=(handles:{centers:number;color:string;handles:boolean})=>request<unknown>('hardware_handles',handles);
