import {afterEach,describe,expect,it,vi} from 'vitest';
import {Matrix4} from 'three';
import {MEASURE_DEFAULTS,acceptedId,measureIssues,readLimit,saveAccepted,saveLimits,savedAccepted,savedLimits,writeLimit,type MeasureField,type MeasureLimits} from '../sketchup_offline/ui/measureRules';
import {alacena,bajo,board,furnitureOf,placard,place,vestidor} from './fixtures/armadoFixture';
import type {RawNode} from '../lib/model';

// 0.8.68 «Medidas del taller». Muebles SINTÉTICOS: X ancho, Y profundidad con el frente en −Y, Z arriba.
const only=(field:MeasureField,value=MEASURE_DEFAULTS[field]):MeasureLimits=>({span:null,bay:null,module:null,door:null,gap:null,thicknesses:null,[field]:value});
/** Un cuerpo de `wide` × 580 × `tall` con laterales de 18, piso, techo y fondo, en `x`. */
const body=(wide:number,tall=720,x=0,id='M'):RawNode[]=>[board(`${id}/li`,'Lateral',[18,562,tall],[x,0,0]),board(`${id}/ld`,'Lateral',[18,562,tall],[x+wide-18,0,0]),
  board(`${id}/p`,'Piso',[wide-36,562,18],[x+18,0,0]),board(`${id}/t`,'Techo',[wide-36,562,18],[x+18,0,tall-18]),board(`${id}/f`,'Fondo',[wide-6,5.5,tall-6],[x+3,562,3])];
const shelf=(id:string,wide:number,z:number,x=18,thick=18)=>board(`M/${id}`,'Estante',[wide,540,thick],[x,10,z]);
const door=(id:string,wide:number,x:number,name='Puerta',y=-18,tall=714)=>board(`M/${id}`,name,[wide,18,tall],[x,y,3]);
const of=(children:RawNode[],limits:MeasureLimits=MEASURE_DEFAULTS,transform=place.recto)=>measureIssues(furnitureOf('M','Mueble M1',children,transform),limits).map(i=>`${i.rule} ${i.ids.map(id=>id.split('/').pop()).join('+')}: ${i.text}`);

