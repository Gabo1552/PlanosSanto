// Herrajes calculados por nombre (0.8.36): cada pieza llamada Puerta o Frente cajón lleva sus herrajes según las
// reglas del taller. Lógica pura sobre el listado de Piezas (nombres, cantidades y códigos) y los muebles generados
// (alto de la puerta y profundidad del mueble medidos con el frente confirmado). No toca el modelo.
import {Matrix4,Vector3} from 'three';
import {MANUAL_HARDWARE_MAX,MANUAL_HARDWARE_QUANTITY_MAX,bounds,plainMm,type Furniture,type ManualHardware} from '../../lib/model';
import {nameSuggestions} from '../../lib/nameSuggestions';
import {furnitureEnvelope} from '../../lib/scene';
import {SUPPORTS_PER_SHELF} from '../../lib/shelfHoles';
import {AMOUNT_DEFAULTS} from './amounts';
import {RAIL_PLACES,barFicha,barName,barOf,legFicha,legName,legOf,railArticle,railFicha,roundSection} from './bars';
import {leafPlace,openingRail,railLength,slidingOpening,type RailType} from './slidingRails';
import type {CutlistData,CutlistPiece} from './cutlistModel';
import type {HandleChoice,HandlePlace} from './handles';

/** Reglas del taller (a confirmar en uso real). Bisagras: hasta `upTo` mm de alto, `count` bisagras.
 * Correderas: el largo comercial más grande que entra en la profundidad del mueble menos `runnerMarginMm`
 * (frente y fondo) y que no supera el largo de la caja del cajón, si se puede medir (0.8.50). */
/** Los vértices de una pieza larga, en las dos medidas de su sección. */
const sectionPoints=({mesh}:Furniture['pieces'][number]):[number,number][]=>{
  const sizes=[0,1,2].map(i=>{const list=mesh.vertices.map(v=>v[i]);return Math.max(...list)-Math.min(...list);}),long=sizes.indexOf(Math.max(...sizes)),[u,v]=[0,1,2].filter(i=>i!==long);return mesh.vertices.map(p=>[p[u],p[v]]);
};
export const HARDWARE_RULES={
  // 0.8.61: criterio del taller: 3 hasta 1600. En las de más de 2000, 5, como indica el fabricante.
  hinges:[{upTo:900,count:2},{upTo:1600,count:3},{upTo:2000,count:4},{upTo:Infinity,count:5}],
  runnerLengthsMm:[300,350,400,450,500],
  runnerMarginMm:50,
  /** 0.8.55: lo que tiene que sobrar entre la cara interior del frente y el fondo (o el final de los laterales). Es lo que
   * queda de los 50 mm con frente y fondo de 18: en un mueble común no cambia nada, solo cuando sobresale una mesada,
   * hay puertas por delante o el fondo va corrido hacia adentro. */
  runnerBodyMarginMm:14,
  /** Laterales de la caja del cajón: tableros finos en el ancho que arrancan detrás del frente. */
  boxSideMaxMm:40,boxGapMm:60,
  /** 0.8.65: una corredera oculta puede ser más larga que su caja (según la marca, hasta 10 mm). */
  hiddenOverBoxMm:10,
  /** 0.8.66: lo que pide una oculta detrás del frente: su largo más 28 (Häfele Matrix UM A50: 450 → 478; la Dynapro
   * se arregla con 22). Vale el mayor, para no proponer una que no entra. */
  hiddenBodyMarginMm:28,
  /** 0.8.66: cuánto tapa la puerta del lateral (del canto de la puerta a la cara de adentro del lateral) para cada codo: desde
   * `full`, solapada; desde `half`, media solapa; menos, inserta. */
  elbowFullMm:12,elbowHalfMm:3,
} as const;

/** `support` (0.8.57): los soportes de los estantes marcados como regulables en Planos A4 (Furniture.shelfHoles). */
/** `leg` y `bar` (0.8.71): patas dibujadas y tramos de barrales, perfiles y golas (bars.ts); en la compra, los tramos son barras. */
/** `piston` (0.8.65): los pistones a gas de una puerta rebatible. */
/** `lock` (0.9.3): las cerraduras, que se ponen de a una. */
export type HardwareKind='hinge'|'runner'|'piston'|'handle'|'support'|'leg'|'bar'|'lock';
export type HardwareClose='common'|'soft';
export type RunnerType='telescopic'|'hidden';
export type PistonSides='both'|'left'|'right';
/** 0.8.66: codo de la bisagra: 0, puerta solapada; 9, media solapa; 18, inserta (criterio del taller). */
export type HingeElbow=0|9|18;
export const ELBOWS:readonly HingeElbow[]=[0,9,18];
/** `inset`: la puerta va metida entre los tableros. Una que va por delante y no tapa nada no se sabe cómo es: null. */
export const elbowFor=(coverMm:number,inset:boolean):HingeElbow|null=>coverMm>=HARDWARE_RULES.elbowFullMm?0:coverMm>=HARDWARE_RULES.elbowHalfMm?9:inset?18:null;
/** 0.8.67: fuerza de los pistones, en N, y los kilos que sostiene UNO según el alto de la puerta (Häfele, catálogo UK 9.276, puerta
 * solapada a 90°; la hoja 9.258 da lo mismo o más). Con dos, el doble. `density`: la melamina MDP de 18 está entre 630 y 680 kg/m³ y
 * la de MDF llega a 720: vale la mayor, con un tirador de 200 g. `thickest`: más que eso no es una hoja de melamina y no se pesa.
 * Igual que PISTON_KG de hardware_plan.rb. */
export const PISTON_FORCES=[60,80,100,120,150] as const;
export type PistonForce=typeof PISTON_FORCES[number];
const PISTON_KG={heights:[300,400,500,600],upTo:610,density:720,handle:.2,thickest:45,
  one:{60:[1.8,1.3,1,.9],80:[2.4,1.8,1.4,1.2],100:[3,2.2,1.8,1.5],120:[3.6,2.7,2.1,1.8],150:[4.1,3.2,2.3,2.1]} as Record<PistonForce,number[]>} as const;
/** Los kilos que sostienen `count` pistones de esa fuerza. Entre dos altos de la tabla se reparte el momento (kilos por alto), que es casi
 * constante; por debajo de 300, lo de 300. */
export function pistonHolds(force:PistonForce,doorMm:number,count:number):number{
  const {heights,one}=PISTON_KG,moments=heights.map((height,i)=>one[force][i]*height),tall=Math.max(doorMm,heights[0]),next=heights.findIndex(height=>height>=tall);
  const moment=next<0?moments[moments.length-1]:next===0?moments[0]:moments[next-1]+(moments[next]-moments[next-1])*(tall-heights[next-1])/(heights[next]-heights[next-1]);
  return moment/tall*count;
}
/** `force`: la que lleva; null, no hay una de la tabla que alcance o no se puede saber. `issues`: lo que hay que mirar de la fuerza. */
export type PistonLoad={kg:number|null;holdsKg:number|null;force:PistonForce|null;forceAuto:PistonForce|null;issues:string[]};
export function pistonLoad([tall,wide,thick]:readonly [number,number,number],count:number,chosen?:PistonForce,custom=false):PistonLoad{
  const kg=thick>PISTON_KG.thickest?null:tall*wide*thick*PISTON_KG.density/1e9+PISTON_KG.handle,known=tall<=PISTON_KG.upTo;
  const enough=(force:PistonForce,n:number)=>kg!=null&&pistonHolds(force,tall,n)>=kg,forceAuto=known?PISTON_FORCES.find(force=>enough(force,count))??null:null,force=chosen??forceAuto;
  const plain=(value:number)=>String(value/10).replace('.',','),weight=kg==null?'':plain(Math.ceil(kg*10-1e-6)),holds=(value:PistonForce,n:number)=>plain(Math.floor(pistonHolds(value,tall,n)*10+1e-6)),issues:string[]=[];
  if(kg==null)issues.push('la puerta no parece una hoja de melamina: elegí la fuerza del pistón según su peso');
  else if(known&&(force==null||!enough(force,count))){
    const most=force??150,said=`la puerta pesa unos ${weight} kg y ${count===1?'un pistón':'dos pistones'} de ${most} N ${count===1?'sostiene':'sostienen'} hasta ${holds(most,count)}`;
    issues.push(`${said}: ${forceAuto?`va de ${forceAuto} N`:count===1&&enough(150,2)?'poné dos':'hace falta otro elevador'}`);
  }
  if(custom&&force!=null)issues.push('la fuerza sale de las medidas de la ficha: con otras puntas, probá antes de agujerear');
  return {kg,holdsKg:force==null||!known?null:pistonHolds(force,tall,count),force,forceAuto,issues};
}
/** 0.8.65: cómo es el herraje de una puerta o de un cajón, por pieza. Se guarda en el modelo (HardwareModel.setups), lo elija la
 * herramienta o esta ventana. `height`: de la corredera, desde el canto de abajo del frente. `heights`: de las bisagras; vacío,
 * las automáticas aunque la guía tenga otras. `lift`: abre hacia arriba, con las bisagras arriba y pistones; `pistonAt`: sus
 * puntas en el lateral y en la puerta, desde el canto de arriba de la puerta. `codo` (0.8.66): el elegido a mano; vacío, el que sale
 * de cómo tapa la puerta. */
export type HardwareSetup={close?:HardwareClose;codo?:HingeElbow;runner?:RunnerType;height?:number;heights?:number[];lift?:true;pistons?:PistonSides;pistonAt?:[number,number];/** 0.8.67: la fuerza elegida a mano, en N; vacío, la que sale del peso. */force?:PistonForce;/** 0.9.3: la guía de un hueco de corredizas; sin elegir, de placard. */rail?:RailType;
  /** 0.9.3: dónde va el tirador (handles.ts) y si lleva cerradura: `true`, en su lugar; un número, del canto de abajo a su centro. */handle?:HandlePlace;lock?:true|number};
export type HardwareSetups=Record<string,HardwareSetup>;
/** Lo elegido para una puerta: por la pieza que la representa o, si no, por otra de las que la forman. */
export const setupOf=(setups:HardwareSetups,id:string,parts?:readonly string[]):HardwareSetup=>setups[id]||(parts||[]).map(part=>setups[part]).find(Boolean)||{};
/** 0.9.1: el cambio de una puerta de varias piezas, guardado entero en la que la representa; lo que tenían las otras se saca. */
export function movedSetup(setups:HardwareSetups,id:string,parts:readonly string[]=[],change:{[K in keyof HardwareSetup]?:HardwareSetup[K]|null}={}):Record<string,{[K in keyof HardwareSetup]?:HardwareSetup[K]|null}>{
  const empty=(part:string)=>Object.fromEntries(Object.keys(setups[part]).map(field=>[field,null])) as {[K in keyof HardwareSetup]?:null};
  return {...Object.fromEntries(parts.filter(part=>part!==id&&setups[part]).map(part=>[part,empty(part)])),[id]:{...(setups[id]?{}:setupOf(setups,id,parts)),...change}};
}
export type HardwareRole='door'|'drawer';
/** Ficha de la biblioteca (solo lo que se usa acá). */
export type HardwareCatalogItem={id:string;name:string;kind:string;sku?:string|null;supplier?:string|null;lengthMm?:number|null;favorite?:boolean};
export type HardwareFicha={id:string;name:string;sku:string|null};
/** Una fila del listado que lleva este herraje: `ids`, sus piezas físicas que lo llevan; `perPiece` por pieza, `quantity` en total.
 * `parts` (0.8.53): si la puerta está hecha de varias piezas, todas las que la forman, por la pieza de `ids` que la representa. */
export type HardwareSource={piece:CutlistPiece;ids:string[];perPiece:number;quantity:number;parts?:Record<string,string[]>};
/** 0.8.39: lo elegido en Piezas para cada pieza física (guardado en el modelo): puerta, frente de cajón o ninguno.
 * 0.8.63: o puerta corrediza (con la herramienta Herrajes): lleva tirador y rieles, no bisagras. Manda sobre el nombre. */
export type HardwareChoice=HardwareRole|'sliding'|'none';
/** 0.8.63: `part:<id>`: una pieza de la puerta o el frente `id`, tocada con la herramienta Herrajes: no lleva herrajes propios. */
export type HardwareRoles=Record<string,HardwareChoice|`part:${string}`>;
export const PART_OF='part:';
export type HardwareLine={key:string;kind:HardwareKind;name:string;unit:'u'|'par';lengthMm:number|null;quantity:number;
  ficha:HardwareFicha|null;warning:string|null;sources:HardwareSource[];
  /** 0.8.72: pistones de una fuerza elegida a mano que no sostienen alguna de sus puertas. */weak?:true;
  /** 0.8.71: de un tramo, la barra de donde sale. El nombre de la línea y el de su ficha dicen también el largo del tramo. */bar?:{article:string;material:string|null;/** 0.8.72: un riel de corrediza: su ficha es una sola barra aunque no diga la sección. */rail?:true}};
