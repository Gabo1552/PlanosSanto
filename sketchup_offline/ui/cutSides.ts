// 0.8.58: Largo y Ancho en el orden del corte. El modelo da las medidas de mayor a menor; con veta, el largo es la medida a lo largo de la
// veta y puede ser la menor (un frente de cajón de 596 × 200 con la veta vertical se corta 200 × 596). Lo decide la lectura de Piezas, la
// misma que arma el TXT: acá solo se copia a cada pieza para que Muebles y la hoja A4 escriban lo mismo.
import type {Furniture,Project} from '../../lib/model';
import type {CutlistPiece} from './cutlistModel';

type Cut=Pick<CutlistPiece,'lengthMm'>;
export const CUT_SIDES_NOTICE='No se pudo leer la veta de las piezas: Largo y Ancho salen de mayor a menor. Para cortar, usá Piezas o el TXT.';
/** ¿El largo que dice Piezas es el lado más corto? */
export function cutsShort(dimensions:readonly number[],cut:Cut|undefined):boolean{
  const along=cut?.lengthMm;if(typeof along!=='number'||!(dimensions[0]-dimensions[1]>.01))return false;
  return Math.abs(along-dimensions[1])<Math.abs(along-dimensions[0]);
}
/** El mueble con el orden de Piezas en cada pieza; el mismo objeto si nada cambia. */
export function withCutSides(f:Furniture,cuts:ReadonlyMap<string,Cut>|undefined):Furniture{
  if(!cuts||!f.pieces.some(p=>cutsShort(p.dimensions,cuts.get(p.id))))return f;
  return {...f,pieces:f.pieces.map(p=>cutsShort(p.dimensions,cuts.get(p.id))?{...p,grainShort:true as const}:p)};
}
export const projectWithCutSides=(project:Project,cuts:ReadonlyMap<string,Cut>|undefined):Project=>cuts?{...project,furniture:project.furniture.map(f=>withCutSides(f,cuts))}:project;
