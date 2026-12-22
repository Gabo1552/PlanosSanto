import {useEffect,useState} from 'react';

// ARQ-02: SketchUp never rescans by itself after painting, naming or a native edit: Ruby publishes the analysis state.
// 0.8.47: the window refreshes by itself; this banner is what is left when that failed several times in a row.
export type AnalysisState={stale:boolean;reason?:string|null;source?:string|null};
export const ANALYSIS_EVENT='planos-santo-analysis-state';
export function isAnalysisState(value:unknown):value is AnalysisState{
  if(!value||typeof value!=='object')return false;
  const state=value as Record<string,unknown>;
  return typeof state.stale==='boolean'&&(state.reason===undefined||state.reason===null||typeof state.reason==='string')
    &&(state.source===undefined||state.source===null||typeof state.source==='string');
}

// 0.8.46 (UX-04): with unsaved edits in the guides (`keepEdits`) the action keeps them; discarding is the secondary button.
type Props={stale:boolean;deferred?:boolean;busy?:boolean;keepEdits?:boolean;onStaleChange:(stale:boolean)=>void;onReanalyze:()=>void;onDiscard?:()=>void};
export default function StaleBanner({stale,deferred=false,busy=false,keepEdits=false,onStaleChange,onReanalyze,onDiscard}:Props){
  const [reason,setReason]=useState('');
  useEffect(()=>{
    function listen(event:Event){
      const detail=(event as CustomEvent<unknown>).detail;
      if(!isAnalysisState(detail))return;
      setReason(detail.stale?detail.reason||'':'');onStaleChange(detail.stale);
    }
    window.addEventListener(ANALYSIS_EVENT,listen);
    return()=>window.removeEventListener(ANALYSIS_EVENT,listen);
  },[onStaleChange]);
  // The reason belongs to one stale period: a rescan (acceptScan) clears it too.
  useEffect(()=>{if(!stale)setReason('');},[stale]);
  if(!stale&&!deferred)return null;
  const title=stale?'Análisis desactualizado':'Modelo sin analizar';
  const keep=stale&&keepEdits;
  const detail=stale?`${reason?`${reason} `:''}No se pudo actualizar sola: la guía usa el análisis anterior.${keep?' Tus cambios sin guardar se conservan al actualizar.':''}`:'No se pudo leer el modelo.';
  return <div className="warning ux-sheet-notice ux-stale-banner" role="status" aria-label={title}>
    <span><strong>{title}</strong> · {detail}</span>
    <span className="ux-stale-actions">
      {keep&&onDiscard&&<button type="button" className="quiet" disabled={busy} onClick={onDiscard}>Descartar y actualizar</button>}
      <button type="button" className="primary" disabled={busy} onClick={onReanalyze}>{keep?'Actualizar y conservar cambios':stale?'Actualizar desde el modelo':'Analizar'}</button>
    </span>
  </div>;
}
