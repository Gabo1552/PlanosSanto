import {describe,expect,it} from 'vitest';
import type {Furniture,RawNode} from '../lib/model';
import {piecePlaces} from '../lib/placement';
import {pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {barLength} from '../sketchup_offline/ui/bars';
import {computeHardware,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {WEAK_PISTON,shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {lostEdits,type Lost} from '../sketchup_offline/ui/lostFurniture';
import {hingeHolePages} from '../sketchup_offline/ui/pdfHingeHoles';
import {offerText,type RecoveryCopy} from '../sketchup_offline/ui/recovery';
import {screwPlan,screwsText} from '../sketchup_offline/ui/screws';
import {board,furnitureOf,place} from './fixtures/armadoFixture';

// 0.8.72 · Lo encontrado al revisar 0.8.67 a 0.8.71. Muebles SINTÉTICOS con la cuenta hecha a mano; no es SketchUp.
const of=(children:RawNode[],transform=place.recto,name='Mueble')=>furnitureOf('M',name,children,transform);
const plan=(f:Furniture,setups:HardwareSetups={})=>planFurniture(f,pieceRows(f),{},{},undefined,setups);
const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.5,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof hingeHolePages>[1];
const notices=(f:Furniture,setups:HardwareSetups={})=>hingeHolePages({...f,hingeHoles:[{pieceId:f.pieces[0].id,side:'left'}]},metrics,id=>id.split('/').pop()!,{setups}).notices;
const everywhere=Object.keys(place) as (keyof typeof place)[];

/** 1200 de ancho con un divisor retirado `back` del frente. Las puertas cierran contra los laterales. */
const conDivisor=(back:number,extra:RawNode[]=[],transform=place.recto)=>of([board('M/li','Lateral',[18,560,720],[0,0,0]),board('M/ld','Lateral',[18,560,720],[1182,0,0]),
  board('M/d','Divisor',[18,560-back,684],[591,back,18]),board('M/p','Piso',[1164,560,18],[18,0,0]),board('M/t','Techo',[1164,560,18],[18,0,702]),...extra],transform);
const puertas=[board('M/a','Puerta',[596,18,716],[2,-18,2]),board('M/b','Puerta',[596,18,716],[602,-18,2])];

describe('agujeros: todo se mide desde el mismo frente',()=>{
  it.each(everywhere)('la base en un divisor retirado 20 va a 17 de su canto, %s',key=>{
    const f=conDivisor(20,puertas,place[key]),doors=planFurniture(f,pieceRows(f),{'M/a':'right','M/b':'left'}).doors;
    // Espejado, cada puerta agarra del otro lado: alcanza con mirar por tablero.
    const fronts=[...new Set(doors.flatMap(d=>d.bases.map(b=>`${b!.panelId} ${b!.front}`)))];
    if(key.startsWith('espejado'))expect(fronts.sort()).toEqual(['M/ld 37','M/li 37']);else expect(fronts).toEqual(['M/d 17']);
  });
  it('hasta 3 mm es juego del dibujo; casi en el canto, avisa',()=>{
    const front=(back:number)=>{const f=conDivisor(back,puertas);return planFurniture(f,pieceRows(f),{'M/a':'right'}).doors[0];};
    expect(front(0).bases[0]!.front).toBe(37);expect(front(3).bases[0]!.front).toBe(37);expect(front(20).issues).toEqual([]);
    expect(front(28).bases[0]!.front).toBe(9);expect(front(28).issues.join()).toContain('la base queda a menos de 12 mm del canto');
  });
  it('una puerta inserta sigue corriendo la base lo que entra',()=>{
    const f=conDivisor(18,[board('M/a','Puerta',[567,18,678],[21,0,21])]),[door]=planFurniture(f,pieceRows(f),{'M/a':'left'}).doors;expect(door.bases[0]!.front).toBe(55);
    // El divisor retirado justo lo que entra la puerta: 37 desde su propio canto.
    expect(planFurniture(f,pieceRows(f),{'M/a':'right'}).doors[0].bases[0]!.front).toBe(37);
  });
  const cajon=(name='Lateral cajón')=>[board('M/f','Frente cajón',[596,18,300],[2,-18,2]),...[0,1].map(s=>board(`M/c${s}`,name,[15,450,200],[s?563.5:30.5,0,40]))];
  it('con un lateral más atrás, las dos telescópicas arrancan a la par y se avisa; la oculta pide emparejar',()=>{
    const f=conDivisor(20,cajon()),[tele]=plan(f).drawers;
    expect(tele.bases.map(b=>[b.panelId,b.from])).toEqual([['M/li',20],['M/d',0]]);expect(tele.issues).toEqual(['un lateral está 20 mm más atrás que el otro: las dos correderas arrancan ahí, y en la caja también van 20 más atrás']);
    const [hidden]=plan(f,{'M/f':{runner:'hidden'}}).drawers;
    expect(hidden.bases.map(b=>[b.panelId,b.from,b.screw])).toEqual([['M/li',4,37],['M/d',0,17]]);expect(hidden.issues.join()).toContain('emparejalos');
    expect(plan(conDivisor(0,cajon())).drawers[0]).toMatchObject({issues:[],bases:[{from:0},{from:0}]});
  });
  it('el pistón contra un lateral retirado descuenta el retiro',()=>{
    const lift=(back:number)=>plan(of([board('M/li','Lateral',[18,560,400],[0,0,0]),board('M/ld','Lateral',[18,560-back,400],[882,back,0]),board('M/t','Techo',[864,560,18],[18,0,382]),board('M/p','Puerta',[896,18,396],[2,-18,2])]),{'M/p':{lift:true}}).lifts[0];
    expect(lift(0).holes.pistons.map(b=>b.front)).toEqual([25,25]);expect(lift(10).holes.pistons.map(b=>b.front)).toEqual([25,15]);
    expect(lift(20).holes.pistons.map(b=>b.front)).toEqual([25,5]);expect(lift(20).issues.join()).toContain('la base del pistón queda a 5 mm de su canto');
  });
});

describe('correderas en el mueble y no en la caja',()=>{
  const drawer=(by:number,name:string,group:string)=>of([board('M/li','Lateral',[18,560,700],[0,0,0]),board('M/ld','Lateral',[18,560,700],[582,0,0]),
    board(`${group}/f`,'Frente cajón',[558,18,300],[21,by-18,5]),...[0,1].map(s=>board(`${group}/c${s}`,name,[15,450,200],[s?554.5:30.5,by,40]))]);
  it.each([['inserto',18],['detrás de una puerta',60]] as const)('cajón %s: van a los laterales, desde donde arranca la caja',(_,by)=>{
    for(const [name,group] of [['Lateral cajón','M'],['Lateral','M/caj']]){
      const [own]=plan(drawer(by,name,group)).drawers;expect(own.bases.map(b=>[b.panelId,b.from])).toEqual([['M/li',by],['M/ld',by]]);
    }
  });
  it('si no hay laterales del mueble, lo dice',()=>{
    const f=of([board('M/li','Lateral',[18,560,700],[0,0,0]),board('M/caj/f','Frente cajón',[558,18,300],[21,-18,5]),...[0,1].map(s=>board(`M/caj/c${s}`,'Lateral',[15,450,200],[s?554.5:30.5,0,40]))]),result=plan(f);
    expect(result.placements.filter(p=>p.kind==='runner')).toEqual([]);expect(result.notes.join()).toContain('no encontré los laterales');
  });
});

describe('lo elegido a mano que ya no sirve o no alcanza se dice',()=>{
  const lift=(setup:HardwareSetups['x'])=>({f:of([board('M/li','Lateral',[18,300,600],[0,0,0]),board('M/ld','Lateral',[18,300,600],[1182,0,0]),board('M/t','Techo',[1164,300,18],[18,0,582]),board('M/p','Puerta',[1196,18,596],[2,-18,2])]),setups:{'M/p':{lift:true,...setup}} as HardwareSetups});
  it('un pistón que no sostiene la puerta sale en la hoja y en la compra',()=>{
    const {f,setups}=lift({force:60}),lines=computeHardware({pieces:pieceRows(f)},[f],[],{},setups).lines,shop=shoppingList([{id:f.id,name:f.name,lines,manual:[]}]);
    expect(notices(f,setups).join()).toMatch(/p: la puerta pesa unos .* kg y dos pistones de 60 N sostienen hasta/);
    expect(shop.find(item=>/60 N/.test(item.name))!.pending).toContain(WEAK_PISTON);expect(shoppingCsv(shop)).toContain(WEAK_PISTON);
    const ok=lift({}),fine=computeHardware({pieces:pieceRows(ok.f)},[ok.f],[],{},ok.setups).lines;
    expect(fine.some(line=>line.weak)).toBe(false);
    // Con ficha también.
    const catalog=[{id:'x',name:'Pistón a gas 60 N',sku:'P60',kind:'hardware'}] as unknown as Parameters<typeof shoppingList>[1],withFicha=computeHardware({pieces:pieceRows(f)},[f],catalog as never,{},setups).lines;
    expect(withFicha.find(line=>line.kind==='piston')!.ficha?.id).toBe('x');expect(shoppingList([{id:f.id,name:f.name,lines:withFicha,manual:[]}],catalog).find(item=>item.sku==='P60')!.pending).toContain(WEAK_PISTON);
  });
  it('alturas de bisagras, de corredera y lugar del pistón',()=>{
    const f=conDivisor(0,puertas);
    expect(plan(f,{'M/a':{heights:[1,2]}}).doors[0].issues).toEqual(['cambió la puerta y las alturas escritas ya no sirven; se usan las automáticas']);
    expect(notices(f,{'M/a':{heights:[1,2]}}).join()).toContain('a: cambió la puerta');
    expect(planFurniture({...f,hingeHoles:[{pieceId:'M/a',side:'left',heights:[150,600]}]},pieceRows(f),{},{},undefined,{'M/a':{heights:[1,2]}}).doors[0].issues.join()).toContain('se usan las de la guía');
    expect(plan(f,{'M/a':{heights:[]}}).doors[0].issues).toEqual([]);
    const own=lift({pistonAt:[900,80]});expect(notices(own.f,own.setups).join()).toContain('el lugar elegido para el pistón ya no sirve');
    const g=conDivisor(0,[board('M/f','Frente cajón',[596,18,300],[2,-18,2])]);expect(plan(g,{'M/f':{height:900}}).drawers[0].issues.join()).toContain('la altura escrita ya no sirve');
  });
});

describe('techo de dos tablas en una rebatible',()=>{
  const f=(right:number)=>of([board('M/li','Lateral',[18,300,400],[0,0,0]),board('M/ld','Lateral',[18,300,400],[882,0,0]),board('M/t1','Techo',[432,300,18],[18,0,382]),...(right?[board('M/t2','Techo',[right,300,18],[882-right,0,382])]:[]),board('M/p','Puerta',[896,18,396],[2,-18,2])]);
  it('cada base sale en la tabla que tiene arriba',()=>{
    const own=plan(f(432),{'M/p':{lift:true}}).lifts[0];
    // La puerta arranca en 2: bisagras en 112 y 788. La segunda tabla empieza en 450.
    expect(own.holes.roofs.map(p=>[p.panelId,p.at])).toEqual([['M/t1',[94]],['M/t2',[338]]]);expect(own.issues.filter(i=>/techo/.test(i))).toEqual([]);
  });
  it('donde no hay techo, avisa',()=>{
    const wide=of([board('M/li','Lateral',[18,300,400],[0,0,0]),board('M/ld','Lateral',[18,300,400],[882,0,0]),board('M/t1','Techo',[600,300,18],[18,0,382]),board('M/p','Puerta',[896,18,396],[2,-18,2])]),own=plan(wide,{'M/p':{lift:true}}).lifts[0];
    expect(own.holes.roofs.map(p=>p.at)).toEqual([[94]]);expect(own.issues).toContain('a 786 mm de la punta izquierda no hay techo donde atornillar la bisagra');
  });
});

describe('tornillos',()=>{
  const modulo=(id:string,x:number,z:number,extra:RawNode[]=[]):RawNode[]=>[board(`${id}/li`,'Lateral',[18,560,2000],[x,0,z]),board(`${id}/ld`,'Lateral',[18,560,2000],[x+782,0,z]),
    board(`${id}/p`,'Piso',[764,560,18],[x+18,0,z]),board(`${id}/t`,'Techo',[764,560,18],[x+18,0,z+1982]),board(`${id}/e`,'Estante',[764,560,18],[x+18,0,z+900]),...extra];
  const suelto=(id:string,x:number,z:number)=>[board(`${id}/fr`,'Frente cajón',[760,18,200],[x+20,0,z+100]),...[0,1].map(s=>board(`${id}/lc${s}`,'Lateral cajón',[15,500,150],[x+(s?754.5:30.5),18,z+120])),
    board(`${id}/tc`,'Trasera cajón',[709,15,150],[x+45.5,503,z+120]),board(`${id}/fc`,'Fondo cajón',[709,485,3],[x+45.5,18,z+120])];
  it('un módulo con un cajón suelto adentro sigue siendo un módulo',()=>{
    const f=of([...modulo('M/a',0,0),...modulo('M/b',800,0,suelto('M/b',800,0))]),drawers=piecePlaces(f).drawers;
    expect([...drawers].map(id=>id.split('/').pop()).sort()).toEqual(['fc','lc0','lc1','tc']);
    // Cada módulo: 6 uniones de 2. La caja: 2 de 2, sin delantera donde atornillar el frente. Entre módulos, 4 de 30.
    expect(screwsText(screwPlan(f))).toBe('28 de 50 mm · 4 de 30 mm');
  });
  it('en su propio grupo, toda la caja sigue siendo del cajón',()=>{
    const f=of([...modulo('M/a',0,0),...suelto('M/a/caj',0,0),board('M/a/caj/x','Refuerzo',[700,60,15],[50,200,130])]);
    expect(piecePlaces(f).drawers.has('M/a/caj/x')).toBe(true);expect(piecePlaces(f).drawers.has('M/a/li')).toBe(false);
  });
  it('en un esquinero, el lateral que mira al frente lleva sus tornillos; una puerta sin nombre, no',()=>{
    const f=(name:string)=>of([board('M/li','Lateral',[18,900,720],[0,0,0]),board('M/lx',name,[400,18,720],[500,-18,0]),board('M/p','Piso',[882,900,18],[18,0,0]),board('M/t','Techo',[882,900,18],[18,0,702])]);
    const through=(name:string)=>screwPlan(f(name)).joints.filter(j=>j.through==='M/lx').length;
    expect(through('Lateral')).toBe(2);expect(through('Tablero')).toBe(0);
  });
  it('módulos apilados: 4 de 30 y ninguno de 50 entre ellos',()=>{
    // Tapa pasante abajo: el de arriba apoya su piso y también los cantos de sus laterales.
    const f=of([...modulo('M/a',0,0).filter(p=>p.id!=='M/a/t'),board('M/a/t','Tapa',[800,560,18],[0,0,2000]),...modulo('M/b',0,2018)]),between=screwPlan(f).joints.filter(j=>j.through.slice(0,3)!==j.into[0].slice(0,3));
    expect(between.map(j=>[j.kind,j.count,j.screwMm])).toEqual([['modules',4,30]]);
    // Una cajonera con laterales hasta arriba bajo la tapa de un escritorio.
    const desk=of([board('M/tapa','Tapa',[1400,600,18],[0,0,732]),board('M/l','Lateral',[18,600,732],[1382,0,0]),board('M/c/li','Lateral',[18,560,732],[0,0,0]),board('M/c/ld','Lateral',[18,560,732],[382,0,0]),board('M/c/p','Piso',[364,560,18],[18,0,0]),board('M/c/t','Techo',[364,560,18],[18,0,714])],place.recto,'Mueble recibidor');
    expect(screwPlan(desk).joints.filter(j=>j.through==='M/tapa'||j.into.includes('M/tapa')).map(j=>[j.kind,j.into[0]==='M/tapa'?j.through:j.into[0]])).toEqual([['edge','M/l'],['modules','M/c/t']]);
    // Sin tornillos entre módulos en Cantidades del taller, tampoco aparecen de 50.
    expect(screwPlan(f,[],{},{hinge:4,runner:12,piston:4,drawerFront:4,modules:0}).joints.every(j=>j.through.slice(0,3)===j.into[0].slice(0,3))).toBe(true);
  });
});

describe('barras y copia',()=>{
  it('el largo de la barra se lee también en milímetros',()=>{
    const length=(name:string,lengthMm?:number)=>barLength({name,lengthMm});
    expect(length('Perfil J 6000mm')).toBe(6000);expect(length('Barral 25 x 3000 mm')).toBe(3000);expect(length('Perfil J 2 m')).toBe(2000);expect(length('Perfil J',2500)).toBe(2500);/* 0.9.4: si no dicen lo mismo, manda el nombre. */expect(length('Perfil J 6000mm',2500)).toBe(6000);
    // Un código, dos números o una medida corta no son el largo.
    for(const name of ['Perfil J','Perfil J 450 mm','Perfil 2000/3000','Perfil A4500','Perfil J 45001'])expect(length(name)).toBe(3000);
  });
  it('lo editado de un mueble que salió del modelo sigue yendo a la copia',()=>{
    const f=conDivisor(0),source={id:'x',name:'x',source:'demo',createdAt:'',updatedAt:'',revision:0,furniture:[f]} as never,kept={source,orphans:[],names:{},renumbered:true};
    const lost:Lost=new Map([['M',{name:'a',index:0,unsaved:true,kept}],['N',{name:'b',index:1,unsaved:false,kept}],['O',{name:'c',index:2,unsaved:true,told:true,kept}]]);
    expect(lostEdits(lost).map(item=>[item.id,item.renumber])).toEqual([['M',true]]);
  });
  it('un archivo sin ninguno de sus muebles manda a abrir el autoguardado',()=>{
    const copy={kind:'absent',from:'x',missing:2,path:'',name:'',at:'',revision:1,furniture:[]} as RecoveryCopy;
    expect(offerText(copy)).toBe('Hay cambios sin guardar de 2 muebles que no están en este archivo: siguen en la copia. Probá abrir el autoguardado de SketchUp.');
    expect(offerText({...copy,missing:1})).toContain('de 1 mueble que no está en este archivo: sigue en la copia');
  });
});
