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
    key=->(p) { [p['kind'],%w[runner piston rail].include?(p['kind']) ? p['side'] : p['heightMm'] || p['matrix'][12,3].map { |n| n.round(1) }].flatten }
    a=expected.sort_by(&key);b=actual.sort_by(&key)
    assert_equal a.map { |p| p.slice('pieceId','kind','side','lengthMm','heightMm','codo','type','spec','widthMm') },b.map { |p| p.slice('pieceId','kind','side','lengthMm','heightMm','codo','type','spec','widthMm') },label
    a.zip(b).each { |x,y| x['matrix'].zip(y['matrix']).each { |m,n| assert_in_delta m,n,0.02,label } }
  end
  def test_every_door_and_drawer_gets_what_the_window_would_place
    CASES.each do |row|
      row['placements'].group_by { |p| p['pieceId'] }.each do |id,expected|
        setups=row['setups'] || {}
        # 0.9.3: el mismo par se toque la hoja que se toque.
        if expected[0]['kind']=='rail'
          own=row['rails'].find { |rail| rail['ids'].include?(id) }
          own['ids'].product([row['furniture'],nil]).each do |leaf,f|
            plan=P.build('sliding',leaf,boxes(row),furniture:f,setups:setups);label="#{row['name']} #{leaf} #{f.inspect}"
            assert_same expected,plan[:placements],label
            assert_equal own.values_at('ids','issues'),plan.values_at(:replaces,:issues),label
          end
          next
        end
        kind=expected[0]['kind']=='runner' ? 'drawer' : (setups[id] || {})['lift'] ? 'piston' : 'door'
        # Con el mueble de la guía y sin conocerlo: el frente y el lado salen solos.
        [row['furniture'],nil].each { |f| assert_same expected,P.build(kind,id,boxes(row),furniture:f,setups:setups)[:placements],"#{row['name']} #{id} #{f.inspect}" }
        assert_equal row['issues'][id],P.build(kind,id,boxes(row),furniture:row['furniture'],setups:setups)[:issues],"#{row['name']} #{id}" if row['issues'] && kind=='drawer'
      end
    end
  end

  # 0.9.4: puertas de atrás y de costado: la ventana las coloca donde la herramienta (tests/hoja-agujeros-094.test.ts).
  TURNED_CASES=JSON.parse(File.read(File.expand_path('../../tests/fixtures/puertas-atras-094.json',__dir__),encoding:'UTF-8')).freeze
  def test_doors_that_face_the_back_or_a_side_go_where_the_window_puts_them
    TURNED_CASES.each do |row|
      row['placements'].group_by { |p| p['pieceId'] }.each do |id,expected|
        kind=(row['setups'][id] || {})['lift'] ? 'piston' : 'door'
        [row['furniture'],nil].each { |f| assert_same expected,P.build(kind,id,boxes(row),furniture:f,setups:row['setups'])[:placements],"#{row['name']} #{id} #{f.inspect}" }
      end
    end
  end

  # 0.9.3: tiradores y cerraduras, con los muebles y lo esperado de tests/tiradores-093.test.ts.
  FRONT_CASES=JSON.parse(File.read(File.expand_path('../../tests/fixtures/tiradores-093.json',__dir__),encoding:'UTF-8')).freeze
  def test_handles_and_locks_go_where_the_window_puts_them
    FRONT_CASES.each do |row|
      setups=row['setups']
      row['placements'].group_by { |p| p['pieceId'] }.each do |id,expected|
        kinds=expected.map { |p| p['kind'] };own=setups[id] || {}
        choice={'handle'=>own['handle'] || 'auto','lock'=>own['lock']}.compact
        fronts={centers:row['centers'],color:row['color'],names:{row['furniture']=>row['furnitureName']},handle:own['handle']!='none',with:kinds}
        [row['furniture'],nil].each do |f|
          assert_same expected,P.build(kinds[0],id,boxes(row),furniture:f,setups:setups,choice:choice,fronts:fronts)[:placements],"#{row['name']} #{id} #{f.inspect}"
        end
      end
      # 0.9.4: la hoja del medio y la pieza donde no entra no lo llevan solas: la primera, a pedido y con aviso; la otra, nunca.
      (row['noHandle'] || {}).each do |id,why|
        fronts={centers:row['centers'],color:row['color'],names:{row['furniture']=>row['furnitureName']},handle:true};label="#{row['name']} #{id}"
        assert_equal ['lock'],P.build('lock',id,boxes(row),furniture:row['furniture'],setups:setups,fronts:fronts)[:placements].map { |p| p['kind'] },label
        ask=lambda { P.build('handle',id,boxes(row),furniture:row['furniture'],setups:setups,choice:{'handle'=>'auto'},fronts:fronts) }
        if why=='middle'
          plan=ask.call;assert_equal ['handle'],plan[:placements].map { |p| p['kind'] },label;assert_match(/hoja del medio/,plan[:note],label);assert_equal 'auto',plan[:setup]['handle']
        else assert_match(/no entra en 1[24]0 mm: elegí uno más corto/,assert_raises(PlanosSanto::ExportError,label) { ask.call }.message)
        end
      end
    end
  end

  BODY=lambda { |t| [t.box('9/1','Lateral',[18,560,720],[0,0,0]),t.box('9/2','Lateral',[18,560,720],[582,0,0]),t.box('9/3','Fondo',[600,3,720],[0,560,0])] }
  def body;BODY.call(self);end
  def test_a_plain_name_is_enough_and_the_side_can_be_chosen
    leaf=box('9/4','Tablero',[596,18,716],[2,-18,2])
    plan=P.build('door','9/4',body+[leaf])
    assert_equal ['2 bisagras codo 0 a la izquierda','9',true],plan.values_at(:text,:furniture,:held)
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
  # 0.9.3: antes, del ancho de cada hoja; ahora, un par por hueco, de lateral a lateral, contra el techo y sobre el piso.
  ENDS=lambda { |t| [t.box('9/90','Piso',[564,560,18],[18,0,0]),t.box('9/91','Techo',[564,560,18],[18,0,702])] }
  def test_sliding_gets_the_rails_of_the_whole_opening
    leaf=box('9/4','Puerta corrediza',[300,18,620],[18,20,50])
    plan=P.build('sliding','9/4',body+ENDS.call(self)+[leaf])
    assert_equal ['Riel arriba y abajo de 564 mm, de placard',nil,{'rail'=>'closet'}],plan.values_at(:text,:note,:setup)
    assert_equal [['top',564,[18.0,29.0,672.0]],['bottom',564,[18.0,29.0,18.0]]],plan[:placements].map { |p| [p['side'],p['lengthMm'],p['matrix'][12,3]] }
    office=P.build('sliding','9/4',body+ENDS.call(self)+[leaf],setups:{'9/4'=>{'rail'=>'office'}})
    assert_equal [675.5,'office'],[office[:placements][0]['matrix'][14],office[:placements][0]['type']]
    assert_equal 'closet',P.build('sliding','9/4',body+ENDS.call(self)+[leaf],setups:{'9/4'=>{'rail'=>'office'}},choice:{'rail'=>'closet'})[:setup]['rail']
    # Sin techo ni piso, en los cantos de la hoja y dicho; por delante del cuerpo, tampoco hay laterales.
    bare=P.build('sliding','9/4',body+[leaf])
    assert_equal ['No encontré el techo: el riel de arriba va en el canto de la hoja.',[670.0,20.0]],[bare[:note],bare[:placements].map { |p| p['matrix'][14] }]
    front=P.build('sliding','9/4',body+[box('9/4','Hoja',[320,18,700],[0,-25,10])])
    assert_equal [320,0.0,3],[front[:length],front[:placements][0]['matrix'][12],front[:issues].length]
    assert_match(/elegí Corrediza/,assert_raises(PlanosSanto::ExportError) { P.build('door','9/4',body+[leaf]) }.message)
  end
  # 0.9.4: los mismos nombres que tests/rieles-094.test.ts.
  def test_drawn_rails_are_told_apart_from_boards
    ['Riel superior','RIEL INF','Rieles','Carril de abajo','Placard M01 Riel inferior','Riel M01 sup','Riel piso'].each { |name| assert P.rail_name?(name),name }
    ['Travesaño riel','Cenefa para riel','Listón del riel','Zócalo riel','Riel telescópico','Riel de cortina','Placard con riel M01 Techo','Techo','',nil].each { |name| refute P.rail_name?(name),name.inspect }
  end
  # 0.8.64: dos o tres hojas, sueltas o juntas en un grupo, cerradas o abiertas. 0.9.3: un solo par para todas, que las cubre.
  def test_two_or_three_sliding_leaves_share_one_pair_of_rails
    [2,3].each do |count|
      width=(564+(count-1)*30)/count
      ['9/','9/8/'].each do |group|
        ['Puerta corrediza','Hoja'].each do |name|
          [0,18].each do |gap| # 0: las hojas se tocan
            leaves=lambda { |step| Array.new(count) { |i| box("#{group}5#{i}",name,[width,18,620],[18+i*step,(i.odd? ? 38+gap : 20),50]) } }
            [leaves.call(width-30),leaves.call(40)].each do |list|
              rails=list.map { |leaf| P.build('sliding',leaf[:id],body+ENDS.call(self)+list) }
              label="#{count} hojas, #{group}#{name}, luz #{gap}"
              assert_equal [1]*count,rails.map { |r| r[:parts].length },label
              assert_equal 1,rails.map { |r| r[:placements] }.uniq.length,label
              assert_equal [["#{group}50",564,36.0+gap]]*2,rails[0][:placements].map { |p| p.values_at('pieceId','lengthMm','widthMm') },label
              assert_equal [['9',list.map { |leaf| leaf[:id] },[]]],rails.map { |r| r.values_at(:furniture,:replaces,:issues) }.uniq,label
            end
          end
        end
      end
    end
    # Dos placas pegadas siguen siendo una sola hoja.
    thick=[box('9/8/1','Placa',[400,18,680],[18,20,20]),box('9/8/2','Placa',[400,18,680],[18,38,20])]
    assert_equal [2,564,36.0],P.build('sliding','9/8/1',body+thick).then { |r| [r[:parts].length,r[:length],r[:placements][0]['widthMm']] }
    assert_match(/no sirve para un riel/,refused('sliding',box('9/4','Hoja',[90,18,680],[18,20,20]),[box('9/2','Lateral',[18,560,720],[112,0,0])]))
  end
  # 0.8.66: codo según cuánto tapa la puerta del lateral, y según el lado elegido.
  def test_the_elbow_follows_the_overlay
    door=lambda { |x,width,y=-18,**rest| P.build('door','9/4',body+[box('9/4','Puerta',[width,18,700],[x,y,2])],**rest) }
    assert_equal [0,9,18,nil],[door.call(2,596),door.call(12,576),door.call(20,560,2),door.call(20,560)].map { |plan| plan[:codo] }
    assert_equal ['2 bisagras codo 9 a la izquierda',[9]],door.call(12,576).then { |plan| [plan[:text],plan[:placements].map { |p| p['codo'] }.uniq] }
    refute door.call(2,596)[:placements].any? { |p| p.key?('codo') && p['codo'] }
    # Media solapa a la izquierda, solapada a la derecha.
    assert_equal [9,0],%w[left right].map { |side| door.call(12,586,side:side)[:codo] }
    assert_equal 0,door.call(20,560,2,setups:{'9/4'=>{'codo'=>0}})[:codo]
  end
  # 0.8.66: la caja contra lo que pide la corredera. Mueble de 600: 564 entre laterales.
  def test_the_box_is_checked_against_the_runner
    front=box('9/4','Frente cajón',[596,18,200],[2,-18,5])
    build=lambda do |outer,thick,long=450,type='telescopic'|
      sides=[0,1].map { |i| box("9/#{5+i}",'Lateral cajón',[thick,long,120],[i==0 ? 300-outer/2.0 : 300+outer/2.0-thick,0,40]) }
      P.build('drawer','9/4',body+[front]+sides,setups:{'9/4'=>{'runner'=>type}})
    end
    assert_equal [[],[],1,1],[build.call(538.6,15),build.call(539.5,15),build.call(545,15),build.call(520,15)].map { |plan| plan[:issues] }.then { |a,b,c,d| [a,b,c.length,d.length] }
    assert_equal 'La caja mide 545 mm de ancho y para esta corredera va de 538,6: le sobran 6,4.',build.call(545,15)[:note]
    # Más ancha que el hueco: es cuando más falta hace el aviso.
    assert_equal %w[27,4 61,4],[566,600].map { |outer| build.call(outer,15)[:note][/le sobran ([\d,]+)\./,1] }
    # Oculta: 564 − 42 de ancho interior con laterales de 15; con 18, 564 − 50 y otro modelo.
    assert_empty build.call(552,15,450,'hidden')[:issues]
    assert_equal ['con laterales de 18 mm hace falta una oculta para caja de 19; la común es hasta 16'],build.call(550,18,450,'hidden')[:issues]
    assert_match(/lleva hasta 19/,build.call(550,25,450,'hidden')[:note])
    assert_match(/472 mm de largo y la oculta de 450/,build.call(552,15,472,'hidden')[:note])
    # Otro modelo de la misma marca pide 1 mm más: no es un error de la caja.
    assert_equal 1,build.call(551,18,450,'hidden')[:issues].length
    # Debajo de la caja: su canto de abajo a 40, la base de la corredera a 30 (25 sobre el frente) y arranca a 4 del lateral.
    plan=build.call(552,15,450,'hidden')
    assert_equal ['hidden 25 a 4',4.0,30.0],plan[:placements][0].then { |p| [p['spec'],p['matrix'][13],p['matrix'][14]] }
    assert_equal 'Tornillos en el lateral: a 67 de abajo, el primero a 37 del frente (Häfele Dynapro)',plan[:drill]
  end
  # 0.8.67: la fuerza sale del peso y del alto; la misma grilla de la ventana (tests/herrajes-0867.test.ts).
  def test_the_strut_force_is_the_one_of_the_window
    rows=JSON.parse(File.read(File.expand_path('../../tests/fixtures/pistones-0867.json',__dir__),encoding:'UTF-8'))
    assert_operator rows.length,:>,500
    rows.each do |row|
      load=P.piston_load(row['size'],row['count'],row['chosen'],row['custom'])
      assert_equal row.values_at('force','issues'),load.values_at(:force,:issues),row.inspect
      row['kg'] ? assert_in_delta(row['kg'],load[:kg],1e-5) : assert_nil(load[:kg])
    end
  end
  def test_a_door_too_heavy_says_so_and_the_chosen_force_stays
    cabinet=[box('9/1','Lateral',[18,300,600],[0,0,0]),box('9/2','Lateral',[18,300,600],[882,0,0]),box('9/3','Techo',[864,300,18],[18,0,582])];leaf=box('9/4','Puerta',[896,18,596],[2,-18,2])
    plan=P.build('piston','9/4',cabinet+[leaf])
    assert_match(/\ALa puerta pesa unos 7,2 kg y dos pistones de 150 N sostienen hasta 4,2: hace falta otro elevador\.\z/,plan[:note])
    assert_equal '2 pistones y 2 bisagras codo 0 arriba',plan[:text]
    kept=P.build('piston','9/4',cabinet+[leaf],setups:{'9/4'=>{'lift'=>true,'force'=>150}},choice:{'pistons'=>'both'})
    assert_equal [150,'Pistones de 150 N (puerta de unos 7,2 kg) · Bisagras codo 0'],[kept[:setup]['force'],kept[:drill]]
    refute P.build('door','9/4',cabinet+[leaf],setups:{'9/4'=>{'lift'=>true,'force'=>150}})[:setup].key?('force')
  end
  # 0.8.65: una rebatible de alacena: 600 de ancho y 360 de alto, entre dos laterales.
  def test_pistons_join_the_side_panel_and_the_door
    cabinet=[box('9/1','Lateral',[18,300,360],[0,0,0]),box('9/2','Lateral',[18,300,360],[582,0,0]),box('9/3','Techo',[564,300,18],[18,0,342])];leaf=box('9/4','Puerta',[596,18,356],[2,-18,2])
    plan=P.build('piston','9/4',cabinet+[leaf],choice:{'pistons'=>'both'})
    assert_equal ['2 pistones de 60 N y 2 bisagras codo 0 arriba',nil,[254.0,80.0]],plan.values_at(:text,:note,:pistonAt)
    # Puntas: en el lateral a 254 de arriba (238 por debajo del techo) y 25 del frente; en la puerta a 80 y 20. Arranca a 12 del lateral.
    plan[:placements].last(2).zip([30.0,570.0]).each do |p,x|
      m=p['matrix'];tip=(0..2).map { |i| m[12+i]+m[i]*p['lengthMm'] }
      [[m[12,3],[x,25.0,104.0]],[tip,[x,20.0,278.0]]].each { |got,want| got.zip(want).each { |a,b| assert_in_delta b,a,0.5 } }
    end
    assert_equal [[110.0+2,0.0,358.0],[486.0+2,0.0,358.0]],plan[:placements].first(2).map { |p| p['matrix'][12,3] }
    assert_equal P::NO_TOP,P.build('piston','9/4',cabinet.first(2)+[leaf])[:note]
    assert_equal P::NO_PISTON,refused('piston',leaf,cabinet.first(1))
    # Con un solo pistón alcanza con el lateral de su lado.
    open=[cabinet[0],cabinet[2],leaf];one=P.build('piston','9/4',open,choice:{'pistons'=>'left'})
    assert_equal [%w[hinge top],%w[hinge top],%w[piston left]],one[:placements].map { |p| p.values_at('kind','side') }
    assert_match(/un lateral a la derecha/,assert_raises(PlanosSanto::ExportError) { P.build('piston','9/4',open,choice:{'pistons'=>'right'}) }.message)
    assert_match(/no entra un pistón/,refused('piston',box('9/4','Puerta',[596,18,110],[2,-18,2]),cabinet))
  end
  # 0.9.1: lo mismo que avisa la ventana (tests/revision-091.test.ts).
  def test_a_piston_base_on_a_shelf_and_a_runner_outside_the_box_are_said
    cabinet=[box('9/1','Lateral',[18,300,360],[0,0,0]),box('9/2','Lateral',[18,300,360],[582,0,0]),box('9/3','Techo',[564,300,18],[18,0,342]),box('9/4','Puerta',[596,18,356],[2,-18,2])]
    note=lambda { |z| P.build('piston','9/4',cabinet+[box('9/5','Estante',[564,280,18],[18,0,z])],choice:{'pistons'=>'both'})[:note] }
    assert_equal 'La base del pistón de la izquierda cae sobre Estante: cambiá su altura o corré esa pieza.',note.call(95);assert_nil note.call(130)
    drawer=[box('8/1','Lateral',[18,500,700],[0,0,0]),box('8/2','Lateral',[18,500,700],[582,0,0]),box('8/3','Frente cajón',[596,18,340],[2,-18,5]),*[30.7,554.3].each_with_index.map { |x,i| box("8/c#{i}",'Lateral cajón',[15,450,150],[x,0,100]) }]
    assert_equal ['la corredera a 30 mm del canto de abajo del frente queda fuera de la caja: va entre 85,5 y 219,5'],P.build('drawer','8/3',drawer)[:issues]
    assert_equal [],P.build('drawer','8/3',drawer,setups:{'8/3'=>{'height'=>90}})[:issues]
  end
  def refused(kind,piece,others=body);assert_raises(PlanosSanto::ExportError) { P.build(kind,piece[:id],others+[piece]) }.message;end
  def test_what_cannot_have_hardware_says_why
    assert_equal P::LYING,refused('door',box('9/4','Estante',[564,500,18],[18,0,300]))
    assert_equal P::NO_SIDES,refused('drawer',box('9/4','Frente',[596,18,300],[2,-18,2]),[])
    assert_equal P::NOT_FLAT,refused('door',box('9/4','Pata',[40,50,400],[0,0,0]))
    short=[box('9/1','Lateral',[18,250,720],[0,0,0]),box('9/2','Lateral',[18,250,720],[582,0,0]),box('9/3','Fondo',[600,3,720],[0,250,0])]
    assert_match(/no entra una corredera de 300/,refused('drawer',box('9/4','Frente',[596,18,300],[2,-18,2]),short))
  end
  # 0.8.72: lo escrito a mano que ya no sirve se dice antes del clic que lo borra.
  def test_what_was_typed_and_no_longer_fits_is_said
    leaf=box('9/4','Puerta',[596,18,716],[2,-18,2]);old={'9/4'=>{'heights'=>[100,300,600]}}
    assert_equal 'Cambió la puerta y las alturas escritas ya no sirven; van las automáticas.',P.build('door','9/4',body+[leaf],setups:old)[:note]
    guide={'9/4'=>{'pieceId'=>'9/4','side'=>'left','heights'=>[150,600]}}
    assert_match(/van las de la guía/,P.build('door','9/4',body+[leaf],setups:old,saved:guide)[:note])
    assert_nil P.build('door','9/4',body+[leaf],setups:{'9/4'=>{'heights'=>[]}})[:note]
    front=box('9/5','Frente cajón',[596,18,300],[2,-18,2])
    assert_match(/Cambió el frente y la altura escrita ya no sirve/,P.build('drawer','9/5',body+[front],setups:{'9/5'=>{'height'=>900}})[:note])
    lift=box('9/6','Puerta',[596,18,396],[2,-18,320]);roof=box('9/7','Techo',[564,560,18],[18,0,702])
    assert_match(/Cambió la puerta y el lugar elegido para el pistón/,P.build('piston','9/6',body+[lift,roof],setups:{'9/6'=>{'lift'=>true,'pistonAt'=>[900,80]}})[:note])
  end
  def test_a_loose_drawer_still_uses_its_own_box
    loose=[box('8/1','Frente cajón',[500,18,200],[0,-18,0]),box('8/2','Lateral',[15,450,160],[10,0,20]),box('8/3','Lateral',[15,450,160],[475,0,20])]
    assert_equal [31.25,468.75],P.build('drawer','8/1',loose)[:placements].map { |p| p['matrix'][12] }.sort
  end
  def test_a_loose_leaf_opens_toward_the_eye
    leaf=box('4','Puerta',[500,18,2000],[0,0,0])
    [[[0.0,-1.0,0.0],[0.0,18.0]],[[0.0,1.0,0.0],[500.0,0.0]]].each do |eye,origin|
      plan=P.build('door','4',[leaf],facing:eye)
      assert_equal origin,plan[:placements][0]['matrix'][12,2]
      assert_equal ['4',false],plan.values_at(:furniture,:held)
    end
  end

  # ---- 0.9.3: LED.
  def led(id,boxes,**more);plan=P.led(id,boxes,**more);[plan[:lengths],plan[:placements].map { |p| p['matrix'][12,3] },plan];end
  def test_led_runs_between_the_sides_thirty_from_the_front
    shelf=box('9/4','Estante',[564,500,18],[18,40,300])
    lengths,at,plan=led('9/4',body+[shelf])
    # El frente es y=0 (el fondo está atrás): el eje del perfil queda a 30 + 8,5 del canto del estante.
    assert_equal [564.0],lengths;assert_equal ['9',{},['9/4']],plan.values_at(:furniture,:setup,:parts)
    assert_equal [40+38.5,300.0],at[0][1,2];assert_equal ['led','bottom',564.0,'9/4'],plan[:placements][0].values_at('kind','side','lengthMm','pieceId')
    assert_equal [0.0,0.0,-1.0],plan[:placements][0]['matrix'][8,3],'Hacia abajo';assert PlanosSanto::HardwareModel.matrix?(plan[:placements][0]['matrix'])
    _,at,plan=led('9/4',body+[shelf],side:'top',edge:'back')
    assert_equal [540-38.5,318.0],at[0][1,2];assert_equal [0.0,0.0,1.0],plan[:placements][0]['matrix'][8,3];assert_match(/arriba, atrás/,plan[:text])
  end
  def test_led_on_a_roof_or_a_floor_skips_what_stands_there
    roof=box('9/4','Techo',[600,560,18],[0,0,720]);middle=box('9/5','Divisor',[18,560,700],[200,0,20])
    lengths,_,plan=led('9/4',body+[roof,box('9/5','Divisor',[18,560,720],[200,0,0])])
    assert_equal [182.0,364.0],lengths.sort;assert_match(/2 tramos de LED de 182 y 364|2 tramos de LED de 364 y 182/,plan[:text])
    # Un divisor que no llega al techo no lo corta; por arriba no hay nada.
    assert_equal [564.0],led('9/4',body+[roof,box('9/5','Divisor',[18,560,600],[200,0,0])])[0]
    assert_equal [600.0],led('9/4',body+[roof,middle],side:'top')[0]
  end
  def test_led_finds_the_front_by_the_doors_the_back_or_the_eye
    # Girado: el mueble mira hacia +x. Laterales en y, fondo en x=0, puerta en x=560.
    turned=[box('9/1','Lateral',[560,18,720],[0,0,0]),box('9/2','Lateral',[560,18,720],[0,582,0]),box('9/4','Estante',[500,564,18],[20,18,300])]
    assert_equal 520-38.5,led('9/4',turned+[box('9/3','Tablero',[3,600,720],[0,0,0])])[1][0][0],'Por el fondo'
    assert_equal 520-38.5,led('9/4',turned+[box('9/6','Puerta',[18,596,716],[560,2,2])])[1][0][0],'Por la puerta'
    loose=[box('4','Estante',[900,250,18],[0,0,0])]
    assert_equal [38.5,211.5],[[0.0,-1.0,0.0],[0.0,1.0,0.0]].map { |eye| led('4',loose,facing:eye)[1][0][1] }
    assert_equal '4',led('4',loose)[2][:furniture]
  end
  def test_led_says_why_it_does_not_fit
    say=lambda { |id,list,**more| assert_raises(PlanosSanto::ExportError) { P.led(id,list,**more) }.message }
    shelf=box('9/4','Estante',[564,500,18],[18,40,300])
    assert_match(/parada/,say.call('9/1',body))
    assert_match(/tapada por «Regrueso»/,say.call('9/4',body+[shelf,box('9/5','Regrueso',[564,500,18],[18,40,282])]))
    assert_match(/ya hay un perfil LED dibujado/,say.call('9/4',body+[shelf,box('9/5','Perfil LED',[564,17,8],[18,65,292])]))
    assert_match(/no entra un perfil LED/,say.call('9/4',body+[box('9/4','Listón',[564,40,18],[18,0,300])]))
    assert_match(/ya no está/,say.call('9/99',body))
  end
end
