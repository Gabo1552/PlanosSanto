# frozen_string_literal: true
# Hito 7 (pincel avanzado, DISENO_AVANZADO.md §2) with API doubles only: real
# SmartPaint/NativePaint and SmartPaintTool over synthetic boards. Nothing here
# claims SketchUp execution.
require 'minitest/autorun'
require 'tmpdir'
require_relative 'names_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../smart_paint'
require_relative '../smart_paint_tool'
require_relative '../catalog_store'
require_relative 'open_group_double'

class PavMaterial < Sketchup::Material
  attr_accessor :binding
  def get_attribute(dict,key,_default=nil)
    dict==PlanosSanto::MaterialResolver::DICT && key==PlanosSanto::MaterialResolver::KEY ? binding : nil
  end
end
class PavModel < NamingModelDouble
  attr_accessor :materials
  attr_reader :observers
  def add_observer(observer);(@observers||=[]) << observer;true;end
  def remove_observer(observer);(@observers||=[]).delete(observer);true;end
  def state
    super.merge(definitions:all_instances.map { |entity| [entity,entity.definition] },hidden:all_instances.map { |entity| [entity,entity.hidden] },
                faces:all_instances.flat_map { |entity| entity.definition.entities.grep(Sketchup::Face) }.uniq.map { |face| [face,face.material,face.back_material] })
  end
  def restore(snapshot)
    super
    snapshot[:definitions].each { |entity,definition| entity.definition=definition }
    snapshot[:hidden].each { |entity,hidden| entity.hidden=hidden }
    snapshot[:faces].each { |face,front,back| face.material=front;face.back_material=back }
  end
  def starts;operations.select { |row| row.first==:start };end
end
# Several pick entries (front to back), each with its own path and leaf.
class PavPicker
  attr_accessor :entries
  attr_reader :picks
  def initialize;@entries=[];@picks=0;end
  def do_pick(_x,_y);@picks+=1;end
  def count;entries.length;end
  def path_at(index);entries[index] && entries[index][0];end
  def leaf_at(index);entries[index] && entries[index][1];end
end
class PavPlainView
  attr_accessor :drawing_color
  attr_reader :draws,:texts
  def initialize(picker);@picker=picker;@draws=[];@texts=[];end
  def pick_helper;@picker;end
  def invalidate;end
  def draw(mode,points);@draws << [mode,points.length,drawing_color];end
  def draw_text(point,text,options={});@texts << [point.to_a,text,options];end
end
class PavView < PavPlainView
  attr_reader :draws2d,:widths
  def initialize(picker);super;@draws2d=[];@widths=[];end
  def vpheight;600;end
  def vpwidth;800;end
  def line_width=(value);@widths << value;end
  def draw2d(mode,points);@draws2d << [mode,points.map { |p| p.to_a.first(2) },drawing_color,@widths.last];end
end
class PavWideView < PavView
  def vpheight;900;end
  def vpwidth;1600;end
end
class PavMenu
  attr_reader :items,:separators,:validations
  def initialize;@items=[];@separators=0;@validations={};end
  def add_item(text,&block);@items << [text,block];@items.length;end
  def add_separator;@separators+=1;end
  def set_validation_proc(id,&block);@validations[id]=block;end
  def texts;@items.map(&:first);end
  def choose(text);@items.find { |label,_| label==text }.last.call;end
  def check(text);@validations[@items.index { |label,_| label==text }+1].call;end
end

module Sketchup
  class << self;attr_accessor :pav_status_texts;end
  def self.status_text=(text);(self.pav_status_texts||=[]) << text;end
  # Hasta 2024 la vista mide en píxeles físicos, como estos dobles; PavLogicalViewTest cubre 2025 en adelante.
  class << self;attr_accessor :pav_version;end
  def self.version;pav_version || '24.0.594';end
end
module UI
  class << self;attr_accessor :pav_created,:pav_inputbox,:pav_inputbox_calls;end
  def self.create_cursor(path,x,y);(self.pav_created||=[]) << [File.basename(path),x,y];2000+pav_created.length;end
  def self.set_cursor(_id);true;end
  def self.scale_factor;2.0;end
  def self.start_timer(_delay,_repeat,&_block);1;end
  def self.inputbox(prompts,defaults,title);(self.pav_inputbox_calls||=[]) << [prompts,defaults,title];pav_inputbox;end
  # 0.8.42 (HER-04): 6 = IDYES, 7 = IDNO; pav_no_messagebox simulates an API without the question.
  class << self;attr_accessor :pav_messagebox,:pav_messages,:pav_no_messagebox;end
  def self.messagebox(text,type);(self.pav_messages||=[]) << [text,type];pav_messagebox || 7;end
  def self.respond_to?(name,include_all=false);name.to_sym==:messagebox && pav_no_messagebox ? false : super;end
end

module PavFixture
  # 0.8.49: como las guarda la biblioteca (v4): la placa tiene sus espesores en `thicknessesMm` y el canto sus anchos
  # en `widthsMm`; `thicknessMm` de la placa y `widthMm` del canto quedan en nil (CatalogStore.normalize_row).
  SHEET={'id'=>'11111111-1111-1111-1111-111111111111','kind'=>'sheet','approved'=>true,'name'=>'Melamina Blanca','sku'=>'P','supplier'=>'QA','thicknessMm'=>nil,'thicknessesMm'=>[19.05],'widthMm'=>1000,'widthsMm'=>[],'lengthMm'=>2000,'grain'=>false,'compatibleIds'=>[]}
  EDGE=SHEET.merge('id'=>'22222222-2222-2222-2222-222222222222','kind'=>'edge','name'=>'Canto Blanco','thicknessMm'=>1,'thicknessesMm'=>[1],'widthMm'=>nil,'widthsMm'=>[22])
  def build_fixture(doors:4)
    @board=Fixture.board_definition;@board.entities[0].material=nil
    @board.entities.each_with_index { |face,index| face.define_singleton_method(:persistent_id) { 100+index } }
    @doors=(1..doors).map { |i| Sketchup::ComponentInstance.new(10+i,"Puerta #{i}",@board,Geom::Transformation.translation(i*30,0,0)) }
    @root=Sketchup::Group.new(1,'Bajo mesada',Sketchup::Definition.new('Bajo','bajo-root',@doors))
    @model=PavModel.new(Sketchup::Model.new([@root],'pav-synthetic','Hito 7 sintético',''))
    @doors.each { |door| enable_unique(door) }
    @sheet=material(991,SHEET,Sketchup::Color.new(240,240,235));@edge=material(992,EDGE,Sketchup::Color.new(200,10,10))
    @model.materials=[@sheet,@edge]
    data={'schema'=>1,'revision'=>1,'items'=>[SHEET,EDGE]};@catalog=Object.new;@catalog.define_singleton_method(:read) { data }
    @smart=PlanosSanto::SmartPaint.new(@model,catalog:@catalog)
    @selected=[];@recent_calls=[];@remembered=[]
  end
  def material(id,item,color)
    result=PavMaterial.new(id,item['name'],color,1,nil);result.binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(item));result
  end
  def binding_of(material);PlanosSanto::MaterialResolver.read_binding(material);end
  # RB-09 (0.8.46): como la API, sin crear nada si la definición no se comparte.
  def enable_unique(entity)
    model=@model
    entity.define_singleton_method(:make_unique) do
      next self if model.all_instances.count { |other| other.definition.equal?(definition) }<=1
      copies=definition.entities.each_with_index.map do |face,index|
        copy=Sketchup::Face.new(face.mesh.points.map(&:to_a),face.normal.to_a);copy.mesh.polygons=face.mesh.polygons.map(&:dup)
        copy.material=face.material;copy.back_material=face.back_material
        id=persistent_id*1000+index;copy.define_singleton_method(:persistent_id) { id };copy
      end
      self.definition=Sketchup::Definition.new(definition.name,"isolated-#{persistent_id}",copies);self
    end
  end
  def paint_sheet_on_board!;@board.entities.first(2).each { |face| face.material=@sheet;face.back_material=@sheet };end
  def faces_of(door);door.definition.entities;end
  def tool_options(mode='edge',**patch)
    binding=binding_of(mode=='edge' ? @edge : @sheet)
    {'mode'=>mode,'side'=>'both','scope'=>'unique','axes'=>[0,1],'paintScope'=>mode=='sheet' ? 'piece' : 'face','edgeCount'=>mode=='sheet' ? 1 : 4,
     'batch'=>false,'immediate'=>true,'immediatePiece'=>mode=='sheet','confirmed'=>true,'allowShared'=>false,
     'catalogId'=>binding['catalogId'],'materialUuid'=>binding['uuid']}.merge(patch.transform_keys(&:to_s))
  end
  OTHER={'catalogId'=>'33333333-3333-3333-3333-333333333333','materialUuid'=>'otra-uuid','name'=>'Otra placa','color'=>[10,20,30]}
  def recents_for(mode)
    item=mode=='edge' ? @edge : @sheet;b=binding_of(item)
    first={'catalogId'=>b['catalogId'],'materialUuid'=>b['uuid'],'name'=>item.display_name,'color'=>[item.color.red,item.color.green,item.color.blue]}
    mode=='edge' ? [first] : [first,OTHER]
  end
  # Controller double: options for a catalog id and mode, never installs.
  def select_for(catalog_id,mode)
    @selected << [catalog_id,mode]
    raise PlanosSanto::ExportError,'«Otra» no está lista en este modelo.' if @refuse_select
    return tool_options(mode,'catalogId'=>catalog_id,'materialUuid'=>@wrong_uuid) if @wrong_uuid
    catalog_id==OTHER['catalogId'] ? tool_options(mode,'catalogId'=>catalog_id,'materialUuid'=>OTHER['materialUuid']) : tool_options(mode)
  end
  def build_tool(options,view: PavView,**extra)
    @events=[];@picker=PavPicker.new;@view=view.new(@picker);test=self
    defaults={select_material:lambda { |id,mode| test.select_for(id,mode) },recents:lambda { |mode| test.recent_called(mode);test.recents_for(mode) },
              remember:lambda { |o| test.remembered_options(o) }}
    @tool=PlanosSanto::SmartPaintTool.new(@model,service:@smart,options:options,on_event:lambda { |event| @events << event },guard:lambda { true },**defaults.merge(extra))
    @tool.activate;@tool
  end
  def recent_called(mode);@recent_calls << mode;end
  def remembered_options(options);@remembered << options;end
  def entry(door,face_index=0);face=faces_of(door)[face_index];[[@root,door,face],face];end
  def stack!(*entries);@picker.entries=entries;end
  def hover_on(door,face_index=0,x:400,y:300)
    stack!(entry(door,face_index));@tool.onMouseMove(0,x,y,@view)
  end
  def click_on(door,face_index=0,x:400,y:300)
    stack!(entry(door,face_index));@tool.onLButtonDown(0,x,y,@view)
  end
end

class PavRecentsTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;paint_sheet_on_board!;end
  # scale 2: 56 px squares, 6 px apart, 12 px from the left and from vpheight 600.
  def square(index);[12+index*62+28,600-12-28];end
  def test_strip_is_drawn_with_draw2d_marks_the_active_material_and_never_calls_recents_on_draw_or_move
    build_tool(tool_options('sheet'))
    assert_equal ['sheet'],@recent_calls
    hover_on(@doors[0]);@tool.draw(@view);@tool.draw(@view);@tool.onMouseMove(0,*square(1),@view)
    assert_equal ['sheet'],@recent_calls
    quads=@view.draws2d.select { |mode,| mode==7 }.first(2);loops=@view.draws2d.select { |mode,| mode==2 }.first(2)
    assert_equal [[12,532],[68,532],[68,588],[12,588]],quads[0][1].map { |p| p.map(&:round) }
    assert_equal [240,240,235],quads[0][2].to_a.first(3);assert_equal [10,20,30],quads[1][2].to_a.first(3)
    assert_equal 74,quads[1][1][0][0].round
    active,other=loops;assert_equal [0,0,0],active[2].to_a.first(3);assert_equal 2,active[3];refute_equal [0,0,0],other[2].to_a.first(3)
    assert(@view.texts.any? { |_,text,| text=='Recientes · clic o 1–6' })
    assert_equal OTHER['name'],@events.last['message'][/Otra placa/] # strip hover names the material
    assert_nil @tool.status['hover'];assert_equal 1,@tool.instance_variable_get(:@strip_hover)
    assert_equal [{'catalogId'=>OTHER['catalogId'],'materialUuid'=>'otra-uuid','name'=>'Otra placa','color'=>[10,20,30]}],@events.last['recents'].drop(1)
  end
  def test_strip_mouse_move_does_not_pick_pieces
    build_tool(tool_options('sheet'));stack!(entry(@doors[0]))
    picks=@picker.picks;@tool.onMouseMove(0,*square(0),@view)
    assert_equal picks,@picker.picks;assert_nil @tool.status['hover']
  end
  def test_click_on_a_square_changes_material_without_painting_or_operation_and_resets_scope
    build_tool(tool_options('sheet','scope'=>'all','allowShared'=>true))
    stack!(entry(@doors[0]));undo=@model.undo_states.length
    @tool.onLButtonDown(0,*square(1),@view)
    assert_equal [[OTHER['catalogId'],'sheet']],@selected
    options=@tool.status['options'];assert_equal 'otra-uuid',options['materialUuid'];assert_equal 'unique',options['scope']
    assert_equal false,@tool.instance_variable_get(:@options)['allowShared']
    assert_empty @model.operations;assert_equal undo,@model.undo_states.length
    assert faces_of(@doors[0]).drop(2).none? { |face| face.material };assert_equal %w[sheet sheet],@recent_calls
    assert_nil @events.last['error'];assert_match(/Otra placa/,@events.last['message'])
  end
  def test_number_keys_choose_recents_only_without_modifiers_or_repeat
    build_tool(tool_options('sheet'))
    assert @tool.onKeyDown(50,1,0,@view);assert_equal [[OTHER['catalogId'],'sheet']],@selected
    @tool.onKeyDown(49,2,0,@view);@tool.onKeyDown(49,1,PlanosSanto::SmartPaintTool::CTRL_MASK,@view);assert_equal 1,@selected.length
    @tool.onKeyDown(49,1,0,@view);assert_equal binding_of(@sheet)['uuid'],@tool.status['options']['materialUuid']
    @tool.onKeyDown(54,1,0,@view);assert_equal 2,@selected.length # no 6th recent: nothing changes
    assert_empty @model.operations
  end
  def test_refused_selection_reports_the_reason_and_keeps_the_material
    build_tool(tool_options('sheet'));@refuse_select=true
    @tool.onKeyDown(50,1,0,@view)
    assert_match(/no está lista/,@events.last['error']);assert_equal binding_of(@sheet)['uuid'],@tool.status['options']['materialUuid']
  end
  def test_edge_mode_asks_edge_recents_and_selects_with_edge_kind
    build_tool(tool_options('edge'));assert_equal ['edge'],@recent_calls
    @tool.onKeyDown(49,1,0,@view);assert_equal [[binding_of(@edge)['catalogId'],'edge']],@selected
  end
  def test_without_draw2d_nothing_is_drawn_and_nothing_fails
    build_tool(tool_options('sheet'),view:PavPlainView);hover_on(@doors[0])
    @tool.draw(@view);refute(@view.texts.any? { |_,text,| text.start_with?('Recientes') })
    @tool.onLButtonDown(0,40,560,@view);assert_empty @selected # no strip: a normal click
  end
  def test_remove_edge_hides_the_strip
    build_tool(tool_options('remove_edge','edgeCount'=>1,'catalogId'=>nil,'materialUuid'=>nil))
    @tool.draw(@view);assert_empty @view.draws2d;@tool.onKeyDown(49,1,0,@view);assert_empty @selected
    @tool.onLButtonDown(0,*square(0),@view);assert_empty @selected
  end
  def test_without_callbacks_the_strip_is_off
    build_tool(tool_options('sheet'),recents:nil,select_material:nil)
    @tool.draw(@view);assert_empty @view.draws2d;assert_equal [],@tool.status['recents']
  end
end

class PavEyedropperTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;paint_sheet_on_board!;UI.pav_created=[];end
  def test_alt_held_samples_an_edge_face_and_switches_mode_without_operation
    @board.entities[2].material=@edge
    build_tool(tool_options('sheet','scope'=>'all','allowShared'=>true))
    assert_equal true,@tool.onKeyDown(18,1,0,@view);assert_equal true,@tool.status['sampling'];assert_equal true,@events.last['sampling']
    assert_equal 'alt',@tool.status['eyedropperKey']
    hover_on(@doors[0],2)
    sample=@tool.status['hover']['sample'];assert_equal({'name'=>'Canto Blanco','status'=>'valid','catalogId'=>EDGE['id'],'kind'=>'edge'},sample)
    refute @tool.status['hover'].key?('verdict')
    assert @tool.onSetCursor;assert_equal 'paint-sample.png',UI.pav_created.last.first
    undo=@model.undo_states.length;click_on(@doors[0],2)
    assert_equal [[EDGE['id'],'edge']],@selected;assert_equal 'edge',@tool.status['mode'];assert_equal 'unique',@tool.status['options']['scope']
    assert_empty @model.operations;assert_equal undo,@model.undo_states.length;assert_nil @events.last['error']
    assert_equal true,@tool.onKeyUp(18,1,0,@view);assert_equal false,@tool.status['sampling'];assert_equal 'edge',@tool.status['mode']
    assert_equal binding_of(@edge)['uuid'],@tool.status['options']['materialUuid']
  end
  def test_a_click_carrying_the_held_key_samples_even_if_the_key_down_was_lost
    @board.entities[2].material=@edge
    build_tool(tool_options('sheet'));refute @tool.status['sampling']
    stack!(entry(@doors[0],2))
    undo=@model.undo_states.length;@tool.onLButtonDown(PlanosSanto::SmartPaintTool::ALT_MASK,400,300,@view)
    assert_equal [[EDGE['id'],'edge']],@selected;assert_equal 'edge',@tool.status['mode']
    assert_empty @model.operations;assert_equal undo,@model.undo_states.length
  end
  def test_sampling_from_remove_edge_names_the_new_mode_and_shift_tab_is_not_a_sample
    @board.entities[2].material=@edge
    build_tool(tool_options('remove_edge','edgeCount'=>1,'catalogId'=>nil,'materialUuid'=>nil))
    @tool.onKeyDown(18,1,0,@view);click_on(@doors[0],2)
    assert_equal 'edge',@tool.status['mode'];assert_match(/Modo: Pintar canto\./,@events.last['message']);assert_empty @model.operations
    build_tool(tool_options('sheet'),eyedropper_key:'shift',switch_mode:lambda { |_mode| nil })
    @tool.onKeyDown(16,1,PlanosSanto::SmartPaintTool::SHIFT_MASK,@view);assert @tool.status['sampling']
    @tool.onKeyDown(9,1,PlanosSanto::SmartPaintTool::SHIFT_MASK,@view);refute @tool.status['sampling']
  end
  def test_sampling_a_sheet_from_the_broad_face
    build_tool(tool_options('edge'))
    @tool.onKeyDown(18,1,0,@view);click_on(@doors[1],0)
    assert_equal [[SHEET['id'],'sheet']],@selected;assert_equal 'sheet',@tool.status['mode']
  end
  def test_material_without_binding_is_refused_with_reason_and_nothing_changes
    @board.entities[3].material=Sketchup::Material.new(55,'Sin ficha',Sketchup::Color.new(1,2,3),1,nil)
    build_tool(tool_options('sheet'));before=@tool.status['options']
    @tool.onKeyDown(18,1,0,@view);hover_on(@doors[0],3);assert_equal 'absent',@tool.status['hover']['sample']['status']
    click_on(@doors[0],3)
    assert_match(/vincul/,@events.last['error']);assert_empty @selected;assert_equal before,@tool.status['options'];assert_empty @model.operations
    @tool.onKeyDown(18,1,0,@view);click_on(@doors[0],4) # unpainted face, nothing inherited
    assert_match(/no tiene material/,@events.last['error']);assert_empty @selected
  end
  def test_returned_uuid_must_match_the_sampled_material
    build_tool(tool_options('edge'));@wrong_uuid='otro-uuid';before=@tool.status['options']
    @tool.onKeyDown(18,1,0,@view);click_on(@doors[0],0)
    assert_equal 'El material de esta cara no coincide con su ficha de biblioteca; revisalo en la biblioteca.',@events.last['error']
    assert_equal before,@tool.status['options']
  end
  def test_inherited_material_from_the_instance_is_sampled
    @board.entities.first(2).each { |face| face.material=nil;face.back_material=nil };@doors[2].material=@sheet
    build_tool(tool_options('edge'));@tool.onKeyDown(18,1,0,@view);click_on(@doors[2],1)
    assert_equal [[SHEET['id'],'sheet']],@selected
  end
  def test_shift_key_repeat_deactivate_and_normal_click
    build_tool(tool_options('sheet'),eyedropper_key:'shift')
    assert_equal 'shift',@tool.status['eyedropperKey']
    @tool.onKeyDown(18,1,0,@view);assert_equal false,@tool.status['sampling']
    @tool.onKeyDown(16,2,0,@view);assert_equal false,@tool.status['sampling'] # repeat ignored
    @tool.onKeyDown(16,1,0,@view);assert_equal true,@tool.status['sampling']
    @tool.deactivate(@view);assert_equal false,@tool.status['sampling']
    @tool.activate;undo=@model.undo_states.length
    @board.entities.first(2).each { |face| face.material=nil;face.back_material=nil }
    click_on(@doors[0]);assert @events.last['changed'];assert_equal undo+1,@model.undo_states.length # painting still works
    @tool.eyedropper_key='alt';assert_equal 'alt',@tool.status['eyedropperKey']
    assert_raises(PlanosSanto::ExportError) { @tool.eyedropper_key='ctrl' }
  end
  def test_update_options_and_escape_leave_sampling
    build_tool(tool_options('sheet'))
    @tool.onKeyDown(18,1,0,@view);@tool.update_options(tool_options('sheet'));assert_equal false,@tool.status['sampling']
    @tool.onKeyDown(18,1,0,@view);@tool.suspend(@view);assert_equal false,@tool.status['sampling']
  end
  def test_without_select_material_the_eyedropper_is_off
    build_tool(tool_options('sheet'),select_material:nil)
    refute @tool.onKeyDown(18,1,0,@view);assert_equal false,@tool.status['sampling']
  end
