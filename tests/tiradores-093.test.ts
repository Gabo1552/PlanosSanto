import {readFileSync,writeFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {bounds,type Furniture} from '../lib/model';
import {computeHardware,hardwareTotals,type HardwareCatalogItem,type HardwareRoles,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {HANDLE_DEFAULTS,centersOf,handleChoice,handleItems,handlesOf,handleSpot,hungName,lockSpot,sameInColor,saveHandles,savedHandles,saysColor,type HandleChoice,type HandlePrefs,type Leaf} from '../sketchup_offline/ui/handles';
import {SUGGESTED_HARDWARE} from '../sketchup_offline/ui/suggestedHardware';
import {hingeHolePages} from '../sketchup_offline/ui/pdfHingeHoles';
import {shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {buildObra} from '../sketchup_offline/ui/obra';
import {drawingChanged} from '../sketchup_offline/ui/HingeDoors';
import {colorPrefs,frontsChanged} from '../sketchup_offline/ui/HandlesPanel';
import type {CutlistData} from '../sketchup_offline/ui/cutlistModel';
import {cutPiece} from './fixtures/hardwareFixture';
import {alacena,bajo,board,furnitureOf,place,placard} from './fixtures/armadoFixture';
import {CASES_094} from './fixtures/tiradores094';

vi.hoisted(()=>{(globalThis as {window?:unknown}).window??={};});

// 0.9.3 · Tiradores y cerraduras. Las cuentas se comparan con medidas hechas a mano y con las de hardware_plan.rb: los muebles SINTÉTICOS y lo
// que da la ventana quedan en un JSON que lee sketchup_offline/test/hardware_plan_test.rb. Si cambia una regla:
// FIXTURE=1 npx vitest run tests/tiradores-093.test.ts lo escribe de nuevo.
const FILE='tests/fixtures/tiradores-093.json';
const reference={upAxis:2 as const,frontAxis:1 as const,frontSign:-1 as const,confirmed:true};
const confirmed=(f:Furniture):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference}});
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
const choice=(more:Partial<HandleChoice>={}):HandleChoice=>({on:true,item:null,warning:null,centers:128,color:'negro',named:false,...more});
const body=(id:string,name:string,z:number,height:number,rest:ReturnType<typeof board>[],transform=place.recto)=>confirmed(furnitureOf(id,name,[
  board(`${id}/li`,'Lateral',[18,560,height],[0,0,z]),board(`${id}/ld`,'Lateral',[18,560,height],[582,0,z]),board(`${id}/t`,'Techo',[564,560,18],[18,0,z+height-18]),board(`${id}/fondo`,'Fondo',[600,3,height],[0,560,z]),...rest],transform));
/** Un frente de cada alto, una puerta que abre hacia arriba y una angosta. */
const mixto=(transform=place.recto)=>body('MX','Mixto',0,1600,[
  board('MX/f0','Frente cajón',[596,18,100],[2,-18,2]),board('MX/f1','Frente cajón',[596,18,200],[2,-18,105]),board('MX/p0','Puerta',[596,18,396],[2,-18,310]),
  board('MX/p1','Puerta',[50,18,400],[2,-18,710]),board('MX/p2','Puerta',[540,18,180],[56,-18,710]),board('MX/p3','Puerta',[540,18,600],[56,-18,900])],transform);
const alta=(transform=place.recto)=>body('AT','Módulo de cocina',1400,700,[board('AT/p','Puerta',[596,18,696],[2,-18,1402])],transform);
const corrediza=(transform=place.recto)=>body('CZ','Placard',0,2000,[board('CZ/p1','Puerta corrediza',[320,18,1900],[18,20,50]),board('CZ/p2','Puerta corrediza',[320,18,1900],[262,45,50])],transform);

/** Isla con un cajón y una puerta de cada lado y un frente en cada costado. */
const isla=(transform=place.recto)=>confirmed(furnitureOf('IS','Isla',[
  board('IS/a','Lateral',[18,900,720],[0,0,0]),board('IS/b','Lateral',[18,900,720],[882,0,0]),board('IS/s','Piso',[864,900,18],[18,0,0]),board('IS/m','Mesada',[1000,1000,25],[-50,-50,720]),board('IS/d','Divisor',[864,18,684],[18,560,18]),
  board('IS/f1','Frente cajón',[896,18,200],[2,-18,500]),board('IS/p1','Puerta',[446,18,480],[2,-18,2]),
  board('IS/f2','Frente cajón',[896,18,200],[2,900,500]),board('IS/p2','Puerta',[446,18,480],[2,900,2]),
  board('IS/f3','Frente cajón',[18,400,200],[900,10,300]),board('IS/f4','Frente cajón',[18,400,200],[-18,10,300])],transform));
