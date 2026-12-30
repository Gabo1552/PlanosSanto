import {describe,expect,it} from 'vitest';
import type {Furniture} from '../lib/model';
import type {HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {HARDWARE_HOLES_TITLE,HINGE_HOLES_TITLE,hingeHolePages} from '../sketchup_offline/ui/pdfHingeHoles';
import {bajo,board,furnitureOf,place} from './fixtures/armadoFixture';

// 0.8.70 · Correderas, pistones y rebatibles en la hoja de agujeros. Mueble SINTÉTICO con la cuenta hecha a mano; no es SketchUp.
/** 900 × 560 × 1400: dos cajones abajo, dos puertas al medio y una que abre hacia arriba. */
const torre=(transform=place.recto):Furniture=>furnitureOf('T','Torre',[
  board('T/li','Lateral',[18,560,1400],[0,0,0]),board('T/ld','Lateral',[18,560,1400],[882,0,0]),board('T/p','Piso',[864,560,18],[18,0,0]),board('T/t','Techo',[864,560,18],[18,0,1382]),
  board('T/e','Estante',[864,560,18],[18,0,440]),board('T/e2','Estante',[864,560,18],[18,0,990]),
  ...[0,1].flatMap(i=>[board(`T/f${i}`,'Frente cajón',[896,18,217],[2,-18,2+i*220]),...[0,1].map(s=>board(`T/c${i}${s}`,'Lateral cajón',[15,500,140],[s?854.5:30.5,0,40+i*220]))]),
  board('T/a','Puerta',[446,18,540],[2,-18,445]),board('T/b','Puerta',[446,18,540],[452,-18,445]),board('T/r','Puerta',[896,18,396],[2,-18,1002]),
],transform);
const setups:HardwareSetups={'T/r':{lift:true}},plan=(f:Furniture,more:HardwareSetups={})=>planFurniture(f,pieceRows(f),{},{},undefined,{...setups,...more});
const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.5,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof hingeHolePages>[1];
const sheet=(f:Furniture,own:HardwareSetups=setups,asked='T/a')=>hingeHolePages({...f,hingeHoles:asked?[{pieceId:asked,side:'left'}]:undefined},metrics,id=>id.split('/').pop()!,{setups:own});
const boards=(result:ReturnType<typeof sheet>)=>result.pages.flatMap(p=>p.blocks.map(b=>b.group.board));

describe('posiciones para agujerear',()=>{
  it('la telescópica, por su centro y desde el frente del lateral; la oculta, por sus tornillos',()=>{
    const {drawers}=plan(torre(),{'T/f1':{runner:'hidden'}});
    // Frente a 2 del piso + 30 + la mitad de 35 = 49,5. Caja de 500: guía de 500.
    expect(drawers[0].bases.map(b=>[b.panelId,b.face,b.height,b.from,b.length,b.screw])).toEqual([['T/li','right',49.5,0,500,null],['T/ld','left',49.5,0,500,null]]);
    // Caja a 260: la base de la oculta va 10 abajo (250) y los tornillos a 37 de ahí; arranca a 4 y el primero a 37.
    expect(drawers[1].bases[0]).toMatchObject({height:287,from:4,screw:37});
    expect(drawers[1].screwsMm).toBe(287);
  });
  it.each(['recto','corrido','girado'] as const)('la que abre hacia arriba: cazoletas, pistones y techo, %s',key=>{
    const [lift]=plan(torre(place[key])).lifts;
    // 896 de ancho: dos bisagras a 110 de las puntas. Pistón: a 12 de cada lateral. Techo: arranca en 18 y la puerta en 2.
    expect(lift.holes).toMatchObject({widthMm:896,cups:[110,786],ends:[28,868],roofs:[{panelId:'T/t',width:864,depth:560,front:37,at:[94,770]}]});
    // 238 por debajo del techo (1382).
    expect(lift.holes.pistons.map(b=>[b.panelId,b.face,b.height,b.front])).toEqual([['T/li','right',1144,25],['T/ld','left',1144,25]]);
  });
  it('espejado, cada cosa va en el otro lateral',()=>{
    const {lifts,drawers}=plan(torre(place.espejado));
    expect(lifts[0].holes.pistons.map(b=>[b.panelId,b.face])).toEqual([['T/ld','right'],['T/li','left']]);expect(drawers[0].bases[0]).toMatchObject({panelId:'T/ld',height:49.5});
  });
  it('un solo pistón, un solo lateral',()=>{expect(plan(torre(),{'T/r':{lift:true,pistons:'right'}}).lifts[0].holes).toMatchObject({ends:[868],pistons:[{panelId:'T/ld'}]});});
});

describe('la hoja',()=>{
  it('cada lateral una sola vez, con bisagras, correderas y pistones; y la rebatible con su techo',()=>{
    const result=sheet(torre()),list=boards(result);
    expect(result.title).toBe(HARDWARE_HOLES_TITLE);expect(result.notices).toEqual([]);
    expect(list.map(b=>`${b.kind} ${b.id.split('/').pop()}`)).toEqual(['door a','lift r','panel li','panel ld','roof t']);
    expect(list[2].holes.map(h=>`${h.kind} ${h.door} ${h.height}`)).toEqual(['runner f0 49.5','runner f1 269.5','base a 555','base a 875','piston r 1144']);
    expect(list[1].holes.map(h=>`${h.kind} ${h.height} ${h.front}`)).toEqual(['piston 28 80','cup 110 22','cup 786 22','piston 868 80']);
    // El techo, desde abajo: frente a la izquierda y la punta izquierda del mueble abajo. Al revés saldría espejado.
    expect(list[4]).toMatchObject({edge:'FRENTE',edgeLeft:true});expect(list[1]).toMatchObject({edge:'BISAGRAS',edgeLeft:false});
    expect(result.pages[0].intro.join(' ')).toContain('medidas de Häfele');
  });
  it('dos rebatibles iguales con el pistón en otro lado dicen cuál es cada una; el techo lleva las cuatro bases',()=>{
    const f=furnitureOf('T','Alacena',[board('T/li','Lateral',[18,330,400],[0,0,0]),board('T/ld','Lateral',[18,330,400],[1182,0,0]),board('T/d','Divisor',[18,330,364],[591,0,18]),board('T/p','Piso',[1164,330,18],[18,0,0]),board('T/t','Techo',[1164,330,18],[18,0,382]),
      board('T/r','Puerta',[596,18,396],[2,-18,2]),board('T/s','Puerta',[596,18,396],[602,-18,2])]);
    const result=hingeHolePages({...f,hingeHoles:[{pieceId:'T/li',side:'left'}]},metrics,id=>id==='T/s'?'r':id.split('/').pop()!,{setups:{'T/r':{lift:true},'T/s':{lift:true}}}),blocks=result.pages.flatMap(p=>p.blocks);
    expect(blocks.filter(b=>b.group.board.kind==='lift').map(b=>[b.sub.join(' ').match(/A \d+ de la izquierda/)?.[0],b.group.board.holes.filter(h=>h.kind==='piston').map(h=>h.height)])).toEqual([['A 2 de la izquierda',[28,577]],['A 602 de la izquierda',[19,568]]]);
    expect(blocks.find(b=>b.group.board.kind==='roof')!.group.board.holes.map(h=>h.height)).toEqual([94,470,694,1070]);
  });
  it('solo bisagras: la hoja de siempre',()=>{const result=hingeHolePages({...bajo(),hingeHoles:[{pieceId:'BM/p1',side:'left'}]},metrics,id=>id);expect(result.title).toBe(HINGE_HOLES_TITLE);expect(result.pages[0].intro.join(' ')).not.toContain('Häfele');});
  it('un mueble solo con cajones también puede pedirla; sin pedirla, nada',()=>{
    const f=torre();f.pieces=f.pieces.filter(p=>!/\/[abr]$/.test(p.id));
    expect(boards(sheet(f,{},'T/f0')).map(b=>b.id)).toEqual(['T/li','T/ld']);expect(sheet(f,{},'').pages).toEqual([]);
  });
  it('lo que no se pudo ubicar se avisa',()=>{
    const f=torre();f.pieces=f.pieces.filter(p=>p.id!=='T/t');
    expect(sheet(f).notices.join(' ')).toContain('no encontré el techo');
    const g=torre();g.pieces=g.pieces.filter(p=>p.id!=='T/ld');expect(sheet(g).notices.join(' ')).toMatch(/sin los agujeros de los pistones.*sin correderas/);
  });
});
