import {describe,expect,it} from 'vitest';
import {Matrix4} from 'three';
import {box,demoDocument} from '../lib/demo';
import {withModuleInName,withNaming} from '../lib/naming';
import {identity,importDocument,type Furniture,type RawNode} from '../lib/model';
import {pieceRows} from '../lib/pieceGroups';
import {applyProposals,dismissRows,finalName,issueTexts,proposalIssues,recalculate,rowSuggestions,startProposals,withRow} from '../sketchup_offline/ui/inlineNames';
import {edgeNamesText,edgeOutline,edgesByPiece} from '../sketchup_offline/ui/edgeOutline';
import {chooserLists,chosenIn,furnitureToOpen} from '../sketchup_offline/ui/chooserLists';
import type {CutlistEdge,CutlistPiece} from '../sketchup_offline/ui/cutlistModel';

// 0.8.43 · Muebles: propuestas de nombres en la tabla, lista de elección partida y cantos por pieza. Datos SINTÉTICOS.
const front={upAxis:2,frontAxis:1,frontSign:-1,confirmed:true};
function board(id:string,definition:string,size:[number,number,number],pos:[number,number,number]):RawNode{
  return {id,name:'',kind:'component',definition,transform:new Matrix4().makeTranslation(...pos).toArray(),mesh:box(...size),children:[]};
}
function placard(groupIdentical=false):Furniture{
  const doc=structuredClone(demoDocument);doc.furniture=[{id:'placard',name:'M01 Placard',kind:'group',transform:identity(),children:[
    board('lat-a','def-lat',[18,450,700],[0,0,0]),board('lat-b','def-lat',[18,450,700],[782,0,0]),
    board('piso','def-piso',[764,450,18],[18,0,0]),board('tapa','def-tapa',[764,450,18],[18,0,682]),
    board('est','def-est',[764,430,18],[18,10,330]),
  ]}];
  const f=importDocument(doc,'demo').furniture[0];
  return {...f,groupIdentical};
}
const byBase=(f:Furniture,state=startProposals(f,front))=>Object.fromEntries(rowSuggestions(f,front,state).map(s=>[s.ids.join('+'),[s.base,s.confidence,state.chosen[s.ids[0]]??null]]));

