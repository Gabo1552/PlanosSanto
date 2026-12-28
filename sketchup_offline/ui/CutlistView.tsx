import {useCallback,useEffect,useId,useMemo,useRef,useState,type KeyboardEvent as ReactKeyboardEvent,type ReactNode} from 'react';
import {changePieceGrain,request,type PieceGrainMode,type PieceGrainResult} from './bridge';
import ActionMenu,{type ActionMenuItem} from './ActionMenu';
import HelpPopover from './HelpPopover';
import {DEFAULT_OPTIONS,KIND_LABELS,buildEdgeSections,buildSections,cutlistCsv,designationDetail,edgeReviews,filterPieces,finalMm,fitsOnlyTurned,focusLabel,formatM2,formatMetres,formatMm,grainActions,grainCell,grainNote,grainNotice,hardwareOf,
  highlightNotice,listTotals,missingLabels,nextFocus,parseOptions,rowLetter,sectionTitle,stripDesignation,summaryRows,untypedEdgeNames,volumeText,wholeFurniture,TURN_TO_FIT,
  type CutlistData,type CutlistEdgeSection,type CutlistHighlight,type CutlistOptions,type CutlistPiece,type CutlistSection,type SummaryKind,type SummaryRow} from './cutlistModel';
import {computeHardware,hardwareTotals,manualLines,type HardwareCatalogItem,type HardwareLine} from './hardwareModel';
import {defaultHardwareStatus,defaultLoadCatalog,useHardwareState,type HardwareStatusReply} from './hardwareState';
import {buildObra} from './obra';
import {checksSummary,exportChecks} from './exportChecks';
import ExportOpenActions from './ExportOpenActions';
import {exportedFile,exportedName,type ExportReply,type ExportedFile} from './exportOpen';
import type {Furniture} from '../../lib/model';
import release from '../version.json';
import './tokens.css';
import './cutlist.css';

// Pestaña «Piezas»: listado de partes de los muebles generados. Arriba, un resumen por material (placas,
// cantos y lo que no tiene tipo); debajo, una sección por material con sus piezas o sus tiras de canto.
// Solo lectura: Actualizar vuelve a leer, Exportar escribe un CSV y «Más» imprime o guarda el paquete de obra.
// 0.8.41: los herrajes se ven y se agregan en su módulo (HardwarePanel); acá solo suman al CSV y al paquete.
// 0.8.20: clic en una fila del resumen → su sección; clic en una pieza o tira → SketchUp la selecciona y la encuadra
// (todas las instancias de la fila; otro clic o ← → las recorre de a una) y «Volver a la vista anterior» deshace la vista.
export type CutlistViewProps={
  /** Hay guías generadas: sin ellas no se pide nada a Ruby. */
  ready:boolean;
  /** Fuente de datos; por defecto la acción Ruby `cutlist`. 0.8.46 (FUN-10): Ruby reusa la última lectura si el modelo
   * no cambió; `fresh` («Actualizar desde el modelo», «Reintentar») la vuelve a leer siempre. */
  load?:(options?:CutlistLoadOptions)=>Promise<CutlistData>;
  /** 0.8.50: vuelve a leer el modelo y rehace la guía conservando lo editado; al terminar cambia `load`. */
  onRefresh?:()=>Promise<boolean>;
  /** Guardado del CSV; por defecto la acción Ruby `cutlist_csv` (diálogo nativo para elegir el archivo). */
  saveCsv?:(csv:string,modelName:string)=>Promise<ExportReply>;
  /** Clic en una pieza o tira: todas las instancias de la fila (o una, con `focus`). Por defecto la acción Ruby
   * `piece_highlight` con encuadre: selecciona, mueve la cámara y dibuja el contorno. */
  highlight?:(pieceIds:string[],focus:number|null)=>Promise<CutlistHighlight>;
  /** «Volver a la vista anterior»: cámara, grupo abierto y selección de antes de mirar piezas (`piece_highlight_restore`). */
  restoreView?:()=>Promise<{restored?:boolean}>;
  /** Ir a Muebles; con `furnitureId` (0.8.44, «Ir a nombrar»), a ese mueble. */
  onGoToFurniture?:(furnitureId?:string)=>void;
  /** Lápiz: abre la ficha de la biblioteca en Materiales. */
  onCreateMaterial?:(modelMaterialId:string)=>void;
  onEditMaterial?:(catalogId:string)=>void;
  onOptimizeMaterial?:(catalogId:string,thicknessMm:number)=>void;
  onDataLoaded?:(data:CutlistData)=>void;
  /** 0.8.20: «Agregar 16 mm a la ficha» (espesor fuera de la lista); por defecto la acción Ruby `catalog_add_thickness`. */
  addThickness?:(catalogId:string,thicknessMm:number)=>Promise<unknown>;
  /** 0.8.50: fila para mostrar al llegar desde Maderera («Girar la veta en Piezas»); `onTargetShown` avisa que ya se mostró. */
  target?:{pieceId:string;sequence:number};
  onTargetShown?:()=>void;
  /** 0.8.26: «Girar veta 90°», «Veta automática» y (0.8.50) «Está bien» de una fila (todas sus piezas); por defecto la acción Ruby `piece_grain`. */
  changeGrain?:(ids:string[],mode:PieceGrainMode)=>Promise<PieceGrainResult>;
  /** 0.8.35 «Paquete de obra»: los muebles generados (matriz mundo y caja de cada pieza). Sin ellos el botón queda inactivo. */
  obraFurniture?:Furniture[];
  /** Guardado del paquete; por defecto la acción Ruby `obra_json` (compara con el modelo y abre el diálogo). */
  saveObra?:(json:string,modelName:string)=>Promise<ExportReply>;
  /** 0.8.36: fichas de la biblioteca para nombrar los herrajes calculados; por defecto la acción Ruby `catalog_load`. */
  loadCatalog?:()=>Promise<HardwareCatalogItem[]>;
  /** 0.8.39: lo elegido por pieza (`hardware_status`): el CSV y el paquete esperan a tenerlo. */
  hardwareStatus?:()=>Promise<HardwareStatusReply>;
  /** 0.8.41: abre el módulo Herrajes. */
  onGoToHardware?:()=>void;
  /** 0.8.49: abre Materiales desde el aviso de cantos pintados con un material que no es de tipo canto. */
  onOpenMaterials?:(materialName:string)=>void;
};

