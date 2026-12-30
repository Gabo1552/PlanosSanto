# frozen_string_literal: true
# 0.8.69 «No perder trabajo»: la copia de recuperación (recovery_store.rb) y el controlador que la escribe, la ofrece y la
# borra. Dobles fake_api + names_double: NO es SketchUp; nada de esto prueba el autoguardado real.
require 'minitest/autorun'
require 'json'
require 'tmpdir'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel; def file_loaded?(_file); true; end; end
require_relative 'names_double'
module UI
  class << self; attr_accessor :target; end
  def self.savepanel(*_args);target;end
end
MB_YESNO=4 unless defined?(MB_YESNO)
IDYES=6 unless defined?(IDYES)
module Sketchup
  class << self; attr_accessor :current; end
  def self.active_model;current;end
end
require_relative '../build/planos_santo/offline'

class RecoveryStoreTest < Minitest::Test
  KEY='c:/obra/bajo.skp'
  def self.furniture(id,name='Lateral');{'id'=>id,'pieces'=>[{'id'=>"#{id}/11",'name'=>name,'code'=>'P01'},{'id'=>"#{id}/12",'name'=>'Base','code'=>'P02'}],'notes'=>[]};end
  M1=furniture('1').freeze
  M2=furniture('2').freeze
  SIZES={'1/11'=>[180,5600,7200],'1/12'=>[180,5600,3000],'2/11'=>[180,3000,6000],'2/12'=>[180,3000,3000]}.freeze
  ONLY1=SIZES.select { |id,_| id.start_with?('1/') }.freeze
  def setup;@dir=Dir.mktmpdir;@store=other('esta');end
  def teardown;FileUtils.rm_rf(@dir);end
  def other(token='nueva');PlanosSanto::RecoveryStore.new(directory:@dir,token:token);end
  def keep(store=@store,**o);store.keep(**{key:KEY,path:o.fetch(:key,KEY),name:'bajo.skp',revision:2,furniture:[M1],sizes:SIZES,work_code:'SC'}.merge(o));end
  def find(store=@store,**o);store.find(**{key:KEY,path:o.fetch(:key,KEY),revision:2,roots:%w[1 1/11 1/12],sizes:ONLY1}.merge(o));end
  def files;Dir[File.join(@dir,'recuperacion','*.json')];end

  def test_an_unsaved_copy_comes_back_to_its_file_with_everything_it_had
    keep(now:Time.new(2026,12,30,14,5))
    copy=find
    assert_equal ['own','bajo.skp',2,'SC',[M1],0,KEY],copy.values_at('kind','name','revision','workCode','furniture','missing','from')
    assert_match(/\A2026-12-30T14:05/,copy['at']);assert_equal 1,files.length
    @store.drop(KEY);assert_nil find;assert_empty files
  end
  # El caso principal: el SKP es de antes de dibujar M2 y el autoguardado sí lo tiene.
  def test_furniture_the_file_does_not_have_stays_in_the_copy_for_the_autosave
    keep(furniture:[M1,M2])
    copy=find;assert_equal [%w[1],1],[copy['furniture'].map { |f| f['id'] },copy['missing']]
    # Lo que se haga en este archivo (seguir, descartar, guardar, volver a abrir) no achica lo que espera al autoguardado.
    autosave=lambda { find(key:'c:/obra/autosave_bajo.skp',roots:%w[1 2],sizes:SIZES) };ids=lambda { |c| c['furniture'].map { |f| f['id'] }.sort }
    assert_equal ['other',%w[1 2]],[autosave.call['kind'],ids.call(autosave.call)]
    keep(furniture:[self.class.furniture('1','Costado')],sizes:ONLY1)
    assert_equal 'Costado',autosave.call['furniture'].find { |f| f['id']=='1' }['pieces'][0]['name']
    @store.drop(KEY);assert_nil find;assert_equal %w[1 2],ids.call(autosave.call)
    keep(sizes:ONLY1);@store.saved(KEY);assert_nil find(revision:3);assert_equal %w[1 2],ids.call(autosave.call)
    @store.take(KEY,'other','c:/obra/autosave_bajo.skp','c:/obra/autosave_bajo.skp','autosave_bajo.skp');assert_nil autosave.call;assert_empty files
  end
  def test_furniture_with_other_measures_asks_instead_of_coming_back_alone_or_vanishing
    keep;copy=find(sizes:{'1/11'=>[1,1,1],'1/12'=>[2,2,2]});assert_equal ['changed',[M1]],copy.values_at('kind','furniture')
    assert_equal 'own',find(sizes:ONLY1.merge('1/11'=>[1,1,1]))['kind']
    find(sizes:{'1/11'=>[1,1,1],'1/12'=>[2,2,2]});@store.decline(KEY,'changed',KEY);assert_empty files
  end
  # 0.8.72: mientras el aviso espera, lo nuevo se copia aparte y guardar la guía no responde la pregunta.
  def test_the_question_about_other_measures_waits_while_new_edits_are_copied
    other_size={'1/11'=>[1,1,1],'1/12'=>[2,2,2]};new=self.class.furniture('1','Nuevo');keep;find(sizes:other_size)
    keep(furniture:[new],sizes:other_size)
    assert_equal ['own',[new]],find(sizes:other_size).values_at('kind','furniture')
    @store.saved(KEY);assert_equal ['changed',[M1]],find(sizes:other_size,revision:3).values_at('kind','furniture')
    @store.take(KEY,'changed',KEY,KEY,'bajo.skp');assert_nil find(sizes:other_size,revision:3);assert_empty files
    # Si se deshizo el cambio de medidas, vuelve sola.
    keep;find(sizes:other_size);assert_equal ['own',[M1]],find.values_at('kind','furniture');assert_equal 1,files.length
  end
  # 0.8.72: el SKP es de antes de dibujar todo lo editado: se avisa y lo que se edite acá no pisa lo que espera al autoguardado.
  def test_a_file_without_any_of_its_furniture_keeps_the_copy_for_the_autosave
    keep(furniture:[M2]);only2=SIZES.select { |id,_| id.start_with?('2/') }
    absent=find;assert_equal ['absent',1,[],KEY],absent.values_at('kind','missing','furniture','from')
    keep(sizes:ONLY1);autosave=lambda { find(key:'c:/obra/autosave_bajo.skp',roots:%w[2],sizes:only2) }
    assert_equal ['other',[M2]],autosave.call.values_at('kind','furniture')
    @store.saved(KEY);assert_equal [M2],autosave.call['furniture'];assert_nil find(revision:3)
    @store.drop(KEY);keep(furniture:[M2]);find;@store.decline(KEY,'absent',KEY);assert_empty files
  end
  # 0.8.72: el aviso puede quedar abierto mientras se edita otro mueble: descartarlo no se lleva lo nuevo.
  def test_discarding_the_absent_copy_keeps_what_was_edited_after_the_notice
    old=Time.new(2026,12,30,14,5);later=old+60
    keep(slot:'guia',furniture:[M2],now:old);keep(furniture:[M2],now:old+1);reopened=other
    assert_equal 'absent',find(reopened,revision:1)['kind']
    keep(reopened,now:later);keep(reopened,slot:'guia',now:later);reopened.decline(KEY,'absent',KEY)
    assert_equal ['own',[M1],0],find(other('otra'),revision:1).values_at('kind','furniture','missing')
    assert_equal 2,files.length
    # Sin nada nuevo se va todo.
    reopened.drop(KEY);reopened.saved(KEY);keep(slot:'guia',furniture:[M2],now:old);keep(furniture:[M2],now:old+1)
    find(reopened,revision:1);reopened.decline(KEY,'absent',KEY);assert_empty files
  end
  # 0.8.72: un mueble borrado del modelo sigue en la copia con las medidas que tenía: el archivo todavía lo tiene.
  def test_furniture_deleted_from_the_model_keeps_its_sizes_in_the_copy
    keep(furniture:[M1,M2]);keep(furniture:[M1,M2],sizes:ONLY1)
    copy=find(roots:%w[1 2],sizes:SIZES);assert_equal ['own',2],[copy['kind'],copy['furniture'].length]
    assert_equal 'changed',find(roots:%w[1 2],sizes:SIZES.merge('2/11'=>[1,1,1],'2/12'=>[1,1,1]))['kind']
  end
  def test_a_furniture_and_the_one_that_contains_it_never_come_back_together
    inner={'id'=>'1/5','pieces'=>[{'id'=>'1/5/7','name'=>'Frente','code'=>'P01'}],'notes'=>[]}
    keep(slot:'guia',revision:3,furniture:[M1,inner]);keep(revision:3,furniture:[inner])
    assert_equal [inner],find(other,roots:%w[1 1/5])['furniture']
    @store.drop(KEY);assert_equal [M1],find(other,roots:%w[1 1/5])['furniture']
  end
  def test_a_guide_saved_later_asks_and_new_edits_do_not_overwrite_the_question
    keep;copy=find(revision:3);assert_equal 'older',copy['kind']
    keep(revision:3,furniture:[self.class.furniture('1','Nuevo')])
    assert_equal ['own','Nuevo'],find(revision:3).then { |c| [c['kind'],c['furniture'][0]['pieces'][0]['name']] }
    @store.drop(KEY);assert_equal 'Lateral',find(revision:3)['furniture'][0]['pieces'][0]['name'],'Lo que espera respuesta sigue'
    @store.take(KEY,'older',KEY,KEY,'bajo.skp');assert_nil find(revision:3);assert_empty files
    keep;find(revision:3);keep(revision:3);@store.saved(KEY);assert_equal 'older',find(revision:4)['kind'],'Guardar no responde la pregunta'
    keep(revision:4);@store.decline(KEY,'older',KEY);assert_equal 'own',find(revision:4)['kind'],'Descartar lo viejo deja lo nuevo'
    @store.drop(KEY);keep;find(revision:3);@store.decline(KEY,'older',KEY);assert_nil find(revision:3);assert_empty files
  end
  # 0.9.1: «No son de este archivo» vale para lo que había, no para lo que se edite después.
  def test_declining_an_old_copy_does_not_hide_later_work
    autosave='c:/obra/autosave_bajo.skp';keep;find(key:autosave);@store.decline(KEY,'other',autosave);keep
    assert_nil find(key:autosave),'Lo mismo no se vuelve a preguntar'
    keep(furniture:[self.class.furniture('1','Nuevo')]);assert_equal 'other',find(key:autosave)['kind']
  end
  # 0.9.1: contestar un aviso no borra los muebles que este archivo no tiene.
  def test_answering_a_notice_keeps_the_missing_furniture_for_the_autosave
    %i[take decline].each do |answer|
      keep(furniture:[M1,M2]);assert_equal ['older',1],find(revision:3).values_at('kind','missing')
      answer==:take ? @store.take(KEY,'older',KEY,KEY,'bajo.skp',%w[1 1/11 1/12]) : @store.decline(KEY,'older',KEY,%w[1 1/11 1/12])
      assert_nil find(revision:3)
      saved=find(key:'c:/obra/autosave_bajo.skp',roots:%w[1 2],sizes:SIZES);assert_equal ['other',[M2]],saved.values_at('kind','furniture')
      FileUtils.rm_f(files)
    end
  end
  # 0.9.1: dos computadoras guardan cada una su guía 3 en el mismo archivo compartido.
  def test_the_same_number_from_another_computer_is_not_the_same_guide
    keep(slot:'guia',revision:3,base:'mía');assert_nil find(other,revision:3,stamp:'mía');assert_empty files
    keep(slot:'guia',revision:3,base:'mía');assert_equal ['older',[M1]],find(other,revision:3,stamp:'ajena').values_at('kind','furniture')
    FileUtils.rm_f(files);keep(revision:3,base:'mía');assert_equal 'own',find(other,revision:3,stamp:'mía')['kind']
    assert_equal 'older',find(other,revision:3,stamp:'ajena')['kind']
    # Lo guardado y lo editado encima se ofrecen juntos.
    FileUtils.rm_f(files);keep(slot:'guia',revision:3,base:'mía',furniture:[M1,M2]);keep(revision:3,base:'mía',furniture:[self.class.furniture('2','Editado')])
    both=find(other,roots:%w[1 2],sizes:SIZES,revision:4,stamp:'ajena');assert_equal ['older',%w[Editado Lateral]],[both['kind'],both['furniture'].map { |f| f['pieces'][0]['name'] }.sort]
  end
  def test_a_saved_guide_is_only_needed_after_another_sketchup_opens_without_it
    keep(slot:'guia',revision:3)
    assert_nil find,'Con el mismo SketchUp abierto pudo ser Deshacer'
    assert_equal ['own',3],find(other).values_at('kind','revision')
    assert_nil find(other,revision:3),'Ya está en el archivo'
    assert_empty files
  end
  def test_discarding_new_edits_keeps_the_guide_that_is_not_in_the_file_yet
    keep(slot:'guia',revision:3,furniture:[M1,M2]);keep(revision:3,furniture:[self.class.furniture('2','Editado')])
    both=find(other,roots:%w[1 2],sizes:SIZES);assert_equal %w[Lateral Editado],both['furniture'].sort_by { |f| f['id'] }.map { |f| f['pieces'][0]['name'] }
    @store.drop(KEY)
    assert_equal %w[Lateral Lateral],find(other,roots:%w[1 2],sizes:SIZES)['furniture'].map { |f| f['pieces'][0]['name'] }
    other.drop(KEY);assert_empty files,'Descartar lo que volvió de otro SketchUp la borra'
  end
  def test_the_same_furniture_in_a_related_file_is_offered_and_can_be_declined
    keep
    autosave='c:/obra/autosave_bajo.skp'
    assert_equal 'other',find(key:autosave)['kind']
    assert_nil find(key:'c:/obra/torre.skp'),'Otro nombre'
    assert_nil find(key:autosave,revision:3),'Ese archivo ya tiene una guía más nueva'
    assert_nil find(key:autosave,sizes:{'1/11'=>[1,2,3],'1/12'=>[4,5,6]}),'Mismos ids y otras medidas: es otro mueble'
    assert @store.decline(KEY,'other',autosave)
    assert_nil find(key:autosave);assert_equal 'own',find['kind'],'El archivo original la conserva'
  end
  def test_a_copy_taken_by_another_file_is_not_offered_again_with_every_save_as
    keep;@store.take(KEY,'other','c:/obra/autosave_bajo.skp','c:/obra/autosave_bajo.skp','autosave_bajo.skp')
    assert_nil find(key:'c:/obra/bajo v2.skp');assert_equal 'own',find['kind']
    assert_nil find(revision:3),'Guardado encima del original: ya está usada';assert_empty files
    keep(key:'sin:1',path:'',name:'',furniture:[M2])
    @store.take('sin:1','other','c:/obra/recuperado.skp','c:/obra/recuperado.skp','recuperado.skp')
    assert_nil find(key:'c:/obra/otro.skp',roots:%w[2],sizes:SIZES)
    assert_equal 'own',find(key:'c:/obra/recuperado.skp',roots:%w[2],sizes:SIZES)['kind']
  end
  def test_models_never_saved_do_not_share_a_copy
    keep(key:'sin:a',path:'',name:'');keep(key:'sin:b',path:'',name:'',furniture:[M2])
    assert_equal %w[1],find(other,key:'sin:c',path:'')['furniture'].map { |f| f['id'] }
    assert_equal 'own',find(other,key:'sin:d',path:'',roots:%w[2 2/11],sizes:SIZES.select { |id,_| id.start_with?('2/') })['kind']
    assert_nil find(other,key:'sin:e',path:'',sizes:{'1/11'=>[1,2,3]})
  end
  def test_none_of_its_furniture_in_the_model_only_warns
    assert_nil find(roots:%w[9],sizes:{'9'=>[1,1,1]})
    keep;assert_equal ['absent',[]],find(roots:%w[9],sizes:{'9'=>[1,1,1]}).values_at('kind','furniture')
  end
  def test_a_cut_or_edited_copy_is_ignored
    keep;target=files.first;text=File.binread(target)
    File.binwrite(target,text[0,text.length/2]);assert_nil find
    File.binwrite(target,text.sub('Lateral','Costado'));assert_nil find
    File.binwrite(target,'');assert_nil find
    File.binwrite(target,'[]');assert_nil find
  end
  def test_old_copies_are_removed_and_the_list_is_short
    keep;File.utime(Time.now-70*86_400,Time.now-70*86_400,files.first)
    (PlanosSanto::RecoveryStore::MAX_FILES+2).times { |i| keep(key:"c:/obra/#{i}.skp",furniture:[M2]) }
    assert_equal PlanosSanto::RecoveryStore::MAX_FILES,files.length;assert_nil find
  end
  def test_save_as_moves_the_copy_and_keeps_its_time
    keep(now:Time.new(2026,12,30,14,5));@store.move(KEY,'c:/obra/bajo v2.skp','c:/obra/bajo v2.skp','bajo v2.skp')
    copy=find(key:'c:/obra/bajo v2.skp');assert_equal ['own','bajo v2.skp'],copy.values_at('kind','name');assert_match(/14:05/,copy['at']);assert_equal 1,files.length
  end
  def test_a_shape_that_is_not_a_guide_is_rejected
    [[],[{'id'=>'1'}],'x',nil].each { |list| assert_raises(PlanosSanto::ExportError) { keep(furniture:list) } }
    assert_raises(PlanosSanto::ExportError) { keep(revision:-1) }
    assert_empty files
  end
