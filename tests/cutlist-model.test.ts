import {describe,expect,it} from 'vitest';
import {CSV_HEADER,DEFAULT_OPTIONS,buildEdgeSections,buildSections,codeText,cutlistCsv,designationDetail,edgeTotals,filterPieces,finalMm,focusLabel,formatM2,formatM3,formatMetres,grainNote,hardwareOf,hexColor,
  highlightNotice,listTotals,wholeFurniture,missingLabels,edgeCells,grainText,SIDES,SIDE_NAMES,nextFocus,parseOptions,rowLetter,sectionTitle,sheetTotals,stripDesignation,summaryRows,volumeText,
  type CutlistData,type CutlistEdge,type CutlistHighlight,type CutlistPiece,type CutlistStrip} from '../sketchup_offline/ui/cutlistModel';

const LABELS={arr:'Largo superior',aba:'Largo inferior',izq:'Ancho izquierdo',der:'Ancho derecho'} as const;
const edge=(side:CutlistEdge['side'],lengthMm:number,extra:Partial<CutlistEdge>={}):CutlistEdge=>({side,status:'none',lengthMm,...extra});
const abs=(side:CutlistEdge['side'],lengthMm:number)=>edge(side,lengthMm,{status:'catalog',catalogId:'abs',sku:'ABS-22',name:'Canto ABS 22',edgeKey:'catalog:abs'});
const painted=(side:CutlistEdge['side'],lengthMm:number)=>edge(side,lengthMm,{status:'observed',observedIds:['m9'],name:'Canto pintado',edgeKey:'model:m9'});
// Tiras como las arma Ruby (Cutlist.strips): ABS con ancho de ficha 22; el pintado, con el espesor de la pieza.
function strips(edges:CutlistEdge[],thickness:number,rectangular=true):CutlistStrip[]{
  return edges.filter(e=>e.edgeKey).map(e=>({side:e.side,label:LABELS[e.side],edgeKey:e.edgeKey!,lengthMm:e.lengthMm,widthMm:e.edgeKey==='catalog:abs'?22:thickness,widthApprox:e.edgeKey!=='catalog:abs',approximate:!rectangular}));
}
function piece(id:string,extra:Partial<CutlistPiece>={}):CutlistPiece{
  const base:CutlistPiece={id,ids:[id],code:'',codes:[],name:`Pieza ${id}`,furnitureId:'1',furnitureName:'Bajo mesada',quantity:1,lengthMm:700,widthMm:450,thicknessMm:18,rectangular:true,mirrored:false,
    material:{source:'catalog',catalogId:'mel',name:'Melamina Blanca',sku:'MEL-18'},sectionKey:'catalog:mel|18.0',
    edges:[abs('arr',700),edge('aba',700),painted('izq',450),edge('der',450)],strips:[],grain:'none',notes:[],...extra};
  return {...base,strips:extra.strips||strips(base.edges,base.thicknessMm,base.rectangular)};
}
const data:CutlistData={schema:1,complete:true,readOnly:true,modelName:'Cocina Ana',unit:'mm',furniture:[{id:'1',name:'Bajo mesada'},{id:'2',name:'Alacena'}],
  sections:[{key:'catalog:mel|18.0',source:'catalog',kind:'sheet',name:'Melamina Blanca',sku:'MEL-18',catalogId:'mel',thicknessMm:18,format:[2750,1830],grain:true,colorRgb:[240,238,230],missing:[]},
            {key:'catalog:mel|15.0',source:'catalog',kind:'sheet',name:'Melamina Blanca',sku:'MEL-18',catalogId:'mel',thicknessMm:15,missing:['veta']},
            {key:'none|18.0',source:'none',kind:'unknown',name:'Sin material',thicknessMm:18,missing:[]}],
  edgeSections:[{key:'catalog:abs',source:'catalog',kind:'edge',name:'Canto ABS 22',sku:'ABS-22',catalogId:'abs',thicknessMm:0.45,widthMm:22,colorRgb:[30,60,200],missing:[]},
                {key:'model:m9',source:'model',kind:'edge',name:'Canto pintado',observedIds:['m9'],thicknessMm:null,widthMm:null,missing:['ficha']}],
  pieces:[piece('1/1',{code:'M01·P01',codes:['M01·P01','M01·P02'],ids:['1/1','1/2'],quantity:2,name:'Lateral'}),
          piece('1/3',{code:'M01·P03',codes:['M01·P03'],name:'Estante',lengthMm:600,widthMm:300,edges:[abs('arr',600),edge('aba',600),painted('izq',300),edge('der',300)],grain:'width'}),
          piece('1/4',{name:'Fondo',thicknessMm:15,sectionKey:'catalog:mel|15.0',lengthMm:400,widthMm:300,edges:[edge('arr',400),edge('aba',400),edge('izq',300),edge('der',300)]}),
          piece('2/1',{name:'Puerta alacena',furnitureId:'2',furnitureName:'Alacena',material:null,sectionKey:'none|18.0',rectangular:false,edges:[edge('arr',700,{status:'unknown'}),edge('aba',700),edge('izq',450),edge('der',450)]})]};

