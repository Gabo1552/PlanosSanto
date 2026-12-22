# frozen_string_literal: true
# 0.8.46 «robustez», rendimiento y tamaño: RB-04 (tope de apariciones), RB-10 (huella del modelo), RB-11 (costos
# evitables), RB-13 (texturas) y RB-14 (copias de seguridad). Dobles de la API y modelos sintéticos: NO es SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require 'fileutils'
require 'json'
require_relative 'names_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../names'
require_relative '../model_watch'
require_relative '../texture_images'
require_relative '../catalog_store'
require_relative '../material_library'

module Rendimiento0846
  # Caja de x × y × z pulgadas con seis caras (como Fixture.board_definition).
  def self.box(name, guid, x, y, z)
    v = [[0,0,0],[x,0,0],[x,y,0],[0,y,0],[0,0,z],[x,0,z],[x,y,z],[0,y,z]]
    faces = [[[0,3,2,1],[0,0,-1]],[[4,5,6,7],[0,0,1]],[[0,1,5,4],[0,-1,0]],[[3,7,6,2],[0,1,0]],[[0,4,7,3],[-1,0,0]],[[1,2,6,5],[1,0,0]]]
            .map { |ids, n| Sketchup::Face.new(ids.map { |i| v[i] }, n) }
    Sketchup::Definition.new(name, guid, faces)
  end

  # Un mueble de `pieces` piezas y `screws` tornillos sueltos en la raíz, fuera del mueble (la cocina con tornillería
  # copiada uno por uno del hallazgo RB-04). Los ids persistentes son únicos.
  def self.model(pieces: 40, screws: 6_000, inside: false)
    board = box('Tablero', 'tablero', 24.0, 16.0, 0.75)
    screw = box('Tornillo 4x30', 'tornillo', 0.16, 0.16, 1.2)
    parts = Array.new(pieces) { |i| Sketchup::ComponentInstance.new(100 + i, "Pieza #{i + 1}", board, Geom::Transformation.translation(0, 0, i)) }
    furniture = Sketchup::Group.new(1, 'Bajo Mesada', Sketchup::Definition.new('Mueble', 'mueble', parts))
    loose = Array.new(screws) { |i| Sketchup::ComponentInstance.new(100_000 + i, '', screw, Geom::Transformation.translation(40 + (i % 100), i / 100, 0)) }
    roots = inside ? [furniture, Sketchup::Group.new(2, 'Tornillería', Sketchup::Definition.new('Tornillería', 'tornilleria', loose))] : [furniture, *loose]
    NamingModelDouble.new(Sketchup::Model.new(roots, 'rendimiento-0846', 'Modelo sintético de rendimiento', ''))
  end

  def self.seconds
    start = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    yield
    Process.clock_gettime(Process::CLOCK_MONOTONIC) - start
  end

  def self.with_const(owner, name, value)
    old = owner.const_get(name)
    owner.send(:remove_const, name); owner.const_set(name, value)
    yield
  ensure
    owner.send(:remove_const, name); owner.const_set(name, old)
  end
end

