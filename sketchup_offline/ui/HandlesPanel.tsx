import {useId,useState} from 'react';
import {formatMm} from './cutlistModel';
import {HANDLE_COLORS,handleItems,handleLimits,handlesOf,sameInColor,saysColor,type HandleChoice,type HandleColor,type HandlePrefs} from './handles';
import type {LeafHandle} from './hardwarePlacement';
import {movedSetup,setupOf,type HardwareCatalogItem,type HardwareSetup,type HardwareSetups} from './hardwareModel';
import type {HardwareStatus,SetupChanges} from './hardwareState';
import {Issues,MeasureInput,labelOf} from './HingeDoors';

// 0.9.3 «Tiradores y cerraduras» de la pantalla Herrajes: arriba, si la obra lleva y cuál; en cada mueble, dónde va el de cada pieza.
const COLOR_NAMES:Record<HandleColor,string>={negro:'Negro',aluminio:'Aluminio'};

/** El color elegido con la ficha que le toca: la misma en ese color, si hay una sola. */
export function colorPrefs(prefs:HandlePrefs,choice:HandleChoice,catalog:readonly HardwareCatalogItem[],color:HandleColor):HandlePrefs{
  const items=handleItems(catalog),item=choice.item&&sameInColor(items,choice.item,color);
  return {...prefs,color,named:true,catalogId:item?item.id:null};
}
export function HandlesBar({prefs,choice,catalog,onChange}:{prefs:HandlePrefs;choice:HandleChoice;catalog:readonly HardwareCatalogItem[];onChange:(prefs:HandlePrefs)=>void}){
  const uid=useId(),items=handleItems(catalog),listed=handlesOf(items,choice.color),chosen=prefs.catalogId&&choice.item?.id===prefs.catalogId?prefs.catalogId:'';
  return <div className="handles-bar" role="group" aria-labelledby={`${uid}-title`}>
    <strong id={`${uid}-title`}>Tiradores</strong>
    <div className="hardware-views" role="group" aria-label="La obra lleva tiradores">{([[true,'Sí'],[false,'No']] as const).map(([on,label])=><button key={label} type="button" aria-pressed={prefs.on===on} onClick={()=>{if(prefs.on!==on)onChange({...prefs,on});}}>{label}</button>)}</div>
    {prefs.on&&<>
      <div className="hardware-views" role="group" aria-label="Color de los tiradores">{HANDLE_COLORS.map(color=><button key={color} type="button" aria-pressed={choice.color===color} onClick={()=>{if(choice.color!==color||!prefs.named)onChange(colorPrefs(prefs,choice,catalog,color));}}>{COLOR_NAMES[color]}</button>)}</div>
      {items.length?<label className="hardware-option">Cuál<select aria-label="Tirador de la obra" value={chosen} onChange={event=>{const item=items.find(own=>own.id===event.target.value);onChange({...prefs,catalogId:item?.id??null,...(item?{color:saysColor(item.name)??choice.color,named:true}:{})});}}>
        <option value="">{!chosen&&choice.item?`Automático (${choice.item.name})`:'Elegí uno'}</option>{listed.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      :<span className="hardware-hint">Sin ficha: se dibuja uno de {choice.centers} mm entre agujeros.</span>}
    </>}
  </div>;
}

type FrontsPlan={placements:readonly {pieceId:string;kind:string;spec?:string}[];handles?:readonly {pieceId:string;parts?:readonly string[]}[]};
type FrontsDrawn=Pick<HardwareStatus,'handleSpecs'|'lockSpecs'>;
const FRONT_SPECS=[['handle','handleSpecs'],['lock','lockSpecs']] as const;
/** La pieza que representa a la puerta, también si se dibujó por otra de las que la forman. */
const leadIn=(plan:FrontsPlan,id:string)=>plan.handles?.find(front=>front.parts?.includes(id))?.pieceId??id;
/** 0.9.4: la misma medida, aunque Ruby y la ventana redondeen distinto (0,1 mm). */
const sameSpec=(drawn:string,now:string)=>{
  const a=drawn.split(' '),b=now.split(' '),number=(text:string)=>/^-?\d+(,\d+)?$/.test(text)?Number(text.replace(',','.')):NaN;
  return a.length===b.length&&a.every((text,i)=>text===b[i]||Math.abs(number(text)-number(b[i]))<.15);
};
/** Algún tirador o cerradura dibujado no es lo que hoy se pide: cambió o ya no va. Los que nunca se dibujaron los cuenta frontsMissing. */
export function frontsChanged(row:FrontsDrawn,plan:FrontsPlan):boolean{
  return FRONT_SPECS.some(([kind,field])=>{
    const now=new Map(plan.placements.filter(p=>p.kind===kind).map(p=>[p.pieceId,p.spec]));
    return Object.entries(row[field]||{}).some(([id,spec])=>{const wanted=now.get(id)??now.get(leadIn(plan,id));return wanted===undefined||!sameSpec(spec,wanted);});
  });
}
/** 0.9.4: cuántos lleva hoy y no están dibujados, también en un modelo colocado antes de que hubiera tiradores. */
export function frontsMissing(row:FrontsDrawn,plan:FrontsPlan):{handles:number;locks:number}{
  const [handles,locks]=FRONT_SPECS.map(([kind,field])=>{const drawn=new Set(Object.keys(row[field]||{}).flatMap(id=>[id,leadIn(plan,id)]));return plan.placements.filter(p=>p.kind===kind&&!drawn.has(p.pieceId)).length;});
  return {handles,locks};
}

const PLACES=[['auto','Automática'],['top','Arriba'],['bottom','Abajo'],['hand','A mano'],/* 0.9.4: lo mismo que deja «Quitar» en la vista. */['none','Sin tirador']] as const;
const round=(value:number)=>Math.round(value*10)/10;
/** Los de un mueble, plegados: lo automático no pide mirar nada. */
export function FrontsOf({fronts,setups,name,on,centers,excluded,disabled,onSetup}:{fronts:readonly LeafHandle[];setups:HardwareSetups;name:string;on:boolean;/** Entre agujeros, del tirador de la obra. */centers:number;/** Sacados en la guía. */excluded:readonly string[];disabled:boolean;onSetup?:(changes:SetupChanges)=>void}){
  const uid=useId(),[open,setOpen]=useState(false),handles=fronts.filter(f=>f.handle||f.drawn).length,locks=fronts.filter(f=>f.lock).length,custom=fronts.filter(f=>f.handle?.custom).length;
  const summary=[on?handles?`${handles===1?'1 tirador':`${handles} tiradores`}${custom?`, ${custom} a mano`:''}`:'sin tiradores':'',locks?locks===1?'1 cerradura':`${locks} cerraduras`:'sin cerraduras'].filter(Boolean).join(' · ');
  const change=(front:LeafHandle,more:{[K in keyof HardwareSetup]?:HardwareSetup[K]|null})=>onSetup?.(movedSetup(setups,front.pieceId,front.parts,more));
  return <fieldset className="cutlist-hinge-sides fronts"><legend>Tiradores y cerraduras</legend>
    <div className="fronts-summary"><span>{summary.charAt(0).toLocaleUpperCase('es')+summary.slice(1)}</span>
      {onSetup&&<button type="button" className="cutlist-link-button" aria-expanded={open} aria-controls={open?`${uid}-list`:undefined} aria-label={`${open?'Cerrar':'Cambiar'} tiradores y cerraduras de ${name}`} disabled={disabled} onClick={()=>setOpen(!open)}>{open?'Cerrar':'Cambiar'}</button>}</div>
    <div id={`${uid}-list`}>{fronts.map(front=>{
      const {pieceId:id,handle,lock}=front,label=labelOf(front,fronts),issues=[...handle?.issues||[],...lock?.issues||[]];
      if(!open)return issues.length?<div key={id} className="front-row" data-front={id}><span>{label}</span><Issues list={issues} label={`Avisos del tirador y la cerradura de ${label}`}/></div>:null;
      const out=(front.parts||[id]).some(part=>excluded.includes(part)),own=setupOf(setups,id,front.parts).handle,place=own==='none'||(own==null&&out)?'none':typeof own==='number'?'hand':own==='top'||own==='bottom'?own:'auto';
      const [low,high]=handle?.limits||handleLimits({kind:front.leaf,height:front.heightMm},centers),y=handle?.y??(typeof own==='number'?own:front.heightMm/2),[lockLow,lockHigh]=lock?.limits||[0,0];
      return <div key={id} className="front-row" data-front={id}>
        <div className="cutlist-hinge-side"><span>{label}</span></div>
        {on&&!front.drawn?<><label className="hardware-option">Tirador<select aria-label={`Posición del tirador de ${label}`} value={place} disabled={disabled||!onSetup} onChange={event=>{const next=event.target.value;change(front,{handle:next==='top'||next==='bottom'||next==='none'?next:next==='hand'?round(Math.min(Math.max(y,low),high)):out?'auto':null});}}>
            {PLACES.map(([value,text])=><option key={value} value={value} disabled={value==='hand'&&low>high}>{value==='auto'&&place==='auto'&&!handle?'Automática (sin tirador)':text}</option>)}</select></label>
          {place==='hand'&&<span className="hinge-height-fields"><MeasureInput value={round(y)} fits={value=>value>=low&&value<=high} disabled={disabled||!onSetup} label={`Altura del tirador de ${label}, en mm`} onCommit={value=>change(front,{handle:value})}/><small>mm, entre {formatMm(low)} y {formatMm(high)}</small></span>}</>
        :<span className="hardware-hint">{front.drawn?'Tirador ya dibujado':'Sin tirador'}</span>}
        <label className="hardware-option fronts-lock"><input type="checkbox" checked={!!lock} disabled={disabled||!onSetup} aria-label={`Cerradura en ${label}`} onChange={event=>change(front,{lock:event.target.checked||null})}/>Cerradura</label>
        {lock&&<span className="hinge-height-fields"><MeasureInput value={round(lock.y)} fits={value=>value>=lockLow&&value<=lockHigh} disabled={disabled||!onSetup} label={`Altura de la cerradura de ${label}, en mm`} onCommit={value=>change(front,{lock:value})}/><small>mm{lock.custom?'':' (automática)'}</small>
          {lock.custom&&<button type="button" className="cutlist-link-button" aria-label={`Altura automática de la cerradura de ${label}`} disabled={disabled||!onSetup} onClick={()=>change(front,{lock:true})}>Automática</button>}</span>}
        <Issues list={issues} label={`Avisos del tirador y la cerradura de ${label}`}/>
      </div>;})}</div>
    {open&&<p className="hardware-hint">Las alturas van del canto de abajo de la pieza al centro del tirador o de la cerradura.</p>}
  </fieldset>;
}
