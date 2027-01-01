import {describe,expect,it} from 'vitest';
import type {RawNode} from '../lib/model';
import {controlText,groupOut,pieceControl} from '../sketchup_offline/ui/modelControl';
import {hardwareApart,hardwarePiece} from '../sketchup_offline/ui/hardwarePieces';

// 0.9.4 · Los herrajes dibujados no van a la maderera y no son una falta. En la duda, la pieza sigue en «Sin placa». Medidas SINTÉTICAS, en mm.
describe('qué pieza dibujada es un herraje',()=>{
  it('tiradores, rieles, LED, barrales, bisagras, correderas, pistones, cerraduras y patas',()=>{
    for(const [name,dims] of [['Tirador',[158,30,10]],['Tirador negro cc 128',[158,30,10]],['Barra tirador larga',[300,12,12]],['Manija',[128,35,12]],['Placard M01 Tirador',[158,30,10]],['Tirador 2',[600,30,10]],['Tirador aluminio',[600,40,18]],
      ['Riel superior',[1764,40,30]],['Riel inferior',[1764,40,30]],['Perfil LED',[1764,17,8]],['Perfil LED aluminio',[1764,60,18]],['Tira LED',[1764,10,2]],['Barral',[1764,25,25]],['Barral oval',[900,30,15]],['Perfil gola superior',[464,72,26]],
      ['Bisagra oculta',[40,40,30]],['Par de bisagras',[110,50,45]],['Corredera telescópica 450',[450,45,12]],['Pistón a gas',[245,20,20]],['Cerradura',[24,20,20]],['Pata regulable',[150,60,60]]] as [string,number[]][])
      expect(hardwarePiece(name,dims),`${name} ${dims.join('×')}`).toBe(true);
  });
  it('una pieza de placa con nombre parecido no sale del pedido',()=>{
    for(const [name,dims] of [['Zócalo para LED',[900,80,18]],['Tapa de tirador',[600,80,18]],['Tapa tirador',[158,30,10]],['Gola',[900,70,18]],['Perfil gola superior',[900,70,18]],['Gola melamina',[900,70,26]],['Banquina',[900,100,18]],['Banquina M01',[900,100,18]],
      ['Tirador',[600,60,18]],['Tirador melamina',[600,30,10]],['Tirador MDF',[300,40,12]],['Tirador',[600,40,18]],['Frente con tirador',[596,140,18]],['Puerta tirador',[700,400,18]],['Estante LED',[900,300,18]],['Lateral con barral',[2400,600,18]],['Travesaño riel',[900,60,18]],['Cenefa para riel',[900,100,18]],['Riel',[900,80,18]],
      ['Hoja corredera',[2300,900,18]],['Corredera',[2300,900,18]],['Base bisagra',[600,100,18]],['Refuerzo bisagra',[200,100,18]],['Panel LED',[900,600,18]],['Fte tirador',[596,140,18]],['Patas',[720,80,18]],['Perfil',[900,80,18]],['Soporte barral',[100,60,18]],['LED',[900,300,18]],['Lateral',[700,560,18]],['',[700,560,18]]] as [string,number[]][])
      expect(hardwarePiece(name,dims),`${name} ${dims.join('×')}`).toBe(false);
  });
});

const PIECES:[string,string,[number,number,number]][]=[['1/1','Lateral',[700,560,18]],['1/2','Lateral',[700,560,18]],['1/3','Tirador',[158,30,10]],['1/4','Tirador',[158,30,10]],['1/5','Barral',[564,25,25]],['1/6','Zócalo para LED',[564,80,18]]];
const model={roots:[{id:'1',name:'Bajo',children:PIECES.map(([id,name])=>({id,name,children:[],mesh:{positions:[],indices:[]}}))}] as unknown as RawNode[],
  furniture:[{id:'1',name:'Bajo',pieces:PIECES.map(([id,name,dimensions])=>({id,name,dimensions}))}]};
const board=(key:string,rowIds:string[],thicknessInList=true)=>({key,rowIds,thicknessInList,problems:[],blocker:null});
const rows=PIECES.map(([id,name])=>({id,detail:name}));
describe('Maderera',()=>{
  it('los herrajes se cuentan aparte y la cuenta cierra',()=>{
    // 6 piezas: 2 laterales en el TXT, 2 tiradores y 1 barral son herrajes, y el zócalo sigue sin placa.
    const data=hardwareApart({plan:{rows},boards:[board('b|18',['1/1','1/2'])],outside:['1/3','1/4','1/5','1/6'].map(id=>({id,detail:PIECES.find(p=>p[0]===id)![1],reason:'no_board' as const}))},model);
    expect(data.outside.map(item=>[item.id,item.reason])).toEqual([['1/3','hardware'],['1/4','hardware'],['1/5','hardware'],['1/6','no_board']]);
    const control=pieceControl({rows,boards:data.boards,outside:data.outside} as never,model);
    expect([control.total,control.inTxt,control.hardware,control.out.length]).toEqual([6,2,3,1]);
    expect(groupOut(control.out).map(row=>[row.name,row.reason])).toEqual([['Zócalo para LED','Sin placa']]);
    expect(controlText(control)).toBe('6 piezas en el modelo: 2 en el TXT, 3 herrajes y 1 afuera.');
    expect(controlText({total:5,inTxt:2,hardware:3,out:[]})).toBe('5 piezas en el modelo: 2 en el TXT y 3 herrajes, que no van a la maderera.');
    expect(controlText({total:3,inTxt:2,hardware:1,out:[]})).toBe('3 piezas en el modelo: 2 en el TXT y 1 herraje, que no va a la maderera.');
  });
  it('un tirador pintado con una placa de otro espesor no es un TXT; con una pieza real en esa placa, queda como está',()=>{
    const only=hardwareApart({plan:{rows},boards:[board('b|18',['1/1','1/2']),board('b|10',['1/3','1/4'],false)],outside:[]},model);
    expect(only.boards.map(item=>item.key)).toEqual(['b|18']);expect(only.skip).toEqual(['b|10']);expect(only.outside.map(item=>[item.id,item.detail,item.reason])).toEqual([['1/3','Tirador','hardware'],['1/4','Tirador','hardware']]);
    expect(hardwareApart({plan:{rows},boards:[board('b|10',['1/3','1/6'],false)],outside:[]},model).skip).toEqual([]);
    // Del espesor de la ficha es una tira de esa placa.
    expect(hardwareApart({plan:{rows},boards:[board('b|10',['1/3'])],outside:[]},model).skip).toEqual([]);
  });
  it('lo excluido a mano y lo que no está en la guía no cambian',()=>{
    const outside=[{id:'1/3',detail:'Tirador',reason:'excluded' as const},{id:'9/9',detail:'Tirador',reason:'no_board' as const}];
    expect(hardwareApart({plan:{rows},boards:[],outside},model).outside).toEqual(outside);
  });
});
