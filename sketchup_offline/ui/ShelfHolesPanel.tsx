// 0.8.57: estantes regulables en Planos A4. Se elige un estante de la lista (0.8.58) o en el dibujo y se marca «Regulable»: los agujeros salen de la
// altura a la que está dibujado. Va con la guía; nunca dibuja nada en el modelo ni cambia el TXT de la maderera.
import {useEffect,useId,useMemo,useState,type CSSProperties} from 'react';
import type {Furniture,ShelfHoles} from '../../lib/model';
import {formatMm} from './cutlistModel';
import {SHELF_HOLES_LIMITS,heightsText,markShelves,shelfCandidates,shelfPlan} from '../../lib/shelfHoles';
import HelpPopover from './HelpPopover';
import {lastShelfHoles,rememberShelfHoles,shelfHoleValue,type ShelfHoleField} from './shelfHolesPrefs';
import './shelfHoles.css';

const FIELDS:Record<ShelfHoleField,{label:string;name:string;unit:string}>={
  up:{label:'Hacia arriba',name:'Agujeros hacia arriba',unit:''},down:{label:'Hacia abajo',name:'Agujeros hacia abajo',unit:''},
  stepMm:{label:'Cada',name:'Distancia entre alturas en mm',unit:'mm'},edgeMm:{label:'Del borde',name:'Distancia al frente y al fondo del estante en mm',unit:'mm'},
  diameterMm:{label:'Diámetro',name:'Diámetro del agujero en mm',unit:'mm'},depthMm:{label:'Profundidad',name:'Profundidad del agujero en mm',unit:'mm'},
};
const written=(value:number)=>String(value).replace('.',',');
function Field({field,value,disabled,onCommit}:{field:ShelfHoleField;value:number;disabled:boolean;onCommit:(value:number)=>void}){
  const [text,setText]=useState(written(value)),{label,name,unit}=FIELDS[field],[min,max]=SHELF_HOLES_LIMITS[field],invalid=shelfHoleValue(field,text)===null;
  useEffect(()=>setText(previous=>shelfHoleValue(field,previous)===value?previous:written(value)),[field,value]);
  return <label className="shelf-holes-field"><span>{label}</span><span className="shelf-holes-input"><input type="text" inputMode="decimal" value={text} disabled={disabled} aria-label={name} aria-invalid={invalid||undefined} title={`De ${min} a ${max}`}
    onChange={e=>{setText(e.target.value);const next=shelfHoleValue(field,e.target.value);if(next!==null&&next!==value)onCommit(next);}} onBlur={()=>setText(written(value))}/>{unit&&<small>{unit}</small>}</span></label>;
}

