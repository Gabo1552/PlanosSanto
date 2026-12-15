# frozen_string_literal: true
# 0.8.40 El plano con la textura real: UV de las caras texturadas en la exportación y la imagen de cada textura.
# Dobles de la API, NO SketchUp: la escala de las UV heredadas (pulgadas ÷ tamaño de textura) queda a validar en SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require 'base64'
require_relative '../../sketchup/test/fake_api'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../texture_images'

module TextureDoubles
  Texture = Struct.new(:width, :height, :filename, :bytes) do
    attr_reader :writes
    def write(path, colorize = false)
      (@writes ||= []) << colorize
      return false if bytes.nil?
      File.binwrite(path, bytes)
      true
    end
  end
  UVQ = Struct.new(:x, :y, :z)
  # Face#mesh(1): the same points and polygons plus UVQ per point (1-based like the API).
  class UVMesh < Sketchup::Mesh
    attr_accessor :uvq
    def uv_at(index, front)
      raise 'front only' unless front
      uvq[index - 1]
    end
  end
  class Face < Sketchup::Face
    attr_reader :flags
    def initialize(points, normal, uvq)
      super(points, normal)
      @uv_mesh = UVMesh.new(@mesh.points, @mesh.polygons)
      @uv_mesh.uvq = uvq.map { |u, v, q| UVQ.new(u, v, q || 1.0) }
    end
    def mesh(flags = 0)
      (@flags ||= []) << flags
      flags.zero? ? super : @uv_mesh
    end
  end
  Materials = Struct.new(:list) do
    def each(&block)
      list.each(&block)
    end
  end
  Model = Struct.new(:materials)
end

