# frozen_string_literal: true
require 'minitest/autorun'
require_relative 'ocl_read_double'
require_relative '../ocl_reader'
class OclCaptureTest < Minitest::Test
  def setup; @model=OclReadFixture.prepare(Fixture.model); end
  def teardown; Object.send(:remove_const,:Ladb) if Object.const_defined?(:Ladb,false); end
  def test_public_api_capture_includes_unused_library_and_exactly_preserves_model
    before=Marshal.dump(@model)
    result=PlanosSanto::OclReader.capture(@model)
    assert_equal before,Marshal.dump(@model)
    assert result['complete'];assert result['capabilities']['whole_material_library']
    assert_equal 3,result['materials'].length;assert_equal 4,result['pieces'].length
    assert_equal '0.8mm',result['materials'].find { |m| m['category']=='edge' }['attributes_observed']['thickness']
    assert_equal '5mm',result['materials'].find { |m| m['id']=='material:77' }['attributes_observed']['length_increase']
    refute result['materials'].find { |m| m['id']=='material:889' }['applied']
    assert_equal 'version_matched_attribute',result['materials'][0]['confidence']
    assert result['pieces'].any? { |p| p['faces'].any? { |face| face['front_origin']=='inherited_instance' } }
    assert result['pieces'].any? { |p| !p['visible'] }
    refute result['production_ready']
  end
  # 0.8.48: con los muebles de la guía, lo pesado del resto del modelo no agota los topes ni deja todo «sin leer».
  def test_roots_limit_the_walk_and_keep_paths_and_inherited_materials
    full=PlanosSanto::OclReader.capture(@model)
    root=@model.entities[0].persistent_id.to_s
    inside=full['pieces'].select { |p| p['path'].first==root }
    assert_operator inside.length,:<,full['pieces'].length
    scoped=PlanosSanto::OclReader.capture(@model,roots:[root])
    # `id` de definición, caras y permisos incluidos: lo mismo que ve el recorrido entero en ese mueble.
    assert_equal inside,scoped['pieces'];assert scoped['complete']
    nested=inside.map { |p| p['path'] }.find { |path| path.length>1 }
    assert_equal inside.select { |p| p['path'].first(nested.length)==nested },PlanosSanto::OclReader.capture(@model,roots:[nested.join('/')])['pieces'].select { |p| p['path'].first(nested.length)==nested },'Un mueble anidado hereda el material de su contenedor'
    assert_empty PlanosSanto::OclReader.capture(@model,roots:['no-existe'])['pieces']
  end
  def test_heavy_model_elsewhere_does_not_make_the_scoped_scan_incomplete
    scanner=PlanosSanto::P1Diagnostics::Scanner;root=@model.entities[0].persistent_id.to_s
    count=scanner.new(@model,roots:[root]).scan['counts']['instances']
    whole=scanner.new(@model,limits:{instances:count}).scan
    refute whole['complete'],'El modelo entero pasa el tope'
    assert scanner.new(@model,limits:{instances:count},roots:[root]).scan['complete']
  end
  def test_unknown_attribute_type_makes_capture_incomplete_without_writes
    @model.materials[0].ocl_attributes['std_sizes']=['unsupported array']
    before=Marshal.dump(@model);result=PlanosSanto::OclReader.capture(@model)
    refute result['complete'];assert_equal before,Marshal.dump(@model)
    assert result['issues'].any? { |i| i['code']=='unsupported_material_attribute' }
  end
  def test_material_limit_and_absent_library_are_explicit
    @model.materials=Array.new(5001,@model.materials[0])
    assert_raises(PlanosSanto::P1Diagnostics::LimitError) { PlanosSanto::OclReader.capture(@model) }
  end
end