end

class PavStaleTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;paint_sheet_on_board!;end
  def test_eyedropper_recents_depth_menu_toggles_and_transparency_never_report_a_change
    @board.entities[2].material=@edge
    build_tool(tool_options('sheet'))
    @tool.onKeyDown(18,1,0,@view);click_on(@doors[0],2);@tool.onKeyUp(18,1,0,@view)
    @tool.onKeyDown(49,1,0,@view)
    stack!(entry(@doors[0],1),entry(@doors[1],1));@tool.onMouseMove(0,400,300,@view);@tool.onKeyDown(40,1,0,@view);@tool.onKeyDown(38,1,0,@view)
    @tool.set_view_options('highlightMissing'=>true);@tool.set_view_options('highlightMissing'=>false)
    menu=PavMenu.new;@tool.getMenu(menu,0,400,300,@view)
    assert_empty @model.operations
    assert @events.none? { |event| event['changed']==true },'una acción sin escritura marcó el análisis como desactualizado'
  end
end

class PavDepthTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;end
  def test_down_arrow_moves_the_hover_behind_and_the_click_paints_only_that_piece
    build_tool(tool_options('sheet'))
    stack!(entry(@doors[0],1),entry(@doors[0],0),entry(@doors[1],1));@tool.onMouseMove(0,400,300,@view)
    hover=@tool.status['hover'];assert_equal '1/11',hover['pieceId'];assert_equal({'index'=>0,'count'=>2},hover['depth'])
    assert_equal true,@tool.onKeyDown(40,1,0,@view)
    hover=@tool.status['hover'];assert_equal '1/12',hover['pieceId'];assert_equal({'index'=>1,'count'=>2},hover['depth'])
    assert_equal({'index'=>1,'count'=>2},@events.last['hover']['depth'])
    @tool.draw(@view);assert(@view.texts.any? { |_,text,| text.end_with?('(2 de 2 · ↑/↓)') })
    undo=@model.undo_states.length;@tool.onLButtonDown(0,400,300,@view)
    assert_nil @events.last['error'];assert @events.last['changed'];assert_equal undo+1,@model.undo_states.length
    assert faces_of(@doors[1]).first(2).all? { |face| face.material.equal?(@sheet) }
    assert @board.entities.first(2).none? { |face| face.material.equal?(@sheet) };assert_same @board,@doors[0].definition
  end
  # F-PINT-A + PINTURA-11: the piece behind, shared and already painted, is a no-op.
  def test_depth_click_on_an_already_painted_shared_piece_is_a_no_op
    paint_sheet_on_board!;build_tool(tool_options('sheet'))
    stack!(entry(@doors[0],1),entry(@doors[1],1));@tool.onMouseMove(0,400,300,@view);@tool.onKeyDown(40,1,0,@view)
    assert_equal '1/12',@tool.status['hover']['pieceId']
    undo=@model.undo_states.length;@tool.onLButtonDown(0,400,300,@view)
    assert_nil @events.last['error'];assert_equal false,@events.last['changed']
    assert_equal undo,@model.undo_states.length;assert_empty @model.operations;assert @doors.all? { |door| door.definition.equal?(@board) }
  end
  def test_up_arrow_wraps_and_a_single_piece_has_no_depth
    build_tool(tool_options('sheet'))
    stack!(entry(@doors[0]),entry(@doors[1]),entry(@doors[2]));@tool.onMouseMove(0,400,300,@view)
    @tool.onKeyDown(38,1,0,@view);assert_equal({'index'=>2,'count'=>3},@tool.status['hover']['depth']);assert_equal '1/13',@tool.status['hover']['pieceId']
    hover_on(@doors[3]);refute @tool.status['hover'].key?('depth') # a new stack resets the depth
  end
  def test_changed_stack_between_hover_and_click_does_not_paint
    build_tool(tool_options('sheet'))
    stack!(entry(@doors[0]),entry(@doors[1]));@tool.onMouseMove(0,400,300,@view);@tool.onKeyDown(40,1,0,@view)
    stack!(entry(@doors[0]),entry(@doors[2]));@tool.onLButtonDown(0,400,300,@view)
    assert_equal 'Cambió lo que hay bajo el cursor; elegí de nuevo con ↑/↓.',@events.last['error']
    assert_empty @model.undo_states;assert @doors.all? { |door| door.definition.equal?(@board) }
  end
  def test_left_right_still_rotate_materials_and_non_immediate_up_down_keep_rotating
    other={'catalogId'=>'otra','materialUuid'=>'otra-uuid','name'=>'Otra'}
    @smart.define_singleton_method(:material_choices) { |_data| [other] }
    build_tool(tool_options('sheet'));@tool.onKeyDown(39,1,0,@view);assert_equal 'otra-uuid',@tool.status['options']['materialUuid']
    build_tool(tool_options('sheet'));@tool.onKeyDown(38,1,0,@view);refute_equal 'otra-uuid',@tool.status['options']['materialUuid']
    build_tool(tool_options('sheet','immediate'=>false,'immediatePiece'=>false));@tool.onKeyDown(40,1,0,@view)
    assert_equal 'otra-uuid',@tool.status['options']['materialUuid']
  end
end

class PavMenuTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;paint_sheet_on_board!;UI.pav_inputbox_calls=[];end
  def menu!(door=@doors[0],face_index=0)
    hover_on(door,face_index) if door
    menu=PavMenu.new;assert_equal true,@tool.getMenu(menu,0,400,300,@view);menu
  end
  def test_menu_items_on_a_piece_and_opening_it_writes_nothing
    build_tool(tool_options('edge'))
    menu=menu!
    assert_equal ['Tomar el material de esta cara','Ocultar esta pieza','Renombrar pieza…','1 canto','2 cantos opuestos','4 cantos','Resaltar lo que falta pintar','Transparencia (rayos X)'],menu.texts
    assert_equal 8,menu.check('4 cantos');assert_equal 0,menu.check('1 canto');assert_equal 0,menu.check('Resaltar lo que falta pintar')
    assert_empty @model.operations;assert_empty UI.pav_inputbox_calls
    sheet=build_tool(tool_options('sheet')) && menu!
    refute_includes sheet.texts,'4 cantos'
  end
  def test_a_failing_menu_falls_back_to_the_native_menu_with_a_message
    build_tool(tool_options('edge'));hover_on(@doors[0],2)
    broken=Object.new;broken.define_singleton_method(:add_item) { |_text,&_block| raise 'menú roto' }
    assert_equal false,@tool.getMenu(broken,0,400,300,@view);assert_match(/menú roto/,@events.last['error']);assert_empty @model.operations
  end
  def test_without_a_piece_only_view_toggles
    build_tool(tool_options('edge'));@picker.entries=[];@tool.onMouseMove(0,1,1,@view)
    menu=PavMenu.new;@tool.getMenu(menu,0,1,1,@view)
    assert_equal ['Resaltar lo que falta pintar','Transparencia (rayos X)'],menu.texts
  end
  def test_hide_is_one_operation_and_show_restores_in_one_operation
    build_tool(tool_options('edge'))
    menu=menu!;menu.choose('Ocultar esta pieza')
    assert @doors[0].hidden?;assert_equal [[:start,'Ocultar pieza Planos Santo',true]],@model.starts;assert_equal true,@events.last['changed']
    assert_equal 1,@model.undo_states.length
    menu=menu!(@doors[1]);assert_includes menu.texts,'Mostrar las piezas ocultadas desde el pincel'
    menu.choose('Mostrar las piezas ocultadas desde el pincel')
    refute @doors[0].hidden?;assert_equal 2,@model.starts.length;assert_equal true,@events.last['changed']
    refute_includes menu!(@doors[1]).texts,'Mostrar las piezas ocultadas desde el pincel'
  end
  def test_locked_piece_is_not_hidden_or_renamed
    build_tool(tool_options('edge'));@doors[0].locked_for_names=true
    menu=menu!;menu.choose('Ocultar esta pieza')
    refute @doors[0].hidden?;assert_empty @model.operations;assert_match(/bloquead/,@events.last['error'])
    menu.choose('Renombrar pieza…');assert_empty UI.pav_inputbox_calls;assert_empty @model.operations
  end
  def test_failed_hide_aborts
    build_tool(tool_options('edge'));fail_once=true # the double's abort restores hidden through the same setter
    @doors[0].define_singleton_method(:hidden=) { |v| (fail_once=false;raise IOError,'sin permiso') if fail_once;@hidden=v }
    menu!.choose('Ocultar esta pieza')
    assert_equal :abort,@model.operations.last.first;assert_empty @model.undo_states;assert_match(/sin permiso/,@events.last['error'])
  end
  def test_rename_cleans_the_name_in_one_operation_and_cancel_or_same_name_does_nothing
    build_tool(tool_options('edge'))
    UI.pav_inputbox=['  Puerta   alacena '];menu!.choose('Renombrar pieza…')
    assert_equal [[['Nombre'],['Puerta 1'],'Renombrar pieza']],UI.pav_inputbox_calls
    assert_equal 'Puerta alacena',@doors[0].name;assert_equal [[:start,'Renombrar pieza Planos Santo',true]],@model.starts
    assert_equal true,@events.last['changed']
    UI.pav_inputbox=false;menu!.choose('Renombrar pieza…');assert_equal 1,@model.starts.length
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…');assert_equal 1,@model.starts.length
    UI.pav_inputbox=["mal\u0001"];menu!.choose('Renombrar pieza…');assert_equal 1,@model.starts.length;assert_match(/control/,@events.last['error'])
  end
  # 0.8.41: «Renombrar pieza…» pone el mismo nombre en la instancia y en su definición. Si otras puertas con otro
  # nombre comparten la definición, esta pasa a una propia en la misma operación; un Ctrl+Z vuelve todo.
  def test_rename_names_instance_and_definition_and_separates_a_shared_definition
    build_tool(tool_options('edge'))
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…')
    assert_equal ['Puerta alacena']*2,[@doors[0].name,@doors[0].definition.name]
    refute @doors[0].definition.equal?(@board);assert @doors[1..].all? { |door| door.definition.equal?(@board) }
    assert_equal 'Tablón de prueba',@board.name;assert_equal ['Puerta 2','Puerta 3','Puerta 4'],@doors[1..].map(&:name)
    assert_equal [[:start,'Renombrar pieza Planos Santo',true]],@model.starts;assert_equal 1,@model.undo_states.length
    @model.undo
    assert_equal 'Puerta 1',@doors[0].name;assert @doors[0].definition.equal?(@board);assert_equal 'Tablón de prueba',@board.name
  end
  def test_rename_of_a_component_alone_in_its_definition_renames_both_without_make_unique
    build_fixture(doors:1);paint_sheet_on_board!;build_tool(tool_options('edge'))
    @doors[0].define_singleton_method(:make_unique) { raise 'no debe separar una definición que no comparte' }
    UI.pav_inputbox=['Puerta sola'];menu!.choose('Renombrar pieza…')
    assert_equal ['Puerta sola']*2,[@doors[0].name,@board.name];assert_equal 1,@model.starts.length
    # Solo lo que se renombra: el mismo nombre no abre operación ni toca la definición.
    @board.name='Otra cosa';UI.pav_inputbox=['Puerta sola'];menu!.choose('Renombrar pieza…')
    assert_equal 'Otra cosa',@board.name;assert_equal 1,@model.starts.length
    assert_equal 'El nombre no cambió.',@events.last['message']
  end
  # RB-08 (0.8.46): la guía guardada toma el nombre en la misma operación (antes la ventana seguía mostrando el viejo y
  # el próximo guardado con Sincronizar nombres lo volvía atrás); un Ctrl+Z vuelve las dos cosas.
  def guide!(work_code=nil,module_code='M2')
    guide={'version'=>1,'revision'=>3,'selection'=>['1'],'furniture'=>[{'id'=>'1','explosion'=>0.45,'zoom'=>1,'notes'=>[],
      'naming'=>{'moduleCode'=>module_code,'bases'=>[{'id'=>'1/11','base'=>'Puerta 1'},{'id'=>'1/12','base'=>'Puerta 2'}]},
      'pieces'=>[{'id'=>'1/11','name'=>work_code ? "#{work_code} #{module_code} Puerta 1" : 'Puerta 1','code'=>'P01'},{'id'=>'1/12','name'=>'Puerta 2','code'=>'P02'}]}]}
    guide['workCode']=work_code if work_code
    @model.set_attribute(PlanosSanto::GuideStore::DICTIONARY,PlanosSanto::GuideStore::KEY,JSON.generate(guide))
  end
  def saved_guide;JSON.parse(@model.get_attribute(PlanosSanto::GuideStore::DICTIONARY,PlanosSanto::GuideStore::KEY));end
  def test_rename_updates_the_saved_guide_in_the_same_operation
    build_tool(tool_options('edge'));guide!
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…')
    furniture=saved_guide['furniture'][0]
    assert_equal ['Puerta alacena','Puerta 2'],furniture['pieces'].map { |p| p['name'] }
    assert_equal 'Puerta alacena',furniture['naming']['bases'][0]['base'];assert_equal 4,saved_guide['revision']
    assert_equal 1,@model.starts.length;assert_match(/guía también/,@events.last['message'])
    @model.undo
    assert_equal 'Puerta 1',saved_guide['furniture'][0]['pieces'][0]['name'];assert_equal 3,saved_guide['revision']
  end
  def test_rename_with_a_work_code_keeps_the_base_in_the_guide
    build_tool(tool_options('edge'));guide!('HS')
    UI.pav_inputbox=['HS M2 Puerta vidrio'];menu!.choose('Renombrar pieza…')
    furniture=saved_guide['furniture'][0]
    assert_equal 'HS M2 Puerta vidrio',furniture['pieces'][0]['name'];assert_equal 'Puerta vidrio',furniture['naming']['bases'][0]['base']
    # Sin obra ni módulo en lo que se escribió: la guía arma el nombre completo y avisa.
    UI.pav_inputbox=['Puerta lisa'];menu!.choose('Renombrar pieza…')
    assert_equal 'Puerta lisa',@doors[0].name
    assert_equal 'HS M2 Puerta lisa',saved_guide['furniture'][0]['pieces'][0]['name'];assert_match(/En la guía queda «HS M2 Puerta lisa»/,@events.last['message'])
  end
  def test_rename_without_a_guide_or_with_a_damaged_guide_does_not_write_it
    build_tool(tool_options('edge'))
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…')
    assert_nil @model.get_attribute(PlanosSanto::GuideStore::DICTIONARY,PlanosSanto::GuideStore::KEY)
    @model.set_attribute(PlanosSanto::GuideStore::DICTIONARY,PlanosSanto::GuideStore::KEY,'{roto')
    UI.pav_inputbox=['Puerta otra'];menu!.choose('Renombrar pieza…')
    assert_equal 'Puerta otra',@doors[0].name;assert_equal '{roto',@model.get_attribute(PlanosSanto::GuideStore::DICTIONARY,PlanosSanto::GuideStore::KEY)
    assert_match(/guía guardada no se pudo leer/,@events.last['message'])
  end
  def test_rename_checks_that_sketchup_opened_and_committed_the_operation
    build_tool(tool_options('edge'));guide!
    @model.define_singleton_method(:start_operation) { |*_args| false }
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…')
    assert_equal 'Puerta 1',@doors[0].name;assert_match(/no pudo iniciar/,@events.last['error'])
    @model.singleton_class.send(:remove_method,:start_operation)
    @model.define_singleton_method(:commit_operation) { false }
    menu!.choose('Renombrar pieza…')
    assert_equal :abort,@model.operations.last.first;assert_equal 'Puerta 1',@doors[0].name
    assert_equal 'Puerta 1',saved_guide['furniture'][0]['pieces'][0]['name'];assert_match(/no confirmó/,@events.last['error'])
  end
  def test_edge_count_items_remember_and_view_toggles
    build_tool(tool_options('edge','edgeCount'=>1))
    menu!.choose('2 cantos opuestos');assert_equal 2,@tool.status['options']['edgeCount'];assert_equal [2],@remembered.map { |o| o['edgeCount'] }
    menu!.choose('Resaltar lo que falta pintar');assert_equal true,@tool.status['missing']['enabled']
    assert_equal 8,menu!.check('Resaltar lo que falta pintar')
    assert_empty @model.operations
  end
  def test_take_material_from_the_menu
    build_tool(tool_options('edge'));menu!(@doors[0],0).choose('Tomar el material de esta cara')
    assert_equal [[SHEET['id'],'sheet']],@selected;assert_equal 'sheet',@tool.status['mode'];assert_empty @model.operations
  end
  def test_non_immediate_tool_keeps_the_native_menu
    build_tool(tool_options('sheet','immediate'=>false,'immediatePiece'=>false))
    refute @tool.respond_to?(:getMenu)
  end
end

class PavMissingTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;end
  def test_pieces_without_sheet_are_red_with_summary_cache_and_tooltip
    @doors[0].material=@sheet # inherited sheet: complete board
    build_tool(tool_options('sheet'))
    assert_equal({'enabled'=>false,'withoutSheet'=>0,'evaluated'=>0,'truncated'=>false},@tool.status['missing'])
    native=@smart.native;calls=0;real=native.method(:automatic_axes)
    native.define_singleton_method(:automatic_axes) { |node| calls+=1;real.call(node) }
    @tool.set_view_options('highlightMissing'=>true)
    assert_equal({'enabled'=>true,'withoutSheet'=>3,'evaluated'=>4,'truncated'=>false},@events.last['missing'])
    hover_on(@doors[1]);@view.draws.clear;@tool.draw(@view);computed=calls
    red=@view.draws.select { |mode,_,color| mode==4 && color.to_a==[220,30,30,70] }
    assert_equal 3*6*6,red.sum { |_,count,| count } # 3 pieces x 6 faces x 2 triangles x 3 points
    @tool.draw(@view);@tool.draw(@view);assert_equal computed,calls
    assert(@view.texts.any? { |_,text,| text=='Falta: placa · cantos 0/4' })
    hover_on(@doors[0]);@view.texts.clear;@tool.draw(@view)
    assert(@view.texts.any? { |_,text,| text=='Falta: cantos 0/4' })
    # A transaction that changed nothing on these pieces reuses the per-definition result.
    @model.observers.first.onTransactionCommit(@model);@tool.draw(@view);assert_equal computed,calls
    @board.entities[0].material=@sheet;@model.observers.first.onTransactionCommit(@model)
    assert_equal 0,@tool.status['missing']['withoutSheet'];assert_operator calls,:>,computed
    assert_empty @model.operations
    @tool.set_view_options('highlightMissing'=>false);@view.draws.clear;@tool.draw(@view)
    assert_empty(@view.draws.select { |_,_,color| color.to_a==[220,30,30,70] })
  end
  def test_missing_never_raises_into_sketchup_and_skips_invisible_pieces
    build_tool(tool_options('sheet'))
    @doors[3].define_singleton_method(:visible?) { false }
    @tool.set_view_options('highlightMissing'=>true)
    assert_equal 3,@events.last['missing']['evaluated']
    occurrences=@tool.instance_variable_get(:@occurrences);occurrences.define_singleton_method(:all_paths) { |_generation| raise 'modelo roto' }
    @model.observers.first.onTransactionCommit(@model)
    status=@tool.status['missing'];assert status['truncated'];assert_match(/No se pudo evaluar/,status['error'])
    hover_on(@doors[0]);@tool.draw(@view);assert @tool.status['active'];assert_empty @model.operations
  end
  def test_edges_count_and_complete_piece
    paint_sheet_on_board!;@board.entities.drop(2).each { |face| face.material=@edge }
    build_tool(tool_options('sheet'));@tool.set_view_options('highlightMissing'=>true)
    assert_equal 0,@tool.status['missing']['withoutSheet']
    hover_on(@doors[0]);@tool.draw(@view);assert(@view.texts.any? { |_,text,| text=='Completa: placa · cantos 4/4' })
  end
  def test_truncated_summary
    build_tool(tool_options('sheet'));@tool.instance_variable_set(:@missing_limit,2)
    @tool.set_view_options('highlightMissing'=>true)
    assert_equal({'enabled'=>true,'withoutSheet'=>2,'evaluated'=>2,'truncated'=>true},@tool.status['missing'])
  end
  def test_invalid_view_option_is_refused
    build_tool(tool_options('sheet'))
    assert_raises(PlanosSanto::ExportError) { @tool.set_view_options('highlightMissing'=>'si') }
  end
