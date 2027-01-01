import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {layoutBox,layoutViewport} from '../../lib/cssZoom';
import {request} from './bridge';
import type {CutlistPiece} from './cutlistModel';
import {edgeOutline,OUTLINE_SIDES,SIDE_LABELS,type OutlineSide} from './edgeOutline';
import {allSides,edgeRequest,firstBand,toggleSide,type EdgeDraft,type EdgeStatus} from './edgeMenuModel';
import {useModal} from './useModal';
import {plural} from './workshopRules';

type Props={code:string;name:string;pieceId:string;dimensions:readonly number[];piece:CutlistPiece;anchor:HTMLElement;onClose:()=>void;onApplied:(message:string)=>void};
const cap=(text:string)=>text.charAt(0).toUpperCase()+text.slice(1);

/** 0.8.62 · Cantos de una pieza desde su fila en Muebles: se elige el canto y se tocan los lados. Recién «Aplicar» pinta en
 *  SketchUp, en todas las piezas iguales salvo que se tilde «Solo esta pieza». */
export default function EdgeMenu({code,name,pieceId,dimensions,piece,anchor,onClose,onApplied}:Props){
 const outline=edgeOutline(dimensions,piece),known=piece.edgeSides?.[pieceId]?.length===4;
 const [status,setStatus]=useState<EdgeStatus>(),[band,setBand]=useState(''),[draft,setDraft]=useState<EdgeDraft>({}),[only,setOnly]=useState(false),[applying,setApplying]=useState(false),[error,setError]=useState('');
 const card=useRef<HTMLElement>(null),select=useRef<HTMLSelectElement>(null),[place,setPlace]=useState({left:12,top:12});
 useModal(card,true,()=>{if(!applying)onClose();});
 useEffect(()=>{
  let mounted=true;
  request<EdgeStatus>('piece_edges',{pieceIds:[pieceId]}).then(result=>{if(!mounted)return;setStatus(result);setBand(firstBand(edgeOutline(dimensions,piece),result.items));}).catch(reason=>{if(mounted)setError(reason instanceof Error?reason.message:String(reason));});
  return()=>{mounted=false;};
 },[pieceId]); // eslint-disable-line react-hooks/exhaustive-deps -- mientras está abierto, la pieza no cambia
 useEffect(()=>{(status?select.current:card.current)?.focus({preventScroll:true});},[status]);
 useLayoutEffect(()=>{
  function put(){const box=card.current&&layoutBox(card.current);if(!box)return;const at=layoutBox(anchor),view=layoutViewport();
   const below=at.bottom+6,top=below+box.height>view.height-12?at.top-box.height-6:below;
   setPlace({left:Math.max(12,Math.min(at.left,view.width-box.width-12)),top:Math.max(12,Math.min(top,view.height-box.height-12))});}
  put();window.addEventListener('resize',put);return()=>window.removeEventListener('resize',put);
 },[anchor,status,error]);
 const items=status?.items||[],copies=status?.affectedPaths.length||1,nameOf=(id:string)=>items.find(item=>item.catalogId===id)?.name||'';
 const shown=(side:OutlineSide)=>{
  if(side in draft)return draft[side]?nameOf(draft[side]!):'Sin canto';
  const edge=outline.placed[side],state=outline.sides[side];
  return state==='none'?'Sin canto':state==='unknown'?'Sin leer':edge.name||edge.paintedNames?.join(' + ')||'Con canto';
 };
 const has=(side:OutlineSide)=>side in draft?!!draft[side]:outline.sides[side]==='edge';
 const changes=Object.keys(draft).length,alone=copies===1||only;
 async function apply(){
  const data=edgeRequest(piece,pieceId,outline,draft,only);if(!data)return;
  setApplying(true);setError('');
  try{
   const result=await request<{changed:boolean;affectedPaths:string[]}>('piece_edges_apply',data);
   onApplied(result.changed?`Cantos de ${code} cambiados en ${plural(result.affectedPaths.length,'pieza','piezas')}. Ctrl+Z en SketchUp lo deshace.`:'Esos lados ya tenían ese canto: no cambió nada.');
  }catch(reason){setError(reason instanceof Error?reason.message:String(reason));setApplying(false);}
 }
 const groups=[['Del proyecto',items.filter(item=>item.project)],['Biblioteca',items.filter(item=>!item.project)]] as const;
 return createPortal(<div className="edge-menu-backdrop" onPointerDown={event=>{if(event.target===event.currentTarget&&!applying)onClose();}}>
  <section ref={card} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="edge-menu-title" className="edge-menu" style={place} aria-busy={!status&&!error||applying}>
   <h2 id="edge-menu-title">Cantos de {code} · {name}</h2>
   {!known?<p role="alert" className="edge-menu-error">No se pudo leer qué cara es cada lado de esta pieza. Cambiá el canto con el pincel (Pintar › Canto).</p>:<>
    <label className="edge-menu-band">Canto<select ref={select} value={band} disabled={!status||applying} onChange={event=>setBand(event.target.value)}>
     {!status&&<option value="">Leyendo…</option>}
     {status&&groups.map(([label,list])=>list.length>0&&<optgroup key={label} label={label}>{list.map(item=><option key={item.catalogId} value={item.catalogId}>{item.name}</option>)}</optgroup>)}
     {status&&<option value="">Sin canto</option>}
    </select></label>
    {status&&!items.length&&<p className="edge-menu-hint">No hay cantos listos para usar en la biblioteca. Cargalos en Materiales.</p>}
    <p className="edge-menu-hint" id="edge-menu-how">Tocá los lados que {band?'lo llevan. Otro toque lo saca.':'van sin canto.'}</p>
    <div className="edge-menu-board" role="group" aria-label="Lados de la pieza" aria-describedby="edge-menu-how">
     {OUTLINE_SIDES.map(side=><button key={side} type="button" data-side={side} data-state={has(side)?'edge':side in draft?'none':outline.sides[side]} data-changed={side in draft||undefined} disabled={!status||applying} aria-pressed={has(side)} aria-label={`${cap(SIDE_LABELS[side])}: ${shown(side)}`} title={`${cap(SIDE_LABELS[side])}: ${shown(side)}`} onClick={()=>setDraft(previous=>toggleSide(previous,outline,side,band))}><span>{shown(side)}</span></button>)}
     <button type="button" className="edge-menu-all" disabled={!status||applying} onClick={()=>setDraft(previous=>allSides(previous,outline,band))}>{band?'Los 4 lados':'Sacar los 4'}</button>
    </div>
    {copies>1&&<label className="edge-menu-only"><input type="checkbox" checked={only} disabled={!status?.uniqueAvailable||applying} onChange={event=>setOnly(event.target.checked)}/>Solo esta pieza</label>}
   </>}
   {error&&<p role="alert" className="edge-menu-error">{error}</p>}
   <footer><p role="status">{applying?'Cambiando en SketchUp…':status&&known?alone?'Cambia solo esta pieza.':`Cambia en las ${copies} piezas iguales.`:''}</p>
    <div><button type="button" disabled={applying} onClick={onClose}>{known?'Cancelar':'Cerrar'}</button>{known&&<button type="button" className="primary" disabled={!changes||!status||applying} onClick={()=>void apply()}>Aplicar</button>}</div></footer>
  </section>
 </div>,document.body);
}
