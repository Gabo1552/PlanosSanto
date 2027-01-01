import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {mm} from '../../lib/model';
import {allowanceText,edgeToBuy,edgeTotals,edgeWithAllowance,formatMetres,plural,type EdgeAllowance} from './workshopRules';
import {usable,type BoardGroup,type LayoutGroup,type LegendEntry,type MaterialOptimization,type OrderOptimization} from './sheetOptimizer';
import type {Catalog,OrderPlan} from './WorkshopPanel';
import {searchText} from './materialLibraryModel';
import HelpPopover from './HelpPopover';

// 0.8.20 «Maderera»: lo único que queda es lo que necesita la maderera, placa por placa (material + espesor real de la
// pieza): cuántas placas, aprovechamiento, diagramas, cantos y el botón que exporta su TXT. Sin presupuesto ni perfil.
// 0.8.41: lista de materiales → detalle; el detalle es un visor (diagrama grande, miniaturas de cada placa y leyenda
// con color por pieza que se resaltan entre sí). Los textos largos pasan a la ayuda «?».
export type BoardEdge={code:number;catalogId:string;name:string;sku:string;widthMm:number|null;metres:number};
/** `turnGrain` (0.8.50): no entra por la veta y girada sí; se resuelve en Piezas. */
export type BoardProblem={id:string;detail:string;reasons:string[];turnGrain?:boolean};
/** 0.8.50 · Ficha incompleta que frena la placa (SupplierOrder#incomplete_fichas): `reason` es el motivo que repite cada pieza. */
export type BoardFicha={catalogId:string;kind:'sheet'|'edge';name:string;missing:string[];pieces:number;reason:string};
/** Placa del proyecto como la arma Ruby (SupplierOrder#boards + Workshop#boards). `unlinkedSides` (0.8.44): lados con canto
 * pintado sin vincular a un canto de Materiales; en el TXT van con 0. */
export type ProjectBoard=BoardGroup&{grain:boolean|null;edges:BoardEdge[];extraEdges?:Omit<BoardEdge,'code'>[];problems:BoardProblem[];fichas?:BoardFicha[];blocker:string|null;edgeNotes:number;unlinkedSides?:number;edgeReview?:EdgeReview[];thicknessInList?:boolean;fileName:string};
/** 0.8.49 · Lados que van con 0 en el TXT, por material pintado (SupplierOrder#edge_review). `materialId` es el material del modelo. */
export type EdgeReview={reason:'unlinked'|'missing'|'untyped'|'partial'|'unpainted'|'unread';materialId:string|null;name:string;sides:number;pieces:{id:string;detail:string}[]};
/** Cantos pintados sin vincular de todo el proyecto (SupplierOrder#unlinked_edges): lados, piezas, metros y nombres pintados. */
export type UnlinkedEdges={sides:number;pieces:number;metres:number;names:string[]};
export type OutsidePiece={id:string;detail:string;reason:'excluded'|'not_rectangular'|'no_board'|'two_boards'|'no_axes'|/** 0.9.4: un herraje dibujado (hardwarePieces.ts). */'hardware';/** two_boards: las placas pintadas. */boards?:string[]};

const percent=new Intl.NumberFormat('es-AR',{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1}),area=new Intl.NumberFormat('es-AR',{minimumFractionDigits:3,maximumFractionDigits:3}),whole=new Intl.NumberFormat('es-AR',{style:'percent',maximumFractionDigits:0});
/** «Melamina Blanca · 18 mm»: así se nombra una placa en pantalla, en los avisos y en el botón de su TXT. */
export const boardLabel=(board:{name:string;thicknessMm:number})=>`${board.name} · ${mm(board.thicknessMm)} mm`;
type SheetFormat=Pick<MaterialOptimization,'lengthMm'|'widthMm'|'trimMm'|'kerfMm'|'trimMode'>;
const usableOf=(m:SheetFormat)=>m.trimMode==='total'?{length:(m.lengthMm??0)-m.trimMm,width:(m.widthMm??0)-m.trimMm}:usable({lengthMm:m.lengthMm??0,widthMm:m.widthMm??0,trimMm:m.trimMm,kerfMm:m.kerfMm});
/** 0.8.44 (SAL-06): zona útil del diagrama con la geometría real del optimizador. Las piezas arrancan en (refilado,
 * refilado) en los dos métodos: General refila también al final (útil = largo − 2 × refilado) y Experto refila solo al
 * principio de cada eje (arriba y a la izquierda), así que su zona útil llega al borde final de la placa. */
