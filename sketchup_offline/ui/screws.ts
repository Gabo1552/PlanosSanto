// 0.8.70: tornillos de cada mueble según los criterios del taller, para la compra y la hoja de armado. Una unión es el canto de
// un tablero apoyado contra la cara de otro: el tornillo pasa por la cara y entra en el canto. Las uniones salen de cómo están
// dibujadas las piezas, no de sus nombres; los nombres solo sirven para dejar afuera lo que no se atornilla. Nada se guarda.
import type {Furniture} from '../../lib/model';
import {piecePlaces} from '../../lib/placement';
import {frontPieceIds} from '../../lib/scene';
import {isAdjustable,measured,type Row} from '../../lib/shelfHoles';
import {AMOUNT_DEFAULTS,type Amounts} from './amounts';
import {CARCASS_WORDS,pieceName} from './bars';
import {hardwareRole,isInner,neverOpens,type HardwareCatalogItem,type HardwareLine,type HardwareRoles} from './hardwareModel';

/** Medidas en mm. 0.8.72: lo que cada taller resuelve distinto (tornillos por herraje, por frente de cajón y entre módulos) está en amounts.ts.
 * 0.8.71: `deskShort` y `deskLong`, por cada lado corto y cada lado largo de una tapa de escritorio regrosada (criterio del taller). */
export const SCREW_RULES={assembly:50,sideBySide:30,hardware:15,deep:600,margin:60,shortMargin:40,plinth:4,deskShort:2,deskLong:3} as const;
/** Entre la caja y su frente puede quedar dibujada una luz chica. */
const FRONT_GAP=3,/** Una faja de regrosado no es más ancha. */STRIP_MAX=150,RAIL_NAME=/(?<![\p{L}\p{N}])(?:trav(?:esa[nñ]os?)?|list[oó]n(?:es)?|techos?|pisos?)(?![\p{L}\p{N}])/iu,/** Una tapa de escritorio está entre estas alturas. */DESK_FROM=500,DESK_TO=1100,TOP_NAME=/(?<![\p{L}\p{N}])(?:tapas?|sobres?|escritorios?|planos?)(?![\p{L}\p{N}])/iu,DESK=/(?<![\p{L}\p{N}])escritorios?(?![\p{L}\p{N}])/iu;
const TOUCH=1,PLANE=.5,THIN=6.5,THICK=40,MIN_RUN=40,STEP=10,HOLE=20,PLINTH_MAX=200,REACH=14;
export type ScrewJoint={
  /** `edge`: el canto de `into` contra la cara de `through`. `plinth`: el piso sobre la banquina. `modules`: dos módulos cara con cara.
   * 0.8.71: `front`: la caja del cajón contra su frente, desde adentro. `desk`: las dos placas de una tapa de escritorio regrosada. */
  kind:'edge'|'plinth'|'modules'|'front'|'desk';
  through:string;into:string[];
  /** Largo de la unión; 0 en un piso sobre banquina. */
  run:number;count:number;screwMm:number;
  /** Del extremo de la unión al primer tornillo; null cuando se reparten. */
  margin:number|null};
export type ScrewPlan={joints:ScrewJoint[];/** Cantidad por largo, de mayor a menor. */totals:{lengthMm:number;quantity:number}[];
  /** Piezas de las que no se calculan uniones porque están inclinadas. */oblique:string[];/** Uniones donde el de 50 no alcanza: la cara es muy gruesa. */thick:string[];
  /** Tableros que se dejan afuera por su nombre (una mesada, un vidrio). */skipped:string[];/** Dos placas pegadas donde el de 30 atraviesa. */thin:[string,string][]};

