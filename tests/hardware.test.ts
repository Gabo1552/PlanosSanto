import {describe,expect,it} from 'vitest';
import {parseObra} from '../lib/obra';
import {buildObra} from '../sketchup_offline/ui/obra';
import {cutlistCsv} from '../sketchup_offline/ui/cutlistModel';
import {data,project} from './fixtures/hardwareFixture';
import {activeCatalog,computeHardware,hardwareRole,hingeCount,matchFicha,runnerLength,slidingDoor,sourceText,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';

// Herrajes calculados por nombre (0.8.36). Muebles SINTÉTICOS en tests/fixtures/hardwareFixture.ts.
const item=(id:string,name:string,extra:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',sku:id.toUpperCase(),...extra});

describe('Herrajes: reglas',()=>{
  it('reconoce puertas y frentes de cajón por el nombre, con obra y módulo delante, sin confundir otras piezas de cajón',()=>{
    for(const name of ['Puerta','AB M01 Puerta','Puertas','Puerta izq'])expect(hardwareRole(name)).toBe('door');
    for(const name of ['Fte','AB M01 Fte','Frente cajón','Frente cajon','Del Caj'])expect(hardwareRole(name)).toBe('drawer');
    for(const name of ['Lateral cajón','Fondo cajón','Lateral','Puertita','Fteado','Frente'])expect(hardwareRole(name)).toBeNull();
  });
  it('0.8.49: reconoce las formas de escribir el frente de cajón, con o sin acento, obra y módulo delante',()=>{
    for(const name of ['Frente de cajón','Frente de cajon','Frentes de cajones','Frentes de cajón','Frente de cajones','Frente del cajón','FRENTE DE CAJÓN','Frente cajón 2','Frente cajón2','Frente-cajón','Frente caj','SP M13 Frente de cajón','VF M1 Frentes de cajones','Frente de cajo\u0301n','AB M01 Fte. cajón'])expect([name,hardwareRole(name)]).toEqual([name,'drawer']);
    for(const name of ['Contrafrente','Contrafrente cajón','Contra frente de cajón','Contra-frente cajón','Trasera cajón','Fondo de cajón','Laterales de cajones','Frente cajonera','Frente','Refuerzo frente de cajón','Falso frente de cajón'])expect([name,hardwareRole(name)]).toEqual([name,null]);
  });
  it('0.8.49: una pieza que solo menciona la puerta no es una puerta; los nombres de puerta del taller siguen',()=>{
    for(const name of ['Puerta izq','Puerta izq.','VF M1 Puerta','Puerta 1','Puerta alacena','Puerta vidrio','HS M2 Puerta lisa','Puertas','Bajo mesada Puerta','Placard fondo M1 Puerta','Puerta con marco','Frente puerta','Puerta corrediza'])expect([name,hardwareRole(name)]).toEqual([name,'door']);
    for(const name of ['Refuerzo puerta','Marco puerta','Tapa puerta','Refuerzo de puerta','Marco de la puerta','Refuerzo superior puerta','VF M1 Refuerzo puerta','Travesaño puertas','Lat puerta','Zócalo puerta','Zo\u0301calo puerta','Riel puerta corrediza','Divisor entre puertas','Lateral sin puerta'])expect([name,hardwareRole(name)]).toEqual([name,null]);
  });
  it('0.8.49: distingue la puerta corrediza por el nombre',()=>{
    for(const name of ['Puerta corrediza','SP M4 Puerta corrediza izq','Puertas corredizas','Puerta corredera','Puerta deslizante'])expect([name,slidingDoor(name)]).toEqual([name,true]);
    for(const name of ['Puerta','Puerta izq','Puerta corrida'])expect([name,slidingDoor(name)]).toEqual([name,false]);
  });
  it('cuenta bisagras por el alto de la puerta según la tabla del taller',()=>{
    expect([400,900,900.4,901,1500,1600,1601,2000,2001,2600].map(hingeCount)).toEqual([2,2,2,3,3,3,4,4,5,5]);
  });
  it('elige el largo de corredera más grande que entra en la profundidad menos 50 mm',()=>{
    expect([563,550,549,500,449,400,350,349].map(runnerLength)).toEqual([500,500,450,450,350,350,300,null]);
  });
});

describe('Herrajes: cálculo sobre el listado',()=>{
  it('puertas: bisagras por alto medido en el mueble y un tirador por puerta; avisa la rebatible',()=>{
    const result=computeHardware({pieces:data().pieces.filter(p=>p.furnitureId==='202')},project());
    expect(result.lines.map(l=>[l.name,l.quantity,l.unit])).toEqual([['Bisagra cazoleta 35 mm',7,'u'],['Tirador',2,'u']]);
    expect(result.lines[0].sources.map(sourceText)).toEqual(['Puerta: 5 c/u','Puerta: 2 c/u']);
    expect(result.notes).toEqual(['Puerta (Placard) es más ancha que alta: si es rebatible, elegí «Arriba» en Bisagras.']);
  });
  it('cajones: un par de correderas por frente según la profundidad y la «Del Caj» no se cuenta si hay «Fte»',()=>{
    const result=computeHardware({pieces:data().pieces.filter(p=>p.furnitureId==='101')},project());
    expect(result.lines.map(l=>[l.name,l.quantity,l.unit,l.lengthMm])).toEqual([['Par de correderas telescópicas 500 mm',2,'par',500],['Tirador',2,'u',null]]);
    expect(result.lines[0].sources.map(sourceText)).toEqual(['AB M01 Fte ×2']);
    expect(result.notes).toEqual([]);
  });
  it('0.8.49: la puerta corrediza lleva tirador y ninguna bisagra, con un aviso por mueble; «Refuerzo puerta» no suma nada',()=>{
    const pieces=data().pieces.filter(p=>p.furnitureId==='202').map(p=>p.id==='202/2'?{...p,name:'Puerta corrediza izq'}:p.id==='202/3'?{...p,name:'Puerta corrediza der'}:{...p,name:'Refuerzo puerta'});
    const result=computeHardware({pieces},project());
    // 0.8.72: los rieles, por barra (los prueba cantidades-0872).
    expect(result.lines.filter(l=>!l.bar).map(l=>[l.name,l.quantity])).toEqual([['Tirador',2]]);
    expect(result.notes).toEqual(['Placard: las corredizas llevan sus rieles en la cuenta; agregá a mano los carros, las guías y los topes.']);
    expect(computeHardware({pieces}).notes).toEqual(['Placard: las puertas corredizas van sin bisagras; agregá a mano el sistema corredizo.']);
    // Elegida como puerta en Piezas sigue siendo corrediza por su nombre.
    expect(computeHardware({pieces},project(),[],{'202/2':'door','202/3':'none'}).lines.filter(l=>!l.bar).map(l=>[l.name,l.quantity])).toEqual([['Tirador',1]]);
  });
  it('0.8.49: «Frentes de cajones» cuenta como «Fte»: la «Del Caj» del mueble no suma aparte',()=>{
    const pieces=data().pieces.filter(p=>p.furnitureId==='101').map(p=>p.id==='101/3'?{...p,name:'Frentes de cajones'}:p);
    expect(computeHardware({pieces},project()).lines.map(l=>[l.name,l.quantity])).toEqual([['Par de correderas telescópicas 500 mm',2],['Tirador',2]]);
  });
  it('sin «Fte», la «Del Caj» es el frente del cajón',()=>{
    const pieces=data().pieces.filter(p=>p.id==='101/5');
    expect(computeHardware({pieces},project()).lines.map(l=>[l.name,l.quantity])).toEqual([['Par de correderas telescópicas 500 mm',1],['Tirador',1]]);
  });
  it('FUN-03: un frente elegido como cajón (por la forma o en Piezas) también deja sin contar la «Del Caj» del mueble',()=>{
    // «Frente» no dice cajón por el nombre: elegido como frente de cajón, el cajón es uno (1 par y 1 tirador, no 2).
    const pieces=[{...data().pieces.find(p=>p.id==='101/3')!,id:'101/3',ids:['101/3'],name:'Frente',quantity:1},data().pieces.find(p=>p.id==='101/5')!];
    const result=computeHardware({pieces},project(),[],{'101/3':'drawer'});
    expect(result.lines.map(l=>[l.name,l.quantity])).toEqual([['Par de correderas telescópicas 500 mm',1],['Tirador',1]]);
    expect(result.lines[0].sources.map(sourceText)).toEqual(['Frente']);
    // La «Del Caj» elegida a mano como cajón sí suma (lo elegido manda), y en otro mueble no influye.
    expect(computeHardware({pieces},project(),[],{'101/3':'drawer','101/5':'drawer'}).lines.map(l=>[l.name,l.quantity])).toEqual([['Par de correderas telescópicas 500 mm',2],['Tirador',2]]);
    const other=[{...pieces[0],furnitureId:'202',furnitureName:'Placard'},pieces[1]];
    expect(computeHardware({pieces:other},[],[],{'101/3':'drawer'}).lines.map(l=>[l.name,l.quantity])).toEqual([['Par de correderas telescópicas (largo a definir)',2],['Tirador',2]]);
  });
  it('FUN-03: una «Del Caj» elegida como cajón no deja sin contar a la otra «Del Caj» del mueble',()=>{
    // Revisión del PR 41: dos «Del Caj» sin frente aparte; elegir una no es un frente externo.
    const inner=data().pieces.find(p=>p.id==='101/5')!;
    const pieces=[{...inner,id:'101/5',ids:['101/5']},{...inner,id:'101/6',ids:['101/6']}];
    const count=(roles:Record<string,'drawer'>)=>computeHardware({pieces},project(),[],roles).lines.map(l=>[l.name,l.quantity]);
    expect(count({})).toEqual(count({'101/5':'drawer'}));
    expect(count({'101/5':'drawer'})[0][1]).toBe(2);
  });
  it('sin los muebles generados: bisagras por el lado más largo y corredera sin largo, con aviso',()=>{
    const result=computeHardware({pieces:data().pieces.filter(p=>['202/3','101/3'].includes(p.id))});
    expect(result.lines.map(l=>[l.name,l.quantity,l.warning])).toEqual([['Bisagra cazoleta 35 mm',2,'Sin ficha en la biblioteca'],['Par de correderas telescópicas (largo a definir)',2,'Sin largo de corredera'],['Tirador',3,'Sin ficha en la biblioteca']]);
    expect(result.notes).toHaveLength(2);
  });
  it('en un mueble sin profundidad para la corredera más corta el par se cuenta igual, sin largo y con el motivo (0.8.53)',()=>{
    const shallow=project().map(f=>f.id!=='101'?f:{...f,pieces:f.pieces.filter(p=>p.id==='101/3')});
    const result=computeHardware({pieces:data().pieces.filter(p=>p.id==='101/3')},shallow);
    expect(result.lines.map(l=>[l.name,l.quantity,l.lengthMm,l.warning])).toEqual([['Par de correderas telescópicas (largo a definir: no entra la de 300 mm)',2,null,'Sin largo de corredera'],['Tirador',2,null,'Sin ficha en la biblioteca']]);
    expect(result.notes).toEqual(['M01 Bajo mesada: 18 mm de profundidad no alcanzan para una corredera de 300 mm.']);
  });
});

describe('Herrajes: fichas de la biblioteca',()=>{
  const catalog=[item('bis','Bisagra cazoleta codo 0'),item('c450','Corredera telescópica 450'),item('c500','Corredera telescópica',{lengthMm:500}),
    item('t1','Tirador barral 128'),item('t2','Manija aluminio',{favorite:true}),item('mel','Melamina bisagra',{kind:'sheet'})];
  it('empareja por palabra y largo; con varias usa la favorita; ignora fichas que no son herraje',()=>{
    expect(matchFicha(catalog,'hinge',null)).toEqual({ficha:{id:'bis',name:'Bisagra cazoleta codo 0',sku:'BIS'},warning:null});
    expect(matchFicha(catalog,'runner',450).ficha?.id).toBe('c450');
    expect(matchFicha(catalog,'runner',500).ficha?.id).toBe('c500');
    expect(matchFicha(catalog,'runner',350)).toEqual({ficha:null,warning:'Sin ficha en la biblioteca'});
    expect(matchFicha(catalog,'handle',null).ficha?.id).toBe('t2');
    expect(matchFicha(catalog.map(i=>({...i,favorite:false})),'handle',null)).toEqual({ficha:null,warning:'2 fichas posibles: marcá una como favorita'});
  });
  it('una ficha archivada no nombra herrajes ni crea ambigüedad con la activa',()=>{
    const withArchived=[...catalog,item('bis-vieja','Bisagra cazoleta vieja')];
    expect(matchFicha(withArchived,'hinge',null).ficha).toBeNull();
    expect(matchFicha(activeCatalog(withArchived,['bis-vieja']),'hinge',null).ficha?.id).toBe('bis');
    expect(activeCatalog(withArchived).length).toBe(withArchived.length);
  });
  it('el CSV suma una fila por herraje de cada pieza, con la ficha, su SKU, la unidad y el aviso (SAL-04)',()=>{
    const {lines}=computeHardware(data(),project(),catalog);
    const rows=cutlistCsv([],[],lines).trim().split('\r\n').slice(1);
    // Material y Designación con el nombre de la ficha; la corredera va por par; ID mueble como en el paquete de obra.
    expect(rows).toEqual([
      'Herraje;Bisagra cazoleta codo 0;;A;Bisagra cazoleta codo 0 – Puerta;Placard;;5;;;;No;;202;BIS;u;;;;;',
      'Herraje;Bisagra cazoleta codo 0;;B;Bisagra cazoleta codo 0 – Puerta;Placard;;2;;;;No;;202;BIS;u;;;;;',
      'Herraje;Corredera telescópica;;A;Corredera telescópica – AB M01 Fte;M01 Bajo mesada;M01·C, D;2;500;;;No;;101;C500;par;;;;;',
      'Herraje;Manija aluminio;;A;Manija aluminio – AB M01 Fte;M01 Bajo mesada;M01·C, D;2;;;;No;;101;T2;u;;;;;',
      'Herraje;Manija aluminio;;B;Manija aluminio – Puerta;Placard;;1;;;;No;;202;T2;u;;;;;',
      'Herraje;Manija aluminio;;C;Manija aluminio – Puerta;Placard;;1;;;;No;;202;T2;u;;;;;']);
    // Sin ficha: el nombre genérico en las dos columnas, sin SKU y con el aviso.
    const generic=cutlistCsv([],[],computeHardware(data(),project(),[]).lines).trim().split('\r\n').slice(1).map(line=>line.split(';'));
    expect(generic.find(row=>row[4].startsWith('Par de correderas'))?.slice(0,16)).toEqual(['Herraje','Par de correderas telescópicas 500 mm','','A','Par de correderas telescópicas 500 mm – AB M01 Fte','M01 Bajo mesada','M01·C, D','2','500','','','No','Sin ficha en la biblioteca','101','','par']);
  });
  it('el paquete de obra lleva los herrajes de cada mueble con las piezas que los llevan',()=>{
    const obra=buildObra({version:'0.8.36',exportedAt:'2026-11-25T12:00:00.000Z',data:data(),furniture:project(),catalog});
    expect(obra.muebles[0].herrajes).toEqual([
      {nombre:'Corredera telescópica',sku:'C500',cantidad:2,unidad:'par',largo:500,piezas:['101/3','101/4']},
      {nombre:'Manija aluminio',sku:'T2',cantidad:2,unidad:'u',largo:null,piezas:['101/3','101/4']}]);
    expect(obra.muebles[1].herrajes?.map(h=>[h.nombre,h.cantidad])).toEqual([['Bisagra cazoleta codo 0',7],['Manija aluminio',2]]);
    const foreign=structuredClone(obra);foreign.muebles[0].herrajes![0].piezas=['202/2'];
    expect(()=>parseObra(foreign)).toThrow(/ajena/);
    const old=structuredClone(obra);for(const m of old.muebles)delete m.herrajes;
    expect(()=>parseObra(old)).not.toThrow();
  });
});

describe('Herrajes: lado de las bisagras elegido en la sesión',()=>{
  it('se olvida al analizar otro modelo y se conserva en el mismo (revisión del PR 41)',async()=>{
    (globalThis as {window?:unknown}).window??={}; // bridge.ts se registra en window al importarse
    const {scopeSessionSides,resetSessionSides,rememberSessionSide,sessionSidesSnapshot}=await import('../sketchup_offline/ui/hardwareState');
    resetSessionSides();
    scopeSessionSides('modelo-a');rememberSessionSide('101/3','right');
    scopeSessionSides(undefined);scopeSessionSides('modelo-a');
    expect(sessionSidesSnapshot()).toEqual({'101/3':'right'});
    scopeSessionSides('modelo-b');
    expect(sessionSidesSnapshot()).toEqual({});
    resetSessionSides();
  });
});
