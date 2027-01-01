// 0.9.3 «Tiradores y cerraduras»: si la obra lleva tiradores y cuál, y dónde va cada uno en su puerta o su frente. Las posiciones salen de
// las medidas de la hoja vista de frente (`x` desde su costado izquierdo, `y` desde su canto de abajo) y son las mismas que calcula
// handle_spot y lock_spot de hardware_plan.rb. Lógica pura: no pide nada a SketchUp.
import {HANDLE_TIP,handleFits,handleName,matchFicha,type HardwareCatalogItem} from './hardwareModel';

export type HandleColor='negro'|'aluminio';
export const HANDLE_COLORS:readonly HandleColor[]=['negro','aluminio'];
/** `edge`: del borde de la puerta al eje; `end`: del borde de arriba o de abajo al agujero más cercano (o al eje, si va acostado). `limit`: desde esa
 * altura del piso una puerta es de alacena, y hasta ahí, de bajo mesada. `tall`: a cuánto del piso va el centro en una puerta que pasa las dos.
 * `tip`: lo que la barra sigue después de cada agujero. */
export const HANDLE_RULES={edge:30,end:60,limit:1200,tall:1050,centers:128,tip:HANDLE_TIP} as const;
/** `end`: lo más cerca del canto de una cerradura; `top`: del borde de arriba de un cajón; `apart`: del agujero del tirador a su centro. */
export const LOCK_RULES={end:20,top:30,apart:35} as const;
/** Lo elegido para una pieza: `auto`, puesto con la herramienta en su lugar; `none`, sacado; un número, del canto de abajo de la pieza al
 * centro del tirador. */
export type HandlePlace='auto'|'top'|'bottom'|'none'|number;

// --- Qué tirador ------------------------------------------------------------------------------------------------
/** Lo que recuerda esta computadora. `named`: alguien eligió el color, y entonces se dice en la compra. */
export type HandlePrefs={on:boolean;catalogId:string|null;color:HandleColor;named?:boolean};
export const HANDLE_DEFAULTS:HandlePrefs={on:true,catalogId:null,color:'negro'};
/** Lo que se usa en las cuentas y en el dibujo. `centers`: entre agujeros; 0, de un solo tornillo. */
export type HandleChoice={on:boolean;item:HardwareCatalogItem|null;warning:string|null;centers:number;color:HandleColor;named:boolean};

