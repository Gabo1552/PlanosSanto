// 0.9.3: las alturas de un hueco, para verlas y cambiarlas de a una. Son las que imprime la hoja, desde el canto de abajo del
// lateral. Lo escrito se usa apenas vale: exportar o guardar sin salir del campo lleva lo que se ve.
import {useEffect,useId,useRef,useState} from 'react';
import {formatMm} from './cutlistModel';
import {measureValue} from './shelfHolesPrefs';

const written=(value:number)=>String(value).replace('.',',');
/** `others`: el resto de las alturas mientras se escribe una; `was`: la que tenía, para volver con Escape. */
type Editing={others:readonly number[];was?:number;text:string;value?:number};
export default function ShelfHeights({heights,range:[min,max],disabled,onChange}:{heights:readonly number[];range:readonly [number,number];disabled:boolean;onChange:(heights:number[])=>void}){
  const [editing,setEditing]=useState<Editing>(),input=useRef<HTMLInputElement>(null),errorId=useId(),open=!!editing,was=editing?.was;
  useEffect(()=>{if(open){input.current?.focus();input.current?.select();}},[open,was]);
  const value=editing&&measureValue(editing.text,min,max),invalid=!!editing&&editing.text.trim()!==''&&value===null;
  const write=(text:string)=>{if(!editing)return;const next=measureValue(text,min,max);setEditing({...editing,text,...(next===null?{}:{value:next})});if(next!==null&&next!==editing.value)onChange([...editing.others,next]);};
  const cancel=()=>{if(!editing)return;if(editing.value!==editing.was)onChange(editing.was===undefined?[...editing.others]:[...editing.others,editing.was]);setEditing(undefined);};
  return <div className="shelf-heights">
    <ul aria-label="Alturas de los agujeros">{heights.map(h=><li key={h}><button type="button" disabled={disabled} aria-pressed={editing?.value===h} aria-label={`Cambiar la altura ${formatMm(h)}`} onClick={()=>setEditing({others:heights.filter(o=>o!==h),was:h,value:h,text:written(h)})}>{formatMm(h)}</button></li>)}
      <li><button type="button" className="shelf-heights-add" disabled={disabled} aria-pressed={open&&was===undefined} onClick={()=>setEditing({others:heights,text:''})}>+ Agregar</button></li></ul>
    {editing&&<div className="shelf-heights-edit"><label>Altura<span className="shelf-holes-input"><input ref={input} type="text" inputMode="decimal" value={editing.text} disabled={disabled} aria-invalid={invalid||undefined} aria-describedby={invalid?errorId:undefined}
        onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();setEditing(undefined);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}}}/><small>mm</small></span></label>
      <button type="button" onClick={()=>setEditing(undefined)}>Listo</button>
      {editing.value!==undefined&&editing.others.length>0&&<button type="button" disabled={disabled} onClick={()=>{onChange([...editing.others]);setEditing(undefined);}}>Sacar</button>}
      {invalid&&<small id={errorId} className="shelf-holes-range">Entre {formatMm(min)} y {formatMm(max)}</small>}</div>}
  </div>;
}
