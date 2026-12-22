# frozen_string_literal: true
# 0.8.46 «robustez»: guardar la guía con geometría pesada fuera de los muebles (RB-01) y atributos del modelo que
# esta versión no reconoce (RB-05). Dobles fake_api + names_double: NO es SketchUp.
require 'minitest/autorun'
require 'json'
require_relative 'names_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../names'
require_relative '../session'
require_relative '../hardware_model'
require_relative '../material_policy'
require_relative '../paint_materials'

# Un electrodoméstico importado: una malla con muchos puntos repetidos (cada cara repite los vértices que comparte
# con sus vecinas). El exportador los cuenta sin repetir; el inventario de nombres los contaba todos.
class HeavyFaceDouble < Sketchup::Face
  def initialize(points)
    super([[0,0,0],[1,0,0],[1,1,0],[0,1,0]],[0,0,1])
    @heavy=Sketchup::Mesh.new(Array.new(points) { |i| Sketchup::Point.new(i%4==1 ? 1 : 0,i%4>=2 ? 1 : 0,0) },[[1,2,3],[1,3,4]])
  end
  def mesh(flags=0);raise unless [0,1].include?(flags);@heavy;end
end

class GuardadoGeometriaAjenaTest < Minitest::Test
  def setup
    board=Fixture.board_definition
    @lateral=Sketchup::ComponentInstance.new(11,'Lateral',board)
    @base=Sketchup::ComponentInstance.new(12,'Base',board,Geom::Transformation.translation(30,0,0))
    furniture=Sketchup::Group.new(1,'M1 Bajo',Sketchup::Definition.new('Bajo','def-bajo',[@lateral,@base]))
    heladera=Sketchup::Group.new(2,'Heladera importada',Sketchup::Definition.new('Heladera','def-heladera',[HeavyFaceDouble.new(200_100)]),Geom::Transformation.translation(500,0,0))
    @model=NamingModelDouble.new(Sketchup::Model.new([furniture,heladera],'geometria-ajena','Modelo sintético',''))
  end
  def furniture(names)
    ids=%w[1/11 1/12]
    {'id'=>'1','explosion'=>0.45,'zoom'=>1,'notes'=>[],'naming'=>{'moduleCode'=>'M1','bases'=>ids.map { |id| {'id'=>id,'base'=>names.fetch(id)} }},
     'pieces'=>ids.each_with_index.map { |id,i| {'id'=>id,'name'=>"SC M1 #{names.fetch(id)}",'code'=>"P0#{i+1}"} }}
  end

  # RB-01: el análisis acepta el modelo (vértices sin repetir) y Guardar guía con Sincronizar nombres también.
  def test_saving_with_sync_names_ignores_heavy_geometry_outside_the_furniture
    session=PlanosSanto::NativeSession.new(@model);session.scan;session.generate(['1'])
    result=session.save([furniture('1/11'=>'Lateral','1/12'=>'Base')],0,sync_names:true,work_code:'SC')
    assert_equal 1,result['revision']
    assert_equal ['SC M1 Lateral','SC M1 Base'],[@lateral.name,@base.name]
    assert_empty session.skipped_names
  end

  # Si igual se llega a un tope real de la revisión de nombres, el aviso dice cómo guardar, sin depender de su texto.
  def test_every_naming_limit_says_how_to_save_anyway
    {MAX_OCCURRENCES:[1,/más de 1 apariciones/],WALK_SECONDS:[-1.0,/para no colgar SketchUp/],MAX_DEPTH:[1,/supera 25 niveles/]}.each do |name,(value,text)|
      session=PlanosSanto::NativeSession.new(@model);session.scan;session.generate(['1'])
      with_limit(name,value) do
        error=assert_raises(PlanosSanto::ExportError) { session.save([furniture('1/11'=>'Lateral','1/12'=>'Base')],0,sync_names:true,work_code:'SC') }
        assert_match(text,error.message)
        assert_match(/desactivá «Sincronizar nombres de grupos y piezas en SketchUp» en Opciones/,error.message)
        assert_equal 'Lateral',@lateral.name
      end
    end
    session=PlanosSanto::NativeSession.new(@model);session.scan;session.generate(['1'])
    with_limit(:MAX_OCCURRENCES,1) do
      result=session.save([furniture('1/11'=>'Lateral','1/12'=>'Base')],0,sync_names:false,work_code:'SC')
      assert_equal 1,result['revision'],'Sin sincronizar nombres, la guía se guarda'
    end
  end

  def with_limit(name,value)
    manager=PlanosSanto::NameManager;before=manager.const_get(name)
    manager.send(:remove_const,name);manager.const_set(name,value)
    yield
  ensure
    manager.send(:remove_const,name);manager.const_set(name,before)
  end

  # Sin ningún cambio de nombre tampoco fallaba menos: el inventario se armaba igual.
  def test_guide_changes_without_edits_reads_no_geometry
    manager=PlanosSanto::NameManager.new(@model)
    assert_respond_to manager.guide_changes([],''),:call
    refute manager.snapshot.key?(:signature) && manager.snapshot[:signature],'sin huella de geometría'
  end
