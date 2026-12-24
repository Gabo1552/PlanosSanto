import {useEffect,useRef,type RefObject} from 'react';

/** Focus trap + Escape for a modal surface (WAI-ARIA dialog pattern). */
export function useModal(ref:RefObject<HTMLElement|null>,active:boolean,onEscape:()=>void){
 const escape=useRef(onEscape);escape.current=onEscape;
 useEffect(()=>{
  if(!active)return;
  function key(event:KeyboardEvent){
   const dialog=ref.current;if(!dialog)return;
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();escape.current();return;}
   if(event.key!=='Tab')return;
   const focusable=[...dialog.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter(element=>!element.closest('[hidden]'));
   const first=focusable[0],last=focusable[focusable.length-1];
   if(!first){event.preventDefault();dialog.focus();return;}
   if((event.shiftKey&&(document.activeElement===first||document.activeElement===dialog))||(!event.shiftKey&&document.activeElement===last)||!dialog.contains(document.activeElement)){event.preventDefault();(event.shiftKey?last:first).focus();}
  }
  document.addEventListener('keydown',key,true);return()=>document.removeEventListener('keydown',key,true);
 },[active,ref]);
}
