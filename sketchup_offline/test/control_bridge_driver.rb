# frozen_string_literal: true
# 0.8.53: controlador Ruby real con un modelo sintético para el control de piezas (tests/offline/control-0853.spec.ts).
# Agrupar, borrar, copiar y Deshacer cambian las listas de entidades en memoria. NO es SketchUp y no abre ni escribe un SKP.
# ARGV: carpeta de salida y modelo («uno», «tres», «cuarenta» o «cambio»).
ENV['PLANOS_SANTO_DATA_DIR']||=File.join(ARGV.fetch(0),'datos') # 0.8.69: cada prueba con su biblioteca y sus copias de recuperación.
DIR=ARGV.fetch(0);MODEL=ARGV.fetch(1)
$LOADED_FEATURES << 'sketchup.rb'
module Kernel; def file_loaded?(_file); true; end; end
require_relative 'names_double'
require_relative 'ocl_read_double'
require_relative 'highlight_view_double'
require_relative 'grain_double'
OclReadFixture.install_ocl
Sketchup::Material.class_eval { def name; display_name; end }
module UI
  def self.savepanel(_title,*args); File.join(DIR,args[1].to_s); end
  def self.select_directory(**_args); DIR; end
end
def material(id,name,color,type,extra={})
  m=Sketchup::Material.new(id,name,Sketchup::Color.new(*color),1.0,nil);m.ocl_attributes={'type'=>type}.merge(extra);m
end
WHITE=material(101,'Blanco 18',[238,236,228],2,'std_thicknesses'=>'18mm','grained'=>false)
OAK=material(102,'Roble 18',[190,150,100],2,'std_thicknesses'=>'18mm','grained'=>false)
BACK=material(103,'Fondo 3',[245,245,240],2,'std_thicknesses'=>'3mm','grained'=>false)
EDGE=material(104,'Canto Blanco',[250,250,250],4,'thickness'=>'0.45mm','std_widths'=>'22mm')
$pid=0
def at(x,y=0,z=0); Geom::Transformation.translation(x/25.4,y/25.4,z/25.4); end
def fresh(definition); id=($did=($did||0)+1);definition.define_singleton_method(:entityID) { id };definition; end
def piece(name,dims,paint,x=0,y=0,z=0,edge:false)
  $pid+=1;sides=paint ? GrainDouble::KEYS.to_h { |key| [key,paint] } : {};sides['-y']=EDGE if edge
  Sketchup::ComponentInstance.new($pid,name,fresh(GrainDouble.box(name,dims,sides,guid:"d-#{$pid}")),at(x,y,z))
end
# «Cambiar por otro…» (0.8.56, material-cambio-0856.spec.ts): dos alacenas que comparten el estante y un zócalo bloqueado.
EDGE_OAK=material(105,'Canto Roble',[185,145,95],4,'thickness'=>'0.45mm','std_widths'=>'22mm')
def change_model
  shelf=piece('Estante doble',[550,290,18],WHITE);plinth=piece('Zócalo',[550,100,18],WHITE);plinth.locked_for_names=true
  twin=Sketchup::ComponentInstance.new($pid+=1,'Estante doble',shelf.definition,at(0))
  [base_cabinet,group('Alacena M02',[piece('Lateral izq',[18,306,664],WHITE),piece('Piso',[550,306,18],WHITE,18),shelf],1000),
   group('Alacena M03',[piece('Lateral izq',[18,306,664],WHITE),plinth,twin],2000)]
