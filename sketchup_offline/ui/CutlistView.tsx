import {useCallback,useEffect,useId,useMemo,useRef,useState,type KeyboardEvent as ReactKeyboardEvent,type ReactNode} from 'react';
import {changePieceGrain,request,type PieceGrainMode,type PieceGrainResult} from './bridge';
import HelpPopover from './HelpPopover';
import {DEFAULT_OPTIONS,KIND_LABELS,buildEdgeSections,buildSections,cutlistCsv,designationDetail,filterPieces,finalMm,focusLabel,formatM2,formatM3,formatMetres,formatMm,grainCell,grainNote,grainNotice,
  highlightNotice,nextFocus,parseOptions,rowLetter,sectionTitle,stripDesignation,summaryRows,
  type CutlistData,type CutlistEdgeSection,type CutlistHighlight,type CutlistOptions,type CutlistPiece,type CutlistSection,type SummaryKind,type SummaryRow} from './cutlistModel';
import {HARDWARE_RULES,activeCatalog,computeHardware,hardwareRole,shapeSuggestions,sourceText,type HardwareCatalogItem,type HardwareChoice,type HardwareLine,type HardwareRoles} from './hardwareModel';
import {planFurniture,type HardwarePlacement,type HingeSide} from './hardwarePlacement';
import {buildObra,obraNameIssues} from './obra';
import type {Furniture} from '../../lib/model';
import release from '../version.json';
import './cutlist.css';

// Pestaña «Piezas»: listado de partes de los muebles generados. Arriba, un resumen por material (placas,
// cantos y lo que no tiene tipo); debajo, una sección por material con sus piezas o sus tiras de canto.
// Solo lectura: Generar vuelve a leer, Imprimir usa la impresión del diálogo y Exportar escribe un CSV.
// 0.8.20: clic en una fila del resumen → su sección; clic en una pieza o tira → SketchUp la selecciona y la encuadra
// (todas las instancias de la fila; otro clic o ← → las recorre de a una) y «Volver a la vista anterior» deshace la vista.
export type CutlistViewProps={
  /** Hay guías generadas: sin ellas no se pide nada a Ruby. */
  ready:boolean;
  /** Fuente de datos; por defecto la acción Ruby `cutlist`. */
  load?:()=>Promise<CutlistData>;
  /** Guardado del CSV; por defecto la acción Ruby `cutlist_csv` (diálogo nativo para elegir el archivo). */
  saveCsv?:(csv:string,modelName:string)=>Promise<{path?:string;cancelled?:boolean}>;
  /** Clic en una pieza o tira: todas las instancias de la fila (o una, con `focus`). Por defecto la acción Ruby
   * `piece_highlight` con encuadre: selecciona, mueve la cámara y dibuja el contorno. */
  highlight?:(pieceIds:string[],focus:number|null)=>Promise<CutlistHighlight>;
  /** «Volver a la vista anterior»: cámara, grupo abierto y selección de antes de mirar piezas (`piece_highlight_restore`). */
  restoreView?:()=>Promise<{restored?:boolean}>;
  onGoToFurniture?:()=>void;
  onConfirmFront?:(id:string)=>void;
  /** Lápiz: abre la ficha de la biblioteca en Materiales. */
  onCreateMaterial?:(modelMaterialId:string)=>void;
  onEditMaterial?:(catalogId:string)=>void;
  onOptimizeMaterial?:(catalogId:string,thicknessMm:number)=>void;
  onDataLoaded?:(data:CutlistData)=>void;
  /** 0.8.20: «Agregar 16 mm a la ficha» (espesor fuera de la lista); por defecto la acción Ruby `catalog_add_thickness`. */
  addThickness?:(catalogId:string,thicknessMm:number)=>Promise<unknown>;
  /** 0.8.26: «Girar veta 90°» y «Veta automática» de una fila (todas sus piezas); por defecto la acción Ruby `piece_grain`. */
  changeGrain?:(ids:string[],mode:PieceGrainMode)=>Promise<PieceGrainResult>;
  /** 0.8.35 «Paquete de obra»: los muebles generados (matriz mundo y caja de cada pieza). Sin ellos el botón queda inactivo. */
  obraFurniture?:Furniture[];
  /** Guardado del paquete; por defecto la acción Ruby `obra_json` (compara con el modelo y abre el diálogo). */
  saveObra?:(json:string,modelName:string)=>Promise<{path?:string;cancelled?:boolean}>;
  /** 0.8.36: fichas de la biblioteca para nombrar los herrajes calculados; por defecto la acción Ruby `catalog_load`. */
  loadCatalog?:()=>Promise<HardwareCatalogItem[]>;
  /** 0.8.37 Herrajes en 3D: lo colocado (`hardware_status`), colocar (`hardware_place`) y quitar (`hardware_remove`). */
  hardwareStatus?:()=>Promise<{status:HardwareStatus[];roles:HardwareRoles}>;
  /** 0.8.39: elegir puerta, frente de cajón o ninguno para esas piezas (`hardware_role`, guardado en el modelo); null quita la elección. */
  chooseHardware?:(pieceIds:string[],role:HardwareChoice|null)=>Promise<{roles:HardwareRoles}>;
  placeHardware?:(furniture:{id:string;placements:HardwarePlacement[]}[])=>Promise<{placed:number;status:HardwareStatus[]}>;
  removeHardware?:(furnitureIds:string[])=>Promise<{removed:number;status:HardwareStatus[]}>;
};
/** Herrajes dibujados en el modelo, por mueble (HardwareModel.status en Ruby). */
export type HardwareStatus={furnitureId:string;furnitureName:string;hinges:number;runners:number;sides:Record<string,HingeSide>};

const defaultLoad=()=>request<CutlistData>('cutlist');
const defaultAddThickness=(id:string,thicknessMm:number)=>request('catalog_add_thickness',{id,thicknessMm});
const defaultSave=(csv:string,modelName:string)=>request<{path?:string;cancelled?:boolean}>('cutlist_csv',{csv,modelName});
const defaultSaveObra=(json:string,modelName:string)=>request<{path?:string;cancelled?:boolean}>('obra_json',{json,modelName});
const defaultHighlight=(pieceIds:string[],focus:number|null)=>request<{highlight?:CutlistHighlight}>('piece_highlight',{pieceIds,...(focus==null?{}:{focus}),frame:true})
  .then(result=>{if(!result?.highlight)throw new Error('Respuesta de resaltado incompatible: actualizá la extensión.');return result.highlight;});
