# frozen_string_literal: true
# 0.8.56 · «Cambiar por otro…»: Blanco → Roble en toda la obra. Dobles de la API, NO es SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require 'fileutils'
require_relative 'grain_double'
require_relative 'photo_material_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../smart_paint'

class MaterialChangeTest < Minitest::Test
  # Cara con textura posicionada, como la informa SketchUp después de Face#position_material.
  module Positioned
    def texture_positioned?(front);!uv[front].nil?;end
  end
  Sketchup::Face.include(Positioned)
  GrainDouble::Material.class_eval { def name;display_name;end }

  def setup
    @dir=Dir.mktmpdir;@store=PlanosSanto::CatalogStore.new(directory:@dir);@pid=0;@mid=100
    names=[['Blanco','sheet',[18],false],['Roble','sheet',[18],true],['Roble 15','sheet',[15],true],['Nogal','sheet',[18],true],['Canto blanco','edge',[22],false],['Canto roble','edge',[22],false],['Canto fino','edge',[15],false]]
    items=names.map do |name,kind,sizes,grain|
      item=@store.new_item(name,kind)
      item.merge(kind=='sheet' ? {'thicknessesMm'=>sizes,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>grain} : {'widthsMm'=>sizes,'thicknessMm'=>0.45})
    end
    @items=@store.save(items,0)['items'].to_h { |item| [item['name'],item] }
    @white=material('Blanco',nil);@oak=material('Roble');@oak15=material('Roble 15');@walnut=material('Nogal')
    @band=material('Canto blanco',nil);@band_oak=material('Canto roble',nil);@thin=material('Canto fino',nil)
  end
  def teardown;FileUtils.remove_entry(@dir);end
  def material(name,texture=GrainDouble::Texture.new(1000/25.4,500/25.4));GrainDouble.material(@mid+=1,name,@items.fetch(name),texture:texture);end
  def id(name);@items.fetch(name)['id'];end
  def box(name,dims,paint=@white,sides={},**options)
    all=paint ? GrainDouble::KEYS.to_h { |key| [key,paint] } : {}
    GrainDouble.box(name,dims,all.merge(sides),**options)
  end
  def piece(name,definition,at: 0)
    Sketchup::ComponentInstance.new(@pid+=1,name,definition,Geom::Transformation.translation(at,0,0))
  end
  def group(name,entities,klass=Sketchup::Group);klass.new(@pid+=1,name,Sketchup::Definition.new(name,"g#{@pid}",entities));end
  def model(roots,materials=[@white,@oak,@oak15,@walnut,@band,@band_oak,@thin])
    @model=GrainDouble::Model.new(Sketchup::Model.new(roots,'cambio','Cambio',''));@model.materials=materials
    @change=PlanosSanto::MaterialChange.new(@model,catalog:@store,directory:@dir);@model
  end
  def preview(from='Blanco',to='Roble',**data);@change.preview({'fromId'=>id(from),'toId'=>to && id(to)}.merge(data.transform_keys(&:to_s)));end
  def apply(shown);@change.apply('token'=>shown.fetch('token'),'confirmed'=>true);end
  def starts;@model.operations.count { |operation| operation[0]==:start };end
  def face(definition,key);GrainDouble.face(definition,key);end
  def paints;@model.faces.map { |one| [one.material&.entityID,one.back_material&.entityID,one.uv.dup] };end
  def reasons(shown);shown['skipped'].to_h { |row| [row['reason'],row['pieces'].map { |one| one['name'] }] };end

  def test_whole_project_shows_the_count_first_and_changes_in_one_undo
    side=box('Lateral',[18,560,720]);shelf=box('Estante',[764,560,18]);door=box('Puerta',[396,18,716],@walnut)
    model([group('Bajo',[piece('Lateral',side),piece('Estante',shelf),piece('Puerta',door)]),group('Alacena',[piece('Lateral 2',box('L2',[18,300,700]))]),piece('Regla',box('Regla',[900,80,18]))])
    before=paints
    shown=preview
    assert_equal [4,3,[],0],shown.values_at('pieceCount','furnitureCount','edges','skippedCount')
    assert_equal [['Bajo',2],['Alacena',1],['Regla',1]],shown['furniture'].map { |row| row.values_at('name','changing') }
    assert_empty shown['warnings'];assert_empty @model.operations,'Ver no escribe';assert_equal before,paints
    result=apply(shown)
    assert_equal [true,4],result.values_at('changed','pieceCount');assert_equal 1,starts,'Un solo Deshacer'
    assert [side,shelf].all? { |one| one.entities.all? { |f| f.material.equal?(@oak) } }
    assert door.entities.all? { |f| f.material.equal?(@walnut) }
    @model.undo;assert_equal before,paints
  end
  def test_without_a_new_material_it_only_says_where_it_is
    model([group('Bajo',[piece('Lateral',box('L',[18,560,720]))])])
    shown=preview('Blanco',nil)
    assert_equal [1,nil],shown.values_at('pieceCount','to');refute shown.key?('token')
    assert_equal 0,preview('Nogal','Roble')['pieceCount']
  end
  def test_two_materials_of_the_same_ficha_are_the_same_board
    other=material('Blanco',nil)
    model([group('Bajo',[piece('A',box('A',[18,560,720])),piece('B',box('B',[18,560,720],other))])],[@white,other,@oak])
    assert_equal 2,apply(preview)['pieceCount']
  end
  # Punto 2: placas y cantos aparte.
  def test_edges_stay_unless_a_new_one_is_chosen_for_them
    side=box('Lateral',[18,560,720],@white,{'-y'=>@band})
    model([group('Bajo',[piece('Lateral',side),piece('Piso',box('Piso',[764,560,18]))])])
    shown=preview
    assert_equal [{'id'=>id('Canto blanco'),'name'=>'Canto blanco','pieces'=>1}],shown['edges']
    apply(shown);assert_same @band,face(side,'-y').material,'Sin elegir uno, el canto queda'
    @model.undo;before=starts
    apply(preview(edges:{id('Canto blanco')=>id('Canto roble')}))
    assert_equal 1,starts-before,'Placa y canto en el mismo Deshacer'
    assert_same @band_oak,face(side,'-y').material;assert_same @oak,face(side,'+x').material
  end
  def test_edge_without_ficha_is_listed_with_its_model_name
    plain=GrainDouble.material(900,'Canto suelto',nil,texture:nil)
    plain.define_singleton_method(:get_attribute) { |dictionary,_key,default=nil| dictionary=='ladb_opencutlist' ? 4 : default }
    side=box('L',[18,560,720],@white,{'-y'=>plain})
    model([group('Bajo',[piece('L',side)])],[@white,@oak,@band_oak,plain])
    row=preview['edges'].first;assert_equal ['Canto suelto',1],row.values_at('name','pieces')
    apply(preview(edges:{row['id']=>id('Canto roble')}));assert_same @band_oak,face(side,'-y').material
  end
  def test_an_edge_changes_only_for_an_edge_and_keeps_the_board
    side=box('L',[18,560,720],@white,{'-y'=>@band})
    model([group('Bajo',[piece('L',side)])])
    apply(preview('Canto blanco','Canto roble'))
    assert_same @band_oak,face(side,'-y').material;assert_same @white,face(side,'+x').material
    assert_match(/placa se cambia por otra placa/,assert_raises(PlanosSanto::ExportError) { preview('Blanco','Canto roble') }.message)
    assert_match(/canto se cambia por otro canto/,assert_raises(PlanosSanto::ExportError) { preview('Canto roble','Roble') }.message)
    assert_match(/distinto/,assert_raises(PlanosSanto::ExportError) { preview('Blanco','Blanco') }.message)
    assert_raises(PlanosSanto::ExportError) { preview(edges:{id('Canto blanco')=>id('Roble')}) }
  end
  # Punto 3 y 4: herencia, copias, bloqueos.
  def test_inherited_board_is_painted_on_the_piece_and_the_group_stays
    side=box('L',[18,560,720],nil,{'-y'=>@band});bare=box('Tapa',[600,560,18],nil)
    cabinet=group('Bajo',[piece('L',side)]);cabinet.material=@white
    model([cabinet,group('Otro',[piece('Tapa',bare)])])
    result=apply(preview);assert_equal 1,result['pieceCount']
    assert_same @white,cabinet.material;assert_same @oak,face(side,'+x').material;assert_same @oak,face(side,'+x').back_material
    assert_equal [@band,nil],[face(side,'-y').material,face(side,'-y').back_material],'El dorso de un canto no se tapa'
    assert_nil face(bare,'+z').material,'Una pieza sin pintar no se toca'
  end
  def test_shared_component_is_painted_once_for_every_copy
    shared=box('Puerta',[396,18,716])
    model([group('A',[piece('P1',shared),piece('P2',shared,at:30)]),group('B',[piece('P3',shared)])])
    painted=0;shared.entities.each { |f| f.define_singleton_method(:material=) { |value| painted+=1;super(value) } }
    shown=preview;assert_equal [3,2],shown.values_at('pieceCount','furnitureCount')
    apply(shown);assert_equal 6,painted,'Cada cara se pinta una vez'
  end
  def test_chosen_furniture_never_changes_a_copy_left_out
    shared=box('Puerta',[396,18,716]);own=box('L',[18,560,720])
    a=group('A',[piece('P1',shared),piece('L',own)]);b=group('B',[piece('P2',shared)])
    model([a,b]);before=paints
    shown=preview(roots:[a.persistent_id.to_s])
    assert_equal 1,shown['pieceCount'];assert_equal({'Son el mismo componente que hay en «B», que no elegiste.'=>['P1']},reasons(shown))
    apply(shown);assert_same @white,face(shared,'+y').material;assert_same @oak,face(own,'+x').material
    @model.undo;assert_equal before,paints
    assert_match(/ya no está/,assert_raises(PlanosSanto::ExportError) { preview(roots:['999']) }.message)
  end
  def test_copies_that_show_another_material_are_counted_and_left
    shared=box('Puerta',[396,18,716],nil);one=piece('Blanca',shared);two=piece('Nogal',shared);one.material=@white;two.material=@walnut
    model([group('A',[one,two])])
    shown=preview;assert_equal 0,shown['pieceCount'];assert_equal({PlanosSanto::MaterialChange::COPIES=>['Blanca']},reasons(shown));refute shown.key?('token')
  end
  def test_what_cannot_change_is_counted_and_named
    locked=piece('Trabada',box('T',[18,560,720]));locked.locked_for_names=true
    two=box('Bicolor',[18,560,720],@white,{'+x'=>@walnut});other=box('Zócalo',[700,18,100],@walnut,{'+z'=>@white})
    mixed=group('Mixta',[piece('Hija',box('H',[18,300,300])),*box('caras',[10,10,10]).entities.first(1)])
    hardware=group('Herrajes',box('Manija',[100,20,20]).entities.to_a);hardware.set_attribute('PlanosSantoHerrajes','role','group')
    loose=box('sueltas',[500,500,18]).entities.first(2)
    model([group('A',[locked,piece('Bicolor',two),piece('Zócalo',other),mixed]),hardware,*loose])
    shown=preview;kinds=PlanosSanto::MaterialChange
    assert_equal({kinds::LOCKED=>['Trabada'],kinds::TWO=>['Bicolor'],kinds::OTHER=>['Zócalo'],kinds::MIXED=>['Mixta'],kinds::LOOSE=>['2 caras']},reasons(shown))
    assert_equal 1,shown['pieceCount'];apply(shown)
    assert hardware.entities.all? { |f| f.material.equal?(@white) },'Un herraje dibujado no se toca'
    assert_same @white,face(locked.definition,'+x').material
  end
  def test_unplaced_copies_stop_the_change
    shared=box('Puerta',[396,18,716]);placed=piece('P1',shared);ghost=piece('fantasma',shared)
    shared.define_singleton_method(:instances) { [placed,ghost] }
    model([group('A',[placed])]);assert_equal({PlanosSanto::MaterialChange::OUTSIDE=>['P1']},reasons(preview))
  end
  def test_a_wedge_changes_too_and_hidden_pieces_are_said
    hidden=piece('Fondo',box('F',[18,560,720]));hidden.hidden=true
    model([group('A',[hidden])]);shown=preview
    assert_equal ['1 pieza está oculta en SketchUp y también cambia.'],shown['warnings'];assert_equal 1,shown['pieceCount']
  end
  def test_thickness_and_width_are_warned_before
    side=box('L',[18,560,720],@white,{'-y'=>@band})
    model([group('A',[piece('L',side)])])
    assert_equal ['1 pieza mide 18 mm y «Roble 15» viene en 15 mm. Las medidas del modelo no cambian.','«Canto fino» es más angosto que el espesor de 1 pieza.'],
                 preview('Blanco','Roble 15',edges:{id('Canto blanco')=>id('Canto fino')})['warnings']
  end
  # Punto 4: veta y posición de la textura.
  def test_new_grain_follows_the_grain_of_the_piece
    side=box('L',[18,560,720]);turned=box('T',[18,560,720]);entity=piece('T',turned);entity.set_attribute(PlanosSanto::Grain::DICT,PlanosSanto::Grain::KEY,1)
    model([group('A',[piece('L',side),entity])]);apply(preview)
    u=lambda { |definition| a,_,b=face(definition,'+x').uv[true].values_at(0,1,2);3.times.find { |i| (a[i]-b[i]).abs>0.01 } }
    assert_equal 2,u.call(side),'Vertical: la veta sube';assert_equal 1,u.call(turned),'Con la veta girada en Piezas, va por ese eje'
    assert_equal({},face(side,'+z').uv,'La testa no tiene veta que seguir')
  end
  def test_an_oriented_board_goes_back_to_a_plain_colour_and_undo_restores_it
    side=box('L',[18,560,720]);model([group('A',[piece('L',side)])]);apply(preview);oriented=paints
    apply(preview('Roble','Blanco'));assert_same @white,face(side,'+x').material
    @model.undo;assert_equal oriented,paints
  end
  # Lee la posición como la informa SketchUp, a partir de los tres puntos guardados; pintar la cara la borra, como allá.
  UVReader=Struct.new(:pairs) do
    def get_front_UVQ(point)
      a,ua,b,ub,c,uc=pairs;p=point.to_a;u=minus(b,a);v=minus(c,a);d=minus(p,a);uu,vv,uv,du,dv=dot(u,u),dot(v,v),dot(u,v),dot(d,u),dot(d,v)
      den=uu*vv-uv*uv;s=(du*vv-dv*uv)/den;t=(dv*uu-du*uv)/den
      Geom::Point3d.new(*2.times.map { |i| ua[i]+s*(ub[i]-ua[i])+t*(uc[i]-ua[i]) },1)
    end
    def minus(a,b);a.zip(b).map { |x,y| x-y };end
    def dot(a,b);a.zip(b).sum { |x,y| x*y };end
  end
  def test_a_positioned_grain_keeps_its_place_on_another_grain_board
    side=box('L',[18,560,720]);small=material('Nogal',GrainDouble::Texture.new(500/25.4,250/25.4))
    model([group('A',[piece('L',side)])],[@white,@oak,small]);apply(preview)
    broad=face(side,'+x')
    [broad,face(side,'-x')].each do |one|
      one.mesh.polygons.replace([[1,2,3],[1,3,4]])
      one.define_singleton_method(:get_UVHelper) { |*_args| UVReader.new(uv[true]) }
      one.define_singleton_method(:material=) { |value| uv.delete(true);super(value) }
    end
    corners=broad.vertices.first(3).map(&:position);place=[[0.25,0.1],[1.5,0.1],[1.5,0.9]]
    broad.position_material(@oak,corners.zip(place).flat_map { |point,(u,v)| [Geom::Point3d.new(*point.to_a),Geom::Point3d.new(u,v,0)] },true)
    writer=Sketchup.respond_to?(:create_texture_writer);Sketchup.define_singleton_method(:create_texture_writer) { Object.new } unless writer
    shown=preview('Roble','Nogal');assert_empty shown['skipped'];apply(shown);assert_same small,broad.material
    now=corners.map { |point| UVReader.new(broad.uv[true]).get_front_UVQ(point).to_a.first(2).map { |value| value.round(4) } }
    assert_equal place.map { |u,v| [(u*2).round(4),(v*2).round(4)] },now,'Mismo lugar en milímetros con una textura de la mitad de tamaño'
  ensure
    Sketchup.singleton_class.send(:remove_method,:create_texture_writer) if writer==false
  end
  def test_copies_with_different_grain_are_said_and_not_turned
    shared=box('L',[18,560,720]);one=piece('Uno',shared);two=piece('Dos',shared,at:100);two.set_attribute(PlanosSanto::Grain::DICT,PlanosSanto::Grain::KEY,1)
    model([group('A',[one,two])]);shown=preview
    assert_equal ['«Uno»: sus copias llevan la veta para lados distintos. Revisala en Piezas.'],shown['warnings']
    apply(shown);assert_same @oak,face(shared,'+x').material;assert_equal({},face(shared,'+x').uv)
  end
  def test_projected_texture_is_left_and_named
    side=box('L',[18,560,720],@walnut);face(side,'+x').projected=true
    model([group('A',[piece('L',side)])]);shown=preview('Nogal','Roble')
    assert_equal 0,shown['pieceCount'];assert_match(/proyectada/,shown['skipped'][0]['reason'])
  end
  # Todo o nada.
  def test_a_failure_halfway_reverts_everything
    a=box('A',[18,560,720]);b=box('B',[18,560,720]);model([group('M',[piece('A',a),piece('B',b)])]);before=paints
    face(b,'+x').fail_position=true
    assert_match(/no orientó/,assert_raises(PlanosSanto::ExportError) { apply(preview) }.message)
    assert_equal before,paints;assert_equal :abort,@model.operations.last[0]
  end
  def test_a_change_after_looking_stops_and_writes_nothing
    side=box('L',[18,560,720]);model([group('A',[piece('L',side)])]);shown=preview
    face(side,'+x').material=@walnut
    assert_match(/cambiaron desde/,assert_raises(PlanosSanto::ExportError) { apply(shown) }.message);assert_empty @model.operations
    assert_match(/Revisá de nuevo/,assert_raises(PlanosSanto::ExportError) { apply(shown) }.message)
  end
  # Un material que todavía no está en el modelo se instala en la misma operación.
  def with_library_colour(*names)
    first=PhotoFixture::Model.new;paint=PlanosSanto::PaintMaterials.new(first,catalog:@store,directory:@dir)
    names.each_with_index { |name,index| paint.assign_color(id(name),[150,100,50+index]) }
  end
  def test_missing_materials_are_installed_inside_the_same_undo
    with_library_colour('Roble','Canto roble');side=box('L',[18,560,720],@white,{'-y'=>@band})
    model([group('A',[piece('L',side)])],[@white,@band]);PhotoFixture.decorate(@model);before=paints
    shown=preview(edges:{id('Canto blanco')=>id('Canto roble')});assert_equal 2,@model.materials.length,'Ver no instala'
    result=apply(shown);assert_equal [true,1,4],[result['installed'],starts,@model.materials.length]
    assert_equal ['Roble','Canto roble'],[face(side,'+x').material.name,face(side,'-y').material.name]
    @model.undo;assert_equal before,paints;assert_equal [@white,@band],@model.materials.to_a
    side.entities.last.define_singleton_method(:material=) { |_value| raise IOError,'falla sintética' }
    assert_raises(IOError) { apply(preview) };assert_equal [@white,@band],@model.materials.to_a,'Tampoco queda el material a medias'
  end
  def test_a_name_collision_is_set_aside_and_retried_once
    with_library_colour('Roble')
    model([group('A',[piece('L',box('L',[18,560,720]))])],[@white]);PhotoFixture.decorate(@model)
    mine=@model.materials.add('Roble');mine.set_attribute(PlanosSanto::MaterialResolver::DICT,PlanosSanto::MaterialResolver::KEY,JSON.generate(PlanosSanto::MaterialResolver.binding_for(@items['Nogal'])))
    loads=0;native=@model.materials.method(:load)
    @model.materials.define_singleton_method(:load) { |path| loads+=1;any? { |m| m.name=='Roble' } ? mine : native.call(path) }
    mine.define_singleton_method(:name=) { |value| self.display_name=value }
    PhotoFixture::Material.class_eval { def name=(value);self.display_name=value;end }
    apply(preview)
    assert_equal [2,'Roble'],[loads,mine.name];assert_equal 1,starts-1,'La primera se canceló entera'
    refute_same mine,@model.faces.first.material
  end
  def test_a_material_that_cannot_paint_says_why
    model([group('A',[piece('L',box('L',[18,560,720]))])],[@white])
    assert_match(/no tiene imagen, textura ni color/,assert_raises(PlanosSanto::ExportError) { preview }.message)
  end
  def test_five_hundred_pieces
    roots=(1..50).map { |m| group("M#{m}",(1..10).map { |i| piece("P#{i}",box("P#{m}-#{i}",[18,500+i,700],@white,{'-y'=>@band})) }) }
    model(roots);started=Process.clock_gettime(Process::CLOCK_MONOTONIC)
    shown=preview(edges:{id('Canto blanco')=>id('Canto roble')});seen=Process.clock_gettime(Process::CLOCK_MONOTONIC)
    assert_equal [500,50],shown.values_at('pieceCount','furnitureCount');apply(shown);done=Process.clock_gettime(Process::CLOCK_MONOTONIC)
    puts format("\n500 piezas: ver %.2f s, cambiar %.2f s",seen-started,done-seen)
    assert_equal 1,starts;assert_operator done-started,:<,20
  end
end