end

class PavTransparencyTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;end
  def test_toggle_without_operation_or_undo
    options={'ModelTransparency'=>false};@model.define_singleton_method(:rendering_options) { options }
    assert_equal true,PlanosSanto::SmartPaintTool.toggle_transparency(@model);assert_equal true,options['ModelTransparency']
    assert_equal false,PlanosSanto::SmartPaintTool.toggle_transparency(@model)
    assert_empty @model.operations;assert_empty @model.undo_states
    build_tool(tool_options('sheet'));assert_equal false,@tool.status['transparency']
    hover_on(@doors[0]);menu=PavMenu.new;@tool.getMenu(menu,0,400,300,@view);menu.choose('Transparencia (rayos X)')
    assert_equal true,@events.last['transparency'];assert_empty @model.operations
  end
  def test_without_rendering_options_it_explains
    error=assert_raises(PlanosSanto::ExportError) { PlanosSanto::SmartPaintTool.toggle_transparency(@model) }
    assert_equal 'Esta versión de SketchUp no permite cambiar la transparencia desde el pincel.',error.message
    build_tool(tool_options('sheet'));assert_nil @tool.status['transparency']
  end
end

# Pintura en vista (barra → pincel sin ventanas): barra de modo dibujada en la
# vista, tira de muestras de la biblioteca, clic sin material y bandeja Materiales.
class PavTray < Array
  attr_reader :observers
  def add_observer(observer);(@observers||=[]) << observer;true;end
  def remove_observer(observer);(@observers||=[]).delete(observer);true;end
