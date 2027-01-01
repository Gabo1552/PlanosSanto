# frozen_string_literal: true
# Synthetic-only driver, not packaged; never opens or writes a SKP.
ENV['PLANOS_SANTO_DATA_DIR']||=File.join(ARGV.fetch(0),'datos') # 0.8.69: cada prueba con su biblioteca y sus copias de recuperación.
require_relative 'names_double'
require_relative 'cantos_double'
require_relative 'ocl_read_double'
require_relative 'highlight_view_double'
# Piezas 0.8.26 (veta): caras con textura posicionable y «Hacer único» en memoria.
require_relative 'grain_double' if ARGV[1]=='materials-cutlist-grain'
# The native API exposes name as well as display_name; library navigation uses it.
Sketchup::Material.class_eval { def name; display_name; end }
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file); true; end
end
module Sketchup
  def self.active_model
    @names_model ||= begin
      model=ARGV[1] == 'shared' ? NamingModelDouble.new(Fixture.model) : ARGV[1]=='cantos' ? CantosFixture.model : NamesFixture.model
      model=GrainDouble::Model.new(model.__getobj__) if ARGV[1]=='materials-cutlist-grain'
      OclReadFixture.prepare(model) if ARGV[1].to_s.start_with?('materials')
      if %w[materials-edges materials-cutlist materials-cutlist-pair materials-cutlist-grain materials-cutlist-hardware].include?(ARGV[1])
        board=model.materials[0];first=model.materials[1]
        second=Sketchup::Material.new(890,'Canto secundario de prueba',Sketchup::Color.new(80,80,80),1,nil);second.ocl_attributes={'type'=>4,'thickness'=>'1mm','std_widths'=>'22mm'};model.materials << second
        faces=model.entities[0].entities[0].definition.entities;faces[1].material=nil;faces[3].material=first;faces[4].material=second
        model.entities[1].material=board
      end
      # Vista «Piezas»: el segundo mueble hereda otra placa en la cara sin pintar → sección con dos materiales.
      model.entities[1].material=model.materials[2] if ARGV[1].to_s.start_with?('materials-cutlist')
      if ARGV[1]=='materials-cutlist-pair'
        # Piezas 0.8.20: un segundo «Lateral - Blanco» dentro de «Interior estructural» (otro módulo del mismo mueble).
        nested=model.entities[0].entities[1];left=model.entities[0].entities[0]
        nested.entities << Sketchup::ComponentInstance.new(14,'Lateral - Blanco',left.definition,Geom::Transformation.translation(40,0,0))
      end
      # Herrajes por nombre (0.8.36): la pieza del segundo mueble se llama Puerta.
      # 0.9.4: y está parada (610 de ancho × 720 de alto), como una puerta: acostada medía 19 de alto y ahí no entra ningún tirador.
      if ARGV[1]=='materials-cutlist-hardware'
        door=model.entities[1].entities[0];door.name='Puerta';door.transformation=Geom::Transformation.new([1,0,0,0, 0,0,720/406.4,0, 0,-1,0,0, 0,0.75,0,1])
      end
      if ARGV[1]=='materials-cutlist-grain'
        # Veta: la placa tiene textura (1000 × 500 mm) y cada pieza se puede hacer única.
        model.materials[0].texture=GrainDouble::Texture.new(1000/25.4,500/25.4)
        model.all_instances.each { |entity| GrainDouble.enable_unique(entity) }
      end
      if ARGV[1].to_s.start_with?('materials-cutlist')
        # Cámara y vista sintéticas para «ver en SketchUp» (no se dibuja nada).
        view=HighlightViewDouble.new;model.define_singleton_method(:active_view) { view }
      end
      model
    end
  end
