import {Matrix4} from 'three';
import {describe,expect,it,vi} from 'vitest';
import {box} from '../lib/demo';
import {importDocument,type Furniture,type RawDocument,type RawNode} from '../lib/model';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {cutlistCsv,type CutlistPiece} from '../sketchup_offline/ui/cutlistModel';
import {computeHardware,hardwareRole,hardwareTotals,manualLines,sameHardware,shapeSuggestions,slidingSuspects,slidingText,sourceIds,type HardwareCatalogItem,type HardwareRoles} from '../sketchup_offline/ui/hardwareModel';
import {shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {buildObra} from '../sketchup_offline/ui/obra';
import {cutPiece} from './fixtures/hardwareFixture';

// 0.8.58 · La cuenta de herrajes. Muebles SINTÉTICOS con el frente hacia −Y, vertical Z, en mm.
type V=[number,number,number];
type Board={name:string;size:V;at:V;turn?:number};
type Part=Board|{group:Board[]};
const p=(name:string,size:V,at:V,turn?:number):Board=>({name,size,at,turn});
const body=(W:number,D:number,H:number):Board[]=>[p('Lateral',[18,D,H],[0,0,0]),p('Lateral',[18,D,H],[W-18,0,0]),p('Piso',[W-36,D,18],[18,0,0]),p('Tapa',[W-36,D,18],[18,0,H-18]),p('Fondo',[W,3,H],[0,D,0])];
/** Cajón de frente w × h con caja de L de largo, mirando a −Y. */
const drawer=(x:number,w:number,z:number,h:number,L:number):Board[]=>[p('Frente cajón',[w,18,h],[x,-18,z]),p('Lateral cajón',[15,L,h-60],[x+30,0,z+30]),p('Lateral cajón',[15,L,h-60],[x+w-45,0,z+30]),p('Trasera cajón',[w-90,15,h-60],[x+45,L-15,z+30])];
/** El mismo cajón mirando al lado contrario de un mueble de W × D. */
const behind=(parts:Board[],W:number,D:number)=>parts.map(b=>({...b,at:[W-b.at[0]-b.size[0],D-b.at[1]-b.size[1],b.at[2]] as V}));
/** El mismo cajón en el costado derecho (+X) o izquierdo de un mueble de ancho W. */
const onSide=(parts:Board[],W:number,left=false)=>parts.map(({name,size:[w,d,h],at:[x,y,z]})=>p(name,[d,w,h],[left?y:W-y-d,x,z]));
function build(parts:Part[],transform=new Matrix4(),extra:Partial<Furniture>={}):Furniture{
  let n=0;
  const node=(b:Board,parent:string):RawNode=>({id:`${parent}/${++n}`,name:b.name,kind:'component',definition:`d${n}`,transform:new Matrix4().makeTranslation(...b.at).multiply(new Matrix4().makeRotationZ(b.turn||0)).toArray(),mesh:box(...b.size),children:[]});
  const children=parts.map((part):RawNode=>{if(!('group' in part))return node(part,'1');const id=`1/${++n}`;return {id,name:'Cajón',kind:'group',transform:new Matrix4().toArray(),children:part.group.map(b=>node(b,id))};});
  const raw:RawDocument={version:1,units:'mm',name:'SINTÉTICO',furniture:[{id:'1',name:'Mueble',kind:'group',transform:transform.toArray(),children}]};
  return {...importDocument(raw,'sketchup-ruby').furniture[0],naming:{moduleCode:'',bases:[],reference:{upAxis:2,frontAxis:1,frontSign:-1,confirmed:true}},...extra};
}
const rows=(f:Furniture):CutlistPiece[]=>f.pieces.map(q=>cutPiece([q.id],{name:q.name,code:q.code,furnitureId:f.id,furnitureName:f.name,lengthMm:q.dimensions[0],widthMm:q.dimensions[1],thicknessMm:q.dimensions[2]}));
const compute=(f:Furniture,catalog:HardwareCatalogItem[]=[],roles:HardwareRoles={})=>computeHardware({pieces:rows(f)},[f],catalog,roles);
const counts=(f:Furniture,roles?:HardwareRoles)=>Object.fromEntries(compute(f,[],roles).lines.map(line=>[line.key,line.quantity]));
const ficha=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});

