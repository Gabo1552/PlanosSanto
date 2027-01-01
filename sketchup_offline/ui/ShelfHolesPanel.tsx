// 0.8.57: estantes regulables en Planos A4. Se elige un estante de la lista (0.8.58) o en el dibujo y se marca «Regulable». Va con la guía;
// nunca dibuja nada en el modelo ni cambia el TXT de la maderera.
// 0.9.3: las alturas salen del hueco (lib/shelfHoles) y se pueden cambiar de a una. El mismo panel va en Muebles, en la fila de la pieza
// elegida (`ids`: las de esa fila), sobre los mismos datos.
import {useEffect,useId,useMemo,useRef,useState,type JSX} from 'react';
import type {Furniture,ShelfHoles} from '../../lib/model';
import {formatMm} from './cutlistModel';
import {SHELF_HOLES_LIMITS,automaticEdge,heightsText,markShelves,setBayHeights,setShelfEdge,shelfCandidates,shelfPlan,withRule} from '../../lib/shelfHoles';
import HelpPopover from './HelpPopover';
import ShelfHeights from './ShelfHeights';
import {lastShelfHoles,rememberShelfHoles,shelfHoleValue,type ShelfHoleField} from './shelfHolesPrefs';
import './shelfHoles.css';

const FIELDS:Record<ShelfHoleField,{label:string;name:string;unit:string}>={
  up:{label:'Hacia arriba',name:'Agujeros hacia arriba',unit:''},down:{label:'Hacia abajo',name:'Agujeros hacia abajo',unit:''},
  stepMm:{label:'Cada',name:'Distancia entre alturas en mm',unit:'mm'},edgeMm:{label:'Del borde',name:'Distancia al frente y al fondo del estante en mm',unit:'mm'},
  diameterMm:{label:'Diámetro',name:'Diámetro del agujero en mm',unit:'mm'},depthMm:{label:'Profundidad',name:'Profundidad del agujero en mm',unit:'mm'},
};
const written=(value:number)=>String(value).replace('.',',');
const joined=(list:readonly string[])=>list.length>1?`${list.slice(0,-1).join(', ')} y ${list[list.length-1]}`:list[0]||'';
function Field({field,value,disabled,onCommit}:{field:ShelfHoleField;value:number;disabled:boolean;onCommit:(value:number)=>void}){
  const [text,setText]=useState(written(value)),{label,name,unit}=FIELDS[field],[min,max]=SHELF_HOLES_LIMITS[field],invalid=shelfHoleValue(field,text)===null,errorId=useId();
  // 0.9.4: la medida que tenía al entrar al campo y la última que mandó él. «500» pasa por 50 mientras se escribe: si termina en algo que no vale, vuelve la de antes. Enter la da por buena.
  const before=useRef(value),sent=useRef<number|null>(null);
  useEffect(()=>{if(sent.current!==value)setText(written(value));},[field,value]);
  const write=(typed:string)=>{setText(typed);const next=shelfHoleValue(field,typed)??before.current;if(next!==value){sent.current=next;onCommit(next);}};
  return <label className="shelf-holes-field"><span>{label}</span><span className="shelf-holes-input"><input type="text" inputMode="decimal" value={text} disabled={disabled} aria-label={name} aria-invalid={invalid||undefined} aria-describedby={invalid?errorId:undefined} title={`De ${min} a ${max}`}
    onFocus={()=>{before.current=value;}} onKeyDown={e=>{if(e.key==='Enter')before.current=value;}} onChange={e=>write(e.target.value)} onBlur={()=>{sent.current=null;setText(written(value));}}/>{unit&&<small>{unit}</small>}</span>{invalid&&<small id={errorId} className="shelf-holes-range">De {min} a {max}</small>}</label>;
}