/** `withoutHandle` (0.8.55): puertas y frentes a los que se les sacó solo el tirador (Furniture.withoutHandle). */
export type HardwareResult={lines:HardwareLine[];notes:string[];withoutHandle?:HardwareSource[];/** 0.9.3: con el tirador de la obra dicho, todas las puertas y frentes. */fronts?:HardwareSource[];/** 0.9.4: las puertas con bisagras que no miran al frente marcado, y hacia dónde miran. */turns?:Record<string,Turn>;
  /** 0.9.4: las que van sin tirador automático: la hoja del medio de una corrediza (`middle`) o una donde no entra (`tight`). */noHandle?:Record<string,'middle'|'tight'>};

const word=(text:string)=>new RegExp(`(?<![\\p{L}\\p{N}])(?:${text})(?![\\p{L}\\p{N}])`,'iu');
const DOOR=word('Puertas?');
// 0.8.49: «Frente cajón», «Frente de cajón», «Frentes de cajones», «Frente caj», «Fte». «Contra frente» es la trasera.
const FRONT=new RegExp('(?<![\\p{L}\\p{N}])(?<!(?<![\\p{L}\\p{N}])contra[\\s_-]*)(?:Frentes?[\\s_-]+(?:de\\s+los\\s+|del?\\s+)?caj(?:[oó]n(?:es)?)?\\d*|Ftes?)(?![\\p{L}\\p{N}])','iu');
const INNER=word('Del\\s+Caj');
// 0.8.49: otra parte nombrada antes de «puerta» o «frente» («Refuerzo puerta», «Marco de la puerta»): la pieza solo los
// menciona. Un código con números en el medio corta («Placard fondo M1 Puerta» es una puerta).
const PARTS='refuerzos?|(?:contra)?marcos?|bastidor(?:es)?|travesa[ñn]os?|largueros?|parantes?|montantes?|list(?:[oó]n(?:es)?)?|laterales|lateral|lat|divisor(?:es)?|estantes?|est|pisos?|fondos?|traseras?|techos?|z[oó]calos?|vidrios?|espejos?|cantos?|tirador(?:es)?|manijas?|bisagras?|riel(?:es)?|gu[ií]as?|topes?|molduras?|cenefas?|jambas?|soportes?|suplementos?|tapajuntas?|fals[oa]s?|sin|entre';
const mention=(parts:string,target:string)=>word(`(?:${parts})(?:[\\s._-]+\\p{L}+)*[\\s._-]+(?:${target})`);
const DOOR_MENTION=mention(`${PARTS}|tapas?`,'Puertas?'),FRONT_MENTION=mention(PARTS,'Frentes?|Ftes?');
const SLIDING=word('corrediz[oa]s?|correderas?|deslizantes?');
// 0.8.53: la parte nombrada después de «puerta» («Puerta larguero izq», «Puerta panel»). «Puerta de vidrio» o «Puerta con
// marco» son la puerta entera. Un nombre así sigue siendo una puerta: doorSets junta las piezas que forman la misma.
const partAfter=(parts:string)=>word(`Puertas?(?:[\\s._-]+(?!(?:con|de|sin|para)[\\s._-])[\\p{L}\\d]+)*?[\\s._-]+(?:${parts})`);
const FRAME_PART=partAfter('largueros?|travesa[ñn]os?|peinazos?|parantes?|montantes?|(?:contra)?marcos?|bastidor(?:es)?|list[oó]n(?:es)?|molduras?|junquillos?|refuerzos?|tapajuntas?');
const FILL_PART=partAfter('panel(?:es)?|vidrios?|espejos?|tableros?|placas?|entrepa[ñn]os?|cuarter[oó]n(?:es)?');
const BACK=word('contra[\\s_-]*frentes?|traser[oa]s?|fondos?|respaldos?');
// SketchUp en Mac puede dar los acentos separados de la letra.
const plain=(name:string)=>name.normalize('NFC');
// 0.8.58: «Puerta fija», «Fte. cajón falso», «Puertas ciegas»: tapan y no se abren. Importa a qué palabra califica: en
// «Puerta con vidrio fijo», «Puerta de panel ciego» o «Frente cajón fondo falso» es otra cosa y la pieza se abre igual.
const STUCK=/^(?:fij|fals|cieg)([oa])s?$/,LINK=/^(?:con|sin|para|bajo|sobre|entre|tras|junto|y|e|o|en|a|por)$/,ARTICLE=/^(?:el|la|los|las|un|una)$/;
const SIDE=/^(?:\p{L}?\d+\p{L}?|izq\p{L}*|der|derech[oa]s?|sup|superior(?:es)?|inf|inferior(?:es)?|central(?:es)?|arriba|abajo)$/u;
const PART_NOUN=/^(?:molduras?|manijas?|bisagras?|persianas?|celosias?|varillas?|tablillas?|lamas?|rejillas?|mallas?|guias?|jambas?|cenefas?|bandejas?|traseras?|esquinas?|vidrios?|panel(?:es)?|espejos?|tableros?|(?:contra)?marcos?|bastidor(?:es)?|travesanos?|largueros?|parantes?|montantes?|fondos?|tirador(?:es)?|estantes?|zocalos?|liston(?:es)?|entrepanos?|cuarteron(?:es)?|soportes?|riel(?:es)?|topes?|refuerzos?|panos?|junquillos?|lateral(?:es)?|cantos?|pisos?|techos?|divisor(?:es)?|esquineros?|rincon(?:es)?)$/;
/** El nombre dice que esa puerta o ese frente no se abre (fijo, falso o ciego): no lleva herrajes ni se propone por la forma. */
export function neverOpens(name:string):boolean{
  const words=fold(name).match(/[\p{L}\p{N}]+/gu)||[],at=(re:RegExp)=>words.flatMap((w,i)=>re.test(w)?[i]:[]),found=at(/^(?:puertas?|ptas?|frentes?|ftes?)\d*$/),heads=found.length?found:at(/^caj(?:on(?:es)?)?\d*$/);
  return heads.some((head,k)=>{
    // «Puerta bajo frente falso»: el frente es otra pieza. «Frente de puerta fija» es la puerta.
    let before=head-1;while(ARTICLE.test(words[before]||''))before--;
    if(k&&(LINK.test(words[before]||'')||(/^del?$/.test(words[before]||'')&&/^p/.test(words[heads[k-1]]))))return false;
    if(/^fals[oa]s?$/.test(words[head-1]||''))return true;
    const feminine=/^p/.test(words[head]),end=heads[k+1]??words.length;let linked=false,other=false;
    for(let i=head+1;i<end;i++){
      const word=words[i],stuck=STUCK.exec(word);
      if(stuck){
        if(words[i+1]==='escuadra'||words[i-1]==='no'||words[i-1]==='semi')continue;
        // Mal concordado («Puerta fijo») vale si no hay otra palabra a la que pueda calificar.
        if((stuck[1]==='a')===feminine?!other:words.slice(head+1,i).every(w=>SIDE.test(w))&&(i+1>=words.length||SIDE.test(words[i+1])))return true;
      }else if(LINK.test(word))linked=true;
      else if(!SIDE.test(word)&&word.length>2&&/as?$/.test(word)===feminine&&(linked||PART_NOUN.test(word)))other=true;
    }
    return false;
  });
}
const isFront=(name:string)=>FRONT.test(plain(name))&&!FRONT_MENTION.test(plain(name))&&!neverOpens(name);
/** «Del Caj»: la delantera de la caja, detrás del frente. */
export const isInner=(name:string)=>INNER.test(plain(name));

/** Puerta o frente de cajón según el nombre de la pieza (con o sin obra y módulo delante). */
export function hardwareRole(name:string):HardwareRole|null{
  if(neverOpens(name))return null;
  if(DOOR.test(plain(name))&&!DOOR_MENTION.test(plain(name)))return 'door';
  if(isFront(name)||isInner(name))return 'drawer';
  return null;
}
/** Puerta corrediza por su nombre: lleva tirador pero no bisagras. */
export const slidingDoor=(name:string)=>SLIDING.test(plain(name));
export const hingeCount=(heightMm:number)=>HARDWARE_RULES.hinges.find(rule=>Math.round(heightMm)<=rule.upTo)!.count;
/** Largo de corredera para esa profundidad; null si no entra ni la más corta. */
export function runnerLength(depthMm:number):number|null{
  const room=Math.round(depthMm)-HARDWARE_RULES.runnerMarginMm;
  const fits=HARDWARE_RULES.runnerLengthsMm.filter(length=>length<=room);
  return fits.length?fits[fits.length-1]:null;
}

export type Ranges=Record<'alto'|'ancho'|'profundidad',number[]>;
/** Desde y hasta dónde va una pieza a lo alto, a lo ancho y en profundidad (crece hacia el frente) del mueble armado. */
function pieceRanges(f:Furniture,id:string,envelope=furnitureEnvelope(f)):Ranges|null{
  const piece=f.pieces.find(p=>p.id===id);
  if(!envelope||!piece)return null;
  const box=bounds(piece.mesh),matrix=new Matrix4().fromArray(piece.transform),range:Ranges={alto:[Infinity,-Infinity],ancho:[Infinity,-Infinity],profundidad:[Infinity,-Infinity]};
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
    const point=new Vector3(x,y,z).applyMatrix4(matrix);
    for(const axis of ['alto','ancho','profundidad'] as const){const d=point.dot(envelope.axes[axis]);range[axis][0]=Math.min(range[axis][0],d);range[axis][1]=Math.max(range[axis][1],d);}
  }
  return range;
}
/** Alto y ancho de una pieza en el mueble armado. */
function pieceExtent(f:Furniture,id:string):{alto:number;ancho:number}|null{
  const range=pieceRanges(f,id);
  return range&&{alto:range.alto[1]-range.alto[0],ancho:range.ancho[1]-range.ancho[0]};
}
const AXES=['alto','ancho','profundidad'] as const;
/** Desde y hasta dónde va un conjunto de piezas; null si no se puede medir ninguna. */
export function unionRanges(list:readonly (Ranges|null)[]):Ranges|null{
  const found=list.filter((r):r is Ranges=>!!r);
  return found.length?Object.fromEntries(AXES.map(axis=>[axis,[Math.min(...found.map(r=>r[axis][0])),Math.max(...found.map(r=>r[axis][1]))]])) as Ranges:null;
}
/** 0.8.53: puertas hechas de varias piezas (largueros, travesaños, panel, vidrio, molduras, dos placas pegadas). Junta las
 * que se tocan o se tapan; dos puertas vecinas siguen siendo dos: sus largueros van lado a lado y no se unen, un travesaño
 * no se une al larguero de al lado si su punta ya encuentra el propio, y dos hojas enteras solo son una si están pegadas
 * cara con cara. Devuelve los conjuntos de más de una pieza. */