end
# Una cuña: cinco caras, no es un rectángulo.
def wedge(name,paint,x)
  $pid+=1;a,b,h=[400,300,18].map { |v| v/25.4 };v=[[0,0,0],[a,0,0],[0,b,0],[0,0,h],[a,0,h],[0,b,h]]
  faces=[[[0,2,1],[0,0,-1]],[[3,4,5],[0,0,1]],[[0,1,4,3],[0,-1,0]],[[0,3,5,2],[-1,0,0]],[[1,2,5,4],[0.6,0.8,0]]].map do |ids,normal|
    f=Sketchup::Face.new(ids.map { |i| v[i] },normal);f.material=paint;f.mesh.polygons=[[1,2,3]] if ids.length==3;f.define_singleton_method(:persistent_id) { object_id };f
  end
  Sketchup::ComponentInstance.new($pid,name,fresh(Sketchup::Definition.new(name,"d-#{$pid}",faces)),at(x))
end
def group(name,entities,x=0)
  $pid+=1;Sketchup::Group.new($pid,name,fresh(Sketchup::Definition.new(name,"g-#{$pid}",entities)),at(x))
end
# Siete piezas: cuatro de 18, un fondo de 3 y dos puertas de roble.
def base_cabinet(x=0)
  group('Bajo M01',[piece('Lateral izq',[18,560,720],WHITE,0,0,100,edge:true),piece('Lateral der',[18,560,720],WHITE,782,0,100,edge:true),
    piece('Piso',[764,560,18],WHITE,18,0,100),piece('Estante',[762,500,18],WHITE,19,40,450),piece('Fondo',[800,560,3],BACK),
    piece('Puerta izq',[396,18,716],OAK,2,-18,102),piece('Puerta der',[396,18,716],OAK,402,-18,102)],x)
end
# Tres piezas de 18.
def wall_cabinet(name,x)
  group(name,[piece('Lateral izq',[18,306,664],WHITE),piece('Lateral der',[18,306,664],WHITE,568),piece('Piso',[550,306,18],WHITE,18)],x)
end
entities=case MODEL
when 'uno' then [base_cabinet]
when 'tres'
  [base_cabinet,wall_cabinet('Alacena M02',1000),
   group('Torre M03',[piece('Lateral torre',[18,560,2000],WHITE),piece('Tapa sin pintar',[600,560,18],nil,18),wedge('Cuña',WHITE,700),piece('Tabla larga',[3000,300,18],OAK,0,600)],2000),
   piece('Regla suelta',[1000,60,18],WHITE,6000)]
when 'cambio' then change_model
when 'cuarenta' then (1..40).map { |i| wall_cabinet("Alacena #{i.to_s.rjust(2,'0')}",i*700) }
else raise "modelo desconocido: #{MODEL}"
end
MODEL_DOUBLE=GrainDouble::Model.new(Sketchup::Model.new(entities,'control-sintetico','Control sintético',''))
MODEL_DOUBLE.materials=[WHITE,OAK,BACK,EDGE,*(MODEL=='cambio' ? [EDGE_OAK] : [])]
MODEL_DOUBLE.all_instances.each { |entity| GrainDouble.enable_unique(entity) } if MODEL=='cambio'
VIEW=HighlightViewDouble.new;MODEL_DOUBLE.define_singleton_method(:active_view) { VIEW }
MODEL_DOUBLE.define_singleton_method(:select_tool) { |_tool| true }
module Sketchup; def self.active_model; MODEL_DOUBLE; end; end
require_relative '../build/planos_santo/offline'
class ControlStdioController < PlanosSanto::OfflineController
  def reply(id,result:nil,error:nil); STDOUT.puts(JSON.generate({'version'=>1,'id'=>id,'result'=>result,'error'=>error}));STDOUT.flush; end
  # En SketchUp este aviso llega a la ventana sola; acá sale como un renglón sin id y la prueba lo reenvía.
  def publish_analysis_state; STDOUT.puts(JSON.generate({'event'=>'planos-santo-analysis-state','detail'=>analysis_state}));STDOUT.flush; end
