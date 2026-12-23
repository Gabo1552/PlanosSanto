import {Matrix4} from 'three';
import {describe,expect,it} from 'vitest';
import {computeHardware,shapeSuggestions} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {buildObra} from '../sketchup_offline/ui/obra';
import {box} from '../lib/demo';
import {importDocument,type RawDocument,type RawNode} from '../lib/model';
import {cutPiece,data,project} from './fixtures/hardwareFixture';

// 0.8.39: herrajes por la forma. Lo elegido por pieza en Piezas (guardado en el modelo) manda sobre el nombre; las
// sugerencias usan la clasificación de Sugerencias de nombres con el frente confirmado. Muebles SINTÉTICOS.
const unnamed=()=>data().pieces.map(p=>p.id==='202/2'?{...p,name:'Tablero 2'}:p.id==='202/3'?{...p,name:'Tablero 3'}:p);

describe('Herrajes elegidos por pieza',()=>{
  it('una pieza elegida como puerta suma bisagras aunque su nombre no lo diga; «ninguno» saca una puerta por nombre',()=>{
    const pieces=unnamed().filter(p=>p.furnitureId==='202');
    expect(computeHardware({pieces},project()).lines).toEqual([]);
    const chosen=computeHardware({pieces},project(),[],{'202/2':'door','202/1':'none'});
    expect(chosen.lines.map(l=>[l.name,l.quantity])).toEqual([['Bisagra cazoleta 35 mm',5],['Tirador',1]]);
    expect(chosen.lines[0].sources.map(s=>[s.piece.name,s.ids])).toEqual([['Tablero 2',['202/2']]]);
    const named=data().pieces.filter(p=>p.furnitureId==='202');
    expect(computeHardware({pieces:named},project(),[],{'202/3':'none'}).lines.map(l=>[l.name,l.quantity])).toEqual([['Bisagra cazoleta 35 mm',5],['Tirador',1]]);
  });
  it('se elige por pieza física: en una fila de dos frentes, uno puede no llevar herrajes; «Del Caj» elegida cuenta aunque haya «Fte»',()=>{
    const pieces=data().pieces.filter(p=>p.furnitureId==='101');
    const result=computeHardware({pieces},project(),[],{'101/4':'none','101/5':'drawer'});
    expect(result.lines.map(l=>[l.name,l.quantity])).toEqual([['Par de correderas 500 mm',2],['Tirador',2]]);
    expect(result.lines[0].sources.map(s=>s.ids)).toEqual([['101/3'],['101/5']]);
  });
  it('los herrajes en 3D y el paquete de obra siguen lo elegido',()=>{
    const f=project().find(x=>x.id==='202')!,rows=unnamed().filter(p=>p.furnitureId==='202');
    const plan=planFurniture(f,rows,{},{'202/2':'door'});
    expect(plan.doors.map(d=>[d.pieceId,d.name,d.hinges])).toEqual([['202/2','Tablero 2',5]]);
    expect(plan.placements.filter(p=>p.kind==='hinge')).toHaveLength(5);
    const obra=buildObra({version:'0.8.39',exportedAt:'2026-11-27T12:00:00.000Z',data:{...data(),pieces:unnamed()},furniture:project(),roles:{'202/2':'door'}});
    expect(obra.muebles[1].herrajes?.map(h=>[h.nombre,h.cantidad,h.piezas])).toEqual([['Bisagra cazoleta 35 mm',5,['202/2']],['Tirador',1,['202/2']]]);
  });
});

