# frozen_string_literal: true
# La autoprueba contra un doble: pasa completa cuando la API cumple y señala la comprobación justa cuando no.
require 'minitest/autorun'
require 'tmpdir'
require_relative 'self_test_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../self_test'

class SelfTestTest < Minitest::Test
  # El reloj de la prueba es el de los timers del doble: las esperas no tardan de verdad.
  class Timed < PlanosSanto::SelfTest
    def clock;UI.now;end
  end

  def setup
    UI.reset;Sketchup.length_unit=:mm
    @model=Sketchup.active_model=Sketchup::SelfTestModel.new
    @figure=@model.entities.add_instance(@model.definitions.add('Figura'),Geom::Transformation.new)
  end
  def run_test
    yield @model if block_given?
    test=Timed.new(@model);test.start;UI.run
    assert test.finished?
    test
  end
  def failed(test);test.results.select { |row| row.status=='fail' }.map(&:id);end
  def row(test,id);test.results.find { |entry| entry.id==id };end

  def test_todo_pasa_cuando_la_api_cumple_y_el_modelo_queda_como_estaba
    camera=@model.active_view.camera.dup
    test=run_test
    assert_empty test.results.select { |entry| entry.status=='fail' }.map { |entry| [entry.id,entry.detail] }
    assert_equal ['files'],test.results.select { |entry| entry.status=='skip' }.map(&:id)
    assert_equal 14,test.results.length
    assert_equal [@figure],@model.entities.to_a
    assert_equal ['Figura'],@model.definitions.map(&:name)
    assert_empty @model.materials.to_a
    assert_equal ['Untagged'],@model.layers.map(&:name)
    assert_nil @model.attribute_dictionaries
    assert_empty @model.observers
    assert_equal [camera.eye,camera.target,camera.fov],@model.active_view.camera.to_a.values_at(0,1,4)
  end

  def test_no_usa_la_biblioteca_del_taller_y_borra_la_temporal
    Dir.mktmpdir do |folder|
      old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=folder
      temporary=Dir.glob(File.join(Dir.tmpdir,'planos-santo-prueba-*'))
      run_test
      assert_empty Dir.children(folder)
      assert_equal temporary,Dir.glob(File.join(Dir.tmpdir,'planos-santo-prueba-*'))
    ensure
      ENV['PLANOS_SANTO_DATA_DIR']=old
    end
  end

  def test_deshacer_roto_se_ve_en_cada_comprobacion_que_lo_usa
    test=run_test { |model| model.break_undo=true }
    assert_equal %w[draw sheet edges remove copy names grain hardware watch],failed(test)
    assert_match(/Un solo Deshacer no quitó la pieza/,row(test,'draw').detail)
    assert_match(/Quedó: .*Pieza 1/,row(test,'draw').detail)
  end

  def test_hacer_unico_que_no_separa
    test=run_test { |model| model.break_unique=true }
    assert_includes failed(test),'copy'
    refute_includes failed(test),'sheet'
  end

  def test_nombre_de_definicion_y_textura_y_seleccion
    assert_equal ['names'],failed(run_test { |model| model.break_definition_name=true })
    setup;assert_equal ['grain'],failed(run_test { |model| model.break_texture=true })
    setup;assert_equal ['watch'],failed(run_test { |model| model.break_selection=true })
  end

  def test_pantalla_escalada_no_es_una_falla
    test=run_test { |model| model.active_view.shift=400 }
    assert_empty failed(test)
    assert(row(test,'draw').notes.any? { |note| note.include?('cayó a 400 mm') })
  end

  def test_sin_materiales_lo_que_depende_no_se_prueba_y_el_resto_si
    test=run_test { |model| model.materials.define_singleton_method(:add) { |_name| raise IOError,"no abre #{Dir.tmpdir}/x" } }
    assert_equal ['materials'],failed(test)
    assert_equal %w[files sheet edges remove copy grain txt],test.results.select { |entry| entry.status=='skip' }.map(&:id)
    assert_match(/IOError: no abre <temporales>/,row(test,'materials').detail)
    assert_match(/Depende de «Crear e instalar materiales/,row(test,'txt').detail)
    assert_equal 'pass',row(test,'hardware').status
  end

  def test_cambiar_de_modelo_corta_sin_tocar_el_otro
    other=Sketchup::SelfTestModel.new;test=Timed.new(@model);test.start
    UI.start_timer(1,false) { Sketchup.active_model=other };UI.run
    assert test.finished?
    assert_equal 14,test.results.length
    assert_equal ['fail'],test.results.map(&:status).uniq-%w[pass skip]
    assert_empty other.entities.to_a
    assert_empty other.operations
  end

  # En Windows, Archivo > Abrir puede reusar el mismo objeto Model.
  def test_abrir_un_archivo_en_el_mismo_objeto_no_borra_nada
    test=Timed.new(@model);test.start;kept=nil
    UI.start_timer(1,false) do
      @model.path='C:/obra.skp';kept=@model.entities.add_instance(@figure.definition,Geom::Transformation.new);@done=@model.operations.length
    end
    UI.run
    assert test.finished?
    assert kept.valid?
    assert_equal @done,@model.operations.length
    assert_match(/no se tocó nada más/,test.results.last.detail)
  end

  def test_solo_empieza_en_un_modelo_nuevo_y_vacio
    assert_nil PlanosSanto::SelfTest.block_reason(@model)
    @model.path='C:/obra.skp';assert_match(/modelo guardado/,PlanosSanto::SelfTest.block_reason(@model))
    @model.path='';@model.set_attribute('PlanosSanto','guide_v1','{}')
    assert_match(/datos de Planos Santo/,PlanosSanto::SelfTest.block_reason(@model))
    @model.stored.clear;group=@model.entities.add_group
    assert_match(/algo dibujado/,PlanosSanto::SelfTest.block_reason(@model))
    group.erase!;assert_nil PlanosSanto::SelfTest.block_reason(@model)
    assert_match(/No hay un modelo/,PlanosSanto::SelfTest.block_reason(nil))
  end

  def test_el_menu_pregunta_antes_y_cancelar_no_toca_nada
    UI.answers=[2]
    assert_nil PlanosSanto::SelfTest.launch
    assert_empty @model.operations
    assert_match(/No usa ni cambia tu biblioteca/,UI.messages.first.first)
    PlanosSanto::SelfTest.launch(blocked:'Cerrá la ventana.')
    assert_equal 'Cerrá la ventana.',UI.messages.last.first
    assert_nil PlanosSanto::SelfTest.running
  end

  def test_el_informe_se_guarda_con_acentos_y_sin_datos_de_la_computadora
    Dir.mktmpdir do |folder|
      UI.save_path=File.join(folder,'informe')
      PlanosSanto::SelfTest.launch
      PlanosSanto::SelfTest.launch
      assert_match(/ya está corriendo/,UI.messages.last.first)
      UI.run
      text=File.binread(File.join(folder,'informe.txt'))
      assert text.start_with?("\xEF\xBB\xBF".b)
      text.force_encoding('UTF-8');assert text.valid_encoding?
      assert_includes text,"[PASA] Pintar una placa y Deshacer"
      assert_includes text,'Lateral 0'
      refute_includes text,Dir.home
      refute_includes text,Dir.tmpdir
      refute_match(/[^\r]\n/,text)
      assert_match(/13 de 14 comprobaciones pasaron/,UI.messages.last.first)
      assert_nil PlanosSanto::SelfTest.running
    end
  end

  def test_modelo_en_pulgadas_no_falla_y_lo_avisa
    Sketchup.length_unit=:inch
    test=run_test
    assert_empty failed(test)
    assert(row(test,'units').notes.any? { |note| note.include?('no son 600 mm') })
    assert(row(test,'draw').notes.any? { |note| note.include?('500x400') })
  end
end
