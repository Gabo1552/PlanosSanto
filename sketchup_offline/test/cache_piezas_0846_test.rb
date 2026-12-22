# frozen_string_literal: true
# 0.8.46 (FUN-10, RB-10, RB-11, RB-04) en el controlador armado: Piezas y Herrajes reusan la última lectura del
# modelo mientras nada pueda haberla cambiado; el análisis desactualizado no recorre el modelo en cada transacción;
# cambiar la veta analiza una sola vez; Piezas funciona con miles de tornillos fuera del mueble.
# Dobles de la API (sin SketchUp): los observadores se disparan a mano.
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
  def self.start_timer(_delay,_repeat,&_block);1;end
  def self.stop_timer(_id);end
end
module Sketchup
  class << self;attr_accessor :cache_0846_model;end
  def self.active_model;cache_0846_model;end
end
require_relative '../build/planos_santo/offline'

# Counts full cutlist readings (the model walks) behind the controller.
module CutlistReadings
  class << self;attr_accessor :count;end
  def for_model(*args,**kw);CutlistReadings.count=(CutlistReadings.count || 0)+1;super;end
end
PlanosSanto::Cutlist.singleton_class.prepend(CutlistReadings)

module Cache0846
  def self.observe(model)
    observers=[]
    model.define_singleton_method(:add_observer) { |observer| observers << observer;true }
    model.define_singleton_method(:remove_observer) { |observer| observers.delete(observer);true }
    observers
  end
end

class CachePiezasTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.cache_0846_model=@model
    @observers=Cache0846.observe(@model)
    @controller=PlanosSanto::OfflineController.new
    dispatch('scan');dispatch('generate','ids'=>%w[1 2])
    CutlistReadings.count=0
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def commit;@observers.each { |observer| observer.onTransactionCommit(@model) if observer.respond_to?(:onTransactionCommit) };end
  def readings;CutlistReadings.count;end
  def window(name)
    document=@controller.instance_variable_get(:@session).document
    document['furniture'].map do |root|
      pieces=[];PlanosSanto::Exporter.each_node([root]) { |node| pieces << node if node['mesh'] }
      {'id'=>root['id'],'explosion'=>0.45,'zoom'=>1,'notes'=>[],
       'pieces'=>pieces.each_with_index.map { |node,index| {'id'=>node['id'],'name'=>index.zero? && root['id']=='1' ? name : node['name'],'code'=>format('P%02d',index+1)} }}
    end
  end

  def test_going_back_and_forth_between_piezas_and_herrajes_reads_the_model_once
    first=dispatch('cutlist')
    3.times { assert_equal first,dispatch('cutlist') }
    dispatch('hardware_status');dispatch('catalog_load');dispatch('material_extras');dispatch('piece_highlight_restore') rescue nil
    assert_equal first,dispatch('cutlist')
    assert_equal 1,readings,'Antes: una lectura completa por visita'
  end

  def test_actualizar_desde_el_modelo_always_reads_again
    dispatch('cutlist')
    dispatch('cutlist','fresh'=>true)
    assert_equal 2,readings
    dispatch('cutlist')
    assert_equal 2,readings,'La lectura forzada queda como la última'
  end

  def test_any_model_transaction_invalidates_even_one_made_by_the_window
    before=dispatch('cutlist')
    @model.materials[0].ocl_attributes=@model.materials[0].ocl_attributes.merge('std_thicknesses'=>'18mm;15mm')
    commit
    dispatch('cutlist')
    assert_equal 2,readings
    @controller.send(:without_model_watch) { commit }
    dispatch('cutlist')
    assert_equal 3,readings,'Una transacción con el aviso suspendido (pedido de la ventana) también cuenta'
    refute_nil before
  end

  # A painted face changes the analyzed geometry: Piezas must say so (as before), never show the cached list.
  def test_a_painted_face_after_the_reading_is_never_answered_with_the_cached_list
    dispatch('cutlist')
    board=@model.entities[0].definition.entities[0].definition
    board.entities[3].material=@model.materials[1]
    commit
    error=assert_raises(PlanosSanto::ExportError) { dispatch('cutlist') }
    assert_match(/cambió/,error.message)
    assert_equal 2,readings
  end

  def test_requests_that_may_write_drop_the_cached_reading
    dispatch('cutlist')
    dispatch('hardware_role','pieceIds'=>['1/11'],'role'=>'door')
    dispatch('cutlist')
    assert_equal 2,readings
  end

  def test_the_window_guide_is_part_of_the_key
    a=dispatch('cutlist','furniture'=>window('Lateral A'))
    b=dispatch('cutlist','furniture'=>window('Lateral B'))
    assert_equal 2,readings
    assert_equal a,dispatch('cutlist','furniture'=>window('Lateral A'))
    assert_equal b,dispatch('cutlist','furniture'=>window('Lateral B'))
    assert_equal 2,readings,'Las dos últimas lecturas quedan'
    dispatch('cutlist')
    assert_equal 3,readings,'Sin guía de la ventana es otra lectura (la de los cantos de Muebles)'
  end

  def test_library_files_and_model_attributes_are_part_of_the_key_even_without_a_transaction
    dispatch('cutlist')
    store=PlanosSanto::CatalogStore.new(directory:@dir)
    store.save([store.new_item('Melamina nueva','sheet')],store.read['revision'])
    dispatch('cutlist')
    assert_equal 2,readings,'La biblioteca cambió en otra ventana'
    @model.set_attribute(PlanosSanto::Workshop::DICT,PlanosSanto::Workshop::KEY,'{"rows":[]}')
    dispatch('cutlist')
    assert_equal 3,readings,'El borrador del pedido cambió sin que llegara una transacción'
    @model.selection << @model.entities[0]
    dispatch('cutlist')
    assert_equal 3,readings,'Elegir no cambia la lectura'
  end

  def test_a_new_analysis_or_generation_never_reuses_the_previous_reading
    dispatch('cutlist')
    dispatch('generate','ids'=>%w[1])
    result=dispatch('cutlist')
    assert_equal ['1'],result['furniture'].map { |f| f['id'] }
    dispatch('scan');dispatch('generate','ids'=>%w[1 2])
    dispatch('cutlist')
    assert_equal 3,readings
  end

  def test_without_an_observer_on_the_model_nothing_is_cached
    @controller.send(:unwatch_model!)
    dispatch('cutlist');dispatch('cutlist')
    assert_equal 2,readings
  end

  def test_a_change_while_reading_is_not_kept
    observers=@observers;model=@model
    hook=Module.new { define_method(:for_model) { |*args,**kw| result=super(*args,**kw);observers.each { |o| o.onTransactionCommit(model) if o.respond_to?(:onTransactionCommit) };result } }
    PlanosSanto::Cutlist.singleton_class.prepend(hook)
    begin
      dispatch('cutlist');dispatch('cutlist')
      assert_equal 2,readings
    ensure
      hook.send(:define_method,:for_model) { |*args,**kw| super(*args,**kw) }
    end
  end
