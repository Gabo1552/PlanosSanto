import type {CatalogItem} from './WorkshopPanel';
import {catalogComplete} from './workshopRules';
import {fichaLength,lengthProblem,saidLengths} from './bars';
import {lengthKind} from './hardwareNames';

// Pure helpers of the material library (Hito 7). No bridge, no DOM: tested by vitest.
export type LibraryFilter='hardware'|'all'|'sheet'|'edge'|'other'|'review'|'archived';
export type Rotation=0|90|180|270;
// Los acentos van escapados: escritos tal cual, la paleta no abriría en una página que no declare UTF-8.
export const searchText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
type Searchable={name:string;sku?:string;supplier?:string;thicknessMm?:number|null;thicknessesMm?:number[]};
const squash=(value:string)=>value.replace(/\s+/g,'');
/** Sin acentos ni mayúsculas, por palabras en cualquier orden; los espacios de más o de menos no cuentan. */
export function matchesSearch(item:Searchable,query:string){
 const words=searchText(query).split(/\s+/).filter(Boolean);if(!words.length)return true;
 const measures=[item.thicknessMm,...(item.thicknessesMm||[])].filter((value):value is number=>typeof value==='number'&&Number.isFinite(value));
 const text=searchText([item.name,item.sku,item.supplier,...measures.map(value=>`${value} mm ${formatMeasure(value)} mm`)].filter(Boolean).join(' '));
 return words.every(word=>text.includes(word))||squash(text).includes(words.join(''));
}
function matchesFilter(item:CatalogItem,filter:LibraryFilter,archived:ReadonlySet<string>){
 if(filter==='archived')return archived.has(item.id);
 if(archived.has(item.id))return false;
 if(filter==='review')return !catalogComplete(item);
 if(filter==='sheet'||filter==='edge'||filter==='hardware')return item.kind===filter;
 if(filter==='other')return !['sheet','edge','hardware'].includes(item.kind);
 return true;
}
export function filterItems(items:CatalogItem[],{filter,query,archived,favorites=false}:{filter:LibraryFilter;query:string;archived:ReadonlySet<string>;favorites?:boolean}){
 return items.filter(item=>matchesFilter(item,filter,archived)&&(!favorites||item.favorite)&&matchesSearch(item,query))
  .sort((a,b)=>Number(b.favorite)-Number(a.favorite)||a.name.localeCompare(b.name,'es'));
}
export function filterCounts(items:CatalogItem[],archived:ReadonlySet<string>):Record<LibraryFilter,number>{
 const filters:LibraryFilter[]=['all','sheet','edge','hardware','other','review','archived'];
 return Object.fromEntries(filters.map(filter=>[filter,items.filter(item=>matchesFilter(item,filter,archived)).length])) as Record<LibraryFilter,number>;
}
export function copyName(name:string,existing:string[]){
 const taken=new Set(existing.map(value=>searchText(value.trim())));
 const base=name.trim().replace(/\s*\(copia(?: \d+)?\)$/i,'')||'Material';
 for(let index=1;index<10000;index++){
  const suffix=index===1?' (copia)':` (copia ${index})`,candidate=`${base.slice(0,160-suffix.length)}${suffix}`;
  if(!taken.has(searchText(candidate)))return candidate;
 }
 return `${base.slice(0,140)} (copia ${Date.now()})`;
}
const round=(value:number,digits=3)=>Math.round(value*10**digits)/10**digits;
export function lockedHeight(widthMm:number,pixels:{widthPx:number;heightPx:number}){
 if(!(Number.isFinite(widthMm)&&widthMm>0&&pixels.widthPx>0&&pixels.heightPx>0))return null;
 return round(widthMm*pixels.heightPx/pixels.widthPx);
}
export function normalizeRotation(value:number):Rotation{return (((Math.round(value/90)*90)%360)+360)%360 as Rotation;}
export function rotateDimensions<T extends {widthMm:number;heightMm:number}>(size:T,rotation:Rotation){
 return rotation===90||rotation===270?{widthMm:size.heightMm,heightMm:size.widthMm}:{widthMm:size.widthMm,heightMm:size.heightMm};
}
export function textureRepeats(size:{widthMm:number;heightMm:number},sheet:{lengthMm:number;widthMm:number}|null|undefined){
 if(!sheet||![size.widthMm,size.heightMm,sheet.lengthMm,sheet.widthMm].every(value=>Number.isFinite(value)&&value>0))return null;
 return {alongLength:round(sheet.lengthMm/size.widthMm,2),alongWidth:round(sheet.widthMm/size.heightMm,2)};
}

