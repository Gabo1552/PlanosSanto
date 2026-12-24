import {describe,expect,it} from 'vitest';
import type {CatalogItem} from '../sketchup_offline/ui/WorkshopPanel';
import {changedNotice,changeTargets,edgeTargets,skippedNames,copyName,filterCounts,filterItems,lockedHeight,matchesSearch,mergeFicha,orphanFicha,rotateDimensions,normalizeRotation,searchText,textureRepeats,type FichaItem} from '../sketchup_offline/ui/materialLibraryModel';
import {matchesSearch as paletteSearch} from '../sketchup_offline/ui/smartPaintModel';

const item=(id:string,patch:Partial<CatalogItem>={}):CatalogItem=>({id,name:`Material ${id}`,kind:'sheet',sku:'',supplier:'',thicknessMm:18,widthMm:null,lengthMm:null,grain:null,compatibleIds:[],price:null,favorite:false,approved:false,updatedAt:'2026-10-22T00:00:00Z',sourceHash:'0'.repeat(64),observed:{},...patch});
const items=[item('a',{name:'Roble Áspero',sku:'R18',supplier:'Maderera Norte',widthMm:1830,lengthMm:2750,grain:true}),item('b',{kind:'edge',name:'Canto roble',thicknessMm:0.45}),item('c',{kind:'unknown',name:'Herraje'}),item('d',{name:'Blanco viejo'}),item('e',{kind:'edge',name:'Canto blanco',approved:true})];
const archived=new Set(['d','e']);

describe('Filtros de la biblioteca de materiales',()=>{
 it('la búsqueda ignora acentos y mayúsculas sobre nombre, SKU, proveedor y espesor',()=>{
  expect(searchText('Áspero ROBLE')).toBe('aspero roble');
  expect(filterItems(items,{filter:'all',query:'aspero',archived}).map(row=>row.id)).toEqual(['a']);
  expect(filterItems(items,{filter:'all',query:'norte',archived}).map(row=>row.id)).toEqual(['a']);
  expect(filterItems(items,{filter:'all',query:'r18',archived}).map(row=>row.id)).toEqual(['a']);
  expect(filterItems(items,{filter:'all',query:'0.45',archived}).map(row=>row.id)).toEqual(['b']);
 });
 it('los archivados solo aparecen en el filtro Archivados',()=>{
  expect(filterItems(items,{filter:'all',query:'',archived}).map(row=>row.id).sort()).toEqual(['a','b','c']);
  expect(filterItems(items,{filter:'edge',query:'',archived}).map(row=>row.id)).toEqual(['b']);
  expect(filterItems(items,{filter:'review',query:'',archived}).map(row=>row.id).sort()).toEqual(['b','c']);
  // «Por completar» es la ficha a la que le falta un dato: la vieja casilla aprobada no cuenta.
  expect(filterItems([item('z',{approved:true})],{filter:'review',query:'',archived:new Set()}).map(row=>row.id)).toEqual(['z']);
  expect(filterItems(items,{filter:'other',query:'',archived}).map(row=>row.id)).toEqual(['c']);
  expect(filterItems(items,{filter:'archived',query:'',archived}).map(row=>row.id).sort()).toEqual(['d','e']);
  expect(filterItems(items,{filter:'archived',query:'canto',archived}).map(row=>row.id)).toEqual(['e']);
 });
 it('favoritos primero y luego orden alfabético en español',()=>{
  const rows=filterItems([item('x',{name:'Zeta'}),item('y',{name:'Ála'}),item('z',{name:'Beta',favorite:true})],{filter:'all',query:'',archived:new Set()});
  expect(rows.map(row=>row.name)).toEqual(['Beta','Ála','Zeta']);
  expect(filterItems(items,{filter:'all',query:'',archived,favorites:true})).toEqual([]);
 });
 it('cuenta cada filtro sin mezclar archivados',()=>{
  expect(filterCounts(items,archived)).toEqual({all:3,sheet:1,edge:1,hardware:0,other:1,review:2,archived:2});
 });
});

describe('Duplicar ficha',()=>{
 it('propone un nombre de copia único sin distinguir acentos ni mayúsculas',()=>{
  expect(copyName('Roble',['Roble'])).toBe('Roble (copia)');
  expect(copyName('Roble',['Roble','ROBLE (copia)'])).toBe('Roble (copia 2)');
  expect(copyName('Roble (copia)',['Roble','Roble (copia)','Roble (copia 2)'])).toBe('Roble (copia 3)');
  expect(copyName('x'.repeat(160),[]).length).toBeLessThanOrEqual(160);
 });
});

