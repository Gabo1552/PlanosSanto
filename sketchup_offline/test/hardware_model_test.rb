# frozen_string_literal: true
# Herrajes en 3D (0.8.37) con dobles mínimos de la API, propios de esta prueba: grupo por mueble en la raíz,
# etiqueta y atributos, conversión mm → pulgadas, definiciones reutilizadas, reemplazo, quitar, validación antes de
# escribir, aborto que deja el modelo como estaba y el exportador salteando los grupos de herrajes.
# Simulado: NO es SketchUp; las caras solo registran su normal y el empuje.
require 'minitest/autorun'
require 'json'
require 'time'
module Geom
  Point3d = Struct.new(:x, :y, :z) { def to_a; [x, y, z]; end }
  Vector3d = Struct.new(:x, :y, :z) { def to_a; [x, y, z]; end }
  class Transformation
    def initialize(values); @values = values; end
    def to_a; @values.dup; end
  end
end
module Sketchup
  Layer = Struct.new(:name)
  class Entity
    attr_accessor :parent
    def initialize(model); @model = model; @attributes = {}; @valid = true; end
    def get_attribute(dictionary, key, default = nil); @attributes.fetch([dictionary, key], default); end
    def set_attribute(dictionary, key, value); @attributes[[dictionary, key]] = value; end
    def valid?; @valid; end
    def valid=(value); @valid = value; end
    def erase!; @valid = false; parent.items.delete(self); true; end
  end
  class Face
    attr_reader :normal, :pushed
    def initialize(normal); @normal = Geom::Vector3d.new(*normal); end
    def reverse!; @normal = Geom::Vector3d.new(-@normal.x, -@normal.y, -@normal.z); self; end
    def pushpull(distance); @pushed = distance; end
  end
  class Entities
    attr_accessor :items
    def initialize(model); @model = model; @items = []; end
    def select(&block); @items.select(&block); end
    def add(entity); entity.parent = self; @items << entity; entity; end
    def add_group; add(Group.new(@model, ComponentDefinition.new(@model, 'Grupo'))); end
    def add_instance(definition, transformation)
      @model.fail!(:add_instance)
      add(ComponentInstance.new(@model, definition, transformation))
    end
    # Caras: abajo con la normal hacia -z (como SketchUp en el plano del suelo); círculo con la normal pedida.
    def add_face(*points)
      face = points.first.is_a?(Array) ? Face.new(points.first.first) : Face.new([0, 0, -1])
      @items << face
      face
    end
    def add_circle(center, normal, radius, segments)
      @model.circles << [center.to_a, radius, segments]
      [normal.to_a]
    end
  end
  class ComponentDefinition < Entity
    attr_accessor :name, :group_instances
    attr_reader :entities
    def initialize(model, name); super(model); @name = name; @entities = Entities.new(model); end
    # 0.8.46: definiciones de grupo con sus instancias, para buscar grupos de herrajes fuera de la raíz.
    def group?; !group_instances.nil?; end
    def instances; group_instances || []; end
  end
  class ComponentInstance < Entity
    attr_accessor :name, :layer, :persistent_id
    attr_reader :definition, :transformation
    def initialize(model, definition, transformation = nil); super(model); @definition = definition; @transformation = transformation; @name = ''; end
  end
  class Group < ComponentInstance
    def entities; definition.entities; end
  end
  class Layers
    def initialize; @items = {}; end
    def [](name); @items[name]; end
    def add(name); @items[name] ||= Layer.new(name); end
    def length; @items.length; end
  end
  class Definitions
    attr_accessor :items
    def initialize(model); @model = model; @items = []; end
    def find(&block); @items.find(&block); end
    def each(&block); @items.each(&block); end
    def add(name); ComponentDefinition.new(@model, name).tap { |definition| @items << definition }; end
  end
  class Model
    attr_reader :entities, :layers, :definitions, :operations, :circles
    attr_accessor :failing
    def initialize
      @entities = Entities.new(self); @layers = Layers.new; @definitions = Definitions.new(self); @operations = []; @circles = []; @attributes = {}
    end
    def get_attribute(dictionary, key); @attributes[[dictionary, key]]; end
    def set_attribute(dictionary, key, value); fail!(:set_attribute); @attributes[[dictionary, key]] = value; end
    def fail!(step); raise 'falla sintética' if failing == step; end
    def start_operation(name, _disable_ui)
      @operations << [:start, name]
      @snapshot = [@entities.items.dup, @definitions.items.dup, @entities.items.map(&:valid?), @attributes.dup]
      true
    end
    def commit_operation; @operations << [:commit]; true; end
    def abort_operation
      @operations << [:abort]
      @entities.items, @definitions.items, valid, @attributes = @snapshot
      @entities.items.zip(valid).each { |entity, flag| entity.valid = flag }
    end
  end
end
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../hardware_model'

