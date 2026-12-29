import {Matrix4} from 'three';
import {describe,expect,it} from 'vitest';
import {box,createDemo,demoDocument} from '../lib/demo';
import {importDocument,type Furniture,type ManualHardware,type RawDocument,type RawNode} from '../lib/model';
import {parseObra} from '../lib/obra';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {cutlistCsv,type CutlistData,type CutlistPiece} from '../sketchup_offline/ui/cutlistModel';
import {editsFor,mergeGuide,type Guide} from '../sketchup_offline/ui/guide';
import {computeHardware,manualLines,sourceIds,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {shoppingCsv,shoppingList,type ShoppingFurniture} from '../sketchup_offline/ui/hardwareShopping';
import {buildObra} from '../sketchup_offline/ui/obra';
import {cutPiece} from './fixtures/hardwareFixture';

// 0.8.55 «Compra y armado»: herrajes para comprar. Muebles SINTÉTICOS con el frente hacia −Y, vertical Z, en mm.
type V=[number,number,number];
type Board={name:string;size:V;at:V};
const p=(name:string,size:V,at:V):Board=>({name,size,at});
/** Cuerpo de W × D × H: laterales, piso, tapa y fondo de 3 por detrás. */
const body=(W:number,D:number,H:number,z=0,back=D):Board[]=>[p('Lateral',[18,D,H],[0,0,z]),p('Lateral',[18,D,H],[W-18,0,z]),p('Piso',[W-36,D,18],[18,0,z]),p('Tapa',[W-36,D,18],[18,0,z+H-18]),p('Fondo',back===D?[W,3,H]:[W-36,3,H],[back===D?0:18,back,z])];
const front=(x:number,w:number,z:number,h:number,y=-18)=>p('Frente cajón',[w,18,h],[x,y,z]);
const door=(x:number,w:number,z=2,h=716,y=-18)=>p('Puerta',[w,18,h],[x,y,z]);
/** Caja de cajón de L de largo a 14 mm del cuerpo, con el nombre que se pida para sus tableros. */
const drawerBox=(x:number,w:number,z:number,h:number,L:number,names=['Lateral cajón','Trasera cajón'],y=0)=>[p(names[0],[15,L,h],[x+30,y,z]),p(names[0],[15,L,h],[x+w-45,y,z]),p(names[1],[w-90,15,h],[x+45,y+L-15,z])];
function build(id:string,name:string,parts:Board[],transform=new Matrix4()):Furniture{
  const children=parts.map((b,i):RawNode=>({id:`${id}/${i+1}`,name:b.name,kind:'component',definition:`d${i}`,transform:new Matrix4().makeTranslation(...b.at).toArray(),mesh:box(...b.size),children:[]}));
  const raw:RawDocument={version:1,units:'mm',name:'SINTÉTICO',furniture:[{id,name,kind:'group',transform:transform.toArray(),children}]};
  return {...importDocument(raw,'sketchup-ruby').furniture[0],naming:{moduleCode:'',bases:[],reference:{upAxis:2,frontAxis:1,frontSign:-1,confirmed:true}}};
}
const rows=(f:Furniture):CutlistPiece[]=>f.pieces.map(q=>cutPiece([q.id],{name:q.name,furnitureId:f.id,furnitureName:f.name,lengthMm:q.dimensions[0],widthMm:q.dimensions[1],thicknessMm:q.dimensions[2]}));
const compute=(f:Furniture,catalog:HardwareCatalogItem[]=[])=>computeHardware({pieces:rows(f)},[f],catalog);
const runners=(parts:Board[],transform?:Matrix4)=>compute(build('1','Mueble',parts,transform)).lines.filter(l=>l.kind==='runner').map(l=>[l.lengthMm,l.quantity]);
const count=(f:Furniture,kind:string)=>compute(f).lines.filter(l=>l.kind===kind).reduce((n,l)=>n+l.quantity,0);

describe('0.8.55 · largo de corredera según el cuerpo',()=>{
  const drawers=[front(2,596,2,236),front(2,596,242,236)];
  it('una mesada que sobresale no alarga la corredera',()=>{
    expect(runners([...body(600,480,720),...drawers])).toEqual([[450,2]]);
    const top=[...body(600,480,720),...drawers,p('Mesada',[640,620,30],[-20,-40,720])];
    expect(runners(top)).toEqual([[450,2]]);
    // Espejado y girado en planta, lo mismo.
    expect(runners(top,new Matrix4().makeRotationZ(1.1).multiply(new Matrix4().makeScale(-1,1,1)))).toEqual([[450,2]]);
  });
  it('un cajón detrás de una puerta se mide desde su frente: 422 mm libres, corredera de 400',()=>{
    expect(runners([...body(900,560,2100),door(2,447,2,2096),door(451,447,2,2096),front(20,860,100,200,120)])).toEqual([[400,1]]);
  });
  it('un fondo corrido hacia adentro acorta; donde no entra ninguna, el par sigue con el largo a definir y lo dice',()=>{
    expect(runners([...body(600,560,720,0,430),...drawers])).toEqual([[400,2]]);
    const f=build('1','Bajo',[...body(600,560,720,0,297),front(2,596,2,236)]),result=compute(f);
    expect(result.lines.filter(l=>l.kind==='runner').map(l=>[l.name,l.lengthMm,l.quantity])).toEqual([['Par de correderas telescópicas (largo a definir: no entra la de 300 mm)',null,1]]);
    expect(result.notes).toEqual(['Frente cajón (Bajo): detrás del frente quedan 297 mm y hacen falta 314 para una corredera de 300 mm.']);
  });
  it('sin los dos laterales a la vista decide la profundidad total, como antes',()=>{
    const parts=[...body(600,480,720),...drawers,p('Mesada',[600,620,30],[0,-40,720])];
    expect(runners(parts.filter((_,i)=>i!==1))).toEqual([[500,2]]);
  });
  it('la caja del cajón no se toma por el cuerpo, aunque sus tableros se llamen «Lateral» y «Fondo»',()=>{
    for(const [z,h] of [[30,160],[2,170],[2,236]])expect([z,h,...runners([...body(600,560,720),front(2,596,2,236),...drawerBox(2,596,z,h,500,['Lateral','Fondo'])])]).toEqual([z,h,[500,1]]);
    // Un divisor hace de lateral del cajón de al lado; el del otro extremo, más corto, no lo toca.
    expect(runners([...body(1200,560,720),p('Divisor',[18,560,684],[591,0,18]),front(2,597,2,236),front(601,597,2,236)])).toEqual([[500,2]]);
    expect(runners([...body(1200,560,720),p('Divisor',[18,400,684],[591,0,18]),front(601,597,2,236)])).toEqual([[350,1]]);
  });
  it('en un mueble común no cambia nada, con cualquier profundidad y fondo de 3 a 18',()=>{
    for(let D=300;D<=650;D+=10)for(const back of [3,10,18]){
      const total=D+18+back,expected=[300,350,400,450,500].filter(l=>l<=total-50).pop()??null;
      const parts=[...body(600,D,720).filter(b=>b.name!=='Fondo'),p('Fondo',[600,back,720],[0,D,0]),front(2,596,2,236)];
      expect([D,back,...runners(parts)]).toEqual([D,back,[expected,1]]);
    }
  });
});

describe('0.8.55 · lado de las bisagras',()=>{
  const sides=(parts:Board[])=>{const f=build('1','Bajo',parts);return planFurniture(f,rows(f)).doors.map(d=>d.suggested);};
  it('un par de puertas al lado de una cajonera: la segunda va al divisor',()=>{
    const divided=[...body(1200,560,720),p('Divisor',[18,560,684],[591,0,18])];
    expect(sides([...divided,door(2,296),door(301,296),front(601,597,2,236)])).toEqual(['left','right']);
    expect(sides([...divided,front(2,597,2,236),door(601,296),door(900,298)])).toEqual(['left','right']);
  });
  it('sin apoyo de ningún lado, o con apoyo en los dos, decide el costado más cercano como antes',()=>{
    expect(sides([...body(600,560,720),door(2,596)])).toEqual(['left']);
    expect(sides([...body(1800,560,720),door(2,596),door(602,596),door(1202,596)])).toEqual(['left','left','right']);
    // Una puerta embutida apoya en la cara interior del lateral; una caja de cajón o un tablero hundido no sostienen nada.
    expect(sides([...body(600,560,720),door(21,277,21,678,0),door(301,278,21,678,0)])).toEqual(['left','right']);
    expect(sides([...body(1200,560,720),p('Divisor',[18,400,684],[591,160,18]),door(2,296),door(301,296)])).toEqual(['left','left']);
  });
});

const ficha=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});
const catalog=[ficha('bis','Bisagra codo 0',{supplier:'Herrajes Sur'}),ficha('c450','Corredera telescópica 450 mm'),ficha('sop','Soporte de estante'),ficha('col','Corredera oculta')];