export function doorSets(f:Furniture,doors:readonly string[],nameOf:(id:string)=>string):string[][]{
  if(doors.length<2)return [];
  const envelope=furnitureEnvelope(f);
  const items=doors.flatMap(id=>{
    const r=pieceRanges(f,id,envelope),name=plain(nameOf(id));if(!r)return [];
    const size=(axis:typeof AXES[number])=>r[axis][1]-r[axis][0],frame=FRAME_PART.test(name);
    return [{id,r,area:size('alto')*size('ancho'),group:id.slice(0,id.lastIndexOf('/')),kind:frame?'frame' as const:FILL_PART.test(name)?'fill' as const:'leaf' as const,upright:size('alto')>size('ancho')}];
  });
  type Item=typeof items[number];
  const overlap=(a:Item,b:Item)=>AXES.map(axis=>Math.min(a.r[axis][1],b.r[axis][1])-Math.max(a.r[axis][0],b.r[axis][0]));
  const middle=(item:Item,axis:'alto'|'ancho')=>item.r[axis][0]+item.r[axis][1];
  /** Cómo se encuentran un travesaño y un larguero: le tapa la punta (`cap`), le llega de costado (`butt`) o se cruzan. */
  function joint(rail:Item,stile:Item):'cap'|'butt'|'cross'|null{
    const [z,x,y]=overlap(rail,stile);
    return y<1?null:x>5&&z>5?'cross':x>5&&z>=-2?'cap':z>5&&x>=-2?'butt':null;
  }
  const frames=items.filter(item=>item.kind==='frame');
  /** `item` termina en la misma punta que `other`, del lado en que `other` está. */
  const flush=(item:Item,other:Item,axis:'alto'|'ancho')=>{const end=middle(other,axis)<middle(item,axis)?0:1;return Math.abs(item.r[axis][end]-other.r[axis][end])<=5;};
  // En las esquinas de una puerta pasa el travesaño o pasa el larguero, no los dos: si la punta ya tiene su encuentro, el
  // otro es la puerta de al lado (`butt`) o la de arriba o abajo (`cap`).
  function joined(rail:Item,stile:Item){
    const kind=joint(rail,stile);
    if(kind==='butt'){const end=middle(stile,'ancho')<middle(rail,'ancho');return !frames.some(own=>own.upright&&joint(rail,own)==='cap'&&flush(rail,own,'ancho')&&middle(own,'ancho')<middle(rail,'ancho')===end);}
    if(kind==='cap'){const end=middle(rail,'alto')<middle(stile,'alto');return !frames.some(own=>!own.upright&&joint(own,stile)==='butt'&&flush(stile,own,'alto')&&middle(own,'alto')<middle(stile,'alto')===end);}
    return kind==='cross';
  }
  function same(a:Item,b:Item){
    const [z,x,y]=overlap(a,b);
    const shared=x>0&&z>0?x*z:0;
    // Dos placas de la misma puerta, pegadas cara con cara; si se atraviesan están mal ubicadas y siguen siendo dos.
    if(Math.abs(y)<=1&&shared>=Math.max(a.area,b.area)*.9)return true;
    if(a.kind!=='frame'&&b.kind!=='frame'&&a.kind===b.kind)return false;
    // Una encima de la otra: un vidrio en su marco, una moldura sobre la hoja.
    if(y>=-10&&shared>=Math.min(a.area,b.area)*.5)return true;
    if(a.kind==='leaf'||b.kind==='leaf'||(a.kind===b.kind&&a.upright===b.upright))return false;
    if(a.kind===b.kind)return a.upright?joined(b,a):joined(a,b);
    // Un vidrio puede entrar con juego en su marco si están en el mismo grupo. El marco lo sostiene a los costados y arriba
    // o abajo; uno que solo toca de un lado es otra puerta.
    const fill=a.kind==='fill'?a:b,play=a.group===b.group&&a.group!==f.id?5:2;
    if(y<1||!((x>5&&z>=-play)||(z>5&&x>=-play)))return false;
    const around=frames.map(own=>overlap(fill,own)).filter(([oz,ox,oy])=>oy>=1&&oz>=-5&&ox>=-5);
    return around.some(([oz,ox])=>ox>5&&oz<=5)&&around.some(([oz,ox])=>oz>5&&ox<=5);
  }
  const set=items.map((_,i)=>i),root=(i:number):number=>set[i]===i?i:(set[i]=root(set[i]));
  items.forEach((a,i)=>items.slice(0,i).forEach((b,j)=>{if(same(a,b))set[root(i)]=root(j);}));
  const found=new Map<number,string[]>();
  items.forEach((item,i)=>{const key=root(i);found.set(key,[...(found.get(key)||[]),item.id]);});
  return [...found.values()].filter(ids=>ids.length>1);
}
type RangesOf=(id:string)=>Ranges|null;
/** Mide cada pieza una sola vez. */
export function measurer(f:Furniture):RangesOf{
  const envelope=furnitureEnvelope(f),known=new Map<string,Ranges|null>();
  return id=>{if(!known.has(id))known.set(id,pieceRanges(f,id,envelope));return known.get(id)!;};
}
// Piezas de la caja del cajón por su nombre: «Lateral cajón», «Lat Caj», «Del Caj».
export const DRAWER_BOX=/caj(?:[oó]n(?:es)?)?(?![\p{L}\p{N}])/iu;
/** 0.9.3: «Divisor cajones», de más alto que cualquier caja, es un tablero del mueble. Igual que box_piece? de hardware_plan.rb. */
const BOX_TALLEST=450,UPRIGHT=/(?<![\p{L}\p{N}])(?:divis(?:or(?:es)?|i[oó]n(?:es)?)|tabiques?|parantes?|montantes?)(?![\p{L}\p{N}])/iu;
const boxPiece=(name:string,r:Ranges|null)=>DRAWER_BOX.test(plain(name))&&!(r&&r.alto[1]-r.alto[0]>BOX_TALLEST&&UPRIGHT.test(plain(name)));
/** Largo de la caja de un cajón, medido en sus dos laterales: tableros finos en el ancho, dentro del alto y el ancho del
 * frente, que arrancan detrás de él. null si no se ven los dos costados. */
const drawerBoxLength=(f:Furniture,id:string,nameOf:(id:string)=>string,rangesOf:RangesOf)=>drawerBox(f,id,nameOf,rangesOf)?.length??null;
/** 0.8.66: la caja entera, para compararla con lo que pide la corredera: sus dos laterales y su largo. */
export type DrawerBox={length:number;left:Ranges;right:Ranges};
/** 0.9.3: se busca en el grupo del frente y después en los de afuera: por el nombre («Lateral cajón») o por la forma, dos costados
 * iguales con un fondo o una trasera entre los dos y el lugar de una corredera hasta el cuerpo, o solos en un grupo no más alto que
 * el frente. Dos parantes debajo de un estante no lo son. Igual que drawer_box de hardware_plan.rb. */
export function drawerBox(f:Furniture,id:string,nameOf:(id:string)=>string,rangesOf:RangesOf=measurer(f)):DrawerBox|null{
  const front=rangesOf(id),direct=id.slice(0,id.lastIndexOf('/')+1);
  if(!front)return null;
  const {boxSideMaxMm:thin,boxGapMm:gap}=HARDWARE_RULES,size=([from,to]:number[])=>to-from,middle=([from,to]:number[])=>(from+to)/2,over=(a:number[],b:number[])=>Math.min(a[1],b[1])-Math.max(a[0],b[0]);
  const boards=f.pieces.flatMap(p=>{const r=p.id===id?null:rangesOf(p.id);return r?[{id:p.id,r}]:[];});
  const all=boards.flatMap(({id:other,r})=>{
    if(size(r.ancho)>thin||size(r.profundidad)<100||r.profundidad[1]>front.profundidad[1]+1||r.profundidad[1]<front.profundidad[0]-gap)return [];
    if(over(front.alto,r.alto)<size(r.alto)*.6)return [];
    if(r.ancho[0]<front.ancho[0]-thin||r.ancho[1]>front.ancho[1]+thin)return [];
    return [{id:other,named:boxPiece(nameOf(other),r),left:middle(r.ancho)<middle(front.ancho),length:size(r.profundidad),r}];
  });
  type Side=typeof all[number];
  // De cada lado, el más largo (un separador adentro del cajón es más corto que su lateral).
  const measure=(found:Side[]):DrawerBox|null=>{
    const [left,right]=[true,false].map(side=>found.filter(s=>s.left===side).sort((a,b)=>Math.abs(a.length-b.length)>.5?b.length-a.length:side?a.r.ancho[0]-b.r.ancho[0]:b.r.ancho[1]-a.r.ancho[1])[0]);
    return left&&right?{length:Math.min(left.length,right.length),left:left.r,right:right.r}:null;
  };
  const alike=(a:Side,b:Side)=>(['alto','profundidad'] as const).every(axis=>[0,1].every(i=>Math.abs(a.r[axis][i]-b.r[axis][i])<=3));
  /** Una pieza que va de un costado al otro, sin pasarse: el fondo, la trasera o el contrafrente. */
  const tied=(a:Side,b:Side)=>boards.some(({r})=>r!==a.r&&r!==b.r&&r.ancho[0]>=a.r.ancho[0]-1&&r.ancho[1]<=b.r.ancho[1]+1&&over(r.ancho,[a.r.ancho[1],b.r.ancho[0]])>=(b.r.ancho[0]-a.r.ancho[1])*.8
    &&r.alto[0]>=a.r.alto[0]-25&&r.alto[1]<=a.r.alto[1]+3&&r.profundidad[0]>=a.r.profundidad[0]-25&&r.profundidad[1]<=a.r.profundidad[1]+25);
  /** De ese lado queda el lugar de una corredera hasta un tablero más alto que la caja. */
  const aired=(side:Side,sign:1|-1)=>boards.some(({r})=>{const air=sign<0?side.r.ancho[0]-r.ancho[1]:r.ancho[0]-side.r.ancho[1];
    return air>=4&&air<=50&&size(r.ancho)<=thin&&size(r.profundidad)>=100&&r.alto[1]>=side.r.alto[1]-1&&r.alto[0]<=side.r.alto[0]+1&&size(r.alto)>size(side.r.alto)+3&&over(r.profundidad,side.r.profundidad)>=side.length*.5;});
  const low=(group:string)=>{const whole=unionRanges(boards.filter(b=>b.id.startsWith(group)).map(b=>b.r));return !!whole&&size(whole.alto)<=size(front.alto)+6;};
  /** El grupo más chico donde están los dos. */
  const shared=(a:string,b:string)=>{let end=0;for(let i=0;i<a.length&&a[i]===b[i];i++)if(a[i]==='/')end=i+1;return a.slice(0,end);};
  const shaped=(found:Side[]):DrawerBox|null=>{
    const pairs=found.filter(s=>s.left).flatMap(a=>found.filter(b=>!b.left&&alike(a,b)&&tied(a,b)).map(b=>({a,b,sure:aired(a,-1)&&aired(b,1),group:shared(a.id,b.id)})))
      .filter(({sure,group})=>sure||(group.length>f.id.length+1&&low(group))).sort((p,q)=>Number(q.sure)-Number(p.sure)||(q.b.r.ancho[1]-q.a.r.ancho[0])-(p.b.r.ancho[1]-p.a.r.ancho[0]));
    return pairs.length?measure([pairs[0].a,pairs[0].b]):null;
  };
  for(let level=direct;level.length>f.id.length;level=level.slice(0,level.lastIndexOf('/',level.length-2)+1)){
    const near=all.filter(side=>side.id.startsWith(level)),found=measure(near.filter(side=>side.named))??shaped(near)??(level===direct&&level.length>f.id.length+1?measure(near):null);
    if(found)return found;
  }
  return null;
}
/** 0.8.55: lugar para la corredera, de la cara interior de ese frente hasta el fondo o, sin él, hasta donde terminan los
 * laterales. Los laterales (o divisores) son los tableros finos al borde del frente que llegan hasta él; no los de la caja
 * del cajón, que quedan más bajos que el frente o tienen otro tablero por fuera. El fondo va de lateral a lateral, a
 * diferencia de la trasera del cajón. null si no se ven los dos laterales: ahí decide la profundidad total. `skip`: piezas
 * que no son del cuerpo. */
