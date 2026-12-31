import {describe,expect,it} from 'vitest';
import {Matrix4} from 'three';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Furniture,ShelfHoles} from '../lib/model';
import {SHELF_HOLES_DEFAULT,groupDrillings,heightsText,markShelves,shelfCandidates,shelfPlan} from '../lib/shelfHoles';
import {createOfflinePdfPages} from '../sketchup_offline/ui/pdf';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {hardwareTotals,matchFicha,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {editsFor,mergeGuide,type Guide} from '../sketchup_offline/ui/guide';
import {lastShelfHoles,rememberShelfHoles,shelfHoleValue} from '../sketchup_offline/ui/shelfHolesPrefs';
import {bajo,board,furnitureOf,jobOf,placard,place,vestidor} from './fixtures/armadoFixture';
import {chest} from './synthetic-furniture';

// 0.8.57 · Agujeros de estantes regulables. Muebles SINTÉTICOS con la cuenta hecha a mano; no es SketchUp.
// 0.9.3: son las guías guardadas con el formato anterior, que siguen saliendo igual. La regla nueva está en estantes-093.test.ts.
const up=2,down=2,shared={stepMm:32,edgeMm:37,diameterMm:5,depthMm:10};
const marked=(f:Furniture,shelves:Record<string,[number,number]>|string[],own:Partial<ShelfHoles>={}):Furniture=>({...f,shelfHoles:{...shared,...own,
  shelves:(Array.isArray(shelves)?shelves.map(id=>[id,[up,down]] as const):Object.entries(shelves)).map(([pieceId,[u,d]])=>({pieceId,up:u,down:d}))}});
const short=(id:string)=>id.split('/').pop()!;
const plan=(f:Furniture)=>shelfPlan(f,short);
const drawn=(f:Furniture)=>Object.fromEntries(plan(f).drillings.map(d=>[`${short(d.panelId)} ${d.face}`,d.shelves.map(s=>`${short(s.pieceId)} ${s.heights.join('·')} a ${s.fronts.join(' y ')}`).join(' | ')]));
/** 600 × 560 × 900, estante de 560 (2 de juego de cada lado) a ras del frente, cara de abajo a 350 del canto del lateral. */
/** Agujeros de una cara: dos estantes pueden compartir alguno. */
const holeCount=(d:ReturnType<typeof shelfPlan>['drillings'][number])=>new Set(d.holes.map(h=>`${h.height}|${h.front}`)).size;
const modulo=(transform=place.recto,extra:Parameters<typeof furnitureOf>[2]=[],shelf=board('MO/e','Estante',[560,540,18],[20,0,350]))=>furnitureOf('MO','Módulo',[
  board('MO/li','Lateral',[18,560,900],[0,0,0]),board('MO/ld','Lateral',[18,560,900],[582,0,0]),
  board('MO/piso','Piso',[564,560,18],[18,0,0]),board('MO/techo','Techo',[564,560,18],[18,0,882]),board('MO/fondo','Fondo',[600,3,900],[0,560,0]),
  shelf,...extra],transform);

describe('agujeros de un estante regulable',()=>{
  it.each(Object.keys(place) as (keyof typeof place)[])('las medidas del boceto, %s',key=>{
    // 350 ± 32 y ± 64; 37 del frente y 540 − 37 = 503 del fondo del estante.
    const wanted='e 286·318·350·382·414 a 37 y 503',f=marked(modulo(place[key]),['MO/e']);
    expect(drawn(f)).toEqual(/espejado/.test(key)?{'ld right':wanted,'li left':wanted}:{'li right':wanted,'ld left':wanted});
    const {drillings,issues}=plan(f);expect(issues).toEqual([]);
    expect(drillings.map(holeCount)).toEqual([10,10]);
    expect(drillings[0]).toMatchObject({width:560,height:900,thickness:18});
    expect(drillings[0].shelves[0]).toMatchObject({bottom:350,thickness:18,from:0,to:540,regular:true});
    // El contorno de una cara rectangular son sus cuatro cantos.
    expect(drillings[0].outline).toHaveLength(4);
    // Los dos laterales son iguales y espejados: un solo dibujo.
    const [group,...rest]=groupDrillings(drillings);expect(rest).toEqual([]);expect(group.also.map(a=>a.mirrored)).toEqual([true]);
  });
  it('la altura se mide en cada pieza, no en el mueble: patas, zócalo y divisor que arranca más arriba',()=>{
    // Bajo con patas de 100: 440 − 100 = 340 en el lateral; el divisor arranca a 118: 440 − 118 = 322. Estante a 20 del frente: 57 y 503.
    expect(drawn(marked(bajo(),{'BM/e1':[1,1]}))).toEqual({'li right':'e1 308·340·372 a 57 y 503','div left':'e1 290·322·354 a 57 y 503'});
    // Placard: el lateral llega al piso (450) y el divisor arranca a 98 (352). 20 + 37 = 57 y 560 − 37 = 523.
    expect(drawn(marked(placard(),{'PL/ea0':[0,0]}))).toEqual({'li right':'ea0 450 a 57 y 523','d1 left':'ea0 352 a 57 y 523'});
  });
  it('un estante a medida exacta del hueco avisa que necesita juego y dice cuánto mide cada cosa',()=>{
    expect(plan(marked(bajo(),{'BM/e1':[1,1]})).issues.map(i=>i.text)).toEqual(['e1: mide lo mismo que el hueco. Un estante regulable necesita algo de juego para entrar.']);
    expect(plan(marked(modulo(),['MO/e'])).issues).toEqual([]);
  });
  it('divisor con estantes de los dos lados: avisa si los agujeros se encuentran, no si quedan separados',()=>{
    // Divisor: e1 a 322 y e2 a 380 − 118 = 262. Con ±64: 258 contra 262, 4 mm con Ø5.
    const f=bajo(),both=marked(f,['BM/e1','BM/e2']),issue='div: los agujeros de las dos caras se encuentran dentro de la placa. Usá 8 mm de profundidad o menos.';
    expect(plan(both).issues.map(i=>i.text)).toContain(issue);
    expect(plan(marked(f,['BM/e1','BM/e2'],{depthMm:8})).issues.map(i=>i.text)).not.toContain(issue);
    expect(plan(marked(f,{'BM/e1':[1,0],'BM/e2':[1,0]})).issues.map(i=>i.text)).not.toContain(issue);
    expect(plan(both).drillings.map(d=>`${short(d.panelId)} ${d.face}`)).toEqual(['li right','div left','div right','ld left']);
  });
  it('saca las alturas donde el estante choca o el agujero no entra, y lo dice',()=>{
    // Hacia abajo de 350: 350 − 32·10 = 30, 62… El piso termina a 18: con 11 abajo, −2 choca. Hacia arriba no hay problema.
    const {drillings,issues}=plan(marked(modulo(),{'MO/e':[0,11]}));
    expect(drillings[0].shelves[0].heights[0]).toBe(30);expect(drillings[0].shelves[0].heights).toHaveLength(11);
    expect(issues.map(i=>i.text)).toEqual(['e: se sacó 1 altura porque el estante choca con piso.']);
    // Un estante fijo de 400 a 418: con 382 el estante termina justo en 400, 414 choca, y 446 y 478 quedan en el hueco de arriba.
    const fixed=plan(marked(modulo(place.recto,[board('MO/f','Estante fijo',[564,530,18],[18,0,400])]),{'MO/e':[4,0]}));
    expect(fixed.drillings[0].shelves[0].heights).toEqual([350,382]);expect(fixed.issues.map(i=>i.text)).toEqual(['e: se sacó 1 altura porque el estante choca con f.','e: se sacaron 2 alturas porque el estante queda del otro lado de f.']);
    // Un travesaño entre 404 y 442: 382 + 18 = 400 pasa por debajo, 414 choca y el agujero de 446 (443,5) queda libre arriba.
    const rail=plan(marked(modulo(place.recto,[board('MO/tr','Travesaño',[564,80,38],[18,0,404])]),{'MO/e':[3,0]}));
    expect(rail.drillings[0].shelves[0]).toMatchObject({heights:[350,382,446],regular:false});
    expect(rail.issues.map(i=>i.text)).toEqual(['e: se sacó 1 altura porque el estante choca con tr.']);
  });
  it('dos estantes de la misma columna comparten agujeros iguales y avisan los casi encimados',()=>{
    const two=(z:number)=>marked(modulo(place.recto,[board('MO/e2','Estante',[560,540,18],[20,0,z])]),['MO/e','MO/e2']);
    // 350 + 128 = 478: 414 y 414 son el mismo agujero. Uno regulable no estorba a otro.
    expect(plan(two(478)).issues).toEqual([]);expect(holeCount(plan(two(478)).drillings[0])).toBe(18);
    expect(plan(two(481)).issues.map(i=>i.text)).toEqual(['li: agujeros de e y e2 quedan casi encimados. Cambiá cuántos llevan hacia arriba o hacia abajo.','ld: agujeros de e y e2 quedan casi encimados. Cambiá cuántos llevan hacia arriba o hacia abajo.']);
  });
  it('sin lateral de un lado, sin fondo suficiente o torcido no se calcula nada y se dice por qué',()=>{
    const open=modulo();open.pieces=open.pieces.filter(p=>p.id!=='MO/ld');
    expect(plan(marked(open,['MO/e']))).toMatchObject({drillings:[],issues:[{text:'e: no hay un lateral o divisor al lado de su punta derecha; no se calculan sus agujeros.'}]});
    const narrow=modulo(place.recto,[],board('MO/e','Estante',[560,80,18],[20,0,350]));
    expect(plan(marked(narrow,['MO/e'])).issues[0].text).toBe('e: tiene 80 mm de fondo y no entran dos agujeros a 37 mm del frente y del fondo.');
    const turned=modulo(place.recto,[],board('MO/e','Estante',[500,400,18],[40,40,350],new Matrix4().makeRotationZ(.1)));
    expect(plan(marked(turned,['MO/e']))).toMatchObject({drillings:[],issues:[{text:'e: no está horizontal o derecho respecto del frente; no se calculan sus agujeros.'}]});
  });
  it('una distancia entre alturas menor que el agujero y 3 mm más se avisa una vez',()=>{
    const near='Con Ø12 cada 10 mm los agujeros quedan casi encimados. Dejá 15 mm o más entre alturas.',say=(own:Partial<ShelfHoles>,shelves:Parameters<typeof marked>[1]=['MO/e'])=>plan(marked(modulo(),shelves,own)).issues.map(i=>i.text);
    expect(say({stepMm:10,diameterMm:12})).toEqual([near]);expect(say({stepMm:15,diameterMm:12})).toEqual([]);
    expect(say({stepMm:10,diameterMm:12},{'MO/e':[0,0]})).toEqual([]);
  });
  it('una profundidad que pasa la placa se avisa',()=>{
    expect(plan(marked(modulo(),['MO/e'],{depthMm:17})).issues.map(i=>i.text)).toEqual(['li: con 17 mm de profundidad el agujero pasa una placa de 18.','ld: con 17 mm de profundidad el agujero pasa una placa de 18.']);
  });
  it('candidatos: ni piso, ni techo, ni cajones; el nombre «regulable» o «móvil» lo propone',()=>{
    expect(shelfCandidates(placard()).map(c=>short(c.piece.id))).toEqual(['ea0','ec0','ea1','ec1','ea2','ea3','maletero']);
    expect(shelfCandidates(bajo()).map(c=>[short(c.piece.id),c.height])).toEqual([['e2',380],['e1',440]]);
    expect(shelfCandidates(chest())).toEqual([]);
    const named=(name:string)=>shelfCandidates(modulo(place.recto,[],board('MO/e',name,[560,540,18],[20,0,350])))[0].named;
    expect([named('Estante regulable'),named('Estante Móvil'),named('Est. ajustable'),named('Estante'),named('Estante fijo')]).toEqual([true,true,true,false,false]);
  });
  it('marcar y desmarcar conserva los valores del mueble y los de los otros estantes',()=>{
    const f=marked(bajo(),{'BM/e1':[3,1]},{stepMm:25}),two=markShelves(f,['BM/e1','BM/e2'],true,{diameterMm:7,depthMm:7});
    // 0.9.3: uno más en un mueble de antes se calcula como los que ya tenía.
    expect(two).toEqual({...shared,stepMm:25,shelves:[{pieceId:'BM/e1',up:3,down:1},{pieceId:'BM/e2',up:3,down:1}]});
    expect(markShelves({...f,shelfHoles:two},['BM/e1','BM/e2'],false,{diameterMm:7,depthMm:7}).shelves).toEqual([]);
  });
  it('texto de las alturas',()=>{
    expect(heightsText([286,318,350,382,414],true,32)).toBe('5 alturas, de 286 a 414 cada 32');
    expect(heightsText([350,382,446],false,32)).toBe('3 alturas: 350 · 382 · 446');expect(heightsText([350],true,32)).toBe('1 altura, 350');
  });
});

const asset=(name:string)=>new Uint8Array(readFileSync(`sketchup_offline/assets/${name}`));
/** El texto de cada hoja del PDF real. */
async function printed(...furniture:Furniture[]){
  const {bytes,pages}=await createOfflinePdfPages(jobOf(...furniture),asset('DejaVuSans.ttf'),asset('DejaVuSansMono.ttf'));
  const folder=mkdtempSync(join(tmpdir(),'regulables-'));
  try{const file=join(folder,'a.pdf');writeFileSync(file,bytes);
    return {pages,text:pages.map((_,i)=>execFileSync('pdftotext',['-raw','-f',String(i+1),'-l',String(i+1),file,'-'],{encoding:'utf8'}).replace(/\s+/g,' '))};
  }finally{rmSync(folder,{recursive:true,force:true});}
}
describe('hoja de perforado',()=>{
  it('sin estantes marcados la guía imprime lo mismo que antes',async()=>{
    const {pages,text}=await printed(modulo());expect(pages.map(p=>p.label)).toEqual(['1']);expect(text[0]).not.toContain('regulable');
  });
  it('va después de la hoja 1, que dice dónde está; las alturas, las distancias y el lateral espejado',async()=>{
    const {pages,text}=await printed(marked(modulo(),['MO/e']),bajo());
    expect(pages.map(p=>p.label)).toEqual(['1a','1b','2']);
    expect(text[0]).toContain('Estantes regulables: agujeros de los laterales y divisores en la hoja 1b.');expect(text[0]).toContain('Soporte para estante Ø5 4 u');expect(text[0]).toContain('Hoja 1a (1 de 3)');
    for(const value of ['AGUJEROS PARA ESTANTES REGULABLES','Alturas desde el canto de abajo de cada pieza, un agujero cada 32 mm. Distancias desde el canto marcado FRENTE. Agujeros de Ø5 y 10 mm de profundidad.','P01 Lateral','Lado izquierdo','Igual y espejado: P01 lado derecho','P06 286 a 414',' 37 ',' 503 ','Hoja 1b (2 de 3)'])expect(text[1]).toContain(value);
    expect(text[1]).not.toContain('PARA REVISAR');expect(text[2]).not.toContain('regulable');
  });
  it('sigue la letra de la hoja 2 del listado y las alturas y distancias de cada estante están en un vestidor de 43 estantes',async()=>{
    const base=vestidor(),f=marked(base,shelfCandidates(base).map(c=>c.piece.id)),{pages,text}=await printed(f),first=pages.findIndex((_,i)=>text[i].includes('AGUJEROS PARA ESTANTES'));
    expect(pages.map(p=>p.label)).toEqual(pages.map((_,i)=>`1${String.fromCharCode(97+i)}`));expect(text[0]).toContain(`en la hoja ${pages[first].label}.`);
    const all=text.slice(first).join(' ');
    // Los 43 tienen fondos distintos: cada uno dice sus dos distancias junto a sus alturas.
    for(const {drilling} of groupDrillings(shelfPlan(f).drillings))for(const s of drilling.shelves)expect(all).toMatch(new RegExp(`a ${s.fronts[0]} y ${s.fronts[1]} (?:· )?${s.heights[0]} a ${s.heights[4]}(?!\\d)`));
    // Un solo aviso de juego para los 43.
    expect(all.split('43 estantes: miden lo mismo que el hueco')).toHaveLength(2);
  });
  it('un lateral con más estantes de los que se leen sale en varios dibujos; una altura sacada no se une a las otras',async()=>{
    const tall=furnitureOf('T','Alto',[board('T/li','Lateral',[18,560,2600],[0,0,0]),board('T/ld','Lateral',[18,560,2600],[582,0,0]),
      ...Array.from({length:30},(_,i)=>board(`T/e${i}`,'Estante',[560,540,18],[20,0,100+80*i]))],place.recto);
    const {text}=await printed(marked(tall,Object.fromEntries(tall.pieces.slice(2).map(p=>[p.id,[0,0]])))),all=text.slice(1).join(' ');
    for(const part of ['parte 1 de 3','parte 2 de 3','parte 3 de 3'])expect(all).toContain(part);
    for(let i=0;i<30;i++)expect(all).toMatch(new RegExp(`(?<!\\d)${100+80*i}(?!\\d)`));
    // 350 a 510 seguidas; 542 choca con el travesaño de 555 a 573, el agujero de 574 lo pisa, y 606 y 638 quedan libres encima.
    const rail=modulo(place.recto,[board('MO/tr','Travesaño',[564,40,18],[18,0,555])]);
    expect((await printed(marked(rail,{'MO/e':[9,0]}))).text[1]).toContain('350 a 510 · 606 · 638');
  });
  it('si no se puede calcular ninguno, la hoja 1 lo dice y no se agrega una hoja vacía',async()=>{
    const open=modulo();open.pieces=open.pieces.filter(p=>p.id!=='MO/ld');
    const {pages,text}=await printed(marked(open,['MO/e']));
    expect(pages).toHaveLength(1);for(const said of [text[0],pages[0].notices?.join(' ')])expect(said).toContain('P06: no hay un lateral o divisor al lado de su punta derecha');expect(text[0]).toContain('Estantes regulables sin agujeros calculados.');
  });
});

describe('soportes, guía y medidas recordadas',()=>{
  const catalog=(...names:string[]):HardwareCatalogItem[]=>names.map((name,i)=>({id:`h${i}`,name,kind:'hardware',sku:`S${i}`}));
  it('cuatro soportes por estante marcado, con su ficha si la hay, y nada si no hay marcados',()=>{
    const line=(f:Furniture,items:HardwareCatalogItem[]=[])=>furnitureHardware(f,{catalog:items}).filter(l=>/soporte|perno/i.test(l.name));
    expect(line(bajo())).toEqual([]);
    expect(line(marked(bajo(),['BM/e1','BM/e2'],{diameterMm:6}))).toEqual([{name:'Soporte para estante Ø6',quantity:8,unit:'u',manual:false}]);
    expect(line(marked(bajo(),['BM/e1']),catalog('Soporte de corredera','Perno estante 5 mm niquelado','Soporte para estante Ø6'))).toEqual([{name:'Perno estante 5 mm niquelado',quantity:4,unit:'u',manual:false}]);
    expect(hardwareTotals([{kind:'support',quantity:8,name:'Soporte para estante Ø5',ficha:null}],[])).toEqual(['8 soportes de estante']);
    // Un soporte no se toma por corredera, bisagra ni tirador, ni una ménsula por soporte.
    const items=catalog('Soporte para estante');for(const kind of ['hinge','handle'] as const)expect(matchFicha(items,kind,null).ficha).toBeNull();
    // De otro diámetro, o que no lo dice: no se toma, y el renglón conserva Ø5.
    for(const name of ['Soporte para estante Ø6','Soporte para estante','Soporte estante 6 mm x 5 u','Soporte para estante pack 5 unidades'])expect(line(marked(bajo(),['BM/e1']),catalog(name))[0].name).toBe('Soporte para estante Ø5');
    expect(matchFicha(catalog('Soporte para estante'),'support',null,5).warning).toBe('La ficha «Soporte para estante» no dice el diámetro: agregalo al nombre');
    expect(matchFicha(catalog('Ménsula soporte de estante'),'support',null).ficha).toBeNull();
  });
  it('va y vuelve con la guía; el estante que ya no está sale de la lista y sin marcar no se envía el campo',()=>{
    const f=marked(modulo(),{'MO/e':[3,1]}),job=jobOf(f),document={version:1 as const,units:'mm' as const,name:'x',furniture:[{id:'MO',name:'Módulo',kind:'group' as const,transform:place.recto.toArray(),
      children:f.pieces.map(p=>({id:p.id,name:p.name,kind:'component' as const,definition:p.definition,transform:p.transform,mesh:p.mesh,children:[]}))}]};
    const sent=editsFor(job,{})[0];expect(sent.shelfHoles).toEqual({stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:[{pieceId:'MO/e',up:3,down:1}]});
    expect('shelfHoles' in editsFor(jobOf(modulo()),{})[0]).toBe(false);
    const guide=(pieces:string[]):Guide=>({version:1,revision:1,selection:['MO'],furniture:[{...sent,shelfHoles:{...sent.shelfHoles!,shelves:pieces.map(pieceId=>({pieceId,up:3,down:1}))}}]} as Guide);
    expect(mergeGuide(document,guide(['MO/e','MO/borrado'])).project.furniture[0].shelfHoles).toEqual(sent.shelfHoles);
  });
  it('las últimas medidas quedan para el próximo mueble; un valor guardado que no vale vuelve al de fábrica',()=>{
    const data=new Map<string,string>(),before=globalThis.localStorage,first={diameterMm:SHELF_HOLES_DEFAULT.diameterMm,depthMm:SHELF_HOLES_DEFAULT.depthMm};
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>void data.set(k,v)}});
    try{
      expect(lastShelfHoles()).toEqual(first);rememberShelfHoles({depthMm:12});expect(lastShelfHoles()).toEqual({...first,depthMm:12});
      data.set([...data.keys()][0],'{"diameterMm":0,"depthMm":12}');expect(lastShelfHoles()).toEqual({...first,depthMm:12});
      data.set([...data.keys()][0],'no es json');expect(lastShelfHoles()).toEqual(first);
    }finally{Object.defineProperty(globalThis,'localStorage',{configurable:true,value:before});}
    expect([shelfHoleValue('stepMm','25,4'),shelfHoleValue('up','2'),shelfHoleValue('up','2,5'),shelfHoleValue('stepMm','9'),shelfHoleValue('stepMm',''),shelfHoleValue('depthMm','1e1')]).toEqual([25.4,2,null,null,null,null]);
  });
});
