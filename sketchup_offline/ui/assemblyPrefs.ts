// 0.8.70: si la guía suma la hoja de armado. Es de este equipo, para todas las obras.
const KEY='planos-santo.a4.assembly.v1';
export function savedAssembly():boolean{try{return globalThis.localStorage?.getItem(KEY)==='1';}catch{return false;}}
export function saveAssembly(on:boolean){try{globalThis.localStorage?.setItem(KEY,on?'1':'0');}catch{/* sin almacenamiento, vale hasta cerrar */}}
