import {describe,expect,it} from 'vitest';
import {Matrix4} from 'three';
import {MEASURE_DEFAULTS,measureIssues,readLimit,type MeasureChoices,type MeasureLimits} from '../sketchup_offline/ui/measureRules';
import {shelfCandidates} from '../lib/shelfHoles';
import {board,furnitureOf,place} from './fixtures/armadoFixture';
import type {Furniture,RawNode} from '../lib/model';
import {matchFicha,movedSetup,pistonPack,saysForce,type HardwareCatalogItem,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {cutPiece} from './fixtures/hardwareFixture';
import {offerText,type RecoveryCopy} from '../sketchup_offline/ui/recovery';
import {assemblyPages} from '../sketchup_offline/ui/pdfAssembly';
import {barFicha,barOf,legFicha,roundSection} from '../sketchup_offline/ui/bars';
import {screwPlan,screwsText} from '../sketchup_offline/ui/screws';

// 0.9.1 · Las fallas que quedaron de la revisión de 0.8.72. Muebles SINTÉTICOS: X ancho, Y profundidad con el frente en −Y, Z arriba.
const body=(wide:number,tall=720,x=0,id='M/a'):RawNode[]=>[board(`${id}li`,'Lateral',[18,562,tall],[x,0,0]),board(`${id}ld`,'Lateral',[18,562,tall],[x+wide-18,0,0]),
  board(`${id}p`,'Piso',[wide-36,562,18],[x+18,0,0]),board(`${id}t`,'Techo',[wide-36,562,18],[x+18,0,tall-18]),board(`${id}f`,'Fondo',[wide-6,5.5,tall-6],[x+3,562,3])];
const divider=(id:string,x:number)=>board(`M/${id}`,'Divisor',[18,562,684],[x,0,18]),door=(id:string,wide:number,x:number,name='Puerta',z=3,tall=714)=>board(`M/${id}`,name,[wide,18,tall],[x,-18,z]);
const issues=(children:RawNode[],limits:Partial<MeasureLimits>={},choices?:MeasureChoices,transform=place.recto)=>measureIssues(furnitureOf('M','Mueble M1',children,transform),{...MEASURE_DEFAULTS,...limits},choices);
const of=(...args:Parameters<typeof issues>)=>issues(...args).map(i=>`${i.rule} ${i.ids.map(id=>id.split('/').pop()).join('+')}: ${i.text}`);

describe('0.9.1 · Medidas del taller',()=>{
  it('«Está bien» no tapa otro problema: vuelve al sacar el divisor o si se suma otra junta',()=>{
    const key=(children:RawNode[],rule:string)=>issues(children).find(i=>i.rule===rule)!.key;
    expect(key([...body(1700),divider('d',841)],'module')).not.toBe(key(body(1700),'module'));
    const four=(gap:number)=>[door('a',297,0,'Puerta',3,350),door('b',297,300+gap,'Puerta',3,350),door('c',297,0,'Puerta',355,350),door('d',297,300+gap,'Puerta',355,350)];
    // Las mismas cuatro puertas: 2 mm en las juntas de arriba y abajo, y después también en las de costado.
    const [one,two]=[four(0),four(-1)].map(list=>issues([...body(600),...list],{gap:3}).find(i=>i.rule==='gap'&&i.value===2)!);
    expect([one.ids.length,two.ids.length]).toEqual([4,4]);expect(one.key).not.toBe(two.key);
    expect(key(body(1000),'bay')).toBe('bay|1000|M/ald,M/ali');
  });
  it('tres módulos de 600 sobre una base, una tapa o las dos no son uno de 1800',()=>{
    const three=[0,1,2].flatMap(i=>body(600,720,i*600,`M/m${i}`)),top=board('M/tapa','Tapa',[1800,600,18],[0,-20,720]),base=board('M/base','Base',[1800,562,18],[0,0,-18]);
    expect(of([...three,top])).toEqual([]);expect(of([...three,base])).toEqual([]);expect(of([...three,top,base])).toEqual([]);
    // Un lateral de dos placas no es el final de un módulo: sigue contando el ancho entero.
    expect(of([...body(1300),board('M/x','Lateral',[18,562,720],[-18,0,0])],{bay:null})).toEqual(['module ali+ald: el módulo mide 1300 de ancho; hasta 1200, partilo en módulos']);
  });
  it('usa lo elegido en Herrajes: corrediza, abre hacia arriba, o una pieza con otro nombre que es puerta',()=>{
    const wide=[...body(828),door('a',825,1)],plain=[...body(828),door('a',825,1,'Panel')];
    expect(of(wide)).toHaveLength(1);
    expect(of(wide,{},{roles:{'M/a':'sliding'},setups:{}})).toEqual([]);expect(of(wide,{},{roles:{'M/a':'none'},setups:{}})).toEqual([]);
    expect(of(wide,{},{roles:{},setups:{'M/a':{lift:true}}})).toEqual([]);
    expect(of(plain)).toEqual([]);expect(of(plain,{},{roles:{'M/a':'door'},setups:{}})).toEqual(of(wide));
    // El mismo mueble, con otra elección, se vuelve a calcular.
    const f=furnitureOf('M','Mueble M1',wide),none={roles:{},setups:{}};
    expect([measureIssues(f,MEASURE_DEFAULTS,none),measureIssues(f,MEASURE_DEFAULTS,{roles:{'M/a':'sliding'},setups:{}}),measureIssues(f,MEASURE_DEFAULTS,none)].map(i=>i.length)).toEqual([1,0,1]);
  });
  it('un mueble en L: el ala también se controla',()=>{
    const turn=new Matrix4().makeRotationZ(Math.PI/2);
    // El ala sale hacia el frente: 1100 de largo, sin división y con un estante y una puerta anchos.
    const wing=body(1100,720,0,'M/w-').concat(board('M/w-e','Estante',[1064,540,18],[18,10,350]),board('M/w-door','Puerta',[1094,18,714],[3,-18,3])).map(n=>({...n,transform:new Matrix4().makeTranslation(600,-1100,0).multiply(turn).multiply(new Matrix4().fromArray(n.transform)).toArray()}));
    const l=[...body(800),...wing],expected=['bay','span','door'];
    expect(issues(body(800))).toEqual([]);
    const found=issues(l);expect(found.map(i=>i.rule)).toEqual(expected);expect(found.flatMap(i=>i.ids).every(id=>id.startsWith('M/w'))).toBe(true);
    for(const at of [place.girado,place.espejado])expect(issues(l,{},undefined,at).map(i=>i.rule)).toEqual(expected);
    // Un mueble común no se mira dos veces: ni el fondo ni las puertas son laterales.
    expect(of([...body(600),board('M/z','Zócalo',[564,18,80],[18,20,-80]),board('M/fg','Fondo',[564,18,684],[18,544,18]),board('M/e','Estante',[564,520,18],[18,10,350])],{bay:400,module:null,span:300})).toEqual(['bay ali+ald: 600 de ancho sin división; hasta 400','span e: 564 de luz sin apoyo; hasta 300']);
  });
  it('la luz no cuenta un piso con la obra adelante ni un estante con una faja pegada',()=>{
    const f=furnitureOf('M','Mueble M1',[...body(900),board('M/x','ABC M01 Piso',[864,540,18],[18,10,350])]);
    expect(shelfCandidates(f)).toEqual([]);expect(measureIssues(f,{...MEASURE_DEFAULTS,bay:null})).toEqual([]);
    const shelf=board('M/e','Estante',[864,540,18],[18,10,350]),strip=(wide:number,z=332,deep=60)=>board('M/s','Faja',[wide,deep,18],[18,10,z]);
    expect(of([...body(900),shelf])).toHaveLength(1);expect(of([...body(900),shelf,strip(864)])).toEqual([]);expect(of([...body(900),shelf,strip(864,332,50)])).toEqual([]);
    // Una faja corta o separada no lo refuerza.
    expect(of([...body(900),shelf,strip(300)])).toHaveLength(1);expect(of([...body(900),shelf,strip(864,300)])).toHaveLength(1);
  });
  it('avisa los frentes que se pisan más de 20, y no un vidrio dentro de su puerta',()=>{
    expect(of([...body(600),door('a',330,0),door('b',330,270)])).toEqual(['gap a+b: se pisan 60 mm; van 3']);
    expect(of([...body(600),door('a',400,0),door('b',260,70,'Puerta',73,574)])).toEqual([]);
  });
  it('controla el módulo con el piso en ranura, apenas corto o apoyado en el lateral de al lado',()=>{
    const sides=(wide:number)=>[board('M/li','Lateral',[18,562,720],[0,0,0]),board('M/ld','Lateral',[18,562,720],[wide-18,0,0])],floor=(from:number,to:number,id='p',z=0)=>board(`M/${id}`,'Piso',[to-from,562,18],[from,0,z]);
    const said=['bay li+ld: 1000 de ancho sin división; hasta 900'];
    expect(of([...sides(1000),floor(18,982)])).toEqual(said);expect(of([...sides(1000),floor(12,988)])).toEqual(said);expect(of([...sides(1000),floor(19.5,980.5)])).toEqual(said);
    // Una torre de 1000 que usa el lateral bajo del vecino.
    expect(of([...body(500),board('M/tl','Lateral',[18,562,2200],[1464,0,0]),floor(500,1464,'tp'),board('M/tt','Techo',[964,562,18],[500,0,2182])],{module:null})).toEqual(['bay ald+tl: 1000 de ancho sin división; hasta 900']);
  });
  it('un par desparejo se empareja y los divisores se cuentan bien',()=>{
    expect(of([...body(1203),door('a',700,0),door('b',500,703)],{bay:null,module:null})).toEqual(['door a: 700 de ancho de hoja; hasta 600. Entre las 2 (1203), van 2 de 600']);
    expect(of([...body(2400),door('a',2397,1)],{bay:null,module:null})[0]).toContain('van 4 de 597'.replace('van','Van')+', con un divisor para las del medio');
  });
  it('el espesor de un anafe o un televisor no es de placa, y los límites aceptan «mm» y guiones',()=>{
    expect(of([...body(600),board('M/an','Anafe',[560,490,50],[20,30,720]),board('M/tv','TV 55',[500,300,40],[20,30,300])])).toEqual([]);
    expect(readLimit('thicknesses','18 mm')).toEqual([18]);expect(readLimit('thicknesses','18-36')).toEqual([18,36]);expect(readLimit('thicknesses','18mm o 36mm')).toEqual([18,36]);expect(readLimit('span','800 mm')).toBe(800);
    expect(readLimit('span','8 metros')).toBeUndefined();expect(readLimit('span','-800')).toBeUndefined();
  });
});

const plan=(children:RawNode[],setups:HardwareSetups={},transform=place.recto)=>{const f:Furniture=furnitureOf('M','Mueble M1',children,transform);return planFurniture(f,f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name})),{},{},undefined,setups);};
describe('0.9.1 · Pistones y correderas',()=>{
  const cabinet=[board('M/li','Lateral',[18,300,360],[0,0,0]),board('M/ld','Lateral',[18,300,360],[582,0,0]),board('M/t','Techo',[564,300,18],[18,0,342]),board('M/p','Puerta',[596,18,356],[2,-18,2])],lift={'M/p':{lift:true as const}};
  it('avisa si la base del pistón cae sobre un estante; más atrás o a otra altura, no',()=>{
    // La base va a 254 del canto de arriba de la puerta (358): a 104 del piso, y a 25 del frente.
    const said=(z:number,y=0,transform=place.recto)=>plan([...cabinet,board('M/e','Estante',[564,280-y,18],[18,y,z])],lift,transform).lifts[0].issues;
    expect(said(95)).toEqual(['izquierda','derecha'].map(side=>`la base del pistón de la ${side} cae sobre Estante: cambiá su altura o corré esa pieza`));
    expect(said(95,0,place.girado)).toHaveLength(2);expect(said(130)).toEqual([]);expect(said(95,40)).toEqual([]);
    expect(plan([...cabinet,board('M/e','Estante',[300,280,18],[18,0,95])],lift).lifts[0].issues).toHaveLength(1);
  });
  const drawer=(z:number,tall:number)=>[board('M/li','Lateral',[18,500,700],[0,0,0]),board('M/ld','Lateral',[18,500,700],[582,0,0]),board('M/f','Frente cajón',[596,18,340],[2,-18,5]),
    ...[0,1].map(side=>board(`M/c${side}`,'Lateral cajón',[15,450,tall],[side?554.3:30.7,0,z]))];
  it('avisa si la telescópica queda fuera del alto de la caja, y entre qué alturas va',()=>{
    expect(plan(drawer(40,200)).drawers[0].issues).toEqual([]);
    expect(plan(drawer(100,150)).drawers[0].issues).toEqual(['la corredera a 30 mm del canto de abajo del frente queda fuera de la caja: va entre 85,5 y 219,5']);
    expect(plan(drawer(100,150),{'M/f':{height:90}}).drawers[0].issues).toEqual([]);
    expect(plan(drawer(40,120),{'M/f':{height:200}}).drawers[0].issues[0]).toContain('va entre 25,5 y 129,5');
    // La oculta va debajo de la caja: su altura sale de ahí.
    expect(plan(drawer(100,150),{'M/f':{runner:'hidden'}}).drawers[0].issues.join()).not.toContain('fuera de la caja');
  });
  it('una puerta de varias piezas guarda lo elegido en una sola, y «Automático» lo saca de verdad',()=>{
    const setups:HardwareSetups={'M/b':{codo:9,close:'soft'}};
    expect(movedSetup(setups,'M/a',['M/a','M/b'],{codo:null})).toEqual({'M/b':{codo:null,close:null},'M/a':{codo:null,close:'soft'}});
    expect(movedSetup({'M/a':{codo:9}},'M/a',['M/a'],{close:'soft'})).toEqual({'M/a':{close:'soft'}});expect(movedSetup({},'M/a',undefined,{codo:18})).toEqual({'M/a':{codo:18}});
  });
  it('lee bien las fichas: fuerza inversa, kilos de la puerta y juegos',()=>{
    const item=(name:string):HardwareCatalogItem=>({id:name,name,kind:'hardware'} as HardwareCatalogItem),of=(...list:string[])=>{const {ficha,warning}=matchFicha(list.map(item),'piston',null,null,{force:60});return ficha?.name??warning;};
    expect(['Pistón 60 N','Pistón 10 kg','Pistón para puertas de 6 kg','Pistón hasta 6 kg','Pistón 100 N puerta de 8 kg','Pistón a gas 8 kg'].map(saysForce)).toEqual([60,100,undefined,undefined,100,80]);
    expect(of('Pistón para puertas de 6 kg')).toBe('La ficha «Pistón para puertas de 6 kg» no dice la fuerza: agregala al nombre');
    expect(of('Pistón fuerza inversa 60 N')).toBe('Sin ficha en la biblioteca');expect(of('Pistón fuerza inversa 60 N','Pistón 60 N')).toBe('Pistón 60 N');
    expect(['Kit 2 pistones 60 N','Par de pistones 60 N','Pistón 60 N x 2 u','Pistón 60 N x 250','Pistón 60 N'].map(pistonPack)).toEqual([2,2,2,1,1]);
    expect(of('Par de pistones 60 N')).toBe('La ficha «Par de pistones 60 N» trae 2: hacé una por pistón, o agregala a mano');expect(of('Par de pistones 60 N','Pistón 60 N')).toBe('Pistón 60 N');
  });
});