describe('0.8.55 · puerta sin tirador',()=>{
  const base=()=>build('1','Bajo',[...body(1200,560,720),p('Divisor',[18,560,684],[591,0,18]),door(2,296),door(301,296),front(601,597,2,236)]);
  const ids=(f:Furniture,name:string)=>f.pieces.filter(q=>q.name===name).map(q=>q.id);
  it('saca solo el tirador, en Herrajes, CSV, paquete de obra y hoja A4; vacío es como antes',()=>{
    const f=base(),[one]=ids(f,'Puerta'),[drawer]=ids(f,'Frente cajón'),off={...f,withoutHandle:[one,drawer]};
    expect(['hinge','runner','handle'].map(kind=>count(f,kind))).toEqual([4,1,3]);
    expect(['hinge','runner','handle'].map(kind=>count(off,kind))).toEqual([4,1,1]);
    expect(compute(off).withoutHandle?.map(source=>source.ids)).toEqual([[one],[drawer]]);
    expect(compute({...f,withoutHandle:[]})).toEqual(compute(f));
    expect(planFurniture(off,rows(off))).toEqual(planFurniture(f,rows(f)));
    const data:CutlistData={schema:1,complete:true,readOnly:true,modelName:'SINTÉTICO',unit:'mm',furniture:[{id:'1',name:'Bajo'}],sections:[],edgeSections:[],pieces:rows(off)};
    const obra=parseObra(JSON.parse(JSON.stringify(buildObra({version:'0.8.55',exportedAt:'2026-12-24T12:00:00.000Z',data,furniture:[off]}))));
    expect(obra.muebles[0].herrajes?.map(h=>h.cantidad)).toEqual([2,2,1,1]);
    expect(furnitureHardware(off).map(l=>l.quantity)).toEqual([2,2,1,1]);
    expect(cutlistCsv([],[],compute(off).lines).split('\r\n').filter(line=>line.startsWith('Herraje;Tirador'))).toHaveLength(1);
  });
  it('una puerta de varias piezas va entera, y si no queda ningún tirador no hay renglón',()=>{
    const parts=[p('Puerta larguero izq',[60,18,716],[2,-18,2]),p('Puerta larguero der',[60,18,716],[538,-18,2]),p('Puerta travesaño sup',[476,18,60],[62,-18,658]),p('Puerta travesaño inf',[476,18,60],[62,-18,2]),p('Puerta panel',[476,6,596],[62,-12,62])];
    const f=build('1','Alacena',[...body(600,320,720),...parts]),handle=compute(f).lines.find(l=>l.kind==='handle')!;
    expect([count(f,'hinge'),count(f,'handle')]).toEqual([2,1]);
    const off={...f,withoutHandle:sourceIds(handle.sources[0])},result=compute(off);
    expect(off.withoutHandle).toHaveLength(5);
    expect(result.lines.map(l=>[l.kind,l.quantity])).toEqual([['hinge',2]]);
    expect(result.withoutHandle).toHaveLength(1);
  });
  it('se guarda con la guía, vuelve al abrir, y una guía vieja se abre igual',()=>{
    const project=createDemo(),f=project.furniture[0],ids=[f.pieces[0].id,f.pieces[1].id];
    const guide=(edits:ReturnType<typeof editsFor>):Guide=>({version:1,revision:1,selection:[],furniture:edits});
    expect(editsFor(project,{})[0]).not.toHaveProperty('withoutHandle');
    expect(mergeGuide(demoDocument,guide(editsFor(project,{}))).project.furniture[0]).not.toHaveProperty('withoutHandle');
    const edited={...project,furniture:project.furniture.map(g=>g.id===f.id?{...g,withoutHandle:[...ids,'ya/no/está']}:g)};
    const back=mergeGuide(demoDocument,guide(editsFor(edited,{}))).project;
    expect(back.furniture[0].withoutHandle).toEqual(ids);
    expect(Object.keys(editsFor(back,{})[0]).at(-1)).toBe('withoutHandle');
    // Volver a ponerlos manda la lista vacía, para borrar lo guardado.
    expect(editsFor({...back,furniture:back.furniture.map(g=>({...g,withoutHandle:[]}))},{})[0].withoutHandle).toEqual([]);
  });
});

