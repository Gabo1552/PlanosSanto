# frozen_string_literal: true
require_relative 'fake_model'

module NamesEntityDouble
  attr_accessor :invalid_for_names, :locked_for_names, :fail_name_write, :fail_meta_write
  def valid?; !invalid_for_names; end
  def locked?; locked_for_names == true; end
  def names_attributes; @names_attributes ||= {}; end
  def get_attribute(dictionary, key); names_attributes[[dictionary, key]]; end
  def set_attribute(dictionary, key, value)
    names_attributes[[dictionary, key]] = value
    raise IOError, 'synthetic entity metadata write failure' if fail_meta_write
  end
  def name=(value)
    raise IOError, 'synthetic name write failure' if fail_name_write
    super
  end
end
Sketchup::ComponentInstance.prepend(NamesEntityDouble)

class NamingModelDouble < NativeModelDouble
  attr_reader :undo_states
  def initialize(model); super; @undo_states=[]; end
  def all_instances
    seen={}; result=[]
    walk=->(entities) do
      entities.each do |e|
        next unless e.is_a?(Sketchup::ComponentInstance)
        next if seen[e.object_id]
        seen[e.object_id]=true; result << e; walk.call(e.definition.entities)
      end
    end
    walk.call(entities); result
  end
  def state
    # 0.8.38: Deshacer también restaura los nombres de definición (como SketchUp); 0.8.41: y la definición de
    # cada instancia (make_unique). Clave propia: las subclases usan :definitions para lo suyo.
    { attributes:Marshal.load(Marshal.dump(attributes)),entities:all_instances.map { |e| [e,e.name,Marshal.load(Marshal.dump(e.names_attributes))] },
      instance_definitions:all_instances.map { |e| [e,e.definition] },
      definition_names:all_instances.map(&:definition).uniq.map { |d| [d,d.name] } }
  end
  def restore(snapshot)
    @attributes=Marshal.load(Marshal.dump(snapshot[:attributes]))
    snapshot[:entities].each { |e,name,attrs| e.instance_variable_set(:@name,name);e.instance_variable_set(:@names_attributes,Marshal.load(Marshal.dump(attrs))) }
    snapshot[:instance_definitions].each { |e,d| e.instance_variable_set(:@definition,d) }
    snapshot[:definition_names].each { |d,name| d.name=name }
  end
  def start_operation(name, disable_ui)
    @names_backup=state; super; true
  end
  def commit_operation; @undo_states << @names_backup; super; true; end
  def abort_operation; restore(@names_backup); @operations << [:abort]; true; end
  def undo; restore(@undo_states.pop); end
end

# 0.8.41: make_unique y atributos de definición, a pedido de cada prueba (otros dobles cuentan con que un
# componente no responda a make_unique). Imitan SketchUp, NO son SketchUp: la copia toma un nombre libre
# «Nombre#n», los atributos de la definición (copy_attributes: false simula una versión que no los copiara) y
# las mismas caras; solo esta instancia pasa a la copia.
module NamesUniqueDouble
  Dictionary=Struct.new(:name,:values) do
    def each_pair(&block);values.each_pair(&block);end
  end
  def self.attributes(definition,values={})
    unless definition.respond_to?(:attribute_dictionaries)
      store={}
      definition.define_singleton_method(:get_attribute) { |dict,key,default=nil| store.fetch(dict,{}).fetch(key,default) }
      definition.define_singleton_method(:set_attribute) { |dict,key,value| (store[dict]||={})[key]=value }
      definition.define_singleton_method(:attribute_dictionaries) { store.map { |dict,pairs| Dictionary.new(dict,pairs) } }
    end
    values.each { |(dict,key),value| definition.set_attribute(dict,key,value) }
    definition
  end
  # RB-09 (0.8.46): como la API, make_unique devuelve la misma instancia SIN crear nada cuando su definición no se
  # comparte (una sola instancia, contando las de definiciones sin colocar si el modelo las lista con
  # ApiDefinitionsDouble). Si no, crea la copia «Nombre#n» y la registra en model.definitions.
  def self.enable(entity,model,copy_attributes:true)
    entity.define_singleton_method(:make_unique) do
      source=definition
      users=source.respond_to?(:instances) ? source.instances : model.all_instances.select { |e| e.definition.equal?(source) }
      next self if users.length<=1
      taken=(model.respond_to?(:definitions) ? model.definitions.to_a : model.all_instances.map(&:definition)).map { |d| d.name.to_s }
      n=1;n+=1 while taken.include?("#{source.name}##{n}")
      copy=NamesUniqueDouble.attributes(Sketchup::Definition.new("#{source.name}##{n}","#{source.guid}-unico-#{persistent_id}",source.entities.dup))
      source.attribute_dictionaries.each { |dict| dict.each_pair { |key,value| copy.set_attribute(dict.name,key,value) } } if copy_attributes && source.respond_to?(:attribute_dictionaries)
      model.register_definition(copy) if model.respond_to?(:register_definition)
      self.definition=copy;self
    end
    entity
  end
