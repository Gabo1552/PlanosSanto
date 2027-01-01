# frozen_string_literal: true
# 0.8.20 «Maderera»: optimización por placa (material + espesor real de la pieza) y un TXT por placa en el
# formato que acepta la maderera. Dobles sintéticos: diagnóstico P1 armado a mano (como cutlist_test.rb) y,
# para el flujo completo, el modelo de nombres con fake_api. No abre SketchUp ni OpenCutList.
require 'minitest/autorun'
require 'tmpdir'
require 'open3'
require_relative '../../sketchup/test/fake_api'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../workshop'
require_relative '../order_references'

class MadereraPlacasTest < Minitest::Test
  R=PlanosSanto::OclReader
  S=PlanosSanto::SupplierOrder
  FACES={'-x'=>[0,0],'+x'=>[0,1],'-y'=>[1,0],'+y'=>[1,1],'-z'=>[2,0],'+z'=>[2,1]}.freeze
  ROOT=File.expand_path('../..',__dir__)

  def setup
    @dir=Dir.mktmpdir;@store=PlanosSanto::CatalogStore.new(directory:@dir)
    sheet=@store.new_item('Melamina Blanca','sheet');sheet.merge!('sku'=>'MEL-SINT','supplier'=>'Maderera de prueba','thicknessMm'=>18,'thicknessesMm'=>[18],'widthMm'=>1830,'lengthMm'=>2750,'grain'=>false)
    oak=@store.new_item('Roble','sheet');oak.merge!('sku'=>'ROB-SINT','supplier'=>'Maderera de prueba','thicknessMm'=>18,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>true)
    edges=%w[ABS-A PVC-B ABS-C].map do |sku|
      edge=@store.new_item("Canto #{sku}",'edge');edge.merge!('sku'=>sku,'supplier'=>'Maderera de prueba','thicknessMm'=>0.45,'widthMm'=>22);edge
    end
    @catalog=@store.save([sheet,oak,*edges],0);@sheet,@oak,@a,@b,@c=@catalog['items']
    @pieces=[];@workshop=PlanosSanto::Workshop.new(nil,nil,directory:@dir)
  end
  def teardown;FileUtils.remove_entry(@dir) if @dir && File.directory?(@dir);end

  def native(id,item);{'id'=>id,'name'=>"Material #{id}",'color_rgb'=>[1,1,1],'opencutlist_observed'=>{'type'=>item['kind']=='sheet' ? 2 : 4},'planos_santo_observed'=>{'status'=>'valid','binding'=>PlanosSanto::MaterialResolver.binding_for(item)}};end
  def materials;[native('board',@sheet),native('oak',@oak),native('edge-a',@a),native('edge-b',@b),native('edge-c',@c),{'id'=>'paint','name'=>'Pintura genérica','color_rgb'=>[9,9,9],'opencutlist_observed'=>{}},
    {'id'=>'edge-loose','name'=>'Canto suelto','color_rgb'=>[2,2,2],'opencutlist_observed'=>{'type'=>4}}];end
  def piece(id,dims,paint={},name:"Pieza #{id}",base:'board',rectangular:true)
    faces=FACES.map do |face,(axis,high)|
      others=[0,1,2]-[axis];plane=high==1 ? dims[axis] : 0
      corners=[[0,0],[1,0],[1,1],[0,1]].map { |a,b| point=[0,0,0];point[axis]=plane;point[others[0]]=a*dims[others[0]];point[others[1]]=b*dims[others[1]];point }
      {'id'=>"#{id}-#{face}",'normal_local'=>Array.new(3) { |i| i==axis ? (high==1 ? 1 : -1) : 0 },'vertices_mm'=>corners,'triangles'=>[[0,1,2],[0,2,3]],'loops'=>[],
       'area_mm2_local'=>dims[others[0]]*dims[others[1]],'edge_ids'=>[],'visible'=>true,'front_material_id'=>paint.fetch(face,base),'back_material_id'=>nil}
    end
    @pieces << {'id'=>id,'dims'=>dims,'faces'=>faces,'name'=>name,'base'=>base,'rectangular'=>rectangular}
  end
  def report
    diagnostic={'schema'=>PlanosSanto::P1Diagnostics::SCHEMA,'complete'=>true,'sketchup_version'=>'2026-DOBLE','exported_at'=>'2026-10-22T00:00:00Z','model_guid'=>'sintetico','issues'=>[],
      'opencutlist'=>{'namespace_present'=>true,'version'=>'7.1.0','build'=>'202511301621'},'materials'=>materials,'root_geometry'=>{'faces'=>[],'edges'=>[]},
      'definitions'=>@pieces.map { |p| {'id'=>"def-#{p['id']}",'name'=>p['id'],'geometry'=>{'faces'=>p['faces'],'edges'=>[],'bounds_mm_local_direct_faces'=>[[0,0,0],p['dims']]}} },
      'instances'=>@pieces.map { |p| {'path'=>p['id'].split('/'),'definition_id'=>"def-#{p['id']}",'name'=>'','material_id'=>nil,'effective_material_id'=>p['base'],'visible'=>true,'world_transform'=>Geom::Transformation.new.to_a,'local_transform'=>Geom::Transformation.new.to_a,'axis_lengths_mm'=>p['dims'],'orientation'=>{'mirrored'=>false,'sheared'=>false,'singular'=>false}} }}
    R.from_diagnostic(diagnostic)
  end
  def node(p);{'id'=>p['id'],'name'=>p['name'],'children'=>[],'mesh'=>{'vertices'=>[[0,0,0],p['dims']],'triangles'=>[]},'metadata'=>{'localBounds'=>{'min'=>[0,0,0],'max'=>p['dims']},'worldTransform'=>Geom::Transformation.new.to_a,'rectangular'=>p['rectangular']}};end
  def document
    roots=@pieces.group_by { |p| p['id'].split('/').first }
    {'furniture'=>roots.map { |root,list| {'id'=>root,'name'=>"Mueble #{root}",'children'=>list.map { |p| node(p) }} }}
  end
  # El plan que arma Workshop#board_plan: propuesta pura del modelo, sin borrador ni perfil.
  def plan(catalog=@catalog)
    rep=report
    @service=S.new(document,'huella',catalog,material_proposal:->(id) { @workshop.native_proposal(rep,id,catalog) })
    PlanosSanto::OrderProposal.new(@service,rep,catalog).propose(@service.proposal)['plan'].merge('profile'=>S::TXT_PROFILE.dup,'detailCode'=>'none')
  end
  def validate_txt(bytes)
    path=File.join(@dir,"validar-#{rand(1_000_000)}.txt");File.binwrite(path,bytes)
    %w[scripts/validar_txt_maderera.py scripts/validar_pedido_txt.py].each do |script|
      out,status=Open3.capture2e('python3',File.join(ROOT,script),path)
      assert status.success?,"#{script}: #{out}"
    end
  end
  def lines(prepared);prepared['content'].dup.force_encoding('UTF-8').split("\r\n").map { |line| line.split("\t") };end

  # 0.8.53: manda la placa de las caras grandes. El lado pintado con otra va en 0 y se avisa; no saca la pieza del pedido.
  def test_a_side_painted_with_another_board_or_a_hidden_back_never_drops_the_piece
    piece('1/1',[700,450,18],{'+y'=>'oak','-y'=>'edge-a'},name:'Lateral')
    piece('1/2',[600,300,18],name:'Fondo');@pieces.last['faces'].each { |face| face['back_material_id']='oak' }
    piece('1/3',[500,300,18],{'+z'=>'oak'},name:'Puerta')
    piece('1/4',[400,300,18],{'+z'=>'paint'},name:'Media pintura')
    plan=plan();result=@service.boards(plan)
    assert_equal [['Melamina Blanca',%w[1/1 1/2 1/4]]],result['boards'].map { |board| [board['name'],board['rowIds']] }
    assert_equal [0,1,0,0],plan['rows'].find { |row| row['id']=='1/1' }['edgeMap']
    assert_equal ['Material oak'],plan['proposed']['1/1']['printReview'].map { |entry| entry['name'] }
    assert_equal [{'id'=>'1/3','detail'=>'Puerta','reason'=>'two_boards','boards'=>%w[Melamina\ Blanca Roble]}],result['outside']
  end
  def test_boards_group_by_material_and_real_piece_thickness_with_outside_pieces
    piece('1/1',[700,450,18],{'+y'=>'edge-a'},name:'Lateral');piece('1/2',[700,450,18],{'+y'=>'edge-a'},name:'Lateral')
    piece('1/3',[400,300,15],name:'Fondo')                 # misma placa pintada, otro espesor medido
    piece('1/4',[500,200,18],name:'Tapa roble',base:'oak')
    piece('2/1',[600,300,18],name:'Pintada',base:'paint')  # sin placa de la biblioteca
    piece('2/2',[600,300,18],name:'Curva',rectangular:false)
    draft=plan;result=@service.boards(draft)
    assert_equal [['Melamina Blanca',15.0,['1/3']],['Melamina Blanca',18.0,['1/1','1/2']],['Roble',18.0,['1/4']]],result['boards'].map { |b| [b['name'],b['thicknessMm'],b['rowIds']] }
    assert_equal "#{@sheet['id']}|150",result['boards'][0]['key'];assert_equal S.board_key(@sheet['id'],18.04),result['boards'][1]['key']
    assert_equal({'2/1'=>'no_board','2/2'=>'not_rectangular'},result['outside'].to_h { |o| [o['id'],o['reason']] })
    # Biblioteca v4: 15 mm sobre una ficha que solo lista 18 mm no frena el TXT; la placa sale marcada fuera de la lista.
    fifteen=result['boards'][0];assert_empty fifteen['problems'];assert_equal [false,true,true],result['boards'].map { |b| b['thicknessInList'] }
    prepared=@service.board_txt(draft,fifteen['key']);assert_equal [%w[1 400 300 Fondo 0 0 0 0 0]],lines(prepared);validate_txt(prepared['content'])
    eighteen=@service.board_txt(draft,result['boards'][1]['key']);assert_equal [%w[2 700 450 Lateral 0 1 0 0 0]],lines(eighteen);validate_txt(eighteen['content'])
    # Un material con varios espesores estándar (`thicknessesMm`) tiene la pieza de 15 mm en su lista.
    catalog=Marshal.load(Marshal.dump(@catalog));catalog['items'][0]['thicknessesMm']=[15,18]
    draft=plan(catalog);board=@service.boards(draft)['boards'][0];assert_empty board['problems'];assert board['thicknessInList']
    prepared=@service.board_txt(draft,board['key']);assert_equal [%w[1 400 300 Fondo 0 0 0 0 0]],lines(prepared);validate_txt(prepared['content'])
  end

  def test_txt_of_one_board_uses_piece_sizes_board_level_edge_codes_and_supplier_format
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-a'},name:'Lateral');piece('1/2',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-a'},name:'Lateral')
    piece('1/3',[300,250,18],{'+y'=>'edge-b'},name:'Zócalo')   # solo canto B: en el pedido su principal es B
    piece('1/4',[650,400,18],name:'Estante')
    draft=plan;board=@service.boards(draft)['boards'].first
    assert_equal [['ABS-A',1,2.8],['PVC-B',2,0.3]],board['edges'].map { |e| [e['sku'],e['code'],e['metres']] }
    zocalo=draft['rows'].find { |r| r['id']=='1/3' };assert_equal @b['id'],zocalo['principalId'],'la fila propone B como principal'
    prepared=@service.board_txt(draft,board['key'])
    rows=lines(prepared)
    assert_equal [%w[2 700 450 Lateral 0 1 1 0 0],%w[1 300 250 Zócalo 0 2 0 0 0],%w[1 650 400 Estante 0 0 0 0 0]],rows,'B es el canto 2 de la placa aunque sea el principal de la pieza'
    bytes=prepared['content'];assert bytes.end_with?("\r\n".b);refute bytes.start_with?("\xEF\xBB\xBF".b);refute_includes bytes,','.b
    assert_equal 4,prepared['pieces'];assert_equal 3,prepared['textRows'];validate_txt(bytes)
    # Girar: solo en placas sin veta y con cantos simétricos (sin cantos o los cuatro iguales).
    rotated=lines(@service.board_txt(draft,board['key'],rotate:true))
    assert_equal %w[0 0 1],rotated.map { |r| r[4] }
  end

  # 0.8.44 (SAL-03): la maderera lleva el código módulo·pieza en el detalle cuando el mueble tiene módulo. Los laterales
  # iguales de dos módulos ya no se juntan en una línea; sin módulo (o con el código repetido) sale el nombre solo.
  def test_board_txt_carries_the_module_code_and_keeps_equal_sides_of_two_modules_apart
    piece('1/1',[700,450,18],name:'Lateral');piece('2/1',[700,450,18],name:'Lateral')
    piece('3/1',[700,450,18],name:'Lateral');piece('3/2',[400,300,18],name:'L'*80)
    draft=plan.merge('detailCode'=>'none');key=@service.boards(draft)['boards'].first['key']
    assert_equal [%w[3 700 450 Lateral 0 0 0 0 0],['1','400','300','L'*80,'0','0','0','0','0']],lines(@service.board_txt(draft,key)),'Sin código, como hasta 0.8.43: se juntan'
    @service.detail_codes={'1/1'=>'M01·P01','2/1'=>'M02·P01','3/2'=>'M03·P02'}   # el mueble 3 sin módulo para 3/1
    draft=draft.merge('detailCode'=>PlanosSanto::OrderProposal::CODE_IF_ANY)
    board=@service.boards(draft)['boards'].first
    assert_empty board['problems'],'Sin módulo o con detalle largo no frena'
    prepared=@service.board_txt(draft,board['key']);rows=lines(prepared)
    long="M03·P02 #{'L'*72}";assert_equal 80,long.length
    assert_equal [['1','700','450','M01·P01 Lateral','0','0','0','0','0'],['1','700','450','M02·P01 Lateral','0','0','0','0','0'],%w[1 700 450 Lateral 0 0 0 0 0],['1','400','300',long,'0','0','0','0','0']],rows
    assert rows.all? { |row| row.length==9 },'Nueve columnas TAB';assert prepared['content'].end_with?("\r\n".b);validate_txt(prepared['content'])
    @service.detail_codes={'1/1'=>'','2/1'=>''}   # código repetido entre muebles: queda vacío y el detalle sigue sin código
    assert_equal [%w[3 700 450 Lateral 0 0 0 0 0]],lines(@service.board_txt(draft,key)).first(1)
  end

  # 0.8.44 (FUN-08): un canto pintado sin vínculo va con 0 en el TXT; la placa y el proyecto cuentan esos lados y sus metros.
  def test_unlinked_painted_edges_are_counted_per_board_and_for_the_project
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-loose'},name:'Lateral')
    piece('1/2',[500,300,18],{'+x'=>'edge-loose'},name:'Estante')
    piece('2/1',[600,300,18],{'+y'=>'edge-loose'},name:'Tapa',base:'oak')   # otra placa: cuenta para el proyecto
    draft=plan;result=@service.boards(draft);board=result['boards'].first
    assert_equal [2,1],result['boards'].map { |b| b['unlinkedSides'] }
    assert_equal 2,board['edgeNotes'];assert_equal 2,board['unlinkedSides']
    txt=lines(@service.board_txt(draft,board['key']))
    assert_equal [%w[1 700 450 Lateral 0 1 0 0 0],%w[1 500 300 Estante 0 0 0 0 0]],txt,'El lado sin vínculo va con 0'
    assert_equal({'sides'=>3,'pieces'=>3,'metres'=>1.6,'names'=>['Canto suelto']},result['unlinkedEdges'])
    estante=draft['rows'].find { |row| row['id']=='1/2' }
    estante.merge!('principalId'=>@a['id'],'edgeMap'=>[0,0,0,1])
    assert_equal 2,@service.boards(draft)['unlinkedEdges']['sides'],'Asignado a mano: ese lado ya no cuenta'
  end

  # 0.8.49: qué canto pintado quedó sin leer o sin vincular, en qué piezas y con qué material, para nombrarlo en Maderera.
  # Solo informa: el TXT es byte por byte el mismo que sin esos datos.
  def test_edge_review_names_painted_material_and_pieces_without_changing_the_txt
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-loose'},name:'Lateral')
    piece('1/2',[500,300,18],{'+x'=>'paint','-x'=>'paint'},name:'Estante')
    piece('1/3',[400,300,18],{'+y'=>'paint'},name:'Estante')
    # Caras que no cubren todo el lado (un calado, por ejemplo): sin canto pintado y con canto pintado.
    piece('1/4',[350,300,18],name:'Fondo');@pieces.last['faces'].find { |f| f['id'].end_with?('+y') }['area_mm2_local']/=2
    piece('1/5',[340,300,18],{'+y'=>'edge-a'},name:'Calada');@pieces.last['faces'].find { |f| f['id'].end_with?('+y') }['area_mm2_local']/=2
    piece('2/1',[600,300,18],name:'Tapa',base:'oak')
    draft=plan;result=@service.boards(draft);board,oak=result['boards']
    assert_equal [{'reason'=>'unlinked','materialId'=>'edge-loose','name'=>'Canto suelto','sides'=>1,'pieces'=>[{'id'=>'1/1','detail'=>'Lateral'}]},
      {'reason'=>'untyped','materialId'=>'paint','name'=>'Pintura genérica','sides'=>3,'pieces'=>[{'id'=>'1/2','detail'=>'Estante'},{'id'=>'1/3','detail'=>'Estante'}]},
      {'reason'=>'unread','materialId'=>nil,'name'=>'','sides'=>1,'pieces'=>[{'id'=>'1/4','detail'=>'Fondo'}]},
      {'reason'=>'partial','materialId'=>'edge-a','name'=>'Material edge-a','sides'=>1,'pieces'=>[{'id'=>'1/5','detail'=>'Calada'}]}],board['edgeReview']
    assert_empty oak['edgeReview'];assert_equal 5,board['edgeNotes']
    before=Marshal.dump(draft);bytes=@service.board_txt(draft,board['key'])['content']
    assert_equal "1\t700\t450\tLateral\t0\t1\t0\t0\t0\r\n1\t500\t300\tEstante\t0\t0\t0\t0\t0\r\n1\t400\t300\tEstante\t0\t0\t0\t0\t0\r\n1\t350\t300\tFondo\t0\t0\t0\t0\t0\r\n1\t340\t300\tCalada\t0\t0\t0\t0\t0\r\n".b,bytes
    assert_equal before,Marshal.dump(draft)
    bare=Marshal.load(before);bare['proposed'].each_value { |entry| entry.delete('edgeReview') }
    assert_equal bytes,@service.board_txt(bare,board['key'])['content'],'El TXT no depende de los datos del aviso'
    # Asignado a mano: el aviso de esa pieza ya no corresponde.
    draft['rows'].find { |row| row['id']=='1/3' }.merge!('principalId'=>@a['id'],'edgeMap'=>[1,0,0,0])
    assert_equal ['1/2'],@service.boards(draft)['boards'][0]['edgeReview'][1]['pieces'].map { |p| p['id'] }
  end

  def test_printed_references_share_board_edge_codes_with_txt_even_when_each_piece_has_its_own_principal
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-a'},name:'Lateral')
    piece('1/2',[300,250,18],{'+y'=>'edge-b'},name:'Zócalo')
    draft=plan;before=Marshal.dump(draft);service=@service
    workshop=Object.new;workshop.define_singleton_method(:current_board_plan) { [service,draft] }
    references=PlanosSanto::OrderReferences.partial(nil,workshop)
    board=service.boards(draft)['boards'].first
    exported=lines(service.board_txt(draft,board['key']))
    assert_empty references['pending']
    draft['rows'].each do |row|
      reference=references['references'].fetch(row['id'])
      line=exported.find { |cells| cells[3]==row['detail'] }
      assert_equal line[5,4].map(&:to_i),reference['edgeMap']
      assert_equal ['ABS-A','PVC-B'],reference.values_at('principal','secondary')
      assert_equal 1,reference['lot']
    end
    assert_equal [2,0,0,0],references['references']['1/2']['edgeMap']
    assert_includes references['references']['1/2']['text'],'Arr:PVC-B'
    assert_equal before,Marshal.dump(draft),'referencias y TXT no cambian el borrador'
  end

  # 0.8.49: «0» impreso quiere decir sin canto. Un lado pintado que no se pudo pasar al TXT (sin vincular, de un material
  # que no es de tipo canto o canto en una parte) va aparte en la referencia; el TXT no cambia.
  def test_printed_references_tell_a_side_without_edge_from_one_that_is_not_known
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-y'=>'edge-loose','-x'=>'paint'},name:'Lateral')
    piece('1/2',[500,300,18],{'+y'=>'board'},name:'Estante')
    piece('1/3',[400,300,18],{'+y'=>nil},name:'Lado sin pintar',base:'board')
    split=piece('1/4',[620,300,18],{'+x'=>'edge-a'},name:'Canto partido').last['faces'].find { |face| face['id']=='1/4-+x' }
    split['area_mm2_local']/=2
    @pieces.last['faces'] << split.merge('id'=>'1/4-+x2','front_material_id'=>'board')
    draft=plan;service=@service;workshop=Object.new;workshop.define_singleton_method(:current_board_plan) { [service,draft] }
    references=PlanosSanto::OrderReferences.partial(nil,workshop)['references']
    assert_equal [[1,0,0,0],[1,2]],references['1/1'].values_at('edgeMap','reviewSides')
    assert_includes references['1/1']['text'],'Aba:revisar Izq:revisar Der:sin'
    refute references['1/2'].key?('reviewSides'),'Del mismo material que la placa: sin canto'
    refute references['1/3'].key?('reviewSides'),'Sin pintar: sin canto'
    assert_equal [3],references['1/4']['reviewSides'],'Canto en una parte del lado'
    board=service.boards(draft)['boards'].first
    assert_equal %w[1 0 0 0],lines(service.board_txt(draft,board['key'])).find { |cells| cells[3]=='Lateral' }[5,4],'El TXT sigue con 0'
    # Asignado a mano, o con la vista girada: la marca se va o sigue a su cara.
    row=draft['rows'].find { |entry| entry['id']=='1/1' }
    row['edgeMap']=[1,1,0,0]
    refute PlanosSanto::OrderReferences.partial(nil,workshop)['references']['1/1'].key?('reviewSides'),'Los cantos elegidos a mano no se discuten'
    row.merge!('edgeMap'=>[0,1,0,0],'flipY'=>true)
    assert_equal [0,2],PlanosSanto::OrderReferences.partial(nil,workshop)['references']['1/1']['reviewSides'],'Vista dada vuelta: la marca queda en la misma cara'
  end

  def test_references_leave_a_board_with_three_edge_products_pending
    %w[edge-a edge-b edge-c].each_with_index { |edge,i| piece("1/#{i+1}",[700-i*100,450,18],{'+y'=>edge}) }
    piece('2/1',[400,300,18],base:'oak')
    draft=plan;service=@service;workshop=Object.new
    workshop.define_singleton_method(:current_board_plan) { [service,draft] }
    references=PlanosSanto::OrderReferences.partial(nil,workshop)
    assert_equal %w[1/1 1/2 1/3],references['pending']
    assert_equal ['2/1'],references['references'].keys
    refute references['references']['2/1'].key?('lot')
  end

  def test_board_validation_rechecks_the_requested_rotation_without_mutating_the_draft
    piece('1/1',[700,450,18],name:'Solo entra girada')
    @sheet['lengthMm']=600;@sheet['widthMm']=800
    draft=plan;before=Marshal.dump(draft)
    locked=@service.boards(draft)['boards'].first
    assert_match(/no entra/,locked['problems'].first['reasons'].join)
    allowed=@service.boards(draft,rotate:true)['boards'].first
    assert_empty allowed['problems']
    assert_equal '1',lines(@service.board_txt(draft,allowed['key'],rotate:true)).first[4]
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,allowed['key'],rotate:false) }
    assert_equal before,Marshal.dump(draft)
    # Permitir giro nunca lo fuerza con veta ni con cantos asimétricos.
    @sheet['grain']=true;draft=plan
    refute_empty @service.boards(draft,rotate:true)['boards'].first['problems']
    @sheet['grain']=false;@pieces.clear;piece('1/1',[700,450,18],{'+y'=>'edge-a'});draft=plan
    refute_empty @service.boards(draft,rotate:true)['boards'].first['problems']
  end

  def test_grain_board_never_rotates_and_three_edges_block_only_that_board
    piece('1/1',[700,450,18],name:'Tapa',base:'oak')
    piece('1/2',[700,450,18],{'+y'=>'edge-a'},name:'Lateral');piece('1/3',[600,450,18],{'+y'=>'edge-b'},name:'Puerta');piece('1/4',[500,450,18],{'+y'=>'edge-c'},name:'Cajón')
    draft=plan;oak,white=@service.boards(draft)['boards'].partition { |b| b['materialId']==@oak['id'] }.map(&:first)
    assert_equal %w[1 700 450 Tapa 0 0 0 0 0],lines(@service.board_txt(draft,oak['key'],rotate:true)).first
    assert_match(/lleva 3 cantos distintos \(ABS-A, PVC-B, ABS-C\)/,white['blocker'])
    # 0.8.49: el tercero no tiene código, pero sus metros se ven para que el detalle sume lo mismo que el total.
    assert_equal [[1,2],['ABS-C'],[0.5]],[white['edges'].map { |e| e['code'] },white['extraEdges'].map { |e| e['sku'] },white['extraEdges'].map { |e| e['metres'] }];assert_empty oak['extraEdges']
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,white['key']) }
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,'otra|180') }
  end
  def test_experto_rotates_smooth_asymmetric_edges_without_changing_dimensions_or_draft
    piece('1/1',[700,450,18],{'+y'=>'edge-a','-x'=>'edge-b'},name:'Lateral')
    draft=plan;before=Marshal.dump(draft);key=S.board_key(@sheet['id'],18)
    general=lines(@service.board_txt(draft,key,rotate:true)).first
    prepared=@service.board_txt(draft,key,method:'experto');experto=lines(prepared).first
    assert_equal '0',general[4];assert_equal '1',experto[4]
    assert_equal general.values_at(0,1,2,3,5,6,7,8),experto.values_at(0,1,2,3,5,6,7,8)
    assert_equal 9,experto.length;assert_equal %w[700 450],experto[1,2]
    assert_equal before,Marshal.dump(draft);validate_txt(prepared['content'])
  end

  def test_experto_uses_custom_catalog_format_and_exact_single_axis_trim
    @sheet['lengthMm']=1010;@sheet['widthMm']=610
    piece('1/1',[1000,600,18],name:'Ajustada')
    draft=plan;board=@service.boards(draft,method:'experto')['boards'].first
    assert_empty board['problems'];assert_equal %w[1000 600],lines(@service.board_txt(draft,board['key'],method:'experto')).first[1,2]
    @sheet['lengthMm']=1009.999
    draft=plan;board=@service.boards(draft,method:'experto')['boards'].first
    assert_match(/medida útil/,board['problems'].first['reasons'].join)
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,board['key'],method:'experto') }
    # Existing General has its own layout checks and keeps the previous TXT behavior.
    assert_empty @service.boards(draft)['boards'].first['problems']
  end

  def test_experto_small_parts_block_whole_material_and_exact_50_is_accepted
    piece('1/1',[700,50,18],name:'Válida');piece('1/2',[700,49.99,18],name:'Demasiado angosta')
    draft=plan;board=@service.boards(draft,method:'experto')['boards'].first
    assert_equal ['1/2'],board['problems'].map { |problem| problem['id'] }
    error=assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,board['key'],method:'experto') }
    assert_match(/al menos 50/,error.message)
    draft['rows'][1]['include']=false
    prepared=@service.board_txt(draft,board['key'],method:'experto')
    assert_equal 1,prepared['pieces'];assert_equal %w[700 50],lines(prepared).first[1,2]
  end

  def test_experto_does_not_rotate_grained_or_unknown_grain_material
    piece('1/1',[700,450,18],name:'Con veta',base:'oak')
    draft=plan;key=S.board_key(@oak['id'],18)
    assert_equal '0',lines(@service.board_txt(draft,key,rotate:true,method:'experto')).first[4]
    @oak['lengthMm']=600;@oak['widthMm']=800
    draft=plan
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,key,rotate:true,method:'experto') }
    @oak['grain']=nil;draft=plan
    assert_equal 'locked',@service.board_draft(draft,method:'experto')['rows'][0]['grainPolicy']
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,key,method:'experto') }
  end

  def test_experto_still_checks_edge_width_and_invalid_edge_maps
    piece('1/1',[700,450,18],{'+y'=>'edge-a'},name:'Lateral')
    @a['widthMm']=10;@a['widthsMm']=[10];draft=plan;key=S.board_key(@sheet['id'],18)
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,key,method:'experto') }
    @a['widthMm']=22;@a['widthsMm']=[22];draft=plan;draft['rows'][0]['edgeMap']=[3,0,0,0]
    error=assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,key,method:'experto') }
    assert_match(/Mapa de cantos inválido/,error.message)
  end

  def test_workshop_separates_cached_methods_and_exports_with_selected_method
    piece('1/1',[700,450,18],{'+y'=>'edge-a'},name:'Lateral')
    draft=plan;@workshop.instance_variable_set(:@board_plan,[@service,draft]);@workshop.instance_variable_set(:@order_catalog,@catalog)
    @workshop.define_singleton_method(:project_name) { 'Ensayo' }
    general=@workshop.boards(rotate:true);experto=@workshop.boards(rotate:true,method:'experto')
    key=general['boards'][0]['key']
    assert_equal 'locked',general['plan']['rows'][0]['grainPolicy']
    assert_equal 'rotate',experto['plan']['rows'][0]['grainPolicy']
    assert_equal 'locked',@workshop.boards(rotate:true)['plan']['rows'][0]['grainPolicy']
    assert_equal 2,@workshop.instance_variable_get(:@board_lists).length
    prepared=@workshop.board_export(key,false,method:'experto')
    assert_equal '1',lines(prepared).first[4]
    assert_match(/Ensayo-Melamina Blanca-18mm.txt/,prepared['fileName'])
    exported=@workshop.export_boards(false,@dir,method:'experto')
    assert_equal prepared['content'],File.binread(File.join(exported['directory'],prepared['fileName']))
  end

  def test_optimization_method_is_allowlisted_and_cannot_be_set_in_saved_row
    piece('1/1',[700,450,18]);draft=plan
    [nil,true,'opencut','EXPERTO',''].each do |method|
      assert_raises(PlanosSanto::ExportError) { @service.boards(draft,method:method) }
      assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,S.board_key(@sheet['id'],18),method:method) }
    end
    draft['rows'][0]['method']='experto'
    assert_raises(PlanosSanto::ExportError) { @service.board_txt(draft,S.board_key(@sheet['id'],18),method:'experto') }
  end

  # 0.8.50: si la pieza no entra por la veta pero girada sí, el motivo lo dice y Maderera sabe a qué fila ir.
  def test_a_piece_that_only_fits_turned_says_so_and_never_turns_by_itself
    piece('1/1',[600,18,2000],name:'Puerta',base:'oak')
    found=@pieces.last;found['grain']={'grainAxis'=>0,'grainSource'=>'manual','grainReview'=>nil,'grainDirection'=>'horizontal'}
    piece('1/2',[3000,18,2000],name:'Panel',base:'oak') # no entra de ninguna forma
    define_singleton_method(:node) { |p| super(p).tap { |n| n['metadata'].merge!(p['grain'] || {}) } }
    draft=plan
    %w[general experto].each do |method|
      board=@service.boards(draft,method:method)['boards'].first;problems=board['problems'].to_h { |problem| [problem['detail'],problem] }
      assert_equal true,problems['Puerta']['turnGrain'],method
      assert_match(/mide 600 × 2\.000 mm .*Girada sí entra: girá la veta en Piezas\.\z/,problems['Puerta']['reasons'].join)
      assert_equal false,problems['Panel']['turnGrain'];refute_match(/Girada/,problems['Panel']['reasons'].join)
      assert_equal %w[locked locked],draft['rows'].map { |row| row['grainPolicy'] }
    end
  end
  # Entra en la placa pero no en la medida útil de Experto: también se resuelve girando la veta.
  def test_experto_usable_size_also_offers_to_turn_the_grain
    piece('1/1',[2745,18,1000],name:'Larga',base:'oak');piece('1/2',[1825,18,1700],name:'Justa',base:'oak')
    @pieces.last['grain']={'grainAxis'=>2,'grainSource'=>'auto','grainReview'=>nil,'grainDirection'=>'vertical'}
    define_singleton_method(:node) { |p| super(p).tap { |n| n['metadata'].merge!(p['grain'] || {}) } }
    problems=(draft=plan;@service.boards(draft,method:'experto')['boards'].first['problems']).to_h { |problem| [problem['detail'],problem] }
    assert_equal true,problems['Justa']['turnGrain'];assert_match(/medida útil .*Girada sí entra/,problems['Justa']['reasons'].join)
    assert_empty @service.boards(draft)['boards'].first['problems'].select { |problem| problem['detail']=='Justa' },'En General entra: no hay aviso'
  end
  # 0.8.50: una ficha incompleta se informa una vez, con las piezas que frena.
  def test_an_incomplete_ficha_is_reported_once_per_board
    3.times { |i| piece("1/#{i+1}",[700,450,18],{'+y'=>'edge-a'},name:"Lateral #{i}") }
    catalog=Marshal.load(Marshal.dump(@catalog));catalog['items'].find { |item| item['id']==@sheet['id'] }['lengthMm']=nil
    draft=plan;service=S.new(document,'huella',catalog)
    draft['catalogRevision']=catalog['revision']
    board=service.boards(draft)['boards'].first
    assert_equal 3,board['problems'].length
    assert_equal [{'catalogId'=>@sheet['id'],'kind'=>'sheet','name'=>'Melamina Blanca','missing'=>['largo'],'pieces'=>3}],board['fichas'].map { |ficha| ficha.reject { |key,_| key=='reason' } }
    assert board['problems'].all? { |problem| problem['reasons'].include?(board['fichas'].first['reason']) },'El motivo es el mismo texto de cada pieza'
    assert_empty @service.boards(draft)['boards'].first['fichas']
  end
