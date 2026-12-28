import {describe,expect,it} from 'vitest';
import {ExtrudeGeometry,Matrix4,Path,Shape} from 'three';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Furniture,RawNode} from '../lib/model';
import {listedMeasures} from '../lib/model';
import {physicalGroups,sheetGroups} from '../lib/pieceGroups';
import {createOfflinePdfPages,exportTableTsv,listRows,rowMeasures,type OrderReferences} from '../sketchup_offline/ui/pdf';
import {codePlan} from '../sketchup_offline/ui/names';
import {labelItems} from '../sketchup_offline/ui/labels';
import {cutsShort,projectWithCutSides,withCutSides} from '../sketchup_offline/ui/cutSides';
import {shelfPlan} from '../lib/shelfHoles';
import {bajo,board,furnitureOf,jobOf,placard,vestidor} from './fixtures/armadoFixture';

// 0.8.58 · Planos: orden de Largo y Ancho con veta, recortes en otro lugar, placa en la continuación. Muebles SINTÉTICOS; no es SketchUp.
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
async function text(project:ReturnType<typeof jobOf>,references?:OrderReferences){
  const {bytes,pages}=await createOfflinePdfPages(project,regular,mono,undefined,references),dir=mkdtempSync(join(tmpdir(),'ps-0858-'));
  try{const path=join(dir,'hoja.pdf');writeFileSync(path,bytes);const read=(args:string[])=>execFileSync('pdftotext',['-raw',...args,path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
    return {all:read([]),pages:pages.map((p,i)=>({label:p.label,text:read(['-f',String(i+1),'-l',String(i+1)])}))};}finally{rmSync(dir,{recursive:true,force:true});}
}
const cajonera=()=>furnitureOf('CJ','Cajonera M5',[
  board('CJ/li','Lateral',[18,500,700],[0,0,0]),board('CJ/ld','Lateral',[18,500,700],[582,0,0]),board('CJ/piso','Piso',[564,500,18],[18,0,0]),board('CJ/techo','Techo',[564,500,18],[18,0,682]),
  board('CJ/f1','Frente cajón',[596,18,200],[2,-18,20]),
]);

describe('Largo y Ancho en el orden del corte',()=>{
  const cuts=new Map([['CJ/f1',{lengthMm:200}],['CJ/li',{lengthMm:700}],['CJ/piso',{lengthMm:564}]]);
  it('un frente de 596 × 200 con la veta vertical se escribe 200 × 596; el resto no cambia y la geometría tampoco',async()=>{
    const f=cajonera(),turned=withCutSides(f,cuts),front=turned.pieces.find(p=>p.id==='CJ/f1')!;
    expect(front.dimensions).toEqual([596,200,18]);expect(listedMeasures(front)).toEqual([200,596,18]);
    expect(turned.pieces.filter(p=>p.grainShort).map(p=>p.id)).toEqual(['CJ/f1']);
    const job=projectWithCutSides(jobOf(f),cuts);
    expect(exportTableTsv(job).text).toContain('Frente cajón\t200\t596\t18\t1');
    expect((await text(jobOf(f))).all).toContain('Frente cajón 596 200 18 1');
    expect((await text(job)).all).toContain('Frente cajón 200 596 18 1');
    expect(labelItems(job).find(i=>i.pieceId==='CJ/f1')!.measures).toEqual([200,596,18]);
    // Los códigos se siguen repartiendo por la medida mayor.
    const plan=(own:Furniture)=>codePlan(own.pieces,{saved:[],renumber:true});
    expect(plan(turned).map(r=>r.after+r.id)).toEqual(plan(f).map(r=>r.after+r.id));
    expect(plan(turned).find(r=>r.id==='CJ/f1')!.dimensions).toEqual([200,596,18]);
  });
  it('sin lectura, con medidas iguales o sin cambios devuelve el mismo mueble',()=>{
    const f=cajonera();expect(withCutSides(f,undefined)).toBe(f);expect(withCutSides(f,new Map([['CJ/li',{lengthMm:700}]]))).toBe(f);
    expect(cutsShort([500,500,18],{lengthMm:500})).toBe(false);
  });
  it('manda el pedido cuando la fila lo tiene, y no si es de otras medidas',()=>{
    const piece=cajonera().pieces.find(p=>p.id==='CJ/f1')!,order=(base:number,height:number)=>({text:'R',board:'R',edgeMap:[0,0,0,0],base,height});
    expect(rowMeasures(piece,order(200,596))).toEqual([200,596,18]);expect(rowMeasures({...piece,grainShort:true},order(596,200))).toEqual([596,200,18]);
    expect(rowMeasures({...piece,grainShort:true},order(720,450))).toEqual([200,596,18]);
  });
});

/** Un estante de 958 × 540 × 18 dibujado aparte, con los recortes que se piden (x, y, ancho, fondo). */
function shelf(id:string,z:number,cuts:[number,number,number,number][],turn=new Matrix4()):RawNode{
  const shape=new Shape([[0,0],[958,0],[958,540],[0,540]].map(([x,y])=>({x,y})) as never);
  for(const [x,y,w,d] of cuts){const hole=new Path();hole.moveTo(x,y);hole.lineTo(x+w,y);hole.lineTo(x+w,y+d);hole.lineTo(x,y+d);hole.closePath();shape.holes.push(hole);}
  const g=new ExtrudeGeometry(shape,{depth:18,bevelEnabled:false}),at=g.getAttribute('position'),index=new Map<string,number>(),vertices:[number,number,number][]=[],order:number[]=[];
  for(let i=0;i<at.count;i++){const v:[number,number,number]=[at.getX(i),at.getY(i),at.getZ(i)],key=v.map(n=>n.toFixed(4)).join();let own=index.get(key);if(own===undefined){own=vertices.length;index.set(key,own);vertices.push(v);}order.push(own);}
  const triangles=Array.from({length:order.length/3},(_,i)=>order.slice(i*3,i*3+3) as [number,number,number]);
  return {id,name:'Estante',kind:'component',definition:id,transform:new Matrix4().makeTranslation(0,0,z).multiply(turn).toArray(),mesh:{vertices,triangles},children:[]};
}
describe('piezas con recorte',()=>{
  const counts=(...shelves:RawNode[])=>{const f=furnitureOf('ES','Estantes',shelves);return {sheet:sheetGroups(f).map(g=>g.flat().length),names:physicalGroups(f).map(g=>g.flat().length),rows:listRows(f).map(r=>r.piece.quantity)};};
  const half=new Matrix4().makeTranslation(958,540,0).multiply(new Matrix4().makeRotationZ(Math.PI));
  it('el mismo recorte en otro lugar es otra pieza; en el mismo lugar, la misma',()=>{
    expect(counts(shelf('a',0,[[100,300,120,80]]),shelf('b',300,[[600,300,120,80]]))).toEqual({sheet:[1,1],names:[1,1],rows:[1,1]});
    expect(counts(shelf('a',0,[[100,300,120,80]]),shelf('b',300,[[100,300,120,80]]))).toEqual({sheet:[2],names:[2],rows:[2]});
    // 20 mm de diferencia ya no encastran en el mismo caño.
    expect(counts(shelf('a',0,[[100,300,120,80]]),shelf('b',300,[[120,300,120,80]])).sheet).toEqual([1,1]);
  });
  it('dibujada girada media vuelta sigue siendo la misma pieza',()=>{
    expect(counts(shelf('a',0,[[100,300,120,80]]),shelf('b',300,[[738,160,120,80]],half)).sheet).toEqual([2]);
  });
  it('dos recortes que se compensan alrededor del mismo centro también se distinguen',()=>{
    expect(counts(shelf('a',0,[[100,230,80,80],[778,230,80,80]]),shelf('b',300,[[300,230,80,80],[578,230,80,80]])).sheet).toEqual([1,1]);
    expect(counts(shelf('a',0,[[100,230,80,80],[778,230,80,80]]),shelf('b',300,[[100,230,80,80],[778,230,80,80]])).sheet).toEqual([2]);
  });
  it('una cazoleta de 35 corrida se distingue; un tablero liso sigue juntándose',()=>{
    expect(counts(shelf('a',0,[[100,5,35,35]]),shelf('b',300,[[500,5,35,35]])).sheet).toEqual([1,1]);
    expect(counts(shelf('a',0,[]),shelf('b',300,[],half)).sheet).toEqual([2]);
  });
});

describe('la hoja que sigue dice la placa',()=>{
  it('con placa y cantos, las filas que pasan a la hoja 1b van bajo su placa',async()=>{
    const f=vestidor(),keep=f.pieces.slice(0,30);f.pieces=keep;
    const references:OrderReferences=Object.fromEntries(keep.map((p,i)=>[p.id,{text:i%2?'ROB-18 / 18 mm':'BCO-18 / 18 mm',board:i%2?'ROB-18 / 18 mm':'BCO-18 / 18 mm',edgeMap:[1,0,0,0],principal:'ABS',base:p.dimensions[0],height:p.dimensions[1],lot:i%2?2:1}]));
    let found=false;
    for(let n=keep.length;n>=8&&!found;n--){
      const job=jobOf({...f,pieces:keep.slice(0,n)}),{pages}=await text(job,references);
      const next=pages.find(p=>p.text.includes('LISTADO DE PIEZAS · CONTINUACIÓN'));if(!next)continue;
      found=true;expect(next.text).toMatch(/Placa: (?:BCO|ROB)-18 \/ 18 mm · \d+ piezas?/);expect(next.text).not.toContain('Sigue el listado');
    }
    expect(found).toBe(true);
  },60000);
});

describe('avisos de estantes con el mismo código',()=>{
  it('dos estantes P05 cuyos agujeros casi se tocan se nombran por su altura',()=>{
    const f=placard();f.shelfHoles={stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:[{pieceId:'PL/ea0',up:12,down:0},{pieceId:'PL/ea1',up:0,down:0}]};
    f.shelfHoles.stepMm=33;
    const said=shelfPlan(f,id=>id.startsWith('PL/ea')?'P05':id.split('/').pop()!).issues.map(i=>i.text).filter(t=>t.includes('casi encimados'));
    expect(said.length).toBeGreaterThan(0);expect(said[0]).toMatch(/P05 a 450 mm y P05 a 850 mm|P05 a 850 mm y P05 a 450 mm/);
  });
  it('la hoja dice desde dónde se mide',async()=>{
    const f=bajo();f.shelfHoles={stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:[{pieceId:'BM/e1',up:2,down:2}]};
    const {all}=await text(jobOf(f));expect(all).toContain('Alturas desde el canto de abajo de cada pieza');expect(all).toContain('FRENTE');
  });
});
