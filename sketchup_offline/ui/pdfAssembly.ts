// 0.8.70: hoja de armado, última del mueble y solo si se pide en Opciones: qué canto se atornilla contra cada tablero, con
// cuántos tornillos, de qué largo y a qué distancia de las puntas. Las cuentas son de screws.ts, las mismas de la compra.
import type {PDFPage} from 'pdf-lib';
import {plainMm,type Furniture} from '../../lib/model';
import {piecePlaces} from '../../lib/placement';
import {printedName} from '../../lib/pieceGroups';
import {AMOUNT_DEFAULTS} from './amounts';
import {computeHardware} from './hardwareModel';
import {pieceRows,type A4HardwareSource} from './a4Hardware';
import {measured} from '../../lib/shelfHoles';
import {band,line,linesFor,text,type Fonts,type Metrics} from './pdf';
import {AMBER,BOTTOM,FONT,GRAY,INK,INTRO,LEADING,LEFT,RULE,TITLE,TOP,WIDTH} from './pdfShelfHoles';
import {SCREW_RULES,screwPlan,screwsText,type ScrewJoint} from './screws';

export const ASSEMBLY_TITLE='ARMADO: TORNILLOS POR UNIÓN';
const MM=72/25.4,COLUMNS=3,GAP=7*MM,ROW=9,ROW_LEADING=11.5,COLUMN=(WIDTH-(COLUMNS-1)*GAP)/COLUMNS,NOTICES=5;
type Line={text:string[];value:string;detail:string};
type Block={title:string[];sub:string[];lines:Line[];height:number;more?:boolean};
export type AssemblyPage={intro:string[];columns:Block[][];notices:string[]};

