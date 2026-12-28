import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';
import type {Furniture,Project} from '../../lib/model';
import type {View} from '../../lib/scene';
import type {TextureImages} from '../../lib/textures';
import {A4FitError,a4ViewScene,createOfflinePdfPages,decode64,edgesToReview,exportTableTsv,metricFont,previewFileName,referenceCoverage,sheetNumber,type A4Page,type Metrics,type OrderReferences} from './pdf';
import type {A4HardwareSource} from './a4Hardware';
import {fixPlace,type FixPlace} from './a4Fix';
import regularFont from '../assets/DejaVuSans.ttf';
import monoFont from '../assets/DejaVuSansMono.ttf';
import logo from '../assets/santo-carpintero.png?inline';
import './tokens.css';
import './a4SheetPreview.css';

type Composed={project:Project;references?:OrderReferences;pending?:readonly string[];hardware?:A4HardwareSource;attempt:number;error?:unknown};
/** `list`: the printed pages in order («1», «2a», «2b»…), as the exporter returned them. */
type Sheet={key:string;url:string;bytes:number;list:A4Page[];fileName:string};
const SIZE=new Intl.NumberFormat('es-AR',{maximumFractionDigits:1});
export function formatBytes(bytes:number){return bytes>=1024*1024?`${SIZE.format(bytes/1024/1024)} MB`:`${SIZE.format(Math.max(1,Math.round(bytes/1024)))} KB`;}
/** 0.8.51: the size only matters when the file is hard to send. */
const LARGE_PDF=10*1024*1024;
const BLOCKED_REASON='Esperá a que la hoja esté actualizada';
const count=(n:number,one:string,many:string)=>`${n} ${n===1?one:many}`;
let metrics:Metrics|undefined;
/**
 * The scene the editor viewer draws: the one page 1 of the PDF prints, composed with the same fonts (read once from
 * the bundled assets), defaults and order references, so the viewer never needs a «generate and check» round.
 */
export function a4ViewerScene(f:Furniture,view:View,references?:OrderReferences,pending?:readonly string[],hardware?:A4HardwareSource){
  metrics??={regular:metricFont(decode64(regularFont)),mono:metricFont(decode64(monoFont))};
  return a4ViewScene(f,view,metrics,references,pending,hardware);
}
/** Controls of Planos A4 that fix each problem (a4Fix says which one); those of Muebles are opened by the editor. */
const PLANOS_CONTROLS:Partial<Record<FixPlace['place'],string>>={
  observations:'[data-fix-target="legend"]',views:'[data-fix-target="scale"] [aria-checked="true"]',zoom:'[data-fix-target="zoom"]',
  ids:'.view-adjustments input[aria-label="Mostrar IDs en el dibujo"]',hidden:'.guide-visibility button',
};
/** Focus the control that fixes the sheet; returns the notice when it cannot be reached.
 *  `reveal` (0.8.45) shows the editor tab that holds a control rendered but hidden. */