# RB-04: el tope global de 5.000 apariciones dejaba sin pincel (NameManager#inventory en cada clic) y sin Piezas
# (análisis + inventario) a un modelo con tornillería fuera del mueble.
class TopeDeAparicionesTest < Minitest::Test
  def test_six_thousand_screws_outside_the_furniture_no_longer_block_painting_or_naming
    model = Rendimiento0846.model
    manager = PlanosSanto::NameManager.new(model)
    light = manager.inventory(geometry: false)
    assert_equal 1 + 40 + 6_000, light[:index].length
    assert_equal 'piece', light[:index]['1/100']['role'], 'La pieza del mueble se encuentra como antes'
    full = manager.inventory(geometry: true)
    refute_nil full[:signature], 'El plan con firma (vista previa con token) también pasa'
    preview = manager.preview('1')
    assert_equal 40, preview['pieceCount']
    refute preview['blocked'], preview['blockers'].inspect
  end

  def test_the_analysis_accepts_the_same_model_and_documents_only_the_furniture
    model = Rendimiento0846.model(inside: true)
    tree = PlanosSanto::Exporter.new(model).tree
    assert_equal %w[1 2], tree['roots'].map { |root| root['id'] }
    document = PlanosSanto::Exporter.new(model).document(tree, ['1'])
    count = 0
    PlanosSanto::Exporter.each_node(document['furniture']) { |node| count += 1 if node['mesh'] }
    assert_equal 40, count
  end

  def test_whatever_can_be_analyzed_can_be_inventoried
    assert_operator PlanosSanto::Exporter::MAX_NODES, :<=, PlanosSanto::NameManager::MAX_OCCURRENCES
    assert_operator PlanosSanto::Exporter::MAX_NODES, :>, 5_000
  end

  def test_over_the_occurrence_cap_the_message_says_what_to_do
    model = Rendimiento0846.model(screws: 300)
    Rendimiento0846.with_const(PlanosSanto::NameManager, :MAX_OCCURRENCES, 200) do
      error = assert_raises(PlanosSanto::ExportError) { PlanosSanto::NameManager.new(model).inventory(geometry: false) }
      assert_match(/más de 200 apariciones de grupos y componentes/, error.message)
      assert_match(/Agrupá las copias repetidas/, error.message)
    end
    Rendimiento0846.with_const(PlanosSanto::Exporter, :MAX_NODES, 200) do
      error = assert_raises(PlanosSanto::ExportError) { PlanosSanto::Exporter.new(model).tree }
      assert_match(/Agrupá las copias repetidas/, error.message)
    end
  end

  def test_the_time_budget_stops_the_walk_with_a_clear_message_instead_of_hanging
    model = Rendimiento0846.model(screws: 600)
    Rendimiento0846.with_const(PlanosSanto::NameManager, :WALK_SECONDS, -1.0) do
      error = assert_raises(PlanosSanto::ExportError) { PlanosSanto::NameManager.new(model).inventory(geometry: false) }
      assert_match(/se detuvo para no colgar SketchUp/, error.message)
    end
  end

  def test_each_definition_is_split_into_faces_and_children_once_per_walk
    model = Rendimiento0846.model(screws: 2_000)
    reads = Hash.new(0)
    counter = Module.new do
      define_method(:entities_of) { |entity| reads[entity.definition.guid] += 1; super(entity) }
    end
    manager = PlanosSanto::NameManager.new(model)
    manager.instance_variable_get(:@reader).singleton_class.prepend(counter)
    manager.inventory(geometry: false)
    assert_equal({ 'mueble' => 1, 'tablero' => 1, 'tornillo' => 1 }, reads, 'Antes: una vez por aparición (2.041 lecturas)')
  end

  def test_the_occurrence_details_are_unchanged_by_the_per_definition_split
    model = NamesFixture.model
    index = PlanosSanto::NameManager.new(model).inventory[:index]
    assert_equal %w[1 1/11 1/13 1/13/12 2 2/21], index.keys.sort
    assert_equal %w[container piece container piece container piece], index.keys.sort.map { |id| index[id]['role'] }
  end
end

