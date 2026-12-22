# frozen_string_literal: true
# 0.8.46: nombres de definición por la rama de PRODUCCIÓN de NameManager (model.definitions y
# ComponentDefinition#instances, RB-09), lo que SketchUp no hace al guardar (RB-07) y los nombres que ya estaban
# puestos (FUN-04). Dobles fake_api + names_double (ApiDefinitionsDouble): NO es SketchUp.
require 'minitest/autorun'
require 'timeout'
require_relative 'names_double'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../names'
require_relative '../session'

class DefinitionNamesApiTest < Minitest::Test
  NM=PlanosSanto::NameManager
  def definition(name,guid);Sketchup::Definition.new(name,guid,Fixture.board_definition.entities);end
  def setup
    @lateral=definition('Tablero 1','def-lateral');@tapa=definition('Tablero 2','def-tapa');@fondo=definition('Tablero 3','def-fondo')
    @pieces={
      '11'=>Sketchup::ComponentInstance.new(11,'Lateral',@lateral),
      '12'=>Sketchup::ComponentInstance.new(12,'Reg tapa',@tapa),
      '13'=>Sketchup::ComponentInstance.new(13,'Reg tapa',@tapa,Geom::Transformation.translation(30,0,0)),
      '15'=>Sketchup::ComponentInstance.new(15,'Fondo',@fondo)
    }
    # Una copia del fondo dentro de una definición que no está colocada (la que borra «Purgar»): la API la cuenta en
    # @fondo.instances; el recorrido del modelo no la ve.
    @guardado=Sketchup::ComponentInstance.new(31,'Fondo viejo',@fondo)
    @purgable=Sketchup::Definition.new('Mueble descartado','def-descartado',[@guardado])
    root=Sketchup::Group.new(1,'M2 Bajo',Sketchup::Definition.new('Bajo','def-bajo',@pieces.values))
    @model=NamingModelDouble.new(Sketchup::Model.new([root],'definition-names-api','Definiciones sintéticas',''))
    ApiDefinitionsDouble.install(@model,unplaced:[@purgable])
    (@pieces.values+[@guardado]).each { |piece| NamesUniqueDouble.enable(piece,@model) }
    @manager=NM.new(@model)
    # Rama de producción: nunca el recorrido de respaldo de los dobles viejos.
    @manager.define_singleton_method(:walked) { raise 'rama de respaldo: los dobles no ejercitan la API' }
  end
  def edit(bases)
    {'id'=>'1','naming'=>{'moduleCode'=>'M2','bases'=>bases.map { |id,base| {'id'=>"1/#{id}",'base'=>base} }},
     'pieces'=>bases.each_with_index.map { |(id,base),i| {'id'=>"1/#{id}",'name'=>"HS M2 #{base}",'code'=>"P#{i+1}"} }}
  end
  def save(bases)
    run=@manager.guide_changes([edit(bases)],'HS')
    @model.start_operation('Guardar',true);run.call;@model.commit_operation
  end
  def reasons;@manager.definition_notes.to_h { |row| [row['id'],row['reason']] };end
  def both(id);piece=@pieces[id];[piece.name,piece.definition.name];end

  # --- RB-09: dobles fieles ---------------------------------------------------------------------------------------
  def test_the_doubles_behave_like_the_api
    assert_equal [@lateral,@tapa,@fondo].map(&:object_id).sort,(@model.definitions.map(&:object_id) & [@lateral,@tapa,@fondo].map(&:object_id)).sort
    assert(@model.definitions.any? { |d| d.equal?(@purgable) },'model.definitions incluye las definiciones sin colocar')
    assert_equal [15,31],@fondo.instances.map(&:persistent_id),'instances incluye la copia dentro de la definición sin colocar'
    assert_equal 2,@tapa.count_instances;assert_equal 1,@lateral.count_instances
    refute_equal @lateral.entityID,@tapa.entityID
    # make_unique de una definición que no se comparte devuelve la misma instancia sin crear nada.
    before=@model.definitions.length
    assert_same @pieces['11'],@pieces['11'].make_unique
    assert_same @lateral,@pieces['11'].definition;assert_equal before,@model.definitions.length
    # Compartida: crea «Nombre#1», la registra y solo esa instancia cambia.
    @pieces['12'].make_unique
    refute_same @tapa,@pieces['12'].definition;assert_equal 'Tablero 2#1',@pieces['12'].definition.name
    assert_equal before+1,@model.definitions.length;assert_same @tapa,@pieces['13'].definition
    # Un nombre que ya usa otra definición toma el primer sufijo libre.
    @lateral.name='Tablero 3';assert_equal 'Tablero 3#1',@lateral.name
  end

  def test_production_branch_separates_a_copy_inside_an_unplaced_definition
    save('15'=>'Fondo')
    assert_equal ['HS M2 Fondo']*2,both('15');refute_same @fondo,@pieces['15'].definition
    assert_same @fondo,@guardado.definition;assert_equal ['Fondo viejo','Tablero 3'],[@guardado.name,@fondo.name]
    assert_empty @manager.definition_notes
    @model.undo
    assert_same @fondo,@pieces['15'].definition;assert_equal 'Tablero 3',@fondo.name
    refute(@model.definitions.any? { |d| d.name.to_s.start_with?('HS M2 Fondo') },'Deshacer quita la definición creada')
  end

  # --- RB-07: lo que SketchUp no hace no aborta el guardado ------------------------------------------------------
  def test_make_unique_that_does_not_separate_leaves_the_name_in_the_instance_and_saves_the_rest
    # SketchUp devuelve la misma instancia sin separar (por ejemplo si no cuenta la copia sin colocar).
    @pieces['15'].define_singleton_method(:make_unique) { self }
    save('11'=>'Lateral','15'=>'Fondo','12'=>'Reg tapa B','13'=>'Reg tapa B')
    assert_equal ['HS M2 Fondo','Tablero 3'],both('15'),'El nombre queda en la instancia; la definición compartida no cambia'
    assert_same @fondo,@pieces['15'].definition
    assert_equal ['HS M2 Lateral']*2,both('11');assert_equal ['HS M2 Reg tapa B']*2,both('12')
    assert_equal ['1/15'],reasons.keys;assert_match(/no separó su definición/,reasons['1/15'])
    assert_equal 1,@model.undo_states.length
  end

  def test_a_failed_separation_also_keeps_the_shared_definition_without_the_other_name
    # Tres copias: «A» se separa, «B» se queda con la original. Si make_unique no separa, la original no puede
    # llevar «B» mientras «A» siga adentro.
    extra=Sketchup::ComponentInstance.new(16,'Reg tapa',@tapa,Geom::Transformation.translation(60,0,0))
    @model.entities.first.definition.entities << extra;NamesUniqueDouble.enable(extra,@model);@pieces['16']=extra
    @pieces['12'].define_singleton_method(:make_unique) { self }
    save('12'=>'Reg tapa A','13'=>'Reg tapa B','16'=>'Reg tapa B')
    assert_equal ['HS M2 Reg tapa A','Tablero 2'],both('12');assert_equal ['HS M2 Reg tapa B','Tablero 2'],both('13')
    assert %w[12 13 16].all? { |id| @pieces[id].definition.equal?(@tapa) }
    assert_equal %w[1/12 1/13 1/16],reasons.keys.sort
    assert_match(/no separó/,reasons['1/12']);assert_match(/copia con otro nombre/,reasons['1/13'])
  end

  def test_a_copy_that_does_not_move_to_the_new_definition_keeps_its_name_in_the_instance
    extra=Sketchup::ComponentInstance.new(16,'Reg tapa',@tapa,Geom::Transformation.translation(60,0,0))
    @model.entities.first.definition.entities << extra;NamesUniqueDouble.enable(extra,@model);@pieces['16']=extra
    # Una cuarta copia que no está en el cambio ya se llama «B»: la original queda para «B» y «A» se separa.
    kept=Sketchup::ComponentInstance.new(17,'HS M2 Reg tapa B',@tapa,Geom::Transformation.translation(90,0,0))
    @model.entities.first.definition.entities << kept
    stuck=@pieces['13'];stuck.define_singleton_method(:definition=) { |_value| nil } # SketchUp no la movió
    save('12'=>'Reg tapa A','13'=>'Reg tapa A','16'=>'Reg tapa B')
    assert_equal ['HS M2 Reg tapa A']*2,both('12'),'La que sí se separó lleva el nombre en las dos'
    assert_equal ['HS M2 Reg tapa A','Tablero 2'],both('13')
    assert_equal ['HS M2 Reg tapa B','Tablero 2'],both('16'),'La original sigue compartida: no toma el nombre de una parte'
    assert_equal %w[1/13 1/16],reasons.keys.sort
  end

  def test_a_definition_name_sketchup_rejects_is_a_note_not_an_abort
    @lateral.define_singleton_method(:name=) { |_value| nil }
    save('11'=>'Lateral','15'=>'Fondo')
    assert_equal ['HS M2 Lateral','Tablero 1'],both('11');assert_match(/no aceptó el nombre/,reasons['1/11'])
    assert_equal ['HS M2 Fondo']*2,both('15')
  end

  def test_the_name_swap_loop_is_bounded_and_puts_names_back
    save('11'=>'Lateral','15'=>'Fondo B')
    @fondo_actual=@pieces['15'].definition
    # Un nombre provisorio que SketchUp no acepta: antes el bucle no terminaba nunca.
    [@lateral,@fondo_actual].each do |definition|
      definition.singleton_class.send(:alias_method,:api_name=,:name=)
      definition.define_singleton_method(:name=) { |value| value.to_s.include?('~') ? nil : self.api_name=(value) }
    end
    Timeout.timeout(5) { save('11'=>'Fondo B','15'=>'Lateral') }
    assert_equal ['HS M2 Fondo B','HS M2 Lateral'],[@pieces['11'].name,@pieces['15'].name],'Los nombres de las instancias se guardan'
    assert_equal ['HS M2 Lateral','HS M2 Fondo B'],[@lateral.name,@fondo_actual.name],'Las definiciones vuelven a su nombre'
    assert_equal %w[1/11 1/15],reasons.keys.sort
  end

  def test_session_reports_the_notes_written_during_the_save
    @pieces['15'].define_singleton_method(:make_unique) { self }
    session=PlanosSanto::NativeSession.new(@model);session.scan;doc=session.generate(['1'])['document']
    pieces=[];PlanosSanto::Exporter.each_node(doc['furniture']) { |node| pieces << node['id'] if node['mesh'] }
    bases=pieces.to_h { |id| [id,@pieces[id.split('/').last].name] }.merge('1/15'=>'Fondo nuevo')
    furniture={'id'=>'1','explosion'=>0.45,'zoom'=>1,'notes'=>[],'naming'=>{'moduleCode'=>'','bases'=>bases.map { |id,base| {'id'=>id,'base'=>base} }},
               'pieces'=>pieces.each_with_index.map { |id,i| {'id'=>id,'name'=>bases[id],'code'=>"P#{(i+1).to_s.rjust(2,'0')}"} }}
    session.save([furniture],0,sync_names:true,work_code:'')
    assert_equal 'Fondo nuevo',@pieces['15'].name
    assert_equal ['1/15'],session.definition_notes.map { |row| row['id'] }
  end

  # --- FUN-04: los nombres ya puestos llegan a la definición ------------------------------------------------------
  def test_a_name_already_in_the_instance_reaches_an_unshared_definition_without_renaming
    @pieces['11'].name='HS M2 Lateral';%w[12 13].each { |id| @pieces[id].name='HS M2 Reg tapa B' }
    @pieces['11'].define_singleton_method(:make_unique) { raise 'no debe separar para sincronizar' }
    save('11'=>'Lateral','12'=>'Reg tapa B','13'=>'Reg tapa B')
    assert_equal ['HS M2 Lateral']*2,both('11'),'Definición sin compartir: toma el nombre'
    assert_equal ['HS M2 Reg tapa B']*2,both('12'),'Compartida por copias con el mismo nombre: una vez'
    assert %w[12 13].all? { |id| @pieces[id].definition.equal?(@tapa) }
    assert_empty @manager.definition_notes
    # Guardar otra vez no escribe nada.
    writes=@model.state;save('11'=>'Lateral','12'=>'Reg tapa B','13'=>'Reg tapa B')
    assert_equal writes,@model.state
  end

  def test_a_name_already_set_never_separates_a_shared_definition
    # El fondo comparte la definición con una copia sin colocar de otro nombre; la tapa, con una copia sin nombre.
    @pieces['15'].name='HS M2 Fondo';@pieces['12'].name='HS M2 Reg tapa';@pieces['13'].name=''
    [@pieces['15'],@pieces['12']].each { |piece| piece.define_singleton_method(:make_unique) { raise 'no debe separar para sincronizar' } }
    writes=@model.state
    @manager.definition_plan([[@pieces['15'],'HS M2 Fondo'],[@pieces['12'],'HS M2 Reg tapa']]).tap { |plan| assert_empty plan[:steps];assert_empty plan[:notes] }
    assert_equal writes,@model.state
    assert_equal 'Tablero 3',@fondo.name;assert_equal 'Tablero 2',@tapa.name
  end

  def test_a_locked_copy_keeps_the_definition_name
    @pieces['11'].name='HS M2 Lateral';@pieces['11'].locked_for_names=true
    plan=@manager.definition_plan([[@pieces['11'],'HS M2 Lateral']])
    assert_empty plan[:steps]
  end

  def test_a_name_another_definition_already_has_gets_the_suffix_once
    @fondo.name='HS M2 Lateral' # otra definición ya se llama así
    @pieces['11'].name='HS M2 Lateral'
    save('11'=>'Lateral')
    assert_equal ['HS M2 Lateral','HS M2 Lateral#1'],both('11');assert_equal 'HS M2 Lateral',@fondo.name
    writes=@model.state;save('11'=>'Lateral');assert_equal writes,@model.state
  end
end