describe('0.9.1 · Tornillos, barras y patas',()=>{
  const desk=(plan:ReturnType<typeof screwPlan>)=>plan.joints.filter(j=>j.kind==='desk').map(j=>j.count),top=(id:string,wide:number,deep:number,x:number,y:number,z=714,name='Tapa')=>board(`M/${id}`,name,[wide,deep,18],[x,y,z]);
  const side=(id:string,x:number,name='Lateral',y=0)=>board(`M/${id}`,name,[18,600,714],[x,y,0]);
  it('un escritorio en L lleva los tornillos de sus dos tapas regrosadas; en un placard, los de la suya y no los del piso',()=>{
    const l=furnitureOf('M','Escritorio en L',[side('a',0),side('b',1782),top('t1',1800,600,0,0,732),top('r1',1800,600,0,0,714,'Regrosado'),top('t2',600,900,0,600,732),top('r2',600,900,0,600,714,'Regrosado')]);
    expect(desk(screwPlan(l))).toEqual([10,10]);
    const placard=[board('M/li','Lateral',[18,600,2400],[0,0,0]),board('M/ld','Lateral',[18,600,2400],[1882,0,0]),board('M/p','Piso',[1864,600,18],[18,0,18]),board('M/p2','Base',[1864,600,18],[18,0,0]),top('t',800,600,18,0,732),top('r',800,600,18,0,714,'Regrosado')];
    expect(desk(screwPlan(furnitureOf('M','Placard con escritorio',placard)))).toEqual([10]);
    expect(desk(screwPlan(furnitureOf('M','Placard',placard)))).toEqual([]);
    // La tapa sola, sin laterales dibujados.
    expect(desk(screwPlan(furnitureOf('M','Escritorio',[top('t',1400,600,0,0,18),top('r',1400,600,0,0,0,'Regrosado')])))).toEqual([10]);
  });
  it('la «Pata» de placa de un escritorio es un lateral; una mesada queda afuera y se dice',()=>{
    const f=furnitureOf('M','Escritorio',[side('a',0,'Pata izq'),side('b',1382,'Pata der'),top('t',1400,600,0,0)]),plan=screwPlan(f);
    expect(screwsText(plan)).toBe('4 de 50 mm');expect(plan.skipped).toEqual([]);
    expect(screwPlan(furnitureOf('M','Bajo',[side('a',0),top('t',1400,600,0,0,714,'Mesada')])).skipped).toEqual(['M/t']);
  });
  it('dos pares iguales de placas finas se avisan una sola vez en la hoja de armado',()=>{
    const pair=(id:string,x:number):RawNode[]=>['a','b'].map((side,i):RawNode=>({id:`M/${id}${side}`,name:id+side,kind:'group',transform:new Matrix4().toArray(),children:[board(`M/${id}${side}/l`,'Lateral',[15,560,720],[x+i*15,0,0]),board(`M/${id}${side}/p`,'Piso',[300,560,18],[i?x+30:x-300,0,0])]} as unknown as RawNode));
    const f=furnitureOf('M','Cuatro módulos',[...pair('p',300),...pair('q',1300)]),metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.6,getCharacterSet:()=>Array.from({length:0x2200},(_,k)=>k)}} as unknown as Parameters<typeof assemblyPages>[1];
    expect(screwPlan(f).thin).toHaveLength(2);
    expect(assemblyPages(f,metrics,id=>id.endsWith('a/l')?'P01':'P02',{assembly:true}).notices.filter(text=>text.includes('placas finas'))).toEqual([expect.stringMatching(/^P01 con P02: dos placas finas pegadas/)]);
  });
  it('un agujero de paso no parte la unión en dos; un recorte sí',()=>{
    // El lateral con un hueco de `gap` justo donde apoya el piso: dos tramos de cara que siguen siendo una sola pieza.
    const holed=(gap:number)=>{const f=furnitureOf('M','Bajo',[side('a',0),board('M/p','Piso',[500,600,18],[18,0,0])]),panel=f.pieces[0],[x,y,z]=[[0,18],[0,600],[0,714]],box=(y0:number,y1:number):RawNode=>board('q','q',[18,y1-y0,z[1]],[x[0],y0,0]);
      const parts=[box(y[0],300-gap/2),box(300+gap/2,y[1])].map(n=>n.mesh!),from=[0,300+gap/2];
      panel.mesh={...panel.mesh,vertices:parts.flatMap((m,i)=>m.vertices.map(v=>[v[0],v[1]+from[i],v[2]] as [number,number,number])),triangles:parts.flatMap((m,i)=>m.triangles.map(t=>t.map(n=>n+(i?parts[0].vertices.length:0)) as [number,number,number]))};delete panel.mesh.faceMaterials;return screwPlan(f).joints.map(j=>j.count);};
    expect(holed(15)).toEqual([2]);expect(holed(80)).toEqual([2,2]);
  });
  it('solo lo redondo es «Ø»: un perfil U o un tubo cuadrado dice sus dos medidas',()=>{
    const circle=(n:number)=>Array.from({length:n},(_,i):[number,number]=>[12.5*Math.cos(2*Math.PI*i/n),12.5*Math.sin(2*Math.PI*i/n)]),square=(r:number):[number,number][]=>[[-r,-r],[r,-r],[r,r],[-r,r]];
    expect([circle(24),circle(12),[...circle(24),...circle(24).map(([u,v]):[number,number]=>[u*.9,v*.9])]].map(roundSection)).toEqual([true,true,true]);
    expect([[...square(12.5),...square(11),...square(12.5),...square(11)],[...square(12.5),...square(12.5),...square(10)]].map(roundSection)).toEqual([false,false]);
    expect(barOf('Perfil U',[682,25,25],false)?.article).toBe('Perfil U 25 × 25 mm');
  });
  it('fichas: «10 a 15 cm» y «25 x 0,8 mm»',()=>{
    expect([90,100,120,150,170].map(mm=>legFicha('Pata regulable 10 a 15 cm',mm))).toEqual([true,true,true,true,false]);expect(legFicha('Pata 10-15 cm',120)).toBe(true);expect(legFicha('Pata 100 a 150 mm',120)).toBe(true);
    expect(barFicha('Barral 25 x 0,8 mm','Barral',[25,25])).toBe(true);expect(barFicha('Barral 19 x 0,8 mm','Barral',[25,25])).toBe(false);expect(barFicha('Barral oval 30 x 15','Barral',[30,15])).toBe(true);
  });
});

describe('0.9.1 · Copia de recuperación',()=>{
  const copy=(more:Partial<RecoveryCopy>):RecoveryCopy=>({kind:'own',from:'k',missing:0,path:'',name:'bajo.skp',at:'x',revision:1,furniture:[],...more});
  it('si no se pudo traer dice eso, y no que hay una guía más nueva',()=>{
    expect(offerText(copy({}))).toBe('Hay cambios sin guardar que no se pudieron traer. Probá «Recuperar» de nuevo.');
    expect(offerText(copy({kind:'older',missing:1}))).toBe('Hay cambios sin guardar, pero la guía de este archivo se guardó después o en otra computadora. 1 mueble no está en este archivo: sigue en la copia. Probá abrir el autoguardado de SketchUp.');
  });
});
