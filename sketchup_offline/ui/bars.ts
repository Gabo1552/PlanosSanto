// 0.8.71: lo que se compra por barra (barrales, perfiles y golas de aluminio) y las patas dibujadas. Cada pieza es un tramo; las
// barras salen de repartir los de toda la obra. Lógica pura, sin depender de los demás herrajes. Nada se guarda.
import {RAIL_TYPES,type RailType} from './slidingRails';
import {AMOUNT_DEFAULTS} from './amounts';
/** 0.8.72: el largo de la barra y lo que come el disco están en amounts.ts. */
export const BAR_RULES={/** Más alta que esto, la pata es del mueble y no se compra, salvo que diga «regulable». */legMaxMm:200,legSectionMm:80,/** Algo más ancho es un tablero que menciona el perfil. */sectionMaxMm:120} as const;
/** Partes del mueble: mandan sobre lo que venga después («Lateral con gola», «Estante barral»). */
export const CARCASS_WORDS='lateral(?:es)?|costados?|pisos?|bases?|techos?|tapas?|estantes?|repisas?|travesa[nñ]os?|list[oó]n(?:es)?|divisor(?:es|ias?)?|divisi[oó]n(?:es)?|parantes?|fajas?|fondos?|traser[oa]s?|respaldos?|banquinas?|z[oó]calos?|refuerzos?|cenefas?';
const fold=(text:string)=>text.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const whole=(words:string)=>new RegExp(`(?<![a-z0-9])(?:${words})(?![a-z0-9])`);
/** Antes del nombre, dicen que la pieza es otra cosa: «Soporte barral», «Puerta perfil aluminio», «Vidrio para perfil». */
const BEFORE=whole(`${CARCASS_WORDS}|puertas?|hojas?|frentes?|cajon(?:es)?|panel(?:es)?|vidrios?|espejos?|para|p|soportes?|tornillos?|topes?|tapitas?|terminal(?:es)?|union(?:es)?|escuadras?|esquineros?|conector(?:es)?|clips?|fijacion(?:es)?|grampas?|mechas?|juntas?|burletes?|porta[a-z]*|ganchos?|perchas?|mesadas?|kits?|lat|trav|div|est|contra[\\s-]*frentes?|rosetas?|bridas?|sop`);
const BAR=whole('barral(?:es)?|perfil(?:es)?|golas?'),LEG=whole('patas?'),ADJUSTABLE=whole('regulables?|niveladoras?|ajustables?|plasticas?|metalicas?');
/** El nombre de la pieza sin lo que va antes del código del módulo, que es el mueble («Vestidor con barral M01 Lateral»). Si después
 * del código solo queda un lado o un número, vale el nombre entero («Barral M1 izq»). */
const SIDE=/(?<![\p{L}\p{N}])(?:izq\p{L}*|der\p{L}*|sup\p{L}*|inf\p{L}*|central|medio|del?|la|el)(?![\p{L}\p{N}])/giu;
export function pieceName(name:string):string{
  const rest=/^.*(?<![\p{L}\p{N}])m\d+(?![\p{L}\p{N}])(.*)$/iu.exec(name)?.[1];
  return rest&&/\p{L}/u.test(rest.replace(SIDE,''))?rest.replace(/^[\s_·.–-]+/,''):name;
}
const own=(name:string)=>fold(pieceName(name));
const noun=(text:string,word:RegExp)=>{const match=word.exec(text);return match&&!BEFORE.test(text.slice(0,match.index))?match[0]:null;};

/** 0.9.3: qué gola es: la de arriba, la que va entre dos frentes («inter», «media»), la C o la vertical. Son perfiles distintos y no salen de
 * la misma barra; una que no lo dice es «Perfil gola» a secas y puede ser cualquiera. */
