import {Fragment,useCallback,useEffect,useId,useMemo,useRef,useState,type FormEvent} from 'react';
import {request} from './bridge';
import ActionMenu from './ActionMenu';
import HelpPopover from './HelpPopover';
import {formatMm,type CutlistData,type CutlistPiece} from './cutlistModel';
import type {CutlistLoadOptions} from './CutlistView';
import {HARDWARE_RULES,NO_FICHA,addManual,computeHardware,hardwareFichas,hardwareRole,hardwareTotals,manualLines,manualName,manualQuantity,movedSetup,runnerName,sameHardware,shapeSuggestions,slidingDoor,slidingSuspects,slidingText,sourceIds,sourceName,sourceText,
  type HardwareCatalogItem,type HardwareChoice,type HardwareLine,type HardwareRoles,type HardwareSetups,type HardwareSource,type ManualLine} from './hardwareModel';
import {shoppingCsv,shoppingList} from './hardwareShopping';
import AmountsPanel from './AmountsPanel';
import {saveAmounts} from './amounts';
import {BAR_RULES,barName,barText,legName,railName} from './bars';
import {ledsIn,withLeds} from './led';
import {SCREW_RULES,jointScrews,screwPlan,screwsText} from './screws';
import ExportOpenActions from './ExportOpenActions';
import {exportedFile,exportedName,type ExportReply,type ExportedFile} from './exportOpen';
import {PLACEMENT_RULES,planFurniture} from './hardwarePlacement';
import HingeDoors,{CloseAll,DrawerRunners,HoleSheet,drawingChanged,hingesMoved,labelOf,leftBehind} from './HingeDoors';
import DrawerSpecsCard from './DrawerSpecsCard';
import RailOpenings from './RailOpenings';
import {changedSetups,defaultChooseHardware,defaultChooseSetup,defaultHardwareStatus,defaultLoadCatalog,defaultPlaceHardware,defaultRemoveHardware,defaultRemoveLed,defaultStartPick,defaultStopPick,hardwareDraft,hardwareView,keepHardwareDraft,keepHardwareView,placedIn,useHardwareState,
  defaultSendHandles,useAmounts,useHandles,type HardwareStatus,type HardwareStatusReply,type PlaceRequest,type SetupChanges} from './hardwareState';
import {HANDLE_RULES,handleChoice,saveHandles,savedHandles,type HandleColor,type HandlePrefs} from './handles';
import {FrontsOf,HandlesBar,colorPrefs,frontsChanged,frontsMissing} from './HandlesPanel';
import {MANUAL_HARDWARE_MAX,MANUAL_HARDWARE_QUANTITY_MAX,type Furniture,type HingeHoles,type ManualHardware} from '../../lib/model';
import './tokens.css';
import './cutlist.css';
import './hardware.css';

// Módulo «Herrajes» (0.8.41): lo que antes estaba al pie de Piezas, aparte y por mueble. Calculado (por el nombre de
// las piezas, 0.8.36, o elegido por la forma, 0.8.39), agregado a mano (se guarda con la guía) y colocado en el
// modelo con el lado de las bisagras (0.8.37). El CSV y el paquete de obra se siguen exportando desde Piezas.
export type HardwarePanelProps={
  /** Hay guías generadas: sin ellas no se pide nada a Ruby. */
  ready:boolean;
  /** Fuente de datos; por defecto la acción Ruby `cutlist` (la misma de Piezas). `fresh` relee el modelo (FUN-10). */
  load?:(options?:CutlistLoadOptions)=>Promise<CutlistData>;
  /** Muebles generados: geometría para medir y colocar, y lo agregado a mano (`hardware`). */
  furniture?:Furniture[];
  /** Cambia lo agregado a mano de un mueble (queda sin guardar hasta Guardar guía). Sin él, la lista es de solo lectura. */
  onChangeManual?:(furnitureId:string,rows:ManualHardware[])=>void;
  /** 0.8.55: puertas y frentes sin tirador de ese mueble. Se guarda con la guía, como lo agregado a mano. */
  onChangeWithoutHandle?:(furnitureId:string,ids:string[])=>void;
  /** 0.8.61: lado y alturas de las bisagras de ese mueble (con alguna fila, la guía suma la hoja de agujeros). Va con la guía. */
  onChangeHingeHoles?:(furnitureId:string,rows:HingeHoles[])=>void;
  /** 0.8.55: escribe la lista de compra (CSV); por defecto, con el selector de archivos de SketchUp. */
  saveShopping?:(csv:string,modelName:string)=>Promise<ExportReply>;
  /** Hay herrajes agregados a mano sin guardar (0.8.42: lo lleva App, así el aviso sigue al volver al módulo). */
  unsaved?:boolean;
  onGoToFurniture?:()=>void;
  /** 0.8.50: vuelve a leer el modelo y rehace la guía conservando lo editado; al terminar cambia `load`. */
  onRefresh?:()=>Promise<boolean>;
  /** Abre esa ficha en Materiales; con «» abre Materiales sin elegir ninguna (0.8.51, para cargar las que faltan). */
  onEditMaterial?:(catalogId:string)=>void;
  loadCatalog?:()=>Promise<HardwareCatalogItem[]>;
  hardwareStatus?:()=>Promise<HardwareStatusReply>;
  chooseHardware?:(pieceIds:string[],role:HardwareChoice|null)=>Promise<{roles:HardwareRoles}>;
  placeHardware?:(furniture:PlaceRequest[])=>Promise<{placed:number;status:HardwareStatus[]}>;
  removeHardware?:(furnitureIds:string[])=>Promise<{removed:number;status:HardwareStatus[]}>;
  /** 0.9.3: saca el LED de esas piezas. */
  removeLed?:(pieceIds:string[])=>Promise<{removed:number;status:HardwareStatus[]}>;
  /** 0.8.65: cierre, tipo y alturas por pieza: se guarda en el modelo (Ctrl+Z en SketchUp lo deshace). */
  chooseSetup?:(changes:SetupChanges)=>Promise<{setups:HardwareSetups}>;
  /** 0.8.63 «Poner tocando»: prende y apaga la herramienta Herrajes en la vista de SketchUp. */
  startPick?:()=>Promise<unknown>;
  stopPick?:()=>Promise<unknown>;
  /** 0.9.3: el tirador de la obra, para la herramienta de tocar. */
  sendHandles?:(handles:{centers:number;color:string;handles:boolean})=>Promise<unknown>;
};

const defaultLoad=(options?:CutlistLoadOptions)=>options?.fresh?request<CutlistData>('cutlist',{fresh:true}):request<CutlistData>('cutlist');
const defaultSaveShopping=(csv:string,modelName:string)=>request<ExportReply>('cutlist_csv',{csv,modelName,kind:'compra'});
const valid=(value:unknown):value is CutlistData=>!!value&&typeof value==='object'&&Array.isArray((value as CutlistData).pieces)&&Array.isArray((value as CutlistData).furniture);
const plural=(count:number,one:string,many:string)=>`${formatMm(count)} ${count===1?one:many}`;
const message=(value:unknown)=>value instanceof Error?value.message:String(value);
const roleName=(role:HardwareChoice)=>role==='door'?'puerta':role==='drawer'?'frente de cajón':role==='sliding'?'puerta corrediza':'sin herrajes';
const pieceLabel=(piece:CutlistPiece,ids:string[])=>{const codes=ids.map(id=>piece.idCodes?.[piece.ids.indexOf(id)]).filter(Boolean);return `${piece.name}${codes.length?` (${codes.join(', ')})`:''}${ids.length>1?` ×${ids.length}`:''}`;};
/** 0.8.71: en la compra, lo que va por barra se cuenta en barras; en cada mueble, en tramos. */
const barsText=(quantity:number,roll?:boolean)=>roll?plural(quantity,'rollo','rollos'):plural(quantity,'barra','barras'),runsText=(quantity:number)=>plural(quantity,'tramo','tramos');
const quantityText=(quantity:number,unit:HardwareLine['unit'])=>unit==='par'?plural(quantity,'par','pares'):formatMm(quantity);
const sourceLabel=(source:HardwareSource)=>pieceLabel({...source.piece,name:sourceName(source)},source.ids);
/** «Bisagra, Tirador y Corredera». */
const listed=(names:string[])=>names.length>1?`${names.slice(0,-1).join(', ')} y ${names[names.length-1]}`:names[0];
const drawnCount=(row:HardwareStatus)=>row.hinges+row.runners+(row.rails||0)+(row.pistons||0)+(row.handles||0)+(row.locks||0)+(row.leds?.length||0);
/** Lleva algo dibujado además del LED, que lo pone la herramienta. */
const wired=(row:HardwareStatus)=>drawnCount(row)>(row.leds?.length||0);
const drawnText=(rows:readonly HardwareStatus[])=>{const sum=(key:'hinges'|'runners'|'rails'|'pistons'|'handles'|'locks')=>rows.reduce((total,row)=>total+(row[key]||0),0),hinges=sum('hinges'),runners=sum('runners'),rails=sum('rails'),pistons=sum('pistons'),handles=sum('handles'),locks=sum('locks'),leds=ledsIn(rows).length;
  return listed([hinges&&plural(hinges,'bisagra','bisagras'),runners&&plural(runners,'corredera','correderas'),rails&&plural(rails,'riel','rieles'),pistons&&plural(pistons,'pistón','pistones'),handles&&plural(handles,'tirador','tiradores'),locks&&plural(locks,'cerradura','cerraduras'),leds&&plural(leds,'tramo de LED','tramos de LED')].filter((text):text is string=>!!text))||'nada';};
