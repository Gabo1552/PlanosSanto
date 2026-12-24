# frozen_string_literal: true
# Doble de un grupo abierto. NO es SketchUp: hace lo que dice la documentación (ModelObserver#onActivePathChanged). Al
# abrir un grupo, sus piezas, caras y vértices se informan en coordenadas del mundo; al cerrarlo vuelven a ser locales.
module OpenGroupDouble
  unless Geom::Transformation.method_defined?(:inverse)
    class Geom::Transformation
      # Inversa afín (columna por eje, como Geom::Transformation#to_a).
      def inverse
        a=to_a;m=3.times.map { |r| 3.times.map { |c| a[4*c+r].to_f } }
        minor=lambda { |r,c| rows=[0,1,2]-[r];cols=[0,1,2]-[c];m[rows[0]][cols[0]]*m[rows[1]][cols[1]]-m[rows[0]][cols[1]]*m[rows[1]][cols[0]] }
        det=3.times.sum { |c| (c.odd? ? -1 : 1)*m[0][c]*minor.call(0,c) }
        inv=3.times.map { |r| 3.times.map { |c| ((r+c).odd? ? -1 : 1)*minor.call(c,r)/det } }
        t=a[12,3];result=Array.new(16,0.0);result[15]=1.0
        3.times { |r| 3.times { |c| result[4*c+r]=inv[r][c] };result[12+r]=-(3.times.sum { |k| inv[r][k]*t[k] }) }
        self.class.new(result)
      end
    end
  end

  def self.product(path);path.inject(Geom::Transformation.new) { |t,e| t*e.transformation };end
  def self.apply(point,m,w);p=point.to_a;3.times.map { |r| m[r]*p[0]+m[4+r]*p[1]+m[8+r]*p[2]+w*m[12+r] };end
  def self.convert(definition,by)
    m=by.to_a
    definition.entities.each do |entity|
      if entity.is_a?(Sketchup::Face)
        entity.mesh.points.map! { |point| Sketchup::Point.new(*apply(point,m,1)) }
        entity.normal=Sketchup::Point.new(*apply(entity.normal,m,0)) # solo giros y corrimientos
      elsif entity.respond_to?(:transformation=)
        entity.transformation=by*entity.transformation
      end
    end
  end
  # path nil o vacío: cierra lo que esté abierto.
  def self.open(model,path)
    close(model)
    return if path.nil? || path.empty?
    world=product(path);convert(path.last.definition,world)
    model.instance_variable_set(:@open_world,world);model.active_path=path
  end
  def self.close(model)
    world=model.instance_variable_get(:@open_world)
    convert(model.active_path.last.definition,world.inverse) if world
    model.instance_variable_set(:@open_world,nil);model.active_path=nil
  end
end