const GOLAS:readonly (readonly [string,RegExp])[]=[['intermedia',whole('inter(?:medi[oa]s?)?|medi[oa]s?|centrales|central')],['superior',whole('sup(?:erior(?:es)?)?')],['vertical',whole('vertical(?:es)?')],['C',/(?<![a-z0-9])(?:golas?\s+(?:en\s+|tipo\s+)?|perfil(?:es)?\s+(?:en\s+|tipo\s+)?)c(?![a-z0-9])/]];
const isGola=(kind:string)=>kind.startsWith('Perfil gola');
/** «Barral», «Perfil», «Perfil J», «Perfil gola superior» o «Perfil LED»; null si el nombre es de otra cosa. */
export function barName(name:string):string|null{
  const text=own(name),found=noun(text,BAR);if(!found)return null;
  if(found.startsWith('barral'))return 'Barral';
  if(whole('golas?').test(text)){const which=GOLAS.find(([,says])=>says.test(text));return which?`Perfil gola ${which[0]}`:'Perfil gola';}
  if(whole('leds?').test(text))return 'Perfil LED';
  const letter=/(?<![a-z0-9])perfil(?:es)?\s+(?:en\s+|tipo\s+)?([a-z])(?![a-z0-9])/.exec(text)?.[1];
  return letter?`Perfil ${letter.toUpperCase()}`:'Perfil';
}
/** 0.9.1: la sección es redonda si nada llega a las esquinas de su caja; un perfil U o un tubo cuadrado, sí. `points`: del largo de la pieza, sus otras dos medidas. */
export function roundSection(points:readonly (readonly [number,number])[]):boolean{
  const [us,vs]=[0,1].map(i=>points.map(p=>p[i])),middle=(list:number[])=>(Math.min(...list)+Math.max(...list))/2,half=(list:number[])=>(Math.max(...list)-Math.min(...list))/2;
  if(points.length<12)return false;
  const [cu,cv,hu,hv]=[middle(us),middle(vs),half(us),half(vs)];return hu>0&&hv>0&&points.every(([u,v])=>Math.hypot((u-cu)/hu,(v-cv)/hv)<=1.2);
}
type Dims=readonly number[];
/** Una gola de 18 es una tira de melamina: se corta de la placa. De aluminio, solo si el nombre lo dice o no tiene ese espesor. */
const melamineGola=(name:string,dims:Dims)=>!whole('perfil(?:es)?|alum[a-z]*').test(own(name))&&dims[2]>=14.5&&dims[2]<=19.5;
const plain=(value:number)=>String(Math.round(value*10)/10).replace('.',',');
/** La pieza como tramo de barra. `dims`: de mayor a menor. `round`: su sección es redonda. */
export function barOf(name:string,dims:Dims,round=false):{article:string;section:[number,number];lengthMm:number}|null{
  const kind=barName(name);
  // Algo casi tan ancho como largo no es un tramo de barra.
  if(!kind||dims[0]<2*dims[1]||dims[1]>BAR_RULES.sectionMaxMm||(isGola(kind)&&melamineGola(name,dims)))return null;
  const section:[number,number]=[Math.round(dims[1]),Math.round(dims[2])];
  return {article:`${kind} ${round&&section[0]===section[1]?`Ø${section[0]}`:`${section[0]} × ${section[1]}`} mm`,section,lengthMm:Math.round(dims[0]*10)/10};
}
/** La sección que dice una ficha: «30 x 15», «Ø25» o, en un barral, «25 mm» a secas (solo la medida mayor). */
export function barSection(ficha:string):number[]|null{
  const text=fold(ficha),pair=/(?<![\d.,])(\d{1,3}(?:[.,]\d)?)\s*(?:mm\s*)?[x×*]\s*(\d{1,3}(?:[.,]\d)?)(?![\d.,]|\s*(?:m|mts?|metros?)(?![a-z0-9]))/.exec(text),round=/(?:ø|⌀|diam[a-z.]*)\s*(\d{1,3})(?!\d)/.exec(text);
  // 0.9.1: «25 x 0,8 mm» es el diámetro y la pared del caño: no dice la otra medida de la sección.
  if(pair){const sides=[pair[1],pair[2]].map(v=>Number(v.replace(',','.'))).sort((a,b)=>b-a);return sides[1]<3?[sides[0]]:sides;}
  if(round)return [Number(round[1]),Number(round[1])];
  const alone=barName(ficha)==='Barral'&&/(?<![\d.,a-z])([1-6]\d)(?![\d.,]|\s*(?:cm|m|mts?|metros?)(?![a-z0-9]))/.exec(text);
  return alone?[Number(alone[1])]:null;
}
/** Una ficha que puede ser ese tramo: el mismo tipo y, si dice su sección, la misma. */
export function barFicha(ficha:string,name:string,section:readonly [number,number]):boolean{
  const kind=barName(ficha),wanted=barName(name);if(!kind||!wanted||(kind!==wanted&&!(kind==='Perfil'&&wanted.startsWith('Perfil '))&&!(wanted==='Perfil'&&kind.startsWith('Perfil '))&&!(isGola(kind)&&isGola(wanted)&&(kind==='Perfil gola'||wanted==='Perfil gola'))))return false;
  const said=barSection(ficha);
  return !said||said.every((v,i)=>Math.abs(v-section[i])<=2);
}
/** 0.9.4: los herrajes que se piden por su largo: una corredera, una barra (perfil, barral, riel) o un rollo de tira LED. Entre qué medidas, en
 * mm, un número de su nombre es ese largo. */
export type LongKind='runner'|'bar'|'tape';
const SAID:Record<LongKind,readonly [number,number]>={runner:[200,1500],bar:[1000,7000],tape:[1000,100000]};
/** Los largos que dice el nombre de una ficha, sin repetir: «3 m», «300 cm», «3000 mm» o, sin unidad, «3000» en una barra y «450» en una
 * corredera. Vacío si no dice ninguno. */