end
class PinturaEnVistaToolTest < Minitest::Test
  include PavFixture
  NUEVA={'catalogId'=>'44444444-4444-4444-4444-444444444444','materialUuid'=>'','name'=>'Roble nuevo','color'=>nil,'state'=>'installable'}
  def setup
    build_fixture;paint_sheet_on_board!
    @tray=PavTray.new([@sheet,@edge]);@model.materials=@tray
    @picked=[];@switches=[]
  end
  def swatches_for(mode)
    item=mode=='edge' ? @edge : @sheet;b=binding_of(item)
    ready={'catalogId'=>b['catalogId'],'materialUuid'=>b['uuid'],'name'=>item.display_name,'color'=>[1,2,3],'state'=>'ready'}
    return [NUEVA.merge('project'=>true)] if @project_only && mode=='sheet'
    mode=='edge' ? [ready] : [ready,NUEVA]
  end
  def build_vista(options)
    test=self
    build_tool(options,swatches:lambda { |mode| test.swatches_for(mode) },
      pick_material:lambda { |id,mode| test.picked(id,mode) },
      native_material:lambda { |material| test.native(material) },
      switch_mode:lambda { |mode| test.switched(mode) })
  end
  def picked(id,mode);@picked << [id,mode];tool_options(mode,'catalogId'=>id,'materialUuid'=>'nueva-uuid');end
  def switched(mode)
    @switches << mode
    raise PlanosSanto::ExportError,@switch_refusal if @switch_refusal
    @switch_to
  end
  def native(material)
    raise PlanosSanto::ExportError,"«#{material.display_name}» no está en la biblioteca de Planos Santo." unless [@sheet,@edge].include?(material)
    tool_options(material.equal?(@edge) ? 'edge' : 'sheet')
  end
  def blank(mode='sheet');tool_options(mode,'catalogId'=>nil,'materialUuid'=>nil).reject { |_,value| value.nil? };end
  # 0.8.17: the in-view interface is laid out by the tool; tests click on the
  # centre of the item the tool itself reports (scale 2, PavWideView 1600x900).
  def layout;@tool.ui_layout(@view);end
  def item(kind,key);layout[:items].find { |k,name,| k==kind && name==key };end
  def center(kind,key)
    found=item(kind,key) or flunk("no hay #{kind} #{key.inspect} en la vista")
    left,top,right,bottom=found[2];[(left+right)/2,(top+bottom)/2]
  end
  def click_ui(kind,key);@tool.onLButtonDown(0,*center(kind,key),@view);end
  def quads_at(top);@view.draws2d.select { |mode,points| mode==7 && points.first[1].round==top.round };end
  def wide!;@view=PavWideView.new(@picker);end
  # The real controller refuses a remembered material that is not ready in this
  # model (PaintMaterials#state 'installable' -> ExportError with its message).
  NOT_READY='«Canto Roble» todavía no está en este modelo; se instala automáticamente al elegirlo.'

  def test_strip_lists_recents_then_library_swatches_and_marks_the_installable_ones
    build_vista(tool_options('sheet'));wide!
    rows=@tool.instance_variable_get(:@strip_rows)
    assert_equal [binding_of(@sheet)['catalogId'],OTHER['catalogId'],NUEVA['catalogId']],rows.map { |row| row['catalogId'] }
    assert_equal %w[ready ready installable],rows.map { |row| row['state'] }
    @tool.draw(@view)
    # Bottom strip (0.8.20): dark band 116 px high (58 at scale 1), «Sin material» and one wide cell per material.
    assert_equal [[0,784],[1600,784],[1600,900],[0,900]],quads_at(784).first[1].map { |p| p.map(&:round) }
    assert_equal PlanosSanto::SmartPaintTool::BAND,quads_at(784).first[2].to_a.first(3)
    cells=layout[:items].select { |kind,| kind==:cell }
    assert_equal [0,1,2],cells.map { |_,index,| index }
    assert_equal 400,(cells[0][2][2]-cells[0][2][0]).round,'410 px por celda menos la separación'
    assert_equal 96,(cells[0][2][3]-cells[0][2][1]).round,'celdas de 48 px lógicos de alto'
    assert_equal [:none,'none'],layout[:items].find { |kind,| kind==:none }.first(2)
    assert(@view.texts.any? { |_,text,| text=='Sin material' })
    assert(@view.texts.any? { |_,text,| text=='Roble nuevo' })
    # Active cell: orange border 3 logical px (6 at scale 2, 0.8.20), drawn 3 px
    # inside the cell (pixel edges, 0.8.18); the installable one has a corner
    # mark (a white square quad).
    active=@view.draws2d.find { |mode,points,color,width| mode==2 && width==6 && color.to_a.first(3)==PlanosSanto::SmartPaintTool::ORANGE && points.first[1]==797 }
    refute_nil active,'borde naranja en la celda activa'
    assert_equal cells[0][2][0]+3,active[1].first[0]
    mark=@view.draws2d.find { |mode,points,color| mode==7 && points.first[1]==794 && points.first[0]>cells[2][2][0] && color.to_a.first(3)==[255,255,255] }
    refute_nil mark,'marca de esquina «se instala al elegirlo»'
    assert_equal [[cells[2][2][2]-24,794],[cells[2][2][2],794],[cells[2][2][2],818],[cells[2][2][2]-24,818]],mark[1],'24 px a escala 2'
    refute(@view.draws2d.any? { |mode,| mode==4 },'sin triángulos en la barra ni en la tira')
    @tool.onMouseMove(0,*center(:cell,2),@view)
    assert_match(/Roble nuevo\. Clic para usarlo \(se instala en el modelo\); no pinta\./,@events.last['message'])
    assert_equal 2,@events.last['recents'].length,'status still reports only the recents'
  end

  # 0.8.33: with the SKP's chosen materials (rows flagged 'project'), a recent outside them leaves the strip.
  def test_strip_keeps_only_project_materials_when_the_skp_chose_them
    @project_only=true
    build_vista(tool_options('sheet'))
    assert_equal [NUEVA['catalogId']],@tool.instance_variable_get(:@strip_rows).map { |row| row['catalogId'] }
  end

  def test_clicking_an_installable_swatch_asks_the_controller_to_install_it_and_never_paints
    build_vista(tool_options('sheet'));wide!;stack!(entry(@doors[0]))
    click_ui(:cell,2)
    assert_equal [[NUEVA['catalogId'],'sheet']],@picked;assert_empty @selected
    assert_equal 'nueva-uuid',@tool.status['options']['materialUuid']
    assert_empty @model.operations
    click_ui(:cell,1)
    assert_equal [[OTHER['catalogId'],'sheet']],@selected,'a ready swatch is selected without installing'
  end

  def test_top_bar_has_the_three_tabs_with_the_active_one_in_orange_and_switches_without_picking
    build_vista(tool_options('sheet'));wide!;stack!(entry(@doors[0]))
    @tool.draw(@view)
    assert_equal [[0,0],[1600,0],[1600,80],[0,80]],quads_at(0).first[1].map { |p| p.map(&:round) },'barra superior: 80 px a escala 2 (40 lógicos)'
    tabs=layout[:items].select { |kind,| kind==:tab }
    assert_equal [['sheet','Pintar piezas'],['edge','Pintar cantos'],['remove_edge','Quitar canto']],tabs.map { |_,key,_,label| [key,label] }
    orange=@view.draws2d.select { |mode,_points,color| mode==7 && color.to_a.first(3)==PlanosSanto::SmartPaintTool::ORANGE }
    assert_equal 1,orange.length;assert_equal tabs[0][2][0].round,orange.first[1].first[0].round
    assert(@view.texts.any? { |_,text,| text=='PINTAR' })
    assert_nil layout[:bands][:hint],'800 px lógicos con texto de 13 pt: el atajo no entra y se omite'
    with_scale(1.0) { assert_equal 'Tab cambia · Esc termina',@tool.ui_layout(@view)[:bands][:hint],'a 100 % entra' }
    assert_nil layout[:bands][:sub],'en Pintar piezas no hay 1 · 2 · 4'
    picks=@picker.picks
    @tool.onMouseMove(0,*center(:tab,'edge'),@view)
    assert_equal picks,@picker.picks;assert_match(/Pintar cantos: pinta los cantos/,@events.last['message'])
    click_ui(:tab,'edge')
    assert_equal ['edge'],@switches;assert_equal 'edge',@tool.status['mode']
    # 0.9.3: nunca hubo un canto elegido: sin material, el clic lo saca.
    assert_nil @tool.status['options']['materialUuid'];assert_match(/Pintar canto · Sin material: el clic saca el canto/,@events.last['message'])
    assert_equal ['edge'],@recent_calls.drop(1),'the strip follows the new mode'
    # Edge mode: a light band «Cantos por clic 1 2 4» under the tabs.
    assert_equal [0,80,1600,156],layout[:bands][:sub].map(&:round)
    click_ui(:count,'count4')
    assert_equal 4,@tool.status['options']['edgeCount'];assert_equal 4,@remembered.last['edgeCount']
    @view.draws2d.clear;@tool.draw(@view)
    four=item(:count,'count4')[2]
    assert(@view.draws2d.any? { |mode,points,color,width| mode==2 && width==4 && color.to_a.first(3)==PlanosSanto::SmartPaintTool::ORANGE && points.first[0]==four[0]+2 })
    click_ui(:tab,'edge')
    assert_match(/ya está activo/,@events.last['message'])
    assert_equal picks,@picker.picks;assert_empty @model.operations
  end

  # Gabriel 0.8.16, punto 1: «No funciona el cambio de pintar placa a pintar
  # canto, no te deja seleccionarla ni hacer tab lo cambia. Desde placa a canto.»
  # Cause: the controller refuses the remembered edge when it is not ready in
  # this model and the tool used to cancel the switch («No se cambió de modo»).
  def test_tab_from_sheet_reaches_edge_even_when_the_remembered_edge_is_not_ready
    build_vista(tool_options('sheet'));@switch_refusal=NOT_READY
    @tool.onKeyDown(9,1,0,@view)
    assert_equal ['edge'],@switches
    assert_equal 'edge',@tool.status['mode'],'Tab cambia a canto aunque el último canto no esté en el modelo'
    assert_nil @tool.status['options']['materialUuid']
    assert_nil @events.last['error']
    assert_match(/Pintar canto\. Elegí un material.*no está listo en este modelo: «Canto Roble» todavía no está/,@events.last['message'])
    assert_equal [binding_of(@edge)['catalogId']],@tool.instance_variable_get(:@strip_rows).map { |row| row['catalogId'] },'la tira muestra los cantos para elegir'
    @tool.onKeyDown(9,1,0,@view)
    assert_equal 'sheet',@tool.status['mode'],'y Tab vuelve a placa'
  end

  def test_clicking_pintar_cantos_reaches_edge_even_when_the_remembered_edge_is_not_ready
    build_vista(tool_options('sheet'));wide!;@switch_refusal=NOT_READY;stack!(entry(@doors[0]))
    picks=@picker.picks
    click_ui(:tab,'edge')
    assert_equal 'edge',@tool.status['mode'];assert_equal picks,@picker.picks
    click_ui(:cell,0)
    assert_equal [[binding_of(@edge)['catalogId'],'edge']],@selected.last(1)
    assert_equal binding_of(@edge)['uuid'],@tool.status['options']['materialUuid']
  end

  def test_the_palette_brush_still_refuses_a_tab_without_a_ready_material
    build_tool(tool_options('sheet'),switch_mode:lambda { |_mode| raise PlanosSanto::ExportError,NOT_READY })
    @tool.onKeyDown(9,1,0,@view)
    assert_equal 'sheet',@tool.status['mode'];assert_equal NOT_READY,@events.last['error']
  end

  def test_quitar_canto_tab_needs_no_material_shows_1_2_4_and_hides_the_strip
    build_vista(tool_options('sheet'));wide!
    click_ui(:tab,'remove_edge')
    assert_equal 'remove_edge',@tool.status['mode'];assert_equal [],@switches,'quitar canto no pide material al controlador'
    options=@tool.status['options'];assert_nil options['materialUuid'];assert_equal false,options['immediatePiece'];assert_equal 'face',options['paintScope']
    refute_nil item(:count,'count1');assert_nil layout[:bands][:strip];assert_nil item(:none,'none')
    assert_match(/Quitar canto\. Hacé clic en el canto/,@events.last['message'])
    @tool.onKeyDown(9,1,0,@view);assert_equal 'sheet',@tool.status['mode']
  end

  def test_tabs_and_cells_win_over_the_model_and_empty_band_parts_never_paint
    build_vista(tool_options('sheet'));wide!;stack!(entry(@doors[0]))
    picks=@picker.picks;undo=@model.undo_states.length
    @tool.onLButtonDown(0,1580,30,@view) # the hint area of the top band
    @tool.onLButtonDown(0,1590,880,@view) # strip right of the cells
    @tool.onMouseMove(0,1580,30,@view)
    assert_match(/Barra del pincel/,@events.last['message'])
    assert_equal picks,@picker.picks;assert_empty @model.operations;assert_equal undo,@model.undo_states.length
    assert faces_of(@doors[0]).drop(2).none? { |face| face.material }
    @tool.onLButtonDown(0,800,450,@view) # the model: picked as always
    assert_operator @picker.picks,:>,picks
  end

  def test_sin_material_clears_the_brush_material_without_writing
    build_vista(tool_options('sheet'));wide!
    click_ui(:none,'none')
    assert_nil @tool.status['options']['materialUuid'];assert_equal 'sheet',@tool.status['mode']
    assert_equal true,@tool.status['options']['unpaint'];assert_match(/Sin material: el clic despinta la pieza/,@events.last['message'])
    @view.draws2d.clear;@tool.draw(@view)
    none=item(:none,'none')[2]
    assert(@view.draws2d.any? { |mode,points,color| mode==7 && color.to_a.first(3)==PlanosSanto::SmartPaintTool::ORANGE && points.first==none.first(2) },'la celda activa va rellena')
    assert(@view.texts.any? { |_,text,| text=='Despintando' })
    assert_empty @model.operations
  end

  def test_many_materials_page_with_arrows_and_small_views_keep_the_tabs_inside
    build_vista(tool_options('sheet')) # 800 px wide at scale 2 (400 logical): one 150 px cell per page
    cells=layout[:items].select { |kind,| kind==:cell }.map { |_,index,| index }
    assert_equal [0],cells;refute_nil item(:nav,'next');assert_nil item(:nav,'prev')
    click_ui(:nav,'next');click_ui(:nav,'next')
    assert_equal [2],layout[:items].select { |kind,| kind==:cell }.map { |_,index,| index }
    refute_nil item(:nav,'prev');assert_nil item(:nav,'next')
    strip=layout[:bands][:strip]
    assert layout[:items].all? { |_,_,(left,_,right)| left>=0 && right<=800 },'nada de la tira se sale de la vista'
    assert_equal [0,484,800,600],strip
    click_ui(:cell,2);assert_equal [[NUEVA['catalogId'],'sheet']],@picked
    tabs=layout[:items].select { |kind,| kind==:tab }.map { |_,_,rect,| rect }
    assert tabs.all? { |left,_,right,| left>=0 && right<=800 },'las pestañas no desbordan la vista'
    assert_nil layout[:bands][:title],'sin lugar, el título se omite'
  end

  def test_swatch_text_keeps_contrast_and_long_names_are_shortened
    tool=build_vista(tool_options('sheet'))
    assert_equal [255,255,255],tool.contrast([40,30,20]);assert_equal PlanosSanto::SmartPaintTool::DARK_TEXT,tool.contrast([240,240,235])
    assert_equal 'Melamina B…',tool.fit_text(@view,'Melamina Blanca Texturada',220) # 13 pt at scale 2: ~19 px per character
    assert_equal 'Corto',tool.fit_text(@view,'Corto',220)
    # 0.8.50 (H7): el final con el número (espesor o código) nunca se corta.
    assert_equal 'Melamin… 07',tool.fit_text(@view,'Melamina Línea Madera Nórdica 07',220)
    assert_equal 'Melami… 07 Mate',tool.fit_text(@view,'Melamina Nórdica 07 Mate',300)
    assert_equal 'Robl… 18 mm',tool.fit_text(@view,'Roble Kendal 18 mm',220)
  end

  def test_the_bars_follow_ui_scale_factor
    build_vista(tool_options('edge'));wide!
    assert_equal [0,0,1600,80],layout[:bands][:top].map(&:round)
    assert_equal 60,(item(:count,'count1')[2][2]-item(:count,'count1')[2][0]).round
    UI.singleton_class.send(:alias_method,:pav_scale_was,:scale_factor)
    UI.define_singleton_method(:scale_factor) { 1.0 }
    begin
      assert_equal [0,0,1600,40],layout[:bands][:top].map(&:round)
      assert_equal [0,842,1600,900],layout[:bands][:strip].map(&:round)
      assert_equal 30,(item(:count,'count1')[2][2]-item(:count,'count1')[2][0]).round
    ensure
      UI.singleton_class.send(:alias_method,:scale_factor,:pav_scale_was)
    end
  end

  # 0.9.3 «Tamaño de letra» de la ventana: agranda también las barras; lo que se toca sigue donde se ve.
  def test_the_bars_follow_the_letter_size
    build_vista(tool_options('edge'));wide!
    before=item(:count,'count1')[2]
    PlanosSanto::SmartPaintTool.text_percent=125
    assert_equal [0,0,1600,100],layout[:bands][:top].map(&:round)
    left,top,right,bottom=item(:count,'count2')[2]
    assert_equal ((before[2]-before[0])*1.25).round,(right-left).round
    @tool.onLButtonDown(0,(left+right)/2.0,(top+bottom)/2.0,@view);assert_equal 2,@tool.status['options']['edgeCount']
    [110,125,140,160].each do |percent|
      PlanosSanto::SmartPaintTool.text_percent=percent
      rects=layout[:items].map { |entry| entry[2] }
      rects.each { |r| assert r[0]>=-1 && r[2]<=@view.vpwidth+1,"#{percent} %: fuera de la vista #{r.inspect}" }
      rects.combination(2) { |a,b| refute a[0]<b[2]-1 && b[0]<a[2]-1 && a[1]<b[3]-1 && b[1]<a[3]-1,"#{percent} %: se pisan #{a.inspect} #{b.inspect}" }
    end
  ensure
    PlanosSanto::SmartPaintTool.instance_variable_set(:@text_percent,nil)
  end

  # ---- 0.8.18 (calidad visual, Gabriel: «que no sea tan pixelado»). A fill on
  # fractional corners or a 1 px line on a pixel edge is smeared over two
  # half-lit rows; text sized for 100 % looks tiny and soft at 125-150 %.
  def with_scale(value)
    UI.singleton_class.send(:alias_method,:pav_sharp_scale_was,:scale_factor)
    UI.define_singleton_method(:scale_factor) { value }
    yield
  ensure
    UI.singleton_class.send(:alias_method,:scale_factor,:pav_sharp_scale_was)
  end
  def with_text_constants
    added=%i[TextAlignLeft TextAlignCenter TextVerticalAlignCenter].each_with_index.reject { |name,_| Object.const_defined?(name) }
    added.each { |name,value| Object.const_set(name,value) }
    yield
  ensure
    added.each { |name,_| Object.send(:remove_const,name) }
  end
  def whole?(value);(value-value.round).abs<1e-9;end
  def pixel_centre_or_edge?(value);whole?(value*2);end
  def assert_sharp_drawing(context)
    refute_empty @view.draws2d
    @view.draws2d.each do |mode,points,_color,width|
      points.flatten.each do |value|
        if mode==7 then assert whole?(value),"#{context}: relleno en #{value} (no es un píxel entero)"
        else
          assert pixel_centre_or_edge?(value),"#{context}: línea en #{value}"
          if mode==2 && width.to_i.odd? then assert whole?(value-0.5),"#{context}: borde de #{width} px fuera del centro del píxel (#{value})"
          elsif mode==2 then assert whole?(value),"#{context}: borde de #{width} px fuera del borde del píxel (#{value})"
          end
        end
      end
    end
    refute(@view.draws2d.any? { |mode,| mode==4 },"#{context}: sin triángulos (diagonales con antialias)")
    @view.texts.each { |point,text,| assert point.first(2).all? { |value| whole?(value) },"#{context}: texto «#{text}» en #{point.inspect}" }
  end
  def test_bars_strip_and_texts_land_on_whole_pixels_at_fractional_scales
    [1.25,1.5,1.75].each do |scale|
      with_scale(scale) do
        %w[sheet edge remove_edge].each do |mode|
          build_vista(tool_options(mode));wide!;stack!(entry(@doors[0]))
          @tool.onMouseMove(0,*center(:tab,'edge'),@view) # tooltip too
          @tool.draw(@view)
          assert_sharp_drawing("#{mode} a #{scale}")
          layout[:items].each { |_,_,rect,| assert rect.all? { |value| value.is_a?(Integer) },"rectángulo #{rect.inspect}" }
          %i[top sub strip].each { |band| assert(layout[:bands][band].all? { |value| value.is_a?(Integer) }) if layout[:bands][band] }
        end
      end
    end
  end
  def test_neighbouring_tabs_and_cells_share_their_whole_pixel_edge
    with_scale(1.25) do
      build_vista(tool_options('sheet'));wide!
      tabs=layout[:items].select { |kind,| kind==:tab }.map { |_,_,rect,| rect }
      tabs.each_cons(2) { |a,b| assert_equal a[2],b[0],'sin hueco ni superposición entre pestañas' }
      cells=layout[:items].select { |kind,| kind==:cell }.map { |_,_,rect,| rect }
      assert_operator cells.length,:>=,2
      widths=cells.map { |left,_,right,| right-left };assert_operator widths.max-widths.min,:<=,1
    end
  end
  def test_the_palette_strip_and_tooltip_are_on_whole_pixels_too
    with_scale(1.25) do
      build_tool(tool_options('sheet'));hover_on(@doors[0],x:401,y:299);@tool.draw(@view)
      assert_sharp_drawing('tira de la paleta')
      assert(@view.texts.any? { |_,text,| text=='Recientes · clic o 1–6' })
    end
  end
  # 0.8.20 (Gabriel: «muy pixelado y chico»): 13 pt labels (17 logical px of
  # em, 10 px in 0.8.19) and one adjustment point, font_size(view,pt).
  def test_text_size_follows_ui_scale_factor_and_uses_a_readable_font
    { 1.0=>[17,19],1.25=>[22,23],1.5=>[26,28],2.0=>[35,37] }.each do |scale,(label,count)|
      with_scale(scale) do
        build_vista(tool_options('edge'));wide!;stack!(entry(@doors[0]))
        @tool.onMouseMove(0,*center(:count,'count1'),@view);@tool.draw(@view)
        sizes=@view.texts.to_h { |_,text,options| [text,options[:size]] }
        assert_equal label,sizes['Cantos por clic'],"etiquetas a escala #{scale}"
        assert_equal label,sizes['Pintar piezas'];assert_equal label,sizes['PINTAR']
        assert_equal count,sizes['1'],"1 2 4 a escala #{scale}"
        assert_equal label,sizes[@tool.bar_hint('count1')],"globo a escala #{scale}"
        assert @view.texts.all? { |_,_,options| options[:size].is_a?(Integer) }
      end
    end
    Sketchup.singleton_class.send(:define_method,:platform) { :platform_win }
    begin
      build_vista(tool_options('sheet'));wide!;@tool.draw(@view)
      assert @view.texts.all? { |_,_,options| options[:font]=='Segoe UI' },'Windows: fuente de la interfaz del sistema'
    ensure
      Sketchup.singleton_class.send(:remove_method,:platform)
    end
  end
  class BoundsView < PavWideView
    Bounds=Struct.new(:width,:height)
    attr_reader :measured
    # px per :size unit as this double's SketchUp would draw it (0.55 em per character).
    def unit;1.0;end
    def text_bounds(_point,text,options);(@measured||=[]) << [text,options];Bounds.new(text.length*options[:size]*0.55*unit,options[:size]*1.3*unit);end
  end
  # A SketchUp that scales :size by the display itself (×UI.scale_factor).
  class DpiBoundsView < BoundsView
    def unit;UI.scale_factor;end
  end
  # A SketchUp whose :size is in points (×4/3) and scaled by the display.
  class PointBoundsView < BoundsView
    def unit;UI.scale_factor*4.0/3;end
  end
  def test_centred_labels_use_text_bounds_and_start_on_a_whole_pixel
    with_text_constants do
      with_scale(1.25) do
        build_vista(tool_options('edge'));@view=BoundsView.new(@picker);@tool.draw(@view)
        tab=item(:tab,'sheet');left,top,right,bottom=tab[2]
        drawn=@view.texts.find { |_,text,| text=='Pintar piezas' }
        refute_nil drawn
        point,_,options=drawn
        # Ten digits at size 100 measure 550 px: 0.982 px per unit; 13 pt × 4/3 × 1.25 = 21.7 px -> size 22.
        assert_equal 22,options[:size]
        width='Pintar piezas'.length*22*0.55
        assert_equal [((left+right)/2-width/2.0).round,(top+bottom)/2],point.first(2)
        assert_equal TextAlignLeft,options[:align];assert_equal TextVerticalAlignCenter,options[:vertical_align]
        assert(@view.measured.any? { |text,measured| text=='Pintar piezas' && measured[:size]==22 },'se mide con la misma fuente que se dibuja')
        assert(@view.measured.any? { |text,measured| text=='0000000000' && measured[:size]==100 },'calibra con diez dígitos a tamaño 100')
        assert_sharp_drawing('con text_bounds')
      end
    end
  end
  # Hypothesis (a) of 0.8.20: whatever SketchUp does with :size (pixels,
  # points, scaled by the display or not), the label ends at the same em in
  # view pixels: never scaled twice (too big) nor not at all (too small).
  def test_the_em_on_screen_is_the_same_whatever_sketchup_does_with_size
    [1.0,1.5,2.0].each do |scale|
      with_scale(scale) do
        ems=[BoundsView,DpiBoundsView,PointBoundsView].map do |klass|
          build_vista(tool_options('sheet'));@view=klass.new(@picker);@tool.draw(@view)
          size=@view.texts.find { |_,text,| text=='Pintar piezas' }[2][:size]
          size*0.982*@view.unit # view pixels of em the double would draw
        end
        target=13*4.0/3*scale
        ems.each { |em| assert_in_delta target,em,0.8*@view.unit,"em a escala #{scale}: #{ems.inspect}" }
      end
    end
  end
  def test_a_nonsense_measure_falls_back_to_pixels
    zero=Class.new(BoundsView) { def text_bounds(_point,_text,_options);Bounds.new(0,0);end }
    with_scale(1.5) do
      build_vista(tool_options('sheet'));@view=zero.new(@picker);@tool.draw(@view)
      assert_equal 26,@view.texts.find { |_,text,| text=='Pintar piezas' }[2][:size]
    end
  end
  # Hypothesis (d): borders and the tooltip box follow the scale; tooltip
  # light-on-dark beside the cursor badge, inside the view.
  def test_borders_scale_and_the_tooltip_is_a_dark_box_inside_the_view
    with_scale(1.5) do
      build_vista(tool_options('sheet'));wide!;stack!(entry(@doors[0]))
      @tool.onMouseMove(0,1590,450,@view);@tool.draw(@view)
      box=@view.draws2d.select { |mode,_points,color| mode==7 && color.to_a.first(3)==PlanosSanto::SmartPaintTool::BAND }.last
      refute_nil box,'globo con fondo oscuro'
      xs=box[1].map(&:first);assert_operator xs.max,:<=,1600,'el globo no se sale por la derecha'
      assert_operator xs.max,:<,1590,'cerca del borde derecho va a la izquierda del cursor'
      line1=@view.texts.find { |_,text,| text.start_with?('Puerta 1') }
      assert_equal PlanosSanto::SmartPaintTool::LIGHT_TEXT,line1[2][:color].to_a.first(3)
      assert_sharp_drawing('globo a 1,5')
      cells=@view.draws2d.select { |mode,_,_,width| mode==2 && width }.map { |_,_,_,width| width }.uniq.sort
      assert_includes cells,2,'borde de 1 px lógico = 2 px a 150 %'
      assert_includes cells,5,'borde activo de 3 px lógicos = 5 px a 150 % (4,5 redondeado)'
    end
  end
  # Hypothesis (c): real texture thumbnails in the swatches (2020+ API),
  # cropped without stretching, released on deactivate; flat colour otherwise.
  class TextureView < PavWideView
    attr_reader :loaded,:released,:textured
    def initialize(picker);super;@loaded=[];@released=[];@textured=[];end
    def load_texture(rep);@loaded << rep;700+@loaded.length;end
    def release_texture(id);@released << id;true;end
    def draw2d(mode,points,**options)
      return super(mode,points) if options.empty?
      @textured << [mode,points.map { |p| p.to_a.first(2) },options]
    end
  end
  FakeRep=Struct.new(:width,:height)
  class FakeTexture
    def initialize(width,height);@width=width;@height=height;end
    def image_width;@width;end
    def image_height;@height;end
    def image_rep(_colorize=false);FakeRep.new(@width,@height);end
  end
  def test_swatches_draw_the_material_texture_and_fall_back_to_colour
    @sheet.define_singleton_method(:texture) { FakeTexture.new(1024,512) }
    build_vista(tool_options('sheet'));@view=TextureView.new(@picker);@tool.draw(@view);@tool.draw(@view)
    assert_equal 1,@view.loaded.length,'una textura por material y sesión'
    mode,points,options=@view.textured.first
    assert_equal 7,mode;assert_equal 701,options[:texture]
    cell=item(:cell,0)[2];assert_equal [[cell[0],cell[1]],[cell[2],cell[1]],[cell[2],cell[3]],[cell[0],cell[3]]],points
    uvs=options[:uvs];assert_equal 4,uvs.length
    aspect=(cell[2]-cell[0]).to_f/(cell[3]-cell[1])
    assert_in_delta 1.0,uvs[1][0]-uvs[0][0],1e-9,'imagen 2:1 en celda más ancha: todo el ancho'
    assert_in_delta 2.0/aspect,uvs[0][1]-uvs[3][1],1e-9,'y el centro de su alto, sin estirar'
    assert(@view.draws2d.any? { |m,_,color| m==7 && color.to_a.first(3)==[10,20,30] },'la muestra sin material en el modelo sigue con su color plano')
    @tool.deactivate(@view);assert_equal [701],@view.released
  end
  def test_without_load_texture_or_with_a_failure_the_swatch_is_flat
    [lambda { raise IOError,'sin imagen' },lambda { FakeTexture.new(8192,8192) }].each do |texture|
      @sheet.define_singleton_method(:texture,&texture)
      build_vista(tool_options('sheet'));@view=TextureView.new(@picker);@tool.draw(@view);@tool.draw(@view)
      assert_empty @view.textured;assert_empty @view.loaded
      color=@sheet.color.then { |c| [c.red,c.green,c.blue] }
      assert(@view.draws2d.any? { |m,points,rgb| m==7 && points.first==item(:cell,0)[2].first(2) && rgb.to_a.first(3)!=[255,255,255] },"color plano: #{color.inspect}")
    end
    build_vista(tool_options('sheet'));@tool.draw(@view) # PavWideView: no load_texture
    assert(@view.draws2d.any? { |m,points| m==7 && points.first==item(:cell,0)[2].first(2) })
  end
  def png_size(path);File.binread(path,24)[16,8].unpack('NN');end
  def test_every_cursor_has_svg_32_and_64_px_versions_with_the_same_drawing
    folder=File.expand_path('../cursors',__dir__)
    PlanosSanto::SmartPaintTool::CURSORS.each_value do |name|
      base=name.delete_suffix('.png')
      assert_equal [32,32],png_size(File.join(folder,name)),name
      assert_equal [64,64],png_size(File.join(folder,"#{base}-64.png")),name
      svg=File.read(File.join(folder,"#{base}.svg"),encoding:'UTF-8')
      assert svg.start_with?('<?xml'),name;assert_includes svg,'viewBox="0 0 32 32"'
      refute_match(/<(?:script|style|text|image|filter)\b/,svg,'SVG simple: solo formas')
      assert_includes svg,'<rect x="6" y="6" width="2" height="2" fill="#111111"/>','punto activo: el centro de la cruz en (7,7)'
    end
  end
  # Cursors (0.8.20): SVG on Windows, 64 px at >= 150 % without it, 32 px otherwise.
  def test_cursor_file_prefers_the_svg_on_windows_and_scales_the_png_hot_spot
    klass=PlanosSanto::SmartPaintTool
    assert_equal ['paint-piece.png',7,7],klass.cursor_file('piece').then { |path,x,y| [File.basename(path),x,y] },'macOS / sin plataforma: PNG de 32'
    Sketchup.singleton_class.send(:define_method,:platform) { :platform_win }
    begin
      assert_equal ['paint-edge.svg',7,7],klass.cursor_file('edge').then { |path,x,y| [File.basename(path),x,y] }
      original=File.method(:file?)
      File.stub(:file?,lambda { |path| path.to_s.end_with?('.svg') ? false : original.call(path) }) do
        assert_equal ['paint-edge-64.png',14,14],klass.cursor_file('edge').then { |path,x,y| [File.basename(path),x,y] },'escala 2 sin SVG'
        with_scale(1.25) { assert_equal ['paint-edge.png',7,7],klass.cursor_file('edge').then { |path,x,y| [File.basename(path),x,y] } }
      end
    ensure
      Sketchup.singleton_class.send(:remove_method,:platform)
    end
  end

  def test_a_click_on_the_model_without_material_explains_how_to_choose_one_and_does_not_paint
    build_vista(blank('sheet'))
    assert_equal PlanosSanto::SmartPaintTool::NO_MATERIAL,@events.last['message']
    click_on(@doors[0],2)
    assert_equal PlanosSanto::SmartPaintTool::NO_MATERIAL,@events.last['message']
    assert_empty @model.operations;assert faces_of(@doors[0]).drop(2).none? { |face| face.material }
  end

  def test_the_materials_tray_chooses_the_brush_material_and_explains_unbound_ones
    build_vista(blank('sheet'))
    assert_equal 1,@tray.observers.length
    @tray.observers.first.onMaterialSetCurrent(@tray,@edge)
    assert_equal 'edge',@tool.status['mode'];assert_equal binding_of(@edge)['uuid'],@tool.status['options']['materialUuid']
    assert_match(/Canto Blanco \(bandeja Materiales\)/,@events.last['message'])
    loose=PavMaterial.new(993,'Pintura suelta',Sketchup::Color.new(1,1,1),1,nil)
    @tray.observers.first.onMaterialSetCurrent(@tray,loose)
    assert_match(/«Pintura suelta» no está en la biblioteca/,@events.last['error'])
    assert_equal binding_of(@edge)['uuid'],@tool.status['options']['materialUuid'],'an unusable material keeps the current one'
    @tool.stop(@view);assert_empty @tray.observers
  end

  def test_tab_without_a_remembered_material_switches_mode_in_the_view
    build_vista(tool_options('sheet'))
    @tool.onKeyDown(9,1,0,@view)
    assert_equal 'edge',@tool.status['mode'];assert_nil @tool.status['options']['materialUuid']
    assert_match(/Sin material: el clic saca el canto\. Para pintar, elegí un canto en la tira/,@events.last['message'])
  end

  def test_the_palette_brush_keeps_its_old_strip_and_tray_behaviour
    build_tool(tool_options('sheet'))
    assert_equal 2,@tool.instance_variable_get(:@strip_rows).length;assert_nil @tray.observers
    @tool.draw(@view);refute(@view.draws2d.any? { |mode,points| mode==7 && [0,12].include?(points.first[1].round) },'sin barra de pestañas en la paleta')
    assert_nil @tool.ui_layout(@view)
  end

  # ---- 0.8.17 (punto 3, cortes): SketchUp's Materials tray selects its own
  # Paint Bucket, which deactivates the brush. A usable tray choice brings the
  # brush back by itself; Esc or an unusable material never does.
  def with_timers
    timers=[]
    UI.singleton_class.send(:alias_method,:pav_timer_was,:start_timer)
    UI.define_singleton_method(:start_timer) { |delay,_repeat=false,&block| timers << [delay,block];timers.length }
    yield timers
  ensure
    UI.singleton_class.send(:alias_method,:start_timer,:pav_timer_was)
  end
  def run_now(timers)
    due=timers.select { |delay,| delay.zero? };timers.reject! { |delay,| delay.zero? }
    due.each { |_,block| block.call }
  end
  def selections!
    @now=10.0;@tool.instance_variable_set(:@clock,lambda { @now })
    selected=@tool_selections=[]
    @model.define_singleton_method(:select_tool) { |tool| selected << tool;tool&.activate }
  end

  def test_a_tray_choice_followed_by_the_paint_bucket_selects_the_brush_again
    build_vista(blank('sheet'));selections!
    with_timers do |timers|
      @tray.observers.first.onMaterialSetCurrent(@tray,@edge) # the tray first
      @now+=0.05;@tool.deactivate(@view)                      # then SketchUp's Paint Bucket
      assert_equal false,@tool.status['active'];assert_match(/vuelve a activarse/,@events.last['message'])
      run_now(timers)
      assert_equal [@tool],@tool_selections;assert_equal true,@tool.status['active']
      assert_equal 'edge',@tool.status['mode'];assert_equal binding_of(@edge)['uuid'],@tool.status['options']['materialUuid']
      assert_equal 1,@tray.observers.length,'one observer, never duplicated'
    end
  end

  def test_a_tray_choice_that_arrives_after_the_deactivation_also_brings_the_brush_back
    build_vista(blank('sheet'));selections!
    with_timers do |timers|
      @tool.deactivate(@view)
      assert_equal 1,@tray.observers.length,'the tray observer outlives the deactivation for a moment'
      @now+=0.3;@tray.observers.first.onMaterialSetCurrent(@tray,@sheet)
      run_now(timers)
      assert_equal [@tool],@tool_selections;assert_equal binding_of(@sheet)['uuid'],@tool.status['options']['materialUuid']
    end
  end

  def test_after_the_grace_or_with_an_unusable_material_the_other_tool_stays
    build_vista(blank('sheet'));selections!
    with_timers do |timers|
      @tool.deactivate(@view)
      loose=PavMaterial.new(993,'Pintura suelta',Sketchup::Color.new(1,1,1),1,nil)
      @now+=0.2;@tray.observers.first.onMaterialSetCurrent(@tray,loose)
      assert_match(/no está en la biblioteca/,@events.last['error'])
      @now+=5;@tray.observers.first.onMaterialSetCurrent(@tray,@edge)
      run_now(timers)
      assert_empty @tool_selections;assert_equal false,@tool.status['active']
      grace=timers.find { |delay,| delay==PlanosSanto::SmartPaintTool::TRAY_GRACE }
      grace[1].call;assert_empty @tray.observers,'the observer leaves after the grace'
    end
  end

  def test_escape_stops_for_good_even_with_a_tray_choice_right_after
    build_vista(blank('sheet'));selections!
    with_timers do |timers|
      @tray.observers.first.onMaterialSetCurrent(@tray,@edge)
      @tool.onCancel(0,@view)
      assert_equal [nil],@tool_selections;assert_empty @tray.observers
      @tool.deactivate(@view);run_now(timers)
      assert_equal [nil],@tool_selections,'Esc nunca vuelve a seleccionar el pincel'
    end
  end

  # ---- 0.8.17 (punto 3, cortes): no exception of a Tool callback reaches SketchUp.
  class PavBrokenView < PavView
    def vpwidth;1600;end
    def vpheight;900;end
    def draw2d(*_args);raise TypeError,'draw2d roto';end
    def draw(*_args);raise TypeError,'draw roto';end
  end
  def test_a_failing_draw_never_reaches_sketchup_and_is_reported_in_the_status_bar
    build_vista(tool_options('sheet'));hover_on(@doors[0])
    Sketchup.pav_status_texts=[]
    @tool.draw(PavBrokenView.new(@picker))
    assert_match(/Pincel: falló draw.*TypeError.*sigue activa/,Sketchup.pav_status_texts.last)
    assert_equal true,@tool.status['active']
  end

  def test_errors_inside_callbacks_are_contained_and_the_tool_stays_active
    build_vista(tool_options('sheet'));wide!;Sketchup.pav_status_texts=[]
    @tool.instance_variable_set(:@on_event,lambda { |_event| raise IOError,'ventana cerrada' })
    hover_on(@doors[0])
    @tool.onLButtonDown(0,800,450,@view)
    assert_equal true,@tool.onKeyDown(9,1,0,@view)
    @tool.onMouseMove(0,*center(:tab,'edge'),@view)
    @tool.draw(@view)
    assert_equal true,@tool.instance_variable_get(:@active)
    assert_match(/Pincel: falló on(MouseMove|LButtonDown|KeyDown) \(IOError\)/,Sketchup.pav_status_texts.last)
  end

  def test_the_wrapped_callbacks_keep_the_arity_sketchup_expects
    klass=PlanosSanto::SmartPaintTool
    {activate:0,deactivate:1,suspend:1,resume:1,onMouseMove:4,onLButtonDown:4,onKeyDown:4,onKeyUp:4,onCancel:2,draw:1,onSetCursor:0,getMenu:-2}.each do |name,arity|
      assert_equal arity,klass.instance_method(name).arity,name.to_s
    end
    assert_equal 1,klass.ancestors.count { |mod| mod.is_a?(Module) && !mod.is_a?(Class) && mod.instance_methods(false).include?(:draw) },'un solo envoltorio'
  end

  def test_escape_deselects_the_tool_even_if_stopping_fails
    build_vista(tool_options('sheet'));selections!
    @tool.instance_variable_set(:@on_event,lambda { |_event| raise IOError,'ventana cerrada' })
    @tool.onCancel(0,@view)
    assert_equal [nil],@tool_selections
  end
