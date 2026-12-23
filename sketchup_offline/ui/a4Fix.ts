// 0.8.50: «Ir a corregir» de la hoja A4. Dice en qué control se arregla cada problema, o nada si no hay adónde ir
// (el botón no aparece). Lógica pura, sin React ni DOM: A4SheetPreview y App llevan el foco.
import type {Furniture,Project} from '../../lib/model';
import type {A4FitError} from './pdf';

/** `furniture`: está en Muebles (el nombre del mueble, el de una pieza, «Agrupar componentes iguales» o los códigos). */
export type FixPlace={place:'observations'|'views'|'zoom'|'ids'|'hidden'}|{place:'note';noteId:string}|{place:'furniture';field:'name'|'piece'|'group'|'codes';pieceId?:string};

/** Dónde está escrito un carácter que el PDF no puede imprimir; undefined si no es un texto de la guía. */
export function glyphPlace(f:Furniture,character:string):FixPlace|undefined{
  const has=(value?:string)=>!!value?.includes(character);
  if(has(f.presentation?.guide?.observations))return {place:'observations'};
  const note=f.notes.find(n=>has(n.text));if(note)return {place:'note',noteId:note.id};
  const piece=f.pieces.find(p=>has(p.name));if(piece)return {place:'furniture',field:'piece',pieceId:piece.id};
  return has(f.name)?{place:'furniture',field:'name'}:undefined;
}
function viewPlace(f:Furniture,reason:string):FixPlace|undefined{
  if(/zoom/i.test(reason))return {place:'zoom'};
  if(/piezas visibles/.test(reason))return {place:'hidden'};
  if(/etiquetas/.test(reason))return {place:'ids'};
  if(/\bnotas?\b/i.test(reason)&&f.notes.length)return {place:'note',noteId:f.notes[0].id};
  return undefined;
}
export function fixPlace(error:A4FitError,project:Pick<Project,'furniture'>):FixPlace|undefined{
  const f=project.furniture.find(item=>error.furnitureId?item.id===error.furnitureId:!!error.furniture&&item.name===error.furniture);
  if(!f)return undefined;
  switch(error.kind){
    case 'legend':{
      // Lo que ocupa lugar: las observaciones o, si no hay, la nota más larga.
      const longest=[...f.notes].sort((a,b)=>b.text.length-a.text.length)[0],observations=f.presentation?.guide?.observations.trim()||'';
      return longest&&longest.text.length>observations.length?{place:'note',noteId:longest.id}:{place:'observations'};
    }
    case 'scale':return /zoom/i.test(error.action||'')?{place:'zoom'}:{place:'views'};
    case 'view':return viewPlace(f,error.reason);
    case 'glyph':return error.character?glyphPlace(f,error.character):undefined;
    case 'names':{const piece=f.pieces.find(p=>!p.name.trim())||f.pieces.find(p=>p.name.length>80)||f.pieces[0];return {place:'furniture',field:'piece',pieceId:piece?.id};}
    // El nombre del proyecto es el del archivo: no hay campo para cambiarlo acá.
    case 'header':return /mueble/.test(error.reason)?{place:'furniture',field:'name'}:undefined;
    case 'order':return {place:'furniture',field:'group'};
    case 'table':return {place:'furniture',field:'codes'};
    default:return undefined;
  }
}
