import {describe,expect,it} from 'vitest';
import type {Furniture} from '../lib/model';
import {computeHardware,handleFits,type HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {handleSpot,hangs,type HandleChoice,type Leaf} from '../sketchup_offline/ui/handles';
import {hingeHolePages} from '../sketchup_offline/ui/pdfHingeHoles';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {cutPiece} from './fixtures/hardwareFixture';
import {bajo,board,place} from './fixtures/armadoFixture';
import {confirmed} from './fixtures/cajonesFixture';
import {altoCorredizo,bajoCorredizo,cuatro,despensero,huecos,named,petisa,suelto,torre,tres} from './fixtures/tiradores094';

// 0.9.4 · Dónde van los tiradores. Las cuentas están hechas a mano sobre los muebles SINTÉTICOS; las mismas, en Ruby, por tiradores-093.json.
const handles:HandleChoice={on:true,item:null,warning:null,centers:128,color:'negro',named:false};
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
const plan=(f:Furniture,setups:HardwareSetups={},own=handles)=>planFurniture(f,rowsOf(f),{},{},undefined,setups,undefined,own);
/** Del costado izquierdo de la hoja y del piso al centro del tirador. */
const spots=(f:Furniture,setups:HardwareSetups={})=>Object.fromEntries(plan(f,setups).handles.map(h=>[h.pieceId.split('/')[1],h.handle?[h.handle.x,h.bottomMm+h.handle.y]:null]));
const counts=(f:Furniture,setups:HardwareSetups={},own=handles)=>({compra:computeHardware({pieces:rowsOf(f)},[f],[],{},setups,{},2,own).lines.find(l=>l.kind==='handle')?.quantity??0,
  colocados:plan(f,setups,own).placements.filter(p=>p.kind==='handle').length,a4:furnitureHardware(f,{catalog:[],setups,handles:own}).filter(l=>/tirador/i.test(l.name)).reduce((sum,l)=>sum+l.quantity,0)});
const all=(n:number)=>({compra:n,colocados:n,a4:n});

describe('Corredizas',()=>{
  it('cada hoja se agarra de la punta de su hueco, no de la del mueble',()=>{
    expect(spots(huecos())).toEqual({a1:[30,1050],a2:[576,1050],b1:[30,1050],b2:[267,1050]});
    // Al ras o a la vista desde atrás de un espejo, igual: se mide mirando la hoja.
    expect(spots(huecos(place.espejado))).toEqual({a1:[576,1050],a2:[30,1050],b1:[267,1050],b2:[30,1050]});
  });
  it('la del medio va sin tirador: ni compra, ni modelo, ni hoja; con aviso',()=>{
    for(const lanes of [[0,1,2],[1,0,1],[0,1,0]])for(const where of ['recto','girado','espejado'] as const){
      const f=tres(place[where],lanes),{handles:fronts}=plan(f);expect(counts(f),`${lanes} ${where}`).toEqual(all(2));
      expect(fronts.map(h=>[h.pieceId,!!h.handle,!!h.middle])).toEqual([['T3/h1',true,false],['T3/h2',false,true],['T3/h3',true,false]]);
    }
    const {notes,noHandle,withoutHandle}=computeHardware({pieces:rowsOf(tres())},[tres()],[],{},{},{},2,handles);
    expect(notes).toContain('Placard: la hoja del medio va sin tirador: uno que sobresale choca con la vecina; usá uno embutido.');expect(noHandle).toEqual({'T3/h2':'middle'});expect(withoutHandle).toBeUndefined();
  });
  it('si se lo piden, lo lleva y avisa; la cerradura sigue a pedido',()=>{
    for(const handle of ['auto','top',900] as const){
      const own=plan(tres(),{'T3/h2':{handle}}).handles[1];expect(counts(tres(),{'T3/h2':{handle}})).toEqual(all(3));
      expect(own.middle).toBe(true);expect(own.handle!.issues).toEqual([expect.stringContaining('hoja del medio')]);
    }
    expect(plan(tres(),{'T3/h2':{lock:true}}).handles[1]).toMatchObject({lock:{x:30,y:1150}});expect(plan(tres()).placements.some(p=>p.kind==='lock')).toBe(false);
    expect(counts(tres(),{'T3/h1':{handle:'none'}})).toEqual(all(1));
  });
  it('cuatro hojas: las dos que corren juntas se agarran de donde se encuentran; alternadas, van sin',()=>{
    expect(spots(cuatro())).toEqual({h1:[30,1050],h2:[426,1050],h3:[30,1050],h4:[426,1050]});
    expect(counts(cuatro(place.recto,[0,1,0,1]))).toEqual(all(2));
  });
  it('abiertas o en un solo plano, la del medio sigue siendo la del medio',()=>{
    expect(spots(tres(place.recto,[0,0,0])).h2).toBeNull();
  });
  it('en altura, igual que una puerta: 1050 del piso si es alta; baja, arriba; de alacena, abajo',()=>{
    expect(spots(bajoCorredizo())).toEqual({h1:[30,534],h2:[567,534]});expect(spots(altoCorredizo())).toEqual({h1:[30,172],h2:[567,172]}); // 1572 − 1400
    const leaf=(z:number,height:number):Leaf=>({kind:'sliding',width:600,height,z,free:'left',hung:false});
    expect(handleSpot(leaf(1000,900),128).y).toBe(124);expect(handleSpot(leaf(0,1210),128).y).toBe(1050);expect(handleSpot(leaf(0,1205),320).y).toBe(1205-220);
  });
  it('un tirador que ya está dibujado en la del medio se cuenta',()=>{
    const f=tres(),base=tres();f.pieces.push({...base.pieces[0],id:'T3/tir',name:'Tirador barra',mesh:board('x','x',[12,20,160],[0,0,0]).mesh!,transform:[1,0,0,0,0,1,0,0,0,0,1,0,880,12,1000,1]} as Furniture['pieces'][number]);
    expect(counts(f).compra).toBe(3);expect(plan(f).handles[1].drawn).toBe(true);expect(computeHardware({pieces:rowsOf(f)},[f],[],{},{},{},2,handles).noHandle).toBeUndefined();
  });
});

describe('El nombre no manda sobre lo dibujado',()=>{
  it('un bajo mesada es un bajo aunque también diga heladera, alacena o superior',()=>{
    for(const name of ['Bajo mesada sobre heladera','Cocina completa con alacenas','Mueble bajo superior derecho','Alacena'])expect(spots(named(confirmed(bajo()),name)),name).toEqual({p1:[566,694],p2:[30,694]});
  });
  it('la torre y el despensero, por la altura de cada puerta',()=>{
    for(const name of ['Torre con alacena superior','Mueble superior'])expect(spots(torre(name)),name).toEqual({p1:[566,658],p2:[566,1050],p3:[566,1694]});
    expect(spots(despensero('Alacena despensero')).p1).toEqual([566,1050]);expect(spots(despensero('Alacena')).p1).toEqual([566,1050]);
  });
  it('una alacena dibujada sola en el piso lo lleva abajo; si es honda como un bajo, lo avisa hasta que alguien elige',()=>{
    const issues=(f:Furniture,setups:HardwareSetups={})=>plan(f,setups).handles[0].handle!.issues;
    for(const name of ['Alacena','Alacena sobre mesada','Aéreo 2']){expect(spots(suelto(name)).p1,name).toEqual([566,126]);expect(issues(suelto(name)),name).toEqual([]);}
    expect(spots(suelto('Mueble superior',{deep:560})).p1).toEqual([566,126]);expect(issues(suelto('Mueble superior',{deep:560}))).toEqual([expect.stringContaining('si es un bajo, elegí «Arriba»')]);
    for(const handle of ['top','bottom',300] as const)expect(issues(suelto('Mueble superior',{deep:560}),{'SU/p1':{handle}})).toEqual([]);
    expect(issues(suelto('Sobre heladera',{deep:560,tall:400}))).toEqual([]);
  });
  it('con zócalo, patas, banquina o mesada es de piso; colgado de verdad, vale el nombre',()=>{
    for(const piece of ['Zócalo','Pata','Banquina','Mesada'])expect(spots(suelto('Alacena',{more:[board('SU/x',piece,[500,18,20],[50,40,0])]})).p1,piece).toEqual([566,698-124+0]);
    const at=(bottom:number,top:number)=>({bottom,top,depth:600});
    expect(hangs('Alacena',at(400,1900),['Zócalo'])).toEqual({hung:true,doubt:false});expect(hangs('Alacena',at(0,1201),[])).toEqual({hung:false,doubt:false});
    expect(hangs('Bajo alacena',at(400,1100),[])).toEqual({hung:false,doubt:false});expect(hangs('Bajo mesada',at(0,800),[])).toEqual({hung:false,doubt:false});
  });
});

describe('Donde no entra, no se coloca',()=>{
  const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.5,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof hingeHolePages>[1];
  it('ni en una puerta de 120 de alto ni en un frente de 140 de ancho; se avisa',()=>{
    const f=petisa(),{notes,noHandle}=computeHardware({pieces:rowsOf(f)},[f],[],{},{},{},2,handles);
    expect(counts(f)).toEqual(all(1));expect(noHandle).toEqual({'PE/p1':'tight','PE/f1':'tight'});
    expect(notes.filter(n=>n.includes('no entra en'))).toEqual(['Puerta (Mueble): el tirador de 128 mm no entra en 120 mm y no se pone. Elegí uno más corto.','Frente cajón (Mueble): el tirador de 128 mm no entra en 140 mm y no se pone. Elegí uno más corto.']);
    // Tampoco si se lo piden, y la cerradura queda al medio.
    for(const handle of ['auto','top',60] as const)expect(counts(f,{'PE/p1':{handle}}),String(handle)).toEqual(all(1));
    expect(plan(f,{'PE/p1':{lock:true}}).handles.find(h=>h.pieceId==='PE/p1')).toMatchObject({tight:true,lock:{x:566,y:60,issues:[]}});
    const sheet=hingeHolePages({...f,hingeHoles:[{pieceId:'PE/p1',side:'left'}]},metrics,id=>id.split('/').pop()!,{handles});expect(sheet.notices.join(' ')).toContain('p1: sin los agujeros del tirador en esta hoja: no entra en la pieza.');
  });
  it('con uno más corto o de botón, sí; ningún agujero queda afuera',()=>{
    expect([handleFits(128,158),handleFits(128,157.9),handleFits(0,40)]).toEqual([true,false,true]);
    for(const centers of [0,64,96,128,160,320]){
      const own={...handles,centers},f=petisa(),{handles:fronts}=plan(f,{'PE/p1':{handle:'auto'}},own);expect(new Set(Object.values(counts(f,{},own))).size,String(centers)).toBe(1);
      for(const h of fronts)for(const [x,y] of h.handle?.holes||[])expect(x>0&&y>0&&x<h.widthMm&&y<h.heightMm,`${h.pieceId} ${centers}`).toBe(true);
    }
  });
});