end

# 0.8.41 (Gabriel: «mejorar interfaz de pintura para que se vea de qué está
# pintado el material al colocar el cursor arriba»). The tooltip says what the
# pointed piece has TODAY (ficha, «18 mm · SKU», heredado, sin pintar, canto)
# and then what the click applies. Doubles only: nothing here is SketchUp.
class PavHoverMaterialTest < Minitest::Test
  include PavFixture
  ROBLE=SHEET.merge('id'=>'55555555-5555-5555-5555-555555555555','name'=>'Roble Santana','sku'=>'ROB-18','thicknessesMm'=>[18])
  def setup
    build_fixture
    @roble=material(993,ROBLE,Sketchup::Color.new(168,118,72));@model.materials=[@sheet,@edge,@roble]
    @fichas_calls=0
  end
  def fichas
    @fichas_calls+=1
    {SHEET['id']=>SHEET.merge('sku'=>'MEL-18','thicknessesMm'=>[18]),EDGE['id']=>EDGE.merge('sku'=>'CB-22','thicknessMm'=>0.45,'thicknessesMm'=>[0.45,2]),ROBLE['id']=>ROBLE}
  end
  def roble_options(**patch);tool_options('sheet','catalogId'=>ROBLE['id'],'materialUuid'=>binding_of(@roble)['uuid'],**patch);end
  def brush(options,view: PavPlainView,with_fichas: true)
    test=self;extra=with_fichas ? {fichas:lambda { test.fichas }} : {}
    build_tool(options,view:view,**extra)
  end
  def lines;@tool.tooltip_lines(false).map(&:first);end
  def current;@tool.status['hover']['current'];end

  def test_own_board_with_its_library_ficha_then_the_new_material
    paint_sheet_on_board!;brush(roble_options);hover_on(@doors[0])
    # 0.8.43: «Pintar pieza» (HER-14), no SKU when the name is not repeated (HER-14),
    # the separation note (HER-01) and the thickness warning (HER-13: the board is 19,05 mm).
    assert_equal ['Puerta 1 · Pintar pieza · Solo esta (de 4)','Placa: Melamina Blanca · 18 mm','→ Roble Santana · 18 mm',
                  'Se separa de sus 3 copias · Ctrl+clic pinta las 4','La pieza mide 19,05 mm, la placa es de 18 mm'],lines
    assert_equal({'part'=>'sheet','state'=>'painted','name'=>'Melamina Blanca','detail'=>'18 mm','kind'=>'sheet','color'=>[240,240,235],'label'=>'Placa'},current)
    assert_equal current,@events.last['hover']['current'],'la paleta recibe lo mismo'
  end
  def test_the_same_material_says_so_instead_of_an_arrow
    paint_sheet_on_board!;brush(tool_options('sheet'));hover_on(@doors[0])
    assert_equal '✓ Ya tiene este material',lines[2];assert_equal true,current['same']
    refute(lines.any? { |line| line.start_with?('Se separa') },'nada cambia: nada se separa')
  end
  def test_inherited_from_the_component_is_marked_and_never_same
    @doors[1].material=@sheet;brush(tool_options('sheet'));hover_on(@doors[1])
    assert_equal 'Placa: Melamina Blanca · 18 mm · heredado',lines[1]
    assert_equal 'inherited',current['state'];refute current.key?('same'),'pintar sí cambia las caras: no es «ya lo tiene»'
  end
  def test_unpainted_board
    brush(roble_options);hover_on(@doors[0])
    assert_equal 'Placa: Sin pintar',lines[1];assert_equal({'part'=>'sheet','state'=>'none','label'=>'Placa'},current)
  end
  def test_a_sketchup_material_without_ficha_keeps_its_name
    laca=Sketchup::Material.new(55,'Laca gris',Sketchup::Color.new(120,124,130),1,nil)
    @board.entities.first(2).each { |face| face.material=laca };brush(roble_options);hover_on(@doors[0])
    assert_equal 'Placa: Laca gris · sin ficha',lines[1];assert_equal [120,124,130],current['color']
  end
  def test_without_the_library_it_uses_the_sketchup_names
    paint_sheet_on_board!;brush(roble_options,with_fichas:false);hover_on(@doors[0])
    assert_equal ['Placa: Melamina Blanca','→ Roble Santana','Se separa de sus 3 copias · Ctrl+clic pinta las 4'],lines.drop(1)
  end
  def test_edge_mode_shows_the_edge_band_of_the_pointed_side
    paint_sheet_on_board!;@board.entities[2].material=@edge;@board.entities[3].material=@sheet
    brush(tool_options('edge','edgeCount'=>1));hover_on(@doors[0],2)
    assert_equal ['Puerta 1 · 1 canto · Solo esta (de 4)','Canto: Canto Blanco · 22 × 0,45 mm','✓ Ya tiene este material'],lines
    hover_on(@doors[0],3)
    assert_equal ['Canto: Sin canto','→ Canto Blanco · 22 × 0,45 mm','Se separa de sus 3 copias · Ctrl+clic pinta las 4'],lines.drop(1),'la placa en el canto no es un canto'
    hover_on(@doors[0],4);assert_equal 'Canto: Sin canto',lines[1]
  end
  def test_a_refused_click_keeps_the_current_material_and_says_why
    brush(tool_options('edge'));hover_on(@doors[0],2)
    assert_equal ['Canto: Sin canto','Canto sin placa: pintá primero la placa de esta pieza.'],lines.drop(1)
    assert_equal [200,0,0],@tool.tooltip_lines(false).last[1]
  end
  def test_the_eyedropper_uses_the_same_rows
    paint_sheet_on_board!;@board.entities[2].material=@edge;brush(tool_options('sheet'))
    @tool.onKeyDown(18,1,0,@view);hover_on(@doors[0],2)
    assert_equal ['Puerta 1 · Cuentagotas','Canto: Canto Blanco · 22 × 0,45 mm','→ Tomar para pintar'],lines
    hover_on(@doors[0],4)
    assert_equal 'Material: Sin material',lines[1];assert_match(/no tiene material para tomar/,lines[2])
  end
  def test_hover_reads_once_per_piece_never_writes_and_reads_the_library_only_on_activate
    paint_sheet_on_board!;brush(roble_options);assert_equal 1,@fichas_calls
    before=@board.entities.map { |face| [face.material,face.back_material] };undo=@model.undo_states.length
    hover_on(@doors[0]);reads=0
    PlanosSanto::MaterialResolver.singleton_class.send(:alias_method,:pav_observe_was,:observe_binding)
    PlanosSanto::MaterialResolver.define_singleton_method(:observe_binding) { |material| reads+=1;pav_observe_was(material) }
    begin
      10.times { |i| @tool.onMouseMove(0,400+i,300,@view);@tool.draw(@view) }
      hover_on(@doors[1]) # same definition and materials: memoized rows
      assert_equal 0,reads,'ni el movimiento ni el dibujo releen vínculos'
    ensure
      PlanosSanto::MaterialResolver.singleton_class.send(:alias_method,:observe_binding,:pav_observe_was)
    end
    assert_equal 1,@fichas_calls,'la biblioteca no se lee en el hover'
    assert_equal before,@board.entities.map { |face| [face.material,face.back_material] }
    assert_empty @model.operations;assert_equal undo,@model.undo_states.length
  end
  def test_a_click_refreshes_what_the_palette_sees
    brush(tool_options('sheet'));hover_on(@doors[0]);assert_equal 'none',@events.last['hover']['current']['state']
    click_on(@doors[0]);assert @events.last['changed'];hover_on(@doors[0])
    now=@tool.status['hover']['current']
    assert_equal 'painted',now['state'];assert_equal 'Melamina Blanca',now['name'];assert_equal true,now['same']
    signature=@tool.signature(@tool.status.merge('message'=>'x'))
    refute_equal signature,@tool.signature(@tool.status.merge('message'=>'x','hover'=>@tool.status['hover'].merge('current'=>{'state'=>'none'}))),'otro material = otro evento para la paleta'
  end
  # Old doubles and very old APIs: text only, one line per row; no draw_text at all: nothing.
  def test_text_only_and_draw_less_views_keep_working
    paint_sheet_on_board!;brush(roble_options);hover_on(@doors[0]);@tool.draw(@view)
    assert_equal lines,@view.texts.last(lines.length).map { |_,text,| text }
    bare=Class.new { def pick_helper;nil;end;def invalidate;end;def draw(*_args);end;attr_accessor :drawing_color }.new
    @tool.draw(bare);assert @tool.status['active']
  end
  def test_the_box_has_swatches_a_state_stripe_and_lands_on_whole_pixels
    paint_sheet_on_board!;brush(roble_options,view:PavView);hover_on(@doors[0]);@tool.draw(@view)
    quads=@view.draws2d.select { |mode,| mode==7 }
    box=quads.find { |_,_,color| color.to_a.first(3)==PlanosSanto::SmartPaintTool::BAND };refute_nil box
    left,top,right,bottom=[box[1].map(&:first).min,box[1].map(&:last).min,box[1].map(&:first).max,box[1].map(&:last).max]
    quads=quads.select { |_,points| points.all? { |x,y| x.between?(left,right) && y.between?(top,bottom) } } # the tooltip only, not the strip
    current=quads.find { |_,_,color| color.to_a.first(3)==[240,240,235] };target=quads.find { |_,_,color| color.to_a.first(3)==[168,118,72] }
    refute_nil current,'muestra del material actual';refute_nil target,'muestra del material nuevo'
    assert_operator target[1][0][1],:>,current[1][0][1],'lo nuevo debajo de lo actual'
    stripe=quads.find { |_,_,color| color.to_a.first(3)==[134,222,146] };refute_nil stripe,'franja verde: el clic pinta'
    assert(@view.draws2d.all? { |mode,points| mode!=7 || points.flatten.all? { |value| value==value.round } })
    texts=@view.texts.map { |point,text,options| [text,point,options] }
    assert(texts.all? { |_,point,| point.first(2).all? { |value| value==value.round } })
    name=texts.find { |text,| text=='Puerta 1' };assert name[2][:bold];assert_equal PlanosSanto::SmartPaintTool::LIGHT_TEXT,name[2][:color].to_a.first(3)
    assert(texts.any? { |text,| text=='Melamina Blanca' });assert(texts.any? { |text,| text==' · 18 mm' })
    assert_equal PlanosSanto::SmartPaintTool::MUTED_TEXT,texts.find { |text,| text=='Placa: ' }[2][:color].to_a.first(3)
  end
  def test_unpainted_swatch_is_hollow_and_a_refusal_turns_the_stripe_red
    brush(tool_options('edge'),view:PavView);hover_on(@doors[0],2);@tool.draw(@view)
    hollow=@view.draws2d.find { |mode,_,color| mode==2 && color.to_a.first(3)==PlanosSanto::SmartPaintTool::MUTED_TEXT }
    refute_nil hollow,'«Sin canto»: muestra vacía'
    assert(@view.draws2d.any? { |mode,_,color| mode==7 && color.to_a.first(3)==[255,138,128] },'franja roja')
  end
  def test_the_current_swatch_shows_the_texture_of_the_material
    @sheet.define_singleton_method(:texture) { PinturaEnVistaToolTest::FakeTexture.new(512,256) }
    paint_sheet_on_board!;brush(roble_options,view:PinturaEnVistaToolTest::TextureView);hover_on(@doors[0]);@tool.draw(@view);@tool.draw(@view)
    assert_equal 1,@view.loaded.length,'una textura por material'
    refute_empty @view.textured
    @tool.deactivate(@view);assert_equal [701],@view.released
  end
  def test_the_pointed_piece_gets_an_orange_frame_and_a_red_one_when_refused
    paint_sheet_on_board!;brush(roble_options);hover_on(@doors[0]);@view.draws.clear;@tool.draw(@view)
    frame=@view.draws.select { |mode,_,color| mode==1 && !color.is_a?(String) && color.to_a.first(3)==PlanosSanto::SmartPaintTool::ORANGE }
    assert_equal 1,frame.length;assert_equal 2*4*2,frame.first[1],'los 4 lados de las 2 caras que pinta el clic, sin las diagonales'
    @board.entities.first(2).each { |face| face.material=nil;face.back_material=nil }
    brush(tool_options('edge'));hover_on(@doors[0],2);@view.draws.clear;@tool.draw(@view)
    assert(@view.draws.any? { |mode,_,color| mode==1 && !color.is_a?(String) && color.to_a.first(3)==[220,30,30] })
  end
  def test_numbers_are_written_the_argentine_way
    tool=brush(roble_options)
    assert_equal '18',tool.mm_number(18);assert_equal '19,05',tool.mm_number(19.05);assert_equal '0,45',tool.mm_number(0.45)
    assert_nil tool.mm_number('x');assert_nil tool.mm_number(0)
    assert_equal '22 × 0,45 mm · CB-22',tool.ficha_detail('kind'=>'edge','widthMm'=>nil,'widthsMm'=>[22],'thicknessMm'=>0.45,'thicknessesMm'=>[0.45,2],'sku'=>' CB-22 ')
    assert_equal '0,45 mm',tool.ficha_detail('kind'=>'edge','widthMm'=>nil,'widthsMm'=>[22,45],'thicknessMm'=>0.45),'varios anchos: no se elige uno'
    assert_equal '18 mm',tool.ficha_detail('kind'=>'sheet','thicknessMm'=>nil,'thicknessesMm'=>[18])
    assert_nil tool.ficha_detail('kind'=>'sheet','thicknessMm'=>nil,'thicknessesMm'=>[15,18]),'varios espesores: no se elige uno'
    assert_nil tool.ficha_detail('kind'=>'sheet')
  end
end

# 0.8.42 «Correcciones críticas» del pincel en vista (HER-03/04/05/06/07/10/16/17/18), con dobles de la API.
class PavCorrecciones0842Test < Minitest::Test
  include PavFixture
  def setup
    build_fixture;paint_sheet_on_board!
    UI.pav_messages=[];UI.pav_messagebox=nil;UI.pav_no_messagebox=nil;UI.pav_inputbox_calls=[];Sketchup.pav_status_texts=[]
  end
  def teardown;UI.pav_no_messagebox=nil;UI.pav_messagebox=nil;end
  # A second «Bajo mesada» that shares the definition of the first one: its doors are the same entities.
  def share_module!
    @copy=Sketchup::Group.new(2,'Bajo mesada copia',@root.definition,Geom::Transformation.translation(0,500,0))
    @model.entities << @copy
  end
  # Hardware placed by Planos Santo: a root group PlanosSantoHerrajes holding a component with faces.
  def place_hardware!
    hinge=Fixture.board_definition;hinge.name='Bisagra codo 0'
    hinge.entities.each_with_index { |face,index| face.material=nil;face.define_singleton_method(:persistent_id) { 900+index } }
    @hardware_item=Sketchup::ComponentInstance.new(81,'Bisagra',hinge)
    @hardware_item.set_attribute(PlanosSanto::HardwareModel::DICTIONARY,'role','item')
    @hardware=Sketchup::Group.new(80,'Herrajes · Bajo mesada',Sketchup::Definition.new('Herrajes','herrajes',[@hardware_item]))
    @hardware.set_attribute(PlanosSanto::HardwareModel::DICTIONARY,'role','group')
    @model.entities << @hardware
  end
  def menu!(door=@doors[0])
    hover_on(door);menu=PavMenu.new;assert_equal true,@tool.getMenu(menu,0,400,300,@view);menu
  end

  # ---- HER-04: renombrar u ocultar dentro de un módulo con copias pregunta antes.
  def test_rename_inside_a_module_with_copies_asks_and_no_leaves_the_model_untouched
    share_module!;build_tool(tool_options('edge'))
    UI.pav_inputbox=['Puerta alacena'];UI.pav_messagebox=7
    menu!.choose('Renombrar pieza…')
    text,type=UI.pav_messages.last
    assert_equal 'Esta pieza está dentro de «Bajo mesada», que tiene 2 copias. Se va a renombrar en las 2. ¿Seguir?',text
    assert_equal 4,type,'MB_YESNO'
    assert_equal 'Puerta 1',@doors[0].name;assert_empty @model.operations
    assert_match(/Cancelado: no se renombró nada/,@events.last['message'])
    UI.pav_messagebox=6;menu!.choose('Renombrar pieza…')
    assert_equal 'Puerta alacena',@doors[0].name;assert_equal 1,@model.starts.length
  end
  def test_hide_inside_a_module_with_copies_asks_and_without_messagebox_it_refuses
    share_module!;build_tool(tool_options('edge'))
    menu!.choose('Ocultar esta pieza')
    assert_equal 'Esta pieza está dentro de «Bajo mesada», que tiene 2 copias. Se va a ocultar en las 2. ¿Seguir?',UI.pav_messages.last.first
    refute @doors[0].hidden?;assert_empty @model.operations
    UI.pav_no_messagebox=true;menu!.choose('Ocultar esta pieza')
    refute @doors[0].hidden?;assert_empty @model.operations
    assert_match(/no permite preguntar antes de cambiarlas todas/,@events.last['error'])
    UI.pav_no_messagebox=nil;UI.pav_messagebox=6;menu!.choose('Ocultar esta pieza')
    assert @doors[0].hidden?;assert_equal [[:start,'Ocultar pieza Planos Santo',true]],@model.starts
  end
  def test_a_module_alone_in_the_model_does_not_ask
    build_tool(tool_options('edge'))
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…');menu!(@doors[1]).choose('Ocultar esta pieza')
    assert_empty UI.pav_messages;assert_equal 'Puerta alacena',@doors[0].name;assert @doors[1].hidden?
  end
  # ---- HER-16: el mensaje dice que se separó de sus copias.
  def test_rename_says_the_piece_left_its_copies
    build_tool(tool_options('edge'))
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…')
    assert_equal 'Pieza renombrada y separada de sus 3 copias: Puerta alacena. Ctrl+Z deshace.',@events.last['message']
    build_fixture(doors:1);paint_sheet_on_board!;build_tool(tool_options('edge'))
    UI.pav_inputbox=['Puerta sola'];menu!.choose('Renombrar pieza…')
    assert_equal 'Pieza renombrada: Puerta sola. Ctrl+Z deshace.',@events.last['message']
  end
  def test_rename_shows_the_notes_of_the_plan
    build_tool(tool_options('edge'))
    @doors.each { |door| door.singleton_class.send(:remove_method,:make_unique) }
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…')
    assert_equal 'Pieza renombrada: Puerta alacena. SketchUp no permitió separar su definición, que comparten piezas con otros nombres. Ctrl+Z deshace.',@events.last['message']
  end

  # ---- HER-05/HER-06: los herrajes colocados no son piezas.
  def test_placed_hardware_is_not_highlighted_as_missing
    place_hardware!;build_tool(tool_options('sheet'))
    @tool.set_view_options('highlightMissing'=>true)
    assert_equal({'enabled'=>true,'withoutSheet'=>0,'evaluated'=>4,'truncated'=>false},@tool.status['missing'])
    assert_empty @tool.instance_variable_get(:@occurrences).paths(@hardware_item.definition,@tool.generation)
  end
  def test_hover_and_click_on_hardware_say_it_is_hardware_and_do_not_paint
    place_hardware!;build_tool(tool_options('sheet'))
    face=@hardware_item.definition.entities.first;stack!([[@hardware,@hardware_item,face],face])
    @tool.onMouseMove(0,400,300,@view)
    assert_equal({'ok'=>false,'reason'=>PlanosSanto::SmartPaintTool::HARDWARE},@tool.status['hover']['verdict'])
    assert_equal 'Esto es un herraje dibujado por Planos Santo, no una pieza.',@events.last['error']
    assert_equal 'blocked',@tool.cursor_name
    @tool.onLButtonDown(0,400,300,@view)
    assert_equal PlanosSanto::SmartPaintTool::HARDWARE,@events.last['error'];assert_empty @model.operations
    assert_nil face.material
  end
  def test_the_service_names_hardware_in_shop_words
    place_hardware!
    face=@hardware_item.definition.entities.first;face.define_singleton_method(:persistent_id) { 900 }
    error=assert_raises(PlanosSanto::ExportError) do
      @smart.apply_immediate(tool_options('sheet').merge('targets'=>[{'pieceId'=>'80/81','faceIds'=>['900']}]))
    end
    assert_equal PlanosSanto::SmartPaint::HARDWARE,error.message
    assert_equal PlanosSanto::SmartPaintTool::HARDWARE,PlanosSanto::SmartPaint::HARDWARE
    error=assert_raises(PlanosSanto::ExportError) do
      @smart.apply_immediate(tool_options('sheet').merge('targets'=>[{'pieceId'=>'1/999','faceIds'=>['900']}]))
    end
    assert_equal 'Elegí una pieza hoja válida.',error.message
  end
  # ---- HER-03: «Solo esta» dentro de un módulo con copias se avisa en el hover.
  def test_solo_esta_inside_a_module_with_copies_is_blocked_on_hover_with_what_to_do
    @board.entities.first(2).each { |face| face.material=nil;face.back_material=nil }
    share_module!;build_tool(tool_options('sheet'))
    hover_on(@doors[0])
    # 0.8.43 (HER-03): the way out is Ctrl+clic (the 4 doors share one board: 8 places).
    reason='Está dentro de «Bajo mesada» (2 copias): Ctrl+clic pinta las 8 iguales.'
    assert_equal({'ok'=>false,'reason'=>reason},@tool.status['hover']['verdict'])
    click_on(@doors[0]);assert_equal reason,@events.last['error'];assert_empty @model.operations
    # «Todas las iguales» paints every copy: nothing to refuse there.
    build_tool(tool_options('sheet','scope'=>'all','allowShared'=>true));hover_on(@doors[0])
    assert_equal true,@tool.status['hover']['verdict']['ok']
  end

  # ---- HER-10: las teclas 1–6 eligen solo entre los recientes y nunca instalan.
  def test_number_keys_never_reach_library_rows_nor_install
    installs=[];test=self
    nueva={'catalogId'=>'44444444-4444-4444-4444-444444444444','materialUuid'=>'','name'=>'Roble nuevo','state'=>'installable'}
    build_tool(tool_options('sheet'),swatches:lambda { |_mode| [nueva] },pick_material:lambda { |id,mode| installs << [id,mode];test.tool_options(mode) })
    assert_equal 3,@tool.instance_variable_get(:@strip_rows).length
    assert @tool.onKeyDown(51,1,0,@view)
    assert_empty installs;assert_empty @selected
    assert_equal binding_of(@sheet)['uuid'],@tool.status['options']['materialUuid']
    assert @tool.onKeyDown(50,1,0,@view);assert_equal [[OTHER['catalogId'],'sheet']],@selected;assert_empty installs
  end

  # ---- HER-17: la transparencia que puso el pincel se devuelve al terminar.
  def test_transparency_set_by_the_brush_is_restored_when_it_stops
    options={'ModelTransparency'=>false};@model.define_singleton_method(:rendering_options) { options }
    build_tool(tool_options('sheet'));hover_on(@doors[0])
    menu=PavMenu.new;@tool.getMenu(menu,0,400,300,@view);menu.choose('Transparencia (rayos X)')
    assert_equal true,options['ModelTransparency']
    @tool.stop(@view);assert_equal false,options['ModelTransparency']
    # Turned off again by hand before leaving: nothing to put back.
    build_tool(tool_options('sheet'));@tool.toggle_view_transparency;options['ModelTransparency']=false
    @tool.deactivate(@view);assert_equal false,options['ModelTransparency']
    # Toggled twice: nothing to restore.
    build_tool(tool_options('sheet'));@tool.toggle_view_transparency;@tool.toggle_view_transparency
    assert_equal false,options['ModelTransparency'];@tool.deactivate(@view);assert_equal false,options['ModelTransparency']
    # Palette brush: deactivate (another tool chosen) restores too.
    build_tool(tool_options('sheet'));@tool.toggle_view_transparency;assert_equal true,options['ModelTransparency']
    @tool.deactivate(@view);assert_equal false,options['ModelTransparency']
    assert_empty @model.operations
  end

  # ---- HER-18: el cuentagotas se cierra si las banderas del mouse ya no traen la tecla.
  def test_sampling_stops_when_the_mouse_flags_no_longer_carry_the_key
    build_tool(tool_options('sheet'))
    alt=PlanosSanto::SmartPaintTool::ALT_MASK
    @tool.onKeyDown(18,1,0,@view);assert @tool.status['sampling']
    stack!(entry(@doors[0]));@tool.onMouseMove(0,400,300,@view)
    assert @tool.status['sampling'],'sin haber visto la tecla en las banderas, no se adivina'
    @tool.onMouseMove(alt,401,300,@view);assert @tool.status['sampling']
    @tool.onMouseMove(0,402,300,@view);refute @tool.status['sampling']
    assert_nil @tool.status['hover']['sample'],'el hover vuelve a ser del pincel'
    # The internal re-hover (start_sampling) never closes it.
    @tool.onKeyDown(18,1,0,@view);assert @tool.status['sampling']
  end

  # ---- HER-07: el último mensaje queda 3 segundos en la barra de estado.
  def test_the_last_message_stays_three_seconds_in_the_status_bar
    now=100.0;build_tool(tool_options('sheet'),clock:lambda { now })
    UI.pav_inputbox=['Puerta alacena'];menu!.choose('Renombrar pieza…')
    assert_equal 'Pieza renombrada y separada de sus 3 copias: Puerta alacena. Ctrl+Z deshace.',Sketchup.pav_status_texts.last
    now+=1;stack!(entry(@doors[1]));@tool.onMouseMove(0,410,300,@view)
    assert_equal 'Pieza renombrada y separada de sus 3 copias: Puerta alacena. Ctrl+Z deshace.',Sketchup.pav_status_texts.last
    now+=2.5;@tool.onMouseMove(0,420,300,@view);stack!(entry(@doors[2]));@tool.onMouseMove(0,430,300,@view)
    assert_match(/\APintar pieza · Melamina Blanca · /,Sketchup.pav_status_texts.last)
  end
