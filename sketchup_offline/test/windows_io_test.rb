# frozen_string_literal: true
require 'minitest/autorun'
require 'minitest/mock'
require 'tmpdir'
require 'fileutils'
module PlanosSanto
  class ExportError < StandardError; end unless const_defined?(:ExportError, false)
end
require_relative '../catalog_store'

# Windows opens files in text mode unless told otherwise: every "\n" written
# becomes "\r\n". A backup verified by hash then never matches (0.8.14 native:
# «No se pudo verificar la copia de seguridad»). These checks read the product
# source, because the Linux suite cannot reproduce the translation itself.
class WindowsIoTest < Minitest::Test
  SOURCES = Dir[File.expand_path('../*.rb', __dir__)].freeze

  # No endless def: this suite also runs on Ruby 2.7 (SketchUp 2022).
  def lines_of(path)
    File.read(path, encoding: 'UTF-8').lines
  end

  def test_every_file_opened_for_writing_is_binary
    offenders = SOURCES.flat_map do |path|
      lines_of(path).each_with_index.filter_map do |line, index|
        next unless line.include?('File.open(') && line.include?('File::WRONLY')
        window = lines_of(path)[index, 3].join
        "#{File.basename(path)}:#{index + 1}" unless line.include?('File::BINARY') || window.include?('binmode')
      end
    end
    assert_empty offenders
  end

  def test_every_tempfile_that_receives_bytes_is_binary
    offenders = SOURCES.flat_map do |path|
      lines = lines_of(path)
      lines.each_with_index.filter_map do |line, index|
        next unless line.include?('Tempfile.create(')
        block = lines[index + 1, 2].join
        next unless block.include?('.write(')
        "#{File.basename(path)}:#{index + 1}" unless block.include?('binmode')
      end
    end
    assert_empty offenders
  end

  def test_no_text_mode_file_write
    offenders = SOURCES.flat_map do |path|
      lines_of(path).each_with_index.filter_map { |line, index| "#{File.basename(path)}:#{index + 1}" if line.match?(/\bFile\.write\(/) }
    end
    assert_empty offenders
  end

  # RB-17: un log que se agrega línea por línea también va en binario ('ab'), no en texto ('a').
  def test_no_text_mode_append_or_write
    offenders = SOURCES.flat_map do |path|
      lines_of(path).each_with_index.filter_map { |line, index| "#{File.basename(path)}:#{index + 1}" if line.match?(/File\.open\([^)]*,\s*'[aw]\+?'\s*\)/) }
    end
    assert_empty offenders
  end
end