describe('0.8.58 · frentes que no se abren',()=>{
  it('fijo, falso y ciego califican a la puerta o al frente: no llevan nada',()=>{
    for(const name of ['Frente cajón falso','Frente de cajón fijo','Puerta fija','Puerta ciega','Puerta falsa','Frente falso','Frentes falsos','Frente fijo','Puertas fijas','Puertas ciegas','Frentes de cajones falsos','Fte falso','Fte. cajón fijo','Fte caj falso','FRENTE DE CAJÓN FALSO','Frente de cajo\u0301n fijo',
      'VF M1 Puerta fija','Puerta izq. fija','Puerta 2 fija','Puerta fija der','Puerta fijo','Puerta de alacena ciega','Puerta vidriada fija','Puerta de vidrio fija','Puerta con vidrio fija','Puerta corrediza fija','Frente de puerta fija','Falso frente','Bajo 2 puertas Frente falso','Bajo Puerta ciega','Del Caj falso'])expect([name,hardwareRole(name)]).toEqual([name,null]);
  });
  it('si califican a otra cosa, la pieza se abre igual',()=>{
    for(const name of ['Puerta con vidrio fijo','Puerta de panel ciego','Puerta panel ciego','Puerta vidrio fijo','Puerta con paño fijo','Puerta con moldura fija','Puerta persiana fija','Puerta de celosía fija','Puerta con falsa escuadra','Puerta falsa escuadra','Puerta esquinero ciego','Puerta esquina ciega','Puerta bajo frente falso','Puerta semi fija','Puerta','Puerta lisa'])expect([name,hardwareRole(name)]).toEqual([name,'door']);
    for(const name of ['Frente cajón con fondo falso','Frente cajón fondo falso','Frente de cajón con tirador fijo','Frente de cajón esquinero ciego','Frente cajón','Fte','Del Caj'])expect([name,hardwareRole(name)]).toEqual([name,'drawer']);
  });
  it('un bajo pileta con frente falso lleva solo lo de las puertas, y no se propone nada por la forma',()=>{
    for(const name of ['Frente cajón falso','Frente falso','Falso frente','Fte. fijo','Pta. ciega']){
      const f=build([...body(900,560,720),p(name,[896,18,146],[2,-18,572]),p('Puerta',[446,18,566],[2,-18,2]),p('Puerta',[446,18,566],[452,-18,2])]);
      expect([name,counts(f),shapeSuggestions([f],rows(f)).suggestions]).toEqual([name,{'hinge::codo0':4,'handle:':2},[]]);
    }
  });
  it('un frente falso no deja sin contar los cajones nombrados «Del Caj»; lo elegido a mano sigue mandando',()=>{
    const f=build([...body(600,560,720),p('Frente cajón falso',[596,18,146],[2,-18,572]),p('Del Caj',[530,15,200],[35,20,40])]);
    expect(counts(f)).toEqual({'runner:500':1,'handle:':1});
    const fixed=build([...body(600,560,720),p('Puerta fija',[596,18,716],[2,-18,2])]),id=fixed.pieces[5].id;
    expect(counts(fixed)).toEqual({});
    expect(counts(fixed,{[id]:'door'})).toEqual({'hinge::codo0':2,'handle:':1});
  });
});

