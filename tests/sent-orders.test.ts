import {describe,expect,it} from 'vitest';
import {compareSent,dayText,summaryText,type NowOrder,type Sent,type SentPiece} from '../sketchup_offline/ui/sentOrders';

// 0.8.56 · Cambios desde el TXT: lo mandado contra lo que hay hoy. Medidas y cuentas a mano.
type Edges=SentPiece['edges'];
const none:Edges=[null,null,null,null],long:Edges=['c1',null,null,null];
const piece=(id:string,name='Lateral',base=720,height=300,edges:Edges=none,code=''):SentPiece=>({id,code,name,base,height,edges});
const today=new Date('2026-12-24T10:00:00');
const roble={key:'r|180',name:'Roble',sku:'R',thicknessMm:18,grain:true as boolean|null},blanco={key:'b|180',name:'Blanco',sku:'B',thicknessMm:18,grain:false as boolean|null};
const board=(of:typeof roble,pieces:SentPiece[],patch={})=>({...of,savedAt:'2026-12-12T09:30:00-03:00',edgeNames:{c1:'Canto Roble'},pieces,...patch});
const sent=(...boards:Sent['boards']):Sent=>({status:'ok',boards,outside:[]});
const now=(...boards:{of:typeof roble;pieces:SentPiece[]}[]):NowOrder=>({boards:boards.map(({of,pieces})=>({...of,pieces})),outside:[],edgeNames:{c1:'Canto Roble',c2:'Canto Blanco'}});
const lines=(a:Sent,b:NowOrder)=>compareSent(a,b).boards.flatMap(item=>[...item.notes,...item.rows.map(row=>`${row.tag}: ${row.name}${row.count>1?` ×${row.count}`:''}${row.text?` · ${row.text}`:''}`)]);
const summary=(a:Sent,b:NowOrder)=>summaryText(compareSent(a,b),today);

describe('igual al TXT',()=>{
  it('lo dice con la fecha',()=>{
    const pieces=[piece('1/1'),piece('1/2')];
    expect(summary(sent(board(roble,pieces)),now({of:roble,pieces}))).toBe('Igual al TXT del 12/12.');
    expect(summary(sent(board(roble,pieces),board(blanco,[piece('1/3')])),now({of:roble,pieces},{of:blanco,pieces:[piece('1/3')]}))).toBe('Igual a los TXT del 12/12.');
    expect(summary(sent(board(roble,pieces),board(blanco,[piece('1/3')],{savedAt:'2026-12-20T09:00:00-03:00'})),now({of:roble,pieces},{of:blanco,pieces:[piece('1/3')]}))).toBe('Igual al último TXT de cada placa.');
    expect([dayText('2026-01-05T23:59:00-03:00',today),dayText('2025-12-31T10:00:00-03:00',today)]).toEqual(['05/01','31/12/2025']);
  });
  it('un nombre o un código nuevos no son un cambio de pedido',()=>{
    const result=compareSent(sent(board(roble,[piece('1/1'),piece('1/2')])),now({of:roble,pieces:[piece('1/1','Costado'),piece('1/2','Lateral',720,300,none,'M01·P02')]}));
    expect([result.boards,result.renamed,summaryText(result,today)]).toEqual([[],2,'Igual al TXT del 12/12.']);
  });
  it('agrupar, desagrupar, copiar y borrar el original, dar vuelta la pieza y el redondeo tampoco',()=>{
    const before=[piece('1/11'),piece('1/12','Base',500,300,long)];
    const same=(pieces:SentPiece[],a=before)=>expect(lines(sent(board(roble,a)),now({of:roble,pieces}))).toEqual([]);
    same([piece('9/1/11'),piece('9/1/12','Base',500,300,long)]);                       // agrupado adentro de otro
    same([piece('11'),piece('12','Base',500,300,long)]);                               // desagrupado
    same([piece('2/11'),piece('2/12','Base',500,300,long)]);                           // copiado, y borrado el original
    same([piece('1/91'),piece('1/92','Base',500,300,long)]);                           // ids nuevos y todo igual
    same([piece('1/11',undefined,720.04,300),piece('1/12','Base',500,300,[null,'c1',null,null])]);
  });
  it('en una placa sin veta, girar la pieza es la misma',()=>{
    const a=sent(board(blanco,[piece('1/1','Lateral',720,300,long)])),turned=piece('1/1','Lateral',300,720,[null,null,null,'c1']);
    expect(lines(a,now({of:blanco,pieces:[turned]}))).toEqual([]);
    expect(lines(sent(board(roble,[piece('1/1','Lateral',720,300,long)])),now({of:roble,pieces:[turned]}))).toEqual(['Cambió: Lateral · Veta girada: 720 × 300 → 300 × 720']);
  });
});