function focusFix(place:FixPlace['place'],reveal?:()=>void):string|undefined{
  const target=document.querySelector<HTMLElement>(PLANOS_CONTROLS[place]||'#sin-control');
  if(!target)return 'El control para corregirlo no está en esta pantalla.';
  if(reveal&&target.closest('[hidden]'))reveal();
  const folded=target.closest('details');if(folded)folded.open=true;
  target.scrollIntoView?.({block:'center'});target.focus();
  if(document.activeElement===target)return undefined;
  return target.matches(':disabled')||target.closest('[aria-disabled="true"]')?'El control para corregirlo está bloqueado: aplicá o cancelá los cambios de visibilidad interior y volvé a intentar.':'No se pudo llevar el foco al control para corregirlo.';
}
/** Clipboard of SketchUp's CEF may refuse the async API: fall back to a hidden textarea. */
async function copyText(value:string){
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(value);return;}}catch{/* fall back below */}
  const area=document.createElement('textarea');area.value=value;area.setAttribute('readonly','');area.setAttribute('aria-hidden','true');
  Object.assign(area.style,{position:'fixed',left:'-9999px',top:'0',opacity:'0'});document.body.appendChild(area);area.select();
  const ok=document.execCommand('copy');area.remove();if(!ok)throw new Error('copy refused');
}
function FitProblem({error,onRetry,onFix,stale}:{error:unknown;onRetry:()=>void;onFix?:()=>void;stale:boolean}){
  const fit=error instanceof A4FitError?error:undefined,message=error instanceof Error?error.message:String(error);
  // For a problem of the drawing the reason already says what to change; the generic action only repeated it next to the button.
  const action=fit?.kind==='view'&&onFix?undefined:fit?.action;
  return <div className="a4-preview-blocked" role="alert" data-fit-kind={fit?.kind}>
    <strong>{fit?.furniture?`No entra en la hoja: ${fit.furniture}`:'La hoja necesita un ajuste'}</strong>
    <p className="a4-fit-reason">{fit?fit.reason:message}</p>
    {fit?.detail&&<p className="a4-fit-detail">{fit.detail}</p>}
    {action&&<p className="a4-fit-action"><span>Qué hacer:</span> {action}</p>}
    <p className="a4-fit-note">No se recortó información ni se agregaron hojas.{stale?' Se muestra la última versión que entraba.':''}</p>
    <div className="a4-fit-buttons">{onFix&&<button type="button" className="a4-fit-fix" onClick={onFix}>Ir a corregir</button>}<button type="button" onClick={onRetry}>Reintentar</button></div>
  </div>;
}
/** Render the actual export bytes: never a second approximation of the printed sheet. */
/** `pending`: piece ids included in the order whose rows are still under review (printed «pendiente en Maderera»). */
/** `hardware` (FUN-07): lo elegido por pieza y las fichas para el bloque «Herrajes»; sin él, salen por el nombre. */
/** 0.8.45 (UX-13): the controls that fix the sheet live in another tab. `onReveal` shows them (synchronously) before
 *  «Ir a corregir» focuses one; `onProblem` tells the editor the last composed sheet does not fit, to flag that tab. */
/** 0.8.50: `onFixElsewhere` opens what is not a control of Planos A4 (a note, Muebles); without it that problem has no
 *  button. `reading` (0.8.58): the order of Largo and Ancho is still being read; the sheet shows, but it is not given out yet. `orderFailed`: placa y cantos were asked for and could not be read. `guideCount`: furniture in the exported PDF. */
