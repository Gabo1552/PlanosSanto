# frozen_string_literal: true
require_relative 'release'
require_relative 'guide_store'

module PlanosSanto
  class NativeExporter < Exporter
    def walk(entity, *args)
      node=super
      if node['mesh'] && entity.respond_to?(:get_attribute)
        raw=entity.get_attribute('PlanosSantoNombres','piece_v1')
        begin
          meta=JSON.parse(raw) if raw.is_a?(String) && raw.bytesize<=4096
          if meta.is_a?(Hash) && meta['version']==1
            applied=meta['appliedName']
            if applied==entity.name.to_s
              node['metadata']['nameBase']=meta['base'] if meta['base'].is_a?(String) && meta['base'].length<=80
            elsif applied.is_a?(String) && !applied.empty? && applied.length<=80 && !entity.name.to_s.strip.empty?
              # 0.8.50: renamed in SketchUp after Planos Santo wrote `applied`: the window takes the new name.
              node['metadata']['appliedName']=applied
            end
          end
        rescue JSON::ParserError
          # The naming service reports invalid metadata before any write.
        end
      end
      node
    end

    def document(snapshot, ids)
      result = super
      result['exporter']['version'] = Release::VERSION
      result
    end
  end

  class NativeSession
    attr_reader :document, :fingerprint
    # Rows the last save kept in the guide without renaming them in SketchUp.
    attr_reader :skipped_names
    # 0.8.38: rows whose definition could not take the name (named in the instance only).
    attr_reader :definition_notes

    def initialize(model)
      @model = model
      @store = GuideStore.new(model)
    end

    def scan
      @exporter = NativeExporter.new(@model)
      @snapshot = @exporter.tree
      guide = @store.read
      @revision = guide['revision']
      @document = nil
      path = (@model.active_path || []).map { |e| e.persistent_id.to_s }
      selected = @model.selection.select { |e| e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance) }
                       .map { |e| (path + [e.persistent_id.to_s]).join('/') }
      index = {}; Exporter.each_node(@snapshot['roots']) { |n| index[n['id']] = n }
      selected.select! { |id| index.key?(id) }
      selected.reject! { |id| selected.any? { |other| other != id && id.start_with?(other + '/') } }
      { 'tree' => @snapshot, 'guide' => guide, 'selected' => selected, 'path' => @model.path.to_s }
    end

    # 0.8.69: con qué se reconoce una copia de recuperación: los ids y medidas del modelo leído y la guía que tiene.
    def recovery_scope
      return nil unless @snapshot
      ids=[];Exporter.each_node(@snapshot.fetch('roots')) { |node| ids << node['id'] }
      guide=@store.read
      { roots:ids, sizes:RecoveryStore.sizes(@snapshot.fetch('roots')), revision:guide['revision'], stamp:RecoveryStore.stamp(guide) }
    end

    def generate(ids)
      raise ExportError, 'Primero analizá el modelo.' unless @snapshot
      current = NativeExporter.new(@model)
      tree = current.tree
      candidate = @exporter.document(@snapshot, ids)
      actual = current.document(tree, ids)
      raise ExportError, 'El modelo cambió. Actualizá desde el modelo antes de generar.' unless furniture_fingerprint(candidate['furniture']) == furniture_fingerprint(actual['furniture'])
      @document = actual
      @fingerprint = furniture_fingerprint(@document['furniture'])
      { 'document' => @document, 'guide' => @store.read, 'fingerprint' => @fingerprint }
    end

    # RB-11 (0.8.46): after Planos Santo's own write (piece_grain), analyze and generate the same furniture in the same
    # synchronous call. Nothing can change the model between the two, so the scan's tree is the generate tree: one
    # model walk instead of two (#generate walks again only to catch changes between two separate requests).
    def rescan_and_generate(ids)
      scan
      @document = @exporter.document(@snapshot, ids)
      @fingerprint = furniture_fingerprint(@document['furniture'])
      { 'document' => @document, 'guide' => @store.read, 'fingerprint' => @fingerprint }
    end

    def check_current!
      raise ExportError, 'Primero generá las guías.' unless @document
      current = NativeExporter.new(@model)
      doc = current.document(current.tree, @document['exporter']['selectionPaths'])
      hash = furniture_fingerprint(doc['furniture'])
      raise ExportError, 'La geometría o la selección cambió. Actualizá desde el modelo y generá las guías.' unless hash == @fingerprint
      raise ExportError, 'La guía cambió en SketchUp (puede ser Deshacer). Actualizá desde el modelo.' unless @store.read['revision'] == @revision
      true
    end

    def save(edits, revision, sync_names: false, work_code: nil)
      check_current!
      raise ExportError, 'Revisión desactualizada.' unless revision == @revision
      if !sync_names && edits.is_a?(Array) && edits.any? { |f| f.is_a?(Hash) && f.key?('groupName') && @document['furniture'].any? { |root| root['id']==f['id'] && root['name']!=f['groupName'] } }
        raise ExportError, 'Para renombrar el grupo, activá Sincronizar nombres de grupos y piezas en SketchUp.'
      end
      # Validate before constructing a batch so malformed requests cannot write names.
      @store.validate(@document, edits)
      effective_code=work_code.nil? ? @store.read.fetch('workCode','') : work_code
      if sync_names
        manager=NameManager.new(@model)
        begin
          rename=manager.guide_changes(edits,effective_code)
        rescue NameLimitError => error
          # RB-01: si el modelo supera un tope de la revisión de nombres, decir cómo guardar igual.
          raise ExportError,"#{error.message} Para guardar la guía igual, desactivá «Sincronizar nombres de grupos y piezas en SketchUp» en Opciones."
        end
        @skipped_names=manager.skipped
        @definition_notes=manager.definition_notes
      else
        @skipped_names=[]
        @definition_notes=[]
      end
      refreshed=nil; refreshed_reader=nil; refreshed_tree=nil
      result = @store.save(@document, edits, @revision, work_code: work_code) do
        if rename
          rename.call
          reader=NativeExporter.new(@model)
          refreshed_reader=reader; refreshed_tree=reader.tree
          refreshed=reader.document(refreshed_tree,@document['exporter']['selectionPaths'])
        end
      end
      # RB-07: lo que SketchUp no hizo al escribir las definiciones (make_unique sin separar, nombre rechazado) se
      # anota durante el guardado: las notas se leen después.
      @definition_notes=manager.definition_notes if rename
      if refreshed
        @exporter=refreshed_reader; @snapshot=refreshed_tree
        @document=refreshed
        @fingerprint=furniture_fingerprint(@document['furniture'])
      end
      @revision = result['revision']
      result
    end

    def validate_export(edits)
      check_current!
      @store.validate(@document, edits)
      roots = @document['furniture'].to_h { |f| [f['id'], f] }
      edits.each do |f|
        ids = []
        Exporter.each_node([roots.fetch(f['id'])]) { |node| ids << node['id'] if node['mesh'] }
        raise ExportError, 'Hay notas sin destino. Reanclalas o eliminalas antes de exportar.' if f['notes'].any? { |n| !ids.include?(n['pieceId']) }
      end
      true
    end

    private

    def furniture_fingerprint(furniture)
      # ComponentDefinition#guid identifies a revision, not stable geometry. SketchUp
      # can update it after commit/save, including commits that only write names or
      # attributes. Keep the exported GUID, but compare all actual piece data instead.
      stable_node = lambda do |node|
        node.reject { |key, _value| key == 'definition' || key == 'children' }
            .merge('children' => node.fetch('children').map { |child| stable_node.call(child) })
      end
      Digest::SHA256.hexdigest(JSON.generate(furniture.map { |node| stable_node.call(node) }))
    end
  end
end
