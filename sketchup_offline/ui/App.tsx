import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {KeyboardEvent as ReactKeyboardEvent} from 'react';
import {flushSync} from 'react-dom';
import ViewAdjustments,{shiftDimensionRef,orbitCamera} from '../../components/ViewAdjustments';
import {withNaming,normalizeNaming,namingIssues,namingNotices,moduleFromName,withModuleInName,autoModules,effectiveWorkCode,typedWorkCode} from '../../lib/naming';
import Diagram from '../../components/Diagram';
import DimensionControls from '../../components/DimensionControls';
import {setDimensionVisible} from '../../lib/dimensions';
import { listedMeasures, mm, type Furniture, type Note, type Project, type RawNode, type RawDocument, type Vec3 } from '../../lib/model';
import {pieceRows,identicalGroups,pieceCodeMap} from '../../lib/pieceGroups';
import { layoutWarnings, markedFront, type View } from '../../lib/scene';
import { request } from './bridge';
import {layoutBox,pointerBox} from '../../lib/cssZoom';
import TextZoomControl from './TextZoomControl';
import {adoptTextZoom} from './textZoom';
import {isQuickIntent,moduleShortcuts,noticeActionFor,shortcutFor,type QuickIntent} from './quickActions';
import {ensureRuntime,fitWindowOnce,setWindowFolded} from './runtime';
import { loadA4Hardware, scopeSessionSides, useA4Hardware, useHardwareChoices } from './hardwareState';
import { countPieces, editsFor, guideIssues, guideNotices, keepWindowEdits, longNameNote, mergeGuide,movedNotesNotice, modelGuidOf, scopeFold, readNames, withoutCodeHistory, type ReadNames, type RenamedPiece, type Generated, type Guide, type GuideFurniture } from './guide';
import { A4FitError, a4Furniture, createOfflinePdfPages, decode64, encode64, previewFileName, printedGroups, type OrderReferences, type PartialReferences } from './pdf';
import ExportOpenActions from './ExportOpenActions';
import {exportedFile,exportedName,type ExportReply,type ExportedFile} from './exportOpen';
import regularFont from '../assets/DejaVuSans.ttf';
import monoFont from '../assets/DejaVuSansMono.ttf';
import logo from '../assets/santo-carpintero.png?inline';
import brandLogo from '../assets/brand/santo-carpintero-navy.svg?inline';
import HelpPopover from './HelpPopover';
import PageHeader from './PageHeader';
import release from '../version.json';
import MaterialReview from './MaterialReview';
import PaintPanel from './PaintPanel';
import SmartPaintPalette,{type PaintTarget} from './SmartPaintPalette';
import WorkshopPanel from './WorkshopPanel';
import CodePlanDialog from './CodePlanDialog';
import LabelsPanel from './LabelsPanel';
import {LABELS_ENABLED} from './labels';
import PieceViewer from './PieceViewer';
import A4SheetPreview,{a4ViewerScene} from './A4SheetPreview';
import CutlistView,{type CutlistLoadOptions} from './CutlistView';
import type {CutlistData,CutlistPiece} from './cutlistModel';
import {frontFromPick,proposeOrientation,type NameSuggestion,type NamingOrientation} from '../../lib/nameSuggestions';
import {applyProposals,dismissRows,finalName,issueTexts,proposalIssues,recalculate,rowSuggestions,SOURCE_TEXT,startProposals,withRow,type InlineProposals} from './inlineNames';
import {FULL_NAME_LIMIT} from './names';
import {discardKept,forgetReturned,goneText,isGoneNotice,lostEdits,rememberLost,unsavedLostText,withKept,withReturned,type Lost} from './lostFurniture';
import {outsideModel} from './modelControl';
import {MissingFurniture} from './PieceControlView';
import MeasuresPanel,{MeasuresNotice,useMeasures} from './MeasuresPanel';
import RecoveryNotice,{type RecoveryState} from './RecoveryNotice';
import SelectionNotice from './SelectionNotice';
import {NOTHING_PICKED,nextPicked,nodeNames,offerScopeText,othersOf,sameIds,scopeOf,scopeOffer,selectionTargets,wholeModel,type ScopeOffer} from './selectionScope';
import {copySource,copyTime,type RecoveryCopy} from './recovery';
import {chooserLists,chosenIn,furnitureToOpen,sameBranch,type ChooserList,type ChooserNode,type FurnitureChoice} from './chooserLists';
import {chosenSummary,listCovers,saveList,savedList} from './furnitureListPrefs';
import {edgeOutline,edgesByPiece} from './edgeOutline';
import {CUT_SIDES_NOTICE,projectWithCutSides,withCutSides} from './cutSides';
import {checksSummary,exportChecks,blockingWarnings,needsSavedGuide,noteNotices,viewWarnings} from './exportChecks';
import type {FixPlace} from './a4Fix';
import EdgeOutlineMark from './EdgeOutlineMark';
import EdgeMenu from './EdgeMenu';
import HardwarePanel from './HardwarePanel';
import GuideViews,{GuideObservations,ViewModeSwitch,ensureGuide,shownView} from './GuideViews';
import ShelfHolesPanel from './ShelfHolesPanel';
import {saveAssembly,savedAssembly} from './assemblyPrefs';
import MaterialLibraryPanel from './MaterialLibraryPanel';
import {paintedEdgeRef} from './materialLibraryModel';
import MaterialToolsMenu from './MaterialToolsMenu';
import PhotoMaterialPanel from './PhotoMaterialPanel';
import StaleBanner from './StaleBanner';
import {TextureContext} from '../../components/textureContext';
import {NO_TEXTURES,texturedMaterialIds,type TextureImages} from '../../lib/textures';
import {loadTextures,resetTextures,type TextureReply} from './textures';
const fetchTextures=(ids:string[])=>request<TextureReply>('material_textures',{ids});
import './tokens.css';
import './ux-shell.css';
import './muebles.css';
// 0.8.45: layout of the shell and of each section (height, columns, Planos A4 tabs, page header); loaded last.
import './ux-layout.css';
const {version}=release;

const RECOVERING='Recuperando lo que no se guardó…';
type Scan={tree:{roots:RawNode[];warnings:string[];modelName:string};guide:Guide;selected:string[];path:string;/** Los muebles de la última guía generada en este SketchUp, guardada o no. */generated?:string[]};
/** La guía que se abre: la guardada o, si no hay, la última que se generó sin guardar. */
const openGuide=(scan:Scan,available:ReadonlySet<string>)=>{const saved=scan.guide.selection.filter(id=>available.has(id));return saved.length?saved:(scan.generated||[]).filter(id=>available.has(id));};
/** 0.8.47, automatic refresh: first wait, longest wait and how many times the last reading a slow model waits (ms), and
 * the failures in a row after which the banner asks for a hand. */
const AUTO_WAIT=1200,AUTO_MAX_WAIT=15000,AUTO_COST_FACTOR=4,AUTO_TRIES=3;
const TYPING_PAUSE=3000,DRAG_PAUSE=600;
/** Someone is writing in a field of this window, or dragging (a slider, the drawing). */
function someoneIsEditing(last:number){
  const active=document.activeElement,writing=document.hasFocus()&&!!active?.matches('textarea,input:not([type=checkbox]):not([type=radio]):not([type=range])');
  return Date.now()-last<(writing?TYPING_PAUSE:DRAG_PAUSE);
}
const DEFERRED_SCAN_ACTIONS=new Set(['materials','order']);
// Stable empty list: the code plan preview is memoized on it.
const NO_UNSAVED_CODES:string[]=[];
function deferredIntent(loading:unknown){const intent=loading&&typeof loading==='object'?(loading as {intent?:unknown}).intent:undefined;return isQuickIntent(intent)&&DEFERRED_SCAN_ACTIONS.has(intent.action);}
function allIds(nodes:RawNode[]):string[]{return nodes.flatMap(n=>[n.id,...allIds(n.children)]);}

