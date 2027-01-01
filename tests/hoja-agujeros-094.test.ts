import {readFileSync,writeFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {bounds,type Furniture} from '../lib/model';
import type {HandleChoice} from '../sketchup_offline/ui/handles';
import {computeHardware,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {planFurniture,type HingeSide} from '../sketchup_offline/ui/hardwarePlacement';
import {HARDWARE_HOLES_TITLE,HINGE_HOLES_TITLE,hingeHolePages} from '../sketchup_offline/ui/pdfHingeHoles';
import {editsFor,mergeGuide} from '../sketchup_offline/ui/guide';
import type {RawDocument} from '../lib/model';
import {board,furnitureOf,jobOf,place} from './fixtures/armadoFixture';

// 0.9.4 · Hoja de agujeros: frentes con el mismo código, puertas que no miran al frente y muebles solo con corredizas. Muebles SINTÉTICOS con la
// cuenta hecha a mano; lo colocado se compara además con hardware_plan.rb (FIXTURE=1 escribe de nuevo el JSON). No es SketchUp.
const FILE='tests/fixtures/puertas-atras-094.json';
const confirmed=(f:Furniture):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference:{upAxis:2,frontAxis:1,frontSign:-1,confirmed:true}}});
const choice:HandleChoice={on:true,item:null,warning:null,centers:128,color:'negro',named:false};
const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.5,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof hingeHolePages>[1];
/** Las piezas de la misma medida llevan el mismo código, como en la hoja impresa. */
const sheet=(f:Furniture,setups:HardwareSetups={},code:(id:string)=>string=id=>id.split('/').pop()!.replace(/\d$/,'').replace(/^l[id]$/,'l'),handles:HandleChoice|undefined=choice,asked=f.pieces[0].id)=>{
  const result=hingeHolePages({...f,hingeHoles:asked?[{pieceId:asked,side:'left'}]:undefined},metrics,code,{setups,handles}),intro=result.pages[0]?.intro||[];
  return {...result,text:intro.join(' '),blocks:result.pages.flatMap(p=>p.blocks)};
};
/** 600 × 560 × 720 con tres frentes iguales de 236, a 2, 242 y 482 de la base. */
const cajonera=()=>confirmed(furnitureOf('CJ','Cajonera',[board('CJ/li','Lateral',[18,560,720],[0,0,0]),board('CJ/ld','Lateral',[18,560,720],[582,0,0]),board('CJ/s','Piso',[564,560,18],[18,0,0]),board('CJ/t','Techo',[564,560,18],[18,0,702]),
  ...[2,242,482].map((z,i)=>board(`CJ/f${i}`,'Frente cajón',[596,18,236],[2,-18,z]))]));
const placard=()=>confirmed(furnitureOf('PC','Placard',[board('PC/li','Lateral',[18,600,2000],[0,0,0]),board('PC/ld','Lateral',[18,600,2000],[1782,0,0]),board('PC/s','Piso',[1764,600,18],[18,0,0]),board('PC/t','Techo',[1764,600,18],[18,0,1982]),
  board('PC/h1','Puerta corrediza',[900,18,1900],[18,20,50]),board('PC/h2','Puerta corrediza',[900,18,1900],[882,45,50])]));
/** Isla de 1800 × 900 (sin tapa volada): dos puertas de cada lado, con divisor propio, y las de atrás iguales entre sí. */
const isla=(transform=place.recto)=>confirmed(furnitureOf('IS','Isla',[
  board('IS/a','Lateral',[18,900,720],[0,0,0]),board('IS/b','Lateral',[18,900,720],[1782,0,0]),board('IS/s','Piso',[1764,900,18],[18,0,0]),board('IS/t','Techo',[1764,900,18],[18,0,702]),board('IS/m','Tabique central',[1764,18,684],[18,441,18]),
  board('IS/d1','Divisor',[18,441,684],[891,0,18]),board('IS/d2','Divisor',[18,441,684],[891,459,18]),
  board('IS/p1','Puerta',[896,18,716],[2,-18,2]),board('IS/p2','Puerta',[896,18,716],[902,-18,2]),board('IS/q1','Puerta',[700,18,716],[2,900,2]),board('IS/q2','Puerta',[700,18,716],[1098,900,2])],transform));
