import {describe,expect,it} from 'vitest';
import type {Furniture,RawNode} from '../lib/model';
import {pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {computeHardware,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {assemblyPages} from '../sketchup_offline/ui/pdfAssembly';
import {jointScrews,screwFicha,screwLength,screwPlan,screwsText,SCREW_RULES} from '../sketchup_offline/ui/screws';
import {alacena,bajo,board,furnitureOf,placard,place,vestidor} from './fixtures/armadoFixture';
import {Matrix4} from 'three';

// 0.8.70 · Tornillos por unión. Muebles SINTÉTICOS con la cuenta hecha a mano; no es SketchUp.
const short=(id:string)=>id.split('/').pop()!;
const joints=(f:Furniture)=>screwPlan(f).joints.map(j=>`${j.kind==='edge'?'':`${j.kind} `}${short(j.through)}<${j.into.map(short).join('+')} ${j.count}×${j.screwMm}`);
const total=(f:Furniture)=>screwsText(screwPlan(f));
const box=(deep=560,extra:RawNode[]=[])=>[board('M/li','Lateral',[18,deep,720],[0,0,0]),board('M/ld','Lateral',[18,deep,720],[582,0,0]),board('M/p','Piso',[564,deep,18],[18,0,0]),board('M/t','Techo',[564,deep,18],[18,0,702]),...extra];
const of=(children:RawNode[],name='Mueble')=>furnitureOf('M',name,children);

describe('tornillos por unión',()=>{
  it('2 por unión hasta 600 de profundidad y 3 si pasa; a 60 de las puntas, menos en las cortas',()=>{
    expect(jointScrews(600)).toEqual({count:2,margin:60});expect(jointScrews(601)).toEqual({count:3,margin:60});
    expect(jointScrews(200)).toEqual({count:2,margin:40});expect(jointScrews(80)).toEqual({count:2,margin:20});
    expect(total(of(box(600)))).toBe('8 de 50 mm');expect(total(of(box(650)))).toBe('12 de 50 mm');
  });
  it.each(Object.keys(place) as (keyof typeof place)[])('la misma cuenta %s',key=>{
    // Alacena: 2 laterales × (piso, techo, 2 estantes). Bajo: laterales 5 y 5 uniones (2 travesaños), divisor 1+2, 2 estantes; la mesada, las patas y el fondo no.
    expect(total(alacena(place[key]))).toBe('16 de 50 mm');expect(total(bajo(place[key]))).toBe('26 de 50 mm');
    // Placard: 24 uniones de 2 y 4 por el piso al zócalo. El barral, el fondo de 3 y las puertas, no.
    expect(total(placard(place[key]))).toBe('52 de 50 mm');expect(total(vestidor(place[key]))).toBe('200 de 50 mm');
  });
  it('la base pasante recibe el canto de los laterales; el piso va a la banquina con 4, sean cuantas sean sus piezas',()=>{
    const f=of([board('M/b','Base',[600,560,18],[0,0,80]),board('M/li','Lateral',[18,560,600],[0,0,98]),board('M/ld','Lateral',[18,560,600],[582,0,98]),
      board('M/z1','Banquina',[600,18,80],[0,40,0]),board('M/z2','Banquina',[600,18,80],[0,500,0]),board('M/z3','Banquina',[18,442,80],[0,58,0])]);
    expect(joints(f)).toEqual(['b<li 2×50','b<ld 2×50','z1<z3 2×50','z2<z3 2×50','plinth b<z1+z2+z3 4×50']);
  });
  it('no cuentan los regulables, los fondos finos, el vidrio ni lo que no se toca',()=>{
    const shelf=(name:string,wide=564)=>board('M/e',name,[wide,540,18],[18+(564-wide)/2,10,350]);
    expect(total(of(box(560,[shelf('Estante')])))).toBe('12 de 50 mm');
    for(const name of ['Estante regulable','Estante de vidrio'])expect(total(of(box(560,[shelf(name)])))).toBe('8 de 50 mm');
    expect(total(of(box(560,[shelf('Estante',560)])))).toBe('8 de 50 mm');
    expect(total({...of(box(560,[shelf('Estante')])),shelfHoles:{stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:[{pieceId:'M/e',up:1,down:1}]}} as Furniture)).toBe('8 de 50 mm');
    expect(total(of(box(560,[board('M/f','Fondo',[600,3,720],[0,560,0])])))).toBe('8 de 50 mm');
    // Un fondo de 18 sí se atornilla: contra los dos laterales (720, 3 cada uno), el piso y el techo.
    expect(total(of(box(560,[board('M/f','Fondo',[600,18,720],[0,560,0])])))).toBe('18 de 50 mm');
  });
  it('una palabra del lugar no saca un tablero de la cuenta; lo que sí se saca, se dice',()=>{
    const named=(side:string,floor='Piso',more:RawNode[]=[])=>of([board('M/li',side,[18,560,720],[0,0,0]),board('M/ld',side,[18,560,720],[582,0,0]),board('M/p',floor,[564,560,18],[18,0,0]),board('M/t','Techo led',[564,560,18],[18,0,702]),...more]);
    for(const f of [named('Lateral bajo mesada','Piso bajo mesada'),named('Lateral cajonera móvil'),named('Lateral con gola','Base patas regulables')])expect(total(f)).toBe('8 de 50 mm');
    const shelf=(name:string)=>screwPlan(named('Lateral','Piso',[board('M/e',name,[564,540,18],[18,10,350])]));
    expect(screwsText(shelf('Estante barral'))).toBe('12 de 50 mm');
    for(const name of ['Estante de vidrio','Estante 2 vidrio','Mesada']){expect(screwsText(shelf(name))).toBe('8 de 50 mm');expect(shelf(name).skipped).toEqual(['M/e']);}
  });
  it('la tapa de un mueble bajo sin piso va por unión, no como una banquina',()=>{
    const f=of([board('M/t','Tapa',[1600,400,18],[0,0,182]),...[0,527,1055,1582].map((x,i)=>board(`M/l${i}`,i%3?'Divisor':'Lateral',[18,400,182],[x,0,0]))]);
    expect(joints(f)).toEqual([0,1,2,3].map(i=>`t<l${i} 2×50`));
  });
  it('módulos de 16 llevan 4 de 30; de 15, el tornillo atraviesa y se avisa',()=>{
    const pair=(mm:number)=>screwPlan(of(['a','b'].map((id,i)=>({id:`M/${id}`,name:id,kind:'group',transform:new Matrix4().makeTranslation(i*(600+mm),0,0).toArray(),children:[board(`M/${id}/li`,'Lateral',[mm,560,720],[0,0,0]),board(`M/${id}/ld`,'Lateral',[mm,560,720],[600,0,0])]} as unknown as RawNode))));
    expect(screwsText(pair(16))).toBe('4 de 30 mm');expect(screwsText(pair(15))).toBe('');expect(pair(15).thin).toEqual([['M/a/ld','M/b/li']]);
  });
  it('una puerta sin nombre no se atornilla; un listón al frente, entre laterales, sí',()=>{
    expect(total(of(box(560,[board('M/x','Componente',[596,18,716],[2,-18,2])])))).toBe('8 de 50 mm');
    // Listón parado al frente con un divisor detrás: 2 en cada punta y 2 por el techo; el divisor, 2 abajo, 2 arriba y 2 contra el listón.
    expect(total(of(box(560,[board('M/l','Listón',[564,18,80],[18,0,622]),board('M/d','Divisor',[18,542,684],[291,18,18])])))).toBe('20 de 50 mm');
  });
  it('un regrosado del mismo mueble no lleva tornillos; dos módulos pegados, 4 de 30',()=>{
    expect(total(of(box(560,[board('M/r','Regrosado',[18,560,720],[600,0,0])])))).toBe('8 de 50 mm');
    const unit=(id:string,x:number):RawNode=>({id:`M/${id}`,name:id,kind:'group',transform:new Matrix4().makeTranslation(x,0,0).toArray(),children:box().map(n=>({...n,id:n.id.replace('M/',`M/${id}/`)}))} as unknown as RawNode);
    const plan=screwPlan(of([unit('a',0),unit('b',600)]));
    expect(screwsText(plan)).toBe('16 de 50 mm · 4 de 30 mm');expect(plan.joints.find(j=>j.kind==='modules')).toMatchObject({through:'M/a/ld',into:['M/b/li'],count:SCREW_RULES.joinModules});
  });
  it('una pieza inclinada queda sin calcular y se dice; una cara de 36 avisa que el de 50 no alcanza',()=>{
    const tilted=screwPlan(of(box(560,[board('M/x','Panel',[300,18,200],[100,100,300],new Matrix4().makeRotationX(.4))])));
    expect(tilted.oblique).toEqual(['M/x']);expect(screwsText(tilted)).toBe('8 de 50 mm');
    const thick=screwPlan(of([board('M/li','Lateral',[36,560,720],[0,0,0]),board('M/p','Piso',[564,560,18],[36,0,0])]));
    expect(thick.thick).toEqual(['M/li']);
  });
  it('los de 15 salen de los herrajes calculados',()=>{
    const f=bajo(),lines=computeHardware({pieces:pieceRows(f)},[f]).lines;
    // 2 puertas × 2 bisagras × 4.
    expect(screwsText(screwPlan(f,lines))).toBe('26 de 50 mm · 16 de 15 mm');
  });
});

describe('tornillos en la compra',()=>{
  const card=(id:string,screws:{lengthMm:number;quantity:number}[],manual:Parameters<typeof shoppingList>[0][number]['manual']=[])=>({id,name:id,lines:[],manual,screws});
  it('un renglón por largo con el total de la obra, y la ficha de ese largo si está',()=>{
    const cards=[card('A',[{lengthMm:50,quantity:16},{lengthMm:15,quantity:8}]),card('B',[{lengthMm:50,quantity:10}])];
    expect(shoppingList(cards).map(i=>[i.name,i.quantity,i.pending[0]])).toEqual([['Tornillo autoperforante cabeza 8 × 15 mm',8,'Sin ficha'],['Tornillo autoperforante cabeza 8 × 50 mm',26,'Sin ficha']]);
    const catalog:HardwareCatalogItem[]=[{id:'t',name:'Autoperforante 8 x 50',kind:'hardware',sku:'T50'}];
    const items=shoppingList(cards,catalog);
    expect(items.find(i=>i.catalogId==='t')).toMatchObject({name:'Autoperforante 8 x 50',quantity:26,sku:'T50',pending:[]});
    expect(shoppingCsv(items)).toContain('Autoperforante 8 x 50;26;u');
  });
  it('el largo sale del nombre, no de la cantidad de la caja',()=>{
    expect(['Tornillo 3,5 x 16 (caja x 50)','Tornillo 8x50','Tornillo 4 mm x 50 mm','Autoperforante de 15 mm','Tornillo caja de 50','Tornillo x 50','Tornillo de 50 unidades'].map(screwLength)).toEqual([16,50,50,15,null,null,null]);
  });
  it('la ficha tiene que ser de ese largo y una sola, o la favorita',()=>{
    const item=(id:string,name:string,more:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',...more});
    const list=[item('a','Tornillo 4 x 50'),item('b','Tornillo 4 x 15'),item('c','Tornillos de 150'),item('d','Bisagra 50')];
    expect([50,15,30].map(mm=>screwFicha(list,mm)?.id)).toEqual(['a','b',undefined]);
    expect(screwFicha([...list,item('e','Tornillo fix',{lengthMm:50})],50)).toBeNull();
    expect(screwFicha([...list,item('e','Tornillo fix',{lengthMm:50,favorite:true})],50)?.id).toBe('e');
  });
});

describe('hoja de armado',()=>{
  const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.6,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof assemblyPages>[1];
  const pages=(f:Furniture,assembly=true)=>assemblyPages(f,metrics,id=>{const own=f.pieces.find(p=>p.id===id)!;return f.pieces.find(p=>p.definition===own.definition)!.code;},{assembly});
  it('solo sale si se pide',()=>{expect(pages(bajo(),false)).toEqual({pages:[],notices:[]});expect(pages(bajo()).pages).toHaveLength(1);});
  it('trae todos los tornillos de armado, una vez cada uno',()=>{
    for(const f of [alacena(),bajo(),placard(),vestidor()]){
      const blocks=pages(f).pages.flatMap(p=>p.columns.flat()),sum=blocks.reduce((all,b)=>all+b.lines.reduce((own,l)=>own+Number(l.value.match(/^\d+/)![0])*Number(l.text.join(' ').match(/ ×(\d+)$/)?.[1]||1),0)*Number(b.title.join(' ').match(/ ×(\d+)$/)?.[1]||1),0);
      expect(sum).toBe(screwPlan(f).totals[0].quantity);
    }
  });
  it('dos laterales con el mismo código y distintas uniones dicen cuál es cada uno; dos travesaños, adelante y atrás',()=>{
    const subs=pages(bajo()).pages.flatMap(p=>p.columns.flat()).map(b=>`${b.title[0]}: ${b.sub.join(' ')}`);
    expect(subs).toEqual(expect.arrayContaining(['P05 Lateral: Lado izquierdo','P05 Lateral: Lado derecho','P08 Travesaño: A 802 de la base, el de adelante','P08 Travesaño: A 802 de la base, el de atrás']));
  });
  it('sin uniones avisa en lugar de sacar una hoja vacía',()=>{
    const alone=pages(of([board('M/a','Panel',[600,18,700],[0,0,0])]));expect(alone.pages).toEqual([]);expect(alone.notices[0]).toContain('no se encontraron uniones');
  });
});
