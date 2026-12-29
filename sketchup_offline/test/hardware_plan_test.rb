# frozen_string_literal: true
# 0.8.63: qué herrajes lleva la pieza tocada y dónde van (hardware_plan.rb). Los muebles SINTÉTICOS y lo esperado salen
# de la ventana (tests/herrajes-pincel-0863.test.ts): los dos cálculos tienen que dar lo mismo. No usa SketchUp.
require 'minitest/autorun'
require 'json'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../hardware_model'
require_relative '../hardware_plan'
class HardwarePlanTest < Minitest::Test
  P=PlanosSanto::HardwarePlan
  CASES=JSON.parse(File.read(File.expand_path('../../tests/fixtures/herrajes-pincel-0863.json',__dir__),encoding:'UTF-8')).freeze
  I=[1.0,0,0,0,0,1.0,0,0,0,0,1.0,0].freeze
  def box(id,name,size,at);{id:id,name:name,min:[0,0,0],max:size,matrix:I+at.map(&:to_f)+[1.0]};end
  def boxes(row);row['boxes'].map { |b| {id:b['id'],name:b['name'],min:b['min'],max:b['max'],matrix:b['matrix']} };end
  def assert_same(expected,actual,label)
    key=->(p) { [p['kind'],p['kind']=='runner' ? p['side'] : p['heightMm']] }
    a=expected.sort_by(&key);b=actual.sort_by(&key)
    assert_equal a.map { |p| p.slice('pieceId','kind','side','lengthMm','heightMm') },b.map { |p| p.slice('pieceId','kind','side','lengthMm','heightMm') },label
    a.zip(b).each { |x,y| x['matrix'].zip(y['matrix']).each { |m,n| assert_in_delta m,n,0.02,label } }
  end
  def test_every_door_and_drawer_gets_what_the_window_would_place
    CASES.each do |row|
      row['placements'].group_by { |p| p['pieceId'] }.each do |id,expected|
        kind=expected[0]['kind']=='hinge' ? 'door' : 'drawer'
        # Con el mueble de la guía y sin conocerlo: el frente y el lado salen solos.
        [row['furniture'],nil].each { |f| assert_same expected,P.build(kind,id,boxes(row),furniture:f)[:placements],"#{row['name']} #{id} #{f.inspect}" }
      end
    end
  end

  BODY=lambda { |t| [t.box('9/1','Lateral',[18,560,720],[0,0,0]),t.box('9/2','Lateral',[18,560,720],[582,0,0]),t.box('9/3','Fondo',[600,3,720],[0,560,0])] }
  def body;BODY.call(self);end
  def test_a_plain_name_is_enough_and_the_side_can_be_chosen
    leaf=box('9/4','Tablero',[596,18,716],[2,-18,2])
    plan=P.build('door','9/4',body+[leaf])
    assert_equal ['2 bisagras a la izquierda','9',true],plan.values_at(:text,:furniture,:held)
    right=P.build('door','9/4',body+[leaf],side:'right')
    assert_equal ['right'],right[:placements].map { |p| p['side'] }.uniq
    assert_equal [598.0],right[:placements].map { |p| p['matrix'][12] }.uniq
  end
  def test_the_guide_keeps_its_side_and_heights
    leaf=box('9/4','Puerta',[596,18,716],[2,-18,2]);saved={'9/4'=>{'pieceId'=>'9/4','side'=>'right','heights'=>[600,150]}}
    plan=P.build('door','9/4',body+[leaf],saved:saved,side:'left')
    assert_equal [['right',150],['right',600]],plan[:placements].map { |p| p.values_at('side','heightMm') }
    assert_match(/se cambia en Herrajes/,plan[:note])
    # Con otra cantidad de bisagras lo escrito ya no sirve.
    saved['9/4']['heights']=[100,300,600]
    assert_equal [110.0,606.0],P.build('door','9/4',body+[leaf],saved:saved)[:placements].map { |p| p['heightMm'] }
  end
  def test_a_door_of_several_pieces_is_one_door
    frame=[box('9/7/1','Larguero',[60,18,716],[2,-18,2]),box('9/7/2','Larguero',[60,18,716],[538,-18,2]),
           box('9/7/3','Travesaño',[476,18,60],[62,-18,2]),box('9/7/4','Travesaño',[476,18,60],[62,-18,658]),box('9/7/5','Panel',[476,6,596],[62,-12,62])]
    (1..5).each do |n|
      plan=P.build('door',"9/7/#{n}",body+frame)
      assert_equal 5,plan[:parts].length
      assert_equal 2,plan[:count]
      assert_includes %w[9/7/1 9/7/2],plan[:lead]
    end
    # Dos hojas enteras una al lado de la otra son dos puertas.
    pair=[box('9/7/1','Puerta',[297,18,716],[2,-18,2]),box('9/7/2','Puerta',[297,18,716],[299,-18,2])]
    assert_equal ['9/7/1'],P.build('door','9/7/1',body+pair)[:parts]
  end
  def test_sliding_gets_a_rail_above_and_below_across_the_opening
    leaf=box('9/4','Puerta corrediza',[300,18,680],[18,20,20])
    plan=P.build('sliding','9/4',body+[leaf])
    assert_equal 'Riel arriba y abajo de 564 mm',plan[:text]
    assert_equal [['top',564,[18.0,29.0,700.0]],['bottom',564,[18.0,29.0,10.0]]],plan[:placements].map { |p| [p['side'],p['lengthMm'],p['matrix'][12,3]] }
    # Por delante del cuerpo: a todo el ancho del mueble.
    front=P.build('sliding','9/4',body+[box('9/4','Hoja',[320,18,700],[0,-25,10])])
    assert_equal 600,front[:length]
    assert_match(/elegí Corrediza/,assert_raises(PlanosSanto::ExportError) { P.build('door','9/4',body+[leaf]) }.message)
  end
  def refused(kind,piece,others=body);assert_raises(PlanosSanto::ExportError) { P.build(kind,piece[:id],others+[piece]) }.message;end
  def test_what_cannot_have_hardware_says_why
    assert_equal P::LYING,refused('door',box('9/4','Estante',[564,500,18],[18,0,300]))
    assert_equal P::NO_SIDES,refused('drawer',box('9/4','Frente',[596,18,300],[2,-18,2]),[])
    assert_equal P::NOT_FLAT,refused('door',box('9/4','Pata',[40,50,400],[0,0,0]))
    short=[box('9/1','Lateral',[18,250,720],[0,0,0]),box('9/2','Lateral',[18,250,720],[582,0,0]),box('9/3','Fondo',[600,3,720],[0,250,0])]
    assert_match(/no entra una corredera de 300/,refused('drawer',box('9/4','Frente',[596,18,300],[2,-18,2]),short))
  end
  def test_a_loose_leaf_opens_toward_the_eye
    leaf=box('4','Puerta',[500,18,2000],[0,0,0])
    [[[0.0,-1.0,0.0],[0.0,18.0]],[[0.0,1.0,0.0],[500.0,0.0]]].each do |eye,origin|
      plan=P.build('door','4',[leaf],facing:eye)
      assert_equal origin,plan[:placements][0]['matrix'][12,2]
      assert_equal ['4',false],plan.values_at(:furniture,:held)
    end
  end
end
