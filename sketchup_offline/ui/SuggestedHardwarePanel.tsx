import {useRef,useState} from 'react';
import type {CatalogItem} from './WorkshopPanel';
import {SUGGESTED_GROUPS,SUGGESTED_HARDWARE,inLibrary} from './suggestedHardware';
import {useModal} from './useModal';
import './suggested-hardware.css';

/** 0.9.3 · «Cargar herrajes sugeridos»: la lista por grupo, con tildes. Lo que ya está en la biblioteca no se puede elegir. */
export default function SuggestedHardwarePanel({items,busy,error,onAdd,onClose}:{items:readonly CatalogItem[];busy:boolean;error?:string;onAdd:(names:string[])=>void;onClose:()=>void}){
 const dialog=useRef<HTMLElement>(null),[chosen,setChosen]=useState<ReadonlySet<string>>(new Set());
 useModal(dialog,true,()=>{if(!busy)onClose();});
 const free=(group:string)=>SUGGESTED_HARDWARE.filter(row=>row.group===group&&!inLibrary(row,items)).map(row=>row.name),picked=[...chosen].filter(name=>SUGGESTED_HARDWARE.some(row=>row.name===name&&!inLibrary(row,items)));
 const change=(names:string[],on:boolean)=>setChosen(old=>{const next=new Set(old);for(const name of names)if(on)next.add(name);else next.delete(name);return next;});
 return <div className="material-import-backdrop"><section ref={node=>{if(node&&!dialog.current)node.focus();dialog.current=node;}} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="suggested-hardware-title" className="material-import-preview suggested-hardware">
  <header><div><h2 id="suggested-hardware-title">Herrajes sugeridos</h2><p>Se suman como fichas, sin precio. En la descripción queda de dónde salió cada dato.</p></div></header>
  <div className="suggested-hardware-body">
   {error&&<p role="alert" className="suggested-hardware-error">{error}</p>}
   {SUGGESTED_GROUPS.map(group=>{const names=free(group),on=names.filter(name=>chosen.has(name)).length;return <fieldset key={group} disabled={busy}>
    <legend><label><input type="checkbox" disabled={!names.length} checked={!!names.length&&on===names.length} ref={node=>{if(node)node.indeterminate=on>0&&on<names.length;}} onChange={event=>change(names,event.target.checked)}/>{group}</label></legend>
    <ul>{SUGGESTED_HARDWARE.filter(row=>row.group===group).map(row=>{const have=inLibrary(row,items);return <li key={row.name}><label className={have?'is-there':undefined}><input type="checkbox" disabled={have} checked={!have&&chosen.has(row.name)} onChange={event=>change([row.name],event.target.checked)}/><span>{row.name}{row.sku&&<small> {row.sku}</small>}</span></label>
     {have?<span className="suggested-hardware-flag">Ya está</span>:row.confirm&&<span className="suggested-hardware-flag is-confirm" title={`A confirmar: ${row.confirm}`}>A confirmar</span>}</li>;})}</ul>
   </fieldset>;})}
  </div>
  <footer><div><p>«A confirmar»: el código o alguna medida no está en dos fuentes. Mirá la ficha antes de comprar.</p></div>
   <button type="button" disabled={busy} onClick={onClose}>Cancelar</button><button type="button" className="primary" disabled={busy||!picked.length} onClick={()=>onAdd(picked)}>{picked.length?`Cargar ${picked.length}`:'Cargar'}</button></footer>
 </section></div>;
}