const cases:[string,Furniture,HandleChoice,HardwareSetups?][]=(['recto','girado','espejado','espejadoGirado'] as const).flatMap((where):[string,Furniture,HandleChoice,HardwareSetups?][]=>[
  [`bajo ${where}`,confirmed(bajo(place[where])),choice()],
  [`placard ${where}`,confirmed(placard(place[where])),choice({centers:160,color:'aluminio'})],
  [`alacena ${where}`,confirmed(alacena(place[where])),choice({centers:0})],
  [`mixto ${where}`,mixto(place[where]),choice(),{'MX/p0':{lift:true,lock:true},'MX/f0':{lock:true},'MX/f1':{lock:true},'MX/p3':{handle:'bottom',lock:true}}],
  [`isla ${where}`,isla(place[where]),choice(),{'IS/f2':{lock:true},'IS/p2':{lock:true}}],
  [`alta por la altura ${where}`,alta(place[where]),choice()],
  [`corrediza ${where}`,corrediza(place[where]),choice(),{'CZ/p1':{lock:true},'CZ/p2':{lock:300}}],
  [`a mano ${where}`,confirmed(bajo(place[where])),choice({centers:96}),{'BM/p1':{handle:400,lock:true},'BM/p2':{handle:'bottom',lock:120}}],
  [`a mano que ya no sirve ${where}`,confirmed(bajo(place[where])),choice(),{'BM/p1':{handle:900,lock:5000},'BM/p2':{handle:'none',lock:true}}],
]).concat(CASES_094.map(([name,f,setups]):[string,Furniture,HandleChoice,HardwareSetups?]=>[name,f,choice(),setups]));
const only=(kinds:string[],f:Furniture,handles?:HandleChoice,setups:HardwareSetups={},roles:HardwareRoles={})=>planFurniture(f,rowsOf(f),{},roles,undefined,setups,undefined,handles).placements.filter(p=>kinds.includes(p.kind));
const fixture=()=>cases.map(([name,f,handles,setups={}])=>{
  const round=(n:number)=>Math.round(n*1e6)/1e6+0;
  const {noHandle}=computeHardware({pieces:rowsOf(f)},[f],[],{},setups,{},undefined,handles); // 0.9.4: las que van sin tirador automático.
  return {name,furniture:f.id,furnitureName:f.name,centers:handles.centers,color:handles.color,setups,boxes:f.pieces.map(p=>{const box=bounds(p.mesh);return {id:p.id,name:p.name,min:box.min.toArray().map(round),max:box.max.toArray().map(round),matrix:p.transform.map(round)};}),
    placements:only(['handle','lock'],f,handles,setups),...(noHandle?{noHandle}:{})};
});

describe('Tiradores: frentes que no miran al frente del mueble',()=>{
  const put=(setups:HardwareSetups={})=>Object.fromEntries(only(['handle','lock'],isla(),choice(),setups).map(p=>[`${p.pieceId} ${p.kind}`,{at:p.matrix.slice(12,15),out:p.matrix.slice(4,7)}]));
  it('isla y costados: sobre la cara de afuera, a la medida de quien lo mira de ese lado',()=>{
    const all=put({'IS/f2':{lock:true}});
    expect(all['IS/f1 handle']).toEqual({at:[450,-18,640],out:[0,-1,0]});expect(all['IS/f2 handle']).toEqual({at:[450,918,640],out:[0,1,0]});
    expect(all['IS/f2 lock']).toMatchObject({out:[0,1,0]});expect(all['IS/f2 lock'].at[1]).toBe(918);
    expect(all['IS/f3 handle']).toEqual({at:[918,210,440],out:[1,0,0]});expect(all['IS/f4 handle']).toEqual({at:[-18,210,440],out:[-1,0,0]});
    // La puerta de atrás lleva las bisagras en el lateral (x 0): el tirador va del otro lado, igual que la de adelante.
    expect(all['IS/p1 handle'].at.slice(0,2)).toEqual([418,-18]);expect(all['IS/p2 handle'].at.slice(0,2)).toEqual([418,918]);
  });
});

