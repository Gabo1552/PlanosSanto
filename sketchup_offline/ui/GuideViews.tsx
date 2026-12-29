import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import type {Furniture} from '../../lib/model';
import {camerasAwayFromFront,frontPieceIds,guideCamera,interiorCovered,interiorHidden,markedFront,type View} from '../../lib/scene';
import HelpPopover from './HelpPopover';
import {DEFAULT_GUIDE,rememberFoldTable} from './guide';
import './tokens.css';
import './guideViews.css';

export function ensureGuide(f:Furniture):Furniture {
  if(f.presentation?.guide)return f;
  return {...f,presentation:{...f.presentation,guide:{...DEFAULT_GUIDE,hiddenPieceIds:[]}}};
}
type Mode=NonNullable<NonNullable<Furniture['presentation']>['guide']>['mode'];
const MODES:{value:Mode;label:string}[]=[{value:'interior',label:'Interior'},{value:'exterior',label:'Exterior'},{value:'both',label:'Exterior + interior'}];
/** The view the drawing shows. With one view, that one; hiding pieces always works on the interior. */
export function shownView(f:Furniture|undefined,last:View,editing:boolean):View{
  const mode=f?.presentation?.guide?.mode;
  return mode==='interior'||(mode==='exterior'&&editing)?'back':mode==='exterior'?'front':last;
}
/**
 * 0.8.47: the only selector of views. What is chosen is what the drawing shows and what the A4 prints. With both views
 * printed the drawing shows one at a time: the button next to it turns to the other.
 */
export function ViewModeSwitch({furniture:f,view,disabled,onChange,onView}:{furniture:Furniture;view:View;disabled:boolean;onChange:(f:Furniture)=>void;onView:(view:View)=>void}){
  const guide=ensureGuide(f).presentation!.guide!,radios=useRef<(HTMLButtonElement|null)[]>([]);
  function mode(next:Mode){
    if(next===guide.mode)return;
    const {modeChosen:_omit,...rest}=guide;void _omit;
    onChange({...f,presentation:{...f.presentation,guide:{...rest,mode:next,...(next==='both'?{modeChosen:true as const}:{})}}});onView(next==='interior'?'back':'front');
  }
  function modeKeys(event:KeyboardEvent<HTMLButtonElement>,index:number){
    const step=event.key==='ArrowRight'||event.key==='ArrowDown'?1:event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:0;
    const target=event.key==='Home'?0:event.key==='End'?MODES.length-1:step?(index+step+MODES.length)%MODES.length:-1;
    if(target<0)return;event.preventDefault();mode(MODES[target].value);radios.current[target]?.focus();
  }
  return <><div className="guide-view-count" role="radiogroup" data-fix-target="scale" aria-label="Vista del plano" aria-disabled={disabled||undefined}>{MODES.map((option,index)=>{const checked=guide.mode===option.value;return <button key={option.value} ref={node=>{radios.current[index]=node;}} type="button" role="radio" aria-checked={checked} tabIndex={checked?0:-1} disabled={disabled} onKeyDown={event=>modeKeys(event,index)} onClick={()=>mode(option.value)}>{option.label}</button>;})}</div>
    {guide.mode==='both'&&<button type="button" className="guide-turn-view" disabled={disabled} title="La hoja imprime las dos vistas; el visor muestra una por vez." onClick={()=>onView(view==='front'?'back':'front')}>{view==='front'?'Ver interior':'Ver exterior'}</button>}</>;
}
const plural=(n:number,one:string,many:string)=>`${n} ${n===1?one:many}`;
/** Draft versus applied hidden instances: what «Aplicar» would change in the sheet. */
export function visibilityDiff(applied:string[],draft:string[]){
  const added=draft.filter(id=>!applied.includes(id)),removed=applied.filter(id=>!draft.includes(id));
  return {added,removed,count:added.length+removed.length};
}
/**
 * 0.8.45 (UX-13): the observations are text printed on the sheet, so they live with the notes («Indicaciones»), next to
 * the sheet preview, not in «Ajustar vistas». Same field, same limit, same «Ir a corregir» target (`legend`).
 */