describe('Medidas del taller',()=>{
  it('un mueble dentro de los límites no avisa nada',()=>{
    expect(of([...body(600),shelf('e',564,350),door('a',297,0),door('b',297,300)])).toEqual([]);
    expect(of([...body(800),shelf('e',764,350)])).toEqual([]);
  });
  it('luz de estante: entre apoyos, junta los iguales y respeta el límite justo',()=>{
    expect(of([...body(900),shelf('e1',864,250),shelf('e2',864,450)])).toEqual(['span e1+e2: 864 de luz sin apoyo; hasta 800']);
    expect(of([...body(836),shelf('e',800,350)])).toEqual([]);
    // Con un divisor que llega hasta el estante, la luz es la del hueco más grande.
    const held=board('M/d','Divisor',[18,562,332],[441,0,18]);
    expect(of([...body(900),held,shelf('e',864,350)],only('span'))).toEqual([]);
    // Un divisor que solo está arriba no lo sostiene.
    expect(of([...body(900),board('M/d','Divisor',[18,562,334],[441,0,368]),shelf('e',864,350)],only('span'))).toHaveLength(1);
  });
  it('un estante reforzado o de 36 no se controla',()=>{
    expect(of([...body(900),shelf('e',864,350,18,36)],only('span'))).toEqual([]);
    expect(of([...body(900),shelf('e',864,350),shelf('g',864,368)],only('span'))).toEqual([]);
    expect(of([...body(900),shelf('e',864,350),board('M/r','Listón',[864,18,80],[18,10,270])],only('span'))).toEqual([]);
    // Un listón corto no alcanza.
    expect(of([...body(900),shelf('e',864,350),board('M/r','Listón',[300,18,80],[18,10,270])],only('span'))).toHaveLength(1);
  });
  it('ancho: sin división, total y módulos pegados en un mismo grupo',()=>{
    expect(of(body(900))).toEqual([]);
    expect(of(body(1000))).toEqual(['bay li+ld: 1000 de ancho sin división; hasta 900']);
    expect(of([...body(1100),board('M/d','Divisor',[18,562,684],[541,0,18])])).toEqual([]);
    expect(of([...body(1200),board('M/d','Divisor',[18,562,684],[250,0,18])])).toEqual(['bay d+ld: 950 de ancho sin división; hasta 900']);
    // Más ancho que el máximo: un solo aviso, no dos por lo mismo.
    expect(of(body(1400))).toEqual(['module li+ld: el módulo mide 1400 de ancho; hasta 1200, partilo en módulos']);
    // Dos módulos de 800 con sus laterales pegados no son uno de 1600.
    expect(of([...body(800),...body(800,720,800,'N').map(n=>({...n,id:n.id.replace('N/','M/n')}))])).toEqual([]);
    // Un divisor bajo no divide.
    expect(of([...body(1000),board('M/d','Divisor',[18,562,200],[491,0,18])],only('bay'))).toHaveLength(1);
  });
  it('ancho: cada módulo por su piso, sin mezclar vecinos, apilados ni huecos',()=>{
    const at=(wide:number,tall:number,x:number,id:string,z=0)=>body(wide,tall,x,id).map(n=>({...n,id:`M/${n.id.replace('/','')}`,transform:n.transform.map((v,i)=>i===14?v+z:v)}));
    const divider=(id:string,x:number,tall=684,z=18)=>board(`M/${id}`,'Divisor',[18,562,tall],[x,0,z]),widths={...MEASURE_DEFAULTS,span:null};
    // Una torre pegada a un bajo de 1800 no lo tapa, y dos costados altos no juntan tres módulos.
    expect(of([...at(600,2100,1800,'T'),...at(1800,720,0,'B'),divider('d1',591),divider('d2',1191)],widths)).toEqual(['module Bli+Bld: el módulo mide 1800 de ancho; hasta 1200, partilo en módulos']);
    expect(of([...[0,1,2].flatMap(i=>at(600,720,18+i*600,`N${i}`)),board('M/c1','Costado',[18,580,2100],[0,0,0]),board('M/c2','Costado',[18,580,2100],[1818,0,0])],widths)).toEqual([]);
    // La división de la baulera no divide el cuerpo de abajo.
    expect(of([...at(1000,1200,0,'A'),...at(1000,700,0,'S',1200),divider('d',491,664,1218)],widths)).toEqual(['bay Ali+Ald: 1000 de ancho sin división; hasta 900']);
    // El hueco de la cocina y el de las piernas tienen tapa pero no piso.
    expect(of([...at(600,720,0,'I'),...at(600,720,1200,'D')],widths)).toEqual([]);
    expect(of([...at(400,720,0,'I'),...at(400,720,1400,'D'),board('M/tapa','Tapa',[1800,600,18],[0,-20,720])],widths)).toEqual([]);
    // Un divisor en dos tramos, cortado por un estante corrido.
    expect(of([...body(1000),shelf('e',964,351),divider('d1',491,333,18),divider('d2',491,333,369)],only('bay'))).toEqual([]);
  });
  it('ancho: con base y tapa pasantes, y pisos cortados por un divisor entero',()=>{
    const through=(wide:number,x:number,id:string)=>[board(`M/${id}b`,'Base',[wide,580,18],[x,0,0]),board(`M/${id}t`,'Tapa',[wide,580,18],[x,0,702]),board(`M/${id}l`,'Lateral',[18,562,684],[x,0,18]),board(`M/${id}r`,'Lateral',[18,562,684],[x+wide-18,0,18])];
    expect(of([...through(800,0,'a'),...through(800,800,'b')],only('module'))).toEqual([]);
    expect(of(through(1000,0,'a'),only('bay'))).toEqual(['bay al+ar: 1000 de ancho sin división; hasta 900']);
    expect(of([0,700,1400].map(x=>board(`M/l${x}`,'Lateral',[18,562,720],[x,0,0])).concat([0,700].map(x=>board(`M/p${x}`,'Piso',[682,562,18],[x+18,0,80]))))).toEqual(['module l0+l1400: el módulo mide 1418 de ancho; hasta 1200, partilo en módulos']);
  });
  it('espesores: avisa 25 y 30, y no fondos, vidrios, mesadas ni perfiles',()=>{
    expect(of([...body(600),shelf('a',564,200,18,25),shelf('b',564,300,18,25),shelf('c',564,450,18,30)],only('thicknesses')))
      .toEqual(['thicknesses c: 30 mm de espesor; se usa 18 o 36','thicknesses a+b: 25 mm de espesor; se usa 18 o 36']);
    expect(of([...body(600),board('M/v','Estante vidrio',[564,500,8],[18,0,300]),board('M/m','Mesada',[600,600,30],[0,-20,720]),board('M/k','Fondo cajón',[500,500,9],[50,20,100]),board('M/g','Perfil gola',[564,25,12],[18,0,650])],only('thicknesses'))).toEqual([]);
    expect(of([...body(600)],only('thicknesses',[15]))).toHaveLength(1);
  });
  it('puerta ancha: no cuenta las corredizas ni las que abren hacia arriba',()=>{
    expect(of([...body(828),door('a',825,1)])).toEqual(['door a: 825 de ancho de hoja; hasta 600. Van 2 de 411']);
    expect(of([...body(828),door('a',600,1)],only('door'))).toEqual([]);
    expect(of([...body(900),door('a',894,3,'Puerta basculante')],only('door'))).toEqual([]);
    expect(of([...body(828),door('a',825,1,'Puerta corrediza')])).toEqual([]);
    expect(of([...body(1200),door('a',620,0),door('b',620,580,'Puerta',-40)],only('door'))).toEqual([]);
    expect(of([...body(900,400),door('a',894,3,'Puerta',-18,394)],only('door'))).toEqual([]);
  });
  it('luz entre frentes: de costado y en columna, juntando las iguales',()=>{
    const fronts=(gap:number)=>[0,1,2].map(i=>door(`p${i}`,250,i*(250+gap)));
    expect(of([...body(800),...fronts(3)])).toEqual([]);expect(of([...body(800),...fronts(3.4)])).toEqual([]);
    expect(of([...body(800),...fronts(2)])).toEqual(['gap p0+p1+p2: 2 mm de luz en 2 encuentros; van 3']);
    expect(of([...body(800),...fronts(0)])).toEqual(['gap p0+p1+p2: pegados, sin luz en 2 encuentros; van 3']);
    expect(of([...body(800),...fronts(-1.5)])).toEqual(['gap p0+p1+p2: se pisan 1,5 mm en 2 encuentros; van 3']);
    // Con una gola de 25 en el medio no son vecinos.
    expect(of([...body(800),...fronts(25)])).toEqual([]);
    const drawer=(id:string,z:number)=>board(`M/${id}`,'Frente cajón',[597,18,200],[1,-18,z]);
    expect(of([...body(600),drawer('c1',3),drawer('c2',206),drawer('c3',411)])).toEqual(['gap c2+c3: 5 mm de luz; van 3']);
  });
  it('una puerta de marco y panel es una sola',()=>{
    const frame=[board('M/l1','Puerta larguero izq',[60,18,700],[0,-18,0]),board('M/l2','Puerta larguero der',[60,18,700],[340,-18,0]),board('M/t1','Puerta travesaño',[280,18,60],[60,-18,0]),board('M/t2','Puerta travesaño',[280,18,60],[60,-18,640]),board('M/v','Puerta panel',[280,6,580],[60,-12,60])];
    expect(of([...body(400,700),...frame])).toEqual([]);
    expect(of([...body(400,700),...frame.map(n=>({...n,name:n.name.replace('Puerta','Frente cajón')}))])).toEqual([]);
  });
  it('gira, corre y espeja sin cambiar el resultado',()=>{
    const all=[...body(1000),shelf('e',964,350),door('a',497,0),door('b',497,499)],expected=of(all);
    expect(expected).toEqual(['bay li+ld: 1000 de ancho sin división; hasta 900','span e: 964 de luz sin apoyo; hasta 800','gap a+b: 2 mm de luz; van 3']);
    for(const at of [place.corrido,place.girado])expect(of(all,MEASURE_DEFAULTS,at)).toEqual(expected);
    expect(of(all,MEASURE_DEFAULTS,place.espejado).map(t=>t.replace(/ .*?:/,''))).toEqual(expected.map(t=>t.replace(/ .*?:/,'')));
  });
  it('un límite vacío no se controla, y sin geometría clara no inventa',()=>{
    const all=[...body(1400),shelf('e',1364,350,18,25),door('a',700,0),door('b',699,701)];
    expect(of(all,{span:null,bay:null,module:null,door:null,gap:null,thicknesses:null})).toEqual([]);
    expect(of([board('M/x','Estante',[1500,300,18],[0,0,0])])).toEqual([]);
    expect(()=>of(all,MEASURE_DEFAULTS,new Matrix4().makeRotationX(.4))).not.toThrow();
  });
  it('la clave de un aviso cambia con la medida: dado por bueno, vuelve si el mueble cambia',()=>{
    const key=(wide:number)=>measureIssues(furnitureOf('M','M',body(wide)),MEASURE_DEFAULTS)[0].key;
    expect(key(1000)).toBe(key(1000));expect(key(1000)).not.toBe(key(1050));
  });
  it('los muebles de muestra dan solo avisos ciertos',()=>{
    expect([placard(),bajo(),alacena(),vestidor()].map(f=>measureIssues(f,MEASURE_DEFAULTS).map(i=>`${i.rule} ${i.value}`))).toMatchInlineSnapshot(`
      [
        [
          "module 1900",
          "door 630",
        ],
        [
          "gap 4",
        ],
        [
          "gap 4",
        ],
        [
          "module 2718",
        ],
      ]
    `);
  });
});

