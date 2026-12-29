// 0.8.61: bisagras de las puertas de un mueble en Herrajes: el lado (0.8.37) y la altura de cada una, desde el canto de abajo de
// la puerta. Las alturas y el lado van con la guía; con ellos sale la hoja de agujeros. Las cuentas son de hardwarePlacement.
import {useEffect,useId,useState} from 'react';
import type {HingeHoles} from '../../lib/model';
import {formatMm} from './cutlistModel';
import {doorPosition,hingeHeightValue,hingeLimits,sortedHeights,type DoorHinges,type HingeSide} from './hardwarePlacement';
import type {HardwareStatus} from './hardwareState';

const written=(value:number)=>String(value).replace('.',',');
/** Lo que se guarda del mueble: todas sus puertas, con las alturas solo donde se cambiaron. */
export const hingeRows=(doors:readonly DoorHinges[]):HingeHoles[]=>doors.map(d=>({pieceId:d.pieceId,side:d.side,...(d.custom?{heights:[...d.heights]}:{})}));
/** Las bisagras dibujadas de esa puerta quedaron a otra altura. Lo dibujado antes de 0.8.61 no dice la suya y usaba otra regla (a 100 mm de las puntas): hay que volver a colocar. */
export function hingesMoved(row:Pick<HardwareStatus,'sides'|'heights'>,door:Pick<DoorHinges,'pieceId'|'heights'>):boolean{
  if(!row.sides[door.pieceId])return false;
  const drawn=row.heights?.[door.pieceId];if(!drawn)return true;
  // Sin repetidas: un grupo de herrajes copiado en SketchUp trae cada altura dos veces.
  const now=sortedHeights([...new Set(door.heights)]),before=sortedHeights([...new Set(drawn)]);
  return now.length!==before.length||now.some((h,i)=>Math.abs(h-before[i])>.05);
}

/** Se aplica al escribir una altura válida, así Guardar guía nunca pierde lo escrito; al salir vuelve a lo guardado. */
function HeightInput({value,doorMm,label,disabled,onCommit,onDone}:{value:number;doorMm:number;label:string;disabled:boolean;onCommit:(value:number)=>void;onDone:()=>void}){
  const [text,setText]=useState(written(value));
  useEffect(()=>setText(previous=>hingeHeightValue(previous,doorMm)===value?previous:written(value)),[value,doorMm]);
  const invalid=hingeHeightValue(text,doorMm)===null;
  return <input type="text" className="hinge-height" inputMode="decimal" value={text} aria-label={label} aria-invalid={invalid||undefined} disabled={disabled}
    onChange={event=>{setText(event.target.value);const next=hingeHeightValue(event.target.value,doorMm);if(next!==null&&next!==value)onCommit(next);}}
    onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}} onBlur={()=>{setText(written(value));onDone();}}/>;
}

export default function HingeDoors({doors,saved,disabled,onSide,onChange}:{doors:DoorHinges[];saved?:HingeHoles[];disabled:boolean;onSide:(pieceId:string,side:HingeSide)=>void;
  /** Sin él, las alturas y la hoja son de solo lectura. */
  onChange?:(rows:HingeHoles[])=>void}){
  const uid=useId(),[open,setOpen]=useState<string|null>(null),sheet=!!saved?.length,custom=doors.some(d=>d.custom);
  const change=(ids:readonly string[],edit:(row:HingeHoles)=>HingeHoles)=>onChange?.(hingeRows(doors).map(row=>ids.includes(row.pieceId)?edit(row):row));
  const automatic=({heights:_heights,...row}:HingeHoles):HingeHoles=>{void _heights;return row;};
  return <fieldset className="cutlist-hinge-sides"><legend>Bisagras</legend>
    {doors.map(door=>{
      const same=doors.filter(d=>d.name===door.name&&d.code===door.code),label=`${door.name}${door.code?` ${door.code}`:''}${same.length>1?` ${doorPosition(door,same)}`:''}`,id=door.pieceId,opened=open===id&&!!onChange,panel=`${uid}-heights-${id}`,[low,high]=hingeLimits(door.heightMm);
      const twins=doors.filter(d=>d!==door&&d.hinges===door.hinges&&Math.abs(d.heightMm-door.heightMm)<.1),behind=twins.filter(d=>String(sortedHeights(d.heights))!==String(sortedHeights(door.heights)));
      return <div key={id} className="hinge-door" data-door={id}>
        <div className="cutlist-hinge-side" role="radiogroup" aria-label={`Bisagras de ${label}`}>
          <span>{label} <small>· {door.hinges===1?'1 bisagra':`${door.hinges} bisagras`}</small></span>
          {(['left','right'] as const).map(side=><label key={side}><input type="radio" name={`${uid}-side-${id}`} checked={door.side===side} disabled={disabled} onChange={()=>{onSide(id,side);if(sheet)change([id],row=>({...row,side}));}}/>{side==='left'?'Izquierda':'Derecha'}{door.suggested===side&&<small> (sugerida)</small>}</label>)}
        </div>
        <div className="hinge-heights">
          {opened?<span>Alturas, de abajo hacia arriba</span>:<span>Alturas: {sortedHeights(door.heights).map(formatMm).join(' · ')} mm{door.custom?'':<small> (automáticas)</small>}</span>}
          {onChange&&<button type="button" className="cutlist-link-button" aria-expanded={opened} aria-controls={opened?panel:undefined} aria-label={opened?`Cerrar las alturas de ${label}`:`Cambiar las alturas de ${label}`} disabled={disabled} onClick={()=>setOpen(opened?null:id)}>{opened?'Cerrar':'Cambiar'}</button>}
          {opened&&<div id={panel} className="hinge-heights-edit" role="group" aria-label={`Alturas de ${label}`}>
            <span className="hinge-height-fields">{door.heights.map((height,index)=><HeightInput key={index} value={height} doorMm={door.heightMm} disabled={disabled} label={`Bisagra ${index+1} de ${label}, altura en mm`}
              onCommit={value=>change([id],row=>({...row,heights:door.heights.map((old,i)=>i===index?value:old)}))}
              onDone={()=>{const sorted=sortedHeights(door.heights);if(door.custom&&String(sorted)!==String(door.heights))change([id],row=>({...row,heights:sorted}));}}/>)}<small>mm</small></span>
            <p className="hardware-hint">Desde el canto de abajo de la puerta, entre {formatMm(low)} y {formatMm(high)}.</p>
            {(door.custom||behind.length>0)&&<span className="hinge-heights-actions">
              {door.custom&&<button type="button" disabled={disabled} onClick={()=>change([id],automatic)}>Automáticas</button>}
              {behind.length>0&&<button type="button" disabled={disabled} onClick={()=>change(twins.map(d=>d.pieceId),row=>door.custom?{...row,heights:sortedHeights(door.heights)}:automatic(row))}>{twins.length===1?'Usar en la otra puerta igual de alta':`Usar en las otras ${twins.length} puertas igual de altas`}</button>}
            </span>}
          </div>}
          {(opened||sheet)&&door.issues.length>0&&<ul className="hinge-issues" aria-label={`Avisos de las bisagras de ${label}`}>{door.issues.map(issue=><li key={issue}>{issue[0].toLocaleUpperCase('es')+issue.slice(1)}.</li>)}</ul>}
        </div>
      </div>;})}
    {onChange&&<label className="hinge-sheet"><input type="checkbox" checked={sheet} disabled={disabled||custom} onChange={event=>onChange(event.target.checked?hingeRows(doors):[])}/>Sumar a la guía la hoja de agujeros{custom&&<small> (con alturas cambiadas va siempre)</small>}</label>}
  </fieldset>;
}
