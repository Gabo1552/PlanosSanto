// 0.8.44 «Salidas y App Santo»: avisos antes de exportar el CSV de Piezas o el paquete de obra, y al generar las guías.
// No frenan nada (un CSV de una sección o un paquete de prueba siguen saliendo); dicen qué revisar y llevan a Muebles.
// SAL-02: App Santo empareja los módulos por el nombre del mueble; nombres repetidos o los que pone SketchUp
// («Grupo#15») mezclan módulos. SAL-17: un mueble de tamaño imposible o con otros muebles adentro suele ser el
// ambiente entero elegido como un solo mueble. Lógica pura, sin React ni puente.
import type {Furniture} from '../../lib/model';
import {moduleFromName} from '../../lib/naming';
import {furnitureEnvelope,isNoteNotice} from '../../lib/scene';
import {isDimensionNotice} from '../../lib/dimensions';

export type FurnitureCheckKind='repeated'|'generic'|'size'|'nested';
export type FurnitureCheck={kind:FurnitureCheckKind;furnitureIds:string[];text:string};

/** Nombre que pone SketchUp (o ninguno): «Grupo#15», «Componente#3», «Group#2», «Component», «Sin nombre». */
export const DEFAULT_FURNITURE_NAME=/^(?:sin nombre|grupo|group|componente|component)\s*(?:#\s*\d+)?$/i;
export const isDefaultFurnitureName=(name:string)=>!name.trim()||DEFAULT_FURNITURE_NAME.test(name.trim());
/** Tope de un mueble, de mayor a menor (mm): más que esto en cualquiera de sus tres medidas ordenadas es sospechoso. */
export const FURNITURE_LIMIT_MM=[3000,2800,1200] as const;
/** Un grupo interno con tantas piezas ya es un mueble (un cajón tiene 5 o 6). */
export const NESTED_MIN_PIECES=8;

const quote=(names:readonly string[],max=3)=>names.slice(0,max).map(name=>`«${name}»`).join(', ')+(names.length>max?'…':'');

/** Nombres repetidos y nombres de SketchUp, con el nombre que va al CSV y al paquete (el de la ventana). */
export function furnitureNameChecks(list:readonly {id:string;name:string}[]):FurnitureCheck[]{
  const byName=new Map<string,string[]>();
  for(const {id,name} of list){const key=name.trim();byName.set(key,[...(byName.get(key)||[]),id]);}
  const checks:FurnitureCheck[]=[];
  for(const [name,ids] of byName)if(ids.length>1)
    checks.push({kind:'repeated',furnitureIds:ids,text:`Hay ${ids.length} muebles llamados «${name||'sin nombre'}».`});
  const generic=[...byName].filter(([name,ids])=>ids.length===1&&isDefaultFurnitureName(name));
  if(generic.length)checks.push({kind:'generic',furnitureIds:generic.flatMap(([,ids])=>ids),
    text:generic.length===1?`«${generic[0][0]||'sin nombre'}» tiene el nombre que puso SketchUp.`
      :`${generic.length} muebles tienen el nombre que puso SketchUp (${quote(generic.map(([name])=>name||'sin nombre'))}).`});
  return checks;
}

/** Grupos internos con NESTED_MIN_PIECES piezas o más (por la ruta de ids: «101/7/3» está en el grupo «7» de «101»). */
function innerGroups(f:Furniture):number{
  const counts=new Map<string,number>();
  for(const piece of f.pieces){
    const rest=piece.id.startsWith(`${f.id}/`)?piece.id.slice(f.id.length+1).split('/'):[];
    if(rest.length>1)counts.set(rest[0],(counts.get(rest[0])||0)+1);
  }
  return [...counts.values()].filter(count=>count>=NESTED_MIN_PIECES).length;
}
/** Módulos distintos en los nombres de SketchUp de las piezas («SP M13 Puerta» y «SP M14 Lateral»). */
function pieceModules(f:Furniture):string[]{
  return [...new Set(f.pieces.map(piece=>moduleFromName(piece.metadata?.originalName??piece.name)).filter(Boolean))].sort();
}

/** SAL-17: mueble más grande que FURNITURE_LIMIT_MM o con otros muebles adentro. `names`: el nombre de la ventana. */
export function furnitureSizeChecks(furniture:readonly Furniture[],names:ReadonlyMap<string,string>=new Map()):FurnitureCheck[]{
  const checks:FurnitureCheck[]=[];
  for(const f of furniture){
    const name=names.get(f.id)??f.name,size=furnitureEnvelope(f)?.size;
    if(size){
      const sorted=[size.alto,size.ancho,size.profundidad].sort((a,b)=>b-a);
      if(sorted.some((value,index)=>value>FURNITURE_LIMIT_MM[index]+0.5))checks.push({kind:'size',furnitureIds:[f.id],
        text:`«${name}» mide ${[size.alto,size.ancho,size.profundidad].map(Math.round).join(' × ')} mm (alto × ancho × prof.): parece el ambiente entero o varios muebles juntos.`});
    }
    const modules=pieceModules(f),groups=innerGroups(f);
    if(modules.length>1||groups>1)checks.push({kind:'nested',furnitureIds:[f.id],
      text:`«${name}» parece tener otros muebles adentro (${modules.length>1?`piezas de ${modules.join(', ')}`:`${groups} grupos de ${NESTED_MIN_PIECES} piezas o más`}): elegí cada mueble por separado.`});
  }
  return checks;
}

/** Todos los avisos de salida: nombres (con los del listado) y tamaño (con los muebles generados, si están). */
export function exportChecks(list:readonly {id:string;name:string}[],furniture:readonly Furniture[]=[]):FurnitureCheck[]{
  const names=new Map(list.map(({id,name})=>[id,name]));
  return [...furnitureNameChecks(list),...furnitureSizeChecks(furniture.filter(f=>names.size===0||names.has(f.id)),names)];
}

/** Aviso en una línea para después de generar o exportar: los primeros `max` y cuántos más hay. */
export function checksSummary(checks:readonly FurnitureCheck[],max=2):string{
  if(!checks.length)return '';
  const shown=checks.slice(0,max).map(check=>check.text).join(' ');
  const rest=checks.length-max;
  const naming=checks.some(check=>check.kind==='repeated'||check.kind==='generic');
  return `${shown}${rest>0?` Y ${rest===1?'1 aviso más':`${rest} avisos más`}.`:''} ${naming?'App Santo empareja los muebles por nombre: nombralos en Muebles.':'Revisalo en Muebles.'}`;
}

// 0.8.50 «Planos A4».
/** Ruby frena la lectura de placa y cantos mientras la guía tenga cambios sin guardar (offline.rb). */
export const needsSavedGuide=(message:string)=>/^Guardá los cambios de la guía antes de leer/.test(message);

/** Aviso para después de exportar: qué notas salieron sin flecha y en qué mueble. No frena el PDF. */
export function noteNotices(pages:readonly {name:string;notices?:string[]}[],max=2):string{
  const found=pages.flatMap(page=>(page.notices||[]).filter(isNoteNotice).map(text=>`${page.name}: ${text}`)),rest=found.length-max;
  return `${found.slice(0,max).join(' ')}${rest>0?` Y ${rest===1?'1 mueble más':`${rest} muebles más`} con notas sin flecha.`:''}`;
}

/** Avisos de «Ajustar vistas»: cada uno una vez. `layout` repite los de `scene` con «Interior: » o «Exterior: » adelante y
 *  avisa de un listado largo que hoy sigue solo en la hoja 2. */
export function viewWarnings(scene:readonly string[],layout:readonly string[]):string[]{
  const plain=(text:string)=>text.replace(/^(?:Exterior|Interior): /,'');
  return [...new Set([...scene,...layout.filter(text=>!scene.includes(plain(text))&&!/^El listado no cabe /.test(text))])];
}
/** 0.8.51: los avisos del dibujo que no dejan componer la hoja (los de cotas y notas solo informan). */
export const blockingWarnings=(scene:readonly string[]):string[]=>scene.filter(text=>!isDimensionNotice(text)&&!isNoteNotice(text));
