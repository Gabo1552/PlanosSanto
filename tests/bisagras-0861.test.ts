import {describe,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Furniture,HingeHoles} from '../lib/model';
import {pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {hingeHeightValue,hingeLimits,planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {hingeRows,hingesMoved} from '../sketchup_offline/ui/HingeDoors';
import {createOfflinePdfPages} from '../sketchup_offline/ui/pdf';
import {editsFor,mergeGuide,type Guide} from '../sketchup_offline/ui/guide';
import {alacena,bajo,board,furnitureOf,jobOf,placard,place} from './fixtures/armadoFixture';

// 0.8.61 · Altura de bisagras. Muebles SINTÉTICOS con la cuenta hecha a mano; no es SketchUp.
const short=(id:string)=>id.split('/').pop()!;
const plan=(f:Furniture)=>planFurniture(f,pieceRows(f),{},{},short);
const door=(f:Furniture,id:string)=>plan(f).doors.find(d=>d.pieceId===id)!;
const withHoles=(f:Furniture,...hingeHoles:HingeHoles[]):Furniture=>({...f,hingeHoles});
const bases=(f:Furniture,id:string)=>door(f,id).bases.map(b=>b&&`${short(b.panelId)} ${b.face} ${b.height} a ${b.front}`);

describe('altura de cada bisagra',()=>{
  // Bajo con patas de 100: puerta de 716 que arranca a 102; el lateral, a 100. 150 en la puerta son 152 en el lateral.
  it.each(Object.keys(place) as (keyof typeof place)[])('la cazoleta en la puerta y la base en el lateral, %s',key=>{
    const f=bajo(place[key]),mirrored=/espejado/.test(key),side=mirrored?'right' as const:'left' as const;
    expect(door(f,'BM/p1')).toMatchObject({side,heights:[110,606],custom:false,heightMm:716,widthMm:596});
    const own=withHoles(f,{pieceId:'BM/p1',side,heights:[150,500]}),face=mirrored?'left':'right';
    expect(door(own,'BM/p1')).toMatchObject({heights:[150,500],automatic:[110,606],custom:true,issues:[]});
    expect(bases(own,'BM/p1')).toEqual([`li ${face} 152 a 37`,`li ${face} 502 a 37`]);
    // La otra puerta sigue con las automáticas.
    expect(door(own,'BM/p2')).toMatchObject({heights:[110,606],custom:false});
  });
  it('se dibuja a la altura escrita, y cada bisagra lleva la suya para saber si después cambia',()=>{
    const {placements}=plan(withHoles(bajo(),{pieceId:'BM/p1',side:'left',heights:[500,150.5]}));
    expect(placements.filter(p=>p.pieceId==='BM/p1').map(p=>[p.matrix[14],p.heightMm])).toEqual([[252.5,150.5],[602,500]]);
    expect(placements.filter(p=>p.pieceId==='BM/p2').map(p=>[p.matrix[14],p.heightMm])).toEqual([[212,110],[708,606]]);
  });
  it('el lado guardado manda sobre el de la sesión: la hoja y lo dibujado dicen lo mismo al volver a abrir',()=>{
    const f=withHoles(bajo(),{pieceId:'BM/p1',side:'right'});
    expect(planFurniture(f,pieceRows(f),{'BM/p1':'left'}).doors[0].side).toBe('right');
    // A la derecha, la base va en el divisor, que arranca a 118: 102 + 110 − 118 = 94.
    expect(bases(f,'BM/p1')).toEqual(['div left 94 a 37','div left 590 a 37']);
  });
  it('si la puerta cambia y las alturas ya no sirven, vuelven las automáticas y lo dice',()=>{
    for(const heights of [[100,300,616],[100,700]]){
      const d=door(withHoles(bajo(),{pieceId:'BM/p1',side:'left',heights}),'BM/p1');
      expect(d).toMatchObject({custom:false,heights:[110,606]});expect(d.issues[0]).toMatch(/^cambió la puerta/);
    }
  });
  it('avisa si choca con un estante, si no hay lateral a esa altura y si dos quedan encimadas',()=>{
    // El estante e1 va de 440 a 458: 338 a 356 en la puerta.
    expect(door(withHoles(bajo(),{pieceId:'BM/p1',side:'left',heights:[100,345]}),'BM/p1').issues).toEqual(['la bisagra a 345 mm choca con e1']);
    expect(door(withHoles(bajo(),{pieceId:'BM/p1',side:'left',heights:[100,150]}),'BM/p1').issues).toEqual(['hay dos bisagras a menos de 60 mm una de otra']);
    // Alacena: la puerta baja 20 más que el lateral; a 30 la base quedaría fuera.
    expect(door(withHoles(alacena(),{pieceId:'AL/p1',side:'left',heights:[30,618]}),'AL/p1').issues).toContain('a 30 mm no hay lateral donde atornillar la base');
    // Placard: la puerta del medio no llega a ningún divisor.
    expect(door(placard(),'PL/p2').issues).toEqual(['no encontré el lateral donde van las bases']);
  });
  it('puerta metida entre los laterales: la base se corre lo que entra; con un costado doblado va en el de adentro',()=>{
    const inset=furnitureOf('IN','Metida',[board('IN/li','Lateral',[18,560,720],[0,0,0]),board('IN/ld','Lateral',[18,560,720],[582,0,0]),board('IN/p','Puerta',[560,18,716],[20,0,2])]);
    expect(bases(inset,'IN/p')).toEqual(['li right 112 a 55','li right 608 a 55']);
    const double=furnitureOf('DO','Doble',[board('DO/visto','Costado visto',[18,560,720],[0,0,0]),board('DO/li','Lateral',[18,560,720],[18,0,0]),board('DO/ld','Lateral',[18,560,720],[582,0,0]),board('DO/p','Puerta',[596,18,716],[2,-18,2])]);
    expect(bases(double,'DO/p')).toEqual(['li right 112 a 37','li right 608 a 37']);
  });
  it('lo que se puede escribir: hasta un decimal, dentro de la puerta',()=>{
    expect(hingeLimits(716)).toEqual([30,686]);
    expect(['150','150,55','29','687','','a','-5','686'].map(s=>hingeHeightValue(s,716))).toEqual([150,150.6,null,null,null,null,null,686]);
  });
  it('sabe si lo dibujado quedó viejo, también lo colocado antes de esta versión',()=>{
    const auto=door(bajo(),'BM/p1'),own=door(withHoles(bajo(),{pieceId:'BM/p1',side:'left',heights:[500,150]}),'BM/p1'),sides={'BM/p1':'left' as const};
    expect(hingesMoved({sides,heights:{'BM/p1':[150,500]}},own)).toBe(false);
    expect(hingesMoved({sides,heights:{'BM/p1':[110,606]}},own)).toBe(true);
    expect(hingesMoved({sides,heights:{'BM/p1':[150,500,150,500]}},own)).toBe(false);
    // Lo dibujado antes no dice su altura y usaba otra regla.
    expect(hingesMoved({sides},own)).toBe(true);expect(hingesMoved({sides},auto)).toBe(true);expect(hingesMoved({sides,heights:{'BM/p1':[110,606]}},auto)).toBe(false);
    expect(hingesMoved({sides:{}},own)).toBe(false);
  });
});

describe('va con la guía',()=>{
  it('se guarda y se lee por pieza; una puerta borrada se va; sin tocar nada no agrega el campo',()=>{
    const f=bajo(),document={version:1 as const,units:'mm' as const,name:'x',furniture:[{id:'BM',name:'Bajo',kind:'group' as const,transform:place.recto.toArray(),
      children:f.pieces.map(p=>({id:p.id,name:p.name,kind:'component' as const,definition:p.definition,transform:p.transform,mesh:p.mesh,children:[]}))}]};
    expect(editsFor(jobOf(f),{})[0]).not.toHaveProperty('hingeHoles');
    const rows:HingeHoles[]=[{pieceId:'BM/p1',side:'right',heights:[120,300.5]},{pieceId:'BM/p2',side:'left'}],sent=editsFor(jobOf(withHoles(f,...rows)),{})[0];
    expect(sent.hingeHoles).toEqual(rows);
    const guide={version:1,revision:1,selection:['BM'],furniture:[{...sent,hingeHoles:[...rows,{pieceId:'BM/borrada',side:'left'}]}]} as Guide;
    expect(mergeGuide(document,guide).project.furniture[0].hingeHoles).toEqual(rows);
  });
  it('al cambiar una se guardan todas con su lado, y las alturas solo de la cambiada',()=>{
    expect(hingeRows(plan(withHoles(bajo(),{pieceId:'BM/p1',side:'left',heights:[150,500]})).doors)).toEqual([{pieceId:'BM/p1',side:'left',heights:[150,500]},{pieceId:'BM/p2',side:'right'}]);
  });
});

const fonts=execFileSync('git',['ls-files','*DejaVuSans*.ttf'],{encoding:'utf8'}).trim().split('\n'),asset=(name:string)=>new Uint8Array(readFileSync(fonts.find(f=>f.endsWith(`/${name}`))!));
async function printed(...furniture:Furniture[]){
  const {bytes,pages}=await createOfflinePdfPages(jobOf(...furniture),asset('DejaVuSans.ttf'),asset('DejaVuSansMono.ttf')),folder=mkdtempSync(join(tmpdir(),'bisagras-'));
  try{const file=join(folder,'a.pdf');writeFileSync(file,bytes);
    return {pages,text:pages.map((_,i)=>execFileSync('pdftotext',['-raw','-f',String(i+1),'-l',String(i+1),file,'-'],{encoding:'utf8'}).replace(/\s+/g,' '))};
  }finally{rmSync(folder,{recursive:true,force:true});}
}
describe('hoja de agujeros de bisagras',()=>{
  it('sin pedirla la guía imprime lo mismo que antes; con ella, la hoja 1 no cambia',async()=>{
    const [plain,own]=await Promise.all([printed(bajo()),printed(withHoles(bajo(),{pieceId:'BM/p1',side:'left',heights:[150,500]}))]);
    expect(plain.pages.map(p=>p.label)).toEqual(['1']);expect(own.pages.map(p=>p.label)).toEqual(['1a','1b']);
    const body=(s:string)=>s.replace(/Hoja \S+ (de \d+|\(\d+ de \d+\))/g,'').replace(/\s+/g,' ');
    expect(body(own.text[0])).toBe(body(plain.text[0]));
    expect(own.text[1]).toContain('AGUJEROS PARA BISAGRAS');
    // Las dos puertas y los dos laterales, con sus alturas y las distancias al canto.
    for(const part of ['150','500','110','606','152','502','112','608','22','37','BISAGRAS','FRENTE','Bisagras codo 0 a la izquierda','Bisagras codo 0 a la derecha'])expect(own.text[1]).toContain(part);
    expect(own.text[1]).not.toContain('PARA REVISAR');
  });
  it('va después de la de estantes regulables',async()=>{
    const f={...withHoles(bajo(),{pieceId:'BM/p1',side:'left'}),shelfHoles:{stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:[{pieceId:'BM/e1',up:1,down:1}]}};
    const {pages,text}=await printed(f);expect(pages.map(p=>p.label)).toEqual(['1a','1b','1c']);
    expect(text[1]).toContain('ESTANTES REGULABLES');expect(text[2]).toContain('AGUJEROS PARA BISAGRAS');
  });
  it('puertas iguales comparten el dibujo y cada aviso dice cuál es, aunque lleven el mismo código',async()=>{
    const {text,pages}=await printed(withHoles(placard(),{pieceId:'PL/p1',side:'left'}));
    expect(text[1]).toContain('Otra igual');expect(text[1]).toContain('espejada');
    expect(pages[1].notices).toHaveLength(3);expect(new Set(pages[1].notices).size).toBe(3);
    expect(pages[1].notices!.some(n=>/a 635 de la izquierda: no encontré el lateral/.test(n))).toBe(true);
  });
  it('cuatro puertas iguales con el mismo código y dos dibujos: cada una dice dónde va',async()=>{
    const row=(prefix:string,z:number)=>[0,1,2,3].map(i=>board(`CU/${prefix}${i}`,'Puerta',[446,18,716],[2+450*i,-18,z+2]));
    const sides=(z:number)=>[0,450,900,1350,1782].map((x,i)=>board(`CU/s${z}-${i}`,i%4?'Divisor':'Lateral',[18,560,720],[x,0,z]));
    const rows=(prefix:string):HingeHoles[]=>[0,1,2,3].map(i=>({pieceId:`CU/${prefix}${i}`,side:'left',heights:i<2?[110,606]:[150,500]}));
    const one=(await printed(withHoles(furnitureOf('CU','Bajo largo',[...sides(0),...row('p',0)]),...rows('p')))).text.join(' ');
    expect(one).toContain('Otra igual: a 452 de la izquierda');expect(one).toContain('Otra igual: a 1352 de la izquierda');
    expect(one).toContain('A 2 de la izquierda');expect(one).toContain('A 902 de la izquierda');expect(one).not.toContain('de la base');
    // Una arriba de la otra: la distancia a la izquierda sola no alcanza.
    const two=(await printed(withHoles(furnitureOf('CU','Torre',[...sides(0),...sides(720),...row('p',0).slice(0,1),...row('q',720).slice(0,1)]),{pieceId:'CU/p0',side:'left',heights:[150,500]},{pieceId:'CU/q0',side:'left'}))).text.join(' ');
    expect(two).toContain('A 2 de la izquierda y 2 de la base');expect(two).toContain('A 2 de la izquierda y 722 de la base');
  });
  it('muchas puertas apiladas: el lateral va en partes, sin perder ni repetir alturas y sin salirse de la hoja',async()=>{
    const column=(n:number)=>{const h=2400/n;return withHoles(furnitureOf('CO','Columna',[board('CO/li','Lateral',[18,560,2400],[0,0,0]),board('CO/ld','Lateral',[18,560,2400],[582,0,0]),
      ...Array.from({length:n},(_,i)=>board(`CO/p${i}`,'Puerta',[596,18,h-4],[2,-18,i*h+2]))]),{pieceId:'CO/p0',side:'left'});};
    const eight=await printed(column(8));expect(eight.text.join(' ')).not.toContain('parte 1');
    const f=column(16),{text,pages}=await printed(f),all=text.slice(1).join(' ');
    expect(all).toContain('parte 1 de 2');expect(all).toContain('parte 2 de 2');expect(all).not.toContain('de 3');
    // Las 32 alturas, una vez cada una: puertas de 146 cada 150, con bisagras a 43 de cada punta.
    const heights=plan(f).doors.flatMap(d=>d.bases.map(b=>String(b!.height).replace('.',',')));expect(new Set(heights).size).toBe(32);
    const words=all.split(' ');for(const h of heights.filter(h=>Number(h.replace(',','.'))>150))expect(words.filter(w=>w===h),h).toHaveLength(1);
    // Un solo renglón de aviso para todas.
    expect(pages[1].notices!.filter(n=>/más anchas que altas/.test(n))).toHaveLength(1);
  });
  it('una puerta más ancha que alta avisa que puede ser rebatible',async()=>{
    const f=furnitureOf('RE','Alacena',[board('RE/li','Lateral',[18,320,400],[0,0,0]),board('RE/ld','Lateral',[18,320,400],[782,0,0]),board('RE/p','Puerta',[796,18,396],[2,-18,2])]);
    expect((await printed(withHoles(f,{pieceId:'RE/p',side:'left'}))).pages[1].notices!.join(' ')).toMatch(/más ancha que alta\. Si es rebatible/);
  });
  it('alturas escritas en una pieza que ya no lleva bisagras: lo dice en la hoja 1',async()=>{
    const f=furnitureOf('SP','Sin puertas',[board('SP/li','Lateral',[18,560,720],[0,0,0]),board('SP/ld','Lateral',[18,560,720],[582,0,0]),board('SP/p','Tapa',[596,18,716],[2,-18,2])]);
    const {pages}=await printed(withHoles(f,{pieceId:'SP/p',side:'left',heights:[100,600]}));
    expect(pages.map(p=>p.label)).toEqual(['1']);expect(pages[0].notices!.join(' ')).toMatch(/alturas de bisagras escritas/);
  });
});
