import type {CutlistPiece} from './cutlistModel';
import {edgeNamesText,edgeOutline,OUTLINE_SIDES,type OutlineSide} from './edgeOutline';

const PAD=3;
/** 0.8.43: los lados con canto de una pieza, como en la planilla de corte: largo en horizontal, canto en trazo grueso. */
export default function EdgeOutlineMark({dimensions,piece}:{dimensions:readonly number[];piece:CutlistPiece|undefined}){
  const outline=edgeOutline(dimensions,piece);
  if(!outline)return null;
  const {width:w,height:h}=outline,text=edgeNamesText(outline.names);
  const ends:Record<OutlineSide,[number,number,number,number]>={top:[PAD,PAD,PAD+w,PAD],bottom:[PAD,PAD+h,PAD+w,PAD+h],left:[PAD,PAD,PAD,PAD+h],right:[PAD+w,PAD,PAD+w,PAD+h]};
  return <div className="piece-edges" data-edges={OUTLINE_SIDES.filter(side=>outline.sides[side]==='edge').join(' ')||'none'}>
    <svg role="img" aria-label={outline.label} width={w+PAD*2} height={h+PAD*2} viewBox={`0 0 ${w+PAD*2} ${h+PAD*2}`}>
      <title>{outline.label}</title>
      <rect className="piece-edges-board" x={PAD} y={PAD} width={w} height={h}/>
      {OUTLINE_SIDES.filter(side=>outline.sides[side]!=='none').map(side=>{const [x1,y1,x2,y2]=ends[side];return <line key={side} data-side={side} data-state={outline.sides[side]} className={`piece-edges-${outline.sides[side]}`} x1={x1} y1={y1} x2={x2} y2={y2}/>;})}
    </svg>
    <span className="piece-edge-names" title={text.full||undefined}>{text.short||(OUTLINE_SIDES.some(side=>outline.sides[side]==='edge')?'Con canto':OUTLINE_SIDES.some(side=>outline.sides[side]==='unknown')?'Canto sin leer':'Sin canto')}</span>
  </div>;
}
