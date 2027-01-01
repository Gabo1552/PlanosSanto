// 0.9.3 · Rieles de puertas corredizas: un solo par por hueco, de lateral a lateral, apoyado en el techo y en el piso donde corren las
// hojas. Lógica pura sobre las cotas de las piezas en los ejes del mueble; `opening` y `sliding` de hardware_plan.rb hacen la misma
// cuenta (tests/rieles-093.test.ts y test/hardware_plan_test.rb comparan los mismos muebles).
type Range=number[];
type Box={alto:Range;ancho:Range;profundidad:Range};
export type RailType='closet'|'office';
/** Alto del dibujo de cada guía, en mm (HardwarePlan::RAIL_TYPES en Ruby). El pedido decía 30 y 26,5 «cm»: son milímetros. */
export const RAIL_TYPES:Record<RailType,{height:number;name:string}>={closet:{height:30,name:'placard'},office:{height:26.5,name:'oficina'}};
export const railTypeOf=(value:unknown):RailType=>value==='office'?'office':'closet';
/** `even`: dos hojas del mismo hueco tienen los cantos de arriba y de abajo a la misma altura; `apart`: lo más que se separan en la
 * profundidad; `reach`: hasta dónde se busca el techo o el piso; `inset`: lo que la hoja puede entrar en una ranura; `least`: ancho mínimo del riel. */
const OPENING={even:5,leaf:60,strip:30,apart:40,panel:40,board:60,reach:200,inset:20,least:18,min:100,max:6000} as const;
/** El hueco de una hoja: `ids`, las piezas que corren ahí; `lead`, la que lleva los rieles y su tipo, siempre la misma se toque la que se toque. */
export type SlidingOpening={ids:string[];lead:string;span:Range;depth:Range;top:number;bottom:number;roof:number|null;floor:number|null;sides:[boolean,boolean]};
const size=([from,to]:Range)=>to-from,middle=([from,to]:Range)=>(from+to)/2,over=(a:Range,b:Range)=>Math.min(a[1],b[1])-Math.max(a[0],b[0]);
const round=(value:number,digits:number)=>{const factor=10**digits,result=Math.round(value*factor)/factor;return Object.is(result,-0)?0:result;};
const union=(list:readonly Range[]):Range=>[Math.min(...list.map(r=>r[0])),Math.max(...list.map(r=>r[1]))];

/** `front`: la hoja entera; `own`, sus piezas; `boards`, todas las del mueble (`box`: es de la caja de un cajón; 0.9.4: `rail`, un riel ya dibujado, que no es el techo ni el piso). */
export function slidingOpening(front:Box,own:readonly string[],boards:readonly {id:string;r:Box;box?:boolean;rail?:boolean}[]):SlidingOpening{
  const {even,leaf,strip,apart,panel,board,reach,inset}=OPENING;
  const level=(r:Box)=>[0,1].every(i=>Math.abs(r.alto[i]-front.alto[i])<=even)&&size(r.profundidad)<=leaf&&size(r.ancho)>=strip;
  const others=boards.filter(b=>!own.includes(b.id)),near=others.filter(b=>level(b.r));
  // Las hojas vecinas, de una en otra: dos o tres, cada una en su canal.
  let depth:Range=front.profundidad,chain:typeof near=[];
  for(let more=true;more;){const next=near.filter(b=>!chain.includes(b)&&over(depth,b.r.profundidad)>=-apart);more=next.length>0;chain=[...chain,...next];depth=union([depth,...next.map(b=>b.r.profundidad)]);}
  // Un divisor corta el hueco si llega hasta donde corren las hojas; si pasan por delante, el riel es corrido.
  const center=middle(front.ancho),crossing=(r:Box)=>over(r.profundidad,depth)>size(depth)/2;
  const walls=others.filter(b=>!b.box&&!chain.includes(b)&&size(b.r.ancho)<=panel&&size(b.r.alto)>100&&size(b.r.profundidad)>100&&crossing(b.r)&&over(b.r.alto,front.alto)>=size(front.alto)/2).map(b=>b.r.ancho);
  const lefts=walls.filter(w=>middle(w)<center).map(w=>w[1]),rights=walls.filter(w=>middle(w)>center).map(w=>w[0]);
  const left=lefts.length?Math.max(...lefts):null,right=rights.length?Math.min(...rights):null;
  const runs=chain.filter(b=>middle(b.r.ancho)>(left??-Infinity)&&middle(b.r.ancho)<(right??Infinity)),all=[front,...runs.map(b=>b.r)],wide=union(all.map(r=>r.ancho));
  const span:Range=[left??wide[0],right??wide[1]],[bottom,top]=union(all.map(r=>r.alto));depth=union(all.map(r=>r.profundidad));
  const lying=others.filter(b=>!b.rail&&!runs.includes(b)&&size(b.r.alto)<=board&&crossing(b.r)&&over(b.r.ancho,span)>0).map(b=>b.r);
  /** La cara más cercana que tapa medio hueco o más; puede ser de varias tablas al mismo nivel. */
  const nearest=(faces:{at:number;r:Box}[])=>faces.sort((a,b)=>a.at-b.at).find(({at})=>faces.filter(f=>Math.abs(f.at-at)<=1).reduce((sum,f)=>sum+over(f.r.ancho,span),0)>=size(span)/2)?.at??null;
  const up=nearest(lying.map(r=>({at:r.alto[0]-top,r})).filter(f=>f.at>=-inset&&f.at<=reach)),down=nearest(lying.map(r=>({at:bottom-r.alto[1],r})).filter(f=>f.at>=-inset&&f.at<=reach));
  const aligned=[...boards.filter(b=>own.includes(b.id)&&level(b.r)),...runs].map(b=>b.id),ids=[...new Set([...own,...runs.map(b=>b.id)])].sort();
  return {ids,lead:[...(aligned.length?aligned:own)].sort()[0],span,depth,top,bottom,roof:up===null?null:top+up,floor:down===null?null:bottom-down,sides:[left!==null,right!==null]};
}
/** 0.9.4: de qué costado se agarra una hoja: el que da a la punta de su hueco. `middle`: tiene vecinas de los dos lados en otro canal, y un
 * tirador que sobresale las choca. Con cuatro hojas, las dos del medio corren juntas: se agarran de donde se encuentran. */