export const usableRect=(m:SheetFormat)=>{const {length,width}=usableOf(m);return {x:m.trimMm,y:m.trimMm,length:Math.max(0,length),width:Math.max(0,width)};};
/** «Refilado 10 mm por lado» o, en Experto, «Refilado 10 mm arriba e izquierda». */
export const trimText=(m:Pick<MaterialOptimization,'trimMm'|'trimMode'>)=>`Refilado ${mm(m.trimMm)} mm ${m.trimMode==='total'?'arriba e izquierda':'por lado'}`;
/** 0.8.44 (SAL-15): la última placa usa menos que `limit` (15 %): aviso con sus piezas para revisar si van en un retazo. */
export function lastSheetNotice(m:Pick<MaterialOptimization,'status'|'sheets'|'lengthMm'|'widthMm'|'keys'|'legend'>,limit=0.15):string|null{
 if(m.status!=='ok'||m.sheets.length<2||!m.lengthMm||!m.widthMm)return null;
 const last=m.sheets[m.sheets.length-1],used=last.usedMm2/(m.lengthMm*m.widthMm);if(used>=limit)return null;
 const details=new Map(m.legend.map(entry=>[entry.key,entry.details[0]?.trim()||'Sin detalle'])),count=new Map<string,number>();
 for(const p of last.placements){const key=m.keys[p.id]||'?';count.set(key,(count.get(key)||0)+1);}
 const list=[...count].map(([key,n])=>`${key} ${details.get(key)||'Sin detalle'}${n>1?` ×${n}`:''}`);
 return `La placa ${m.sheets.length} usa solo el ${whole.format(used)}: revisá si ${last.placements.length===1?'esa pieza va':'esas piezas van'} en un retazo o en otro material (${list.slice(0,4).join(', ')}${list.length>4?` y ${list.length-4} más`:''}).`;
}
/** Cuántas piezas de cada letra quedaron ubicadas en placas. */
const placedCount=(m:MaterialOptimization)=>{const out=new Map<string,number>();for(const sheet of m.sheets)for(const p of sheet.placements){const key=m.keys[p.id];out.set(key,(out.get(key)||0)+1);}return out;};
/** «placa» o «placas» según `n`, con la misma regla que plural(), para escribir el número aparte (FUN-14). */
const unitWord=(n:number,one:string,many:string)=>plural(n,one,many).slice(`${n} `.length);
const sheetNames=(numbers:number[])=>numbers.length===1?`Placa ${numbers[0]}`:`Placas ${numbers.join(', ')} (iguales, ×${numbers.length})`;
const shortSheetNames=(numbers:number[])=>numbers.length===1?`Placa ${numbers[0]}`:`Placas ${numbers[0]}–${numbers[numbers.length-1]}`;
const names=(list:string[],max=3)=>{const named=list.map(d=>d.trim()||'Sin detalle');return named.length>max?`${named.slice(0,max).join(', ')} y ${named.length-max} más`:named.join(', ');};
const domId=(key:string)=>`workshop-board-${key.replace(/[^a-zA-Z0-9-]/g,'-')}`;
const clamp01=(value:number|null|undefined)=>Math.max(0,Math.min(1,value??0));
const REVIEW:Record<EdgeReview['reason'],(name:string)=>string>={
 unlinked:name=>`${name} no está vinculado a un canto de Materiales`,missing:name=>`${name} ya no tiene ficha en Materiales`,
 untyped:name=>`${name} está pintado en un canto, pero no es de tipo canto`,partial:name=>`${name} no cubre todo el lado`,
 unpainted:()=>'Lados sin pintar',unread:()=>'Lados que no se pudieron leer',
};
/** «SB M7 Lat ×2, Tapa y 3 más»: las piezas del aviso, juntando las del mismo nombre. */
function pieceNames(pieces:EdgeReview['pieces'],max=4){
 const count=new Map<string,number>();for(const p of pieces){const name=p.detail.trim()||'Sin detalle';count.set(name,(count.get(name)||0)+1);}
 const list=[...count],rest=list.slice(max).reduce((sum,[,n])=>sum+n,0);
 return `${list.slice(0,max).map(([name,n])=>`${name}${n>1?` ×${n}`:''}`).join(', ')}${rest?` y ${rest} más`:''}`;
}
/** Qué material quedó sin canto, en qué piezas y qué pasa en el TXT. */
export const edgeReviewText=(review:EdgeReview)=>`${REVIEW[review.reason](review.name.trim()?`«${review.name.trim()}»`:'El canto pintado')}: ${plural(review.pieces.length,'pieza','piezas')} (${pieceNames(review.pieces)}). ${review.sides===1?'Ese lado va':'Esos lados van'} sin canto en el TXT.`;
/** Se resuelve en la ficha del material (vincularlo o darle tipo canto); lo demás, en la pieza. */
export const toMaterials=(review:EdgeReview)=>!!review.materialId&&['unlinked','missing','untyped'].includes(review.reason);
/** Resumen para la tarjeta: «Canto suelto» en 3 piezas. */
function reviewSummary(reviews:EdgeReview[]){
 const named=[...new Set(reviews.filter(r=>r.name.trim()).map(r=>`«${r.name.trim()}»`))],pieces=new Set(reviews.flatMap(r=>r.pieces.map(p=>p.id))).size;
 if(!pieces)return 'Hay lados que van sin canto en el TXT.';
 return `${named.length?`${named.slice(0,2).join(' y ')}${named.length>2?` y ${named.length-2} más`:''}`:'Cantos sin leer'} en ${plural(pieces,'pieza','piezas')}: ${named.length?'':'esos lados '}van sin canto en el TXT.`;
}
/** 0.8.49: piezas que no están en ninguna placa del cálculo (no entran en la medida útil o les faltan medidas). */
export const unplacedCount=(m:Pick<MaterialOptimization,'pieces'|'unsized'|'sheets'>)=>Math.max(0,m.pieces+m.unsized-m.sheets.reduce((sum,sheet)=>sum+sheet.placements.length,0));
/** Superficie de las piezas ubicadas: la misma con la que se calcula el aprovechamiento. */
export const placedM2=(m:Pick<MaterialOptimization,'sheets'>)=>m.sheets.reduce((sum,sheet)=>sum+sheet.usedMm2,0)/1e6;
export const unplacedText=(count:number)=>plural(count,'pieza sin ubicar','piezas sin ubicar');
/** «+ 1 pieza sin ubicar» al lado de la cantidad de placas: la cifra nunca queda sola si falta algo. */
const Unplaced=({count}:{count:number})=>count?<span className="workshop-unplaced"> + {unplacedText(count)}</span>:null;
/** «Completá la ficha de «Roble» en Materiales: falta largo y veta. Frena a 7 piezas.» */
export const fichaText=(ficha:BoardFicha)=>`Completá la ficha ${ficha.kind==='sheet'?'de la placa':'del canto'} «${ficha.name}»: falta ${ficha.missing.length>1?`${ficha.missing.slice(0,-1).join(', ')} y ${ficha.missing[ficha.missing.length-1]}`:ficha.missing[0]}. Frena a ${plural(ficha.pieces,'pieza','piezas')}.`;
/** Problemas propios de cada pieza: lo que dice la ficha incompleta se muestra una sola vez, aparte. */
export function pieceProblems(board:Pick<ProjectBoard,'problems'|'fichas'>):BoardProblem[]{
 const known=new Set((board.fichas||[]).map(ficha=>ficha.reason));
 return board.problems.map(problem=>({...problem,reasons:problem.reasons.filter(reason=>!known.has(reason))})).filter(problem=>problem.reasons.length);
}
/** 0.8.50: el buscador ignora tildes y encuentra «3 mm», «19,05» o «19.05». Cada palabra tiene que estar; un número con
 * «mm» busca ese espesor y no otro que lo contenga («3 mm» no trae 13 ni 18,3). */
export function matchesMaterial(m:{name:string;sku:string;thicknessMm:number},query:string):boolean{
 const text=` ${searchText(`${m.name} ${m.sku}`)} `,thickness=mm(m.thicknessMm);
 let rest=searchText(query);const sizes:string[]=[];
 rest=rest.replace(/(\d+(?:[.,]\d+)?)\s*mm\b/g,(_all,value:string)=>{sizes.push(value.replace('.',','));return ' ';});
 return sizes.every(value=>value===thickness||text.includes(` ${value} `)||text.includes(` ${value}mm`)||text.includes(` ${value} mm`))
  &&rest.split(/\s+/).filter(Boolean).every(word=>text.includes(word)||thickness.includes(word.replace('.',',')));
}
const OFF_LIST='Espesor fuera de la ficha';
/** Una placa sin problemas ni bloqueo exporta su TXT. */
export const boardReady=(board:Pick<ProjectBoard,'problems'|'blocker'>)=>!board.problems.length&&!board.blocker;
/** 0.8.44 (FUN-08): distintivo de la tarjeta. Con cantos pintados sin vincular (van con 0 en el TXT) el TXT se puede
 * exportar, pero el distintivo avisa: «TXT listo · 2 cantos sin vincular». `unassigned` (0.8.53): piezas de la obra sin placa. */
