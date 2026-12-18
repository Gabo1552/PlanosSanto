import {useEffect,useId,useRef,useState,type KeyboardEvent as ReactKeyboardEvent,type ReactNode} from 'react';

export type ActionMenuItem={label:string;onSelect:()=>void;disabled?:boolean};
/** Menú «⋮» (Piezas y Herrajes): botón con lista de acciones, Escape, Tab y flechas. `text` muestra una etiqueta visible. */
export default function ActionMenu({label,items,text,className=''}:{label:string;items:ActionMenuItem[];text?:ReactNode;className?:string}){
  const [open,setOpen]=useState(false),id=useId(),trigger=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    list.current?.querySelector<HTMLElement>('[role=menuitem]:not([disabled])')?.focus();
    const outside=(event:PointerEvent)=>{if(!list.current?.contains(event.target as Node)&&!trigger.current?.contains(event.target as Node))setOpen(false);};
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[open]);
  const key=(event:ReactKeyboardEvent)=>{
    const entries=[...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])')||[])],index=entries.indexOf(document.activeElement as HTMLElement);
    if(event.key==='Escape'||event.key==='Tab'){if(event.key==='Escape')event.preventDefault();setOpen(false);trigger.current?.focus();}
    else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();entries[(index+(event.key==='ArrowDown'?1:entries.length-1))%entries.length]?.focus();}
    else if(event.key==='Home'||event.key==='End'){event.preventDefault();entries[event.key==='Home'?0:entries.length-1]?.focus();}
  };
  return <span className={`cutlist-menu ${className}`.trim()}><button ref={trigger} type="button" className={text?'cutlist-menu-text':'cutlist-icon-button'} aria-label={text?undefined:label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(value=>!value)}>
    {text??null}<svg className="cutlist-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">{text?<path d="M3.5 6 8 10.5 12.5 6"/>:<><circle cx="8" cy="3.5" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="8" cy="12.5" r=".9"/></>}</svg></button>
    {open&&<div ref={list} id={id} role="menu" aria-label={label} className="cutlist-menu-list" onKeyDown={key}>{items.map(item=><button key={item.label} type="button" role="menuitem" tabIndex={-1} disabled={item.disabled} onClick={()=>{setOpen(false);trigger.current?.focus();item.onSelect();}}>{item.label}</button>)}</div>}</span>;
}
