// 0.9.3: las alturas de un hueco, para verlas y cambiarlas de a una. Son las que imprime la hoja, desde el canto de abajo del
// lateral. Lo escrito se usa apenas vale: exportar o guardar sin salir del campo lleva lo que se ve.
// 0.9.4: si termina en algo que no vale, vuelve la que había: «3000» pasa por 300 mientras se escribe y no puede quedar 300.
import {useEffect,useId,useRef,useState} from 'react';
import {formatMm} from './cutlistModel';
import {measureValue} from './shelfHolesPrefs';

const written=(value:number)=>String(value).replace('.',',');
/** `others`: el resto de las alturas mientras se escribe una; `was`: la que tenía, para volver con Escape; `manual`: el hueco ya tenía alturas a mano. */
type Editing={others:readonly number[];was?:number;text:string;value?:number;manual:boolean};
export default function ShelfHeights({heights,range:[min,max],manual,disabled,onChange}:{heights:readonly number[];range:readonly [number,number];manual:boolean;disabled:boolean;/** Sin alturas: las automáticas. */onChange:(heights?:number[])=>void}){
  const [editing,setEditing]=useState<Editing>(),input=useRef<HTMLInputElement>(null),errorId=useId(),open=!!editing,was=editing?.was;
  useEffect(()=>{if(open){input.current?.focus();input.current?.select();}},[open,was]);
  const value=editing&&measureValue(editing.text,min,max),invalid=!!editing&&editing.text.trim()!==''&&value===null;
  // Volver a la que había, en un hueco automático, lo deja automático.
  const send=(next:number|undefined)=>{if(!editing||next===editing.value)return;if(next===editing.was&&!editing.manual)onChange();else onChange(next===undefined?[...editing.others]:[...editing.others,next]);};
  const apply=(next:number|undefined,text:string)=>{if(!editing)return;setEditing({...editing,text,value:next});send(next);};
  const write=(text:string)=>apply(measureValue(text,min,max)??editing?.was,text);
  // Con algo que no vale escrito, no se cierra como si se hubiera tomado: queda el motivo a la vista.
  const done=()=>{if(!invalid)setEditing(undefined);};
  const cancel=()=>{if(!editing)return;send(editing.was);setEditing(undefined);};
  return <div className="shelf-heights">
    <ul aria-label="Alturas de los agujeros">{heights.map(h=><li key={h}><button type="button" disabled={disabled} aria-pressed={editing?.value===h} aria-label={`Cambiar la altura ${formatMm(h)}`} onClick={()=>setEditing({others:heights.filter(o=>o!==h),was:h,value:h,text:written(h),manual})}>{formatMm(h)}</button></li>)}
      <li><button type="button" className="shelf-heights-add" disabled={disabled} aria-pressed={open&&was===undefined} onClick={()=>setEditing({others:heights,text:'',manual})}>+ Agregar</button></li></ul>
    {editing&&<div className="shelf-heights-edit"><label>Altura<span className="shelf-holes-input"><input ref={input} type="text" inputMode="decimal" value={editing.text} disabled={disabled} aria-invalid={invalid||undefined} aria-describedby={invalid?errorId:undefined}
        onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();done();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}}}/><small>mm</small></span></label>
      <button type="button" onClick={done}>Listo</button>
      {editing.value!==undefined&&editing.others.length>0&&<button type="button" disabled={disabled} onClick={()=>{onChange([...editing.others]);setEditing(undefined);}}>Sacar</button>}
      {invalid&&<small id={errorId} className="shelf-holes-range">Entre {formatMm(min)} y {formatMm(max)}</small>}</div>}
  </div>;
}