export type CutlistLoadOptions={fresh?:boolean};
const defaultLoad=(options?:CutlistLoadOptions)=>options?.fresh?request<CutlistData>('cutlist',{fresh:true}):request<CutlistData>('cutlist');
const defaultAddThickness=(id:string,thicknessMm:number)=>request('catalog_add_thickness',{id,thicknessMm});
const defaultSave=(csv:string,modelName:string)=>request<ExportReply>('cutlist_csv',{csv,modelName});
const defaultSaveObra=(json:string,modelName:string)=>request<ExportReply>('obra_json',{json,modelName});
const defaultHighlight=(pieceIds:string[],focus:number|null)=>request<{highlight?:CutlistHighlight}>('piece_highlight',{pieceIds,...(focus==null?{}:{focus}),frame:true})
  .then(result=>{if(!result?.highlight)throw new Error('Respuesta de resaltado incompatible: actualizá la extensión.');return result.highlight;});
const defaultRestore=()=>request<{restored?:boolean}>('piece_highlight_restore');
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
/** 0.8.50: el mueble elegido sigue al ir a otra sección y volver. Vale mientras la ventana está abierta y si ese mueble sigue. */
let lastFurniture={id:'',name:''};
const rememberedFurniture=(data:CutlistData)=>data.furniture.some(f=>f.id===lastFurniture.id&&f.name===lastFurniture.name)?lastFurniture.id:'';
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
  hardware:<><path d="M6 1.5h4v4l-1.2 1.2v7.8H7.2V6.7L6 5.5z"/><path d="M7.2 9.5h1.6M7.2 12h1.6"/></>,
  arrow:<path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5"/>,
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
/** 0.8.45 (DIS-05): «Sin ficha» va solo en la fila del resumen; la barra de cada sección no lo repite. */
const NO_FICHA=missingLabels(['ficha'])[0];

/** Nombre del material con su medida: «Placa / 18 mm» o «Canto / 0,45 mm x 22 mm» (lo aproximado, subrayado en ámbar). */
function MaterialName({row}:{row:Pick<SummaryRow,'kind'|'name'|'thicknessMm'|'widthMm'|'widthApprox'>}){
  if(row.kind!=='edge')return <><span className="cutlist-material-name">{row.name}</span>{row.thicknessMm!=null&&<> / <strong>{formatMm(row.thicknessMm)} mm</strong></>}</>;
  const width=row.widthMm==null?null:<strong className={row.widthApprox?'is-approx':undefined} title={row.widthApprox?'Ancho aproximado: espesor de la pieza':undefined}>{formatMm(row.widthMm)} mm</strong>;
  return <><span className="cutlist-material-name">{row.name}</span>{(row.thicknessMm!=null||width)&&<> / {row.thicknessMm!=null&&<strong>{formatMm(row.thicknessMm)} mm</strong>}{row.thicknessMm!=null&&width&&' x '}{width}</>}</>;
}

