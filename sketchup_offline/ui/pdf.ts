import { PDFDocument, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, moveTo, lineTo, closePath, clip, endPath, drawObject, type PDFFont, type PDFImage, type PDFName, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { Color } from 'three';
import { fitsCallouts, makeScene, guideViews, isNoteNotice, type Face, type View } from '../../lib/scene';
import type { TextureImages } from '../../lib/textures';
import { listedMeasures, plainMm, type Furniture, type Piece, type Project } from '../../lib/model';
import {groupedNameIssues,groupedPieces,printedName,sheetCodeMap,sheetGroups,type PieceRow} from '../../lib/pieceGroups';
import { sheetCaption, sheetLegend, type SheetLegend } from '../../lib/sheet';
import {piecePlaces,placeReference,rowPlace,type RowPlace} from '../../lib/placement';
import { DIMENSION_FONT_SIZE,isDimensionNotice } from '../../lib/dimensions';
import {furnitureHardware,hardwareQuantity,type A4HardwareLine,type A4HardwareSource} from './a4Hardware';
import {glyphPlace} from './a4Fix';
import {A4_LAYOUT} from './a4Layout';
import {labelEnd} from '../../lib/callouts';
import {drawShelfHoles,shelfHolePages} from './pdfShelfHoles';
import {drawHingeHoles,hingeHolePages} from './pdfHingeHoles';
import {assemblyPages,drawAssembly} from './pdfAssembly';
import release from '../version.json';
export {A4_LAYOUT};
const {version}=release;

export const A4_LANDSCAPE_MM={width:297,height:210} as const;
const MM=72/25.4, PAGE_W=A4_LANDSCAPE_MM.width*MM, PAGE_H=A4_LANDSCAPE_MM.height*MM;
const INK=rgb(8/255,12/255,46/255),BLUE=rgb(31/255,77/255,120/255),GRAY=rgb(0.32,0.39,0.46);
const TEAL=rgb(7/255,54/255,62/255),RULE=rgb(0.72,0.77,0.82),WHITE=rgb(1,1,1),AMBER=rgb(0.6,0.36,0),BAND=rgb(0.87,0.91,0.94);

export type Fonts={regular:PDFFont;mono:PDFFont};
/** What the layout needs from a font: the embedded PDF font, or the same metrics read by fontkit for the viewer. */
export type MetricFont=Pick<PDFFont,'widthOfTextAtSize'|'getCharacterSet'>;
export type Metrics={regular:MetricFont;mono:MetricFont};
/** pdf-lib's own arithmetic for an embedded TrueType font (advance widths at 1000 units per em), without a PDF. */
export function metricFont(bytes:Uint8Array):MetricFont{
  const font=fontkit.create(bytes),scale=1000/font.unitsPerEm;
  return {widthOfTextAtSize:(value:string,size:number)=>{let total=0;for(const glyph of font.layout(value).glyphs)total+=glyph.advanceWidth*scale;return total*(size/1000);},getCharacterSet:()=>font.characterSet};
}
/** The furniture as the A4 prints it: a default guide, and piece IDs hidden unless the guide chose to show them. */
export function a4Furniture(source:Furniture):Furniture{
  return {...source,presentation:{...source.presentation,hideIds:source.presentation?.hideIds??true,guide:source.presentation?.guide||{mode:'interior',hiddenPieceIds:[],sharedCamera:true,observations:''}}};
}

export function decode64(value:string):Uint8Array{
  return Uint8Array.from(atob(value),c=>c.charCodeAt(0));
}
export function encode64(bytes:Uint8Array):string{
  let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(binary);
}
export type A4FitKind='table'|'legend'|'scale'|'header'|'glyph'|'names'|'size'|'view'|'order'|'empty';
const FIT_ACTIONS:Partial<Record<A4FitKind,string>>={table:'Agrupá piezas iguales o acortá sus nombres.',legend:'Acortá observaciones o notas.',scale:'Pasá a 1 vista.',header:'Acortá el nombre del mueble.',names:'Completá el nombre de cada pieza.',size:'Reducí la cantidad de muebles por PDF.',view:'Corregí lo indicado en el editor de la guía y volvé a revisar la hoja.',order:'Desactivá Agrupar componentes iguales en este mueble o igualá su asignación en Maderera.',empty:'Marcá al menos un mueble y generá su guía.'};
/** Layout infeasibility: `reason` is the cause, `action` the fix, `detail` the numbers. The same text reaches the preview and the export notice. */
export class A4FitError extends Error{
  /** `furniture` is the printed name; `furnitureId` the instance path that lets the editor open the furniture that fails. */
  furniture:string;furnitureId?:string;reason:string;kind:A4FitKind;action?:string;character?:string;detail?:string;
  constructor(message:string|undefined,{furniture='',furnitureId,reason,kind,action,character,detail}:{furniture?:string;furnitureId?:string;reason:string;kind:A4FitKind;action?:string;character?:string;detail?:string}){
    super('');this.name='A4FitError';this.furniture=furniture;this.furnitureId=furnitureId;this.reason=reason;this.kind=kind;this.character=character;this.detail=detail;
    this.action=action??(kind==='glyph'&&character?`Reemplazá el carácter «${character}».`:FIT_ACTIONS[kind]);
    this.message=message||this.compose();
  }
  /** `${mueble}: ${causa} ${detalle} Qué hacer: ${acción}` */
  compose(){return `${this.furniture?`${this.furniture}: `:''}${this.reason}${this.detail?` ${this.detail}`:''}${this.action?` Qué hacer: ${this.action}`:''}`;}
}
/** The set of each font is built once: the viewer composes the whole sheet again on every change (0.8.55). */
const glyphSets=new WeakMap<MetricFont,Set<number>>();
function ensureGlyphs(font:MetricFont,text:string){
  let available=glyphSets.get(font);if(!available)glyphSets.set(font,available=new Set(font.getCharacterSet()));
  // Tab and CR (pasted from a spreadsheet, CRLF notes) are whitespace, not glyphs: they print as a space.
  for(const char of text)if(!'\n\t\r'.includes(char)&&!available.has(char.codePointAt(0)!))throw new A4FitError(undefined,{reason:`El PDF no puede representar el carácter «${char}».`,kind:'glyph',character:char});
}
/** One row of the reviewed supplier order. A plain string is the legacy text-only contract. */
/** `code` is the module·piece code of the saved guide (OrderProposal.codes, the TXT detail code). `lot` is the 1-based supplier TXT lot (board, thickness and edge roles); `grain` the board grain (true: runs along `base`). `reviewSides` (0.8.49): sides (0..3, Arr·Aba·Izq·Der) that go as 0 in the TXT but are painted without a linked edge or could not be read. */
export type OrderReference={text:string;board?:string;edgeMap?:number[];principal?:string|null;secondary?:string|null;base?:number;height?:number;lot?:number;grain?:boolean|null;code?:string;reviewSides?:number[]};
export type OrderReferences=Record<string,string|OrderReference>;
/** F-DESP-B (`order_references_partial`): rows that validate, included rows still under review and excluded rows. */
export type PartialReferences={references:Record<string,OrderReference>;pending:string[];excluded:string[]};
export function orderReference(value:string|OrderReference|undefined|null):OrderReference|undefined{
  if(value===undefined||value===null||value==='')return undefined;
  return typeof value==='string'?{text:value}:value;
}
/** Structured rows carry the TXT's edge map: Arr·Aba·Izq·Der over the order's base × height. */
export function hasEdgeMap(reference?:OrderReference):reference is OrderReference&{edgeMap:number[]}{
  return !!reference&&Array.isArray(reference.edgeMap)&&reference.edgeMap.length===4&&reference.edgeMap.every(v=>v===0||v===1||v===2);
}
/** 0.8.49: on paper «0» means «sin canto»; a side that is not known prints «?» (the TXT keeps its 0). */
export const EDGE_REVIEW_MARK='?';
const sideUnknown=(reference:OrderReference,side:number)=>reference.edgeMap?.[side]===0&&!!reference.reviewSides?.includes(side);
const hasReview=(reference?:OrderReference)=>hasEdgeMap(reference)&&reference.edgeMap.some((_role,side)=>sideUnknown(reference,side));
export const edgeCode=(reference?:OrderReference)=>hasEdgeMap(reference)?reference.edgeMap.map((role,side)=>sideUnknown(reference,side)?EDGE_REVIEW_MARK:role).join('·'):'';
const cutText=(reference?:OrderReference)=>typeof reference?.base==='number'&&typeof reference.height==='number'?`${plainMm(reference.base)} × ${plainMm(reference.height)}`:'';
/** 0.8.60: the cut only when it says something else than the Largo and Ancho printed in that row (`measures`). */
const ownCut=(reference:OrderReference|undefined,measures:readonly number[])=>{const cut=cutText(reference);return cut===`${plainMm(measures[0])} × ${plainMm(measures[1])}`?'':cut;};
export function boardLine(reference:OrderReference,measures?:readonly number[]){
  const board=reference.board||reference.text,cut=measures?ownCut(reference,measures):cutText(reference);
  return cut?`${board} · corte ${cut}`:board;
}
const referenceKey=(reference?:OrderReference)=>reference?JSON.stringify([reference.board??reference.text,reference.edgeMap??null,reference.principal??null,reference.secondary??null,reference.base??null,reference.height??null,...(hasReview(reference)?[edgeCode(reference)]:[])]):'';
/** 0.8.58: Largo and Ancho of a row in the order of the cut: the base of its order row when it has one, else what Piezas says (`grainShort`). */
export function rowMeasures(piece:Pick<PieceRow,'dimensions'|'grainShort'>,reference?:OrderReference):readonly number[]{
  const [long,wide,thick]=piece.dimensions,{base,height}=reference||{};
  // An order row of other measures says nothing about these.
  const cut=(a:number,b:number)=>typeof base==='number'&&typeof height==='number'&&Math.abs(base-a)<=1&&Math.abs(height-b)<=1;
  return cut(long,wide)?piece.dimensions:cut(wide,long)?[wide,long,thick]:listedMeasures(piece);
}
const normalName=(name:string)=>name.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('es');
/** `pending`: no order assignment yet, but the row is included in the order and still under review (F-DESP-B). */
/** `place` (0.8.55): the height of its shelves and the distance of its dividers from the left (lib/placement). */
export type ListRow={piece:PieceRow;reference?:OrderReference;also:string[];pending?:boolean;place?:RowPlace};
/** `pending`: piece ids included in the order whose rows are still under review. */
/** `textures` (0.8.40): the real texture images by material id; a face without its image prints its flat color. */
/** `hardware` (0.8.44, FUN-07): lo elegido por pieza y las fichas para el bloque «Herrajes»; sin él, los herrajes salen por el nombre. */
export type A4Options={pending?:readonly string[];textures?:TextureImages;hardware?:A4HardwareSource};
/** «b», «c»… after page «{n}a»; past «z», «z1», «z2»… */
const pageLetter=(i:number)=>i<25?String.fromCharCode(98+i):`z${i-24}`;
/** One printed page: `label` is «3» for a single-page furniture, «3a», «3b»… when it has a hoja 2. */
/** `fit`: on page «{n}a» of a furniture whose list went on to hoja 2, why and what would keep it on one sheet (advice, never a block). */
/** `notices`: cotas that found no free position and print where they obstruct least, and notes printed without arrow (advice, never a block). */
/** `lead`: what went on to hoja 2 (the list, its last rows or the hardware); without it, «El listado sigue en la hoja 2.». */
export type A4FitAdvice={detail:string;action:string;lead?:string};
export type A4Page={furnitureId:string;name:string;label:string;fit?:A4FitAdvice;notices?:string[]};
export const PENDING_TEXT='pendiente en Maderera';
const PENDING_LEGEND={full:'Pendiente en Maderera: la fila sigue en revisión en Maderera; se imprime sin placa ni cantos.',compact:'Pendiente en Maderera: sin placa ni cantos hasta revisarla.'};
/**
 * Rows of the printed list, always grouped since 0.8.29 (lib/pieceGroups sheetGroups): pieces that print the same name,
 * are physically equal (measures ±0,5 mm, material and painted faces, grain, shape) and carry the same order assignment
 * (board, edges per side, cut, grain, lot) or the same pending state share one row, across definitions. The row prints
 * the code of its first piece and the drawing labels it once with that code and «×N» (SceneOptions.groups).
 * Pieces that already share an ID («Agrupar componentes iguales») must carry the same assignment: otherwise it throws.
 */
function printedRows(f:Furniture,references?:OrderReferences,pending?:readonly string[]):ListRow[]{
  const codes=new Map(f.pieces.map(p=>[p.id,p.code])),waiting=new Set(pending||[]);
  const units=groupedPieces(f),order=new Map<Piece[],{reference?:OrderReference;pending:boolean}>();
  for(const unit of units){
    const ids=unit.map(p=>p.id),code=unit[0].code,assigned=references?ids.map(id=>orderReference(references[id])):[];
    // A unit with a member still under review prints as pending: its order data is not final for any of them.
    if(ids.some((id,i)=>waiting.has(id)&&!assigned[i])){order.set(unit,{pending:true});continue;}
    const keys=assigned.map(referenceKey),other=keys.findIndex(key=>key!==keys[0]);
    if(other>0){
      const a=codes.get(ids[0])||code,b=codes.get(ids[other])||ids[other];
      throw new A4FitError(undefined,{furniture:f.name,furnitureId:f.id,kind:'order',reason:a===b?`${a}: las piezas agrupadas tienen placa o cantos distintos en Maderera.`:`${a} y ${b} comparten el código ${code} pero tienen placa o cantos distintos en Maderera.`});
    }
    order.set(unit,{reference:assigned[0],pending:!assigned[0]&&ids.some(id=>waiting.has(id))});
  }
  const key=(unit:Piece[])=>{const o=order.get(unit)!;return JSON.stringify([o.pending,referenceKey(o.reference),o.reference?.grain??null,o.reference?.lot??null]);};
  return sheetGroups(f,key,units).map(group=>{
    const members=group.flat(),o=order.get(group[0])!;
    // SAL-09: a grouped row («Agrupar componentes iguales») whose pieces have other names prints all of them: «Techo / Piso».
    const names=[...new Map(members.map(p=>[normalName(p.name),printedName(p.name)])).values()].filter(Boolean);
    return {piece:{...members[0],name:names.length>1?names.join(' / '):members[0].name,quantity:members.length,memberIds:members.map(p=>p.id)},reference:o.reference,also:[] as string[],pending:o.pending};
  });
}
/** «Agrupar por medidas en el listado A4»: rows with equal measures, material, order assignment and name fold too («también …»). */
function foldRows(rows:ListRow[]):ListRow[]{
  const folded=new Map<string,ListRow>();
  for(const row of rows){
    const {piece}=row,material=piece.metadata?.material;
    const key=JSON.stringify([listedMeasures(piece).map(d=>Math.round(d*10)/10),material?material.id||material.name:null,referenceKey(row.reference),!!row.pending,normalName(piece.name)]);
    const match=folded.get(key);
    if(!match){folded.set(key,{...row,piece:{...piece,memberIds:[...piece.memberIds]}});continue;}
    match.piece.quantity+=piece.quantity;match.piece.memberIds.push(...piece.memberIds);
    if(piece.code!==match.piece.code&&!match.also.includes(piece.code))match.also.push(piece.code);
  }
  return [...folded.values()];
}
/** Rows of the printed list (printedRows); with `foldTable` also folded by measures (codes stay in the drawing). */
export function listRows(f:Furniture,references?:OrderReferences,fold=!!f.presentation?.guide?.foldTable,pending?:readonly string[]):ListRow[]{
  const rows=printedRows(f,references,pending);
  return fold?foldRows(rows):rows;
}
/**
 * What the drawing and the legend need from the printed list: its rows as piece ids (the scene labels each once, «×N»),
 * the code each piece prints with and whether a row joins pieces. An order that does not validate falls back to the
 * list without order, as the viewer does while the sheet is blocked.
 */
export function printedGroups(f:Furniture,references?:OrderReferences,pending?:readonly string[]){
  let rows:ListRow[];try{rows=printedRows(f,references,pending);}catch{rows=printedRows(f,undefined,pending);}
  const groups=rows.map(r=>r.piece.memberIds);
  return {groups,codes:sheetCodeMap(f,groups),merged:groups.some(g=>g.length>1)};
}
/** One spreadsheet cell: no tabs or line breaks, and text that a spreadsheet would evaluate as a formula is quoted. */
export function tsvCell(value:string){const flat=value.replace(/[\t\r\n]+/g,' ').trim();return /^[=+\-@]/.test(flat)?`'${flat}`:flat;}
/**
 * Tab separated list for a spreadsheet or a message: the same rows, quantities and order validation as the printed list
 * (the other codes of a grouped or folded row go in «También»), decimal comma. Throws the A4FitError of listRows.
 */
export function exportTableTsv(project:Project,references?:OrderReferences,pending?:readonly string[]):{text:string;rows:number;furniture:number}{
  const withOrder=!!references,codes=new Map(project.furniture.flatMap(f=>f.pieces.map(p=>[p.id,p.code] as const)));
  // Every other code of the row (grouped or folded), so the spreadsheet still finds each label of the TXT.
  const others=(piece:PieceRow)=>[...new Set(piece.memberIds.map(id=>codes.get(id)||id))].filter(code=>code!==piece.code);
  const listed=project.furniture.map(f=>({f,rows:listRows(f,references,undefined,pending).map(row=>({...row,also:others(row.piece)}))})),folded=listed.some(({rows})=>rows.some(r=>r.also.length));
  const lines=[['Mueble','Código','Nombre','Largo','Ancho','Esp.','Cant.',...(folded?['También']:[]),...(withOrder?['Placa','Cantos']:[])].join('\t')];
  for(const {f,rows} of listed)for(const {piece,reference,also,pending:waiting} of rows){
    lines.push([tsvCell(f.name),tsvCell(piece.code),tsvCell(piece.name),...rowMeasures(piece,reference).map(plainMm),String(piece.quantity),
      ...(folded?[tsvCell(also.join(', '))]:[]),...(withOrder?[tsvCell(reference?reference.board||reference.text:''),waiting?PENDING_TEXT:edgeCode(reference)]:[])].join('\t'));
  }
  return {text:lines.join('\r\n')+'\r\n',rows:lines.length-1,furniture:project.furniture.length};
}
/** How many printed pieces carry an order assignment and, given `pending`, how many are still under review without one. */
export function referenceCoverage(project:Project,references?:OrderReferences):{covered:number;total:number};
export function referenceCoverage(project:Project,references:OrderReferences|undefined,pending:readonly string[]):{covered:number;pending:number;total:number};
export function referenceCoverage(project:Project,references?:OrderReferences,pending?:readonly string[]){
  const ids=project.furniture.flatMap(f=>f.pieces.map(p=>p.id)),waiting=new Set(pending||[]);
  const covered=references?ids.filter(id=>orderReference(references[id])).length:0;
  if(!pending)return {covered,total:ids.length};
  return {covered,pending:ids.filter(id=>waiting.has(id)&&!orderReference(references?.[id])).length,total:ids.length};
}
/** 0.8.49: how many sides of the printed pieces show «?» (edge painted but not linked, or not readable). */
export function edgesToReview(project:Project,references?:OrderReferences):number{
  return project.furniture.flatMap(f=>f.pieces).reduce((total,p)=>{const reference=orderReference(references?.[p.id]);return total+(hasEdgeMap(reference)?reference.edgeMap.filter((_role,side)=>sideUnknown(reference,side)).length:0);},0);
}
/** Workshop-friendly download name: '<obra>-<mueble si es uno solo>-A4-AAAA-MM-DD.pdf'. */
export function previewFileName(project:Pick<Project,'name'|'furniture'>,date=new Date()):string{
  const clean=(value:string)=>value.normalize('NFC').replace(/[/\\:*?"<>|\u0000-\u001f]+/g,' ').trim().replace(/\s+/g,'-').replace(/-+/g,'-').replace(/^[-.]+|[-.]+$/g,'');
  const day=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const parts=[clean(project.name||''),project.furniture.length===1?clean(project.furniture[0].name||''):''].filter(Boolean);
  const base=Array.from(parts.join('-')||'PlanosSanto').slice(0,80).join('').replace(/[-.]+$/,'')||'PlanosSanto';
  return `${base}-A4-${day}.pdf`;
}
export function linesFor(text:string,width:number,font:MetricFont,size:number):string[]{
  ensureGlyphs(font,text);
  const result:string[]=[];
  for(const paragraph of text.split('\n')){
    let current='';
    for(const word of paragraph.split(/\s+/).filter(Boolean)){
      if(font.widthOfTextAtSize((current+' '+word).trim(),size)<=width){current=(current+' '+word).trim();continue;}
      if(current){result.push(current);current='';}
      for(const char of word){if(current&&font.widthOfTextAtSize(current+char,size)>width){result.push(current);current='';}current+=char;}
    }
    result.push(current);
  }
  return result;
}
export function text(page:PDFPage,value:string,x:number,top:number,size:number,font:PDFFont,color=INK){
  ensureGlyphs(font,value);page.drawText(value.replace(/[\t\r\n]/g,' '),{x,y:PAGE_H-top-size,size,font,color});
}
export function line(page:PDFPage,x1:number,y1:number,x2:number,y2:number,color=BLUE,width=0.7,dashArray?:number[]){
  page.drawLine({start:{x:x1,y:PAGE_H-y1},end:{x:x2,y:PAGE_H-y2},color,thickness:width,...(dashArray?{dashArray}:{})});
}
/** Match the SVG viewer's CSS colors, including modern space-separated hsl/rgb. */
export function pdfFaceColor(fill:string){
  const css=fill.replace(/^(rgb|hsl)\(([^)]+)\)$/i,(_match,kind:string,channels:string)=>`${kind}(${channels.trim().replace(/\s*,\s*|\s+/g,',')})`);
  const color=new Color().setStyle(css).convertLinearToSRGB();
  return rgb(color.r,color.g,color.b);
}
type DiagramBox={x:number;top:number;width:number;height:number};
/** More tiles than this means a texture far smaller than the face: its flat (average) color reads the same. */
export const MAX_TEXTURE_TILES=400;
/**
 * 0.8.40: the texture image clipped to the face, tiled over the texture units the face covers, then the same shading
 * the flat fill carries. `toPdf` maps scene space to PDF space ([s,0,0,-s,x,y]). False when it cannot be drawn.
 */
function texturedFace(page:PDFPage,face:Face,image:{name:PDFName},points:number[][],toPdf:[number,number,number,number,number,number]):boolean{
  const texture=face.texture!,[a,b,c,d,e,f]=texture.matrix,det=a*d-b*c;
  if(!(Math.abs(det)>1e-9))return false;
  const uv=points.map(([x,y])=>[(d*(x-e)-c*(y-f))/det,(a*(y-f)-b*(x-e))/det]);
  const u0=Math.floor(Math.min(...uv.map(p=>p[0]))),u1=Math.ceil(Math.max(...uv.map(p=>p[0]))),v0=Math.floor(Math.min(...uv.map(p=>p[1]))),v1=Math.ceil(Math.max(...uv.map(p=>p[1])));
  if(![u0,u1,v0,v1].every(Number.isFinite)||(u1-u0)*(v1-v0)>MAX_TEXTURE_TILES)return false;
  const [s,,,t,x0,y0]=toPdf,pdf=(x:number,y:number)=>[x0+s*x,y0+t*y];
  const outline=points.map(([x,y],i)=>{const [px,py]=pdf(x,y);return i?lineTo(px,py):moveTo(px,py);});
  const tiles=[];
  for(let u=u0;u<u1;u++)for(let v=v0;v<v1;v++)tiles.push(pushGraphicsState(),concatTransformationMatrix(1,0,0,1,u,v),drawObject(image.name),popGraphicsState());
  // The PDF image space is the unit square with the image's top row at y=1: exactly one texture tile with v up.
  page.pushOperators(pushGraphicsState(),...outline,closePath(),clip(),endPath(),concatTransformationMatrix(s*a,t*b,s*c,t*d,s*e+x0,t*f+y0),...tiles,popGraphicsState());
  return true;
}
function diagram(page:PDFPage,f:Furniture,fonts:Fonts,view:View,scene:ReturnType<typeof makeScene>,box:DiagramBox,images:ReadonlyMap<string,PDFImage>=new Map()){
  const SCALE=box.width/scene.width;
  const diagramX=box.x,diagramTop=box.top;
  const x=(n:number)=>diagramX+n*SCALE,y=(n:number)=>diagramTop+n*SCALE,names=new Map<PDFImage,PDFName>();
  const segment=(a:{x:number;y:number},b:{x:number;y:number},width=0.8,color=BLUE,dash?:number[])=>line(page,x(a.x),y(a.y),x(b.x),y(b.y),color,width*SCALE,dash);
  for(const face of scene.faces){
    const points=face.points.split(' ').map(pair=>pair.split(',').map(Number));
    // PDF-lib's SVG path adapter flips the SVG y axis, preserving the editor coordinates.
    const path=points.map((p,i)=>`${i?'L':'M'}${p[0]},${p[1]}`).join(' ')+' Z';
    const color=pdfFaceColor(face.fill),image=face.texture&&images.get(face.texture.id);
    let name=image&&names.get(image);
    if(image&&!name){name=page.node.newXObject('Image',image.ref);names.set(image,name);}
    if(name&&texturedFace(page,face,{name},points,[SCALE,0,0,-SCALE,diagramX,PAGE_H-diagramTop])){
      // The shading over the image, and the flat color's thin border that hides seams between triangles.
      page.drawSvgPath(path,{x:diagramX,y:PAGE_H-diagramTop,scale:SCALE,color:rgb(0,0,0),opacity:face.texture!.shade,borderColor:color,borderWidth:0.4});
    }else page.drawSvgPath(path,{x:diagramX,y:PAGE_H-diagramTop,scale:SCALE,color,borderColor:color,borderWidth:0.4});
    for(const outline of face.outline){
      const n=outline.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!.map(Number);
      segment({x:n[0],y:n[1]},{x:n[2],y:n[3]},0.8,rgb(0.46,0.43,0.36));
    }
  }
  for(const dimension of scene.dimensions){
    for(const s of dimension.segments)segment(s.a,s.b,s.kind==='extension'?0.7:1,s.kind==='extension'?rgb(139/255,148/255,160/255):rgb(75/255,85/255,99/255));
  }
  // 0.8.54: every line of notes and codes first, then every circle and box, so no line crosses a number or a code.
  for(const note of scene.notes){
    const start={x:note.rect.x+12,y:note.rect.y+12},end=note.target;
    segment(start,end,1.8);
    const angle=Math.atan2(end.y-start.y,end.x-start.x);
    for(const a of [-0.43,0.43])segment(end,{x:end.x-9*Math.cos(angle+a),y:end.y-9*Math.sin(angle+a)},1.8);
  }
  for(const label of scene.labels)segment(label.anchor,labelEnd(label,label.anchor),1,BLUE,label.hidden?[2.4,1.8]:undefined);
  // The point of the piece, as on screen: with the code outside the drawing it says where the line ends (0.8.55).
  for(const label of scene.labels)if(!label.hidden)page.drawCircle({x:x(label.anchor.x),y:PAGE_H-y(label.anchor.y),size:2*SCALE,color:BLUE});
  for(const note of scene.notes){
    const start={x:note.rect.x+12,y:note.rect.y+12};
    page.drawCircle({x:x(start.x),y:PAGE_H-y(start.y),size:12*SCALE,color:WHITE,borderColor:BLUE,borderWidth:1.5*SCALE});
    const value=String(note.number),size=13*SCALE;
    text(page,value,x(start.x)-fonts.regular.widthOfTextAtSize(value,size)/2,y(start.y-8),size,fonts.regular,BLUE);
  }
  for(const label of scene.labels){
    const caption=label.quantity&&label.quantity>1?`${label.code} ×${label.quantity}`:label.code;
    page.drawRectangle({x:x(label.x),y:PAGE_H-y(label.y+24),width:label.w*SCALE,height:24*SCALE,color:WHITE,borderColor:INK,borderWidth:0.9});
    const size=13*SCALE;
    text(page,caption,x(label.x+label.w/2)-fonts.regular.widthOfTextAtSize(caption,size)/2,y(label.y+4),size,fonts.regular,INK);
  }
  // Paint every leader before dimension masks so strokes cannot obscure measured values.
  for(const dimension of scene.dimensions){
    const label=dimension.label,angle=-label.angle*Math.PI/180,size=DIMENSION_FONT_SIZE*SCALE;
    ensureGlyphs(fonts.mono,dimension.text);
    page.pushOperators(pushGraphicsState(),concatTransformationMatrix(Math.cos(angle),Math.sin(angle),-Math.sin(angle),Math.cos(angle),x(label.center.x),PAGE_H-y(label.center.y)));
    page.drawRectangle({x:-label.width*SCALE/2,y:-label.height*SCALE/2,width:label.width*SCALE,height:label.height*SCALE,color:WHITE});
    page.drawText(dimension.text,{x:-fonts.mono.widthOfTextAtSize(dimension.text,size)/2,y:-4.5*SCALE,size,font:fonts.mono,color:rgb(54/255,62/255,77/255)});
    page.pushOperators(popGraphicsState());
  }
  const caption=sheetCaption(f,view,scene.dimensions,scene.labels);
  // The footer goes in the strip the sheet scene keeps free at its bottom (40 units, no piece, ID, note or placed cota):
  // it never covers a measured edge and leaves the whole box to the drawing.
  const captions=caption?linesFor(caption,box.width-4*MM,fonts.regular,CAPTION_FONT):[];
  captions.forEach((value,index)=>text(page,value,box.x+2*MM,box.top+box.height-1.5*MM-(captions.length-index)*CAPTION_LEADING,CAPTION_FONT,fonts.regular,GRAY));
}

type EdgeDetail={code:string;codeWidth:number;top:number;lines:string[]};
/** `cells`: Largo, Ancho, Esp. and Cant. as printed, each with the size that fits its column (none: not even at CELL_MIN_FONT). */
/** `place`: the line «Altura…» or «Desde la izquierda…» under the name, across the measure columns (0.8.55). */
type TableRow={place?:{top:number;lines:string[]};piece:PieceRow;lines:string[];extra:string[];reference?:OrderReference;detail?:EdgeDetail;height:number;pending:number;cells:{text:string;size?:number}[]};
/**
 * Page geometry in mm (0.8.29): a low header strip down to `headerRule`, the title bands from `bandTop`, views and list
 * from `contentTop` down to `contentBottom`, 8 mm side margins and the footer under `footerRule`. The list column
 * (`tableX`, `tableWidth`) keeps «Notas del armador» under the rows, at least `notesMin` high.
 */
/** SAL-08 (0.8.44): before anything moves to hoja 2, «Notas del armador» shrinks from `notesMin` down to `notesCompact`. */
const L=A4_LAYOUT,MARGIN=L.margin*MM,CONTENT_TOP=L.contentTop*MM,CONTENT_BOTTOM=L.contentBottom*MM,TABLE_X=L.tableX*MM,TABLE_W=L.tableWidth*MM,ROWS_TOP=L.rowsTop*MM;
/** Columns of the page-1 list, from its left edge (mm): ID, Nombre, Largo, Ancho, Esp., Cant. */
const TABLE_COLS=[0,10.5,45,57,69,79] as const;
/** Room of page-1 column `i` with 1,5 mm of padding. */
const tableRoom=(i:number)=>((TABLE_COLS[i+1]??L.tableWidth)-TABLE_COLS[i]-1.5)*MM;
/** Scene units per point: the text of IDs and cotas (13 units) prints at the same 9,9 pt whatever the box. */
const SCENE_UNIT=86*MM/320;
const LEGEND_LIMIT=L.legendLimit*MM, LEGEND_FONT=7, LEGEND_LEADING=8.5, LEGEND_TITLE=10, CAPTION_FONT=7, CAPTION_LEADING=8;
const TABLE_FONT=8, TABLE_LEADING=10, REF_FONT=7, REF_LEADING=8.5, CODE_FONT=7, NAME_W=(TABLE_COLS[2]-TABLE_COLS[1]-2)*MM, GLYPH_W=10*MM, GLYPH_H=4.5*MM, DETAIL_W=(TABLE_COLS[5]-TABLE_COLS[1]-2)*MM;
/** SAL-01: a measure or quantity wider than its column shrinks down to this size; only below it the list moves to hoja 2 (never a block). */
const CELL_MIN_FONT=6.5;
/** The largest size, from TABLE_FONT down to CELL_MIN_FONT in 0,5 pt steps, at which `value` fits `room`; undefined when none does. */
function cellFont(font:MetricFont,value:string,room:number){
  for(let size=TABLE_FONT;size>=CELL_MIN_FONT;size-=0.5)if(font.widthOfTextAtSize(value,size)<=room)return size;
  return undefined;
}
/** Room of the page-1 rows over «Notas del armador» of `notes` mm. */
const roomFor=(notes:number)=>(L.contentBottom-notes-L.notesGap-L.rowsTop)*MM;
/** SAL-08: the rows (and the «Herrajes» block) use the room down to the compact notes before anything moves to hoja 2. */
const TABLE_LIMIT=roomFor(L.notesCompact);
/** SAL-08: only the last rows move to hoja 2 when at most this share of the rows does not fit; otherwise the whole list moves, grouped by board. */
const SPLIT_SHARE=1/3;
/**
 * Name (and «también …», then «pendiente en Maderera» for a row still under review) inside the Nombre cell; with an order row, the edge glyph at the cell's right and,
 * below, one line «1·1·0·2  SKU / 18 mm» that spans the measure columns (they hold a single value); « · corte 720 × 560» goes after
 * it only when the cut is not the Largo × Ancho of the row (0.8.60).
 */
function tableRows(rows:ListRow[],fonts:Metrics):TableRow[]{
  return rows.map(({piece,reference,also,pending:waiting,place})=>{
    const glyph=hasEdgeMap(reference),width=glyph?NAME_W-GLYPH_W:NAME_W,measures=rowMeasures(piece,reference);
    const lines=linesFor(piece.name,width,fonts.regular,TABLE_FONT);
    const legacy=reference&&!glyph?linesFor(reference.text,width,fonts.regular,REF_FONT):[];
    const pending=waiting?linesFor(PENDING_TEXT,width,fonts.regular,REF_FONT):[];
    const extra=[...(also.length?linesFor(`también ${also.join(', ')}`,width,fonts.regular,REF_FONT):[]),...legacy,...pending];
    const nameBlock=lines.length*TABLE_LEADING+extra.length*REF_LEADING;
    let detail:EdgeDetail|undefined;
    if(glyph){
      const code=edgeCode(reference);ensureGlyphs(fonts.mono,code);
      const codeWidth=fonts.mono.widthOfTextAtSize(code,CODE_FONT)+1.5*MM;
      detail={code,codeWidth,top:Math.max(nameBlock,GLYPH_H+1),lines:linesFor(boardLine(reference,measures),DETAIL_W-codeWidth,fonts.regular,REF_FONT)};
    }
    const written=detail?detail.top+detail.lines.length*REF_LEADING:nameBlock;
    const placed=place?{top:written,lines:placeTexts(place).flatMap(value=>linesFor(value,DETAIL_W,fonts.regular,REF_FONT))}:undefined;
    const content=written+(placed?placed.lines.length*REF_LEADING:0);
    const cells=[...measures.map(plainMm),String(piece.quantity)].map((value,i)=>({text:value,size:cellFont(fonts.regular,value,tableRoom(i+2))}));
    return {piece,lines,extra,reference,detail,place:placed,height:Math.max(5.6*MM,content+6),pending:pending.length,cells};
  });
}
const placeTexts=(place:RowPlace)=>[place.height&&`Altura ${place.height}`,place.left&&`Desde la izquierda ${place.left}`].filter((value):value is string=>!!value);
/** Own edge glyph: the order's base × height rectangle; thick solid = 1, dashed = 2, hairline = no edge, amber dots = «?» (0.8.49). */
function edgeGlyph(page:PDFPage,reference:OrderReference&{edgeMap:number[]},right:number,top:number){
  const maxW=8*MM,limit=maxW/GLYPH_H,base=reference.base,height=reference.height;
  const ratio=typeof base==='number'&&typeof height==='number'&&base>0&&height>0?base/height:limit;
  const w=Math.max(1.5*MM,ratio>=limit?maxW:GLYPH_H*ratio),h=Math.max(1.5*MM,ratio>=limit?maxW/ratio:GLYPH_H);
  const cx=right-GLYPH_W/2,x0=cx-w/2,y0=top+(GLYPH_H-h)/2;
  page.drawRectangle({x:x0,y:PAGE_H-y0-h,width:w,height:h,color:WHITE});
  const sides:[number,number,number,number][]=[[x0,y0,x0+w,y0],[x0,y0+h,x0+w,y0+h],[x0,y0,x0,y0+h],[x0+w,y0,x0+w,y0+h]];
  sides.forEach(([x1,y1,x2,y2],i)=>{const role=reference.edgeMap[i];
    if(sideUnknown(reference,i)){page.drawLine({start:{x:x1,y:PAGE_H-y1},end:{x:x2,y:PAGE_H-y2},color:AMBER,thickness:1.4,dashArray:[1.2,1.2]});return;}
    page.drawLine({start:{x:x1,y:PAGE_H-y1},end:{x:x2,y:PAGE_H-y2},color:role?INK:GRAY,thickness:role===1?1.6:role===2?1.1:0.5,...(role===2?{dashArray:[1.6,1.1]}:{})});});
}
/** Full legend of the edge code and a compact one with the same SKUs, used only when the full one does not fit. */
function edgeLegend(rows:TableRow[]):{full:string;compact:string}|undefined{
  const structured=rows.map(r=>r.reference).filter(hasEdgeMap);
  if(!structured.length)return undefined;
  const review=structured.some(hasReview),zero=review?`0 = sin canto · ${EDGE_REVIEW_MARK} = canto sin vincular o sin leer, revisar`:'0 = sin canto',zeroCompact=review?`0 = sin canto · ${EDGE_REVIEW_MARK} = revisar`:'0 = sin canto';
  // 0.8.50: how to read it on the bench, without the words of the supplier file.
  const dashed=structured.some(r=>r.edgeMap.includes(2)),order=`Lados: arriba, abajo, izquierda, derecha. Línea gruesa: ${dashed?'canto 1; de trazos: canto 2':'lado con canto'}.`;
  const skus=(group:typeof structured,role:1|2)=>[...new Set(group.filter(r=>r.edgeMap.includes(role)).map(r=>(role===1?r.principal:r.secondary)||'sin asignar'))];
  // Codes belong to each supplier board. Different boards can legitimately use code 1 for different SKUs;
  // keep that mapping explicit instead of printing a global «1 = ABS / PVC» with no board association.
  if(skus(structured,1).length>1||skus(structured,2).length>1){
    const groups=new Map<string,typeof structured>();
    for(const reference of structured){const board=reference.board||'Placa sin identificación';groups.set(board,[...(groups.get(board)||[]),reference]);}
    // A board without edges has nothing to explain (it printed «FON-3 / 3 mm: » and nothing else).
    const assignments=[...groups].flatMap(([board,group])=>{const used=([1,2] as const).flatMap(role=>{const values=skus(group,role);return values.length?[`${role} = ${values.join(' / ')}`]:[];});return used.length?[`${board}: ${used.join(', ')}`]:[];}).join(' · ');
    return {full:`Cantos por placa: ${assignments} · ${zero}. ${order}`,
      compact:`Cantos (arriba·abajo·izq·der) por placa: ${assignments} · ${zeroCompact}.`};
  }
  const principal=skus(structured,1).join(' / '),secondary=skus(structured,2).join(' / ');
  return {full:`Cantos: ${[principal&&`1 = ${principal}`,secondary&&`2 = ${secondary}`,zero].filter(Boolean).join(' · ')}.${principal||secondary?` ${order}`:''}`,
    compact:`Cantos (arriba·abajo·izq·der): ${[principal&&`1 = ${principal}`,secondary&&`2 = ${secondary}`,zeroCompact].filter(Boolean).join(' · ')}.`};
}
/**
 * Numbers and one lever, for a list that does not fit on page 1. Since 0.8.16 it is advice: the list continues on hoja 2.
 * 0.8.50: each lever is tried on the list first and only one that is enough by itself is named; `extra` is the room
 * the «Herrajes» block needs under the rows.
 */
function tableDiagnosis(f:Furniture,list:ListRow[],fonts:Metrics,used:number,extra:number,references?:OrderReferences,pending?:readonly string[]){
  const need=used>TABLE_LIMIT?used:used+extra,over=Math.max(1,Math.ceil((need-TABLE_LIMIT)/(used/list.length)));
  const detail=`Necesita ${Math.round(need/MM)} mm de ${Math.round(TABLE_LIMIT/MM)} mm: ${over===1?'sobra 1 fila':`sobran unas ${over} filas`}.`;
  const fold=!!f.presentation?.guide?.foldTable,fits=(rows:ListRow[])=>tableRows(rows,fonts).reduce((h,r)=>h+r.height,0)+extra<=TABLE_LIMIT;
  const enough=(variant:Furniture,folded:boolean,printed=true)=>{try{return fits(listRows(variant,printed?references:undefined,folded,printed?pending:undefined));}catch{return false;}};
  let action='Separá el mueble en dos grupos de SketchUp para imprimir cada uno en su hoja.';
  if(!f.groupIdentical&&enough({...f,groupIdentical:true},fold))action='Activá Agrupar componentes iguales en este mueble.';
  else if(!fold&&enough(f,true))action='Activá «Agrupar por medidas en el listado A4» en Vistas de la guía A4.';
  else{
    // What each long name saves when it takes one line, longest first, until the list fits.
    const short=tableRows(list.map(row=>({...row,piece:{...row.piece,name:'–'}})),fonts);
    const long=tableRows(list,fonts).flatMap((r,i)=>r.lines.length>1?[{code:r.piece.code,lines:r.lines.length,saved:r.height-short[i].height}]:[]).sort((a,b)=>b.lines-a.lines);
    let height=used+extra;const count=long.findIndex(r=>(height-=r.saved)<=TABLE_LIMIT)+1;
    if(count)action=`Acortá los nombres más largos: ${long.slice(0,Math.min(3,count)).map(r=>r.code).join(', ')}${count>3?` y ${count-3} más`:''}.`;
    else if(references&&enough(f,fold,false))action='Desactivá «Imprimir placa y cantos» en Opciones de guardado.';
  }
  return {detail,action};
}

const DETAIL_X=MARGIN,SHEET2_W=281*MM,DETAIL_HEAD=L.contentTop*MM,DETAIL_TOP=(L.contentTop+5.5)*MM,DETAIL_BOTTOM=CONTENT_BOTTOM,DETAIL_PAGES=20;
/**
 * Columns of hoja 2 (mm), only the ones that have something to say (0.8.55): Cantos with the Maderera data on, Corte when
 * some cut is not the Largo × Ancho of its row (0.8.60),
 * Altura and Desde la izq. when some piece has them. Nombre takes the rest.
 */
type DetailKey='code'|'name'|'largo'|'ancho'|'esp'|'cant'|'height'|'left'|'cut'|'edges';
type DetailColumns={key:DetailKey;title:string;x:number;w:number}[];
function detailColumns(ordered:boolean,placed:boolean,cuts:boolean):DetailColumns{
  const tight=ordered&&placed,measure=tight?16:18,small=tight?13:14;
  const columns:[DetailKey,string,number][]=[['code','Cód.',14],['name','Nombre',0],['largo','Largo',measure],['ancho','Ancho',measure],['esp','Esp.',small],['cant','Cant.',14],
    ...(placed?[['height','Altura',tight?34:54],['left','Desde la izq.',tight?24:36]] as [DetailKey,string,number][]:[]),...(ordered&&cuts?[['cut','Corte',tight?30:36]] as [DetailKey,string,number][]:[]),...(ordered?[['edges','Cantos',tight?44:71]] as [DetailKey,string,number][]:[])];
  const name=281-columns.reduce((n,c)=>n+c[2],0);let x=0;
  return columns.map(([key,title,w])=>{const width=w||name,column={key,title,x:DETAIL_X+x*MM,w:width*MM};x+=width;return column;});
}
type DetailRow={kind:'row';piece:PieceRow;reference?:OrderReference;pending?:boolean;lines:string[];extra:string[];cut:string;code:string;place:{height:string[];left:string[]};height:number};
/** `hardware`: one line of the «Herrajes» block when it goes on to hoja 2 (FUN-07). */
type DetailItem=DetailRow|{kind:'group';lines:string[];height:number}|{kind:'note';lines:string[];height:number}|{kind:'hardware';lines:string[];quantity:string;height:number};
/** What a hoja 2 holds: the whole list grouped by board (`full`), the last rows of page 1 in its order (`rows`), or only the hardware. */
type DetailMode='full'|'rows'|'hardware';
const DETAIL_TITLES:Record<DetailMode|'plain',string>={full:'DESPIECE COMPLETO · AGRUPADO POR PLACA',plain:'DESPIECE COMPLETO',rows:'LISTADO DE PIEZAS · CONTINUACIÓN',hardware:'HERRAJES DEL MUEBLE'};
/** Fila más baja de la hoja 2. 0.8.63: el dibujito de cantos va centrado en ella; antes pisaba la línea de abajo. */
const DETAIL_ROW=5.6*MM;
const piecesText=(n:number)=>`${n} ${n===1?'pieza':'piezas'}`;
/**
 * Hoja 2 groups: one per board (supplier lot, then board name), then rows still under review and rows left out of Maderera.
 * Without Maderera data (`ordered` false: option off, or not read) nothing says whether a piece has a board.
 */
function detailGroups(rows:ListRow[],ordered:boolean){
  // 0.8.50: dice por qué no hay placa. 0.8.63: sin la cantidad, que ya está en el encabezado.
  if(!ordered)return [{title:'Placa y cantos: no se imprimen',rows}];
  const groups=new Map<string,{title:string;rank:[number,number,string];rows:ListRow[]}>();
  for(const row of rows){
    const board=row.reference?row.reference.board||row.reference.text:undefined,key=board!==undefined?`placa:${board}`:row.pending?'pending':'none';
    let group=groups.get(key);
    if(!group){group={title:board!==undefined?`Placa: ${board}`:row.pending?'Pendiente en Maderera':'Fuera de Maderera, sin placa',rank:[board!==undefined?0:row.pending?1:2,Infinity,board||''],rows:[]};groups.set(key,group);}
    if(typeof row.reference?.lot==='number')group.rank[1]=Math.min(group.rank[1],row.reference.lot);
    group.rows.push(row);
  }
  // Infinity - Infinity is NaN (falsy): groups without lot fall through to the board name.
  return [...groups.values()].sort((a,b)=>a.rank[0]-b.rank[0]||a.rank[1]-b.rank[1]||a.rank[2].localeCompare(b.rank[2],'es'))
    .map(g=>({title:`${g.title} · ${piecesText(g.rows.reduce((n,r)=>n+r.piece.quantity,0))}`,rows:g.rows}));
}
/**
 * Full-width list of hoja 2, paginated without truncating: a group header opens each group and each continued page.
 * `mode` «rows» keeps the order of page 1 (SAL-08), under the board of each row when the sheet prints it (0.8.58); `hardware` lines go last, under their own header (FUN-07).
 */
function detailPages(rows:ListRow[],fonts:Metrics,mode:DetailMode,hardware:A4HardwareLine[],ordered:boolean,columns:DetailColumns,guide=''):DetailItem[][]{
  const header=(title:string):DetailItem=>{const lines=linesFor(title,SHEET2_W-4*MM,fonts.regular,TABLE_FONT);return {kind:'group',lines,height:Math.max(6*MM,lines.length*TABLE_LEADING+6)};};
  const wide=(key:DetailKey)=>(columns.find(c=>c.key===key)?.w??0)-2*MM,nameW=wide('name'),pages:DetailItem[][]=[];let page:DetailItem[]=[],top=0;
  // How Altura and Desde la izq. are taken: once, over the first rows.
  if(guide){const lines=linesFor(guide,SHEET2_W-4*MM,fonts.regular,REF_FONT),height=lines.length*REF_LEADING+4;page.push({kind:'note',lines,height});top=height;}
  // 0.8.58: the rows that go on here say their board too: only page 1 has it in the row.
  const groups=mode==='full'||ordered?detailGroups(rows,ordered):rows.length?[{title:`Sigue el listado · ${piecesText(rows.reduce((n,r)=>n+r.piece.quantity,0))}`,rows}]:[];
  const place=(item:DetailItem,title:string,first:boolean)=>{
    let lead=first||!page.length?header(title):undefined;
    if(page.length&&top+(lead?.height??0)+item.height>DETAIL_BOTTOM-DETAIL_TOP){pages.push(page);page=[];top=0;lead=header(title);}
    if(lead){page.push(lead);top+=lead.height;}
    page.push(item);top+=item.height;
  };
  for(const group of groups)group.rows.forEach(({piece,reference,also,pending,place:at},index)=>{
    const lines=linesFor(piece.name,nameW,fonts.regular,TABLE_FONT),extra=also.length?linesFor(`también ${also.join(', ')}`,nameW,fonts.regular,REF_FONT):[];
    const code=edgeCode(reference);ensureGlyphs(fonts.mono,code);
    const cut=cutText(reference)||'—';
    const cell=(value:string|undefined,key:DetailKey)=>value&&columns.some(c=>c.key===key)?linesFor(value,wide(key),fonts.regular,TABLE_FONT):[];
    const placed={height:cell(at?.height,'height'),left:cell(at?.left??at?.shelfLeft,'left')};
    const row:DetailRow={kind:'row',piece,reference,pending,lines,extra,cut,code,place:placed,height:Math.max(DETAIL_ROW,Math.max(lines.length*TABLE_LEADING+extra.length*REF_LEADING,placed.height.length*TABLE_LEADING,placed.left.length*TABLE_LEADING)+6)};
    place(row,index?`${group.title} (continúa)`:group.title,index===0);
  });
  hardware.forEach((line,index)=>{
    const lines=linesFor(line.name,nameW,fonts.regular,TABLE_FONT),quantity=hardwareQuantity(line);ensureGlyphs(fonts.regular,quantity);
    place({kind:'hardware',lines,quantity,height:Math.max(DETAIL_ROW,lines.length*TABLE_LEADING+6)},index?'Herrajes (continúa)':'Herrajes',index===0);
  });
  if(page.length)pages.push(page);
  return pages;
}
function drawDetail(page:PDFPage,items:DetailItem[],fonts:Fonts,columns:DetailColumns,mode:DetailMode|'plain'='full'){
  const right=DETAIL_X+SHEET2_W,pieces=items.some(item=>item.kind==='row'),at=(key:DetailKey)=>columns.find(c=>c.key===key);
  band(page,DETAIL_X,SHEET2_W,DETAIL_TITLES[pieces?mode:'hardware'],fonts);
  // A page with hardware only has no piece columns: its lines start under the band.
  if(pieces){
    page.drawRectangle({x:DETAIL_X,y:PAGE_H-DETAIL_TOP,width:SHEET2_W,height:DETAIL_TOP-DETAIL_HEAD,color:INK});
    for(const {title,x} of columns)text(page,title,x+MM,DETAIL_HEAD+1.6*MM,7.3,fonts.regular,WHITE);
  }
  let top=pieces?DETAIL_TOP:DETAIL_HEAD,stripe=0;
  /** A value wider than its column shrinks (SAL-01); hoja 2 is the last stop, so it prints even if it still does not fit. */
  const value=(key:DetailKey,s:string)=>{const c=at(key);if(!c)return;const size=cellFont(fonts.regular,s,c.w-1.5*MM)??CELL_MIN_FONT;text(page,s,c.x+MM,top+3+TABLE_FONT-size,size,fonts.regular);};
  const block=(key:DetailKey,lines:string[])=>{const c=at(key);if(c)lines.forEach((s,i)=>text(page,s,c.x+MM,top+3+i*TABLE_LEADING,TABLE_FONT,fonts.regular));};
  for(const item of items){
    if(item.kind==='note'){item.lines.forEach((s,i)=>text(page,s,DETAIL_X+2*MM,top+2+i*REF_LEADING,REF_FONT,fonts.regular,GRAY));top+=item.height;continue;}
    if(item.kind==='group'){
      page.drawRectangle({x:DETAIL_X,y:PAGE_H-top-item.height,width:SHEET2_W,height:item.height,color:BAND});line(page,DETAIL_X,top,right,top,RULE,0.45);
      item.lines.forEach((s,i)=>text(page,s,DETAIL_X+2*MM,top+3+i*TABLE_LEADING,TABLE_FONT,fonts.regular,BLUE));top+=item.height;stripe=0;continue;
    }
    if(stripe++%2===1)page.drawRectangle({x:DETAIL_X,y:PAGE_H-top-item.height,width:SHEET2_W,height:item.height,color:rgb(0.95,0.96,0.97)});
    line(page,DETAIL_X,top,right,top,RULE,0.45);
    if(item.kind==='hardware'){
      block('name',item.lines);value('cant',item.quantity);
      for(const edge of [DETAIL_X,right])line(page,edge,top,edge,top+item.height,RULE,0.45);
      top+=item.height;continue;
    }
    const {piece,reference,pending,lines,extra,cut,code,place,height}=item,edges=at('edges');
    text(page,piece.code,DETAIL_X+MM,top+3,TABLE_FONT,fonts.regular);
    block('name',lines);
    extra.forEach((s,i)=>text(page,s,at('name')!.x+MM,top+3+lines.length*TABLE_LEADING+i*REF_LEADING,REF_FONT,fonts.regular,GRAY));
    rowMeasures(piece,reference).map(plainMm).forEach((s,i)=>value((['largo','ancho','esp'] as const)[i],s));
    value('cant',String(piece.quantity));block('height',place.height);block('left',place.left);value('cut',cut);
    if(edges&&hasEdgeMap(reference)){edgeGlyph(page,reference,edges.x+MM+GLYPH_W,top+(DETAIL_ROW-GLYPH_H)/2);text(page,code,edges.x+GLYPH_W+3*MM,top+3,TABLE_FONT,fonts.mono);}
    else if(edges&&pending)text(page,PENDING_TEXT,edges.x+MM,top+3,REF_FONT,fonts.regular,AMBER);
    for(const edge of [...columns.map(c=>c.x),right])line(page,edge,top,edge,top+height,RULE,0.45);
    top+=height;
  }
  line(page,DETAIL_X,top,right,top,RULE,0.45);
}

type Fail=(reason:string,kind:A4FitKind,action?:string,detail?:string)=>never;
const failFor=(f:Furniture):Fail=>(reason,kind,action,detail)=>{throw new A4FitError(undefined,{furniture:f.name,furnitureId:f.id,reason,kind,action,detail});};
type SheetView={view:View;box:DiagramBox;width:number;height:number};
/**
 * The drawing boxes left above a legend of `legendHeight` points: one view across the left column or two side by
 * side. Scene units keep SCENE_UNIT, so a bigger box draws the furniture bigger with the same text size.
 */
function sheetViews(f:Furniture,legendHeight:number):SheetView[]{
  const legendTop=CONTENT_BOTTOM-legendHeight,bottom=legendTop-1.5*MM,gap=L.viewGap*MM,area=L.viewsRight*MM-MARGIN;
  const views=guideViews(f),boxWidth=views.length===1?area:(area-gap)/2,width=Math.round(boxWidth/SCENE_UNIT),unit=boxWidth/width;
  const height=Math.floor((bottom-CONTENT_TOP)/unit);
  return views.map((view,index)=>({view,width,height,box:{x:MARGIN+index*(boxWidth+gap),top:CONTENT_TOP,width:boxWidth,height:height*unit}}));
}
/** Legend of page 1 and the views above it. The PDF and the editor viewer both compose the sheet from here. */
function sheetFrame(f:Furniture,rows:TableRow[],entries:SheetLegend,fonts:Metrics,fail:Fail){
  const cantos=edgeLegend(rows),waiting=rows.some(r=>r.pending)?PENDING_LEGEND:undefined,order=[cantos,waiting].filter(o=>!!o);
  // 0.8.60: with nothing to say there is no title either, and the drawing takes the room.
  // Automatic notes only: «Notas del armador», under the list, is the blank space to write by hand.
  const split=(texts:string[])=>texts.flatMap(entry=>linesFor(entry,L.viewsRight*MM-MARGIN,fonts.regular,LEGEND_FONT)),own=split(entries.own);
  const legendFor=(order:string[]=[])=>{const lines=[...own,...split([...order,...entries.auto])];return {lines,height:lines.length?LEGEND_TITLE+lines.length*LEGEND_LEADING+2:0};};
  // The order legends (edges, pending rows) are not editable: their compact forms are tried before blaming the notes, and a failure caused by them says so.
  let legend=legendFor(order.map(o=>o.full));
  if(legend.height>LEGEND_LIMIT&&order.length)legend=legendFor(order.map(o=>o.compact));
  if(legend.height>LEGEND_LIMIT){
    const detail=`Necesita ${Math.round(legend.height/MM)} mm de ${Math.round(LEGEND_LIMIT/MM)} mm.`;
    if(order.length&&legendFor().height<=LEGEND_LIMIT){
      if(cantos&&!waiting)fail('Las notas y observaciones no dejan lugar a la leyenda de cantos debajo de las vistas.','legend','Acortá observaciones o notas para dejar una línea a la leyenda de cantos, o desactivá «Imprimir placa y cantos» en Opciones de guardado.',detail);
      fail(`Las notas y observaciones no dejan lugar a la leyenda ${cantos?'de cantos y de filas pendientes en Maderera':'de filas pendientes en Maderera'} debajo de las vistas.`,'legend','Acortá observaciones o notas para dejar lugar a la leyenda, o terminá de revisar las filas pendientes en Maderera.',detail);
    }
    fail('Las notas y observaciones no caben legiblemente debajo de las vistas.','legend',undefined,detail);
  }
  return {legendLines:legend.lines,legendOwn:own.length,legendTop:CONTENT_BOTTOM-legend.height,views:sheetViews(f,legend.height)};
}
const legendEntries=(f:Furniture,printed:ReturnType<typeof printedGroups>,extra:string[]=[]):SheetLegend=>{const {own,auto}=sheetLegend(f,{codes:printed.codes,merged:printed.merged});return {own,auto:[...extra,...auto]};};
/** The project is named after the SketchUp file: nothing in the window shortens it. */
export const PROJECT_NAME_ACTION='Acortá el nombre del archivo de SketchUp.';
/** Header texts of a page and the width each line may use. */
const HEADER_TEXT_X=37*MM,HEADER_TEXT_W=185*MM,HEADER_KIND='GUÍA DE ARMADO',HEADER_NAME=12,HEADER_SMALL=7.5;
const detailNotice=(f:Furniture,label:string,ordered:boolean)=>`El despiece completo de ${piecesText(f.pieces.length)} sigue en la hoja ${label}${ordered?', agrupado por placa':''}.`;
const DETAIL_NOTICE=8.5,DETAIL_NOTICE_LEADING=11;
/** SAL-08: the line under the page-1 rows that says what continues on hoja 2. */
const CONTINUE_FONT=8,CONTINUE_LEADING=10,continueHeight=(lines:string[])=>lines.length*CONTINUE_LEADING+2*MM;
/** FUN-07: «Herrajes» block under the list: a 5 mm title band, then one line per hardware with its quantity at the right. */
export const HARDWARE_TITLE='HERRAJES';
const HARDWARE_FONT=8,HARDWARE_LEADING=10.5,HARDWARE_HEAD=5*MM,HARDWARE_PAD=1.5*MM,HARDWARE_QTY=18*MM;
type HardwareBlock={lines:{name:string[];quantity:string}[];height:number};
/** The hardware of the sheet; a computation that fails leaves only what was added by hand, never a blocked PDF. */
function sheetHardware(f:Furniture,source?:A4HardwareSource):A4HardwareLine[]{
  try{return furnitureHardware(f,source);}
  catch{try{return furnitureHardware({...f,pieces:[]},source);}catch{return [];}}
}
function hardwareBlock(lines:A4HardwareLine[],fonts:Metrics):HardwareBlock|undefined{
  if(!lines.length)return undefined;
  const rows=lines.map(line=>{const quantity=hardwareQuantity(line);ensureGlyphs(fonts.regular,quantity);return {name:linesFor(line.name,TABLE_W-4*MM-HARDWARE_QTY,fonts.regular,HARDWARE_FONT),quantity};});
  return {lines:rows,height:HARDWARE_HEAD+2*HARDWARE_PAD+rows.reduce((n,r)=>n+r.name.length,0)*HARDWARE_LEADING};
}

/**
 * Where page 1 prints heights and positions (0.8.55): in the row of each piece; when that would push rows to another
 * sheet, all together in the notes under the drawing; and when they do not fit there either, not at all, with a notice.
 */
type Placing='rows'|'notes'|'none';
export const PLACES_NOTICE='Las alturas y posiciones no entraron en esta hoja sin pasar piezas a otra.';
type Reference=ReturnType<typeof placeReference>;
/** List column of page 1 and the pages of hoja 2, for one way of printing the heights. Nothing here depends on the drawing. */
function sheetList(f:Furniture,list:ListRow[],fonts:Metrics,placing:Placing,reference:Reference,hardwareLines:A4HardwareLine[],ordered:boolean,label:string,references?:OrderReferences,pending?:readonly string[]){
  const plain=list.map(row=>({...row,place:undefined})),rows=tableRows(placing==='rows'?list:plain,fonts),used=rows.reduce((h,r)=>h+r.height,0),plainUsed=placing==='rows'?tableRows(plain,fonts).reduce((h,r)=>h+r.height,0):used;
  const hardware=hardwareBlock(hardwareLines,fonts),hardwareNeed=hardware?hardware.height+L.notesGap*MM:0;
  const guide=placing==='rows'?[reference.height&&`Altura: ${reference.height}.`,reference.left&&`Desde la izquierda: ${reference.left}.`].filter(v=>!!v).join(' '):'';
  const guideLines=guide?linesFor(guide,TABLE_W-4*MM,fonts.regular,REF_FONT):[],guideHeight=guideLines.length?guideLines.length*REF_LEADING+1.5*MM:0,limit=TABLE_LIMIT-guideHeight;
  const columns=detailColumns(ordered,placing!=='none'&&list.some(r=>r.place),list.some(r=>ownCut(r.reference,rowMeasures(r.piece,r.reference)))),detailReference=columns.some(c=>c.key==='height')?[reference.height&&`Altura: ${reference.height}.`,reference.left&&`Desde la izq.: ${reference.left}.`].filter(v=>!!v).join(' '):'';
  const details=(part:ListRow[],mode:DetailMode,lines:A4HardwareLine[])=>detailPages(part,fonts,mode,lines,ordered,columns,part.some(r=>r.place)?detailReference:'');
  const firstLabel=label.replace(/b$/,'a'),line=(value:string)=>linesFor(value,TABLE_W-4*MM,fonts.regular,CONTINUE_FONT);
  let detailSheets:DetailItem[][]|undefined,detailMode:DetailMode='full',fit:A4FitAdvice|undefined,pageRows=rows,continuation:string[]|undefined,hardwareOnPage=!!hardware;
  // SAL-01: a measure that does not fit its page-1 column even at CELL_MIN_FONT sends the list to hoja 2 instead of blocking the PDF.
  const tight=rows.find(r=>r.cells.some(c=>c.size===undefined)),over=used+hardwareNeed>limit;
  const diagnosis=()=>tableDiagnosis(f,plain,fonts,plainUsed,hardwareNeed,references,pending);
  // SAL-08: rows and «Herrajes» first use the room down to the compact notes; then only the hardware moves; then only the
  // last rows (when they are few); only a list far longer than the page moves whole, grouped by board.
  if(!tight&&over){
    const hardwareNote=line(`Los herrajes siguen en la hoja ${label}.`);
    if(used+continueHeight(hardwareNote)<=limit){
      continuation=hardwareNote;hardwareOnPage=false;detailMode='hardware';detailSheets=details([],'hardware',hardwareLines);
      fit={lead:'Los herrajes siguen en la hoja 2.',detail:`El listado ocupa ${Math.round(used/MM)} mm y los herrajes necesitan ${Math.round(hardware!.height/MM)} mm más.`,action:diagnosis().action};
    }else{
      // The longest prefix of rows that leaves room for the line that says where the rest continues.
      const note=(kept:number)=>{const left=rows.slice(kept),codes=left.length>1?`${left[0].piece.code} a ${left[left.length-1].piece.code}`:left[0].piece.code;
        return line(`Siguen en la hoja ${label}: ${left.length===1?'1 fila más':`${left.length} filas más`} (${codes})${hardware?' y los herrajes':''}.`);};
      let kept=0,height=0;
      while(kept<rows.length-1&&height+rows[kept].height<=limit){height+=rows[kept].height;kept++;}
      while(kept>0&&height+continueHeight(note(kept))>limit){kept--;height-=rows[kept].height;}
      if(kept>0&&kept<rows.length&&rows.length-kept<=rows.length*SPLIT_SHARE){
        pageRows=rows.slice(0,kept);continuation=note(kept);hardwareOnPage=false;detailMode='rows';detailSheets=details(list.slice(kept),'rows',hardwareLines);
        const advice=diagnosis();
        fit={detail:`${advice.detail.replace(/:.*$/,':')} en la hoja ${firstLabel} entran ${kept} de ${rows.length} filas; ${rows.length-kept===1?'la última sigue':`las ${rows.length-kept} últimas siguen`} en la hoja ${label}.`,action:advice.action};
      }
    }
  }
  if(tight||(!detailSheets&&over)){
    fit=tight&&used<=limit?{detail:`${tight.piece.code}: una medida o cantidad no entra en su columna del listado.`,action:'Revisá la medida o la cantidad de esa pieza.'}:diagnosis();
    pageRows=[];continuation=undefined;detailMode='full';
  }
  const notice=detailMode==='full'&&(tight||over)?linesFor(detailNotice(f,label,ordered),TABLE_W-4*MM,fonts.regular,DETAIL_NOTICE):undefined;
  if(notice){
    // Under the notice the hardware stays on page 1 unless it leaves less than the compact notes.
    const noticeBottom=CONTENT_TOP+2*MM+notice.length*DETAIL_NOTICE_LEADING;
    hardwareOnPage=!!hardware&&noticeBottom+hardwareNeed+(L.notesGap+L.notesCompact)*MM<=CONTENT_BOTTOM;
    if(hardware&&!hardwareOnPage)notice.push(...linesFor(`Los herrajes siguen en la hoja ${label}.`,TABLE_W-4*MM,fonts.regular,DETAIL_NOTICE));
    detailSheets=details(list,'full',hardwareOnPage?[]:hardwareLines);
  }
  // «Notas del armador» fills the list column under the rows (or under the hoja 2 notice) and «Herrajes»: at least
  // notesMin while everything fits over it, never under notesCompact (SAL-08).
  const rowsBottom=ROWS_TOP+pageRows.reduce((h,r)=>h+r.height,0)+(continuation?continueHeight(continuation):0),guided=!notice&&pageRows.some(r=>r.place);
  const tableBottom=notice?CONTENT_TOP+2*MM+notice.length*DETAIL_NOTICE_LEADING:rowsBottom+(guided?guideHeight:0);
  const hardwareBox=hardware&&hardwareOnPage?{x:TABLE_X,top:tableBottom+L.notesGap*MM,width:TABLE_W,height:hardware.height,lines:hardware.lines}:undefined;
  const notesTop=(hardwareBox?hardwareBox.top+hardwareBox.height:tableBottom)+L.notesGap*MM;
  const notesBox={x:TABLE_X,top:notesTop,width:TABLE_W,height:CONTENT_BOTTOM-notesTop};
  return {rows,pageRows,continuation,placeGuide:guided?{top:rowsBottom,lines:guideLines}:undefined,hardwareBox,detailSheets,detailMode:detailSheets?detailMode:undefined,detailColumns:columns,fit,notice,notesBox,tableBottom};
}
/** The entries of the notes that carry every height and position at once («notes» placing). */
function placeEntries(list:ListRow[],reference:Reference):string[]{
  const entry=(title:string,how:string|undefined,key:'height'|'left')=>{const rows=list.filter(r=>r.place?.[key]);return rows.length?[`${title} (${how}): ${rows.map(r=>r.also.length?r.place![key]:`${r.piece.code} ${r.place![key]}`).join(' · ')}.`]:[];};
  return [...entry('Altura',reference.height,'height'),...entry('Desde la izquierda',reference.left,'left')];
}
/**
 * Page 1 of one furniture, before drawing: list rows, legend, the scene of each view, «Notas del armador» and the
 * hoja 2 pages. Infeasible layouts throw an A4FitError; cotas without a free position only add `notices`.
 * `notesBox` and `tableBottom` are in points from the top of the page; `label` is the first page of hoja 2 («1b»).
 * `codes` (0.8.55): the interior prints the codes, because the guide chose it or because all of them fit outside the drawing.
 */
export function composeA4(project:Pick<Project,'name'>,source:Furniture,fonts:Metrics,references?:OrderReferences,pending?:readonly string[],label='1b',hardwareSource?:A4HardwareSource){
  const f=a4Furniture(source),fail=failFor(f);
  try{
  if(f.pieces.some(p=>!p.name.trim()))fail('Hay piezas sin nombre.','names');
  const nameIssues=groupedNameIssues(f);if(nameIssues.length)fail(nameIssues.join(' '),'names','Acortá el nombre de la fila en Muebles.');
  const ordered=references!==undefined||!!pending?.length,printed=printedGroups(f,references,pending),places=piecePlaces(f);
  const list=listRows(f,references,undefined,pending).map(row=>({...row,place:rowPlace(places,row.also.length?[...new Set(row.piece.memberIds.map(id=>printed.codes.get(id)!))].map(code=>({code,ids:row.piece.memberIds.filter(id=>printed.codes.get(id)===code)})):[{code:row.piece.code,ids:row.piece.memberIds}])}));
  const reference=placeReference(places,{height:list.some(r=>r.place?.height),left:list.some(r=>r.place?.left||r.place?.height?.includes('de la izquierda'))}),hardwareLines=sheetHardware(f,hardwareSource);
  const listFor=(placing:Placing)=>sheetList(f,list,fonts,placing,reference,hardwareLines,ordered,label,references,pending),plain=listFor('none');
  // The ID must fit its own column, with 1,5 mm of padding. Measures shrink instead (tableRows, SAL-01).
  for(const {piece} of plain.rows)if(fonts.regular.widthOfTextAtSize(piece.code,TABLE_FONT)>tableRoom(0))fail(`${piece.code}: el código no entra en su columna.`,'table','Acortá el código de la pieza.');
  // 0.8.57: the holes of the adjustable shelves go after hoja 2; the drawing says where, unless that costs the sheet something.
  const shelfCode=(id:string)=>printed.codes.get(id)!,shelfHoles=shelfHolePages(f,fonts,shelfCode),hingeHoles=hingeHolePages(f,fonts,shelfCode,hardwareSource),assembly=assemblyPages(f,fonts,shelfCode,hardwareSource),sheetLetter=(own:{detailSheets?:DetailItem[][]})=>`${label.slice(0,-1)}${pageLetter(own.detailSheets?.length||0)}`;
  const auto=source.presentation?.hideIds===undefined&&guideViews(f).includes('back')&&fitsCallouts(f,printed.groups);
  // Ways of printing the heights that leave the same drawing box share its scene.
  const drawn=new Map<string,ReturnType<typeof makeScene>>();
  /** The drawing and its legend; undefined when the codes were to be printed by themselves and do not fit. */
  const drawing=(rows:TableRow[],extra:string[],codes:boolean)=>{
    const g=codes?{...f,presentation:{...f.presentation,hideIds:false}}:f,frame=sheetFrame(g,rows,legendEntries(g,printed,extra),fonts,fail),notices:string[]=[];
    const scenes=[];
    for(const {view,box,width,height} of frame.views){
      const key=`${codes}|${view}|${width}|${height}`,scene=drawn.get(key)||makeScene(g,{view,layout:'sheet',width,height,groups:printed.groups,...(codes?view==='back'?{codes:'auto' as const}:{labels:false}:{})}),name=view==='front'?'Vista exterior':'Vista interior',scale=box.width/width;
      drawn.set(key,scene);
      if(codes&&view==='back'&&(!scene.labels.length||13*scale<7))return undefined;
      // A cota without a free position prints anyway, flagged: only the rest of the layout can block the sheet.
      const warnings=[...scene.warnings.filter(w=>!isDimensionNotice(w)&&!isNoteNotice(w))];
      if(warnings.length)fail(`${name}: ${[...new Set(warnings)].join(' ')}`,'view');
      notices.push(...scene.warnings.filter(isNoteNotice),...scene.warnings.filter(isDimensionNotice).map(w=>`${name}: ${w}`));
      // Printed identifiers and dimensions must remain readable after scene scaling.
      if((scene.labels.length&&13*scale<7)||(scene.dimensions.length&&DIMENSION_FONT_SIZE*scale<7))fail(`Las etiquetas o cotas quedarían por debajo de 7 pt${frame.views.length===1?'':' con dos vistas'}.`,'scale',frame.views.length===1?'Reducí el zoom o la cantidad de cotas y etiquetas.':undefined);
      scenes.push({view,scene,box});
    }
    return {f:g,legendLines:frame.legendLines,legendOwn:frame.legendOwn,legendTop:frame.legendTop,scenes,notices,codes:codes||!f.presentation?.hideIds};
  };
  // Codes nobody asked for never block a sheet that prints without them: their line in the legend can be the one too many.
  const automatic=(rows:TableRow[],extra:string[])=>{try{return drawing(rows,extra,true);}catch(error){if(error instanceof A4FitError)return undefined;throw error;}};
  const drawOnce=(rows:TableRow[],extra:string[])=>(auto&&automatic(rows,extra))||drawing(rows,extra,false)!;
  const draw=(rows:TableRow[],extra:string[],own:{detailSheets?:DetailItem[][]})=>{
    if(!f.shelfHoles?.shelves.length)return drawOnce(rows,extra);
    // Without a page for the holes, the reasons go here; the codes alone when they do not fit.
    const missing=`Estantes regulables sin agujeros calculados: ${[...new Set(f.shelfHoles.shelves.map(s=>shelfCode(s.pieceId)))].join(', ')}.`;
    const entries=shelfHoles.pages.length?[`Estantes regulables: agujeros de los laterales y divisores en la hoja ${sheetLetter(own)}.`]:[`Estantes regulables sin agujeros calculados. ${shelfHoles.notices.join(' ')}`,missing];
    let pointed:ReturnType<typeof drawOnce>|undefined;
    for(const entry of entries){
      let next:typeof pointed;try{next=drawOnce(rows,[entry,...extra]);}catch(error){if(!(error instanceof A4FitError))throw error;}
      if(next&&(next.codes||!auto))return next;
      pointed??=next;
    }
    const bare=drawOnce(rows,extra);return pointed&&!bare.codes?pointed:bare;
  };
  let column=plain,sheet:ReturnType<typeof draw>|undefined;
  if(list.some(r=>r.place))for(const placing of ['rows','notes'] as const){
    // The heights never cost a sheet, nor block one that printed without them.
    const attempt=listFor(placing);if(attempt.detailMode!==plain.detailMode||(attempt.detailSheets?.length||0)>(plain.detailSheets?.length||0))continue;
    try{sheet=draw(attempt.rows,placing==='notes'?placeEntries(list,reference):[],attempt);column=attempt;break;}
    // The notes only make the drawing smaller: what did not fit with the heights in the rows does not fit there either.
    catch(error){if(!(error instanceof A4FitError))throw error;if(error.kind==='view'||error.kind==='scale')break;}
  }
  if(!sheet){column=plain;sheet=draw(plain.rows,[],plain);if(list.some(r=>r.place))sheet.notices.push(PLACES_NOTICE);}
  if(column.detailSheets&&column.detailSheets.length>DETAIL_PAGES)fail(`El despiece completo necesita ${column.detailSheets.length} hojas; el máximo es ${DETAIL_PAGES} hojas por mueble.`,'size','Separá el mueble en dos grupos de SketchUp para imprimir cada uno con su despiece.');
  if(linesFor(f.name,HEADER_TEXT_W,fonts.regular,HEADER_NAME).length>1)fail('El nombre del mueble no entra en el encabezado.','header');
  if(linesFor(`${HEADER_KIND} · ${project.name}`,HEADER_TEXT_W,fonts.regular,HEADER_SMALL).length>1)fail('El nombre del proyecto no entra en el encabezado.','header',PROJECT_NAME_ACTION);
  // Nothing to drill: what could not be calculated is said on page 1.
  if(!shelfHoles.pages.length)sheet.notices.push(...shelfHoles.notices);
  if(!hingeHoles.pages.length)sheet.notices.push(...hingeHoles.notices);
  if(!assembly.pages.length)sheet.notices.push(...assembly.notices);
  return {...column,...sheet,hardware:hardwareLines,ordered,shelfHoles,shelfCode,hingeHoles,assembly};
  }catch(error){if(error instanceof A4FitError&&!error.furniture){
    // A character that no field of the guide holds: say where it is, because there is nowhere to go.
    if(error.kind==='glyph'&&error.character&&!glyphPlace(f,error.character))error.detail??=project.name.includes(error.character)?'Está en el nombre del archivo de SketchUp.':'Está en el nombre de un material o de un herraje.';
    error.furniture=f.name;error.furnitureId=f.id;error.message=error.compose();}throw error;}
}
/**
 * One view exactly as page 1 of the PDF draws it: composed by composeA4 itself, hence the same grouped list, legend and
 * drawing box, the same IDs «×N», cotas, omissions and positions. `codes`: whether the interior of the sheet prints the
 * codes. A sheet that cannot be printed still gets a view, so the editor keeps showing what is being corrected.
 */
export function a4ViewScene(source:Furniture,view:View,fonts:Metrics,references?:OrderReferences,pending?:readonly string[],hardware?:A4HardwareSource){
  try{
    const sheet=composeA4({name:''},source,fonts,references,pending,'1b',hardware),own=sheet.scenes.find(s=>s.view===view);
    if(own)return {...own.scene,codes:sheet.codes};
    // The view that is not printed, on the box of the one that is.
    const {width,height}=sheet.scenes[0].scene;
    return {...makeScene(sheet.f,{view,layout:'sheet',width,height,groups:printedGroups(sheet.f,references,pending).groups,...(source.presentation?.hideIds===undefined?{labels:false}:{})}),codes:sheet.codes};
  }catch{/* drawn below without what does not fit */}
  const f=a4Furniture(source),printed=printedGroups(f,references,pending);
  let views:SheetView[];
  try{let list:ListRow[];try{list=listRows(f,references,undefined,pending);}catch{list=listRows(f,undefined,undefined,pending);}views=sheetFrame(f,tableRows(list,fonts),legendEntries(f,printed),fonts,failFor(f)).views;}
  catch{views=sheetViews(f,LEGEND_LIMIT);}
  const {width,height}=views.find(v=>v.view===view)||views[0];
  return {...makeScene(f,{view,layout:'sheet',width,height,groups:printed.groups}),codes:!f.presentation?.hideIds};
}
/** The PDF bytes. Same contract as createOfflinePdfPages. */
export async function createOfflinePdf(project:Project,fontBytes:Uint8Array,monoBytes:Uint8Array,logoBytes?:Uint8Array,references?:OrderReferences,options?:A4Options):Promise<Uint8Array>{
  return (await createOfflinePdfPages(project,fontBytes,monoBytes,logoBytes,references,options)).bytes;
}
/** Title band (teal) over a view, the list or hoja 2. */
export function band(page:PDFPage,x:number,width:number,title:string,fonts:Fonts){
  page.drawRectangle({x,y:PAGE_H-(L.bandTop+L.bandHeight)*MM,width,height:L.bandHeight*MM,color:TEAL});
  text(page,title,x+2*MM,(L.bandTop+1.25)*MM,7.5,fonts.regular,WHITE);
}
export const NOTES_TITLE='NOTAS DEL ARMADOR';
const NOTES_RULE=7*MM;
/** Blank box with ruled lines to write by hand, under the list. */
function armadorNotes(page:PDFPage,box:DiagramBox,fonts:Fonts){
  page.drawRectangle({x:box.x,y:PAGE_H-box.top-box.height,width:box.width,height:box.height,color:WHITE,borderColor:RULE,borderWidth:0.6});
  page.drawRectangle({x:box.x,y:PAGE_H-box.top-5*MM,width:box.width,height:5*MM,color:BAND});
  text(page,NOTES_TITLE,box.x+2*MM,box.top+1.25*MM,7.5,fonts.regular,BLUE);
  for(let y=box.top+5*MM+NOTES_RULE;y<=box.top+box.height-2*MM;y+=NOTES_RULE)line(page,box.x+2*MM,y,box.x+box.width-2*MM,y,RULE,0.45);
}
/** FUN-07: the «Herrajes» block of page 1, between the list and «Notas del armador». */
function hardwareList(page:PDFPage,box:DiagramBox&{lines:HardwareBlock['lines']},fonts:Fonts){
  page.drawRectangle({x:box.x,y:PAGE_H-box.top-box.height,width:box.width,height:box.height,color:WHITE,borderColor:RULE,borderWidth:0.6});
  page.drawRectangle({x:box.x,y:PAGE_H-box.top-HARDWARE_HEAD,width:box.width,height:HARDWARE_HEAD,color:BAND});
  text(page,HARDWARE_TITLE,box.x+2*MM,box.top+1.25*MM,7.5,fonts.regular,BLUE);
  let top=box.top+HARDWARE_HEAD+HARDWARE_PAD;
  for(const {name,quantity} of box.lines){
    name.forEach((s,i)=>text(page,s,box.x+2*MM,top+i*HARDWARE_LEADING,HARDWARE_FONT,fonts.regular));
    text(page,quantity,box.x+box.width-2*MM-fonts.regular.widthOfTextAtSize(quantity,HARDWARE_FONT),top,HARDWARE_FONT,fonts.regular);
    top+=name.length*HARDWARE_LEADING;
  }
}
/** Logo box of the header (mm): a horizontal logo fills its width; a taller one is refused. */
const LOGO={width:22,maxHeight:9.5} as const;
/**
 * SAL-10: «Hoja N de M» counts the pages of the PDF. A page whose label is not its page number (a furniture with hoja 2:
 * «1a», «1b», or any page after one) keeps its label for «sigue en la hoja 1b» and adds its place: «Hoja 1b (2 de 3)».
 */
export const sheetNumber=(label:string,page:number,pages:number)=>label===String(page)?`Hoja ${page} de ${pages}`:`Hoja ${label} (${page} de ${pages})`;
/**
 * One furniture, one A4 page. A furniture whose list does not fit prints, by itself (punto 29, no consent), page «{n}a»
 * with views and legend and the full list on «{n}b», «{n}c»… grouped by board. Infeasible layouts fail before any bytes are returned.
 */
export async function createOfflinePdfPages(project:Project,fontBytes:Uint8Array,monoBytes:Uint8Array,logoBytes?:Uint8Array,references?:OrderReferences,options:A4Options={}):Promise<{bytes:Uint8Array;pages:A4Page[]}>{
  const pending=options.pending;
  if(!project.furniture.length)throw new A4FitError(undefined,{reason:'No hay ningún mueble seleccionado para la guía A4.',kind:'empty'});
  const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
  const fonts:Fonts={regular:await pdf.embedFont(fontBytes,{subset:true}),mono:await pdf.embedFont(monoBytes,{subset:true})};
  const logo=logoBytes?await pdf.embedPng(logoBytes):undefined;
  pdf.setTitle(`Planos Santo · ${project.name}`);pdf.setCreator(`Planos Santo ${version} · PDF A4 offline`);
  const prepared=project.furniture.map((source,i)=>composeA4(project,source,fonts,references,pending,`${i+1}b`,options.hardware));
  // 0.8.40: each texture an A4 view draws is embedded once; one the PDF cannot read prints the flat color.
  const images=new Map<string,PDFImage>();
  for(const id of new Set(prepared.flatMap(page=>page.scenes.flatMap(({scene})=>scene.faces.flatMap(face=>face.texture?[face.texture.id]:[]))))){
    const texture=options.textures?.get(id);if(!texture)continue;
    try{images.set(id,texture.mime==='image/png'?await pdf.embedPng(texture.bytes):await pdf.embedJpg(texture.bytes));}catch{/* flat color */}
  }
  const pages=prepared.reduce((n,p)=>n+1+(p.detailSheets?.length??0)+p.shelfHoles.pages.length+p.hingeHoles.pages.length+p.assembly.pages.length,0),printed:A4Page[]=[],pageRight=(L.tableX+L.tableWidth)*MM;
  const right=(page:PDFPage,value:string,top:number,size:number,color=INK)=>text(page,value,pageRight-fonts.regular.widthOfTextAtSize(value,size),top,size,fonts.regular,color);
  /**
   * A new page with the header strip (logo, furniture, «GUÍA DE ARMADO · obra», «Hoja N de M · X piezas» (sheetNumber), «A4 horizontal ·
   * medidas en mm») and the footer, both carrying the page label.
   */
  const sheet=(f:Furniture,label:string,fit?:A4FitAdvice,notices:string[]=[])=>{
    const page=pdf.addPage([PAGE_W,PAGE_H]);page.setMediaBox(0,0,PAGE_W,PAGE_H);page.setCropBox(0,0,PAGE_W,PAGE_H);printed.push({furnitureId:f.id,name:f.name,label,...(fit?{fit}:{}),...(notices.length?{notices}:{})});
    if(logo){const w=LOGO.width*MM,h=w*logo.height/logo.width;if(h>LOGO.maxHeight*MM)throw new Error('El logotipo supera el espacio del encabezado A4. Usá una imagen horizontal.');page.drawImage(logo,{x:MARGIN,y:PAGE_H-MARGIN-h,width:w,height:h});}
    else{text(page,'SANTO CARPINTERO',MARGIN,8.5*MM,7,fonts.regular);text(page,'AMOBLAMIENTOS',MARGIN,12.5*MM,6,fonts.regular,GRAY);}
    text(page,f.name,HEADER_TEXT_X,7.6*MM,HEADER_NAME,fonts.regular);
    text(page,`${HEADER_KIND} ·`,HEADER_TEXT_X,13.2*MM,HEADER_SMALL,fonts.regular,BLUE);
    text(page,project.name,HEADER_TEXT_X+fonts.regular.widthOfTextAtSize(`${HEADER_KIND} · `,HEADER_SMALL),13.2*MM,HEADER_SMALL,fonts.regular,GRAY);
    const number=sheetNumber(label,printed.length,pages);
    right(page,`${number} · ${piecesText(f.pieces.length)}`,8*MM,9);
    right(page,'A4 horizontal · medidas en mm',13.2*MM,HEADER_SMALL,GRAY);
    line(page,MARGIN,L.headerRule*MM,pageRight,L.headerRule*MM,INK,0.8);
    line(page,MARGIN,L.footerRule*MM,pageRight,L.footerRule*MM,TEAL,0.6);
    text(page,'PLANOS SANTO · Imprimir al 100 % · No medir sobre el dibujo',MARGIN,(L.footerRule+1.3)*MM,7,fonts.regular,GRAY);
    right(page,number,(L.footerRule+1.3)*MM,7,GRAY);
    return page;
  };
  for(const [pageIndex,{f,pageRows:rows,continuation,hardwareBox,legendLines,legendOwn,legendTop,scenes,detailSheets,detailMode,detailColumns:columns,placeGuide,ordered,fit,notices,notice,notesBox,shelfHoles,shelfCode,hingeHoles,assembly}] of prepared.entries()){
    const n=pageIndex+1,page=sheet(f,detailSheets||shelfHoles.pages.length||hingeHoles.pages.length||assembly.pages.length?`${n}a`:String(n),fit,notices);
    for(const {view,scene,box} of scenes){
      band(page,box.x,box.width,view==='front'?'VISTA EXTERIOR':'VISTA INTERIOR',fonts);
      page.drawRectangle({x:box.x,y:PAGE_H-box.top-box.height,width:box.width,height:box.height,borderColor:RULE,borderWidth:0.5});
      diagram(page,f,fonts,view,scene,box,images);
    }
    const tx=TABLE_X,tw=TABLE_W;
    band(page,tx,tw,'LISTADO DE PIEZAS',fonts);
    if(notice){
      notice.forEach((s,i)=>text(page,s,tx+2*MM,CONTENT_TOP+2*MM+i*DETAIL_NOTICE_LEADING,DETAIL_NOTICE,fonts.regular));
    }else{
    const col=TABLE_COLS.map(c=>tx+c*MM);
    page.drawRectangle({x:tx,y:PAGE_H-ROWS_TOP,width:tw,height:ROWS_TOP-CONTENT_TOP,color:INK});
    ['Cód.','Nombre','Largo','Ancho','Esp.','Cant.'].forEach((value,i)=>text(page,value,col[i]+MM,CONTENT_TOP+1.4*MM,7.3,fonts.regular,WHITE));
    let top=ROWS_TOP;
    for(const [rowIndex,{piece,lines,extra,reference,detail,place,height,pending,cells}] of rows.entries()){
      if(rowIndex%2===1)page.drawRectangle({x:tx,y:PAGE_H-top-height,width:tw,height,color:rgb(0.95,0.96,0.97)});
      line(page,tx,top,tx+tw,top,RULE,0.45);
      text(page,piece.code,col[0]+MM,top+3,TABLE_FONT,fonts.regular);
      lines.forEach((s,i)=>text(page,s,col[1]+MM,top+3+i*TABLE_LEADING,TABLE_FONT,fonts.regular));
      extra.forEach((s,i)=>text(page,s,col[1]+MM,top+3+lines.length*TABLE_LEADING+i*REF_LEADING,REF_FONT,fonts.regular,i>=extra.length-pending?AMBER:GRAY));
      if(hasEdgeMap(reference))edgeGlyph(page,reference,col[2],top+3);
      if(detail){text(page,detail.code,col[1]+MM,top+3+detail.top+0.5,CODE_FONT,fonts.mono);detail.lines.forEach((s,i)=>text(page,s,col[1]+MM+detail.codeWidth,top+3+detail.top+i*REF_LEADING,REF_FONT,fonts.regular,GRAY));}
      place?.lines.forEach((s,i)=>text(page,s,col[1]+MM,top+3+place.top+i*REF_LEADING,REF_FONT,fonts.regular));
      // Same baseline as the rest of the row whatever size the cell shrank to.
      cells.forEach(({text:s,size=CELL_MIN_FONT},i)=>text(page,s,col[i+2]+MM,top+3+TABLE_FONT-size,size,fonts.regular));
      // Measure columns hold one value: their rules stop above the line that spans them (edges, height).
      const spanned=detail?.top??place?.top;
      for(const [i,edge] of [...col,tx+tw].entries())line(page,edge,top,edge,top+(spanned!==undefined&&i>=2&&i<=4?spanned+2:height),RULE,0.45);
      top+=height;
    }
    line(page,tx,top,tx+tw,top,RULE,0.45);
    continuation?.forEach((s,i)=>text(page,s,tx+2*MM,top+1.5*MM+i*CONTINUE_LEADING,CONTINUE_FONT,fonts.regular,BLUE));
    placeGuide?.lines.forEach((s,i)=>text(page,s,tx+2*MM,placeGuide.top+1.2*MM+i*REF_LEADING,REF_FONT,fonts.regular,GRAY));
    }
    if(hardwareBox)hardwareList(page,hardwareBox,fonts);
    armadorNotes(page,notesBox,fonts);
    if(legendLines.length)text(page,'NOTAS Y OBSERVACIONES DE ARMADO',MARGIN,legendTop,7.5,fonts.regular,BLUE);
    legendLines.forEach((s,i)=>text(page,s,MARGIN,legendTop+LEGEND_TITLE+i*LEGEND_LEADING,LEGEND_FONT,fonts.regular,i<legendOwn?INK:GRAY));
    detailSheets?.forEach((items,i)=>drawDetail(sheet(f,`${n}${pageLetter(i)}`),items,fonts,columns,detailMode==='full'&&!ordered?'plain':detailMode));
    shelfHoles.pages.forEach((own,i)=>drawShelfHoles(sheet(f,`${n}${pageLetter((detailSheets?.length??0)+i)}`,undefined,i?[]:shelfHoles.notices),own,fonts,shelfCode,f.shelfHoles!.stepMm,f.shelfHoles!.diameterMm));
    // 0.8.61: la de bisagras, última: hoja 1 no la nombra.
    hingeHoles.pages.forEach((own,i)=>drawHingeHoles(sheet(f,`${n}${pageLetter((detailSheets?.length??0)+shelfHoles.pages.length+i)}`,undefined,i?[]:hingeHoles.notices),own,fonts,hingeHoles.title));
    // 0.8.70: la de armado, si se pidió.
    assembly.pages.forEach((own,i)=>drawAssembly(sheet(f,`${n}${pageLetter((detailSheets?.length??0)+shelfHoles.pages.length+hingeHoles.pages.length+i)}`,undefined,i?[]:assembly.notices),own,fonts));
  }
  const bytes=await pdf.save();
  if(bytes.length>30*1024*1024)throw new A4FitError(undefined,{reason:'El PDF supera 30 MB; no se exportó un archivo incompleto.',kind:'size'});
  return {bytes,pages:printed};
}
