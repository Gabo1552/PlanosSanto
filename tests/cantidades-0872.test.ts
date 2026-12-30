import {afterEach,describe,expect,it,vi} from 'vitest';
import {AMOUNT_DEFAULTS,readAmount,savedAmounts,saveAmounts,type Amounts} from '../sketchup_offline/ui/amounts';
import {railFicha,railName} from '../sketchup_offline/ui/bars';
import {computeHardware,type HardwareCatalogItem,type HardwareRoles} from '../sketchup_offline/ui/hardwareModel';
import {shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {furnitureHardware,pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {screwPlan,screwsText} from '../sketchup_offline/ui/screws';
import {board,furnitureOf,place} from './fixtures/armadoFixture';
import type {Furniture} from '../lib/model';

// 0.8.72: cantidades que cambia cada taller y rieles de corredizas en la compra. Muebles SINTÉTICOS.
const item=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});
const placard=(widths:number[],name='Puerta corrediza',transform=place.recto)=>furnitureOf('PL','Placard',[board('PL/li','Lateral',[18,600,2400],[0,0,0]),board('PL/ld','Lateral',[18,600,2400],[2782,0,0]),board('PL/piso','Piso',[2764,600,18],[18,0,0]),
  ...widths.map((w,i)=>board(`PL/p${i}`,name,[w,18,2300],[18+i*880,i%2*25,30]))],transform);
const lines=(f:Furniture,catalog:HardwareCatalogItem[]=[],rails?:number,roles:HardwareRoles={})=>computeHardware({pieces:pieceRows(f)},[f],catalog,roles,{},{},rails);
const buy=(f:Furniture,catalog:HardwareCatalogItem[]=[],amounts:Amounts=AMOUNT_DEFAULTS)=>shoppingList([{id:f.id,name:f.name,lines:lines(f,catalog,amounts.rails).lines,manual:[]}],catalog,amounts).filter(i=>i.bars);
afterEach(()=>{vi.unstubAllGlobals();});

describe('rieles de corredizas',()=>{
  it('uno arriba y otro abajo por hoja, de su ancho, en barras de 3 m',()=>{
    const f=placard([900,900,940]);
    expect(lines(f).lines.filter(l=>l.bar).map(l=>[l.name,l.quantity])).toEqual([['Riel superior de corrediza, tramo de 900 mm',2],['Riel inferior de corrediza, tramo de 900 mm',2],['Riel superior de corrediza, tramo de 940 mm',1],['Riel inferior de corrediza, tramo de 940 mm',1]]);
    expect(buy(f).map(i=>[i.name,i.quantity,i.bars!.cuts,i.pending])).toEqual([['Riel inferior de corrediza',1,[[940,900,900]],['Sin ficha']],['Riel superior de corrediza',1,[[940,900,900]],['Sin ficha']]]);
  });
  it('girado o espejado da lo mismo, y una hoja que abre no lleva rieles',()=>{
    for(const [key,transform] of Object.entries(place))expect([key,lines(placard([900,900],undefined,transform)).lines.filter(l=>l.bar).map(l=>[l.lengthMm,l.quantity])]).toEqual([key,[[900,2],[900,2]]]);
    expect(lines(placard([900],'Puerta')).lines.some(l=>l.bar)).toBe(false);
    expect(lines(placard([900],'Puerta'),[],2,{'PL/p0':'sliding'}).lines.filter(l=>l.bar)).toHaveLength(2);
    expect(lines(placard([900]),[],2,{'PL/p0':'none'}).lines).toEqual([]);
  });
  it('1 es solo el de arriba y 0, ninguno',()=>{
    const f=placard([900,900]);
    expect(lines(f,[],1).lines.filter(l=>l.bar).map(l=>l.bar!.article)).toEqual(['Riel superior de corrediza']);
    expect(lines(f,[],0).lines.map(l=>l.kind)).toEqual(['handle']);expect(lines(f,[],0).notes[0]).toContain('agregá a mano el sistema corredizo');
    expect(furnitureHardware(f,{amounts:{...AMOUNT_DEFAULTS,rails:0}}).map(l=>l.name)).toEqual(['Tirador']);
  });
  it('la ficha de arriba y la de abajo; con una sola para los dos, salen de la misma barra',()=>{
    const f=placard([900,900]),two=[item('s','Riel superior corrediza 3 m'),item('i','Riel inferior corrediza 3 m')];
    expect(buy(f,two).map(i=>[i.sku,i.quantity,i.pending])).toEqual([['I',1,[]],['S',1,[]]]);
    expect(buy(f,[item('r','Riel aluminio corrediza 6 m')]).map(i=>[i.name,i.sku,i.lengthMm,i.quantity,i.bars!.cuts])).toEqual([['Riel aluminio corrediza 6 m','R',6000,1,[[900,900,900,900]]]]);
  });
  it('por el nombre: riel sí; corredera, cortina, LED o soporte, no',()=>{
    for(const name of ['Riel superior','Riel aluminio puerta placard','Carril inferior corrediza','RIELES corrediza 3 m'])expect([name,railName(name)]).toEqual([name,true]);
    for(const name of ['Riel telescópico 450','Riel para cajón','Riel cortina','Riel LED','Soporte riel','Tornillo para riel','Kit riel corredizo','Riel para colgar alacena','Barral'])expect([name,railName(name)]).toEqual([name,false]);
    expect(railFicha('Riel inferior','superior')).toBe(false);expect(railFicha('Riel corrediza','superior')).toBe(true);
  });
});