// --- 0.8.17: grilla agrupada y ficha «Propiedades del material» ---------------
// --- 0.8.20: biblioteca v4 -------------------------------------------------
// Una placa no tiene «el» espesor: vale para todos los de su lista y el despiece la separa por el espesor real
// de cada pieza (thicknessMm queda null). Un canto conserva su espesor (el que se descuenta del corte) y tiene
// anchos estándar (widthsMm, 22 y 45 mm de fábrica; widthMm queda null): se refila, nunca bloquea.
export type FichaItem=CatalogItem&{thicknessesMm?:number[];widthsMm?:number[]};
export type Kind='hardware'|'sheet'|'edge'|'solid_wood'|'dimensional'|'veneer'|'unknown';
/** Standard lists of presets-taller.json. `edgeWidths` (standardWidthsMm) is optional: an older backend does not send it. */
export type StandardThicknesses={sheet:number[];edge:number[];edgeWidths?:number[]};
/** Same values as presets-taller.json; only used when an older backend does not send them. */
export const DEFAULT_THICKNESSES:StandardThicknesses={sheet:[3,5,12,15,18,25],edge:[0.45,2]};
export const DEFAULT_WIDTHS=[22,45];
export const MAX_THICKNESSES=32;
export const kindLabels:Record<Kind,string>={hardware:'Herraje',sheet:'Placa',edge:'Canto',solid_wood:'Madera maciza',dimensional:'Perfil',veneer:'Lámina',unknown:'Sin tipo'};
export type GroupKey='hardware'|'sheet'|'edge'|'other'|'unknown';
export const groupLabels:Record<GroupKey,string>={hardware:'Herrajes',sheet:'Placas',edge:'Cantos',other:'Otros materiales',unknown:'Sin tipo'};
export function groupOf(kind:string):GroupKey{return kind==='sheet'||kind==='edge'||kind==='hardware'?kind:kind==='unknown'||!(kind in kindLabels)?'unknown':'other';}
/** Placa / Canto / Otros / Sin tipo, in that order, without empty groups and keeping the given order inside each one. */
export function groupItems<T extends {kind:string}>(items:T[]):{key:GroupKey;label:string;items:T[]}[]{
 return (['sheet','edge','hardware','other','unknown'] as GroupKey[]).map(key=>({key,label:groupLabels[key],items:items.filter(item=>groupOf(item.kind)===key)})).filter(group=>group.items.length>0);
}
const round3=(value:number)=>Math.round(value*1000)/1000;
const validMeasure=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=100000;
export function defaultThicknesses(kind:string,defaults:StandardThicknesses=DEFAULT_THICKNESSES){return kind==='sheet'||kind==='edge'?[...defaults[kind]]:[];}
export function defaultWidths(kind:string,defaults:StandardThicknesses=DEFAULT_THICKNESSES){return kind==='edge'?[...(defaults.edgeWidths||DEFAULT_WIDTHS)]:[];}
/** 0.8.49: ficha creada desde un material del modelo. Un canto trae los valores estándar al elegir el tipo (sin ancho, Maderera lo frena); una placa sigue sin espesores inventados. */
export const nativeDefaults=(defaults:StandardThicknesses):StandardThicknesses=>({...defaults,sheet:[]});
const merged=(list:number[],single:unknown)=>[...new Set([...list,...(validMeasure(single)?[single]:[])].map(round3))].sort((a,b)=>a-b);
/** The ficha's standard thicknesses; a v2 record (older backend) shows the defaults of its kind plus its own thickness. */
export function standardThicknesses(item:FichaItem,defaults:StandardThicknesses=DEFAULT_THICKNESSES):number[]{
 return merged(Array.isArray(item.thicknessesMm)?item.thicknessesMm.filter(validMeasure):defaultThicknesses(item.kind,defaults),item.thicknessMm);
}
/** An edge's standard widths; a v3 record (older backend) shows 22 and 45 mm plus its own width. Other kinds: none. */
export function standardWidths(item:FichaItem,defaults:StandardThicknesses=DEFAULT_THICKNESSES):number[]{
 if(item.kind!=='edge')return [];
 return merged(Array.isArray(item.widthsMm)?item.widthsMm.filter(validMeasure):defaultWidths('edge',defaults),item.widthMm);
}
/** True when the measured thickness of a piece is one of the ficha's (±0,1 mm, the geometry reads 17,999). */
export const inList=(list:number[],value:number)=>list.some(item=>Math.abs(item-value)<=0.1);
/** Card summary of the thicknesses: «18 mm», «15 y 18 mm» or «3 a 25 mm» when there are more than three. */
export function thicknessSummary(list:number[]):string{
 if(!list.length)return '';
 if(list.length>3)return `${formatMeasure(list[0])} a ${formatMeasure(list[list.length-1])} mm`;
 const text=list.map(formatMeasure);
 return `${text.length>1?`${text.slice(0,-1).join(', ')} y ${text[text.length-1]}`:text[0]} mm`;
}
/** «18», «0,45», «0.45 mm» or «2mm» → millimetres; null for empty; NaN when it is not a measure. */
export function parseMeasure(text:string):number|null{
 const value=text.trim().replace(/\s*mm$/i,'').replace(',','.');
 if(!value)return null;
 if(!/^\d+(?:\.\d+)?$/.test(value))return Number.NaN;
 const number=Number(value);return number>0&&number<=100000?round3(number):Number.NaN;
}
export const formatMeasure=(value:number|null|undefined)=>value===null||value===undefined?'':new Intl.NumberFormat('es-AR',{maximumFractionDigits:3,useGrouping:false}).format(value);
export const formatMm=(value:number|null|undefined)=>value===null||value===undefined?'':`${formatMeasure(value)} mm`;
/**
 * Importe escrito a mano: «1500», «1500,50», «1500.50» o «1.500,50». El punto separa miles solo en grupos de tres
 * («1.500» es mil quinientos). null si no se entiende o puede ser dos números («1,500», «1500.500»): nunca se adivina.
 */