describe('qué cambió',()=>{
  it('nuevas, sacadas y cambiadas, un renglón por pieza y las iguales juntas',()=>{
    const a=sent(board(roble,[piece('1/1'),piece('1/2'),piece('1/3','Base',500,300),piece('1/4','Estante',400,250)]));
    const b=now({of:roble,pieces:[piece('1/1',undefined,700),piece('1/2',undefined,700),piece('1/3','Base',500,300,['c1','c1','c1',null]),piece('1/7','Zócalo',500,80)]});
    expect(lines(a,b)).toEqual(['Nueva: Zócalo · 500 × 80','Cambió: Base · Cantos: ninguno → 2 largos y 1 ancho','Cambió: Lateral ×2 · Largo 720 → 700','Sacada: Estante · 400 × 250']);
    expect(summary(a,b)).toBe('Cambió desde el TXT del 12/12: 1 nueva, 3 cambiadas y 1 sacada.');
  });
  it('largo, ancho y canto a la vez; el producto se nombra solo si es lo que cambió',()=>{
    const a=sent(board(roble,[piece('1/1','Lateral',720,300,long)]));
    expect(lines(a,now({of:roble,pieces:[piece('1/1','Lateral',1200.5,280,none)]}))).toEqual(['Cambió: Lateral · Largo 720 → 1.200,5, ancho 300 → 280, cantos: 1 largo → ninguno']);
    expect(lines(a,now({of:roble,pieces:[piece('1/1','Lateral',720,300,['c2',null,null,null])]}))).toEqual(['Cambió: Lateral · Cantos: 1 largo de Canto Roble → 1 largo de Canto Blanco']);
  });
  it('más o menos de lo mismo se dice como cantidad',()=>{
    const two=[piece('1/1'),piece('1/2')],four=[...two,piece('1/3'),piece('1/4')];
    expect(lines(sent(board(roble,two)),now({of:roble,pieces:four}))).toEqual(['Nueva: Lateral ×2 · Cantidad 2 → 4']);
    expect(lines(sent(board(roble,four)),now({of:roble,pieces:two}))).toEqual(['Sacada: Lateral ×2 · Cantidad 4 → 2']);
  });
  it('de una placa a otra es la misma pieza, contada una vez',()=>{
    const a=sent(board(roble,[piece('1/1'),piece('1/2')]),board(blanco,[piece('1/3','Base',500,300)]));
    const b=now({of:roble,pieces:[piece('1/2')]},{of:blanco,pieces:[piece('1/1',undefined,700),piece('1/3','Base',500,300)]});
    expect(lines(a,b)).toEqual(['Otra placa: Lateral · Pasó a Blanco · 18 mm. Largo 720 → 700','Otra placa: Lateral · Viene de Roble · 18 mm. 700 × 300']);
    expect(summary(a,b)).toBe('Cambió desde los TXT del 12/12: 1 pasó a otra placa.');
  });
  it('una placa entera que cambió de material, y una sin TXT, no inventan piezas nuevas',()=>{
    const b=now({of:blanco,pieces:[piece('1/1'),piece('1/2'),piece('2/9','Otra',100,100)]}),result=compareSent(sent(board(roble,[piece('1/1'),piece('1/2')])),b);
    expect(lines(sent(board(roble,[piece('1/1'),piece('1/2')])),b)).toEqual(['Ya no está en el proyecto.','Otra placa: Lateral ×2 · Pasó a Blanco · 18 mm']);
    expect([result.counts,result.unsent]).toEqual([{added:0,removed:0,changed:0,moved:2},['Blanco · 18 mm']]);
  });
  it('la misma placa con la ficha rehecha sigue siendo la misma',()=>{
    expect(lines(sent(board(roble,[piece('1/1')])),now({of:{...roble,key:'otro|180'},pieces:[piece('1/1')]}))).toEqual([]);
  });
  it('dice por qué una pieza dejó de ir, y no opina de los muebles que hoy no están en la guía',()=>{
    const b=now({of:roble,pieces:[piece('1/2')]});b.outside=[{id:'1/1',reason:'Sin placa'}];
    expect(lines(sent(board(roble,[piece('1/1'),piece('1/2')])),b)).toEqual(['Sacada: Lateral · Sin placa']);
    const away={...sent(board(roble,[piece('1/2'),piece('5/1')])),outside:['5/1']},result=compareSent(away,now({of:roble,pieces:[piece('1/2')]}));
    expect([result.boards,result.outside]).toEqual([[],1]);
  });
  it('la veta de la ficha se dice en la placa',()=>{
    const b=now({of:{...roble,grain:false},pieces:[piece('1/1')]}),a=sent(board(roble,[piece('1/1')]));
    expect(lines(a,b)).toEqual(['La ficha ahora dice sin veta.']);expect(summary(a,b)).toBe('Cambió desde el TXT del 12/12: la veta de Roble · 18 mm.');
  });
  it('una copia al lado del original es nueva; con el mismo id adentro no se confunden',()=>{
    expect(lines(sent(board(roble,[piece('1/11')])),now({of:roble,pieces:[piece('1/11'),piece('2/11')]}))).toEqual(['Nueva: Lateral · Cantidad 1 → 2']);
    // Dos candidatas distintas para la misma: no se adivina.
    expect(lines(sent(board(roble,[piece('1/11')])),now({of:roble,pieces:[piece('2/11',undefined,700),piece('3/11',undefined,650)]}))).toEqual(['Nueva: Lateral · 650 × 300','Nueva: Lateral · 700 × 300','Sacada: Lateral · 720 × 300']);
  });
  it('dos copias mandadas en placas distintas no son la misma pieza de hoy',()=>{
    const a=sent(board(roble,[piece('1/11')]),board(blanco,[piece('2/11')])),b=now({of:roble,pieces:[]},{of:blanco,pieces:[piece('3/11')]}),{counts}=compareSent(a,b);
    // Se mandaron dos y hoy hay una: falta una, y ninguna «pasó a otra placa».
    expect(counts).toEqual({added:0,changed:0,moved:0,removed:1});expect(lines(a,b)).toEqual(['Sacada: Lateral · 720 × 300']);
  });
  it('la misma pieza mandada en dos TXT, uno viejo, sigue siendo una',()=>{
    const a=sent(board(roble,[piece('1/11')]),board(blanco,[piece('1/11')])),b=now({of:roble,pieces:[]},{of:blanco,pieces:[piece('9/1/11')]});
    expect(compareSent(a,b).counts).toEqual({added:0,changed:0,moved:1,removed:0});
  });
  it('la copia de un mueble que sigue en el modelo, fuera de la guía, es una pieza nueva',()=>{
    const a={...sent(board(roble,[piece('1/11')])),outside:['1/11']},result=compareSent(a,now({of:roble,pieces:[piece('2/11')]}));
    expect([result.counts,result.outside]).toEqual([{added:1,changed:0,moved:0,removed:0},1]);
  });
  it('cuando no hay certeza, no compara',()=>{
    for(const status of ['none','other_file','different','damaged','newer','unreadable'] as const)expect(compareSent({status,boards:[]},now({of:roble,pieces:[piece('1/1')]})).boards).toEqual([]);
  });
});

it('500 piezas en 6 placas, reagrupadas y con la mitad cambiada, no demoran el panel',()=>{
  const of=Array.from({length:6},(_,i)=>({...roble,key:`m${i}|180`,name:`Material ${i}`}));
  const at=(i:number,base=700)=>piece(`${1+i%40}/${i}`,`Pieza ${i%60}`,base+i%60,300,i%3?long:none);
  const a=sent(...of.map((item,b)=>board(item,Array.from({length:500},(_,i)=>at(i)).filter((_,i)=>i%6===b))));
  const b=now(...of.map((item,b)=>({of:item,pieces:Array.from({length:500},(_,i)=>({...at(i,i%2?700:690),id:`99/${1+i%40}/${i}`})).filter((_,i)=>(i%50?i:i+1)%6===b)})));
  compareSent(a,b);const start=performance.now(),result=compareSent(a,b),took=performance.now()-start;
  expect(result.counts.added+result.counts.removed).toBe(0);expect(result.counts.moved).toBe(10);expect(result.counts.changed).toBeGreaterThan(200);
  expect(took).toBeLessThan(400); // medido: unos 50 ms; el límite deja aire para una máquina ocupada
});