export function bodyRoom(f:Furniture,id:string,nameOf:(id:string)=>string,rangesOf:RangesOf,skip:(id:string)=>boolean=()=>false):number|null{
  const front=rangesOf(id);if(!front)return null;
  const {boxSideMaxMm:thin,boxGapMm:gap}=HARDWARE_RULES,size=([from,to]:number[])=>to-from,inner=front.profundidad[0],middle=(front.ancho[0]+front.ancho[1])/2;
  const beside=(r:Ranges)=>Math.min(front.alto[1],r.alto[1])-Math.max(front.alto[0],r.alto[0]);
  const body=f.pieces.filter(p=>p.id!==id&&!skip(p.id)&&!boxPiece(nameOf(p.id),rangesOf(p.id))).flatMap(p=>{const r=rangesOf(p.id);return r?[r]:[];});
  const upright=body.filter(r=>size(r.ancho)<=thin&&beside(r)>=size(front.alto)*.6);
  /** Un costado: `face`, a qué distancia del medio del frente está su cara interior; `end`, dónde termina atrás. */
  const side=(sign:1|-1)=>{
    const near=(r:Ranges)=>sign>0?r.ancho[0]-middle:middle-r.ancho[1],far=(r:Ranges)=>near(r)+size(r.ancho),edge=size(front.ancho)/2;
    const found=upright.filter(r=>size(r.profundidad)>=100&&r.profundidad[1]>=inner-gap&&r.profundidad[0]<=inner-100&&near(r)>=edge-45&&near(r)<=edge+gap
      &&!(r.alto[0]>=front.alto[0]+3&&r.alto[1]<=front.alto[1]-3)).sort((a,b)=>near(a)-near(b));
    let own=found[0];if(!own)return null;
    // Un tablero más afuera, sin tocarlo y todavía al borde del frente: el de adentro es de la caja.
    for(const r of found)if(near(r)>far(own)+2.5&&near(r)<=edge+4)own=r;
    return {face:near(own),end:Math.min(...upright.filter(r=>Math.abs(near(r)-near(own))<=3).map(r=>r.profundidad[0]))};
  };
  const left=side(-1),right=side(1);if(!left||!right)return null;
  const backs=body.filter(r=>size(r.profundidad)<=thin&&r.profundidad[1]<=inner-100&&beside(r)>=size(front.alto)*.5&&r.ancho[0]<=middle-left.face+2&&r.ancho[1]>=middle+right.face-2);
  return inner-Math.max(left.end,right.end,...backs.map(r=>r.profundidad[1]));
}
/** 0.9.3: el hueco donde corre una hoja corrediza (`parts`: las piezas que la forman); null si no se puede medir. */
export function openingOf(f:Furniture,id:string,parts:readonly string[]|undefined,nameOf:(id:string)=>string,rangesOf:RangesOf=measurer(f)){
  const own=parts||[id],front=unionRanges(own.map(part=>rangesOf(part)));
  return front?slidingOpening(front,own,f.pieces.flatMap(p=>{const r=rangesOf(p.id);return r?[{id:p.id,r,box:boxPiece(nameOf(p.id),r)}]:[];})):null;
}
/** 0.9.4: dónde queda una hoja corrediza en su hueco (`leafPlace`), con las mismas piezas que `openingOf`. */
export function leafPlaceOf(f:Furniture,id:string,parts:readonly string[]|undefined,nameOf:(id:string)=>string,rangesOf:RangesOf=measurer(f)){
  const own=parts||[id],front=unionRanges(own.map(part=>rangesOf(part)));
  return front?leafPlace(front,own,f.pieces.flatMap(p=>{const r=rangesOf(p.id);return r?[{id:p.id,r,box:boxPiece(nameOf(p.id),r)}]:[];})):null;
}
/** 0.8.67: alto, ancho y espesor de una hoja, para pesarla. */
export const leafSize=(r:Ranges):[number,number,number]=>[r.alto[1]-r.alto[0],r.ancho[1]-r.ancho[0],r.profundidad[1]-r.profundidad[0]];
/** 0.8.66: los laterales y divisores del cuerpo, donde se atornillan bisagras, correderas y pistones; no los de la caja del cajón. */
export const bodyPanels=(f:Furniture,nameOf:(id:string)=>string,rangesOf:RangesOf=measurer(f))=>f.pieces.filter(p=>!boxPiece(nameOf(p.id),rangesOf(p.id))).flatMap(p=>{
  const r=rangesOf(p.id);return r&&r.ancho[1]-r.ancho[0]<=HARDWARE_RULES.boxSideMaxMm&&r.alto[1]-r.alto[0]>100&&r.profundidad[1]-r.profundidad[0]>100?[{id:p.id,r}]:[];});
const HINGE_REACH=10,HINGE_SETBACK=30;
/** De qué lado van las bisagras de una puerta y con qué codo, según cuánto tapa ahí del lateral (null si no hay lateral). `saved` y
 * `chosen`: el lado guardado y el elegido. Sin ellos, el del costado más cercano del mueble o, si ahí no hay un lateral y
 * del otro sí, el otro. */
export function hingeSideOf(door:Ranges,panels:readonly {r:Ranges}[],middleMm:number,saved?:'left'|'right',chosen?:'left'|'right'){
  const inner=door.profundidad[0],tall=door.alto[1]-door.alto[0],center=(door.ancho[0]+door.ancho[1])/2;
  const held=(side:'left'|'right')=>{
    const edge=side==='left'?door.ancho[0]:door.ancho[1],over=(p:Ranges)=>side==='left'?p.ancho[1]-edge:edge-p.ancho[0];
    const there=panels.map(({r})=>r).filter(p=>p.profundidad[1]>=inner-HINGE_SETBACK&&p.profundidad[0]<inner-HINGE_SETBACK&&Math.min(p.alto[1],door.alto[1])-Math.max(p.alto[0],door.alto[0])>=tall/2);
    const near=there.filter(p=>p.ancho[0]<=edge+HINGE_REACH&&p.ancho[1]>=edge-HINGE_REACH);
    if(!near.length)return null;
    // Un tablero pegado al lateral del lado de adentro (un regrosado) es el que recibe la base.
    let found=Math.max(...near.map(over));
    for(let again=true;again;){again=false;for(const p of there){const from=over(p)-(p.ancho[1]-p.ancho[0]);if(Math.abs(from-found)<=1&&over(p)>found+1){found=over(p);again=true;}}}
    return {codo:elbowFor(found,near.some(p=>p.profundidad[1]>inner+1))};
  };
  const nearest=center>middleMm+1?'right' as const:'left' as const,other=nearest==='left'?'right' as const:'left' as const;
  const suggested=!held(nearest)&&held(other)?other:nearest,side=saved||chosen||suggested;
  return {suggested,side,codo:held(side)?.codo??null};
}
/** Cuánto tapa del techo una puerta que abre hacia arriba y el codo que lleva; null si no hay un techo donde atornillar las bisagras. */
export function roofOf(door:Ranges,others:readonly Ranges[]):{cover:number;codo:HingeElbow|null}|null{
  const top=door.alto[1],inner=door.profundidad[0],roofs=roofBoards(door,others);
  if(!roofs.length)return null;
  const cover=top-Math.min(...roofs.map(p=>p.alto[0]));
  return {cover,codo:elbowFor(cover,roofs.some(p=>p.profundidad[1]>inner+1))};
}
const across=(door:Ranges,p:Ranges)=>Math.min(p.ancho[1],door.ancho[1])-Math.max(p.ancho[0],door.ancho[0]);
/** Los tableros del techo detrás del canto de arriba de esa puerta: el que tapa la mitad o más. 0.8.72: o los que juntos la tapan. */
export function roofBoards<R extends Ranges>(door:Ranges,others:readonly R[]):R[]{
  const wide=door.ancho[1]-door.ancho[0],near=topBoards(door,others),whole=near.filter(p=>across(door,p)>=wide/2);if(whole.length)return whole;
  const parts=near.filter(p=>across(door,p)>=wide/4);
  return parts.reduce((sum,p)=>sum+across(door,p),0)>=wide/2?parts:[];
}
/** Todo lo que hay acostado a la altura de ese canto, de cualquier ancho. */
export function topBoards<R extends Ranges>(door:Ranges,others:readonly R[]):R[]{
  const top=door.alto[1],inner=door.profundidad[0],thin=HARDWARE_RULES.boxSideMaxMm;
  return others.filter(p=>p.alto[1]-p.alto[0]<=thin&&Math.abs(p.alto[1]-top)<=HINGE_REACH+thin&&p.profundidad[1]>=inner-HINGE_SETBACK&&across(door,p)>0);
}
/** Hacia dónde mira un tablero: al frente marcado o a su contrario (`front`), a un costado o en diagonal. */
export function facing(f:Furniture,id:string):'front'|'side'|'oblique'{
  const envelope=furnitureEnvelope(f),piece=f.pieces.find(p=>p.id===id);if(!envelope||!piece)return 'front';
  const box=bounds(piece.mesh),{elements:e}=new Matrix4().fromArray(piece.transform),size=[box.max.x-box.min.x,box.max.y-box.min.y,box.max.z-box.min.z];
  const normal=size.map((length,i)=>new Vector3(e[i*4],e[i*4+1],e[i*4+2]).multiplyScalar(length)).sort((a,b)=>a.length()-b.length())[0];
  if(normal.length()>HARDWARE_RULES.boxSideMaxMm)return 'front';
  const along=(axis:Vector3)=>Math.abs(normal.dot(axis))/(normal.length()||1);
  return along(envelope.axes.alto)>.5||along(envelope.axes.profundidad)>.97?'front':along(envelope.axes.ancho)>.97?'side':'oblique';
}
/** 0.9.4: desde dónde se mira una puerta o un frente: parado de ese lado del mueble. */
export type Turn='front'|'back'|'right'|'left';
/** 0.9.4: esas medidas con la izquierda y la derecha de quien mira de ese lado; la profundidad crece hacia él. */
export const seenFrom=(turn:Turn,r:Ranges):Ranges=>turn==='back'?{...r,ancho:flip(r.ancho),profundidad:flip(r.profundidad)}:turn==='right'?{...r,ancho:flip(r.profundidad),profundidad:r.ancho}:turn==='left'?{...r,ancho:r.profundidad,profundidad:flip(r.ancho)}:r;
const BODY_REACH=650;
/** Hacia dónde mira una hoja: del lado contrario a donde tiene el cuerpo, como `body_side` y `rest_side` de hardware_plan.rb. null: en diagonal. */
export function leafTurn(f:Furniture,parts:readonly string[],isFront:(id:string)=>boolean,rangesOf:RangesOf=measurer(f)):Turn|null{
  const look=facing(f,parts[0]);if(look==='oblique')return null;
  const [one,other]:[Turn,Turn]=look==='side'?['right','left']:['front','back'],own=(id:string)=>{const range=rangesOf(id);return range&&seenFrom(one,range);},r=unionRanges(parts.map(own));if(!r)return one;
  // Las demás puertas y frentes no dicen de qué lado está el cuerpo: en una isla están enfrente, y un cajón interior tiene la puerta adelante.
  const body=f.pieces.flatMap(p=>{const range=parts.includes(p.id)||isFront(p.id)?null:own(p.id);return range?[range]:[];}),[inner,outer]=r.profundidad,over=(a:readonly number[],b:readonly number[])=>Math.max(Math.min(a[1],b[1])-Math.max(a[0],b[0]),0);
  let behind=0,before=0;
  for(const p of body){
    const area=over([r.alto[0]-30,r.alto[1]+30],p.alto)*over([r.ancho[0]-30,r.ancho[1]+30],p.ancho);
    behind+=area*over([inner-BODY_REACH,inner],p.profundidad);before+=area*over([outer,outer+BODY_REACH],p.profundidad);
  }
  if(Math.max(behind,before)<=1)behind=body.reduce((sum,p)=>sum+(inner+outer-p.profundidad[0]-p.profundidad[1])*(['alto','ancho','profundidad'] as const).reduce((size,axis)=>size*(p[axis][1]-p[axis][0]),1),0);
  return behind>=before?one:other;
}
/** El mueble mirado desde otro lado: la profundidad crece hacia ese lado. Izquierda y derecha no importan para medir. */
const flip=([from,to]:number[])=>[-to,-from];
const VIEWS:Record<'back'|'right'|'left',(r:Ranges)=>Ranges>={back:r=>({...r,profundidad:flip(r.profundidad)}),
  right:r=>({...r,ancho:r.profundidad,profundidad:r.ancho}),left:r=>({...r,ancho:r.profundidad,profundidad:flip(r.ancho)})};
/** 0.8.58: cajones que no miran al frente marcado (isla con cajones de los dos lados, costado de una península): la caja y
 * el lugar se miden hacia donde está el cuerpo respecto de ese frente. undefined: mira al frente, se mide como siempre.
 * null: no se puede medir con seguridad. `opens`: puertas y frentes de cajón. */
function turnedFront(f:Furniture,id:string,nameOf:(id:string)=>string,rangesOf:RangesOf,opens:(id:string)=>boolean):{box:number|null;room:number|null}|null|undefined{
  const look=facing(f,id),front=rangesOf(id);if(!front)return undefined;
  if(look==='oblique')return null;
  if(look==='front'){
    if(drawerBoxLength(f,id,nameOf,rangesOf)!=null||bodyRoom(f,id,nameOf,rangesOf)!=null)return undefined;
    // Sin nada que medir detrás: mira para atrás solo si el mueble está todo del otro lado.
    const beside=f.pieces.flatMap(p=>{const r=p.id===id?null:rangesOf(p.id);return r&&(['alto','ancho'] as const).every(axis=>Math.min(front[axis][1],r[axis][1])-Math.max(front[axis][0],r[axis][0])>5)?[r.profundidad]:[];});
    if(beside.some(r=>r[0]<=front.profundidad[0]-100)||!beside.some(r=>r[1]>=front.profundidad[1]+100))return undefined;
  }
  /** Lugar detrás del frente; null si lo tapa un tablero o si lo comparte con una puerta o un cajón del otro lado. */
  const roomBehind=(own:RangesOf)=>{
    const room=bodyRoom(f,id,nameOf,own,opens),face=own(id)!,inner=face.profundidad[0];if(room==null)return null;
    const wall=f.pieces.flatMap(p=>{const r=p.id===id?null:own(p.id);
      return r&&r.profundidad[1]<=inner+1&&(['alto','ancho'] as const).every(axis=>Math.min(face[axis][1],r[axis][1])-Math.max(face[axis][0],r[axis][0])>=(face[axis][1]-face[axis][0])*.25)?[{at:r.profundidad[1],opens:opens(p.id)}]:[];}).sort((a,b)=>b.at-a.at)[0];
    return !wall?room:wall.opens||inner-wall.at<100?null:Math.min(room,inner-wall.at);
  };
  const seen=(look==='front'?['back'] as const:['right','left'] as const).flatMap(view=>{
    const own:RangesOf=other=>{const r=rangesOf(other);return r&&VIEWS[view](r);},box=drawerBoxLength(f,id,nameOf,own),room=box==null?roomBehind(own):bodyRoom(f,id,nameOf,own,opens);
    return box==null&&room==null?[]:[{box,room}];
  });
  const boxed=seen.filter(side=>side.box!=null),sure=boxed.length?boxed:seen;
  return sure.length===1?sure[0]:null;
}
/** `front` tapa buena parte de `piece` mirando el mueble de frente, y `piece` está detrás. Una puerta por delante de un
 * cajón interior no es parte de ese cajón. */
