import {describe,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Matrix4} from 'three';
import {piecePlaces,placeReference,rowPlace} from '../lib/placement';
import type {Furniture} from '../lib/model';
import {PLACES_NOTICE,a4ViewScene,composeA4,createOfflinePdfPages,metricFont,type OrderReference} from '../sketchup_offline/ui/pdf';
import {alacena,bajo,board,furnitureOf,jobOf,placard,place,vestidor} from './fixtures/armadoFixture';
import {chest} from './synthetic-furniture';

// 0.8.55 · Altura de estantes y posición de divisores. Muebles SINTÉTICOS con la cuenta hecha a mano; no es SketchUp.
const names=(f:Furniture)=>{
  const {pieces}=piecePlaces(f),out:Record<string,string>={};
  for(const p of f.pieces){const at=pieces.get(p.id);if(at?.shelf||at?.divider)out[p.id.split('/').pop()!]=[at.shelf&&`h${Math.round(at.height!*100)/100}`,at.divider&&`i${Math.round(at.left!*100)/100}`].filter(Boolean).join(' ');}
  return out;
};
// Cuenta a mano sobre las medidas del dibujo (tests/fixtures/armadoFixture.ts).
const PLACARD={piso:'h80',d1:'i600',d2:'i1300',ea0:'h450',ea1:'h850',ea2:'h1250',ea3:'h1650',maletero:'h2000',barral:'h1900',ec0:'h450',ec1:'h1200'};
const BAJO={piso:'h100',tr1:'h802',tr2:'h802',div:'i580',e1:'h440',e2:'h380'};