/** «A, B, C y 2 más». */
const shortList=(names:string[])=>names.length>4?`${names.slice(0,3).join(', ')} y ${names.length-3} más`:listed(names);
/** 0.8.63: dentro de su tarjeta el aviso no repite el nombre del mueble. */
const ownNote=(text:string,name:string)=>{const rest=text.startsWith(`${name}: `)?text.slice(name.length+2):text;return rest.charAt(0).toLocaleUpperCase('es')+rest.slice(1);};
const OTHER='__other__';

function Pencil(){return <svg className="cutlist-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10.5 2.5l3 3L6 13H3v-3z"/><path d="M9 4l3 3"/></svg>;}
function Cross(){return <svg className="cutlist-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8"/></svg>;}
function Warn(){return <svg className="cutlist-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2 14.5 13.5h-13z"/><path d="M8 6.5v3.2M8 11.6v.1"/></svg>;}

/** Cantidad editable de una línea agregada a mano: se aplica al escribir un entero válido; al salir vuelve a lo guardado. */
function QuantityInput({value,label,disabled,onCommit}:{value:number;label:string;disabled:boolean;onCommit:(value:number)=>void}){
  const [text,setText]=useState(String(value));
  useEffect(()=>setText(String(value)),[value]);
  const invalid=manualQuantity(text)==null;
  return <input type="number" className="hardware-qty" inputMode="numeric" min={1} max={MANUAL_HARDWARE_QUANTITY_MAX} step={1} value={text} aria-label={label} aria-invalid={invalid||undefined} disabled={disabled}
    onChange={event=>{setText(event.target.value);const next=manualQuantity(event.target.value);if(next!=null&&next!==value)onCommit(next);}} onBlur={()=>setText(String(value))}/>;
}