end

# 0.8.43 «Pincel en vista» (HER-01/02/03/08/09/13/14/15), con dobles de la API.
class PavPincelEnVista0843Test < Minitest::Test
  include PavFixture
  ROBLE=SHEET.merge('id'=>'55555555-5555-5555-5555-555555555555','name'=>'Roble Santana','sku'=>'ROB-18','thicknessesMm'=>[18])
  CTRL=PlanosSanto::SmartPaintTool::CTRL_MASK
  def setup
    fixture!
    @fichas={SHEET['id']=>SHEET.merge('sku'=>'MEL-18','thicknessesMm'=>[19]),EDGE['id']=>EDGE.merge('sku'=>'CB-22','thicknessMm'=>0.45,'thicknessesMm'=>[0.45,2]),ROBLE['id']=>ROBLE}
    Sketchup.pav_status_texts=[]
  end
  # Roble is in the model and in the library (the catalog the service reads); every apply is recorded.
  def fixture!(doors:4)
    build_fixture(doors:doors);@applies=[];applies=@applies;real=@smart.method(:apply_immediate)
    @roble=material(993,ROBLE,Sketchup::Color.new(168,118,72));@model.materials=[@sheet,@edge,@roble]
    data={'schema'=>1,'revision'=>1,'items'=>[SHEET,EDGE,ROBLE]};@catalog.define_singleton_method(:read) { data }
    @smart.define_singleton_method(:apply_immediate) { |data| applies << data;real.call(data) }
  end
  def roble_options(**patch);tool_options('sheet','catalogId'=>ROBLE['id'],'materialUuid'=>binding_of(@roble)['uuid'],**patch);end
  def brush(options,**extra);fichas=@fichas;build_tool(options,fichas:lambda { fichas },**extra);end
  def lines;@tool.tooltip_lines(false).map(&:first);end
  def hover;@tool.status['hover'];end
  def status_bar;Sketchup.pav_status_texts.last;end
  def ctrl_click_on(door,face_index=0);stack!(entry(door,face_index));@tool.onLButtonDown(CTRL,400,300,@view);end
  # A second «Bajo mesada» sharing the definition of the first: what is inside is the same entities.
  def share_module!
    @copy=Sketchup::Group.new(2,'Bajo mesada copia',@root.definition,Geom::Transformation.translation(0,500,0))
    @model.entities << @copy
  end
  def board_faces;@board.entities.first(2);end
  def with_platform(platform)
    Sketchup.singleton_class.send(:define_method,:platform) { platform }
    yield
  ensure
    Sketchup.singleton_class.send(:remove_method,:platform)
  end

  # ---- HER-02: Ctrl+clic = «Todas las iguales», con el consentimiento en el mismo gesto.
  def test_ctrl_click_paints_every_copy_in_one_operation_through_the_palette_request
    brush(roble_options);undo=@model.undo_states.length
    ctrl_click_on(@doors[0])
    assert(board_faces.all? { |face| face.material.equal?(@roble) && face.back_material.equal?(@roble) })
    assert(@doors.all? { |door| door.definition.equal?(@board) },'pinta la definición: ninguna copia se separa')
    assert_equal 1,@model.starts.length;assert_equal undo+1,@model.undo_states.length,'un solo Ctrl+Z'
    assert_equal 1,@applies.length;assert_equal 'all',@applies.last['scope'];assert_equal true,@applies.last['allowShared']
    assert_equal 'Pintadas las 4 iguales. Ctrl+Z las deshace juntas.',@events.last['message'];assert @events.last['changed']
  end
  def test_the_consent_is_never_stored_nor_remembered_and_a_plain_click_paints_only_this_one
    brush(roble_options);ctrl_click_on(@doors[0])
    options=@tool.status['options'];assert_equal 'unique',options['scope']
    assert_equal false,@tool.instance_variable_get(:@options)['allowShared'];assert_empty @remembered
    @tool.onKeyDown(17,1,0,@view) # held, but the click flags do not carry it: only this one
    stack!(entry(@doors[1]));@tool.onLButtonDown(0,400,300,@view)
    assert_equal 'unique',@applies.last['scope'];assert_equal false,@applies.last['allowShared']
    # The palette path, for comparison: same keys, same values.
    assert_equal tool_options('sheet','catalogId'=>ROBLE['id'],'materialUuid'=>binding_of(@roble)['uuid'],'scope'=>'all','allowShared'=>true).slice('scope','allowShared'),@applies.first.slice('scope','allowShared')
  end
  def test_holding_ctrl_previews_all_the_copies_in_hover_tooltip_highlight_and_status_bar
    brush(roble_options);hover_on(@doors[0])
    assert_equal 'unique',hover['scope'];assert_empty @tool.instance_variable_get(:@copy_triangles)
    assert_equal false,@tool.onKeyDown(17,1,0,@view),'Ctrl sigue siendo de SketchUp'
    assert_equal 'all',hover['scope'];assert_equal 'Clic para pintar las 4 iguales. Escape termina.',@events.last['message']
    assert_equal 'Puerta 1 · Pintar pieza · Todas las iguales (4)',lines.first
    refute(lines.any? { |line| line.start_with?('Se separa') })
    assert_equal 'Pintar pieza · Roble Santana · Todas las iguales (4) — Clic pinta las 4 iguales · Soltá Ctrl para pintar solo esta',status_bar
    @view.draws.clear;@tool.draw(@view)
    copies=@view.draws.select { |mode,_,color| mode==1 && !color.is_a?(String) && color.to_a==PlanosSanto::SmartPaintTool::ORANGE+[170] }
    assert_equal 1,copies.length;assert_equal 3*2*4*2,copies.first[1],'el contorno de las 3 copias'
    refute_empty @tool.instance_variable_get(:@copy_triangles)
    @tool.onKeyUp(17,1,0,@view)
    assert_equal 'unique',hover['scope'];assert_equal 'Se separa de sus 3 copias · Ctrl+clic pinta las 4',lines[3]
    assert_empty @model.operations,'sostener la tecla nunca escribe'
  end
  def test_the_mouse_flags_carry_ctrl_and_a_lost_key_up_never_sticks
    brush(roble_options)
    stack!(entry(@doors[0]));@tool.onMouseMove(CTRL,400,300,@view);assert_equal 'all',hover['scope']
    @tool.onMouseMove(0,401,300,@view);assert_equal 'unique',hover['scope'],'las banderas sin Ctrl: se soltó'
  end
  def test_on_mac_the_option_gesture_yields_to_the_alt_eyedropper_and_is_not_advertised
    with_platform(:platform_osx) do
      brush(roble_options);hover_on(@doors[0])
      refute_match(/clic todas las iguales/,status_bar);refute_match(/clic pinta/,lines[3].to_s)
      ctrl_click_on(@doors[0]);assert_equal 'unique',@applies.last['scope']
      brush(roble_options,eyedropper_key:'shift');hover_on(@doors[1])
      assert_match(/Opción\+clic todas las iguales/,status_bar)
    end
  end

  # ---- HER-03: dentro de un módulo copiado, Ctrl+clic pinta la definición compartida.
  def test_inside_a_copied_module_plain_click_is_refused_and_ctrl_click_paints_both
    fixture!(doors:1);share_module!
    brush(roble_options);hover_on(@doors[0])
    reason='Está dentro de «Bajo mesada» (2 copias): Ctrl+clic pinta las 2.'
    assert_equal({'ok'=>false,'reason'=>reason},hover['verdict']);assert_equal 'blocked',@tool.cursor_name
    click_on(@doors[0]);assert_equal reason,@events.last['error'];assert_empty @model.operations;assert_empty @applies
    @tool.onKeyDown(17,1,0,@view);assert_equal true,hover['verdict']['ok'];assert_equal 'Puerta 1 · Pintar pieza · Todas las iguales (2)',lines.first
    @tool.onKeyUp(17,1,0,@view);ctrl_click_on(@doors[0])
    assert(board_faces.all? { |face| face.material.equal?(@roble) });assert_equal 1,@model.starts.length
    assert_equal 'Pintadas las 2 iguales. Ctrl+Z las deshace juntas.',@events.last['message']
  end

  # ---- HER-01/HER-14: aviso de separación y «(de N)» solo con copias.
  def test_a_piece_without_copies_says_solo_esta_without_count_nor_note
    fixture!(doors:1);brush(roble_options);hover_on(@doors[0])
    assert_equal 'Puerta 1 · Pintar pieza · Solo esta',lines.first
    refute(lines.any? { |line| line.start_with?('Se separa') })
    fixture!(doors:2);brush(roble_options);hover_on(@doors[0])
    assert_equal 'Se separa de su otra copia · Ctrl+clic pinta las 2',lines[3]
    assert_equal [150,84,0],@tool.tooltip_lines(false)[3][1],'ámbar'
    assert_equal [134,222,146],@tool.tip_accent(@tool.tooltip_lines(true)),'la franja sigue verde: el clic pinta'
  end
  def test_the_sku_shows_only_when_two_fichas_share_the_name
    paint_sheet_on_board!;brush(roble_options);hover_on(@doors[0])
    assert_equal 'Placa: Melamina Blanca · 19 mm',lines[1];assert_equal '→ Roble Santana · 18 mm',lines[2]
    @fichas['66666666-6666-6666-6666-666666666666']=ROBLE.merge('id'=>'66666666-6666-6666-6666-666666666666','sku'=>'ROB-18B')
    brush(roble_options);hover_on(@doors[0]);assert_equal '→ Roble Santana · 18 mm · ROB-18',lines[2]
    assert_equal 'Placa: Melamina Blanca · 19 mm',lines[1]
  end

  # ---- HER-13: aviso de espesor, sin bloquear, solo al pintar placas.
  # 0.8.49: la ficha guarda una lista de espesores; se compara con todos.
  def test_thickness_warning_uses_the_list_of_the_library_and_never_appears_in_a_matching_or_unknown_sheet
    warning=lambda do |list,single=nil|
      @fichas[ROBLE['id']]=ROBLE.merge('thicknessesMm'=>list,'thicknessMm'=>single)
      brush(roble_options);hover_on(@doors[0]);assert_equal true,hover['verdict']['ok']
      lines.find { |line| line.start_with?('La pieza mide') }
    end
    assert_equal 'La pieza mide 19,05 mm, la placa viene de 3, 5, 12, 15, 18 y 25 mm',warning.call([3,5,12,15,18,25])
    assert_equal [3.0,5.0,12.0,15.0,18.0,25.0],hover['thickness']['sheetsMm']
    assert_equal 'La pieza mide 19,05 mm, la placa viene de 15 y 18 mm',warning.call([18,15])
    assert_equal 'La pieza mide 19,05 mm y la placa no viene en ese espesor',warning.call([3,5,6,9,12,15,18])
    click_on(@doors[0]);assert_nil @events.last['error'];assert @events.last['changed'],'nunca bloquea'
    fixture!
    # Uno de la lista alcanza, con la tolerancia de 0,5 mm; una ficha vieja con un solo espesor también compara.
    assert_nil warning.call([3,18,19]);assert_nil warning.call([18.55]);assert_nil warning.call([18],19)
    assert_equal 'La pieza mide 19,05 mm, la placa es de 18 mm',warning.call([],18)
    # Sin espesores (o dañados) no hay con qué comparar.
    assert_nil warning.call([]);assert_nil warning.call(nil);assert_nil warning.call(['x',0,nil]);refute hover.key?('thickness')
  end
  def test_the_fichas_of_these_tests_have_the_shape_the_library_saves
    [SHEET,EDGE,ROBLE,*@fichas.values].each do |row|
      saved=PlanosSanto::CatalogStore.normalize_row(row)
      assert_equal saved.slice('thicknessMm','thicknessesMm','widthMm','widthsMm'),row.slice('thicknessMm','thicknessesMm','widthMm','widthsMm'),row['name']
    end
  end
  def test_thickness_warning_compares_the_piece_with_the_sheet_and_is_cached_with_the_verdict
    brush(roble_options);hover_on(@doors[0])
    assert_equal 'La pieza mide 19,05 mm, la placa es de 18 mm',lines.last
    assert_equal({'pieceMm'=>19.05,'sheetsMm'=>[18.0]},hover['thickness']);assert_equal true,hover['verdict']['ok']
    hover_on(@doors[1]);assert_equal 1,@tool.verdicts.calls,'misma definición: el veredicto (y el espesor) ya está'
    brush(tool_options('sheet'));hover_on(@doors[0]) # Melamina 19 mm: 0,05 mm of difference
    refute hover.key?('thickness');refute(lines.any? { |line| line.start_with?('La pieza mide') })
    paint_sheet_on_board!;brush(tool_options('edge','edgeCount'=>1));hover_on(@doors[0],2)
    refute hover.key?('thickness'),'los cantos no comparan espesor'
    @doors[3].transformation=Geom::Transformation.translation(120,0,0)*Geom::Transformation.scale(1,1,0.8)
    brush(tool_options('sheet'));hover_on(@doors[3])
    assert_equal 'La pieza mide 15,24 mm, la placa es de 19 mm',lines.last
    assert_equal true,hover['verdict']['ok'],'no bloquea'
    brush(roble_options);click_on(@doors[3]);assert_nil @events.last['error'];assert @events.last['changed'],'el clic pinta igual'
  end

  # ---- HER-08: «Quitar canto» dice qué hace.
  def remove_options(**patch);tool_options('remove_edge','edgeCount'=>1,'catalogId'=>nil,'materialUuid'=>nil,**patch);end
  def test_remove_edge_over_a_side_without_band_is_neutral_and_the_click_writes_nothing
    fixture!(doors:1);paint_sheet_on_board!;brush(remove_options);hover_on(@doors[0],2)
    assert_equal({'ok'=>false,'reason'=>'Este borde no tiene canto.','neutral'=>true},hover['verdict'])
    assert_equal 'blocked',@tool.cursor_name;assert_nil @events.last['error']
    row=@tool.tooltip_lines(false).last;assert_equal 'Este borde no tiene canto.',row[0];assert_equal [30,30,30],row[1]
    refute(lines.any? { |line| line.include?('Restaura') || line.include?('Vuelve') })
    assert_nil @tool.tip_accent(@tool.tooltip_lines(true)),'ni rojo ni verde'
    @view.draws.clear;@tool.draw(@view)
    assert(@view.draws.none? { |mode,_,color| mode==1 && !color.is_a?(String) && color.to_a.first(3)==[220,30,30] },'neutro, no rojo')
    click_on(@doors[0],2)
    assert_equal 'No había canto para quitar.',@events.last['message'];assert_nil @events.last['error']
    assert_empty @model.operations;assert_empty @applies
  end
  def test_remove_edge_with_a_band_names_the_sheet_it_goes_back_to
    fixture!(doors:1);paint_sheet_on_board!;@board.entities[2].material=@edge;brush(remove_options);hover_on(@doors[0],2)
    assert_equal true,hover['verdict']['ok'];assert_equal({'name'=>'Melamina Blanca'},hover['restore'])
    assert_equal '→ Vuelve a Melamina Blanca · 19 mm',lines[2]
    assert_equal 'Clic para quitar este canto. Escape termina.',@events.last['message']
    click_on(@doors[0],2)
    assert @board.entities[2].material.equal?(@sheet);assert_equal 'Canto quitado: la pieza vuelve a su placa. Hacé clic en otro; Ctrl+Z deshace.',@events.last['message']
    # With an explicit sheet (palette), that one.
    @board.entities[2].material=@edge;brush(remove_options('catalogId'=>ROBLE['id'],'materialUuid'=>binding_of(@roble)['uuid']));hover_on(@doors[0],2)
    assert_equal '→ Vuelve a Roble Santana · 18 mm',lines[2]
  end
  def test_remove_edge_with_two_sheets_on_the_piece_says_it_is_ambiguous_before_the_click
    fixture!(doors:1);paint_sheet_on_board!;@board.entities[1].material=@roble;@board.entities[2].material=@edge
    brush(remove_options);hover_on(@doors[0],2)
    assert_equal false,hover['verdict']['ok'];assert_match(/\APlaca ambigua: esta pieza muestra 2 placas distintas/,hover['verdict']['reason'])
    click_on(@doors[0],2);assert_match(/Placa ambigua/,@events.last['error']);assert_empty @model.operations
    assert @board.entities[2].material.equal?(@edge)
  end

  # 0.8.53: el dorso de una cara no se ve, y dos materiales de la misma ficha son la misma placa.
  def test_remove_edge_ignores_the_back_and_counts_two_materials_of_one_ficha_once
    fixture!(doors:1);paint_sheet_on_board!;twin=material(995,SHEET,Sketchup::Color.new(1,2,3))
    @board.entities[1].back_material=@roble;@board.entities[0].material=twin;@board.entities[2].material=@edge
    brush(remove_options);hover_on(@doors[0],2)
    assert_equal true,hover['verdict']['ok'];click_on(@doors[0],2)
    refute @board.entities[2].material.equal?(@edge)
  end
  # 0.8.53: un listón más angosto que su placa, con canto en sus dos caras más anchas: el canto de la punta vuelve a la placa.
  def test_a_strip_banded_on_its_wide_sides_still_knows_its_board
    fixture!(doors:1);native=@smart.native;node={'_entity'=>@doors[0],'_parents'=>[@root],'id'=>'1/11'}
    sizes=native.physical_sizes(node,native.geometry(node)['localBounds'])
    @board.entities.each { |face| face.material=face.back_material=face.normal.to_a[2].abs>0.9 || face.normal.to_a[0].abs>0.9 ? @edge : @sheet }
    [[18.0,[@sheet]],[60.0,[]]].each do |wide,found|
      @doors[0].transformation=Geom::Transformation.scale(*[700.0,wide,10.0].zip(sizes).map { |to,from| to/from })
      assert_equal found,native.boards(node,nil),"Ancho #{wide}"
    end
  end
  # 0.8.53: la ficha del canto o de la placa no está en esta computadora: el clic hace lo que dice el globo.
  def test_remove_edge_without_the_fichas_in_this_library_does_what_the_tooltip_says
    [[SHEET],[EDGE],[]].each do |items|
      fixture!(doors:1);paint_sheet_on_board!;@board.entities[2].material=@edge
      data={'schema'=>1,'revision'=>1,'items'=>items};@catalog.define_singleton_method(:read) { data }
      brush(remove_options);hover_on(@doors[0],2);assert_equal true,hover['verdict']['ok']
      click_on(@doors[0],2)
      assert_nil @events.last['error'];assert @board.entities[2].material.equal?(@sheet);assert_equal 1,@model.starts.length
    end
  end

  # ---- 0.8.53: «Pintar pieza» lleva también los lados que tenían la placa de las caras grandes.
  SIDES_TOO='Cambia las caras grandes y los lados del mismo material'
  def painted_with(definition,material);definition.entities.each_index.select { |i| definition.entities[i].material.equal?(material) };end
  def whole_piece!(doors:1)
    fixture!(doors:doors);@board.entities.each { |face| face.material=@sheet;face.back_material=@sheet }
  end
  def test_repainting_a_whole_piece_moves_its_sides_in_one_undo_and_keeps_bands_and_other_paint
    whole_piece!;loose=PavMaterial.new(994,'Azul',Sketchup::Color.new(0,0,250),1,nil);@model.materials << loose
    @board.entities[2].material=@edge;@board.entities[3].material=loose
    brush(roble_options);hover_on(@doors[0])
    assert_includes lines,SIDES_TOO;assert_equal 2,hover['sides'];assert_equal 4,hover['expandedFaceIds'].length
    click_on(@doors[0]);assert_nil @events.last['error']
    assert_equal [0,1,4,5],painted_with(@board,@roble);assert_equal @edge,@board.entities[2].material;assert_equal loose,@board.entities[3].material
    assert(@board.entities.values_at(4,5).all? { |face| face.back_material.equal?(@roble) })
    assert_equal 1,@model.starts.length
    @model.undo;assert_equal [0,1,4,5],painted_with(@board,@sheet)
  end
  def test_repainting_moves_sides_of_the_same_ficha_and_sides_that_inherited_the_board
    whole_piece!;twin=material(995,SHEET,Sketchup::Color.new(1,2,3));@board.entities[2].material=twin
    brush(roble_options);click_on(@doors[0]);assert_equal [0,1,2,3,4,5],painted_with(@board,@roble)
    fixture!(doors:1);@root.material=@sheet # nada propio: todo hereda del grupo
    brush(roble_options);hover_on(@doors[0]);assert_equal 4,hover['sides']
    click_on(@doors[0]);assert_equal [0,1,2,3,4,5],painted_with(@board,@roble);assert_equal @sheet,@root.material
  end
  def test_sides_without_paint_or_board_to_inherit_stay_bare_and_the_tooltip_does_not_promise_them
    fixture!(doors:1);paint_sheet_on_board!;brush(roble_options);hover_on(@doors[0])
    refute_includes lines,SIDES_TOO;refute hover.key?('sides')
    click_on(@doors[0]);assert_equal [0,1],painted_with(@board,@roble)
    assert(@board.entities.drop(2).all? { |face| face.material.nil? && face.back_material.nil? })
  end
  def test_only_this_one_leaves_the_copies_and_all_of_them_moves_every_side
    whole_piece!(doors:4);brush(roble_options);click_on(@doors[0])
    assert_equal [0,1,2,3,4,5],painted_with(@doors[0].definition,@roble);assert_equal [0,1,2,3,4,5],painted_with(@doors[1].definition,@sheet)
    assert_equal 1,@model.starts.length
    ctrl_click_on(@doors[1]);assert_equal [0,1,2,3,4,5],painted_with(@doors[2].definition,@roble);assert_equal 2,@model.starts.length
  end
  # «Todas»: los lados que en una copia heredan otra cosa no se tocan; en «Solo esta» cuenta la pieza señalada.
  def test_a_side_that_inherits_something_else_in_another_copy_is_not_moved_for_all
    fixture!(doors:2);paint_sheet_on_board!;@doors[0].material=@sheet;@doors[1].material=@roble
    brush(tool_options('sheet','scope'=>'all','allowShared'=>true,'catalogId'=>ROBLE['id'],'materialUuid'=>binding_of(@roble)['uuid']))
    hover_on(@doors[0]);refute hover.key?('sides');click_on(@doors[0])
    assert_equal [0,1],painted_with(@board,@roble)
  end

  # ---- 0.8.50 (H8): un borde pintado con algo que no es un canto lo dice. 0.8.51: se dice una vez, y el borde
  # señalado (uno solo, sin «Todas») se puede volver a su placa con un único Deshacer.
  REASON_LOOSE='Pintado con «Blanco pintado a mano», que no es un canto.'
  def loose_border!(type=nil,doors:1)
    fixture!(doors:doors);paint_sheet_on_board!
    loose=PavMaterial.new(994,'Blanco pintado a mano',Sketchup::Color.new(250,250,250),1,nil)
    loose.define_singleton_method(:get_attribute) { |dict,key,default=nil| dict=='ladb_opencutlist' && key=='type' ? type : super(dict,key,default) } if type
    @model.materials=[@sheet,@edge,@roble,loose];@board.entities[2].material=loose
    loose
  end
  def test_remove_edge_takes_one_loose_paint_back_to_its_sheet_in_one_undo
    loose=loose_border!;@board.entities[3].material=loose
    brush(remove_options);hover_on(@doors[0],2)
    assert_equal({'ok'=>true,'reason'=>nil},hover['verdict'])
    assert_equal [REASON_LOOSE,'→ Vuelve a Melamina Blanca · 19 mm'],lines.drop(1)
    click_on(@doors[0],2)
    assert_equal 'Borde sin esa pintura: vuelve a su placa. Ctrl+Z deshace.',@events.last['message'];assert_nil @events.last['error']
    assert @board.entities[2].material.equal?(@sheet);assert @board.entities[3].material.equal?(loose),'solo el borde señalado'
    assert_equal 1,@model.starts.length
  end
  def test_remove_edge_leaves_the_loose_paint_when_it_is_not_one_plain_border
    # Con más de un canto por clic, con Ctrl («Todas»), si OpenCutList le puso tipo o si no hay placa a la que volver.
    keep=lambda do |loose,ctrl=false|
      ctrl ? ctrl_click_on(@doors[0],2) : click_on(@doors[0],2)
      assert_equal REASON_LOOSE,@events.last['message'];assert_empty @model.operations;assert @board.entities[2].material.equal?(loose)
    end
    loose=loose_border!;brush(remove_options('edgeCount'=>2));hover_on(@doors[0],2)
    assert_equal({'ok'=>false,'reason'=>REASON_LOOSE,'neutral'=>true},hover['verdict']);assert_equal [REASON_LOOSE],lines.drop(1);keep.call(loose)
    loose=loose_border!(doors:2);brush(remove_options);keep.call(loose,true)
    loose=loose_border!(2);brush(remove_options);keep.call(loose)
    loose=loose_border!;@board.entities.first(2).each { |face| face.material=face.back_material=nil };brush(remove_options);keep.call(loose)
  end
  def test_the_service_never_removes_loose_paint_without_the_explicit_request
    loose=loose_border!;brush(remove_options);hover_on(@doors[0],2)
    data=@tool.service_options([@tool.target_data(@tool.instance_variable_get(:@target))])
    assert_equal true,data['removeFinish']
    service=@tool.instance_variable_get(:@service)
    service.apply_immediate(data.reject { |key,_| key=='removeFinish' });assert_empty @model.operations
    service.apply_immediate(data.merge('scope'=>'all','allowShared'=>true));assert_empty @model.operations
    assert @board.entities[2].material.equal?(loose)
  end
  def test_remove_edge_over_a_material_without_ficha_names_it_instead_of_saying_there_is_nothing
    fixture!(doors:1);paint_sheet_on_board!
    loose=PavMaterial.new(994,'Blanco pintado a mano',Sketchup::Color.new(250,250,250),1,nil)
    @model.materials=[@sheet,@edge,@roble,loose];@board.entities[2].material=loose
    brush(remove_options('edgeCount'=>4));hover_on(@doors[0],2)
    reason='Pintado con «Blanco pintado a mano», que no es un canto.'
    assert_equal({'ok'=>false,'reason'=>reason,'neutral'=>true},hover['verdict'])
    assert_equal [reason],lines.drop(1)
    click_on(@doors[0],2)
    assert_equal reason,@events.last['message'];assert_nil @events.last['error']
    assert_empty @model.operations;assert_empty @applies;assert @board.entities[2].material.equal?(loose)
    # Pintar un canto encima sigue siendo la salida, y ahí también es «Borde».
    brush(tool_options('edge','edgeCount'=>1));hover_on(@doors[0],2)
    assert_equal 'Borde: Blanco pintado a mano · sin ficha',lines[1];assert_equal true,hover['verdict']['ok']
  end
  def test_remove_edge_keeps_the_plain_message_when_the_side_shows_its_own_sheet
    fixture!(doors:1);paint_sheet_on_board!;@board.entities[2].material=@sheet;brush(remove_options);hover_on(@doors[0],2)
    assert_equal 'Este borde no tiene canto.',hover['verdict']['reason'];assert_equal 'Canto: Sin canto',lines[1]
  end

  # ---- 0.8.50 (H9): Quitar canto no dice «pinta», y el canto sobre la cara grande se explica corto.
  def test_remove_edge_never_says_it_paints
    fixture!(doors:2);paint_sheet_on_board!;@board.entities[2].material=@edge;brush(remove_options);hover_on(@doors[0],2)
    assert_equal 'Se separa de su otra copia · Ctrl+clic lo quita en las 2',lines[3]
    @tool.onKeyDown(17,1,0,@view)
    assert_equal 'Clic para quitar el canto en las 2 iguales. Escape termina.',@events.last['message']
    assert_match(/— Clic quita el canto en las 2 iguales · Soltá Ctrl para quitarlo solo en esta/,status_bar)
    fixture!(doors:1);share_module!;paint_sheet_on_board!;@board.entities[2].material=@edge;brush(remove_options);hover_on(@doors[0],2)
    assert_equal 'Está dentro de «Bajo mesada» (2 copias): Ctrl+clic lo quita en las 2.',hover['verdict']['reason']
  end
  def test_an_edge_over_the_broad_face_says_to_point_at_the_border
    fixture!(doors:1);paint_sheet_on_board!;brush(tool_options('edge','edgeCount'=>1));hover_on(@doors[0],0)
    assert_equal 'Apuntá al borde, no a la cara.',hover['verdict']['reason']
    click_on(@doors[0],0);assert_equal 'Apuntá al borde, no a la cara.',@events.last['error'];assert_empty @model.operations
  end

  # ---- HER-09: barra de estado con los atajos del modo.
  def test_the_status_bar_lists_the_shortcuts_of_the_active_mode
    brush(roble_options);hover_on(@doors[0])
    assert_equal 'Pintar pieza · Roble Santana · Solo esta (de 4) — Clic pinta · Ctrl+clic todas las iguales · Alt toma material · ↑↓ pieza de atrás · ←→ material · Clic derecho: más',status_bar
    paint_sheet_on_board!;brush(tool_options('edge','edgeCount'=>2));hover_on(@doors[0],2)
    assert_equal 'Pintar canto · 2 cantos · Canto Blanco · Solo esta (de 4) — Clic pinta el canto · Ctrl+clic todas las iguales · Ctrl+Tab cantos por clic · Alt toma material · ↑↓ pieza de atrás · ←→ material · Clic derecho: más',status_bar
    @tool.onKeyDown(18,1,0,@view)
    assert_equal 'Cuentagotas — Clic toma el material de la cara; no pinta · Soltá Alt para volver a pintar',status_bar
    fixture!(doors:1);brush(remove_options);hover_on(@doors[0],2)
    assert_equal 'Quitar canto · 1 canto — Clic quita el canto · Ctrl+clic en todas las iguales · Ctrl+Tab cantos por clic · Alt toma material · ↑↓ pieza de atrás · Clic derecho: más',status_bar
    brush(tool_options('sheet','catalogId'=>nil,'materialUuid'=>nil),swatches:lambda { |_mode| [] })
    assert_match(/\APintar pieza · Falta material — Elegí un material en la tira o en la bandeja Materiales, o «Sin material» para despintar · Alt toma material/,status_bar)
  end

  # ---- HER-15: el cuentagotas solo enmarca la cara, en su propio color.
  def test_the_eyedropper_draws_only_an_outline_in_its_accent
    paint_sheet_on_board!;brush(roble_options);@tool.onKeyDown(18,1,0,@view);hover_on(@doors[0])
    @view.draws.clear;@tool.draw(@view)
    assert(@view.draws.none? { |mode,| mode==4 },'sin relleno con el material del pincel')
    accent=@view.draws.select { |mode,_,color| mode==1 && !color.is_a?(String) && color.to_a.first(3)==PlanosSanto::SmartPaintTool::SAMPLE_ACCENT }
    assert_equal 1,accent.length;assert_equal 4*2,accent.first[1],'el borde de la cara apuntada'
    @tool.onKeyUp(18,1,0,@view);hover_on(@doors[0]);@view.draws.clear;@tool.draw(@view)
    assert(@view.draws.any? { |mode,| mode==4 },'el pincel vuelve a previsualizar')
  end