describe('Propuestas de nombres en la tabla de Muebles',()=>{
  it('una propuesta por fila de la tabla: geométricas completas, ambiguas para revisar',()=>{
    const f=placard(),rows=byBase(f);
    expect(Object.keys(rows)).toEqual(pieceRows(f).map(row=>row.memberIds.join('+')));
    const values=Object.values(rows);
    expect(values.filter(([,confidence])=>confidence==='high').every(([base,,chosen])=>chosen===base)).toBe(true);
    expect(values.filter(([,confidence])=>confidence!=='high').every(([,,chosen])=>chosen===null)).toBe(true);
    expect(values.map(([base])=>base)).toEqual(expect.arrayContaining(['Lateral','Piso','Tapa']));
  });
  it('con «Agrupar componentes iguales» la fila agrupada recibe una sola propuesta para todas sus piezas',()=>{
    const f=placard(true),suggestions=rowSuggestions(f,front,startProposals(f,front));
    const laterals=suggestions.find(s=>s.ids.length===2)!;
    expect(laterals.base).toBe('Lateral');expect(pieceRows(f).find(row=>row.id===laterals.ids[0])!.memberIds).toEqual(laterals.ids);
    const applied=applyProposals(f,'VF',front,[laterals],withRow({},laterals,'Lateral placard'));
    expect(applied.naming!.bases.filter(b=>laterals.ids.includes(b.id)).map(b=>b.base)).toEqual(['Lateral placard','Lateral placard']);
  });
  it('aplicar escribe nombre, revisión y frente como «Confirmar y guardar nombres»; una fila vacía no se aplica',()=>{
    const f=placard(),state=startProposals(f,front),suggestions=rowSuggestions(f,front,state);
    const [first,second]=suggestions;
    const chosen=withRow(withRow(state.chosen,first,'Costado'),second,'  ');
    const result=applyProposals(f,'VF',front,suggestions,chosen);
    expect(result.naming!.reference).toEqual(front);
    expect(result.naming!.bases.find(b=>b.id===first.ids[0])!.base).toBe('Costado');
    expect(result.pieces.find(p=>p.id===first.ids[0])!.name).toBe('VF M01 Costado');
    expect(result.naming!.reviews).toEqual(expect.arrayContaining([{id:first.ids[0],proposed:first.proposed,base:'Costado'}]));
    expect(result.naming!.reviews!.some(r=>r.id===second.ids[0])).toBe(false);
    // Una pieza aplicada deja de proponerse (ya tiene revisión) salvo que se incluyan las que tienen nombre.
    expect(rowSuggestions(result,front,{includeNamed:false,dismissed:[]}).some(s=>s.ids.includes(first.ids[0]))).toBe(false);
    expect(rowSuggestions(result,front,{includeNamed:true,dismissed:[]}).some(s=>s.ids.includes(first.ids[0]))).toBe(true);
  });
  it('vacías y largas bloquean «Aplicar todas» con su motivo; el nombre final lleva obra y módulo',()=>{
    const f=placard(),state=startProposals(f,front),suggestions=rowSuggestions(f,front,state),[first,second]=suggestions;
    expect(finalName('VF','M01',' Lateral ')).toBe('VF M01 Lateral');expect(finalName('','M01','Lateral')).toBe('Lateral');
    const chosen=withRow(withRow(state.chosen,first,''),second,'x'.repeat(75));
    const issues=proposalIssues(chosen,suggestions,'VF','M01');
    expect(issues.empty.map(s=>s.ids[0])).toEqual([first.ids[0]]);expect(issues.long.map(s=>s.ids[0])).toEqual([second.ids[0]]);
    expect(issueTexts(issues)).toEqual(['Completá o descartá 1 propuesta vacía.','Acortá 1 propuesta: el nombre final supera 80 caracteres.']);
    expect(issueTexts(proposalIssues(state.chosen,suggestions,'VF','M01'))).toEqual([]);
  });
  it('otro frente recalcula las automáticas y conserva lo escrito a mano; descartar saca la fila',()=>{
    const f=placard(),state=startProposals(f,front),before=rowSuggestions(f,front,state),edited=before[0];
    const typed={...state,chosen:withRow(state.chosen,edited,'A mano')};
    const other={upAxis:2,frontAxis:0,frontSign:1,confirmed:true},after=rowSuggestions(f,other,typed);
    const next=recalculate(typed,before,after);
    expect(next.chosen[edited.ids[0]]).toBe('A mano');expect(next.notice).toContain('Se conservó 1 nombre editado');
    const left=dismissRows(next,[edited]);
    expect(left.chosen[edited.ids[0]]).toBeUndefined();expect(rowSuggestions(f,other,left).some(s=>s.ids[0]===edited.ids[0])).toBe(false);
  });
});

const edge=(side:CutlistEdge['side'],status:CutlistEdge['status'],name?:string):CutlistEdge=>({side,status,lengthMm:0,...(name?{name}:{})});
function cut(edges:CutlistEdge[],lengthMm=700,widthMm=450,extra:Partial<CutlistPiece>={}):CutlistPiece{
  return {id:'a',ids:['a','b'],code:'P01',codes:['P01'],name:'Lateral',furnitureId:'f',furnitureName:'F',quantity:2,lengthMm,widthMm,thicknessMm:18,rectangular:true,mirrored:false,material:null,sectionKey:'',edges,strips:[],grain:null,notes:[],...extra};
}
describe('Propuestas al agrupar componentes iguales con la tabla abierta',()=>{
  it('la fila agrupada toma un solo nombre y avisa si sus piezas tenían nombres distintos',()=>{
    const loose=placard(false),state=startProposals(loose,front),before=rowSuggestions(loose,front,state);
    const [a,b]=before.filter(s=>s.base==='Lateral');
    const typed={...state,chosen:withRow(withRow(state.chosen,a,'Lateral izq'),b,'Lateral der')};
    const grouped=placard(true),after=rowSuggestions(grouped,front,typed),row=after.find(s=>s.ids.includes(a.ids[0]))!;
    expect(row.ids).toEqual([a.ids[0],b.ids[0]]);
    const next=recalculate(typed,before,after);
    expect([next.chosen[a.ids[0]],next.chosen[b.ids[0]]]).toEqual(['Lateral izq','Lateral izq']);
    expect(next.notice).toContain('1 fila de componentes iguales tenía nombres distintos: quedó el de la primera pieza.');
    // Desagrupar devuelve una fila por pieza con el nombre que tenía la fila.
    const back=recalculate(next,after,rowSuggestions(loose,front,next));
    expect([back.chosen[a.ids[0]],back.chosen[b.ids[0]]]).toEqual(['Lateral izq','Lateral izq']);
  });
});

