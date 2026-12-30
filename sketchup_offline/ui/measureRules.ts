// 0.8.68 «Medidas del taller»: lo dibujado contra los límites del taller, antes de cortar. Lógica pura sobre los muebles de la
// guía: no escribe en el modelo, no cambia medidas y no frena ninguna exportación. Los límites son de este equipo y se editan
// en Muebles; uno vacío no se controla.
import type {Furniture} from '../../lib/model';
import {piecePlaces} from '../../lib/placement';
import {flatBoard,measured,shelfCandidates,standingBoard,type Row} from '../../lib/shelfHoles';
import {doorSets,hardwareRole,slidingDoor} from './hardwareModel';

/** Milímetros. `span`: luz de un estante; `bay`: ancho entre laterales o divisores, por afuera; `module`: ancho total; `door`: ancho de
 * una hoja que abre de costado; `gap`: luz entre frentes vecinos; `thicknesses`: los espesores de placa que se usan. */
export type MeasureLimits={span:number|null;bay:number|null;module:number|null;door:number|null;gap:number|null;thicknesses:number[]|null};
export type MeasureField=keyof MeasureLimits;
export type SingleField=Exclude<MeasureField,'thicknesses'>;
/** El ancho de puerta es un supuesto: el criterio del taller solo dice que 825 es demasiado y 550 está bien. */
export const MEASURE_DEFAULTS:MeasureLimits={span:800,bay:900,module:1200,door:600,gap:3,thicknesses:[18,36]};
export const MEASURE_RANGES:Record<MeasureField,readonly [number,number]>={span:[200,3000],bay:[200,5000],module:[200,6000],door:[100,2000],gap:[0,10],thicknesses:[7,100]};
export type MeasureIssue={rule:MeasureField;/** Las piezas que hay que mirar, de a una. */ids:string[];/** Lo que mide. */value:number;text:string;
  /** Cambia si cambia la medida o las piezas: un aviso dado por bueno vuelve si el mueble cambia. */key:string};

/** `slack`: lo que puede pasarse sin avisar; `gapSlack`: de más o de menos entre frentes; `gapMax`: más separados no son vecinos (una gola, un
 * divisor a la vista); `thin`: hasta ahí es un fondo o un vidrio; `narrow`: más angosto es un perfil o un herraje; `stiff`: un
 * estante así de grueso no se controla; `upright`: parte del alto
 * del lateral que tiene que medir un divisor; `legs`: cuánto puede bajar un lateral más que su piso (zócalo o patas); `set`: cuánto puede volar el piso;
 * `flap`: una puerta tantas veces más ancha que alta abre hacia arriba. */
const RULES={slack:.5,gapSlack:.5,gapMax:12,thin:6,narrow:60,stiff:30,upright:.4,legs:200,set:40,reach:10,touch:1,sliding:120,flap:1.3,flapHigh:500} as const;
/** Fondos de más de 6: 9 o 12. */
const BACK=/(?<![\p{L}])(?:fondos?|respaldos?)(?![\p{L}])/iu,LIFT=/(?<![\p{L}])(?:rebatibles?|basculantes?|volcables?|elevables?|levadizas?)(?![\p{L}])/iu;
const OTHER_MATERIAL=/(?<![\p{L}])(?:vidrios?|espejos?|cristal(?:es)?|m[aá]rmol|granito|cuarzo|silestone|dekton|mesadas?|aluminio|chapas?|metal(?:es)?|hierro)(?![\p{L}])/iu;
type Range=readonly [number,number];
const size=(r:Range)=>r[1]-r[0],overlap=(a:Range,b:Range)=>Math.min(a[1],b[1])-Math.max(a[0],b[0]);
const tenth=(value:number)=>Math.round(value*10)/10;
export const measureText=(value:number)=>String(tenth(value)).replace('.',',');

