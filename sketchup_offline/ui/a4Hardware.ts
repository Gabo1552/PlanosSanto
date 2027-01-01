// FUN-07 (0.8.44): herrajes de un mueble para su hoja A4. Las mismas cuentas que el módulo Herrajes, el CSV y el
// paquete de obra (computeHardware y manualLines), sobre las piezas del mueble en lugar del listado de Ruby: el
// conteo es por pieza física, así que agrupar filas no cambia los números.
import type {Furniture} from '../../lib/model';
import {AMOUNT_DEFAULTS,type Amounts} from './amounts';
import type {HandleChoice} from './handles';
import type {CutlistPiece} from './cutlistModel';
import {withLeds,type LedRun} from './led';
import {computeHardware,manualLines,sameName,type HardwareCatalogItem,type HardwareRoles,type HardwareSetups} from './hardwareModel';

/** `roles`: lo elegido en Piezas por pieza física (sin leer: los herrajes salen por el nombre, como el CSV).
 * `catalog`: fichas activas de la biblioteca para nombrar los herrajes (sin ellas, el nombre genérico). */
export type A4HardwareSource={roles?:HardwareRoles;catalog?:HardwareCatalogItem[];/** 0.8.65: cierre, tipo y alturas elegidos por pieza. */setups?:HardwareSetups;
  /** 0.8.66: el lado de las bisagras de cada puerta, que decide el codo. */sides?:Readonly<Record<string,'left'|'right'>>;
  /** 0.8.70: sumar la hoja de armado, con los tornillos de cada unión. */assembly?:boolean;/** 0.8.72: las cantidades de este taller. */amounts?:Amounts;/** 0.9.3: el tirador de la obra, o que no lleva. */handles?:HandleChoice;/** 0.9.3: los tramos de LED dibujados en el modelo. */leds?:readonly LedRun[]};
/** Una línea del bloque «Herrajes»: `unit` «u» o «par» (correderas). `manual`: solo agregada a mano en Herrajes. */
export type A4HardwareLine={name:string;quantity:number;unit:'u'|'par';manual:boolean};

/** Lo que computeHardware lee de cada fila: nombre, ids, mueble y el lado más largo (solo sin mueble generado). */
export function pieceRows(f:Furniture):CutlistPiece[]{
  return f.pieces.map(p=>({id:p.id,ids:[p.id],code:p.code,codes:[p.code],name:p.name,furnitureId:f.id,furnitureName:f.name,quantity:1,
    lengthMm:Math.max(...p.dimensions),widthMm:0,thicknessMm:0,rectangular:true,mirrored:false,material:null,sectionKey:'',edges:[],strips:[],grain:'none',notes:[]}) as unknown as CutlistPiece);
}
/** Herrajes calculados (bisagras, correderas, tiradores) y los agregados a mano, con la ficha de la biblioteca si la hay.
 * 0.8.50: el mismo herraje va en un solo renglón, con la suma. */
export function furnitureHardware(f:Furniture,{roles={},catalog=[],setups={},sides={},amounts=AMOUNT_DEFAULTS,handles,leds=[]}:A4HardwareSource={}):A4HardwareLine[]{
  const pieces=pieceRows(f),computed=withLeds(computeHardware({pieces},[f],catalog,roles,setups,sides,amounts.rails,handles),leds,pieces,catalog).lines.map((line):A4HardwareLine=>({name:line.ficha?.name||line.name,quantity:line.quantity,unit:line.unit,manual:false}));
  const rows=new Map<string,A4HardwareLine>();
  for(const line of [...computed,...manualLines(f.hardware,catalog).map((line):A4HardwareLine=>({name:line.name,quantity:line.quantity,unit:line.unit,manual:true}))]){
    const key=`${line.unit}:${sameName(line.name)}`,same=rows.get(key);
    if(same)same.quantity+=line.quantity;else rows.set(key,line);
  }
  return [...rows.values()];
}
/** «8 u», «1 par», «3 pares». */
export const hardwareQuantity=(line:Pick<A4HardwareLine,'quantity'|'unit'>)=>line.unit==='par'?`${line.quantity} ${line.quantity===1?'par':'pares'}`:`${line.quantity} u`;