function ToolIcon({tool}:{tool:string}){
  const paths:Record<string,string>={select:'M5 3l13 9-6 1-3 6-4-16z',orbit:'M19 8a8 8 0 1 0 1 7M19 3v5h-5',dimensions:'M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4'};
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d={paths[tool]}/></svg>;
}
type Module='home'|'materials'|'furniture'|'pieces'|'hardware'|'order'|'guides';
const modules:[Module,string,string][]=[['home','Inicio','Trabajo actual y próximos pasos'],['materials','Materiales','Biblioteca visual del taller'],['furniture','Muebles','Frente, nombres y piezas para la maderera'],['pieces','Piezas','Lista de corte por material y espesor'],['hardware','Herrajes','Bisagras, correderas y lo que agregues a mano'],['order','Maderera','Placas optimizadas y TXT por placa'],['guides','Planos A4','Vistas, cotas y notas']];
function ModuleIcon({name}:{name:string}){
 const paths:Record<string,string>={home:'M3 10l9-7 9 7M5 9v12h5v-7h4v7h5V9',materials:'M4 5h13v16H4zM8 2h12v15M7 9h7M7 13h7M7 17h4',furniture:'M4 5h16v14H4zM4 12h16M12 5v14M6 19v3M18 19v3',order:'M6 3h12v19H6zM9 8h6M9 12h6M9 16h3',guides:'M5 2h10l4 4v16H5zM15 2v5h4M8 12l4-2 4 2v5l-4 2-4-2zM12 14v5M8 12l4 2 4-2',pieces:'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16',hardware:'M9 2h6v6l-2 2v12h-2V10L9 8zM11 13h2M11 17h2',paint:'M3 10l7-7 10 10-7 7zM3 10h17M8 3V1M20 14s3 3 3 5a2 2 0 0 1-4 0c0-2 1-5 1-5',component:'M3 7l8-4 8 4-8 4zM3 7v10l8 4 8-4V7M11 11v10M19 2v6M16 5h6'};
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]||paths.home}/></svg>;
}
type NoticeAction={label:string;kind:'analyze'|'generate'|'module'|'save'|'saveExport'|'workshop';module?:Module};
type Tone='success'|'warning'|'info';
// 0.8.46 (UX-04): `keep` is the primary, non destructive choice (the confirm label becomes the secondary one).
type Confirm={title:string;detail:string;confirmLabel:string;run:()=>void;keep?:{label:string;run:()=>void};/** 0.8.54: la pregunta de volver al modelo de la guía; `cancel` cambia «Seguir editando». */returned?:boolean;cancel?:string;opener?:HTMLElement|null};
type Block='save'|'export'|'paint'|'nav'|'tools';
const moduleLabel=(id:Module)=>modules.find(([value])=>value===id)![1];
const plural=(count:number,one:string,many:string)=>`${count} ${new Intl.PluralRules('es').select(count)==='one'?one:many}`;
const moduleSteps:Partial<Record<Module,string>>={materials:'Fichas de placas, cantos y herrajes.',furniture:'Frente, nombres y piezas de cada mueble.',pieces:'Lista de corte por material y espesor.',hardware:'Calculados y agregados a mano.',order:'Placas optimizadas y TXT para la maderera.',guides:'Una hoja A4 por mueble con vistas y cotas.'};
const NOTICE_TIMEOUT=20_000;
// 0.8.45 (UX-14): Pintar and Dibujar pieza announce themselves in a small toast, not in a bar above the section.
const TOOL_NOTICE_TIMEOUT=6_000;
// Rows whose name still is the SketchUp default: Planos links back to «Proponer nombres».
const genericName=/^(?:sin nombre\b|grupo(?:#|\s|$)|group(?:#|\s|$)|componente(?:#|\s|$)|component(?:#|\s|$)|pieza\s+\d+$)/i;
const NO_SELECTION='No hay muebles seleccionados en SketchUp: se tomó todo el modelo.';
const searchable=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');

export default function App(){
  const [libraryRequest,setLibraryRequest]=useState<{kind:'model'|'catalog';id:string;sequence:number}>();
  const [destination,setDestination]=useState<Module>('home'),[materialsVisited,setMaterialsVisited]=useState(false),[libraryDirty,setLibraryDirty]=useState(false),[catalogFocus,setCatalogFocus]=useState<string>(),[catalogRefresh,setCatalogRefresh]=useState(0),[paintCatalogId,setPaintCatalogId]=useState<string>(),[paintAutoStart,setPaintAutoStart]=useState(false),[showPhotoMaterial,setShowPhotoMaterial]=useState(false),[photoTarget,setPhotoTarget]=useState<PaintTarget>();
  // 0.8.43: ids que van arriba en «Elegí los muebles» (selección de SketchUp y lo elegido al analizar); fijos hasta otro análisis.
  const [pinned,setPinned]=useState<string[]>([]);
  // 0.8.49: who chose `ids`: the operator, the guide saved in the model or nobody (what the scan proposed).
  const choice=useRef<FurnitureChoice>('default');
  // 0.9.2: la selección de SketchUp en vivo; con una guía armada solo ofrece volver a generar.
  const [picked,setPicked]=useState(NOTHING_PICKED),keepScope=useCallback(()=>setPicked(old=>old.kept?old:{...old,kept:true}),[]);
  const [scopeQueued,setScopeQueued]=useState<ScopeOffer>(),[scopeRead,setScopeRead]=useState<{paths:string[]}>();
  const [pieceQuery,setPieceQuery]=useState(''),[onlySelected,setOnlySelected]=useState(false),[editingPieceId,setEditingPieceId]=useState('');
  const [highlight,setHighlight]=useState(false);
  const [tool,setTool]=useState<'select'|'orbit'|'dimensions'>('select');
  // Punto 20: rows the last save kept in the guide without renaming them in SketchUp (id → reason).
  const [nameWarnings,setNameWarnings]=useState<Record<string,string>>({});
  // 0.8.38: piezas nombradas en la instancia porque su definición no podía llevar el nombre (no es un error).
  // 0.8.50: pieces renamed in SketchUp whose new name the open guide took, with the name the saved guide had.
  const [renamedPieces,setRenamedPieces]=useState<Record<string,RenamedPiece[]>>({}),renamedNow=useRef(renamedPieces);renamedNow.current=renamedPieces;
  const [nameNotes,setNameNotes]=useState<Record<string,string>>({});
  const editSnapshot=useRef<{id:string;bases:{id:string;base:string}[];dirty:boolean;edited:boolean}|undefined>(undefined);
  const highlightSequence=useRef(0);
  // DESPIECE-01: pieces without saved code per furniture and furniture renumbered since the last save (sent as renumber:true).
  const [showCodePlan,setShowCodePlan]=useState(false),[unsavedCodes,setUnsavedCodes]=useState<Record<string,string[]>>({}),[renumbered,setRenumbered]=useState<ReadonlySet<string>>(new Set()),codePlanTrigger=useRef<HTMLButtonElement>(null);
  const [printMaterials,setPrintMaterials]=useState(false);
  // 0.8.70: la hoja de armado se pide una vez y queda en este equipo.
  const [printAssembly,setPrintAssembly]=useState(savedAssembly);
  // 0.8.43: «Proponer nombres» completa las filas de la tabla (sin diálogo); «Marcar frente» se toca en el visor de Muebles.
  const [proposals,setProposals]=useState<InlineProposals>(),[onlyProposals,setOnlyProposals]=useState(false),proposalOrigin=useRef<{id:string;value?:string}|undefined>(undefined);
  const [markingFront,setMarkingFront]=useState<''|'front'|'back'>(''),[frontError,setFrontError]=useState('');
  // 0.8.45: Planos A4 opens on the printed sheet (UX-13); «Elegí los muebles» folds into a drawer in narrow windows (DIS-14).
  const [planosTab,setPlanosTab]=useState<'sheet'|'adjust'>('sheet'),[sheetProblem,setSheetProblem]=useState(false),[chooserOpen,setChooserOpen]=useState(false),chooserToggle=useRef<HTMLButtonElement>(null);
  const [toolNotice,setToolNotice]=useState('');
  // 0.8.43: cantos de cada pieza (lista de corte de Ruby), leídos una vez por guía generada o guardada.
  const [edgePieces,setEdgePieces]=useState<ReadonlyMap<string,CutlistPiece>>(),edgesFor=useRef(''),[edgesError,setEdgesError]=useState(''),[edgesRetry,setEdgesRetry]=useState(0);
  // 0.8.62: menú de cantos abierto desde una fila; `id` es la pieza elegida de la fila, para «Solo esta pieza».
  const [edgeMenu,setEdgeMenu]=useState<{row:string;id:string;trigger:HTMLButtonElement}>();
  // 0.8.50: pieza para mostrar en Piezas al llegar desde Maderera («Girar la veta en Piezas»).
  const [pieceTarget,setPieceTarget]=useState<{pieceId:string;sequence:number}>();
  const [optimizationTarget,setOptimizationTarget]=useState<{catalogId:string;thicknessMm:number;sequence:number}>();
  const workshopTrigger=useRef<HTMLButtonElement>(null),proposeButton=useRef<HTMLButtonElement>(null);
  const [showWorkshop,setShowWorkshop]=useState(false),[workshopTab,setWorkshopTab]=useState<'catalog'|'order'>('catalog'),[workshopDirty,setWorkshopDirty]=useState(false);
  // El modelo activo es otro: lo marca el aviso de SketchUp.
  const otherModel=useRef(false),modelTurn=useRef(0);
  // 0.8.53: muebles de la guía que ya no están en el modelo (vuelven con Deshacer) y los que la persona dejó afuera del aviso.
  // Las dos cosas valen para este modelo mientras la ventana siga abierta.
  const lost=useRef<Lost>(new Map()),[leftOut,setLeftOut]=useState<string[]>([]);
  const materialTrigger=useRef<HTMLButtonElement>(null);
  const [showMaterials,setShowMaterials]=useState(false);
  const [showPaint,setShowPaint]=useState(false),[paintPieceId,setPaintPieceId]=useState<string>();
  const paintTrigger=useRef<HTMLButtonElement>(null),smartPaintTrigger=useRef<HTMLButtonElement>(null);
  const [showSmartPaint,setShowSmartPaint]=useState(false),[compactPaint,setCompactPaint]=useState(false),[quickIntent,setQuickIntent]=useState<QuickIntent>();
  const uiReady=useRef(false),lastQuick=useRef(0),quickHandler=useRef<(intent:QuickIntent)=>void>(()=>{});
  const [contextChanged,setContextChanged]=useState(false),[modelAnalysisStale,setModelAnalysisStale]=useState(false),[scanDeferred,setScanDeferred]=useState(false),[intentRead,setIntentRead]=useState(false),[modelReads,setModelReads]=useState(0),[readFailed,setReadFailed]=useState(false),[windowFolded,setWindowFoldedState]=useState(false);
  const restoreSmartFocus=useRef(false);
  useEffect(()=>{if(showSmartPaint)restoreSmartFocus.current=true;else if(restoreSmartFocus.current){restoreSmartFocus.current=false;smartPaintTrigger.current?.focus();}},[showSmartPaint]);
  // Punto 22: what the operator typed; names only use a complete obra (two letters).
  const [workCodeInput,setWorkCodeInput]=useState(''),workCode=effectiveWorkCode(workCodeInput),workCodeNow=useRef(workCode),workCodeTyped=useRef(false),[saveSkp,setSaveSkp]=useState(true),[syncNames,setSyncNames]=useState(true);
  workCodeNow.current=workCode;
  const [scan,setScan]=useState<Scan>();
  // 0.8.54: el modelo abierto es otra vez el archivo de la guía (Windows lo entrega como otro objeto). 0 = no.
  const [guideReturned,setGuideReturned]=useState(0);
  const heldScan=useRef<Scan|undefined>(undefined),currentScan=useRef<Scan|undefined>(undefined);currentScan.current=scan;
  const [ids,setIds]=useState<string[]>([]);
  const [project,setProject]=useState<Project>();
  // 0.8.40 El plano con la textura real: each generation of the guides (a new project id) reads the texture images of
  // its materials again; until they arrive (or if they never do) the faces keep their flat color.
  const [textures,setTextures]=useState<TextureImages>(NO_TEXTURES),texturesFor=useRef<string|undefined>(undefined);
  useEffect(()=>{
    if(!project||texturesFor.current===project.id)return;
    texturesFor.current=project.id;resetTextures();
    const ids=texturedMaterialIds(project),id=project.id;
    if(!ids.length){setTextures(NO_TEXTURES);return;}
    void loadTextures(ids,fetchTextures).then(map=>{if(texturesFor.current===id)setTextures(map);},()=>undefined);
  },[project]);
  const [orphans,setOrphans]=useState<Record<string,Note[]>>({});
  const [revision,setRevision]=useState(0),[fingerprint,setFingerprint]=useState('');
  const [furnitureId,setFurnitureId]=useState(''),[pieceId,setPieceId]=useState(''),[noteId,setNoteId]=useState('');
  const [picking,setPicking]=useState<string>();
  const [busy,setBusy]=useState(''),[error,setErrorText]=useState(''),[errorAction,setErrorAction]=useState<NoticeAction>(),[message,setMessageText]=useState(''),[messageAction,setMessageAction]=useState<NoticeAction>(),[messageTone,setMessageTone]=useState<Tone>('success'),[exportedNotice,setExportedNotice]=useState<{text:string;file:ExportedFile}>(),[noticeHold,setNoticeHold]=useState(false),[elapsed,setElapsed]=useState(0),[lastNotice,setLastNotice]=useState<{text:string;tone:Tone|'error';time:string}>();
  const remember=useCallback((text:string,tone:Tone|'error')=>{if(text)setLastNotice({text,tone,time:new Date().toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})});},[]);
  const setError=useCallback((text:string,action?:NoticeAction)=>{setErrorText(text);setErrorAction(action);remember(text,'error');},[remember]),setMessage=useCallback((text:string,action?:NoticeAction,tone:Tone='success')=>{setMessageText(text);setMessageAction(action);setMessageTone(tone);remember(text,tone);if(!text)setNoticeHold(false);},[remember]);
  const showToolNotice=useCallback((text:string)=>{setToolNotice(text);remember(text,'info');},[remember]);
  useEffect(()=>{if(!toolNotice)return;const timer=setTimeout(()=>setToolNotice(''),TOOL_NOTICE_TIMEOUT);return()=>clearTimeout(timer);},[toolNotice]);
  const [pendingConfirm,setPendingConfirm]=useState<Confirm>();const confirmCancel=useRef<HTMLButtonElement>(null),confirmKeep=useRef<HTMLButtonElement>(null),shortcutHandler=useRef<(event:KeyboardEvent)=>void>(()=>{}),focusAfterBusy=useRef<HTMLElement|null>(null);
  useEffect(()=>{if(!message||messageAction||noticeHold||messageTone==='warning')return;const timer=setTimeout(()=>setMessage(''),NOTICE_TIMEOUT);return()=>clearTimeout(timer);},[message,messageAction,messageTone,noticeHold,setMessage]);
  useEffect(()=>{if(!busy)return;const start=Date.now(),timer=setInterval(()=>setElapsed(Math.floor((Date.now()-start)/1000)),1000);return()=>{clearInterval(timer);setElapsed(0);};},[busy]);
  // A confirmation with a safe primary choice (UX-04: keep the edits) starts on it; a discard-only one on «Seguir editando».
  useEffect(()=>{if(pendingConfirm)(pendingConfirm.keep?confirmKeep:confirmCancel).current?.focus();},[pendingConfirm]);
  useEffect(()=>{const target=focusAfterBusy.current;if(busy||!target)return;focusAfterBusy.current=null;requestAnimationFrame(()=>{const active=document.activeElement;if(target.isConnected&&!(target as HTMLButtonElement).disabled&&target.getClientRects().length>0&&(!active||active===document.body))target.focus();});},[busy]);
  useEffect(()=>{const key=(event:KeyboardEvent)=>shortcutHandler.current(event);document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[]);
  const [dirty,setDirty]=useState(false),[diagnostic,setDiagnostic]=useState('');
  const [filePending,setFilePending]=useState(false);
  // 0.8.69: lo que volvió (o puede volver) de la copia de esta computadora, y la hora de la última copia.
  const [recovery,setRecovery]=useState<RecoveryState>(),[copiedAt,setCopiedAt]=useState(''),copySent=useRef(''),copyTurn=useRef(0),copyWarned=useRef(false),copyDue=useRef(0),recoveryAsked=useRef('');
  // 0.8.42 (FUN-13): herrajes agregados a mano desde el último guardado. Vive acá (no en Herrajes) para que el aviso y el
  // punto del riel sigan al volver al módulo, y solo por herrajes: otros cambios de la guía no lo prenden.
  const [hardwareEdited,setHardwareEdited]=useState(false);
  useEffect(()=>{if(!dirty)setHardwareEdited(false);},[dirty]);
  // 0.8.42 (FUN-01/02): Piezas, Herrajes, el CSV, el paquete de obra y la maderera nombran las piezas con la guía que
  // muestra la ventana (lo editado sin guardar incluido), la misma que imprime el PDF A4: módulos deducidos como al
  // exportar (autoModules) y las mismas ediciones que se mandan al guardar; Ruby la valida igual. Piezas y Herrajes
  // vuelven a leer cuando cambian nombres o códigos, al guardar la guía o al generar de nuevo, no con cada tecla.
  const windowFurniture=useMemo(()=>project?autoModules(project.furniture,workCode):undefined,[project,workCode]);
  const windowGuideNow=useRef<()=>GuideFurniture[]|undefined>(()=>undefined);
  windowGuideNow.current=()=>{
    if(!project||!windowFurniture)return undefined;
    for(const f of windowFurniture){const issues=[...guideIssues(f),...namingIssues(f)];if(issues.length)throw new Error(`${f.name.trim()||'Mueble sin nombre'}: ${issues.join(' ')} Corregilo en Muebles.`);}
    return editsFor({...project,furniture:windowFurniture},{},renumbered);
  };
  const windowGuide=useCallback(()=>windowGuideNow.current(),[]);
  const namesKey=useMemo(()=>JSON.stringify([fingerprint,revision,windowFurniture?.map(f=>[f.id,f.name,f.naming?.moduleCode||'',f.pieces.map(p=>[p.id,p.name,p.code])])]),[fingerprint,revision,windowFurniture]);
  // 0.8.46 (FUN-10): Ruby reusa la última lectura mientras el modelo no cambie; «Actualizar desde el modelo» manda `fresh`.
  const freshRead=useRef(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- namesKey es la dependencia: la guía se lee al pedir.
  const loadCutlist=useCallback((options?:CutlistLoadOptions)=>new Promise<GuideFurniture[]|undefined>(resolve=>resolve(windowGuide())).then(furniture=>{const fresh=options?.fresh||freshRead.current;freshRead.current=false;return request<CutlistData>('cutlist',{...(furniture?{furniture}:{}),...(fresh?{fresh:true}:{})});}),[namesKey,windowGuide,modelReads]);
  const saveObra=useCallback((json:string,modelName:string)=>new Promise<GuideFurniture[]|undefined>(resolve=>resolve(windowGuide())).then(furniture=>request<{path?:string;cancelled?:boolean}>('obra_json',{json,modelName,...(furniture?{furniture}:{})})),[windowGuide]);
  useEffect(()=>{if(!dirty)setPendingConfirm(undefined);},[dirty]);
  // 0.8.43: cantos por pieza para la tabla de Muebles. Una lectura por guía generada o guardada (huella, revisión y muebles),
  // no por tecla: los cantos salen del modelo pintado, no de los nombres. Si la lectura falla, la tabla dice por qué y deja reintentar.
  const edgesKey=project?JSON.stringify([fingerprint,revision,modelReads,project.furniture.map(f=>f.id)]):'';
  // 0.8.48: otra guía (o ninguna) olvida la lectura anterior ANTES de pedir la nueva. Antes se borraba después y, si se
  // volvía a generar el mismo mueble sin cambios, la clave era la misma: no se pedía otra vez y la tabla quedaba sin cantos.
  useEffect(()=>{edgesFor.current='';setEdgePieces(undefined);setEdgesError('');},[edgesKey]);
  useEffect(()=>{
    // Crear o vincular una ficha en Materiales cambia qué se toma como canto: al volver a Muebles se lee otra vez.
    if(destination==='materials')edgesFor.current='';
    // 0.8.58: Planos A4 también la usa, por el orden de Largo y Ancho de las piezas con veta (cutSides).
    if((destination!=='furniture'&&destination!=='guides')||!edgesKey||contextChanged||edgesFor.current===edgesKey)return;
    const key=edgesKey;edgesFor.current=key;setEdgesError('');
    void request<CutlistData>('cutlist',{}).then(data=>{if(edgesFor.current!==key)return;if(!Array.isArray(data?.pieces))throw new Error('SketchUp no devolvió la lista de piezas.');setEdgePieces(edgesByPiece(data.pieces));})
      .catch(value=>{if(edgesFor.current===key){edgesFor.current='';setEdgePieces(undefined);setEdgesError(value instanceof Error?value.message:String(value));}});
  },[destination,edgesKey,contextChanged,edgesRetry]);
  useEffect(()=>{
    if(!markingFront)return;
    function cancel(event:KeyboardEvent){if(event.key==='Escape'&&!event.defaultPrevented){setMarkingFront('');setFrontError('');}}
    document.addEventListener('keydown',cancel);return()=>document.removeEventListener('keydown',cancel);
  },[markingFront]);
  const [lastView,setView]=useState<View>('front');
  const [draftHidden,setDraftHidden]=useState<string[]|null>(null),[hideMode,setHideMode]=useState(false);
  const [previewReferences,setPreviewReferences]=useState<OrderReferences>(),[previewPending,setPreviewPending]=useState<string[]>(),[previewReferenceError,setPreviewReferenceError]=useState('');
  const noteInput=useRef<HTMLTextAreaElement>(null);
  const partsScroll=useRef<HTMLDivElement>(null);
  const furniture=project?.furniture.find(f=>f.id===furnitureId)||project?.furniture[0];
  // 0.8.47: one selector of views. The drawing shows what the A4 prints; with both, the last one asked for.
  const view=shownView(furniture,lastView,draftHidden!==null);
  const previewFurniture=useMemo(()=>furniture&&draftHidden!==null?{...furniture,presentation:{...furniture.presentation,guide:{...ensureGuide(furniture).presentation!.guide!,hiddenPieceIds:draftHidden}}}:furniture,[furniture,draftHidden]);
  useEffect(()=>{setDraftHidden(null);setHideMode(false);},[furniture?.id]);
  const sheetPreviewProject=useMemo(()=>project&&furniture?{...project,furniture:[withCutSides(furniture,edgePieces)]}:undefined,[project,furniture,edgePieces]);
  useEffect(()=>{let current=true;setPreviewReferences(undefined);setPreviewPending(undefined);setPreviewReferenceError('');if(!printMaterials||destination!=='guides')return;void request<PartialReferences>('order_references_partial').then(result=>{if(current){setPreviewReferences(result.references);setPreviewPending(result.pending);}}).catch(value=>{if(current)setPreviewReferenceError(value instanceof Error?value.message:String(value));});return()=>{current=false;};},[printMaterials,destination,revision,fingerprint]);
  const orphanNotes=furniture?orphans[furniture.id]||[]:[];
  const note=furniture?[...furniture.notes,...orphanNotes].find(n=>n.id===noteId):undefined;
  const piece=furniture?.pieces.find(p=>p.id===pieceId)||furniture?.pieces[0];
  const rows=useMemo(()=>furniture?pieceRows(withCutSides(furniture,edgePieces)):[],[furniture,edgePieces]);
  const selectedRow=rows.find(row=>row.memberIds.includes(piece?.id||''));
  const codes=useMemo(()=>furniture?pieceCodeMap(furniture):new Map<string,string>(),[furniture]);
  const repeated=useMemo(()=>furniture?identicalGroups(furniture).filter(group=>group.length>1).length:0,[furniture]);
  const pieceIndex=rows.findIndex(row=>row.id===selectedRow?.id);
  // 0.8.43: propuestas abiertas del mueble a la vista. El frente es el guardado o el propuesto (proposeOrientation).
  const activeProposals=proposals&&furniture&&proposals.furnitureId===furniture.id?proposals:undefined;
  const proposing=!!activeProposals,includeNamed=!!activeProposals?.includeNamed,dismissed=activeProposals?.dismissed;
  const orientation=useMemo(()=>proposing&&furniture?proposeOrientation(furniture):undefined,[proposing,furniture]);
  const suggestions=useMemo(()=>furniture&&orientation&&dismissed?rowSuggestions(furniture,orientation.orientation,{includeNamed,dismissed}):[],[furniture,orientation,includeNamed,dismissed]);
  const suggestionFor=useMemo(()=>new Map(suggestions.map(s=>[s.ids[0],s])),[suggestions]);
  const chosen=activeProposals?.chosen||{},moduleCode=furniture?.naming?.moduleCode||moduleFromName(furniture?.name||'');
  const prefixNote=!workCode?' (sin prefijo de obra)':!moduleCode?' (falta el módulo del mueble)':'';
  const issues=proposalIssues(chosen,suggestions,workCode,moduleCode),issueList=issueTexts(issues);
  // 0.8.48: materiales pintados en algún canto de este mueble que no son de tipo canto (una línea arriba de la tabla).
  const untypedEdges=useMemo(()=>edgePieces?[...new Set(rows.flatMap(p=>edgeOutline(listedMeasures(p),edgePieces.get(p.id)).untyped))].sort((a,b)=>a.localeCompare(b,'es')):[],[edgePieces,rows]);
  const visiblePieces=rows.filter(p=>(!onlySelected||p.memberIds.includes(piece?.id||''))&&(!onlyProposals||!proposing||suggestionFor.has(p.id))&&(p.memberIds.includes(editingPieceId)||searchable(`${p.code} ${p.name} ${furniture?.naming?.bases.find(b=>b.id===p.id)?.base||''} ${chosen[p.id]??''}`).includes(searchable(pieceQuery.trim()))))||[];
  // Muebles names pieces and Planos draws them: each module only builds what it shows. The Planos viewer is the A4 itself.
  const planos=destination==='guides';
  // 0.8.60: «Actualizar desde el modelo» lives here; it is also in sight when it is the next step (another active model, a
  // reading that failed, an error that asks for it). The focus stays on «Opciones», which is what remains on screen.
  const updateFromOptions=()=>{setOptionsOpen(false);optionsButton.current?.focus();void analyze();};
  // 0.8.58: los códigos que imprime la hoja (piezas iguales llevan el de la primera): el panel de estantes nombra igual que el plano.
  const printedCodes=useMemo(()=>planos&&furniture?printedGroups(furniture,printMaterials?previewReferences:undefined,printMaterials?previewPending:undefined).codes:undefined,[planos,furniture,printMaterials,previewReferences,previewPending]);
  // UX-13: placing a note's arrow or previewing hidden pieces happens on the viewer of «Ajustar vistas».
  useEffect(()=>{if(picking||draftHidden!==null)setPlanosTab('adjust');},[picking,draftHidden]);
  // «Ir a corregir» of the sheet: the control is in «Ajustar vistas»; the tab must be shown before it gets the focus.
  const revealAdjust=useCallback(()=>flushSync(()=>setPlanosTab('adjust')),[]);
  // DIS-14 y 0.9.3: con guía, la lista de muebles es un desplegable. En una ventana ancha es una columna que queda como se dejó;
  // en una angosta va encima del trabajo y se cierra al elegir, con Escape o con un clic afuera.
  const guideList=destination==='furniture'&&!!project,openList=useRef(false),listToggle=useRef<HTMLButtonElement>(null),[startList,setStartList]=useState(()=>savedList('start'));
  const listed=chosenSummary(scan?nodeNames(scan.tree.roots,ids):[]);
  const leaveList=()=>setChooserOpen(open=>open&&!listCovers());
  useEffect(()=>{
    if(!guideList){setChooserOpen(false);return;}
    let covers=listCovers();setChooserOpen(openList.current||(savedList('guide')&&!covers));openList.current=false;
    const resized=()=>{if(covers===listCovers())return;covers=!covers;setChooserOpen(savedList('guide')&&!covers);};
    window.addEventListener('resize',resized);return()=>window.removeEventListener('resize',resized);
  },[guideList]);
  useEffect(()=>{if(!chooserOpen)return;const outside=(event:PointerEvent)=>{const target=event.target as Element|null;if(listCovers()&&!target?.closest?.('#furniture-chooser,.chooser-toggle,.help-popover'))setChooserOpen(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[chooserOpen]);
  function planosTabKeys(event:ReactKeyboardEvent<HTMLButtonElement>){
    const next=event.key==='ArrowRight'||event.key==='ArrowLeft'?(planosTab==='sheet'?'adjust':'sheet'):event.key==='Home'?'sheet':event.key==='End'?'adjust':undefined;
    if(!next)return;event.preventDefault();setPlanosTab(next);document.getElementById(`planos-tab-${next}`)?.focus();
  }
  function toggleChooser(open=!chooserOpen){
    setChooserOpen(open);if(!listCovers())saveList('guide',open);
    if(open)requestAnimationFrame(()=>document.querySelector<HTMLElement>('#furniture-chooser .furniture-tabs .active:not(:disabled),#furniture-chooser input:not(:disabled)')?.focus());else chooserToggle.current?.focus();
  }
  function toggleStartList(open=!startList){setStartList(open);saveList('start',open);if(!open)listToggle.current?.focus();}
  // FUN-07: lo elegido por pieza y las fichas para el bloque «Herrajes» de la hoja (sin leerlo, salen por el nombre).
  const readHardware=useA4Hardware(planos),a4Hardware=useMemo(()=>printAssembly?{...readHardware,assembly:true}:readHardware,[readHardware,printAssembly]);
  const scene=useMemo(()=>planos&&previewFurniture?a4ViewerScene(withCutSides(previewFurniture,edgePieces),view,printMaterials?previewReferences:undefined,printMaterials?previewPending:undefined,a4Hardware):undefined,[planos,previewFurniture,view,printMaterials,previewReferences,previewPending,a4Hardware,edgePieces]);
  // Muebles only locates pieces: an interactive 3D viewer (PieceViewer) facing the front, no cotas or notes; only the selected piece shows its ID.
  const warnings=useMemo(()=>!furniture?[]:scene?[...(planosTab==='sheet'?[]:viewWarnings(scene.warnings,layoutWarnings(a4Furniture(furniture))).filter(text=>!sheetProblem||!blockingWarnings(scene.warnings).includes(text.replace(/^(?:Exterior|Interior): /,'')))),...guideIssues(furniture),...namingIssues(furniture),...guideNotices(orphans[furniture.id]||[])]:namingIssues(furniture),[furniture,scene,orphans,planosTab,sheetProblem]);
  // Without a proposal, a piece whose SketchUp instance has no name of its own still counts as unnamed.
  const generic=(name:string)=>!name.trim()||genericName.test(name.trim());
  const moduleInvalid=!!furniture?.naming?.moduleCode&&!/^M\d{1,3}$/.test(furniture.naming.moduleCode);
  const renamedCount=Object.values(renamedPieces).reduce((sum,list)=>sum+list.length,0);
  const renamedList=project?project.furniture.flatMap(f=>(renamedPieces[f.id]||[]).map(piece=>`«${piece.base}» → «${f.naming?.bases.find(b=>b.id===piece.id)?.base??f.pieces.find(p=>p.id===piece.id)?.name??''}»`)):[];
  const unnamed=rows.filter(row=>generic(furniture?.naming?.bases.find(b=>b.id===row.id)?.base??row.name)||(!furniture?.naming?.reviews?.some(r=>row.memberIds.includes(r.id))&&row.memberIds.every(id=>generic(furniture?.pieces.find(p=>p.id===id)?.metadata?.originalName??'x')))).length;
  const [warningAnnouncement,setWarningAnnouncement]=useState('');
  useEffect(()=>{const timer=setTimeout(()=>setWarningAnnouncement(warnings.length?plural(warnings.length,'advertencia en la hoja','advertencias en la hoja'):''),600);return()=>clearTimeout(timer);},[warnings.length]);
  const chooser=useMemo(()=>chooserLists(scan?.tree.roots||[],pinned),[scan,pinned]),restChosen=chosenIn(chooser.rest,ids);
  // Piece counts of the analyzed tree: a group of the rest keeps its full count although a child is listed above.
  const pieceCounts=useMemo(()=>{const counts=new Map<string,number>();(function visit(nodes:readonly RawNode[]){for(const node of nodes){counts.set(node.id,countPieces(node));visit(node.children);}})(scan?.tree.roots||[]);return counts;},[scan]);
  // 0.8.53: lo que el modelo tiene y la guía no, y todo lo que hace falta para contar las piezas en Maderera.
  const modelRoots=(scan||heldScan.current)?.tree.roots;
  const controlModel=useMemo(()=>({roots:modelRoots||[],furniture:(windowFurniture||[]).map(f=>({id:f.id,name:f.groupName??f.name,pieces:f.pieces}))}),[modelRoots,windowFurniture]);
  const missingFurniture=useMemo(()=>outsideModel(controlModel.roots,new Set(controlModel.furniture.flatMap(f=>f.pieces.map(p=>p.id))),new Set(controlModel.furniture.map(f=>f.id))).filter(node=>node.kind!=='inside'&&!leftOut.some(id=>node.id===id||node.id.startsWith(id+'/'))),[controlModel,leftOut]);
  // 0.8.69: lo recordado en esta computadora va por archivo: el GUID del modelo cambia cada vez que se guarda.
  const modelKey=scan?.path?scan.path.toLowerCase():modelGuidOf(project);
  scopeFold(modelKey);
  // 0.8.68: lo dibujado contra los límites del taller, en Muebles y antes de cortar en Maderera.
  const measuring=destination==='furniture'||destination==='order',measures=useMeasures(project?.furniture,modelKey,measuring,useHardwareChoices(measuring,project?`${fingerprint}|${modelReads}`:''),`modelo-${modelTurn.current}`);
  const furnitureNode=project?.importedDocument?.furniture.find(root=>root.id===furniture?.id)?.metadata,longFurniture=longNameNote(furnitureNode?.originalName||furnitureNode?.definitionName,furniture?.name||'');
  const selectionChanged=!!project&&JSON.stringify([...ids].sort())!==JSON.stringify(project.furniture.map(f=>f.id).sort());
  // Con la guía guardada y todavía sin generar también se ofrece: es lo que se va a abrir.
  const scopeIds=useMemo(()=>project?project.furniture.map(f=>f.id):scan&&ids.length&&ids.every(id=>scan.guide.selection.includes(id)||scan.generated?.includes(id))?ids:[],[project,scan,ids]);
  const offer=useMemo(()=>scan&&!selectionChanged?scopeOffer(picked,scan.tree.roots,scopeIds):undefined,[scan,selectionChanged,picked,scopeIds]);
  const pickedCount=useMemo(()=>scan?selectionTargets(picked.paths,scan.tree.roots).ids.length:0,[scan,picked]);
  const offerShown=offer&&!contextChanged&&!recovery&&!pendingConfirm&&destination!=='materials'?offer:undefined;
  useEffect(()=>{if(noteId&&!picking)noteInput.current?.focus();},[noteId,picking]);
  useEffect(()=>{
    if(!picking)return;
    function cancel(event:KeyboardEvent){if(event.key==='Escape'&&!event.defaultPrevented)setPicking(undefined);}
    document.addEventListener('keydown',cancel);return()=>document.removeEventListener('keydown',cancel);
  },[picking]);

  // `quiet`: an automatic refresh leaves the notice on screen alone and does not report its own failure.
  async function run(label:string,operation:()=>Promise<void>,quiet=false){
    const active=document.activeElement;if(!focusAfterBusy.current&&active instanceof HTMLElement&&active!==document.body)focusAfterBusy.current=active;
    setBusy(label);if(!quiet){setError('');setMessage('');}
    try{await operation();return true;}catch(error){if(!quiet){const text=error instanceof Error?error.message:String(error);setError(text,noticeActionFor(text,label));}return false;}
    finally{setBusy('');}
  }
  // Edits by the operator since the last analysis or generation: discarding them always asks, refreshing keeps them.
  const userEdited=useRef(false);
  // 0.8.47: piece names as they were read, before any edit (keepWindowEdits tells an edited name from an old one).
  const namesRead=useRef<ReadNames>({});
  // What is on screen when an answer arrives: an edit made while the model was being read is kept too.
  const onScreen=useRef({project,orphans});onScreen.current={project,orphans};
  function markDirty(){userEdited.current=true;if(dirty)return;setDirty(true);void request('dirty',{value:true}).catch(()=>{});}
  function changeFurniture(change:(f:Furniture)=>Furniture){
    setProject(previous=>previous?{...previous,furniture:previous.furniture.map(f=>f.id===furniture?.id?change(f):f)}:previous);markDirty();
  }
  // Automatic refresh (0.8.47): `autoFailed` shows the banner, `autoPaused` stops trying until the model changes again.
  const [autoFailed,setAutoFailed]=useState(false),[autoPaused,setAutoPaused]=useState(false),autoTries=useRef(0),autoCost=useRef(0),lastActivity=useRef(0);
  const autoFailedNow=useRef(false);autoFailedNow.current=autoFailed;
  const refreshed=useCallback(()=>{autoTries.current=0;setAutoFailed(false);setAutoPaused(false);},[]);
  const idsNow=useRef(ids);idsNow.current=ids;
  const acceptScan=useCallback((result:Scan,mode?:'all'|'selected')=>{
    heldScan.current=undefined;editSnapshot.current=undefined;userEdited.current=false;setNameWarnings({});setContextChanged(false);setGuideReturned(0);setModelAnalysisStale(false);refreshed();if(otherModel.current){otherModel.current=false;modelTurn.current++;setRecovery(undefined);lost.current.clear();setLeftOut([]);}// The obra typed for this model survives the automatic re-analysis; another model brings its own.
    const keepCode=workCodeTyped.current&&currentScan.current?.path===result.path;workCodeTyped.current=keepCode;if(!keepCode)setWorkCodeInput(result.guide.workCode||'');setPieceQuery('');setOnlySelected(false);setEditingPieceId('');setScan(result);setProject(undefined);setOrphans({});setRenumbered(new Set());setRenamedPieces({});setDirty(false);setPicking(undefined);
    const available=new Set(allIds(result.tree.roots));
    const stored=openGuide(result,available);
    forgetReturned(lost.current,available);if(!mode)rememberLost(lost.current,result.guide.selection,available,{orphans:{},edited:false,names:{},renumbered:new Set()},[]);
    // 0.9.2: lo seleccionado en SketchUp y, sin nada seleccionado, todo el modelo. Una guía guardada se abre como está.
    const all=wholeModel(result.tree.roots),scope=scopeOf(result.selected,result.tree.roots,mode?idsNow.current:[]);
    const chosenIds=mode==='all'?all:!mode&&stored.length?stored:scope;
    const byHand=selectionTargets(result.selected,result.tree.roots).ids.length>0;
    if(mode||!stored.length)setLeftOut(old=>mode==='all'?[]:byHand?othersOf(result.tree.roots,chosenIds):old);
    // Recién entra quien abre la ventana u otro archivo; una lectura más del mismo, no.
    const entered=!mode&&currentScan.current?.path!==result.path?all:undefined;
    setPicked(old=>({...nextPicked(old,result.selected,entered),...(mode?{kept:true}:{})}));
    choice.current=mode?'hand':stored.length?'guide':'default';
    setIds(chosenIds);setPinned([...new Set([...selectionTargets(result.selected,result.tree.roots).ids,...chosenIds])]);setProposals(undefined);setMarkingFront('');
    setRevision(result.guide.revision);
    setFilePending(!result.path&&result.guide.revision>0);
    if(mode==='selected'&&!byHand)setMessage(NO_SELECTION,undefined,'warning');
  },[setMessage,refreshed]);
  function askDiscard(title:string,confirmLabel:string,run:()=>void){const count=project?.furniture.length||0;setPendingConfirm({title,confirmLabel,run,opener:document.activeElement as HTMLElement|null,detail:`Se pierden los nombres, notas, ajustes de vista y herrajes agregados que no guardaste${count?` en ${count} ${count===1?'mueble':'muebles'}`:''}. La guía guardada en el modelo no cambia.`});}
  function closeConfirm(confirmed:boolean|'keep'){const current=pendingConfirm;setPendingConfirm(undefined);if(!current)return;const opener=current.opener,heading=document.querySelector<HTMLElement>('.ux-module-heading'),target=opener&&opener.isConnected&&opener!==document.body&&!opener.closest('.ux-confirm')?opener:heading;if(confirmed){focusAfterBusy.current=target;if(confirmed==='keep'&&current.keep)current.keep.run();else current.run();}
    // Without a usable opener focus lands on the module heading, never on body; a disabled opener waits for the busy effect.
    requestAnimationFrame(()=>{const active=document.activeElement;if(active&&active!==document.body)return;target?.focus();if(document.activeElement===target){if(focusAfterBusy.current===target)focusAfterBusy.current=null;}else if(!confirmed)heading?.focus();});}
  // 0.8.46 (UX-04): with guides open, the edits can be kept when the model is read again. That is the primary choice;
  // discarding them is the secondary one. Without guides there is nothing to keep: only the discard confirmation.
  const guideFile=()=>(heldScan.current?.path||currentScan.current?.path||'').split(/[\\/]/).pop()||'';
  function askUpdate(mode?:'all'|'selected'){
    const count=project?.furniture.length||0;
    if(contextChanged){
      const file=guideFile();
      setPendingConfirm({title:file?`Volviste a «${file}»`:'Volviste al modelo de la guía',returned:true,cancel:'Decidir después',confirmLabel:'Descartar y actualizar',run:()=>void analyze(mode,true),keep:{label:'Seguir con mis cambios',run:()=>void updateKeepingNow.current(mode)},opener:document.activeElement as HTMLElement|null,
        detail:`Lo que no guardaste de la guía${count?` en ${plural(count,'mueble','muebles')}`:''} sigue en esta ventana. Al seguir se aplica sobre este archivo y falta guardarlo. Descartar lee solo lo que tiene el archivo.`});
      return;
    }
    setPendingConfirm({title:'Tenés cambios sin guardar',confirmLabel:'Descartar y actualizar',run:()=>void analyze(mode,true),keep:{label:'Actualizar y conservar cambios',run:()=>void updateKeepingNow.current(mode)},opener:document.activeElement as HTMLElement|null,
      detail:`Al actualizar desde el modelo se conservan los nombres, códigos, notas, frentes marcados y piezas ocultas que editaste${count?` en ${plural(count,'mueble','muebles')}`:''}. Las piezas nuevas entran con el próximo código libre y las que ya no están salen de la guía. Descartar los pierde; la guía guardada en el modelo no cambia.`});
  }
  async function analyze(mode?:'all'|'selected',confirmed=false){
    // Another active model: IDs belong to each model, so the edits cannot be kept, only discarded.
    // 0.8.54: unless it is the file of the guide, opened again.
    const own=!contextChanged||!!guideReturned;
    if((userEdited.current||(contextChanged&&own&&filePending))&&!confirmed){if(project&&own)askUpdate(mode);else askDiscard('Descartar cambios y actualizar desde el modelo','Descartar y actualizar',()=>void analyze(mode,true));return;}
    // 0.8.50: with guides open and nothing edited there is nothing to ask and nothing to close: they are read again in place.
    // Discarding (`confirmed`) reads them again without the edits; if that fails, the edits are still there.
    if(project&&own){const edited=userEdited.current,before=new Map(lost.current);userEdited.current=false;discardKept(lost.current);if(await updateKeepingNow.current(mode,false,true))setHardwareEdited(false);else{userEdited.current=edited;lost.current=before;}return;}
    await run('Analizando modelo…',async()=>{
      await ensureRuntime();
      acceptScan(await request<Scan>('scan'),mode);
    });
  }
  // The analysis refreshes itself when the model changes (painting, native edits), like OpenCutList's
  // cutlist: no «Reanalizar» click. Guides that were open are generated again with the same pieces.
  // 0.8.47: with edits made by the operator it refreshes too, keeping them (updateKeeping). The banner is only left for
  // a refresh that failed AUTO_TRIES times in a row; a new change in the model tries again.
  // A freshly generated guide that nobody touched counts as unsaved but not edited: «Volver a analizar» or
  // «Generar guías» never ask to discard it (UX-01): only operator edits are lost.
  // Every change in the model arrives here. After a failure it earns a single attempt, with the banner still up: a model
  // that cannot be read is not read three times after each stroke.
  const analysisChanged=useCallback((stale:boolean)=>{
    // 0.8.51: after a change (or an undo) in SketchUp, «Guía guardada…» no longer describes the open model.
    if(stale)setMessageText(previous=>previous.startsWith('Guía guardada')?'':previous);
    if(!stale)refreshed();else{autoTries.current=autoFailedNow.current?AUTO_TRIES-1:0;setAutoPaused(false);}
    setModelAnalysisStale(stale);
  },[refreshed]);
  const guideGone=useRef(false),movedTold=useRef(new Set<string>());
  const autoRefresh=useRef<()=>Promise<void>>(async()=>{});
  autoRefresh.current=async()=>{
    const started=Date.now(),marked=ids,markedBy=choice.current;
    const done=project?await updateKeeping(undefined,true):await run('Analizando modelo…',async()=>{
      await ensureRuntime();
      const fresh=await request<Scan>('scan'),available=new Set(allIds(fresh.tree.roots)),kept=marked.filter(id=>available.has(id));
      // 0.8.53: todos los muebles de la guía habían desaparecido y alguno volvió: la guía se arma otra vez sola.
      const {chosen,back}=withReturned(markedBy==='hand'?kept:[],available,lost.current);
      if(guideGone.current&&back.length&&!otherModel.current){const waiting=new Map(lost.current);acceptScan(fresh);lost.current=waiting;await refreshGuides(chosen,fresh,null,{});choice.current='guide';guideGone.current=false;setPinned(previous=>[...new Set([...previous,...chosen])]);setModelReads(value=>value+1);setMessageText(previous=>isGoneNotice(previous)?'':previous);return;}
      acceptScan(fresh);
      if(kept.length&&markedBy!=='default'){choice.current=markedBy;setIds(kept);setPinned(previous=>[...new Set([...previous,...kept])]);}
    },true);
    autoCost.current=Date.now()-started;
    if(done)refreshed();else if(++autoTries.current>=AUTO_TRIES){setAutoFailed(true);setAutoPaused(true);}
  };
  // A refresh disables the fields while it reads: it never starts under someone typing or dragging.
  useEffect(()=>{
    const mark=()=>{lastActivity.current=Date.now();},drag=(event:PointerEvent)=>{if(event.buttons)mark();};
    document.addEventListener('input',mark,true);document.addEventListener('pointermove',drag,true);
    return()=>{document.removeEventListener('input',mark,true);document.removeEventListener('pointermove',drag,true);};
  },[]);
  // Piezas works like OpenCutList's cutlist: opening it is enough. Without guides it generates them
  // once for the marked furniture (the stored selection, or every furniture group by default).
  // Herrajes and Maderera (UX-03) read the same guides, so they do it too, and so does Planos A4 (0.8.60).
  const piecesAutoGenerated=useRef(false);
  useEffect(()=>{
    if(destination!=='pieces'&&destination!=='hardware'&&destination!=='order'&&destination!=='guides'){piecesAutoGenerated.current=false;return;}
    if(project||!scan||busy||contextChanged||!ids.length||piecesAutoGenerated.current)return;
    piecesAutoGenerated.current=true;void generate(ids,destination,true);
  },[destination,project,scan,busy,contextChanged,ids]); // eslint-disable-line react-hooks/exhaustive-deps
  // It waits while the window is folded, a brush or a question is open, or a draft would be lost (hidden pieces, codes,
  // library, order), and in Materiales, which does not use the guide. A model that takes long to read is read less often.
  const autoWaits=!!busy||contextChanged||windowFolded||draftHidden!==null||!!pendingConfirm||showCodePlan||!!edgeMenu||showSmartPaint||workshopDirty||libraryDirty||destination==='materials';
  useEffect(()=>{
    // `scanDeferred`: opened on Materiales without reading the model; any other module reads it by itself.
    if(autoPaused||autoWaits||!(scan?modelAnalysisStale:scanDeferred&&intentRead))return;
    const tick=()=>{if(someoneIsEditing(lastActivity.current))timer=window.setTimeout(tick,500);else void autoRefresh.current();};
    let timer=window.setTimeout(tick,scan?Math.min(AUTO_MAX_WAIT,Math.max(AUTO_WAIT,autoCost.current*AUTO_COST_FACTOR)):0);
    return()=>window.clearTimeout(timer);
  },[modelAnalysisStale,autoPaused,autoWaits,scan,scanDeferred,intentRead]);
  // Point 23: choosing other furniture regenerates the guides by itself, keeping the unsaved edits by id.
  // One attempt per choice: a failure stays on screen instead of retrying in a loop.
  const autoSelection=useRef<()=>Promise<void>>(async()=>{}),selectionAttempt=useRef('');
  autoSelection.current=async()=>{
    selectionAttempt.current=JSON.stringify([...ids].sort());
    await run('Actualizando guías…',async()=>{await ensureRuntime();const kept=await refreshGuides(ids,modelAnalysisStale);setMessage(`Guías actualizadas con los muebles elegidos.${goneNotice(kept.gone)}${kept.moved}`,undefined,kept.gone.length||kept.moved?'warning':'info');});
  };
  useEffect(()=>{
    if(!project||!selectionChanged||!ids.length||busy||contextChanged||draftHidden!==null||!scan||pendingConfirm||selectionAttempt.current===JSON.stringify([...ids].sort()))return;
    const timer=window.setTimeout(()=>void autoSelection.current(),500);
    return()=>window.clearTimeout(timer);
  },[project,selectionChanged,ids,busy,contextChanged,draftHidden,scan,pendingConfirm]);
  useEffect(()=>{
    let mounted=true;setBusy('Analizando modelo…');
    // ARQ-07: opening Materiales or Maderera never scans; the banner offers Analizar.
    void ensureRuntime().then(()=>{void fitWindowOnce();return request<unknown>('ui_loading').catch(()=>undefined);}).then(loading=>deferredIntent(loading)?undefined:request<Scan>('scan')).then(result=>{if(!mounted)return;if(result)acceptScan(result);else setScanDeferred(true);}).catch(error=>{if(mounted){const text=error instanceof Error?error.message:String(error);setError(text,noticeActionFor(text,'Analizando modelo…'));}}).finally(()=>{if(mounted)setBusy('');});
    return()=>{mounted=false;};
  },[acceptScan,setError]);

  // ARQ-06: «Plegar» leaves a strip and returns focus to the model; the menu
  // «Restablecer ventanas» also unfolds.
  async function toggleWindowFold(){
    try{setWindowFoldedState(await setWindowFolded(!windowFolded));}
    catch(value){setError(`No se pudo ${windowFolded?'desplegar':'plegar'} la ventana: ${value instanceof Error?value.message:String(value)}`);}
  }
  useEffect(()=>{
    function reset(){setWindowFoldedState(false);}
    window.addEventListener('planos-santo-window-reset',reset);
    return()=>window.removeEventListener('planos-santo-window-reset',reset);
  },[]);
  const consumeQuick=useCallback((value:unknown)=>{
    if(!isQuickIntent(value))return;
    if(value.sequence>lastQuick.current){lastQuick.current=value.sequence;quickHandler.current(value);}
    void request('quick_action_ack',{sequence:value.sequence}).catch(()=>{});
  },[]);
  // 0.8.54: con cambios pendientes se dice dónde están y qué archivo volver a abrir para guardarlos.
  const awayText=useRef<(error?:string)=>string>(()=>'');
  awayText.current=error=>{
    if(!project||(!userEdited.current&&!filePending))return error||'Cambió el modelo activo. Actualizá desde el modelo antes de continuar.';
    const file=guideFile();
    return `Cambió el modelo activo. Lo que no guardaste de la guía sigue en esta ventana${file?`: para guardarlo, volvé a abrir «${file}»`:' hasta que actualices desde el modelo'}.`;
  };
  // De vuelta en el archivo de la guía: con algo pendiente se pregunta; sin nada, la guía se lee de nuevo sola.
  const guideBack=useRef<()=>void>(()=>{});guideBack.current=()=>{if(!project||!contextChanged)return;if(userEdited.current||filePending)askUpdate();else void updateKeepingNow.current(undefined,true);};
  useEffect(()=>{if(guideReturned)guideBack.current();},[guideReturned]);
  useEffect(()=>{
    function action(event:Event){consumeQuick((event as CustomEvent<unknown>).detail);}
    function state(event:Event){const state=(event as CustomEvent<{contextChanged?:boolean;contextRestored?:boolean;error?:string;guideReturned?:boolean}>).detail;if(state?.contextChanged){const returned=state.guideReturned===true;otherModel.current=true;if(!heldScan.current)heldScan.current=currentScan.current;setContextChanged(true);setGuideReturned(value=>returned?value||Date.now():0);if(!returned)setPendingConfirm(value=>value?.returned?undefined:value);setScan(undefined);setMessage('');setError(returned?'':awayText.current(state.error));}else if(state?.contextRestored){setGuideReturned(0);otherModel.current=false;setContextChanged(false);setScan(heldScan.current||currentScan.current);heldScan.current=undefined;setError('');setMessage('Volviste al modelo de la guía. Los cambios pendientes se conservaron; revisalos antes de guardar.');}}
    function invalidate(){analysisChanged(true);}
    window.addEventListener('planos-santo-document-invalidated',invalidate);window.addEventListener('planos-santo-quick-action',action);window.addEventListener('planos-santo-smart-paint',state);
    return()=>{window.removeEventListener('planos-santo-document-invalidated',invalidate);window.removeEventListener('planos-santo-quick-action',action);window.removeEventListener('planos-santo-smart-paint',state);};
  },[consumeQuick,setError,setMessage,analysisChanged]);
  useEffect(()=>{
    if((!scan&&!scanDeferred)||uiReady.current)return;uiReady.current=true;
    void request<{intent?:unknown;textZoom?:unknown}>('ui_ready').then(result=>{adoptTextZoom(result?.textZoom);consumeQuick(result?.intent);setIntentRead(true);}).catch(()=>{uiReady.current=false;setIntentRead(true);});
  },[scan,scanDeferred,consumeQuick]);

  function toggle(id:string){
    choice.current='hand';keepScope();
    setIds(current=>current.includes(id)?current.filter(x=>x!==id):[...current.filter(x=>!x.startsWith(id+'/')&&!id.startsWith(x+'/')),id]);
  }
  // 0.8.60: guides rebuilt from the live model end a failed reading, whichever button did it; Piezas reads its list again.
  const readRecovered=()=>{if(!readFailed)return;setReadFailed(false);freshRead.current=true;setModelReads(value=>value+1);};
  async function generate(selectedIds=ids,target:Module='furniture',confirmed=false,focus:string[]=[]){
    // 0.8.50: with edits, generating again keeps them (as choosing other furniture does): nothing to ask. Only another
    // active model, where the ids mean something else, asks to discard them.
    if(userEdited.current&&!confirmed){if(project&&!contextChanged)await generateKeeping(selectedIds,target,focus);else askDiscard('Descartar cambios y regenerar las guías','Descartar y regenerar',()=>void generate(selectedIds,target,true,focus));return;}
    if(confirmed&&userEdited.current)discardKept(lost.current);
    // 0.8.53: con un mueble que puede haber vuelto, se generan por el camino que conserva lo suyo.
    if(!confirmed&&modelAnalysisStale&&lost.current.size&&project&&!contextChanged){await generateKeeping(selectedIds,target,focus);return;}
    await run('Generando guías…',async()=>{
      // Out of date (the model changed and the automatic refresh has not run yet): read it first instead of failing.
      if(modelAnalysisStale){
        const fresh=await request<Scan>('scan'),available=new Set(allIds(fresh.tree.roots));
        const wanted=selectedIds;selectedIds=project?withReturned(wanted,available,lost.current).chosen:wanted.filter(id=>available.has(id));forgetReturned(lost.current,available);
        if(!selectedIds.length)throw new Error('Los muebles elegidos ya no están en el modelo. Elegí otros en Muebles.');
        rememberLost(lost.current,wanted,available,{project,orphans,edited:false,names:namesRead.current,renumbered},fresh.guide.furniture);
        setScan(fresh);setModelAnalysisStale(false);setPicked(old=>nextPicked(old,fresh.selected));refreshed();
      }
      const result=await request<Generated>('generate',{ids:selectedIds});
      const merged=mergeGuide(result.document,result.guide);
      const code=workCodeNow.current;merged.project.furniture=autoModules(merged.project.furniture.map(f=>ensureGuide(withNaming(f,code))),code);
      namesRead.current=readNames(merged.project);userEdited.current=false;setNameWarnings({});setHardwareEdited(false);setProposals(undefined);setMarkingFront('');setDestination(target);setIds(selectedIds);setProject(merged.project);setOrphans(merged.orphans);setUnsavedCodes(merged.unsaved);setRenamedPieces(merged.renamed);setRenumbered(new Set());setRevision(result.guide.revision);setFingerprint(result.fingerprint);
      readRecovered();
      const unsaved=editsFor(merged.project,merged.orphans).some(f=>JSON.stringify(f)!==JSON.stringify(withoutCodeHistory(result.guide.furniture.find(saved=>saved.id===f.id))));
      setPieceQuery('');setOnlySelected(false);setFurnitureId((merged.project.furniture.find(f=>focus.some(path=>sameBranch(path,f.id)))||merged.project.furniture[0]).id);setPieceId('');setNoteId('');setPicking(undefined);setDirty(unsaved);
      await request('dirty',{value:unsaved});
      // 0.8.44 (SAL-02, SAL-17): nombres repetidos o de SketchUp y muebles de tamaño imposible; avisa sin frenar.
      const checks=exportChecks(merged.project.furniture,merged.project.furniture);
      const moved=movedNotice(merged.project,merged.movedNotes);
      setMessage(`Guías listas. Guardalas con Ctrl+S.${moved}${checks.length?` ${checksSummary(checks)}`:''}`,undefined,moved||checks.length?'warning':'success');
    });
  }
  // 0.9.2 «Volver a generar»: la guía pasa a ser de lo seleccionado (o de todo el modelo) sin cambiar de sección. Lo guardado
  // de los muebles que salen queda en el modelo; lo que no se guardó se pregunta antes.
  function changeScope(offer:ScopeOffer){
    choice.current='hand';keepScope();setLeftOut(offer.kind==='all'?[]:othersOf(scan?.tree.roots||[],offer.ids));setPinned(previous=>[...new Set([...offer.ids,...previous])]);
    void generate(offer.ids,destination==='home'||destination==='materials'?'furniture':destination);
  }
  function askScope(offer:ScopeOffer){
    const leaving=userEdited.current?(project?.furniture||[]).filter(f=>!offer.ids.includes(f.id)).map(f=>(f.groupName??f.name).trim()||'Mueble sin nombre'):[];
    if(!leaving.length){changeScope(offer);return;}
    const one=leaving.length===1;
    setPendingConfirm({title:'Tenés cambios sin guardar',confirmLabel:'Generar sin guardar',run:()=>changeScope(offer),keep:{label:'Guardar y generar',run:()=>void save().then(saved=>{if(saved)setScopeQueued(offer);})},opener:document.activeElement as HTMLElement|null,
      detail:`${one?`«${leaving[0]}» sale`:`${leaving.length} muebles salen`} de la guía. Sin guardar se pierde lo que editaste en ${one?'ese mueble':'esos muebles'}. Si guardás, vuelve la próxima vez que ${one?'lo':'los'} generes.`});
  }
  function takeSelection(){
    if(!project||!scan||contextChanged||!userEdited.current){void analyze('selected');return;}
    // Se lee en el momento: el aviso de SketchUp llega unas décimas después de seleccionar.
    void run('Leyendo la selección…',async()=>{const now=await request<{paths:string[];inside:boolean}>('selection');pickLive.current(now.paths,now.inside);setScopeRead(now);});
  }
  function askRead(paths:string[]){
    if(!scan)return;const picks=selectionTargets(paths,scan.tree.roots,ids).ids;
    askScope(picks.length?{kind:'selection',ids:picks}:{kind:'all',ids:wholeModel(scan.tree.roots)});
  }
  const changeScopeNow=useRef(changeScope),askReadNow=useRef(askRead);changeScopeNow.current=changeScope;askReadNow.current=askRead;
  useEffect(()=>{if(!scopeQueued||busy)return;setScopeQueued(undefined);changeScopeNow.current(scopeQueued);},[scopeQueued,busy]);
  useEffect(()=>{if(!scopeRead||busy)return;setScopeRead(undefined);askReadNow.current(scopeRead.paths);},[scopeRead,busy]);
  // Con algo sin generar todavía, lo elegido sigue a la selección. Un grupo abierto para editar no es «nada seleccionado».
  useEffect(()=>{
    if(project||!scan||busy||contextChanged||choice.current!=='default'||(picked.inside&&!picked.paths.length))return;
    const roots=scan.tree.roots,targets=selectionTargets(picked.paths,roots).ids;if(picked.paths.length&&!targets.length)return;
    const next=targets.length?targets:wholeModel(roots);if(sameIds(next,ids))return;
    setIds(next);setPinned(next);setLeftOut(targets.length?othersOf(roots,next):[]);
  },[picked,scan,project,busy,contextChanged,ids]);
  const pickLive=useRef<(paths:string[],inside:boolean)=>void>(()=>{});
  pickLive.current=(paths,inside)=>{
    setPicked(old=>nextPicked(old,paths,undefined,inside));
    const targets=project&&scan?selectionTargets(paths,scan.tree.roots,ids).ids:[];if(targets.length)setPinned([...new Set([...targets,...ids])]);
  };
  useEffect(()=>{
    function selected(event:Event){const detail=(event as CustomEvent<{paths?:unknown;inside?:unknown}>).detail;if(Array.isArray(detail?.paths)&&detail.paths.every(path=>typeof path==='string'))pickLive.current(detail.paths,detail.inside===true);}
    window.addEventListener('planos-santo-selection',selected);return()=>window.removeEventListener('planos-santo-selection',selected);
  },[]);
  async function generateKeeping(selectedIds:string[],target:Module,focus:string[]){
    await run('Generando guías…',async()=>{
      await ensureRuntime();
      const kept=await refreshGuides(selectedIds,modelAnalysisStale);
      setMarkingFront('');setPieceQuery('');setOnlySelected(false);setDestination(target);
      const focused=kept.project.furniture.find(f=>focus.some(path=>sameBranch(path,f.id)));if(focused){setFurnitureId(focused.id);setPieceId('');setNoteId('');}
      setMessage(`Guías listas.${userEdited.current?' Se conservaron los cambios sin guardar.':''}${goneNotice(kept.gone)}${droppedNotice(kept.dropped)}${kept.moved}`,undefined,kept.dropped||kept.gone.length||kept.moved?'warning':'success');
    });
  }
  // Points 18 and 23: rebuilds the guides of `selection` from the live model keeping the unsaved edits by id
  // (keepWindowEdits in guide.ts says exactly what is kept when pieces appeared or are gone).
  // `rescan`: read the model first (true) or use a scan already read (0.8.46, «Actualizar y conservar cambios»).
  type Fresh={project:Project;orphans:Record<string,Note[]>;fingerprint:string;revision:number;dropped:number;/** Muebles que recién dejaron de estar en el modelo. */gone:string[];/** Muebles que volvieron y entraron de nuevo. */back:string[];/** Distinto de la guía guardada. */changed:boolean;taken:number;/** Aviso de las notas que se llevaron al borde de su pieza. */moved:string};
  async function refreshGuides(selection:string[],rescan:boolean|Scan,source:Project|null|undefined=project,sourceOrphans=orphans,copy?:RecoveryCopy):Promise<Fresh>{
    let chosen=selection,back:string[]=[],available:Set<string>|undefined;
    if(rescan){
      const fresh=rescan===true?await request<Scan>('scan'):rescan;available=new Set(allIds(fresh.tree.roots));
      ({chosen,back}=withReturned(selection,available,lost.current));
      if(!chosen.length)throw new Error('Los muebles de la guía ya no están en el modelo. Elegilos de nuevo en Muebles.');
      setScan(fresh);setModelAnalysisStale(false);setPicked(old=>nextPicked(old,fresh.selected));
    }
    let result:Generated,kept:ReturnType<typeof keepWindowEdits>,joined:ReturnType<typeof withKept>;
    try{
      result=await request<Generated>('generate',{ids:chosen});
      const live=onScreen.current,old=copy&&copySource(result,copy);if(old){source=old.project;sourceOrphans=old.orphans;}
      joined=withKept(back,lost.current,{source:source&&source===project&&live.project?live.project:source??undefined,orphans:sourceOrphans===orphans?live.orphans:sourceOrphans,names:namesRead.current,renumbered:old?.renumbered??renumbered});
      kept=keepWindowEdits(result,chosen,joined.source,joined.orphans,workCodeNow.current,joined.renumbered,joined.names);
    // The scan was accepted but the guides on screen are still the old ones (the model can change between the two
    // requests): they stay out of date, so the automatic refresh tries again and the banner can show.
    }catch(error){if(rescan)setModelAnalysisStale(true);throw error;}
    refreshed();readRecovered();
    // 0.8.53: lo de un mueble que ya no está queda en la ventana; el que volvió trae lo suyo.
    const gone=available?selection.filter(id=>!available!.has(id)):[],live=onScreen.current;
    if(available)rememberLost(lost.current,gone.length?selection:[],available,{project:source&&source!==project?source:live.project,orphans:live.orphans,edited:userEdited.current,names:namesRead.current,renumbered},result.guide.furniture);
    if(available)forgetReturned(lost.current,available);if(joined.restored)userEdited.current=true;
    // Volvió, pero la guía se guardó sin él: hay que guardarla otra vez para que quede elegido.
    const changed=kept.changed||(result.guide.revision>0&&back.some(id=>!result.guide.selection.includes(id)))||[...lost.current.values()].some(item=>item.unsaved&&!item.told);
    namesRead.current=kept.names;
    const known=new Set(Object.entries(renamedNow.current).flatMap(([id,list])=>list.map(piece=>JSON.stringify([id,piece.id])))),taken=Object.entries(kept.renamed).flatMap(([id,list])=>list.map(piece=>JSON.stringify([id,piece.id]))).filter(key=>!known.has(key)).length;
    setRenamedPieces(kept.renamed);
    setIds(chosen);setProject(kept.project);setOrphans(kept.orphans);setUnsavedCodes(kept.unsaved);setRenumbered(previous=>new Set([...previous,...joined.renumbered].filter(id=>chosen.includes(id))));setRevision(result.guide.revision);setFingerprint(result.fingerprint);setNameWarnings({});
    if(!kept.project.furniture.some(f=>f.id===furniture?.id)){setFurnitureId(kept.project.furniture[0].id);setPieceId('');setNoteId('');}
    setDirty(changed);void request('dirty',{value:changed}).catch(()=>{});
    return {project:kept.project,orphans:kept.orphans,fingerprint:result.fingerprint,revision:result.guide.revision,dropped:kept.dropped,gone,back,changed,taken,moved:movedNotice(kept.project,kept.movedNotes)};
  }
  // 0.8.46 (UX-04) «Actualizar y conservar cambios»: reads the model again and rebuilds the open guides with the window
  // edits applied by id (keepWindowEdits). «Marcar todos» and «Usar selección» change which furniture, as when analyzing.
  // `automatic` (0.8.47): the model changed and nobody pressed anything. Without edits the names and notes of the window
  // are read again too; it only speaks when something could not be kept.
  async function updateKeeping(mode?:'all'|'selected',automatic=false,discard=false):Promise<boolean>{
    const source=project;if(!source){await analyze(mode,true);return true;}
    // The model changed while the question was open: never apply these edits to it; ask to discard them instead.
    // 0.8.54: the file of the guide opened again is the exception, and SketchUp checks it once more (`resume`).
    const back=contextChanged&&!!guideReturned,unsavedFile=back&&filePending&&!discard;
    if(contextChanged&&!back){await analyze(mode);return true;}
    const done=await run('Actualizando desde el modelo…',async()=>{
      await ensureRuntime();
      const fresh=await request<Scan>('scan',back?{resume:true}:undefined);
      // A guide saved without saving the SKP is not in the reopened file: all of it is pending, names included.
      if(back){heldScan.current=undefined;otherModel.current=false;setContextChanged(false);setGuideReturned(0);setFilePending(false);if(unsavedFile){userEdited.current=true;namesRead.current={};}}
      const roots=wholeModel(fresh.tree.roots);
      const current=selectionChanged&&ids.length?ids:source.furniture.map(f=>f.id);
      const scope=mode==='selected'?scopeOf(fresh.selected,fresh.tree.roots,current):mode==='all'?roots:[],wanted=scope.length?scope:current;
      const edited=userEdited.current,available=new Set(allIds(fresh.tree.roots));
      // Every furniture of an untouched guide was deleted: start again from what the model has now.
      if(!edited&&!withReturned(wanted,available,lost.current).chosen.length){rememberLost(lost.current,wanted,available,{project:source,orphans,edited:false,names:namesRead.current,renumbered},fresh.guide.furniture);guideGone.current=true;acceptScan(fresh);setMessage('Los muebles de la guía ya no están en el modelo. Elegí otros en Muebles.',undefined,'warning');return;}
      const kept=await refreshGuides(wanted,fresh,edited?source:null,edited?orphans:{});if(mode){keepScope();setLeftOut(mode==='selected'&&selectionTargets(fresh.selected,fresh.tree.roots).ids.length?othersOf(fresh.tree.roots,wanted):[]);}if(unsavedFile&&!kept.changed)userEdited.current=false;
      setPinned(previous=>[...new Set([...(automatic?previous:selectionTargets(fresh.selected,fresh.tree.roots,wanted).ids),...kept.project.furniture.map(f=>f.id)])]);freshRead.current=!automatic;setModelReads(value=>value+1);
      const notes=[mode==='selected'&&!selectionTargets(fresh.selected,fresh.tree.roots).ids.length?` ${NO_SELECTION}`:'',goneNotice(kept.gone),takenNotice(kept.taken),droppedNotice(kept.dropped),kept.moved].join('');
      if(notes||!automatic)setMessage(`Actualizado desde el modelo.${edited?' Se conservaron los cambios sin guardar.':''}${notes}`,undefined,notes?'warning':'success');
      else if(kept.back.length){const rest=goneText([...lost.current.values()]);setMessageText(previous=>isGoneNotice(previous)?rest:previous);}
    },automatic);
    setReadFailed(!done);
    // Reading the model clears SketchUp's «unsaved» mark: if the rest failed the edits are still here, so set it again.
    if(!done&&dirty)void request('dirty',{value:true}).catch(()=>{});
    return done;
  }
  // 0.8.69 «No perder trabajo». Cada cambio sin guardar se copia en esta computadora un segundo después; descartarlo borra la
  // copia y guardarlo la reemplaza Ruby. No escribe en el modelo ni agrega pasos a Deshacer. Escribiendo sin parar, cada cinco.
  const heldCopy=!!recovery&&!recovery.done&&recovery.copy.kind==='own'; // Todavía no volvió: no se la pisa.
  useEffect(()=>{
    if(dirty&&userEdited.current&&project&&!busy){
      if(heldCopy)return;
      copyDue.current||=Date.now()+5000;
      const timer=setTimeout(()=>{copyDue.current=0;
        const now=editsFor(project,orphans,renumbered),data={furniture:[...now,...lostEdits(lost.current).filter(f=>!now.some(own=>own.id===f.id))],revision,workCode},text=JSON.stringify([data,fingerprint]);if(text===copySent.current)return;const turn=copyTurn.current;
        request<{at:string}>('recovery_keep',data).then(result=>{if(turn!==copyTurn.current)return;copySent.current=text;copyWarned.current=false;setCopiedAt(result.at);},(error:unknown)=>{
          if(copyWarned.current)return;copyWarned.current=true;setMessage(`No se pudo guardar la copia de recuperación. Guardá la guía seguido. ${error instanceof Error?error.message:''}`.trim(),undefined,'warning');});
      },Math.max(0,Math.min(1000,copyDue.current-Date.now())));
      return()=>clearTimeout(timer);
    }
    copyDue.current=0;
    // Una guía recién generada cuenta como sin guardar, pero ya no tiene nada escrito a mano.
    if(!busy&&copySent.current&&!(dirty&&userEdited.current)&&!lostEdits(lost.current).length){copySent.current='';setCopiedAt('');void request('recovery_drop').catch(()=>{});}
  },[dirty,project,orphans,renumbered,revision,workCode,fingerprint,busy,heldCopy,setMessage]);
  async function recover(copy:RecoveryCopy){
    // Lo que ya está abierto sigue abierto, salvo que contenga (o esté dentro de) un mueble de la copia.
    const available=new Set(allIds(scan?.tree.roots||[])),mine=copy.furniture.map(f=>f.id).filter(id=>available.has(id)),wanted=[...(project?.furniture.map(f=>f.id)||[]).filter(id=>available.has(id)&&!mine.some(m=>sameBranch(m,id))),...mine];
    const before={edited:userEdited.current,names:namesRead.current,code:workCodeInput};
    const done=await run(RECOVERING,async()=>{
      await ensureRuntime();
      if(typeof copy.workCode==='string'){setWorkCodeInput(copy.workCode);workCodeNow.current=effectiveWorkCode(copy.workCode);workCodeTyped.current=true;}
      userEdited.current=true;namesRead.current={};
      const kept=await refreshGuides(wanted,modelAnalysisStale,null,{},copy);
      choice.current='guide';keepScope();setPinned(previous=>[...new Set([...previous,...wanted])]);
      if(copy.kind!=='own')await request('recovery_take',{from:copy.from,kind:copy.kind}).catch(()=>{});
      // Nada distinto de lo guardado: la copia ya no hace falta.
      if(!kept.changed){userEdited.current=false;void request('recovery_drop').catch(()=>{});}else copySent.current='recuperada';
      setRecovery(kept.changed||copy.missing?{copy,done:true}:undefined);
    });
    if(!done){userEdited.current=before.edited;namesRead.current=before.names;setWorkCodeInput(before.code);setRecovery({copy,done:false});}
  }
  const recoverNow=useRef(recover);recoverNow.current=recover;
  // Una vez por archivo, apenas se lee el modelo y antes de que nadie edite.
  useEffect(()=>{
    if(!scan||busy||contextChanged)return;
    const key=`${modelTurn.current}:${scan.path}`;if(recoveryAsked.current===key)return;recoveryAsked.current=key;
    if(userEdited.current)return;
    request<{copy?:RecoveryCopy|null}|undefined>('recovery_find').then(result=>{
      const copy=result?.copy;if(!copy||recoveryAsked.current!==key)return;
      setRecovery({copy,done:false,auto:copy.kind==='own'&&!userEdited.current});
    },()=>{});
  },[scan,busy,contextChanged]);
  // Vuelve sola cuando termina lo que esté en curso (Piezas arma las guías apenas se abre).
  useEffect(()=>{if(recovery?.auto&&!busy&&!contextChanged)void recoverNow.current(recovery.copy);},[recovery,busy,contextChanged]);
  function discardRecovery(){
    if(!recovery)return;const {copy,done}=recovery;
    if(done){askDiscard('Descartar lo que volvió','Descartar',()=>{setRecovery(undefined);void analyze(undefined,true);});return;}
    setRecovery(undefined);void request('recovery_decline',{from:copy.from,kind:copy.kind}).catch(()=>{});
  }
  // Traer la copia reemplaza lo que hay en la ventana: si ya se editó algo, primero se pregunta.
  function acceptRecovery(){
    if(!recovery)return;const {copy}=recovery;
    if(userEdited.current)askDiscard('Recuperar y descartar lo que editaste recién','Recuperar',()=>void recover(copy));else void recover(copy);
  }
  // 0.8.53: «Sumarlo» agrega a la guía muebles del modelo que no incluía, con lo editado y en la misma sección.
  async function addFurniture(added:string[]){
    if(!project)return;
    const now=selectionChanged&&ids.length?ids:project.furniture.map(f=>f.id),roots=scan?.tree.roots||[];
    await run(added.length===1?'Sumando el mueble…':'Sumando los muebles…',async()=>{
      await ensureRuntime();
      const kept=await refreshGuides([...now,...added],modelAnalysisStale),joined=kept.project.furniture.filter(f=>added.includes(f.id)).length;
      choice.current='hand';keepScope();setPinned(previous=>[...new Set([...previous,...added])]);setModelReads(value=>value+1);
      setDirty(true);void request('dirty',{value:true}).catch(()=>{});
      setMessage(`${joined===1?`«${nodeNames(roots,added)[0]}» se sumó`:`${joined} muebles se sumaron`} a la guía.${goneNotice(kept.gone)}${kept.moved}`,undefined,kept.gone.length||kept.moved?'warning':'success');
    });
  }
  // 0.8.50: the operator prefers the names the guide had: they go back in the window and SketchUp gets them on saving.
  function keepGuideNames(){
    const back=renamedPieces;setRenamedPieces({});
    setProject(previous=>previous&&{...previous,furniture:previous.furniture.map(f=>(back[f.id]||[]).reduce((next,piece)=>f.pieces.some(p=>p.id===piece.id)?withNaming({...next,naming:next.naming&&{...next.naming,bases:next.naming.bases.map(b=>b.id===piece.id?{...b,base:piece.base}:b)}},workCode):next,f))});markDirty();
    setMessage(`Volvieron los nombres de la guía. ${syncNames?'Al guardar se escriben también en SketchUp.':'SketchUp conserva los suyos: la sincronización de nombres está apagada.'}`,undefined,'info');
  }
  // The confirmation is not modal: names typed while it is open must be kept too, so it calls the latest version.
  const updateKeepingNow=useRef(updateKeeping);updateKeepingNow.current=updateKeeping;
  // 0.8.50: the same reading from the errors of Piezas, Herrajes and Maderera, keeping the edits.
  const refreshModel=useCallback(()=>updateKeepingNow.current(),[]);
  const takenNotice=(count:number)=>count?` ${count===1?'1 pieza tomó el nombre nuevo':`${count} piezas tomaron el nombre nuevo`} de SketchUp.`:'';
  const goneNotice=(ids:string[])=>{const text=goneText(ids.flatMap(id=>lost.current.get(id)||[]));return text&&` ${text}`;};
  // 0.8.53: cada nota corrida se avisa una vez; sin guardar, cada lectura del modelo la vuelve a correr al mismo lugar.
  const movedNotice=(source:Project,moved:Parameters<typeof movedNotesNotice>[1])=>{
    const fresh=Object.fromEntries(Object.entries(moved).map(([id,list])=>[id,list.filter(item=>{const key=JSON.stringify([item.id,source.furniture.find(f=>f.id===id)?.notes.find(n=>n.id===item.id)?.anchor]);if(movedTold.current.has(key))return false;movedTold.current.add(key);return true;})]));
    return movedNotesNotice(source,fresh);
  };
  const droppedNotice=(count:number)=>count?` ${count===1?'Se quitó 1 nota':`Se quitaron ${count} notas`} sin guardar cuya pieza ya no está en el modelo.`:'';
  async function save(closeAfterSave=false,replacement?:Furniture,projectOverride?:Project,saveFile=saveSkp){
    if(contextChanged){setError('Cambió el modelo activo. Volvé al modelo original para guardar esta guía o analizá el nuevo después de conservar tus cambios.');return false;}
    if(!project||draftHidden!==null)return false;
    return await run('Guardando guía…',async()=>{
      await ensureRuntime();
      let source=projectOverride||project;
      if(replacement)source={...source,furniture:source.furniture.map(f=>f.id===replacement.id?replacement:f)};
      let current={orphans,revision,dropped:0,taken:0,gone:[] as string[],moved:''};
      // Point 18: with the analysis out of date the guide is saved anyway: it goes by id, so it is rebuilt on the live model first.
      if(modelAnalysisStale){const fresh=await refreshGuides(source.furniture.map(f=>f.id),true,source);source=fresh.project;current=fresh;}
      const code=workCodeNow.current,prepared={...source,furniture:autoModules(source.furniture.map(f=>ensureGuide(normalizeNaming(f,code))),code)};
      for(const f of prepared.furniture){const issues=[...guideIssues(f),...namingIssues(f)];if(issues.length)throw new Error(`${f.name.trim()||'Mueble sin nombre'}: ${issues.join(' ')}`);}
      const result=await request<{guide:Guide;modelSaved:boolean;path:string;fingerprint:string;document:RawDocument;skippedNames?:{id:string;reason:string}[];definitionNotes?:{id:string;reason:string}[]}>('save',{furniture:editsFor(prepared,current.orphans,renumbered),revision:current.revision,saveFile,syncNames,workCode:code,closeAfterSave});
      const stored=mergeGuide(result.document,result.guide,'all');setRenamedPieces({});
      stored.project.furniture=stored.project.furniture.map(ensureGuide);namesRead.current=readNames(stored.project);setProject(stored.project);setOrphans(stored.orphans);setUnsavedCodes(stored.unsaved);setRenumbered(new Set());setFingerprint(result.fingerprint);setRevision(result.guide.revision);copyTurn.current++;copySent.current='';setCopiedAt('');setRecovery(current=>current?.done?undefined:current);setDirty(false);userEdited.current=false;setFilePending(!result.modelSaved);if(result.path)setScan(old=>old&&old.path!==result.path?{...old,path:result.path}:old);
      // Point 20: a row that could not be renamed keeps its name in SketchUp and shows why on the row.
      const skipped=result.skippedNames||[];setNameWarnings(Object.fromEntries(skipped.map(row=>[row.id,row.reason])));
      setNameNotes(Object.fromEntries((result.definitionNotes||[]).map(row=>[row.id,row.reason])));
      const notKept=unsavedLostText([...lost.current.values()])||goneNotice(current.gone);lost.current.forEach(item=>{if(item.unsaved)item.told=true;});
      const notRenamed=skipped.length?` ${skipped.length===1?'1 nombre no se cambió':`${skipped.length} nombres no se cambiaron`} en SketchUp: mirá el aviso en ${skipped.length===1?'su fila':'cada fila'}.`:'';
      if(result.modelSaved&&!notRenamed&&!notKept&&!current.dropped&&!current.taken&&!current.moved)setMessage('Guía y archivo SketchUp guardados.');
      else if(result.modelSaved)setMessage(`Guía y archivo SketchUp guardados.${notKept}${takenNotice(current.taken)}${notRenamed}${droppedNotice(current.dropped)}${current.moved}`,undefined,'warning');
      else setMessage(`Guía guardada en el modelo abierto. Falta guardar el archivo .skp para conservarla al cerrar.${notKept}${takenNotice(current.taken)}${notRenamed}${droppedNotice(current.dropped)}${current.moved}`,{label:'Guardar SKP',kind:'save'},'warning');
    });
  }
  // 0.8.50 «Guardar y exportar»: placa y cantos need the saved guide. Asked for from the notice, never by itself. The
  // export waits for the saved guide to be on screen; a warning of the save is kept in the final notice.
  const [exportQueued,setExportQueued]=useState(false),exportNow=useRef(exportPdf);exportNow.current=exportPdf;
  async function saveAndExport(){if(await save())setExportQueued(true);}
  useEffect(()=>{if(!exportQueued||busy)return;setExportQueued(false);void exportNow.current(messageTone==='warning'?{text:message,action:messageAction}:undefined);},[exportQueued,busy,message,messageTone,messageAction]);
  async function exportPdf(saved?:{text:string;action?:NoticeAction}){
    if(contextChanged){setError('Cambió el modelo activo. Actualizá desde el modelo antes de exportar.');return;}
    if(!project||draftHidden!==null)return;
    let unsaved=false;
    await run('Preparando PDF A4…',async()=>{
      await ensureRuntime();
      let source=project,print=fingerprint,dropped=0,left='';
      // Points 18 and 23: an out-of-date analysis or a new choice of furniture regenerates the guides, keeping the edits.
      if(modelAnalysisStale||(selectionChanged&&ids.length)){const fresh=await refreshGuides(selectionChanged&&ids.length?ids:project.furniture.map(f=>f.id),modelAnalysisStale);source=fresh.project;print=fresh.fingerprint;dropped=fresh.dropped;left=goneNotice(fresh.gone)+fresh.moved;}
      source={...source,furniture:autoModules(source.furniture,workCodeNow.current)};
      for(const f of source.furniture){const issues=[...guideIssues(f),...namingIssues(f)];if(issues.length)throw new Error(`${f.name.trim()||'Mueble sin nombre'}: ${issues.join(' ')}`);}
      // F-DESP-B: rows that validate print their order data; the rest print «pendiente en Maderera».
      const order=printMaterials?await request<PartialReferences>('order_references_partial').catch((value:unknown)=>{unsaved=needsSavedGuide(value instanceof Error?value.message:String(value));throw value;}):undefined;
      const printed=await loadTextures(texturedMaterialIds(source),fetchTextures).catch(()=>NO_TEXTURES);
      // FUN-07: herrajes con lo elegido por pieza leído ahora; si no se puede leer, salen por el nombre.
      const hardware={...await loadA4Hardware(),assembly:printAssembly};
      // 0.8.58: Largo y Ancho en el orden de Piezas y del TXT. Ruby reusa la lectura si el modelo no cambió.
      const cuts=await request<CutlistData>('cutlist',{}).then(data=>Array.isArray(data?.pieces)?edgesByPiece(data.pieces):undefined).catch(()=>undefined);
      const {bytes,pages}=await createOfflinePdfPages(projectWithCutSides(source,cuts),decode64(regularFont),decode64(monoFont),decode64(logo),order?.references,{pending:order?.pending,textures:printed,hardware}).catch((value:unknown)=>{
        // 0.8.51: the sheet on screen already says why and how to fix it; the notice only says that nothing was exported.
        if(planos&&sheetProblem&&value instanceof A4FitError&&value.furnitureId===furniture?.id){setPlanosTab('sheet');throw new Error('El PDF no se exportó: revisá el aviso de la hoja.');}
        throw value;
      });
      // Orphan notes are a notice, not a blocker (point 22): they are not printed, so they stay out of the export check.
      // UX-09: nombre propuesto con la obra (y el mueble si es uno solo) y la fecha, para no pisar el PDF de otra obra.
      const result=await request<ExportReply>('pdf',{fingerprint:print,furniture:editsFor(source,{},renumbered),base64:encode64(bytes),fileName:previewFileName(source)});
      if(result.cancelled){setMessage('Exportación cancelada.',undefined,'info');return;}
      const notes=[noteNotices(pages),cuts?'':CUT_SIDES_NOTICE].filter(Boolean).join(' '),text=[`PDF guardado: ${exportedName(result)}.${left}${droppedNotice(dropped)}`,notes,saved?.text].filter(Boolean).join(' '),file=exportedFile(result);
      setMessage(text,saved?.action,notes||saved||left?'warning':'success');setExportedNotice(file?{text,file}:undefined);
    });
    if(unsaved)setError('El PDF no se exportó: para imprimir placa y cantos hay que guardar la guía.',{label:'Guardar y exportar',kind:'saveExport'});
  }
  /** Otro mueble de la guía, sin nada a medio hacer del anterior. */
  function showFurniture(id:string){setDraftHidden(null);setProposals(undefined);setOnlyProposals(false);setMarkingFront('');setFrontError('');setFurnitureId(id);setPieceId('');setNoteId('');setPicking(undefined);setPieceQuery('');setOnlySelected(false);setEditingPieceId('');}
  function selectPiece(id:string,focus=false,fromDrawing=false){
    if(fromDrawing)setPieceQuery('');
    setPieceId(id);
    if(destination==='furniture'&&!picking)void highlightRoute(id);
    if(focus)requestAnimationFrame(()=>{
      const container=partsScroll.current;
      const rowId=rows.find(row=>row.memberIds.includes(id))?.id||id;
      const input=container?.querySelector<HTMLElement>(`[data-piece-name="${CSS.escape(rowId)}"]`);
      const row=input?.closest('tr');
      if(container&&row){
        const c=layoutBox(container),r=layoutBox(row);
        if(r.top<c.top)container.scrollTop+=r.top-c.top;
        else if(r.bottom>c.bottom)container.scrollTop+=r.bottom-c.bottom;
        container.scrollLeft=0;
        if(input instanceof HTMLInputElement){input.focus({preventScroll:true});input.select();}
        const visible=input&&pointerBox(input); // window.scrollBy va en los px del mouse
        if(visible&&visible.bottom>window.innerHeight-16)window.scrollBy(0,visible.bottom-window.innerHeight+16);
        else if(visible&&visible.top<12)window.scrollBy(0,visible.top-12);
      }
    });
  }
  /** Writing the shared name of identical pieces keeps the instance that was touched: its label must not jump to another one. */
  const keepPicked=(row:string)=>(current:string)=>rows.find(item=>item.id===row)?.memberIds.includes(current)?current:row;
  function startNameEdit(id:string){if(editSnapshot.current?.id===id)return;editSnapshot.current={id,bases:structuredClone(furniture?.naming?.bases||[]),dirty,edited:userEdited.current};setPieceId(keepPicked(id));setEditingPieceId(id);}
  function cancelNameEdit(id:string){const previous=editSnapshot.current;if(!previous||previous.id!==id||!furniture)return;const members=new Set(rows.find(row=>row.id===id)?.memberIds||[id]);setProject(project=>project?{...project,furniture:project.furniture.map(f=>f.id===furniture.id?withNaming({...f,naming:{...f.naming!,bases:f.naming!.bases.map(base=>members.has(base.id)?previous.bases.find(old=>old.id===base.id)||base:base)}},workCode):f)}:project);if(!previous.dirty){setDirty(false);void request('dirty',{value:false}).catch(()=>{});}userEdited.current=previous.edited;editSnapshot.current=undefined;setEditingPieceId('');}
  // 0.8.52: el salto espera un cuadro; si mientras tanto el foco ya fue a otro campo, no se lo roba.
  function stepNameEdit(id:string){editSnapshot.current=undefined;setEditingPieceId('');const index=visiblePieces.findIndex(row=>row.id===id),next=visiblePieces[index+1];if(next)requestAnimationFrame(()=>{const active=document.activeElement;if(active&&active!==document.body&&!active.hasAttribute('data-piece-name'))return;partsScroll.current?.querySelector<HTMLInputElement>(`input[data-piece-name="${CSS.escape(next.id)}"]`)?.focus();});}
  async function highlightRoute(id:string){if(!scan||contextChanged||modelAnalysisStale||busy||showSmartPaint||showPhotoMaterial||showPaint)return;const sequence=++highlightSequence.current;try{await request('piece_highlight',{pieceId:id});}catch(value){if(sequence===highlightSequence.current)setMessage(`No se pudo resaltar esta pieza: ${value instanceof Error?value.message:String(value)}`,undefined,'warning');}}
  function pick(id:string,anchor:Vec3){
    selectPiece(id,!picking,true);
    if(!picking||!furniture)return;
    if(picking==='new'){
      if(furniture.notes.length+orphanNotes.length>=40){setError('Cada mueble admite hasta 40 notas.');return;}
      const newNote:Note={id:crypto.randomUUID(),pieceId:id,anchor,position:[718,32+(furniture.notes.length%4)*110],text:'Nueva indicación'};
      changeFurniture(f=>({...f,notes:[...f.notes,newNote]}));setNoteId(newNote.id);
    }else{
      const target=[...furniture.notes,...orphanNotes].find(n=>n.id===picking);
      if(target){changeFurniture(f=>({...f,notes:[...f.notes.filter(n=>n.id!==target.id),{...target,pieceId:id,anchor}]}));setOrphans(o=>({...o,[furniture.id]:(o[furniture.id]||[]).filter(n=>n.id!==target.id)}));}
    }
    setPicking(undefined);
  }
  function updateNote(text:string){
    if(!note||!furniture)return;
    if(orphanNotes.some(n=>n.id===note.id)){setOrphans(o=>({...o,[furniture.id]:o[furniture.id].map(n=>n.id===note.id?{...n,text}:n)}));markDirty();}
    else changeFurniture(f=>({...f,notes:f.notes.map(n=>n.id===note.id?{...n,text}:n)}));
  }
  function removeNote(){
    if(!note||!furniture)return;
    changeFurniture(f=>({...f,notes:f.notes.filter(n=>n.id!==note.id)}));
    setOrphans(o=>({...o,[furniture.id]:(o[furniture.id]||[]).filter(n=>n.id!==note.id)}));setNoteId('');setPicking(undefined);
  }
  function setCode(value:string){
    const typed=typedWorkCode(value),code=effectiveWorkCode(typed);setWorkCodeInput(typed);workCodeNow.current=code;workCodeTyped.current=true;
    setProject(p=>p?{...p,furniture:autoModules(p.furniture.map(f=>withNaming(f,code)),code)}:p);if(project)markDirty();
  }
  // 0.8.43: grupos (posibles muebles) primero y piezas sueltas después, en cada nivel; «Ver contenido» abre el interior.
  function tree(nodes:readonly RawNode[]):React.ReactNode{
    return [...nodes.filter(node=>node.children.length>0),...nodes.filter(node=>!node.children.length)].map(node=>treeNode(node));
  }
  function treeNode(node:RawNode,context:string[]=[]){
    const count=pieceCounts.get(node.id)??countPieces(node);
    return <div key={node.id} className="tree-node">
      <label><input type="checkbox" checked={ids.includes(node.id)} disabled={!!busy||count===0} onChange={()=>toggle(node.id)}/><span>{node.name}{' '}<small>{plural(count,'pieza','piezas')}{node.children.length===0&&node.mesh?' · pieza aislada':''}{!node.metadata?.effectiveVisible&&node.metadata?' · oculto':''}{context.length?` · en ${context.join(' › ')}`:''}</small></span></label>
      {!!node.metadata?.errors?.length&&<p className="inline-error">{node.metadata.errors.join(' ')}</p>}
      {node.children.length>0&&<details><summary>Ver contenido</summary>{tree(node.children)}</details>}
    </div>;
  }
  function chooserList(list:ChooserList,where:string){
    const block=(items:ChooserNode[],title:string,kind:string)=>items.length>0&&<div className={`tree-list tree-${kind}`} role="group" aria-label={`${title} ${where}`}><h4 className="tree-list-title">{title} <small>({items.length})</small></h4>{items.map(item=>treeNode(item.node,item.context))}</div>;
    return <>{block(list.groups,'Grupos','groups')}{block(list.loose,'Piezas sueltas','loose')}</>;
  }
  // 0.8.43 «Proponer nombres» en la tabla: las geométricas vienen completas, las ambiguas esperan «Usar» o lo que se escriba.
  function focusProposal(after?:string){
    requestAnimationFrame(()=>{
      const inputs=[...(partsScroll.current?.querySelectorAll<HTMLInputElement>('input[data-proposal]')||[])],index=after?inputs.findIndex(input=>input.dataset.pieceName===after):-1;
      const target=inputs.find((input,i)=>i>index&&input.dataset.pieceName!==after)||(after?partsScroll.current?.querySelector<HTMLInputElement>(`input[data-piece-name="${CSS.escape(after)}"]`):undefined)||(after?undefined:document.querySelector<HTMLInputElement>('.name-proposals-include input'))||proposeButton.current;
      target?.focus();if(target instanceof HTMLInputElement)target.select();
    });
  }
  function openProposals(){
    if(!furniture)return;
    if(activeProposals){focusProposal();return;}
    setProposals(startProposals(furniture,proposeOrientation(furniture).orientation));setOnlyProposals(false);setPieceQuery('');setOnlySelected(false);setEditingPieceId('');focusProposal();
  }
  function closeProposals(){setProposals(undefined);setOnlyProposals(false);proposalOrigin.current=undefined;requestAnimationFrame(()=>proposeButton.current?.focus());}
  function updateChosen(s:NameSuggestion,value:string|undefined){setProposals(current=>current&&{...current,chosen:withRow(current.chosen,s,value)});}
  // A row applied or discarded by itself leaves the list; the last one closes the proposals.
  function finishRows(done:NameSuggestion[],text:string,rowText:string){
    if(!activeProposals)return;
    const left=suggestions.filter(s=>!done.includes(s));
    if(!left.length){setProposals(undefined);setOnlyProposals(false);setMessage(text,undefined,'info');requestAnimationFrame(()=>{(partsScroll.current?.querySelector<HTMLInputElement>(`input[data-piece-name="${CSS.escape(done[0].ids[0])}"]`)||proposeButton.current)?.focus();});return;}
    setProposals({...dismissRows(activeProposals,done),notice:rowText});focusProposal(done[0].ids[0]);
  }
  function applyRow(s:NameSuggestion){
    if(!orientation||!activeProposals)return;
    const value={[s.ids[0]]:chosen[s.ids[0]]};
    changeFurniture(f=>applyProposals(f,workCode,orientation.orientation,[s],value));
    finishRows([s],'Nombres aplicados en la guía. Guardá la guía para renombrarlos en SketchUp.',`${s.code} aplicada en la guía. Guardá la guía para renombrarla en SketchUp.`);
  }
  function discardRow(s:NameSuggestion){finishRows([s],'Propuestas cerradas. Los nombres aplicados se guardan con la guía.',`${s.code}: propuesta descartada.`);}
  // «Aplicar todas» hace lo que hacía «Confirmar y guardar nombres»: aplica las elegidas y guarda la guía (renombra en SketchUp).
  // After «Aplicar todas» the button comes back once the save is over (it is disabled while busy).
  const focusPropose=useRef(false);
  useEffect(()=>{if(busy||proposals||!focusPropose.current)return;focusPropose.current=false;requestAnimationFrame(()=>proposeButton.current?.focus());},[busy,proposals]);
  async function applyAll(){
    if(!furniture||!orientation||!activeProposals||busy||!issues.picked.length||issueList.length)return;
    const result=applyProposals(furniture,workCode,orientation.orientation,suggestions,activeProposals.chosen);
    if(await save(false,result)){setProposals(undefined);setOnlyProposals(false);focusPropose.current=true;}
  }
  // Another front (marked in the viewer or chosen in the selects) is a guide edit; open proposals are recalculated with it.
  function setFront(reference:NamingOrientation,from:'marcado'|'manual'){
    if(!furniture)return;
    const next:Furniture={...furniture,naming:{...(furniture.naming||{moduleCode:'',bases:[]}),reference:{...reference,confirmed:true}}};
    changeFurniture(f=>({...f,naming:{...(f.naming||{moduleCode:'',bases:[]}),reference:{...reference,confirmed:true}}}));
    if(activeProposals&&orientation){const after=rowSuggestions(next,reference,activeProposals);setProposals({...recalculate(activeProposals,suggestions,after),source:from});}
    setFrontError('');
  }
  function pickFront(id:string,anchor:Vec3){
    if(!furniture)return;
    const base=(orientation||proposeOrientation(furniture)).orientation;
    try{setFront({...base,...frontFromPick(furniture,id,anchor,base.upAxis,markingFront==='back')},'marcado');setMarkingFront('');setMessage(`${markingFront==='back'?'Fondo marcado: el frente es el lado opuesto.':'Frente marcado.'}${activeProposals?' Las propuestas se recalcularon.':''} Guardá la guía para conservarlo.`,undefined,'info');}
    catch(value){setFrontError(value instanceof Error?value.message:String(value));}
  }
  function proposalKey(event:React.KeyboardEvent<HTMLInputElement>,s:NameSuggestion){
    const id=s.ids[0];
    if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();void applyAll();return;}
    if(event.key==='Enter'){event.preventDefault();const inputs=[...(partsScroll.current?.querySelectorAll<HTMLInputElement>('input[data-piece-name]')||[])],next=inputs[inputs.indexOf(event.currentTarget)+(event.shiftKey?-1:1)];next?.focus();next?.select();return;}
    if(event.key==='Escape'&&proposalOrigin.current?.id===id&&chosen[id]!==proposalOrigin.current.value){event.preventDefault();event.stopPropagation();updateChosen(s,proposalOrigin.current.value);}
  }
  function acceptPaintScan(result:unknown,warning?:string){setCatalogRefresh(value=>value+1);if(result){acceptScan(result as Scan);setMessage(warning||'Modelo actualizado. Generá las guías para refrescar las vistas; se conservan los ajustes guardados. Revisá Maderera antes de exportar los TXT.');}else{setProject(undefined);setScan(undefined);setError(warning||'El modelo cambió, pero no se pudo refrescar el análisis. Actualizá desde el modelo antes de generar guías o exportar los TXT.',{label:'Actualizar desde el modelo',kind:'analyze'});}}
  function openPalette(compact=false,catalogId?:string,autoStart=false){
    const reason=blockReason('paint',autoStart);if(reason){setError(`No se puede pintar. ${reason}.`);return;}
    setQuickIntent(undefined);setPaintCatalogId(catalogId);setPaintAutoStart(compact?true:autoStart);setCompactPaint(compact);setShowSmartPaint(true);
  }
  function navigateModule(next:Module):boolean{
    // 0.8.69: mientras vuelve lo que no se guardó se puede cambiar de sección; no lo pidió nadie.
    if(busy&&busy!==RECOVERING){setError('Esperá a que termine la operación actual.');return false;}
    if(workshopDirty||(libraryDirty&&next!=='materials')){const owner:Module=libraryDirty&&next!=='materials'?'materials':'order';setError(`Hay cambios sin guardar en ${moduleLabel(owner)}. ${owner==='order'?'Guardá el borrador o descartalo':'Guardá o cancelá los cambios de la biblioteca'} antes de cambiar de sección.`,owner==='materials'&&!workshopDirty&&destination!=='materials'?{label:`Ir a ${moduleLabel(owner)}`,kind:'module',module:owner}:undefined);return false;}
    if(draftHidden!==null&&next!=='guides'){setError('Aplicá o cancelá la previsualización de piezas ocultas antes de cambiar de sección.');return false;}
    // UX-02: a pending discard confirmation is cancelled (edits kept). UX-14: notices of the previous section go away;
    // an error about a changed model still applies, so it stays.
    setPendingConfirm(undefined);if(!contextChanged)setError('');setMessage('');setToolNotice('');leaveList();if(next==='guides'&&draftHidden===null)setPlanosTab('sheet');setShowWorkshop(false);setShowPaint(false);setShowMaterials(false);setMarkingFront('');setFrontError('');setPicking(undefined);
    setDestination(next);if(next==='furniture'&&scan&&!project&&!userEdited.current){const roots=selectionTargets(picked.paths,scan.tree.roots,ids).ids,open=roots.length?furnitureToOpen(choice.current,ids,roots):[];if(open.length)void generate(open,'furniture',false,picked.paths);}if(next==='materials')setMaterialsVisited(true);
    requestAnimationFrame(()=>{window.scrollTo(0,0);if(!document.querySelector('[aria-modal="true"]'))document.querySelector<HTMLElement>('.ux-module-heading')?.focus({preventScroll:true});});
    return true;
  }
  // 0.8.50: el aviso de cantos abre la ficha del material pintado (o su creación, como canto), no la portada de Materiales.
  function openEdgeMaterial(name:string){if(navigateModule('materials'))setLibraryRequest(previous=>({kind:'model',id:paintedEdgeRef(name),sequence:(previous?.sequence??0)+1}));}
  async function highlightNativePiece(){
    if(!piece)return;
    await run('Resaltando pieza en SketchUp…',async()=>{
      const result=await request<{message?:string}>('piece_highlight',{pieceId:piece.id});setMessage(result.message||'Pieza seleccionada en el modelo de SketchUp.');
    });
  }
  useLayoutEffect(()=>{quickHandler.current=intent=>{
    if(workshopDirty||libraryDirty){setError('Hay cambios de la biblioteca o de una importación sin guardar. Guardalos o cancelalos antes de usar otro acceso rápido.');return;}
    if(busy){setError('Esperá a que termine la operación actual antes de usar otro acceso rápido.');return;}
    if((dirty||draftHidden!==null||contextChanged)&&!['furniture','guides'].includes(intent.action)){setError('Conservá los cambios pendientes y aplicá o cancelá la visibilidad antes de cambiar de herramienta.');return;}
    const refreshed=!!intent.scan&&!dirty&&draftHidden===null;
    if(refreshed)acceptPaintScan(intent.scan,intent.refreshWarning);
    else if(intent.scanRequired){setScan(undefined);setError(intent.refreshWarning||'El modelo cambió. Actualizá desde el modelo antes de continuar.',{label:'Actualizar desde el modelo',kind:'analyze'});return;}
    setError('');setMessage(intent.message||'');
    if(intent.selectionPaths){const paths=intent.selectionPaths,all=wholeModel(((intent.scan||scan) as Scan|undefined)?.tree.roots||[]);setPicked(old=>nextPicked(old,paths,all.length?all:undefined,old.inside));}
    if(['sheet','edge','remove_edge','sample'].includes(intent.action)){
      setShowWorkshop(false);setShowPaint(false);setShowMaterials(false);setQuickIntent(intent);setPaintCatalogId(undefined);setCompactPaint(true);setShowSmartPaint(true);return;
    }
    setShowSmartPaint(false);setQuickIntent(undefined);setShowPaint(false);setShowMaterials(false);
    void request('smart_palette_compact',{compact:false}).catch(()=>{});
    if(intent.action==='order'){setDestination('order');setWorkshopTab('order');setShowWorkshop(false);requestAnimationFrame(()=>window.scrollTo(0,0));return;}
    if(intent.action==='materials'){if(intent.destination==='visuals'){setPaintPieceId(piece?.id);setShowPaint(true);}else{setDestination('materials');setMaterialsVisited(true);}setShowWorkshop(false);requestAnimationFrame(()=>window.scrollTo(0,0));return;}
    if(intent.action==='home'){setDestination('home');setShowWorkshop(false);requestAnimationFrame(()=>window.scrollTo(0,0));return;}
    setDestination(intent.action==='furniture'?'furniture':'guides');
    setShowWorkshop(false);setPieceQuery('');setOnlySelected(false);
    const liveProject=refreshed?undefined:project,liveScan=(intent.scan||scan) as Scan|undefined;
    const paths=intent.selectionPaths?.length?intent.selectionPaths:liveScan?.selected||[];
    const selectedFurniture=liveProject?.furniture.find(f=>paths.some(path=>path===f.id||path.startsWith(f.id+'/')||f.id.startsWith(path+'/')));
    if(selectedFurniture){setFurnitureId(selectedFurniture.id);setPieceId(selectedFurniture.pieces.find(p=>paths.includes(p.id))?.id||'');setNoteId('');setPicking(undefined);}
    else if(!liveProject&&liveScan){const sourceScan=liveScan;const roots=selectionTargets(paths,sourceScan.tree.roots,refreshed?[]:ids).ids;if(roots.length){
      // The scan that came with the shortcut replaced the choice: what counts is the guide saved in it.
      const available=new Set(allIds(sourceScan.tree.roots)),stored=refreshed?openGuide(sourceScan,available):choice.current==='default'?[]:ids;
      const open=stored.length?stored:roots;setIds(open);if(!stored.length)setLeftOut(othersOf(sourceScan.tree.roots,open));setPinned(previous=>[...new Set([...previous,...open])]);if(!dirty)void generate(open,intent.action==='furniture'?'furniture':'guides',false,paths);
    }}
    setMessage(intent.message||(project?'Revisá el mueble y sus piezas. No se aplicaron nombres ni se exportó ningún archivo.':'Elegí el mueble y pulsá Generar guías para revisar nombres, vistas y notas.'));
    requestAnimationFrame(()=>{const target=document.querySelector<HTMLElement>(project?(intent.action==='furniture'?'.parts-config':'.assembly-drawing'):'#furniture-chooser');target?.scrollIntoView({block:'start'});if(intent.action==='furniture'&&project)target?.querySelector<HTMLInputElement>('input[aria-label="Nombre del mueble"]')?.focus({preventScroll:true});});
  };});
  function blockReason(kind:Block,allowLibrary=false):string|undefined{
    if(kind==='nav'&&busy===RECOVERING)return undefined;
    if(busy)return `Esperá a que termine «${busy.replace(/…$/,'')}»`;
    if(kind==='nav')return undefined;
    if(kind==='tools')return scan?undefined:'Esperá a que se analice el modelo abierto';
    // Painting works on the live model with its own per-click inventory, like OpenCutList: it never waits for the analysis or the guide.
    if(kind==='paint')return libraryDirty&&!allowLibrary?'Guardá o cancelá los cambios de Materiales':undefined;
    if(contextChanged)return guideReturned?'Actualizá para seguir':'Volvé al modelo original de la guía';
    // Point 18: saving and exporting rebuild the guide on the live model by id, so an old analysis never blocks them.
    if(draftHidden!==null)return 'Aplicá o cancelá las piezas ocultas';
    if(!project)return 'Primero generá las guías en Muebles';
    return undefined;
  }
  // Maderera and Planos A4 without guides (0.8.60): they are being made, or what is missing to make them.
  const emptyTitle=busy&&ids.length&&!contextChanged?'Armando las guías…':'Primero generá las guías en Muebles';
  const emptyActions=(target:Module)=><div className="empty-actions">{scan&&ids.length?<button type="button" className="primary" disabled={!!busy||contextChanged} onClick={()=>void generate(ids,target)}>Generar {plural(ids.length,'guía','guías')}</button>:!scan&&!contextChanged?<button type="button" className="primary" disabled={!!busy} onClick={()=>void analyze()}>Analizar el modelo</button>:null}<button type="button" onClick={()=>navigateModule('furniture')}>Ir a Muebles</button></div>;
  // 0.8.60: one dark button per section. The other sections have their own; here, the one of the topbar or of the chooser.
  const mainAction=contextChanged?undefined:planos?'export':destination!=='furniture'?undefined:!project||selectionChanged?'generate':'save';
  const saveBlock=blockReason('save'),exportBlock=blockReason('export'),paintBlock=blockReason('paint'),navBlock=blockReason('nav'),toolsBlock=blockReason('tools');
  const guidePending=contextChanged||(modelAnalysisStale&&autoFailed)?'Análisis desactualizado':dirty?'Guía sin guardar':filePending?'Falta guardar el SKP':undefined;
  // Lado de las bisagras elegido en la sesión (FUN-06): de este modelo, no del analizado antes.
  // 0.8.69: el GUID del modelo cambia al guardar el SKP; se olvidan solo al pasar a otro modelo.
  scopeSessionSides(project&&`modelo-${modelTurn.current}`);
  // 0.8.51: «sin guardar» de la guía se ve una sola vez, en la barra de arriba; el punto del riel queda para lo que está en otra sección.
  const pending:Record<Module,string|undefined>={home:undefined,materials:libraryDirty?'Cambios de biblioteca sin guardar':undefined,furniture:guidePending,pieces:undefined,hardware:dirty&&hardwareEdited?'Herrajes sin guardar':undefined,order:workshopDirty?'Biblioteca sin guardar':undefined,guides:guidePending};
  // UX-02: the inline discard confirmation is not a dialog for shortcuts: a shortcut cancels it (edits kept) and acts.
  // UX-14: at most two notices at once, by priority: confirmation, progress, error, outdated analysis, message (they come back later).
  const staleShown=autoFailed&&!contextChanged&&(scan?modelAnalysisStale:scanDeferred&&destination!=='materials');
  const showError=!!error&&!(pendingConfirm&&busy),showStale=staleShown&&[pendingConfirm,busy,showError].filter(Boolean).length<2,showMessage=!!message&&[pendingConfirm,busy,error,showStale].filter(Boolean).length<2;
  const dialogOpen=showSmartPaint||showPhotoMaterial||showPaint||showMaterials||showWorkshop||showCodePlan;
  function runNoticeAction(action:NoticeAction){setError('');setMessage('');if(action.kind==='analyze')void analyze();else if(action.kind==='generate')void generate();else if(action.kind==='save')void save(false,undefined,undefined,true);else if(action.kind==='saveExport')void saveAndExport();else if(action.kind==='workshop')openWorkshop('order');else if(action.module)navigateModule(action.module);}
  // Planos never edits names: its links open the proposals in Muebles (0.8.43: in the table) and «Marcar frente» there.
  function proposeNames(){if(navigateModule('furniture'))openProposals();}
  // 0.8.50 «Ir a corregir» of the sheet: a note opens in Indicaciones; names, codes and grouping are fixed in Muebles.
  function fixElsewhere(place:FixPlace,id:string){
    const target=project?.furniture.find(f=>f.id===id);if(!target)return;
    let selector='textarea[aria-label="Texto de la nota"]';
    if(place.place==='note'){setPicking(undefined);setNoteId(place.noteId);setPieceId(target.notes.find(n=>n.id===place.noteId)?.pieceId||'');}
    else if(place.place==='furniture'){
      if(!navigateModule('furniture'))return;
      setFurnitureId(id);setPieceQuery('');setOnlySelected(false);setOnlyProposals(false);
      const row=place.pieceId&&pieceRows(target).find(r=>r.memberIds.includes(place.pieceId!))?.id;
      selector=place.field==='group'?'input[aria-label="Agrupar componentes iguales"]':place.field==='codes'?'.code-plan-open':row?`input[data-piece-name="${CSS.escape(row)}"]`:'input[aria-label="Nombre del mueble"]';
    }else return;
    requestAnimationFrame(()=>{const control=document.querySelector<HTMLElement>(selector);control?.scrollIntoView({block:'center'});control?.focus({preventScroll:true});});
  }
  function markFrontInMuebles(){if(navigateModule('furniture')){setFrontError('');setMarkingFront('front');}}
  function openWorkshop(tab:'catalog'|'order'){if(toolsBlock){setError(`No se puede abrir la biblioteca del taller. ${toolsBlock}.`);return;}setWorkshopTab(tab);setShowWorkshop(true);}
  // 0.8.26: one compact header. Save options, Plegar, the last notice and help live in «Opciones»; the
  // save state and the block reason stay visible next to the actions.
  const modelName=scan?.tree.modelName||project?.name||'Modelo de SketchUp';
  const projectStatus=contextChanged?'Modelo cambiado':modelAnalysisStale?'Análisis desactualizado':dirty||libraryDirty||workshopDirty?'Sin guardar':filePending?'Falta guardar SKP':project?'Guía en revisión':'Sin guía';
  const projectTone=contextChanged?'error':modelAnalysisStale?'warning':dirty||libraryDirty||workshopDirty||filePending?'pending':project?'ok':'idle';
  const saveState:[string,string,string]|undefined=dirty?['dirty','sin guardar','Guía sin guardar']:filePending?['skp','falta SKP','Falta guardar el archivo SKP']:project?['saved','guardado','Sin cambios pendientes en la guía']:undefined;
  const [optionsOpen,setOptionsOpen]=useState(false),optionsButton=useRef<HTMLButtonElement>(null),optionsPanel=useRef<HTMLDivElement>(null),helpOnOpen=useRef(false);
  useEffect(()=>{
    if(!optionsOpen)return;
    if(helpOnOpen.current){helpOnOpen.current=false;helpTrigger.current?.querySelector<HTMLButtonElement>('.help-trigger')?.click();}
    // Help cards are portaled to <body>: a click inside one keeps the menu open.
    function outside(event:PointerEvent){const target=event.target as Element|null;if(optionsPanel.current?.contains(target)||optionsButton.current?.contains(target)||target?.closest?.('.help-popover'))return;setOptionsOpen(false);}
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[optionsOpen]);
  const helpTrigger=useRef<HTMLSpanElement>(null),diagnosticOutput=useRef<HTMLPreElement>(null),[copyStatus,setCopyStatus]=useState('');
  async function copyDiagnostic(){try{await navigator.clipboard.writeText(diagnostic);setCopyStatus('Diagnóstico copiado. Pegalo en el mensaje de soporte.');}catch{const target=diagnosticOutput.current,selection=window.getSelection();if(target&&selection){const range=document.createRange();range.selectNodeContents(target);selection.removeAllRanges();selection.addRange(range);}setCopyStatus('No se pudo copiar automáticamente: el diagnóstico quedó seleccionado, copialo con Ctrl+C.');}}
  useLayoutEffect(()=>{shortcutHandler.current=event=>{
    const action=shortcutFor(event,dialogOpen);if(!action)return;event.preventDefault();
    if(pendingConfirm)setPendingConfirm(undefined);
    if(action==='save'){if(saveBlock)setError(`No se puede guardar. ${saveBlock}.`);else void save();}
    else if(action==='export'){if(exportBlock)setError(`No se puede exportar. ${exportBlock}.`);else void exportPdf();}
    else if(action==='help'){if(optionsOpen)helpTrigger.current?.querySelector<HTMLButtonElement>('.help-trigger')?.click();else{helpOnOpen.current=true;setOptionsOpen(true);}}
    else navigateModule(action);
  };});
  const palette=showSmartPaint?<SmartPaintPalette quickMode={compactPaint} initialCatalogId={paintCatalogId} autoStart={paintAutoStart} onCreateMaterial={()=>{setQuickIntent(undefined);setPaintAutoStart(false);setShowSmartPaint(false);setPhotoTarget(undefined);setShowPhotoMaterial(true);}} onAssignPhoto={target=>{setQuickIntent(undefined);setPaintAutoStart(false);setShowSmartPaint(false);setPhotoTarget(target);setShowPhotoMaterial(true);}} initialCompact={compactPaint} quickIntent={quickIntent} onApplied={acceptPaintScan} onClose={()=>setShowSmartPaint(false)} onManage={destination=>{setShowSmartPaint(false);if(destination==='catalog'){setDestination('materials');setMaterialsVisited(true);}else{setPaintPieceId(piece?.id);setShowPaint(true);}}}/>:null;
  // 0.9.3: en Muebles van adentro del desplegable; en Planos A4 siguen a la vista.
  const guideTabs=project&&furniture?<nav className="furniture-tabs" aria-label="Guías por mueble">{project.furniture.map(f=><button className={f.id===furniture.id?'active':''} aria-current={f.id===furniture.id?'true':undefined} key={f.id} disabled={!!busy||draftHidden!==null} onClick={()=>{showFurniture(f.id);if(guideList&&listCovers()){setChooserOpen(false);chooserToggle.current?.focus();}}}>{f.name.trim()||'(sin nombre)'}<small>{plural(f.pieces.length,'pieza','piezas')}</small></button>)}</nav>:null;
  return <TextureContext.Provider value={textures}>{showPhotoMaterial&&<PhotoMaterialPanel replacement={photoTarget} initialKind={photoTarget?.kind} onClose={()=>{setShowPhotoMaterial(false);setPhotoTarget(undefined);setPaintAutoStart(false);setShowSmartPaint(true);}} onCreated={(result,options)=>{const assigned=photoTarget?.assign===true;setShowPhotoMaterial(false);setPhotoTarget(undefined);if(assigned&&!options.paint){setCatalogRefresh(value=>value+1);setShowSmartPaint(true);return;}if(result.scan)acceptPaintScan(result.scan,result.refreshWarning);else if(result.refreshWarning)acceptPaintScan(undefined,result.refreshWarning);else setCatalogRefresh(value=>value+1);if(options.paint&&(result.scan||(result as {stale?:boolean}).stale===true)){setQuickIntent(undefined);setPaintCatalogId(result.catalogId);setPaintAutoStart(true);setCompactPaint(true);setShowSmartPaint(true);}else{setShowSmartPaint(false);setDestination('materials');setMaterialsVisited(true);}}}/>} {palette}<div className={`ux-shell destination-${destination}`} hidden={showSmartPaint}>
    <a className="ux-skip" href="#module-content">Ir al contenido</a>
    <nav className="ux-rail" aria-label="Módulos de Planos Santo"><div className="ux-brand" title="Planos Santo">S<span>PLANOS</span></div>{modules.map(([id,label,description])=>{const shortcut=(moduleShortcuts as string[]).indexOf(id)+1,keys=shortcut?`Alt+${shortcut}`:undefined;return <button key={id} type="button" aria-current={destination===id?'page':undefined} aria-keyshortcuts={keys} aria-describedby={[pending[id]&&`rail-pending-${id}`,navBlock&&'rail-block-reason'].filter(Boolean).join(' ')||undefined} aria-disabled={navBlock?true:undefined} title={[description,pending[id],navBlock,keys].filter(Boolean).join(' · ')} onClick={()=>navigateModule(id)}><ModuleIcon name={id}/><span>{label}</span>{pending[id]&&<>{pending[id]!==guidePending&&<span className="ux-rail-badge" aria-hidden="true"/>}<span id={`rail-pending-${id}`} hidden>{pending[id]}</span></>}</button>;})}<span id="rail-block-reason" className="sr-only">{navBlock}</span><div className="ux-rail-divider"/><button type="button" title={paintBlock?`Pintar: ${paintBlock}`:'Pintar placas y cantos con la herramienta rápida en SketchUp'} aria-disabled={paintBlock?true:undefined} aria-describedby={paintBlock?'rail-paint-reason':undefined} onClick={()=>{if(paintBlock){setError(`No se puede pintar. ${paintBlock}`);return;}void run('Activando pintura en el modelo…',async()=>{const result=await request<{error?:string;toggleOff?:boolean}>('paint_in_view');if(result.error)throw new Error(result.error);showToolNotice(result.toggleOff?'Pintura terminada.':'Pintura activa en SketchUp. Usá la tira rápida para elegir placa o canto.');});}}><ModuleIcon name="paint"/><span>Pintar</span><span id="rail-paint-reason" className="sr-only">{paintBlock}</span></button><button type="button" disabled={!!busy} title="Dibujar una pieza nueva en SketchUp: esquina, rectángulo y espesor, con el mouse o medidas exactas" onClick={()=>void run('Activando Dibujar pieza…',async()=>{await request('create_component');showToolNotice('Dibujar pieza activa en SketchUp: marcá la primera esquina, después el rectángulo y el espesor. Las medidas exactas van en la casilla Medidas; Esc cancela.');})}><ModuleIcon name="component"/><span>Dibujar pieza</span></button><span className="ux-offline">LOCAL<br/>SIN NUBE</span></nav>
    <div className="ux-stage"><header className="ux-topbar"><img className="ux-corporate-logo" src={`data:image/svg+xml;base64,${brandLogo}`} alt="Santo Carpintero · Amoblamientos"/><div className="ux-head-module"><span className="ux-breadcrumb">Planos Santo<span aria-hidden="true">/</span></span><h1 className="ux-module-heading" tabIndex={-1}>{moduleLabel(destination)}</h1></div><div className="ux-project-chip" data-tone={projectTone} title={[modelName,`v${version} en prueba`,projectStatus,dirty&&copiedAt&&`Copia en esta computadora: ${copyTime(copiedAt)}`,exportBlock].filter(Boolean).join(' · ')}><span className="ux-project-dot" aria-hidden="true"/><span className="ux-project-text"><span className="ux-project-name"><span>{modelName}</span><em className="ux-version-chip" title={`Versión ${version} en prueba. Extensión candidata: instalación y revisión visual pendientes en SketchUp 2026 Windows; SketchUp 2022 sin probar.`}>v{version} · en prueba</em></span><span className="ux-project-status"><strong>{projectStatus}</strong>{exportBlock&&<span className="ux-block-reason"><span aria-hidden="true">· </span><span id="export-block-reason">{exportBlock}</span></span>}</span></span></div><div className="ux-document-actions" role="group" aria-label="Guardar y exportar"><span className="ux-save-group"><button type="button" className={`ux-save-button${mainAction==='save'?' primary':''}`} disabled={!!saveBlock} aria-keyshortcuts="Control+S" aria-describedby={[saveState&&'save-state',saveBlock&&'export-block-reason'].filter(Boolean).join(' ')||undefined} title={saveBlock?`Guardar guía: ${saveBlock}`:`Guardar guía${saveSkp?' y archivo SKP':' en el modelo abierto'} · Ctrl+S`} onClick={()=>void save()}>Guardar guía</button>{saveState&&<span id="save-state" className="sr-only" data-state={saveState[0]}>{saveState[1]}</span>}</span><button type="button" className={`ux-export-button${mainAction==='export'?' primary':''}`} disabled={!!exportBlock} aria-keyshortcuts="Control+Shift+E" aria-describedby={exportBlock?'export-block-reason':undefined} title={exportBlock?`Exportar PDF A4: ${exportBlock}`:`Exportar PDF A4${project&&project.furniture.length>1?` con los ${project.furniture.length} muebles`:''} · Ctrl+Shift+E`} onClick={()=>void exportPdf()}>Exportar PDF A4</button>{contextChanged&&<button type="button" className="primary" disabled={!!busy} onClick={()=>void analyze()}>Actualizar desde el modelo</button>}<TextZoomControl/><div className="ux-options" onKeyDown={event=>{if(event.key==='Escape'&&optionsOpen){event.preventDefault();event.stopPropagation();setOptionsOpen(false);optionsButton.current?.focus();}}}><button ref={optionsButton} type="button" className="ux-options-toggle" aria-expanded={optionsOpen} aria-controls="ux-options-panel" aria-label="Opciones: modelo, guardado, ventana y ayuda" title="Actualizar desde el modelo, opciones de guardado, Plegar, último aviso y ayuda (?)" onClick={()=>setOptionsOpen(open=>!open)}><span aria-hidden="true">⋯</span> Opciones{lastNotice&&lastNotice.tone!=='success'&&<span className="ux-options-dot" data-tone={lastNotice.tone} aria-hidden="true"/>}</button>{optionsOpen&&<div ref={optionsPanel} id="ux-options-panel" className="ux-options-panel" role="group" aria-label="Opciones del modelo, guardado, ventana y ayuda"><div className="ux-options-model"><button type="button" disabled={!!busy} title="Vuelve a leer SketchUp y rehace la guía con tus cambios" onClick={updateFromOptions}>Actualizar desde el modelo</button><p>Se actualiza solo. Usalo si algo no coincide con SketchUp.</p></div><fieldset className="ux-save-options"><legend>Opciones de guardado</legend><label><input type="checkbox" checked={printMaterials} onChange={e=>setPrintMaterials(e.target.checked)}/> Imprimir placa y cantos de cada pieza (según Maderera)</label><p>Lo que Maderera todavía no resuelve sale «pendiente en Maderera».</p><label><input type="checkbox" checked={printAssembly} onChange={e=>{setPrintAssembly(e.target.checked);saveAssembly(e.target.checked);}}/> Sumar la hoja de armado (tornillos de cada unión)</label><label><input type="checkbox" disabled={!!busy} checked={saveSkp} onChange={e=>setSaveSkp(e.target.checked)}/> Guardar también el archivo SKP</label><label><input type="checkbox" disabled={!!busy} checked={syncNames} onChange={e=>setSyncNames(e.target.checked)}/> Sincronizar nombres de grupos y piezas en SketchUp</label><button type="button" disabled={!!saveBlock} title={saveBlock?`Guardar y cerrar: ${saveBlock}`:undefined} onClick={()=>void save(true)}>Guardar y cerrar</button></fieldset><div className="ux-options-row"><span>Ventana de Planos Santo</span><button type="button" className="ux-fold" aria-pressed={windowFolded} disabled={!!busy} title={windowFolded?'Volver al tamaño anterior de la ventana':'Achicar esta ventana y volver al modelo de SketchUp'} onClick={()=>void toggleWindowFold()}>{windowFolded?'Desplegar':'Plegar'}</button></div>{lastNotice&&<section className="ux-last-notice" aria-labelledby="ux-last-notice-title"><h2 id="ux-last-notice-title">Último aviso <span>{lastNotice.time}</span></h2><p className={lastNotice.tone==='error'?'error':lastNotice.tone==='warning'?'warning':'success'}>{lastNotice.text}</p></section>}<div className="ux-options-help"><span ref={helpTrigger} className="ux-help-shortcuts"><HelpPopover title="Atajos y diagnóstico" label="Atajos y diagnóstico"><h3>Atajos de teclado</h3><dl className="ux-shortcuts">{moduleShortcuts.map((id,index)=><div key={id}><dt><kbd>Alt</kbd>+<kbd>{index+1}</kbd></dt><dd>{moduleLabel(id)}</dd></div>)}<div><dt><kbd>Ctrl</kbd>+<kbd>S</kbd></dt><dd>Guardar guía</dd></div><div><dt><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd></dt><dd>Exportar PDF A4</dd></div><div><dt><kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>−</kbd></dt><dd>Agrandar o achicar la letra</dd></div><div><dt><kbd>Ctrl</kbd>+<kbd>0</kbd></dt><dd>Letra al 100 %</dd></div><div><dt><kbd>Escape</kbd></dt><dd>Cancelar o cerrar</dd></div><div><dt><kbd>?</kbd></dt><dd>Abrir esta ayuda</dd></div></dl><p>No actúan con un diálogo abierto. Ctrl+S y Ctrl+Shift+E funcionan desde cualquier campo. Alt+1 a Alt+7 no actúan en notas, listas ni menús; ? tampoco en los campos de texto, para que puedas escribirlo.</p><h3>Si necesitás ayuda con un error</h3><p>El diagnóstico muestra la versión instalada. No envía tu modelo.</p><div className="ux-diagnostic-actions"><button type="button" disabled={!!busy} onClick={()=>{setCopyStatus('');void run('Comprobando instalación…',async()=>{const result=await request('diagnostic');setDiagnostic(JSON.stringify(result,null,2));});}}>Ver diagnóstico</button>{diagnostic&&<button type="button" onClick={()=>void copyDiagnostic()}>Copiar diagnóstico</button>}</div>{diagnostic&&<pre ref={diagnosticOutput} className="ux-diagnostic" tabIndex={0} aria-label="Diagnóstico de la instalación">{diagnostic}</pre>}<span role="status" className="ux-copy-status">{copyStatus}</span></HelpPopover></span><HelpPopover title="Guardar guía" label="Guardar guía"><p>Guarda nombres, notas y ajustes dentro del archivo SketchUp, junto con los cambios que tenga el modelo abierto.</p><p>Si el archivo es nuevo, SketchUp te pide dónde guardarlo. Si cancelás, falta guardar el SKP para conservar la guía al cerrar.</p><p>Guardar SKP conserva también los demás cambios del modelo abierto. Ctrl+Z deshace el guardado de guía y nombres en el modelo.</p><p>Sincronizar nombres: si una pieza aparece en varios cajones compartidos, todas sus apariciones deben tener el mismo nombre. Para usar nombres distintos solo en el plano, desactivá la sincronización.</p><p>Con «Imprimir placa y cantos» cada pieza lleva la placa y los cantos que arma Maderera con lo pintado en el modelo. Lo que Maderera todavía no resuelve sale «pendiente en Maderera»; las piezas que quedan fuera de Maderera se imprimen sin material.</p></HelpPopover><HelpPopover title="PDF para imprimir" label="PDF para imprimir"><p>Exporta todas las guías generadas: una hoja A4 horizontal por mueble, con piezas, medidas y flechas.</p><p>Si algo no cabe o una nota perdió su destino, te indica qué corregir. Al imprimir, elegí tamaño real o 100 %.</p></HelpPopover></div></div>}</div></div></header>
    <div id="module-content" className="offline-app">


    {edgeMenu&&(()=>{const row=rows.find(item=>item.id===edgeMenu.row),cut=edgePieces?.get(edgeMenu.id);return row&&cut&&<EdgeMenu key={edgeMenu.id} code={row.code} name={row.name} pieceId={edgeMenu.id} dimensions={listedMeasures(row)} piece={cut} anchor={edgeMenu.trigger} onClose={()=>{setEdgeMenu(undefined);edgeMenu.trigger.focus();}} onApplied={text=>{setEdgeMenu(undefined);setMessage(text);}}/>;})()}
    {showCodePlan&&furniture&&<CodePlanDialog furniture={withCutSides(furniture,edgePieces)} unsaved={unsavedCodes[furniture.id]||NO_UNSAVED_CODES} references={previewReferences} loadReferences={()=>request<PartialReferences>('order_references_partial').then(result=>result.references)} onClose={()=>{setShowCodePlan(false);codePlanTrigger.current?.focus();}} onApply={(codes,renumber)=>{changeFurniture(f=>({...f,pieces:f.pieces.map(p=>codes[p.id]?{...p,code:codes[p.id]}:p)}));if(renumber)setRenumbered(old=>new Set([...old,furniture.id]));setShowCodePlan(false);codePlanTrigger.current?.focus();setMessage('Códigos aplicados. Guardá la guía para conservarlos.');}}/>}
    {showWorkshop&&<WorkshopPanel initialCatalogId={catalogFocus} initialTab={workshopTab} windowGuide={windowGuide} modelReads={modelReads} onRefresh={refreshModel} model={controlModel} onDirtyChange={setWorkshopDirty} onClose={()=>{setShowWorkshop(false);setCatalogRefresh(value=>value+1);workshopTrigger.current?.focus();}}/>}
    {showPaint&&<PaintPanel initialPieceId={paintPieceId} onClose={()=>{setShowPaint(false);paintTrigger.current?.focus();}} onApplied={acceptPaintScan}/>}
    {showMaterials&&<MaterialReview onClose={()=>{setShowMaterials(false);materialTrigger.current?.focus();}}/>}

    <div className="ux-stale-slot" hidden={!showStale}><StaleBanner stale={staleShown&&!!scan} deferred={staleShown&&!scan} busy={!!busy} keepEdits={dirty&&!!project} onStaleChange={analysisChanged} onReanalyze={()=>void(project?updateKeeping():analyze())} onDiscard={()=>askDiscard('Descartar cambios y actualizar desde el modelo','Descartar y actualizar',()=>void analyze(undefined,true))}/></div>
    <div className="ux-notices">{pendingConfirm&&<div role="alertdialog" aria-modal="false" aria-labelledby="ux-confirm-title" aria-describedby="ux-confirm-detail" className={`ux-confirm${pendingConfirm.keep?' ux-confirm-keep':''}`} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeConfirm(false);}}}><div><strong id="ux-confirm-title">{pendingConfirm.title}</strong><p id="ux-confirm-detail">{pendingConfirm.detail}</p></div><div className="ux-confirm-actions"><button ref={confirmCancel} type="button" onClick={()=>closeConfirm(false)}>{pendingConfirm.cancel||'Seguir editando'}</button><button type="button" className={pendingConfirm.keep?'ux-confirm-discard':'danger'} onClick={()=>closeConfirm(true)}>{pendingConfirm.confirmLabel}</button>{pendingConfirm.keep&&<button ref={confirmKeep} type="button" className="primary" onClick={()=>closeConfirm('keep')}>{pendingConfirm.keep.label}</button>}</div></div>}
    {busy&&<div role="status" className="status ux-busy"><span className="ux-spinner" aria-hidden="true"/><span>{busy}</span>{elapsed>=2&&<span className="ux-busy-time" aria-hidden="true"> · {elapsed} s</span>}</div>}
    {showError&&<div role="alert" className="error ux-notice"><span>{error}</span>{errorAction&&<button type="button" className="ux-notice-action" onClick={()=>runNoticeAction(errorAction)}>{errorAction.label}</button>}<button type="button" className="ux-notice-close" aria-label="Cerrar aviso" title="Cerrar aviso" onClick={()=>setError('')}>×</button></div>}
    {showMessage&&<div role="status" className={`${messageTone==='warning'?'warning':'success'} ux-notice`} data-tone={messageTone} onPointerEnter={()=>setNoticeHold(true)} onPointerLeave={()=>setNoticeHold(false)} onFocus={()=>setNoticeHold(true)} onBlur={()=>setNoticeHold(false)}><span>{message}</span>{messageAction&&<button type="button" className="ux-notice-action" onClick={()=>runNoticeAction(messageAction)}>{messageAction.label}</button>}{exportedNotice&&exportedNotice.text===message&&<ExportOpenActions file={exportedNotice.file} className="ux-notice-action" onError={text=>setError(text)}/>}<button type="button" className="ux-notice-close" aria-label="Cerrar aviso" title="Cerrar aviso" onClick={()=>{setMessage('');setNoticeHold(false);}}>×</button></div>}</div>
    {toolNotice&&<div role="status" className="ux-toast"><span>{toolNotice}</span><button type="button" className="ux-notice-close" aria-label="Cerrar aviso" title="Cerrar aviso" onClick={()=>setToolNotice('')}>×</button></div>}
    {materialsVisited&&<div className="ux-materials-content" hidden={destination!=='materials'}><MaterialLibraryPanel tools={<MaterialToolsMenu><button ref={workshopTrigger} disabled={!!toolsBlock} onClick={()=>openWorkshop('catalog')}>Compatibilidades y variantes</button><button ref={materialTrigger} disabled={!!toolsBlock} onClick={()=>setShowMaterials(true)}>Informe de materiales y cantos</button><button ref={paintTrigger} disabled={!!paintBlock} onClick={()=>{setPaintPieceId(piece?.id);setShowPaint(true);}}>Asignar materiales por caras</button><button ref={smartPaintTrigger} disabled={!!paintBlock} onClick={()=>openPalette(false)}>Ajustes avanzados de pintura</button></MaterialToolsMenu>} initialModelMaterialId={libraryRequest?.kind==='model'?libraryRequest.id:undefined} initialCatalogId={libraryRequest?.kind==='catalog'?libraryRequest.id:undefined} navigationRequestKey={libraryRequest?.sequence} refreshKey={catalogRefresh} onApplied={acceptPaintScan} onEdit={id=>{setCatalogFocus(id);setWorkshopTab('catalog');setShowWorkshop(true);}} onPaint={(id,autoStart)=>openPalette(true,id,autoStart)} onDirtyChange={setLibraryDirty} onChanged={text=>setMessage(text||'',undefined,text?'warning':undefined)}/></div>}
    {recovery&&!recovery.auto&&!contextChanged&&destination!=='materials'&&<RecoveryNotice state={recovery} busy={!!busy} onRecover={acceptRecovery} onDiscard={discardRecovery} onClose={()=>setRecovery(undefined)}/>}
    {offerShown&&scan&&<SelectionNotice offer={offerShown} text={offerScopeText(offerShown,scan.tree.roots,project?project.furniture.map(f=>(f.groupName??f.name).trim()||'Sin nombre'):nodeNames(scan.tree.roots,scopeIds))} busy={!!busy||draftHidden!==null} onGenerate={()=>askScope(offerShown)} onAdd={project&&offerShown.extra?()=>void addFurniture(offerShown.ids):undefined} onKeep={keepScope}/>}
    {project&&!offerShown&&!contextChanged&&['order','pieces','hardware','guides'].includes(destination)&&<MissingFurniture nodes={missingFurniture} busy={!!busy||draftHidden!==null} onAdd={ids=>void addFurniture(ids)} onLeave={ids=>setLeftOut(old=>[...old,...ids])} onChoose={()=>{openList.current=navigateModule('furniture');}}/>}
    {destination==='order'&&!project&&<section className="cutlist cutlist-empty ux-order-empty" aria-labelledby="ux-order-empty-title"><span className="eyebrow">MADERERA</span><h2 id="ux-order-empty-title">{emptyTitle}</h2><p>La maderera optimiza las placas de los muebles generados.</p>{emptyActions('order')}</section>}
    {destination==='order'&&project&&!contextChanged&&<MeasuresNotice all={measures.all} busy={!!busy} onReview={id=>{if(navigateModule('furniture'))showFurniture(id);}}/>}
    {destination==='order'&&project&&<section className="ux-order-content" aria-label="Maderera"><PageHeader quiet className="ux-module-intro" title="Placas del proyecto para la maderera"/><WorkshopPanel modelReads={modelReads} onEditMaterial={id=>{if(!navigateModule('materials'))return;setLibraryRequest(previous=>({kind:'catalog',id,sequence:(previous?.sequence??0)+1}));}} onShowPiece={pieceId=>{if(navigateModule('pieces'))setPieceTarget(previous=>({pieceId,sequence:(previous?.sequence??0)+1}));}} onGoToFurniture={()=>navigateModule('furniture')} embedded initialTab="order" onRefresh={refreshModel} model={controlModel} windowGuide={windowGuide} optimizationTarget={optimizationTarget} onOpenMaterial={id=>{if(!navigateModule('materials'))return;setLibraryRequest(previous=>({kind:'model',id,sequence:(previous?.sequence??0)+1}));}} onDirtyChange={setWorkshopDirty} onClose={()=>{setWorkshopDirty(false);setDestination('home');}}/></section>}
    {destination==='hardware'&&<HardwarePanel ready={!!project} load={loadCutlist} onRefresh={refreshModel} furniture={project?.furniture} unsaved={dirty&&hardwareEdited} onGoToFurniture={()=>navigateModule('furniture')} onChangeManual={(id,hardware)=>{setProject(previous=>previous&&{...previous,furniture:previous.furniture.map(f=>f.id===id?{...f,hardware}:f)});setHardwareEdited(true);markDirty();}} onChangeWithoutHandle={(id,withoutHandle)=>{setProject(previous=>previous&&{...previous,furniture:previous.furniture.map(f=>f.id===id?{...f,withoutHandle}:f)});setHardwareEdited(true);markDirty();}} onChangeHingeHoles={(id,hingeHoles)=>{setProject(previous=>previous&&{...previous,furniture:previous.furniture.map(f=>f.id===id?{...f,hingeHoles}:f)});setHardwareEdited(true);markDirty();}} onEditMaterial={id=>{if(!navigateModule('materials'))return;setLibraryRequest(previous=>({kind:'catalog',id,sequence:(previous?.sequence??0)+1}));}}/>}
    {destination==='pieces'&&<CutlistView target={pieceTarget} onTargetShown={()=>setPieceTarget(undefined)} load={loadCutlist} outOfDate={readFailed} onRefresh={refreshModel} saveObra={saveObra} onGoToHardware={()=>navigateModule('hardware')} onOpenMaterials={openEdgeMaterial} obraFurniture={project?.furniture} onOptimizeMaterial={(catalogId,thicknessMm)=>{if(navigateModule('order'))setOptimizationTarget(previous=>({catalogId,thicknessMm,sequence:(previous?.sequence??0)+1}));}} ready={!!project} onGoToFurniture={id=>{if(navigateModule('furniture')&&id&&project?.furniture.some(f=>f.id===id)){setFurnitureId(id);setPieceId('');setNoteId('');}}} onEditMaterial={id=>{if(!navigateModule('materials'))return;setLibraryRequest(previous=>({kind:'catalog',id,sequence:(previous?.sequence??0)+1}));}} onCreateMaterial={id=>{if(!navigateModule('materials'))return;setLibraryRequest(previous=>({kind:'model',id,sequence:(previous?.sequence??0)+1}));}}/>}
    <main hidden={destination==='materials'||destination==='order'||destination==='pieces'||destination==='hardware'} className={`editor-main ${planos?'furniture-hidden':''} ${guideList?`chooser-collapsible${chooserOpen?' chooser-shown':''}`:''}`}>
      <aside id="furniture-chooser" className={`left-panel${guideList?` chooser-drawer${chooserOpen?' is-open':''}`:''}`} hidden={planos} onKeyDown={event=>{if(event.key!=='Escape'||event.defaultPrevented)return;if(guideList?chooserOpen:startList&&!!(event.target as Element).closest('.tree,.chooser-toggle')){event.preventDefault();if(guideList)toggleChooser(false);else toggleStartList(false);}}}>{guideList&&<><h2 className="furniture-list-title">En la guía</h2>{guideTabs}</>}<div className="section-heading"><h2>Elegí los muebles</h2><HelpPopover title="Elegir muebles"><p>Se trabaja con lo que está seleccionado en SketchUp, incluso dentro de otro grupo. Sin nada seleccionado, con todo el modelo. Si ya hay una guía y seleccionás otra cosa, un aviso te deja volver a generar.</p><p>Marcar todos elige los grupos padres que contienen piezas.</p><p>Arriba van los seleccionados en SketchUp y los elegidos; el resto del modelo queda plegado abajo. Grupos y piezas sueltas van en listas separadas. Abrí «Ver contenido» para elegir un mueble interno. No se incluye al mismo tiempo un grupo y su descendiente. Los ocultos quedan identificados para que los revises.</p><p>Abreviatura de la obra: dos o tres caracteres, por ejemplo VF o VFU = Vestuarios de Fútbol. El módulo se toma de M01, M02… en el nombre del grupo. Al cambiarla se recalculan los nombres propuestos.</p></HelpPopover></div><div className="naming-settings"><label>Abreviatura de la obra<input aria-label="Abreviatura de la obra" value={workCodeInput} maxLength={3} placeholder="VF" onChange={e=>setCode(e.target.value)}/></label>{namingNotices(workCodeInput).map(text=><p className="warning" role="status" key={text}>{text}</p>)}</div><div className="scope-buttons"><button disabled={!!busy} onClick={()=>void analyze('all')}>Marcar todos</button><button disabled={!!busy} onClick={takeSelection}>Usar selección de SketchUp</button></div>
        {!guideList&&scan&&<button ref={listToggle} type="button" className="chooser-toggle" aria-expanded={startList} aria-controls="furniture-tree" title={startList?'Cerrar la lista':'Abrir la lista'} onClick={()=>toggleStartList()}><span className="chooser-name">{listed.name}</span>{listed.more&&<>{' '}<small>{listed.more}</small></>}<span className="chooser-caret" aria-hidden="true"/></button>}
        <div id="furniture-tree" className="tree" hidden={!guideList&&!!scan&&!startList}>{scan?scan.tree.roots.some(node=>countPieces(node)>0)?<>
          <section className="tree-section tree-selected" aria-labelledby="tree-selected-title"><h3 id="tree-selected-title">Seleccionados</h3><p className="tree-status">{pickedCount?`${pickedCount} en la selección de SketchUp`:`Nada seleccionado en SketchUp${!project&&sameIds(ids,wholeModel(scan.tree.roots))?': va todo el modelo':''}`}</p>
            {chooser.top.groups.length+chooser.top.loose.length?chooserList(chooser.top,'seleccionados'):<p className="hint tree-hint">Seleccioná muebles en SketchUp o abrí el resto del modelo.</p>}
          </section>
          {chooser.restCount>0&&<details className="tree-section tree-rest"><summary>Resto del modelo ({chooser.restCount}){restChosen>0&&<small> · {plural(restChosen,'elegido','elegidos')}</small>}</summary>{chooserList(chooser.rest,'del resto del modelo')}</details>}
        </>:<p className="hint tree-empty">No encontramos grupos ni componentes con piezas en este modelo. Agrupá las placas en SketchUp: la lista se actualiza sola.</p>:busy?<p className="hint tree-empty">Analizando modelo…</p>:<button type="button" className="wide" onClick={()=>void analyze()}>Analizar el modelo</button>}</div>
        {scan?.tree.warnings.map(w=><p className="warning" key={w}>{w}</p>)}
        <button className={mainAction==='generate'?'primary wide':'wide'} disabled={!!busy||!scan||!ids.length} onClick={()=>{leaveList();void generate(ids);}}>Generar guías ({ids.length})</button>
      </aside>
      <section className="workspace">
        {destination==='home'?<div className="ux-home"><div className="ux-current-job"><span>TRABAJO ACTUAL</span><strong>{project?modelName:scan?.tree.modelName||'Esperando el modelo abierto'}</strong><p>{project?`${plural(project.furniture.length,'mueble','muebles')} · ${plural(project.furniture.reduce((sum,f)=>sum+f.pieces.length,0),'pieza','piezas')} en revisión`:ids.length?`${plural(ids.length,'mueble seleccionado','muebles seleccionados')} para generar`:'Ningún mueble seleccionado'}</p><button className="primary" disabled={!!busy||!scan} onClick={()=>navigateModule(project?'guides':'furniture')}>{project?'Continuar con los planos':'Revisar muebles seleccionados'}</button></div><div className="ux-next-steps">{modules.filter(([id])=>id!=='home').map(([id,label],index)=><button key={id} type="button" onClick={()=>navigateModule(id)}><ModuleIcon name={id}/><strong>{index+1}. {label}</strong><span>{moduleSteps[id]}</span></button>)}</div></div>:furniture&&project?<>
          <div className="furniture-bar">{guideList?<button ref={chooserToggle} type="button" className="chooser-toggle" aria-expanded={chooserOpen} aria-controls="furniture-chooser" title={chooserOpen?'Cerrar la lista':'Abrir la lista'} onKeyDown={event=>{if(event.key==='Escape'&&chooserOpen&&!event.defaultPrevented){event.preventDefault();toggleChooser(false);}}} onClick={()=>toggleChooser()}><span className="sr-only">Elegir muebles: </span><span className="chooser-name">{furniture.name.trim()||'(sin nombre)'}</span>{' '}<small>{project.furniture.indexOf(furniture)+1} de {project.furniture.length}</small><span className="chooser-caret" aria-hidden="true"/></button>:guideTabs}</div>
          <PageHeader quiet className="guide-heading" title={furniture.name.trim()||'(sin nombre)'} subtitle={<span className="piece-count">{plural(furniture.pieces.length,'pieza','piezas')}{project.furniture.length>1&&` · mueble ${project.furniture.indexOf(furniture)+1} de ${project.furniture.length}`}</span>}/>
          {selectionChanged&&!ids.length&&<div className="selection-notice" role="status">No hay muebles elegidos: la guía conserva los anteriores hasta que marques alguno.</div>}
          <div className="assembly-layout">
            <div className="assembly-drawing">
              {planos?<><div className="planos-tabs" role="tablist" aria-label="Planos A4">{([['sheet','Hoja A4'],['adjust','Ajustar vistas']] as const).map(([id,label])=><button key={id} type="button" role="tab" id={`planos-tab-${id}`} aria-selected={planosTab===id} aria-controls={`planos-panel-${id}`} tabIndex={planosTab===id?0:-1} onKeyDown={planosTabKeys} onClick={()=>setPlanosTab(id)}>{label}{id==='sheet'&&sheetProblem&&<span className="planos-tab-alert" aria-hidden="true"/>}</button>)}</div>
              <div role="tabpanel" id="planos-panel-sheet" aria-labelledby="planos-tab-sheet" className="planos-panel planos-panel-sheet" hidden={planosTab!=='sheet'}>{sheetPreviewProject&&<>{printMaterials&&previewReferenceError&&<div className="warning ux-sheet-notice" role="status">{needsSavedGuide(previewReferenceError)?<><span>Para imprimir placa y cantos, guardá la guía.</span><button type="button" disabled={!!saveBlock} onClick={()=>void save()}>Guardar guía</button></>:<><span>Hoja sin placa ni cantos: Maderera no pudo leer las placas. {previewReferenceError}</span><button type="button" onClick={()=>openWorkshop('order')}>Abrir Maderera</button></>}</div>}{edgesError&&!contextChanged&&!modelAnalysisStale&&<div className="warning ux-sheet-notice" role="status"><span>{CUT_SIDES_NOTICE}</span><button type="button" disabled={!!busy} onClick={()=>setEdgesRetry(value=>value+1)}>Reintentar</button></div>}<A4SheetPreview reading={!edgePieces&&!edgesError&&!contextChanged} project={sheetPreviewProject} guideCount={project.furniture.length} orderFailed={printMaterials&&!!previewReferenceError} onFixElsewhere={fixElsewhere} onReveal={revealAdjust} onProblem={setSheetProblem} textures={textures} hardware={a4Hardware} activeFurnitureId={furniture.id} references={printMaterials?previewReferences:undefined} pending={printMaterials?previewPending:undefined} disabled={draftHidden!==null||contextChanged||modelAnalysisStale||(printMaterials&&!previewReferences&&!previewReferenceError)} pendingReason={draftHidden!==null?'Aplicá o cancelá las piezas ocultas para actualizar la hoja.':contextChanged?'Volvé al modelo de la guía para revisar la hoja.':printMaterials&&!previewReferences&&!previewReferenceError?'Leyendo placa y cantos de Maderera…':undefined}/>{LABELS_ENABLED&&<LabelsPanel project={project} references={printMaterials?previewReferences:undefined} pending={printMaterials?previewPending:undefined} disabled={draftHidden!==null||contextChanged||modelAnalysisStale||(printMaterials&&!previewReferences&&!previewReferenceError)}/>}</>}</div>
              <div role="tabpanel" id="planos-panel-adjust" aria-labelledby="planos-tab-adjust" className="planos-panel planos-panel-adjust" hidden={planosTab!=='adjust'}>{sheetProblem&&<p className="warning planos-sheet-alert" role="status">{(scene&&blockingWarnings(scene.warnings).join(' '))||'La hoja A4 necesita un ajuste.'} <button type="button" className="link-button" onClick={()=>setPlanosTab('sheet')}>Ver la hoja</button></p>}
              <section className={`view ${picking?'picking':''}`} aria-label="Visor del mueble">
                <div className="view-toolbar"><ViewModeSwitch furniture={furniture} view={view} disabled={!!busy||draftHidden!==null} onChange={next=>changeFurniture(()=>next)} onView={setView}/><HelpPopover title="Vistas configurables"><h3>Exterior e interior</h3><p>Las dos vistas miran el frente del mueble (el marcado en Muebles o, si no se marcó, el propuesto). Interior muestra el mismo frente sin puertas ni frentes de cajón para ver el armado, y permite ocultar otras piezas de forma individual. Lo que elegís es lo que ves y lo que se imprime. Con una sola vista, el dibujo usa todo el ancho de la hoja y lleva las cotas; con «Exterior + interior», las cotas totales van en la exterior y el visor muestra una vista por vez.</p><p>Girar o quitar piezas en el plano nunca cambia la geometría ni la visibilidad del modelo original. Si solo se imprime Interior, la nota de una pieza oculta sale sin flecha, con su texto en la lista.</p><h3>Zoom</h3><p>Ajusta el tamaño del dibujo en la guía y en el PDF. Si una pieza sale del encuadre, bajá el zoom antes de exportar.</p><p>El visor muestra la vista tal como sale en la hoja A4: lo que ves es lo que se imprime.</p><h3>Cotas</h3><p>Por defecto se acotan el alto, el ancho y la profundidad totales del mueble armado, por fuera del dibujo. Las cotas de cada pieza empiezan ocultas: activalas en «Mostrar u ocultar cotas». Cada medida de largo o ancho se acota una sola vez por mueble aunque se repita en varias piezas. Todas las piezas y sus medidas se conservan en el listado; el espesor se consulta en la tabla.</p><p>Podés mover u ocultar cotas. Si no caben legiblemente en la A4, se indica qué corregir antes de exportar.</p></HelpPopover><button className="highlight-toggle" disabled={!!busy||!piece} aria-pressed={highlight} onClick={()=>setHighlight(v=>!v)}>Resaltar pieza</button><button disabled={!!busy||!piece||contextChanged||modelAnalysisStale} onClick={()=>void highlightNativePiece()}>Resaltar en SketchUp</button></div>
                <div className="viewer-tools" role="group" aria-label="Herramienta del plano">{([['select','Seleccionar piezas','Seleccionar'],['orbit','Rotar con el mouse','Rotar'],['dimensions','Mover cotas','Mover cotas']] as const).map(([value,label,text])=><button key={value} disabled={!!busy||(draftHidden!==null&&value!=='select')} aria-label={label} aria-pressed={tool===value&&!picking} onClick={()=>{setTool(value);setPicking(undefined);}}><ToolIcon tool={value}/>{text}</button>)}<button aria-label="Agregar nota" disabled={!!busy||draftHidden!==null} onClick={()=>{setTool('select');setPicking('new');}}>+ Agregar nota</button></div>
                {picking?<div className="pick-hint">Hacé clic sobre una superficie para anclar la flecha. <button onClick={()=>setPicking(undefined)}>Cancelar</button></div>:<p className="viewer-hint">{tool==='orbit'?'Arrastrá el dibujo para rotarlo. El giro de esta vista se guarda con la guía.':tool==='dimensions'?'Arrastrá una cota o usá las flechas del teclado. El visor es la hoja A4 tal como se imprime.':hideMode&&view==='back'&&draftHidden!==null?'Tocá una pieza para ocultarla. Al terminar, aplicá los cambios abajo.':'Tocá una pieza o su código para encontrar su nombre en el listado.'}</p>}
                <Diagram paper fit highlight={highlight} onOrbit={tool==='orbit'&&!busy&&draftHidden===null?delta=>changeFurniture(f=>({...f,presentation:orbitCamera(f,view,delta)})):undefined} onMoveDimension={tool==='dimensions'&&!busy&&draftHidden===null?(ref,delta)=>changeFurniture(f=>({...f,...shiftDimensionRef(f,view,ref,delta,[scene?.width||640,scene?.height||450])})):undefined} onHideDimension={busy||draftHidden!==null||tool!=='select'?undefined:ref=>changeFurniture(f=>({...f,dimensionDisplay:setDimensionVisible(f,ref,false)}))} layout="sheet" view={view} scene={scene} furniture={previewFurniture!} selected={piece?.id} onPick={busy||tool!=='select'?undefined:hideMode&&view==='back'&&draftHidden!==null?(id=>{selectPiece(id);setDraftHidden(previous=>previous===null?previous:previous.includes(id)?previous.filter(piece=>piece!==id):[...previous,id]);}):draftHidden!==null?(id=>selectPiece(id)):pick} onNote={busy?undefined:id=>setNoteId(id)} onMove={busy||draftHidden!==null||tool==='orbit'?undefined:(id,position)=>changeFurniture(f=>({...f,notes:f.notes.map(n=>n.id===id?{...n,position}:n)}))}/>
                <div className="viewer-sliders"><div className="control-with-help"><label>Zoom<input aria-label="Zoom" data-fix-target="zoom" disabled={!!busy||draftHidden!==null} type="range" min="0.35" max="1.4" step="0.05" value={furniture.zoom} onChange={e=>changeFurniture(f=>({...f,zoom:Number(e.target.value)}))}/><output>{Math.round(furniture.zoom*100)}%</output></label></div></div>
              </section>
              <ViewAdjustments furniture={furniture} view={view} mode={tool} showTools={false} idsHiddenByDefault={!scene?.codes} disabled={!!busy||draftHidden!==null} onMode={setTool} onChange={presentation=>changeFurniture(f=>({...f,presentation}))} onDimensionDisplay={dimensionDisplay=>changeFurniture(f=>({...f,dimensionDisplay}))}/>
              <DimensionControls furniture={furniture} disabled={!!busy} onChange={dimensionDisplay=>changeFurniture(f=>({...f,dimensionDisplay}))}/>
              <GuideViews modelGuid={modelKey} onMarkFront={markFrontInMuebles} hideMode={hideMode} onHideMode={()=>{setTool('select');setPicking(undefined);setHideMode(value=>!value);}} furniture={furniture} view={view} selectedId={piece?.id} draftHidden={draftHidden} disabled={!!busy} onChange={next=>changeFurniture(()=>next)} onSelect={id=>selectPiece(id)} onView={view=>{setView(view);if(view==='front')setHideMode(false);}} onDraft={ids=>{setTool('select');setPicking(undefined);setDraftHidden(ids);}} onApply={()=>{if(draftHidden!==null)changeFurniture(f=>({...f,presentation:{...f.presentation,guide:{...ensureGuide(f).presentation!.guide!,hiddenPieceIds:draftHidden}}}));setDraftHidden(null);setHideMode(false);}} onCancel={()=>{setDraftHidden(null);setHideMode(false);}}/></div></>:<section className="view" aria-label="Visor del mueble">
                <div className="view-toolbar"><button className="highlight-toggle" disabled={!!busy||!piece} aria-pressed={highlight} onClick={()=>setHighlight(v=>!v)}>Resaltar pieza</button><button disabled={!!busy||!piece||contextChanged||modelAnalysisStale} onClick={()=>void highlightNativePiece()}>Resaltar en SketchUp</button><button type="button" className="mark-front-toggle" aria-pressed={markingFront==='front'} disabled={!!busy} title="Tocá en el dibujo la cara exterior que mirás desde el frente." onClick={()=>{setFrontError('');setMarkingFront(value=>value==='front'?'':'front');}}>Marcar frente</button><button type="button" className="mark-front-toggle" aria-pressed={markingFront==='back'} disabled={!!busy} title="Para un mueble abierto, sin puertas: tocá el panel del fondo y el frente queda del lado opuesto." onClick={()=>{setFrontError('');setMarkingFront(value=>value==='back'?'':'back');}}>Marcar fondo</button><HelpPopover title="Visor 3D"><p>Arrastrá para girar el mueble, usá la rueda para acercar y Mayús + arrastrar para desplazarlo.</p><p>Con «Mover piezas» o «Separar piezas» ves el interior: solo cambia esta vista, nunca el modelo.</p><p>Tocá una pieza para ver su código en el dibujo y encontrar su nombre en el listado. Las vistas, cotas y notas se arman en Planos A4.</p></HelpPopover></div>
                {markingFront&&<p className="pick-hint mark-front-hint" role="status">{markingFront==='back'?'Tocá el panel del fondo, por adentro o por atrás: el frente queda del lado opuesto. Si no se ve, usá «Atrás». ':<>Tocá la cara exterior que mirás desde el frente (una puerta, un frente de cajón o el canto de un lateral). Girá el visor si quedó atrás. <button type="button" onClick={()=>{setFrontError('');setMarkingFront('back');}}>Es abierto: marcar el fondo</button></>}<button type="button" onClick={()=>{setMarkingFront('');setFrontError('');}}>Cancelar</button></p>}
                {frontError&&<p className="inline-error mark-front-error" role="alert">{frontError}</p>}
                <PieceViewer key={furniture.id} furniture={furniture} selected={piece?.id} highlight={highlight} disabled={!!busy} onSelect={id=>selectPiece(id,true,true)} pickFront={markingFront} onPickFront={pickFront}/>
              </section>}
              {!planos&&<MeasuresPanel measures={measures} furnitureId={furniture.id} codeOf={id=>codes.get(id)||''} selectedId={piece?.id} disabled={!!busy} onSelect={id=>selectPiece(id,false,true)} onFurniture={showFurniture}/>}
              {!!warnings.length&&<><div className="warnings">{warnings.map(w=><p key={w}>{w}</p>)}</div><span role="status" className="sr-only">{warningAnnouncement}</span></>}
            </div>
            <div className="assembly-inspector">
              {planos?<><ShelfHolesPanel key={furniture.id} furniture={furniture} selectedId={piece?.id} codeOf={id=>printedCodes?.get(id)||codes.get(id)||''} disabled={!!busy||draftHidden!==null} onChange={shelfHoles=>changeFurniture(f=>({...f,shelfHoles}))} onSelect={id=>selectPiece(id)}/><section className="parts-config parts-readonly" aria-label="Piezas del plano">
                <div className="table-heading"><h2>Piezas del plano</h2><HelpPopover title="Nombres en el plano"><p>El plano usa los nombres guardados en Muebles. Para cambiarlos, proponelos o editalos en Muebles.</p><p>Las medidas están en milímetros y se toman del modelo. Ocultar piezas en la vista interior no las quita del listado.</p></HelpPopover></div>
                {unnamed>0&&<p className="warning parts-unnamed" role="status">{plural(unnamed,'pieza sin nombre propio','piezas sin nombre propio')}. <button type="button" className="link-button" onClick={proposeNames}>Proponer nombres en Muebles</button></p>}
                <div className="table-scroll" ref={partsScroll}><table aria-label="Piezas del mueble"><thead><tr><th>Código</th><th>Pieza y medidas · mm</th></tr></thead><tbody>{rows.map(p=><tr key={p.id} data-piece-row={p.id} aria-selected={p.memberIds.includes(piece?.id||'')} className={p.memberIds.includes(piece?.id||'')?'selected':''} onClick={()=>selectPiece(p.id)}><td><button className="piece-code-button" aria-label={`Elegir ${p.code}`} disabled={!!busy} onClick={e=>{e.stopPropagation();selectPiece(p.id,true);}}>{p.code}</button><small>×{p.quantity}</small></td><td><span className="piece-name" data-piece-name={p.id}>{p.name}</span><dl className="piece-measures">{listedMeasures(p).map((d,i)=><div key={i}><dt>{['Largo','Ancho','Espesor'][i]}</dt><dd>{mm(d)}</dd></div>)}</dl></td></tr>)}</tbody></table></div>
                <p className="parts-instructions">Los nombres se editan en Muebles.</p>
              </section></>:<section className="parts-config" aria-label="Configuración de grupos y piezas">
                <div className="table-heading"><h2>Piezas</h2><HelpPopover title="Nombres y medidas"><p>Tocá una pieza del dibujo para encontrarla en el listado. También podés buscar por código o nombre y usar las flechas para recorrer las piezas.</p><p>Escribí solo el nombre de la pieza, por ejemplo Lateral. Obra y módulo se agregan automáticamente. Al guardar la guía se renombran en SketchUp si Sincronizar nombres está activado, en una sola operación que Ctrl+Z deshace; si una fila no se puede renombrar (instancia compartida, bloqueada o con subgrupos), queda con un aviso y conserva su nombre en SketchUp.</p><p>«Proponer nombres» completa las filas acá mismo: las propuestas seguras vienen escritas; las dudosas dicen «Revisar» y se toman con «Usar». «Aplicar» en una fila solo cambia la guía; «Aplicar todas» guarda y renombra. «Marcar frente» o «Marcar fondo» (en el visor) recalculan las propuestas.</p><p>Las medidas están en milímetros y no se editan acá. Al lado, el rectángulo marca en rojo los lados con canto pintado (largo arriba y abajo) y su nombre. Buscar, filtrar o resaltar no quita piezas del PDF.</p></HelpPopover><button ref={proposeButton} className="suggest-names" aria-label="Proponer nombres por geometría" aria-describedby={proposing?'name-proposals-title':undefined} disabled={!!busy||draftHidden!==null} onClick={openProposals}>Proponer nombres</button><button ref={codePlanTrigger} className="code-plan-open" aria-label="Codificar piezas…" disabled={!!busy||draftHidden!==null} onClick={()=>setShowCodePlan(true)}>Codificar</button></div>
                <div className="group-configuration"><label>Nombre del mueble<input aria-label="Nombre del mueble" maxLength={80} disabled={!!busy} value={furniture.name} onChange={e=>{const name=e.target.value;changeFurniture(f=>withNaming({...f,name,groupName:name},workCode,moduleFromName(name)||f.naming?.moduleCode||''));}}/></label><div className="module-configuration"><label>Módulo<input aria-label="Módulo de este mueble" placeholder="M01" value={furniture.naming?.moduleCode||''} disabled={!!busy} maxLength={4} aria-invalid={moduleInvalid||undefined} aria-describedby={moduleInvalid?'module-invalid':undefined} onChange={e=>{const code=e.target.value.toUpperCase();changeFurniture(f=>withNaming(withModuleInName(f,code),workCode,code));}}/></label>{workCode&&<p>Nombre completo: {workCode} {furniture.naming?.moduleCode||'M01, M02… al guardar'} + pieza</p>}</div>{moduleInvalid&&<p id="module-invalid" className="warning module-invalid" role="status">Módulo: una M y hasta 3 números, por ejemplo M01.</p>}{longFurniture&&<p className="hint piece-name-note">{longFurniture}</p>}<p className="hint front-status" data-front={markedFront(furniture)?'marked':'proposed'} title={markedFront(furniture)?'El visor y Planos A4 muestran el mueble de frente.':'El visor y Planos A4 usan el frente propuesto. Marcalo con «Marcar frente» o, si es abierto, «Marcar fondo» en el visor.'}>{markedFront(furniture)?'Frente marcado':'Frente sin marcar'}</p></div>
                <div className="parts-search"><label><span className="sr-only">Buscar piezas</span><div className="search-field"><input type="search" aria-label="Buscar piezas" placeholder="Buscar por código o nombre" value={pieceQuery} onChange={e=>setPieceQuery(e.target.value)}/>{pieceQuery&&<button aria-label="Limpiar búsqueda" onClick={()=>setPieceQuery('')}>×</button>}</div></label><div className="parts-filter"><div role="group" aria-label="Filtrar piezas"><button aria-pressed={!onlySelected&&!(proposing&&onlyProposals)} onClick={()=>{setOnlySelected(false);setOnlyProposals(false);}}>Todas</button><button aria-pressed={onlySelected} onClick={()=>{setOnlySelected(true);setOnlyProposals(false);}}>Seleccionada</button>{proposing&&<button aria-pressed={onlyProposals} onClick={()=>{setOnlyProposals(true);setOnlySelected(false);}}>Con propuesta</button>}</div></div></div>
                <div className="piece-grouping"><label><input type="checkbox" aria-label="Agrupar componentes iguales" disabled={!!busy||(!repeated&&!furniture.groupIdentical)} checked={furniture.groupIdentical||false} onChange={e=>{const groupIdentical=e.target.checked;setPieceQuery('');setEditingPieceId('');changeFurniture(f=>withNaming({...f,groupIdentical},workCode));if(activeProposals&&orientation)setProposals(recalculate(activeProposals,suggestions,rowSuggestions({...furniture,groupIdentical},orientation.orientation,activeProposals)));}}/><span>Agrupar iguales<small title="Mismo componente, medidas y material">{repeated?`(${repeated} ${repeated===1?'grupo':'grupos'})`:'(no hay repetidos)'}</small></span></label><HelpPopover inline title="Piezas iguales"><p>Una fila, un nombre y un código para los componentes iguales de este mueble. La cantidad indica cuántas piezas hay y el código se repite en cada una en ambas vistas.</p><p>Se muestra el nombre de la primera pieza como referencia. Agrupar no cambia los nombres de las instancias en SketchUp. Si editás el nombre de la fila, ese cambio sí se aplica a todas sus piezas al guardar. Se mantienen las medidas y todas las geometrías. Las notas siguen en la pieza física donde las anclaste.</p><p>Se exige misma definición, medidas y material. Las piezas con escalas locales distintas o espejadas en distinto sentido quedan separadas. Desactivar recupera los IDs y nombres individuales; si editaste el nombre de la fila, se conservan esos cambios explícitos.</p></HelpPopover><span role="status" className={visiblePieces.length===rows.length?'sr-only':undefined}>{visiblePieces.length} de {rows.length}{furniture.groupIdentical?' tipos':''}</span>{piece&&<span className="selected-piece-summary sr-only" aria-live="polite">Pieza seleccionada: {selectedRow?.code||piece.code} {piece.name}{selectedRow&&selectedRow.quantity>1?` · ${selectedRow.quantity} piezas iguales`:''}</span>}{piece&&<div className="piece-navigation"><button aria-label="Pieza anterior" disabled={!!busy||pieceIndex<=0} onClick={()=>selectPiece(rows[pieceIndex-1].id,true,true)}>‹</button><small>{pieceIndex+1}/{rows.length}</small><button aria-label="Pieza siguiente" disabled={!!busy||pieceIndex>=rows.length-1} onClick={()=>selectPiece(rows[pieceIndex+1].id,true,true)}>›</button></div>}</div>
                {proposing&&orientation&&<section className="name-proposals" aria-labelledby="name-proposals-title" onKeyDown={event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();void applyAll();}}}>
                  <div className="name-proposals-head"><h3 id="name-proposals-title">Propuestas de nombres</h3><p aria-live="polite">{suggestions.length?<>{plural(issues.picked.length,'lista para aplicar','listas para aplicar')} · {plural(suggestions.length-issues.picked.length,'para revisar','para revisar')}</>:'No hay piezas sin nombre para proponer.'}</p></div>
                  <p className="name-proposals-front" data-front-source={activeProposals?.source||orientation.source}>Frente {orientation.orientation.frontSign>0?'+':'−'}{'XYZ'[orientation.orientation.frontAxis]} · arriba {orientation.orientation.upSign===-1?'−':'+'}{'XYZ'[orientation.orientation.upAxis]} · {SOURCE_TEXT[activeProposals?.source||orientation.source]} {!markingFront&&<button type="button" className="link-button" disabled={!!busy} onClick={()=>{setFrontError('');setMarkingFront('front');}}>Marcar frente en el visor</button>}</p>
                  {orientation.askUp&&!activeProposals?.source&&<p className="warning" role="status">El mueble está inclinado respecto del eje azul de SketchUp: elegí la vertical en «Ajustar ejes».</p>}
                  <details className="name-proposals-axes" open={(orientation.askUp&&!activeProposals?.source)||undefined}><summary>Ajustar ejes</summary><div className="name-proposals-selects"><label><span id="naming-up-label">Vertical local</span><select aria-labelledby="naming-up-label" disabled={!!busy} value={`${orientation.orientation.upAxis},${orientation.orientation.upSign||1}`} onChange={e=>{const [upAxis,upSign]=e.target.value.split(',').map(Number),o=orientation.orientation;setFront({upAxis,...(upSign<0?{upSign:-1}:{}),frontAxis:o.frontAxis===upAxis?[0,1,2].find(axis=>axis!==upAxis)!:o.frontAxis,frontSign:o.frontSign,confirmed:true},'manual');}}>{[0,1,2].flatMap(axis=>[-1,1].map(sign=><option value={`${axis},${sign}`} key={`${axis},${sign}`}>{sign>0?'+':'−'}{'XYZ'[axis]}</option>))}</select></label><label><span id="naming-front-label">Frente local</span><select aria-labelledby="naming-front-label" disabled={!!busy} value={`${orientation.orientation.frontAxis},${orientation.orientation.frontSign}`} onChange={e=>{const [frontAxis,frontSign]=e.target.value.split(',').map(Number);setFront({...orientation.orientation,frontAxis,frontSign},'manual');}}>{[0,1,2].filter(axis=>axis!==orientation.orientation.upAxis).flatMap(axis=>[-1,1].map(sign=><option value={`${axis},${sign}`} key={`${axis},${sign}`}>{sign>0?'+':'−'}{'XYZ'[axis]}</option>))}</select></label></div></details>
                  <label className="name-proposals-include"><input type="checkbox" disabled={!!busy} checked={includeNamed} onChange={e=>{if(!furniture||!activeProposals)return;const next={...activeProposals,includeNamed:e.target.checked};setProposals(recalculate(next,suggestions,rowSuggestions(furniture,orientation.orientation,next)));}}/> Incluir piezas que ya tienen nombre o revisión guardada</label>
                  {issueList.length>0&&<ul id="name-proposals-pending" className="name-proposals-pending" aria-label="Falta para aplicar">{issueList.map((text,i)=><li key={text}>{text}{i===0&&issues.empty.length>0&&<> <button type="button" className="link-button" onClick={()=>{const id=issues.empty[0].ids[0];setPieceQuery('');setOnlySelected(false);requestAnimationFrame(()=>partsScroll.current?.querySelector<HTMLInputElement>(`input[data-piece-name="${CSS.escape(id)}"]`)?.focus());}}>Ir a la propuesta vacía</button></>}</li>)}</ul>}
                  <p role="status" className="name-proposals-notice">{activeProposals?.notice}</p>
                  <div className="name-proposals-actions">{suggestions.length>0&&<button type="button" className="primary" disabled={!!busy||!issues.picked.length||issueList.length>0} aria-describedby={issueList.length?'name-proposals-pending':'name-proposals-save'} aria-keyshortcuts="Control+Enter" onClick={()=>void applyAll()}>{busy==='Guardando guía…'?'Guardando…':`Aplicar todas (${issues.picked.length})`}</button>}<button type="button" disabled={!!busy} onClick={closeProposals}>Descartar</button></div>
                  {suggestions.length>0&&<p id="name-proposals-save" className="hint">«Aplicar todas» guarda la guía{syncNames?' y renombra en SketchUp en una sola operación (Ctrl+Z la deshace)':' (la sincronización de nombres está apagada: solo cambia la guía)'}. «Aplicar» en una fila solo cambia la guía. <kbd>Enter</kbd>: siguiente · <kbd>Esc</kbd>: deshacer fila · <kbd>Ctrl</kbd>+<kbd>Enter</kbd>: aplicar todas.</p>}
                </section>}
                {renamedCount>0&&<div className="piece-edges-notice renamed-notice" role="status"><span>{renamedCount===1?'1 pieza cambió':`${renamedCount} piezas cambiaron`} de nombre en SketchUp y la guía tomó el nuevo{renamedList.length?`: ${renamedList.slice(0,3).join(', ')}${renamedCount>3?'…':''}`:''}.</span><button type="button" disabled={!!busy} onClick={keepGuideNames}>Volver a los de la guía</button></div>}
                {edgesError&&!contextChanged&&!modelAnalysisStale&&<div className="piece-edges-notice" role="status"><span>No se pudieron leer los cantos: {edgesError}</span><button type="button" disabled={!!busy} onClick={()=>setEdgesRetry(value=>value+1)}>Leer cantos</button></div>}
                {untypedEdges.length>0&&<div className="piece-edges-notice" role="status"><span>{untypedEdges.length===1?<>«{untypedEdges[0]}» está pintado en cantos, pero no es un material de tipo canto.</>:<>{untypedEdges.length} materiales pintados en cantos no son de tipo canto: {untypedEdges.slice(0,3).join(', ')}{untypedEdges.length>3?'…':''}.</>} Creá la ficha como canto en Materiales; no hace falta repintar.</span><button type="button" disabled={!!busy} onClick={()=>openEdgeMaterial(untypedEdges[0])}>{untypedEdges.length===1?'Abrir Materiales':'Abrir el primero'}</button></div>}
                <div className="table-scroll" ref={partsScroll}><table aria-label="Piezas del mueble"><thead><tr><th>Código</th><th>Pieza y medidas · mm</th></tr></thead><tbody>{visiblePieces.map(p=><tr key={p.id} data-piece-row={p.id} aria-selected={p.memberIds.includes(piece?.id||'')} className={p.memberIds.includes(piece?.id||'')?'selected':''} onClick={()=>selectPiece(p.id)}><td><button className="piece-code-button" aria-label={`Elegir ${p.code}`} disabled={!!busy} onClick={e=>{e.stopPropagation();selectPiece(p.id,true);}}>{p.code}</button>{p.quantity>1&&<small>×{p.quantity}</small>}</td><td>{(()=>{const s=suggestionFor.get(p.id),current=furniture.naming?.bases.find(b=>b.id===p.id)?.base??p.name;
                  if(!s)return <input data-piece-name={p.id} aria-label={`Nombre ${p.code}`} value={current} maxLength={70} disabled={!!busy} onFocus={()=>startNameEdit(p.id)} onBlur={()=>{editSnapshot.current=undefined;setEditingPieceId('');}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancelNameEdit(p.id);event.currentTarget.blur();}else if(event.key==='Enter'||(event.key==='Tab'&&!event.shiftKey&&visiblePieces[visiblePieces.length-1]?.id!==p.id)){event.preventDefault();stepNameEdit(p.id);if(event.key==='Enter')event.currentTarget.blur();}}} onChange={e=>changeFurniture(f=>withNaming(f,workCode,undefined,{id:p.id,base:e.target.value}))}/>;
                  // 0.8.43: an open proposal fills the row's own field; it reaches the guide with «Aplicar» or «Aplicar todas».
                  const value=chosen[p.id],picked=value!==undefined,final=picked?finalName(workCode,moduleCode,value):'',long=final.length>FULL_NAME_LIMIT,hint=`proposal-final-${p.id}`;
                  return <><input data-piece-name={p.id} data-proposal={picked?'chosen':'review'} className="name-proposal-input" aria-label={`Nombre ${p.code}`} aria-describedby={hint} aria-invalid={picked&&(long||!value.trim())?true:undefined} value={picked?value:current} maxLength={60} disabled={!!busy} onFocus={()=>{proposalOrigin.current={id:p.id,value};setPieceId(keepPicked(p.id));setEditingPieceId(p.id);}} onBlur={()=>setEditingPieceId('')} onKeyDown={event=>proposalKey(event,s)} onChange={e=>updateChosen(s,e.target.value)}/>
                    <div className="name-proposal" data-confidence={s.confidence} data-state={picked?'chosen':'review'}>
                      <p id={hint}>{picked?<><span className="name-proposal-tag">{s.confidence==='high'?'Propuesta geométrica':'Propuesta'}</span> Quedará: <strong>{final||'(vacío)'}</strong>{prefixNote}{long&&<> · supera {FULL_NAME_LIMIT} caracteres ({final.length})</>}{s.previous!==value&&s.previous!==final&&<small> · antes: {s.previous}</small>}</>:<><span className="name-proposal-tag">Revisar</span> Sugerido: <strong>{s.base}</strong></>}</p>
                      <small className="name-proposal-reason">{[s.position,s.reason].filter(Boolean).join(' · ')}</small>
                      <div className="name-proposal-actions">{picked?<button type="button" disabled={!!busy||!value.trim()||long} aria-label={`Aplicar nombre ${p.code}`} onClick={()=>applyRow(s)}>Aplicar</button>:<button type="button" disabled={!!busy} aria-label={`Usar propuesta ${p.code}`} onClick={()=>{updateChosen(s,s.base);requestAnimationFrame(()=>partsScroll.current?.querySelector<HTMLInputElement>(`input[data-piece-name="${CSS.escape(p.id)}"]`)?.focus());}}>Usar</button>}<button type="button" disabled={!!busy} aria-label={`Descartar propuesta ${p.code}`} onClick={()=>discardRow(s)}>Descartar</button></div>
                    </div></>;})()}{!suggestionFor.has(p.id)&&p.name!==(furniture.naming?.bases.find(b=>b.id===p.id)?.base??p.name)&&<small className="composed-name">{p.name}</small>}<div className="piece-measures-row"><dl className="piece-measures">{listedMeasures(p).map((d,i)=><div key={i}><dt>{['Largo','Ancho','Espesor'][i]}</dt><dd>{mm(d)}</dd></div>)}</dl>{edgePieces&&<EdgeOutlineMark dimensions={listedMeasures(p)} piece={edgePieces.get(p.id)} code={p.code} disabled={!!busy||modelAnalysisStale} onEdit={edgePieces.has(p.id)?trigger=>setEdgeMenu({row:p.id,id:p.memberIds.includes(piece?.id||'')?piece!.id:p.id,trigger}):undefined}/>}</div>{/* 0.9.3: fijo o regulable, con el mismo panel y los mismos datos que Planos A4. */}{p.memberIds.includes(piece?.id||'')?<ShelfHolesPanel furniture={furniture} selectedId={piece?.id} ids={p.memberIds} codeOf={id=>codes.get(id)||''} disabled={!!busy} onChange={shelfHoles=>changeFurniture(f=>({...f,shelfHoles}))} onSelect={id=>selectPiece(id)}/>:furniture.shelfHoles?.shelves.some(s=>p.memberIds.includes(s.pieceId))&&<small className="shelf-tag">Regulable</small>}{p.warnings.map(w=><small className="piece-warning" key={w}>{w}</small>)}{[...new Set(p.memberIds.map(id=>nameWarnings[id]).filter(Boolean))].map(reason=><small className="piece-warning name-not-synced" role="note" key={reason}>No se renombró en SketchUp: {reason}</small>)}{[...new Set(furniture.pieces.filter(q=>p.memberIds.includes(q.id)&&!nameWarnings[q.id]).map(q=>longNameNote(q.metadata?.originalName||q.metadata?.definitionName,furniture.naming?.bases.find(b=>b.id===q.id)?.base??q.name)).filter(Boolean))].map(note=><small className="piece-name-note" key={note}>{note}</small>)}{[...new Set(p.memberIds.filter(id=>!nameWarnings[id]).map(id=>nameNotes[id]).filter(Boolean))].map(reason=><small className="piece-name-note" key={reason}>Nombre en la instancia, no en la definición: {reason}</small>)}</td></tr>)}</tbody></table>{!visiblePieces.length&&<div className="parts-empty"><strong>No hay piezas con ese filtro</strong><p>Probá otro nombre o volvé al listado completo.</p><button onClick={()=>{setPieceQuery('');setOnlySelected(false);}}>Mostrar todas las piezas</button></div>}</div>
                <p className="parts-instructions">Medidas del modelo, solo lectura. El PDF incluye todas las piezas.{furniture.groupIdentical&&<> IDs repetidos = piezas iguales.</>}</p>
              </section>}
      {planos&&<aside className="notes-panel"><div className="section-heading"><h2>Indicaciones</h2><HelpPopover title="Notas con flechas"><p>Elegí «Agregar nota» y hacé clic sobre la superficie de la pieza donde debe terminar la flecha. Después escribí la indicación.</p><p>En la hoja sale un número con su flecha y el texto va debajo del dibujo. La punta sigue vinculada a esa pieza al cambiar la cámara. Escape cancela la elección del destino.</p></HelpPopover></div>
        {furniture&&<><div className="note-list">{[...furniture.notes,...orphanNotes].map(n=><button key={n.id} className={noteId===n.id?'active':''} onClick={()=>{setNoteId(n.id);setPieceId(n.pieceId);}}><strong>{codes.get(n.pieceId)||'SIN DESTINO'}</strong><span>{n.text||'Nota vacía'}</span></button>)}</div>
          {note?<div className="note-editor"><label>Texto de la indicación<textarea ref={noteInput} aria-label="Texto de la nota" disabled={!!busy} maxLength={200} value={note.text} onChange={e=>updateNote(e.target.value)}/></label>{note.text.length>=160&&<small>{note.text.length}/200 caracteres</small>}<div className="action-with-help"><button disabled={!!busy} onClick={()=>{setTool('select');setPicking(note.id);}}>Cambiar destino de la flecha</button><HelpPopover inline title="Cambiar destino"><p>Elegí esta opción y hacé clic sobre la nueva pieza. Conserva el texto.</p><p>Si borraste una pieza del modelo, su nota aparece «Sin destino». Reanclala o eliminala antes de exportar.</p></HelpPopover></div><button className="danger" disabled={!!busy} onClick={removeNote}>Eliminar nota</button></div>:<p className="muted notes-empty">{furniture.notes.length+orphanNotes.length?'Elegí una nota para editarla.':'Sin notas. Usá «+ Agregar nota» en «Ajustar vistas».'}</p>}
          <GuideObservations furniture={furniture} disabled={!!busy||draftHidden!==null} onChange={next=>changeFurniture(()=>next)}/>
          {piece&&<details className="piece-info"><summary>Información de {selectedRow?.code||piece.code}</summary><p>{piece.metadata?.originalName||piece.metadata?.definitionName||piece.name}</p><small>Instancia: {piece.id}</small><p>{piece.dimensions.map(mm).join(' × ')} mm</p><p>Las medidas se actualizan desde SketchUp; no se editan en la guía.</p></details>}
        </>}
      </aside>}
            </div>
          </div>
        </>:<div className="empty"><span className="eyebrow">DEL MODELO AL TALLER</span>{destination==='guides'?<><h2>{emptyTitle}</h2><p className="empty-lead">Los planos A4 se arman a partir de las guías de cada mueble.</p></>:<><h2>Prepará una guía clara para armar.</h2><ol><li>Elegí los muebles del modelo abierto.</li><li>Pulsá <strong>Generar guías</strong> y revisá las piezas.</li><li>Agregá indicaciones y exportá el PDF A4.</li></ol></>}{destination==='guides'&&emptyActions('guides')}</div>}
      </section>

    </main>
  </div></div></div></TextureContext.Provider>;
}
