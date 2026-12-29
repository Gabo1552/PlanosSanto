# frozen_string_literal: true
module PlanosSanto
  # 0.8.63: qué herrajes lleva UNA pieza tocada en el modelo y dónde van, calculado de su tamaño y de lo que tiene
  # alrededor. Cálculo puro en mm, sin SketchUp y sin guías generadas: el frente sale de la propia pieza (hacia dónde
  # mira y de qué lado tiene el mueble). Las medidas y las matrices son las de la ventana (ui/hardwarePlacement.ts y
  # ui/hardwareModel.ts); tests/herrajes-pincel-0863.test.ts y test/hardware_plan_test.rb comparan los mismos muebles.
  module HardwarePlan
    KINDS=%w[door drawer sliding piston].freeze
    # Hasta qué alto, cuántas bisagras.
    HINGES=[[900,2],[1600,3],[2000,4],[Float::INFINITY,5]].freeze
    RUNNERS=[300,350,400,450,500].freeze
    RUNNER_MARGIN=50
    RUNNER_BODY_MARGIN=14
    BOX_SIDE_MAX=40
    BOX_GAP=60
    # Entre un lateral de la caja del cajón y el del cuerpo: el lugar de la corredera. Dos muebles pegados no dejan tanto.
    BOX_AIR=(4..50).freeze
    END_MARGIN=110
    END_MARGIN_MIN=65
    HINGE_END=30
    HINGE_APART=60
    HINGE_REACH=10
    HINGE_SETBACK=30
    SIDE_PANEL_MAX=40
    RUNNER_ABOVE=30
    RUNNER_HEIGHT=35
    RUNNER_THICKNESS=12.5
    # 0.8.65: la corredera telescópica va al costado de la caja; la oculta, debajo, y es más larga que la caja. `above`: a
    # qué altura del canto de abajo del frente va su borde inferior si nadie la cambió.
    RUNNER_TYPES={'telescopic'=>{above:RUNNER_ABOVE,height:RUNNER_HEIGHT,thickness:RUNNER_THICKNESS,over_box:0,many:'telescópicas'},
                  'hidden'=>{above:10,height:30,thickness:45.0,over_box:10,many:'ocultas'}}.freeze
    # 0.8.65: pistones de una puerta rebatible, medidos desde el canto de arriba de la puerta: en el lateral y en la puerta.
    # `side_back` y `door_back`: cuánto más atrás de la puerta va cada punta. Cerrado mide 164 y abierto a 90°, unos 275.
    PISTON={side:250,door:90,side_back:45,door_back:10,inset:12,apart:100,longest:600,edge:20}.freeze
    PISTONS=%w[both left right].freeze
    CLOSES=%w[common soft].freeze
    # Lo que puede tener de espesor una puerta o un frente, con molduras y tirador.
    FRONT_DEPTH_MAX=80
    # Cuánto se mira detrás de un frente para saber de qué lado está el mueble.
    BODY_REACH=650
    DRAWER_BOX=/caj(?:[oó]n(?:es)?)?(?![\p{L}\p{N}])/i.freeze
    SLIDING=/(?<![\p{L}\p{N}])(?:corrediz[oa]s?|correderas?|deslizantes?)(?![\p{L}\p{N}])/i.freeze
    # Nombres que llevan herrajes, y los que además dicen qué parte de la hoja son («Puerta larguero»).
    NAMED=/(?<![\p{L}])(?:puertas?|ptas?|frentes?|ftes?|caj(?:[oó]n(?:es)?)?)(?![\p{L}])/i.freeze
    PART=/(?<![\p{L}])(?:largueros?|travesa[ñn]os?|peinazos?|parantes?|montantes?|(?:contra)?marcos?|bastidor(?:es)?|list[oó]n(?:es)?|molduras?|junquillos?|refuerzos?|tapajuntas?|panel(?:es)?|vidrios?|espejos?|tableros?|placas?|entrepa[ñn]os?|cuarter[oó]n(?:es)?)(?![\p{L}])/i.freeze
    NOT_FLAT='No parece una puerta ni un frente: tocá la hoja o el frente.'
    LYING='Está acostada: tocá una puerta o un frente parado.'
    NO_SIDES='No hay laterales a los costados: tocá el frente del cajón.'
    SIDE_NAMES={'left'=>'izquierda','right'=>'derecha'}.freeze
    NO_TOP='Arriba no hay un techo donde atornillar las bisagras.'
    NO_PISTON='No hay laterales a los dos costados donde atornillar los pistones.'
    AXES=%i[alto ancho profundidad].freeze

    module_function

    def dot(a,b);a[0]*b[0]+a[1]*b[1]+a[2]*b[2];end
    def cross(a,b);[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];end
    def scale(a,k);a.map { |n| n*k };end
    def unit(a);length=Math.sqrt(dot(a,a));length>1e-9 ? scale(a,1.0/length) : nil;end
    def size(range);range[1]-range[0];end
    def middle(range);(range[0]+range[1])/2.0;end
    def overlap(a,b);[a[1],b[1]].min-[a[0],b[0]].max;end
    def round(value,digits);result=value.to_f.round(digits);result.zero? ? 0.0 : result;end
    def text(value);round(value,1).to_s.sub(/\.0\z/,'').tr('.',',');end
    def plain(name)
      name.to_s.unicode_normalize(:nfc)
    rescue StandardError
      name.to_s
    end

    def hinge_count(height);HINGES.find { |up_to,_| height.round<=up_to }[1];end
    def runner_length(depth);room=depth.round-RUNNER_MARGIN;RUNNERS.select { |length| length<=room }.last;end
    def hinge_heights(door,count)
      margin=[END_MARGIN,[door/4.0,[END_MARGIN_MIN,(door-HINGE_APART)/2.0].min].max].min;span=door-2*margin
      Array.new(count) { |i| margin+(count>1 ? span*i/(count-1) : span/2.0) }
    end
    # Las dos puntas del pistón para una puerta de ese alto; nil si no entra. `written`: las que escribió el taller.
    def piston_at(door,written=nil)
      return written.map(&:to_f) if piston_at?(written,door)
      side=[PISTON[:side],door-40].min.to_f;own=[side,[side-160,40].max.to_f]
      own if side-own[1]>=PISTON[:apart]
    end
    def piston_at?(value,door)
      value.is_a?(Array) && value.length==2 && value.all? { |n| n.is_a?(Integer) || (n.is_a?(Float) && n.finite?) } && value[1]>=PISTON[:edge] &&
        value[0]<=door-PISTON[:edge] && (value[0]-value[1]).between?(PISTON[:apart],PISTON[:longest])
    end
    def runner_limits(front,type);[0.0,round([front-RUNNER_TYPES[type][:height],0].max,1)];end
    # Lo que se compara para saber si lo dibujado quedó viejo (hardwareSpec de la ventana).
    def spec(*parts);parts.map { |part| part.is_a?(Numeric) ? text(part) : part.to_s }.join(' ');end
    def hinge_limits(door);edge=[HINGE_END,door/4.0].min;[round(edge,1),round(door-edge,1)];end

    # Desde y hasta dónde va cada pieza en los ejes del frente. `box`: {id:,name:,min:,max:,matrix:} en mm.
    def range(box,axes)
      m=box[:matrix];low=box[:min];high=box[:max]
      AXES.to_h do |name|
        axis=axes[name];base=dot(axis,m[12,3]);from=to=base
        3.times { |i| k=dot(axis,m[i*4,3]);a=k*low[i];b=k*high[i];from+=[a,b].min;to+=[a,b].max }
        [name,[from,to]]
      end
    end
    def union(list)
      AXES.to_h { |axis| [axis,[list.map { |r| r[axis][0] }.min,list.map { |r| r[axis][1] }.max]] }
    end

    # Ejes con la vertical del modelo: `out`, hacia dónde mira la pieza (el lado se corrige después).
    def axes_for(out);up=[0.0,0.0,1.0];{alto:up,ancho:unit(cross(up,out)),profundidad:out};end
    def facing_of(box)
      m=box[:matrix]
      thin=(0..2).map { |i| scale(m[i*4,3],box[:max][i]-box[:min][i]) }.min_by { |v| dot(v,v) }
      # Una placa sin espesor (una sola cara): su normal es perpendicular a los otros dos lados.
      thin=cross(*(0..2).map { |i| scale(m[i*4,3],box[:max][i]-box[:min][i]) }.max_by(2) { |v| dot(v,v) }) if dot(thin,thin)<1e-6
      normal=unit(thin) or raise ExportError,NOT_FLAT
      raise ExportError,LYING if normal[2].abs>0.2
      unit([normal[0],normal[1],0.0])
    end

    # Las piezas que forman la puerta o el frente tocado (largueros, travesaños, panel, dos placas pegadas): las de su mismo
    # grupo que se tocan, si ese grupo es una hoja. Dos hojas enteras una al lado de la otra son dos.
    # `names`: dos piezas que se llaman puerta o frente son dos hojas aunque se toquen, salvo que estén una sobre otra.
    def parts_of(id,ranges,names={},kind=nil)
      container=id.rpartition('/').first
      return [id] if container.empty?
      near=ranges.select { |other,_| other.start_with?("#{container}/") }
      return [id] if near.length<2 || size(union(near.values)[:profundidad])>FRONT_DEPTH_MAX
      found=[id];queue=[id]
      while (current=queue.shift)
        near.each do |other,_|
          next if found.include?(other) || (kind=='sliding' && leaves?(names[current],names[other],ranges[current],ranges[other])) || !joined?(ranges[current],ranges[other],apart?(names[current],names[other],ranges[current],ranges[other],kind))
          found << other;queue << other
        end
      end
      found
    end
    def apart?(one,other,a,b,kind)
      return true if [one,other].all? { |name| name.to_s.match?(NAMED) && !name.to_s.match?(PART) }
      # Frentes de cajón sin nombre, uno arriba del otro y del mismo ancho.
      kind=='drawer' && (0..1).all? { |i| (a[:ancho][i]-b[:ancho][i]).abs<=1 } && overlap(a[:alto],b[:alto])<=1
    end
    # 0.8.64: dos corredizas, aunque estén abiertas una sobre la otra y se toquen: las dos se llaman puerta o miden lo mismo
    # y están corridas. Dos placas pegadas (una puerta de 36) no están corridas.
    def leaves?(one,other,a,b)
      return true if [one,other].all? { |name| name.to_s.match?(NAMED) && !name.to_s.match?(PART) }
      [a,b].all? { |r| [size(r[:alto]),size(r[:ancho])].min>=200 } && (size(a[:ancho])-size(b[:ancho])).abs<=1 &&
        (0..1).all? { |i| (a[:alto][i]-b[:alto][i]).abs<=1 } && (a[:ancho][0]-b[:ancho][0]).abs>1
    end
    def joined?(a,b,whole=false)
      spans=AXES.map { |axis| overlap(a[axis],b[axis]) }
      return false if spans.min< -0.5
      return true unless whole || [a,b].all? { |r| [size(r[:alto]),size(r[:ancho])].min>=200 }
      spans[0]*spans[1]>=[a,b].map { |r| size(r[:alto])*size(r[:ancho]) }.min*0.5
    end

    # Cuánto mueble hay detrás (−) y delante (+) de la pieza: el lado con más es el de adentro.
    def body_side(front,others)
      inner,outer=front[:profundidad];wide={alto:[front[:alto][0]-30,front[:alto][1]+30],ancho:[front[:ancho][0]-30,front[:ancho][1]+30]}
      behind=ahead=0.0
      others.each do |r|
        area=[overlap(wide[:alto],r[:alto]),overlap(wide[:ancho],r[:ancho])];next if area.min<=0
        behind+=area[0]*area[1]*[overlap([inner-BODY_REACH,inner],r[:profundidad]),0].max
        ahead+=area[0]*area[1]*[overlap([outer,outer+BODY_REACH],r[:profundidad]),0].max
      end
      return nil if [behind,ahead].max<=1
      behind>=ahead ? 1 : -1
    end
    # Sin nada justo detrás (una rebatible arriba de todo): el lado donde está el resto de su mueble.
    def rest_side(front,others)
      weigh=others.sum { |r| (middle(front[:profundidad])-middle(r[:profundidad]))*size(r[:alto])*size(r[:ancho])*size(r[:profundidad]) }
      weigh.abs<=1 ? nil : weigh>0 ? 1 : -1
    end

    # `boxes`: las piezas del grupo de primer nivel (o de alrededor) de la tocada. `furniture`: su mueble, si se conoce por
    # la guía; si no, el grupo más chico donde está lo que sostiene el herraje. `saved`: lado y alturas guardados en la guía, por pieza.
    # `facing`: hacia el ojo, para una hoja suelta sin nada detrás.
    # 0.8.65 `setups`: lo guardado en el modelo por pieza (cierre, tipo, alturas); `choice`: lo elegido ahora, que manda.
    def build(kind,id,boxes,furniture:nil,side:nil,saved:nil,facing:nil,setups:{},choice:{})
      raise ExportError,'Elegí Puerta, Cajón, Corrediza o Pistón.' unless KINDS.include?(kind)
      own=boxes.find { |box| box[:id]==id } or raise ExportError,'La pieza ya no está; apuntala de nuevo.'
      if %w[door piston].include?(kind) && plain(own[:name]).match?(SLIDING)
        raise ExportError,'Su nombre dice que es corrediza: elegí Corrediza.'
      end
      out=facing_of(own);axes=axes_for(out);ranges=boxes.to_h { |box| [box[:id],range(box,axes)] }
      names=boxes.to_h { |box| [box[:id],plain(box[:name])] }
      parts=parts_of(id,ranges,names,kind);front=union(ranges.values_at(*parts))
      others=ranges.reject { |other,_| parts.include?(other) }.values
      sign=body_side(front,others) || (id.include?('/') && rest_side(front,others)) || (facing && dot(out,facing)<0 ? -1 : 1)
      if sign<0
        axes=axes_for(scale(out,-1.0));ranges=boxes.to_h { |box| [box[:id],range(box,axes)] };front=union(ranges.values_at(*parts))
      end
      raise ExportError,NOT_FLAT if size(front[:profundidad])>FRONT_DEPTH_MAX || size(front[:ancho])<80 || size(front[:alto])<(kind=='drawer' ? 60 : 100)
      lead=parts.max_by { |part| [size(ranges[part][:alto]).round,-parts.index(part)] }
      setup=setup_for(kind,setups.values_at(lead,*parts).compact.first || {},choice)
      result=nil;list=scopes(id,furniture);inside=lambda { |scope| scope ? ranges.select { |other,_| other.start_with?("#{scope}/") } : around(front,ranges) }
      # Un cajón armado en su propio grupo: los costados de la caja no son los laterales, están en el grupo de afuera.
      if kind=='drawer' && (wide=list.find { |scope| scope && runner_faces(behind(front,panels(inside.call(scope),parts,names)),front,lead)[1] })
        list=[wide]
      end
      list.each do |scope|
        members=inside.call(scope)
        found=case kind
              when 'door' then door(lead,parts,front,members,axes,names,side,(saved || {}).values_at(lead,*parts).compact.first,setup)
              when 'drawer' then drawer(lead,parts,front,members,axes,names,scope,setup)
              when 'piston' then lift(lead,parts,front,members,axes,names,setup)
              else sliding(lead,parts,front,members,axes,names)
              end
        next unless found
        result=found.merge(furniture:scope || id)
        break if found[:held]
      end
      raise ExportError,kind=='piston' ? no_piston(setup['pistons']) : NO_SIDES unless result
      {setup:setup}.merge(result).merge(parts:parts,lead:lead,kind:kind,axes:axes)
    end
    # Lo que queda guardado de esa pieza: lo elegido ahora y, de antes, las medidas que siguen sirviendo.
    def setup_for(kind,own,choice)
      kept=case kind
           when 'door' then own['lift'] ? {} : own.slice('close','heights')
           when 'drawer' then choice['runner'] && choice['runner']!=(own['runner'] || 'telescopic') ? own.slice('close') : own.slice('close','runner','height')
           when 'piston' then own['lift'] ? own.slice('pistons','pistonAt') : {}
           else {}
           end
      allowed={'door'=>%w[close heights],'drawer'=>%w[close runner height],'piston'=>%w[pistons pistonAt]}.fetch(kind,[])
      setup=kept.merge(choice.slice(*allowed)).compact
      kind=='piston' ? {'lift'=>true,'pistons'=>'both'}.merge(setup) : setup
    end
    def scopes(id,furniture)
      return [furniture] if furniture
      ids=id.split('/')
      ids.length<2 ? [nil] : (1...ids.length).map { |count| ids.first(count).join('/') }.reverse
    end
    # Una pieza suelta en el modelo: lo que tiene pegado o detrás.
    def around(front,ranges)
      near={alto:50,ancho:50,profundidad:BODY_REACH}
      ranges.select { |_,r| AXES.all? { |axis| overlap([front[axis][0]-near[axis],front[axis][1]+near[axis]],r[axis])>0 } }
    end

    def point(axes,alto,ancho,profundidad)
      (0..2).map { |i| axes[:alto][i]*alto+axes[:ancho][i]*ancho+axes[:profundidad][i]*profundidad }
    end
    def matrix(x,y,z,origin)
      [*x.map { |n| round(n,6) },0.0,*y.map { |n| round(n,6) },0.0,*z.map { |n| round(n,6) },0.0,*origin.map { |n| round(n,2) },1.0]
    end
    def placement(id,kind,side,length,matrix,height=nil,**more)
      row={'pieceId'=>id,'kind'=>kind,'side'=>side,'lengthMm'=>length,'matrix'=>matrix}
      row['heightMm']=height if height
      more.each { |key,value| row[key.to_s]=value unless value.nil? };row
    end
    # Laterales y divisores del cuerpo; los de la caja del cajón quedan afuera.
    def panels(members,parts,names)
      members.reject { |id,_| parts.include?(id) || names[id].match?(DRAWER_BOX) }
             .select { |_,r| size(r[:ancho])<=SIDE_PANEL_MAX && size(r[:alto])>100 && size(r[:profundidad])>100 }
    end

    def door(lead,parts,front,members,axes,names,wanted,saved,setup={})
      sides=panels(members,parts,names).values;whole=union(members.values);inner=front[:profundidad][0];height=size(front[:alto])
      holds=lambda do |edge|
        sides.any? do |p|
          p[:ancho][0]<=edge+HINGE_REACH && p[:ancho][1]>=edge-HINGE_REACH && p[:profundidad][1]>=inner-HINGE_SETBACK &&
            p[:profundidad][0]<inner-HINGE_SETBACK && overlap(p[:alto],front[:alto])>=height/2
        end
      end
      edges={'left'=>front[:ancho][0],'right'=>front[:ancho][1]}
      nearest=middle(front[:ancho])>middle(whole[:ancho])+1 ? 'right' : 'left';other=nearest=='left' ? 'right' : 'left'
      held=edges.transform_values(&holds)
      suggested=!held[nearest] && held[other] ? other : nearest
      saved_side=saved && saved['side'];side=saved_side || wanted || suggested
      count=hinge_count(height);exact=hinge_heights(height,count);low,high=hinge_limits(height)
      # Lo escrito con la herramienta manda sobre la guía; [] es «automáticas» dicho a propósito.
      fits=lambda { |list| list.is_a?(Array) && list.length==count && list.all? { |h| h.is_a?(Numeric) && h>=low && h<=high } }
      setup=setup.reject { |key,value| key=='heights' && value!=[] && !fits.call(value) }
      written=setup['heights'] || (saved && saved['heights']);custom=fits.call(written)
      heights=custom ? written.sort : exact
      left=side=='left';x=scale(axes[:ancho],left ? 1 : -1);y=scale(axes[:profundidad],-1);z=scale(axes[:alto],left ? 1 : -1)
      note=if saved_side && wanted && wanted!=saved_side then "En la guía quedó guardada a la #{SIDE_NAMES[saved_side]}: se cambia en Herrajes."
           elsif !held[side] then "A la #{SIDE_NAMES[side]} no hay un lateral donde atornillar."
           end
      {held:held.values.any?,side:side,count:count,note:note,setup:setup,heights:heights.map { |h| round(h,1) },custom:custom,limits:[low,high],
       text:"#{count} bisagras #{'de cierre suave ' if setup['close']=='soft'}a la #{SIDE_NAMES[side]}",detail:"A #{heights.map { |h| text(h) }.join(' · ')} mm de abajo",
       placements:heights.map { |h| placement(lead,'hinge',side,nil,matrix(x,y,z,point(axes,front[:alto][0]+h,edges[side],inner)),custom ? h : round(h,1)) }}
    end

    # 0.8.65: una rebatible: las bisagras en el canto de arriba, según el ancho, y los pistones contra los laterales.
    def lift(lead,parts,front,members,axes,names,setup)
      top=front[:alto][1];inner=front[:profundidad][0];tall=size(front[:alto]);wide=size(front[:ancho])
      at=piston_at(tall,setup['pistonAt']) or raise ExportError,"La puerta mide #{text(tall)} mm de alto: no entra un pistón."
      custom=piston_at?(setup['pistonAt'],tall);setup=setup.reject { |key,_| key=='pistonAt' && !custom }
      sides=setup['pistons']=='both' ? %w[left right] : [setup['pistons']]
      faces=lift_faces(front,panels(members,parts,names).values,top-at[0]);return nil unless sides.all? { |side| faces[side] }
      count=hinge_count(wide);x=scale(axes[:alto],-1);y=scale(axes[:profundidad],-1)
      hinges=hinge_heights(wide,count).map { |w| placement(lead,'hinge','top',nil,matrix(x,y,axes[:ancho],point(axes,top,front[:ancho][0]+w,inner))) }
      roof=members.any? { |id,r| !parts.include?(id) && size(r[:alto])<=SIDE_PANEL_MAX && (r[:alto][1]-top).abs<=HINGE_REACH+SIDE_PANEL_MAX && r[:profundidad][1]>=inner-HINGE_SETBACK && overlap(r[:ancho],front[:ancho])>=wide/2 }
      rise=at[0]-at[1];out=PISTON[:side_back]-PISTON[:door_back];length=Math.sqrt(rise**2+out**2)
      dir=(0..2).map { |i| (axes[:alto][i]*rise+axes[:profundidad][i]*out)/length }
      struts=sides.map do |side|
        across=side=='left' ? faces['left']+PISTON[:inset] : faces['right']-PISTON[:inset]
        placement(lead,'piston',side,round(length,0),matrix(dir,axes[:ancho],cross(dir,axes[:ancho]),point(axes,top-at[0],across,inner-PISTON[:side_back])),spec:spec(setup['pistons'],*at))
      end
      {held:true,count:count,setup:setup,pistonAt:at,custom:custom,tall:tall,note:roof ? nil : NO_TOP,
       text:"#{struts.length==1 ? "1 pistón a la #{SIDE_NAMES[sides[0]]}" : '2 pistones'} y #{count} bisagras arriba",detail:"Pistón: a #{text(at[0])} de arriba en el lateral y a #{text(at[1])} en la puerta",placements:hinges+struts}
    end
    def no_piston(pistons);pistons=='both' ? NO_PISTON : "No hay un lateral a la #{SIDE_NAMES[pistons]} donde atornillar el pistón.";end
    # Las caras de adentro de los laterales que están en los bordes de la puerta, a la altura del pistón; nil donde no hay.
    # Con un solo pistón alcanza con la de su lado.
    def lift_faces(front,list,height)
      inner=front[:profundidad][0];center=middle(front[:ancho])
      near=list.select { |p| p[:alto][0]<=height && p[:alto][1]>=height && p[:profundidad][1]>=inner-HINGE_SETBACK && p[:profundidad][0]<inner-PISTON[:side_back] }
      left=near.map { |p| p[:ancho][1] }.select { |face| face<=center && (face-front[:ancho][0]).abs<=BOX_GAP }.max
      right=near.map { |p| p[:ancho][0] }.select { |face| face>=center && (face-front[:ancho][1]).abs<=BOX_GAP }.min
      {'left'=>left,'right'=>right}
    end

    def drawer(lead,parts,front,members,axes,names,scope,setup={})
      type=RUNNER_TYPES.key?(setup['runner']) ? setup['runner'] : 'telescopic';rule=RUNNER_TYPES[type]
      low,high=runner_limits(size(front[:alto]),type);written=setup['height'];custom=written.is_a?(Numeric) && written.between?(low,high)
      setup=setup.reject { |key,_| key=='height' && !custom }
      above=custom ? written.to_f : [rule[:above],high].min.to_f
      inner=front[:profundidad][0]
      nested=scope && lead.rpartition('/').first!=scope
      faces=runner_faces(behind(front,panels(members,parts,names)),front,lead)[0]
      return nil unless faces
      depth=size(union(members.values)[:profundidad]);box=box_length(lead,front,members,names,nested);room=body_room(parts,front,members,names)
      by_box=box ? box+rule[:over_box]+RUNNER_MARGIN : Float::INFINITY;by_room=room ? room-RUNNER_BODY_MARGIN+RUNNER_MARGIN : Float::INFINITY
      length=runner_length([depth,by_box,by_room].min)
      unless length
        raise ExportError,"La caja mide #{text(box)} mm de largo: no entra una corredera de #{RUNNERS.first}." if box && by_box<=by_room
        raise ExportError,"Detrás del frente quedan #{text(room || depth)} mm: no entra una corredera de #{RUNNERS.first}."
      end
      x=scale(axes[:profundidad],-1);y=scale(axes[:ancho],-1);half=rule[:thickness]/2
      {held:true,length:length,count:1,setup:setup,runner:type,height:round(above,1),custom:custom,limits:[low,high],
       text:"Par de correderas #{rule[:many]} de #{length} mm#{', cierre suave' if setup['close']=='soft'}",detail:"A #{text(above)} mm del canto de abajo del frente",
       placements:[['left',faces[0]+half],['right',faces[1]-half]].map { |side,face| placement(lead,'runner',side,length,matrix(x,y,axes[:alto],point(axes,front[:alto][0]+above,face,inner)),type:type=='hidden' ? type : nil,spec:spec(type,above)) }}
    end
    # La altura de siempre: dice qué laterales sirven, aunque después la corredera vaya a otra.
    def runner_bottom(front);[front[:alto][0],[front[:alto][0]+RUNNER_ABOVE,front[:alto][1]-RUNNER_HEIGHT].min].max;end
    # Los tableros detrás del frente que cubren la altura de la corredera.
    def behind(front,list)
      inner=front[:profundidad][0];bottom=runner_bottom(front)
      list.select { |_,p| p[:profundidad][1]<=inner+2 && p[:profundidad][1]>=inner-100 && p[:alto][0]<=bottom && p[:alto][1]>=bottom+RUNNER_HEIGHT }
    end
    # Las caras donde van las correderas y si las del grupo del frente son la caja del cajón: las de afuera quedan a la
    # distancia de una corredera de cada lado. Igual que runnerFaces de la ventana.
    def runner_faces(list,front,lead)
      center=middle(front[:ancho]);group="#{lead.rpartition('/').first}/"
      pick=lambda do |rows|
        left=rows.select { |p| p[:ancho][1]<=center }.max_by { |p| p[:ancho][1] };right=rows.select { |p| p[:ancho][0]>=center }.min_by { |p| p[:ancho][0] }
        left && right ? [left,right] : nil
      end
      mine,rest=list.partition { |id,_| id.start_with?(group) }.map { |rows| rows.map(&:last) }
      own=pick.call(mine);out=pick.call(rest)
      boxed=!!(own && out) && BOX_AIR.cover?(own[0][:ancho][0]-out[0][:ancho][1]) && BOX_AIR.cover?(out[1][:ancho][0]-own[1][:ancho][1])
      found=boxed ? out : pick.call(mine+rest)
      [found && [found[0][:ancho][1],found[1][:ancho][0]],boxed]
    end
    # Largo de la caja, medido en sus dos laterales (drawerBoxLength de la ventana).
    def box_length(id,front,members,names,nested)
      group="#{id.rpartition('/').first}/"
      sides=members.reject { |other,_| other==id || !other.start_with?(group) }.filter_map do |other,r|
        next if size(r[:ancho])>BOX_SIDE_MAX || size(r[:profundidad])<100 || r[:profundidad][1]>front[:profundidad][1]+1 || r[:profundidad][1]<front[:profundidad][0]-BOX_GAP
        next if overlap(front[:alto],r[:alto])<size(r[:alto])*0.6 || r[:ancho][0]<front[:ancho][0]-BOX_SIDE_MAX || r[:ancho][1]>front[:ancho][1]+BOX_SIDE_MAX
        {named:names[other].match?(DRAWER_BOX),left:middle(r[:ancho])<middle(front[:ancho]),length:size(r[:profundidad])}
      end
      measure=lambda do |found|
        left,right=[true,false].map { |side| found.select { |s| s[:left]==side }.map { |s| s[:length] }.max }
        left && right ? [left,right].min : nil
      end
      measure.call(sides.select { |s| s[:named] }) || (nested ? measure.call(sides) : nil)
    end
    # Lugar desde la cara interior del frente hasta el fondo (bodyRoom de la ventana).
    def body_room(parts,front,members,names)
      inner=front[:profundidad][0];center=middle(front[:ancho]);tall=size(front[:alto]);edge=size(front[:ancho])/2
      body=members.reject { |id,_| parts.include?(id) || names[id].match?(DRAWER_BOX) }.values
      upright=body.select { |r| size(r[:ancho])<=BOX_SIDE_MAX && overlap(front[:alto],r[:alto])>=tall*0.6 }
      side=lambda do |sign|
        near=lambda { |r| sign>0 ? r[:ancho][0]-center : center-r[:ancho][1] };far=lambda { |r| near.call(r)+size(r[:ancho]) }
        found=upright.select do |r|
          size(r[:profundidad])>=100 && r[:profundidad][1]>=inner-BOX_GAP && r[:profundidad][0]<=inner-100 && near.call(r).between?(edge-45,edge+BOX_GAP) &&
            !(r[:alto][0]>=front[:alto][0]+3 && r[:alto][1]<=front[:alto][1]-3)
        end.sort_by(&near)
        own=found.first or next nil
        found.each { |r| own=r if near.call(r)>far.call(own)+2.5 && near.call(r)<=edge+4 }
        [near.call(own),upright.select { |r| (near.call(r)-near.call(own)).abs<=3 }.map { |r| r[:profundidad][0] }.min]
      end
      left=side.call(-1);right=side.call(1)
      return nil unless left && right
      backs=body.select do |r|
        size(r[:profundidad])<=BOX_SIDE_MAX && r[:profundidad][1]<=inner-100 && overlap(front[:alto],r[:alto])>=tall*0.5 &&
          r[:ancho][0]<=center-left[0]+2 && r[:ancho][1]>=center+right[0]-2
      end
      inner-[left[1],right[1],*backs.map { |r| r[:profundidad][1] }].max
    end

    # 0.8.64: un riel arriba y otro abajo de cada hoja, de su mismo ancho y en su profundidad: con dos o tres corredizas,
    # cada una lleva los suyos. Los laterales del hueco solo dicen de qué mueble es la hoja.
    def sliding(lead,parts,front,members,axes,names)
      center=middle(front[:ancho]);depth=middle(front[:profundidad])
      beside=panels(members,parts,names).values.select { |p| p[:profundidad][0]<depth && p[:profundidad][1]>depth && overlap(p[:alto],front[:alto])>=size(front[:alto])/2 }
      held=beside.any? { |p| p[:ancho][1]<=center } && beside.any? { |p| p[:ancho][0]>=center }
      length=round(size(front[:ancho]),0)
      raise ExportError,"La hoja mide #{text(length)} mm de ancho: no sirve para un riel." unless length.between?(HardwareModel::RAIL_MIN,HardwareModel::RAIL_MAX)
      x=axes[:ancho];y=scale(axes[:profundidad],-1)
      {held:held,length:length,count:2,text:"Riel arriba y abajo de #{text(length)} mm",
       placements:[['top',front[:alto][1]],['bottom',front[:alto][0]-HardwareModel::RAIL[:height]]].map { |side,alto| placement(lead,'rail',side,length,matrix(x,y,axes[:alto],point(axes,alto,front[:ancho][0],depth))) }}
    end
  end
end
