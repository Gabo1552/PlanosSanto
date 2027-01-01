// Lista de compra de herrajes de toda la obra (0.8.55): un renglón por artículo (ficha, largo y unidad), con lo calculado
// y lo agregado a mano de todos los muebles. Lógica pura sobre las mismas líneas que muestra cada tarjeta de Herrajes:
// cada unidad de una tarjeta va en un renglón y en uno solo.
import {AMOUNT_DEFAULTS,type Amounts} from './amounts';
import {barLength,barSection,barText,cutBars,fichaLength} from './bars';
import {csvCell} from './cutlistModel';
import {lengthKind} from './hardwareNames';
import {ledShopping} from './led';
import {NO_FICHA,NO_FORCE,sameName as same,supplierSku,type HardwareCatalogItem,type HardwareKind,type HardwareLine,type ManualLine} from './hardwareModel';

import {confirmText} from './suggestedHardware';
import {screwFicha,screwName,type ScrewPlan} from './screws';

export type ShoppingFurniture={id:string;name:string;lines:HardwareLine[];manual:ManualLine[];/** 0.8.70: tornillos del mueble, por largo. */screws?:ScrewPlan['totals']};
export type ShoppingItem={key:string;name:string;unit:'u'|'par';quantity:number;lengthMm:number|null;sku:string|null;supplier:string|null;catalogId:string|null;
  /** Lo que falta para poder pedirlo: «Sin ficha», «Definir largo», «Elegir ficha»… Vacío si está todo. */
  pending:string[];/** En una barra, `quantity` son tramos. */furniture:{id:string;name:string;quantity:number}[];
  /** 0.8.71: lo que se compra por barra: qué tramos salen de cada una. */bars?:{lengthMm:number;kerfMm:number;cuts:number[][];/** 0.9.3: es un rollo de tira LED. */roll?:true};/** 0.9.3: de dónde sale la fuente de los LED. */detail?:string};

/** El único largo escrito en el nombre («Corredera telescópica 450 mm»); null si no hay o hay varios. */
function lengthIn(name:string):number|null{
  const found=[...new Set((name.match(/(?<![\d.,])\d{3,4}(?![\d.,]*\d)/g)||[]).map(Number))];
  return found.length===1?found[0]:null;
}
const ORDER:HardwareKind[]=['hinge','runner','piston','handle','lock','support','leg','bar'];