describe('Cantos de la pieza en la tabla',()=>{
  it('arriba y abajo son los largos (arr/aba), izquierda y derecha los anchos (izq/der)',()=>{
    const outline=edgeOutline([700,450,18],cut([edge('arr','catalog','Canto PVC blanco 22×0,45'),edge('aba','catalog','Canto PVC blanco 22×0,45'),edge('izq','none'),edge('der','none')]));
    expect(outline.sides).toEqual({top:'edge',bottom:'edge',left:'none',right:'none'});
    expect(outline.names).toEqual(['Canto PVC blanco 22×0,45']);
    expect(outline.label).toBe('Canto en: largo superior, largo inferior. Canto PVC blanco 22×0,45');
    expect(outline.width).toBe(48);expect(outline.height).toBe(30);
  });
  it('si el pedido giró la pieza (largo del corte = ancho de la fila) los lados se ubican por la medida',()=>{
    const outline=edgeOutline([700,450,18],cut([edge('arr','observed','Blanco'),edge('aba','none'),edge('izq','catalog','Roble'),edge('der','none')],450,700))!;
    expect(outline.sides).toEqual({left:'edge',right:'none',top:'edge',bottom:'none'});
    expect(outline.label).toBe('Canto en: largo superior, ancho izquierdo. Roble, Blanco');
  });
  const four=(status:CutlistEdge['status'],extra:Partial<CutlistEdge>={})=>(['arr','aba','izq','der'] as const).map(side=>({...edge(side,status),...extra}));
  it('la fila nunca queda muda: sin canto, sin leer o sin datos lo dicen; un lado sin leer se avisa sin inventar',()=>{
    expect(edgeOutline([700,450,18],cut(four('none')))).toMatchObject({label:'Sin canto',text:'Sin canto'});
    for(const piece of [cut(four('unknown')),cut(four('unknown',{reason:'scan'})),undefined,cut([])]){
      const outline=edgeOutline([700,450,18],piece);
      expect(outline.sides).toEqual({top:'unknown',bottom:'unknown',left:'unknown',right:'unknown'});expect(outline.text).toBe('Cantos sin leer');expect(outline.label).toBe('Cantos sin leer');
    }
    const partial=edgeOutline([700,450,18],cut([edge('arr','catalog','Blanco'),edge('aba','unknown'),edge('izq','none'),edge('der','none')]));
    expect(partial.sides.bottom).toBe('unknown');expect(partial.label).toBe('Canto en: largo superior. Blanco. Sin leer: largo inferior');
    // Piezas angostas: el alto del dibujo no baja de 12 px.
    expect(edgeOutline([2000,40,18],cut([edge('arr','none'),edge('aba','none'),edge('izq','none'),edge('der','none')],2000,40)).height).toBe(12);
  });
  it('0.8.48: lados sin pintar o del mismo material que la placa son «Sin canto»',()=>{
    expect(edgeOutline([700,450,18],cut(four('unknown',{reason:'unpainted'})))).toMatchObject({text:'Sin canto',label:'Sin canto'});
    expect(edgeOutline([700,450,18],cut(four('unknown',{reason:'same'}))).sides.top).toBe('none');
  });
  it('0.8.48: pintado con un material que no es de tipo canto: se marca para revisar, con su nombre',()=>{
    const outline=edgeOutline([700,450,18],cut([{...edge('arr','unknown'),reason:'untyped',paintedNames:['Blanco Nature']},edge('aba','none'),edge('izq','catalog','Roble'),edge('der','none')]));
    expect(outline.sides).toEqual({top:'review',bottom:'none',left:'edge',right:'none'});expect(outline.untyped).toEqual(['Blanco Nature']);
    expect(outline.text).toBe('Roble · Revisar: Blanco Nature');
    expect(outline.label).toBe('Canto en: ancho izquierdo. Roble. Revisar: largo superior, pintado con Blanco Nature (el material no es de tipo canto)');
  });
  it('0.8.48: el canto pintado de una pieza con calados se muestra; en una rectangular que Maderera no pudo tomar, se revisa',()=>{
    const edges=[{...edge('arr','unknown'),reason:'painted' as const,paintedNames:['Blanco']},...four('unknown',{reason:'unpainted'}).slice(1)];
    expect(edgeOutline([700,450,18],cut(edges,700,450,{rectangular:false}))).toMatchObject({text:'Blanco',sides:{top:'edge',bottom:'none'}});
    const review=edgeOutline([700,450,18],cut(edges));
    expect(review.sides.top).toBe('review');expect(review.untyped).toEqual([]);expect(review.label).toBe('Revisar: largo superior, pintado con Blanco (Maderera no pudo tomar el canto de ese lado)');
  });
  it('0.8.49: pintado con otra placa: Maderera lo toma sin canto, pero se marca para revisar',()=>{
    const outline=edgeOutline([700,450,18],cut([{...edge('arr','none'),reason:'board',paintedNames:['Roble']},...four('none').slice(1)]));
    expect(outline.sides).toEqual({top:'review',bottom:'none',left:'none',right:'none'});expect(outline.untyped).toEqual([]);
    expect(outline.text).toBe('Revisar: Roble');expect(outline.label).toBe('Revisar: largo superior, pintado con Roble (es una placa, no un canto)');
  });
  it('nombres abreviados con el texto completo aparte y mapa por id de cada pieza física',()=>{
    expect(edgeNamesText(['Canto PVC blanco 22×0,45','Canto roble natural 45×2'],20)).toEqual({full:'Canto PVC blanco 22×0,45 · Canto roble natural 45×2',short:'Canto PVC blanco 22…'});
    const map=edgesByPiece([cut([])]);expect(map.get('a')).toBe(map.get('b'));
  });
});

