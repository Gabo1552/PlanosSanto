import type {CutlistPiece} from './cutlistModel';
import {edgeOutline,OUTLINE_SIDES,type OutlineSide} from './edgeOutline';

const PAD=3;
/** 0.8.43: los lados con canto de una pieza, como en la planilla de corte: largo en horizontal, canto en trazo grueso.
 *  0.8.62: al lado dice qué canto lleva cada lado y, con `onEdit`, tocarlo abre el menú para cambiarlo. */
export default function EdgeOutlineMark({dimensions,piece,code,disabled,onEdit}:{dimensions:readonly number[];piece:CutlistPiece|undefined;code?:string;disabled?:boolean;onEdit?:(trigger:HTMLButtonElement)=>void}){
  const outline=edgeOutline(dimensions,piece),{width:w,height:h}=outline;
  const ends:Record<OutlineSide,[number,number,number,number]>={top:[PAD,PAD,PAD+w,PAD],bottom:[PAD,PAD+h,PAD+w,PAD+h],left:[PAD,PAD,PAD,PAD+h],right:[PAD+w,PAD,PAD+w,PAD+h]};
  const review=OUTLINE_SIDES.some(side=>outline.sides[side]==='review');
  const drawing=<><svg {...(onEdit?{'aria-hidden':true}:{role:'img','aria-label':outline.label})} width={w+PAD*2} height={h+PAD*2} viewBox={`0 0 ${w+PAD*2} ${h+PAD*2}`}>
      <rect className="piece-edges-board" x={PAD} y={PAD} width={w} height={h}/>
      {OUTLINE_SIDES.filter(side=>outline.sides[side]!=='none').map(side=>{const [x1,y1,x2,y2]=ends[side];return <line key={side} data-side={side} data-state={outline.sides[side]} className={`piece-edges-${outline.sides[side]}`} x1={x1} y1={y1} x2={x2} y2={y2}/>;})}
    </svg>
    <span className="piece-edge-names">{outline.lines.map(line=><span key={line.text} data-line={line.state}>{line.text}</span>)}{onEdit&&<span className="piece-edges-change">Cambiar</span>}</span></>;
  const shared={className:'piece-edges',title:outline.label,'data-edges':OUTLINE_SIDES.filter(side=>outline.sides[side]==='edge').join(' ')||'none','data-review':review||undefined};
  return onEdit?<button type="button" {...shared} aria-label={`Cambiar cantos de ${code}. ${outline.label}`} aria-haspopup="dialog" disabled={disabled} onClick={event=>{event.stopPropagation();onEdit(event.currentTarget);}}>{drawing}</button>:<div {...shared}>{drawing}</div>;
}
