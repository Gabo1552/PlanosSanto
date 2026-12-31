import {describe,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Furniture,ShelfHoles} from '../lib/model';
import {groupDrillings,markShelves,middleSteps,setBayHeights,setShelfEdge,shelfCandidates,shelfPlan,withRule} from '../lib/shelfHoles';
import {plainMm} from '../lib/model';
import {createOfflinePdfPages} from '../sketchup_offline/ui/pdf';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {editsFor,mergeGuide,type Guide} from '../sketchup_offline/ui/guide';
import {screwPlan} from '../sketchup_offline/ui/screws';
import {lastShelfHoles,rememberShelfHoles,shelfHoleValue} from '../sketchup_offline/ui/shelfHolesPrefs';
import {alacena,bajo,board,furnitureOf,jobOf,placard,place} from './fixtures/armadoFixture';

// 0.9.3 · La regla nueva de los agujeros de estantes regulables. Muebles SINTÉTICOS con la cuenta hecha a mano; no es SketchUp.
const own={diameterMm:5,depthMm:10};
const mark=(f:Furniture,ids:string[],change:Partial<ShelfHoles>={}):Furniture=>({...f,shelfHoles:{...markShelves(f,ids,true,own),...change}});
const short=(id:string)=>id.split('/').pop()!,plan=(f:Furniture)=>shelfPlan(f,short);
const drawn=(f:Furniture)=>Object.fromEntries(plan(f).drillings.map(d=>[`${short(d.panelId)} ${d.face}`,d.shelves.map(s=>`${short(s.pieceId)} ${s.heights.join('·')} a ${s.fronts.join(' y ')}`).join(' | ')]));
/** 600 de ancho, placas de 18; el interior mide alto − 36. Estantes de 560 a ras del frente. */
const modulo=(height=900,shelves:[string,number,number][]=[['e',350,540]],transform=place.recto,extra:Parameters<typeof furnitureOf>[2]=[])=>furnitureOf('MO','Módulo',[
  board('MO/li','Lateral',[18,560,height],[0,0,0]),board('MO/ld','Lateral',[18,560,height],[582,0,0]),
  board('MO/piso','Piso',[564,560,18],[18,0,0]),board('MO/techo','Techo',[564,560,18],[18,0,height-18]),board('MO/fondo','Fondo',[600,3,height],[0,560,0]),
  ...shelves.map(([id,z,deep])=>board(`MO/${id}`,'Estante',[560,deep,18],[20,0,z])),...extra],transform);

