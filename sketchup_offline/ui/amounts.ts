// 0.8.72 «Cantidades del taller»: lo que cada taller resuelve a su manera (tornillos por herraje, largo de la barra, lo que come el
// disco, rieles por hueco corredizo). Son de este equipo, para todas las obras, como los límites de measureRules.ts. No van en el modelo.
export type Amounts={/** Tornillos de 15 por bisagra, por par de correderas y por pistón. */hinge:number;runner:number;piston:number;
  /** Tornillos de 30 de la caja del cajón a su frente y para unir dos módulos. */drawerFront:number;modules:number;
  /** 2: arriba y abajo; 1: solo arriba; 0: el sistema ya los trae. */rails:number;barMm:number;kerfMm:number;
  /** 0.9.3 · LED. Son supuestos para empezar, no un dato del taller: watts por metro y volts de la tira, largo del rollo, margen de la fuente en % y
   * clips por metro de perfil (0: va embutido o pegado). */ledWattsM:number;ledVolts:number;ledRollMm:number;ledMargin:number;ledClipsM:number};
export type AmountField=keyof Amounts;
export const AMOUNT_DEFAULTS:Amounts={hinge:4,runner:12,piston:4,drawerFront:4,modules:4,rails:2,barMm:3000,kerfMm:4,ledWattsM:10,ledVolts:12,ledRollMm:5000,ledMargin:20,ledClipsM:2};
/** Menor, mayor y si acepta un decimal. */
export const AMOUNT_RANGES:Record<AmountField,readonly [number,number,boolean?]>={hinge:[0,20],runner:[0,40],piston:[0,20],drawerFront:[0,20],modules:[0,40],rails:[0,2],barMm:[1000,7000],kerfMm:[0,10,true],ledWattsM:[1,60,true],ledVolts:[5,48],ledRollMm:[1000,50000],ledMargin:[0,100],ledClipsM:[0,10]};
export const AMOUNT_FIELDS=Object.keys(AMOUNT_DEFAULTS) as AmountField[];
/** Lo escrito en un campo; undefined si no vale. */
export function readAmount(field:AmountField,text:string):number|undefined{
  const [min,max,decimal]=AMOUNT_RANGES[field],clean=text.trim().replace(',','.');
  // «3.000» es tres mil, no tres.
  const value=/^\d{1,2}\.\d{3}$/.test(clean)&&!decimal?Number(clean.replace('.','')):(decimal?/^\d+(\.\d)?$/:/^\d+$/).test(clean)?Number(clean):NaN;
  return value>=min&&value<=max?value:undefined;
}
export const writeAmount=(value:number)=>String(value).replace('.',',');

const KEY='planos-santo.hardware.amounts.v1';
export const AMOUNTS_CHANGED='planos-santo-amounts-changed';
// Lo que no se pudo guardar (sin almacenamiento o lleno) vale hasta cerrar y manda sobre lo guardado antes.
let session:Amounts|undefined;
export function savedAmounts():Amounts{
  if(session)return session;
  let own:Record<string,unknown>={};
  try{const value:unknown=JSON.parse(globalThis.localStorage?.getItem(KEY)||'null');if(value&&typeof value==='object')own=value as Record<string,unknown>;}catch{/* sin almacenamiento o roto: los de fábrica */}
  return Object.fromEntries(AMOUNT_FIELDS.map(field=>[field,(typeof own[field]==='number'?readAmount(field,String(own[field])):undefined)??AMOUNT_DEFAULTS[field]])) as Amounts;
}
export function saveAmounts(amounts:Amounts){
  try{globalThis.localStorage.setItem(KEY,JSON.stringify(amounts));session=undefined;}catch{session=amounts;}
  globalThis.window?.dispatchEvent(new Event(AMOUNTS_CHANGED));
}