type Axis='up'|'across'|'deep';
const AXES:Axis[]=['up','across','deep'];
type Board={row:Row;id:string;thin:Axis;thickness:number;parent:string};
const STONE='(?:vidrios?|espejos?|cristal(?:es)?|m[aá]rmol(?:es)?|granitos?)(?![\\p{L}\\p{N}])';
const NOT_BOARD=new RegExp(`(?<![\\p{L}\\p{N}])${STONE}`,'iu'),NOT_CARCASS=/(?<![\p{L}\p{N}])(?:mesadas?|barral(?:es)?|rieles?|riel|perfil(?:es)?|golas?|patas?|led|z[oó]calos? de aluminio)(?![\p{L}\p{N}])/iu;
/** «Lateral bajo mesada», «Techo led»: manda la primera palabra. Solo queda afuera si dice de qué es: «Estante de vidrio». */
const CARCASS=new RegExp(`^\\s*(?:${CARCASS_WORDS})(?![\\p{L}\\p{N}])`,'iu');
const MADE_OF=new RegExp(`${CARCASS.source}(?:\\s+\\d+)?\\s+(?:de\\s+|en\\s+)?${STONE}`,'iu');
/** «Cajonera móvil» o «patas regulables» dicen cómo es el mueble, no la pieza. */
const OF_UNIT=/(?<![\p{L}\p{N}])(?:(?:cajoneras?|muebles?|m[oó]dulos?|mesas?|islas?|escritorios?|carros?)\s+(?:m[oó]vil(?:es)?|suelt[oa]s?)|patas?\s+(?:regulables?|ajustables?))(?![\p{L}\p{N}])/giu;
/** 0.9.1: la «Pata» de un escritorio hecha con una placa es su lateral. */
const PANEL_LEG=150,LEG=/(?<![\p{L}\p{N}])patas?(?![\p{L}\p{N}])/giu;
const notBoard=(name:string,wide=0)=>CARCASS.test(name)&&!/z[oó]calos? de aluminio/iu.test(name)?MADE_OF.test(name):NOT_BOARD.test(name)||NOT_CARCASS.test(wide>=PANEL_LEG?name.replace(LEG,' '):name);
/** Un fondo de 18 se atornilla aunque el mueble no diga cuál es su frente. */
const BACK=/(?<![\p{L}\p{N}])(?:fondos?|traser[oa]s?|respaldos?|espaldares|espaldar)(?![\p{L}\p{N}])/iu;
const NAMED_LOOSE=/(?<![\p{L}\p{N}])(?:regulables?|m[oó]vil(?:es)?|ajustables?|sueltos?|sueltas?)(?![\p{L}\p{N}])/iu;
const size=(r:readonly number[])=>r[1]-r[0],overlap=(a:readonly number[],b:readonly number[])=>Math.min(a[1],b[1])-Math.max(a[0],b[0]);
const parentOf=(id:string)=>id.includes('/')?id.slice(0,id.lastIndexOf('/')):'';
const tenth=(value:number)=>Math.round(value*10)/10;

/** ¿Hay material de la pieza en ese punto de su cara `axis`=`at`? Con un recorte, no. */
function faceTester(row:Row,axis:Axis,at:number){
  const [u,v]=AXES.filter(a=>a!==axis),flat=(i:number)=>{const p=row.points[i];return [p[u],p[v]] as const;};
  const triangles=row.p.mesh.triangles.filter(t=>t.every(i=>Math.abs(row.points[i][axis]-at)<=PLANE)).map(t=>t.map(flat));
  return (point:Record<Axis,number>)=>{
    const x=point[u],y=point[v],side=(a:readonly number[],b:readonly number[])=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
    return triangles.some(([a,b,c])=>{const s=[side(a,b),side(b,c),side(c,a)];return s.every(n=>n>=-1e-6)||s.every(n=>n<=1e-6);});
  };
}
/** Tornillos de una unión y a qué distancia de cada punta: 2, o 3 si pasa los 600. En una corta (un listón de 80) entran repartidos. */
export function jointScrews(run:number):{count:number;margin:number}{
  const {deep,margin,shortMargin}=SCREW_RULES;
  return {count:run>deep+.5?3:2,margin:run>=4*margin?margin:run>=3*shortMargin?shortMargin:tenth(run/4)};
}

