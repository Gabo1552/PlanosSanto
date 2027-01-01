// 0.8.61: bisagras de las puertas de un mueble en Herrajes: el lado (0.8.37) y la altura de cada una, desde el canto de abajo de
// la puerta. Las alturas y el lado van con la guía; con ellos sale la hoja de agujeros. Las cuentas son de hardwarePlacement.
// 0.8.65: el cierre, las puertas que abren hacia arriba con sus pistones, y las correderas de cada cajón: eso va con el modelo.
import {useEffect,useId,useRef,useState} from 'react';
import type {HingeHoles} from '../../lib/model';
import {formatMm} from './cutlistModel';
import {ELBOWS,PISTON_FORCES,movedSetup,setupOf,slidingDoor,type HardwareClose,type HardwareRoles,type HardwareSetups,type HingeElbow,type PistonForce,type PistonSides,type RunnerType} from './hardwareModel';
import {HIDDEN,PISTON,TURN_NAMES,doorPosition,hingeHeightValue,hingeLimits,pistonFits,runnerLimits,sortedHeights,type DoorHinges,type DrawerRunner,type FurniturePlan,type HingeSide,type LeafHandle,type LiftDoor} from './hardwarePlacement';
import type {HardwareStatus,SetupChanges} from './hardwareState';

const written=(value:number)=>String(value).replace('.',',');
/** Lo que se guarda del mueble: todas sus puertas, con las alturas solo donde se cambiaron. */
export const hingeRows=(doors:readonly DoorHinges[]):HingeHoles[]=>doors.map(d=>({pieceId:d.pieceId,side:d.side,...(d.custom?{heights:[...d.heights]}:{})}));
/** Las bisagras dibujadas de esa puerta quedaron a otra altura. Lo dibujado antes de 0.8.61 no dice la suya y usaba otra regla (a 100 mm de las puntas): hay que volver a colocar. */
export function hingesMoved(row:Pick<HardwareStatus,'sides'|'heights'>,door:Pick<DoorHinges,'pieceId'|'heights'>):boolean{
  if(!row.sides[door.pieceId])return false;
  const drawn=row.heights?.[door.pieceId];if(!drawn)return true;
  // Sin repetidas: un grupo de herrajes copiado en SketchUp trae cada altura dos veces.
  const now=sortedHeights([...new Set(door.heights)]),before=sortedHeights([...new Set(drawn)]);
  return now.length!==before.length||now.some((h,i)=>Math.abs(h-before[i])>.05);
}

