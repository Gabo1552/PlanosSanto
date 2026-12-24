# frozen_string_literal: true
# Vista «Piezas» (Cutlist) con dobles sintéticos: diagnóstico P1 armado a mano, fake_api de SketchUp y
# biblioteca en un directorio temporal. No abre SketchUp ni OpenCutList; es la misma armadura que
# order_proposal_test.rb, con varias instancias de una misma definición.
require 'minitest/autorun'
require 'tmpdir'
require_relative '../../sketchup/test/fake_api'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../workshop'
require_relative '../cutlist'

class CutlistTest < Minitest::Test
  R=PlanosSanto::OclReader
  FACES={'-x'=>[0,0],'+x'=>[0,1],'-y'=>[1,0],'+y'=>[1,1],'-z'=>[2,0],'+z'=>[2,1]}.freeze

  def setup
    @dir=Dir.mktmpdir;@store=PlanosSanto::CatalogStore.new(directory:@dir)
    sheet=@store.new_item('Melamina Blanca 18','sheet');sheet.merge!('sku'=>'MEL-18','supplier'=>'Maderera de prueba','thicknessMm'=>18,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>false,'approved'=>true)
    oak=@store.new_item('Roble 18','sheet');oak.merge!('sku'=>'ROB-18','supplier'=>'Maderera de prueba','thicknessMm'=>18,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>true,'approved'=>true)
    edges=%w[ABS-A PVC-B].map do |sku|
      edge=@store.new_item("Canto #{sku}",'edge');edge.merge!('sku'=>sku,'supplier'=>'Maderera de prueba','thicknessMm'=>0.45,'widthMm'=>22,'approved'=>true);edge
    end
    [sheet,oak].each { |item| item['compatibleIds']=edges.map { |e| e['id'] } }
    @catalog=@store.save([sheet,oak,*edges],0);@sheet,@oak,@a,@b=@catalog['items']
    @pieces=[];@workshop=PlanosSanto::Workshop.new(nil,nil,directory:@dir)
  end
  def teardown;FileUtils.remove_entry(@dir);end

  def native(id,item,color=[1,1,1]);{'id'=>id,'name'=>"Material #{id}",'color_rgb'=>color,'opencutlist_observed'=>{'type'=>item['kind']=='sheet' ? 2 : 4},'planos_santo_observed'=>{'status'=>'valid','binding'=>PlanosSanto::MaterialResolver.binding_for(item)}};end
  def materials
    [native('board',@sheet,[230,226,214]),native('oak',@oak),native('edge-a',@a,[40,60,180]),{'id'=>'edge-b','name'=>'Canto sin vínculo','color_rgb'=>[1,1,1],'opencutlist_observed'=>{'type'=>4}},
     {'id'=>'paint','name'=>'Pintura genérica','color_rgb'=>[9,9,9],'opencutlist_observed'=>{}}]
  end
  # Caja de dims mm en ejes locales. base: material de las caras sin pintura propia (nil = sin material).
  def piece(id,dims,paint={},name:"Pieza #{id}",definition:nil,base:'board')
    faces=FACES.map do |face,(axis,high)|
      others=[0,1,2]-[axis];plane=high==1 ? dims[axis] : 0
      corners=[[0,0],[1,0],[1,1],[0,1]].map { |a,b| point=[0,0,0];point[axis]=plane;point[others[0]]=a*dims[others[0]];point[others[1]]=b*dims[others[1]];point }
      {'id'=>"#{id}-#{face}",'normal_local'=>Array.new(3) { |i| i==axis ? (high==1 ? 1 : -1) : 0 },'vertices_mm'=>corners,'triangles'=>[[0,1,2],[0,2,3]],'loops'=>[],
       'area_mm2_local'=>dims[others[0]]*dims[others[1]],'edge_ids'=>[],'visible'=>true,'front_material_id'=>paint.fetch(face,base),'back_material_id'=>nil}
    end
    @pieces << {'id'=>id,'dims'=>dims,'faces'=>faces,'name'=>name,'definition'=>definition || "def-#{id}",'base'=>base}
  end
  def report
    definitions=@pieces.group_by { |p| p['definition'] }.map { |id,list| {'id'=>id,'name'=>id,'geometry'=>{'faces'=>list[0]['faces'],'edges'=>[],'bounds_mm_local_direct_faces'=>[[0,0,0],list[0]['dims']]}} }
    diagnostic={'schema'=>PlanosSanto::P1Diagnostics::SCHEMA,'complete'=>true,'sketchup_version'=>'2026-DOBLE','exported_at'=>'2026-10-22T00:00:00Z','model_guid'=>'sintetico','issues'=>[],
      'opencutlist'=>{'namespace_present'=>true,'version'=>'7.1.0','build'=>'202511301621'},'materials'=>materials,'root_geometry'=>{'faces'=>[],'edges'=>[]},'definitions'=>definitions,
      'instances'=>@pieces.map { |p| {'path'=>p['id'].split('/'),'definition_id'=>p['definition'],'name'=>'','material_id'=>nil,'effective_material_id'=>p['base'],'visible'=>true,'world_transform'=>Geom::Transformation.new.to_a,'local_transform'=>Geom::Transformation.new.to_a,'axis_lengths_mm'=>p['dims'],'orientation'=>{'mirrored'=>false,'sheared'=>false,'singular'=>false}} }}
    R.from_diagnostic(diagnostic)
  end
  def node(p);{'id'=>p['id'],'name'=>p['name'],'children'=>[],'mesh'=>{'vertices'=>[[0,0,0],p['dims']],'triangles'=>[]},'metadata'=>{'localBounds'=>{'min'=>[0,0,0],'max'=>p['dims']},'worldTransform'=>Geom::Transformation.new.to_a,'rectangular'=>true}.merge(@grain || {})};end
  def document
    roots=@pieces.group_by { |p| p['id'].split('/').first }
    {'furniture'=>roots.map { |root,list| {'id'=>root,'name'=>"Mueble #{root}",'children'=>list.map { |p| node(p) }} }}
  end
  def build(guide: {},stored: nil)
    rep=report;catalog=@catalog
    service=PlanosSanto::SupplierOrder.new(document,'huella',catalog,material_proposal:->(id) { @workshop.native_proposal(rep,id,catalog) })
    PlanosSanto::Cutlist.build(document,service,rep,catalog,guide:guide,stored:stored)
  end
  def find(result,name);result['pieces'].find { |p| p['name']==name };end
  def side(piece,name);piece['edges'].find { |e| e['side']==name };end

  def test_hardware_keeps_its_catalog_link_and_is_not_a_sheet
    hardware=@store.new_item('Bisagra 35 mm','hardware')
    @catalog=@store.save([*@catalog['items'],hardware],@catalog['revision'])
    base=materials
    define_singleton_method(:materials) { base+[{'id'=>'hinge','name'=>'Bisagra modelo','opencutlist_observed'=>{'type'=>5},'planos_santo_observed'=>{'status'=>'valid','binding'=>PlanosSanto::MaterialResolver.binding_for(hardware)}}] }
    piece('1/1',[35,35,12],name:'Bisagra',base:'hinge')
    result=build
    section=result['sections'].find { |row| row['kind']=='hardware' }
    refute_nil section
    assert_equal hardware['id'],section['catalogId']
    assert_equal 'Bisagra 35 mm',section['name']
    assert_empty section['missing']
    refute result['sections'].any? { |row| row['kind']=='sheet' }
  end

  def test_groups_by_material_and_thickness_with_identical_quantities
    piece('1/1',[700,450,18],{'+y'=>'edge-a'},name:'Lateral',definition:'lateral')
    piece('1/2',[700,450,18],{'+y'=>'edge-a'},name:'Lateral',definition:'lateral')
    piece('1/3',[600,300,18],{'-x'=>'edge-b'},name:'Estante')
    piece('1/4',[400,300,15],name:'Fondo')  # misma placa pintada, otro espesor medido
    piece('1/5',[500,200,18],name:'Tapa roble',base:'oak')
    piece('2/1',[700,450,18],{'+y'=>'edge-a'},name:'Lateral',definition:'lateral')  # otro mueble: otra fila
    guide={'furniture'=>[{'id'=>'1','naming'=>{'moduleCode'=>'M01'},'pieces'=>[{'id'=>'1/1','code'=>'P01','name'=>'Lateral'},{'id'=>'1/2','code'=>'P02','name'=>'Lateral'},{'id'=>'1/3','code'=>'P03','name'=>'Estante'},{'id'=>'1/4','code'=>'P04','name'=>'Fondo'},{'id'=>'1/5','code'=>'P05','name'=>'Tapa roble'}]}]}
    result=build(guide:guide)
    assert result['readOnly'];assert_equal [{'id'=>'1','name'=>'Mueble 1'},{'id'=>'2','name'=>'Mueble 2'}],result['furniture']
    keys=result['sections'].map { |s| [s['name'],s['thicknessMm']] }
    assert_equal [['Melamina Blanca 18',15.0],['Melamina Blanca 18',18.0],['Roble 18',18.0]],keys,'Una sección por ficha y espesor medido'
    white=result['sections'].find { |s| s['thicknessMm']==18.0 && s['name']=='Melamina Blanca 18' }
    # Biblioteca v4: la ficha no tiene «su» espesor; la sección lleva la lista y si el espesor real está en ella.
    assert_equal({'source'=>'catalog','sku'=>'MEL-18','format'=>[2750,1830],'grain'=>false,'standardThicknessesMm'=>[3,5,12,15,18,25],'thicknessInList'=>true},
                 white.slice('source','sku','format','grain','standardThicknessesMm','thicknessInList'))
    laterals=result['pieces'].select { |p| p['name']=='Lateral' }
    assert_equal 2,laterals.size,'Las idénticas se agrupan dentro de cada mueble'
    first=laterals.find { |p| p['furnitureId']=='1' }
    assert_equal 2,first['quantity'];assert_equal %w[1/1 1/2],first['ids'];assert_equal 'M01·P01',first['code'];assert_equal ['M01·P01','M01·P02'],first['codes']
    assert_equal [700.0,450.0,18.0],first.values_at('lengthMm','widthMm','thicknessMm')
    assert_equal white['key'],first['sectionKey']
    other=laterals.find { |p| p['furnitureId']=='2' };assert_equal 1,other['quantity'];assert_equal '',other['code'],'Sin módulo no se inventa un código'
    # 0.8.35 (paquete de obra): el código de cada pieza física, alineado con `ids`.
    assert_equal ['M01·P01','M01·P02'],first['idCodes'];assert_equal [''],other['idCodes']
    assert_equal 'none',first['grain'],'La ficha define placa sin veta'
    assert_equal 'length',find(result,'Tapa roble')['grain'],'Placa con veta: a lo largo por defecto'
    refute result['pieces'].any? { |p| p.key?('definitionId') }
  end

  def test_edges_by_side_with_catalog_observed_and_none
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-x'=>'edge-b'},name:'Lateral')
    result=build;lateral=find(result,'Lateral')
    assert_equal %w[arr aba izq der],lateral['edges'].map { |e| e['side'] }
    assert_equal({'side'=>'arr','status'=>'catalog','catalogId'=>@a['id'],'sku'=>'ABS-A','name'=>'Canto ABS-A','lengthMm'=>700.0,'edgeKey'=>"catalog:#{@a['id']}"},side(lateral,'arr'))
    assert_equal({'side'=>'aba','status'=>'none','lengthMm'=>700.0},side(lateral,'aba'))
    assert_equal({'side'=>'izq','status'=>'observed','observedIds'=>['edge-b'],'name'=>'Canto sin vínculo','lengthMm'=>450.0,'edgeKey'=>'model:edge-b'},side(lateral,'izq'),'Canto pintado sin ficha: se muestra con su nombre')
    assert_equal 'none',side(lateral,'der')['status']
    # Con el vínculo del borrador del pedido, el canto observado resuelve a su ficha.
    stored={'fingerprint'=>'huella','catalogRevision'=>@catalog['revision'],'rows'=>[],'edgeLinks'=>[{'observedId'=>'edge-b','catalogId'=>@b['id'],'name'=>'Canto sin vínculo'}]}
    linked=find(build(stored:stored),'Lateral')
    assert_equal ['catalog','PVC-B'],side(linked,'izq').values_at('status','sku')
    # Un borrador viejo (otra huella) se ignora.
    assert_equal 'observed',side(find(build(stored:stored.merge('fingerprint'=>'otra')),'Lateral'),'izq')['status']
  end

  def test_piece_without_material_goes_to_sin_material
    piece('1/1',[700,450,18],name:'Lateral')
    piece('1/2',[500,400,18],name:'Sin pintar',base:nil)
    piece('1/3',[500,400,18],name:'Pintada genérica',base:'paint')
    result=build
    bare=find(result,'Sin pintar')
    assert_nil bare['material'];assert_equal 'none|18.0',bare['sectionKey']
    assert_equal %w[unknown unknown unknown unknown],bare['edges'].map { |e| e['status'] },'Sin material no hay canto que leer'
    assert_includes bare['notes'].join(' '),'Sin placa pintada'
    generic=find(result,'Pintada genérica')
    assert_equal({'source'=>'model','observedId'=>'paint','name'=>'Pintura genérica','category'=>'unknown','linked'=>false},generic['material'])
    assert_equal ['catalog','model','none'],result['sections'].map { |s| s['source'] },'Fichas primero, «Sin material» al final'
    assert_equal 'Sin material',result['sections'].last['name']
  end

  # 0.8.48: un lado «unknown» dice por qué y qué tiene pintado; el estado y las tiras no cambian.
  def test_unread_sides_explain_what_is_painted
    piece('1/1',[700,450,18],{'+y'=>'paint','-y'=>nil},name:'Genérico en un canto')
    piece('1/2',[500,400,18],name:'Pintada genérica',base:'paint')
    bare=piece('1/3',[500,400,18],name:'Sin pintar',base:nil)
    bare.last['base']=nil
    piece('1/4',[640,300,18],{'+y'=>'edge-a','-x'=>'edge-b'},name:'Con calado')
    double=piece('1/5',[620,300,18],{'+y'=>'edge-a'},name:'Dorso raro')
    double.last['faces'].find { |face| face['id']=='1/5-+y' }['back_material_id']='paint'
    original=method(:node)
    define_singleton_method(:node) { |p| value=original.call(p);value['metadata']['rectangular']=false if p['id']=='1/4';value }
    result=build
    generic=find(result,'Genérico en un canto')
    assert_equal ['unknown','untyped',['Pintura genérica']],side(generic,'arr').values_at('status','reason','paintedNames')
    assert_equal %w[same],find(result,'Pintada genérica')['edges'].map { |e| e['reason'] }.uniq
    assert_equal %w[unpainted],find(result,'Sin pintar')['edges'].map { |e| e['reason'] }.uniq
    notched=find(result,'Con calado')
    refute notched['rectangular'];assert_empty notched['strips'],'Una pieza no rectangular sigue sin tiras de canto'
    assert_equal ['unknown','painted',['Material edge-a']],side(notched,'arr').values_at('status','reason','paintedNames')
    assert_equal ['painted',['Canto sin vínculo']],side(notched,'izq').values_at('reason','paintedNames')
    assert_equal ['unknown','same'],side(notched,'der').values_at('status','reason')
    assert_equal ['unknown','painted',['Material edge-a']],side(find(result,'Dorso raro'),'arr').values_at('status','reason','paintedNames'),'El dorso con otro material no esconde el canto'
  end

  # 0.8.49: un lado pintado con otra placa va sin canto a Maderera, pero dice con qué está pintado.
  def test_side_painted_with_another_board_is_reported_and_keeps_no_edge
    piece('1/1',[700,450,18],{'+y'=>'oak'},name:'Lateral')
    piece('1/2',[500,400,18],name:'Dorso de otra placa')
    @pieces.last['faces'].find { |face| face['id']=='1/2-+y' }['back_material_id']='oak'
    result=build
    edge=side(find(result,'Lateral'),'arr')
    assert_equal ['none','board'],edge.values_at('status','reason');assert_equal ['Material oak'],edge['paintedNames']
    assert_empty find(result,'Lateral')['strips'];refute side(find(result,'Lateral'),'aba').key?('reason')
    assert find(result,'Dorso de otra placa')['edges'].none? { |e| e['reason']=='board' },'El dorso no se ve'
  end

  # 0.8.53: la placa la deciden las caras grandes a la vista, por ficha.
  def test_the_board_is_the_one_on_the_broad_faces_compared_by_ficha
    twin=native('twin',@sheet);old=method(:materials);define_singleton_method(:materials) { old.call+[twin] }
    piece('1/1',[700,450,18],{'+z'=>'twin','+y'=>'oak'},name:'Dos vínculos')
    piece('1/2',[600,400,18],{'+z'=>'oak'},name:'Dos placas')
    piece('1/3',[500,300,18],{'+y'=>'twin'},name:'Lado gemelo')
    result=build;one=find(result,'Dos vínculos')
    assert_equal ['Melamina Blanca 18','catalog'],one['material'].values_at('name','source')
    assert_equal ['board',['Material oak']],side(one,'arr').values_at('reason','paintedNames')
    refute_equal 'catalog',find(result,'Dos placas')['material']['source']
    assert_equal 'same',side(find(result,'Lado gemelo'),'arr')['reason']||'same';assert_empty find(result,'Lado gemelo')['edges'].filter_map { |e| e['paintedNames'] }
  end
  # 0.8.53: un listón de 10 cortado de una placa de 18, con canto en sus dos caras de 18.
  def test_a_strip_banded_on_its_wide_sides_shows_its_board_and_both_edges
    piece('1/1',[700,18,10],{'+z'=>'edge-a','-z'=>'edge-a'},name:'Listón');row=find(build,'Listón')
    assert_equal ['Melamina Blanca 18','catalog',18.0,700.0,10.0],[*row['material'].values_at('name','source'),*row.values_at('thicknessMm','lengthMm','widthMm')]
    assert_equal [700.0,700.0],row['strips'].map { |s| s['lengthMm'] };assert_empty row['notes'].grep(/placa/)
  end
  # 0.8.53: el mismo redondeo que Maderera (décimos): una sección acá es una placa allá.
  def test_sections_round_the_thickness_like_the_supplier_boards
    [15.05,15,14.96,14.95].each_with_index { |mm,i| piece("1/#{i+1}",[700,450,mm],name:"Pieza #{mm}") }
    keys=build['pieces'].to_h { |row| [row['name'],row['sectionKey'].split('|').last] }
    assert_equal({'Pieza 15.05'=>'15.1','Pieza 15'=>'15.0','Pieza 14.96'=>'15.0','Pieza 14.95'=>'15.0'},keys)
    [15.05,15,14.96,14.95,18.05].each { |mm| assert_equal PlanosSanto::SupplierOrder.board_key('x',mm).split('|').last.to_i,PlanosSanto::SupplierOrder.thickness_tenths(mm) }
  end

  # El dorso de la cara del canto también cuenta, salvo que las caras grandes tengan el mismo material en su dorso.
  def test_paint_on_the_back_of_a_side_is_not_hidden_by_the_board_material
    back=lambda { |id,names| @pieces.find { |p| p['id']==id }['faces'].each { |face| face['back_material_id']='paint' if names.include?(face['id'].delete_prefix("#{id}-")) } }
    piece('1/1',[700,450,18],name:'Dorso pintado');back.call('1/1',['+y'])
    piece('1/2',[500,400,18],name:'Todo el dorso igual');back.call('1/2',FACES.keys)
    piece('1/3',[620,300,18],{'+y'=>'paint'},name:'Dorso de placa y canto genérico');back.call('1/3',FACES.keys)
    result=build
    assert_equal ['unknown','untyped',['Pintura genérica']],side(find(result,'Dorso pintado'),'arr').values_at('status','reason','paintedNames')
    assert_empty find(result,'Todo el dorso igual')['edges'].filter_map { |edge| edge['paintedNames'] },'Un dorso igual en toda la pieza no es un canto'
    assert_equal ['untyped',['Pintura genérica']],side(find(result,'Dorso de placa y canto genérico'),'arr').values_at('reason','paintedNames')
  end

  # Copias de un componente con la placa pintada en las caras y los cantos heredando otro material en cada instancia.
  def test_copies_that_inherit_other_paint_on_their_sides_are_not_merged
    faces={'-z'=>'board','+z'=>'board'}
    2.times { |i| piece("1/#{i+1}",[700,450,18],faces,name:'Lateral',definition:'lateral',base:nil);@pieces.last['base']=[nil,'paint'][i] }
    piece('1/3',[700,450,18],faces,name:'Lateral',definition:'lateral',base:nil)
    rows=build['pieces']
    assert_equal [%w[1/1 1/3],%w[1/2]],rows.map { |row| row['ids'] }.sort_by(&:first)
    bare,painted=rows.sort_by { |row| row['id'] }
    assert_equal 'unpainted',side(bare,'arr')['reason']
    assert_equal ['untyped',['Pintura genérica']],side(painted,'arr').values_at('reason','paintedNames')
  end

  # 0.8.26 (cambio a propósito): la veta sale de la pieza (Grain, eje local en la metadata del escaneo), no del
  # «grainAxis» u/v de un pedido guardado antes de 0.8.16. El largo es la medida a lo largo de la veta.
  def test_grain_follows_the_piece_and_ignores_the_old_saved_u_v_axis
    piece('1/1',[700,450,18],name:'Puerta',base:'oak')
    row={'id'=>'1/1','materialId'=>@oak['id'],'axes'=>[0,1],'grainAxis'=>'v'}
    stored={'fingerprint'=>'huella','catalogRevision'=>@catalog['revision'],'rows'=>[row],'edgeLinks'=>[]}
    door=find(build(stored:stored),'Puerta')
    assert_equal ['length',700.0,450.0,0,'auto'],door.values_at('grain','lengthMm','widthMm','grainAxis','grainSource'),'Pieza horizontal: el lado más largo'
    @grain={'grainAxis'=>1,'grainSource'=>'manual','grainDirection'=>'horizontal'}
    door=find(build(stored:stored),'Puerta')
    assert_equal ['length',450.0,700.0,1,'manual'],door.values_at('grain','lengthMm','widthMm','grainAxis','grainSource'),'Veta girada en Piezas: largo y ancho se cambian'
  end

  # Listado de partes 0.8.18: tiras de canto por pieza y una sección por canto con sus totales.
  def test_strips_per_piece_and_edge_sections_with_totals
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-a','-x'=>'edge-b'},name:'Lateral',definition:'lateral')
    piece('1/2',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-a','-x'=>'edge-b'},name:'Lateral',definition:'lateral')
    piece('1/3',[600,300,18],{'+y'=>'edge-a'},name:'Estante')
    result=build;lateral=find(result,'Lateral')
    assert_equal 2,lateral['quantity']
    assert_equal [['arr','Largo superior',700.0,22,false],['aba','Largo inferior',700.0,22,false],['izq','Ancho izquierdo',450.0,18.0,true]],
                 lateral['strips'].map { |s| s.values_at('side','label','lengthMm','widthMm','widthApprox') },'Una tira por lado con canto; sin ficha, el ancho es el espesor de la pieza'
    assert_equal ["catalog:#{@a['id']}","catalog:#{@a['id']}",'model:edge-b'],lateral['strips'].map { |s| s['edgeKey'] }
    refute lateral['strips'].any? { |s| s['approximate'] },'Pieza rectangular: medidas exactas'
    edges=result['edgeSections']
    assert_equal ["catalog:#{@a['id']}",'model:edge-b'],edges.map { |e| e['key'] },'Fichas primero, después lo pintado sin ficha'
    abs=edges[0]
    assert_equal({'source'=>'catalog','kind'=>'edge','name'=>'Canto ABS-A','sku'=>'ABS-A','catalogId'=>@a['id'],'thicknessMm'=>0.45,'widthMm'=>22,'colorRgb'=>[40,60,180],'missing'=>[],'widthApprox'=>false},
                 abs.slice('source','kind','name','sku','catalogId','thicknessMm','widthMm','colorRgb','missing','widthApprox'))
    # 4 tiras de 700 (2 lados × 2 laterales) + 1 de 600 = 3,4 m; × 22 mm = 0,0748 m²; × 0,45 mm.
    assert_equal({'strips'=>5,'lengthM'=>3.4,'areaM2'=>0.075,'volumeM3'=>0.00003},abs['totals'])
    painted=edges[1]
    assert_equal ['model',['ficha'],true,nil],painted.values_at('source','missing','widthApprox','thicknessMm')
    # 2 × 450 mm con el espesor de la pieza (18 mm) como ancho aproximado; sin espesor de ficha no hay m³.
    assert_equal({'strips'=>2,'lengthM'=>0.9,'areaM2'=>0.016,'volumeM3'=>nil},painted['totals'])
  end

  def test_sections_carry_kind_color_missing_and_totals
    piece('1/1',[700,450,18],name:'Lateral',definition:'lateral')
    piece('1/2',[700,450,18],name:'Lateral',definition:'lateral')
    piece('1/3',[500,400,18],name:'Pintada genérica',base:'paint')
    piece('1/4',[500,400,18],name:'Sin pintar',base:nil)
    result=build
    white,generic,none=result['sections']
    assert_equal ['sheet',[230,226,214],[]],white.values_at('kind','colorRgb','missing'),'Placa con ficha completa: color del material vinculado'
    # 2 × 700 × 450 × 18 mm
    assert_equal({'pieces'=>2,'lengthM'=>1.4,'areaM2'=>0.63,'volumeM3'=>0.0113},white['totals'])
    assert_equal ['unknown',[9,9,9],['ficha']],generic.values_at('kind','colorRgb','missing'),'Material del modelo sin tipo: «?» y sin ficha'
    assert_equal ['unknown',nil,[]],none.values_at('kind','colorRgb','missing')
    assert_equal({'pieces'=>1,'lengthM'=>0.5,'areaM2'=>0.2,'volumeM3'=>0.0036},none['totals'])
    assert_equal [],result['edgeSections']
    assert_equal '',result['modelName'];assert_equal 'mm',result['unit']
  end

  def test_missing_catalog_data_reaches_sections_and_edges
    # Biblioteca v4: «Ancho no definido» solo cuando la ficha se quedó sin anchos estándar.
    narrow=@store.new_item('Canto sin ancho','edge');narrow.merge!('sku'=>'SIN-ANCHO','thicknessMm'=>1,'widthsMm'=>[])
    sheet=@catalog['items'][0].merge('grain'=>nil)
    @catalog=@store.save([sheet,*@catalog['items'][1..],narrow],@catalog['revision']);@sheet=@catalog['items'][0];narrow=@catalog['items'].last
    extra=native('edge-n',narrow)
    define_singleton_method(:materials) { super()+[extra] }
    piece('1/1',[700,450,18],{'+y'=>'edge-n'},name:'Lateral')
    result=build
    assert_equal ['veta'],result['sections'][0]['missing'],'La placa sin veta definida avisa'
    lateral=find(result,'Lateral')
    assert_equal ['catalog','SIN-ANCHO'],side(lateral,'arr').values_at('status','sku')
    edge=result['edgeSections'].find { |e| e['catalogId']==narrow['id'] }
    assert_equal [['ancho'],nil,1,true],edge.values_at('missing','widthMm','thicknessMm','widthApprox'),'Canto sin ancho en la ficha: «Ancho no definido»'
    assert_equal [18.0,true],lateral['strips'][0].values_at('widthMm','widthApprox')
    # 0,7 m × 18 mm (espesor de la pieza) × 1 mm
    assert_equal({'strips'=>1,'lengthM'=>0.7,'areaM2'=>0.013,'volumeM3'=>0.00001},edge['totals'])
  end

  # 0.8.20 (biblioteca v4): el mismo material pintado en piezas de 18, 15 y 16 mm sale en tres secciones; 16 no está
  # en la lista de la ficha: se lista igual, con su espesor, marcado suave; un clic lo agrega a la ficha.
  def test_same_material_splits_by_real_thickness_and_out_of_list_is_only_marked
    piece('1/1',[700,450,18],name:'Lateral',definition:'lateral')
    piece('1/2',[700,450,18],name:'Lateral',definition:'lateral')
    piece('1/3',[600,300,15],name:'Estante')
    piece('1/4',[500,400,16],name:'Fondo raro')
    result=build
    white=result['sections'].select { |s| s['catalogId']==@sheet['id'] }
    assert_equal [15.0,16.0,18.0],white.map { |s| s['thicknessMm'] },'Una sección por espesor real del mismo material'
    assert_equal ['Melamina Blanca 18']*3,white.map { |s| s['name'] }
    assert_equal [true,false,true],white.map { |s| s['thicknessInList'] }
    assert_equal [[],[],[]],white.map { |s| s['missing'] },'Fuera de la lista no es un aviso rojo'
    assert_equal [1,1,2],white.map { |s| s['totals']['pieces'] }
    assert_equal({'pieces'=>2,'lengthM'=>1.4,'areaM2'=>0.63,'volumeM3'=>0.0113},white.last['totals'],'Totales por material y espesor')
    odd=find(result,'Fondo raro')
    assert_equal [16.0,false,"catalog:#{@sheet['id']}|16.0"],odd.values_at('thicknessMm','thicknessInList','sectionKey'),'Cada pieza lleva su espesor para la maderera'
    assert_equal [true,true],[find(result,'Lateral'),find(result,'Estante')].map { |p| p['thicknessInList'] }
    @catalog=@store.add_thickness(@sheet['id'],odd['thicknessMm'])
    assert_includes @catalog['items'].find { |item| item['id']==@sheet['id'] }['thicknessesMm'],16
    assert_equal [true,true,true],build['sections'].select { |s| s['catalogId']==@sheet['id'] }.map { |s| s['thicknessInList'] }
  end

  # 0.8.20: anchos estándar 22 y 45 mm. Cada tira toma el más angosto que cubre la pieza; sin avisos de ancho.
  def test_edge_with_standard_widths_shows_no_width_warning
    piece('1/1',[700,450,18],{'+y'=>'edge-a'},name:'Lateral')
    piece('1/2',[700,450,25],{'+y'=>'edge-a'},name:'Tapa gruesa')
    piece('1/3',[700,450,50],{'+y'=>'edge-a'},name:'Mesada')
    result=build
    assert_equal [[22,false],[45,false],[45,false]],%w[Lateral Tapa\ gruesa Mesada].map { |name| find(result,name)['strips'][0].values_at('widthMm','widthApprox') },
                 'Ninguno cubre 50 mm: se usa el más ancho y no es un aviso (se refila)'
    abs=result['edgeSections'].find { |e| e['catalogId']==@a['id'] }
    assert_equal [[],[22,45],nil,false],abs.values_at('missing','widthsMm','widthMm','widthApprox'),'Sin «Ancho no definido»; con 22 y 45 en uso no hay un solo ancho'
    @pieces.clear;piece('1/1',[700,450,18],{'+y'=>'edge-a'},name:'Lateral')
    assert_equal 22,build['edgeSections'].first['widthMm'],'Con un solo ancho en uso, la sección lo muestra'
  end

  def test_write_csv_with_bom_and_safe_name
    target=File.join(@dir,'piezas')
    result=PlanosSanto::Cutlist.write_csv("Tipo;Pieza\r\nPlaca;Lateral – ñ\r\n",target)
    assert_equal File.join(@dir,'piezas.csv'),result['path']
    bytes=File.binread(result['path'])
    assert bytes.start_with?("\xEF\xBB\xBF".b),'BOM UTF-8 para Excel'
    assert_equal "Tipo;Pieza\r\nPlaca;Lateral – ñ\r\n",bytes.byteslice(3..).force_encoding('UTF-8')
    assert_equal bytes.bytesize,result['bytes']
    # Un BOM que ya venga en el texto no se duplica.
    again=PlanosSanto::Cutlist.write_csv("﻿a;b\r\n",File.join(@dir,'otro.CSV'))
    assert_equal "\xEF\xBB\xBFa;b\r\n".b,File.binread(again['path'])
    ['',"\xFF\xFE".b,"a\0b",nil,'x'*(PlanosSanto::Cutlist::CSV_MAX_BYTES+1)].each do |bad|
      assert_raises(PlanosSanto::ExportError) { PlanosSanto::Cutlist.write_csv(bad,File.join(@dir,'malo.csv')) }
    end
    refute File.exist?(File.join(@dir,'malo.csv'))
    assert_equal 'Piezas-Cocina Ana.csv',PlanosSanto::Cutlist.csv_file_name('Cocina: Ana?')
    assert_equal 'Piezas.csv',PlanosSanto::Cutlist.csv_file_name(' / ')
    assert_equal 'Piezas.csv',PlanosSanto::Cutlist.csv_file_name(nil)
    assert_equal 'Compra-Cocina Ana.csv',PlanosSanto::Cutlist.csv_file_name('Cocina: Ana?','Compra')
  end

  def test_read_only_entry_point_requires_generated_guides
    model=Sketchup::Model.new([],'x','Vacío','')
    error=assert_raises(PlanosSanto::ExportError) { PlanosSanto::Cutlist.for_model(model,nil,directory:@dir) }
    assert_match(/generá las guías/,error.message)
  end

  # 0.8.54: Piezas, Maderera y los cantos buscan cada pieza por su ruta con un índice: con el doble de piezas, el doble de
  # trabajo. Antes se armaba la ruta de todas las piezas en cada búsqueda (el cuadrado).
  def test_pieces_are_found_by_path_without_walking_the_whole_list_each_time
    joins=[10,40].map do |count|
      @pieces=[];count.times { |i| piece("#{1+i/5}/#{100+i}",[600+i,400,18],{'-y'=>'edge-a'}) }
      rep=report;total=0;rep['pieces'].each { |p| p['path'].define_singleton_method(:join) { |*args| total+=1;super(*args) } }
      service=PlanosSanto::SupplierOrder.new(document,'huella',@catalog,material_proposal:->(id) { @workshop.native_proposal(rep,id,@catalog) })
      list=PlanosSanto::Cutlist.build(document,service,rep,@catalog,guide:{},stored:nil)
      assert_equal count,list['pieces'].sum { |p| p['ids'].length }
      total
    end
    assert_operator joins[0],:>,0;assert_equal joins[0]*4,joins[1]
  end
  def test_a_repeated_path_keeps_the_first_piece_and_an_unknown_one_finds_nothing
    index=R.by_path('pieces'=>[{'path'=>%w[1 2],'n'=>1},{'path'=>%w[1 2],'n'=>2}]);assert_equal 1,index['1/2']['n'];assert_nil index['1/3']
  end
end