const tenth=(value:number)=>Number(value.toFixed(1));
const detailOf=(j:ScrewJoint)=>j.kind==='plinth'?'desde adentro, por el piso':j.kind==='modules'?'repartidos':j.kind==='front'?'desde adentro del cajón, repartidos':j.kind==='desk'?j.count>SCREW_RULES.deskLong?`regrosado: ${SCREW_RULES.deskShort} por lado corto y ${SCREW_RULES.deskLong} por lado largo, con PUR y clavos`:'regrosado, con PUR y clavos':j.margin===SCREW_RULES.margin?'':`a ${plainMm(j.margin!)} de cada punta`;
/** Hojas de armado de un mueble, sin dibujarlas; ninguna si no se pidió. `code`: el que se imprime. */
export function assemblyPages(f:Furniture,fonts:Metrics,code:(id:string)=>string,{assembly=false,roles={},catalog=[],setups={},sides={},amounts=AMOUNT_DEFAULTS,handles}:A4HardwareSource={}):{pages:AssemblyPage[];notices:string[]}{
  if(!assembly)return {pages:[],notices:[]};
  const lines=computeHardware({pieces:pieceRows(f)},[f],catalog,roles,setups,sides,amounts.rails,handles).lines,plan=screwPlan(f,lines,roles,amounts),order=new Map(f.pieces.map((p,i)=>[p.id,i])),name=new Map(f.pieces.map(p=>[p.id,printedName(p.name)]));
  const codes=(ids:readonly string[])=>[...new Set(ids.map(code))].join(', '),notices=[
    ...(plan.oblique.length?[`${codes(plan.oblique)}: no está a escuadra del mueble; no se calculan sus uniones.`]:[]),
    ...(plan.thick.length?[`${codes(plan.thick)}: es de más de 18 mm; el tornillo de ${SCREW_RULES.assembly} casi no entra en la otra pieza. Usá uno más largo.`]:[]),
    ...(plan.thin.length?[`${[...new Set(plan.thin.map(pair=>pair.map(code).join(' con ')))].join(', ')}: dos placas finas pegadas; el tornillo de ${SCREW_RULES.sideBySide} atraviesa y no se contó. Usá uno más corto.`]:[]),
    ...(plan.skipped.length?[`${codes(plan.skipped)}: sin contar, por su nombre (mesada, vidrio y similares).`]:[])];
  if(!plan.joints.length)return {pages:[],notices:['Hoja de armado: no se encontraron uniones entre tableros. Revisá que las piezas se toquen en el modelo.',...notices]};
  // Un bloque por tablero que recibe los tornillos; dos laterales con las mismas uniones van juntos.
  const through=new Map<string,ScrewJoint[]>();
  for(const j of plan.joints)through.set(j.through,[...(through.get(j.through)||[]),j]);
  const blocks=new Map<string,{ids:string[];lines:Map<string,{joint:ScrewJoint;count:number}>}>();
  for(const [id,joints] of [...through].sort((a,b)=>order.get(a[0])!-order.get(b[0])!)){
    const rows=new Map<string,{joint:ScrewJoint;count:number}>();
    for(const joint of joints.sort((a,b)=>Number(a.kind!=='edge')-Number(b.kind!=='edge')||Math.min(...a.into.map(i=>order.get(i)!))-Math.min(...b.into.map(i=>order.get(i)!)))){
      const key=[joint.kind,codes(joint.into),joint.count,joint.screwMm,joint.margin].join('|'),same=rows.get(key);
      if(same)same.count++;else rows.set(key,{joint,count:1});
    }
    const key=JSON.stringify([code(id),[...rows].map(([k,r])=>[k,r.count]).sort()]),same=blocks.get(key);
    if(same)same.ids.push(id);else blocks.set(key,{ids:[id],lines:rows});
  }
  // Un código con dos bloques distintos: cada uno dice cuál es.
  const places=piecePlaces(f).pieces,seen=new Map<string,number>();for(const {ids} of blocks.values())seen.set(code(ids[0]),(seen.get(code(ids[0]))||0)+1);
  const spot=(id:string)=>{const at=places.get(id);return at?.height!==undefined?`a ${plainMm(tenth(at.height))} de la base`:at?.left===undefined?'':at.divider?`a ${plainMm(tenth(at.left))} de la izquierda`:at.left<=1?'lado izquierdo':'lado derecho';};
  const box=measured(f),spotOf=(ids:readonly string[])=>{
    const own=[...new Set(ids.map(spot))].filter(Boolean).join('; '),same=[...blocks.values()].filter(b=>code(b.ids[0])===code(ids[0])&&[...new Set(b.ids.map(spot))].filter(Boolean).join('; ')===own);
    if(same.length!==2||!box)return own;
    const deep=(list:readonly string[])=>Math.max(...list.map(id=>box.get(id)!.box.deep[1])),mine=deep(ids),other=deep(same.find(b=>b.ids!==ids)!.ids);
    return Math.abs(mine-other)<20?own:`${own}${own?', ':''}el de ${mine>other?'adelante':'atrás'}`;
  };
  const font=fonts.regular,wide=(s:string)=>font.widthOfTextAtSize(s,ROW);
  const all=[...blocks.values()].map(({ids,lines:rows}):Block=>{
    const title=linesFor(`${code(ids[0])} ${name.get(ids[0])}${ids.length>1?` ×${ids.length}`:''}`,COLUMN,font,TITLE),spots=seen.get(code(ids[0]))!>1?spotOf(ids):'',own=[...rows.values()].map(({joint,count}):Line=>{
      const value=`${joint.count} de ${joint.screwMm}${count>1?' c/u':''}`,into=joint.into.length>1?[...new Set(joint.into.map(id=>`${code(id)} ${name.get(id)}`))].join(', '):`${code(joint.into[0])} ${name.get(joint.into[0])}${count>1?` ×${count}`:''}`;
      return {text:linesFor(into,COLUMN-wide(value)-4*MM,font,ROW),value,detail:detailOf(joint)};
    });
    return {title,sub:spots?linesFor(spots[0].toLocaleUpperCase('es')+spots.slice(1),COLUMN,font,FONT):[],lines:own,height:0};
  });
  const lineHeight=(l:Line)=>l.text.length*ROW_LEADING+(l.detail?LEADING:0)+2,head=(b:Block)=>b.title.length*(TITLE+2)+b.sub.length*LEADING+3;
  const intro=linesFor(`Cada bloque es el tablero por donde pasa el tornillo; abajo, las piezas que se apoyan de canto contra él. A ${SCREW_RULES.margin} mm de cada punta salvo que diga otra cosa; si van 3, el otro al medio. En total: ${screwsText(plan)}${plan.totals.some(t=>t.lengthMm===SCREW_RULES.hardware)?` (los de ${SCREW_RULES.hardware}, para herrajes)`:''}. Mecha de 3 y avellanador de 8. El fondo fino va al final, con grampas.`,WIDTH-4*MM,font,INTRO);
  const printed=notices.slice(0,NOTICES).flatMap(s=>linesFor(s,WIDTH-4*MM,font,FONT));
  const full=(first:boolean)=>BOTTOM-TOP-intro.length*(INTRO+3)-4*MM-(first&&printed.length?(printed.length+1)*LEADING+2*MM:0);
  const pack=(cap:number):AssemblyPage[]=>{const pages:AssemblyPage[]=[];
  const room=(first:boolean)=>Math.min(cap,full(first));
  let columns:Block[][]=[[]],used=0;
  const next=()=>{used=0;if(columns.length<COLUMNS)columns.push([]);else{pages.push({intro,columns,notices:pages.length?[]:printed});columns=[[]];}};
  for(const block of all){
    // Un tablero con muchas uniones sigue en la columna de al lado, con su título.
    let left=[...block.lines],more=false;
    while(left.length){
      const free=room(!pages.length)-used-head(block);let height=0,fits=0;
      while(fits<left.length&&height+lineHeight(left[fits])<=free){height+=lineHeight(left[fits]);fits++;}
      if((!fits||(fits<left.length&&fits<3))&&used){next();continue;}
      const take=Math.max(1,fits),part=left.slice(0,take),own={title:block.title,sub:block.sub,lines:part,height:head(block)+part.reduce((sum,l)=>sum+lineHeight(l),0)+3*MM,more};
      columns[columns.length-1].push(own);used+=own.height;left=left.slice(take);more=true;
      if(left.length)next();
    }
  }
  pages.push({intro,columns,notices:pages.length?[]:printed});return pages;};
  // Si entra en una hoja, las tres columnas quedan parejas.
  let pages=pack(Infinity);
  if(pages.length===1){
    const tall=(b:Block)=>head(b)+b.lines.reduce((sum,l)=>sum+lineHeight(l),0)+3*MM;
    for(let cap=Math.max(...all.map(tall),all.reduce((sum,b)=>sum+tall(b),0)/COLUMNS);cap<full(true);cap+=6){const even=pack(cap);if(even.length===1){pages=even;break;}}
  }
  return {pages,notices};
}