/** 0.8.65: lo dibujado de ese mueble tiene otro tipo de corredera u otra altura, o la puerta pasó a abrir hacia arriba (o dejó de hacerlo). */
export function drawingChanged(row:Pick<HardwareStatus,'sides'|'specs'|'codos'>,plan:Pick<FurniturePlan,'placements'|'doors'|'drawers'|'lifts'>&Partial<Pick<FurniturePlan,'rails'>>):boolean{
  const specOf=(id:string)=>plan.placements.find(p=>p.pieceId===id&&p.spec&&p.kind!=='handle'&&p.kind!=='lock')?.spec,drawn=(id:string)=>row.specs?.[id];
  // Lo dibujado antes de 0.8.65 no dice cómo es: telescópicas a la altura de siempre.
  return plan.drawers.some(d=>{const was=drawn(d.pieceId),now=specOf(d.pieceId);return was!==undefined&&!!now&&(was===''?d.type!=='telescopic'||d.height!==d.automatic:was!==now);})
    ||plan.lifts.some(d=>{const was=drawn(d.pieceId),now=specOf(d.pieceId);return !!now&&(was===undefined?!!row.sides[d.pieceId]:was!==now);})
    ||plan.doors.some(d=>drawn(d.pieceId)!==undefined&&!drawn(d.pieceId)!.startsWith('riel '))
    // 0.9.3: rieles de otro largo o de otra guía, o los de antes, uno por hoja.
    ||!!plan.rails?.some(rail=>rail.ids.some(id=>drawn(id)!==undefined&&(id!==rail.pieceId||drawn(id)!==specOf(id))))
    // 0.8.66: bisagras dibujadas con otro codo (antes de esta versión, siempre 0).
    ||[...plan.doors,...plan.lifts].some(d=>(!!row.sides[d.pieceId]||(drawn(d.pieceId)!==undefined&&!drawn(d.pieceId)!.startsWith('riel ')))&&(row.codos?.[d.pieceId]??0)!==(d.codo??0));
}
/** 0.9.4: en el modelo quedaron herrajes de piezas que ya no los llevan. Los rieles que volver a colocar deja como están no cuentan (keep_rail? en Ruby), ni el LED. */
export function leftBehind(row:HardwareStatus,plan:FurniturePlan|undefined,{roles,nameOf}:{roles:HardwareRoles;nameOf:(id:string)=>string}):boolean{
  const wears=new Set([...plan?.doors||[],...plan?.lifts||[],...plan?.drawers||[]].flatMap(item=>[item.pieceId,...'parts' in item&&item.parts||[]])),railed=new Set(plan?.rails.flatMap(rail=>rail.ids));
  const keeps=(id:string)=>railed.has(id)||(roles[id]?roles[id]==='sliding':slidingDoor(nameOf(id)));
  return Object.keys(row.sides).some(id=>!wears.has(id))||Object.keys(row.specs||{}).some(id=>!wears.has(id)&&!keeps(id))
    ||(!plan?.placements.length&&row.hinges+row.runners+(row.pistons||0)+(row.handles||0)+(row.locks||0)>0);
}
const measure=(value:string)=>{const text=value.trim().replace(',','.');return /^\d{1,4}(\.\d+)?$/.test(text)?Math.round(Number(text)*10)/10:null;};
/** Una medida que se guarda en el modelo: recién al salir o con Enter, así cada cambio es un solo Ctrl+Z. Lo que no sirve no se guarda. */
export function MeasureInput({value,fits,label,disabled,onCommit}:{value:number;fits:(value:number)=>boolean;label:string;disabled:boolean;onCommit:(value:number)=>void}){
  const [text,setText]=useState(written(value));
  useEffect(()=>setText(written(value)),[value]);
  const next=measure(text),good=next!==null&&fits(next);
  return <input type="text" className="hinge-height" inputMode="decimal" value={text} aria-label={label} aria-invalid={!good||undefined} disabled={disabled} onChange={event=>setText(event.target.value)}
    onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}} onBlur={()=>{if(good&&next!==value)onCommit(next!);else setText(written(value));}}/>;
}
type SetupProps={setups:HardwareSetups;/** Sin él, el cierre, el tipo y los pistones son de solo lectura. */onSetup?:(changes:SetupChanges)=>void};
const CLOSE_NAMES:Record<HardwareClose,string>={common:'Común',soft:'Suave'};
function CloseSelect({value,label,disabled,mixed,onChange}:{value:HardwareClose|undefined;label:string;disabled:boolean;mixed?:boolean;onChange:(value:HardwareClose|null)=>void}){
  return <label className="hardware-option">Cierre<select aria-label={label} value={mixed?'mixed':value||''} disabled={disabled} onChange={event=>{if(event.target.value!=='mixed')onChange((event.target.value||null) as HardwareClose|null);}}>
    {mixed&&<option value="mixed">Varios</option>}<option value="">Sin definir</option>{(['common','soft'] as const).map(close=><option key={close} value={close}>{CLOSE_NAMES[close]}</option>)}</select></label>;
}
const ELBOW_NAMES:Record<HingeElbow,string>={0:'solapada',9:'media solapa',18:'inserta'};
/** 0.8.66: el codo de las bisagras: el que sale de cómo tapa la puerta o el elegido. */
function ElbowSelect({value,automatic,label,disabled,onChange}:{value:HingeElbow|undefined;automatic:HingeElbow|null;label:string;disabled:boolean;onChange:(value:HingeElbow|null)=>void}){
  return <label className="hardware-option">Codo<select aria-label={label} value={value??''} disabled={disabled} onChange={event=>onChange(event.target.value===''?null:Number(event.target.value) as HingeElbow)}>
    <option value="">{automatic==null?'Sin definir':`Automático (${automatic})`}</option>{ELBOWS.map(codo=><option key={codo} value={codo}>{codo} · {ELBOW_NAMES[codo]}</option>)}</select></label>;
}
/** Avisos de un renglón, con la primera letra en mayúscula. */
export const Issues=({list,label}:{list:readonly string[];label:string})=>list.length?<ul className="hinge-issues" aria-label={label}>{list.map(issue=><li key={issue}>{issue[0].toLocaleUpperCase('es')+issue.slice(1)}.</li>)}</ul>:null;
/** El cierre de todas las puertas y cajones del mueble, de una vez. */
export function CloseAll({ids,setups,name,disabled,onSetup}:{ids:string[];name:string;disabled:boolean}&Required<SetupProps>){
  const values=new Set(ids.map(id=>setups[id]?.close)),mixed=values.size>1;
  return <div className="hardware-close-all"><span>Todas las puertas y cajones</span><CloseSelect mixed={mixed} value={mixed?undefined:[...values][0]} label={`Cierre de todos los herrajes de ${name}`} disabled={disabled} onChange={close=>onSetup(Object.fromEntries(ids.map(id=>[id,{close}])))}/></div>;
}
export const labelOf=(item:{pieceId:string;name:string;code:string},all:readonly {pieceId:string;name:string;code:string}[])=>{
  const same=all.filter(other=>other.name===item.name&&other.code===item.code);
  return `${item.name}${item.code?` ${item.code}`:''}${same.length>1?` (${same.findIndex(other=>other.pieceId===item.pieceId)+1})`:''}`;
};
/** 0.8.65: las correderas de cada cajón: telescópica u oculta, cierre y altura. */
export function DrawerRunners({drawers,setups,disabled,onSetup}:{drawers:DrawerRunner[];disabled:boolean}&SetupProps){
  const uid=useId(),[open,setOpen]=useState<string|null>(null);
  return <fieldset className="cutlist-hinge-sides"><legend>Correderas</legend>
    {drawers.map(drawer=>{
      const id=drawer.pieceId,label=labelOf(drawer,drawers),opened=open===id&&!!onSetup,panel=`${uid}-runner-${id}`,close=setups[id]?.close,[low,high]=drawer.limits;
      // La altura escrita se copia si entra en el otro frente con el tipo que va a llevar, no con el que tiene.
      const heightFor=(d:DrawerRunner)=>drawer.custom&&drawer.height<=runnerLimits(d.frontMm,drawer.type)[1]?drawer.height:null;
      const others=drawers.filter(d=>{const height=heightFor(d);return d!==drawer&&(d.type!==drawer.type||setups[d.pieceId]?.close!==close||(height===null?d.custom:d.height!==height));});
      const copy=()=>onSetup?.(Object.fromEntries(others.map(d=>[d.pieceId,{runner:drawer.type,close:close??null,height:heightFor(d)}])));
      return <div key={id} className="hinge-door" data-drawer={id}>
        <div className="cutlist-hinge-side"><span>{label} <small>· {drawer.lengthMm?`${formatMm(drawer.lengthMm)} mm`:'largo a definir'}</small></span></div>
          <label className="hardware-option">Tipo<select aria-label={`Tipo de corredera de ${label}`} value={drawer.type} disabled={disabled||!onSetup} onChange={event=>onSetup?.({[id]:{runner:event.target.value as RunnerType,height:null}})}><option value="telescopic">Telescópica</option><option value="hidden">Oculta</option></select></label>
          <CloseSelect value={close} label={`Cierre de las correderas de ${label}`} disabled={disabled||!onSetup} onChange={value=>onSetup?.({[id]:{close:value}})}/>
        <div className="hinge-heights">
          {opened?<span>Altura</span>:<span>Altura: {formatMm(drawer.height)} mm{drawer.custom?'':<small> (automática)</small>}</span>}
          {onSetup&&<button type="button" className="cutlist-link-button" aria-expanded={opened} aria-controls={opened?panel:undefined} aria-label={opened?`Cerrar la altura de ${label}`:`Cambiar la altura de ${label}`} disabled={disabled} onClick={()=>setOpen(opened?null:id)}>{opened?'Cerrar':'Cambiar'}</button>}
          {opened&&<div id={panel} className="hinge-heights-edit" role="group" aria-label={`Altura de las correderas de ${label}`}>
            <span className="hinge-height-fields"><MeasureInput value={drawer.height} fits={value=>value>=low&&value<=high} disabled={disabled} label={`Altura de las correderas de ${label}, en mm`} onCommit={height=>onSetup({[id]:{height}})}/><small>mm</small></span>
            <p className="hardware-hint">Del canto de abajo del frente al borde de abajo de la corredera, entre {formatMm(low)} y {formatMm(high)}.</p>
            {(drawer.custom||others.length>0)&&<span className="hinge-heights-actions">
              {drawer.custom&&<button type="button" disabled={disabled} onClick={()=>onSetup({[id]:{height:null}})}>Automática</button>}
              {others.length>0&&<button type="button" disabled={disabled} onClick={copy}>{others.length===1?'Dejar igual el otro cajón':`Dejar iguales los otros ${others.length} cajones`}</button>}
            </span>}
          </div>}
          {drawer.screwsMm!=null&&<small className="hardware-drill">Tornillos en el lateral: a {formatMm(drawer.screwsMm)} mm de su canto de abajo, el primero a {HIDDEN.screwBack} del frente (Häfele Dynapro; en otro modelo cambia)</small>}
          <Issues list={drawer.issues} label={`Avisos de las correderas de ${label}`}/>
        </div>
      </div>;})}
  </fieldset>;
}