export function screwPlan(f:Furniture,lines:readonly HardwareLine[]=[],roles:HardwareRoles={},amounts:Pick<Amounts,'hinge'|'runner'|'piston'|'drawerFront'|'modules'>=AMOUNT_DEFAULTS):ScrewPlan{
  const joints:ScrewJoint[]=[],oblique:string[]=[],skipped:string[]=[],thin:[string,string][]=[],rows=measured(f);
  if(rows){
    const fronts=new Set(frontPieceIds(f)),drawers=piecePlaces(f).drawers,boards:Board[]=[],faces:Row[]=[];
    for(const row of rows.values()){
      const {id,name,dimensions}=row.p,[long,wide,thickness]=dimensions;
      // 0.8.71: el frente de cajón se atornilla a su caja; la delantera de la caja («Del Caj») es un tablero más.
      const inner=isInner(name)&&drawers.has(id)&&roles[id]!=='drawer';
      if(roles[id]?roles[id]==='drawer':hardwareRole(name)==='drawer'&&!inner)faces.push(row);
      if((roles[id]&&roles[id]!=='none')||(hardwareRole(name)&&!inner)||neverOpens(name)||NAMED_LOOSE.test(pieceName(name).replace(OF_UNIT,''))||isAdjustable(f,id))continue;
      // Ni fondos finos (van con grampas) ni barras y patas.
      if(thickness<=THIN||thickness>THICK||wide<1.5*thickness)continue;
      if(notBoard(pieceName(name),wide)){skipped.push(id);continue;}
      const sorted=AXES.map(axis=>[axis,size(row.box[axis])] as const).sort((a,b)=>a[1]-b[1]);
      if([thickness,wide,long].some((value,i)=>Math.abs(value-sorted[i][1])>PLANE)){oblique.push(id);continue;}
      boards.push({row,id,thin:sorted[0][0],thickness,parent:parentOf(id)});
    }
    const base=Math.min(...[...rows.values()].map(r=>r.box.up[0])),testers=new Map<string,ReturnType<typeof faceTester>>();
    const covered=(b:Board,axis:Axis,at:number)=>{const key=`${b.id}|${axis}|${at.toFixed(2)}`,own=testers.get(key)||faceTester(b.row,axis,at);testers.set(key,own);return own;};
    const plinths=new Map<string,Set<string>>(),around=(a:Board,b:Board)=>AXES.every(axis=>overlap(a.row.box[axis],b.row.box[axis])>=-TOUCH);
    /** Una pieza baja apoyada en el suelo, de canto, bajo un piso: la banquina o el zócalo. */
    const plinth=(b:Board)=>b.thin!=='up'&&size(b.row.box.up)<=PLINTH_MAX&&b.row.box.up[0]-base<=TOUCH;
    /** El piso de un mueble tiene algo de ese mueble que sube más que él; la tapa de un mueble bajo, no. */
    const isFloor=(b:Board)=>boards.some(o=>o!==b&&o.parent===b.parent&&o.row.box.up[1]>b.row.box.up[1]+TOUCH&&around(o,b));
    // La tapa de un escritorio es su tablero horizontal más grande. 0.9.1: o el que se llama así, a la altura de un escritorio: uno en L
    // tiene dos, y en un placard con escritorio el más grande es otro.
    const area=(b:Board)=>size(b.row.box.across)*size(b.row.box.deep),widest=DESK.test(f.name)||boards.some(b=>DESK.test(b.row.p.name))?Math.max(...boards.filter(b=>b.thin==='up').map(area)):Infinity,top=Math.max(...boards.map(b=>b.row.box.up[1]));
    const isDesk=(a:Board,b:Board)=>{
      const main=area(a)>=area(b)?a:b,at=main.row.box.up[0]-base;if(widest===Infinity||at>DESK_TO||(at<DESK_FROM&&top-base>DESK_FROM))return false;
      return area(main)>=.9*widest||[a,b].some(x=>TOP_NAME.test(pieceName(x.row.p.name)));
    };
    // 0.8.72: dos muebles que ya se hermanan cara con cara (apilados, una cajonera bajo la tapa) no llevan además de 50.
    const paired=new Set<string>(),pair=(p:string,q:string)=>[p,q].sort().join('|');
    for(const [i,a] of boards.entries())for(const b of boards.slice(i+1)){
      if(!around(a,b)||drawers.has(a.id)!==drawers.has(b.id)||(drawers.has(a.id)&&a.parent!==b.parent))continue;
      for(const axis of AXES){
        const first=a.row.box[axis][0]<=b.row.box[axis][0]?a:b,second=first===a?b:a,planes=[first.row.box[axis][1],second.row.box[axis][0]];
        if(Math.abs(planes[1]-planes[0])>TOUCH)continue;
        const others=AXES.filter(o=>o!==axis);if(others.some(o=>overlap(a.row.box[o],b.row.box[o])<=TOUCH))continue;
        if(a.thin===axis&&b.thin===axis){
          // 0.8.71: la tapa regrosada: 2 por cada lado corto y 3 por cada lado largo; una faja suelta es uno solo de esos lados.
          if(axis==='up'&&!drawers.has(a.id)&&isDesk(a,b)){
            const main=area(a)>=area(b)?a:b,strip=main===a?b:a,[short,long]=others.map(o=>[size(main.row.box[o]),overlap(main.row.box[o],strip.row.box[o])] as const).sort((p,q)=>p[0]-q[0]);
            const {deskShort,deskLong}=SCREW_RULES,whole=a.parent===b.parent&&short[1]>=.6*short[0]&&long[1]>=.6*long[0],run=tenth(Math.max(short[1],long[1]));
            // Ni el techo ni los listones de una cajonera apoyada debajo son un regrosado.
            if(whole||(strip.row.p.dimensions[1]<=STRIP_MAX&&!RAIL_NAME.test(strip.row.p.name))){
              if(a.thickness+b.thickness<SCREW_RULES.sideBySide+1.5)thin.push([first.id,second.id]);
              else if(run>=2*MIN_RUN)joints.push({kind:'desk',through:first.id,into:[second.id],run,count:whole?2*(deskShort+deskLong):long[1]>=short[1]?deskLong:deskShort,screwMm:SCREW_RULES.sideBySide,margin:null});
              continue;
            }
          }
          // Dos caras: módulos que se hermanan. En el mismo grupo es un regrosado, que va con PUR y clavos.
          if(a.parent!==b.parent&&!drawers.has(a.id)&&others.every(o=>overlap(a.row.box[o],b.row.box[o])>=150)){
            paired.add(pair(a.parent,b.parent));if(!amounts.modules)continue;
            if(a.thickness+b.thickness<SCREW_RULES.sideBySide+1.5)thin.push([first.id,second.id]);
            else joints.push({kind:'modules',through:first.id,into:[second.id],run:tenth(Math.max(...others.map(o=>overlap(a.row.box[o],b.row.box[o])))),count:amounts.modules,screwMm:SCREW_RULES.sideBySide,margin:null});
          }
          continue;
        }
        if(a.thin!==axis&&b.thin!==axis)continue;// Canto contra canto: no se atornilla.
        const face=a.thin===axis?a:b,edge=face===a?b:a;const along=AXES.find(o=>o!==axis&&o!==edge.thin)!;
        if(axis==='up'&&plinth(edge)&&edge===first&&isFloor(face)){const own=plinths.get(face.id)||new Set<string>();own.add(edge.id);plinths.set(face.id,own);continue;}
        // El tornillo entra por el medio del canto: ahí tiene que haber cara del otro lado, y seguido.
        const middle=(edge.row.box[edge.thin][0]+edge.row.box[edge.thin][1])/2,range=[Math.max(a.row.box[along][0],b.row.box[along][0]),Math.min(a.row.box[along][1],b.row.box[along][1])];
        const on=(b2:Board)=>covered(b2,axis,b2===first?planes[0]:planes[1]),inFace=on(face),inEdge=on(edge),steps=Math.max(1,Math.ceil(size(range)/STEP)),width=size(range)/steps;
        // 0.9.1: un agujero de paso (un cable, un tarugo) no parte la unión; un recorte, sí.
        let from:number|null=null,last=0;
        for(let k=0;k<=steps;k++){
          const point={[axis]:0,[edge.thin]:middle,[along]:range[0]+(k+.5)*width} as Record<Axis,number>,hit=k<steps&&inFace(point)&&inEdge(point);
          if(hit){from??=k;last=k+1;}
          if(!hit&&from!==null&&(k===steps||(k-last+1)*width>HOLE)){
            const run=tenth((last-from)*width);from=null;
            if(run>=MIN_RUN)joints.push({kind:'edge',through:face.id,into:[edge.id],run,...jointScrews(run),screwMm:SCREW_RULES.assembly});
          }
        }
      }
    }
    // Lo que tapa el frente (una puerta sin nombre) no recibe tornillos por su cara; un listón metido entre dos laterales, sí.
    const own=new Map(boards.map(b=>[b.id,b]));
    for(let i=joints.length-1;i>=0;i--){const {kind,through,into}=joints[i],p=own.get(through)!.parent,q=own.get(into[0])!.parent;if(kind==='edge'&&p!==q&&paired.has(pair(p,q)))joints.splice(i,1);}
    const held=new Set(joints.flatMap(j=>j.kind==='edge'?j.into:[]));
    // 0.8.72: en un esquinero, el lateral del otro costado mira al frente y sigue siendo un lateral.
    for(let i=joints.length-1;i>=0;i--){const {kind,through}=joints[i];if(kind==='edge'&&fronts.has(through)&&!CARCASS.test(pieceName(own.get(through)!.row.p.name))&&!held.has(through)&&!plinth(own.get(through)!)&&!BACK.test(own.get(through)!.row.p.name))joints.splice(i,1);}
    if(amounts.drawerFront)for(const front of faces){
      const behind=boards.filter(b=>drawers.has(b.id)&&Math.abs(size(front.box[b.thin])-front.p.dimensions[2])<=PLANE&&AXES.every(o=>o===b.thin||overlap(front.box[o],b.row.box[o])>=.6*size(b.row.box[o]))
        &&Math.min(Math.abs(front.box[b.thin][0]-b.row.box[b.thin][1]),Math.abs(b.row.box[b.thin][0]-front.box[b.thin][1]))<=FRONT_GAP);
      // Un frente que tapa dos cajas lleva los de cada una.
      for(const {id,thickness} of behind){
        if(thickness+front.p.dimensions[2]<SCREW_RULES.sideBySide+1.5)thin.push([id,front.p.id]);
        else joints.push({kind:'front',through:id,into:[front.p.id],run:0,count:amounts.drawerFront,screwMm:SCREW_RULES.sideBySide,margin:null});
      }
    }
    for(const [through,into] of plinths)joints.push({kind:'plinth',through,into:[...into],run:0,count:SCREW_RULES.plinth,screwMm:SCREW_RULES.assembly,margin:null});
  }
  const byLength=new Map<number,number>(),add=(length:number,quantity:number)=>{if(quantity)byLength.set(length,(byLength.get(length)||0)+quantity);};
  for(const joint of joints)add(joint.screwMm,joint.count);
  const each:Partial<Record<string,number>>={hinge:amounts.hinge,runner:amounts.runner,piston:amounts.piston};
  add(SCREW_RULES.hardware,lines.reduce((sum,line)=>sum+line.quantity*(each[line.kind]||0),0));
  const thickness=(id:string)=>rows?.get(id)?.p.dimensions[2]??0;
  return {joints,totals:[...byLength].map(([lengthMm,quantity])=>({lengthMm,quantity})).sort((a,b)=>b.lengthMm-a.lengthMm),oblique,skipped,thin,
    thick:[...new Set(joints.filter(j=>j.screwMm===SCREW_RULES.assembly&&SCREW_RULES.assembly-thickness(j.through)<=REACH+.5).map(j=>j.through))]};
}

