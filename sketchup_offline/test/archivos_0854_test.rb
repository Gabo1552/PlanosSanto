# frozen_string_literal: true
# 0.8.54: la biblioteca y los archivos guardados no dejan a la persona sin salida. Copia de la biblioteca, paquete ZIP,
# informe de materiales y carpeta de TXT: enteros o nada, reemplazan si se aceptó y explican el error. Una biblioteca
# dañada se restaura desde la última copia buena, solo si la persona lo confirma, y el archivo dañado queda aparte.
# Dobles de la API: NO es SketchUp. Los errores del disco y de la red se fuerzan en File.rename.
require 'minitest/autorun'
require 'minitest/mock'
require 'tmpdir'
require_relative 'grain_double'
require_relative 'ocl_read_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file);true;end
end
module UI
  def self.savepanel(*_args);nil;end
  def self.openpanel(*_args);nil;end
  def self.select_directory(**_args);nil;end
  def self.messagebox(*_args);7;end
end
module Sketchup
  class << self;attr_accessor :archivos_model;end
  def self.active_model;archivos_model;end
end
require_relative '../build/planos_santo/offline'

class Archivos0854Test < Minitest::Test
  E=PlanosSanto::ExportError
  JERGA=/Errno|E[A-Z]{4,}|consola|Ruby|SystemCallError/

  def setup
    @root=Dir.mktmpdir;@dir=File.join(@root,'datos');@out=File.join(@root,'salida');[@dir,@out].each { |path| Dir.mkdir(path) }
    @old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);@model.materials=[];Sketchup.archivos_model=@model
    @controller=PlanosSanto::OfflineController.new;dispatch('scan')
    @store=PlanosSanto::CatalogStore.new(directory:@dir)
    @store.save([@store.new_item('Roble QA','sheet')],0)
    @notices=[];notices=@notices
    @controller.define_singleton_method(:notify_material_library_changed) { |action| notices << action }
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@root);end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def saving(path,answer: 7,&block)
    questions=[]
    result=UI.stub(:savepanel,lambda { |*_args| path }) { UI.stub(:messagebox,lambda { |*args| questions << args;answer },&block) }
    [result,questions]
  end
  EXPORTS={'catalog_export'=>'.json','material_package_export'=>'.zip','materials_report'=>'.json'}.freeze

  # --- Enteros o nada, y reemplazar si se aceptó ---
  def test_library_copy_package_and_report_replace_a_file_the_person_accepted_to_replace
    EXPORTS.each do |action,extension|
      target=File.join(@out,"#{action}#{extension}");File.binwrite(target,'anterior')
      _,questions=saving(target) { dispatch(action) }
      assert_empty questions,"#{action}: el diálogo del sistema ya preguntó"
      refute_equal 'anterior',File.binread(target),action
      assert_operator File.size(target),:>,20,action
    end
    assert_equal ['Roble QA'],JSON.parse(File.read(File.join(@out,'catalog_export.json'),encoding:'UTF-8'))['items'].map { |row| row['name'] }
  end

  def test_they_ask_before_replacing_when_the_extension_was_added_here
    EXPORTS.each do |action,extension|
      target=File.join(@out,"copia#{extension}");File.binwrite(target,'anterior')
      result,questions=saving(File.join(@out,'copia'),answer:7) { dispatch(action) }
      assert_equal true,result['cancelled'],action;assert_equal 'anterior',File.binread(target),action
      assert_match(/Ya existe «copia/,questions.first.first)
      result,=saving(File.join(@out,'copia'),answer:6) { dispatch(action) }
      refute result['cancelled'],action;refute_equal 'anterior',File.binread(target),action
    end
  end

  def test_a_full_disk_leaves_the_previous_file_and_no_leftovers
    EXPORTS.each do |action,extension|
      target=File.join(@out,"lleno#{extension}")
      [nil,'anterior'].each do |before|
        before ? File.binwrite(target,before) : FileUtils.rm_f(target)
        error=File.stub(:rename,->(*_args) { raise Errno::ENOSPC }) { assert_raises(E) { saving(target) { dispatch(action) } } }
        assert_equal "No se pudo guardar «lleno#{extension}»: no queda espacio en el disco.",error.message
        assert_equal before ? [File.basename(target)] : [],Dir.children(@out),action
        assert_equal before,File.binread(target) if before
      end
      FileUtils.rm_f(target)
    end
  end

  # Un informe guardado sobre catalog.json borraría la biblioteca.
  def test_nothing_is_exported_over_the_library_files
    before=File.binread(File.join(@dir,'catalog.json'))
    %w[catalog_export materials_report].each do |action|
      error=assert_raises(E) { saving(File.join(@dir,'catalog.json')) { dispatch(action) } }
      assert_match(/carpeta de datos de Planos Santo/,error.message)
    end
    assert_equal before,File.binread(File.join(@dir,'catalog.json'))
  end

  # --- Una sola traducción ---
  CASES={Errno::EACCES=>/no deja escribir/,Errno::EPERM=>/no deja escribir/,Errno::EROFS=>/no deja escribir/,Errno::ENOENT=>/carpeta ya no existe/,Errno::ENOSPC=>/no queda espacio/,
    Errno::EDQUOT=>/no queda espacio/,Errno::ENETUNREACH=>/red/,Errno::EHOSTDOWN=>/red/,Errno::EIO=>/red/,Errno::ESTALE=>/red/,Errno::ETIMEDOUT=>/red/,
    Errno::ENAMETOOLONG=>/muy largo/,Errno::EISDIR=>/carpeta con ese nombre/,Errno::EINVAL=>/otro nombre/,Errno::EMFILE=>/otra carpeta/}.freeze
  def test_every_export_explains_every_error_the_same_way
    CASES.each do |kind,expected|
      messages=EXPORTS.map do |action,extension|
        gone=kind==Errno::ENOENT
        target=File.join(gone ? File.join(@out,'borrada') : @out,"x#{extension}")
        error=File.stub(:rename,->(*_args) { raise kind }) { assert_raises(E,"#{action} #{kind}") { saving(target) { dispatch(action) } } }
        assert_match expected,error.message;refute_match JERGA,error.message
        error.message.sub(/«[^»]+»/,'«»')
      end
      assert_equal 1,messages.uniq.length,messages.inspect
    end
  end

  def test_a_real_name_too_long_and_a_real_missing_folder
    long=assert_raises(E) { saving(File.join(@out,"#{'ñ'*200}.json")) { dispatch('catalog_export') } }
    assert_match(/el nombre es muy largo\. Usá uno más corto\.\z/,long.message)
    missing=assert_raises(E) { saving(File.join(@out,'no','x.zip')) { dispatch('material_package_export') } }
    assert_match(/la carpeta ya no existe\. Elegí otra\.\z/,missing.message)
    assert_empty Dir.children(@out)
  end

  def test_all_txt_folder_explains_the_error_and_leaves_nothing
    workshop=PlanosSanto::Workshop.new(@model,PlanosSanto::NativeSession.new(@model),directory:@dir)
    service=Object.new;service.define_singleton_method(:board_txt) { |*_args,**_options| {'content'=>"a\r\n",'lines'=>1} }
    board={'key'=>'k','name'=>'Roble','thicknessMm'=>18}
    workshop.define_singleton_method(:board_plan) { [service,{}] }
    workshop.define_singleton_method(:board_list) { |**_options| {'boards'=>[board]} }
    workshop.define_singleton_method(:board_file_names) { |_boards| {'k'=>'Roble.txt'} }
    {Errno::ENOSPC=>/no queda espacio/,Errno::EACCES=>/no deja escribir/,Errno::ENETUNREACH=>/red/}.each do |kind,expected|
      error=File.stub(:binwrite,->(*_args) { raise kind }) { assert_raises(E) { workshop.export_boards(false,@out) } }
      assert_match expected,error.message;refute_match JERGA,error.message;assert_empty Dir.children(@out)
    end
    gone=assert_raises(E) { workshop.export_boards(false,File.join(@out,'borrada')) }
    assert_match(/la carpeta ya no existe/,gone.message)
    assert_equal ['Roble.txt'],workshop.export_boards(false,@out)['files'].map { |row| row['file'] }
  end

  def test_any_other_system_error_reaches_the_window_translated
    replies=[];@controller.define_singleton_method(:reply) { |id,result:nil,error:nil| replies << error }
    @controller.define_singleton_method(:dispatch) { |*_args| raise Errno::EACCES,'/datos/catalog.lock' }
    _out,err=capture_io { @controller.handle(JSON.generate('version'=>1,'id'=>'a','action'=>'catalog_load')) }
    assert_match(/EACCES/,err,'El detalle técnico queda en la consola')
    refute_match JERGA,replies.first;assert_match(/no deja/,replies.first)
  end

  def test_saving_the_library_explains_the_error_and_a_broken_import_too
    error=File.stub(:rename,->(*_args) { raise Errno::ENOSPC }) { assert_raises(E) { @store.save(@store.read['items'],1) } }
    assert_match(/\ANo se pudo guardar la biblioteca: no queda espacio en el disco\. La versión anterior quedó intacta\.\z/,error.message)
    broken=File.join(@out,'rota.json');File.write(broken,'{"schema":4,')
    error=UI.stub(:openpanel,broken) { assert_raises(E) { dispatch('catalog_import','revision'=>1) } }
    assert_match(/«rota\.json»/,error.message);refute_match(/JSON::|consola/,error.message)
  end

  # --- Biblioteca dañada ---
  def names(store=@store);store.read['items'].map { |row| row['name'] };end
  def grow(name);data=@store.read;@store.save(data['items']+[@store.new_item(name,'sheet')],data['revision']);end
  def recovery;dispatch('library_recovery')['damaged'];end

  def test_a_healthy_library_has_nothing_to_restore
    assert_empty recovery
    assert_raises(E) { dispatch('library_restore','kind'=>'catalog','backup'=>nil,'confirmed'=>true) }
    assert_equal ['Roble QA'],names
  end

  def test_the_last_good_copy_is_offered_and_restored_only_when_confirmed
    grow('Blanco QA');grow('Negro QA') # copias: [Roble], [Roble,Blanco]; vivo: los tres, revisión 3
    path=File.join(@dir,'catalog.json');broken='{"schema":4,"revision":3,"items":[';File.binwrite(path,broken)
    # Una copia más nueva pero cortada no cuenta como buena.
    File.binwrite(File.join(@dir,'backups','catalog-9-abcdef123456.json'),'{')
    row=recovery.first
    assert_equal %w[backup kind],row.keys.sort;assert_equal 'catalog',row['kind']
    assert_equal 2,row['backup']['count'];assert_kind_of Integer,row['backup']['savedAt']
    assert_equal broken,File.binread(path),'Mirar no restaura'
    assert_raises(E) { dispatch('library_restore','kind'=>'catalog','backup'=>row['backup']['name']) }
    assert_raises(E) { dispatch('library_restore','kind'=>'catalog','backup'=>'catalog-0-000000000000.json','confirmed'=>true) }
    assert_equal broken,File.binread(path);assert_empty @notices
    result=dispatch('library_restore','kind'=>'catalog','backup'=>row['backup']['name'],'confirmed'=>true)
    assert_equal ['Roble QA','Blanco QA'],names
    assert_equal broken,File.binread(File.join(@dir,'backups',result['setAside'])),'El dañado queda aparte'
    assert_equal ['library_restore'],@notices
    assert_empty recovery
    # Otro SketchUp que quedó con la biblioteca anterior no puede pisar la restaurada.
    assert_operator @store.read['revision'],:>,10
    assert_raises(E) { @store.save([],3) }
    # Ninguna poda se lleva el archivo apartado.
    file=File.join(@dir,'backups',result['setAside']);File.utime(0,0,file)
    25.times { |index| grow("Ficha #{index}") }
    assert File.file?(file)
  end

  def test_damaged_visual_index_and_archived_list_are_restored_too
    item=@store.read['items'].first
    archive=lambda { |value| dispatch('material_archive','catalogIds'=>[item['id']],'archived'=>value,'revision'=>1,'confirmed'=>true) }
    archive.call(true);archive.call(false);archive.call(true)
    library=PlanosSanto::MaterialLibrary.new(@model,catalog:@store,directory:@dir)
    record={'catalogId'=>item['id'],'catalogFingerprint'=>'a'*64,'assetName'=>"#{'b'*64}.skm",'assetHash'=>'b'*64,'sourceName'=>'x'}
    library.write_index('schema'=>1,'revision'=>1,'records'=>[record]);library.write_index('schema'=>1,'revision'=>2,'records'=>[record])
    %w[material-assets.json material-states.json].each { |name| File.write(File.join(@dir,name),'{') }
    error=assert_raises(E) { library.assets };assert_match(/Abrí Materiales/,error.message)
    assert_equal %w[assets states],recovery.map { |row| row['kind'] }
    recovery.each { |row| dispatch('library_restore','kind'=>row['kind'],'backup'=>row['backup']['name'],'confirmed'=>true) }
    assert_empty recovery;assert_equal 1,library.assets['records'].length;assert_equal [],library.archived_ids
    assert_equal ['Roble QA'],names
  end

  def test_without_a_good_copy_it_can_start_empty_keeping_the_damaged_file
    path=File.join(@dir,'catalog.json');File.binwrite(path,'x')
    assert_nil recovery.first['backup']
    result=dispatch('library_restore','kind'=>'catalog','backup'=>nil,'confirmed'=>true)
    assert_equal [],names;assert_equal 'x',File.binread(File.join(@dir,'backups',result['setAside']))
  end

  # No está dañada: es de una versión más nueva, un enlace o un archivo que no se deja leer.
  def test_newer_schema_links_and_unreadable_files_are_never_offered
    path=File.join(@dir,'catalog.json');File.write(path,JSON.generate('schema'=>99,'revision'=>1,'items'=>[]))
    assert_empty recovery;assert_raises(E) { dispatch('library_restore','kind'=>'catalog','backup'=>nil,'confirmed'=>true) }
    File.delete(path);File.write(File.join(@root,'otra.json'),'{');File.symlink(File.join(@root,'otra.json'),path)
    assert_empty recovery
  end

  def test_a_failed_restore_changes_nothing
    grow('Blanco QA');path=File.join(@dir,'catalog.json');File.binwrite(path,'{');row=recovery.first
    error=File.stub(:rename,->(*_args) { raise Errno::ENOSPC }) { assert_raises(E) { dispatch('library_restore','kind'=>'catalog','backup'=>row['backup']['name'],'confirmed'=>true) } }
    assert_match(/no queda espacio/,error.message);assert_equal '{',File.binread(path)
  end

  def test_the_damaged_message_says_where_to_go
    File.binwrite(File.join(@dir,'catalog.json'),'{')
    assert_match(/Abrí Materiales/,assert_raises(E) { dispatch('catalog_load') }.message)
  end

  # Materiales no abre sin modelo activo; la restauración sí.
  def test_restoring_does_not_need_an_open_model
    grow('Blanco QA');File.binwrite(File.join(@dir,'catalog.json'),'{');Sketchup.archivos_model=nil
    fresh=PlanosSanto::OfflineController.new
    row=fresh.dispatch('library_recovery',{})['damaged'].first
    fresh.dispatch('library_restore',{'kind'=>'catalog','backup'=>row['backup']['name'],'confirmed'=>true})
    assert_equal ['Roble QA'],names
  end
end
