# frozen_string_literal: true
# 0.8.63: la herramienta Herrajes completa (barra, vista previa, clic, Quitar y Deshacer) sobre los dobles de
# draw_component_double.rb más lo que usa HardwareModel. Muebles SINTÉTICOS. Simulado: NO es SketchUp.
require 'minitest/autorun'
require 'json'
require_relative 'draw_component_double'
module Sketchup
  Color=Struct.new(:red,:green,:blue,:alpha) unless const_defined?(:Color)
  class Face;def persistent_id;@persistent_id||=@model.next_id;end;end
  class Entities
    def add_instance(definition,transformation);@model.fail!(:add_instance);ComponentInstance.new(@model,definition,transformation).tap { |item| @items << item };end
    def add_circle(center,normal,radius,_segments)
      side=normal.y.abs>0.5 ? [[radius,0,0],[0,0,radius]] : [[radius,0,0],[0,radius,0]]
      [[[1,0],[0,1],[-1,0],[0,-1]].map { |a,b| Geom::Point3d.new(*center.to_a.each_with_index.map { |n,i| n+a*side[0][i]+b*side[1][i] }) }]
    end
  end
  class ComponentDefinition
    def get_attribute(dictionary,key,default=nil);(@attributes||{}).fetch([dictionary,key],default);end
    def set_attribute(dictionary,key,value);(@attributes||={})[[dictionary,key]]=value;end
  end
end
class HerrajesModel < Sketchup::ModelDouble
  Layers=Struct.new(:items) { def [](name);items[name];end;def add(name);items[name]=Sketchup::Layer.new(name,true);end }
  def attributes;@attributes||={};end
  def layers;@layers||=Layers.new({});end
  def get_attribute(dictionary,key,default=nil);attributes.fetch([dictionary,key],default);end
  def set_attribute(dictionary,key,value);fail!(:set_attribute);attributes[[dictionary,key]]=value;end
  def snapshot;super.merge(attributes:attributes.dup);end
  def restore(state);super;@attributes=state[:attributes].dup;end
end
class HerrajesPicker
  attr_accessor :paths
  def do_pick(*);end
  def count;(@paths||[]).length;end
  def path_at(i);@paths[i];end
  def leaf_at(i);@paths[i].last;end
end
class HerrajesView
  attr_accessor :drawing_color,:line_width
  attr_reader :draws,:draws2d,:texts,:pick_helper
  def initialize(picker);@pick_helper=picker;reset;end
  def reset;@draws=[];@draws2d=[];@texts=[];end
  def invalidate;end
  def vpwidth;1200;end
  def vpheight;800;end
  def draw(mode,points);@draws << [mode,points.length];end
  def draw2d(mode,points);@draws2d << [mode,points.length,drawing_color,line_width];end
  def draw_text(_point,text,_options={});@texts << text;end
  def screen_coords(point);Geom::Point3d.new(point.x*10,point.z*10,0);end
