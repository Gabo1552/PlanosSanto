# frozen_string_literal: true
require 'tempfile'
require 'securerandom'
require_relative 'catalog_store'
require_relative 'supplier_order'
require_relative 'maderera_profile'
require_relative 'ocl_reader'
require_relative 'order_proposal'
require_relative 'guide_store'
require_relative 'order_references'

module PlanosSanto
  class Workshop
    DICT='PlanosSantoPedidos'
    KEY='draft_v1'
    # window_guide (0.8.42): la guía de la ventana ya validada (GuideStore#window_guide). Con ella, el detalle de cada pieza
    # y el código módulo·pieza salen de lo que muestra la ventana (lo mismo que el PDF) y no de la última guía guardada.
    # sent_memory (0.8.56): lo mandado desde un modelo sin guardar, que todavía no tiene archivo con el cual recordarlo.
    def initialize(model,session,directory: CatalogStore.default_directory,window_guide: nil,sent_memory: nil)
      @model=model;@session=session;@catalog=CatalogStore.new(directory:directory);@profiles=MaderaProfileStore.new(directory:directory)
      @window_guide=window_guide;@sent_orders=SentOrders.new(model,directory,sent_memory)
    end
    def catalog
      _bytes,parsed,data=@catalog.load
      {'catalog'=>data,'conflicts'=>@catalog.conflicts(data),'migration'=>@catalog.migration(parsed)}
    end
    def save_catalog(items,revision);data=@catalog.save(items,revision);{'catalog'=>data,'conflicts'=>@catalog.conflicts(data)};end
    def import_catalog(data,revision);data=@catalog.import(data,revision);{'catalog'=>data,'conflicts'=>@catalog.conflicts(data)};end
    # 0.8.50: «Traer materiales del modelo» suma solo los que no tienen ficha y dice cuántos ya estaban.
    def import_model_catalog(review,revision);result=@catalog.import_model(review,revision);result.merge('conflicts'=>@catalog.conflicts(result['catalog']));end
    def add_item(data,revision)
      current=@catalog.read
      raise ExportError,'La biblioteca cambió en otra ventana: volvé a abrirla y repetí el alta del material.' unless current['revision']==revision
      current['items'] << @catalog.new_item(data.fetch('name'),data.fetch('kind','unknown'))
      save_catalog(current['items'],revision)
    end
    def export_catalog(target);@catalog.export(target);{'path'=>target};end
    PRESETS=File.join(__dir__,'presets-taller.json')
    # MATERIALES-02: shipped suggestions, read-only and validated before use.
    def presets
      data=JSON.parse(File.read(PRESETS,mode:'rb:BOM|UTF-8'))
      valid=data.is_a?(Hash) && data['schema']==1 && data['presets'].is_a?(Array) && data['presets'].all? do |preset|
        preset.is_a?(Hash) && preset.keys.sort==%w[id kind label values] && %w[sheet edge].include?(preset['kind']) && preset['values'].is_a?(Hash) &&
          (preset['values'].keys-%w[thicknessMm widthMm lengthMm grain]).empty? && preset['values'].values.all? { |v| v.nil? || [true,false].include?(v) || (v.is_a?(Numeric) && v>0 && v<=100000) }
      end
      raise ExportError,'Los valores sugeridos del taller están dañados; reinstalá la extensión.' unless valid
      {'note'=>data['note'],'presets'=>data['presets']}
    rescue JSON::ParserError,SystemCallError
      raise ExportError,'Los valores sugeridos del taller están dañados; reinstalá la extensión.'
    end
    def add_preset(preset_id,name,revision)
      preset=presets['presets'].find { |row| row['id']==preset_id };raise ExportError,'Ese valor sugerido no existe.' unless preset
      current=@catalog.read
      raise ExportError,'La biblioteca cambió en otra ventana: volvé a abrirla y repetí el alta del material.' unless current['revision']==revision
      name=name.to_s.strip.empty? ? preset['label'] : name
      raise ExportError,'Ya existe un material con ese nombre en la biblioteca.' if current['items'].any? { |item| item['name'].unicode_normalize(:nfc).downcase==@catalog.text(name).downcase }
      item=@catalog.suggested_item(name,preset['kind'],preset['values'],'preset',{'source'=>'preset','presetId'=>preset['id']},preset_id:preset['id'])
      save_catalog(current['items']+[item],revision)
    end
    # 0.9.3 · «Cargar herrajes sugeridos»: las fichas elegidas (los datos y su fuente están en ui/suggestedHardware.ts), sin precio, en una
    # sola escritura. La que ya está por nombre, o por código entre los herrajes, se saltea.
    def add_hardware(rows,revision)
      raise ExportError,'Elegí qué herrajes cargar.' unless rows.is_a?(Array) && !rows.empty? && rows.length<=200
      current=@catalog.read
      raise ExportError,'La biblioteca cambió en otra ventana: volvé a abrirla y repetí la carga de herrajes.' unless current['revision']==revision
      same=lambda { |value| value.to_s.unicode_normalize(:nfc).strip.downcase }
      names=current['items'].map { |item| same.call(item['name']) };codes=current['items'].select { |item| item['kind']=='hardware' }.map { |item| same.call(item['sku']) }
      added=rows.filter_map do |row|
        length=row.is_a?(Hash) ? row['lengthMm'] : nil
        raise ExportError,'Lista de herrajes sugeridos inválida.' unless row.is_a?(Hash) && row['name'].is_a?(String) && !row['name'].strip.empty? &&
          [row['sku'],row['notes']].all? { |value| value.nil? || value.is_a?(String) } && (length.nil? || (length.is_a?(Numeric) && length>0 && length<=100_000))
        name=same.call(row['name']);code=same.call(row['sku'])
        next if names.include?(name) || (!code.empty? && codes.include?(code))
        names << name;codes << code
        @catalog.new_item(row['name'],'hardware',{'source'=>'suggested','record'=>SecureRandom.uuid}).merge('sku'=>row['sku'].to_s.strip,'lengthMm'=>length,'notes'=>row['notes'].to_s)
      end
      return {'catalog'=>current,'conflicts'=>@catalog.conflicts(current),'added'=>0} if added.empty?
      save_catalog(current['items']+added,revision).merge('added'=>added.length)
    end
    def add_variant(base_id,thickness,revision,name: nil)
      current=@catalog.read
      raise ExportError,'La biblioteca cambió en otra ventana: volvé a abrirla y repetí la variante.' unless current['revision']==revision
      item=@catalog.variant_item(current['items'].find { |row| row['id']==base_id },thickness,name)
      raise ExportError,'Ya existe un material con ese nombre en la biblioteca.' if current['items'].any? { |row| row['name'].unicode_normalize(:nfc).downcase==item['name'].downcase }
      save_catalog(current['items']+[item],revision)
    end
    # 0.8.20: «Agregar 16 mm a la ficha» from the cutlist or the order. Adding to a list commutes with any
    # other edit, so it needs no revision from the window: the store reads the current one.
    def add_thickness(id,thickness);data=@catalog.add_thickness(id,thickness);{'catalog'=>data,'conflicts'=>@catalog.conflicts(data)};end
    def maderera_profiles
      {'profiles'=>@profiles.read,'template'=>MaderaProfile.template}
    end
    def save_maderera_profile(profile,revision);@profiles.save(profile,revision);maderera_profiles;end
    def approve_maderera_profile(id,version,revision);@profiles.approve(id,version,revision);maderera_profiles;end
    def activate_maderera_profile(id,revision);@profiles.activate(id,revision);maderera_profiles;end
    # profile: false (0.8.20, Maderera) leaves the supplier profile out: it stays saved, it is just not applied.
    def order(profile: true)
      @session.check_current!
      catalog=@catalog.read;report=nil
      read=lambda { report ||= OclReader.capture(@model,roots:furniture_ids) }
      service=SupplierOrder.new(@session.document,@session.fingerprint,catalog,
        material_proposal:lambda { |id| native_proposal(read.call,id,catalog) },maderera:profile ? active_maderera : nil,names:window_names)
      service.detail_codes=codes;@read=read;@order_catalog=catalog
      service
    end
    # Código módulo·pieza de la guía de la ventana o, sin ella, de la guardada. Una guía dañada no inventa códigos:
    # las filas quedan sin código.
    def codes
      OrderProposal.codes(@session.document,@window_guide || GuideStore.new(@model).read)
    rescue ExportError
      {}
    end
    # 0.8.58: los módulos repetidos que dejan sin código a piezas de estas placas, con la misma guía que los códigos.
    def repeated_modules(plan,boards)
      return [] unless @session&.document
      OrderProposal.repeated_modules(@session.document,@window_guide || GuideStore.new(@model).read,plan,boards.flat_map { |board| board['rowIds'] })
    rescue ExportError
      []
    end
    # Nombre de cada pieza en la guía de la ventana (id → nombre), o nil sin ella: el detalle sigue al modelo.
    def window_names
      return nil unless @window_guide
      @window_guide['furniture'].each_with_object({}) { |f,out| f['pieces'].each { |piece| out[piece['id']]=piece['name'] } }
    end
    # A damaged profile file never blocks orders: it only shows in its own screen.
    def active_maderera
      @profiles.active
    rescue ExportError
      nil
    end
    # 0.8.48: solo se leen los muebles de la guía; lo pesado del resto del modelo no agota los topes del recorrido.
    def furniture_ids;@session.document.fetch('furniture',[]).map { |root| root['id'] };end
    def native_piece(report,id)
      @native_pieces=[report,OclReader.by_path(report)] unless @native_pieces && @native_pieces[0].equal?(report)
      @native_pieces[1][id]
    end
    def native_materials(report,piece)
      return [] unless piece
      ids=piece['faces'].flat_map { |face| [face['front_material_id'],face['back_material_id']] }.compact.uniq
      report['materials'].select { |material| ids.include?(material['id']) }
    end
    def bound_catalog_item(material,catalog);OrderProposal.bound_item(material,catalog);end
    def native_proposal(report,id,catalog)
      piece=native_piece(report,id);materials=native_materials(report,piece)
      # 0.8.53: solo la placa de las caras grandes, con la misma regla que Piezas y Muebles.
      sheets=OrderProposal.boards(piece,materials.to_h { |material| [material['id'],material] })
      patch={}
      if sheets.size==1 && (item=bound_catalog_item(sheets.first,catalog)) && item['kind']=='sheet'
        patch['materialId']=item['id']
      end
      edges=materials.select { |material| material['category']=='edge' && material['native_status']=='valid' }
      bindings=edges.filter_map { |material| item=bound_catalog_item(material,catalog);{'observedId'=>material['id'],'catalogId'=>item['id']} if item }
      patch['edgeBindings']=bindings unless bindings.empty?
      patch
    end
    # Draft saved in the model, or nil. A damaged one is reported, never trusted, and replaced on the next save.
    def stored_draft
      raw=@model.get_attribute(DICT,KEY)
      return nil unless raw.is_a?(String) && raw.bytesize<=8*1024*1024
      stored=JSON.parse(raw)
      stored.is_a?(Hash) && stored['rows'].is_a?(Array) ? stored : (@damaged=true;nil)
    rescue JSON::ParserError
      @damaged=true;nil
    end
    def stale?(draft,current)
      !draft.is_a?(Hash) || %w[fingerprint catalogRevision maderera].any? { |key| draft[key]!=current[key] } ||
        !draft['rows'].is_a?(Array) || draft['rows'].map { |r| r.is_a?(Hash) ? r['id'] : nil }.sort_by(&:to_s)!=current['rows'].map { |r| r['id'] }.sort
    end
    # Puntos 3 y 10: the order is always proposed from the painted model when it opens. A saved draft is
    # crossed with that proposal by row id (OrderProposal.merge), never discarded because the model, the
    # library or the supplier profile changed.
    # painted_board (0.8.53): in Maderera a clearly painted board wins over the saved one.
    def build(stored,service=order,painted_board: false)
      fresh=service.proposal
      links=stored.is_a?(Hash) ? stored['edgeLinks'] : nil
      fresh['edgeLinks']=links.is_a?(Array) ? links : []
      proposed=OrderProposal.new(service,@read,@order_catalog).propose(fresh)
      plan=proposed['plan'];merge=nil
      if stored
        merged=OrderProposal.merge(stored,plan,painted_board:painted_board);plan=merged['plan']
        merge=merged['merge'].merge('stale'=>stale?(stored,fresh)) if stale?(stored,fresh) || merged['merge']['kept']>0
      end
      plan['detailCode']=plan.fetch('detailCode','none');plan['codes']=codes
      {'plan'=>plan,'proposal'=>proposed['proposal'],'merge'=>merge,'service'=>service}
    end
    def plan(reset=false)
      @damaged=false
      built=build(reset ? nil : stored_draft)
      {'plan'=>built['plan'],'catalog'=>@order_catalog,'proposal'=>built['proposal'],'merge'=>built['merge'],'damagedDraft'=>@damaged,
       'audit'=>audit_with(built['service'],built['plan'])}
    end
    # Order rows as the A4 and the labels see them: the proposal crossed with the saved draft, if any.
    def current_plan
      built=build(stored_draft);[built['service'],built['plan']]
    end
    def edge_observations(row)
      proposal=order.proposal
      raise ExportError,'Pieza desconocida en este pedido.' unless proposal['geometry'].key?(row['id'])
      report=OclReader.capture(@model,roots:furniture_ids)
      OclReader.projected_edges(report,row,proposal['geometry'].fetch(row['id']))
    end
    def current_draft!(draft,service=order)
      current=service.proposal
      raise ExportError,'El modelo, la biblioteca o el perfil cambiaron: volvé a abrir el pedido y se actualiza solo.' if stale?(draft,current)
      raise ExportError,'Pedido con campos desconocidos: volvé a abrir el pedido.' unless draft['rows'].all? { |row| row.is_a?(Hash) && SupplierOrder.normalize_row(row).keys.sort==SupplierOrder::ROW_KEYS.sort }
      OrderProposal.check_extras!(draft)
      current
    end
    def proposal_service(draft,ids=nil)
      raise ExportError,'Selección de piezas inválida.' unless ids.nil? || (ids.is_a?(Array) && ids.all?(String))
      service=order;current_draft!(draft,service)
      [service,OrderProposal.new(service,@read,@order_catalog)]
    end
    def with_view(result,service)
      result.merge('plan'=>result['plan'].merge('geometry'=>service.proposal['geometry'],'codes'=>codes))
    end
    # Vuelve a proponer desde el modelo las piezas elegidas (o todas): reemplaza lo editado en esas filas.
    def propose(draft,ids=nil)
      service,proposal=proposal_service(draft,ids)
      with_view(proposal.propose(draft,ids:ids),service)
    end
    # 0.8.15 «Confirmar en bloque»: ya no hay nada que confirmar. Se conserva la acción del bridge sin efecto.
    def confirm_bulk(draft,ids=nil)
      service,_proposal=proposal_service(draft,ids)
      with_view({'plan'=>SupplierOrder.normalize(draft),'confirmed'=>[],'review'=>[]},service)
    end
    def apply_rows(draft,source_id,target_ids,groups)
      raise ExportError,'Elegí piezas destino y qué copiar.' unless target_ids.is_a?(Array) && target_ids.all?(String) && groups.is_a?(Hash)
      service,proposal=proposal_service(draft)
      with_view(proposal.apply(draft,source_id,target_ids,groups.select { |key,value| OrderProposal::GROUPS.key?(key) && value==true }),service)
    end
    STORED=%w[schema fingerprint catalogRevision maderera rows profile edgeLinks detailCode proposed].freeze
    # Punto 11: autosave. The UI sends the draft a moment after each change. When the model, the library,
    # the profile or the edge links changed meanwhile, the draft is crossed again with a new proposal and
    # the result comes back (`changed`). Always returns the live problems of the saved draft.
    def save_plan(draft)
      raise ExportError,'Pedido inválido.' unless draft.is_a?(Hash) && draft['rows'].is_a?(Array)
      service=order;current=service.proposal;stored=stored_draft
      links_changed=Array(stored.is_a?(Hash) ? stored['edgeLinks'] : [])!=Array(draft['edgeLinks'])
      changed=stale?(draft,current) || links_changed || !draft['proposed'].is_a?(Hash)
      built=changed ? build(draft,service) : nil
      draft=built ? built['plan'] : SupplierOrder.normalize(draft)
      current_draft!(draft,service)
      value=JSON.generate(draft.slice(*STORED))
      raise ExportError,'Borrador demasiado grande.' if value.bytesize>8*1024*1024
      write_draft(value) unless value==@model.get_attribute(DICT,KEY)
      result={'saved'=>true,'modelFileSaved'=>false,'changed'=>changed,'audit'=>audit_with(service,draft)}
      result.merge!('plan'=>draft.merge('geometry'=>current['geometry']),'proposal'=>built['proposal'],'merge'=>built['merge']) if built
      result
    end
    def write_draft(value)
      started=false
      begin
        raise ExportError,'No se pudo iniciar la operación.' unless @model.start_operation('Guardar pedido Planos Santo',true)
        started=true;@model.set_attribute(DICT,KEY,value)
        raise ExportError,'No se pudo guardar el pedido.' unless @model.commit_operation
        started=false
      rescue StandardError
        @model.abort_operation if started;raise
      end
    end
    # Live problems (punto 12): physical blockers per row, supplier warnings and, when nothing blocks, the net estimate.
    def audit_with(service,draft)
      errors=service.validate(draft,collect_errors:true)
      normalized=SupplierOrder.normalize(draft)
      result={'blocked'=>errors,'warnings'=>service.warnings(normalized),'excluded'=>normalized['rows'].reject { |row| row['include'] }.map { |row| row.slice('id','detail','excludeReason') },'production_ready'=>false}
      result['estimate']=service.estimate(normalized) if errors.empty? && normalized['rows'].any? { |row| row['include'] }
      result
    rescue ExportError => error
      # Nothing included, or a stale draft: the reason is the only problem to show.
      {'blocked'=>[],'warnings'=>[],'excluded'=>[],'production_ready'=>false,'error'=>error.message}
    end
    def audit(draft);audit_with(order,draft);end
    def check(draft)
      service=order
      service.validate(draft)
      {'valid'=>true,'estimate'=>service.estimate(draft)}
    end
    # Every included row must validate; the rows come from the model proposal crossed with the saved draft.
    def references
      service,draft=current_plan;draft=service.validate(draft)
      draft['rows'].select { |row| row['include'] }.to_h do |row|
        board=service.material(row['materialId'],'sheet')
        roles=OrderReferences.roles(service,row)
        edge_text=row['edgeMap'].each_with_index.map { |role,i| "#{%w[Arr Aba Izq Der][i]}:#{role==0 ? 'sin' : roles[role-1]}" }.join(' ')
        board_text="#{board['sku']} / #{service.mm(service.row_thickness(row))} mm";base,height=service.dimensions(row)
        # 'text' keeps the previous printed contract; the rest is the same edge map and cut as the supplier TXT (Arr·Aba·Izq·Der over base × height).
        [row['id'],{'text'=>"#{board_text} · #{edge_text}",'board'=>board_text,'edgeMap'=>row['edgeMap'].dup,'principal'=>roles[0],'secondary'=>roles[1],'base'=>base,'height'=>height}]
      end
    end
    # The TXT never goes out stale: the painted model is read once more and, if the proposal moved under
    # what the taller did not edit (repainted faces, renamed pieces), the export stops and the order is
    # refreshed when it is opened again. Hand-made edits never trigger this.
    def export_order(draft,directory)
      service=order
      current_draft!(draft,service)
      built=build(draft,service)
      unless canonical(SupplierOrder.normalize(draft)['rows'])==canonical(built['plan']['rows'])
        raise ExportError,'El modelo cambió desde que se abrió el pedido (pintura o nombres de piezas): el pedido se actualiza solo al volver a abrirlo. Revisalo y exportá de nuevo.'
      end
      service.export(draft,directory)
    end
    def canonical(value);value.is_a?(Hash) ? value.sort.to_h.transform_values { |v| canonical(v) } : value.is_a?(Array) ? value.map { |v| canonical(v) } : value;end

    # --- 0.8.20 · Maderera: optimización por placa y un TXT por material -----------------------------------
    # Todas las piezas de todos los muebles analizados, propuestas desde el modelo pintado y la biblioteca y
    # cruzadas con el borrador guardado (lo elegido a mano en versiones anteriores, como la placa de una pieza
    # sin pintar o una pieza excluida, se respeta igual que en la A4). 0.8.53: si la pieza tiene una placa pintada
    # clara va esa y no la guardada, que ya no hay pantalla para cambiar. Nunca escribe el borrador ni aplica el
    # perfil de maderera: los dos quedan guardados tal como estaban, para poder volver a la pantalla anterior.
    # El giro lo decide el corte elegido en pantalla (rota 0 salvo que se pida girar). 0.8.44 (SAL-03): el detalle lleva
    # el código módulo·pieza (M03·P01 Lateral) si el mueble tiene módulo, así los laterales iguales de dos muebles no se
    # juntan en una línea y la etiqueta de la maderera dice a qué módulo va; sin módulo, sale solo el nombre, como antes.
    def current_board_plan
      @damaged=false;service=order(profile:false)
      plan=build(stored_draft,service,painted_board:true)['plan'].merge('detailCode'=>OrderProposal::CODE_IF_ANY)
      [service,service.board_draft(plan)]
    end
    def board_plan
      @board_plan ||= current_board_plan
    end
    def board_list(rotate: false, method: 'general')
      method=SupplierOrder.optimization_method(method)
      @board_lists ||= {}
      @board_lists[[rotate,method]] ||= board_plan[0].boards(board_plan[1],rotate:rotate,method:method)
    end
    def boards(rotate: false, method: 'general')
      service,plan=board_plan;listed=board_list(rotate:rotate,method:method);names=board_file_names(listed['boards'])
      {'plan'=>service.board_draft(plan,rotate:rotate,method:method),'catalog'=>@order_catalog,'modelName'=>project_name,'boards'=>listed['boards'].map { |board| board.merge('fileName'=>names[board['key']]) },'outside'=>listed['outside'],
       'unlinkedEdges'=>listed['unlinkedEdges'],'repeatedModules'=>repeated_modules(plan,listed['boards']),'sent'=>sent}
    end
    # 0.8.56: lo que se mandó en el último TXT de cada placa. Solo informa: si no se puede leer, Maderera abre igual.
    def sent
      return {'status'=>'none','boards'=>[]} unless @model
      @sent_orders.read(sent_work)
    rescue StandardError => error
      warn("Planos Santo: no se pudo leer lo mandado en el último TXT: #{error.class}")
      {'status'=>'unreadable','boards'=>[]}
    end
    # Muebles y piezas de la guía de hoy, para reconocer la obra.
    def sent_work
      service,plan=board_plan
      roots=@session.document.fetch('furniture',[]).map { |root| count=0;Exporter.each_node([root]) { |node| count+=1 if node['mesh'] };[root['id'],root['name'].to_s,count] }
      {'roots'=>roots,'pieces'=>plan['rows'].map { |row| {'id'=>row['id'],'name'=>row['detail'].to_s,'size'=>sent_size(service,row)} }}
    end
    def sent_size(service,row)
      size=service.dimensions(row);size.all?(Numeric) ? size.map { |value| value.round(3) } : nil
    rescue StandardError
      nil
    end
    # Las piezas de una placa como salieron en su TXT: el mismo plan, medidas y cantos.
    def sent_board(board,at)
      service,plan=board_plan;ids=board['rowIds'].to_h { |id| [id,true] };rows=plan['rows'].select { |row| ids[row['id']] };names={}
      pieces=rows.map do |row|
        base,height=sent_size(service,row)
        edges=row['edgeMap'].map { |role| role==1 ? row['principalId'] : role==2 ? row['secondaryId'] : nil }
        edges.compact.each { |id| names[id] ||= @order_catalog['items'].find { |item| item['id']==id }&.fetch('name','').to_s }
        {'id'=>row['id'],'code'=>(plan['codes'] || {})[row['id']].to_s,'name'=>row['detail'].to_s,'base'=>base,'height'=>height,'edges'=>edges}
      end
      board.slice('key','name','sku','thicknessMm','grain').merge('savedAt'=>at,'edgeNames'=>names,'pieces'=>pieces)
    end
    # Se llama con el TXT ya guardado. Recordarlo nunca hace fallar la exportación: si no se puede, se avisa.
    def remember_sent(result,keys,listed,all: false)
      return result unless @model && @session&.document
      at=Time.now.iso8601
      saved=@sent_orders.remember(listed.select { |board| keys.include?(board['key']) }.map { |board| sent_board(board,at) },sent_work,listed.map { |board| board['key'] },all:all)
      saved ? result.merge('sent'=>saved) : result
    rescue StandardError => error
      warn("Planos Santo: no se pudo recordar el TXT: #{error.class}: #{error.message}")
      result.merge('sentNotice'=>'No se pudo recordar qué se mandó: Maderera no va a poder comparar este TXT.')
    end
    def project_name
      document=@session.document || {}
      name=(document['name'] || document['modelName']).to_s.strip
      name.empty? ? 'Obra' : name
    end
    # Parte de un nombre de archivo sin lo que Windows no acepta.
    def self.file_part(text,limit=60)
      text.to_s.unicode_normalize(:nfc).gsub(/[\\\/:*?"<>|\x00-\x1f]/,' ').strip.squeeze(' ')[0,limit].to_s.strip.sub(/[. ]+\z/,'')
    end
    # obra-material-espesor.txt (18 mm → «18mm», 18,5 mm → «18,5mm»); dos placas que dan el mismo nombre se numeran.
    def board_file_names(boards)
      service,=board_plan;used=Hash.new(0);obra=self.class.file_part(project_name).then { |part| part.empty? ? 'Obra' : part }
      boards.to_h do |board|
        material=self.class.file_part(board['name']).then { |part| part.empty? ? 'Placa' : part }
        base="#{obra}-#{material}-#{service.mm(board['thicknessMm'])}mm";used[base.downcase]+=1
        [board['key'],used[base.downcase]>1 ? "#{base}-#{used[base.downcase]}.txt" : "#{base}.txt"]
      end
    end
    # TXT de una placa listo para guardar (valida antes de abrir el diálogo de guardado).
    def board_export(key,rotate,method: 'general')
      service,plan=board_plan;prepared=service.board_txt(plan,key,rotate:rotate,method:method,listed:board_list(rotate:rotate,method:method)['boards'])
      prepared.merge('fileName'=>board_file_names(board_list(rotate:rotate,method:method)['boards'])[key])
    end
    def self.write_txt(bytes,target)
      target=target.to_s;target+='.txt' unless target.downcase.end_with?('.txt')
      LocalFiles.write_atomic(bytes,target,'.txt')
    end
    def write_board(prepared,target)
      path=self.class.write_txt(prepared['content'],target)
      remember_sent(prepared.reject { |key,_| key=='content' }.merge('path'=>path,'bytes'=>prepared['content'].bytesize),[prepared['key']],board_list['boards'])
    end
    # «Exportar todos»: un TXT por placa en una carpeta nueva dentro de la elegida (nunca reemplaza nada).
    # Las placas con problemas no se exportan y vuelven con el motivo.
    # skip (0.9.4): placas que la ventana no cuenta como tales (un tirador pintado): no se escriben.
    def export_boards(rotate,directory,method: 'general',skip: [])
      service,plan=board_plan;listed=board_list(rotate:rotate,method:method)['boards'];names=board_file_names(listed)
      raise ExportError,'No hay placas para exportar: pintá las piezas con placas de la biblioteca.' if listed.empty?
      ready=[];skipped=[]
      listed.each do |board|
        next if skip.include?(board['key'])
        ready << service.board_txt(plan,board['key'],rotate:rotate,listed:listed,method:method).merge('fileName'=>names[board['key']])
      rescue ExportError => error
        skipped << {'key'=>board['key'],'name'=>board['name'],'thicknessMm'=>board['thicknessMm'],'reason'=>error.message}
      end
      raise ExportError,"No se exportó ninguna placa.#{" #{skipped.first['reason']}" if skipped.any?}" if ready.empty?
      base="#{self.class.file_part(project_name).then { |part| part.empty? ? 'Obra' : part }}-maderera-#{Time.now.strftime('%Y%m%d-%H%M')}"
      target=File.join(directory,base);suffix=1
      target=File.join(directory,"#{base}-#{suffix+=1}") while File.exist?(target)
      staging=File.join(directory,".#{File.basename(target)}-#{SecureRandom.hex(4)}.tmp");Dir.mkdir(staging,0o700)
      ready.each { |entry| File.binwrite(File.join(staging,entry['fileName']),entry['content']) }
      raise ExportError,'Ya existe esa carpeta; no se reemplazó.' if File.exist?(target)
      File.rename(staging,target)
      remember_sent({'directory'=>target,'files'=>ready.map { |entry| entry.reject { |key,_| key=='content' }.merge('file'=>entry['fileName']) },'skipped'=>skipped},ready.map { |entry| entry['key'] },listed,all:true)
    rescue SystemCallError,IOError => error
      raise ExportError,"No se pudieron guardar los TXT: #{LocalFiles.reason(error,target || directory,folder:true)}"
    ensure
      FileUtils.remove_entry(staging) if staging && File.directory?(staging)
    end
  end

  # 0.8.56: qué se mandó en el último TXT de cada placa, para decir después qué cambió.
  # Vive en los datos de la extensión (pedidos/), nunca en el SKP: exportar un TXT no puede dejar el modelo modificado.
  # Un archivo por obra. La clave es la ruta del SKP (como OfflineController#guide_path): Model#guid cambia al guardar. Un
  # «Guardar como» o una copia tienen otra ruta, así que no heredan el pedido. Además la ruta sola no alcanza: el SKP que hoy
  # está ahí tiene que tener los muebles o las piezas que se mandaron (#same_work?); si no, no se compara.
  # Dos renglones JSON: el encabezado (para reconocer la obra sin leer el resto) y las placas.
  class SentOrders
    FOLDER='pedidos'
    SCHEMA=1
    MAX_BYTES=4*1024*1024
    MAX_HEADER=512*1024
    MAX_FILES=100
    MAX_ASIDE=10
    MAX_DAYS=365
    NAME=/\A[0-9a-f]{32}\.json\z/
    ASIDE=/\A[0-9a-f]{32}\.danado-\d{8}-\d{6}-[0-9a-f]{4}\.json\z/
    class Damaged < StandardError; end
    class Newer < StandardError; end

    def self.path(model);model.respond_to?(:path) ? model.path.to_s.tr('\\','/').unicode_normalize(:nfc).downcase : '';end
    def self.leaf(id);id.split('/').last;end

    def initialize(model,directory,memory)
      @model=model;@folder=File.join(LocalFiles.utf8(directory),FOLDER);@memory=memory
    end
    # status: ok · none · other_file (hay TXT de estos muebles, pero de otro archivo) · different (mismo archivo, otra obra) ·
    # damaged · newer · unreadable. Solo con «ok» vuelven las placas.
    def read(work)
      kept=memory
      return kept && same_work?(kept,work) ? view(kept,work).merge('unsaved'=>true) : elsewhere(work) if path.empty?
      record=load(file)
      return view(record,work) if record && same_work?(record,work)
      # Recién se guardó el SKP: lo mandado antes de guardarlo pasa a su archivo.
      if kept && same_work?(kept,work)
        saved=transaction { write(kept['boards'],work) };@memory.clear
        return view(saved,work)
      end
      record ? status('different') : elsewhere(work)
    rescue Damaged
      status('damaged')
    rescue Newer
      status('newer')
    rescue SystemCallError,IOError
      status('unreadable')
    end
    # fresh: las placas recién exportadas. listed: todas las placas del proyecto de hoy. all: «Exportar todos».
    # Un TXT nuevo reemplaza al anterior de su placa. Siguen anotadas las piezas de muebles que están en el modelo y no en
    # la guía de hoy (un pedido por mueble). Una placa que ya no existe se olvida cuando sus piezas salieron en otra.
    def remember(fresh,work,listed,all: false)
      return nil if path.empty? && @memory.nil?
      if path.empty?
        @memory.replace('model'=>@model,'record'=>record(merge(memory,fresh,work,listed,all),work))
        return view(memory,work).merge('unsaved'=>true)
      end
      transaction do
        aside=false
        old=begin
          load(file)
        rescue Damaged
          File.rename(file,File.join(@folder,File.basename(file,'.json')+".danado-#{Time.now.strftime('%Y%m%d-%H%M%S')}-#{SecureRandom.hex(2)}.json"));aside=true;nil
        end
        saved=write(merge(old || memory,fresh,work,listed,all),work);@memory&.clear;prune
        view(saved,work).merge(aside ? {'setAside'=>true} : {})
      end
    end

    private

    def path;self.class.path(@model);end
    def file;File.join(@folder,"#{Digest::SHA256.hexdigest(path)[0,32]}.json");end
    def leaf(id);self.class.leaf(id);end
    def memory;@memory && @memory['model'].equal?(@model) ? @memory['record'] : nil;end
    def status(name,extra={});{'status'=>name,'boards'=>[]}.merge(extra);end
    def view(record,work)
      outside=beyond_guide(work)
      {'status'=>'ok','boards'=>record['boards'],'outside'=>record['boards'].flat_map { |board| board['pieces'] }.select(&outside).map { |piece| piece['id'] }.uniq}
    end
    def record(boards,work)
      {'header'=>{'schema'=>SCHEMA,'path'=>path,'file'=>File.basename(@model.respond_to?(:path) ? @model.path.to_s.tr('\\','/') : ''),'savedAt'=>Time.now.iso8601,'roots'=>work['roots']},'boards'=>boards}
    end
    def merge(old,fresh,work,listed,all)
      return fresh unless old && same_work?(old,work)
      again=fresh.flat_map { |board| board['pieces'] }.flat_map { |piece| [piece['id'],leaf(piece['id'])] }.to_h { |id| [id,true] }
      # Volvió a salir: con su misma ruta o, si ya no está ahí, con otra (se agrupó, se copió).
      resent=->(piece) { again.key?(piece['id']) || (again.key?(leaf(piece['id'])) && entity(piece['id']).nil?) }
      outside=beyond_guide(work)
      kept=old['boards'].filter_map do |board|
        current=fresh.find { |entry| entry['key']==board['key'] }
        if current
          rest=board['pieces'].select(&outside).map { |piece| {'at'=>board['savedAt']}.merge(piece) }
          current['pieces']+=rest;current['edgeNames']=board['edgeNames'].slice(*rest.flat_map { |piece| piece['edges'] }).merge(current['edgeNames'])
          next
        end
        next board if listed.include?(board['key'])
        pieces=board['pieces'].select { |piece| outside.call(piece) || (!all && !resent.call(piece)) }
        board.merge('pieces'=>pieces) unless pieces.empty?
      end
      fresh+kept
    end
    # Piezas de muebles que siguen en el modelo y hoy no están en la guía: no se sabe si cambiaron.
    def beyond_guide(work)
      # Por la ruta entera: las copias de un mueble repiten el id de sus piezas.
      roots=work['roots'].map { |id,*| "#{id}/" }
      ->(piece) { !"#{piece['id']}/".start_with?(*roots) && !entity(piece['id']).nil? }
    end
    # La misma obra: al menos un cuarto de lo mandado sigue con su id y el mismo nombre o medida, o la mitad de los muebles
    # sigue en el modelo con su nombre. Un id solo no alcanza: dos modelos hechos desde la misma plantilla los repiten.
    def same_work?(record,work)
      now=work['pieces'].group_by { |piece| leaf(piece['id']) };sent=record['boards'].flat_map { |board| board['pieces'] }.uniq { |piece| piece['id'] }
      alike=sent.count do |piece|
        size=[piece['base'],piece['height']].sort
        (now[leaf(piece['id'])] || []).any? { |other| other['name']==piece['name'] || (other['size'] && other['size'].sort.zip(size).all? { |a,b| (a-b).abs<=0.1 }) }
      end
      return true if alike.positive? && alike*4>=sent.length
      roots=record['header']['roots'];names=work['roots'].to_h { |id,name,_| [id,name] }
      found=roots.count { |id,name,_| (names[id] || entity_name(id))==name }
      found.positive? && found*2>=roots.length
    end
    # Otro archivo con estos mismos muebles («Guardar como», una copia): se dice, no se compara.
    def elsewhere(work)
      names=Dir.exist?(@folder) ? Dir.children(@folder).grep(NAME) : []
      headers=names.reject { |name| !path.empty? && name==File.basename(file) }.filter_map do |name|
        header(File.join(@folder,name))
      rescue Damaged,Newer,SystemCallError
        next
      end
      same=headers.select { |entry| (entry['roots'] & work['roots']).then { |both| both.any? && both.length*2>=entry['roots'].length } }.max_by { |entry| entry['savedAt'] }
      same ? status('other_file','file'=>same['file']) : status('none')
    end
    # El mueble o la pieza de esa ruta de persistent_id, esté o no en la guía. Solo lee.
    def entity(id)
      return nil unless @model.respond_to?(:entities)
      @levels ||= {}.compare_by_identity
      id.split('/').reduce(@model) do |owner,pid|
        level=@levels[owner] ||= (owner.equal?(@model) ? @model.entities : owner.definition.entities).select { |e| e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance) }.to_h { |e| [e.persistent_id.to_s,e] }
        level[pid] || (return nil)
      end
    end
    def entity_name(id)
      found=entity(id);return nil unless found
      name=found.name.to_s;name=found.definition.name.to_s if name.empty?
      Exporter.short_name(name.empty? ? "Sin nombre · #{leaf(id)}" : name)
    end

    def header(target)
      raise Damaged if File.symlink?(target) || !File.file?(target)
      parse_header(File.open(target,'rb') { |io| io.gets("\n",MAX_HEADER) })
    end
    def parse(bytes);JSON.parse(bytes.to_s.dup.force_encoding(Encoding::UTF_8));rescue JSON::ParserError,EncodingError;raise Damaged;end
    def time(text);text.is_a?(String) ? Time.iso8601(text) : raise(Damaged);rescue ArgumentError;raise Damaged;end
    def parse_header(line)
      data=parse(line);raise Damaged unless data.is_a?(Hash) && data['schema'].is_a?(Integer)
      raise Newer if data['schema']>SCHEMA
      time(data['savedAt'])
      raise Damaged unless data['schema']==SCHEMA && %w[path file].all? { |key| data[key].is_a?(String) } && data['roots'].is_a?(Array) &&
        data['roots'].all? { |root| root.is_a?(Array) && root.length==3 && root[0].is_a?(String) && !root[0].empty? && root[1].is_a?(String) && root[2].is_a?(Integer) }
      data
    end
    def load(target)
      return nil unless File.exist?(target) || File.symlink?(target)
      head=header(target);raise Damaged if File.size(target)>MAX_BYTES || head['path']!=path
      boards=parse(File.open(target,'rb') { |io| io.gets("\n",MAX_HEADER);io.read });raise Damaged unless boards.is_a?(Array) && boards.all? { |board| board?(board) }
      limit=Time.now-MAX_DAYS*86_400
      boards=boards.select { |board| time(board['savedAt'])>limit }
      boards.empty? ? nil : {'header'=>head,'boards'=>boards}
    end
    def board?(board)
      board.is_a?(Hash) && %w[key name sku].all? { |key| board[key].is_a?(String) } && board['thicknessMm'].is_a?(Numeric) && [nil,true,false].include?(board['grain']) &&
        time(board['savedAt']) && board['edgeNames'].is_a?(Hash) && board['edgeNames'].values.all?(String) && board['pieces'].is_a?(Array) && board['pieces'].all? do |piece|
          piece.is_a?(Hash) && %w[id code name].all? { |key| piece[key].is_a?(String) } && !piece['id'].empty? && %w[base height].all? { |key| piece[key].is_a?(Numeric) } &&
            piece['edges'].is_a?(Array) && piece['edges'].length==4 && piece['edges'].all? { |id| id.nil? || id.is_a?(String) } && (!piece.key?('at') || time(piece['at']))
        end
    end
    def write(boards,work)
      saved=record(boards,work);head="#{JSON.generate(saved['header'])}\n";bytes="#{head}#{JSON.generate(boards)}\n"
      raise ExportError,'El pedido es demasiado grande para recordarlo.' if bytes.bytesize>MAX_BYTES || head.bytesize>MAX_HEADER
      LocalFiles.write_atomic(bytes,file,'.json');saved
    end
    # Dos SketchUp a la vez: cada uno espera su turno, hasta un segundo.
    def transaction
      raise ExportError,'La carpeta de pedidos no puede ser un enlace.' if File.symlink?(@folder)
      FileUtils.mkdir_p(@folder)
      File.open(File.join(@folder,'pedidos.lock'),File::RDWR|File::CREAT,0o600) do |lock|
        20.times { |i| break if lock.flock(File::LOCK_EX|File::LOCK_NB);raise ExportError,'Otra ventana está guardando un pedido.' if i==19;sleep(0.05) }
        yield
      ensure
        lock.flock(File::LOCK_UN) if lock
      end
    end
    # Quedan los pedidos del último año, hasta MAX_FILES obras. Lo que no se puede borrar, queda.
    def prune
      limit=Time.now-MAX_DAYS*86_400
      {NAME=>MAX_FILES,ASIDE=>MAX_ASIDE}.each do |pattern,max|
        files=Dir.children(@folder).grep(pattern).map { |name| target=File.join(@folder,name);[File.lstat(target).mtime,target] }.sort_by { |mtime,target| [mtime,target] }.reverse
        files.each_with_index { |(mtime,target),index| File.delete(target) if target!=file && (index>=max || mtime<limit) }
      end
    rescue SystemCallError => error
      warn("Planos Santo: no se pudieron podar los pedidos viejos (#{error.class})")
    end
  end

  module OclGateway
    def self.open(tab)
      raise ExportError,'Herramienta OpenCutList no permitida.' unless %w[cutlist materials].include?(tab)
      namespace=Object.const_defined?(:Ladb,false) && ::Ladb.const_defined?(:OpenCutList,false) ? ::Ladb.const_get(:OpenCutList,false) : nil
      compatible=namespace && namespace.const_defined?(:EXTENSION_VERSION,false) && namespace.const_defined?(:EXTENSION_BUILD,false) && namespace.const_get(:EXTENSION_VERSION,false)=='7.1.0' && namespace.const_get(:EXTENSION_BUILD,false)=='202511301621'
      raise ExportError,'Abrí OpenCutList original. Este acceso se revisó para 7.1.0/build 202511301621; no se fuerza otra versión.' unless compatible && namespace.const_defined?(:PLUGIN,false)
      plugin=namespace.const_get(:PLUGIN,false)
      raise ExportError,'La interfaz de OpenCutList no está disponible.' unless plugin.respond_to?(:show_tabs_dialog)
      # Reviewed entry point at pinned upstream plugin.rb:1101. Only opens the
      # ORIGINAL dialog; its own user controls execute optimization/costs.
      plugin.show_tabs_dialog(tab)
      {'opened'=>true,'engine'=>'OpenCutList original','optimized'=>false}
    end
  end
end
