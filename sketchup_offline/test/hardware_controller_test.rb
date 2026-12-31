# frozen_string_literal: true
# Acciones de herrajes en 3D del controlador (0.8.37) con dobles de la API: estado, validación contra los muebles
# generados antes de escribir, quitar sin nada colocado y el análisis salteando un grupo de herrajes de la raíz.
# La geometría se prueba en hardware_model_test.rb. Simulado: NO es SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require_relative 'grain_double'
require_relative 'ocl_read_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file);true;end
end
module Sketchup
  class << self;attr_accessor :hardware_model;end
  def self.active_model;hardware_model;end
end
require_relative '../build/planos_santo/offline'

class HardwareControllerTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.hardware_model=@model
    @controller=PlanosSanto::OfflineController.new
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def pieces(root)
    ids=[];PlanosSanto::Exporter.each_node([root]) { |node| ids << node['id'] if node['mesh'] };ids
  end

  def test_status_place_validation_and_remove_without_hardware
    dispatch('scan')
    assert_equal({'status'=>[],'roles'=>{},'setups'=>{}},dispatch('hardware_status'))
    error=assert_raises(PlanosSanto::ExportError) { dispatch('hardware_place','furniture'=>[{'id'=>'1','placements'=>[]}]) }
    assert_match(/generá las guías/,error.message)
    dispatch('generate','ids'=>%w[1 2])
    document=@controller.instance_variable_get(:@session).document
    other=pieces(document['furniture'][1]).first
    before=@model.operations.length
    matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
    error=assert_raises(PlanosSanto::ExportError) do
      dispatch('hardware_place','furniture'=>[{'id'=>'1','placements'=>[{'pieceId'=>other,'kind'=>'hinge','side'=>'left','lengthMm'=>nil,'matrix'=>matrix}]}])
    end
    assert_match(/ya no está en Piezas/,error.message)
    assert_equal({'removed'=>0,'status'=>[]},dispatch('hardware_remove','furnitureIds'=>['1']))
    assert_equal before,@model.operations.length,'Validar y quitar sin nada colocado no abren operaciones'
  end

  def hardware_group(id=99)
    group=Sketchup::Group.new(id,'Herrajes · Bajo Mesada',Sketchup::Definition.new('Herrajes',"hardware-#{id}",[]))
    group.set_attribute('PlanosSantoHerrajes','role','group');group.set_attribute('PlanosSantoHerrajes','furnitureId','1')
    group
  end

  def test_the_analysis_fingerprint_ignores_hardware_groups_so_undo_or_redo_does_not_make_the_guide_stale
    before=PlanosSanto::ModelWatch.fingerprint(@model)
    @model.entities << hardware_group
    assert_equal before,PlanosSanto::ModelWatch.fingerprint(@model)
    # Un grupo cualquiera sí cambia la huella.
    @model.entities << Sketchup::Group.new(98,'Otro',Sketchup::Definition.new('Otro','other-98',[]))
    refute_equal before,PlanosSanto::ModelWatch.fingerprint(@model)
  end

  def test_undo_or_redo_in_sketchup_publishes_the_new_hardware_status_once
    dispatch('scan')
    scripts=[];dialog=Object.new;dialog.define_singleton_method(:execute_script) { |script| scripts << script }
    @controller.instance_variable_set(:@dialog,dialog)
    assert_equal({'status'=>[],'roles'=>{},'setups'=>{}},dispatch('hardware_status'))
    @controller.send(:model_watch_changed,['model'])
    assert_empty scripts.grep(/hardware-changed/),'Sin cambios no avisa'
    @model.entities << hardware_group
    @controller.send(:model_watch_changed,['model'])
    events=scripts.grep(/planos-santo-hardware-changed/)
    assert_equal 1,events.length
    assert_includes events[0],'furnitureId'
    @controller.send(:model_watch_changed,['model'])
    assert_equal 1,scripts.grep(/planos-santo-hardware-changed/).length,'El mismo estado no se vuelve a avisar'
  end

  # 0.8.39: lo elegido por pieza se guarda en el modelo (una operación), vuelve con el estado y Deshacer lo avisa.
  def test_choosing_a_piece_saves_it_in_the_model_and_undo_publishes_it
    dispatch('scan');dispatch('generate','ids'=>%w[1 2])
    piece=pieces(@controller.instance_variable_get(:@session).document['furniture'][0]).first
    scripts=[];dialog=Object.new;dialog.define_singleton_method(:execute_script) { |script| scripts << script }
    @controller.instance_variable_set(:@dialog,dialog)
    assert_equal({'status'=>[],'roles'=>{},'setups'=>{}},dispatch('hardware_status'))
    before=@model.operations.length
    assert_equal({'roles'=>{piece=>'door'}},dispatch('hardware_role','pieceIds'=>[piece],'role'=>'door'))
    assert_equal before+2,@model.operations.length,'Una operación: inicio y confirmación'
    assert_equal({piece=>'door'},dispatch('hardware_status')['roles'])
    assert_raises(PlanosSanto::ExportError) { dispatch('hardware_role','pieceIds'=>['no-existe'],'role'=>'door') }
    @model.undo
    @controller.send(:model_watch_changed,['model'])
    events=scripts.grep(/planos-santo-hardware-changed/)
    assert_equal 1,events.length
    assert_includes events[0],'\\"roles\\":{}'
    # 0.8.65: el cierre y el tipo viajan igual.
    assert_equal({'setups'=>{piece=>{'close'=>'soft'}}},dispatch('hardware_setup','changes'=>{piece=>{'close'=>'soft'}}))
    assert_equal({piece=>{'close'=>'soft'}},dispatch('hardware_status')['setups'])
    @model.undo;@controller.send(:model_watch_changed,['model'])
    assert_includes scripts.grep(/planos-santo-hardware-changed/).last,'\\"setups\\":{}'
  end

  def test_the_analysis_skips_a_hardware_group_at_the_root
    roots=dispatch('scan')['tree']['roots'].map { |root| root['id'] }
    @model.entities << hardware_group
    assert_equal roots,dispatch('scan')['tree']['roots'].map { |root| root['id'] }
  end

  # 0.8.63: la herramienta Herrajes arranca sin guías, avisa a la ventana lo que puso y un segundo toque del botón la apaga.
  def test_the_hardware_tool_starts_without_guides_reports_and_toggles_off
    @model.define_singleton_method(:select_tool) { |tool| @picked_tool=tool;tool.activate if tool }
    @model.define_singleton_method(:picked_tool) { @picked_tool }
    before=@model.operations.length
    assert_nil @controller.hardware_block_reason
    state=@controller.hardware_in_view['toolState']
    assert_equal ['hardware',true],state.values_at('mode','active')
    tool=@model.picked_tool;assert_instance_of PlanosSanto::HardwareBrushTool,tool
    assert @controller.hardware_active?
    # Una importación abierta después también la frena: el clic no escribe.
    @controller.instance_variable_set(:@photo_preview_active,true)
    assert_match(/vista previa/,assert_raises(PlanosSanto::ExportError) { tool.send(:verify_guard!) }.message)
    @controller.instance_variable_set(:@photo_preview_active,false)
    tool.choose_kind('sliding')
    assert_equal true,@controller.hardware_in_view['toggleOff'];assert_nil @model.picked_tool
    refute @controller.hardware_active?
    # Desde la ventana, con lo último elegido, y analizar no la corta.
    dispatch('scan')
    assert_equal true,dispatch('hardware_pick_start')['toolState']['active']
    assert_equal 'sliding',@model.picked_tool.kind
    dispatch('scan');dispatch('generate','ids'=>%w[1 2])
    assert_equal true,dispatch('smart_tool_status')['toolState']['active']
    assert_equal false,dispatch('smart_tool_stop')['toolState']['active']
    assert_equal before,@model.operations.length
  end

  # 0.9.3: el tirador de la ventana vale para la herramienta, prendida o no, y el color elegido en la barra vuelve a la ventana.
  def test_the_window_and_the_tool_share_the_handle
    @model.define_singleton_method(:picked_tool) { @picked_tool };@model.define_singleton_method(:select_tool) { |tool| @picked_tool=tool;tool.activate if tool }
    before=@model.operations.length;dispatch('hardware_handles','centers'=>160,'color'=>'aluminio','handles'=>true)
    dispatch('scan');dispatch('hardware_pick_start');tool=@model.picked_tool
    assert_equal [160,'aluminio'],[tool.instance_variable_get(:@centers),tool.instance_variable_get(:@choice)['color']]
    dispatch('hardware_handles','centers'=>0,'color'=>'negro','handles'=>false)
    assert_equal [0,'negro',false],[tool.instance_variable_get(:@centers),tool.instance_variable_get(:@choice)['color'],tool.instance_variable_get(:@handles)]
    sent=[];@controller.define_singleton_method(:emit_to) { |_window,event,detail| sent << [event,detail] if event=='planos-santo-handle-color' }
    @controller.instance_variable_set(:@dialog,Object.new) unless @controller.instance_variable_get(:@dialog)
    tool.choose('place','top');assert_empty sent
    tool.choose('color','aluminio');assert_equal [['planos-santo-handle-color',{'color'=>'aluminio'}]],sent
    [{},{'centers'=>-1,'color'=>'negro','handles'=>true},{'centers'=>128,'color'=>'rojo','handles'=>true},{'centers'=>128,'color'=>'negro','handles'=>1}].each { |bad| assert_raises(PlanosSanto::ExportError) { dispatch('hardware_handles',bad) } }
    assert_equal before,@model.operations.length
  end

  def test_the_furniture_of_a_piece_comes_from_the_document_and_the_saved_guide
    dispatch('scan');assert_nil @controller.hardware_furniture('1/11')
    dispatch('generate','ids'=>%w[1 2])
    assert_equal '1',@controller.hardware_furniture('1/11')['id']
    assert_nil @controller.hardware_furniture('1')
    assert_nil @controller.hardware_furniture('99/1')
  end

  def test_the_button_says_why_it_cannot_start
    @controller.instance_variable_set(:@photo_preview_active,true)
    assert_match(/vista previa/,@controller.hardware_block_reason)
    assert_match(/vista previa/,@controller.hardware_in_view['error'])
    @controller.instance_variable_set(:@photo_preview_active,false);@controller.instance_variable_set(:@busy,true)
    assert_match(/operación actual/,@controller.hardware_block_reason)
  end

  # 0.9.3: la ventana saca el LED de una pieza; sin LED no abre ninguna operación.
  def test_the_window_removes_the_led_of_a_piece
    assert_raises(PlanosSanto::ExportError) { dispatch('hardware_led_remove','pieceIds'=>['1/11']) }
    dispatch('scan');dispatch('generate','ids'=>%w[1 2]);before=@model.operations.length
    assert_equal({'removed'=>0,'status'=>[]},dispatch('hardware_led_remove','pieceIds'=>['1/11']))
    assert_equal before,@model.operations.length
    assert_match(/Elegí piezas/,assert_raises(PlanosSanto::ExportError) { dispatch('hardware_led_remove',{}) }.message)
  end
end
