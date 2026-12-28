// Reglas puras de la biblioteca y de la maderera. Ruby sigue siendo la validación que habilita exportar; acá solo se
// presenta. Desde 0.8.20 la maderera es la optimización por placa del proyecto y un TXT por placa: las reglas del pedido
// editable pieza por pieza (vista 2D, aplicar a otras, problemas en vivo) dejaron de mostrarse y se quitaron de la UI.
import {mm} from '../../lib/model';
import type {Catalog,CatalogItem,Geometry,OrderPlan,OrderRow} from './WorkshopPanel';

/** Origen del material de una cara, sin códigos internos. */
export const faceOrigin:Record<string,string>={painted_face:'Cara pintada',inherited_instance:'Heredado',unpainted:'Sin pintar'};
export const plural=(n:number,one:string,many:string)=>`${n} ${n===1?one:many}`;
const metres=new Intl.NumberFormat('es-AR',{minimumFractionDigits:3,maximumFractionDigits:3});
/** Metros lineales con tres decimales y coma decimal (1.234,567). */
export const formatMetres=(value:number)=>metres.format(value);
const measured=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)&&value>0;
/** Biblioteca v4 (0.8.20): espesores de una placa y anchos estándar de un canto, más su valor suelto si un registro viejo lo trae. */
type Lists={thicknessesMm?:number[];widthsMm?:number[]};
const listOf=(list:number[]|undefined,single:number|null|undefined)=>[...new Set([...(Array.isArray(list)?list.filter(value=>measured(value)):[]),...(measured(single)?[single as number]:[])])].sort((a,b)=>a-b);
export const thicknessesOf=(item:Pick<CatalogItem,'thicknessMm'>&Lists)=>listOf(item.thicknessesMm,item.thicknessMm);
export const widthsOf=(item:Pick<CatalogItem,'widthMm'>&Lists)=>listOf(item.widthsMm,item.widthMm);
/** «18 mm», «15 y 18 mm» o, con más de dos, «3 a 25 mm» (el rótulo entra en las tablas angostas). */
const measures=(list:number[])=>list.length>2?`${mm(list[0])} a ${mm(list[list.length-1])} mm`:list.length===2?`${mm(list[0])} y ${mm(list[1])} mm`:`${mm(list[0])} mm`;
/** «Nombre · SKU · 15 y 18 mm» sin huecos cuando falta un dato. Los cantos muestran sus anchos. */
export function materialLabel(item:Pick<CatalogItem,'name'|'sku'|'kind'|'thicknessMm'|'widthMm'>&Lists){
 const widths=widthsOf(item),thicknesses=thicknessesOf(item);
 const size=item.kind==='edge'?(widths.length?`ancho ${measures(widths)}`:'ancho sin cargar'):(thicknesses.length?measures(thicknesses):'espesor sin cargar');
 return `${item.name.trim()||'Sin nombre'} · ${item.sku.trim()||'Sin SKU'} · ${size}`;
}
/** Datos que le faltan a una ficha para usarla en Maderera (mismo criterio que CatalogStore.missing). Placa: SKU, algún espesor, largo, ancho y veta. Canto: algún ancho. */
export function catalogMissing(item:Pick<CatalogItem,'kind'|'sku'|'thicknessMm'|'widthMm'|'lengthMm'|'grain'>&Lists):string[]{
 if(item.kind==='hardware')return [];
 if(item.kind==='sheet')return [...(item.sku.trim()?[]:['SKU']),...(thicknessesOf(item).length?[]:['espesor']),...(measured(item.lengthMm)?[]:['largo']),...(measured(item.widthMm)?[]:['ancho']),...(item.grain===true||item.grain===false?[]:['veta'])];
 if(item.kind==='edge')return widthsOf(item).length?[]:['ancho'];
 return ['tipo'];
}
export const catalogComplete=(item:Parameters<typeof catalogMissing>[0])=>catalogMissing(item).length===0;
/** «Ficha completa» o «Falta: SKU, veta». */
export const completeness=(item:Parameters<typeof catalogMissing>[0])=>{const missing=catalogMissing(item);return missing.length?`Falta: ${missing.join(', ')}`:'Ficha completa';};
/** Base y altura de la pieza, las mismas que van al TXT: las de corte si se cargaron explícitas, si no las del modelo según los ejes. */
export function rowDimensions(row:Pick<OrderRow,'axes'|'dimensionRule'|'cutBase'|'cutHeight'>,geometry:Pick<Geometry,'lengths'>):[number,number]|null{
 if(row.dimensionRule==='explicit_cut')return row.cutBase&&row.cutHeight&&row.cutBase>0&&row.cutHeight>0?[row.cutBase,row.cutHeight]:null;
 return row.axes?[geometry.lengths[row.axes[0]],geometry.lengths[row.axes[1]]]:null;
}
/** 0.8.26 · Veta por pieza: largo = medida a lo largo de la veta. Con placa con veta, la base del TXT y de la optimización
 * tiene que ser el eje de veta de la pieza (`grainAxis` de la geometría, Grain en Ruby). Motivo si no lo es, o null. */
