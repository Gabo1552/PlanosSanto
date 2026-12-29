// «Colocar tocando» (0.8.62): qué herrajes lleva la pieza que se tocó en SketchUp. Lógica pura: usa el mismo plan que
// «Colocar en el modelo» y se queda solo con lo de esa puerta o ese frente de cajón.
import type {Furniture} from '../../lib/model';
import {computeHardware,hardwareRole,slidingDoor,type HardwareRole,type HardwareRoles} from './hardwareModel';
import {planFurniture,type HardwarePlacement,type HingeSide} from './hardwarePlacement';
import {formatMm,type CutlistPiece} from './cutlistModel';

/** Un pedido de colocar: con `pieceIds` se reemplazan solo los herrajes de esas piezas (los demás del mueble quedan). */
export type PlaceRequest={id:string;placements:HardwarePlacement[];pieceIds?:string[]};
export type Pick={pieceId:string;name:string};
export type PickResult={label:string}&(
  |{kind:'place';request:PlaceRequest;text:string;/** Lo que conviene revisar de esa puerta. */warning:string}
  /** `ask`: la pieza no es puerta ni frente (o se dejó sin herrajes): se pregunta qué es. */
  |{kind:'ask';text:string;pieceId:string}
  |{kind:'none';text:string});

export function pickHardware({pieceId,name}:Pick,furniture:readonly Furniture[],rows:readonly CutlistPiece[],sides:Record<string,HingeSide>={},roles:HardwareRoles={}):PickResult{
  const row=rows.find(piece=>piece.ids.includes(pieceId)),f=row&&furniture.find(item=>item.id===row.furnitureId);
  if(!row||!f)return {kind:'none',label:name,text:`«${name}» no está en las guías. Generá su mueble en Muebles y volvé a tocarla.`};
  const code=row.idCodes?.[row.ids.indexOf(pieceId)]||(row.ids.length===1?row.code:''),label=`${row.name}${code?` (${code})`:''} de ${row.furnitureName}`;
  const own=rows.filter(piece=>piece.furnitureId===f.id),plan=planFurniture(f,own,sides,roles);
  // Una puerta de varias piezas se coloca entera, se toque la que se toque.
  const door=plan.doors.find(item=>item.pieceId===pieceId||item.parts?.includes(pieceId)),key=door?.pieceId||pieceId;
  const placements=plan.placements.filter(item=>item.pieceId===key);
  if(placements.length){
    const text=door?`${door.hinges} ${door.hinges===1?'bisagra':'bisagras'} del lado ${door.side==='left'?'izquierdo':'derecho'}`:`1 par de correderas de ${formatMm(placements[0].lengthMm||0)} mm`;
    return {kind:'place',label,request:{id:f.id,placements,pieceIds:[...new Set([key,...(door?.parts||[])])]},text,warning:door?.issues.length?`Revisá: ${door.issues.join('; ')}.`:''};
  }
  const chosen=roles[pieceId],role:HardwareRole|null=chosen?(chosen==='none'?null:chosen):hardwareRole(row.name);
  if(!role)return {kind:'ask',label,pieceId,text:chosen==='none'?`${label} está marcada sin herrajes. ¿Qué es?`:`¿Qué es ${label}?`};
  if(role==='door')return {kind:'none',label,text:slidingDoor(row.name)?`${label} es corrediza: no lleva bisagras.`:`No pude colocar las bisagras de ${label}: revisá el frente del mueble en Muebles.`};
  const runner=computeHardware({pieces:own},[f],[],roles).lines.find(line=>line.kind==='runner'&&line.sources.some(source=>source.ids.includes(pieceId)));
  if(runner&&!runner.lengthMm)return {kind:'none',label,text:`En ${label} no entra ninguna corredera: revisá la profundidad del mueble.`};
  return {kind:'none',label,text:runner?`${label}: no encontré los laterales a los costados del cajón; sus correderas no se colocan.`:`${label} no suma correderas propias: tocá el frente de ese cajón.`};
}
