# frozen_string_literal: true
# 0.8.56 · «Cambiar por otro…» por el controlador del paquete armado: una operación, el análisis queda desactualizado y el
# TXT de la maderera manda la placa nueva; tras Deshacer sale idéntico. Dobles de la API, NO es SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require 'fileutils'
require_relative 'grain_double'
require_relative 'ocl_read_double'
require_relative 'highlight_view_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file);true;end
end
module Sketchup
  class << self;attr_accessor :change_model;end
  def self.active_model;change_model;end
end
module UI
  class << self;attr_accessor :change_dir;end
  def self.select_directory(**_args);change_dir;end
end
Sketchup::Material.class_eval { def name;display_name;end }
require_relative '../build/planos_santo/offline'

OclReadFixture.install_ocl
class MaterialChangeControllerTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir;@out=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir;UI.change_dir=@out
    @store=PlanosSanto::CatalogStore.new(directory:@dir);@pid=0
    items=[['Blanco 18','sheet',18],['Roble 18','sheet',18],['Negro 18','sheet',18],['Canto Blanco','edge',0.45],['Canto Roble','edge',0.45]].map do |name,kind,size|
      @store.new_item(name,kind).merge('sku'=>name.upcase.tr(' ','-'),'supplier'=>'Prueba','thicknessMm'=>size,'grain'=>false).merge(kind=='sheet' ? {'widthMm'=>1830,'lengthMm'=>2600} : {'widthMm'=>22})
    end
    @items=@store.save(items,0)['items'].to_h { |item| [item['name'],item] }
    @paint=@items.values.each_with_index.to_h { |item,index| [item['name'],material(101+index,item)] }
    white,black,band=@paint.values_at('Blanco 18','Negro 18','Canto Blanco')
    @side=box('Lateral',[18,560,720],white,'-y'=>band);@door=box('Puerta',[396,18,716],black)
    @roots=[group('Bajo',[piece('Lateral',@side),piece('Piso',box('Piso',[764,560,18],white)),piece('Puerta',@door)]),group('Alacena',[piece('Tapa',box('Tapa',[600,300,18],white))])]
    @model=GrainDouble::Model.new(Sketchup::Model.new(@roots,'cambio','Cambio',''));@model.materials=@paint.values
    view=HighlightViewDouble.new;@model.define_singleton_method(:active_view) { view };@model.define_singleton_method(:select_tool) { |_tool| true }
    Sketchup.change_model=@model
    @controller=PlanosSanto::OfflineController.new;@stale=[];stale=@stale;@controller.define_singleton_method(:publish_analysis_state) { stale << analysis_state }
    read
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;[@dir,@out].each { |dir| FileUtils.remove_entry(dir) };end
  def material(id,item)
    made=Sketchup::Material.new(id,item['name'],Sketchup::Color.new(200,id,90),1.0,nil);made.ocl_attributes={'type'=>item['kind']=='sheet' ? 2 : 4}
    made.planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(item));made
  end
  def box(name,dims,paint,sides={});definition=GrainDouble.box(name,dims,GrainDouble::KEYS.to_h { |key| [key,paint] }.merge(sides));fresh(definition);end
  def fresh(definition);id=(@did=(@did || 0)+1);definition.define_singleton_method(:entityID) { id };definition;end
  def piece(name,definition);Sketchup::ComponentInstance.new(@pid+=1,name,definition,Geom::Transformation.translation(0,0,0));end
  def group(name,entities);Sketchup::Group.new(@pid+=1,name,fresh(Sketchup::Definition.new(name,"g#{@pid}",entities)));end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def id(name);@items.fetch(name)['id'];end
  # Lo que hace la ventana sola al salir de Materiales: leer el modelo y rearmar las guías.
  def read;scan=dispatch('scan');@guide=dispatch('generate','ids'=>@roots.map { |entity| entity.persistent_id.to_s });scan;end
  def txts
    FileUtils.rm_rf(Dir.children(@out).map { |name| File.join(@out,name) });dispatch('maderera_txt','all'=>true,'furniture'=>@guide['furniture'])
    Dir.glob(File.join(@out,'**','*.txt')).sort.to_h { |path| [File.basename(path),File.binread(path)] }
  end
  def look(**data);dispatch('material_change_preview',{'fromId'=>id('Blanco 18'),'toId'=>id('Roble 18')}.merge(data.transform_keys(&:to_s)));end
  def apply(shown);dispatch('material_change_apply','token'=>shown.fetch('token'),'confirmed'=>true);end
  def error(&work);assert_raises(PlanosSanto::ExportError,&work).message;end

  def test_the_txt_sends_the_new_board_and_undo_gives_back_the_same_file
    before=txts;assert_equal 2,before.length,before.keys.inspect
    white=before.keys.find { |name| name=~/Blanco/ };black=before.keys.find { |name| name=~/Negro/ };assert white && black,before.keys.inspect
    starts=@model.operations.count { |operation| operation[0]==:start };@stale.clear
    shown=look(edges:{id('Canto Blanco')=>id('Canto Roble')});assert_equal [3,2],shown.values_at('pieceCount','furnitureCount')
    result=apply(shown)
    assert_equal [true,3],result.values_at('changed','pieceCount');assert_equal starts+1,@model.operations.count { |operation| operation[0]==:start }
    assert @stale.last['stale'],'Los otros módulos se releen solos'
    read;after=txts;oak=after.keys.find { |name| name=~/Roble/ }
    assert_equal [black,oak].sort,after.keys.sort;assert_equal before[black],after[black],'La placa que no se tocó sale idéntica'
    assert_equal before[white],after[oak],'Mismas medidas, cantidades y cantos en el archivo de la otra placa'
    @model.undo;read;assert_equal before,txts,'Deshacer devuelve los TXT idénticos'
  end
  def test_looking_writes_nothing_and_leaves_the_analysis_alone
    @stale.clear;count=@model.operations.length;look;assert_equal count,@model.operations.length;assert_empty @stale
    assert_match(/Revisá de nuevo/,error { dispatch('material_change_apply','token'=>'x','confirmed'=>true) })
  end
  def test_an_unsaved_guide_does_not_stop_it_but_an_unsaved_library_does
    shown=look;@controller.instance_variable_set(:@workshop_dirty,true);assert_match(/biblioteca/,error { apply(shown) })
    @controller.instance_variable_set(:@workshop_dirty,false);@controller.instance_variable_set(:@dirty,true)
    assert_equal true,apply(look)['changed']
  end
  # Hasta que la ventana relee el modelo, Piezas y Maderera dicen qué pasó: las guías ya estaban generadas.
  def test_until_the_model_is_read_again_the_other_sections_say_what_changed
    apply(look)
    %w[cutlist maderera_boards].each { |action| assert_equal 'Cambió un material del modelo. Actualizá para verlo al día.',error { dispatch(action,'furniture'=>@guide['furniture']) } }
    read;assert dispatch('cutlist','furniture'=>@guide['furniture'])
  end
  def test_an_open_group_is_closed_first
    entity=@roots.first;@model.define_singleton_method(:active_path) { [entity] }
    assert_match(/Cerrá el grupo/,error { look })
  end
end