const covers=(front:Ranges,piece:Ranges)=>piece.profundidad[1]<=front.profundidad[0]+1&&(['alto','ancho'] as const).every(axis=>Math.min(front[axis][1],piece[axis][1])-Math.max(front[axis][0],piece[axis][0])>(piece[axis][1]-piece[axis][0])*.25);

const fold=(text:string)=>text.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
/** 0.8.65: lo que cambia la compra de un mismo herraje: el cierre (sin elegir no se dice), telescópica u oculta y, desde 0.8.66,
 * el codo de la bisagra (sin un lateral a la vista ni elegido, no se dice). `force` (0.8.67): la del pistón; null, a definir. */
export type HardwareVariant={close?:HardwareClose;codo?:HingeElbow;runner?:RunnerType;force?:PistonForce|null};
const closeText=(close?:HardwareClose)=>close?`, cierre ${close==='soft'?'suave':'común'}`:'';
const pair=(variant:HardwareVariant)=>`Par de correderas ${variant.runner==='hidden'?'ocultas':'telescópicas'}`;
const NAMES:Record<Exclude<HardwareKind,'leg'|'bar'>,(length:number|null,variant?:HardwareVariant)=>string>={
  hinge:(_length,variant={})=>`Bisagra cazoleta 35 mm${variant.codo==null?'':` codo ${variant.codo}`}${closeText(variant.close)}`,
  runner:(length,variant={})=>`${pair(variant)} ${length?`${length} mm`:'(largo a definir)'}${closeText(variant.close)}`,
  piston:(_length,{force}={})=>`Pistón a gas ${force?`${force} N `:''}para rebatible${force===null?' (fuerza a definir)':''}`,
  handle:()=>'Tirador',
  lock:()=>'Cerradura',
  support:()=>'Soporte para estante',
};
/** Un cajón donde no entra ni la corredera más corta (0.8.53): el par se cuenta igual y el nombre dice por qué no tiene
 * largo, porque ni el paquete de obra ni la hoja A4 llevan avisos. */
const shortRunner=(variant:HardwareVariant)=>`${pair(variant)} (largo a definir: no entra la de ${HARDWARE_RULES.runnerLengthsMm[0]} mm)${closeText(variant.close)}`;
export const SHORT_RUNNER=shortRunner({});
/** Fichas que pueden nombrar herrajes: las de la biblioteca menos las archivadas (que `catalog_load` también trae). */
export const activeCatalog=(items:HardwareCatalogItem[],archivedIds:readonly string[]=[])=>{const archived=new Set(archivedIds);return items.filter(item=>!archived.has(item.id));};
// Lo que va con un herraje y no es el herraje: «Tornillo para bisagra», «Base bisagra», «Soporte de corredera» (0.8.53:
// el mismo filtro para bisagras, correderas y tiradores). Solo cuenta si está antes: «Bisagra con base» es una bisagra.
const ACCESSORY=/(?<![a-z0-9])(?:para|p\/|tornillos?|soportes?|topes?|tapas?|bases?|placas?|calzas?|cubre[a-z]*|embellecedor(?:es)?|plantillas?|mechas?|tarugos?|fijacion(?:es)?|adaptador(?:es)?|separador(?:es)?|suplementos?)(?![a-z0-9])/;
/** El texto nombra este herraje, no un accesorio suyo. */
const names=(text:string,noun:RegExp)=>{const match=noun.exec(text);return !!match&&!ACCESSORY.test(text.slice(0,match.index));};
const hingeName=(name:string)=>names(fold(name),/bisagra/),lockName=(name:string)=>names(fold(name),/(?<![a-z0-9])cerraduras?(?![a-z0-9])/);
export const handleName=(name:string)=>names(fold(name),/tirador|manija/);
/** 0.9.4: lo que la barra sigue después de cada agujero, y si el tirador entra en ese largo: donde no entra no se coloca ni se compra. */
export const HANDLE_TIP=15;
export const handleFits=(centers:number,longMm:number)=>centers+HANDLE_TIP*2<=longMm+.05;
// Una corredera por su nombre («Corredera telescópica 450», «Par de correderas»), no un sistema corredizo («Corredera para
// puerta»). 0.8.53: también «Guía telescópica», «Riel telescópico» o «Guía para cajón»; «guía» sola puede ser otra cosa
// («Guía de corte», «Guía inferior de placard»).
const RUNNER=/(?<![a-z0-9])correderas?(?![a-z0-9])/,RUNNER_OTHER=/(?<![a-z0-9])puertas?(?![a-z0-9])/;
const GUIDE=/(?<![a-z0-9])(?:guias?|riel(?:es)?)(?:(?:\s+(?!para(?![a-z0-9])|p\/|de(?![a-z0-9]))[^\s]+){0,2}\s+(?:telescopic|ocult)[oa]s?|\s+(?:(?:de|para|p\/)\s*)?caj(?:on(?:es)?)?)(?![a-z0-9])/,GUIDE_OTHER=/(?<![a-z0-9])(?:puertas?|placard(?:es)?|corrediz[oa]s?|cortinas?|barral(?:es)?|mesas?|corte|perforacion)(?![a-z0-9])/;
export function runnerName(name:string):boolean{
  const text=fold(name);
  return (names(text,RUNNER)&&!RUNNER_OTHER.test(text))||(names(text,GUIDE)&&!GUIDE_OTHER.test(text));
}
/** «Soporte para estante», «Perno de estante regulable», «Soporte estante Ø5». Una ménsula es otra cosa. */
const supportName=(name:string)=>/(?<![a-z0-9])(?:soportes?|pernos?|portaestantes?|sostenes?|sosten)(?![a-z0-9])/.test(fold(name))&&/estantes?(?![a-z0-9])/.test(fold(name))&&!/mensula/.test(fold(name));
/** El diámetro que dice el nombre: lo que sigue a Ø o, si no, lo que va en mm. Otro número puede ser la cantidad del paquete o un código. */
function saysDiameter(name:string,diameterMm:number):boolean|undefined{
  const text=fold(name).replace(/(\d),(\d)/g,'$1.$2'),all=(re:RegExp)=>[...text.matchAll(re)].map(m=>Number(m[1]));
  const said=[/(?:ø|⌀|diam[a-z.]*)\s*(\d+(?:\.\d+)?)/g,/(\d+(?:\.\d+)?)\s*mm(?![a-z])/g].map(all).find(list=>list.length);
  return said&&said.includes(diameterMm);
}
// 0.8.65: lo que el nombre de una ficha dice del cierre y del tipo de corredera, y los pistones.
const SOFT=/(?<![a-z0-9])(?:suaves?|soft|amortiguad[oa]s?|freno|push[\s-]*soft)(?![a-z0-9])/,HIDDEN=/(?<![a-z0-9])(?:ocult[oa]s?|undermount|bajo\s+(?:caja|cajon))(?![a-z0-9])/;
/** «Sin freno», «sin cierre suave» o «no amortiguada» dicen lo contrario. */
const NOT_SOFT=/(?<![a-z0-9])(?:sin|no)\s+(?:(?:cierre|sistema|tipo|con|de)\s+)*(?:suaves?|soft|amortiguad[oa]s?|amortiguacion|freno|push[\s-]*soft)(?![a-z0-9])/g;
const softName=(name:string)=>SOFT.test(fold(name).replace(NOT_SOFT,' '));
// 0.8.66: el codo que dice el nombre de una bisagra. Los fabricantes redondean distinto (0/8/15, 0/9/18, 0/9,5/17): cuenta cuál de los tres es.
export function saysElbow(name:string):HingeElbow|undefined{
  const text=fold(name),number=/(?<![a-z0-9])codo\s*(?:n[°º]?\s*)?(\d{1,2})(?!\d)/.exec(text),value=number&&Number(number[1]);
  if(value!=null)return value<5?0:value<13?9:18;
  if(/(?<![a-z0-9])(?:media\s+(?:solapa|superposicion)|semi[\s-]*(?:solapad[ao]|codo))(?![a-z0-9])/.test(text))return 9;
  if(/(?<![a-z0-9])(?:insert[ao]s?|embutid[ao]s?|interior(?:es)?|super\s*codo)(?![a-z0-9])/.test(text))return 18;
  return /(?<![a-z0-9])(?:solapad[ao]s?|superposicion\s+total)(?![a-z0-9])/.test(text)?0:undefined;
}
/** 0.9.1: uno de fuerza inversa (de tracción) hace lo contrario: no levanta la puerta. */
const PULLS=/(?<![a-z0-9])(?:invers[oa]s?|traccion|retraccion)(?![a-z0-9])/;
const pistonName=(name:string)=>!PULLS.test(fold(name))&&names(fold(name),/(?<![a-z0-9])(?:piston(?:es)?|(?:amortiguador|resorte|brazo)(?:es|s)?\s+(?:a\s+gas|neumaticos?))(?![a-z0-9])/);
/** 0.9.1: cuántos pistones trae una ficha que es un juego («Kit 2 pistones», «Par de pistones», «Pistón 60 N x 2 u»); 1 si no lo dice. */
export function pistonPack(name:string):number{
  const text=fold(name),said=/(?<![a-z0-9.,])(\d{1,2})\s*(?:pistones|amortiguadores|resortes|brazos)(?![a-z0-9])/.exec(text)??/(?:x|por)\s*(\d{1,2})\s*(?:u|un|unid(?:ades)?|unidades|piezas)(?![a-z0-9])/.exec(text);
  return said?Math.max(1,Number(said[1])):/(?<![a-z0-9])(?:par|pares|juego)(?![a-z0-9])/.test(text)?2:1;
}
/** 0.8.67: los newtons que dice el nombre de un pistón; en kilos («10 kg») son diez veces más. 0.9.1: los kilos de la puerta no son su fuerza. */
export function saysForce(name:string):number|undefined{
  const text=fold(name),newtons=/(?<![\d.,])(\d{2,4})\s*(?:n|nw|newtons?)(?![a-z0-9])/.exec(text),kilos=/(?<![\d.,])(\d{1,3})\s*(?:kgf?|kilos?)(?![a-z0-9])/.exec(text.replace(/(?<![a-z0-9])(?:puertas?|tapas?|hojas?|frentes?|hasta|soportan?|sostienen?|pesos?|cargas?)(?![a-z0-9])[^,;()]*?\d[\d.,]*\s*(?:kgf?|kilos?)(?![a-z0-9])/g,' '));
  return newtons?Number(newtons[1]):kilos?Number(kilos[1])*10:undefined;
}
/** Aviso de un pistón sin fuerza: no se sabe cuál comprar. */
export const NO_FORCE='Sin fuerza de pistón';
/** Aviso de un herraje que no tiene ficha de donde sacar nombre y SKU. */
export const NO_FICHA='Sin ficha en la biblioteca';
/** Ficha de herraje de la biblioteca: por palabra del nombre (y largo en correderas). Con varias, la favorita. */
export function matchFicha(items:HardwareCatalogItem[],kind:Exclude<HardwareKind,'leg'|'bar'>,lengthMm:number|null,diameterMm:number|null=null,variant:HardwareVariant={}):{ficha:HardwareFicha|null;warning:string|null}{
  const named={hinge:hingeName,runner:runnerName,piston:pistonName,handle:handleName,support:supportName,lock:lockName}[kind];
  let found=items.filter(item=>item.kind==='hardware'&&named(item.name));
  if(kind==='runner'){
    if(lengthMm==null)return {ficha:null,warning:'Sin largo de corredera'};
    found=found.filter(item=>item.lengthMm===lengthMm||new RegExp(`(?<!\\d)${lengthMm}(?!\\d)`).test(item.name));
    // 0.8.65: una oculta no reemplaza a una telescópica: cambian la caja y el largo.
    found=found.filter(item=>HIDDEN.test(fold(item.name))===(variant.runner==='hidden'));
  }
  // Con el cierre elegido, la ficha tiene que ser de ese cierre. Sin elegir, sirve cualquiera, como antes.
  if((kind==='hinge'||kind==='runner')&&variant.close)found=found.filter(item=>softName(item.name)===(variant.close==='soft'));
  // 0.8.66: con otro codo la puerta no cierra. Una ficha que no lo dice vale solo para la común (codo 0).
  if(kind==='hinge'&&variant.codo!=null&&found.length){
    const same=found.filter(item=>saysElbow(item.name)===variant.codo),silent=found.filter(item=>saysElbow(item.name)===undefined);
    if(!same.length&&silent.length&&variant.codo)return {ficha:null,warning:silent.length===1?`La ficha «${silent[0].name}» no dice el codo: agregalo al nombre`:NO_FICHA};
    found=same.length?same:variant.codo?[]:silent;
  }
  // 0.8.67: un pistón de otra fuerza no sostiene la puerta: la ficha tiene que decir la suya.
  if(kind==='piston'&&variant.force===null)return {ficha:null,warning:NO_FORCE};
  if(kind==='piston'&&variant.force!=null&&found.length){
    const same=found.filter(item=>saysForce(item.name)===variant.force),silent=found.find(item=>saysForce(item.name)===undefined);
    if(!same.length&&silent)return {ficha:null,warning:`La ficha «${silent.name}» no dice la fuerza: agregala al nombre`};
    // 0.9.1: un juego de dos no es un pistón: contado de a uno se compraría el doble.
    const packs=same.filter(item=>pistonPack(item.name)>1);
    if(packs.length&&packs.length===same.length)return {ficha:null,warning:`La ficha «${packs[0].name}» trae ${pistonPack(packs[0].name)}: hacé una por pistón, o agregala a mano`};
    found=same.filter(item=>!packs.includes(item));
  }
  // Un soporte de otro diámetro no entra en el agujero: la ficha tiene que decir el suyo.
  if(kind==='support'&&diameterMm!=null&&found.length){
    const same=found.filter(item=>saysDiameter(item.name,diameterMm)),silent=found.find(item=>saysDiameter(item.name,diameterMm)===undefined);
    if(!same.length&&silent)return {ficha:null,warning:`La ficha «${silent.name}» no dice el diámetro: agregalo al nombre`};
    found=same;
  }
  return oneFicha(found);
}
/** La ficha que queda: la única o, con varias, la favorita. */
export function oneFicha(found:HardwareCatalogItem[]):{ficha:HardwareFicha|null;warning:string|null}{
  if(found.length>1){const favorites=found.filter(item=>item.favorite);if(favorites.length===1)found=favorites;}
  if(found.length===1)return {ficha:{id:found[0].id,name:found[0].name,sku:found[0].sku||null},warning:null};
  if(!found.length)return {ficha:null,warning:NO_FICHA};
  return {ficha:null,warning:`${found.length} fichas posibles: marcá una como favorita`};
}

