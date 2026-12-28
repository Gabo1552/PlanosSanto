# frozen_string_literal: true
# 0.8.58: dos muebles con el mismo módulo repiten sus códigos (M03·P01) y esas piezas salen en el TXT sin código.
# Maderera lo avisa antes de exportar (`repeatedModules`); el TXT no cambia y nada se bloquea. Dobles: NO es SketchUp.
require 'minitest/autorun'
require 'tmpdir'
require_relative '../../sketchup/test/fake_api'
require_relative '../../sketchup/planos_santo/exporter'
require_relative '../workshop'
require_relative 'names_double'
require_relative 'ocl_read_double'
require_relative '../session'

class ModuloRepetido0858Test < Minitest::Test
  P=PlanosSanto::OrderProposal
  def setup
    @dir=Dir.mktmpdir;store=PlanosSanto::CatalogStore.new(directory:@dir)
    @model=NamesFixture.model;OclReadFixture.prepare(@model)
    sheet=store.new_item('Melamina Jade','sheet').merge('sku'=>'JADE-SINT','supplier'=>'Prueba','thicknessMm'=>19.05,'widthMm'=>1830,'lengthMm'=>2750,'grain'=>false)
    edge=store.new_item('Canto Jade','edge').merge('sku'=>'CJ-SINT','supplier'=>'Prueba','thicknessMm'=>0.8,'widthMm'=>22)
    sheet,edge=store.save([sheet,edge],0)['items']
    @model.materials[0].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(sheet))
    @model.materials[1].planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(edge))
    @session=PlanosSanto::NativeSession.new(@model);@session.scan;@session.generate(%w[1 2])
  end
  def teardown;FileUtils.remove_entry(@dir) if @dir && File.directory?(@dir);end
  def workshop(modules={},names={})
    guide={'furniture'=>@session.document['furniture'].map do |root|
      pieces=[];PlanosSanto::Exporter.each_node([root]) { |node| pieces << node if node['mesh'] }
      root['name']=names.fetch(root['id'],root['name'])
      {'id'=>root['id'],'naming'=>{'moduleCode'=>modules.fetch(root['id'],'')},'pieces'=>pieces.each_with_index.map { |node,index| {'id'=>node['id'],'name'=>node['name'],'code'=>format('P%02d',index+1)} }}
    end}
    PlanosSanto::Workshop.new(@model,@session,directory:@dir,window_guide:guide)
  end
  def details(target,method='general')
    key=target.boards(method:method)['boards'][0]['key']
    target.board_export(key,false,method:method)['content'].dup.force_encoding('UTF-8').split("\r\n").map { |line| line.split("\t")[3] }
  end

  def test_the_same_module_in_two_furniture_is_told_in_both_methods_and_never_blocks
    names={'1'=>'Alacena M03','2'=>'Bajo mesada M03'}
    %w[general experto].each do |method|
      shop=workshop({'1'=>'M03','2'=>'M03'},names);listed=shop.boards(rotate:method=='experto',method:method)
      assert_equal [{'module'=>'M03','furniture'=>['Alacena M03','Bajo mesada M03']}],listed['repeatedModules'],method
      assert(listed['boards'].all? { |board| board['problems'].empty? && board['blocker'].nil? },'El aviso no frena el TXT')
      lines=details(shop,method)
      # El TXT, como hasta la 0.8.57: el código repetido no va; el que tiene un solo mueble, sí.
      assert_includes lines,'M03·P02 Base';assert_equal 1,lines.count { |line| line.include?('M03·') }
    end
  end

  def test_the_module_can_come_from_the_name_of_a_copied_furniture
    shop=workshop({},{'1'=>'Bajo M03','2'=>'Bajo M03'})
    assert_equal [{'module'=>'M03','furniture'=>['Bajo M03','Bajo M03']}],shop.boards['repeatedModules']
  end

  def test_no_notice_with_different_modules_without_a_module_or_without_a_guide
    assert_empty workshop({'1'=>'M03','2'=>'M04'}).boards['repeatedModules']
    assert_empty workshop({'1'=>'M03'}).boards['repeatedModules']
    assert_empty PlanosSanto::Workshop.new(@model,@session,directory:@dir).boards['repeatedModules']
  end

  DOCUMENT={'furniture'=>[%w[1 Alacena],%w[2 Bajo],%w[3 Torre],%w[4 Isla]].map { |id,name| {'id'=>id,'name'=>name} }}.freeze
  def guide(modules,codes=%w[P01 P02]);{'furniture'=>modules.map { |id,code| {'id'=>id,'naming'=>{'moduleCode'=>code},'pieces'=>codes.each_with_index.map { |piece,i| {'id'=>"#{id}/#{i}",'code'=>piece} }} }};end
  ALL=%w[1 2 3 4].flat_map { |id| ["#{id}/0","#{id}/1"] }.freeze
  CODED={'detailCode'=>P::CODE_IF_ANY}.freeze

  def test_the_furniture_is_named_as_the_window_shows_it
    window=guide('1'=>'M03','2'=>'M03').merge('names'=>{'2'=>'Bajo mesada M03'})
    assert_equal ['Alacena','Bajo mesada M03'],P.repeated_modules(DOCUMENT,window,CODED,ALL)[0]['furniture']
  end

  def test_several_repeated_modules_are_grouped_and_sorted
    found=P.repeated_modules(DOCUMENT,guide('1'=>'M07','2'=>'M02','3'=>'M07','4'=>'M02'),CODED,ALL)
    assert_equal [{'module'=>'M02','furniture'=>%w[Bajo Isla]},{'module'=>'M07','furniture'=>%w[Alacena Torre]}],found
  end

  def test_nothing_to_tell_when_the_order_prints_no_codes_or_no_piece_loses_its_own
    repeated=guide('1'=>'M03','2'=>'M03')
    assert_empty P.repeated_modules(DOCUMENT,repeated,{'detailCode'=>'none'},ALL);assert_empty P.repeated_modules(DOCUMENT,repeated,{},ALL)
    refute_empty P.repeated_modules(DOCUMENT,repeated,{'detailCode'=>'module_piece'},ALL)
    assert_empty P.repeated_modules(DOCUMENT,repeated,CODED,%w[3/0]),'Ninguna de sus piezas va en un TXT'
    different=guide('1'=>'M03','2'=>'M03');different['furniture'][1]['pieces'].each_with_index { |piece,i| piece['code']="P1#{i}" }
    assert_empty P.repeated_modules(DOCUMENT,different,CODED,ALL),'Mismo módulo sin códigos repetidos: el TXT los lleva'
  end
end