export function parsePrice(text:string):number|null{
 const value=text.trim();
 if(/^-?[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value))return Number(value.replace(/\./g,'').replace(',','.'));
 if(/^-?(?:\d+(?:[.,]\d{1,2})?|0[.,]\d+)$/.test(value))return Number(value.replace(',','.'));
 return null;
}
type Price=NonNullable<CatalogItem['price']>;
export type PriceDraft={amount:string;currency:string;unit:string;date:string;source:string};
/** `chosen`: only an edge (and the other kinds) has one thickness; a sheet never does. `widths`: an edge's standard widths. */
export type FichaDraft={name:string;kind:string;sku:string;skuAuto:boolean;supplier:string;notes:string;thicknesses:string[];chosen:number|null;widths:string[];widthMm:string;lengthMm:string;/** 0.9.4: de un herraje, el largo cuando su nombre no dice ninguno. */lengthOwn:string;grain:''|'true'|'false';compatibleIds:string[];price:PriceDraft};
export type DraftErrors=Partial<Record<'name'|'thicknesses'|'widths'|'widthMm'|'lengthMm'|'price',string>>&{rows?:Record<number,string>;widthRows?:Record<number,string>};
/**
 * 0.8.50: la biblioteca no admite caracteres de control, y una versión anterior que los encuentre no abre ninguna ficha.
 * El Enter de la descripción se guarda como separador de línea (U+2028), que todas leen, y al editar vuelve a ser Enter.
 */