end
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../hardware_model'
require_relative '../hardware_brush_tool'
class HardwareBrushToolTest < Minitest::Test
  D=PlanosSanto::HardwareModel::DICTIONARY
  def setup
    @model=HerrajesModel.new;@furniture=group(@model.entities,'Bajo mesada')
    inside=@furniture.entities
    @side=piece(inside,'Lateral',[18,560,720],[0,0,0]);piece(inside,'Lateral',[18,560,720],[582,0,0]);piece(inside,'Fondo',[600,3,720],[0,560,0])
    @door=piece(inside,'Tablero',[596,18,380],[2,-18,338]);@front=piece(inside,'Frente',[596,18,330],[2,-18,4])
    @picker=HerrajesPicker.new;@view=HerrajesView.new(@picker);@events=[];@placed=0;@guard=true;@saved=[];@known=nil
    @tool=build
  end
  def build(options={})
    PlanosSanto::HardwareBrushTool.new(@model,options:options,on_event:lambda { |event| @events << event },guard:lambda { @guard },furniture_for:lambda { |_id| @known },
                                       on_placed:lambda { @placed+=1 },remember:lambda { |value| @saved << value })
  end
  def group(entities,name,at=[0,0,0]);Sketchup::Group.new(@model,@model.definitions.add_group,shift(at)).tap { |g| g.name=name;entities.items << g };end
  def shift(mm);Geom::Transformation.translation(Geom::Vector3d.new(*mm.map { |n| n/25.4 }));end
  def piece(entities,name,size,at)
    definition=@model.definitions.add(name);x,y,z=size.map { |n| n/25.4 }
    [[[0,0,0],[x,0,0],[x,y,0],[0,y,0]],[[0,0,z],[x,0,z],[x,y,z],[0,y,z]]].each { |ring| definition.entities.items << Sketchup::Face.new(@model,definition.entities,ring.map { |p| Geom::Point3d.new(*p) }) }
    entities.add_instance(definition,shift(at)).tap { |item| item.name=name }
  end
  def id(*path);path.map { |e| e.persistent_id.to_s }.join('/');end
  def point(*path);@picker.paths=[path+[path.last.definition.entities.first]];end
  def hover(*path);point(*path);@tool.onMouseMove(0,600,500,@view);end
  def click(*path);point(*path);@tool.onLButtonDown(0,600,500,@view);end
  def bar(label)
    key=@tool.ui_layout(@view)[:items].find { |item| item[3]==label } or flunk "no está «#{label}» en la barra"
    x0,y0,x1,y1=key[2];@tool.onLButtonDown(0,(x0+x1)/2,(y0+y1)/2,@view)
  end
  def drawn;@model.entities.grep(Sketchup::Group).select { |g| g.get_attribute(D,'role')=='group' }.flat_map { |g| g.entities.to_a };end
  def kinds;drawn.map { |item| item.get_attribute(D,'kind') }.tally;end
  def roles;PlanosSanto::HardwareModel.roles(@model);end
  def starts;@model.operations.count { |op| op[0]==:start };end
  def door;[@furniture,@door];end
  def front;[@furniture,@front];end

  def test_choose_and_touch_places_only_that_piece_in_one_undoable_operation
    @tool.activate
    assert_equal ['hardware',true,'door'],@events.last.values_at('mode','active','kind')
    hover(*door)
    assert_empty drawn;assert_equal 0,starts
    assert_match(/2 bisagras a la izquierda/,@events.last['message'])
    @tool.draw(@view)
    assert @view.draws2d.any? { |row| row[0]==1 && row[1]==3*24*2 },'Las bisagras se ven antes del clic'
    assert @view.texts.any? { |text| text.include?('2 bisagras a la izquierda') }
    click(*door)
    assert_equal({'hinge'=>2},kinds);assert_equal 1,starts;assert_equal 1,@placed
    assert_equal({id(*door)=>'door'},roles)
    assert_equal [id(@furniture)],PlanosSanto::HardwareModel.status(@model).map { |row| row['furnitureId'] }
    refute @events.any? { |event| event['changed'] },'No es pintura: el análisis no se rehace'
    bar('Cajón');click(*front)
    assert_equal({'hinge'=>2,'runner'=>2},kinds)
    @model.undo!
    assert_equal({'hinge'=>2},kinds);assert_equal({id(*door)=>'door'},roles)
    @model.undo!
    assert_empty drawn;assert_empty roles
  end

  def test_touching_again_replaces_and_the_side_is_chosen_in_the_bar
    @tool.activate;click(*door);bar('Derecha');click(*door)
    assert_equal({'hinge'=>2},kinds)
    assert_equal ['right'],drawn.map { |item| item.get_attribute(D,'side') }.uniq
    assert_equal({'kind'=>'door','side'=>'right'},@saved.last)
    # Tocar la bisagra dibujada vale por su puerta.
    hinge=drawn.first;box=@model.entities.grep(Sketchup::Group).last
    @tool.onKeyDown(39,0,0,@view)
    @picker.paths=[[box,hinge,hinge.definition.entities.first.definition.entities.first]]
    @tool.onLButtonDown(0,600,500,@view)
    assert_equal ['left'],drawn.map { |item| item.get_attribute(D,'side') }.uniq
    assert_equal 1,@model.entities.grep(Sketchup::Group).count { |g| g.get_attribute(D,'role')=='group' }
  end

  def test_sliding_puts_two_rails_and_a_door_replaces_them
    @tool.activate;bar('Corrediza');click(*door)
    assert_equal({'rail'=>2},kinds);assert_equal({id(*door)=>'sliding'},roles)
    assert_equal 2,PlanosSanto::HardwareModel.status(@model)[0]['rails']
    assert_equal ['Planos Santo · Riel 596 mm'],drawn.map { |item| item.definition.name }.uniq,'Del ancho de la hoja'
    bar('Puerta');click(*door)
    assert_equal({'hinge'=>2},kinds);assert_equal({id(*door)=>'door'},roles)
  end

  def test_remove_takes_only_that_piece_and_says_when_there_is_nothing
    @tool.activate;click(*door);bar('Cajón');click(*front);bar('Quitar')
    hover(*front);assert_match(/Quitar 2 correderas/,@events.last['message'])
    click(*front)
    assert_equal({'hinge'=>2},kinds)
    assert_equal({id(*door)=>'door',id(*front)=>'none'},roles,'Se llama «Frente»: queda dicho que no lleva')
    count=starts;click(*front)
    assert_equal count,starts;assert_nil @events.last['error'];assert_match(/No tiene herrajes/,@events.last['message'])
    click(*door)
    assert_empty drawn;assert_equal({id(*front)=>'none'},roles,'«Tablero» vuelve a decidirlo el nombre')
    refute @model.entities.grep(Sketchup::Group).any? { |g| g.get_attribute(D,'role')=='group' },'No queda un grupo vacío'
  end

  def test_a_piece_that_cannot_have_it_says_why_and_nothing_is_written
    floor=piece(@furniture.entities,'Piso',[564,560,18],[18,0,0]);@tool.activate
    hover(@furniture,floor)
    assert_match(/acostada/,@events.last['error']);assert_equal 'blocked',@tool.cursor_name
    click(@furniture,floor)
    assert_match(/acostada/,@events.last['error'])
    @door.locked=true;click(*door);assert_match(/bloqueado/,@events.last['error'])
    @door.locked=false;@guard=false;click(*door);assert @events.last['error']
    assert_empty drawn;assert_equal 0,starts
  end

  def test_a_failure_leaves_the_model_as_it_was
    @tool.activate;click(*door);before=@model.state
    @model.fail_at=:add_instance;click(*front.tap { bar('Cajón') })
    assert_match(/quedó como estaba/,@events.last['error'])
    assert_equal before,@model.state;assert_equal 1,@placed
    @model.fail_at=:set_attribute;click(*front)
    assert_equal before,@model.state
  end

  def test_the_guide_gives_the_furniture_its_name_side_and_heights
    @known={'id'=>id(@furniture),'name'=>'M01 Bajo','hinges'=>{id(*door)=>{'side'=>'right','heights'=>[90,300]}}}
    @tool.activate;click(*door)
    assert_equal [['right',90],['right',300]],drawn.map { |item| [item.get_attribute(D,'side'),item.get_attribute(D,'heightMm')] }.sort
    assert_equal 'M01 Bajo',PlanosSanto::HardwareModel.status(@model)[0]['furnitureName']
  end

  def test_a_loose_door_works_without_furniture
    leaf=piece(@model.entities,'Puerta',[500,18,1200],[3000,0,0]);@tool.activate;click(leaf)
    assert_equal({'hinge'=>3},kinds);assert_equal({id(leaf)=>'door'},roles)
    refute PlanosSanto::HardwareModel.status(@model)[0]['orphan']
  end

  def test_keys_change_what_is_placed_and_escape_ends
    @tool.activate
    assert_equal 'door',@tool.kind
    @tool.onKeyDown(9,0,0,@view);assert_equal 'drawer',@tool.kind
    refute @tool.onKeyDown(37,0,0,@view),'El lado es solo de las puertas'
    2.times { @tool.onKeyDown(9,0,0,@view) };assert_equal 'remove',@tool.kind;assert_equal 'remove',@tool.cursor_name
    @tool.onKeyDown(9,0,0,@view);assert_equal 'door',@tool.kind
    @tool.onKeyDown(37,0,0,@view);assert_equal 'left',@tool.hinge_side
    @tool.onKeyDown(37,0,0,@view);assert_equal 'auto',@tool.hinge_side
    @tool.onKeyDown(27,0,0,@view)
    refute @events.last['active']
    assert_equal ['sliding','right'],build('kind'=>'sliding','side'=>'right').then { |tool| [tool.kind,tool.hinge_side] }
    assert_equal ['door','auto'],build('kind'=>'x','side'=>nil).then { |tool| [tool.kind,tool.hinge_side] }
  end

  def test_the_bar_fits_and_never_paints
    @tool.activate;@tool.draw(@view)
    assert_equal %w[Puerta Cajón Corrediza Quitar Automático Izquierda Derecha],@tool.ui_layout(@view)[:items].map { |item| item[3] }
    narrow=HerrajesView.new(@picker);narrow.define_singleton_method(:vpwidth) { 380 }
    @tool.ui_layout(narrow)[:items].each { |item| assert item[2][0]>=0 && item[2][2]<=380,item[3] }
    bar('Cajón');assert_equal 4,@tool.ui_layout(@view)[:items].length,'Sin franja de lados'
    assert_raises(PlanosSanto::ExportError) { @tool.apply_targets([]) }
    assert_raises(PlanosSanto::ExportError) { @tool.queue({}) }
  end

  # Revisión 0.8.63: los costados de la caja no son los laterales del mueble, aunque no se llamen «cajón».
  def test_a_drawer_built_in_its_own_group_uses_the_cabinet_sides
    box=group(@furniture.entities,'Cajon 1');face=piece(box.entities,'Frente',[596,18,200],[2,-18,4])
    piece(box.entities,'Costado',[15,450,150],[44,0,30]);piece(box.entities,'Costado',[15,450,150],[541,0,30])
    @tool.activate;bar('Cajón');click(@furniture,box,face)
    assert_equal [24.3,575.8],drawn.map { |item| (item.transformation.to_a[12]*25.4+0.001).round(1) }.sort
    assert_equal [id(@furniture)],PlanosSanto::HardwareModel.status(@model).map { |row| row['furnitureId'] }
    # Un módulo dentro de un mueble más grande, pegado a sus vecinos, conserva sus propios laterales.
    @model.undo!;kitchen=group(@model.entities,'Cocina',[5000,0,0])
    faces=[0,600,1200].map do |x|
      unit=group(kitchen.entities,'Bajo',[x,0,0]);[0,582].each { |at| piece(unit.entities,'Lateral',[18,560,720],[at,0,0]) }
      [kitchen,unit,piece(unit.entities,'Frente',[596,18,330],[2,-18,4])]
    end
    click(*faces[1]);assert_equal [5624.3,6175.8],drawn.map { |item| (item.transformation.to_a[12]*25.4+0.001).round(1) }.sort
  end
  def test_two_low_fronts_that_touch_are_two_drawers
    %w[Frente Tablero].each do |name|
      fronts=group(@furniture.entities,'Frentes');low,high=[4,164].map { |z| piece(fronts.entities,name,[596,18,160],[2,-18,z]) }
      @tool.activate;bar('Cajón');before=drawn.length
      click(@furniture,fronts,low);click(@furniture,fronts,high)
      assert_equal before+4,drawn.length,name
      assert_equal %w[drawer drawer],roles.values_at(id(@furniture,fronts,low),id(@furniture,fronts,high)),name
    end
  end
  def test_a_framed_door_keeps_which_pieces_form_it
    leaf=group(@furniture.entities,'P marco')
    parts=[['Larguero',[60,18,700],[2,-18,4]],['Larguero',[60,18,700],[538,-18,4]],['Travesaño',[476,18,60],[62,-18,4]],['Travesaño',[476,18,60],[62,-18,644]],['Panel',[476,6,580],[62,-12,64]]]
          .map { |row| piece(leaf.entities,*row) }
    ids=parts.map { |part| id(@furniture,leaf,part) }
    @tool.activate;bar('Derecha');click(@furniture,leaf,parts[4])
    lead=ids.find { |part| roles[part]=='door' };assert_includes ids[0,2],lead
    assert_equal ["part:#{lead}"]*4,roles.values_at(*(ids-[lead]))
    # Quitarla olvida también las partes.
    bar('Quitar');click(@furniture,leaf,parts[2])
    assert_empty drawn;assert_empty roles
  end
  # Al abrir un grupo SketchUp informa sus vértices en otras coordenadas: lo medido antes ya no vale.
  def test_opening_a_group_measures_again
    @tool.activate;hover(*door)
    seen=@tool.instance_variable_get(:@measured);refute_empty seen
    @tool.define_singleton_method(:open_key) { [:abierto] }
    hover(*front);hover(*door)
    refute_same seen,@tool.instance_variable_get(:@measured)
  end
end