/** Península de 600 × 600: dos puertas en el costado derecho. */
const costado=(transform=place.recto)=>confirmed(furnitureOf('PE','Península',[board('PE/f','Panel trasero',[600,18,720],[0,582,0]),board('PE/d','Panel delantero',[600,18,720],[0,0,0]),board('PE/s','Piso',[600,564,18],[0,18,0]),board('PE/t','Techo',[600,564,18],[0,18,702]),
  board('PE/p1','Puerta',[18,296,716],[600,2,2]),board('PE/p2','Puerta',[18,296,716],[600,302,2])],transform));
/** Isla con una rebatible de cada lado. */
const rebatibles=(transform=place.recto)=>confirmed(furnitureOf('IR','Isla rebatible',[board('IR/a','Lateral',[18,900,400],[0,0,0]),board('IR/b','Lateral',[18,900,400],[882,0,0]),board('IR/s','Piso',[864,900,18],[18,0,0]),board('IR/t','Techo',[864,900,18],[18,0,382]),
  board('IR/r1','Puerta',[896,18,396],[2,-18,2]),board('IR/r2','Puerta',[896,18,396],[2,900,2])],transform));
const LIFTS:HardwareSetups={'IR/r1':{lift:true},'IR/r2':{lift:true,lock:true}};
const plan=(f:Furniture,setups:HardwareSetups={},sides:Record<string,HingeSide>={})=>planFurniture(f,pieceRows(f),sides,{},undefined,setups,undefined,choice);

describe('Frentes con el mismo código',()=>{
  it('si todos llevan lo mismo, un renglón que dice que son todos',()=>{
    const {pages,text,blocks}=sheet(cajonera());
    expect(text).toContain('f (los 3): tirador, agujeros a 234 y 362 de la punta izquierda, a 60 del canto de arriba.');expect(text.match(/tirador/g)).toHaveLength(1);
    expect(blocks.filter(b=>b.group.board.kind==='front').map(b=>b.sub.join(' '))).toEqual(['Los 3 iguales Visto de frente']);expect(pages).toHaveLength(1);
  });
  it('si no, uno por frente: cuál es, por su altura, y qué no llevan los otros',()=>{
    const {pages,blocks}=sheet(cajonera(),{'CJ/f2':{lock:true},'CJ/f0':{handle:100}}),rows=pages[0].intro.join(' ').split('· ').slice(1).map(s=>s.trim());
    expect(rows).toEqual([
      'f, el de arriba, a 482 de la base: tirador, agujeros a 234 y 362 de la punta izquierda, a 60 del canto de arriba; cerradura, centro a 30 del canto de arriba, al medio del ancho.',
      'f, el del medio, a 242 de la base: tirador, agujeros a 234 y 362 de la punta izquierda, a 60 del canto de arriba; sin cerradura.',
      'f, el de abajo, a 2 de la base: tirador, agujeros a 234 y 362 de la punta izquierda, a 100 del canto de abajo; sin cerradura.']);
    expect(blocks.filter(b=>b.group.board.kind==='front')).toHaveLength(3);
    // Cada uno con los suyos: en el de arriba, la cerradura a 30 del borde.
    expect(blocks.find(b=>b.sub[0].startsWith('El de arriba'))!.group.board.marks).toEqual([{front:234,height:176},{front:362,height:176},{front:298,height:206,lock:true}]);
  });
  it('los que quedan iguales van juntos, con la altura de cada uno; sin tirador se dice',()=>{
    expect(sheet(cajonera(),{'CJ/f2':{lock:true}}).text).toContain('f, los que están a 2 y 242 de la base: tirador, agujeros a 234 y 362 de la punta izquierda, a 60 del canto de arriba; sin cerradura.');
    expect(sheet(cajonera(),{'CJ/f1':{handle:'none'}}).text).toContain('f, el del medio, a 242 de la base: sin tirador.');
    expect(sheet(cajonera(),{'CJ/f2':{lock:true}},undefined,{...choice,on:false}).text).toContain('f, los que están a 2 y 242 de la base: sin cerradura.');
  });
  it('en dos columnas, la altura y la distancia desde la izquierda',()=>{
    const f=confirmed(furnitureOf('CD','Cajonera',[board('CD/a','Lateral',[18,560,720],[0,0,0]),board('CD/b','Lateral',[18,560,720],[1182,0,0]),board('CD/d','Divisor',[18,560,720],[591,0,0]),...[0,1].flatMap(c=>[0,1].map(r=>board(`CD/f${c*2+r}`,'Frente cajón',[596,18,356],[2+c*600,-18,2+r*360])))]));
    const {text}=sheet(f,{'CD/f3':{lock:true}});
    expect(text).toContain('f, el que está a 362 de la base y 602 de la izquierda: tirador');expect(text).toContain('f, los que están a 2 de la base y 2 de la izquierda, a 2 de la base y 602 de la izquierda, y a 362 de la base y 2 de la izquierda: tirador');
  });
  it('un dibujo por frente solo si entran en los lugares libres: no suman otra hoja',()=>{
    const f=cajonera(),more=confirmed(furnitureOf('CX','Cajonera',[...['li','ld'].map((n,i)=>board(`CX/${n}`,'Lateral',[18,560-i*20,720],[i*582,i*20,0])),board('CX/t','Techo',[564,560,18],[18,0,702]),...[2,242,482].map((z,i)=>board(`CX/f${i}`,'Frente cajón',[596,18,236],[2,-18,z]))]));
    expect(sheet(f,{'CJ/f2':{lock:true}}).pages).toHaveLength(1);
    const wide=sheet(more,{'CX/f2':{lock:true},'CX/f0':{handle:100}},id=>id.split('/').pop()!.replace(/^f\d$/,'f'));
    expect(wide.blocks.filter(b=>b.group.board.kind==='panel')).toHaveLength(2);expect(wide.blocks.filter(b=>b.group.board.kind==='front')).toHaveLength(0);expect(wide.pages).toHaveLength(1);expect(wide.text).toContain('f, el de arriba');
  });
  it('un aviso que no es de todos dice de cuál',()=>{
    expect(sheet(cajonera(),{'CJ/f1':{handle:900}}).notices.filter(n=>n.includes('tirador'))).toEqual(['f a 2 de la izquierda y 242 de la base: cambió la pieza y la altura escrita para el tirador ya no sirve; va en la automática.']);
  });
});

