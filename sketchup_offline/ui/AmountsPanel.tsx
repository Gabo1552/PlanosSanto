// 0.8.72 «Cantidades del taller», en la Lista de compra: tornillos por herraje, rieles, largo de la barra y corte. Los campos se ven
// y se guardan como los límites de «Medidas del taller».
import {useEffect,useId,useState} from 'react';
import {AMOUNT_DEFAULTS,AMOUNT_FIELDS,AMOUNT_RANGES,readAmount,writeAmount,type AmountField,type Amounts} from './amounts';
import './measures.css';

const FIELDS:Record<AmountField,readonly [string,string]>={hinge:['Tornillos de 15 por bisagra','u'],runner:['Tornillos de 15 por par de correderas','u'],piston:['Tornillos de 15 por pistón','u'],drawerFront:['Tornillos de 30 por frente de cajón','u'],
  modules:['Tornillos de 30 entre dos módulos','u'],rails:['Rieles por hueco corredizo','u'],barMm:['Largo de la barra','mm'],kerfMm:['Lo que come cada corte','mm'],
  // 0.9.3
  ledWattsM:['Consumo de la tira LED','W/m'],ledVolts:['Tensión de la tira LED','V'],ledRollMm:['Largo del rollo de tira LED','mm'],ledMargin:['Margen de la fuente LED','%'],ledClipsM:['Clips por metro de perfil LED','u']};
function AmountInput({field,amounts,onChange}:{field:AmountField;amounts:Amounts;onChange:(amounts:Amounts)=>void}){
  const shown=writeAmount(amounts[field]),[text,setText]=useState(shown),read=readAmount(field,text),[min,max]=AMOUNT_RANGES[field],[label,unit]=FIELDS[field];
  useEffect(()=>setText(shown),[shown]);
  const commit=()=>{if(read===undefined||read===amounts[field])setText(shown);else onChange({...amounts,[field]:read});};
  return <label className="measures-field"><span>{label}</span><span className="measures-input"><input type="text" inputMode="decimal" value={text} aria-label={unit==='u'?label:`${label}, en mm`} aria-invalid={read===undefined||undefined}
    title={`De ${min} a ${max}`} onChange={e=>setText(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')commit();else if(e.key==='Escape'&&text!==shown){e.stopPropagation();setText(shown);}}}/><small>{unit}</small></span></label>;
}
export default function AmountsPanel({amounts,onChange}:{amounts:Amounts;onChange:(amounts:Amounts)=>void}){
  const id=useId(),[open,setOpen]=useState(false),custom=AMOUNT_FIELDS.some(field=>amounts[field]!==AMOUNT_DEFAULTS[field]);
  return <div className="hardware-amounts"><button type="button" className="cutlist-link-button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>Cantidades del taller</button>
    <div id={id} hidden={!open}>{open&&<div className="measures-limits" role="group" aria-label="Cantidades del taller"><div className="measures-fields">{AMOUNT_FIELDS.map(field=><AmountInput key={field} field={field} amounts={amounts} onChange={onChange}/>)}</div>
      <p className="hint">Valen para todas las obras en esta computadora. Rieles: 2, arriba y abajo; 1, solo arriba; 0, si tu sistema ya los trae. El largo que dice una ficha manda sobre el de la barra. Lo de LED son supuestos para empezar: poné los de tu tira; si su ficha dice los W/m o el largo del rollo, manda la ficha.{custom&&<> <button type="button" className="link-button" onClick={()=>onChange(AMOUNT_DEFAULTS)}>Volver a los de fábrica</button></>}</p></div>}</div></div>;
}
