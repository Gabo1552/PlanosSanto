// «Paquete de obra» (0.8.35): arma el JSON planos-santo.obra.v1 para el visor 3D de App Santo con lo mismo que
// ya tiene la ventana: el listado de Piezas (nombres de mueble y de pieza, códigos y material, igual que el CSV)
// y los muebles generados (matriz mundo y caja local de cada pieza, medidas totales como en las cotas del A4).
// Solo lectura: no pide nada a SketchUp; Ruby después lo compara con el modelo vigente y lo escribe.
import {bounds,type Furniture} from '../../lib/model';
import {commonModule,moduleFromName} from '../../lib/naming';
import {OBRA_SCHEMA,obraSchema,type Obra,type ObraHerraje,type ObraPieza} from '../../lib/obra';
import {furnitureEnvelope} from '../../lib/scene';
import {hexColor,type CutlistData,type CutlistPiece} from './cutlistModel';
import {withLeds,type LedRun} from './led';
import {computeHardware,manualLines,type HardwareCatalogItem,type HardwareRoles,type HardwareSetups} from './hardwareModel';
import type {HandleChoice} from './handles';

const STALE='El listado de Piezas no corresponde a los muebles generados: volvé a generar Piezas y exportá de nuevo.';
const round=(value:number,digits:number)=>{const factor=10**digits,result=Math.round(value*factor)/factor;return Object.is(result,-0)?0:result;};
/** Rotación y escala con 6 decimales (error < 0,01 mm a 10 m); traslación y medidas con 2 (centésima de mm). */
const roundMatrix=(m:number[])=>m.map((value,index)=>round(value,index>=12&&index<=14?2:6));
const roundVec=(v:number[])=>v.map(value=>round(value,2)) as [number,number,number];

/** `catalog`: fichas de la biblioteca para nombrar los herrajes calculados (0.8.36); sin ellas van con el nombre genérico. */
export type ObraInput={version:string;exportedAt:string;data:CutlistData;furniture:Furniture[];catalog?:HardwareCatalogItem[];roles?:HardwareRoles;setups?:HardwareSetups;/** 0.8.66: el lado de las bisagras de cada puerta, que decide el codo. */sides?:Readonly<Record<string,'left'|'right'>>;/** 0.8.72: rieles por hoja corrediza. */rails?:number;/** 0.9.3: el tirador de la obra, o que no lleva. */handles?:HandleChoice;/** 0.9.3: los tramos de LED dibujados en el modelo. */leds?:readonly LedRun[]};

/** Código de una pieza física: el de Ruby por pieza (`idCodes`); sin él, el de la fila solo si es de una pieza. */
function codeOf(piece:CutlistPiece,index:number):string{
  if(piece.idCodes&&piece.idCodes.length===piece.ids.length)return piece.idCodes[index]||'';
  return piece.ids.length===1?piece.code||'':'';
}

export function buildObra({version,exportedAt,data,furniture,catalog=[],roles={},setups={},sides={},rails,handles,leds=[]}:ObraInput):Obra{
  const byId=new Map(furniture.map(f=>[f.id,f]));
  const colors=new Map(data.sections.map(section=>[section.key,hexColor(section.colorRgb)]));
  const rows=new Map<string,{piece:CutlistPiece;code:string}>();
  for(const piece of data.pieces)piece.ids.forEach((id,index)=>rows.set(id,{piece,code:codeOf(piece,index)}));
  let used=0;
  const muebles=data.furniture.map(entry=>{
    const f=byId.get(entry.id);
    if(!f)throw new Error(STALE);
    const piezas=f.pieces.map((p):ObraPieza=>{
      const row=rows.get(p.id);
      if(!row||row.piece.furnitureId!==entry.id)throw new Error(STALE);
      used++;
      const {piece}=row,box=bounds(p.mesh),material=piece.material;
      return {id:p.id,codigo:row.code,nombre:piece.name,
        material:material?{nombre:material.name||'Sin material',sku:material.sku||null,color:colors.get(piece.sectionKey)??null}:{nombre:'Sin material',sku:null,color:null},
        medidas:roundVec([piece.lengthMm,piece.widthMm,piece.thicknessMm]),
        caja:{min:roundVec(box.min.toArray()),max:roundVec(box.max.toArray())},transform:roundMatrix(p.transform)};
    });
    // 0.8.71: un tramo de barra va sin SKU: el de la ficha es el de la barra entera.
    const own=data.pieces.filter(piece=>piece.furnitureId===entry.id),herrajes=withLeds(computeHardware({pieces:own},[f],catalog,roles,setups,sides,rails,handles),leds,own,catalog).lines.map((line):ObraHerraje=>({
      nombre:line.ficha?.name||line.name,sku:line.bar?null:line.ficha?.sku||null,cantidad:line.quantity,unidad:line.unit,largo:line.lengthMm,
      piezas:[...new Set(line.sources.flatMap(source=>source.ids))]}));
    // 0.8.41: lo agregado a mano en Herrajes (guardado con la guía), por mueble y sin pieza.
    for(const line of manualLines(f.hardware,catalog))herrajes.push({nombre:line.name,sku:line.ficha?.sku||null,cantidad:line.quantity,unidad:line.unit,largo:null,piezas:[],origen:'manual'});
    // 0.8.44 (SAL-02): sin módulo en la guía ni en el nombre del mueble, el que repiten los nombres de sus piezas.
    const codigo=f.naming?.moduleCode||moduleFromName(entry.name)||commonModule(piezas.map(p=>p.nombre));
    return {id:entry.id,nombre:entry.name,codigo,medidas:totals(f),piezas,herrajes};
  });
  if(used!==rows.size)throw new Error(STALE);
  return obraSchema.parse({schema:OBRA_SCHEMA,version,modelo:data.modelName,exportado:exportedAt,unidades:'mm',muebles});
}

/** Alto, ancho y profundidad del mueble armado, los mismos de las cotas totales del A4 (lib/scene furnitureEnvelope). */
// SAL-12 (0.8.42): a la centésima, como las piezas; a la décima, 19,049999… (coma flotante de la envolvente) salía 19.
// Un mueble generado siempre tiene piezas (lib/model lo exige), así que la envolvente siempre existe.
function totals(f:Furniture){
  const size=furnitureEnvelope(f)?.size;
  if(!size)throw new Error(`El mueble «${f.name}» no tiene piezas con geometría.`);
  return {alto:round(size.alto,2),ancho:round(size.ancho,2),profundidad:round(size.profundidad,2)};
}

/** App Santo empareja los módulos por nombre: dos muebles con el mismo nombre no se pueden distinguir. */
export function obraNameIssues(obra:Obra):string[]{
  const count=new Map<string,number>();
  for(const m of obra.muebles)count.set(m.nombre,(count.get(m.nombre)||0)+1);
  return [...count].filter(([,n])=>n>1).map(([name,n])=>`Hay ${n} muebles llamados «${name}»: App Santo los empareja por nombre. Renombrá uno en Muebles antes de importar.`);
}
