import {describe,expect,it} from 'vitest';
import {MEASURE_DEFAULTS,measureIssues,splitLeaves,type MeasureLimits} from '../sketchup_offline/ui/measureRules';
import {board,furnitureOf,place} from './fixtures/armadoFixture';
import type {RawNode} from '../lib/model';

// 0.8.70 · En cuántas hojas partir una puerta ancha. Muebles SINTÉTICOS: X ancho, Y profundidad con el frente en −Y, Z arriba.
const only=(gap:number|null=null,door=600):MeasureLimits=>({...MEASURE_DEFAULTS,span:null,bay:null,module:null,thicknesses:null,gap,door});
const body=(wide:number):RawNode[]=>[board('M/li','Lateral',[18,562,720],[0,0,0]),board('M/ld','Lateral',[18,562,720],[wide-18,0,0]),board('M/p','Piso',[wide-36,562,18],[18,0,0]),board('M/t','Techo',[wide-36,562,18],[18,0,702])];
const door=(id:string,wide:number,x:number)=>board(`M/${id}`,'Puerta',[wide,18,714],[x,-18,3]);
const of=(children:RawNode[],limits=only(),transform=place.recto)=>measureIssues(furnitureOf('M','Mueble M1',children,transform),limits).filter(i=>i.rule==='door').map(i=>`${i.ids.map(id=>id.split('/').pop()).join('+')}: ${i.text}`);

describe('puerta ancha: cuántas hojas y de qué ancho',()=>{
  it('la menor cantidad que entra en el límite, descontando la luz entre hojas',()=>{
    expect(splitLeaves(1650,600,3)).toEqual({count:3,leaf:548});
    expect(splitLeaves(1203,600,3)).toEqual({count:2,leaf:600});expect(splitLeaves(1204.5,600,3)).toEqual({count:3,leaf:399.5});
    expect(splitLeaves(1000,600,0)).toEqual({count:2,leaf:500});
  });
  it('una sola hoja de 1650 va en 3, con un divisor para la del medio',()=>{
    // 0.8.72: también en un bajo de 714 de alto. Solo una puerta baja (hasta 500) más ancha que alta se toma como que abre hacia arriba.
    expect(of([...body(1656),door('a',1650,3)])).toEqual(['a: 1650 de ancho de hoja; hasta 600. Van 3 de 548, con un divisor para la del medio']);
    expect(of([...body(956),door('a',950,3)])).toEqual(['a: 950 de ancho de hoja; hasta 600. Van 2 de 473,5']);
    expect(of([...body(906),board('M/a','Puerta',[900,18,396],[3,-18,3])])).toEqual([]);
    const tall=board('M/a','Puerta',[1650,18,1400],[3,-18,3]);
    expect(of([...body(1656),tall])).toEqual(['a: 1650 de ancho de hoja; hasta 600. Van 3 de 548, con un divisor para la del medio']);
  });
  it('dos hojas de 825 que se encuentran sin divisor se reparten juntas; con un divisor detrás, cada hueco por su lado',()=>{
    const pair=[door('a',825,0),door('b',825,828)];
    for(const transform of [place.recto,...Object.values(place)])expect(of([...body(1653),...pair],only(),transform)).toHaveLength(1);
    expect(of([...body(1653),...pair])).toEqual(['a+b: 825 de ancho de hoja; hasta 600. Entre las 2 (1653), van 3 de 549, con un divisor para la del medio']);
    expect(of([...body(1653),...pair,board('M/d','Divisor',[18,562,684],[817.5,0,18])])).toEqual(['a+b: 825 de ancho de hoja; hasta 600. Van 2 de 411']);
    // Separadas por otro frente no son el mismo hueco.
    expect(of([...body(2000),door('a',825,0),door('c',300,828),door('b',825,1131)])).toEqual(['a+b: 825 de ancho de hoja; hasta 600. Van 2 de 411']);
  });
  it('usa la luz entre frentes del taller; sin ella, 3',()=>{
    expect(of([...body(828),door('a',825,1)],only(5))[0]).toContain('Van 2 de 410');
    expect(of([...body(828),door('a',825,1)],only(null))[0]).toContain('Van 2 de 411');
  });
});
