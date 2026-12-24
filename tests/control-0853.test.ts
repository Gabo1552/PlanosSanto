import {describe,expect,it} from 'vitest';
import type {RawNode} from '../lib/model';
import {controlText,groupOut,missingPieces,missingText,outsideModel,pieceControl} from '../sketchup_offline/ui/modelControl';
import {forgetReturned,goneText,rememberLost,unsavedLostText,withReturned,type Lost} from '../sketchup_offline/ui/lostFurniture';

// 0.8.53 · Que no falte ninguna pieza: la cuenta entre el modelo, la guía y el TXT. Números calculados a mano.
const node=(id:string,name:string,children:RawNode[]=[],visible=true):RawNode=>({id,name,kind:children.length?'group':'component',tag:'',children,errors:[],
  mesh:children.length?undefined:{positions:[],indices:[]},metadata:{effectiveVisible:visible}} as unknown as RawNode);
const cabinet=(id:string,name:string,pieces:number,visible=true)=>node(id,name,Array.from({length:pieces},(_,i)=>node(`${id}/${i+1}`,`Pieza ${i+1}`)),visible);
const guide=(roots:RawNode[],...ids:string[])=>roots.filter(root=>ids.includes(root.id)).map(root=>({id:root.id,name:root.name,pieces:root.children.map(piece=>({id:piece.id,name:piece.name}))}));
const missing=(roots:RawNode[],...ids:string[])=>{const inside=guide(roots,...ids);return outsideModel(roots,new Set(inside.flatMap(f=>f.pieces.map(p=>p.id))),new Set(ids));};
const rowsOf=(roots:RawNode[],...ids:string[])=>guide(roots,...ids).flatMap(f=>f.pieces.map(p=>({id:p.id,detail:`${f.name} ${p.name}`})));
const board=(rowIds:string[],patch={})=>({rowIds,problems:[],blocker:null,...patch});

describe('muebles del modelo fuera de la guía',()=>{
  it('uno, tres y cuarenta',()=>{
    const one=[cabinet('1','Bajo',7)];
    expect(missing(one,'1')).toEqual([]);expect(missingText([])).toBe('');
    const three=[...one,cabinet('2','Alacena',3),cabinet('3','Torre',5)];
    expect(missingText(missing(three,'2','3'))).toBe('Falta 1 mueble del modelo: Bajo (7 piezas).');
    expect(missingText(missing(three,'2'))).toBe('Faltan 2 muebles del modelo: Bajo (7 piezas) y Torre (5 piezas).');
    const forty=Array.from({length:40},(_,i)=>cabinet(String(i+1),`Mueble ${i+1}`,3));
    expect(missingText(missing(forty,'1'))).toBe('Faltan 39 muebles del modelo: Mueble 2 (3 piezas), Mueble 3 (3 piezas), Mueble 4 (3 piezas) y 36 más.');
  });
  it('las piezas sueltas van aparte y un oculto se dice',()=>{
    const roots=[cabinet('1','Bajo',7),cabinet('2','Prueba',1,false),node('3','Regla'),node('4','Taco')];
    expect(missingText(missing(roots,'1'))).toBe('Falta 1 mueble del modelo: Prueba (1 pieza, oculto). Además, 2 piezas sueltas: Regla y Taco.');
    expect(missingText(missing(roots,'1','2'))).toBe('Hay 2 piezas sueltas fuera de los muebles: Regla y Taco.');
  });
  it('un ambiente con un solo mueble elegido nombra los otros, no el ambiente',()=>{
    const room=node('9','Cocina',[cabinet('9/1','Bajo',7),cabinet('9/2','Alacena',3)]);
    const covered=new Set(room.children[0].children.map(piece=>piece.id));
    expect(outsideModel([room],covered,new Set(['9/1'])).map(item=>[item.id,item.kind,item.pieces.length])).toEqual([['9/2','furniture',3]]);
    // Sin ninguno elegido, falta el ambiente entero: una sola línea.
    expect(outsideModel([room],new Set()).map(item=>[item.id,item.pieces.length])).toEqual([['9',10]]);
  });
  it('una pieza nueva dentro de un mueble de la guía no es un mueble que falta',()=>{
    const roots=[cabinet('1','Bajo',3)],covered=new Set(['1/1','1/2']);
    expect(outsideModel(roots,covered,new Set(['1'])).map(item=>item.kind)).toEqual(['inside']);expect(missingText(outsideModel(roots,covered,new Set(['1'])))).toBe('');
  });
});