# RB-10: la huella cuenta caras y contenedores (no aristas), la espera se adapta a lo que tarda y cada cambio suma
# una generación aunque el aviso esté suspendido.
class HuellaDelModeloTest < Minitest::Test
  Timers = Struct.new(:started) do
    def start_timer(seconds, _repeat, &_block);started << seconds;started.length;end
    def stop_timer(_id);end
  end
  class Target
    attr_reader :observers
    def initialize;@observers = [];end
    def add_observer(observer);@observers << observer;true;end
    def remove_observer(observer);@observers.delete(observer);true;end
    def each;end
  end
  class WatchedModel < Target
    attr_reader :selection, :materials, :layers
    def initialize(layers: true);super();@selection = Target.new;@materials = Target.new;@layers = layers ? Target.new : nil;end
  end

  def watch(model = WatchedModel.new)
    @timers = Timers.new([])
    PlanosSanto::ModelWatch.new(model, on_change: ->(_kinds) {}, timers: @timers).attach
  end

  def test_every_model_or_material_change_counts_even_while_the_window_is_writing
    model = WatchedModel.new
    w = watch(model)
    token = w.cache_token
    refute_nil token
    model.selection.observers[0].onSelectionBulkChange(nil)
    assert_equal token, w.cache_token, 'Elegir no cambia el modelo'
    w.acknowledge
    w.suppress { model.observers[0].onTransactionCommit(model) }
    refute_equal token, w.cache_token, 'Una escritura de la propia ventana también cuenta'
    assert_empty w.pending_kinds, 'pero no dispara la revisión del análisis'
    token = w.cache_token
    model.materials.observers[0].onMaterialChange(nil, nil)
    refute_equal token, w.cache_token
    token = w.cache_token
    model.layers.observers[0].onLayerChanged(nil, nil)
    refute_equal token, w.cache_token, 'Mostrar u ocultar una etiqueta'
    assert_equal %w[materials model], w.pending_kinds
  end

  def test_no_cache_token_without_an_observer_on_the_model_or_after_detaching
    plain = Object.new
    w = PlanosSanto::ModelWatch.new(plain, on_change: ->(_kinds) {}, timers: Timers.new([])).attach
    assert w.attached?
    assert_nil w.cache_token, 'Sin observador del modelo no se puede saber si cambió'
    model = WatchedModel.new
    w = watch(model)
    first = w.cache_token
    w.detach
    assert_nil w.cache_token
    refute_equal first, watch(model).cache_token, 'Otro observador, otra identidad'
  end

  def test_undo_and_redo_are_reported_apart_from_a_plain_commit
    model = WatchedModel.new
    w = watch(model)
    model.observers[0].onTransactionCommit(model)
    assert_equal ['model'], w.pending_kinds
    model.observers[0].onTransactionUndo(model)
    assert_equal %w[model undo], w.pending_kinds
    w.acknowledge
    model.materials.observers[0].onMaterialUndoRedo(nil, nil)
    assert_equal %w[materials undo], w.pending_kinds
  end

  def test_the_wait_grows_with_the_cost_of_the_last_fingerprint_within_bounds
    model = WatchedModel.new
    w = watch(model)
    w.cost = 0.01
    model.observers[0].onTransactionCommit(model)
    w.cost = 0.5
    model.observers[0].onTransactionCommit(model)
    w.cost = 30
    model.observers[0].onTransactionCommit(model)
    w.cost = Float::NAN
    model.observers[0].onTransactionCommit(model)
    assert_equal [0.3, 2.0, 3.0, 0.3], @timers.started
  end

  # Edges are skipped without counting: a heavy imported appliance no longer overflows (an overflowed fingerprint
  # never matches, so the analysis looked stale after every click).
  def test_edges_do_not_count_toward_the_fingerprint_limit
    edge = Class.new { def material;nil;end }
    face = Class.new(Sketchup::Face) do
      def initialize;end
      def material;nil;end
      def back_material;nil;end
      def hidden?;false;end
      def area;1.0;end
      def vertices;[1, 2, 3];end
    end
    items = Array.new(60_000) { edge.new } + [face.new]
    entities = Struct.new(:items) { def each(&block);items.each(&block);end }.new(items)
    model = Struct.new(:entities).new(entities)
    first = PlanosSanto::ModelWatch.fingerprint(model)
    assert_equal first, PlanosSanto::ModelWatch.fingerprint(model), 'Sin desborde: la huella se repite'
  end
end