export default function HardwarePanel({ready,load=defaultLoad,furniture,onChangeManual,onChangeWithoutHandle,onChangeHingeHoles,saveShopping=defaultSaveShopping,unsaved=false,onGoToFurniture,onRefresh,onEditMaterial,loadCatalog=defaultLoadCatalog,
  hardwareStatus=defaultHardwareStatus,chooseHardware=defaultChooseHardware,chooseSetup=defaultChooseSetup,placeHardware=defaultPlaceHardware,removeHardware=defaultRemoveHardware,removeLed=defaultRemoveLed,startPick=defaultStartPick,stopPick=defaultStopPick,sendHandles=defaultSendHandles}:HardwarePanelProps){
  const [data,setData]=useState<CutlistData>(),[error,setError]=useState(''),[loading,setLoading]=useState(false),[notice,setNotice]=useState<{text:string;card?:string;row?:string}|null>(null),[busy,setBusy]=useState(false);
  const [furnitureId,setFurnitureId]=useState('');
  const sequence=useRef(0),uid=useId(),root=useRef<HTMLElement>(null);
  const [view,setView]=useState(hardwareView);
  useEffect(()=>keepHardwareView(view),[view]);
  // 0.8.55: artículos de la lista de compra con su detalle abierto, y el archivo recién exportado.
  const [detail,setDetail]=useState<ReadonlySet<string>>(new Set()),[exported,setExported]=useState<{text:string;file:ExportedFile}>();
  // Herrajes dibujados de muebles que ya no están: quitarlos se confirma en el mismo lugar.
  const [confirming,setConfirming]=useState(false),orphanButton=useRef<HTMLButtonElement>(null),orphanCancel=useRef<HTMLButtonElement>(null);
  // UX-17: al quitar uno agregado a mano, el foco va a la fila siguiente (o la anterior, o a Agregar) y el aviso ofrece Deshacer.
  const [undo,setUndo]=useState<{furnitureId:string;rows:ManualHardware[];manualId:string;label:string}|null>(null);
  const focusAfter=useRef<{furnitureId:string;manualId:string|null;chosen?:string}|null>(null);
  const refresh=useCallback(async(fresh=false)=>{
    if(!ready)return;
    const current=++sequence.current;setLoading(true);setError('');
    try{
      const result=await (fresh?load({fresh:true}):load());
      if(current!==sequence.current)return;
      if(!valid(result))throw new Error('Respuesta de piezas incompatible: actualizá la extensión.');
      setData(result);setFurnitureId(id=>result.furniture.some(f=>f.id===id)?id:'');
    }catch(value){if(current===sequence.current)setError(message(value));}
    finally{if(current===sequence.current)setLoading(false);}
  },[ready,load]);
  useEffect(()=>{void refresh();},[refresh]);
  const [updating,setUpdating]=useState(false);
  const update=async()=>{if(!onRefresh){await refresh(true);return;}setUpdating(true);try{await onRefresh();}finally{setUpdating(false);}};
  const {catalog,placed,setPlaced,sides,setSides,roles,setRoles,setups,setSetups,rolesState,hasRole}=useHardwareState(data,{hardwareStatus,loadCatalog,wantCatalog:true});
  const amounts=useAmounts(),fichas=useMemo(()=>hardwareFichas(catalog),[catalog]);
  // 0.9.3: el tirador de la obra. SketchUp se entera de cada cambio; si la herramienta cambia el color, vuelve acá.
  const handlePrefs=useHandles(),handles=useMemo(()=>handleChoice(handlePrefs,catalog),[handlePrefs,catalog]),{on:withHandles,centers,color}=handles;
  useEffect(()=>{if(ready)sendHandles({centers,color,handles:withHandles}).catch(()=>{/* la herramienta usa lo de fábrica */});},[ready,sendHandles,centers,color,withHandles]);
  useEffect(()=>{
    const changed=(event:Event)=>{const next=(event as CustomEvent<{color?:HandleColor}>).detail?.color,prefs=savedHandles();if(next==='negro'||next==='aluminio')saveHandles(colorPrefs(prefs,handleChoice(prefs,catalog),catalog,next));};
    window.addEventListener('planos-santo-handle-color',changed);return()=>window.removeEventListener('planos-santo-handle-color',changed);
  },[catalog]);
  const changeHandles=(prefs:HandlePrefs)=>{setError('');saveHandles(prefs);};
  const generated=useMemo(()=>new Map((furniture||[]).map(f=>[f.id,f])),[furniture]);

  // Una tarjeta por mueble del listado (los nombres son los del CSV), con todo lo suyo calculado aparte.
  const allCards=useMemo(()=>{
    if(!data)return [];
    return data.furniture.map(entry=>{
      const f=generated.get(entry.id),rows=data.pieces.filter(piece=>piece.furnitureId===entry.id);
      const computed=withLeds(computeHardware({pieces:rows},f?[f]:[],catalog,roles,setups,sides,amounts.rails,handles),ledsIn(placed),rows,catalog),manual=manualLines(f?.hardware,catalog);
      // 0.8.71: hasta acá, barrales y patas se agregaban a mano; con los dibujados también en la cuenta, sumarían dos veces.
      const twice=manual.filter(line=>computed.lines.some(own=>(own.kind==='bar'&&(own.bar?.rail?railName(line.name):own.key.startsWith('led:')?barName(line.name)==='Perfil LED':barName(line.name)))||(own.kind==='leg'&&legName(line.name)))).map(line=>line.name);
      if(twice.length)computed.notes.push(`${listed([...new Set(twice)])}: agregado a mano, y ya se cuenta por lo dibujado. Si es lo mismo, quitá lo agregado a mano.`);
      const shape=f?shapeSuggestions([f],rows,roles):{suggestions:[],unconfirmed:[] as string[]};
      // 0.8.63: lo elegido que dice lo mismo que el nombre no se lista; tampoco los costados de una puerta que ya se cuenta entera.
      const whole=new Set(computed.lines.flatMap(line=>line.sources.flatMap(source=>Object.values(source.parts||{}).flat())));
      const chosen=rows.flatMap(piece=>(['door','drawer','sliding','none'] as const).map(role=>({key:`${piece.id}:${role}`,piece,role,ids:piece.ids.filter(id=>roles[id]===role&&!(role==='none'&&whole.has(id)))}))).filter(item=>item.ids.length&&(slidingDoor(item.piece.name)?'sliding':hardwareRole(item.piece.name))!==item.role);
      const plan=f&&rows.some(hasRole)?planFurniture(f,rows,sides,roles,undefined,setups,amounts.rails,handles):undefined;
      const screws=f?screwPlan(f,computed.lines,roles,amounts):undefined;
      return {id:entry.id,name:entry.name,generated:f,screws,computed,sliding:f?slidingSuspects(f,computed.lines):[],manual,shape,chosen,plan,placed:placedIn(placed,entry.id)};
    });
  // hasRole solo depende de roles (ya en la lista).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[data,generated,catalog,roles,setups,sides,placed,amounts,handles]);
  // La lista de compra es siempre de toda la obra; el filtro es de «Por mueble».
  const shopping=view==='shopping',cards=useMemo(()=>shopping||!furnitureId?allCards:allCards.filter(card=>card.id===furnitureId),[allCards,shopping,furnitureId]);
  const items=useMemo(()=>shoppingList(allCards.map(card=>({id:card.id,name:card.name,lines:card.computed.lines,manual:card.manual,screws:card.screws?.totals})),catalog,amounts),[allCards,catalog,amounts]);
  // Avisos y sugerencias que pueden cambiar la compra: se resuelven en la tarjeta de cada mueble.
  const toReview=shopping?allCards.filter(card=>card.computed.notes.length||card.sliding.length||card.shape.suggestions.length||card.shape.unconfirmed.length).map(card=>card.name):[];
  const undefinedItems=items.filter(item=>item.pending.length).length;
  const orphans=placed.filter(row=>row.orphan&&drawnCount(row)>0),orphanCount=orphans.reduce((sum,row)=>sum+drawnCount(row),0);
  useEffect(()=>{if(confirming)orphanCancel.current?.focus();},[confirming]);
  // Desde la lista, al mueble: su tarjeta en «Por mueble».
  const goToCard=useRef<string|null>(null);
  useEffect(()=>{
    const id=goToCard.current;if(!id||shopping)return;goToCard.current=null;
    const title=root.current?.querySelector<HTMLElement>(`section.hardware-card[data-furniture="${CSS.escape(id)}"] h3`);
    title?.scrollIntoView({block:'start'});title?.focus({preventScroll:true});
  },[shopping]);
  const plans=cards.flatMap(card=>card.plan?[card.plan]:[]);
  const placedHere=cards.flatMap(card=>card.placed?[card.placed]:[]);
  const unconfirmed=cards.flatMap(card=>card.shape.unconfirmed);
  const sidesChanged=placedHere.some(row=>plans.some(plan=>plan.doors.some(door=>row.sides[door.pieceId]&&row.sides[door.pieceId]!==door.side)));
  const heightsChanged=placedHere.some(row=>plans.some(plan=>plan.doors.some(door=>hingesMoved(row,door))));
  const runnersChanged=placedHere.some(row=>plans.some(plan=>drawingChanged(row,plan)));
  // 0.9.4: lo que quedó dibujado de piezas que ya no llevan herrajes, y los tiradores y cerraduras que faltan en lo ya colocado.
  const known=!rolesState.error,stale=cards.filter(card=>known&&card.placed&&leftBehind(card.placed,card.plan,{roles,nameOf:id=>data?.pieces.find(piece=>piece.ids.includes(id))?.name||''}));
  const frontsMoved=cards.some(card=>card.placed&&card.plan&&!stale.includes(card)&&frontsChanged(card.placed,card.plan));
  const missing=cards.flatMap(card=>{const own=known&&card.placed&&card.plan&&wired(card.placed)?frontsMissing(card.placed,card.plan):null;return own&&own.handles+own.locks?[{name:card.name,...own}]:[];});
  const missingHandles=missing.reduce((sum,own)=>sum+own.handles,0),missingLocks=missing.reduce((sum,own)=>sum+own.locks,0);
  const totals=hardwareTotals(cards.flatMap(card=>card.computed.lines),cards.flatMap(card=>card.manual));
  // 0.8.51: los que no tienen ficha se nombran una vez arriba; en su renglón queda la marca.
  const withoutFicha=[...new Set(cards.flatMap(card=>card.computed.lines.filter(line=>line.warning===NO_FICHA).map(line=>line.bar?.article||line.name)))];
  const canPlace=!busy&&!loading&&rolesState.ready&&(stale.length>0||plans.some(plan=>plan.placements.length));
  useEffect(()=>{
    const target=focusAfter.current,card=target&&root.current?.querySelector(`section.hardware-card[data-furniture="${CSS.escape(target.furnitureId)}"]`);
    if(!target||!card)return;
    focusAfter.current=null;
    const row=target.chosen?card.querySelector<HTMLElement>(`li[data-chosen="${CSS.escape(target.chosen)}"] button`):target.manualId?card.querySelector<HTMLElement>(`[data-manual="${CSS.escape(target.manualId)}"] button[aria-label^="Quitar "]`):null;
    (row||card.querySelector<HTMLElement>('.hardware-add-toggle button:not(:disabled), .hardware-add select, .hardware-add input'))?.focus();
  },[cards]);

  // 0.8.50: al guardar la guía se va el aviso de lo agregado o quitado (y su Deshacer), que ya no está pendiente.
  const wasUnsaved=useRef(unsaved);
  useEffect(()=>{if(wasUnsaved.current&&!unsaved){setNotice(null);setUndo(null);}wasUnsaved.current=unsaved;},[unsaved]);

  // `card`: el mueble donde se muestra el aviso; sin él, arriba.
  async function run(operation:()=>Promise<string>,card?:string){
    setBusy(true);setNotice(null);setError('');setUndo(null);
    try{const text=await operation();if(text)setNotice({text,card});}catch(value){setError(message(value));}
    finally{setBusy(false);}
  }
  // 0.8.39: elegir para una pieza (o quitar la elección con null). Se guarda en el modelo; Ctrl+Z lo deshace.
  const choose=(card:string,ids:string[],role:HardwareChoice|null,label:string)=>run(async()=>{const result=await chooseHardware(ids,role);setRoles(result.roles);return label;},card);
  // 0.8.65: se ve en el acto y se guarda en el modelo; si no se pudo, vuelve lo que el modelo tiene.
  const changeSetup=(changes:SetupChanges)=>{
    setError('');setSetups(old=>changedSetups(old,changes));
    chooseSetup(changes).catch(value=>{setError(message(value));return hardwareStatus().then(reply=>setSetups(reply.setups||{}),()=>{});});
  };
  // 0.8.49: sacar lo calculado de una pieza. Queda en «Elegidos por pieza» (ahí va el foco), donde se vuelve atrás.
  const without=(cardId:string,sources:HardwareSource[])=>run(async()=>{
    const result=await chooseHardware([...new Set(sources.flatMap(sourceIds))],'none');
    focusAfter.current={furnitureId:cardId,manualId:null,chosen:`${sources[0].piece.id}:none`};setRoles(result.roles);
    return `${listed(sources.map(sourceLabel))}: no lleva herrajes. Para volver atrás, quitá la elección en «Elegidos por pieza».`;
  },cardId);
  // 0.9.3: el LED no se elige por pieza: se saca del modelo.
  const withoutLed=(cardId:string,source:HardwareSource)=>run(async()=>{const result=await removeLed(source.ids);setPlaced(result.status);return `${sourceLabel(source)}: sin LED. Ctrl+Z en SketchUp lo deshace.`;},cardId);
  // 0.8.58: las puertas que parecen corredizas, todas juntas. 0.8.72: quedan como corredizas, con sus rieles, y no sin herrajes.
  const asSliding=(cardId:string,sources:HardwareSource[])=>run(async()=>{
    const result=await chooseHardware([...new Set(sources.flatMap(source=>source.ids))],'sliding');
    focusAfter.current={furnitureId:cardId,manualId:null,chosen:`${sources[0].piece.id}:sliding`};setRoles(result.roles);
    return 'Listo: corredizas, sin bisagras. Si no llevan tirador, sacalo con la × en «Tirador». Para volver atrás, quitá la elección en «Elegidos por pieza».';
  },cardId);
  // 0.8.55: solo el tirador; las bisagras o las correderas quedan. Va con la guía y se vuelve a poner en el mismo lugar.
  const changeHandle=(card:{id:string;generated?:Furniture},source:HardwareSource,off:boolean)=>{
    if(!onChangeWithoutHandle||!card.generated)return;
    const ids=sourceIds(source),rest=(card.generated.withoutHandle||[]).filter(id=>!ids.includes(id));
    if(off)focusAfter.current={furnitureId:card.id,manualId:null,chosen:`${source.piece.id}:tirador`};
    // 0.9.4: sacado solo en el modelo, volver a ponerlo no cambia la guía.
    if(off||rest.length!==(card.generated.withoutHandle||[]).length)onChangeWithoutHandle(card.id,off?[...rest,...ids]:rest);
    // 0.9.3: lo puesto o sacado con la herramienta mandaría sobre esto.
    const own=ids.filter(id=>setups[id]?.handle==='none'||(off&&setups[id]?.handle!=null));if(own.length)changeSetup(Object.fromEntries(own.map(id=>[id,{handle:null}])));
    setError('');setUndo(null);setNotice({card:card.id,text:off?`${sourceLabel(source)}: sin tirador. Se vuelve a poner en «Elegidos por pieza».`:`${sourceLabel(source)}: con tirador.`});
  };
  // 0.9.4: solo la cerradura, como destildarla en «Tiradores y cerraduras».
  const withoutLock=(cardId:string,source:HardwareSource)=>{
    focusAfter.current={furnitureId:cardId,manualId:null};changeSetup(Object.assign({},...source.ids.map(id=>movedSetup(setups,id,source.parts?.[id],{lock:null}))));
    setUndo(null);setNotice({card:cardId,text:`${sourceLabel(source)}: sin cerradura. Se vuelve a poner en «Tiradores y cerraduras».`});
  };
  const removeOrphans=()=>{setConfirming(false);return run(async()=>{
    const result=await removeHardware(orphans.map(row=>row.furnitureId));setPlaced(result.status);
    return `${plural(result.removed,'herraje quitado','herrajes quitados')} del modelo. Ctrl+Z en SketchUp lo deshace.`;
  });};
  const cancelOrphans=()=>{setConfirming(false);requestAnimationFrame(()=>orphanButton.current?.focus());};
  const exportShopping=()=>run(async()=>{
    setExported(undefined);
    const result=await saveShopping(shoppingCsv(items),data?.modelName||'');
    if(result?.cancelled)return '';
    const text=`Lista de compra guardada${result&&exportedName(result)?`: ${exportedName(result)}`:''}.${undefinedItems?` ${plural(undefinedItems,'artículo queda','artículos quedan')} por definir.`:''}`,file=result&&exportedFile(result);
    if(file)setExported({text,file});
    return text;
  });
  // Colocar reemplaza lo que había en esos muebles (un mueble sin herrajes que colocar se limpia).
  const placeInModel=()=>run(async()=>{
    // 0.9.4: uno sin ninguna pieza con herrajes no tiene plan, y lo dibujado quedaba.
    const target=cards.filter(card=>card.plan?.placements.length||(card.placed&&card.plan)||stale.includes(card)).map(card=>({id:card.id,placements:card.plan?.placements||[]}));
    const result=await placeHardware(target);setPlaced(result.status);
    if(!result.placed)return 'Listo: se sacaron del modelo los herrajes que ya no van. Ctrl+Z en SketchUp lo deshace.';
    return `${plural(result.placed,'herraje colocado','herrajes colocados')} en el modelo, en la etiqueta «Planos Santo · Herrajes». Ctrl+Z en SketchUp lo deshace.`;
  });
  // 0.8.63: la herramienta Herrajes trabaja sola en la vista (elige, calcula y guarda); acá se prende y se ve lo que dejó.
  const [picking,setPicking]=useState(false);
  useEffect(()=>{
    const changed=(event:Event)=>{const state=(event as CustomEvent<{active?:boolean;mode?:string}>).detail;if(typeof state?.active==='boolean')setPicking(state.active&&state.mode==='hardware');};
    window.addEventListener('planos-santo-smart-paint',changed);return()=>window.removeEventListener('planos-santo-smart-paint',changed);
  },[]);
  const togglePick=async()=>{setError('');try{await(picking?stopPick():startPick());setPicking(!picking);}catch(value){setError(message(value));}};
  // «Más» se va cuando ya no queda nada dibujado: el foco pasa al botón principal (o a «Por mueble» si está apagado).
  const mainButton=useRef<HTMLButtonElement>(null),focusMain=useRef(false);
  useEffect(()=>{
    if(busy||!focusMain.current)return;focusMain.current=false;
    if(document.activeElement===document.body)(mainButton.current?.disabled?root.current?.querySelector<HTMLElement>('.hardware-views button'):mainButton.current)?.focus();
  },[busy]);
  const removeFromModel=()=>run(async()=>{
    const result=await removeHardware(placedHere.map(row=>row.furnitureId));setPlaced(result.status);focusMain.current=true;
    return `${plural(result.removed,'herraje quitado','herrajes quitados')} del modelo. Ctrl+Z en SketchUp lo deshace.`;
  });
  // `row`: el aviso va arriba de ese renglón a mano, el que sigue al que cambió: así no corre el campo que se escribe.
  function changeManual(id:string,rows:ManualHardware[],text:string,row?:string){
    if(!onChangeManual)return;
    onChangeManual(id,rows);setError('');setNotice({text,card:id,row});setUndo(null);
  }
  function removeManual(card:{id:string;name:string;generated?:Furniture;manual:{id:string;name:string}[]},line:{id:string;name:string}){
    const rows=card.generated?.hardware||[],index=card.manual.findIndex(row=>row.id===line.id),next=card.manual[index+1]||card.manual[index-1];
    focusAfter.current={furnitureId:card.id,manualId:next?.id??null};
    changeManual(card.id,rows.filter(row=>row.id!==line.id),`${line.name} quitado de ${card.name}.`,card.manual[index+1]?.id);
    setUndo({furnitureId:card.id,rows,manualId:line.id,label:`${line.name} vuelve a ${card.name}.`});
  }
  function undoRemove(){
    if(!undo)return;
    focusAfter.current={furnitureId:undo.furnitureId,manualId:undo.manualId};
    changeManual(undo.furnitureId,undo.rows,undo.label,undo.manualId);
  }

  // 0.8.50: el aviso y su Deshacer van en la tarjeta del mueble, donde estaba el renglón: a la vista aunque la tarjeta sea larga.
  const noticeCard=notice?.card&&cards.some(card=>card.id===notice.card)?notice.card:undefined;
  const noticeBox=notice&&<div className="hardware-notice"><p className="cutlist-notice" role="status">{notice.text}</p>
    {undo&&<button type="button" className="cutlist-link-button" onClick={undoRemove}>Deshacer</button>}
    {exported?.text===notice.text&&<ExportOpenActions file={exported.file} onError={setError}/>}</div>;

  if(!ready)return <section className="cutlist hardware cutlist-empty" aria-labelledby={`${uid}-title`}><span className="eyebrow">HERRAJES</span><h2 id={`${uid}-title`}>Primero generá las guías en Muebles</h2><p>Los herrajes se calculan con las piezas de los muebles generados.</p>{onGoToFurniture&&<button type="button" className="primary" onClick={onGoToFurniture}>Ir a Muebles</button>}</section>;

  return <section ref={root} className="cutlist hardware" aria-labelledby={`${uid}-title`} aria-busy={loading||busy||undefined}>
    <header className="cutlist-head page-header is-quiet">
      <h2 id={`${uid}-title`} className="page-header-title">Herrajes</h2>
      <div className="page-header-text hardware-summary">
        {!!data?.furniture.length&&<div className="hardware-views" role="group" aria-label="Ver herrajes">{([['furniture','Por mueble'],['shopping','Lista de compra']] as const).map(([id,label])=><button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)}>{label}</button>)}</div>}
        {!shopping&&(data?.furniture.length??0)>1&&<div className="cutlist-field"><label className="sr-only" htmlFor={`${uid}-furniture`}>Mueble</label><select id={`${uid}-furniture`} value={furnitureId} onChange={event=>setFurnitureId(event.target.value)}><option value="">Todos los muebles</option>{data?.furniture.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></div>}
        {/* 0.8.63: lo dibujado se dice en la tarjeta de cada mueble; acá, solo lo que lleva la obra. */}
        <p className="cutlist-totals" role="status">{data?[...(totals.length?totals:['Sin herrajes']),
          shopping&&undefinedItems?`${undefinedItems} por definir`:''].filter(Boolean).join(' · '):loading?'Leyendo piezas del modelo…':''}</p>
      </div>
      <div className="cutlist-actions page-header-actions">
        {/* 0.8.63: tocar es la forma habitual; «Colocar» sirve para hacer todo el mueble de una vez. */}
        {!shopping&&<button type="button" className="cutlist-generate" aria-pressed={picking} disabled={busy} title="Elegí Puerta, Cajón, Corrediza, Pistón, Tirador, Cerradura o LED en la vista de SketchUp y tocá cada pieza" onClick={()=>void togglePick()}>Poner tocando</button>}
        {shopping?<button type="button" className="cutlist-generate" disabled={busy||loading||!rolesState.ready||!items.length} title="Guarda la lista de toda la obra en un CSV para Excel" onClick={()=>void exportShopping()}>Exportar lista</button>
        :<button ref={mainButton} type="button" disabled={!canPlace} title="Bisagras, correderas, rieles, pistones y tiradores en un grupo propio de cada mueble, sin tocar las piezas" onClick={()=>void placeInModel()}>{placedHere.some(wired)?'Volver a colocar':'Colocar en el modelo'}</button>}
        {/* 0.8.63: solo cuando hay algo dibujado; antes era un menú con su única opción apagada. */}
        {!shopping&&placedHere.length>0&&<ActionMenu label="Más acciones de herrajes" text="Más" items={[{label:'Quitar del modelo',disabled:busy||loading,onSelect:()=>void removeFromModel()}]}/>}
        <HelpPopover title="Herrajes"><p>Calculados: una pieza «Puerta» lleva bisagras y tirador; «Frente de cajón» (o «Fte») lleva un par de correderas y tirador; una «Puerta corrediza», tirador y sus rieles; una puerta o un frente «fijo», «falso» o «ciego», nada. Un estante marcado «Regulable» en Muebles o en Planos A4 suma 4 soportes. Una puerta hecha de varias piezas cuenta una sola vez. La × junto a una pieza la deja sin herrajes (en un riel, a las hojas de ese hueco); en «Tirador» y en «Cerradura» saca solo eso. Se vuelve atrás en «Elegidos por pieza» o en «Tiradores y cerraduras». Las piezas que por su forma parecen puertas o frentes de cajón aparecen como sugeridas; lo que elegís manda sobre el nombre y se guarda en el modelo.</p>
          <p>Bisagras según el alto de la puerta: {HARDWARE_RULES.hinges.map(rule=>rule.upTo===Infinity?`más alto, ${rule.count}`:`hasta ${formatMm(rule.upTo)} mm, ${rule.count}`).join('; ')}. Correderas: el largo más grande ({HARDWARE_RULES.runnerLengthsMm.map(formatMm).join(', ')} mm) que entra en la profundidad del mueble menos {formatMm(HARDWARE_RULES.runnerMarginMm)} mm y detrás del frente, sin pasar el largo de la caja del cajón; si no entra ninguno, el par queda con el largo a definir. Siempre se cuentan por par. El nombre sale de la ficha de herraje de la biblioteca (la favorita si hay varias).</p>
          <p>Lista de compra: un renglón por artículo con el total de toda la obra.</p>
          <p>Tornillos: donde el canto de un tablero toca la cara de otro van {jointScrews(0).count} de {SCREW_RULES.assembly} mm, o {jointScrews(9999).count} si la unión pasa los {SCREW_RULES.deep}; {SCREW_RULES.plinth} por el piso a la banquina, y de {SCREW_RULES.sideBySide} para unir módulos, la caja del cajón a su frente y una tapa de escritorio regrosada ({SCREW_RULES.deskShort} por cada lado corto y {SCREW_RULES.deskLong} por cada lado largo). No cuentan puertas, estantes regulables, fondos finos ni piezas inclinadas. Los de {SCREW_RULES.hardware} son de los herrajes calculados. Cuántos lleva cada bisagra, par de correderas, pistón, frente de cajón y unión de módulos se cambia en «Cantidades del taller», en Lista de compra. Suman a la lista de compra, no al CSV de Piezas. La hoja de armado se pide en Opciones, en las opciones de guardado.</p>
          <p>Barrales, perfiles y golas de aluminio dibujados se compran en barras de {formatMm(amounts.barMm)} mm, o del largo que diga su ficha: la lista reparte los tramos de toda la obra, con {String(amounts.kerfMm).replace('.',',')} mm por corte, y dice qué sale de cada barra. Una gola de melamina de 18 sale de la placa y no se cuenta acá. Las patas se cuentan de a una; una de más de {BAR_RULES.legMaxMm} mm se cuenta solo si su nombre dice «regulable».</p>
          <p>A mano: elegí una ficha o escribí un nombre, con su cantidad. Se guarda con la guía (Guardar guía) y suma al CSV y al paquete de obra de Piezas.</p>
          <p>Tiradores: con «Sí» van en todas las puertas y frentes de cajón, en la compra y en el modelo. En una puerta, del lado contrario a las bisagras, a {HANDLE_RULES.edge} mm del borde y con el agujero a {HANDLE_RULES.end} de la punta: abajo en una alacena, arriba en un bajo mesada. Una puerta alta que sale del piso lo lleva a {formatMm(HANDLE_RULES.tall)} mm del piso. En un cajón, centrado y a {HANDLE_RULES.end} del canto de arriba. La distancia entre agujeros sale del nombre de la ficha («128 mm»). Las cerraduras se suman por pieza, y ahí mismo una sola puerta puede quedar «Sin tirador».</p>
          <p>Colocar en el modelo dibuja formas simples para verificar, en un grupo por mueble fuera de las piezas: no cambian Piezas, las guías ni Maderera. Si movés un mueble, volvé a colocar.</p>
          <p>Poner tocando (también en la barra de SketchUp, «Herrajes»): elegís Puerta, Cajón, Corrediza, Pistón, Tirador, Cerradura o LED y cada clic le pone a esa pieza lo que lleva por su tamaño; abajo se eligen el cierre, telescópica u oculta, y la altura (con «A mano» la pregunta al tocar); «Quitar» lo saca. Las corredizas de un hueco comparten un riel en el techo y otro en el piso, de lateral a lateral y de placard o de oficina, y suman a la compra como tramos de barra; los carros, las guías y los topes se agregan a mano. Si tu sistema ya trae los rieles, poné 0 en «Cantidades del taller».</p>
          <p>LED: con «Poner tocando» tocás un estante, un techo o un piso y le queda un perfil de todo el ancho libre. En Lista de compra salen el perfil en barras, la tira en rollos, dos tapas por tramo, los clips y la fuente: metros por W/m más el margen, y la potencia comercial que alcanza (24, 36, 60, 100, 150 o 200 W; si pasa, varias). La cuenta es una para toda la obra: si los muebles van separados, puede hacer falta una fuente por mueble. Una pieza dibujada que se llama «Perfil LED» cuenta igual.</p>
          <p>Correderas: la telescópica va al costado de la caja y la oculta, debajo; la oculta es {HARDWARE_RULES.hiddenOverBoxMm} mm más larga que la caja. El cierre suave o común cambia el nombre en la compra y busca la ficha que lo diga. «Arriba» en Bisagras es una puerta que se levanta: bisagras en el canto de arriba y pistones a los costados. La fuerza de los pistones sale del peso de la puerta (melamina de su espesor, con tirador) y de su alto, con la tabla de Häfele; una puerta de vidrio o aluminio pesa distinto: elegila a mano. Las medidas de las ocultas y de los pistones son una guía general: confirmalas con la ficha del herraje. Se guardan en el modelo.</p>
          <p>Alturas de las bisagras: del canto de abajo de la puerta al centro de cada una. Automáticas: la primera y la última a {PLACEMENT_RULES.endMarginMm} mm de las puntas (menos en puertas chicas) y el resto parejo. «Cambiar» las deja escribir; «Automáticas» vuelve atrás. La hoja de agujeros sale al final de cada mueble en la guía, con las cazoletas en las puertas, las bases, las correderas y los pistones en los laterales, y las puertas que abren hacia arriba con su techo.</p></HelpPopover>
      </div>
    </header>
    <div className="cutlist-sheet hardware-sheet">
      {error&&<div role="alert" className="cutlist-error"><span>{error}</span><button type="button" disabled={loading||updating} onClick={()=>void update()}>{onRefresh?'Actualizar desde el modelo':'Reintentar'}</button></div>}
      {rolesState.error&&<div role="alert" className="cutlist-error"><span>{rolesState.error}</span><button type="button" onClick={()=>void refresh(true)}>Reintentar</button></div>}
      {!!data?.furniture.length&&<HandlesBar prefs={handlePrefs} choice={handles} catalog={catalog} onChange={changeHandles}/>}
      {picking&&<p className="hardware-pick" role="status">En SketchUp: elegí Puerta, Cajón, Corrediza, Pistón, Tirador, Cerradura o LED arriba en la vista y tocá cada pieza. Esc termina.</p>}
      {!noticeCard&&noticeBox}
      {busy&&<p className="hardware-busy" role="status">Trabajando en SketchUp…</p>}
      {unsaved&&<p className="hardware-unsaved" role="note">{furniture?.some(f=>f.hardware)?'Herrajes agregados':'Herrajes'} sin guardar: usá Guardar guía (Ctrl+S).</p>}
      {!shopping&&sidesChanged&&<p className="cutlist-warning" role="note">Cambiaste el lado de alguna puerta: volvé a colocar.</p>}
      {!shopping&&heightsChanged&&<p className="cutlist-warning" role="note">Cambió la altura de alguna bisagra: volvé a colocar.</p>}
      {!shopping&&runnersChanged&&!sidesChanged&&<p className="cutlist-warning" role="note">Cambió un codo, una corredera, un riel o un pistón: volvé a colocar.</p>}
      {!shopping&&stale.length>0&&<p className="cutlist-warning" role="note">{shortList(stale.map(card=>card.name))}: en el modelo quedan herrajes que ya no {stale.length>1?'llevan':'lleva'}. Volvé a colocar.</p>}
      {!shopping&&missing.length>0&&<p className="cutlist-warning" role="note">Falta colocar {listed([missingHandles&&plural(missingHandles,'tirador','tiradores'),missingLocks&&plural(missingLocks,'cerradura','cerraduras')].filter((text):text is string=>!!text))}{cards.length>1&&` en ${shortList(missing.map(own=>own.name))}`}.</p>}
      {!shopping&&frontsMoved&&!sidesChanged&&<p className="cutlist-warning" role="note">Cambió un tirador o una cerradura: volvé a colocar.</p>}
      {!shopping&&unconfirmed.length>0&&<p className="hardware-hint" role="note">Para sugerir por la forma, confirmá el frente en Muebles: {shortList(unconfirmed)}.</p>}
      {!shopping&&withoutFicha.length>0&&<p className="hardware-hint hardware-no-ficha-note" role="note"><Warn/><span>{NO_FICHA}: {listed(withoutFicha)}.</span>
        {onEditMaterial&&<button type="button" className="cutlist-link-button" onClick={()=>onEditMaterial('')}>Cargar en Materiales</button>}</p>}
      {!shopping&&orphans.length>0&&<div className="hardware-orphans" role="group" aria-label="Herrajes sin mueble">
        <p>Quedaron herrajes dibujados de muebles borrados o metidos en otro grupo: {listed(orphans.map(row=>`${row.furnitureName||'Mueble sin nombre'} (${drawnText([row])})`))}.</p>
        {confirming?<div role="alertdialog" aria-label={`¿Quitar ${plural(orphanCount,'herraje dibujado','herrajes dibujados')}?`} className="hardware-confirm" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancelOrphans();}}}>
          <strong>¿Quitar {plural(orphanCount,'herraje dibujado','herrajes dibujados')}?</strong><button ref={orphanCancel} type="button" onClick={cancelOrphans}>Cancelar</button><button type="button" className="hardware-danger" disabled={busy} onClick={()=>void removeOrphans()}>Quitar</button></div>
        :<button ref={orphanButton} type="button" disabled={busy||loading} onClick={()=>setConfirming(true)}>Quitar del modelo…</button>}
      </div>}
      {data&&!data.furniture.length&&<p className="cutlist-none">Los muebles generados no tienen piezas.</p>}
      {toReview.length>0&&<p className="hardware-hint" role="note">Antes de comprar, mirá los avisos de {shortList(toReview)} en «Por mueble».</p>}
      {shopping&&!!data?.furniture.length&&<AmountsPanel amounts={amounts} onChange={saveAmounts}/>}
      {shopping&&data&&(items.length?<div className="cutlist-table-wrap"><table className="cutlist-table hardware-table hardware-shopping">
        <caption className="sr-only">Lista de compra de toda la obra</caption>
        <thead><tr><th scope="col">Herraje</th><th scope="col" className="qty">Cant.</th><th scope="col">SKU</th><th scope="col">Proveedor</th><th scope="col">Muebles</th></tr></thead>
        <tbody>{items.map((item,index)=>{const expanded=detail.has(item.key),panel=`${uid}-buy-${index}`,length=item.lengthMm&&!item.name.includes(String(item.lengthMm))?`${formatMm(item.lengthMm)} mm`:'';return <Fragment key={item.key}>
          <tr data-item={item.key} className={item.pending.length?'is-pending':undefined}>
            <td><span className="hardware-name">{item.name}</span>{length&&<small className="cutlist-detail"> {length}</small>}{item.bars&&/\bled\b/i.test(item.name)&&<small className="cutlist-detail"> · {(item.bars.cuts.flat().reduce((sum,mm)=>sum+mm,0)/1000).toLocaleString('es-AR',{maximumFractionDigits:1})} m en total</small>}{item.detail&&<small className="cutlist-detail"> {item.detail}</small>}{item.pending.length>0&&<span className="cutlist-warn"><Warn/>{item.pending.join(' · ')}</span>}</td>
            <td className="num qty">{item.bars?barsText(item.quantity,item.bars.roll):quantityText(item.quantity,item.unit)}</td><td>{item.sku}</td><td>{item.supplier}</td>
            <td><button type="button" className="cutlist-link-button" aria-expanded={expanded} aria-controls={expanded?panel:undefined} aria-label={`${plural(item.furniture.length,'mueble','muebles')} ${item.bars?'y cortes de':'con'} ${item.name}`} onClick={()=>setDetail(old=>{const next=new Set(old);if(!next.delete(item.key))next.add(item.key);return next;})}>{plural(item.furniture.length,'mueble','muebles')}{item.bars&&' y cortes'}</button></td>
          </tr>
          {expanded&&<tr className="hardware-shopping-detail"><td colSpan={5}><ul id={panel} aria-label={`Muebles con ${item.name}`}>{item.furniture.map(row=><li key={row.id}><button type="button" className="cutlist-link-button" onClick={()=>{goToCard.current=row.id;setFurnitureId('');setView('furniture');}}>{row.name}</button> {item.bars||item.detail?runsText(row.quantity):quantityText(row.quantity,item.unit)}</li>)}</ul>
            {item.bars&&<ol className="hardware-cuts" aria-label={`Cortes de ${item.name}`}>{item.bars.cuts.map((cuts,i)=><li key={i}><b>{item.bars!.roll?'Rollo':'Barra'} {i+1}</b> {barText(cuts,item.bars!.lengthMm,item.bars!.kerfMm)}</li>)}</ol>}</td></tr>}
        </Fragment>;})}</tbody>
      </table></div>:data.furniture.length>0&&<p className="cutlist-none">Ningún mueble lleva herrajes todavía.</p>)}
      {!shopping&&cards.map(card=>{
        const titleId=`${uid}-${card.id}-title`,doors=card.plan?.doors||[],drawers=card.plan?.drawers||[],lifts=card.plan?.lifts||[],closing=[...doors,...drawers].map(item=>item.pieceId),onSetup=rolesState.ready?changeSetup:undefined,notes=[...card.computed.notes,...(card.plan?.notes||[])];
        const empty=!card.computed.lines.length&&!card.manual.length;
        // «No lleva herrajes», uno por pieza: en la primera fila donde aparece. 0.9.4: las de tirador y cerradura sacan solo eso.
        const offered=new Set<string>();
        /** 0.9.4: un riel es de todas las hojas de su hueco: se sacan juntas, o lo llevaría otra. */
        const whole=(line:HardwareLine,source:HardwareSource):HardwareSource[]=>{
          const ids=line.bar?.rail?card.plan?.rails.filter(rail=>source.ids.some(id=>rail.ids.includes(id))).flatMap(rail=>rail.ids)||[]:[];
          const leaves=(card.computed.fronts||[]).flatMap(own=>{const found=own.ids.filter(id=>ids.includes(id));return found.length?[{...own,ids:found}]:[];});
          return leaves.length?leaves:[source];
        };
        // 0.8.50: lo agregado a mano que ya está calculado (la misma corredera) va en ese renglón, que suma los dos.
        const joined=new Map<string,ManualLine>();
        for(const manual of card.manual){const line=card.computed.lines.find(item=>!joined.has(item.key)&&sameHardware(item,manual));if(line)joined.set(line.key,manual);}
        const own=card.manual.filter(line=>![...joined.values()].includes(line));
        const noticeRow=noticeCard===card.id&&notice?.row&&own.some(line=>line.id===notice.row)?notice.row:undefined;
        const quantityInput=(line:ManualLine)=><QuantityInput value={line.quantity} label={`Cantidad de ${line.name}`} disabled={!onChangeManual}
          onCommit={value=>changeManual(card.id,(card.generated?.hardware||[]).map(row=>row.id===line.id?{...row,quantity:value}:row),`${line.name}: ${quantityText(value,line.unit)} en ${card.name}.`,card.manual[card.manual.findIndex(row=>row.id===line.id)+1]?.id)}/>;
        const removeButton=(line:ManualLine)=>onChangeManual&&<button type="button" className="cutlist-icon-button" aria-label={`Quitar ${line.name} de ${card.name}`} title="Quitar"
          onClick={()=>removeManual(card,line)}><Cross/></button>;
        return <section key={card.id} className={`hardware-card${empty?' is-empty':''}`} aria-labelledby={titleId} data-furniture={card.id}>
          <div className="hardware-card-head">
            <h3 id={titleId} tabIndex={-1}>{card.name}</h3>
            {empty&&<span className="hardware-empty">Sin herrajes</span>}
            {card.placed&&<span className="hardware-placed">En el modelo: {drawnText([card.placed])}</span>}
          </div>
          {!empty&&<div className="cutlist-table-wrap"><table className="cutlist-table hardware-table">
            <caption className="sr-only">Herrajes de {card.name}</caption>
            <thead><tr><th scope="col">Herraje</th><th scope="col" className="qty">Cant.</th><th scope="col">Origen</th><th scope="col" className="hardware-tools-col"><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {card.computed.lines.map(line=><tr key={line.key} className="is-calculated" data-hardware={line.key}>
                <td><span className="hardware-name">{line.ficha?.name||line.name}</span>{line.ficha&&line.ficha.name!==line.name&&<small className="cutlist-detail"> ({line.name})</small>}
                  {line.warning===NO_FICHA?<span className="hardware-no-ficha" title={NO_FICHA}><Warn/><span className="sr-only">{NO_FICHA}</span></span>:line.warning&&<span className="cutlist-warn"><Warn/>{line.warning}</span>}</td>
                <td className="num qty">{quantityText(line.quantity+(joined.get(line.key)?.quantity||0),line.unit)}</td>
                <td><span className="hardware-sources">{line.sources.map(source=>{
                  // 0.8.57: los soportes salen de lo marcado en Muebles o Planos A4: se sacan ahí, no con «no lleva herrajes».
                  const apart=line.kind==='support'||line.kind==='handle'||line.kind==='lock'||line.key.startsWith('led:'),first=!apart&&!source.ids.every(id=>offered.has(id)),label=sourceLabel(source),all=first?whole(line,source):[source];if(!apart)source.ids.forEach(id=>offered.add(id));
                  return <span key={source.ids[0]} className="hardware-source">{sourceText(source)}{first&&<button type="button" className="cutlist-icon-button hardware-without" disabled={busy||!rolesState.ready} aria-label={`${listed(all.map(sourceLabel))}: no lleva herrajes`} title={all[0]===source?'No lleva herrajes':'Estas corredizas no llevan herrajes'} onClick={()=>void without(card.id,all)}><Cross/></button>}
                    {line.key.startsWith('led:')&&<button type="button" className="cutlist-icon-button hardware-without" disabled={busy} aria-label={`${label}: quitar el LED`} title="Quitar el LED" onClick={()=>void withoutLed(card.id,source)}><Cross/></button>}
                    {line.kind==='lock'&&<button type="button" className="cutlist-icon-button hardware-without" disabled={busy||!rolesState.ready} aria-label={`${label}: sin cerradura`} title="Sin cerradura" onClick={()=>withoutLock(card.id,source)}><Cross/></button>}
                    {line.kind==='handle'&&onChangeWithoutHandle&&card.generated&&<button type="button" className="cutlist-icon-button hardware-without" disabled={busy} aria-label={`${label}: sin tirador`} title="Sin tirador" onClick={()=>changeHandle(card,source,true)}><Cross/></button>}</span>;})}</span>
                  {joined.has(line.key)&&<span className="hardware-joined" data-manual={joined.get(line.key)!.id}><span className="hardware-tag is-manual">A mano</span>{quantityInput(joined.get(line.key)!)}{removeButton(joined.get(line.key)!)}</span>}</td>
                <td className="hardware-tools">{line.ficha&&onEditMaterial&&<button type="button" className="cutlist-icon-button" aria-label={`Editar la ficha de ${line.ficha.name} en Materiales`} title="Editar la ficha en Materiales" onClick={()=>onEditMaterial(line.ficha!.id)}><Pencil/></button>}</td>
              </tr>)}
              {own.map(line=><Fragment key={line.id}>{noticeRow===line.id&&<tr className="hardware-notice-row"><td colSpan={4}>{noticeBox}</td></tr>}<tr className="is-manual" data-manual={line.id}>
                <td><span className="hardware-name">{line.name}</span>{line.catalogId&&!line.ficha&&<span className="cutlist-flag">Ficha no disponible</span>}</td>
                <td className="qty">{quantityInput(line)}{line.unit==='par'&&<span className="hardware-unit">{line.quantity===1?'par':'pares'}</span>}</td>
                <td><span className="hardware-tag is-manual">A mano</span></td>
                <td className="hardware-tools">{removeButton(line)}</td>
              </tr></Fragment>)}
            </tbody>
          </table></div>}
          {!!card.screws?.totals.length&&<p className="hardware-screws">Tornillos: {screwsText(card.screws)}{card.screws.oblique.length>0&&` · sin contar ${plural(card.screws.oblique.length,'pieza inclinada','piezas inclinadas')}`}{card.screws.skipped.length>0&&`${card.screws.oblique.length?' ni ':' · sin contar '}${plural(card.screws.skipped.length,'pieza','piezas')} por su nombre (mesada, vidrio y similares)`}</p>}
          {noticeCard===card.id&&!noticeRow&&noticeBox}
          {onChangeManual&&card.generated&&<AddManual furnitureId={card.id} furnitureName={card.name} fichas={fichas} full={(card.generated.hardware?.length||0)>=MANUAL_HARDWARE_MAX}
            onAdd={entry=>changeManual(card.id,addManual(card.generated!.hardware,entry),`${entry.name} ×${quantityText(entry.quantity,runnerName(entry.name)?'par':'u')} agregado a ${card.name}.`)}/>}
          {notes.length+card.sliding.length>0&&<ul className="cutlist-hardware-notes" aria-label={`Avisos de ${card.name}`}>{card.sliding.length>0&&<li className="cutlist-note-action"><Warn/><span>{slidingText(card.sliding)} <button type="button" className="cutlist-link-button" disabled={busy||!rolesState.ready} onClick={()=>void asSliding(card.id,card.sliding)}>Son corredizas</button></span></li>}{notes.map(text=><li key={text}><Warn/>{ownNote(text,card.name)}</li>)}</ul>}
          {card.shape.suggestions.length>0&&<div className="hardware-block" role="group" aria-labelledby={`${titleId}-shape`}>
            <h4 id={`${titleId}-shape`}>Sugeridos por la forma</h4>
            <ul>{card.shape.suggestions.map(item=>{const label=pieceLabel(item.piece,item.ids),other=item.role==='door'?'drawer':'door';return <li key={item.key} data-suggestion={item.key}>
              <span><strong>{label}</strong> · {formatMm(item.piece.lengthMm)} × {formatMm(item.piece.widthMm)} mm · parece {item.sliding?'puerta corrediza':roleName(item.role)}<small>{item.reason}</small></span>
              <span className="cutlist-hardware-actions">
                <button type="button" disabled={busy} onClick={()=>void choose(card.id,item.ids,item.role,`${label}: suma herrajes de ${roleName(item.role)}. Ctrl+Z en SketchUp lo deshace.`)}>Sumar como {roleName(item.role)}</button>
                <button type="button" disabled={busy} onClick={()=>void choose(card.id,item.ids,other,`${label}: suma herrajes de ${roleName(other)}. Ctrl+Z en SketchUp lo deshace.`)}>Es {roleName(other)}</button>
                <button type="button" disabled={busy} onClick={()=>void choose(card.id,item.ids,'none',`${label}: no lleva herrajes. Ctrl+Z en SketchUp lo deshace.`)}>No lleva herrajes</button>
              </span></li>;})}</ul>
          </div>}
          {card.chosen.length+(card.computed.withoutHandle?.length||0)>0&&<div className="hardware-block" role="group" aria-labelledby={`${titleId}-chosen`}>
            <h4 id={`${titleId}-chosen`}>Elegidos por pieza</h4>
            <ul className="hardware-chips">{card.chosen.map(entry=>{const label=pieceLabel(entry.piece,entry.ids);return <li key={entry.key} data-chosen={entry.key}><span>{label}: {roleName(entry.role)}</span>
              <button type="button" className="cutlist-icon-button" disabled={busy} aria-label={`Quitar la elección de ${label}`} title="Quitar la elección" onClick={()=>void choose(card.id,entry.ids,null,`${label}: vuelve a decidir el nombre. Ctrl+Z en SketchUp lo deshace.`)}><Cross/></button></li>;})}
              {card.computed.withoutHandle?.map(source=>{const label=sourceLabel(source);return <li key={source.ids[0]} data-chosen={`${source.piece.id}:tirador`}><span>{label}: sin tirador</span>
                {onChangeWithoutHandle&&<button type="button" className="cutlist-icon-button" disabled={busy} aria-label={`Volver a poner el tirador de ${label}`} title="Volver a poner el tirador" onClick={()=>changeHandle(card,source,false)}><Cross/></button>}</li>;})}</ul>
          </div>}
          {onSetup&&closing.length>1&&<CloseAll ids={closing} setups={setups} name={card.name} disabled={busy} onSetup={onSetup}/>}
          {doors.length+lifts.length>0&&<HingeDoors doors={doors} lifts={lifts} setups={setups} onSetup={onSetup} saved={card.generated?.hingeHoles} disabled={busy} onSide={(id,side)=>setSides(old=>({...old,[id]:side}))}
            onChange={onChangeHingeHoles&&card.generated?rows=>onChangeHingeHoles(card.id,rows):undefined}/>}
          {drawers.length>0&&<DrawerRunners drawers={drawers} setups={setups} disabled={busy} onSetup={onSetup}/>}
          {drawers.length>0&&<DrawerSpecsCard drawers={drawers} labelOf={drawer=>labelOf(drawer,drawers)}/>}
          {!!card.plan?.rails.length&&<RailOpenings rails={card.plan.rails} setups={setups} disabled={busy} onSetup={onSetup}/>}
          {!!card.plan?.handles.length&&<FrontsOf fronts={card.plan.handles} setups={setups} name={card.name} on={handles.on} centers={centers} excluded={card.generated?.withoutHandle||[]} disabled={busy} onSetup={onSetup}/>}
          {(doors.length+lifts.length+drawers.length>0||!!card.plan?.handles.some(h=>h.handle||h.lock)||!!card.generated?.hingeHoles?.length)&&onChangeHingeHoles&&card.generated&&<HoleSheet doors={doors} lifts={lifts} drawers={drawers} fronts={card.plan?.handles} saved={card.generated.hingeHoles} disabled={busy} onChange={rows=>onChangeHingeHoles(card.id,rows)}/>}
        </section>;
      })}
    </div>
  </section>;
}

