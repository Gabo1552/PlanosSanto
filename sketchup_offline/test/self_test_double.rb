# frozen_string_literal: true
# Doble combinado para la autoprueba (0.8.52). NO es SketchUp: suma a draw_component_double materiales, atributos,
# observadores, «Hacer único», texturas posicionadas y un Deshacer que restaura todo el estado. Sirve para probar que
# la autoprueba detecta fallas (cada `break_*` rompe una promesa de la API), nunca como prueba de la extensión.
require 'json'
require 'zlib'
require 'open3'
require_relative 'draw_component_double'

module SelfTestDouble
  def self.png(width,height)
    chunk=lambda { |type,data| [data.bytesize].pack('N')+type+data+[Zlib.crc32(type+data)].pack('N') }
    rows=("\x00".b+("\x70\x56\x29\xff".b*width))*height
    "\x89PNG\r\n\x1a\n".b+chunk.call('IHDR',[width,height,8,6,0,0,0].pack('NNCCCCC'))+chunk.call('IDAT',Zlib.deflate(rows))+chunk.call('IEND',''.b)
  end
  Dictionary=Struct.new(:name,:values) do
    def keys;values.keys;end
    def [](key);values[key];end
    def each_pair(&block);values.each_pair(&block);end
  end
  class Dictionaries < Array
    def initialize(owner);@owner=owner;super(owner.stored.map { |name,values| Dictionary.new(name,values) });end
    def delete(name);@owner.stored.delete(name);self;end
    def [](name);name.is_a?(String) ? find { |row| row.name==name } : super;end
  end
  module Attributes
    def stored;@stored||={};end
    def get_attribute(dictionary,key,default=nil);stored.fetch(dictionary,{}).fetch(key,default);end
    def set_attribute(dictionary,key,value);(stored[dictionary]||={})[key]=value;end
    def attribute_dictionaries;stored.empty? ? nil : Dictionaries.new(self);end
    def entityID;@entity_id||=(SelfTestDouble.ids);end
  end
  def self.ids;@ids=(@ids||5000)+1;end
  Texture=Struct.new(:filename,:width,:height) do
    def image_width;32;end
    def image_height;32;end
  end
  class Material
    include Attributes
    attr_accessor :name,:color,:alpha
    attr_reader :texture
    def initialize(name);@name=name;@alpha=1.0;@color=Sketchup::Color.new(200,200,200);end
    def display_name;name;end
    def valid?;true;end
    def texture=(value)
      path,width,height=value.is_a?(Array) ? value : [value,1.0,1.0]
      @texture=value && Texture.new(path,width,height)
    end
    # 0.8.59: como en SketchUp 2026, la miniatura de una imagen de 32 px no se escribe (informe real del 28/12/2026).
    def write_thumbnail(path,size)
      return false if texture && size>[texture.image_width,texture.image_height].min
      File.binwrite(path,SelfTestDouble.png(size,size));true
    end
    def save_as(path);File.binwrite(path,JSON.generate('name'=>name,'stored'=>stored));true;end
  end
  # Lista observable: materiales, etiquetas y selección.
  class List
    include Enumerable
    attr_accessor :items
    def initialize(model,items=[]);@model=model;@items=items;end
    def each(&block);@items.each(&block);end
    def length;@items.length;end
    def to_a;@items.dup;end
    def observers;@observers||=[];end
    def add_observer(observer);observers << observer;true;end
    def remove_observer(observer);observers.delete(observer);true;end
    def tell(event,*args);observers.dup.each { |row| row.public_send(event,self,*args) if row.respond_to?(event) };end
    def [](name);@items.find { |row| row.name==name };end
    def remove(item);@items.delete(item);true;end
  end
  class Materials < List
    def add(name);made=Material.new(name);@items << made;tell(:onMaterialAdd,made);made;end
  end
  class Layers < List
    def add(name);self[name] || Sketchup::Layer.new(name,true).tap { |row| @items << row };end
  end
  class Selection < List
    def add(*rows);@items|=rows.flatten;tell(:onSelectionBulkChange) unless @model.break_selection;@items.length;end
    def clear;@items=[];tell(:onSelectionCleared);end
    def empty?;@items.empty?;end
  end
  # Mapa afín de la textura en la cara, como la deja Face#position_material.
  class UVHelper
    Q=Struct.new(:x,:y,:z) { def to_a;[x,y,z];end }
    def initialize(map);@map=map;end
    def get_front_UVQ(point)
      return Q.new(point.x,point.y,1.0) unless @map
      a,b,c=@map.first(3);d=(point-a);u=b-a;v=c-a
      Q.new(d.dot(u)/u.dot(u),d.dot(v)/v.dot(v),1.0)
    end
    def get_back_UVQ(point);get_front_UVQ(point);end
  end
end

