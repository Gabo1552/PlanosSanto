// 0.9.3 · Ficha «Cajones» de cada mueble en Herrajes: lo que mide cada uno y, si algo no cierra, cuánto tendría que medir.
import {formatMm} from './cutlistModel';
import type {DrawerRunner} from './hardwarePlacement';
const times=(values:readonly number[])=>values.map(formatMm).join(' × ');
type Row={label:string;value:string;want?:string};
/** Los renglones de un cajón. */
export function drawerRows(drawer:DrawerRunner):Row[]{
  const {front,box,sideMm,inside,gaps,bottomMm,want}=drawer.specs;
  return [
    {label:'Frente',value:times(front)},
    {label:'Caja',value:box?`${times(box)}, lateral de ${formatMm(sideMm!)}`:'no la encontré en el dibujo',want:[want.width!=null&&`va de ${formatMm(want.width)} de ancho`,want.length!=null&&`va de ${formatMm(want.length)} de largo`].filter(Boolean).join(' y ')||undefined},
    ...(inside!=null?[{label:'Hueco',value:formatMm(inside),want:want.room?`detrás del frente hay ${formatMm(want.room[0])} y hacen falta ${formatMm(want.room[1])}`:undefined}]:[]),
    ...(gaps?[{label:'Luz por lado',value:gaps[0]===gaps[1]?formatMm(gaps[0]):`${formatMm(gaps[0])} y ${formatMm(gaps[1])}`,want:want.centered===false?'la caja no está centrada':undefined}]:[]),
    {label:'Corredera',value:`${drawer.type==='hidden'?'oculta':'telescópica'}${drawer.lengthMm?` de ${formatMm(drawer.lengthMm)}`:', no entra ninguna'}`},
    ...(box?[{label:'Fondo',value:bottomMm!=null?`de ${formatMm(bottomMm)}`:'no lo encontré'}]:[]),
  ];
}
export default function DrawerSpecsCard({drawers,labelOf}:{drawers:readonly DrawerRunner[];labelOf:(drawer:DrawerRunner)=>string}){
  const cards=drawers.map(drawer=>({drawer,rows:drawerRows(drawer)})),off=cards.filter(card=>card.rows.some(row=>row.want)).length;
  // Con más de dos, plegada: de un vistazo se ve si hay algo para corregir.
  return <details className="drawer-specs" open={drawers.length<3}>
    <summary>Medidas de {drawers.length===1?'su cajón':`sus ${drawers.length} cajones`} <small>en mm</small>{off>0&&<strong> · {off===1?'1 para corregir':`${off} para corregir`}</strong>}</summary>
    {cards.map(({drawer,rows})=><div key={drawer.pieceId} className="drawer-spec" data-drawer-specs={drawer.pieceId}><h4>{labelOf(drawer)}</h4>
      <dl>{rows.map(row=><div key={row.label} className={row.want?'is-off':undefined}><dt>{row.label}</dt><dd>{row.value}{row.want&&<strong> → {row.want}</strong>}</dd></div>)}</dl></div>)}
  </details>;
}