export default function ShelfHolesPanel({furniture:f,selectedId,codeOf,disabled,onChange,onSelect}:{furniture:Furniture;selectedId?:string;codeOf:(id:string)=>string;disabled:boolean;
  onChange:(shelfHoles:ShelfHoles)=>void;onSelect:(id:string)=>void}){
  const titleId=useId(),{pieces,naming,referenceTransform}=f;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- solo dependen de la geometría, el frente y los nombres
  const candidates=useMemo(()=>shelfCandidates(f),[pieces,naming,referenceTransform]);
  const marked=f.shelfHoles?.shelves||[],code=(id:string)=>codeOf(id)||pieces.find(p=>p.id===id)?.code||'';
  // Girar la vista o mover una cota no cambia los agujeros: no se vuelven a calcular.
  const plan=useMemo(()=>marked.length?shelfPlan(f,code):undefined,[pieces,naming,referenceTransform,f.shelfHoles,f.groupIdentical]);// eslint-disable-line react-hooks/exhaustive-deps
  if(!candidates.length&&!marked.length)return null;
  const current=candidates.find(c=>c.piece.id===selectedId),own=marked.find(s=>s.pieceId===selectedId);
  const proposed=candidates.filter(c=>c.named&&!marked.some(s=>s.pieceId===c.piece.id)).map(c=>c.piece.id);
  const missing=candidates.filter(c=>!marked.some(s=>s.pieceId===c.piece.id)||(own&&marked.some(s=>s.pieceId===c.piece.id&&(s.up!==own.up||s.down!==own.down))));
  const mark=(ids:string[],adjustable:boolean)=>{if(!disabled)onChange(markShelves(f,ids,adjustable,lastShelfHoles()));};
  const set=(field:ShelfHoleField,value:number)=>{
    if(!f.shelfHoles)return;rememberShelfHoles({[field]:value});
    onChange(field==='up'||field==='down'?{...f.shelfHoles,shelves:marked.map(s=>s.pieceId===selectedId?{...s,[field]:value}:s)}:{...f.shelfHoles,[field]:value});
  };
  /** Todos los estantes del mueble, con la cantidad de agujeros del elegido. */
  const applyToAll=()=>{if(!own||!f.shelfHoles)return;const ids=new Set([...marked.map(s=>s.pieceId),...candidates.map(c=>c.piece.id)]);onChange({...f.shelfHoles,shelves:[...ids].map(pieceId=>({pieceId,up:own.up,down:own.down}))});};
  // 0.8.58: todos, regulables o no, de abajo hacia arriba y con su altura: los estantes iguales llevan el mismo código.
  // Dos con el mismo código a la misma altura (uno en cada hueco) se distinguen por su distancia a la izquierda.
  const twin=(c:typeof candidates[number])=>candidates.some(o=>o!==c&&o.height===c.height&&code(o.piece.id)===code(c.piece.id));
  const listed=[...candidates.map(c=>({id:c.piece.id,height:c.height as number|undefined,left:twin(c)?c.left:undefined})),...marked.filter(s=>!candidates.some(c=>c.piece.id===s.pieceId)).map(s=>({id:s.pieceId,height:undefined,left:undefined}))];
  const heights=own&&plan?.drillings.flatMap(d=>d.shelves.filter(s=>s.pieceId===own.pieceId).map(s=>({panel:code(d.panelId),text:heightsText(s.heights,s.regular,f.shelfHoles!.stepMm)})))||[];
  // 0.8.63: los laterales con las mismas alturas van en un renglón: «P01 y P02: 5 alturas, de 286 a 414 cada 32».
  const panels=new Map<string,string[]>();for(const h of heights){const list=panels.get(h.text)||[];if(!list.includes(h.panel))list.push(h.panel);panels.set(h.text,list);}
  const lines=[...panels].map(([text,list])=>`${list.length>1?`${list.slice(0,-1).join(', ')} y ${list[list.length-1]}`:list[0]}: ${text}`);
  return <section className="shelf-holes" aria-labelledby={titleId}>
    <div className="section-heading"><h2 id={titleId}>Estantes regulables</h2><HelpPopover title="Estantes regulables"><p>Elegí un estante de la lista, o tocalo en «Ajustar vistas», y marcá «Regulable». El agujero del medio queda donde apoya el estante como está dibujado; elegís cuántos van hacia arriba y hacia abajo.</p><p>La guía suma una hoja con cada lateral y divisor visto por la cara que se agujerea. Las alturas se miden desde el canto de abajo de esa pieza y las distancias desde su canto del frente, para marcar antes de armar.</p><p>«Del borde» es la distancia del frente y del fondo del estante a cada columna de agujeros. Las medidas valen para todo el mueble y quedan para el próximo.</p><p>No dibuja nada en SketchUp ni cambia el TXT de la maderera. Suma 4 soportes por estante en Herrajes.</p></HelpPopover></div>
    <ul className="shelf-holes-marked" aria-label="Estantes del mueble">{listed.map(({id,height,left})=>{const on=marked.some(s=>s.pieceId===id);return <li key={id}><button type="button" aria-pressed={id===selectedId} data-adjustable={on||undefined} onClick={()=>onSelect(id)}>{on&&<span aria-hidden="true">✓ </span>}{code(id)}{height!==undefined&&<small> a {formatMm(height)}{left!==undefined&&`, ${formatMm(left)} de la izq.`}</small>}{on&&<span className="sr-only"> regulable</span>}</button></li>;})}</ul>
    {marked.length>1&&<button type="button" className="link-button shelf-holes-none" disabled={disabled} onClick={()=>mark(marked.map(s=>s.pieceId),false)}>Dejar todos fijos</button>}
    {proposed.length>0&&<p className="shelf-holes-proposal">{proposed.length===1?`${code(proposed[0])} se llama regulable.`:`${proposed.length} estantes se llaman regulables.`} <button type="button" disabled={disabled} onClick={()=>mark(proposed,true)}>{proposed.length===1?'Marcarlo':'Marcarlos'}</button></p>}
    {!current&&!own?<p className="hint">Elegí un estante de la lista. La medida es su altura desde la base.</p>:<div className="shelf-holes-current">
      <div className="shelf-holes-head"><strong>{code(selectedId!)} {pieces.find(p=>p.id===selectedId)?.name}</strong>{current&&<small>a {formatMm(current.height)} mm de la base</small>}</div>
      <div className="shelf-holes-choice" role="group" aria-label={`Estante ${code(selectedId!)}`}>{([[false,'Fijo'],[true,'Regulable']] as const).map(([value,label])=><button key={label} type="button" disabled={disabled} aria-pressed={!!own===value} onClick={()=>{if(!!own!==value)mark([selectedId!],value);}}>{label}</button>)}</div>
      {own&&f.shelfHoles&&<>
        <div className="shelf-holes-fields" style={{'--shelf-columns':2} as CSSProperties}>{(['up','down'] as const).map(field=><Field key={`${own.pieceId}:${field}`} field={field} value={own[field]} disabled={disabled} onCommit={value=>set(field,value)}/>)}</div>
        <fieldset className="shelf-holes-shared"><legend>Agujeros de todo el mueble</legend><div className="shelf-holes-fields">{(['stepMm','edgeMm','diameterMm','depthMm'] as const).map(field=><Field key={field} field={field} value={f.shelfHoles![field]} disabled={disabled} onCommit={value=>set(field,value)}/>)}</div></fieldset>
        {lines.length>0&&<div className="shelf-holes-heights"><p>Desde el canto de abajo de cada pieza:</p><ul aria-label="Alturas de los agujeros">{lines.map(s=><li key={s}>{s}</li>)}</ul></div>}
        {missing.length>0&&candidates.length>1&&<button type="button" className="shelf-holes-all" disabled={disabled} onClick={applyToAll}>Usar en todos los estantes del mueble</button>}
      </>}
    </div>}
    <div role="status">{!!plan?.issues.length&&<ul className="shelf-holes-issues" aria-label="Avisos de los agujeros">{plan.issues.map(i=><li key={i.text}>{i.text}</li>)}</ul>}</div>
  </section>;
}