export default function ShelfHolesPanel({furniture:f,selectedId,ids,codeOf,disabled,onChange,onSelect}:{furniture:Furniture;selectedId?:string;/** En Muebles: las piezas de la fila elegida. */ids?:readonly string[];codeOf:(id:string)=>string;disabled:boolean;
  onChange:(shelfHoles:ShelfHoles)=>void;onSelect:(id:string)=>void}){
  const titleId=useId(),{pieces,naming,referenceTransform}=f,inRow=!!ids;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- solo dependen de la geometría, el frente y los nombres
  const candidates=useMemo(()=>shelfCandidates(f),[pieces,naming,referenceTransform]);
  const holes=f.shelfHoles,marked=holes?.shelves||[],code=(id:string)=>codeOf(id)||pieces.find(p=>p.id===id)?.code||'';
  // Girar la vista o mover una cota no cambia los agujeros: no se vuelven a calcular.
  const plan=useMemo(()=>marked.length?shelfPlan(f,code):undefined,[pieces,naming,referenceTransform,f.shelfHoles,f.groupIdentical]);// eslint-disable-line react-hooks/exhaustive-deps
  const isMarked=(id:string)=>marked.some(s=>s.pieceId===id);
  // 0.8.58: todos, regulables o no, de abajo hacia arriba y con su altura: los estantes iguales llevan el mismo código.
  // Dos con el mismo código a la misma altura (uno en cada hueco) se distinguen por su distancia a la izquierda.
  const twin=(c:typeof candidates[number])=>candidates.some(o=>o!==c&&o.height===c.height&&code(o.piece.id)===code(c.piece.id));
  const listed=[...candidates.map(c=>({id:c.piece.id,height:c.height as number|undefined,left:twin(c)?c.left:undefined})),...marked.filter(s=>!candidates.some(c=>c.piece.id===s.pieceId)).map(s=>({id:s.pieceId,height:undefined,left:undefined}))].filter(s=>!ids||ids.includes(s.id));
  if(!listed.length)return null;
  const current=candidates.find(c=>c.piece.id===selectedId),own=marked.find(s=>s.pieceId===selectedId);
  const proposed=candidates.filter(c=>c.named&&!isMarked(c.piece.id)).map(c=>c.piece.id),fixed=candidates.filter(c=>!isMarked(c.piece.id)).map(c=>c.piece.id);
  const mark=(list:string[],adjustable:boolean)=>{if(!disabled)onChange(markShelves(f,list,adjustable,lastShelfHoles()));};
  // La fila de Muebles es de todos sus estantes iguales; en Planos se elige uno.
  const targets=ids?listed.map(s=>s.id):[selectedId!],count=targets.filter(isMarked).length;
  const set=(field:ShelfHoleField,value:number)=>{
    if(!holes)return;if(field==='diameterMm'||field==='depthMm')rememberShelfHoles({[field]:value});
    onChange(field==='up'||field==='down'?{...holes,shelves:marked.map(s=>s.pieceId===selectedId?{...s,[field]:value}:s)}:{...holes,[field]:value});
  };
  const field=(name:ShelfHoleField,value:number,onCommit=(next:number)=>set(name,next))=><Field key={name} field={name} value={value} disabled={disabled} onCommit={onCommit}/>;
  const bay=plan?.bays.find(b=>b.ids.includes(selectedId||'')),shown=plan?.drillings.flatMap(d=>d.shelves.filter(s=>s.pieceId===selectedId).map(s=>({...s,panelId:d.panelId})))||[];
  const issues=(plan?.issues||[]).filter(i=>!ids||ids.includes(i.pieceId)||bay?.ids.includes(i.pieceId)||shown.some(s=>s.panelId===i.pieceId)).map(i=>i.text);
  if(bay?.ends)issues.unshift(`Cada ${formatMm(holes!.stepMm)} mm no da entre 200 y 250 en las puntas: queda a ${formatMm(bay.ends.half)} (${formatMm(bay.ends.floor)} del piso y ${formatMm(bay.ends.ceiling)} del techo).`);
  // 0.8.63: los laterales con lo mismo van en un renglón: «P01 y P02: 5 alturas, de 286 a 414 cada 32».
  const byText=(text:(s:typeof shown[number])=>string)=>{const rows=new Map<string,string[]>();for(const s of shown){const key=text(s),list=rows.get(key)||[];if(!list.includes(code(s.panelId)))list.push(code(s.panelId));rows.set(key,list);}return [...rows].map(([text,list])=>({text,who:joined(list)}));};
  const chooser=(!inRow||listed.length>1)&&<ul className="shelf-holes-marked" aria-label={inRow?'Estantes de esta fila':'Estantes del mueble'}>{listed.map(({id,height,left})=>{const on=isMarked(id);return <li key={id}><button type="button" aria-pressed={id===selectedId} data-adjustable={on||undefined} onClick={()=>onSelect(id)}>{on&&<span aria-hidden="true">✓ </span>}{code(id)}{height!==undefined&&<small> a {formatMm(height)}{left!==undefined&&`, ${formatMm(left)} de la izq.`}</small>}{on&&<span className="sr-only"> regulable</span>}</button></li>;})}</ul>;
  const choice=<div className="shelf-holes-choice" role="group" aria-label={`Estante ${code(selectedId!)}`}>{([[false,'Fijo'],[true,'Regulable']] as const).map(([value,label])=>{const all=value?targets.length:0;return <button key={label} type="button" disabled={disabled} aria-pressed={count===all} onClick={()=>{if(count!==all)mark(targets,value);}}>{label}</button>;})}</div>;
  const more=(fields:JSX.Element)=>inRow?<details className="shelf-holes-more"><summary>Más medidas</summary>{fields}</details>:fields;
  const shared=(names:readonly ShelfHoleField[])=><fieldset className="shelf-holes-shared"><legend>Agujeros de todo el mueble</legend><div className="shelf-holes-fields">{names.map(name=>field(name,holes![name as 'stepMm']))}</div></fieldset>;

  function byRule(){
    if(!holes||!own)return null;
    // Lo que se ve es lo que imprime la hoja: las alturas de cada lateral y sus distancias al frente.
    const [left,right]=bay?bay.panels:[],first=shown.find(s=>s.panelId===left?.id),other=shown.find(s=>s.panelId===right?.id),same=!!first&&String(first.heights)===String(other?.heights);
    const hidden=bay&&first?bay.heights.filter(h=>!first.heights.some(v=>Math.abs(v+left!.lift-h)<.11)):[];
    const automatic=first&&automaticEdge(first.to-first.from),edge=own.edgeMm??automatic;
    // La distancia al borde es de los estantes de ese hueco que tenían la misma: comparten las columnas.
    const mates=[own.pieceId,...marked.filter(s=>s!==own&&bay?.ids.includes(s.pieceId)&&s.edgeMm===own.edgeMm&&String(plan?.drillings.flatMap(d=>d.shelves).find(o=>o.pieceId===s.pieceId)?.fronts)===String(first?.fronts)).map(s=>s.pieceId)];
    return <>
      {bay&&left&&right&&<div className="shelf-holes-heights"><p>Alturas desde el canto de abajo de {same&&code(left.id)!==code(right.id)?`${code(left.id)} y ${code(right.id)}`:code(left.id)}:</p>
        <ShelfHeights key={own.pieceId} heights={first?.heights||[]} range={[Math.max(0,bay.gap[0]-left.lift),bay.gap[1]-left.lift]} manual={bay.manual} disabled={disabled} onChange={list=>onChange(setBayHeights(holes,bay,list&&[...list.map(h=>h+left.lift),...hidden]))}/>
        {!same&&other&&<p>En {code(right.id)}: {other.regular?heightsText(other.heights,true,holes.stepMm):other.heights.map(formatMm).join(' · ')}</p>}
        {byText(s=>s.fronts.map(formatMm).join(' y ')).map(({text,who})=><p key={text}>{who}: columnas a {text} del frente.</p>)}
        {bay.manual&&<div className="shelf-holes-manual">{bay.stale&&<button type="button" disabled={disabled} onClick={()=>onChange(setBayHeights(holes,bay,bay.heights))}>Dejarlas así</button>}<button type="button" disabled={disabled} onClick={()=>onChange(setBayHeights(holes,bay))}>Volver a las automáticas</button></div>}</div>}
      {more(<>{edge!==undefined&&<div className="shelf-holes-fields">{field('edgeMm',edge,value=>onChange(setShelfEdge(holes,mates,value===automatic?undefined:value)))}
        {own.edgeMm!==undefined&&<button type="button" className="link-button shelf-holes-auto" disabled={disabled} onClick={()=>onChange(setShelfEdge(holes,mates))}>Automático ({automatic})</button>}</div>}
        {shared(['stepMm','diameterMm','depthMm'])}</>)}
    </>;
  }
  /** Una guía anterior a 0.9.3: se calcula y se imprime como siempre hasta que se pida la regla nueva. */
  function asBefore(){
    if(!holes||!own)return null;
    const missing=candidates.filter(c=>!isMarked(c.piece.id)||marked.some(s=>s.pieceId===c.piece.id&&(s.up!==own.up||s.down!==own.down)));
    /** Todos los estantes del mueble, con la cantidad de agujeros del elegido. */
    const applyToAll=()=>{const all=new Set([...marked.map(s=>s.pieceId),...candidates.map(c=>c.piece.id)]);onChange({...holes,shelves:[...all].map(pieceId=>({pieceId,up:own.up,down:own.down}))});};
    const lines=byText(s=>heightsText(s.heights,s.regular,holes.stepMm));
    return <>
      <p className="shelf-holes-proposal">Calculado como en versiones anteriores. <button type="button" disabled={disabled} onClick={()=>onChange(withRule(holes))}>Usar la regla nueva</button></p>
      {lines.length>0&&<div className="shelf-holes-heights"><p>Desde el canto de abajo de cada pieza:</p><ul aria-label="Alturas de los agujeros">{lines.map(({text,who})=><li key={text}>{who}: {text}</li>)}</ul></div>}
      {more(<><div className="shelf-holes-fields">{(['up','down'] as const).map(name=>field(name,own[name]!))}</div>{shared(['stepMm','edgeMm','diameterMm','depthMm'])}</>)}
      {!inRow&&missing.length>0&&candidates.length>1&&<button type="button" className="shelf-holes-all" disabled={disabled} onClick={applyToAll}>Usar en todos los estantes del mueble</button>}
    </>;
  }
  const detail=own&&holes&&(holes.rule?byRule():asBefore());
  const notices=<div role="status">{issues.length>0&&<ul className="shelf-holes-issues" aria-label="Avisos de los agujeros">{issues.map(text=><li key={text}>{text}</li>)}</ul>}</div>;
  // Dentro de la fila: tocar el control no vuelve a elegir la pieza.
  if(inRow)return <div className="shelf-holes is-row" onClick={event=>event.stopPropagation()}>{choice}{count>0&&count<targets.length&&<small>{count} de {targets.length} regulables</small>}{chooser}{detail}{own&&notices}</div>;
  return <section className="shelf-holes" aria-labelledby={titleId}>
    <div className="section-heading"><h2 id={titleId}>Estantes regulables</h2><HelpPopover title="Estantes regulables"><p>Elegí un estante de la lista, o tocalo en «Ajustar vistas», y marcá «Regulable». También se puede en Muebles, en la fila de la pieza.</p><p>Las alturas salen del hueco donde está el estante, entre los tableros fijos de abajo y de arriba: un agujero 11 mm por debajo del medio y los demás cada 64 mm, los mismos hacia arriba que hacia abajo, hasta que el primero y el último quedan entre 200 y 250 mm de las puntas. Los estantes regulables de un mismo hueco comparten los agujeros.</p><p>«Del borde» es la distancia del frente y del fondo del estante a cada columna: 50 mm, o 40 si el estante tiene menos de 350 de profundidad. Tocá una altura para cambiarla o sacarla.</p><p>La guía suma una hoja con cada lateral y divisor visto por la cara que se agujerea, con las mismas medidas que se ven acá. No dibuja nada en SketchUp ni cambia el TXT de la maderera. Suma 4 soportes por estante en Herrajes.</p></HelpPopover></div>
    {chooser}
    <div className="shelf-holes-everyone">{marked.length>1&&<button type="button" className="link-button shelf-holes-none" disabled={disabled} onClick={()=>mark(marked.map(s=>s.pieceId),false)}>Dejar todos fijos</button>}{candidates.length>1&&fixed.length>0&&(!marked.length||!!holes?.rule)&&<button type="button" className="link-button shelf-holes-none" disabled={disabled} onClick={()=>mark(fixed,true)}>Todos regulables</button>}</div>
    {proposed.length>0&&<p className="shelf-holes-proposal">{proposed.length===1?`${code(proposed[0])} se llama regulable.`:`${proposed.length} estantes se llaman regulables.`} <button type="button" disabled={disabled} onClick={()=>mark(proposed,true)}>{proposed.length===1?'Marcarlo':'Marcarlos'}</button></p>}
    {!current&&!own?<p className="hint">Elegí un estante de la lista. La medida es su altura desde la base.</p>:<div className="shelf-holes-current">
      <div className="shelf-holes-head"><strong>{code(selectedId!)} {pieces.find(p=>p.id===selectedId)?.name}</strong>{current&&<small>a {formatMm(current.height)} mm de la base</small>}</div>
      {choice}{detail}
    </div>}
    {notices}
  </section>;
}
