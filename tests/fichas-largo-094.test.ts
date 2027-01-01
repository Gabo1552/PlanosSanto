import {describe,expect,it} from 'vitest';
import {barLength,fichaLength,saidLengths} from '../sketchup_offline/ui/bars';
import {matchFicha,type HardwareCatalogItem,type HardwareLine} from '../sketchup_offline/ui/hardwareModel';
import {lengthKind} from '../sketchup_offline/ui/hardwareNames';
import {shoppingCsv,shoppingList} from '../sketchup_offline/ui/hardwareShopping';
import {applyDraft,draftChanged,draftFromItem,draftLengthProblem,hasLength,newDraft,withAutoSku,type FichaDraft,type FichaItem} from '../sketchup_offline/ui/materialLibraryModel';
import {SUGGESTED_HARDWARE,confirmText,suggestedNotes} from '../sketchup_offline/ui/suggestedHardware';

// 0.9.4 · El largo de una ficha de herraje es el que se ve: el de su nombre o, si no dice ninguno, el del campo «Largo». Datos SINTÉTICOS.
const item=(id:string,name:string,more:Partial<HardwareCatalogItem>={}):HardwareCatalogItem=>({id,name,kind:'hardware',...more});
const runner=(ficha:HardwareCatalogItem,mm:number)=>matchFicha([ficha],'runner',mm).ficha?.id??null;
const cut=(article:string,lengthMm:number,quantity:number,ficha?:HardwareCatalogItem,rail?:object):HardwareLine=>({key:`${article}${lengthMm}`,kind:'bar',name:article,quantity,unit:'u',lengthMm,sources:[],warnings:[],ficha:ficha?{id:ficha.id,name:`${ficha.name}, tramo de ${lengthMm} mm`,sku:null}:null,bar:{article,section:[17,8],...rail}} as unknown as HardwareLine);
const buy=(lines:HardwareLine[],catalog:HardwareCatalogItem[])=>shoppingList([{id:'A',name:'Mueble',lines,manual:[]}],catalog);

describe('una ficha cargada en la 0.9.3 y corregida por su nombre',()=>{
  it('la corredera coincide por su largo real, no por los dos',()=>{
    const renamed=item('c','Corredera telescópica 500 mm',{lengthMm:450});
    expect([runner(renamed,450),runner(renamed,500)]).toEqual([null,'c']);
    expect([runner(item('c','Corredera telescópica',{lengthMm:450}),450),runner(item('c','Corredera telescópica 45 kg 400'),400),runner(item('c','Corredera telescópica 400 N',{lengthMm:450}),400)]).toEqual(['c','c',null]);
    // Una ficha para varios largos sigue sirviendo para todos.
    const many=item('m','Corredera telescópica 300/350/400 mm');expect([300,350,400,450].map(mm=>runner(many,mm))).toEqual(['m','m','m',null]);
  });
  it('el riel y el perfil LED de 3 m pasados a 6 m se compran de 6 m',()=>{
    // 4 tramos de 1400: en barras de 3 m entran de a dos (2 barras); en una de 6 m, los cuatro: 4 × 1400 + 3 cortes < 6000.
    for(const [name,article] of [['Perfil LED embutir','Perfil LED 17 × 8 mm'],['Riel superior placard','Riel superior placard']]){
      const at=(length:string,mm:number)=>{const ficha=item('p',`${name} ${length}`,{lengthMm:mm});return buy([cut(article,1400,4,ficha,name.startsWith('Riel')?{rail:'closet'}:{})],[ficha])[0];};
      expect([at('3 m',3000).quantity,at('3 m',3000).lengthMm]).toEqual([2,3000]);
      expect([at('6 m',3000).quantity,at('6 m',3000).lengthMm],name).toEqual([1,6000]);
    }
  });
  it('la tira de 5 m pasada a 10 m sale en un rollo',()=>{
    const tape=(length:string)=>item('t',`Tira LED 12 V, 12 W/m, rollo de ${length}`,{lengthMm:5000}),of=(ficha:HardwareCatalogItem)=>buy([cut('Perfil LED 17 × 8 mm',2000,4)],[ficha]).find(i=>i.catalogId==='t')!;
    expect([of(tape('5 m')).quantity,of(tape('5 m')).lengthMm]).toEqual([2,5000]);expect([of(tape('10 m')).quantity,of(tape('10 m')).lengthMm]).toEqual([1,10000]);
  });
  it('lo que dice un nombre',()=>{
    expect(['Perfil J 6 m','Perfil J 300 cm','Perfil J 3.000 mm','Barral 25 x 3000 mm','Perfil A4500','Barral 25 mm','Perfil 2 m / 3 m'].map(n=>saidLengths(n,'bar'))).toEqual([[6000],[3000],[3000],[3000],[],[],[2000,3000]]);
    expect(['Corredera 450','Corredera 45 cm','Corredera 35 kg 500 mm','Corredera H45'].map(n=>saidLengths(n,'runner'))).toEqual([[450],[450],[500],[]]);
    expect([fichaLength({name:'Perfil 2 m / 3 m',lengthMm:3000},'bar'),fichaLength({name:'Perfil 2 m / 3 m',lengthMm:6000},'bar'),barLength({name:'Perfil J',lengthMm:6000})]).toEqual([3000,null,6000]);
    expect(['Corredera 450','Perfil LED 3 m','Barral oval','Riel superior','Tira LED 5 m','Bisagra codo 0','Tapa para perfil LED','Tirador 128'].map(lengthKind)).toEqual(['runner','bar','bar','bar','tape',null,null,null]);
  });
});