export function grainBaseBlock(row:Pick<OrderRow,'axes'>,geometry:Pick<Geometry,'lengths'>&{grainAxis?:number|null},board:Pick<CatalogItem,'grain'>|undefined):string|null{
 if(board?.grain!==true||typeof geometry.grainAxis!=='number'||!row.axes)return null;
 return row.axes[0]===geometry.grainAxis?null:'La base de la pieza no sigue su veta: tocá «Actualizar desde el modelo» en Maderera (la veta se elige en Piezas).';
}
/** Motivo por el que no se puede girar la pieza (rota 1), o null: solo placas sin veta y con cantos simétricos. */
export function rotationBlock(row:Pick<OrderRow,'edgeMap'>,board:CatalogItem|undefined){
 if(board&&board.grain!==false)return board.grain?'La placa tiene veta: mantené la orientación (rota 0).':'La ficha de la placa no tiene la veta cargada: mantené la orientación (rota 0).';
 if(new Set(row.edgeMap).size>1)return 'Los cantos son asimétricos: mantené la orientación (rota 0).';
 return null;
}
/** Ancho de rollo que se usa en una placa: el estándar más angosto que cubre el espesor; si ninguno cubre, el mayor (como SupplierOrder#board_edges). */
export function edgeWidthFor(item:Pick<CatalogItem,'widthMm'>&Lists,thicknessMm:number|undefined):number|null{
 const widths=widthsOf(item);return widths.find(width=>thicknessMm===undefined||width+0.1>=thicknessMm)??widths[widths.length-1]??null;
}
export type EdgeTotal={id:string;label:string;sku:string;widthMm:number|null;metres:number;sides:number;pieces:number};
/**
 * Metros de canto del proyecto, con la misma regla que Ruby: lados 0-1 suman la base y 2-3 la altura de la pieza.
 * 0.8.49: una fila por canto y ancho de rollo (22 mm para 18, 45 mm para 25: son rollos distintos). Con `boards`, el
 * espesor es el de la placa y solo suman las piezas que van a una placa, así el total es la suma de los detalles; los
 * cantos de las piezas que quedaron fuera vuelven aparte en `outside`.
 */
export function edgeTotals(plan:Pick<OrderPlan,'rows'|'geometry'>,catalog:Catalog,boards?:{thicknessMm:number;rowIds:string[]}[]){
 const lines=new Map<string,EdgeTotal>(),pieceIds=new Map<string,Set<string>>(),products:string[]=[];let missing=0,unassigned=0,outside:{pieces:number;metres:number}|undefined;
 const thickness=boards&&new Map(boards.flatMap(board=>board.rowIds.map(id=>[id,board.thicknessMm] as const)));
 for(const row of plan.rows){
  if(!row.include||!row.edgeMap.some(v=>v>0))continue;
  const geometry=plan.geometry[row.id],size=geometry&&rowDimensions(row,geometry);
  if(!size){missing++;continue;}
  const depth=thickness?thickness.get(row.id):row.axes?geometry.lengths[3-row.axes[0]-row.axes[1]]:undefined,out=!!thickness&&depth===undefined;
  let lacking=false,left=0;
  row.edgeMap.forEach((role,index)=>{
   if(role<1)return;const id=role===1?row.principalId:row.secondaryId,item=id?catalog.items.find(i=>i.id===id):undefined;
   if(!id||!item){lacking=true;return;}
   const metres=(index<2?size[0]:size[1])/1000;if(out){left+=metres;return;}
   const widthMm=edgeWidthFor(item,depth),key=`${id}|${widthMm}`,ids=pieceIds.get(key)??new Set<string>();
   const line=lines.get(key)??{id,label:`${item.name.trim()||'Sin nombre'} · ${widthMm===null?'ancho sin cargar':`ancho ${mm(widthMm)} mm`}`,sku:item.sku.trim()||'Sin SKU',widthMm,metres:0,sides:0,pieces:0};
   if(!products.includes(id))products.push(id);
   line.metres+=metres;line.sides++;ids.add(row.id);line.pieces=ids.size;pieceIds.set(key,ids);lines.set(key,line);
  });
  if(lacking)unassigned++;
  if(left)outside={pieces:(outside?.pieces??0)+1,metres:(outside?.metres??0)+left};
 }
 // Los anchos de un mismo canto van juntos, del más angosto al más ancho.
 const sorted=[...lines.values()].sort((a,b)=>products.indexOf(a.id)-products.indexOf(b.id)||(a.widthMm??0)-(b.widthMm??0));
 return {lines:sorted,missing,unassigned,...(outside?{outside}:{})};
}
/** Metros enteros de canto a comprar (la unidad en que se vende), sin margen de desperdicio. */
export const edgeToBuy=(metres:number)=>metres>0?Math.ceil(metres-1e-9):0;
/**
 * 0.8.44 (SAL-07) · Sobrante de canto. General: la canteadora deja un sobrante en cada tira (cada lado con canto es una
 * tira), así que se suman `edgeExtraMm` por lado. Experto conserva su margen del 15 % sobre los metros netos.
 */
