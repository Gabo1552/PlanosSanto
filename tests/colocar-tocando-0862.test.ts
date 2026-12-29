import {describe,expect,it} from 'vitest';
import {pickHardware} from '../sketchup_offline/ui/hardwarePick';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import type {HardwareRoles} from '../sketchup_offline/ui/hardwareModel';
import type {Furniture} from '../lib/model';
import {cutPiece,data,project} from './fixtures/hardwareFixture';

// 0.8.62 · «Colocar tocando»: de la pieza tocada en SketchUp a lo que se coloca. Muebles SINTÉTICOS.
const pick=(pieceId:string,{roles={},rows=data().pieces,furniture=project()}:{roles?:HardwareRoles;rows?:ReturnType<typeof data>['pieces'];furniture?:Furniture[]}={})=>pickHardware({pieceId,name:'Pieza tocada'},furniture,rows,{},roles);
const rename=(id:string,name:string)=>data().pieces.map(row=>row.ids.includes(id)?{...row,name}:row);

describe('Colocar tocando',()=>{
  it('una puerta: sus bisagras y las de ninguna otra, iguales a las de «Colocar en el modelo»',()=>{
    const result=pick('202/2');if(result.kind!=='place')throw new Error(result.kind);
    const plan=planFurniture(project()[1],data().pieces.filter(row=>row.furnitureId==='202'));
    expect(result.request).toEqual({id:'202',pieceIds:['202/2'],placements:plan.placements.filter(item=>item.pieceId==='202/2')});
    expect(result.request.placements).toHaveLength(5);
    expect([result.label,result.text]).toEqual(['Puerta de Placard','5 bisagras del lado izquierdo']);
  });
  it('un frente de cajón: su par de correderas',()=>{
    const result=pick('101/4');if(result.kind!=='place')throw new Error(result.kind);
    expect(result.request.placements.map(item=>[item.pieceId,item.kind,item.side,item.lengthMm])).toEqual([['101/4','runner','left',500],['101/4','runner','right',500]]);
    expect([result.label,result.text]).toEqual(['AB M01 Fte (M01·D) de M01 Bajo mesada','1 par de correderas de 500 mm']);
  });
  it('si no se sabe qué es, pregunta; con lo elegido, coloca',()=>{
    const rows=rename('202/2','Tablero');
    expect(pick('202/2',{rows})).toEqual({kind:'ask',label:'Tablero de Placard',pieceId:'202/2',text:'¿Qué es Tablero de Placard?'});
    expect(pick('202/2',{rows,roles:{'202/2':'door'}}).kind).toBe('place');
    expect(pick('202/2',{roles:{'202/2':'none'}})).toMatchObject({kind:'ask',text:'Puerta de Placard está marcada sin herrajes. ¿Qué es?'});
  });
  it('lo que no se puede colocar dice por qué',()=>{
    expect(pick('999/1')).toMatchObject({kind:'none',text:'«Pieza tocada» no está en las guías. Generá su mueble en Muebles y volvé a tocarla.'});
    expect(pick('202/2',{rows:rename('202/2','Puerta corrediza')})).toMatchObject({kind:'none',text:'Puerta corrediza de Placard es corrediza: no lleva bisagras.'});
    expect(pick('101/5')).toMatchObject({kind:'none',text:expect.stringContaining('tocá el frente de ese cajón')});
    const [bajo]=project();
    expect(pick('101/3',{furniture:[{...bajo,pieces:bajo.pieces.filter(p=>p.id!=='101/2')}]})).toMatchObject({kind:'none',text:expect.stringContaining('no encontré los laterales')});
  });
  it('una puerta de varias piezas se coloca entera, se toque la que se toque',()=>{
    const [,placard]=project(),door=placard.pieces.find(p=>p.id==='202/2')!;
    // Dos hojas pegadas, una detrás de la otra: la misma puerta regrosada.
    const back={...door,id:'202/9',transform:door.transform.map((n,i)=>i===13?n-18:n)};
    const rows=[...data().pieces,cutPiece(['202/9'],{name:'Puerta',furnitureId:'202',furnitureName:'Placard',lengthMm:2100,widthMm:500})];
    const furniture=[{...placard,pieces:[...placard.pieces,back]}],both=['202/2','202/9'].map(id=>pick(id,{rows,furniture}));
    if(both[0].kind!=='place'||both[1].kind!=='place')throw new Error('sin colocar');
    expect(both[0].request).toEqual(both[1].request);
    expect(new Set(both[0].request.pieceIds)).toEqual(new Set(['202/2','202/9']));
    expect(both[0].request.placements).toHaveLength(5);
  });
});
