import {Matrix4} from 'three';
import {describe,expect,it} from 'vitest';
import {box} from '../lib/demo';
import {importDocument,type Furniture,type ManualHardware,type RawDocument,type RawNode} from '../lib/model';
import {furnitureHardware,hardwareQuantity} from '../sketchup_offline/ui/a4Hardware';
import {cutlistCsv} from '../sketchup_offline/ui/cutlistModel';
import {computeHardware,hardwareTotals,manualLines,matchFicha,runnerName,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {buildObra} from '../sketchup_offline/ui/obra';
import {cutPiece,data,project} from './fixtures/hardwareFixture';

// 0.8.50: correderas siempre por par y en un renglón, y su largo limitado por la caja del cajón. Muebles SINTÉTICOS.
const ficha=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});
const catalog=[ficha('c500','Corredera telescópica 500 mm'),ficha('bis','Bisagra codo 0'),ficha('tor','Tornillo para corredera')];
const withManual=(hardware:ManualHardware[])=>project().map(f=>f.id==='101'?{...f,hardware}:f);
const runner:ManualHardware={id:'m1',name:'Corredera telescópica 500 mm',quantity:1,catalogId:'c500'};

describe('0.8.50 · correderas por par y en un renglón',()=>{
  it('reconoce una corredera por el nombre, no lo que solo la menciona',()=>{
    for(const name of ['Corredera telescópica 450 mm','CORREDERAS 500','Par de correderas telescópicas 400 mm','Juego correderas','Blum corredera 450','Corredera oculta con freno','Guía corredera 450','Riel corredera 450'])expect([name,runnerName(name)]).toEqual([name,true]);
    for(const name of ['Tornillo para corredera','Tornillo corredera','Soporte de corredera','Tope p/ corredera','Puerta corredera','Corredera para puerta placard','Bisagra','Tirador'])expect([name,runnerName(name)]).toEqual([name,false]);
  });
  it('la ficha de un accesorio de corredera no nombra la corredera calculada',()=>{
    expect(matchFicha([...catalog,ficha('t5','Tornillo para corredera 500')],'runner',500).ficha?.id).toBe('c500');
  });
  it('la agregada a mano va por par, con ficha o con nombre libre, sin cambiar la cantidad',()=>{
    const rows:ManualHardware[]=[runner,{id:'m2',name:'Corredera oculta',quantity:2},{id:'m3',name:'Tornillo para corredera',quantity:24,catalogId:'tor'}];
    expect(manualLines(rows,catalog).map(l=>[l.name,l.quantity,l.unit])).toEqual([['Corredera telescópica 500 mm',1,'par'],['Corredera oculta',2,'par'],['Tornillo para corredera',24,'u']]);
  });
  it('en la hoja A4 la misma ficha es un solo renglón con la suma',()=>{
    const f=withManual([runner,{id:'m2',name:'Tornillo',quantity:8}])[0];
    expect(furnitureHardware(f,{catalog}).map(l=>[l.name,hardwareQuantity(l),l.manual])).toEqual([['Corredera telescópica 500 mm','3 pares',false],['Tirador','2 u',false],['Tornillo','8 u',true]]);
    const door={...project()[1],hardware:[{id:'m1',name:'Bisagra codo 0',quantity:2,catalogId:'bis'}]};
    expect(furnitureHardware(door,{catalog}).map(l=>[l.name,hardwareQuantity(l)])).toEqual([['Bisagra codo 0','9 u'],['Tirador','2 u']]);
  });
  it('el CSV y el paquete de obra usan la misma unidad para el mismo SKU',()=>{
    const furniture=withManual([runner]),manual=manualLines(furniture[0].hardware,catalog).map(l=>({name:l.name,quantity:l.quantity,unit:l.unit,furnitureName:'M01 Bajo mesada',furnitureId:'101',sku:l.ficha?.sku}));
    const rows=cutlistCsv([],[],computeHardware(data(),furniture,catalog).lines,manual).trim().split('\r\n').map(line=>line.split(';')).filter(row=>row[14]==='C500');
    expect(rows.map(row=>[row[7],row[15]])).toEqual([['2','par'],['1','par']]);
    const obra=buildObra({version:'0.8.50',exportedAt:'2026-12-23T12:00:00.000Z',data:data(),furniture,catalog});
    expect(obra.muebles[0].herrajes?.filter(h=>h.sku==='C500').map(h=>[h.cantidad,h.unidad,h.origen])).toEqual([[2,'par',undefined],[1,'par','manual']]);
  });
  it('los totales cuentan herrajes, no renglones, y dan lo mismo por mueble que en conjunto',()=>{
    const all=computeHardware(data(),project(),catalog).lines;
    const each=project().flatMap(f=>computeHardware({pieces:data().pieces.filter(p=>p.furnitureId===f.id)},[f],catalog).lines);
    expect(hardwareTotals(all,[])).toEqual(['7 bisagras','2 pares de correderas','4 tiradores']);
    expect(hardwareTotals([],[])).toEqual([]);
    // La corredera y la bisagra agregadas a mano suman a las suyas; lo demás también va por unidades (0.8.51).
    const manual=manualLines([runner,{id:'m2',name:'Bisagra codo 0',quantity:2,catalogId:'bis'},{id:'m3',name:'Tornillo',quantity:200}],catalog);
    expect(hardwareTotals(all,manual)).toEqual(['9 bisagras','3 pares de correderas','4 tiradores','200 agregados a mano']);
    expect(hardwareTotals(each,manual)).toEqual(hardwareTotals(all,manual));
  });
});