/** Lo escrito en un límite: un número (para los espesores, varios), null si se dejó vacío o undefined si no vale. */
export function readLimit<F extends MeasureField>(field:F,text:string):MeasureLimits[F]|undefined{
  const [min,max]=MEASURE_RANGES[field],one=(part:string)=>{const clean=part.replace(',','.'),n=/^\d+(\.\d+)?$/.test(clean)?tenth(Number(clean)):NaN;return n>=min&&n<=max?n:undefined;};
  const clean=text.trim();if(!clean)return null as MeasureLimits[F];
  if(field!=='thicknesses')return one(clean) as MeasureLimits[F]|undefined;
  // «18 y 36», «18; 36», «18, 36» o «18,36»: una coma con una sola cifra detrás es decimal («5,5»).
  const parts=clean.split(/\s*(?:;|\/|\s+y\s+|,(?=\s|\d{2})|\s+)\s*/i).filter(Boolean).map(one);
  return parts.length&&parts.length<=8&&!parts.includes(undefined)?[...new Set(parts as number[])].sort((a,b)=>a-b) as MeasureLimits[F]:undefined;
}
export const writeLimit=(value:number|number[]|null)=>value===null?'':Array.isArray(value)?listed(value.map(measureText)):measureText(value);
const listed=(items:string[],last='y')=>items.length>1?`${items.slice(0,-1).join(', ')} ${last} ${items[items.length-1]}`:items[0]||'';

/** Junta los avisos que dicen lo mismo de piezas distintas. `advice`: lo que se propone, si no es igual para todas. */
function together(rule:MeasureField,found:{ids:string[];value:number;advice?:string}[],text:(value:number,count:number)=>string):MeasureIssue[]{
  const groups=new Map<string,{value:number;advice:string;sets:string[][]}>();
  for(const {ids,value,advice=''} of found){const at=tenth(value),key=`${at}|${advice}`,group=groups.get(key)||{value:at,advice,sets:[]};group.sets.push(ids);groups.set(key,group);}
  return [...groups.values()].sort((a,b)=>b.value-a.value).map(({value,advice,sets})=>{const ids=[...new Set(sets.flat())];return {rule,ids,value,text:text(value,sets.length)+advice,key:`${rule}|${value}|${[...ids].sort().join(',')}`};});
}
/** 0.8.70: en cuántas hojas partir `width` para que ninguna pase de `limit`, con `gap` de luz entre ellas, y cuánto mide cada una. */
export function splitLeaves(width:number,limit:number,gap:number):{count:number;leaf:number}{
  const count=Math.max(1,Math.ceil((width+gap-RULES.slack)/(limit+gap)-1e-9));return {count,leaf:tenth((width-(count-1)*gap)/count)};
}

/** La luz más larga de un estante entre lo que lo sostiene; null si no se ven dos apoyos o si está reforzado. */
function shelfSpan(shelf:Row,rows:readonly Row[]):number|null{
  const {box,p}=shelf;if(p.dimensions[2]>=RULES.stiff)return null;
  const others=rows.filter(r=>r!==shelf&&overlap(r.box.deep,box.deep)>RULES.touch);
  // Dos placas pegadas son un regrosado, no un estante de 18.
  if(others.some(r=>flatBoard(r)&&overlap(r.box.across,box.across)>=.9*size(box.across)&&overlap(r.box.deep,box.deep)>=.9*size(box.deep)
    &&(Math.abs(r.box.up[1]-box.up[0])<=RULES.touch||Math.abs(r.box.up[0]-box.up[1])<=RULES.touch)))return null;
  const held=others.filter(r=>standingBoard(r)&&overlap(r.box.deep,box.deep)>=size(box.deep)/2&&r.box.up[0]<box.up[0]-20&&r.box.up[1]>=box.up[0]-RULES.touch
    &&r.box.across[1]>=box.across[0]-RULES.reach&&r.box.across[0]<=box.across[1]+RULES.reach).map(r=>r.box.across).sort((a,b)=>a[0]-b[0]);
  if(held.length<2)return null;
  let widest=0,edge=held[0][1];
  for(const next of held.slice(1)){
    const free:Range=[edge,next[0]];
    // Un listón de canto a lo largo, pegado por debajo o a su altura, lo refuerza.
    const rail=others.some(r=>!flatBoard(r)&&size(r.box.deep)<=40&&size(r.box.up)<=200&&size(r.box.up)>size(r.box.deep)&&overlap(r.box.across,free)>=.9*size(free)&&r.box.up[1]>=box.up[0]-RULES.touch&&r.box.up[0]<box.up[0]);
    if(!rail)widest=Math.max(widest,size(free));
    edge=Math.max(edge,next[1]);
  }
  return widest;
}
/** Los módulos del mueble. Un módulo es un piso con los paneles que nacen con él: los laterales de sus puntas, vayan apoyados encima
 * o a los costados, y los divisores. Así no se mezclan un bajo con la torre de al lado, dos cuerpos apilados ni el hueco de la
 * cocina o de un escritorio, que tienen tapa pero no piso. Dos pisos que comparten un panel son el mismo módulo. */