describe('Tiradores: dónde van',()=>{
  const leaf=(more:Partial<Leaf>):Leaf=>({kind:'door',width:596,height:716,z:100,free:'right',hung:false,...more}),at=(more:Partial<Leaf>,centers=128,own?:Parameters<typeof handleSpot>[2])=>{const {x,y}=handleSpot(leaf(more),centers,own);return [x,y];};
  it('bajo mesada arriba, alacena abajo: a 30 del borde y el agujero a 60 de la punta',()=>{
    expect(at({})).toEqual([566,716-60-64]);expect(at({free:'left'})).toEqual([30,592]);
    expect(at({hung:true})).toEqual([566,124]);expect(at({z:1400})).toEqual([566,124]);
    // De botón: el único tornillo a 60.
    expect(at({},0)).toEqual([566,656]);
  });
  it('una puerta alta lo lleva a 1050 del piso, siempre adentro de la puerta',()=>{
    expect(at({z:85,height:2310})).toEqual([566,965]);
    expect(at({z:1100,height:900})[1]).toBe(124);
    expect(at({z:0,height:1210})[1]).toBe(1050);
  });
  it('cajón arriba y al medio del ancho; si es bajo, a la mitad del alto; la que abre hacia arriba, abajo',()=>{
    expect(at({kind:'drawer',height:200})).toEqual([298,140]);expect(at({kind:'drawer',height:100})).toEqual([298,50]);expect(at({kind:'drawer',height:120})).toEqual([298,60]);
    expect(at({kind:'lift',height:396})).toEqual([298,60]);
    expect(at({kind:'sliding',height:1900,free:'left'})).toEqual([30,950]);
  });
  it('si no entra, va al centro y avisa',()=>{
    expect(handleSpot(leaf({width:50}),128)).toMatchObject({x:25,issues:[expect.stringContaining('angosta')]});
    expect(handleSpot(leaf({height:180}),128)).toMatchObject({y:90,issues:[expect.stringContaining('baja')]});
    expect(handleSpot(leaf({kind:'drawer',width:120}),128).issues).toEqual([expect.stringContaining('no entra en 120 mm')]);
  });
  it('a mano: arriba, abajo o la altura escrita; si dejó de servir, la automática con aviso',()=>{
    expect(at({},128,'bottom')[1]).toBe(124);expect(at({hung:true},128,'top')[1]).toBe(592);expect(at({},128,300)[1]).toBe(300);
    expect(handleSpot(leaf({}),128,900)).toMatchObject({y:592,custom:false,issues:[expect.stringContaining('ya no sirve')]});
  });
  it('sabe por el nombre si el mueble va colgado',()=>{
    for(const name of ['Alacena M3','M2 aéreo','Mueble colgante','Módulo superior','Sobre heladera'])expect(hungName(name),name).toBe(true);
    for(const name of ['Bajo mesada','Placard','Superiores2'])expect(hungName(name),name).toBe(false);
  });
  it('en el mueble: del lado contrario a las bisagras y por fuera de la puerta',()=>{
    const f=confirmed(bajo()),plan=planFurniture(f,rowsOf(f),{},{},undefined,{},undefined,choice());
    expect(plan.placements.filter(p=>p.kind==='handle').map(p=>[p.pieceId,p.side,p.lengthMm,p.type,p.matrix.slice(12,15)])).toEqual([['BM/p1','right',128,'negro',[568,-18,694]],['BM/p2','left',128,'negro',[632,-18,694]]]);
    expect(plan.handles[0].handle!.holes).toEqual([[566,528],[566,656]]);
    // Si se cambia el lado de las bisagras, el tirador pasa al otro.
    expect(planFurniture(f,rowsOf(f),{'BM/p1':'right'},{},undefined,{},undefined,choice()).placements.find(p=>p.kind==='handle')!.matrix[12]).toBe(32);
  });
  it('no repite uno que ya está dibujado como pieza, pero lo cuenta',()=>{
    const f=body('TD','Bajo',0,720,[board('TD/p','Puerta',[596,18,716],[2,-18,2]),board('TD/tir','Tirador barra',[12,30,160],[560,-48,500])]);
    const plan=planFurniture(f,rowsOf(f),{},{},undefined,{},undefined,choice());
    expect(plan.placements.some(p=>p.kind==='handle')).toBe(false);expect(plan.handles[0].drawn).toBe(true);expect(plan.notes.join()).toContain('ya tiene un tirador dibujado');
    expect(computeHardware({pieces:rowsOf(f)},[f],[],{},{},{},2,choice()).lines.find(l=>l.kind==='handle')!.quantity).toBe(1);
  });
  it('sin tiradores en la obra no hay compra ni modelo; las bisagras siguen',()=>{
    const f=confirmed(bajo()),off=choice({on:false}),lines=computeHardware({pieces:rowsOf(f)},[{...f,withoutHandle:['BM/p1']}],[],{},{},{},2,off);
    expect(lines.lines.map(l=>l.kind)).not.toContain('handle');expect(lines.withoutHandle).toBeUndefined();
    expect(only(['handle'],f,off)).toEqual([]);expect(only(['hinge'],f,off)).toHaveLength(4);
  });
  it('la excepción por pieza vale, y lo puesto o sacado con la herramienta manda',()=>{
    const f={...confirmed(bajo()),withoutHandle:['BM/p1']},ids=(setups:HardwareSetups)=>only(['handle'],f,choice(),setups).map(p=>p.pieceId);
    expect(ids({})).toEqual(['BM/p2']);expect(ids({'BM/p1':{handle:'auto'}})).toEqual(['BM/p1','BM/p2']);expect(ids({'BM/p2':{handle:'none'}})).toEqual([]);
  });
});