/**
 * Herrajes de las filas del listado (ya filtradas por mueble). `furniture`: los muebles generados, para medir el alto
 * de cada puerta y la profundidad de cada mueble; sin ellos se usa el lado más largo de la puerta y la corredera
 * queda sin largo. `sides` (0.8.66): el lado elegido de las bisagras de cada puerta, que decide el codo. `rails` (0.8.72): rieles por hueco de corredizas (0.9.3).
 * `handles` (0.9.3): si la obra lleva tiradores y cuál; sin esto, se cuentan como siempre.
 */
export function computeHardware(data:Pick<CutlistData,'pieces'>,furniture:Furniture[]=[],catalog:HardwareCatalogItem[]=[],roles:HardwareRoles={},setups:HardwareSetups={},sides:Readonly<Record<string,'left'|'right'>>={},rails:number=AMOUNT_DEFAULTS.rails,handles?:HandleChoice):HardwareResult{
  const byId=new Map(furniture.map(f=>[f.id,f])),lines=new Map<string,HardwareLine>(),notes:string[]=[],bare:HardwareSource[]=[],fronts:HardwareSource[]=[],turns:Record<string,Turn>={},noHandle:Record<string,'middle'|'tight'>={};
  const measurers=new Map<string,RangesOf>(),rangesOf=(f:Furniture)=>{if(!measurers.has(f.id))measurers.set(f.id,measurer(f));return measurers.get(f.id)!;};
  // Un cajón se cuenta por su frente: si el mueble tiene «Fte» o «Frente cajón», o una pieza que no es una «Del Caj»
  // elegida como frente de cajón (en Piezas o por la forma, FUN-03), la «Del Caj» es la delantera de la caja. Una
  // «Del Caj» elegida a mano como cajón no es un frente aparte: no deja sin contar a las otras «Del Caj».
  const withFront=new Set(data.pieces.filter(piece=>isFront(piece.name)||(!isInner(piece.name)&&piece.ids.some(id=>roles[id]==='drawer'))).map(piece=>piece.furnitureId));
  const names=new Map(data.pieces.flatMap(piece=>piece.ids.map(id=>[id,piece.name] as const)));
  // 0.8.53: una puerta de varias piezas se cuenta una vez, por su pieza más alta; las que se sacaron («no lleva
  // herrajes») igual miden la puerta, que deja de contarse cuando se sacan todas.
  const roleOf=(id:string,name:string):HardwareRole|null=>{const chosen=roles[id];return !chosen?hardwareRole(name):chosen==='sliding'?'door':chosen==='door'||chosen==='drawer'?chosen:null;};
  const sets=new Map<string,{ids:string[];lead:string|undefined;range:Ranges|null}>();
  // 0.8.63: las puertas de varias piezas que midió la herramienta Herrajes ya dicen cuáles las forman, se llamen como se llamen.
  const marked=new Map<string,string[]>();
  for(const [id,role] of Object.entries(roles))if(role.startsWith(PART_OF)&&names.has(id)){const lead=role.slice(PART_OF.length);marked.set(lead,[...(marked.get(lead)||[]),id]);}
  for(const f of furniture){
    for(const [lead,parts] of marked)if((roles[lead]==='door'||roles[lead]==='sliding')&&f.pieces.some(p=>p.id===lead)){
      const ids=[lead,...parts.filter(id=>f.pieces.some(p=>p.id===id))];
      if(ids.length>1)for(const id of ids)sets.set(id,{ids,lead,range:unionRanges(ids.map(part=>pieceRanges(f,part)))});
    }
    const doors=f.pieces.filter(p=>names.has(p.id)&&!sets.has(p.id)&&!roles[p.id]?.startsWith(PART_OF)&&(roles[p.id]==='door'||roles[p.id]==='sliding'||(roles[p.id]!=='drawer'&&hardwareRole(names.get(p.id)!)==='door'))).map(p=>p.id);
    for(const ids of doorSets(f,doors,id=>names.get(id)!)){
      const range=(id:string)=>pieceRanges(f,id),height=(id:string)=>{const r=range(id)!;return Math.round(r.alto[1]-r.alto[0]);};
      const lead=ids.filter(id=>roleOf(id,names.get(id)!)==='door').sort((a,b)=>height(b)-height(a))[0];
      for(const id of ids)sets.set(id,{ids,lead,range:unionRanges(ids.map(range))});
    }
  }
  const partsOf=(ids:string[])=>{const own=ids.flatMap(id=>sets.has(id)?[[id,sets.get(id)!.ids] as const]:[]);return own.length?{parts:Object.fromEntries(own)}:{};};
  // Elegida como puerta por su forma, una hoja corrediza lo sigue siendo aunque su nombre no diga nada.
  const leaves=new Map<string,Set<string>>();
  const slidingShape=(f:Furniture|undefined,id:string)=>{
    const orientation=f?.naming?.reference;if(!f||!orientation?.confirmed)return false;
    if(!leaves.has(f.id))leaves.set(f.id,new Set(nameSuggestions(f,orientation,true).filter(s=>slidingDoor(s.proposed||s.base)).flatMap(s=>s.ids)));
    return leaves.get(f.id)!.has(id);
  };
  const add=(kind:Exclude<HardwareKind,'leg'|'bar'>,lengthMm:number|null,piece:CutlistPiece,perPiece:number,ids:string[],short=false,variant:HardwareVariant={})=>{
    const key=`${kind}:${short?'corta':lengthMm??''}${variant.runner==='hidden'?':oculta':''}${variant.codo==null?'':`:codo${variant.codo}`}${variant.close?`:${variant.close==='soft'?'suave':'comun'}`:''}${variant.force===undefined?'':`:${variant.force??'sin'}n`}`;
    let line=lines.get(key);
    if(!line){const match=matchFicha(catalog,kind,lengthMm,null,variant);line={key,kind,name:short?shortRunner(variant):NAMES[kind](lengthMm,variant),unit:kind==='runner'?'par':'u',lengthMm,quantity:0,...match,sources:[]};lines.set(key,line);}
    line.quantity+=perPiece*ids.length;
    const same=line.sources.find(source=>source.piece===piece&&source.perPiece===perPiece);
    if(same){same.quantity+=perPiece*ids.length;same.ids.push(...ids);if(same.parts||partsOf(ids).parts)same.parts={...same.parts,...partsOf(ids).parts};}
    else line.sources.push({piece,ids:[...ids],perPiece,quantity:perPiece*ids.length,...(kind==='runner'?{}:partsOf(ids))});
    return line;
  };
  // 0.8.55: sin tirador (uñero, push): lleva sus bisagras o correderas igual. 0.9.3: lo puesto o sacado con la herramienta manda sobre la guía.
  /** 0.9.4: por qué esa pieza no lleva el tirador automático. Uno ya dibujado como pieza se cuenta igual. */
  const unhandled=(piece:CutlistPiece,id:string,kind:'hinged'|'sliding'|'drawer'):'middle'|'tight'|null=>{
    const f=byId.get(piece.furnitureId),look=f?facing(f,id):'oblique';if(!f||look==='oblique')return null;
    const measure=rangesOf(f),own:RangesOf=other=>{const r=measure(other);return r&&look==='side'?VIEWS.right(r):r;},parts=sets.get(id)?.ids||[id],r=unionRanges(parts.map(own)),setup=setupOf(setups,id,parts);if(!r)return null;
    const nameOf=(other:string)=>names.get(other)??f.pieces.find(p=>p.id===other)?.name??'',drawn=()=>f.pieces.some(p=>{
      const o=parts.includes(p.id)||!handleName(nameOf(p.id))?null:own(p.id);return !!o&&(['alto','ancho'] as const).every(axis=>Math.min(o[axis][1],r[axis][1])-Math.max(o[axis][0],r[axis][0])>1)&&o.profundidad[1]>r.profundidad[0]-60&&o.profundidad[0]<r.profundidad[1]+60;});
    const [from,to]=kind==='drawer'||(kind==='hinged'&&setup.lift)?r.ancho:r.alto;
    if(handles&&!handleFits(handles.centers,to-from)){
      if(drawn())return null;
      notes.push(`${parts.length>1?doorOf(parts):piece.name} (${piece.furnitureName}): el tirador de ${plainMm(handles.centers)} mm no entra en ${plainMm(Math.round((to-from)*10)/10)} mm y no se pone. Elegí uno más corto.`);return 'tight';
    }
    if(kind!=='sliding'||setup.handle!=null||!leafPlaceOf(f,id,parts,nameOf,own)?.middle||drawn())return null;
    notes.push(`${piece.furnitureName}: la hoja del medio va sin tirador: uno que sobresale choca con la vecina; usá uno embutido.`);return 'middle';
  };
  const addHandles=(piece:CutlistPiece,ids:string[],kindOf:(id:string)=>'hinged'|'sliding'|'drawer')=>{
    const locked=ids.filter(id=>setupOf(setups,id,sets.get(id)?.ids).lock!=null);if(locked.length)add('lock',null,piece,1,locked);
    if(handles)fronts.push({piece,ids,perPiece:1,quantity:ids.length,...partsOf(ids)});
    if(handles&&!handles.on)return;
    const off=byId.get(piece.furnitureId)?.withoutHandle||[],without=ids.filter(id=>{const parts=sets.get(id)?.ids||[id],own=setupOf(setups,id,parts).handle;return own==='none'||(own==null&&parts.some(part=>off.includes(part)));});
    const rest=ids.filter(id=>{const why=without.includes(id)?null:unhandled(piece,id,kindOf(id));if(why)noHandle[id]=why;return !why&&!without.includes(id);});
    if(rest.length){
      const line=add('handle',null,piece,1,rest);
      if(handles){line.ficha=handles.item&&{id:handles.item.id,name:handles.item.name,sku:handles.item.sku||null};line.warning=handles.warning;if(handles.named)line.name=`Tirador ${handles.color}`;}
    }
    if(without.length)bare.push({piece,ids:without,perPiece:1,quantity:without.length,...partsOf(without)});
  };
  /** 0.9.3: las hojas cuyo hueco ya tiene sus rieles en la cuenta. */
  const railed=new Set<string>();
  for(const piece of data.pieces){
    // Cada pieza física: lo elegido en Piezas o, si no, el nombre («Del Caj» no suma si el mueble tiene otro frente).
    const doors:string[]=[],drawers:string[]=[];
    for(const id of piece.ids){
      const chosen=roles[id],set=sets.get(id);
      let role=roleOf(id,piece.name);
      if(!chosen&&role==='drawer'&&!isFront(piece.name)&&withFront.has(piece.furnitureId))role=null;
      if(role==='door'&&(!set||set.lead===id))doors.push(id);else if(role==='drawer')drawers.push(id);
    }
    const f=byId.get(piece.furnitureId);
    const sliding=doors.filter(id=>(sets.get(id)?.ids||[id]).some(part=>roles[part]==='sliding'||slidingDoor(names.get(part)!))||(hardwareRole(piece.name)!=='door'&&slidingShape(f,id))),hinged=doors.filter(id=>!sliding.includes(id));
    if(sliding.length){
      // 0.9.3: un par de rieles por hueco, de lateral a lateral, del tipo elegido. Se compran por barra.
      const used=RAIL_PLACES.slice(0,rails);let measured=false;
      for(const id of sliding){
        const opening=f&&openingOf(f,id,sets.get(id)?.ids,other=>names.get(other)??f.pieces.find(p=>p.id===other)?.name??'',rangesOf(f)),lengthMm=opening&&railLength(opening);if(!opening||!lengthMm)continue;
        measured=true;if(opening.ids.some(own=>railed.has(own)))continue;
        opening.ids.forEach(own=>railed.add(own));
        const type=openingRail(opening,setups);
        for(const place of used){
          const key=`rail:${place}:${type}:${lengthMm}`;let line=lines.get(key);
          if(!line){
            const article=railArticle(place,type),cut=`, tramo de ${plainMm(lengthMm)} mm`,match=oneFicha(catalog.filter(item=>item.kind==='hardware'&&railFicha(item.name,place,type)));
            lines.set(key,line={key,kind:'bar',name:article+cut,unit:'u',lengthMm,quantity:0,...match,...(match.ficha?{ficha:{...match.ficha,name:match.ficha.name+cut}}:{}),sources:[],bar:{article,material:null,rail:true}});
          }
          const same=line.sources.find(source=>source.piece===piece);line.quantity++;
          if(same){same.quantity++;same.ids.push(id);if(same.parts||partsOf([id]).parts)same.parts={...same.parts,...partsOf([id]).parts};}
          else line.sources.push({piece,ids:[id],perPiece:1,quantity:1,...partsOf([id])});
        }
      }
      notes.push(used.length&&measured?`${piece.furnitureName}: las corredizas llevan sus rieles en la cuenta; agregá a mano los carros, las guías y los topes.`:`${piece.furnitureName}: las puertas corredizas van sin bisagras; agregá a mano el sistema corredizo.`);
    }
    if(hinged.length){
      // Piezas iguales agrupadas en una fila pueden tener distinto alto en el mueble (una girada): se mide cada una.
      const panels=f?bodyPanels(f,id=>names.get(id)??f.pieces.find(p=>p.id===id)?.name??'',rangesOf(f)):[],box=f?furnitureEnvelope(f):null,middleMm=box?(box.min.ancho+box.max.ancho)/2:0,deepMm=box?(box.min.profundidad+box.max.profundidad)/2:0;
      const opens=(id:string)=>{const name=names.get(id)??'',role=roleOf(id,name);return sets.has(id)||role==='door'||(role==='drawer'&&(!!roles[id]||isFront(name)||!withFront.has(piece.furnitureId)));};
      /** El codo elegido o el que sale de cómo tapa la puerta del lado de las bisagras. */
      const elbowOf=(id:string,own:HardwareSetup):HingeElbow|undefined=>{
        const parts=sets.get(id)?.ids||[id],range=f&&(sets.get(id)?.range||rangesOf(f)(id)),turn=f&&range&&leafTurn(f,parts,opens,rangesOf(f));
        if(turn&&turn!=='front')turns[id]=turn;
        if(own.codo!=null||!range)return own.codo;
        const saved=f.hingeHoles?.find(h=>h.pieceId===id)||f.hingeHoles?.find(h=>parts.includes(h.pieceId));
        const found=own.lift?roofOf(seenFrom(turn||'front',range),f.pieces.flatMap(p=>{const r=parts.includes(p.id)?null:rangesOf(f)(p.id);return r?[seenFrom(turn||'front',r)]:[];})):turn&&turn!=='front'?
          // 0.9.4: la que mira para atrás o para un costado, desde su lado, como la herramienta de tocar.
          hingeSideOf(seenFrom(turn,range),bodyPanels(f,id=>names.get(id)??f.pieces.find(p=>p.id===id)?.name??'',other=>{const r=rangesOf(f)(other);return r&&seenFrom(turn,r);}),turn==='back'?-middleMm:turn==='right'?-deepMm:deepMm,saved?.side,sides[id])
          :hingeSideOf(range,panels,middleMm,saved?.side,sides[id]);
        return found?.codo??undefined;
      };
      const counts=new Map<string,{count:number;close?:HardwareClose;codo?:HingeElbow;ids:string[]}>(),lifts=new Map<string,{count:number;force:PistonForce|null;weak:boolean;ids:string[]}>();
      for(const id of hinged){
        const set=sets.get(id),whole=set?.range,extent=whole?{alto:whole.alto[1]-whole.alto[0],ancho:whole.ancho[1]-whole.ancho[0]}:f?pieceExtent(f,id):null,own=setupOf(setups,id,set?.ids);
        // 0.8.65: una rebatible lleva las bisagras arriba (según su ancho) y sus pistones.
        const height=extent?own.lift?extent.ancho:extent.alto:piece.lengthMm,count=hingeCount(height),close=own.lift?undefined:own.close,codo=elbowOf(id,own),key=`${count}:${codo??''}:${close||''}`;
        counts.set(key,{count,close,codo,ids:[...(counts.get(key)?.ids||[]),id]});
        if(own.lift){
          const pistons=own.pistons==='left'||own.pistons==='right'?1:2,range=whole||(f&&rangesOf(f)(id)),load=range&&pistonLoad(leafSize(range),pistons,own.force),force=load?load.force:own.force??null,key=`${pistons}:${force}`;
          lifts.set(key,{count:pistons,force,weak:lifts.get(key)?.weak||!!load&&load.kg!=null&&load.holdsKg!=null&&load.holdsKg<load.kg,ids:[...(lifts.get(key)?.ids||[]),id]});
        }
        else if(extent&&extent.ancho>extent.alto+1)notes.push(`${set?doorOf(set.ids):piece.name} (${piece.furnitureName}) es más ancha que alta: si es rebatible, elegí «Arriba» en Bisagras.`);
      }
      if(!f)notes.push(`${piece.name} (${piece.furnitureName}): sin el mueble generado, las bisagras se cuentan por el lado más largo.`);
      for(const {count,close,codo,ids} of counts.values())add('hinge',null,piece,count,ids,false,{close,codo});
      for(const {count,force,weak,ids} of lifts.values()){const line=add('piston',null,piece,count,ids,false,{force});if(weak)line.weak=true;}
    }
    if(doors.length)addHandles(piece,doors,id=>sliding.includes(id)?'sliding':'hinged');
    if(drawers.length){
      const depth=f?furnitureEnvelope(f)?.size.profundidad:undefined,length=depth==null?null:runnerLength(depth);
      // 0.8.50: cada cajón mide su caja (piezas iguales de una fila pueden ser de cajones distintos). El par se cuenta igual.
      const lengths=new Map<string,{own:number|null;ids:string[];variant:HardwareVariant}>(),unknown:string[]=[];let marked=false;
      const variantOf=(id:string):HardwareVariant=>({close:setups[id]?.close,runner:setups[id]?.runner});
      for(const id of drawers){
        const nameOf=(other:string)=>names.get(other)??f?.pieces.find(p=>p.id===other)?.name??'';
        const turned=f&&depth!=null?turnedFront(f,id,nameOf,rangesOf(f),other=>!!roleOf(other,nameOf(other))):undefined;
        if(turned===null){unknown.push(id);continue;}
        if(!turned)marked=true;
        const box=turned?turned.box:f&&length!=null?drawerBoxLength(f,id,nameOf,rangesOf(f)):null,room=turned?turned.room:f&&length!=null?bodyRoom(f,id,nameOf,rangesOf(f)):null;
        const hidden=variantOf(id).runner==='hidden',margin=HARDWARE_RULES.runnerMarginMm,spare=hidden?HARDWARE_RULES.hiddenBodyMarginMm:HARDWARE_RULES.runnerBodyMarginMm,byBox=box==null?Infinity:box+margin+(hidden?HARDWARE_RULES.hiddenOverBoxMm:0),byRoom=room==null?Infinity:room-spare+margin;
        const own=turned?runnerLength(Math.min(byBox,byRoom)):length==null?null:runnerLength(Math.min(depth!,byBox,byRoom));
        if(own==null&&byRoom<byBox)notes.push(`${piece.name} (${piece.furnitureName}): detrás del frente quedan ${Math.round(room!)} mm y hacen falta ${HARDWARE_RULES.runnerLengthsMm[0]+spare} para una corredera de ${HARDWARE_RULES.runnerLengthsMm[0]} mm.`);
        else if(own==null&&box!=null)notes.push(`${piece.name} (${piece.furnitureName}): la caja mide ${Math.round(box)} mm de largo y no entra una corredera de ${HARDWARE_RULES.runnerLengthsMm[0]} mm.`);
        const variant=variantOf(id),key=`${own}:${variant.runner==='hidden'}:${variant.close||''}`;lengths.set(key,{own,variant,ids:[...(lengths.get(key)?.ids||[]),id]});
      }
      if(depth==null)notes.push(`${piece.name} (${piece.furnitureName}): sin la profundidad del mueble no se elige el largo de la corredera.`);
      else if(length==null&&marked)notes.push(`${piece.furnitureName}: ${Math.round(depth)} mm de profundidad no alcanzan para una corredera de ${HARDWARE_RULES.runnerLengthsMm[0]} mm.`);
      for(const {own,ids,variant} of lengths.values())add('runner',own,piece,1,ids,own==null&&depth!=null,variant);
      if(unknown.length){
        for(const id of unknown)add('runner',null,piece,1,[id],false,variantOf(id));
        notes.push(`${piece.name} (${piece.furnitureName}): no mira al frente del mueble y no se puede medir cuánto lugar tiene detrás. Definí a mano el largo de la corredera.`);
      }
      addHandles(piece,drawers,()=>'drawer');
    }
  }
  // 0.8.57: cuatro soportes por estante regulable. El diámetro es parte del nombre: uno de Ø5 no entra en un agujero de Ø6.
  for(const f of furniture)if(f.shelfHoles){
    const {diameterMm,shelves}=f.shelfHoles,chosen=new Set(shelves.map(s=>s.pieceId));
    for(const piece of data.pieces){
      const ids=piece.furnitureId===f.id?piece.ids.filter(id=>chosen.has(id)):[];if(!ids.length)continue;
      const key=`support:${diameterMm}`,quantity=SUPPORTS_PER_SHELF*ids.length;let line=lines.get(key);
      if(!line)lines.set(key,line={key,kind:'support',name:`${NAMES.support(null)} Ø${plainMm(diameterMm)}`,unit:'u',lengthMm:null,quantity:0,...matchFicha(catalog,'support',null,diameterMm),sources:[]});
      line.quantity+=quantity;line.sources.push({piece,ids,perPiece:SUPPORTS_PER_SHELF,quantity});
    }
  }
  // 0.8.71: patas y tramos de barra, por el nombre y las medidas de cada pieza. Lo elegido para una pieza («no lleva herrajes») manda.
  for(const piece of data.pieces){
    const f=byId.get(piece.furnitureId),byKey=new Map<string,{line:()=>HardwareLine;ids:string[]}>();
    if(hardwareRole(piece.name)||(!barName(piece.name)&&!legName(piece.name)))continue;
    for(const id of piece.ids)if(!roles[id]){
      const own=f?.pieces.find(p=>p.id===id),dims=own?.dimensions||[piece.lengthMm,piece.widthMm,piece.thicknessMm],leg=legOf(piece.name,dims),bar=barOf(piece.name,dims,!!own&&roundSection(sectionPoints(own)));
      const hardware=catalog.filter(item=>item.kind==='hardware'),painted=piece.material?.catalogId?hardware.filter(item=>item.id===piece.material!.catalogId):[],
        // Pintadas con fichas distintas son artículos distintos, aunque midan lo mismo.
        chosen=painted.length?`:${painted[0].id}`:'';
      if(leg){const key=`leg:${leg.article}${chosen}`;byKey.set(key,{ids:[...(byKey.get(key)?.ids||[]),id],
        line:()=>({key,kind:'leg',name:leg.article,unit:'u',lengthMm:null,quantity:0,...oneFicha(painted.length?painted:hardware.filter(item=>legFicha(item.name,leg.heightMm))),sources:[]})});}
      else if(bar){
        const material=piece.material?.name?.trim()||null,key=`bar:${bar.article}:${material||''}:${bar.lengthMm}${chosen}`;
        byKey.set(key,{ids:[...(byKey.get(key)?.ids||[]),id],line:()=>{
          const match=oneFicha(painted.length?painted:hardware.filter(item=>barFicha(item.name,piece.name,bar.section))),cut=`, tramo de ${plainMm(bar.lengthMm)} mm`;
          return {key,kind:'bar',name:bar.article+cut,unit:'u',lengthMm:bar.lengthMm,quantity:0,...match,...(match.ficha?{ficha:{...match.ficha,name:match.ficha.name+cut}}:{}),sources:[],bar:{article:bar.article,material:painted.length?null:material}};
        }});
      }
    }
    for(const [key,{line:make,ids}] of byKey){
      let line=lines.get(key);if(!line)lines.set(key,line=make());
      line.quantity+=ids.length;line.sources.push({piece,ids,perPiece:1,quantity:ids.length});
    }
  }
  const order:HardwareKind[]=['hinge','runner','piston','handle','lock','support','leg','bar'];
  return {lines:[...lines.values()].sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||(a.lengthMm??0)-(b.lengthMm??0)),notes:[...new Set(notes)],...(bare.length?{withoutHandle:bare}:{}),...(fronts.length?{fronts}:{}),...(Object.keys(turns).length?{turns}:{}),...(Object.keys(noHandle).length?{noHandle}:{})};
}

