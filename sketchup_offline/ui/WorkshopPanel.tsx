import {useCallback,useEffect,useMemo,useRef,useState,type Dispatch,type KeyboardEvent as ReactKeyboardEvent,type SetStateAction} from 'react';
import {request} from './bridge';
import {mm} from '../../lib/model';
import {catalogComplete,completeness,cutFields,cutText,parseCut,plural,readCutText,rowDimensions,type CutField,type MaderaCut} from './workshopRules';
import CatalogV2Tools,{CompatibleEdges,ItemV2Tools} from './CatalogV2Tools';
import {optimizeBoards,type MaterialOptimization,type OptimizationMethod} from './sheetOptimizer';
import SheetOptimizationView,{EdgeTotalsView,OutsideView,boardLabel,boardReady,unplacedCount,unplacedText,type BoardEdge,type OutsidePiece,type ProjectBoard,type UnlinkedEdges} from './SheetOptimizationView';
import HelpPopover from './HelpPopover';
import ExportOpenActions from './ExportOpenActions';
import {exportedFile,exportedName,type ExportedFile} from './exportOpen';
import type {GuideFurniture} from './guide';
import {missingPieces,pieceControl,type ControlModel} from './modelControl';
import {CONTROL_LIST,PieceControlView} from './PieceControlView';
import './tokens.css';
import './workshop.css';

type Price={amount:number;currency:string;unit:string;date:string;source:string};
/** `approved` sigue en el JSON del catálogo por compatibilidad con 0.8.15; ya no filtra ni bloquea nada (0.8.16). */
export type CatalogItem={id:string;name:string;kind:string;sku:string;supplier:string;thicknessMm:number|null;widthMm:number|null;lengthMm:number|null;grain:boolean|null;compatibleIds:string[];price:Price|null;favorite:boolean;approved:boolean;updatedAt:string;sourceHash:string;observed:Record<string,unknown>;variantOf?:string|null;notes?:string;suggested?:{source:string;fields:string[];presetId:string|null}|null};
export type Catalog={schema:1|2;revision:number;items:CatalogItem[]};
type Library={catalog:Catalog;conflicts:string[][]};
/** Fila de una pieza como la propone Ruby desde el modelo pintado (SupplierOrder): solo datos. */
export type OrderRow={id:string;include:boolean;excludeReason:string;detail:string;axes:[number,number]|null;flipX:boolean;flipY:boolean;frontSign:number|null;materialId:string;principalId:string|null;secondaryId:string|null;edgeMap:number[];grainPolicy:string|null;dimensionRule:string|null;cutBase:number|null;cutHeight:number|null;edgeBindings:{observedId:string;catalogId:string}[]};
export type Geometry={lengths:number[];bounds:{min:number[];max:number[]};scales:number[];mirrored:boolean;rectangular:boolean;vertices:number[][];triangles:number[][]};
export type OrderPlan={schema:1;fingerprint:string;catalogRevision:number;profile:{encoding:string;decimal:string;header:boolean};rows:OrderRow[];geometry:Record<string,Geometry>;detailCode?:'none'|'module_piece'|'module_piece_if_any';codes?:Record<string,string>};
/** 0.8.20 «Maderera»: todas las piezas de los muebles analizados, por placa (Workshop#boards). */
type BoardsResult={plan:OrderPlan;catalog:Catalog;modelName:string;boards:ProjectBoard[];outside:OutsidePiece[];unlinkedEdges?:UnlinkedEdges;guideUnsaved?:boolean};
type TxtFile={key:string;name:string;sku:string;thicknessMm:number;edges:BoardEdge[];pieces:number;textRows:number;rotated:number};
type TxtResult={cancelled?:boolean;path:string;guideUnsaved?:boolean;openId?:string;fileName?:string}&TxtFile;
type AllResult={cancelled?:boolean;guideUnsaved?:boolean;directory:string;openId?:string;fileName?:string;files:(TxtFile&{file:string})[];skipped:{key:string;name:string;thicknessMm:number;reason:string}[]};
const kinds:Record<string,string>={hardware:'Herraje',unknown:'Sin resolver',sheet:'Placa',edge:'Canto',solid_wood:'Madera maciza',dimensional:'Listón / perfil',veneer:'Lámina'};
const n=(value:string)=>value.trim()===''?null:Number(value);
/** 0.8.50: «Traer materiales del modelo» suma solo los que no tienen ficha. */
const broughtText=(imported:number,existing:number)=>imported?`${plural(imported,'material traído','materiales traídos')} del modelo${existing?`; ${plural(existing,'ya estaba','ya estaban')} en la biblioteca`:''}. Completá ${imported===1?'su ficha':'sus fichas'}.`
 :existing?`No faltaba ninguno: ${existing===1?'el material del modelo ya tiene':`los ${existing} materiales del modelo ya tienen`} ficha.`:'El modelo no tiene materiales.';
