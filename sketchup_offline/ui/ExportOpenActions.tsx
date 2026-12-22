import {request} from './bridge';
import type {ExportedFile} from './exportOpen';
import './exportOpen.css';

export const openExported=(file:ExportedFile,folder:boolean)=>request<{opened:boolean}>('open_export',{id:file.openId,folder});

/** 0.8.45 (UX-09): «Abrir» y «Abrir carpeta» junto al aviso de éxito de una exportación. */
export default function ExportOpenActions({file,className,onError}:{file:ExportedFile;className?:string;onError:(text:string)=>void}){
  const open=(folder:boolean)=>void openExported(file,folder).catch(error=>onError(error instanceof Error?error.message:String(error)));
  return <span className="export-open-actions" role="group" aria-label={`Abrir ${file.fileName}`}>
    {!file.folderOnly&&<button type="button" className={className} title={`Abrir ${file.fileName}`} onClick={()=>open(false)}>Abrir</button>}
    <button type="button" className={className} title={file.folderOnly?`Abrir la carpeta ${file.fileName}`:`Abrir la carpeta de ${file.fileName}`} onClick={()=>open(true)}>Abrir carpeta</button>
  </span>;
}