const NOTE_BREAK=String.fromCharCode(0x2028);
export const storedNotes=(text:string)=>text.replace(/\r\n?|\n/g,NOTE_BREAK).replace(/\p{Cc}/gu,' ').trim();
export const notesText=(stored:string)=>stored.split(NOTE_BREAK).join('\n');
const today=()=>new Date().toISOString().slice(0,10);
export function emptyPrice(kind:string):PriceDraft{return {amount:'',currency:'ARS',unit:kind==='hardware'?'unidad':kind==='edge'?'metro':'placa',date:today(),source:'Carga manual'};}
// 0.9.4: el largo de un herraje (perfil, barral, riel, corredera, tira LED) se ve y se cambia en su ficha. Lo que dice el nombre manda: el campo lo
// sigue, y escribir ahí otra medida que la del nombre no se guarda hasta que digan lo mismo.
/** El largo que usa la compra: una ficha de antes, corregida solo en el nombre, muestra el del nombre. */
function shownLength(item:Pick<FichaItem,'name'|'kind'|'lengthMm'>):number|null{
 const kind=item.kind==='hardware'?lengthKind(item.name):null;return kind?fichaLength(item,kind)??item.lengthMm:item.lengthMm;
}
/** La ficha lleva el campo «Largo»: por lo que es o porque ya tiene uno. */
export const hasLength=(draft:FichaDraft,item?:Pick<FichaItem,'kind'|'lengthMm'>)=>draft.kind==='hardware'&&(!!lengthKind(draft.name)||!!draft.lengthMm.trim()||(item?.kind==='hardware'&&item.lengthMm!=null));
/** Cambio del formulario: el largo sigue al nombre. */
function withLength(previous:FichaDraft,next:FichaDraft):FichaDraft{
 if(next.kind!=='hardware'||previous.kind!=='hardware')return next;
 if(next.lengthMm!==previous.lengthMm)return {...next,lengthOwn:next.lengthMm};
 const said=(name:string)=>{const kind=lengthKind(name);return kind?saidLengths(name,kind):[];},now=said(next.name);
 if(now.join()===said(previous.name).join())return next;
 return {...next,lengthMm:now.length===1?formatMeasure(now[0]):now.length?next.lengthMm:next.lengthOwn};
}
/** Lo mismo en la ficha de Taller, que se guarda sin formulario. */
export function itemLengthProblem(item:Pick<FichaItem,'name'|'kind'|'lengthMm'>):string|null{const kind=item.kind==='hardware'?lengthKind(item.name):null;return kind&&lengthProblem(item,kind);}
/** Lo que no cierra del largo escrito, para decirlo mientras se escribe. */
export function draftLengthProblem(draft:FichaDraft):string|null{
 const kind=draft.kind==='hardware'?lengthKind(draft.name):null,lengthMm=parseMeasure(draft.lengthMm);
 return kind&&!Number.isNaN(lengthMm)?lengthProblem({name:draft.name,lengthMm},kind):null;
}
export function draftFromItem(item:FichaItem,defaults:StandardThicknesses=DEFAULT_THICKNESSES):FichaDraft{
 const list=standardThicknesses(item,defaults);
 return {name:item.name,kind:item.kind,sku:item.sku,skuAuto:isAutoSku(item),supplier:item.supplier,notes:notesText(item.notes||''),thicknesses:list.map(formatMeasure),
  chosen:item.kind!=='sheet'&&validMeasure(item.thicknessMm)?list.findIndex(value=>value===round3(item.thicknessMm as number)):null,
  widths:standardWidths(item,defaults).map(formatMeasure),widthMm:item.kind==='edge'?'':formatMeasure(item.widthMm),lengthMm:formatMeasure(shownLength(item)),lengthOwn:formatMeasure(item.lengthMm),grain:item.grain===null?'':item.grain?'true':'false',compatibleIds:[...item.compatibleIds],
  price:item.price?{amount:formatMeasure(item.price.amount),currency:item.price.currency,unit:item.price.unit,date:item.price.date,source:item.price.source}:emptyPrice(item.kind)};
}
export function newDraft(kind:string,defaults:StandardThicknesses=DEFAULT_THICKNESSES):FichaDraft{
 return {name:'',kind,sku:'',skuAuto:true,supplier:'',notes:'',thicknesses:defaultThicknesses(kind,defaults).map(formatMeasure),chosen:null,widths:defaultWidths(kind,defaults).map(formatMeasure),widthMm:'',lengthMm:'',lengthOwn:'',grain:'',compatibleIds:[],price:emptyPrice(kind)};
}
/** Changing the type brings that type's standard lists when the ficha still had empty or untouched default lists. A sheet never keeps a chosen thickness. */
export function changeKind(draft:FichaDraft,kind:string,defaults:StandardThicknesses=DEFAULT_THICKNESSES):FichaDraft{
 if(kind==='hardware')return {...draft,kind,thicknesses:[],chosen:null,widths:[],widthMm:'',lengthMm:formatMeasure(shownLength({name:draft.name,kind,lengthMm:null})),lengthOwn:'',grain:'',price:{...draft.price,unit:'unidad'}};
 const previous=defaultThicknesses(draft.kind,defaults).map(formatMeasure),untouched=draft.thicknesses.length===0||(draft.thicknesses.join('|')===previous.join('|')&&draft.chosen===null);
 const previousWidths=defaultWidths(draft.kind,defaults).map(formatMeasure),widthsUntouched=draft.widths.length===0||draft.widths.join('|')===previousWidths.join('|');
 const price=draft.price.amount.trim()?draft.price:{...draft.price,unit:kind==='hardware'?'unidad':kind==='edge'?'metro':'placa'};
 const widths=widthsUntouched?defaultWidths(kind,defaults).map(formatMeasure):draft.widths;
 const chosen=kind==='sheet'?null:draft.chosen;
 if(!untouched)return {...draft,kind,price,widths,chosen};
 return {...draft,kind,thicknesses:defaultThicknesses(kind,defaults).map(formatMeasure),chosen:null,widths,price};
}
export function addThickness(draft:FichaDraft):FichaDraft{return draft.thicknesses.length>=MAX_THICKNESSES?draft:{...draft,thicknesses:[...draft.thicknesses,'']};}
export function removeThickness(draft:FichaDraft,index:number):FichaDraft{
 const thicknesses=draft.thicknesses.filter((_,row)=>row!==index);
 const chosen=draft.chosen===null||draft.chosen===index?null:draft.chosen>index?draft.chosen-1:draft.chosen;
 return {...draft,thicknesses,chosen};
}
export function setThickness(draft:FichaDraft,index:number,text:string):FichaDraft{return {...draft,thicknesses:draft.thicknesses.map((value,row)=>row===index?text:value)};}
export function chooseThickness(draft:FichaDraft,index:number|null):FichaDraft{return {...draft,chosen:draft.kind==='sheet'?null:index};}
export function addWidth(draft:FichaDraft):FichaDraft{return draft.widths.length>=MAX_THICKNESSES?draft:{...draft,widths:[...draft.widths,'']};}
export function removeWidth(draft:FichaDraft,index:number):FichaDraft{return {...draft,widths:draft.widths.filter((_,row)=>row!==index)};}
export function setWidth(draft:FichaDraft,index:number,text:string):FichaDraft{return {...draft,widths:draft.widths.map((value,row)=>row===index?text:value)};}
function measureField(text:string,label:string,errors:DraftErrors,key:'widthMm'|'lengthMm'){const value=parseMeasure(text);if(Number.isNaN(value)){errors[key]=`${label}: escribí una medida en mm mayor que 0.`;return null;}return value;}
/** Parses a list of measures: empty rows are dropped, bad and repeated ones are marked by row. */
function measureList(texts:string[],what:string,chosen:number|null){
 const rows:Record<number,string>={};
 const values=texts.map((text,index)=>{const value=parseMeasure(text);if(value===null){if(index===chosen)rows[index]=`Escribí el ${what} elegido.`;return null;}if(Number.isNaN(value)){rows[index]=`Escribí un ${what} en mm mayor que 0.`;return null;}return value;});
 values.forEach((value,index)=>{if(value!==null&&values.findIndex(other=>other===value)!==index)rows[index]=`Ese ${what} ya está en la lista.`;});
 return {values,rows};
}
// --- 0.8.34: SKU automático --------------------------------------------------
// «Melamina Blanca» de 18 mm → MELAMINA-BLANCA-18MM. Con varios espesores (la lista estándar de una placa) queda
// solo el nombre, MELAMINA-BLANCA: cada línea del pedido ya lleva su espesor. Sin acentos, en mayúsculas y con
// guiones. El mismo cálculo que CatalogStore.auto_sku (Ruby): el backend completa el SKU vacío al guardar y lo
// mantiene al día mientras no se haya cambiado a mano.
const skuMeasure=(value:number)=>String(Math.round(value*1000)/1000);
export function autoSku(name:string,thicknesses:readonly number[]):string{
 let base=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-+|-+$/g,'');
 const values=[...new Set(thicknesses.filter(value=>Number.isFinite(value)&&value>0).map(value=>Math.round(value*1000)/1000))].sort((a,b)=>a-b);
 if(values.length!==1)return base.slice(0,160);
 const joined=skuMeasure(values[0]),token=joined.replace(/\./g,'-');
 for(const tail of [`-${token}-MM`,`-${token}MM`,`-${token}`])if(base.endsWith(tail)){base=base.slice(0,-tail.length);break;}
 const suffix=`-${joined}MM`;
 return base?`${base.slice(0,160-suffix.length)}${suffix}`:'';
}
/** The thicknesses a SKU names: all of a sheet's; the chosen one of an edge or other kind, else its list. */
export function skuThicknesses(kind:string,list:readonly (number|null)[],chosen:number|null):number[]{
 const values=list.filter((value):value is number=>typeof value==='number');
 return kind!=='sheet'&&chosen!==null?[chosen]:values;
}
export function draftAutoSku(draft:FichaDraft):string{
 const values=draft.thicknesses.map(text=>{const value=parseMeasure(text);return value===null||Number.isNaN(value)?null:value;});
 const chosen=draft.kind!=='sheet'&&draft.chosen!==null?values[draft.chosen]??null:null;
 return autoSku(draft.name.trim(),skuThicknesses(draft.kind,values,chosen));
}
/** The ficha's SKU was generated, not typed: marked in its provenance (`observed.autoSku`), never inferred from the value. */
export function isAutoSku(item:{sku:string;observed?:Record<string,unknown>}):boolean{
 return !item.sku.trim()||(item.observed?.autoSku===item.sku);
}
/** Form update: an automatic SKU follows the name and thicknesses; typing one makes it the user's, clearing it gives it back. 0.9.4: a hardware's length follows its name too. */
export function withAutoSku(previous:FichaDraft,changed:FichaDraft):FichaDraft{
 const next=withLength(previous,changed);
 if(next.sku!==previous.sku)return {...next,skuAuto:!next.sku.trim()};
 if(!previous.skuAuto)return next;
 return {...next,sku:draftAutoSku(next),skuAuto:true};
}
/** Validates the draft and returns the ficha to save. Missing order data never blocks: it only shows as «ficha incompleta». */
export function applyDraft(item:FichaItem,draft:FichaDraft):{item?:FichaItem;errors:DraftErrors}{
 const errors:DraftErrors={};
 const name=draft.name.trim();
 if(!name)errors.name='Escribí un nombre para el material.';else if(name.length>160)errors.name='El nombre admite hasta 160 caracteres.';
 const sheet=draft.kind==='sheet',edge=draft.kind==='edge';
 const {values,rows}=measureList(draft.thicknesses,'espesor',sheet?null:draft.chosen);
 if(Object.keys(rows).length){errors.rows=rows;errors.thicknesses='Revisá los espesores marcados.';}
 if(values.filter(value=>value!==null).length>MAX_THICKNESSES)errors.thicknesses=`Hasta ${MAX_THICKNESSES} espesores estándar.`;
 const widthList=measureList(edge?draft.widths:[],'ancho',null);
 if(Object.keys(widthList.rows).length){errors.widthRows=widthList.rows;errors.widths='Revisá los anchos marcados.';}
 const widthMm=edge?null:measureField(draft.widthMm,'Ancho',errors,'widthMm');
 let lengthMm=sheet||draft.kind==='hardware'?measureField(draft.lengthMm,'Largo',errors,'lengthMm'):item.lengthMm;
 const problem=draftLengthProblem(draft);if(problem)errors.lengthMm=problem;
 else if(draft.kind==='hardware'&&!errors.lengthMm)lengthMm=shownLength({name,kind:'hardware',lengthMm});
 let price:Price|null=null;
 if(draft.price.amount.trim()){
  // Sin tocar, queda el importe guardado (el campo lo muestra con tres decimales como máximo).
  const amount=item.price&&draft.price.amount===formatMeasure(item.price.amount)?item.price.amount:parsePrice(draft.price.amount);
  if(amount===null)errors.price='Precio: escribí un importe como 1500,50 o 1.500,50.';
  else if(!(amount>0))errors.price='Precio: escribí un importe mayor que 0.';
  else if(amount>1e9)errors.price='Precio: el importe es demasiado grande.';
  else if(![draft.price.currency,draft.price.unit,draft.price.source].every(value=>value.trim()))errors.price='Precio: completá moneda, unidad y fuente.';
  else if(!/^\d{4}-\d{2}-\d{2}$/.test(draft.price.date)||Number.isNaN(Date.parse(`${draft.price.date}T00:00:00Z`)))errors.price='Precio: elegí una fecha válida.';
  else price={amount,currency:draft.price.currency.trim(),unit:draft.price.unit.trim(),date:draft.price.date,source:draft.price.source.trim()};
 }
 if(errors.name||errors.thicknesses||errors.widths||errors.widthMm||errors.lengthMm||errors.price)return {errors};
 const sorted=(list:(number|null)[])=>[...new Set(list.filter((value):value is number=>value!==null))].sort((a,b)=>a-b);
 const chosen=sheet||draft.chosen===null?null:values[draft.chosen]??null;
 if(widthList.values.filter(value=>value!==null).length>MAX_THICKNESSES)return {errors:{...errors,widths:`Hasta ${MAX_THICKNESSES} anchos estándar.`}};
 const generated=autoSku(name,skuThicknesses(draft.kind,values,chosen)),automatic=draft.skuAuto||!draft.sku.trim(),sku=automatic?generated:draft.sku.trim();
 const {autoSku:_previous,...observed}=(item.observed||{}) as Record<string,unknown>;void _previous;
 return {errors,item:{...item,name,kind:draft.kind,sku,observed:automatic&&sku?{...observed,autoSku:sku}:observed,supplier:draft.supplier.trim(),notes:storedNotes(draft.notes),thicknessesMm:sorted(values),thicknessMm:chosen,
  widthsMm:sorted(widthList.values),widthMm,lengthMm,grain:sheet?(draft.grain===''?null:draft.grain==='true'):item.grain,compatibleIds:sheet?[...draft.compatibleIds]:item.compatibleIds,price}};
}
/** True when the draft differs from what the ficha would show untouched. */
export function draftChanged(item:FichaItem,draft:FichaDraft,defaults:StandardThicknesses=DEFAULT_THICKNESSES){
 const base=draftFromItem(item,defaults);
 const samePrice=(!item.price&&!draft.price.amount.trim())||JSON.stringify(base.price)===JSON.stringify(draft.price);
 return !samePrice||JSON.stringify({...base,price:null})!==JSON.stringify({...draft,price:null});
}
/** Same normalised name as the backend's automatic link: two fichas that collide cannot be linked by name. */
export const linkName=(value:string)=>value.normalize('NFC').trim().replace(/^\[(.*)\]$/,'$1').replace(/\s+/g,' ').toLocaleLowerCase('es');
export function nameCollision(items:{id:string;name:string}[],id:string|undefined,name:string){const key=linkName(name);return !!key&&items.some(item=>item.id!==id&&linkName(item.name)===key);}
export const hexColor=(color?:number[]|null)=>color?.length===3&&color.every(value=>Number.isInteger(value)&&value>=0&&value<=255)?`#${color.map(value=>value.toString(16).padStart(2,'0')).join('')}`:null;
export function rgbFromHex(hex:string):[number,number,number]|null{const match=/^#?([0-9a-f]{6})$/i.exec(hex.trim());if(!match)return null;const value=parseInt(match[1],16);return [(value>>16)&255,(value>>8)&255,value&255];}

// --- 0.8.31: materiales del proyecto ----------------------------------------
// La biblioteca es del taller; cada SKP guarda (en un atributo propio del modelo)
// la lista corta de fichas con las que trabaja. Ruby la manda ya validada contra la
// biblioteca. Un backend viejo no la manda: entonces no hay división y se ve todo.
export type ProjectMaterials={schema?:number;ids:string[];status?:string};
type BoundMaterial={binding?:{catalogId?:string}|null};
/** Library fichas already in this SKP (a model material bound to them): they count as the project's even if never chosen. */
export function boundIds(materials:readonly BoundMaterial[]|undefined):Set<string>{
 const ids=new Set<string>();
 for(const material of materials||[]){const id=material?.binding?.catalogId;if(typeof id==='string'&&id)ids.add(id);}
 return ids;
}
/**
 * The project (0.8.33): the saved list when it has any id, and nothing else, so painting shows only what was
 * chosen. A SKP that never chose falls back to the fichas already bound in the model. null when the backend has
 * no project list.
 */
export function projectIds(saved:ProjectMaterials|null|undefined,materials:readonly BoundMaterial[]|undefined):Set<string>|null{
 if(!saved||!Array.isArray(saved.ids))return null;
 const chosen=new Set(saved.ids.filter((id):id is string=>typeof id==='string'&&!!id));
 return chosen.size?chosen:boundIds(materials);
}
/** True while the project is only the fallback (nothing chosen yet in this SKP). */
export function projectIsFallback(saved:ProjectMaterials|null|undefined){return !!saved&&Array.isArray(saved.ids)&&!saved.ids.some(id=>typeof id==='string'&&!!id);}
/** Order-preserving split: the project's first, the rest of the library apart. */
export function splitProject<T extends {id:string}>(items:readonly T[],project:ReadonlySet<string>|null):{project:T[];others:T[]}{
 if(!project)return {project:[],others:[...items]};
 return {project:items.filter(item=>project.has(item.id)),others:items.filter(item=>!project.has(item.id))};
}
/** A folded block opens by itself while searching, and by default when the project has nothing yet; otherwise the user's choice (folded). */
export function foldOpen(hasProject:boolean,query:string,userOpen?:boolean|null){return query.trim()!==''||(userOpen??!hasProject);}
export type PaletteSections<T>={enabled:boolean;main:T[];folded:T[];marked:Set<string>;invite:boolean};
/**
 * What the paint palette lists. `visible`: the materials of the mode after search/favorites/archived;
 * `candidates`: the same without search/favorites (decides whether the project has any of this kind).
 * - no project list (older backend): everything, as before;
 * - the project has none of this kind: the whole library, with a line inviting to choose;
 * - searching: the project's first, then the other matches marked;
 * - otherwise: only the project's; the rest goes folded in «Otros de la biblioteca».
 */
export function paletteSections<T extends {id:string}>(visible:readonly T[],candidates:readonly T[],project:ReadonlySet<string>|null,query:string,before:ReadonlySet<string>|null=project):PaletteSections<T>{
 if(!project)return {enabled:false,main:[...visible],folded:[],marked:new Set(),invite:false};
 const {project:mine,others}=splitProject(visible,project);
 if(!candidates.some(item=>project.has(item.id)))return {enabled:true,main:[...visible],folded:[],marked:new Set(),invite:true};
 const marked=new Set(others.map(item=>item.id));
 // `before`: el proyecto al empezar la búsqueda; el que se elige pasa al proyecto sin cambiar de lugar.
 if(query.trim()){const order=splitProject(visible,before||project);return {enabled:true,main:[...order.project,...order.others],folded:[],marked,invite:false};}
 return {enabled:true,main:mine,folded:others,marked,invite:false};
}

// --- 0.8.50: llegar a la ficha desde el aviso de cantos ----------------------
// Muebles y Piezas saben el nombre del material pintado, no su id. El pedido viaja en el mismo campo que el id nativo.
const PAINTED_EDGE='canto:';
export const paintedEdgeRef=(name:string)=>`${PAINTED_EDGE}${name}`;
/** El nombre del material pintado en un canto, o null si el pedido es el id de un material del modelo. */
export const paintedEdgeName=(ref:string)=>ref.startsWith(PAINTED_EDGE)?ref.slice(PAINTED_EDGE.length):null;
/** El material del modelo con ese nombre: igual o, si no hay, el que coincide como para vincularse con su ficha. */
export function materialByName<T extends {name:string}>(materials:readonly T[],name:string):T|undefined{
 return materials.find(material=>material.name===name)||materials.find(material=>linkName(material.name)===linkName(name));
}

// --- 0.8.54: la misma ficha en dos SketchUp ----------------------------------
// `base` es la ficha como estaba al abrirla, `mine` lo que se escribió y `theirs` lo que hay guardado ahora.
/** Un dato que otro SketchUp cambió: lo guardado ahora y, si acá también se cambió, lo que se escribió. */
export type FichaChange={label:string;theirs:string;mine?:string};
const stable=(value:unknown):string=>Array.isArray(value)?`[${value.map(stable).join()}]`:value&&typeof value==='object'?`{${Object.keys(value).sort().filter(key=>(value as Record<string,unknown>)[key]!==undefined).map(key=>`${JSON.stringify(key)}:${stable((value as Record<string,unknown>)[key])}`).join()}}`:JSON.stringify(value??null);
const same=(left:unknown,right:unknown)=>stable(left)===stable(right);
const measures=(list:unknown)=>Array.isArray(list)&&list.length?`${list.map(value=>formatMeasure(value as number)).join(' · ')} mm`:'vacío';
const fichaFields:[keyof FichaItem,string,(item:FichaItem)=>string][]=[
 ['name','Nombre',item=>item.name],['kind','Tipo',item=>kindLabels[item.kind as Kind]||item.kind],['sku','SKU',item=>item.sku],['supplier','Proveedor',item=>item.supplier],
 ['notes','Descripción',item=>notesText(item.notes||'')],['thicknessesMm','Espesores',item=>measures(item.thicknessesMm)],['thicknessMm','Espesor elegido',item=>formatMm(item.thicknessMm)],
 ['widthsMm','Anchos',item=>measures(item.widthsMm)],['lengthMm','Largo',item=>formatMm(item.lengthMm)],['widthMm','Ancho',item=>formatMm(item.widthMm)],
 ['grain','Veta',item=>item.grain===null?'sin definir':item.grain?'con veta':'sin veta'],['compatibleIds','Cantos compatibles',item=>String(item.compatibleIds.length)],
 ['price','Precio',item=>item.price?`${formatMeasure(item.price.amount)} ${item.price.currency} por ${item.price.unit}`:'']];
/**
 * Junta lo escrito acá con lo guardado ahora: solo pisa los campos que se tocaron acá; el resto queda como lo dejó el otro.
 * `changes` son los datos que el otro cambió. Con uno solo, no se guarda sin preguntar. El SKU automático sigue al nombre
 * y el favorito se marca en la tarjeta: no cuentan.
 */
export function mergeFicha(base:FichaItem,mine:FichaItem,theirs:FichaItem):{item:FichaItem;changes:FichaChange[]}{
 const item={...theirs} as FichaItem&Record<string,unknown>,changes:FichaChange[]=[];
 const automatic=isAutoSku(base)&&isAutoSku(theirs),keepSku=isAutoSku(base)&&isAutoSku(mine)&&!isAutoSku(theirs);
 for(const key of new Set([...Object.keys(theirs),...Object.keys(mine)]) as Set<keyof FichaItem>){
  if(key==='id'||key==='observed'||(key==='sku'&&keepSku)||same(mine[key],base[key]))continue;
  item[key as string]=mine[key];
 }
 const observed=(row:FichaItem)=>(row.observed||{}) as Record<string,unknown>,from={...observed(theirs)};
 for(const key of new Set([...Object.keys(observed(base)),...Object.keys(observed(mine))])){
  if((key==='autoSku'&&keepSku)||same(observed(mine)[key],observed(base)[key]))continue;
  if(observed(mine)[key]===undefined)delete from[key];else from[key]=observed(mine)[key];
 }
 item.observed=from;
 for(const [key,label,show] of fichaFields){
  if(same(theirs[key],base[key])||same(theirs[key],mine[key])||(key==='sku'&&automatic))continue;
  changes.push({label,theirs:show(theirs)||'vacío',...(same(mine[key],base[key])||(key==='sku'&&keepSku)?{}:{mine:show(mine)||'vacío'})});
 }
 const origin=(row:FichaItem)=>{const {autoSku:_auto,...rest}=observed(row);void _auto;return [rest,row.variantOf??null];};
 if(!same(origin(theirs),origin(base)))changes.push({label:'Foto o textura',theirs:'cambió'});
 return {item,changes};
}
/** La ficha para volver a guardarla si ya no está en la biblioteca: sin vínculos a fichas que tampoco están. */
export function orphanFicha(mine:FichaItem,items:readonly {id:string;kind:string}[]):FichaItem{
 return {...mine,compatibleIds:mine.compatibleIds.filter(id=>items.some(row=>row.id===id&&row.kind==='edge')),variantOf:mine.variantOf&&items.some(row=>row.id===mine.variantOf)?mine.variantOf:null};
}

// --- 0.8.54: biblioteca dañada -----------------------------------------------
export type DamagedFile={kind:'catalog'|'assets'|'states';backup:{name:string;savedAt:number;count:number}|null};
const damagedCopy={catalog:['La biblioteca de materiales está dañada','ficha','fichas'],assets:['La lista de texturas de la biblioteca está dañada','textura','texturas'],states:['La lista de fichas archivadas está dañada','ficha archivada','fichas archivadas']} as const;
export const damagedTitle=(file:DamagedFile)=>damagedCopy[file.kind][0];
export const damagedCount=(file:DamagedFile,count:number)=>`${count} ${damagedCopy[file.kind][count===1?1:2]}`;
export const backupDate=(savedAt:number)=>new Date(savedAt).toLocaleString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});