describe('regla nueva: desde el medio del hueco',()=>{
  it.each(Object.keys(place) as (keyof typeof place)[])('cada 64 desde 11 bajo el medio, a 50 del borde, %s',key=>{
    // Interior 18 a 882: medio 450, primer agujero 439. 432 − 3 × 64 = 240 queda entre 200 y 250.
    const wanted='e 247·311·375·439·503·567·631 a 50 y 490',f=mark(modulo(900,undefined,place[key]),['MO/e']);
    expect(drawn(f)).toEqual(/espejado/.test(key)?{'ld right':wanted,'li left':wanted}:{'li right':wanted,'ld left':wanted});
    expect(plan(f).issues).toEqual([]);expect(plan(f).bays[0]).not.toHaveProperty('ends');
  });
  it('no depende de la altura a la que está dibujado el estante',()=>{
    expect(drawn(mark(modulo(900,[['e',120,540]]),['MO/e']))).toEqual(drawn(mark(modulo(900,[['e',700,540]]),['MO/e'])));
  });
  it('el k de cada altura: entre 200 y 250 siempre que se puede; si no, el más cerca',()=>{
    for(let space=400;space<=2600;space++){
      const {count,half}=middleSteps(space,64),off=(d:number)=>Math.max(200-d,d-250,0),rest=((space/2-200)%64);
      expect(half).toBeCloseTo(space/2-64*count,6);
      if(rest<=50)expect(off(half),String(space)).toBe(0);
      else expect(off(half),String(space)).toBeLessThanOrEqual(7);
      for(let k=0;space/2-64*k>0;k++)expect(off(half)).toBeLessThanOrEqual(off(space/2-64*k)+1e-9);
    }
    // Un hueco bajo lleva solo el del medio.
    for(const space of [100,250,399])expect(middleSteps(space,64).count).toBe(0);
  });
  it('sin una cantidad justa avisa a cuánto quedó, y no lo imprime como algo para revisar',()=>{
    // Interior 900: la mitad es 450; 450 − 192 = 258 está a 8 de la franja y 450 − 256 = 194, a 6.
    const {bays,issues}=plan(mark(modulo(936),['MO/e']));
    expect(bays[0].ends).toEqual({half:194,floor:183,ceiling:205});expect(bays[0].heights).toHaveLength(9);expect(issues).toEqual([]);
    expect(bays[0].heights[0]-18).toBe(183);expect(918-bays[0].heights[8]).toBe(205);
  });
  it('hueco bajo: solo el agujero del medio, sin aviso',()=>{
    const low=plan(mark(modulo(336,[['e',150,540]]),['MO/e']));
    expect(low.bays[0]).toMatchObject({heights:[157],manual:false});expect(low.bays[0]).not.toHaveProperty('ends');expect(low.issues).toEqual([]);
  });
  it('columnas: 50 desde 350 de profundidad, 40 con menos, y se puede cambiar por estante',()=>{
    const fronts=(deep:number,edge?:number)=>{const f=mark(modulo(900,[['e',350,deep]]),['MO/e']);return plan(edge===undefined?f:{...f,shelfHoles:setShelfEdge(f.shelfHoles!,['MO/e'],edge)}).drillings[0].shelves[0].fronts;};
    expect(fronts(350)).toEqual([50,300]);expect(fronts(349)).toEqual([40,309]);expect(fronts(540,37)).toEqual([37,503]);
    // Desde el borde del ESTANTE: metido 20 mm, en el lateral son 70.
    expect(plan(mark(bajo(),['BM/e1'])).drillings[0].shelves[0].fronts).toEqual([70,490]);
    expect(plan(mark(alacena(),['AL/e1'])).drillings[0].shelves[0].fronts).toEqual([60,280]);
  });
  it('el hueco va de fijo a fijo: patas, travesaños de arriba, estante fijo en el medio',()=>{
    // Bajo: piso hasta 118, travesaños desde 802. Medio 460 → 449; 342 − 128 = 214. Lateral desde 100, divisor desde 118.
    expect(drawn(mark(bajo(),['BM/e1']))).toEqual({'li right':'e1 221·285·349·413·477 a 70 y 490','div left':'e1 203·267·331·395·459 a 70 y 490'});
    // Un fijo de 900 a 918 en 1800: abajo 18 a 900 (medio 459 → 448) y arriba 918 a 1782 (medio 1350 → 1339).
    const two=mark(modulo(1800,[['a',300,540],['f',900,560],['b',1300,540]]),['MO/a','MO/b']);
    expect(plan(two).bays.map(b=>[b.ids.map(short),b.gap,b.heights[(b.heights.length-1)/2]])).toEqual([[['a'],[18,900],448],[['b'],[918,1782],1339]]);
    // Sin fijos en el medio, el interior del mueble. Si el del medio pasa a regulable, es un solo hueco.
    expect(plan(mark(modulo(1800,[['a',300,540],['f',900,560],['b',1300,540]]),['MO/a','MO/f','MO/b'])).bays.map(b=>b.gap)).toEqual([[18,1782]]);
  });
  it('dos regulables del mismo hueco comparten los agujeros, sin avisos, y son 4 soportes por estante',()=>{
    const f=mark(modulo(1200,[['a',300,540],['b',303,540]].map(([id,z,d],i)=>[id,Number(z)+i*300,d]) as [string,number,number][]),['MO/a','MO/b']),{drillings,issues,bays}=plan(f);
    expect(issues).toEqual([]);expect(bays).toHaveLength(1);
    for(const d of drillings)expect(new Set(d.holes.map(h=>`${h.height}|${h.front}`)).size).toBe(2*bays[0].heights.length);
    expect(furnitureHardware(f).find(l=>/Soporte/.test(l.name))).toMatchObject({name:'Soporte para estante Ø5',quantity:8});
  });
  it('una pieza en el medio saca las alturas que caen sobre ella y lo dice una vez por hueco',()=>{
    const f=mark(modulo(1200,[['a',600,540],['b',800,540]],place.recto,[board('MO/tr','Travesaño',[564,80,38],[18,0,300])]),['MO/a','MO/b']);
    const {issues,bays}=plan(f);expect(issues.map(i=>i.text)).toEqual(['a y b: se sacó 1 altura porque el agujero cae sobre tr.']);
    // Medio 600 → 589; 589 − 256 = 333 cae sobre el travesaño (300 a 338); 269 termina en 287 y entra.
    expect(bays[0].heights).not.toContain(333);expect(bays[0].heights).toContain(269);
  });
  it('un regulable no suma tornillos de unión y sí soportes',()=>{
    const fixed=furnitureOf('MO','Módulo',[...[['li',0],['ld',582]].map(([id,x])=>board(`MO/${id}`,'Lateral',[18,560,900],[Number(x),0,0])),board('MO/piso','Piso',[564,560,18],[18,0,0]),board('MO/techo','Techo',[564,560,18],[18,0,882]),board('MO/e','Estante',[564,540,18],[18,0,350])]);
    const screws=(g:Furniture)=>screwPlan(g).totals.reduce((n,t)=>n+t.quantity,0);
    expect([screws(fixed),screws(mark(fixed,['MO/e']))]).toEqual([12,8]);
    expect([fixed,mark(fixed,['MO/e'])].map(g=>furnitureHardware(g).filter(l=>/Soporte/.test(l.name)).map(l=>l.quantity))).toEqual([[],[4]]);
  });
});