const discardCatalog='Hay cambios de la biblioteca sin guardar. ¿Descartarlos?';
/** Disco, refilado, sobrante de canto y giro elegidos: se recuerdan en esta computadora (solo una comodidad; sin almacenamiento valen los sugeridos). */
const CUT_KEY='planos-santo.maderera.corte.v1';
function storedCut():MaderaCut{try{return parseCut(window.localStorage.getItem(CUT_KEY));}catch{return parseCut(null);}}
const METHOD_KEY='planos-santo.maderera.metodo.v1',SETTINGS_KEY='planos-santo.maderera.ajustes-abiertos.v1';
function storedSettingsOpen(){try{return window.localStorage.getItem(SETTINGS_KEY)==='1';}catch{return false;}}
function storedMethod():OptimizationMethod{try{return window.localStorage.getItem(METHOD_KEY)==='experto'?'experto':'general';}catch{return 'general';}}
function storeCut(cut:MaderaCut){try{window.localStorage.setItem(CUT_KEY,JSON.stringify(cut));}catch{/* sin almacenamiento local: vale para esta sesión */}}
/** Qué elegir en el portal de la maderera para un TXT: la placa y, si lleva, sus cantos 1 y 2. */
const portalHint=(file:Pick<TxtFile,'name'|'thicknessMm'|'edges'>)=>`En el portal elegí ${file.name} de ${mm(file.thicknessMm)} mm${file.edges.length?`, ${file.edges.map(edge=>`canto ${edge.code} ${edge.sku||edge.name}`).join(' y ')}`:' sin cantos'}.`;

/** windowGuide (0.8.42): la guía que muestra la ventana (ediciones sin guardar incluidas). Con ella la maderera nombra las
 * piezas igual que el PDF; si falta o tiene un nombre incompleto, Ruby usa la última guía guardada y lo avisa. */
type WindowGuide=()=>GuideFurniture[]|undefined;
/** TXT guardados mientras la ventana está abierta, por placa, y con qué piezas salieron. 0.8.52: viven en App, para que el aviso de
 * TXT viejo no se pierda al ir a otra sección y volver. */