# 0.8.46 (RB-16): Ruby 2.7 (SketchUp 2022) en Windows entrega ENV, Dir.home y Dir.tmpdir en la codificación local.
# Acá se simulan esas cadenas (Windows-1252 y CP850) con un usuario «José»; NO es Windows real.
class AccentedPathsTest < Minitest::Test
  F = PlanosSanto::LocalFiles

  def setup
    @root = Dir.mktmpdir
    @home = File.join(@root, 'Usuario José')
    Dir.mkdir(@home)
  end

  def teardown
    FileUtils.remove_entry(@root)
  end

  def local(text, encoding = Encoding::Windows_1252)
    text.encode(encoding)
  end

  def test_paths_in_the_windows_code_page_become_utf8
    assert_equal 'C:\\Users\\José\\AppData', F.utf8(local('C:\\Users\\José\\AppData'))
    assert_equal Encoding::UTF_8, F.utf8(local('C:\\Users\\José')).encoding
    assert_equal 'C:\\Users\\Íñigo', F.utf8(local('C:\\Users\\Íñigo', Encoding::IBM850))
    # Bytes de Windows marcados como UTF-8 (o binarios) se leen con la página de códigos.
    assert_equal 'C:\\Users\\José', F.utf8(local('C:\\Users\\José').force_encoding(Encoding::UTF_8))
    assert_equal 'C:\\Users\\José', F.utf8('C:\\Users\\José'.b)
    assert_equal 'C:\\Users\\José', F.utf8('C:\\Users\\José')
    assert_nil F.utf8(nil)
    original = 'C:\\Users\\José'.freeze
    F.utf8(original)
    assert original.frozen?, 'No cambia la cadena que recibe'
  end

  def test_the_data_folder_from_localappdata_joins_with_utf8_text
    value = local(File.join(@home, 'AppData', 'Local'))
    directory = with_env('LOCALAPPDATA' => value) { PlanosSanto::CatalogStore.default_directory }
    assert_equal Encoding::UTF_8, directory.encoding
    assert_equal File.join(@home, 'AppData', 'Local', 'PlanosSanto'), directory
    # Sin pasar a UTF-8, unir con un nombre acentuado falla como en SketchUp 2022.
    assert_raises(Encoding::CompatibilityError) { File.join(value, 'Biblioteca ñ') }
    File.join(directory, 'Biblioteca ñ')
  end

  def test_the_catalog_writes_in_the_accented_folder_given_in_the_code_page
    store = PlanosSanto::CatalogStore.new(directory: local(@home))
    assert_equal @home, store.directory
    store.export(File.join(@home, 'biblioteca.json'))
    assert File.file?(File.join(@home, 'biblioteca.json')), 'Escribe en «Usuario José», no en otra carpeta con bytes de Windows'
  end

  def test_temporary_folder_is_utf8
    folder = Dir.stub(:tmpdir, local(@home)) { F.tmpdir }
    assert_equal @home, folder
    Tempfile.create(['.planos-photo-', '.png'], folder) { |file| assert file.path.start_with?(@home) }
  end

  def test_a_json_in_utf8_with_bom_reads_the_same_whatever_the_default_encoding
    path = File.join(@home, 'catálogo.json')
    File.binwrite(path, "\xEF\xBB\xBF".b + '{"name":"Melamina Blanco ñandú"}'.b)
    previous = Encoding.default_external
    begin
      silence { Encoding.default_external = Encoding::Windows_1252 }
      text = F.read_utf8(local(path))
    ensure
      silence { Encoding.default_external = previous }
    end
    assert_equal Encoding::UTF_8, text.encoding
    assert_equal({ 'name' => 'Melamina Blanco ñandú' }, JSON.parse(text))
    File.binwrite(path, 'Jos'.b + "\xE9".b)
    error = assert_raises(PlanosSanto::ExportError) { F.read_utf8(path) }
    assert_equal '«catálogo.json» no está en UTF-8. Guardalo como UTF-8 y probá de nuevo.', error.message
  end

  # RB-15 sin UI.messagebox (no pasa en SketchUp): nunca reemplaza, usa el primer nombre libre.
  def test_without_a_question_an_existing_file_is_never_replaced
    File.binwrite(File.join(@home, 'plano.pdf'), 'a')
    File.binwrite(File.join(@home, 'plano (2).pdf'), 'b')
    assert_equal File.join(@home, 'plano (3).pdf'), F.export_target(local(File.join(@home, 'plano')), '.pdf')
    assert_equal File.join(@home, 'otro.pdf'), F.export_target(File.join(@home, 'otro'), '.pdf')
    assert_equal File.join(@home, 'Cocina.json'), F.export_target(File.join(@home, 'Cocina.json'), '.obra.json', also: ['.json'])
    assert_equal File.join(@home, 'Cocina.obra.json'), F.export_target(File.join(@home, 'Cocina'), '.obra.json', also: ['.json'])
    target = F.write_atomic('nuevo'.b, F.export_target(File.join(@home, 'plano'), '.pdf'), '.pdf')
    assert_equal 'nuevo', File.binread(target)
    assert_equal 'a', File.binread(File.join(@home, 'plano.pdf'))
  end

  private

  def with_env(values)
    previous = values.keys.to_h { |key| [key, ENV[key]] }
    values.each { |key, value| ENV[key] = value }
    yield
  ensure
    previous.each { |key, value| ENV[key] = value }
  end

  def silence
    verbose = $VERBOSE
    $VERBOSE = nil
    yield
  ensure
    $VERBOSE = verbose
  end

end
