import {describe,expect,it,vi} from 'vitest';
import type {Furniture} from '../lib/model';
import {computeHardware,hardwareTotals,matchFicha,type HardwareCatalogItem,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {pistonAt,planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {drawingChanged,hingeRows} from '../sketchup_offline/ui/HingeDoors';
import {hingeHolePages} from '../sketchup_offline/ui/pdfHingeHoles';
import {cutPiece} from './fixtures/hardwareFixture';
import {bajo,board,furnitureOf,place} from './fixtures/armadoFixture';

// bridge.ts se registra en window al importarse: acá alcanza con un objeto vacío.
vi.hoisted(()=>{(globalThis as {window?:unknown}).window??={};});
const {changedSetups,validSetups}=await import('../sketchup_offline/ui/hardwareState');

// 0.8.65 · Telescópica u oculta, cierre, alturas y pistones. Muebles SINTÉTICOS; no es SketchUp.
const confirmed=(f:Furniture):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference:{upAxis:2,frontAxis:1,frontSign:-1,confirmed:true}}});
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
/** Cajón con caja de `box` mm de largo en un cuerpo de 560. */
const cajon=(box=450)=>confirmed(furnitureOf('C','Cajonera',[board('C/li','Lateral',[18,560,400],[0,0,0]),board('C/ld','Lateral',[18,560,400],[582,0,0]),
  ...[0,1].flatMap(i=>[board(`C/f${i}`,'Frente cajón',[596,18,190],[2,-18,5+i*195]),...[0,1].map(side=>board(`C/c${i}${side}`,'Lateral cajón',[15,box,120],[side?554.5:30.5,0,40+i*195]))])],place.recto));
const alzada=()=>confirmed(furnitureOf('R','Alacena',[board('R/li','Lateral',[18,300,400],[0,0,0]),board('R/ld','Lateral',[18,300,400],[882,0,0]),board('R/t','Techo',[864,300,18],[18,0,382]),board('R/p','Puerta',[896,18,396],[2,-18,2])],place.recto));
const lines=(f:Furniture,setups:HardwareSetups={},catalog:HardwareCatalogItem[]=[])=>computeHardware({pieces:rowsOf(f)},[f],catalog,{},setups).lines.filter(line=>line.kind!=='handle');
const named=(f:Furniture,setups?:HardwareSetups,catalog?:HardwareCatalogItem[])=>lines(f,setups,catalog).map(line=>[line.ficha?.name||line.name,line.quantity]);
const plan=(f:Furniture,setups:HardwareSetups={})=>planFurniture(f,rowsOf(f),{},{},undefined,setups);
const item=(id:string,name:string,lengthMm?:number):HardwareCatalogItem=>({id,name,kind:'hardware',lengthMm});

