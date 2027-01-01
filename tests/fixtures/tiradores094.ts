import type {Furniture,RawNode} from '../../lib/model';
import type {HardwareSetups} from '../../sketchup_offline/ui/hardwareModel';
import {bajo,alacena,board,furnitureOf,place} from './armadoFixture';
import {confirmed} from './cajonesFixture';

// 0.9.4 · Muebles SINTÉTICOS para los tiradores: corredizas por hueco, puertas donde no entra y nombres que no coinciden con lo dibujado.
/** Un cuerpo de 18 con piso, techo y fondo; `x`, dónde va cada divisor entero. */
const cuerpo=(id:string,name:string,wide:number,deep:number,tall:number,rest:RawNode[],{z=0,walls=[]}:{z?:number;walls?:number[]}={},transform=place.recto)=>confirmed(furnitureOf(id,name,[
  board(`${id}/li`,'Lateral',[18,deep,tall],[0,0,z]),board(`${id}/ld`,'Lateral',[18,deep,tall],[wide-18,0,z]),board(`${id}/piso`,'Piso',[wide-36,deep,18],[18,0,z]),board(`${id}/techo`,'Techo',[wide-36,deep,18],[18,0,z+tall-18]),
  board(`${id}/fondo`,'Fondo',[wide,3,tall],[0,deep,z]),...walls.map((x,i)=>board(`${id}/div${i}`,'Divisor',[18,deep,tall-36],[x,0,z+18])),...rest],transform));
/** Una hoja corrediza en su canal; el 0 es el de adelante. */
const hoja=(id:string,x:number,wide:number,lane:number,z=48,tall=2300)=>board(id,'Puerta corrediza',[wide,18,tall],[x,10+lane*22,z]);
/** Placard de 1800: tres hojas de 608 que se solapan 30. */
export const tres=(transform=place.recto,lanes=[0,1,2])=>cuerpo('T3','Placard',1800,600,2400,lanes.map((lane,i)=>hoja(`T3/h${i+1}`,18+i*578,608,lane)),{},transform);
/** Cuatro hojas en dos canales: las del medio corren adelante y se encuentran a 900. */
export const cuatro=(transform=place.recto,lanes=[1,0,0,1])=>cuerpo('T4','Placard',1800,600,2400,[[18,456],[444,456],[900,456],[1326,456]].map(([x,wide],i)=>hoja(`T4/h${i+1}`,x,wide,lanes[i])),{},transform);
/** Un divisor a 1200: dos hojas en cada hueco. La segunda del primer hueco queda justo antes del medio del mueble. */
export const huecos=(transform=place.recto)=>cuerpo('HU','Placard',1800,600,2400,[hoja('HU/a1',18,606,0),hoja('HU/a2',594,606,1),hoja('HU/b1',1218,297,0),hoja('HU/b2',1485,297,1)],{walls:[1200]},transform);
/** Mueble bajo y mueble alto con dos corredizas cada uno. */
export const bajoCorredizo=(transform=place.recto)=>cuerpo('BC','Mueble TV',1200,450,700,[hoja('BC/h1',18,597,0,48,610),hoja('BC/h2',585,597,1,48,610)],{},transform);
export const altoCorredizo=(transform=place.recto)=>cuerpo('AC','Mueble alto',1200,350,700,[hoja('AC/h1',18,597,0,1448,610),hoja('AC/h2',585,597,1,1448,610)],{z:1400},transform);
/** Una puerta de 120 de alto y un frente de cajón de 140 de ancho, donde 128 entre agujeros no entra; y una de 560 donde sí. */
export const petisa=(transform=place.recto)=>cuerpo('PE','Mueble',600,560,720,[board('PE/p1','Puerta',[596,18,120],[2,-18,2]),board('PE/p2','Puerta',[450,18,560],[148,-18,140]),board('PE/f1','Frente cajón',[140,18,180],[2,-18,140])],{},transform);
/** Una torre de 2200 con puerta abajo, del medio y arriba. */
export const torre=(name:string,transform=place.recto)=>cuerpo('TO',name,600,580,2200,[board('TO/p1','Puerta',[596,18,700],[2,-18,82]),board('TO/p2','Puerta',[596,18,780],[2,-18,786]),board('TO/p3','Puerta',[596,18,600],[2,-18,1570])],{},transform);
/** De piso a techo, con una sola puerta. */
export const despensero=(name:string,transform=place.recto)=>cuerpo('DE',name,600,350,2300,[board('DE/p1','Puerta',[596,18,2290],[2,-18,5])],{},transform);
/** Un cuerpo de una puerta, apoyado en el cero. */
export const suelto=(name:string,{deep=320,tall=700,z=0,more=[]}:{deep?:number;tall?:number;z?:number;more?:RawNode[]}={},transform=place.recto)=>cuerpo('SU',name,600,deep,tall,[board('SU/p1','Puerta',[596,18,tall-4],[2,-18,z+2]),...more],{z},transform);
export const named=(f:Furniture,name:string):Furniture=>({...f,name});

export const CASES_094=(['recto','girado','espejado','espejadoGirado'] as const).flatMap((where):[string,Furniture,HardwareSetups?][]=>{
  const at=place[where];
  return ([['tres hojas',tres(at)],['tres hojas en dos canales',tres(at,[1,0,1]),{'T3/h2':{lock:true}}],['la del medio, a mano',tres(at),{'T3/h2':{handle:900,lock:true}}],['la del medio, con la herramienta',tres(at),{'T3/h2':{handle:'auto'}}],
    ['cuatro hojas',cuatro(at)],['cuatro hojas alternadas',cuatro(at,[0,1,0,1])],['dos huecos',huecos(at)],['corredizas bajas',bajoCorredizo(at)],['corredizas de alacena',altoCorredizo(at)],['no entra',petisa(at),{'PE/p1':{lock:true}}],
    ...['Bajo mesada sobre heladera','Cocina completa con alacenas','Mueble bajo superior derecho'].map((name):[string,Furniture]=>[name,named(confirmed(bajo(at)),name)]),
    ['Torre con alacena superior',torre('Torre con alacena superior',at)],['Alacena despensero',despensero('Alacena despensero',at)],['Alacena sola en el piso',suelto('Alacena',{},at)],['Alacena sobre mesada',named(confirmed(alacena(at)),'Alacena sobre mesada')],['Mueble superior hondo',suelto('Mueble superior',{deep:560},at)],
  ] as [string,Furniture,HardwareSetups?][]).map(([name,f,setups]):[string,Furniture,HardwareSetups?]=>[`0.9.4 ${name} ${where}`,f,setups]);
});