describe('0.8.58 · corredizas llamadas «Puerta»',()=>{
  const placard=(gap=22,name='Puerta')=>build([p('Lateral',[18,600,2400],[0,0,0]),p('Lateral',[18,600,2400],[1782,0,0]),p('Piso',[1764,600,18],[18,0,80]),p('Techo',[1764,600,18],[18,0,2382]),p('Fondo',[1800,3,2400],[0,600,0]),
    p(name,[910,18,2270],[20,5,105]),p(name,[910,18,2270],[870,23+gap,105])]);
  it('avisa con sus códigos, sigue contando hasta que se decide y se sacan con lo mismo que la ×',()=>{
    const f=placard(),lines=compute(f).lines,found=slidingSuspects(f,lines),codes=f.pieces.slice(5).map(q=>q.code);
    expect(counts(f)).toEqual({'hinge::codo18':10,'handle:':2});
    expect(slidingText(found)).toBe(`${codes[0]} y ${codes[1]} parecen corredizas: si lo son, sacá las bisagras.`);
    const ids=found.flatMap(sourceIds);expect(ids.sort()).toEqual(f.pieces.slice(5).map(q=>q.id).sort());
    const after=compute(f,[],Object.fromEntries(ids.map(id=>[id,'none' as const])));
    expect(after.lines).toEqual([]);expect(slidingSuspects(f,after.lines)).toEqual([]);
    // Con una sola sin sacar, el aviso habla de esa.
    expect(slidingText(slidingSuspects(f,compute(f,[],{[ids[0]]:'none'}).lines))).toBe(`${f.pieces.find(q=>q.id===ids[1])!.code} parece corrediza: si lo es, sacá las bisagras.`);
  });
  it('no avisa con puertas de abrir, con las que ya se llaman corredizas ni sin el frente confirmado',()=>{
    const doors=build([...body(900,560,720),p('Puerta',[446,18,716],[2,-18,2]),p('Puerta',[446,18,716],[452,-18,2])]);
    for(const f of [doors,placard(22,'Puerta corrediza')])expect(slidingSuspects(f,compute(f).lines)).toEqual([]);
    const loose=placard(),reference={...loose.naming!.reference!,confirmed:false},f={...loose,naming:{...loose.naming!,reference}};
    expect(slidingSuspects(f,compute(f).lines)).toEqual([]);
  });
  it('piezas iguales de una fila con el mismo código se nombran una vez, con su cantidad',()=>{
    const f=placard(),[a,b]=f.pieces.slice(5),row=cutPiece([a.id,b.id],{name:'Puerta',code:'P06',codes:['P06'],idCodes:['P06','P06'],furnitureId:'1',furnitureName:'Mueble'});
    expect(slidingText(slidingSuspects(f,computeHardware({pieces:[row]},[f]).lines))).toBe('P06 ×2 parecen corredizas: si lo son, sacá las bisagras.');
  });
});

