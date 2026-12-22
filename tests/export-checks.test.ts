import {describe,expect,it} from 'vitest';
import {Matrix4} from 'three';
import {box} from '../lib/demo';
import {importDocument,type Furniture,type Mesh,type RawNode} from '../lib/model';
import {checksSummary,exportChecks,furnitureNameChecks,furnitureSizeChecks,isDefaultFurnitureName} from '../sketchup_offline/ui/exportChecks';

// 0.8.44 (SAL-02, SAL-17): avisos antes de exportar el CSV y el paquete de obra, y al generar. Nombres y medidas SINTÉTICOS.
const at=(x:number,y:number,z:number)=>new Matrix4().makeTranslation(x,y,z).toArray();
const part=(id:string,name:string,mesh:Mesh,x=0,y=0,z=0):RawNode=>({id,name,kind:'component',definition:id,transform:at(x,y,z),mesh,children:[]});
const group=(id:string,name:string,children:RawNode[]):RawNode=>({id,name,kind:'group',transform:at(0,0,0),children});
function furniture(roots:RawNode[]):Furniture[]{
  return importDocument({version:1,units:'mm',name:'Modelo SINTÉTICO',furniture:roots},'sketchup-ruby').furniture;
}
// Un módulo de 8 piezas (laterales, piso, techo, fondo, estante, dos puertas) de 600 × 560 × 720, corrido `x` mm.
const carcass=(id:string,x:number,prefix='')=>group(id,`Módulo ${id}`,[
  part(`${id}/1`,`${prefix}Lateral`,box(18,560,720),x),part(`${id}/2`,`${prefix}Lateral`,box(18,560,720),x+582),
  part(`${id}/3`,`${prefix}Piso`,box(564,560,18),x+18),part(`${id}/4`,`${prefix}Techo`,box(564,560,18),x+18,0,702),
  part(`${id}/5`,`${prefix}Fondo`,box(564,3,684),x+18,557,18),part(`${id}/6`,`${prefix}Estante`,box(564,540,18),x+18,0,360),
  part(`${id}/7`,`${prefix}Puerta`,box(300,18,720),x,-18),part(`${id}/8`,`${prefix}Puerta`,box(300,18,720),x+300,-18)]);

describe('Avisos de salida: nombres (SAL-02)',()=>{
  it('reconoce los nombres que pone SketchUp y no los que nombró el taller',()=>{
    expect(['Grupo#15','grupo #3','Componente#1','Group#2','Component','Sin nombre','  '].every(isDefaultFurnitureName)).toBe(true);
    expect(['Grupo cocina','M01 Bajo mesada','Componente esquinero','Alacena 2'].some(isDefaultFurnitureName)).toBe(false);
  });
  it('avisa nombres repetidos (con todos sus ids) y los de SketchUp que no se repiten',()=>{
    const checks=furnitureNameChecks([{id:'1',name:'Grupo#15'},{id:'2',name:'Grupo#15'},{id:'3',name:'Alacena'},{id:'4',name:'Alacena '},{id:'5',name:'Grupo#2'},{id:'6',name:'M03 Torre'}]);
    expect(checks).toEqual([
      {kind:'repeated',furnitureIds:['1','2'],text:'Hay 2 muebles llamados «Grupo#15».'},
      {kind:'repeated',furnitureIds:['3','4'],text:'Hay 2 muebles llamados «Alacena».'},
      {kind:'generic',furnitureIds:['5'],text:'«Grupo#2» tiene el nombre que puso SketchUp.'}]);
    expect(furnitureNameChecks([{id:'1',name:'Grupo#1'},{id:'2',name:'Componente#4'}])[0].text).toBe('2 muebles tienen el nombre que puso SketchUp («Grupo#1», «Componente#4»).');
    expect(furnitureNameChecks([{id:'1',name:'M01 Bajo mesada'},{id:'2',name:'M02 Alacena'}])).toEqual([]);
  });
  it('resume en una línea con la acción de nombrar en Muebles',()=>{
    const checks=furnitureNameChecks([{id:'1',name:'Grupo#15'},{id:'2',name:'Grupo#15'},{id:'3',name:'Grupo#2'},{id:'4',name:'B'},{id:'5',name:'B'}]);
    expect(checksSummary(checks)).toBe('Hay 2 muebles llamados «Grupo#15». Hay 2 muebles llamados «B». Y 1 aviso más. App Santo empareja los muebles por nombre: nombralos en Muebles.');
    expect(checksSummary([])).toBe('');
  });
});