/** «Agregar herraje»: abre una fila con la ficha de herraje de la biblioteca (u «Otro» con nombre libre) y la cantidad.
 * Queda abierta para sumar varios; «Cerrar» la pliega. */
function AddManual({furnitureId,furnitureName,fichas,full,onAdd}:{furnitureId:string;furnitureName:string;fichas:HardwareCatalogItem[];full:boolean;onAdd:(entry:{name:string;quantity:number;catalogId?:string})=>void}){
  const uid=useId(),[draft]=useState(()=>hardwareDraft(furnitureId)),[open,setOpen]=useState(!!draft),[choice,setChoice]=useState(draft?.choice||''),[name,setName]=useState(draft?.name||''),[quantity,setQuantity]=useState(draft?.quantity??'1'),[problem,setProblem]=useState('');
  const toggle=useRef<HTMLButtonElement>(null),first=useRef<HTMLSelectElement&HTMLInputElement>(null);
  // Lo que quedó a medio escribir vuelve abierto (0.8.50), sin llevarse el foco.
  const restored=useRef(!!draft);
  useEffect(()=>{if(open&&!restored.current)first.current?.focus();restored.current=false;},[open]);
  useEffect(()=>keepHardwareDraft(furnitureId,open&&(name.trim()||quantity!=='1')?{choice,name,quantity}:undefined),[furnitureId,open,choice,name,quantity]);
  const selected=choice&&choice!==OTHER?fichas.find(item=>item.id===choice):undefined;
  // Sin elección explícita: la primera ficha, o «Otro» si la biblioteca no tiene herrajes.
  const value=selected?selected.id:choice===OTHER||!fichas.length?OTHER:fichas[0].id;
  const ficha=value===OTHER?undefined:fichas.find(item=>item.id===value),byPair=runnerName(ficha?ficha.name:name);
  function submit(event:FormEvent){
    event.preventDefault();
    const count=manualQuantity(quantity),text=ficha?ficha.name:manualName(name);
    if(!text){setProblem('Escribí el nombre del herraje (hasta 80 caracteres).');return;}
    if(count==null){setProblem(`La cantidad va de 1 a ${formatMm(MANUAL_HARDWARE_QUANTITY_MAX)}.`);return;}
    try{onAdd({name:text,quantity:count,...(ficha?{catalogId:ficha.id}:{})});setProblem('');setName('');setQuantity('1');first.current?.focus();}
    catch(value){setProblem(message(value));}
  }
  function close(){setOpen(false);setProblem('');requestAnimationFrame(()=>toggle.current?.focus());}
  if(!open)return <div className="hardware-add-toggle"><button ref={toggle} type="button" className="cutlist-link-button" disabled={full} aria-label={`Agregar herraje a ${furnitureName}`} onClick={()=>setOpen(true)}>+ Agregar herraje</button>
    {full&&<span className="hardware-hint">Hasta {MANUAL_HARDWARE_MAX} por mueble.</span>}</div>;
  return <form className="hardware-add" aria-label={`Agregar herraje a ${furnitureName}`} onSubmit={submit} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();close();}}} noValidate>
    {fichas.length>0&&<div className="cutlist-field"><label htmlFor={`${uid}-ficha`}>Herraje</label>
      <select ref={first} id={`${uid}-ficha`} value={value} onChange={event=>{setChoice(event.target.value);setProblem('');}}>
        {fichas.map(item=><option key={item.id} value={item.id}>{item.name}{item.sku?` · ${item.sku}`:''}</option>)}
        <option value={OTHER}>Otro (escribir nombre)</option>
      </select></div>}
    {value===OTHER&&<div className="cutlist-field hardware-add-name"><label htmlFor={`${uid}-name`}>{fichas.length?'Nombre':'Herraje'}</label><input ref={fichas.length?undefined:first} id={`${uid}-name`} value={name} maxLength={80} placeholder="Ej.: Tornillo 4 × 16" onChange={event=>{setName(event.target.value);setProblem('');}}/></div>}
    <div className="cutlist-field hardware-add-qty"><label htmlFor={`${uid}-qty`}>{byPair?'Pares':'Cant.'}</label><input id={`${uid}-qty`} type="number" inputMode="numeric" min={1} max={MANUAL_HARDWARE_QUANTITY_MAX} step={1} value={quantity} onChange={event=>{setQuantity(event.target.value);setProblem('');}}/></div>
    <button type="submit" disabled={full}>Agregar</button>
    <button type="button" onClick={close}>Cerrar</button>
    {full&&<span className="hardware-hint">Hasta {MANUAL_HARDWARE_MAX} por mueble.</span>}
    {problem&&<span className="hardware-problem" role="alert">{problem}</span>}
  </form>;
}
