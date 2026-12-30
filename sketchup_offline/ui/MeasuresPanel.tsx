// 0.8.68 «Medidas del taller»: en Muebles, lo que se pasa de los límites del mueble a la vista; en Maderera, el resumen de la obra
// antes de cortar. El cálculo está en measureRules.ts.
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import type {Furniture} from '../../lib/model';
import HelpPopover from './HelpPopover';
import {MEASURE_DEFAULTS,MEASURE_RANGES,acceptedId,acceptedScope,measureIssues,measureSubject,measureText,readLimit,saveAccepted,saveLimits,savedAccepted,savedLimits,writeLimit,type MeasureChoices,type MeasureField,type MeasureIssue,type MeasureLimits} from './measureRules';
import './measures.css';

const FIELDS:Record<MeasureField,string>={span:'Luz de un estante',bay:'Ancho sin división',module:'Ancho del módulo',door:'Ancho de una puerta',gap:'Luz entre frentes',thicknesses:'Espesores de placa'};
const ORDER=Object.keys(FIELDS) as MeasureField[],SHOWN=5,CODES=6;
export type FurnitureMeasures={id:string;name:string;open:MeasureIssue[];accepted:MeasureIssue[]};
/** Los límites de este equipo, los avisos dados por buenos y los de cada mueble. Con `active` en falso no calcula nada. */
export function useMeasures(furniture:readonly Furniture[]|undefined,modelGuid:string|undefined,active:boolean,choices?:MeasureChoices,/** El modelo abierto: cambia solo al pasar a otro. */model=''){
  const [limits,setLimits]=useState(savedLimits),[accepted,setAccepted]=useState<string[]>(savedAccepted);
  const all=useMemo(()=>{
    if(!active||!furniture)return [];
    const done=new Set(accepted);
    return furniture.map((f):FurnitureMeasures=>{const issues=measureIssues(f,limits,choices),ok=(issue:MeasureIssue)=>done.has(acceptedId(modelGuid,f.id,issue));return {id:f.id,name:f.name.trim()||'(sin nombre)',open:issues.filter(i=>!ok(i)),accepted:issues.filter(ok)};});
  },[furniture,modelGuid,active,limits,accepted,choices]);
  const keep=(next:string[])=>{setAccepted(next);saveAccepted(next);};
  // 0.9.1: al guardar por primera vez un modelo nuevo (o con otro nombre) cambia la clave: lo dado por bueno va con él.
  const known=useRef({model,key:modelGuid});
  useEffect(()=>{
    const last=known.current;if(last.model!==model){known.current={model,key:modelGuid};return;}
    if(!modelGuid||last.key===modelGuid)return;known.current={model,key:modelGuid};if(!last.key)return;
    const from=acceptedScope(last.key),to=acceptedScope(modelGuid);
    setAccepted(old=>{const moved=old.filter(id=>id.startsWith(from)).map(id=>to+id.slice(from.length)).filter(id=>!old.includes(id));if(!moved.length)return old;const next=[...old,...moved];saveAccepted(next);return next;});
  },[model,modelGuid]);
  return {all,limits,
    change:(next:MeasureLimits)=>{setLimits(next);saveLimits(next);},
    accept:(id:string,issue:MeasureIssue)=>{const key=acceptedId(modelGuid,id,issue);keep([...accepted.filter(k=>k!==key),key]);},
    restore:(id:string,issues:readonly MeasureIssue[])=>{const keys=new Set(issues.map(issue=>acceptedId(modelGuid,id,issue)));keep(accepted.filter(k=>!keys.has(k)));}};
}

