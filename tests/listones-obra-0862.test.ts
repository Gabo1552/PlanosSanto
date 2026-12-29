import {describe,expect,it} from 'vitest';
import {Matrix4} from 'three';
import {box,demoDocument} from '../lib/demo';
import {importDocument,type RawNode} from '../lib/model';
import {nameSuggestions} from '../lib/nameSuggestions';
import {effectiveWorkCode,namingNotices,typedWorkCode,withNaming} from '../lib/naming';
const orientation={upAxis:2,frontAxis:1,frontSign:-1,confirmed:true};
type Part=[id:string,size:[number,number,number],at:[number,number,number]];
/** Frente en y=0, hacia −Y. */
function names(parts:Part[],turn=new Matrix4()){
 const raw=structuredClone(demoDocument),root:RawNode={...raw.furniture[0],transform:turn.toArray(),children:parts.map(([id,size,at])=>({...raw.furniture[0].children[0],id:`m/${id}`,persistentId:id,name:'Componente#1',children:[],mesh:box(...size),transform:new Matrix4().makeTranslation(...at).toArray()}))};
 raw.furniture=[root];
 return new Map(nameSuggestions(importDocument(raw,'demo').furniture[0],orientation).flatMap(s=>s.ids.map(id=>[id.split('/').pop()!,`${s.base} ${s.confidence}`] as const)));
}
const W=600,D=560,H=720;
const cuerpo:Part[]=[['izq',[18,D,H],[0,0,0]],['der',[18,D,H],[W-18,0,0]],['piso',[W-36,D,18],[18,0,0]],['fondo',[W,5.5,H],[0,D,0]]];
describe('0.8.62 · listones',()=>{
 it('los dos listones de 80 de un bajo de 600, acostados o de canto, también girado y espejado',()=>{
  const acostados:Part[]=[...cuerpo,['adelante',[564,80,18],[18,0,702]],['atras',[564,80,18],[18,480,702]],['estante',[564,500,18],[18,40,520]],['puerta',[596,18,716],[2,-18,2]]];
  for(const turn of [new Matrix4(),new Matrix4().makeRotationZ(.8).multiply(new Matrix4().makeScale(-1,1,1))]){
   const n=names(acostados,turn);
   expect([n.get('adelante'),n.get('atras')]).toEqual(['Listón high','Listón high']);
   expect(n.get('estante')).toBe('Estante review');expect(n.get('piso')).toBe('Piso high');expect(n.get('puerta')).toBe('Puerta review');expect(n.get('fondo')).toBe('Fondo high');
  }
  const canto=names([...cuerpo,['adelante',[564,18,80],[18,0,640]],['atras',[564,18,80],[18,542,640]]]);
  expect([canto.get('adelante'),canto.get('atras')]).toEqual(['Listón high','Listón high']);
 });
 it('contra el fondo por fuera de los laterales y de apoyo pegado a un lateral: para confirmar',()=>{
  const n=names([...cuerpo,['tapa',[W-36,D,18],[18,0,702]],['amurar',[W,18,80],[0,545,300]],['apoyo',[18,500,60],[18,20,400]]]);
  expect(n.get('amurar')).toBe('Listón review');expect(n.get('apoyo')).toBe('Listón review');expect(n.get('tapa')).toBe('Tapa high');expect(n.get('izq')).toBe('Lateral high');
 });
 it('un estante poco profundo, un frente de cajón, un zócalo y una puerta angosta no son listones',()=>{
  const poco=names([['izq',[18,100,H],[0,0,0]],['der',[18,100,H],[W-18,0,0]],['piso',[564,100,18],[18,0,0]],['estante',[564,100,18],[18,0,350]]]);
  expect(poco.get('estante')).toBe('Estante review');
  const embutidos=names([...cuerpo,...[20,143,266].map((z,i):Part=>[`f${i}`,[560,18,120],[20,0,z]])]);
  for(const id of ['f0','f1','f2'])expect(embutidos.get(id)).not.toMatch(/^Listón/);
  const alto=names([...cuerpo.map(([id,size,at]):Part=>[id,size,[at[0],at[1],at[2]+80]]),['zocalo',[564,18,80],[18,40,0]],['angosta',[100,18,716],[2,-18,82]]]);
  expect(alto.get('zocalo')).toBe('Zócalo high');expect(alto.get('angosta')).not.toMatch(/^Listón/);
 });
});
describe('0.8.62 · abreviatura de la obra de dos o tres caracteres',()=>{
 it('acepta VF, VFU y VF2; no un módulo ni un código que empieza con número',()=>{
  expect(['VF','VFU','VF2','M1','M01','2VF','V','VFUT','vfu'].map(effectiveWorkCode)).toEqual(['VF','VFU','VF2','','','','','','']);
  expect(['vf-u','ñúñez','v f 2 3','M01'].map(typedWorkCode)).toEqual(['VFU','NUN','VF2','M01']);
  expect(namingNotices('VFU')).toEqual([]);expect(namingNotices('M01')).toHaveLength(1);
 });
 it('pasar de VF a VFU no repite el prefijo y no toca un nombre del taller que se le parece',()=>{
  const f=importDocument(structuredClone(demoDocument),'demo').furniture[0];
  const two=withNaming(f,'VF','M01'),three=withNaming(two,'VFU');
  expect(three.pieces[0].name).toBe(two.pieces[0].name.replace(/^VF /,'VFU '));
  const from=(name:string)=>{const g={...f,naming:undefined,pieces:f.pieces.map((p,i)=>i?p:{...p,name,metadata:{...p.metadata!,originalName:name,nameBase:undefined}})};return withNaming(g,'VFU','M02').pieces[0].name;};
  expect(from('VFU M01 Lateral')).toBe('VFU M02 Lateral');expect(from('VF M01 Lateral')).toBe('VFU M02 Lateral');expect(from('LAT M01 Izq')).toBe('VFU M02 LAT M01 Izq');
 });
});
