# frozen_string_literal: true
# 0.8.45 (UX-09): después de exportar, «Abrir» y «Abrir carpeta». El controlador anota cada archivo que escribe
# (PDF, CSV, paquete de obra, TXT) con un id al azar y la acción `open_export` solo abre lo anotado: la ventana
# nunca manda una ruta. El PDF propone el nombre de la obra en lugar de «PlanosSanto-A4.pdf».
# Dobles de la API: NO es SketchUp; UI.openURL se registra, no abre nada.
require 'minitest/autorun'
require 'minitest/mock'
require 'tmpdir'
require 'base64'
require_relative 'grain_double'
require_relative 'ocl_read_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file);true;end
end
module UI
  def self.savepanel(*_args);nil;end
  def self.select_directory(**_args);nil;end
  def self.openURL(_url);true;end
  # 0.8.46 (RB-15): 6 = IDYES, 7 = IDNO; cada prueba elige la respuesta con un stub.
  def self.messagebox(*_args);7;end
end
module Sketchup
  class << self;attr_accessor :export_open_model;end
  def self.active_model;export_open_model;end
end
require_relative '../build/planos_santo/offline'

class ExportOpenTest < Minitest::Test
  PDF="%PDF-1.4\nsintético\n%%EOF".b

  def setup
    @dir=Dir.mktmpdir;@old=ENV['PLANOS_SANTO_DATA_DIR'];ENV['PLANOS_SANTO_DATA_DIR']=@dir
    @model=NamesFixture.model;OclReadFixture.prepare(@model);Sketchup.export_open_model=@model
    @controller=PlanosSanto::OfflineController.new
    dispatch('scan');dispatch('generate','ids'=>%w[1 2])
    @opened=[]
  end
  def teardown;ENV['PLANOS_SANTO_DATA_DIR']=@old;FileUtils.remove_entry(@dir);end
  def dispatch(action,data={});@controller.dispatch(action,data);end
  def document;@controller.instance_variable_get(:@session).document;end
  def opening(&block);UI.stub(:openURL,lambda { |url| @opened << url;true },&block);end

  def furniture
    document['furniture'].map do |root|
      pieces=[]
      PlanosSanto::Exporter.each_node([root]) { |node| pieces << node if node['mesh'] }
      {'id'=>root['id'],'explosion'=>0.45,'zoom'=>1,'notes'=>[],
       'pieces'=>pieces.each_with_index.map { |node,index| {'id'=>node['id'],'name'=>node['name'],'code'=>format('P%02d',index+1)} }}
    end
  end
  def export_pdf(file_name,target)
    names=[];result=nil
    UI.stub(:savepanel,lambda { |_title,_dir,name| names << name;target }) do
      result=dispatch('pdf','furniture'=>furniture,'fingerprint'=>@controller.instance_variable_get(:@session).fingerprint,
                            'base64'=>Base64.strict_encode64(PDF),'fileName'=>file_name)
    end
    [result,names]
  end

  def test_pdf_proposes_the_name_from_the_window_and_returns_an_id_to_open_it
    folder=File.join(@dir,'Obra Pérez');Dir.mkdir(folder)
    result,names=export_pdf('Obra-Pérez-Bajo-mesada-A4-2026-12-22.pdf',File.join(folder,'Bajo #1'))
    assert_equal ['Obra-Pérez-Bajo-mesada-A4-2026-12-22.pdf'],names,'Ya no propone siempre PlanosSanto-A4.pdf'
    assert_equal File.join(folder,'Bajo #1.pdf'),result['path']
    assert_equal 'Bajo #1.pdf',result['fileName']
    assert_match(/\A\h{24}\z/,result['openId'])
    opening do
      assert_equal({'opened'=>true,'folder'=>false,'fileName'=>'Bajo #1.pdf'},dispatch('open_export','id'=>result['openId']))
      assert_equal({'opened'=>true,'folder'=>true,'fileName'=>'Obra Pérez'},dispatch('open_export','id'=>result['openId'],'folder'=>true))
    end
    encoded=File.join(@dir,'Obra Pérez').split('/').map { |part| part.b.gsub(/[^A-Za-z0-9\-._~:]/n) { |c| format('%%%02X',c.ord) } }.join('/')
    assert_equal ["file://#{encoded}/Bajo%20%231.pdf","file://#{encoded}/"],@opened
    assert_includes @opened.first,'Obra%20P%C3%A9rez','Espacios y acentos codificados: Mac no abre una URL con espacios'
  end

  def test_the_proposed_pdf_name_is_cleaned_again_in_ruby
    assert_equal 'Obra Pérez Gómez-A4.pdf',PlanosSanto::OfflineController.pdf_file_name('Obra: Pérez/Gómez-A4.pdf')
    assert_equal 'x.pdf',PlanosSanto::OfflineController.pdf_file_name('../../x')
    assert_equal 'Planos-A4.pdf',PlanosSanto::OfflineController.pdf_file_name(nil)
    assert_equal 'Planos-A4.pdf',PlanosSanto::OfflineController.pdf_file_name(' ?<>|. ')
    assert_equal 'Planos-A4.pdf',PlanosSanto::OfflineController.pdf_file_name(['no','texto'])
    long=PlanosSanto::OfflineController.pdf_file_name('A'*300)
    assert_equal 124,long.length
    _,names=export_pdf(nil,nil)
    assert_equal ['Planos-A4.pdf'],names
  end

  def test_never_opens_a_path_sent_by_the_window
    result,=export_pdf('Obra-A4.pdf',File.join(@dir,'Obra-A4.pdf'))
    other=File.join(@dir,'otro.pdf');File.binwrite(other,PDF)
    opening do
      [{'id'=>other},{'path'=>other},{'id'=>'0'*24},{'id'=>result['openId'].upcase},{},nil,{'id'=>1}].each do |data|
        error=assert_raises(PlanosSanto::ExportError) { dispatch('open_export',data) }
        assert_equal 'Ese archivo ya no se puede abrir desde acá: exportalo de nuevo.',error.message
      end
      dispatch('open_export','id'=>result['openId'],'path'=>other)
    end
    assert_equal 1,@opened.length
    assert @opened.first.end_with?('/Obra-A4.pdf'),'La ruta extra del pedido de la ventana se ignora'
  end

  def test_cancel_returns_no_id_and_a_moved_file_is_reported_without_opening
    cancelled,=export_pdf('Obra-A4.pdf',nil)
    assert_equal({'cancelled'=>true},cancelled)
    result,=export_pdf('Obra-A4.pdf',File.join(@dir,'Obra-A4.pdf'))
    File.delete(result['path'])
    opening do
      error=assert_raises(PlanosSanto::ExportError) { dispatch('open_export','id'=>result['openId']) }
      assert_equal 'No se encontró el archivo «Obra-A4.pdf»: puede haberse movido o borrado.',error.message
      dispatch('open_export','id'=>result['openId'],'folder'=>true)
    end
    assert_equal ["file://#{@dir}/"],@opened,'La carpeta sigue ahí y se puede abrir'
  end

  def test_only_the_last_twenty_exports_can_be_opened
    ids=Array.new(21) { |index| export_pdf("Obra-#{index}.pdf",File.join(@dir,"Obra-#{index}.pdf")).first['openId'] }
    assert_equal 21,ids.uniq.length
    assert_raises(PlanosSanto::ExportError) { opening { dispatch('open_export','id'=>ids.first) } }
    opening { dispatch('open_export','id'=>ids.last) }
    assert_equal 1,@opened.length
  end

  def test_a_failed_open_is_an_error_for_the_window
    result,=export_pdf('Obra-A4.pdf',File.join(@dir,'Obra-A4.pdf'))
    error=UI.stub(:openURL,false) { assert_raises(PlanosSanto::ExportError) { dispatch('open_export','id'=>result['openId']) } }
    assert_equal 'SketchUp no pudo abrirlo. Buscalo en la carpeta donde lo guardaste.',error.message
  end

  def test_csv_and_obra_package_can_be_opened
    csv=UI.stub(:savepanel,lambda { |*_args| File.join(@dir,'Piezas') }) { dispatch('cutlist_csv','csv'=>"Mueble;Nombre\r\n",'modelName'=>'Cocina') }
    assert_equal 'Piezas.csv',csv['fileName']
    opening { dispatch('open_export','id'=>csv['openId']) }
    assert_equal ["file://#{@dir}/Piezas.csv"],@opened
    cancelled=UI.stub(:savepanel,nil) { dispatch('cutlist_csv','csv'=>"Mueble\r\n",'modelName'=>'Cocina') }
    refute cancelled.key?('openId')
  end

  # Maderera: un TXT (abre su carpeta) y «Exportar todos» (la carpeta nueva es lo exportado).
  class FakeWorkshop
    def initialize(folder);@folder=folder;end
    def board_export(_key,_rotate,method: 'general');{'fileName'=>'Obra-Melamina-18mm.txt','content'=>"x\r\n"};end
    def write_board(prepared,target);File.binwrite(target,prepared['content']);{'path'=>target,'pieces'=>1};end
    def export_boards(_rotate,directory,method: 'general')
      target=File.join(directory,'Obra-maderera-20261222-1200');Dir.mkdir(target)
      {'directory'=>target,'files'=>[],'skipped'=>[]}
    end
  end
  def test_maderera_txt_and_folder_of_all_txt
    fake=FakeWorkshop.new(@dir)
    single=PlanosSanto::Workshop.stub(:new,fake) do
      UI.stub(:savepanel,lambda { |*_args| File.join(@dir,'Obra-Melamina-18mm.txt') }) { dispatch('maderera_txt','key'=>'k') }
    end
    all=PlanosSanto::Workshop.stub(:new,fake) do
      UI.stub(:select_directory,lambda { |**_args| @dir }) { dispatch('maderera_txt','all'=>true) }
    end
    assert_equal 'Obra-Melamina-18mm.txt',single['fileName']
    assert_equal 'Obra-maderera-20261222-1200',all['fileName']
    opening do
      dispatch('open_export','id'=>single['openId'],'folder'=>true)
      dispatch('open_export','id'=>all['openId'])
      dispatch('open_export','id'=>all['openId'],'folder'=>true)
    end
    folder="file://#{@dir}/Obra-maderera-20261222-1200/"
    assert_equal ["file://#{@dir}/",folder,folder],@opened,'Una carpeta exportada se abre a sí misma, nunca la de arriba'
  end

  def test_file_url_encodes_every_segment
    assert_equal 'file:///tmp/Obra%20P%C3%A9rez/Plano%20%231%25.pdf',PlanosSanto::OfflineController.file_url('/tmp/Obra Pérez/Plano #1%.pdf')
    assert_equal 'file:///tmp/Obras/',PlanosSanto::OfflineController.file_url('/tmp/Obras',folder:true)
  end

  # 0.8.46 (RB-15): «plano» tipeado sin extensión se guarda como «plano.pdf». Si ese archivo ya existía, el diálogo
  # de Windows no preguntó (el nombre no tenía extensión): ahora pregunta antes de reemplazarlo, en las cuatro salidas.
  def asking(answer)
    questions=[]
    result=UI.stub(:messagebox,lambda { |text,buttons| questions << [text,buttons];answer }) { yield }
    [result,questions]
  end
  def test_an_existing_file_reached_by_adding_the_extension_asks_before_replacing_it
    target=File.join(@dir,'plano.pdf');File.binwrite(target,'anterior')
    kept,questions=asking(7) { export_pdf('Obra-A4.pdf',File.join(@dir,'plano')).first }
    assert_equal({'cancelled'=>true},kept,'«No» cancela: no se escribe nada ni queda para abrir')
    assert_equal [["Ya existe «plano.pdf» en esa carpeta.\n¿Reemplazarlo?",4]],questions
    assert_equal 'anterior',File.binread(target)
    replaced,questions=asking(6) { export_pdf('Obra-A4.pdf',File.join(@dir,'plano')).first }
    assert_equal 1,questions.length
    assert_equal target,replaced['path']
    assert_equal PDF,File.binread(target)
    opening { dispatch('open_export','id'=>replaced['openId']) }
    assert_equal ["file://#{@dir}/plano.pdf"],@opened,'«Abrir» sigue andando después de reemplazar'
  end

  def test_a_name_typed_with_its_extension_or_a_new_file_does_not_ask
    File.binwrite(File.join(@dir,'plano.pdf'),'anterior')
    result,questions=asking(7) { export_pdf('Obra-A4.pdf',File.join(@dir,'plano.PDF')).first }
    assert_empty questions,'Con la extensión tipeada ya preguntó el diálogo del sistema'
    assert_equal File.join(@dir,'plano.PDF'),result['path']
    fresh,questions=asking(7) { export_pdf('Obra-A4.pdf',File.join(@dir,'nuevo')).first }
    assert_empty questions
    assert_equal File.join(@dir,'nuevo.pdf'),fresh['path']
  end

  def test_csv_obra_package_and_txt_also_ask_before_replacing
    csv=File.join(@dir,'Piezas.csv');File.binwrite(csv,'anterior')
    result,questions=asking(7) { UI.stub(:savepanel,lambda { |*_args| File.join(@dir,'Piezas') }) { dispatch('cutlist_csv','csv'=>"Mueble\r\n",'modelName'=>'Cocina') } }
    assert_equal({'cancelled'=>true},result);assert_equal 'anterior',File.binread(csv)
    assert_match(/«Piezas\.csv»/,questions.first.first)
    result,=asking(6) { UI.stub(:savepanel,lambda { |*_args| File.join(@dir,'Piezas') }) { dispatch('cutlist_csv','csv'=>"Mueble\r\n",'modelName'=>'Cocina') } }
    assert_equal csv,result['path'];assert_equal "\uFEFFMueble\r\n",File.read(csv,encoding:'UTF-8')

    txt=File.join(@dir,'Obra-Melamina-18mm.txt');File.binwrite(txt,'anterior')
    fake=FakeWorkshop.new(@dir)
    result,questions=asking(7) do
      PlanosSanto::Workshop.stub(:new,fake) { UI.stub(:savepanel,lambda { |*_args| File.join(@dir,'Obra-Melamina-18mm') }) { dispatch('maderera_txt','key'=>'k') } }
    end
    assert_equal({'cancelled'=>true},result);assert_equal 'anterior',File.binread(txt)
    assert_match(/«Obra-Melamina-18mm\.txt»/,questions.first.first)

    obra=File.join(@dir,'Cocina.obra.json');File.binwrite(obra,'anterior')
    names=[]
    result,questions=asking(7) do
      UI.stub(:savepanel,lambda { |*_args| File.join(@dir,'Cocina') }) do
        PlanosSanto::ObraPackage.stub(:check,lambda { |*_args,**_opts| names << :checked;{} }) { dispatch('obra_json','json'=>'{}','modelName'=>'Cocina') }
      end
    end
    assert_equal [:checked],names
    assert_equal({'cancelled'=>true},result);assert_equal 'anterior',File.binread(obra)
    assert_match(/«Cocina\.obra\.json»/,questions.first.first)
  end

  def test_a_file_open_in_another_program_gives_a_clear_message
    target=File.join(@dir,'plano.pdf')
    error=File.stub(:rename,->(*_args) { raise Errno::EACCES,target }) do
      assert_raises(PlanosSanto::ExportError) { export_pdf('Obra-A4.pdf',target) }
    end
    assert_equal 'No se pudo guardar «plano.pdf»: está abierto en otro programa (Excel, Acrobat) o la carpeta no deja escribir. Cerralo y probá de nuevo.',error.message
    assert_empty Dir.children(@dir).grep(/planos-santo/),'El temporal no queda en la carpeta'
    missing=assert_raises(PlanosSanto::ExportError) do
      UI.stub(:savepanel,lambda { |*_args| File.join(@dir,'no-existe','Piezas.csv') }) { dispatch('cutlist_csv','csv'=>"Mueble\r\n",'modelName'=>'Cocina') }
    end
    assert_equal 'No se pudo guardar «Piezas.csv»: la carpeta ya no existe. Elegí otra.',missing.message
  end

  # 0.8.50: el CSV de Piezas no puede salir con piezas que ya no están en el modelo (el paquete de obra ya lo revisaba).
  def test_csv_and_obra_package_stop_before_the_dialog_when_the_model_changed
    dialogs=0
    @model.entities[0].entities[0].name='Lateral cambiado en SketchUp'
    UI.stub(:savepanel,lambda { |*_args| dialogs+=1;File.join(@dir,'Piezas') }) do
      [['cutlist_csv',{'csv'=>"Mueble\r\n"}],['obra_json',{'json'=>'{}'}]].each do |action,data|
        assert_match(/Actualizá desde el modelo/,assert_raises(PlanosSanto::ExportError) { dispatch(action,data) }.message,action)
      end
      dispatch('scan');dispatch('generate','ids'=>%w[1 2]);assert dispatch('cutlist_csv','csv'=>"Mueble\r\n")['path']
    end
    assert_equal 1,dialogs
  end
  def test_csv_needs_generated_guides
    @controller=PlanosSanto::OfflineController.new;dispatch('scan')
    assert_match(/Primero generá las guías/,assert_raises(PlanosSanto::ExportError) { dispatch('cutlist_csv','csv'=>"Mueble\r\n") }.message)
  end
end
