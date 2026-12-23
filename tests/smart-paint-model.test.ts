import {describe,expect,it} from 'vitest';
import {fitsCard,matchesSearch,splitName} from '../sketchup_offline/ui/smartPaintModel';

// 0.8.50 (Pintar, H6 y H7): búsqueda tolerante y nombres que no pierden el final.
describe('buscar en Pintar',()=>{
 const nordica={name:'Melamina Línea Madera Nórdica 07',sku:'NOR-07',supplier:'Faplac',thicknessMm:null,thicknessesMm:[18,5.5]};
 it('perdona acentos, mayúsculas, espacios de más y el orden de las palabras',()=>{
  for(const query of ['nordica','NÓRDICA','madera 07','  madera   nordica ','07 linea','nor-07','faplac nordica',''])expect(matchesSearch(nordica,query),query).toBe(true);
 });
 it('encuentra por espesor, con o sin espacio, con coma o punto',()=>{
  for(const query of ['nordica 18','18mm','18 mm','5,5','5.5 mm','nordica07'])expect(matchesSearch(nordica,query),query).toBe(true);
 });
 it('exige todas las palabras',()=>{
  for(const query of ['nordica 25','roble','madera xx'])expect(matchesSearch(nordica,query),query).toBe(false);
 });
});

describe('nombres largos',()=>{
 it('parte por palabras y conserva el final; juntas las partes son el nombre exacto',()=>{
  expect(splitName('Melamina Línea Madera Nórdica 07')).toEqual(['Melamina Línea Madera ','Nórdica 07']);
  expect(splitName('Roble Kendal 18 mm')).toEqual(['Roble ','Kendal 18 mm']);
  expect(splitName('Blanco')).toEqual(['Blanco','']);
  for(const name of ['Roble Kendal 18','  raro  18 ','Supercalifragilístico','a b c d e f g h i j k l m n']){const [head,tail]=splitName(name);expect(head+tail).toBe(name);}
 });
 it('un final sin espacios también se conserva',()=>{const [,tail]=splitName('Melamina-Extraordinaria-Texturada-18mm');expect(tail.endsWith('18mm')).toBe(true);expect(tail.length).toBeLessThanOrEqual(12);});
 it('sabe si entra entero en dos renglones',()=>{
  expect(fitsCard('Roble Kendal 18')).toBe(true);expect(fitsCard('Blanco')).toBe(true);
  expect(fitsCard('Melamina Línea Madera Nórdica 07')).toBe(false);expect(fitsCard('Supercalifragilístico')).toBe(false);
  // En mayúsculas entra menos.
  expect(fitsCard('BLANCO MARMOLADO')).toBe(true);expect(fitsCard('Blanco nature mate 18')).toBe(true);expect(fitsCard('BLANCO NATURE MATE 18')).toBe(false);expect(splitName('MELAMINA HAMMAM MATE 18')[1]).toBe('MATE 18');
 });
});