end

# 0.8.54: desde SketchUp 2025 la vista mide, dibuja y recibe el mouse en píxeles lógicos (View#vpwidth, Tool#onMouseMove);
# device_width y device_height dan los físicos.
class PavLogicalView < PavView
  PHYSICAL=[1900,860].freeze
  def self.scale;UI.scale_factor;end
  def device_width;PHYSICAL[0];end
  def device_height;PHYSICAL[1];end
  def vpwidth;device_width/self.class.scale;end
  def vpheight;device_height/self.class.scale;end
end
class PavPhysicalView < PavView
  def vpwidth;PavLogicalView::PHYSICAL[0];end
  def vpheight;PavLogicalView::PHYSICAL[1];end
end
class PavLogicalViewTest < Minitest::Test
  include PavFixture
  def setup;build_fixture;paint_sheet_on_board!;end
  def teardown;Sketchup.pav_version=nil;end
  def with_scale(value)
    UI.singleton_class.send(:alias_method,:pav_logical_scale_was,:scale_factor)
    UI.define_singleton_method(:scale_factor) { |*_view| value }
    yield
  ensure
    UI.singleton_class.send(:alias_method,:scale_factor,:pav_logical_scale_was)
  end
  def covered(version,view)
    Sketchup.pav_version=version
    build_tool(tool_options('edge'),view:view,swatches:lambda { |_mode| [] },pick_material:lambda { |_id,_mode| nil })
    layout=@tool.ui_layout(@view);bands=layout[:bands]
    [(bands[:top_bottom]+bands[:strip][3]-bands[:strip][1]).to_f/@view.vpheight,layout]
  end
  def test_the_bars_cover_the_same_part_of_the_view_in_2024_and_since_2025
    [1.0,1.25,1.5,2.0].each do |scale|
      with_scale(scale) do
        before,=covered('24.0.594',PavPhysicalView)
        %w[25.0.571 26.2.10].each do |version|
          now,layout=covered(version,PavLogicalView)
          assert_in_delta before,now,0.004,"#{version} al #{(scale*100).round} %"
          assert_equal 40,layout[:bands][:top][3],'40 px lógicos'
        end
      end
    end
  end
  def test_clicks_in_logical_pixels_hit_what_is_drawn_and_the_palette_strip_keeps_its_size
    with_scale(1.5) do
      _,layout=covered('26.1.189',PavLogicalView)
      left,top,right,bottom=layout[:items].find { |kind,key,| kind==:count && key=='count2' }[2]
      @tool.onLButtonDown(0,(left+right)/2.0,(top+bottom)/2.0,@view)
      assert_equal 2,@tool.status['options']['edgeCount'];assert_empty @model.operations
      build_tool(tool_options('sheet'),view:PavLogicalView);hover_on(@doors[0],x:400.5,y:299.25);@tool.draw(@view)
      square=@view.draws2d.find { |mode,| mode==7 }[1]
      assert_equal 28,square[1][0]-square[0][0]
      points=@view.texts.map { |point,| point.first(2) }.flatten
      assert points.all? { |value| (value-value.round).abs<1e-9 },'textos en píxeles enteros'
    end
  end
end

# 0.8.54: con un grupo abierto SketchUp informa lo de adentro en coordenadas del mundo (OpenGroupDouble).
class PavOpenGroupTest < Minitest::Test
  include PavFixture
  PLACED=Geom::Transformation.translation(100,20,5)*Geom::Transformation.rotation_z(Math::PI/6)
  def setup
    build_fixture;@root.transformation=PLACED
    @doors[1].transformation=Geom::Transformation.translation(60,7,3)*Geom::Transformation.rotation_z(Math::PI/3)
  end
  def triangles;@tool.instance_variable_get(:@triangles).map(&:to_a);end
  def assert_same_points(expected,actual,message=nil)
    assert_equal expected.length,actual.length,message
    expected.flatten.zip(actual.flatten).each { |a,b| assert_in_delta a,b,1e-6,message }
  end
  def hover_open(door);face=faces_of(door)[0];@picker.entries=[[[door,face],face]];@tool.onMouseMove(0,400,300,@view);end

  def test_the_highlight_stays_on_the_piece_with_its_group_open_and_the_click_paints_it_in_one_undo
    build_tool(tool_options('sheet'));hover_on(@doors[1]);closed=triangles;refute_empty closed
    normal=@tool.instance_variable_get(:@normal_line)
    OpenGroupDouble.open(@model,[@root])
    build_tool(tool_options('sheet'));hover_open(@doors[1])
    assert_same_points closed,triangles,'el resaltado no se mueve al abrir el grupo'
    assert_equal normal,@tool.instance_variable_get(:@normal_line)
    undo=@model.undo_states.length;@tool.onLButtonDown(0,400,300,@view)
    assert_nil @events.last['error'];assert_equal undo+1,@model.undo_states.length
    assert_equal 2,faces_of(@doors[1]).count { |face| face.material.equal?(@sheet) }
  end
  def test_every_copy_is_highlighted_in_place_with_one_module_open
    twin=Sketchup::Group.new(2,'Copia',@root.definition,Geom::Transformation.translation(0,300,0));@model.entities << twin
    build_tool(tool_options('sheet','scope'=>'all','allowShared'=>true));hover_on(@doors[1]);closed=@tool.instance_variable_get(:@copy_triangles).map(&:to_a)
    refute_empty closed
    OpenGroupDouble.open(@model,[@root])
    build_tool(tool_options('sheet','scope'=>'all','allowShared'=>true));hover_open(@doors[1])
    assert_same_points closed,@tool.instance_variable_get(:@copy_triangles).map(&:to_a)
  end
  def test_the_missing_overlay_stays_in_place_too
    build_tool(tool_options('sheet'));@tool.set_view_options('highlightMissing'=>true);closed=@tool.ensure_missing![:triangles].map(&:to_a)
    refute_empty closed;OpenGroupDouble.open(@model,[@root])
    build_tool(tool_options('sheet'));@tool.set_view_options('highlightMissing'=>true)
    assert_same_points closed,@tool.ensure_missing![:triangles].map(&:to_a)
    # Con el mismo pincel, cerrar el grupo rehace lo calculado.
    OpenGroupDouble.close(@model);assert_same_points closed,@tool.ensure_missing![:triangles].map(&:to_a)
  end
  # Con un mueble escalado, el grupo abierto no cambia las medidas ni qué cara es el canto.
  def test_sizes_are_the_same_with_a_scaled_group_open
    @root.transformation=PLACED*Geom::Transformation.scale(2,3,4)
    node={'_entity'=>@doors[0],'_parents'=>[@root],'id'=>'1/11'};native=@smart.native
    sizes=lambda { shape=native.geometry(node);[shape['dimensionsMm'],native.physical_sizes(node,shape['localBounds']),native.automatic_axes(node)].flatten }
    closed=sizes.call;OpenGroupDouble.open(@model,[@root])
    closed.zip(sizes.call).each { |a,b| assert_in_delta a,b,1e-6 }
  end
  def test_the_open_piece_itself_asks_to_close_the_group_and_nothing_is_written
    message=PlanosSanto::OpenContext::PIECE;assert_match(/cerrá el grupo/,message)
    OpenGroupDouble.open(@model,[@root,@doors[1]])
    face=faces_of(@doors[1])[0]
    %w[sheet edge].each do |mode|
      build_tool(tool_options(mode));@picker.entries=[[[face],face]]
      @tool.onMouseMove(0,400,300,@view);assert_equal message,@tool.status['hover']['verdict']['reason']
      @tool.onLButtonDown(0,400,300,@view);assert_equal message,@events.last['error']
      # Cerrar el grupo con el mismo pincel en la mano alcanza: el motivo no queda guardado.
      OpenGroupDouble.close(@model);hover_on(@doors[1]);refute_equal message,@tool.status['hover']['verdict']['reason'],mode
      OpenGroupDouble.open(@model,[@root,@doors[1]])
    end
    # Sin el pincel (la paleta) el motivo es el mismo.
    request={'mode'=>'sheet','side'=>'both','scope'=>'unique','allowShared'=>false,'paintScope'=>'piece','catalogId'=>SHEET['id'],'materialUuid'=>binding_of(@sheet)['uuid'],'targets'=>[{'pieceId'=>'1/12','faceIds'=>['100']}]}
    assert_equal message,assert_raises(PlanosSanto::ExportError) { @smart.apply_immediate(request) }.message
    assert_empty @model.operations;assert_empty @model.undo_states
    OpenGroupDouble.close(@model);build_tool(tool_options('sheet'));click_on(@doors[1]);assert_nil @events.last['error']
  end
