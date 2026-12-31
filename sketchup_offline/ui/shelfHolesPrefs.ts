// 0.8.57: las últimas medidas usadas para los agujeros de estantes, en este equipo: valen para el próximo mueble de
// cualquier obra. Lo de cada mueble va con su guía.
// 0.9.3: solo el diámetro y la profundidad, que son del soporte y de la mecha. Hasta 0.9.2, cambiar una medida guardaba las seis,
// también 32 y 37 sin que nadie las hubiera elegido: usarlas en un mueble nuevo pisaría la regla de cada 64 y 50 o 40 del borde.
import {SHELF_HOLES_DEFAULT,SHELF_HOLES_LIMITS} from '../../lib/shelfHoles';

export type ShelfHoleField=keyof typeof SHELF_HOLES_LIMITS;
export type ShelfHoleValues={diameterMm:number;depthMm:number};
const KEY='planos-santo.a4.shelfHoles.v2',OLD='planos-santo.a4.shelfHoles.v1',FIELDS=['diameterMm','depthMm'] as const;
/** Una medida escrita, con coma o punto y con o sin «mm»; hasta un decimal. */
export function measureValue(value:string|number,min:number,max:number):number|null{
  const text=String(value).trim().replace(/\s*mm$/i,'').replace(',','.'),number=/^\d+(\.\d+)?$/.test(text)?Number(text):NaN;
  return number>=min&&number<=max?Math.round(number*10)/10:null;
}
/** Lo escrito en un campo: entero para las cantidades, una medida para el resto; null si no vale. */
export function shelfHoleValue(field:ShelfHoleField,value:string|number):number|null{
  const [min,max]=SHELF_HOLES_LIMITS[field];
  if(field==='up'||field==='down')return /^\s*\d+\s*$/.test(String(value))&&Number(value)>=min&&Number(value)<=max?Number(value):null;
  return measureValue(value,min,max);
}
export function lastShelfHoles():ShelfHoleValues{
  const read=(key:string)=>{try{const value:unknown=JSON.parse(globalThis.localStorage?.getItem(key)||'null');return value&&typeof value==='object'?value as Record<string,unknown>:undefined;}catch{return undefined;}};
  const stored=read(KEY)??read(OLD)??{};
  return Object.fromEntries(FIELDS.map(field=>[field,(typeof stored[field]==='number'?shelfHoleValue(field,stored[field] as number):null)??SHELF_HOLES_DEFAULT[field]])) as ShelfHoleValues;
}
export function rememberShelfHoles(change:Partial<ShelfHoleValues>){
  try{globalThis.localStorage?.setItem(KEY,JSON.stringify({...lastShelfHoles(),...change}));}catch{/* sin almacenamiento, quedan las de fábrica */}
}