function modules(f:Furniture,rows:ReadonlyMap<string,Row>):Row[][]{
  const {pieces:places,drawers}=piecePlaces(f),all=places.size?[...rows.values()]:[],standing=all.filter(r=>!drawers.has(r.p.id)&&standingBoard(r));
  const found:Row[][]=[];
  for(const floor of all.filter(r=>places.has(r.p.id)&&flatBoard(r)&&r.p.dimensions[2]>RULES.thin)){
    const {box}=floor,[from,to]=box.across;
    const born=standing.filter(r=>r.box.up[0]>=box.up[0]-RULES.legs&&r.box.up[0]<=box.up[1]+RULES.touch&&size(r.box.up)>=100&&r.box.up[1]>box.up[1]+50&&overlap(r.box.deep,box.deep)>=size(r.box.deep)/2);
    const inside=born.filter(r=>r.box.across[0]>=from-RULES.touch&&r.box.across[1]<=to+RULES.touch);
    // Con un lateral apoyado en la punta del piso, el panel de afuera es de otro módulo o una terminación.
    const side=(left:boolean)=>inside.some(r=>left?r.box.across[0]-from<=RULES.set:to-r.box.across[1]<=RULES.set)?undefined
      :born.find(r=>Math.abs(left?from-r.box.across[1]:r.box.across[0]-to)<=RULES.touch);
    const left=side(true),right=side(false),own=[...(left?[left]:[]),...inside,...(right?[right]:[])],tallest=Math.max(0,...own.map(r=>size(r.box.up)));
    const kept=own.filter(r=>size(r.box.up)>=tallest*RULES.upright);if(kept.length<2)continue;
    const shared=found.filter(other=>other.some(r=>kept.includes(r)));
    for(const other of shared)found.splice(found.indexOf(other),1);
    found.push([...new Set([...shared.flat(),...kept])].sort((a,b)=>a.box.across[0]-b.box.across[0]||a.box.across[1]-b.box.across[1]));
  }
  return found;
}