describe('alturas puestas a mano',()=>{
  const start=()=>mark(modulo(1800,[['a',300,540],['b',1300,540]]),['MO/a','MO/b']);
  const byHand=(f:Furniture,heights?:number[])=>({...f,shelfHoles:setBayHeights(f.shelfHoles!,plan(f).bays[0],heights)});
  it('mandan sobre el cálculo para todo el hueco y se vuelve a lo automático',()=>{
    const f=start(),hand=byHand(f,[500,300,300,812.5]);
    expect(plan(hand).drillings[0].shelves.map(s=>s.heights)).toEqual([[300,500,812.5],[300,500,812.5]]);
    expect(plan({...hand,shelfHoles:{...hand.shelfHoles!,stepMm:32}}).bays[0].heights).toEqual([300,500,812.5]);
    expect(byHand(hand).shelfHoles).toEqual(f.shelfHoles);
  });
  it('sacar un estante del hueco no pierde lo escrito, y el que entra lo toma',()=>{
    const hand=byHand(mark(modulo(1800,[['a',300,540],['b',1300,540]]),['MO/a']),[300,500]);
    // Con b fijo el hueco de a termina en 1300; al marcarlo se junta y avisa que cambió.
    const both={...hand,shelfHoles:markShelves(hand,['MO/b'],true,own)};
    expect(both.shelfHoles.shelves.map(s=>s.heights)).toEqual([[300,500],[300,500]]);expect(plan(both).bays[0]).toMatchObject({manual:true,stale:true});
    expect(markShelves(both,['MO/a'],false,own).shelves).toEqual([{pieceId:'MO/b',heights:[300,500],gap:[18,1300]}]);
  });
  it('si cambia la altura del mueble avisa; dejarlas así o cambiarlas lo apaga',()=>{
    const hand=byHand(start(),[300,500]).shelfHoles,taller={...modulo(2000,[['a',300,540],['b',1300,540]]),shelfHoles:hand},{bays,issues}=plan(taller);
    expect(bays[0]).toMatchObject({stale:true,heights:[300,500]});expect(issues.map(i=>i.text)).toEqual(['a y b: cambió el hueco del estante. Revisá las alturas puestas a mano.']);
    expect(plan(byHand(taller,bays[0].heights)).issues).toEqual([]);
  });
  it('una altura a mano donde el estante choca queda y se dice; una fuera del lateral, no',()=>{
    const {issues,bays}=plan(byHand(start(),[1775,300,306]));
    expect(bays[0].heights).toEqual([300,306,1775]);
    expect(issues.map(i=>i.text)).toEqual(['a y b: a 1775 mm el estante choca con techo.','a y b: hay alturas a menos de 8 mm una de otra; los agujeros quedan casi encimados.']);
    const out=plan(byHand(start(),[300,1799]));expect(out.bays[0].heights).toEqual([300]);expect(out.issues[0].text).toContain('se sacó 1 altura porque el agujero cae fuera de');
  });
});