export default function A4SheetPreview({project,textures,references,pending,hardware,disabled=false,reading=false,pendingReason,activeFurnitureId,onActivate,onReveal,onProblem,onFixElsewhere,orderFailed=false,guideCount=project.furniture.length}:{project:Project;textures?:TextureImages;references?:OrderReferences;pending?:readonly string[];hardware?:A4HardwareSource;disabled?:boolean;reading?:boolean;pendingReason?:string;activeFurnitureId?:string;onActivate?:(furnitureId:string)=>void;onReveal?:()=>void;onProblem?:(problem:boolean)=>void;onFixElsewhere?:(place:FixPlace,furnitureId:string)=>void;orderFailed?:boolean;guideCount?:number}){
  const [composed,setComposed]=useState<Composed>(),[sheet,setSheet]=useState<Sheet>(),[attempt,setAttempt]=useState(0),[page,setPage]=useState(0),[synced,setSynced]=useState<string>(),[note,setNote]=useState<{text:string;live:string}>(),[pendingFix,setPendingFix]=useState<{id:string;place:FixPlace}>();
  const blockedId=useId(),copyButton=useRef<HTMLButtonElement>(null);
  // A sheet of another project or set of furniture is never shown as "the previous version"; dropping it releases its URL.
  const key=[project.id,...project.furniture.map(f=>f.id)].join('\n');
  if(sheet&&sheet.key!==key){setSheet(undefined);setPage(0);}
  // Follow the active furniture only when it changes, not on every edit of the project (which would reset the browsed sheet).
  // A furniture with hoja 2 has several pages: it opens on its first one.
  const firstPage=(id:string)=>sheet?sheet.list.findIndex(p=>p.furnitureId===id):project.furniture.findIndex(f=>f.id===id);
  if(activeFurnitureId!==synced){setSynced(activeFurnitureId);const index=activeFurnitureId?firstPage(activeFurnitureId):-1;if(index>=0)setPage(index);}
  useEffect(()=>{
    if(disabled)return;
    let cancelled=false;
    const timer=setTimeout(()=>{
      void createOfflinePdfPages(project,decode64(regularFont),decode64(monoFont),decode64(logo),references,{pending,textures,hardware}).then(({bytes,pages:list})=>{
        if(cancelled)return;
        const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}));
        setSheet({key:[project.id,...project.furniture.map(f=>f.id)].join('\n'),url,bytes:bytes.length,list,fileName:previewFileName(project)});
        setComposed({project,references,pending,hardware,attempt});
      }).catch((error:unknown)=>{if(!cancelled)setComposed({project,references,pending,hardware,attempt,error});});
    },200);
    return()=>{cancelled=true;clearTimeout(timer);};
  },[project,textures,references,pending,hardware,disabled,attempt]);
  // The previous sheet stays on screen until its replacement exists; only then is its URL released.
  useEffect(()=>{const url=sheet?.url;return()=>{if(url)URL.revokeObjectURL(url);};},[sheet?.url]);
  const current=composed?.project===project&&composed?.references===references&&composed?.pending===pending&&composed?.hardware===hardware&&composed?.attempt===attempt?composed:undefined;
  const fresh=!!current&&!current.error&&!reading,pages=sheet?.list.length||project.furniture.length,shown=Math.min(page,Math.max(0,pages-1));
  const go=(next:number)=>setPage(Math.max(0,Math.min(pages-1,next)));
  function keys(event:KeyboardEvent<HTMLElement>){
    if(pages<2||(event.target as HTMLElement).closest('textarea,input'))return;
    const back=event.key==='PageUp'||(event.altKey&&event.key==='ArrowLeft'),forward=event.key==='PageDown'||(event.altKey&&event.key==='ArrowRight');
    if(back||forward){event.preventDefault();go(shown+(back?-1:1));}
  }
  // The editor previews one furniture; the exported PDF has them all. The strip says it once (0.8.51); the short links
  // keep the whole meaning in their accessible names.
  const alone=project.furniture.length===1&&guideCount>1,openLabel=alone?'Abrir solo este mueble':'Abrir PDF',saveLabel=alone?'Descargar solo este mueble':'Descargar vista previa';
  const coverage=referenceCoverage(project,references,pending||[]),waiting=references?coverage.pending:0,missing=coverage.total-coverage.covered-waiting,doubts=edgesToReview(project,references);
  const status=disabled?pendingReason||'Aplicá o cancelá los cambios de visibilidad para preparar la hoja completa.':!current||(reading&&current.error===undefined)?(sheet?'Actualizando…':'Componiendo la hoja con piezas, cotas y anotaciones…'):current.error!==undefined?'La hoja no se actualizó':sheet?'Hoja lista':'';
  // One live region: an action's notice is announced in place of the state and gives way when the state changes.
  const setNotice=(text:string)=>setNote({text,live:status}),live=note&&note.live===status?note.text:status,acting=live!==status;
  async function copy(){
    try{const table=exportTableTsv(project,references,pending);await copyText(table.text);setNotice(`Tabla copiada: ${count(table.rows,'fila','filas')} de ${count(table.furniture,'mueble','muebles')}. Pegala en Excel o Google Sheets.`);}
    catch(error){setNotice(error instanceof A4FitError?`No se copió la tabla. ${error.message}`:'No se pudo copiar la tabla. Probá de nuevo o descargá la vista previa.');}
    copyButton.current?.focus();
  }
  const fit=current?.error instanceof A4FitError?current.error:undefined;
  const failing=fit?project.furniture.findIndex(f=>fit.furnitureId?f.id===fit.furnitureId:!!fit.furniture&&f.name===fit.furniture):-1;
  const place=fit&&fixPlace(fit,project),reachable=!!place&&(place.place in PLANOS_CONTROLS||!!onFixElsewhere);
  function goTo(place:FixPlace,id:string){if(place.place in PLANOS_CONTROLS)return focusFix(place.place,onReveal);onFixElsewhere?.(place,id);return undefined;}
  // Open the sheet of the furniture that fails, make it the active one in the editor and only then focus its control.
  function fix(){
    if(!place||failing<0)return;
    const id=project.furniture[failing].id,target=firstPage(id);
    const paged=target>=0&&sheet?.list[shown]?.furnitureId!==id&&pages>1;
    if(paged)go(target);
    const active=activeFurnitureId??(project.furniture.length===1?project.furniture[0].id:undefined);
    const shownText=paged?`Mostrando la hoja ${sheet?.list[target]?.label??failing+1} · ${project.furniture[failing].name}.`:'';
    if(id===active){const problem=goTo(place,id);if(problem||paged)setNotice([shownText,problem].filter(Boolean).join(' '));return;}
    if(onActivate){setPendingFix({id,place});onActivate(id);if(paged)setNotice(shownText);return;}
    setNotice(`${shownText} Abrí «${project.furniture[failing].name}» en el editor para corregirlo.`.trim());
  }
  const problem=!disabled&&composed?.error!==undefined;
  useEffect(()=>{onProblem?.(problem);},[problem,onProblem]);
  useEffect(()=>()=>onProblem?.(false),[onProblem]);
  const goToNow=useRef(goTo);goToNow.current=goTo;
  useEffect(()=>{
    if(!pendingFix||activeFurnitureId!==pendingFix.id)return;
    const frame=requestAnimationFrame(()=>{setPendingFix(undefined);const problem=goToNow.current(pendingFix.place,pendingFix.id);if(problem)setNote({text:problem,live:status});});
    return()=>cancelAnimationFrame(frame);
  },[pendingFix,activeFurnitureId,status]);
  return <section className="a4-sheet-preview" aria-label="Vista previa del PDF A4" aria-keyshortcuts={pages>1?'PageUp PageDown Alt+ArrowLeft Alt+ArrowRight':undefined} onKeyDown={keys}>
    <header>
      <h2 className="sr-only">Hoja A4 para imprimir</h2>
      <div className="a4-sheet-meta">
        <p className="a4-live-status" role="status" aria-live="polite" data-note={acting||undefined}>{live}</p>
        {!disabled&&sheet&&sheet.bytes>=LARGE_PDF&&<small className="a4-sheet-size" data-testid="a4-sheet-size">{formatBytes(sheet.bytes)}</small>}
        {alone&&<p className="a4-sheet-scope">Solo este mueble. «Exportar PDF A4» junta los {guideCount} muebles.</p>}
        <div className="a4-order-state" data-order={references?(missing||waiting||doubts?'partial':'complete'):orderFailed?'partial':'none'}>{references||orderFailed?<p className="a4-order-pill"><span aria-hidden="true">{references&&!doubts?'✓':'!'}</span> {references?`Con placa y cantos de Maderera · ${coverage.covered} de ${count(coverage.total,'pieza','piezas')}${waiting?` · ${waiting} ${waiting===1?'pendiente':'pendientes'} en Maderera`:''}${doubts?` · ${doubts} ${doubts===1?'canto':'cantos'} para revisar`:''}`:'Placa y cantos: sin leer'}</p>:<p className="a4-order-off">Placa y cantos: no se imprimen. Se activan en Opciones.</p>}{references&&missing>0&&<p className="a4-order-missing">{missing===1?'1 pieza fuera de Maderera se imprime sin material.':`${missing} piezas fuera de Maderera se imprimen sin material.`}</p>}{doubts>0&&<p className="a4-order-missing">Salen con «?»: sin vincular o sin leer. Miralos en Piezas.</p>}</div>
      </div>
      {!disabled&&pages>1&&sheet&&<div className="a4-sheet-pager" role="group" aria-label="Hojas" title="Cambiar de hoja: RePág / AvPág o Alt + ← / →">
        <button type="button" disabled={shown===0} aria-keyshortcuts="PageUp Alt+ArrowLeft" onClick={()=>go(shown-1)}><span aria-hidden="true">‹</span> Anterior</button>
        <select aria-label="Hoja visible" value={shown} onChange={e=>go(Number(e.target.value))}>{sheet.list.map((p,i)=><option key={`${p.furnitureId}#${p.label}`} value={i}>{sheetNumber(p.label,i+1,sheet.list.length)}{project.furniture.length>1?` · ${p.name}`:''}</option>)}</select>
        <button type="button" disabled={shown>=pages-1} aria-keyshortcuts="PageDown Alt+ArrowRight" onClick={()=>go(shown+1)}>Siguiente <span aria-hidden="true">›</span></button>
      </div>}
      <nav aria-label="Acciones de vista previa">{!disabled&&sheet&&(fresh?<><a href={sheet.url} target="_blank" rel="noreferrer" aria-label={openLabel} title="PDF real del exportador. Si la vista previa no se ve en SketchUp, abrilo acá.">Abrir</a><a href={sheet.url} download={sheet.fileName} aria-label={saveLabel} title={sheet.fileName}>Descargar</a></>:<><a role="link" tabIndex={0} className="a4-link-disabled" aria-disabled="true" aria-label={openLabel} aria-describedby={blockedId} title={BLOCKED_REASON}>Abrir</a><a role="link" tabIndex={0} className="a4-link-disabled" aria-disabled="true" aria-label={saveLabel} aria-describedby={blockedId} title={BLOCKED_REASON}>Descargar</a><span id={blockedId} className="sr-only">{BLOCKED_REASON}</span></>)}
        <button ref={copyButton} type="button" className="a4-copy-table" disabled={!project.furniture.length||reading} title="Copia el listado de piezas separado por tabulaciones" onClick={()=>void copy()}>Copiar tabla</button></nav>
      {!disabled&&sheet&&(notices=>!!notices?.length&&<small className="a4-sheet-notice" data-testid="a4-sheet-notice">{notices.join(' ')}</small>)(sheet.list[shown]?.notices)}
      {!disabled&&sheet&&(advice=>advice&&<small className="a4-sheet-notice" data-testid="a4-sheet-fit">{advice.lead??'El listado sigue en la hoja 2.'} {advice.detail} Para que entre en una sola hoja: {advice.action}</small>)(sheet.list.find(p=>p.fit&&p.furnitureId===sheet.list[shown]?.furnitureId)?.fit)}
    </header>
    {!disabled&&<>
      {current?.error!==undefined&&<FitProblem error={current.error} stale={!!sheet} onRetry={()=>setAttempt(n=>n+1)} onFix={reachable?fix:undefined}/>}
      {sheet&&<>
        <div className={`a4-sheet-frame${fresh?'':' is-stale'}`}>{(!current||reading)&&<span className="a4-stale-badge" aria-hidden="true">Actualizando…</span>}<iframe key={`${sheet.url}#${shown}`} title="PDF A4 generado" src={`${sheet.url}#page=${shown+1}&view=FitH&toolbar=0`} data-pdf-bytes={sheet.bytes} data-stale={fresh?undefined:'true'}/></div>
      </>}
    </>}
  </section>;
}
