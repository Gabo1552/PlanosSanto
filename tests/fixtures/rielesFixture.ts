import {board,furnitureOf,place} from './armadoFixture';
import {confirmed} from './cajonesFixture';
import type {RawNode} from '../../lib/model';
import type {HardwareSetups} from '../../sketchup_offline/ui/hardwareModel';

// 0.9.3 · Placares SINTÉTICOS con hojas corredizas. 1800 × 600 × 2400: 1764 entre laterales (18 a 1782), piso hasta 18 y techo desde 2382.
// Las hojas corren entre 542 y 582 de atrás hacia adelante: el frente es la cara y=0.
type Body={roof?:'one'|'two'|'none';floor?:boolean;divider?:'none'|'full'|'back';sides?:boolean};
const cuerpo=({roof='one',floor=true,divider='none',sides=true}:Body={}):RawNode[]=>[
  ...(sides?[board('R/li','Lateral',[18,600,2400],[0,0,0]),board('R/ld','Lateral',[18,600,2400],[1782,0,0])]:[]),board('R/fondo','Fondo',[1800,3,2400],[0,600,0]),
  ...(floor?[board('R/piso','Piso',[1764,600,18],[18,0,0])]:[]),
  ...(roof==='one'?[board('R/techo','Techo',[1764,600,18],[18,0,2382])]:roof==='two'?[board('R/t1','Techo',[882,600,18],[18,0,2382]),board('R/t2','Techo',[882,600,18],[900,0,2382])]:[]),
  ...(divider==='none'?[]:[board('R/div','Divisor',[18,divider==='full'?600:500,2364],[891,divider==='full'?0:100,18])]),
  board('R/est','Estante',[divider==='none'?1764:873,480,18],[18,110,1200])];
/** Una hoja de 18: `x`, dónde arranca; `lane`, su canal; de `z` a `z`+`tall`. */
const hoja=(id:string,x:number,wide:number,lane:number,z=48,tall=2300)=>board(`R/${id}`,'Puerta corrediza',[wide,18,tall],[x,10+lane*22,z]);
/** Un par de rieles por hueco: `ids`, las hojas que lo comparten; `span`, desde y hasta dónde va; `width`, su ancho; `at`, el borde de abajo del de arriba y del de abajo. */
export type RailCase={name:string;nodes:RawNode[];setups?:HardwareSetups;rails:{ids:string[];lead:string;span:[number,number];width:number;at:[number,number];issues:string[]}[]};
export const RAIL_CASES:RailCase[]=[
  {name:'dos hojas',nodes:[...cuerpo(),hoja('h1',18,900,0),hoja('h2',882,900,1)],rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2352,18],issues:[]}]},
  {name:'dos hojas abiertas',nodes:[...cuerpo(),hoja('h1',300,900,0),hoja('h2',882,900,1)],rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2352,18],issues:[]}]},
  {name:'tres hojas de oficina',nodes:[...cuerpo(),hoja('h1',18,600,0),hoja('h2',600,600,1),hoja('h3',1182,600,2)],setups:{'R/h1':{rail:'office'}},rails:[{ids:['R/h1','R/h2','R/h3'],lead:'R/h1',span:[18,1782],width:62,at:[2355.5,18],issues:[]}]},
  {name:'un divisor corta el hueco',nodes:[...cuerpo({divider:'full'}),hoja('h1',18,450,0),hoja('h2',441,450,1),hoja('h3',909,450,0),hoja('h4',1332,450,1)],
    rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,891],width:40,at:[2352,18],issues:[]},{ids:['R/h3','R/h4'],lead:'R/h3',span:[909,1782],width:40,at:[2352,18],issues:[]}]},
  {name:'pasan por delante del divisor',nodes:[...cuerpo({divider:'back'}),hoja('h1',18,900,0),hoja('h2',882,900,1)],rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2352,18],issues:[]}]},
  {name:'techo de dos tablas',nodes:[...cuerpo({roof:'two'}),hoja('h1',18,900,0),hoja('h2',882,900,1)],rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2352,18],issues:[]}]},
  {name:'sin techo ni piso',nodes:[...cuerpo({roof:'none',floor:false}),hoja('h1',18,900,0),hoja('h2',882,900,1)],
    rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2348,18],issues:['no encontré el techo: el riel de arriba va en el canto de la hoja','no encontré el piso: el riel de abajo va en el canto de la hoja']}]},
  {name:'sin lugar arriba',nodes:[...cuerpo(),hoja('h1',18,900,0,48,2324),hoja('h2',882,900,1,48,2324)],
    rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2352,18],issues:['arriba de la hoja quedan 10 mm y el riel mide 30: faltan 20']}]},
  {name:'dos huecos, uno sobre otro',nodes:[...cuerpo(),board('R/medio','Estante medio',[1764,600,18],[18,0,1000]),...[0,1].flatMap(i=>[hoja(`a${i}`,18+i*864,900,i,48,922),hoja(`b${i}`,18+i*864,900,i,1048,1304)])],
    rails:[{ids:['R/a0','R/a1'],lead:'R/a0',span:[18,1782],width:40,at:[970,18],issues:[]},{ids:['R/b0','R/b1'],lead:'R/b0',span:[18,1782],width:40,at:[2352,1018],issues:[]}]},
  {name:'sin laterales',nodes:[...cuerpo({sides:false}),hoja('h1',18,900,0),hoja('h2',882,900,1)],
    rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2352,18],issues:['no encontré los laterales: ahí el riel llega hasta la hoja']}]},
  // 0.9.4: los rieles ya dibujados como piezas no son el techo ni el piso; una cenefa y un travesaño, sí.
  {name:'rieles ya dibujados',nodes:[...cuerpo(),hoja('h1',18,900,0),hoja('h2',882,900,1),board('R/rs','Riel superior',[1764,40,30],[18,10,2352]),board('R/ri','Placard M01 Riel inferior',[1764,40,30],[18,10,18])],
    rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2352,18],issues:[]}]},
  {name:'cenefa y travesaño para el riel',nodes:[...cuerpo(),hoja('h1',18,900,0),hoja('h2',882,900,1),board('R/ce','Cenefa para riel',[1764,40,18],[18,10,2364]),board('R/tr','Travesaño riel inferior',[1764,40,18],[18,10,18])],
    rails:[{ids:['R/h1','R/h2'],lead:'R/h1',span:[18,1782],width:40,at:[2334,36],issues:['arriba de la hoja quedan 16 mm y el riel mide 30: faltan 14','abajo de la hoja quedan 12 mm y el riel mide 30: faltan 18']}]},
];
export const placardRieles=(c:RailCase,transform=place.recto)=>confirmed(furnitureOf('R',c.name,c.nodes,transform));
