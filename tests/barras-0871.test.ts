import {describe,expect,it} from 'vitest';
import {Matrix4} from 'three';
import type {Furniture,RawNode} from '../lib/model';
import {furnitureHardware,pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {barFicha,barLength,barName,barOf,barText,cutBars,legFicha,legOf} from '../sketchup_offline/ui/bars';
import {computeHardware,type HardwareCatalogItem,type HardwareRoles} from '../sketchup_offline/ui/hardwareModel';
import {cutlistCsv} from '../sketchup_offline/ui/cutlistModel';
import {shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {bajo,board,furnitureOf,placard,place} from './fixtures/armadoFixture';

// 0.8.71 · Barras de 3 m y patas dibujadas. Muebles SINTÉTICOS; no es SketchUp.
const lines=(f:Furniture,catalog:HardwareCatalogItem[]=[],roles:HardwareRoles={})=>computeHardware({pieces:pieceRows(f)},[f],catalog,roles).lines.filter(l=>l.kind==='bar'||l.kind==='leg');
const named=(f:Furniture,catalog?:HardwareCatalogItem[],roles?:HardwareRoles)=>lines(f,catalog,roles).map(l=>[l.name,l.quantity]);
const card=(f:Furniture,catalog:HardwareCatalogItem[]=[])=>({id:f.id,name:f.name,lines:lines(f,catalog),manual:[]});
const barral=(id:string,name:string,...runs:number[])=>furnitureOf(id,name,runs.map((mm,i)=>board(`${id}/b${i}`,'Barral',[mm,25,25],[0,i*100,0]) as RawNode));
const item=(id:string,name:string,more:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',...more});

describe('qué va por barra',()=>{
  it('el nombre dice qué es; una parte del mueble o un accesorio que lo menciona, no',()=>{
    expect(['Barral','Barral cromado','Bajo mesada M1 Barral 2','Barrales','Perfil J','Perfil en L','Perfil gola','Gola de aluminio','Perfil aluminio','Perfil LED'].map(barName)).toEqual(['Barral','Barral','Barral','Barral','Perfil J','Perfil L','Perfil gola','Perfil gola','Perfil','Perfil LED']);
    for(const name of ['Soporte barral','Lateral con gola','Estante barral','Puerta perfil aluminio','Tornillo para perfil','Tapita perfil','Vidrio','Perfilado','Golazo'])expect(barName(name),name).toBeNull();
  });
  it('lo que va antes del código del módulo es el mueble, no la pieza',()=>{
    expect(barOf('Vestidor con barral M01 Lateral',[2000,100,18])).toBeNull();expect(barOf('ABC Cocina Gola M02 Fondo',[1800,100,3])).toBeNull();
    expect(legOf('Mueble con patas regulables M1 Piso',[900,500,18])).toBeNull();
    expect(barOf('ABC Cocina Gola M02 Barral',[682,25,25],true)?.article).toBe('Barral Ø25 mm');expect(barName('Barral M1 izq 2')).toBe('Barral');
  });
  it('una parte del mueble abreviada o un tablero ancho no son una barra',()=>{
    for(const name of ['Lat. perfil','Trav perfil','Contrafrente perfil','Roseta barral'])expect(barOf(name,[720,100,18]),name).toBeNull();
    expect(barOf('Perfil',[900,150,18])).toBeNull();
  });
  it('una gola de melamina de 18 sale de la placa; de aluminio, de la barra',()=>{
    expect(barOf('Gola',[900,70,18])).toBeNull();
    expect(barOf('Gola aluminio',[900,70,18])).toMatchObject({article:'Perfil gola 70 × 18 mm'});
    expect(barOf('Gola',[900,58,26])).toMatchObject({article:'Perfil gola 58 × 26 mm',lengthMm:900});
    expect(barOf('Perfil',[60,40,2])).toBeNull();
    expect(barOf('Barral',[682,25,25],true)).toEqual({article:'Barral Ø25 mm',section:[25,25],lengthMm:682});
  });
  it('la ficha es del mismo tipo y sección, y dice cuánto mide la barra',()=>{
    expect(barFicha('Barral oval 30 x 15','Barral',[30,15])).toBe(true);expect(barFicha('Barral oval 30 x 15','Barral',[25,25])).toBe(false);
    expect(['Barral 19 mm','Barral 25','Barral de 3 m','Barral 30 cm'].map(n=>barFicha(n,'Barral',[25,25]))).toEqual([false,true,true,true]);
    expect(barFicha('Barral Ø25 cromado','Barral',[25,25])).toBe(true);expect(barFicha('Soporte barral 25','Barral',[25,25])).toBe(false);
    expect(barFicha('Perfil J aluminio','Perfil L',[30,20])).toBe(false);expect(barFicha('Perfil aluminio','Perfil L',[30,20])).toBe(true);
    expect([null,{name:'Barral 6 m'},{name:'Barral 2,5 mts'},{name:'Barral',lengthMm:4000},{name:'Barral 25 mm'},{name:'Barral',lengthMm:25}].map(f=>barLength(f))).toEqual([3000,6000,2500,4000,3000,3000]);
  });
});

describe('reparto en barras',()=>{
  it('cuenta el corte: tres de 1000 no entran en una de 3000, tres de 996 sí',()=>{
    expect(cutBars([1000,1000,1000]).bars).toHaveLength(2);expect(cutBars([996,996,996]).bars).toEqual([[996,996,996]]);
    expect(cutBars([3000]).bars).toEqual([[3000]]);expect(cutBars([]).bars).toEqual([]);
  });
  it('busca la menor cantidad, no la primera que sale',()=>{
    // De mayor a menor en el primer lugar da 3; en 2 entra justo.
    const {bars}=cutBars([1400,1200,1000,900,800,650].map(v=>v-4));
    expect(bars).toHaveLength(2);expect(bars.flat().sort((a,b)=>a-b)).toEqual([646,796,896,996,1196,1396]);
  });
  it('uno más largo que la barra va empalmado, sin perder medida',()=>{
    const {bars,joined}=cutBars([3500,2400]);
    expect(joined).toEqual([3500]);expect(bars).toEqual([[3000],[2400,500]]);expect(barText([2400,500],3000)).toBe('2400 · 500 (sobran 92)');
  });
  it('nunca pasa el largo ni pierde un tramo, y con muchos termina enseguida',()=>{
    let seed=7;const next=()=>(seed=seed*16807%2147483647)/2147483647;
    const start=Date.now();
    for(let run=0;run<60;run++){
      const lengths=Array.from({length:1+Math.floor(next()*60)},()=>100+Math.round(next()*2800)),{bars}=cutBars(lengths);
      expect(bars.flat().sort((a,b)=>a-b)).toEqual([...lengths].sort((a,b)=>a-b));
      for(const bar of bars)expect(bar.reduce((sum,l)=>sum+l,0)+4*(bar.length-1)).toBeLessThanOrEqual(3000.5);
    }
    expect(Date.now()-start).toBeLessThan(5000);
  });
});

describe('patas',()=>{
  it('por el nombre y la forma: una pata que es un tablero o un poste no se compra',()=>{
    expect(legOf('Pata',[100,50,50])).toEqual({article:'Pata 100 mm',heightMm:100});expect(legOf('Pata regulable plástica',[100,80,80])?.article).toBe('Pata regulable 100 mm');
    expect(legOf('Pata',[80,80,30])?.article).toBe('Pata 30 mm');
    expect(legOf('Pata izquierda',[500,450,25])).toBeNull();expect(legOf('Pata',[150,70,18])).toBeNull();expect(legOf('Pata',[720,60,60])).toBeNull();
    for(const name of ['Soporte pata','Base patas regulables','Tornillo pata'])expect(legOf(name,[100,50,50]),name).toBeNull();
  });
  it('la ficha tiene que ser de ese alto, si lo dice',()=>{
    expect(['Pata regulable','Pata regulable 100-150','Pata 100 mm','Pata 150 mm','Pata 15 cm','Pata 10 cm','Zócalo para pata'].map(n=>legFicha(n,100))).toEqual([true,true,true,false,false,true,false]);
  });
  it('se cuentan por mueble y se suman en la compra; «no lleva herrajes» las saca',()=>{
    const f=bajo(),catalog=[item('p','Pata regulable 100-150',{sku:'PT'})];
    expect(named(f)).toEqual([['Pata 100 mm',4]]);expect(named(f,[],{'BM/pata0':'none'})).toEqual([['Pata 100 mm',3]]);
    expect(shoppingList([card(f,catalog)],catalog)).toMatchObject([{name:'Pata regulable 100-150',quantity:4,sku:'PT',unit:'u',pending:[]}]);
  });
  it('dos patas iguales pintadas con fichas distintas son dos artículos, y dos barrales también',()=>{
    const catalog=[item('pl','Pata plástica',{sku:'PL'}),item('me','Pata metálica',{sku:'ME'}),item('b1','Barral cromado',{sku:'B1'}),item('b2','Barral negro',{sku:'B2'})];
    const f=furnitureOf('M','Mueble',[...[0,1,2].map(i=>board(`M/p${i}`,'Pata',[50,50,100],[i*100,0,0])),...[0,1].map(i=>board(`M/b${i}`,'Barral',[900,25,25],[0,300+i*100,0]))]);
    const paint:Record<string,string>={'M/p0':'pl','M/p1':'me','M/p2':'me','M/b0':'b1','M/b1':'b2'};
    const rows=pieceRows(f).map(row=>({...row,material:{source:'catalog' as const,name:'Herraje',catalogId:paint[row.id]}}));
    const items=shoppingList([{id:'M',name:'Mueble',lines:computeHardware({pieces:rows},[f],catalog).lines,manual:[]}],catalog);
    expect(items.map(i=>[i.sku,i.quantity]).sort()).toEqual([['B1',1],['B2',1],['ME',2],['PL',1]]);
  });
});

describe('compra por barra',()=>{
  it.each(Object.keys(place) as (keyof typeof place)[])('el barral del placard %s',key=>expect(named(placard(place[key]))).toEqual([['Barral 25 × 25 mm, tramo de 682 mm',1]]));
  it('junta los tramos de toda la obra y dice qué sale de cada barra',()=>{
    const cards=[card(barral('A','Placard',1400,900)),card(barral('B','Vestidor',1500,1400,600))],[row,...rest]=shoppingList(cards);
    expect(rest).toEqual([]);expect(row).toMatchObject({name:'Barral 25 × 25 mm',quantity:2,unit:'u',lengthMm:3000,pending:['Sin ficha'],furniture:[{name:'Placard',quantity:2},{name:'Vestidor',quantity:3}]});
    expect(row.bars!.cuts.flat().sort((a,b)=>a-b)).toEqual([600,900,1400,1400,1500]);
    const [header,line]=shoppingCsv([row]).split('\r\n');
    expect(header).toMatch(/;A definir;Cortes$/);expect(line).toContain('Placard (2 tramos) / Vestidor (3 tramos);Sin ficha;Barra 1: ');
  });
  it('la ficha da el nombre, el SKU y el largo de la barra; el tramo se ve en la hoja del mueble',()=>{
    const catalog=[item('b','Barral 25 cromado 6 m',{sku:'BR'})],f=barral('A','Placard',1400,900,1500,1400);
    expect(shoppingList([card(f,catalog)],catalog)).toMatchObject([{name:'Barral 25 cromado 6 m',sku:'BR',quantity:1,lengthMm:6000,pending:[]}]);
    expect(furnitureHardware(f,{catalog}).map(l=>[l.name,l.quantity])).toEqual([['Barral 25 cromado 6 m, tramo de 900 mm',1],['Barral 25 cromado 6 m, tramo de 1400 mm',2],['Barral 25 cromado 6 m, tramo de 1500 mm',1]]);
  });
  it('una ficha que no dice la sección no junta dos perfiles distintos en la misma barra',()=>{
    const catalog=[item('p','Perfil aluminio',{sku:'PA'})],f=furnitureOf('M','Mueble',[board('M/a','Perfil J',[900,40,20],[0,0,0]),board('M/b','Perfil LED',[900,17,8],[0,100,0])]);
    // 0.9.3: el perfil LED suma además su tira y su fuente (led-093.test.ts).
    expect(shoppingList([card(f,catalog)],catalog).filter(i=>i.name.startsWith('Perfil')).map(i=>[i.name,i.quantity,i.sku])).toEqual([['Perfil aluminio (Perfil J 40 × 20 mm)',1,'PA'],['Perfil aluminio (Perfil LED 17 × 8 mm)',1,'PA']]);
    expect(shoppingList([card(barral('A','Placard',900,900),catalog)],catalog)).toHaveLength(1);
  });
  it('el CSV de Piezas no pone el SKU de la barra entera en cada tramo',()=>{
    const catalog=[item('b','Barral 25',{sku:'BAR-3M'})],csv=cutlistCsv([],[],lines(barral('A','Placard',682,682),catalog));
    expect(csv).toContain('Barral 25, tramo de 682 mm');expect(csv).not.toContain('BAR-3M');
  });
  it('un tramo más largo que la barra se avisa; otra sección es otro artículo',()=>{
    expect(shoppingList([card(barral('A','Placard',3500))])[0]).toMatchObject({quantity:2,pending:['Sin ficha','Un tramo de más de 3000 mm: va empalmado']});
    const mixed=furnitureOf('M','Mueble',[board('M/a','Perfil J',[900,30,20],[0,0,0]),board('M/b','Perfil J',[900,40,20],[0,100,0],new Matrix4())]);
    expect(shoppingList([card(mixed)]).map(i=>i.name)).toEqual(['Perfil J 30 × 20 mm','Perfil J 40 × 20 mm']);
  });
});