# RB-11: el exportador describe cada material una vez por malla, no una por triángulo; mismo JSON.
class CostosEvitablesTest < Minitest::Test
  def test_material_description_once_per_material_and_mesh_with_the_same_result
    definition = Rendimiento0846.box('Tablero', 'tablero', 24.0, 16.0, 0.75)
    jade = Sketchup::Material.new(77, 'Jade', Sketchup::Color.new(20, 150, 100), 1.0, nil)
    definition.entities[0].material = jade
    exporter = PlanosSanto::Exporter.new(nil)
    calls = 0
    exporter.define_singleton_method(:material) { |value| calls += 1; super(value) }
    mesh = exporter.mesh_for(definition.entities, nil)
    assert_equal 2, calls, 'Jade y «sin material» (nil), no 2 × 12 triángulos'
    expected = 12.times.map { |i| { 'front' => i < 2 ? PlanosSanto::Exporter.new(nil).material(jade) : nil, 'back' => nil } }
    assert_equal JSON.generate(expected), JSON.generate(mesh['faceMaterials'])
  end
end

# RB-13: primero el tamaño en píxeles; lo grande se achica antes de escribir y lo enorme ni se lee.
class TexturasTest < Minitest::Test
  PNG = "\x89PNG\r\n\x1A\n".b
  JPEG = "\xFF\xD8\xFF\xE0".b
  # ImageRep doble: guarda los píxeles y «escribe» un PNG o JPEG con un encabezado propio (no codifica).
  class ImageRep
    attr_reader :width, :height, :bits_per_pixel, :row_padding, :data
    class << self;attr_accessor :saved;end
    def initialize(width = 0, height = 0, bits = 32, padding = 0, data = ''.b)
      @width = width; @height = height; @bits_per_pixel = bits; @row_padding = padding; @data = data
    end
    def set_data(width, height, bits, padding, data);@width = width;@height = height;@bits_per_pixel = bits;@row_padding = padding;@data = data;end
    def save_file(path)
      (self.class.saved ||= []) << [File.extname(path), width, height]
      head = File.extname(path) == '.png' ? TexturasTest::PNG : TexturasTest::JPEG
      File.binwrite(path, head + [width, height].pack('NN') + data)
      true
    end
  end
  class Texture
    attr_reader :image_width, :image_height, :filename, :writes, :reps
    def initialize(width, height, filename = 'foto.jpg', rep: true, bits: 32)
      @image_width = width; @image_height = height; @filename = filename; @writes = 0; @reps = 0; @rep = rep; @bits = bits
    end
    def write(path, _colorize = false)
      @writes += 1
      File.binwrite(path, (File.extname(path) == '.png' ? PNG : JPEG) + ('x' * 64))
      true
    end
    def image_rep(_colorize = false)
      raise NoMethodError, 'sin ImageRep' unless @rep
      @reps += 1
      size = @bits / 8
      ImageRep.new(image_width, image_height, @bits, 0, ("\x01\x02\x03\x04".b * (image_width * image_height * size / 4 + 1)).byteslice(0, image_width * image_height * size))
    end
  end
  Materials = Struct.new(:list) { def each(&block);list.each(&block);end }

  def setup
    Sketchup.const_set(:ImageRep, ImageRep) unless Sketchup.const_defined?(:ImageRep, false)
    ImageRep.saved = []
  end

  def model(*textures)
    Struct.new(:materials).new(Materials.new(textures.each_with_index.map { |texture, i| Sketchup::Material.new(500 + i, "M#{i}", Sketchup::Color.new(1, 2, 3), 1.0, texture) }))
  end

  def ids(count);Array.new(count) { |i| "material-#{500 + i}" };end

  def test_a_4k_photo_is_shrunk_to_1024_before_anything_is_written
    photo = Texture.new(4096, 3072)
    result = PlanosSanto::TextureImages.collect(model(photo), ids(1))
    assert_equal 0, photo.writes, 'Nunca se escribe la 4K completa'
    assert_equal [['.jpg', 1024, 768]], ImageRep.saved
    assert_equal 'image/jpeg', result['textures']['material-500']['mime']
    bytes = Base64.strict_decode64(result['textures']['material-500']['data'])
    assert_operator bytes.bytesize, :<, 1024 * 768 * 4 + 64
  end

  def test_small_images_are_written_as_before_and_png_keeps_png_when_shrunk
    small = Texture.new(1024, 512, 'veta.png')
    wide = Texture.new(3000, 100, 'canto.png', bits: 24)
    result = PlanosSanto::TextureImages.collect(model(small, wide), ids(2))
    assert_equal [1, 0], [small.writes, wide.writes]
    assert_equal [['.png', 1024, 34]], ImageRep.saved
    assert_equal %w[image/png image/png], result['textures'].values.map { |t| t['mime'] }
  end

  def test_huge_images_are_not_even_read_and_without_image_rep_only_medium_ones_are_written_whole
    huge = Texture.new(8000, 6000)
    medium = Texture.new(2000, 2000, 'foto.jpg', rep: false)
    big = Texture.new(3000, 3000, 'foto.jpg', rep: false)
    result = PlanosSanto::TextureImages.collect(model(huge, medium, big), ids(3))
    assert_equal [0, 0], [huge.reps, huge.writes], '48 MP: queda con su color sin leer píxeles'
    assert_equal 1, medium.writes, 'Sin ImageRep, 2000 × 2000 se escribe como antes'
    assert_equal 0, big.writes, 'Sin ImageRep, 3000 × 3000 queda con su color'
    assert_equal %w[material-500 material-502], result['skipped']
  end

  def test_once_the_total_is_spent_the_remaining_textures_are_not_read
    textures = Array.new(6) { Texture.new(512, 512) }
    quarter = PlanosSanto::TextureImages::MAX_TOTAL / 4
    textures.each { |t| t.define_singleton_method(:write) { |path, _c = false| @writes += 1; File.binwrite(path, JPEG + ('x' * (quarter - JPEG.bytesize))); true } }
    result = PlanosSanto::TextureImages.collect(model(*textures), ids(6))
    assert_equal 4, result['textures'].length
    assert_equal [1, 1, 1, 1, 0, 0], textures.map(&:writes), 'Con el total completo, la quinta y la sexta ni se escriben'
    assert_equal %w[material-504 material-505], result['skipped']
  end

  def test_nearest_pixel_reduction_keeps_rows_and_columns_in_order
    # 4 × 2 pixels of 32 bits, 4 padding bytes at the end of each row: row 0 = 0 1 2 3, row 1 = 4 5 6 7.
    rep = ImageRep.new(4, 2, 32, 4, [0, 1, 2, 3].pack('V4') + ("\0" * 4) + [4, 5, 6, 7].pack('V4') + ("\0" * 4))
    texture = Object.new
    texture.define_singleton_method(:image_rep) { |_c = false| rep }
    Dir.mktmpdir do |dir|
      bytes = PlanosSanto::TextureImages.downscaled(texture, File.join(dir, 'chica.png'), side: 2)
      assert_equal [2, 1], bytes.byteslice(8, 8).unpack('NN')
      assert_equal [0, 2], bytes.byteslice(16, 8).unpack('V*'), 'Fila 0, columnas 0 y 2 (con 4 bytes de relleno por fila)'
    end
  end
