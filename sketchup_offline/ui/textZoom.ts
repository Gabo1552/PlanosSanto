// 0.9.3 · «Tamaño de letra»: agranda toda la ventana (la principal y la de pintar) con `zoom` en <html>. Las `vh` y las
// `@media` las corrige el armado (scripts/zoom-css.mjs) y los rectángulos lib/cssZoom.ts. SketchUp guarda el tamaño y lo
// avisa a la otra ventana y a la barra del pincel; la copia de acá evita que la ventana abra chica y crezca.
import {request} from './bridge';

export const TEXT_ZOOMS=[100,110,125,140,160] as const;
const KEY='planos-santo.text-zoom.v1',CHANGED='planos-santo-text-zoom-changed';
export const validZoom=(value:unknown):number|undefined=>TEXT_ZOOMS.find(step=>step===Number(value));
export function nextZoom(current:number,step:1|-1):number{
  const at=TEXT_ZOOMS.findIndex(value=>value===current);
  return TEXT_ZOOMS[Math.max(0,Math.min(TEXT_ZOOMS.length-1,(at<0?0:at)+step))];
}
export type ZoomKey={key:string;ctrlKey:boolean;metaKey?:boolean;altKey:boolean};
/** Ctrl + (también «=», que es la misma tecla sin Shift), Ctrl − y Ctrl 0. Ctrl+Alt es AltGr: escribe un signo. */
export function zoomForKey(event:ZoomKey,current:number):number|undefined{
  if(!(event.ctrlKey||event.metaKey)||event.altKey)return undefined;
  if(event.key==='+'||event.key==='=')return nextZoom(current,1);
  if(event.key==='-'||event.key==='_')return nextZoom(current,-1);
  return event.key==='0'?100:undefined;
}

let current=100,printing=false;
export const textZoom=():number=>current;
function paint(){
  const root=document.documentElement,on=current!==100&&!printing;
  if(on){root.style.setProperty('zoom',String(current/100));root.style.setProperty('--ui-zoom',String(current/100));root.dataset.uiZoom=String(current);}
  else{root.style.removeProperty('zoom');root.style.removeProperty('--ui-zoom');delete root.dataset.uiZoom;}
}
function apply(percent:number){
  if(percent===current)return;
  current=percent;paint();
  window.dispatchEvent(new Event(CHANGED));window.dispatchEvent(new Event('resize')); // los globos abiertos se ubican de nuevo
}
function remember(percent:number){try{globalThis.localStorage?.setItem(KEY,String(percent));}catch{/* sin almacenamiento: queda lo que guarda SketchUp */}}
/** Lo que dice SketchUp (al abrir o porque se cambió en la otra ventana). Sin dato, queda el de esta ventana. */
export function adoptTextZoom(value:unknown){const percent=validZoom(value);if(percent===undefined||percent===current)return;remember(percent);apply(percent);}
export function setTextZoom(percent:number){
  if(validZoom(percent)===undefined||percent===current)return;
  remember(percent);apply(percent);void request('text_zoom',{percent}).catch(()=>{/* vale en esta ventana */});
}
export function onTextZoom(listener:()=>void){window.addEventListener(CHANGED,listener);return()=>window.removeEventListener(CHANGED,listener);}

/** Antes del primer dibujo de cada ventana. */
export function startTextZoom(){
  try{const saved=validZoom(globalThis.localStorage?.getItem(KEY)??undefined);if(saved)apply(saved);}catch{/* sin almacenamiento */}
  window.addEventListener('keydown',event=>{
    const percent=zoomForKey(event,current);if(percent===undefined)return;
    event.preventDefault();if(!event.repeat)setTextZoom(percent);
  });
  window.addEventListener('planos-santo-text-zoom',event=>adoptTextZoom((event as CustomEvent<{percent?:unknown}|undefined>).detail?.percent));
  // Lo impreso sale siempre igual, con cualquier tamaño de letra.
  window.addEventListener('beforeprint',()=>{printing=true;paint();});
  window.addEventListener('afterprint',()=>{printing=false;paint();});
}