const fold=(text:string)=>text.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const ONE_SCREW=/(?<![a-z0-9])(?:boton(?:es)?|pomos?|perillas?|(?:un|1)\s+(?:solo\s+)?(?:tornillo|agujero))(?![a-z0-9])/;
/** La distancia entre agujeros que dice el nombre: «cc 160», «160 c/c», «128 mm»; de botón, 0. Sin nada escrito, 128. */
export function centersOf(name:string):number{
  const text=fold(name),valid=(n:number)=>n>=32&&n<=1200,told=(n:number)=>n>=16&&n<=1200; // dicho con «cc», también los chicos
  if(ONE_SCREW.test(text))return 0;
  const said=/(?<![a-z0-9])(?:c\s*[/.-]?\s*c|entre\s*centros|centros)\s*[:.]?\s*(\d{2,4})(?!\d)/.exec(text)||/(?<![\d.,])(\d{2,4})\s*(?:mm)?\s*(?:c\s*[/.-]?\s*c|entre\s+centros)(?![a-z0-9])/.exec(text);
  if(said&&told(Number(said[1])))return Number(said[1]);
  const list=[...text.matchAll(/(?<![\d.,])(\d{2,4})\s*mm(?![a-z])/g)].map(m=>Number(m[1])).filter(valid);
  // Con dos medidas en mm (el largo y los agujeros), la de los agujeros va de 32 en 32.
  return list.find(n=>n%32===0)??list[0]??[...text.matchAll(/(?<![\w.,])(\d{2,4})(?![\w.,])/g)].map(m=>Number(m[1])).find(n=>valid(n)&&n>=64&&n%32===0)??HANDLE_RULES.centers;
}
/** El color que dice el nombre de la ficha. */
export function saysColor(name:string):HandleColor|undefined{
  const text=fold(name);
  return /(?<![a-z0-9])negr[oa]s?(?![a-z0-9])/.test(text)?'negro':/(?<![a-z0-9])(?:aluminio|anodizad[oa]s?|natural(?:es)?|platead[oa]s?|plata|cromad[oa]s?|niquel(?:ad[oa]s?)?|inox(?:idable)?|acero)(?![a-z0-9])/.test(text)?'aluminio':undefined;
}
/** Las fichas que se pueden elegir con ese color: las que lo dicen y las que no dicen ninguno. */
export const handlesOf=(items:readonly HardwareCatalogItem[],color:HandleColor)=>items.filter(item=>(saysColor(item.name)??color)===color);
/** La misma ficha en el otro color («Tirador barra 128 mm negro» y «… aluminio»), si hay una sola. */
export function sameInColor(items:readonly HardwareCatalogItem[],item:HardwareCatalogItem,color:HandleColor):HardwareCatalogItem|undefined{
  if((saysColor(item.name)??color)===color)return item;
  const bare=(name:string)=>fold(name).replace(/(?<![a-z0-9])(?:negr[oa]s?|mate|aluminio|anodizad[oa]s?|natural(?:es)?|platead[oa]s?|plata|cromad[oa]s?|niquel(?:ad[oa]s?)?|inox(?:idable)?|acero)(?![a-z0-9])/g,' ').replace(/[^a-z0-9]+/g,' ').trim();
  const found=items.filter(other=>saysColor(other.name)===color&&bare(other.name)===bare(item.name));return found.length===1?found[0]:undefined;
}
/** Las fichas de tirador de la biblioteca, por nombre. */
export const handleItems=(catalog:readonly HardwareCatalogItem[])=>catalog.filter(item=>item.kind==='hardware'&&handleName(item.name)).sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true}));
/** El tirador de la obra: la ficha elegida o, sin elegir, la única que hay (o la favorita), y si no, la única de ese color. */
export function handleChoice(prefs:HandlePrefs,catalog:readonly HardwareCatalogItem[]):HandleChoice{
  const items=handleItems(catalog);let item=prefs.catalogId?items.find(own=>own.id===prefs.catalogId):undefined,warning:string|null=null;
  if(!item){
    // Con el color elegido a mano, solo las de ese color: una favorita del otro no lo cambia.
    const pool=prefs.named?handlesOf(items,prefs.color):items,all=matchFicha([...pool],'handle',null),match=all.ficha||pool.length<2?all:matchFicha(handlesOf(pool,prefs.color),'handle',null);
    item=items.find(own=>own.id===match.ficha?.id);warning=item?null:pool.length>1?`${pool.length} fichas posibles: elegí el tirador arriba`:match.warning;
  }
  return {on:prefs.on,item:item??null,warning,centers:item?centersOf(item.name):HANDLE_RULES.centers,color:(item&&saysColor(item.name))??prefs.color,named:!!prefs.named};
}

const KEY='planos-santo.hardware.handles.v1';
export const HANDLES_CHANGED='planos-santo-handles-changed';
let session:HandlePrefs|undefined;
export function savedHandles():HandlePrefs{
  if(session)return session;
  try{
    const own=JSON.parse(globalThis.localStorage?.getItem(KEY)||'null') as Partial<HandlePrefs>|null;
    if(own&&typeof own==='object')return {on:own.on!==false,catalogId:typeof own.catalogId==='string'&&own.catalogId.length<=120?own.catalogId:null,color:own.color==='aluminio'?'aluminio':'negro',...(own.named===true?{named:true}:{})};
  }catch{/* sin almacenamiento o roto: lo de fábrica */}
  return HANDLE_DEFAULTS;
}
export function saveHandles(prefs:HandlePrefs){
  try{globalThis.localStorage.setItem(KEY,JSON.stringify(prefs));session=undefined;}catch{session=prefs;}
  globalThis.window?.dispatchEvent(new Event(HANDLES_CHANGED));
}

