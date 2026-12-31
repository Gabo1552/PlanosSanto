// 0.9.3 · LED: los tramos de perfil que puso la herramienta Herrajes (y los que alguien dibujó como «Perfil LED») y lo que hay que comprar
// con ellos: la tira en rollos, dos tapas por tramo, los clips y la fuente. Lógica pura. Los watts, los volts, el rollo y el margen son
// supuestos editables (amounts.ts); si la ficha de la tira los dice, manda la ficha.
import type {Amounts} from './amounts';
import {barName,cutBars} from './bars';
import type {CutlistPiece} from './cutlistModel';
import {NO_FICHA,oneFicha,type HardwareCatalogItem,type HardwareFicha,type HardwareLine,type HardwareResult} from './hardwareModel';
import {plainMm} from '../../lib/model';

export type LedSide='bottom'|'top';
/** Un tramo dibujado: la pieza que lo lleva, en qué cara y su largo. */
export type LedRun={pieceId:string;side:LedSide;lengthMm:number};
/** El esquema que dibuja la herramienta (HardwareModel::LED): se compra el perfil de la ficha, sea de la medida que sea. */
export const LED_ARTICLE='Perfil LED 17 × 8 mm';
export const LED_CAPS=2;
/** Potencias comerciales de las fuentes, en W. */
export const LED_POWERS=[24,36,60,100,150,200] as const;

export const validLeds=(value:unknown):LedRun[]=>Array.isArray(value)?value.filter((run):run is LedRun=>!!run&&typeof run==='object'&&typeof run.pieceId==='string'&&(run.side==='bottom'||run.side==='top')&&typeof run.lengthMm==='number'&&run.lengthMm>0&&Number.isFinite(run.lengthMm)):[];
/** Los tramos de esas filas de HardwareModel.status. */
export const ledsIn=(status:readonly {leds?:unknown}[]):LedRun[]=>status.flatMap(row=>validLeds(row.leds));

/** Suma a los herrajes calculados de esas piezas los tramos de LED que tienen dibujados. Uno de una pieza que no está en `pieces` no cuenta. */
export function withLeds(result:HardwareResult,leds:readonly LedRun[],pieces:readonly CutlistPiece[],catalog:HardwareCatalogItem[]=[]):HardwareResult{
  if(!leds.length)return result;
  const rowOf=new Map(pieces.flatMap(piece=>piece.ids.map(id=>[id,piece] as const))),lines=new Map<number,HardwareLine>();
  const match=oneFicha(catalog.filter(item=>ledFicha(item,'profile')));
  for(const {pieceId,lengthMm} of leds){
    const piece=rowOf.get(pieceId);if(!piece)continue;
    const cut=`, tramo de ${plainMm(lengthMm)} mm`;let line=lines.get(lengthMm);
    if(!line)lines.set(lengthMm,line={key:`led:${lengthMm}`,kind:'bar',name:LED_ARTICLE+cut,unit:'u',lengthMm,quantity:0,...match,...(match.ficha?{ficha:{...match.ficha,name:match.ficha.name+cut}}:{}),sources:[],bar:{article:LED_ARTICLE,material:null}});
    line.quantity++;
    const same=line.sources.find(source=>source.piece===piece);
    if(!same)line.sources.push({piece,ids:[pieceId],perPiece:1,quantity:1});
    else{same.quantity++;if(!same.ids.includes(pieceId))same.ids.push(pieceId);}
  }
  return lines.size?{...result,lines:[...result.lines,...[...lines.values()].sort((a,b)=>a.lengthMm!-b.lengthMm!)]}:result;
}

export type LedPart='profile'|'tape'|'cap'|'clip'|'power';
const fold=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const NOUNS:readonly (readonly [LedPart,string])[]=[['profile','perfil(?:es)?'],['tape','tiras?|cintas?'],['cap','tapas?|tapitas?|terminal(?:es)?'],['clip','clips?|grampas?|grapas?|fijacion(?:es)?|soportes?'],['power','fuentes?|transformador(?:es)?|drivers?']];
/** Qué parte de un LED es una ficha: la primera que nombra («Tapa para perfil LED» es una tapa). */
export function ledFicha(item:Pick<HardwareCatalogItem,'name'|'kind'>,part:LedPart):boolean{
  const text=fold(item.name);if(item.kind!=='hardware'||!/(?<![a-z0-9])leds?(?![a-z0-9])/.test(text))return false;
  if(part==='profile')return barName(item.name)==='Perfil LED';
  const found=NOUNS.map(([own,words])=>({own,at:new RegExp(`(?<![a-z0-9])(?:${words})(?![a-z0-9])`).exec(text)?.index??Infinity})).sort((a,b)=>a.at-b.at)[0];
  // Lo que va antes puede decir que es otra cosa: «Conector para tira LED».
  return found.own===part&&found.at<Infinity&&!/(?<![a-z0-9])(?:conector(?:es)?|cables?|control(?:es|ador|adora)?|sensor(?:es)?|para)(?![a-z0-9])/.test(text.slice(0,found.at));
}
const said=(name:string,unit:string)=>{const match=new RegExp(`(?<![\\d.,])(\\d{1,4}(?:[.,]\\d{1,2})?)\\s*${unit}(?![a-z0-9])`).exec(fold(name));return match?Number(match[1].replace(',','.')):undefined;};
const saysVolts=(name:string)=>said(name,'v(?:cc|dc|olts?)?'),saysWattsM=(name:string)=>said(name,'w\\s*(?:/|x|por)\\s*m(?:ts?|etros?)?'),saysWatts=(name:string)=>said(name,'w(?:atts?)?(?!\\s*(?:/|x|por)\\s*m)'),saysRoll=(name:string)=>{const metres=said(name,'(?:m|mts?|metros?)');return metres&&metres>=1&&metres<=100?metres*1000:undefined;};