export function drawAssembly(page:PDFPage,{intro,columns,notices}:AssemblyPage,fonts:Fonts){
  const font=fonts.regular;
  band(page,LEFT,WIDTH,ASSEMBLY_TITLE,fonts);
  let top=TOP;intro.forEach((s,i)=>text(page,s,LEFT+2*MM,top+i*(INTRO+3),INTRO,font,INK));top+=intro.length*(INTRO+3)+4*MM;
  if(notices.length){const at=BOTTOM-(notices.length+1)*LEADING;text(page,'PARA REVISAR ANTES DE ARMAR',LEFT+2*MM,at,FONT,font,AMBER);notices.forEach((s,i)=>text(page,s,LEFT+2*MM,at+(i+1)*LEADING,FONT,font));}
  columns.forEach((blocks,i)=>{
    const x=LEFT+i*(COLUMN+GAP);let y=top;
    for(const block of blocks){
      const start=y;
      block.title.forEach((s,k)=>{text(page,s,x,y,TITLE,font,INK);if(!k&&block.more)text(page,' (sigue)',x+font.widthOfTextAtSize(s,TITLE),y+2,FONT,font,GRAY);y+=TITLE+2;});
      for(const s of block.sub){text(page,s,x,y,FONT,font,GRAY);y+=LEADING;}
      line(page,x,y+1,x+COLUMN,y+1,INK,.7);y+=3;
      for(const row of block.lines){
        text(page,row.value,x+COLUMN-font.widthOfTextAtSize(row.value,ROW),y+1.5,ROW,font,INK);
        for(const s of row.text){text(page,s,x+1*MM,y+1.5,ROW,font,INK);y+=ROW_LEADING;}
        if(row.detail){text(page,row.detail,x+1*MM,y+.5,FONT,font,GRAY);y+=LEADING;}
        y+=2;line(page,x,y,x+COLUMN,y,RULE,.4);
      }
      y=start+block.height;
    }
  });
}