// --- Dónde va ---------------------------------------------------------------------------------------------------
export type LeafKind='door'|'drawer'|'lift'|'sliding';
/** `z`: del piso a su canto de abajo; `free`: el lado que se agarra; `hung`: el mueble va colgado aunque esté dibujado más abajo (`hangs`); `doubt`: podría ser un bajo. */
export type Leaf={kind:LeafKind;width:number;height:number;z:number;free:'left'|'right';hung:boolean;doubt?:boolean};
export type HandleSpot={x:number;y:number;/** La altura que daría sin elegir nada. */automatic:number;vertical:boolean;custom:boolean;issues:string[]};
const HUNG=/(?<![a-z0-9])(?:alacenas?|aere[oa]s?|colgantes?|colgad[oa]s?|superior(?:es)?|sobre\s*heladeras?)(?![a-z0-9])/;
export const hungName=(...names:readonly string[])=>names.some(name=>HUNG.test(fold(name)));
/** 0.9.4: lo que el nombre dice de un mueble de piso, aunque además diga «superior» o «alacena»; «sobre mesada» no cuenta. */
const LOW=/(?<![a-z0-9])(?:bajos?(?:\s*mesadas?)?|mesadas?|torres?|despenser[oa]s?|columnas?)(?![a-z0-9])/,OVER_TOP=/(?:sobre|encima\s+de|arriba\s+de)\s+(?:la\s+)?mesadas?/g;
const FRIDGE=/(?<![a-z0-9])sobre\s*heladeras?(?![a-z0-9])/,SUPPORT=/(?<![a-z0-9])(?:pat(?:it)?as?|zocalos?|banquinas?|mesadas?)(?![a-z0-9])/;
/** `floor`: hasta ahí un mueble arranca del piso; `deep`: más hondo que eso no parece una alacena. */
export const HUNG_RULES={floor:200,deep:450} as const;
/** 0.9.4: el nombre no manda sobre lo dibujado. Un mueble va colgado si el nombre lo dice y no dice también que es de piso. Si arranca del
 * piso puede ser una alacena dibujada sola: vale mientras no pase de `limit` de alto ni tenga patas, zócalo, banquina o mesada. `doubt`:
 * además es hondo como un bajo, y se avisa. Igual que `hangs` de hardware_plan.rb. */
export function hangs(name:string,own:{bottom:number;top:number;depth:number},pieces:readonly string[]):{hung:boolean;doubt:boolean}{
  if(!hungName(name)||LOW.test(fold(name).replace(OVER_TOP,' ')))return {hung:false,doubt:false};
  if(own.bottom>HUNG_RULES.floor)return {hung:true,doubt:false};
  const hung=own.top-own.bottom<=HANDLE_RULES.limit+.5&&!pieces.some(piece=>SUPPORT.test(fold(piece)));
  return {hung,doubt:hung&&own.depth>HUNG_RULES.deep&&!FRIDGE.test(fold(name))};
}
/** 0.9.4: avisos que también dice hardware_plan.rb. */
export const MIDDLE_LEAF='es la hoja del medio: un tirador que sobresale choca con la vecina; usá uno embutido';
const mm=(value:number)=>String(Math.round(value*10)/10).replace('.',',');
const standing=(kind:LeafKind)=>kind==='door'||kind==='sliding';