describe('0.8.58 · correderas de frentes que miran para otro lado',()=>{
  const places=[new Matrix4(),new Matrix4().makeTranslation(4000,300,0).multiply(new Matrix4().makeRotationZ(1.1)),new Matrix4().makeRotationZ(1.1).multiply(new Matrix4().makeScale(-1,1,1))];
  /** Isla de 900 × 900 con un divisor a 560: 560 de un lado y 322 del otro. */
  const shell=(divider=true)=>[p('Lateral',[18,900,720],[0,0,0]),p('Lateral',[18,900,720],[882,0,0]),p('Piso',[864,900,18],[18,0,0]),p('Mesada',[1000,1000,25],[-50,-50,720]),...(divider?[p('Divisor central',[864,18,684],[18,560,18])]:[])];
  const isla=(L:number|null,divider=true,grouped=true):Part[]=>{
    const own=L==null?drawer(2,896,2,356,300).slice(0,1):drawer(2,896,2,356,L),parts=[drawer(2,896,2,356,500),behind(own,900,900)];
    return [...shell(divider),...(grouped?parts.map(group=>({group})):parts.flat())];
  };
  const runners=(parts:Part[],transform?:Matrix4)=>compute(build(parts,transform)).lines.filter(l=>l.kind==='runner').map(l=>[l.lengthMm,l.quantity]);
  it('isla: el cajón de atrás se mide por su caja, agrupado o suelto, girada o espejada',()=>{
    for(const place of places)for(const grouped of [true,false])expect(runners(isla(300,true,grouped),place)).toEqual([[300,1],[500,1]]);
    expect(runners(isla(350,false))).toEqual([[350,1],[500,1]]);
  });
  it('sin la caja dibujada, por lo que hay hasta el divisor o hasta el cajón de enfrente',()=>{
    // 322 libres: entra la de 300. Sin divisor, de la caja de 500 al fondo quedan 400: entra la de 350.
    for(const place of places)expect(runners(isla(null),place)).toEqual([[300,1],[500,1]]);
    expect(runners(isla(null,false))).toEqual([[350,1],[500,1]]);
  });
  it('si comparte el lugar con otro frente no inventa el largo: «largo a definir» en Herrajes y en la compra',()=>{
    const fronts=[drawer(2,896,2,356,500)[0],...behind([drawer(2,896,2,356,500)[0]],900,900)],f=build([...shell(false),...fronts]),result=compute(f);
    expect(result.lines.filter(l=>l.kind==='runner').map(l=>[l.name,l.lengthMm,l.quantity])).toEqual([['Par de correderas telescópicas (largo a definir)',null,1],['Par de correderas telescópicas 500 mm',500,1]]);
    expect(result.notes).toEqual(['Frente cajón (Mueble): no mira al frente del mueble y no se puede medir cuánto lugar tiene detrás. Definí a mano el largo de la corredera.']);
    const item=shoppingList([{id:'1',name:'Mueble',lines:result.lines,manual:[]}]).find(row=>row.unit==='par'&&row.lengthMm==null)!;
    expect([item.name,item.quantity,item.pending[0]]).toEqual(['Par de correderas telescópicas (largo a definir)',1,'Definir largo']);
  });
  it('costado de una península: por la caja, a la derecha o a la izquierda; sin poder medir, a definir',()=>{
    const base=[p('Lateral',[18,560,720],[0,0,0]),p('Fondo',[1200,18,720],[0,560,0]),p('Piso',[1182,560,18],[18,0,0]),p('Tapa',[1182,560,18],[18,0,702])];
    for(const place of places)for(const left of [false,true])for(const L of [300,450])
      expect(runners([...(left?base.map(b=>({...b,at:[1200-b.at[0]-b.size[0],b.at[1],b.at[2]] as V})):base),{group:onSide(drawer(2,556,2,356,L),1200,left)}],place)).toEqual([[L,1]]);
    expect(runners([...base,...onSide(drawer(2,556,2,356,450).slice(0,1),1200)])).toEqual([[null,1]]);
    // Un mueble de 320 de fondo no limita al cajón que entra a lo largo.
    expect(runners([p('Lateral',[18,320,720],[0,0,0]),p('Fondo',[1200,3,720],[0,320,0]),{group:onSide(drawer(2,316,2,356,500),1200)}])).toEqual([[500,1]]);
  });
  it('un frente en diagonal con la profundidad del mueble era un largo inventado: a definir',()=>{
    expect(runners([...body(900,900,720),p('Frente cajón',[500,18,300],[200,300,100],Math.PI/4)])).toEqual([[null,1]]);
  });
  it('los cajones comunes dan lo de siempre, con caja, sin caja o sin laterales a la vista',()=>{
    for(const D of [340,400,480,560,600])for(const full of [0,1,2]){
      const parts=[...body(600,D,720).slice(full===2?2:0),...(full===0?[{group:drawer(2,596,2,236,D-60)}]:drawer(2,596,2,236,D-60).slice(0,1))];
      const length=[500,450,400,350,300].find(l=>l<=(full===0?D-60:D-29))??null;
      expect([D,full,runners(parts)]).toEqual([D,full,[[length,1]]]);
    }
  });
});