export function leafPlace(front:Box,own:readonly string[],boards:readonly {id:string;r:Box;box?:boolean}[]):{side:'left'|'right';middle:boolean}{
  const {ids,span}=slidingOpening(front,own,boards),center=middle(front.ancho),[from,to]=front.ancho;
  // Una pieza que no se asoma de ningún lado es parte de otra hoja abierta detrás: no dice nada.
  const rest=boards.filter(b=>ids.includes(b.id)&&!own.includes(b.id)&&(b.r.ancho[0]<from-1||b.r.ancho[1]>to+1)).map(b=>({r:b.r,at:middle(b.r.ancho)-center}));
  const left=rest.filter(b=>b.at<0).sort((a,b)=>b.at-a.at)[0],right=rest.filter(b=>b.at>0).sort((a,b)=>a.at-b.at)[0],beside=(b:{r:Box})=>over(b.r.profundidad,front.profundidad)>1;
  if(left&&right&&beside(left)!==beside(right))return {side:beside(left)?'left':'right',middle:false};
  if(!left!==!right)return {side:left?'right':'left',middle:false};
  return {side:center>middle(span)+1?'right':'left',middle:!!left};
}
/** El tipo guardado para ese hueco: el de la pieza que lo lleva o, si cambió, el de otra de sus hojas. */
export const openingRail=(opening:Pick<SlidingOpening,'ids'|'lead'>,setups:Readonly<Record<string,{rail?:RailType}|undefined>>):RailType=>
  railTypeOf([opening.lead,...opening.ids].map(id=>setups[id]?.rail).find(Boolean));
/** Largo de los dos rieles: el del hueco; null si no hay uno así. */
export const railLength=(opening:Pick<SlidingOpening,'span'>):number|null=>{const length=round(size(opening.span),1);return length>=OPENING.min&&length<=OPENING.max?length:null;};
export type RailsAt={lengthMm:number;widthMm:number;/** Borde de abajo de cada riel, y dónde arrancan y van en la profundidad. */top:number;bottom:number;start:number;middle:number;issues:string[]};
/** Dónde va cada riel y lo que no cierra; null si el hueco no sirve. */
export function railsAt(opening:SlidingOpening,type:RailType):RailsAt|null{
  const lengthMm=railLength(opening);if(lengthMm===null)return null;
  const {roof,floor,top,bottom,sides,span,depth}=opening,{height}=RAIL_TYPES[type],mm=(value:number)=>String(round(value,1)).replace('.',','),issues:string[]=[];
  if(roof===null)issues.push('no encontré el techo: el riel de arriba va en el canto de la hoja');
  if(floor===null)issues.push('no encontré el piso: el riel de abajo va en el canto de la hoja');
  if(!sides[0]||!sides[1])issues.push(`no encontré ${sides[0]?'el lateral derecho':sides[1]?'el lateral izquierdo':'los laterales'}: ahí el riel llega hasta la hoja`);
  for(const [where,room] of [['arriba',roof===null?null:roof-top],['abajo',floor===null?null:bottom-floor]] as const)
    if(room!==null&&room<height-.05)issues.push(`${where} de la hoja quedan ${mm(Math.max(room,0))} mm y el riel mide ${mm(height)}: faltan ${mm(height-room)}`);
  return {lengthMm,widthMm:round(Math.max(size(depth),OPENING.least),1),top:roof===null?top:roof-height,bottom:floor??bottom-height,start:span[0],middle:middle(depth),issues};
}