export function saidLengths(name:string,kind:LongKind):number[]{
  const text=fold(name).replace(/(?<![\d.,])(\d{1,2})\.(\d{3})(?=\s*mm(?![a-z]))/g,'$1$2'),[least,most]=SAID[kind];
  const read=(re:RegExp,factor=1)=>[...new Set([...text.matchAll(re)].map(m=>Math.round(Number(m[1].replace(',','.'))*factor*10)/10).filter(mm=>mm>=least&&mm<=most))];
  // «300/350/400 mm»: la unidad vale para todos.
  const metres=()=>read(/(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|mts?|metros?)(?![a-z0-9])/g,1000),cm=()=>read(/(?<![\d.,a-z])(\d{2,4}(?:[.,]\d)?)\s*cm(?![a-z0-9])/g,10),mm=()=>read(/(?<![\d.,a-z])(\d{3,6})(?=(?:\s*(?:[/–-]|y|a|o)\s*\d{3,6})*\s*mm(?![a-z0-9]))/g);
  const bare=()=>read(kind==='bar'?/(?<![\d.,a-z])(\d{4})(?![a-z0-9]|[.,]\d)/g:/(?<![\d.,a-z])(\d{3,4})(?![a-z0-9]|[.,]\d|\s*(?:kgf?|kilos?|nw?)(?![a-z0-9]))/g);
  for(const list of kind==='runner'?[mm,cm,bare]:kind==='bar'?[metres,cm,mm,bare]:[metres,cm,mm]){const found=list();if(found.length)return found;}
  return [];
}
type Long={name:string;lengthMm?:number|null};
/** 0.9.4: el largo de una ficha: el que dice su nombre, que es lo que se ve y se pide; si no dice ninguno, el del campo «Largo». Con varios en el
 * nombre, el del campo si es uno de ellos; si no, no se sabe cuál. */
export function fichaLength({name,lengthMm}:Long,kind:LongKind):number|null{
  const said=saidLengths(name,kind);
  return said.length===1?said[0]:!said.length||said.some(mm=>mm===lengthMm)?lengthMm??null:null;
}
/** Lo que mide la barra de una ficha: su largo; si no lo dice, el del taller. */
export function barLength(ficha?:Long|null,usual:number=AMOUNT_DEFAULTS.barMm):number{
  // Con varios en metros, el primero.
  const length=ficha?fichaLength(ficha,'bar')??(/\d\s*(?:m|mts?|metros?)(?![a-z0-9])/.test(fold(ficha.name))?saidLengths(ficha.name,'bar')[0]:0)??0:0;
  return length>=SAID.bar[0]&&length<=SAID.bar[1]?length:usual;
}
/** 0.9.4: lo que no cierra entre el largo escrito en la ficha y su nombre o lo que mide una barra; null si está bien. */
export function lengthProblem({name,lengthMm}:Long,kind:LongKind):string|null{
  const said=saidLengths(name,kind),[least,most]=SAID[kind];
  if(lengthMm==null)return null;
  if(said.length&&!said.includes(lengthMm))return `El nombre dice ${said.map(plain).join(' y ')} mm: cambiá el nombre o este largo.`;
  return kind!=='runner'&&(lengthMm<least||lengthMm>most)?`${kind==='bar'?'La barra':'El rollo'} va de ${least} a ${most} mm.`:null;
}

/** 0.8.72: rieles de las corredizas: el de arriba y el de abajo son perfiles distintos. 0.9.3: uno de cada uno por hueco, de su largo, de placard o de oficina. */
export type RailPlace='superior'|'inferior';
export const RAIL_PLACES:readonly RailPlace[]=['superior','inferior'];
export const railArticle=(place:RailPlace,type:RailType='closet')=>`Riel ${place} ${RAIL_TYPES[type].name}`;
const RAIL=whole('riel(?:es)?|carril(?:es)?'),NOT_RAIL=whole('telescopic[oa]s?|ocult[oa]s?|caj(?:on(?:es)?)?|cortinas?|leds?|alacenas?|colgar|colgador(?:es)?|colgantes?|din|barral(?:es)?|cuadros?|luces|iluminacion|kits?|sistemas?');
/** El nombre es el de un riel de puerta corrediza, no el de una corredera ni el de una cortina. */
export const railName=(name:string)=>{const text=fold(name);return !!noun(text,RAIL)&&!NOT_RAIL.test(text);};
/** Una ficha que puede ser ese riel: si dice si va arriba o abajo, o si es de placard o de oficina, tiene que ser el mismo. */
export function railFicha(ficha:string,place:RailPlace,type:RailType='closet'):boolean{
  if(!railName(ficha))return false;
  const text=fold(ficha),up=whole('sup(?:erior(?:es)?)?|arriba').test(text),down=whole('inf(?:erior(?:es)?)?|abajo|piso').test(text);
  const closet=whole('placar(?:d|es|ds)?').test(text),office=whole('oficinas?|escritorios?').test(text);
  return (up===down||(place==='superior')===up)&&(closet===office||(type==='closet')===closet);
}

