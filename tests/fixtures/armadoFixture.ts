import {Matrix4} from 'three';
import {box} from '../../lib/demo';
import {importDocument,type Furniture,type Project,type RawNode,type Vec3} from '../../lib/model';

// 0.8.55 · Muebles SINTÉTICOS para comparar alturas y posiciones con una cuenta hecha a mano (nunca un modelo de cliente).
// Ejes del grupo: X ancho, Y profundidad con el frente en −Y, Z arriba.
export const board=(id:string,name:string,size:Vec3,position:Vec3,turn=new Matrix4()):RawNode=>({id,name,kind:'component',definition:`${name}-${size.join('x')}`,transform:new Matrix4().makeTranslation(...position).multiply(turn).toArray(),mesh:box(...size),children:[]});
const deg=Math.PI/180;
export const place={
  recto:new Matrix4(),
  corrido:new Matrix4().makeTranslation(4321,-987,250),
  girado:new Matrix4().makeTranslation(14000,300,0).multiply(new Matrix4().makeRotationZ(37*deg)),
  espejado:new Matrix4().makeTranslation(12700,0,0).multiply(new Matrix4().makeScale(-1,1,1)),
  espejadoGirado:new Matrix4().makeRotationZ(-52*deg).multiply(new Matrix4().makeScale(-1,1,1)),
};
export function furnitureOf(id:string,name:string,children:RawNode[],transform=place.recto):Furniture{
  const f=importDocument({version:1,units:'mm',name:'Obra SINTÉTICA',furniture:[{id,name,kind:'group',transform:transform.toArray(),children}]},'demo').furniture[0];
  f.explosion=0;return f;
}
export const jobOf=(...furniture:Furniture[]):Project=>({id:'armado',name:'Obra SINTÉTICA',source:'demo',createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z',revision:0,furniture});

/** Placard 1900 × 600 × 2400 con zócalo de 80, divisores a 600 y 1300, y estantes distintos en cada columna. */
export const placard=(transform=place.recto)=>furnitureOf('PL','Placard dormitorio M1',[
  board('PL/li','Lateral',[18,582,2400],[0,0,0]),board('PL/ld','Lateral',[18,582,2400],[1882,0,0]),
  board('PL/piso','Piso',[1864,582,18],[18,0,80]),board('PL/techo','Techo',[1864,582,18],[18,0,2382]),
  board('PL/zoc','Zócalo',[1864,18,80],[18,40,0]),board('PL/fondo','Fondo',[1900,3,2400],[0,582,0]),
  board('PL/d1','Divisor',[18,560,2284],[600,0,98]),board('PL/d2','Divisor',[18,560,2284],[1300,0,98]),
  ...[450,850,1250,1650].map((z,i)=>board(`PL/ea${i}`,'Estante',[582,540,18],[18,20,z])),
  board('PL/maletero','Estante maletero',[682,540,18],[618,20,2000]),board('PL/barral','Barral',[682,25,25],[618,280,1900]),
  ...[450,1200].map((z,i)=>board(`PL/ec${i}`,'Estante',[564,540,18],[1318,20,z])),
  board('PL/p1','Puerta',[630,18,2310],[2,-18,85]),board('PL/p2','Puerta',[630,18,2310],[635,-18,85]),board('PL/p3','Puerta',[630,18,2310],[1268,-18,85]),
],transform);
/** Bajo mesada 1200 × 560 con patas de 100, mesada volada 20 de cada lado, divisor a 580 y un estante de cada lado. */
export const bajo=(transform=place.recto)=>furnitureOf('BM','Bajo mesada con patas M2',[
  ...([[30,40],[1120,40],[30,470],[1120,470]] as const).map(([x,y],i)=>board(`BM/pata${i}`,'Pata',[50,50,100],[x,y,0])),
  board('BM/li','Lateral',[18,560,720],[0,0,100]),board('BM/ld','Lateral',[18,560,720],[1182,0,100]),
  board('BM/piso','Piso',[1164,560,18],[18,0,100]),board('BM/tr1','Travesaño',[1164,80,18],[18,0,802]),board('BM/tr2','Travesaño',[1164,80,18],[18,480,802]),
  board('BM/mesada','Mesada',[1240,600,30],[-20,-20,820]),board('BM/fondo','Fondo',[1200,3,720],[0,560,100]),
  board('BM/div','Divisor',[18,540,684],[580,0,118]),
  board('BM/e1','Estante',[562,520,18],[18,20,440]),board('BM/e2','Estante',[584,520,18],[598,20,380]),
  board('BM/p1','Puerta',[596,18,716],[2,-18,102]),board('BM/p2','Puerta',[596,18,716],[602,-18,102]),
],transform);
/** Alacena 800 × 320 × 700: las puertas bajan 20 más que el cuerpo (tirador oculto). Dos estantes. */
export const alacena=(transform=place.recto)=>furnitureOf('AL','Alacena M3',[
  board('AL/li','Lateral',[18,320,700],[0,0,20]),board('AL/ld','Lateral',[18,320,700],[782,0,20]),
  board('AL/piso','Piso',[764,320,18],[18,0,20]),board('AL/techo','Techo',[764,320,18],[18,0,702]),
  board('AL/fondo','Fondo',[800,3,700],[0,320,20]),
  board('AL/e1','Estante',[764,300,18],[18,20,260]),board('AL/e2','Estante',[764,300,18],[18,20,490]),
  board('AL/p1','Puerta',[396,18,718],[2,-18,0]),board('AL/p2','Puerta',[396,18,718],[402,-18,0]),
],transform);
/** Vestidor 2718 × 580 × 2400 abierto: 5 divisores, 6 columnas de estantes a distinta altura y 53 piezas de medidas distintas. */
export const vestidor=(transform=place.recto)=>{
  const column=(i:number)=>18+i*450;
  return furnitureOf('VE','Vestidor M4',[
    board('VE/li','Lateral izquierdo',[18,580,2400],[0,0,0]),board('VE/ld','Lateral derecho',[18,580,2400],[2700,0,0]),
    board('VE/piso','Piso',[2682,580,18],[18,0,0]),board('VE/techo','Techo',[2682,580,18],[18,0,2382]),board('VE/fondo','Fondo',[2718,3,2400],[0,580,0]),
    ...[1,2,3,4,5].map(i=>board(`VE/d${i}`,`Divisor ${i}`,[18,560,2364],[column(i)-18,0,18])),
    ...Array.from({length:43},(_,i)=>board(`VE/e${i}`,`Estante ${i+1}`,[432,500+i,18],[column(i%6),20,250+Math.floor(i/6)*280+(i%6)*10])),
  ],transform);
};