class TextureExportTest < Minitest::Test
  SQUARE = [[0, 0, 0], [10, 0, 0], [10, 5, 0], [0, 5, 0]].freeze
  PNG = "\x89PNG\r\n\x1A\n#{'x' * 20}".b
  JPEG = "\xFF\xD8\xFF\xE0#{'y' * 20}".b

  def material(id, name, texture)
    Sketchup::Material.new(id, name, Sketchup::Color.new(120, 90, 60), 1.0, texture)
  end

  def face(uvq, normal = [0, 0, 1])
    TextureDoubles::Face.new(SQUARE, normal, uvq)
  end

  def test_own_texture_sends_texture_units_per_triangle_corner_divided_by_q
    f = face([[0, 0], [2, 0, 2], [1, 0.5], [0, 0.5]])
    f.material = material(5, 'Roble', TextureDoubles::Texture.new(20.0, 10.0))
    mesh = PlanosSanto::Exporter.new(nil).mesh_for([f], nil)
    assert_equal [1], f.flags
    assert_equal [[0.0, 0.0, 1.0, 0.0, 1.0, 0.5], [0.0, 0.0, 1.0, 0.5, 0.0, 0.5]], mesh['faceUVs']
    assert mesh['faceMaterials'][0]['front']['textured']
  end

  def test_inherited_texture_divides_inches_by_the_texture_size
    f = face([[0, 0], [10, 0], [10, 5], [0, 5]])
    oak = material(6, 'Roble', TextureDoubles::Texture.new(20.0, 10.0))
    mesh = PlanosSanto::Exporter.new(nil).mesh_for([f], oak)
    assert_equal [[0.0, 0.0, 0.5, 0.0, 0.5, 0.5], [0.0, 0.0, 0.5, 0.5, 0.0, 0.5]], mesh['faceUVs']
  end

  def test_reversed_winding_reverses_the_corners_with_the_triangle
    f = face([[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, -1])
    f.material = material(7, 'Roble', TextureDoubles::Texture.new(1.0, 1.0))
    mesh = PlanosSanto::Exporter.new(nil).mesh_for([f], nil)
    assert_equal [2, 1, 0], mesh['triangles'][0]
    assert_equal [1.0, 1.0, 1.0, 0.0, 0.0, 0.0], mesh['faceUVs'][0]
  end

  def test_color_only_faces_keep_the_previous_mesh_without_uv
    f = face([[0, 0], [1, 0], [1, 1], [0, 1]])
    f.material = material(8, 'Blanco', nil)
    mesh = PlanosSanto::Exporter.new(nil).mesh_for([f], material(9, 'Roble', TextureDoubles::Texture.new(1.0, 1.0)))
    assert_equal [0], f.flags, 'Un color propio tapa la textura heredada: no se piden UV'
    refute mesh.key?('faceUVs')
  end

  def test_paint_and_bounds_ask_for_geometry_only
    f = face([[0, 0], [1, 0], [1, 1], [0, 1]])
    f.material = material(12, 'Roble', TextureDoubles::Texture.new(1.0, 1.0))
    mesh = PlanosSanto::Exporter.new(nil).mesh_for([f], nil, with_uvs: false)
    assert_equal [0], f.flags
    refute mesh.key?('faceUVs')
  end

  def test_mixed_faces_send_nil_for_the_untextured_ones
    textured = face([[0, 0], [1, 0], [1, 1], [0, 1]])
    textured.material = material(10, 'Roble', TextureDoubles::Texture.new(1.0, 1.0))
    plain = face([[0, 0], [1, 0], [1, 1], [0, 1]])
    mesh = PlanosSanto::Exporter.new(nil).mesh_for([plain, textured], nil)
    assert_equal 4, mesh['faceUVs'].length
    assert_nil mesh['faceUVs'][0]
    refute_nil mesh['faceUVs'][2]
  end

  def test_unusable_uv_sends_nil_instead_of_a_wrong_mapping
    f = face([[0, 0], [1, 0, 0], [1, 1], [0, 1]])
    f.material = material(11, 'Roble', TextureDoubles::Texture.new(1.0, 1.0))
    mesh = PlanosSanto::Exporter.new(nil).mesh_for([f], nil)
    assert_nil mesh['faceUVs'][0]
    refute_nil mesh['faceUVs'][1]
  end

  def model(*materials)
    TextureDoubles::Model.new(TextureDoubles::Materials.new(materials))
  end

  def test_images_by_content_colorized_and_skipped_without_usable_image
    png = TextureDoubles::Texture.new(1, 1, 'C:/texturas/roble.png', PNG)
    jpeg = TextureDoubles::Texture.new(1, 1, 'C:/texturas/nogal.JPG', JPEG)
    tiff = TextureDoubles::Texture.new(1, 1, 'C:/texturas/raro.tif', "II*\x00rest".b)
    m = model(material(21, 'Roble', png), material(22, 'Nogal', jpeg), material(23, 'Raro', tiff), material(24, 'Blanco', nil))
    result = PlanosSanto::TextureImages.collect(m, %w[material-21 material-22 material-23 material-24 material-99 material-21])
    assert_equal %w[material-21 material-22], result['textures'].keys
    assert_equal({ 'mime' => 'image/png', 'data' => Base64.strict_encode64(PNG) }, result['textures']['material-21'])
    assert_equal 'image/jpeg', result['textures']['material-22']['mime']
    assert_equal %w[material-23 material-24 material-99], result['skipped']
    assert_equal [true], png.writes, 'Se pide la textura coloreada como la pinta SketchUp'
  end

  def test_rejects_malformed_requests_and_heavy_images
    m = model(material(31, 'Grande', TextureDoubles::Texture.new(1, 1, 'g.png', PNG + ('z' * PlanosSanto::TextureImages::MAX_BYTES))))
    assert_equal({ 'textures' => {}, 'skipped' => ['material-31'] }, PlanosSanto::TextureImages.collect(m, ['material-31']))
    [nil, 'material-31', ['../x'], [1], Array.new(201) { |i| "material-#{i}" }].each do |ids|
      assert_raises(PlanosSanto::ExportError) { PlanosSanto::TextureImages.collect(m, ids) }
    end
  end
end
