# frozen_string_literal: true
# Synthetic-only driver, not packaged; never opens or writes a SKP.
# 0.8.49: un mueble con cantos pintados con un material sin tipo («Blanco pintado a mano»), la placa ya vinculada y los
# avisos que Ruby manda a la ventana (análisis vencido). El resto es names_bridge_driver.rb.
ENV['PLANOS_SANTO_DATA_DIR']||=File.join(ARGV.fetch(0),'datos') # 0.8.69: cada prueba con sus copias de recuperación.
require 'zlib'
require_relative 'names_double'
require_relative 'grain_double'
require_relative 'photo_material_double'
require_relative 'highlight_view_double'
$LOADED_FEATURES << 'sketchup.rb'
module Kernel
  def file_loaded?(_file); true; end
end
require_relative '../build/planos_santo/offline'

class GuiaMaterial < PhotoFixture::Material
  def planos_binding=(value);attributes[['PlanosSantoMaterial','binding_v1']]=value;end
  def delete_attribute(dict,key=nil);attributes.delete([dict,key]);true;end
end
board=GuiaMaterial.new(101,'Blanco Nature 18');board.color=Sketchup::Color.new(238,236,228)
board.set_attribute('ladb_opencutlist','type',2);board.set_attribute('ladb_opencutlist','std_thicknesses','18mm')
hand=GuiaMaterial.new(106,'Blanco pintado a mano');hand.color=Sketchup::Color.new(255,255,255)
paint=GrainDouble::KEYS.to_h { |key| [key,board] }.merge('-y'=>hand)
place=->(x) { Geom::Transformation.translation(x/25.4,0,0) }
part=lambda do |id,name,dims,x|
  Sketchup::ComponentInstance.new(id,name,GrainDouble.box(name,dims,paint),place.call(x))
end
root=Sketchup::Group.new(1,'SB M7',Sketchup::Definition.new('SB M7','guia-1',[part.call(11,'Lateral',[18,306,664],0),part.call(12,'Piso',[550,306,18],18)]),place.call(0))
model=GrainDouble::Model.new(Sketchup::Model.new([root],'guia-guid','Cocina de prueba',''))
model.materials=[board,hand];PhotoFixture.decorate(model)
selection=HighlightSelectionDouble.new([]);view=HighlightViewDouble.new
model.define_singleton_method(:selection) { selection };model.define_singleton_method(:active_view) { view }
Sketchup.instance_variable_set(:@names_model,model)

class GuiaDialog
  def execute_script(script);STDOUT.puts(JSON.generate('push'=>script));STDOUT.flush;true;end
  def visible?;true;end
  def bring_to_front;true;end
end
module GuiaWindow
  def initialize(*args);super;@dialog=GuiaDialog.new;end
end
PlanosSanto::OfflineController.prepend(GuiaWindow)
load File.join(__dir__,'names_bridge_driver.rb')