describe('Cerraduras',()=>{
  const leaf=(more:Partial<Leaf>={}):Leaf=>({kind:'door',width:596,height:716,z:100,free:'right',hung:false,...more});
  it('al medio de la puerta; si ahí está el tirador, corrida',()=>{
    expect(lockSpot(leaf(),true,{x:566,y:592,centers:128})).toMatchObject({x:566,y:358,issues:[]});
    expect(lockSpot(leaf(),true,{x:566,y:358,centers:128}).y).toBe(358+64+35);
    expect(lockSpot(leaf(),true,{x:566,y:400,centers:128}).y).toBe(400-99);
    expect(lockSpot(leaf(),true,null).y).toBe(358);
  });
  it('la altura escrita manda; avisa si choca o si dejó de servir',()=>{
    expect(lockSpot(leaf(),200,null)).toMatchObject({y:200,custom:true,issues:[]});
    expect(lockSpot(leaf(),560,{x:566,y:592,centers:128}).issues).toEqual([expect.stringContaining('choca con el tirador')]);
    expect(lockSpot(leaf(),5000,null)).toMatchObject({y:358,custom:false,issues:[expect.stringContaining('ya no sirve')]});
  });
  it('en un cajón, centrada arriba; en uno bajo, al costado del tirador',()=>{
    expect(lockSpot(leaf({kind:'drawer',height:200}),true,{x:298,y:140,centers:128})).toMatchObject({x:298,y:170});
    expect(lockSpot(leaf({kind:'drawer',height:100}),true,{x:298,y:50,centers:128})).toMatchObject({x:298+99,y:70});
  });
  it('se cuentan con su ficha y no se ponen solas',()=>{
    const f=confirmed(bajo()),catalog:HardwareCatalogItem[]=[{id:'c',name:'Cerradura para mueble 20 mm',kind:'hardware',sku:'C1'}];
    expect(only(['lock'],f,choice())).toEqual([]);
    const {lines}=computeHardware({pieces:rowsOf(f)},[f],catalog,{},{'BM/p1':{lock:true}}),line=lines.find(l=>l.kind==='lock')!;
    expect([line.name,line.quantity,line.ficha?.sku]).toEqual(['Cerradura',1,'C1']);expect(hardwareTotals(lines,[])).toContain('1 cerradura');
  });
});