describe('altura y posición de cada pieza',()=>{
  it.each(Object.keys(place) as (keyof typeof place)[])('placard con zócalo y dos divisores, %s',key=>{
    // Espejado: el lateral izquierdo pasa a ser el otro. A mano: 1900 − 600 − 18 = 1282 y 1900 − 1300 − 18 = 582.
    expect(names(placard(place[key]))).toEqual(/espejado/.test(key)?{...PLACARD,d1:'i1282',d2:'i582'}:PLACARD);
  });
  it.each(Object.keys(place) as (keyof typeof place)[])('bajo con patas y mesada volada, %s',key=>{
    // La mesada vuela 20 de cada lado: se mide desde el lateral, no desde la mesada. Espejado: 1200 − 580 − 18 = 602.
    expect(names(bajo(place[key]))).toEqual(/espejado/.test(key)?{...BAJO,div:'i602'}:BAJO);
  });
  it('alacena con puertas que bajan más que el cuerpo: se mide desde el cuerpo y se dice',()=>{
    const f=alacena();expect(names(f)).toEqual({e1:'h240',e2:'h470'});
    expect(placeReference(piecePlaces(f),{height:true,left:false})).toEqual({height:'de la base del mueble a la cara de abajo de la pieza; las puertas bajan más'});
    expect(placeReference(piecePlaces(bajo()),{height:true,left:false}).height).toContain('con patas o zócalo');
  });
  it('vestidor de 53 piezas: cada estante con su altura y su columna',()=>{
    const f=vestidor(place.girado),{pieces}=piecePlaces(f);expect(f.pieces).toHaveLength(53);
    for(let i=0;i<43;i++){const at=pieces.get(`VE/e${i}`)!;expect(at.height).toBeCloseTo(250+Math.floor(i/6)*280+(i%6)*10,3);expect(at.left).toBeCloseTo(18+(i%6)*450,3);}
    for(let i=1;i<=5;i++)expect(pieces.get(`VE/d${i}`)).toMatchObject({divider:true});
    expect(names(f)).toMatchObject({d1:'i450',d5:'i2250'});
  });
  it('sin valor lo que no se puede medir con seguridad: inclinado, torcido, patas y piezas de un cajón',()=>{
    const tilt=(a:number)=>new Matrix4().makeRotationY(a*Math.PI/180);
    const f=furnitureOf('I','Inclinado',[board('I/li','Lateral',[18,350,1500],[0,0,0]),board('I/ld','Lateral',[18,350,1500],[882,0,0]),board('I/piso','Piso',[864,350,18],[18,0,0]),
      board('I/inclinado','Estante',[800,330,18],[40,10,500],tilt(-15)),board('I/apenas','Estante',[800,330,18],[40,10,900],tilt(-.2)),board('I/diagonal','Divisor',[18,330,400],[400,10,1000],tilt(20)),
      // Girado en planta sigue horizontal: la altura es segura.
      board('I/esquina','Estante',[300,200,18],[200,60,1200],new Matrix4().makeRotationZ(.4)),board('I/fondo','Fondo',[900,3,1500],[0,350,0])]);
    expect(names(f)).toEqual({esquina:'h1200'});
    expect(Object.keys(names(chest()))).toEqual([]);
    expect(piecePlaces(bajo()).pieces.has('BM/pata0')).toBe(false);
  });
  it('sin lateral izquierdo o con el dibujo mirando de atrás no hay posición; la altura sigue',()=>{
    const f=placard(),open=(base:Furniture)=>({...base,pieces:base.pieces.filter(p=>p.id!=='PL/li')});
    // El primer panel quedaría a 600 del borde: no es el lateral izquierdo.
    expect(names(open(f))).toMatchObject({ea0:'h450'});expect(Object.values(names(open(f))).join(' ')).not.toMatch(/i\d/);
    const back:Furniture={...f,presentation:{cameras:{front:{yaw:165,pitch:25},back:{yaw:165,pitch:25}},guide:{mode:'interior',hiddenPieceIds:[],sharedCamera:true,observations:''}}};
    expect(names(back)).toMatchObject({ea0:'h450'});expect(Object.values(names(back)).join(' ')).not.toMatch(/i\d/);
  });
  it('un mueble torcido sin frente marcado no da ninguna medida',()=>{
    expect(names(placard(new Matrix4().makeRotationX(.4)))).toEqual({});
  });
});
describe('texto de la fila',()=>{
  const text=(f:Furniture,...ids:string[])=>rowPlace(piecePlaces(f),[{code:'P01',ids}]);
  it('una lista corta, y la columna solo cuando hace falta para no confundir',()=>{
    const f=placard();
    expect(text(f,'PL/ea0','PL/ea1','PL/ea2','PL/ea3')).toEqual({height:'450, 850, 1250 y 1650',left:undefined,shelfLeft:'18'});
    expect(text(f,'PL/d1','PL/d2')!.left).toBe('600 y 1300');
    expect(text(f,'PL/li','PL/ld')).toBeUndefined();
    expect(text(f,'PL/ea0','PL/ec1')!.height).toBe('450 (a 18 de la izquierda); 1200 (a 1318)');
    expect(text(f,'PL/ea0','PL/ec0')!.height).toBe('450 en cada columna');
  });
  it('dice cuántas midió cuando una de la fila no se puede medir, y separa por código las filas juntadas',()=>{
    const f=placard();
    expect(text(f,'PL/ea0','PL/ea1','PL/fondo')!.height).toBe('450 y 850 (2 de 3)');
    expect(rowPlace(piecePlaces(f),[{code:'P09',ids:['PL/ea0']},{code:'P11',ids:['PL/ea2']}])!.height).toBe('P09 450; P11 1250');
  });
});