// Cajonera SINTÉTICA de 600 × 518 × 720. Cada cajón: frente de 596 × 236 y caja con laterales de `side` mm de largo.
type Drawer={z:number;side:number;grouped:boolean;names?:[string,string,string]};
const at=(x:number,y:number,z:number)=>new Matrix4().makeTranslation(x,y,z);
function cabinet(drawers:Drawer[],extra:(node:(id:string,name:string,size:[number,number,number],p:[number,number,number])=>RawNode)=>RawNode[]=()=>[]){
  const names=new Map<string,string>();
  const node=(id:string,name:string,size:[number,number,number],p:[number,number,number]):RawNode=>{names.set(id,name);return {id,name,kind:'component',definition:id,transform:at(...p).toArray(),mesh:box(...size),children:[]};};
  const children:RawNode[]=[node('9/1','Lateral',[18,500,720],[0,0,0]),node('9/2','Lateral',[18,500,720],[582,0,0]),...extra(node)];
  drawers.forEach(({z,side,grouped,names:[front,left,right]=['Frente de cajón','Lateral cajón','Lateral cajón']},index)=>{
    const id=`9/${10+index}`,base=grouped?id:`9/${10+index*10}`,key=(n:number)=>grouped?`${id}/${n}`:`${base}${n}`;
    const parts=[node(key(1),front,[596,18,236],[2,-18,z]),node(key(2),left,[18,side,150],[27,0,z+30]),node(key(3),right,[18,side,150],[555,0,z+30])];
    if(grouped)children.push({id,name:'Cajón',kind:'group',transform:at(0,0,0).toArray(),children:parts});else children.push(...parts);
  });
  const doc:RawDocument={version:1,units:'mm',name:'Cajonera SINTÉTICA',furniture:[{id:'9',name:'Cajonera',kind:'group',transform:at(0,0,0).toArray(),children}]};
  const furniture=importDocument(doc,'sketchup-ruby').furniture.map((f):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference:{upAxis:2,frontAxis:1,frontSign:-1,confirmed:true}}}));
  const pieces=furniture[0].pieces.map(p=>cutPiece([p.id],{name:names.get(p.id)!,furnitureId:'9',furnitureName:'Cajonera'}));
  return {furniture,pieces};
}
const lengths=({furniture,pieces}:ReturnType<typeof cabinet>,roles={})=>computeHardware({pieces},furniture,[],roles).lines.filter(l=>l.kind==='runner').map(l=>[l.lengthMm,l.quantity]);