export function txtBadge(ready:boolean,pending:boolean,board:Pick<ProjectBoard,'edgeNotes'|'unlinkedSides'>,unassigned=0):{text:string;warning:boolean}{
 if(!ready)return {text:'TXT bloqueado',warning:true};
 if(pending)return {text:'Revisar optimización',warning:true};
 if(board.unlinkedSides)return {text:`TXT listo · ${plural(board.unlinkedSides,'canto sin vincular','cantos sin vincular')}`,warning:true};
 if(board.edgeNotes)return {text:'TXT listo · revisar cantos',warning:true};
 if(unassigned)return {text:`TXT listo · ${plural(unassigned,'pieza sin placa','piezas sin placa')}`,warning:true};
 return {text:'TXT listo',warning:false};
}

// Colores claros por letra de la leyenda (misma letra = mismo color en el diagrama, las miniaturas y la leyenda). Texto
// oscuro encima: contraste mayor a 7:1 en todos.
const PIECE_COLORS=['#cfe4d6','#d3e1f1','#f2dcc2','#e4d6ef','#f3d5d5','#d2ebea','#ebe4c3','#dde8c8','#efd8e6','#d8dbf3','#e8ddcf','#c9e7dd'];
export const pieceColor=(legend:Pick<LegendEntry,'key'>[],key:string)=>PIECE_COLORS[Math.max(0,legend.findIndex(entry=>entry.key===key))%PIECE_COLORS.length];
/** Barra de aprovechamiento: el número va en texto al lado, la barra es solo visual. */
const Meter=({value,className=''}:{value:number|null;className?:string})=><span className={`workshop-meter ${className}`} aria-hidden="true"><span style={{width:`${clamp01(value)*100}%`}}/></span>;

type DiagramProps={material:MaterialOptimization;group:LayoutGroup;total:number;active:string|null;onHover:(key:string|null)=>void;onPick:(key:string)=>void};
/** Diagrama de una placa a escala: medida entera con refilado, sobrante rayado, cada pieza con su color, letra y medida
 * (si no entra, en el globo al pasar el mouse). Los huecos entre piezas son el disco (kerf). */