end
module UI
  def self.savepanel(title, *_args)
    return File.join(ARGV.fetch(0), 'materiales-cantos.json') if title.include?('materiales') && ARGV[1]=='materials'
    return File.join(ARGV.fetch(0),'biblioteca-exportada.json') if title.include?('biblioteca')
    return File.join(ARGV.fetch(0),'piezas-exportadas') if title.include?('CSV')
    # 0.8.35: el paquete de obra se guarda con el nombre que propone el diálogo («<modelo>.obra.json»).
    return File.join(ARGV.fetch(0),_args[1].to_s) if title.include?('paquete de obra')
    # 0.8.55: la lista de compra de Herrajes, también con el nombre propuesto («Compra-<modelo>.csv»).
    return File.join(ARGV.fetch(0),_args[1].to_s) if title.include?('lista de compra')
    # Maderera (0.8.20): el TXT de una placa se guarda con el nombre que propone el diálogo.
    return File.join(ARGV.fetch(0),_args[1].to_s) if title.include?('TXT')
    title.include?('PDF') ? File.join(ARGV.fetch(0), 'PlanosSanto-A4.pdf') : nil
  end
  def self.openpanel(*_args);File.join(ARGV.fetch(0),'candidatos.json');end
  def self.select_directory(**_args);ARGV.fetch(0);end
end
require_relative '../build/planos_santo/offline'
if ARGV[1]=='save-revision'
  # Simulate revision IDs changing after commit and physical save, not geometry.
  # No SKP is created: the return value only exercises the native save contract.
  model=Sketchup.active_model
  model.define_singleton_method(:advance_definition_revisions) do |stage|
    all_instances.map(&:definition).uniq.each_with_index { |definition,i| definition.guid="#{stage}-#{@revision_count}-#{i}" }
    @revision_count=(@revision_count||0)+1
  end
  model.define_singleton_method(:commit_operation) { result=super();advance_definition_revisions('commit');result }
  model.define_singleton_method(:path) { File.join(ARGV.fetch(0),'modelo-SINTETICO.skp') }
  model.define_singleton_method(:save) { |_path| @simulated_saves=(@simulated_saves||0)+1;advance_definition_revisions('save');true }
end
class NamesStdioController < PlanosSanto::OfflineController
  def reply(id,result:nil,error:nil)
    STDOUT.puts(JSON.generate({'version'=>1,'id'=>id,'result'=>result,'error'=>error}));STDOUT.flush
  end
