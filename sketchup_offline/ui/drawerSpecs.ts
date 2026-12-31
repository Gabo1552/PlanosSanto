// 0.9.3 · Lo que mide cada cajón, para mirarlo en Herrajes contra lo que pide su corredera. Lógica pura sobre lo que ya encontró
// hardwarePlacement.ts (frente, caja y laterales); los números de cada corredera son los de ahí.
import type {DrawerBox,Ranges} from './hardwareModel';
export type RunnerRule={/** Lo que la caja mide de menos que el hueco, por fuera. */less:number;under:number;over:number;/** Lo que pide detrás del frente además de su largo. */behind:number;/** La oculta va con una caja de su mismo largo. */exact:boolean};
/** Medidas en mm; null, lo que no se ve en el dibujo. `want`: cuánto tendría que medir lo que no cierra. */
export type DrawerSpecs={front:[number,number];box:[number,number,number]|null;sideMm:number|null;inside:number|null;gaps:[number,number]|null;bottomMm:number|null;want:{width?:number;length?:number;room?:[number,number];centered?:false}};
const round=(value:number)=>Math.round(value*10)/10,size=([from,to]:number[])=>to-from;
/** `faces`: los laterales del mueble; `boards`, todas las piezas; `room`, del frente hasta el fondo; `shortest`, la corredera más corta. */
export function drawerSpecs({front,box,faces,boards,rule,lengthMm,room,shortest}:{front:Ranges;box:DrawerBox|null;faces:readonly [Ranges,Ranges]|null;boards:readonly Ranges[];rule:RunnerRule|null;lengthMm:number|null;room:number|null;shortest:number}):DrawerSpecs{
  const inside=faces?faces[1].ancho[0]-faces[0].ancho[1]:null,want:DrawerSpecs['want']={},own=box&&box.right.ancho[1]-box.left.ancho[0];
  // Un cajón suelto, sin mueble: sus propios costados no son laterales.
  const loose=!!box&&!!faces&&(Math.abs(faces[0].ancho[0]-box.left.ancho[0])<=.5||Math.abs(faces[1].ancho[0]-box.right.ancho[0])<=.5);
  const gaps:[number,number]|null=box&&faces&&!loose?[round(box.left.ancho[0]-faces[0].ancho[1]),round(faces[1].ancho[0]-box.right.ancho[1])]:null;
  if(own!=null&&inside!=null&&gaps&&rule){
    const ideal=round(inside-rule.less);
    if(own-ideal>rule.over||ideal-own>rule.under)want.width=ideal;else if(Math.abs(gaps[0]-gaps[1])>3)want.centered=false;
  }
  if(box&&lengthMm===null&&box.length<shortest)want.length=shortest;
  else if(box&&lengthMm!==null&&rule?.exact&&(box.length>lengthMm+2||box.length<lengthMm-12))want.length=lengthMm;
  // La caja pasa del fondo del mueble, o detrás del frente no entra ni la corredera más corta.
  const back=box?front.profundidad[0]-Math.min(box.left.profundidad[0],box.right.profundidad[0]):0;
  if(room!==null&&rule&&lengthMm===null&&room<shortest+rule.behind)want.room=[round(room),shortest+rule.behind];
  else if(box&&room!==null&&back>room+1){want.length=round(box.length-(back-room));}
  const bottoms=box?boards.filter(r=>size(r.alto)<=25&&r.ancho[0]>=box.left.ancho[0]-1&&r.ancho[1]<=box.right.ancho[1]+1&&size(r.ancho)>=(box.right.ancho[0]-box.left.ancho[1])*.8&&size(r.profundidad)>=box.length/2
    &&r.alto[0]>=box.left.alto[0]-25&&r.alto[1]<=(box.left.alto[0]+box.left.alto[1])/2):[];
  return {front:[round(size(front.ancho)),round(size(front.alto))],box:box&&[round(own!),round(Math.max(size(box.left.alto),size(box.right.alto))),round(box.length)],sideMm:box&&round(Math.max(size(box.left.ancho),size(box.right.ancho))),
    inside:inside===null||loose?null:round(inside),gaps,bottomMm:bottoms.length?round(size(bottoms.sort((a,b)=>a.alto[0]-b.alto[0])[0].alto)):null,want};
}
