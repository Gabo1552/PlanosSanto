# frozen_string_literal: true
require 'json'
require 'digest'
require 'securerandom'
require_relative 'exporter' unless defined?(PlanosSanto::Exporter)
require_relative 'guide_store'

module PlanosSanto
  # Tope de tamaño del inventario de nombres (niveles, apariciones, tiempo o geometría): el modelo es válido, pero no se
  # puede revisar entero. Guardar lo distingue por la clase, no por el texto, para ofrecer guardar sin sincronizar.
  class NameLimitError < ExportError; end

  # Instance names and (0.8.41) the same name in the definition of piece components renamed in that operation: the
  # «Definición» field of Entity Info, the one OpenCutList lists. The only model change besides names and Planos
  # Santo metadata is make_unique of a renamed piece component whose definition pieces with another name share,
  # inside the same named operation (one Ctrl+Z undoes it). No geometry writes and no observers.
  class NameManager
    DICT = 'PlanosSantoNombres'
    PIECE_KEY = 'piece_v1'
    ROOT_KEY = 'furniture_v1'
    STOP_WORDS = %w[de del la las el los y en un una para].freeze

    def self.clean(value, limit = 80)
      raise ExportError, 'El nombre debe ser texto.' unless value.is_a?(String)
      raise ExportError, 'El nombre contiene caracteres de control.' if value.match?(/[\x00-\x1f\x7f]/)
      text = value.unicode_normalize(:nfc).gsub(/[[:space:]]+/u, ' ').strip
      raise ExportError, "Completá un nombre de hasta #{limit} caracteres." if text.empty? || text.length > limit
      text
    end

    def self.abbreviation(name)
      text = clean(name, 1000)
      code = text.match(/(?<![\p{L}\p{N}])(M\d+)(?![\p{L}\p{N}])/iu)
      return code[1].upcase if code
      words = text.scan(/[\p{L}\p{N}]+/u).reject { |word| STOP_WORDS.include?(word.downcase) }
      result = words.map { |word| word[0].upcase }.join
      result.empty? ? 'M' : result[0,20]
    end

    def initialize(model)
      @model = model
      @reader = Exporter.new(model)
    end

    def valid?(entity)
      (!entity.respond_to?(:valid?) || entity.valid?) && (!entity.respond_to?(:deleted?) || !entity.deleted?)
    end

    # 0.8.54: `desired` es el nombre de más de 80 caracteres que tiene el modelo, tal como lo muestra la guía acortado (hasta
    # la 0.8.53, sin el final): nadie lo escribió, así que no se lleva a SketchUp.
    def shortened?(node, desired)
      full = node['displayName'].to_s
      full.length > Exporter::MAX_NAME && [Exporter.short_name(full), full[0, Exporter::MAX_NAME]].any? { |name| self.class.clean(name) == desired }
    end

    # La base sigue siendo la acortada («principio…final»): con otra obra o módulo adelante, a SketchUp iría cortada.
    def cut_base?(node, base)
      full = self.class.clean(node['displayName'], 1000)
      head, tail = base.to_s.split('…', 2).map(&:strip)
      full.length > Exporter::MAX_NAME && !tail.to_s.empty? && full.include?(head) && full.end_with?(tail)
    end

    def locked?(entity)
      entity.respond_to?(:locked?) && entity.locked?
    end

    def get(entity, key)
      entity.get_attribute(DICT, key)
    end

    def metadata(entity, key)
      raw = get(entity, key)
      return nil if raw.nil?
      raise ExportError, 'Metadatos de nombres incompatibles; no se sobrescribieron.' unless raw.is_a?(String) && raw.bytesize <= 4096
      value = JSON.parse(raw)
      fields = key == PIECE_KEY ? %w[version base prefix originalName appliedName] : %w[version name prefix originalName]
      raise ExportError, 'Metadatos de nombres incompatibles; no se sobrescribieron.' unless value.is_a?(Hash) && value.keys.sort == fields.sort && value['version'] == 1 && (fields - ['version']).all? { |k| value[k].is_a?(String) && value[k].length <= 1000 }
      value
    rescue JSON::ParserError
      raise ExportError, 'Metadatos de nombres dañados; no se sobrescribieron.'
    end

    def component?(entity)
      entity && !entity.is_a?(Sketchup::Group) && entity.respond_to?(:definition) && entity.definition.respond_to?(:name=)
    end

    # El nombre que muestra SketchUp: el de la instancia o, en un componente sin nombre propio, el de su definición.
    def applied_name(entity)
      name = entity.name.to_s
      name.empty? && component?(entity) ? entity.definition.name.to_s : name
    end

    def definition_key(definition)
      definition.respond_to?(:entityID) ? [:entity, definition.entityID] : [:object, definition.object_id]
    end

    def display(entity, piece = false)
      name = entity.name.to_s.strip
      name = entity.definition.name.to_s.strip if name.empty?
      name.empty? ? "#{piece ? 'Pieza' : 'Mueble'} #{entity.persistent_id}" : name
    end

    # Traverse occurrences, including hidden ones, so shared definitions cannot leak writes.
    # geometry: false skips the per-face mesh fingerprint and the model
    # signature (signature: nil). Only a plan that is validated and committed in
    # the same synchronous call may use it (immediate paint click, 0.8.10; native V19):
    # a token flow that commits later needs the signature to detect drift.
    # The face part of the fingerprint only depends on the definition: it is
    # built and hashed once per definition (Hito 6), and still counts toward
    # the vertex limit once per occurrence. The signature is only compared in
    # memory between two inventories, never persisted.
    # RB-04 (0.8.46): el tope era 5.000 apariciones de todo el modelo, y una cocina con tornillería copiada fuera del
    # mueble dejaba sin pincel y sin Piezas. Las apariciones fuera de los muebles igual se recorren (una pieza
    # compartida con ellas no se puede pintar sola sin saberlo), pero cada definición se separa en caras e hijos una
    # sola vez y el recorrido tiene dos topes con mensaje claro: MAX_OCCURRENCES (≥ Exporter::MAX_NODES, así lo que
    # se puede analizar se puede pintar y renombrar) y WALK_SECONDS de reloj, para no colgar SketchUp.
    MAX_OCCURRENCES = 50_000
    WALK_SECONDS = 20.0
    MAX_DEPTH = 25

    def self.limit_message(count)
      "El modelo tiene más de #{count.to_s.reverse.scan(/\d{1,3}/).join('.').reverse} apariciones de grupos y componentes " \
        '(por ejemplo, tornillos o herrajes copiados uno por uno). Agrupá las copias repetidas en un componente o ' \
        'pasalas a otro archivo y volvé a intentar.'
    end

    def self.time_message
      "Revisar el modelo tardó más de #{WALK_SECONDS.to_i} segundos y se detuvo para no colgar SketchUp. " \
        'Agrupá las copias repetidas (tornillos, herrajes) en un componente o pasalas a otro archivo y volvé a intentar.'
    end

    def inventory(geometry: true)
      index = {}; occurrences = Hash.new { |h,k| h[k] = [] }; definitions = Hash.new(0)
      fingerprint = []; vertex_count = 0; meshes = {}; parts = {}
      deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + WALK_SECONDS
      visit = lambda do |entity, parents, stack|
        raise NameLimitError, 'La jerarquía supera 25 niveles.' if parents.length >= MAX_DEPTH
        raise NameLimitError, self.class.limit_message(MAX_OCCURRENCES) if index.length >= MAX_OCCURRENCES
        raise NameLimitError, self.class.time_message if (index.length & 255).zero? && Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        raise ExportError, 'Hay una entidad eliminada. Actualizá desde el modelo.' unless valid?(entity)
        raise ExportError, 'Definición recursiva: no se puede renombrar con seguridad.' if stack.include?(entity.definition.guid.to_s)
        route = (parents + [entity]).map { |e| e.persistent_id.to_s }.join('/')
        raise ExportError, 'Rutas de ocurrencia repetidas.' if index.key?(route)
        # Same definition, same faces and children (a group's entities are its definition's): split once.
        faces, children = parts[definition_key(entity.definition)] ||= begin
          source = @reader.entities_of(entity)
          [source.select { |e| e.is_a?(Sketchup::Face) }, @reader.containers(source)]
        end
        role = faces.empty? ? (children.empty? ? 'empty' : 'container') : (children.empty? ? 'piece' : 'mixed')
        node = { 'id' => route, 'currentName' => entity.name.to_s, 'displayName' => display(entity, role == 'piece'),
                 'role' => role, 'kind' => entity.is_a?(Sketchup::Group) ? 'group' : 'component', 'children' => [],
                 '_entity' => entity, '_parents' => parents }
        index[route] = node; occurrences[entity.persistent_id.to_s] << route; definitions[entity.definition.guid.to_s] += 1
        next node.merge!('children' => children.map { |child| visit.call(child, parents + [entity], stack + [entity.definition.guid.to_s]) }) unless geometry
        definition = entity.definition
        key = definition.respond_to?(:entityID) ? [:entity, definition.entityID] : [:object, definition.object_id]
        mesh, vertices = meshes[key] ||= begin
          count = 0
          rows = faces.map do |face|
            face_mesh = face.mesh(0)
            count += face_mesh.points.length
            raise NameLimitError, 'La geometría supera el límite de revisión de nombres.' if vertex_count + count > 200_000
            [face.hidden?, face.layer.name.to_s, face.layer.visible?, face_mesh.points.map { |p| p.to_a }, face_mesh.polygons, @reader.material(face.material), @reader.material(face.back_material)]
          end
          [Digest::SHA256.hexdigest(JSON.generate(rows)), count]
        end
        vertex_count += vertices
        raise NameLimitError, 'La geometría supera el límite de revisión de nombres.' if vertex_count > 200_000
        fingerprint << [route, entity.persistent_id.to_s, entity.definition.guid.to_s, entity.definition.name.to_s,
                        entity.name.to_s, entity.transformation.to_a, locked?(entity), entity.hidden?,
                        entity.layer.name.to_s, entity.layer.visible?, @reader.material(entity.material), mesh,
                        get(entity, PIECE_KEY), get(entity, ROOT_KEY)]
        node['children'] = children.map { |child| visit.call(child, parents + [entity], stack + [entity.definition.guid.to_s]) }
        node
      end
      roots = @reader.containers(@model.entities).map { |root| visit.call(root, [], []) }
      guide = GuideStore.new(@model).read
      signature = geometry ? Digest::SHA256.hexdigest(JSON.generate([@model.guid.to_s, fingerprint, guide])) : nil
      { roots: roots, index: index, occurrences: occurrences, definitions: definitions, signature: signature, guide: guide }
    end

    def public_node(node)
      node.reject { |k,_| k.start_with?('_') || k == 'children' }.merge('children' => node['children'].map { |child| public_node(child) })
    end

    def catalog
      snapshot = inventory
      { 'roots' => snapshot[:roots].map { |root| public_node(root) } }
    end

    def safety(node, snapshot, covered_paths = [])
      entity = node['_entity']; chain = node['_parents']
      return 'La instancia o uno de sus contenedores está bloqueado.' if (chain + [entity]).any? { |e| locked?(e) }
      paths = snapshot[:occurrences][entity.persistent_id.to_s]
      if paths.length > 1 && (paths - covered_paths).any?
        missing=paths-covered_paths
        return "Instancia compartida: #{paths.length} apariciones; faltan #{missing.length} en este cambio (#{missing.first(3).join(', ')}#{missing.length>3 ? ', …' : ''})."
      end
      # Every visible occurrence must be covered. References in unused definitions
      # still require the conservative definition.instances guard below.
      shared = chain.find do |parent|
        definition = parent.definition
        next false unless definition.respond_to?(:instances)
        # .instances includes references inside definitions not placed in the model.
        # Count physical entity IDs, not expanded occurrence counts: six placed
        # occurrences can refer to just one nested entity object.
        definition.instances.any? do |instance|
          valid?(instance) && (!instance.respond_to?(:persistent_id) || !snapshot[:occurrences].key?(instance.persistent_id.to_s))
        end
      end
      return "El contenedor «#{display(shared)}» usa una definición compartida. No se hará make_unique ni se renombrarán sus hijos." if shared
      nil
    end

    def preview(id)
      snapshot = inventory
      root = snapshot[:index][id]
      raise ExportError, 'El mueble no existe. Actualizá desde el modelo.' unless root
      warnings = []; rows = []
      walk = lambda do |node, depth|
        piece = node['role'] == 'piece'
        base = nil; meta = nil
        begin
          meta = metadata(node['_entity'], PIECE_KEY) if piece
          current = node['currentName']
          base = meta && meta['appliedName'] == current ? meta['base'] : display(node['_entity'], true)
          if meta && meta['appliedName'] != current
            warnings << "#{node['id']}: nombre editado fuera del panel; se conserva completo como base."
          end
        rescue ExportError => e
          warnings << "#{node['id']}: #{e.message}"
          node['_invalid_metadata'] = true
        end
        rows << { 'id' => node['id'], 'depth' => depth, 'role' => node['role'], 'currentName' => node['currentName'],
                  'displayName' => node['displayName'], 'base' => piece ? base : nil }
        node['children'].each { |child| walk.call(child, depth + 1) }
      end
      root['children'].each { |child| walk.call(child, 0) }
      # A leaf is selectable for inspection, but is not silently treated as a furniture parent.
      blockers = []
      pieces = rows.select { |r| r['role'] == 'piece' }
      blockers << 'Este mueble supera 500 piezas; elegí un grupo menor.' if pieces.length > 500
      blockers << 'El grupo no contiene piezas hijas. Elegí un mueble padre.' if pieces.empty?
      blockers << 'Hay caras propias y subgrupos en un mismo nivel. Separá las piezas ambiguas antes de renombrar.' if root['role'] == 'mixed' || rows.any? { |r| r['role'] == 'mixed' }
      targets = [root] + pieces.map { |row| snapshot[:index].fetch(row['id']) }
      targets.each do |node|
        error = safety(node, snapshot, targets.map { |target| target['id'] })
        blockers << "#{node['id']}: #{error}" if error
        blockers << "#{node['id']}: metadatos incompatibles." if node['_invalid_metadata']
      end
      root_meta = nil
      begin
        root_meta = metadata(root['_entity'], ROOT_KEY)
      rescue ExportError => e
        blockers << e.message
      end
      name = root['displayName']
      prefix = root_meta && root_meta['name'] == root['currentName'] ? root_meta['prefix'] : self.class.abbreviation(name)
      token = SecureRandom.hex(16)
      @draft = { token: token, snapshot: snapshot, root: root, pieces: pieces, root_meta: root_meta }
      { 'token' => token, 'rootId' => id, 'currentName' => root['currentName'], 'name' => name, 'prefix' => prefix,
        'rows' => rows, 'pieceCount' => pieces.length, 'warnings' => warnings.uniq, 'blockers' => blockers.uniq,
        'blocked' => !blockers.empty? }
    end

    # Prepare the entire guide batch before entering the single save operation.
    # No model writes occur during preview/generation or from observers.
    # Simplificación (punto 20): a row that cannot be renamed safely (shared
    # occurrence not covered, different names between occurrences, locked,
    # mixed geometry, isolated piece as group) is skipped and reported in
    # #skipped as {'id','reason'}; the rest is renamed in the same operation.
    # Inconsistent data (a piece or group that no longer exists, a name that does
    # not match obra/módulo/pieza) still refuses the whole save.
    # RB-01 (0.8.46): sin huella de geometría. El plan se valida y se escribe en la misma llamada (NativeSession#save,
    # después de #check_current!, que vuelve a leer los muebles con el exportador y sus topes): la huella de caras no
    # protege nada acá y su tope de vértices de TODO el modelo frenaba el guardado por geometría ajena a los muebles
    # (un electrodoméstico importado) que el análisis sí acepta.
    def guide_changes(edits, work_code)
      GuideStore.new(@model).validate_work_code!(work_code)
      snapshot=@snapshot=inventory(geometry:false)
      changes=[]
      proposals={}
      @skipped=[];@definition_notes=[]
      edits.each do |f|
        naming=f['naming']
        if !work_code.empty? && (!naming || naming['moduleCode'].to_s.empty?)
          label=[f['groupName'],snapshot[:index][f['id']]&.fetch('currentName',nil),f['name']].map { |v| v.to_s.strip }.find { |v| !v.empty? } || 'sin nombre'
          raise ExportError, "#{f['id']}: Falta el módulo del mueble «#{label}» (por ejemplo M01)."
        end
        if f.key?('groupName')
          root=snapshot[:index][f['id']]
          raise ExportError, "#{f['id']}: El grupo ya no existe. Actualizá desde el modelo." unless root
          desired=self.class.clean(f['groupName'])
          if desired!=root['currentName'] && desired!=root['displayName'] && !shortened?(root,desired)
            if root['role']=='container'
              proposals[root['id']]={node:root,name:desired}
              entity=root['_entity']; old=metadata(entity,ROOT_KEY)
              prefix=[work_code,naming && naming['moduleCode']].compact.reject(&:empty?).join(' ')
              changes << {entity:entity,id:root['id'],name:desired,key:ROOT_KEY,meta:{'version'=>1,'name'=>desired,'prefix'=>prefix,'originalName'=>old ? old['originalName'] : entity.name.to_s}}
            else
              skip(root['id'],'Una pieza aislada se renombra desde su fila, no como grupo padre.')
            end
          end
        end
        f['pieces'].each do |piece|
          node=snapshot[:index][piece['id']]
          label=piece['code'].to_s.empty? ? 'La pieza' : "La pieza #{piece['code']}"
          raise ExportError, "#{piece['id']}: #{label} ya no existe. Actualizá desde el modelo." unless node
          base=naming ? naming['bases'].find { |b| b['id']==piece['id'] }.fetch('base') : piece['name']
          prefix=work_code.empty? ? '' : "#{work_code} #{naming['moduleCode']}"
          desired=prefix.empty? ? self.class.clean(base) : self.class.clean("#{prefix} #{self.class.clean(base)}")
          raise ExportError, "#{piece['id']}: El nombre de #{label.sub('La pieza','la pieza')} no coincide con obra, módulo y pieza. Actualizá desde el modelo." unless desired==piece['name']
          entity=node['_entity']
          if shortened?(node,desired)
            proposals[node['id']]={node:node,name:entity.name.to_s,kept:true}
            next # La ventana dice en la fila que se ve acortado y que en SketchUp queda entero.
          end
          if cut_base?(node,base)
            proposals[node['id']]={node:node,name:entity.name.to_s,kept:true}
            skip(piece['id'],"El nombre pasa de #{Exporter::MAX_NAME} caracteres. Acortalo acá para agregarle la obra y el módulo.")
            next
          end
          proposals[node['id']]={node:node,name:desired}
          next if entity.name.to_s==desired
          unless node['role']=='piece'
            skip(piece['id'],'Tiene caras propias y subgrupos: no se renombra en SketchUp; separá las piezas.')
            next
          end
          old=metadata(entity,PIECE_KEY)
          changes << {entity:entity,id:piece['id'],name:desired,code:piece['code'],meta:{'version'=>1,'base'=>base,'prefix'=>prefix,'originalName'=>old ? old['originalName'] : entity.name.to_s,'appliedName'=>desired}}
        end
      end
      rejected=shared_batch_errors(changes, proposals, snapshot)
      changes=changes.reject do |change|
        error=rejected[change[:entity].persistent_id]
        next false unless error
        # Every occurrence of the shared entity in this batch carries the notice.
        snapshot[:occurrences].fetch(change[:entity].persistent_id.to_s).each { |route| skip(route,error[1]) if proposals[route] || route==change[:id] }
        true
      end
      changes=changes.uniq { |change| [change[:entity].persistent_id, change[:key] || PIECE_KEY] }
      blocked=rejected.keys
      definitions=definition_names(proposals.reject { |_route,proposal| proposal[:kept] || blocked.include?(proposal[:node]['_entity'].persistent_id) || proposal[:node]['role']!='piece' }.map { |route,proposal| [route,proposal[:name]] },snapshot)
      lambda do
        changes.each do |change|
          entity=change[:entity]
          raise ExportError, 'Una pieza se bloqueó o dejó de existir.' unless valid?(entity) && !locked?(entity)
          entity.name=change[:name]
          raise ExportError, 'SketchUp no aceptó el nombre de la pieza.' unless entity.name==change[:name]
          entity.set_attribute(DICT,change[:key] || PIECE_KEY,JSON.generate(change[:meta]))
        end
        write_definition_names!(definitions)
      end
    end

    # 0.8.41: en un componente el nombre va también en su definición (campo «Definición» de Info. de entidad, el que
    # lista OpenCutList). `entries`: [[ruta, nombre final]] de lo que se nombra. Devuelve el plan que ejecuta
    # #write_definition_names! dentro de la operación; lo que no se puede queda en #definition_notes con el motivo.
    def definition_names(entries, snapshot)
      routes = Hash.new { |hash, k| hash[k] = [] }
      pairs = entries.filter_map do |route, name|
        node = snapshot[:index][route]
        entity = node&.fetch('_entity')
        next unless entity
        # FUN-04: una pieza dentro de un contenedor bloqueado no lleva su nombre a la definición.
        next if (node['_parents'] || []).any? { |parent| locked?(parent) }
        routes[entity_key(entity)] << route
        [entity, name]
      end
      plan = definition_plan(pairs)
      plan[:notes].each { |entity, reason| routes[entity_key(entity)].each { |route| note_definition(route, reason) } }
      plan[:routes] = routes.to_h { |key, list| [key, list.uniq] }
      plan
    end

    # 0.8.41: el mismo nombre en la instancia y en la definición de cada componente de `entries` ([[instancia,
    # nombre]]; los grupos no tienen campo «Definición» y se ignoran). Las piezas que comparten definición y quedan
    # con el mismo nombre la siguen compartiendo. Si la comparten piezas con otro nombre, las que se nombran pasan a
    # una definición propia (make_unique; las copias con el mismo nombre comparten esa nueva definición). Las
    # instancias que no se nombran nunca cambian de definición. Si otra definición ya se llama así, SketchUp no
    # repite el nombre: la definición queda «Nombre#1» (la instancia lleva el nombre exacto) y la otra no se toca.
    # Solo se separa lo que se renombra en esta operación (nombre final distinto del actual de la instancia): una
    # pieza que conserva su nombre nunca se separa ni cambia de definición, aunque la comparta con piezas de otro
    # nombre.
    # FUN-04 (0.8.46): una pieza que ya tiene su nombre en la instancia (nombrada antes de 0.8.41, o desde SketchUp)
    # lo lleva también a la definición si TODAS las instancias de esa definición, colocadas o no, tienen exactamente
    # ese nombre: no hace falta separar nada. Si alguna tiene otro nombre, no tiene nombre propio o está bloqueada, la
    # definición queda como está, sin nota (separar solo para esto queda prohibido).
    # Cada paso lleva `members`: las instancias nombradas que quedan con esa definición (para avisar si no se pudo).
    # Solo lee el modelo: #write_definition_names! escribe el plan dentro de la operación del llamador.
    def definition_plan(entries)
      @walked = nil
      desired = {}; synced = {}
      entries.each do |entity, name|
        next unless component?(entity) && valid?(entity) && !locked?(entity)
        if entity.name.to_s != name
          desired[entity_key(entity)] ||= [entity, name]
        elsif entity.definition.name.to_s != name
          synced[entity_key(entity)] ||= [entity, name]
        end
      end
      steps = []; notes = []
      final = ->(user) { desired.key?(entity_key(user)) ? desired[entity_key(user)][1] : applied_name(user) }
      renamed = desired.values.group_by { |entity, _name| definition_key(entity.definition) }
      renamed.each_value do |members|
        definition = members.first[0].definition
        users = users_of(definition)
        members.each { |entity, _name| users << entity unless users.any? { |user| entity_key(user) == entity_key(entity) } }
        groups = users.group_by { |user| final.call(user) }
        touched = members.map { |_entity, name| name }.uniq
        untouched = users.reject { |user| desired.key?(entity_key(user)) }.map { |user| final.call(user) }.uniq
        # La definición original queda con un solo grupo de nombre: el único, el que ya la nombra o el más numeroso.
        # Con instancias que no se nombran, solo si todas ellas ya llevan ese mismo nombre.
        keeper = if groups.length == 1 then touched.first
                 elsif untouched.empty? then touched.find { |name| name == definition.name.to_s } || touched.max_by { |name| groups[name].length }
                 elsif untouched.length == 1 && touched.include?(untouched.first) then untouched.first
                 end
        planned = touched.map do |name|
          named = groups[name].select { |user| desired.key?(entity_key(user)) }
          next { definition: definition, name: name, members: named } if name == keeper
          { definition: definition, name: name, unique: named, members: named }
        end
        # Sin make_unique no se nombra ni la original: una definición compartida nunca lleva el nombre de solo una parte.
        if planned.all? { |step| !step[:unique] || (step[:unique].all? { |user| user.respond_to?(:make_unique) } && step[:unique].drop(1).all? { |user| user.respond_to?(:definition=) }) }
          steps.concat(planned)
        else
          members.each { |entity, _name| notes << [entity, 'SketchUp no permitió separar su definición, que comparten piezas con otros nombres.'] }
        end
      end
      synced.values.reject { |entity, _name| renamed.key?(definition_key(entity.definition)) }
            .group_by { |entity, _name| definition_key(entity.definition) }.each_value do |members|
        names = members.map { |_entity, name| name }.uniq
        next unless names.length == 1
        users = users_of(members.first[0].definition) | members.map(&:first)
        next unless users.uniq { |user| entity_key(user) }.all? { |user| user.name.to_s == names.first && !locked?(user) }
        steps << { definition: members.first[0].definition, name: names.first, members: members.map(&:first) }
      end
      { steps: assign_definition_names(steps), notes: notes }
    end

    # Nombre final de cada definición: el pedido si está libre; si otra definición ajena ya lo usa, el sufijo «#n»
    # que pone SketchUp (y se conserva el que ya tenía de un guardado anterior). Sin pasos que no cambian nada.
    def assign_definition_names(steps)
      renamed = steps.reject { |step| step[:unique] }.map { |step| definition_key(step[:definition]) }
      taken = {}
      all_definitions.each { |definition| taken[definition.name.to_s] = true unless renamed.include?(definition_key(definition)) }
      suffixed = ->(step) { !step[:unique] && step[:definition].name.to_s.match?(/\A#{Regexp.escape(step[:name])}#\d+\z/) }
      ordered = steps.sort_by.with_index { |step, i| [!step[:unique] && step[:definition].name.to_s == step[:name] ? 0 : (suffixed.call(step) ? 1 : 2), i] }
      ordered.each do |step|
        base = step[:name]; current = step[:unique] ? nil : step[:definition].name.to_s
        step[:target] = if !taken[base] then base
                        elsif suffixed.call(step) && !taken[current] then current
                        else
                          n = 1; n += 1 while taken["#{base}##{n}"]; "#{base}##{n}"
                        end
        taken[step[:target]] = true
      end
      steps.reject { |step| !step[:unique] && step[:definition].name.to_s == step[:target] }
    end

    UNIQUE_NOTE = 'SketchUp no separó su definición, que comparten piezas con otros nombres: el nombre quedó solo en la instancia.'
    SHARED_NOTE = 'Una copia con otro nombre no pudo separarse de esta definición: el nombre quedó solo en la instancia.'
    NAME_NOTE = 'SketchUp no aceptó el nombre de la definición: el nombre quedó solo en la instancia.'

    # Ejecuta un plan de #definition_plan / #definition_names. Va dentro de la operación del llamador.
    # RB-07 (0.8.46): lo que SketchUp no hace no aborta el guardado. Si make_unique no crea una definición nueva (en
    # SketchUp devuelve la misma instancia sin separar nada cuando la definición no se comparte, y con instancias en
    # definiciones sin colocar no está probado), esas piezas quedan con el nombre solo en la instancia, con nota, y
    # la definición compartida tampoco toma el nombre de las demás: nunca lleva el nombre de solo una parte. Lo mismo
    # si SketchUp no acepta un nombre de definición. El intercambio de nombres entre definiciones tiene un tope de
    # pasadas: si un nombre provisorio no aplica, no se cuelga; vuelve el nombre anterior y queda la nota.
    # Devuelve [[instancia, motivo]] (y, con rutas del plan, las anota en #definition_notes).
    def write_definition_names!(plan)
      @walked = nil
      notes = []
      routes = plan[:routes] || {}
      note = lambda do |entities, reason|
        entities.each do |entity|
          notes << [entity, reason]
          (routes[entity_key(entity)] || []).each { |route| note_definition(route, reason) }
        end
      end
      failed = {}
      steps = plan[:steps].map(&:dup).filter_map do |step|
        next step unless step[:unique]
        step[:unique].each { |entity| raise ExportError, 'Una pieza se bloqueó o dejó de existir.' unless valid?(entity) && !locked?(entity) }
        first, *rest = step[:unique]
        source = first.definition
        first.make_unique
        created = first.definition
        if created.nil? || definition_key(created) == definition_key(source)
          failed[definition_key(source)] = true
          note.call(step[:unique], UNIQUE_NOTE)
          next
        end
        moved = [first]
        rest.each do |entity|
          entity.definition = created
          if definition_key(entity.definition) == definition_key(created)
            moved << entity
          else
            failed[definition_key(source)] = true
            note.call([entity], UNIQUE_NOTE)
          end
        end
        copy_definition_attributes(source, created)
        step.merge(definition: created, members: moved)
      end
      # La definición original sigue compartida con piezas de otro nombre: no toma el nombre de ninguna parte.
      steps = steps.reject do |step|
        next false if step[:unique] || !failed[definition_key(step[:definition])]
        note.call(step[:members] || [], SHARED_NOTE)
        true
      end
      original = steps.to_h { |step| [step.object_id, step[:definition].name.to_s] }
      pending = steps.dup
      passes = 0
      until pending.empty?
        if (passes += 1) > steps.length * 2 + 1
          pending.each do |step|
            restore_definition_name(step[:definition], original[step.object_id])
            note.call(step[:members] || [], NAME_NOTE)
          end
          break
        end
        ready = pending.find { |step| pending.none? { |other| !other.equal?(step) && other[:definition].name.to_s == step[:target] } }
        unless ready
          # Dos definiciones del plan intercambian nombres: una toma uno provisorio dentro de la misma operación.
          held = pending.first[:definition]; base = held.name.to_s
          n = 1; n += 1 while pending.any? { |step| step[:target] == "#{base}~#{n}" } || all_definitions.any? { |d| d.name.to_s == "#{base}~#{n}" }
          held.name = "#{base}~#{n}"
          next
        end
        ready[:definition].name = ready[:target]
        actual = ready[:definition].name.to_s
        unless actual == ready[:target] || actual.match?(/\A#{Regexp.escape(ready[:name])}#\d+\z/)
          restore_definition_name(ready[:definition], original[ready.object_id])
          note.call(ready[:members] || [], NAME_NOTE)
        end
        pending.reject! { |step| step.equal?(ready) }
      end
      notes
    end

    # Vuelve al nombre que tenía la definición antes de esta operación (si un provisorio «~n» o un nombre rechazado
    # quedó puesto). Sin garantía: si SketchUp tampoco lo acepta, Deshacer lo vuelve todo.
    def restore_definition_name(definition, name)
      return if name.nil? || definition.name.to_s == name
      definition.name = name
    rescue StandardError
      nil
    end

    # SketchUp copia los atributos de la definición al hacerla única; por si alguna versión no lo hiciera, se
    # completan solo los que falten (nunca se sobrescribe un valor existente).
    def copy_definition_attributes(source, created)
      return unless source.respond_to?(:attribute_dictionaries) && created.respond_to?(:get_attribute) && created.respond_to?(:set_attribute)
      (source.attribute_dictionaries || []).each do |dictionary|
        dictionary.each_pair do |key, value|
          created.set_attribute(dictionary.name, key, value) if created.get_attribute(dictionary.name, key).nil?
        end
      end
    end

    def entity_key(entity)
      entity.respond_to?(:persistent_id) ? [:pid, entity.persistent_id] : [:object, entity.object_id]
    end

    # Componentes que usan la definición, incluidas las referencias dentro de definiciones sin colocar.
    def users_of(definition)
      list = definition.respond_to?(:instances) ? definition.instances.to_a : walked[:instances].select { |e| definition_key(e.definition) == definition_key(definition) }
      list.select { |entity| entity.respond_to?(:definition) && entity.respond_to?(:name) && component?(entity) && valid?(entity) }.uniq { |entity| entity_key(entity) }
    end

    def all_definitions
      @model.respond_to?(:definitions) ? @model.definitions.to_a : walked[:definitions]
    end

    # Sin DefinitionList ni ComponentDefinition#instances (dobles de prueba): se recorre el modelo.
    def walked
      @walked ||= begin
        instances = []; definitions = {}
        visit = lambda do |entities|
          @reader.containers(entities).each do |entity|
            instances << entity
            key = definition_key(entity.definition)
            next if definitions.key?(key)
            definitions[key] = entity.definition
            visit.call(@reader.entities_of(entity))
          end
        end
        visit.call(@model.entities)
        { instances: instances, definitions: definitions.values }
      end
    end

    # Filas que quedaron con el nombre solo en la instancia: [{'id','reason'}]. No son errores (la pieza sí se
    # nombró): la ventana las muestra aparte de #skipped. Desde 0.8.41 solo si SketchUp no permite make_unique.
    def definition_notes
      (@definition_notes || []).uniq { |row| row['id'] }
    end

    def note_definition(id, reason)
      (@definition_notes ||= []) << { 'id' => id, 'reason' => reason }
    end

    # Inventario (sin geometría) del último #guide_changes, para no recorrer el modelo otra vez.
    attr_reader :snapshot

    # Rows the last #guide_changes left without renaming: [{'id','reason'}].
    def skipped
      (@skipped || []).uniq { |row| row['id'] }
    end

    def skip(id, reason)
      (@skipped ||= []) << { 'id' => id, 'reason' => reason }
    end

    # A shared child is one SketchUp entity, even when it has several paths.
    # Only accept a coherent batch covering ALL occurrences; never make_unique,
    # detach geometry or silently propagate edits to unselected furniture.
    # Returns {persistent_id => [route, message]} for the entities that cannot
    # be renamed; the legacy preview flow raises the first one.
    def shared_batch_errors(changes, proposals, snapshot)
      errors={}
      changes.each do |change|
        entity=change[:entity]
        next if errors.key?(entity.persistent_id)
        routes=snapshot[:occurrences].fetch(entity.persistent_id.to_s)
        blocked=routes.lazy.map { |route| [route,safety(snapshot[:index].fetch(route),snapshot,proposals.keys)] }.find { |_route,error| error }
        if blocked
          errors[entity.persistent_id]=[blocked[0],"#{blocked[1]} No se renombró en SketchUp: incluí todas sus apariciones con el mismo nombre."]
          next
        end
        desired=routes.filter_map { |route| proposals[route] && proposals[route][:name] }.uniq
        if desired.length!=1 || desired.first!=change[:name]
          errors[entity.persistent_id]=[routes.find { |r| proposals[r] } || routes.first,"La pieza compartida#{change[:code] ? " #{change[:code]}" : ''} tiene nombres distintos entre sus apariciones. No se renombró en SketchUp: usá el mismo nombre para todas."]
          next
        end
        # Same name but incompatible bases/prefixes would corrupt future naming.
        records=changes.select { |other| other[:entity].persistent_id==entity.persistent_id }.map { |other| other[:meta] || other[:value] }.uniq
        errors[entity.persistent_id]=[routes.find { |r| proposals[r] } || routes.first,"Las apariciones compartidas#{change[:code] ? " de #{change[:code]}" : ''} tienen abreviaturas o nombres base incompatibles. No se renombró en SketchUp."] if records.length>1
      end
      errors
    end

    def validate_shared_batch!(changes, proposals, snapshot)
      error=shared_batch_errors(changes, proposals, snapshot).values.first
      raise ExportError, "#{error[0]}: #{error[1]}" if error
    end

    def apply(data)
      raise ExportError, 'Hay un renombrado en curso.' if @applying
      @applying = true
      started = false
      begin
        draft = @draft
        raise ExportError, 'Vista previa vencida. Volvé a revisar el mueble.' unless draft && data['token'] == draft[:token]
        current = inventory
        raise ExportError, 'El modelo o la guía cambió. Actualizá la vista previa antes de confirmar.' unless current[:signature] == draft[:snapshot][:signature]
        reviewed = preview(draft[:root]['id'])
        @draft = draft
        raise ExportError, reviewed['blockers'].join(' ') if reviewed['blocked']
        name = self.class.clean(data['name']); prefix = self.class.clean(data['prefix'], 20)
        bases = data['bases']
        raise ExportError, 'Listado de piezas inconsistente.' unless bases.is_a?(Hash) && bases.keys.sort == draft[:pieces].map { |row| row['id'] }.sort
        root = draft[:root]; root_entity = root['_entity']; root_meta = draft[:root_meta]
        changes = [{ entity: root_entity, id: root['id'], name: name, key: ROOT_KEY,
                     value: { 'version' => 1, 'name' => name, 'prefix' => prefix, 'originalName' => root_meta ? root_meta['originalName'] : root['currentName'] } }]
        draft[:pieces].each do |row|
          base = self.class.clean(bases.fetch(row['id']))
          proposed = self.class.clean("#{prefix} - #{base}")
          entity = draft[:snapshot][:index].fetch(row['id'])['_entity']; old_meta = metadata(entity, PIECE_KEY)
          changes << { entity: entity, id: row['id'], name: proposed, key: PIECE_KEY,
                       value: { 'version' => 1, 'base' => base, 'prefix' => prefix, 'originalName' => old_meta ? old_meta['originalName'] : entity.name.to_s, 'appliedName' => proposed } }
        end
        proposals=changes.to_h { |change| [change[:id], {node:current[:index].fetch(change[:id]),name:change[:name]}] }
        validate_shared_batch!(changes,proposals,current)
        definitions = definition_names(changes.select { |c| c[:key] == PIECE_KEY }.map { |c| [c[:id], c[:name]] }, current)
        updates = changes.select { |c| c[:entity].name.to_s != c[:name] || get(c[:entity], c[:key]) != JSON.generate(c[:value]) }
        updates=updates.uniq { |change| [change[:entity].persistent_id,change[:key]] }
        names = changes.to_h { |c| [c[:id], c[:name]] }
        guide = JSON.parse(JSON.generate(current[:guide])); guide_changed = false
        guide['furniture'].each do |furniture|
          furniture['pieces'].each do |piece|
            next unless names.key?(piece['id']) && piece['name'] != names[piece['id']]
            piece['name'] = names[piece['id']]; guide_changed = true
            if furniture['naming']
              base=furniture['naming']['bases'].find { |b| b['id']==piece['id'] }
              base['base']=piece['name'] if base && guide.fetch('workCode','').empty?
            end
          end
        end
        guide['revision'] += 1 if guide_changed
        encoded_guide = JSON.generate(guide)
        raise ExportError, 'La guía actualizada supera el límite.' if encoded_guide.bytesize > GuideStore::LIMIT
        if !updates.empty? || guide_changed || !definitions[:steps].empty?
          raise ExportError, 'No se pudo iniciar la operación.' unless @model.start_operation('Renombrar mueble Planos Santo', true)
          started = true
          updates.each do |change|
            entity = change[:entity]
            raise ExportError, 'Una entidad dejó de estar disponible o está bloqueada.' unless valid?(entity) && !locked?(entity)
            entity.name = change[:name]
            raise ExportError, 'SketchUp no aceptó el nombre propuesto.' unless entity.name == change[:name]
            entity.set_attribute(DICT, change[:key], JSON.generate(change[:value]))
          end
          write_definition_names!(definitions)
          @model.set_attribute(GuideStore::DICTIONARY, GuideStore::KEY, encoded_guide) if guide_changed
          raise ExportError, 'No se pudo confirmar el renombrado.' unless @model.commit_operation
          started = false
        end
        { 'changed' => updates.length + definitions[:steps].length, 'noChanges' => updates.empty? && !guide_changed && definitions[:steps].empty?,
          'guideNamesUpdated' => guide_changed, 'preview' => preview(root['id']) }
      rescue StandardError
        @model.abort_operation if started
        raise
      ensure
        @applying = false
      end
    end
  end
end
