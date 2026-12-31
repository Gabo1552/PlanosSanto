import {board,furnitureOf,place} from './armadoFixture';
import type {Furniture,RawNode,Vec3} from '../../lib/model';

// 0.9.3 · Muebles SINTÉTICOS con cajones armados de muchas maneras y lo que tiene que encontrar cada uno, contado a mano. Mueble de
// 600 × 560: 564 entre laterales, caras en 18 y 582. La caja de 538,6 por fuera es la que pide la telescópica.
export const reference={upAxis:2 as const,frontAxis:1 as const,frontSign:-1 as const,confirmed:true};
export const confirmed=(f:Furniture):Furniture=>({...f,naming:{moduleCode:'',bases:[],reference}});
export const body=(deep=560,tall=700):RawNode[]=>[board('C/li','Lateral',[18,deep,tall],[0,0,0]),board('C/ld','Lateral',[18,deep,tall],[582,0,0]),board('C/fondo','Fondo',[600,3,tall],[0,deep,0])];
type Box={/** Delante de los ids de la caja: '' es suelta en el mueble. */at?:string;names?:[string,string,string,string];thick?:number;long?:number;tall?:number;z?:number;y?:number;outer?:number;
  /** Con fondo ranurado o apoyado abajo. */base?:'in'|'under'|'none';/** Contrafrente (la delantera de la caja). */inner?:boolean};