/** Cuántos hay de cada uno, para los totales de Herrajes y de Piezas (0.8.50: unidades, no renglones). Lo agregado a mano
 * suma a su clase si es el mismo herraje que uno calculado o una corredera; lo demás va junto, también por unidades (0.8.51). */
export function hardwareTotals(lines:Pick<HardwareLine,'kind'|'quantity'|'name'|'ficha'>[],manual:Pick<ManualLine,'name'|'quantity'|'unit'>[]):string[]{
  const kinds=new Map(lines.map(line=>[sameName(line.ficha?.name||line.name),line.kind])),total={hinge:0,runner:0,piston:0,handle:0,support:0,leg:0,bar:0,lock:0,other:0};
  for(const line of lines)total[line.kind]+=line.quantity;
  for(const line of manual){const kind=line.unit==='par'?'runner':kinds.get(sameName(line.name));if(kind)total[kind]+=line.quantity;else total.other+=line.quantity;}
  return ([[total.hinge,'bisagra','bisagras'],[total.runner,'par de correderas','pares de correderas'],[total.piston,'pistón','pistones'],[total.handle,'tirador','tiradores'],[total.lock,'cerradura','cerraduras'],[total.support,'soporte de estante','soportes de estante'],[total.leg,'pata','patas'],[total.bar,'tramo de barra','tramos de barra'],[total.other,'agregado a mano','agregados a mano']] as const)
    .filter(([count])=>count>0).map(([count,one,many])=>`${count.toLocaleString('es-AR')} ${count===1?one:many}`);
}