end

class RecoveryControllerTest < Minitest::Test
  class Controller < PlanosSanto::OfflineController
    attr_reader :replies
    def reply(id,result:nil,error:nil);(@replies||={})[id]={result:result,error:error};end
  end
  def setup
    @dir=Dir.mktmpdir;@before=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir;@skp=File.join(@dir,'Bajo.skp');open_model
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@before;FileUtils.rm_rf(@dir);end
  # Un SketchUp nuevo: otro controlador y el modelo como quedó en el archivo.
  def open_model(attributes={},path=@skp)
    board=Fixture.board_definition
    furniture=Sketchup::Group.new(1,'M1 Bajo',Sketchup::Definition.new('Bajo','def-bajo',[Sketchup::ComponentInstance.new(11,'Lateral',board),Sketchup::ComponentInstance.new(12,'Base',board,Geom::Transformation.translation(30,0,0))]))
    @model=NamingModelDouble.new(Sketchup::Model.new([furniture],'recuperacion','Sintético',path))
    state={path:path,modified:true};@state=state
    @model.define_singleton_method(:path) { state[:path] };@model.define_singleton_method(:modified?) { state[:modified] }
    @model.define_singleton_method(:save) { |target| state[:path]=target;state[:modified]=false;true }
    @model.instance_variable_set(:@attributes,Marshal.load(Marshal.dump(attributes)))
    Sketchup.current=@model;@controller=Controller.new;ask('scan');ask('generate','ids'=>['1'])
  end
  def ask(action,data={})
    @controller.handle(JSON.generate('version'=>1,'id'=>'x','action'=>action,'data'=>data));answer=@controller.replies.fetch('x')
    flunk "#{action}: #{answer[:error]}" if answer[:error]
    answer[:result]
  end
  def furniture(name='Lateral corto')
    [{'id'=>'1','explosion'=>0.45,'zoom'=>1,'notes'=>[],'pieces'=>[{'id'=>'1/11','name'=>name,'code'=>'P01'},{'id'=>'1/12','name'=>'Base','code'=>'P02'}]}]
  end
  def keep(revision=0);ask('recovery_keep','furniture'=>furniture,'revision'=>revision,'workCode'=>'SC');end
  def copy;ask('recovery_find')['copy'];end
  def files;Dir[File.join(@dir,'recuperacion','*.json')];end

  def test_the_copy_never_touches_the_model
    before=Marshal.dump(@model.attributes);operations=@model.operations.length
    assert_match(/\A\d{4}-/,keep['at'])
    assert_equal before,Marshal.dump(@model.attributes);assert_equal operations,@model.operations.length
    open_model;assert_equal ['own',furniture],copy.values_at('kind','furniture')
    ask('recovery_drop');assert_nil copy;assert_empty files
  end
  def save(name='Lateral corto',revision:0,file:false);ask('save','furniture'=>furniture(name),'revision'=>revision,'saveFile'=>file,'syncNames'=>false,'workCode'=>'SC');end
  def test_saving_the_file_removes_the_copy_and_saving_only_the_guide_keeps_it_until_then
    keep;save(file:true);assert_empty files
    File.write(@skp,'antes');File.utime(Time.now-60,Time.now-60,@skp);@state[:modified]=true
    save('Otro',revision:1);assert_equal 1,files.length
    assert_nil copy,'El mismo SketchUp la tiene en el modelo'
    # Autoguardado: avisa, pero el modelo sigue con cambios. Y si no los tuviera, el SKP sigue como estaba.
    @controller.recovery_file_saved;assert_equal 1,files.length
    @state[:modified]=false;@controller.recovery_file_saved;assert_equal 1,files.length
    File.write(@skp,'ahora');@controller.recovery_file_saved;assert_empty files
  end
  def test_a_guide_that_never_reached_the_file_comes_back_even_after_discarding_newer_edits
    save;keep(1);ask('recovery_drop');assert_equal 1,files.length
    text=File.binread(files.first);wrap=JSON.parse(text);body=JSON.generate(JSON.parse(wrap['body']).merge('session'=>'otro-sketchup'))
    File.binwrite(files.first,JSON.generate(wrap.merge('body'=>body,'hash'=>Digest::SHA256.hexdigest(body))))
    open_model;assert_equal 'own',copy['kind'];assert_equal 'Lateral corto',copy['furniture'][0]['pieces'][0]['name']
  end
  # 0.9.1: en el mismo SketchUp, cerrar el archivo sin guardarlo y volver a abrirlo.
  def test_closing_without_saving_and_opening_again_offers_the_guide_that_was_only_in_the_model
    save;assert_nil copy;attributes=@model.instance_variable_get(:@attributes);attributes.clear
    @controller.context_changed(@model,replaced:true);ask('scan')
    assert_equal ['own','Lateral corto'],copy.then { |found| [found['kind'],found['furniture'][0]['pieces'][0]['name']] }
  end
  def test_save_as_takes_the_pending_copy_along
    keep;@state[:path]=File.join(@dir,'Bajo v2.skp');@state[:modified]=false;@controller.recovery_file_saved
    assert_equal 1,files.length;assert_equal 'own',copy['kind']
  end
  # Cerrar la ventana con cambios y seguir con otro archivo en el mismo SketchUp no mueve ni borra la copia del primero.
  def test_another_model_never_takes_or_deletes_the_copy
    keep;first=@model;controller=@controller
    controller.forget_recovery!(closing:true)
    torre=File.join(@dir,'Torre.skp');open_model({},torre);other=@model;Sketchup.current=other
    controller.instance_variable_set(:@model,nil);@controller=controller;ask('scan');ask('generate','ids'=>['1'])
    @state[:modified]=false;controller.recovery_file_saved;ask('recovery_drop')
    refute_match(/copia/,(ask('dirty','value'=>true);controller.close_question))
    Sketchup.current=first;ask('scan');assert_equal 'own',copy['kind']
  end
  # La ventana abierta pasa a otro modelo: Ctrl+S ahí no la mueve, y descartar borra la del primero, no la del nuevo.
  def test_switching_models_with_the_window_open_discards_the_right_copy
    keep;first=@model;controller=@controller;torre=File.join(@dir,'Torre.skp')
    open_model({},torre);ask('recovery_keep','furniture'=>furniture('De la torre'),'revision'=>0);assert_equal 2,files.length
    second=@model;@controller=controller;Sketchup.current=second;@state[:modified]=false
    ask('scan');controller.recovery_file_saved;assert_equal 2,files.length
    ask('recovery_drop');assert_equal 'De la torre',copy['furniture'][0]['pieces'][0]['name']
    Sketchup.current=first;ask('scan');assert_nil copy
  end
  def test_after_painting_the_copy_still_works
    copy;@controller.instance_variable_set(:@session,PlanosSanto::NativeSession.new(@model));assert keep['at']
  end
  # La ventana sigue con la guía de A aunque SketchUp ya abrió otro archivo: de A no se lee nada más.
  def test_edits_after_opening_another_file_still_go_to_the_copy_of_the_first
    ask('save','furniture'=>furniture,'revision'=>0,'saveFile'=>true,'syncNames'=>false);copy;first=@model;controller=@controller
    first.define_singleton_method(:get_attribute) { |*_args| raise TypeError,'reference to deleted Model' }
    first.define_singleton_method(:path) { raise TypeError,'reference to deleted Model' }
    controller.instance_variable_set(:@context_invalid,true);Sketchup.current=Object.new
    assert keep(1)['at'];assert_equal 1,files.length
  end
  def test_the_close_question_says_when_the_copy_is_from
    ask('dirty','value'=>true);refute_match(/copia/,@controller.close_question)
    keep;assert_match(/queda una copia de las \d\d:\d\d:\d\d/,@controller.close_question)
    ask('workshop_dirty','value'=>true);assert_match(/biblioteca/,@controller.close_question)
  end
  def test_a_folder_that_cannot_be_written_never_stops_saving_the_guide
    File.write(File.join(@dir,'recuperacion'),'no es una carpeta')
    @controller.handle(JSON.generate('version'=>1,'id'=>'k','action'=>'recovery_keep','data'=>{'furniture'=>furniture,'revision'=>0}))
    assert @controller.replies['k'][:error]
    _out,warnings=capture_io { assert_equal 1,ask('save','furniture'=>furniture,'revision'=>0,'saveFile'=>false,'syncNames'=>false)['guide']['revision'] }
    assert_match(/no se pudo actualizar la copia/,warnings)
  end
end
