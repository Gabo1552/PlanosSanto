import {useCallback,useEffect,useRef,useState} from 'react';
import type {Furniture} from '../../lib/model';
import type {CutlistPiece} from './cutlistModel';
import type {HardwareChoice,HardwareRoles} from './hardwareModel';
import type {HingeSide} from './hardwarePlacement';
import {pickHardware,type Pick,type PickResult,type PlaceRequest} from './hardwarePick';
import type {HardwareStatus} from './hardwareState';

// «Colocar tocando» (0.8.62): como pintar. La herramienta de SketchUp avisa qué pieza se tocó; acá se calcula qué lleva
// y se manda a colocar solo eso. Los clics se atienden de a uno, en orden.
type ToolEvent={active?:boolean;mode?:string;pick?:Pick|null;pickSequence?:number;error?:string|null};
type Options={furniture?:Furniture[];rows?:CutlistPiece[];sides:Record<string,HingeSide>;roles:HardwareRoles;
  chooseHardware:(pieceIds:string[],role:HardwareChoice|null)=>Promise<{roles:HardwareRoles}>;
  placeHardware:(furniture:PlaceRequest[])=>Promise<{placed:number;status:HardwareStatus[]}>;
  startPick:()=>Promise<unknown>;stopPick:()=>Promise<unknown>;
  onRoles:(roles:HardwareRoles)=>void;onPlaced:(status:HardwareStatus[])=>void};
export type HardwarePickState={active:boolean;busy:boolean;text:string;warning:string;error:string;ask:Extract<PickResult,{kind:'ask'}>|null;
  start:()=>Promise<void>;stop:()=>Promise<void>;answer:(role:'door'|'drawer')=>void};
const message=(value:unknown)=>value instanceof Error?value.message:String(value);

export function useHardwarePick(options:Options):HardwarePickState{
  const [active,setActive]=useState(false),[pending,setPending]=useState(0),[text,setText]=useState(''),[warning,setWarning]=useState(''),[error,setError]=useState(''),[ask,setAsk]=useState<HardwarePickState['ask']>(null);
  const latest=useRef(options);latest.current=options;
  const queue=useRef(Promise.resolve()),sequence=useRef(0),running=useRef(false);
  const say=(next:{text?:string;warning?:string;error?:string;ask?:HardwarePickState['ask']})=>{setText(next.text||'');setWarning(next.warning||'');setError(next.error||'');setAsk(next.ask||null);};
  const enqueue=useCallback((work:()=>Promise<void>)=>{
    setPending(count=>count+1);
    queue.current=queue.current.then(work).catch(value=>say({error:message(value)})).finally(()=>setPending(count=>count-1));
  },[]);
  const place=useCallback(async(pick:Pick,roles?:HardwareRoles)=>{
    const {furniture,rows,sides,roles:current,placeHardware,onPlaced}=latest.current;
    const result=pickHardware(pick,furniture||[],rows||[],sides,roles||current);
    if(result.kind==='ask')return say({ask:result});
    if(result.kind==='none')return say({error:result.text});
    const reply=await placeHardware([result.request]);onPlaced(reply.status);
    say({text:`${result.label}: ${result.text}. Ctrl+Z en SketchUp lo deshace.`,warning:result.warning});
  },[]);
  useEffect(()=>{
    const update=(event:Event)=>{
      const state=(event as CustomEvent<ToolEvent>).detail;
      if(!state||typeof state.active!=='boolean')return;
      const on=state.active&&state.mode==='hardware';
      running.current=on;setActive(on);
      if(!on)return;
      const next=state.pickSequence??0;
      if(state.pick&&next!==sequence.current){const pick=state.pick;enqueue(()=>place(pick));}
      sequence.current=next;
    };
    window.addEventListener('planos-santo-smart-paint',update);
    // Al salir de Herrajes la herramienta se apaga: sin esta pantalla nadie colocaría lo que se toca.
    return()=>{window.removeEventListener('planos-santo-smart-paint',update);if(running.current){running.current=false;void latest.current.stopPick().catch(()=>{});}};
  },[enqueue,place]);
  const start=async()=>{say({});sequence.current=0;try{await latest.current.startPick();running.current=true;setActive(true);}catch(value){say({error:message(value)});}};
  const stop=async()=>{running.current=false;setActive(false);say({});try{await latest.current.stopPick();}catch(value){say({error:message(value)});}};
  const answer=(role:'door'|'drawer')=>{
    if(!ask)return;
    const {pieceId,label}=ask;setAsk(null);
    enqueue(async()=>{const result=await latest.current.chooseHardware([pieceId],role);latest.current.onRoles(result.roles);await place({pieceId,name:label},result.roles);});
  };
  return {active,busy:pending>0,text,warning,error,ask,start,stop,answer};
}

/** Lo que pasó con la última pieza tocada y, si hace falta, la pregunta de qué es. */
export default function HardwarePickBar({pick}:{pick:HardwarePickState}){
  const {active,busy,text,warning,error,ask}=pick;
  if(!active&&!text&&!error&&!ask)return null;
  return <div className="hardware-pick" role="group" aria-label="Colocar tocando">
    {error?<p role="alert" className="hardware-pick-error">{error}</p>
    :<p role="status">{busy?'Colocando…':ask?ask.text:text||'Tocá una puerta o un frente de cajón en SketchUp.'}</p>}
    {ask&&!busy&&<span className="hardware-pick-ask"><button type="button" onClick={()=>pick.answer('door')}>Es una puerta</button><button type="button" onClick={()=>pick.answer('drawer')}>Es un frente de cajón</button></span>}
    {warning&&<p className="cutlist-warning">{warning}</p>}
    {active&&<button type="button" className="cutlist-link-button" onClick={()=>void pick.stop()}>Terminar</button>}
  </div>;
}
