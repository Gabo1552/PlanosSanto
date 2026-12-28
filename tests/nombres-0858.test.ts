import {Matrix4,ShapeUtils,Vector2} from 'three';
import {describe,expect,it} from 'vitest';
import {box} from '../lib/demo';
import {importDocument,type Furniture,type Mesh,type RawDocument,type RawNode} from '../lib/model';
import {nameSuggestions} from '../lib/nameSuggestions';
import {startProposals} from '../sketchup_offline/ui/inlineNames';
import {moduleRepeatText} from '../sketchup_offline/ui/workshopRules';

// 0.8.58: una puerta o un fondo que miran al costado (esquinero en L, península) no se proponen como «Lateral» o
// «Divisor» seguros: «Aplicar todas» los renombraba y la puerta perdía bisagras y tirador. Muebles SINTÉTICOS con el
// frente hacia −Y, vertical Z, en mm. El nombre de taller va en la pieza; al modelo llega sin nombre.
type V=[number,number,number];
type Board={real:string;size:V;at:V;mesh?:Mesh};
const p=(real:string,size:V,at:V,mesh?:Mesh):Board=>({real,size,at,mesh});
/** Placa horizontal con contorno propio (piso en L). */
function outline(points:[number,number][],t=18):Mesh{
 const flat=points.map(q=>new Vector2(...q)),n=points.length,triangles:V[]=[];
 for(const [a,b,c] of ShapeUtils.triangulateShape(flat,[]))triangles.push([a,c,b],[a+n,b+n,c+n]);
 for(let i=0;i<n;i++){const j=(i+1)%n;triangles.push([i,j,j+n],[i,j+n,i+n]);}
 return {vertices:[...points.map(([x,y]):V=>[x,y,0]),...points.map(([x,y]):V=>[x,y,t])],triangles};
}
const orientation={upAxis:2,frontAxis:1,frontSign:-1,confirmed:true};
function build(parts:Board[],transform=new Matrix4()){
 const real=new Map<string,string>();
 const children=parts.map((b,i):RawNode=>{const id=`1/${i+1}`;real.set(id,b.real);return {id,name:`Componente#${i+1}`,kind:'component',definition:`d${i}`,transform:new Matrix4().makeTranslation(...b.at).toArray(),mesh:b.mesh||box(...b.size),children:[]};});
 const raw:RawDocument={version:1,units:'mm',name:'SINTÉTICO',furniture:[{id:'1',name:'Mueble',kind:'group',transform:transform.toArray(),children}]};
 const bare=importDocument(raw,'sketchup-ruby').furniture[0];
 // Como lo lee SketchUp: un piso en L no es una placa rectangular.
 const f={...bare,pieces:bare.pieces.map((q,i)=>parts[i].mesh?{...q,metadata:{...q.metadata,rectangular:false}}:q)} as Furniture;
 return {f,real};
}
/** Nombre de taller → propuesta, una por pieza. */
function proposals(parts:Board[],transform?:Matrix4){
 const {f,real}=build(parts,transform);
 return nameSuggestions(f,orientation,true).map(s=>[real.get(s.ids[0])!,s.base,s.confidence]);
}
/** Lo que «Aplicar todas» renombraría sin que nadie lo mire. */
function applied(parts:Board[]){const {f,real}=build(parts);return Object.entries(startProposals(f,orientation).chosen).map(([id,name])=>`${real.get(id)} → ${name}`);}
const body=(W:number,D:number,H:number,z=0,lid=true):Board[]=>[p('Lateral',[18,D,H],[0,0,z]),p('Lateral',[18,D,H],[W-18,0,z]),p('Piso',[W-36,D,18],[18,0,z]),p('Fondo',[W,3,H],[0,D,z]),...(lid?[p('Tapa',[W-36,D,18],[18,0,z+H-18])]:[])];

/** Esquinero de 900 × 900 con brazos de 540: el brazo derecho abre hacia la izquierda y su fondo es el panel de la derecha. */
const L=outline([[0,324],[522,324],[522,0],[864,0],[864,864],[0,864]]);
const corner=(luz=2,end=900):Board[]=>[p('Lateral',[18,540,720],[0,342,100]),p('Lateral de frente',[342,18,720],[540,0,100]),p('Fondo',[end,18,720],[0,882,100]),p('Fondo',[18,864,720],[end,18,100]),
 p('Piso',[864,864,18],[18,18,100],L),p('Estante',[864,864,18],[18,18,450],L),p('Puerta',[520,18,720-2*luz],[18,324,100+luz]),p('Puerta',[18,306,720-2*luz],[522,18,100+luz])];