describe('listado de piezas: secciones y filtros',()=>{
  it('agrupa las placas por material y espesor en el orden de Ruby y omite secciones vacías',()=>{
    const sections=buildSections(data);
    expect(sections.map(s=>[s.info.name,s.info.thicknessMm,s.pieces.map(p=>p.id)])).toEqual([['Melamina Blanca',18,['1/1','1/3']],['Melamina Blanca',15,['1/4']],['Sin material',18,['2/1']]]);
    expect(buildSections(data,{furnitureId:'2'}).map(s=>s.info.key)).toEqual(['none|18.0']);
  });
  it('filtra por mueble y busca por código o nombre sin tildes ni mayúsculas',()=>{
    expect(filterPieces(data.pieces,{furnitureId:'1'}).map(p=>p.id)).toEqual(['1/1','1/3','1/4']);
    expect(filterPieces(data.pieces,{query:'p02'}).map(p=>p.id)).toEqual(['1/1']);
    expect(filterPieces(data.pieces,{query:'ESTANTÉ'}).map(p=>p.id)).toEqual(['1/3']);
    expect(filterPieces(data.pieces,{query:'puerta',furnitureId:'1'})).toEqual([]);
  });
  it('una pieza con sección desconocida no se pierde',()=>{
    const extra={...data,pieces:[...data.pieces,piece('3/1',{sectionKey:'model:x|9.0',thicknessMm:9,material:{source:'model',name:'Pintura',observedId:'x'}})]};
    expect(buildSections(extra).at(-1)!.info).toMatchObject({key:'model:x|9.0',source:'model',kind:'unknown',name:'Pintura',thicknessMm:9});
  });
});

describe('listado de piezas: secciones de cantos',()=>{
  it('una sección por canto con una tira por pieza y lado, letras A, B, C…',()=>{
    const [first,second]=buildEdgeSections(data);
    expect(first.info.key).toBe('catalog:abs');
    expect(first.rows.map(r=>[r.letter,stripDesignation(r.piece,r.strip),r.piece.quantity,r.strip.lengthMm])).toEqual([['A','Lateral – Largo superior',2,700],['B','Estante – Largo superior',1,600]]);
    expect(second.rows.map(r=>[r.letter,stripDesignation(r.piece,r.strip)])).toEqual([['A','Lateral – Ancho izquierdo'],['B','Estante – Ancho izquierdo']]);
    // 2 × 0,7 + 0,6 = 2 m; × 22 mm = 0,044 m²; × 0,45 mm.
    expect(first.totals).toEqual({strips:3,lengthM:2,areaM2:0.044,volumeM3:0.0000198});
    // Sin ficha: ancho = espesor de la pieza (18 mm) y sin m³.
    expect(second.totals).toEqual({strips:3,lengthM:1.2,areaM2:0.0216,volumeM3:null});
  });
  it('los cantos siguen el filtro y un canto que Ruby no listó no se pierde',()=>{
    expect(buildEdgeSections(data,{query:'estante'}).map(s=>s.rows.length)).toEqual([1,1]);
    expect(buildEdgeSections(data,{furnitureId:'2'})).toEqual([]);
    const orphan=buildEdgeSections({...data,edgeSections:[]});
    expect(orphan.map(s=>[s.info.key,s.info.name,s.info.missing])).toEqual([['catalog:abs','Canto ABS 22',['ficha']],['model:m9','Canto pintado',['ficha']]]);
  });
  it('letras de fila más allá de la Z',()=>{
    expect([0,1,25,26,27,51,52,701,702].map(rowLetter)).toEqual(['A','B','Z','AA','AB','AZ','BA','ZZ','AAA']);
  });
});