end

# RB-14: copias de seguridad acotadas por tipo, nunca la más reciente.
class CopiasDeSeguridadTest < Minitest::Test
  def setup
    @dir = Dir.mktmpdir
    @backups = File.join(@dir, 'backups')
    FileUtils.mkdir_p(@backups)
    @now = Time.now
  end
  def teardown;FileUtils.remove_entry(@dir);end

  def copy(name, age_days)
    path = File.join(@backups, name)
    File.binwrite(path, '{}')
    time = @now - age_days * 86_400
    File.utime(time, time, path)
    path
  end

  def names;Dir.children(@backups).sort;end

  def test_keeps_the_newest_twenty_per_kind_plus_the_recent_ones_and_nothing_else_is_touched
    old = Array.new(30) { |i| copy(format('catalog-%d-%06x.json', i, i), 100 - i) } # 71 to 100 days
    recent = Array.new(25) { |i| copy(format('material-states-%016x.json', i), i * 0.1) } # all within 14 days
    premigration = copy('catalog-v2-premigracion-4-abcdef.json', 400)
    foreign = copy('mis-notas.json', 400)
    temporary = copy('.catalog-9-abcdef.json.tmp', 400)
    removed = PlanosSanto::CatalogStore.prune_backups(@dir, now: @now)
    assert_equal 10, removed
    kept = old.select { |path| File.exist?(path) }
    assert_equal old.last(20), kept, 'Las 20 más nuevas del catálogo; las 10 más viejas se borran'
    assert recent.all? { |path| File.exist?(path) }, 'Las de los últimos 14 días quedan (hasta 100)'
    assert [premigration, foreign, temporary].all? { |path| File.exist?(path) }, 'Premigración, archivos ajenos y temporales nunca se tocan'
  end

  def test_the_most_recent_copy_survives_even_when_everything_is_old_and_the_cap_applies_to_recent_ones
    Array.new(3) { |i| copy(format('maderera-profiles-%d-%06x.json', i, i), 500 - i) }
    Array.new(120) { |i| copy(format('material-assets-%016x.json', i), 1 + i * 0.01) }
    PlanosSanto::CatalogStore.prune_backups(@dir, now: @now)
    assert_equal 3, names.count { |n| n.start_with?('maderera-profiles-') }, 'Menos de 20: ninguna se borra'
    assets = names.select { |n| n.start_with?('material-assets-') }
    assert_equal 100, assets.length, 'Recientes, pero nunca más de 100 por tipo'
    assert_includes assets, format('material-assets-%016x.json', 0), 'La más reciente queda siempre'
  end

  def test_symlinks_are_never_followed_or_deleted
    target_dir = Dir.mktmpdir
    begin
      outside = File.join(target_dir, 'importante.json')
      File.binwrite(outside, 'no borrar')
      Array.new(25) { |i| copy(format('catalog-%d-%06x.json', i, i), 100 - i) }
      link = File.join(@backups, 'catalog-0-ffffff.json')
      File.symlink(outside, link)
      PlanosSanto::CatalogStore.prune_backups(@dir, now: @now)
      assert File.symlink?(link)
      assert_equal 'no borrar', File.binread(outside)
    ensure
      FileUtils.remove_entry(target_dir)
    end
  end

  # Copies of a month ago, older the lower their revision (catalog-<revision>-<hex>.json).
  def age_catalog_copies
    Dir[File.join(@backups, 'catalog-*.json')].each do |path|
      time = @now - 30 * 86_400 + File.basename(path)[/\Acatalog-(\d+)-/, 1].to_i
      File.utime(time, time, path)
    end
  end

  def test_saving_the_library_many_times_keeps_the_backups_bounded
    store = PlanosSanto::CatalogStore.new(directory: @dir)
    revision = store.read['revision']
    item = store.new_item('Melamina', 'sheet')
    26.times do |i|
      revision = store.save([item.merge('name' => "Melamina #{i}")], revision)['revision']
      age_catalog_copies
    end
    copies = Dir[File.join(@backups, 'catalog-*.json')].map { |path| File.basename(path)[/\Acatalog-(\d+)-/, 1].to_i }.sort
    # Revisions 0 to 25: the first save had nothing to copy, so 25 copies (1 to 25); the 20 newest stay.
    assert_equal (6..25).to_a, copies
    assert_equal 'Melamina 25', store.read['items'][0]['name']
  end

  def test_a_copy_that_cannot_be_deleted_never_breaks_a_save
    store = PlanosSanto::CatalogStore.new(directory: @dir)
    revision = store.read['revision']
    item = store.new_item('Melamina', 'sheet')
    22.times { |i| revision = store.save([item.merge('name' => "Melamina #{i}")], revision)['revision']; age_catalog_copies }
    before = Dir[File.join(@backups, 'catalog-*.json')].length
    File.stub(:delete, ->(*_paths) { raise Errno::EACCES, 'copia abierta en otro programa' }) do
      revision = store.save([item.merge('name' => 'Melamina final')], revision)['revision']
    end
    assert_equal 'Melamina final', store.read['items'][0]['name']
    assert_equal before + 1, Dir[File.join(@backups, 'catalog-*.json')].length, 'Nada se borró y el guardado siguió'
  end
end
