// 0.9.3 · La lista de muebles de Muebles es desplegable. Se recuerda en esta computadora si quedó abierta, por separado sin
// guía (arranca abierta: es lo primero que se elige) y con guía (arranca cerrada: el lugar es para las piezas y el visor).
import {layoutViewport} from '../../lib/cssZoom';
const KEY='planos-santo.furniture-list.v1',FACTORY={start:true,guide:false};
export type ListPlace=keyof typeof FACTORY;
function stored():Partial<Record<ListPlace,unknown>>{try{const value:unknown=JSON.parse(globalThis.localStorage?.getItem(KEY)||'{}');return value&&typeof value==='object'?value:{};}catch{return {};}}
export function savedList(place:ListPlace):boolean{const value=stored()[place];return typeof value==='boolean'?value:FACTORY[place];}
export function saveList(place:ListPlace,open:boolean){try{globalThis.localStorage?.setItem(KEY,JSON.stringify({start:savedList('start'),guide:savedList('guide'),[place]:open}));}catch{/* sin almacenamiento, vale hasta cerrar */}}
/** Hasta acá la lista se abre sobre el trabajo y se cierra sola (ux-layout.css, max-width:1180px); más ancho, es una columna. */
export const listCovers=()=>layoutViewport().width<=1180;
/** «Bajo Mesada» y, aparte para que un nombre largo no lo corte, «y 13 más». */
export function chosenSummary(names:readonly string[]):{name:string;more:string}{return {name:names[0]??'Ningún mueble elegido',more:names.length>1?`y ${names.length-1} más`:''};}
