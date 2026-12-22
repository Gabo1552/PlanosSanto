/** 0.8.45 (UX-09): lo que devuelve Ruby al escribir un PDF, CSV, paquete de obra o TXT. `openId` es un id que Ruby
 * anotó para ese archivo (la ventana nunca manda una ruta para abrir); `fileName`, el nombre sin la carpeta. */
export type ExportedFile={openId:string;fileName:string;folderOnly?:boolean};
export type ExportReply={path?:string;directory?:string;cancelled?:boolean;openId?:string;fileName?:string};

/** Nombre del archivo escrito, sin la carpeta (también acepta una ruta de Windows). */
export function exportedName(reply:ExportReply):string{
  const path=reply.fileName||reply.path||reply.directory||'';
  return path.split(/[\\/]/).filter(Boolean).pop()||path;
}
/** El archivo que se puede abrir desde el aviso de éxito, o nada si Ruby no lo anotó. */
export function exportedFile(reply:ExportReply,folderOnly=false):ExportedFile|undefined{
  return reply.openId?{openId:reply.openId,fileName:exportedName(reply),folderOnly:folderOnly||(!reply.path&&!!reply.directory)}:undefined;
}
