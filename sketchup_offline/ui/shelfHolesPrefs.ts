// 0.8.57: las últimas medidas usadas para los agujeros de estantes, en este equipo: valen para el próximo mueble de
// cualquier obra. Lo de cada mueble va con su guía.
import {SHELF_HOLES_DEFAULT,SHELF_HOLES_LIMITS} from '../../lib/shelfHoles';

export type ShelfHoleValues={up:number;down:number;stepMm:number;edgeMm:number;diameterMm:number;depthMm:number};
export type ShelfHoleField=keyof ShelfHoleValues;
const KEY='planos-santo.a4.shelfHoles.v1',FIELDS=Object.keys(SHELF_HOLES_LIMITS) as ShelfHoleField[];
/** Lo escrito en un campo: entero para las cantidades, hasta un decimal (con coma o punto) para las medidas; null si no vale. */
export function shelfHoleValue(field:ShelfHoleField,value:string|number):number|null{
  const text=String(value).trim().replace(',','.'),number=/^\d+(\.\d+)?$/.test(text)?Number(text):NaN,[min,max]=SHELF_HOLES_LIMITS[field];
  if(!(number>=min&&number<=max))return null;
  return field==='up'||field==='down'?Number.isInteger(number)?number:null:Math.round(number*10)/10;
}
export function lastShelfHoles():ShelfHoleValues{
  let stored:Record<string,unknown>={};
  try{const value:unknown=JSON.parse(globalThis.localStorage?.getItem(KEY)||'{}');if(value&&typeof value==='object')stored=value as Record<string,unknown>;}catch{/* las de fábrica */}
  return Object.fromEntries(FIELDS.map(field=>[field,(typeof stored[field]==='number'?shelfHoleValue(field,stored[field] as number):null)??SHELF_HOLES_DEFAULT[field]])) as ShelfHoleValues;
}
export function rememberShelfHoles(change:Partial<ShelfHoleValues>){
  try{globalThis.localStorage?.setItem(KEY,JSON.stringify({...lastShelfHoles(),...change}));}catch{/* sin almacenamiento, quedan las de fábrica */}
}
