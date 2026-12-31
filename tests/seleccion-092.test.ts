import {describe,expect,it} from 'vitest';
import {box} from '../lib/demo';
import {identity,type RawNode} from '../lib/model';
import {NOTHING_PICKED,nextPicked,offerScopeText,othersOf,scopeOf,scopeOffer,selectionTargets,wholeModel} from '../sketchup_offline/ui/selectionScope';

// 0.9.2 · Se trabaja con lo seleccionado en SketchUp; sin nada seleccionado, con todo el modelo. Datos SINTÉTICOS.
const piece=(id:string):RawNode=>({id,name:`Pieza ${id}`,kind:'component',definition:id,transform:identity(),mesh:box(10,10,10),children:[]});
const group=(id:string,name:string,children:RawNode[]):RawNode=>({id,name,kind:'group',transform:identity(),children});
const roots:RawNode[]=[
  group('1','Bajo',[piece('1/11'),group('1/12','Cajón',[piece('1/12/5')])]),group('2','Alacena',[piece('2/21')]),
  group('3','Ambiente',[group('3/31','Placard',[piece('3/31/7')]),group('3/32','Cómoda',[piece('3/32/8')])]),piece('4'),group('5','Vacío',[]),
];
const at=(paths:string[],entered?:string[],inside=false)=>nextPicked(NOTHING_PICKED,paths,entered,inside);

describe('qué muebles son una selección',()=>{
  it('sin nada seleccionado, todo el modelo; con algo, solo eso',()=>{
    expect(wholeModel(roots)).toEqual(['1','2','3']);
    expect(scopeOf([],roots)).toEqual(['1','2','3']);expect(scopeOf(['2'],roots)).toEqual(['2']);expect(scopeOf(['3/31'],roots)).toEqual(['3/31']);
    // Un grupo vacío, un texto o algo que no se analizó no son muebles.
    expect(scopeOf(['5','99'],roots)).toEqual(['1','2','3']);
  });
  it('una pieza de adentro es el mueble que la contiene; una suelta, ella misma; un grupo y su contenido no van juntos',()=>{
    expect(selectionTargets(['1/11'],roots).ids).toEqual(['1']);expect(selectionTargets(['4'],roots).ids).toEqual(['4']);
    expect(selectionTargets(['1','1/12','1/11','2'],roots).ids).toEqual(['1','2']);
    expect(selectionTargets(['1/12/5'],roots,['1'])).toEqual({ids:['1'],own:true});
    expect(selectionTargets(['1/12/5'],roots,['2'])).toEqual({ids:['1/12'],own:false});
  });
  it('lo que quedó afuera a propósito, en el nivel más alto',()=>{
    expect(othersOf(roots,['2'])).toEqual(['1','3','4','5']);expect(othersOf(roots,['3/31','1'])).toEqual(['2','3/32','4','5']);
  });
});

describe('aviso con una guía armada',()=>{
  it('otra selección se ofrece; la misma, en cualquier orden, no',()=>{
    expect(scopeOffer(at(['2']),roots,['1'])).toEqual({kind:'selection',ids:['2'],extra:true});
    expect(scopeOffer(at(['1']),roots,['1','2'])).toEqual({kind:'selection',ids:['1'],extra:false});
    expect(scopeOffer(at(['1/12']),roots,['1'])).toEqual({kind:'selection',ids:['1/12'],extra:false});
    expect(scopeOffer(at(['2','1']),roots,['1','2'])).toBeUndefined();
    expect(scopeOffer(at(['2']),roots,[])).toBeUndefined();
  });
  it('mirar una pieza de un mueble de la guía no es seleccionar otra cosa',()=>{
    expect(scopeOffer(at(['1/11']),roots,['1','2'])).toBeUndefined();expect(scopeOffer(at(['3/31/7']),roots,['3'])).toBeUndefined();
    expect(scopeOffer(at(['1/11','3/31']),roots,['1'])).toEqual({kind:'selection',ids:['1','3/31'],extra:false});
  });
  it('sin nada seleccionado ofrece todo el modelo solo al entrar, y no con un grupo abierto',()=>{
    const all=wholeModel(roots);
    expect(scopeOffer(at([],all),roots,['1'])).toEqual({kind:'all',ids:['1','2','3']});
    expect(scopeOffer(at([],all),roots,['3','2','1'])).toBeUndefined();
    // La guía tenía todo al entrar y después se dibujó otro mueble.
    expect(scopeOffer(at([],['1','2']),roots,['1','2'])).toBeUndefined();
    expect(scopeOffer(at([]),roots,['1'])).toBeUndefined();expect(scopeOffer(at([],all,true),roots,['1'])).toBeUndefined();
    expect(scopeOffer(at(['99'],all),roots,['1'])).toBeUndefined();
  });
  it('«Seguir con esta guía» vale hasta que se selecciona otra cosa',()=>{
    const kept={...at(['2']),kept:true};
    expect(scopeOffer(kept,roots,['1'])).toBeUndefined();expect(nextPicked(kept,['2'],wholeModel(roots)).kept).toBe(true);
    expect(scopeOffer(nextPicked(kept,['3']),roots,['1'])).toEqual({kind:'selection',ids:['3'],extra:true});
  });
  it('dice qué se seleccionó y de qué es la guía',()=>{
    expect(offerScopeText({kind:'selection',ids:['2','3/31']},roots,['Bajo'])).toBe('Seleccionaste algo distinto en SketchUp: «Alacena» y «Placard». La guía es de «Bajo».');
    expect(offerScopeText({kind:'all',ids:['1','2','3']},roots,['A','B','C','D'])).toBe('No hay nada seleccionado en SketchUp. La guía es de «A», «B» y 2 más.');
  });
});
