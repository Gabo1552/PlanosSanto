# frozen_string_literal: true
require_relative 'release'
require 'sketchup.rb'
require 'base64'
require 'tempfile'
require 'securerandom'
require_relative 'exporter'
require_relative 'session'
require_relative 'names'
require_relative 'p1_diagnostics'
require_relative 'ocl_reader'
require_relative 'workshop'
require_relative 'order_references'
require_relative 'cutlist'
require_relative 'obra_package'
require_relative 'material_library'
require_relative 'native_paint'
require_relative 'smart_paint'
require_relative 'smart_paint_tool'
require_relative 'material_sample_tool'
require_relative 'quick_toolbar'
require_relative 'skm_import'
require_relative 'piece_highlight_tool'
require_relative 'photo_material'
require_relative 'model_material_catalog'
require_relative 'paint_materials'
require_relative 'model_watch'
require_relative 'draw_component_tool'
require_relative 'piece_grain'
require_relative 'hardware_model'
require_relative 'hardware_brush_tool'
require_relative 'texture_images'
require_relative 'self_test'
require_relative 'recovery_store'

module PlanosSanto
  if defined?(Sketchup::AppObserver)
    class QuickContextObserver < Sketchup::AppObserver
      def initialize(controller); @controller=controller; end
      def onActivateModel(model); @controller.context_changed(model); end
      def onNewModel(model); @controller.context_changed(model,replaced:true); end
      def onOpenModel(model); @controller.context_changed(model,replaced:true); end
    end
  end

  class OfflineController
    QUICK_ACTIONS=%w[sheet edge remove_edge sample furniture order guides materials home].freeze

    def observe_context
      return if @context_observer || !defined?(QuickContextObserver) || !Sketchup.respond_to?(:add_observer)
      @context_observer=QuickContextObserver.new(self)
      Sketchup.add_observer(@context_observer)
    end

    def context_changed(model,replaced:false)
      (@recovery_openings ||= {}).delete(model.object_id) if replaced
      return unless @model
      if @model.equal?(model) && !replaced && !@context_invalid
        # Back on the analyzed model: observe it again and catch what changed meanwhile.
        if @model_watch.nil? && @session
          watch_model!
          check_analysis
        end
        return unless @smart_state && @smart_state['contextChanged']
        smart_event('active'=>false,'queuedCount'=>0,'contextChanged'=>false,'guideReturned'=>false,'contextRestored'=>true,'error'=>nil)
        return
      end
      @unsaved_orders=nil if replaced && @model.equal?(model) # 0.8.56: el mismo objeto con otro modelo adentro.
      @context_invalid=true if replaced && @model.equal?(model)
      unwatch_model!
      stop_smart_tool(refresh:false)
      @quick_intent=nil;@palette_intent=nil
      @model_material_catalog=nil;@photo_material=nil; @photo_preview_active=false
      # guideReturned (0.8.54): es otra vez el archivo de la guía de la ventana, con otro objeto (así vuelve en Windows).
      smart_event('active'=>false,'queuedCount'=>0,'contextChanged'=>true,'guideReturned'=>guide_model?(model),
                  'error'=>'Cambió el modelo activo. Actualizá desde el modelo antes de continuar.')
    end

    # 0.8.54: en Windows hay un solo modelo abierto; al abrir otro y volver, SketchUp entrega otro objeto para el mismo
    # archivo. Se reconoce por la ruta y por los ids de los muebles y de sus piezas, sin leer geometría ni escribir nada.
    def remember_guide_model!
      document=@session&.document
      return unless document
      pieces=document.fetch('furniture',[]).to_h do |root|
        ids=[];Exporter.each_node([root]) { |node| ids << node['id'] if node['mesh'] }
        [root['id'],ids]
      end
      @guide_model={'path'=>guide_path(@model),'pieces'=>pieces}
    end

    # «Guardar como» cambia la ruta sin avisar: se actualiza con cada pedido de la ventana.
    def refresh_guide_path!
      @guide_model['path']=guide_path(@model) if @guide_model && @model && !@context_invalid && Sketchup.active_model.equal?(@model)
    end

    def guide_path(model);SentOrders.path(model);end

    # Un mueble que falta no impide reconocerlo (la ventana avisa cuál). Uno con el mismo id y otras piezas, sí: es otro.
    def guide_model?(model)
      return false unless @guide_model && model && !@guide_model['path'].empty? && guide_path(model)==@guide_model['path']
      levels={}.compare_by_identity;found=lambda do |route|
        route.split('/').reduce(model) do |owner,id|
          entities=owner.equal?(model) ? model.entities : owner.definition.entities
          level=levels[entities] ||= entities.select { |e| e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance) }.to_h { |e| [e.persistent_id.to_s,e] }
          level[id] || (break nil)
        end
      end
      present=@guide_model['pieces'].select { |id,_| found.call(id) }
      !present.empty? && present.all? { |_,ids| ids.count { |id| found.call(id) }*2>=ids.length }
    rescue StandardError => error
      warn("Planos Santo: no se pudo reconocer el modelo de la guía: #{error.class}")
      false
    end

    # ARQ-03: one ModelWatch for the model of the open windows. Observers only
    # note the kind of change; the debounced flush runs here, outside callbacks.
    def watch_model!
      return @model_watch if @model_watch && @model_watch.model.equal?(@model) && @model_watch.attached?
      unwatch_model!
      return nil unless @model
      @model_watch=ModelWatch.new(@model,on_change:lambda { |kinds| model_watch_changed(kinds) },on_save:lambda { recovery_file_saved }).attach
    rescue StandardError => error
      warn("Planos Santo: no se pudo observar el modelo: #{error.class}")
      @model_watch=nil
    end

    def unwatch_model!
      watch=@model_watch;@model_watch=nil
      watch&.detach
    rescue StandardError => error
      warn("Planos Santo: no se pudo dejar de observar el modelo: #{error.class}")
    end

    # 0.8.69 «No perder trabajo» (recovery_store.rb). Solo escribe en la carpeta de datos: no toca el modelo, no espera a
    # la operación en curso y un fallo nunca frena la ventana ni el guardado.
    RECOVERY_ACTIONS=%w[recovery_keep recovery_drop recovery_find recovery_take recovery_decline].freeze
    def recovery_store(token=recovery_opening);RecoveryStore.new(directory:ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory,token:token);end
    # 0.9.1: cada vez que se abre un archivo es otra: cerrarlo sin guardar y volver a abrirlo pierde lo que estaba solo en el modelo.
    # En Windows el objeto del modelo puede ser el mismo.
    def recovery_opening;@model ? (@recovery_openings ||= {})[@model.object_id] ||= SecureRandom.hex(8) : RecoveryStore::TOKEN;end
    # Mientras el modelo activo es otro, lo editado sigue siendo del archivo de la guía.
    def recovery_path;!@context_invalid && @model && Sketchup.active_model.equal?(@model) ? guide_path(@model) : (@guide_model || {}).fetch('path','');end
    # Un modelo sin guardar no tiene ruta: cada uno lleva su clave, para que dos no se pisen.
    def recovery_key(path=recovery_path);path.empty? ? "sin-archivo:#{RecoveryStore::TOKEN}:#{@recovery_untitled ||= SecureRandom.hex(4)}" : path;end
    def recovery_name
      LocalFiles.utf8(@model.path.to_s).split(%r{[\\/]}).last.to_s
    rescue StandardError # Un modelo ya cerrado no contesta su ruta.
      (@recovery || {}).fetch(:name,'')
    end
    # Pintar o vincular un material deja la sesión sin analizar: sirven las medidas de la última lectura.
    # De un modelo que ya no es el activo no se lee nada.
    def recovery_scope
      live=@session.recovery_scope if @session && !@context_invalid && @model && Sketchup.active_model.equal?(@model)
      @recovery_scope=live || @recovery_scope
    end
    def recovery_keep(furniture,revision,work_code,slot='cambios')
      scope=recovery_scope
      raise ExportError,'Primero generá las guías.' unless @model && scope
      path=recovery_path;key=recovery_key(path);name=recovery_name
      at=recovery_store.keep(key:key,path:path,name:name,revision:revision,furniture:furniture,work_code:work_code,sizes:scope[:sizes],slot:slot,
                             base:scope[:revision]==revision ? scope[:stamp] : nil)
      {key:key,name:name,at:at,model:@model,token:recovery_opening}
    end
    def recovery_request(action,data)
      store=recovery_store
      case action
      when 'recovery_keep'
        @recovery=recovery_keep(data.fetch('furniture'),data.fetch('revision'),data['workCode'])
        {'at'=>@recovery[:at]}
      when 'recovery_drop'
        # Al pasar a otro modelo descartando, la copia que sobra es la del anterior.
        (@recovery ? recovery_store(@recovery[:token]) : store).drop(@recovery ? @recovery[:key] : recovery_key);@recovery=nil
        {'dropped'=>true}
      when 'recovery_find'
        active!
        scope=recovery_scope;path=recovery_path
        {'copy'=>scope && store.find(key:recovery_key(path),path:path,**scope)}
      when 'recovery_take' then store.take(data.fetch('from').to_s,data['kind'],recovery_key,recovery_path,recovery_name,(recovery_scope || {})[:roots]);{'taken'=>true}
      when 'recovery_decline' then {'declined'=>store.decline(data.fetch('from').to_s,data['kind'],recovery_key,(recovery_scope || {})[:roots])}
      end
    end
    # Después de «Guardar guía»: en el archivo ya no hace falta copia; solo en el modelo abierto, sí hasta que se guarde el SKP.
    def recovery_after_save(data,guide,before,saved)
      store=recovery_store;now=recovery_key
      if saved
        [before,now].uniq.each { |key| store.saved(key) };@recovery_guide=nil
      else
        mine=data.fetch('furniture');ids=mine.map { |f| f['id'] }
        kept=recovery_keep(mine+guide.fetch('furniture').reject { |f| ids.include?(f['id']) },guide.fetch('revision'),guide['workCode'],'guia')
        store.remove(now,'cambios');@recovery_guide=kept.merge(stamp:recovery_stamp)
      end
      @recovery=nil
    rescue StandardError => error
      warn("Planos Santo: guía guardada; no se pudo actualizar la copia de recuperación: #{error.class}")
    end
    # Cuándo se escribió el SKP: el autoguardado escribe en otro archivo.
    def recovery_stamp
      File.mtime(LocalFiles.utf8(@model.path.to_s)).to_f
    rescue SystemCallError
      nil
    end
    # Ctrl+S o «Guardar como» en SketchUp. El autoguardado también avisa: deja el modelo con cambios y el archivo como estaba.
    def recovery_file_saved
      return unless @model && !@context_invalid && Sketchup.active_model.equal?(@model)
      return if @model.respond_to?(:modified?) && @model.modified?
      now=recovery_key;store=recovery_store
      if @recovery_guide && @recovery_guide[:model].equal?(@model) && (now!=@recovery_guide[:key] || recovery_stamp!=@recovery_guide[:stamp])
        store.remove(@recovery_guide[:key],'guia');@recovery_guide=nil
      end
      return unless @recovery && @recovery[:model].equal?(@model) && now!=@recovery[:key]
      store.move(@recovery[:key],now,recovery_path,recovery_name);@recovery=@recovery.merge(key:now,name:recovery_name)
    end
    # Otro modelo en la ventana, o la ventana cerrada: lo pendiente queda en el disco y ya no sigue a este modelo.
    # `closing` no: descartar lo del modelo anterior llega después de leer el nuevo.
    def forget_recovery!(closing:false)
      @recovery_guide=nil;@recovery_untitled=nil;@recovery_scope=nil
      @recovery=closing ? nil : @recovery&.merge(model:nil)
    end
    def close_question
      return 'Hay cambios de la biblioteca sin guardar. ¿Cerrar igualmente?' if @workshop_dirty
      return 'Hay cambios de la guía sin guardar. ¿Cerrar igualmente?' unless @recovery
      "Hay cambios de la guía sin guardar en el modelo.\n\nEn esta computadora queda una copia de las #{Time.iso8601(@recovery[:at]).strftime('%H:%M:%S')}, que vuelve al abrir la ventana con este archivo. ¿Cerrar?"
    end

    # Transactions opened while serving a window request belong to Planos Santo.
    def without_model_watch(&block)
      @model_watch ? @model_watch.suppress(&block) : yield
    end

    def model_watch_changed(kinds)
      return unless @model && Sketchup.active_model.equal?(@model) && !@context_invalid
      # MATERIALES-12: native browser edits refresh both palettes (cheap reread).
      notify_material_library_changed('model_watch') if kinds.include?('materials')
      notify_material_library_changed('project_materials') if kinds.include?('model') && project_materials_changed_outside?
      check_analysis(undo:kinds.include?('undo')) if kinds.include?('model') || kinds.include?('materials')
      notify_hardware_changed if kinds.include?('model')
      notify_selection if kinds.include?('selection')
    end

    # 0.9.2: la ventana trabaja con lo seleccionado. Solo rutas: qué mueble es lo resuelve ella con el modelo analizado.
    # `inside`: hay un grupo abierto para editar; ahí, no tener nada seleccionado no quiere decir «todo el modelo».
    def notify_selection
      return unless @dialog && @ui_ready
      emit_to(@dialog,'planos-santo-selection',selection_now)
    rescue StandardError => error
      warn("Planos Santo: no se pudo avisar la selección: #{error.class}")
    end

    def selection_now;{'paths'=>quick_selection_paths,'inside'=>!((@model.respond_to?(:active_path) && @model.active_path) || []).empty?};end

    # 0.8.37: Deshacer o Rehacer en SketchUp cambia los herrajes dibujados sin pasar por Piezas: se avisa el estado nuevo.
    # 0.8.39: también lo elegido por pieza (roles), que Deshacer puede cambiar.
    # 0.8.65: y el tipo, el cierre y las alturas (setups).
    def hardware_seen!(status,roles=PlanosSanto::HardwareModel.roles(@model),setups=PlanosSanto::HardwareModel.setups(@model))
      @hardware_seen=[JSON.generate([status,roles,setups])]
      status
    end

    def notify_hardware_changed
      return unless @hardware_seen && @dialog
      status=PlanosSanto::HardwareModel.status(@model);roles=PlanosSanto::HardwareModel.roles(@model);setups=PlanosSanto::HardwareModel.setups(@model)
      return if @hardware_seen==[JSON.generate([status,roles,setups])]
      hardware_seen!(status,roles,setups)
      emit_to(@dialog,'planos-santo-hardware-changed',{'status'=>status,'roles'=>roles,'setups'=>setups})
    rescue StandardError => error
      warn("Planos Santo: no se pudo avisar el cambio de herrajes: #{error.class}")
    end

    def quick_block_reason(action)
      return 'Acceso de herramientas desconocido.' unless QUICK_ACTIONS.include?(action)
      return 'Esperá a que termine la operación actual.' if @busy
      return 'Terminá o cancelá la vista previa de importación antes de cambiar de sección.' if @skm_preview_active || @photo_preview_active
      return 'Abrí un modelo de SketchUp antes de usar las herramientas.' unless Sketchup.respond_to?(:active_model) && Sketchup.active_model
      return 'Guardá los cambios de la guía antes de cambiar de herramienta o sección.' if @dirty
      return 'Guardá los cambios de la biblioteca antes de cambiar de herramienta o sección.' if @workshop_dirty
      return 'Cambió el modelo activo. Actualizá desde el modelo antes de continuar.' if @session && (@context_invalid || !Sketchup.active_model.equal?(@model))
      nil
    end

    def quick_validation(action)
      return Object.const_defined?(:MF_GRAYED) ? Object.const_get(:MF_GRAYED) : 1 if quick_block_reason(action)
      state=smart_state
      active=state['active']==true && state['mode']==action
      active ? (Object.const_defined?(:MF_CHECKED) ? Object.const_get(:MF_CHECKED) : 8) : (Object.const_defined?(:MF_UNCHECKED) ? Object.const_get(:MF_UNCHECKED) : 0)
    rescue StandardError
      Object.const_defined?(:MF_GRAYED) ? Object.const_get(:MF_GRAYED) : 1
    end

    def quick_selection_paths
      model=Sketchup.active_model
      path=(model.respond_to?(:active_path) && model.active_path) || []
      prefix=path.map { |entity| entity.persistent_id.to_s }
      model.selection.select { |entity| entity.is_a?(Sketchup::Group) || entity.is_a?(Sketchup::ComponentInstance) }
           .map { |entity| (prefix+[entity.persistent_id.to_s]).join('/') }
    end

    # Pintura en vista: «Pintar», «Pintar canto» and «Quitar canto» from the
    # toolbar start the immediate brush with no window. The material is chosen
    # in the view (strip of swatches) or in SketchUp's Materials tray. Painting
    # needs no analysis and no saved guide; only open library/order edits block.
    PAINT_IN_VIEW=%w[sheet edge remove_edge].freeze
    def paint_block_reason(action,handling_request:false)
      return 'Acceso de herramientas desconocido.' unless PAINT_IN_VIEW.include?(action)
      return 'Esperá a que termine la operación actual.' if @busy && !handling_request
      return 'Terminá o cancelá la vista previa de importación antes de pintar.' if @skm_preview_active || @photo_preview_active
      return 'Abrí un modelo de SketchUp antes de pintar.' unless Sketchup.respond_to?(:active_model) && Sketchup.active_model
      return 'Guardá los cambios de la biblioteca antes de pintar.' if @workshop_dirty
      nil
    end

    def paint_validation(action)
      return Object.const_defined?(:MF_GRAYED) ? Object.const_get(:MF_GRAYED) : 1 if paint_block_reason(action)
      state=smart_state
      active=state['active']==true && state['mode']==action
      active ? (Object.const_defined?(:MF_CHECKED) ? Object.const_get(:MF_CHECKED) : 8) : (Object.const_defined?(:MF_UNCHECKED) ? Object.const_get(:MF_UNCHECKED) : 0)
    rescue StandardError
      Object.const_defined?(:MF_GRAYED) ? Object.const_get(:MF_GRAYED) : 1
    end

    # «Dibujar pieza» only adds geometry in its own Undo operation, so an
    # unsaved guide or analysis does not block it (as painting).
    def component_block_reason
      model=Sketchup.respond_to?(:active_model) ? Sketchup.active_model : nil
      return 'Abrí un modelo de SketchUp antes de dibujar una pieza.' unless model
      return 'Terminá o cancelá la vista previa de importación antes de dibujar.' if @skm_preview_active || @photo_preview_active
      path=model.respond_to?(:active_path) ? model.active_path.to_a : []
      return 'El grupo o componente abierto está bloqueado. Desbloquealo o salí de él para dibujar.' if path.any? { |entity| entity.respond_to?(:locked?) && entity.locked? }
      nil
    end

    # «Probar en este SketchUp» (0.8.52): la prueba usa sus propios servicios sobre el modelo, sin la ventana abierta.
    def self_test_block_reason
      return 'Cerrá la ventana de Planos Santo y volvé a elegir «Probar en este SketchUp».' if @dialog || @palette_dialog
      return 'Terminá o cancelá la vista previa de importación antes de probar.' if @skm_preview_active || @photo_preview_active
      return 'Esperá a que termine la operación actual.' if @busy
      nil
    end

    def self_test
      reason=self_test_block_reason
      stop_smart_tool(refresh:false) unless reason
      SelfTest.launch(blocked:reason)
    end

    def component_active?
      @draw_tool&.active? == true
    end

    def create_component
      reason=component_block_reason
      raise ExportError,reason if reason
      stop_smart_tool(refresh:false)
      model=Sketchup.active_model
      @draw_tool=DrawComponentTool.new(model)
      model.select_tool(@draw_tool)
      {'opened'=>true,'tool'=>'draw_component'}
    end

    def paint_in_view(action,handling_request:false)
      reason=paint_block_reason(action,handling_request:handling_request)
      raise ExportError,reason if reason
      if smart_state['active']==true && smart_state['mode']==action && @smart_tool.respond_to?(:immediate?) && @smart_tool.immediate?
        result=stop_smart_tool
        paint_status('Pintura terminada.')
        return result.merge('toggleOff'=>true)
      end
      stop_smart_tool(refresh:false)
      ensure_paint_context!
      options=paint_in_view_options(action)
      result=start_smart_tool(options,in_view:true)
      @quick_options=options
      result
    rescue StandardError => error
      message=error.is_a?(ExportError) ? error.message : "No se pudo activar la pintura (#{error.class})."
      paint_status(message)
      {'error'=>message}
    end

    # 0.8.63 · Botón «Herrajes» (barra de SketchUp y pantalla Herrajes): enciende la herramienta en la vista, o la apaga
    # si ya estaba. Como pintar: no abre ninguna ventana ni pide guías generadas o guardadas.
    def hardware_block_reason(handling_request:false)
      return 'Esperá a que termine la operación actual.' if @busy && !handling_request
      return 'Terminá o cancelá la vista previa de importación antes de poner herrajes.' if @skm_preview_active || @photo_preview_active
      return 'Abrí un modelo de SketchUp antes de poner herrajes.' unless Sketchup.respond_to?(:active_model) && Sketchup.active_model
      nil
    end
    def hardware_active?;smart_state['active']==true && @smart_tool.is_a?(HardwareBrushTool);end

    def hardware_in_view(handling_request:false)
      reason=hardware_block_reason(handling_request:handling_request)
      raise ExportError,reason if reason
      return stop_smart_tool.merge('toggleOff'=>true) if hardware_active?
      stop_smart_tool(refresh:false)
      ensure_paint_context!
      @smart_state={'active'=>false,'mode'=>'hardware','changed'=>false,'queuedCount'=>0,'message'=>''}
      generation=@tool_generation || 0
      @smart_tool=HardwareBrushTool.new(@model,options:(@hardware_options || {}).merge(@hardware_handles || {}),guard:lambda { (blocked=hardware_block_reason(handling_request:true)) ? raise(ExportError,blocked) : tool_guard!(generation,true) },
        on_event:lambda { |event| smart_event(event) if generation==(@tool_generation || 0) },remember:lambda { |options| hardware_options_seen!(options) },
        furniture_for:lambda { |piece_id| hardware_furniture(piece_id) },on_placed:lambda { notify_hardware_changed })
      @smart_in_view=true
      begin
        @model.select_tool(@smart_tool)
        @smart_state['active']=true
      rescue StandardError
        @smart_tool.stop
        @smart_tool=nil;@smart_in_view=false
        raise
      end
      {'toolState'=>smart_state}
    rescue StandardError => error
      raise if handling_request
      message=error.is_a?(ExportError) ? error.message : "No se pudo activar Herrajes (#{error.class})."
      paint_status(message)
      {'error'=>message}
    end

    # 0.9.3: el color del tirador es uno para toda la obra: si se cambia en la barra de la herramienta, la ventana se entera.
    def hardware_options_seen!(options)
      before=(@hardware_handles || {})['color'] || PlanosSanto::HardwarePlan::HANDLE_COLORS.first;@hardware_options=options
      return if options['color']==before
      @hardware_handles=(@hardware_handles || {}).merge('color'=>options['color'])
      emit_to(@dialog,'planos-santo-handle-color',{'color'=>options['color']}) if @dialog
    end

    # El mueble de esa pieza según lo generado o la guía guardada, con el lado y las alturas de bisagras que guarda.
    def hardware_furniture(piece_id)
      raw=@model.get_attribute(GuideStore::DICTIONARY,GuideStore::KEY);document=@session&.document
      unless @hardware_furniture && @hardware_furniture[0]==[raw,document.object_id]
        saved=begin
          GuideStore.new(@model).read['furniture']
        rescue ExportError
          [] # una guía dañada no frena los herrajes: se avisa al abrirla
        end
        rows=((document && document['furniture']) || []).map { |root| {'id'=>root['id'],'name'=>root['name'].to_s} }
        saved.each do |f|
          row=rows.find { |other| other['id']==f['id'] } || {'id'=>f['id']}.tap { |added| rows << added }
          row['hinges']=(f['hingeHoles'] || []).to_h { |hinge| [hinge['pieceId'],hinge] };row['withoutHandle']=f['withoutHandle'] || []
        end
        @hardware_furniture=[[raw,document.object_id],rows]
      end
      @hardware_furniture[1].select { |row| piece_id.start_with?("#{row['id']}/") }.max_by { |row| row['id'].length }
    end

    # The palette stays available from the menu; painting never opens it.
    def open_paint_palette
      ensure_palette_context!
      show_palette
      {'opened'=>true}
    rescue StandardError => error
      message=error.is_a?(ExportError) ? error.message : "No se pudo abrir la paleta (#{error.class})."
      paint_status(message)
      {'error'=>message}
    end

    def quick_action(action,destination:nil)
      reason=quick_block_reason(action)
      raise ExportError,reason if reason
      toggle=smart_state['active']==true && smart_state['mode']==action
      queued=smart_state['queuedCount'].to_i
      stopped=stop_smart_tool(refresh:!%w[sheet edge remove_edge sample].include?(action))
      @quick_sequence=(@quick_sequence || 0)+1
      intent={'sequence'=>@quick_sequence,'action'=>action,'toggleOff'=>toggle,
              'selectionPaths'=>quick_selection_paths,
              'message'=>toggle ? 'Herramienta detenida; no se aplicaron las caras pendientes.' : queued>0 ? 'Se canceló la selección pendiente al cambiar de herramienta.' : %w[sheet edge remove_edge].include?(action) ? 'Elegí un material de la paleta para pintar.' : action=='sample' ? 'Cuentagotas de solo lectura. Hacé clic en una cara para tomar su material.' : action=='order' ? 'Revisá materiales, medidas y cantos antes de exportar los TXT de la maderera.' : ''}
      intent['destination']=destination if destination
      intent.merge!(stopped.slice('scan','scanRequired','refreshWarning','stale'))
      if %w[sheet edge remove_edge sample].include?(action)
        ensure_palette_context!
        @palette_intent=intent
        unless toggle
          if action=='sample'
            dispatch('smart_sample_start',{'side'=>'front'})
          else
            remembered=smart_settings
            begin
              # Toolbar resume never installs: only an explicit palette choice does.
              quick_paint_start(remembered.reject { |key,_| ['scope',*(action=='remove_edge' ? ['catalogId'] : [])].include?(key) }.merge('mode'=>action),install:false) if action=='remove_edge' || remembered['catalogId']
            rescue ExportError => error
              intent['message']=error.message
            end
          end
        end
        intent['message']='Herramienta lista. Hacé clic en una superficie del modelo; Escape cancela.' if !toggle && queued.zero? && smart_state['active']==true && action!='sample'
        show_palette
        emit_to(@palette_dialog,'planos-santo-quick-action',intent) if @palette_ready
        return intent
      end
      @quick_intent=intent
      show
      if @ui_ready && @dialog
        payload=JSON.generate(JSON.generate(intent))
        @dialog.execute_script("window.dispatchEvent(new CustomEvent('planos-santo-quick-action',{detail:JSON.parse(#{payload})}))")
      end
      intent
    rescue StandardError => error
      message=error.is_a?(ExportError) ? error.message : "No se pudo abrir la herramienta (#{error.class}). Actualizá desde el modelo."
      UI.messagebox(message)
      {'error'=>message}
    end

    def open_main
      if @dialog && @ui_ready && !@dirty && !@workshop_dirty && !@busy
        quick_action('home')
      else
        show
      end
    end

    def show
      observe_context
      if @dialog && @dialog.visible?
        @dialog.bring_to_front
        return
      end
      @ui_ready=false
      # ARQ-06: no forced size. SketchUp remembers the user's size and position
      # (preferences_key); the first open is fitted to 80 % of the screen by the UI.
      @dialog = UI::HtmlDialog.new(dialog_title: 'Planos Santo', preferences_key: 'PlanosSantoOffline',
                                   scrollable: true, resizable: true, width: MAIN_INITIAL_SIZE[0], height: MAIN_INITIAL_SIZE[1],
                                   min_width: MAIN_FOLDED_SIZE[0], min_height: MAIN_FOLDED_SIZE[1], style: UI::HtmlDialog::STYLE_DIALOG)
      @dialog.set_file(File.join(__dir__, 'ui', 'index.html'))
      @dialog.add_action_callback('request') do |_context, raw|
        source=@dialog
        UI.start_timer(0, false) { handle(raw,source:source) }
      end
      guard_close(@dialog)
      @dialog.set_on_closed do
        @dialog=nil;@ui_ready=false;@quick_intent=nil
        @dirty=false;@workshop_dirty=false
        forget_recovery!(closing:true)
        unless @palette_dialog
          @skm_import=nil;@skm_preview_active=false;@model_material_catalog=nil;@photo_material=nil;@photo_preview_active=false
          # 0.8.17 (cortes): the brush of the toolbar does not depend on this window.
          unless in_view_brush?
            stop_smart_tool(refresh:false);@session=nil
            unwatch_model!
          end
        end
        forget_analysis! # the analysis state belongs to the editor window
      end
      @folded_size=nil;@compact_size=nil
      @dialog.show
    end

    # 0.8.54: SketchUp 2026.2 guarda el primer «no» y ya no vuelve a preguntar (nota de HtmlDialog#set_can_close): la
    # ventana quedaría sin poder cerrarse. Desde esa versión, después de un «no» el bloque se registra de nuevo.
    def guard_close(dialog)
      dialog.set_can_close do
        close=(!@dirty && !@workshop_dirty) || UI.messagebox(close_question,MB_YESNO) == IDYES
        UI.start_timer(0,false) { guard_close(dialog) if dialog.equal?(@dialog) } if !close && remembers_no?
        close
      end
    end
    def remembers_no?;(Sketchup.version.to_s.split('.').first(2).map(&:to_i)<=>[26,2])>=0;end

    MAIN_INITIAL_SIZE=[1100,680].freeze # fits 1366x768 before the first fit
    MAIN_FOLDED_SIZE=[420,120].freeze
    MAIN_COMPACT_SIZE=[440,760].freeze
    PALETTE_SIZE=[680,320].freeze
    WINDOW_LAYOUT_KEY='window_layout_v1'

    # Screen = [width,height,left,top] of the monitor holding the window
    # (availLeft/availTop place it on a secondary monitor).
    def window_screen(data)
      width=data['screenWidth'];height=data['screenHeight']
      valid=[width,height].all? { |value| value.is_a?(Integer) && value.between?(320,16_384) }
      raise ExportError,'Pantalla inválida para ajustar la ventana.' unless valid
      left,top=%w[screenLeft screenTop].map { |key| data[key].is_a?(Integer) && data[key].abs<=65_536 ? data[key] : 0 }
      [width,height,left,top]
    end

    # Size reported by the UI (outerWidth/outerHeight): HtmlDialog#get_size may
    # be missing, so it is the fallback to restore the operator's size.
    def reported_window_size(data)
      size=[data['windowWidth'],data['windowHeight']]
      size.all? { |value| value.is_a?(Integer) && value.between?(100,16_384) } ? size : nil
    end

    def current_window_size(window,data)
      (window.respond_to?(:get_size) && window.get_size) || reported_window_size(data)
    end

    def fit_window(window,screen)
      return unless window
      size=screen ? screen[0,2].map { |value| (value*0.8).round } : MAIN_INITIAL_SIZE
      window.set_size(*size) if window.respond_to?(:set_size)
      return unless screen && window.respond_to?(:set_position)
      window.set_position(*[0,1].map { |i| screen[i+2]+((screen[i]-size[i])/2.0).round })
    end

    def window_fitted?
      Sketchup.respond_to?(:read_default) && Sketchup.read_default('PlanosSanto',WINDOW_LAYOUT_KEY,'')=='fitted'
    end

    def remember_window_fitted(value)
      Sketchup.write_default('PlanosSanto',WINDOW_LAYOUT_KEY,value) if Sketchup.respond_to?(:write_default)
    end

    # 0.9.3: «Tamaño de letra». Se guarda acá para las dos ventanas y las barras que se dibujan sobre el modelo.
    def text_zoom(percent)
      SmartPaintTool.text_percent=percent
      [@dialog,@palette_dialog].each { |window| emit_to(window,'planos-santo-text-zoom',{'percent'=>percent}) if window && !window.equal?(@request_dialog) }
      view=@smart_tool && @model.respond_to?(:active_view) && @model.active_view
      view.invalidate if view.respond_to?(:invalidate)
      {'percent'=>percent}
    end
    # Los tamaños de ventana que pone Planos Santo crecen con la letra, sin pasarse de la pantalla conocida.
    def letter_size(size)
      size.each_with_index.map { |side,i| [(side*SmartPaintTool.text_zoom).round,@screen ? [@screen[i]*9/10,side].max : nil].compact.min }
    end

    # First open only: later opens keep what SketchUp remembered for the user.
    def window_fit(data)
      @screen=window_screen(data)
      return {'fitted'=>false} unless @request_dialog && @request_dialog.equal?(@dialog)
      # Closed while folded: SketchUp remembers the strip, so refit on reopen.
      size=reported_window_size(data)
      reopened_folded=size && size[1]<=letter_size(MAIN_FOLDED_SIZE)[1]+60
      return {'fitted'=>false} if window_fitted? && !reopened_folded
      fit_window(@dialog,@screen)
      remember_window_fitted('fitted')
      {'fitted'=>true}
    end

    # «Plegar» leaves a small strip and gives the keyboard back to the model.
    def window_fold(folded,data={})
      raise ExportError,'Estado de plegado inválido.' unless [true,false].include?(folded)
      window=@dialog
      return {'folded'=>false} unless window
      if folded
        @folded_size ||= current_window_size(window,data)
        window.set_size(*letter_size(MAIN_FOLDED_SIZE)) if window.respond_to?(:set_size)
        Sketchup.focus if Sketchup.respond_to?(:focus)
      else
        size=@folded_size;@folded_size=nil
        size ? window.set_size(*size) : fit_window(window,@screen)
      end
      {'folded'=>folded}
    end

    # Menu «Restablecer ventanas»: forget remembered layout and refit open windows.
    def reset_windows
      remember_window_fitted('')
      @folded_size=nil;@compact_size=nil
      if @dialog
        fit_window(@dialog,@screen)
        remember_window_fitted('fitted') if @screen
        emit_to(@dialog,'planos-santo-window-reset',{'screen'=>!@screen.nil?})
      end
      @palette_dialog.set_size(*letter_size(PALETTE_SIZE)) if @palette_dialog && @palette_dialog.respond_to?(:set_size)
      true
    rescue StandardError => error
      warn("Planos Santo: no se pudieron restablecer las ventanas: #{error.class}")
      false
    end

    # This window is independent of the guide editor; opening it never scans or
    # replaces an already generated guide, and never constructs the large dialog.
    def ensure_palette_context!
      observe_context
      if @session
        active!
      else
        @model=Sketchup.active_model
        raise ExportError,'Abrí un modelo antes de pintar.' unless @model
        @context_invalid=false
        @session=NativeSession.new(@model)
      end
      watch_model!
      clean_for_paint!
    end

    # ARQ-07: Materiales and Maderera open without scanning. The editor gets a
    # model context like the palette does; an existing session is never replaced.
    def ensure_editor_context!
      observe_context
      if @session
        # The palette may have closed alone and detached the watch (QA integración).
        watch_model! if !@context_invalid && Sketchup.active_model.equal?(@model)
        return
      end
      model=Sketchup.active_model
      return unless model
      @model=model;@context_invalid=false
      @session=NativeSession.new(@model)
      watch_model!
    end

    def show_palette
      if @palette_dialog && @palette_dialog.visible?
        @palette_dialog.bring_to_front
        return
      end
      @palette_ready=false
      window=UI::HtmlDialog.new(dialog_title:'Planos Santo · Pintar',preferences_key:'PlanosSantoImmediatePaint087',
        scrollable:true,resizable:true,width:680,height:320,min_width:360,min_height:260,style:UI::HtmlDialog::STYLE_DIALOG)
      @palette_dialog=window
      window.set_file(File.join(__dir__,'ui','palette.html'))
      window.add_action_callback('request') { |_context,raw| UI.start_timer(0,false) { handle(raw,source:window) } }
      window.set_can_close { true }
      window.set_on_closed do
        next unless @palette_dialog.equal?(window)
        @palette_dialog=nil;@palette_ready=false;@palette_intent=nil
        @model_material_catalog=nil;@photo_material=nil;@photo_preview_active=false
        stop_smart_tool(refresh:false) unless in_view_brush?
        unwatch_model! unless @dialog || in_view_brush?
      end
      window.show
    end

    def emit_to(window,event,data)
      window&.execute_script("window.dispatchEvent(new CustomEvent('#{event}',{detail:JSON.parse(#{JSON.generate(JSON.generate(data))})}))")
    end

    def paint_materials
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      PaintMaterials.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory)
    end

    def paint_palette_state
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      {'paintStates'=>paint_materials.states,'visuals'=>MaterialLibrary.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory).status}
    end

    # A quick gesture never reuses permission for shared instances, nor a native
    # UUID stored in another model. Choosing a catalog material is the explicit
    # intent to paint: PaintMaterials#prepare installs its verified visual in this
    # model when missing (0.8.8), then the current bound material is used.
    # Builds and validates immediate options; resolves the material (installing
    # only when install:true). Returns [options, prepared or nil].
    def smart_quick_options(data,install:true,allow_empty:false)
      # Hito 2 (PINTURA-02) · simplificación punto 26: choosing «Todas las
      # iguales» (scope all) in this same request is the authorization; there is
      # no separate checkbox, one Ctrl+Z undoes it, and it is never remembered.
      scope=data['scope'] || 'unique'
      raise ExportError,'Alcance de pintado inválido.' unless %w[unique all].include?(scope)
      raise ExportError,'Configuración de pintado inválida.' if data.key?('allowShared') && ![true,false].include?(data['allowShared'])
      raise ExportError,'Para pintar todas las copias, elegí «Todas las iguales» en la paleta.' if scope=='all' && data['allowShared']==false
      mode=data.fetch('mode','sheet')
      raise ExportError,'Modo rápido inválido.' unless %w[sheet edge remove_edge].include?(mode)
      # Hito 2 (PINTURA-01): 1, 2 opposite or 4 edges per click, exact Integer;
      # absent -> remembered -> 1. Sheet always paints the two broad faces.
      if data.key?('edgeCount')
        raise ExportError,'Elegí 1, 2 opuestos o 4 cantos.' unless data['edgeCount'].is_a?(Integer) && [1,2,4].include?(data['edgeCount'])
        count=data['edgeCount']
      else
        count=smart_settings['edgeCount'] || 1
      end
      count=1 if mode=='sheet'
      # Daily painting is one safe occurrence, both physical sides of the board,
      # no deferred batch and no inherited face/XY/shared settings from old UI.
      # The service infers the local cutting axes from each clicked piece.
      options={'mode'=>mode,'side'=>'both','scope'=>scope,'axes'=>[0,1],
        'paintScope'=>mode=='sheet' ? 'piece' : 'face','edgeCount'=>count,'batch'=>false,
        'immediate'=>true,'immediatePiece'=>mode=='sheet','confirmed'=>true,'allowShared'=>scope=='all'}
      if mode=='remove_edge' && data['catalogId'].to_s.empty? && !data['materialUuid'].to_s.empty?
        raise ExportError,'Elegí la placa de restauración completa o usá la detección de la pieza.'
      end
      # 0.9.3: «Sin material» despinta (o saca el canto) solo con la marca `unpaint`; un material que falta sigue siendo un error.
      raise ExportError,'Configuración de pintado inválida.' if data.key?('unpaint') && ![true,false].include?(data['unpaint'])
      options['unpaint']=true if data['unpaint']==true
      raise ExportError,'Para despintar elegí «Sin material», sin otro material.' if data['unpaint']==true && [data['catalogId'],data['materialUuid']].any? { |value| !value.to_s.empty? }
      # Validate tool options BEFORE any install, so a refused start never leaves
      # an installed material behind (0.8.8 review).
      options=validate_smart_options(options)
      prepared=nil
      # Pintura en vista (allow_empty): the brush starts without material and the
      # operator chooses it in the view or in SketchUp's Materials tray.
      if (mode!='remove_edge' || !data['catalogId'].to_s.empty?) && options['unpaint']!=true && !(allow_empty && data['catalogId'].to_s.empty?)
        raise ExportError,'Elegí un material de la paleta.' if data['catalogId'].to_s.empty?
        service=paint_materials
        unless install
          state=service.state(data['catalogId'])
          raise ExportError,'Elegí un material de la paleta.' unless state
          raise ExportError,state['message'] unless state['state']=='ready'
        end
        prepared=service.prepare(data['catalogId'],mode=='remove_edge' ? 'sheet' : mode)
        options.merge!('catalogId'=>prepared['catalogId'],'materialUuid'=>prepared['materialUuid'])
      end
      [options,prepared]
    end

    def start_smart_tool(options,in_view:false)
      stop_smart_tool(refresh:false)
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      service=SmartPaint.new(@model,catalog:CatalogStore.new(directory:directory))
      @smart_state={'active'=>false,'mode'=>options['mode'],'changed'=>false,'queuedCount'=>0,'message'=>''}
      generation=@tool_generation || 0
      # Hito 7 (PINTURA-04/07): recientes y cuentagotas de la vista eligen sin instalar.
      advanced={select_material:lambda { |catalog_id,mode| tool_guard!(generation,in_view);smart_select_material(catalog_id,mode) },
        recents:lambda { |mode| generation==(@tool_generation || 0) ? smart_recent_materials(mode) : [] },
        fichas:lambda { generation==(@tool_generation || 0) ? smart_fichas : {} },
        eyedropper_key:smart_settings['eyedropperKey'] || 'alt'}
      if in_view
        # Pintura en vista: the strip lists the library and the Materials tray chooses too.
        advanced.merge!(swatches:lambda { |mode| generation==(@tool_generation || 0) ? smart_swatches(mode) : [] },
          pick_material:lambda { |catalog_id,mode| tool_guard!(generation,true,install:true);smart_pick_material(catalog_id,mode) },
          native_material:lambda { |material| tool_guard!(generation,true);smart_native_material(material) })
      end
      @smart_tool=SmartPaintTool.new(@model,service:service,options:options,
        guard:lambda { tool_guard!(generation,in_view) },on_event:lambda { |event| smart_event(event) if generation==(@tool_generation || 0) },
        remember:lambda { |changed| remember_smart_settings(changed) if generation==(@tool_generation || 0) },
        switch_mode:lambda { |mode| tool_guard!(generation,in_view);smart_switch_mode(mode) },timing:smart_timing,**advanced)
      @smart_in_view=in_view
      begin
        @model.select_tool(@smart_tool)
        @smart_state['active']=true
      rescue StandardError
        @smart_tool.stop
        @smart_tool=nil
        raise
      end
      remember_smart_settings(options) unless options['catalogId'].to_s.empty? && options['mode']!='remove_edge'
      {'toolState'=>smart_state}
    end

    def quick_paint_start(data,install:true)
      active!;clean_for_paint!
      stop_smart_tool(refresh:false) if hardware_active? # otra herramienta: el pincel arranca de cero
      options,prepared=smart_quick_options(data,install:install)
      result=if smart_state['active']==true && @smart_tool.respond_to?(:immediate?) && @smart_tool.immediate?
        # Validate the new material BEFORE changing the active Tool. Normal
        # material changes neither deselect the Tool nor require reactivation.
        # A different material or mode drops the «Todas las iguales» consent.
        current=(@smart_tool.respond_to?(:status) && @smart_tool.status['options']) || @quick_options || {}
        options.merge!('scope'=>'unique','allowShared'=>false) if current['mode']!=options['mode'] || current['catalogId']!=options['catalogId']
        @smart_tool.update_options(options)
        remember_smart_settings(options)
        {'toolState'=>smart_state}
      else
        dispatch('smart_tool_start',{'options'=>options})
      end
      @quick_options=options
      return result unless prepared
      result=result.merge('prepared'=>prepared.slice('catalogId','materialUuid','installed','message'))
      prepared['installed'] ? result.merge(paint_palette_state) : result
    end

    # F-ARQ-A: every reply is measured; above the cap it becomes a clear error,
    # and large ones travel in parts (one execute_script each) so CEF never
    # receives a single huge script. bridge.ts rebuilds and validates them.
    REPLY_CHUNK_BYTES=1024*1024
    REPLY_MAX_BYTES=48*1024*1024
    REPLY_WARN_BYTES=8*1024*1024
    REPLY_STATS_LIMIT=20
    def reply_chunk_bytes;REPLY_CHUNK_BYTES;end
    def reply_max_bytes;REPLY_MAX_BYTES;end

    def reply(id, result: nil, error: nil)
      payload = JSON.generate({ 'version' => 1, 'id' => id, 'result' => result, 'error' => error })
      bytes=payload.bytesize
      capped=bytes>reply_max_bytes
      if capped
        payload=JSON.generate({ 'version' => 1, 'id' => id, 'result' => nil,
          'error' => "La respuesta de SketchUp supera el tope de #{reply_mib(reply_max_bytes)} MB (#{reply_mib(bytes)} MB). Generá menos muebles a la vez o revisá herrajes con mucha geometría." })
      end
      parts=deliver_reply(@request_dialog || @dialog,id,payload)
      record_reply(bytes,parts,capped)
    end

    def deliver_reply(target,id,payload)
      return 0 unless target
      if payload.bytesize<=reply_chunk_bytes
        target.execute_script("window.PlanosSantoBridge.receive(JSON.parse(#{JSON.generate(payload)}))")
        return 1
      end
      parts=reply_parts(payload)
      parts.each_with_index do |data,index|
        chunk=JSON.generate({ 'version' => 1, 'id' => id, 'index' => index, 'total' => parts.length, 'data' => data })
        target.execute_script("window.PlanosSantoBridge.receiveChunk(JSON.parse(#{JSON.generate(chunk)}))")
      end
      parts.length
    end

    # Byte slices that never cut a UTF-8 character.
    def reply_parts(payload)
      limit=[reply_chunk_bytes,16].max;parts=[];offset=0
      while offset<payload.bytesize
        size=[limit,payload.bytesize-offset].min
        size-=1 until payload.byteslice(offset,size).valid_encoding?
        parts << payload.byteslice(offset,size);offset+=size
      end
      parts
    end

    def reply_mib(bytes);(bytes/1024.0/1024).round(1);end

    def record_reply(bytes,parts,capped)
      started=@request_started
      ms=started ? ((Process.clock_gettime(Process::CLOCK_MONOTONIC)-started)*1000).round : nil
      (@reply_stats ||= []) << {'action'=>@request_action,'bytes'=>bytes,'ms'=>ms,'parts'=>parts,'capped'=>capped}
      @reply_stats.shift while @reply_stats.length>REPLY_STATS_LIMIT
      warn("Planos Santo: respuesta #{@request_action} de #{reply_mib(bytes)} MB en #{ms} ms (#{parts} partes).") if bytes>REPLY_WARN_BYTES
    rescue StandardError => error
      warn("Planos Santo: no se pudo medir la respuesta: #{error.class}")
    end

    # F-ARQ-A: the scan tree only needs to know which nodes are pieces. Meshes
    # travel with generate, for the chosen furniture only; the session keeps them.
    DEFERRED_MESH={'vertices'=>[].freeze,'triangles'=>[].freeze,'deferred'=>true}.freeze
    def light_scan(result)
      tree=result['tree']
      result.merge('tree'=>tree.merge('roots'=>light_nodes(tree['roots'])))
    end

    def light_nodes(nodes)
      nodes.map do |node|
        copy=node.merge('children'=>light_nodes(node.fetch('children',[]) || []))
        copy['mesh']=DEFERRED_MESH if node['mesh']
        copy
      end
    end

    # Only the human choice is unbounded. JS resumes its working deadline on return,
    # including cancellation/errors. Keep the progress separate from final replies.
    def with_user_dialog
      dialog_progress('waiting_user')
      begin
        yield
      ensure
        dialog_progress('working')
      end
    end

    def dialog_progress(phase)
      target=@request_dialog || @dialog
      return unless @request_id && target
      payload = JSON.generate({ 'version' => 1, 'id' => @request_id, 'phase' => phase })
      target.execute_script("window.PlanosSantoBridge.receive(JSON.parse(#{JSON.generate(payload)}))")
    end

    def handle(raw,source:nil)
      previous_dialog=@request_dialog
      @request_dialog=source || @dialog
      id = nil
      raise ExportError, 'Solicitud demasiado grande.' unless raw.is_a?(String) && raw.bytesize <= 45 * 1024 * 1024
      @request_started=Process.clock_gettime(Process::CLOCK_MONOTONIC);@request_action=nil
      msg = JSON.parse(raw); id = msg['id']
      @request_action=msg['action'].to_s[0,40] if msg.is_a?(Hash)
      raise ExportError, 'Protocolo de extensión incompatible.' unless msg['version'] == 1 && id.is_a?(String) && id.length <= 100 && msg['action'].is_a?(String)
      data = msg['data'] || {}
      refresh_guide_path!
      if msg['action'] == 'dirty' || msg['action'] == 'workshop_dirty'
        if msg['action']=='dirty';@dirty=data['value']==true;else;@workshop_dirty=data['value']==true;end
        reply(id, result: true)
        return
      end
      # 0.9.3: el tamaño de letra vale aunque haya otra operación en curso; no toca el modelo.
      if msg['action']=='text_zoom'
        reply(id,result:text_zoom(data['percent']))
        return
      end
      if RECOVERY_ACTIONS.include?(msg['action'])
        reply(id,result:recovery_request(msg['action'],data))
        return
      end
      # RB-03: UI.start_timer can re-enter handle while a native panel (savepanel…) is open. A repeat of
      # the request in progress (same id) gets no answer: the real result arrives when the panel closes,
      # and bridge.ts keeps the first reply it receives for each id.
      return if @busy && @request_id == id
      raise ExportError, 'Esperá a que termine la operación actual.' if @busy
      @busy = true
      @request_id = id
      begin
        result = without_model_watch { dispatch(msg['action'], data) }
        reply(id, result: result)
        if msg['action']=='save' && result['closeAfterSave']==true && @dialog
          dialog=@dialog; session=@session
          UI.start_timer(0.15,false) { dialog.close if @dialog.equal?(dialog) && @session.equal?(session) && !@dirty && !@workshop_dirty }
        end
      ensure
        @request_id = nil
        @busy = false
      end
    rescue StandardError => e
      warn("Planos Santo #{Release::VERSION}: #{e.class}: #{e.message}")
      reply(id, error: case e
                       when ExportError then e.message
                       when SystemCallError then "No se pudo completar la operación: #{LocalFiles.reason(e)}"
                       else "No se pudo completar la operación (#{e.class}). Revisá el diagnóstico o la consola Ruby."
                       end)
    ensure
      @request_dialog=previous_dialog
    end

    def active!
      raise ExportError, 'Cambió el modelo activo. Actualizá desde el modelo.' unless @session && !@context_invalid && Sketchup.active_model.equal?(@model)
    end

    # 0.8.46 (FUN-10): Piezas, Herrajes y los cantos de Muebles piden `cutlist` en cada visita, y cada lectura recorre
    # todo el modelo (la comprobación del análisis, los materiales de OpenCutList y la veta). La última lectura se
    # reusa solo si nada pudo cambiarla:
    # - el mismo observador del modelo sin transacciones, cambios de materiales ni de etiquetas desde entonces
    #   (ModelWatch#cache_token; los cambios hechos por la ventana también cuentan);
    # - ningún pedido de la ventana fuera de CUTLIST_CACHE_KEEP (los que solo leen);
    # - la misma sesión y el mismo documento generado, la misma guía de la ventana, la misma guía y borrador
    #   guardados en el modelo, la misma cantidad de entidades, definiciones y materiales;
    # - los mismos archivos de la biblioteca (tamaño y fecha de cada .json de la carpeta de datos).
    # Sin observador (ventana cerrada, otro modelo) no hay caché. «Actualizar desde el modelo» manda `fresh` y relee.
    CUTLIST_CACHE_SIZE=4
    CUTLIST_CACHE_KEEP=%w[cutlist selection catalog_load material_extras hardware_status material_textures cutlist_csv open_export
      piece_highlight piece_highlight_restore ui_loading ui_ready quick_action_ack window_fit window_fold].freeze

    def cutlist_read(data)
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      window=window_guide(data)
      key=cutlist_cache_key(directory,window)
      entries=(@cutlist_cache ||= [])
      unless key.nil? || (data.is_a?(Hash) && data['fresh']==true)
        hit=entries.find { |entry| entry[:key]==key && entry[:session].equal?(@session) && entry[:document].equal?(@session.document) }
        if hit
          @cutlist_cache_hits=(@cutlist_cache_hits || 0)+1
          return hit[:result]
        end
      end
      document=@session.document
      result=Cutlist.for_model(@model,@session,directory:directory,window:window)
      # Something changed while reading (a transaction, a library file): the result is not kept.
      if key && key==cutlist_cache_key(directory,window) && @session.document.equal?(document)
        entries.reject! { |entry| entry[:key]==key }
        entries.unshift({key:key,session:@session,document:document,result:result})
        entries.pop while entries.length>CUTLIST_CACHE_SIZE
      end
      result
    end

    def cutlist_cache_key(directory,window)
      token=@model_watch&.model.equal?(@model) ? @model_watch.cache_token : nil
      return nil unless token && @session&.document
      count=lambda { |name| @model.respond_to?(name) && @model.public_send(name).respond_to?(:length) ? @model.public_send(name).length : nil }
      stamp=lambda { |value| value.is_a?(String) ? [value.bytesize,value.hash] : value.inspect.hash }
      files=if File.directory?(directory)
        Dir.children(directory).select { |name| name.end_with?('.json') }.sort.map do |name|
          stat=File.stat(File.join(directory,name))
          [name,stat.size,stat.mtime.to_r]
        end
      else
        []
      end
      [token,@cutlist_writes || 0,@session.fingerprint,directory,files,window && Digest::SHA256.hexdigest(JSON.generate(window)),
       stamp.call(@model.get_attribute(GuideStore::DICTIONARY,GuideStore::KEY)),stamp.call(@model.get_attribute(Workshop::DICT,Workshop::KEY)),
       count.call(:entities),count.call(:definitions),count.call(:materials)]
    rescue StandardError => error
      # Unreadable data folder or an attribute that cannot be read: no cache, the reading runs as before.
      warn("Planos Santo: sin caché de Piezas (#{error.class})")
      nil
    end

    # 0.8.56: tras cambiar un material las guías siguen en la ventana, pero hay que volver a leer el modelo: se dice eso.
    def generated!
      return if @session&.document
      raise ExportError,@analysis_stale ? "#{ANALYSIS_REASONS[@analysis_reason]} Actualizá para verlo al día." : 'Primero generá las guías en Muebles.'
    end

    # 0.8.42 (FUN-01): la guía que muestra la ventana (`furniture`, las mismas ediciones que se mandan al guardar o
    # al exportar el PDF), validada como al guardar contra los muebles generados (quien la usa revisa que sigan vigentes).
    # nil sin ella: se sigue usando la última guía guardada.
    def window_guide(data)
      return nil unless data.is_a?(Hash) && data.key?('furniture')
      generated!
      GuideStore.new(@model).window_guide(@session.document,data['furniture'])
    end

    def skm_importer
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      @skm_import ||= SkmImport.new(catalog:CatalogStore.new(directory:directory),directory:directory)
    end

    def skm_library
      active!
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      catalog=CatalogStore.new(directory:directory)
      library=MaterialLibrary.new(@model,catalog:catalog,directory:directory)
      linked=link_preview(library)
      native=library.status
      photos=photo_material.thumbnails.merge(model_material_catalog.thumbnails)
      status=skm_importer.status
      status['rows'].each { |row| row['thumbnail']=photos[row['catalogId']] if photos[row['catalogId']] }
      status['catalog']['items'].each do |item|
        next unless MaterialPolicy.photo?(item) || item.dig('observed','source')=='native_material'
        row=status['rows'].find { |record| record['catalogId']==item['id'] }
        row ||= {'catalogId'=>item['id'],'name'=>item['name'],'sourceName'=>item.dig('observed','source')=='native_material' ? 'Material del modelo' : 'Foto propia'}.tap { |record| status['rows'] << record }
        row['thumbnail']=photos[item['id']]
        row['designReady']=MaterialPolicy.paintable?(item,directory:directory)
      end
      status.merge('materials'=>native['materials'],'assetRevision'=>native['assetRevision'],'visuals'=>native['visuals'],
        'ambiguous'=>native['ambiguous'],'autoLink'=>linked,'standardThicknessesMm'=>CatalogStore.default_thicknesses_all,
        'standardWidthsMm'=>CatalogStore.default_widths_all,'projectMaterials'=>project_materials_payload(status['catalog']))
    end

    # 0.8.31: fichas elegidas para ESTE SKP (atributo propio del modelo). The UI
    # adds the library materials already bound in the model by itself.
    def project_materials
      ProjectMaterials.new(@model)
    end

    def project_materials_payload(catalog)
      ids=(catalog.is_a?(Hash) && catalog['items'].is_a?(Array) ? catalog['items'] : []).filter_map { |item| item['id'] if item.is_a?(Hash) }
      remember_project_materials_attribute
      project_materials.payload(ids)
    end

    def project_materials_attribute
      @model.respond_to?(:get_attribute) ? @model.get_attribute(ProjectMaterials::DICTIONARY,ProjectMaterials::KEY) : nil
    rescue StandardError
      nil
    end

    def remember_project_materials_attribute
      @project_materials_seen=[project_materials_attribute]
    end

    # SketchUp's Undo/Redo of «Materiales del proyecto» happens outside handle():
    # both windows reread their list. A cheap read of one attribute, no walk.
    def project_materials_changed_outside?
      return false unless @project_materials_seen
      current=project_materials_attribute
      return false if @project_materials_seen==[current]
      @project_materials_seen=[current]
      true
    end

    # RB-06 (0.8.46): abrir Materiales es de solo lectura. Antes (0.8.17) vinculaba solo al cargarse: dejaba una
    # entrada en Deshacer que nadie pidió, invalidaba el análisis y podía volver a vincular por nombre un material
    # elegido en otra PC. Ahora solo dice qué se vincularía; vincular es el botón «Vincular» (material_link_auto).
    # Los errores nunca frenan el listado.
    def link_preview(library)
      library.link_preview
    rescue StandardError => error
      warn("Planos Santo: no se pudo revisar la vinculación: #{error.class}: #{error.message}") unless error.is_a?(ExportError)
      {'changed'=>0,'pending'=>0,'proposed'=>[],'error'=>error.message}
    end

    def photo_material
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      captured_model=@model
      @photo_material ||= PhotoMaterial.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory,
        guard:lambda { active!; raise ExportError,'Cambió el modelo de la foto. Elegí nuevamente la imagen.' unless @model.equal?(captured_model) && Sketchup.active_model.equal?(captured_model) })
    end

    def model_material_catalog
      captured_model=@model
      directory=material_management_directory
      @model_material_catalog ||= ModelMaterialCatalog.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory,
        guard:lambda { active!; raise ExportError,'Cambió el modelo. Volvé a abrir la ficha del material.' unless @model.equal?(captured_model) && Sketchup.active_model.equal?(captured_model) })
    end

    def material_thumbnails
      skm_importer.status['rows'].filter_map { |row| [row['catalogId'],row['thumbnail']] if row['thumbnail'] }.to_h.merge(photo_material.thumbnails).merge(model_material_catalog.thumbnails)
    end

    # A lightweight invalidation for both HtmlDialogs. Receivers reread their
    # own palette data after the successful operation; never scan the model here.
    MATERIAL_LIBRARY_MUTATIONS=%w[catalog_save catalog_add catalog_import catalog_import_model
      catalog_bind catalog_install skm_commit skm_install material_photo_create
      material_photo_install smart_assign_color smart_material_prepare smart_quick_start
      material_duplicate material_archive material_package_commit material_texture_apply material_ocl_sync material_link_resolve material_link_auto material_model_commit material_change_apply
      project_materials_set library_restore].freeze
    def dispatch(action, data)
      # FUN-10: any request that may write the model or the library drops the cached Piezas reading first.
      unless CUTLIST_CACHE_KEEP.include?(action)
        @cutlist_cache=nil
        @cutlist_writes=(@cutlist_writes || 0)+1
      end
      result=dispatch_action(action,data)
      result=remember_export(result) if EXPORT_OPEN_ACTIONS.include?(action)
      if MATERIAL_LIBRARY_MUTATIONS.include?(action) && result.is_a?(Hash) && result['cancelled']!=true && result['noChanges']!=true
        installed=%w[smart_material_prepare smart_quick_start].include?(action)
        notify_material_library_changed(action) if !installed || result.dig('prepared','installed')==true
      end
      result
    end

    # 0.8.45 (UX-09): «Abrir» y «Abrir carpeta» después de exportar. Cada archivo que escribe la extensión queda
    # anotado con un id al azar; la ventana solo manda ese id, nunca una ruta. Se recuerdan los últimos 20 de esta sesión.
    EXPORT_OPEN_ACTIONS=%w[pdf cutlist_csv obra_json maderera_txt].freeze
    EXPORT_OPEN_LIMIT=20
    # RB-15: el archivo elegido con la extensión agregada; nil si se canceló el diálogo o no se quiso reemplazar.
    def export_path(title,name,extension,also: [])
      path=UI.savepanel(title,nil,name)
      target=path && LocalFiles.export_target(path,extension,also:also)
      target && LocalFiles.outside_data!(target,material_management_directory)
    end

    def remember_export(result)
      return result unless result.is_a?(Hash) && result['cancelled']!=true
      folder=!result.key?('path') && result['directory'].is_a?(String)
      path=folder ? result['directory'] : result['path']
      return result unless path.is_a?(String) && !path.empty?
      @exports ||= {}
      id=SecureRandom.hex(12)
      @exports[id]={'path'=>File.expand_path(path),'folder'=>folder}
      @exports.delete(@exports.keys.first) while @exports.length>EXPORT_OPEN_LIMIT
      result.merge('openId'=>id,'fileName'=>File.basename(path))
    end

    def open_export(data)
      id=data.is_a?(Hash) ? data['id'] : nil
      entry=id.is_a?(String) ? (@exports || {})[id] : nil
      raise ExportError,'Ese archivo ya no se puede abrir desde acá: exportalo de nuevo.' unless entry
      folder=data['folder']==true || entry['folder']
      target=entry['folder'] || !folder ? entry['path'] : File.dirname(entry['path'])
      unless folder ? File.directory?(target) : File.file?(target)
        raise ExportError,"No se encontró #{folder ? 'la carpeta' : 'el archivo'} «#{File.basename(target)}»: puede haberse movido o borrado."
      end
      raise ExportError,'SketchUp no pudo abrirlo. Buscalo en la carpeta donde lo guardaste.' if UI.openURL(self.class.file_url(target,folder:folder))==false
      {'opened'=>true,'folder'=>folder,'fileName'=>File.basename(target)}
    end

    # file:///C:/Obras/Cocina%20Sur/Plano.pdf · espacios, acentos y # van codificados (Mac no abre una URL con espacios).
    def self.file_url(path,folder: false)
      parts=File.expand_path(path).tr('\\','/').split('/',-1)
      encoded=parts.map { |part| part.b.gsub(/[^A-Za-z0-9\-._~:]/n) { |char| format('%%%02X',char.ord) } }.join('/')
      encoded="/#{encoded}" unless encoded.start_with?('/')
      encoded+='/' if folder && !encoded.end_with?('/')
      "file://#{encoded}"
    end

    # Nombre propuesto para el PDF (lo arma la ventana con la obra y el mueble); acá se limpia de nuevo.
    def self.pdf_file_name(name)
      clean=name.is_a?(String) ? Workshop.file_part(name.sub(/\.pdf\z/i,''),120).sub(/\A[. ]+/,'') : ''
      clean.empty? ? 'Planos-A4.pdf' : "#{clean}.pdf"
    end

    def notify_material_library_changed(action)
      @material_library_revision=(@material_library_revision || 0)+1
      payload={'revision'=>@material_library_revision,'action'=>action}
      [@dialog,@palette_dialog].compact.uniq.each do |window|
        begin
          emit_to(window,'planos-santo-material-library-changed',payload)
        rescue StandardError => error
          # A closing window must not turn a committed mutation into a failure.
          warn("Planos Santo: no se pudo avisar la actualización de biblioteca: #{error.class}")
        end
      end
    end

    # RB-02: with a group or component open for editing (Model#active_path), SketchUp reports the open
    # instances in world coordinates and the exporter would compose them twice (wrong sizes, grain and
    # hardware). These actions read the furniture geometry: they stop before reading the model.
    OPEN_CONTEXT_MESSAGE='Cerrá el grupo o componente que estás editando (Esc o clic afuera) y volvé a intentar.'
    GEOMETRY_ACTIONS=%w[scan generate save pdf guide_names_preview cutlist cutlist_csv obra_json hardware_place piece_grain
      order_plan order_save order_check order_export order_references order_references_partial order_edges
      order_audit order_propose order_confirm_bulk order_apply maderera_boards maderera_txt material_change_preview material_change_apply piece_edges_apply].freeze
    def closed_context!(action)
      return unless GEOMETRY_ACTIONS.include?(action)
      model=action=='scan' || !@model ? (Sketchup.respond_to?(:active_model) ? Sketchup.active_model : nil) : @model
      path=model.respond_to?(:active_path) ? model.active_path : nil
      path=path.respond_to?(:to_a) ? path.to_a : []
      return if path.empty?
      raise ExportError,OPEN_CONTEXT_MESSAGE unless close_shown_context!(model,path)
    end

    # 0.8.49: «ver en SketchUp» opens the group of the piece to select it. That group is closed here by itself; one that
    # the operator opened, or where the model changed after showing the piece, is still theirs to close.
    def remember_shown_context(context)
      path=@model.respond_to?(:active_path) ? @model.active_path : nil
      path=path.respond_to?(:to_a) ? path.to_a : []
      # «kept»: the next piece of the same group; it stays ours only if we had opened it.
      return (@shown_context=nil unless shown_context?(path)) unless context=='opened'
      # With a group open SketchUp gives its contents in world coordinates, so the analysis fingerprint does not match
      # even when nobody touched anything: this one, taken with the group open, tells an edit from the mere opening.
      @shown_context=path.empty? ? nil : {model:@model,path:path,fingerprint:@analysis_session ? safe_fingerprint : nil}
    end

    def shown_context?(path)
      shown=@shown_context
      !!shown && shown[:model].equal?(@model) && !path.empty? && shown[:path].length==path.length && shown[:path].zip(path).all? { |a,b| a.equal?(b) }
    end

    def close_shown_context!(model,path)
      return false unless model.equal?(@model) && shown_context?(path)
      @shown_context=nil
      model.active_path=nil
      left=model.active_path
      !left.respond_to?(:to_a) || left.to_a.empty?
    rescue StandardError => error
      warn("Planos Santo: no se pudo cerrar el grupo de la pieza mostrada: #{error.class}")
      false
    end

    def dispatch_action(action, data)
      closed_context!(action)
      stop_smart_tool(refresh:false) if @smart_state && @smart_state['active'] && @smart_state['mode']=='highlight' && %w[generate save pdf names_apply names_preview].include?(action)
      # 0.8.17 (punto 2 de Gabriel): these used to answer «Detené Pintura
      # Inteligente…». Now the brush stops by itself and the action goes on.
      stop_brush_for!(action) if BRUSH_STOPPING_ACTIONS.include?(action)
      case action
      when *MATERIAL_MANAGEMENT_ACTIONS
        material_management(action,data)
      when 'palette_ready'
        active!
        @palette_ready=true
        {'ready'=>true,'intent'=>@palette_intent,'toolState'=>smart_state,'textZoom'=>SmartPaintTool.text_percent}
      when 'palette_close'
        stop_smart_tool(refresh:false) unless in_view_brush?
        @palette_dialog&.close
        {'closed'=>true}
      when 'palette_manage'
        active!
        raise ExportError,'Destino de biblioteca inválido.' unless %w[catalog visuals].include?(data['destination'])
        clean_for_paint!
        stop_smart_tool(refresh:false)
        @palette_dialog&.close
        quick_action('materials',destination:data['destination'])
      when 'paint_in_view'
        # handle already acquired the busy guard for this request.
        paint_in_view('sheet',handling_request:true)
      when 'create_component'
        create_component
      when 'smart_quick_start'
        quick_paint_start(data)
      when 'guide_names_preview'
        active!
        @session.check_current!
        store=GuideStore.new(@model)
        raise ExportError,'La guía cambió. Actualizá desde el modelo.' unless data['revision']==store.read['revision']
        edits=data.fetch('furniture')
        store.validate(@session.document,edits)
        manager=NameManager.new(@model)
        manager.guide_changes(edits,data.fetch('workCode','')) # Validate only: never execute the mutation lambda.
        index=manager.snapshot[:index] # RB-01: el mismo inventario sin geometría de guide_changes, una sola vez.
        rows=edits.flat_map do |furniture|
          items=furniture.fetch('pieces').map { |piece| [piece['id'],piece['name']] }
          items.unshift([furniture['id'],NameManager.clean(furniture['groupName'])]) if furniture.key?('groupName')
          items.filter_map do |id,name|
            node=index[id]
            next unless node
            {'id'=>id,'currentName'=>node['currentName'],'name'=>name,'role'=>node['role'],
             'changed'=>node['currentName']!=name,
             'affectedPaths'=>index.values.select { |other| other['_entity'].equal?(node['_entity']) }.map { |other| other['id'] }}
          end
        end
        {'rows'=>rows,'warnings'=>[],'blockers'=>[],'skipped'=>manager.skipped}
      when 'ui_loading'
        @ui_ready=false
        ensure_editor_context!
        # Peek only: ui_ready/quick_action_ack consume the intent.
        {'ready'=>false,'intent'=>@quick_intent}
      when 'quick_action_ack'
        sequence=data['sequence']
        raise ExportError,'Confirmación de acceso inválida.' unless sequence.is_a?(Integer) && sequence>0
        @quick_intent=nil if @quick_intent && @quick_intent['sequence']==sequence
        @palette_intent=nil if @palette_intent && @palette_intent['sequence']==sequence
        {'acknowledged'=>sequence}
      when 'ui_ready'
        active!
        @ui_ready=true
        {'ready'=>true,'intent'=>@quick_intent,'textZoom'=>SmartPaintTool.text_percent}
      when 'scan'
        # 0.8.54: seguir con lo pendiente de la guía exige que el modelo abierto sea el suyo; si no, no se toca nada.
        returned=data['resume']==true
        raise ExportError,'El modelo abierto no es el de la guía. Volvé a abrir ese archivo para seguir con lo que no guardaste.' if returned && !guide_model?(Sketchup.active_model)
        unless returned || (@model.equal?(Sketchup.active_model) && !@context_invalid)
          @guide_model=nil;forget_recovery!
        end
        # 0.8.17 (cortes): App.tsx reanalyzes by itself 1.2 s after each click of
        # the brush. That scan used to stop the brush: painting «se detenía de vez
        # en cuando». A brush painting this same model keeps working.
        stop_smart_tool(refresh:false) unless brush_running? && Sketchup.active_model.equal?(@model)
        @smart_changed=false
        @smart_state=(@smart_state || {}).merge('contextChanged'=>false,'guideReturned'=>false,'contextRestored'=>false,'error'=>nil)
        @model = Sketchup.active_model
        @context_invalid=false
        @session = NativeSession.new(@model)
        @naming = nil
        @paint = nil
        @model_material_catalog=nil;@photo_material=nil; @photo_preview_active=false
        result = @session.scan
        @dirty = false
        watch_model!
        mark_fresh!
        # 0.9.2: de qué muebles era la última guía de este archivo, aunque no se haya guardado: al volver a entrar se abre esa
        # y, si lo seleccionado es otra cosa, la ventana lo ofrece.
        light_scan(result).merge('generated'=>@guide_model ? @guide_model['pieces'].keys : [])
      when 'catalog_load','catalog_save','catalog_add','catalog_import','catalog_import_model','catalog_export','order_plan','order_save','order_check','order_export','order_references','order_references_partial','order_edges','order_audit','order_propose','order_confirm_bulk','order_apply','ocl_open','maderera_boards','maderera_txt'
        active!
        generated! if %w[maderera_boards maderera_txt].include?(action)
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        # 0.8.42: la maderera (lista de placas y TXT) nombra las piezas con la guía de la ventana si llega (`furniture`).
        # La optimización no depende de los nombres: una guía de la ventana que no valida no la frena (queda la guardada
        # y, con cambios sin guardar, el aviso guideUnsaved).
        window=begin
          %w[maderera_boards maderera_txt].include?(action) ? window_guide(data) : nil
        rescue ExportError
          nil
        end
        workshop=Workshop.new(@model,@session,directory:directory,window_guide:window,sent_memory:@unsaved_orders ||= {})
        case action
        when 'catalog_load' then workshop.catalog
        when 'catalog_save' then workshop.save_catalog(data.fetch('items'),data.fetch('revision'))
        when 'catalog_add' then workshop.add_item(data.fetch('item'),data.fetch('revision'))
        when 'catalog_import_model' then workshop.import_model_catalog(read_materials,data.fetch('revision'))
        when 'catalog_import'
          path= with_user_dialog { UI.openpanel('Importar biblioteca o candidatos JSON',nil,'JSON|*.json||') }
          return {'cancelled'=>true} unless path
          raise ExportError,'El archivo supera 8 MiB.' if File.size(path)>CatalogStore::MAX_BYTES
          # RB-16: UTF-8 con o sin BOM, sin depender de la codificación de Windows.
          workshop.import_catalog(LocalFiles.read_json(path),data.fetch('revision'))
        when 'catalog_export'
          path=with_user_dialog { export_path('Exportar biblioteca del taller','biblioteca-planos-santo.json','.json') }
          return {'cancelled'=>true} unless path
          workshop.export_catalog(path)
        when 'ocl_open' then OclGateway.open(data.fetch('tab'))
        else
          # Maderera (optimización por placa y TXT) solo lee el modelo: no frena por una guía sin guardar.
          # Sin la guía de la ventana, nombres y códigos salen de la última guía guardada; el resultado lo avisa con guideUnsaved.
          maderera=%w[maderera_boards maderera_txt].include?(action)
          raise ExportError,'Guardá los cambios de la guía antes de leer las placas de Maderera.' if @dirty && !maderera
          result=case action
          when 'order_audit' then workshop.audit(data.fetch('plan'))
          when 'order_edges' then workshop.edge_observations(data.fetch('row'))
          when 'order_references' then workshop.references
          when 'order_references_partial' then OrderReferences.partial(@model,workshop)
          when 'order_plan' then workshop.plan(data['reset']==true)
          when 'order_save' then workshop.save_plan(data.fetch('plan'))
          when 'order_check' then workshop.check(data.fetch('plan'))
          when 'order_propose' then workshop.propose(data.fetch('plan'),data['ids'])
          when 'order_confirm_bulk' then workshop.confirm_bulk(data.fetch('plan'),data['ids'])
          when 'order_apply' then workshop.apply_rows(data.fetch('plan'),data.fetch('sourceId'),data.fetch('targetIds'),data.fetch('groups'))
          when 'order_export'
            path= with_user_dialog { UI.select_directory(title:'Elegir carpeta para TXT y manifiesto') }
            return {'cancelled'=>true} unless path
            workshop.export_order(data.fetch('plan'),path)
          # 0.8.20 «Maderera»: placas del proyecto y un TXT por placa (material + espesor), o todos en una carpeta.
          when 'maderera_boards' then workshop.boards(rotate:data['rotate']==true,method:data.fetch('method','general'))
          when 'maderera_txt'
            rotate=data['rotate']==true;method=SupplierOrder.optimization_method(data.fetch('method','general'))
            if data['all']==true
              path=with_user_dialog { UI.select_directory(title:'Elegir carpeta para los TXT de la maderera') }
              return {'cancelled'=>true} unless path
              workshop.export_boards(rotate,path,method:method,**(data['skip'].is_a?(Array) ? {skip:data['skip']} : {}))
            else
              prepared=workshop.board_export(data.fetch('key'),rotate,method:method)
              path=with_user_dialog { export_path('Guardar TXT para la maderera',prepared['fileName'],'.txt') }
              return {'cancelled'=>true} unless path
              workshop.write_board(prepared,path)
            end
          end
          maderera && @dirty && !window && result.is_a?(Hash) && !result['cancelled'] ? result.merge('guideUnsaved'=>true) : result
        end
      when 'cutlist'
        # Vista «Piezas»: solo lectura, no escribe el modelo ni el pedido. 0.8.42: con la guía de la ventana
        # (`furniture`), nombres y códigos son los que se ven (lo mismo que el PDF), aunque no se haya guardado.
        # 0.8.46 (FUN-10): reusa la última lectura si nada pudo cambiarla; `fresh` («Actualizar desde el modelo») relee.
        active!
        cutlist_read(data)
      when 'cutlist_csv'
        # «Exportar» de Piezas: la UI arma el CSV de lo que se ve; acá se elige el archivo y se escribe.
        # 0.8.50: como el paquete de obra, no sale si el modelo cambió desde que se armó el listado.
        active!
        generated!
        @session.check_current!
        text=data.fetch('csv')
        raise ExportError,'CSV de piezas inválido.' unless text.is_a?(String) && text.bytesize.between?(1,Cutlist::CSV_MAX_BYTES)
        # 0.8.55: la lista de compra de Herrajes sale por acá, con su propio nombre de archivo.
        shopping=data['kind']=='compra'
        target=with_user_dialog { export_path(shopping ? 'Exportar lista de compra' : 'Exportar piezas CSV',Cutlist.csv_file_name(data['modelName'],shopping ? 'Compra' : 'Piezas'),'.csv') }
        target ? Cutlist.write_csv(text,target) : {'cancelled'=>true}
      when 'obra_json'
        # 0.8.35 «Paquete de obra» de Piezas para App Santo: la UI arma el JSON; acá se compara con los muebles
        # generados vigentes (antes de abrir el diálogo) y se escribe. Solo lectura del modelo.
        active!
        generated!
        @session.check_current!
        text=data.fetch('json')
        # 0.8.42: con la guía de la ventana, el nombre de cada mueble es el que muestra Piezas (editado sin guardar).
        names=(window_guide(data) || {}).fetch('names',{})
        PlanosSanto::ObraPackage.check(text,@session.document,names:names)
        target=with_user_dialog { export_path('Exportar paquete de obra (JSON)',PlanosSanto::ObraPackage.file_name(data['modelName']),'.obra.json',also:['.json']) }
        target ? PlanosSanto::ObraPackage.write(text,target,@session.document,names:names) : {'cancelled'=>true}
      when 'selection'
        active!
        selection_now
      when 'hardware_status'
        # 0.8.37 Herrajes en 3D: lo colocado por mueble (solo lectura).
        active!
        status=PlanosSanto::HardwareModel.status(@model);roles=PlanosSanto::HardwareModel.roles(@model)
        setups=PlanosSanto::HardwareModel.setups(@model);hardware_seen!(status,roles,setups)
        {'status'=>status,'roles'=>roles,'setups'=>setups}
      when 'material_textures'
        # 0.8.40 El plano con la textura real: la imagen de cada material texturado de las guías (solo lectura).
        active!
        PlanosSanto::TextureImages.collect(@model,data.is_a?(Hash) ? data['ids'] : nil)
      when 'hardware_setup'
        # 0.8.65 Cierre, telescópica u oculta, alturas y pistones: guardado en el modelo por pieza (una operación). Los mismos
        # bloqueos que elegir herrajes; lo ya dibujado no cambia hasta volver a colocar.
        active!
        raise ExportError,'Terminá o cancelá la vista previa de importación antes de elegir herrajes.' if @skm_preview_active || @photo_preview_active
        raise ExportError,'Guardá los cambios de la biblioteca antes de elegir herrajes.' if @workshop_dirty
        generated!
        raise ExportError,'Elección de herrajes inválida.' unless data.is_a?(Hash)
        result=PlanosSanto::HardwareModel.set_setups(@model,@session.document,data['changes'])
        hardware_seen!(PlanosSanto::HardwareModel.status(@model),PlanosSanto::HardwareModel.roles(@model),result['setups'])
        result
      when 'hardware_role'
        # 0.8.39 «Sumar como puerta / frente de cajón / No lleva herrajes» de Piezas: lo elegido por pieza, guardado en el
        # modelo (atributo, una operación). No toca geometría ni nombres; el análisis no cambia.
        active!
        raise ExportError,'Terminá o cancelá la vista previa de importación antes de elegir herrajes.' if @skm_preview_active || @photo_preview_active
        raise ExportError,'Guardá los cambios de la biblioteca antes de elegir herrajes.' if @workshop_dirty
        generated!
        raise ExportError,'Elección de herrajes inválida.' unless data.is_a?(Hash)
        result=PlanosSanto::HardwareModel.set_roles(@model,@session.document,data['pieceIds'],data['role'])
        hardware_seen!(PlanosSanto::HardwareModel.status(@model),result['roles'])
        result
      when 'hardware_handles'
        # 0.9.3: el tirador elegido en la ventana (distancia entre agujeros, color y si la obra lleva), para la herramienta. Es de la ventana, no del modelo.
        raise ExportError,'Tirador inválido.' unless data.is_a?(Hash) && data['centers'].is_a?(Numeric) && PlanosSanto::HardwareModel::HANDLE_CENTERS.cover?(data['centers']) &&
          PlanosSanto::HardwarePlan::HANDLE_COLORS.include?(data['color']) && [true,false].include?(data['handles'])
        @hardware_handles=data.slice('centers','color','handles')
        @smart_tool.use_handles(@hardware_handles) if hardware_active?
        {}
      when 'hardware_pick_start'
        # 0.8.63 «Poner tocando» de la pantalla Herrajes: la misma herramienta que el botón de la barra.
        active!
        hardware_in_view(handling_request:true)
      when 'hardware_place','hardware_remove','hardware_led_remove' # 0.9.3: el último saca solo el LED de esas piezas
        # 0.8.37 «Colocar en el modelo» / «Quitar del modelo» de Piezas: grupos propios en la raíz, una operación (Ctrl+Z).
        # Mismos bloqueos que cambiar la veta; el análisis no se rehace porque los muebles y las piezas no cambian.
        active!
        stop_brush_for!(action)
        raise ExportError,'Terminá o cancelá la vista previa de importación antes de colocar herrajes.' if @skm_preview_active || @photo_preview_active
        raise ExportError,'Guardá los cambios de la biblioteca antes de colocar herrajes.' if @workshop_dirty
        generated!
        result=if action=='hardware_led_remove'
          PlanosSanto::HardwareModel.unlight(@model,data.is_a?(Hash) ? data['pieceIds'] : nil)
        elsif action=='hardware_remove'
          PlanosSanto::HardwareModel.remove(@model,data.is_a?(Hash) ? data['furnitureIds'] : nil)
        else
          @session.check_current!
          PlanosSanto::HardwareModel.place(@model,@session.document,data.is_a?(Hash) ? data['furniture'] : nil)
        end
        hardware_seen!(result['status'])
        result
      when 'piece_edges'
        # 0.8.62 Menú de cantos de una fila de Muebles: los cantos de la biblioteca y cuántas piezas iguales hay. Solo lectura.
        active!
        edge_bands.status(data['pieceIds']).merge('items'=>smart_swatches('edge',all:true).map { |row| row.slice('catalogId','name','color','project') })
      when 'piece_edges_apply'
        # Una operación (Ctrl+Z). Como vincular o cambiar un material, no espera a que se guarde la guía: el modelo se relee solo.
        active!
        stop_brush_for!(action)
        raise ExportError,'Terminá o cancelá la vista previa de importación antes de cambiar un canto.' if @skm_preview_active || @photo_preview_active
        clean_for_link!
        refresh_after_material_change(edge_bands.apply(data))
      when 'piece_grain'
        # 0.8.26 «Girar veta 90°» / «Veta automática» de Piezas: una operación (Ctrl+Z) sobre todas las piezas
        # de la fila. Mismos bloqueos que pintar en la vista: el pincel se detiene solo; la biblioteca o el pedido
        # sin guardar, una importación abierta o un modelo que cambió desde el análisis frenan antes de escribir.
        # Como al pintar, una guía sin guardar no frena: sus ediciones siguen en la ventana (mismos ids).
        active!
        stop_brush_for!(action)
        raise ExportError,'Terminá o cancelá la vista previa de importación antes de cambiar la veta.' if @skm_preview_active || @photo_preview_active
        raise ExportError,'Guardá los cambios de la biblioteca antes de cambiar la veta.' if @workshop_dirty
        raise ExportError,'Elegí piezas y un ajuste de veta.' unless data.is_a?(Hash) && data['ids'].is_a?(Array) && data['mode'].is_a?(String)
        @session.check_current!
        known=[];Exporter.each_node(@session.document['furniture']) { |node| known << node['id'] if node['mesh'] }
        raise ExportError,'Esas piezas ya no están en Piezas: volvé a generar el listado.' unless (data['ids']-known).empty?
        paths=@session.document['exporter']['selectionPaths']
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        result=PieceGrain.new(@model,catalog:CatalogStore.new(directory:directory)).change(data['ids'],data['mode'])
        # El análisis se rehace con los mismos muebles para que Piezas, el pedido y las guías lean la veta nueva;
        # el editor regenera sus guías solo (aviso de análisis desactualizado, como después de pintar).
        # La operación ya se confirmó: desde acá ningún error vuelve como error (el modelo ya cambió); va a
        # `warnings` y el aviso de análisis desactualizado sale siempre.
        @naming=nil;@paint=nil
        begin
          session=NativeSession.new(@model);session.rescan_and_generate(paths);@session=session
        rescue StandardError => error
          begin
            @session=NativeSession.new(@model)
          rescue StandardError
            @session=nil
          end
          reason=error.is_a?(ExportError) ? error.message : "error interno (#{error.class}). Actualizá desde el modelo en Opciones."
          result['warnings'] << "La veta se guardó, pero el listado no se pudo actualizar: #{reason}"
        ensure
          begin
            mark_stale('material')
          rescue StandardError => error
            result['warnings'] << "La veta se guardó, pero no se pudo avisar que el análisis quedó desactualizado (#{error.class}). Actualizá desde el modelo en Opciones."
          end
        end
        result.merge('stale'=>true)
      # --- Hito 4 · perfil de maderera y catálogo v2 (bloque aislado) ---
      when 'maderera_profiles_load','maderera_profile_save','maderera_profile_approve','maderera_profile_activate','catalog_presets','catalog_add_preset','catalog_add_hardware','catalog_variant','catalog_add_thickness','skm_commit_typed'
        active!
        mutating=%w[maderera_profile_save maderera_profile_approve maderera_profile_activate catalog_add_preset catalog_add_hardware catalog_variant catalog_add_thickness skm_commit_typed].include?(action)
        stop_brush_for!(action) if mutating
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        workshop=Workshop.new(@model,@session,directory:directory)
        result=case action
        when 'maderera_profiles_load' then workshop.maderera_profiles
        when 'maderera_profile_save' then workshop.save_maderera_profile(data.fetch('profile'),data.fetch('revision'))
        when 'maderera_profile_approve' then workshop.approve_maderera_profile(data.fetch('id'),data.fetch('version'),data.fetch('revision'))
        when 'maderera_profile_activate' then workshop.activate_maderera_profile(data['id'],data.fetch('revision'))
        when 'catalog_presets' then workshop.presets
        when 'catalog_add_preset' then workshop.add_preset(data.fetch('presetId'),data['name'],data.fetch('revision'))
        when 'catalog_add_hardware' then workshop.add_hardware(data.fetch('items'),data.fetch('revision')) # 0.9.3
        when 'catalog_variant' then workshop.add_variant(data.fetch('id'),data.fetch('thicknessMm'),data.fetch('revision'),name:data['name'])
        # 0.8.20: «Agregar 16 mm a la ficha» (Piezas y pedido): el espesor real de la pieza se suma a la lista.
        when 'catalog_add_thickness' then workshop.add_thickness(data.fetch('id'),data.fetch('thicknessMm'))
        when 'skm_commit_typed'
          committed=skm_importer.commit(data.fetch('token'),data.fetch('selectedIds'),data.fetch('revision'),confirmed:data['confirmed']==true,renames:data.fetch('renames',{}),
            kinds:data.fetch('kinds',{}),apply_suggestions:data['applySuggestions']==true)
          @skm_preview_active=false
          committed.merge(skm_library)
        end
        notify_material_library_changed(action) if %w[catalog_add_preset catalog_add_hardware catalog_variant catalog_add_thickness skm_commit_typed].include?(action)
        result
      # --- fin Hito 4 ---
      when 'material_photo_pick'
        active!
        clean_for_paint!
        path=with_user_dialog { UI.openpanel('Elegir foto JPG o PNG para material',nil,'Fotos JPG o PNG|*.jpg;*.jpeg;*.png||') }
        return {'cancelled'=>true} unless path
        active!; clean_for_paint!
        result=photo_material.pick(path)
        @photo_preview_active=true
        result
      when 'material_photo_create'
        active!; clean_for_paint!
        raise ExportError,'Elegí primero una foto en este modelo.' unless @photo_material && @photo_preview_active
        result=photo_material.create(data.fetch('token'),data.reject { |key,_| key=='token' })
        @photo_preview_active=false
        refresh_after_material_change(result).merge('library'=>skm_library)
      when 'material_photo_install'
        active!; clean_for_paint!
        raise ExportError,'Confirmá cargar el material de diseño en este modelo.' unless data['confirmed']==true
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        catalog=CatalogStore.new(directory:directory)
        item=catalog.read['items'].find { |record| record['id']==data['catalogId'] }
        raise ExportError,'Elegí una foto guardada de la biblioteca.' unless MaterialPolicy.photo?(item)
        result=MaterialLibrary.new(@model,catalog:catalog,directory:directory).install(data)
        refresh_after_material_change(result).merge('library'=>skm_library)
      when 'material_photo_cancel'
        @photo_material=nil; @photo_preview_active=false
        {'cancelled'=>true}
      when 'skm_library'
        skm_library
      when 'skm_preview'
        active!
        clean_for_paint!
        source=data.fetch('source')
        raise ExportError,'Elegí ZIP, carpeta o archivo SKM.' unless %w[zip folder file].include?(source)
        path=with_user_dialog do
          source=='folder' ? UI.select_directory(title:'Importar carpeta de materiales SKM') : UI.openpanel('Importar biblioteca de materiales',nil,source=='zip' ? 'Biblioteca ZIP o SKM|*.zip;*.skm||' : 'SketchUp Material|*.skm||')
        end
        return {'cancelled'=>true} unless path
        active!
        clean_for_paint!
        actual_source=source=='file' || (source=='zip' && File.extname(path).downcase=='.skm') ? 'files' : source
        result=skm_importer.preview(path,source:actual_source)
        @skm_preview_active=true
        result
      when 'skm_commit'
        active!
        result=skm_importer.commit(data.fetch('token'),data.fetch('selectedIds'),data.fetch('revision'),confirmed:data['confirmed']==true,renames:data.fetch('renames',{}))
        @skm_preview_active=false
        result.merge(skm_library)
      when 'skm_cancel'
        @skm_preview_active=false
        @skm_import=nil
        {'cancelled'=>true}
      when 'skm_install'
        active!
        clean_for_paint!
        raise ExportError,'Confirmá cargar el material aprobado en este modelo.' unless data['confirmed']==true
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        library=MaterialLibrary.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory)
        path=skm_importer.asset_path(data.fetch('catalogId'))
        refresh_after_material_change(library.install(data,path:path))
      when 'piece_highlight'
        active!
        # 0.8.17: no «Detené…» and no wait for the analysis: the brush stops by
        # itself and a path that changed is refused by the highlight tool itself.
        stop_brush_for!(action)
        stop_smart_tool(refresh:false)
        generation=@tool_generation || 0
        @smart_state={'active'=>false,'mode'=>'highlight','changed'=>false,'queuedCount'=>0,'message'=>''}
        # 0.8.20 (Piezas): every instance of a row (`pieceIds`, optional `focus`)
        # and, with `frame`, selection + camera on them; the view from before the
        # first look is kept for `piece_highlight_restore`.
        ids=data.key?('pieceIds') ? data['pieceIds'] : [data.fetch('pieceId')]
        @smart_tool=PieceHighlightTool.new(@model,piece_ids:ids,focus:data['focus'],
          guard:lambda { raise ExportError,'El resaltado se canceló.' unless generation==(@tool_generation || 0);active! },
          on_event:lambda { |event| smart_event(event) if generation==(@tool_generation || 0) })
        begin
          @model.select_tool(@smart_tool)
        rescue StandardError
          @smart_tool.stop;@smart_tool=nil
          raise
        end
        result={'toolState'=>smart_state}
        if data['frame']==true
          @highlight_view=nil unless @highlight_view && @highlight_view[:model].equal?(@model)
          @highlight_view ||= PieceHighlightTool.snapshot(@model)
          result['highlight']=@smart_tool.show!.merge('canRestore'=>true)
          remember_shown_context(result['highlight']['context'])
          result['toolState']=smart_state
        end
        result
      when 'piece_highlight_restore'
        raise ExportError,'Cambió el modelo activo. Actualizá desde el modelo.' unless @model && Sketchup.active_model.equal?(@model)
        snap=@highlight_view;@highlight_view=nil;@shown_context=nil
        stop_smart_tool(refresh:false) if @smart_tool.is_a?(PieceHighlightTool)
        restored=snap && snap[:model].equal?(@model) ? {'restored'=>true}.merge(PieceHighlightTool.restore(@model,snap)) : {'restored'=>false}
        restored.merge('toolState'=>smart_state)
      when 'smart_palette_load'
        active!
        # One paint palette at a time: opening Pintar in the main window closes the
        # separate palette and its Tool. Detach first: a deferred on_closed must
        # not stop the tool or drop the photo draft the main window starts next.
        # Only the initial load of Pintar claims painting; background reloads
        # (library-changed, context restored) never close the other palette.
        if data['claim']==true && @palette_dialog && @dialog && @request_dialog.equal?(@dialog)
          palette=@palette_dialog;@palette_dialog=nil;@palette_ready=false;@palette_intent=nil
          stop_smart_tool(refresh:false)
          begin
            palette.close
          rescue StandardError => error
            warn("Planos Santo: la paleta separada ya estaba cerrada: #{error.class}")
          end
        end
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        catalog=CatalogStore.new(directory:directory)
        visuals=MaterialLibrary.new(@model,catalog:catalog,directory:directory).status
        full=catalog.read
        {'catalog'=>without_archived(full,visuals),'visuals'=>visuals,
         'paintStates'=>paint_materials.states,'projectMaterials'=>project_materials_payload(full),
         'settings'=>smart_settings,'toolState'=>smart_view_state,'thumbnails'=>material_thumbnails}
      when 'project_materials'
        active!
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        {'projectMaterials'=>project_materials_payload(CatalogStore.new(directory:directory).read)}
      when 'project_materials_set'
        # One named, undoable operation on this SKP only. It never paints, never
        # installs and never touches the guide, so the brush keeps running.
        active!
        raise ExportError,'Datos de materiales del proyecto inválidos.' unless data.is_a?(Hash) && (data.keys-%w[add remove]).empty?
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        ids=(CatalogStore.new(directory:directory).read['items'] || []).filter_map { |item| item['id'] if item.is_a?(Hash) }
        result=project_materials.change(add:data['add'],remove:data['remove'],existing:ids)
        remember_project_materials_attribute
        result
      when 'smart_material_prepare'
        # Advanced palette: install/verify the chosen material without starting a Tool.
        active!;clean_for_paint!
        raise ExportError,'Modo de material inválido.' unless %w[sheet edge].include?(data['mode'])
        prepared=paint_materials.prepare(data.fetch('catalogId'),data['mode'])
        {'prepared'=>prepared.slice('catalogId','materialUuid','installed','message')}.merge(paint_palette_state)
      when 'smart_assign_color'
        active!;clean_for_paint!
        raise ExportError,'Confirmá el color elegido.' unless data['confirmed']==true
        assigned=paint_materials.assign_color(data.fetch('catalogId'),data.fetch('rgb'))
        {'assigned'=>assigned}.merge(paint_palette_state)
      when 'smart_tool_start'
        active!
        clean_for_paint!
        start_smart_tool(validate_smart_options(data.fetch('options')))
      when 'smart_sample_start'
        active!
        clean_for_paint!
        side=data.fetch('side','front')
        raise ExportError,'Elegí Frente o Dorso para tomar una superficie física.' unless %w[front back].include?(side)
        stopped=stop_smart_tool
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        catalog=CatalogStore.new(directory:directory)
        library=MaterialLibrary.new(@model,catalog:catalog,directory:directory)
        @smart_state={'active'=>false,'mode'=>'sample','changed'=>false,'queuedCount'=>0,'message'=>''}
        generation=@tool_generation || 0
        @smart_tool=MaterialSampleTool.new(@model,library:library,side:side,
          guard:lambda { tool_guard!(generation) },on_event:lambda { |event| smart_event(event) if generation==(@tool_generation || 0) })
        begin
          @model.select_tool(@smart_tool)
          @smart_state['active']=true
        rescue StandardError
          @smart_tool.stop
          @smart_tool=nil
          raise
        end
        stopped.merge('toolState'=>smart_state)
      when 'smart_tool_status'
        # A brush that SketchUp just swapped for its Paint Bucket (tray choice) comes back by itself.
        returning=@smart_tool.respond_to?(:tray_grace?) && @smart_tool.tray_grace?
        (@smart_state && !@smart_state['active'] && @smart_changed && !returning ? stop_smart_tool : {'toolState'=>smart_state}).merge('timings'=>smart_timing.summary)
      when 'smart_tool_stop'
        stop_smart_tool
      # Hito 7: opciones de vista del pincel inmediato. No detienen la herramienta,
      # no escriben entidades y no marcan el análisis como desactualizado.
      when 'smart_tool_view'
        active!
        raise ExportError,'Opción de vista inválida.' unless data.is_a?(Hash) && data.keys==['highlightMissing'] && [true,false].include?(data['highlightMissing'])
        @smart_tool.set_view_options('highlightMissing'=>data['highlightMissing']) if smart_state['active']==true && @smart_tool.respond_to?(:immediate?) && @smart_tool.immediate? && @smart_tool.respond_to?(:set_view_options)
        {'toolState'=>smart_state}
      when 'smart_toggle_transparency'
        active! # PINTURA-14: opción de vista, sin operación ni Undo.
        raise ExportError,'Esta versión de SketchUp no permite cambiar la transparencia desde el pincel.' unless SmartPaintTool.respond_to?(:toggle_transparency)
        # HER-17: con el pincel activo, el cambio queda a cargo de la herramienta, que lo devuelve al salir.
        value=(@smart_tool.respond_to?(:toggle_view_transparency) ? @smart_tool.toggle_view_transparency : SmartPaintTool.toggle_transparency(@model))==true
        @smart_state=(@smart_state || {}).merge('transparency'=>value)
        {'transparency'=>value,'toolState'=>smart_state}
      when 'smart_eyedropper_key'
        active! # PINTURA-07: tecla sostenida del cuentagotas.
        key=data.is_a?(Hash) ? data['key'] : nil
        raise ExportError,'Elegí Alt o Mayús para el cuentagotas.' unless %w[alt shift].include?(key)
        remember_smart_settings(smart_settings.merge('eyedropperKey'=>key))
        @smart_tool.eyedropper_key=key if smart_state['active']==true && @smart_tool.respond_to?(:immediate?) && @smart_tool.immediate? && @smart_tool.respond_to?(:eyedropper_key=)
        # A stopped tool's last state still carries the old key: the palette would adopt it and undo the choice.
        @smart_state=@smart_state.merge('eyedropperKey'=>key) if @smart_state&.key?('eyedropperKey')
        {'settings'=>smart_settings,'toolState'=>smart_state}
      when 'smart_palette_compact'
        raise ExportError,'Tamaño de paleta inválido.' unless [true,false].include?(data['compact'])
        target=@request_dialog || @dialog
        if target && target.respond_to?(:set_size)
          if target.equal?(@palette_dialog)
            target.set_size(*letter_size(data['compact'] ? PALETTE_SIZE : [680,760]))
          elsif data['compact']
            @compact_size ||= current_window_size(target,data)
            target.set_size(*letter_size(MAIN_COMPACT_SIZE))
          else
            # ARQ-06: back to the operator's size, never a fixed 1440x920.
            size=@compact_size;@compact_size=nil
            size ? target.set_size(*size) : fit_window(target,@screen)
          end
        end
        {'compact'=>data['compact']}
      when 'paint_cancel'
        @paint ? @paint.cancel : {'cancelled'=>true}
      when 'catalog_visuals', 'catalog_bind', 'catalog_install', 'paint_status', 'paint_preview', 'paint_apply'
        active!
        directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
        catalog=CatalogStore.new(directory:directory)
        library=MaterialLibrary.new(@model,catalog:catalog,directory:directory)
        @paint ||= NativePaint.new(@model,catalog:catalog)
        case action
        when 'catalog_visuals' then library.status
        when 'paint_status' then @paint.status(data['pieceId'],from_selection:data['fromSelection']==true)
        else
          clean_for_paint!
          case action
          when 'paint_preview' then @paint.preview(data)
          when 'paint_apply' then refresh_after_material_change(@paint.apply(data))
          when 'catalog_bind' then refresh_after_material_change(library.bind(data))
          when 'catalog_install'
            raise ExportError,'Confirmá la instalación del material.' unless data['confirmed']==true
            raise ExportError,'Origen de material inválido.' unless %w[saved file].include?(data['source'])
            path=nil
            if data['source']=='file'
              path= with_user_dialog { UI.openpanel('Elegir material SketchUp real',nil,'SketchUp Material|*.skm||') }
              return {'cancelled'=>true} unless path
              active!
              clean_for_paint!
            end
            refresh_after_material_change(library.install(data,path:path))
          end
        end
      when 'materials_review'
        active!
        read_materials
      when 'materials_report'
        active!
        target=with_user_dialog { export_path('Guardar informe local de materiales y cantos','modelo.materiales-cantos.json','.json') }
        return {'cancelled'=>true} unless target
        bytes=JSON.pretty_generate(read_materials,allow_nan:false)
        raise ExportError,'El informe es demasiado grande; no se guardó.' if bytes.bytesize>P1Diagnostics::LIMITS[:bytes]
        LocalFiles.write_atomic(bytes,target,'.json')
        {'cancelled'=>false,'path'=>target,'production_ready'=>false}
      when 'names_catalog', 'names_preview', 'names_apply'
        active!
        raise ExportError, 'Guardá los cambios de la guía antes de renombrar instancias.' if @dirty
        @naming ||= NameManager.new(@model)
        if action == 'names_catalog'
          @naming.catalog
        elsif action == 'names_preview'
          @naming.preview(data.fetch('rootId'))
        else
          result = @naming.apply(data)
          unless result['noChanges']
            @session = NativeSession.new(@model)
            @naming = nil
            mark_stale('names')
            result['stale'] = true
          end
          result
        end
      when 'generate'
        active!
        generated=@session.generate(data.fetch('ids'))
        remember_guide_model!
        generated
      when 'save'
        active!
        before=recovery_key
        guide = @session.save(data.fetch('furniture'), data.fetch('revision'), sync_names: data['syncNames']==true, work_code: data['workCode'])
        @dirty = false
        saved = false
        if data['saveFile'] == true
          path = @model.path.to_s
          path = with_user_dialog { UI.savepanel('Guardar modelo con sus guías', nil, 'modelo.skp') } if path.empty?
          if path
            path += '.skp' unless path.downcase.end_with?('.skp')
            begin
              saved = @model.save(path)
            rescue StandardError => e
              warn("Planos Santo: guía guardada en memoria; no se pudo guardar SKP: #{e.class}: #{e.message}")
            end
          end
        end
        rebaseline_analysis!
        refresh_guide_path!
        recovery_after_save(data,guide,before,saved==true)
        { 'guide' => guide, 'modelSaved' => saved == true, 'path' => @model.path.to_s, 'fingerprint' => @session.fingerprint, 'document' => @session.document, 'skippedNames' => @session.skipped_names || [], 'definitionNotes' => (@session.respond_to?(:definition_notes) && @session.definition_notes) || [], 'closeAfterSave' => data['closeAfterSave']==true && (data['saveFile']!=true || saved==true) }
      when 'pdf'
        active!
        @session.validate_export(data.fetch('furniture'))
        raise ExportError, 'Regenerá la guía antes de exportar.' unless data['fingerprint'] == @session.fingerprint
        save_pdf(data.fetch('base64'),data['fileName'])
      when 'open_export'
        open_export(data)
      when 'window_fit'
        window_fit(data)
      when 'window_fold'
        window_fold(data['folded'],data)
      when 'diagnostic'
        { 'extensionVersion' => Release::VERSION, 'sketchupVersion' => Sketchup.version.to_s, 'rubyVersion' => RUBY_VERSION,
          'platform' => RUBY_PLATFORM, 'htmlDialog' => defined?(UI::HtmlDialog) != nil,
          # 0.8.26: SketchUp 2022 support is untested; these show the real engine (CEF 88 expected in 2022).
          'cefVersion' => (UI::HtmlDialog::CEF_VERSION.to_s if defined?(UI::HtmlDialog::CEF_VERSION)),
          'chromeVersion' => (UI::HtmlDialog::CHROME_VERSION.to_s if defined?(UI::HtmlDialog::CHROME_VERSION)),
          'layoutModulePresent' => Object.const_defined?(:Layout), 'pdfEngine' => 'pdf-lib local; no requiere LayOut',
          'runtimeBridgeResponded' => true, 'manualMeasurementsVerified' => false, 'replyStats' => (@reply_stats || []).last(10), 'paintClicks' => smart_timing.summary }
      else
        raise ExportError, 'Acción desconocida.'
      end
    end

    SMART_SETTING_KEYS=%w[edgeCount paintScope mode catalogId replacementKind axes side scope batch lastMaterials recentMaterials eyedropperKey].freeze
    RECENT_MATERIALS_MAX=6

    def smart_state
      (@smart_state || {'active'=>false,'changed'=>false,'queuedCount'=>0,'message'=>''}).merge('changed'=>@smart_changed==true)
    end

    # Some Windows read_default implementations evaluate string literals. Raw
    # JSON quotes fail there; keep the persisted representation ASCII and quote-free.
    SMART_SETTINGS_KEY='smart_paint_settings_v2'
    SMART_SETTINGS_PREFIX='ps2:'
    def smart_settings
      return {} unless Sketchup.respond_to?(:read_default)
      raw=Sketchup.read_default('PlanosSanto',SMART_SETTINGS_KEY,'')
      if raw==''
        # Read-only compatibility. Broken v1 data cannot be recovered through the
        # native API; never rewrite it merely by opening the palette.
        raw=Sketchup.read_default('PlanosSanto','smart_paint_settings_v1','{}')
        return {} unless raw.is_a?(String) && raw.bytesize<=4096
        parsed=JSON.parse(raw)
      else
        return {} unless raw.is_a?(String) && raw.bytesize<=8192 && raw.start_with?(SMART_SETTINGS_PREFIX)
        bytes=Base64.strict_decode64(raw.delete_prefix(SMART_SETTINGS_PREFIX))
        return {} if bytes.bytesize>4096
        envelope=JSON.parse(bytes.force_encoding(Encoding::UTF_8))
        return {} unless envelope.is_a?(Hash) && envelope.keys.sort==%w[schema settings] && envelope['schema']==2
        parsed=envelope['settings']
      end
      return {} unless parsed.is_a?(Hash)
      settings=parsed.slice(*SMART_SETTING_KEYS)
      settings.delete('edgeCount') if settings.key?('edgeCount') && !(settings['edgeCount'].is_a?(Integer) && [1,2,4].include?(settings['edgeCount']))
      if settings.key?('lastMaterials')
        last=settings['lastMaterials'];last=last.is_a?(Hash) ? last.slice('sheet','edge').select { |_,id| id.is_a?(String) && !id.empty? && id.length<=200 } : {}
        last.empty? ? settings.delete('lastMaterials') : settings['lastMaterials']=last
      end
      # Hito 7 (PINTURA-04): hasta 6 ids de catálogo únicos por modo; lo demás se descarta.
      if settings.key?('recentMaterials')
        recent=settings['recentMaterials']
        recent=recent.is_a?(Hash) ? recent.slice('sheet','edge').filter_map { |mode,ids| ids=ids.is_a?(Array) ? ids.select { |id| id.is_a?(String) && !id.empty? && id.length<=200 }.uniq.first(RECENT_MATERIALS_MAX) : [];[mode,ids] unless ids.empty? }.to_h : {}
        recent.empty? ? settings.delete('recentMaterials') : settings['recentMaterials']=recent
      end
      settings.delete('eyedropperKey') if settings.key?('eyedropperKey') && !%w[alt shift].include?(settings['eyedropperKey'])
      settings
    rescue JSON::ParserError, ArgumentError, SyntaxError
      {}
    end

    def remember_smart_settings(options)
      return unless Sketchup.respond_to?(:write_default)
      # 0.9.3: despintar no se recuerda ni olvida el último material: al reabrir se sigue pintando. Solo quedan los cantos por clic.
      if options['unpaint']==true
        previous=smart_settings
        return if options['mode']!='edge' || (previous['edgeCount'] || 1)==options['edgeCount']
        return write_smart_settings(previous.merge('edgeCount'=>options['edgeCount']))
      end
      settings=options.slice(*SMART_SETTING_KEYS)
      settings['scope']='unique' if settings.key?('scope') # consent for every copy never survives
      previous=smart_settings;last=previous['lastMaterials'] || {};recent=previous['recentMaterials'] || {}
      # The recents list and the eyedropper key are never taken blindly from options.
      settings.delete('recentMaterials');settings['eyedropperKey']=previous['eyedropperKey'] unless %w[alt shift].include?(settings['eyedropperKey'])
      settings.delete('eyedropperKey') unless settings['eyedropperKey']
      if options['immediate']==true || options['immediatePiece']==true
        # Sheet forces one edge per click; it must not forget the edge preference.
        settings['edgeCount']=previous['edgeCount'] || 1 if options['mode']=='sheet'
        # Tab (PINTURA-06): last catalog id per mode; the UUID belongs to the model.
        if %w[sheet edge].include?(options['mode']) && options['catalogId'].is_a?(String) && !options['catalogId'].empty? && options['catalogId'].length<=200
          last=last.merge(options['mode']=>options['catalogId'])
          # PINTURA-04: a new id enters at the front (at most 6 per mode); a known one
          # keeps its slot, so the strip square and key 1–6 always mean the same material.
          list=recent[options['mode']] || []
          recent=recent.merge(options['mode']=>list.include?(options['catalogId']) ? list : ([options['catalogId']]+list).first(RECENT_MATERIALS_MAX))
        end
      end
      settings['lastMaterials']=last unless last.empty?
      settings['recentMaterials']=recent unless recent.empty?
      write_smart_settings(settings)
    end
    def write_smart_settings(settings)
      bytes=JSON.generate('schema'=>2,'settings'=>settings)
      raise ExportError,'Preferencias de paleta demasiado grandes.' if bytes.bytesize>4096
      Sketchup.write_default('PlanosSanto',SMART_SETTINGS_KEY,SMART_SETTINGS_PREFIX+Base64.strict_encode64(bytes))
    rescue StandardError, SyntaxError => error
      warn("Planos Santo: no se pudo recordar la paleta: #{error.class}")
    end

    def validate_smart_options(options)
      valid=options.is_a?(Hash) && options['confirmed']==true && %w[sheet edge remove_edge replace].include?(options['mode']) &&
        %w[front back both].include?(options['side']) && %w[all unique].include?(options['scope']) &&
        options['axes'].is_a?(Array) && options['axes'].length==2 && options['axes'].uniq.length==2 && options['axes'].all? { |axis| axis.is_a?(Integer) && (0..2).include?(axis) }
      raise ExportError,'Elegí modo, superficie, alcance y ejes; activá explícitamente la herramienta.' unless valid
      # Punto 26: the chosen scope carries its own authorization when absent.
      options=options.merge('allowShared'=>options['scope']=='all') unless options.key?('allowShared')
      if options['immediate']==true || options['immediatePiece']==true
        scoped=(options['scope']=='unique' && options['allowShared']!=true) || (options['scope']=='all' && options['allowShared']==true)
        raise ExportError,'No se puede pintar esta instancia con seguridad.' unless scoped && options['side']=='both' && options['batch']!=true
      end
      raise ExportError,'Elegí 1, 2 opuestos o 4 cantos.' if options.key?('edgeCount') && !(options['edgeCount'].is_a?(Integer) && [1,2,4].include?(options['edgeCount']))
      raise ExportError,'Elegí pieza o cara.' if options.key?('paintScope') && !%w[piece face].include?(options['paintScope'])
      %w[allowShared batch immediate immediatePiece unpaint].each do |key|
        raise ExportError,'Configuración de pintado inválida.' if options.key?(key) && ![true,false].include?(options[key])
      end
      if options['unpaint']==true
        raise ExportError,'Despintar es solo del pincel, sin material.' unless options['immediate']==true && %w[sheet edge].include?(options['mode']) && [options['catalogId'],options['materialUuid']].all? { |value| value.to_s.empty? }
      end
      JSON.parse(JSON.generate(options))
    end

    # Tab in the immediate Tool: last catalog material of the destination mode,
    # resolved to this model's UUID without installing. nil when none is known.
    def smart_switch_mode(mode)
      raise ExportError,'Modo rápido inválido.' unless %w[sheet edge].include?(mode)
      last=(smart_settings['lastMaterials'] || {})[mode]
      return nil if last.to_s.empty?
      options,=smart_quick_options({'mode'=>mode,'catalogId'=>last},install:false)
      remember_smart_settings(options);@quick_options=options
      options
    end

    # QA integración (Hito 7 × Hito 2): an archived item leaves the paint palette
    # unless this model already uses it. A broken archive index never hides the palette.
    def without_archived(catalog,visuals)
      archived=begin
        management_library.archived_ids
      rescue StandardError => error
        warn("Planos Santo: no se pudo leer el índice de fichas archivadas: #{error.class}")
        []
      end
      return catalog if archived.empty? || !catalog['items'].is_a?(Array)
      used=(visuals['materials'] || []).filter_map { |material| material.is_a?(Hash) ? material.dig('binding','catalogId') : nil }
      catalog.merge('items'=>catalog['items'].reject { |item| archived.include?(item['id']) && !used.include?(item['id']) })
    end

    # Hito 7 (PINTURA-04/07): material chosen from the view (recents strip or
    # eyedropper). Same validation as the palette, but never installs.
    # PINTURA-14: the palette shows the model's real X-ray state even without a Tool.
    def smart_view_state
      state=smart_state
      return state if state.key?('transparency') || !@model.respond_to?(:rendering_options)
      value=@model.rendering_options['ModelTransparency']
      [true,false].include?(value) ? state.merge('transparency'=>value) : state
    rescue StandardError
      state
    end

    def edge_bands
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      EdgeBands.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory)
    end

    def smart_select_material(catalog_id,mode)
      raise ExportError,'Modo rápido inválido.' unless %w[sheet edge].include?(mode)
      raise ExportError,'Elegí un material de la paleta.' unless catalog_id.is_a?(String) && !catalog_id.empty?
      options,=smart_quick_options({'mode'=>mode,'catalogId'=>catalog_id},install:false)
      remember_smart_settings(options);@quick_options=options
      options
    end

    # Pintura en vista: a session for the active model without scanning. If the
    # operator moved to another model, the brush follows it (the guide editor is
    # told its analysis is out of date) unless that guide has unsaved edits.
    def ensure_paint_context!
      observe_context
      model=Sketchup.active_model
      raise ExportError,'Abrí un modelo antes de pintar.' unless model
      moved=@session && (@context_invalid || !model.equal?(@model))
      if @session.nil? || moved
        raise ExportError,'Cambió el modelo activo y la guía tiene cambios sin guardar. Guardala o descartala antes de pintar en este modelo.' if moved && @dirty
        @model=model;@context_invalid=false;@session=NativeSession.new(@model)
        if moved
          @naming=nil;@paint=nil
          emit_to(@dialog,'planos-santo-document-invalidated',{'scanRequired'=>true}) if @dialog
        end
      end
      watch_model!
    end

    def paint_status(text)
      Sketchup.status_text=text if Sketchup.respond_to?(:status_text=)
    rescue StandardError
      nil
    end

    # The last material of the mode when it is ready in this model (never
    # installs); otherwise the brush starts without material: 0.9.3, unpainting
    # when there was never one, asking to choose when the last one is not here.
    def paint_in_view_options(action)
      remembered=smart_settings
      if action=='remove_edge'
        options,=smart_quick_options(remembered.reject { |key,_| %w[scope catalogId].include?(key) }.merge('mode'=>'remove_edge'),install:false) # Hash#except is Ruby 3.0; SketchUp 2022 has 2.7
        return options
      end
      data={'mode'=>action}
      data['edgeCount']=remembered['edgeCount'] if action=='edge' && [1,2,4].include?(remembered['edgeCount'])
      last=(remembered['lastMaterials'] || {})[action]
      last=remembered['catalogId'] if last.to_s.empty? && remembered['mode']==action
      unless last.to_s.empty?
        begin
          options,=smart_quick_options(data.merge('catalogId'=>last),install:false)
          return options
        rescue ExportError
          nil # not ready in this model: chosen again in the view
        end
      end
      options,=smart_quick_options(data.merge('unpaint'=>last.to_s.empty?),install:false,allow_empty:true)
      options
    end

    # Library materials of the mode that the brush can use: ready (bound in this
    # model) first, then installable ones. Archived items stay out unless used here.
    # all: la lista entera, con los del proyecto marcados y primero (0.8.62, menú de cantos de Muebles).
    def smart_swatches(mode,all:false)
      return [] unless %w[sheet edge].include?(mode)
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      natives=@model.respond_to?(:materials) ? @model.materials.to_a : []
      by_uuid={};used=[]
      natives.each do |material|
        binding=MaterialResolver.observe_binding(material)['binding']
        next unless binding
        by_uuid[binding['uuid']]=material;used << {'binding'=>{'catalogId'=>binding['catalogId']}}
      end
      catalog=without_archived(CatalogStore.new(directory:directory).read,{'materials'=>used})
      states=paint_materials.states
      rows=(catalog['items'] || []).filter_map do |item|
        next unless item.is_a?(Hash) && item['kind']==mode
        state=states[item['id']]
        next unless state.is_a?(Hash) && %w[ready installable].include?(state['state'])
        ready=state['state']=='ready'
        native=ready && by_uuid[state['materialUuid'].to_s]
        color=native && native.respond_to?(:color) && native.color
        rgb=color && (color.respond_to?(:red) ? [color.red,color.green,color.blue] : color.to_a.first(3))
        {'catalogId'=>item['id'],'materialUuid'=>ready ? state['materialUuid'].to_s : '','name'=>item['name'].to_s,
         'color'=>rgb.is_a?(Array) && rgb.length==3 ? rgb.map { |value| value.to_i.clamp(0,255) } : nil,'state'=>state['state']}
      end
      # 0.8.33: once the SKP has chosen its materials, the strip shows ONLY those of this mode. A SKP that never
      # chose, or a project with none of this mode, keeps the whole library (the strip is the only chooser here).
      project=project_swatch_ids(catalog)
      mine=project.empty? ? [] : rows.select { |row| project.include?(row['catalogId']) }
      return rows.map { |row| project.include?(row['catalogId']) ? row.merge('project'=>true) : row }.sort_by { |row| row['name'].downcase } if all
      (mine.empty? ? rows : mine.map { |row| row.merge('project'=>true) }).sort_by { |row| [row['state']=='ready' ? 0 : 1,row['name'].downcase] }
    rescue StandardError => error
      warn("Planos Santo: no se pudieron leer las muestras de la vista: #{error.class}")
      []
    end

    # The fichas chosen for this SKP in Materiales (validated against the library); [] when none.
    def project_swatch_ids(catalog)
      existing=(catalog['items'] || []).filter_map { |item| item.is_a?(Hash) && item['id'] }
      project_materials.read(existing)['ids']
    end

    # A swatch click is the explicit choice: installs in this model when needed
    # (Hito 1 auto-install), without opening any window.
    def smart_pick_material(catalog_id,mode)
      raise ExportError,'Modo rápido inválido.' unless %w[sheet edge].include?(mode)
      raise ExportError,'Elegí un material.' unless catalog_id.is_a?(String) && !catalog_id.empty?
      options,prepared=without_model_watch { smart_quick_options({'mode'=>mode,'catalogId'=>catalog_id},install:true) }
      remember_smart_settings(options);@quick_options=options
      notify_material_library_changed('paint_install') if prepared && prepared['installed']
      options
    end

    # SketchUp's Materials tray: a material bound to a library item becomes the
    # brush material (switching to its mode); anything else explains why not.
    def smart_native_material(material)
      name=(material.respond_to?(:display_name) ? material.display_name : material.name).to_s
      observed=MaterialResolver.observe_binding(material)
      binding=observed['binding']
      # 0.8.17: a tray material not linked yet links itself (same rules as opening
      # Materiales: own attribute, unique name, repaired link) before giving up.
      unless observed['status']=='valid' && binding.is_a?(Hash) && binding['catalogId'].is_a?(String)
        begin
          directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
          # RB-06: solo el material elegido en la bandeja, no todos los del modelo.
          linked=MaterialLibrary.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory).auto_link!(material:material)
          if linked['changed'].to_i>0
            notify_material_library_changed('auto_link')
            observed=MaterialResolver.observe_binding(material);binding=observed['binding']
          end
        rescue StandardError => error
          # A failed automatic link never breaks the brush: the reason below explains it.
          warn("Planos Santo: vinculación automática desde la bandeja: #{error.class}: #{error.message}") unless error.is_a?(ExportError)
        end
      end
      unless observed['status']=='valid' && binding.is_a?(Hash) && binding['catalogId'].is_a?(String)
        raise ExportError,"«#{name}» tiene un vínculo dañado con la biblioteca; revisalo en Materiales." if observed['status']=='invalid'
        raise ExportError,"«#{name}» no está en la biblioteca de Planos Santo; elegí una muestra de la tira o agregalo en Materiales."
      end
      mode=binding['kind']
      raise ExportError,"«#{name}» no es una placa ni un canto." unless %w[sheet edge].include?(mode)
      smart_select_material(binding['catalogId'],mode)
    end

    # Recents strip: remembered ids of the mode that are ready in THIS model, with
    # the catalog name and the native colour [r,g,b]. Never installs; a failing
    # item is skipped so one broken entry never hides the others.
    # 0.8.41: the library fichas the brush names in its tooltip («Roble · 18 mm · SKU»).
    # Read with the recents (activate, options, mode/material changes), never on hover.
    def smart_fichas
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      (CatalogStore.new(directory:directory).read['items'] || []).each_with_object({}) do |item,all|
        next unless item.is_a?(Hash) && item['id'].is_a?(String) && %w[sheet edge].include?(item['kind'])
        all[item['id']]=item.slice('name','kind','sku','thicknessMm','thicknessesMm','widthMm','widthsMm')
      end
    rescue StandardError => error
      warn("Planos Santo: no se pudieron leer las fichas para el pincel: #{error.class}")
      {}
    end

    def smart_recent_materials(mode)
      return [] unless %w[sheet edge].include?(mode)
      ids=(smart_settings['recentMaterials'] || {})[mode] || []
      return [] if ids.empty?
      directory=ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      service=paint_materials;items=CatalogStore.new(directory:directory).read['items'] || []
      natives=@model.respond_to?(:materials) ? @model.materials.to_a : []
      ids.filter_map do |id|
        state=service.state(id)
        next unless state.is_a?(Hash) && state['state']=='ready' && !state['materialUuid'].to_s.empty?
        item=items.find { |row| row['id']==id && row['kind']==mode }
        next unless item
        native=natives.find { |material| MaterialResolver.observe_binding(material).dig('binding','uuid')==state['materialUuid'] }
        next unless native && native.respond_to?(:color) && native.color
        color=native.color;rgb=color.respond_to?(:red) ? [color.red,color.green,color.blue] : color.to_a.first(3)
        next unless rgb.length==3 && rgb.all? { |value| value.is_a?(Numeric) }
        {'catalogId'=>id,'materialUuid'=>state['materialUuid'].to_s,'name'=>item['name'].to_s,'color'=>rgb.map { |value| value.to_i.clamp(0,255) }}
      rescue StandardError
        nil
      end
    rescue StandardError => error
      warn("Planos Santo: no se pudieron leer los materiales recientes: #{error.class}")
      []
    end

    # One click-time log per process; its folder is the Planos Santo data folder.
    def smart_timing
      @smart_timing ||= PaintTimingLog.new(directory:begin
        ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
      rescue StandardError
        nil # memory only; diagnostics must never fail because of the log
      end)
    end

    def smart_event(event)
      @smart_state=(@smart_state || {}).merge(event)
      if event['changed']==true
        @smart_changed=true
        @session=NativeSession.new(@model)
        @naming=nil
        @paint=nil
        # QA integración: the Tool commits outside handle(), so ModelWatch sees
        # it. Mark the own write now: the debounced check then skips the walk
        # and the banner says «Pintaste…», not «El modelo cambió en SketchUp».
        mark_stale('paint') unless @analysis_stale && @analysis_reason=='paint'
      end
      begin
      [@dialog,@palette_dialog].compact.uniq.each { |window| emit_to(window,'planos-santo-smart-paint',smart_state) }
      emit_to(@dialog,'planos-santo-document-invalidated',{'scanRequired'=>true}) if event['changed']==true
      rescue StandardError => error
        warn("Planos Santo: no se pudo actualizar la paleta: #{error.class}")
      end
    end

    # in_view: the toolbar brush never waits for the guide to be saved.
    # 0.8.17 (cortes): nor for open library/order edits while it only paints
    # with a material already in the model (the guard runs on every mouse move,
    # so an unsaved library edit froze the brush). Installing a material from
    # the strip (install:true) writes the library and still waits for them.
    def tool_guard!(generation,in_view=false,install:false)
      raise ExportError,'La herramienta se canceló. Volvé a activarla desde la paleta.' unless generation==(@tool_generation || 0)
      active!
      return clean_for_paint! unless in_view
      raise ExportError,'Guardá los cambios de la biblioteca antes de instalar un material.' if install && @workshop_dirty
    end

    # The immediate brush (toolbar or palette) is painting right now.
    def brush_running?
      smart_state['active']==true && @smart_tool.respond_to?(:immediate?) && @smart_tool.immediate? && !(defined?(PieceHighlightTool) && @smart_tool.is_a?(PieceHighlightTool))
    rescue StandardError
      false
    end

    def in_view_brush?
      @smart_in_view==true && brush_running?
    end

    # Actions that write the model or the library: the brush stops by itself
    # (0.8.17). Read-only ones (generate, pdf, names_preview) keep it painting,
    # so the automatic refresh of the guides after a click never stops it.
    BRUSH_STOPPING_ACTIONS=%w[material_photo_pick material_photo_create material_photo_install skm_preview skm_commit skm_install
      save names_apply catalog_save catalog_add catalog_import catalog_import_model catalog_bind catalog_install order_save
      order_export paint_preview paint_apply].freeze
    def stop_brush_for!(action)
      return nil unless @smart_state && @smart_state['active'] && !%w[highlight hardware].include?(@smart_state['mode'])
      result=stop_smart_tool
      paint_status('Pintura detenida para continuar con lo que pediste. Volvé a tocar Pintar cuando quieras.')
      warn("Planos Santo: pincel detenido automáticamente para #{action}.") if $VERBOSE
      result
    end

    def stop_smart_tool(refresh:true)
      tool=@smart_tool
      @smart_tool=nil;@smart_in_view=false
      if tool
        tool.stop
        @model.select_tool(nil) if @model && Sketchup.active_model.equal?(@model)
      end
      @tool_generation=(@tool_generation || 0)+1
      @smart_state=(@smart_state || {}).merge('active'=>false,'queuedCount'=>0,'hover'=>nil,'sample'=>nil)
      # ARQ-02: never rescan here. The session was already invalidated by the
      # change; the editor shows "Análisis desactualizado · Reanalizar".
      stale=refresh && @smart_changed
      @smart_changed=false if stale
      result={'toolState'=>smart_state}
      if stale
        result['stale']=true
        mark_stale('paint')
      end
      result
    end

    # --- Hito 7: gestión de materiales (bloque aislado del dispatch) ----------
    # Duplicate/archive/package/texture/OCL-sync/focus. Never paints or touches
    # the smart paint tool; mutations are refused while it is active.
    MATERIAL_MANAGEMENT_ACTIONS=%w[material_extras material_duplicate material_archive
      material_package_export material_package_preview material_package_commit material_package_cancel
      material_texture_preview material_texture_apply material_ocl_sync material_link_resolve material_link_auto material_model_preview material_model_commit material_model_cancel material_change_preview material_change_apply viewport_focus library_recovery library_restore].freeze
    MATERIAL_MANAGEMENT_READONLY=%w[library_recovery material_change_preview material_extras material_package_cancel material_model_preview material_model_cancel viewport_focus].freeze
    def material_management_directory
      ENV['PLANOS_SANTO_DATA_DIR'] || CatalogStore.default_directory
    end
    def management_library
      directory=material_management_directory
      MaterialLibrary.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory)
    end
    def material_package
      directory=material_management_directory
      catalog=CatalogStore.new(directory:directory)
      @material_package ||= MaterialPackage.new(library:MaterialLibrary.new(@model,catalog:catalog,directory:directory),catalog:catalog,directory:directory)
    end
    def material_management(action,data)
      raise ExportError,'Datos de la acción inválidos.' unless data.is_a?(Hash)
      stop_brush_for!(action) unless MATERIAL_MANAGEMENT_READONLY.include?(action)
      case action
      # 0.8.54: sin active!: una biblioteca dañada se restaura aunque Materiales no abra o no haya modelo analizado.
      when 'library_recovery' then LibraryRecovery.new(material_management_directory).status
      when 'library_restore' then LibraryRecovery.new(material_management_directory).restore(data)
      when 'viewport_focus'
        # Best effort (MATERIALES-19): Sketchup.focus exists only in recent APIs.
        if defined?(Sketchup) && Sketchup.respond_to?(:focus)
          Sketchup.focus
          {'focused'=>true,'method'=>'Sketchup.focus'}
        else
          {'focused'=>false,'method'=>'unsupported'}
        end
      when 'material_model_preview'
        active!
        model_material_catalog.preview(data['materialId'])
      when 'material_model_commit'
        active!;clean_for_link!
        raise ExportError,'Volvé a abrir la ficha del material.' unless @model_material_catalog
        refresh_after_material_change(@model_material_catalog.commit(data))
      when 'material_model_cancel'
        @model_material_catalog&.cancel(data['token'])
        {'cancelled'=>true}
      when 'material_extras'
        active!
        management_library.extras
      when 'material_duplicate'
        active!;clean_for_paint!
        management_library.duplicate(data)
      when 'material_archive'
        active!;clean_for_paint!
        management_library.archive_items(data)
      when 'material_package_export'
        active!
        ids=data['catalogIds']
        raise ExportError,'Selección de fichas inválida.' unless ids.nil? || ids.is_a?(Array)
        target=with_user_dialog { export_path('Exportar paquete de materiales','PlanosSanto-materiales.zip','.zip') }
        return {'cancelled'=>true} unless target
        material_package.export(target,catalog_ids:ids,include_archived:data['includeArchived']==true)
      when 'material_package_preview'
        active!;clean_for_paint!
        path=with_user_dialog { UI.openpanel('Importar paquete de materiales',nil,'Paquete de materiales ZIP|*.zip||') }
        return {'cancelled'=>true} unless path
        active!
        @material_package=nil
        material_package.preview(path)
      when 'material_package_commit'
        active!;clean_for_paint!
        raise ExportError,'Elegí primero un paquete para revisar.' unless @material_package
        result=material_package.commit(data['token'],data['selectedIds'],data['revision'],confirmed:data['confirmed']==true,renames:data.fetch('renames',{}))
        @material_package=nil
        result
      when 'material_ocl_sync'
        active!
        clean_for_paint! unless data['dryRun']==true
        result=management_library.ocl_sync(data)
        result['changed'].to_i>0 ? refresh_after_material_change(result) : result
      when 'material_link_resolve'
        # 0.8.17: the one click left for a real ambiguity (two fichas with the same name).
        active!;clean_for_link!
        refresh_after_material_change(management_library.resolve_link(data))
      when 'material_link_auto'
        # RB-06 (0.8.46): «Vincular» en Materiales. Una operación de Deshacer, solo si algo cambia.
        active!;clean_for_link!
        refresh_after_material_change(management_library.auto_link!)
      when 'material_change_preview'
        # 0.8.56: «Cambiar por otro…» de Materiales. Mirar no escribe; una guía sin guardar no frena, como al vincular.
        active!
        directory=material_management_directory
        @material_change=MaterialChange.new(@model,catalog:CatalogStore.new(directory:directory),directory:directory)
        @material_change.preview(data)
      when 'material_change_apply'
        active!;clean_for_link!
        raise ExportError,'Revisá de nuevo el cambio antes de aplicarlo.' unless @material_change
        change=@material_change;@material_change=nil
        refresh_after_material_change(change.apply(data))
      when 'material_texture_preview'
        active!
        photo_material.texture_preview(data)
      when 'material_texture_apply'
        active!;clean_for_paint!
        refresh_after_material_change(photo_material.texture_apply(data))
      when 'material_package_cancel'
        @material_package&.cancel
        @material_package=nil
        {'cancelled'=>true}
      else
        raise ExportError,'Acción de materiales no disponible.'
      end
    end

    def clean_for_paint!
      raise ExportError,'Guardá los cambios de la guía antes de pintar o vincular materiales.' if @dirty
      clean_for_link!
    end

    # 0.8.49: crear la ficha de un material del modelo y vincularlo no esperan a que se guarde la guía. Solo escriben el
    # vínculo en el material (una operación de Deshacer): ni caras ni guía. @dirty no se toca, y el análisis vencido
    # (refresh_after_material_change) hace que la ventana relea el modelo conservando lo editado. Pintar sigue frenando.
    def clean_for_link!
      raise ExportError,'Guardá los cambios de la biblioteca antes de pintar o vincular materiales.' if @workshop_dirty
    end

    # ARQ-02: a material write invalidates the analysis instead of rescanning.
    def refresh_after_material_change(result)
      return result if result['noChanges']==true
      @naming=nil
      @paint=nil
      @session=NativeSession.new(@model)
      mark_stale('material')
      result.merge('stale'=>true)
    end

    ANALYSIS_REASONS={
      'paint'=>'Pintaste desde Planos Santo.','material'=>'Cambió un material del modelo.',
      'names'=>'Se aplicaron nombres en SketchUp.','model'=>'El modelo cambió en SketchUp (edición, Deshacer o Rehacer).'
    }.freeze

    def analysis_state
      {'stale'=>@analysis_stale==true,'reason'=>@analysis_stale ? ANALYSIS_REASONS[@analysis_reason] : nil,'source'=>@analysis_reason}
    end

    # Only an editor that analyzed this model shows the banner.
    def mark_stale(reason)
      @shown_context=nil if reason=='model'
      return unless @analysis_session
      @analysis_stale=true;@analysis_reason=reason
      publish_analysis_state
    end

    def mark_fresh!
      @analysis_session=@session;@analysis_stale=false;@analysis_reason=nil
      @analysis_fingerprint=safe_fingerprint
    end

    def forget_analysis!
      @analysis_session=nil;@analysis_fingerprint=nil;@analysis_stale=false;@analysis_reason=nil
    end

    # Own writes that keep the analysis valid (saving the guide) re-baseline.
    def rebaseline_analysis!
      @analysis_fingerprint=safe_fingerprint if @analysis_session && @analysis_session.equal?(@session) && !@analysis_stale
    end

    # Runs from the debounced timer, never from an observer callback.
    # undo: the change includes a Deshacer/Rehacer (or the model may have changed while it was not observed).
    def check_analysis(undo: true)
      return unless @analysis_session && @dialog
      path=@model.respond_to?(:active_path) ? @model.active_path : nil
      if @shown_context && shown_context?(path.respond_to?(:to_a) ? path.to_a : [])
        return if @shown_context[:fingerprint] && safe_fingerprint==@shown_context[:fingerprint]
        return mark_stale('model')
      end
      # No baseline (fingerprint failed at scan): be conservative on any change.
      return mark_stale('model') unless @analysis_fingerprint || @analysis_stale
      # 0.8.47: every early exit while already stale still tells the window that the model changed again. After
      # failed automatic readings that is what makes it try once more (e.g. the geometry over the limit was erased).
      return publish_analysis_state unless @analysis_fingerprint
      # Already stale and the analyzed session was replaced (own write): it can
      # only become fresh by reanalyzing, so skip the walk (painting bursts).
      return publish_analysis_state if @analysis_stale && !@analysis_session.equal?(@session)
      # 0.8.46 (RB-10): already stale, only Deshacer/Rehacer can bring the model back to the analyzed state: a
      # plain commit (each Mover, each pintada) no longer walks the whole model. Staying stale is the safe side.
      return publish_analysis_state if @analysis_stale && !undo
      current=safe_fingerprint
      return (publish_analysis_state if @analysis_stale) unless current
      if current!=@analysis_fingerprint
        @analysis_stale ? publish_analysis_state : mark_stale('model')
      elsif @analysis_stale && @analysis_session.equal?(@session)
        # Undo back to the analyzed state with the same session: fresh again.
        @analysis_stale=false;@analysis_reason=nil
        publish_analysis_state
      end
    end

    def safe_fingerprint
      started=Process.clock_gettime(Process::CLOCK_MONOTONIC)
      result=ModelWatch.fingerprint(@model)
      # RB-10: the next debounced check waits in proportion to what this walk took.
      @model_watch.cost=Process.clock_gettime(Process::CLOCK_MONOTONIC)-started if @model_watch.respond_to?(:cost=)
      result
    rescue StandardError => error
      warn("Planos Santo: no se pudo calcular la huella del modelo: #{error.class}")
      nil
    end

    def publish_analysis_state
      emit_to(@dialog,'planos-santo-analysis-state',analysis_state)
    rescue StandardError => error
      warn("Planos Santo: no se pudo avisar el estado del análisis: #{error.class}")
    end

    def read_materials
      active!
      OclReader.capture(@model)
    rescue P1Diagnostics::LimitError, ArgumentError => error
      raise ExportError, error.message
    end

    def save_pdf(encoded,name=nil)
      raise ExportError, 'PDF demasiado grande.' unless encoded.is_a?(String) && encoded.bytesize <= 40 * 1024 * 1024
      bytes = Base64.strict_decode64(encoded)
      raise ExportError, 'El documento PDF no es válido.' unless bytes.start_with?('%PDF-') && bytes.byteslice([bytes.bytesize - 1024, 0].max, 1024).to_s.include?('%%EOF') && bytes.bytesize <= 30 * 1024 * 1024
      # RB-15: si el nombre tipeado no traía «.pdf» y «plano.pdf» ya existe, pregunta antes de reemplazarlo.
      target = with_user_dialog { export_path('Exportar guías PDF A4', self.class.pdf_file_name(name), '.pdf') }
      return { 'cancelled' => true } unless target
      LocalFiles.write_atomic(bytes, target, '.pdf')
      { 'path' => target, 'bytes' => bytes.bytesize }
    end
  end

  unless file_loaded?(__FILE__)
    @offline_controller = OfflineController.new
    @offline_controller.observe_context
    QuickToolbar.install(@offline_controller)
    file_loaded(__FILE__)
  end
end