describe('Puertas con el mismo código y distinto tirador',()=>{
  const bajo=()=>confirmed(furnitureOf('BJ','Bajo',[board('BJ/li','Lateral',[18,560,720],[0,0,0]),board('BJ/ld','Lateral',[18,560,720],[782,0,0]),board('BJ/s','Piso',[764,560,18],[18,0,0]),board('BJ/t','Techo',[764,560,18],[18,0,702]),
    board('BJ/p1','Puerta',[396,18,716],[2,-18,2]),board('BJ/p2','Puerta',[396,18,716],[402,-18,2])]));
  const doorsOf=(setups:HardwareSetups)=>sheet(bajo(),setups).blocks.filter(b=>b.group.board.kind==='door');
  it('las dos con tirador comparten el dibujo',()=>{
    expect(doorsOf({}).map(b=>[b.group.board.id,b.group.also.length])).toEqual([['BJ/p1',1]]);
  });
  it('una sola con «Sin tirador»: un dibujo cada una, y dice cuál es y que no lo lleva',()=>{
    const [p1,p2,...more]=doorsOf({'BJ/p2':{handle:'none'}});expect(more).toEqual([]);
    expect([p1,p2].map(b=>[b.group.board.id,b.group.also.length,b.group.board.marks?.length||0])).toEqual([['BJ/p1',0,2],['BJ/p2',0,0]]);
    expect(p1.sub.join(' ')).toContain('Tirador: agujeros');expect(p1.sub.join(' ')).toContain('A 2 de la izquierda');
    expect(p2.sub.join(' ')).toContain('Sin tirador');expect(p2.sub.join(' ')).toContain('A 402 de la izquierda');
  });
  it('sacado desde la lista de la guía, igual; y con cerradura en una sola, la otra dice que no la lleva',()=>{
    const off={...bajo(),withoutHandle:['BJ/p1']},[p1]=sheet(off).blocks.filter(b=>b.group.board.id==='BJ/p1');expect(p1.group.also).toEqual([]);expect(p1.sub.join(' ')).toContain('Sin tirador');
    expect(doorsOf({'BJ/p1':{lock:true}}).map(b=>b.sub.join(' ').includes('Sin cerradura'))).toEqual([false,true]);
  });
});

