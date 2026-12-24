import {useMemo,useState} from 'react';
import {plural,rowDimensions} from './workshopRules';
import {REASONS} from './modelControl';
import type {OutsidePiece,ProjectBoard} from './SheetOptimizationView';
import type {Catalog,OrderPlan} from './WorkshopPanel';
import {compareSent,dayText,noComparisonText,summaryText,type NowOrder,type Sent,type SentPiece} from './sentOrders';
import './pieceControl.css';
import './sentChanges.css';

type Data={plan:OrderPlan;catalog:Catalog;boards:ProjectBoard[];outside:OutsidePiece[]};
/** Las piezas de hoy como saldrían en el TXT: las mismas medidas y los mismos cantos. */
function nowOrder({plan,catalog,boards,outside}:Data):NowOrder{
  const rows=new Map(plan.rows.map(row=>[row.id,row]));
  const pieceOf=(id:string):SentPiece[]=>{const row=rows.get(id),geometry=plan.geometry[id],size=row&&geometry&&rowDimensions(row,geometry);
    return row&&size?[{id,code:plan.codes?.[id]||'',name:row.detail,base:size[0],height:size[1],edges:row.edgeMap.map(role=>role===1?row.principalId:role===2?row.secondaryId:null)}]:[];};
  return {boards:boards.map(({key,name,sku,thicknessMm,grain,rowIds})=>({key,name,sku,thicknessMm,grain,pieces:rowIds.flatMap(pieceOf)})),
    outside:outside.map(item=>({id:item.id,reason:REASONS[item.reason]})),edgeNames:Object.fromEntries(catalog.items.filter(item=>item.kind==='edge').map(item=>[item.id,item.name]))};
}
const codesText=(codes:string[])=>codes.length>4?`${codes.slice(0,3).join(', ')} y ${codes.length-3} más`:codes.join(', ');

/** 0.8.56: qué cambió desde el último TXT de cada placa. Una línea siempre a la vista; las piezas, a un clic. */
export default function SentChanges({sent,data}:{sent:Sent;data:Data}){
  const [open,setOpen]=useState(false),result=useMemo(()=>compareSent(sent,nowOrder(data)),[sent,data]);
  const blocked=noComparisonText(sent);
  if(blocked)return <p className="piece-control sent-changes" role="status">{blocked}</p>;
  if(!result.sentBoards)return null;
  const changed=result.boards.length>0,notes=[
    result.renamed?`${plural(result.renamed,'nombre o código cambió','nombres o códigos cambiaron')}: no cambia el pedido.`:'',
    result.outside?`${plural(result.outside,'pieza mandada no se compara: su mueble no está','piezas mandadas no se comparan: sus muebles no están')} en la guía.`:'',
    result.unsent.length?`Sin TXT todavía: ${result.unsent.join(', ')}.`:'',
    sent.unsaved?'Guardá el modelo para no perder esta comparación.':''].filter(Boolean);
  return <section className={`piece-control sent-changes${changed?' is-short':''}`} aria-label="Cambios desde el TXT">
    <p className="piece-control-line"><strong role="status">{summaryText(result)}</strong>
      {changed&&<button type="button" aria-expanded={open} aria-controls="sent-changes-list" onClick={()=>setOpen(!open)}>{open?'Ocultar los cambios':'Ver qué cambió'}</button>}</p>
    {notes.length>0&&<p className="sent-changes-notes">{notes.join(' ')}</p>}
    {changed&&<div id="sent-changes-list" className="piece-control-list" tabIndex={open?0:undefined} role="group" aria-label="Cambios por placa" hidden={!open}>{open&&<table>
      <thead><tr><th scope="col">Pieza</th><th scope="col">Qué pasó</th><th scope="col">Detalle</th></tr></thead>
      {result.boards.map(board=><tbody key={board.key}>
        <tr className="sent-changes-board"><th scope="rowgroup" colSpan={3}><strong>{board.label}</strong> <span>TXT del {dayText(board.savedAt)}{board.notes.length>0&&`. ${board.notes.join(' ')}`}</span></th></tr>
        {board.rows.map(row=><tr key={JSON.stringify([row.tag,row.name,row.text])}><th scope="row">{row.name}{row.count>1&&` ×${row.count}`}{row.codes.length>0&&<span className="sent-changes-codes"> {codesText(row.codes)}</span>}</th><td data-label="Qué pasó">{row.tag}</td><td data-label="Detalle">{row.text}</td></tr>)}
      </tbody>)}
    </table>}</div>}
  </section>;
}