export const screwName=(lengthMm:number)=>`Tornillo autoperforante cabeza 8 × ${lengthMm} mm`;
const SCREW=/(?<![\p{L}\p{N}])(?:tornillos?|autoperforantes?)(?![\p{L}\p{N}])/iu;
/** El largo que dice el nombre: lo que sigue al diámetro («3,5 x 16») o, sin diámetro, «de 50». «Caja x 50» es la cantidad. */
export function screwLength(name:string):number|null{
  const own=/\d\s*(?:mm\s*)?[x×*]\s*(\d+(?:[.,]\d+)?)/iu.exec(name)??/(?<!(?:cajas?|bolsas?|paquetes?|packs?|blisters?)\s)(?<![\p{L}\p{N}])de\s+(\d+(?:[.,]\d+)?)(?![\d.,])(?!\s*(?:u(?:n(?:id(?:ades)?)?)?)(?![\p{L}]))/iu.exec(name);
  return own?Number(own[1].replace(',','.')):null;
}
/** La ficha de la biblioteca de un tornillo de ese largo: la única, o la única favorita. */
export function screwFicha(catalog:readonly HardwareCatalogItem[],lengthMm:number):HardwareCatalogItem|null{
  const own=catalog.filter(item=>item.kind==='hardware'&&SCREW.test(item.name)&&(item.lengthMm??screwLength(item.name))===lengthMm);
  const favorites=own.filter(item=>item.favorite);
  return favorites.length===1?favorites[0]:own.length===1?own[0]:null;
}
/** «48 de 50 mm · 24 de 15 mm». */
export const screwsText=(plan:Pick<ScrewPlan,'totals'>)=>plan.totals.map(t=>`${t.quantity} de ${t.lengthMm} mm`).join(' · ');