const defaultRestore=()=>request<{restored?:boolean}>('piece_highlight_restore');
// Las fichas archivadas se guardan aparte (`material_extras`) y `catalog_load` las trae: se sacan antes de emparejar.
const validRoles=(value:unknown):HardwareRoles=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value as Record<string,unknown>).filter(([,role])=>role==='door'||role==='drawer'||role==='none')) as HardwareRoles:{};
const defaultHardwareStatus=()=>request<{status?:HardwareStatus[];roles?:unknown}>('hardware_status').then(result=>({status:Array.isArray(result?.status)?result.status:[],roles:validRoles(result?.roles)}));
const defaultChooseHardware=(pieceIds:string[],role:HardwareChoice|null)=>request<{roles?:unknown}>('hardware_role',{pieceIds,role}).then(result=>({roles:validRoles(result?.roles)}));
const defaultPlaceHardware=(furniture:{id:string;placements:HardwarePlacement[]}[])=>request<{placed:number;status:HardwareStatus[]}>('hardware_place',{furniture});
const defaultRemoveHardware=(furnitureIds:string[])=>request<{removed:number;status:HardwareStatus[]}>('hardware_remove',{furnitureIds});
const defaultLoadCatalog=async()=>{
  const [library,extras]=await Promise.all([request<{catalog?:{items?:HardwareCatalogItem[]}}>('catalog_load'),request<{archivedIds?:unknown}>('material_extras').catch(()=>undefined)]);
  const archived=Array.isArray(extras?.archivedIds)?extras.archivedIds.filter((id):id is string=>typeof id==='string'):[];
  return activeCatalog(Array.isArray(library?.catalog?.items)?library.catalog.items:[],archived);
};
/** Clic que cayó en un control propio de la fila (botones, panel de la pieza): no es un clic «en la fila». */
const onControl=(event:{target:EventTarget|null})=>event.target instanceof Element&&!!event.target.closest('button,a,input,select,.cutlist-look');
/** Alto de lo que la ventana deja fijo arriba al hacer scroll (barra de avisos), para no tapar la sección. */
const stickyTop=()=>[...document.querySelectorAll<HTMLElement>('.ux-notices')].reduce((sum,element)=>getComputedStyle(element).position==='sticky'?sum+element.getBoundingClientRect().height:sum,0);
const smooth=()=>{try{return window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto' as const:'smooth' as const;}catch{return 'auto' as const;}};
/** Pieza mostrada en SketchUp: fila, sección, instancias, recorrido y aviso. */
type Look={key:string;group:string;name:string;ids:string[];focus:number|null;state:'busy'|'ok'|'restored'|'error';text:string};
const valid=(value:unknown):value is CutlistData=>!!value&&typeof value==='object'&&Array.isArray((value as CutlistData).pieces)&&Array.isArray((value as CutlistData).sections)
  &&Array.isArray((value as CutlistData).furniture)&&Array.isArray((value as CutlistData).edgeSections);
const plural=(count:number,one:string,many:string)=>`${formatMm(count)} ${count===1?one:many}`;
const OPTIONS_KEY='planos-santo.cutlist.options';
function readOptions(){try{return parseOptions(localStorage.getItem(OPTIONS_KEY));}catch{return {...DEFAULT_OPTIONS};}}

// Íconos propios, trazos simples a 16 px.
const PATHS:Record<string,ReactNode>={
  refresh:<><path d="M13.5 8a5.5 5.5 0 1 1-1.7-4"/><path d="M12.5 1.5v3h-3"/></>,
  print:<><path d="M4.5 6V2h7v4"/><rect x="2" y="6" width="12" height="5.5" rx="1"/><path d="M4.5 9.5h7V14h-7z"/></>,
  export:<><path d="M8 10V2"/><path d="M5 4.5 8 1.5l3 3"/><path d="M3 8v5.5h10V8"/></>,
  options:<><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/></>,
  eye:<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></>,
  eyeOff:<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><path d="M2.5 13.5 13.5 2.5"/></>,
  pencil:<><path d="M10.5 2.5l3 3L6 13H3v-3z"/><path d="M9 4l3 3"/></>,
  more:<><circle cx="8" cy="3.5" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="8" cy="12.5" r=".9"/></>,
  up:<path d="M3.5 10 8 5.5l4.5 4.5"/>,
  prev:<path d="M10 3.5 5.5 8l4.5 4.5"/>,
  next:<path d="M6 3.5 10.5 8 6 12.5"/>,
  back:<><path d="M5.5 3.5 2.5 6.5l3 3"/><path d="M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7"/></>,
  summary:<><path d="M8 14V5.5"/><path d="M4.5 9 8 5.5 11.5 9"/><path d="M3 2h10"/></>,
  down:<path d="M3.5 6 8 10.5 12.5 6"/>,
  warn:<><path d="M8 2 14.5 13.5h-13z"/><path d="M8 6.5v3.2M8 11.6v.1"/></>,
  grain:<><rect x="2" y="3" width="12" height="10" rx="1"/><path d="M4.5 6.5h7M4.5 9.5h7"/></>,
};
function Icon({name}:{name:keyof typeof PATHS}){return <svg className="cutlist-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">{PATHS[name]}</svg>;}
/** Tipo de la fila: placa (capas), canto (rollo) o «?». */
function TypeIcon({kind}:{kind:SummaryKind}){
  const label=KIND_LABELS[kind];
  return <span className={`cutlist-type is-${kind}`} title={label}>
    {kind==='unknown'?<span aria-hidden="true">?</span>:<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">{kind==='hardware'?<><path d="M7 2h6v5l-2 2v8H9V9L7 7z"/><path d="M8 4h4M9 11h2M9 14h2"/></>:kind==='sheet'
      ?<><path d="M3 7.5 10 4l7 3.5-7 3.5z"/><path d="M3 10.5l7 3.5 7-3.5"/><path d="M3 13.5l7 3.5 7-3.5"/></>
      :<><circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r="3.8"/><circle cx="10" cy="10" r="1.3"/></>}</svg>}
    <span className="sr-only">{label}</span></span>;
}
const Dot=({color}:{color:string|null})=><span className={`cutlist-dot${color?'':' is-empty'}`} style={color?{background:color}:undefined} aria-hidden="true"/>;
const Warnings=({items}:{items:string[]})=>items.length?<>{items.map(text=><span key={text} className="cutlist-warn"><Icon name="warn"/>{text}</span>)}</>:null;

/** Nombre del material con su medida: «Placa / 18 mm» o «Canto / 0,45 mm x 22 mm» (en rojo lo aproximado). */
function MaterialName({row}:{row:Pick<SummaryRow,'kind'|'name'|'thicknessMm'|'widthMm'|'widthApprox'>}){
  if(row.kind!=='edge')return <><span className="cutlist-material-name">{row.name}</span>{row.thicknessMm!=null&&<> / <strong>{formatMm(row.thicknessMm)} mm</strong></>}</>;
  const width=row.widthMm==null?null:<strong className={row.widthApprox?'is-approx':undefined} title={row.widthApprox?'Ancho aproximado: espesor de la pieza':undefined}>{formatMm(row.widthMm)} mm</strong>;
  return <><span className="cutlist-material-name">{row.name}</span>{(row.thicknessMm!=null||width)&&<> / {row.thicknessMm!=null&&<strong>{formatMm(row.thicknessMm)} mm</strong>}{row.thicknessMm!=null&&width&&' x '}{width}</>}</>;
}

type MenuItem={label:string;onSelect:()=>void};
/** Menú «⋮» de una sección: botón con lista de acciones, Escape y flechas. */
function SectionMenu({label,items}:{label:string;items:MenuItem[]}){
  const [open,setOpen]=useState(false),id=useId(),trigger=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    list.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const outside=(event:PointerEvent)=>{if(!list.current?.contains(event.target as Node)&&!trigger.current?.contains(event.target as Node))setOpen(false);};
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[open]);
  const key=(event:ReactKeyboardEvent)=>{
    const entries=[...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]')||[])],index=entries.indexOf(document.activeElement as HTMLElement);
    if(event.key==='Escape'||event.key==='Tab'){if(event.key==='Escape')event.preventDefault();setOpen(false);trigger.current?.focus();}
    else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();entries[(index+(event.key==='ArrowDown'?1:entries.length-1))%entries.length]?.focus();}
    else if(event.key==='Home'||event.key==='End'){event.preventDefault();entries[event.key==='Home'?0:entries.length-1]?.focus();}
  };
  return <span className="cutlist-menu"><button ref={trigger} type="button" className="cutlist-icon-button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(value=>!value)}><Icon name="more"/></button>
    {open&&<div ref={list} id={id} role="menu" aria-label={label} className="cutlist-menu-list" onKeyDown={key}>{items.map(item=><button key={item.label} type="button" role="menuitem" tabIndex={-1} onClick={()=>{setOpen(false);trigger.current?.focus();item.onSelect();}}>{item.label}</button>)}</div>}</span>;
}

