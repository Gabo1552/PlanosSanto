import './polyfills';
import {importDocument} from '../../lib/model';
import {pieceRows} from './a4Hardware';
import {AMOUNT_DEFAULTS,savedAmounts} from './amounts';
import {computeHardware,type HardwareRoles,type HardwareSetups} from './hardwareModel';
import {shoppingList} from './hardwareShopping';
import {MEASURE_DEFAULTS,measureIssues} from './measureRules';
import {screwPlan} from './screws';

// 0.8.72 · Página de la autoprueba (sketchup_offline/self_test.rb). Hace, en el Chromium de este SketchUp y con las piezas que
// leyó Ruby, las mismas cuentas que Herrajes y Medidas: tornillos, barras, rieles, patas, pistones y límites. Usa siempre las
// cantidades de fábrica, para que lo esperado no dependa del taller; no lee la biblioteca ni escribe nada.
export type CheckInput={document:unknown;roles?:HardwareRoles;setups?:HardwareSetups};
export type CheckResult={screws:Record<string,number>;shopping:{name:string;quantity:number;bars?:number[][]}[];measures:string[];/** Si el taller cambió sus cantidades: solo se informa. */ownAmounts:boolean;browser:string};
export function runCheck({document:raw,roles={},setups={}}:CheckInput):CheckResult{
  const furniture=importDocument(raw,'demo').furniture,screws:Record<string,number>={};
  const cards=furniture.map(f=>{
    const {lines}=computeHardware({pieces:pieceRows(f)},[f],[],roles,setups);
    for(const t of screwPlan(f,lines,roles).totals)screws[t.lengthMm]=(screws[t.lengthMm]||0)+t.quantity;
    return {id:f.id,name:f.name,lines,manual:[]};
  });
  return {screws,shopping:shoppingList(cards,[]).map(i=>({name:i.name,quantity:i.quantity,...i.bars?{bars:i.bars.cuts}:{}})),
    measures:furniture.flatMap(f=>measureIssues(f,MEASURE_DEFAULTS,{roles,setups}).map(issue=>issue.text)),
    ownAmounts:JSON.stringify(savedAmounts())!==JSON.stringify(AMOUNT_DEFAULTS),browser:/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1]||'?'};
}
type Host={ready:()=>void;result:(json:string)=>void};
const host=(window as unknown as {sketchup?:Host}).sketchup;
(window as unknown as {PlanosSantoCheck:(input:CheckInput)=>void}).PlanosSantoCheck=input=>{
  let reply:string;
  try{reply=JSON.stringify(runCheck(input));}catch(error){reply=JSON.stringify({error:error instanceof Error?error.message:String(error)});}
  host?.result(reply);
};
host?.ready();