describe('0.8.58 · soportes de estantes regulables en todos lados',()=>{
  const shelfHoles=(ids:string[])=>({stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:ids.map(pieceId=>({pieceId,up:2,down:2}))});
  const open=build([...body(800,300,1800),p('Estante',[760,280,18],[20,10,500]),p('Estante',[760,280,18],[20,10,900])]),shelves=open.pieces.slice(5).map(q=>q.id);
  it('una biblioteca abierta con estantes marcados tiene herrajes: se leen las fichas y salen en el CSV y el paquete',async()=>{
    vi.stubGlobal('window',{addEventListener(){},removeEventListener(){}});
    const {hasHardware}=await import('../sketchup_offline/ui/hardwareState');vi.unstubAllGlobals();
    const f={...open,shelfHoles:shelfHoles(shelves)},pieces=rows(f),catalog=[ficha('sop','Soporte estante Ø5')];
    expect(hasHardware(pieces,{},[f])).toBe(true);
    expect(hasHardware(pieces,{},[open])).toBe(false);expect(hasHardware(pieces,{})).toBe(false);
    // Un estante marcado que ya no está en el listado no suma.
    expect(hasHardware(pieces,{},[{shelfHoles:shelfHoles(['1/99'])}])).toBe(false);
    const lines=compute(f,catalog).lines;
    const csv=cutlistCsv([],[],lines).trim().split('\r\n').slice(1).map(line=>line.split(';'));
    expect(csv.map(row=>[row[1],row[7],row[14]])).toEqual([['Soporte estante Ø5','4','SOP'],['Soporte estante Ø5','4','SOP']]);
    expect(shoppingList([{id:'1',name:'Mueble',lines,manual:[]}],catalog).map(i=>[i.name,i.quantity,i.sku])).toEqual([['Soporte estante Ø5',8,'SOP']]);
    expect(furnitureHardware(f,{catalog}).map(l=>[l.name,l.quantity])).toEqual([['Soporte estante Ø5',8]]);
  });
});

describe('0.8.58 · lo agregado a mano escrito distinto que la ficha',()=>{
  const catalog=[ficha('man','Manija barral'),ficha('bis','Bisagra codo 0')],hardware=[{id:'m1',name:'manija  BARRAL ',quantity:3}];
  const f=build([...body(600,560,720),p('Puerta',[596,18,716],[2,-18,2])],undefined,{hardware});
  it('es el mismo herraje en Herrajes, compra, A4, CSV y paquete',()=>{
    const lines=compute(f,catalog).lines,manual=manualLines(hardware,catalog),handle=lines.find(l=>l.kind==='handle')!;
    expect(manual.map(l=>[l.name,l.ficha?.sku])).toEqual([['Manija barral','MAN']]);
    expect(sameHardware(handle,manual[0])).toBe(true);
    expect(hardwareTotals(lines,manual)).toEqual(['2 bisagras','4 tiradores']);
    expect(shoppingList([{id:'1',name:'Mueble',lines,manual}],catalog).map(i=>[i.name,i.quantity])).toEqual([['Bisagra codo 0',2],['Manija barral',4]]);
    expect(furnitureHardware(f,{catalog}).map(l=>[l.name,l.quantity])).toEqual([['Bisagra codo 0',2],['Manija barral',4]]);
    const obra=buildObra({version:'0.8.58',exportedAt:'2026-12-28T12:00:00.000Z',data:{schema:1,complete:true,readOnly:true,modelName:'SINTÉTICO',unit:'mm',furniture:[{id:'1',name:'Mueble'}],sections:[],edgeSections:[],pieces:rows(f)},furniture:[f],catalog});
    expect(obra.muebles[0].herrajes?.filter(h=>h.sku==='MAN').map(h=>[h.nombre,h.cantidad])).toEqual([['Manija barral',1],['Manija barral',3]]);
  });
  it('sin ficha también se junta en la hoja; con dos fichas del mismo nombre no se adivina cuál',()=>{
    const loose={...f,hardware:[{id:'m1',name:'TIRADOR',quantity:2}]};
    expect(furnitureHardware(loose).map(l=>[l.name,l.quantity])).toEqual([['Bisagra cazoleta 35 mm codo 0',2],['Tirador',3]]);
    expect(manualLines(hardware,[...catalog,ficha('man2','MANIJA barral')])[0].ficha).toBeNull();
  });
});