describe('Lo que va sin tirador automático',()=>{
  it('la hoja del medio de tres: sin agujeros, y dicho',()=>{
    const f=confirmed(furnitureOf('P3','Placard',[board('P3/li','Lateral',[18,600,2000],[0,0,0]),board('P3/ld','Lateral',[18,600,2000],[2682,0,0]),board('P3/s','Piso',[2664,600,18],[18,0,0]),board('P3/t','Techo',[2664,600,18],[18,0,1982]),
      ...[18,901,1784].map((x,i)=>board(`P3/h${i+1}`,'Puerta corrediza',[898,18,1900],[x,i%2?45:20,50]))])),{text,blocks,notices}=sheet(f);
    expect(text).toMatch(/h, la del medio, a 901 de la izquierda: sin tirador\./);expect(text).toMatch(/h, la de la izquierda.*: tirador.*canto izquierdo/);
    expect(blocks.map(b=>b.group.board.id).sort()).toEqual(['P3/h1','P3/h3']);expect(notices).toEqual([]);
  });
  it('un frente donde no entra: se avisa y no se manda a agujerear',()=>{
    const f=confirmed(furnitureOf('CH','Cajonera',[board('CH/li','Lateral',[18,560,720],[0,0,0]),board('CH/ld','Lateral',[18,560,720],[132,0,0]),board('CH/t','Techo',[114,560,18],[18,0,702]),board('CH/f1','Frente cajón',[146,18,300],[2,-18,2])])),{text,notices}=sheet(f);
    expect(notices).toContain('f: sin los agujeros del tirador en esta hoja: no entra en la pieza.');expect(text).not.toContain('tirador,');
  });
});

describe('Un mueble que solo tiene corredizas',()=>{
  it('tiene su hoja, sin hablar de bisagras, y dice de qué canto va el tirador de cada hoja',()=>{
    const {title,pages,text,notices,blocks}=sheet(placard(),{'PC/h1':{lock:true}});
    expect(title).toBe(HARDWARE_HOLES_TITLE);expect(pages).toHaveLength(1);expect(notices).toEqual([]);
    expect(text).not.toMatch(/bisagra|cazoleta|Laterales|cajón/i);expect(text).toContain('Corredizas: de frente');
    expect(text).toMatch(/h, la de la izquierda: tirador, agujeros a \S+ y \S+ del canto de \S+, a 30 del canto izquierdo; cerradura, .*, a 30 del canto izquierdo\./);
    expect(text).toMatch(/h, la de la derecha, a 882 de la izquierda: tirador, .*, a 30 del canto derecho; sin cerradura\./);
    expect(blocks.map(b=>b.group.board.marks!.map(m=>m.front))).toEqual([[30,30,30],[870,870]]);
  });
  it('sin pedirla no sale, y pedida sin nada que agujerear lo avisa',()=>{
    expect(sheet(placard(),{},undefined,choice,'')).toMatchObject({pages:[],notices:[]});
    expect(sheet(placard(),{},undefined,{...choice,on:false})).toMatchObject({pages:[],notices:['Se pidió la hoja de agujeros y el mueble no tiene bisagras, correderas ni tiradores.']});
  });
  it('lo pedido se guarda en una hoja corrediza y vuelve al abrir',()=>{
    const f={...placard(),hingeHoles:[{pieceId:'PC/h1',side:'left' as const}]},[edits]=editsFor(jobOf(f),{});
    expect(edits.hingeHoles).toEqual([{pieceId:'PC/h1',side:'left'}]);
    const document:RawDocument={version:1,units:'mm',name:'Obra',furniture:[{id:'PC',name:'Placard',kind:'group',transform:place.recto.toArray(),children:f.pieces.map(p=>({id:p.id,name:p.name,kind:'component',definition:p.definition,transform:p.transform,mesh:p.mesh,children:[]}))}]};
    const back=mergeGuide(document,{version:1,revision:1,selection:['PC'],furniture:[edits]}).project.furniture[0];
    expect(back.hingeHoles).toEqual(f.hingeHoles);expect(hingeHolePages(back,metrics,id=>id,{handles:choice}).pages).toHaveLength(1);
  });
});

