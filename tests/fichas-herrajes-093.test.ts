import {describe,expect,it} from 'vitest';
import type {Furniture} from '../lib/model';
import {pieceRows} from '../sketchup_offline/ui/a4Hardware';
import {barFicha,barLength,barName,barOf,barSection} from '../sketchup_offline/ui/bars';
import {computeHardware,matchFicha,saysElbow,saysForce,type HardwareCatalogItem} from '../sketchup_offline/ui/hardwareModel';
import {shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {ledFicha} from '../sketchup_offline/ui/led';
import {SUGGESTED_GROUPS,SUGGESTED_HARDWARE,inLibrary,needsConfirm,suggestedNotes,suggestedRows,type SuggestedHardware} from '../sketchup_offline/ui/suggestedHardware';
import {board,furnitureOf} from './fixtures/armadoFixture';
import {RAIL_CASES,placardRieles} from './fixtures/rielesFixture';

// 0.9.3 · Herrajes sugeridos y golas. Muebles SINTÉTICOS; no es SketchUp.
const asItem=(row:SuggestedHardware):HardwareCatalogItem=>({id:row.name,name:row.name,kind:'hardware',sku:row.sku||null,lengthMm:row.lengthMm??null});
const lines=(f:Furniture,catalog:HardwareCatalogItem[]=[])=>computeHardware({pieces:pieceRows(f)},[f],catalog).lines.filter(l=>l.kind==='bar');
const rows=(group:string)=>SUGGESTED_HARDWARE.filter(row=>row.group===group).map(row=>[row.name,row] as const);

describe('las golas se distinguen',()=>{
  it('superior, intermedia y C; lo que no lo dice sigue siendo «Perfil gola»',()=>{
    expect(['Perfil gola superior','Gola sup','Gola intermedia','Perfil gola inter','Gola media','Gola central','Perfil gola C','Gola en C','Gola tipo C','Gola M1 superior','Perfil gola','Gola de aluminio','Gola J','Perfil C','Gola vertical'].map(barName))
      .toEqual(['Perfil gola superior','Perfil gola superior','Perfil gola intermedia','Perfil gola intermedia','Perfil gola intermedia','Perfil gola intermedia','Perfil gola C','Perfil gola C','Perfil gola C','Perfil gola superior','Perfil gola','Perfil gola','Perfil gola','Perfil C','Perfil gola vertical']);
    expect(barName('Lateral con gola superior')).toBeNull();expect(barOf('Gola superior',[900,70,18])).toBeNull();
    expect(barOf('Gola superior',[900,72,26])?.article).toBe('Perfil gola superior 72 × 26 mm');
  });
  it('una ficha o una pieza que no dice cuál sirve para cualquiera; dos distintas, no',()=>{
    const at=[72,26] as const;
    expect(barFicha('Perfil gola','Gola superior',at)).toBe(true);expect(barFicha('Perfil gola superior','Gola',at)).toBe(true);expect(barFicha('Perfil aluminio','Gola superior',at)).toBe(true);
    expect(barFicha('Perfil gola superior','Gola intermedia',at)).toBe(false);expect(barFicha('Perfil gola C','Gola intermedia',at)).toBe(false);expect(barFicha('Perfil C','Gola C',at)).toBe(false);
  });
  it('en la compra, cada una es un renglón',()=>{
    const f=furnitureOf('M','Mueble',['Gola superior','Gola intermedia','Gola C'].map((name,i)=>board(`M/g${i}`,name,[900,72,26],[0,i*100,0])));
    const own=lines(f);expect(shoppingList([{id:'M',name:'Mueble',lines:own,manual:[]}]).map(i=>[i.name,i.quantity])).toEqual([['Perfil gola C 72 × 26 mm',1],['Perfil gola intermedia 72 × 26 mm',1],['Perfil gola superior 72 × 26 mm',1]]);
  });
});

describe('herrajes sugeridos',()=>{
  it('hay fichas en cada grupo, sin repetir nombre ni código, y todas dicen de dónde salió el dato',()=>{
    for(const group of SUGGESTED_GROUPS)expect(rows(group).length,group).toBeGreaterThan(0);
    expect(new Set(SUGGESTED_HARDWARE.map(r=>r.name.toLowerCase())).size).toBe(SUGGESTED_HARDWARE.length);
    const skus=SUGGESTED_HARDWARE.map(r=>r.sku).filter(Boolean);expect(new Set(skus).size).toBe(skus.length);
    for(const row of SUGGESTED_HARDWARE){
      expect(SUGGESTED_GROUPS).toContain(row.group);expect(row.source.length,row.name).toBeGreaterThan(3);expect(row.name.length).toBeLessThanOrEqual(120);
      // Sin código encontrado, siempre «a confirmar».
      if(!row.sku)expect(row.confirm,row.name).toBeTruthy();
      const notes=suggestedNotes(row);expect(notes.length).toBeLessThanOrEqual(500);expect(notes).toContain('Fuente: ');expect(notes).not.toMatch(/[\x00-\x1f\x7f]/);expect(needsConfirm({kind:'hardware',notes})).toBe(!!row.confirm);
      expect(row).not.toHaveProperty('price');
    }
    expect(needsConfirm({kind:'sheet',notes:'A confirmar: algo'})).toBe(false);expect(needsConfirm({kind:'hardware'})).toBe(false);
  });
  it('no se suma lo que ya está, por código o por nombre',()=>{
    const [a,b,c]=SUGGESTED_HARDWARE.filter(r=>r.sku);
    const have=[{name:'Otro nombre',sku:` ${a.sku.toLowerCase()} `,kind:'hardware'},{name:`  ${b.name.toUpperCase()}`,sku:'',kind:'hardware'}];
    expect([a,b,c].map(r=>inLibrary(r,have))).toEqual([true,true,false]);
    expect(suggestedRows([a,b,c],have).map(r=>r.name)).toEqual([c.name]);expect(Object.keys(suggestedRows([c],[])[0]).sort()).toEqual(['lengthMm','name','notes','sku']);
  });
  it.each(rows('Tiradores'))('%s: tirador, con su color y la distancia entre centros',(name,row)=>{
    expect(matchFicha([asItem(row)],'handle',null).ficha?.name).toBe(name);expect(name).toMatch(/ (negro|aluminio) \d+ mm, cc \d+ mm$/);
  });
  it.each(rows('Bisagras'))('%s: bisagra de su codo y su cierre',(name,row)=>{
    const codo=saysElbow(name)!,close=/cierre suave/.test(name)?'soft':'common';expect([0,9,18]).toContain(codo);
    expect(matchFicha([asItem(row)],'hinge',null,null,{codo,close}).ficha?.name).toBe(name);expect(matchFicha([asItem(row)],'hinge',null,null,{codo,close:close==='soft'?'common':'soft'}).ficha).toBeNull();
  });
  it.each(rows('Correderas'))('%s: corredera de su largo y su tipo',(name,row)=>{
    const runner=/oculta/.test(name)?'hidden':'telescopic',length=row.lengthMm!;expect(name).toContain(`${length} mm`);
    expect(matchFicha([asItem(row)],'runner',length,null,{runner,close:'soft'}).ficha?.name).toBe(name);expect(matchFicha([asItem(row)],'runner',length+50,null,{runner}).ficha).toBeNull();
  });
  it.each(rows('Pistones'))('%s: pistón de su fuerza',(name,row)=>{
    const force=saysForce(name) as 60;expect([60,80,100,120,150]).toContain(force);expect(matchFicha([asItem(row)],'piston',null,null,{force}).ficha?.name).toBe(name);
  });
  it.each(rows('Soportes'))('%s: soporte de Ø5',(name,row)=>expect(matchFicha([asItem(row)],'support',null,5).ficha?.name).toBe(name));
  // Placard y oficina: cada ficha sale en los rieles de su tipo y su lugar, y en ningún otro.
  const railNames=(row:SuggestedHardware,office:boolean)=>{
    const f=placardRieles(RAIL_CASES[0]),catalog=[asItem(row)],own=computeHardware({pieces:pieceRows(f)},[f],catalog,{},office?{'R/h1':{rail:'office'}}:{}).lines;
    return shoppingList([{id:f.id,name:f.name,lines:own,manual:[]}],catalog).filter(i=>i.bars&&(i.name===row.name||i.name.startsWith('Riel')));
  };
  it.each(rows('Rieles de corredizas'))('%s: riel de su tipo y su lugar, en barra de 3 m',(name,row)=>{
    const office=/^Riel oficina /.test(name),place=/^Riel (superior|inferior) placard /.exec(name)?.[1];expect(office||!!place,name).toBe(true);expect(barLength(asItem(row))).toBe(3000);
    // El de oficina es el mismo perfil arriba y abajo: dos tramos de 1764 no salen de una barra de 3000.
    const own=railNames(row,office),mine=own.filter(i=>i.name===name);
    expect(mine.map(i=>[i.lengthMm,i.quantity,i.pending])).toEqual([[3000,office?2:1,[]]]);
    expect(own.filter(i=>i.name!==name).map(i=>i.name)).toEqual(office?[]:[`Riel ${place==='superior'?'inferior':'superior'} placard`]);
    expect(railNames(row,!office).some(i=>i.name===name)).toBe(false);
  });
  it('hay riel sugerido de placard y de oficina',()=>{const names=rows('Rieles de corredizas').map(([name])=>name);for(const says of ['Riel superior placard','Riel inferior placard','Riel oficina'])expect(names.some(name=>name.startsWith(says)),says).toBe(true);});
  it.each(rows('Golas y perfiles'))('%s: sale en su renglón y en barra de 3 m',(name,row)=>{
    const kind=barName(name)!,said=barSection(name)||[40,20];expect(kind).toMatch(/^Perfil (gola (superior|intermedia)|[CHJ])$/);
    const f=furnitureOf('M','Mueble',[board('M/a',kind,[900,said[0],said[1]],[0,0,0])]),catalog=[asItem(row)];
    expect(shoppingList([{id:'M',name:'Mueble',lines:lines(f,catalog),manual:[]}],catalog)).toMatchObject([{name,sku:row.sku||null,lengthMm:3000,quantity:1,pending:[]}]);
    // Ninguna se confunde con otro herraje.
    expect(matchFicha(catalog,'handle',null).ficha).toBeNull();
  });
  it.each(rows('LED'))('%s: lo toma la cuenta de LED',(name,row)=>{
    const kinds=(['profile','tape','cap','clip','power'] as const).filter(kind=>ledFicha(asItem(row),kind));expect(kinds).toHaveLength(1);
    if(kinds[0]==='profile')expect(barLength(asItem(row))).toBe(3000);
  });
});