describe('Lista de elección: seleccionados arriba, el resto plegado; grupos y piezas sueltas',()=>{
  const leaf=(id:string,name:string):RawNode=>({id,name,kind:'component',transform:identity(),mesh:box(10,10,10),children:[]});
  const group=(id:string,name:string,children:RawNode[]):RawNode=>({id,name,kind:'group',transform:identity(),children});
  const roots=[group('1','Bajo mesada',[leaf('1/2','Lateral'),group('1/3','Cajón',[leaf('1/3/4','Frente')])]),group('5','Alacena',[leaf('5/6','Puerta')]),leaf('7','Estante suelto'),leaf('8','Tapa suelta')];
  it('lo fijado arriba no se repite en el resto; un hijo fijado sale de su grupo y muestra dónde está',()=>{
    const lists=chooserLists(roots,['5','1/3','8']);
    expect(lists.top.groups.map(item=>item.node.id)).toEqual(['1/3','5']);
    expect(lists.top.groups[0].context).toEqual(['Bajo mesada']);
    expect(lists.top.loose.map(item=>item.node.id)).toEqual(['8']);
    expect(lists.rest.groups.map(item=>item.node.id)).toEqual(['1']);
    expect(lists.rest.groups[0].node.children.map(child=>child.id)).toEqual(['1/2']);
    expect(lists.rest.loose.map(item=>item.node.id)).toEqual(['7']);expect(lists.restCount).toBe(2);
    expect(roots[0].children).toHaveLength(2);
  });
  it('sin nada fijado todo queda en el resto; cuenta los elegidos dentro del resto plegado',()=>{
    const lists=chooserLists(roots,[]);
    expect(lists.top.groups.length+lists.top.loose.length).toBe(0);expect(lists.restCount).toBe(4);
    expect(chosenIn(lists.rest,['1/3','7','99'])).toBe(2);
  });
});

describe('0.8.49: entrar a Muebles y módulo escrito a mano',()=>{
  it('lo marcado a mano se respeta; la guía guardada abre completa y suma lo seleccionado; sin nada elegido, la selección',()=>{
    expect(furnitureToOpen('hand',['1','2'],['3'])).toEqual(['1','2']);
    expect(furnitureToOpen('hand',[],['3'])).toEqual([]);
    expect(furnitureToOpen('guide',['1','2'],['2','3'])).toEqual(['1','2','3']);
    // Un grupo y su descendiente nunca se eligen juntos.
    expect(furnitureToOpen('guide',['1','2/4'],['1/5','2'])).toEqual(['1','2/4']);
    expect(furnitureToOpen('default',['1','2'],['2'])).toEqual(['2']);
  });
  it('el módulo escrito a mano cambia también el del nombre del mueble; sin módulo en el nombre no lo toca',()=>{
    const f={...placard(),name:'SB m7 Placard M7x'};
    expect(withModuleInName(f,'M08')).toMatchObject({name:'SB M08 Placard M7x',groupName:'SB M08 Placard M7x'});
    for(const code of ['','M','M7','X1'])expect(withModuleInName(f,code)).toBe(f);
    const plain={...f,name:'Placard'};expect(withModuleInName(plain,'M08')).toBe(plain);
    const next=withNaming(withModuleInName(f,'M08'),'SB','M08');
    expect(next.naming!.moduleCode).toBe('M08');expect(next.pieces[0].name).toMatch(/^SB M08 /);
  });
});