/** Las fuentes para esos tramos (en W, con el margen puesto): la menor que alcanza; si no alcanza ninguna, varias. Un tramo no se parte
 * entre dos fuentes, salvo uno que solo pase de la más grande. */
export function powerFor(watts:readonly number[]):number[]{
  const most=LED_POWERS[LED_POWERS.length-1];
  // En miliwatts: cutBars perdona medio milímetro.
  return cutBars(watts.map(w=>w*1000),most*1000,0).bars.map(own=>{const total=own.reduce((sum,w)=>sum+w,0)/1000;return LED_POWERS.find(power=>power>=total-.01)??most;}).sort((a,b)=>b-a);
}
const plain=(value:number)=>String(Math.round(value*10)/10).replace('.',',');

type Card={id:string;lines:readonly HardwareLine[]};
/** `quantities`: lo de cada mueble (en la tira y en la fuente, sus tramos); `quantity`: lo que se compra, si es otra cosa. */
export type LedItem={name:string;quantities:{id:string;count:number}[];quantity?:number;ficha:HardwareFicha|null;lengthMm:number|null;pending:string[];detail?:string;bars?:{lengthMm:number;kerfMm:number;cuts:number[][];roll:true}};
export function ledShopping(cards:readonly Card[],catalog:readonly HardwareCatalogItem[],amounts:Amounts):LedItem[]{
  // Los dibujados con la herramienta y las piezas que se llaman «Perfil LED» son líneas distintas: cada tramo está en una sola.
  const own=cards.map(card=>({id:card.id,runs:card.lines.filter(line=>line.bar?.article.startsWith('Perfil LED')).flatMap(line=>Array.from({length:line.quantity},()=>line.lengthMm!))})).filter(card=>card.runs.length),runs=own.flatMap(card=>card.runs);
  if(!runs.length)return [];
  const pick=(part:LedPart,fits:(name:string)=>boolean=()=>true)=>{const {ficha,warning}=oneFicha(catalog.filter(item=>ledFicha(item,part)&&fits(item.name)));return {ficha,pending:ficha?[]:[warning===NO_FICHA?'Sin ficha':'Elegir ficha']};};
  const count=(of:(runs:number[])=>number)=>own.map(card=>({id:card.id,count:of(card.runs)})),volts=(name:string)=>(saysVolts(name)??amounts.ledVolts)===amounts.ledVolts;
  const tape=pick('tape',volts),whole=tape.ficha&&catalog.find(item=>item.id===tape.ficha!.id),wattsM=(tape.ficha&&saysWattsM(tape.ficha.name))||amounts.ledWattsM,roll=(whole&&((whole.lengthMm??0)>=1000?whole.lengthMm:saysRoll(whole.name)))||amounts.ledRollMm;
  const {bars,joined}=cutBars(runs,roll,0),clips=(list:number[])=>list.reduce((sum,mm)=>sum+Math.max(2,Math.ceil(mm/1000*amounts.ledClipsM-1e-9)),0);
  const items:LedItem[]=[{name:tape.ficha?.name||`Tira LED ${amounts.ledVolts} V, ${plain(wattsM)} W/m`,quantities:count(list=>list.length),quantity:bars.length,lengthMm:roll,ficha:tape.ficha,bars:{lengthMm:roll,kerfMm:0,cuts:bars,roll:true},
    pending:[...tape.pending,...(joined.length?[`${joined.length===1?'Un tramo':`${joined.length} tramos`} de más de ${plainMm(roll)} mm: no entra${joined.length===1?'':'n'} en un rollo`]:[])]}];
  const cap=pick('cap');items.push({name:cap.ficha?.name||'Tapa para perfil LED',quantities:count(list=>list.length*LED_CAPS),lengthMm:null,...cap});
  if(amounts.ledClipsM){const clip=pick('clip');items.push({name:clip.ficha?.name||'Clip para perfil LED',quantities:count(clips),lengthMm:null,...clip});}
  const net=runs.reduce((sum,mm)=>sum+mm,0)/1000*wattsM,factor=1+amounts.ledMargin/100,powers=powerFor(runs.map(mm=>mm/1000*wattsM*factor)),detail=`${plain(net)} W${amounts.ledMargin?` + ${amounts.ledMargin} % = ${plain(net*factor)} W`:''}`;
  for(const power of [...new Set(powers)]){
    const source=pick('power',name=>volts(name)&&saysWatts(name)===power);
    items.push({name:source.ficha?.name||`Fuente LED ${amounts.ledVolts} V, ${power} W`,quantities:count(list=>list.length),quantity:powers.filter(p=>p===power).length,lengthMm:null,detail,...source});
  }
  return items;
}
