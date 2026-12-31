import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type MouseEvent as ReactMouseEvent} from 'react';
import type {Catalog,CatalogItem} from './WorkshopPanel';
import {request} from './bridge';
import {layoutBox} from '../../lib/cssZoom';
import type {QuickIntent} from './quickActions';
import HelpPopover from './HelpPopover';
import {paletteSections,projectIds,type ProjectMaterials} from './materialLibraryModel';
import {fitsCard,matchesSearch,splitName} from './smartPaintModel';
import TextZoomControl from './TextZoomControl';
import './tokens.css';
import './smart-paint.css';

type Mode='sheet'|'edge'|'remove_edge'|'replace';
type NativeMaterial={designReady?:boolean;id:string;name:string;color?:number[]|string;hasTexture:boolean;binding?:{uuid:string;catalogId:string;kind:string}|null;issues?:string[]};
type Sample={selectable?:boolean;catalogId?:string;kind?:'sheet'|'edge';materialUuid?:string;name?:string;issues?:string[]};
type ToolState={options?:Partial<Settings>&{materialUuid?:string};requiresSharedReview?:boolean;materialLost?:boolean;active:boolean;mode?:Mode|'sample';contextChanged?:boolean;contextRestored?:boolean;sampleSequence?:number;sample?:Sample|null;changed?:boolean;queuedCount?:number;hover?:Hover|null;message?:string;error?:string;sampling?:boolean;missing?:Missing|null;transparency?:boolean;eyedropperKey?:EyedropperKey};
// Hito 7 (DISENO_AVANZADO §2.6–2.8): resumen de lo que falta pintar, transparencia y tecla del cuentagotas.
type Missing={enabled:boolean;withoutSheet:number;evaluated?:number;truncated?:boolean};
type EyedropperKey='alt'|'shift';
type EdgeCount=1|2|4;
// Hito 2 (DISENO §3): Ruby adelanta en el hover el veredicto, las copias y los cantos que tocaría el clic.
// 0.8.41: de qué está pintada HOY la pieza (placa) o el canto bajo el cursor; Ruby lo lee una vez por pieza.
type HoverCurrent={part:'sheet'|'edge'|'sample';state:'painted'|'inherited'|'none'|'unknown';label?:string;name?:string;detail?:string|null;color?:number[]|null;same?:boolean};
type Hover={current?:HoverCurrent;pieceId:string;faceId:string;name?:string;affectedPaths?:string[];faceCount?:number;sharedCount?:number;side?:string;scope?:'unique'|'all';edgeCount?:EdgeCount;expandedFaceIds?:string[];verdict?:{ok:boolean;reason?:string|null;neutral?:boolean};depth?:{index:number;count:number}};
type Settings={eyedropperKey?:EyedropperKey;immediate?:boolean;immediatePiece?:boolean;paintScope:'face'|'piece';edgeCount:EdgeCount;lastMaterials?:Partial<Record<'sheet'|'edge',string>>;mode:Mode;catalogId:string;sourceMaterialUuid:string;replacementKind:'sheet'|'edge';axes:[number,number];side:'front'|'back'|'both';scope:'all'|'unique';batch:boolean;unpaint?:boolean};
// Computed in Ruby (PaintMaterials, 0.8.8): the palette never re-derives readiness.
export type PaintState={state:'ready'|'installable'|'needs_visual'|'asset_missing'|'asset_corrupt'|'texture_mismatch'|'binding_conflict';message:string;action?:'assign_visual'|'library';materialUuid?:string};
// projectMaterials (0.8.31): fichas elegidas para este SKP; un backend viejo no la manda y se lista todo.
type Loaded={catalog:Catalog;visuals:{materials:NativeMaterial[]};projectMaterials?:ProjectMaterials;paintStates?:Record<string,PaintState>;thumbnails?:Record<string,string>;settings?:Partial<Settings>;toolState:ToolState};
type Prepared={catalogId:string;materialUuid:string;installed:boolean;message:string};
type PrepareResult={prepared:Prepared;paintStates?:Record<string,PaintState>;visuals?:{materials:NativeMaterial[]}};
type Result={toolState:ToolState;scan?:unknown;scanRequired?:boolean;refreshWarning?:string;prepared?:Prepared;paintStates?:Record<string,PaintState>;visuals?:{materials:NativeMaterial[]}};
export type PaintTarget={catalogId:string;name:string;kind:'sheet'|'edge';thicknessMm:number|null;assign?:boolean};
const immediateDefaults={immediate:true,immediatePiece:true,paintScope:'piece' as const,side:'both' as const,scope:'unique' as const,batch:false};
const defaults:Settings={paintScope:'face',edgeCount:1,mode:'sheet',catalogId:'',sourceMaterialUuid:'',replacementKind:'sheet',axes:[0,1],side:'front',scope:'unique',batch:false};
const edgeModes=(mode?:string)=>mode==='edge'||mode==='remove_edge';
const edgeCountOf=(value:unknown):EdgeCount|undefined=>value===1||value===2||value===4?value:undefined;
const depthOf=(hover?:Hover|null)=>{const depth=hover?.depth;return depth&&Number.isInteger(depth.index)&&Number.isInteger(depth.count)&&depth.count>1&&depth.index>=0&&depth.index<depth.count?depth:undefined;};
function currentText(current:HoverCurrent){
 if(current.state==='none')return current.part==='sheet'?'Sin pintar':current.part==='edge'?'Sin canto':'Sin material';
 return current.state==='unknown'?'':`${current.name||''}${current.state==='inherited'?' (heredado)':''}`;
}
function HoverMaterial({current}:{current?:HoverCurrent}){
 if(!current||current.state==='unknown')return null;
 const color=Array.isArray(current.color)&&current.color.length===3?`rgb(${current.color.map(value=>Math.max(0,Math.min(255,Math.round(Number(value)||0)))).join(',')})`:undefined;
 const text=currentText(current);
 return <> · <span className={`immediate-hover-swatch${current.state==='none'?' empty':''}`} style={color?{background:color}:undefined} aria-hidden="true"/><span title={[`${current.label||'Material'}: ${text}`,current.detail].filter(Boolean).join(' · ')}>{text}</span></>;
}
// 0.8.50: el final del nombre (el espesor o el código) siempre se ve; si no entra, se corta el medio.
function SplitName({name}:{name:string}){const [head,tail]=splitName(name);return <><span className="name-head">{head}</span>{tail&&<span className="name-tail">{tail}</span>}</>;}
const edgeLabel=(count:EdgeCount)=>count===1?'1 canto':count===2?'2 cantos opuestos':'4 cantos';
const labels:[Mode,string][]=[['sheet','Placas'],['edge','Cantos'],['remove_edge','Quitar cantos'],['replace','Reemplazar']];
// 0.8.63: el motivo va debajo del nombre del material; no lo repite.
function ownMessage(text:string,name:string){const rest=text.startsWith(`«${name}» `)?text.slice(name.length+3):text;return rest.charAt(0).toLocaleUpperCase('es')+rest.slice(1);}
function designReady(item:CatalogItem){
 const photo=item.observed?.photo;
 return !!photo&&typeof photo==='object'&&!Array.isArray(photo)&&(photo as Record<string,unknown>).schema===1&&(photo as Record<string,unknown>).designReady===true;
}
const PAINTABLE=new Set(['ready','installable']);
// Ready (bound in this model) or installable on choice. Commercial approval is irrelevant.
function usableForPainting(item:CatalogItem,data?:{paintStates?:Record<string,PaintState>;visuals:{materials:NativeMaterial[]}}){
 if(item.kind!=='sheet'&&item.kind!=='edge')return false;
 const state=data?.paintStates?.[item.id];
 if(data?.paintStates)return !!state&&PAINTABLE.has(state.state);
 // Without Ruby states (older bridge), "ready" = a bound native material without design issues.
 return designReady(item)||!!data?.visuals.materials.some(material=>material.binding?.catalogId===item.id&&material.binding.kind===item.kind&&!material.issues?.length);
}
function rgb(hex:string){const value=/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);return value?[1,2,3].map(index=>parseInt(value[index],16)):undefined;}
function swatch(material:NativeMaterial){if(Array.isArray(material.color))return `rgb(${material.color.slice(0,3).join(',')})`;if(typeof material.color==='string'&&/^#[\da-f]{6}$/i.test(material.color))return material.color;return undefined;}
// Only embedded raster previews supplied by the local importer. Never render SVG,
// URLs or paths from SKM metadata, and never fabricate a wood texture.
function rasterPreview(value:unknown){return typeof value==='string'&&value.length<=2_000_000&&/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?value:undefined;}
function ModeGlyph({mode}:{mode:Mode|'sample'}){
 const paths:Record<Mode|'sample',string>={sheet:'M4 4h13v16H4zM8 8h5m-5 4h3m2 6 7-10',edge:'M4 4h16v16H4zM16 6v12',remove_edge:'M4 4h9v16H4zM12 15l5-5 5 5-5 5z',replace:'M4 7h14l-4-4m4 4-4 4M20 17H6l4 4m-4-4 4-4',sample:'m5 18 10-10 3 3L8 21H5zm8-12 7 7m-3-7 3-3 3 3-3 3'};
 return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[mode]}/></svg>;
}
export default function SmartPaintPalette({onClose,onManage,onApplied,quickIntent,initialCompact=false,initialCatalogId,onCreateMaterial,onAssignPhoto,autoStart=false,quickMode=false}:{quickMode?:boolean;autoStart?:boolean;onCreateMaterial?:()=>void;onAssignPhoto?:(target:PaintTarget)=>void;initialCatalogId?:string;initialCompact?:boolean;quickIntent?:QuickIntent;onClose:()=>void;onManage:(destination:'catalog'|'visuals')=>void;onApplied:(scan:unknown,warning?:string)=>void}){
 const [loaded,setLoaded]=useState<Loaded>(),[settings,setSettings]=useState<Settings>(quickMode?{...defaults,...immediateDefaults}:defaults),[tool,setTool]=useState<ToolState>({active:false}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState(''),[favorites,setFavorites]=useState(false),[compact,setCompact]=useState(initialCompact),[restorePlate,setRestorePlate]=useState(false),[sampleMode,setSampleMode]=useState(false),[sampledMaterialUuid,setSampledMaterialUuid]=useState(''),[recentIds,setRecentIds]=useState<string[]>([]),[installing,setInstalling]=useState(''),[colors,setColors]=useState<Record<string,string>>({}),[pendingShare,setPendingShare]=useState<boolean|null>(null),[transparency,setTransparency]=useState(false);
 // 0.8.50: material recién tomado con el cuentagotas (se empieza a pintar con él) y Escape pedido desde la paleta.
 const [taken,setTaken]=useState<{catalogId:string;materialUuid:string;kind:'sheet'|'edge'}>(),[escape,setEscape]=useState(false);
 const moreMenu=useRef<HTMLDetailsElement>(null),pickedByMouse=useRef(false);
 // Hito 2 (H1): «Todas» deriva de la verdad de Ruby; a lo sumo un valor optimista del change() en vuelo (shareSeq), que solo limpia la respuesta de ESE request.
 const shareAll=quickMode&&(pendingShare??(tool.active&&tool.options?.scope==='all')),shareSeq=useRef(0),shareInFlight=useRef(0),stalePush=useRef<ToolState|null>(null);
 // Hito 2 · PINTURA-02: «Todas las iguales» es la autorización del propio toggle (DISENO §1). Vive solo en
 // la paleta inmediata, nunca en settings, y vuelve a «Solo esta» con cada cambio de material/modo o cierre.
 // Latest palette data for callbacks that run after awaits (avoids stale closures).
 const loadedRef=useRef<Loaded|undefined>(undefined);useEffect(()=>{loadedRef.current=loaded;},[loaded]);
 const [libraryRevision,setLibraryRevision]=useState(0),appliedLibraryRevision=useRef(0),libraryRefreshError=useRef<string|undefined>(undefined);
 const hasLoaded=!!loaded;
 useEffect(()=>{
  const changed=()=>setLibraryRevision(value=>value+1);
  window.addEventListener('planos-santo-material-library-changed',changed);
  return()=>window.removeEventListener('planos-santo-material-library-changed',changed);
 },[]);
 useEffect(()=>{
  // Defer while this dialog is editing/installing; a remote change must not
  // replace its selection, UUID, colour/photo drafts, search or active Tool.
  if(!hasLoaded||busy||libraryRevision<=appliedLibraryRevision.current)return;
  let cancelled=false;const epoch=contextEpoch.current;let retryDelay=80;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const refresh=()=>{void request<Loaded>('smart_palette_load').then(result=>{
   if(cancelled||epoch!==contextEpoch.current)return;
   loadedRef.current=result;setLoaded(result);appliedLibraryRevision.current=libraryRevision;
   const previousError=libraryRefreshError.current;if(previousError){setError(current=>current===previousError?'':current);libraryRefreshError.current=undefined;}
  }).catch(value=>{
   if(cancelled||epoch!==contextEpoch.current)return;
   const message=value instanceof Error?value.message:String(value);
   // The OTHER HtmlDialog can hold the native controller busy (e.g. a picker).
   // Keep this invalidation pending, without polling hover or retrying failures
   // such as a corrupt catalog. Cleanup cancels timers and obsolete responses.
   if(message==='Esperá a que termine la operación actual.'){
    timer=setTimeout(refresh,retryDelay);retryDelay=Math.min(retryDelay*2,2000);
   }else{libraryRefreshError.current=message;setError(message);}
  });};
  timer=setTimeout(refresh,40);
  return()=>{cancelled=true;clearTimeout(timer);};
 },[libraryRevision,busy,hasLoaded]);
 const applyPaintData=useCallback((states?:Record<string,PaintState>,visuals?:{materials:NativeMaterial[]})=>{
  const previous=loadedRef.current;if(!states||!previous)return;
  const next={...previous,paintStates:states,...(visuals?{visuals}:{})};loadedRef.current=next;setLoaded(next);
 },[]);
 const rememberRecent=useCallback((id:string)=>{setRecentIds(previous=>[id,...previous.filter(other=>other!==id)].slice(0,5));},[]);
 const appliedQuick=useRef(0),lastSample=useRef<number|null>(null),contextEpoch=useRef(0),initialChoice=useRef(initialCatalogId),initialAutoStart=useRef(autoStart),initialQuickMode=useRef(quickMode),autoStartDone=useRef(false),lastNativeChoice=useRef('');
 const acceptState=useCallback((incoming:ToolState)=>{
  const loaded=loadedRef.current;
  // Hito 7: un material cambiado desde la vista (recientes/cuentagotas) llega con scope 'unique' desde Ruby; la paleta no lo reescribe.
  const state=incoming;
  if(typeof state.transparency==='boolean')setTransparency(state.transparency);
  if(state.eyedropperKey==='alt'||state.eyedropperKey==='shift'){const key=state.eyedropperKey;setSettings(previous=>previous.eyedropperKey===key?previous:{...previous,eyedropperKey:key});}
  setTool(state);
  // 0.8.63: detenida la herramienta, la paleta deja de decir «Tomá un material» (ya no toma nada).
  if(state.active)setSampleMode(state.mode==='sample');else if(quickMode)setSampleMode(false);
  if(state.options&&state.mode!=='sample'){
   const options=state.options;
   if(options.catalogId&&lastNativeChoice.current!==options.catalogId&&loaded?.catalog.items.some(item=>item.id===options.catalogId&&usableForPainting(item,loaded))){lastNativeChoice.current=options.catalogId;rememberRecent(options.catalogId);}
   setSettings(previous=>({...previous,
    ...(['sheet','edge','remove_edge','replace'].includes(options.mode||'')?{mode:options.mode}:{}),
    ...(options.paintScope==='face'||options.paintScope==='piece'?{paintScope:options.paintScope}:{}),
    ...(edgeCountOf(options.edgeCount)&&(!quickMode||edgeModes(options.mode))?{edgeCount:options.edgeCount}:{}),
    ...(!quickMode&&(options.scope==='unique'||options.scope==='all')?{scope:options.scope}:{}),
    ...(options.side==='front'||options.side==='back'||options.side==='both'?{side:options.side}:{}),
    ...(typeof options.batch==='boolean'?{batch:options.batch}:{}),
    ...(Array.isArray(options.axes)&&options.axes.length===2&&options.axes.every(axis=>Number.isInteger(axis)&&axis>=0&&axis<=2)&&options.axes[0]!==options.axes[1]?{axes:options.axes}:{}),
    ...(typeof options.catalogId==='string'?{catalogId:loaded?.catalog.items.some(item=>item.id===options.catalogId&&usableForPainting(item,loaded))?options.catalogId:''}:{}),
    // 0.9.3: «Sin material» elegido a propósito, acá o en la vista. Sin la marca nunca se da por elegido.
    unpaint:options.unpaint===true,...(options.unpaint===true?{catalogId:''}:{})
   }));
   if(options.materialUuid){const material=loaded?.visuals.materials.find(material=>material.binding?.uuid===options.materialUuid&&material.binding?.catalogId===options.catalogId&&!material.issues?.length);setSampledMaterialUuid(material?options.materialUuid:'');}
  }
  if(state.contextChanged){contextEpoch.current+=1;loadedRef.current=undefined;setLoaded(undefined);setError(state.error||'Cambió el modelo activo. Actualizá desde el modelo.');return;}
  if(state.contextRestored){const epoch=++contextEpoch.current;setError('');void request<Loaded>('smart_palette_load').then(result=>{if(contextEpoch.current===epoch){loadedRef.current=result;setLoaded(result);setTool(result.toolState);setNotice('Modelo original recuperado. Revisá el material y autorizá nuevamente el alcance antes de pintar.');}}).catch(error=>{if(contextEpoch.current===epoch)setError(error instanceof Error?error.message:String(error));});return;}
  if(state.mode!=='sample'||!state.sample){lastSample.current=null;return;}
  if(state.sampleSequence===lastSample.current)return;lastSample.current=state.sampleSequence??null;
  const sample=state.sample;
  const item=loaded?.catalog.items.find(item=>item.id===sample.catalogId&&item.kind===sample.kind&&usableForPainting(item,loaded));
  const material=loaded?.visuals.materials.find(material=>material.binding?.uuid===sample.materialUuid&&material.binding?.catalogId===sample.catalogId&&material.binding?.kind===sample.kind&&!material.issues?.length);
  
  if(sample.selectable===true&&item&&material){
   setSettings(previous=>({...previous,mode:sample.kind==='edge'?'edge':'sheet',catalogId:item.id,sourceMaterialUuid:'',unpaint:false}));setSampledMaterialUuid(sample.materialUuid||'');rememberRecent(item.id);setRestorePlate(false);setQuery('');setFavorites(false);
   if(quickMode)setTaken({catalogId:item.id,materialUuid:sample.materialUuid||'',kind:sample.kind==='edge'?'edge':'sheet'});
   setNotice(`Material tomado: ${item.name}. No se pintó ninguna cara. Elegí Placas o Cantos y revisá el alcance antes de activar.`);
  }else{setSampledMaterialUuid('');setSettings(previous=>({...previous,catalogId:'',sourceMaterialUuid:''}));const message=sample.issues?.join(' ')||'Material sin asociación aprobada. Revisalo en la biblioteca antes de pintar.';if(quickMode)setError(message);else setNotice(message);}
 },[rememberRecent,quickMode]);
 const run=useCallback(async(operation:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await operation();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}},[]);
 const accept=useCallback(async(result:Result)=>{applyPaintData(result.paintStates,result.visuals);if(result.prepared?.installed)setNotice(result.prepared.message);acceptState(result.toolState);if(result.toolState.contextChanged)return;if(result.scan)onApplied(result.scan,result.refreshWarning);else if(result.scanRequired){try{onApplied(await request('scan'),result.refreshWarning);}catch(e){onApplied(undefined,`El modelo cambió. Actualizá desde el modelo antes de exportar. ${e instanceof Error?e.message:String(e)}`);}}else if(result.refreshWarning)onApplied(undefined,result.refreshWarning);},[onApplied,acceptState,applyPaintData]);
 async function stop(){const result=await request<Result>('smart_tool_stop');await accept(result);return result;}
 useEffect(()=>{if(!initialCompact||quickIntent)return;let mounted=true;void request('smart_palette_compact',{compact:true}).then(()=>{if(mounted)setCompact(true);}).catch(error=>{if(mounted)setError(error instanceof Error?error.message:String(error));});return()=>{mounted=false;};},[initialCompact,quickIntent]);
 // claim: only opening Pintar takes over painting (Ruby closes the other palette); background reloads never do.
 useEffect(()=>{let mounted=true;void request<Loaded>('smart_palette_load',{claim:true}).then(result=>{if(mounted){loadedRef.current=result;setLoaded(result);
    const chosen=initialChoice.current?result.catalog.items.find(item=>item.id===initialChoice.current&&usableForPainting(item,result)):undefined;
    const persisted=edgeCountOf(result.settings?.edgeCount)??1,activeOptions=result.toolState.active?result.toolState.options:undefined;
    setSettings({...defaults,...result.settings,edgeCount:persisted,...(activeOptions||{}),...(activeOptions?.unpaint===true?{catalogId:''}:{}),...(initialQuickMode.current?{...immediateDefaults,edgeCount:(edgeModes(activeOptions?.mode)?edgeCountOf(activeOptions?.edgeCount):undefined)??persisted}:{}),...(chosen?{mode:chosen.kind as 'sheet'|'edge',catalogId:chosen.id,sourceMaterialUuid:'',...(initialAutoStart.current?(initialQuickMode.current?immediateDefaults:{scope:'unique' as const,side:'front' as const,batch:false,paintScope:'face' as const,edgeCount:1 as const}):{})}:initialChoice.current?{mode:'sheet' as const,catalogId:'',sourceMaterialUuid:''}:{})});
    setRestorePlate(!chosen&&result.settings?.mode==='remove_edge'&&!!result.settings.catalogId);setTool(result.toolState);if(typeof result.toolState.transparency==='boolean')setTransparency(result.toolState.transparency);if(result.toolState.active){autoStartDone.current=true;setSampleMode(result.toolState.mode==='sample');const uuid=result.toolState.options?.materialUuid;if(uuid)setSampledMaterialUuid(uuid);}
    if(initialChoice.current&&!chosen)setNotice('El material elegido no está listo para diseño ni aprobado para compra. Revisalo en la biblioteca antes de pintar.');}}).catch(e=>{if(mounted)setError(e instanceof Error?e.message:String(e));});return()=>{mounted=false;};},[]);
 useEffect(()=>{if(!tool.active||busy)return;let running=false,mounted=true;const timer=setInterval(()=>{if(running)return;running=true;void request<Result>('smart_tool_status').then(async result=>{if(mounted)await accept(result);}).catch(e=>{if(mounted)setError(e instanceof Error?e.message:String(e));}).finally(()=>{running=false;});},1000);return()=>{mounted=false;clearInterval(timer);};},[tool.active,busy,accept]);
 useEffect(()=>{function update(event:Event){const state=(event as CustomEvent<ToolState>).detail;if(!state||typeof state.active!=='boolean')return;if(quickMode&&shareInFlight.current){stalePush.current=state;return;}acceptState(state);}window.addEventListener('planos-santo-smart-paint',update);return()=>window.removeEventListener('planos-santo-smart-paint',update);},[acceptState,quickMode]);
 useEffect(()=>{if(!loaded||!quickIntent||appliedQuick.current>=quickIntent.sequence)return;appliedQuick.current=quickIntent.sequence;
  void run(async()=>{
   setQuery('');setFavorites(false);
   if(quickIntent.action==='sheet'||quickIntent.action==='edge'||quickIntent.action==='remove_edge'){
    const mode=quickIntent.action,kind=mode==='edge'?'edge':'sheet';if(mode!==settings.mode)setSampledMaterialUuid('');setSampleMode(false);setRestorePlate(false);
    setSettings(previous=>({...previous,mode,unpaint:false,sourceMaterialUuid:'',catalogId:mode!=='remove_edge'&&loaded.catalog.items.some(item=>item.id===previous.catalogId&&usableForPainting(item,loaded)&&item.kind===kind)?previous.catalogId:''}));
   }else if(quickIntent.action==='sample'){setSampleMode(true);setSampledMaterialUuid('');}
   await request('smart_palette_compact',{compact:true});if(appliedQuick.current!==quickIntent.sequence)return;setCompact(true);
   const lastItem=loaded.catalog.items.find(item=>item.id===settings.catalogId&&usableForPainting(item,loaded)&&item.kind===(quickIntent.action==='edge'?'edge':'sheet'));
   const lastMaterial=lastItem&&loaded.visuals.materials.find(material=>material.binding?.catalogId===lastItem.id&&material.binding.kind===lastItem.kind&&!material.issues?.length&&(!sampledMaterialUuid||material.binding.uuid===sampledMaterialUuid));
   const canResume=(quickIntent.action==='sheet'||quickIntent.action==='edge')&&!quickIntent.toggleOff&&settings.scope==='unique'&&settings.axes.length===2&&settings.axes[0]!==settings.axes[1]&&settings.axes.every(axis=>Number.isInteger(axis)&&axis>=0&&axis<=2)&&['face','piece'].includes(settings.paintScope)&&[1,2,4].includes(settings.edgeCount)&&lastItem&&lastMaterial?.binding;
   if(canResume){
    rememberRecent(lastItem.id);
    await accept(await request<Result>(quickMode?'smart_quick_start':'smart_tool_start',quickMode?{mode:quickIntent.action,catalogId:lastItem.id,materialUuid:lastMaterial.binding!.uuid,...immediateDefaults,immediatePiece:quickIntent.action==='sheet',...(quickIntent.action==='edge'?{edgeCount:settings.edgeCount}:{})}:{options:{...settings,mode:quickIntent.action,sourceMaterialUuid:'',scope:'unique',allowShared:false,confirmed:true,catalogId:lastItem.id,materialUuid:lastMaterial.binding!.uuid}}));
   }else if(quickIntent.action==='sample'&&!quickIntent.toggleOff){
    if(!quickMode&&settings.side==='both'){setNotice('Elegí Frente o Dorso en Cara del cuentagotas. No se tomó ningún material.');}
    else await accept(await request<Result>('smart_sample_start',{side:quickMode?'front':settings.side}));
   }else await accept(await request<Result>('smart_tool_status'));
   setNotice(quickIntent.action==='sample'&&!quickMode&&settings.side==='both'&&!quickIntent.toggleOff?'Elegí Frente o Dorso en Cara del cuentagotas. No se tomó ningún material.':quickIntent.message|| (quickIntent.toggleOff?'Herramienta detenida; se cancelaron las caras en espera.':(quickMode?'Elegí un material y pintá las piezas del modelo.':'Paleta rápida: revisá material, cara y alcance antes de activar.')));
  });
 },[loaded,quickIntent,run,accept,settings,sampledMaterialUuid,rememberRecent,quickMode]);
 // Hito 7 / 0.8.50: con el pincel andando, el teclado vuelve al modelo (Esc y Tab los atiende la herramienta).
 const focusModel=()=>{void request('viewport_focus').catch(()=>undefined);};
 async function change(patch:Partial<Settings>,share?:boolean){
  autoStartDone.current=true;const wasActive=tool.active,queued=tool.queuedCount||0;
  if(!quickMode&&(tool.active||tool.changed))await stop();
  const changingMaterial=('catalogId' in patch&&patch.catalogId!==settings.catalogId)||('mode' in patch&&patch.mode!==settings.mode)||('unpaint' in patch&&!!patch.unpaint!==!!settings.unpaint);
  if('mode' in patch||'catalogId' in patch||'sourceMaterialUuid' in patch){setSampleMode(false);if(changingMaterial)setSampledMaterialUuid('');}
  const nextShare=quickMode&&!changingMaterial&&(share??shareAll);
  // 0.9.3: elegir un material o cambiar de modo saca «Sin material»; el alcance y los cantos por clic lo conservan.
  const unpaint=quickMode&&('catalogId' in patch||'mode' in patch?patch.unpaint===true:settings.unpaint===true);
  const next={...settings,...patch,unpaint,...(quickMode?{...immediateDefaults,immediatePiece:(patch.mode||settings.mode)==='sheet'}:{})};setSettings(next);
  if(!quickMode&&patch.catalogId&&loaded?.catalog.items.some(item=>item.id===patch.catalogId&&usableForPainting(item,loaded)))rememberRecent(patch.catalogId);
  if(!quickMode&&patch.catalogId&&loaded?.paintStates?.[patch.catalogId]?.state==='installable'){
   const chosen=loaded.catalog.items.find(item=>item.id===patch.catalogId);
   if(chosen&&(chosen.kind==='sheet'||chosen.kind==='edge')){setInstalling(`Instalando «${chosen.name}» en este modelo…`);try{const result=await request<PrepareResult>('smart_material_prepare',{catalogId:chosen.id,mode:chosen.kind});applyPaintData(result.paintStates,result.visuals);if(result.prepared.installed)setNotice(result.prepared.message);}finally{setInstalling('');}}
  }
  if(!quickMode||(!wasActive&&!('catalogId' in patch&&(!!patch.catalogId||unpaint))&&share===undefined))return;
  if(queued)setNotice('Se canceló la selección pendiente antes de cambiar la pintura.');
  const nextKind=next.mode==='edge'?'edge':'sheet',item=loaded?.catalog.items.find(item=>item.id===next.catalogId&&item.kind===nextKind&&usableForPainting(item,loaded));
  const state=item?loaded?.paintStates?.[item.id]:undefined,stateReady=!!state&&PAINTABLE.has(state.state);
  const visual=loaded?.visuals.materials.find(material=>material.binding?.catalogId===item?.id&&material.binding?.kind===nextKind&&!material.issues?.length&&(!sampledMaterialUuid||changingMaterial||material.binding.uuid===sampledMaterialUuid));
  const axesValid=next.axes.length===2&&next.axes[0]!==next.axes[1]&&next.axes.every(axis=>Number.isInteger(axis)&&axis>=0&&axis<=2);
  // 0.8.8: an installable material is installed by Ruby on this same request.
  const hasMaterial=!!visual?.binding||stateReady;
  if(next.mode==='replace'||!axesValid||!['face','piece'].includes(next.paintScope)||![1,2,4].includes(next.edgeCount)||(next.mode!=='remove_edge'&&!unpaint&&!hasMaterial)||(next.mode==='remove_edge'&&next.catalogId&&!hasMaterial)){
   if(quickMode&&'mode' in patch&&patch.mode!==settings.mode&&!next.catalogId){if(tool.active)await stop();setSettings(next);setSampleMode(false);setNotice('Elegí el material para este modo.');return;}
   if(quickMode){const chosen=loaded?.catalog.items.find(candidate=>candidate.id===next.catalogId),reason=chosen&&loaded?.paintStates?.[chosen.id];setSettings(settings);setSampledMaterialUuid(sampledMaterialUuid);setSampleMode(tool.mode==='sample');throw new Error(reason?.message||(chosen&&chosen.kind!==nextKind?`«${chosen.name}» es ${chosen.kind==='edge'?'un canto':'una placa'}; elegí el modo correspondiente.`:'Elegí un material de la paleta.'));}
   setNotice('Elegí un material asociado y revisá los ajustes antes de activar. La selección pendiente se canceló.');return;
  }
  if(item&&state?.state==='installable')setInstalling(`Instalando «${item.name}» en este modelo…`);
  const seq=++shareSeq.current;if(quickMode){shareInFlight.current=seq;stalePush.current=null;setPendingShare(nextShare);}
  try{const started=await request<Result>('smart_quick_start',{mode:next.mode,catalogId:item?.id||'',materialUuid:visual?.binding?.uuid||'',...(unpaint?{unpaint:true}:{}),paintScope:next.paintScope,...(edgeModes(next.mode)?{edgeCount:next.edgeCount}:{}),side:next.side,axes:next.axes,batch:next.batch,scope:nextShare?'all':'unique',...(nextShare?{allowShared:true}:{}),...(quickMode?{immediate:true,immediatePiece:next.mode==='sheet'}:{})});await accept(started);if(quickMode&&started.toolState?.active)focusModel();}
  // Sin respuesta, el último push recibido en vuelo es la verdad de Ruby (H2: nunca se restaura «Todas» del closure).
  catch(error){if(quickMode){setSettings(settings);setSampledMaterialUuid(sampledMaterialUuid);setSampleMode(tool.mode==='sample');const late=shareInFlight.current===seq?stalePush.current:null;if(late){shareInFlight.current=0;stalePush.current=null;acceptState(late);}}throw error;}
  finally{if(shareInFlight.current===seq){shareInFlight.current=0;stalePush.current=null;}if(quickMode&&shareSeq.current===seq)setPendingShare(null);setInstalling('');}
  if(quickMode&&item)rememberRecent(item.id);
  if(queued)setNotice('Selección pendiente cancelada. Herramienta lista con la nueva pintura.');
 }
 async function sample(){if(!quickMode&&settings.side==='both')throw new Error('Elegí Frente o Dorso para tomar un material sin ambigüedad.');if(tool.active||tool.changed)await stop();setSampleMode(true);await accept(await request<Result>('smart_sample_start',{side:quickMode?'front':settings.side}));if(quickMode)focusModel();}
 // Al tomarlo se pinta con él, como con el cuentagotas sostenido (Alt+clic). No pinta nada hasta el próximo clic.
 useEffect(()=>{
  if(!taken||busy)return;setTaken(undefined);
  void run(async()=>{await accept(await request<Result>('smart_quick_start',{mode:taken.kind,catalogId:taken.catalogId,materialUuid:taken.materialUuid,...immediateDefaults,immediatePiece:taken.kind==='sheet',...(taken.kind==='edge'?{edgeCount:settings.edgeCount}:{})}));});
 },[taken,busy,run,accept,settings.edgeCount]);
 async function leave(destination?:'catalog'|'visuals'){await stop();if(compact&&!quickMode)await request('smart_palette_compact',{compact:false});if(destination)onManage(destination);else onClose();}
 const kind=settings.mode==='edge'?'edge':settings.mode==='remove_edge'?'sheet':settings.mode==='replace'?settings.replacementKind:'sheet';
 // Archived library items (Hito 7) stay paintable when chosen explicitly, but leave the browse lists.
 const [archivedIds,setArchivedIds]=useState<string[]>([]);
 useEffect(()=>{let alive=true;request<{archivedIds?:unknown}>('material_extras').then(result=>{if(alive&&Array.isArray(result?.archivedIds))setArchivedIds(result.archivedIds.filter((id):id is string=>typeof id==='string'));}).catch(()=>{});return()=>{alive=false;};},[loaded]);
 const hidden=useCallback((item:CatalogItem)=>archivedIds.includes(item.id)&&item.id!==settings.catalogId,[archivedIds,settings.catalogId]);
 // 0.8.49: el elegido viene primero al abrir (o al cambiar de placa a canto); elegir otro no mueve la lista.
 const firstKey=loaded?kind:'',[first,setFirst]=useState({key:'',id:''}),firstId=first.key===firstKey?first.id:settings.catalogId;
 if(first.key!==firstKey)setFirst({key:firstKey,id:settings.catalogId});
 const materials=useMemo(()=>loaded?.catalog.items.filter(item=>!hidden(item)&&usableForPainting(item,loaded)&&item.kind===kind&&(!favorites||item.favorite)&&matchesSearch(item,query)).sort((a,b)=>Number(b.id===firstId)-Number(a.id===firstId)||Number(b.favorite)-Number(a.favorite))||[],[hidden,loaded,kind,favorites,query,firstId]);
 const recentItems=useMemo(()=>recentIds.flatMap(id=>{const item=loaded?.catalog.items.find(item=>item.id===id&&!hidden(item)&&usableForPainting(item,loaded)&&item.kind===kind);return item?[item]:[];}),[hidden,recentIds,loaded,kind]);
 // 0.8.31: materiales del proyecto. Solo los del SKP (elegidos o ya pintados); el resto, plegado.
 const candidates=useMemo(()=>loaded?.catalog.items.filter(item=>!hidden(item)&&usableForPainting(item,loaded)&&item.kind===kind)||[],[hidden,loaded,kind]);
 const project=useMemo(()=>projectIds(loaded?.projectMaterials,loaded?.visuals.materials),[loaded]);
 const searchKey=loaded&&query.trim()?`${kind}|${query}`:'',[searched,setSearched]=useState<{key:string;project:ReadonlySet<string>|null}>({key:'',project:null});
 if(searched.key!==searchKey)setSearched({key:searchKey,project});
 const sections=useMemo(()=>paletteSections(materials,candidates,project,query,searched.project),[materials,candidates,project,query,searched]);
 const [othersOpen,setOthersOpen]=useState(false),[projectNote,setProjectNote]=useState('');
 useEffect(()=>{setOthersOpen(false);setProjectNote('');setQuery('');},[kind]);
 // Choosing a library material to paint adds it to this SKP's project (one undoable operation in Ruby).
 // Decided BEFORE painting: installing it binds it in the model, which already counts as the project.
 const outsideProject=(item:CatalogItem)=>{const current=loadedRef.current,ids=projectIds(current?.projectMaterials,current?.visuals.materials);return !!ids&&!ids.has(item.id);};
 const addToProject=useCallback(async(item:CatalogItem)=>{
  try{
   const result=await request<{projectMaterials?:ProjectMaterials}>('project_materials_set',{add:[item.id]});
   const latest=loadedRef.current;
   if(latest&&result?.projectMaterials&&Array.isArray(result.projectMaterials.ids)){const next={...latest,projectMaterials:result.projectMaterials};loadedRef.current=next;setLoaded(next);}
   return `«${item.name}» se sumó a los materiales de este proyecto.`;
  }catch(value){return `No se pudo sumar «${item.name}» a este proyecto: ${value instanceof Error?value.message:String(value)}`;}
 },[]);
 // The immediate palette hides ordinary notices: this one has its own line there.
 const noteAdded=(text:string)=>{setProjectNote(text);if(text)setNotice(previous=>previous?`${previous} ${text}`:text);};
 async function pick(item:CatalogItem,patch:Partial<Settings>){const outside=outsideProject(item);setProjectNote('');await change(patch);if(outside)noteAdded(await addToProject(item));}
 // El segundo clic de un doble clic no elige: la lista pudo cambiar (uno de la biblioteca pasa al proyecto) y caería en otro.
 const once=(event:ReactMouseEvent,choose:()=>Promise<void>)=>{if(event.detail<=1)void run(choose);};
 // El elegido queda a la vista dentro de su lista (no mueve la ventana).
 const materialList=useRef<HTMLElement|null>(null),chosenInList=!!settings.catalogId&&sections.main.some(item=>item.id===settings.catalogId);
 useEffect(()=>{
  const list=materialList.current,card=chosenInList?list?.querySelector<HTMLElement>('button[aria-pressed="true"]'):null;if(!list||!card)return;
  const box=layoutBox(list),own=layoutBox(card);
  if(own.left<box.left||own.right>box.right)list.scrollLeft+=own.left<box.left?own.left-box.left:own.right-box.right;
  if(own.top<box.top||own.bottom>box.bottom)list.scrollTop+=own.top<box.top?own.top-box.top:own.bottom-box.bottom;
 },[settings.catalogId,chosenInList,kind]);
 const showMaterials=settings.mode!=='remove_edge'||restorePlate;
 const selected=loaded?.catalog.items.find(item=>item.id===settings.catalogId&&usableForPainting(item,loaded)&&item.kind===kind);
 const bound=loaded?.visuals.materials.find(material=>material.binding?.catalogId===selected?.id&&material.binding?.kind===kind&&!material.issues?.length&&(!sampledMaterialUuid||material.binding.uuid===sampledMaterialUuid));
 const sources=loaded?.visuals.materials.filter(material=>material.binding?.kind===settings.replacementKind&&!material.issues?.length)||[];
 const source=sources.find(material=>material.binding?.uuid===settings.sourceMaterialUuid);
 const invalidSettings=!settings.axes.every(axis=>Number.isInteger(axis)&&axis>=0&&axis<=2)||!['face','piece'].includes(settings.paintScope)||((settings.mode==='edge'||settings.mode==='remove_edge')&&![1,2,4].includes(settings.edgeCount))||settings.axes[0]===settings.axes[1]||(settings.mode==='replace'&&(!source||source.binding?.uuid===bound?.binding?.uuid));
 const selectedState=selected?loaded?.paintStates?.[selected.id]:undefined,selectedPaintable=!!bound?.binding||(!!selectedState&&PAINTABLE.has(selectedState.state));
 const invalid=invalidSettings||(showMaterials&&!bound);
 useEffect(()=>{
  if(!initialAutoStart.current||autoStartDone.current||!loaded||quickIntent)return;
  const chosenId=initialChoice.current||(quickMode?settings.catalogId:undefined);
  const chosen=loaded.catalog.items.find(item=>item.id===chosenId&&usableForPainting(item,loaded));
  if(!chosen){autoStartDone.current=true;setNotice('No se inició pintura: el material no está listo. Revisá su ficha.');return;}
  if(settings.catalogId!==chosen.id)return;
  autoStartDone.current=true;
  // 0.8.8: an installable material is installed here too (explicit choice from the library).
  if(!selectedPaintable||invalidSettings||settings.scope!=='unique'){
   setNotice('Material guardado. Revisá su asociación, ejes y alcance antes de activar la pintura.');return;
  }
  rememberRecent(chosen.id);lastNativeChoice.current=chosen.id;
  void run(async()=>{
   if(selectedState?.state==='installable')setInstalling(`Instalando «${chosen.name}» en este modelo…`);
   try{
    let materialUuid=bound?.binding?.uuid||'';
    if(!quickMode&&!materialUuid){const prepared=await request<PrepareResult>('smart_material_prepare',{catalogId:chosen.id,mode:chosen.kind});applyPaintData(prepared.paintStates,prepared.visuals);materialUuid=prepared.prepared.materialUuid;}
    const started=await request<Result>(quickMode?'smart_quick_start':'smart_tool_start',quickMode?{mode:chosen.kind,catalogId:chosen.id,materialUuid,...immediateDefaults,immediatePiece:chosen.kind==='sheet',...(chosen.kind==='edge'?{edgeCount:settings.edgeCount}:{})}:{options:{...settings,scope:'unique',allowShared:false,confirmed:true,batch:false,side:'front',catalogId:chosen.id,materialUuid}});
    await accept(started);
    // MATERIALES-19: best effort, the keyboard goes back to the SketchUp viewport.
    if(started.toolState?.active)void request('viewport_focus').catch(()=>undefined);
   }finally{setInstalling('');}
   setNotice(quickMode?'Listo. Hacé clic en las piezas del modelo para pintarlas.':'Listo para pintar una ocurrencia. La cara y sus ejes se verifican al apuntar; el material sigue pendiente para maderera si no tiene ficha comercial.');
  });
 },[loaded,settings,bound,selectedPaintable,selectedState,invalidSettings,quickIntent,run,accept,rememberRecent,applyPaintData,quickMode]);
 // Hito 7: opciones de vista; nunca detienen la herramienta ni reenvían smart_quick_start.
 const missingOn=tool.active&&tool.missing?.enabled===true,eyedropperKey:EyedropperKey=settings.eyedropperKey==='shift'?'shift':'alt',depth=depthOf(tool.hover);
 async function toggleTransparency(){const result=await request<Result&{transparency?:boolean}>('smart_toggle_transparency');if(typeof result.transparency==='boolean')setTransparency(result.transparency);await accept(result);}
 async function chooseEyedropper(key:EyedropperKey){if(key===eyedropperKey)return;const result=await request<Result&{settings?:Partial<Settings>}>('smart_eyedropper_key',{key});const value=result.settings?.eyedropperKey;if(value==='alt'||value==='shift')setSettings(previous=>({...previous,eyedropperKey:value}));await accept(result);}
 const chooseQuick=async(item:CatalogItem)=>{await pick(item,{mode:item.kind==='edge'?'edge':'sheet',catalogId:item.id,sourceMaterialUuid:''});};
 // 0.8.50: si el teclado quedó en la paleta, Esc termina y Tab alterna pieza/canto, como dice el pie. Tab solo justo
 // después de elegir una muestra con el mouse; Mayús+Tab y el resto de los casos recorren los botones, como siempre.
 useEffect(()=>{if(!escape||busy)return;setEscape(false);if(tool.active)void run(async()=>{await accept(await request<Result>('smart_tool_stop'));});},[escape,busy,tool.active,run,accept]);
 function switchByTab(){
  const mode=settings.mode==='sheet'?'edge':'sheet';
  const last=[...recentIds,loaded?.settings?.lastMaterials?.[mode]].map(id=>loaded?.catalog.items.find(item=>item.id===id)).find(item=>item&&item.kind===mode&&usableForPainting(item,loaded)&&loaded?.paintStates?.[item.id]?.state!=='installable');
  void run(async()=>{if(!last)throw new Error(`Elegí ${mode==='edge'?'un canto':'una placa'} en la paleta para usar Tab.`);await change({mode,catalogId:last.id,sourceMaterialUuid:''});});
 }
 const onKey=useRef<(event:KeyboardEvent)=>void>(()=>{});
 // useLayoutEffect: el teclado cambia junto con los botones. Con useEffect, un Tab justo al terminar de aplicar se perdía.
 useLayoutEffect(()=>{onKey.current=event=>{
  if(!quickMode||event.defaultPrevented)return;
  if(event.key==='Escape'){
   if(moreMenu.current?.open){event.preventDefault();moreMenu.current.open=false;moreMenu.current.querySelector('summary')?.focus();return;}
   if(query&&event.target instanceof HTMLInputElement&&event.target.type==='search'){event.preventDefault();setQuery('');return;}
   if(busy||tool.active){event.preventDefault();setEscape(true);}
  }else if(event.key==='Tab'&&!event.shiftKey&&pickedByMouse.current&&(tool.active||busy)){
   event.preventDefault();if(busy)return;
   if(!event.ctrlKey)switchByTab();
   else if(edgeModes(settings.mode))void run(()=>change({edgeCount:settings.edgeCount===1?2:settings.edgeCount===2?4:1}));
  }
 };});
 useEffect(()=>{
  const key=(event:KeyboardEvent)=>onKey.current(event);
  const down=(event:PointerEvent)=>{pickedByMouse.current=false;const menu=moreMenu.current;if(menu?.open&&!menu.contains(event.target as Node))menu.open=false;};
  const focused=(event:FocusEvent)=>{if(!(event.target instanceof Element&&event.target.closest('.immediate-material')))pickedByMouse.current=false;};
  const away=()=>{if(moreMenu.current)moreMenu.current.open=false;};
  window.addEventListener('keydown',key);window.addEventListener('pointerdown',down,true);window.addEventListener('focusin',focused);window.addEventListener('blur',away);
  return()=>{window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',down,true);window.removeEventListener('focusin',focused);window.removeEventListener('blur',away);};
 },[]);
 // El menú «···» se cierra al elegir una acción; los interruptores de vista lo dejan abierto para ver cómo quedaron.
 const fromMenu=(operation:()=>Promise<void>)=>{if(moreMenu.current)moreMenu.current.open=false;void run(operation);};
 // Catalog items of this kind that cannot paint yet, with their real cause.
 const attention=useMemo(()=>loaded?.paintStates?loaded.catalog.items.filter(item=>!hidden(item)&&item.kind===kind&&loaded.paintStates?.[item.id]&&!PAINTABLE.has(loaded.paintStates[item.id].state)&&matchesSearch(item,query)):[],[hidden,loaded,kind,query]);
 async function assignColor(item:CatalogItem){
  const values=rgb(colors[item.id]||'#d9d4c7');if(!values)throw new Error('Elegí un color válido.');
  const result=await request<Result&{assigned?:unknown}>('smart_assign_color',{catalogId:item.id,rgb:values,confirmed:true});
  applyPaintData(result.paintStates,result.visuals);
  setNotice(`Color asignado a «${item.name}». Ya podés pintar con él.`);
 }
 const attentionRow=(item:CatalogItem)=>{const state=loaded?.paintStates?.[item.id];if(!state)return null;return <li key={item.id} className="paint-attention-row"><div><strong>{item.name}</strong><p>{ownMessage(state.message,item.name)}</p></div><div className="paint-attention-actions">{state.action==='assign_visual'&&(item.kind==='sheet'||item.kind==='edge')?<>{onAssignPhoto&&<button type="button" aria-label={`Asignar foto a ${item.name}`} disabled={busy} onClick={()=>void run(async()=>{autoStartDone.current=true;await stop();onAssignPhoto({catalogId:item.id,name:item.name,kind:item.kind as 'sheet'|'edge',thicknessMm:item.thicknessMm??null,assign:true});})}>Asignar foto</button>}<label className="paint-color-field"><input type="color" aria-label={`Color para ${item.name}`} value={colors[item.id]||'#d9d4c7'} disabled={busy} onChange={event=>{const value=event.target.value;setColors(previous=>({...previous,[item.id]:value}));}}/></label><button type="button" aria-label={`Asignar color a ${item.name}`} disabled={busy} onClick={()=>void run(async()=>{await assignColor(item);})}>Asignar color</button></>:<button type="button" aria-label={`Abrir biblioteca para ${item.name}`} disabled={busy} onClick={()=>void run(()=>leave('catalog'))}>Abrir biblioteca</button>}</div></li>;};
 const quickCard=(item:CatalogItem,outside=false)=>{const actual=loaded?.visuals.materials.find(material=>material.binding?.catalogId===item.id&&material.binding.kind===item.kind&&!material.issues?.length),preview=rasterPreview(loaded?.thumbnails?.[item.id]),color=actual&&swatch(actual);return <button type="button" key={item.id} title={item.name} className="immediate-material" aria-pressed={settings.catalogId===item.id} disabled={busy} onClick={event=>{pickedByMouse.current=event.detail>0;once(event,()=>chooseQuick(item));}}><span className="immediate-swatch" style={color?{backgroundColor:color}:undefined}>{preview?<img src={preview} alt=""/>:color?null:<span aria-hidden="true">▤</span>}</span><span className="immediate-name">{fitsCard(item.name)?item.name:<SplitName name={item.name}/>}</span>{loaded?.paintStates?.[item.id]?.state==='installable'&&<small className="immediate-install-hint">Se instala al elegir</small>}{outside&&<small className="immediate-install-hint paint-outside-hint">Otro de la biblioteca · se suma al proyecto</small>}</button>;};
 const othersToggle=<button type="button" className="paint-others-toggle" aria-expanded={othersOpen} aria-controls={othersOpen?'paint-others-list':undefined} onClick={()=>setOthersOpen(value=>!value)}><span aria-hidden="true">{othersOpen?'▾':'▸'}</span> Otros de la biblioteca ({sections.folded.length})</button>;
 const projectInvite=sections.invite&&<p className="paint-project-invite">Este proyecto todavía no tiene {kind==='edge'?'cantos. Elegí uno acá y se suma solo':'placas. Elegí una acá y se suma sola'}.</p>;
 const projectEmpty=loaded&&!sections.main.length&&sections.folded.length>0&&<p>Ningún material del proyecto con este filtro. Mirá en «Otros de la biblioteca».</p>;
 const advancedCard=(item:CatalogItem,outside=false)=>{const actual=loaded?.visuals.materials.find(m=>m.binding?.catalogId===item.id&&m.binding.kind===kind&&!m.issues?.length),color=actual&&swatch(actual),preview=rasterPreview(loaded?.thumbnails?.[item.id]);return <button key={item.id} disabled={busy} aria-pressed={settings.catalogId===item.id} onClick={event=>once(event,()=>pick(item,{catalogId:item.id}))}><span className="smart-swatch" style={color?{backgroundColor:color}:undefined} aria-hidden="true">{preview?<img src={preview} alt=""/>:color?'':'?'}</span><span>{item.name}<small>{item.sku||'Sin SKU'} · {item.supplier}{item.favorite?' · ★':''}</small><small>{loaded?.paintStates?.[item.id]?.state==='installable'?'Se instala en este modelo al elegirlo':preview?'Miniatura SKM real · verificar veta en el modelo':actual?actual.hasTexture?'Con textura real · color base en esta lista':'Material real asociado':'Sin visual: asociar o instalar SKM'}</small>{outside&&<small className="paint-outside-hint">Otro de la biblioteca · al elegirlo se suma al proyecto</small>}</span></button>;};
 const noResults=query.trim()&&(attention.length?`Lo que coincide con “${query.trim()}” todavía no está listo para pintar: mirá «Necesitan atención».`:`Nada coincide con “${query.trim()}”.`);
 // El motivo de la pieza bajo el cursor ya está en el pie: no se repite como error (movería la lista con cada pieza).
 const sampling=sampleMode||tool.sampling===true,shownError=error||(tool.error&&tool.error!==tool.hover?.verdict?.reason?tool.error:'');
 // 0.8.51: sin nada para elegir ni en curso queda un solo cartel, el de la lista.
 const noMaterials=!!loaded&&!candidates.length&&!tool.active&&!sampleMode&&settings.mode!=='remove_edge';
 const others=recentItems.filter(item=>item.id!==settings.catalogId);
 const recents=others.length>0&&<section className="immediate-recents" aria-label="Materiales usados recientemente"><span>Recientes</span>{others.map(item=><button type="button" key={item.id} title={item.name} disabled={busy} onClick={event=>once(event,()=>chooseQuick(item))}><SplitName name={item.name}/></button>)}</section>;
 // 0.9.3: «Sin material» despinta. Con el pincel andando y sin material (borrado del modelo, o una elección que falló) no pinta ni despinta: pide uno.
 const unpainting=quickMode&&settings.unpaint===true&&!selected&&(settings.mode==='sheet'||settings.mode==='edge'),removing=settings.mode==='remove_edge'||(unpainting&&settings.mode==='edge');
 const lacking=tool.active&&!sampling&&!unpainting&&(tool.mode==='sheet'||tool.mode==='edge')&&(tool.materialLost===true||(!!tool.options&&!tool.options.catalogId&&!tool.options.unpaint));
 const copiesVerb=removing?'Quita el canto en':unpainting?'Despinta':'Pinta';
 const chooseNone=()=>change({mode:settings.mode==='edge'?'edge':'sheet',catalogId:'',sourceMaterialUuid:'',unpaint:true});
 const noneCard=<button type="button" title="Sin material" className="immediate-material immediate-none" aria-pressed={unpainting} disabled={busy} onClick={event=>{pickedByMouse.current=event.detail>0;once(event,chooseNone);}}><span className="immediate-swatch" aria-hidden="true"/><span className="immediate-name"><span className="name-head">Sin material</span> <span className="name-tail">{settings.mode==='edge'?'Quita el canto':'Despinta'}</span></span></button>;
 const footText=busy?(installing||'Preparando…'):sampling?(tool.sampling===true?'Cuentagotas activo: hacé clic en una cara para tomar su material.':'Clic en una pieza para tomar su material; no pinta.'):noMaterials?'':lacking?'Elegí un material, o «Sin material» para despintar.':!tool.active?(unpainting?`Pulsá ${removing?'Quitar cantos':'Despintar'} para seguir.`:settings.mode==='remove_edge'?'Para seguir, elegí «Quitar canto» en «···».':selected?'Pulsá Pintar para seguir.':'Después hacé clic en las piezas del modelo.'):removing?'Clic en el canto para quitarlo.':unpainting?'Clic en las piezas para despintarlas.':settings.mode==='edge'?'Clic en los cantos para pintar.':'Clic en las piezas para pintar.';
 const hoverText=tool.hover&&(tool.hover.verdict?.ok===false?<span role="status" className={`immediate-verdict${tool.hover.verdict.neutral?'':' blocked'}`} title={tool.hover.verdict.reason||undefined}>{tool.hover.verdict.reason||'Esta pieza no se puede pintar así.'}</span>:<span className="immediate-verdict" title={tool.hover.name||undefined}>{unpainting&&(removing?'Quita el canto: ':'Despinta: ')}{tool.hover.name||'Pieza sin nombre'}{edgeModes(tool.mode)&&` · ${edgeLabel(edgeCountOf(tool.hover.edgeCount)??settings.edgeCount)}`}<HoverMaterial current={tool.hover.current}/></span>);
 if(quickMode)return <main className="smart-paint-palette quick-mode immediate-palette" aria-labelledby="smart-paint-title">
  <div className="immediate-top"><header><h1 id="smart-paint-title" className="sr-only">Pintado directo</h1>{onCreateMaterial&&<button type="button" className={noMaterials?'primary':undefined} disabled={busy} onClick={()=>void run(async()=>{autoStartDone.current=true;await stop();onCreateMaterial();})}>+ Material</button>}<button type="button" title="Cerrar paleta y terminar el pintado" aria-label="Cerrar paleta" disabled={busy} onClick={()=>void run(()=>leave())}>×</button></header>
  <div className="immediate-controls"><nav aria-label="Modos de pintado directo">{([['sheet','Pintar pieza'],['edge','Pintar canto']] as const).map(([mode,label])=><button type="button" key={mode} disabled={busy||!loaded} aria-pressed={!sampleMode&&settings.mode===mode} onClick={()=>void run(()=>change({mode,catalogId:loaded?.catalog.items.some(item=>item.id===settings.catalogId&&usableForPainting(item,loaded)&&item.kind===mode)?settings.catalogId:'',sourceMaterialUuid:''}))}><ModeGlyph mode={mode}/>{label}</button>)}</nav><label className="immediate-search"><span className="sr-only">Buscar material</span><input type="search" aria-label="Buscar material de pintado directo" placeholder="Buscar material…" value={query} onChange={event=>setQuery(event.target.value)}/></label><details className="immediate-more" ref={moreMenu}><summary aria-label="Más herramientas de pintura">···</summary><div className="immediate-menu"><div className="immediate-menu-actions"><button type="button" disabled={busy||!loaded} onClick={()=>fromMenu(()=>sample())}>Tomar material</button><button type="button" disabled={busy||!loaded} onClick={()=>fromMenu(()=>change({mode:'remove_edge',catalogId:'',sourceMaterialUuid:''}))}>Quitar canto</button><button type="button" disabled={busy} onClick={()=>fromMenu(()=>leave('catalog'))}>Biblioteca</button><button type="button" disabled={busy} onClick={()=>fromMenu(()=>leave('visuals'))}>Importar SKM / asociar</button></div><div className="immediate-view"><div className="immediate-view-toggles" role="group" aria-label="Vista del modelo"><span aria-hidden="true">Vista</span><button type="button" aria-pressed={missingOn} title="Marca en rojo las piezas sin placa; no cambia el modelo" disabled={busy||!tool.active||sampleMode||tool.mode==='sample'} onClick={()=>void run(async()=>{await accept(await request<Result>('smart_tool_view',{highlightMissing:!missingOn}));})}>Resaltar lo que falta</button><button type="button" aria-pressed={transparency} title="Ver a través de las piezas; no cambia el modelo" disabled={busy||!loaded} onClick={()=>void run(toggleTransparency)}>Transparencia</button></div><div className="text-zoom-row"><span aria-hidden="true">Letra</span><TextZoomControl/></div><div className="immediate-segmented" role="group" aria-label="Tecla del cuentagotas"><span aria-hidden="true">Cuentagotas</span>{([['alt','Alt'],['shift','Mayús']] as const).map(([key,label])=><button type="button" key={key} aria-pressed={eyedropperKey===key} title={`Mantené ${label} en el modelo para tomar un material`} disabled={busy||!loaded} onClick={()=>void run(()=>chooseEyedropper(key))}>{label}</button>)}</div></div></div></details></div></div>
  {!noMaterials&&<section className={`immediate-current${unpainting&&!sampling?' clearing':''}`} aria-label="Material activo en la paleta">{selected&&!sampling&&!lacking?<><span className="immediate-current-swatch">{rasterPreview(loaded?.thumbnails?.[selected.id])?<img src={rasterPreview(loaded?.thumbnails?.[selected.id])} alt=""/>:<span style={bound&&swatch(bound)?{backgroundColor:swatch(bound)}:undefined}/>}</span><strong className="immediate-split" title={selected.name}><SplitName name={selected.name}/></strong></>:<strong>{sampling?'Tomá un material del modelo':lacking?'Falta material':unpainting?'Sin material':settings.mode==='remove_edge'?'Quitar canto':'Elegí un material'}</strong>}<span className={tool.active&&!lacking?'immediate-active':'immediate-idle'}>{!tool.active?'○ Detenido':sampling?'● Tomando material':lacking?'○ En espera':settings.mode==='remove_edge'?'● Quitando':removing?'● Quitando cantos':unpainting?'● Despintando':'● Pintando'}</span>{selected&&!tool.active&&!sampleMode&&settings.mode!=='remove_edge'&&<button type="button" className="primary" disabled={busy||!selectedPaintable} onClick={()=>void run(()=>chooseQuick(selected))}>Pintar</button>}{unpainting&&!tool.active&&!sampleMode&&<button type="button" className="primary" disabled={busy} onClick={()=>void run(chooseNone)}>{removing?'Quitar cantos':'Despintar'}</button>}{tool.active&&<button type="button" disabled={busy} onClick={()=>void run(async()=>{await stop();})}>Terminar</button>}</section>}
  {shownError&&<p role="alert" className="warning immediate-error">{shownError}</p>}{!shownError&&selected&&!bound&&selectedState&&!PAINTABLE.has(selectedState.state)&&<p role="alert" className="warning immediate-error">{selectedState.message}</p>}
  {!sampleMode&&!noMaterials&&<div className="immediate-options">{edgeModes(settings.mode)&&<div className="immediate-segmented" role="group" aria-label="Cantos por clic"><span aria-hidden="true">Cantos</span>{([1,2,4] as const).map(count=><button type="button" key={count} aria-label={edgeLabel(count)} title={edgeLabel(count)} aria-pressed={settings.edgeCount===count} disabled={busy||!loaded} onClick={()=>void run(()=>change({edgeCount:count}))}>{count}</button>)}</div>}<div className="immediate-segmented" role="group" aria-label="Alcance del clic"><button type="button" aria-pressed={!shareAll} disabled={busy||!loaded} onClick={()=>{if(shareAll)void run(()=>change({},false));}}>Solo esta</button><button type="button" aria-pressed={shareAll} title={`${copiesVerb} todas las copias juntas`} disabled={busy||!loaded||(!tool.active&&!selected&&!unpainting&&settings.mode!=='remove_edge')} onClick={()=>void run(()=>change({},true))}>Todas las iguales{typeof tool.hover?.sharedCount==='number'?` (${tool.hover.sharedCount})`:''}</button></div>{recents}{shareAll&&<small className="immediate-scope-warning">{copiesVerb} todas las copias; un Ctrl+Z las deshace.</small>}<small className={`immediate-missing${tool.missing?.withoutSheet===0&&!tool.missing.truncated?' complete':''}`} role="status">{missingOn&&tool.missing&&<>Sin placa: {tool.missing.withoutSheet}{tool.missing.truncated?'+':''} {tool.missing.withoutSheet===1&&!tool.missing.truncated?'pieza':'piezas'}</>}</small></div>}
  <div className="immediate-scroll" ref={node=>{materialList.current=node;}}>
   {materials.length>0&&projectInvite}
   {projectNote&&<p role="status" className="paint-project-note">{projectNote}</p>}
   <section className="immediate-library" aria-label="Materiales disponibles para pintar">{loaded&&candidates.length>0&&settings.mode!=='remove_edge'&&!query.trim()&&noneCard}{loaded?sections.main.map(item=>quickCard(item,sections.marked.has(item.id))):<p role="status">Cargando materiales…</p>}{loaded&&!materials.length&&<p>{noResults||'No hay materiales de este tipo listos para pintar. Agregá uno con «+ Material».'}</p>}{projectEmpty}</section>
   {sections.folded.length>0&&<section className="paint-others" aria-label="Otros de la biblioteca">{othersToggle}{othersOpen&&<div id="paint-others-list" className="immediate-library">{sections.folded.map(item=>quickCard(item))}</div>}{othersOpen&&<small className="paint-others-help">Al elegir uno para pintar se suma a este proyecto.</small>}</section>}
   {attention.length>0&&<section className="paint-attention" aria-label="Materiales que necesitan atención"><span>Necesitan atención</span><ul>{attention.map(attentionRow)}</ul></section>}
  </div>
  <footer className="immediate-foot"><div className="immediate-footer">{(busy||sampling||!tool.hover)&&<p role="status">{footText}</p>}{depth&&<span className="immediate-depth">Pieza {depth.index+1} de {depth.count} bajo el cursor (↑/↓)</span>}{hoverText}</div>
   <div className="immediate-help"><p className="immediate-keys">{!sampling&&<>Tab alterna pieza/canto{edgeModes(settings.mode)&&' · Ctrl+Tab cambia 1/2/4'} · </>}Esc termina</p><HelpPopover title="Atajos del pincel"><p>Teclado: Tab alterna pieza y canto, Ctrl+Tab cambia 1/2/4 cantos y Esc termina.</p><p>Recientes: abajo a la izquierda de la vista aparecen hasta 6 materiales usados. Hacé clic en uno o pulsá 1–6 para cambiar de material sin pintar.</p><p>Cuentagotas: mantené {eyedropperKey==='shift'?'Mayús':'Alt'} sostenido y hacé clic en una cara para tomar su material; al soltar volvés al pincel. La tecla se elige en «···» › Cuentagotas (Alt o Mayús).</p><p>Profundidad: con varias piezas bajo el cursor, ↑/↓ eligen cuál se pinta; ←/→ cambian de material.</p><p>Todas las iguales en la vista: Ctrl+clic pinta todas las copias de la pieza con un solo Ctrl+Z. No queda elegido: el próximo clic vuelve a «Solo esta».</p><p>Menú: con clic derecho sobre una pieza podés tomar su material, ocultarla, renombrarla, elegir 1/2/4 cantos y alternar «Resaltar lo que falta» o la transparencia.</p></HelpPopover></div></footer>
  {notice&&<p className="immediate-notice">{notice}</p>}
 </main>;
 return <main className={`smart-paint-palette ${compact?'compact':''} ${quickMode?'quick-mode':''}`} aria-labelledby="smart-paint-title"><header><div><span className="smart-eyebrow">PINTURA INTELIGENTE</span><h1 id="smart-paint-title">Pintado directo</h1><p>El modelo se trabaja en SketchUp</p></div><button disabled={busy} onClick={()=>void run(()=>leave())}>Cerrar paleta</button></header>
 <div className="smart-paint-actions">{onCreateMaterial&&<button className="smart-create-material" disabled={busy} onClick={()=>void run(async()=>{autoStartDone.current=true;await stop();onCreateMaterial();})}>+ Material</button>}<button disabled={busy} aria-pressed={compact} onClick={()=>void run(async()=>{if(tool.active)await stop();await request('smart_palette_compact',{compact:!compact});setCompact(!compact);})}>{compact?'Ampliar paleta':'Paleta compacta'}</button><button disabled={busy} onClick={()=>void run(async()=>{await stop();const result=await request<Loaded>('smart_palette_load');setLoaded(result);setTool(result.toolState);setNotice('Biblioteca actualizada. Revisá el material antes de activar.');})}>Actualizar biblioteca</button></div>
 <nav aria-label="Modos de pintado directo">{labels.map(([mode,label])=><button key={mode} disabled={busy||!loaded} aria-pressed={!sampleMode&&settings.mode===mode} onClick={()=>{setRestorePlate(false);void run(()=>change({mode,catalogId:mode!=='remove_edge'&&loaded?.catalog.items.some(item=>item.id===settings.catalogId&&usableForPainting(item,loaded)&&item.kind===(mode==='edge'?'edge':mode==='replace'?settings.replacementKind:'sheet'))?settings.catalogId:'',sourceMaterialUuid:''}));}} title={mode==='sheet'?'Pintar placa':mode==='edge'?'Pintar canto':mode==='remove_edge'?'Quitar canto de la cara verificada':'Reemplazar un material exacto'}><ModeGlyph mode={mode}/><span>{label}</span></button>)}<button disabled={busy||!loaded} aria-pressed={sampleMode} onClick={()=>void run(async()=>{if(sampleMode&&tool.active&&tool.mode==='sample')await stop();else await sample();})} title="Tomar material sin pintar ni modificar el modelo"><ModeGlyph mode="sample"/><span>Tomar material</span></button></nav>
 {!sampleMode&&settings.mode==='sheet'&&<div className="smart-apply-scope" role="group" aria-label="Superficie de pintura"><button disabled={busy||!loaded} aria-pressed={settings.paintScope==='face'} onClick={()=>void run(()=>change({paintScope:'face'}))}>Cara señalada</button><button disabled={busy||!loaded} aria-pressed={settings.paintScope==='piece'} onClick={()=>void run(()=>change({paintScope:'piece'}))}>Pieza · 2 caras</button></div>}
 {!sampleMode&&(settings.mode==='edge'||settings.mode==='remove_edge')&&<div className="smart-edge-count" role="group" aria-label="Cantidad de cantos">{([1,2,4] as const).map(count=><button key={count} disabled={busy||!loaded} aria-pressed={settings.edgeCount===count} onClick={()=>void run(()=>change({edgeCount:count}))}>{count===1?'1 canto':count===2?'2 cantos opuestos':'4 cantos'}</button>)}</div>}
 {busy&&<p role="status">{installing||'Procesando…'}</p>}{error&&<p role="alert" className="warning">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <section className="smart-current" aria-label="Material activo en la paleta">
  {selected?<><span className="smart-current-preview" aria-hidden="true">{rasterPreview(loaded?.thumbnails?.[selected.id])?<img src={rasterPreview(loaded?.thumbnails?.[selected.id])} alt=""/>:<span style={bound&&swatch(bound)?{backgroundColor:swatch(bound)}:undefined}>{bound&&swatch(bound)?'':'Sin miniatura'}</span>}</span><div><small>{kind==='edge'?'CANTO':'PLACA'} · {tool.active?'HERRAMIENTA ACTIVA':'POR ACTIVAR'}</small><p className="smart-selected-material">Elegido: <strong>{selected.name}</strong> · {selected.sku||'Sin SKU'}<small className="smart-production-state">{selected.approved?'Ficha comercial aprobada · se revisa en Maderera antes del TXT':'Listo para diseño · pendiente para maderera'}</small>{bound&&<small>Material nativo: {bound.name}</small>}</p>{!rasterPreview(loaded?.thumbnails?.[selected.id])&&<small>Sin miniatura SKM; color base si está asociado.</small>}</div></>:<><span className="smart-current-empty" aria-hidden="true">{sampleMode?'⌖':'▤'}</span><div><small>{sampleMode?'CUENTAGOTAS · SOLO LECTURA':settings.mode==='remove_edge'?'QUITAR CANTO · REVISAR RESTAURACIÓN':'SIN MATERIAL ELEGIDO'}</small><strong>{sampleMode?'Tomá una cara del modelo':settings.mode==='remove_edge'?'Alcance controlado por cara':'Elegí una placa o canto listo para diseño'}</strong><p>No se pinta hasta activar y hacer clic.</p></div></>}
 </section>
 {!sampleMode&&settings.mode==='replace'&&<><label>Tipo de material a reemplazar<select aria-label="Tipo de reemplazo" disabled={busy} value={settings.replacementKind} onChange={e=>{const value=e.target.value as 'sheet'|'edge';void run(()=>change({replacementKind:value,catalogId:'',sourceMaterialUuid:''}));}}><option value="sheet">Placa</option><option value="edge">Canto</option></select></label><label>Material nativo de origen<select aria-label="Material de origen a reemplazar" value={settings.sourceMaterialUuid} disabled={busy} onChange={e=>{const value=e.target.value;void run(()=>change({sourceMaterialUuid:value}));}}><option value="">Elegí el material exacto existente</option>{sources.map(material=><option key={material.id} value={material.binding?.uuid}>{material.name} · {material.binding?.uuid}</option>)}</select></label><p className="smart-help">Sólo reemplaza la vinculación exacta de origen. No compara colores ni nombres parecidos.</p></>}
 {!sampleMode&&settings.mode==='remove_edge'&&<><label className="smart-check"><input type="checkbox" aria-label="Elegir placa de restauración" checked={restorePlate} disabled={busy} onChange={e=>{const value=e.target.checked;setRestorePlate(value);void run(()=>change({catalogId:''}));}}/> Elegir placa de restauración</label><p className="smart-help">Limpiar un canto restaura la placa; no borra geometría ni limpia todas las caras. Sin selección explícita, restaura la placa sólo si se detecta una asociación unívoca. Si hay ambigüedad, elegí la placa aquí antes de activar.</p></>}
 {sampleMode&&<div className="smart-sample-help"><strong>Cuentagotas · solo lectura</strong><p>Hacé clic en una cara del modelo para consultar su material real. No pinta, no cambia nombres y no autoriza instancias compartidas.</p><label>Cara del cuentagotas<select aria-label="Cara del cuentagotas" disabled={busy} value={settings.side} onChange={e=>{const side=e.target.value as Settings['side'];void run(()=>change({side}));}}><option value="front">Frente</option><option value="back">Dorso</option><option value="both" disabled>Elegí Frente o Dorso</option></select></label></div>}
 {(showMaterials||sampleMode)&&recentItems.length>0&&<label className="smart-recents">Últimas selecciones de esta paleta<select aria-label="Materiales usados recientemente" value="" disabled={busy||!loaded} onChange={event=>{const id=event.target.value,item=recentItems.find(item=>item.id===id);if(item)void run(()=>pick(item,{catalogId:id}));}}><option value="">Volver a elegir un material…</option>{recentItems.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><small className="smart-help">{quickMode?'Hasta 5 materiales. Una herramienta activa y aislada continúa con la nueva selección.':'Hasta 5 materiales. Elegir no activa pintura ni autoriza el alcance.'}</small></label>}
 {showMaterials||sampleMode?<><label>Buscar material<input aria-label="Buscar material de pintado directo" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="smart-check"><input type="checkbox" checked={favorites} onChange={e=>setFavorites(e.target.checked)}/> Favoritos</label>{projectInvite}<div ref={node=>{materialList.current=node;}} className="smart-materials" aria-label="Materiales disponibles para pintar">{sections.main.map(item=>advancedCard(item,sections.marked.has(item.id)))}{loaded&&!materials.length&&<p>{noResults||'No hay materiales listos para diseño con este filtro.'}</p>}{projectEmpty}</div>{sections.folded.length>0&&<section className="paint-others" aria-label="Otros de la biblioteca">{othersToggle}{othersOpen&&<div id="paint-others-list" className="smart-materials">{sections.folded.map(item=>advancedCard(item))}</div>}{othersOpen&&<small className="paint-others-help">Al elegir uno para pintar se suma a este proyecto.</small>}</section>}{attention.length>0&&<section className="paint-attention" aria-label="Materiales que necesitan atención"><span>Necesitan atención</span><ul>{attention.map(attentionRow)}</ul></section>}{selected&&!bound&&!selectedPaintable&&<p className="warning">Este material necesita una asociación real. Abrí «Asociar visual / SKM».</p>}{bound?.hasTexture&&<p className="smart-help">La miniatura, si existe, viene del SKM. La textura aplicada y su veta se verifican en el modelo.</p>}</>:<p>El clic quita el material de las caras estrechas verificadas. No elimina materiales de la biblioteca.</p>}
 <details><summary>Ajustes de alcance y caras</summary><label>Definiciones compartidas<select aria-label="Alcance pintado directo" disabled={busy} value={settings.scope} onChange={e=>{const value=e.target.value as 'all'|'unique';void run(()=>change({scope:value}));}}><option value="all">Afectar todas las ocurrencias compartidas</option><option value="unique">Hacer única la ocurrencia elegida</option></select></label>{settings.scope==='all'&&<p className="smart-help">Pinta todas las copias de la definición que toques; Ctrl+Z deshace cada clic.</p>}<label>Lado de las caras<select aria-label="Lado pintado directo" disabled={busy} value={settings.side} onChange={e=>{const value=e.target.value as Settings['side'];void run(()=>change({side:value}));}}><option value="front">Frente</option><option value="back">Dorso</option><option value="both">Ambos</option></select></label><div className="smart-axis">{(['Base U','Altura V'] as const).map((label,index)=><label key={label}>{label}<select aria-label={`Pintado directo ${label}`} disabled={busy} value={settings.axes[index]} onChange={e=>{const value=Number(e.target.value);void run(()=>change({axes:settings.axes.map((axis,i)=>i===index?value:axis) as [number,number]}));}}>{['X','Y','Z'].map((axis,i)=><option key={axis} value={i}>{axis}</option>)}</select></label>)}</div>{settings.axes[0]===settings.axes[1]&&<p role="alert">U y V deben ser diferentes.</p>}<p className="smart-help">Ejes locales del plano de corte. La cámara A4 no cambia estos ejes.</p><label className="smart-check"><input type="checkbox" checked={settings.batch} disabled={busy} onChange={e=>{const value=e.target.checked;void run(()=>change({batch:value}));}}/> Agrupar clics en un lote antes de confirmar con Enter</label></details>
 
 <div className="smart-arm"><button className="primary" disabled={busy||!loaded||tool.active||(sampleMode?settings.side==='both':invalid)} onClick={()=>void run(async()=>{if(sampleMode){await sample();return;}const result=await request<Result>('smart_tool_start',{options:{...settings,confirmed:true,allowShared:settings.scope==='all',catalogId:selected?.id||'',materialUuid:bound?.binding?.uuid||''}});await accept(result);})}>{sampleMode?'Activar cuentagotas':'Activar pintado en SketchUp'}</button><button disabled={busy||!tool.active} onClick={()=>void run(async()=>{await stop();})}>Detener herramienta</button></div>
 <section className={`smart-tool-state ${tool.active?'active':''}`} aria-label="Estado del pintado directo"><strong>{tool.active?'Herramienta activa':'Herramienta detenida'}</strong><p>{tool.message||'No se modifica el modelo hasta activar y hacer clic en SketchUp.'}</p>{tool.queuedCount!==undefined&&<p>{tool.queuedCount} piezas en espera</p>}{tool.error&&<p role="alert">{tool.error}</p>}</section>
 <section className="smart-hover" aria-label="Cara bajo el cursor">{tool.hover?<><strong>{tool.hover.name||'Pieza sin nombre'}</strong><p>Pieza: <code>{tool.hover.pieceId}</code> · Cara: <code>{tool.hover.faceId}</code></p><p>{tool.hover.faceCount??1} caras · {tool.hover.sharedCount??(tool.hover.affectedPaths||[]).length} ocurrencias · {tool.hover.side==='both'?'Frente y dorso':tool.hover.side==='back'?'Dorso':'Frente'}</p><strong>{tool.mode==='sample'?'Ruta de la cara consultada':'Rutas afectadas antes de hacer clic'}</strong><ul>{(tool.hover.affectedPaths||[]).map(path=><li key={path}>{path}</li>)}</ul></>:<p>Acercá el cursor al modelo para ver aquí la pieza, cara y rutas que afectaría el clic.</p>}</section>
 <p className="smart-help">{sampleMode?'El cuentagotas resalta la cara y lee su material. Escape lo detiene. Para pintar, elegí Placas o Cantos y activá ese modo.':'Con el foco en SketchUp: acercá el cursor para resaltar y hacé clic para aplicar. Tab, Mayús+Tab o Ctrl+Tab recorren Cara/Pieza o 1/2/4 cantos del modo compatible; las flechas cambian materiales del mismo tipo. Mayús agrega al lote; Enter confirma. Escape detiene la herramienta. En los campos de esta paleta, Tab conserva su navegación normal.'}</p><HelpPopover title="Pintado en el modelo"><p>Las caras se identifican por ruta de instancia. Cada aplicación o lote se revierte con Undo. Si una pieza no es rectangular o el alcance no se puede verificar, revisala con el pintado por caras.</p></HelpPopover>
 <footer><button disabled={busy} onClick={()=>void run(()=>leave('catalog'))}>Editar biblioteca</button><button disabled={busy} onClick={()=>void run(()=>leave('visuals'))}>Asociar visual / SKM</button></footer>
 </main>;
}
