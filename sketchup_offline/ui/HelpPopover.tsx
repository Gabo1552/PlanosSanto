import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { layoutBox, layoutViewport } from '../../lib/cssZoom';

/** Nonmodal, explicit help. Portaled so sidebars and tables never clip the explanation.
 *  `label` shows visible text next to the «?» (menus); the accessible name stays «Ayuda: title».
 *  `inline` (0.8.45, DIS-11): a small borderless «i» next to a label, for help that is not the section's own «?». */
export default function HelpPopover({title,children,label,inline=false}:{title:string;children:ReactNode;label?:string;inline?:boolean}){
  const id=useId(),trigger=useRef<HTMLButtonElement>(null),card=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false),[position,setPosition]=useState({left:12,top:12});
  function close(returnFocus=false){setOpen(false);if(returnFocus)trigger.current?.focus();}
  useLayoutEffect(()=>{
    if(!open)return;
    function place(){
      const button=trigger.current&&layoutBox(trigger.current),popup=card.current&&layoutBox(card.current),view=layoutViewport();if(!button||!popup)return;
      const left=Math.max(12,Math.min(button.left,view.width-popup.width-12));
      const below=button.bottom+9;
      const top=Math.max(12,Math.min(below+popup.height>view.height-12?button.top-popup.height-9:below,view.height-popup.height-12));
      setPosition({left,top});
    }
    function outside(event:PointerEvent){if(!trigger.current?.contains(event.target as Node)&&!card.current?.contains(event.target as Node))setOpen(false);}
    function key(event:KeyboardEvent){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus();}}
    place();card.current?.focus({preventScroll:true});window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key,true);
    return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key,true);};
  },[open]);
  return <span className="help-anchor"><button ref={trigger} type="button" className={label?'help-trigger help-trigger-labeled':inline?'help-trigger help-trigger-inline':'help-trigger'} aria-label={`Ayuda: ${title}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?id:undefined} title={`Ver explicación: ${title}`} onClick={()=>setOpen(value=>!value)}>{label?<><span className="help-trigger-mark" aria-hidden="true">?</span><span>{label}</span></>:inline?'i':'?'}</button>{open&&createPortal(<div ref={card} id={id} role="dialog" tabIndex={-1} aria-modal="false" aria-labelledby={`${id}-title`} className="help-popover" style={position}><div className="help-popover-heading"><strong id={`${id}-title`}>{title}</strong><button type="button" aria-label={`Cerrar ayuda: ${title}`} onClick={()=>close(true)}>×</button></div><div className="help-copy">{children}</div><small>Escape para cerrar</small></div>,document.body)}</span>;
}