export function shoppingList(cards:readonly ShoppingFurniture[],catalog:readonly HardwareCatalogItem[]=[],amounts:Pick<Amounts,'barMm'|'kerfMm'>&Partial<Amounts>=AMOUNT_DEFAULTS):ShoppingItem[]{
  const byId=new Map(catalog.map(item=>[item.id,item])),items=new Map<string,ShoppingItem&{kind?:HardwareKind;/** 0.9.3: su lugar después de las barras. */after?:number}>();
  // El largo de una ficha: el de sus renglones calculados; si no hay uno solo, el de la ficha o el de su nombre.
  const computed=new Map<string,Set<number>>();
  for(const line of cards.flatMap(card=>card.lines))if(line.ficha&&!line.bar&&line.lengthMm!=null)computed.set(line.ficha.id,(computed.get(line.ficha.id)||new Set()).add(line.lengthMm));
  const lengthOf=(id:string,name:string)=>{const own=computed.get(id);if(own?.size===1)return [...own][0];
    const item:Pick<HardwareCatalogItem,'name'|'lengthMm'>=byId.get(id)||{name},kind=lengthKind(name),length=item.lengthMm??null;return kind&&(kind==='runner'||length!=null)?fichaLength(item,kind):length;};
  const add=(card:ShoppingFurniture,key:string,quantity:number,make:()=>Omit<ShoppingItem,'key'|'quantity'|'furniture'>&{kind?:HardwareKind})=>{
    let item=items.get(key);
    if(!item){item={key,quantity:0,furniture:[],...make()};items.set(key,item);}
    item.quantity+=quantity;
    const row=item.furniture.find(entry=>entry.id===card.id);
    if(row)row.quantity+=quantity;else item.furniture.push({id:card.id,name:card.name,quantity});
  };
  const fromFicha=(card:ShoppingFurniture,ficha:{id:string;name:string;sku:string|null},unit:'u'|'par',quantity:number,length:number|null,kind?:HardwareKind)=>
    add(card,`ficha:${ficha.id}:${unit}:${length??''}`,quantity,()=>({name:ficha.name,unit,lengthMm:length,sku:ficha.sku,supplier:byId.get(ficha.id)?.supplier?.trim()||null,catalogId:ficha.id,
      pending:unit==='par'&&length==null?['Definir largo']:[],kind}));
  // Primero lo calculado de todos los muebles: da el orden del renglón y lo que falta definir, esté donde esté lo de a mano.
  for(const card of cards)for(const line of card.lines)if(line.ficha&&!line.bar)fromFicha(card,line.ficha,line.unit,line.quantity,line.lengthMm??lengthOf(line.ficha.id,line.ficha.name),line.kind);
  for(const card of cards)for(const line of card.manual)if(line.ficha)fromFicha(card,line.ficha,line.unit,line.quantity,lengthOf(line.ficha.id,line.ficha.name));
  const weak=(line:HardwareLine,key:string)=>{const item=items.get(key);if(line.weak&&item&&!item.pending.includes(WEAK_PISTON))item.pending.push(WEAK_PISTON);};
  // Un nombre escrito igual que una sola ficha es ese artículo, como en el renglón de la tarjeta (sameHardware).
  const named=new Map<string,string[]>();
  for(const item of items.values()){const key=`${item.unit}:${same(item.name)}`;named.set(key,[...(named.get(key)||[]),item.key]);}
  for(const card of cards)for(const line of card.lines)if(!line.ficha&&!line.bar)add(card,`nombre:${line.unit}:${same(line.name)}`,line.quantity,()=>({name:line.name,unit:line.unit,lengthMm:line.lengthMm,sku:null,supplier:null,catalogId:null,kind:line.kind,
    pending:line.unit==='par'&&line.lengthMm==null?['Definir largo']:[line.warning===NO_FORCE?'Definir fuerza':line.warning===NO_FICHA||!line.warning?'Sin ficha':'Elegir ficha']}));
  for(const card of cards)for(const line of card.manual)if(!line.ficha){
    const known=line.catalogId?[]:named.get(`${line.unit}:${same(line.name)}`)||[],length=line.unit==='par'?lengthIn(line.name):null;
    add(card,known.length===1?known[0]:`${line.catalogId?`archivada:${line.catalogId}`:'nombre'}:${line.unit}:${same(line.name)}`,line.quantity,()=>({name:line.name,unit:line.unit,lengthMm:length,sku:null,supplier:null,catalogId:null,
      pending:[...(line.unit==='par'&&length==null?['Definir largo']:[]),line.catalogId?'Ficha no disponible':'Sin ficha']}));
  }
  // 0.8.72: un pistón elegido a mano que no sostiene su puerta no se compra sin saberlo.
  for(const card of cards)for(const line of card.lines)if(line.weak)weak(line,line.ficha?`ficha:${line.ficha.id}:${line.unit}:${line.lengthMm??lengthOf(line.ficha.id,line.ficha.name)??''}`:`nombre:${line.unit}:${same(line.name)}`);
  // 0.8.71: los tramos de toda la obra de una misma barra, repartidos. Van aparte de una barra agregada a mano.
  const runs=new Map<string,number[]>(),opened=new Map<string,Map<string,string>>();
  for(const card of cards)for(const line of card.lines)if(line.bar){
    const ficha=line.ficha&&byId.get(line.ficha.id),{article,material,rail}=line.bar;
    // Una ficha que no dice su sección puede ser de dos perfiles distintos, que no salen de la misma barra.
    const open=ficha&&!rail&&!barSection(ficha.name),key=`barra:${ficha?`${ficha.id}${open?`:${article}`:''}`:`${article}:${material||''}`}`;
    if(open)opened.set(ficha.id,(opened.get(ficha.id)||new Map()).set(key,article));
    add(card,key,line.quantity,()=>({name:ficha?ficha.name:`${article}${material?`, ${material}`:''}`,unit:'u',lengthMm:barLength(ficha,amounts.barMm),sku:supplierSku(ficha||null),supplier:ficha?.supplier?.trim()||null,catalogId:ficha?.id||null,kind:'bar',
      pending:ficha?[]:[line.warning===NO_FICHA||!line.warning?'Sin ficha':'Elegir ficha']}));
    runs.set(key,[...(runs.get(key)||[]),...Array.from({length:line.quantity},()=>line.lengthMm!)]);
  }
  for(const own of opened.values())if(own.size>1)for(const [key,article] of own)items.get(key)!.name+=` (${article})`;
  for(const [key,lengths] of runs){
    const item=items.get(key)!,{bars,joined}=cutBars(lengths,item.lengthMm!,amounts.kerfMm);
    item.quantity=bars.length;item.bars={lengthMm:item.lengthMm!,kerfMm:amounts.kerfMm,cuts:bars};
    if(joined.length)item.pending.push(`${joined.length===1?'Un tramo':`${joined.length} tramos`} de más de ${item.lengthMm} mm: va${joined.length===1?'':'n'} empalmado${joined.length===1?'':'s'}`);
  }
  // 0.9.3: con los tramos de perfil LED de toda la obra, su tira, sus tapas, sus clips y la fuente.
  ledShopping(cards,catalog,{...AMOUNT_DEFAULTS,...amounts}).forEach(({quantities,ficha,bars,quantity,...item},index)=>{
    const length=item.lengthMm??(ficha?lengthOf(ficha.id,ficha.name):null),key=bars?`led:${item.name}`:ficha?`ficha:${ficha.id}:u:${length??''}`:`nombre:u:${same(item.name)}`;
    for(const {id,count} of quantities)add(cards.find(card=>card.id===id)! as ShoppingFurniture,key,count,()=>({...item,unit:'u',lengthMm:length,sku:ficha?.sku||null,supplier:ficha?byId.get(ficha.id)?.supplier?.trim()||null:null,catalogId:ficha?.id||null}));
    const own=items.get(key)!;own.after=index+1;
    if(quantity!=null)own.quantity+=quantity-quantities.reduce((sum,row)=>sum+row.count,0);
    if(bars)own.bars=bars;if(item.detail)own.detail=item.detail;
  });
  // 0.8.70: los tornillos, al final. Con una ficha de ese largo en la biblioteca es ese artículo, sumado a lo agregado a mano.
  for(const card of cards)for(const {lengthMm,quantity} of card.screws||[]){
    const ficha=screwFicha(catalog,lengthMm),name=screwName(lengthMm);
    if(ficha)fromFicha(card,{id:ficha.id,name:ficha.name,sku:supplierSku(ficha)},'u',quantity,byId.get(ficha.id)?.lengthMm??null);
    else add(card,`nombre:u:${same(name)}`,quantity,()=>({name,unit:'u',lengthMm,sku:null,supplier:null,catalogId:null,pending:['Sin ficha']}));
  }
  // 0.9.4: lo que la ficha dice que falta confirmar se ve también al comprar.
  for(const item of items.values()){const confirm=item.catalogId&&confirmText(byId.get(item.catalogId));if(confirm)item.pending.push(confirm);}
  // Los muebles de cada renglón, en el orden de las tarjetas.
  const place=new Map(cards.map((card,index)=>[card.id,index]));
  for(const item of items.values())item.furniture.sort((a,b)=>place.get(a.id)!-place.get(b.id)!);
  const rank=(item:{kind?:HardwareKind;unit:string;after?:number})=>item.after?ORDER.indexOf('bar')+item.after/100:item.kind?ORDER.indexOf(item.kind):item.unit==='par'?1:ORDER.length;
  return [...items.values()].sort((a,b)=>rank(a)-rank(b)||(a.unit==='par'?(a.lengthMm??Infinity)-(b.lengthMm??Infinity)||0:0)||a.name.localeCompare(b.name,'es',{numeric:true}))
    .map(({kind:_kind,after:_after,...item})=>{void _kind;void _after;return item;});
}

export const WEAK_PISTON='No sostiene su puerta: revisá la fuerza';
export const SHOPPING_HEADER=['Herraje','Cant.','Unidad','Largo (mm)','SKU','Proveedor','Muebles','A definir'];
/** La lista en CSV, con el mismo formato que el de Piezas (`;`, coma decimal, celdas protegidas). 0.8.71: con algo que va por
 * barra, una columna más dice los cortes. */
export function shoppingCsv(items:readonly ShoppingItem[]):string{
  const cuts=items.some(item=>item.bars),runs=(n:number)=>` ${n===1?'tramo':'tramos'}`;
  return [[...SHOPPING_HEADER,...(cuts?['Cortes']:[])],...items.map(({bars,...item})=>[item.name,item.quantity,item.unit,item.lengthMm,item.sku,item.supplier,
    item.furniture.map(row=>`${row.name} (${row.quantity}${bars||item.detail?runs(row.quantity):''})`).join(' / '),item.pending.join(', '),
    ...(cuts?[bars?bars.cuts.map((own,i)=>`${bars.roll?'Rollo':'Barra'} ${i+1}: ${barText(own,bars.lengthMm,bars.kerfMm)}`).join(' / '):item.detail||null]:[])])].map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';
}