function check(f:Furniture,limits:MeasureLimits):MeasureIssue[]{
  const rows=measured(f);if(!rows)return [];
  const all=[...rows.values()],issues:MeasureIssue[]=[],over=(value:number,limit:number)=>value>limit+RULES.slack;
  const nameOf=(id:string)=>f.naming?.bases.find(b=>b.id===id)?.base??rows.get(id)?.p.name??'';
  const {span,bay,module,door,gap,thicknesses}=limits;
  if(thicknesses)issues.push(...together('thicknesses',all.filter(({p})=>p.dimensions[2]>RULES.thin&&p.dimensions[1]>=RULES.narrow&&p.dimensions[1]>=3*p.dimensions[2]
    &&!thicknesses.some(value=>Math.abs(value-p.dimensions[2])<=RULES.slack)&&!OTHER_MATERIAL.test(nameOf(p.id))&&!(p.dimensions[2]<15&&BACK.test(nameOf(p.id)))).map(({p})=>({ids:[p.id],value:p.dimensions[2]})),
    value=>`${measureText(value)} mm de espesor; se usa ${listed(thicknesses.map(measureText),'o')}`));
  if(bay!==null||module!==null)for(const own of modules(f,rows)){
    const wide=own[own.length-1].box.across[1]-own[0].box.across[0],tooWide=module!==null&&over(wide,module);
    if(tooWide)issues.push(...together('module',[{ids:[own[0].p.id,own[own.length-1].p.id],value:wide}],value=>`el módulo mide ${measureText(value)} de ancho; hasta ${measureText(module!)}, partilo en módulos`));
    // Sin divisores, el ancho total ya lo dijo el aviso de arriba.
    if(bay!==null&&!(tooWide&&own.length===2))issues.push(...together('bay',own.slice(1).flatMap((row,i)=>{const width=row.box.across[1]-own[i].box.across[0];return over(width,bay)?[{ids:[own[i].p.id,row.p.id],value:width}]:[];}),
      value=>`${measureText(value)} de ancho sin división; hasta ${measureText(bay)}`));
  }
  if(span!==null)issues.push(...together('span',shelfCandidates(f).flatMap(({piece})=>{const free=shelfSpan(rows.get(piece.id)!,all);return free!==null&&over(free,span)?[{ids:[piece.id],value:free}]:[];}),
    value=>`${measureText(value)} de luz sin apoyo; hasta ${measureText(span)}`));
  if(door===null&&gap===null)return issues;
  // Puertas y frentes de cajón por su nombre; los de varias piezas (marco y panel) se miden enteros.
  const fronts=(['door','drawer'] as const).flatMap(kind=>{
    // doorSets reconoce las partes por lo que sigue a «Puerta»: «Frente cajón larguero izq» se lee igual.
    const ids=all.filter(r=>hardwareRole(nameOf(r.p.id))===kind).map(r=>r.p.id),part=(id:string)=>kind==='door'?nameOf(id):nameOf(id).replace(/^.*?(?:frentes?|ftes?)(?:\s+(?:de\s+)?caj[oó]n(?:es)?)?\s*/iu,'Puerta ');
    const sets=doorSets(f,ids,part),inSet=new Set(sets.flat());
    return [...sets,...ids.filter(id=>!inSet.has(id)).map(id=>[id])].map(own=>{const boxes=own.map(id=>rows.get(id)!.box),join=(axis:'up'|'across'|'deep'):Range=>[Math.min(...boxes.map(b=>b[axis][0])),Math.max(...boxes.map(b=>b[axis][1]))];return {ids:own,kind,up:join('up'),across:join('across'),deep:join('deep')};});
  }).filter(front=>size(front.deep)<=60);
  // Corrediza por el nombre o porque pasa por delante o por detrás de otra hoja.
  const slides=(a:typeof fronts[number])=>a.ids.some(id=>slidingDoor(nameOf(id)))||fronts.some(b=>b!==a&&b.kind==='door'&&overlap(a.across,b.across)>10&&overlap(a.up,b.up)>size(a.up)/2&&overlap(a.deep,b.deep)<=0&&-overlap(a.deep,b.deep)<=RULES.sliding);
  if(door!==null){
    const wide=fronts.filter(a=>a.kind==='door'&&(size(a.across)<=RULES.flap*size(a.up)||size(a.up)>RULES.flapHigh)&&over(size(a.across),door)&&!slides(a)&&!a.ids.some(id=>LIFT.test(nameOf(id)))).sort((a,b)=>a.across[0]-b.across[0]);
    // 0.8.70: dos hojas anchas que se encuentran sin un divisor detrás se reparten juntas: 1650 va en 3, no en 4.
    const panel=(from:number,to:number,a:typeof wide[number])=>all.some(r=>standingBoard(r)&&!a.ids.includes(r.p.id)&&r.box.across[1]>from&&r.box.across[0]<to&&overlap(r.box.up,a.up)>size(a.up)/2&&r.box.deep[1]>a.deep[0]-RULES.sliding);
    const spans:(typeof wide)[]=[];
    for(const a of wide){
      const span=spans.find(own=>{const b=own[own.length-1],free=a.across[0]-b.across[1];return free>=-RULES.touch&&free<=RULES.gapMax&&Math.abs(a.up[0]-b.up[0])<=RULES.touch&&Math.abs(a.up[1]-b.up[1])<=RULES.touch&&Math.abs(a.deep[1]-b.deep[1])<=2&&!panel(b.across[1]-RULES.reach,a.across[0]+RULES.reach,a);});
      if(span)span.push(a);else spans.push([a]);
    }
    issues.push(...together('door',spans.flatMap(own=>{
      const total=own[own.length-1].across[1]-own[0].across[0],{count,leaf}=splitLeaves(total,door,gap??MEASURE_DEFAULTS.gap!);
      // Una hoja del medio no tiene lateral donde abrir.
      const advice=`. ${own.length>1?`Entre las ${own.length} (${measureText(total)}), van`:'Van'} ${count} de ${measureText(leaf)}${count>2?`, con ${count>3?'divisores':'un divisor'} para ${count>3?'las':'la'} del medio`:''}`;
      return own.map(a=>({ids:[a.ids[0]],value:size(a.across),advice}));
    }),value=>`${measureText(value)} de ancho de hoja; hasta ${measureText(door)}`));
  }
  if(gap!==null){
    const pairs:{ids:string[];value:number}[]=[];
    fronts.forEach((a,i)=>fronts.slice(i+1).forEach(b=>{
      if(Math.abs(a.deep[1]-b.deep[1])>2||slides(a)||slides(b))return;
      for(const [along,beside] of [['up','across'],['across','up']] as const){
        if(overlap(a[along],b[along])<Math.min(size(a[along]),size(b[along]))/2)continue;
        const free=-overlap(a[beside],b[beside]);
        if(free<=RULES.gapMax&&free>=-20&&Math.abs(free-gap)>RULES.gapSlack){pairs.push({ids:[a.ids[0],b.ids[0]],value:free});return;}
      }
    }));
    issues.push(...together('gap',pairs,(value,count)=>`${value<0?`se pisan ${measureText(-value)} mm`:value===0?'pegados, sin luz':`${measureText(value)} mm de luz`}${count>1?` en ${count} encuentros`:''}; van ${measureText(gap)}`));
  }
  return issues;
}
const checked=new WeakMap<Furniture,{limits:string;issues:MeasureIssue[]}>();
/** Los avisos de un mueble; se guardan mientras ni él ni los límites cambien. */
export function measureIssues(f:Furniture,limits:MeasureLimits):MeasureIssue[]{
  const key=JSON.stringify(limits),hit=checked.get(f);if(hit?.limits===key)return hit.issues;
  const issues=check(f,limits);checked.set(f,{limits:key,issues});return issues;
}
/** A qué se refiere cada aviso, delante de los códigos. */
export function measureSubject(rule:MeasureField,count:number):string{
  if(rule==='module'||rule==='bay')return 'Entre';
  if(rule==='gap')return 'Frentes';
  const [one,many]=rule==='span'?['Estante','Estantes']:rule==='door'?['Puerta','Puertas']:['Pieza','Piezas'];return count===1?one:many;
}