describe('0.8.50 · el largo de la corredera no supera la caja del cajón',()=>{
  it('con laterales más cortos que lo que permite el mueble, entra la corredera de la caja',()=>{
    expect(lengths(cabinet([{z:20,side:300,grouped:true}]))).toEqual([[300,1]]);
    expect(lengths(cabinet([{z:20,side:399,grouped:true}]))).toEqual([[350,1]]);
    // Sueltos en el mueble (sin grupo de cajón), por el nombre de los laterales.
    expect(lengths(cabinet([{z:20,side:300,grouped:false}]))).toEqual([[300,1]]);
  });
  it('una caja más larga no alarga la corredera: manda la profundidad del mueble (518 − 50)',()=>{
    expect(lengths(cabinet([{z:20,side:450,grouped:true}]))).toEqual([[450,1]]);
    expect(lengths(cabinet([{z:20,side:500,grouped:true}]))).toEqual([[450,1]]);
  });
  it('cada cajón mide su propia caja y la cantidad no cambia; en 3D cada uno va con su largo',()=>{
    const model=cabinet([{z:20,side:300,grouped:true},{z:260,side:450,grouped:true},{z:490,side:350,grouped:false}]);
    expect(lengths(model)).toEqual([[300,1],[350,1],[450,1]]);
    const plan=planFurniture(model.furniture[0],model.pieces);
    expect(plan.placements.filter(p=>p.side==='left').map(p=>[p.pieceId,p.lengthMm])).toEqual(expect.arrayContaining([['9/10/1',300],['9/11/1',450],['9/301',350]]));
  });
  it('sin laterales que medir queda la regla por la profundidad del mueble',()=>{
    // Un solo lateral, o laterales sin nombre de cajón sueltos en el mueble: no se adivina.
    const one=cabinet([{z:20,side:300,grouped:true}]);one.furniture[0]={...one.furniture[0],pieces:one.furniture[0].pieces.filter(p=>p.id!=='9/10/3')};
    expect(lengths(one)).toEqual([[450,1]]);
    expect(lengths(cabinet([{z:20,side:300,grouped:false,names:['Frente de cajón','Tablero','Tablero']}]))).toEqual([[450,1]]);
    // En el grupo del cajón, los dos costados se reconocen aunque no digan cajón.
    expect(lengths(cabinet([{z:20,side:300,grouped:true,names:['Frente','Tablero','Tablero']}]),{'9/10/1':'drawer'})).toEqual([[300,1]]);
  });
  it('la «Del Caj» de una caja sin frente aparte también mide sus laterales',()=>{
    const model=cabinet([],node=>[node('9/21','Del Caj',[510,18,150],[45,0,50]),node('9/22','Lat Caj',[18,350,150],[27,0,50]),node('9/23','Lat Caj',[18,350,150],[555,0,50])]);
    expect(lengths(model)).toEqual([[350,1]]);
  });
  it('si en la caja no entra ni la más corta, el par sigue contado, sin largo y con un aviso',()=>{
    const model=cabinet([{z:20,side:250,grouped:true}]),result=computeHardware({pieces:model.pieces},model.furniture);
    expect(result.lines.map(l=>[l.name,l.quantity,l.warning])).toEqual([['Par de correderas telescópicas (largo a definir: no entra la de 300 mm)',1,'Sin largo de corredera'],['Tirador',1,'Sin ficha en la biblioteca']]);
    expect(result.notes).toEqual(['Frente de cajón (Cajonera): la caja mide 250 mm de largo y no entra una corredera de 300 mm.']);
  });
});