const NAMED:[string,string,string,string]=['Lateral cajón','Trasera cajón','Fondo cajón','Contrafrente cajón'],PLAIN:[string,string,string,string]=['Lateral','Trasera','Fondo','Contrafrente'],NONE:[string,string,string,string]=['Tablero','Tablero','Tablero','Tablero'];
export const caja=({at='',names=PLAIN,thick=15,long=450,tall=150,z=40,y=0,outer=538.6,base='in',inner=false}:Box={}):RawNode[]=>{
  const x=300-outer/2,wide=outer-2*thick,b=(id:string,name:string,size:Vec3,p:Vec3)=>board(`C/${at}${id}`,name,size,p);
  return [b('ci',names[0],[thick,long,tall],[x,y,z]),b('cd',names[0],[thick,long,tall],[x+outer-thick,y,z]),b('ct',names[1],[wide,thick,tall-20],[x+thick,y+long-thick,z+20]),
    ...(base==='none'?[]:base==='in'?[b('cf',names[2],[wide+12,long-6,3],[x+thick-6,y,z+12])]:[b('cf',names[2],[outer,long,3],[x,y,z-3])]),...(inner?[b('cc',names[3],[wide,thick,tall],[x+thick,y,z])]:[])];
};
const frente=(id='f',z=5,tall=200,name='Frente cajón')=>board(`C/${id}`,name,[596,18,tall],[2,-18,z]);
const embutido=(id='f',z=5,tall=200,y=0)=>board(`C/${id}`,'Frente cajón',[558,18,tall],[21,y,z]);
/** `box`: ancho por fuera, alto, largo, espesor del lateral y del fondo; null, no se ve la caja. */
export type CajonCase={name:string;nodes:RawNode[];fronts:Record<string,{box:[number,number,number,number,number|null]|null;length:number;faces?:[number,number];y?:number}>};
const BOX:[number,number,number,number,number]=[538.6,150,450,15,3];
export const CASES:CajonCase[]=[
  {name:'todo suelto, con sus nombres',nodes:[...body(),frente(),...caja({names:NAMED})],fronts:{'C/f':{box:BOX,length:450}}},
  {name:'frente suelto y caja en su grupo',nodes:[...body(),frente(),...caja({at:'k/'})],fronts:{'C/f':{box:BOX,length:450}}},
  {name:'frente suelto y caja en su grupo, sin nombres',nodes:[...body(),frente(),...caja({at:'k/',names:NONE})],fronts:{'C/f':{box:BOX,length:450}}},
  {name:'cajón entero en su grupo',nodes:[...body(),frente('k/f'),...caja({at:'k/'})],fronts:{'C/k/f':{box:BOX,length:450}}},
  {name:'frente y caja en subgrupos del cajón',nodes:[...body(),frente('k/a/f'),...caja({at:'k/b/'})],fronts:{'C/k/a/f':{box:BOX,length:450}}},
  {name:'caja suelta sin nombre',nodes:[...body(),frente(),...caja({names:NONE})],fronts:{'C/f':{box:BOX,length:450}}},
  {name:'embutido, caja suelta sin nombre',nodes:[...body(),embutido(),...caja({names:NONE,y:18})],fronts:{'C/f':{box:BOX,length:450,y:18}}},
  {name:'embutido, caja en su grupo',nodes:[...body(),embutido(),...caja({at:'k/',y:18})],fronts:{'C/f':{box:BOX,length:450,y:18}}},
  {name:'dos apilados, sin nombres',nodes:[...body(),frente('f0'),frente('f1',350),...caja({at:'a/'}),...caja({at:'b/',z:385,long:380})],fronts:{'C/f0':{box:BOX,length:450},'C/f1':{box:[538.6,150,380,15,3],length:350}}},
  {name:'tres apilados, cajas sueltas sin nombre',nodes:[...body(),...[0,1,2].flatMap(i=>[frente(`f${i}`,5+i*230,226),...caja({names:NONE,z:40+i*230}).map(n=>({...n,id:`${n.id}${i}`}))])],
    fronts:{'C/f0':{box:BOX,length:450},'C/f1':{box:BOX,length:450},'C/f2':{box:BOX,length:450}}},
  {name:'interior, detrás de una puerta',nodes:[...body(),board('C/p','Puerta',[596,18,696],[2,-18,2]),embutido('f',5,200,60),...caja({at:'k/',y:78,long:400})],fronts:{'C/f':{box:[538.6,150,400,15,3],length:400,y:78}}},
  {name:'interior, caja suelta sin nombre',nodes:[...body(),board('C/p','Puerta',[596,18,696],[2,-18,2]),embutido('f',5,200,60),...caja({names:NONE,y:78,long:400})],fronts:{'C/f':{box:[538.6,150,400,15,3],length:400,y:78}}},
  {name:'caja de 18, fondo apoyado',nodes:[...body(),frente(),...caja({at:'k/',thick:18,base:'under'})],fronts:{'C/f':{box:[538.6,150,450,18,3],length:450}}},
  {name:'con contrafrente',nodes:[...body(),frente(),...caja({at:'k/',inner:true})],fronts:{'C/f':{box:BOX,length:450}}},
  {name:'frente con refuerzo detrás',nodes:[...body(),frente(),board('C/r','Refuerzo frente',[500,18,60],[50,0,60]),...caja({at:'k/',y:18})],fronts:{'C/f':{box:BOX,length:450}}},
  {name:'frente alto, laterales bajos',nodes:[...body(),frente('f',5,390),...caja({names:NONE,tall:110})],fronts:{'C/f':{box:[538.6,110,450,15,3],length:450}}},
  {name:'con un separador adentro',nodes:[...body(),frente(),...caja({at:'k/'}),board('C/k/s','Separador',[15,420,130],[292,5,55])],fronts:{'C/f':{box:BOX,length:450}}},
  {name:'columna con divisor de cajones',nodes:[...body(),board('C/d','Divisor cajones',[18,560,700],[291,0,0]),board('C/f','Frente cajón',[298,18,200],[2,-18,5]),
    ...[30.7,263.3-0].map((x,i)=>board(`C/k${i}`,'Lateral cajón',[15,450,150],[x,0,40]))],fronts:{'C/f':{box:[247.6,150,450,15,null],length:450,faces:[18,291]}}},
  {name:'sin caja dibujada',nodes:[...body(),frente(),board('C/e','Estante',[564,540,18],[18,20,220])],fronts:{'C/f':{box:null,length:500}}},
  {name:'estante con zócalo y dos parantes',nodes:[...body(),board('C/f','Frente cajón',[596,18,100],[2,-18,5]),board('C/e','Estante',[564,540,18],[18,20,110]),board('C/v1','Parante',[18,500,90],[200,20,5]),board('C/v2','Parante',[18,500,90],[400,20,5])],fronts:{'C/f':{box:null,length:500}}},
];
export const cajon=(c:CajonCase,transform=place.recto)=>confirmed(furnitureOf('C',c.name,c.nodes,transform));