class HardwareModelTest < Minitest::Test
  H = PlanosSanto::HardwareModel
  IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0].freeze
  def setup
    @model = Sketchup::Model.new
    leaf = ->(id) { { 'id' => id, 'name' => 'Pieza', 'mesh' => {}, 'children' => [] } }
    @document = { 'furniture' => [
      { 'id' => '101', 'name' => 'M01 Bajo mesada', 'children' => [leaf.call('101/1'), leaf.call('101/3')] },
      { 'id' => '202', 'name' => 'Placard', 'children' => [leaf.call('202/2')] }] }
    # 0.8.55: los muebles también están en el modelo: sin ellos, sus herrajes quedan huérfanos.
    @bajo, @placard = [101, 202].map { |pid| furniture_at(@model.entities, pid) }
  end
  def furniture_at(entities, pid)
    entities.add(Sketchup::ComponentInstance.new(@model, Sketchup::ComponentDefinition.new(@model, "Mueble #{pid}"))).tap { |entity| entity.persistent_id = pid }
  end
  def hinge_at(piece, side, z); { 'pieceId' => piece, 'kind' => 'hinge', 'side' => side, 'lengthMm' => nil, 'matrix' => IDENTITY + [3018.0, 0.0, z, 1] }; end
  def runner_at(piece, side, x); { 'pieceId' => piece, 'kind' => 'runner', 'side' => side, 'lengthMm' => 500, 'matrix' => [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, x, 0, 30, 1] }; end
  def request
    [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0), hinge_at('202/2', 'left', 2000.0)] },
     { 'id' => '101', 'placements' => [runner_at('101/3', 'left', 24.25), runner_at('101/3', 'right', 575.75)] }]
  end
  def hardware_groups; @model.entities.items.select { |entity| H.group?(entity) }; end

  def test_places_one_tagged_group_per_furniture_at_the_root_in_one_operation
    result = H.place(@model, @document, request)
    assert_equal 4, result['placed']
    assert_equal [[:start, 'Colocar herrajes'], [:commit]], @model.operations
    groups = hardware_groups
    assert_equal ['Herrajes · Placard', 'Herrajes · M01 Bajo mesada'], groups.map(&:name)
    assert groups.all? { |group| group.layer.name == 'Planos Santo · Herrajes' }
    assert_equal %w[202 101], groups.map { |group| group.get_attribute(H::DICTIONARY, 'furnitureId') }
    items = groups[0].entities.items
    assert_equal [['202/2', 'hinge', 'left']] * 2, items.map { |item| %w[pieceId kind side].map { |key| item.get_attribute(H::DICTIONARY, key) } }
    assert items.all? { |item| item.layer.name == 'Planos Santo · Herrajes' }
    # Traslación de mm a pulgadas; la rotación pasa igual.
    (IDENTITY + [3018 / 25.4, 0.0, 100 / 25.4, 1.0]).zip(items[0].transformation.to_a).each { |want, got| assert_in_delta want, got, 1e-9 }
    runners = groups[1].entities.items
    assert_equal [500, 500], runners.map { |item| item.get_attribute(H::DICTIONARY, 'lengthMm') }
    assert_equal [{ 'furnitureId' => '202', 'furnitureName' => 'Placard', 'hinges' => 2, 'runners' => 0, 'sides' => { '202/2' => 'left' } },
                  { 'furnitureId' => '101', 'furnitureName' => 'M01 Bajo mesada', 'hinges' => 0, 'runners' => 2, 'sides' => {}, 'specs' => { '101/3' => '' } }], result['status']
  end

  def test_one_definition_per_shape_and_length_with_its_own_solids
    H.place(@model, @document, request)
    assert_equal ['Planos Santo · Bisagra codo 0', 'Planos Santo · Corredera 500 mm'], @model.definitions.items.map(&:name)
    hinge, runner = @model.definitions.items
    # Bisagra: cazoleta (cilindro Ø35 hacia adentro de la puerta), brazo y base, cada uno en su grupo.
    assert_equal 3, hinge.entities.items.length
    cup = hinge.entities.items[0].entities.items[0]
    assert_equal [0, -1, 0], cup.normal.to_a
    assert_in_delta 12 / 25.4, cup.pushed, 1e-9
    assert_equal [[[22 / 25.4, 0.0, 0.0], 17.5 / 25.4, 24]], @model.circles
    arm = hinge.entities.items[1].entities.items[0]
    assert_equal [0, 0, 1], arm.normal.to_a
    assert_in_delta 16 / 25.4, arm.pushed, 1e-9
    assert_in_delta 35 / 25.4, runner.entities.items[0].entities.items[0].pushed, 1e-9
    # Colocar otra vez reutiliza las definiciones.
    H.place(@model, @document, request)
    assert_equal 2, @model.definitions.items.length
  end

  def test_placing_again_replaces_that_furniture_only
    H.place(@model, @document, request)
    first = hardware_groups
    H.place(@model, @document, [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'right', 500.0)] }])
    groups = hardware_groups
    refute first[0].valid?
    assert_same first[1], groups[0]
    assert_equal [{ '202/2' => 'right' }], H.status(@model).select { |row| row['furnitureId'] == '202' }.map { |row| row['sides'] }
    # Sin herrajes para un mueble: se quita su grupo y no se crea otro vacío.
    H.place(@model, @document, [{ 'id' => '202', 'placements' => [] }])
    assert_equal ['101'], hardware_groups.map { |group| group.get_attribute(H::DICTIONARY, 'furnitureId') }
  end

  # 0.8.61: la altura queda en cada bisagra; las dibujadas antes no la dicen y el estado no la inventa.
  def test_each_hinge_keeps_its_height_from_the_door_bottom
    placed = [100.0, 575.5].map { |height| hinge_at('202/2', 'left', height).merge('heightMm' => height) }
    status = H.place(@model, @document, [{ 'id' => '202', 'placements' => placed }])['status']
    assert_equal({ '202/2' => [100.0, 575.5] }, status[0]['heights'])
    refute H.place(@model, @document, [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0)] }])['status'][0].key?('heights')
    operations = @model.operations.length
    [-1, 10_001, '100', Float::NAN].each do |height|
      assert_raises(PlanosSanto::ExportError) { H.place(@model, @document, [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0).merge('heightMm' => height)] }]) }
    end
    assert_equal operations, @model.operations.length
  end

  def test_validates_everything_before_opening_the_operation
    bad = {
      'mueble que no está' => [{ 'id' => '999', 'placements' => [] }],
      'pieza de otro mueble' => [{ 'id' => '101', 'placements' => [hinge_at('202/2', 'left', 100.0)] }],
      'tipo desconocido' => [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0).merge('kind' => 'tirador')] }],
      'corredera sin largo' => [{ 'id' => '101', 'placements' => [runner_at('101/3', 'left', 0).merge('lengthMm' => nil)] }],
      'bisagra con largo' => [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0).merge('lengthMm' => 500)] }],
      'ejes no unitarios' => [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0).merge('matrix' => [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])] }],
      'ejes espejados' => [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0).merge('matrix' => [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])] }],
      'número no finito' => [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', Float::NAN)] }],
      'mueble repetido' => [{ 'id' => '202', 'placements' => [] }, { 'id' => '202', 'placements' => [] }],
      'demasiados' => [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'left', 100.0)] * 801 }],
      'vacío' => []
    }
    bad.each do |label, value|
      assert_raises(PlanosSanto::ExportError, label) { H.place(@model, @document, value) }
    end
    assert_empty @model.operations
    assert_equal [@bajo, @placard], @model.entities.items
    assert_raises(PlanosSanto::ExportError) { H.place(@model, nil, request) }
  end

  def test_a_failure_while_drawing_aborts_and_keeps_the_previous_hardware
    H.place(@model, @document, request)
    before = hardware_groups
    @model.failing = :add_instance
    error = assert_raises(PlanosSanto::ExportError) { H.place(@model, @document, request) }
    assert_includes error.message, 'El modelo quedó como estaba.'
    assert_equal [:abort], @model.operations.last
    assert_equal before, hardware_groups
    assert before.all?(&:valid?)
  end

  def test_remove_one_furniture_or_all_and_nothing_to_remove_opens_no_operation
    H.place(@model, @document, request)
    result = H.remove(@model, ['202'])
    assert_equal 2, result['removed']
    assert_equal ['101'], result['status'].map { |row| row['furnitureId'] }
    assert_equal [:start, 'Quitar herrajes'], @model.operations[-2]
    assert_equal 2, H.remove(@model)['removed']
    count = @model.operations.length
    assert_equal({ 'removed' => 0, 'status' => [] }, H.remove(@model))
    assert_equal count, @model.operations.length
    assert_raises(PlanosSanto::ExportError) { H.remove(@model, '202') }
  end

  # 0.8.55: herrajes dibujados de un mueble que ya no está: el estado lo dice y se quitan solos esos, de una vez.
  def test_hardware_of_a_deleted_furniture_is_marked_and_removed_in_one_operation
    H.place(@model, @document, request)
    refute H.status(@model).any? { |row| row.key?('orphan') }
    @placard.erase!
    assert_equal [['202', true], ['101', nil]], H.status(@model).map { |row| [row['furnitureId'], row['orphan']] }
    @model.operations.clear
    result = H.remove(@model, ['202'])
    assert_equal 2, result['removed']
    assert_equal ['101'], result['status'].map { |row| row['furnitureId'] }
    assert_equal [[:start, 'Quitar herrajes'], [:commit]], @model.operations
  end

  def test_a_furniture_inside_another_group_is_found_by_its_whole_path
    group = furniture_at(@model.entities, 7)
    inside = furniture_at(group.definition.entities, 303)
    assert H.furniture?(@model, '7/303')
    refute H.furniture?(@model, '303')
    refute H.furniture?(@model, '7/101')
    inside.erase!
    refute H.furniture?(@model, '7/303')
  end

  def test_the_exporter_skips_hardware_groups_but_keeps_furniture
    H.place(@model, @document, request)
    furniture = Sketchup::Group.new(@model, Sketchup::ComponentDefinition.new(@model, 'Bajo'))
    door = Sketchup::ComponentInstance.new(@model, Sketchup::ComponentDefinition.new(@model, 'Puerta'))
    exporter = PlanosSanto::Exporter.allocate
    assert_equal [furniture, door], exporter.containers(hardware_groups + [furniture, door])
    # Un componente con el diccionario (no un grupo de herrajes) sigue siendo un contenedor.
    door.set_attribute(H::DICTIONARY, 'role', 'group')
    assert_equal [door], exporter.containers([door])
  end

  # 0.8.39: lo elegido en Piezas por pieza (puerta, frente de cajón o ninguno), en un atributo del modelo.
  def test_roles_are_saved_in_the_model_in_one_operation_and_only_when_they_change
    assert_equal({}, H.roles(@model))
    assert_equal({ 'roles' => { '101/1' => 'door' } }, H.set_roles(@model, @document, ['101/1'], 'door'))
    assert_equal [[:start, 'Herrajes de una pieza'], [:commit]], @model.operations
    H.set_roles(@model, @document, %w[101/1 202/2], 'none')
    assert_equal({ '101/1' => 'none', '202/2' => 'none' }, H.roles(@model))
    count = @model.operations.length
    H.set_roles(@model, @document, ['202/2'], 'none')
    assert_equal count, @model.operations.length, 'Sin cambios no abre operación'
    assert_equal({ 'roles' => { '202/2' => 'none' } }, H.set_roles(@model, @document, ['101/1'], nil))
  end

  def test_roles_validate_before_writing_and_a_failure_keeps_the_previous_choice
    H.set_roles(@model, @document, ['101/1'], 'drawer')
    count = @model.operations.length
    { 'pieza ajena' => [['999/1'], 'door'], 'función desconocida' => [['101/1'], 'tirador'], 'sin piezas' => [[], 'door'],
      'no es lista' => ['101/1', 'door'] }.each do |label, (ids, role)|
      assert_raises(PlanosSanto::ExportError, label) { H.set_roles(@model, @document, ids, role) }
    end
    assert_equal count, @model.operations.length
    @model.failing = :set_attribute
    assert_raises(PlanosSanto::ExportError) { H.set_roles(@model, @document, ['101/3'], 'door') }
    assert_equal [:abort], @model.operations.last
    @model.failing = nil
    assert_equal({ '101/1' => 'drawer' }, H.roles(@model))
  end

  def test_damaged_roles_are_ignored
    @model.set_attribute(H::DICTIONARY, H::ROLES_KEY, '{roto')
    assert_equal({}, H.roles(@model))
    @model.set_attribute(H::DICTIONARY, H::ROLES_KEY, JSON.generate('101/1' => 'door', '101/3' => 'tirador', '101/4' => ['door']))
    assert_equal({ '101/1' => 'door' }, H.roles(@model))
  end

  # 0.8.46 (RB-17): lo que el operador agregó a mano dentro del grupo de herrajes no se borra al volver a colocar ni al
  # quitar; solo se borran los herrajes que dibujó la extensión (y el grupo, si queda vacío).
  def test_placing_again_or_removing_keeps_what_the_operator_added_to_the_group
    H.place(@model, @document, request)
    placard = hardware_groups.first
    screw = placard.entities.add(Sketchup::Entity.new(@model))
    H.place(@model, @document, [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'right', 500.0)] }])
    assert placard.valid?, 'El grupo con algo propio queda'
    assert_equal [screw], placard.entities.items, 'Solo se borraron los herrajes dibujados'
    rows = H.status(@model).select { |row| row['furnitureId'] == '202' }
    assert_equal [{ 'furnitureId' => '202', 'furnitureName' => 'Placard', 'hinges' => 1, 'runners' => 0, 'sides' => { '202/2' => 'right' } }], rows,
                 'Una sola fila por mueble aunque haya dos grupos'
    result = H.remove(@model, ['202'])
    assert_equal 1, result['removed']
    assert placard.valid?
    assert_equal [screw], placard.entities.items
    assert_equal [{ 'furnitureId' => '202', 'furnitureName' => 'Placard', 'hinges' => 0, 'runners' => 0, 'sides' => {} }],
                 result['status'].select { |row| row['furnitureId'] == '202' }, 'El grupo con lo propio sigue, sin herrajes colocados'
    count = @model.operations.length
    assert_equal 0, H.remove(@model, ['202'])['removed'], 'Un grupo con solo lo propio no se vuelve a quitar'
    assert_equal count, @model.operations.length
  end

  def test_hardware_groups_moved_inside_another_group_are_still_found
    H.place(@model, @document, request)
    placard = hardware_groups.first
    @model.entities.items.delete(placard)
    holder = @model.entities.add(Sketchup::Group.new(@model, Sketchup::ComponentDefinition.new(@model, 'Mueble del operador')))
    holder.entities.add(placard)
    placard.definition.group_instances = [placard]
    @model.definitions.items << placard.definition
    assert_equal %w[101 202], H.status(@model).map { |row| row['furnitureId'] }.sort
    H.place(@model, @document, [{ 'id' => '202', 'placements' => [hinge_at('202/2', 'right', 500.0)] }])
    refute placard.valid?, 'El grupo viejo, aunque esté adentro de otro, se reemplaza'
    assert_equal [{ '202/2' => 'right' }], H.status(@model).select { |row| row['furnitureId'] == '202' }.map { |row| row['sides'] }
  end

  # 0.8.62 «Colocar tocando»: solo lo de esa pieza; lo demás del mueble queda como estaba.
  def ids_of(group); group.entities.items.map { |item| item.get_attribute(H::DICTIONARY, 'pieceId') }; end

  def test_placing_one_piece_keeps_the_rest_of_its_furniture
    H.place(@model, @document, request)
    group = hardware_groups[1]
    result = H.place(@model, @document, [{ 'id' => '101', 'pieceIds' => ['101/1'], 'placements' => [hinge_at('101/1', 'left', 110.0), hinge_at('101/1', 'left', 600.0)] }])
    assert_equal 2, result['placed']
    assert_equal 2, hardware_groups.length, 'Va al mismo grupo del mueble'
    assert_equal ['101/3', '101/3', '101/1', '101/1'], ids_of(group)
    runners = group.entities.items.first(2)
    # Otra vez la misma pieza, del otro lado: se reemplaza lo suyo y nada más.
    H.place(@model, @document, [{ 'id' => '101', 'pieceIds' => ['101/1'], 'placements' => [hinge_at('101/1', 'right', 110.0)] }])
    assert_equal ['101/3', '101/3', '101/1'], ids_of(group)
    assert_equal runners, group.entities.items.first(2)
    row = H.status(@model).find { |entry| entry['furnitureId'] == '101' }
    assert_equal [1, 2, { '101/1' => 'right' }], row.values_at('hinges', 'runners', 'sides')
    assert_equal 3, @model.operations.count { |operation| operation[0] == :start }, 'Una operación por pieza'
  end

  def test_the_first_piece_creates_the_group_and_no_empty_group_is_left
    H.place(@model, @document, [{ 'id' => '202', 'pieceIds' => ['202/2'], 'placements' => [hinge_at('202/2', 'left', 100.0)] }])
    assert_equal ['Herrajes · Placard'], hardware_groups.map(&:name)
    # Metido en otro grupo, sus coordenadas ya no son las del modelo: lo nuevo va a un grupo de la raíz y el viejo, vacío, se va.
    old = hardware_groups.first
    @model.entities.items.delete(old)
    holder = @model.entities.add(Sketchup::Group.new(@model, Sketchup::ComponentDefinition.new(@model, 'Grupo del operador')))
    holder.entities.add(old)
    old.definition.group_instances = [old]
    @model.definitions.items << old.definition
    H.place(@model, @document, [{ 'id' => '202', 'pieceIds' => ['202/2'], 'placements' => [hinge_at('202/2', 'right', 100.0)] }])
    refute old.valid?
    assert_equal [['202/2']], hardware_groups.map { |group| ids_of(group) }
  end

  def test_one_piece_is_validated_before_writing
    other = [hinge_at('101/1', 'left', 100.0)]
    [[], ['202/2'], ['101/3'], '101/1'].each do |only|
      assert_raises(PlanosSanto::ExportError) { H.place(@model, @document, [{ 'id' => '101', 'pieceIds' => only, 'placements' => other }]) }
    end
    assert_empty @model.operations
  end

  # 0.8.63: lo que pone la herramienta Herrajes convive con «Colocar en el modelo».
  def rail_at(piece, side); { 'pieceId' => piece, 'kind' => 'rail', 'side' => side, 'lengthMm' => 564, 'matrix' => IDENTITY + [18.0, 0.0, side == 'top' ? 700.0 : 10.0, 1] }; end
  def test_placing_from_the_window_keeps_rails_and_replaces_what_the_tool_put_under_another_group
    H.brush(@model, id: '101', name: 'M01', placements: [rail_at('101/1', 'top'), rail_at('101/1', 'bottom')], parts: ['101/1'], roles: { '101/1' => 'sliding' })
    H.brush(@model, id: '101/3', name: 'Módulo', placements: [hinge_at('101/3', 'left', 90.0)], parts: ['101/3'], roles: { '101/3' => 'door' })
    assert_equal({ '101/1' => 'sliding', '101/3' => 'door' }, H.roles(@model))
    result = H.place(@model, @document, [{ 'id' => '101', 'placements' => [runner_at('101/3', 'left', 24.25), runner_at('101/3', 'right', 575.75)] }])
    assert_equal [['101', 0, 2, 2]], result['status'].map { |row| row.values_at('furnitureId', 'hinges', 'runners', 'rails') }
    assert_equal 1, @model.definitions.items.count { |item| item.name == 'Planos Santo · Riel 564 mm' }
    # Quitar del mueble saca también lo de adentro.
    H.brush(@model, id: '101/3', name: 'Módulo', placements: [hinge_at('101/3', 'left', 90.0)], parts: ['101/3'], roles: {})
    assert_equal 3, H.remove(@model, ['101'])['removed']
    assert_empty hardware_groups
  end

  # 0.9.3: la ventana ya calcula los rieles: los que manda reemplazan a los dibujados antes, uno por hoja.
  def test_the_rails_of_the_window_replace_the_ones_drawn_per_leaf
    H.brush(@model, id: '101', name: 'M01', placements: [rail_at('101/1', 'top'), rail_at('101/1', 'bottom')], parts: ['101/1'], roles: { '101/1' => 'sliding' })
    assert_equal({ '101/1' => '' }, H.status(@model)[0]['specs'], 'Los de antes no dicen cómo son')
    long = %w[top bottom].map { |side| rail_at('101/3', side).merge('lengthMm' => 1764.5, 'type' => 'office', 'widthMm' => 40, 'spec' => 'riel office 1764,5 40') }
    row = H.place(@model, @document, [{ 'id' => '101', 'placements' => long }])['status'][0]
    assert_equal [2, { '101/3' => 'riel office 1764,5 40' }], row.values_at('rails', 'specs')
    assert_equal [[[0.0, -20.0, 0.0], [1764.5, 20.0, 26.5]]], H.solids('rail', 1764.5, 'office', 40)
    assert_equal [[[0.0, -9.0, 0.0], [564.0, 9.0, 10.0]]], H.solids('rail', 564)
    [{ 'type' => 'otra' }, { 'widthMm' => 1 }, { 'widthMm' => '40' }].each { |bad| assert_raises(PlanosSanto::ExportError) { H.place(@model, @document, [{ 'id' => '101', 'placements' => [long[0].merge(bad)] }]) } }
    assert_equal({ '101/3' => { 'rail' => 'office' } }, H.set_setups(@model, @document, { '101/3' => { 'rail' => 'office' } })['setups'])
    assert_raises(PlanosSanto::ExportError) { H.set_setups(@model, @document, { '101/3' => { 'rail' => 'otra' } }) }
  end

  def test_the_tool_validates_before_writing
    before = @model.operations.length
    [rail_at('101/1', 'left'), rail_at('101/9', 'top'), rail_at('101/1', 'top').merge('lengthMm' => H::RAIL_MAX + 1), hinge_at('101/1', 'bottom', 5.0),
     rail_at('101/1', 'top').merge('type' => 'hidden'), rail_at('101/1', 'left').merge('kind' => 'piston', 'lengthMm' => 50)].each do |bad|
      assert_raises(PlanosSanto::ExportError) { H.brush(@model, id: '101', name: 'M01', placements: [bad], parts: ['101/1'], roles: {}) }
    end
    @model.set_attribute(H::DICTIONARY, H::ROLES_KEY, '{dañado')
    assert_match(/No se sobrescribieron/, assert_raises(PlanosSanto::ExportError) { H.brush(@model, id: '101', name: 'M01', placements: [rail_at('101/1', 'top')], parts: ['101/1'], roles: { '101/1' => 'sliding' }) }.message)
    assert_equal before, @model.operations.length
    assert_empty hardware_groups
  end

  # 0.8.65: cierre, tipo y alturas elegidos en la ventana.
  def test_setups_are_merged_validated_and_written_once
    result = H.set_setups(@model, @document, { '101/3' => { 'close' => 'soft', 'runner' => 'hidden' } })
    assert_equal({ '101/3' => { 'close' => 'soft', 'runner' => 'hidden' } }, result['setups'])
    before = @model.operations.length
    H.set_setups(@model, @document, { '101/3' => { 'close' => 'soft' } })
    assert_equal before, @model.operations.length, 'Sin cambios no abre operación'
    [{}, nil, { '101/3' => 1 }, { '101/3' => { 'close' => 'x' } }, { '101/3' => { 'height' => -1 } }, { '101/3' => { 'codo' => 5 } }, { '101/3' => { 'codo' => '9' } }, { '101/3' => { 'force' => 90 } }, { '101/3' => { 'force' => 80.0 } }, { '101/3' => { 'otro' => 1 } }, { '101/3' => { 'pistonAt' => [1] } }, { 'no' => { 'close' => 'soft' } }].each do |bad|
      assert_raises(PlanosSanto::ExportError, bad.inspect) { H.set_setups(@model, @document, bad) }
    end
    assert_equal before, @model.operations.length
    assert_equal({}, H.set_setups(@model, @document, { '101/3' => { 'close' => nil, 'runner' => nil } })['setups'])
  end

  # 0.8.66: cada codo tiene su forma; el 0 es el de siempre y no se guarda.
  def test_each_elbow_is_another_shape_and_is_read_back
    hinges = [hinge_at('202/2', 'left', 100.0), hinge_at('202/2', 'left', 500.0).merge('codo' => 9)]
    status = H.place(@model, @document, [{ 'id' => '202', 'placements' => hinges }])['status']
    assert_equal({ '202/2' => 9 }, status[0]['codos'])
    assert_equal ['Planos Santo · Bisagra codo 0', 'Planos Santo · Bisagra codo 9'], @model.definitions.items.map(&:name)
    assert_equal [18.0, 9.0, 0.0], [0, 9, 18].map { |codo| H.hinge_boxes(codo).last[0][0] }
    [hinges[0].merge('codo' => 0), hinges[0].merge('codo' => 12), rail_at('101/1', 'left').merge('codo' => 9)].each do |bad|
      assert_raises(PlanosSanto::ExportError) { H.place(@model, @document, [{ 'id' => '202', 'placements' => [bad] }]) }
    end
  end

  # 0.9.3: tiradores y cerraduras: formas propias, color con un material propio y una fila de estado que solo aparece si hay.
  Paint = Struct.new(:name, :color, :attributes) do
    def get_attribute(dictionary, key, default = nil); (attributes || {}).fetch([dictionary, key], default); end
    def set_attribute(dictionary, key, value); (self.attributes ||= {})[[dictionary, key]] = value; end
  end
  def handle_at(piece, type, centers = 128); { 'pieceId' => piece, 'kind' => 'handle', 'side' => 'right', 'lengthMm' => centers, 'type' => type, 'spec' => "#{centers} #{type} 30 x 592", 'matrix' => IDENTITY + [30.0, -18.0, 592.0, 1] }; end
  def lock_at(piece); { 'pieceId' => piece, 'kind' => 'lock', 'side' => 'center', 'lengthMm' => nil, 'spec' => '30 x 358', 'matrix' => IDENTITY + [30.0, -18.0, 358.0, 1] }; end
  def test_handles_and_locks_are_drawn_with_their_own_shape_and_color
    paints = []; paints.define_singleton_method(:add) { |name| Paint.new(name).tap { |paint| push(paint) } }
    @model.define_singleton_method(:materials) { paints }
    Sketchup::ComponentInstance.class_eval { attr_accessor :material } unless Sketchup::ComponentInstance.method_defined?(:material=)
    Sketchup.const_set(:Color, Struct.new(:red, :green, :blue)) unless Sketchup.const_defined?(:Color)
    list = [handle_at('101/1', 'negro'), handle_at('101/3', 'negro', 0), lock_at('101/1')]
    status = H.place(@model, @document, [{ 'id' => '101', 'placements' => list }])['status'][0]
    assert_equal [2, 1, { '101/1' => '128 negro 30 x 592', '101/3' => '0 negro 30 x 592' }, { '101/1' => '30 x 358' }], status.values_at('handles', 'locks', 'handleSpecs', 'lockSpecs')
    assert_equal ['Planos Santo · Tirador 128 mm', 'Planos Santo · Tirador botón', 'Planos Santo · Cerradura'], @model.definitions.items.map(&:name)
    assert_equal [3, 1, 1], @model.definitions.items.map { |item| item.entities.items.length }
    assert_equal ['Planos Santo · Tirador negro'], paints.map(&:name)
    H.place(@model, @document, [{ 'id' => '101', 'placements' => [handle_at('101/1', 'aluminio'), handle_at('101/3', 'negro')] }])
    assert_equal ['Planos Santo · Tirador negro', 'Planos Santo · Tirador aluminio'], paints.map(&:name)
    assert_equal 3, @model.definitions.items.length, 'La forma se comparte entre colores'
    [handle_at('101/1', nil), handle_at('101/1', 'rojo'), handle_at('101/1', 'negro', nil), handle_at('101/1', 'negro', 5000), lock_at('101/1').merge('type' => 'negro')].each do |bad|
      assert_raises(PlanosSanto::ExportError, bad.inspect) { H.place(@model, @document, [{ 'id' => '101', 'placements' => [bad] }]) }
    end
  end
  def test_handle_and_lock_setups_are_validated
    good = { 'handle' => 'bottom', 'lock' => 350.5 }
    assert_equal({ '101/3' => good }, H.set_setups(@model, @document, { '101/3' => good })['setups'])
    # 0.9.4: «Sin tirador» por pieza, desde la ventana: queda en el modelo y vuelve al leerlo.
    assert_equal({ '101/3' => good.merge('handle' => 'none') }, H.set_setups(@model, @document, { '101/3' => { 'handle' => 'none' } })['setups'])
    assert_equal({ '101/3' => good.merge('handle' => 'none') }, H.setups(@model))
    [{ 'handle' => 'medio' }, { 'handle' => -1 }, { 'handle' => true }, { 'lock' => false }, { 'lock' => 'si' }].each { |bad| assert_raises(PlanosSanto::ExportError, bad.inspect) { H.set_setups(@model, @document, { '101/3' => bad }) } }
  end

  def test_rails_go_away_when_the_leaf_is_no_longer_sliding
    place = -> { H.place(@model, @document, [{ 'id' => '101', 'placements' => [hinge_at('101/3', 'left', 90.0)] }])['status'].sum { |row| row['rails'].to_i } }
    H.brush(@model, id: '101', name: 'M01', placements: [rail_at('101/1', 'top')], parts: ['101/1'], roles: { '101/1' => 'sliding' })
    assert_equal 1, place.call
    H.set_roles(@model, @document, ['101/1'], 'door')
    assert_equal 0, place.call
  end

  # ---- 0.9.3: LED.
  def led_at(piece, side = 'bottom', length = 864.0); { 'pieceId' => piece, 'kind' => 'led', 'side' => side, 'lengthMm' => length, 'matrix' => IDENTITY + [18.0, 40.0, 300.0, 1] }; end
  def light(piece, *placements); H.light(@model, id: '101', name: 'M01', placements: placements, piece: piece); end
  def leds; H.status(@model).flat_map { |row| row['leds'] || [] }.map { |row| row.values_at('pieceId', 'side', 'lengthMm') }; end

  def test_led_is_drawn_read_back_and_replaced_by_face_in_one_operation
    light('101/1', led_at('101/1', 'bottom', 400.0), led_at('101/1', 'bottom', 300.0))
    assert_equal [[:start, 'Perfil LED'], [:commit]], @model.operations
    light('101/1', led_at('101/1', 'top'))
    assert_equal [['101/1', 'bottom', 300.0], ['101/1', 'bottom', 400.0], ['101/1', 'top', 864.0]], leds.sort
    light('101/1', led_at('101/1'))
    assert_equal [['101/1', 'bottom', 864.0], ['101/1', 'top', 864.0]], leds.sort
    assert_equal 1, hardware_groups.length
    assert_equal [], H.roles(@model).to_a, 'No dice nada de sus otros herrajes'
    assert_includes @model.definitions.items.map(&:name), 'Planos Santo · Perfil LED 864 mm'
    # 17 de ancho por 8 de alto, con el difusor aparte.
    assert_equal [[[0.0, -8.5, 0.0], [864.0, 8.5, 6.0]], [[0.0, -6.5, 6.0], [864.0, 6.5, 8.0]]], H.solids('led', 864.0)
    [led_at('101/1', 'left'), led_at('101/1', 'top', 20.0), led_at('101/3'), rail_at('101/1', 'top')].each do |bad|
      assert_raises(PlanosSanto::ExportError) { light('101/1', bad) }
    end
  end

  def test_led_survives_placing_everything_and_the_other_hardware_survives_removing_it
    light('101/1', led_at('101/1')); light('101/9', led_at('101/9'))
    H.place(@model, @document, request)
    assert_equal [['101/1', 'bottom', 864.0]], leds, 'El de una pieza que ya no está se va'
    H.brush(@model, id: '101', name: 'M01', placements: [hinge_at('101/1', 'left', 90.0)], parts: ['101/1'], roles: { '101/1' => 'door' })
    assert_equal 1, leds.length
    count = @model.operations.length
    result = H.unlight(@model, ['101/1'])
    assert_equal 1, result['removed']; assert_empty leds
    assert_equal 1, result['status'].find { |row| row['furnitureId'] == '101' }['hinges']
    assert_equal count + 2, @model.operations.length
    assert_equal 0, H.unlight(@model, ['101/1'])['removed']; assert_equal count + 2, @model.operations.length
    [nil, [], [3]].each { |bad| assert_raises(PlanosSanto::ExportError) { H.unlight(@model, bad) } }
  end

  # Los rieles los calcula la ventana y se cambian al colocar; el LED de la misma pieza queda, también con la herramienta.
  def test_new_rails_replace_the_old_ones_and_keep_the_led
    light('101/1', led_at('101/1'))
    count = -> { H.status(@model).sum { |row| row['rails'].to_i } }
    2.times do
      H.place(@model, @document, [{ 'id' => '101', 'placements' => [rail_at('101/1', 'top'), rail_at('101/1', 'bottom')] }])
      assert_equal [2, 1], [count.call, leds.length]
    end
    H.brush(@model, id: '101', name: 'Bajo', placements: [rail_at('101/1', 'top')], parts: ['101/1'], roles: {}, rails: ['101/1', '101/2'])
    assert_equal [1, 1], [count.call, leds.length]
  end

  def test_removing_the_furniture_hardware_takes_the_led_too
    light('101/1', led_at('101/1'))
    assert_equal 1, H.remove(@model, ['101'])['removed']; assert_empty leds
  end
end
