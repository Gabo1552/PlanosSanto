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
    assert_match(/2 bisagras codo 0 a la izquierda/,@events.last['message'])
    @tool.draw(@view)
    assert @view.draws2d.any? { |row| row[0]==1 && row[1]==3*24*2 },'Las bisagras se ven antes del clic'
    assert @view.texts.any? { |text| text.include?('→ 2 bisagras a la izquierda') }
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
    assert_equal({'kind'=>'door','side'=>'right','close'=>'common','runner'=>'telescopic','pistons'=>'both','heights'=>'auto','rail'=>'closet','place'=>'auto','color'=>'negro','led'=>'bottom','ledEdge'=>'front'},@saved.last)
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
    assert_equal ['Planos Santo · Riel placard 596 mm'],drawn.map { |item| item.definition.name }.uniq,'Por delante del cuerpo, sin techo ni piso: del ancho de la hoja'
    bar('Puerta');click(*door)
    assert_equal({'hinge'=>2},kinds);assert_equal({id(*door)=>'door'},roles)
  end

  # 0.9.3: un solo par de rieles por hueco, del tipo elegido en la barra, y uno de los de antes se va al volver a tocar.
  def test_two_sliding_leaves_share_one_pair_and_the_kind_is_kept
    closet=group(@model.entities,'Placard');inside=closet.entities;setups=lambda { PlanosSanto::HardwareModel.setups(@model) }
    [[18,0],[1782,0]].each { |x,_| piece(inside,'Lateral',[18,600,2400],[x-(x==18 ? 18 : 0),0,0]) }
    piece(inside,'Piso',[1764,600,18],[18,0,0]);piece(inside,'Techo',[1764,600,18],[18,0,2382])
    one=[closet,piece(inside,'Puerta corrediza',[900,18,2300],[18,10,48])];two=[closet,piece(inside,'Puerta corrediza',[900,18,2300],[882,32,48])]
    old=lambda { |side,z| {'pieceId'=>id(*two),'kind'=>'rail','side'=>side,'lengthMm'=>900,'matrix'=>[1.0,0,0,0,0,1.0,0,0,0,0,1.0,0,882.0,41.0,z,1.0]} }
    PlanosSanto::HardwareModel.brush(@model,id:closet.persistent_id.to_s,name:'Placard',placements:[old.call('top',2348.0),old.call('bottom',38.0)],parts:[id(*two)],roles:{id(*two)=>'sliding'})
    @tool.activate;bar('Corrediza');click(*one)
    assert_equal({'rail'=>2},kinds);assert_equal [[id(*one),1764.0,'closet',40.0]],drawn.map { |item| %w[pieceId lengthMm type widthMm].map { |key| item.get_attribute(D,key) } }.uniq
    assert_equal({id(*one)=>'riel closet 1764 40'},PlanosSanto::HardwareModel.status(@model)[0]['specs'])
    before=starts;bar('Oficina');click(*two)
    assert_equal before+1,starts,'Un clic es una operación'
    assert_equal({'rail'=>2},kinds);assert_equal [[id(*one),'office']],drawn.map { |item| %w[pieceId type].map { |key| item.get_attribute(D,key) } }.uniq
    assert_equal({id(*one)=>'sliding',id(*two)=>'sliding'},roles);assert_equal({id(*one)=>{'rail'=>'office'}},setups.call)
    # Quitar desde cualquiera de las hojas: el riel es de las dos.
    bar('Quitar');hover(*two);assert_match(/Quitar 2 rieles/,@events.last['message']);click(*two)
    assert_empty drawn;assert_equal({id(*one)=>'none',id(*two)=>'none'},roles)
    @model.undo!;assert_equal({'rail'=>2},kinds)
  end

  # 0.9.3: el riel es del hueco y el tirador de cada hoja: poner uno no toca al otro.
  def test_sliding_leaves_keep_their_handles_and_their_shared_rails
    closet=group(@model.entities,'Placard');inside=closet.entities
    [0,1782].each { |x| piece(inside,'Lateral',[18,600,2400],[x,0,0]) }
    piece(inside,'Piso',[1764,600,18],[18,0,0]);piece(inside,'Techo',[1764,600,18],[18,0,2382])
    one=[closet,piece(inside,'Puerta corrediza',[900,18,2300],[18,10,48])];two=[closet,piece(inside,'Puerta corrediza',[900,18,2300],[882,32,48])]
    @tool.activate;bar('Tirador');bar('Abajo');click(*one);bar('Automática');click(*two)
    # Cada una del costado de la punta de su hueco; sola, a 1050 del piso (0.9.4).
    assert_equal [[48.0,10.0,172.0],[1752.0,32.0,1050.0]],spots('handle')
    bar('Corrediza');bar('Oficina');click(*two)
    assert_equal({'handle'=>2,'rail'=>2},kinds);assert_equal [[48.0,10.0,172.0],[1752.0,32.0,1050.0]],spots('handle').sort
    assert_equal({id(*one)=>{'handle'=>'bottom','rail'=>'office'},id(*two)=>{'handle'=>'auto'}},setups)
    bar('Placard');click(*one)
    assert_equal({'handle'=>'bottom','rail'=>'closet'},setups[id(*one)]);assert_equal({'handle'=>2,'rail'=>2},kinds)
    bar('Tirador');bar('Arriba');click(*one)
    assert_equal({'handle'=>2,'rail'=>2},kinds);assert_equal({'handle'=>'top','rail'=>'closet'},setups[id(*one)])
    assert_equal ['closet'],drawn.select { |item| item.get_attribute(D,'kind')=='rail' }.map { |item| item.get_attribute(D,'type') }.uniq
  end

  # 0.9.4: la hoja del medio va sin tirador; si lo piden con la herramienta se pone, se avisa y después se conserva.
  def test_the_middle_sliding_leaf_gets_a_handle_only_when_asked
    closet=group(@model.entities,'Placard');inside=closet.entities
    [0,1782].each { |x| piece(inside,'Lateral',[18,600,2400],[x,0,0]) }
    piece(inside,'Piso',[1764,600,18],[18,0,0]);piece(inside,'Techo',[1764,600,18],[18,0,2382])
    one,two,three=[0,1,2].map { |i| [closet,piece(inside,'Puerta corrediza',[608,18,2300],[18+i*578,10+i*22,48])] }
    @tool.activate;bar('Corrediza');[one,two,three].each { |leaf| click(*leaf) };bar('Tirador');[one,three].each { |leaf| click(*leaf) }
    refute_match(/hoja del medio/,@events.last['message'])
    assert_equal [[48.0,10.0,1050.0],[1752.0,54.0,1050.0]],spots('handle').sort
    bar('Cerradura');click(*two);assert_equal({'rail'=>2,'handle'=>2,'lock'=>1},kinds)
    warned=/Es la hoja del medio: un tirador que sobresale choca con la vecina; usá uno embutido\./
    bar('Tirador');hover(*two);@view.reset;@tool.draw(@view);assert @view.texts.any? { |text| text.include?('hoja del medio') }
    click(*two);assert_match(/\AListo: .*#{warned.source} Tocá otra/,@events.last['message']);assert_equal({'rail'=>2,'handle'=>3,'lock'=>1},kinds);assert_equal 'auto',setups[id(*two)]['handle']
    bar('Corrediza');click(*two);assert_equal({'rail'=>2,'handle'=>3,'lock'=>1},kinds)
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
    6.times { @tool.onKeyDown(9,0,0,@view) };assert_equal 'remove',@tool.kind;assert_equal 'remove',@tool.cursor_name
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
    assert_equal [*%w[Puerta Cajón Corrediza Pistón Tirador Cerradura LED Quitar Automático Izquierda Derecha Común Suave Automática],'A mano'],@tool.ui_layout(@view)[:items].map { |item| item[3] }
    narrow=HerrajesView.new(@picker);narrow.define_singleton_method(:vpwidth) { 380 }
    @tool.ui_layout(narrow)[:items].each { |item| assert item[2][0]>=0 && item[2][2]<=380,item[3] }
    # Los títulos de los grupos no son botones, y sin lugar se van.
    assert_equal %w[Cierre Altura],@tool.ui_layout(@view)[:bands][:groups].map(&:first)
    rects=@tool.ui_layout(@view)[:items].last(7).map { |item| item[2] };rects.each_cons(2) { |a,b| assert a[2]<=b[0] }
    assert_nil @tool.ui_layout(narrow)[:bands][:groups]
    bar('Cajón');assert_equal [*%w[Telescópica Oculta Común Suave Automática],'A mano'],@tool.ui_layout(@view)[:items].drop(8).map { |item| item[3] }
    @tool.ui_layout(narrow)[:items].each { |item| assert item[2][0]>=0 && item[2][2]<=380,item[3] }
    bar('Corrediza');assert_equal %w[Placard Oficina],@tool.ui_layout(@view)[:items].drop(8).map { |item| item[3] }
    assert_raises(PlanosSanto::ExportError) { @tool.apply_targets([]) }
    assert_raises(PlanosSanto::ExportError) { @tool.queue({}) }
  end

  # ---- 0.8.65: tipo, cierre, alturas y pistones.
  def setups;PlanosSanto::HardwareModel.setups(@model);end
  # Contesta el cuadro de SketchUp con esos valores y devuelve lo que preguntó.
  def answering(values)
    asked=[];ui=Module.new;ui.define_singleton_method(:inputbox) { |labels,defaults,title| asked << [labels,defaults,title];values }
    old=Object.const_defined?(:UI) ? Object.const_get(:UI) : nil
    Object.send(:remove_const,:UI) if old
    Object.const_set(:UI,ui)
    yield;asked
  ensure
    Object.send(:remove_const,:UI) if Object.const_defined?(:UI)
    Object.const_set(:UI,old) if old
  end
  def bottoms(kind='runner');drawn.select { |item| item.get_attribute(D,'kind')==kind }.map { |item| (item.transformation.to_a[14]*25.4).round(1) }.uniq.sort;end
  def test_a_hidden_runner_is_another_shape_at_another_height
    @tool.activate;bar('Cajón');click(*front)
    assert_equal [34.0],bottoms;assert_equal({id(*front)=>{'close'=>'common','runner'=>'telescopic'}},setups)
    assert_equal ['Planos Santo · Corredera 500 mm'],drawn.map { |item| item.definition.name }.uniq
    bar('Oculta');bar('Suave');hover(*front)
    assert_match(/Par de correderas ocultas de 500 mm, cierre suave/,@events.last['message'])
    click(*front)
    assert_equal({'runner'=>2},kinds);assert_equal [14.0],bottoms
    assert_equal ['Planos Santo · Corredera oculta 500 mm'],drawn.map { |item| item.definition.name }.uniq
    assert_equal({id(*front)=>{'close'=>'soft','runner'=>'hidden'}},setups)
    assert_equal({id(*front)=>'hidden 10 a 4'},PlanosSanto::HardwareModel.status(@model)[0]['specs'])
    @model.undo!
    assert_equal 'telescopic',setups[id(*front)]['runner'];assert_equal [34.0],bottoms
  end
  def test_heights_by_hand_ask_and_are_kept
    @tool.activate;bar('Cajón');bar('A mano')
    asked=answering(['100,5']) { click(*front) }
    assert_equal [['30']],asked.map { |row| row[1] };assert_equal [104.5],bottoms
    # Con la altura automática, la escrita se conserva; vacío, vuelve la de siempre.
    bar('Automática');click(*front);assert_equal [104.5],bottoms
    bar('A mano');answering(['']) { click(*front) };assert_equal [34.0],bottoms;refute setups[id(*front)].key?('height')
    count=starts;answering(false) { click(*front) };assert_equal count,starts;assert_match(/No se cambió nada/,@events.last['message'])
    [['9999'],['abc'],['-5']].each { |bad| answering(bad) { click(*front) };assert @events.last['error'],bad.inspect }
    assert_equal count,starts
    bar('Puerta');answering(%w[300 80]) { click(*door) }
    assert_equal [80.0,300.0],drawn.map { |item| item.get_attribute(D,'heightMm') }.compact.sort
    answering(%w[80 100]) { click(*door) };assert_match(/menos de 60 mm/,@events.last['error'])
  end
  def test_heights_by_hand_win_over_the_guide_until_they_are_emptied
    @known={'id'=>id(@furniture),'name'=>'M01','hinges'=>{id(*door)=>{'side'=>'left','heights'=>[90,250]}}}
    @tool.activate;bar('A mano')
    asked=answering(%w[70 310]) { click(*door) };assert_equal %w[90 250],asked[0][1]
    assert_equal [70.0,310.0],setups[id(*door)]['heights']
    answering(['','']) { click(*door) }
    assert_equal [[],[95.0,285.0]],[setups[id(*door)]['heights'],drawn.map { |item| item.get_attribute(D,'heightMm') }.sort]
  end
  def test_pistons_go_on_a_lift_up_door_with_the_hinges_on_top
    @tool.activate;bar('Pistón');hover(*door)
    assert_match(/2 pistones de 80 N y 2 bisagras arriba/,@events.last['message']);@tool.draw(@view)
    click(*door)
    assert_equal({'hinge'=>2,'piston'=>2},kinds);assert_equal({id(*door)=>'door'},roles)
    assert_equal ['top'],drawn.select { |item| item.get_attribute(D,'kind')=='hinge' }.map { |item| item.get_attribute(D,'side') }.uniq
    assert_equal({'lift'=>true,'pistons'=>'both'},setups[id(*door)])
    row=PlanosSanto::HardwareModel.status(@model)[0];assert_equal [2,2,{}],row.values_at('hinges','pistons','sides')
    bar('Izquierda');answering(%w[300 120]) { bar('A mano');click(*door) }
    assert_equal({'hinge'=>2,'piston'=>1},kinds);assert_equal [300.0,120.0],setups[id(*door)]['pistonAt']
    answering(%w[100 90]) { click(*door) };assert_match(/no entra así/,@events.last['error'])
    # Como puerta común pierde los pistones; Quitar olvida todo.
    bar('Puerta');bar('Automática');click(*door)
    assert_equal({'hinge'=>2},kinds);assert_equal({'close'=>'common'},setups[id(*door)])
    bar('Quitar');click(*door);assert_empty setups
  end
  # 0.8.66: el codo sale de cómo tapa la puerta; el elegido en la ventana manda y se conserva al volver a tocar.
  def test_the_elbow_is_drawn_saved_and_kept
    @tool.activate;click(*door);assert_equal ['Planos Santo · Bisagra codo 0'],drawn.map { |item| item.definition.name }.uniq
    refute PlanosSanto::HardwareModel.status(@model)[0].key?('codos')
    setup=setups;setup[id(*door)]=(setup[id(*door)] || {}).merge('codo'=>18);@model.set_attribute(D,'setups_v1',JSON.generate(setup))
    hover(*door);assert_match(/2 bisagras codo 18/,@events.last['message']);@tool.draw(@view)
    click(*door);assert_equal ['Planos Santo · Bisagra codo 18'],drawn.map { |item| item.definition.name }.uniq
    assert_equal({id(*door)=>18},PlanosSanto::HardwareModel.status(@model)[0]['codos']);assert_equal 18,setups[id(*door)]['codo']
  end
  def test_what_another_version_saved_stays
    @model.set_attribute(D,'setups_v1',JSON.generate(id(*front)=>{'marca'=>'X','runner'=>'futura'},'77'=>{'close'=>'soft','otro'=>1}))
    @tool.activate;bar('Cajón');click(*front)
    assert_equal({id(*front)=>{'marca'=>'X','close'=>'common','runner'=>'telescopic'},'77'=>{'close'=>'soft','otro'=>1}},JSON.parse(@model.get_attribute(D,'setups_v1')))
    @model.set_attribute(D,'setups_v1','{roto');before=@model.state
    click(*front);assert_match(/No se sobrescribieron/,@events.last['error']);assert_equal before,@model.state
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
  # ---- 0.9.3: tirador y cerradura.
  def spots(kind);drawn.select { |item| item.get_attribute(D,'kind')==kind }.map { |item| item.transformation.to_a[12,3].map { |n| (n*25.4).round(1) } };end
  def test_a_handle_goes_on_without_touching_the_hinges_and_follows_their_side
    @tool.activate;click(*door);bar('Tirador');hover(*door)
    assert_match(/Tirador negro de 128 mm a la derecha/,@events.last['message'])
    count=starts;click(*door)
    assert_equal count+1,starts;assert_equal({'hinge'=>2,'handle'=>1},kinds)
    # Bajo mesada: a 30 del borde y el agujero de arriba a 60.
    assert_equal [[568.0,-18.0,594.0]],spots('handle');assert_equal({'close'=>'common','handle'=>'auto'},setups[id(*door)])
    # Otro lado de bisagras: el tirador pasa al otro costado, sin pedirlo.
    bar('Puerta');bar('Derecha');click(*door)
    assert_equal({'hinge'=>2,'handle'=>1},kinds);assert_equal [[32.0,-18.0,594.0]],spots('handle')
    bar('Tirador');bar('Abajo');click(*door)
    assert_equal({'hinge'=>2,'handle'=>1},kinds);assert_equal [[32.0,-18.0,462.0]],spots('handle');assert_equal 'bottom',setups[id(*door)]['handle']
    @model.undo!;assert_equal [[32.0,-18.0,594.0]],spots('handle')
    status=PlanosSanto::HardwareModel.status(@model)[0]
    assert_equal [1,{id(*door)=>'128 negro 30 x 256'}],status.values_at('handles','handleSpecs')
  end
  def test_a_drawer_front_and_an_unnamed_leaf_get_theirs
    @tool.activate;bar('Tirador');click(*front)
    assert_equal [[300.0,-18.0,274.0]],spots('handle');assert_equal 'drawer',roles[id(*front)]
    # Marcada sin herrajes: no se adivina.
    bar('Quitar');click(*front);bar('Tirador');click(*front)
    assert_match(/Está marcada sin herrajes/,@events.last['error']);assert_empty drawn
  end
  def test_the_handle_of_the_window_and_the_name_of_the_furniture
    @known={'id'=>id(@furniture),'name'=>'Alacena','hinges'=>{},'withoutHandle'=>[id(*door)]}
    @tool=build('kind'=>'handle','centers'=>0,'color'=>'aluminio');@tool.activate
    @model.set_attribute(D,PlanosSanto::HardwareModel::ROLES_KEY,JSON.generate(id(*door)=>'door'))
    click(*door)
    assert_equal [[568.0,-18.0,398.0]],spots('handle');item=drawn.find { |row| row.get_attribute(D,'kind')=='handle' }
    assert_equal [0,'aluminio'],%w[lengthMm type].map { |key| item.get_attribute(D,key) }
    assert_equal({'handle'=>'auto'},setups[id(*door)],'Puesto a propósito: manda sobre la guía')
  end
  def test_a_job_without_handles_says_so
    @tool=build('kind'=>'handle','centers'=>128,'color'=>'negro','handles'=>false);@tool.activate;click(*door)
    assert_match(/va sin tiradores/,@events.last['error']);assert_empty drawn
    # La cerradura no depende de eso.
    bar('Cerradura');click(*door);assert_equal({'lock'=>1},kinds)
  end
  def test_handle_and_lock_heights_by_hand
    @tool.activate;click(*door);bar('Tirador');bar('A mano')
    asked=answering(['150,5']) { click(*door) }
    assert_equal ['256'],asked[0][1];assert_match(/Altura del tirador/,asked[0][2]);assert_equal 150.5,setups[id(*door)]['handle'];assert_equal [488.5],bottoms('handle')
    answering(['20']) { click(*door) };assert_match(/no sirve: va entre 79 y 301/,@events.last['error'])
    answering(['']) { click(*door) };assert_equal 'auto',setups[id(*door)]['handle'];assert_equal [594.0],bottoms('handle')
    bar('Cerradura');click(*door)
    # Al medio de la puerta choca con el tirador: va corrida.
    assert_equal({'hinge'=>2,'handle'=>1,'lock'=>1},kinds);assert_equal [338+157.0],bottoms('lock');assert_equal true,setups[id(*door)]['lock']
    bar('A mano');answering(['60']) { click(*door) }
    assert_equal [398.0],bottoms('lock');assert_equal 60.0,setups[id(*door)]['lock']
    # Volver a poner el tirador conserva la altura escrita de la cerradura.
    bar('Tirador');bar('Abajo');click(*door)
    assert_equal [398.0],bottoms('lock');assert_equal({'hinge'=>2,'handle'=>1,'lock'=>1},kinds)
  end
  # 0.9.4: los dos encimados se dicen en el cartel y en el «Listo», se ponga primero el que se ponga.
  def test_a_lock_on_top_of_the_handle_is_said_in_both_orders
    clash='La cerradura choca con el tirador: cambiá la altura de uno de los dos.'
    said=lambda do
      assert_match(/\AListo: .*#{Regexp.escape(clash)} Tocá otra/,@events.last['message'])
      hover(*door);@view.reset;@tool.draw(@view);assert @view.texts.any? { |text| text.include?('choca con el tirador') },@view.texts.inspect
    end
    @tool.activate;click(*door);bar('Tirador');bar('Abajo');click(*door);bar('Cerradura');bar('A mano');answering(['300']) { click(*door) }
    refute_match(/choca/,@events.last['message'])
    bar('Tirador');bar('A mano');answering(['250']) { click(*door) };said.call
    # Tocar otra cosa de la misma puerta los rehace donde están: también se dice.
    bar('Puerta');bar('Automática');click(*door);said.call
    bar('Tirador');bar('Abajo');click(*door);refute_match(/choca/,@events.last['message'])
    bar('Cerradura');bar('A mano');answering(['200']) { click(*door) };said.call
    answering(['']) { click(*door) };refute_match(/choca/,@events.last['message']);hover(*door);@view.reset;@tool.draw(@view);assert(@view.texts.none? { |text| text.include?('choca') })
  end
  def test_a_handle_that_does_not_fit_is_not_placed_and_an_old_one_goes
    low=[@furniture,piece(@furniture.entities,'Puerta',[596,18,120],[2,-18,722])]
    @tool=build('kind'=>'handle','centers'=>64);@tool.activate;click(*low);assert_equal({'handle'=>1},kinds)
    # Quedó uno de 128 de una versión anterior: al ponerle la cerradura se saca, y se dice.
    drawn.first.set_attribute(D,'lengthMm',128)
    bar('Cerradura');click(*low);assert_equal({'lock'=>1},kinds);assert_match(/Listo: .*El tirador de 128 mm no entra en 120 mm y se saca/,@events.last['message'])
    @tool=build('kind'=>'handle');@tool.activate;before=starts;click(*low)
    assert_equal 'El tirador de 128 mm no entra en 120 mm: elegí uno más corto.',@events.last['error'];assert_equal [{'lock'=>1},before],[kinds,starts]
  end
  # 0.9.4: cada grupo se mira con sus medidas: una cocina «con alacenas» no cuelga los bajos que tiene adentro.
  def test_the_name_of_the_furniture_does_not_win_over_what_is_drawn
    kitchen=group(@model.entities,'Cocina completa con alacenas')
    make=lambda { |name,z,tall,at| own=group(kitchen.entities,name,[at,0,z]);[[0],[582]].each { |x,_| piece(own.entities,'Lateral',[18,560,tall],[x,0,0]) };[kitchen,own,piece(own.entities,'Puerta',[596,18,tall-4],[2,-18,2])] }
    low=make.call('Mueble 1',0,720,0);high=make.call('Mueble 2',1400,700,0);alone=make.call('Alacena',0,700,1000);both=make.call('Bajo superior',0,720,2000)
    @tool.activate;bar('Tirador')
    {low=>718-124.0,high=>1402+124.0,alone=>126.0,both=>718-124.0}.each { |path,z| before=drawn;click(*path);assert_equal [z],(drawn-before).map { |item| (item.transformation.to_a[14]*25.4).round(1) },path[1].name }
  end

  # 0.9.4: lo que hace SketchUp con un grupo abierto: lo de adentro se informa en coordenadas del mundo.
  def opened(path)
    world=path.inject(Geom::Transformation.new) { |t,entity| t*entity.transformation };inside=path.last.definition.entities.to_a
    move=lambda { |by| inside.each { |entity| entity.is_a?(Sketchup::Face) ? entity.instance_variable_set(:@points,entity.points.map { |point| by*point }) : entity.transformation=by*entity.transformation } }
    move.call(world);@model.active_path=path
    yield
  ensure
    move.call(world.inverse);@model.active_path=nil
  end
  def test_an_open_piece_is_refused_and_an_open_cabinet_is_measured_right
    turn=Geom::Transformation.rotation_z(0.3);room=group(@model.entities,'Cocina');room.transformation=shift([500,200,0])*turn
    cabinet=group(room.entities,'Bajo',[100,0,0]);_,ld,leaf=[['Lateral',[18,560,720],[0,0,0]],['Lateral',[18,560,720],[582,0,0]],['Puerta',[596,18,716],[2,-18,2]]].map { |row| piece(cabinet.entities,*row) }
    path=[room,cabinet,leaf];plan=lambda { @tool.instance_variable_set(:@generation,@tool.instance_variable_get(:@generation)+1);hover(*path);@tool.instance_variable_get(:@plan)[1].values_at(:placements,:error) }
    %w[door handle lock].each do |kind|
      @tool=build('kind'=>kind);@tool.activate;closed,=plan.call;refute_empty closed
      [[room],[room,cabinet]].each do |open|
        opened(open) { now,error=plan.call;assert_nil error;assert_equal closed.length,now.length;closed.zip(now).each { |a,b| a['matrix'].zip(b['matrix']).each { |m,n| assert_in_delta m,n,0.02,"#{kind} con #{open.last.name} abierto" } } }
      end
      opened(path) { assert_equal [nil,PlanosSanto::OpenContext::PIECE],plan.call;before=starts;click(*path);assert_equal [PlanosSanto::OpenContext::PIECE,before],[@events.last['error'],starts] }
      # Con una de al lado abierta, la puerta no se puede tocar.
      opened([room,cabinet,ld]) { before=starts;click(*path);assert_match(/fuera del contexto/,@events.last['error']);assert_equal before,starts }
      assert_equal closed,plan.call[0]
    end
    assert_empty drawn
  end
  def test_remove_on_the_handle_takes_only_the_handle
    @tool.activate;click(*door);bar('Tirador');click(*door);bar('Cerradura');click(*door);bar('Quitar')
    on=lambda { |kind| item=drawn.find { |row| row.get_attribute(D,'kind')==kind };box=@model.entities.grep(Sketchup::Group).find { |g| g.get_attribute(D,'role')=='group' };@picker.paths=[[box,item,item.definition.entities.first.definition.entities.first]] }
    on.call('handle');@tool.onMouseMove(0,600,500,@view);assert_match(/Quitar 1 tirador\b/,@events.last['message'])
    @tool.onLButtonDown(0,600,500,@view)
    assert_equal({'hinge'=>2,'lock'=>1},kinds);assert_equal({'close'=>'common','handle'=>'none','lock'=>true},setups[id(*door)]);assert_equal({id(*door)=>'door'},roles)
    on.call('lock');@tool.onLButtonDown(0,600,500,@view)
    assert_equal({'hinge'=>2},kinds);assert_equal({'close'=>'common','handle'=>'none'},setups[id(*door)])
    click(*door);assert_empty drawn
  end
  def test_a_drawn_handle_is_not_repeated
    piece(@furniture.entities,'Tirador barra',[12,30,160],[560,-48,500]);@tool.activate;bar('Tirador');click(*door)
    assert_match(/Ya tiene un tirador dibujado/,@events.last['error']);assert_empty drawn
  end
  def test_narrow_views_wrap_the_tabs
    @tool.activate;narrow=HerrajesView.new(@picker);narrow.define_singleton_method(:vpwidth) { 500 }
    layout=@tool.ui_layout(narrow);tabs=layout[:items].first(8).map { |item| item[2] }
    assert_equal 2,tabs.map { |rect| rect[1] }.uniq.length;assert_equal tabs.map { |rect| rect[3] }.max,layout[:bands][:top][3]
    assert(tabs.all? { |rect| rect[0]>=0 && rect[2]<=500 });assert_equal [layout[:bands][:top][3]],[layout[:bands][:sub][1]]
    assert_equal 1,@tool.ui_layout(@view)[:items].first(8).map { |item| item[2][1] }.uniq.length
    # El nombre entra entero en su pestaña, y ninguna tapa a otra, en cualquier ancho desde 300.
    300.step(1200,20) do |width|
      view=HerrajesView.new(@picker);view.define_singleton_method(:vpwidth) { width };own=@tool.ui_layout(view)[:items].first(8)
      own.each { |item| assert item[2][2]-item[2][0]>=@tool.send(:text_width,view,item[3]),"#{item[3]} en #{width}";assert item[2][0]>=0 && item[2][2]<=width }
      own.combination(2) { |a,b| assert a[2][2]<=b[2][0]+1 || b[2][2]<=a[2][0]+1 || a[2][3]<=b[2][1] || b[2][3]<=a[2][1],"#{a[3]} y #{b[3]} en #{width}" }
    end
  end
  # Al abrir un grupo SketchUp informa sus vértices en otras coordenadas: lo medido antes ya no vale.
  def test_opening_a_group_measures_again
    @tool.activate;hover(*door)
    seen=@tool.instance_variable_get(:@measured);refute_empty seen
    @tool.define_singleton_method(:open_key) { [:abierto] }
    hover(*front);hover(*door)
    refute_same seen,@tool.instance_variable_get(:@measured)
  end

  # ---- 0.9.3: LED.
  def test_led_goes_under_the_touched_shelf_and_can_be_removed
    shelf=[@furniture,piece(@furniture.entities,'Estante',[564,500,18],[18,40,300])]
    @tool.activate;bar('LED');assert_equal %w[Abajo Arriba Adelante Atrás],@tool.ui_layout(@view)[:items].drop(8).map { |item| item[3] }
    hover(*shelf);assert_match(/Perfil LED de 564 mm abajo, adelante/,@events.last['message']);assert_empty drawn
    @view.reset;@tool.draw(@view);assert @view.draws2d.any? { |row| row[0]==1 && row[1]==2*24 },'Se ve antes del clic'
    click(*shelf);assert_equal({'led'=>1},kinds);assert_equal [1,1],[starts,@placed];assert_empty roles
    assert_equal [{'pieceId'=>id(*shelf),'side'=>'bottom','lengthMm'=>564.0}],PlanosSanto::HardwareModel.status(@model)[0]['leds']
    # Otra vez en la misma cara lo rehace; en la otra, se suma.
    click(*shelf);assert_equal({'led'=>1},kinds)
    bar('Arriba');bar('Atrás');assert_equal %w[led top back],@saved.last.values_at('kind','led','ledEdge')
    click(*shelf);assert_equal({'led'=>2},kinds)
    @model.undo!;assert_equal({'led'=>1},kinds);click(*shelf)
    bar('Puerta');click(*door);assert_equal({'led'=>2,'hinge'=>2},kinds)
    bar('Quitar');hover(*shelf);assert_equal 'Quitar 2 tramos de LED',@tool.instance_variable_get(:@hover)['hardware']
    click(*shelf);assert_equal({'hinge'=>2},kinds);assert_equal({id(*door)=>'door'},roles)
  end
  def test_led_on_a_standing_piece_says_why
    @tool.activate;bar('LED');click(*door)
    assert_match(/parada/,@events.last['error']);assert_empty drawn
  end
end
