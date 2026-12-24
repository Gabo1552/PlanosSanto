import {useEffect,useMemo,useRef,useState} from 'react';
import {request} from './bridge';
import {plural} from './workshopRules';
import {changedNotice,changeTargets,edgeTargets,skippedNames,type ChangeChoices,type ChangePreview,type FichaItem} from './materialLibraryModel';
import {useModal} from './useModal';

type Props={item:FichaItem;items:readonly FichaItem[];archived:ReadonlySet<string>;near:ReadonlySet<string>;onClose:()=>void;onChanged:(message:string)=>void};
const options=(groups:ChangeChoices)=>groups.map(group=><optgroup key={group.label} label={group.label}>{group.items.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>);

/** 0.8.56 · «Cambiar por otro…»: Blanco → Roble en toda la obra o en algunos muebles. Cada elección se vuelve a contar en el modelo; recién el botón escribe. */
export default function MaterialChangePanel({item,items,archived,near,onClose,onChanged}:Props){
 const board=item.kind==='sheet';
 const [toId,setToId]=useState(''),[edges,setEdges]=useState<Record<string,string>>({}),[some,setSome]=useState(false),[out,setOut]=useState<ReadonlySet<string>>(new Set());
 const [seen,setSeen]=useState<ChangePreview>(),[whole,setWhole]=useState<ChangePreview['furniture']>([]),[counting,setCounting]=useState(true),[applying,setApplying]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLElement>(null),target=useRef<HTMLSelectElement>(null),turn=useRef(0),keepError=useRef(false);
 const roots=useMemo(()=>some?whole.filter(row=>!out.has(row.id)).map(row=>row.id):undefined,[some,whole,out]);
 const none=!!roots&&!roots.length;
 const key=JSON.stringify([toId,edges,roots??null]),[again,setAgain]=useState(0);
 useModal(dialog,true,()=>{if(!applying)onClose();});
 useEffect(()=>{target.current?.focus();},[]);
 useEffect(()=>{
  const mine=++turn.current,[to,swap,only]=JSON.parse(key) as [string,Record<string,string>,string[]|null];
  if(keepError.current)keepError.current=false;else setError('');
  if(only&&!only.length){setCounting(false);return;}
  setCounting(true);
  const picked=Object.fromEntries(Object.entries(swap).filter(([,id])=>id));
  request<ChangePreview>('material_change_preview',{fromId:item.id,...(to?{toId:to,edges:picked}:{}),...(only?{roots:only}:{})}).then(result=>{if(mine!==turn.current)return;setSeen(result);if(!only)setWhole(result.furniture);})
   .catch(reason=>{if(mine!==turn.current)return;setSeen(previous=>previous&&{...previous,token:undefined});setError(reason instanceof Error?reason.message:String(reason));})
   .finally(()=>{if(mine===turn.current)setCounting(false);});
 },[key,item.id,again]);
 async function apply(){
  if(!seen?.token)return;
  setApplying(true);setError('');
  try{const result=await request<ChangePreview>('material_change_apply',{token:seen.token,confirmed:true});onChanged(changedNotice(result));}
  catch(reason){setError(reason instanceof Error?reason.message:String(reason));setApplying(false);keepError.current=true;setAgain(value=>value+1);}
 }
 const targets=changeTargets(items,item,archived,near),chosen=items.find(row=>row.id===toId),count=none?0:seen?.pieceCount??0;
 const ready=!!toId&&!none&&!counting&&!applying&&!!seen?.token;
 return <div className="material-import-backdrop material-properties-backdrop">
  <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="material-change-title" aria-describedby="material-change-status" className="material-properties material-change" aria-busy={counting||applying}>
   <header className="material-properties-header"><h2 id="material-change-title">Cambiar «{item.name}» por {board?'otra placa':'otro canto'}</h2></header>
   <div className="material-properties-body">
    <label htmlFor="material-change-target">{board?'Placa nueva':'Canto nuevo'}</label>
    <select ref={target} id="material-change-target" value={toId} disabled={applying||!targets.length} onChange={event=>setToId(event.target.value)}><option value="">{targets.length?`Elegí ${board?'una placa':'un canto'}`:`No hay ${board?'otra placa':'otro canto'} en la biblioteca`}</option>{options(targets)}</select>
    {whole.length>0&&<fieldset disabled={applying}><legend>Dónde</legend>
     <div className="material-change-scope"><label><input type="radio" name="material-change-scope" checked={!some} onChange={()=>setSome(false)}/>Toda la obra</label><label><input type="radio" name="material-change-scope" checked={some} onChange={()=>setSome(true)}/>Solo algunos muebles</label></div>
     <ul className="material-change-furniture" tabIndex={0} aria-label="Muebles con este material">{whole.map(row=>{const text=<><span>{row.name}</span><span>{plural(row.pieces,'pieza','piezas')}</span></>;return <li key={row.id}>{some?<label><input type="checkbox" checked={!out.has(row.id)} onChange={()=>setOut(previous=>{const next=new Set(previous);if(!next.delete(row.id))next.add(row.id);return next;})}/>{text}</label>:text}</li>;})}</ul>
    </fieldset>}
    {!!toId&&!none&&board&&!!seen?.edges.length&&<section aria-labelledby="material-change-edges"><h3 id="material-change-edges">Cantos que tienen esas piezas</h3><p className="material-field-hint">Quedan como están, salvo que elijas otro.</p>
     {seen.edges.map(edge=><div className="material-change-edge" key={edge.id}><label htmlFor={`material-change-edge-${edge.id}`}>{edge.name}<small>{plural(edge.pieces,'pieza','piezas')}</small></label><select id={`material-change-edge-${edge.id}`} value={edges[edge.id]||''} disabled={applying} onChange={event=>setEdges(previous=>({...previous,[edge.id]:event.target.value}))}><option value="">Dejar «{edge.name}»</option>{options(edgeTargets(items,edge.id,chosen,archived))}</select></div>)}
    </section>}
    {!!toId&&!none&&!!seen?.warnings.length&&<section className="material-change-warnings" aria-label="Antes de cambiar"><ul>{seen.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul></section>}
    {!none&&!!seen?.skippedCount&&<section aria-labelledby="material-change-skipped"><h3 id="material-change-skipped">No {seen.skippedCount===1?'cambia':'cambian'}: {plural(seen.skippedCount,'pieza','piezas')}</h3><ul className="material-change-skipped">{seen.skipped.map(row=><li key={row.reason}><strong>{skippedNames(row)}</strong><span>{row.reason}</span></li>)}</ul></section>}
   </div>
   {error&&<div className="material-properties-messages"><p role="alert" className="material-field-error">{error}</p></div>}
   <footer className="material-properties-footer">
    <p id="material-change-status" role="status">{applying?'Cambiando en el modelo…':none?'Elegí al menos un mueble.':counting?'Contando piezas…':!seen?'':!count?seen.skippedCount?'Ninguna pieza puede cambiar.':`Ninguna pieza tiene ${board?'esta placa':'este canto'}.`:<>{plural(count,'pieza','piezas')} en {plural(seen.furnitureCount,'mueble','muebles')}. Ctrl+Z en SketchUp lo deshace.</>}</p>
    <div className="material-footer-main"><button type="button" disabled={applying} onClick={onClose}>Cancelar</button><button type="button" className="primary" disabled={!ready} onClick={()=>void apply()}>{toId&&count?`Cambiar ${plural(count,'pieza','piezas')}`:'Cambiar'}</button></div>
   </footer>
  </section>
 </div>;
}