/** Se aplica al escribir una altura válida, así Guardar guía nunca pierde lo escrito; al salir vuelve a lo guardado. */
function HeightInput({value,doorMm,label,disabled,onCommit,onDone}:{value:number;doorMm:number;label:string;disabled:boolean;onCommit:(value:number)=>void;onDone:()=>void}){
  const [text,setText]=useState(written(value));
  useEffect(()=>setText(previous=>hingeHeightValue(previous,doorMm)===value?previous:written(value)),[value,doorMm]);
  const invalid=hingeHeightValue(text,doorMm)===null;
  return <input type="text" className="hinge-height" inputMode="decimal" value={text} aria-label={label} aria-invalid={invalid||undefined} disabled={disabled}
    onChange={event=>{setText(event.target.value);const next=hingeHeightValue(event.target.value,doorMm);if(next!==null&&next!==value)onCommit(next);}}
    onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}} onBlur={()=>{setText(written(value));onDone();}}/>;
}

export default function HingeDoors({doors,lifts=[],setups={},saved,disabled,onSide,onChange,onSetup}:{doors:DoorHinges[];lifts?:LiftDoor[];saved?:HingeHoles[];disabled:boolean;onSide:(pieceId:string,side:HingeSide)=>void;
  /** Sin él, las alturas y la hoja son de solo lectura. */
  onChange?:(rows:HingeHoles[])=>void}&Partial<SetupProps>){
  const uid=useId(),[open,setOpen]=useState<string|null>(null),custom=doors.some(d=>d.custom),sheet=!!saved?.length||custom;
  // Lo escrito acá va con la guía: lo que había puesto la herramienta deja de mandar (las filas ya lo traen).
  const save=(rows:HingeHoles[])=>{onChange?.(rows);const old=doors.flatMap(d=>[d.pieceId,...(d.parts||[])]).filter(id=>setups[id]?.heights);if(old.length)onSetup?.(Object.fromEntries(old.map(id=>[id,{heights:null}])));};
  const change=(ids:readonly string[],edit:(row:HingeHoles)=>HingeHoles)=>save(hingeRows(doors).map(row=>ids.includes(row.pieceId)?edit(row):row));
  // Una puerta que pasa a abrir hacia arriba queda en su renglón.
  const seen=useRef<string[]>([]),items=[...doors,...lifts];
  for(const {pieceId} of items)if(!seen.current.includes(pieceId))seen.current.push(pieceId);
  const place=(id:string)=>seen.current.indexOf(id);
  /** Hacia dónde abre: a un lado (con el lado guardado en la guía si suma la hoja) o hacia arriba, con pistones. */
  const lift=(id:string)=>onSetup?.({[id]:{lift:true,pistons:'both',heights:null,close:null,codo:null}});
  const drop=(door:LiftDoor,side:HingeSide)=>{onSide(door.pieceId,side);if(saved?.some(row=>row.pieceId===door.pieceId))onChange?.(saved.map(row=>row.pieceId===door.pieceId?{...row,side}:row));onSetup?.(Object.fromEntries((door.parts||[door.pieceId]).map(id=>[id,{lift:null,pistons:null,pistonAt:null,force:null,codo:null}])));};
  // 0.9.1: en una puerta de varias piezas, lo elegido puede estar guardado en otra: se lee de ahí y, al cambiar algo, pasa entero.
  const ownOf=(door:{pieceId:string;parts?:string[]})=>setupOf(setups,door.pieceId,door.parts),writeTo=(door:{pieceId:string;parts?:string[]}):SetupProps['onSetup']|undefined=>onSetup&&(changes=>onSetup(movedSetup(setups,door.pieceId,door.parts,changes[door.pieceId])));
  const automatic=({heights:_heights,...row}:HingeHoles):HingeHoles=>{void _heights;return row;};
  return <fieldset className="cutlist-hinge-sides"><legend>Bisagras</legend>
    {items.sort((a,b)=>place(a.pieceId)-place(b.pieceId)).map(door=>{
      if('pistons' in door)return <LiftRow key={door.pieceId} door={door} codo={ownOf(door).codo} force={ownOf(door).force} label={labelOf(door,items)} group={`${uid}-side-${door.pieceId}`} disabled={disabled} onSide={side=>drop(door,side)} onSetup={writeTo(door)}/>;
      const same=doors.filter(d=>d.name===door.name&&d.code===door.code),label=`${door.name}${door.code?` ${door.code}`:''}${same.length>1?` ${doorPosition(door,same)}`:''}`,id=door.pieceId,opened=open===id&&!!onChange,panel=`${uid}-heights-${id}`,[low,high]=hingeLimits(door.heightMm);
      const twins=doors.filter(d=>d!==door&&d.hinges===door.hinges&&Math.abs(d.heightMm-door.heightMm)<.1),behind=twins.filter(d=>String(sortedHeights(d.heights))!==String(sortedHeights(door.heights)));
      return <div key={id} className="hinge-door" data-door={id}>
        <div className="cutlist-hinge-side" role="radiogroup" aria-label={`Bisagras de ${label}`}>
          <span>{label} <small>· {door.turn&&<>{TURN_NAMES[door.turn]}, </>}{door.hinges===1?'1 bisagra':`${door.hinges} bisagras`}</small></span>
          {(['left','right'] as const).map(side=><label key={side}><input type="radio" name={`${uid}-side-${id}`} checked={door.side===side} disabled={disabled} onChange={()=>{onSide(id,side);if(sheet)change([id],row=>({...row,side}));}}/>{side==='left'?'Izquierda':'Derecha'}{door.suggested===side&&<small> (sugerida)</small>}</label>)}
          {onSetup&&<label title="Rebatible: bisagras arriba y pistones a los costados"><input type="radio" name={`${uid}-side-${id}`} checked={false} disabled={disabled} onChange={()=>lift(id)}/>Arriba</label>}
        </div>
        {onSetup&&<CloseSelect value={ownOf(door).close} label={`Cierre de las bisagras de ${label}`} disabled={disabled} onChange={close=>writeTo(door)?.({[id]:{close}})}/>}
        {onSetup&&<ElbowSelect value={ownOf(door).codo} automatic={door.codoAuto} label={`Codo de las bisagras de ${label}`} disabled={disabled} onChange={codo=>writeTo(door)?.({[id]:{codo}})}/>}
        <div className="hinge-heights">
          {opened?<span>Alturas, de abajo hacia arriba</span>:<span>Alturas: {sortedHeights(door.heights).map(formatMm).join(' · ')} mm{door.custom?'':<small> (automáticas)</small>}</span>}
          {onChange&&<button type="button" className="cutlist-link-button" aria-expanded={opened} aria-controls={opened?panel:undefined} aria-label={opened?`Cerrar las alturas de ${label}`:`Cambiar las alturas de ${label}`} disabled={disabled} onClick={()=>setOpen(opened?null:id)}>{opened?'Cerrar':'Cambiar'}</button>}
          {opened&&<div id={panel} className="hinge-heights-edit" role="group" aria-label={`Alturas de ${label}`}>
            <span className="hinge-height-fields">{door.heights.map((height,index)=><HeightInput key={index} value={height} doorMm={door.heightMm} disabled={disabled} label={`Bisagra ${index+1} de ${label}, altura en mm`}
              onCommit={value=>change([id],row=>({...row,heights:door.heights.map((old,i)=>i===index?value:old)}))}
              onDone={()=>{const sorted=sortedHeights(door.heights);if(door.custom&&String(sorted)!==String(door.heights))change([id],row=>({...row,heights:sorted}));}}/>)}<small>mm</small></span>
            <p className="hardware-hint">Desde el canto de abajo de la puerta, entre {formatMm(low)} y {formatMm(high)}.</p>
            {(door.custom||behind.length>0)&&<span className="hinge-heights-actions">
              {door.custom&&<button type="button" disabled={disabled} onClick={()=>change([id],automatic)}>Automáticas</button>}
              {behind.length>0&&<button type="button" disabled={disabled} onClick={()=>change(twins.map(d=>d.pieceId),row=>door.custom?{...row,heights:sortedHeights(door.heights)}:automatic(row))}>{twins.length===1?'Usar en la otra puerta igual de alta':`Usar en las otras ${twins.length} puertas igual de altas`}</button>}
            </span>}
          </div>}
          {(opened||sheet)&&<Issues list={door.issues} label={`Avisos de las bisagras de ${label}`}/>}
        </div>
      </div>;})}
  </fieldset>;
}
/** 0.8.70: la hoja de agujeros es una sola para bisagras, correderas y pistones. Pedirla guarda una fila en la guía: las de las puertas
 * o, sin puertas de costado, una de otra pieza, que solo dice que se pidió. */