describe('control de piezas de Maderera',()=>{
  it('33 piezas: 27 en el TXT y 6 afuera, cada una con su mueble y su motivo',()=>{
    // Bajo 20 + Torre 10 en la guía; Alacena (2) sin tildar y una regla suelta: 20+10+2+1 = 33.
    const roots=[cabinet('1','Bajo',20),cabinet('2','Torre',10),cabinet('3','Alacena',2),node('4','Regla')],rows=rowsOf(roots,'1','2'),ids=rows.map(row=>row.id);
    // De las 30 filas: una sin placa, una no rectangular, una excluida → 27 en la placa.
    const control=pieceControl({rows,boards:[board(ids.slice(0,27))],outside:[{id:ids[27],reason:'no_board'},{id:ids[28],reason:'not_rectangular'},{id:ids[29],reason:'excluded'}]},{roots,furniture:guide(roots,'1','2')});
    expect([control.total,control.inTxt,control.out.length]).toEqual([33,27,6]);
    expect(controlText(control)).toBe('33 piezas en el modelo: 27 en el TXT y 6 afuera.');
    expect(control.out.map(item=>[item.furniture,item.reason])).toEqual([['Torre','Sin placa'],['Torre','No rectangular'],['Torre','Excluida'],['Alacena','Mueble fuera de la guía'],['Alacena','Mueble fuera de la guía'],['—','Pieza suelta']]);
    expect(missingPieces(6)).toBe('Faltan 6 piezas: no van en ningún TXT.');expect(missingPieces(1)).toBe('Falta 1 pieza: no va en ningún TXT.');expect(missingPieces(0)).toBe('');
  });
  it('sin nada afuera, una línea corta',()=>{
    const roots=[cabinet('1','Bajo',33)],rows=rowsOf(roots,'1'),all=(n:number)=>{const some=[cabinet('1','Bajo',n)];return pieceControl({rows:rowsOf(some,'1'),boards:[board(rowsOf(some,'1').map(row=>row.id))],outside:[]},{roots:some,furniture:guide(some,'1')});};
    expect(controlText(pieceControl({rows,boards:[board(rows.map(row=>row.id))],outside:[]},{roots,furniture:guide(roots,'1')}))).toBe('33 piezas en el modelo, las 33 en el TXT.');
    expect(controlText(all(1))).toBe('1 pieza en el modelo, en el TXT.');
  });
  it('una placa frenada deja afuera todas sus piezas; un motivo que no se conoce igual se cuenta',()=>{
    const roots=[cabinet('1','Bajo',5)],rows=rowsOf(roots,'1'),ids=rows.map(row=>row.id);
    const control=pieceControl({rows,boards:[board(ids.slice(0,2),{problems:[{id:ids[0],reasons:['La pieza no entra en la placa de 2.600 × 1.830 mm.']}]}),board([ids[2]],{blocker:'Esta placa lleva 3 cantos distintos.'})],
      outside:[{id:ids[3],reason:'nuevo' as 'no_board'}]} as unknown as Parameters<typeof pieceControl>[0],{roots,furniture:guide(roots,'1')});
    expect(control.out.map(item=>item.reason)).toEqual(['No entra en la placa','Otra pieza frena el TXT de su placa','Su placa lleva más de dos cantos o tiene un problema','Fuera de las placas','Fuera de las placas']);
    expect([control.total,control.inTxt]).toEqual([5,0]);
  });
  it('los números cierran aunque la guía y el modelo se hayan leído en momentos distintos',()=>{
    const roots=[cabinet('1','Bajo',3),cabinet('2','Alacena',2)],rows=[...rowsOf(roots,'1').slice(0,2),{id:'7/1',detail:'Ya borrada'}];
    const control=pieceControl({rows,boards:[board(rows.map(row=>row.id))],outside:[]},{roots,furniture:guide(roots,'1')});
    // 3 en el TXT + 1 nueva en Bajo + 2 de Alacena = 6.
    expect([control.total,control.inTxt,control.out.length]).toEqual([6,3,3]);expect(control.out[0].reason).toBe('Falta actualizar desde el modelo');
  });
  it('la lista junta las iguales',()=>{
    const same={name:'Lateral',furniture:'Bajo',reason:'Sin placa'};
    expect(groupOut([{id:'1',...same},{id:'2',...same},{id:'3',...same,reason:'Excluida'}]).map(row=>[row.reason,row.count])).toEqual([['Sin placa',2],['Excluida',1]]);
  });
});

describe('un mueble que desaparece y vuelve',()=>{
  const win={orphans:{},edited:false,names:{},renumbered:new Set<string>()};
  it('entra otra vez en su lugar, salvo que ya esté dentro de otro elegido',()=>{
    const lost:Lost=new Map();rememberLost(lost,['1','2','3'],new Set(['1','3','9']),win,[]);
    expect([...lost.keys()]).toEqual(['2']);
    expect(withReturned(['1','3'],new Set(['1','2','3']),lost)).toEqual({chosen:['1','2','3'],back:['2']});
    expect(withReturned(['1','3'],new Set(['1','3']),lost)).toEqual({chosen:['1','3'],back:[]});
    lost.set('8/1',{name:'Interno',index:0,unsaved:false});
    expect(withReturned(['8'],new Set(['8','8/1']),lost).chosen).toEqual(['8']);
    // Ya visto de nuevo en el modelo, no vuelve a entrar si después se lo destilda.
    forgetReturned(lost,new Set(['1','2','3']));expect([...lost.keys()]).toEqual(['8/1']);
  });
  it('los avisos nombran el mueble y dicen qué pasa con lo editado',()=>{
    const item={name:'Bajo M01',index:0,unsaved:true};
    expect(goneText([{...item,unsaved:false}])).toBe('«Bajo M01» ya no está en el modelo. Si vuelve, entra solo.');
    expect(goneText([item,{...item,name:'Alacena'}])).toBe('«Bajo M01» y «Alacena» ya no están en el modelo. Si vuelven, entran solos con lo que editaste.');
    expect(unsavedLostText([item])).toBe(' Lo que editaste en «Bajo M01» no se guardó: ya no está en el modelo. Sigue en esta ventana por si vuelve.');
    expect(unsavedLostText([{...item,told:true}])).toBe('');
  });
});
