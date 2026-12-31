import {Vector3} from 'three';
import {withNaming,moduleFromName,autoModules} from '../../lib/naming';
import type {PieceNaming} from '../../lib/naming';
import type {Presentation} from '../../lib/presentation';
import { bounds, importDocument, normalizeDimensionDisplay, type DimensionDisplay, type Furniture, type ManualHardware, type Note, type HingeHoles,type ShelfHoles, type Project, type HiddenDimension, type RawDocument } from '../../lib/model';

export type GuideFurniture = {
  groupIdentical?:boolean;groupName?:string;id:string; explosion:number; zoom:number; hiddenDimensions?:HiddenDimension[];
  // 0.8.31: cotas shown/hidden against the default (totals on, pieces off). Never stored empty; absent means default.
  dimensionDisplay?:DimensionDisplay;presentation?:Presentation;naming?:PieceNaming;
  pieces:{id:string;name:string;code:string;previousCode?:string}[]; notes:Note[];
  // One-shot permission to change saved codes (DESPIECE-01); guide_store.rb keeps previousCode and never stores it.
  renumber?:true;
  // 0.8.41: herrajes agregados a mano (módulo Herrajes). Sent once defined (also empty, to clear them); guide_store.rb
  // never stores an empty list, so a guide without them still opens in versions before 0.8.41.
  hardware?:ManualHardware[];
  // 0.8.55: puertas y frentes sin tirador (ids). Se envía una vez definido (también vacío, para borrarlo) y guide_store.rb
  // no guarda una lista vacía: una guía sin esto se abre en versiones anteriores; con esto la rechazan sin modificarla.
  withoutHandle?:string[];
  // 0.8.57: estantes regulables. Igual que withoutHandle: sin ninguno marcado, guide_store.rb no guarda nada.
  shelfHoles?:ShelfHoles;
  // 0.8.61: agujeros de bisagras, con la misma regla.
  hingeHoles?:HingeHoles[];
  // 0.8.53: el código más alto que ya usó una pieza borrada, para no dárselo a otra. Lo lleva guide_store.rb; nunca se envía.
  lastCode?:string;
};
export type Guide = {workCode?:string;version:1;revision:number;selection:string[];furniture:GuideFurniture[]};
export type Generated = {document:RawDocument;guide:Guide;fingerprint:string};
// unsaved: piece ids per furniture that have no code in the saved guide yet («sin código»).
// renamed (0.8.50): pieces renamed in SketchUp after the guide wrote their name, per furniture, with the guide's base name.
export type RenamedPiece={id:string;base:string};
// movedNotes (0.8.53): notes that fell outside their piece (it got smaller) and were taken to its nearest edge.
export type MovedNote={id:string;pieceId:string};
export type LocalGuide = {movedNotes:Record<string,MovedNote[]>;project:Project;orphans:Record<string,Note[]>;unsaved:Record<string,string[]>;renamed:Record<string,RenamedPiece[]>};