export type SavedTxt=Record<string,{label:string;content:string}>;
type SavedTxtProps={savedTxt:SavedTxt;setSavedTxt:Dispatch<SetStateAction<SavedTxt>>};
const withGuide=(windowGuide?:WindowGuide)=>{try{const furniture=windowGuide?.();return furniture?{furniture}:{};}catch{return {};}};
export default function WorkshopPanel({onClose,initialTab='catalog',onDirtyChange,embedded=false,initialCatalogId,optimizationTarget,windowGuide,onOpenMaterial,onEditMaterial,onShowPiece,modelReads=0,onRefresh,model,savedTxt,setSavedTxt}:SavedTxtProps&{onRefresh?:()=>Promise<boolean>;/** 0.8.53: el modelo analizado y los muebles de la guía, para contar todas las piezas. */model?:ControlModel;onClose:()=>void;initialTab?:'catalog'|'order';onDirtyChange?:(dirty:boolean)=>void;embedded?:boolean;initialCatalogId?:string;optimizationTarget?:{catalogId:string;thicknessMm:number;sequence:number};windowGuide?:WindowGuide;onOpenMaterial?:(materialId:string)=>void;/** 0.8.50: ficha de la biblioteca en Materiales. */onEditMaterial?:(catalogId:string)=>void;/** Fila de la pieza en Piezas. */onShowPiece?:(id:string)=>void;/** Cambia cuando la ventana releyó el modelo: Maderera vuelve a pedir sus datos sin cerrar lo que se mira. */modelReads?:number}){
 const boards=initialTab==='order';
 const [busy,setBusy]=useState(false),[activity,setActivity]=useState({label:'',action:''}),[dirty,setDirty]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[exported,setExported]=useState<{text:string;file?:ExportedFile;missing?:boolean}>(),[listOpen,setListOpen]=useState(false);
 const dialog=useRef<HTMLElement>(null),restoreFocus=useRef<HTMLElement|null>(null);
 const mark=useCallback((value:boolean)=>{setDirty(value);onDirtyChange?.(value);void request('workshop_dirty',{value}).catch(()=>{});},[onDirtyChange]);
 // Each process names itself in the status line and on the button that started it.
 // `keep` (0.8.50): una relectura automática no borra el último aviso («TXT guardado»). Puede cruzarse con una exportación
 // en curso: la ventana queda ocupada hasta que terminan las dos.
 const running=useRef(0);
 const run=useCallback(async(operation:()=>Promise<void>,label='Procesando…',action='',keep=false)=>{running.current++;setBusy(true);setActivity(current=>keep&&current.action?current:{label,action});setError('');if(!keep)setNotice('');try{await operation();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{if(--running.current===0){setBusy(false);setActivity({label:'',action:''});}}},[]);
 function close(){if(busy)return;if(dirty&&!window.confirm(discardCatalog))return;mark(false);onClose();}
 const closeRef=useRef(close);closeRef.current=close;
 useEffect(()=>{if(embedded)return;function key(e:KeyboardEvent){if(e.key==='Escape'){e.preventDefault();closeRef.current();}if(e.key==='Tab'){
  const items=[...(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary')||[])];const first=items[0],last=items[items.length-1];
  if(first&&((e.shiftKey&&document.activeElement===first)||(!e.shiftKey&&document.activeElement===last)||!dialog.current?.contains(document.activeElement))){e.preventDefault();(e.shiftKey?last:first)?.focus();}
 }}document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[embedded]);
 // The pressed button is disabled while busy; give focus back to it once it is enabled again.
 useEffect(()=>{if(busy||!restoreFocus.current)return;const target=restoreFocus.current;restoreFocus.current=null;if(target.isConnected&&(document.activeElement===document.body||!document.activeElement))target.focus();},[busy]);
 const keepFocus=()=>{restoreFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;};
 const label=(action:string,text:string)=>activity.action===action?activity.label:text;
 const status=busy?activity.label||'Procesando…':notice;
 const showList=()=>{setListOpen(true);requestAnimationFrame(()=>{const toggle=document.getElementById(CONTROL_LIST);toggle?.scrollIntoView({block:'center'});toggle?.focus({preventScroll:true});});};
 const title=boards?'Optimización de placas':'Biblioteca del taller';
 const subtitle=boards?'Todas las piezas de los muebles analizados, por placa: material y espesor real de la pieza':`Fichas reutilizables entre modelos · ${dirty?'Cambios sin guardar':'Sin cambios pendientes'}`;
 return <div className={embedded?"ux-workshop-embedded":"material-review-backdrop"}><section ref={dialog} className="material-review workshop-panel" role={embedded?undefined:'dialog'} aria-modal={embedded?undefined:true} aria-labelledby="workshop-title">
  {embedded&&boards?<h2 id="workshop-title" className="workshop-sr-only">{title}</h2>:<header><div><h2 id="workshop-title">{title}</h2><p>{subtitle}</p></div><button autoFocus={!embedded} disabled={busy} onClick={close}>{embedded?'Volver al inicio':boards?'Cerrar':'Cerrar biblioteca'}</button></header>}
  <div className="workshop-body">
   <p role="status" aria-live="polite" className={`workshop-live${busy?' workshop-busy':''}`}>{status}</p>{error&&<div className="workshop-error-row"><p role="alert" className="workshop-error">{error}</p></div>}
   {!busy&&exported&&exported.text===notice&&<div className="workshop-export-actions">{exported.missing&&<button type="button" onClick={showList}>Ver qué falta</button>}{exported.file&&<ExportOpenActions file={exported.file} onError={setError}/>}</div>}
   {boards?<BoardsSection savedTxt={savedTxt} setSavedTxt={setSavedTxt} onRefresh={onRefresh} onOpenMaterial={onOpenMaterial} onEditMaterial={onEditMaterial} onShowPiece={onShowPiece} modelReads={modelReads} windowGuide={windowGuide} optimizationTarget={optimizationTarget} busy={busy} run={run} label={label} notify={(text,file,missing)=>{setNotice(text);setExported(file||missing?{text,file,missing}:undefined);}} model={model} listOpen={listOpen} setListOpen={setListOpen} keepFocus={keepFocus} current={busy?activity.action:''}/>:<CatalogSection busy={busy} dirty={dirty} mark={mark} run={run} label={label} notify={setNotice} initialCatalogId={initialCatalogId}/>}
  </div></section></div>;
}

type Run=(operation:()=>Promise<void>,label?:string,action?:string,keep?:boolean)=>Promise<void>;
type SectionProps={busy:boolean;run:Run;label:(action:string,text:string)=>string;notify:(text:string,file?:ExportedFile,missing?:boolean)=>void};

/** Lo que un TXT dice de cada pieza (medidas, nombre, código, lados y sus cantos) y si la placa tiene veta, que decide si se puede girar
 * (0.8.52), en texto para comparar. El giro elegido en Ajustes queda afuera: no es un cambio del modelo. */
function txtContent(data:BoardsResult,board:ProjectBoard):string{
 const rows=new Map(data.plan.rows.map(row=>[row.id,row]));
 return JSON.stringify([board.grain===false,board.edges.map(edge=>[edge.code,edge.catalogId]),board.rowIds.map(id=>{const row=rows.get(id),geometry=data.plan.geometry[id];if(!row)return '';
  return JSON.stringify([row.detail,data.plan.codes?.[id]||'',geometry?rowDimensions(row,geometry):null,row.edgeMap.map(role=>role===1?row.principalId:role===2?row.secondaryId:0),row.flipX,row.flipY,row.frontSign]);}).sort()]);
}
/** 0.8.20 «Maderera»: optimización de todas las placas del proyecto y un TXT por placa. Nada se edita pieza por pieza. */
function BoardsSection({busy,run,label,notify,keepFocus,current,optimizationTarget,windowGuide,onOpenMaterial,onEditMaterial,onShowPiece,modelReads,onRefresh,model,listOpen,setListOpen,savedTxt,setSavedTxt}:SectionProps&SavedTxtProps&{model?:ControlModel;listOpen:boolean;setListOpen:(open:boolean)=>void;onRefresh?:()=>Promise<boolean>;modelReads:number;onEditMaterial?:(catalogId:string)=>void;onShowPiece?:(id:string)=>void;keepFocus:()=>void;current:string;optimizationTarget?:{catalogId:string;thicknessMm:number;sequence:number};windowGuide?:WindowGuide;onOpenMaterial?:(materialId:string)=>void}){
 const [data,setData]=useState<BoardsResult>(),[validatedRotation,setValidatedRotation]=useState<string>(),[cut,setCut]=useState<MaderaCut>(storedCut),[method,setMethod]=useState<OptimizationMethod>(storedMethod),[settingsOpen,setSettingsOpen]=useState(storedSettingsOpen),[detail,setDetail]=useState(false);
 const effectiveCut=useMemo(()=>method==='experto'?{method,kerfMm:4.4,trimMm:10,allowRotate:true}:{...cut,method},[cut,method]);
 const signature=`${method}:${effectiveCut.allowRotate}`;
 const rotation=useRef(signature),loadSequence=useRef(0);
 // 0.8.49: lo escrito a medias vive acá y no toca el cálculo; se aplica al salir del campo o con Enter.
 const [texts,setTexts]=useState<Partial<Record<CutField,string>>>({}),[cutError,setCutError]=useState<{field:CutField;text:string}>();
 const load=useCallback(async()=>{const sequence=++loadSequence.current,rotate=effectiveCut.allowRotate;setValidatedRotation(undefined);const result=await request<BoardsResult>('maderera_boards',{rotate,...(method==='experto'?{method}:{}),...withGuide(windowGuide)});if(sequence===loadSequence.current&&rotation.current===signature){setData(result);setValidatedRotation(signature);}},[effectiveCut.allowRotate,method,signature,windowGuide]);
 // 0.8.50: si lo que cambió fue el modelo, se releen los datos sin cerrar el material abierto ni borrar el último aviso.
 const seenReads=useRef(modelReads);
 useEffect(()=>{const keep=seenReads.current!==modelReads;seenReads.current=modelReads;void run(load,'Leyendo las piezas de los muebles analizados…','refresh',keep);},[run,load,modelReads]);
 // Si el modelo cambió después de guardar un TXT, se dice cuáles quedaron viejos.
 const lastExport=useRef('');
 const remember=(keys:string[])=>{if(!data)return;const next=Object.fromEntries(data.boards.filter(board=>keys.includes(board.key)).map(board=>[board.key,{label:boardLabel(board),content:txtContent(data,board)}]));setSavedTxt(current=>({...current,...next}));};
 const oldTxt=useMemo(()=>data?Object.entries(savedTxt).flatMap(([key,saved])=>{const board=data.boards.find(item=>item.key===key);return !board?[`${saved.label} (ya no está en el proyecto)`]:txtContent(data,board)!==saved.content?[saved.label]:[];}):[],[data,savedTxt]);
 // 0.8.50: vuelve a leer el modelo y rehace la guía, como en Muebles; App cambia la lectura y las placas se piden de nuevo.
 const update=async()=>{if(onRefresh){keepFocus();await onRefresh();}else await run(load,'Leyendo las piezas de los muebles analizados…','refresh');};
 const choose=(next:MaderaCut)=>{rotation.current=`${method}:${method==='experto'?true:next.allowRotate}`;setCut(next);storeCut(next);};
 const chooseMethod=(next:OptimizationMethod)=>{rotation.current=`${next}:${next==='experto'?true:cut.allowRotate}`;setMethod(next);try{window.localStorage.setItem(METHOD_KEY,next);}catch{/* selección solo de sesión */}};
 const edit=(field:CutField,value:string)=>{setTexts(current=>({...current,[field]:value}));setCutError(undefined);};
 // Lo inválido no se guarda: el campo vuelve al último valor válido y el mensaje dice el rango.
 const applyCut=(field:CutField)=>{const text=texts[field];if(text===undefined)return;const value=readCutText(field,text),{short,range:[min,max]}=cutFields[field];
  setTexts(current=>({...current,[field]:undefined}));
  if(value===null)setCutError({field,text:`${short}: entre ${min} y ${max} mm. Sigue en ${cutText(cut[field])} mm.`});else if(value!==cut[field])choose({...cut,[field]:value});};
 const reset=()=>{const next=parseCut(null);choose(next);setTexts({});setCutError(undefined);notify(`Valores sugeridos: disco de ${mm(next.kerfMm)} mm, refilado de ${mm(next.trimMm)} mm por lado, sobrante de canto de ${mm(next.edgeExtraMm)} mm por tira y sin girar.`);};
 const optimization=useMemo(()=>data?optimizeBoards(data.plan,data.catalog,data.boards,effectiveCut):undefined,[data,effectiveCut]);
 // 0.8.53: todas las piezas del modelo, en un TXT o afuera con su motivo. La cuenta sale de lo mismo que se exporta.
 const control=useMemo(()=>data?pieceControl({rows:data.plan.rows,boards:data.boards,outside:data.outside},model??{roots:[],furniture:[]}):undefined,[data,model]);
 const unassigned=useMemo(()=>data?.outside.filter(item=>item.reason==='no_board'||item.reason==='two_boards').length??0,[data]);
 const validating=validatedRotation!==signature;
 const ready=validating?[]:data?.boards.filter(boardReady)||[];
 // Si el modelo cambió entre la lista y la exportación, Ruby frena: la lista se vuelve a leer para mostrar lo vigente.
 const refreshAfter=async(operation:()=>Promise<void>)=>{try{await operation();}catch(e){try{await load();}catch{/* el error original es el que se muestra */}throw e;}};
 // Lo que el cálculo no pudo ubicar va igual en el TXT: el aviso se repite al terminar, para no comprar de menos.
 const unplacedOf=(key:string)=>{const m=optimization?.materials.find(item=>item.key===key);return m?unplacedCount(m):0;};
 const unplacedNote=(m:MaterialOptimization|undefined)=>{const count=m?unplacedCount(m):0;if(!m||!count)return '';const details=m.oversize.map(piece=>piece.detail.trim()||'Sin detalle');
  return ` Atención: ${unplacedText(count)}${details.length?` (${details.slice(0,3).join(', ')}${count>3?'…':''})`:''}. Confirmá con la maderera cuántas placas comprar.`;};
 const missingNote=(count:number)=>count?` ${missingPieces(count)}`:'';
 const exportBoard=(board:ProjectBoard)=>{keepFocus();void run(()=>refreshAfter(async()=>{
  const result=await request<TxtResult>('maderera_txt',{key:board.key,rotate:effectiveCut.allowRotate,...(method==='experto'?{method}:{}),...withGuide(windowGuide)});
  // UX-09: el nombre del archivo, no la ruta; «líneas» solo si no coinciden con las piezas. «Abrir carpeta» va al lado.
  if(result.cancelled){notify('Exportación cancelada.');return;}
  remember([board.key]);lastExport.current=board.key;
  const missing=control?.out.length??0,rows=result.textRows!==result.pieces?` en ${plural(result.textRows,'línea','líneas')}`:'';
  notify(`TXT guardado: ${exportedName(result)} (${plural(result.pieces,'pieza','piezas')}${rows}).${unplacedNote(optimization?.materials.find(m=>m.key===board.key))}${missingNote(missing)} ${portalHint(result)}${result.guideUnsaved?unsavedNote:''}`,exportedFile(result,true),missing>0);
 }),`Exportando el TXT de ${boardLabel(board)}…`,board.key);};
 const exportAll=()=>void run(()=>refreshAfter(async()=>{
  const result=await request<AllResult>('maderera_txt',{all:true,rotate:effectiveCut.allowRotate,...(method==='experto'?{method}:{}),...withGuide(windowGuide)});
  if(result.cancelled){notify('Exportación cancelada.');return;}
  remember(result.files.map(file=>file.key));lastExport.current='';
  // Lo que salió de verdad: si Ruby saltea una placa, sus piezas también faltan.
  const missing=control?Math.max(0,control.total-result.files.reduce((sum,file)=>sum+file.pieces,0)):0;
  const short=result.files.filter(file=>unplacedOf(file.key)>0);
  notify(`${plural(result.files.length,'TXT guardado','TXT guardados')} en la carpeta ${exportedName(result)}: ${result.files.map(file=>file.file).join(', ')}.${short.length?` Atención, sin ubicar en placas: ${short.map(file=>`${boardLabel(file)} (${plural(unplacedOf(file.key),'pieza','piezas')})`).join(', ')}. Confirmá con la maderera cuántas placas comprar.`:''}${missingNote(missing)}${result.skipped.length?` Sin exportar por problemas: ${result.skipped.map(item=>`${boardLabel(item)}`).join(', ')}.`:''}${result.guideUnsaved?unsavedNote:''}`,exportedFile(result,true),missing>0);
 }),'Exportando un TXT por placa…','all');
 const unsavedNote=' La guía tiene cambios sin guardar: los nombres y códigos del TXT son los de la última guía guardada.';
 const highlight=(id:string)=>{keepFocus();void run(async()=>{await request('piece_highlight',{pieceId:id});notify('Pieza resaltada en SketchUp. Volvé a esta ventana para seguir.');},'Resaltando en SketchUp…','highlight');};
 // El aviso de un TXT es de esa placa: al abrir otra se va.
 const opened=(key:string)=>{if(lastExport.current&&lastExport.current!==key){lastExport.current='';notify('');}};
 const cutSummary=method==='experto'?'Experto · disco 4,4 mm · refilado 10 mm total':`General · disco ${mm(cut.kerfMm)} mm · refilado ${mm(cut.trimMm)} mm${cut.allowRotate?' · gira sin veta':''} · canto +${mm(cut.edgeExtraMm)} mm por tira`;
 const toggleSettings=()=>setSettingsOpen(open=>{const next=!open;try{window.localStorage.setItem(SETTINGS_KEY,next?'1':'0');}catch{/* solo de sesión */}return next;});
 return <>
  <div className="workshop-toolbar">
   <button type="button" className="workshop-settings-toggle" aria-expanded={settingsOpen} aria-controls="workshop-cut-settings" onClick={toggleSettings}><span className="workshop-settings-name">Ajustes de corte</span><span className="workshop-settings-summary">{cutSummary}</span><span className="workshop-chevron" aria-hidden="true">{settingsOpen?'▴':'▾'}</span></button>
   <div role="group" aria-label="Acciones de la maderera" className="workshop-toolbar-actions"><button disabled={busy} onClick={()=>void update()}>{label('refresh','Actualizar desde el modelo')}</button>{/* Con un material abierto, el botón principal es el TXT de esa placa. */}<button className={detail?undefined:'workshop-primary'} disabled={busy||!ready.length} aria-busy={current==='all'||undefined} onClick={exportAll}>{label('all','Exportar todos los TXT…')}</button></div>
  </div>
  {settingsOpen&&<div id="workshop-cut-settings" className="workshop-settings">
   <div className="workshop-method"><label>Método de optimización <select aria-label="Método de optimización" value={method} disabled={busy} onChange={e=>chooseMethod(e.target.value as OptimizationMethod)}><option value="general">General</option><option value="experto">Experto</option></select></label>
    <HelpPopover title="Métodos de optimización"><p>General: implementación independiente por cortes de guillotina, basada en criterios de OpenCutList; los resultados pueden diferir. Girar solo afecta placas sin veta y piezas con cantos simétricos; con veta nunca se gira.</p><p>Experto: disco 4,4 mm, refilado total de 10 mm por eje, lado mínimo 50 mm y giro automático sin veta. Conserva las medidas nominales y los lados con canto. Estimación según la referencia suministrada; pendiente de contrastar con cortes reales de la maderera.</p><p>Sobrante de canto (General): lo que la canteadora deja en cada tira, sumado a los metros de canto a comprar. Sugerido: 30 mm por tira. Experto suma 15 %.</p><p>Las medidas de placa salen de su ficha en Materiales. Disco, refilado, sobrante y giro se recuerdan en esta computadora.</p></HelpPopover></div>
   {method==='experto'?<p className="workshop-hint">Valores fijos: lado mínimo 50 mm · giro automático sin veta.</p>:<fieldset className="workshop-cut"><legend>Corte de la seccionadora</legend><p id="workshop-cut-error" role="alert" className="workshop-field-error workshop-cut-error">{cutError?.text}</p>
    {(Object.keys(cutFields) as CutField[]).map(field=><label key={field}>{cutFields[field].label}<input type="text" inputMode="decimal" autoComplete="off" maxLength={8} value={texts[field]??cutText(cut[field])} aria-describedby={cutError?.field===field?'workshop-cut-error':undefined} onChange={e=>edit(field,e.target.value)} onBlur={()=>applyCut(field)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();applyCut(field);}}}/></label>)}
    <label className="workshop-cut-rotate"><input type="checkbox" checked={cut.allowRotate} disabled={busy} onChange={e=>choose({...cut,allowRotate:e.target.checked})}/> Girar piezas en placas sin veta (rota 1)</label>
    <button type="button" disabled={busy} onClick={reset}>Valores sugeridos</button>
   </fieldset>}
  </div>}
  {control&&<PieceControlView control={control} open={listOpen} onToggle={setListOpen}/>}
  {oldTxt.length>0&&<p className="warning workshop-txt-old" role="status">{oldTxt.length===1?`El TXT guardado de ${oldTxt[0]} quedó viejo: el modelo cambió después. Volvé a exportar.`:`Quedaron viejos ${oldTxt.length} TXT guardados (${oldTxt.join(', ')}): el modelo cambió después. Volvé a exportar.`}</p>}
  {data?.guideUnsaved&&<p className="workshop-hint workshop-note" role="note">La guía tiene cambios sin guardar. La optimización no depende de ellos; el TXT usa los nombres de la última guía guardada.</p>}
  {data&&optimization?<SheetOptimizationView target={optimizationTarget} outsideCount={data.outside.length} unassigned={unassigned} counted methodLabel={method==='experto'?'Experto':'General'} result={optimization} boards={data.boards} busy={busy||validating} refreshing={busy} exporting={current} onExport={exportBoard} onHighlight={highlight} onOpenMaterial={onOpenMaterial} onEditMaterial={onEditMaterial} onShowPiece={onShowPiece} onOpen={opened} onDetail={setDetail}>
   <EdgeTotalsView plan={data.plan} catalog={data.catalog} boards={data.boards} busy={busy||validating} onOpenMaterial={onOpenMaterial} unlinked={data.unlinkedEdges} allowance={method==='experto'?{kind:'percent',factor:1.15}:{kind:'strip',mm:cut.edgeExtraMm}}/>
   <OutsideView items={data.outside}/>
  </SheetOptimizationView>:<Loading busy={busy} text="Leyendo las piezas de los muebles analizados…" retry={()=>void run(load,'Leyendo las piezas de los muebles analizados…','refresh')}/>}
 </>;
}

/** Biblioteca del taller (la ficha que abre Materiales). Sin pestañas: la maderera ya no vive acá. */
function CatalogSection({busy,dirty,mark,run,label,notify,initialCatalogId}:SectionProps&{dirty:boolean;mark:(dirty:boolean)=>void;initialCatalogId?:string}){
 const [library,setLibrary]=useState<Library>(),[selectedId,setSelectedId]=useState(initialCatalogId||''),[query,setQuery]=useState(''),[favorites,setFavorites]=useState(false),[creating,setCreating]=useState<string|null>(null),[createError,setCreateError]=useState('');
 const newButton=useRef<HTMLButtonElement>(null),adding=useRef(false);
 const load=useCallback(async()=>{setLibrary(await request<Library>('catalog_load'));},[]);
 useEffect(()=>{void run(load,'Cargando biblioteca…');},[run,load]);
 useEffect(()=>{if(initialCatalogId)setSelectedId(initialCatalogId);},[initialCatalogId]);
 const selected=library?.catalog.items.find(item=>item.id===selectedId);
 function updateItem(patch:Partial<CatalogItem>){if(!library||!selected)return;setLibrary({...library,catalog:{...library.catalog,items:library.catalog.items.map(item=>item.id===selected.id?{...item,...patch,updatedAt:new Date().toISOString()}:item)}});mark(true);}
 const rows=library?.catalog.items.filter(item=>(!favorites||item.favorite)&&`${item.name} ${item.sku} ${item.supplier}`.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es')))||[];
 const focusIndex=Math.max(0,rows.findIndex(item=>item.id===selectedId));
 const saveLibrary=()=>library&&void run(async()=>{setLibrary(await request<Library>('catalog_save',{revision:library.catalog.revision,items:library.catalog.items}));mark(false);notify('Biblioteca guardada con respaldo de la versión anterior.');},'Guardando biblioteca…','catalog_save');
 function shortcuts(e:ReactKeyboardEvent){if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(busy)return;if(dirty)saveLibrary();else notify('No hay cambios para guardar en la biblioteca.');}}
 function listKeys(e:ReactKeyboardEvent<HTMLDivElement>){
  const index={ArrowDown:focusIndex+1,ArrowUp:focusIndex-1,Home:0,End:rows.length-1}[e.key];if(index===undefined||!rows.length)return;e.preventDefault();
  const next=Math.min(rows.length-1,Math.max(0,index));setSelectedId(rows[next].id);e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
 }
 function cancelCreate(){setCreating(null);setCreateError('');requestAnimationFrame(()=>newButton.current?.focus());}
 function create(){
  if(!library||creating===null||busy||adding.current)return;const name=creating.trim();
  if(!name){setCreateError('Escribí un nombre para el material.');return;}
  if(library.catalog.items.some(item=>item.name.trim().toLocaleLowerCase('es')===name.toLocaleLowerCase('es'))){setCreateError('Ya existe un material con ese nombre en la biblioteca.');return;}
  adding.current=true;void run(async()=>{const next=await request<Library>('catalog_add',{revision:library.catalog.revision,item:{name,kind:'unknown'}});const added=next.catalog.items.find(item=>!library.catalog.items.some(old=>old.id===item.id));setLibrary(next);if(added)setSelectedId(added.id);setCreating(null);setCreateError('');notify(`Material «${name}» creado. Completá tipo y datos de su ficha.`);},'Creando material…','catalog_add').finally(()=>{adding.current=false;});
 }
 const libraryChanged=(next:Library,id:string|undefined,text:string)=>{setLibrary(next);if(id)setSelectedId(id);notify(text);};
 if(!library)return <Loading busy={busy} text="Cargando la biblioteca del taller…" retry={()=>void run(load,'Cargando biblioteca…')}/>;
 return <div onKeyDown={shortcuts}>
  <p>Una placa sirve para la maderera cuando su ficha tiene SKU, espesor, largo, ancho y veta; un canto, cuando tiene ancho. Un precio vacío significa pendiente; guardar acá no pinta ni cambia materiales del SKP.</p>
  <div className="material-review-actions">{creating===null?<button ref={newButton} disabled={busy||dirty} onClick={()=>{setCreating('');setCreateError('');}}>Nuevo material</button>:
   <div className="workshop-inline-create" role="group" aria-label="Crear material nuevo"><label>Nombre del material nuevo<input autoFocus value={creating} maxLength={120} readOnly={busy} aria-disabled={busy||undefined} aria-invalid={!!createError} aria-describedby={createError?'workshop-create-error':undefined} onChange={e=>{setCreating(e.target.value);setCreateError('');}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();create();}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancelCreate();}}}/></label><button className="workshop-primary" disabled={busy} onClick={create}>{label('catalog_add','Crear')}</button><button disabled={busy} onClick={cancelCreate}>Cancelar</button>{createError&&<p id="workshop-create-error" className="workshop-field-error">{createError}</p>}</div>}
   <button disabled={busy||dirty} onClick={()=>void run(async()=>{const result=await request<Library&{cancelled?:boolean}>('catalog_import',{revision:library.catalog.revision});if(!result.cancelled){setLibrary(result);notify('Candidatos importados. Completá las fichas a las que les falten datos y revisá los nombres repetidos.');}},'Importando candidatos…','catalog_import')}>{label('catalog_import','Importar JSON…')}</button>
   <button disabled={busy||dirty} onClick={()=>void run(async()=>{const result=await request<Library&{imported:number;existing:number}>('catalog_import_model',{revision:library.catalog.revision});setLibrary(result);notify(broughtText(result.imported,result.existing));},'Trayendo materiales del modelo…','catalog_import_model')}>{label('catalog_import_model','Traer materiales del modelo')}</button>
   <button disabled={busy||dirty} onClick={()=>void run(async()=>{const result=await request<{cancelled?:boolean}>('catalog_export');notify(result.cancelled?'Exportación cancelada.':'Copia de biblioteca exportada.');},'Exportando copia…','catalog_export')}>{label('catalog_export','Exportar copia…')}</button>
   <button className="workshop-primary" disabled={busy||!dirty} aria-keyshortcuts="Control+S Meta+S" onClick={saveLibrary}>{label('catalog_save','Guardar biblioteca')}<kbd aria-hidden="true">Ctrl+S</kbd></button></div>
  <CatalogV2Tools catalog={library.catalog} busy={busy} disabled={dirty} run={run} onChanged={libraryChanged}/>
  {dirty&&<p className="workshop-hint">Guardá la biblioteca (Ctrl+S) para crear, importar o exportar materiales.</p>}
  {!!library.conflicts.length&&<p className="warning">{library.conflicts.length} nombres repetidos con datos distintos. Se mantienen separados; conciliá manualmente sus SKU/proveedores.</p>}
  <div className="material-review-filters"><label>Buscar en biblioteca<input aria-label="Buscar en biblioteca" value={query} onChange={e=>setQuery(e.target.value)}/></label><label><input type="checkbox" checked={favorites} onChange={e=>setFavorites(e.target.checked)}/> Solo favoritos</label></div>
  <div className="workshop-columns"><div className="workshop-list" role="group" aria-label="Materiales de biblioteca" aria-describedby="workshop-list-help" onKeyDown={listKeys}><p id="workshop-list-help" className="workshop-sr-only">Usá las flechas arriba y abajo para recorrer los materiales.</p>{rows.map((item,i)=><button key={item.id} tabIndex={i===focusIndex?0:-1} aria-pressed={selectedId===item.id} onClick={()=>setSelectedId(item.id)}>{item.favorite?'★ ':''}{item.name}{!catalogComplete(item)&&<span className="workshop-badge">Incompleta</span>}<small>{kinds[item.kind]} · {item.sku||'Sin SKU'}</small></button>)}{!rows.length&&<p>Biblioteca vacía o sin coincidencias. Importá candidatos o creá un material.</p>}</div>
   {selected&&<div className="workshop-form"><h3>Ficha de material</h3>
    <p className={catalogComplete(selected)?'workshop-hint workshop-complete':'warning workshop-incomplete'} id="workshop-item-complete" aria-live="polite">{catalogComplete(selected)?'Ficha completa: se puede usar para la maderera.':`${completeness(selected)}. Mientras falte, la placa no se puede exportar para la maderera.`}</p>
    <label>Nombre<input aria-label="Nombre de material de biblioteca" value={selected.name} onChange={e=>updateItem({name:e.target.value})}/></label>
    <label>Tipo<select aria-label="Tipo de material de biblioteca" value={selected.kind} onChange={e=>updateItem({kind:e.target.value})}>{Object.entries(kinds).map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></label>
    <label>SKU<input aria-label="SKU de biblioteca" value={selected.sku} onChange={e=>updateItem({sku:e.target.value})}/></label><label>Proveedor<input aria-label="Proveedor de biblioteca" value={selected.supplier} onChange={e=>updateItem({supplier:e.target.value})}/></label>
    {(['thicknessMm','widthMm','lengthMm'] as const).map((key,i)=><label key={key}>{['Espesor mm','Ancho mm','Largo mm'][i]}<input aria-label={['Espesor de biblioteca','Ancho de biblioteca','Largo de biblioteca'][i]} type="number" min="0.001" step="any" value={selected[key]??''} onChange={e=>updateItem({[key]:n(e.target.value)})}/></label>)}
    <label>Veta<select aria-label="Veta de biblioteca" value={selected.grain===null?'':String(selected.grain)} onChange={e=>updateItem({grain:e.target.value===''?null:e.target.value==='true'})}><option value="">Sin definir</option><option value="true">Con veta</option><option value="false">Sin veta</option></select></label>
    {selected.kind==='sheet'&&<div><span id="workshop-compatible-label">Cantos compatibles</span><CompatibleEdges edges={library.catalog.items.filter(item=>item.kind==='edge')} selected={selected.compatibleIds} disabled={busy} labelledBy="workshop-compatible-label" onChange={compatibleIds=>updateItem({compatibleIds})}/></div>}
    <label><input type="checkbox" checked={selected.favorite} onChange={e=>updateItem({favorite:e.target.checked})}/> Favorito</label>
    <ItemV2Tools key={selected.id} item={selected} catalog={library.catalog} busy={busy} disabled={dirty} run={run} onChanged={libraryChanged}/>
    <label><input type="checkbox" checked={!!selected.price} onChange={e=>updateItem({price:e.target.checked?{amount:0,currency:'ARS',unit:selected.kind==='edge'?'metro':'m2',date:new Date().toISOString().slice(0,10),source:''}:null})}/> Cargar precio opcional</label>
    {selected.price&&<fieldset><legend>Precio documentado</legend><label>Importe<input type="number" step="any" value={selected.price.amount} onChange={e=>updateItem({price:{...selected.price!,amount:Number(e.target.value)}})}/></label><label>Moneda<input value={selected.price.currency} onChange={e=>updateItem({price:{...selected.price!,currency:e.target.value}})}/></label><label>Unidad<select value={selected.price.unit} onChange={e=>updateItem({price:{...selected.price!,unit:e.target.value}})}><option value="m2">m² neto</option><option value="placa">Placa</option><option value="metro">Metro de canto</option></select></label><label>Fecha<input type="date" value={selected.price.date} onChange={e=>updateItem({price:{...selected.price!,date:e.target.value}})}/></label><label>Fuente del precio<input value={selected.price.source} onChange={e=>updateItem({price:{...selected.price!,source:e.target.value}})}/></label></fieldset>}
    <details><summary>Procedencia y datos sin interpretar</summary><pre>{JSON.stringify(selected.observed,null,2)}</pre></details>
   </div>}
  </div>
 </div>;
}
function Loading({busy,text,retry}:{busy:boolean;text:string;retry:()=>void}){
 return busy?<div className="workshop-loading" aria-hidden="true"><span/><span/><span/><p>{text}</p></div>:<div className="workshop-loading is-error"><p>No se pudo cargar esta sección. Revisá el mensaje de arriba y volvé a intentar.</p><button onClick={retry}>Reintentar</button></div>;
}
