import {describe,expect,it} from 'vitest';
import type {CutlistEdge,CutlistPiece} from '../sketchup_offline/ui/cutlistModel';
import {edgeOutline} from '../sketchup_offline/ui/edgeOutline';
import {allSides,edgeRequest,firstBand,toggleSide,type EdgeDraft} from '../sketchup_offline/ui/edgeMenuModel';

// 0.8.62 · Menú de cantos de una fila: qué se pide a SketchUp según lo que se tocó.
const edge=(side:CutlistEdge['side'],catalogId?:string):CutlistEdge=>catalogId?{side,status:'catalog',lengthMm:1,catalogId,name:catalogId}:{side,status:'none',lengthMm:1};
const piece=(edges:CutlistEdge[],lengthMm=700,widthMm=450)=>({id:'a',ids:['a','b'],edges,lengthMm,widthMm,rectangular:true,edgeSides:{a:[[1,'max'],[1,'min'],[0,'min'],[0,'max']],b:[[1,'min'],[1,'max'],[0,'min'],[0,'max']]}}) as unknown as CutlistPiece;
const board=piece([edge('arr','blanco'),edge('aba'),edge('izq'),edge('der')]),outline=edgeOutline([700,450,18],board);

describe('Menú de cantos',()=>{
  it('tocar pone el canto elegido, tocar otra vez lo saca, y volver a lo del modelo no es un cambio',()=>{
    let draft:EdgeDraft=toggleSide({},outline,'left','roble');expect(draft).toEqual({left:'roble'});
    draft=toggleSide(draft,outline,'left','roble');expect(draft).toEqual({});
    draft=toggleSide(draft,outline,'top','blanco');expect(draft).toEqual({top:''});
    draft=toggleSide(draft,outline,'top','blanco');expect(draft).toEqual({});
    expect(toggleSide({},outline,'top','')).toEqual({top:''});expect(toggleSide({},outline,'left','')).toEqual({});
  });
  it('los 4 lados de una vez cambian solo los que hacen falta',()=>{
    expect(allSides({},outline,'blanco')).toEqual({bottom:'blanco',left:'blanco',right:'blanco'});
    expect(allSides({left:'roble'},outline,'')).toEqual({top:''});
  });
  it('cada pieza manda sus propias caras: la copia puede estar espejada',()=>{
    const draft:EdgeDraft={top:'',right:'roble'};
    expect(edgeRequest(board,'a',outline,draft,false)).toEqual({scope:'all',targets:[{pieceId:'a',sides:[{axis:1,bound:'max',catalogId:null},{axis:0,bound:'max',catalogId:'roble'}]}]});
    expect(edgeRequest(board,'b',outline,draft,true)).toMatchObject({scope:'unique',targets:[{pieceId:'b',sides:[{axis:1,bound:'min'},{axis:0,bound:'max'}]}]});
    expect(edgeRequest(board,'a',outline,{},false)).toBeUndefined();expect(edgeRequest(board,'otra',outline,draft,false)).toBeUndefined();
  });
  it('si el largo del corte es el ancho de la fila, los lados se corresponden igual',()=>{
    const turned=piece([edge('arr'),edge('aba'),edge('izq','blanco'),edge('der')],450,700),shown=edgeOutline([700,450,18],turned);
    expect(shown.sides.top).toBe('edge');
    expect(edgeRequest(turned,'a',shown,{top:'roble',left:'blanco'},false)!.targets[0].sides).toEqual([{axis:0,bound:'min',catalogId:'roble'},{axis:1,bound:'max',catalogId:'blanco'}]);
  });
  it('abre con el canto que ya tiene la pieza, o el primero del proyecto',()=>{
    const items=[{catalogId:'aluminio',name:'Aluminio'},{catalogId:'blanco',name:'Blanco'},{catalogId:'roble',name:'Roble',project:true}];
    expect(firstBand(outline,items)).toBe('blanco');
    const bare=edgeOutline([700,450,18],piece([edge('arr'),edge('aba'),edge('izq'),edge('der')]));
    expect([firstBand(bare,items),firstBand(bare,items.slice(0,1)),firstBand(bare,[])]).toEqual(['roble','aluminio','']);
  });
});
