import {describe,expect,it} from 'vitest';
import {RAIL_CASES,placardRieles} from './fixtures/rielesFixture';
import {place} from './fixtures/armadoFixture';
import {cutPiece} from './fixtures/hardwareFixture';
import {railFicha,railName} from '../sketchup_offline/ui/bars';
import {computeHardware} from '../sketchup_offline/ui/hardwareModel';
import {planFurniture} from '../sketchup_offline/ui/hardwarePlacement';
import {furnitureHardware} from '../sketchup_offline/ui/a4Hardware';
import {buildObra} from '../sketchup_offline/ui/obra';
import {shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {drawingChanged} from '../sketchup_offline/ui/HingeDoors';
import type {Furniture} from '../lib/model';

// 0.9.3 · Un par de rieles por hueco de corredizas, de lateral a lateral, contra el techo y sobre el piso. Muebles SINTÉTICOS.
const rowsOf=(f:Furniture)=>f.pieces.map(p=>cutPiece([p.id],{name:p.name,furnitureId:f.id,furnitureName:f.name}));
describe('rieles de lateral a lateral',()=>{
  for(const c of RAIL_CASES)it(c.name,()=>{
    const f=placardRieles(c),plan=planFurniture(f,rowsOf(f),{},{},undefined,c.setups);
    expect(plan.rails.map(({ids,pieceId,issues,lengthMm})=>({ids,pieceId,issues,lengthMm}))).toEqual(c.rails.map(r=>({ids:r.ids,pieceId:r.lead,issues:r.issues,lengthMm:r.span[1]-r.span[0]})));
    const drawn=plan.placements.filter(p=>p.kind==='rail');
    expect(drawn.map(p=>[p.pieceId,p.side,p.matrix[12],p.matrix[14],p.lengthMm,p.widthMm])).toEqual(c.rails.flatMap(r=>(['top','bottom'] as const).map((side,i)=>[r.lead,side,r.span[0],r.at[i],r.span[1]-r.span[0],r.width])));
  });
  it('girado o espejado, lo mismo; con 0 en Cantidades del taller, ninguno y con 1, el de arriba',()=>{
    for(const c of RAIL_CASES)for(const where of ['girado','espejado','espejadoGirado'] as const){
      const f=placardRieles(c,place[where]),plan=planFurniture(f,rowsOf(f),{},{},undefined,c.setups);
      expect([c.name,where,plan.rails.map(r=>[r.pieceId,r.lengthMm,r.issues.length])]).toEqual([c.name,where,c.rails.map(r=>[r.lead,r.span[1]-r.span[0],r.issues.length])]);
    }
    const f=placardRieles(RAIL_CASES[0]);
    expect(planFurniture(f,rowsOf(f),{},{},undefined,{},0).placements).toEqual([]);
    expect(planFurniture(f,rowsOf(f),{},{},undefined,{},1).placements.map(p=>p.side)).toEqual(['top']);
  });
  it('la compra lleva los mismos tramos, con el tipo en el nombre',()=>{
    for(const c of RAIL_CASES){
      const f=placardRieles(c),{lines}=computeHardware({pieces:rowsOf(f)},[f],[],{},c.setups),name=c.setups?'oficina':'placard';
      const want=new Map<string,number>();for(const r of c.rails)for(const place of ['superior','inferior']){const key=`Riel ${place} ${name}, tramo de ${r.span[1]-r.span[0]} mm`;want.set(key,(want.get(key)||0)+1);}
      expect([c.name,Object.fromEntries(lines.filter(l=>l.bar?.rail).map(l=>[l.name,l.quantity]))]).toEqual([c.name,Object.fromEntries(want)]);
    }
  });
  it('el tipo se guarda en cualquiera de las hojas, y la ficha de oficina no se compra para un placard',()=>{
    const f=placardRieles(RAIL_CASES[0]);
    expect(planFurniture(f,rowsOf(f),{},{},undefined,{'R/h2':{rail:'office'}}).rails[0].type).toBe('office');
    expect(['Riel superior placard','Riel superior oficina'].every(railName)).toBe(true);
    expect([railFicha('Riel superior oficina 3 m','superior','closet'),railFicha('Riel superior oficina 3 m','superior','office'),railFicha('Riel superior placard','superior','office'),railFicha('Riel superior 3 m','superior','office')]).toEqual([false,true,false,true]);
  });
  it('avisa los rieles de antes, uno por hoja, y los de otra guía; no los que ya están bien',()=>{
    const f=placardRieles(RAIL_CASES[0]),plan=(rail?:'office')=>planFurniture(f,rowsOf(f),{},{},undefined,rail?{'R/h1':{rail}}:{}),changed=(specs:Record<string,string>,rail?:'office')=>drawingChanged({sides:{},specs},plan(rail));
    const now=plan().placements[0].spec!;
    expect([changed({}),changed({'R/h1':now}),changed({'R/h1':now},'office'),changed({'R/h1':'','R/h2':''}),changed({'R/h2':''}),changed({'R/h1':now,'R/h2':''})]).toEqual([false,false,true,true,true,true]);
  });
  it('modelo, compra, CSV, paquete de obra y A4 dicen los mismos rieles',()=>{
    const c=RAIL_CASES[2],f=placardRieles(c),pieces=rowsOf(f),setups=c.setups!,length=1764,data={schema:1 as const,complete:true,readOnly:true,modelName:'SINTÉTICO',unit:'mm' as const,furniture:[{id:f.id,name:f.name}],sections:[],edgeSections:[],pieces};
    expect(planFurniture(f,pieces,{},{},undefined,setups).placements.map(p=>[p.type,p.lengthMm])).toEqual([['office',length],['office',length]]);
    const lines=computeHardware({pieces},[f],[],{},setups).lines,items=shoppingList([{id:f.id,name:f.name,lines,manual:[]}],[]),names=['Riel inferior oficina','Riel superior oficina'];
    expect(items.filter(i=>i.bars).map(i=>[i.name,i.bars!.cuts]).sort()).toEqual(names.map(name=>[name,[[length]]]));
    const csv=shoppingCsv(items);for(const name of names)expect(csv).toContain(name);
    const cut=names.map(name=>`${name}, tramo de ${length} mm`),rails=(list:string[])=>list.filter(name=>name.startsWith('Riel')).sort();
    expect(rails(furnitureHardware(f,{setups}).map(l=>l.name))).toEqual(cut);
    expect(rails(buildObra({version:'0.9.3',exportedAt:'2026-01-01T00:00:00.000Z',data,furniture:[f],setups}).muebles[0].herrajes!.map(h=>h.nombre))).toEqual(cut);
  });
});