module Sketchup
  Color=Struct.new(:red,:green,:blue)
  Camera=Struct.new(:eye,:target,:up,:perspective,:fov,:height) { def perspective?;perspective!=false;end }
  class Entity
    include SelfTestDouble::Attributes
  end
  class Face
    def persistent_id;@persistent_id||=SelfTestDouble.ids;end
    def texture_projected?(_front);false;end
    def texture_positioned?(front);!(@maps||{})[front].nil?;end
    def position_material(material,pairs,front)
      front ? self.material=material : self.back_material=material
      points=pairs.each_slice(2).map(&:first)
      points=[points[0],points[2],points[1]] if @model.break_texture
      (@maps||={})[front]=points;self
    end
    def get_UVHelper(front,_back,_writer);SelfTestDouble::UVHelper.new((@maps||{})[front]);end
    def mesh(_flags=0);Mesh.new(@points,(1..@points.length-2).map { |i| [1,i+1,i+2] });end
    Loop=Struct.new(:vertices) { def outer?;true;end }
    def outer_loop;Loop.new(vertices);end
    def loops;[outer_loop];end
    def edges;[];end
    def copy_to(entities)
      made=self.class.new(@model,entities,@points.dup,@normal);made.material=material;made.back_material=back_material
      made.instance_variable_set(:@maps,(@maps||{}).dup);made
    end
  end
  class ComponentInstance
    include SelfTestDouble::Attributes
    attr_writer :definition
    # La API lista todos los diccionarios; el doble de dibujo guardaba los suyos aparte.
    %i[get_attribute set_attribute attribute_dictionaries].each { |name| define_method(name,SelfTestDouble::Attributes.instance_method(name)) }
    def make_unique
      return self if definition.instances.length<=1 || @model.break_unique
      copy=@model.definitions.add(definition.name)
      copy.entities.items=definition.entities.map { |face| face.copy_to(copy.entities) }
      @definition=copy;self
    end
  end
  class ComponentDefinition
    alias plain_name= name=
    def name=(value)
      return self.plain_name=value if @model.restoring
      taken=@model.definitions.reject { |row| row.equal?(self) }.map(&:name);free=value;n=0
      free="#{value}##{n+=1}" while taken.include?(free)
      self.plain_name=@model.break_definition_name ? name : free
    end
  end
  class DefinitionList
    def add(name);made=ComponentDefinition.new(@model,'');@items << made;made.name=name;made;end
    def remove(definition);@items.delete(definition);definition.mark_deleted(true);true;end
  end
  class Entities
    def add_instance(definition,transformation);made=ComponentInstance.new(@model,definition,transformation);@items << made;made;end
    alias add_points add_face
    def add_face(*points)
      points=points.first if points.length==1 && points.first.is_a?(Array) && !points.first.first.is_a?(Numeric)
      add_points(*points.map { |point| point.is_a?(Array) ? Geom::Point3d.new(*point) : point })
    end
    def add_circle(center,normal,radius,count)
      x,y=normal.axes
      count.times.map { |i| a=2*Math::PI*i/count;center+Geom::Vector3d.new(*3.times.map { |k| radius*(Math.cos(a)*x.to_a[k]+Math.sin(a)*y.to_a[k]) }) }
    end
  end
  class ViewDouble
    attr_accessor :camera
    # Desde 2025 vpwidth y vpheight son lógicos y device_* físicos (aquí, pantalla al 150 %).
    def vpwidth;1200;end
    def vpheight;800;end
    def draw2d(*_);end
    def device_width;1800;end
    def device_height;1200;end
    attr_accessor :shift
    def screen_coords(point);Geom::Point3d.new(point.x*25.4+shift.to_f,point.y*25.4,0);end
  end
  # Como la API: load_file responde nil después de decodificar bien.
  class ImageRep
    attr_reader :width,:height,:data
    def bits_per_pixel;32;end
    def row_padding;0;end
    def load_file(path);@width,@height=File.binread(path).byteslice(16,8).unpack('NN');@data="\x00".b*(@width*@height*4);nil;end
    def set_data(width,height,_bits,_padding,data);@width=width;@height=height;@data=data;self;end
    def save_file(path);File.binwrite(path,SelfTestDouble.png(width,height));true;end
  end
  class << self
    def version;'26.0.0';end
    def platform;:platform_win;end
    def create_texture_writer;Object.new;end
    # La API dice «deshace la última transacción» y no cuándo: el doble la hace en el próximo turno, como un menú.
    def undo;model=active_model;id=UI.start_timer(0,false) { UI.stop_timer(id);model.undo! unless model.undo_stack.empty? };nil;end
  end

  class SelfTestModel < ModelDouble
    include SelfTestDouble::Attributes
    %i[get_attribute set_attribute].each { |name| define_method(name,SelfTestDouble::Attributes.instance_method(name)) }
    attr_accessor :path,:break_open_group,:break_undo,:break_unique,:break_definition_name,:break_texture,:break_selection,:restoring
    attr_reader :materials,:layers
    def initialize
      super;@path='';@materials=SelfTestDouble::Materials.new(self);@selection=SelfTestDouble::Selection.new(self)
      @layers=SelfTestDouble::Layers.new(self,[Layer.new('Untagged',true)])
      active_view.camera=Camera.new(Geom::Point3d.new(1,1,1),Geom::Point3d.new,Geom::Vector3d.new(0,0,1),true,35.0)
    end
    def pushpull_flip;false;end
    # Con un grupo abierto la API informa posiciones del mundo: al abrir y cerrar se convierten las de adentro.
    def active_path=(path)
      convert(@edit_transform.inverse) if @active_path
      @active_path=path && !path.empty? ? path : nil
      @edit_transform=(@active_path||[]).inject(Geom::Transformation.new) { |t,e| t*e.transformation }
      convert(@edit_transform) if @active_path
    end
    def convert(by);return if break_open_group;active_path.last.definition.entities.grep(ComponentInstance).each { |row| row.transformation=by*row.transformation };end
    def snapshot
      rows=[*@objects,*@collections,@definitions,@materials,*@materials.items,@layers].map do |row|
        [row,row.instance_variables.to_h { |name| value=row.instance_variable_get(name);[name,name==:@stored ? Marshal.load(Marshal.dump(value)) : value.is_a?(Array) || value.is_a?(Hash) ? value.dup : value] }]
      end
      {rows:rows,stored:Marshal.load(Marshal.dump(stored))}
    end
    def restore(state)
      @collections.each { |row| row.items=[] };@objects.each { |row| row.mark_deleted(true) }
      state[:rows].each do |row,values|
        (row.instance_variables-values.keys).each { |name| row.remove_instance_variable(name) }
        values.each { |name,value| row.instance_variable_set(name,name==:@stored ? Marshal.load(Marshal.dump(value)) : value.is_a?(Array) || value.is_a?(Hash) ? value.dup : value) }
      end
      @stored=Marshal.load(Marshal.dump(state[:stored]))
    end
    def undo!;break_undo ? nil : super;end
  end
