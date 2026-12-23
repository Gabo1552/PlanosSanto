# frozen_string_literal: true
# Acción `piece_grain` del controlador (0.8.26) sobre el paquete armado, con dobles de la API: bloqueos como
# los de pintar, una sola operación, el listado de Piezas leído de nuevo y el aviso de análisis desactualizado.
# Simulado: NO es SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require_relative 'grain_double'
require_relative 'ocl_read_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file);true;end
end
module Sketchup
  class << self;attr_accessor :grain_model;end
  def self.active_model;grain_model;end
end
require_relative '../build/planos_santo/offline'

class PieceGrainControllerTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.grain_model=@model
    @store=PlanosSanto::CatalogStore.new(directory:@dir)
    item=@store.new_item('Roble Jade','sheet');item.merge!('sku'=>'RJ-19','supplier'=>'Prueba','thicknessMm'=>19.05,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>true)
    @item=@store.save([item],0)['items'][0]
    @board=@model.materials[0];@board.planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(@item))
    @left=@model.entities[0].entities[0]
    @controller=PlanosSanto::OfflineController.new
    @stale=[];stale=@stale;@controller.define_singleton_method(:publish_analysis_state) { stale << analysis_state }
    dispatch('scan');dispatch('generate','ids'=>%w[1 2])
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def row(name);dispatch('cutlist')['pieces'].find { |piece| piece['name']==name };end
  def grain_error(data={'ids'=>['1/11'],'mode'=>'rotate'});assert_raises(PlanosSanto::ExportError) { dispatch('piece_grain',data) }.message;end

  def test_rotates_a_row_in_one_operation_and_the_cutlist_reads_it_back
    lateral=row('Lateral - Blanco')
    assert_equal ['length',609.6,406.4,0,'auto','horizontal'],lateral.values_at('grain','lengthMm','widthMm','grainAxis','grainSource','grainDirection')
    assert_match(/compartido/,lateral['grainBlock'],'La placa es la misma definición en tres apariciones y no se puede hacer única')
    GrainDouble.enable_unique(@left)
    assert_nil row('Lateral - Blanco')['grainBlock']
    before=@model.operations.length
    # Como al pintar en la vista, una guía recién generada y sin guardar (Piezas la genera sola) no frena.
    @controller.instance_variable_set(:@dirty,true)
    result=dispatch('piece_grain','ids'=>['1/11'],'mode'=>'rotate')
    assert_equal [true,1,true],result.values_at('changed','isolated','stale')
    assert_equal 1,@model.operations.drop(before).count { |o| o[0]==:start },'Una sola operación (un Ctrl+Z)'
    assert_equal 1,@left.get_attribute(PlanosSanto::Grain::DICT,PlanosSanto::Grain::KEY)
    assert @stale.last['stale'],'El editor regenera sus guías solo, como después de pintar'
    lateral=row('Lateral - Blanco')
    assert_equal [406.4,609.6,1,'manual'],lateral.values_at('lengthMm','widthMm','grainAxis','grainSource'),'Piezas se lee de nuevo sin volver a analizar'
    assert_equal [609.6,0,'auto'],row('Base ajena').values_at('lengthMm','grainAxis','grainSource'),'La otra aparición no cambió'
    dispatch('piece_grain','ids'=>['1/11'],'mode'=>'auto')
    assert_equal [609.6,0,'auto'],row('Lateral - Blanco').values_at('lengthMm','grainAxis','grainSource')
  end
  def test_blocks_like_painting_before_writing
    GrainDouble.enable_unique(@left)
    @controller.instance_variable_set(:@workshop_dirty,true);assert_match(/cambios de la biblioteca antes de cambiar la veta/,grain_error)
    @controller.instance_variable_set(:@workshop_dirty,false);@controller.instance_variable_set(:@skm_preview_active,true);assert_match(/importación/,grain_error)
    @controller.instance_variable_set(:@skm_preview_active,false)
    assert_match(/ya no están en Piezas/,grain_error('ids'=>['9/99'],'mode'=>'rotate'))
    assert_match(/ajuste de veta/,grain_error('ids'=>['1/11']))
    @left.name='Lateral cambiado en SketchUp'
    assert_match(/cambió/,grain_error,'Modelo cambiado desde el análisis')
    refute @model.operations.any? { |o| o[1]=='Orientar veta Planos Santo' },'Nada se escribió'
    assert_nil @left.get_attribute(PlanosSanto::Grain::DICT,PlanosSanto::Grain::KEY)
  end
  # Revisión 0826 · 4: después del commit el modelo ya cambió; un reescaneo que falla es un aviso, no un error.
  def test_a_failing_rescan_after_commit_becomes_a_warning_and_still_marks_stale
    GrainDouble.enable_unique(@left)
    session=PlanosSanto::NativeSession
    session.send(:alias_method,:__scan_before_test,:scan)
    session.send(:define_method,:scan) { raise 'reescaneo sintético' }
    begin
      result=dispatch('piece_grain','ids'=>['1/11'],'mode'=>'rotate')
    ensure
      session.send(:alias_method,:scan,:__scan_before_test);session.send(:remove_method,:__scan_before_test)
    end
    assert_equal [true,true],result.values_at('changed','stale')
    assert_match(/La veta se guardó, pero el listado no se pudo actualizar: error interno \(RuntimeError\)/,result['warnings'].join(' '))
    assert @stale.last['stale'],'El aviso de análisis desactualizado sale igual'
    assert_equal 1,@left.get_attribute(PlanosSanto::Grain::DICT,PlanosSanto::Grain::KEY)
    assert_equal :commit,@model.operations.last[0]
  end
  # Revisión 0826 · 12: Piezas lee la biblioteca una vez por cálculo, no una vez por fila.
  module CountReads
    class << self;attr_accessor :count;end
    def read;CountReads.count+=1 if CountReads.count;super;end
  end
  PlanosSanto::CatalogStore.prepend(CountReads)
  def test_cutlist_reads_the_catalog_once_per_calculation
    GrainDouble.enable_unique(@left)
    before=dispatch('cutlist')
    CountReads.count=0
    pieces=dispatch('cutlist')['pieces']
    reads=CountReads.count
    assert_operator pieces.length,:>=,2
    assert_equal 1,reads,'Una lectura para todas las filas'
    assert_equal before,dispatch('cutlist'),'El resultado no cambia'
  ensure
    CountReads.count=nil
  end

  # 0.8.50 «Está bien»: fija la veta actual en una operación, sin pintar ni hacer único, y vuelve a leer el listado.
  def test_keep_fixes_the_current_grain_of_a_shared_piece_in_one_operation
    before=@model.operations.length
    result=dispatch('piece_grain','ids'=>['1/11'],'mode'=>'keep')
    assert_equal [true,'keep',0,true],result.values_at('changed','mode','isolated','stale')
    assert_equal ['Confirmar veta Planos Santo'],@model.operations.drop(before).select { |o| o[0]==:start }.map { |o| o[1] }
    assert_equal [609.6,0,'manual'],row('Lateral - Blanco').values_at('lengthMm','grainAxis','grainSource')
  end
end