describe('Qué tirador',()=>{
  const item=(id:string,name:string,more:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',...more});
  it('saca los agujeros y el color del nombre',()=>{
    const of:[string,number][]=[['Tirador barra 128 mm negro',128],['Tirador cc 160 aluminio',160],['Manija 192 c/c',192],['Tirador 200 mm entre centros 160',160],['Tirador largo 220 mm x 192 mm',192],['Tirador botón negro 30 mm',0],['Pomo aluminio',0],['Tirador recto',128],['Tirador perfil 3000 mm',128],['Tirador T-96 barra 96',96]];
    for(const [name,centers] of of)expect(centersOf(name),name).toBe(centers);
    expect(['Tirador NEGRO mate','Tirador anodizado natural','Tirador recto'].map(saysColor)).toEqual(['negro','aluminio',undefined]);
  });
  const catalog=[item('n','Tirador barra 128 mm negro'),item('a','Tirador barra 128 mm aluminio'),item('t','Tornillo para tirador'),item('b','Bisagra')];
  it('entiende todas las fichas sugeridas, también las de 25 y 50 entre centros',()=>{
    const rows=SUGGESTED_HARDWARE.filter(row=>row.group==='Tiradores');expect(rows.length).toBeGreaterThan(5);
    for(const {name} of rows)expect([centersOf(name),saysColor(name)],name).toEqual([Number(/cc (\d+) mm/.exec(name)![1]),/ (negro|aluminio) /.exec(name)![1]]);
    expect(handleItems(SUGGESTED_HARDWARE.map(row=>({id:row.name,name:row.name,kind:'hardware'}))).map(own=>own.name).sort()).toEqual(rows.map(row=>row.name).sort());
  });
  it('usa la elegida, la única o la única del color; si no, pide elegir',()=>{
    expect(handleChoice(HANDLE_DEFAULTS,catalog)).toMatchObject({on:true,item:{id:'n'},centers:128,color:'negro',warning:null});
    expect(handleChoice({...HANDLE_DEFAULTS,color:'aluminio'},catalog).item?.id).toBe('a');
    expect(handleChoice({...HANDLE_DEFAULTS,catalogId:'a'},catalog)).toMatchObject({item:{id:'a'},color:'aluminio'});
    expect(handleChoice(HANDLE_DEFAULTS,[...catalog,item('n2','Tirador barra 160 mm negro')])).toMatchObject({item:null,centers:128,warning:'3 fichas posibles: elegí el tirador arriba'});
    expect(handleChoice(HANDLE_DEFAULTS,[])).toMatchObject({item:null,warning:'Sin ficha en la biblioteca'});
    expect(sameInColor(catalog,catalog[0],'aluminio')?.id).toBe('a');
  });
  it('el color elegido a mano manda sobre una favorita del otro color',()=>{
    const own=[{...item('n','Tirador barra 128 mm negro'),favorite:true},item('p','Tirador puente 160 mm aluminio'),item('q','Tirador barra 192 mm aluminio')],start=handleChoice(HANDLE_DEFAULTS,own);
    expect(start).toMatchObject({item:{id:'n'},color:'negro'});
    const picked=handleChoice(colorPrefs(HANDLE_DEFAULTS,start,own,'aluminio'),own);
    expect(picked).toMatchObject({item:null,color:'aluminio',warning:'2 fichas posibles: elegí el tirador arriba'});expect(handlesOf(handleItems(own),picked.color).map(row=>row.id).sort()).toEqual(['p','q']);
    expect(handleChoice(colorPrefs(HANDLE_DEFAULTS,start,own.slice(0,2),'aluminio'),own.slice(0,2))).toMatchObject({item:{id:'p'},color:'aluminio',centers:160});
    expect(handleChoice(colorPrefs(HANDLE_DEFAULTS,start,own.slice(0,1),'aluminio'),own.slice(0,1))).toMatchObject({item:null,color:'aluminio',warning:'Sin ficha en la biblioteca'});
  });
  it('la ficha elegida va en la compra',()=>{
    const f=confirmed(bajo()),of=(handles?:HandleChoice)=>computeHardware({pieces:rowsOf(f)},[f],catalog,{},{},{},2,handles).lines.find(l=>l.kind==='handle')!;
    expect(of(handleChoice({on:true,catalogId:'a',color:'negro'},catalog)).ficha?.name).toBe('Tirador barra 128 mm aluminio');
    // Quien no tocó nada sigue viendo lo de siempre.
    const {fronts,...same}=computeHardware({pieces:rowsOf(f)},[f],[],{},{},{},2,handleChoice(HANDLE_DEFAULTS,[]));
    expect(same).toEqual(computeHardware({pieces:rowsOf(f)},[f]));expect(fronts?.flatMap(source=>source.ids)).toEqual(['BM/p1','BM/p2']);
  });
  it('se recuerda en esta computadora y un dato roto no molesta',()=>{
    const store=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>void store.set(k,v)});vi.stubGlobal('window',{dispatchEvent(){}});
    expect(savedHandles()).toEqual(HANDLE_DEFAULTS);
    saveHandles({on:false,catalogId:'a',color:'aluminio',named:true});expect(savedHandles()).toEqual({on:false,catalogId:'a',color:'aluminio',named:true});
    for(const key of store.keys())store.set(key,'{"on":7,"color":3,"catalogId":{}}');expect(savedHandles()).toEqual(HANDLE_DEFAULTS);
    for(const key of store.keys())store.set(key,'{roto');expect(savedHandles()).toEqual(HANDLE_DEFAULTS);vi.unstubAllGlobals();
  });
});