describe('Puertas que no miran al frente',()=>{
  it('la de atrás, parado detrás de la isla: bisagras en el lateral que tiene a su derecha y el tirador del otro lado',()=>{
    // q1 está en x 2…702, atrás: visto de atrás, a la derecha. Su único lateral es el de x 0.
    const {doors,handles,placements}=plan(isla()),door=doors.find(d=>d.pieceId==='IS/q1')!;
    expect(door).toMatchObject({turn:'back',side:'right',leftMm:1098,widthMm:700,codo:0,issues:[]});
    // 37 desde el canto de atrás de un lateral de 900; en la cara que da adentro del mueble.
    expect(door.bases.map(b=>[b!.panelId,b!.face,b!.height,b!.front,b!.turn])).toEqual([['IS/a','right',112,863,'back'],['IS/a','right',608,863,'back']]);
    expect(placements.filter(p=>p.pieceId==='IS/q1'&&p.kind==='hinge').map(p=>[p.matrix.slice(0,3),p.matrix.slice(4,7),p.matrix.slice(12,15)])).toEqual([112,608].map(z=>[[1,0,0],[0,-1,0],[2,900,z]]));
    expect(handles.find(h=>h.pieceId==='IS/q1')!.handle!.x).toBe(30);expect(placements.find(p=>p.pieceId==='IS/q1'&&p.kind==='handle')!.matrix[12]).toBe(672);
  });
  it('por la cara de adentro se ve en el mismo sentido que el frente: las bisagras de x 0, a la izquierda del dibujo',()=>{
    const blocks=sheet(isla(),{'IS/q1':{lock:true}}).blocks,of=(id:string)=>blocks.find(b=>b.group.board.id===id)!,q1=of('IS/q1'),p1=of('IS/p1');
    expect(p1.group.board).toMatchObject({side:'left',edgeLeft:false});expect(p1.title.join(' ')).toBe('p Puerta');
    expect(q1.group.board).toMatchObject({side:'right',edgeLeft:true});expect(q1.title.join(' ')).toBe('q Puerta · cara de atrás');
    expect(q1.group.board.marks!.map(m=>m.front)).toEqual([670,670,670]);
    // El lateral, una sola vez: las de atrás se miden desde su canto de atrás y dicen de quién son.
    const side=of('IS/a').group.board;expect(side.holes.map(h=>[h.height,h.front,h.door,h.rear])).toEqual(expect.arrayContaining([[112,37,'p',undefined],[112,863,'q atrás',true]]));expect(side.holes).toHaveLength(4);
  });
  it('en un mueble espejado, al revés',()=>{
    const {doors,placements}=plan(isla(place.espejado)),door=doors.find(d=>d.pieceId==='IS/q1')!;
    expect(door).toMatchObject({turn:'back',side:'left',issues:[]});expect(door.bases[0]).toMatchObject({panelId:'IS/a',face:'left',front:863});
    // El lateral de x 0 queda en 12700: la puerta va hacia la izquierda del mundo.
    const hinge=placements.find(p=>p.pieceId==='IS/q1'&&p.kind==='hinge')!;expect([hinge.matrix.slice(0,3),hinge.matrix[12]]).toEqual([[-1,0,0],12698]);
    expect(sheet(isla(place.espejado)).blocks.find(b=>b.group.board.id==='IS/q1')!.group.board).toMatchObject({edgeLeft:false});
  });
  it('sin un lateral del lado elegido se avisa, diciendo que es la de atrás',()=>{
    const f=isla(),{notices}=hingeHolePages({...f,hingeHoles:[{pieceId:'IS/q1',side:'left'}]},metrics,id=>id.split('/').pop()!,{handles:choice});
    expect(notices).toContain('q1 atrás: no encontré el lateral donde van las bases.');
  });
  it('en un costado, desde el costado',()=>{
    const {doors}=plan(costado());
    expect(doors.map(d=>[d.pieceId,d.turn,d.side,d.widthMm,d.leftMm,d.bases[0]!.panelId,d.bases[0]!.front,d.issues])).toEqual([['PE/p1','right','left',296,2,'PE/d',37,[]],['PE/p2','right','right',296,302,'PE/f',37,[]]]);
    const blocks=sheet(costado()).blocks;expect(blocks[0].title.join(' ')).toBe('p Puerta · costado derecho');
    expect(blocks.slice(1).map(b=>[b.group.board.id,b.group.board.edge,b.sub.join(' ')])).toEqual([['PE/d','COSTADO','Cara que mira para atrás'],['PE/f','COSTADO','Cara que mira para adelante']]);
  });
  it('una rebatible de atrás lleva sus bases en el techo y sus pistones, medidos desde atrás',()=>{
    const [front,back]=plan(rebatibles(),LIFTS).lifts;
    expect(back).toMatchObject({turn:'back',codo:0,issues:[]});expect(back.holes.cups).toEqual(front.holes.cups);expect(back.holes.roofs).toEqual(front.holes.roofs.map(r=>({...r,turn:'back'})));
    expect(front.holes.pistons.map(b=>[b.panelId,b.front])).toEqual([['IR/a',25],['IR/b',25]]);expect(back.holes.pistons.map(b=>[b.panelId,b.face,b.front])).toEqual([['IR/b','left',875],['IR/a','right',875]]);
    const roofs=sheet(rebatibles(),LIFTS).blocks.filter(b=>b.group.board.kind==='roof');expect(roofs.map(b=>b.group.board.edge)).toEqual(['FRENTE','ATRÁS']);
  });
  it('la compra cuenta las mismas bisagras, con el codo que se ve desde ese lado; un mueble sin esas puertas no cambia',()=>{
    const f=isla(),lines=computeHardware({pieces:pieceRows(f)},[f]).lines.filter(l=>l.kind==='hinge');
    expect(lines.map(l=>[l.name,l.quantity])).toEqual([['Bisagra cazoleta 35 mm codo 0',8]]);
    expect(plan(cajonera()).handles.some(h=>'turn' in h)).toBe(false);
    expect(hingeHolePages({...f,pieces:f.pieces.filter(p=>!/q\d$/.test(p.id)),hingeHoles:[{pieceId:'IS/p1',side:'left'}]},metrics,id=>id).title).toBe(HINGE_HOLES_TITLE);
  });
});

