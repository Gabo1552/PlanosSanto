# frozen_string_literal: true
# Cobertura de ramas de GuideStore con dobles (fake_api + names_double). No abre SketchUp.
require 'minitest/autorun'
require 'minitest/mock'
require_relative 'names_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../session'
require_relative '../names'

class GuideStoreCoverageTest < Minitest::Test
  NOTE_ID='12345678-1234-4234-8234-123456789012'
  def setup
    @model=NamesFixture.model;@session=PlanosSanto::NativeSession.new(@model);@session.scan
    @document=@session.generate(['1'])['document'];@store=PlanosSanto::GuideStore.new(@model)
  end
  def edit
    {'id'=>'1','explosion'=>0.4,'zoom'=>1,'notes'=>[],
     'pieces'=>[{'id'=>'1/11','name'=>'Lateral','code'=>'P01'},{'id'=>'1/13/12','name'=>'Base','code'=>'P02'}]}
  end
  def note(extra={});{'id'=>NOTE_ID,'pieceId'=>'1/11','anchor'=>[1,1,1],'position'=>[100,100],'text'=>'Tapacanto a la vista'}.merge(extra);end
  def stored(guide);@model.attributes[[PlanosSanto::GuideStore::DICTIONARY,PlanosSanto::GuideStore::KEY]]=guide.is_a?(String) ? guide : JSON.generate(guide);end
  def guide(furniture=[edit]);{'version'=>1,'revision'=>3,'selection'=>['1'],'furniture'=>furniture};end
  def refuse_read(pattern);message=assert_raises(PlanosSanto::ExportError){@store.read}.message;assert_match(pattern,message);message;end
  def refuse_save(edits,pattern=//);message=assert_raises(PlanosSanto::ExportError){@store.save(@document,edits,@store.read['revision'])}.message;assert_match(pattern,message);message;end

  # --- Lectura defensiva -----------------------------------------------------
  def test_read_rejects_oversized_non_string_and_incompatible_root
    stored('x'*(PlanosSanto::GuideStore::LIMIT+1));refuse_read(/superan el límite/)
    @model.attributes[[PlanosSanto::GuideStore::DICTIONARY,PlanosSanto::GuideStore::KEY]]=42;refuse_read(/superan el límite/)
    stored(guide.merge('version'=>2));refuse_read(/formato incompatible/)
    stored(guide.merge('revision'=>-1));refuse_read(/formato incompatible/)
    stored(guide.merge('selection'=>['']));refuse_read(/selección guardada/)
    stored(guide.merge('workCode'=>'vf'));refuse_read(/dos o tres caracteres en mayúsculas/)
    stored(guide.merge('workCode'=>''));assert_equal '',@store.read['workCode'],'Obra vacía es válida'
  end
  def test_read_rejects_broken_pieces_codes_notes_and_duplicates
    f=edit;f['pieces']={};stored(guide([f]));refuse_read(/Listado guardado/)
    f=edit;f['pieces'][0]['code']='P00';stored(guide([f]));refuse_read(/Código guardado/)
    f=edit;f['pieces'][0]['code']='p01';stored(guide([f]));refuse_read(/Código guardado/)
    f=edit;f['pieces'][1]['code']='P01';stored(guide([f]));refuse_read(/repetidos/)
    f=edit;f['notes']=[note,note];stored(guide([f]));refuse_read(/Notas guardadas repetidas/)
    stored(guide([edit,edit]));refuse_read(/Muebles guardados repetidos/)
    f=edit;f['pieces'][0]['name']="Lateral\u0007";stored(guide([f]));refuse_read(/caracteres de control/)
    f=edit;f['pieces'][0]['name']='   ';stored(guide([f]));refuse_read(/vacío o es demasiado largo/)
  end
  def test_keys_report_missing_and_unknown_fields_trimmed_to_eight
    f=edit;f.delete('zoom');(1..10).each { |i| f["campo#{i}"]=i };stored(guide([f]))
    message=refuse_read(/Faltan campos: "zoom"\. Campos no permitidos: /)
    assert_includes message,'"campo8"';refute_includes message,'"campo9"'
    stored(guide([[1,2]]));refuse_read(/se esperaba un objeto/)
  end

  # --- Notas -----------------------------------------------------------------
  def test_note_format_id_anchor_and_position_bounds
    f=edit;f['notes']=[note('id'=>'no-uuid')];stored(guide([f]));refuse_read(/Identificador de nota/)
    f=edit;f['notes']=[note('anchor'=>[1,1])];stored(guide([f]));refuse_read(/Ancla inválida/)
    @model.attributes.clear
    [{'anchor'=>[1,1]},{'anchor'=>[1,1,Float::NAN]},{'position'=>[100]},{'position'=>[15,100]},{'position'=>[100,529]},{'text'=>'x'*201},{'pieceId'=>''}].each do |bad|
      f=edit;f['notes']=[note(bad)];refuse_save([f])
    end
    f=edit;f['notes']=[note('id'=>NOTE_ID.upcase)];assert @store.save(@document,[f],0),'UUID en mayúsculas es válido'
  end
  def test_note_anchor_outside_piece_and_orphan_note_rules
    f=edit;f['notes']=[note('anchor'=>[700,1,1])];refuse_save([f],/quedó fuera de P01 Lateral/)
    f=edit;f['notes']=[note('anchor'=>[609.65,406.45,19.1])];saved=@store.save(@document,[f],0)
    assert_equal [609.65,406.45,19.1],saved['furniture'][0]['notes'][0]['anchor'],'Tolerancia de 0,1 mm en el borde'
    orphan=note('pieceId'=>'1/99','anchor'=>[5,5,5])
    f=edit;f['notes']=[orphan];refuse_save([f],/pieza inexistente/)
    f=edit;f['notes']=[note,note];refuse_save([f],/notas repetidas/)
    f=edit;f['notes']=Array.new(41) { note };refuse_save([f],/40 notas/)
  end

  # --- Guardado --------------------------------------------------------------
  def test_save_rejects_stale_revision_and_edits_that_do_not_match_document
    assert_match(/cambió en SketchUp/,assert_raises(PlanosSanto::ExportError){@store.save(@document,[edit],7)}.message)
    refuse_save([],/inconsistente/)
    refuse_save([edit.merge('id'=>'2')],/inconsistente/)
    f=edit;f['pieces'].pop;refuse_save([f],/piezas inconsistente/)
    f=edit;f['pieces'][1]['code']='P01';refuse_save([f],/códigos de pieza repetidos/)
    f=edit;f['pieces'][1]['code']='X2';refuse_save([f],/Identificador de pieza/)
    f=edit;f['groupName']='';refuse_save([f],/vacío/)
    f=edit;f['explosion']=1.01;refuse_save([f],/fuera de rango/)
    assert_empty @model.operations
  end
  def test_saved_codes_are_immutable_and_unicode_names_roundtrip
    f=edit;f['pieces'][0]['name']='Cajón ñandú — frente';@store.save(@document,[f],0)
    assert_equal 'Cajón ñandú — frente',PlanosSanto::GuideStore.new(@model).read['furniture'][0]['pieces'][0]['name']
    f=edit;f['pieces'][0]['code']='P03';refuse_save([f],/No se puede cambiar el código/)
  end
  def test_save_operation_failures_abort_or_never_start
    @model.define_singleton_method(:start_operation) { |*_| false }
    refuse_save([edit],/No se pudo iniciar/);refute @model.operations.any? { |op| op[0]==:abort }
    model=NamesFixture.model;session=PlanosSanto::NativeSession.new(model);session.scan;doc=session.generate(['1'])['document']
    model.define_singleton_method(:commit_operation) { @operations << [:commit];false }
    store=PlanosSanto::GuideStore.new(model)
    assert_raises(PlanosSanto::ExportError){store.save(doc,[edit],0)}
    assert_equal :abort,model.operations.last[0];assert_nil model.get_attribute('PlanosSanto','guide_v1')
    model=NamesFixture.model;store=PlanosSanto::GuideStore.new(model)
    assert_raises(RuntimeError){store.save(doc,[edit],0) { raise 'bloque sintético' }}
    assert_equal :abort,model.operations.last[0]
  end
  def test_save_size_limit_and_furniture_limit
    big=Array.new(PlanosSanto::GuideStore::MAX_FURNITURE) { |i| edit.merge('id'=>"otro-#{i}") }
    stored(guide(big).merge('revision'=>0,'selection'=>[]))
    refuse_save([edit],/500 muebles/)
    @model.attributes.clear
    @store.stub(:validate,[edit.merge('pieces'=>[{'id'=>'1/11','name'=>'L','code'=>'P01'}],'filler'=>'x'*(PlanosSanto::GuideStore::LIMIT+1))]) do
      refuse_save([edit],/superan 5 MB/)
    end
    assert_empty @model.operations
  end
  def test_more_than_the_old_100_furniture_limit_saves
    big=Array.new(150) { |i| edit.merge('id'=>"otro-#{i}") }
    stored(guide(big).merge('revision'=>0,'selection'=>[]))
    saved=@store.save(@document,[edit],0)
    assert_equal 151,saved['furniture'].length
    assert_equal 151,@store.read['furniture'].length
  end
  def test_work_code_inherits_and_explicit_empty_clears
    @store.save(@document,[edit],0,work_code:'VF')
    assert_equal 'VF',@store.save(@document,[edit],1)['workCode'],'Sin obra explícita se hereda'
    assert_equal '',@store.save(@document,[edit],2,work_code:'')['workCode']
    assert_raises(PlanosSanto::ExportError){@store.save(@document,[edit],3,work_code:'M01')}
    assert_raises(PlanosSanto::ExportError){@store.save(@document,[edit],3,work_code:'1VF')}
  end

  # --- Presentación / guía A4 con piezas ocultas ------------------------------
  def test_a4_guide_with_hidden_pieces_validates_mode_camera_and_observations
    base={'mode'=>'both','hiddenPieceIds'=>['1/13/12'],'sharedCamera'=>true,'observations'=>"Ver nota\ncanto 2 mm"}
    f=edit;f['presentation']={'guide'=>base,'compact'=>true};saved=@store.save(@document,[f],0)
    assert_equal ['1/13/12'],saved['furniture'][0]['presentation']['guide']['hiddenPieceIds']
    # 0.8.47: «Exterior + interior» elegido a propósito se guarda con su marca, y solo como true.
    f=edit;f['presentation']={'guide'=>base.merge('modeChosen'=>true)};saved=@store.save(@document,[f],1)
    assert_equal true,saved['furniture'][0]['presentation']['guide']['modeChosen']
    [{'modeChosen'=>false},{'modeChosen'=>'si'},{'mode'=>'lateral'},{'sharedCamera'=>nil},{'hiddenPieceIds'=>['1/99']},{'hiddenPieceIds'=>['1/11','1/11']},{'observations'=>'x'*2001},{'observations'=>"a\u0001"}].each do |bad|
      f=edit;f['presentation']={'guide'=>base.merge(bad)};refute_nil refuse_save([f])
    end
    [{'hideIds'=>'si'},{'compact'=>1},{'cameras'=>{'front'=>{'yaw'=>0,'pitch'=>5}}},{'cameras'=>{'top'=>{'yaw'=>0,'pitch'=>30}}}].each do |bad|
      f=edit;f['presentation']=bad;refute_nil refuse_save([f])
    end
  end
  def test_hidden_furniture_keeps_its_guide_and_inherited_hidden_pieces_are_pruned
    @model.entities[0].hidden=true;@session.scan;@document=@session.generate(['1'])['document']
    f=edit;f['presentation']={'guide'=>{'mode'=>'interior','hiddenPieceIds'=>['1/11','1/13/12'],'sharedCamera'=>false,'observations'=>''}}
    f['hiddenDimensions']=[{'pieceId'=>'1/11','role'=>'largo'}];@store.save(@document,[f],0)
    assert_equal ['1'],@store.read['selection'],'Un mueble oculto sigue en la guía'
    @model.entities[0].entities.delete_at(0);@session.scan;@document=@session.generate(['1'])['document']
    f=edit;f['pieces']=[{'id'=>'1/13/12','name'=>'Base','code'=>'P02'}];saved=@store.save(@document,[f],1)
    assert_equal ['1/13/12'],saved['furniture'][0]['presentation']['guide']['hiddenPieceIds']
    assert_equal [],saved['furniture'][0]['hiddenDimensions'],'Cotas ocultas heredadas de piezas borradas se descartan'
  end
  def test_dimension_offsets_and_hidden_dimensions_validation
    row={'pieceId'=>'1/11','role'=>'largo','view'=>'front','offset'=>[0.1,-0.1]}
    [{'view'=>'top'},{'offset'=>[0.1]},{'offset'=>[2,0]},{'pieceId'=>'1/99'}].each do |bad|
      f=edit;f['presentation']={'dimensionOffsets'=>[row.merge(bad)]};refute_nil refuse_save([f])
    end
    f=edit;f['presentation']={'dimensionOffsets'=>[row,row]};refuse_save([f],/duplicadas/)
    f=edit;f['presentation']={'dimensionOffsets'=>{}};refuse_save([f],/posiciones de cotas/)
    f=edit;f['hiddenDimensions']=[{'pieceId'=>'1/11','role'=>'espesor'}];refuse_save([f],/desconocida/)
    f=edit;f['hiddenDimensions']=[{'pieceId'=>'1/11','role'=>'largo'}]*2;refuse_save([f],/repetidas/)
    f=edit;f['hiddenDimensions']='todas';refuse_save([f],/inválido/)
  end
  # --- Cotas (0.8.31): totales por defecto, cotas de pieza mostradas a mano --------------------------
  # Campos que acepta la lectura de versiones anteriores a 0.8.31 (keys! de GuideStore#read hasta 0.8.30).
  PRE_0831_FURNITURE_KEYS=%w[id explosion zoom pieces notes hiddenDimensions presentation naming groupIdentical].freeze
  def display;{'shownPieces'=>[{'pieceId'=>'1/11','role'=>'largo'}],'hiddenTotals'=>['profundidad'],'totalOffsets'=>[{'total'=>'ancho','view'=>'front','offset'=>[0.05,-0.02]}]};end
  def test_dimension_display_is_stored_normalized_and_read_back
    f=edit;f['hiddenDimensions']=[{'pieceId'=>'1/13/12','role'=>'ancho'}];f['dimensionDisplay']=display.merge('hiddenTotals'=>[])
    saved=@store.save(@document,[f],0)['furniture'][0]
    assert_equal({'shownPieces'=>display['shownPieces'],'totalOffsets'=>display['totalOffsets']},saved['dimensionDisplay'],'Las listas vacías no se guardan')
    assert_equal [{'pieceId'=>'1/13/12','role'=>'ancho'}],saved['hiddenDimensions'],'hiddenDimensions queda como estaba'
    assert_equal saved,@store.read['furniture'][0]
    f=edit;f['hiddenDimensions']=saved['hiddenDimensions'];f['dimensionDisplay']={'shownPieces'=>[],'hiddenTotals'=>[],'totalOffsets'=>[]}
    cleared=@store.save(@document,[f],1)['furniture'][0]
    refute cleared.key?('dimensionDisplay'),'Volver al default borra el campo: la guía sigue abriendo en versiones anteriores'
    assert_empty cleared.keys-PRE_0831_FURNITURE_KEYS
    assert_equal [{'pieceId'=>'1/13/12','role'=>'ancho'}],cleared['hiddenDimensions']
  end
  def test_old_guide_without_dimension_display_reads_and_saves_without_gaining_fields
    old=edit;old['hiddenDimensions']=[{'pieceId'=>'1/11','role'=>'largo'}];stored(guide([old]))
    assert_equal old,@store.read['furniture'][0],'Una guía anterior abre igual'
    saved=@store.save(@document,[old],3)['furniture'][0]
    refute saved.key?('dimensionDisplay');assert_equal [{'pieceId'=>'1/11','role'=>'largo'}],saved['hiddenDimensions']
    assert_empty saved.keys-PRE_0831_FURNITURE_KEYS
  end
  def test_dimension_display_omitted_in_an_edit_keeps_the_stored_one_without_deleted_pieces
    f=edit;f['dimensionDisplay']={'shownPieces'=>[{'pieceId'=>'1/11','role'=>'largo'},{'pieceId'=>'1/13/12','role'=>'ancho'}],'hiddenTotals'=>['alto']}
    @store.save(@document,[f],0)
    assert_equal f['dimensionDisplay'],@store.save(@document,[edit],1)['furniture'][0]['dimensionDisplay']
    @model.entities[0].entities.delete_at(0);@session.scan;@document=@session.generate(['1'])['document']
    f=edit;f['pieces']=[{'id'=>'1/13/12','name'=>'Base','code'=>'P02'}]
    assert_equal({'shownPieces'=>[{'pieceId'=>'1/13/12','role'=>'ancho'}],'hiddenTotals'=>['alto']},@store.save(@document,[f],2)['furniture'][0]['dimensionDisplay'])
    f=edit;f['pieces']=[{'id'=>'1/13/12','name'=>'Base','code'=>'P02'}];f['dimensionDisplay']={'shownPieces'=>[{'pieceId'=>'1/11','role'=>'largo'}]}
    refuse_save([f],/Cota mostrada desconocida/)
  end
  def test_dimension_display_validation_on_save_and_read
    [->(d){d['otro']=true},->(d){d['shownPieces'][0]['role']='espesor'},->(d){d['shownPieces'][0]['pieceId']='1/99'},->(d){d['shownPieces']*=2},
     ->(d){d['shownPieces']='todas'},->(d){d['shownPieces'][0]['extra']=1},->(d){d['hiddenTotals']=['espesor']},->(d){d['hiddenTotals']=%w[alto alto]},
     ->(d){d['hiddenTotals']=%w[alto ancho profundidad alto]},->(d){d['hiddenTotals']='alto'},->(d){d['totalOffsets'][0]['view']='top'},
     ->(d){d['totalOffsets'][0]['total']='largo'},->(d){d['totalOffsets'][0]['offset']=[2,0]},->(d){d['totalOffsets'][0]['offset']=[0.1]},
     ->(d){d['totalOffsets']*=2},->(d){d['totalOffsets'][0]['pieceId']='1/11'}].each do |change|
      d=Marshal.load(Marshal.dump(display));change.call(d)
      f=edit;f['dimensionDisplay']=d;refute_nil refuse_save([f])
      f=edit;f['dimensionDisplay']=d;stored(guide([f]));refute_nil refuse_read(//)
      @model.attributes.clear
    end
    f=edit;f['dimensionDisplay']=[];refuse_save([f],/cotas del mueble/)
    f=edit;f['dimensionDisplay']=display;stored(guide([f]));assert_equal display,@store.read['furniture'][0]['dimensionDisplay']
  end
  # --- Herrajes agregados a mano (0.8.41) ------------------------------------------------------------
  # Campos que acepta la lectura de versiones anteriores a 0.8.41 (keys! de GuideStore#read hasta 0.8.40).
  PRE_0841_FURNITURE_KEYS=%w[id explosion zoom pieces notes hiddenDimensions dimensionDisplay presentation naming groupIdentical].freeze
  def manual;[{'id'=>'h1','name'=>'Bisagra codo 0','quantity'=>4,'catalogId'=>'ficha-bisagra'},{'id'=>'h2','name'=>'Tornillo 4x16','quantity'=>24}];end
  def test_manual_hardware_is_stored_read_back_and_cleared_without_leaving_the_field
    f=edit;f['hardware']=manual;saved=@store.save(@document,[f],0)['furniture'][0]
    assert_equal manual,saved['hardware'];assert_equal saved,@store.read['furniture'][0]
    assert_equal manual,@store.save(@document,[edit],1)['furniture'][0]['hardware'],'Una edición sin el campo conserva lo guardado'
    f=edit;f['hardware']=[];cleared=@store.save(@document,[f],2)['furniture'][0]
    refute cleared.key?('hardware'),'Sin herrajes agregados no se guarda el campo: la guía sigue abriendo en versiones anteriores'
    assert_empty cleared.keys-PRE_0841_FURNITURE_KEYS
    refute @store.save(@document,[edit],3)['furniture'][0].key?('hardware'),'Lo borrado no vuelve'
  end
  def test_old_guide_without_manual_hardware_reads_and_saves_without_gaining_the_field
    old=edit;old['hiddenDimensions']=[{'pieceId'=>'1/11','role'=>'largo'}];old['dimensionDisplay']=display;old['groupIdentical']=false;stored(guide([old]))
    assert_equal old,@store.read['furniture'][0],'Una guía anterior abre igual'
    saved=@store.save(@document,[old],3)['furniture'][0]
    refute saved.key?('hardware');assert_empty saved.keys-PRE_0841_FURNITURE_KEYS
    assert_equal old,saved
  end
  def test_manual_hardware_validation_on_save_and_read
    [->(h){h[0]['quantity']=0},->(h){h[0]['quantity']=1.5},->(h){h[0]['quantity']=10_000},->(h){h[0]['quantity']='4'},->(h){h[0]['name']=''},
     ->(h){h[0]['name']='x'*161},->(h){h[0]['name']="Bisagra\u0001"},->(h){h[0]['id']='mal id'},->(h){h[0]['id']=7},->(h){h[1]['id']='h1'},
     ->(h){h[0]['extra']=true},->(h){h[0].delete('quantity')},->(h){h[0]['catalogId']=''},->(h){h.concat(Array.new(29) { |i| {'id'=>"x#{i}",'name'=>'Tornillo','quantity'=>1} })}].each do |change|
      h=Marshal.load(Marshal.dump(manual));change.call(h)
      f=edit;f['hardware']=h;refute_nil refuse_save([f])
      f=edit;f['hardware']=h;stored(guide([f]));refute_nil refuse_read(//)
      @model.attributes.clear
    end
    f=edit;f['hardware']={};refuse_save([f],/Herrajes agregados inválidos/)
    long=Marshal.load(Marshal.dump(manual));long[0]['name']='B'*160
    f=edit;f['hardware']=long;assert_equal 'B'*160,@store.save(@document,[f],0)['furniture'][0]['hardware'][0]['name'],'Una ficha de la biblioteca con nombre de hasta 160 caracteres se guarda'
    @model.attributes.clear
    f=edit;f['hardware']=manual+Array.new(28) { |i| {'id'=>"x#{i}",'name'=>'Tornillo','quantity'=>1} };assert_equal 30,@store.save(@document,[f],0)['furniture'][0]['hardware'].length
  end
  # --- Puertas y frentes sin tirador (0.8.55) ---------------------------------------------------------
  # Campos que acepta la lectura de 0.8.53 y 0.8.54.
  PRE_0855_FURNITURE_KEYS=(PRE_0841_FURNITURE_KEYS+%w[hardware lastCode]).freeze
  def test_without_handle_is_stored_inherited_and_cleared_without_leaving_the_field
    f=edit;f['withoutHandle']=['1/11'];saved=@store.save(@document,[f],0)['furniture'][0]
    assert_equal ['1/11'],saved['withoutHandle'];assert_equal saved,@store.read['furniture'][0]
    assert_equal ['withoutHandle'],saved.keys-PRE_0855_FURNITURE_KEYS,'Solo una guía que lo usa lleva el campo nuevo'
    assert_equal ['1/11'],@store.save(@document,[edit],1)['furniture'][0]['withoutHandle'],'Una edición sin el campo conserva lo guardado'
    f=edit;f['withoutHandle']=[];cleared=@store.save(@document,[f],2)['furniture'][0]
    assert_empty cleared.keys-PRE_0855_FURNITURE_KEYS,'Vacío no se guarda: la guía vuelve a abrirse en versiones anteriores'
    refute @store.save(@document,[edit],3)['furniture'][0].key?('withoutHandle')
  end
  def test_without_handle_of_a_deleted_piece_leaves_with_it_and_an_old_guide_does_not_change
    old=edit;old['pieces'] << {'id'=>'1/99','name'=>'Puerta','code'=>'P03'};old['withoutHandle']=['1/99'];stored(guide([old]))
    refute @store.save(@document,[edit],3)['furniture'][0].key?('withoutHandle')
    stored(guide);assert_equal edit,@store.save(@document,[edit],3)['furniture'][0]
  end
  def test_without_handle_validation_on_save_and_read
    ['1/11',{},[7],['1/99'],['1/11','1/11'],nil].each do |bad|
      f=edit;f['withoutHandle']=bad;refuse_save([f],/sin tirador inválido/)
      stored(guide([f]));before=@model.attributes.dup;refuse_read(/sin tirador inválido/);assert_equal before,@model.attributes
      @model.attributes.clear
    end
  end
  # --- Estantes regulables (0.8.57) -------------------------------------------------------------------
  PRE_0857_FURNITURE_KEYS=(PRE_0855_FURNITURE_KEYS+%w[withoutHandle]).freeze
  def shelf_holes(**own)
    base={'stepMm'=>32,'edgeMm'=>37,'diameterMm'=>5,'depthMm'=>10,'shelves'=>[{'pieceId'=>'1/11','up'=>2,'down'=>2}]}
    own.each { |key,value| base[key.to_s]=value };base
  end
  def test_shelf_holes_are_stored_inherited_and_cleared_without_leaving_the_field
    f=edit;f['shelfHoles']=shelf_holes;saved=@store.save(@document,[f],0)['furniture'][0]
    assert_equal shelf_holes,saved['shelfHoles'];assert_equal saved,@store.read['furniture'][0]
    assert_equal ['shelfHoles'],saved.keys-PRE_0857_FURNITURE_KEYS,'Solo una guía que lo usa lleva el campo nuevo'
    assert_equal shelf_holes,@store.save(@document,[edit],1)['furniture'][0]['shelfHoles'],'Una edición sin el campo conserva lo guardado'
    f=edit;f['shelfHoles']=shelf_holes(shelves:[]);cleared=@store.save(@document,[f],2)['furniture'][0]
    assert_empty cleared.keys-PRE_0857_FURNITURE_KEYS,'Sin estantes no se guarda: la guía vuelve a abrirse en versiones anteriores'
    refute @store.save(@document,[edit],3)['furniture'][0].key?('shelfHoles')
  end
  def test_shelf_holes_of_a_deleted_shelf_leave_with_it
    gone={'pieceId'=>'1/99','up'=>1,'down'=>0}
    old=edit;old['pieces'] << {'id'=>'1/99','name'=>'Estante','code'=>'P03'};old['shelfHoles']=shelf_holes(shelves:[gone]);stored(guide([old]))
    refute @store.save(@document,[edit],3)['furniture'][0].key?('shelfHoles')
    old['shelfHoles']=shelf_holes(shelves:[gone,{'pieceId'=>'1/11','up'=>0,'down'=>4}]);stored(guide([old]))
    assert_equal [{'pieceId'=>'1/11','up'=>0,'down'=>4}],@store.save(@document,[edit],3)['furniture'][0]['shelfHoles']['shelves']
  end
  def test_shelf_holes_validation_on_save_and_read
    row=->(**own) { [{'pieceId'=>'1/11','up'=>2,'down'=>2}.merge(own.to_h { |key,value| [key.to_s,value] })] }
    [[shelf_holes(stepMm:9),/Medida de agujeros/],[shelf_holes(depthMm:'10'),/Medida de agujeros/],[shelf_holes(edgeMm:nil),/Medida de agujeros/],[shelf_holes(diameterMm:13),/Medida de agujeros/],
     [shelf_holes(shelves:{}),/regulables inválido/],[shelf_holes(shelves:row.call(pieceId:'1/99')),/regulables inválido/],[shelf_holes(shelves:row.call+row.call),/regulables inválido/],
     [shelf_holes(shelves:row.call(up:21)),/Cantidad de agujeros/],[shelf_holes(shelves:row.call(down:1.5)),/Cantidad de agujeros/],[shelf_holes(shelves:row.call(down:-1)),/Cantidad de agujeros/],
     [shelf_holes(otro:1),/Formato incompatible/],[[],/Formato incompatible/],[nil,/Formato incompatible/]].each do |bad,message|
      f=edit;f['shelfHoles']=bad;refuse_save([f],message)
      stored(guide([f]));before=@model.attributes.dup;refuse_read(message);assert_equal before,@model.attributes
      @model.attributes.clear
    end
  end
  # 0.9.3: la regla del hueco, con lo cambiado a mano por estante. Las dos formas se guardan; nunca mezcladas.
  def ruled_shelf_holes(row={},**own)
    base={'rule'=>'middle','stepMm'=>64,'diameterMm'=>5,'depthMm'=>10,'shelves'=>[{'pieceId'=>'1/11'}.merge(row)]}
    own.each { |key,value| base[key.to_s]=value };base
  end
  def test_ruled_shelf_holes_are_stored_as_sent_and_inherited
    [{},{'edgeMm'=>37.5},{'heights'=>[300,500.5],'gap'=>[18,882]},{'edgeMm'=>63,'heights'=>[0],'gap'=>[0,10_000]}].each_with_index do |row,index|
      f=edit;f['shelfHoles']=ruled_shelf_holes(row);saved=@store.save(@document,[f],2*index)['furniture'][0]
      assert_equal ruled_shelf_holes(row),saved['shelfHoles'];assert_equal saved,@store.read['furniture'][0]
      assert_equal ruled_shelf_holes(row),@store.save(@document,[edit],2*index+1)['furniture'][0]['shelfHoles']
    end
  end
  def test_ruled_shelf_holes_validation_on_save_and_read
    hand=->(heights,gap=[18,882]) { ruled_shelf_holes({'heights'=>heights,'gap'=>gap}) }
    [[ruled_shelf_holes(rule:'otra'),/desconocido/],[ruled_shelf_holes(rule:nil),/desconocido/],[ruled_shelf_holes(edgeMm:50),/Formato incompatible/],[ruled_shelf_holes(stepMm:201),/Medida de agujeros/],
     [ruled_shelf_holes({'up'=>2,'down'=>2}),/Formato incompatible/],[shelf_holes(shelves:[{'pieceId'=>'1/11','up'=>2,'down'=>2,'heights'=>[1],'gap'=>[0,1]}]),/Formato incompatible/],
     [ruled_shelf_holes({'edgeMm'=>9}),/Medida de agujeros/],[ruled_shelf_holes({'edgeMm'=>'50'}),/Medida de agujeros/],[ruled_shelf_holes({'pieceId'=>'1/99'}),/regulables inválido/],
     [hand.call([]),/Altura de estante/],[hand.call([1]*401),/Altura de estante/],[hand.call([-1]),/Altura de estante/],[hand.call([10_001]),/Altura de estante/],[hand.call(['300']),/Altura de estante/],[hand.call({}),/Altura de estante/],
     [hand.call([300],[18]),/Altura de estante/],[hand.call([300],nil),/Altura de estante/],[ruled_shelf_holes({'heights'=>[300]}),/Altura de estante/],[ruled_shelf_holes({'gap'=>[18,882]}),/Altura de estante/]].each do |bad,message|
      f=edit;f['shelfHoles']=bad;refuse_save([f],message)
      stored(guide([f]));before=@model.attributes.dup;refuse_read(message);assert_equal before,@model.attributes
      @model.attributes.clear
    end
  end
  # 0.8.61: agujeros de bisagras, con la misma regla que los estantes: solo lo usa la guía que los tiene.
  def test_hinge_holes_are_stored_inherited_and_cleared_without_leaving_the_field
    rows=[{'pieceId'=>'1/11','side'=>'left','heights'=>[100,350.5]},{'pieceId'=>'1/13/12','side'=>'right'}]
    f=edit;f['hingeHoles']=rows;saved=@store.save(@document,[f],0)['furniture'][0]
    assert_equal rows,saved['hingeHoles'];assert_equal saved,@store.read['furniture'][0]
    assert_equal ['hingeHoles'],saved.keys-PRE_0857_FURNITURE_KEYS-%w[shelfHoles]
    assert_equal rows,@store.save(@document,[edit],1)['furniture'][0]['hingeHoles'],'Una edición sin el campo conserva lo guardado'
    f=edit;f['hingeHoles']=[];refute @store.save(@document,[f],2)['furniture'][0].key?('hingeHoles'),'Vacío no se guarda: abre en versiones anteriores'
    refute @store.save(@document,[edit],3)['furniture'][0].key?('hingeHoles')
  end
  def test_hinge_holes_of_a_deleted_door_leave_with_it
    gone={'pieceId'=>'1/99','side'=>'left','heights'=>[100]};kept={'pieceId'=>'1/11','side'=>'right'}
    old=edit;old['pieces'] << {'id'=>'1/99','name'=>'Puerta','code'=>'P03'};old['hingeHoles']=[gone,kept];stored(guide([old]))
    assert_equal [kept],@store.save(@document,[edit],3)['furniture'][0]['hingeHoles']
    old['hingeHoles']=[gone];stored(guide([old]));refute @store.save(@document,[edit],3)['furniture'][0].key?('hingeHoles')
  end
  def test_hinge_holes_validation_on_save_and_read
    row=->(**own) { {'pieceId'=>'1/11','side'=>'left','heights'=>[100]}.merge(own.to_h { |key,value| [key.to_s,value] }) }
    [[{},/bisagras inválido/],[nil,/bisagras inválido/],[[row.call(pieceId:'1/99')],/bisagras inválido/],[[row.call(side:'arriba')],/bisagras inválido/],[[row.call,row.call],/bisagras inválido/],
     [[row.call(heights:[])],/Altura de bisagra/],[[row.call(heights:nil)],/Altura de bisagra/],[[row.call(heights:['100'])],/Altura de bisagra/],[[row.call(heights:[-1])],/Altura de bisagra/],
     [[row.call(heights:[10_001])],/Altura de bisagra/],[[row.call(heights:[100]*21)],/Altura de bisagra/],[[row.call(otro:1)],/Formato incompatible/]].each do |bad,message|
      f=edit;f['hingeHoles']=bad;refute_save_and_read(f,message)
    end
  end
  def refute_save_and_read(f,message)
    refuse_save([f],message);stored(guide([f]));before=@model.attributes.dup;refuse_read(message);assert_equal before,@model.attributes
    @model.attributes.clear
  end
  def test_naming_reference_reviews_module_and_bases
    naming={'moduleCode'=>'M01','bases'=>[{'id'=>'1/11','base'=>'Lateral'},{'id'=>'1/13/12','base'=>'Base'}],
            'reference'=>{'upAxis'=>2,'frontAxis'=>1,'frontSign'=>-1,'confirmed'=>true,'upSign'=>1},
            'reviews'=>[{'id'=>'1/11','proposed'=>'Lateral izq.','base'=>'Lateral'}]}
    f=edit;f['naming']=naming;assert @store.save(@document,[f],0)
    [->(n){n['reference']['upSign']=0},->(n){n['reference']['frontAxis']=2},->(n){n['reference']['upAxis']=1.0},->(n){n['reviews']=[n['reviews'][0]]*2},
     ->(n){n['reviews'][0]['id']='1/99'},->(n){n['moduleCode']='01'},->(n){n['bases'].pop},->(n){n['bases'][0]['base']=''},->(n){n['reviews']='x'}].each do |change|
      n=Marshal.load(Marshal.dump(naming));change.call(n);f=edit;f['naming']=n;refute_nil refuse_save([f])
    end
    f=edit;f['naming']=naming.merge('moduleCode'=>'');assert @store.save(@document,[f],1),'Módulo vacío permitido'
    f=edit;f['groupIdentical']='si';refuse_save([f],/Agrupación/)
  end
end