/** El mismo, al revés: el brazo izquierdo abre hacia la derecha. */
const flip=(parts:Board[],W:number):Board[]=>parts.map(b=>({...b,at:[W-b.at[0]-b.size[0],b.at[1],b.at[2]] as V,...(b.mesh?{mesh:{...b.mesh,vertices:b.mesh.vertices.map(([x,y,z]):V=>[b.size[0]-x,y,z]),triangles:b.mesh.triangles.map(([a,c,d]):V=>[a,d,c])}}:{})}));
const side=(parts:Board[],transform?:Matrix4)=>proposals(parts,transform).filter(([real],i)=>/^(Puerta|Fondo|Frente cajón)$/.test(real)&&parts[i].size[0]<=18);

describe('0.8.58 · puertas y fondos que miran al costado pasan a «Revisar»',()=>{
 it('esquinero en L: la puerta del brazo y el fondo de 18 no se aplican solos; el lateral sí',()=>{
  expect(side(corner())).toEqual([['Fondo','Fondo','review'],['Puerta','Puerta','review']]);
  expect(applied(corner())).toEqual(['Lateral → Lateral']);
 });
 it('igual sin luz en la puerta, con el fondo pegado al piso, al revés y con el mueble girado',()=>{
  const expected=[['Fondo','Fondo','review'],['Puerta','Puerta','review']];
  expect(side(corner(0))).toEqual(expected);expect(side(corner(2,882))).toEqual(expected);expect(side(flip(corner(),918))).toEqual(expected);
  expect(side(corner(),new Matrix4().makeRotationZ(Math.PI/2).setPosition(500,-300,0))).toEqual(expected);
 });
 it('sin la puerta dibujada, el fondo del brazo igual queda para revisar',()=>expect(side(corner().slice(0,-1))).toEqual([['Fondo','Fondo','review']]));
 it('esquinero de dos pisos rectos (sin piso en L)',()=>{
  const parts=[...corner().filter(b=>!b.mesh),p('Piso',[522,540,18],[18,342,100]),p('Piso',[360,864,18],[540,18,100])];
  expect(side(parts)).toEqual([['Fondo','Fondo','review'],['Puerta','Puerta','review']]);
 });
 it('península con una puerta en la punta, sobre el lateral',()=>{
  const parts=[...body(1200,560,720,100,false),p('Puerta',[1196,18,716],[2,-18,102]),p('Puerta',[18,556,716],[1200,2,102])];
  expect(side(parts)).toEqual([['Puerta','Puerta','review']]);
  expect(applied(parts).filter(text=>text.startsWith('Lateral'))).toEqual(['Lateral → Lateral','Lateral → Lateral']);
  // Con la mesada encima, que vuela sobre la puerta.
  expect(side([...parts,p('Mesada',[1500,640,25],[-20,-40,820])])).toEqual([['Puerta','Puerta','review']]);
 });
 /** Punta de península: un módulo girado que abre hacia la derecha, con sus laterales de frente. */
 const tip=(fronts:Board[]):Board[]=>[...body(1200,560,720,100,false),p('Lateral de frente',[350,18,720],[1203,0,100]),p('Lateral de frente',[350,18,720],[1203,542,100]),p('Piso',[350,524,18],[1203,18,100]),p('Travesaño',[80,524,18],[1473,18,802]),p('Fondo',[3,560,720],[1200,0,100]),...fronts];
 it('módulo girado en la punta: la puerta y su fondo de 3 mm',()=>{
  expect(side(tip([p('Puerta',[18,556,716],[1553,2,102])])).slice(-2)).toEqual([['Fondo','Fondo','review'],['Puerta','Puerta','review']]);
  expect(applied(tip([p('Puerta',[18,556,716],[1553,2,102])])).filter(text=>/^(Lateral|Puerta)/.test(text))).toEqual(['Lateral → Lateral','Lateral → Divisor']);
  expect(side(tip([p('Puerta',[18,560,720],[1553,0,100])])).slice(-1)).toEqual([['Puerta','Puerta','review']]);
 });
 it('módulo girado con tres frentes de cajón: también el del medio, que no toca ningún canto',()=>{
  const fronts=[102,342,582].map(z=>p('Frente cajón',[18,556,236],[1553,2,z]));
  expect(side(tip(fronts)).slice(-3)).toEqual(Array(3).fill(['Frente cajón','Frente cajón','review']));
 });
});

