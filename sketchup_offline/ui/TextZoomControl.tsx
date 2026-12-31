import {useSyncExternalStore} from 'react';
import {nextZoom,onTextZoom,setTextZoom,textZoom,TEXT_ZOOMS} from './textZoom';
import './textZoom.css';

/** 0.9.3 · A− / 125 % / A+: el porcentaje vuelve a 100 %. En el tope, `aria-disabled`: el botón no pierde el foco. */
export default function TextZoomControl(){
  const percent=useSyncExternalStore(onTextZoom,textZoom,textZoom);
  return <div className="text-zoom" role="group" aria-label="Tamaño de letra">
    <button type="button" aria-label="A−: achicar letra" title="Achicar letra · Ctrl −" aria-disabled={percent===TEXT_ZOOMS[0]||undefined} onClick={()=>setTextZoom(nextZoom(percent,-1))}><small aria-hidden="true">A−</small></button>
    <button type="button" className="text-zoom-value" aria-label={`Letra al ${percent} %. Volver a 100 %`} title="Volver a 100 % · Ctrl 0" aria-disabled={percent===100||undefined} onClick={()=>setTextZoom(100)}>{percent} %</button>
    <button type="button" aria-label="A+: agrandar letra" title="Agrandar letra · Ctrl +" aria-disabled={percent===TEXT_ZOOMS[TEXT_ZOOMS.length-1]||undefined} onClick={()=>setTextZoom(nextZoom(percent,1))}><span aria-hidden="true">A+</span></button>
  </div>;
}