export function GuideObservations({furniture:f,disabled,onChange}:{furniture:Furniture;disabled:boolean;onChange:(f:Furniture)=>void}){
  const guide=ensureGuide(f).presentation!.guide!;
  function update(observations:string){onChange({...f,presentation:{...f.presentation,guide:{...guide,observations}}});}
  return <label className="guide-observations">Observaciones de armado<textarea data-fix-target="legend" aria-label="Observaciones de armado" value={guide.observations} disabled={disabled} maxLength={2000} rows={2} placeholder="Indicaciones generales que se imprimirán en la guía" onChange={e=>update(e.target.value)}/>{guide.observations.length>=1800&&<small>{guide.observations.length}/2000</small>}</label>;
}
export default function GuideViews({furniture:f,modelGuid,view,selectedId,draftHidden,disabled,onChange,onSelect,onView,onDraft,onApply,onCancel,onHideMode,hideMode=false,onMarkFront}:{
  furniture:Furniture;modelGuid?:string;view:View;selectedId?:string;draftHidden:string[]|null;disabled:boolean;
  onChange:(f:Furniture)=>void;onSelect:(id:string)=>void;onView:(view:View)=>void;
  onDraft:(ids:string[])=>void;onApply:()=>void;onCancel:()=>void;onHideMode?:()=>void;hideMode?:boolean;onMarkFront?:()=>void;
}){
  // The interior looks from the front: a guide that never chose hides doors and drawer fronts by itself (applied).
  const guided=ensureGuide(f),guide=guided.presentation!.guide!,applied=interiorHidden(guided),front=frontPieceIds(guided),covered=interiorCovered(guided),away=camerasAwayFromFront(guided);
  // An empty draft means the same as an empty stored list: doors and fronts hidden by themselves. So the last of them
  // cannot be restored alone (an interior with the doors on is the exterior: choose «Exterior» instead).
  const hidden=draftHidden===null?applied:draftHidden.length?draftHidden:front,editing=draftHidden!==null,locked=(id:string)=>hidden.length===1&&hidden[0]===id&&front.includes(id);
  const [query,setQuery]=useState(''),[wasEditing,setWasEditing]=useState(editing),list=useRef<HTMLDivElement>(null);
  // The parent can close the edit (apply, cancel, another furniture): the next edit starts unfiltered.
  if(wasEditing!==editing){setWasEditing(editing);if(!editing)setQuery('');}
  const diff=visibilityDiff(applied,hidden),needle=query.trim().toLocaleLowerCase('es');
  const matches=needle?f.pieces.filter(p=>[p.code,p.name,p.id].some(v=>v?.toLocaleLowerCase('es').includes(needle))):f.pieces;
  // 0.8.63: la ruta de la instancia solo distingue dos filas que dicen lo mismo; en las demás era ruido.
  const rowText=(p:Furniture['pieces'][number])=>`${p.code}\n${p.name}`,rowCount=new Map<string,number>();
  for(const p of f.pieces)rowCount.set(rowText(p),(rowCount.get(rowText(p))||0)+1);
  const twins=new Set(f.pieces.filter(p=>rowCount.get(rowText(p))!>1).map(p=>p.id));
  function update(change:Partial<typeof guide>){onChange({...f,presentation:{...f.presentation,guide:{...guide,...change}}});}
  function toggle(id:string){onView('back');onDraft(hidden.includes(id)?hidden.filter(x=>x!==id):[...hidden,id]);}
  function apply(){setQuery('');onApply();}
  function cancel(){setQuery('');onCancel();}
  function keys(event:KeyboardEvent<HTMLElement>){
    if(!editing||disabled||event.defaultPrevented||(event.target as HTMLElement).closest('textarea'))return;
    if(event.key==='Escape'){event.preventDefault();if((event.target as HTMLElement).matches('input[type=search]')&&query){setQuery('');return;}cancel();}
    else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();if(diff.count)apply();}
  }
  // Selecting a piece in the viewer brings its row into view inside the scrolling list.
  useEffect(()=>{if(!editing||!selectedId||!list.current)return;const row=[...list.current.querySelectorAll<HTMLElement>('[data-piece-path]')].find(node=>node.dataset.piecePath===selectedId);row?.scrollIntoView?.({block:'nearest'});},[editing,selectedId]);
  const pending=diff.count?`Sin aplicar: ${[diff.added.length&&plural(diff.added.length,'nueva oculta','nuevas ocultas'),diff.removed.length&&plural(diff.removed.length,'se restaura','se restauran')].filter(Boolean).join(' · ')}`:'Sin cambios respecto de lo aplicado';
  return <section data-testid="a4-view-editor" className="guide-views" aria-label="Configuración de vistas A4" onKeyDown={keys} aria-keyshortcuts={editing?'Escape Control+Enter':undefined}>
    <div className="section-heading"><h2>Frente y piezas ocultas</h2><HelpPopover title="Exterior e interior"><p>Las dos vistas miran el frente que marcaste en Muebles, tocando el frente o el fondo (o el propuesto, si no lo marcaste), como lo ve quien arma. Interior muestra ese mismo frente sin puertas ni frentes de cajón, así cada pieza queda del mismo lado en los dos dibujos; podés quitar otras piezas solo de esta representación para ver las uniones. No cambia la visibilidad ni la geometría de SketchUp.</p><p>El listado y las cantidades siempre conservan todas las piezas. Dos instancias iguales se pueden ocultar por separado.</p><p>Girá y ajustá el zoom en el visor. La cámara es ortográfica y se guarda en la guía; el modelo de SketchUp permanece intacto.</p></HelpPopover></div>
    {markedFront(f)?<p className="hint guide-front">Exterior e interior miran el frente marcado en Muebles; el interior, sin puertas ni frentes.</p>:<p className="warning guide-front" role="status">Frente sin marcar: las vistas miran el frente propuesto.{onMarkFront&&<> <button type="button" className="link-button" onClick={onMarkFront}>Marcar el frente en Muebles</button></>}</p>}
    {away.length>0&&<p className="warning guide-away" role="status">{away.length>1?'Las vistas guardadas no miran':`La vista ${away[0]==='front'?'exterior':'interior'} guardada no mira`} el frente del mueble (se giró antes o a propósito). <button type="button" className="link-button" disabled={disabled||editing} onClick={()=>onChange({...f,presentation:{...f.presentation,cameras:guide.sharedCamera?undefined:{...f.presentation?.cameras,...Object.fromEntries(away.map(v=>[v,undefined]))}}})}>Mirar desde el frente</button></p>}
    {covered.length>0&&<p className="warning guide-covered" role="status">El interior mira desde el frente y las puertas o frentes de cajón tapan el armado. <button type="button" className="link-button" disabled={disabled||editing} onClick={()=>update({hiddenPieceIds:[...guide.hiddenPieceIds,...covered.filter(id=>!guide.hiddenPieceIds.includes(id))]})}>Ocultar puertas y frentes ({covered.length})</button></p>}
    <div className="guide-hide-shortcut"><button disabled={disabled||editing} onClick={()=>{const key=guide.sharedCamera||view==='front'?'front':'back';onChange({...f,zoom:1,presentation:{...f.presentation,cameras:{...f.presentation?.cameras,[key]:undefined,...(guide.sharedCamera?{back:undefined}:{})}}});}}>Restablecer vista</button>{onHideMode&&<button disabled={disabled} aria-pressed={hideMode} title="Solo cambia la guía interior; todas las piezas siguen en el listado." onClick={()=>{onView('back');if(!editing)onDraft([...applied]);onHideMode?.();}}>Ocultar pieza en el dibujo</button>}</div>
    {hidden.length>0&&<div className="guide-hidden-chips" role="group" aria-label="Piezas ocultas en interior">{hidden.map(id=>{const piece=f.pieces.find(p=>p.id===id);return <button key={id} disabled={disabled||locked(id)} title={locked(id)?'El interior necesita ocultar las puertas o frentes; para verlos usá la vista Exterior.':`Restaurar instancia ${id}`} aria-label={`Mostrar ${piece?.code||id} · ${piece?.name||'Pieza'} (${id})`} onClick={()=>toggle(id)}>{piece?.code||id} · {piece?.name||'Pieza'} <span aria-hidden="true">×</span></button>;})}{!front.length?<button disabled={disabled} onClick={()=>{onView('back');onDraft([]);}}>Mostrar todas</button>:hidden.length===front.length&&front.every(id=>hidden.includes(id))?<small className="guide-auto">Puertas y frentes ocultos solos.</small>:<button disabled={disabled} title="El interior vuelve a ocultar solo las puertas y los frentes de cajón." onClick={()=>{onView('back');onDraft([]);}}>Ocultar solo puertas y frentes</button>}</div>}
    {guide.mode==='both'&&<div className="guide-view-options"><label className="guide-shared"><input type="checkbox" checked={guide.sharedCamera} disabled={disabled||editing} onChange={e=>{const sharedCamera=e.target.checked;onChange({...f,presentation:{...f.presentation,cameras:sharedCamera?f.presentation?.cameras:{...f.presentation?.cameras,back:guideCamera(f,'back')},guide:{...guide,sharedCamera}}});}}/> Compartir orientación entre exterior e interior</label></div>}
    <div className="guide-fold"><label><input type="checkbox" data-fix-target="table" checked={!!guide.foldTable} disabled={disabled||editing} onChange={e=>{rememberFoldTable(modelGuid,f.id,e.target.checked);update({foldTable:e.target.checked});}}/> Agrupar por medidas en el listado A4</label><HelpPopover inline title="Agrupar por medidas"><p>Junta en una fila del listado las piezas con las mismas medidas, el mismo material, la misma placa y cantos de Maderera y el mismo nombre. La fila muestra el primer código y aclara «también P07, P11».</p><p>No cambia códigos, geometría ni el dibujo: cada pieza conserva su código en las vistas. La opción se recuerda en este equipo para este modelo.</p><p>Si el listado no entra en la hoja, se agrega sola la hoja 2 con el listado completo (1b, 1c…), agrupado por placa. Nunca se recorta información.</p></HelpPopover></div>
    <details className="guide-visibility" open={editing||undefined}><summary>Piezas visibles en la vista interior · {plural(hidden.length,'oculta','ocultas')}</summary>
      {!editing?<button disabled={disabled} onClick={()=>{onView('back');onDraft([...applied]);}}>Editar visibilidad interior</button>:<>
        <div data-testid="a4-view-stage" className={`guide-preview-status${diff.count?'':' is-clean'}`} role="status">{pending} · {plural(hidden.length,'pieza oculta','piezas ocultas')} en total.</div>
        <div className="guide-visibility-actions"><button className="primary" disabled={disabled||!diff.count} aria-keyshortcuts="Control+Enter" title={diff.count?'Ctrl+Enter':'No hay cambios para aplicar'} onClick={apply}>Aplicar visibilidad interior</button><button disabled={disabled} aria-keyshortcuts="Escape" title="Esc" onClick={cancel}>Cancelar vista previa{diff.count>0&&<span className="guide-discard"> (descarta {plural(diff.count,'cambio','cambios')})</span>}</button><button disabled={disabled||!selectedId||hidden.includes(selectedId)} onClick={()=>{if(selectedId)onDraft([...hidden,selectedId]);onView('back');}}>Ocultar pieza seleccionada</button></div>
        <div className="guide-piece-search"><input type="search" aria-label="Buscar pieza (código o nombre)" placeholder="Buscar pieza (código o nombre)" value={query} disabled={disabled} onChange={e=>setQuery(e.target.value)}/><small aria-live="polite">{needle?`${matches.length} de ${f.pieces.length}`:`${f.pieces.length} piezas`}</small></div>
        <div ref={list} className="guide-physical-pieces" role="group" aria-label="Visibilidad por instancia">{matches.map(p=>{const change=diff.added.includes(p.id)?'nueva oculta':diff.removed.includes(p.id)?'se restaura':undefined;return <div key={p.id} data-piece-path={p.id} data-pending={change} className={selectedId===p.id?'selected':''}><button disabled={disabled} title={`Seleccionar instancia ${p.id}`} aria-label={`${p.code} ${p.name} ${p.id}`} aria-pressed={selectedId===p.id} onClick={()=>onSelect(p.id)}><strong>{p.code}</strong> {p.name}{twins.has(p.id)&&<> <small>{p.id}</small></>}</button>{change&&<span className="guide-pending-tag">{change}</span>}<label><input disabled={disabled||locked(p.id)} title={locked(p.id)?'El interior necesita ocultar las puertas o frentes; para verlos usá la vista Exterior.':undefined} aria-label={`Visible en interior ${p.id}`} type="checkbox" checked={!hidden.includes(p.id)} onChange={()=>toggle(p.id)}/> Visible</label></div>;})}
          {!matches.length&&<p className="guide-piece-empty" role="status">Ninguna pieza coincide con «{query.trim()}».</p>}</div>
      </>}
    </details>
  </section>;
}