describe('La misma cuenta en todos lados',()=>{
  const catalog:HardwareCatalogItem[]=[{id:'n',name:'Tirador barra 160 mm negro',kind:'hardware',sku:'TN'},{id:'a',name:'Tirador barra 128 mm aluminio',kind:'hardware',sku:'TA'}];
  const f=confirmed(bajo()),setups:HardwareSetups={'BM/p1':{lock:true}},data=(rows=rowsOf(f)):CutlistData=>({schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:f.id,name:f.name}],sections:[],edgeSections:[],pieces:rows}) as unknown as CutlistData;
  const everywhere=(prefs:HandlePrefs)=>{
    const handles=handleChoice(prefs,catalog),lines=computeHardware({pieces:rowsOf(f)},[f],catalog,{},setups,{},2,handles).lines,pick=(rows:[string,number][])=>rows.filter(([name])=>/tirador|cerradura/i.test(name)).sort();
    const csv=shoppingCsv(shoppingList([{id:f.id,name:f.name,lines,manual:[]}],catalog)).split(/\r?\n/).map(row=>row.split(';').map(cell=>cell.replace(/"/g,'')));
    return [pick(lines.map(l=>[l.ficha?.name||l.name,l.quantity])),pick(csv.map(row=>[row[0],Number(row[1])])),
      pick(buildObra({version:'0.9.3',exportedAt:'2026-12-23T12:00:00.000Z',data:data(),furniture:[f],catalog,setups,rails:2,handles}).muebles[0].herrajes!.map(h=>[h.nombre,h.cantidad])),
      pick(furnitureHardware(f,{catalog,setups,handles}).map(l=>[l.name,l.quantity]))];
  };
  it('compra, CSV, paquete de obra y hoja A4',()=>{
    const [first,...rest]=everywhere({on:true,catalogId:'a',color:'aluminio'});expect(first).toEqual([['Cerradura',1],['Tirador barra 128 mm aluminio',2]]);for(const other of rest)expect(other).toEqual(first);
    for(const own of everywhere({on:false,catalogId:'a',color:'aluminio'}))expect(own).toEqual([['Cerradura',1]]);
  });
  it('lo dibujado con otro tirador, de otro lado o sin que la obra lleve, quedó viejo; lo que nunca se dibujó, no',()=>{
    const plan=(handles:HandleChoice,own=setups)=>planFurniture(f,rowsOf(f),{},{},undefined,own,undefined,handles),now=plan(choice()),spec=(id:string,kind='handle')=>now.placements.find(p=>p.pieceId===id&&p.kind===kind)!.spec!;
    const row={handleSpecs:{'BM/p1':spec('BM/p1')},lockSpecs:{'BM/p1':spec('BM/p1','lock')}};
    expect(frontsChanged(row,now)).toBe(false);expect(frontsChanged({},now)).toBe(false);
    expect(frontsChanged(row,plan(choice({color:'aluminio'})))).toBe(true);expect(frontsChanged(row,plan(choice({on:false})))).toBe(true);
    expect(frontsChanged(row,plan(choice(),{}))).toBe(true);expect(frontsChanged(row,plan(choice(),{'BM/p1':{lock:true,handle:'bottom'}}))).toBe(true);
    // Con «No», las piezas siguen ahí para sumarles una cerradura.
    expect(plan(choice({on:false}),{}).handles.map(h=>[h.pieceId,h.handle,h.lock])).toEqual([['BM/p1',undefined,undefined],['BM/p2',undefined,undefined]]);
  });
  it('una puerta con tirador no dice que cambió su corredera o su pistón',()=>{
    const plan=planFurniture(f,rowsOf(f),{},{},undefined,setups,undefined,choice());
    expect(drawingChanged({sides:Object.fromEntries(plan.doors.map(d=>[d.pieceId,d.side])),specs:{},codos:Object.fromEntries(plan.doors.map(d=>[d.pieceId,d.codo??0]))},plan)).toBe(false);
  });
});

describe('La hoja de agujeros',()=>{
  const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.5,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof hingeHolePages>[1];
  const sheet=(f:Furniture,asked:string,handles?:HandleChoice,setups:HardwareSetups={})=>{const result=hingeHolePages({...f,hingeHoles:[{pieceId:asked,side:'left'}]},metrics,id=>id.split('/').pop()!,{setups,handles});return {...result,blocks:result.pages.flatMap(p=>p.blocks),intro:result.pages[0]?.intro.join(' ')||''};};
  it('cada puerta trae los suyos, medidos desde los bordes y en el dibujo visto por adentro',()=>{
    const door=sheet(confirmed(bajo()),'BM/p1',choice(),{'BM/p1':{lock:true}}).blocks.find(b=>b.group.board.id==='BM/p1')!,{board}=door.group,text=door.sub.join(' ');
    expect(text).toContain('Tirador: agujeros a 60 y 188 del canto de arriba, a 30 del canto libre');expect(text).toMatch(/Cerradura: centro a \d+(,\d)? del canto de abajo, a 30 del canto libre/);
    // `front` va desde el canto de las bisagras: el tirador queda en la otra punta.
    expect(board.marks!.map(m=>m.front)).toEqual([board.width-30,board.width-30,board.width-30]);expect(board.marks!.filter(m=>!m.lock).map(m=>m.height)).toEqual([board.height-188,board.height-60]);
  });
  it('la puerta de atrás de una isla también: el tirador en la punta contraria a sus bisagras',()=>{
    for(const id of ['IS/p1','IS/p2']){
      const boards=sheet(isla(),id,choice()).blocks.flatMap(b=>[b.group.board,...b.group.also]),board=boards.find(b=>b.id===id)!;
      expect(board.marks!.map(m=>m.front),id).toEqual([416,416]);
    }
  });
  it('la que abre hacia arriba, acostada; los frentes de cajón, en un renglón',()=>{
    const result=sheet(mixto(),'MX/p2',choice(),{'MX/p0':{lift:true}}),lift=result.blocks.find(b=>b.group.board.kind==='lift')!;
    expect(lift.group.board.marks).toEqual([{front:396-60,height:234},{front:396-60,height:362}]);expect(lift.sub.join(' ')).toContain('agujeros a 234 y 362 de la punta izquierda, a 60 del canto de abajo');
    expect(result.intro).toContain('f0: tirador, agujeros a 234 y 362 de la punta izquierda, a 50 del canto de abajo.');expect(result.intro).toContain('f1: tirador, agujeros a 234 y 362 de la punta izquierda, a 60 del canto de arriba.');
  });
  it('un agujero que cae afuera de la pieza no se manda a hacer',()=>{
    const result=sheet(mixto(),'MX/p2',choice({centers:320}));
    const low=result.blocks.find(b=>[b.group.board,...b.group.also].some(o=>o.id==='MX/p2'))!;expect(low.group.board.marks).toBeUndefined();expect(result.notices.join(' ')).toContain('p2: sin los agujeros del tirador');
  });
  it('sin tirador ni cerradura, la hoja de siempre',()=>{
    const f=confirmed(bajo()),plain=sheet(f,'BM/p1');expect(sheet(f,'BM/p1',choice({on:false})).blocks).toEqual(plain.blocks);expect(plain.blocks.some(b=>/tirador/i.test(b.sub.join()))).toBe(false);
  });
});

describe('Paridad con SketchUp',()=>{
  it('el JSON que comparan las pruebas de Ruby está al día',()=>{
    const value=fixture();
    if(process.env.FIXTURE)writeFileSync(FILE,`[\n${value.map(row=>JSON.stringify(row)).join(',\n')}\n]\n`);
    expect(value.every(row=>row.placements.length)).toBe(true);
    expect(JSON.parse(readFileSync(FILE,'utf8'))).toEqual(JSON.parse(JSON.stringify(value)));
  });
});