end

# Flujo completo de Workshop con el modelo sintético de nombres: nombres de archivo, guardado de un TXT,
# «Exportar todos» en una carpeta nueva, sin tocar el borrador del pedido ni aplicar el perfil de maderera.
class MadereraWorkshopTest < Minitest::Test
  ROOT=File.expand_path('../..',__dir__)
  def setup
    require_relative 'names_double'
    require_relative 'ocl_read_double'
    require_relative '../session'
    @dir=Dir.mktmpdir;@store=PlanosSanto::CatalogStore.new(directory:@dir)
    @model=NamesFixture.model;OclReadFixture.prepare(@model)
    sheet=@store.new_item('Melamina Jade','sheet');sheet.merge!('sku'=>'JADE-SINT','supplier'=>'Prueba','thicknessMm'=>19.05,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>true)
    edge=@store.new_item('Canto Jade','edge');edge.merge!('sku'=>'CJ-SINT','supplier'=>'Prueba','thicknessMm'=>0.8,'widthMm'=>22)
    catalog=@store.save([sheet,edge],0);@sheet,@edge=catalog['items']
    @model.materials[0].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(@sheet))
    @model.materials[1].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(@edge))
    @session=PlanosSanto::NativeSession.new(@model);@session.scan;@session.generate(%w[1 2])
  end
  def teardown;FileUtils.remove_entry(@dir) if @dir && File.directory?(@dir);end
  def workshop;PlanosSanto::Workshop.new(@model,@session,directory:@dir);end

  # 0.8.53: un pedido de antes de la 0.8.20 con otra placa no tapa lo pintado hoy, y no se reescribe.
  def test_a_saved_order_with_another_board_does_not_hide_the_painted_one
    catalog=@store.read;other=@store.new_item('Placa vieja','sheet').merge('sku'=>'VIEJA','supplier'=>'Prueba','widthMm'=>1830,'lengthMm'=>2750)
    other=@store.save([*catalog['items'],other],catalog['revision'])['items'].last
    draft=workshop.plan['plan'];draft['rows'].each { |row| row['materialId']=other['id'] };draft['rows'][0].merge!('include'=>false,'excludeReason'=>'No va')
    @model.set_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY,JSON.generate(draft.slice(*PlanosSanto::Workshop::STORED)))
    before=@model.get_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY)
    result=workshop.boards
    assert_equal [['Melamina Jade',2]],result['boards'].map { |board| [board['name'],board['rowIds'].length] }
    assert_equal [[draft['rows'][0]['id'],'excluded']],result['outside'].map { |row| row.values_at('id','reason') }
    assert_equal before,@model.get_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY)
  end

  def test_boards_file_names_one_txt_and_all_in_a_new_folder_without_writing_the_model
    # Perfil activo con «descontar canto», coma decimal y encabezado: queda guardado y no se aplica.
    profiles=PlanosSanto::MaderaProfileStore.new(directory:@dir)
    saved=profiles.save(PlanosSanto::MaderaProfile.template.merge('name'=>'Perfil guardado','dimensionRule'=>'deduct_edge','decimal'=>',','header'=>true),0)
    profiles.activate(saved['profiles'][0]['id'],saved['revision'])
    @model.set_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY,'{"rows":[]}')
    before=@model.get_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY)
    listed=workshop.boards
    assert_equal 1,listed['boards'].length;board=listed['boards'][0]
    assert_equal ['Melamina Jade',19.05,3],[board['name'],board['thicknessMm'],board['rowIds'].length]
    assert_equal "#{listed['modelName']}-Melamina Jade-19,05mm.txt",board['fileName']
    assert_empty board['problems'];assert_nil board['blocker']
    prepared=workshop.board_export(board['key'],false);target=File.join(@dir,'una-placa')
    written=workshop.write_board(prepared,target);assert_equal "#{target}.txt",written['path'];refute written.key?('content')
    text=File.binread(written['path']).force_encoding('UTF-8');refute text.start_with?("cant\t");refute_includes text,','
    assert text.split("\r\n").all? { |line| line.split("\t").length==9 }
    # El A4 actual también ignora el perfil heredado: sus medidas de corte coinciden con este TXT.
    references=PlanosSanto::OrderReferences.partial(@model,workshop)
    assert_empty references['pending']
    cut_sizes=text.split("\r\n").map { |line| line.split("\t")[1,2].map(&:to_f) }.uniq
    assert_equal cut_sizes,references['references'].values.map { |reference| reference.values_at('base','height').map { |value| value.round(3) } }.uniq
    out,status=Open3.capture2e('python3',File.join(ROOT,'scripts/validar_txt_maderera.py'),written['path']);assert status.success?,out
    all=workshop.export_boards(false,@dir)
    assert_match(/-maderera-\d{8}-\d{4}\z/,all['directory']);assert_equal [board['fileName']],Dir.children(all['directory'])
    assert_equal File.binread(written['path']),File.binread(File.join(all['directory'],board['fileName']))
    # 0.9.4: lo que la ventana no cuenta como placa (un tirador pintado) no se escribe.
    assert_match(/No se exportó ninguna placa\.\z/,assert_raises(PlanosSanto::ExportError) { workshop.export_boards(false,@dir,skip:[board['key']]) }.message)
    again=workshop.export_boards(false,@dir);refute_equal all['directory'],again['directory']
    assert_equal before,@model.get_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY),'el borrador del pedido no se toca'
    assert_equal 'Perfil guardado',profiles.active['name'],'el perfil sigue guardado y activo'
  end

  # Lo elegido a mano en el pedido de una versión anterior (pieza excluida, giro) sigue guardado: la exclusión se
  # respeta como en la A4 y el giro lo decide la pantalla nueva. El borrador no se reescribe.
  def test_saved_draft_from_previous_versions_is_honored_but_never_written
    plan=workshop.plan['plan'];excluded=plan['rows'][0]
    excluded['include']=false;plan['rows'][1]['grainPolicy']='rotate';workshop.save_plan(plan)
    before=@model.get_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY)
    listed=workshop.boards
    assert_equal [{'id'=>excluded['id'],'detail'=>excluded['detail'],'reason'=>'excluded'}],listed['outside']
    assert_equal 2,listed['boards'][0]['rowIds'].length;assert listed['plan']['rows'].all? { |row| row['grainPolicy']=='locked' }
    lines=workshop.board_export(listed['boards'][0]['key'],true)['content'].split("\r\n".b)
    assert lines.all? { |line| line.split("\t".b)[4]=='0'.b },'placa con veta: rota 0 aunque se pida girar'
    assert_equal before,@model.get_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY)
  end

  # 0.8.44 (SAL-03): con la guía (de la ventana o guardada) que da módulo al mueble 1, sus piezas salen «M03·P01 …»;
  # el mueble 2 no tiene módulo y sus piezas salen con el nombre solo, como hasta 0.8.43.
  def test_board_txt_uses_the_module_code_of_the_guide_and_only_where_there_is_one
    window={'furniture'=>@session.document['furniture'].map do |root|
      pieces=[];PlanosSanto::Exporter.each_node([root]) { |node| pieces << node if node['mesh'] }
      entry={'id'=>root['id'],'pieces'=>pieces.each_with_index.map { |node,index| {'id'=>node['id'],'name'=>node['name'],'code'=>format('P%02d',index+1)} }}
      entry['naming']={'moduleCode'=>'M03'} if root['id']=='1'
      entry
    end}
    plain=workshop.board_export(workshop.boards['boards'][0]['key'],false)['content'].force_encoding('UTF-8').split("\r\n").map { |line| line.split("\t")[3] }
    refute plain.any? { |detail| detail.start_with?('M03·') },'Sin guía con módulo: el detalle va sin código'
    coded=PlanosSanto::Workshop.new(@model,@session,directory:@dir,window_guide:window)
    listed=coded.boards;assert_empty listed['boards'][0]['problems']
    details=coded.board_export(listed['boards'][0]['key'],false)['content'].force_encoding('UTF-8').split("\r\n").map { |line| line.split("\t")[3] }
    assert_equal ['M03·P01 Lateral - Blanco','M03·P02 Base','Base ajena'].sort,details.sort
  end

  def test_file_part_drops_characters_windows_does_not_accept
    assert_equal 'Cocina Pérez 1 2',PlanosSanto::Workshop.file_part("Cocina: Pérez 1/2.")
  end