export function HoleSheet({doors,lifts,drawers,fronts=[],saved,disabled,onChange}:{doors:readonly DoorHinges[];lifts:readonly LiftDoor[];drawers:readonly DrawerRunner[];/** 0.9.4: los que llevan tirador o cerradura: con solo corredizas también se puede pedir. */fronts?:readonly LeafHandle[];saved?:HingeHoles[];disabled:boolean;onChange:(rows:HingeHoles[])=>void}){
  const custom=doors.some(d=>d.custom),marker=drawers[0]?.pieceId??lifts[0]?.holes.pistons[0]?.panelId??lifts[0]?.pieceId??fronts.find(h=>h.handle||h.lock)?.pieceId;
  return <label className="hinge-sheet"><input type="checkbox" checked={!!saved?.length||custom} disabled={disabled||custom} onChange={event=>onChange(!event.target.checked?[]:doors.length?hingeRows(doors):marker?[{pieceId:marker,side:'left'}]:[])}/>Sumar a la guía la hoja de agujeros{custom&&<small> (con alturas cambiadas va siempre)</small>}</label>;
}

const PISTON_NAMES:Record<PistonSides,string>={both:'Dos',left:'Uno, a la izquierda',right:'Uno, a la derecha'};
/** 0.8.65: una puerta que abre hacia arriba: cuántos pistones y dónde se atornillan. */
function LiftRow({door,codo,force,label,group,disabled,onSide,onSetup}:{door:LiftDoor;codo?:HingeElbow;force?:PistonForce;label:string;group:string;disabled:boolean;onSide:(side:HingeSide)=>void;onSetup?:SetupProps['onSetup']}){
  const [open,setOpen]=useState(false),id=door.pieceId,at=door.at,opened=open&&!!onSetup&&!!at,panel=`${group}-pistons`;
  const [draft,setDraft]=useState<[string,string]|null>(null),shown=draft||(at?[written(at[0]),written(at[1])] as [string,string]:['','']);
  const values=shown.map(measure),good=values.every(value=>value!==null)&&pistonFits(values as number[],door.heightMm);
  // Las dos medidas se guardan juntas: cambiar una sola puede dejar un pistón que no entra.
  const commit=()=>{if(!draft)return;if(good&&at&&(values[0]!==at[0]||values[1]!==at[1]))onSetup?.({[id]:{pistonAt:values as [number,number]}});if(good)setDraft(null);};
  return <div className="hinge-door is-lift" data-door={id}>
    <div className="cutlist-hinge-side" role="radiogroup" aria-label={`Bisagras de ${label}`}>
      <span>{label} <small>· {door.hinges} bisagras</small></span>
      {(['left','right'] as const).map(side=><label key={side}><input type="radio" name={group} checked={false} disabled={disabled||!onSetup} onChange={()=>onSide(side)}/>{side==='left'?'Izquierda':'Derecha'}</label>)}
      <label title="Rebatible: bisagras arriba y pistones a los costados"><input type="radio" name={group} checked readOnly disabled={disabled}/>Arriba</label>
    </div>
    <label className="hardware-option">Pistones<select aria-label={`Pistones de ${label}`} value={door.pistons} disabled={disabled||!onSetup} onChange={event=>onSetup?.({[id]:{pistons:event.target.value as PistonSides}})}>{(['both','left','right'] as const).map(value=><option key={value} value={value}>{PISTON_NAMES[value]}</option>)}</select></label>
    <label className="hardware-option">Fuerza<select aria-label={`Fuerza de los pistones de ${label}`} value={force??''} disabled={disabled||!onSetup} onChange={event=>onSetup?.({[id]:{force:event.target.value===''?null:Number(event.target.value) as PistonForce}})}>
      <option value="">{door.load.forceAuto==null?'Sin definir':`Automática (${door.load.forceAuto} N)`}</option>{PISTON_FORCES.map(value=><option key={value} value={value}>{value} N</option>)}</select></label>
    <ElbowSelect value={codo} automatic={door.codoAuto} label={`Codo de las bisagras de ${label}`} disabled={disabled||!onSetup} onChange={next=>onSetup?.({[id]:{codo:next}})}/>
    {at&&<div className="hinge-heights">
      {opened?<span>Puntas del pistón, desde el canto de arriba</span>:<span>Pistón: a {formatMm(at[0])} mm en el lateral y {formatMm(at[1])} en la puerta{door.custom?'':<small> (automático)</small>}</span>}
      {onSetup&&<button type="button" className="cutlist-link-button" aria-expanded={opened} aria-controls={opened?panel:undefined} aria-label={opened?`Cerrar los pistones de ${label}`:`Cambiar los pistones de ${label}`} disabled={disabled} onClick={()=>{setDraft(null);setOpen(!opened);}}>{opened?'Cerrar':'Cambiar'}</button>}
      {opened&&<div id={panel} className="hinge-heights-edit" role="group" aria-label={`Puntas del pistón de ${label}`}>
        <span className="hinge-height-fields">{(['En el lateral','En la puerta'] as const).map((name,index)=><label key={name} className="hardware-option">{name}<input type="text" className="hinge-height" inputMode="decimal" value={shown[index]} aria-invalid={!good||undefined} disabled={disabled}
          onChange={event=>setDraft(index?[shown[0],event.target.value]:[event.target.value,shown[1]])} onBlur={commit} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}}/></label>)}<small>mm</small></span>
        <p className="hardware-hint">El lateral va por lo menos {PISTON.apart} mm más abajo que la puerta. Las automáticas son de la ficha de Häfele para abrir a 90°; con otro pistón, usá su plantilla.</p>
        {(door.custom||draft)&&<span className="hinge-heights-actions"><button type="button" disabled={disabled} onClick={()=>{setDraft(null);if(door.custom)onSetup?.({[id]:{pistonAt:null}});}}>Automático</button></span>}
      </div>}
      {door.load.kg!=null&&!door.load.issues.some(issue=>issue.startsWith('la puerta pesa'))&&<small className="hardware-drill">Puerta de unos {formatMm(Math.ceil(door.load.kg*10-1e-6)/10)} kg con tirador{door.load.holdsKg!=null&&`; ${door.pistons==='both'?'los dos pistones sostienen':'el pistón sostiene'} hasta ${formatMm(Math.floor(door.load.holdsKg*10+1e-6)/10)} kg`}</small>}
      <small className="hardware-drill">En el lateral, a {PISTON.sideBack} mm de su frente (ficha Häfele)</small>
      <Issues list={door.issues} label={`Avisos de los pistones de ${label}`}/>
    </div>}
  </div>;
}