describe('Límites y avisos guardados en el equipo',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  const memory=(initial:Record<string,string>={})=>{const data={...initial};vi.stubGlobal('localStorage',{getItem:(k:string)=>data[k]??null,setItem:(k:string,v:string)=>{data[k]=v;}});return data;};
  it('lee lo escrito',()=>{
    expect(readLimit('span','850')).toBe(850);expect(readLimit('gap','2,5')).toBe(2.5);expect(readLimit('span',' ')).toBeNull();
    for(const bad of ['0','-3','abc','99999','8oo'])expect(readLimit('span',bad)).toBeUndefined();
    for(const text of ['18 y 36','36; 18','18, 36','18,36','18 36','18/36'])expect(readLimit('thicknesses',text)).toEqual([18,36]);
    expect(readLimit('thicknesses','15,5')).toEqual([15.5]);expect(readLimit('thicknesses','18 y x')).toBeUndefined();
    expect(writeLimit([18,36])).toBe('18 y 36');expect(writeLimit([15,18,36])).toBe('15, 18 y 36');expect(readLimit('thicknesses',writeLimit([15,18,36]))).toEqual([15,18,36]);
    expect(writeLimit(null)).toBe('');expect(writeLimit(2.5)).toBe('2,5');
  });
  it('guarda, y con algo dañado vuelve a los de fábrica',()=>{
    const data=memory(),limits:MeasureLimits={...MEASURE_DEFAULTS,span:850,door:null,thicknesses:[15.5,18]};
    expect(savedLimits()).toEqual(MEASURE_DEFAULTS);saveLimits(limits);expect(savedLimits()).toEqual(limits);
    for(const bad of ['{','[]','7','{"span":"x","gap":99,"thicknesses":[]}']){data['planos-santo.measures.v1']=bad;expect(savedLimits()).toEqual(MEASURE_DEFAULTS);}
  });
  it('un aviso dado por bueno vale en ese modelo y ese mueble; sin GUID no se guarda',()=>{
    memory();const issue={key:'span|864|a'},own=acceptedId('G1','M',issue);
    saveAccepted([own,acceptedId(undefined,'M',issue)]);expect(savedAccepted()).toEqual([own]);
    expect(own).not.toBe(acceptedId('G2','M',issue));expect(own).not.toBe(acceptedId('G1','N',issue));
  });
});
