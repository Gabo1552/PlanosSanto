# frozen_string_literal: true
# 0.8.62 · Menú de cantos de una fila de Muebles, por el controlador del paquete armado: los lados salen del listado de
# Piezas y vuelven con su canto en una sola operación. Dobles de la API, NO es SketchUp.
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
  class << self;attr_accessor :edges_model;end
  def self.active_model;edges_model;end
end
module UI
  class << self;attr_accessor :change_dir;end
  def self.select_directory(**_args);change_dir;end
end
Sketchup::Material.class_eval { def name;display_name;end }
require_relative '../build/planos_santo/offline'

OclReadFixture.install_ocl
class PieceEdgesTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir;@out=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir;UI.change_dir=@out
    @store=PlanosSanto::CatalogStore.new(directory:@dir);@pid=0
    items=[['Blanco 18','sheet',18],['Roble 18','sheet',18],['Negro 18','sheet',18],['Canto Blanco','edge',0.45],['Canto Roble','edge',0.45],['Canto Nuevo','edge',2]].map do |name,kind,size|
      @store.new_item(name,kind).merge('sku'=>name.upcase.tr(' ','-'),'supplier'=>'Prueba','thicknessMm'=>size,'grain'=>false).merge(kind=='sheet' ? {'widthMm'=>1830,'lengthMm'=>2600} : {'widthMm'=>22})
    end
    @items=@store.save(items,0)['items'].to_h { |item| [item['name'],item] }
    @paint=@items.values.each_with_index.to_h { |item,index| [item['name'],material(101+index,item)] }
    white,black,band=@paint.values_at('Blanco 18','Negro 18','Canto Blanco')
    @side=box('Lateral',[18,560,720],white,'-y'=>band);@door=box('Puerta',[396,18,716],black)
    @roots=[group('Bajo',[piece('Lateral',@side),piece('Lateral',@side),piece('Piso',box('Piso',[764,560,18],white)),piece('Puerta',@door)]),group('Alacena',[piece('Lateral',@side)])]
    @model=GrainDouble::Model.new(Sketchup::Model.new(@roots,'cambio','Cambio',''));@model.materials=@paint.values
    view=HighlightViewDouble.new;@model.define_singleton_method(:active_view) { view };@model.define_singleton_method(:select_tool) { |_tool| true }
    Sketchup.edges_model=@model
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
  def piece(name,definition);made=Sketchup::ComponentInstance.new(@pid+=1,name,definition,Geom::Transformation.translation(0,0,0));GrainDouble.enable_unique(made);made;end
  # Un lateral de cada lado en «Bajo» y uno en «Alacena», del mismo componente.
  def group(name,entities);Sketchup::Group.new(@pid+=1,name,fresh(Sketchup::Definition.new(name,"g#{@pid}",entities)));end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def id(name);@items.fetch(name)['id'];end
  def read;dispatch('scan');dispatch('generate','ids'=>@roots.map { |entity| entity.persistent_id.to_s });@rows=dispatch('cutlist')['pieces'];end
  def error(&work);assert_raises(PlanosSanto::ExportError,&work).message;end
  def starts;@model.operations.count { |operation| operation[0]==:start };end
  def row(piece);@rows.find { |one| one['ids'].include?(piece) };end
  # {lado => canto} de una pieza, como lo muestra la fila.
  def bands(piece);row(piece)['edges'].to_h { |edge| [edge['side'],edge['name']] };end
  def target(piece,sides)
    at=%w[arr aba izq der].zip(row(piece)['edgeSides'].fetch(piece)).to_h
    {'pieceId'=>piece,'sides'=>sides.map { |side,name| {'axis'=>at[side][0],'bound'=>at[side][1],'catalogId'=>name && id(name)} }}
  end
  def apply(targets,scope='all');result=dispatch('piece_edges_apply','targets'=>targets,'scope'=>scope);read;result;end
  def sides_ids;@rows.select { |one| one['name']=='Lateral' }.flat_map { |one| one['ids'] };end

  def test_each_side_with_its_band_in_every_equal_piece_with_one_undo
    laterals=sides_ids;assert_equal 3,laterals.length
    banded=bands(laterals.first).find { |_side,name| name }.first;other=(%w[arr aba izq der]-[banded]).first(2)
    before=bands(laterals.first);count=starts
    result=apply([target(laterals.first,banded=>'Canto Roble',other[0]=>'Canto Blanco')])
    assert_equal [true,3],[result['changed'],result['affectedPaths'].length];assert_equal count+1,starts;assert result['stale']
    laterals.each { |piece| assert_equal ['Canto Roble','Canto Blanco',nil],bands(piece).values_at(banded,*other) }
    @model.undo;read;assert_equal before,bands(laterals.first)
  end
  def test_only_this_piece_leaves_its_copies_alone
    first,*others=sides_ids;free=bands(first).find { |_side,name| name.nil? }.first
    status=dispatch('piece_edges','pieceIds'=>[first]);assert_equal 3,status['affectedPaths'].length;assert_equal true,status['uniqueAvailable']
    assert_equal ['Canto Blanco','Canto Nuevo','Canto Roble'],status['items'].map { |item| item['name'] }
    result=apply([target(first,free=>'Canto Roble')],'unique')
    assert_equal [first],result['affectedPaths'];assert_equal 'Canto Roble',bands(first)[free];others.each { |piece| assert_nil bands(piece)[free] }
  end
  def test_taking_the_band_off_puts_the_board_back_and_mixes_with_a_new_one
    first=sides_ids.first;banded=bands(first).find { |_side,name| name }.first;free=(%w[arr aba izq der]-[banded]).first;count=starts
    apply([target(first,banded=>nil,free=>'Canto Roble')])
    assert_equal [nil,'Canto Roble'],bands(first).values_at(banded,free);assert_equal count+1,starts
    face=@side.entities.find { |one| one.material.equal?(@paint['Canto Blanco']) };assert_nil face,'No queda el canto viejo'
    assert @side.entities.count { |one| one.material.equal?(@paint['Blanco 18']) }>=5
  end
  def test_a_side_without_band_or_the_same_band_writes_nothing
    first=sides_ids.first;banded,name=bands(first).find { |_side,value| value };free=(%w[arr aba izq der]-[banded]).first;count=starts
    assert_match(/no hay un canto para sacar/,error { dispatch('piece_edges_apply','targets'=>[target(first,free=>nil)],'scope'=>'all') })
    assert_equal name,'Canto Blanco'
    assert_match(/no hay un canto para sacar/,error { dispatch('piece_edges_apply','targets'=>[target(first,free=>nil,banded=>'Canto Roble')],'scope'=>'all') })
    read;assert_equal name,bands(first)[banded],'Si un lado no se puede, no cambia ninguno'
    assert_operator starts,:<=,count+2
  end
  def test_bad_requests_and_an_unsaved_library_are_refused
    first=sides_ids.first;good=target(first,'arr'=>'Canto Roble')
    [nil,{},{'targets'=>[],'scope'=>'all'},{'targets'=>[good],'scope'=>'x'},{'targets'=>[good.merge('sides'=>[good['sides'][0].merge('axis'=>9)])],'scope'=>'all'},{'targets'=>[good.merge('sides'=>good['sides']*2)],'scope'=>'all'}]
      .each { |data| assert_match(/inválido/,error { dispatch('piece_edges_apply',data) }) }
    assert_match(/ya no está/,error { dispatch('piece_edges_apply','targets'=>[good.merge('pieceId'=>'99/98')],'scope'=>'all') })
    @controller.instance_variable_set(:@workshop_dirty,true);assert_match(/biblioteca/,error { dispatch('piece_edges_apply','targets'=>[good],'scope'=>'all') })
    @controller.instance_variable_set(:@workshop_dirty,false);@controller.instance_variable_set(:@dirty,true)
    assert_equal true,dispatch('piece_edges_apply','targets'=>[good],'scope'=>'all')['changed'],'La guía sin guardar no frena'
  end
end