// --- 0.8.56: «Cambiar por otro…» ---------------------------------------------
type ChangeRef={id:string;name:string;kind:string};
export type SkippedPieces={reason:string;count:number;pieces:{id:string;name:string;furniture:string}[]};
export type ChangePreview={token?:string;from:ChangeRef;to:ChangeRef|null;pieceCount:number;furnitureCount:number;furniture:{id:string;name:string;pieces:number;changing:number}[];
 edges:{id:string;name:string;pieces:number}[];skipped:SkippedPieces[];skippedCount:number;warnings:string[]};
export type ChangeChoices={label:string;items:FichaItem[]}[];
const byName=(a:FichaItem,b:FichaItem)=>a.name.localeCompare(b.name,'es',{numeric:true});
function choices(items:FichaItem[],near:ReadonlySet<string>,label:string,rest:string):ChangeChoices{
 return [{label,items:items.filter(item=>near.has(item.id)).sort(byName)},{label:rest,items:items.filter(item=>!near.has(item.id)).sort(byName)}].filter(group=>group.items.length);
}
/** Por cuáles se puede cambiar: del mismo tipo, sin las archivadas ni la propia; las del proyecto primero. */
export function changeTargets(items:readonly FichaItem[],from:FichaItem,archived:ReadonlySet<string>,near:ReadonlySet<string>):ChangeChoices{
 return choices(items.filter(item=>item.kind===from.kind&&item.id!==from.id&&!archived.has(item.id)),near,'En este proyecto','Biblioteca del taller');
}
/** Los cantos para reemplazar uno que queda puesto; los compatibles con la placa nueva primero. No se elige ninguno. */
export function edgeTargets(items:readonly FichaItem[],edgeId:string,board:FichaItem|undefined,archived:ReadonlySet<string>):ChangeChoices{
 return choices(items.filter(item=>item.kind==='edge'&&item.id!==edgeId&&!archived.has(item.id)),new Set(board?.compatibleIds),`Compatibles con ${board?.name||'la placa'}`,'Otros cantos');
}
const pieces=(count:number)=>`${count} ${count===1?'pieza':'piezas'}`;
/** «Lateral, Puerta (Bajo M01); Regla y 3 más». */
export function skippedNames(row:SkippedPieces,limit=6):string{
 const shown=row.pieces.slice(0,limit),groups=new Map<string,string[]>();
 for(const piece of shown)groups.set(piece.furniture,[...(groups.get(piece.furniture)||[]),piece.name]);
 const text=[...groups].map(([furniture,names])=>`${names.join(', ')}${furniture?` (${furniture})`:''}`).join('; ');
 return row.count>shown.length?`${text} y ${row.count-shown.length} más`:text;
}
export function changedNotice(result:ChangePreview):string{
 return `${pieces(result.pieceCount)} ${result.pieceCount===1?'pasó':'pasaron'} de «${result.from.name}» a «${result.to?.name||''}».${result.skippedCount?` ${pieces(result.skippedCount)} no ${result.skippedCount===1?'cambió':'cambiaron'}.`:''} Ctrl+Z en SketchUp lo deshace.`;
}