end
controller=ControlStdioController.new;UNDO=[]
# 0.8.69: con PLANOS_SANTO_MODEL_FILE el modelo tiene ruta y «guardar el SKP» escribe sus atributos ahí; al volver a
# arrancar el proceso (como si SketchUp se hubiera cerrado) el modelo abre con lo que ese archivo tenía.
if (file=ENV['PLANOS_SANTO_MODEL_FILE'])
  $current=file
  MODEL_DOUBLE.define_singleton_method(:path) { $current }
  # Model#guid cambia al guardar un modelo con cambios.
  MODEL_DOUBLE.define_singleton_method(:guid) { "sintetico-#{File.size?(file).to_i}-#{attributes.hash}" }
  MODEL_DOUBLE.define_singleton_method(:save) { |path| $current=path;File.binwrite(path,Marshal.dump(attributes));true }
  MODEL_DOUBLE.instance_variable_set(:@attributes,Marshal.load(File.binread(file))) if File.size?(file)
end
root=lambda { |id| MODEL_DOUBLE.entities.find { |e| e.persistent_id.to_s==id.to_s } or raise "No está #{id}" }
change=lambda { |&work| UNDO << MODEL_DOUBLE.entities.dup;work.call }
STDIN.each_line do |line|
  msg=JSON.parse(line);data=msg['data'] || {};list=MODEL_DOUBLE.entities
  result=case msg['action']
  when '__group' then change.call { items=data.fetch('ids').map { |id| root.call(id) };list.reject! { |e| items.include?(e) };made=group(data.fetch('name'),items);list << made;made.persistent_id }
  when '__delete' then change.call { item=root.call(data.fetch('id'));list.delete_if { |e| e.equal?(item) };true }
  when '__copy' then change.call { list << (made=base_cabinet(4000));made.name=data.fetch('name');made.persistent_id }
  when '__add_piece' then change.call { root.call(data.fetch('id')).definition.entities << piece(data.fetch('name'),[300,300,18],WHITE);true }
  # Achica o agranda una pieza de un mueble (mm), como Escalar dentro del grupo.
  when '__resize' then item=root.call(data.fetch('id')).definition.entities.find { |e| e.name==data.fetch('name') };item.definition.entities.replace(GrainDouble.box(item.name,data.fetch('dims'),GrainDouble::KEYS.to_h { |key| [key,WHITE] }).entities.to_a);true
  when '__two_boards' then GrainDouble.face(root.call(data.fetch('id')).definition.entities.find { |e| e.name==data.fetch('name') }.definition,'+z').material=OAK;true
  # Agrega una nota a la guía guardada.
  when '__note'
    raw=JSON.parse(MODEL_DOUBLE.get_attribute('PlanosSanto','guide_v1'));mueble=raw['furniture'].find { |f| f['id']==data.fetch('id') };target=mueble['pieces'].find { |p| p['name'].include?(data.fetch('name')) }
    mueble['notes'] << {'id'=>'11111111-2222-4333-8444-555555555555','pieceId'=>target['id'],'anchor'=>data.fetch('anchor'),'position'=>[718,32],'text'=>data.fetch('text')}
    MODEL_DOUBLE.set_attribute('PlanosSanto','guide_v1',JSON.generate(raw));true
  when '__undo' then list.replace(UNDO.pop);true
  # Ctrl+Z de verdad: también vuelven los acabados de las caras.
  when '__undo_model' then MODEL_DOUBLE.undo;true
  when '__ids' then list.map { |e| [e.name,e.persistent_id.to_s] }.to_h
  when '__guide' then (raw=MODEL_DOUBLE.get_attribute('PlanosSanto','guide_v1')) && JSON.parse(raw)
  when '__bind'
    item=PlanosSanto::CatalogStore.new(directory:ENV.fetch('PLANOS_SANTO_DATA_DIR')).read['items'].find { |row| row['id']==data.fetch('catalogId') }
    MODEL_DOUBLE.materials.find { |m| m.name==data.fetch('name') }.planos_binding=JSON.generate(PlanosSanto::MaterialResolver.binding_for(item));true
  else controller.handle(line);next
  end
  controller.reply(msg['id'],result:result)
end
