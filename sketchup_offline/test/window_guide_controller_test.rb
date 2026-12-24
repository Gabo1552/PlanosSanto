# frozen_string_literal: true
# 0.8.42 (FUN-01): Piezas (`cutlist`), el paquete de obra (`obra_json`) y la maderera (`maderera_boards`) usan los
# nombres y códigos de la guía que muestra la ventana (`furniture`, lo mismo que se manda al guardar o al exportar el
# PDF), validada como al guardar. Sin ella siguen con la última guía guardada. Dobles de la API: NO es SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require_relative 'grain_double'
require_relative 'ocl_read_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file);true;end
end
module UI
  def self.savepanel(*_args);nil;end
end
module Sketchup
  class << self;attr_accessor :window_guide_model;end
  def self.active_model;window_guide_model;end
end
require_relative '../build/planos_santo/offline'

class WindowGuideControllerTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.window_guide_model=@model
    @controller=PlanosSanto::OfflineController.new
    dispatch('scan');dispatch('generate','ids'=>%w[1 2])
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def document;@controller.instance_variable_get(:@session).document;end

  # Las ediciones de la ventana (sketchup_offline/ui/guide.ts editsFor): cada pieza con nombre y código P01, P02…
  # rename: id de pieza → nombre nuevo; group: id de mueble → nombre de grupo editado; module: id de mueble → M01.
  def edits(rename: {},group: {},modules: {})
    document['furniture'].map do |root|
      pieces=[]
      PlanosSanto::Exporter.each_node([root]) { |node| pieces << node if node['mesh'] }
      edit={'id'=>root['id'],'explosion'=>0.45,'zoom'=>1,'notes'=>[],
            'pieces'=>pieces.each_with_index.map { |node,index| {'id'=>node['id'],'name'=>rename.fetch(node['id'],node['name']),'code'=>format('P%02d',index+1)} }}
      edit['groupName']=group[root['id']] if group.key?(root['id'])
      if modules.key?(root['id'])
        edit['naming']={'moduleCode'=>modules[root['id']],'bases'=>edit['pieces'].map { |piece| {'id'=>piece['id'],'base'=>piece['name']} }}
      end
      edit
    end
  end
  def rows(cutlist);cutlist['pieces'].flat_map { |piece| piece['ids'].each_with_index.map { |id,index| [id,piece['name'],piece['idCodes'][index],piece['furnitureName']] } }.sort;end
  def first_piece;edits.first['pieces'].first['id'];end

  def test_without_a_saved_guide_the_window_guide_brings_the_same_names_and_codes_as_the_pdf
    saved=dispatch('cutlist')
    assert_equal 'saved',saved['namesFrom']
    assert rows(saved).all? { |row| row[2]=='' },'Sin guía guardada el listado sale sin código (el hallazgo FUN-01)'
    live=dispatch('cutlist','furniture'=>edits(rename:{first_piece=>'Lateral izquierdo'},group:{'1'=>'Bajo Mesada M03'},modules:{'1'=>'M03'}))
    assert_equal 'window',live['namesFrom']
    found=rows(live)
    piece=found.find { |row| row[0]==first_piece }
    assert_equal ['Lateral izquierdo','M03·P01','Bajo Mesada M03'],piece[1..],'Nombre, código módulo·pieza y mueble de la ventana'
    other=found.find { |row| row[0].start_with?('2/') }
    assert_equal ['Base ajena','P01','Otro mueble'],other[1..],'Sin módulo, el código de pieza de la guía (P01), como el PDF'
    assert_equal ['Bajo Mesada M03','Otro mueble'],live['furniture'].map { |f| f['name'] }
    assert_equal 'saved',dispatch('cutlist')['namesFrom'],'Sin `furniture` sigue con la guía guardada'
  end

  def test_the_window_guide_wins_over_the_saved_one_and_nothing_is_written
    dispatch('save','furniture'=>edits(rename:{first_piece=>'Nombre guardado'}),'revision'=>0,'saveFile'=>false,'workCode'=>'')
    assert_equal 'Nombre guardado',rows(dispatch('cutlist')).find { |row| row[0]==first_piece }[1]
    before=@model.get_attribute('PlanosSanto','guide_v1');operations=@model.operations.length
    live=dispatch('cutlist','furniture'=>edits(rename:{first_piece=>'Nombre sin guardar'}))
    assert_equal ['Nombre sin guardar','P01'],rows(live).find { |row| row[0]==first_piece }[1..2]
    assert_equal before,@model.get_attribute('PlanosSanto','guide_v1'),'La guía de la ventana nunca se guarda'
    assert_equal operations,@model.operations.length,'Solo lectura'
  end

  def test_the_window_guide_is_validated_like_saving
    broken=edits;broken.first['pieces'].pop
    error=assert_raises(PlanosSanto::ExportError) { dispatch('cutlist','furniture'=>broken) }
    assert_match(/inconsistente/,error.message)
    empty=edits(rename:{first_piece=>'  '})
    assert_raises(PlanosSanto::ExportError) { dispatch('cutlist','furniture'=>empty) }
    dispatch('save','furniture'=>edits,'revision'=>1-1,'saveFile'=>false,'workCode'=>'')
    changed=edits;changed.first['pieces'].first['code']='P09'
    error=assert_raises(PlanosSanto::ExportError) { dispatch('cutlist','furniture'=>changed) }
    assert_match(/código de una pieza guardada/,error.message)
  end

  def test_obra_package_accepts_the_furniture_name_edited_in_the_window
    window=edits(group:{'1'=>'Bajo Mesada nuevo'})
    cutlist=dispatch('cutlist','furniture'=>window)
    package={'schema'=>'planos-santo.obra.v1','version'=>PlanosSanto::Release::VERSION,'modelo'=>cutlist['modelName'],'exportado'=>'2026-12-21T12:00:00.000Z','unidades'=>'mm',
             'muebles'=>document['furniture'].map do |root|
               name=cutlist['furniture'].find { |f| f['id']==root['id'] }['name'];piezas=[]
               PlanosSanto::Exporter.each_node([root]) do |node|
                 next unless node['mesh']
                 piezas << {'id'=>node['id'],'codigo'=>'','nombre'=>node['name'],'material'=>{'nombre'=>'Sin material','sku'=>nil,'color'=>nil},'medidas'=>[1,1,1],
                            'caja'=>node['metadata']['localBounds'],'transform'=>node['metadata']['worldTransform']}
               end
               {'id'=>root['id'],'nombre'=>name,'codigo'=>'','medidas'=>{'alto'=>1,'ancho'=>1,'profundidad'=>1},'piezas'=>piezas}
             end}
    assert_equal ['Bajo Mesada nuevo','Otro mueble'],package['muebles'].map { |m| m['nombre'] }
    error=assert_raises(PlanosSanto::ExportError) { dispatch('obra_json','json'=>JSON.generate(package),'modelName'=>'x') }
    assert_match(/cambió de nombre/,error.message,'Sin la guía de la ventana el nombre editado no corresponde')
    target=File.join(@dir,'paquete')
    result=UI.stub(:savepanel,lambda { |*_args| target }) { dispatch('obra_json','json'=>JSON.generate(package),'modelName'=>'x','furniture'=>window) }
    assert_equal "#{target}.obra.json",result['path']
  end

  def test_maderera_names_the_pieces_with_the_window_guide
    window=edits(rename:{first_piece=>'Lateral de la ventana'})
    saved=dispatch('maderera_boards')
    refute_equal 'Lateral de la ventana',saved['plan']['rows'].find { |row| row['id']==first_piece }['detail']
    live=dispatch('maderera_boards','furniture'=>window)
    assert_equal 'Lateral de la ventana',live['plan']['rows'].find { |row| row['id']==first_piece }['detail']
    @controller.instance_variable_set(:@dirty,true)
    assert dispatch('maderera_boards')['guideUnsaved'],'Sin la guía de la ventana se avisa que el TXT usa la guardada'
    assert_nil dispatch('maderera_boards','furniture'=>window)['guideUnsaved'],'Con ella el TXT ya usa lo que se ve'
    broken=edits;broken.first['pieces'].pop
    assert dispatch('maderera_boards','furniture'=>broken)['guideUnsaved'],'Una guía de la ventana inválida no frena la optimización'
  end

  # 0.8.56: lo mandado se recuerda solo si se guardó el TXT. Sin archivo SKP vale mientras el modelo siga abierto, pasa a su
  # archivo al guardarlo y no llega a otro modelo.
  def test_a_txt_is_remembered_only_when_saved_and_an_unsaved_model_keeps_it_until_it_has_a_file
    store=PlanosSanto::CatalogStore.new(directory:@dir)
    sheet=store.save([store.new_item('Melamina','sheet').merge('sku'=>'M','supplier'=>'Prueba','widthMm'=>1830,'lengthMm'=>2750,'grain'=>true)],0)['items'].first
    @model.materials[0].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(sheet));dispatch('scan');dispatch('generate','ids'=>%w[1 2])
    before=[Marshal.dump(@model.attributes),@model.operations.length];key=dispatch('maderera_boards')['boards'].first['key']
    export=->(target) { UI.stub(:savepanel,->(*_args) { target }) { dispatch('maderera_txt','key'=>key,'rotate'=>false) } }
    assert export.call(nil)['cancelled'];assert_equal 'none',dispatch('maderera_boards')['sent']['status'],'Cancelar no recuerda nada'
    assert_equal ['ok',true],export.call(File.join(@dir,'placa.txt'))['sent'].values_at('status','unsaved')
    kept=dispatch('maderera_boards')['sent'];assert_equal ['ok',true,1],[kept['status'],kept['unsaved'],kept['boards'].length]
    refute File.exist?(File.join(@dir,'pedidos'))
    @model.define_singleton_method(:path) { 'C:\\Obras\\Nueva.skp' }
    saved=dispatch('maderera_boards')['sent'];assert_equal ['ok',nil,kept['boards']],saved.values_at('status','unsaved','boards')
    assert_equal 1,Dir[File.join(@dir,'pedidos','*.json')].length
    assert_equal before,[Marshal.dump(@model.attributes),@model.operations.length],'Exportar no toca el modelo'
    @controller.instance_variable_set(:@unsaved_orders,{'model'=>@model,'record'=>{}});@controller.context_changed(@model,replaced:true)
    assert_nil @controller.instance_variable_get(:@unsaved_orders),'El mismo objeto con otro modelo adentro empieza de nuevo'
  end
end