/** Cómo se nombra una puerta hecha de varias piezas. */
export const doorOf=(ids:readonly string[])=>`Puerta de ${ids.length} piezas`;
/** Las piezas de una fila de origen, con todas las que forman cada puerta. */
export const sourceIds=(source:HardwareSource)=>[...new Set(source.ids.flatMap(id=>source.parts?.[id]||[id]))];
/** El nombre de una fila de origen: el de la pieza, o «Puerta de 5 piezas». */
export function sourceName(source:HardwareSource):string{
  const whole=source.ids.map(id=>source.parts?.[id]);
  return whole[0]&&whole.every(ids=>ids?.length===whole[0]!.length)?doorOf(whole[0]):source.piece.name;
}
/** «Puerta ×2: 3 c/u» para la columna de origen. */
export function sourceText(source:HardwareSource):string{
  const count=source.quantity/source.perPiece;
  return `${sourceName(source)}${count>1?` ×${count}`:''}${source.perPiece>1?`: ${source.perPiece} c/u`:''}`;
}

/** Piezas que por su forma y posición parecen puerta o frente de cajón (la misma clasificación de Sugerencias de
 * nombres, con el frente confirmado) pero su nombre no lo dice y no se eligió nada para ellas en Piezas. Una por fila
 * del listado y función. 0.8.49: ni la trasera («Contrafrente», «Fondo») ni otra pieza de un cajón que ya tiene frente. `unconfirmed`: muebles sin frente confirmado, donde no se puede sugerir. */
/** `sliding` (0.8.53): la puerta parece corrediza: suma tirador y ninguna bisagra. */
export type ShapeSuggestion={key:string;piece:CutlistPiece;ids:string[];role:HardwareRole;reason:string;sliding?:boolean};
export function shapeSuggestions(furniture:Furniture[],rows:CutlistPiece[],roles:HardwareRoles={}):{suggestions:ShapeSuggestion[];unconfirmed:string[]}{
  const rowOf=new Map(rows.flatMap(row=>row.ids.map(id=>[id,row] as const))),found=new Map<string,ShapeSuggestion>(),unconfirmed:string[]=[];
  for(const f of furniture){
    if(!rows.some(row=>row.furnitureId===f.id))continue;
    const orientation=f.naming?.reference;
    if(!orientation?.confirmed){unconfirmed.push(rows.find(row=>row.furnitureId===f.id)!.furnitureName);continue;}
    const fronts=f.pieces.flatMap(({id})=>{const row=rowOf.get(id),own=row&&(roles[id]||hardwareRole(row.name))==='drawer';const range=own?pieceRanges(f,id):null;return range?[{range,group:id.slice(0,id.lastIndexOf('/')+1)}]:[];});
    // Del mismo cajón: dentro del grupo donde está el frente (o del mueble, si el frente está suelto).
    const solved=(id:string)=>{const range=fronts.length?pieceRanges(f,id):null;return !!range&&fronts.some(front=>id.startsWith(front.group)&&covers(front.range,range));};
    for(const proposal of nameSuggestions(f,orientation,true)){
      const role=hardwareRole(proposal.base);
      if(!role)continue;
      for(const id of proposal.ids){
        const row=rowOf.get(id);
        if(!row||roles[id]||hardwareRole(row.name)||neverOpens(row.name)||BACK.test(plain(row.name))||solved(id))continue;
        const sliding=slidingDoor(proposal.base),key=`${row.id}:${role}`,entry=found.get(key);
        // Solo la primera frase: el resto del motivo habla de nombres, no de herrajes.
        if(entry)entry.ids.push(id);else found.set(key,{key,piece:row,ids:[id],role,reason:proposal.reason.split(/(?<=\.)\s/)[0],...(sliding?{sliding}:{})});
      }
    }
  }
  return {suggestions:[...found.values()],unconfirmed};
}

/** 0.8.58: puertas que suman bisagras por su nombre («Puerta») y por su forma parecen corredizas: dos hojas en planos
 * distintos que se pisan. Solo avisa: las bisagras se sacan desde el aviso. */
export function slidingSuspects(f:Furniture,lines:readonly HardwareLine[]):HardwareSource[]{
  const hinged=lines.filter(line=>line.kind==='hinge').flatMap(line=>line.sources),orientation=f.naming?.reference;
  if(!hinged.length||!orientation?.confirmed)return [];
  const leaves=new Set(nameSuggestions(f,orientation,true).filter(s=>slidingDoor(s.proposed||s.base)).flatMap(s=>s.ids));
  return hinged.flatMap(source=>{const ids=source.ids.filter(id=>(source.parts?.[id]||[id]).some(part=>leaves.has(part)));return ids.length?[{...source,ids,quantity:source.perPiece*ids.length}]:[];});
}
/** «P01 y P02 parecen corredizas.» */
export function slidingText(sources:readonly HardwareSource[]):string{
  const count=sources.reduce((sum,source)=>sum+source.ids.length,0);
  const labels=[...new Set(sources.flatMap(({piece,ids})=>ids.map(id=>piece.idCodes?.[piece.ids.indexOf(id)]||(piece.ids.length===1&&piece.code)||piece.name)))],last=labels[labels.length-1];
  const who=labels.length>1?`${labels.slice(0,-1).join(', ')} y ${last}`:count>1?`${last} ×${count}`:last;
  return count===1?`${who} parece corrediza.`:`${who} parecen corredizas.`;
}

// --- Herrajes agregados a mano (0.8.41) ------------------------------------------------------------------------
/** Línea agregada a mano en el módulo Herrajes, con su ficha de la biblioteca si sigue activa. 0.8.50: las correderas van
 * por par, como las calculadas. */
export type ManualLine={id:string;name:string;quantity:number;unit:'u'|'par';ficha:HardwareFicha|null;catalogId:string|null};
/** Fichas de herraje que se pueden elegir al agregar (activas, ordenadas por nombre; la favorita primero). */
export const hardwareFichas=(items:HardwareCatalogItem[])=>items.filter(item=>item.kind==='hardware')
  .sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)||a.name.localeCompare(b.name,'es'));
/** 0.8.58: dos nombres del mismo herraje: no cuentan mayúsculas ni espacios de más. La misma comparación en todos lados. */
export const sameName=(name:string)=>name.normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase('es');
/** Lo agregado a mano de un mueble: el nombre de la ficha manda si sigue en la biblioteca; si no, el guardado. 0.8.58: un
 * nombre libre escrito igual que una sola ficha es ese artículo, con su nombre y su SKU. */
export function manualLines(rows:readonly ManualHardware[]|undefined,catalog:HardwareCatalogItem[]=[]):ManualLine[]{
  const fichas=catalog.filter(item=>item.kind==='hardware'),byId=new Map(fichas.map(item=>[item.id,item]));
  const named=(name:string)=>{const found=fichas.filter(item=>sameName(item.name)===sameName(name));return found.length===1?found[0]:undefined;};
  return (rows||[]).map(row=>{const item=row.catalogId?byId.get(row.catalogId):named(row.name);
    const name=item?.name||row.name;
    return {id:row.id,name,quantity:row.quantity,unit:runnerName(name)?'par':'u',ficha:item?{id:item.id,name:item.name,sku:item.sku||null}:null,catalogId:row.catalogId||null};});
}
/** El mismo herraje que una línea calculada: va en su renglón, como en la hoja A4 (0.8.50). */
export const sameHardware=(line:HardwareLine,manual:ManualLine)=>sameName(line.ficha?.name||line.name)===sameName(manual.name)&&line.unit===manual.unit&&!(manual.catalogId&&!manual.ficha);
/** Cantidad válida para guardar: entero de 1 a MANUAL_HARDWARE_QUANTITY_MAX; null si no lo es. */
export function manualQuantity(value:string|number):number|null{
  const number=typeof value==='number'?value:Number(String(value).trim().replace(',','.'));
  return Number.isInteger(number)&&number>=1&&number<=MANUAL_HARDWARE_QUANTITY_MAX?number:null;
}
/** Nombre libre válido: sin espacios de más, de 1 a 80 caracteres y sin caracteres de control. */
export function manualName(value:string):string|null{
  const text=value.replace(/\s+/g,' ').trim();
  return text&&text.length<=80&&!/[\x00-\x1f]/.test(text)?text:null;
}
let manualSequence=0;
/** Identificador corto para una línea nueva (letras, números y guiones, como pide guide_store.rb). */
export const newManualId=()=>`h${Date.now().toString(36)}${(manualSequence++).toString(36)}${Math.floor(Math.random()*1296).toString(36)}`;
/** Agrega una línea: con ficha, suma a la misma ficha si ya estaba; sin ficha, a la del mismo nombre. */
export function addManual(rows:readonly ManualHardware[]|undefined,entry:{name:string;quantity:number;catalogId?:string},id=newManualId()):ManualHardware[]{
  const list=[...(rows||[])];
  const same=list.findIndex(row=>entry.catalogId?row.catalogId===entry.catalogId:!row.catalogId&&sameName(row.name)===sameName(entry.name));
  if(same>=0){list[same]={...list[same],quantity:Math.min(MANUAL_HARDWARE_QUANTITY_MAX,list[same].quantity+entry.quantity)};return list;}
  if(list.length>=MANUAL_HARDWARE_MAX)throw new Error(`Un mueble admite hasta ${MANUAL_HARDWARE_MAX} herrajes agregados.`);
  return [...list,{id,name:entry.name,quantity:entry.quantity,...(entry.catalogId?{catalogId:entry.catalogId}:{})}];
}