describe('compra: el tipo y el cierre son artículos distintos',()=>{
  it('telescópica y oculta van en renglones separados, y la oculta es 10 mm más larga que la caja',()=>{
    expect(named(cajon())).toEqual([['Par de correderas telescópicas 450 mm',2]]);
    // Caja de 440: telescópica de 440 + 50 − 50 = 400; oculta, hasta 450.
    expect(named(cajon(440),{'C/f0':{runner:'hidden',close:'soft'},'C/f1':{close:'common'}})).toEqual([['Par de correderas telescópicas 400 mm, cierre común',1],['Par de correderas ocultas 450 mm, cierre suave',1]]);
  });
  it('las bisagras se parten por cierre; sin elegir, el nombre de siempre',()=>{
    const f=confirmed(bajo()),patas=['Pata 100 mm',4];
    expect(named(f)).toEqual([['Bisagra cazoleta 35 mm codo 0',4],patas]);
    expect(named(f,{'BM/p1':{close:'soft'},'BM/p2':{close:'common'}})).toEqual([['Bisagra cazoleta 35 mm codo 0, cierre suave',2],['Bisagra cazoleta 35 mm codo 0, cierre común',2],patas]);
  });
  it('la ficha tiene que ser del mismo tipo y cierre',()=>{
    const catalog=[item('t','Corredera telescópica 450',450),item('o','Corredera oculta 450 cierre suave',450),item('b','Bisagra codo 0'),item('s','Bisagra codo 0 soft close'),item('p','Pistón a gas 100 N'),item('x','Soporte para pistón')];
    const ficha=(...args:Parameters<typeof matchFicha> extends [unknown,...infer R]?R:never)=>matchFicha(catalog,...args).ficha?.id;
    expect([ficha('runner',450),ficha('runner',450,null,{runner:'hidden'}),ficha('runner',450,null,{runner:'hidden',close:'common'}),ficha('runner',450,null,{close:'soft'})]).toEqual(['t','o',undefined,undefined]);
    expect([ficha('hinge',null,null,{close:'soft'}),ficha('hinge',null,null,{close:'common'}),ficha('hinge',null),ficha('piston',null)]).toEqual(['s','b',undefined,'p']);
  });
  it('«sin freno» es cierre común',()=>{
    for(const name of ['Bisagra cazoleta 35 mm sin freno','Bisagra codo 0 sin cierre suave','Bisagra codo 0 no amortiguada','Bisagra sin sistema de freno']){
      const ficha=(close:'soft'|'common')=>matchFicha([item('n',name)],'hinge',null,null,{close}).ficha?.id;
      expect([name,ficha('soft'),ficha('common')]).toEqual([name,undefined,'n']);
    }
    expect(matchFicha([item('c','Bisagra codo 0 con freno sin tornillos')],'hinge',null,null,{close:'soft'}).ficha?.id).toBe('c');
  });
  it('una rebatible: bisagras según el ancho y sus pistones, también en la compra y los totales',()=>{
    const f=alzada();
    expect(named(f,{'R/p':{lift:true,pistons:'both'}})).toEqual([['Bisagra cazoleta 35 mm codo 0',2],['Pistón a gas 120 N para rebatible',2]]);
    const one=lines(f,{'R/p':{lift:true,pistons:'right',force:150}});
    expect(hardwareTotals(one,[])).toEqual(['2 bisagras','1 pistón']);
    expect(shoppingList([{id:'R',name:'Alacena',lines:one,manual:[]}],[]).map(row=>row.name)).toEqual(['Bisagra cazoleta 35 mm codo 0','Pistón a gas 150 N para rebatible']);
    // Ya elegida como rebatible, no hace falta el aviso.
    expect(computeHardware({pieces:rowsOf(f)},[f]).notes.join()).toContain('«Arriba»');
    expect(computeHardware({pieces:rowsOf(f)},[f],[],{},{'R/p':{lift:true}}).notes).toEqual([]);
  });
});