function LimitField({field,limits,onChange}:{field:MeasureField;limits:MeasureLimits;onChange:(limits:MeasureLimits)=>void}){
  const value=limits[field],shown=writeLimit(value),[text,setText]=useState(shown),read=readLimit(field,text),invalid=read===undefined,[min,max]=MEASURE_RANGES[field];
  useEffect(()=>setText(shown),[shown]);
  // Se guarda al salir del campo o con Enter: a medio escribir, «8» no es un límite.
  const commit=()=>{if(read===undefined||JSON.stringify(read)===JSON.stringify(value))setText(shown);else onChange({...limits,[field]:read});};
  return <label className="measures-field"><span>{FIELDS[field]}</span><span className="measures-input"><input type="text" inputMode={field==='thicknesses'?'text':'decimal'} value={text} placeholder="Sin control" aria-label={`${FIELDS[field]} en mm`} aria-invalid={invalid||undefined}
    title={field==='thicknesses'?'Uno o varios: 18 y 36':`De ${min} a ${max}`} onChange={e=>setText(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')commit();else if(e.key==='Escape'&&text!==shown){e.stopPropagation();setText(shown);}}}/><small>mm</small></span></label>;
}

type PanelProps={measures:ReturnType<typeof useMeasures>;furnitureId:string;codeOf:(id:string)=>string;selectedId?:string;disabled:boolean;onSelect:(id:string)=>void;onFurniture:(id:string)=>void};
export default function MeasuresPanel({measures,furnitureId,codeOf,selectedId,disabled,onSelect,onFurniture}:PanelProps){
  const titleId=useId(),fieldsId=useId(),[editing,setEditing]=useState(false),[full,setFull]=useState(false),own=measures.all.find(f=>f.id===furnitureId);
  if(!own)return null;
  const {open,accepted}=own,others=measures.all.filter(f=>f.id!==furnitureId&&f.open.length),shown=full?open:open.slice(0,SHOWN);
  // El botón se va con su aviso: el foco pasa al siguiente.
  const acceptOne=(button:HTMLElement,issue:MeasureIssue)=>{const panel=button.closest('.measures'),at=[...panel?.querySelectorAll('.measures-ok')||[]].indexOf(button);measures.accept(furnitureId,issue);
    requestAnimationFrame(()=>{const left=panel?.querySelectorAll<HTMLElement>('.measures-ok')||[];(left[Math.min(at,left.length-1)]||panel?.querySelector<HTMLElement>('.measures-edit'))?.focus();});};
  const custom=JSON.stringify(measures.limits)!==JSON.stringify(MEASURE_DEFAULTS),off=ORDER.every(field=>measures.limits[field]===null);
  return <section className="measures" aria-labelledby={titleId}>
    <div className="measures-head"><h2 id={titleId}>Medidas del taller</h2><span role="status" className={`measures-count${open.length?' has-open':''}`}>{off?'Sin límites cargados':open.length?`${open.length} para revisar`:'Todo dentro de los límites'}</span>
      <HelpPopover title="Medidas del taller"><p>Compara el mueble dibujado con los límites de tu taller. Solo avisa: no cambia medidas ni frena la exportación. Si una hoja es más ancha que el límite, dice en cuántas partirla y de qué ancho, con la luz entre frentes ya descontada.</p><p>Las puertas y los frentes de cajón se reconocen por su nombre. No controla corredizas ni puertas que abren hacia arriba por el ancho, estantes de 30 o más de espesor, fondos finos, vidrios ni mesadas. El ancho de un módulo se mide si tiene piso.</p><p>«Está bien» saca un aviso de este archivo en esta computadora. Si la medida cambia, vuelve a avisar.</p></HelpPopover>
      <button type="button" className="measures-edit" aria-expanded={editing} aria-controls={fieldsId} onClick={()=>setEditing(value=>!value)}>Límites</button></div>
    <div id={fieldsId} hidden={!editing}>{editing&&<div className="measures-limits"><div className="measures-fields">{ORDER.map(field=><LimitField key={field} field={field} limits={measures.limits} onChange={measures.change}/>)}</div>
      <p className="hint">Valen para todas las obras en esta computadora. Vacío: no se controla.{custom&&<> <button type="button" className="link-button" onClick={()=>measures.change(MEASURE_DEFAULTS)}>Volver a los de fábrica</button></>}</p></div>}</div>
    {open.length>0&&<ul className="measures-list" aria-label="Medidas para revisar">{shown.map(issue=>{
      // Las piezas iguales llevan el mismo código: un botón por código.
      const codes=new Map<string,string>();for(const id of issue.ids){const code=codeOf(id)||'?';if(!codes.has(code)||id===selectedId)codes.set(code,id);}
      const list=[...codes],rest=list.length-CODES;
      return <li key={issue.key}><p>{measureSubject(issue.rule,issue.ids.length)} {list.slice(0,CODES).map(([code,id],i)=><span key={code}>{i>0&&(i===list.length-1?' y ':', ')}<button type="button" className="measures-piece" disabled={disabled} aria-pressed={!!selectedId&&issue.ids.includes(selectedId)&&codeOf(selectedId)===code} aria-label={`Ver ${code}`} onClick={()=>onSelect(id)}>{code}</button></span>)}{rest>0&&` y ${rest} más`}: {issue.text}.</p>
        <button type="button" className="measures-ok" disabled={disabled} aria-label={`Está bien: ${FIELDS[issue.rule]}, ${measureText(issue.value)} mm`} onClick={event=>acceptOne(event.currentTarget,issue)}>Está bien</button></li>;})}</ul>}
    {open.length>SHOWN&&<button type="button" className="link-button measures-more" aria-expanded={full} onClick={()=>setFull(value=>!value)}>{full?'Ver menos':`Ver ${open.length-SHOWN} más`}</button>}
    {(accepted.length>0||others.length>0)&&<p className="measures-foot">{accepted.length>0&&<span>{accepted.length===1?'1 aviso dado por bueno':`${accepted.length} avisos dados por buenos`} · <button type="button" className="link-button" disabled={disabled} onClick={()=>measures.restore(furnitureId,accepted)}>Volver a mostrar</button></span>}
      {others.length>0&&<span>También en {others.slice(0,4).map((f,i)=><span key={f.id}>{i>0&&', '}<button type="button" className="link-button" disabled={disabled} onClick={()=>onFurniture(f.id)}>{f.name} ({f.open.length})</button></span>)}{others.length>4&&` y ${others.length-4} más`}</span>}</p>}
  </section>;
}

/** Maderera: una línea antes de cortar, solo si queda algo para mirar. */
export function MeasuresNotice({all,busy,onReview}:{all:readonly FurnitureMeasures[];busy:boolean;onReview:(id:string)=>void}){
  const open=all.filter(f=>f.open.length),count=open.reduce((sum,f)=>sum+f.open.length,0);if(!count)return null;
  return <div className="model-missing" role="status" aria-label="Medidas del taller"><span>{count===1?'1 medida fuera':`${count} medidas fuera`} de los límites del taller en {open.length===1?open[0].name:`${open.length} muebles`}.</span>
    <span className="model-missing-actions"><button type="button" disabled={busy} onClick={()=>onReview(open[0].id)}>Revisar</button></span></div>;
}