describe('listado de piezas: resumen por material',()=>{
  it('placas, después cantos y al final lo que no tiene tipo, con sus Σ y avisos',()=>{
    const rows=summaryRows(buildSections(data),buildEdgeSections(data));
    expect(rows.map(r=>[r.kind,r.name,r.count])).toEqual([['sheet','Melamina Blanca',3],['sheet','Melamina Blanca',1],['edge','Canto ABS 22',3],['edge','Canto pintado',3],['unknown','Sin material',1]]);
    // 2 × 0,7 × 0,45 + 0,6 × 0,3 = 0,81 m²; × 18 mm = 0,01458 m³; largo 2 × 0,7 + 0,6.
    expect(rows[0]).toMatchObject({lengthM:2,areaM2:0.81,volumeM3:0.01458,color:'#f0eee6',warnings:[],catalogId:'mel',thicknessMm:18});
    expect(rows[1].warnings).toEqual(['Veta no definida']);
    expect(rows[2]).toMatchObject({thicknessMm:0.45,widthMm:22,widthApprox:false,color:'#1e3cc8'});
    expect(rows[3]).toMatchObject({widthMm:18,widthApprox:true,warnings:['Sin ficha en la biblioteca'],volumeM3:null,catalogId:null});
    // Sin tipo: las celdas Σ quedan rayadas (sin área ni volumen).
    expect(rows[4]).toMatchObject({kind:'unknown',areaM2:null,volumeM3:null,color:null});
  });
  it('Σ con las mismas cuentas que Ruby, sin redondear dos veces',()=>{
    expect(sheetTotals([data.pieces[0]])).toEqual({pieces:2,lengthM:1.4,areaM2:0.63,volumeM3:0.01134});
    expect(sheetTotals([])).toEqual({pieces:0,lengthM:0,areaM2:0,volumeM3:0});
    expect(edgeTotals([],0.45)).toEqual({strips:0,lengthM:0,areaM2:0,volumeM3:0});
  });
  it('avisos de la ficha y color de muestra',()=>{
    expect(missingLabels(['ancho','SKU','espesor','largo','veta','ficha','tipo','precio'])).toEqual(['Ancho no definido','SKU no definido','Espesor no definido','Largo no definido','Veta no definida','Sin ficha en la biblioteca','Tipo no definido','Precio no definido']);
    expect(missingLabels(undefined)).toEqual([]);
    expect(hexColor([255,0,16])).toBe('#ff0010');expect(hexColor([256,0,0])).toBeNull();expect(hexColor(null)).toBeNull();
  });
});

describe('listado de piezas: textos de celda',()=>{
  it('0.8.51: el detalle chico es el código y el mueble; medidas y material ya están en las columnas y en el título',()=>{
    expect(designationDetail(data.pieces[0])).toBe('M01·P01, P02 · Bajo mesada');
    expect(designationDetail(data.pieces[3])).toBe('Alacena');
  });
  it('0.8.51: un volumen que daría «0,000 m³» se muestra como «—»; el resto, igual',()=>{
    expect([null,0,0.00004].map(volumeText)).toEqual(['—','—','—']);
    expect([0.0005,0.0043].map(volumeText)).toEqual(['0,001 m³','0,004 m³']);
  });
  it('la búsqueda va por nombre y por cualquiera de los códigos, nunca por mueble, medida ni material',()=>{
    const ids=(query:string)=>filterPieces(data.pieces,{query}).map(item=>item.id);
    expect(ids('lateral')).toEqual(['1/1']);expect(ids('m01·p02')).toEqual(['1/1']);
    for(const query of ['700','melamina','bajo mesada'])expect(ids(query)).toEqual([]);
  });
  it('medidas finales en mm con «~» si son aproximadas, y unidades del resumen',()=>{
    expect(finalMm(609.6)).toBe('609,6 mm');expect(finalMm(1150,true)).toBe('~ 1150 mm');
    expect(formatMetres(3.028)).toBe('3,03 m');expect(formatM2(0.24)).toBe('0,24 m²');expect(formatM3(0.0043)).toBe('0,004 m³');
    expect(sectionTitle({name:'Melamina',thicknessMm:18})).toBe('Melamina / 18 mm');expect(sectionTitle({name:'Canto',thicknessMm:null})).toBe('Canto');
  });
  it('código agrupado muestra el módulo una vez',()=>{
    expect(codeText(data.pieces[0])).toBe('M01·P01, P02');
    expect(codeText(data.pieces[2])).toBe('');
    expect(codeText(piece('x',{codes:['P1','P2','P3','P4','P5']}))).toBe('P1, P2, P3 +2');
  });
  it('nota de fibra solo para placas con veta',()=>{
    const [white,thin]=buildSections(data);
    expect(grainNote(white.info,white.pieces)).toBe('La fibra sigue la longitud, salvo donde se indica');
    expect(grainNote(white.info,[data.pieces[0]])).toBe('La fibra sigue la longitud');
    expect(grainNote(thin.info,thin.pieces)).toBeUndefined();
  });
});

