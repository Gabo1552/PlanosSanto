import {controlText,groupOut,missingText,type OutsideNode,type PieceControl} from './modelControl';
import './pieceControl.css';

/** 0.8.53: una línea en Maderera, Piezas, Herrajes y Planos con los muebles del modelo que la guía no incluye. */
export function MissingFurniture({nodes,busy,onAdd,onLeave,onChoose}:{nodes:OutsideNode[];busy:boolean;onAdd:(ids:string[])=>void;onLeave:(ids:string[])=>void;onChoose:()=>void}){
  if(!nodes.length)return null;
  const furniture=nodes.filter(node=>node.kind==='furniture');
  return <div className="model-missing" role="status" aria-label="Fuera de la guía"><span>{missingText(nodes)}</span>
    <span className="model-missing-actions">{furniture.length?<button type="button" disabled={busy} onClick={()=>onAdd(furniture.map(node=>node.id))}>{furniture.length===1?'Sumarlo':'Sumarlos'}</button>
      :<button type="button" disabled={busy} onClick={onChoose}>Ver en Muebles</button>}
      <button type="button" className="quiet" onClick={()=>onLeave(nodes.map(node=>node.id))}>Dejar afuera</button></span>
  </div>;
}

export const CONTROL_LIST='piece-control-toggle';
/** 0.8.53: la cuenta de piezas de Maderera, siempre a la vista; lo que queda afuera se despliega con mueble y motivo. */
export function PieceControlView({control,open,onToggle}:{control:PieceControl;open:boolean;onToggle:(open:boolean)=>void}){
  const {out}=control,text=controlText(control);
  if(!out.length)return <p className="piece-control">{text}</p>;
  return <section className="piece-control is-short" aria-label="Control de piezas">
    <p className="piece-control-line"><strong>{text}</strong><button type="button" id={CONTROL_LIST} aria-expanded={open} aria-controls="piece-control-list" onClick={()=>onToggle(!open)}>{open?'Ocultar la lista':out.length===1?'Ver cuál':'Ver cuáles'}</button></p>
    <div id="piece-control-list" className="piece-control-list" tabIndex={open?0:undefined} role="group" aria-label="Piezas afuera" hidden={!open}>{open&&<table>
      <thead><tr><th scope="col">Pieza</th><th scope="col">Mueble</th><th scope="col">Motivo</th></tr></thead>
      <tbody>{groupOut(out).map(row=><tr key={row.key}><th scope="row">{row.name}{row.count>1&&` ×${row.count}`}</th><td data-label="Mueble">{row.furniture}</td><td data-label="Motivo">{row.reason}</td></tr>)}</tbody>
    </table>}</div>
  </section>;
}