function SheetDiagram({material,group,total,active,onHover,onPick}:DiagramProps){
 const uid=useId().replace(/[^a-zA-Z0-9_-]/g,'');
 const L=material.lengthMm!,W=material.widthMm!,big=Math.max(L,W),font=big/32,stroke=big/700,margin=big*.045;
 const used=group.layout.usedMm2/(L*W),count=group.layout.placements.length,name=sheetNames(group.sheetNumbers);
 const label=`${name} de ${total}: ${plural(count,'pieza','piezas')}, aprovechamiento ${percent.format(used)}. Placa ${mm(L)} × ${mm(W)} mm${material.grain?', veta a lo largo':''}.`;
 const details=new Map(material.legend.map(entry=>[entry.key,names(entry.details,2)]));
 const zone=usableRect(material);
 return <figure className="workshop-sheet">
  <svg viewBox={`${-margin} ${-margin} ${L+margin+stroke*2} ${W+margin+stroke*2}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet" onMouseLeave={()=>onHover(null)}>
   <defs>
    <pattern id={`${uid}-waste`} patternUnits="userSpaceOnUse" width={big/80} height={big/80} patternTransform="rotate(45)"><rect width={big/80} height={big/80} fill="#f6f3ea"/><line x1="0" y1="0" x2="0" y2={big/80} stroke="#d3cbb6" strokeWidth={big/320}/></pattern>
    <pattern id={`${uid}-grain`} patternUnits="userSpaceOnUse" width={big/14} height={big/70}><path d={`M0 ${big/140} Q ${big/28} ${big/110} ${big/14} ${big/140}`} fill="none" stroke="#6b5a3a" strokeOpacity=".16" strokeWidth={big/700}/></pattern>
   </defs>
   <g className="workshop-sheet-dims" fill="#3d4050" fontSize={font*.62}>
    <text x={L/2} y={-margin*.32} textAnchor="middle">{mm(L)} mm</text>
    <text x={-margin*.32} y={W/2} textAnchor="middle" transform={`rotate(-90 ${-margin*.32} ${W/2})`}>{mm(W)} mm</text>
    {material.grain&&<text x={0} y={-margin*.32} fontWeight="700">VETA ⟶</text>}
   </g>
   <rect className="workshop-sheet-trim" width={L} height={W} fill="#ddd4c0" stroke="#7d735c" strokeWidth={stroke*1.5}/>
   <rect className="workshop-sheet-usable" x={zone.x} y={zone.y} width={zone.length} height={zone.width} fill={`url(#${uid}-waste)`} stroke="#8f866f" strokeWidth={stroke} strokeDasharray={`${stroke*6} ${stroke*4}`}/>
   {group.layout.placements.map(p=>{
    const key=material.keys[p.id]||'?',mark=p.rotated?' ↻':'',size=Math.min(font,p.w/(key.length+mark.length+.6),p.h/1.7),dims=`${mm(p.rotated?p.h:p.w)} × ${mm(p.rotated?p.w:p.h)}`;
    const small=Math.min(font*.62,p.w/(dims.length*.6)),showKey=size>=font*.34,showDims=showKey&&small>=font*.42&&p.h>=size+small*2.1;
    const state=active?(active===key?' is-active':' is-dim'):'';
    return <g key={p.id} className={`workshop-piece${state}`} data-key={key} onMouseEnter={()=>onHover(key)} onClick={()=>onPick(key)}>
     <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={pieceColor(material.legend,key)} stroke="#1f3a33" strokeWidth={active===key?stroke*4:stroke}/>
     {material.grain&&<rect x={p.x} y={p.y} width={p.w} height={p.h} fill={`url(#${uid}-grain)`} pointerEvents="none"/>}
     <title>{`${key} · ${details.get(key)||'Sin detalle'} · ${dims} mm${p.rotated?' · girada':''}`}</title>
     {showKey&&<text x={p.x+p.w/2} y={p.y+p.h/2-(showDims?small*.62:0)} textAnchor="middle" dominantBaseline="middle" fontSize={size} fontWeight="700" fill="#14231e">{key}{mark}</text>}
     {showDims&&<text x={p.x+p.w/2} y={p.y+p.h/2+size*.58} textAnchor="middle" dominantBaseline="middle" fontSize={small} fill="#253530">{dims}</text>}
    </g>;})}
  </svg>
  <figcaption><span><strong>{name}</strong> · {plural(count,'pieza','piezas')} · aprovechamiento {percent.format(used)}</span>
   <span className="workshop-sheet-key" aria-label="Referencias del diagrama"><span><i className="is-waste" aria-hidden="true"/>Sobrante</span><span><i className="is-trim" aria-hidden="true"/>{trimText(material)}</span><span>Disco {mm(material.kerfMm)} mm</span>{group.layout.placements.some(p=>p.rotated)&&<span><b aria-hidden="true">↻</b> Girada</span>}{material.grain&&<span><b aria-hidden="true">⟶</b> Veta a lo largo</span>}</span>
  </figcaption>
 </figure>;
}

/** Miniatura de una placa para saltar rápido entre todas las del material. */
function SheetThumb({material,group}:{material:MaterialOptimization;group:LayoutGroup}){
 const L=material.lengthMm!,W=material.widthMm!;
 return <svg className="workshop-thumb-svg" viewBox={`0 0 ${L} ${W}`} aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet"><rect width={L} height={W} fill="#ece6d7" stroke="#8f866f" strokeWidth={Math.max(L,W)/120}/>{group.layout.placements.map(p=><rect key={p.id} x={p.x} y={p.y} width={p.w} height={p.h} fill={pieceColor(material.legend,material.keys[p.id]||'?')} stroke="#1f3a33" strokeWidth={Math.max(L,W)/300}/>)}</svg>;
}

/** 0.8.63: una sola cuenta por medida («2 piezas», «1 de 3 piezas» o «3 en otra placa»). */
const legendCount=(here:number,total:number)=>here===total?plural(total,'pieza','piezas'):here?`${here} de ${total} piezas`:`${total} en otra placa`;
type BoardProps={material:MaterialOptimization;board:ProjectBoard;busy:boolean;exporting:boolean;onExport:(board:ProjectBoard)=>void;onHighlight:(id:string)=>void;onOpenMaterial?:(materialId:string)=>void;onEditMaterial?:(catalogId:string)=>void;onShowPiece?:(id:string)=>void};
/** Una placa del proyecto: cifras, su TXT, avisos, el visor de placas con la leyenda y sus cantos. */
function BoardSection({material:m,board,busy,exporting,onExport,onHighlight,onOpenMaterial,onEditMaterial,onShowPiece}:BoardProps){
 const [layoutIndex,setLayoutIndex]=useState(0),[zoom,setZoom]=useState(1),[picked,setPicked]=useState<string|null>(null),[hover,setHover]=useState<string|null>(null);
 const activeIndex=Math.min(layoutIndex,Math.max(0,m.layouts.length-1)),current=m.layouts[activeIndex],active=hover??picked;
 const lastNote=lastSheetNotice(m),id=domId(board.key),label=boardLabel(board),ready=boardReady(board)&&!(m.method==='experto'&&m.status!=='ok'),{length,width}=usableOf(m);
 const reviews=board.edgeReview||[],unplaced=unplacedCount(m);
 // 0.8.50: lo que ya está como problema de la pieza o de la ficha no se repite como aviso.
 const fichas=board.fichas||[],problems=pieceProblems(board),listed=new Set(problems.map(problem=>problem.id)),oversize=m.oversize.filter(p=>!listed.has(p.id));
 const turnable=m.grain?oversize.filter(p=>p.height<=length+.01&&p.base<=width+.01):[];
 const notes=[
  ...(m.errors||[]).filter(text=>!problems.some(problem=>text.startsWith(`${problem.detail||problem.id}:`))),...(m.warnings||[]),
  ...(m.status==='no_format'&&!fichas.some(ficha=>ficha.kind==='sheet')?['Falta el formato de la placa (largo y ancho) en Materiales: no se optimiza.']:[]),
  ...(m.status==='no_usable'?[`El refilado de ${mm(m.trimMm)} mm ${m.trimMode==='total'?'total por eje':'por lado'} no deja medida útil en esta placa.`]:[]),
  ...(oversize.length?[`${plural(oversize.length,'pieza no entra','piezas no entran')} en la medida útil de ${mm(length)} × ${mm(width)} mm (después del refilado): ${oversize.slice(0,4).map(p=>`${p.detail.trim()||'Sin detalle'} ${mm(p.base)} × ${mm(p.height)} mm`).join('; ')}${oversize.length>4?` y ${oversize.length-4} más`:''}. Confirmalo con la maderera.`]:[]),
  ...(m.unsized?[`${plural(m.unsized,'pieza no tiene','piezas no tienen')} base y altura: no se optimiza${m.unsized===1?'':'n'}.`]:[]),
  ...(board.edgeNotes&&!reviews.length?[`${plural(board.edgeNotes,'pieza tiene','piezas tienen')} algún lado con canto que no se pudo leer: va sin canto en el TXT.`]:[]),
  ...(lastNote?[lastNote]:[]),
 ];
 const placed=placedCount(m),onSheet=new Map<string,number>();for(const p of current?.layout.placements||[]){const key=m.keys[p.id];onSheet.set(key,(onSheet.get(key)||0)+1);}
 const pick=(key:string)=>setPicked(value=>value===key?null:key);
 const firstPiece=(key:string)=>(current?.layout.placements.find(p=>m.keys[p.id]===key)||m.sheets.flatMap(s=>s.placements).find(p=>m.keys[p.id]===key))?.id;
 const multi=m.layouts.length>1;
 // Primero las piezas de la placa que se ve; después las de otras placas.
 const legendRows=m.legend.filter(entry=>placed.has(entry.key)).sort((a,b)=>Number(!onSheet.has(a.key))-Number(!onSheet.has(b.key)));
 return <section className="workshop-board" aria-labelledby={`${id}-title`}>
  <div className="workshop-board-head"><div><h3 id={`${id}-title`}>{label}</h3>{board.thicknessInList===false&&<span className="workshop-badge is-warning workshop-off-list" role="note">{OFF_LIST}</span>}<p className="workshop-hint">{board.sku||'Sin SKU'} · {m.lengthMm&&m.widthMm?`placa de ${mm(m.lengthMm)} × ${mm(m.widthMm)} mm`:'sin formato'} · {m.grain?'con veta a lo largo':m.grain===false?'sin veta':'veta sin cargar'}</p></div>
   <div className="workshop-board-export"><button className="workshop-primary" disabled={busy||!ready} aria-label={`Exportar TXT de ${label}`} aria-describedby={`${id}-file`} aria-busy={exporting||undefined} onClick={()=>onExport(board)}>{exporting?'Exportando TXT…':'Exportar TXT…'}</button><small id={`${id}-file`}>{ready?`Archivo: ${board.fileName}`:'No se puede exportar: resolvé los problemas de abajo.'}</small></div></div>
  <dl className="workshop-figures workshop-board-figures">
   <div><dt>Placas a comprar</dt><dd>{m.status==='ok'?m.sheets.length:'—'}{m.status==='ok'&&<Unplaced count={unplaced}/>}</dd></div>
   <div><dt>Aprovechamiento</dt><dd>{m.utilization===null?'—':percent.format(m.utilization)}<small>{area.format(placedM2(m))} m² netos de {area.format(m.boughtM2)} m²</small></dd></div>
   <div><dt>Piezas</dt><dd>{m.pieces+m.unsized}<small>{m.rotatable?plural(m.rotatable,'se puede girar','se pueden girar'):'No se giran'}</small></dd></div>
   {m.status==='ok'&&m.method==='experto'&&m.sawMetres!==undefined&&<div><dt>Recorrido de sierra estimado</dt><dd>{formatMetres(m.sawMetres)} m<small>{m.estimatedSawSteps!==undefined?`${m.estimatedSawSteps} pasos estimados`:''} · confirmar con la maderera</small></dd></div>}
  </dl>
  {board.blocker&&<p className="warning workshop-board-blocker">{board.blocker}</p>}
  {!!fichas.length&&<ul className="workshop-blocked workshop-fichas" aria-label={`Fichas incompletas de ${label}`}>{fichas.map(ficha=><li key={ficha.catalogId}><span>{fichaText(ficha)}</span>{onEditMaterial&&<button disabled={busy} aria-label={`Completar la ficha de ${ficha.name}`} onClick={()=>onEditMaterial(ficha.catalogId)}>Completar la ficha</button>}</li>)}</ul>}
  {!!problems.length&&<div className="workshop-blocked"><p className="warning">{plural(problems.length,'pieza impide','piezas impiden')} exportar esta placa. Al corregirlas, esta lista se actualiza sola.</p>
   <ul aria-label={`Problemas de ${label}`}>{problems.map(problem=><li key={problem.id}><div><strong>{problem.detail||'Sin detalle'} · {problem.id}</strong><ul className="workshop-reasons">{problem.reasons.map(reason=><li key={reason} className="workshop-reason">{reason}</li>)}</ul></div><div className="workshop-blocked-actions">{problem.turnGrain&&onShowPiece&&<button disabled={busy} aria-label={`Girar la veta en Piezas ${problem.detail} · ${problem.id}`} onClick={()=>onShowPiece(problem.id)}>Girar la veta en Piezas</button>}<button disabled={busy} aria-label={`Ver en el modelo ${problem.detail} · ${problem.id}`} onClick={()=>onHighlight(problem.id)}>Ver en el modelo</button></div></li>)}</ul></div>}
  {(!!notes.length||!!reviews.length||!!turnable.length)&&<ul className="workshop-optim-warnings" aria-label={`Avisos de ${label}`}>{notes.map(text=><li key={text}>{text}</li>)}
   {!!turnable.length&&<li className="workshop-edge-review"><span>{names(turnable.map(p=>p.detail),3)}: {turnable.length===1?'girada sí entra. Girá su veta':'giradas sí entran. Girá su veta'} en Piezas.</span> {onShowPiece&&<button disabled={busy} aria-label={`Girar la veta en Piezas ${turnable[0].detail} · ${turnable[0].id}`} onClick={()=>onShowPiece(turnable[0].id)}>Girar la veta en Piezas</button>}</li>}
   {reviews.map(review=><li key={`${review.reason}|${review.materialId}|${review.name}`} className="workshop-edge-review"><span>{edgeReviewText(review)}</span> {toMaterials(review)?onOpenMaterial&&<button disabled={busy} aria-label={`Abrir en Materiales ${review.name}`} onClick={()=>onOpenMaterial(review.materialId!)}>Abrir en Materiales</button>:<button disabled={busy} aria-label={`Ver en el modelo ${review.pieces[0].detail} · ${review.pieces[0].id}`} onClick={()=>onHighlight(review.pieces[0].id)}>Ver en el modelo</button>}</li>)}</ul>}
  {m.status==='ok'&&!!m.sheets.length&&current&&<div className="workshop-viewer">
   <div className="workshop-diagram-tools" role="group" aria-label="Navegar placas">
    {multi&&<button className="workshop-icon-button" disabled={activeIndex===0} onClick={()=>setLayoutIndex(activeIndex-1)} aria-label="Placa anterior"><span aria-hidden="true">‹</span></button>}
    <strong className="workshop-viewer-title">{shortSheetNames(current.sheetNumbers)}{current.sheetNumbers.length>1?` (iguales, ×${current.sheetNumbers.length})`:''} <span>de {m.sheets.length}</span></strong>
    {multi&&<button className="workshop-icon-button" disabled={activeIndex===m.layouts.length-1} onClick={()=>setLayoutIndex(activeIndex+1)} aria-label="Placa siguiente"><span aria-hidden="true">›</span></button>}
    <label className="workshop-zoom">Vista <select aria-label="Ampliación del diagrama" value={zoom} onChange={e=>setZoom(Number(e.target.value))}><option value={1}>Ajustar</option><option value={1.5}>150 %</option><option value={2}>200 %</option></select></label>
   </div>
   {multi&&<ul className="workshop-thumbs" aria-label={`Placas de ${label}`}>{m.layouts.map((group,index)=>{const used=group.layout.usedMm2/(m.lengthMm!*m.widthMm!);return <li key={index}><button className="workshop-thumb" aria-current={index===activeIndex?'true':undefined} aria-label={`Ver ${sheetNames(group.sheetNumbers).toLocaleLowerCase('es')} de ${m.sheets.length}: aprovechamiento ${percent.format(used)}`} onClick={()=>setLayoutIndex(index)}>
    <SheetThumb material={m} group={group}/><span className="workshop-thumb-text"><span>{shortSheetNames(group.sheetNumbers)}{group.sheetNumbers.length>1?` ×${group.sheetNumbers.length}`:''}</span><strong>{whole.format(used)}</strong></span><Meter value={used} className="is-thin"/></button></li>;})}</ul>}
   <div className="workshop-viewer-body">
    <div className={`workshop-diagram-viewport${zoom===1?' is-fit':''}`} tabIndex={0} aria-label="Diagrama de corte, desplazable al ampliar"><div className="workshop-sheets" style={{width:`${zoom*100}%`}}><SheetDiagram material={m} group={current} total={m.sheets.length} active={active} onHover={setHover} onPick={pick}/></div></div>
    <div className="workshop-legend"><h4 id={`${id}-legend`}>Piezas <HelpPopover inline title="Leyenda de piezas"><p>Piezas con la misma medida comparten letra y color. Tocá una letra (o la pieza en el diagrama) para resaltarla; «Ver en el modelo» la marca en SketchUp.</p><p>{m.grain?`Veta a lo largo de la placa (${mm(m.lengthMm!)} mm): las piezas mantienen su base en ese sentido.`:'Las piezas giradas llevan ↻ en el diagrama.'} El TXT lleva las medidas de las piezas, no las del diagrama.</p></HelpPopover></h4>
     <ul className="workshop-legend-list" aria-labelledby={`${id}-legend`}>{legendRows.map(entry=>{const here=onSheet.get(entry.key)||0;return <li key={entry.key} className={`${active===entry.key?'is-active':''}${here?'':' is-absent'}`} onMouseEnter={()=>setHover(entry.key)} onMouseLeave={()=>setHover(null)}>
      <button className="workshop-legend-key" aria-pressed={picked===entry.key} aria-label={`Resaltar pieza ${entry.key}`} onClick={()=>pick(entry.key)}><span className="workshop-swatch" style={{background:pieceColor(m.legend,entry.key)}} aria-hidden="true"/>{entry.key}</button>
      <span className="workshop-legend-text"><span className="workshop-legend-line"><strong>{mm(entry.base)} × {mm(entry.height)} mm</strong><span className="workshop-legend-count">{legendCount(here,placed.get(entry.key)||0)}</span></span><span className="workshop-legend-line"><small>{names(entry.details)}</small>
       <button className="workshop-piece-link" onClick={()=>{const piece=firstPiece(entry.key);if(piece)onHighlight(piece);}} disabled={busy} aria-label={`Ver en el modelo: pieza ${entry.key}`}>Ver en el modelo</button></span></span>
     </li>;})}</ul>
    </div>
   </div>
  </div>}
  <div className="workshop-board-edges"><strong>Cantos</strong>{board.edges.length?<><HelpPopover inline title="Cantos en el TXT"><p>En el TXT, 1 y 2 son estos cantos de la placa: elegilos así en el portal de la maderera.</p></HelpPopover><ul aria-label={`Cantos de ${label}`}>{[...board.edges,...(board.extraEdges||[]).map(edge=>({...edge,code:0}))].map(edge=><li key={edge.catalogId}><span className={`workshop-badge ${edge.code?'is-ok':'is-warning'}`}>{edge.code?`Canto ${edge.code}`:'Sobra'}</span> {edge.name} · {edge.sku||'Sin SKU'}{edge.widthMm?` · ancho ${mm(edge.widthMm)} mm`:''} · {formatMetres(edge.metres)} m</li>)}</ul></>:<span className="workshop-hint">Sin cantos: en el TXT todos los lados van con 0.</span>}</div>
 </section>;
}

type Props={result:OrderOptimization;boards:ProjectBoard[];busy:boolean;exporting:string;onExport:(board:ProjectBoard)=>void;onHighlight:(id:string)=>void;onOpenMaterial?:(materialId:string)=>void;onEditMaterial?:(catalogId:string)=>void;onShowPiece?:(id:string)=>void;/** Se abrió el detalle de esta placa. */onOpen?:(key:string)=>void;/** Hay un material abierto (o se volvió a la lista). */onDetail?:(open:boolean)=>void;/** Hay una lectura en curso; sin este dato vale `busy`. */refreshing?:boolean;renderSettings?:(materialKey:string)=>ReactNode;methodLabel?:string;outsideCount?:number;/** 0.8.53: piezas de la obra sin placa asignada. */unassigned?:number;/** La cuenta de piezas ya se muestra arriba. */counted?:boolean;target?:{catalogId:string;thicknessMm:number;sequence:number};children?:ReactNode};
/** Resumen por material y espesor; solo se abre el despiece elegido. `children` (cantos y piezas fuera) va solo en la lista. */
export default function SheetOptimizationView({result,boards,busy,exporting,onExport,onHighlight,onOpenMaterial,onEditMaterial,onShowPiece,onOpen,onDetail,refreshing,renderSettings,methodLabel='General',outsideCount=0,unassigned=0,counted=false,target,children}:Props){
 const [query,setQuery]=useState(''),[targetNotice,setTargetNotice]=useState('');
 const handledTarget=useRef<number|undefined>(undefined);
 const [selected,setSelected]=useState<string|null>(null),back=useRef<HTMLButtonElement>(null),cards=useRef(new Map<string,HTMLButtonElement>());
 const byKey=new Map(boards.map(board=>[board.key,board])),materials=result.materials.filter(m=>byKey.has(m.key)),ok=materials.filter(m=>m.status==='ok');
 const visibleMaterials=materials.filter(m=>matchesMaterial(m,query));
 const current=materials.find(m=>m.key===selected),sheets=ok.reduce((sum,m)=>sum+m.sheets.length,0),net=ok.reduce((sum,m)=>sum+placedM2(m),0),bought=ok.reduce((sum,m)=>sum+m.boughtM2,0);
 const unplaced=materials.reduce((sum,m)=>sum+unplacedCount(m),0),partial=outsideCount>0||unplaced>0||materials.some(m=>m.status!=='ok');
 const notifyOpen=useRef(onOpen);notifyOpen.current=onOpen;
 const inDetail=!!current;useEffect(()=>{onDetail?.(inDetail);},[inDetail,onDetail]);
 useEffect(()=>{
  if(!target||busy||handledTarget.current===target.sequence)return;
  const match=result.materials.find(m=>m.materialId===target.catalogId&&Math.abs(m.thicknessMm-target.thicknessMm)<0.01);
  handledTarget.current=target.sequence;
  if(match){setSelected(match.key);notifyOpen.current?.(match.key);requestAnimationFrame(()=>back.current?.focus());setTargetNotice('');}
  else setTargetNotice('Ese material y espesor todavía no tiene una optimización. Actualizá desde el modelo y revisá su ficha.');
 },[target,busy,result]);
 // 0.8.50: al releer el modelo el material abierto sigue abierto; si ya no tiene piezas se vuelve a la lista y se dice.
 const openLabel=useRef('');if(current)openLabel.current=boardLabel(current);
 const gone=selected!==null&&!current&&!busy;
 useEffect(()=>{if(!gone)return;setSelected(null);setTargetNotice(`${openLabel.current||'El material abierto'} ya no tiene piezas en el proyecto.`);},[gone]);
 function open(key:string){setTargetNotice('');onOpen?.(key);setSelected(key);requestAnimationFrame(()=>back.current?.focus());}
 function close(){const key=selected;setSelected(null);requestAnimationFrame(()=>key&&cards.current.get(key)?.focus());}
 const help=<HelpPopover title="Cómo leer esta estimación"><p><strong>Optimización estimada · {methodLabel}.</strong> El cálculo respeta la veta y la configuración del material. La maderera puede optimizar distinto: confirmá con ella la cantidad de placas.</p><p>El TXT lleva las medidas de las piezas, no las del diagrama. Cada material y espesor se optimiza por separado, juntando todos los muebles; el formato de la placa sale de su ficha en Materiales.</p></HelpPopover>;
 return <><section className="workshop-optim" aria-labelledby="workshop-optim-title" aria-busy={busy}>
  <h3 id="workshop-optim-title" className="workshop-sr-only">Placas del proyecto</h3>
  {targetNotice&&<p role="status">{targetNotice}</p>}
  {(refreshing??busy)&&<p className="workshop-loading" role="status">Actualizando medidas y validaciones…</p>}
  {current?<><div className="workshop-summary"><button ref={back} className="workshop-back" onClick={close}><span aria-hidden="true">←</span> Volver a materiales</button>{help}</div>{renderSettings?.(current.key)}<BoardSection key={current.key} material={current} board={byKey.get(current.key)!} busy={busy} exporting={exporting===current.key} onExport={onExport} onHighlight={onHighlight} onOpenMaterial={onOpenMaterial} onEditMaterial={onEditMaterial} onShowPiece={onShowPiece}/></>:<>
   {!!materials.length&&<div className="workshop-summary"><dl className="workshop-figures workshop-project-totals" aria-label="Totales del proyecto">
    <div><dt>Placas a comprar</dt><dd>{sheets}<Unplaced count={unplaced}/>{partial&&<small>{`Total parcial${unplaced?'':' · hay piezas sin ubicar'}`}</small>}</dd></div>
    <div><dt>Superficie</dt><dd>{area.format(net)} m²<small>netos de {area.format(bought)} m² comprados</small></dd></div>
    <div><dt>Aprovechamiento total</dt><dd>{bought?percent.format(net/bought):'—'}</dd></div>
   </dl>{help}</div>}
   {outsideCount>0&&!counted&&<p className="workshop-hint">{plural(outsideCount,'pieza fuera del cálculo','piezas fuera del cálculo')}. Mirá los motivos abajo.</p>}
   {materials.length>1&&<label className="workshop-material-search">Buscar material o SKU<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Nombre, código o espesor"/></label>}
   {!!materials.length&&!visibleMaterials.length&&<p role="status">No hay materiales con esa búsqueda. <button onClick={()=>setQuery('')}>Limpiar búsqueda</button></p>}
   {materials.length?<ul className="workshop-material-grid" aria-label="Materiales y espesores del proyecto">{visibleMaterials.map(m=>{const board=byKey.get(m.key)!,ready=boardReady(board)&&!(m.method==='experto'&&m.status!=='ok'),unplacedHere=m.status==='ok'?unplacedCount(m):0,pending=m.status!=='ok'||m.oversize.length>0||m.unsized>0||!!m.errors?.length,badge=txtBadge(ready,pending,board,unassigned);return <li key={m.key}><button ref={node=>{if(node)cards.current.set(m.key,node);else cards.current.delete(m.key);}} className={`workshop-material-card${m.status==='blocked'?' is-blocked':''}`} onClick={()=>open(m.key)}>
    <span className="workshop-material-card-top"><strong>{boardLabel(m)}</strong><span className={`workshop-badge ${badge.warning?'is-warning':'is-ok'}`}>{badge.text}</span></span>
    <span className="workshop-hint">{m.sku||'Sin SKU'} · {m.grain?'con veta':m.grain===false?'sin veta':'veta sin cargar'} · <span className="workshop-material-format">{m.lengthMm&&m.widthMm?`${mm(m.lengthMm)} × ${mm(m.widthMm)} mm`:'Falta el formato de placa'}</span></span>
    <span className="workshop-material-metrics"><span className={unplacedHere?'has-unplaced':undefined}><strong>{m.status==='ok'?m.sheets.length:'—'}</strong> {m.status==='ok'?unitWord(m.sheets.length,'placa','placas'):'placas'}{!!unplacedHere&&` + ${unplacedText(unplacedHere)}`}</span><span><strong>{m.pieces+m.unsized}</strong> {unitWord(m.pieces+m.unsized,'pieza','piezas')}</span><span><strong>{m.utilization===null?"—":whole.format(m.utilization)}</strong> aprovechado</span></span>
    <Meter value={m.utilization}/>
    {(!ready||pending)?<span className="workshop-material-reason">{board.blocker||(board.fichas?.length?`Falta completar la ficha ${board.fichas[0].kind==='sheet'?'de la placa':`del canto «${board.fichas[0].name}»`}`:'')||m.errors?.[0]||(m.status==='no_format'?'Completá largo y ancho en Materiales':m.status==='no_usable'?'Revisá el refilado':m.unsized?`${plural(m.unsized,'pieza sin medidas','piezas sin medidas')}`:board.problems.length?`${plural(board.problems.length,'pieza requiere','piezas requieren')} corrección`:m.oversize.length?'No entra en la medida útil después del refilado':'Revisá los avisos de la optimización')}</span>:<>{badge.warning&&(!!board.unlinkedSides||!!board.edgeNotes)&&<span className="workshop-material-reason">{reviewSummary(board.edgeReview||[])}</span>}
     {unassigned>0&&<span className="workshop-material-reason">{plural(unassigned,'pieza de la obra sin una placa clara: no va','piezas de la obra sin una placa clara: no van')} en ningún TXT.</span>}</>}
    {board.thicknessInList===false&&<span className="workshop-material-reason">{OFF_LIST}</span>}
   </button></li>;})}</ul>:<p className="workshop-hint">Todavía no hay piezas pintadas con placas de Materiales. Pintalas y aparecen acá solas.</p>}
  </>}
 </section>{!current&&children}</>;
}
/** Total de cantos de todo el proyecto por material de canto: metros netos de las piezas, con el sobrante de la canteadora
 * (General: por tira; Experto: 15 %) y metros enteros a comprar. 0.8.44 (FUN-08): los cantos pintados sin vincular van en
 * una fila «Sin vincular» (no se pueden comprar hasta vincularlos), así el total coincide con Piezas. */
export function EdgeTotalsView({plan,catalog,allowance={kind:'percent',factor:1},unlinked,boards,busy=false,onOpenMaterial}:{plan:Pick<OrderPlan,'rows'|'geometry'>;catalog:Catalog;allowance?:EdgeAllowance;unlinked?:UnlinkedEdges;boards?:ProjectBoard[];busy?:boolean;onOpenMaterial?:(materialId:string)=>void}){
 const {lines,missing,unassigned,outside}=edgeTotals(plan,catalog,boards),loose=unlinked&&unlinked.sides>0?unlinked:null;
 // Materiales pintados sin vincular (cada uno una vez) para abrir su ficha desde la fila «Sin vincular».
 const toLink=onOpenMaterial?[...new Map((boards||[]).flatMap(board=>board.edgeReview||[]).filter(review=>review.reason!=='untyped'&&toMaterials(review)).map(review=>[review.materialId!,review.name] as const))]:[];
 const none=allowance.kind==='percent'&&allowance.factor<=1,rule=none?'Sin sobrante':`Con sobrante: ${allowanceText(allowance)}`;
 return <section className="workshop-edges" aria-labelledby="workshop-edges-title"><h3 id="workshop-edges-title">Total de cantos del proyecto</h3>
  {lines.length||loose?<div className="material-review-table"><table className="workshop-estimate-table"><caption className="workshop-sr-only">Cantos del proyecto: metros por material de canto</caption><thead><tr><th scope="col">Canto</th><th scope="col">Ancho</th><th scope="col" className="workshop-num">Metros netos</th><th scope="col" className="workshop-num">Con sobrante</th><th scope="col" className="workshop-num">A comprar</th><th scope="col" className="workshop-num">Lados</th><th scope="col" className="workshop-num">Piezas</th></tr></thead>
   <tbody>{lines.map((line,index)=>{const gross=edgeWithAllowance(line,allowance),rolls=lines.filter(other=>other.id===line.id).length;return <tr key={`${line.id}|${line.widthMm}`}>
     {line.id!==lines[index-1]?.id&&<th scope={rolls>1?'rowgroup':'row'} rowSpan={rolls>1?rolls:undefined} className="workshop-edge-name">{catalog.items.find(item=>item.id===line.id)?.name.trim()||'Sin nombre'} <span>{line.sku}</span></th>}
     <th scope="row" className="workshop-edge-width" data-label="Ancho">{line.widthMm===null?'Sin cargar':`${mm(line.widthMm)} mm`}</th><td className="workshop-num" data-label="Metros netos">{formatMetres(line.metres)} m</td><td className="workshop-num" data-label="Con sobrante">{formatMetres(gross)} m</td><td className="workshop-num workshop-edge-buy" data-label="A comprar">{plural(edgeToBuy(gross),'metro','metros')}</td><td className="workshop-num" data-label="Lados">{line.sides}</td><td className="workshop-num" data-label="Piezas">{line.pieces}</td></tr>;})}
    {loose&&<tr className="workshop-edges-unlinked"><th scope="row" colSpan={2} className="workshop-edge-name">Sin vincular <span>{loose.names.length?loose.names.join(', '):'Canto pintado'} · van con 0 en el TXT</span></th><td className="workshop-num" data-label="Metros netos">{formatMetres(loose.metres)} m</td><td className="workshop-num" data-label="Con sobrante">—</td><td className="workshop-num workshop-edges-link" data-label="A comprar">{toLink.length?toLink.map(([id,name])=><button key={id} disabled={busy} aria-label={`Abrir en Materiales ${name}`} title={name} onClick={()=>onOpenMaterial!(id)}>Abrir en Materiales</button>):'—'}</td><td className="workshop-num" data-label="Lados">{loose.sides}</td><td className="workshop-num" data-label="Piezas">{loose.pieces}</td></tr>}</tbody></table></div>:<p className="workshop-hint">Todavía no hay lados con un canto de Materiales.</p>}
  {(!!missing||!!unassigned||!!outside)&&<ul className="workshop-edges-notes">{!!outside&&<li>No se suman {formatMetres(outside.metres)} m de canto de {plural(outside.pieces,'pieza que no va','piezas que no van')} a ninguna placa.</li>}{!!missing&&<li>{plural(missing,'pieza con cantos no se cuenta','piezas con cantos no se cuentan')}: faltan sus medidas.</li>}{!!unassigned&&<li>{plural(unassigned,'pieza tiene','piezas tienen')} lados con canto sin producto de Materiales.</li>}</ul>}
  <p className="workshop-footnote">{rule}. A comprar: redondeado al metro entero. <HelpPopover inline title="Metros de canto"><p>Metros netos con las medidas de las piezas: arriba y abajo suman la base, izquierda y derecha la altura.</p><p>{allowance.kind==='strip'?`Con sobrante: cada lado con canto es una tira y la canteadora deja un sobrante; se suman ${mm(allowance.mm)} mm por tira (se cambia en Ajustes de corte).`:none?'Sin sobrante.':`Con sobrante: ${Math.round((allowance.factor-1)*100)} % de margen de desperdicio.`} A comprar, redondeado al metro entero.</p>{loose&&<p>Sin vincular: cantos pintados que no están vinculados a un canto de Materiales. En el TXT ese lado va con 0; vinculalos en Materiales para que se compren.</p>}</HelpPopover></p>
 </section>;
}

type OutsideReason=Exclude<OutsidePiece['reason'],'hardware'>;
const outsideText:Record<OutsideReason,[string,string]>={
 no_board:['pieza sin placa de Materiales','piezas sin placa de Materiales'],
 two_boards:['pieza muestra placas distintas','piezas muestran placas distintas'],
 not_rectangular:['pieza no rectangular','piezas no rectangulares'],
 no_axes:['pieza sin base ni altura','piezas sin base ni altura'],
 excluded:['pieza excluida','piezas excluidas'],
};
const outsideHelp:Record<OutsideReason,string>={no_board:'Pintalas con una sola placa de Materiales.',two_boards:'Pintalas con una sola.',not_rectangular:'No se pueden pedir como placa rectangular.',no_axes:'Revisalas en Piezas.',excluded:'Se excluyeron a mano en una versión anterior.'};
/** Piezas de los muebles analizados que no van a ninguna placa, con el motivo. */
export function OutsideView({items}:{items:OutsidePiece[]}){
 const hardware=new Map<string,number>();for(const item of items)if(item.reason==='hardware'){const name=item.detail.trim()||'Sin nombre';hardware.set(name,(hardware.get(name)||0)+1);}
 if(!items.length)return null;
 const reasons=(Object.keys(outsideText) as OutsideReason[]).filter(reason=>items.some(item=>item.reason===reason));
 return <>{reasons.length>0&&<section className="workshop-outside" aria-labelledby="workshop-outside-title"><h3 id="workshop-outside-title">Piezas fuera de las placas</h3>
  <ul className="workshop-optim-warnings" aria-label="Piezas fuera de las placas">{reasons.map(reason=>{const list=items.filter(item=>item.reason===reason);return <li key={reason}>{list.length} {outsideText[reason][list.length===1?0:1]}: {names(list.map(item=>item.boards?`${item.detail} (${item.boards.join(' / ')})`:item.detail),4)}. {outsideHelp[reason]}</li>;})}</ul>
 </section>}
 {hardware.size>0&&<section className="workshop-outside" aria-labelledby="workshop-hardware-title"><h3 id="workshop-hardware-title">Herrajes dibujados</h3>
  <p className="workshop-hint">No van a la maderera: {[...hardware].map(([name,times])=>times>1?`${name} ×${times}`:name).join(', ')}. Si alguno se corta de placa, pintalo con ella.</p>
 </section>}</>;
}