/** El nombre es el de una pata: «Pata», «Pata regulable». */
export const legName=(name:string)=>!!noun(own(name),LEG);
/** Una pata que se compra, con su alto; null si es un tablero o parte del mueble. */
export function legOf(name:string,dims:Dims):{article:string;heightMm:number}|null{
  if(!legName(name))return null;
  const adjustable=ADJUSTABLE.test(own(name));
  if(!adjustable&&(dims[0]>BAR_RULES.legMaxMm||dims[1]>BAR_RULES.legSectionMm||dims[2]<=20))return null;
  // Una base ancha y baja: el alto es la medida distinta.
  const height=dims[0]-dims[1]<=2&&dims[1]-dims[2]>2?dims[2]:dims[0];
  return {article:`Pata${adjustable&&/regul|nivel|ajust/.test(own(name))?' regulable':''} ${plain(height)} mm`,heightMm:height};
}

/** Una ficha que puede ser esa pata: dice «pata» y, si dice un alto o un rango («100-150»), entra en él. */
export function legFicha(ficha:string,heightMm:number):boolean{
  if(!legName(ficha))return false;
  // 0.9.1: «10 a 15 cm»: la unidad vale para los dos.
  const said=[...fold(ficha).replace(/(\d{1,3})(\s*(?:a|al|-|–|\/|y|hasta)\s*\d{1,3}\s*cm(?![a-z]))/g,'$1 cm$2').matchAll(/(?<![\d.,a-z])(\d{1,3})(?![\d.,])\s*(cm(?![a-z]))?/g)].map(m=>Number(m[1])*(m[2]?10:1)).filter(n=>n>=60&&n<=400);
  return !said.length||(heightMm>=Math.min(...said)-10&&heightMm<=Math.max(...said)+10);
}

/** Los tramos de cada barra, de mayor a menor. Uno más largo que la barra va empalmado: sale de barras enteras y un resto. */
export function cutBars(lengths:readonly number[],bar:number=AMOUNT_DEFAULTS.barMm,kerf:number=AMOUNT_DEFAULTS.kerfMm):{bars:number[][];joined:number[]}{
  const joined=lengths.filter(l=>l>bar+.5),pieces=lengths.flatMap(l=>{const own:number[]=[];let left=l;while(left>bar+.5){own.push(bar);left-=bar;}return [...own,Math.round(left*10)/10];}).sort((a,b)=>b-a);
  const room=bar+kerf+.5,least=Math.ceil(pieces.reduce((sum,l)=>sum+l+kerf,0)/room-1e-9);
  // El primer lugar donde entra, de mayor a menor.
  const first:{used:number;own:number[]}[]=[];
  for(const l of pieces){const place=first.find(b=>b.used+l+kerf<=room);if(place){place.used+=l+kerf;place.own.push(l);}else first.push({used:l+kerf,own:[l]});}
  let best=first.map(b=>b.own),steps=0;
  // Si podría entrar en menos, se prueba (con un tope: con muchos tramos, vale lo anterior).
  const used:number[]=[],own:number[][]=[];
  const place=(index:number):boolean=>{
    if(index===pieces.length){best=own.map(b=>[...b]);return best.length<=least;}
    if(++steps>20000||own.length>=best.length)return steps>20000;
    const l=pieces[index]+kerf,tried=new Set<number>();
    for(let b=0;b<own.length;b++){
      if(used[b]+l>room||tried.has(used[b]))continue;tried.add(used[b]);
      used[b]+=l;own[b].push(pieces[index]);if(place(index+1))return true;used[b]-=l;own[b].pop();
    }
    if(own.length+1<best.length){used.push(l);own.push([pieces[index]]);if(place(index+1))return true;used.pop();own.pop();}
    return false;
  };
  if(best.length>least)place(0);
  return {bars:best,joined};
}
/** Lo que sobra de una barra, sin los cortes. */
export const barRest=(cuts:readonly number[],bar:number,kerf:number=AMOUNT_DEFAULTS.kerfMm)=>Math.max(0,Math.round(bar-cuts.reduce((sum,l)=>sum+l,0)-kerf*cuts.length));
/** «682 · 682 · 900 (sobran 724)». */
export const barText=(cuts:readonly number[],bar:number,kerf:number=AMOUNT_DEFAULTS.kerfMm)=>`${cuts.map(plain).join(' · ')}${barRest(cuts,bar,kerf)?` (sobran ${barRest(cuts,bar,kerf)})`:''}`;