describe('0.8.55 · lista de compra de toda la obra',()=>{
  const manual=(rows:[string,number,string?][]):ManualHardware[]=>rows.map(([name,quantity,catalogId],i)=>({id:`m${i}`,name,quantity,...(catalogId?{catalogId}:{})}));
  /** Bajo de tres cajones, cajonera de 300, alacena y placard, con lo agregado a mano. */
  const obra=():Furniture[]=>[
    {...build('1','Bajo',[...body(600,480,720),front(2,596,2,236),front(2,596,242,236),front(2,596,482,236)]),hardware:manual([['Corredera telescópica 450 mm',1,'c450'],['Tornillo 4 × 16',24],['Soporte de estante',4,'sop']])},
    {...build('2','Cajonera',[...body(450,560,500),front(2,446,2,240),front(2,446,250,240)]),hardware:manual([['tornillo 4 × 16',10],['Tornillo 3,5 × 16',6],['bisagra codo 0',2],['Corredera oculta',1,'col'],['Vieja',3,'borrada']])},
    {...build('3','Alacena',[...body(800,320,720),door(2,396),door(402,396)]),hardware:manual([['Soporte de estante',8,'sop'],['Tirador',1]])},
    build('4','Mesa',[...body(450,250,300),front(2,446,2,290)]),
  ];
  const cards=(catalog:HardwareCatalogItem[]):ShoppingFurniture[]=>obra().map(f=>({id:f.id,name:f.name,lines:compute(f,catalog).lines,manual:manualLines(f.hardware,catalog)}));
  const list=(items:HardwareCatalogItem[])=>shoppingList(cards(items),items);
  it('un renglón por ficha, largo y unidad, con lo calculado y lo agregado a mano',()=>{
    expect(list(catalog).map(i=>[i.name,i.quantity,i.unit,i.lengthMm,i.sku,i.supplier,i.pending,i.furniture.map(f=>[f.name,f.quantity])])).toEqual([
      ['Bisagra codo 0',6,'u',null,'BIS','Herrajes Sur',[],[['Cajonera',2],['Alacena',4]]],
      ['Corredera telescópica 450 mm',4,'par',450,'C450',null,[],[['Bajo',4]]],
      ['Par de correderas telescópicas 500 mm',2,'par',500,null,null,['Sin ficha'],[['Cajonera',2]]],
      ['Corredera oculta',1,'par',null,'COL',null,['Definir largo'],[['Cajonera',1]]],
      ['Par de correderas telescópicas (largo a definir: no entra la de 300 mm)',1,'par',null,null,null,['Definir largo'],[['Mesa',1]]],
      ['Tirador',9,'u',null,null,null,['Sin ficha'],[['Bajo',3],['Cajonera',2],['Alacena',3],['Mesa',1]]],
      ['Soporte de estante',12,'u',null,'SOP',null,[],[['Bajo',4],['Alacena',8]]],
      ['Tornillo 3,5 × 16',6,'u',null,null,null,['Sin ficha'],[['Cajonera',6]]],
      ['Tornillo 4 × 16',34,'u',null,null,null,['Sin ficha'],[['Bajo',24],['Cajonera',10]]],
      ['Vieja',3,'u',null,null,null,['Ficha no disponible'],[['Cajonera',3]]],
    ]);
  });
  it('la cuenta coincide con el detalle por mueble, con fichas, sin fichas y con fichas repetidas',()=>{
    const twice=[...catalog,ficha('tir','Tirador'),ficha('ti2','Tirador'),ficha('bi2','Bisagra codo 9')];
    for(const items of [catalog,[],twice]){
      const own=cards(items),result=shoppingList(own,items);
      for(const card of own)for(const unit of ['u','par'] as const){
        const detail=[...card.lines,...card.manual].filter(l=>l.unit===unit).reduce((n,l)=>n+l.quantity,0);
        expect(result.filter(i=>i.unit===unit).flatMap(i=>i.furniture).filter(f=>f.id===card.id).reduce((n,f)=>n+f.quantity,0)).toBe(detail);
      }
      for(const item of result)expect(item.furniture.reduce((n,f)=>n+f.quantity,0)).toBe(item.quantity);
      expect(new Set(result.map(i=>i.key)).size).toBe(result.length);
    }
    // Dos fichas con el mismo nombre no se juntan, y un nombre libre no elige una de las dos.
    expect(shoppingList([{id:'1',name:'A',lines:[],manual:manualLines(manual([['Tirador',1,'tir'],['Tirador',2,'ti2'],['Tirador',4]]),twice)}],twice).map(i=>[i.sku,i.quantity])).toEqual([['TIR',1],['TI2',2],[null,4]]);
    // 0.8.66: entre dos fichas de bisagra decide el codo; con dos del mismo codo, no se adivina.
    expect(list(twice).find(i=>i.name==='Bisagra codo 0')).toMatchObject({sku:'BIS',pending:[]});
    expect(list([...twice,ficha('bi3','Bisagra recta codo 0')]).find(i=>i.name==='Bisagra cazoleta 35 mm codo 0')?.pending).toEqual(['Elegir ficha']);
  });
  it('no junta unidades ni largos distintos de una misma ficha',()=>{
    const any=[ficha('gen','Corredera 450 / 500')];
    const own=cards(any).map(c=>({...c,manual:c.id==='1'?manualLines(manual([['x',5,'gen']]),any):[]}));
    expect(shoppingList(own,any).filter(i=>i.catalogId==='gen').map(i=>[i.lengthMm,i.quantity,i.pending])).toEqual([[450,3,[]],[500,2,[]],[null,5,['Definir largo']]]);
  });
  it('lo agregado a mano en el primer mueble no cambia ni el orden ni lo que falta definir',()=>{
    const twice=[...catalog,ficha('tir','Tirador'),ficha('ti2','Tirador')],own=cards(twice).filter(c=>c.id==='3');
    const first:ShoppingFurniture={id:'9',name:'Primero',lines:[],manual:manualLines(manual([['Tirador',2],['Bisagra codo 0',1,'bis']]),twice)};
    expect(shoppingList([first,...own],twice).slice(0,2).map(i=>[i.name,i.quantity,i.pending,i.furniture.map(f=>f.name)])).toEqual([
      ['Bisagra codo 0',5,[],['Primero','Alacena']],['Tirador',5,['Elegir ficha'],['Primero','Alacena']]]);
  });
  it('el CSV lleva los mismos renglones, con las celdas protegidas',()=>{
    const lines=shoppingCsv(list(catalog)).split('\r\n');
    expect(lines[0]).toBe('Herraje;Cant.;Unidad;Largo (mm);SKU;Proveedor;Muebles;A definir');
    expect(lines[1]).toBe('Bisagra codo 0;6;u;;BIS;Herrajes Sur;Cajonera (2) / Alacena (4);');
    expect(lines[4]).toBe('Corredera oculta;1;par;;COL;;Cajonera (1);Definir largo');
    expect(lines).toHaveLength(12);
    expect(shoppingCsv([{...list(catalog)[0],name:'=1;2'}])).toContain('"\'=1;2"');
  });
});
