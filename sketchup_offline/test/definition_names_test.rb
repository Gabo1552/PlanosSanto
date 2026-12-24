# frozen_string_literal: true
# Nombre de la definición (0.8.38, 0.8.41): al sincronizar nombres, un componente lleva el MISMO nombre en la
# instancia y en el campo «Definición» de Info. de entidad (el que lista OpenCutList). Si la definición la comparten
# piezas que quedan con nombres distintos, las que se nombran pasan a una definición propia (make_unique) en la
# misma operación; si otra definición ya se llama así, la definición queda «Nombre#1».
# Dobles fake_api + names_double: NO es SketchUp.
require 'minitest/autorun'
require_relative 'names_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../names'

class DefinitionNamesTest < Minitest::Test
  NM=PlanosSanto::NameManager
  def definition(name,guid);Sketchup::Definition.new(name,guid,Fixture.board_definition.entities);end
  def setup
    @lateral=definition('Tablero 1','def-lateral');@tapa=definition('Tablero 2','def-tapa');@fondo=definition('Tablero 3','def-fondo')
    @ajena=definition('HS M2 Fondo','def-ajena')
    @pieces={
      '11'=>Sketchup::ComponentInstance.new(11,'Lateral',@lateral),
      '12'=>Sketchup::ComponentInstance.new(12,'Reg tapa',@tapa),
      '13'=>Sketchup::ComponentInstance.new(13,'Reg tapa',@tapa,Geom::Transformation.translation(30,0,0)),
      '14'=>Sketchup::Group.new(14,'Estante',definition('Grupo#1','def-estante')),
      '15'=>Sketchup::ComponentInstance.new(15,'Fondo',@fondo),
      '16'=>Sketchup::ComponentInstance.new(16,'Reg tapa',@tapa,Geom::Transformation.translation(60,0,0))
    }
    @viejo=Sketchup::ComponentInstance.new(21,'Fondo viejo',@ajena)
    root=Sketchup::Group.new(1,'M2 Bajo',Sketchup::Definition.new('Bajo','def-bajo',@pieces.values))
    other=Sketchup::Group.new(2,'Otro',Sketchup::Definition.new('Otro','def-otro',[@viejo]))
    @model=NamingModelDouble.new(Sketchup::Model.new([root,other],'definition-names','Definiciones sintéticas',''))
    (@pieces.values.reject { |piece| piece.is_a?(Sketchup::Group) }+[@viejo]).each { |piece| NamesUniqueDouble.enable(piece,@model) }
    @manager=NM.new(@model)
  end
  def edit(bases)
    {'id'=>'1','naming'=>{'moduleCode'=>'M2','bases'=>bases.map { |id,base| {'id'=>"1/#{id}",'base'=>base} }},
     'pieces'=>bases.each_with_index.map { |(id,base),i| {'id'=>"1/#{id}",'name'=>"HS M2 #{base}",'code'=>"P#{i+1}"} }}
  end
  def save(bases)
    @model.start_operation('Guardar',true);@manager.guide_changes([edit(bases)],'HS').call;@model.commit_operation
  end
  def reasons;@manager.definition_notes.to_h { |row| [row['id'],row['reason']] };end
  def both(id);piece=@pieces[id];[piece.name,piece.definition.name];end

  def test_a_component_gets_its_name_in_the_definition_field_and_a_group_keeps_its_definition
    save('11'=>'Lateral','12'=>'Reg tapa B','13'=>'Reg tapa B','16'=>'Reg tapa B','14'=>'Estante')
    assert_equal 'HS M2 Lateral',@lateral.name
    assert_equal ['HS M2 Lateral']*2,both('11'),'El nombre va en los dos campos: instancia y definición'
    # Tres copias del mismo componente con el mismo nombre: siguen compartiendo la definición, nombrada una vez.
    assert_equal ['HS M2 Reg tapa B']*3,%w[12 13 16].map { |id| @pieces[id].name }
    assert_equal 'HS M2 Reg tapa B',@tapa.name;assert %w[12 13 16].all? { |id| @pieces[id].definition.equal?(@tapa) }
    # Un grupo no tiene campo «Definición»: su definición interna no se toca.
    assert_equal 'Grupo#1',@pieces['14'].definition.name;assert_equal 'HS M2 Estante',@pieces['14'].name,'Un grupo se nombra en su campo Nombre'
    assert_empty @manager.skipped;assert_empty @manager.definition_notes
  end

  # 0.8.54: guardar la guía no recorta en SketchUp un nombre de más de 80 caracteres que nadie tocó.
  LONG='Lateral de bajo mesada para lavavajillas con recorte de zócalo y pasacables para el lado '
  def shown(name);PlanosSanto::Exporter.short_name(name);end
  def save_names(names,group:nil)
    data={'id'=>'1','pieces'=>names.map { |id,name| {'id'=>"1/#{id}",'name'=>name,'code'=>"P#{id}"} }}
    data['groupName']=group if group
    @model.start_operation('Guardar',true);@manager.guide_changes([data],'').call;@model.commit_operation
  end
  def test_short_name_keeps_both_ends_of_a_long_name
    left,right=shown("#{LONG}izquierdo"),shown("#{LONG}derecho")
    refute_equal left,right;assert left.length<=80;assert left.start_with?('Lateral de bajo mesada');assert left.end_with?('lado izquierdo'),left
    assert_equal 'x'*80,shown('x'*80);assert_equal "#{'x'*40}…#{'x'*39}",shown('x'*97)
  end
  def test_an_untouched_long_name_is_not_written
    @pieces['11'].name="#{LONG}izquierdo";@pieces['15'].name="#{LONG}derecho";before=[both('11'),both('15')]
    save_names({'11'=>shown("#{LONG}izquierdo"),'15'=>shown("#{LONG}derecho"),'12'=>'Reg tapa B'})
    assert_equal before,[both('11'),both('15')],'Ni la instancia ni la definición'
    assert_nil @pieces['11'].get_attribute(NM::DICT,NM::PIECE_KEY);assert_equal 'Reg tapa B',@pieces['12'].name
    assert_empty @manager.skipped,'No es un nombre que falló: la ventana ya avisa en la fila que se ve acortado'
    # El nombre cortado que guardó una versión anterior tampoco lo escribió nadie.
    save_names({'11'=>"#{LONG}izquierdo"[0,80].strip});assert_equal before[0],both('11')
  end
  def test_a_long_name_that_was_edited_is_written
    @pieces['11'].name="#{LONG}izquierdo";save_names({'11'=>'Lateral izquierdo'})
    assert_equal ['Lateral izquierdo']*2,both('11');assert_empty @manager.skipped
  end
  def test_a_long_name_that_already_has_the_obra_and_module_is_kept_too
    full="HS M2 #{LONG}izquierdo";@pieces['11'].name=full;save('11'=>shown(full).delete_prefix('HS M2 '))
    assert_equal full,@pieces['11'].name;assert_equal 'Tablero 1',@lateral.name
  end
  def test_a_new_module_in_front_of_a_shortened_name_never_reaches_sketchup_cut
    base=shown(name="Lateral #{'de bajo mesada con recorte '*2}y pasacables para el lado izquierdo");assert_operator "HS M2 #{base}".length,:<=,80
    @pieces['11'].name=name;save('11'=>base,'15'=>'Fondo')
    assert_equal name,@pieces['11'].name;assert_equal 'HS M2 Fondo',@pieces['15'].name
    assert_equal ['1/11'],@manager.skipped.map { |row| row['id'] };assert_match(/80 caracteres/,@manager.skipped.first['reason'])
  end
  def test_the_furniture_long_name_is_kept_as_well
    root=@model.entities[0];root.name="#{LONG}M5";save_names({'12'=>'Reg tapa'},group:shown("#{LONG}M5"))
    assert_equal "#{LONG}M5",root.name;save_names({'12'=>'Reg tapa'},group:'Bajo M5');assert_equal 'Bajo M5',root.name
  end

  def test_a_shared_definition_with_different_names_is_made_unique_in_the_same_undo
    NamesUniqueDouble.attributes(@tapa,{['ladb_opencutlist','orientation_locked_on_axis']=>true,['dynamic_attributes','_lengthunits']=>'CENTIMETERS'})
    ids=%w[12 13 16].map { |id| @pieces[id].persistent_id }
    save('12'=>'Reg tapa A','13'=>'Reg tapa B','16'=>'Reg tapa B')
    # Dos copias «B» contra una «A»: la definición original queda con el grupo más numeroso y la otra se separa.
    assert_equal ['HS M2 Reg tapa A']*2,both('12');assert_equal ['HS M2 Reg tapa B']*2,both('13');assert_equal ['HS M2 Reg tapa B']*2,both('16')
    assert @pieces['13'].definition.equal?(@tapa),'El grupo más numeroso conserva la definición original'
    assert @pieces['16'].definition.equal?(@pieces['13'].definition)
    refute @pieces['12'].definition.equal?(@tapa),'La pieza con otro nombre pasa a una definición propia'
    # Los atributos de la definición (OpenCutList, componentes dinámicos) viajan con la copia; la instancia no cambia de ID.
    copy=@pieces['12'].definition
    assert_equal true,copy.get_attribute('ladb_opencutlist','orientation_locked_on_axis')
    assert_equal 'CENTIMETERS',copy.get_attribute('dynamic_attributes','_lengthunits')
    assert_equal ids,%w[12 13 16].map { |id| @pieces[id].persistent_id }
    assert_empty @manager.definition_notes;assert_empty @manager.skipped
    # Un Ctrl+Z vuelve todo: nombres, definición original y nombre de la definición.
    @model.undo
    assert %w[12 13 16].all? { |id| @pieces[id].definition.equal?(@tapa) };assert_equal 'Tablero 2',@tapa.name
    assert_equal ['Reg tapa']*3,%w[12 13 16].map { |id| @pieces[id].name }
  end

  def test_copies_with_the_same_new_name_move_together_and_an_untouched_copy_keeps_the_original
    save('12'=>'Reg tapa A','13'=>'Reg tapa A')
    # «16» no está en el cambio: conserva la definición original con su nombre; las dos nombradas comparten la nueva.
    assert_equal ['Reg tapa','Tablero 2'],both('16');assert @pieces['16'].definition.equal?(@tapa)
    assert_equal ['HS M2 Reg tapa A']*2,both('12');assert_equal ['HS M2 Reg tapa A']*2,both('13')
    assert @pieces['12'].definition.equal?(@pieces['13'].definition);refute @pieces['12'].definition.equal?(@tapa)
    assert_empty @manager.definition_notes
  end

  def test_a_name_another_definition_already_has_gets_the_sketchup_suffix_and_the_instance_keeps_it_exact
    save('15'=>'Fondo')
    assert_equal ['HS M2 Fondo','HS M2 Fondo#1'],both('15')
    assert_equal 'HS M2 Fondo',@ajena.name;assert_equal 'Fondo viejo',@viejo.name,'La otra definición no se toca'
    assert_empty @manager.definition_notes,'No es un error: sin aviso';assert_empty @manager.skipped
    # Guardar otra vez no vuelve a escribir ni corre el sufijo.
    writes=@model.state;save('15'=>'Fondo')
    assert_equal writes,@model.state;assert_equal 'HS M2 Fondo#1',@fondo.name
  end

  def test_two_definitions_that_would_take_the_same_name_get_one_suffix
    save('11'=>'Lateral','15'=>'Lateral')
    assert_equal ['HS M2 Lateral']*2,[@pieces['11'].name,@pieces['15'].name]
    assert_equal ['HS M2 Lateral','HS M2 Lateral#1'],[@lateral.name,@fondo.name]
    assert_empty @manager.definition_notes
  end

  def test_two_definitions_can_swap_names_in_one_operation
    save('11'=>'Lateral','15'=>'Fondo B')
    save('11'=>'Fondo B','15'=>'Lateral')
    assert_equal ['HS M2 Fondo B']*2,both('11');assert_equal ['HS M2 Lateral']*2,both('15')
    assert_equal 2,@model.undo_states.length
  end

  def test_undo_restores_the_definition_and_a_name_already_set_reaches_the_definition
    save('11'=>'Lateral')
    assert_equal ['HS M2 Lateral']*2,both('11')
    @model.undo
    assert_equal 'Tablero 1',@lateral.name;assert_equal 'Lateral',@pieces['11'].name
    # FUN-04 (0.8.46): nombrada antes solo en la instancia (0.8.37) y sin renombrar en este guardado: como su
    # definición no se comparte con otro nombre, la definición también lo toma. Guardar otra vez no escribe nada.
    @pieces['11'].name='HS M2 Lateral'
    save('11'=>'Lateral')
    assert_equal ['HS M2 Lateral']*2,both('11');assert_empty @manager.definition_notes
    writes=@model.state;save('11'=>'Lateral')
    assert_equal writes,@model.state
  end

  # Decisión del usuario (0.8.41): se separa solo lo que se renombra. Piezas compartidas con nombres distintos que
  # este guardado no renombra quedan como están: sin make_unique, sin escribir la definición y sin nota.
  def test_shared_pieces_with_different_names_that_are_not_renamed_are_left_as_they_are
    @pieces['12'].name='HS M2 Reg tapa A';%w[13 16].each { |id| @pieces[id].name='HS M2 Reg tapa B' }
    %w[12 13 16].each { |id| @pieces[id].define_singleton_method(:make_unique) { raise 'no debe separar lo que no se renombra' } }
    writes=@model.state;save('12'=>'Reg tapa A','13'=>'Reg tapa B','16'=>'Reg tapa B')
    assert_equal writes,@model.state;assert %w[12 13 16].all? { |id| @pieces[id].definition.equal?(@tapa) }
    assert_equal 'Tablero 2',@tapa.name;assert_empty @manager.definition_notes;assert_empty @manager.skipped
  end

  def test_renaming_one_of_four_copies_separates_only_that_one
    board=definition('Puerta','def-puerta')
    doors=(1..4).map { |i| Sketchup::ComponentInstance.new(30+i,'Puerta',board,Geom::Transformation.translation(i*30,0,0)) }
    model=NamingModelDouble.new(Sketchup::Model.new([Sketchup::Group.new(3,'Alacena',Sketchup::Definition.new('Alacena','def-alacena',doors))],'cuatro','Cuatro copias',''))
    doors.each { |door| NamesUniqueDouble.enable(door,model) }
    manager=NM.new(model)
    edit={'id'=>'3','pieces'=>doors.each_with_index.map { |door,i| {'id'=>"3/#{door.persistent_id}",'name'=>i==1 ? 'Puerta vidrio' : 'Puerta','code'=>"P#{i+1}"} }}
    model.start_operation('Guardar',true);manager.guide_changes([edit],'').call;model.commit_operation
    assert_equal ['Puerta vidrio']*2,[doors[1].name,doors[1].definition.name];refute doors[1].definition.equal?(board)
    assert [0,2,3].all? { |i| doors[i].definition.equal?(board) && doors[i].name=='Puerta' },'Las tres que no se renombran conservan la definición'
    assert_equal 'Puerta',board.name;assert_empty manager.definition_notes
    model.undo;assert doors.all? { |door| door.definition.equal?(board) && door.name=='Puerta' }
  end

  def test_an_unnamed_copy_outside_the_change_keeps_showing_its_definition_name
    @pieces['16'].name=''
    save('12'=>'Reg tapa A','13'=>'Reg tapa A')
    assert_equal ['','Tablero 2'],both('16');assert_equal ['HS M2 Reg tapa A']*2,both('12')
  end

  # Defensa: si una versión de SketchUp no copiara los atributos al hacer única la definición, se completan los
  # que falten sin pisar ninguno que ya tenga la copia.
  def test_missing_definition_attributes_are_completed_without_overwriting
    NamesUniqueDouble.attributes(@tapa,{['ladb_opencutlist','cumulable']=>1,['PlanosSantoPrueba','v']=>'original'})
    NamesUniqueDouble.enable(@pieces['12'],@model,copy_attributes:false)
    @pieces['12'].singleton_class.send(:alias_method,:plain_unique,:make_unique)
    @pieces['12'].define_singleton_method(:make_unique) { plain_unique;definition.set_attribute('PlanosSantoPrueba','v','de la copia');self }
    save('12'=>'Reg tapa A','13'=>'Reg tapa B','16'=>'Reg tapa B')
    copy=@pieces['12'].definition
    assert_equal 1,copy.get_attribute('ladb_opencutlist','cumulable');assert_equal 'de la copia',copy.get_attribute('PlanosSantoPrueba','v')
    assert_equal 'original',@tapa.get_attribute('PlanosSantoPrueba','v')
  end

  # Sin make_unique (no pasa en SketchUp; solo un objeto que no lo ofrece): los nombres quedan en las instancias, con
  # nota, y la definición compartida no toma el nombre de solo una parte de sus piezas.
  def test_without_make_unique_the_names_stay_in_the_instances_with_a_note
    @pieces['12'].singleton_class.send(:remove_method,:make_unique)
    save('12'=>'Reg tapa A','13'=>'Reg tapa B','16'=>'Reg tapa B','11'=>'Lateral')
    assert_equal ['HS M2 Reg tapa A','Tablero 2'],both('12');assert_equal ['HS M2 Reg tapa B','Tablero 2'],both('13')
    assert %w[12 13 16].all? { |id| @pieces[id].definition.equal?(@tapa) }
    assert_equal %w[1/12 1/13 1/16],reasons.keys.sort;assert_match(/no permitió separar su definición/,reasons['1/12'])
    assert_equal ['HS M2 Lateral']*2,both('11'),'Las demás definiciones sí se nombran'
  end

  def test_a_failed_make_unique_aborts_every_name_of_the_operation
    @pieces['12'].define_singleton_method(:make_unique) { raise IOError,'sin memoria' }
    run=@manager.guide_changes([edit('11'=>'Lateral','12'=>'Reg tapa A','13'=>'Reg tapa B','16'=>'Reg tapa B')],'HS')
    @model.start_operation('Guardar',true)
    assert_raises(IOError) { run.call }
    @model.abort_operation
    assert_equal ['Lateral','Tablero 1'],both('11');assert_equal ['Reg tapa','Tablero 2'],both('12')
  end

  # Nombres rápidos (vista previa del mueble + Aplicar): el mismo criterio.
  def test_quick_names_apply_names_instance_and_definition
    p=@manager.preview('1')
    bases=p['rows'].select { |r| r['role']=='piece' }.to_h { |r| [r['id'],r['base']] }
    bases['1/12']='Tapa A';bases['1/13']='Tapa B';bases['1/16']='Tapa B'
    result=@manager.apply('token'=>p['token'],'name'=>'M2 Bajo','prefix'=>'M2','bases'=>bases)
    refute result['noChanges']
    assert_equal ['M2 - Lateral']*2,both('11');assert_equal ['M2 - Tapa A']*2,both('12');assert_equal ['M2 - Tapa B']*2,both('13')
    assert_equal ['M2 - Fondo']*2,both('15');refute @pieces['12'].definition.equal?(@pieces['13'].definition)
    assert_equal 1,@model.undo_states.length;@model.undo
    assert_equal ['Lateral','Tablero 1'],both('11');assert @pieces['12'].definition.equal?(@tapa)
  end
end
