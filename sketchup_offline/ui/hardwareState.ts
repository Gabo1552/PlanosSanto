// Estado de herrajes que comparten Piezas (CSV y paquete de obra) y el módulo Herrajes (0.8.41): fichas de la
// biblioteca, lo elegido por pieza (puerta, frente de cajón o ninguno, guardado en el modelo), lo dibujado en el modelo
// y el lado de las bisagras. Las acciones Ruby son las de 0.8.36 a 0.8.39; acá solo se leen y se avisan los cambios.
import {useCallback,useEffect,useState,type SetStateAction} from 'react';
import {request} from './bridge';
import type {CutlistData,CutlistPiece} from './cutlistModel';
import {activeCatalog,hardwareRole,type HardwareCatalogItem,type HardwareChoice,type HardwareRoles} from './hardwareModel';
import type {HardwarePlacement,HingeSide} from './hardwarePlacement';

/** Herrajes dibujados en el modelo, por mueble (HardwareModel.status en Ruby). */
export type HardwareStatus={furnitureId:string;furnitureName:string;hinges:number;runners:number;sides:Record<string,HingeSide>};
export type HardwareStatusReply={status:HardwareStatus[];roles:HardwareRoles};

export const validRoles=(value:unknown):HardwareRoles=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value as Record<string,unknown>).filter(([,role])=>role==='door'||role==='drawer'||role==='none')) as HardwareRoles:{};
export const defaultHardwareStatus=()=>request<{status?:HardwareStatus[];roles?:unknown}>('hardware_status').then(result=>({status:Array.isArray(result?.status)?result.status:[],roles:validRoles(result?.roles)}));
export const defaultChooseHardware=(pieceIds:string[],role:HardwareChoice|null)=>request<{roles?:unknown}>('hardware_role',{pieceIds,role}).then(result=>({roles:validRoles(result?.roles)}));
export const defaultPlaceHardware=(furniture:{id:string;placements:HardwarePlacement[]}[])=>request<{placed:number;status:HardwareStatus[]}>('hardware_place',{furniture});
export const defaultRemoveHardware=(furnitureIds:string[])=>request<{removed:number;status:HardwareStatus[]}>('hardware_remove',{furnitureIds});
// Las fichas archivadas se guardan aparte (`material_extras`) y `catalog_load` las trae: se sacan antes de emparejar.
export const defaultLoadCatalog=async()=>{
  const [library,extras]=await Promise.all([request<{catalog?:{items?:HardwareCatalogItem[]}}>('catalog_load'),request<{archivedIds?:unknown}>('material_extras').catch(()=>undefined)]);
  const archived=Array.isArray(extras?.archivedIds)?extras.archivedIds.filter((id):id is string=>typeof id==='string'):[];
  return activeCatalog(Array.isArray(library?.catalog?.items)?library.catalog.items:[],archived);
};

/** La pieza lleva herrajes: elegida como puerta o frente de cajón o, sin elección, por su nombre. */
export const pieceHasRole=(piece:CutlistPiece,roles:HardwareRoles)=>piece.ids.some(id=>roles[id]==='door'||roles[id]==='drawer'||(!roles[id]&&!!hardwareRole(piece.name)));

/** FUN-06: el lado de las bisagras elegido en esta sesión vive fuera del panel, para que no se pierda al ir a otro
 * módulo y volver (el modelo solo guarda el lado de lo ya colocado). Por pieza física; dura lo que dura el diálogo. */
let sessionSides:Record<string,HingeSide>={},sessionModel:string|undefined;
/** Solo para pruebas: olvida los lados elegidos en la sesión. */
export const resetSessionSides=()=>{sessionSides={};sessionModel=undefined;};
/** Los ids de pieza son del modelo analizado: al analizar otro modelo (otro GUID) se olvidan los lados elegidos. */
export const scopeSessionSides=(modelGuid:string|undefined)=>{if(!modelGuid||modelGuid===sessionModel)return;if(sessionModel!==undefined)sessionSides={};sessionModel=modelGuid;};
/** Solo para pruebas: los lados elegidos en la sesión. */
export const sessionSidesSnapshot=()=>({...sessionSides});
/** Solo para pruebas: elige un lado como lo haría el panel. */
export const rememberSessionSide=(id:string,side:HingeSide)=>{sessionSides={...sessionSides,[id]:side};};

export type HardwareStateOptions={hardwareStatus:()=>Promise<HardwareStatusReply>;loadCatalog:()=>Promise<HardwareCatalogItem[]>;
  /** Leer la biblioteca aunque ninguna pieza lleve herrajes (lo agregado a mano o el selector de fichas la necesitan). */
  wantCatalog?:boolean};
export function useHardwareState(data:CutlistData|undefined,{hardwareStatus,loadCatalog,wantCatalog=false}:HardwareStateOptions){
  // Fichas de la biblioteca: sin ellas los herrajes salen igual, con el nombre genérico y el aviso «Sin ficha».
  const [catalog,setCatalog]=useState<HardwareCatalogItem[]>([]);
  // Lo dibujado en el modelo, el lado de las bisagras elegido por puerta y lo elegido por pieza.
  const [placed,setPlaced]=useState<HardwareStatus[]>([]),[sides,setSidesState]=useState<Record<string,HingeSide>>(()=>sessionSides),[roles,setRoles]=useState<HardwareRoles>({});
  const setSides=useCallback((update:SetStateAction<Record<string,HingeSide>>)=>setSidesState(old=>{const next=typeof update==='function'?update(old):update;sessionSides=next;return next;}),[]);
  // Lo elegido se lee con cada listado: hasta tenerlo, lo que depende de los herrajes (CSV, paquete, colocar) espera.
  const [rolesState,setRolesState]=useState<{ready:boolean;error:string}>({ready:false,error:''});
  const needsHardware=!!data?.pieces.some(piece=>pieceHasRole(piece,roles));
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
    hardwareStatus().then(({status,roles:chosen})=>{if(!live)return;setPlaced(status);setRoles(chosen);setRolesState({ready:true,error:''});setSides(old=>({...Object.assign({},...status.map(row=>row.sides)),...old}));},
      // Sin poder leer lo elegido, los herrajes salen por el nombre: no se usa lo leído antes (podía estar viejo).
      value=>{if(live){setRoles({});setRolesState({ready:false,error:`No se pudo leer lo elegido para los herrajes: ${value instanceof Error?value.message:String(value)}`});}});
    return()=>{live=false;};
  },[data,hardwareStatus,setSides]);
  // Deshacer o Rehacer en SketchUp: Ruby avisa el estado nuevo.
  useEffect(()=>{
    const changed=(event:Event)=>{const detail=(event as CustomEvent<{status?:HardwareStatus[];roles?:unknown}>).detail;if(Array.isArray(detail?.status))setPlaced(detail.status);if(detail?.roles)setRoles(validRoles(detail.roles));};
    window.addEventListener('planos-santo-hardware-changed',changed);return()=>window.removeEventListener('planos-santo-hardware-changed',changed);
  },[]);
  return {catalog,placed,setPlaced,sides,setSides,roles,setRoles,rolesState,needsHardware,hasRole:(piece:CutlistPiece)=>pieceHasRole(piece,roles)};
}
