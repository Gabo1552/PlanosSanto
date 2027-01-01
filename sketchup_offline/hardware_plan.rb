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
    # 0.8.65: la corredera telescópica va al costado de la caja; la oculta, debajo, y puede ser más larga que la caja. `above`: a
    # qué altura del canto de abajo del frente va su borde inferior si nadie la cambió y, en la oculta, si no se ve la caja.
    # `behind`: lo que pide detrás del frente además de su largo (oculta: Häfele Matrix UM A50, 450 → 478).
    RUNNER_TYPES={'telescopic'=>{above:RUNNER_ABOVE,height:RUNNER_HEIGHT,thickness:RUNNER_THICKNESS,over_box:0,behind:RUNNER_BODY_MARGIN,many:'telescópicas'},
                  'hidden'=>{above:10,height:22,thickness:45.0,over_box:10,behind:28,many:'ocultas'}}.freeze
    # 0.8.66: telescópica: la caja mide el ancho interior menos esto (criterio del taller).
    TELESCOPIC={less:25.4,tolerance:1.0,hold:8}.freeze
    # 0.8.66: oculta de la ficha de Häfele (Dynapro, catálogo US, FC 8.63 y FC 8.66; no se consiguió una de Grupo Euro). El ancho INTERIOR de la caja
    # es el del mueble menos 42 con laterales de hasta 16, o menos 50 con laterales de hasta 19: son dos modelos. La caja va
    # `below` por encima de la base de la corredera, que arranca a `setback` del frente del lateral; tornillos a `screw_up`
    # de su base. Igual que HIDDEN de la ventana.
    HIDDEN={sides:[[16,42],[19,50]],over:1.0,under:2.0,below:10,setback:4,screw_up:37,screw_back:37}.freeze
    # 0.8.66: cuánto tapa la puerta del lateral para cada codo: solapada (0), media solapa (9), menos, inserta (18).
    ELBOW_FULL=12
    ELBOW_HALF=3
    ELBOWS=[0,9,18].freeze
    # 0.8.66: pistón de la ficha de Häfele (373.82.906 a 910, catálogo US FC 9.149; tampoco hay una de Grupo Euro), puerta solapada a 90°: en
    # el lateral, `below_roof` por debajo del techo y a `side_back` de su frente; en la puerta, a `door` de su canto de arriba.
    # La ficha da puertas de 305 a 610 de alto. Igual que PISTON de la ventana.
    PISTON={below_roof:238,roof:18,door:80,side_back:25,door_back:20,inset:12,apart:100,longest:600,edge:20,from:305,to:610,base:12}.freeze
    PISTONS=%w[both left right].freeze
    # 0.8.67: los kilos que sostiene UN pistón de cada fuerza (N) en puertas de esos altos (Häfele, catálogo UK 9.276, a 90°); la
    # puerta se pesa como melamina (kg/m³) con un tirador. Igual que PISTON_KG de la ventana.
    PISTON_KG={60=>[1.8,1.3,1.0,0.9],80=>[2.4,1.8,1.4,1.2],100=>[3.0,2.2,1.8,1.5],120=>[3.6,2.7,2.1,1.8],150=>[4.1,3.2,2.3,2.1]}.freeze
    PISTON_KG_HEIGHTS=[300,400,500,600].freeze
    PISTON_FORCES=PISTON_KG.keys.freeze
    LEAF={up_to:610,density:720,handle:0.2,thickest:45}.freeze
    CLOSES=%w[common soft].freeze
    # 0.9.3: alto del dibujo de cada guía de corredizas, en mm. El pedido decía 30 y 26,5 «cm»: son milímetros. Igual que RAIL_TYPES de la ventana.
    RAIL_TYPES={'closet'=>{height:30.0,name:'placard'},'office'=>{height:26.5,name:'oficina'}}.freeze
    # Igual que OPENING de ui/slidingRails.ts, que dice qué es cada una.
    OPENING={even:5,leaf:60,strip:30,apart:40,panel:40,board:60,reach:200,inset:20,least:18}.freeze
    # Lo que puede tener de espesor una puerta o un frente, con molduras y tirador.
    FRONT_DEPTH_MAX=80
    # Cuánto se mira detrás de un frente para saber de qué lado está el mueble.
    BODY_REACH=650
    DRAWER_BOX=/caj(?:[oó]n(?:es)?)?(?![\p{L}\p{N}])/i.freeze
    # 0.9.3: «Divisor cajones», de más alto que cualquier caja, es un tablero del mueble (boxPiece de la ventana).
    BOX_TALLEST=450
    UPRIGHT=/(?<![\p{L}\p{N}])(?:divis(?:or(?:es)?|i[oó]n(?:es)?)|tabiques?|parantes?|montantes?)(?![\p{L}\p{N}])/i.freeze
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
    # 0.9.3: lo que va sobre la cara de afuera de una puerta o un frente: el tirador y la cerradura. Las mismas medidas y cuentas que
    # HANDLE_RULES, LOCK_RULES, handleSpot y lockSpot de la ventana (ui/handles.ts).
    FRONTS=%w[handle lock].freeze
    HANDLE={edge:30,end:60,limit:1200,tall:1050,centers:128,tip:15}.freeze
    HANDLE_COLORS=%w[negro aluminio].freeze
    LOCK={end:20,top:30,apart:35}.freeze
    HUNG=/(?<![a-z0-9])(?:alacenas?|aere[oa]s?|colgantes?|colgad[oa]s?|superior(?:es)?|sobre\s*heladeras?)(?![a-z0-9])/.freeze
    # 0.9.4: cuándo vale ese nombre: lo mismo que LOW, OVER_TOP, FRIDGE, SUPPORT y HUNG_RULES de la ventana.
    LOW=/(?<![a-z0-9])(?:bajos?(?:\s*mesadas?)?|mesadas?|torres?|despenser[oa]s?|columnas?)(?![a-z0-9])/.freeze
    OVER_TOP=/(?:sobre|encima\s+de|arriba\s+de)\s+(?:la\s+)?mesadas?/.freeze
    FRIDGE=/(?<![a-z0-9])sobre\s*heladeras?(?![a-z0-9])/.freeze
    SUPPORT=/(?<![a-z0-9])(?:pat(?:it)?as?|zocalos?|banquinas?|mesadas?)(?![a-z0-9])/.freeze
    HUNG_RULES={floor:200,deep:450}.freeze
    MIDDLE_LEAF='es la hoja del medio: un tirador que sobresale choca con la vecina; usá uno embutido'
    CLASH='la cerradura choca con el tirador: cambiá la altura de uno de los dos'
    HANDLE_NAME=/tirador|manija/.freeze
    # Lo que va con un tirador y no lo es («Tornillo para tirador»), como ACCESSORY de la ventana.
    ACCESSORY=%r{(?<![a-z0-9])(?:para|p/|tornillos?|soportes?|topes?|tapas?|bases?|placas?|calzas?|cubre[a-z]*|embellecedor(?:es)?|plantillas?|mechas?|tarugos?|fijacion(?:es)?|adaptador(?:es)?|separador(?:es)?|suplementos?)(?![a-z0-9])}.freeze
    # 0.9.4: RAIL, BEFORE y NOT_RAIL de la ventana (ui/bars.ts): «Travesaño riel» o «Cenefa para riel» son tableros.
    MODULE_CODE=/\A.*(?<![\p{L}\p{N}])m\d+(?![\p{L}\p{N}])(.*)\z/i.freeze
    SIDE_WORDS=/(?<![\p{L}\p{N}])(?:izq\p{L}*|der\p{L}*|sup\p{L}*|inf\p{L}*|central|medio|del?|la|el)(?![\p{L}\p{N}])/i.freeze
    RAIL_NAME=/(?<![a-z0-9])(?:riel(?:es)?|carril(?:es)?)(?![a-z0-9])/.freeze
    NOT_A_RAIL=/(?<![a-z0-9])(?:lateral(?:es)?|costados?|pisos?|bases?|techos?|tapas?|estantes?|repisas?|travesanos?|liston(?:es)?|divisor(?:es|ias?)?|division(?:es)?|parantes?|fajas?|fondos?|traser[oa]s?|respaldos?|banquinas?|zocalos?|refuerzos?|cenefas?|puertas?|hojas?|frentes?|cajon(?:es)?|panel(?:es)?|vidrios?|espejos?|para|p|soportes?|tornillos?|topes?|tapitas?|terminal(?:es)?|union(?:es)?|escuadras?|esquineros?|conector(?:es)?|clips?|fijacion(?:es)?|grampas?|mechas?|juntas?|burletes?|porta[a-z]*|ganchos?|perchas?|mesadas?|kits?|lat|trav|div|est|contra[\s-]*frentes?|rosetas?|bridas?|sop)(?![a-z0-9])/.freeze
    OTHER_RAIL=/(?<![a-z0-9])(?:telescopic[oa]s?|ocult[oa]s?|caj(?:on(?:es)?)?|cortinas?|leds?|alacenas?|colgar|colgador(?:es)?|colgantes?|din|barral(?:es)?|cuadros?|luces|iluminacion|kits?|sistemas?)(?![a-z0-9])/.freeze
    DRAWER_NAME=/(?<![\p{L}\p{N}])(?:ftes?|frentes?[\s_-]+(?:de\s+los\s+|del?\s+)?caj(?:[oó]n(?:es)?)?\d*|del\s+caj)(?![\p{L}\p{N}])/i.freeze
    HAS_HANDLE='Ya tiene un tirador dibujado.'
    # 0.9.3 · LED: cuánto se aparta el perfil del borde elegido y el tramo más corto que se pone.
    LED={margin:30,shortest:100}.freeze
    LED_STANDING='Está parada: tocá una pieza acostada, como un estante, un techo o un piso.'
    BACK=/(?<![\p{L}])(?:fondos?|traser[oa]s?|respaldos?|espaldas?)(?![\p{L}])/i.freeze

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

    def fold(name);name.to_s.unicode_normalize(:nfd).gsub(/[\u0300-\u036f]/,'').downcase;rescue StandardError;name.to_s.downcase;end
    def hung?(*names);names.any? { |name| fold(name).match?(HUNG) };end
    # 0.9.4: un riel ya dibujado como pieza: railName(pieceName(…)) de la ventana.
    def rail_name?(name)
      rest=MODULE_CODE.match(name.to_s);rest=rest && rest[1];text=fold(rest && rest.gsub(SIDE_WORDS,'').match?(/\p{L}/) ? rest : name);match=RAIL_NAME.match(text)
      !!match && !match.pre_match.match?(NOT_A_RAIL) && !text.match?(OTHER_RAIL)
    end
    # 0.9.4: si un mueble con ese nombre va colgado (`hangs` de la ventana): [va colgado, podría ser un bajo]. `whole`: todo el mueble.
    def hangs(name,whole,pieces)
      return [false,false] if whole.nil? || !hung?(name) || fold(name).gsub(OVER_TOP,' ').match?(LOW)
      return [true,false] if whole[:alto][0]>HUNG_RULES[:floor]
      hung=size(whole[:alto])<=HANDLE[:limit]+0.5 && pieces.none? { |piece| fold(piece).match?(SUPPORT) }
      [hung,hung && size(whole[:profundidad])>HUNG_RULES[:deep] && !fold(name).match?(FRIDGE)]
    end
    # Cada grupo que tiene la pieza se mira con sus propias medidas; si alguno dice que es de piso, no hay ninguno colgado.
    def hung_by(groups,ranges,names)
      return [false,false] if groups.nil? || groups.values.any? { |name| fold(name).gsub(OVER_TOP,' ').match?(LOW) }
      found=groups.map { |id,name| own=ranges.select { |other,_| other.start_with?("#{id}/") };hangs(name,own.empty? ? nil : union(own.values),names.values_at(*own.keys)) }.select(&:first)
      [!found.empty?,!found.empty? && found.all?(&:last)]
    end
    # Donde no entra, no se coloca ni se compra (handleFits de la ventana).
    def handle_fits?(centers,long);centers+HANDLE[:tip]*2<=long+0.05;end
    def handle_name?(name);match=HANDLE_NAME.match(fold(name));!!match && !match.pre_match.match?(ACCESSORY);end

    def hinge_count(height);HINGES.find { |up_to,_| height.round<=up_to }[1];end
    def runner_length(depth);room=depth.round-RUNNER_MARGIN;RUNNERS.select { |length| length<=room }.last;end
    def hinge_heights(door,count)
      margin=[END_MARGIN,[door/4.0,[END_MARGIN_MIN,(door-HINGE_APART)/2.0].min].max].min;span=door-2*margin
      Array.new(count) { |i| margin+(count>1 ? span*i/(count-1) : span/2.0) }
    end
    # Las dos puntas del pistón para una puerta de ese alto; nil si no entra. `written`: las que escribió el taller.
    # `roof`: cuánto tapa la puerta del techo.
    def piston_at(door,written=nil,roof=nil)
      return written.map(&:to_f) if piston_at?(written,door)
      side=round([PISTON[:below_roof]+(roof || PISTON[:roof]),door-40].min,1);own=[side,round([[side-155,PISTON[:door]].min,40].max,1)]
      own if side-own[1]>=PISTON[:apart]
    end
    # Lo que la ficha del pistón no cubre de esa puerta.
    def piston_issues(door,codo)
      height=if door<PISTON[:from] then "la ficha del pistón empieza en puertas de #{PISTON[:from]} mm de alto: probá antes de agujerear"
             elsif door>PISTON[:to] then "la ficha del pistón llega a puertas de #{PISTON[:to]} mm de alto: confirmá la fuerza"
             end
      [height,codo.to_i>0 ? 'la ficha del pistón es para puerta solapada: probá antes de agujerear' : nil].compact
    end
    # Los kilos que sostienen `count` pistones de esa fuerza (pistonHolds de la ventana).
    def piston_holds(force,door,count)
      heights=PISTON_KG_HEIGHTS;moments=heights.each_with_index.map { |height,i| PISTON_KG[force][i]*height };tall=[door,heights[0]].max
      following=heights.index { |height| height>=tall }
      moment=if following.nil? then moments.last
             elsif following.zero? then moments[0]
             else moments[following-1]+(moments[following]-moments[following-1])*(tall-heights[following-1])/(heights[following]-heights[following-1]).to_f
             end
      moment/tall.to_f*count
    end
    # Lo que pesa la puerta y la fuerza que lleva cada pistón (pistonLoad de la ventana); sin fuerza, no hay una que alcance.
    def piston_load(size,count,chosen=nil,custom=false)
      tall,wide,thick=size;kg=thick>LEAF[:thickest] ? nil : tall*wide*thick*LEAF[:density]/1e9+LEAF[:handle];known=tall<=LEAF[:up_to]
      enough=lambda { |force,n| !kg.nil? && piston_holds(force,tall,n)>=kg }
      auto=known ? PISTON_FORCES.find { |force| enough.call(force,count) } : nil;force=chosen || auto;issues=[]
      plain=lambda { |tenths| text(tenths/10.0) }
      if kg.nil? then issues << 'la puerta no parece una hoja de melamina: elegí la fuerza del pistón según su peso'
      elsif known && (force.nil? || !enough.call(force,count))
        most=force || 150;one=count==1
        said="la puerta pesa unos #{plain.call((kg*10-1e-6).ceil)} kg y #{one ? 'un pistón' : 'dos pistones'} de #{most} N #{one ? 'sostiene' : 'sostienen'} hasta #{plain.call((piston_holds(most,tall,count)*10+1e-6).floor)}"
        issues << "#{said}: #{auto ? "va de #{auto} N" : one && enough.call(150,2) ? 'poné dos' : 'hace falta otro elevador'}"
      end
      issues << 'la fuerza sale de las medidas de la ficha: con otras puntas, probá antes de agujerear' if custom && force
      {kg:kg,force:force,issues:issues}
    end
    # `inset`: la puerta va metida entre los tableros. Una que va por delante y no tapa nada no se sabe cómo es: nil.
    def elbow_for(cover,inset);cover>=ELBOW_FULL ? 0 : cover>=ELBOW_HALF ? 9 : inset ? 18 : nil;end
    # Lo que esa caja no cumple para esa corredera (boxIssues de la ventana). `faces`: los laterales del mueble; si son los de la
    # propia caja (un cajón suelto, sin mueble), no hay contra qué comparar.
    # 0.9.1: `at`, el canto de abajo del frente y la altura de la corredera sobre él.
    def box_issues(type,box,faces,length,at=nil)
      same=lambda { |a,b| a[:ancho].zip(b[:ancho]).all? { |x,y| (x-y).abs<=0.5 } }
      return [] if box.nil? || same.call(box[:left],faces[0]) || same.call(box[:right],faces[1])
      own=box[:right][:ancho][1]-box[:left][:ancho][0];inside=faces[1][:ancho][0]-faces[0][:ancho][1]
      width=lambda do |wanted,under,over|
        next [] unless own-wanted>over || wanted-own>under
        ["la caja mide #{text(own)} mm de ancho y para esta corredera va de #{text(wanted)}: le #{own>wanted ? 'sobran' : 'faltan'} #{text((own-wanted).abs)}"]
      end
      if type=='telescopic'
        half=RUNNER_TYPES['telescopic'][:height]/2.0;low=[box[:left],box[:right]].map { |side| side[:alto][0] }.max;high=[box[:left],box[:right]].map { |side| side[:alto][1] }.min
        from,to=[low+TELESCOPIC[:hold],high-TELESCOPIC[:hold]].map { |edge| [edge-half-at[0],0].max } if at
        off=at && to>from && (at[1]<from-0.5 || at[1]>to+0.5) ? ["la corredera a #{text(at[1])} mm del canto de abajo del frente queda fuera de la caja: va entre #{text(from)} y #{text(to)}"] : []
        return off+width.call(inside-TELESCOPIC[:less],TELESCOPIC[:tolerance],TELESCOPIC[:tolerance])
      end
      thick=[box[:left],box[:right]].map { |side| size(side[:ancho]) };most=thick.max;up_to,less=HIDDEN[:sides].find { |limit,_| most<=limit+0.3 }
      return ["los laterales de la caja son de #{text(most)} mm y la oculta lleva hasta 19"] unless up_to
      issues=width.call(inside-less+thick.sum,HIDDEN[:under],HIDDEN[:over])
      issues << "con laterales de #{text(most)} mm hace falta una oculta para caja de 19; la común es hasta 16" if up_to>16
      issues << "la caja mide #{text(box[:length])} mm de largo y la oculta de #{length} pide una de #{length}" if length && (box[:length]>length+2 || box[:length]<length-12)
      issues
    end
    # 0.8.72: las dos correderas arrancan a la par (runnerShift de la ventana): [desde dónde, avisos]; nil, cada una desde su frente.
    def runner_shift(type,inner,fronts)
      low,high=fronts.minmax.map { |front| [front,inner].min };gap=high-low;return [nil,[]] if gap<=3
      return [high,["un lateral está #{text(gap)} mm más atrás que el otro y la oculta arranca en el frente: emparejalos"]] if type=='hidden'
      [low,["un lateral está #{text(gap)} mm más atrás que el otro: las dos correderas arrancan ahí, y en la caja también van #{text(gap)} más atrás"]]
    end
    def sentence(issue);issue && "#{issue[0].upcase}#{issue[1..-1]}.";end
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
    # 0.9.3 `fronts`: el tirador que se usa ({centers:,color:}), `handle:` si la pieza lleva uno, `with:` lo que ya tiene dibujado y hay que
    # rehacer con ella, `names:` cómo se llama cada grupo que la tiene ({id=>nombre}), para saber si va colgada. `leaf`: qué es la hoja, si ya se sabe.
    def build(kind,id,boxes,furniture:nil,side:nil,saved:nil,facing:nil,setups:{},choice:{},fronts:{},leaf:nil)
      raise ExportError,'Elegí Puerta, Cajón, Corrediza o Pistón.' unless KINDS.include?(kind) || FRONTS.include?(kind)
      own=boxes.find { |box| box[:id]==id } or raise ExportError,'La pieza ya no está; apuntala de nuevo.'
      asked=FRONTS.include?(kind) ? kind : nil;kind=leaf || leaf_of(own,setups[id]) if asked
      if %w[door piston].include?(kind) && plain(own[:name]).match?(SLIDING)
        raise ExportError,'Su nombre dice que es corrediza: elegí Corrediza.'
      end
      out=facing_of(own);axes=axes_for(out);ranges=boxes.to_h { |box| [box[:id],range(box,axes)] }
      names=boxes.to_h { |box| [box[:id],plain(box[:name])] }
      parts=parts_of(id,ranges,names,kind);front=union(ranges.values_at(*parts))
      others=ranges.reject { |other,_| parts.include?(other) }.values
      # 0.9.3: la otra hoja de una corrediza, por delante o por detrás, no dice de qué lado está el mueble.
      others=others.reject { |r| leaf_like?(r,front) } if kind=='sliding'
      sign=body_side(front,others) || (id.include?('/') && rest_side(front,others)) || (facing && dot(out,facing)<0 ? -1 : 1)
      if sign<0
        axes=axes_for(scale(out,-1.0));ranges=boxes.to_h { |box| [box[:id],range(box,axes)] };front=union(ranges.values_at(*parts))
      end
      raise ExportError,NOT_FLAT if size(front[:profundidad])>FRONT_DEPTH_MAX || size(front[:ancho])<(asked ? 40 : 80) || size(front[:alto])<(kind=='drawer' ? 60 : 100)
      lead=parts.max_by { |part| [size(ranges[part][:alto]).round,-parts.index(part)] }
      stored=setups.values_at(lead,*parts).compact.first || {}
      setup=asked ? front_setup(asked,stored,choice) : setup_for(kind,stored,choice)
      scope_members=nil;result=nil;list=scopes(id,furniture);inside=lambda { |scope| scope ? ranges.select { |other,_| other.start_with?("#{scope}/") } : around(front,ranges,kind=='sliding') }
      # Un cajón armado en su propio grupo: los costados de la caja no son los laterales, están en el grupo de afuera.
      # 0.9.3: también si la caja está en otro grupo que el frente.
      if kind=='drawer' && (wide=list.find { |scope| scope && boxed_in?(lead,parts,front,inside.call(scope),names,scope) })
        list=[wide]
      end
      list.each do |scope|
        members=inside.call(scope)
        found=asked ? front_scope(kind,lead,parts,front,members,axes,names,side,(saved || {}).values_at(lead,*parts).compact.first,setup) : case kind
              when 'door' then door(lead,parts,front,members,axes,names,side,(saved || {}).values_at(lead,*parts).compact.first,setup)
              when 'drawer' then drawer(lead,parts,front,members,axes,names,scope,setup)
              when 'piston' then lift(lead,parts,front,members,axes,names,setup)
              else sliding(parts,front,members,axes,names,setups,choice)
              end
        next unless found
        # Entre el módulo de la hoja y el grupo de afuera, donde se ve más del hueco.
        next if result && found[:seen] && found[:seen]<=result[:seen]
        result=found.merge(furniture:scope || id);scope_members=members
        break if found[:held]
      end
      raise ExportError,kind=='piston' ? no_piston(setup['pistons']) : NO_SIDES unless result
      result={setup:setup}.merge(result).merge(parts:parts,lead:lead,kind:kind,axes:axes)
      result[:setup]=setup.merge(result[:setup]) if result[:rail_lead] # Poner la guía no olvida el tirador ni la cerradura de esa hoja.
      wanted=[asked,*fronts[:with]].compact.uniq;return result if wanted.empty?
      put_fronts(result,asked,wanted,fronts.merge(hung:hung_by(fronts[:names],ranges,names)),front,scope_members,names)
    end

    # ---- 0.9.3: tirador y cerradura.
    # Qué es la hoja tocada, si nadie lo dijo: por lo guardado, por el nombre y, si no, por la forma.
    def leaf_of(box,setup=nil)
      return 'piston' if setup && setup['lift']
      name=plain(box[:name]);return 'sliding' if name.match?(SLIDING)
      return 'drawer' if name.match?(DRAWER_NAME)
      return 'door' if name.match?(/(?<![\p{L}])(?:puertas?|ptas?)(?![\p{L}])/i)
      spans=range(box,axes_for(facing_of(box)));size(spans[:alto])<=400 && size(spans[:ancho])>size(spans[:alto]) ? 'drawer' : 'door'
    end
    # Todo lo que ya tenía la pieza, con lo elegido ahora. «Automática» conserva una altura escrita, como en los demás herrajes.
    def front_setup(kind,own,choice)
      return own.merge('lock'=>choice['lock'] || (own['lock'].is_a?(Numeric) ? own['lock'] : true)) if kind=='lock'
      wanted=choice['handle'] || 'auto'
      own.merge('handle'=>wanted=='auto' && own['handle'].is_a?(Numeric) && !choice['retyped'] ? own['handle'] : wanted)
    end
    def front_scope(kind,lead,parts,front,members,axes,names,side,saved,setup)
      sides=panels(members,parts,names)
      case kind
      when 'door' then door(lead,parts,front,members,axes,names,side,saved,setup).slice(:held,:side)
      when 'drawer' then {held:!!runner_faces(behind(front,sides),front,lead)[0]}
      when 'piston' then {held:lift_faces(front,sides.values,middle(front[:alto])).values.all?}
      else
        center=middle(front[:ancho]);depth=middle(front[:profundidad]);beside=sides.values.select { |p| p[:profundidad][0]<depth && p[:profundidad][1]>depth && overlap(p[:alto],front[:alto])>=size(front[:alto])/2 }
        {held:beside.any? { |p| p[:ancho][1]<=center } && beside.any? { |p| p[:ancho][0]>=center }}
      end
    end
    # Agrega a la cuenta el tirador y la cerradura pedidos, sobre la cara de afuera (`fronts` de la ventana).
    def put_fronts(result,asked,wanted,fronts,front,members,names)
      kind=result[:kind];setup=result[:setup];axes=result[:axes];parts=result[:parts];width=size(front[:ancho]);centers=fronts[:centers] || HANDLE[:centers];color=fronts[:color] || HANDLE_COLORS.first
      # 0.9.4: la corrediza se agarra del costado que queda hacia la punta de su hueco.
      place=leaf_place(front,parts,members,names) if kind=='sliding'
      free=if kind=='door' then result[:side]=='left' ? 'right' : 'left'
           else place ? place[:side] : 'left'
           end
      hung,doubt=fronts[:hung];upright=%w[door sliding].include?(kind)
      leaf={kind:kind,width:width,height:size(front[:alto]),z:front[:alto][0],free:free,hung:hung,doubt:doubt}
      own_drawn=members.any? do |id,r|
        !parts.include?(id) && handle_name?(names[id]) && overlap(r[:alto],front[:alto])>1 && overlap(r[:ancho],front[:ancho])>1 && r[:profundidad][1]>front[:profundidad][0] && r[:profundidad][0]<front[:profundidad][1]+60
      end
      raise ExportError,HAS_HANDLE if asked=='handle' && own_drawn
      long=upright ? leaf[:height] : width;fits=handle_fits?(centers,long);tight="el tirador de #{text(centers)} mm no entra en #{text(long)} mm"
      raise ExportError,"E#{tight[1..-1]}: elegí uno más corto." if asked=='handle' && !fits
      # La hoja del medio, solo si se lo pidieron o ya lo tiene.
      wants=wanted.include?('handle') || (fronts[:handle] && (!place || !place[:middle] || setup['handle']))
      spot=wants && fits && !own_drawn && setup['handle']!='none' ? handle_spot(leaf,centers,setup['handle']) : nil
      spot[:issues] << MIDDLE_LEAF if spot && place && place[:middle]
      lock=wanted.include?('lock') ? lock_spot(leaf,setup['lock'] || true,spot && spot.merge(centers:centers)) : nil
      items=[]
      items << front_item(result,front,'handle',spot,centers,type:color,spec:spec(centers,color,spot_spec(spot))) if spot && wanted.include?('handle')
      items << front_item(result,front,'lock',lock,nil,spec:spec(spot_spec(lock))) if lock
      # 0.9.4: lo que hay que saber aunque se esté poniendo otra cosa: los dos encimados, o un tirador que ya no entra y se saca.
      warn=if lock && spot && lock[:issues].include?(CLASH) then CLASH
           elsif wanted.include?('handle') && !fits && !own_drawn then "#{tight} y se saca: elegí uno más corto"
           end
      return result.merge(placements:result[:placements]+items,warn:sentence(warn)) unless asked
      at=asked=='lock' ? lock : spot;where=kind=='door' || kind=='sliding' ? "a la #{SIDE_NAMES[free]}" : 'al medio'
      # Lo escrito que ya no sirve no queda guardado.
      setup=setup.merge(asked=>asked=='lock' ? true : 'auto') if setup[asked].is_a?(Numeric) && !at[:custom]
      holes=asked=='lock' ? "Centro a #{text(at[:y])} mm de abajo y #{text([at[:x],width-at[:x]].min)} del costado" :
            at[:vertical] ? "#{centers.zero? ? 'Agujero' : 'Agujeros'} a #{(centers.zero? ? [0] : [-centers/2.0,centers/2.0]).map { |d| text(at[:y]+d) }.join(' y ')} mm de abajo y #{text([at[:x],width-at[:x]].min)} del borde" :
            "A #{text(at[:y])} mm de abajo#{", agujeros a #{text(at[:x]-centers/2.0)} de cada costado" unless centers.zero?}"
      result.merge(setup:setup,placements:items,custom:at[:custom],at:round(at[:y],1),limits:at[:limits].map { |n| round(n,1) },count:1,note:sentence(warn || at[:issues].first),warn:sentence(warn || at[:issues].first),kinds:wanted,
                   text:"#{asked=='lock' ? 'Cerradura' : "Tirador #{color}#{" de #{text(centers)} mm" unless centers.zero?}"} #{where}",detail:holes)
    end
    def spot_spec(at);spec(at[:x],'x',at[:y]);end
    def front_item(result,front,kind,at,length,**more)
      axes=result[:axes];x=kind=='handle' && at[:vertical] ? axes[:alto] : axes[:ancho];half=size(front[:ancho])/2.0
      side=(at[:x]-half).abs<0.5 ? 'center' : at[:x]<half ? 'left' : 'right'
      placement(result[:lead],kind,side,length,matrix(x,axes[:profundidad],cross(x,axes[:profundidad]),point(axes,front[:alto][0]+at[:y],front[:ancho][0]+at[:x],front[:profundidad][1])),**more)
    end
    # Dónde va el centro del tirador, desde el costado izquierdo y el canto de abajo de la hoja vista de frente.
    def handle_spot(leaf,centers,own)
      kind=leaf[:kind];width=leaf[:width];height=leaf[:height];z=leaf[:z];vertical=%w[door sliding].include?(kind);edge=HANDLE[:edge];last=HANDLE[:end];tip=HANDLE[:tip]
      reach=vertical ? centers/2.0 : 0.0;half=height/2.0;issues=[];fits=vertical ? last+centers+tip<=height : last*2<=height
      at=lambda { |where| !fits ? half : where=='top' ? height-last-reach : last+reach }
      where=case kind
            when 'drawer' then 'top'
            when 'piston' then 'bottom'
            # 0.9.4: una corrediza, igual que una puerta; y el nombre del mueble no manda sobre una puerta alta.
            else z>=HANDLE[:limit]-0.5 ? 'bottom' : z+height>HANDLE[:limit]+0.5 ? 'tall' : leaf[:hung] ? 'bottom' : 'top'
            end
      low=last+reach;high=height-last-reach
      automatic=where=='tall' ? (low>high ? half : [[HANDLE[:tall]-z,low].max,high].min) : at.call(where)
      y=automatic;custom=false
      if %w[top bottom].include?(own) then y=at.call(own);custom=true
      elsif own.is_a?(Numeric)
        if own>=reach+tip && own<=height-reach-tip then y=own.to_f;custom=true
        else issues << 'cambió la pieza y la altura escrita para el tirador ya no sirve; va en la automática'
        end
      end
      long=vertical ? height : width;narrow=vertical && width<edge*2
      if !handle_fits?(centers,long) then issues << "el tirador de #{text(centers)} mm no entra en #{text(long)} mm: elegí uno más corto"
      elsif vertical && !fits && !own.is_a?(Numeric) then issues << "la puerta es baja y el tirador va al medio, no a #{last} mm del borde"
      end
      issues << "la puerta es angosta y el tirador va al centro, no a #{edge} mm del borde" if narrow
      issues << 'por el nombre va colgado y el tirador va abajo: si es un bajo, elegí «Arriba»' if leaf[:doubt] && !custom && vertical && where=='bottom' && z<HANDLE[:limit]-0.5
      {x:!vertical || narrow ? width/2.0 : leaf[:free]=='left' ? edge.to_f : width-edge,y:y,vertical:vertical,custom:custom,issues:issues,limits:[reach+tip,height-reach-tip]}
    end
    # La cerradura: en una puerta, del lado que se agarra y al medio; si ahí está el tirador, corrida. En un cajón, centrada arriba.
    def lock_spot(leaf,own,handle)
      width=leaf[:width];height=leaf[:height];vertical=%w[door sliding].include?(leaf[:kind]);low=[LOCK[:end],height/4.0].min;high=height-low;half=height/2.0;issues=[]
      reach=(handle ? handle[:centers] : 0)/2.0+LOCK[:apart];edge=HANDLE[:edge]
      x=!vertical || width<edge*2 ? width/2.0 : leaf[:free]=='left' ? edge.to_f : width-edge
      hits=lambda { |y| !!handle && (y-handle[:y]).abs<(vertical ? reach : LOCK[:apart]-10)-0.01 }
      automatic=vertical || height<LOCK[:top]*2 ? half : leaf[:kind]=='piston' ? LOCK[:top].to_f : height-LOCK[:top]
      if vertical && hits.call(automatic)
        up=handle[:y]+reach;down=handle[:y]-reach;can=lambda { |y| y>=low && y<=high }
        automatic=can.call(up) && (!can.call(down) || (up-half).abs<=(down-half).abs+0.01) ? up : can.call(down) ? down : automatic
      end
      y=automatic;custom=false
      if own.is_a?(Numeric)
        if own>=low && own<=high then y=own.to_f;custom=true
        else issues << 'cambió la pieza y la altura escrita para la cerradura ya no sirve; va en la automática'
        end
      end
      if hits.call(y)
        aside=handle[:x]+reach
        if !vertical && aside<=width-LOCK[:end] then x=aside
        else issues << CLASH
        end
      end
      {x:x,y:y,vertical:vertical,custom:custom,issues:issues,limits:[low,high]}
    end
    # Lo que queda guardado de esa pieza: lo elegido ahora y, de antes, las medidas que siguen sirviendo.
    def setup_for(kind,own,choice)
      kept=case kind
           when 'door' then own['lift'] ? {} : own.slice('close','heights','codo')
           when 'drawer' then choice['runner'] && choice['runner']!=(own['runner'] || 'telescopic') ? own.slice('close') : own.slice('close','runner','height')
           when 'piston' then own['lift'] ? own.slice('pistons','pistonAt','force','codo') : {}
           else {}
           end
      allowed={'door'=>%w[close heights],'drawer'=>%w[close runner height],'piston'=>%w[pistons pistonAt]}.fetch(kind,[])
      setup=kept.merge(own.slice('handle','lock')).merge(choice.slice(*allowed)).compact
      kind=='piston' ? {'lift'=>true,'pistons'=>'both'}.merge(setup) : setup
    end
    def scopes(id,furniture)
      return [furniture] if furniture
      ids=id.split('/')
      ids.length<2 ? [nil] : (1...ids.length).map { |count| ids.first(count).join('/') }.reverse
    end
    # Una pieza suelta en el modelo: lo que tiene pegado o detrás.
    # Alrededor de una corrediza, el hueco entero: es más ancho que la hoja (0.9.3).
    def around(front,ranges,opening=false)
      near=opening ? {alto:OPENING[:reach],ancho:HardwareModel::RAIL_MAX,profundidad:BODY_REACH} : {alto:50,ancho:50,profundidad:BODY_REACH}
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
    def box_piece?(name,r);name.match?(DRAWER_BOX) && !(size(r[:alto])>BOX_TALLEST && name.match?(UPRIGHT));end
    # Laterales y divisores del cuerpo; los de la caja del cajón quedan afuera.
    def panels(members,parts,names)
      members.reject { |id,r| parts.include?(id) || box_piece?(names[id],r) }
             .select { |_,r| size(r[:ancho])<=SIDE_PANEL_MAX && size(r[:alto])>100 && size(r[:profundidad])>100 }
    end

    def door(lead,parts,front,members,axes,names,wanted,saved,setup={})
      sides=panels(members,parts,names).values;whole=union(members.values);inner=front[:profundidad][0];height=size(front[:alto])
      # 0.8.66: el lateral de ese lado y el codo, según cuánto tapa la puerta hasta su cara de adentro (con lo que tenga pegado); nil si no hay.
      there=sides.select { |p| p[:profundidad][1]>=inner-HINGE_SETBACK && p[:profundidad][0]<inner-HINGE_SETBACK && overlap(p[:alto],front[:alto])>=height/2 }
      holds=lambda do |side|
        edge=front[:ancho][side=='left' ? 0 : 1];over=lambda { |p| side=='left' ? p[:ancho][1]-edge : edge-p[:ancho][0] }
        near=there.select { |p| p[:ancho][0]<=edge+HINGE_REACH && p[:ancho][1]>=edge-HINGE_REACH };next nil if near.empty?
        found=near.map(&over).max
        while (nearer=there.find { |p| (over.call(p)-size(p[:ancho])-found).abs<=1 && over.call(p)>found+1 })
          found=over.call(nearer)
        end
        {codo:elbow_for(found,near.any? { |p| p[:profundidad][1]>inner+1 })}
      end
      edges={'left'=>front[:ancho][0],'right'=>front[:ancho][1]}
      nearest=middle(front[:ancho])>middle(whole[:ancho])+1 ? 'right' : 'left';other=nearest=='left' ? 'right' : 'left'
      held={'left'=>holds.call('left'),'right'=>holds.call('right')}
      suggested=!held[nearest] && held[other] ? other : nearest
      saved_side=saved && saved['side'];side=saved_side || wanted || suggested
      count=hinge_count(height);exact=hinge_heights(height,count);low,high=hinge_limits(height)
      # Lo escrito con la herramienta manda sobre la guía; [] es «automáticas» dicho a propósito.
      fits=lambda { |list| list.is_a?(Array) && list.length==count && list.all? { |h| h.is_a?(Numeric) && h>=low && h<=high } }
      lapsed=setup['heights'] && setup['heights']!=[] && !fits.call(setup['heights'])
      setup=setup.reject { |key,_| key=='heights' && lapsed }
      written=setup['heights'] || (saved && saved['heights']);custom=fits.call(written);lapsed||=written && written!=[] && !custom
      heights=custom ? written.sort : exact
      left=side=='left';x=scale(axes[:ancho],left ? 1 : -1);y=scale(axes[:profundidad],-1);z=scale(axes[:alto],left ? 1 : -1)
      note=if saved_side && wanted && wanted!=saved_side then "En la guía quedó guardada a la #{SIDE_NAMES[saved_side]}: se cambia en Herrajes."
           elsif !held[side] then "A la #{SIDE_NAMES[side]} no hay un lateral donde atornillar."
           elsif lapsed then "Cambió la puerta y las alturas escritas ya no sirven; van las #{custom ? 'de la guía' : 'automáticas'}."
           end
      codo=setup['codo'] || (held[side] && held[side][:codo])
      {held:held.values.any?,side:side,count:count,note:note,codo:codo,setup:setup,heights:heights.map { |h| round(h,1) },custom:custom,limits:[low,high],
       text:"#{count} bisagras #{"codo #{codo} " if codo}#{'de cierre suave ' if setup['close']=='soft'}a la #{SIDE_NAMES[side]}",tip:"#{count} bisagras a la #{SIDE_NAMES[side]}",
       detail:[codo && "Codo #{codo}",setup['close']=='soft' ? 'cierre suave' : nil,"a #{heights.map { |h| text(h) }.join(' · ')} mm de abajo"].compact.join(' · ').sub(/\A./) { |c| c.upcase },
       placements:heights.map { |h| placement(lead,'hinge',side,nil,matrix(x,y,z,point(axes,front[:alto][0]+h,edges[side],inner)),custom ? h : round(h,1),codo:turned(codo)) }}
    end

    # El codo 0 no se escribe: es el de siempre.
    def turned(codo);codo && codo>0 ? codo : nil;end

    # 0.8.65: una rebatible: las bisagras en el canto de arriba, según el ancho, y los pistones contra los laterales.
    def lift(lead,parts,front,members,axes,names,setup)
      top=front[:alto][1];inner=front[:profundidad][0];tall=size(front[:alto]);wide=size(front[:ancho])
      roofs=members.reject { |id,r| parts.include?(id) || size(r[:alto])>SIDE_PANEL_MAX || (r[:alto][1]-top).abs>HINGE_REACH+SIDE_PANEL_MAX || r[:profundidad][1]<inner-HINGE_SETBACK || overlap(r[:ancho],front[:ancho])<wide/4 }.values
      # El que tapa la mitad o más; si no, los que juntos la tapan (roofBoards de la ventana).
      halves=roofs.select { |r| overlap(r[:ancho],front[:ancho])>=wide/2 }
      roofs=halves unless halves.empty? && roofs.sum { |r| overlap(r[:ancho],front[:ancho]) }>=wide/2
      roof=roofs.empty? ? nil : top-roofs.map { |r| r[:alto][0] }.min;fits=roof && elbow_for(roof,roofs.any? { |r| r[:profundidad][1]>inner+1 });codo=setup['codo'] || fits
      at=piston_at(tall,setup['pistonAt'],roof) or raise ExportError,"La puerta mide #{text(tall)} mm de alto: no entra un pistón."
      custom=piston_at?(setup['pistonAt'],tall);lapsed=setup['pistonAt'] && !custom ? ['cambió la puerta y el lugar elegido para el pistón ya no sirve; va en el automático'] : [];setup=setup.reject { |key,_| key=='pistonAt' && !custom }
      sides=setup['pistons']=='both' ? %w[left right] : [setup['pistons']]
      faces=lift_faces(front,panels(members,parts,names).values,top-at[0]);return nil unless sides.all? { |side| faces[side] }
      load=piston_load([tall,wide,size(front[:profundidad])],sides.length,setup['force'],custom);strength=load[:force] ? " de #{load[:force]} N" : ''
      count=hinge_count(wide);x=scale(axes[:alto],-1);y=scale(axes[:profundidad],-1)
      hinges=hinge_heights(wide,count).map { |w| placement(lead,'hinge','top',nil,matrix(x,y,axes[:ancho],point(axes,top,front[:ancho][0]+w,inner)),codo:turned(codo)) }
      rise=at[0]-at[1]
      # 0.8.72: «del frente», desde un solo plano: el de los tableros que llegan más adelante o, en una inserta, la cara de la puerta.
      plane=[inner,*[(faces.values.compact+roofs.select { |r| r[:profundidad][1]<=inner+1 }).map { |r| r[:profundidad][1] }.max].compact].min
      blocked=[]
      struts=sides.map do |side|
        panel=faces[side];across=side=='left' ? panel[:ancho][1]+PISTON[:inset] : panel[:ancho][0]-PISTON[:inset]
        depth=plane-PISTON[:side_back];out=inner-PISTON[:door_back]-depth;length=Math.sqrt(rise**2+out**2)
        # 0.9.1: un estante o un travesaño justo ahí no deja atornillar la base.
        spot={alto:[top-at[0]-PISTON[:base],top-at[0]+PISTON[:base]],ancho:side=='left' ? [panel[:ancho][1],across] : [across,panel[:ancho][0]],profundidad:[depth-PISTON[:base],depth+PISTON[:base]]}
        members.each { |id,r| blocked << "la base del pistón de la #{SIDE_NAMES[side]} cae sobre #{names[id]}: cambiá su altura o corré esa pieza" if !parts.include?(id) && r!=panel && AXES.all? { |axis| overlap(r[axis],spot[axis])>1 } }
        dir=(0..2).map { |i| (axes[:alto][i]*rise+axes[:profundidad][i]*out)/length }
        placement(lead,'piston',side,round(length,0),matrix(dir,axes[:ancho],cross(dir,axes[:ancho]),point(axes,top-at[0],across,depth)),spec:spec(setup['pistons'],*at,'a',PISTON[:side_back]))
      end
      {held:true,count:count,setup:setup,pistonAt:at,custom:custom,tall:tall,codo:codo,load:load,note:roof ? sentence((load[:issues]+lapsed+blocked+piston_issues(tall,fits)).first) : NO_TOP,
       text:"#{struts.length==1 ? "1 pistón#{strength} a la #{SIDE_NAMES[sides[0]]}" : "2 pistones#{strength}"} y #{count} bisagras #{"codo #{codo} " if codo}arriba",
       tip:"#{struts.length==1 ? '1 pistón' : '2 pistones'} y #{count} bisagras arriba",drill:[load[:force] && "#{struts.length==1 ? 'Pistón' : 'Pistones'} de #{load[:force]} N#{load[:kg] ? " (puerta de unos #{text((load[:kg]*10-1e-6).ceil/10.0)} kg)" : ''}",codo && "Bisagras codo #{codo}"].compact.join(' · ').then { |line| line.empty? ? nil : line },detail:"Pistón: a #{text(at[0])} de arriba y #{PISTON[:side_back]} del frente en el lateral; a #{text(at[1])} en la puerta",placements:hinges+struts}
    end
    def no_piston(pistons);pistons=='both' ? NO_PISTON : "No hay un lateral a la #{SIDE_NAMES[pistons]} donde atornillar el pistón.";end
    # Los laterales que están en los bordes de la puerta, a la altura del pistón; nil donde no hay.
    # Con un solo pistón alcanza con la de su lado.
    def lift_faces(front,list,height)
      inner=front[:profundidad][0];center=middle(front[:ancho])
      near=list.select { |p| p[:alto][0]<=height && p[:alto][1]>=height && p[:profundidad][1]>=inner-HINGE_SETBACK && p[:profundidad][0]<inner-PISTON[:side_back] }
      left=near.select { |p| p[:ancho][1]<=center && (p[:ancho][1]-front[:ancho][0]).abs<=BOX_GAP }.max_by { |p| p[:ancho][1] }
      right=near.select { |p| p[:ancho][0]>=center && (p[:ancho][0]-front[:ancho][1]).abs<=BOX_GAP }.min_by { |p| p[:ancho][0] }
      {'left'=>left,'right'=>right}
    end

    # En ese grupo están la caja del cajón y, a la distancia de una corredera, los laterales del mueble.
    def boxed_in?(lead,parts,front,members,names,scope)
      list=panels(members,parts,names);return true if runner_faces(behind(front,list),front,lead)[1]
      box=drawer_box(lead,front,members,names,scope) or return false
      faces=runner_faces(behind(front,list.reject { |_,r| in_box?(r,box) }),front,lead)[0]
      !!faces && BOX_AIR.cover?(box[:left][:ancho][0]-faces[0][:ancho][1]) && BOX_AIR.cover?(faces[1][:ancho][0]-box[:right][:ancho][1])
    end
    def drawer(lead,parts,front,members,axes,names,scope,setup={})
      type=RUNNER_TYPES.key?(setup['runner']) ? setup['runner'] : 'telescopic';rule=RUNNER_TYPES[type]
      low,high=runner_limits(size(front[:alto]),type);written=setup['height'];custom=written.is_a?(Numeric) && written.between?(low,high)
      lapsed=written && !custom ? ['cambió el frente y la altura escrita ya no sirve; va en la automática'] : []
      setup=setup.reject { |key,_| key=='height' && !custom }
      inner=front[:profundidad][0]
      # 0.8.66: una oculta va debajo de la caja: su altura sale de ahí.
      found=drawer_box(lead,front,members,names,scope);box=found && found[:length]
      under=type=='hidden' && found ? round([[found[:left],found[:right]].map { |side| side[:alto][0] }.min-HIDDEN[:below]-front[:alto][0],0].max,1) : rule[:above]
      above=custom ? written.to_f : [under,high].min.to_f
      # 0.8.72: los costados de la caja no son laterales, salvo en un cajón suelto, sin mueble.
      list=panels(members,parts,names);bodies=found ? list.reject { |_,r| in_box?(r,found) } : list
      faces=runner_faces(behind(front,bodies.empty? ? list : bodies),front,lead)[0]
      return nil unless faces
      sides=[faces[0][:ancho][1],faces[1][:ancho][0]]
      depth=size(union(members.values)[:profundidad]);room=body_room(parts,front,members,names)
      by_box=box ? box+rule[:over_box]+RUNNER_MARGIN : Float::INFINITY;by_room=room ? room-rule[:behind]+RUNNER_MARGIN : Float::INFINITY
      length=runner_length([depth,by_box,by_room].min)
      unless length
        raise ExportError,"La caja mide #{text(box)} mm de largo: no entra una corredera de #{RUNNERS.first}." if box && by_box<=by_room
        raise ExportError,"Detrás del frente quedan #{text(room || depth)} mm: no entra una corredera de #{RUNNERS.first}."
      end
      x=scale(axes[:profundidad],-1);y=scale(axes[:ancho],-1);half=rule[:thickness]/2;hidden=type=='hidden'
      start,uneven=runner_shift(type,inner,faces.map { |r| r[:profundidad][1] });issues=lapsed+box_issues(type,found,faces,length,[front[:alto][0],above])+uneven
      # Desde el canto de abajo del lateral, que es de donde se mide para agujerear; si los dos no coinciden, no se dice.
      level=faces.map { |r| r[:alto][0] };drill="Tornillos en el lateral: a #{text(front[:alto][0]+above+HIDDEN[:screw_up]-level[0])} de abajo, el primero a #{HIDDEN[:screw_back]} del frente (Häfele Dynapro)" if hidden && (level[0]-level[1]).abs<=0.5
      {held:true,length:length,note:sentence(issues.first),issues:issues,count:1,setup:setup,runner:type,height:round(above,1),custom:custom,limits:[low,high],
       text:"Par de correderas #{rule[:many]} de #{length} mm#{', cierre suave' if setup['close']=='soft'}",detail:"A #{text(above)} mm del canto de abajo del frente",drill:drill,
       placements:[['left',sides[0]+half,faces[0]],['right',sides[1]-half,faces[1]]].map { |side,face,panel| placement(lead,'runner',side,length,matrix(x,y,axes[:alto],point(axes,front[:alto][0]+above,face,hidden ? (start || [inner,panel[:profundidad][1]].min)-HIDDEN[:setback] : start || inner)),type:hidden ? type : nil,spec:spec(type,above,*(hidden ? ['a',HIDDEN[:setback]] : []))) }}
    end
    # La altura de siempre: dice qué laterales sirven, aunque después la corredera vaya a otra.
    def runner_bottom(front);[front[:alto][0],[front[:alto][0]+RUNNER_ABOVE,front[:alto][1]-RUNNER_HEIGHT].min].max;end
    # Los tableros que siguen detrás del frente y cubren la altura de la corredera; 0.8.72: también si salen por delante de él.
    def behind(front,list)
      inner=front[:profundidad][0];bottom=runner_bottom(front)
      list.select { |_,p| p[:profundidad][0]<inner-100 && p[:profundidad][1]>=inner-100 && p[:alto][0]<=bottom && p[:alto][1]>=bottom+RUNNER_HEIGHT }
    end
    # Los laterales donde van las correderas y si las del grupo del frente son la caja del cajón: las de afuera quedan a la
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
      [found,boxed]
    end
    # La caja, por sus dos laterales: {length:,left:,right:} (drawerBox de la ventana). 0.9.3: se busca en el grupo del frente y
    # después en los de afuera: por el nombre o por la forma, dos costados iguales con un fondo o una trasera entre los dos y el
    # lugar de una corredera hasta el cuerpo, o solos en un grupo no más alto que el frente.
    def drawer_box(id,front,members,names,scope)
      root="#{scope}/";direct="#{id.rpartition('/').first}/";boards=members.reject { |other,_| other==id }
      all=boards.filter_map do |other,r|
        next if size(r[:ancho])>BOX_SIDE_MAX || size(r[:profundidad])<100 || r[:profundidad][1]>front[:profundidad][1]+1 || r[:profundidad][1]<front[:profundidad][0]-BOX_GAP
        next if overlap(front[:alto],r[:alto])<size(r[:alto])*0.6 || r[:ancho][0]<front[:ancho][0]-BOX_SIDE_MAX || r[:ancho][1]>front[:ancho][1]+BOX_SIDE_MAX
        {id:other,named:box_piece?(names[other],r),left:middle(r[:ancho])<middle(front[:ancho]),length:size(r[:profundidad]),range:r}
      end
      measure=lambda do |found|
        # De cada lado, el más largo (un separador adentro del cajón es más corto); entre iguales, el de más afuera.
        left,right=[true,false].map do |side|
          own=found.select { |s| s[:left]==side };most=own.map { |s| s[:length] }.max
          own=own.select { |s| most-s[:length]<=0.5 };side ? own.min_by { |s| s[:range][:ancho][0] } : own.max_by { |s| s[:range][:ancho][1] }
        end
        left && right ? {length:[left[:length],right[:length]].min,left:left[:range],right:right[:range]} : nil
      end
      level=direct
      while scope && level.length>=root.length && level.start_with?(root)
        near=all.select { |s| s[:id].start_with?(level) }
        found=measure.call(near.select { |s| s[:named] }) || shaped_box(near,boards,front,root,measure) || (level==direct && level.length>root.length ? measure.call(near) : nil)
        return found if found
        level="#{level.chomp('/').rpartition('/').first}/"
      end
      nil
    end
    # Dos costados que por su forma son los de una caja. Dos parantes debajo de un estante no lo son.
    def shaped_box(near,boards,front,root,measure)
      lefts,rights=near.partition { |s| s[:left] };pairs=[]
      lefts.product(rights).each do |a,b|
        p=a[:range];q=b[:range]
        next unless %i[alto profundidad].all? { |axis| (0..1).all? { |i| (p[axis][i]-q[axis][i]).abs<=3 } }
        between=[p[:ancho][1],q[:ancho][0]]
        # Una pieza que va de un costado al otro, sin pasarse: el fondo, la trasera o el contrafrente.
        next unless boards.any? do |id,r|
          id!=a[:id] && id!=b[:id] && r[:ancho][0]>=p[:ancho][0]-1 && r[:ancho][1]<=q[:ancho][1]+1 && overlap(r[:ancho],between)>=size(between)*0.8 &&
            r[:alto][0]>=p[:alto][0]-25 && r[:alto][1]<=p[:alto][1]+3 && r[:profundidad][0]>=p[:profundidad][0]-25 && r[:profundidad][1]<=p[:profundidad][1]+25
        end
        sure=aired?(a,-1,boards) && aired?(b,1,boards);group=shared_group(a[:id],b[:id])
        whole=group.length>root.length && !sure ? union(boards.select { |id,_| id.start_with?(group) }.values) : nil
        next unless sure || (whole && size(whole[:alto])<=size(front[:alto])+6)
        pairs << [sure ? 0 : 1,-(q[:ancho][1]-p[:ancho][0]),pairs.length,a,b]
      end
      best=pairs.min_by { |pair| pair.first(3) };best && measure.call(best.last(2))
    end
    # De ese lado queda el lugar de una corredera hasta un tablero más alto que la caja.
    def aired?(side,sign,boards)
      own=side[:range]
      boards.any? do |_,r|
        air=sign<0 ? own[:ancho][0]-r[:ancho][1] : r[:ancho][0]-own[:ancho][1]
        BOX_AIR.cover?(air) && size(r[:ancho])<=BOX_SIDE_MAX && size(r[:profundidad])>=100 && r[:alto][1]>=own[:alto][1]-1 && r[:alto][0]<=own[:alto][0]+1 &&
          size(r[:alto])>size(own[:alto])+3 && overlap(r[:profundidad],own[:profundidad])>=side[:length]*0.5
      end
    end
    def shared_group(a,b)
      common=a.split('/').zip(b.split('/')).take_while { |x,y| x==y }.map(&:first)
      common.pop if common.length==a.split('/').length
      common.empty? ? '' : "#{common.join('/')}/"
    end
    # Un tablero de la caja o algo que está adentro de ella (un separador).
    def in_box?(r,box)
      r==box[:left] || r==box[:right] ||
        (r[:ancho][0]>=box[:left][:ancho][1]-0.5 && r[:ancho][1]<=box[:right][:ancho][0]+0.5 && size(r[:alto])<=size(box[:left][:alto])+3)
    end
    # Lugar desde la cara interior del frente hasta el fondo (bodyRoom de la ventana).
    def body_room(parts,front,members,names)
      inner=front[:profundidad][0];center=middle(front[:ancho]);tall=size(front[:alto]);edge=size(front[:ancho])/2
      body=members.reject { |id,r| parts.include?(id) || box_piece?(names[id],r) }.values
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

    # 0.9.3: un solo par de rieles por hueco, de lateral a lateral, contra el techo y sobre el piso donde corren las hojas: es
    # el mismo se toque la hoja que se toque (railsAt de ui/slidingRails.ts). `replaces`: las piezas que corren ahí.
    def sliding(parts,front,members,axes,names,setups,choice)
      found=opening(front,parts,members,names);ids=[found[:lead],*found[:ids]]
      type=choice['rail'] || ids.filter_map { |id| (setups[id] || {})['rail'] }.first;type='closet' unless RAIL_TYPES.key?(type)
      length=round(size(found[:span]),1);height=RAIL_TYPES[type][:height]
      raise ExportError,"El hueco mide #{text(length)} mm de ancho: no sirve para un riel." unless length.between?(HardwareModel::RAIL_MIN,HardwareModel::RAIL_MAX)
      roof,floor,sides=found.values_at(:roof,:floor,:sides);width=round([size(found[:depth]),OPENING[:least]].max,1);issues=[]
      issues << 'no encontré el techo: el riel de arriba va en el canto de la hoja' unless roof
      issues << 'no encontré el piso: el riel de abajo va en el canto de la hoja' unless floor
      issues << "no encontré #{sides[0] ? 'el lateral derecho' : sides[1] ? 'el lateral izquierdo' : 'los laterales'}: ahí el riel llega hasta la hoja" unless sides.all?
      [['arriba',roof && roof-found[:top]],['abajo',floor && found[:bottom]-floor]].each do |where,room|
        issues << "#{where} de la hoja quedan #{text([room,0].max)} mm y el riel mide #{text(height)}: faltan #{text(height-room)}" if room && room<height-0.05
      end
      x=axes[:ancho];y=scale(axes[:profundidad],-1);seen=[roof,floor,*sides].count { |part| part }
      {held:seen==4,seen:seen,length:length,count:2,setup:{'rail'=>type},rail_lead:found[:lead],replaces:found[:ids],issues:issues,note:sentence(issues.first),
       text:"Riel arriba y abajo de #{text(length)} mm, de #{RAIL_TYPES[type][:name]}",tip:"Riel arriba y abajo de #{text(length)} mm",detail:"De #{RAIL_TYPES[type][:name]}: #{text(height)} mm de alto",
       placements:[['top',roof ? roof-height : found[:top]],['bottom',floor || found[:bottom]-height]].map { |side,alto| placement(found[:lead],'rail',side,length,matrix(x,y,axes[:alto],point(axes,alto,found[:span][0],middle(found[:depth]))),type:type,spec:spec('riel',type,length,width),widthMm:width) }}
    end
    def leaf_like?(r,front)
      (0..1).all? { |i| (r[:alto][i]-front[:alto][i]).abs<=OPENING[:even] } && size(r[:profundidad])<=OPENING[:leaf] && size(r[:ancho])>=OPENING[:strip]
    end
    # 0.9.4: de qué costado de su hueco queda una hoja y si tiene vecinas de los dos lados en otro canal (leafPlace de la ventana).
    def leaf_place(front,parts,members,names)
      found=opening(front,parts,members,names);center=middle(front[:ancho])
      rest=(found[:ids]-parts).map { |id| members[id] }.select { |r| r[:ancho][0]<front[:ancho][0]-1 || r[:ancho][1]>front[:ancho][1]+1 }
      left=rest.select { |r| middle(r[:ancho])<center }.max_by { |r| middle(r[:ancho]) };right=rest.select { |r| middle(r[:ancho])>center }.min_by { |r| middle(r[:ancho]) }
      beside=lambda { |r| overlap(r[:profundidad],front[:profundidad])>1 }
      return {side:beside.call(left) ? 'left' : 'right',middle:false} if left && right && beside.call(left)!=beside.call(right)
      return {side:left ? 'right' : 'left',middle:false} if left.nil? ^ right.nil?
      {side:center>middle(found[:span])+1 ? 'right' : 'left',middle:!left.nil?}
    end
    # El hueco de una hoja: slidingOpening de la ventana.
    def opening(front,parts,members,names)
      others=members.reject { |id,_| parts.include?(id) };near=others.select { |_,r| leaf_like?(r,front) }
      join=lambda { |list| [list.map(&:first).min,list.map(&:last).max] }
      # Las hojas vecinas, de una en otra: dos o tres, cada una en su canal.
      depth=front[:profundidad];chain={}
      loop do
        following=near.select { |id,r| !chain.key?(id) && overlap(depth,r[:profundidad])>=-OPENING[:apart] };break if following.empty?
        chain=chain.merge(following);depth=join.call([depth,*following.values.map { |r| r[:profundidad] }])
      end
      # Un divisor corta el hueco si llega hasta donde corren las hojas; si pasan por delante, el riel es corrido.
      center=middle(front[:ancho]);band=depth;crossing=lambda { |r,range| overlap(r[:profundidad],range)>size(range)/2.0 }
      walls=others.select do |id,r|
        !chain.key?(id) && !box_piece?(names[id],r) && size(r[:ancho])<=OPENING[:panel] && size(r[:alto])>100 && size(r[:profundidad])>100 && crossing.call(r,band) && overlap(r[:alto],front[:alto])>=size(front[:alto])/2.0
      end.values.map { |r| r[:ancho] }
      left=walls.select { |w| middle(w)<center }.map(&:last).max;right=walls.select { |w| middle(w)>center }.map(&:first).min
      runs=chain.select { |_,r| (left.nil? || middle(r[:ancho])>left) && (right.nil? || middle(r[:ancho])<right) };all=[front,*runs.values]
      wide,tall,depth=%i[ancho alto profundidad].map { |axis| join.call(all.map { |r| r[axis] }) };span=[left || wide[0],right || wide[1]];bottom,top=tall
      lying=others.select { |id,r| !runs.key?(id) && !rail_name?(names[id]) && size(r[:alto])<=OPENING[:board] && crossing.call(r,depth) && overlap(r[:ancho],span)>0 }.values
      # La cara más cercana que tapa medio hueco o más; puede ser de varias tablas al mismo nivel.
      nearest=lambda do |faces|
        faces=faces.select { |at,_| at.between?(-OPENING[:inset],OPENING[:reach]) }.sort_by(&:first)
        (faces.find { |at,_| faces.select { |other,_| (other-at).abs<=1 }.sum { |_,r| overlap(r[:ancho],span) }>=size(span)/2.0 } || []).first
      end
      up=nearest.call(lying.map { |r| [r[:alto][0]-top,r] });down=nearest.call(lying.map { |r| [bottom-r[:alto][1],r] })
      aligned=parts.select { |id| members[id] && leaf_like?(members[id],front) }+runs.keys
      {ids:(parts+runs.keys).uniq.sort,lead:(aligned.empty? ? parts : aligned).min,span:span,depth:depth,top:top,bottom:bottom,roof:up && top+up,floor:down && bottom-down,sides:[!left.nil?,!right.nil?]}
    end

    # 0.9.3 · Un perfil LED en la cara de abajo (o de arriba) de UNA pieza acostada, de todo el ancho que queda libre: lo que toca
    # esa franja (un lateral, un divisor) la corta, y sale un tramo por lugar libre.
    def led(id,boxes,side:'bottom',edge:'front',furniture:nil,facing:nil)
      own=boxes.find { |box| box[:id]==id } or raise ExportError,'La pieza ya no está; apuntala de nuevo.'
      flat=led_plane(own);list=scopes(id,furniture)
      near=lambda { |scope| scope ? boxes.select { |box| box[:id].start_with?("#{scope}/") } : boxes }
      # El grupo más chico donde hay algo más que la pieza: ahí se ve cuál es el frente.
      axes=led_axes(own,near.call(list.find { |scope| near.call(scope).length>1 } || list.last)-[own],flat,facing)
      ranges=boxes.to_h { |box| [box[:id],range(box,axes)] };piece=ranges[id];wide=2*HardwareModel::LED[:half];deep=piece[:profundidad]
      raise ExportError,"Tiene #{text(size(deep))} mm de fondo: no entra un perfil LED a #{LED[:margin]} mm del borde." if size(deep)<LED[:margin]+wide
      top=side=='top';face=piece[:alto][top ? 1 : 0];from=edge=='back' ? deep[0]+LED[:margin] : deep[1]-LED[:margin]-wide
      strip={alto:top ? [face,face+HardwareModel::LED[:height]] : [face-HardwareModel::LED[:height],face],profundidad:[from,from+wide]}
      cuts=ranges.select { |other,r| other!=id && overlap(strip[:alto],r[:alto])>0.5 && overlap(strip[:profundidad],r[:profundidad])>0.5 && overlap(piece[:ancho],r[:ancho])>0.5 }
      free=led_free(piece[:ancho],cuts.values.map { |r| r[:ancho] }).select { |a,b| b-a>=LED[:shortest] }
      if free.empty?
        name=cuts.max_by { |_,r| overlap(piece[:ancho],r[:ancho]) }&.first;name=name && plain(boxes.find { |box| box[:id]==name }[:name])
        raise ExportError,'Ahí ya hay un perfil LED dibujado: se cuenta solo.' if name.to_s.match?(/(?<![\p{L}])leds?(?![\p{L}])/i)
        raise ExportError,name ? "Esa cara está tapada por «#{name}»: elegí la otra cara, el otro borde u otra pieza." : "Es muy angosta para un perfil LED: el tramo más corto es de #{LED[:shortest]} mm."
      end
      lengths=free.map { |a,b| (b-a+0.01).floor.to_f }
      raise ExportError,"El tramo mide #{text(lengths.max)} mm: es demasiado largo." if lengths.max>HardwareModel::RAIL_MAX
      x=axes[:ancho];z=scale(axes[:alto],top ? 1.0 : -1.0);y=cross(z,x);where="#{top ? 'arriba' : 'abajo'}, #{edge=='back' ? 'atrás' : 'adelante'}"
      said=lengths.map { |mm| text(mm) };said=said.length>1 ? "#{said[0..-2].join(', ')} y #{said[-1]}" : said[0]
      {furniture:led_owner(list,near,piece,ranges,id,cuts) || id,parts:[id],lead:id,kind:'led',axes:axes,setup:{},count:lengths.length,lengths:lengths,
       text:lengths.length==1 ? "Perfil LED de #{said} mm #{where}" : "#{lengths.length} tramos de LED de #{said} mm #{where}",detail:"A #{LED[:margin]} mm del borde de #{edge=='back' ? 'atrás' : 'adelante'}",
       placements:free.zip(lengths).map { |(a,_),mm| placement(id,'led',side,mm,matrix(x,y,z,point(axes,face,a,from+wide/2.0))) }}
    end
    # El mueble de esa pieza: el grupo más chico donde un lateral la corta o la toca de costado; si no hay, el de afuera.
    def led_owner(list,near,piece,ranges,id,cuts)
      beside=lambda { |r| size(r[:ancho])<=SIDE_PANEL_MAX && overlap(r[:alto],piece[:alto])>0 && overlap(r[:profundidad],piece[:profundidad])>0 && [r[:ancho][0]-piece[:ancho][1],piece[:ancho][0]-r[:ancho][1]].max.abs<=HINGE_REACH }
      list.find { |scope| scope && near.call(scope).any? { |box| box[:id]!=id && (cuts.key?(box[:id]) || beside.call(ranges[box[:id]])) } } || list.last
    end
    # Las dos direcciones de una pieza acostada (la del largo y la del ancho).
    def led_plane(own)
      m=own[:matrix];sides=(0..2).map { |i| scale(m[i*4,3],own[:max][i]-own[:min][i]) }.sort_by { |v| dot(v,v) }
      raise ExportError,LED_STANDING if dot(sides[1],sides[1])<1e-6
      normal=unit(cross(sides[1],sides[2])) or raise ExportError,LED_STANDING
      raise ExportError,LED_STANDING if normal[2].abs<0.98 || Math.sqrt(dot(sides[0],sides[0]))>FRONT_DEPTH_MAX
      flat=unit([sides[2][0],sides[2][1],0.0]);[flat,cross([0.0,0.0,1.0],flat)]
    end
    # Hacia dónde mira el mueble de esa pieza: donde están las puertas, lejos del fondo y con los laterales a los costados. Si nada
    # lo dice, por el lado largo y hacia el ojo.
    def led_axes(own,others,flat,facing)
      flat.flat_map { |v| [v,scale(v,-1.0)] }.map do |out|
        axes=axes_for(out);piece=range(own,axes);score=size(piece[:ancho])>size(piece[:profundidad])+1 ? 0.5 : 0.0
        score+=dot(out,facing)>0 ? 0.25 : -0.25 if facing && dot(out,facing).abs>0.1
        ends=[]
        others.each do |box|
          r=range(box,axes);next unless size(r[:alto])>60 && overlap([piece[:alto][0]-60,piece[:alto][1]+60],r[:alto])>0
          if size(r[:profundidad])<=SIDE_PANEL_MAX && overlap(r[:ancho],piece[:ancho])>=size(piece[:ancho])/4
            away=middle(r[:profundidad])-middle(piece[:profundidad]);next if away.abs<size(piece[:profundidad])/2-60
            name=plain(box[:name]);weight=name.match?(BACK) ? -3 : name.match?(NAMED) && !name.match?(/caja/i) ? 4 : -1
            score+=away>0 ? weight : -weight
          elsif size(r[:ancho])<=SIDE_PANEL_MAX && overlap(r[:profundidad],piece[:profundidad])>=size(piece[:profundidad])/2
            away=middle(r[:ancho])-middle(piece[:ancho]);ends << (away>0) if away.abs>=size(piece[:ancho])/2-60
          end
        end
        [score+ends.uniq.length,axes]
      end.max_by(&:first)[1]
    end
    # Lo que queda de `whole` sin esos tramos.
    def led_free(whole,taken)
      free=[];from=whole[0]
      taken.sort_by(&:first).each { |a,b| free << [from,a] if a>from;from=[from,b].max }
      free << [from,whole[1]] if whole[1]>from
      free
    end
  end
end
