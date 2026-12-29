import {groupedPieces,groupedNameIssues} from './pieceGroups';
import type {Furniture} from './model';
export type NamingReference={upAxis:number;upSign?:number;frontAxis:number;frontSign:number;confirmed:boolean};
export type PieceNaming={moduleCode:string;bases:{id:string;base:string}[];reference?:NamingReference;reviews?:{id:string;proposed:string;base:string}[]};
export const moduleFromName=(name:string)=>name.match(/(?:^|[^\p{L}\p{N}])(M\d{1,3})(?![\p{L}\p{N}])/iu)?.[1].toUpperCase()||'';
/** 0.8.44 (SAL-02): módulo común en los nombres de las piezas («SP M13 Puerta», «SP M13 Lateral» → M13) para un mueble
 * sin módulo propio. Solo si más de la mitad de las piezas lo nombran y ninguna nombra otro; si no, ''. */
export function commonModule(names:readonly string[]):string{
  const codes=names.map(moduleFromName).filter(Boolean),distinct=new Set(codes);
  return distinct.size===1&&codes.length*2>names.length?codes[0]:'';
}
export const fullPieceName=(workCode:string,moduleCode:string,base:string)=>workCode?`${workCode} ${moduleCode} ${base}`.replace(/\s+/g,' ').trim():base;
/** 0.8.49: the name of the furniture says the same module as the field («SB M7» + M08 → «SB M08»). Before, both could differ
 * and reading the guide again silently went back to the one in the name. A name without a module is left as it is. */
export function withModuleInName(f:Furniture,moduleCode:string):Furniture{
  const current=moduleFromName(f.name);
  if(!current||current===moduleCode||!MODULE_CODE.test(moduleCode))return f;
  const name=f.name.replace(/(^|[^\p{L}\p{N}])M\d{1,3}(?![\p{L}\p{N}])/iu,(_match,before:string)=>`${before}${moduleCode}`);
  return {...f,name,groupName:name};
}
export function withNaming(f:Furniture,workCode:string,moduleCode=f.naming?.moduleCode||moduleFromName(f.name),edit?:{id:string;base:string}):Furniture{
  const groups=groupedPieces(f);
  const editIds=new Set(edit?groups.find(group=>group.some(p=>p.id===edit.id))?.map(p=>p.id)||[edit.id]:[]);
  const bases=f.pieces.map(p=>{
    const saved=f.naming?.bases.find(b=>b.id===p.id)?.base;
    const prefix=workCode&&moduleCode?`${workCode} ${moduleCode} `:'';
    let base=edit&&editIds.has(p.id)?edit.base:saved??(workCode?p.metadata?.nameBase:undefined)??(prefix&&p.name.startsWith(prefix)?p.name.slice(prefix.length):p.name);
    // Imported SketchUp names may already use the workshop format before either
    // field was configured. Only split an untouched source name; owned bases and
    // arbitrary foreign prefixes remain intact.
    const original=p.metadata?.originalName||p.metadata?.definitionName||p.name;
    if(workCode&&moduleCode&&!editIds.has(p.id)&&base===original){
      if(p.metadata?.nameBase!==undefined)base=p.metadata.nameBase;
      else{
        // 0.8.62: con tres caracteres solo se saca el de esta obra: «LAT M01 Izq» puede ser un nombre del taller.
        const imported=base.match(/^([A-Z][A-Z0-9]{1,2})\s+M\d{1,3}\s+(.+)$/iu);
        if(imported&&(/^[A-Z]{2}$/iu.test(imported[1])||imported[1]===workCode))base=imported[2];
      }
    }
    return {id:p.id,base};
  });
  // Grouping changes row/ID presentation only. Each physical instance keeps
  // its own base unless the operator explicitly edits a grouped name above.
  return {...f,naming:{...f.naming,moduleCode,bases,...(f.naming?.reviews?{reviews:f.naming.reviews.filter(r=>f.pieces.some(p=>p.id===r.id))}:{})},pieces:f.pieces.map(p=>({...p,name:fullPieceName(workCode,moduleCode,bases.find(b=>b.id===p.id)!.base)}))};
}
export function normalizeNaming(f:Furniture,workCode:string){
  const prepared=withNaming(f,workCode);
  if(prepared.groupName!==undefined){prepared.groupName=prepared.groupName.normalize('NFC').replace(/\s+/g,' ').trim();prepared.name=prepared.groupName;}
  prepared.naming!.bases=prepared.naming!.bases.map(b=>({...b,base:b.base.normalize('NFC').replace(/\s+/g,' ').trim()}));
  return withNaming(prepared,workCode);
}
/** Simplificación punto 22: only a complete code makes an obra; anything else names without obra (never blocks).
 * 0.8.62: dos o tres caracteres, con una letra adelante («VF», «VFU», «VF2»); «M1» y «M01» no, que son módulos. */
export const effectiveWorkCode=(workCode:string)=>/^(?!M\d+$)[A-Z][A-Z0-9]{1,2}$/.test(workCode)?workCode:'';
/** 0.8.62: lo que se escribe en el campo de la obra: mayúsculas, sin acentos ni signos, hasta tres. */
export const typedWorkCode=(value:string)=>value.normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,3);
const MODULE_CODE=/^M\d{1,3}$/;
/** Punto 22: with an obra, a furniture without a valid module takes the next free M01, M02… in list order. */
export function autoModules(list:Furniture[],workCode:string):Furniture[]{
  if(!effectiveWorkCode(workCode))return list;
  const used=new Set(list.map(f=>f.naming?.moduleCode||'').filter(code=>MODULE_CODE.test(code)).map(code=>Number(code.slice(1))));
  let next=1;
  return list.map(f=>{
    if(MODULE_CODE.test(f.naming?.moduleCode||''))return f;
    while(used.has(next))next++;
    used.add(next);
    return withNaming(f,workCode,`M${String(next).padStart(2,'0')}`);
  });
}
/** Blocking issues: a name that cannot be saved. Obra and módulo are deduced (punto 22, autoModules before saving), so they never block. */
export function namingIssues(f:Furniture){
  const issues:string[]=groupedNameIssues(f);
  if(f.naming?.bases.some(b=>!b.base.trim()))issues.push('Completá el nombre de cada pieza, por ejemplo Lateral.');
  return issues;
}
/** Notices that never block: an incomplete obra is left out of the names until it is valid. */
export function namingNotices(workCode:string){
  return workCode&&!effectiveWorkCode(workCode)?['La obra lleva dos o tres caracteres y empieza con una letra (por ejemplo VF o VFU); no puede ser un módulo, como M01. Mientras tanto los nombres se guardan sin obra.']:[];
}