describe('dónde van',()=>{
  it('la altura escrita se usa si entra en el frente',()=>{
    const {drawers}=plan(cajon(),{'C/f0':{height:80},'C/f1':{height:180}});
    // Frente de 190: la telescópica mide 35, así que llega hasta 155.
    expect(drawers.map(d=>[d.height,d.custom,d.limits])).toEqual([[80,true,[0,155]],[30,false,[0,155]]]);
  });
  it('los pistones van a los dos costados y una puerta muy baja lo dice',()=>{
    const {placements,lifts}=plan(alzada(),{'R/p':{lift:true}});
    expect(placements.map(p=>[p.kind,p.side])).toEqual([['hinge','top'],['hinge','top'],['piston','left'],['piston','right']]);
    expect(lifts[0]).toMatchObject({at:[254,80],pistons:'both',custom:false});
    expect([pistonAt(400),pistonAt(200),pistonAt(170)]).toEqual([[256,80],[160,40],null]);
    const f=alzada(),open={...f,pieces:f.pieces.filter(p=>p.id!=='R/ld')};
    expect(plan(open,{'R/p':{lift:true}}).notes.join()).toContain('no hay laterales a los dos costados');
    // Con un solo pistón alcanza con el lateral de su lado.
    expect(plan(open,{'R/p':{lift:true,pistons:'left'}}).placements.map(p=>[p.kind,p.side])).toEqual([['hinge','top'],['hinge','top'],['piston','left']]);
    const none=plan(open,{'R/p':{lift:true,pistons:'right'}});
    expect([none.placements,none.notes.join()]).toEqual([[],expect.stringContaining('no hay un lateral a la derecha')]);
  });
  it('avisa volver a colocar solo si cambió algo de lo dibujado',()=>{
    const f=cajon(),was=(specs:Record<string,string>,sides={})=>({specs,sides});
    expect(drawingChanged(was({'C/f0':'','C/f1':'telescopic 30'}),plan(f))).toBe(false);
    expect(drawingChanged(was({'C/f0':''}),plan(f,{'C/f0':{runner:'hidden'}}))).toBe(true);
    expect(drawingChanged(was({'C/f0':'telescopic 30'}),plan(f,{'C/f0':{height:60}}))).toBe(true);
    // Lo que nunca se dibujó no se reclama.
    expect(drawingChanged(was({}),plan(f,{'C/f0':{height:60}}))).toBe(false);
    const lift={'R/p':{lift:true as const,pistons:'both' as const}};
    expect(drawingChanged(was({},{'R/p':'left'}),plan(alzada(),lift))).toBe(true);
    expect(drawingChanged(was({'R/p':'both 254 80 a 25'}),plan(alzada(),lift))).toBe(false);
    expect(drawingChanged(was({'R/p':'both 254 80 a 25'}),plan(alzada()))).toBe(true);
  });
});

describe('alturas de bisagras escritas con la herramienta',()=>{
  const guide=(f:Furniture):Furniture=>({...f,hingeHoles:[{pieceId:'BM/p1',side:'right',heights:[150,500]}]});
  it('mandan sobre las de la guía, conservan su lado y pasan a la guía al editar en la ventana',()=>{
    const {doors}=plan(guide(confirmed(bajo())),{'BM/p1':{heights:[90,400]}});
    expect(doors[0]).toMatchObject({side:'right',heights:[90,400],custom:true});
    expect(hingeRows(doors)[0]).toEqual({pieceId:'BM/p1',side:'right',heights:[90,400]});
    // Vaciadas a propósito, vuelven las automáticas; si no sirven, valen las de la guía.
    expect(plan(guide(confirmed(bajo())),{'BM/p1':{heights:[]}}).doors[0]).toMatchObject({heights:[110,606],custom:false,side:'right'});
    expect(plan(guide(confirmed(bajo())),{'BM/p1':{heights:[1,2,3]}}).doors[0].heights).toEqual([150,500]);
  });
  it('suman la hoja de agujeros aunque la guía no la tenga; una rebatible no',()=>{
    const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.6,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof hingeHolePages>[1],f=confirmed(bajo()),pages=(setups:HardwareSetups)=>hingeHolePages(f,metrics,id=>id,{setups}).pages.length;
    expect([pages({}),pages({'BM/p1':{heights:[]}}),pages({'BM/p1':{lift:true}}),pages({'BM/p1':{heights:[90,400]}})]).toEqual([0,0,0,1]);
  });
});

describe('lo guardado en el modelo',()=>{
  it('cambia solo lo pedido, null lo saca, y lo que no es un objeto se ignora',()=>{
    const old:HardwareSetups={a:{close:'soft',runner:'hidden'},b:{height:20}};
    expect(changedSetups(old,{a:{runner:null},b:{height:null},c:{close:'common'}})).toEqual({a:{close:'soft'},c:{close:'common'}});
    expect(old.a.runner).toBe('hidden');
    expect([validSetups(undefined),validSetups([1]),validSetups({a:1,b:{close:'soft'}})]).toEqual([{},{},{b:{close:'soft'}}]);
  });
});