describe('Paridad con SketchUp',()=>{
  const round=(n:number)=>Math.round(n*1e6)/1e6+0;
  const fixture=()=>(['recto','girado','espejado','espejadoGirado'] as const).flatMap(where=>([['isla',isla(place[where]),{}],['costado',costado(place[where]),{}],['rebatibles',rebatibles(place[where]),{'IR/r1':{lift:true},'IR/r2':{lift:true}}]] as [string,Furniture,HardwareSetups][]).map(([name,f,setups])=>(
    {name:`${name} ${where}`,furniture:f.id,setups,boxes:f.pieces.map(p=>{const box=bounds(p.mesh);return {id:p.id,name:p.name,min:box.min.toArray().map(round),max:box.max.toArray().map(round),matrix:p.transform.map(round)};}),
      placements:planFurniture(f,pieceRows(f),{},{},undefined,setups).placements})));
  it('el JSON que comparan las pruebas de Ruby está al día',()=>{
    const value=fixture();
    if(process.env.FIXTURE)writeFileSync(FILE,`[\n${value.map(row=>JSON.stringify(row)).join(',\n')}\n]\n`);
    expect(value.every(row=>row.placements.length)).toBe(true);
    expect(JSON.parse(readFileSync(FILE,'utf8'))).toEqual(JSON.parse(JSON.stringify(value)));
  });
});