end

# RB-09 (0.8.46): la rama de producción de NameManager (DefinitionList y ComponentDefinition#instances), que los
# dobles de antes no ejercitaban. Imita la API, NO es SketchUp:
# - model.definitions lista todas las definiciones: las colocadas, las que no están colocadas (`unplaced`, las
#   que purga «Purgar») y las que crea make_unique; Deshacer quita las creadas.
# - ComponentDefinition#instances devuelve TODAS las instancias de la definición, también las que están dentro de
#   definiciones sin colocar; count_instances es su cantidad; entityID es único.
# - name= con un nombre que ya usa otra definición deja el primer «Nombre#n» libre (como hace SketchUp).
module ApiDefinitionsDouble
  def self.install(model,unplaced:[])
    model.extend(self)
    model.instance_variable_set(:@api_definitions,[])
    seen={}
    walk=lambda do |entities|
      entities.each do |entity|
        next unless entity.is_a?(Sketchup::ComponentInstance)
        definition=entity.definition
        next if seen[definition.object_id]
        seen[definition.object_id]=true
        model.register_definition(definition)
        walk.call(definition.entities)
      end
    end
    walk.call(model.entities)
    unplaced.each { |definition| model.register_definition(definition);walk.call(definition.entities) }
    model
  end
  def definitions;@api_definitions.dup;end
  def register_definition(definition)
    return definition if @api_definitions.any? { |known| known.equal?(definition) }
    @api_definitions << definition
    model=self
    @next_entity_id=(@next_entity_id || 9000)+1
    id=@next_entity_id
    definition.define_singleton_method(:entityID) { id }
    definition.define_singleton_method(:instances) do
      (model.entities.to_a+model.definitions.flat_map { |d| d.entities.to_a }).select { |e| e.is_a?(Sketchup::ComponentInstance) && e.definition.equal?(self) }
    end
    definition.define_singleton_method(:count_instances) { instances.length }
    unless definition.singleton_class.method_defined?(:plain_name=)
      definition.singleton_class.send(:alias_method,:plain_name=,:name=)
      definition.define_singleton_method(:name=) do |value|
        taken=model.definitions.reject { |d| d.equal?(self) }.map { |d| d.name.to_s }
        value=value.to_s
        if taken.include?(value)
          n=1;n+=1 while taken.include?("#{value}##{n}")
          value="#{value}##{n}"
        end
        self.plain_name=value
      end
    end
    definition
  end
  def state;super.merge(api_definitions:@api_definitions.dup,api_names:@api_definitions.map { |d| [d,d.name] });end
  def restore(snapshot)
    super
    @api_definitions=snapshot[:api_definitions].dup
    snapshot[:api_names].each { |d,name| d.plain_name=name }
  end
end

module NamesFixture
  def self.model
    board=Fixture.board_definition
    left=Sketchup::ComponentInstance.new(11,'Lateral - Blanco',board)
    base=Sketchup::Group.new(12,'Base',board)
    nested=Sketchup::Group.new(13,'Interior estructural',Sketchup::Definition.new('Interior','nest-safe',[base]))
    root=Sketchup::Group.new(1,'Bajo Mesada',Sketchup::Definition.new('Mueble A','root-safe',[left,nested]))
    other=Sketchup::Group.new(2,'Otro mueble',Sketchup::Definition.new('Mueble B','other-safe',[Sketchup::ComponentInstance.new(21,'Base ajena',board)]))
    NamingModelDouble.new(Sketchup::Model.new([root,other],'names-synthetic','Modelo sintético de nombres',''))
  end
end