export function handleSpot(leaf:Leaf,centers:number,own?:HandlePlace):HandleSpot{
  const {kind,width,height,z}=leaf,{edge,end,limit,tall,tip}=HANDLE_RULES,vertical=standing(kind),reach=vertical?centers/2:0,middle=height/2,issues:string[]=[];
  // Lo que hace falta de alto para que entre a 60 de un borde.
  const fits=vertical?end+centers+tip<=height:end*2<=height,at=(where:'top'|'bottom')=>!fits?middle:where==='top'?height-end-reach:end+reach;
  // 0.9.4: una corrediza, igual que una puerta; y el nombre del mueble no manda sobre una puerta alta.
  const where=kind==='drawer'?'top':kind==='lift'||z>=limit-.5?'bottom':z+height>limit+.5?'tall':leaf.hung?'bottom':'top';
  const low=end+reach,high=height-end-reach,automatic=where==='tall'?low>high?middle:Math.min(Math.max(tall-z,low),high):at(where);
  let y=automatic,custom=false;
  if(own==='top'||own==='bottom'){y=at(own);custom=true;}
  else if(typeof own==='number'){
    if(own>=reach+tip&&own<=height-reach-tip){y=own;custom=true;}
    else issues.push('cambió la pieza y la altura escrita para el tirador ya no sirve; va en la automática');
  }
  const long=vertical?height:width,narrow=vertical&&width<edge*2;
  if(!handleFits(centers,long))issues.push(`el tirador de ${mm(centers)} mm no entra en ${mm(long)} mm: elegí uno más corto`);
  else if(vertical&&!fits&&typeof own!=='number')issues.push(`la puerta es baja y el tirador va al medio, no a ${end} mm del borde`);
  if(narrow)issues.push(`la puerta es angosta y el tirador va al centro, no a ${edge} mm del borde`);
  if(leaf.doubt&&!custom&&vertical&&where==='bottom'&&z<limit-.5)issues.push('por el nombre va colgado y el tirador va abajo: si es un bajo, elegí «Arriba»');
  return {x:!vertical||narrow?width/2:leaf.free==='left'?edge:width-edge,y,automatic,vertical,custom,issues};
}
/** Entre qué alturas puede ir el centro del tirador, desde el canto de abajo de la pieza. */
export const handleLimits=(leaf:Pick<Leaf,'kind'|'height'>,centers:number):[number,number]=>{const reach=(standing(leaf.kind)?centers/2:0)+HANDLE_RULES.tip;return [reach,leaf.height-reach];};
export const lockLimits=(height:number):[number,number]=>{const end=Math.min(LOCK_RULES.end,height/4);return [end,height-end];};

/** La cerradura: en una puerta, del lado que se agarra y al medio; si ahí está el tirador, corrida. En un cajón, centrada arriba. */
export function lockSpot(leaf:Leaf,own:true|number,handle:{x:number;y:number;centers:number}|null):HandleSpot{
  const {kind,width,height}=leaf,vertical=standing(kind),[low,high]=lockLimits(height),issues:string[]=[],reach=(handle?.centers??0)/2+LOCK_RULES.apart;
  let x=!vertical||width<HANDLE_RULES.edge*2?width/2:leaf.free==='left'?HANDLE_RULES.edge:width-HANDLE_RULES.edge;
  const middle=height/2,hits=(y:number)=>!!handle&&Math.abs(y-handle.y)<(vertical?reach:LOCK_RULES.apart-10)-.01;
  let automatic=vertical||height<LOCK_RULES.top*2?middle:kind==='lift'?LOCK_RULES.top:height-LOCK_RULES.top;
  if(vertical&&hits(automatic)){
    const up=handle!.y+reach,down=handle!.y-reach,can=(y:number)=>y>=low&&y<=high;
    // La que queda más cerca del medio; si da igual, arriba del tirador.
    automatic=can(up)&&(!can(down)||Math.abs(up-middle)<=Math.abs(down-middle)+.01)?up:can(down)?down:automatic;
  }
  let y=automatic,custom=false;
  if(typeof own==='number'){
    if(own>=low&&own<=high){y=own;custom=true;}
    else issues.push('cambió la pieza y la altura escrita para la cerradura ya no sirve; va en la automática');
  }
  if(hits(y)){
    const aside=handle!.x+reach;
    if(!vertical&&aside<=width-LOCK_RULES.end)x=aside;else issues.push('la cerradura choca con el tirador: cambiá la altura de uno de los dos');
  }
  return {x,y,automatic,vertical,custom,issues};
}
/** Los agujeros de un tirador en la hoja, vista de frente: dos, o uno si es de botón. */
export const handleHoles=({x,y,vertical}:Pick<HandleSpot,'x'|'y'|'vertical'>,centers:number):[number,number][]=>centers?[-centers/2,centers/2].map((d):[number,number]=>vertical?[x,y+d]:[x+d,y]):[[x,y]];