// «Agrupar por medidas» is a per-workstation convenience until guide_store.rb accepts the field: never sent to SketchUp.
// Instance paths such as '1/13/12' repeat between models, so the preference is keyed by the model GUID as well;
// without a GUID it lasts only for this session. The v2 key drops the old preferences keyed by the path alone.
const FOLD_KEY='planos-santo.a4.foldTable.v2';
const foldId=(modelGuid:string,id:string)=>JSON.stringify([modelGuid,id]);
function foldPreferences(storageKey=FOLD_KEY):Record<string,boolean>{try{const value:unknown=JSON.parse(globalThis.localStorage?.getItem(storageKey)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,boolean>:{};}catch{return {};}}
/** 0.8.69: con qué clave se recuerda (la ruta del archivo): el GUID del modelo cambia cada vez que se guarda el SKP. */
let foldScope:string|undefined;
export const scopeFold=(key:string|undefined)=>{foldScope=key;};
export const modelGuidOf=(project?:{importedDocument?:RawDocument})=>project?.importedDocument?.exporter?.modelGuid;
function remember(storageKey:string,modelGuid:string|undefined,id:string,value:boolean){if(!modelGuid)return;try{const all=foldPreferences(storageKey),key=foldId(modelGuid,id);if(value)all[key]=true;else delete all[key];globalThis.localStorage?.setItem(storageKey,JSON.stringify(all));}catch{/* storage unavailable: the option lasts for this session */}}
export function rememberFoldTable(modelGuid:string|undefined,id:string,value:boolean){remember(FOLD_KEY,modelGuid,id,value);}
/** 0.8.47: a new guide prints the interior alone, with its cotas and the whole width of the sheet. */
export const DEFAULT_GUIDE={mode:'interior' as const,hiddenPieceIds:[] as string[],sharedCamera:true,observations:''};
// detailSheet was the «Permitir hoja 2» consent until 0.8.15: the A4 now adds hoja 2 by itself (punto 29), and a stale value is never sent.
function withoutLocalOptions(presentation:Presentation):Presentation{
  if(!presentation.guide||!('foldTable' in presentation.guide||'detailSheet' in presentation.guide))return presentation;
  const {foldTable:_omit,detailSheet:_local,...guide}=presentation.guide;void _omit;void _local;return {...presentation,guide};
}

/** «Exterior + interior» was the initial value of every guide until 0.8.46 and gives the cotas only to the exterior. A
 * stored «both» without `modeChosen` was never chosen: it opens as the new default. Choosing it again keeps it. */
function currentMode(presentation:Presentation|undefined):Presentation|undefined{
  const guide=presentation?.guide;
  return guide?.mode==='both'&&!guide.modeChosen?{...presentation,guide:{...guide,mode:'interior'}}:presentation;
}

/** 0.8.50: a piece renamed in SketchUp after the guide wrote its name takes the new one (`renamed`), instead of being turned
 * back on the next save. `ownNames`: furniture whose names in `guide` come from the window or were just saved: they win. */
export function mergeGuide(document:RawDocument,guide:Guide,ownNames:'all'|ReadonlySet<string>=new Set()):LocalGuide {
  const project=importDocument(document,'sketchup-ruby');
  const orphans:Record<string,Note[]>={},unsaved:Record<string,string[]>={},renamed:Record<string,RenamedPiece[]>={},movedNotes:Record<string,MovedNote[]>={};
  for(const furniture of project.furniture){
    const previous=guide.furniture.find(f=>f.id===furniture.id);
    if(!previous){unsaved[furniture.id]=furniture.pieces.map(p=>p.id);continue;}
    if(!Array.isArray(previous.pieces)||!Array.isArray(previous.notes))throw new Error('La guía guardada es incompatible. No se sobrescribió.');
    furniture.groupIdentical=previous.groupIdentical;
    furniture.presentation=structuredClone(currentMode(previous.presentation));
    if(furniture.presentation?.guide)furniture.presentation.guide.hiddenPieceIds=furniture.presentation.guide.hiddenPieceIds.filter(id=>furniture.pieces.some(p=>p.id===id));
    if(furniture.presentation?.dimensionOffsets)furniture.presentation.dimensionOffsets=furniture.presentation.dimensionOffsets.filter(ref=>furniture.pieces.some(p=>p.id===ref.pieceId));
    furniture.naming=structuredClone(previous.naming);
    furniture.hiddenDimensions=structuredClone((previous.hiddenDimensions||[]).filter(ref=>furniture.pieces.some(p=>p.id===ref.pieceId)));
    // Kept defined once stored, so that turning every choice back to the default sends an explicit (empty) value.
    if(previous.dimensionDisplay)furniture.dimensionDisplay=normalizeDimensionDisplay({...structuredClone(previous.dimensionDisplay),shownPieces:previous.dimensionDisplay.shownPieces?.filter(ref=>furniture.pieces.some(p=>p.id===ref.pieceId))});
    furniture.explosion=previous.explosion;furniture.zoom=previous.zoom;
    if(Array.isArray(previous.hardware))furniture.hardware=structuredClone(previous.hardware);
    if(Array.isArray(previous.withoutHandle))furniture.withoutHandle=previous.withoutHandle.filter(id=>furniture.pieces.some(p=>p.id===id));
    if(Array.isArray(previous.shelfHoles?.shelves))furniture.shelfHoles={...structuredClone(previous.shelfHoles),shelves:previous.shelfHoles.shelves.filter(s=>furniture.pieces.some(p=>p.id===s.pieceId)).map(s=>({...s}))};
    if(Array.isArray(previous.hingeHoles))furniture.hingeHoles=structuredClone(previous.hingeHoles.filter(h=>furniture.pieces.some(p=>p.id===h.pieceId)));
    const codes=new Set(previous.pieces.map(p=>p.code));
    let next=Math.max(0,Number(previous.lastCode?.slice(1))||0,...previous.pieces.map(p=>Number(p.code.slice(1))||0))+1;
    unsaved[furniture.id]=[];
    for(const piece of furniture.pieces){
      const saved=previous.pieces.find(p=>p.id===piece.id);
      if(!saved)unsaved[furniture.id].push(piece.id);
      if(saved){
        const applied=piece.metadata?.appliedName;
        if(applied!==undefined&&applied===saved.name&&piece.name!==saved.name&&ownNames!=='all'&&!ownNames.has(furniture.id)){
          (renamed[furniture.id]||=[]).push({id:piece.id,base:furniture.naming?.bases.find(b=>b.id===piece.id)?.base??saved.name});
          if(furniture.naming)furniture.naming.bases=furniture.naming.bases.filter(b=>b.id!==piece.id);
        }else piece.name=saved.name;
        piece.code=saved.code;
      }
      else{
        while(codes.has(`P${String(next).padStart(2,'0')}`))next++;
        if(next>9999)throw new Error('Se agotaron los códigos de la guía. Revisá el historial del mueble.');
        piece.code=`P${String(next++).padStart(2,'0')}`;codes.add(piece.code);
      }
    }
    const pieceIds=new Set(furniture.pieces.map(p=>p.id));
    furniture.notes=structuredClone(previous.notes.filter(n=>pieceIds.has(n.pieceId)));
    // 0.8.53: a note left outside its piece blocked saving, the PDF and Piezas for the whole job.
    for(const note of furniture.notes){
      const box=bounds(furniture.pieces.find(p=>p.id===note.pieceId)!.mesh),anchor=box.clampPoint(new Vector3(...note.anchor),new Vector3());
      if(anchor.distanceTo(new Vector3(...note.anchor))<=.05)continue;
      note.anchor=anchor.toArray();(movedNotes[furniture.id]||=[]).push({id:note.id,pieceId:note.pieceId});
    }
    orphans[furniture.id]=structuredClone(previous.notes.filter(n=>!pieceIds.has(n.pieceId)));
  }
  const modelGuid=foldScope??document.exporter?.modelGuid,folds=modelGuid?foldPreferences():{};
  // A remembered fold applies even when the saved guide has no options yet for that furniture.
  if(modelGuid)for(const furniture of project.furniture)if(folds[foldId(modelGuid,furniture.id)])furniture.presentation={...furniture.presentation,guide:{...(furniture.presentation?.guide||DEFAULT_GUIDE),foldTable:true}};
  project.furniture=project.furniture.map(f=>withNaming({...f,naming:f.naming?{...f.naming,moduleCode:moduleFromName(f.name)||f.naming.moduleCode}:undefined},guide.workCode||''));
  return {project,orphans,unsaved,renamed,movedNotes};
}

/** 0.9.3: los campos de cada forma de calcular, siempre en el mismo orden, para comparar con lo guardado. */
function sentShelfHoles({rule,stepMm,edgeMm,diameterMm,depthMm,shelves}:ShelfHoles):ShelfHoles{
  if(!rule)return {stepMm,edgeMm,diameterMm,depthMm,shelves:shelves.map(s=>({pieceId:s.pieceId,up:s.up,down:s.down}))};
  return {rule,stepMm,diameterMm,depthMm,shelves:shelves.map(s=>({pieceId:s.pieceId,...(s.edgeMm===undefined?{}:{edgeMm:s.edgeMm}),...(s.heights&&s.gap?{heights:[...s.heights],gap:[...s.gap]}:{})}))};
}
export function editsFor(project:Project,orphans:Record<string,Note[]>,renumbered?:ReadonlySet<string>):GuideFurniture[]{
  return project.furniture.map(f=>({...(renumbered?.has(f.id)?{renumber:true as const}:{}),id:f.id,groupName:f.groupName,groupIdentical:f.groupIdentical||false,explosion:f.explosion,zoom:f.zoom,presentation:withoutLocalOptions(f.presentation||{}),naming:f.naming,hiddenDimensions:f.hiddenDimensions||[],...(f.dimensionDisplay?{dimensionDisplay:normalizeDimensionDisplay(f.dimensionDisplay)}:{}),
    pieces:f.pieces.map(p=>({id:p.id,name:p.name,code:p.code})),notes:[...f.notes,...(orphans[f.id]||[])],...(f.hardware?{hardware:f.hardware.map(h=>({id:h.id,name:h.name,quantity:h.quantity,...(h.catalogId?{catalogId:h.catalogId}:{})}))}:{}),...(f.withoutHandle?{withoutHandle:[...f.withoutHandle]}:{}),
    ...(f.shelfHoles?{shelfHoles:sentShelfHoles(f.shelfHoles)}:{}),
    ...(f.hingeHoles?{hingeHoles:f.hingeHoles.map(h=>({pieceId:h.pieceId,side:h.side,...(h.heights?{heights:[...h.heights]}:{})}))}:{})}));
}

/** 0.8.46 (UX-04) «Actualizar y conservar cambios»: the guides of `chosen`, generated again from the live model
 * (`result`), with the edits of the window applied by id over the saved guide. What survives a change in the model:
 * - a piece that is still there keeps its name, code, notes, «oculta en el A4» and moved or hidden cotas;
 * - a furniture keeps the name typed for it, its module, the marked front, views, zoom and the hardware added by hand;
 * - a piece that appeared takes the name from SketchUp and the next free code of its furniture (never a used one);
 * - a piece that is gone leaves the guide with its name and code, the hidden list and its cotas; its notes stay only
 *   if they were already saved without a piece (the store never accepts a new one): the rest are `dropped`;
 * - a furniture that is not in `chosen` (gone from the model) is not rebuilt: the caller reports it. */
/** The name (without obra or módulo) of each piece as it was read, before any edit: `names[furniture][piece]`. */
export type ReadNames=Record<string,Record<string,string>>;
export const readNames=(project?:Project):ReadNames=>Object.fromEntries((project?.furniture||[]).map(f=>[f.id,Object.fromEntries(f.pieces.map(p=>[p.id,f.naming?.bases.find(b=>b.id===p.id)?.base??p.name]))]));
export type KeptGuide={names:ReadNames;project:Project;orphans:Record<string,Note[]>;unsaved:Record<string,string[]>;dropped:number;changed:boolean;renamed:Record<string,RenamedPiece[]>;movedNotes:Record<string,MovedNote[]>};
type Typed={name?:string;module?:string};
/** The furniture name typed in the window and its module. A module typed by hand (0.8.49) wins over the one mergeGuide
 * reads in the SketchUp name; one that comes from that name (or was numbered by itself) keeps following it. */
function typedNaming(f:Furniture):Typed{
  const named=moduleFromName(f.groupName??f.name),code=f.naming?.moduleCode||'';
  return {name:f.groupName,module:f.groupName!==undefined?code||named:named&&code!==named?code:undefined};
}
export function keepWindowEdits(result:Generated,chosen:readonly string[],source:Project|undefined,sourceOrphans:Record<string,Note[]>,workCode:string,renumbered?:ReadonlySet<string>,baseline?:ReadNames):KeptGuide{
  const finish=(guide:LocalGuide,typed?:Map<string,Typed>)=>autoModules(guide.project.furniture.map(f=>{const own=typed?.get(f.id);return withGuide(!own?withNaming(f,workCode):withNaming(own.name===undefined?f:{...f,name:own.name,groupName:own.name},workCode,own.module??f.naming?.moduleCode));}),workCode);
  // What the model and the saved guide say now, without the window. A name nobody typed in the window (it is still the
  // one that was read, `baseline`) follows them: a piece renamed in SketchUp is not turned back to its old name.
  const read=mergeGuide(result.document,result.guide);read.project.furniture=finish(read);
  const names=readNames(read.project);
  const local=source?editsFor(source,sourceOrphans,renumbered).filter(f=>chosen.includes(f.id)).map(f=>({...followRenamed(f,baseline?.[f.id],names[f.id]),lastCode:result.guide.furniture.find(saved=>saved.id===f.id)?.lastCode})):[];
  const merged=mergeGuide(result.document,{...result.guide,furniture:[...result.guide.furniture.filter(f=>!local.some(edit=>edit.id===f.id)),...local]},new Set(local.map(f=>f.id)));
  const pending=new Map(source?.furniture.map(f=>[f.id,typedNaming(f)])||[]);
  merged.project.furniture=finish(merged,pending);
  let dropped=0;const orphans:Record<string,Note[]>={};
  for(const [id,notes] of Object.entries(merged.orphans)){const saved=result.guide.furniture.find(f=>f.id===id)?.notes||[];orphans[id]=notes.filter(note=>{const ok=saved.some(old=>old.id===note.id&&old.pieceId===note.pieceId&&JSON.stringify(old.anchor)===JSON.stringify(note.anchor));if(!ok)dropped++;return ok;});}
  const unsaved=Object.fromEntries(merged.project.furniture.map(f=>{const saved=result.guide.furniture.find(g=>g.id===f.id);return [f.id,f.pieces.filter(p=>!saved?.pieces.some(old=>old.id===p.id)).map(p=>p.id)];}));
  const changed=editsFor(merged.project,orphans).some(f=>JSON.stringify(f)!==JSON.stringify(withoutCodeHistory(result.guide.furniture.find(saved=>saved.id===f.id))));
  // Only the ones that ended with the name of SketchUp: a name typed in the window won over it.
  const now=readNames(merged.project),renamed=Object.fromEntries(Object.entries(read.renamed).map(([id,list])=>[id,list.filter(piece=>now[id]?.[piece.id]===names[id]?.[piece.id])]));
  return {names,project:merged.project,orphans,unsaved,dropped,changed,renamed,movedNotes:merged.movedNotes};
}
function followRenamed(f:GuideFurniture,before?:Record<string,string>,now?:Record<string,string>):GuideFurniture{
  if(!before||!now||!f.naming)return f;
  const base=new Map(f.naming.bases.map(b=>[b.id,b.base]));
  const renamed=new Set(f.pieces.filter(p=>before[p.id]!==undefined&&now[p.id]!==undefined&&base.get(p.id)===before[p.id]&&now[p.id]!==before[p.id]).map(p=>p.id));
  if(!renamed.size)return f;
  return {...f,naming:{...f.naming,bases:f.naming.bases.map(b=>renamed.has(b.id)?{...b,base:now[b.id]}:b)},pieces:f.pieces.map(p=>renamed.has(p.id)?{...p,name:now[p.id]}:p)};
}
// Same as GuideViews' ensureGuide (kept here so this module does not import a component).
function withGuide(f:Furniture):Furniture{return f.presentation?.guide?f:{...f,presentation:{...f.presentation,guide:{...DEFAULT_GUIDE,hiddenPieceIds:[]}}};}

// Stored code history (previousCode) is owned by guide_store.rb and never sent back: compare without it. The old initial
// «both» compares as the interior it opens as, so opening an old guide is not an unsaved change.
export function withoutCodeHistory(f?:GuideFurniture){if(!f)return f;const {lastCode:_last,...rest}=f;void _last;return {...rest,...(f.presentation?{presentation:currentMode(f.presentation)}:{}),pieces:f.pieces.map(({previousCode:_omit,...p})=>{void _omit;return p;})};}

/** 0.8.53: which notes were taken to the edge of a piece that got smaller, to look at them again. */
export function movedNotesNotice(project:Project,moved:Record<string,MovedNote[]>):string{
  const rows=project.furniture.flatMap(f=>(moved[f.id]||[]).map(note=>f.pieces.find(p=>p.id===note.pieceId)).filter(p=>!!p).map(p=>`${p.code} ${p.name}`));
  if(!rows.length)return '';
  const names=[...new Set(rows)],shown=names.slice(0,2).join(' y '),more=names.length-2;
  return ` ${rows.length===1?'Una nota quedó':`${rows.length} notas quedaron`} fuera de su pieza porque se achicó: se ${rows.length===1?'llevó':'llevaron'} al borde. Revisá ${shown}${more>0?` y ${more} más`:''} en Planos.`;
}

export function countPieces(node:{mesh?:unknown;children:typeof node[]}):number{
  return (node.mesh?1:0)+node.children.reduce((sum,n)=>sum+countPieces(n),0);
}

/** What cannot be saved or printed. Orphan notes are only a notice (guideNotices, punto 22). */
export function guideIssues(f:Furniture):string[]{
  const issues:string[]=[];
  if(f.groupName!==undefined&&(!f.groupName.trim()||f.groupName.length>80))issues.push('Completá un nombre de grupo de hasta 80 caracteres.');
  // An empty base name is already reported by namingIssues: the same idea is not said twice.
  const blank=new Set(f.naming?.bases.filter(b=>!b.base.trim()).map(b=>b.id));
  if(f.pieces.some(p=>!p.name.trim()&&!blank.has(p.id)))issues.push('Cada pieza necesita un nombre de hasta 80 caracteres.');
  // 0.8.54: which ones, because the base name alone may fit and the obra and módulo in front of it take it over the limit.
  const long=f.pieces.filter(p=>p.name.length>80).map(p=>p.code),base=new Map(f.naming?.bases.map(b=>[b.id,b.base]));
  if(long.length)issues.push(`Acortá ${long.length===1?'el nombre':'los nombres'} de ${long.slice(0,3).join(', ')}${long.length>3?` y ${long.length-3} más`:''}: ${f.pieces.some(p=>p.name.length>80&&(base.get(p.id)??p.name).length<=80)?'con la obra y el módulo ':''}pasa${long.length===1?'':'n'} de 80 caracteres.`);
  return issues;
}
/** 0.8.54: a SketchUp name over 80 characters is shown shortened in the middle (exporter.rb) and saving does not touch
 * it. Nothing to say once it was edited here: that name goes to SketchUp like any other. */
export function longNameNote(original:string|undefined,shown:string):string{
  const full=(original||'').trim().replace(/\s+/g,' ');
  if(full.length<=80||!shown.trim()||!shown.split('…').every(part=>full.includes(part.trim())))return '';
  return `En SketchUp es «${full.length>200?`${full.slice(0,99)}…${full.slice(-100)}`:full}». Acá se ve acortado porque pasa de 80 caracteres; guardar no lo cambia allá.`;
}
/** Notices that never block: notes whose piece is gone stay in the guide and are left out of the PDF. */
export function guideNotices(orphans:Note[]):string[]{
  return orphans.length?[`${orphans.length===1?'Hay 1 nota':`Hay ${orphans.length} notas`} sin pieza de destino: no se imprime${orphans.length===1?'':'n'}. Reanclala${orphans.length===1?'':'s'} o eliminala${orphans.length===1?'':'s'} cuando quieras.`]:[];
}