const read=(path:string)=>new Uint8Array(readFileSync(new URL(path,import.meta.url)));
const regular=read('../sketchup_offline/assets/DejaVuSans.ttf'),mono=read('../sketchup_offline/assets/DejaVuSansMono.ttf'),fonts={regular:metricFont(regular),mono:metricFont(mono)};
const compose=(f:Furniture,...rest:[Record<string,OrderReference>?])=>composeA4({name:'Obra'},f,fonts,...rest);
async function sheet(f:Furniture,...rest:[Record<string,OrderReference>?]){
  const {bytes,pages}=await createOfflinePdfPages(jobOf(f),regular,mono,undefined,...rest),dir=mkdtempSync(join(tmpdir(),'ps-armado-'));
  try{const path=join(dir,'a.pdf');writeFileSync(path,bytes);
    const text=(n:number)=>execFileSync('pdftotext',['-f',String(n),'-l',String(n),'-raw',path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
    return {pages,labels:pages.map(p=>p.label),text:pages.map((_,i)=>text(i+1))};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
/** Las mismas filas sin ninguna medida de armado: torcido y sin frente marcado (askUp). */
const unmeasured=(make:(m:Matrix4)=>Furniture)=>make(new Matrix4().makeRotationX(.4));
const shelves=(n:number,m=new Matrix4())=>furnitureOf('S','Biblioteca',[board('S/li','Lateral izquierdo',[18,300,2400],[0,0,0]),board('S/ld','Lateral derecho',[18,300,2400],[882,0,0]),board('S/piso','Piso',[864,300,18],[18,0,0]),
  ...Array.from({length:n},(_,i)=>board(`S/e${i}`,`Estante ${i+1}`,[864,200+i,18],[18,0,60+i*70]))],m);

describe('hoja A4: alturas y posiciones',()=>{
  it('una línea bajo el nombre, la referencia escrita y todo en una sola hoja',async()=>{
    const one=await sheet(placard());expect(one.labels).toEqual(['1']);
    expect(one.text[0]).toContain('Altura 450, 850, 1250 y 1650');expect(one.text[0]).toContain('Desde la izquierda 600 y 1300');
    expect(one.text[0]).toContain('Altura: de la base del mueble, con patas o zócalo, a la cara de abajo de la pieza.');
    expect(one.text[0]).toContain('de la cara de afuera del lateral izquierdo a la cara izquierda de la pieza, mirando el frente.');
    const leg=await sheet(bajo(place.girado));expect(leg.labels).toEqual(['1']);for(const text of ['Altura 100','Altura 802','Altura 440','Altura 380','Desde la izquierda 580'])expect(leg.text[0]).toContain(text);
    const wall=await sheet(alacena());expect(wall.labels).toEqual(['1']);expect(wall.text[0]).toContain('Altura 240 y 470');expect(wall.text[0]).toContain('las puertas bajan más.');
  },60000);
  it('las medidas nunca suman una hoja: con el listado justo pasan a las notas, y si tampoco entran se avisa',()=>{
    const seen=new Set<string>();
    for(let n=8;n<=26;n++){
      const with_=compose(shelves(n)),without=compose(unmeasured(m=>shelves(n,m)));
      expect([n,with_.detailMode,with_.detailSheets?.length]).toEqual([n,without.detailMode,without.detailSheets?.length]);
      const notes=/Altura \(de la base/.test(with_.legendLines.join(' ')),rows=with_.pageRows.some(r=>r.place),columns=!!with_.detailSheets&&with_.detailColumns.some(c=>c.key==='height');
      const missing=with_.notices.includes(PLACES_NOTICE);
      expect(notes||rows||columns||missing,`${n}`).toBe(true);
      if(notes)for(let i=0;i<n;i++)expect(with_.legendLines.join(' ')).toMatch(new RegExp(` ${60+i*70}(?!\\d)`));
      seen.add(rows?'filas':notes?'notas':columns?'columna':'aviso');
    }
    expect([...seen]).toEqual(expect.arrayContaining(['filas','notas']));
  },120000);
  it('hoja 2: columnas Altura y Desde la izq.; Corte y Cantos solo con el pedido prendido',async()=>{
    const off=await sheet(vestidor());expect(off.labels).toEqual(['1a','1b','1c']);
    expect(off.text[1]).toContain('Cód. Nombre Largo Ancho Esp. Cant. Altura Desde la izq.');expect(off.text[1]).not.toMatch(/Cant\. Corte|Cantos/);
    expect(off.text[1]).toContain('P12 Estante 2 501 432 18 1 260 468');expect(off.text[1]).toContain('P06 Divisor 1 2364 560 18 1 450');
    const f=vestidor(),order=Object.fromEntries(f.pieces.map(p=>[p.id,{text:'Melamina',board:'Melamina',edgeMap:[1,1,0,2],principal:'A',secondary:'B',base:700,height:300,lot:1} as OrderReference]));
    const on=await sheet(f,order);expect(on.labels).toEqual(['1a','1b','1c']);expect(on.text[1]).toContain('Altura Desde la izq. Corte Cantos');expect(on.text[1]).toContain('P12 Estante 2 501 432 18 1 260 468 700 × 300');
  },60000);
});
describe('hoja A4: códigos en el Interior',()=>{
  const overlap=(a:{x:number;y:number;w:number;h:number},b:{x:number;y:number;w:number;h:number})=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
  it.each([['placard',placard],['bajo',()=>bajo(place.girado)],['alacena',alacena]] as const)('%s: un código por fila visible, fuera del dibujo y sin pisar cotas ni notas; visor y PDF iguales',(_,make)=>{
    const f=make();f.notes=[{id:'n1',pieceId:f.pieces[0].id,anchor:[0,0,50],position:[0,0],text:'Encolar'}];
    const sheet=compose(f),{scene}=sheet.scenes[0],points=scene.faces.flatMap(face=>face.points.split(' ').map(p=>p.split(',').map(Number)));
    const xs=points.map(p=>p[0]),left=Math.min(...xs),right=Math.max(...xs),hidden=new Set(f.pieces.filter(p=>/^Puerta/.test(p.name)).map(p=>p.id));
    expect(sheet.codes).toBe(true);
    expect(scene.labels.map(l=>l.code).sort()).toEqual(sheet.rows.filter(r=>!r.piece.memberIds.every(id=>hidden.has(id))).map(r=>r.piece.code).sort());
    for(const label of scene.labels){
      expect(label.x+label.w<=left||label.x>=right).toBe(true);
      // La línea termina en una pieza de esa misma fila.
      expect(sheet.rows.find(r=>r.piece.code===label.code)!.piece.memberIds).toContain(label.pieceId);
      for(const other of [...scene.labels.filter(o=>o!==label),...scene.dimensions.map(d=>d.label.rect),...scene.notes.map(n=>n.rect)])expect(overlap(label,other)).toBe(false);
    }
    const viewer=a4ViewScene(f,'back',fonts);expect(viewer.codes).toBe(true);
    expect(JSON.stringify([viewer.labels,viewer.dimensions,viewer.notes])).toBe(JSON.stringify([scene.labels,scene.dimensions,scene.notes]));
  });
  it('con muchas piezas quedan apagados; lo que la guía ya eligió se respeta',()=>{
    const f=vestidor();expect(compose(f).codes).toBe(false);expect(compose(f).scenes[0].scene.labels).toEqual([]);expect(a4ViewScene(f,'back',fonts).codes).toBe(false);
    const off={...placard(),presentation:{hideIds:true}};expect(compose(off).codes).toBe(false);expect(compose(off).scenes[0].scene.labels).toEqual([]);
    const on={...placard(),presentation:{hideIds:false}};expect(compose(on).codes).toBe(true);expect(compose(on).scenes[0].scene.labels.length).toBeGreaterThan(5);
  });
  it('los códigos automáticos nunca traban una hoja que sin ellos sale',()=>{
    // El renglón «ID compartido» que agregan los códigos no entra con las observaciones casi al límite.
    let tight=0;
    for(let words=1;words<=60;words++){
      const observations=Array.from({length:words},(_,i)=>`Observación ${i+1}: revisar la unión antes de montar.`).join('\n').slice(0,2000);
      const withCodes=(hideIds?:boolean)=>({...placard(),presentation:{...(hideIds===undefined?{}:{hideIds}),guide:{mode:'interior' as const,hiddenPieceIds:[],sharedCamera:true,observations}}});
      let plain;try{plain=compose(withCodes(true));}catch{break;}
      const auto=compose(withCodes());
      if(!auto.codes){tight++;expect(auto.scenes[0].scene.labels).toEqual([]);expect(auto.legendLines).toEqual(plain.legendLines);}
    }
    expect(tight).toBeGreaterThan(0);
  },60000);
  it('la pieza tapada va con línea de trazos y la hoja lo explica',async()=>{
    const f=placard(),{scene}=compose(f).scenes[0];expect(scene.labels.filter(l=>l.hidden).map(l=>l.code)).toEqual([f.pieces.find(p=>p.id==='PL/barral')!.code]);
    expect((await sheet(f)).text[0]).toContain('TRAZOS: PIEZA TAPADA');
  },60000);
});
describe('hoja A4: cosmético',()=>{
  it('la flecha de una nota sale de su círculo y ningún círculo tapa la punta de otra',()=>{
    const f=placard();f.notes=['PL/ea0','PL/ea1','PL/ea2','PL/ec0'].map((pieceId,i)=>({id:`n${i}`,pieceId,anchor:[10,10,18] as [number,number,number],position:[0,0] as [number,number],text:`Nota ${i}`}));
    const {notes}=compose(f).scenes[0].scene;expect(notes).toHaveLength(4);
    for(const note of notes){
      expect(Math.hypot(note.rect.x+12-note.target.x,note.rect.y+12-note.target.y)-12).toBeGreaterThanOrEqual(12);
      for(const other of notes)expect(Math.hypot(other.rect.x+12-note.target.x,other.rect.y+12-note.target.y)).toBeGreaterThan(12);
    }
  });
});