describe('el campo «Largo (mm)» de la ficha',()=>{
  const ficha=(name:string,lengthMm:number|null,more:object={})=>({id:'x',name,kind:'hardware',sku:'K',supplier:'',thicknessMm:null,widthMm:null,lengthMm,grain:null,compatibleIds:[],price:null,favorite:false,approved:false,updatedAt:'',sourceHash:'',observed:{},...more}) as unknown as FichaItem;
  const type=(draft:FichaDraft,patch:Partial<FichaDraft>)=>withAutoSku(draft,{...draft,...patch});
  it('sigue al nombre y se guarda con él',()=>{
    for(const [from,to,was,now] of [['Perfil J 3 m','Perfil J 6 m',3000,6000],['Riel superior 3 m','Riel superior 6 m',3000,6000],['Corredera telescópica 450','Corredera telescópica 500',450,500],['Tira LED, rollo de 5 m','Tira LED, rollo de 10 m',5000,10000]] as const){
      const base=ficha(from,was),draft=draftFromItem(base);expect([hasLength(draft,base),draft.lengthMm]).toEqual([true,String(was)]);
      const next=type(draft,{name:to});expect(next.lengthMm,to).toBe(String(now));expect(applyDraft(base,next).item?.lengthMm).toBe(now);
    }
  });
  it('una contradicción se dice y no se guarda',()=>{
    const base=ficha('Perfil J 3 m',3000),draft=type(draftFromItem(base),{lengthMm:'6000'});
    expect(draftLengthProblem(draft)).toBe('El nombre dice 3000 mm: cambiá el nombre o este largo.');expect(applyDraft(base,draft).item).toBeUndefined();
    expect(applyDraft(base,type(draft,{name:'Perfil J 6 m'})).item?.lengthMm).toBe(6000);
    expect(draftLengthProblem(type(draftFromItem(ficha('Perfil J',null)),{lengthMm:'300'}))).toBe('La barra va de 1000 a 7000 mm.');
  });
  it('si el nombre no lo dice, vale el campo; borrar y volver a escribir el nombre no lo pierde',()=>{
    const base=ficha('Perfil J',2500);expect(applyDraft(base,type(draftFromItem(base),{lengthMm:'6000'})).item?.lengthMm).toBe(6000);
    expect(type(type(draftFromItem(base),{name:'Perfil J 6 m'}),{name:'Perfil J'}).lengthMm).toBe('2500');
  });
  it('abrir una ficha de antes muestra el largo que se usa, sin cambiar lo guardado ni quedar sin guardar',()=>{
    const base=ficha('Perfil J 6 m',3000),draft=draftFromItem(base);expect([draft.lengthMm,draftChanged(base,draft),base.lengthMm]).toEqual(['6000',false,3000]);
    expect(applyDraft(base,type(draft,{supplier:'Otro'})).item?.lengthMm).toBe(6000);
  });
  it('un herraje sin largo no lo lleva; una placa sigue igual',()=>{
    const hinge=ficha('Bisagra codo 0',null);expect(hasLength(draftFromItem(hinge),hinge)).toBe(false);
    const screw=ficha('Tornillo 4 × 50',50);expect([hasLength(draftFromItem(screw),screw),applyDraft(screw,draftFromItem(screw)).item?.lengthMm]).toEqual([true,50]);
    expect(hasLength(newDraft('sheet'))).toBe(false);expect(withAutoSku({...newDraft('sheet'),lengthMm:'2600'},{...newDraft('sheet'),lengthMm:'2600',name:'Placa 3 m'}).lengthMm).toBe('2600');
  });
  it('ninguna sugerencia se contradice',()=>{for(const row of SUGGESTED_HARDWARE){const base=ficha(row.name,row.lengthMm??null);expect(draftLengthProblem(draftFromItem(base)),row.name).toBeNull();expect(applyDraft(base,draftFromItem(base)).item?.lengthMm??null,row.name).toBe(row.lengthMm??null);}});
});

