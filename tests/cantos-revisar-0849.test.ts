import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe,expect,it} from 'vitest';
import {createDemo} from '../lib/demo';
import {createOfflinePdf,edgeCode,edgesToReview,exportTableTsv,listRows,type OrderReference,type OrderReferences} from '../sketchup_offline/ui/pdf';
import {edgeReviews,untypedEdgeNames,type CutlistEdge,type CutlistPiece} from '../sketchup_offline/ui/cutlistModel';

// 0.8.49: un «0» impreso quiere decir «sin canto». Lo que no se sabe sale con «?» en el PDF y con «Revisar» en Piezas.
const base:OrderReference={text:'',board:'MEL-18 / 18 mm',edgeMap:[1,0,0,0],principal:'ABS-A',secondary:null,base:700,height:450};
function printed(references:OrderReferences){
  const project=createDemo();project.furniture=[project.furniture[0]];const f=project.furniture[0];f.pieces=f.pieces.slice(0,2).map((p,i)=>({...p,name:['Lateral','Tapa'][i]}));
  f.presentation={guide:{mode:'exterior',hiddenPieceIds:[],sharedCamera:true,observations:''}};
  return {project,f,references:Object.fromEntries(Object.values(references).map((r,i)=>[f.pieces[i].id,r]))};
}
async function pdfText(references:OrderReferences){
  const {project,references:order}=printed(references),dir=mkdtempSync(join(tmpdir(),'planos-revisar-'));
  try{
    const path=join(dir,'guia.pdf');
    writeFileSync(path,await createOfflinePdf(project,readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf'),undefined,order));
    return execFileSync('pdftotext',['-raw',path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
  }finally{rmSync(dir,{recursive:true,force:true});}
}

describe('Planos A4: un canto que no se sabe no sale como «0»',()=>{
  it('marca el lado con «?», con su leyenda; el resto de los ceros sigue igual',async()=>{
    expect(edgeCode({...base,reviewSides:[1,3]})).toBe('1·?·0·?');expect(edgeCode(base)).toBe('1·0·0·0');
    const marked=await pdfText({a:{...base,reviewSides:[1]},b:base});
    expect(marked).toContain('1·?·0·0');expect(marked).toContain('1·0·0·0');
    expect(marked).toContain('0 = sin canto · ? = canto sin vincular o sin leer, revisar');
    const plain=await pdfText({a:base,b:base});expect(plain).toContain('0 = sin canto');expect(plain).not.toContain('?');
  });
  it('un lado con canto nunca lleva «?» aunque la marca llegue mal, y la tabla copiada dice lo mismo que la hoja',()=>{
    expect(edgeCode({...base,reviewSides:[0,9]})).toBe('1·0·0·0');
    const {project,references}=printed({a:{...base,reviewSides:[2]},b:base});
    expect(exportTableTsv(project,references).text).toContain('1·0·?·0');
  });
  it('dos piezas iguales, una con el canto sin resolver, no se juntan en una fila',()=>{
    const {f,project}=printed({}),[one]=f.pieces;f.pieces=[one,{...one,id:'otra',code:'P99'}];
    expect(listRows(f,{[one.id]:base,otra:base})).toHaveLength(1);
    expect(listRows(f,{[one.id]:base,otra:{...base,reviewSides:[1]}})).toHaveLength(2);
    expect(edgesToReview(project,{[one.id]:base,otra:{...base,reviewSides:[1,2]},ajena:{...base,reviewSides:[1]}})).toBe(2);
    expect(edgesToReview(project)).toBe(0);
  });
});

const edge=(side:CutlistEdge['side'],extra:Partial<CutlistEdge>={}):CutlistEdge=>({side,status:'none',lengthMm:700,...extra});
const piece=(edges:CutlistEdge[],extra:Partial<CutlistPiece>={})=>({id:'a',ids:['a'],code:'',codes:[],name:'Lateral',furnitureId:'1',furnitureName:'Bajo',quantity:1,lengthMm:700,widthMm:450,thicknessMm:18,rectangular:true,mirrored:false,material:null,sectionKey:'x',edges,strips:[],grain:null,notes:[],...extra}) as CutlistPiece;
describe('Piezas: la marca «Revisar» de la fila',()=>{
  it('nombra el lado, el material y el motivo',()=>{
    const unknown=(side:CutlistEdge['side'],reason:string,paintedNames?:string[])=>edge(side,{status:'unknown',reason:reason as CutlistEdge['reason'],paintedNames});
    expect(edgeReviews(piece([unknown('arr','untyped',['Blanco Nature']),edge('aba'),edge('izq'),edge('der')]))).toEqual(['Revisar largo superior: Blanco Nature (no es de tipo canto)']);
    expect(edgeReviews(piece([unknown('arr','partial',['Canto A','Canto B']),unknown('aba','board',['Roble']),unknown('izq','painted',['Canto A']),unknown('der','shape')]))).toEqual([
      'Revisar largo superior: Canto A · Canto B (canto en una parte del lado, o más de uno)','Revisar largo inferior: Roble (es otra placa)','Revisar ancho izquierdo: Canto A (no se pudo tomar para Maderera)','Revisar ancho derecho: canto sin leer']);
    // Así llega de Ruby un lado pintado con otra placa: sin canto para Maderera, con su motivo.
    expect(edgeReviews(piece([edge('arr',{reason:'board',paintedNames:['Roble']}),edge('aba'),edge('izq'),edge('der')]))).toEqual(['Revisar largo superior: Roble (es otra placa)']);
    // El mismo caso en varios lados es una sola marca.
    expect(edgeReviews(piece((['arr','aba','izq','der'] as const).map(side=>unknown(side,'untyped',['Blanco']))))).toEqual(['Revisar los 4 lados: Blanco (no es de tipo canto)']);
    expect(edgeReviews(piece((['arr','aba','izq','der'] as const).map(side=>unknown(side,'scan'))))).toEqual(['Revisar los 4 lados: canto sin leer']);
  });
  it('sin pintar, del mismo material que la placa o con canto no se marca; el canto de una pieza con calados tampoco',()=>{
    const quiet=[edge('arr',{status:'unknown',reason:'unpainted'}),edge('aba',{status:'unknown',reason:'same'}),edge('izq',{status:'catalog',name:'ABS'}),edge('der',{status:'observed',name:'Suelto'})];
    expect(edgeReviews(piece(quiet))).toEqual([]);
    expect(edgeReviews(piece([edge('arr',{status:'unknown',reason:'painted',paintedNames:['ABS']})],{rectangular:false}))).toEqual([]);
    expect(edgeReviews({...piece([]),edges:undefined as unknown as CutlistEdge[]})).toEqual([]);
  });
  it('los materiales del aviso son solo los que no son de tipo canto, sin repetir',()=>{
    const painted=(name:string,reason:CutlistEdge['reason'])=>piece([edge('arr',{status:'unknown',reason,paintedNames:[name]})]);
    expect(untypedEdgeNames([painted('Zeta','untyped'),painted('Blanco','untyped'),painted('Blanco','untyped'),painted('ABS','partial')])).toEqual(['Blanco','Zeta']);
  });
});