export type EdgeAllowance={kind:'strip';mm:number}|{kind:'percent';factor:number};
export const edgeWithAllowance=(line:Pick<EdgeTotal,'metres'|'sides'>,allowance:EdgeAllowance)=>allowance.kind==='strip'?line.metres+line.sides*allowance.mm/1000:line.metres*allowance.factor;
/** «+30 mm por tira» o «+15 %»: cómo se calculó la columna «Con sobrante». */
export const allowanceText=(allowance:EdgeAllowance)=>allowance.kind==='strip'?`+${mm(allowance.mm)} mm por tira`:`+${Math.round((allowance.factor-1)*100)} %`;
/** 0.8.58: módulo que está en más de un mueble (OrderProposal.repeated_modules): sus códigos se repiten y no van en el TXT. */
export type RepeatedModule={module:string;furniture:string[]};
const joined=(list:string[],max=3)=>list.length>max?`${list.slice(0,max).join(', ')} y ${list.length-max} más`:list.length>1?`${list.slice(0,-1).join(', ')} y ${list[list.length-1]}`:list.join('');
/** Un solo aviso para Maderera, o '' si no hay repetidos. Los muebles copiados sin cambiar el nombre se cuentan juntos. */
export function moduleRepeatText(modules:readonly RepeatedModule[]|undefined):string{
 if(!modules?.length)return '';
 const furniture=(m:RepeatedModule)=>{const count=new Map<string,number>();for(const name of m.furniture){const text=name.trim()||'Sin nombre';count.set(text,(count.get(text)||0)+1);}
  const list=[...count],rest=list.slice(3).reduce((sum,[,n])=>sum+n,0),names=list.slice(0,3).map(([name,n])=>n>1?`${name} ×${n}`:name);return rest?`${names.join(', ')} y ${rest} más`:joined(names);};
 if(modules.length===1){const [m]=modules,n=m.furniture.length;return `${m.module} está en ${n} muebles (${furniture(m)}): sus piezas salen en el TXT sin código. ${n===2?'Cambiale el módulo a uno':'Dejá uno solo con ese módulo'} en Muebles.`;}
 return `Hay ${modules.length} módulos repetidos: ${joined(modules.map(m=>`${m.module} (${furniture(m)})`))}. Las piezas de esos muebles salen en el TXT sin código. Cambiá los repetidos en Muebles.`;
}
// --- Corte de la seccionadora (0.8.20) -------------------------------------------------------------------------
/** Campos simples que reemplazan al perfil de maderera, con los mismos rangos que aceptaba el perfil. */
export const cutFields={kerfMm:{label:'Disco (kerf) mm',short:'Disco',range:[0,10]},trimMm:{label:'Refilado por lado mm',short:'Refilado',range:[0,50]},edgeExtraMm:{label:'Sobrante de canto por tira mm',short:'Sobrante de canto',range:[0,200]}} as const;
export type CutField=keyof typeof cutFields;
/** 0.8.49: cómo se escribe un ajuste en su campo (4,4). */
export const cutText=(value:number)=>String(value).replace('.',',');
/** Lo escrito en un ajuste, con coma o punto decimal; null si está vacío, a medias o fuera de rango. */
export function readCutText(field:CutField,text:string):number|null{
 const clean=text.trim(),[min,max]=cutFields[field].range;if(!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(clean))return null;
 const value=Number(clean.replace(',','.'));return value>=min&&value<=max?value:null;
}
/**
 * Sugeridos para una seccionadora de maderera argentina: disco de 4 mm (sierra principal con incisor: de 3,2 a 4,4 mm;
 * 4 es lo habitual en los optimizadores y no subestima placas) y 10 mm de refilado por lado (el borde de fábrica de la
 * melamina viene golpeado). Sin girar: el TXT sale con rota 0, como hasta 0.8.19.
 * 0.8.44: 30 mm de sobrante de canto por tira (la canteadora deja de 2 a 5 cm por tira; antes General no sumaba nada).
 */
export const DEFAULT_CUT={kerfMm:4,trimMm:10,edgeExtraMm:30,allowRotate:false};
export type MaderaCut={kerfMm:number;trimMm:number;edgeExtraMm:number;allowRotate:boolean};
/** Lo guardado en esta computadora, o los sugeridos campo por campo si falta o es inválido. */
export function parseCut(raw:string|null):MaderaCut{
 let data:Record<string,unknown>={};try{const parsed=raw?JSON.parse(raw):null;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))data=parsed as Record<string,unknown>;}catch{/* inválido: sugeridos */}
 const value=(field:CutField)=>{const v=data[field],[min,max]=cutFields[field].range;return typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:DEFAULT_CUT[field];};
 return {kerfMm:value('kerfMm'),trimMm:value('trimMm'),edgeExtraMm:value('edgeExtraMm'),allowRotate:typeof data.allowRotate==='boolean'?data.allowRotate:DEFAULT_CUT.allowRotate};
}