end

# Cola de timers propia: corre todo en orden, sin esperar de verdad. `clock` avanza lo que pide cada timer.
module UI
  # 0.8.72: la ventana de la autoprueba. Corre de verdad la página del RBZ (ui/check.js) en Node; no es el Chromium de SketchUp.
  class HtmlDialog
    STYLE_DIALOG=0
    class << self;attr_accessor :silent,:tamper;end
    def initialize(_options);@callbacks={};@visible=false;end
    def set_file(path);@file=path;end
    def add_action_callback(name,&block);@callbacks[name]=block;end
    def visible?;@visible;end
    def close;@visible=false;end
    def show;@visible=true;UI.start_timer(0,false) { @callbacks['ready'].call(nil) } unless self.class.silent;end
    RUN=<<~JS
      const fs=require('fs'),[,script,input]=process.argv;const text=fs.readFileSync(0,'utf8');
      global.window=global;Object.defineProperty(global,'navigator',{value:{userAgent:'Chrome/88'},configurable:true});
      window.sketchup={ready(){},result(json){process.stdout.write(json);}};
      (0,eval)(fs.readFileSync(script,'utf8'));(0,eval)(text);
    JS
    def execute_script(text)
      out,error,done=Open3.capture3('node','-e',RUN,File.join(File.dirname(@file),'check.js'),stdin_data:text)
      raise error unless done.success?
      out=out.force_encoding('UTF-8');out=self.class.tamper.call(out) if self.class.tamper
      UI.start_timer(0,false) { @callbacks['result'].call(nil,out) }
    end
  end
  class << self
    attr_accessor :answers,:save_path
    attr_reader :messages,:now
    def reset;@repeats=1;@stopped=[];@timers=[];@messages=[];@answers=[];@save_path=nil;@now=0.0;end
    def messagebox(text,*rest);@messages << [text,*rest];@answers.empty? ? 1 : @answers.shift;end
    def savepanel(_title,_folder,_name);@save_path;end
    # Primera pantalla al 100 % y la de la vista al 150 %: son datos distintos desde 2025.
    def scale_factor(view=nil);view ? 1.5 : 1.0;end
    # repeats: antes de 2023.1 un temporizador de una vez se repite mientras hay un diálogo modal abierto
    # (UI.start_timer): el bloque corre esa cantidad de veces salvo que se lo pare adentro.
    attr_accessor :repeats
    def start_timer(delay,_repeat=false,&block);@last=(@last||0)+1;@timers << [@now+delay,@last,block];@last;end
    def stop_timer(id);(@stopped||=[]) << id;@timers.reject! { |row| row[1]==id };end
    def run(limit=5000)
      limit.times do
        row=@timers.min_by { |at,id,_block| [at,id] };return true unless row
        @timers.delete(row);@now=[@now,row[0]].max;@stopped=[]
        @repeats.times { row[2].call unless (@stopped||=[]).include?(row[1]) }
      end
      raise 'la autoprueba no termina'
    end
  end
end
