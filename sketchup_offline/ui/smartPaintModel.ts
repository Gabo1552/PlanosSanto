// Ayudas puras de la paleta Pintar (0.8.50). Sin puente ni DOM: las prueba vitest.
// 0.8.54: Materiales y la paleta buscan igual.
export {matchesSearch} from './materialLibraryModel';
const TAIL=13.2;
// Ancho aproximado en letras: las mayúsculas anchas ocupan más.
const width=(text:string)=>[...text].reduce((sum,letter)=>sum+(/[MWmw@%]/.test(letter)?1.45:/[A-ZÁÉÍÓÚÜÑ]/.test(letter)?1.2:1),0);
/** Principio y final de un nombre: el final (donde va el espesor o el código) nunca se corta. Juntos son el nombre exacto. */
export function splitName(name:string):[string,string]{
 let cut=name.length;
 for(let index=name.length-1;index>0;index--){
  if(width(name.slice(index).trimEnd())>TAIL)break;
  if(/\s/.test(name[index-1])&&!/\s/.test(name[index]))cut=index;
 }
 if(cut===name.length&&name.length>TAIL*2)cut=name.length-10;
 return [name.slice(0,cut),name.slice(cut)];
}
/** Si el nombre entra entero en los dos renglones de una muestra (unas 13 letras por renglón). */
export function fitsCard(name:string,line=13.5){
 let rows=1,used=0;
 for(const word of name.trim().split(/\s+/)){
  const size=width(word);if(size>line)return false;
  if(used&&used+1+size>line){rows++;used=size;}else used+=(used?1:0)+size;
 }
 return rows<=2;
}
