# frozen_string_literal: true
require_relative 'smart_paint_tool'
require_relative 'material_sample_tool'
require_relative 'hardware_plan'

module PlanosSanto
  # 0.8.63 · Herramienta «Herrajes», como la de pintar placas y cantos: arriba se elige qué se va a tocar (Puerta, Cajón
  # o Corrediza) y cada clic en una pieza le crea sus herrajes según su tamaño. Sin ventana, sin guías y sin confirmar el
  # frente. Lo que se va a poner se ve antes del clic, dibujado en su lugar y con su cantidad al lado del cursor. Un clic
  # es UNA operación (Ctrl+Z); volver a tocar la pieza la rehace y «Quitar» los saca. Dónde va cada herraje lo calcula
  # HardwarePlan y lo dibuja HardwareModel. Probado con dobles de la API: se valida en SketchUp real.
  class HardwareBrushTool < SmartPaintTool
    KIND_TABS=[['door','Puerta'],['drawer','Cajón'],['sliding','Corrediza'],['piston','Pistón'],['handle','Tirador'],['lock','Cerradura'],['led','LED'],['remove','Quitar']].freeze
    KIND_NAMES=KIND_TABS.to_h.freeze
    SIDE_OPTIONS=[['auto','Automático'],['left','Izquierda'],['right','Derecha']].freeze
    # 0.8.65: lo que se elige en la franja de abajo. Las claves llevan delante de qué opción son.
    CLOSE_OPTIONS=[['close:common','Común'],['close:soft','Suave']].freeze
    RUNNER_OPTIONS=[['runner:telescopic','Telescópica'],['runner:hidden','Oculta']].freeze
    PISTON_OPTIONS=[['pistons:both','Dos'],['pistons:left','Izquierda'],['pistons:right','Derecha']].freeze
    # 0.9.3: la guía de un hueco de corredizas.
    RAIL_OPTIONS=[['rail:closet','Placard'],['rail:office','Oficina']].freeze
    HEIGHT_OPTIONS=[['heights:auto','Automática'],['heights:hand','A mano']].freeze
    # 0.9.3 · LED: en qué cara de la pieza y cerca de qué borde.
    LED_OPTIONS=[['led:bottom','Abajo'],['led:top','Arriba']].freeze
    LED_EDGE_OPTIONS=[['ledEdge:front','Adelante'],['ledEdge:back','Atrás']].freeze
    # 0.9.3: el lugar del tirador y su color, que es el de toda la obra (la ventana Herrajes lo recuerda).
    PLACE_OPTIONS=[['place:auto','Automática'],['place:top','Arriba'],['place:bottom','Abajo'],['place:hand','A mano']].freeze
    COLOR_OPTIONS=[['color:negro','Negro'],['color:aluminio','Aluminio']].freeze
    FRONT_WORDS={'handle'=>'el tirador','lock'=>'la cerradura'}.freeze
    NO_HANDLES='Esta obra va sin tiradores: poné «Sí» en Herrajes.' # 0.9.3
    MARKED_NONE='Está marcada sin herrajes: tocala primero con Puerta, Cajón o Corrediza.'
    CHOICES={'close'=>%w[common soft],'runner'=>%w[telescopic hidden],'pistons'=>HardwarePlan::PISTONS,'heights'=>%w[auto hand],'rail'=>HardwarePlan::RAIL_TYPES.keys,'place'=>%w[auto top bottom hand],'color'=>HardwarePlan::HANDLE_COLORS,'led'=>%w[bottom top],'ledEdge'=>%w[front back]}.freeze
    HINTS={'rail:closet'=>'Guía de placard: 30 mm de alto.','rail:office'=>'Guía de oficina: 26,5 mm de alto.',
           'close:common'=>'Cierre común, sin freno. Queda anotado para la compra.','close:soft'=>'Cierre suave, con freno. Queda anotado para la compra.',
           'runner:telescopic'=>'Telescópica: al costado de la caja.','runner:hidden'=>'Oculta: debajo de la caja, con las medidas de la Häfele Dynapro.',
           'pistons:both'=>'Un pistón de cada lado.','pistons:left'=>'Un solo pistón, a la izquierda.','pistons:right'=>'Un solo pistón, a la derecha.',
           'heights:auto'=>'Altura automática; si la pieza tiene una escrita, la conserva.','heights:hand'=>'A mano: al tocar la pieza pregunta la altura.',
           'place:auto'=>'Automática: arriba en bajo mesada y cajones, abajo en alacenas.','place:top'=>'Cerca del borde de arriba.','place:bottom'=>'Cerca del borde de abajo.',
           'place:hand'=>'A mano: al tocar la pieza pregunta la altura.','color:negro'=>'Tirador negro, para toda la obra.','color:aluminio'=>'Tirador de aluminio, para toda la obra.',
           'led:bottom'=>'En la cara de abajo de la pieza.','led:top'=>'En la cara de arriba de la pieza.','ledEdge:front'=>"A #{HardwarePlan::LED[:margin]} mm del borde de adelante.",'ledEdge:back'=>"A #{HardwarePlan::LED[:margin]} mm del borde de atrás."}.freeze
    TOUCH={'door'=>'Tocá una puerta: le pone las bisagras según su alto.',
           'drawer'=>'Tocá el frente de un cajón: le pone el par de correderas que entra.',
           'sliding'=>'Tocá una puerta corrediza: pone el riel del techo y el del piso, de lateral a lateral.',
           'piston'=>'Tocá una puerta que abre hacia arriba: le pone los pistones y las bisagras arriba.',
           'handle'=>'Tocá una puerta o un frente: le pone el tirador.',
           'lock'=>'Tocá una puerta o un frente: le pone la cerradura.',
           'led'=>'Tocá un estante, un techo o un piso: le pone un perfil LED de todo su ancho.',
           'remove'=>'Tocá una puerta, un frente o una pieza con LED para sacarle los herrajes.'}.freeze
    NOTHING='No tiene herrajes.'
    GONE='La pieza ya no existe; apuntala de nuevo.'
    LOCKED='La pieza o un contenedor está bloqueado.'
    GHOST=[0,150,214].freeze
    # Con más piezas que estas en el modelo, una puerta suelta se mide solo contra lo que está suelto como ella.
    LOOSE_LIMIT=3000
    FACES_MEASURED=400
    MM=25.4

    attr_reader :kind,:hinge_side

    # furniture_for.(pieceId) -> {'id','name','hinges'=>{pieceId=>{'side','heights'}}} del mueble generado o guardado en
    # la guía, o nil. on_placed.() avisa que cambió lo dibujado; remember.(opciones) guarda lo elegido en la barra.
    def initialize(model,on_event:,guard:,options:{},furniture_for:nil,on_placed:nil,remember:nil)
      @kind=KIND_NAMES.key?(options['kind']) ? options['kind'] : 'door'
      @hinge_side=SIDE_OPTIONS.to_h.key?(options['side']) ? options['side'] : 'auto'
      @choice=CHOICES.to_h { |name,values| [name,values.include?(options[name]) ? options[name] : values.first] }
      take_handles(options)
      @furniture_for=furniture_for;@on_placed=on_placed;@ghost=[]
      super(model,service:MaterialSampleTool::ReadOnlyContext.new,options:{'mode'=>'hardware','side'=>'front','immediate'=>true},on_event:on_event,guard:guard,remember:remember,swatches:lambda { |_mode| [] })
    end
    # 0.9.3: el tirador que eligió la ventana: distancia entre agujeros y si la obra lleva.
    def take_handles(options)
      @centers=options['centers'].is_a?(Numeric) && HardwareModel::HANDLE_CENTERS.cover?(options['centers']) ? options['centers'] : HardwarePlan::HANDLE[:centers];@handles=options['handles']!=false
    end
    def use_handles(options)
      take_handles(options);@choice=@choice.merge('color'=>options['color']);clear;@plan=nil
      invalidate(@view) if @view
    end
    def status;super.merge('kind'=>@kind,'hingeSide'=>@hinge_side);end
    def activate
      super
      emit(TOUCH[@kind])
    end
    def emit(message,**details)
      message='Terminaste de poner herrajes.' if @stopped && details.empty?
      super
    end
    def update_options(_options);end
    def set_view_options(_options);end
    def cursor_name;blocked? ? 'blocked' : @kind=='remove' ? 'remove' : 'hardware';end

    # ---- La barra: pestañas y, en Puerta, el lado de las bisagras.
    def ui_on?;in_view? && immediate?;end
    def ui_tabs;KIND_TABS;end
    def ui_title;'HERRAJES';end
    def ui_wrap_tabs?;true;end
    def ui_options
      case @kind
      when 'door' then {label:'Lado',items:SIDE_OPTIONS+[[nil,'Cierre']]+CLOSE_OPTIONS+[[nil,'Altura']]+HEIGHT_OPTIONS}
      when 'drawer' then {label:'Tipo',items:RUNNER_OPTIONS+[[nil,'Cierre']]+CLOSE_OPTIONS+[[nil,'Altura']]+HEIGHT_OPTIONS}
      when 'piston' then {label:'Pistones',items:PISTON_OPTIONS+[[nil,'Altura']]+HEIGHT_OPTIONS}
      when 'sliding' then {label:'Guía',items:RAIL_OPTIONS}
      when 'handle' then {label:'Posición',items:PLACE_OPTIONS+[[nil,'Color']]+COLOR_OPTIONS}
      when 'lock' then {label:'Altura',items:HEIGHT_OPTIONS}
      when 'led' then {label:'Cara',items:LED_OPTIONS+[[nil,'Borde']]+LED_EDGE_OPTIONS}
      end
    end
    def ui_layout(view)
      @ui_layout=nil unless @ui_kind==@kind;@ui_kind=@kind
      super
    end
    def bar_active?(key);[@kind,@hinge_side].include?(key) || @choice.any? { |name,value| key=="#{name}:#{value}" };end
    def bar_hint(key)
      TOUCH[key] || HINTS[key] || {'auto'=>'Automático: del lado donde está el lateral.','left'=>'Bisagras a la izquierda, mirando el mueble de frente (tecla ←).',
                     'right'=>'Bisagras a la derecha, mirando el mueble de frente (tecla →).'}.fetch(key,'')
    end
    def ui_hint(item);item[0]==:band ? TOUCH[@kind] : bar_hint(item[1]);end
    def ui_click(item)
      return if item[0]==:band
      verify_guard!
      return choose_kind(item[1]) if KIND_NAMES.key?(item[1])
      item[1].include?(':') ? choose(*item[1].split(':')) : choose_side(item[1])
    end
    def choose_kind(kind)
      clear;@last_error=nil;@kind=kind
      remember!;emit("#{KIND_NAMES[kind]}. #{TOUCH[kind]}")
    end
    def choose_side(side)
      clear;@last_error=nil;@hinge_side=side
      remember!;emit("Bisagras del lado: #{SIDE_OPTIONS.to_h[side].downcase}. #{TOUCH['door']}")
    end
    def choose(name,value)
      clear;@last_error=nil;@choice=@choice.merge(name=>value)
      remember!;emit("#{HINTS["#{name}:#{value}"]} #{TOUCH[@kind]}")
    end
    def remember!;@remember.call({'kind'=>@kind,'side'=>@hinge_side}.merge(@choice)) if @remember;end

    def onKeyDown(key,repeat,flags,view)
      modifier_key!(key,true);flags=key_flags(key,flags)
      return true if [9,37,38,39,40].include?(key) && repeat.is_a?(Integer) && repeat>1
      case key
      when 27 then onCancel(0,view)
      when 9
        verify_guard!
        keys=KIND_TABS.map(&:first);choose_kind(keys[(keys.index(@kind)+((flags & SHIFT_MASK)!=0 ? -1 : 1))%keys.length]);rehover!(view)
      when 38,40 then verify_guard!;change_depth(key==40 ? 1 : -1,view)
      when 37,39
        return false unless @kind=='door'
        verify_guard!
        wanted=key==37 ? 'left' : 'right';choose_side(@hinge_side==wanted ? 'auto' : wanted);rehover!(view)
      else return false
      end
      true
    end
    def onKeyUp(key,_repeat,_flags,_view);modifier_key!(key,false);false;end
    def keyboard_material(_backwards=false);end
    def sample_flag?(_flags);false;end
    def copies_gesture?;false;end

    # ---- Qué se tocó. Un herraje ya dibujado vale por su puerta o su frente.
    def candidate(picker,index,active,edge:false)
      path=picker.path_at(index);path=path.to_a if path.respond_to?(:to_a)
      return super unless path.is_a?(Array) && path.first && HardwareModel.group?(path.first)
      item=path.find { |entity| entity.respond_to?(:get_attribute) && entity.get_attribute(HardwareModel::DICTIONARY,'role')=='item' }
      target=item && target_of(item.get_attribute(HardwareModel::DICTIONARY,'pieceId'));kind=item && item.get_attribute(HardwareModel::DICTIONARY,'kind')
      # 0.9.3: con Quitar, tocar el tirador o la cerradura saca solo eso.
      target && @kind=='remove' && HardwarePlan::FRONTS.include?(kind) ? target.merge('_only'=>kind) : target
    end
    def target_of(piece_id)
      entities=@model.entities.to_a
      instances=piece_id.to_s.split('/').map do |pid|
        found=entities.find { |entity| instance?(entity) && entity.persistent_id.to_s==pid } or return nil
        entities=entities_for(found);found
      end
      face=instances.empty? ? nil : entities_for(instances.last).grep(Sketchup::Face).first
      face && {'pieceId'=>piece_id,'faceIds'=>[persistent(face)],'_face'=>face,'_instances'=>instances,'name'=>piece_name(instances.last)}
    end
    def piece_name(entity)
      name=entity.name.to_s;name.empty? ? entity.definition.name.to_s : name
    end

    # ---- La cuenta para la pieza apuntada, una vez por pieza mientras no cambie nada.
    def plan_for(target,view=nil)
      key=[target['pieceId'],target['_only'],@kind,@hinge_side,@choice,@typed,@generation,open_key]
      return @plan[1] if @plan && @plan[0]==key
      result=begin
        raise ExportError,GONE unless target['_instances'].all? { |entity| HardwareModel.live?(entity) }
        raise ExportError,LOCKED if target['_instances'].any? { |entity| entity.respond_to?(:locked?) && entity.locked? }
        # 0.9.4: con la pieza abierta SketchUp la informa derecha: en un mueble girado saldrían mal sus ejes.
        raise ExportError,OpenContext::PIECE if OpenContext.piece_open?(@model,target['_instances'])
        @kind=='remove' ? removal(target) : @kind=='led' ? lighting(target,view) : placement(target,view)
      rescue ExportError=>error
        {error:error.message}
      end
      @plan=[key,result];result
    end
    def placement(target,view)
      return front_placement(target,view) if HardwarePlan::FRONTS.include?(@kind)
      known=furniture_of(target['pieceId'])
      plan=HardwarePlan.build(@kind,target['pieceId'],boxes_around(target),furniture:known && known['id'],side:@hinge_side=='auto' ? nil : @hinge_side,
                              saved:known && known['hinges'],facing:facing(view),
                              fronts:fronts_for(target,known),setups:HardwareModel.setups(@model),choice:{'close'=>@choice['close'],'runner'=>@choice['runner'],'pistons'=>@choice['pistons'],'rail'=>@choice['rail']}.merge(@typed || {}))
      name=(known && known['name']) || name_of(target['_instances'],plan[:furniture])
      plan.merge(name:name,placed:(drawn(plan[:parts])+rails_drawn(plan[:replaces] || [])).uniq.length)
    end
    # 0.9.3: el tirador o la cerradura de esa pieza. Lo demás que tenga queda como está.
    def front_placement(target,view)
      known=furniture_of(target['pieceId']);roles=HardwareModel.roles(@model);role=roles[target['pieceId']].to_s;setups=HardwareModel.setups(@model)
      role=roles[role[HardwareModel::PART_OF.length..-1]].to_s if role.start_with?(HardwareModel::PART_OF)
      raise ExportError,MARKED_NONE if role=='none'
      raise ExportError,NO_HANDLES if @kind=='handle' && !@handles
      ids=piece_ids(target);stored=setups.values_at(*ids).compact.first || {}
      sliding=boxes_around(target) && HardwarePlan.plain(@boxes_names[target['pieceId']]).match?(HardwarePlan::SLIDING)
      leaf=role=='door' ? (stored['lift'] ? 'piston' : sliding ? 'sliding' : 'door') : HardwarePlan::KINDS.include?(role) ? role : nil
      hinge=drawn(ids).find { |item| item.get_attribute(HardwareModel::DICTIONARY,'kind')=='hinge' }
      choice=@kind=='lock' ? {} : {'handle'=>@choice['place']=='hand' ? 'auto' : @choice['place']}
      plan=HardwarePlan.build(@kind,target['pieceId'],boxes_around(target),furniture:known && known['id'],side:hinge && hinge.get_attribute(HardwareModel::DICTIONARY,'side'),saved:known && known['hinges'],facing:facing(view),
                              setups:setups,choice:choice.merge(@typed || {}),leaf:leaf,fronts:fronts_for(target,known))
      plan.merge(name:(known && known['name']) || name_of(target['_instances'],plan[:furniture]),placed:drawn(plan[:parts]).count { |item| item.get_attribute(HardwareModel::DICTIONARY,'kind')==@kind },
                 role:plan[:kind]=='piston' ? 'door' : plan[:kind])
    end
    # La pieza tocada o, si lo suyo no está a su nombre, todas las que forman su puerta.
    def piece_ids(target);drawn([target['pieceId']]).empty? ? door_parts(target) : [target['pieceId']];end
    # Con qué se dibujan el tirador y la cerradura: lo que la pieza ya tiene se rehace en su nuevo lugar, con su mismo tirador.
    def fronts_for(target,known)
      ids=piece_ids(target);own=drawn(ids).map { |item| %w[kind lengthMm type].map { |field| item.get_attribute(HardwareModel::DICTIONARY,field) } };has=own.find { |kind,_,_| kind=='handle' }
      without=known && (known['withoutHandle'] || []).any? { |id| ids.include?(id) } && !(HardwareModel.setups(@model).values_at(*ids).compact.first || {})['handle']
      steps=target['pieceId'].split('/');names=known ? {known['id']=>known['name']} : target['_instances'][0..-2].each_with_index.to_h { |entity,i| [steps[0..i].join('/'),piece_name(entity)] }
      {centers:has && @kind!='handle' ? has[1] : @centers,color:has && @kind!='handle' ? has[2] : @choice['color'],handle:!!has || (@handles && !without),
       with:own.map(&:first) & HardwarePlan::FRONTS,names:names}
    end
    # 0.9.3 · LED en la pieza tocada.
    def lighting(target,view)
      known=furniture_of(target['pieceId'])
      plan=HardwarePlan.led(target['pieceId'],boxes_around(target),side:@choice['led'],edge:@choice['ledEdge'],furniture:known && known['id'],facing:facing(view))
      plan.merge(name:(known && known['name']) || name_of(target['_instances'],plan[:furniture]),
                 placed:drawn(plan[:parts]).count { |item| HardwareModel.led?(item) && item.get_attribute(HardwareModel::DICTIONARY,'side')==@choice['led'] })
    end
    def furniture_of(piece_id)
      found=@furniture_for && @furniture_for.call(piece_id)
      found if found && piece_id.start_with?("#{found['id']}/")
    end
    def name_of(instances,id);piece_name(instances[id.split('/').length-1]);end
    # Para una hoja suelta, sin nada detrás: el afuera es el lado desde donde se la mira.
    def facing(view)
      camera=view.respond_to?(:camera) ? view.camera : nil
      camera.respond_to?(:direction) && camera.direction ? camera.direction.to_a.map { |n| -n } : nil
    end
    # Quitar: lo dibujado para esa pieza (o para la puerta de varias piezas de la que es parte) y, si por su nombre lleva
    # herrajes, queda dicho que no.
    def removal(target)
      boxes_around(target);parts=[target['pieceId']]
      parts=door_parts(target) if drawn(parts).empty?
      if (only=target['_only'])
        items=drawn(parts).select { |item| item.get_attribute(HardwareModel::DICTIONARY,'kind')==only };own=HardwareModel.setups(@model).values_at(*parts).compact.first || {}
        # «none»: la ventana no lo vuelve a poner.
        left=only=='handle' ? own.merge('handle'=>'none') : own.reject { |field,_| field=='lock' }
        return {parts:parts,only:[only],setups:{target['pieceId']=>left.empty? ? nil : left},text:"Quitar #{drawn_text(items)}",items:items}
      end
      roles=HardwareModel.roles(@model)
      # 0.9.3: los rieles son de todo el hueco: se sacan con cualquiera de sus hojas, y ninguna de ellas los lleva más.
      if (leaves=railed_leaves(target,parts,roles)).any? then parts=(parts+leaves).uniq end
      items=drawn(parts)
      named=@boxes_names.values_at(*parts).any? { |name| HardwarePlan.plain(name).match?(HardwarePlan::NAMED) }
      # 0.9.3: sacarle solo el LED no dice nada de sus otros herrajes.
      return {parts:parts,text:"Quitar #{drawn_text(items)}",items:items,led:true} if !items.empty? && items.all? { |item| HardwareModel.led?(item) }
      change=parts.map { |id| [id,named ? 'none' : nil] }.to_h.reject { |id,role| roles[id]==role }
      return {neutral:NOTHING,parts:parts} if items.empty? && change.empty?
      {parts:parts,roles:change,text:items.empty? ? 'Marcarla sin herrajes' : "Quitar #{drawn_text(items)}",items:items}
    end
    def railed_leaves(target,parts,roles)
      sliding=lambda { |id| role=roles[id].to_s;role=roles[role.sub(HardwareModel::PART_OF,'')].to_s if role.start_with?(HardwareModel::PART_OF);role.empty? ? HardwarePlan.plain(@boxes_names[id]).match?(HardwarePlan::SLIDING) : role=='sliding' }
      return [] unless parts.any?(&sliding)
      own=HardwarePlan.build('sliding',target['pieceId'],boxes_around(target))[:replaces]
      rails_drawn(own).empty? ? [] : own.select { |id| sliding.call(id) || !drawn([id]).empty? }
    rescue ExportError
      []
    end
    def rails_drawn(parts);drawn(parts).select { |item| item.get_attribute(HardwareModel::DICTIONARY,'kind')=='rail' };end
    def door_parts(target)
      boxes=boxes_around(target);own=boxes.find { |box| box[:id]==target['pieceId'] }
      axes=HardwarePlan.axes_for(HardwarePlan.facing_of(own))
      HardwarePlan.parts_of(own[:id],boxes.to_h { |box| [box[:id],HardwarePlan.range(box,axes)] },boxes.to_h { |box| [box[:id],HardwarePlan.plain(box[:name])] })
    rescue ExportError
      [target['pieceId']]
    end
    def drawn(parts)
      @drawn=[@generation,HardwareModel.groups(@model).flat_map { |group| HardwareModel.items(group) }] unless @drawn && @drawn[0]==@generation
      @drawn[1].select { |item| HardwareModel.live?(item) && parts.include?(item.get_attribute(HardwareModel::DICTIONARY,'pieceId')) }
    end
    def drawn_text(items)
      count=items.group_by { |item| item.get_attribute(HardwareModel::DICTIONARY,'kind') }.transform_values(&:length)
      [['hinge','bisagra'],['runner','corredera'],['rail','riel'],['piston','pistón'],['handle','tirador'],['lock','cerradura'],['led','tramo de LED']].filter_map do |kind,word|
        n=count[kind];next unless n
        "#{n} #{n==1 ? word : {'rail'=>'rieles','piston'=>'pistones','handle'=>'tiradores','led'=>'tramos de LED'}[kind] || "#{word}s"}"
      end.join(' y ')
    end

    # Las piezas que rodean a la tocada, en mm: las de su grupo de primer nivel o, si está suelta, las del modelo.
    def boxes_around(target)
      root=target['_instances'].first;single=target['_instances'].length==1
      key=[@generation,open_key,single ? nil : root.object_id]
      unless @boxes && @boxes[0]==key
        paths=@occurrences.all_paths(@generation)
        paths=single ? (paths.length>LOOSE_LIMIT ? paths.select { |path| path.length==1 } : paths) : paths.select { |path| path.first.equal?(root) }
        # Las medidas por definición también: abrir un grupo cambia en qué coordenadas informa SketchUp sus vértices.
        @measured=nil unless @measured_at==key[0,2];@measured_at=key[0,2]
        @boxes=[key,paths.filter_map { |path| box_of(path) }]
        @boxes_names=@boxes[1].to_h { |box| [box[:id],box[:name]] }
      end
      @boxes[1]
    end
    def box_of(path)
      limits=limits_of(path.last) or return nil
      m=world_matrix(path).map(&:to_f);m[12,3]=m[12,3].map { |n| n*MM }
      {id:path.map { |entity| persistent(entity) }.join('/'),name:piece_name(path.last),min:limits[0],max:limits[1],matrix:m}
    end
    def limits_of(entity)
      @measured||={}.compare_by_identity;definition=entity.definition
      return @measured[definition] if @measured.key?(definition)
      faces=entities_for(entity).grep(Sketchup::Face)
      @measured[definition]=if faces.empty? then nil
        elsif faces.length>FACES_MEASURED && definition.respond_to?(:bounds) then [definition.bounds.min,definition.bounds.max].map { |point| point.to_a.map { |n| n.to_f*MM } }
        else
          points=faces.flat_map { |face| face.respond_to?(:vertices) ? face.vertices.map(&:position) : face.mesh(0).points }.map(&:to_a)
          [:min,:max].map { |edge| (0..2).map { |axis| points.map { |point| point[axis] }.public_send(edge).to_f*MM } }
        end
    end

    # ---- Vista previa.
    def hover!(target)
      @target=target;@preview=nil;@copy_triangles=[];@copy_outline=[]
      plan=plan_for(target,@view)
      @hover={'pieceId'=>target['pieceId'],'faceId'=>target['faceIds'].first,'name'=>target['name'],'verdict'=>{'ok'=>plan[:error].nil? && plan[:neutral].nil?,'reason'=>plan[:error] || plan[:neutral]}}
      @hover['verdict']['neutral']=true if plan[:neutral]
      @hover['depth']={'index'=>@depth,'count'=>@stack_count} if @stack_count>1
      @hover['hardware']=plan[:text] if plan[:text]
      outline_parts(target,plan[:parts])
      @ghost=(plan[:placements] || []).map { |placement| ghost_lines(placement) }
      emit(plan[:error] ? 'No se pueden poner herrajes acá.' : plan[:neutral] || "#{plan[:text]}. Clic para #{@kind=='remove' ? 'quitar' : 'poner'}; Esc termina.",error:plan[:error],hover:true)
    end
    # Toda la puerta resaltada, aunque sean varias piezas.
    def outline_parts(target,parts)
      triangles=[];edges=[]
      (parts || [target['pieceId']]).each do |id|
        piece=id==target['pieceId'] ? target : target_of(id) or next
        overlay_faces(piece,entities_for(piece['_instances'].last).grep(Sketchup::Face))
        triangles.concat(@triangles);edges.concat(@outline)
      end
      @triangles=triangles;@outline=edges;@normal_line=[]
    end
    def hover_color(alpha);rgba(neutral? ? NEUTRAL : blocked? ? [220,30,30] : ORANGE,alpha);end
    CUP=[[4.5,-12.0,-17.5],[39.5,0.0,17.5]].freeze
    BOX_EDGES=[[0,1],[1,3],[3,2],[2,0],[4,5],[5,7],[7,6],[6,4],[0,4],[1,5],[2,6],[3,7]].freeze
    # Las aristas de las formas que va a dibujar HardwareModel, en su lugar del modelo.
    def ghost_lines(placement)
      m=placement['matrix'];m=m[0,12]+m[12,3].map { |n| n/MM }+[1.0]
      boxes=placement['kind']=='hinge' ? HardwareModel.hinge_boxes(placement['codo'])+[CUP] : HardwareModel.solids(placement['kind'],placement['lengthMm'],placement['type'],placement['widthMm'])
      boxes.flat_map do |low,high|
        corners=[0,1].product([0,1],[0,1]).map { |x,y,z| world_point([[low,high][x][0],[low,high][y][1],[low,high][z][2]].map { |n| n/MM },m) }
        BOX_EDGES.flat_map { |a,b| [corners[a],corners[b]] }
      end
    end
    def clear;super;@ghost=[];end
    def onMouseMove(flags,x,y,view)
      @view=view
      super
      @ghost=[] unless @target
    end
    def onCancel(reason,view)
      @ghost=[]
      super
    end
    def draw(view)
      unless @triangles.nil? || @triangles.empty?
        view.drawing_color=hover_color(70)
        view.draw(gl(:GL_TRIANGLES,4),@triangles)
        draw_outline(view)
      end
      draw_ghost(view)
      draw_ui(view)
      draw_tooltip(view)
    end
    # Por encima de la puerta (si no, la propia hoja los taparía), con un borde claro para que se lean sobre cualquier color.
    def draw_ghost(view)
      points=@ghost.flatten(1);return if points.empty?
      flat=view.respond_to?(:screen_coords) && view.respond_to?(:draw2d)
      points=points.map { |point| at=view.screen_coords(point);point_class.new(at.x,at.y,0) } if flat
      [[[255,255,255],5],[GHOST,2]].each do |rgb,width|
        view.line_width=line_px(width) if view.respond_to?(:line_width=)
        view.drawing_color=rgba(rgb,255)
        flat ? view.draw2d(gl(:GL_LINES,1),points) : view.draw(gl(:GL_LINES,1),points)
      end
      view.line_width=1 if view.respond_to?(:line_width=)
    end
    def tooltip_lines(boxed)
      colors=tip_colors(boxed)
      return [[bar_hint(@bar_hover),colors[:plain]]] if @bar_hover
      return [] unless @hover && @target
      plan=plan_for(@target,@view);depth=@hover['depth']
      name=@hover['name'].to_s.empty? ? 'Pieza sin nombre' : @hover['name'].to_s
      lines=[tip_row([[name,:strong],[" · #{KIND_NAMES[@kind]}#{depth ? " (#{depth['index']+1} de #{depth['count']} · ↑/↓)" : ''}",:muted]],colors,:plain)]
      return lines << [plan[:error],colors[:bad],{role: :bad}] if plan[:error]
      return lines << [plan[:neutral],colors[:plain],{role: :plain}] if plan[:neutral]
      lines << tip_row([["→ #{plan[:tip] || plan[:text]}",:good]],colors)
      [plan[:detail],plan[:drill]].compact.each { |text| lines << [text,colors[:muted],{role: :muted}] }
      [plan[:note],plan[:warn]].compact.uniq.each { |text| lines << tip_row([[text,:note]],colors,:note) }
      lines << tip_row([['Ya tiene: el clic los rehace',:muted]],colors,:muted) if plan[:placed].to_i>0
      lines
    end
    def status_summary(_info)
      head="Herrajes · #{KIND_NAMES[@kind]}"
      return "#{head} · último error: #{@last_error}" if @last_error
      hints=[@kind=='remove' ? 'Clic quita los herrajes' : 'Clic pone los herrajes','Tab cambia']
      hints << '←→ lado' if @kind=='door'
      "#{head} — #{(hints+['↑↓ pieza de atrás','Ctrl+Z deshace','Esc termina']).join(' · ')}"
    end

    # ---- El clic: una operación. Se mide de nuevo; lo que se veía puede haber cambiado.
    def onLButtonDown(flags,x,y,view)
      @view=view;modifiers_seen!(flags)
      if (item=ui_item(view,x,y))
        ui_click(item);return invalidate(view)
      end
      verify_guard!
      @pick_cache=nil;@plan=nil
      target=hit(view,x,y,click:true);return unless target
      plan=plan_for(target,view)
      raise ExportError,plan[:error] if plan[:error]
      return say(plan[:neutral],view) if plan[:neutral]
      return place_by_hand(target,plan,view) if @kind!='remove' && by_hand?
      finish(@kind=='remove' ? take_off(plan) : put_on(plan),view)
    rescue StandardError=>error
      reason=error.is_a?(ExportError) ? error.message : "SketchUp no pudo hacerlo (#{error.class})."
      emit(@kind=='remove' ? 'No se quitó nada.' : 'No se puso ningún herraje.',error:reason);invalidate(view)
    end
    def finish(text,view)
      @generation+=1;@last_error=nil
      @on_placed.call if @on_placed
      say(text,view)
    end
    def by_hand?;@kind=='handle' ? @choice['place']=='hand' : @choice['heights']=='hand' && %w[door drawer piston lock].include?(@kind);end
    # 0.8.65: la altura escrita. El cuadro es modal: al volver se verifica y se mide todo otra vez.
    def place_by_hand(target,plan,view)
      typed=ask_heights(plan) or return say('No se cambió nada.',view)
      verify_guard!
      @pick_cache=nil;@plan=nil;@typed=typed
      again=plan_for(target,view)
      raise ExportError,again[:error] if again[:error]
      finish(put_on(again),view)
    ensure
      @typed=nil;@plan=nil
    end
    # Lo elegido para esa pieza, o nil si se cancela. Todo vacío: vuelve a la altura automática.
    def ask_heights(plan)
      raise ExportError,'Esta versión de SketchUp no permite preguntar la altura. Cambiala en Herrajes.' unless defined?(UI) && UI.respond_to?(:inputbox)
      now,labels=case @kind
                 when 'door' then [plan[:heights],plan[:heights].each_index.map { |i| "Bisagra #{i+1}, desde abajo (mm)" }]
                 when 'drawer' then [[plan[:height]],['Desde abajo del frente (mm)']]
                 when 'handle','lock' then [[plan[:at]],['Del canto de abajo de la pieza a su centro (mm)']]
                 else [plan[:pistonAt],['En el lateral, desde arriba (mm)','En la puerta, desde arriba (mm)']]
                 end
      title={'door'=>'Altura de las bisagras','drawer'=>'Altura de las correderas','piston'=>'Altura de los pistones','handle'=>'Altura del tirador','lock'=>'Altura de la cerradura'}[@kind]
      answer=UI.inputbox(labels,now.map { |n| HardwarePlan.text(n) },"#{title} (vacío: automática)")
      return nil unless answer.is_a?(Array)
      answer=answer.map { |text| text.to_s.strip }
      return {'door'=>{'heights'=>[]},'drawer'=>{'height'=>nil},'piston'=>{'pistonAt'=>nil},'handle'=>{'handle'=>'auto','retyped'=>true},'lock'=>{'lock'=>true}}[@kind] if answer.all?(&:empty?)
      values=answer.map { |text| text.match?(/\A\d{1,4}(?:[.,]\d+)?\z/) ? text.tr(',','.').to_f.round(1) : raise(ExportError,"«#{text}» no es una medida en mm.") }
      if @kind=='piston'
        raise ExportError,"El pistón no entra así: en el lateral va más abajo que en la puerta, por lo menos #{HardwarePlan::PISTON[:apart]} mm, y los dos dentro de los #{HardwarePlan.text(plan[:tall])} mm de la puerta." unless HardwarePlan.piston_at?(values,plan[:tall])
        return {'pistonAt'=>values}
      end
      low,high=plan[:limits];bad=values.find { |value| value<low || value>high }
      raise ExportError,"#{HardwarePlan.text(bad)} mm no sirve: va entre #{HardwarePlan.text(low)} y #{HardwarePlan.text(high)}." if bad
      return {'height'=>values[0]} if @kind=='drawer'
      return {@kind=>values[0]} if HardwarePlan::FRONTS.include?(@kind)
      near=HardwarePlan::HINGE_APART;values=values.sort
      raise ExportError,"Dos bisagras quedan a menos de #{near} mm una de otra." if values.each_cons(2).any? { |a,b| b-a<near }
      {'heights'=>values}
    end
    def say(text,view)
      clear;flash_status!(text);emit(text)
      invalidate(view)
    end
    def put_on(plan)
      if plan[:kind]=='led'
        HardwareModel.light(@model,id:plan[:furniture],name:plan[:name],placements:plan[:placements],piece:plan[:lead])
        return "Listo: #{plan[:text]}. Tocá otra; Ctrl+Z deshace."
      end
      # La puerta se cuenta una vez, por su pieza más alta; las otras quedan como parte de ella y la ventana la mide entera.
      HardwareModel.brush(@model,id:plan[:furniture],name:plan[:name],placements:plan[:placements],parts:plan[:parts],
                          roles:plan[:parts].to_h { |id| [id,"#{HardwareModel::PART_OF}#{plan[:lead]}"] }.merge(plan[:lead]=>plan[:role] || (@kind=='piston' ? 'door' : @kind)),kinds:plan[:kinds],
                          setups:setups_of(plan),rails:plan[:replaces] || [])
      "Listo: #{plan[:text][0].downcase}#{plan[:text][1..-1]}.#{" #{plan[:warn]}" if plan[:warn]} Tocá otra; Ctrl+Z deshace."
    end
    # El tipo de guía va en la pieza que lleva los rieles del hueco, que puede no ser la tocada.
    def setups_of(plan)
      return {plan[:lead]=>plan[:setup].empty? ? nil : plan[:setup]} unless (lead=plan[:rail_lead])
      return {lead=>plan[:setup]} if plan[:parts].include?(lead)
      # El tirador y la cerradura son de cada hoja: a la que lleva los rieles pasa solo la guía.
      own=plan[:setup].reject { |field,_| field=='rail' }
      {lead=>(HardwareModel.setups(@model)[lead] || {}).merge(plan[:setup].slice('rail')),plan[:lead]=>own.empty? ? nil : own}
    end
    def take_off(plan)
      if plan[:led]
        HardwareModel.unlight(@model,plan[:parts])
        return 'LED quitado. Ctrl+Z deshace.'
      end
      removed=HardwareModel.unbrush(@model,parts:plan[:parts],roles:plan[:roles] || {},kinds:plan[:only],setups:plan[:setups] || {})
      return "#{plan[:only]==['handle'] ? 'Tirador quitado' : 'Cerradura quitada'}. Ctrl+Z deshace." if plan[:only]
      removed.zero? ? 'Queda sin herrajes. Ctrl+Z deshace.' : 'Herrajes quitados. Ctrl+Z deshace.'
    end

    # Clic derecho: lo que ayuda a llegar a la pieza de atrás.
    def getMenu(menu,_flags=0,x=nil,y=nil,view=nil)
      onMouseMove(nil,x,y,view) if view && x && y && @mouse!=[x,y]
      target=@target
      if target
        if %w[door drawer piston handle lock].include?(@kind) && !by_hand?
          menu.add_item('Poner a otra altura…') do
            menu_action(view) do
              plan=plan_for(target,view)
              raise ExportError,plan[:error] if plan[:error]
              place_by_hand(target,plan,view)
            end
          end
        end
        menu.add_item('Ocultar esta pieza') { menu_action(view) { hide_piece!(target) } }
      end
      menu.add_item('Mostrar las piezas ocultadas') { menu_action(view) { show_hidden! } } unless hidden_by_tool.empty?
      id=menu.add_item('Transparencia (rayos X)') { menu_action(view) { toggle_view_transparency } }
      menu.set_validation_proc(id) { transparency==true ? MF_ON : MF_OFF } if menu.respond_to?(:set_validation_proc)
      true
    rescue StandardError=>error
      emit('No se pudo armar el menú.',error:error.message);false
    end

    def apply_targets(_targets);raise ExportError,'Esta herramienta no pinta.';end
    def queue(_target);raise ExportError,'Esta herramienta no pinta.';end
  end
  SafeToolCallbacks.wrap(HardwareBrushTool)
end