describe('cantidades del taller',()=>{
  it('lo escrito: enteros, coma en el corte y «3.000»; fuera de rango o con letras, no',()=>{
    expect([readAmount('hinge','2'),readAmount('hinge','0'),readAmount('kerfMm','3,2'),readAmount('kerfMm','3.2'),readAmount('barMm','6000'),readAmount('barMm','3.000')]).toEqual([2,0,3.2,3.2,6000,3000]);
    for(const [field,text] of [['hinge','2,5'],['hinge','21'],['hinge',''],['hinge','-1'],['rails','3'],['barMm','500'],['kerfMm','x'],['kerfMm','11']] as const)expect([field,text,readAmount(field,text)]).toEqual([field,text,undefined]);
  });
  it('se guardan en este equipo; lo roto vuelve al de fábrica',()=>{
    const box=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>box.get(k)??null,setItem:(k:string,v:string)=>void box.set(k,v)});
    expect(savedAmounts()).toEqual(AMOUNT_DEFAULTS);
    saveAmounts({...AMOUNT_DEFAULTS,hinge:2,kerfMm:3.2});expect(savedAmounts()).toEqual({...AMOUNT_DEFAULTS,hinge:2,kerfMm:3.2});
    box.set([...box.keys()][0],JSON.stringify({hinge:-4,runner:'12',barMm:6000,otra:1}));expect(savedAmounts()).toEqual({...AMOUNT_DEFAULTS,barMm:6000});
    box.set([...box.keys()][0],'{');expect(Object.keys(savedAmounts())).toEqual(Object.keys(AMOUNT_DEFAULTS));
  });
  it('si no se puede guardar, lo elegido vale hasta cerrar aunque haya algo guardado de antes',()=>{
    let full=false;const box=new Map<string,string>(),own=(hinge:number)=>({...AMOUNT_DEFAULTS,hinge});
    vi.stubGlobal('localStorage',{getItem:(k:string)=>box.get(k)??null,setItem:(k:string,v:string)=>{if(full)throw Error('QuotaExceededError');box.set(k,v);}});
    saveAmounts(own(2));full=true;saveAmounts(own(8));expect(savedAmounts()).toEqual(own(8));
    full=false;saveAmounts(own(6));expect(savedAmounts()).toEqual(own(6));expect([...box.values()]).toEqual([JSON.stringify(own(6))]);
    vi.stubGlobal('localStorage',undefined);saveAmounts(own(3));expect(savedAmounts()).toEqual(own(3));
    vi.stubGlobal('localStorage',{getItem:(k:string)=>box.get(k)??null,setItem:(k:string,v:string)=>void box.set(k,v)});saveAmounts(own(4));
  });
  it('cambian los tornillos de los herrajes, del frente de cajón y entre módulos; en 0 no se cuentan',()=>{
    const box=furnitureOf('C','Cajonera',[board('C/c0/li','Lateral cajón',[18,450,150],[40,20,40]),board('C/c0/ld','Lateral cajón',[18,450,150],[542,20,40]),board('C/c0/cf','Contrafrente',[484,18,150],[58,20,40]),board('C/c0/ct','Trasera',[484,18,150],[58,452,40]),
      board('C/c0/fr','Frente cajón',[596,18,200],[2,2,15]),board('C/li','Lateral',[18,500,700],[0,20,0]),board('C/ld','Lateral',[18,500,700],[582,20,0])]),own=computeHardware({pieces:pieceRows(box)},[box]).lines;
    const text=(over:Partial<Amounts>)=>screwsText(screwPlan(box,own,{},{...AMOUNT_DEFAULTS,...over})),base=text({});
    expect(base).toContain('4 de 30 mm');expect(base).toContain('12 de 15 mm');
    expect(text({drawerFront:6,runner:8})).toBe(base.replace('4 de 30','6 de 30').replace('12 de 15','8 de 15'));
    expect(text({drawerFront:0,runner:0})).not.toMatch(/de 30|de 15/);
  });
  it('el largo de la barra y el corte: lo que dice la ficha manda sobre el largo',()=>{
    const f=furnitureOf('V','Vestidor',[0,1,2].map(i=>board(`V/b${i}`,'Barral',[1000,25,25],[0,i*100,0])));
    const cuts=(over:Partial<Amounts>,catalog:HardwareCatalogItem[]=[])=>buy(f,catalog,{...AMOUNT_DEFAULTS,...over}).map(i=>[i.lengthMm,i.quantity]);
    expect(cuts({})).toEqual([[3000,2]]);expect(cuts({kerfMm:0})).toEqual([[3000,1]]);expect(cuts({barMm:6000})).toEqual([[6000,1]]);
    expect(cuts({barMm:6000},[item('b','Barral 25 mm x 3 m')])).toEqual([[3000,2]]);
    expect(shoppingCsv(buy(f,[],{...AMOUNT_DEFAULTS,barMm:6000,kerfMm:3}))).toContain('Barra 1: 1000 · 1000 · 1000 (sobran 2991)');
  });
});
