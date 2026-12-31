# frozen_string_literal: true
require 'json'
require 'time'
require 'fileutils'
require_relative 'hardware_model'
require_relative 'native_paint'

module PlanosSanto
  # Public SketchUp Tool. Hover, picking and queued selection never write model
  # state. Only the service executes one confirmed, reversible operation.
  # Hover-time aptitude (PINTURA-08): geometry is evaluated once per definition,
  # transaction generation, mode, edge count, physical scale and pointed side.
  # It never writes, never reads the catalog and never hashes files.
  class PaintVerdict
    attr_reader :calls,:native
    def initialize(native);@native=native;@cache={};@calls=0;end
    def available?;!@native.nil?;end
    def node_for(target)
      instances=target['_instances'];{'_entity'=>instances.last,'_parents'=>instances[0...-1],'id'=>target['pieceId']}
    end
    def scales(instances)
      m=(@native.respond_to?(:world) ? @native.world(instances) : OpenContext.product(instances)).to_a
      [m[0,3],m[4,3],m[8,3]].map { |axis| Math.sqrt(axis.sum { |v| v*v }).round(3) }
    end
    NO_SHEET='Canto sin placa: pintá primero la placa de esta pieza.'
    LOCKED='La pieza o un contenedor está bloqueado.'
    def inherited(instances);instances.reverse.find { |entity| entity.respond_to?(:material) && entity.material }&.material;end
    def for(target,mode:,edge_count:,generation:)
      instances=target['_instances'];entity=instances.last
      return {'ok'=>false,'reason'=>LOCKED,'expandedFaceIds'=>[],'faces'=>[]} if instances.any? { |e| e.respond_to?(:locked?) && e.locked? }
      inherited=mode=='edge' ? inherited(instances) : nil
      key=[entity.definition.guid.to_s,generation,mode,edge_count,scales(instances),mode=='sheet' ? nil : target['faceIds'].first,inherited&.object_id]
      @cache.clear if @cache.length>500
      @frames={} unless @frames_generation==generation
      @frames_generation=generation
      @cache[key] ||= compute(node_for(target),target['_face'],mode,edge_count,inherited)
    end
    # 0.8.53: the sides «Pintar pieza» also repaints (NativePaint#matching_sides),
    # with the verdict's broad faces. copies: the paths the click changes; uuid:
    # the material it applies. Cached apart: what each copy inherits counts here.
    def sides(target,verdict,copies:,generation:,uuid:)
      bases=copies.map { |path| inherited(path) }.uniq
      key=[:sides,target['_instances'].last.definition.guid.to_s,generation,verdict['axes'],bases.map(&:object_id),uuid]
      @cache[key] ||= @native.matching_sides(node_for(target),verdict['faces'],bases,uuid).map(&:first).uniq
    end
    def sheet?(material)
      material && defined?(MaterialResolver) && MaterialResolver.observe_binding(material).dig('binding','kind')=='sheet'
    end
    def compute(node,face,mode,count,inherited)
      @calls+=1
      axes=@native.automatic_axes(node);memo=@frames ||= {}
      faces=@native.expanded_faces(node,[face],mode=='sheet' ? {'mode'=>'sheet','axes'=>axes,'paintScope'=>'piece',memo:memo} : {'mode'=>mode,'axes'=>axes,'edgeCount'=>count,memo:memo})
      if mode=='edge'
        # F-PINT-B: an edge needs a recognized sheet on a broad face (own or inherited).
        broad=begin
          @native.expanded_faces(node,[face],{'mode'=>'sheet','axes'=>axes,'paintScope'=>'piece',memo:memo})
        rescue ExportError
          @native.faces(node)-faces
        end
        raise ExportError,NO_SHEET unless broad.any? { |f| sheet?(f.material || inherited) || sheet?(f.back_material || inherited) }
      end
      result={'ok'=>true,'reason'=>nil,'expandedFaceIds'=>faces.map { |f| @native.face_id(f) },'faces'=>faces,'axes'=>axes}
      result['thicknessMm']=thickness_mm(node,axes,memo) if mode=='sheet'
      result
    rescue ExportError=>error
      {'ok'=>false,'reason'=>error.message,'expandedFaceIds'=>[],'faces'=>[]}
    end
    # 0.8.43 (HER-13): the physical thickness of the piece in mm, from the frame
    # the sheet expansion already built (a memo hit: no extra geometry pass).
    # Cached with the verdict (per definition, generation and scale).
    def thickness_mm(node,axes,memo)
      return nil unless @native.respond_to?(:boundary_frame)
      frame=@native.boundary_frame(node,{'axes'=>axes,memo:memo})
      value=frame[:sizes] && frame[:sizes][frame[:thickness]]
      value.is_a?(Numeric) && value.finite? && value>0 ? value.to_f.round(2) : nil
    rescue StandardError
      nil
    end
  end

  # PINTURA-09: cost of each immediate click (hit + verdict + apply). A ring of
  # 200 entries in memory plus one JSONL line per click, rotated to .1 past 512 KB.
  class PaintTimingLog
    RING=200
    MAX_BYTES=512*1024
    attr_reader :entries
    def initialize(directory:);@directory=directory;@entries=[];end
    def path;@directory && File.join(@directory,'diagnostico','pincel-tiempos.jsonl');end
    def record(entry)
      @entries << entry;@entries.shift while @entries.length>RING
      write(entry);entry
    end
    def write(entry)
      return unless path
      FileUtils.mkdir_p(File.dirname(path))
      if File.file?(path) && File.size(path)>MAX_BYTES
        File.delete(path+'.1') if File.exist?(path+'.1')
        File.rename(path,path+'.1')
      end
      # RB-17: binario para que Windows no convierta el salto de línea ni la codificación.
      File.open(path,'ab') { |file| file.write(JSON.generate(entry)+"\n") }
    rescue StandardError=>error
      warn("Planos Santo pincel: no se pudo registrar el tiempo del clic (#{error.class}).")
    end
    def summary
      values=@entries.map { |entry| entry['ms'] }.compact.sort
      return {'count'=>0,'p50'=>nil,'p95'=>nil,'max'=>nil,'last'=>nil} if values.empty?
      rank=lambda { |p| values[[(p*values.length).ceil-1,0].max] }
      {'count'=>values.length,'p50'=>rank.call(0.5),'p95'=>rank.call(0.95),'max'=>values.last,'last'=>@entries.last}
    end
  end

  # Minimal ModelObserver: only counts transactions, never walks the model.
  class PaintGenerationObserver
    def initialize(&block);@bump=block;end
    def onTransactionCommit(_model);@bump.call;end
    def onTransactionUndo(_model);@bump.call;end
    def onTransactionRedo(_model);@bump.call;end
    def onTransactionAbort(_model);@bump.call;end
    def onTransactionEmpty(_model);@bump.call;end
  end
  # Pintura en vista: SketchUp's Materials tray -> brush material. Duck-typed
  # MaterialsObserver (SketchUp calls onMaterialSetCurrent on any object).
  class PaintMaterialsObserver
    def initialize(&block);@callback=block;end
    def onMaterialSetCurrent(_materials,material);@callback.call(material);end
  end

  # Copies of each definition in the model, rebuilt once per transaction
  # generation. Walks instances only (never faces) and never writes.
  # 0.8.42 (HER-05): the hardware Planos Santo draws (HardwareModel groups,
  # PlanosSantoHerrajes) is skipped with its contents, as the exporter does:
  # it is not a piece, so it is never «lo que falta pintar».
  class OccurrenceIndex
    def self.hardware?(entity)
      HardwareModel.group?(entity)
    rescue StandardError
      false
    end
    LIMIT=20000
    attr_reader :builds
    def initialize(model,limit:LIMIT);@model=model;@limit=limit;@builds=0;@truncated=false;end
    # Past the limit the index is partial: counts are a lower bound ("N+").
    def truncated?;@truncated;end
    def paths(definition,generation)
      build(generation) unless @paths && @generation==generation
      @paths[definition] || []
    end
    # F-PINT-C: every instance path of the generation, in model order.
    def all_paths(generation)
      build(generation) unless @paths && @generation==generation
      @paths.values.flatten(1)
    end
    def build(generation)
      @generation=generation;@builds+=1;@paths={}.compare_by_identity;@truncated=false;count=0
      walk=lambda do |entities,prefix|
        entities.each do |entity|
          next unless entity.is_a?(Sketchup::Group) || entity.is_a?(Sketchup::ComponentInstance)
          next if OccurrenceIndex.hardware?(entity)
          return @truncated=true if (count+=1)>@limit
          path=prefix+[entity];(@paths[entity.definition] ||= []) << path
          walk.call(entity.is_a?(Sketchup::Group) ? entity.entities : entity.definition.entities,path) if prefix.length<32
        end
      end
      walk.call(@model.entities,[])
    end
  end

  class SmartPaintTool
    SHIFT_MASK = Object.const_defined?(:CONSTRAIN_MODIFIER_MASK) ? Object.const_get(:CONSTRAIN_MODIFIER_MASK) : 4
    CTRL_MASK = Object.const_defined?(:COPY_MODIFIER_MASK) ? Object.const_get(:COPY_MODIFIER_MASK) : 8
    EDGE_COUNTS=[1,2,4].freeze
    attr_reader :queued_targets,:verdicts,:generation

    HOVER_INTERVAL=0.1
    # Hito 7 callbacks (nil = feature off): select_material.(catalog_id,'sheet'|'edge')
    # -> complete immediate options without installing (ExportError if not ready);
    # recents.(mode) -> up to 6 ready materials; eyedropper_key 'alt'|'shift'.
    # Pintura en vista (toolbar, no windows): swatches.(mode) -> library materials
    # usable for the mode (ready or installable); pick_material.(catalog_id,mode)
    # -> options, installing when needed (an explicit choice); native_material.(material)
    # -> options for a material chosen in SketchUp's Materials tray (ExportError if unusable).
    # fichas.() -> {catalogId=>{'name','kind','sku','thicknessMm','thicknessesMm',
    # 'widthMm','widthsMm'}}: the workshop library, read with the recents (never on hover) to name what a
    # face is painted with («Roble Santana · 18 mm»). nil -> SketchUp names.
    def initialize(model, service:, options:, on_event:, guard:, remember:nil, switch_mode:nil, clock:nil, timing:nil, select_material:nil, recents:nil, eyedropper_key:nil, swatches:nil, pick_material:nil, native_material:nil, fichas:nil)
      @model=model;@service=service;@on_event=on_event;@guard=guard;@remember=remember;@switch_mode=switch_mode;@timing=timing
      @clock=clock || lambda { Process.clock_gettime(Process::CLOCK_MONOTONIC) }
      @options=copy(options);@queued_targets=[];@queued_overlays={};@active=false;@generation=0
      @verdicts=PaintVerdict.new(service.respond_to?(:native) ? service.native : nil);@occurrences=OccurrenceIndex.new(model)
      @copy_triangles=[];@copy_outline=[]
      @select_material=select_material;@recents_source=recents;@recents=[];@eyedropper_key=self.class.eyedropper_key!(eyedropper_key || 'alt')
      @swatches_source=swatches;@pick_material=pick_material;@native_material=native_material;@strip_rows=[]
      @fichas_source=fichas;@fichas={};@outline=[]
      @unpaint_modes={};note_unpaint!
      @sampling=false;@depth=0;@stack_key=nil;@stack_count=1;@missing=false;@missing_state=nil;@hidden_by_tool=[]
    end
    COPY_DRAW_LIMIT=200
    def scope;@options['scope']=='all' && @options['allowShared']==true ? 'all' : 'unique';end
    # ---- 0.8.43 (HER-02): Ctrl+clic = «Todas las iguales», from the view.
    # The consent is the click itself: only the flags of THAT click count, it is
    # never stored in @options nor remembered (scope stays 'unique'). Holding
    # the key (onKeyDown/onKeyUp, or the mouse flags) only changes what the
    # hover, the tooltip and the highlight announce. COPY_MODIFIER_MASK is
    # SketchUp's copy modifier, as in Move and Paint Bucket: Ctrl on Windows,
    # Option on macOS. On macOS the eyedropper listens to the Alt/Option key
    # code too, so with the Alt eyedropper the gesture is off there (the
    # eyedropper wins, never paints) and the view does not advertise it; the
    # palette's «Todas las iguales» stays.
    def copies_codes
      codes=[Object.const_defined?(:COPY_MODIFIER_KEY) ? Object.const_get(:COPY_MODIFIER_KEY) : 17]
      codes << Object.const_get(:VK_CONTROL) if Object.const_defined?(:VK_CONTROL) && !mac?
      codes.uniq
    end
    def mac?;defined?(Sketchup) && Sketchup.respond_to?(:platform) && Sketchup.platform==:platform_osx;end
    def copies_gesture?;immediate? && !(mac? && @eyedropper_key=='alt' && @select_material);end
    def copies_key_label;mac? ? 'Opción' : 'Ctrl';end
    def copies_flag?(flags);copies_gesture? && flags.is_a?(Integer) && (flags & CTRL_MASK)!=0;end
    # What the next click would do: the palette's consent, this click's Ctrl, or the held Ctrl (hover only).
    def effective_scope
      return 'all' if scope=='all' || @click_all || (@copies_held && copies_gesture?)
      'unique'
    end
    # Same rule as the eyedropper (HER-18): once the mouse flags carried the
    # key, flags without it mean it was released (a lost keyUp never sticks).
    def copies_seen!(flags)
      return false unless flags.is_a?(Integer) && copies_gesture?
      was=@copies_held==true
      if (flags & CTRL_MASK)!=0
        @copies_flag_seen=true;@copies_held=true
      elsif @copies_flag_seen
        @copies_held=false
      end
      was!=(@copies_held==true)
    end
    def copies_held!(held,view)
      return false if held==(@copies_held==true)
      @copies_held=held
      rehover!(view)
      true
    end
    def rehover!(view)
      @hit_key=nil;@hover_sent_at=nil
      onMouseMove(nil,*@mouse,view) if @mouse && view
      status_text!
      invalidate(view)
    end
    def copies_of(target)
      @occurrences.paths(target['_instances'].last.definition,@generation)
    end
    # ---- 0.9.3 · «Sin material» despinta. Tres estados: con material, pinta; «Sin material» elegido a propósito
    # (`unpaint`), despinta; y falta elegir (o el elegido ya no está), que no hace nada y pide uno. Que el material
    # desaparezca solo nunca lleva a despintar. En cantos, sin material es «Quitar canto» (action_mode).
    UNPAINT={'sheet'=>'Sin material: el clic despinta la pieza.','edge'=>'Sin material: el clic saca el canto.'}.freeze
    ALREADY_BARE='Esta pieza ya está sin pintar.'.freeze
    INHERITS='Esta pieza toma el material de su grupo: no tiene pintura propia.'.freeze
    EDGE_ON_BOARD='Las caras grandes solo tienen un canto: este modo no lo saca.'.freeze
    CHOOSE_OR_CLEAR=' Elegí otro o «Sin material» para despintar.'.freeze
    def unpaint?;immediate? && @options['unpaint']==true && material_missing?;end
    def needs_material?;material_missing? && !unpaint?;end
    # El material elegido se borró del modelo (el servicio lo rechaza; esto solo lo dice antes).
    def material_lost?
      immediate? && %w[sheet edge].include?(@options['mode']) && !material_missing? && @model.respond_to?(:materials) && material_info.nil?
    end
    def action_mode;unpaint? && @options['mode']=='edge' ? 'remove_edge' : @options['mode'];end
    def clears_sheet?;unpaint? && @options['mode']=='sheet';end
    def note_unpaint!;@unpaint_modes[@options['mode']]=@options['unpaint']==true;end
    # Se quiso elegir un material y no se pudo: el próximo clic no puede despintar.
    def drop_unpaint!
      return false unless unpaint?
      @options.delete('unpaint');note_unpaint!;clear;true
    end
    def material_failed(error,fallback)
      dropped=drop_unpaint!;text=error.is_a?(ExportError) ? error.message : fallback
      dropped ? text+CHOOSE_OR_CLEAR : text
    end
    # Lo que sacaría el clic: el material propio de las caras grandes (nunca un canto) y los lados con la misma placa.
    def unpaint_verdict(target,verdict)
      own=verdict['faces'].flat_map { |face| [face.material,face.back_material] }.compact
      inherited=@verdicts.inherited(target['_instances'])
      if own.reject { |material| edge_band?(material) }.empty? && Array(verdict['sides']).empty?
        return verdict.merge('ok'=>false,'neutral'=>true,'reason'=>own.any? ? EDGE_ON_BOARD : inherited ? INHERITS : ALREADY_BARE)
      end
      @remains=inherited && material_row(inherited)['name']
      verdict
    end
    def edge_count;@options['mode']=='sheet' ? 1 : @options.fetch('edgeCount',1);end
    def verdict_for(target)
      @restore=nil;@finish=nil;@remains=nil
      return nil unless immediate? && @verdicts.available?
      refusal=refusal_for(target)
      return {'ok'=>false,'reason'=>refusal,'expandedFaceIds'=>[],'faces'=>[]} if refusal
      verdict=@verdicts.for(target,mode:action_mode,edge_count:edge_count,generation:@generation)
      return remove_edge_verdict(target,verdict) if action_mode=='remove_edge'
      return clears_sheet? ? verdict.merge('reason'=>verdict['reason'].to_s.sub('No se puede pintar','No se puede despintar')) : verdict unless @options['mode']=='sheet' && verdict['ok']
      copies=effective_scope=='all' ? copies_of(target) : [target['_instances']]
      sides=@verdicts.sides(target,verdict,copies:copies,generation:@generation,uuid:clears_sheet? ? :none : @options['materialUuid'])
      verdict=sides.empty? ? verdict : verdict.merge('sides'=>sides,'expandedFaceIds'=>verdict['expandedFaceIds']+sides.map { |face| @verdicts.native.face_id(face) })
      clears_sheet? ? unpaint_verdict(target,verdict) : verdict
    end
    # ---- 0.8.43 (HER-08): «Quitar canto» says what the click does. A side
    # without edge band is a neutral «nothing to do» (blocked cursor, no
    # write); with a band, the sheet it goes back to, resolved like
    # SmartPaint#sheet_for (the explicit sheet, else the only library sheet on
    # the piece, own or inherited). Read only, never the catalog; the cached
    # verdict is never modified (a new hash is returned).
    NO_EDGE='Este borde no tiene canto.'.freeze
    NOTHING_TO_REMOVE='No había canto para quitar.'.freeze
    def edge_band?(material)
      return false unless material
      @verdicts.native.respond_to?(:edge_material?) ? @verdicts.native.edge_material?(material) : MaterialResolver.observe_binding(material).dig('binding','kind')=='edge'
    rescue StandardError
      false
    end
    # 0.8.50: the border's own paint that is not an edge band nor a library
    # sheet (e.g. a material without ficha). It is named. 0.8.51: plain paint on
    # the ONE pointed border goes back to the sheet (one operation) when the
    # piece has a single library sheet; more borders, every copy or a material
    # that says it is something else are only named.
    def foreign_finish(face)
      material=face.material || face.back_material
      return nil if material.nil? || edge_band?(material)
      row=material_row(material)
      row && row['kind']!='sheet' ? row : nil
    end
    def no_edge_reason(face)
      row=foreign_finish(face)
      row ? "Pintado con «#{row['name']}», que no es un canto." : NO_EDGE
    end
    def finish_removable?(face)
      return false unless edge_count==1 && effective_scope=='unique' && @options['catalogId'].to_s.empty? && @options['materialUuid'].to_s.empty?
      native=@verdicts.native
      native.respond_to?(:loose_paint?) && foreign_finish(face) ? native.loose_paint?(face.material || face.back_material) : false
    rescue StandardError
      false
    end
    def remove_edge_verdict(target,verdict)
      return verdict unless verdict['ok']
      inherited=@verdicts.inherited(target['_instances'])
      banded=verdict['faces'].any? { |face| [face.material || inherited,face.back_material || inherited].any? { |material| edge_band?(material) } }
      finish=!banded && finish_removable?(target['_face'])
      nothing=verdict.merge('ok'=>false,'reason'=>no_edge_reason(target['_face']),'neutral'=>true)
      return nothing unless banded || finish
      if !@options['catalogId'].to_s.empty? || !@options['materialUuid'].to_s.empty?
        info=material_info
        @restore=info ? {'name'=>info['name'],'detail'=>info['detail'],'color'=>rgb_of(info['color']),'materialUuid'=>info['materialUuid']} : {'name'=>'la placa elegida'}
        return verdict
      end
      sheets=@verdicts.native.boards(@verdicts.node_for(target),inherited,'axes'=>verdict['axes'])
      return nothing if finish && sheets.length!=1
      if sheets.length==1
        @finish=nothing['reason'] if finish
        row=material_row(sheets.first) || {}
        @restore={'name'=>row['name'].to_s,'detail'=>row['detail'],'color'=>row['color'],'materialUuid'=>row['materialUuid']}
        return verdict
      end
      reason=if sheets.empty? then 'Esta pieza no tiene una placa de la biblioteca: el canto no tiene a qué volver. Pintá primero la placa.'
             else "Placa ambigua: esta pieza muestra #{sheets.length} placas distintas y no se sabe a cuál vuelve el canto. Pintala con una sola primero."
             end
      verdict.merge('ok'=>false,'reason'=>reason)
    end
    def neutral?;blocked? && @hover['verdict']['neutral']==true;end
    # 0.8.42 (HER-05/HER-06/HER-03): what the service would refuse anyway, told
    # on the hover in shop words. Cheap: the path, the piece's own entities and
    # the occurrence index of this generation; never geometry nor the catalog.
    HARDWARE='Esto es un herraje dibujado por Planos Santo, no una pieza.'.freeze
    NOT_LEAF='Esto tiene caras sueltas y piezas adentro: no es una pieza. Apuntá a una pieza de adentro o separá esas caras en una pieza propia.'.freeze
    def refusal_for(target)
      instances=target['_instances']
      return HARDWARE if instances.any? { |entity| OccurrenceIndex.hardware?(entity) }
      return NOT_LEAF if entities_for(instances.last).any? { |entity| instance?(entity) && !OccurrenceIndex.hardware?(entity) }
      return OpenContext::PIECE if OpenContext.piece_open?(@model,instances)
      return nil unless effective_scope=='unique'
      shared=shared_container(instances)
      return nil unless shared
      # 0.8.43 (HER-03): Ctrl+clic paints the shared definition, every copy.
      unless copies_gesture?
        return "Está dentro de «#{shared[:name]}» (#{copies_text(shared[:count])}): hacé único el módulo para #{clears_sheet? ? 'despintar' : 'pintar'} solo esta."
      end
      total=[copies_of(target).length,shared[:count]].max
      "Está dentro de «#{shared[:name]}» (#{copies_text(shared[:count])}): #{copies_key_label}+clic #{all_verb} #{total==shared[:count] ? "las #{total}" : "las #{total} iguales"}."
    end
    # 0.8.50: «Quitar canto» never says it paints.
    def all_verb;action_mode=='remove_edge' ? 'lo quita en' : clears_sheet? ? 'despinta' : 'pinta';end
    def copies_text(count);count==1 ? '1 copia' : "#{count} copias";end
    def entity_name(entity)
      name=entity.name.to_s
      name=entity.definition.name.to_s if name.empty? && entity.respond_to?(:definition)
      name.empty? ? 'un módulo sin nombre' : name
    end
    # HER-03/HER-04: the outermost container on the path that appears more than
    # once in the model (its copies share what is inside), how many times, and
    # in how many places the piece itself appears (nested copies multiply).
    def shared_container(instances)
      parents=instances[0...-1]
      return nil if parents.empty?
      counts=parents.map { |entity| @occurrences.paths(entity.definition,@generation).length }
      index=counts.index { |count| count>1 }
      index && {entity:parents[index],name:entity_name(parents[index]),count:counts[index],total:[counts.last,counts[index]].max}
    end
    def copy(value);JSON.parse(JSON.generate(value));end
    def immediate?;@options['immediate']==true || @options['immediatePiece']==true;end
    def observe!
      observe_materials!
      return if @observer || !@model.respond_to?(:add_observer)
      @observer=PaintGenerationObserver.new { @generation+=1 }
      @model.add_observer(@observer)
    rescue StandardError
      @observer=nil
    end
    def unobserve!
      unobserve_materials!
      return unless @observer
      @model.remove_observer(@observer) if @model.respond_to?(:remove_observer)
      @observer=nil # only once removed: a failed removal is retried, never leaked
    rescue StandardError
      nil
    end
    # Pintura en vista: SketchUp's Materials tray chooses the brush material.
    def observe_materials!
      return if @materials_observer || !@native_material || !@model.respond_to?(:materials)
      materials=@model.materials
      return unless materials.respond_to?(:add_observer)
      observer=PaintMaterialsObserver.new { |material| native_material_chosen(material) }
      @materials_observer=observer if materials.add_observer(observer)
    rescue StandardError
      @materials_observer=nil
    end
    def unobserve_materials!
      return unless @materials_observer
      materials=@model.materials
      materials.remove_observer(@materials_observer) if materials.respond_to?(:remove_observer)
      @materials_observer=nil
    rescue StandardError
      nil
    end
    def in_view?;!@swatches_source.nil?;end
    def material_missing?;%w[sheet edge].include?(@options['mode']) && @options['materialUuid'].to_s.empty?;end
    NO_MATERIAL='Elegí un material: clic en una muestra de la tira de abajo o en la bandeja Materiales de SketchUp. Para despintar, elegí «Sin material».'.freeze
    # 0.8.17 (cortes): choosing a material in SketchUp's Materials tray also
    # selects SketchUp's own Paint Bucket, which deactivates this Tool. The tray
    # choice is not «choosing another tool»: when it is a usable library material
    # the brush adopts it and selects itself again. TRAY_GRACE covers both orders
    # of SketchUp's callbacks (tray before or after the deactivation).
    TRAY_GRACE=1.5
    def tray_grace?
      !@stopped && @deactivated_at && @clock.call-@deactivated_at<=TRAY_GRACE
    end
    def native_material_chosen(material)
      return false unless @native_material && immediate? && material && (@active || tray_grace?)
      verify_guard!
      options=@native_material.call(material)
      raise ExportError,'No se pudo usar ese material para pintar.' unless options.is_a?(Hash) && %w[sheet edge].include?(options['mode'])
      adopt_options!(options)
      @tray_pick_at=@clock.call
      reselect! unless @active # the Paint Bucket already took over: come back
      name=(material.respond_to?(:display_name) ? material.display_name : material.name).to_s
      emit("Material activo: #{name} (bandeja Materiales). Hacé clic en una pieza.")
      invalidate(@model.active_view) if @model.respond_to?(:active_view)
      true
    rescue StandardError=>error
      emit('No se cambió el material.',error:material_failed(error,'No se pudo usar el material de la bandeja.'))
      false
    end
    # Selects this same Tool again on the next tick (never from inside a
    # SketchUp callback), unless it was stopped or the model changed meanwhile.
    def reselect!
      return false if @stopped || @reselect_scheduled || !@model.respond_to?(:select_tool)
      action=lambda do
        @reselect_scheduled=false
        next if @stopped || @active
        next if defined?(Sketchup) && Sketchup.respond_to?(:active_model) && !Sketchup.active_model.equal?(@model)
        @model.select_tool(self)
      end
      if defined?(UI) && UI.respond_to?(:start_timer)
        @reselect_scheduled=true;UI.start_timer(0,false) { action.call }
      else
        action.call
      end
      true
    rescue StandardError
      @reselect_scheduled=false;false
    end
    def activate
      @stopped=false;@deactivated_at=nil;@modifiers=0
      observe!
      @generation+=1 # transactions while inactive were not observed
      refresh_recents!
      @active=true
      return emit(UNPAINT[@options['mode']]+' Escape termina.') if unpaint?
      return emit(NO_MATERIAL) if immediate? && in_view? && material_missing?
      emit(immediate? ? 'Hacé clic en una pieza para pintar. Escape termina.' : 'Elegí una cara. Mayús agrega caras; Enter aplica la selección. Esc cancela.')
    end
    def deactivate(view)
      @deactivated_at=@clock.call
      tray=!@stopped && @tray_pick_at && @deactivated_at-@tray_pick_at<=TRAY_GRACE
      # In the view the tray observer outlives the deactivation for TRAY_GRACE, so
      # a tray choice that arrives after SketchUp's tool switch is still seen.
      keep=in_view? && !@stopped && @materials_observer && defined?(UI) && UI.respond_to?(:start_timer)
      if keep
        @model.remove_observer(@observer) if @observer && @model.respond_to?(:remove_observer)
        @observer=nil
        UI.start_timer(TRAY_GRACE,false) { (unobserve_materials!;restore_transparency!) unless @active }
      else
        unobserve!
        restore_transparency! unless tray
      end
      stop_sampling;@copies_held=false;@depth=0;@stack_key=nil;@active=false;@ui_hover=nil;@bar_hover=nil;@strip_hover=nil;clear
      release_textures(view)
      if tray
        @tray_pick_at=nil
        emit('Material elegido en la bandeja; el pincel vuelve a activarse.')
        reselect!
      else
        emit('Herramienta desactivada.')
      end
      invalidate(view)
    end
    def suspend(view)
      emit('Cuentagotas cerrado; volvé a sostener la tecla para tomar un material.') if stop_sampling
      invalidate(view)
    end
    def resume(view);invalidate(view);end
    def update_options(options)
      stop_sampling;@options=copy(options);note_unpaint!;clear;@last_error=nil;@missing_results=nil;refresh_recents!;emit(unpaint? ? UNPAINT[@options['mode']]+' Escape termina.' : immediate? ? 'Material activo. Hacé clic en otra pieza; Escape termina.' : 'Configuración actualizada; elegí nuevamente las caras.')
    end
    def status
      {'active'=>@active,'mode'=>@options['mode'],'hover'=>@hover && copy(@hover),'queuedCount'=>@queued_targets.sum { |target| target['faceIds'].length },'options'=>@options.slice('mode','paintScope','edgeCount','immediate','immediatePiece','catalogId','materialUuid','side','scope','axes','batch','unpaint'),'materialLost'=>material_lost?,
       'sampling'=>@sampling==true,'missing'=>missing_summary,'transparency'=>transparency,'recents'=>copy(@recents || []),'eyedropperKey'=>@eyedropper_key}
    end
    # hover:true -> limited (F-ARQ-B): only on a new signature and >=100 ms
    # after the previous hover event, else pending until a timer or the next
    # event. hover::clear -> deduplicated but immediate. Anything else
    # (clicks, errors, options, activate/stop) is sent at once and drops the pending.
    def emit(message,error:nil,changed:nil,hover:false,extra:nil)
      event=status.merge(extra || {}).merge('message'=>message)
      event['error']=error if error || immediate?
      event['changed']=changed unless changed.nil?
      @last_error=error if error && !hover
      flash_status!(error ? "#{message} #{error}" : message) unless hover || (error.nil? && changed.nil?)
      status_text!
      return event unless @on_event
      signature=signature(event)
      if hover
        if signature==@sent_signature
          @pending=nil;return event
        end
        if hover==true
          now=@clock.call
          if @hover_sent_at && now-@hover_sent_at<HOVER_INTERVAL
            @pending=event;schedule_flush;return event
          end
          @hover_sent_at=now
        end
      end
      @pending=nil;@sent_signature=signature
      @on_event.call(event)
      event
    end
    def signature(event)
      hover=event['hover'] || {};verdict=hover['verdict'] || {}
      [event['message'],event['error'],hover['pieceId'],hover['faceId'],hover['sharedCount'],hover['sharedTruncated'],verdict['ok'],verdict['reason'],hover['edgeCount'],hover['scope'],event['mode'],
       event['sampling'],hover['depth'],(event['missing'] || {})['withoutSheet'],(hover['current'] || {}).values_at('state','name','detail')]
    end
    def schedule_flush
      return if @flush_scheduled || !(defined?(UI) && UI.respond_to?(:start_timer))
      @flush_scheduled=true
      UI.start_timer(HOVER_INTERVAL,false) { @flush_scheduled=false;flush_pending }
    rescue StandardError
      @flush_scheduled=false
    end
    def flush_pending
      event=@pending;@pending=nil
      return unless event && @on_event
      @hover_sent_at=@clock.call;@sent_signature=signature(event)
      @on_event.call(event)
    end
    # ---- In-view feedback (ARQ-10 stage 1): status bar, tooltip, color, cursor.
    # HER-14 (0.8.43): «(de N)» only when there are copies; «Pintar pieza» instead of «Pieza».
    def scope_label(count=nil,truncated=false)
      all=effective_scope=='all'
      return all ? 'Todas las iguales' : 'Solo esta' unless count
      return 'Solo esta' if !all && !truncated && count.to_i<=1
      count="#{count}+" if truncated
      all ? "Todas las iguales (#{count})" : "Solo esta (de #{count})"
    end
    def mode_short
      return 'Despintar pieza' if clears_sheet?
      @options['mode']=='sheet' ? MODE_LABELS['sheet'] : action_mode=='remove_edge' ? 'Quitar canto' : edge_label(edge_count)
    end
    # Name/color of the active native material by its UUID; no catalog I/O.
    # With the library (fichas) it carries the ficha's name and «18 mm · SKU».
    def material_info
      uuid=@options['materialUuid']
      return nil if uuid.to_s.empty? || !@model.respond_to?(:materials) || !defined?(MaterialResolver)
      key=[uuid,@generation,@options['catalogId'],@fichas.object_id]
      return @material_info[1] if @material_info && @material_info[0]==key
      material=@model.materials.to_a.find { |m| MaterialResolver.observe_binding(m).dig('binding','uuid')==uuid }
      ficha=material && @fichas[@options['catalogId'].to_s]
      info=material && {'name'=>ficha_name(ficha) || material_name(material),'color'=>material.color,'detail'=>ficha && short_detail(ficha),'materialUuid'=>uuid}
      @material_info=[key,info];info
    rescue StandardError
      nil
    end
    def material_name(material);(material.respond_to?(:display_name) ? material.display_name : material.name).to_s;end
    def rgb_of(color)
      return nil unless color
      rgb=color.respond_to?(:red) ? [color.red,color.green,color.blue] : color.to_a.first(3)
      rgb.length==3 && rgb.all? { |value| value.is_a?(Numeric) } ? rgb.map { |value| value.to_i.clamp(0,255) } : nil
    rescue StandardError
      nil
    end
    # ---- 0.8.41 (Gabriel: «que se vea de qué está pintado el material al
    # colocar el cursor arriba»). The library is read with the recents (activate,
    # options, mode or material changes), never on hover; a failure leaves the
    # SketchUp names.
    FICHA_KEYS=%w[name kind sku thicknessMm thicknessesMm widthMm widthsMm].freeze
    def refresh_fichas!
      return unless @fichas_source
      list=@fichas_source.call
      @fichas=(list.is_a?(Hash) ? list : {}).each_with_object({}) do |(id,row),all|
        all[id.to_s]=row.slice(*FICHA_KEYS) if row.is_a?(Hash)
      end
      @material_rows=nil;@ficha_names=nil
    rescue StandardError
      @fichas={};@ficha_names=nil
    end
    def ficha_name(ficha);name=ficha.is_a?(Hash) ? ficha['name'].to_s.strip : '';name.empty? ? nil : name;end
    # HER-14 (0.8.43): the SKU only tells apart two fichas of the same kind and
    # name; otherwise it is noise (it showed on both rows of the tooltip).
    def short_detail(ficha)
      ficha_detail(ficha,shared_name?(ficha))
    end
    def shared_name?(ficha)
      key=[ficha['kind'].to_s,ficha['name'].to_s.strip.downcase]
      @ficha_names ||= @fichas.values.group_by { |row| [row['kind'].to_s,row['name'].to_s.strip.downcase] }.transform_values(&:length)
      @ficha_names[key].to_i>1
    end
    # 18 -> «18», 19.05 -> «19,05», 0.45 -> «0,45» (Argentina).
    def mm_number(value)
      number=Float(value)
      return nil unless number.finite? && number>0
      text=format('%.2f',number.round(2)).sub(/\.?0+\z/,'')
      text.tr('.',',')
    rescue ArgumentError,TypeError
      nil
    end
    # 0.8.49: the library keeps the thicknesses of a sheet and the widths of an
    # edge as lists (the single value is nil); an old row has only the single one.
    def measures(list,single)
      ((list.is_a?(Array) ? list : [])+[single]).select { |value| value.is_a?(Numeric) && value.to_f.finite? && value>0 }.map(&:to_f).uniq.sort
    end
    def sheet_thicknesses(ficha);measures(ficha['thicknessesMm'],ficha['thicknessMm']);end
    # Plate «18 mm», edge «22 × 0,45 mm», then the SKU when there is one. With
    # several thicknesses (or widths) none is chosen here.
    def ficha_detail(ficha,sku=true)
      return nil unless ficha.is_a?(Hash)
      edge=ficha['kind']=='edge'
      thicks=edge ? [ficha['thicknessMm']] : sheet_thicknesses(ficha);wides=edge ? measures(ficha['widthsMm'],ficha['widthMm']) : []
      thick=thicks.length==1 ? mm_number(thicks.first) : nil;wide=wides.length==1 ? mm_number(wides.first) : nil
      size=if thick && wide then "#{wide} × #{thick} mm"
           elsif thick then "#{thick} mm"
           end
      sku=sku ? ficha['sku'].to_s.strip[0,24] : ''
      text=[size,sku.empty? ? nil : sku].compact.join(' · ')
      text.empty? ? nil : text
    end
    # What a material is, for the tooltip and the palette: the ficha when it is
    # linked (and known), the SketchUp name otherwise. Read only; memoized per
    # material and transaction generation (a hover never re-reads attributes).
    def material_row(material)
      return nil unless material
      @material_rows=nil if @material_rows && (@material_rows_generation!=@generation || @material_rows.length>256)
      @material_rows_generation=@generation;@material_rows||={}
      @material_rows[material.object_id] ||= begin
        observation=defined?(MaterialResolver) ? MaterialResolver.observe_binding(material) : {'status'=>'absent'}
        binding=observation['status']=='valid' ? observation['binding'] : nil
        ficha=binding && @fichas[binding['catalogId'].to_s]
        {'name'=>ficha_name(ficha) || material_name(material),'detail'=>ficha ? short_detail(ficha) : (binding ? nil : 'sin ficha'),
         'kind'=>binding && binding['kind'],'materialUuid'=>binding && binding['uuid'],'color'=>rgb_of(material.respond_to?(:color) ? material.color : nil)}
      end
    rescue StandardError
      {'name'=>material_name(material),'detail'=>nil,'kind'=>nil,'materialUuid'=>nil,'color'=>nil}
    end
    def face_area(face)
      return face.area.to_f if face.respond_to?(:area)
      mesh=face.mesh(0);points=mesh.points.map(&:to_a)
      mesh.polygons.sum do |polygon|
        a,b,c=polygon.first(3).map { |index| points[index.abs-1] }
        u=[0,1,2].map { |i| b[i]-a[i] };v=[0,1,2].map { |i| c[i]-a[i] }
        Math.sqrt((u[1]*v[2]-u[2]*v[1])**2+(u[2]*v[0]-u[0]*v[2])**2+(u[0]*v[1]-u[1]*v[0])**2)/2
      end
    rescue StandardError
      0.0
    end
    # What the pointed piece is painted with TODAY (read only, once per hover
    # key): in Pintar piezas the board (the faces the click would paint, else
    # the largest face), in the edge modes the pointed edge face, with the
    # eyedropper the pointed face. Own material first (front, then back), else
    # the one inherited from a group or component on the path.
    CURRENT_LABELS={'sheet'=>'Placa','edge'=>'Canto','sample'=>'Material'}.freeze
    def current_part;@sampling ? 'sample' : (@options['mode']=='sheet' ? 'sheet' : 'edge');end
    def current!(target,faces=nil)
      @current_material=nil
      part=current_part
      candidates=if part=='sheet'
                   faces && !faces.empty? ? faces : entities_for(target['_instances'].last).grep(Sketchup::Face).max_by(2) { |face| face_area(face) }
                 else [target['_face']]
                 end
      own=candidates.lazy.map { |face| face.material || face.back_material }.find(&:itself)
      inherited=own ? nil : @verdicts.inherited(target['_instances'])
      material=own || inherited
      row=material_row(material)
      # An edge face showing the board (or nothing) has no edge band.
      row=nil if part=='edge' && (own.nil? || (row && row['kind']=='sheet'))
      current={'part'=>part,'state'=>row ? (own ? 'painted' : 'inherited') : 'none'}
      if row
        current.merge!(row.slice('name','detail','kind','color'))
        @current_material=[row['materialUuid'] || "native-#{material.object_id}",material]
      end
      kind=row && row['kind']
      current['label']=part=='sample' && %w[sheet edge].include?(kind) ? CURRENT_LABELS[kind] : CURRENT_LABELS[part]
      current['label']='Borde' if part=='edge' && row && !edge_band?(material) # 0.8.50: painted, but not with an edge band
      current['same']=true if row && own && part!='sample' && @options['mode']!='remove_edge' && !row['materialUuid'].to_s.empty? && row['materialUuid']==@options['materialUuid']
      @hover['current']=current if @hover
      current
    rescue StandardError
      @current_material=nil
      @hover['current']={'part'=>current_part,'state'=>'unknown','label'=>CURRENT_LABELS[current_part]} if @hover
    end
    def current_text(current)
      return 'No se pudo leer el material' if current['state']=='unknown'
      return {'sheet'=>'Sin pintar','edge'=>'Sin canto'}.fetch(current['part'],'Sin material') if current['state']=='none'
      current['name'].to_s
    end
    # HER-07: the result of an action (a click, a menu action, an error) stays
    # in SketchUp's status bar for STATUS_FLASH seconds, then the usual summary.
    # Each message has its own one-shot timer, which only clears its own
    # message; only while the brush is active (never over another tool's bar).
    STATUS_FLASH=3.0
    def flash_status!(text)
      return unless immediate?
      flash=@status_flash=[text.to_s,@clock.call+STATUS_FLASH]
      return unless defined?(UI) && UI.respond_to?(:start_timer)
      UI.start_timer(STATUS_FLASH,false) do
        if @status_flash.equal?(flash)
          @status_flash=nil
          status_text! if @active
        end
      end
    rescue StandardError
      nil
    end
    def status_text!
      return unless immediate? && defined?(Sketchup) && Sketchup.respond_to?(:status_text=)
      info=material_info # also while a message is shown: the memo stays warm for the hover
      if @status_flash
        return status_line!(@status_flash[0]) if @clock.call<@status_flash[1]
        @status_flash=nil
      end
      status_line!(status_summary(info))
    rescue StandardError
      nil
    end
    # HER-09 (0.8.43): «mode · material · scope — the shortcuts of this mode».
    # The last error, when there is one, takes the place of the shortcuts.
    def status_summary(info)
      return "Cuentagotas — Clic toma el material de la cara; no pinta · Soltá #{key_label} para volver a pintar" if @sampling
      mode=@options['mode']
      count=@hover ? @hover['sharedCount'] : @shared_count;truncated=@hover ? @hover['sharedTruncated'] : @shared_truncated
      head=[MODE_LABELS[mode].to_s]
      head << edge_label(edge_count) if edge_modes?
      head << (unpaint? ? "Sin material: #{mode=='edge' ? 'saca el canto' : 'despinta'}" : info ? info['name'] : 'Falta material') unless mode=='remove_edge'
      head << scope_label(count,truncated) if effective_scope=='all' || truncated || count.to_i>1
      return "#{head.join(' · ')} · último error: #{@last_error}" if @last_error
      "#{head.join(' · ')} — #{status_hints(count,truncated).join(' · ')}"
    end
    def status_hints(count=nil,truncated=false)
      if @copies_held && copies_gesture? && scope!='all'
        many=count.to_i>1 ? "las #{count}#{truncated ? '+' : ''} iguales" : 'todas las iguales'
        return ["Clic quita el canto en #{many}","Soltá #{copies_key_label} para quitarlo solo en esta"] if action_mode=='remove_edge'
        return ["Clic #{all_verb} #{many}","Soltá #{copies_key_label} para #{clears_sheet? ? 'despintar' : 'pintar'} solo esta"]
      end
      mode=@options['mode'];hints=[]
      if needs_material? || material_lost?
        hints << 'Elegí un material en la tira o en la bandeja Materiales, o «Sin material» para despintar'
      else
        hints << (clears_sheet? ? 'Clic despinta' : {'sheet'=>'Clic pinta','edge'=>'Clic pinta el canto','remove_edge'=>'Clic quita el canto'}.fetch(action_mode,'Clic pinta'))
        hints << "#{copies_key_label}+clic #{action_mode=='remove_edge' ? 'en todas las iguales' : 'todas las iguales'}" if copies_gesture? && scope!='all'
      end
      hints << 'Ctrl+Tab cantos por clic' if edge_modes?
      hints << "#{key_label} toma material" if @select_material
      hints << '↑↓ pieza de atrás'
      hints << '←→ material' if mode!='remove_edge' && @service.respond_to?(:material_choices)
      hints << 'Clic derecho: más'
      hints
    end
    def status_line!(text)
      return if text==@status_text
      @status_text=text;Sketchup.status_text=text
    end
    def rgba(color,alpha)
      rgb=color.respond_to?(:red) ? [color.red,color.green,color.blue] : color.to_a.first(3)
      begin
        Sketchup::Color.new(*rgb.map(&:to_i),alpha)
      rescue ArgumentError,TypeError
        rgb.map(&:to_i)+[alpha]
      end
    end
    def blocked?;@hover && @hover['verdict'] && @hover['verdict']['ok']==false;end
    NEUTRAL=[150,154,170].freeze
    def hover_color(alpha)
      return rgba(NEUTRAL,alpha) if neutral?
      return rgba([220,30,30],alpha) if blocked?
      return rgba([255,255,255],alpha) if clears_sheet? # 0.9.3: blanco, como queda
      info=material_info
      info && info['color'] ? rgba(info['color'],alpha) : 'orange'
    end
    # Píxeles de la vista por píxel lógico. Desde SketchUp 2025 la vista ya mide, dibuja y recibe el mouse en píxeles
    # lógicos (0.8.54: multiplicar otra vez agrandaba las barras dos veces); hasta 2024 son físicos.
    LOGICAL_VIEW_SINCE=25
    def self.sketchup_major;defined?(Sketchup) && Sketchup.respond_to?(:version) ? Sketchup.version.to_i : 0;end
    def ui_scale;view_scale*SmartPaintTool.text_zoom;end
    def view_scale
      return 1.0 if self.class.sketchup_major>=LOGICAL_VIEW_SINCE
      defined?(UI) && UI.respond_to?(:scale_factor) ? UI.scale_factor.to_f : 1.0
    end
    # 0.9.3 «Tamaño de letra» de la ventana: agranda también estas barras. Se guarda el porcentaje, un entero.
    TEXT_ZOOMS=[100,110,125,140,160].freeze
    TEXT_ZOOM_KEY='text_zoom_v1'
    # Siempre por SmartPaintTool: las herramientas que heredan usan el mismo. nil: nunca se eligió.
    def self.text_percent
      return @text_percent if defined?(@text_percent)
      saved=defined?(Sketchup) && Sketchup.respond_to?(:read_default) ? Sketchup.read_default('PlanosSanto',TEXT_ZOOM_KEY,0).to_i : 0
      @text_percent=TEXT_ZOOMS.include?(saved) ? saved : nil
    rescue StandardError,SyntaxError
      nil
    end
    def self.text_zoom;(text_percent || 100)/100.0;end
    def self.text_percent=(percent)
      raise ExportError,'Tamaño de letra inválido.' unless TEXT_ZOOMS.include?(percent)
      Sketchup.write_default('PlanosSanto',TEXT_ZOOM_KEY,percent) if Sketchup.respond_to?(:write_default)
      @text_percent=percent
    end
    def point_class;defined?(Geom::Point3d) ? Geom::Point3d : Sketchup::Point;end
    # 0.8.20: the tooltip is a dark box (the bar's colours) with light text, at
    # TEXT_SIZE, beside the cursor badge (34 logical px from the hot spot) and
    # kept inside the view. Without draw2d (doubles, very old API) only the
    # text is drawn, in the 0.8.19 dark colours.
    # 0.8.41: rows, most important first. Over a piece:
    #   Puerta 1 · 2 cantos · Solo esta (de 4)        name, then mode and scope
    #   [■] Placa: Melamina Blanca · 18 mm · heredado  what it has TODAY
    #   [▦] → Roble Santana · 18 mm                    what the click applies
    #   (Falta: … with «Resaltar lo que falta»)
    # A row is [text,rgb,extra]: text is the whole line (drawn as is without
    # draw2d); extra[:segments] are [text,role] parts and extra[:swatch] the
    # sample drawn before them in the box.
    TIP_OFFSET=34
    TIP_PAD=8
    MUTED_TEXT=[164,170,200].freeze
    # Light on the navy box; the 0.8.19 dark colours for the text-only fallback.
    def tip_colors(boxed)
      # :note is amber like :warn but never colours the state stripe (the click still paints).
      return {plain:LIGHT_TEXT,muted:MUTED_TEXT,good:[134,222,146],bad:[255,138,128],warn:[255,196,112],note:[255,196,112]} if boxed
      {plain:[30,30,30],muted:[96,96,104],good:[0,128,0],bad:[200,0,0],warn:[150,84,0],note:[150,84,0]}
    end
    def tip_row(segments,colors,role=nil,swatch:nil)
      segments=segments.reject { |text,_| text.to_s.empty? }
      role||=(segments.find { |_,kind| !%i[muted label].include?(kind) } || [nil,:plain])[1]
      [segments.map(&:first).join,colors[role==:strong ? :plain : role] || colors[:plain],{segments:segments,swatch:swatch,role:role}]
    end
    def tooltip_lines(boxed)
      colors=tip_colors(boxed)
      if @strip_hover && (row=@strip_rows[@strip_hover])
        ficha=@fichas[row['catalogId'].to_s];detail=ficha && short_detail(ficha)
        hint=["clic#{@strip_hover<recent_rows ? " o #{@strip_hover+1}" : ''}",row['state']=='installable' ? 'se instala al elegirlo' : nil].compact.join(' · ')
        return [tip_row([[row['name'].to_s,:strong],[detail ? " · #{detail}" : '',:muted],[" · #{hint}",:muted]],colors,swatch:{'color'=>row['color'],'materialUuid'=>row['materialUuid']})]
      end
      return [[bar_hint(@bar_hover),colors[:plain]]] if @bar_hover
      return [] unless @hover
      sample=@hover['sample'];current=@hover['current']
      name=@hover['name'].to_s.empty? ? 'Pieza sin nombre' : @hover['name'].to_s
      meta=[sample ? 'Cuentagotas' : mode_short]
      meta << scope_label(@hover['sharedCount'],@hover['sharedTruncated']) unless sample
      depth=@hover['depth'];depth_text=depth ? " (#{depth['index']+1} de #{depth['count']} · ↑/↓)" : '' # PINTURA-11
      lines=[tip_row([[name,:strong],[" · #{meta.join(' · ')}#{depth_text}",:muted]],colors,:plain)]
      # 0.8.51: a border painted with something else is named once, with its sample.
      finish=action_mode=='remove_edge' && !sample && current && current['label']=='Borde' && (@finish || (neutral? && @hover['verdict']['reason']))
      lines << (finish ? tip_row([[finish,:plain]],colors,:plain,swatch:{'color'=>current['color'],'current'=>true}) : current_row(current,colors)) if current
      return lines if finish && neutral?
      lines << action_row(sample,current,colors)
      unless sample || blocked?
        lines << tip_row([[SIDES_TOO,:plain]],colors,:plain) if @hover['sides'] && !needs_material?
        note=separation_note(current)
        lines << tip_row([[note,:note]],colors,:note) if note
        warning=thickness_warning # amber, but the click still paints: the stripe stays green
        lines << tip_row([[warning,:note]],colors,:note) if warning
      end
      line3=missing_line(@hover['pieceId']) # F-PINT-C
      lines << [line3,line3.start_with?('Falta') ? colors[:bad] : colors[:good]] if line3
      lines
    end
    def current_row(current,colors)
      tags=[current['detail'],current['state']=='inherited' ? 'heredado' : nil].compact.join(' · ')
      known=%w[painted inherited].include?(current['state'])
      swatch=known ? {'color'=>current['color'],'current'=>true} : {'empty'=>true}
      tip_row([["#{current['label']}: ",:label],[current_text(current),known ? :plain : :muted],[tags.empty? ? '' : " · #{tags}",:muted]],colors,:plain,swatch:swatch)
    end
    # The click's result: the material it applies, «ya lo tiene», the refusal, or what is missing.
    def action_row(sample,current,colors)
      if sample
        return [@sample_reason.to_s,colors[:bad],{role: :bad}] if sample['status']!='valid' || @sample_reason
        return tip_row([['→ Tomar para pintar',:good]],colors)
      end
      return [@hover['verdict']['reason'].to_s,colors[:plain],{role: :plain}] if neutral? # HER-08: nothing to do, not an error
      return [@hover['verdict']['reason'].to_s,colors[:bad],{role: :bad}] if blocked?
      if clears_sheet?
        return tip_row([['→ Despintar',:warn],[@remains ? " · queda #{@remains}, heredado" : '',:muted]],colors,swatch:{'empty'=>true})
      end
      if action_mode=='remove_edge'
        restore=@restore
        return tip_row([['→ Vuelve a la placa',:good]],colors) unless restore
        swatch=restore['color'] ? {'color'=>restore['color'],'materialUuid'=>restore['materialUuid']} : nil
        return tip_row([['→ Vuelve a ',:good],[restore['name'].to_s,:good],[restore['detail'] ? " · #{restore['detail']}" : '',:muted]],colors,swatch:swatch)
      end
      info=material_info
      return tip_row([['→ Elegí un material o «Sin material»',:warn]],colors) unless info
      return tip_row([['✓ Ya tiene este material',:good]],colors,swatch:{'color'=>rgb_of(info['color']),'materialUuid'=>info['materialUuid']}) if current && current['same']
      tip_row([['→ ',:good],[info['name'],:good],[info['detail'] ? " · #{info['detail']}" : '',:muted]],colors,swatch:{'color'=>rgb_of(info['color']),'materialUuid'=>info['materialUuid']})
    end
    SIDES_TOO='Cambia las caras grandes y los lados del mismo material'.freeze
    # HER-01 (0.8.43): «Solo esta» over a piece with copies separates it (one
    # more definition in the cut list): say so, and how to paint them all.
    def separation_note(current)
      verdict=@hover['verdict']
      return nil unless verdict && verdict['ok'] && effective_scope=='unique' && !needs_material?
      return nil if current && current['same'] # nothing changes: nothing separates
      count=@hover['sharedCount'].to_i;truncated=@hover['sharedTruncated']==true
      return nil unless count>1 || truncated
      others=truncated ? 'sus copias' : count-1==1 ? 'su otra copia' : "sus #{count-1} copias"
      text="Se separa de #{others}"
      text+=" · #{copies_key_label}+clic #{all_verb} #{truncated ? 'todas' : "las #{count}"}" if copies_gesture? && !@finish
      text
    end
    # HER-13 (0.8.43): the piece's physical thickness against those of the chosen
    # sheet (0.8.49: every one in its ficha), only when painting sheets; never
    # blocks. A ficha without thicknesses says nothing.
    THICKNESS_TOLERANCE=0.5
    THICKNESS_LISTED=6
    def thickness_check(verdict)
      return nil unless @options['mode']=='sheet' && verdict && verdict['ok'] && verdict['thicknessMm']
      ficha=@fichas[@options['catalogId'].to_s]
      sheets=ficha.is_a?(Hash) ? sheet_thicknesses(ficha) : []
      return nil if sheets.empty? || sheets.any? { |sheet| (verdict['thicknessMm']-sheet).abs<=THICKNESS_TOLERANCE }
      {'pieceMm'=>verdict['thicknessMm'],'sheetsMm'=>sheets}
    end
    def thickness_warning
      row=@hover['thickness'];return nil unless row
      piece="La pieza mide #{mm_number(row['pieceMm'])} mm";sheets=row['sheetsMm'].map { |value| mm_number(value) }
      return "#{piece}, la placa es de #{sheets.first} mm" if sheets.length==1
      return "#{piece} y la placa no viene en ese espesor" if sheets.length>THICKNESS_LISTED
      "#{piece}, la placa viene de #{sheets[0...-1].join(', ')} y #{sheets.last} mm"
    end
    def tip_accent(lines)
      roles=lines.map { |_,_,extra| extra.is_a?(Hash) ? extra[:role] : nil }
      return tip_colors(true)[:bad] if roles.include?(:bad)
      return tip_colors(true)[:warn] if roles.include?(:warn)
      return tip_colors(true)[:good] if @hover && roles.include?(:good)
      nil
    end
    def draw_tooltip(view)
      return unless immediate? && @mouse && view.respond_to?(:draw_text)
      boxed=view.respond_to?(:draw2d)
      lines=tooltip_lines(boxed);return if lines.empty?
      return draw_tooltip_box(view,lines) if boxed
      scale=ui_scale;klass=point_class
      line=(em_px(TEXT_SIZE)*1.45).round;pad=(TIP_PAD*scale).round # whole pixels: sharp text
      width=lines.map { |text,_| text_width(view,text) }.max.ceil
      x=(@mouse[0]+TIP_OFFSET*scale).round;y=(@mouse[1]+TIP_OFFSET*scale).round
      y=(@mouse[1]-12*scale).round-lines.length*line-pad if view.respond_to?(:vpheight) && y+lines.length*line+pad>view.vpheight.to_f
      x=(@mouse[0]-12*scale).round-width-pad if view.respond_to?(:vpwidth) && x+width+pad>view.vpwidth.to_f && @mouse[0]-12*scale-width-pad>=0
      lines.each_with_index { |(text,rgb),index| view.draw_text(klass.new(x,y+index*line,0),text,text_options(view).merge(color:text_color(rgb))) }
    rescue StandardError
      nil
    end
    TIP_MAX_NAME=320 # logical px for a name in the box; longer ones end in «…»
    # The box: navy, a 3 px state stripe on the left (green paints, red refused,
    # amber missing material), a hairline under the title, whole pixels
    # everywhere; near the bottom strip or the right edge it opens above or
    # left of the cursor, inside the view.
    def draw_tooltip_box(view,lines)
      s=ui_scale;em=em_px(TEXT_SIZE)
      line=(em*1.55).round;pad_x=(10*s).round;pad_y=(6*s).round;stripe=line_px(3)
      swatch=[(em*1.05).round,4].max;gap=(7*s).round
      rows=lines.map do |text,rgb,extra|
        extra=extra.is_a?(Hash) ? extra : {}
        segments=(extra[:segments] || [[text,:plain]]).map do |part,role|
          part=fit_text(view,part,TIP_MAX_NAME*s) if extra[:segments] && %i[strong plain good].include?(role) && part.length>3
          [part,role,role==:strong,text_width(view,part,TEXT_SIZE,role==:strong)]
        end
        lead=extra[:swatch] ? swatch+gap : 0
        {segments:segments,swatch:extra[:swatch],lead:lead,width:lead+segments.sum { |row| row[3] },rgb:rgb,plain:extra[:segments].nil?}
      end
      accent=tip_accent(lines)
      content=rows.map { |row| row[:width] }.max.ceil
      box_w=(accent ? stripe : 0)+2*pad_x+content;box_h=rows.length*line+2*pad_y
      left=(@mouse[0]+(TIP_OFFSET-TIP_PAD)*s).round;top=(@mouse[1]+(TIP_OFFSET-TIP_PAD)*s).round
      if view.respond_to?(:vpwidth) && left+box_w>view.vpwidth.to_f
        flipped=(@mouse[0]-12*s).round-box_w
        left=flipped>=0 ? flipped : [view.vpwidth.to_i-box_w,0].max
      end
      # Between the bars and the strip of the in-view brush, never over them.
      bands=(ui_layout(view) || {})[:bands] || {};floor=bands[:strip] ? bands[:strip][1] : view.respond_to?(:vpheight) ? view.vpheight.to_f : nil
      ceiling=bands[:top_bottom].to_i
      margin=(4*s).round
      top=[[(@mouse[1]-12*s).round,floor.to_i-margin].min-box_h,ceiling].max if floor && top+box_h>floor-margin
      box=[left,top,left+box_w,top+box_h]
      fill(view,box,BAND,240);outline(view,box,BAND_LINE,line_px(1))
      fill(view,[left,top,left+stripe,top+box_h],accent) if accent
      x=left+(accent ? stripe : 0)+pad_x
      fill(view,[x,top+pad_y+line,box[2]-pad_x,top+pad_y+line+line_px(1)],BAND_LINE) if @hover && rows.length>1 && !@strip_hover && !@bar_hover
      colors=tip_colors(true)
      rows.each_with_index do |row,index|
        cy=top+pad_y+index*line+line/2
        draw_tip_swatch(view,[x,cy-swatch/2,x+swatch,cy-swatch/2+swatch],row[:swatch]) if row[:swatch]
        tx=x+row[:lead]
        row[:segments].each do |part,role,bold,width|
          rgb=row[:plain] ? row[:rgb] : (role==:label ? colors[:muted] : colors[role==:strong ? :plain : role] || colors[:plain])
          draw_label(view,part,tx,cy,rgb,bold:bold,align: :left);tx+=width
        end
      end
    rescue StandardError
      nil
    end
    # A material sample: its texture when SketchUp can draw it, its colour
    # otherwise; hollow for «Sin pintar» / «Sin canto».
    def draw_tip_swatch(view,rect,swatch)
      rect=rect.map(&:round)
      unless swatch['empty']
        texture=if swatch['current'] && @current_material then material_texture(view,*@current_material)
                elsif !swatch['materialUuid'].to_s.empty? then swatch_texture(view,swatch)
                end
        drawn=texture && draw_texture(view,rect,texture)
        fill(view,rect,swatch['color'] || [200,200,200]) unless drawn
      end
      outline(view,rect,swatch['empty'] ? MUTED_TEXT : [255,255,255],line_px(1))
    end
    CURSORS={'piece'=>'paint-piece.png','edge'=>'paint-edge.png','remove'=>'paint-remove.png','blocked'=>'paint-blocked.png','sample'=>'paint-sample.png','hardware'=>'paint-hardware.png'}.freeze
    # 0.8.20 (cursor «chico y pixelado»): the hot spot of every cursor, in the
    # 32-unit grid of scripts/generate-paint-cursors.py (the crosshair centre).
    # Windows: the SVG (UI.create_cursor takes SVG there since SketchUp 2016,
    # hot spot in 32 units), sharp at any scaling. Without it, the 64 px PNG at
    # UI.scale_factor >= 1.5 (hot spot ×2) or the 32 px one. macOS wants PDF for
    # vectors and Retina handles the scale: the 32 px PNG.
    CURSOR_HOTSPOT=[7,7].freeze
    def self.cursor_file(name)
      base=CURSORS.fetch(name);folder=File.join(__dir__,'cursors');x,y=CURSOR_HOTSPOT
      windows=defined?(Sketchup) && Sketchup.respond_to?(:platform) && Sketchup.platform==:platform_win
      if windows
        svg=File.join(folder,base.sub(/\.png\z/,'.svg'))
        return [svg,x,y] if File.file?(svg)
        scale=defined?(UI) && UI.respond_to?(:scale_factor) ? UI.scale_factor.to_f : 1.0
        large=File.join(folder,base.sub(/\.png\z/,'-64.png'))
        return [large,2*x,2*y] if scale>=1.5 && File.file?(large)
      end
      [File.join(folder,base),x,y]
    end
    # One native cursor per file and per process; nil -> native cursor.
    def self.cursor_id(name)
      @cursor_ids||={}
      path,x,y=cursor_file(name)
      return @cursor_ids[path] if @cursor_ids.key?(path)
      @cursor_ids[path]=defined?(UI) && UI.respond_to?(:create_cursor) && File.file?(path) ? UI.create_cursor(path,x,y) : nil
    rescue StandardError
      @cursor_ids[path]=nil if path
      nil
    end
    def cursor_name
      return 'sample' if @sampling # PINTURA-07
      return 'blocked' if blocked?
      return 'remove' if unpaint?
      return 'blocked' if @hover && (needs_material? || material_lost?)
      {'sheet'=>'piece','edge'=>'edge','remove_edge'=>'remove'}[@options['mode']]
    end
    def onSetCursor
      name=cursor_name;id=name && self.class.cursor_id(name)
      return false unless id && defined?(UI) && UI.respond_to?(:set_cursor)
      UI.set_cursor(id);true
    rescue StandardError
      false
    end
    def invalidate(view);view.invalidate if view && view.respond_to?(:invalidate);end
    def clear
      @service.cancel
      @hover=nil;@target=nil;@preview=nil;@hit_key=nil;@failed_key=nil;@pick_cache=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[];@queued_targets=[];@queued_overlays={}
    end
    def verify_guard!
      raise ExportError,'El modelo o la guía cambió. Volvé a abrir el pintado.' if @guard && @guard.call==false
    end
    def instance?(entity)
      entity.is_a?(Sketchup::Group) || entity.is_a?(Sketchup::ComponentInstance)
    end
    def entities_for(entity)
      entity.is_a?(Sketchup::Group) ? entity.entities.to_a : entity.definition.entities.to_a
    end
    def persistent(entity)
      raise ExportError,'La entidad no tiene identificador persistente.' unless entity.respond_to?(:persistent_id) && entity.persistent_id.to_i>0
      entity.persistent_id.to_s
    end
    # Near a border PickHelper ranks the Edge before its Faces (0.8.8 native
    # V9), so a click there did nothing. The face is then one of THAT edge's own
    # faces: same entities, same instance path, never a neighbour piece behind.
    # Sheet mode paints the whole piece, so either face works; edge mode takes
    # the clearly narrower face only when the other one is a board face (a
    # corner between two board edges stays ambiguous: validation 0.8.10 R1).
    def face_of_edge(picker,path,edge)
      faces=edge.faces.to_a.select { |face| face.is_a?(Sketchup::Face) }
      return nil if faces.empty?
      count=picker.respond_to?(:count) ? picker.count : 1
      ranked=(1...count).filter_map do |index|
        other=picker.path_at(index);other=other.to_a if other.respond_to?(:to_a)
        face=picker.leaf_at(index)
        face if faces.include?(face) && other.is_a?(Array) && other.take_while { |entity| instance?(entity) }==path.take_while { |entity| instance?(entity) }
      end
      return ranked.first || faces.first if @options['mode']=='sheet'
      narrow=faces.min_by(&:area);wide=faces.max_by(&:area)
      owner=path.take_while { |entity| instance?(entity) }.last
      board=owner && entities_for(owner).grep(Sketchup::Face).map(&:area).max
      return narrow if faces.length>1 && board && wide.area>=board*0.5 && narrow.area<wide.area*0.5
      ranked.length==1 ? ranked.first : nil
    end
    STACK_PICKS=32
    DEPTH_CHANGED='Cambió lo que hay bajo el cursor; elegí de nuevo con ↑/↓.'
    # PINTURA-11 (immediate only): the stack of distinct pieces under the cursor,
    # front to back; @depth picks one. Non-immediate tools keep the front face.
    # A click with @depth>0 over a different stack than the last hover never guesses.
    def hit(view,x,y,click:false)
      picker=view.pick_helper;picker.do_pick(x,y)
      return nil if picker.respond_to?(:count) && picker.count.zero?
      active=((@model.respond_to?(:active_path) && @model.active_path) || []).to_a
      first=candidate(picker,0,active,edge:true)
      return first unless immediate?
      stack=first ? [first] : []
      if first && picker.respond_to?(:count)
        (1...[picker.count,STACK_PICKS].min).each do |index|
          next unless picker.leaf_at(index).is_a?(Sketchup::Face)
          target=begin
            candidate(picker,index,active)
          rescue StandardError
            nil
          end
          stack << target if target && stack.none? { |row| row['pieceId']==target['pieceId'] }
        end
      end
      key=stack.map { |row| row['pieceId'] }
      raise ExportError,DEPTH_CHANGED if click && @depth!=0 && key!=@stack_key
      (@stack_key=key;@depth=0) unless key==@stack_key
      @stack_count=[stack.length,1].max
      return nil if stack.empty?
      @depth%=stack.length
      stack[@depth]
    end
    def candidate(picker,index,active,edge:false)
      path=picker.path_at(index);leaf=picker.leaf_at(index)
      path=path.to_a if path.respond_to?(:to_a)
      return nil unless path.is_a?(Array)
      if edge && defined?(Sketchup::Edge) && leaf.is_a?(Sketchup::Edge)
        path=path.dup;path.pop if path.last.equal?(leaf)
        leaf=face_of_edge(picker,path,leaf)
      end
      return nil unless leaf.is_a?(Sketchup::Face)
      path=path.dup
      path << leaf unless path.last.equal?(leaf)
      return nil unless path.last.equal?(leaf) && path[0...-1].all? { |entity| instance?(entity) }
      cache_key=[path,active]
      if immediate? && @pick_cache && (cached=@pick_cache[cache_key])
        return cached if path.all? { |entity| !entity.respond_to?(:valid?) || entity.valid? }
      end
      roots=@model.entities.to_a
      unless roots.include?(path.first)
        raise ExportError,'La cara no tiene una ruta de instancia completa.' if active.empty?
        context=entities_for(active.last)
        raise ExportError,'La ruta seleccionada no pertenece al contexto abierto.' unless context.include?(path.first)
        path=active+path
      end
      if !active.empty? && path[0,active.length]!=active
        raise ExportError,'La cara está fuera del contexto de edición abierto.'
      end
      collection=roots
      path.each_with_index do |entity,index|
        raise ExportError,'Ruta ambigua o modificada; volvé a apuntar a la pieza.' unless collection.include?(entity)
        collection=entities_for(entity) if index<path.length-1
      end
      instances=path[0...-1]
      return nil if instances.empty?
      piece_id=instances.map { |entity| persistent(entity) }.join('/')
      name=instances.last.name.to_s
      name=instances.last.definition.name.to_s if name.empty?
      target={'pieceId'=>piece_id,'faceIds'=>[persistent(leaf)],'_face'=>leaf,'_instances'=>instances,'name'=>name}
      if immediate?
        @pick_cache={} if @pick_cache.nil? || @pick_cache.length>64
        @pick_cache[cache_key]=target
      end
      target
    end
    def service_options(targets)
      allowed=%w[mode side scope axes catalogId materialUuid replacementKind sourceMaterialUuid paintScope edgeCount immediate immediatePiece]
      allowed << 'allowShared' if immediate?
      allowed << 'unpaint' if unpaint?
      options=@options.select { |key,_| allowed.include?(key) }.merge('targets'=>targets)
      # HER-02: the same request the palette's «Todas las iguales» sends (one operation, one Ctrl+Z).
      options.merge!('scope'=>'all','allowShared'=>true) if immediate? && @click_all
      options['removeFinish']=true if immediate? && @finish && options['scope']!='all'
      options
    end
    def target_data(target);target.slice('pieceId','faceIds');end
    def hover!(target)
      if immediate?
        return sample_hover!(target) if @sampling
        # Pick-local feedback only: no inventory, geometry classification,
        # catalog I/O, UUID validation or mutation until the actual click.
        @target=target;@preview=nil;@copy_triangles=[];@copy_outline=[]
        copies=copies_of(target);@shared_count=[copies.length,1].max;@shared_truncated=@occurrences.truncated?
        @hover={'pieceId'=>target['pieceId'],'faceId'=>target['faceIds'].first,'name'=>target['name'],'side'=>@options['side'],'edgeCount'=>edge_count,'scope'=>effective_scope,'sharedCount'=>@shared_count}
        @hover['sharedTruncated']=true if @shared_truncated
        @hover['depth']={'index'=>@depth,'count'=>@stack_count} if @stack_count>1
        verdict=verdict_for(target)
        current!(target,verdict && verdict['ok'] ? verdict['faces'] : nil)
        if verdict
          @hover['expandedFaceIds']=verdict['expandedFaceIds'];@hover['verdict']={'ok'=>verdict['ok'],'reason'=>verdict['reason']}
          @hover['verdict']['neutral']=true if verdict['neutral']
          @hover['restore']={'name'=>@restore['name']} if @restore && verdict['ok']
          thickness=thickness_check(verdict);@hover['thickness']=thickness if thickness
          sides=Array(verdict['sides'])
          unless sides.empty? # 0.8.53: the click changes them too, even when the broad faces already match
            @hover['sides']=sides.length;(@hover['current'] || {}).delete('same')
          end
          faces=verdict['ok'] ? verdict['faces']+sides : @options['mode']=='sheet' ? entities_for(target['_instances'].last).grep(Sketchup::Face) : [target['_face']]
          overlay_faces(target,faces)
          if verdict['ok'] && effective_scope=='all'
            # «Todas las iguales» (palette, or Ctrl held): every copy filled and outlined.
            main=[@triangles,@normal_line,@outline];own=target['_instances']
            copies.reject { |path| path==own }.first(COPY_DRAW_LIMIT).each do |path|
              overlay_faces(target.merge('_instances'=>path),faces);@copy_triangles.concat(@triangles);@copy_outline.concat(@outline)
            end
            @triangles,@normal_line,@outline=main
          end
          return emit(verdict['reason'].to_s,hover:true) if verdict['neutral']
          emit(verdict['ok'] ? hover_message : "No se puede #{clears_sheet? ? 'despintar' : 'pintar'} acá.",error:verdict['reason'],hover:true)
          return
        end
        if @options['mode']=='sheet'
          overlay_faces(target,entities_for(target['_instances'].last).grep(Sketchup::Face))
        else
          build_overlay(target);@outline=@face_outline
        end
        emit(hover_message,hover:true)
        return
      end
      result=@service.preview(service_options([target_data(target)]))
      @target=target;@preview=result
      @hover={'pieceId'=>target['pieceId'],'faceId'=>target['faceIds'].first,'name'=>target['name'],
              'affectedPaths'=>result.fetch('affectedPaths',[]),'faceCount'=>result['faceCount'] || result.fetch('faces',[]).length,
              'sharedCount'=>result['sharedCount'] || result.fetch('affectedPaths',[]).length,'side'=>@options['side']}
      build_preview_overlay(target,result)
      emit((result['warnings'] || []).join(' ').empty? ? 'Cara preparada; revisá la ruta y hacé clic para aplicar.' : result['warnings'].join(' '),hover:true)
    end
    def hover_message
      return 'Falta elegir un material.' if needs_material?
      return 'El material elegido ya no está en este modelo.' if material_lost?
      if effective_scope=='all' && @shared_count.to_i>1
        return "Clic para #{action_mode=='remove_edge' ? 'quitar el canto en' : clears_sheet? ? 'despintar' : 'pintar'} las #{@shared_count}#{@shared_truncated ? '+' : ''} iguales. Escape termina."
      end
      return 'Clic para volver este borde a su placa. Escape termina.' if @finish
      return 'Clic para despintar esta pieza. Escape termina.' if clears_sheet?
      {'sheet'=>'Clic para pintar esta pieza. Escape termina.','remove_edge'=>'Clic para quitar este canto. Escape termina.'}.fetch(action_mode,'Clic para pintar este canto. Escape termina.')
    end
    def overlay_faces(target,faces,outline:true)
      triangles=[];normals=[];edges=[]
      faces.each { |face| build_overlay(target.merge('_face'=>face));triangles.concat(@triangles);normals.concat(@normal_line);edges.concat(@face_outline) if outline }
      @triangles=triangles;@normal_line=@options['mode']=='sheet' ? [] : normals
      @outline=edges if outline
    end
    def build_preview_overlay(target,result)
      expanded=result.fetch('expandedTargets',[]).find { |row| row['pieceId']==target['pieceId'] }
      ids=expanded && expanded['faceIds']
      return build_overlay(target) unless ids.is_a?(Array) && !ids.empty?
      faces=entities_for(target['_instances'].last).grep(Sketchup::Face)
      triangles=[];normals=[]
      ids.each do |id|
        face=faces.find { |candidate| persistent(candidate)==id }
        raise ExportError,'Las caras de la vista previa cambiaron.' unless face
        build_overlay(target.merge('_face'=>face));triangles.concat(@triangles);normals.concat(@normal_line)
      end
      @triangles=triangles;@normal_line=normals
      @hover['expandedFaceIds']=ids if @hover
    end
    def onMouseMove(flags,x,y,view)
      @mouse=[x,y];key=nil
      modifiers_seen!(flags)
      sampling_released!(flags)
      copies_seen!(flags)
      # Pintura en vista (0.8.17): the bars and the strip are resolved BEFORE the
      # guard and the model pick; over them there is no piece pick at all.
      if (item=ui_item(view,x,y))
        @ui_hover=item;@bar_hover=%i[tab count none nav].include?(item[0]) ? item[1] : nil;@strip_hover=item[0]==:cell ? item[1] : nil
        @hover=nil;@target=nil;@preview=nil;@hit_key=nil;@failed_key=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[]
        emit(ui_hint(item),hover: :clear)
        return invalidate(view)
      end
      @ui_hover=nil;@bar_hover=nil;@strip_hover=nil
      verify_guard!
      target=hit(view,x,y)
      unless target
        @hover=nil;@target=nil;@preview=nil;@hit_key=nil;@failed_key=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[]
        @service.cancel;emit('Apuntá a una cara de una pieza.',hover: :clear);invalidate(view);return
      end
      key=[target['pieceId'],immediate? && @options['mode']=='sheet' && !@sampling ? nil : target['faceIds'],@generation,@depth,@stack_count,effective_scope,open_key]
      # An unexpected failure is not recomputed on every move: only a new key retries.
      return invalidate(view) if key==@failed_key
      unless key==@hit_key
        @failed_key=nil;hover!(target);@hit_key=key
      end
      invalidate(view)
    rescue StandardError=>error
      @hover=nil;@target=nil;@preview=nil;@hit_key=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[]
      @failed_key=error.is_a?(ExportError) ? nil : key
      @service.cancel;emit('No se puede preparar esta cara.',error:error.message,hover: :clear);invalidate(view)
    end
    def authorized!(result)
      raise ExportError,'Confirmá material, cara y alcance en la paleta antes de pintar.' unless @options['confirmed']==true
      shared=result['sharedCount'].to_i>1 || result.fetch('affectedPaths',[]).length>1
      if shared && @options['scope']=='all' && @options['allowShared']!=true
        raise ExportError,'Definición compartida: autorizá explícitamente el alcance en la paleta antes de pintar.'
      end
      if @options['authorizedPaths']
        paths=@options['authorizedPaths']
        raise ExportError,'Autorización de rutas inválida.' unless paths.is_a?(Array) && paths.all? { |path| path.is_a?(String) }
        raise ExportError,'El alcance cambió: revisá las rutas afectadas en la paleta.' unless (result.fetch('affectedPaths',[])-paths).empty?
      end
    end
    def queue(target)
      existing=@queued_targets.find { |row| row['pieceId']==target['pieceId'] }
      if existing;existing['faceIds']=(existing['faceIds']+target['faceIds']).uniq
      else;@queued_targets << target_data(target);end
      key=[target['pieceId'],target['faceIds'].first]
      @queued_overlays[key]={triangles:duplicate_points(@triangles),normal:duplicate_points(@normal_line)}
      emit('Cara agregada. Enter aplica todas las caras en una operación; Esc cancela.')
    end
    def apply_targets(targets)
      verify_guard!
      result=@service.preview(service_options(targets));authorized!(result)
      verify_guard!
      applied=@service.apply('token'=>result.fetch('token'),'confirmed'=>true)
      @queued_targets=[];@queued_overlays={};@hover=nil;@target=nil;@preview=nil;@hit_key=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[]
      emit(applied['changed'] ? 'Pintado aplicado. Podés deshacerlo con Undo.' : 'Las caras ya tenían ese material.',changed:applied['changed']==true)
    end
    def timed!(ok,changed)
      started=@click_started;@click_started=nil
      return unless @timing && started
      @timing.record('at'=>Time.now.utc.iso8601(3),'ms'=>((@clock.call-started)*1000).round(1),'mode'=>@options['mode'],'edgeCount'=>edge_count,
                     'scope'=>effective_scope,'changed'=>changed==true,'ok'=>ok)
    rescue StandardError
      nil
    end
    def onLButtonDown(flags,x,y,view)
      if immediate?
        # Tabs, counts and material cells always win over the model pick (0.8.17).
        if (item=ui_item(view,x,y))
          ui_click(item);return invalidate(view)
        end
        sampling_released!(flags)
        if needs_material? && !(@sampling || sample_flag?(flags))
          emit(NO_MATERIAL);return invalidate(view)
        end
        # The held key also travels in the click flags: a lost keyUp/keyDown never turns a sample into paint.
        return sample_click(view,x,y) if @sampling || sample_flag?(flags)
        @click_started=@clock.call
        copies_seen!(flags)
        # HER-02: Ctrl in THIS click's flags is the consent for every copy (never stored).
        @click_all=copies_flag?(flags)
        verify_guard!
        @pick_cache=nil
        target=hit(view,x,y,click:true)
        return unless target
        @shared_count=[copies_of(target).length,1].max;@shared_truncated=@occurrences.truncated?
        verdict=verdict_for(target)
        if verdict && verdict['neutral'] # HER-08: no band on this side, nothing to write
          timed!(true,false);clear;emit(verdict['reason']==NO_EDGE ? NOTHING_TO_REMOVE : verdict['reason'],changed:false);invalidate(view)
          return
        end
        # The hover verdict only anticipates a refusal: the service validates everything again.
        raise ExportError,verdict['reason'] if verdict && !verdict['ok']
        applied=@service.apply_immediate(service_options([target_data(target)]))
        @generation+=1;@last_error=nil
        timed!(true,applied['changed'])
        message=click_message(applied)
        clear
        emit(message,changed:applied['changed']==true)
        invalidate(view)
        return
      end
      onMouseMove(flags,x,y,view)
      return unless @target
      authorized!(@preview)
      if @options['batch']==true || (flags & SHIFT_MASK)!=0
        queue(@target)
      else
        apply_targets([target_data(@target)])
      end
      invalidate(view)
    rescue StandardError=>error
      timed!(false,false)
      lost=immediate? && material_lost? ? CHOOSE_OR_CLEAR : ''
      @service.cancel;emit("No se aplicó el #{clears_sheet? ? 'cambio' : 'pintado'}.",error:error.message+lost);invalidate(view)
    ensure
      @click_all=false
    end
    def click_message(applied)
      changed=applied['changed']==true
      if action_mode=='remove_edge'
        return 'Borde sin esa pintura: vuelve a su placa. Ctrl+Z deshace.' if changed && @finish
        return changed ? 'Canto quitado: la pieza vuelve a su placa. Hacé clic en otro; Ctrl+Z deshace.' : NOTHING_TO_REMOVE
      end
      if effective_scope=='all'
        count=[(applied['affectedPaths'] || []).length,@shared_count.to_i].max
        return changed ? "Despintadas las #{count} iguales. Ctrl+Z las deshace juntas." : ALREADY_BARE if clears_sheet?
        return changed ? "Pintadas las #{count} iguales. Ctrl+Z las deshace juntas." : 'Las iguales ya tienen este material. Hacé clic en otra.'
      end
      return changed ? 'Pieza despintada. Hacé clic en otra; Ctrl+Z deshace.' : ALREADY_BARE if clears_sheet?
      changed ? 'Pieza pintada. Hacé clic en otra; Ctrl+Z deshace.' : 'La pieza ya tiene este material. Hacé clic en otra.'
    end
    def keyboard_submode(backwards=false)
      clear
      if immediate?
        emit('Elegí Pintar pieza o Pintar canto en la paleta. Escape termina.')
        return
      end
      if @options['mode']=='sheet'
        @options['paintScope']=@options.fetch('paintScope','face')=='face' ? 'piece' : 'face'
      elsif %w[edge remove_edge].include?(@options['mode'])
        values=[1,2,4];position=values.index(@options.fetch('edgeCount',1)) || 0
        @options['edgeCount']=values[(position+(backwards ? -1 : 1))%values.length]
      else
        emit('Este modo se configura en la paleta; no se cambió ningún material.')
        return
      end
      emit('Submodo actualizado; se cancelaron las caras pendientes. Revisá el resaltado antes de hacer clic.')
    end
    def edge_label(count);count==1 ? '1 canto' : "#{count} cantos";end
    # Ctrl+Tab (immediate): 1 -> 2 opposite -> 4 -> 1, Shift reverses. Remembered.
    def cycle_edge_count(backwards=false)
      return emit('Los cantos por clic se eligen en modo canto (Tab cambia de modo).') unless %w[edge remove_edge].include?(@options['mode'])
      position=EDGE_COUNTS.index(@options.fetch('edgeCount',1)) || 0
      clear;@last_error=nil;@options['edgeCount']=EDGE_COUNTS[(position+(backwards ? -1 : 1))%EDGE_COUNTS.length]
      @remember.call(copy(@options)) if @remember
      emit("#{edge_label(@options['edgeCount'])} por clic. Revisá el resaltado antes de hacer clic.")
    end
    MODE_LABELS={'sheet'=>'Pintar pieza','edge'=>'Pintar canto','remove_edge'=>'Quitar canto'}.freeze
    # Tab / Shift+Tab (immediate, PINTURA-06): sheet <-> edge with the last
    # material of the destination mode, resolved by the controller (never installs).
    # 0.8.17 (placa → canto): the controller REFUSES (ExportError) a remembered
    # material that is not ready in this model (e.g. an edge used in another
    # model: «se instala al elegirlo»). In the view that refusal used to cancel
    # the switch; now the mode always changes, without material, and the strip
    # of the new mode is shown to choose one. The palette brush keeps refusing.
    def switch_mode(destination=nil)
      destination ||= @options['mode']=='sheet' ? 'edge' : 'sheet'
      missing="Elegí #{destination=='edge' ? 'un canto' : 'una placa'} en la paleta para usar Tab."
      reason=nil
      # 0.9.3: el modo vuelve como quedó («Sin material» a propósito). Sin ningún material recordado, sin material
      # despinta; con uno que no está listo en este modelo (reason) se pide elegir.
      options=if destination=='remove_edge'
                in_view? ? blank_options('remove_edge') : nil
              elsif @unpaint_modes[destination]
                blank_options(destination).merge('unpaint'=>true)
              else
                begin
                  @switch_mode && @switch_mode.call(destination)
                rescue StandardError=>error
                  raise unless in_view?
                  reason=error.is_a?(ExportError) ? error.message : 'No se pudo preparar el último material de este modo.'
                  nil
                end
              end
      options=blank_options(destination).merge(reason ? {} : {'unpaint'=>true}) if !options.is_a?(Hash) && in_view?
      return emit(missing) unless options.is_a?(Hash)
      clear;@last_error=nil;@options=copy(options).merge('scope'=>'unique','allowShared'=>false);note_unpaint!;refresh_recents!
      return emit("#{MODE_LABELS[destination]} · #{UNPAINT[destination]}#{in_view? ? " Para pintar, elegí #{destination=='edge' ? 'un canto' : 'una placa'} en la tira." : ''}") if unpaint?
      return emit("#{MODE_LABELS[destination]}. Hacé clic en el canto de una pieza para restaurar su placa; Tab vuelve a Pintar pieza.") if destination=='remove_edge'
      if material_missing?
        return emit("#{MODE_LABELS[destination]}. #{NO_MATERIAL}#{reason ? " (El último #{destination=='edge' ? 'canto' : 'material'} usado no está listo en este modelo: #{reason})" : ''}")
      end
      emit("#{MODE_LABELS[destination]}. Hacé clic en una pieza; Tab vuelve al otro modo.")
    rescue ExportError=>error
      emit('No se cambió de modo.',error:error.message)
    end
    def keyboard_material(backwards=false)
      return emit('Elegí un material desde la paleta para este modo.') unless @service.respond_to?(:material_choices)
      choices=@service.material_choices(service_options([]))
      return emit('No hay otro material nativo listo para este modo. Revisá la biblioteca.') if choices.empty?
      index=choices.index { |choice| choice['materialUuid']==@options['materialUuid'] } || (backwards ? 0 : -1)
      chosen=choices[(index+(backwards ? -1 : 1))%choices.length]
      return emit('El material seleccionado ya está activo.') if chosen['materialUuid']==@options['materialUuid']
      clear;@last_error=nil
      @options.merge!(chosen.slice('catalogId','materialUuid'));@options.delete('unpaint');note_unpaint!
      @options['scope']='unique' if immediate?
      # Simplificación punto 26: the chosen scope is the authorization; a new
      # material keeps it (one Ctrl+Z per click) instead of asking again.
      @options['allowShared']=@options['scope']=='all'
      refresh_recents!
      # Instant, through the limiter: drops a stale pending hover and resets the signature.
      emit("Material activo: #{chosen['name']}. Hacé clic en otra pieza.")
    end
    # 0.8.54: hasta SketchUp 2027, en Windows, onKeyDown puede traer mal las teclas modificadoras (documentado, sin
    # decir cómo). Lo único que se corrige es un caso reconocible: que llegue el código físico de la propia tecla (Tab,
    # 1 a 6). Ahí valen Ctrl, Mayús y Alt según sus propias teclas y el mouse; cualquier otro valor se usa tal cual.
    KEY_CODES={9=>15,49=>2,50=>3,51=>4,52=>5,53=>6,54=>7}.freeze
    MODIFIER_KEYS={16=>:SHIFT_MASK,17=>:CTRL_MASK,18=>:ALT_MASK}.freeze
    def key_flags(key,flags)
      value=flags.to_i
      return value unless KEY_CODES.key?(key) && (value & 0xFF)==KEY_CODES[key]
      return value unless Sketchup.respond_to?(:platform) && Sketchup.platform==:platform_win && self.class.sketchup_major<27
      @modifiers.to_i
    end
    def modifier_key!(key,down)
      name=MODIFIER_KEYS[key];return unless name
      mask=self.class.const_get(name);@modifiers=down ? @modifiers.to_i|mask : @modifiers.to_i&~mask
    end
    def modifiers_seen!(flags);@modifiers=flags&(SHIFT_MASK|CTRL_MASK|ALT_MASK) if flags.is_a?(Integer);end
    def onKeyDown(key,repeat,flags,view)
      modifier_key!(key,true);flags=key_flags(key,flags)
      repeated=repeat.is_a?(Integer) && repeat>1
      # PINTURA-07: held key -> temporary eyedropper (true keeps Alt off the Windows menu).
      if immediate? && @select_material && eyedropper_codes.include?(key)
        start_sampling(view) unless @sampling || repeated
        return true
      end
      # HER-02: holding Ctrl previews «Todas las iguales»; SketchUp keeps the key (false).
      if copies_gesture? && copies_codes.include?(key)
        copies_held!(true,view)
        return false
      end
      if key==27
        onCancel(0,view);true
      elsif key==13 && !@queued_targets.empty?
        apply_targets(copy(@queued_targets));invalidate(view);true
      elsif key==9
        verify_guard!
        return true if repeat.is_a?(Integer) && repeat>1
        # Shift as eyedropper key: Shift+Tab is a keyboard chord, not a sample.
        stop_sampling if @eyedropper_key=='shift'
        if immediate? && (flags & CTRL_MASK)!=0
          cycle_edge_count((flags & SHIFT_MASK)!=0)
        elsif immediate?
          switch_mode
        else
          keyboard_submode((flags & SHIFT_MASK)!=0)
        end
        invalidate(view);true
      elsif immediate? && [38,40].include?(key)
        verify_guard!
        return true if repeated
        change_depth(key==40 ? 1 : -1,view);invalidate(view);true
      elsif [37,38,39,40].include?(key)
        verify_guard!
        return true if repeated
        keyboard_material([37,38].include?(key));invalidate(view);true
      elsif immediate? && (49..54).include?(key) && recents_on?
        # PINTURA-04: 1..6 without modifiers = click on that recents square.
        return true if repeated || (flags.to_i & (SHIFT_MASK|CTRL_MASK|ALT_MASK))!=0
        verify_guard!
        choose_recent(key-49,keyboard:true);invalidate(view);true
      end
    rescue StandardError=>error
      @service.cancel;emit('No se aplicó la selección.',error:error.message);invalidate(view)
    end
    # SketchUp reasons: 0 Escape, 1 tool reselected, 2 Undo. Ctrl+Z (which the
    # messages recommend) must keep the operator in the brush.
    def onCancel(reason,view)
      stop_sampling
      case reason
      when 2
        @hover=nil;@target=nil;@preview=nil;@hit_key=nil;@failed_key=nil;@pick_cache=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[]
        @generation+=1;invalidate(view)
      when 1 then nil
      else
        begin
          stop(view)
        ensure
          @model.select_tool(nil) if @model.respond_to?(:select_tool)
        end
      end
    end
    # Esc, the controller (toolbar again, another Planos Santo tool, closing the
    # model) or an explicit stop: never selected again by the tray grace.
    def stop(view=nil)
      @stopped=true;@tray_pick_at=nil
      unobserve!;stop_sampling;@copies_held=false;clear;release_textures(view);@active=false;restore_transparency!;emit('Pintado cancelado; no se aplicaron las caras pendientes.')
      invalidate(view)
    end
    # ---- Hito 7 (DISENO_AVANZADO.md §2): immediate mode only. Hover, drawing,
    # the open menu, the eyedropper and the recents strip never write the model;
    # hide/show/rename are the only writes, each in ONE operation.
    ALT_MASK = Object.const_defined?(:ALT_MODIFIER_MASK) ? Object.const_get(:ALT_MODIFIER_MASK) : 32
    MF_ON = Object.const_defined?(:MF_CHECKED) ? Object.const_get(:MF_CHECKED) : 8
    MF_OFF = Object.const_defined?(:MF_UNCHECKED) ? Object.const_get(:MF_UNCHECKED) : 0
    def self.eyedropper_key!(value)
      raise ExportError,'Elegí Alt o Mayús como tecla del cuentagotas.' unless %w[alt shift].include?(value)
      value
    end
    def eyedropper_key=(value)
      @eyedropper_key=self.class.eyedropper_key!(value);stop_sampling
      invalidate(@model.active_view) if @model.respond_to?(:active_view)
      emit("Cuentagotas: sostené #{key_label} y hacé clic en una cara para tomar su material.")
    end
    def sample_flag?(flags)
      return false unless @select_material && flags.is_a?(Integer)
      (flags & (@eyedropper_key=='shift' ? SHIFT_MASK : ALT_MASK))!=0
    end
    def key_label;@eyedropper_key=='shift' ? 'Mayús' : 'Alt';end
    def eyedropper_codes
      names=@eyedropper_key=='shift' ? %i[VK_SHIFT] : %i[VK_ALT VK_MENU]
      ([@eyedropper_key=='shift' ? 16 : 18]+names.filter_map { |name| Object.const_get(name) if Object.const_defined?(name) }).uniq
    end
    # PINTURA-07: temporary eyedropper while the key is held.
    def start_sampling(view)
      @sampling=true;@hover=nil;@target=nil;@hit_key=nil;@failed_key=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[]
      emit("Cuentagotas: hacé clic en una cara para tomar su material. Soltá #{key_label} para volver al pincel.")
      onMouseMove(nil,*@mouse,view) if @mouse && view
      invalidate(view)
    end
    def stop_sampling
      @sample_flag_seen=false
      return false unless @sampling
      @sampling=false;@hover=nil;@target=nil;@hit_key=nil;@failed_key=nil;@triangles=[];@outline=[];@normal_line=[];@copy_triangles=[];@copy_outline=[];true
    end
    # HER-18: a lost keyUp (focus taken by a dialog, the key released outside
    # the view) left the eyedropper on. Once SketchUp's mouse flags have shown
    # the held key, flags without it mean it was released. Internal calls pass
    # nil flags; a platform that never reports the key keeps the old behaviour.
    def sampling_released!(flags)
      return false unless @sampling && flags.is_a?(Integer)
      if sample_flag?(flags)
        @sample_flag_seen=true;return false
      end
      return false unless @sample_flag_seen
      stop_sampling;emit("#{MODE_LABELS[@options['mode']]}: hacé clic en una pieza. Escape termina.")
      true
    end
    def onKeyUp(key,_repeat,_flags,view)
      modifier_key!(key,false)
      copies_held!(false,view) if copies_codes.include?(key) && @copies_held
      return false unless @sampling && eyedropper_codes.include?(key)
      stop_sampling;emit("#{MODE_LABELS[@options['mode']]}: hacé clic en una pieza. Escape termina.")
      onMouseMove(nil,*@mouse,view) if @mouse && view
      invalidate(view);true
    rescue StandardError=>error
      emit('No se pudo volver al pincel.',error:error.message);true
    end
    # Face material: front, else back, else inherited from the containers. Read only.
    def sample_info(target)
      face=target['_face'];material=face.material || face.back_material || @verdicts.inherited(target['_instances'])
      return {'name'=>'Sin material','status'=>'unpainted','catalogId'=>nil,'kind'=>nil,'reason'=>'Esta cara no tiene material para tomar.'} unless material
      name=(material.respond_to?(:display_name) ? material.display_name : material.name).to_s
      observation=defined?(MaterialResolver) ? MaterialResolver.observe_binding(material) : {'status'=>'absent'}
      binding=observation['status']=='valid' ? observation['binding'] : nil
      reason=if observation['status']=='invalid' then observation['error'] || 'El vínculo de este material es inválido; revisalo en la biblioteca.'
             elsif !binding then 'El material de esta cara no está vinculado a una ficha de Planos Santo; vinculalo en la biblioteca.'
             elsif !%w[sheet edge].include?(binding['kind']) then 'Solo se pueden tomar placas o cantos.'
             end
      {'name'=>name,'status'=>observation['status'],'catalogId'=>binding && binding['catalogId'],'kind'=>binding && binding['kind'],'uuid'=>binding && binding['uuid'],'reason'=>reason}
    end
    def sample_hover!(target)
      @target=target;@preview=nil;@copy_triangles=[];@copy_outline=[]
      info=sample_info(target);@sample_reason=info['reason']
      @hover={'pieceId'=>target['pieceId'],'faceId'=>target['faceIds'].first,'name'=>target['name'],'side'=>@options['side'],'sample'=>info.slice('name','status','catalogId','kind')}
      @hover['depth']={'index'=>@depth,'count'=>@stack_count} if @stack_count>1
      current!(target)
      build_overlay(target);@outline=@face_outline
      emit(info['reason'] ? 'No se puede tomar este material.' : "Clic para tomar «#{info['name']}»; no pinta.",error:info['reason'],hover:true)
    end
    def sample_click(view,x,y)
      verify_guard!
      @pick_cache=nil
      target=hit(view,x,y,click:true)
      return emit('Apuntá a una cara con material.') unless target
      take_sample!(target)
    rescue StandardError=>error
      emit('No se tomó el material; no se modificó el modelo.',error:error.message)
    ensure
      invalidate(view)
    end
    SAMPLE_MISMATCH='El material de esta cara no coincide con su ficha de biblioteca; revisalo en la biblioteca.'
    # Same flow for the eyedropper click and the context menu: never paints, never installs.
    def take_sample!(target)
      raise ExportError,'El cuentagotas no está disponible en esta herramienta.' unless @select_material
      info=sample_info(target)
      raise ExportError,info['reason'] if info['reason']
      options=@select_material.call(info['catalogId'],info['kind'])
      raise ExportError,'No se pudo preparar el material tomado. Elegilo en la paleta.' unless options.is_a?(Hash) && options['mode']==info['kind']
      raise ExportError,SAMPLE_MISMATCH unless options['materialUuid']==info['uuid']
      previous=@options['mode'];adopt_options!(options)
      # The next click changes meaning (e.g. Quitar canto -> Pintar canto): say it.
      changed=previous==@options['mode'] ? '' : " Modo: #{MODE_LABELS[@options['mode']]}."
      emit("Material tomado: #{info['name']}.#{changed} #{@sampling ? "Soltá #{key_label} para pintar con él." : 'Hacé clic en una pieza para pintar.'}")
    rescue ExportError=>error
      raise ExportError,material_failed(error,'')
    end
    def adopt_options!(options)
      clear;@last_error=nil;@options=copy(options).merge('scope'=>'unique','allowShared'=>false);note_unpaint!;refresh_recents!
    end
    # PINTURA-04: recents strip. The list is read only on activate/options/mode/material changes.
    RECENT_LIMIT=6
    STRIP_SIZE=28
    STRIP_GAP=6
    STRIP_MARGIN=12
    def material_mode;{'sheet'=>'sheet','edge'=>'edge'}[@options['mode']];end
    def recents_on?;immediate? && !@recents_source.nil? && !@select_material.nil? && !material_mode.nil?;end
    def refresh_recents!
      @recents=[];@strip_rows=[];@strip_page=0;@ui_layout=nil
      refresh_fichas!
      return unless recents_on?
      list=@recents_source.call(material_mode)
      @recents=(list.is_a?(Array) ? list : []).select { |row| row.is_a?(Hash) && row['catalogId'].is_a?(String) && !row['catalogId'].empty? }.first(RECENT_LIMIT).map do |row|
        {'catalogId'=>row['catalogId'],'materialUuid'=>row['materialUuid'].to_s,'name'=>row['name'].to_s,'color'=>row['color'].is_a?(Array) ? row['color'].first(3).map(&:to_i) : nil}
      end
      @strip_rows=@recents.map { |row| row.merge('state'=>'ready') }
      refresh_swatches!
    rescue StandardError
      @recents=[];@strip_rows=[]
    end
    # Pintura en vista: after the recents, the library materials of the mode, so
    # the strip is the material chooser (no palette). Read with the recents only.
    SWATCH_LIMIT=24
    def refresh_swatches!
      return unless in_view?
      list=@swatches_source.call(material_mode)
      # 0.8.33: rows flagged 'project' are the SKP's chosen materials: then a recent outside them goes too.
      rows=list.is_a?(Array) ? list.select { |row| row.is_a?(Hash) } : []
      if rows.any? { |row| row['project'] }
        allowed=rows.map { |row| row['catalogId'] }
        @strip_rows.select! { |row| allowed.include?(row['catalogId']) }
      end
      seen=@strip_rows.map { |row| row['catalogId'] }
      (list.is_a?(Array) ? list : []).each do |row|
        break if @strip_rows.length>=SWATCH_LIMIT
        next unless row.is_a?(Hash) && row['catalogId'].is_a?(String) && !row['catalogId'].empty? && !seen.include?(row['catalogId'])
        seen << row['catalogId']
        @strip_rows << {'catalogId'=>row['catalogId'],'materialUuid'=>row['materialUuid'].to_s,'name'=>row['name'].to_s,
                        'color'=>row['color'].is_a?(Array) ? row['color'].first(3).map(&:to_i) : nil,'state'=>row['state']=='installable' ? 'installable' : 'ready'}
      end
    rescue StandardError
      nil
    end
    # Palette brush only (the view brush draws its own strip in draw_ui).
    def strip_rects(view)
      return [] unless recents_on? && !ui_on? && !@strip_rows.empty? && view.respond_to?(:draw2d) && view.respond_to?(:vpheight)
      size=(STRIP_SIZE*ui_scale).round;bottom=view.vpheight.to_i-STRIP_MARGIN # whole pixels
      count=@strip_rows.length
      count=[count,((view.vpwidth.to_f-2*STRIP_MARGIN+STRIP_GAP)/(size+STRIP_GAP)).floor].min if view.respond_to?(:vpwidth)
      (0...[count,0].max).map { |index| left=STRIP_MARGIN+index*(size+STRIP_GAP);[left,bottom-size,left+size,bottom] }
    rescue StandardError
      []
    end
    def strip_index(view,x,y)
      strip_rects(view).index { |left,top,right,bottom| x>=left && x<=right && y>=top && y<=bottom }
    end
    def draw_strip(view)
      rects=strip_rects(view);return if rects.empty?
      rects.each_with_index do |rect,index|
        row=@strip_rows[index];active=!row['materialUuid'].empty? && row['materialUuid']==@options['materialUuid']
        fill(view,rect,row['color'] || [200,200,200])
        outline(view,rect,active ? [0,0,0] : [128,128,128],active ? 2 : 1)
        # Not yet in this model: a corner mark says «se instala al elegirlo».
        corner_mark(view,rect) if row['state']=='installable'
      end
      label=in_view? ? 'Materiales · clic para elegir (1–6 recientes)' : 'Recientes · clic o 1–6'
      view.draw_text(point_class.new(STRIP_MARGIN,(rects.first[1]-em_px(TEXT_SIZE)*1.4).round,0),label,text_options(view)) if view.respond_to?(:draw_text)
    rescue StandardError
      nil
    end
    # The recents lead the strip (some may have left it: project materials only).
    def recent_rows
      ids=@recents.map { |row| row['catalogId'] }
      @strip_rows.take_while { |row| ids.include?(row['catalogId']) }.length
    end
    # HER-10: keys 1–6 choose only among the recents and never install; a click
    # on the strip may install a library material (an explicit choice).
    def choose_recent(index,keyboard:false)
      return false if keyboard && index>=recent_rows
      row=recents_on? && @strip_rows[index]
      return false unless row
      verify_guard!
      install=!keyboard && (row['state']=='installable' || row['materialUuid'].empty?)
      raise ExportError,'Ese material todavía no está en este modelo: elegilo con un clic en la tira.' if keyboard && (row['state']!='ready' || row['materialUuid'].empty?)
      options=install && @pick_material ? @pick_material.call(row['catalogId'],material_mode) : @select_material.call(row['catalogId'],material_mode)
      raise ExportError,'No se pudo preparar el material elegido.' unless options.is_a?(Hash) && options['mode']==material_mode
      adopt_options!(options)
      emit("Material activo: #{row['name']}. Hacé clic en una pieza.");true
    rescue StandardError=>error
      emit('No se cambió el material.',error:material_failed(error,'No se pudo preparar el material elegido.'));true
    end
    # ---- Pintura en vista 0.8.17: interfaz dibujada en la vista, estilo taller.
    # Arriba, una barra oscura de pestañas (Pintar piezas · Pintar cantos · Quitar
    # canto) y, en los modos de canto, una franja clara «Cantos por clic 1 2 4».
    # Abajo, una tira oscura de materiales: «Sin material» (despinta) y una celda ancha por
    # material con su color y su nombre centrado; la activa lleva borde naranja.
    # Todo lo que cae dentro de estas bandas es interfaz: el clic y el hover se
    # resuelven ANTES que el pick del modelo y nunca eligen una pieza de abajo.
    # Escrito de cero (sin código ni recursos de OpenCutList).
    TABS=[['sheet','Pintar piezas'],['edge','Pintar cantos'],['remove_edge','Quitar canto']].freeze
    # 0.8.20 (Gabriel: «muy pixelado y chico»): sizes in logical pixels (×
    # UI.scale_factor, rounded to whole pixels); text in logical points.
    # 0.8.19 had a 30 px bar, 36 px strip and 10 px text.
    TOP_HEIGHT=40
    SUB_HEIGHT=38
    STRIP_HEIGHT=58 # cells 48 px high (5 px inset)
    STRIP_INSET=5
    TAB_MIN=150
    TAB_PAD=20
    COUNT_SIZE=30
    COUNT_GAP=8
    NONE_WIDTH=180
    CELL_MIN=170 # a usual name («Canto Roble Santana») fits at 13 pt
    CELL_MAX=260
    NAV_WIDTH=40
    UI_MARGIN=16
    TEXT_SIZE=13 # pt: tabs, cells, hints and tooltip (17 logical px)
    COUNT_TEXT=14 # pt: «1 2 4»
    NAV_TEXT=18 # pt: ‹ ›
    # 0.8.41: Santo Carpintero navy (the palette's #000028 family) instead of
    # the 0.8.17 brown; orange stays as the one «active» accent.
    ORANGE=[240,128,20].freeze
    BAND=[18,22,54].freeze
    BAND_HOVER=[40,46,92].freeze
    BAND_LINE=[64,70,116].freeze
    SUB_BAND=[243,244,249].freeze
    LIGHT_TEXT=[238,240,248].freeze
    DARK_TEXT=[22,24,48].freeze
    NAV_FILL=[32,37,78].freeze
    COUNT_FILL=[232,234,242].freeze
    COUNT_HOVER=[221,225,238].freeze
    COUNT_LINE=[192,197,218].freeze
    NONE_LINE=[96,102,140].freeze
    def ui_on?;in_view? && immediate? && %w[sheet edge remove_edge].include?(@options['mode']);end
    def edge_modes?;%w[edge remove_edge].include?(@options['mode']);end
    def strip_on?;ui_on? && %w[sheet edge].include?(@options['mode']);end
    # ---- 0.8.20 (calidad: «muy pixelado y chico»). ONE adjustment point for
    # every label drawn by the tool: font_size(view,pt). Text sizes are logical
    # points; the wanted em in view pixels is pt × 4/3 × UI.scale_factor.
    # 0.8.18 assumed View#draw_text's :size to be physical pixels that SketchUp
    # does not scale; the API docs speak of points and of DPI scaling, and
    # reports differ by version and platform. So the tool does not assume: it
    # asks View#text_bounds (2020+) how wide ten tabular digits are at size 100
    # with the same font (≈ 5.6 em in Segoe UI, Arial or SF), which gives view
    # pixels per :size unit whatever SketchUp does with DPI, and divides. A
    # :size scaled twice (too big) or not at all (too small) cannot happen.
    # Without text_bounds it falls back to 0.8.18's pixels.
    PT_PX=4.0/3
    PROBE='0000000000'
    PROBE_EM=5.6
    def em_px(pt);pt*PT_PX*ui_scale;end
    def size_unit(view)
      key=[ui_scale,ui_font,view.object_id]
      return @size_unit[1] if @size_unit && @size_unit[0]==key
      unit=nil
      if view.respond_to?(:text_bounds)
        options={size:100};options[:font]=ui_font if ui_font
        bounds=view.text_bounds(point_class.new(0,0,0),PROBE,options)
        width=bounds.respond_to?(:width) ? bounds.width.to_f : 0.0
        unit=width/(PROBE_EM*100) if width.finite? && width>0
        unit=nil unless unit && unit.between?(0.25,8.0) # nonsense measures are ignored
      end
      @size_unit=[key,unit];unit
    rescue StandardError
      @size_unit=[key,nil];nil
    end
    def font_size(view,pt);[(em_px(pt)/(size_unit(view) || 1.0)).round,1].max;end
    def ui_font
      return @ui_font if defined?(@ui_font)
      @ui_font=defined?(Sketchup) && Sketchup.respond_to?(:platform) && Sketchup.platform==:platform_win ? 'Segoe UI' : nil
    end
    def text_options(view,pt=TEXT_SIZE,bold=false)
      options={size:font_size(view,pt)};options[:bold]=true if bold
      options[:font]=ui_font if ui_font
      options
    end
    def text_constant(name);Object.const_defined?(name) ? Object.const_get(name) : nil;end
    # Text width in pixels: View#text_bounds (SketchUp 2020+) measured with the
    # same options used to draw; an estimate (0.55 em per character) without it.
    def text_width(view,text,pt=TEXT_SIZE,bold=false)
      if view.respond_to?(:text_bounds)
        bounds=view.text_bounds(point_class.new(0,0,0),text.to_s,text_options(view,pt,bold))
        return bounds.width.to_f if bounds.respond_to?(:width)
      end
      text.to_s.length*em_px(pt)*0.55
    rescue StandardError
      text.to_s.length*em_px(pt)*0.55
    end
    # 0.8.50: the end that tells two materials apart («18», «25 mm», «07 Mate»):
    # a number and the word after it, else the last word. Longest first.
    def name_ends(text)
      [text[/\s(\S*\d\S*\s+\S+)\s*\z/,1],text[/\s(\S+)\s*\z/,1]].compact
    end
    # Longest prefix + «…» + the end of the name that fits: measured (binary search,
    # cached per text, width and scale; draw runs on every frame) with text_bounds,
    # estimated without. An end that takes most of the space is dropped.
    def fit_text(view,text,width,pt=TEXT_SIZE)
      text=text.to_s
      return text if text_width(view,text,pt)<=width
      ending=name_ends(text).map { |part| " #{part}" }.find { |part| text_width(view,part,pt)<=width*0.6 } || ''
      unless view.respond_to?(:text_bounds)
        chars=[(width/(em_px(pt)*0.55)).floor-1-ending.length,1].max
        return text[0,chars].rstrip+'…'+ending
      end
      @fit_cache=nil if @fit_cache && @fit_cache.length>256
      key=[text,width.round,pt,ui_scale,view.object_id];@fit_cache||={}
      return @fit_cache[key] if @fit_cache.key?(key)
      low=1;high=[text.rstrip.length-ending.length,1].max
      high=text.length-1 if ending.empty?
      while low<high
        middle=(low+high+1)/2
        text_width(view,text[0,middle].rstrip+'…'+ending,pt)<=width ? low=middle : high=middle-1
      end
      @fit_cache[key]=text[0,low].rstrip+'…'+ending
    end
    # Line widths in logical pixels too: a 1 px border is 1/2/2 px at 100/150/200 %.
    def line_px(width);[(width*ui_scale).round,1].max;end
    # 0.8.63: lo que cambia entre las barras de la vista (Pintar y Herrajes): pestañas, título, ayuda y la franja clara
    # con sus opciones ({label:, items:[[clave, texto]]}, nil sin franja). 0.8.65: un [nil, texto] entre las opciones es el
    # título del grupo que sigue.
    def ui_tabs;TABS;end
    def ui_title;'PINTAR';end
    def ui_keys;'Tab cambia · Esc termina';end
    def ui_options
      {label:'Cantos por clic',items:EDGE_COUNTS.map { |count| ["count#{count}",count.to_s] }} if edge_modes?
    end
    # Bands and hit items for the current viewport, mode and strip page.
    # Item: [kind,key,rect,label]; kind :tab, :count, :none, :cell (key = row
    # index in @strip_rows), :nav (key 'prev'/'next'). Rect = [left,top,right,bottom].
    def ui_wrap_tabs?;false;end
    def ui_layout(view)
      return nil unless ui_on? && view.respond_to?(:draw2d) && view.respond_to?(:vpwidth) && view.respond_to?(:vpheight)
      s=ui_scale;width=view.vpwidth.to_f;height=view.vpheight.to_f;margin=UI_MARGIN*s
      key=[width,height,s,@options['mode'],edge_count,@strip_rows.map { |row| row['catalogId'] },@strip_page.to_i,ui_options]
      return @ui_layout[1] if @ui_layout && @ui_layout[0]==key
      top_h=TOP_HEIGHT*s;items=[];bands={top:[0.0,0.0,width,top_h]}
      # Tabs, centred when there is room; the title and the hint only when they fit.
      tabs=ui_tabs;title=ui_title
      widths=tabs.map { |_,label| [TAB_MIN*s,text_width(view,label)+2*TAB_PAD*s].max }
      title_w=text_width(view,title,TEXT_SIZE,true)+2*margin
      hint=ui_keys;hint_w=text_width(view,hint)+2*margin
      total=widths.sum
      # 0.9.3: en una vista angosta, una herramienta con muchas pestañas las pone en dos o tres renglones en vez de cortarles el nombre.
      rows=1;widest=ui_wrap_tabs? ? tabs.map { |_,label| text_width(view,label)+COUNT_GAP*2*s }.max : 0
      rows+=1 while rows<3 && (width-2*margin)/(tabs.length/rows.to_f).ceil<widest
      per_row=(tabs.length/rows.to_f).ceil
      if rows>1
        widths=widths.map { (width-2*margin)/per_row };total=widths.first*per_row;title_w=0;hint_w=0
      elsif total>width-2*margin
        widths=widths.map { (width-2*margin)/tabs.length };total=widths.sum;title_w=0;hint_w=0
      elsif total>width-title_w-hint_w
        hint_w=0
        title_w=0 if total>width-title_w
      end
      left=[(width-total)/2,title_w].max
      left=[left,width-hint_w-total].min if hint_w>0
      left=[left,margin].max if title_w.zero?
      tabs.each_with_index do |(mode,label),index|
        row,column=index.divmod(per_row);from=rows>1 ? left+column*widths[index] : left
        right=from+widths[index]
        items << [:tab,mode,[from,row*top_h,right,(row+1)*top_h],label];left=right if rows==1
      end
      top_h*=rows;bands[:top]=[0.0,0.0,width,top_h]
      bands[:title]=title_w>0 ? title : nil;bands[:hint]=hint_w>0 ? hint : nil
      bottom=top_h
      if (row=ui_options)
        sub_h=SUB_HEIGHT*s;bands[:sub]=[0.0,top_h,width,top_h+sub_h];bottom=top_h+sub_h
        label=row[:label];size=COUNT_SIZE*s;gap=COUNT_GAP*s
        # Un número va en un cuadrado; una palabra, en un botón a su medida.
        list=row[:items]
        measure=lambda { |rows| rows.map { |key,text| key.nil? ? text_width(view,text,TEXT_SIZE,true)+3*gap : text.length>1 ? text_width(view,text,TEXT_SIZE,true)+2*gap+gap : size } }
        sizes=measure.call(list)
        lead=text_width(view,label)+gap*2;group=lead+sizes.sum+(sizes.length-1)*gap
        if group>width-2*margin
          # Sin lugar: primero se van los títulos; si igual no entra, los botones se achican parejo.
          list=list.select(&:first);sizes=measure.call(list)
          label=nil;lead=0;group=sizes.sum+(sizes.length-1)*gap;room=width-2*margin-(sizes.length-1)*gap
          (sizes=sizes.map { |own| own*room/sizes.sum };group=width-2*margin) if sizes.sum>room
        end
        left=[(width-group)/2,margin].max
        bands[:sub_label]=[label,left,top_h+sub_h/2] if label
        left+=lead
        list.each_with_index do |(key,text),index|
          y=top_h+(sub_h-size)/2
          if key.nil? then (bands[:groups] ||= []) << [text,left+gap,top_h+sub_h/2]
          else items << [:count,key,[left,y,left+sizes[index],y+size],text]
          end
          left+=sizes[index]+gap
        end
      end
      bands[:top_bottom]=bottom
      if strip_on?
        strip_h=STRIP_HEIGHT*s;top=height-strip_h;inset=STRIP_INSET*s;bands[:strip]=[0.0,top,width,height]
        none_w=[NONE_WIDTH*s,width/3].min
        items << [:none,'none',[inset,top+inset,none_w,height-inset],'Sin material']
        rows=@strip_rows.length;room=width-none_w-inset
        if rows>0
          cell=[[room/rows,CELL_MIN*s].max,CELL_MAX*s].min
          per_page=[(room/cell).floor,1].max
          if rows>per_page
            per_page=[((room-2*NAV_WIDTH*s)/cell).floor,1].max
            cell=[(room-2*NAV_WIDTH*s)/per_page,CELL_MAX*s].min # the page fills the strip
            pages=(rows.to_f/per_page).ceil
            @strip_page=@strip_page.to_i.clamp(0,pages-1)
            first=@strip_page*per_page
            nav_left=width-2*NAV_WIDTH*s
            items << [:nav,'prev',[nav_left,top+inset,nav_left+NAV_WIDTH*s-inset,height-inset],'‹'] if @strip_page>0
            items << [:nav,'next',[nav_left+NAV_WIDTH*s,top+inset,width-inset,height-inset],'›'] if @strip_page<pages-1
          else
            @strip_page=0;first=0
          end
          left=none_w+inset
          (first...[first+per_page,rows].min).each do |index|
            items << [:cell,index,[left,top+inset,left+cell-inset,height-inset],@strip_rows[index]['name']];left+=cell
          end
        else
          bands[:empty]=[none_w+3*inset,top+strip_h/2,"No hay #{@options['mode']=='edge' ? 'cantos' : 'placas'} en la biblioteca: agregalos desde Materiales."]
        end
      end
      layout=whole_pixels(bands,items)
      @ui_layout=[key,layout];layout
    rescue StandardError
      nil
    end
    # Every band and item edge on a whole pixel (UI.scale_factor 1.25 or 1.5
    # gives fractions): fills stay sharp and neighbours share the same edge.
    def whole_pixels(bands,items)
      rounded=bands.to_h do |name,value|
        case name
        when :top,:sub,:strip then [name,value.map(&:round)]
        when :sub_label then [name,[value[0],value[1].round,value[2].round]]
        when :groups then [name,value.map { |text,x,y| [text,x.round,y.round] }]
        when :empty then [name,[value[0].round,value[1].round,value[2]]]
        when :top_bottom then [name,value.round]
        else [name,value]
        end
      end
      {bands:rounded,items:items.map { |kind,key,rect,label| [kind,key,rect.map(&:round),label] }}
    end
    def inside?(rect,x,y)
      rect && x>=rect[0] && x<=rect[2] && y>=rect[1] && y<=rect[3]
    end
    # [kind,key] under the cursor, [:band,nil] on an empty part of a band, nil on the model.
    def ui_item(view,x,y)
      if (layout=ui_layout(view))
        item=layout[:items].find { |_kind,_key,rect,| inside?(rect,x,y) }
        return [item[0],item[1]] if item
        bands=layout[:bands]
        return [:band,nil] if y<=bands[:top_bottom] || inside?(bands[:strip],x,y)
        return nil
      end
      index=strip_index(view,x,y) # palette brush: the old squares
      index ? [:cell,index] : nil
    end
    def bar_active?(key)
      key==@options['mode'] || (edge_modes? && key=="count#{edge_count}")
    end
    def bar_hint(key)
      return "#{edge_label(key.delete_prefix('count').to_i)} por clic (Ctrl+Tab también cambia)." if key.start_with?('count')
      return UNPAINT.fetch(@options['mode'],'') if key=='none'
      return 'Ver más materiales.' if key=='next'
      return 'Ver los materiales anteriores.' if key=='prev'
      {'sheet'=>'Pintar piezas: pinta las dos caras grandes y los lados del mismo material (Tab cambia de modo).',
       'edge'=>'Pintar cantos: pinta los cantos de la pieza (Tab cambia de modo).',
       'remove_edge'=>'Quitar canto: restaura la placa en el canto elegido; no necesita material.'}.fetch(key,'')
    end
    def cell_hint(index)
      row=@strip_rows[index] or return ''
      return "Reciente #{index+1}: #{row['name']}. Clic o tecla #{index+1} para usarlo; no pinta." if index<@recents.length
      "#{row['name']}. Clic para usarlo#{row['state']=='installable' ? ' (se instala en el modelo)' : ''}; no pinta."
    end
    def ui_hint(item)
      kind,key=item
      return cell_hint(key) if kind==:cell
      return 'Barra del pincel: elegí un modo o un material; no pinta.' if kind==:band
      bar_hint(key)
    end
    def ui_click(item)
      kind,key=item
      case kind
      when :tab,:count then bar_click(key)
      when :cell then choose_recent(key)
      when :none then clear_material!
      when :nav
        @strip_page=@strip_page.to_i+(key=='next' ? 1 : -1);@ui_layout=nil
        emit("Materiales · página #{@strip_page+1}.")
      end
    end
    def bar_click(key)
      verify_guard!
      key.start_with?('count') ? set_edge_count(key.delete_prefix('count').to_i) : switch_to(key)
    rescue StandardError=>error
      emit('No se cambió el modo.',error:error.is_a?(ExportError) ? error.message : 'No se pudo cambiar el modo.')
    end
    # «Sin material»: the brush keeps its mode and its clicks take the paint off
    # (0.9.3) until a material is chosen. Tool state only; nothing is written.
    def clear_material!
      return emit('Este modo no usa material.') unless %w[sheet edge].include?(@options['mode'])
      return emit(UNPAINT[@options['mode']]) if unpaint?
      clear;@last_error=nil;@options=blank_options(@options['mode']).merge('scope'=>'unique','allowShared'=>false,'unpaint'=>true);note_unpaint!
      emit("#{UNPAINT[@options['mode']]} Ctrl+Z deshace cada clic.")
    end
    def switch_to(destination)
      return emit("#{MODE_LABELS[destination]} ya está activo.") if destination==@options['mode']
      switch_mode(destination)
    end
    # Same options with the destination mode and no material (in-view only).
    def blank_options(mode)
      copy(@options).reject { |key,_| %w[catalogId materialUuid unpaint].include?(key) }
        .merge('mode'=>mode,'paintScope'=>mode=='sheet' ? 'piece' : 'face','immediatePiece'=>mode=='sheet',
               'edgeCount'=>mode=='sheet' ? 1 : (EDGE_COUNTS.include?(@options['edgeCount']) ? @options['edgeCount'] : 1))
    end
    def gl(name,fallback);Object.const_defined?(name) ? Object.const_get(name) : fallback;end
    def corners(left,top,right,bottom)
      klass=point_class;[[left,top],[right,top],[right,bottom],[left,bottom]].map { |x,y| klass.new(x,y,0) }
    end
    # 0.8.18 (calidad visual): a fill covers whole pixels (GL_QUADS on integer
    # corners); a line of width w runs w/2 inside the edge, so a 1 px or 3 px line
    # sits on pixel centres (.5) and a 2 px one on pixel edges: never a line
    # smeared over two half-lit rows by the view's anti-aliasing.
    def fill(view,rect,rgb,alpha=255)
      view.drawing_color=rgba(rgb,alpha);view.draw2d(gl(:GL_QUADS,7),corners(*rect.map(&:round)))
    end
    def outline(view,rect,rgb,width=1)
      left,top,right,bottom=rect.map(&:round);inset=width/2.0
      view.line_width=width if view.respond_to?(:line_width=)
      view.drawing_color=rgba(rgb,255);view.draw2d(gl(:GL_LINE_LOOP,2),corners(left+inset,top+inset,right-inset,bottom-inset))
      view.line_width=1 if view.respond_to?(:line_width=)
    end
    # Vertical 1 px separator on the last pixel column left of x.
    def separator(view,x,top,bottom,rgb)
      view.line_width=1 if view.respond_to?(:line_width=)
      view.drawing_color=rgba(rgb,255)
      view.draw2d(gl(:GL_LINES,1),[point_class.new(x.round-0.5,top.round,0),point_class.new(x.round-0.5,bottom.round,0)])
    end
    # «Se instala al elegirlo»: a small white square in the top-right corner
    # (a quad, not a triangle with an anti-aliased diagonal).
    def corner_mark(view,rect)
      left,top,right,bottom=rect.map(&:round);size=[(12*ui_scale).round,[right-left,bottom-top].min/2].min
      fill(view,[right-size,top,right,top+size],[255,255,255],235)
    end
    # Readable text on any swatch colour (perceived luminance).
    def contrast(rgb)
      r,g,b=rgb.to_a.first(3).map(&:to_f)
      0.299*r+0.587*g+0.114*b>150 ? DARK_TEXT : [255,255,255]
    end
    def text_color(rgb)
      Sketchup::Color.new(*rgb)
    rescue StandardError
      rgb
    end
    # Label on whole pixels. With View#text_bounds (2020+) the centred text is
    # measured and drawn from its rounded left edge (TextAlignLeft), so the
    # glyphs never start on half a pixel; without it, TextAlignCenter at a
    # rounded centre; without both constants, an estimated left.
    def draw_label(view,text,cx,cy,rgb,size:TEXT_SIZE,bold:false,align: :center)
      return unless view.respond_to?(:draw_text)
      options=text_options(view,size,bold).merge(color:text_color(rgb))
      left_align=text_constant(:TextAlignLeft);center_align=text_constant(:TextAlignCenter);middle=text_constant(:TextVerticalAlignCenter)
      if middle && left_align && (align!=:center || view.respond_to?(:text_bounds))
        left=align==:center ? cx-text_width(view,text,size,bold)/2.0 : cx
        return view.draw_text(point_class.new(left.round,cy.round,0),text,options.merge(align:left_align,vertical_align:middle))
      end
      if middle && center_align
        return view.draw_text(point_class.new(cx.round,cy.round,0),text,options.merge(align:center_align,vertical_align:middle))
      end
      left=align==:center ? cx-text_width(view,text,size,bold)/2 : cx
      view.draw_text(point_class.new(left.round,(cy-em_px(size)*0.7).round,0),text,options)
    end
    # ---- 0.8.20: a swatch shows the material's own texture when SketchUp can
    # draw it in 2D (View#load_texture + draw2d texture:/uvs:, SketchUp 2020+),
    # the flat material colour otherwise (older API, no texture, an image too
    # large, or any failure). One texture per material and tool session, from
    # the material already in the model (Texture#image_rep); never scaled up
    # from a small preview. Released when the tool is deactivated.
    TEXTURE_MAX_PIXELS=2048*2048
    TEXTURE_LIMIT=64
    def swatch_texture(view,row)
      uuid=row['materialUuid'].to_s
      return nil if uuid.empty? || !view.respond_to?(:load_texture) || !defined?(MaterialResolver) || !@model.respond_to?(:materials)
      @textures||={}
      return @textures[uuid] if @textures.key?(uuid)
      material_texture(view,uuid,@model.materials.to_a.find { |m| MaterialResolver.observe_binding(m).dig('binding','uuid')==uuid })
    end
    # Same cache for a material already in hand (the tooltip's «what it has today»).
    def material_texture(view,key,material)
      return nil unless view.respond_to?(:load_texture)
      @textures||={}
      return @textures[key] if @textures.key?(key)
      return nil if @textures.length>=TEXTURE_LIMIT # many textured materials hovered: colour from here on
      @textures[key]=nil # a failure is not retried on every frame
      texture=material && material.respond_to?(:texture) ? material.texture : nil
      return nil unless texture && texture.respond_to?(:image_rep)
      if texture.respond_to?(:image_width) && texture.respond_to?(:image_height)
        return nil if texture.image_width.to_i*texture.image_height.to_i>TEXTURE_MAX_PIXELS
      end
      rep=texture.image_rep(false)
      return nil unless rep && rep.width.to_i>0 && rep.height.to_i>0
      id=view.load_texture(rep)
      return nil unless id
      @texture_view=view
      @textures[key]=[id,rep.width.to_f,rep.height.to_f]
    rescue StandardError
      nil
    end
    def release_textures(view=nil)
      view||=@texture_view
      (@textures || {}).each_value do |entry|
        next unless entry && view && view.respond_to?(:release_texture)
        begin
          view.release_texture(entry[0])
        rescue StandardError
          nil
        end
      end
      @textures={};@texture_view=nil
    end
    # The centre of the image covers the cell without stretching. Screen corners
    # top-left, top-right, bottom-right, bottom-left; image v=1 is its top row.
    def texture_uvs(rect,texture_w,texture_h)
      left,top,right,bottom=rect;cell=(right-left).to_f/[(bottom-top).to_f,1.0].max;image=texture_w/texture_h
      su=[1.0,cell/image].min;sv=[1.0,image/cell].min;u0=(1-su)/2;v0=(1-sv)/2
      [[u0,v0+sv,0],[u0+su,v0+sv,0],[u0+su,v0,0],[u0,v0,0]]
    end
    def draw_texture(view,rect,texture)
      id,texture_w,texture_h=texture;rect=rect.map(&:round)
      view.drawing_color=rgba([255,255,255],255) # no tint
      view.draw2d(gl(:GL_QUADS,7),corners(*rect),texture:id,uvs:texture_uvs(rect,texture_w,texture_h))
      true
    rescue StandardError
      false
    end
    # Over a texture the name sits on a plate of the material's mean colour, so
    # contrast() still picks a readable text colour.
    def label_plate(view,text,cx,cy,rgb,bold)
      s=ui_scale;half=(text_width(view,text,TEXT_SIZE,bold)/2.0+8*s).ceil;h=(em_px(TEXT_SIZE)*0.8).ceil
      fill(view,[cx.round-half,cy.round-h,cx.round+half,cy.round+h],rgb,215)
    end
    def draw_ui(view)
      layout=ui_layout(view);return unless layout
      bands=layout[:bands];s=ui_scale
      fill(view,bands[:top],BAND,245)
      draw_label(view,bands[:title],UI_MARGIN*s,bands[:top][3]/2,LIGHT_TEXT,bold:true,align: :left) if bands[:title]
      draw_label(view,bands[:hint],bands[:top][2]-UI_MARGIN*s-text_width(view,bands[:hint]),bands[:top][3]/2,MUTED_TEXT,align: :left) if bands[:hint]
      if bands[:sub]
        fill(view,bands[:sub],SUB_BAND,240)
        label,x,y=bands[:sub_label];draw_label(view,label,x,y,DARK_TEXT,bold:true,align: :left) if label
        (bands[:groups] || []).each { |text,at,middle| draw_label(view,text,at,middle,DARK_TEXT,bold:true,align: :left) }
      end
      if bands[:strip]
        fill(view,bands[:strip],BAND,245)
        empty=bands[:empty];draw_label(view,empty[2],empty[0],empty[1],LIGHT_TEXT,align: :left) if empty
      end
      layout[:items].each { |item| draw_item(view,*item) }
    rescue StandardError=>error
      callback_failed('draw (barra del pincel)',error)
    end
    def draw_item(view,kind,key,rect,label)
      left,top,right,bottom=rect;s=ui_scale;hover=@ui_hover==[kind,key]
      cx=(left+right)/2;cy=(top+bottom)/2;width=right-left
      case kind
      when :tab
        active=bar_active?(key)
        fill(view,rect,active ? ORANGE : hover ? BAND_HOVER : BAND,active ? 255 : 245)
        separator(view,right,top,bottom,BAND_LINE)
        draw_label(view,fit_text(view,label,width-16*s),cx,cy,active ? [255,255,255] : LIGHT_TEXT,bold:active)
      when :count
        active=bar_active?(key)
        fill(view,rect,active ? [255,255,255] : hover ? COUNT_HOVER : COUNT_FILL)
        outline(view,rect,active ? ORANGE : COUNT_LINE,line_px(active ? 2 : 1))
        draw_label(view,label.length>1 ? fit_text(view,label,width-2*s) : label,cx,cy,DARK_TEXT,size:label.length>1 ? TEXT_SIZE : COUNT_TEXT,bold:active)
      when :none
        active=unpaint? # 0.9.3: rellena, para que se vea que el clic saca y no pinta
        fill(view,rect,active ? ORANGE : [250,250,250])
        outline(view,rect,active || hover ? [255,255,255] : NONE_LINE,line_px(active ? 2 : 1))
        text=active ? (@options['mode']=='edge' ? 'Quitando cantos' : 'Despintando') : label
        draw_label(view,fit_text(view,text,width-16*s),cx,cy,active ? [255,255,255] : DARK_TEXT,bold:active)
      when :cell
        row=@strip_rows[key];color=row['color'] || [200,200,200]
        active=!row['materialUuid'].to_s.empty? && row['materialUuid']==@options['materialUuid']
        texture=swatch_texture(view,row)
        textured=texture && draw_texture(view,rect,texture)
        fill(view,rect,color) unless textured # one flat quad: the material colour, nothing tessellated
        corner_mark(view,rect) if row['state']=='installable' # not in this model yet
        outline(view,rect,active ? ORANGE : hover ? [255,255,255] : BAND_LINE,line_px(active ? 3 : hover ? 2 : 1))
        text=fit_text(view,label,width-24*s)
        label_plate(view,text,cx,cy,color,active) if textured
        draw_label(view,text,cx,cy,contrast(color),bold:active)
      when :nav
        fill(view,rect,hover ? BAND_HOVER : NAV_FILL)
        draw_label(view,label,cx,cy,LIGHT_TEXT,size:NAV_TEXT,bold:true)
      end
    end
    # PINTURA-11: arrows down/up walk the stack; the hover event is sent at once.
    def change_depth(delta,view)
      return emit('No hay otra pieza bajo el cursor.') unless @mouse && @stack_count>1
      @depth+=delta;@hit_key=nil;@hover_sent_at=nil
      onMouseMove(nil,*@mouse,view)
    end
    # PINTURA-13: only the immediate brush replaces SketchUp's context menu.
    def respond_to?(name,include_all=false)
      return false if name.to_s=='getMenu' && @options.is_a?(Hash) && !immediate?
      super
    end
    def getMenu(menu,_flags=0,x=nil,y=nil,view=nil)
      return false unless immediate?
      onMouseMove(nil,x,y,view) if view && x && y && @mouse!=[x,y]
      target=@hover && @target && @hover['pieceId']==@target['pieceId'] ? @target : nil
      item=lambda do |text,checked=nil,&action|
        id=menu.add_item(text) { menu_action(view,&action) }
        menu.set_validation_proc(id) { checked.call ? MF_ON : MF_OFF } if checked && menu.respond_to?(:set_validation_proc)
      end
      separator=lambda { menu.add_separator if menu.respond_to?(:add_separator) }
      if target
        item.call('Tomar el material de esta cara') { take_sample!(target) } if @select_material
        item.call('Ocultar esta pieza') { hide_piece!(target) }
        item.call('Mostrar las piezas ocultadas desde el pincel') { show_hidden! } unless hidden_by_tool.empty?
        item.call('Renombrar pieza…') { rename_piece!(target) }
        if %w[edge remove_edge].include?(@options['mode'])
          separator.call
          {1=>'1 canto',2=>'2 cantos opuestos',4=>'4 cantos'}.each { |count,text| item.call(text,lambda { edge_count==count }) { set_edge_count(count) } }
        end
        separator.call
      end
      item.call('Resaltar lo que falta pintar',lambda { @missing==true }) { set_view_options('highlightMissing'=>!@missing) }
      item.call('Transparencia (rayos X)',lambda { transparency==true }) { toggle_view_transparency }
      true
    rescue StandardError=>error
      emit('No se pudo armar el menú del pincel.',error:error.message);false
    end
    def menu_action(view)
      verify_guard!;yield
    rescue StandardError=>error
      emit('No se aplicó la acción del menú.',error:error.message)
    ensure
      invalidate(view)
    end
    def piece_entity!(target,verb)
      instances=target['_instances']
      raise ExportError,'La pieza ya no existe; apuntala de nuevo.' unless instances.all? { |entity| !entity.respond_to?(:valid?) || entity.valid? }
      raise ExportError,"La pieza o un contenedor está bloqueado; no se #{verb}." if instances.any? { |entity| entity.respond_to?(:locked?) && entity.locked? }
      instances.last
    end
    # RB-08 (0.8.46): verifica que SketchUp abra y confirme la operación; si algo falla a medias, la deshace entera.
    def operation!(name)
      started=false
      raise ExportError,'SketchUp no pudo iniciar la operación; no se cambió nada.' unless @model.start_operation(name,true)
      started=true
      yield
      raise ExportError,'SketchUp no confirmó la operación; no se cambió nada.' unless @model.commit_operation
      started=false
    rescue StandardError
      @model.abort_operation if started
      raise
    end
    def after_write!(message)
      @generation+=1;@last_error=nil;clear;emit(message,changed:true)
    end
    # HER-04: inside a container with copies, the name and the visibility of a
    # piece live in the shared definition: every copy changes. Ask first.
    def confirm_copies!(target,verb,participle)
      shared=shared_container(target['_instances'])
      return true unless shared
      where=shared[:total]==shared[:count] ? "en las #{shared[:count]}" : "en sus #{shared[:total]} apariciones"
      unless defined?(UI) && UI.respond_to?(:messagebox)
        raise ExportError,"Esta pieza está dentro de «#{shared[:name]}», que tiene #{copies_text(shared[:count])}, y esta versión de SketchUp no permite preguntar antes de cambiarlas todas. No se #{participle} nada."
      end
      yes=Object.const_defined?(:IDYES) ? Object.const_get(:IDYES) : 6
      buttons=Object.const_defined?(:MB_YESNO) ? Object.const_get(:MB_YESNO) : 4
      text="Esta pieza está dentro de «#{shared[:name]}», que tiene #{copies_text(shared[:count])}. Se va a #{verb} #{where}. ¿Seguir?"
      return true if UI.messagebox(text,buttons)==yes
      emit("Cancelado: no se #{participle} nada; el modelo quedó como estaba.")
      false
    end
    def hide_piece!(target)
      entity=piece_entity!(target,'ocultó')
      return unless confirm_copies!(target,'ocultar','ocultó')
      entity=piece_entity!(target,'ocultó') # the question is modal: check again
      operation!('Ocultar pieza Planos Santo') { entity.hidden=true }
      @hidden_by_tool << entity unless @hidden_by_tool.any? { |other| other.equal?(entity) }
      after_write!('Pieza oculta. «Mostrar las piezas ocultadas desde el pincel» la vuelve a mostrar; Ctrl+Z deshace.')
    end
    # Pieces this tool hid in this session that still exist and are still hidden.
    def hidden_by_tool
      @hidden_by_tool.select! { |entity| (!entity.respond_to?(:valid?) || entity.valid?) && entity.respond_to?(:hidden?) && entity.hidden? }
      @hidden_by_tool
    end
    def show_hidden!
      entities=hidden_by_tool.reject { |entity| entity.respond_to?(:locked?) && entity.locked? }
      return emit('No hay piezas ocultadas desde el pincel para mostrar.') if entities.empty?
      operation!('Mostrar piezas Planos Santo') { entities.each { |entity| entity.hidden=false } }
      @hidden_by_tool.reject! { |entity| entities.any? { |shown| shown.equal?(entity) } }
      after_write!("#{entities.length==1 ? 'Se mostró 1 pieza' : "Se mostraron #{entities.length} piezas"}. Ctrl+Z deshace.")
    end
    def rename_piece!(target)
      entity=piece_entity!(target,'renombró')
      raise ExportError,'Esta versión de SketchUp no permite pedir el nombre desde el pincel.' unless defined?(UI) && UI.respond_to?(:inputbox) && defined?(NameManager)
      current=entity.name.to_s;current=target['name'].to_s if current.empty?
      answer=UI.inputbox(['Nombre'],[current],'Renombrar pieza')
      return emit('Renombrado cancelado; no se modificó el modelo.') unless answer.is_a?(Array)
      name=NameManager.clean(answer.first,80)
      entity=piece_entity!(target,'renombró') # the dialog is modal: check again
      return emit('El nombre no cambió.') if name==entity.name.to_s
      return unless confirm_copies!(target,'renombrar','renombró')
      entity=piece_entity!(target,'renombró')
      # 0.8.41: el mismo nombre en la instancia y en su definición (make_unique solo de esta pieza si otras piezas
      # con otro nombre la comparten), en una sola operación.
      names=NameManager.new(@model);plan=names.definition_plan([[entity,name]])
      # HER-16: say when the piece leaves the definition it shared, and why it could not.
      step=plan[:steps].find { |row| row[:unique] && row[:unique].any? { |user| user.equal?(entity) } }
      separated=step ? [names.users_of(step[:definition]).length-step[:unique].length,0].max : 0
      notes=plan[:notes].map { |_entity,note| note.to_s }
      # RB-08: la guía guardada lleva el mismo nombre (si no, la ventana mostraba el viejo y el próximo guardado con
      # Sincronizar nombres lo volvía atrás). En la misma operación: un Ctrl+Z deshace todo.
      guide,guide_note=renamed_guide(entity,name)
      operation!('Renombrar pieza Planos Santo') do
        entity.name=name
        raise ExportError,'SketchUp no aceptó el nombre de la pieza.' unless entity.name==name
        notes.concat(names.write_definition_names!(plan).map { |_entity,note| note.to_s })
        @model.set_attribute(GuideStore::DICTIONARY,GuideStore::KEY,guide) if guide
      end
      separated=0 if notes.any? { |note| note.include?('no separó') }
      done=if separated>1 then "Pieza renombrada y separada de sus #{separated} copias: #{name}."
           elsif separated==1 then "Pieza renombrada y separada de su copia: #{name}."
           else "Pieza renombrada: #{name}."
           end
      after_write!([done,*notes.uniq,guide_note,'Ctrl+Z deshace.'].compact.join(' '))
    end
    # RB-08: la guía con el nuevo nombre en cada aparición de la pieza ([JSON, aviso]); [nil, nil] si la pieza no
    # está en la guía. Con obra, la guía guarda el nombre base y arma el completo (obra, módulo y pieza) como hace la
    # ventana; si no entra, o la guía no se puede leer, no se toca y se avisa.
    def renamed_guide(entity,name)
      store=GuideStore.new(@model)
      guide=begin
        store.read
      rescue ExportError
        return [nil,'La guía guardada no se pudo leer: no se actualizó; revisá el nombre en Muebles.']
      end
      id=entity.persistent_id.to_s;work=guide['workCode'].to_s;full=nil;changed=false
      guide['furniture'].each do |furniture|
        naming=furniture['naming'].is_a?(Hash) ? furniture['naming'] : nil
        furniture['pieces'].each do |piece|
          next unless piece['id'].to_s.split('/').last==id
          prefix=work.empty? ? '' : "#{[work,naming ? naming['moduleCode'].to_s : ''].reject(&:empty?).join(' ')} "
          base=!prefix.empty? && name.start_with?(prefix) && name.length>prefix.length ? name[prefix.length..] : name
          full=work.empty? ? base : "#{prefix}#{base}".gsub(/\s+/,' ').strip
          return [nil,"La guía no se actualizó: «#{full}» supera 80 caracteres."] if full.length>80
          row=naming && naming['bases'].is_a?(Array) ? naming['bases'].find { |entry| entry.is_a?(Hash) && entry['id']==piece['id'] } : nil
          next if piece['name']==full && (!row || row['base']==base)
          piece['name']=full;changed=true
          row['base']=base if row
        end
      end
      return [nil,nil] unless changed
      guide['revision']+=1
      json=JSON.generate(guide)
      return [nil,'La guía no se actualizó: supera el límite.'] if json.bytesize>GuideStore::LIMIT
      [json,full==name ? 'La guía también quedó con este nombre.' : "En la guía queda «#{full}» (obra y módulo); se aplica en SketchUp al guardar con Sincronizar nombres."]
    end
    def set_edge_count(count)
      return emit('Los cantos por clic se eligen en modo canto.') unless %w[edge remove_edge].include?(@options['mode']) && EDGE_COUNTS.include?(count)
      clear;@last_error=nil;@options['edgeCount']=count
      @remember.call(copy(@options)) if @remember
      emit("#{edge_label(count)} por clic. Revisá el resaltado antes de hacer clic.")
    end
    # PINTURA-14: a view option, no operation and no Undo; entities are untouched.
    def self.toggle_transparency(model)
      options=model.respond_to?(:rendering_options) ? model.rendering_options : nil
      raise ExportError,'Esta versión de SketchUp no permite cambiar la transparencia desde el pincel.' unless options && options.respond_to?(:[]) && options.respond_to?(:[]=)
      value=options['ModelTransparency']!=true
      options['ModelTransparency']=value
      value
    end
    # HER-17: rendering options are saved with the model. The value the brush
    # found is put back when it ends, unless someone changed it meanwhile.
    def toggle_view_transparency
      before=transparency
      value=self.class.toggle_transparency(@model)
      (@transparency_saved=true;@transparency_before=before==true) unless @transparency_saved
      @transparency_set=value
      emit(value ? 'Transparencia activada: se ve a través de las piezas.' : 'Transparencia desactivada.')
      value
    end
    def restore_transparency!
      return false unless @transparency_saved
      @transparency_saved=false
      return false if @transparency_set==@transparency_before
      options=@model.rendering_options
      return false unless options['ModelTransparency']==@transparency_set
      options['ModelTransparency']=@transparency_before
      true
    rescue StandardError
      false
    end
    def transparency
      return nil unless @model.respond_to?(:rendering_options)
      value=@model.rendering_options['ModelTransparency']
      value.nil? ? nil : value==true
    rescue StandardError
      nil
    end
    def set_view_options(options)
      raise ExportError,'Opciones de vista inválidas.' unless options.is_a?(Hash)
      if options.key?('highlightMissing')
        value=options['highlightMissing']
        raise ExportError,'«Resaltar lo que falta» debe ser verdadero o falso.' unless [true,false].include?(value)
        @missing=value;@missing_state=nil
      end
      invalidate(@model.active_view) if @model.respond_to?(:active_view) # the palette has no view: redraw now
      emit(@missing ? 'Resaltando en rojo las piezas sin placa.' : 'Resaltado de lo que falta pintar apagado.')
      status
    end
    # F-PINT-C: leaf pieces evaluated once per generation (never writes, never
    # reads the catalog); one geometry failure only marks that piece.
    MISSING_LIMIT=500
    MISSING_DRAW_LIMIT=300
    MISSING_BUDGET=0.15
    def missing_summary
      return {'enabled'=>false,'withoutSheet'=>0,'evaluated'=>0,'truncated'=>false} unless @missing && immediate?
      ensure_missing![:summary].dup
    rescue StandardError
      {'enabled'=>true,'withoutSheet'=>0,'evaluated'=>0,'truncated'=>true,'error'=>'No se pudo evaluar lo que falta pintar.'}
    end
    def ensure_missing!
      return @missing_state if @missing_state && @missing_state[:generation]==@generation && @missing_open==open_key
      @missing_open=open_key
      @missing_state=begin
        compute_missing
      rescue StandardError
        # Cached for this generation: a broken model never retries on every emit/draw.
        {generation:@generation,summary:{'enabled'=>true,'withoutSheet'=>0,'evaluated'=>0,'truncated'=>true,'error'=>'No se pudo evaluar lo que falta pintar.'},pieces:{},triangles:[]}
      end
    end
    # Visible on screen: no hidden instance and no hidden tag on the path.
    def visible_path?(path)
      path.none? do |entity|
        (entity.respond_to?(:hidden?) && entity.hidden?) || (entity.respond_to?(:visible?) && !entity.visible?) ||
          (entity.respond_to?(:layer) && entity.layer.respond_to?(:visible?) && !entity.layer.visible?)
      end
    end
    # Results are kept per definition, inherited material, scale and face/material
    # fingerprint across generations, so a click only re-evaluates what changed;
    # the whole pass is bounded by MISSING_BUDGET seconds (partial -> truncated).
    def missing_fingerprint(entity)
      entities_for(entity).grep(Sketchup::Face).map { |face| [face.object_id,face.material&.object_id,face.back_material&.object_id] }.hash
    end
    def compute_missing
      summary={'enabled'=>true,'withoutSheet'=>0,'evaluated'=>0,'truncated'=>false};pieces={};triangles=[]
      state={generation:@generation,summary:summary,pieces:pieces,triangles:triangles}
      native=@verdicts.native
      return state unless native
      main=[@triangles,@normal_line];leaf={}.compare_by_identity;prints={}.compare_by_identity;drawn=0
      @missing_results={} if !@missing_results || @missing_results.length>2000
      started=@clock.call;memo={}
      paths=@occurrences.all_paths(@generation).select do |path|
        entity=path.last
        begin
          leaf.fetch(entity.definition) { leaf[entity.definition]=leaf_piece?(entity) } && visible_path?(path)
        rescue StandardError
          false
        end
      end
      limit=@missing_limit || MISSING_LIMIT
      summary['truncated']=paths.length>limit || @occurrences.truncated?
      paths.first(limit).each do |path|
        if @clock.call-started>MISSING_BUDGET
          summary['truncated']=true;break
        end
        begin
          inherited=@verdicts.inherited(path);definition=path.last.definition
          print=prints.fetch(definition) { prints[definition]=missing_fingerprint(path.last) }
          key=[definition.guid.to_s,inherited&.object_id,@verdicts.scales(path),print]
          result=@missing_results.key?(key) ? @missing_results[key] : (@missing_results[key]=evaluate_missing(native,path,inherited,memo))
          piece_id=path.map { |entity| persistent(entity) }.join('/')
          summary['evaluated']+=1;pieces[piece_id]=result
          next unless result['withoutSheet']
          summary['withoutSheet']+=1
          next if (drawn+=1)>MISSING_DRAW_LIMIT
          overlay=[]
          entities_for(path.last).grep(Sketchup::Face).each { |face| build_overlay({'_instances'=>path,'_face'=>face});overlay.concat(@triangles) }
          triangles.concat(overlay)
        rescue StandardError
          next
        end
      end
      state
    ensure
      @triangles,@normal_line=main if main
    end
    def leaf_piece?(entity)
      entities=entities_for(entity)
      entities.any? { |e| e.is_a?(Sketchup::Face) } && entities.none? { |e| instance?(e) }
    end
    def evaluate_missing(native,path,inherited,memo={})
      node={'_entity'=>path.last,'_parents'=>path[0...-1],'id'=>nil}
      faces=native.faces(node)
      edge=lambda { |face| native.edge_material?(face.material) || native.edge_material?(face.back_material) }
      axes=begin
        native.automatic_axes(node)
      rescue ExportError
        nil
      end
      broad=begin
        raise ExportError,'sin ejes' unless axes
        native.expanded_faces(node,[faces.first],{'mode'=>'sheet','axes'=>axes,'paintScope'=>'piece',memo:memo})
      rescue ExportError
        faces.reject(&edge)
      end
      without=broad.none? { |face| @verdicts.sheet?(face.material || inherited) || @verdicts.sheet?(face.back_material || inherited) }
      edges=begin
        frame=axes && native.boundary_frame(node,{'axes'=>axes,memo:memo})
        frame && {'done'=>frame[:axes].flat_map { |axis| [[axis,'min'],[axis,'max']] }.count { |side| (group=frame[:groups][side]) && !group.empty? && group.all?(&edge) },'total'=>4}
      rescue ExportError
        nil
      end
      {'withoutSheet'=>without==true,'edges'=>edges}
    end
    def missing_line(piece_id)
      result=@missing && immediate? && ensure_missing![:pieces][piece_id]
      return nil unless result
      edges=result['edges'];edge_text=edges ? "cantos #{edges['done']}/#{edges['total']}" : 'cantos sin evaluar'
      return "Falta: placa · #{edge_text}" if result['withoutSheet']
      return "Placa lista · #{edge_text}" unless edges
      edges['done']==edges['total'] ? "Completa: placa · #{edge_text}" : "Falta: #{edge_text}"
    end
    def draw_missing(view)
      return unless @missing && immediate?
      triangles=ensure_missing![:triangles]
      return if triangles.empty?
      view.drawing_color=rgba([220,30,30],70)
      view.draw(Object.const_defined?(:GL_TRIANGLES) ? Object.const_get(:GL_TRIANGLES) : 4,triangles)
    rescue StandardError
      nil
    end
    def world_point(point,matrix)
      a=point.to_a
      xyz=3.times.map { |row| matrix[row]*a[0]+matrix[4+row]*a[1]+matrix[8+row]*a[2]+matrix[12+row] }
      defined?(Geom::Point3d) ? Geom::Point3d.new(*xyz) : Sketchup::Point.new(*xyz)
    end
    # World matrix (array of 16) of a complete path, right with a group open too.
    def world_matrix(instances);OpenContext.world(@model,instances).to_a;end
    # Abrir o cerrar un grupo cambia las coordenadas de lo de adentro: lo ya calculado se rehace.
    def open_key;OpenContext.path(@model).map(&:object_id);end
    def build_overlay(target)
      transformation=world_matrix(target['_instances'])
      mesh=target['_face'].mesh(0);points=mesh.points.map { |point| world_point(point,transformation) }
      polygons=mesh.polygons.map { |polygon| polygon.map { |index| index.abs-1 } }
      @triangles=polygons.flat_map do |indices|
        (1...(indices.length-1)).flat_map { |i| [points[indices[0]],points[indices[i]],points[indices[i+1]]] }
      end
      # The face border for the hover frame: triangle sides used once (the
      # triangulation's inner diagonals are shared by two triangles).
      sides=Hash.new(0)
      polygons.each { |indices| indices.each_with_index { |a,i| sides[[a,indices[(i+1)%indices.length]].minmax]+=1 } }
      @face_outline=sides.select { |_,count| count==1 }.keys.flat_map { |a,b| [points[a],points[b]] }
      @normal_line=[]
      if @triangles.length>=3
        a,b,c=@triangles.first(3).map(&:to_a)
        m=transformation;aa,bb,cc=m[0],m[4],m[8];dd,ee,ff=m[1],m[5],m[9];gg,hh,ii=m[2],m[6],m[10]
        determinant=aa*(ee*ii-ff*hh)-bb*(dd*ii-ff*gg)+cc*(dd*hh-ee*gg)
        n=target['_face'].normal.to_a
        cofactors=[[ee*ii-ff*hh,ff*gg-dd*ii,dd*hh-ee*gg],[cc*hh-bb*ii,aa*ii-cc*gg,bb*gg-aa*hh],[bb*ff-cc*ee,cc*dd-aa*ff,aa*ee-bb*dd]]
        normal=determinant.abs>1e-12 ? cofactors.map { |row| row.zip(n).sum { |x,y| x*y }/determinant } : [0,0,0]
        length=Math.sqrt(normal.sum { |value| value*value })
        center=3.times.map { |axis| (a[axis]+b[axis]+c[axis])/3 }
        if length>0
          sign=@options['side']=='back' ? -1 : 1
          finish=3.times.map { |axis| center[axis]+sign*normal[axis]/length*0.5 }
          klass=defined?(Geom::Point3d) ? Geom::Point3d : Sketchup::Point
          @normal_line=[klass.new(*center),klass.new(*finish)]
        end
      end
    end
    # 0.8.41: a crisp frame around what the click paints (orange like the active
    # tab, red when refused), so the pointed piece reads at a glance whatever
    # its colour; the fill keeps previewing the new material.
    # HER-15 (0.8.43): the eyedropper only frames the pointed face, in its own
    # accent (cyan, like its cursor), never filled with the brush's material.
    SAMPLE_ACCENT=[40,200,230].freeze
    def draw_outline(view,rgb=nil,points=@outline,width=2,alpha=255)
      return if (points || []).empty?
      rgb||=neutral? ? NEUTRAL : blocked? ? [220,30,30] : ORANGE
      view.line_width=line_px(width) if view.respond_to?(:line_width=)
      view.drawing_color=rgba(rgb,alpha)
      view.draw(Object.const_defined?(:GL_LINES) ? Object.const_get(:GL_LINES) : 1,points)
      view.line_width=1 if view.respond_to?(:line_width=)
    end
    def duplicate_points(points)
      klass=defined?(Geom::Point3d) ? Geom::Point3d : Sketchup::Point
      (points || []).map { |point| klass.new(*point.to_a) }
    end
    def draw(view)
      draw_missing(view)
      (@queued_overlays || {}).each_value do |overlay|
        view.drawing_color='cyan'
        view.draw(Object.const_defined?(:GL_TRIANGLES) ? Object.const_get(:GL_TRIANGLES) : 4,overlay[:triangles]) unless overlay[:triangles].empty?
        view.drawing_color='green'
        view.draw(Object.const_defined?(:GL_LINES) ? Object.const_get(:GL_LINES) : 1,overlay[:normal]) unless overlay[:normal].empty?
      end
      unless (@copy_triangles || []).empty?
        view.drawing_color=immediate? ? hover_color(60) : 'orange'
        view.draw(Object.const_defined?(:GL_TRIANGLES) ? Object.const_get(:GL_TRIANGLES) : 4,@copy_triangles)
        draw_outline(view,ORANGE,@copy_outline,1,170) if immediate? # HER-02: the copies the click paints too
      end
      if immediate? && @sampling
        draw_outline(view,SAMPLE_ACCENT) unless @triangles.nil? || @triangles.empty?
      elsif !(@triangles.nil? || @triangles.empty?)
        view.drawing_color=immediate? ? hover_color(110) : 'orange'
        view.draw(Object.const_defined?(:GL_TRIANGLES) ? Object.const_get(:GL_TRIANGLES) : 4,@triangles)
        view.drawing_color='blue'
        view.draw(Object.const_defined?(:GL_LINES) ? Object.const_get(:GL_LINES) : 1,@normal_line) unless @normal_line.empty?
        draw_outline(view) if immediate?
      end
      # 2D interface last, over the overlays: bars, strip, tooltip.
      ui_on? ? draw_ui(view) : draw_strip(view)
      draw_tooltip(view)
    end
    # 0.8.17 (cortes): an exception that escapes a Tool callback goes to SketchUp,
    # which prints it, may leave the Tool half-updated and, in draw, repeats it on
    # every frame. Every callback below is wrapped: the error goes to the status
    # bar and the Ruby console, the Tool stays active and nothing else changes.
    def callback_failed(name,error)
      @last_error="#{error.class}: #{error.message}"[0,200]
      # draw repeats on every frame: one console line per distinct failure.
      signature=[name,error.class,error.message]
      warn("Planos Santo pincel: #{name} falló (#{error.class}: #{error.message}); la herramienta sigue activa.") unless signature==@last_failure
      @last_failure=signature
      text="Pincel: falló #{name} (#{error.class}). La herramienta sigue activa; Esc termina."
      if defined?(Sketchup) && Sketchup.respond_to?(:status_text=) && text!=@status_text
        @status_text=text;Sketchup.status_text=text
      end
      nil
    rescue StandardError
      nil
    end
  end

  module SafeToolCallbacks
    # Fallback answer to SketchUp when the callback failed. getMenu is left out:
    # it already answers false on any error and SketchUp reads its arity.
    FALLBACKS={activate:nil,deactivate:nil,suspend:nil,resume:nil,onMouseMove:nil,onLButtonDown:nil,onKeyDown:true,
               onKeyUp:false,onCancel:nil,draw:nil,onSetCursor:false}.freeze
    def self.wrap(klass)
      return if klass.instance_variable_get(:@safe_callbacks) # a reload keeps one wrapper
      klass.instance_variable_set(:@safe_callbacks,true)
      mod=Module.new
      FALLBACKS.each do |name,fallback|
        next unless klass.method_defined?(name)
        parameters=klass.instance_method(name).parameters
        next unless parameters.all? { |kind,_| kind==:req } # same arity as the original
        args=(0...parameters.length).map { |index| "a#{index}" }.join(',')
        mod.module_eval(<<~RUBY,__FILE__,__LINE__+1)
          def #{name}(#{args})
            super # always the current definition, also after a reload
          rescue StandardError=>error
            callback_failed('#{name}',error)
            #{fallback.inspect}
          end
        RUBY
      end
      klass.prepend(mod)
    end
  end
  SafeToolCallbacks.wrap(SmartPaintTool)
end