end

# RB-10 en el controlador: con el análisis ya desactualizado, una transacción común no recorre el modelo.
class HuellaControladorTest < Minitest::Test
  class Dialog
    attr_reader :scripts
    def initialize;@scripts=[];end
    def execute_script(script);@scripts << script;end
  end
  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.cache_0846_model=@model
    @observers=Cache0846.observe(@model)
    @controller=PlanosSanto::OfflineController.new
    @controller.instance_variable_set(:@dialog,Dialog.new)
    @controller.dispatch('scan',{})
    @face=@model.entities[0].definition.entities[0].definition.entities[1]
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end
  def stale?;@controller.send(:analysis_state)['stale'];end

  def test_twenty_moves_after_the_first_change_walk_the_model_once
    walks=0
    original=@face.material
    real=PlanosSanto::ModelWatch.method(:fingerprint)
    PlanosSanto::ModelWatch.stub(:fingerprint,->(model) { walks+=1;real.call(model) }) do
      @face.material=@model.materials[2]
      20.times { @controller.model_watch_changed(['model']) }
      assert stale?
      assert_equal 1,walks,'Antes: 20 recorridos completos (uno por transacción)'
      @face.material=original
      @controller.model_watch_changed(%w[model undo])
      refute stale?,'Deshacer hasta el estado analizado lo vuelve a dar por vigente'
      assert_equal 2,walks
    end
  end

  def test_the_next_check_waits_in_proportion_to_the_last_walk
    watch=@controller.instance_variable_get(:@model_watch)
    PlanosSanto::ModelWatch.stub(:fingerprint,->(_model) { sleep(0.2);'otra' }) { @controller.model_watch_changed(['model']) }
    assert_operator watch.delay,:>=,0.8
    assert_operator watch.delay,:<=,PlanosSanto::ModelWatch::MAX_DELAY
  end
end

# RB-11: cambiar la veta analiza el modelo una vez después de escribir (antes dos: análisis y generación).
class VetaUnSoloAnalisisTest < Minitest::Test
  module TreeCounter
    class << self;attr_accessor :count;end
    def tree;TreeCounter.count=(TreeCounter.count || 0)+1;super;end
  end
  PlanosSanto::Exporter.prepend(TreeCounter)

  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.cache_0846_model=@model
    # Same board with grain from the library as piece_grain_controller_test.
    store=PlanosSanto::CatalogStore.new(directory:@dir)
    item=store.new_item('Roble de prueba','sheet');item.merge!('sku'=>'RP-19','supplier'=>'Prueba','thicknessMm'=>19.05,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>true)
    item=store.save([item],0)['items'][0]
    @model.materials[0].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(item))
    @controller=PlanosSanto::OfflineController.new
    @controller.dispatch('scan',{});@controller.dispatch('generate',{'ids'=>%w[1 2]})
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end

  def test_grain_change_walks_the_model_twice_instead_of_three_times_and_keeps_the_same_document
    left=@model.entities[0].entities[0]
    GrainDouble.enable_unique(left)
    before=@controller.instance_variable_get(:@session).document
    TreeCounter.count=0
    result=@controller.dispatch('piece_grain',{'ids'=>['1/11'],'mode'=>'rotate'})
    assert result['changed']
    assert_equal 2,TreeCounter.count,'Comprobación antes de escribir + un análisis después (antes 3)'
    after=@controller.instance_variable_get(:@session).document
    assert_equal before['furniture'].map { |f| f['id'] },after['furniture'].map { |f| f['id'] }
    assert_equal %w[1 2],after['exporter']['selectionPaths']
    fresh=PlanosSanto::NativeSession.new(@model);fresh.scan;fresh.generate(%w[1 2])
    assert_equal fresh.fingerprint,@controller.instance_variable_get(:@session).fingerprint,'Mismo documento que analizar y generar por separado'
  end
end