end

class AtributosDesconocidosTest < Minitest::Test
  H=PlanosSanto::HardwareModel
  class Model
    attr_reader :operations
    def initialize;@attributes={};@operations=[];end
    def get_attribute(dictionary,key,default=nil);@attributes.fetch([dictionary,key],default);end
    def set_attribute(dictionary,key,value);@attributes[[dictionary,key]]=value;end
    def start_operation(name,*_args);@operations << [:start,name];@backup=@attributes.dup;true;end
    def commit_operation;@operations << [:commit];true;end
    def abort_operation;@attributes=@backup;@operations << [:abort];true;end
  end
  def setup
    @model=Model.new
    @document={'furniture'=>[{'id'=>'101','children'=>[{'id'=>'101/1','mesh'=>{},'children'=>[]},{'id'=>'101/2','mesh'=>{},'children'=>[]}]}]}
  end

  # RB-05: un rol de una versión más nueva («flap») o de una pieza que no está en este análisis se conserva.
  def test_roles_keep_entries_this_version_does_not_know
    stored={'1/13/12'=>'flap','x/y'=>'door','101/2'=>'hinge_left'}
    @model.set_attribute(H::DICTIONARY,H::ROLES_KEY,JSON.generate(stored))
    result=H.set_roles(@model,@document,['101/1'],'door')
    assert_equal({'x/y'=>'door','101/1'=>'door'},result['roles'],'La ventana solo recibe lo que entiende')
    assert_equal stored.merge('101/1'=>'door'),JSON.parse(@model.get_attribute(H::DICTIONARY,H::ROLES_KEY))
    # Una elección explícita sobre una pieza con un rol desconocido sí lo reemplaza (lo pidió el usuario).
    H.set_roles(@model,@document,['101/2'],nil)
    refute JSON.parse(@model.get_attribute(H::DICTIONARY,H::ROLES_KEY)).key?('101/2')
    assert_equal 'flap',JSON.parse(@model.get_attribute(H::DICTIONARY,H::ROLES_KEY))['1/13/12']
  end

  def test_damaged_roles_are_never_overwritten
    ['{roto','[1,2]','"texto"',{'a'=>1}.to_s,'x'*1_000_001].each do |raw|
      @model.set_attribute(H::DICTIONARY,H::ROLES_KEY,raw)
      count=@model.operations.length
      error=assert_raises(PlanosSanto::ExportError,raw[0,20]) { H.set_roles(@model,@document,['101/1'],'door') }
      assert_match(/No se sobrescrib/,error.message)
      assert_equal raw,@model.get_attribute(H::DICTIONARY,H::ROLES_KEY);assert_equal count,@model.operations.length
      assert_equal({},H.roles(@model),'Leer sigue sin romper la ventana')
    end
  end

  # RB-05: materiales del proyecto elegidos en otra PC (fichas que esta biblioteca no tiene) y campos nuevos.
  def test_project_materials_keep_fichas_from_another_library_and_unknown_fields
    store=PlanosSanto::ProjectMaterials.new(@model)
    dict=PlanosSanto::ProjectMaterials::DICTIONARY;key=PlanosSanto::ProjectMaterials::KEY
    @model.set_attribute(dict,key,JSON.generate('schema'=>1,'ids'=>%w[otra-pc-1 local-1],'origen'=>{'pc'=>'oficina'}))
    result=store.change(add:['local-2'],remove:[],existing:%w[local-1 local-2])
    assert_equal %w[local-1 local-2],result['projectMaterials']['ids'],'La ventana muestra lo que esta biblioteca tiene'
    assert_equal({'schema'=>1,'ids'=>%w[otra-pc-1 local-1 local-2],'origen'=>{'pc'=>'oficina'}},JSON.parse(@model.get_attribute(dict,key)))
    store.change(add:[],remove:['local-1'],existing:%w[local-1 local-2])
    assert_equal %w[otra-pc-1 local-2],JSON.parse(@model.get_attribute(dict,key))['ids']
    # Sin cambios (ni siquiera «limpiar» lo de la otra PC) no abre operación.
    count=@model.operations.length
    assert store.change(add:['local-2'],remove:[],existing:%w[local-2])['noChanges']
    assert_equal count,@model.operations.length
  end

  def test_damaged_project_materials_are_never_overwritten
    store=PlanosSanto::ProjectMaterials.new(@model)
    dict=PlanosSanto::ProjectMaterials::DICTIONARY;key=PlanosSanto::ProjectMaterials::KEY
    @model.set_attribute(dict,key,'roto')
    error=assert_raises(PlanosSanto::ExportError) { store.change(add:['local-1'],remove:[],existing:%w[local-1]) }
    assert_match(/No se sobrescribi/,error.message)
    assert_equal 'roto',@model.get_attribute(dict,key);assert_empty @model.operations
  end
end