export default function CutlistView({ready,load=defaultLoad,saveCsv=defaultSave,highlight=defaultHighlight,restoreView=defaultRestore,onGoToFurniture,onConfirmFront,onEditMaterial,onOptimizeMaterial,onCreateMaterial,onDataLoaded,addThickness=defaultAddThickness,changeGrain=changePieceGrain,obraFurniture,saveObra=defaultSaveObra,loadCatalog=defaultLoadCatalog,
  hardwareStatus=defaultHardwareStatus,placeHardware=defaultPlaceHardware,removeHardware=defaultRemoveHardware,chooseHardware=defaultChooseHardware}:CutlistViewProps){
  const [data,setData]=useState<CutlistData>(),[error,setError]=useState(''),[loading,setLoading]=useState(false),[notice,setNotice]=useState('');
  const [furnitureId,setFurnitureId]=useState(''),[query,setQuery]=useState(''),[collapsed,setCollapsed]=useState<Set<string>>(()=>new Set()),[hidden,setHidden]=useState<Set<string>>(()=>new Set());
  const [look,setLook]=useState<Look>(),[canRestore,setCanRestore]=useState(false),[announce,setAnnounce]=useState(''),[flash,setFlash]=useState('');
  const [options,setOptions]=useState<CutlistOptions>(readOptions),[showOptions,setShowOptions]=useState(false),[exporting,setExporting]=useState(false);
  // Veta (0.8.26): fila que está cambiando y el aviso de la última que no se pudo cambiar.
  const [grainBusy,setGrainBusy]=useState(''),[grainError,setGrainError]=useState<{key:string;text:string}>();
  // Herrajes (0.8.36): fichas de la biblioteca, leídas solo si alguna pieza se llama Puerta o Frente cajón.
  const [catalog,setCatalog]=useState<HardwareCatalogItem[]>([]);
  // Herrajes en 3D (0.8.37): lo colocado en el modelo, el lado de las bisagras elegido por puerta y la operación en curso.
  const [placed,setPlaced]=useState<HardwareStatus[]>([]),[sides,setSides]=useState<Record<string,HingeSide>>({}),[hardwareBusy,setHardwareBusy]=useState(false);
  // 0.8.39: lo elegido por pieza en Piezas (sugerencias por la forma), guardado en el modelo.
  const [roles,setRoles]=useState<HardwareRoles>({});
  // Lo elegido se lee con cada listado: hasta tenerlo, lo que depende de los herrajes (CSV, paquete, colocar) espera.
  const [rolesState,setRolesState]=useState<{ready:boolean;error:string}>({ready:false,error:''});
  const sequence=useRef(0),uid=useId(),optionsTrigger=useRef<HTMLButtonElement>(null),optionsPanel=useRef<HTMLDivElement>(null);
  const lookSequence=useRef(0),flashTimer=useRef<number|undefined>(undefined),summaryTable=useRef<HTMLTableElement>(null);
  useEffect(()=>()=>window.clearTimeout(flashTimer.current),[]);
  const refresh=useCallback(async()=>{
    if(!ready)return;
    const current=++sequence.current;setLoading(true);setError('');
    try{
      const result=await load();
      if(current!==sequence.current)return;
      if(!valid(result))throw new Error('Respuesta de piezas incompatible: actualizá la extensión.');
      setData(result);onDataLoaded?.(result);setLook(undefined);
      setFurnitureId(id=>result.furniture.some(f=>f.id===id)?id:'');
    }catch(value){if(current===sequence.current)setError(value instanceof Error?value.message:String(value));}
    finally{if(current===sequence.current)setLoading(false);}
  },[ready,load,onDataLoaded]);
  useEffect(()=>{void refresh();},[refresh]);
  const hasRole=(piece:CutlistPiece)=>piece.ids.some(id=>roles[id]==='door'||roles[id]==='drawer'||(!roles[id]&&!!hardwareRole(piece.name)));
  const needsHardware=!!data?.pieces.some(hasRole);
  useEffect(()=>{
    if(!needsHardware)return;
    let live=true;
    // Sin biblioteca los herrajes salen igual, con el nombre genérico y el aviso «Sin ficha».
    loadCatalog().then(items=>{if(live)setCatalog(items);},()=>{});
    return()=>{live=false;};
  },[needsHardware,data,loadCatalog]);
  // Lo ya colocado, aunque ya no queden puertas ni cajones con nombre (para poder quitarlo). Trae el lado de cada
  // puerta; lo que se eligió en esta sesión manda.
  useEffect(()=>{
    if(!data)return;
    let live=true;
    setRolesState({ready:false,error:''});
    hardwareStatus().then(({status,roles:chosen})=>{if(!live)return;setPlaced(status);setRoles(chosen);setRolesState({ready:true,error:''});setSides(old=>({...Object.assign({},...status.map(row=>row.sides)),...old}));},
      value=>{if(live)setRolesState({ready:false,error:`No se pudo leer lo elegido para los herrajes: ${value instanceof Error?value.message:String(value)}`});});
    return()=>{live=false;};
  },[data,hardwareStatus]);
  // Deshacer o Rehacer en SketchUp: Ruby avisa el estado nuevo.
  useEffect(()=>{
    const changed=(event:Event)=>{const detail=(event as CustomEvent<{status?:HardwareStatus[];roles?:unknown}>).detail;if(Array.isArray(detail?.status))setPlaced(detail.status);if(detail?.roles)setRoles(validRoles(detail.roles));};
    window.addEventListener('planos-santo-hardware-changed',changed);return()=>window.removeEventListener('planos-santo-hardware-changed',changed);
  },[]);
  useEffect(()=>{try{localStorage.setItem(OPTIONS_KEY,JSON.stringify(options));}catch{/* almacenamiento bloqueado: las opciones duran esta sesión */}},[options]);
  useEffect(()=>{
    if(!showOptions)return;
    optionsPanel.current?.focus();
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();setShowOptions(false);optionsTrigger.current?.focus();}};
    const outside=(event:PointerEvent)=>{if(!optionsPanel.current?.contains(event.target as Node)&&!optionsTrigger.current?.contains(event.target as Node))setShowOptions(false);};
    document.addEventListener('keydown',key);document.addEventListener('pointerdown',outside);
    return()=>{document.removeEventListener('keydown',key);document.removeEventListener('pointerdown',outside);};
  },[showOptions]);

  const filter=useMemo(()=>({furnitureId:furnitureId||undefined,query}),[furnitureId,query]);
  const sections=useMemo(()=>data?buildSections(data,filter):[],[data,filter]);
  const edgeSections=useMemo(()=>data?buildEdgeSections(data,filter):[],[data,filter]);
  const nativeMaterialId=(key:string)=>{
    const section=sections.find(value=>value.info.key===key);
    const ids=section?section.pieces.flatMap(piece=>piece.material?.observedId?[piece.material.observedId]:piece.material?.observedIds||[]):edgeSections.find(value=>value.info.key===key)?.info.observedIds||[];
    const unique=[...new Set(ids)];return unique.length===1?unique[0]:undefined;
  };
  const summary=useMemo(()=>summaryRows(sections,edgeSections),[sections,edgeSections]);
  // Herrajes del mueble elegido (la búsqueda no los filtra: se calculan por mueble).
  // Ubicación de cada herraje en los muebles que se ven (sin los muebles generados no hay geometría para ubicarlos).
  const plans=useMemo(()=>{
    if(!data||!needsHardware||!obraFurniture)return [];
    return obraFurniture.filter(f=>(!furnitureId||f.id===furnitureId)&&data.pieces.some(piece=>piece.furnitureId===f.id&&hasRole(piece)))
      .map(f=>planFurniture(f,data.pieces.filter(piece=>piece.furnitureId===f.id),sides,roles));
  // hasRole solo depende de roles (ya en la lista).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[data,needsHardware,obraFurniture,furnitureId,sides,roles]);
  const placedHere=placed.filter(row=>!furnitureId||row.furnitureId===furnitureId);
  const doors=plans.flatMap(plan=>plan.doors);
  const sidesChanged=placedHere.some(row=>doors.some(door=>row.sides[door.pieceId]&&row.sides[door.pieceId]!==door.side));
  const hardware=useMemo(()=>data&&needsHardware?computeHardware({pieces:filterPieces(data.pieces,{furnitureId:furnitureId||undefined})},obraFurniture,catalog,roles):{lines:[] as HardwareLine[],notes:[] as string[]},[data,needsHardware,furnitureId,obraFurniture,catalog,roles]);
  // 0.8.39: sugerencias por la forma (misma clasificación que Sugerencias de nombres) y lo ya elegido en esta vista.
  const [frontId,setFrontId]=useState('');
  const shape=useMemo(()=>data&&obraFurniture?shapeSuggestions(obraFurniture.filter(f=>!furnitureId||f.id===furnitureId),filterPieces(data.pieces,{furnitureId:furnitureId||undefined}),roles):{suggestions:[],unconfirmed:[]},[data,obraFurniture,furnitureId,roles]);
  const front=shape.unconfirmed.find(f=>f.id===frontId)||shape.unconfirmed[0];
  const chosen=useMemo(()=>!data?[]:filterPieces(data.pieces,{furnitureId:furnitureId||undefined}).flatMap(piece=>(['door','drawer','none'] as const).map(role=>({key:`${piece.id}:${role}`,piece,role,ids:piece.ids.filter(id=>roles[id]===role)}))).filter(entry=>entry.ids.length),[data,furnitureId,roles]);
  // Orden del listado = orden del resumen (placas, cantos, «?»).
  const groups=useMemo(()=>{
    const byKey=new Map<string,{kind:'sheet'|'edge';section:CutlistSection|CutlistEdgeSection}>([...sections.map(section=>[section.info.key,{kind:'sheet' as const,section}] as const),...edgeSections.map(section=>[section.info.key,{kind:'edge' as const,section}] as const)]);
    return summary.map(row=>({row,...byKey.get(row.key)!}));
  },[summary,sections,edgeSections]);
  const shown=groups.filter(group=>!hidden.has(group.row.key));
  const shownSheets=shown.filter(group=>group.kind==='sheet').map(group=>group.section as CutlistSection),shownEdges=shown.filter(group=>group.kind==='edge').map(group=>group.section as CutlistEdgeSection);
  const pieceCount=shownSheets.reduce((sum,section)=>sum+section.totals.pieces,0),area=shownSheets.reduce((sum,section)=>sum+section.totals.areaM2,0),edgeMetres=shownEdges.reduce((sum,section)=>sum+section.totals.lengthM,0);
  const allKeys=shown.map(group=>group.row.key);
  const anyOpen=allKeys.some(key=>!collapsed.has(key)),anyClosed=allKeys.some(key=>collapsed.has(key));
  const flip=(setter:typeof setCollapsed,key:string)=>setter(old=>{const next=new Set(old);if(next.has(key))next.delete(key);else next.add(key);return next;});
  const selected=look?.key;
  // El panel de la pieza solo se ve si su fila está a la vista; si no, «Volver a la vista anterior» pasa al encabezado.
  const lookVisible=!!look&&!hidden.has(look.group)&&!collapsed.has(look.group)&&(sections.some(s=>s.info.key===look.group&&s.pieces.some(p=>`${s.info.key}:${p.id}`===look.key))
    ||edgeSections.some(s=>s.info.key===look.group&&s.rows.some(r=>`${s.info.key}:${r.key}`===look.key)));
  const sigma=[options.length&&'length',options.area&&'area',options.volume&&'volume'].filter(Boolean) as ('length'|'area'|'volume')[];
  const groupId=(index:number)=>`${uid}-group-${index}`;

  /** Muestra la fila en SketchUp: todas sus instancias (focus null) o una («2 de 4»). */
  async function show(piece:CutlistPiece,key:string,group:string,name:string,focus:number|null){
    const current=++lookSequence.current,ids=piece.ids.length?piece.ids:[piece.id];
    setLook({key,group,name,ids,focus,state:'busy',text:'Mostrando en SketchUp…'});
    try{
      const result=await highlight(ids,focus);
      if(current!==lookSequence.current)return;
      const text=highlightNotice(result);
      setLook({key,group,name,ids,focus:result.focus??focus,state:'ok',text});setAnnounce(text);setCanRestore(result.canRestore!==false);
    }catch(value){
      if(current!==lookSequence.current)return;
      const text=`No se pudo mostrar en SketchUp: ${value instanceof Error?value.message:String(value)}`;
      setLook({key,group,name,ids,focus,state:'error',text});setAnnounce(text);
    }
  }
  // Primer clic: todas las instancias. Otro clic en la misma fila: la siguiente («1 de 4», «2 de 4»… y vuelve a todas).
  const activate=(piece:CutlistPiece,key:string,group:string,name:string)=>{
    const again=look?.key===key&&look.state==='ok'&&look.ids.length>1;
    void show(piece,key,group,name,again?nextFocus(look.focus,look.ids.length,1):null);
  };
  const step=(piece:CutlistPiece,key:string,group:string,name:string,direction:1|-1)=>{if(look?.key===key&&look.state!=='busy')void show(piece,key,group,name,nextFocus(look.focus,look.ids.length,direction));};
  const stepKey=(event:ReactKeyboardEvent,piece:CutlistPiece,key:string,group:string,name:string)=>{
    if((event.key!=='ArrowRight'&&event.key!=='ArrowLeft')||look?.key!==key||look.ids.length<2)return;
    event.preventDefault();step(piece,key,group,name,event.key==='ArrowRight'?1:-1);
  };
  async function restore(){
    const current=++lookSequence.current;
    try{
      const result=await restoreView();
      if(current!==lookSequence.current)return;
      const text=result?.restored===false?'No había una vista anterior guardada.':'Volviste a la vista anterior en SketchUp.';
      setCanRestore(false);setAnnounce(text);
      if(look&&lookVisible)setLook({...look,focus:null,state:'restored',text});else setNotice(text);
    }catch(value){
      if(current!==lookSequence.current)return;
      const text=`No se pudo volver a la vista anterior: ${value instanceof Error?value.message:String(value)}`;
      setAnnounce(text);if(look&&lookVisible)setLook({...look,state:'error',text});else setError(text);
    }
  }
  const restoreButton=<button type="button" className="cutlist-look-restore" title="Cámara, grupo abierto y selección de antes de mirar piezas" onClick={()=>void restore()}><Icon name="back"/>Volver a la vista anterior</button>;
  /** Panel bajo la designación de la fila mostrada: aviso, recorrido de instancias y vuelta a la vista anterior. */
  function lookPanel(piece:CutlistPiece,key:string,group:string,name:string){
    if(!look||look.key!==key)return null;
    return <div className={`cutlist-look is-${look.state}`}>
      <span className="cutlist-look-text">{look.state==='error'&&<Icon name="warn"/>}{look.text}</span>
      {look.ids.length>1&&<span className="cutlist-look-steps" role="group" aria-label={`Instancias de ${name}`}>
        <button type="button" className="cutlist-icon-button" aria-label="Instancia anterior" title="Instancia anterior (←)" disabled={look.state==='busy'} onClick={()=>step(piece,key,group,name,-1)}><Icon name="prev"/></button>
        <span className="cutlist-look-count">{focusLabel(look.focus,look.ids.length)}</span>
        <button type="button" className="cutlist-icon-button" aria-label="Instancia siguiente" title="Instancia siguiente (→)" disabled={look.state==='busy'} onClick={()=>step(piece,key,group,name,1)}><Icon name="next"/></button>
      </span>}
      {canRestore&&restoreButton}
    </div>;
  }

  /** Resumen → sección: la muestra si estaba oculta, la despliega, la sube arriba con scroll suave y la marca un instante. */
  function goTo(key:string,index:number){
    setHidden(old=>{if(!old.has(key))return old;const next=new Set(old);next.delete(key);return next;});
    setCollapsed(old=>{if(!old.has(key))return old;const next=new Set(old);next.delete(key);return next;});
    window.clearTimeout(flashTimer.current);setFlash(key);flashTimer.current=window.setTimeout(()=>setFlash(''),1600);
    requestAnimationFrame(()=>{
      const section=document.getElementById(groupId(index));
      // Los avisos de la ventana quedan fijos arriba: la sección se detiene debajo de ellos.
      if(section)section.style.scrollMarginTop=`${12+stickyTop()}px`;
      section?.scrollIntoView({block:'start',behavior:smooth()});
      document.getElementById(`${groupId(index)}-title`)?.focus({preventScroll:true});
    });
  }
  /** Sección → resumen: vuelve a la fila del material en la tabla de arriba. */
  function backToSummary(key:string){
    const link=summaryTable.current?.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(key)}"] .cutlist-summary-link`);
    if(summaryTable.current)summaryTable.current.style.scrollMarginTop=`${12+stickyTop()}px`;
    summaryTable.current?.scrollIntoView({block:'start',behavior:smooth()});link?.focus({preventScroll:true});
  }
  function print(){
    document.body.classList.add('cutlist-printing');
    const done=()=>document.body.classList.remove('cutlist-printing');
    window.addEventListener('afterprint',done,{once:true});
    try{window.print();}finally{setTimeout(done,0);}
  }
  // 0.8.20: un espesor fuera de la lista de la ficha no bloquea; un clic lo agrega y el listado se vuelve a leer.
  async function addToFicha(info:CutlistSection['info']){
    if(!info.catalogId)return;
    setNotice('');setError('');
    try{await addThickness(info.catalogId,info.thicknessMm);setNotice(`${formatMm(info.thicknessMm)} mm agregado a los espesores de «${info.name}».`);await refresh();}
    catch(value){setError(value instanceof Error?value.message:String(value));}
  }
  // 0.8.26: girar la veta 90° o volver a la automática en todas las piezas de la fila; una operación en SketchUp
  // (Ctrl+Z la deshace) y el listado se vuelve a leer con largo y ancho según la veta nueva.
  async function grain(piece:CutlistPiece,key:string,mode:PieceGrainMode){
    if(grainBusy)return;
    setGrainBusy(key);setGrainError(undefined);setNotice('');setError('');
    try{
      const result=await changeGrain(piece.ids.length?piece.ids:[piece.id],mode);
      setNotice(grainNotice(mode,result?.pieces??piece.quantity,result?.warnings));
      await refresh();
    }catch(value){setGrainError({key,text:value instanceof Error?value.message:String(value)});}
    finally{setGrainBusy('');}
  }
  /** Celda Veta: ↕/↔, auto/manual, aviso del caso ambiguo y los dos botones (o por qué no se puede). */
  function grainColumn(piece:CutlistPiece,key:string){
    const cell=grainCell(piece);
    if(!cell)return <td className="grain"><span className="sr-only">Sin veta</span></td>;
    const blocked=!!cell.block,busy=grainBusy===key,failed=grainError?.key===key?grainError.text:'';
    return <td className="grain">
      <span className={`cutlist-grain-cell is-${cell.source}`} title={cell.label}><span aria-hidden="true" className="cutlist-grain-symbol">{cell.symbol}</span><span className="sr-only">{cell.label}</span><small aria-hidden="true">{cell.source}</small></span>
      {cell.review&&<span className="cutlist-grain-review" role="note"><Icon name="warn"/>{cell.review}</span>}
      {blocked?<span className="cutlist-grain-blocked" role="note">{cell.block}</span>:<span className="cutlist-grain-tools">
        <button type="button" disabled={!!grainBusy||loading} aria-label={`Girar veta 90°: ${piece.name}`} title="Gira la veta de todas las piezas de la fila y su textura en SketchUp" onClick={()=>void grain(piece,key,'rotate')}>Girar veta 90°</button>
        <button type="button" disabled={!!grainBusy||loading} aria-label={`Veta automática: ${piece.name}`} title="Vertical en puertas y laterales; en piezas horizontales, el lado más largo" onClick={()=>void grain(piece,key,'auto')}>Veta automática</button>
      </span>}
      {busy&&<span className="cutlist-grain-status" role="status">Cambiando la veta en SketchUp…</span>}
      {failed&&<span className="cutlist-grain-error" role="alert"><Icon name="warn"/>{failed}</span>}
    </td>;
  }
  async function exportCsv(only?:{sheets:CutlistSection[];edges:CutlistEdgeSection[]}){
    if(!data||(!only&&!rolesState.ready))return;
    setExporting(true);setNotice('');setError('');
    try{
      const result=await saveCsv(cutlistCsv(only?.sheets||shownSheets,only?.edges||shownEdges,only?[]:hardware.lines),data.modelName);
      if(!result?.cancelled)setNotice(`CSV guardado${result?.path?` en ${result.path}`:''}.`);
    }catch(value){setError(value instanceof Error?value.message:String(value));}
    finally{setExporting(false);}
  }

  // 0.8.39: elegir para una pieza (o quitar la elección con null). Se guarda en el modelo; Ctrl+Z lo deshace.
  async function choose(ids:string[],role:HardwareChoice|null,label:string){
    setHardwareBusy(true);setNotice('');setError('');
    try{
      const result=await chooseHardware(ids,role);
      setRoles(result.roles);setNotice(label);
    }catch(value){setError(value instanceof Error?value.message:String(value));}
    finally{setHardwareBusy(false);}
  }
  const roleName=(role:HardwareChoice)=>role==='door'?'puerta':role==='drawer'?'frente de cajón':'sin herrajes';
  const pieceLabel=(piece:CutlistPiece,ids:string[])=>{const codes=ids.map(id=>piece.idCodes?.[piece.ids.indexOf(id)]).filter(Boolean);return `${piece.name}${codes.length?` (${codes.join(', ')})`:''}${ids.length>1?` ×${ids.length}`:''}`;};

  // Herrajes en 3D: colocar reemplaza lo que había en esos muebles (un mueble sin herrajes que colocar se limpia).
  async function placeInModel(){
    if(!rolesState.ready)return;
    const placedIds=new Set(placed.map(row=>row.furnitureId));
    const furniture=plans.filter(plan=>plan.placements.length||placedIds.has(plan.furnitureId)).map(plan=>({id:plan.furnitureId,placements:plan.placements}));
    if(!furniture.length)return;
    setHardwareBusy(true);setNotice('');setError('');
    try{
      const result=await placeHardware(furniture);
      setPlaced(result.status);
      setNotice(`${plural(result.placed,'herraje colocado','herrajes colocados')} en el modelo, en la etiqueta «Planos Santo · Herrajes». Ctrl+Z en SketchUp lo deshace.`);
    }catch(value){setError(value instanceof Error?value.message:String(value));}
    finally{setHardwareBusy(false);}
  }
  async function removeFromModel(){
    const ids=placedHere.map(row=>row.furnitureId);
    if(!ids.length)return;
    setHardwareBusy(true);setNotice('');setError('');
    try{
      const result=await removeHardware(ids);
      setPlaced(result.status);
      setNotice(`${plural(result.removed,'herraje quitado','herrajes quitados')} del modelo. Ctrl+Z en SketchUp lo deshace.`);
    }catch(value){setError(value instanceof Error?value.message:String(value));}
    finally{setHardwareBusy(false);}
  }

  // Paquete de obra: todas las piezas de todos los muebles generados (no solo lo que se ve), para App Santo.
  async function exportObra(){
    if(!rolesState.ready)return;
    if(!data||!obraFurniture)return;
    setExporting(true);setNotice('');setError('');
    try{
      const obra=buildObra({version:release.version,exportedAt:new Date().toISOString(),data,furniture:obraFurniture,catalog,roles});
      const result=await saveObra(JSON.stringify(obra),data.modelName);
      if(!result?.cancelled)setNotice([`Paquete de obra guardado${result?.path?` en ${result.path}`:''}.`,...obraNameIssues(obra)].join(' '));
    }catch(value){setError(value instanceof Error?value.message:String(value));}
    finally{setExporting(false);}
  }

  if(!ready)return <section className="cutlist cutlist-empty" aria-labelledby={`${uid}-title`}><span className="eyebrow">LISTADO DE PIEZAS</span><h2 id={`${uid}-title`}>Primero generá las guías en Muebles</h2><p>El listado se arma con los muebles generados: material, espesor, medidas y cantos de cada pieza.</p>{onGoToFurniture&&<button type="button" className="primary" onClick={onGoToFurniture}>Ir a Muebles</button>}</section>;

  const sigmaCell=(row:SummaryRow,column:'length'|'area'|'volume')=>{
    if(row.kind==='unknown')return <td key={column} className="num is-hatched"><span className="sr-only">Sin dato: material sin tipo</span></td>;
    const value=column==='length'?row.lengthM:column==='area'?row.areaM2:row.volumeM3;
    const text=value==null?'—':column==='length'?formatMetres(value):column==='area'?formatM2(value):formatM3(value);
    return <td key={column} className="num">{text}{value==null&&<span className="sr-only">Sin espesor en la ficha</span>}</td>;
  };

  return <section className="cutlist" aria-labelledby={`${uid}-title`} aria-busy={loading||undefined}>
    <header className="cutlist-head">
      <h2 id={`${uid}-title`}>Listado de piezas</h2>
      <div className="cutlist-actions">
        <button type="button" className="cutlist-generate" disabled={loading} title="Volver a leer las piezas del modelo" onClick={()=>void refresh()}><Icon name="refresh"/>Generar</button>
        <button type="button" disabled={!data} title="Imprimir el listado que se ve" onClick={print}><Icon name="print"/>Imprimir</button>
        <button type="button" disabled={!data||exporting||!rolesState.ready} title="Guardar un CSV con las piezas que se ven" onClick={()=>void exportCsv()}><Icon name="export"/>Exportar</button>
        <button type="button" disabled={!data||!obraFurniture?.length||exporting||!rolesState.ready} title="Guardar el paquete de obra (JSON) para el visor 3D de App Santo: todos los muebles generados" onClick={()=>void exportObra()}><Icon name="export"/>Paquete de obra</button>
        {canRestore&&!lookVisible&&restoreButton}
        <span className="cutlist-options-anchor"><button ref={optionsTrigger} type="button" aria-expanded={showOptions} aria-controls={`${uid}-options`} onClick={()=>setShowOptions(value=>!value)}><Icon name="options"/>Opciones</button>
          <div ref={optionsPanel} id={`${uid}-options`} className="cutlist-options" role="group" aria-label="Opciones del listado" tabIndex={-1} hidden={!showOptions}>
            <fieldset><legend>Columnas Σ del resumen</legend>
              {([['length','Longitud'],['area','Área'],['volume','Volumen']] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]} onChange={event=>setOptions(old=>({...old,[key]:event.target.checked}))}/>{label}</label>)}</fieldset>
            <fieldset><legend>Piezas</legend><label><input type="checkbox" checked={options.detail} onChange={event=>setOptions(old=>({...old,detail:event.target.checked}))}/>Detalle en la designación</label></fieldset>
            <p className="cutlist-options-unit"><span>Unidad</span> Milímetro (mm)</p>
            <button type="button" onClick={()=>setOptions({...DEFAULT_OPTIONS})}>Restablecer</button>
          </div></span>
        <HelpPopover title="Listado de piezas"><p>Arriba, el resumen por material: placas (cantidad de piezas, metros, m² y m³ netos), cantos (tiras, metros y m²) y lo que no tiene tipo («?»). Los avisos en rojo dicen qué le falta a la ficha.</p><p>Clic en una fila del resumen para ir a la sección de ese material; la flecha de la sección vuelve al resumen.</p><p>Debajo, una sección por material. Clic en una pieza o tira: SketchUp la selecciona, la encuadra y la marca con un contorno rojo. Si la fila tiene varias piezas iguales se muestran todas; otro clic (o ← →) las recorre de a una. «Volver a la vista anterior» deja la cámara como estaba. «~» marca medidas aproximadas (pieza no rectangular o canto sin ancho en la ficha).</p><p>Imprimir y Exportar toman lo que se ve: filtros y secciones ocultas con el ojo quedan afuera.</p><p>«Paquete de obra» guarda un JSON con todos los muebles generados (piezas, material y ubicación) para ver el avance de obra en 3D en App Santo. Los nombres de mueble son los mismos del CSV.</p></HelpPopover>
      </div>
    </header>
    <div className="cutlist-doc-tabs"><span className="cutlist-doc-tab"><strong>{data?.modelName||'Modelo'}</strong><span>Milímetro</span></span></div>
    <div className="cutlist-sheet">
      <div className="cutlist-filters">
        <div className="cutlist-field"><label htmlFor={`${uid}-furniture`}>Mueble</label><select id={`${uid}-furniture`} value={furnitureId} disabled={!data} onChange={event=>setFurnitureId(event.target.value)}><option value="">Todos los muebles</option>{data?.furniture.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
        <div className="cutlist-field cutlist-search"><label htmlFor={`${uid}-search`}>Buscar</label><input id={`${uid}-search`} type="search" value={query} placeholder="Código o nombre" disabled={!data} onChange={event=>setQuery(event.target.value)}/></div>
        <div className="cutlist-tool-buttons" role="group" aria-label="Secciones de materiales">
          <button type="button" disabled={!anyClosed} onClick={()=>setCollapsed(new Set())}>Expandir todo</button>
          <button type="button" disabled={!anyOpen} onClick={()=>setCollapsed(new Set(allKeys))}>Plegar todo</button>
        </div>
        <p className="cutlist-totals" role="status">{data?`${plural(pieceCount,'pieza','piezas')} · ${plural(shownSheets.length,'material','materiales')} · ${formatM2(area)} · ${formatMetres(edgeMetres)} de canto`:loading?'Leyendo piezas del modelo…':''}</p>
      </div>
      {error&&<div role="alert" className="cutlist-error"><span>{error}</span>{/generá las guías/i.test(error)&&onGoToFurniture?<button type="button" onClick={onGoToFurniture}>Ir a Muebles</button>:<button type="button" onClick={()=>void refresh()}>Reintentar</button>}</div>}
      {notice&&<p className="cutlist-notice" role="status">{notice}</p>}
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      {data&&!data.complete&&<p className="cutlist-warning" role="note">El recorrido del modelo quedó incompleto: algunas piezas pueden faltar o mostrar materiales sin leer.</p>}
      {data&&!summary.length&&<p className="cutlist-none">{data.pieces.length?'Ninguna pieza coincide con el filtro.':'Los muebles generados no tienen piezas.'}</p>}
      {rolesState.error&&<div role="alert" className="cutlist-error"><span>{rolesState.error} El CSV y el paquete de obra esperan a que se pueda leer.</span><button type="button" onClick={()=>void refresh()}>Reintentar</button></div>}
      {/* 0.8.39: las sugerencias por la forma necesitan el frente confirmado: se avisa aunque no haya herrajes. */}
      {front&&<div className="cutlist-hardware-hint cutlist-shape-hint" role="note">
        Para sugerir herrajes por la forma, confirmá el frente en Sugerencias de nombres.
        {shape.unconfirmed.length>1&&<select aria-label="Mueble para confirmar el frente" value={front.id} onChange={event=>setFrontId(event.target.value)}>{shape.unconfirmed.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>}
        {onConfirmFront&&<button type="button" disabled={hardwareBusy} onClick={()=>onConfirmFront(front.id)}>Confirmar frente de {front.name}</button>}
      </div>}
      {summary.length>0&&<table ref={summaryTable} className="cutlist-summary">
        <caption className="sr-only">Resumen por material</caption>
        <thead><tr><th scope="col" rowSpan={sigma.length?2:1} className="type">Tipo</th><th scope="col" rowSpan={sigma.length?2:1}>Espesor / Material</th><th scope="col" rowSpan={sigma.length?2:1} className="qty">Cantidad</th>{sigma.length>0&&<th scope="colgroup" colSpan={sigma.length}>Σ</th>}</tr>
          {sigma.length>0&&<tr>{sigma.map(column=><th key={column} scope="col" className="num">{column==='length'?'Longitud':column==='area'?'Área':'Volumen'}</th>)}</tr>}</thead>
        <tbody>{groups.map(({row},index)=>{const off=hidden.has(row.key),title=row.kind==='edge'?row.name:sectionTitle(row);
          // Toda la fila lleva a la sección; el nombre es el botón (teclado y lectores de pantalla).
          return <tr key={row.key} className={`is-${row.kind}${off?' is-off':''}`} data-key={row.key} title={`Ir a la sección ${title}`} onClick={event=>{if(!onControl(event))goTo(row.key,index);}}>
            <td className="type"><TypeIcon kind={row.kind}/></td>
            <td className="material"><div className="cutlist-material"><button type="button" className="cutlist-summary-link" aria-describedby={`${uid}-summary-hint`} onClick={()=>goTo(row.key,index)}><span className="sr-only">Ir a la sección </span><span className="cutlist-material-label"><Dot color={row.color}/><MaterialName row={row}/></span></button><Warnings items={row.warnings}/>
              <span className="cutlist-row-tools">
                {!row.catalogId&&onCreateMaterial&&nativeMaterialId(row.key)&&<button type="button" className="cutlist-icon-button" aria-label={`Crear ficha de ${row.name}`} title="Crear ficha desde el material del modelo" onClick={()=>onCreateMaterial(nativeMaterialId(row.key)!)}><Icon name="pencil"/></button>}
                {row.kind==='sheet'&&row.catalogId&&row.thicknessMm!=null&&onOptimizeMaterial&&<button type="button" className="cutlist-optimize" aria-label={`Ver optimización de ${row.name} · ${formatMm(row.thicknessMm)} mm`} onClick={()=>onOptimizeMaterial(row.catalogId!,row.thicknessMm!)}>Ver optimización →</button>}
                {row.catalogId&&onEditMaterial&&<button type="button" className="cutlist-icon-button" aria-label={`Editar la ficha de ${row.name} en Materiales`} title="Editar la ficha en Materiales" onClick={()=>onEditMaterial(row.catalogId!)}><Icon name="pencil"/></button>}
                <button type="button" className="cutlist-icon-button" aria-pressed={!off} aria-label={`Mostrar la sección ${title}`} title={off?'Mostrar la sección':'Ocultar la sección'} onClick={()=>flip(setHidden,row.key)}><Icon name={off?'eyeOff':'eye'}/></button>
              </span></div></td>
            <td className="num qty">{row.count}</td>
            {sigma.map(column=>sigmaCell(row,column))}
          </tr>;})}</tbody>
      </table>}
      <span id={`${uid}-summary-hint`} className="sr-only">Lleva a la sección con el detalle de este material.</span>
      {(hardware.lines.length>0||placedHere.length>0||shape.suggestions.length>0||chosen.length>0)&&<section className="cutlist-group is-hardware cutlist-hardware" aria-labelledby={`${uid}-hardware`}>
        <div className="cutlist-group-bar">
          <TypeIcon kind="hardware"/>
          <h3 id={`${uid}-hardware`} className="cutlist-group-title">Herrajes del mueble</h3>
          {hardware.lines.length>0&&<span className="cutlist-group-count">{plural(hardware.lines.length,'herraje','herrajes')}</span>}
          <HelpPopover title="Herrajes calculados"><p>Se calculan con el nombre de cada pieza: «Puerta» lleva bisagras y tirador; «Frente cajón» (o «Fte») lleva un par de correderas y tirador. Las piezas que por su forma parecen puertas o frentes de cajón aparecen en «Sugeridos por la forma» (con el frente del mueble confirmado); lo que elegís ahí manda sobre el nombre y se guarda en el modelo.</p>
            <p>Bisagras según el alto de la puerta en el mueble: {HARDWARE_RULES.hinges.map(rule=>rule.upTo===Infinity?`más alto, ${rule.count}`:`hasta ${formatMm(rule.upTo)} mm, ${rule.count}`).join('; ')}.</p>
            <p>Correderas: el largo más grande ({HARDWARE_RULES.runnerLengthsMm.map(formatMm).join(', ')} mm) que entra en la profundidad del mueble menos {formatMm(HARDWARE_RULES.runnerMarginMm)} mm.</p>
            <p>El nombre de la ficha sale de la biblioteca: un herraje cuyo nombre diga «bisagra», «corredera» con su largo, o «tirador»/«manija». Con varias fichas posibles se usa la favorita.</p></HelpPopover>
        </div>
        <div className="cutlist-table-wrap">{hardware.lines.length>0&&<table className="cutlist-table cutlist-hardware-table">
          <caption className="sr-only">Herrajes calculados</caption>
          <thead><tr><th scope="col" className="no">No.</th><th scope="col">Herraje</th><th scope="col" className="qty">Cant.</th><th scope="col">Lo llevan</th></tr></thead>
          <tbody>{hardware.lines.map((line,index)=><tr key={line.key} data-hardware={line.key}>
            <td className="no">{rowLetter(index)}</td>
            <td className="designation"><span>{line.ficha?.name||line.name}</span>{line.ficha&&<small className="cutlist-detail"> ({[line.ficha.name!==line.name?line.name:'',line.ficha.sku||''].filter(Boolean).join(' · ')||'ficha de la biblioteca'})</small>}
              <Warnings items={line.warning?[line.warning]:[]}/>
              {line.ficha&&onEditMaterial&&<button type="button" className="cutlist-icon-button" aria-label={`Editar la ficha de ${line.ficha.name} en Materiales`} title="Editar la ficha en Materiales" onClick={()=>onEditMaterial(line.ficha!.id)}><Icon name="pencil"/></button>}</td>
            <td className="num qty">{line.unit==='par'?plural(line.quantity,'par','pares'):formatMm(line.quantity)}</td>
            <td className="cutlist-hardware-sources">{line.sources.map(sourceText).join(' · ')}</td>
          </tr>)}</tbody>
        </table>}
        {!hardware.lines.length&&placedHere.length>0&&<p className="cutlist-hardware-placed">Ninguna pieza se llama Puerta ni Frente cajón, pero quedan herrajes dibujados en el modelo.</p>}
        {shape.suggestions.length>0&&<div className="cutlist-hardware-suggestions" role="group" aria-labelledby={`${uid}-shape`}>
          <h4 id={`${uid}-shape`}>Sugeridos por la forma</h4>
          <p className="cutlist-hardware-hint">Por su forma y posición parecen puertas o frentes de cajón, pero su nombre no lo dice. Confirmá cada una: lo que elijas se guarda en el modelo.</p>
          <ul>{shape.suggestions.map(item=>{const label=pieceLabel(item.piece,item.ids),other=item.role==='door'?'drawer':'door';return <li key={item.key} data-suggestion={item.key}>
            <span><strong>{label}</strong> · {formatMm(item.piece.lengthMm)} × {formatMm(item.piece.widthMm)} mm · parece {roleName(item.role)}<small>{item.reason}</small></span>
            <span className="cutlist-hardware-actions">
              <button type="button" className="cutlist-generate" disabled={hardwareBusy} onClick={()=>void choose(item.ids,item.role,`${label}: suma herrajes de ${roleName(item.role)}. Ctrl+Z en SketchUp lo deshace.`)}>Sumar como {roleName(item.role)}</button>
              <button type="button" disabled={hardwareBusy} onClick={()=>void choose(item.ids,other,`${label}: suma herrajes de ${roleName(other)}. Ctrl+Z en SketchUp lo deshace.`)}>Es {roleName(other)}</button>
              <button type="button" disabled={hardwareBusy} onClick={()=>void choose(item.ids,'none',`${label}: no lleva herrajes. Ctrl+Z en SketchUp lo deshace.`)}>No lleva herrajes</button>
            </span></li>;})}</ul>
        </div>}
        {chosen.length>0&&<div className="cutlist-hardware-chosen" role="group" aria-labelledby={`${uid}-chosen`}>
          <h4 id={`${uid}-chosen`}>Elegidos en Piezas</h4>
          <ul>{chosen.map(entry=>{const label=pieceLabel(entry.piece,entry.ids);return <li key={entry.key}><span>{label}: {roleName(entry.role)}</span>
            <button type="button" disabled={hardwareBusy} aria-label={`Quitar la elección de ${label}`} onClick={()=>void choose(entry.ids,null,`${label}: vuelve a decidir el nombre. Ctrl+Z en SketchUp lo deshace.`)}>Quitar la elección</button></li>;})}</ul>
        </div>}
        {hardware.notes.length>0&&<div role="note" aria-label="Avisos de herrajes"><ul className="cutlist-hardware-notes">{hardware.notes.map(text=><li key={text}><Icon name="warn"/>{text}</li>)}</ul></div>}
        {(plans.length>0||placedHere.length>0)&&<div className="cutlist-hardware-model">
          <h4>Herrajes en el modelo</h4>
          <p role="status" className="cutlist-hardware-placed">{placedHere.length?`Colocados: ${plural(placedHere.reduce((sum,row)=>sum+row.hinges,0),'bisagra','bisagras')} y ${plural(placedHere.reduce((sum,row)=>sum+row.runners,0),'corredera','correderas')} en ${plural(placedHere.length,'mueble','muebles')}.`:'Todavía no hay herrajes dibujados en el modelo.'}</p>
          {doors.length>0&&<fieldset className="cutlist-hinge-sides"><legend>Lado de las bisagras (codo 0)</legend>
            {doors.map(door=>{const label=`${door.name}${door.code?` ${door.code}`:''}`;return <div key={door.pieceId} className="cutlist-hinge-side" role="radiogroup" aria-label={`Bisagras de ${label}`}>
              <span>{label} <small>· {plural(door.hinges,'bisagra','bisagras')}</small></span>
              {(['left','right'] as const).map(side=><label key={side}><input type="radio" name={`${uid}-side-${door.pieceId}`} checked={door.side===side} disabled={hardwareBusy} onChange={()=>setSides(old=>({...old,[door.pieceId]:side}))}/>{side==='left'?'Izquierda':'Derecha'}{door.suggested===side&&<small> (sugerida)</small>}</label>)}
            </div>;})}
          </fieldset>}
          {sidesChanged&&<p className="cutlist-flag" role="note">Cambiaste el lado de alguna puerta: volvé a colocar para actualizar el modelo.</p>}
          {plans.some(plan=>plan.notes.length)&&<div role="note" aria-label="Avisos de herrajes en el modelo"><ul className="cutlist-hardware-notes">{plans.flatMap(plan=>plan.notes).map(text=><li key={text}><Icon name="warn"/>{text}</li>)}</ul></div>}
          <div className="cutlist-hardware-actions">
            <button type="button" className="cutlist-generate" disabled={hardwareBusy||loading||!rolesState.ready||!plans.some(plan=>plan.placements.length)} title="Dibuja bisagras codo 0 y correderas en un grupo propio de cada mueble, sin tocar las piezas" onClick={()=>void placeInModel()}>{placedHere.length?'Volver a colocar en el modelo':'Colocar en el modelo'}</button>
            <button type="button" disabled={hardwareBusy||loading||!placedHere.length} onClick={()=>void removeFromModel()}>Quitar del modelo</button>
            {hardwareBusy&&<span role="status">Dibujando en SketchUp…</span>}
          </div>
          <p className="cutlist-hardware-hint">Formas simples para ver y verificar, en un grupo por mueble fuera de las piezas: no cambian Piezas, las guías ni el pedido. Si movés un mueble, volvé a colocar.</p>
        </div>}</div>
      </section>}
      <span id={`${uid}-row-hint`} className="sr-only">La selecciona y la encuadra en SketchUp. Con varias piezas iguales, otro clic o las flechas izquierda y derecha las recorren de a una.</span>
      {groups.map(({row,kind,section},index)=>{
        if(hidden.has(row.key))return null;
        const open=!collapsed.has(row.key),bodyId=`${groupId(index)}-body`,titleId=`${groupId(index)}-title`,title=row.kind==='edge'?row.name:sectionTitle(row);
        const sheet=kind==='sheet'?section as CutlistSection:undefined,edge=kind==='edge'?section as CutlistEdgeSection:undefined;
        const note=sheet?grainNote(sheet.info,sheet.pieces):undefined,grained=sheet?.info.grain===true;
        const menu:MenuItem[]=[{label:'Exportar CSV de esta sección',onSelect:()=>void exportCsv(sheet?{sheets:[sheet],edges:[]}:{sheets:[],edges:[edge!]})},
          ...(row.catalogId&&onEditMaterial?[{label:'Editar la ficha en Materiales',onSelect:()=>onEditMaterial(row.catalogId!)}]:[]),
          {label:'Ocultar la sección',onSelect:()=>flip(setHidden,row.key)}];
        return <section key={row.key} id={groupId(index)} className={`cutlist-group is-${row.kind}${flash===row.key?' is-flash':''}`} aria-labelledby={titleId}>
          <div className="cutlist-group-bar">
            <button type="button" className="cutlist-icon-button" aria-label={`Ocultar la sección ${title}`} title="Ocultar la sección" onClick={()=>flip(setHidden,row.key)}><Icon name="eye"/></button>
            <TypeIcon kind={row.kind}/>
            <h3 id={titleId} tabIndex={-1} className="cutlist-group-title"><Dot color={row.color}/><MaterialName row={row}/></h3>
            <Warnings items={row.warnings}/>
            {sheet?.info.thicknessInList===false&&<span className="cutlist-flag" role="note">Espesor fuera de la lista de la ficha</span>}
            {sheet?.info.thicknessInList===false&&sheet.info.catalogId&&<button type="button" disabled={loading} onClick={()=>void addToFicha(sheet.info)}>Agregar {formatMm(sheet.info.thicknessMm)} mm a la ficha</button>}
            {note&&<span className="cutlist-grain"><Icon name="grain"/>{note}</span>}
            <span className="cutlist-group-count">{sheet?plural(sheet.totals.pieces,'pieza','piezas'):plural(edge!.totals.strips,'tira','tiras')}</span>
            <span className="cutlist-group-tools">
              <button type="button" className="cutlist-icon-button" aria-label={`Volver al resumen desde ${title}`} title="Volver al resumen" onClick={()=>backToSummary(row.key)}><Icon name="summary"/></button>
              <SectionMenu label={`Más acciones de ${title}`} items={menu}/>
              <button type="button" className="cutlist-icon-button" aria-expanded={open} aria-controls={bodyId} aria-label={`${open?'Plegar':'Desplegar'} ${title}`} title={open?'Plegar':'Desplegar'} onClick={()=>flip(setCollapsed,row.key)}><Icon name={open?'up':'down'}/></button>
            </span>
          </div>
          <div id={bodyId} className="cutlist-table-wrap" hidden={!open}>
            {sheet&&<table className="cutlist-table">
              <caption className="sr-only">Piezas de {title}</caption>
              <thead><tr><th scope="col" rowSpan={2} className="no">No.</th><th scope="col" rowSpan={2}>Designación</th><th scope="col" rowSpan={2} className="qty">Cant.</th><th scope="colgroup" colSpan={row.kind==='unknown'?3:2}>Finales</th>{grained&&<th scope="col" rowSpan={2} className="grain">Veta</th>}</tr>
                <tr><th scope="col" className="num"><abbr title="Longitud">L</abbr></th><th scope="col" className="num"><abbr title="Ancho">A</abbr></th>{row.kind==='unknown'&&<th scope="col" className="num"><abbr title="Espesor">E</abbr></th>}</tr></thead>
              <tbody>{sheet.pieces.map((piece,rowIndex)=>{const key=`${row.key}:${piece.id}`,approx=!piece.rectangular;
                return <tr key={piece.id} className={selected===key?'is-selected':undefined} aria-current={selected===key?'true':undefined} onClick={event=>{if(!onControl(event))activate(piece,key,row.key,piece.name);}} data-piece-id={piece.id}>
                  <td className="no">{rowLetter(rowIndex)}</td>
                  <td className="designation"><button type="button" className="cutlist-row-button" title="Ver en SketchUp" aria-describedby={`${uid}-row-hint`} onClick={()=>activate(piece,key,row.key,piece.name)} onKeyDown={event=>stepKey(event,piece,key,row.key,piece.name)}>{piece.name}</button>
                    {options.detail&&<small className="cutlist-detail"> ({designationDetail(piece,sheet.info)})</small>}
                    {piece.grain==='width'&&<span className="cutlist-flag">Fibra a lo ancho</span>}{approx&&<span className="cutlist-flag">No rectangular: medidas de la caja</span>}
                    {lookPanel(piece,key,row.key,piece.name)}</td>
                  <td className="num qty">{piece.quantity}</td>
                  <td className="num">{finalMm(piece.lengthMm,approx)}</td><td className="num">{finalMm(piece.widthMm,approx)}</td>{row.kind==='unknown'&&<td className="num">{finalMm(piece.thicknessMm,approx)}</td>}
                  {grained&&grainColumn(piece,key)}
                </tr>;})}</tbody>
            </table>}
            {edge&&<table className="cutlist-table">
              <caption className="sr-only">Tiras de {title}</caption>
              <thead><tr><th scope="col" rowSpan={2} className="no">No.</th><th scope="col" rowSpan={2}>Designación</th><th scope="col" rowSpan={2} className="qty">Cant.</th><th scope="col" className="num finals">Finales</th></tr>
                <tr><th scope="col" className="num"><abbr title="Longitud">L</abbr></th></tr></thead>
              <tbody>{edge.rows.map(({key:rowKey,letter,piece,strip})=>{const key=`${row.key}:${rowKey}`,name=stripDesignation(piece,strip);
                return <tr key={rowKey} className={selected===key?'is-selected':undefined} aria-current={selected===key?'true':undefined} onClick={event=>{if(!onControl(event))activate(piece,key,row.key,name);}} data-piece-id={piece.id} data-side={strip.side}>
                  <td className="no">{letter}</td>
                  <td className="designation"><button type="button" className="cutlist-row-button" title="Ver en SketchUp" aria-describedby={`${uid}-row-hint`} onClick={()=>activate(piece,key,row.key,name)} onKeyDown={event=>stepKey(event,piece,key,row.key,name)}>{name}</button>
                    {options.detail&&<small className="cutlist-detail"> ({designationDetail(piece)})</small>}
                    {lookPanel(piece,key,row.key,name)}</td>
                  <td className="num qty">{piece.quantity}</td>
                  <td className="num">{finalMm(strip.lengthMm,strip.approximate)}</td>
                </tr>;})}</tbody>
            </table>}
          </div>
        </section>;
      })}
    </div>
  </section>;
}
