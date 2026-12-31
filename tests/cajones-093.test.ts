import {describe,expect,it} from 'vitest';
import {CASES,body,caja,cajon,confirmed} from './fixtures/cajonesFixture';
import {board,furnitureOf,place} from './fixtures/armadoFixture';
import {cutPiece} from './fixtures/hardwareFixture';
import {drawerRows} from '../sketchup_offline/ui/DrawerSpecsCard';
import type {HardwareSetups} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {drawingChanged} from '../sketchup_offline/ui/HingeDoors';
import type {Furniture,RawNode} from '../lib/model';

// 0.9.3 · Qué cajón se encuentra según cómo esté armado, y su ficha en Herrajes. Los mismos muebles SINTÉTICOS se comparan en Ruby
// (herrajes-pincel-0863.json).
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
const planned=(f:Furniture,setups:HardwareSetups={})=>planFurniture(f,rowsOf(f),{},{},undefined,setups);
const frente=(tall=200)=>board('C/f','Frente cajón',[596,18,tall],[2,-18,5]);
const one=(nodes:RawNode[],setups:HardwareSetups={})=>planned(confirmed(furnitureOf('C','Uno',[...body(),...nodes],place.recto)),setups).drawers[0];
const wants=(nodes:RawNode[],setups:HardwareSetups={})=>{const drawer=one(nodes,setups);return {want:drawer.specs.want,texts:drawerRows(drawer).flatMap(row=>row.want?[`${row.label}: ${row.want}`]:[]),issues:drawer.issues.length};};

describe('el cajón se encuentra',()=>{
  for(const c of CASES)it(c.name,()=>{
    for(const [where,transform] of Object.entries(place)){
      const plan=planned(cajon(c,transform)),deep=c.name;
      for(const [id,want] of Object.entries(c.fronts)){
        const d=plan.drawers.find(x=>x.pieceId===id)!,faces=want.faces||[18,582];
        expect([deep,where,id,d.lengthMm,d.issues,plan.notes,plan.placements.filter(p=>p.pieceId===id).length]).toEqual([deep,where,id,want.length,[],[],2]);
        if(where==='recto')expect(plan.placements.filter(p=>p.pieceId===id).map(p=>p.matrix[12])).toEqual([faces[0]+6.25,faces[1]-6.25]);
        const {box,sideMm,bottomMm,inside}=d.specs;
        expect([deep,where,id,box&&[...box,sideMm,bottomMm],inside,d.specs.want]).toEqual([deep,where,id,want.box,faces[1]-faces[0],{}]);
      }
    }
  });
});

describe('ficha del cajón',()=>{
  it('dice frente, caja, hueco, luz, corredera y fondo',()=>{
    expect(drawerRows(one([frente(),...caja()]))).toEqual([{label:'Frente',value:'596 × 200'},{label:'Caja',value:'538,6 × 150 × 450, lateral de 15',want:undefined},{label:'Hueco',value:'564',want:undefined},
      {label:'Luz por lado',value:'12,7',want:undefined},{label:'Corredera',value:'telescópica de 450'},{label:'Fondo',value:'de 3'}]);
    expect(drawerRows(one([frente()])).map(row=>row.value)).toEqual(['596 × 200','no la encontré en el dibujo','564','telescópica de 500']);
  });
  it('si no cierra, dice cuánto tendría que medir',()=>{
    expect(wants([frente(),...caja({outer:548})])).toEqual({want:{width:538.6},texts:['Caja: va de 538,6 de ancho'],issues:1});
    expect(wants([frente(),...caja({outer:530})])).toEqual({want:{width:538.6},texts:['Caja: va de 538,6 de ancho'],issues:1});
    // Corrida 5 mm a un costado: el ancho está bien.
    expect(wants([frente(),...caja().map(n=>({...n,transform:n.transform.map((v,i)=>i===12?v+5:v)} as RawNode))]).texts).toEqual(['Luz por lado: la caja no está centrada']);
    // Oculta: por dentro, el hueco menos 42 con laterales de 15; por fuera, 552. Y la caja, del largo de la corredera.
    expect(wants([frente(),...caja({outer:552})],{'C/f':{runner:'hidden'}})).toEqual({want:{},texts:[],issues:0});
    expect(wants([frente(),...caja({outer:538.6})],{'C/f':{runner:'hidden'}}).texts).toEqual(['Caja: va de 552 de ancho']);
    expect(wants([frente(),...caja({outer:552,long:480})],{'C/f':{runner:'hidden'}}).texts).toEqual(['Caja: va de 450 de largo']);
  });
  it('una caja más corta que la corredera más corta, o que no entra en el mueble',()=>{
    expect(wants([frente(),...caja({long:200})]).texts).toEqual(['Caja: va de 300 de largo']);
    expect(wants([frente(),...caja({long:600})]).texts).toEqual(['Caja: va de 560 de largo']);
  });
});

describe('altura de las correderas',()=>{
  it('la escrita mueve el dibujo, pide volver a colocar y va a la hoja de agujeros',()=>{
    for(const runner of ['telescopic','hidden'] as const){
      const f=cajon(CASES[1]),before=planned(f,{'C/f':{runner}}),after=planned(f,{'C/f':{runner,height:60}}),[was,now]=[before,after].map(plan=>plan.drawers[0]);
      expect([was.custom,now.custom,now.height,now.automatic]).toEqual([false,true,60,was.height]);
      const up=60-was.height,z=(plan:typeof before)=>plan.placements.map(p=>p.matrix[14]);
      expect(z(after)).toEqual(z(before).map(n=>n+up));expect(now.bases.map(b=>b.height)).toEqual(was.bases.map(b=>Math.round((b.height+up)*10)/10));expect(now.bases).toHaveLength(2);
      const drawn={sides:{},specs:{'C/f':before.placements[0].spec!}};
      expect([drawingChanged(drawn,before),drawingChanged(drawn,after),drawingChanged({sides:{},specs:{'C/f':after.placements[0].spec!}},after)]).toEqual([false,true,false]);
    }
  });
});
