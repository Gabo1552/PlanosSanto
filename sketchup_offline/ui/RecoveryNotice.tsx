import {offerText,recoveredText,type RecoveryCopy} from './recovery';

export type RecoveryState={copy:RecoveryCopy;/** Ya está aplicada en la ventana. */done:boolean;/** Falta aplicarla: no se pregunta nada. */auto?:boolean};
/** 0.8.69: lo que volvió solo, o lo que hay que decidir antes de traer. */
export default function RecoveryNotice({state,busy,onRecover,onDiscard,onClose}:{state:RecoveryState;busy:boolean;onRecover:()=>void;onDiscard:()=>void;onClose:()=>void}){
  const {copy,done}=state;
  return <div className="model-missing" role="status" aria-label="Cambios recuperados"><span>{done?recoveredText(copy):offerText(copy)}</span>
    <span className="model-missing-actions">{done?<><button type="button" onClick={onClose}>Entendido</button><button type="button" className="quiet" disabled={busy} onClick={onDiscard}>Descartar</button></>
      :<>{copy.kind==='absent'?<button type="button" onClick={onClose}>Entendido</button>:<button type="button" disabled={busy} onClick={onRecover}>Recuperar</button>}<button type="button" className="quiet" disabled={busy} onClick={onDiscard}>{copy.kind==='other'?'No son de este archivo':'Descartar'}</button></>}</span>
  </div>;
}
