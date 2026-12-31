// 0.9.3 · Los rieles de cada hueco de corredizas en Herrajes: el tipo de guía y lo que no cierra.
import {formatMm} from './cutlistModel';
import type {HardwareSetups} from './hardwareModel';
import type {SetupChanges} from './hardwareState';
import type {SlidingRails as Opening} from './hardwarePlacement';
import {RAIL_TYPES,type RailType} from './slidingRails';
const NAMES:Record<RailType,string>={closet:'Placard',office:'Oficina'};
const listed=(names:readonly string[])=>names.length>1?`${names.slice(0,-1).join(', ')} y ${names[names.length-1]}`:names[0]||'Corredizas';
export default function RailOpenings({rails,setups,disabled,onSetup}:{rails:readonly Opening[];setups:HardwareSetups;disabled:boolean;onSetup?:(changes:SetupChanges)=>void}){
  return <fieldset className="cutlist-hinge-sides"><legend>Rieles de corredizas</legend>
    {rails.map(rail=>{const label=listed(rail.leaves);return <div key={rail.pieceId} className="hinge-door" data-rails={rail.pieceId}>
      <div className="cutlist-hinge-side"><span>{label} <small>· {formatMm(rail.lengthMm)} mm, arriba y abajo</small></span></div>
      {/* El tipo es del hueco: queda en una sola de sus hojas. */}
      <label className="hardware-option">Guía<select aria-label={`Guía de ${label}`} value={rail.type} disabled={disabled||!onSetup} onChange={event=>onSetup?.({...Object.fromEntries(rail.ids.filter(id=>id!==rail.pieceId&&setups[id]?.rail).map(id=>[id,{rail:null}])),[rail.pieceId]:{rail:event.target.value as RailType}})}>
        {(['closet','office'] as const).map(type=><option key={type} value={type}>{NAMES[type]} ({formatMm(RAIL_TYPES[type].height)} mm)</option>)}</select></label>
      {rail.issues.length>0&&<ul className="hinge-issues" aria-label={`Avisos de los rieles de ${label}`}>{rail.issues.map(issue=><li key={issue}>{issue[0].toLocaleUpperCase('es')+issue.slice(1)}.</li>)}</ul>}
    </div>;})}
  </fieldset>;
}