describe('Escala y giro de textura',()=>{
 it('el candado conserva la proporción de los píxeles',()=>{
  expect(lockedHeight(600,{widthPx:2000,heightPx:1000})).toBe(300);
  expect(lockedHeight(1000,{widthPx:3,heightPx:1})).toBe(333.333);
  expect(lockedHeight(0,{widthPx:2,heightPx:1})).toBeNull();
  expect(lockedHeight(100,{widthPx:0,heightPx:1})).toBeNull();
 });
 it('girar 90/270 intercambia ancho y alto; 180 no',()=>{
  expect(normalizeRotation(-90)).toBe(270);expect(normalizeRotation(450)).toBe(90);
  expect(rotateDimensions({widthMm:600,heightMm:300},90)).toEqual({widthMm:300,heightMm:600});
  expect(rotateDimensions({widthMm:600,heightMm:300},180)).toEqual({widthMm:600,heightMm:300});
  expect(rotateDimensions({widthMm:600,heightMm:300},270)).toEqual({widthMm:300,heightMm:600});
 });
 it('repeticiones de la textura sobre el formato de la placa',()=>{
  expect(textureRepeats({widthMm:1300,heightMm:915},{lengthMm:2600,widthMm:1830})).toEqual({alongLength:2,alongWidth:2});
  expect(textureRepeats({widthMm:1000,heightMm:700},{lengthMm:2600,widthMm:1830})).toEqual({alongLength:2.6,alongWidth:2.61});
  expect(textureRepeats({widthMm:1000,heightMm:700},null)).toBeNull();
  expect(textureRepeats({widthMm:Number.NaN,heightMm:700},{lengthMm:2600,widthMm:1830})).toBeNull();
 });
});

describe('Buscador de Materiales (0.8.54)',()=>{
 const rows=[item('m1',{name:'Melamina Roble Áspero 18mm',supplier:'Maderera Norte'}),item('m2',{name:'Canto roble',kind:'edge',thicknessMm:0.45})];
 const found=(query:string)=>filterItems(rows,{filter:'all',query,archived:new Set()}).map(row=>row.id);
 it('las palabras valen en cualquier orden, sin acentos y con espacios de más',()=>{
  expect(found('roble melamina')).toEqual(['m1']);expect(found('  ASPERO   norte ')).toEqual(['m1']);expect(found('18 mm roble')).toEqual(['m1']);
  expect(found('roble')).toEqual(['m2','m1']);expect(found('0,45 canto')).toEqual(['m2']);expect(found('roble blanco')).toEqual([]);expect(found('   ')).toHaveLength(2);
 });
 it('es la misma búsqueda que la de la paleta',()=>{expect(paletteSearch).toBe(matchesSearch);});
});

describe('La misma ficha en dos SketchUp (0.8.54)',()=>{
 const row=(patch:Partial<FichaItem>={})=>item('f',{name:'Roble',notes:'',thicknessesMm:[15,18],...patch}) as FichaItem;
 const opened=row();
 it('si el otro no la tocó, guarda lo escrito sin preguntar',()=>{
  expect(mergeFicha(opened,row({name:'Roble QA'}),row({updatedAt:'2026-12-01T00:00:00Z',favorite:true}))).toEqual({item:row({name:'Roble QA',updatedAt:'2026-12-01T00:00:00Z',favorite:true}),changes:[]});
 });
 it('muestra lo que cambió el otro y lo que se escribió acá en el mismo dato',()=>{
  const {item:merged,changes}=mergeFicha(opened,row({name:'Roble QA'}),row({name:'Roble Norte',supplier:'Maderera Norte'}));
  expect(changes).toEqual([{label:'Nombre',theirs:'Roble Norte',mine:'Roble QA'},{label:'Proveedor',theirs:'Maderera Norte'}]);
  // «Guardar lo mío» pisa solo el nombre: el proveedor que cargó el otro queda.
  expect(merged).toMatchObject({name:'Roble QA',supplier:'Maderera Norte'});
 });
 it('el mismo cambio en los dos lados no es un conflicto',()=>{expect(mergeFicha(opened,row({name:'Igual'}),row({name:'Igual'})).changes).toEqual([]);});
 it('el SKU automático sigue al nombre y no cuenta; uno escrito a mano por el otro se respeta',()=>{
  const auto=(name:string,sku:string)=>row({name,sku,observed:{autoSku:sku}});
  expect(mergeFicha(auto('Roble','ROBLE'),auto('Roble QA','ROBLE-QA'),auto('Roble','ROBLE')).changes).toEqual([]);
  const manual=mergeFicha(auto('Roble','ROBLE'),auto('Roble QA','ROBLE-QA'),row({sku:'NORTE-1'}));
  expect(manual.item).toMatchObject({name:'Roble QA',sku:'NORTE-1'});expect(manual.changes).toEqual([{label:'SKU',theirs:'NORTE-1'}]);
 });
 it('una foto nueva del otro se avisa y no se pierde al guardar lo propio',()=>{
  const photo={photo:{assetHash:'b'}},{item:merged,changes}=mergeFicha(opened,row({notes:'nota'}),row({observed:photo}));
  expect(changes).toEqual([{label:'Foto o textura',theirs:'cambió'}]);expect(merged).toMatchObject({notes:'nota',observed:photo});
 });
 it('una ficha quitada se puede guardar de nuevo sin vínculos a fichas que ya no están',()=>{
  expect(orphanFicha(row({compatibleIds:['e1','e2'],variantOf:'z'}),[{id:'e2',kind:'edge'},{id:'e1',kind:'sheet'}])).toMatchObject({compatibleIds:['e2'],variantOf:null});
 });
});