const LIMITS_KEY='planos-santo.measures.v1',ACCEPTED_KEY='planos-santo.measures.ok.v1',ACCEPTED_MAX=2000;
const stored=(key:string):unknown=>{try{return JSON.parse(globalThis.localStorage?.getItem(key)||'null');}catch{return null;}};
const store=(key:string,value:unknown)=>{try{globalThis.localStorage?.setItem(key,JSON.stringify(value));}catch{/* sin almacenamiento, vale para esta sesión */}};
export function savedLimits():MeasureLimits{
  const value=stored(LIMITS_KEY),own=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
  const read=<F extends MeasureField>(field:F):MeasureLimits[F]=>{
    const raw=own[field];if(raw===null)return null as MeasureLimits[F];
    const text=typeof raw==='number'?String(raw):Array.isArray(raw)&&raw.length?raw.join(' '):undefined;
    return (text===undefined?undefined:readLimit(field,text))??MEASURE_DEFAULTS[field];
  };
  return {span:read('span'),bay:read('bay'),module:read('module'),door:read('door'),gap:read('gap'),thicknesses:read('thicknesses')};
}
export const saveLimits=(limits:MeasureLimits)=>store(LIMITS_KEY,limits);
/** Avisos dados por buenos, por modelo y mueble. Sin GUID del modelo valen solo para esta sesión. */
export const acceptedId=(modelGuid:string|undefined,furnitureId:string,issue:Pick<MeasureIssue,'key'>)=>JSON.stringify([modelGuid??'',furnitureId,issue.key]);
export function savedAccepted():string[]{const value=stored(ACCEPTED_KEY);return Array.isArray(value)?value.filter((id):id is string=>typeof id==='string'):[];}
export const saveAccepted=(ids:readonly string[])=>store(ACCEPTED_KEY,ids.filter(id=>!id.startsWith('["",')).slice(-ACCEPTED_MAX));
