import type {ScopeOffer} from './selectionScope';

/** 0.9.2: la guía es de unos muebles y en SketchUp hay otros seleccionados. */
export default function SelectionNotice({offer,text,busy,onGenerate,onAdd,onKeep}:{offer:ScopeOffer;text:string;busy:boolean;onGenerate:()=>void;/** Solo con una guía abierta que no los tiene. */onAdd?:()=>void;onKeep:()=>void}){
  return <div className="model-missing" role="status" aria-label="Selección de SketchUp"><span>{text}</span>
    <span className="model-missing-actions"><button type="button" disabled={busy} onClick={onGenerate}>{offer.kind==='all'?'Generar todo el modelo':'Volver a generar'}</button>
      {onAdd&&<button type="button" className="quiet" disabled={busy} onClick={onAdd}>{offer.ids.length===1?'Sumarlo a la guía':'Sumarlos a la guía'}</button>}
      <button type="button" className="quiet" onClick={onKeep}>Seguir con esta guía</button></span>
  </div>;
}