describe('0.8.58 · los muebles comunes no pierden ninguna propuesta segura',()=>{
 const sure=(parts:Board[])=>proposals(parts).filter(([real])=>/^(Lateral|Divisor|Pata panel|Costado)/.test(real)).filter(([,base,confidence])=>confidence!=='high'||!/^(Lateral|Divisor)$/.test(base));
 const tops=(W:number):Board[]=>[p('Travesaño',[W-36,100,18],[18,0,802]),p('Travesaño',[W-36,100,18],[18,460,802])];
 const cases:[string,Board[]][]=[
  ['laterales que tapan piso y techo, con divisor y puertas',[...body(1200,560,720),p('Divisor',[18,560,684],[591,0,18]),p('Puerta',[596,18,716],[2,-18,2]),p('Puerta',[596,18,716],[602,-18,2])]],
  ['laterales entre piso y techo',[p('Piso',[900,560,18],[0,0,0]),p('Tapa',[900,560,18],[0,0,702]),p('Lateral',[18,560,684],[0,0,18]),p('Lateral',[18,560,684],[882,0,18]),p('Divisor',[18,560,684],[441,0,18]),p('Fondo',[900,3,720],[0,560,0])]],
  ['laterales hasta el piso con zócalo y fondo de 18 entre laterales',[p('Lateral',[18,560,820],[0,0,0]),p('Lateral',[18,560,820],[882,0,0]),p('Piso',[864,542,18],[18,0,100]),p('Zócalo',[864,18,100],[18,50,0]),p('Fondo',[864,18,720],[18,542,100]),...tops(900),p('Estante',[862,500,18],[19,20,450])]],
  ['puertas embutidas entre laterales',[...body(900,560,720),p('Puerta',[430,18,680],[20,0,20]),p('Puerta',[430,18,680],[452,0,20])]],
  ['patas panel a los costados, del piso a la mesada',[...body(900,560,720,100,false).map(b=>({...b,at:[b.at[0]+18,b.at[1],b.at[2]] as V})),p('Pata panel',[18,600,820],[0,-20,0]),p('Pata panel',[18,600,820],[918,-20,0]),p('Mesada',[940,620,25],[0,-40,820])]],
  ['costado visto igual al lateral',[...body(900,560,720),p('Costado visto',[18,560,720],[900,0,0])]],
  ['suplemento de corredera por dentro del lateral',[...body(900,560,720),p('Lateral suplemento',[18,500,300],[18,20,100])]],
  ['dos módulos juntos de distinta altura y profundidad',[...body(600,560,720),...body(400,320,600).map(b=>({...b,at:[b.at[0]+600,b.at[1]+100,b.at[2]+50] as V}))]],
  ['escritorio con cajonera colgada de la tapa',[p('Tapa',[1400,600,25],[0,0,725]),p('Lateral',[25,580,725],[0,10,0]),p('Lateral',[25,580,725],[1375,10,0]),p('Lateral cajonera',[15,560,600],[960,20,125]),p('Piso cajonera',[400,560,15],[975,20,125])]],
  ['estantes a los dos lados de un divisor',[...body(1200,300,2100),p('Divisor',[18,300,2064],[591,0,18]),...[400,800,1200].flatMap(z=>[p('Estante',[573,280,18],[18,0,z]),p('Estante',[573,280,18],[609,0,z+100])])]],
  ['estante con un recorte grande adelante',[...body(900,560,720),p('Estante',[864,500,18],[18,0,350],outline([[0,0],[600,0],[600,260],[864,260],[864,500],[0,500]]))]],
 ];
 for(const [name,parts] of cases)it(name,()=>expect(sure(parts)).toEqual([]));
});

describe('0.8.58 · dos muebles con el mismo módulo',()=>{
 it('un solo aviso corto, agrupado, y ninguno si no hay repetidos',()=>{
  expect(moduleRepeatText(undefined)).toBe('');expect(moduleRepeatText([])).toBe('');
  expect(moduleRepeatText([{module:'M03',furniture:['Alacena M03','Bajo mesada M03']}])).toBe('M03 está en 2 muebles (Alacena M03 y Bajo mesada M03): sus piezas salen en el TXT sin código. Cambiale el módulo a uno en Muebles.');
  expect(moduleRepeatText([{module:'M03',furniture:['Bajo M03','Bajo M03','Bajo M03']}])).toBe('M03 está en 3 muebles (Bajo M03 ×3): sus piezas salen en el TXT sin código. Dejá uno solo con ese módulo en Muebles.');
  expect(moduleRepeatText([{module:'M01',furniture:['A','B','C','D','E']}])).toContain('M01 está en 5 muebles (A, B, C y 2 más)');
 });
 it('varios módulos: se listan los primeros',()=>{
  const list=['M01','M02','M03','M04','M05'].map(module=>({module,furniture:[`Bajo ${module}`,`Alto ${module}`]}));
  expect(moduleRepeatText(list.slice(0,2))).toBe('Hay 2 módulos repetidos: M01 (Bajo M01 y Alto M01) y M02 (Bajo M02 y Alto M02). Las piezas de esos muebles salen en el TXT sin código. Cambiá los repetidos en Muebles.');
  expect(moduleRepeatText(list)).toBe('Hay 5 módulos repetidos: M01 (Bajo M01 y Alto M01), M02 (Bajo M02 y Alto M02), M03 (Bajo M03 y Alto M03) y 2 más. Las piezas de esos muebles salen en el TXT sin código. Cambiá los repetidos en Muebles.');
 });
});
