# frozen_string_literal: true
# 0.8.17: la biblioteca resuelve sola los vínculos al cargarse; solo una ambigüedad
# real queda como aviso de un clic (material_link_resolve). Dobles de la API.
require 'minitest/autorun'
require 'tmpdir'
require_relative 'names_double'
require_relative 'ocl_read_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file);true;end
end
module Sketchup
  class << self;attr_accessor :management_model;end
  def self.active_model;management_model;end
end
require_relative '../build/planos_santo/offline'

class VinculacionControllerTest < Minitest::Test
  class LinkMaterial
    attr_reader :entityID,:attributes,:color
    attr_accessor :name,:texture
    def initialize(id,name);@entityID,@name=id,name;@attributes={};@color=Sketchup::Color.new(10,20,30);@texture=nil;end
    def display_name;@name;end
    def get_attribute(dict,key,default=nil);@attributes.fetch([dict,key],default);end
    def set_attribute(dict,key,value);@attributes[[dict,key]]=value;end
    def delete_attribute(dict,key);@attributes.delete([dict,key]);end
    def save_as(path);File.binwrite(path,"SKM-#{@entityID}");true;end
  end
  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.management_model=@model
    @roble=LinkMaterial.new(901,'Roble QA');@model.materials=[@roble]
    @controller=PlanosSanto::OfflineController.new;@controller.dispatch('scan',{})
    @catalog=PlanosSanto::CatalogStore.new(directory:@dir)
    @item=@catalog.new_item('Roble QA','sheet');@catalog.save([@item],0)
    @notices=[];notices=@notices
    @controller.define_singleton_method(:notify_material_library_changed) { |action| notices << action }
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def binding;PlanosSanto::MaterialResolver.read_binding(@roble);end

  # RB-06 (0.8.46): abrir Materiales no escribe el modelo ni deja nada en Deshacer; dice qué se vincularía y el
  # botón «Vincular» (material_link_auto) lo hace en una operación.
  def test_loading_the_library_only_reports_and_the_explicit_action_links
    operations=@model.operations.length
    library=dispatch('skm_library')
    assert_equal 0,library['autoLink']['changed'];assert_equal 1,library['autoLink']['pending']
    assert_equal [['bind','901','Roble QA',@item['id']]],library['autoLink']['proposed'].map { |row| row.values_at('type','materialId','name','catalogId') }
    assert_nil @roble.get_attribute('PlanosSantoMaterial','binding_v1')
    assert_equal operations,@model.operations.length,'Abrir Materiales no abre operaciones';assert_empty @notices
    assert_equal({'sheet'=>[3,5,12,15,18,25],'edge'=>[0.45,2]},library['standardThicknessesMm'])
    linked=dispatch('material_link_auto')
    assert_equal 1,linked['changed'];assert linked['stale'];assert_equal @item['id'],binding['catalogId']
    assert_equal ['material_link_auto'],@notices
    assert_includes @model.operations.map { |row| row[1] },PlanosSanto::MaterialLibrary::AUTO_LINK_OPERATION
    again=dispatch('skm_library')
    assert_equal 0,again['autoLink']['pending'];assert_empty again['materials'].first['issues']
    assert dispatch('material_link_auto')['noChanges'];assert_equal ['material_link_auto'],@notices,'Sin cambios no se avisa ni se crea otra operación'
  end

  # 0.8.49: vincular no toca la guía; con cambios sin guardar se permite y la guía sigue marcada sin guardar.
  def test_unsaved_guide_allows_the_explicit_link_and_stays_unsaved
    @controller.instance_variable_set(:@dirty,true)
    linked=dispatch('material_link_auto')
    assert_equal 1,linked['changed'];assert linked['stale'];refute linked.key?('scan')
    assert_equal @item['id'],binding['catalogId'];assert_equal true,@controller.instance_variable_get(:@dirty)
  end

  def test_unsaved_guide_allows_choosing_the_ficha_and_unsaved_library_blocks_both
    data={'materialId'=>'901','catalogId'=>@item['id'],'revision'=>1}
    @controller.instance_variable_set(:@workshop_dirty,true)
    [['material_link_auto',{}],['material_link_resolve',data]].each { |action,value| assert_match(/biblioteca/,assert_raises(PlanosSanto::ExportError) { dispatch(action,value) }.message) }
    assert_nil @roble.get_attribute('PlanosSantoMaterial','binding_v1');assert_empty @notices
    @controller.instance_variable_set(:@workshop_dirty,false);@controller.instance_variable_set(:@dirty,true)
    assert dispatch('material_link_resolve',data)['stale'];assert_equal @item['id'],binding['catalogId']
    assert_equal true,@controller.instance_variable_get(:@dirty)
  end

  # Un material vinculado a una ficha que esta biblioteca no tiene (elegido en otra PC) no se toca al abrir; la
  # ventana avisa que el vínculo puede ser de otra PC.
  def test_a_link_from_another_pc_is_left_alone_when_opening
    office=@catalog.new_item('Roble QA','sheet') # ficha de la biblioteca de la oficina: no está en esta
    @roble.set_attribute('PlanosSantoMaterial','binding_v1',JSON.generate(PlanosSanto::MaterialResolver.binding_for(office)))
    assert_equal 'valid',PlanosSanto::MaterialResolver.observe_binding(@roble)['status']
    before=@roble.get_attribute('PlanosSantoMaterial','binding_v1')
    library=dispatch('skm_library')
    assert_equal before,@roble.get_attribute('PlanosSantoMaterial','binding_v1')
    proposed=library['autoLink']['proposed']
    assert_equal ['relink'],proposed.map { |row| row['type'] };assert_match(/puede ser de otra PC/,proposed.first['message'])
    assert_empty @notices
  end

  def test_two_fichas_with_the_same_name_ask_once_and_one_click_resolves
    twin=@catalog.new_item('Roble QA','edge');@catalog.save([@item,twin],1)
    library=dispatch('skm_library')
    assert_equal 0,library['autoLink']['changed'];assert_nil @roble.get_attribute('PlanosSantoMaterial','binding_v1')
    notice=library['ambiguous'].first
    assert_equal ['901','name'],notice.values_at('materialId','reason')
    assert_equal 2,notice['candidates'].length
    resolved=dispatch('material_link_resolve','materialId'=>'901','catalogId'=>twin['id'],'revision'=>2)
    assert_equal twin['id'],binding['catalogId'];assert resolved['stale']
    assert_equal ['material_link_resolve'],@notices
    assert_empty dispatch('skm_library')['ambiguous']
  end
end