describe('la compra dice lo que falta confirmar y no inventa códigos',()=>{
  const manual=(ficha:HardwareCatalogItem)=>({id:'h',name:ficha.name,quantity:2,unit:'u' as const,ficha:{id:ficha.id,name:ficha.name,sku:null},catalogId:ficha.id});
  it('«A confirmar» sale en la lista y en el CSV',()=>{
    const row=SUGGESTED_HARDWARE.find(r=>r.confirm)!,ficha=item('s',row.name,{sku:row.sku,notes:suggestedNotes(row)}),list=shoppingList([{id:'A',name:'Mueble',lines:[],manual:[manual(ficha)]}],[ficha]);
    expect(list[0].pending).toEqual([confirmText(ficha)]);expect(list[0].pending[0]).toMatch(/^A confirmar: \S/);expect(shoppingCsv(list)).toContain(list[0].pending[0]);
    for(const r of SUGGESTED_HARDWARE)expect(confirmText(item('s',r.name,{notes:suggestedNotes(r)})),r.name)[r.confirm?'toMatch':'toBe'](r.confirm?/^A confirmar(: .{3,60})?$/ as never:null as never);
  });
  it('el código armado con el nombre no es del proveedor; el escrito, sí',()=>{
    const auto={sku:'PERFIL-LED-3-M',observed:{autoSku:'PERFIL-LED-3-M'}},of=(more:object)=>{const ficha=item('p','Perfil LED 3 m',{lengthMm:3000,...more});return buy([cut('Perfil LED 17 × 8 mm',900,1,ficha)],[ficha])[0].sku;};
    expect([of(auto),of({...auto,sku:'PLC'}),of({sku:'PLC'})]).toEqual([null,'PLC','PLC']);
    const hinge=(more:object)=>matchFicha([item('b','Bisagra codo 0',more)],'hinge',null,{codo:0} as never).ficha?.sku;
    expect([hinge({sku:'BISAGRA',observed:{autoSku:'BISAGRA'}}),hinge({sku:'H1'})]).toEqual([null,'H1']);
  });
});

describe('tapas y clips del perfil que va',()=>{
  const PLC=item('plc','Perfil LED de aplicar Grupo Euro PLC, 3 m'),PLE=item('ple','Perfil LED de embutir Grupo Euro PLE, 3 m'),cap=item('tc','Tapa para perfil LED Grupo Euro PLC'),clip=item('gc','Grampa para perfil LED Grupo Euro PLC'),capE=item('te','Tapa para perfil LED Grupo Euro PLE'),any=item('tx','Tapa para perfil LED');
  const parts=(lines:HardwareLine[],catalog:HardwareCatalogItem[])=>buy(lines,catalog).filter(i=>/^(Tapa|Clip|Grampa)/.test(i.name)).map(i=>[i.catalogId,i.quantity,i.pending.join()]);
  const run=(ficha?:HardwareCatalogItem,quantity=1)=>cut('Perfil LED 17 × 8 mm',900,quantity,ficha);
  it('PLC, PLE y un perfil sin ficha',()=>{
    expect(parts([run(PLC)],[PLC,cap,clip])).toEqual([['tc',2,''],['gc',2,'']]);
    expect(parts([run(PLE)],[PLE,cap,clip])).toEqual([[null,2,'Elegir ficha'],[null,2,'Elegir ficha']]);
    expect(parts([run()],[cap,clip])).toEqual([[null,2,'Elegir ficha'],[null,2,'Elegir ficha']]);
    expect(parts([run(PLE)],[PLE])).toEqual([[null,2,'Sin ficha'],[null,2,'Sin ficha']]);
  });
  it('cada perfil con la suya; una que no nombra perfil va con cualquiera',()=>{
    expect(parts([run(PLC,2),{...run(PLE),key:'otro'}],[PLC,PLE,cap,capE,clip]).filter(row=>row[0]!=='gc').slice(0,2)).toEqual([['tc',4,''],['te',2,'']]);
    expect(parts([run(PLE)],[PLE,cap,any])[0]).toEqual(['tx',2,'']);
  });
});