describe('Avisos de salida: muebles de tamaño imposible o con otros adentro (SAL-17)',()=>{
  it('un mueble común no avisa; uno de 3000 × 4613 × 3392 sí, con sus medidas',()=>{
    const [normal,room]=furniture([carcass('10',0),group('20','Grupo#4',[part('20/1','Piso',box(4613,3392,18)),part('20/2','Pared',box(18,3392,3000))])]);
    expect(furnitureSizeChecks([normal])).toEqual([]);
    const [check]=furnitureSizeChecks([room],new Map([['20','Grupo#4']]));
    expect(check.kind).toBe('size');expect(check.furnitureIds).toEqual(['20']);
    expect(check.text).toMatch(/^«Grupo#4» mide .* mm \(alto × ancho × prof\.\): parece el ambiente entero o varios muebles juntos\.$/);
    expect(check.text.split(' mide ')[1].match(/\d+/g)!.map(Number).sort((a,b)=>a-b)).toEqual([3000,3392,4613]);
  });
  it('compara las medidas ordenadas: un placard de 2800 × 3000 × 600 pasa; un bloque de 2000 × 1300 × 1300 no',()=>{
    const [placard,deep]=furniture([group('30','Placard',[part('30/1','Fondo',box(3000,600,2800))]),group('40','Bloque',[part('40/1','Caja',box(2000,1300,1300))])]);
    expect(furnitureSizeChecks([placard])).toEqual([]);
    expect(furnitureSizeChecks([deep]).map(c=>c.kind)).toEqual(['size']);
  });
  it('avisa un mueble con otros muebles adentro: dos grupos de 8 piezas o piezas de dos módulos',()=>{
    const [run]=furniture([group('50','Cocina',[carcass('50/1',0),carcass('50/2',600)])]);
    expect(run.pieces).toHaveLength(16);
    expect(furnitureSizeChecks([run])).toEqual([{kind:'nested',furnitureIds:['50'],text:'«Cocina» parece tener otros muebles adentro (2 grupos de 8 piezas o más): elegí cada mueble por separado.'}]);
    const [modules]=furniture([group('60','Grupo#7',[part('60/1','SP M13 Puerta',box(400,18,700)),part('60/2','SP M14 Puerta',box(400,18,700),400)])]);
    expect(furnitureSizeChecks([modules])[0].text).toBe('«Grupo#7» parece tener otros muebles adentro (piezas de M13, M14): elegí cada mueble por separado.');
    // Un cajón (5 piezas) en su propio grupo no es otro mueble.
    const [drawers]=furniture([group('70','Cajonera',[group('70/1','Cajón',[1,2,3,4,5].map(k=>part(`70/1/${k}`,'Lateral caj',box(400,12,150),k*20))),
      group('70/2','Cajón',[1,2,3,4,5].map(k=>part(`70/2/${k}`,'Lateral caj',box(400,12,150),k*20,0,200)))])]);
    expect(furnitureSizeChecks([drawers])).toEqual([]);
  });
  it('exportChecks junta nombres y tamaños, con el nombre de la ventana',()=>{
    const list=furniture([carcass('10',0),group('20','Grupo#4',[part('20/1','Piso',box(4613,3392,18))])]);
    const checks=exportChecks([{id:'10',name:'M01 Bajo'},{id:'20',name:'Ambiente'}],list);
    expect(checks.map(c=>[c.kind,c.furnitureIds])).toEqual([['size',['20']]]);
    expect(checks[0].text.startsWith('«Ambiente» mide')).toBe(true);
    expect(checksSummary(checks).endsWith('Revisalo en Muebles.')).toBe(true);
    expect(exportChecks([{id:'1',name:'Grupo#1'}]).map(c=>c.kind)).toEqual(['generic']);
  });
});