const asset=(name:string)=>new Uint8Array(readFileSync(`sketchup_offline/assets/${name}`));
async function printed(f:Furniture){
  const {bytes}=await createOfflinePdfPages(jobOf(f),asset('DejaVuSans.ttf'),asset('DejaVuSansMono.ttf')),folder=mkdtempSync(join(tmpdir(),'estantes-'));
  try{const file=join(folder,'a.pdf');writeFileSync(file,bytes);if(process.env.KEEP_PDF)writeFileSync(join(process.env.KEEP_PDF,`${f.name}-${f.shelfHoles?.shelves.length}-${f.shelfHoles?.stepMm}.pdf`),bytes);return execFileSync('pdftotext',['-raw',file,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');}finally{rmSync(folder,{recursive:true,force:true});}
}
const documentOf=(f:Furniture)=>({version:1 as const,units:'mm' as const,name:'x',furniture:[{id:f.id,name:f.name,kind:'group' as const,transform:place.recto.toArray(),
  children:f.pieces.map(p=>({id:p.id,name:p.name,kind:'component' as const,definition:p.definition,transform:p.transform,mesh:p.mesh,children:[]}))}]});
/** Guardar y reabrir: lo que se envía, en JSON, y otra vez el mueble. */
const reopened=(f:Furniture):Furniture=>mergeGuide(documentOf(f),JSON.parse(JSON.stringify({version:1,revision:1,selection:[f.id],furniture:editsFor(jobOf(f),{})})) as Guide).project.furniture[0];

describe('de la pantalla al plano',()=>{
  const cases:[string,Furniture][]=[
    ['lo automático',mark(bajo(),['BM/e1','BM/e2'])],
    ['otro paso, diámetro y profundidad',mark(modulo(),['MO/e'],{stepMm:50,diameterMm:6.5,depthMm:12})],
    ['otra distancia al borde',(f=>({...f,shelfHoles:setShelfEdge(f.shelfHoles!,['MO/e'],63)}))(mark(modulo(),['MO/e']))],
    ['alturas a mano',(f=>({...f,shelfHoles:setBayHeights(f.shelfHoles!,plan(f).bays[0],[222.5,349,477,541,605])}))(mark(modulo(),['MO/e']))],
    ['todo un placard',(f=>mark(f,shelfCandidates(f).map(c=>c.piece.id)))(placard())],
    ['una guía anterior',{...bajo(),shelfHoles:{stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:[{pieceId:'BM/e1',up:3,down:1}]}}],
  ];
  it.each(cases)('%s: guardar y reabrir conserva todo y la hoja imprime cada medida del cálculo',async(_,f)=>{
    const again=reopened(f);expect(again.shelfHoles).toEqual(f.shelfHoles);expect(shelfPlan(again)).toEqual(shelfPlan(f));
    const text=await printed(again),holes=f.shelfHoles!;
    expect(text).toContain(`un agujero cada ${plainMm(holes.stepMm)} mm`);expect(text).toContain(`Agujeros de Ø${plainMm(holes.diameterMm)} y ${plainMm(holes.depthMm)} mm de profundidad`);
    for(const {drilling} of groupDrillings(shelfPlan(again).drillings))for(const s of drilling.shelves){
      const said=(v:number)=>expect(text,`${v}`).toMatch(new RegExp(`(?<![\\d,])${plainMm(v)}(?![\\d,])`));
      for(const v of [s.heights[0],s.heights[s.heights.length-1],...s.fronts])said(v);
    }
  });
  it('la hoja: un renglón por hueco, y a mano dice cuáles van cada 64',async()=>{
    const f=mark(modulo(1200,[['a',300,540],['b',700,540]]),['MO/a','MO/b']),text=await printed(f);
    // Medio 600 → 589; 582 − 5 × 64 = 262 y 582 − 6 × 64 = 198: gana 198.
    expect(text).toContain('×2 205 a 973');expect(text).toContain('Agujeros de Ø5 y 10 mm de profundidad, a 50 mm del borde del estante.');expect(text).not.toContain('PARA REVISAR');
    const hand=(await printed(cases[3][1]));expect(hand).toContain('222,5 · 349 · 477 a 605');expect(hand).toContain('donde dice «a», un agujero cada 64 mm');
  });
  it('el formato anterior sigue igual y pasa a la regla nueva con un botón, sin perder soporte ni mecha',()=>{
    const old:ShelfHoles={stepMm:32,edgeMm:37,diameterMm:6,depthMm:8,shelves:[{pieceId:'BM/e1',up:1,down:1}]},f={...bajo(),shelfHoles:old};
    expect(drawn(f)).toEqual({'li right':'e1 308·340·372 a 57 y 503','div left':'e1 290·322·354 a 57 y 503'});
    expect(editsFor(jobOf(f),{})[0].shelfHoles).toEqual(old);
    expect(withRule(old)).toEqual({rule:'middle',stepMm:64,diameterMm:6,depthMm:8,shelves:[{pieceId:'BM/e1'}]});
  });
  it('lo recordado por versiones anteriores (32 y 37) no pisa la regla en un mueble nuevo',()=>{
    const data=new Map([['planos-santo.a4.shelfHoles.v1','{"up":3,"down":3,"stepMm":32,"edgeMm":37,"diameterMm":6,"depthMm":12}']]),before=globalThis.localStorage;
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>void data.set(k,v)}});
    try{
      expect(markShelves(bajo(),['BM/e1'],true,lastShelfHoles())).toEqual({rule:'middle',stepMm:64,diameterMm:6,depthMm:12,shelves:[{pieceId:'BM/e1'}]});
      rememberShelfHoles({depthMm:9});expect(lastShelfHoles()).toEqual({diameterMm:6,depthMm:9});
    }finally{Object.defineProperty(globalThis,'localStorage',{configurable:true,value:before});}
  });
  it('una medida escrita con «mm» vale: antes se descartaba al salir del campo',()=>{
    expect([shelfHoleValue('stepMm','64 mm'),shelfHoleValue('edgeMm','50mm'),shelfHoleValue('depthMm','10,5 MM'),shelfHoleValue('stepMm','mm'),shelfHoleValue('up','2 mm')]).toEqual([64,50,10.5,null,null]);
  });
});