export default function CutlistView({ready,load=defaultLoad,saveCsv=defaultSave,highlight=defaultHighlight,restoreView=defaultRestore,onGoToFurniture,onEditMaterial,onOptimizeMaterial,onCreateMaterial,onDataLoaded,addThickness=defaultAddThickness,changeGrain=changePieceGrain,obraFurniture,saveObra=defaultSaveObra,loadCatalog=defaultLoadCatalog,
  hardwareStatus=defaultHardwareStatus,onGoToHardware,onOpenMaterials,onRefresh,target,onTargetShown}:CutlistViewProps){
  const [data,setData]=useState<CutlistData>(),[errorAt,setErrorAt]=useState({text:'',key:''}),[loading,setLoading]=useState(false),[notice,setNotice]=useState(''),[exported,setExported]=useState<{text:string;file:ExportedFile}>(),[failed,setFailed]=useState(false),[noticeKey,setNoticeKey]=useState('');
  const [furnitureId,setFurnitureId]=useState(''),[query,setQuery]=useState(''),[collapsed,setCollapsed]=useState<Set<string>>(()=>new Set()),[hidden,setHidden]=useState<Set<string>>(()=>new Set());
  const [look,setLook]=useState<Look>(),[canRestore,setCanRestore]=useState(false),[announce,setAnnounce]=useState(''),[flash,setFlash]=useState('');
  const [options,setOptions]=useState<CutlistOptions>(readOptions),[showOptions,setShowOptions]=useState(false),[exporting,setExporting]=useState(false);
  // 0.8.51: como el aviso, un error de una sección (`key`) sale en esa sección; los demás, arriba.
  const error=errorAt.text,setError=useCallback((text:string,key='')=>setErrorAt({text,key}),[]);
  // Veta (0.8.26): fila que está cambiando y el aviso de la última que no se pudo cambiar.
  const [grainBusy,setGrainBusy]=useState(''),[grainError,setGrainError]=useState<{key:string;text:string}>();
  const sequence=useRef(0),uid=useId(),optionsTrigger=useRef<HTMLButtonElement>(null),optionsPanel=useRef<HTMLDivElement>(null);
  const lookSequence=useRef(0),flashTimer=useRef<number|undefined>(undefined),summaryTable=useRef<HTMLTableElement>(null);
  useEffect(()=>()=>window.clearTimeout(flashTimer.current),[]);
  const refresh=useCallback(async(fresh=false)=>{
    if(!ready)return;
    const current=++sequence.current;setLoading(true);setError('');
    try{
      const result=await (fresh?load({fresh:true}):load());
      if(current!==sequence.current)return;
      if(!valid(result))throw new Error('Respuesta de piezas incompatible: actualizá la extensión.');
      setData(result);onDataLoaded?.(result);setLook(undefined);setFailed(false);
      setFurnitureId(id=>result.furniture.some(f=>f.id===id)?id:rememberedFurniture(result));
    }catch(value){if(current===sequence.current){setError(value instanceof Error?value.message:String(value));setFailed(true);}}
    finally{if(current===sequence.current)setLoading(false);}
  },[ready,load,onDataLoaded,setError]);
  useEffect(()=>{void refresh();},[refresh]);
  // 0.8.50: «Actualizar» vuelve a leer el modelo y rehace la guía (como en Muebles); al terminar cambia `load` y se relee solo.
  const [updating,setUpdating]=useState(false);
  const update=async()=>{if(!onRefresh){await refresh(true);return;}setUpdating(true);setError('');try{if(!await onRefresh())setFailed(true);}finally{setUpdating(false);}};
  // Herrajes (0.8.36 a 0.8.41): lo elegido por pieza y las fichas, para sumarlos al CSV y al paquete de obra.
  // 0.8.58: un nombre libre también puede ser el de una ficha (manualLines).
  const anyManual=!!obraFurniture?.some(f=>f.hardware?.length);
  const {catalog,roles,rolesState,needsHardware}=useHardwareState(data,{hardwareStatus,loadCatalog,wantCatalog:anyManual,furniture:obraFurniture});
  // FUN-09: el CSV y el paquete esperan a leer lo elegido por pieza; si no se pudo leer, salen igual (por el nombre) con aviso.
  const rolesSettled=rolesState.ready||!!rolesState.error,rolesMissing=rolesState.error?' Los herrajes elegidos por pieza no se pudieron leer: salen por el nombre de cada pieza.':'';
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
  // 0.8.49: el mismo aviso que Muebles; sale de las piezas que se ven con el filtro.
  const untypedEdges=useMemo(()=>data?untypedEdgeNames(filterPieces(data.pieces,filter)):[],[data,filter]);
  const nativeMaterialId=(key:string)=>{
    const section=sections.find(value=>value.info.key===key);
    const ids=section?section.pieces.flatMap(piece=>piece.material?.observedId?[piece.material.observedId]:piece.material?.observedIds||[]):edgeSections.find(value=>value.info.key===key)?.info.observedIds||[];
    const unique=[...new Set(ids)];return unique.length===1?unique[0]:undefined;
  };
  const summary=useMemo(()=>summaryRows(sections,edgeSections),[sections,edgeSections]);
  // Herrajes del mueble elegido (la búsqueda no los filtra: se calculan por mueble) y los agregados a mano en Herrajes.
  const hardware=useMemo(()=>data&&needsHardware?computeHardware({pieces:filterPieces(data.pieces,{furnitureId:furnitureId||undefined})},obraFurniture,catalog,roles):{lines:[] as HardwareLine[],notes:[] as string[]},[data,needsHardware,furnitureId,obraFurniture,catalog,roles]);
  const manual=useMemo(()=>!data?[]:data.furniture.filter(f=>!furnitureId||f.id===furnitureId).flatMap(entry=>manualLines(obraFurniture?.find(f=>f.id===entry.id)?.hardware,catalog).map(line=>({name:line.name,quantity:line.quantity,unit:line.unit,furnitureName:entry.name,furnitureId:entry.id,sku:line.ficha?.sku||null}))),[data,furnitureId,obraFurniture,catalog]);
  // 0.8.44 (SAL-02, SAL-17): nombres repetidos o de SketchUp y muebles de tamaño imposible, antes de exportar. No frena.
  const checks=useMemo(()=>data?exportChecks(data.furniture,obraFurniture):[],[data,obraFurniture]);
  const naming=checks.some(check=>check.kind==='repeated'||check.kind==='generic');
  const checkNote=(scope?:string)=>{const list=scope?checks.filter(check=>check.furnitureIds.includes(scope)):checks;return list.length?` ${checksSummary(list)}`:'';};
  // Orden del listado = orden del resumen (placas, cantos, «?»).
  const groups=useMemo(()=>{
    const byKey=new Map<string,{kind:'sheet'|'edge';section:CutlistSection|CutlistEdgeSection}>([...sections.map(section=>[section.info.key,{kind:'sheet' as const,section}] as const),...edgeSections.map(section=>[section.info.key,{kind:'edge' as const,section}] as const)]);
    return summary.map(row=>({row,...byKey.get(row.key)!}));
  },[summary,sections,edgeSections]);
  const shown=groups.filter(group=>!hidden.has(group.row.key));
  const shownSheets=shown.filter(group=>group.kind==='sheet').map(group=>group.section as CutlistSection),shownEdges=shown.filter(group=>group.kind==='edge').map(group=>group.section as CutlistEdgeSection);
  // 0.8.50: el CSV lleva los herrajes de las piezas que salen en él, no los de todo el mueble.
  const shownIds=new Set(shownSheets.flatMap(section=>section.pieces.map(piece=>piece.id))),whole=wholeFurniture(data?.pieces||[],shownIds);
  const csvHardware=hardwareOf(hardware.lines,shownIds),csvManual=manual.filter(line=>whole.has(line.furnitureId));
  // Un listado que se está releyendo o que no se pudo releer puede tener piezas que ya no están: no sale en el CSV ni en el paquete.
  const outdated=loading||updating||failed;
  // 0.8.52: el papel sale del taller sin la pantalla al lado: si no está todo, lo dice.
  const offSections=groups.filter(group=>hidden.has(group.row.key)).map(({row})=>row.kind==='edge'?row.name:sectionTitle(row));
  const partialFilters=[furnitureId&&`mueble ${data?.furniture.find(f=>f.id===furnitureId)?.name||''}`,query.trim()&&`búsqueda «${query.trim()}»`].filter(Boolean).join(' · ');
  const partial=[partialFilters,offSections.length&&`sin ${offSections.join(', ')}`].filter(Boolean).join(' · ');
  const totals=listTotals(shownSheets),edgeMetres=shownEdges.reduce((sum,section)=>sum+section.totals.lengthM,0);
  const allKeys=shown.map(group=>group.row.key);
  const anyOpen=allKeys.some(key=>!collapsed.has(key));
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
      if(look&&lookVisible)setLook({...look,focus:null,state:'restored',text});else showNotice(text);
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
  const chooseFurniture=(id:string)=>{lastFurniture={id,name:data?.furniture.find(f=>f.id===id)?.name||''};setFurnitureId(id);};
  // 0.8.50: desde Maderera se llega a una fila: sin filtros que la tapen, con su sección abierta y el foco en la pieza.
  const targetKey=useRef<number|undefined>(undefined),shownTarget=useRef(onTargetShown);shownTarget.current=onTargetShown;
  useEffect(()=>{
    if(!target||!data||loading||targetKey.current===target.sequence)return;
    targetKey.current=target.sequence;
    const piece=data.pieces.find(item=>item.ids.includes(target.pieceId)||item.id===target.pieceId);
    if(piece){
      const drop=(old:Set<string>)=>{if(!old.has(piece.sectionKey))return old;const next=new Set(old);next.delete(piece.sectionKey);return next;};
      lastFurniture={id:'',name:''};setFurnitureId('');setQuery('');setHidden(drop);setCollapsed(drop);
      const id=piece.id;requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const row=document.querySelector<HTMLElement>(`.cutlist-table tr[data-piece-id="${CSS.escape(id)}"]:not([data-side])`);
        row?.scrollIntoView({block:'center',behavior:smooth()});row?.querySelector<HTMLElement>('.cutlist-row-button')?.focus({preventScroll:true});
      }));
    }else{setNotice('Esa pieza ya no está en el listado.');setNoticeKey('');}
    shownTarget.current?.();
  },[target,data,loading]);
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
    showNotice('');setError('');
    try{await addThickness(info.catalogId,info.thicknessMm);showNotice(`${formatMm(info.thicknessMm)} mm agregado a los espesores de «${info.name}».`,info.key);await refresh(true);}
    catch(value){setError(value instanceof Error?value.message:String(value),info.key);}
  }
  // 0.8.26: girar la veta 90° o volver a la automática en todas las piezas de la fila; una operación en SketchUp
  // (Ctrl+Z la deshace) y el listado se vuelve a leer con largo y ancho según la veta nueva.
  async function grain(piece:CutlistPiece,key:string,mode:PieceGrainMode){
    if(grainBusy)return;
    setGrainBusy(key);setGrainError(undefined);showNotice('');setError('');
    try{
      const result=await changeGrain(piece.ids.length?piece.ids:[piece.id],mode);
      showNotice(grainNotice(mode,result?.pieces??piece.quantity,result?.warnings),piece.sectionKey);
      await refresh(true);
    }catch(value){setGrainError({key,text:value instanceof Error?value.message:String(value)});}
    finally{setGrainBusy('');}
  }
  /** Celda Veta: ↕/↔, auto/manual, avisos (caso ambiguo, no entra en la placa) y solo los botones que sirven en la fila. */
  function grainColumn(piece:CutlistPiece,key:string){
    const cell=grainCell(piece);
    if(!cell)return <td className="grain"><span className="sr-only">Sin veta</span></td>;
    const busy=grainBusy===key,failed=grainError?.key===key?grainError.text:'',can=grainActions(piece),off=!!grainBusy||loading;
    return <td className="grain">
      <span className={`cutlist-grain-cell is-${cell.source}`} title={cell.label}><span aria-hidden="true" className="cutlist-grain-symbol">{cell.symbol}</span><span className="sr-only">{cell.label}</span><small aria-hidden="true">{cell.source}</small></span>
      {fitsOnlyTurned(piece)&&<span className="cutlist-grain-review cutlist-grain-turn" role="note"><Icon name="warn"/>{TURN_TO_FIT}</span>}
      {cell.review&&<span className="cutlist-grain-review" role="note"><Icon name="warn"/>{cell.review}</span>}
      {cell.block&&<span className="cutlist-grain-blocked" role="note">{cell.block}</span>}
      {(can.rotate||can.auto||can.confirm)&&<span className="cutlist-grain-tools">
        {can.confirm&&<button type="button" disabled={off} aria-label={`Está bien la veta: ${piece.name}`} title="Deja fija esta veta y saca el aviso" onClick={()=>void grain(piece,key,'keep')}>Está bien</button>}
        {can.rotate&&<button type="button" disabled={off} aria-label={`Girar veta 90°: ${piece.name}`} title="Gira la veta de todas las piezas de la fila y su textura en SketchUp" onClick={()=>void grain(piece,key,'rotate')}>Girar veta 90°</button>}
        {can.auto&&<button type="button" disabled={off} aria-label={`Veta automática: ${piece.name}`} title="Vertical en puertas y laterales; a lo largo en zócalos; en piezas horizontales, el lado más largo" onClick={()=>void grain(piece,key,'auto')}>Veta automática</button>}
      </span>}
      {busy&&<span className="cutlist-grain-status" role="status">Cambiando la veta en SketchUp…</span>}
      {failed&&<span className="cutlist-grain-error" role="alert"><Icon name="warn"/>{failed}</span>}
    </td>;
  }
  // UX-09: aviso corto con el nombre del archivo y «Abrir» / «Abrir carpeta» (el paquete de obra, solo la carpeta).
  // 0.8.50: el aviso de «Exportar CSV de esta sección» sale en esa sección (`key`), no arriba de todo.
  function showNotice(text:string,key=''){setNotice(text);setNoticeKey(key);}
  function saved(result:ExportReply|undefined,text:string,folderOnly=false,key=''){const file=result&&exportedFile(result,folderOnly);showNotice(text,key);setExported(file?{text,file}:undefined);}
  const noticeBox=notice&&<><p className="cutlist-notice" role="status">{notice}</p>{exported?.text===notice&&<ExportOpenActions file={exported.file} onError={text=>setError(text,noticeKey)}/>}</>;
  const errorBox=error&&<div role="alert" className="cutlist-error"><span>{error}</span>{/generá las guías/i.test(error)&&onGoToFurniture&&!onRefresh?<button type="button" onClick={()=>onGoToFurniture()}>Ir a Muebles</button>:<button type="button" disabled={loading||updating} onClick={()=>void update()}>{onRefresh?'Actualizar desde el modelo':'Reintentar'}</button>}</div>;
  // 0.8.53: un CSV filtrado lo dice al guardarse, con el mismo texto que la hoja impresa. El de una sección lleva además lo buscado.
  const csvPartial=(only?:{key:string})=>{const row=only&&groups.find(group=>group.row.key===only.key)?.row,filters=[row&&`solo ${row.kind==='edge'?row.name:sectionTitle(row)}`,only?partialFilters:partial].filter(Boolean).join(' · ');return filters?` Listado parcial: ${filters}.`:'';};
  async function exportCsv(only?:{key:string;sheets:CutlistSection[];edges:CutlistEdgeSection[]}){
    if(!data||outdated||(!only&&!rolesSettled))return;
    setExporting(true);showNotice('');setError('');
    try{
      const result=await saveCsv(cutlistCsv(only?.sheets||shownSheets,only?.edges||shownEdges,only?[]:csvHardware,only?[]:csvManual),data.modelName);
      if(!result?.cancelled)saved(result,`CSV guardado${result&&exportedName(result)?`: ${exportedName(result)}`:''}.${csvPartial(only)}${only?'':rolesMissing}${checkNote(furnitureId||undefined)}`,false,only?.key);
    }catch(value){setError(value instanceof Error?value.message:String(value),only?.key);}
    finally{setExporting(false);}
  }

  // Paquete de obra: todas las piezas de todos los muebles generados (no solo lo que se ve), para App Santo.
  async function exportObra(){
    if(!rolesSettled)return;
    if(!data||!obraFurniture||outdated)return;
    setExporting(true);showNotice('');setError('');
    try{
      const obra=buildObra({version:release.version,exportedAt:new Date().toISOString(),data,furniture:obraFurniture,catalog,roles});
      const result=await saveObra(JSON.stringify(obra),data.modelName);
      if(!result?.cancelled)saved(result,`Paquete de obra guardado${result&&exportedName(result)?`: ${exportedName(result)}`:''}.${rolesMissing}${checkNote()}`,true);
    }catch(value){setError(value instanceof Error?value.message:String(value));}
    finally{setExporting(false);}
  }

  if(!ready)return <section className="cutlist cutlist-empty" aria-labelledby={`${uid}-title`}><span className="eyebrow">LISTADO DE PIEZAS</span><h2 id={`${uid}-title`}>Primero generá las guías en Muebles</h2><p>El listado se arma con los muebles generados: material, espesor, medidas y cantos de cada pieza.</p>{onGoToFurniture&&<button type="button" className="primary" onClick={()=>onGoToFurniture()}>Ir a Muebles</button>}</section>;

  const sigmaCell=(row:SummaryRow,column:'length'|'area'|'volume')=>{
    if(row.kind==='unknown')return <td key={column} className={`num is-hatched is-${column}`}><span className="sr-only">Sin dato: material sin tipo</span></td>;
    const value=column==='length'?row.lengthM:column==='area'?row.areaM2:row.volumeM3;
    const text=column==='volume'?volumeText(value):value==null?'—':column==='length'?formatMetres(value):formatM2(value);
    return <td key={column} className={`num is-${column}`}>{text}{text==='—'&&<span className="sr-only">{value==null?'Sin espesor en la ficha':'Menos de 0,001 m³'}</span>}</td>;
  };

  const inGroup=(key:string)=>!!key&&shown.some(group=>group.row.key===key);
  return <section className="cutlist cutlist-pieces" aria-labelledby={`${uid}-title`} aria-busy={loading||undefined}>
    <header className="cutlist-head page-header is-quiet">
      <h2 id={`${uid}-title`} className="page-header-title">Listado de piezas</h2>
      {/* Solo en papel: en pantalla el proyecto ya está en la barra de arriba. */}
      {data?.modelName&&<p className="cutlist-print-model">{data.modelName}</p>}
      <p className="cutlist-totals" role="status">{data?`${plural(totals.pieces,'pieza','piezas')} · ${plural(totals.materials,'material','materiales')} · ${formatM2(totals.areaM2)} · ${formatMetres(edgeMetres)} de canto`:loading?'Leyendo piezas del modelo…':''}{data&&totals.unassigned>0&&<strong className="cutlist-totals-loose"> · {formatMm(totals.unassigned)} sin material</strong>}</p>
      <div className="cutlist-actions page-header-actions">
        <button type="button" className="primary" disabled={!data||outdated||!shown.length||exporting||!rolesSettled} title={data&&!shown.length?'No hay piezas a la vista para exportar':'Guardar un CSV con las piezas que se ven y sus herrajes'} onClick={()=>void exportCsv()}><Icon name="export"/>Exportar CSV</button>
        <button type="button" disabled={loading||updating} title="Actualizar desde el modelo: piezas, materiales y cantos" onClick={()=>void update()}><Icon name="refresh"/>Actualizar desde el modelo</button>
        <ActionMenu label="Más acciones del listado" text="Más" items={[
          {label:'Imprimir',disabled:!data||outdated,onSelect:print},
          {label:'Paquete de obra',disabled:!data||outdated||!obraFurniture?.length||exporting||!rolesSettled,onSelect:()=>void exportObra()},
        ]}/>
        {canRestore&&!lookVisible&&restoreButton}
        <span className="cutlist-options-anchor"><button ref={optionsTrigger} type="button" className="cutlist-options-trigger" aria-label="Opciones" title="Opciones del listado" aria-expanded={showOptions} aria-controls={`${uid}-options`} onClick={()=>setShowOptions(value=>!value)}><Icon name="options"/></button>
          <div ref={optionsPanel} id={`${uid}-options`} className="cutlist-options" role="group" aria-label="Opciones del listado" tabIndex={-1} hidden={!showOptions}>
            <fieldset><legend>Columnas Σ del resumen</legend>
              {([['length','Longitud'],['area','Área'],['volume','Volumen']] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]} onChange={event=>setOptions(old=>({...old,[key]:event.target.checked}))}/>{label}</label>)}</fieldset>
            <fieldset><legend>Piezas</legend><label><input type="checkbox" checked={options.detail} onChange={event=>setOptions(old=>({...old,detail:event.target.checked}))}/>Detalle en la designación</label></fieldset>
            <p className="cutlist-options-unit"><span>Unidad</span> Milímetro (mm)</p>
            <button type="button" onClick={()=>setOptions({...DEFAULT_OPTIONS})}>Restablecer</button>
          </div></span>
        <HelpPopover title="Listado de piezas"><p>Resumen por material arriba: placas, cantos y lo que no tiene tipo («?»). Clic en una fila lleva a su sección; los avisos en rojo dicen qué le falta a la ficha.</p>
          <p>Clic en una pieza o tira: SketchUp la selecciona y la encuadra. Con varias iguales, otro clic (o ← →) las recorre. «~»: medida aproximada.</p>
          <p>Exportar CSV e Imprimir toman lo que se ve (filtros y secciones ocultas quedan afuera). El CSV suma los herrajes del módulo Herrajes y lleva ID mueble, SKU, unidad, veta y el canto de cada lado.</p>
          <p>Más → Paquete de obra: JSON con todos los muebles generados para el visor 3D de App Santo.</p></HelpPopover>
      </div>
    </header>
    <div className="cutlist-sheet">
      <div className="cutlist-filters">
        <div className="cutlist-field"><label htmlFor={`${uid}-furniture`}>Mueble</label><select id={`${uid}-furniture`} value={furnitureId} disabled={!data} onChange={event=>chooseFurniture(event.target.value)}><option value="">Todos los muebles</option>{data?.furniture.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
        <div className="cutlist-field cutlist-search"><label htmlFor={`${uid}-search`}>Buscar</label><input id={`${uid}-search`} type="search" value={query} placeholder="Código o nombre" disabled={!data} onChange={event=>setQuery(event.target.value)}/></div>
        {allKeys.length>0&&<button type="button" className="cutlist-fold-all" onClick={()=>setCollapsed(anyOpen?new Set(allKeys):new Set())}><Icon name={anyOpen?'up':'down'}/>{anyOpen?'Plegar todo':'Expandir todo'}</button>}
      </div>
      {!inGroup(errorAt.key)&&errorBox}
      {!inGroup(noticeKey)&&noticeBox}
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      {partial&&<p className="cutlist-print-partial"><strong>Listado parcial:</strong> {partial}.</p>}
      {data&&!data.complete&&<p className="cutlist-warning" role="note">Lectura incompleta: pueden faltar piezas o materiales.</p>}
      {checks.length>0&&<div className="cutlist-warning cutlist-checks" role="note" aria-labelledby={`${uid}-checks`}>
        <p id={`${uid}-checks`}><strong>Revisá antes de exportar</strong>{naming?': App Santo empareja los muebles por nombre.':'.'}</p>
        <ul>{checks.map(check=><li key={`${check.kind}:${check.furnitureIds.join(',')}`}>{check.text}</li>)}</ul>
        {onGoToFurniture&&<button type="button" onClick={()=>onGoToFurniture(checks[0].furnitureIds[0])}>{naming?'Ir a nombrar':'Ir a Muebles'}</button>}
      </div>}
      {untypedEdges.length>0&&<div className="cutlist-warning cutlist-untyped" role="note"><span>{untypedEdges.length===1?<>«{untypedEdges[0]}» está pintado en cantos, pero no es un material de tipo canto.</>:<>{untypedEdges.length} materiales pintados en cantos no son de tipo canto: {untypedEdges.slice(0,3).join(', ')}{untypedEdges.length>3?'…':''}.</>} Creá la ficha como canto en Materiales; no hace falta repintar.</span>
        {onOpenMaterials&&<button type="button" onClick={()=>onOpenMaterials(untypedEdges[0])}>{untypedEdges.length===1?'Abrir Materiales':'Abrir el primero'}</button>}</div>}
      {data&&!summary.length&&<p className="cutlist-none">{data.pieces.length?'Ninguna pieza coincide con el filtro.':'Los muebles generados no tienen piezas.'}</p>}
      {rolesState.error&&<div role="alert" className="cutlist-error"><span>{rolesState.error} Podés exportar igual: los herrajes salen por el nombre de cada pieza, sin lo elegido por pieza.</span><button type="button" onClick={()=>void refresh(true)}>Reintentar</button></div>}
      {summary.length>0&&<div className="cutlist-summary-wrap"><table ref={summaryTable} className="cutlist-summary">
        <caption className="sr-only">Resumen por material</caption>
        <thead><tr><th scope="col" rowSpan={sigma.length?2:1} className="type">Tipo</th><th scope="col" rowSpan={sigma.length?2:1}>Espesor / Material</th><th scope="col" rowSpan={sigma.length?2:1} className="qty">Cantidad</th>{sigma.length>0&&<th scope="colgroup" colSpan={sigma.length}>Σ</th>}</tr>
          {sigma.length>0&&<tr>{sigma.map(column=><th key={column} scope="col" className={`num is-${column}`}>{column==='length'?'Longitud':column==='area'?'Área':'Volumen'}</th>)}</tr>}</thead>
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
      </table></div>}
      <span id={`${uid}-summary-hint`} className="sr-only">Lleva a la sección con el detalle de este material.</span>
      {/* 0.8.41: los herrajes tienen su módulo; acá, cuántos suman al CSV y el acceso. */}
      {(csvHardware.length>0||csvManual.length>0)&&<p className="cutlist-hardware-link" role="note"><Icon name="hardware"/><span>Herrajes: {hardwareTotals(csvHardware,csvManual).join(' · ')}. Suman al CSV.</span>
        {onGoToHardware&&<button type="button" className="cutlist-link-button" onClick={onGoToHardware}>Ver herrajes<Icon name="arrow"/></button>}</p>}
      <span id={`${uid}-row-hint`} className="sr-only">La selecciona y la encuadra en SketchUp. Con varias piezas iguales, otro clic o las flechas izquierda y derecha las recorren de a una.</span>
      {groups.map(({row,kind,section},index)=>{
        if(hidden.has(row.key))return null;
        const open=!collapsed.has(row.key),bodyId=`${groupId(index)}-body`,titleId=`${groupId(index)}-title`,title=row.kind==='edge'?row.name:sectionTitle(row);
        const sheet=kind==='sheet'?section as CutlistSection:undefined,edge=kind==='edge'?section as CutlistEdgeSection:undefined;
        const note=sheet?grainNote(sheet.info,sheet.pieces):undefined,grained=sheet?.info.grain===true;
        const menu:ActionMenuItem[]=[{label:'Volver al resumen',onSelect:()=>backToSummary(row.key)},
          {label:'Exportar CSV de esta sección',disabled:outdated||exporting,onSelect:()=>void exportCsv(sheet?{key:row.key,sheets:[sheet],edges:[]}:{key:row.key,sheets:[],edges:[edge!]})},
          ...(row.catalogId&&onEditMaterial?[{label:'Editar la ficha en Materiales',onSelect:()=>onEditMaterial(row.catalogId!)}]:[]),
          {label:'Ocultar la sección',onSelect:()=>flip(setHidden,row.key)}];
        return <section key={row.key} id={groupId(index)} className={`cutlist-group is-${row.kind}${flash===row.key?' is-flash':''}`} aria-labelledby={titleId}>
          <div className="cutlist-group-bar">
            <TypeIcon kind={row.kind}/>
            <h3 id={titleId} tabIndex={-1} className="cutlist-group-title"><Dot color={row.color}/><MaterialName row={row}/></h3>
            <Warnings items={row.warnings.filter(text=>text!==NO_FICHA)}/>
            {sheet?.info.thicknessInList===false&&<span className="cutlist-flag" role="note">Espesor fuera de la lista de la ficha</span>}
            {sheet?.info.thicknessInList===false&&sheet.info.catalogId&&<button type="button" disabled={loading} onClick={()=>void addToFicha(sheet.info)}>Agregar {formatMm(sheet.info.thicknessMm)} mm a la ficha</button>}
            {note&&<span className="cutlist-grain"><Icon name="grain"/>{note}</span>}
            <span className="cutlist-group-count">{sheet?plural(sheet.totals.pieces,'pieza','piezas'):plural(edge!.totals.strips,'tira','tiras')}</span>
            <span className="cutlist-group-tools">
              <ActionMenu label={`Más acciones de ${title}`} items={menu}/>
              <button type="button" className="cutlist-icon-button" aria-expanded={open} aria-controls={bodyId} aria-label={`${open?'Plegar':'Desplegar'} ${title}`} title={open?'Plegar':'Desplegar'} onClick={()=>flip(setCollapsed,row.key)}><Icon name={open?'up':'down'}/></button>
            </span>
          </div>
          {(noticeKey===row.key&&notice||errorAt.key===row.key&&error)&&<div className="cutlist-group-notice">{errorAt.key===row.key&&errorBox}{noticeKey===row.key&&noticeBox}</div>}
          <div id={bodyId} className="cutlist-table-wrap" hidden={!open}>
            {sheet&&<table className="cutlist-table">
              <caption className="sr-only">Piezas de {title}</caption>
              <thead><tr><th scope="col" rowSpan={2} className="no">No.</th><th scope="col" rowSpan={2} data-title={title}>Designación</th><th scope="col" rowSpan={2} className="qty">Cant.</th><th scope="colgroup" colSpan={row.kind==='unknown'?3:2}>Finales</th>{grained&&<th scope="col" rowSpan={2} className="grain">Veta</th>}</tr>
                <tr><th scope="col" className="num"><abbr title="Longitud">L</abbr></th><th scope="col" className="num"><abbr title="Ancho">A</abbr></th>{row.kind==='unknown'&&<th scope="col" className="num is-thickness"><abbr title="Espesor">E</abbr></th>}</tr></thead>
              <tbody>{sheet.pieces.map((piece,rowIndex)=>{const key=`${row.key}:${piece.id}`,approx=!piece.rectangular;
                return <tr key={piece.id} className={selected===key?'is-selected':undefined} aria-current={selected===key?'true':undefined} onClick={event=>{if(!onControl(event))activate(piece,key,row.key,piece.name);}} data-piece-id={piece.id}>
                  <td className="no">{rowLetter(rowIndex)}</td>
                  <td className="designation"><button type="button" className="cutlist-row-button" title="Ver en SketchUp" aria-describedby={`${uid}-row-hint`} onClick={()=>activate(piece,key,row.key,piece.name)} onKeyDown={event=>stepKey(event,piece,key,row.key,piece.name)}>{piece.name}</button>
                    {options.detail&&<small className="cutlist-detail"> ({designationDetail(piece)})</small>}
                    {piece.grain==='width'&&<span className="cutlist-flag">Fibra a lo ancho</span>}{approx&&<span className="cutlist-flag">No rectangular: medidas de la caja</span>}
                    {edgeReviews(piece).map(text=><span key={text} className="cutlist-flag cutlist-edge-review">{text}</span>)}
                    {lookPanel(piece,key,row.key,piece.name)}</td>
                  <td className="num qty">{piece.quantity}</td>
                  <td className="num">{finalMm(piece.lengthMm,approx)}</td><td className="num">{finalMm(piece.widthMm,approx)}</td>{row.kind==='unknown'&&<td className="num is-thickness">{finalMm(piece.thicknessMm,approx)}</td>}
                  {grained&&grainColumn(piece,key)}
                </tr>;})}</tbody>
            </table>}
            {edge&&<table className="cutlist-table">
              <caption className="sr-only">Tiras de {title}</caption>
              <thead><tr><th scope="col" rowSpan={2} className="no">No.</th><th scope="col" rowSpan={2} data-title={title}>Designación</th><th scope="col" rowSpan={2} className="qty">Cant.</th><th scope="col" className="num finals">Finales</th></tr>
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
