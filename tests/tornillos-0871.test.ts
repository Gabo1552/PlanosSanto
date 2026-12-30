import {describe,expect,it} from 'vitest';
import {Matrix4} from 'three';
import type {Furniture,RawNode} from '../lib/model';
import {assemblyPages} from '../sketchup_offline/ui/pdfAssembly';
import {screwPlan,screwsText} from '../sketchup_offline/ui/screws';
import {board,furnitureOf,place} from './fixtures/armadoFixture';

// 0.8.71 · Frente al cajón y tapa de escritorio regrosada. Muebles SINTÉTICOS con la cuenta hecha a mano; no es SketchUp.
const kinds=(f:Furniture,kind:string)=>screwPlan(f).joints.filter(j=>j.kind===kind).map(j=>`${j.through.split('/').pop()}<${j.into[0].split('/').pop()} ${j.count}×${j.screwMm}`);
/** Cajonera de 600 con dos cajones: caja de 15 (delantera, trasera y laterales) y su frente de 18 por delante. */
const cajonera=({contra='Contrafrente',mm=15,gap=0,front='Frente cajón',transform=place.recto}={})=>furnitureOf('C','Cajonera',[
  board('C/li','Lateral',[18,560,600],[0,0,0]),board('C/ld','Lateral',[18,560,600],[582,0,0]),board('C/p','Piso',[564,560,18],[18,0,0]),board('C/t','Techo',[564,560,18],[18,0,582]),board('C/f','Fondo',[600,3,600],[0,560,0]),
  ...[0,1].map((i):RawNode=>({id:`C/c${i}`,name:`Cajón ${i+1}`,kind:'group',transform:new Matrix4().makeTranslation(0,0,20+i*290).toArray(),children:[
    board(`C/c${i}/f`,front,[594,18,280],[3,-18-gap,0]),board(`C/c${i}/cf`,contra,[538.6-2*mm,mm,200],[30.7+mm,0,30]),board(`C/c${i}/tr`,'Trasera',[538.6-2*mm,mm,200],[30.7+mm,500-mm,30]),
    board(`C/c${i}/li`,'Lateral',[mm,500,200],[30.7,0,30]),board(`C/c${i}/ld`,'Lateral',[mm,500,200],[569.3-mm,0,30]),board(`C/c${i}/b`,'Fondo',[538.6,500,3],[30.7,0,27]),
  ]} as unknown as RawNode)),
],transform);
const escritorio=(under:RawNode[],name='Escritorio',transform=place.recto)=>furnitureOf('E',name,[
  board('E/li','Lateral',[18,600,714],[0,0,0]),board('E/ld','Lateral',[18,600,714],[1382,0,0]),board('E/t','Tapa',[1400,600,18],[0,0,732]),...under],transform);
const whole=board('E/r','Regrosado',[1400,600,18],[0,0,714]);

describe('del frente al cajón',()=>{
  it.each(Object.keys(place) as (keyof typeof place)[])('4 de 30 por frente, desde la caja (%s)',key=>expect(kinds(cajonera({transform:place[key]}),'front')).toEqual(['cf<f 4×30','cf<f 4×30']));
  it('la delantera «Del Caj» es parte de la caja: también se atornilla a los laterales',()=>{
    const f=cajonera({contra:'Del Caj'});expect(kinds(f,'front')).toEqual(['cf<f 4×30','cf<f 4×30']);
    expect(screwsText(screwPlan(f))).toBe(screwsText(screwPlan(cajonera())));
  });
  it('una luz chica entre la caja y el frente no lo saca; sin tocarse, sí',()=>{
    expect(kinds(cajonera({gap:2}),'front')).toHaveLength(2);expect(kinds(cajonera({gap:10}),'front')).toHaveLength(0);
  });
  it('una caja de 12 con frente de 18: el de 30 atraviesa, se avisa y no se cuenta',()=>{
    const plan=screwPlan(cajonera({mm:12}));expect(plan.joints.some(j=>j.kind==='front')).toBe(false);expect(plan.thin).toEqual([['C/c0/cf','C/c0/f'],['C/c1/cf','C/c1/f']]);
  });
});

describe('tapa de escritorio regrosada',()=>{
  it.each(Object.keys(place) as (keyof typeof place)[])('dos placas enteras: 2 por lado corto y 3 por lado largo (%s)',key=>expect(kinds(escritorio([whole],'Escritorio',place[key]),'desk')).toEqual(['r<t 10×30']));
  it('con fajas, cada una lleva los de su lado',()=>{
    const f=escritorio([board('E/a','Faja',[1364,80,18],[18,0,714]),board('E/b','Faja',[1364,80,18],[18,520,714]),board('E/c','Faja',[80,440,18],[18,80,714]),board('E/d','Faja',[80,440,18],[1302,80,714])]);
    expect(kinds(f,'desk').sort()).toEqual(['a<t 3×30','b<t 3×30','c<t 2×30','d<t 2×30']);
  });
  it('una cajonera apoyada debajo no es un regrosado: sigue siendo la unión de dos módulos',()=>{
    const unit=(children:RawNode[]):RawNode=>({id:'E/c',name:'Cajonera',kind:'group',transform:new Matrix4().toArray(),children} as unknown as RawNode);
    const f=escritorio([unit([board('E/c/t','Techo',[500,600,18],[18,0,714]),board('E/c/l','Lateral',[18,600,714],[518,0,0])])]);
    expect(kinds(f,'desk')).toEqual([]);expect(kinds(f,'modules')).toHaveLength(1);
    expect(kinds(escritorio([board('E/l','Listón',[1364,80,18],[18,0,714])]),'desk')).toEqual([]);
  });
  it('el nombre del mueble antes del código no saca sus tableros de la cuenta',()=>{
    const side=(name:string)=>furnitureOf('B','Bajo',[board('B/l',name,[18,560,720],[0,0,0]),board('B/p','Bajo mesada M1 Piso',[564,560,18],[18,0,0])]);
    expect(screwsText(screwPlan(side('Bajo mesada M1 Lateral')))).toBe('2 de 50 mm');expect(screwPlan(side('Bajo M1 Mesada')).skipped).toEqual(['B/l']);
  });
  it('solo en la tapa de un escritorio: otro regrosado va con PUR y clavos',()=>{
    expect(kinds(escritorio([whole],'Mesa de TV'),'desk')).toEqual([]);
    const shelf=[board('E/e1','Estante',[700,300,18],[18,300,300]),board('E/e2','Estante',[700,300,18],[18,300,318])];
    expect(kinds(escritorio(shelf),'desk')).toEqual([]);
  });
});

it('la hoja de armado dice cómo va cada una',()=>{
  const metrics={regular:{widthOfTextAtSize:(text:string,size:number)=>text.length*size*.6,getCharacterSet:()=>Array.from({length:0x2200},(_,i)=>i)}} as unknown as Parameters<typeof assemblyPages>[1];
  const details=(f:Furniture)=>assemblyPages(f,metrics,id=>f.pieces.find(p=>p.id===id)!.code,{assembly:true}).pages.flatMap(p=>p.columns.flat()).flatMap(b=>b.lines.map(l=>`${l.value} ${l.detail}`));
  expect(details(cajonera())).toContain('4 de 30 desde adentro del cajón, repartidos');
  expect(details(escritorio([whole]))).toContain('10 de 30 regrosado: 2 por lado corto y 3 por lado largo, con PUR y clavos');
});