describe('listado de piezas: opciones y CSV',()=>{
  it('opciones guardadas: valores válidos y el resto por defecto',()=>{
    expect(parseOptions(null)).toEqual(DEFAULT_OPTIONS);expect(parseOptions('{roto')).toEqual(DEFAULT_OPTIONS);
    expect(parseOptions(JSON.stringify({volume:false,area:'no',extra:true}))).toEqual({...DEFAULT_OPTIONS,volume:false});
  });
  it('CSV de lo que se ve: «;», coma decimal, CRLF, una fila por pieza y por tira',()=>{
    const csv=cutlistCsv(buildSections(data),buildEdgeSections(data));
    const lines=csv.split('\r\n');expect(lines.at(-1)).toBe('');
    expect(lines[0]).toBe(CSV_HEADER.join(';'));
    expect(lines.slice(1,-1)).toEqual([
      // 0.8.44: al final, ID mueble, SKU, Unidad, Veta y el canto de cada lado (sup, inf, izq, der).
      'Placa;Melamina Blanca;18;A;Lateral;Bajo mesada;M01·P01, P02;2;700;450;18;No;;1;MEL-18;u;Sin veta;Canto ABS 22;;Canto pintado;',
      'Placa;Melamina Blanca;18;B;Estante;Bajo mesada;M01·P03;1;600;300;18;No;;1;MEL-18;u;A lo ancho (A);Canto ABS 22;;Canto pintado;',
      'Placa;Melamina Blanca;15;A;Fondo;Bajo mesada;;1;400;300;15;No;Veta no definida;1;MEL-18;u;Sin veta;;;;',
      'Sin tipo;Sin material;18;A;Puerta alacena;Alacena;;1;700;450;18;Sí;;2;;u;Sin veta;Sin leer;;;',
      'Canto;Canto ABS 22;0,45;A;Lateral – Largo superior;Bajo mesada;M01·P01, P02;2;700;22;0,45;No;;1;ABS-22;u;;;;;',
      'Canto;Canto ABS 22;0,45;B;Estante – Largo superior;Bajo mesada;M01·P03;1;600;22;0,45;No;;1;ABS-22;u;;;;;',
      // SAL-13: el largo de la tira es exacto; lo estimado es el ancho (la ficha no lo tiene), y va como aviso.
      'Canto;Canto pintado;;A;Lateral – Ancho izquierdo;Bajo mesada;M01·P01, P02;2;450;18;;No;Sin ficha en la biblioteca, A estimado con el espesor de la pieza;1;;u;;;;;',
      'Canto;Canto pintado;;B;Estante – Ancho izquierdo;Bajo mesada;M01·P03;1;300;18;;No;Sin ficha en la biblioteca, A estimado con el espesor de la pieza;1;;u;;;;;']);
  });
  it('CSV: «Aproximada» solo para la medida de una pieza no rectangular, también en sus tiras (SAL-13)',()=>{
    const curved={...data,pieces:[piece('3/1',{name:'Tapa curva',furnitureId:'3',furnitureName:'Isla',rectangular:false})]};
    const rows=cutlistCsv(buildSections(curved),buildEdgeSections(curved)).split('\r\n').slice(1,-1).map(line=>line.split(';'));
    expect(rows.map(row=>[row[0],row[4],row[11]])).toEqual([['Placa','Tapa curva','Sí'],['Canto','Tapa curva – Largo superior','Sí'],['Canto','Tapa curva – Ancho izquierdo','Sí']]);
  });
  it('CSV: columnas nuevas al final, sin correr las de 0.8.43 (SAL-02, SAL-04, SAL-05)',()=>{
    expect(CSV_HEADER.slice(0,13)).toEqual(['Tipo','Material','Espesor material (mm)','No.','Designación','Mueble','Código','Cant.','L (mm)','A (mm)','E (mm)','Aproximada','Aviso de la ficha']);
    expect(CSV_HEADER.slice(13)).toEqual(['ID mueble','SKU','Unidad','Veta','Canto largo sup','Canto largo inf','Canto ancho izq','Canto ancho der']);
    const rows=cutlistCsv(buildSections(data),buildEdgeSections(data)).split('\r\n').slice(1,-1).map(line=>line.split(';'));
    expect(rows.every(row=>row.length===CSV_HEADER.length)).toBe(true);
  });
  it('CSV: veta por pieza y canto por lado con los lados de la tabla de Muebles (SAL-05, SAL-13)',()=>{
    expect([grainText({...data.pieces[0],grain:'length'}),grainText({...data.pieces[0],grain:'width'}),grainText({...data.pieces[0],grain:'none'}),grainText({...data.pieces[0],grain:null})])
      .toEqual(['A lo largo (L)','A lo ancho (A)','Sin veta','']);
    expect(edgeCells(data.pieces[0])).toEqual(['Canto ABS 22','','Canto pintado','']);
    // Sin nombre, el SKU; sin datos de cantos (respuesta anterior), cuatro vacíos.
    expect(edgeCells({...data.pieces[0],edges:[edge('arr',700,{status:'catalog',sku:'ABS-22'}),edge('aba',700,{status:'unknown'}),edge('izq',450),edge('der',450,{status:'observed'})]})).toEqual(['ABS-22','Sin leer','','Canto']);
    expect(edgeCells({...data.pieces[0],edges:undefined as unknown as CutlistEdge[]})).toEqual(['','','','']);
    expect(SIDES.map(side=>SIDE_NAMES[side])).toEqual(['Largo superior','Largo inferior','Ancho izquierdo','Ancho derecho']);
    // Una tira de Ruby anterior (rótulo viejo) se nombra igual por su lado.
    expect(stripDesignation(data.pieces[0],{...data.pieces[0].strips[0],label:'Longitud del borde 1'})).toBe('Lateral – Largo superior');
  });
  it('0.8.52: cada «Sin leer» del CSV dice el motivo en «Aviso de la ficha», sin tocar las otras columnas',()=>{
    const row=(edges:CutlistEdge[],extra:Partial<CutlistPiece>={},missing:string[]=[])=>{
      const sections=buildSections({...data,pieces:[{...data.pieces[0],strips:[],edges,...extra}]}).map(section=>({...section,info:{...section.info,missing}}));
      return cutlistCsv(sections,[]).split('\r\n')[1].split(';');};
    const unknown=(side:CutlistEdge['side'],reason?:CutlistEdge['reason'],paintedNames?:string[])=>edge(side,700,{status:'unknown',reason,paintedNames});
    const clean=row([edge('arr',700),edge('aba',700),edge('izq',450),edge('der',450)]);expect(clean[12]).toBe('');
    // Un motivo por grupo de lados, después de lo que le falta a la ficha.
    const mixed=row([unknown('arr','untyped',['Retazo']),unknown('aba','untyped',['Retazo']),unknown('izq','partial',['ABS']),edge('der',450)],{},['veta']);
    expect(mixed[12]).toBe('Veta no definida, Sin leer largo superior / largo inferior: Retazo (no es de tipo canto), Sin leer ancho izquierdo: ABS (canto en una parte del lado o más de uno)');
    expect(mixed.slice(17)).toEqual(['Sin leer','Sin leer','Sin leer','']);
    expect([...mixed.slice(0,12),...mixed.slice(13,17)]).toEqual([...clean.slice(0,12),...clean.slice(13,17)]);
    // Todos los motivos que manda Ruby (Cutlist.side_paint) tienen texto.
    const why=(reason:CutlistEdge['reason'],names?:string[],extra?:Partial<CutlistPiece>)=>row([unknown('arr',reason,names)],extra)[12];
    expect([why('scan'),why('shape'),why('unpainted'),why('same'),why('painted',['ABS']),why('painted',['ABS'],{rectangular:false}),why('board',['Roble']),why('untyped',[' '])]).toEqual([
      'Sin leer largo superior: no se pudo leer la pieza','Sin leer largo superior: no hay una cara plana en ese lado','Sin leer largo superior: sin pintar','Sin leer largo superior: mismo material que la placa',
      'Sin leer largo superior: ABS (no se pudo tomar para Maderera)','Sin leer largo superior: ABS (la pieza no es rectangular)','Sin leer largo superior: Roble (es otra placa)','Sin leer largo superior: Material sin nombre (no es de tipo canto)']);
    expect(row(SIDES.map(side=>unknown(side,'scan')))[12]).toBe('Sin leer los 4 lados: no se pudo leer la pieza');
    // Un canto leído no lleva motivo; sin motivo (respuesta vieja) no se inventa uno.
    expect(row([edge('arr',700,{reason:'board',paintedNames:['Roble']}),unknown('aba')])[12]).toBe('');
  });
  it('0.8.50: el CSV filtrado lleva los herrajes de las piezas que incluye y nada más',()=>{
    const [lateral,estante]=data.pieces,line=(name:string,...pieces:CutlistPiece[])=>({name,lengthMm:null,ficha:null,warning:null,sources:pieces.map(source=>({piece:source,quantity:2}))});
    const lines=[line('Bisagra',lateral,estante),line('Corredera',estante)],only=buildSections(data,{query:'lateral'}),ids=new Set(only.flatMap(section=>section.pieces.map(item=>item.id)));
    expect(hardwareOf(lines,ids).map(item=>[item.name,item.sources.map(source=>source.piece.id)])).toEqual([['Bisagra',['1/1']]]);
    const rows=cutlistCsv(only,[],hardwareOf(lines,ids)).split('\r\n').filter(row=>row.startsWith('Herraje'));
    expect(rows).toHaveLength(1);expect(rows[0]).toContain('Bisagra – Lateral');
    expect(hardwareOf(lines,new Set())).toEqual([]);expect(lines[0].sources).toHaveLength(2);
    expect([...wholeFurniture(data.pieces,new Set(['1/1','2/1']))]).toEqual(['2']);
  });
  it('0.8.50: el total de arriba cuenta lo mismo que la tabla: «Sin material» no es un material ni suma m²',()=>{
    const sections=buildSections(data),totals=listTotals(sections),table=summaryRows(sections,[]).reduce((sum,row)=>sum+(row.areaM2??0),0);
    expect(totals).toMatchObject({pieces:5,materials:2,unassigned:1});expect(totals.areaM2).toBeCloseTo(table,6);
  });
  it('CSV protege comillas, separadores y fórmulas',()=>{
    const tricky={...data,pieces:[piece('9/1',{name:'=SUMA(A1); "tapa"',furnitureName:'+Mueble',edges:[edge('arr',700),edge('aba',700),edge('izq',450),edge('der',450)]})]};
    const line=cutlistCsv(buildSections(tricky),[]).split('\r\n')[1];
    expect(line).toBe('Placa;Melamina Blanca;18;A;"\'=SUMA(A1); ""tapa""";\'+Mueble;;1;700;450;18;No;;1;MEL-18;u;Sin veta;;;;');
  });

  it('ver en SketchUp: recorrido de instancias y avisos de la fila',()=>{
    // Todas → 1 → 2 → 3 → todas; hacia atrás al revés. Una sola instancia no se recorre.
    const forward:(number|null)[]=[null];for(let i=0;i<4;i++)forward.push(nextFocus(forward.at(-1)!,3,1));
    expect(forward).toEqual([null,0,1,2,null]);
    expect([nextFocus(null,3,-1),nextFocus(0,3,-1),nextFocus(2,3,-1)]).toEqual([2,null,1]);
    expect(nextFocus(null,1,1)).toBeNull();
    expect([focusLabel(null,4),focusLabel(1,4)]).toEqual(['Todas (4)','2 de 4']);
    const base:CutlistHighlight={pieceIds:['1/11','1/12'],missing:[],count:2,total:2,focus:null,selected:2,context:'opened',framed:true};
    expect(highlightNotice(base)).toBe('2 piezas resaltadas y encuadradas en SketchUp.');
    expect(highlightNotice({...base,focus:1,selected:1})).toBe('Pieza resaltada y encuadrada en SketchUp.');
    expect(highlightNotice({...base,context:'mixed',selected:0})).toBe('2 piezas resaltadas y encuadradas en SketchUp. Están en módulos distintos: con ‹ › se seleccionan de a una.');
    expect(highlightNotice({...base,pieceIds:['1/11'],count:1,total:3,missing:['1/12','1/13'],framed:false,context:'unavailable',selected:0}))
      .toBe('Pieza resaltada en SketchUp. No se pudo mover la cámara: buscala por el contorno rojo. No se pudo abrir el grupo que la contiene: quedó marcada sin seleccionar. 2 piezas ya no están en el modelo: tocá Opciones → «Actualizar desde el modelo».');
  });
});