end

# 0.8.54: antes de SketchUp 2027, en Windows, onKeyDown puede recibir mal las teclas modificadoras (documentado en
# Tool#onKeyDown sin decir cómo). El doble manda el código físico de la tecla, el caso que el pincel reconoce.
class PavModifierKeysTest < Minitest::Test
  include PavFixture
  SCAN={9=>0x0f,16=>0x2a,17=>0x1d,18=>0x38,49=>2,50=>3,51=>4,52=>5,53=>6,54=>7}.freeze
  T=PlanosSanto::SmartPaintTool
  def setup
    build_fixture;paint_sheet_on_board!
    Sketchup.pav_version='26.1.189';Sketchup.define_singleton_method(:platform) { :platform_win }
  end
  def teardown;Sketchup.pav_version=nil;Sketchup.singleton_class.send(:remove_method,:platform);end
  def press(key,flags=SCAN[key]);@tool.onKeyDown(key,1,flags,@view);end
  def chosen(tool=@tool);list=[];tool.define_singleton_method(:choose_recent) { |index,**_| list << index };list;end
  def edge_tool;@switched=[];build_tool(tool_options('edge','edgeCount'=>1),switch_mode:lambda { |mode| @switched << mode;tool_options(mode) });end

  def test_scan_codes_are_not_modifiers
    build_tool(tool_options('sheet'));list=chosen
    (49..54).each { |key| press(key) };assert_equal [0,1,2,3,4,5],list
    edge_tool;press(9);assert_equal ['sheet'],@switched;assert_equal 'sheet',@tool.status['mode']
  end
  def test_with_scan_codes_the_real_ctrl_and_shift_still_count
    edge_tool;press(17);press(9);assert_empty @switched;assert_equal 2,@tool.status['options']['edgeCount']
    press(16);press(9);assert_equal 1,@tool.status['options']['edgeCount'],'Ctrl+Mayús+Tab vuelve'
    @tool.onKeyUp(16,1,0,@view);@tool.onKeyUp(17,1,0,@view);press(9);assert_equal ['sheet'],@switched
    build_tool(tool_options('sheet'));list=chosen;press(17);press(50);assert_empty list
    # Un keyUp perdido: el mouse sin la tecla la da por soltada.
    @tool.onMouseMove(0,400,300,@view);press(50);assert_equal [1],list
  end
  def test_right_modifiers_are_used_as_they_come
    edge_tool;press(9,T::CTRL_MASK);assert_equal 2,@tool.status['options']['edgeCount']
    press(9,T::CTRL_MASK|T::SHIFT_MASK);assert_equal 1,@tool.status['options']['edgeCount']
    build_tool(tool_options('sheet'));list=chosen
    press(16,T::SHIFT_MASK);(49..54).each { |key| press(key,T::SHIFT_MASK) };assert_empty list
    @tool.onKeyUp(16,1,0,@view);(49..54).each { |key| press(key,0) };assert_equal [0,1,2,3,4,5],list
  end
  def test_since_2027_and_outside_windows_the_value_is_never_reinterpreted
    Sketchup.pav_version='27.0.1';edge_tool;press(9);assert_empty @switched
    Sketchup.pav_version='26.1.189';Sketchup.define_singleton_method(:platform) { :platform_osx }
    edge_tool;press(9);assert_empty @switched
  end
end

# 0.9.3: sin material elegido a propósito («Sin material») el pincel despinta. Primero el servicio, después la herramienta.
class PavDespintarServicioTest < Minitest::Test
  include PavFixture
  UNPAINT={'mode'=>'sheet','unpaint'=>true}.freeze
  def setup;build_fixture;paint_sheet_on_board!;end
  def request(door,face_index=0,mode:'sheet',**patch)
    tool_options(mode,'edgeCount'=>1).reject { |key,_| %w[catalogId materialUuid].include?(key) }
      .merge('unpaint'=>true,'targets'=>[{'pieceId'=>"1/#{door.persistent_id}",'faceIds'=>[faces_of(door)[face_index].persistent_id.to_s]}]).merge(patch.transform_keys(&:to_s))
  end
  def bare?(door,range=0..1);faces_of(door)[range].all? { |face| face.material.nil? && face.back_material.nil? };end

  def test_takes_the_board_off_only_this_copy_in_one_undo_step
    result=@smart.apply_immediate(request(@doors[0]))
    assert result['changed'];assert bare?(@doors[0]);refute bare?(@doors[1]),'las otras copias quedan pintadas'
    assert_equal 1,@model.starts.length;assert_equal 'Despintar Planos Santo',@model.starts.last[1]
    @model.undo;refute bare?(@doors[0]);assert_same @board,@doors[0].definition
  end
  def test_every_copy_with_the_same_consent_as_painting
    result=@smart.apply_immediate(request(@doors[0],'scope'=>'all','allowShared'=>true))
    assert_equal 4,result['affectedPaths'].length;assert(@doors.all? { |door| bare?(door) });assert_equal 1,@model.starts.length
  end
  def test_edge_bands_and_other_materials_stay_and_the_sides_with_the_board_go
    otro=PavMaterial.new(995,'Laca',Sketchup::Color.new(1,2,3),1,nil)
    @board.entities[2].material=@edge;@board.entities[3].material=@sheet;@board.entities[4].material=otro
    assert @smart.apply_immediate(request(@doors[0]))['changed']
    faces=faces_of(@doors[0]);assert bare?(@doors[0])
    assert_same @edge,faces[2].material,'el tapacanto queda';assert_nil faces[3].material,'el lado con la misma placa se despinta, como al pintar'
    assert_same otro,faces[4].material
  end
  def test_a_board_without_ficha_is_also_taken_off
    laca=PavMaterial.new(995,'Laca',Sketchup::Color.new(1,2,3),1,nil)
    @board.entities.first(4).each { |face| face.material=laca;face.back_material=nil }
    assert @smart.apply_immediate(request(@doors[0]))['changed'];assert bare?(@doors[0],0..3)
  end
  def test_nothing_to_take_off_writes_nothing_and_separates_nothing
    @board.entities.first(2).each { |face| face.material=nil;face.back_material=nil }
    result=@smart.apply_immediate(request(@doors[0]))
    refute result['changed'];assert result['noChanges'];assert_empty @model.operations;assert_same @board,@doors[0].definition
  end
  def test_the_material_of_the_component_or_its_groups_is_never_touched
    @doors[0].material=@sheet;@board.entities.first(2).each { |face| face.material=nil;face.back_material=nil }
    refute @smart.apply_immediate(request(@doors[0]))['changed'];assert_same @sheet,@doors[0].material;assert_empty @model.operations
  end
  def test_a_locked_piece_is_refused_like_when_painting
    @doors[0].locked_for_names=true
    assert_raises(PlanosSanto::ExportError) { @smart.apply_immediate(request(@doors[0])) };assert_empty @model.operations;refute bare?(@doors[0])
  end
  def test_a_failure_rolls_everything_back
    @smart.native.define_singleton_method(:isolate_faces) { |_node,_faces| raise PlanosSanto::ExportError,'falla sintética' }
    assert_raises(PlanosSanto::ExportError) { @smart.apply_immediate(request(@doors[0])) }
    assert_equal :abort,@model.operations.last.first;refute bare?(@doors[0]);assert_empty @model.undo_states
  end
  def test_edges_without_material_do_what_quitar_canto_does
    @board.entities[2].material=@edge
    assert @smart.apply_immediate(request(@doors[0],2,mode:'edge'))['changed']
    assert_same @sheet,faces_of(@doors[0])[2].material;refute bare?(@doors[0]),'la placa no se toca';assert_same @edge,faces_of(@doors[1])[2].material
  end
  # Que falte el material nunca alcanza: hay que pedirlo, y sin material a la vez.
  def test_a_missing_material_is_still_an_error
    assert_raises(PlanosSanto::ExportError) { @smart.apply_immediate(request(@doors[0]).reject { |key,_| key=='unpaint' }) }
    assert_raises(PlanosSanto::ExportError) { @smart.apply_immediate(request(@doors[0],'unpaint'=>false)) }
    assert_raises(PlanosSanto::ExportError) { @smart.apply_immediate(tool_options('sheet','unpaint'=>true).merge('targets'=>request(@doors[0])['targets'])) }
    assert_raises(PlanosSanto::ExportError) { @smart.preview(request(@doors[0],'immediate'=>false,'immediatePiece'=>false)) }
    assert_empty @model.operations;refute bare?(@doors[0])
  end
  # El material de una pieza se lee de sus caras; la veta elegida es de la pieza y queda, igual que al cambiar de placa.
  def test_attributes_of_the_piece_are_left_alone
    dict,key=PlanosSanto::Grain::DICT,PlanosSanto::Grain::KEY
    @doors[0].set_attribute(dict,key,'1');@doors[0].set_attribute('otra_extension','dato','x')
    assert @smart.apply_immediate(request(@doors[0]))['changed']
    assert_equal ['1','x'],[@doors[0].get_attribute(dict,key),@doors[0].get_attribute('otra_extension','dato')]
  end
end

class PavDespintarHerramientaTest < PinturaEnVistaToolTest
  T=PlanosSanto::SmartPaintTool
  # Solo las propias: la clase madre aporta la vista y sus ayudantes.
  def self.runnable_methods;super.reject { |name| PinturaEnVistaToolTest.method_defined?(name) };end
  def unpainting(mode='sheet',**patch);blank(mode).merge('unpaint'=>true,'edgeCount'=>1).merge(patch.transform_keys(&:to_s));end
  def status_bar;Sketchup.pav_status_texts.last;end
  def lines;@tool.tooltip_lines(false).map(&:first);end
  def bare?(door);faces_of(door).first(2).all? { |face| face.material.nil? && face.back_material.nil? };end
  def hover;@tool.status['hover'];end

  def test_everything_says_it_will_unpaint_before_the_click
    build_vista(unpainting);wide!
    assert_match(/Sin material: el clic despinta la pieza/,@events.last['message'])
    hover_on(@doors[0])
    assert_equal 'Clic para despintar esta pieza. Escape termina.',@events.last['message'];assert_nil @events.last['error']
    assert_equal 'remove',@tool.cursor_name
    assert_equal ['Puerta 1 · Despintar pieza · Solo esta (de 4)','Placa: Melamina Blanca','→ Despintar','Se separa de sus 3 copias · Ctrl+clic despinta las 4'],lines
    assert_equal T.new(@model,service:@smart,options:unpainting,on_event:nil,guard:nil).tip_colors(true)[:warn],@tool.tip_accent(@tool.tooltip_lines(true)),'franja ámbar, no verde'
    assert_match(/\APintar pieza · Sin material: despinta · Solo esta \(de 4\) — Clic despinta · Ctrl\+clic todas las iguales/,status_bar)
    @tool.onKeyDown(17,1,0,@view)
    assert_equal 'Clic para despintar las 4 iguales. Escape termina.',@events.last['message'];assert_match(/Clic despinta las 4 iguales · Soltá Ctrl para despintar solo esta/,status_bar)
    @tool.onMouseMove(0,*center(:none,'none'),@view)
    assert_equal 'Sin material: el clic despinta la pieza.',@events.last['message'];assert_empty @model.operations
  end
  def test_each_click_is_one_undo_step_and_the_second_has_nothing_to_do
    build_vista(unpainting);click_on(@doors[0])
    assert_equal 'Pieza despintada. Hacé clic en otra; Ctrl+Z deshace.',@events.last['message'];assert_equal true,@events.last['changed']
    assert bare?(@doors[0]);refute bare?(@doors[1]);assert_equal 1,@model.starts.length
    hover_on(@doors[0])
    assert_equal({'ok'=>false,'reason'=>'Esta pieza ya está sin pintar.','neutral'=>true},hover['verdict']);assert_equal 'Esta pieza ya está sin pintar.',lines.last
    click_on(@doors[0]);assert_equal 'Esta pieza ya está sin pintar.',@events.last['message'];assert_nil @events.last['error']
    assert_equal 1,@model.starts.length,'sin nada que quitar no hay paso de Deshacer'
    click_on(@doors[1]);assert_equal 2,@model.starts.length
    @model.undo;assert bare?(@doors[0]);refute bare?(@doors[1]);@model.undo;refute bare?(@doors[0])
  end
  def test_ctrl_click_unpaints_every_copy
    build_vista(unpainting);stack!(entry(@doors[0]));@tool.onLButtonDown(T::CTRL_MASK,400,300,@view)
    assert(@doors.all? { |door| bare?(door) });assert_equal 'Despintadas las 4 iguales. Ctrl+Z las deshace juntas.',@events.last['message']
    assert_equal 1,@model.starts.length;assert_equal 'unique',@tool.status['options']['scope']
  end
  def test_the_material_of_the_group_is_named_and_stays
    @root.material=@edge;@doors[0].material=@sheet;build_vista(unpainting);hover_on(@doors[0])
    assert_equal '→ Despintar · queda Melamina Blanca, heredado',lines[2]
    click_on(@doors[0]);assert bare?(@doors[0]);assert_same @sheet,@doors[0].material
    hover_on(@doors[0]);assert_equal 'Esta pieza toma el material de su grupo: no tiene pintura propia.',hover['verdict']['reason']
  end
  def test_a_locked_piece_and_a_shared_module_refuse_with_their_own_words
    build_vista(unpainting);@doors[0].locked_for_names=true;hover_on(@doors[0])
    assert_equal 'No se puede despintar acá.',@events.last['message'];assert_match(/bloqueado/,@events.last['error']);assert_equal 'blocked',@tool.cursor_name
    click_on(@doors[0]);assert_empty @model.operations;refute bare?(@doors[0])
  end
  def test_edges_without_material_take_the_band_off_like_quitar_canto
    @board.entities[2].material=@edge;build_vista(unpainting('edge'));wide!;hover_on(@doors[0],2)
    assert_equal 'Clic para quitar este canto. Escape termina.',@events.last['message'];assert_equal 'remove',@tool.cursor_name
    assert_equal ['Puerta 1 · Quitar canto · Solo esta (de 4)','Canto: Canto Blanco','→ Vuelve a Melamina Blanca'],lines.first(3)
    assert_match(/\APintar canto · 1 canto · Sin material: saca el canto/,status_bar);refute_nil item(:none,'none'),'la tira sigue a mano para elegir un canto'
    hover_on(@doors[0],3);assert_equal T::NO_EDGE,hover['verdict']['reason']
    click_on(@doors[0],2);assert_same @sheet,faces_of(@doors[0])[2].material;assert_equal 1,@model.starts.length
    assert_match(/Canto quitado/,@events.last['message']);assert_equal 'edge',@tool.status['mode']
    click_on(@doors[0],2);assert_equal T::NOTHING_TO_REMOVE,@events.last['message'];assert_equal 1,@model.starts.length
  end

  # ---- Que no despinte sin querer.
  def test_without_the_explicit_choice_it_never_unpaints
    build_vista(blank);hover_on(@doors[0])
    assert_equal 'Falta elegir un material.',@events.last['message'];assert_equal 'blocked',@tool.cursor_name
    assert_equal '→ Elegí un material o «Sin material»',lines[2]
    click_on(@doors[0]);assert_equal T::NO_MATERIAL,@events.last['message'];assert_empty @model.operations;refute bare?(@doors[0])
  end
  def test_a_material_deleted_from_the_model_is_an_error_not_an_unpaint
    build_vista(tool_options('sheet'));@tray.delete(@sheet);@tool.instance_variable_set(:@generation,50);hover_on(@doors[0])
    assert_match(/Falta material/,status_bar);assert_equal 'blocked',@tool.cursor_name;assert_equal 'El material elegido ya no está en este modelo.',@events.last['message']
    click_on(@doors[0]);assert_match(/Elegí otro o «Sin material» para despintar\./,@events.last['error']);assert_empty @model.operations;refute bare?(@doors[0])
  end
  def test_a_tray_material_that_cannot_be_used_stops_the_unpainting
    build_vista(unpainting);@tray.observers.first.onMaterialSetCurrent(@tray,PavMaterial.new(993,'Pintura suelta',Sketchup::Color.new(1,1,1),1,nil))
    assert_match(/no está en la biblioteca.*Elegí otro o «Sin material» para despintar\./,@events.last['error'])
    assert_nil @tool.status['options']['unpaint'];click_on(@doors[0]);assert_empty @model.operations;refute bare?(@doors[0])
  end
  def test_a_swatch_or_a_sample_that_fails_stops_the_unpainting
    build_vista(unpainting);wide!;@refuse_select=true;click_ui(:cell,0)
    assert_match(/no está lista.*«Sin material»/,@events.last['error']);click_on(@doors[0]);assert_empty @model.operations
    @refuse_select=false;build_vista(unpainting);@board.entities[2].material=nil
    hover_on(@doors[0],2);menu=PavMenu.new;@tool.getMenu(menu,0,400,300,@view);menu.choose('Tomar el material de esta cara')
    assert_match(/no tiene material para tomar.*«Sin material»/,@events.last['error']);assert_nil @tool.status['options']['unpaint']
    build_vista(unpainting)
    @tool.onKeyDown(18,1,0,@view);click_on(@doors[0],2);@tool.onKeyUp(18,1,0,@view)
    assert_nil @tool.status['options']['unpaint'];click_on(@doors[0]);assert_empty @model.operations
  end
  def test_choosing_any_material_paints_again
    build_vista(unpainting);wide!;click_ui(:cell,0);assert_nil @tool.status['options']['unpaint'];assert_equal binding_of(@sheet)['uuid'],@tool.status['options']['materialUuid']
    build_vista(unpainting);@tool.onKeyDown(39,1,0,@view);assert_nil @tool.status['options']['unpaint'];refute_nil @tool.status['options']['materialUuid']
  end
  # Cada modo recuerda cómo quedó; un canto recordado que no está listo pide elegir, no despinta.
  def test_each_mode_keeps_its_own_state_when_switching
    build_vista(tool_options('sheet'));wide!;click_ui(:none,'none');@switch_to=tool_options('edge')
    @tool.onKeyDown(9,1,0,@view);assert_nil @tool.status['options']['unpaint'];refute_nil @tool.status['options']['materialUuid']
    @switch_to=tool_options('sheet');@tool.onKeyDown(9,1,0,@view)
    assert_equal true,@tool.status['options']['unpaint'],'vuelve como estaba: sin material a propósito'
    @switch_refusal=NOT_READY;build_vista(tool_options('sheet'));@tool.onKeyDown(9,1,0,@view)
    assert_nil @tool.status['options']['unpaint'];assert_match(/no está listo en este modelo/,@events.last['message'])
  end
  def test_the_palette_brush_unpaints_too_and_says_so_on_start
    build_tool(unpainting);assert_match(/Sin material: el clic despinta la pieza/,@events.last['message']);click_on(@doors[0]);assert bare?(@doors[0])
    @tool.update_options(tool_options('sheet'));click_on(@doors[1]);refute bare?(@doors[1])
    @tool.update_options(unpainting);assert_match(/Sin material: el clic despinta la pieza/,@events.last['message'])
  end
end