end
# This headless naming fixture records tool dispatch only. It does not render
# or activate a viewport; native PieceHighlightTool overlay has separate tests.
Sketchup.active_model.define_singleton_method(:select_tool) { |tool| @names_selected_tool=tool }
controller=NamesStdioController.new
STDIN.each_line do |line|
  msg=JSON.parse(line);model=Sketchup.active_model
  case msg['action']
  when '__names_inspect'
    geometry=model.all_instances.map do |e|
      faces=e.definition.entities.grep(Sketchup::Face).map { |f| [f.mesh(0).points.map(&:to_a),f.mesh(0).polygons, f.material&.entityID,f.back_material&.entityID] }
      [e.persistent_id,e.transformation.to_a,faces]
    end
    result={'names'=>model.all_instances.to_h { |e| [e.persistent_id.to_s,e.name] },'definitions'=>model.all_instances.map { |e| e.definition.name },'definitionGuids'=>model.all_instances.map { |e| e.definition.guid },'simulatedSaves'=>model.instance_variable_get(:@simulated_saves)||0,'operations'=>model.operations,'geometryHash'=>Digest::SHA256.hexdigest(JSON.generate(geometry)),'guide'=>PlanosSanto::GuideStore.new(model).read}
    controller.reply(msg['id'],result:result)
  when '__names_external'
    model.entities[0].name=msg.fetch('data',{}).fetch('name','Alacena externa');controller.reply(msg['id'],result:true)
  when '__names_rename'
    # 0.8.50: alguien cambia en SketchUp el nombre de una pieza que la guía ya nombró.
    data=msg.fetch('data')
    model.all_instances.find { |e| e.persistent_id.to_s==data.fetch('persistentId').to_s }.name=data.fetch('name');controller.reply(msg['id'],result:true)
  when '__names_undo'
    model.undo;controller.reply(msg['id'],result:true)
  when '__names_lock'
    # Punto 20: a locked piece is skipped on save with a notice on its row.
    id=msg.fetch('data',{}).fetch('persistentId').to_s
    model.all_instances.find { |e| e.persistent_id.to_s==id }.locked_for_names=true;controller.reply(msg['id'],result:true)
  when '__bind_material'
    # Vista «Piezas»: vincula un material del doble con una ficha de la biblioteca de prueba (sin UI de pintado).
    data=msg.fetch('data');item=PlanosSanto::CatalogStore.new(directory:ENV.fetch('PLANOS_SANTO_DATA_DIR')).read['items'].find { |row| row['id']==data.fetch('catalogId') }
    material=model.materials.find { |m| m.display_name==data.fetch('materialName') }
    material.planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(item));controller.reply(msg['id'],result:true)
  when '__delete_instance'
    # Piezas 0.8.20: una pieza borrada después de leer el listado.
    id=msg.fetch('data',{}).fetch('persistentId').to_s
    model.all_instances.find { |e| e.persistent_id.to_s==id }.invalid_for_names=true;controller.reply(msg['id'],result:true)
  when '__grain_inspect'
    # Piezas 0.8.26: veta guardada por instancia, textura posicionada y definiciones (sin SketchUp).
    controller.reply(msg['id'],result:model.all_instances.to_h do |e|
      faces=e.definition.entities.grep(Sketchup::Face)
      [e.persistent_id.to_s,{'axis'=>e.get_attribute('PlanosSantoGrain','axis_v1'),'definition'=>e.definition.guid,'positioned'=>faces.count { |f| f.respond_to?(:uv) && !f.uv.empty? },
                             'materials'=>faces.map { |f| f.material&.display_name }}]
    end)
  when '__view_inspect'
    # Piezas 0.8.20: cámara, transiciones, selección y contexto abierto del doble.
    view=model.respond_to?(:active_view) ? model.active_view : nil
    controller.reply(msg['id'],result:{'camera'=>view&.camera&.to_h,'transitions'=>view ? view.camera_calls.map(&:last) : [],
      'selection'=>model.selection.to_a.map(&:persistent_id),'activePath'=>(model.active_path || []).map(&:persistent_id)})
  when '__model_path'
    path=msg.fetch('data').fetch('path');model.define_singleton_method(:path) { path };controller.reply(msg['id'],result:true)
  when '__open_model'
    # 0.8.54: Windows abre otro archivo en la misma ventana: SketchUp entrega un objeto nuevo. `offset` cambia los ids.
    data=msg.fetch('data');path=data.fetch('path');opened=NamesFixture.model;opened.define_singleton_method(:path) { path }
    opened.entities.each { |e| e.persistent_id+=data['offset'] } if data['offset']
    Sketchup.instance_variable_set(:@names_model,opened);controller.context_changed(opened,replaced:true);controller.reply(msg['id'],result:controller.smart_state)
  when '__names_add_piece'
    # 0.8.46 (UX-04): una pieza nueva en el primer mueble después de generar las guías (persistent id 15).
    root=model.entities[0];left=root.entities[0]
    root.entities << Sketchup::ComponentInstance.new(15,msg.fetch('data',{}).fetch('name','Estante agregado'),left.definition,Geom::Transformation.translation(40,0,0))
    controller.reply(msg['id'],result:true)
  when '__names_remove_piece'
    # 0.8.46 (UX-04): la pieza se borra del modelo (sale del análisis), no solo queda inválida.
    id=msg.fetch('data',{}).fetch('persistentId')
    remove=lambda { |entities| entities.delete_if { |e| e.respond_to?(:persistent_id) && e.persistent_id==id };entities.each { |e| remove.call(e.definition.entities) if e.respond_to?(:definition) } }
    remove.call(model.entities);controller.reply(msg['id'],result:true)
  when '__lay_furniture'
    # 0.8.50: el primer mueble acostado: la veta automática de sus piezas queda en duda («Está bien» en Piezas).
    model.entities[0].transformation=Geom::Transformation.new([1,0,0,0, 0,0,1,0, 0,-1,0,0, 0,0,0,1]);controller.reply(msg['id'],result:true)
  when '__names_geometry'
    model.entities[0].transformation=Geom::Transformation.translation(3,2,1);controller.reply(msg['id'],result:true)
  else
    controller.handle(line)
  end
end