end

# 0.8.56: qué se mandó en el último TXT de cada placa (SentOrders): se recuerda en los datos de la extensión, por archivo
# SKP, solo si el TXT se guardó. Dobles sintéticos: «reabrir» es otro objeto modelo con la misma ruta, como en Windows.
class MadereraSentOrdersTest < Minitest::Test
  def setup
    require_relative 'names_double'
    require_relative 'ocl_read_double'
    require_relative '../session'
    @dir=Dir.mktmpdir;@out=Dir.mktmpdir;@store=PlanosSanto::CatalogStore.new(directory:@dir)
    size={'supplier'=>'Prueba','widthMm'=>1830,'lengthMm'=>2750,'grain'=>true}
    jade=@store.new_item('Melamina Jade','sheet').merge(size,'sku'=>'JADE-SINT');roble=@store.new_item('Roble','sheet').merge(size,'sku'=>'ROBLE-SINT')
    edge=@store.new_item('Canto Jade','edge').merge('sku'=>'CJ-SINT','supplier'=>'Prueba','thicknessMm'=>0.8,'widthMm'=>22)
    @jade,@roble,@edge=@store.save([jade,roble,edge],0)['items']
    @memory={};open_model('C:\Obras\Cocina.skp')
  end
  def teardown;[@dir,@out].each { |dir| FileUtils.remove_entry(dir) };end
  def paint(item);@model.materials[0].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(item));end
  def path(value);@model.define_singleton_method(:path) { value };end
  def open_model(at,offset: 0)
    @model=NamesFixture.model;OclReadFixture.prepare(@model);path(at)
    @model.entities.each { |entity| entity.persistent_id+=offset }
    paint(@jade);@model.materials[1].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(@edge))
    @model.all_instances.map(&:definition).uniq.each { |definition| face=definition.entities.grep(Sketchup::Face)[3];face.material=@model.materials[1] if face } # un canto de 609,6
    analyze(*@model.entities.map { |entity| entity.persistent_id.to_s })
  end
  def analyze(*ids);@session=PlanosSanto::NativeSession.new(@model);@session.scan;@session.generate(ids);end
  def workshop;PlanosSanto::Workshop.new(@model,@session,directory:@dir,sent_memory:@memory);end
  def export(target=File.join(@out,'placa.txt'));shop=workshop;shop.write_board(shop.board_export(shop.boards['boards'][0]['key'],false),target);end
  def sent;workshop.boards['sent'];end
  def files;Dir.children(File.join(@dir,'pedidos')).grep(/\.json\z/).sort;end
  def record;File.join(@dir,'pedidos',files.first);end
  def rename_all(word);@model.all_instances.each { |entity| entity.name="#{word} #{entity.persistent_id}" };end

  def test_a_saved_txt_is_remembered_with_its_pieces_and_the_model_is_never_written
    assert_equal({'status'=>'none','boards'=>[]},sent);refute File.exist?(File.join(@dir,'pedidos')),'Mirar Maderera no escribe nada'
    assert_raises(PlanosSanto::ExportError) { export(File.join(@out,'no-existe','placa.txt')) }
    assert_equal 'none',sent['status'],'Si el TXT no se guardó, no se recuerda'
    before=[Marshal.dump(@model.attributes),@model.operations.length]
    result=export;board=sent['boards'].first
    assert_equal 'ok',result['sent']['status'];assert_equal result['sent'],sent
    assert_equal ['Melamina Jade','JADE-SINT',19.05,true],board.values_at('name','sku','thicknessMm','grain')
    assert_in_delta Time.now.to_f,Time.iso8601(board['savedAt']).to_f,60
    rows=workshop.boards['plan']['rows'];assert_equal rows.map { |row| row['id'] }.sort,board['pieces'].map { |piece| piece['id'] }.sort
    txt=File.binread(result['path']).force_encoding('UTF-8').split("\r\n").map { |line| line.split("\t") }
    assert_equal txt.flat_map { |line| [[line[1].to_f,line[2].to_f,line[3]]]*line[0].to_i }.sort,board['pieces'].map { |piece| piece.values_at('base','height','name') }.sort
    assert_equal txt.sum { |line| line[0].to_i*line[5,4].count { |code| code!='0' } },board['pieces'].sum { |piece| piece['edges'].compact.length }
    assert_equal({@edge['id']=>'Canto Jade'},board['edgeNames'])
    assert_equal before,[Marshal.dump(@model.attributes),@model.operations.length]
  end
  def test_it_is_still_there_after_closing_and_reopening_the_same_file
    export;kept=sent
    @memory={};open_model('c:/obras/COCINA.skp');@model.guid='otro-guid-despues-de-guardar'
    assert_equal kept,sent
  end
  # «Guardar como» o copiar el archivo: es otro archivo, no se sabe si es la misma obra. Se dice y no se compara.
  def test_another_file_with_the_same_furniture_is_never_compared
    export;first=File.binread(record)
    path('C:\Obras\Cocina López.skp')
    assert_equal({'status'=>'other_file','boards'=>[],'file'=>'Cocina.skp'},sent)
    export;assert_equal 'ok',sent['status'];assert_equal 2,files.length
    assert_equal first,File.binread(File.join(@dir,'pedidos',files.find { |name| File.binread(File.join(@dir,'pedidos',name))==first }))
    # Un modelo sin nada en común no dice nada.
    open_model('C:\Obras\Placard.skp',offset:500);assert_equal 'none',sent['status']
  end
  def test_the_same_path_with_another_work_is_not_compared_nor_mixed
    export
    open_model('C:\Obras\Cocina.skp',offset:500);@model.all_instances.each { |entity| entity.persistent_id+=5000 };rename_all('Otra');analyze(*@model.entities.map { |e| e.persistent_id.to_s })
    assert_equal({'status'=>'different','boards'=>[]},sent)
    paint(@roble);export
    assert_equal ['Roble'],sent['boards'].map { |board| board['name'] },'El pedido de la otra obra no queda mezclado'
  end
  # Los mismos ids no alcanzan: dos modelos hechos desde la misma plantilla los repiten.
  def test_repeated_ids_with_other_names_and_sizes_are_another_work
    export;head,boards=File.read(record,encoding:'UTF-8').lines
    data=JSON.parse(boards);data[0]['pieces'].each { |piece| piece.merge!('name'=>'Zócalo','base'=>99,'height'=>88) }
    head=JSON.parse(head);head['roots'].each { |root| root[1]='Placard viejo' }
    File.write(record,"#{JSON.generate(head)}\n#{JSON.generate(data)}\n")
    assert_equal 'different',sent['status']
    rename_all('X');analyze('1','2');assert_equal 'different',sent['status']
  end
  def test_a_damaged_record_blocks_nothing_and_is_set_aside_not_overwritten
    export;good=File.binread(record)
    ['',good[0,good.length/2],good.lines[0],good.sub('"pieces":[','"pieces":["x",'),good.sub('"schema":1','"schema":"1"'),"\xFF\xFE".b].each do |bytes|
      File.binwrite(record,bytes);assert_equal 'damaged',sent['status'];assert_equal 1,workshop.boards['boards'].length
    end
    File.binwrite(record,'cortado');result=export
    assert_equal true,result['sent']['setAside'];assert_equal 'ok',sent['status']
    aside=files.grep(/danado/);assert_equal 1,aside.length;assert_equal 'cortado',File.binread(File.join(@dir,'pedidos',aside.first))
  end
  def test_a_newer_record_is_not_touched_and_the_txt_is_exported_anyway
    export;bytes=File.binread(record).sub('"schema":1','"schema":2');File.binwrite(record,bytes)
    assert_equal 'newer',sent['status'];_out,err=capture_io { @result=export }
    assert File.file?(@result['path']);assert_match(/No se pudo recordar/,@result['sentNotice']);assert_equal bytes,File.binread(record);assert_match(/Newer/,err)
  end
  def test_failing_to_remember_never_fails_the_export
    File.write(File.join(@dir,'pedidos'),'no es una carpeta');result=nil
    capture_io { result=export };assert File.file?(result['path']);assert result['sentNotice']
    capture_io { assert_equal 1,workshop.boards['boards'].length }
  end
  # Sin archivo no hay con qué reconocer la obra: vale mientras siga abierto y pasa a su archivo al guardar el SKP.
  def test_an_unsaved_model_is_remembered_in_memory_and_moves_to_its_file_when_saved
    path('');export;refute File.exist?(File.join(@dir,'pedidos'))
    assert_equal ['ok',true],sent.values_at('status','unsaved');kept=sent['boards']
    path('C:\Obras\Nueva.skp');assert_equal ['ok',nil,kept],sent.values_at('status','unsaved','boards')
    assert_equal 1,files.length;assert_empty @memory
    path('');assert_equal({'status'=>'other_file','boards'=>[],'file'=>'Nueva.skp'},sent,'Otro modelo sin guardar no hereda el pedido')
  end

  def test_each_board_keeps_its_own_last_txt_and_a_replaced_board_is_forgotten
    export;first=sent['boards'].first
    paint(@roble) # toda la obra pasa a otra placa
    assert_equal [first],sent['boards'],'Pintar no borra lo mandado'
    export;assert_equal ['Roble'],sent['boards'].map { |board| board['name'] },'Las mismas piezas salieron en Roble'
    paint(@jade);all=workshop.export_boards(false,@out)
    assert_equal ['Melamina Jade'],all['sent']['boards'].map { |board| board['name'] }
  end
  # Un pedido por mueble: exportar el 2 no olvida lo que se mandó del 1, que sigue en el modelo. Si se borró, sí.
  def test_pieces_of_furniture_out_of_the_guide_stay_remembered_while_they_exist
    all=workshop.boards['plan']['rows'].map { |row| row['id'] }.sort
    analyze('1');export;first=sent['boards'].first['pieces'].map { |piece| piece['id'] };at=sent['boards'].first['savedAt'];refute_equal all,first.sort;assert_empty sent['outside']
    analyze('2');assert_equal ['ok',first.sort],[sent['status'],sent['outside'].sort],'Fuera de la guía: se dice, no se da por sacada';export
    pieces=sent['boards'].first['pieces'];assert_equal all,pieces.map { |piece| piece['id'] }.sort
    assert_equal first.sort,pieces.select { |piece| piece['at']==at }.map { |piece| piece['id'] }.sort
    @model.entities.delete(@model.entities.find { |entity| entity.persistent_id==1 });analyze('2');export
    assert_equal all-first,sent['boards'].first['pieces'].map { |piece| piece['id'] }.sort
  end
  # Dos copias del mismo mueble repiten el id de sus piezas: que una esté en la guía no dice nada de la otra.
  def test_a_copy_in_the_guide_does_not_stand_for_the_one_left_out
    @model.entities << Sketchup::Group.new(3,'Bajo Mesada copia',@model.entities.find { |entity| entity.persistent_id==1 }.definition)
    analyze('1','3');export;both=sent['boards'].first['pieces'].map { |piece| piece['id'] }.sort;first=both.grep(%r{\A1/})
    refute_empty first;assert_equal first.map { |id| id.sub('1/','3/') },both-first
    analyze('3');assert_equal first,sent['outside'].sort
    export;assert_equal both,sent['boards'].first['pieces'].map { |piece| piece['id'] }.sort,'Exportar una copia no olvida la otra'
    paint(@roble);export;assert_equal({'Roble'=>both-first,'Melamina Jade'=>first},sent['boards'].to_h { |board| [board['name'],board['pieces'].map { |piece| piece['id'] }.sort] })
  end
  # La placa vieja ya no está y se volvió a mandar una sola de las dos copias: la otra sigue anotada donde salió.
  def test_sending_one_copy_again_does_not_forget_the_other_one
    @model.entities << Sketchup::Group.new(3,'Bajo Mesada copia',@model.entities.find { |entity| entity.persistent_id==1 }.definition)
    analyze('1','3');piece=->(id) { {'id'=>id,'code'=>'','name'=>'Lateral','base'=>700,'height'=>300,'edges'=>[nil]*4} }
    board=->(key,*ids) { {'key'=>key,'savedAt'=>Time.now.iso8601,'edgeNames'=>{},'pieces'=>ids.map(&piece)} }
    old={'header'=>{'roots'=>[]},'boards'=>[board.call('vieja','1/11','3/11','9/1/11')]}
    work={'roots'=>[['1','A',3],['3','B',3]],'pieces'=>%w[1/11 3/11].map { |id| {'id'=>id,'name'=>'Lateral','size'=>[700,300]} }}
    merged=PlanosSanto::SentOrders.new(@model,@dir,{}).send(:merge,old,[board.call('nueva','1/11')],work,%w[nueva otra],false)
    assert_equal [['nueva',['1/11']],['vieja',['3/11']]],merged.map { |item| [item['key'],item['pieces'].map { |one| one['id'] }] },'9/1/11 es la misma 1/11, desagrupada'
  end
  def test_old_and_extra_records_are_pruned_and_expire
    export;folder=File.join(@dir,'pedidos');own=files.first;kind=PlanosSanto::SentOrders
    105.times { |i| name=File.join(folder,format('%032x.json',i));File.write(name,'x');File.utime(Time.now-i*60,Time.now-i*60,name) }
    old=File.join(folder,'f'*32+'.json');File.write(old,'x');File.utime(Time.now-400*86_400,Time.now-400*86_400,old)
    foreign=File.join(folder,'notas.json');File.write(foreign,'x');export
    assert_equal kind::MAX_FILES,files.grep(kind::NAME).length;assert_includes files,own;refute File.exist?(old);assert File.exist?(foreign)
    lines=File.read(File.join(folder,own),encoding:'UTF-8').lines;boards=JSON.parse(lines[1]);boards[0]['savedAt']=(Time.now-366*86_400).iso8601
    File.write(File.join(folder,own),"#{lines[0]}#{JSON.generate(boards)}\n");assert_empty sent['boards']
  end
  def test_the_orders_folder_is_not_an_export_target
    export
    assert_raises(PlanosSanto::ExportError) { PlanosSanto::LocalFiles.outside_data!(record,@dir) }
  end
end