describe('Sugerencias por la forma',()=>{
  it('sugiere las piezas paralelas al frente que no se llaman Puerta ni Fte, con la función que indica su forma',()=>{
    const {suggestions,unconfirmed}=shapeSuggestions(project(),unnamed());
    expect(unconfirmed).toEqual([]);
    expect(suggestions.map(s=>[s.piece.name,s.ids,s.role])).toEqual([['Tablero 2',['202/2'],'door'],['Tablero 3',['202/3'],'drawer']]);
    expect(suggestions[0].reason).toBe('Panel paralelo al frente; puerta, frente de cajón o revestimiento son alternativas.');
  });
  it('no sugiere lo que ya tiene nombre de herraje ni lo ya elegido (también «no lleva herrajes»)',()=>{
    expect(shapeSuggestions(project(),data().pieces).suggestions).toEqual([]);
    expect(shapeSuggestions(project(),unnamed(),{'202/2':'none','202/3':'door'}).suggestions).toEqual([]);
  });
  it('sin frente confirmado no adivina: avisa qué mueble falta confirmar',()=>{
    const furniture=project().map(f=>f.id==='202'?{...f,naming:{...f.naming!,reference:{...f.naming!.reference!,confirmed:false}}}:f);
    const {suggestions,unconfirmed}=shapeSuggestions(furniture,unnamed());
    expect(suggestions).toEqual([]);
    expect(unconfirmed).toEqual(['Placard']);
  });
  // Cajonera SINTÉTICA de 600: dos cajones armados como grupo (frente, contrafrente, laterales) y un frente suelto.
  const drawers=(names:Record<string,string>)=>{
    const at=(x:number,y:number,z:number)=>new Matrix4().makeTranslation(x,y,z);
    const node=(id:string,size:[number,number,number],p:[number,number,number]):RawNode=>({id,name:names[id]||'Tablero',kind:'component',definition:id,transform:at(...p).toArray(),mesh:box(...size),children:[]});
    const drawer=(id:string,z:number):RawNode=>({id,name:'Grupo',kind:'group',transform:at(0,0,z).toArray(),children:[
      node(`${id}/1`,[596,18,200],[2,-18,0]),node(`${id}/2`,[510,18,150],[45,432,25]),node(`${id}/3`,[18,450,150],[27,0,25]),node(`${id}/4`,[18,450,150],[555,0,25])]});
    const doc:RawDocument={version:1,units:'mm',name:'Cajonera SINTÉTICA',furniture:[{id:'7',name:'Cajonera',kind:'group',transform:at(0,0,0).toArray(),children:[
      node('7/1',[18,500,720],[0,0,0]),node('7/2',[18,500,720],[582,0,0]),drawer('7/3',20),drawer('7/4',240),node('7/5',[596,18,200],[2,-18,460])]}]};
    const furniture=importDocument(doc,'sketchup-ruby').furniture.map(f=>({...f,naming:{moduleCode:'',bases:[],reference:{upAxis:2 as const,frontAxis:1 as const,frontSign:-1 as const,confirmed:true}}}));
    const rows=furniture[0].pieces.map(p=>cutPiece([p.id],{name:names[p.id]||'Tablero',furnitureId:'7',furnitureName:'Cajonera'}));
    return (roles={})=>shapeSuggestions(furniture,rows,roles).suggestions.map(s=>[s.ids.join(','),s.role]);
  };
  it('0.8.49: no sugiere el contrafrente ni otra pieza de un cajón que ya tiene su frente; los demás cajones siguen',()=>{
    const suggest=drawers({'7/3/1':'Frente de cajón','7/3/2':'Contrafrente'});
    // 7/4 (sin nombres) y el frente suelto 7/5 se siguen sugiriendo; el cajón 7/3 ya está resuelto.
    expect(suggest()).toEqual([['7/4/1','drawer'],['7/4/2','drawer'],['7/5','drawer']]);
    // Al elegir el frente del otro cajón, su trasera deja de sugerirse.
    expect(suggest({'7/4/1':'drawer'})).toEqual([['7/5','drawer']]);
    // Con otro nombre la pieza de atrás tampoco se sugiere si el frente ya está.
    expect(drawers({'7/3/1':'Fte','7/4/1':'Frente cajón'})()).toEqual([['7/5','drawer']]);
  });
  // Módulo SINTÉTICO con cajones interiores en grupos propios (frente y trasera) detrás de un panel exterior.
  const inner=(outer:string,first:string,firstHeight=300)=>{
    const at=(x:number,y:number,z:number)=>new Matrix4().makeTranslation(x,y,z);
    const names:Record<string,string>={'8/3':outer,'8/4/1':first};
    const node=(id:string,size:[number,number,number],p:[number,number,number]):RawNode=>({id,name:names[id]||'Tablero',kind:'component',definition:id,transform:at(...p).toArray(),mesh:box(...size),children:[]});
    const drawer=(id:string,y:number,z:number,height:number):RawNode=>({id,name:'Grupo',kind:'group',transform:at(0,y,z).toArray(),children:[node(`${id}/1`,[550,18,height],[25,30,0]),node(`${id}/2`,[510,18,150],[45,470,25])]});
    const doc:RawDocument={version:1,units:'mm',name:'Módulo SINTÉTICO',furniture:[{id:'8',name:'Módulo',kind:'group',transform:at(0,0,0).toArray(),children:[
      node('8/1',[18,500,720],[0,0,0]),node('8/2',[18,500,720],[582,0,0]),node('8/3',[596,18,700],[2,-18,10]),drawer('8/4',0,30,firstHeight),drawer('8/5',30,360,300)]}]};
    const furniture=importDocument(doc,'sketchup-ruby').furniture.map(f=>({...f,naming:{moduleCode:'',bases:[],reference:{upAxis:2 as const,frontAxis:1 as const,frontSign:-1 as const,confirmed:true}}}));
    const rows=furniture[0].pieces.map(p=>cutPiece([p.id],{name:names[p.id]||'Tablero',furnitureId:'8',furnitureName:'Módulo'}));
    return shapeSuggestions(furniture,rows).suggestions.flatMap(s=>s.ids.map(id=>`${id} ${s.role}`));
  };
  it('0.8.49: una puerta sin nombre se sigue sugiriendo aunque detrás haya un cajón interior con su frente',()=>{
    const found=inner('Tablero','Frente de cajón');
    expect(found).toContain('8/3 door');
    expect(found.some(entry=>entry.startsWith('8/4/'))).toBe(false);
  });
  it('0.8.49: el frente de un cajón no resuelve las piezas de otro cajón en su propio grupo',()=>{
    // El frente del primer cajón, de 640 de alto, queda por delante del segundo.
    const [both,solved]=['Tablero','Frente de cajón'].map(name=>inner('Tablero',name,640).filter(entry=>entry.startsWith('8/5/')));
    expect(both.length).toBeGreaterThan(0);
    expect(solved).toEqual(both);
  });
  it('0.8.49: una trasera con nombre no se sugiere aunque el cajón no tenga frente reconocido',()=>{
    for(const name of ['Contrafrente','Contra frente cajón','Trasera','Fondo'])
      expect(drawers({'7/3/2':name})()).toEqual([['7/3/1','drawer'],['7/4/1','drawer'],['7/4/2','drawer'],['7/5','drawer']]);
  });
});