describe('«Cambiar por otro…» (0.8.56)',()=>{
 const board=item('w',{name:'Blanco'}),oak=item('o',{name:'Roble',compatibleIds:['e2']}),old=item('v',{name:'Viejo'}),edge=item('e1',{name:'Canto blanco',kind:'edge'}),oakEdge=item('e2',{name:'Canto roble',kind:'edge'}),alu=item('e3',{name:'Aluminio',kind:'edge'});
 const all=[board,oak,old,edge,oakEdge,alu],names=(groups:{label:string;items:{name:string}[]}[])=>groups.map(group=>[group.label,...group.items.map(row=>row.name)]);
 it('una placa se cambia por otra placa: sin cantos, ni la propia, ni las archivadas; las del proyecto primero',()=>{
  expect(names(changeTargets(all,board,new Set(['v']),new Set(['o'])))).toEqual([['En este proyecto','Roble']]);
  expect(names(changeTargets(all,board,new Set(),new Set(['o'])))).toEqual([['En este proyecto','Roble'],['Biblioteca del taller','Viejo']]);
  expect(names(changeTargets(all,edge,new Set(),new Set()))).toEqual([['Biblioteca del taller','Aluminio','Canto roble']]);
 });
 it('para un canto que queda puesto ofrece primero los compatibles con la placa nueva, sin elegir ninguno',()=>{
  expect(names(edgeTargets(all,'e1',oak,new Set()))).toEqual([['Compatibles con Roble','Canto roble'],['Otros cantos','Aluminio']]);
  expect(names(edgeTargets(all,'material:7',undefined,new Set(['e3'])))).toEqual([['Otros cantos','Canto blanco','Canto roble']]);
 });
 it('nombra lo que no cambia por mueble y cuenta el resto',()=>{
  const row={reason:'x',count:4,pieces:[{id:'1',name:'Lateral',furniture:'Bajo'},{id:'2',name:'Piso',furniture:'Bajo'},{id:'3',name:'Regla',furniture:''}]};
  expect(skippedNames(row)).toBe('Lateral, Piso (Bajo); Regla y 1 más');expect(skippedNames({...row,count:1,pieces:row.pieces.slice(0,1)})).toBe('Lateral (Bajo)');
 });
 it('el aviso final dice cuántas pasaron, cuántas no y cómo se deshace',()=>{
  const result={from:{id:'w',name:'Blanco',kind:'sheet'},to:{id:'o',name:'Roble',kind:'sheet'},pieceCount:12,furnitureCount:2,furniture:[],edges:[],skipped:[],skippedCount:0,warnings:[]};
  expect(changedNotice(result)).toBe('12 piezas pasaron de «Blanco» a «Roble». Ctrl+Z en SketchUp lo deshace.');
  expect(changedNotice({...result,pieceCount:1,skippedCount:1})).toBe('1 pieza pasó de «Blanco» a «Roble». 1 pieza no cambió. Ctrl+Z en SketchUp lo deshace.');
 });
});
