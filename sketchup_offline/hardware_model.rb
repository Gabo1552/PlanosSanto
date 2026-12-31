# frozen_string_literal: true
require 'json'
require_relative 'hardware_plan'
module PlanosSanto
  # Herrajes en 3D (0.8.37): bisagras (0.8.66: codo 0, 9 o 18) y correderas dibujadas en el modelo donde las calculó Piezas
  # (sketchup_offline/ui/hardwarePlacement.ts). Cada mueble tiene su grupo propio en la raíz del modelo, con la
  # etiqueta «Planos Santo · Herrajes» y el diccionario PlanosSantoHerrajes: nunca se escribe dentro de un mueble ni
  # se toca una pieza, y el exportador saltea esos grupos (no son muebles ni piezas). Colocar reemplaza los herrajes
  # anteriores de ese mueble; colocar y quitar son UNA operación de Deshacer. Formas esquemáticas propias (cajas y
  # un cilindro), sin modelos de fabricantes. Probado sólo con dobles de la API: se valida en SketchUp real.
  module HardwareModel
    DICTIONARY = 'PlanosSantoHerrajes'
    TAG = 'Planos Santo · Herrajes'
    VERSION = 1
    MM = 1 / 25.4
    MAX_PLACEMENTS = 800
    KINDS = %w[hinge runner rail piston handle lock led].freeze
    # 0.8.63: un riel de puerta corrediza va arriba o abajo de la hoja; lo demás, a la izquierda o a la derecha.
    # 0.8.65: las bisagras de una rebatible van arriba.
    SIDES = { 'hinge' => %w[left right top], 'runner' => %w[left right], 'rail' => %w[top bottom], 'piston' => %w[left right],
              'handle' => %w[left right center], 'lock' => %w[left right center], 'led' => %w[bottom top] }.freeze
    # Medidas de las formas, en mm, en los ejes locales que manda la UI (ver hardwarePlacement.ts).
    HINGE_CUP = { center: [22.0, 0.0, 0.0], radius: 17.5, depth: 12.0 }.freeze
    # 0.8.66: dónde queda la cara de adentro del lateral según el codo: ahí apoya la base.
    HINGE_FACES = { 0 => 18.0, 9 => 9.0, 18 => 0.0 }.freeze
    RUNNER = { half: 6.25, height: 35.0 }.freeze
    # 0.8.65: la corredera oculta va debajo de la caja: más ancha y más baja.
    # 0.8.66: la forma sigue siendo un esquema; dónde va sale de una ficha (HardwarePlan::HIDDEN).
    HIDDEN_RUNNER = { half: 22.5, height: 22.0 }.freeze
    # 0.8.65: pistón a gas: cuerpo y vástago, centrados en la línea que une sus dos puntas.
    PISTON = { body: 7.5, rod: 4.0, part: 0.6 }.freeze
    PISTON_LENGTHS = (100..700).freeze
    # 0.9.3: tirador esquemático propio: una barra sobre dos patas, que sobresale `tip` de cada agujero; de un solo tornillo, un botón. La
    # cerradura es un cilindro que asoma por la cara de afuera. `y` = 0 es esa cara.
    HANDLE = { tip: 15.0, leg: 4.0, out: 26.0, bar: 5.0, knob: 12.0, knob_out: 25.0 }.freeze
    HANDLE_CENTERS = (0..1200).freeze
    HANDLE_RGB = { 'negro' => [32, 32, 34], 'aluminio' => [190, 193, 196] }.freeze
    LOCK = { radius: 9.0, out: 4.0, depth: 22.0 }.freeze
    # 0.8.64: del espesor de una hoja: los rieles de dos corredizas vecinas no se pisan.
    # 0.9.3: el alto sale del tipo de guía (HardwarePlan::RAIL_TYPES) y el ancho, de las hojas que corren en el hueco; esto es lo de antes.
    RAIL = { half: 9.0, height: 10.0 }.freeze
    RAIL_WIDTHS = (5..400).freeze
    # 0.9.3 · Perfil LED: un esquema de 17 × 8 mm. `half`, desde el eje; el difusor va arriba del aluminio, más angosto.
    LED = { half: 8.5, height: 8.0, body: 6.0, cover: 6.5 }.freeze
    RAIL_MIN = 100
    RAIL_MAX = 6000
    # 0.8.39: lo elegido en Piezas por pieza física (puerta, frente de cajón o ninguno), en un atributo del modelo.
    # 0.8.63: también puerta corrediza ('sliding'), que se elige con la herramienta Herrajes.
    ROLES_KEY = 'roles_v1'
    ROLES = %w[door drawer sliding none].freeze
    # 0.8.63: 'part:<id>' es una pieza de esa puerta o ese frente (un larguero, el panel): no lleva herrajes propios.
    # Una versión anterior no la reconoce y la deja como está.
    PART_OF = 'part:'
    MAX_ROLES = 5000
    # 0.8.65: cómo es el herraje de cada puerta o cajón: {id => {'close','codo','runner','height','heights','lift','pistons','pistonAt','force'}}.
    # Va aparte de los roles para que una versión anterior abra el modelo igual y no lo toque.
    SETUPS_KEY = 'setups_v1'
    SETUP_FIELDS = {
      'close' => ->(value) { %w[common soft].include?(value) },
      'codo' => ->(value) { value.is_a?(Integer) && HardwarePlan::ELBOWS.include?(value) },
      'runner' => ->(value) { %w[telescopic hidden].include?(value) },
      'height' => ->(value) { height?(value) },
      'heights' => ->(value) { value.is_a?(Array) && value.length <= 10 && value.all? { |height| height?(height) } },
      'lift' => ->(value) { value == true },
      'pistons' => ->(value) { HardwarePlan::PISTONS.include?(value) },
      'pistonAt' => ->(value) { value.is_a?(Array) && value.length == 2 && value.all? { |height| height?(height) } },
      'force' => ->(value) { value.is_a?(Integer) && HardwarePlan::PISTON_FORCES.include?(value) },
      'rail' => ->(value) { HardwarePlan::RAIL_TYPES.key?(value) },
      # 0.9.3: dónde va el tirador y si lleva cerradura; un número, del canto de abajo de la pieza a su centro.
      'handle' => ->(value) { %w[auto top bottom none].include?(value) || height?(value) },
      'lock' => ->(value) { value == true || height?(value) }
    }.freeze
    DAMAGED_SETUPS = 'Los tipos y alturas de herrajes guardados en este SKP están dañados o son de otra versión. No se sobrescribieron; conservá una copia del SKP.'
    DAMAGED_ROLES = 'Las funciones de herrajes guardadas en este SKP están dañadas o son de otra versión. No se sobrescribieron; conservá una copia del SKP.'

    module_function

    def group?(entity)
      entity.is_a?(Sketchup::Group) && entity.respond_to?(:get_attribute) && entity.get_attribute(DICTIONARY, 'role') == 'group'
    end

    # RB-17 (0.8.46): también los grupos que el operador metió dentro de otro grupo (se buscan por atributo en las
    # definiciones de grupo del modelo, no solo en la raíz). Cada uno una vez.
    def groups(model)
      root = model.entities.select { |entity| group?(entity) && live?(entity) }
      nested = []
      if model.respond_to?(:definitions) && model.definitions.respond_to?(:each)
        model.definitions.each do |definition|
          next unless definition.respond_to?(:group?) && definition.group? && definition.respond_to?(:instances)
          definition.instances.each { |entity| nested << entity if group?(entity) && live?(entity) }
        end
      end
      (root + nested).uniq
    end

    def live?(entity)
      !entity.respond_to?(:valid?) || entity.valid?
    end

    def items(group)
      group.entities.select { |entity| entity.is_a?(Sketchup::ComponentInstance) && entity.get_attribute(DICTIONARY, 'role') == 'item' }
    end

    # Lo colocado, por mueble: cantidad de bisagras y correderas y el lado de las bisagras de cada puerta.
    # Un mueble con más de un grupo (uno conservado por lo agregado a mano, o uno copiado) suma en una sola fila.
    # 0.8.55: 'orphan' => true si ese mueble ya no está en el modelo (borrado o metido en otro grupo).
    def status(model)
      rows = {}
      groups(model).each do |group|
        id = group.get_attribute(DICTIONARY, 'furnitureId')
        row = rows[id] ||= { 'furnitureId' => id, 'furnitureName' => group.get_attribute(DICTIONARY, 'furnitureName'), 'hinges' => 0, 'runners' => 0, 'sides' => {} }
        items(group).each do |item|
          kind = item.get_attribute(DICTIONARY, 'kind')
          row['hinges'] += 1 if kind == 'hinge'
          row['runners'] += 1 if kind == 'runner'
          row['rails'] = row['rails'].to_i + 1 if kind == 'rail'
          row['pistons'] = row['pistons'].to_i + 1 if kind == 'piston'
          # 0.9.3: tiradores y cerraduras, con qué y dónde se dibujó cada uno.
          { 'handle' => %w[handles handleSpecs], 'lock' => %w[locks lockSpecs] }.fetch(kind, []).each_slice(2) do |count, specs|
            row[count] = row[count].to_i + 1
            (row[specs] ||= {})[item.get_attribute(DICTIONARY, 'pieceId')] = item.get_attribute(DICTIONARY, 'spec').to_s
          end
          # 0.9.3: cada tramo de LED, con su pieza, su cara y su largo: la ventana hace la compra con esto.
          (row['leds'] ||= []) << { 'pieceId' => item.get_attribute(DICTIONARY, 'pieceId'), 'side' => item.get_attribute(DICTIONARY, 'side'), 'lengthMm' => item.get_attribute(DICTIONARY, 'lengthMm') } if kind == 'led'
          # 0.8.65: con qué tipo y a qué altura se dibujó, para avisar si después cambia. '' en lo dibujado antes.
          (row['specs'] ||= {})[item.get_attribute(DICTIONARY, 'pieceId')] = item.get_attribute(DICTIONARY, 'spec').to_s if %w[runner piston rail].include?(kind)
          # 0.8.66: el codo con que se dibujó, si no es 0.
          codo = item.get_attribute(DICTIONARY, 'codo') if kind == 'hinge'
          (row['codos'] ||= {})[item.get_attribute(DICTIONARY, 'pieceId')] = codo if codo
          next unless kind == 'hinge' && item.get_attribute(DICTIONARY, 'side') != 'top'
          row['sides'][item.get_attribute(DICTIONARY, 'pieceId')] = item.get_attribute(DICTIONARY, 'side')
          # 0.8.61: a qué altura de la puerta se dibujó, para avisar si después se cambia. Las anteriores no lo dicen.
          height = item.get_attribute(DICTIONARY, 'heightMm')
          ((row['heights'] ||= {})[item.get_attribute(DICTIONARY, 'pieceId')] ||= []) << height if height
        end
      end
      rows.each { |id, row| row['orphan'] = true if id.is_a?(String) && !furniture?(model, id) }
      rows.values
    end

    # El mueble de esa ruta de persistent_id («101», «7/101»), con los mismos ids que el exportador.
    def furniture?(model, id)
      entities = model.entities
      id.split('/').all? do |pid|
        found = entities.select { |entity| (entity.is_a?(Sketchup::Group) || entity.is_a?(Sketchup::ComponentInstance)) && live?(entity) && entity.persistent_id.to_s == pid }.first
        entities = found.definition.entities if found
        found
      end
    end

    # RB-17: quita lo que dibujó la extensión. Si el operador agregó algo propio al grupo, el grupo queda con eso
    # (solo se borran los herrajes marcados); si no, se borra el grupo entero, como antes. Devuelve cuántos quitó.
    # 0.8.63 `keep`: los que se dejan (los rieles, si la ventana no los calculó).
    def clear(group, keep: [])
      generated = items(group) - keep
      if group.entities.select { |entity| !generated.include?(entity) && live?(entity) }.empty?
        group.erase!
      else
        generated.each { |item| item.erase! if live?(item) }
      end
      generated.length
    end

    # Un grupo que quedó solo con lo que agregó el operador: quitar no tiene nada que hacer ahí.
    def only_own?(group)
      items(group).empty? && !group.entities.select { |entity| live?(entity) }.empty?
    end

    # `request`: [{'id'=>mueble, 'placements'=>[{pieceId, kind, side, lengthMm, matrix}]}] contra los muebles generados.
    # 0.8.62: con 'pieceIds' se reemplazan solo los herrajes de esas piezas; los demás del mueble quedan como estaban.
    def place(model, document, request)
      plan = validate(document, request)
      count = 0
      chosen = stored_roles(model)
      operation(model, 'Colocar herrajes') do
        layer = tag(model)
        plan.each do |entry|
          # 0.8.63: colocar todo saca lo que la herramienta Herrajes haya puesto en las mismas piezas bajo otro grupo contenedor.
          # 0.9.3: también los rieles, que ahora calcula la ventana; si no mandó ninguno, los dibujados quedan.
          rails = entry[:placements].any? { |placement| placement['kind'] == 'rail' }
          # Los LED los pone la herramienta: se quedan mientras esté su pieza.
          keep = ->(item) { led?(item) ? entry[:pieces].include?(item.get_attribute(DICTIONARY, 'pieceId')) : !rails && keep_rail?(item, chosen, entry[:sliding]) }
          before = groups(model).select { |group| group.get_attribute(DICTIONARY, 'furnitureId') == entry[:id] }
          others = groups(model) - before
          erase_items(of_pieces(entry[:pieces], others).reject(&keep), others) unless entry[:only]
          replaced = entry[:only] ? of_pieces(entry[:only], before).reject { |item| led?(item) } : []
          before.each { |group| clear(group, keep: items(group).select(&keep)) } unless entry[:only]
          next if entry[:placements].empty?
          group = (entry[:only] && before.find { |found| in_place?(model, found) }) || add_group(model, layer, entry)
          entry[:placements].each { |placement| add_item(model, group, layer, placement) }
          count += entry[:placements].length
          # Después de agregar: un grupo que se queda sin nada desaparece solo en SketchUp.
          erase_items(replaced, entry[:only] ? before - [group] : [])
        end
      end
      { 'placed' => count, 'status' => status(model) }
    end

    # 0.8.63 · Herramienta Herrajes: los herrajes de UNA puerta o frente (`parts`, las piezas que la forman), tocada en el
    # modelo, y qué es (`roles`), en una sola operación. Lo de las demás piezas no se toca y no hace falta haber generado
    # las guías: las piezas las midió la herramienta en este mismo clic.
    # 0.9.3 `rails`: las hojas del hueco de una corrediza, que comparten un par de rieles: los de todas se cambian por este.
    # `kinds`: se reemplazan solo los de esas clases (el tirador no toca las bisagras).
    def brush(model, id:, name:, placements:, parts:, roles:, setups: nil, rails: [], kinds: nil)
      raise ExportError, 'Esa pieza no lleva herrajes.' if placements.empty?
      placements.each { |placement| check_placement!(placement, parts + rails) }
      updated = roles_with(model, roles, released: parts)
      kept = setups_with(model, parts.map { |part| [part, nil] }.to_h.merge(setups)) if setups
      operation(model, 'Herrajes de una pieza') do
        layer = tag(model)
        found = groups(model)
        replaced = (of_kinds(of_pieces(parts, found), kinds).reject { |item| led?(item) } + rails_of(rails, found)).uniq
        group = found.find { |item| item.get_attribute(DICTIONARY, 'furnitureId') == id && in_place?(model, item) } || add_group(model, layer, id: id, name: name.to_s[0, 80])
        placements.each { |placement| add_item(model, group, layer, placement) }
        erase_items(replaced, found - [group])
        model.set_attribute(DICTIONARY, ROLES_KEY, JSON.generate(updated)) if updated
        model.set_attribute(DICTIONARY, SETUPS_KEY, JSON.generate(kept)) if kept
      end
      placements.length
    end

    # 0.9.3 · Los tramos de LED de una cara de UNA pieza, en una sola operación. Reemplaza los de esa cara; lo demás no se toca.
    def light(model, id:, name:, placements:, piece:)
      raise ExportError, 'Ahí no entra un perfil LED.' if placements.empty?
      placements.each { |placement| check_placement!(placement, [piece]) }
      raise ExportError, 'Lista de herrajes inválida.' unless placements.all? { |placement| placement['kind'] == 'led' }
      sides = placements.map { |placement| placement['side'] }
      operation(model, 'Perfil LED') do
        layer = tag(model)
        found = groups(model)
        replaced = of_pieces([piece], found).select { |item| led?(item) && sides.include?(item.get_attribute(DICTIONARY, 'side')) }
        group = found.find { |item| item.get_attribute(DICTIONARY, 'furnitureId') == id && in_place?(model, item) } || add_group(model, layer, id: id, name: name.to_s[0, 80])
        placements.each { |placement| add_item(model, group, layer, placement) }
        erase_items(replaced, found - [group])
      end
      placements.length
    end

    # La ventana saca el LED de esas piezas; los demás herrajes quedan. Sin nada que quitar no abre operación.
    def unlight(model, pieces)
      raise ExportError, 'Elegí piezas.' unless pieces.is_a?(Array) && !pieces.empty? && pieces.length <= MAX_ROLES && pieces.all? { |id| id.is_a?(String) }
      owners = groups(model)
      found = of_pieces(pieces, owners).select { |item| led?(item) }
      operation(model, 'Quitar LED') { erase_items(found, owners) } unless found.empty?
      { 'removed' => found.length, 'status' => status(model) }
    end

    def led?(item)
      item.get_attribute(DICTIONARY, 'kind') == 'led'
    end

    # Saca los herrajes dibujados de esas piezas y deja dicho qué son ahora (`roles`; nil: decide el nombre).
    # 0.9.3: con `kinds`, solo los de esas clases, y `setups` dice qué queda guardado de la pieza.
    def unbrush(model, parts:, roles:, kinds: nil, setups: {})
      owners = groups(model)
      found = of_kinds(of_pieces(parts, owners), kinds)
      updated = kinds ? nil : roles_with(model, roles, released: parts)
      # Lo dañado o de otra versión no frena sacar un herraje: queda como estaba.
      kept = setups_with(model, parts.map { |part| [part, nil] }.to_h.merge(setups)) if stored_setups(model)
      return 0 if found.empty? && updated.nil? && (kinds.nil? || kept.nil?)
      operation(model, 'Quitar herrajes de una pieza') do
        erase_items(found, owners)
        model.set_attribute(DICTIONARY, ROLES_KEY, JSON.generate(updated)) if updated
        model.set_attribute(DICTIONARY, SETUPS_KEY, JSON.generate(kept)) if kept
      end
      found.length
    end

    # Lo elegido con esos cambios; nil si no cambia nada. Lo que esta versión no entiende queda como estaba (RB-05).
    # `released`: piezas que dejan de ser una puerta de varias (se tocaron de nuevo): se olvidan sus partes. Con nil también.
    def roles_with(model, roles, released: [])
      current = stored_roles(model)
      raise ExportError, DAMAGED_ROLES unless current
      free = released + roles.select { |_, role| role.nil? }.map(&:first)
      updated = current.reject { |_, role| role.is_a?(String) && role.start_with?(PART_OF) && free.include?(role[PART_OF.length..-1]) }
      roles.each { |id, role| role ? updated[id] = role : updated.delete(id) }
      raise ExportError, 'Demasiadas piezas elegidas.' if updated.length > MAX_ROLES
      updated == current ? nil : updated
    end

    def of_pieces(pieces, found)
      found.flat_map { |group| items(group) }.select { |item| pieces.include?(item.get_attribute(DICTIONARY, 'pieceId')) }
    end

    def of_kinds(items, kinds)
      kinds ? items.select { |item| kinds.include?(item.get_attribute(DICTIONARY, 'kind')) } : items
    end

    def rails_of(pieces, found)
      of_pieces(pieces, found).select { |item| item.get_attribute(DICTIONARY, 'kind') == 'rail' }
    end

    # Un riel se queda mientras su hoja siga siendo corrediza: elegida así o, sin elección, por su nombre.
    def keep_rail?(item, chosen, sliding)
      return false unless item.get_attribute(DICTIONARY, 'kind') == 'rail'
      id = item.get_attribute(DICTIONARY, 'pieceId')
      chosen.nil? || (chosen[id] ? chosen[id] == 'sliding' : sliding.include?(id))
    end

    # Borra esos herrajes y los grupos (`owners`) que queden sin nada.
    def erase_items(list, owners)
      list.each { |item| item.erase! if live?(item) }
      owners.each { |group| erase_empty(group) }
    end

    def erase_empty(group)
      group.erase! if live?(group) && group.entities.select { |entity| live?(entity) }.empty?
    end

    def add_item(model, group, layer, placement)
      instance = group.entities.add_instance(definition(model, placement['kind'], placement['lengthMm'], placement['codo'] || (placement['type'] unless placement['kind'] == 'handle'), placement['widthMm']), transformation(placement['matrix']))
      raise ExportError, 'SketchUp no pudo colocar un herraje.' unless instance
      instance.layer = layer
      paint_handle(model, instance, placement['type']) if placement['kind'] == 'handle'
      { 'role' => 'item', 'pieceId' => placement['pieceId'], 'kind' => placement['kind'], 'side' => placement['side'],
        'lengthMm' => placement['lengthMm'], 'heightMm' => placement['heightMm'],
        'codo' => placement['codo'], 'type' => placement['type'], 'spec' => placement['spec'], 'widthMm' => placement['widthMm'] }.each { |key, value| instance.set_attribute(DICTIONARY, key, value) unless value.nil? }
    end

    # 0.9.3: el color, con un material propio del modelo (uno por color, que se reconoce por su atributo y no por su nombre).
    def paint_handle(model, instance, color)
      return unless model.respond_to?(:materials) && instance.respond_to?(:material=)
      found = model.materials.to_a.find { |material| material.respond_to?(:get_attribute) && material.get_attribute(DICTIONARY, 'handle') == color }
      unless found
        found = model.materials.add("Planos Santo · Tirador #{color}")
        found.color = Sketchup::Color.new(*HANDLE_RGB.fetch(color))
        found.set_attribute(DICTIONARY, 'handle', color)
      end
      instance.material = found
    end

    def add_group(model, layer, entry)
      group = model.entities.add_group
      group.name = "Herrajes · #{entry[:name]}"
      group.layer = layer
      { 'role' => 'group', 'version' => VERSION, 'furnitureId' => entry[:id], 'furnitureName' => entry[:name] }.each { |key, value| group.set_attribute(DICTIONARY, key, value) }
      group
    end

    # Un grupo de la raíz que nadie movió: adentro valen las mismas coordenadas del modelo.
    def in_place?(model, group)
      return false if model.entities.select { |entity| entity.equal?(group) }.empty?
      identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
      group.transformation.to_a.zip(identity).all? { |a, b| (a.to_f - b).abs < 1e-6 }
    end

    # Quita los herrajes de esos muebles (todos si `ids` es nil). Sin nada que quitar no abre operación.
    def remove(model, ids = nil)
      raise ExportError, 'Elegí qué muebles.' unless ids.nil? || (ids.is_a?(Array) && ids.all? { |id| id.is_a?(String) })
      # 0.8.63: también los que la herramienta Herrajes puso en un módulo de adentro de ese mueble.
      mine = ->(id) { ids.nil? || ids.any? { |own| id == own || id.to_s.start_with?("#{own}/") } }
      found = groups(model).select { |group| mine.call(group.get_attribute(DICTIONARY, 'furnitureId')) && !only_own?(group) }
      removed = found.sum { |group| items(group).length }
      operation(model, 'Quitar herrajes') { found.each { |group| clear(group) } } unless found.empty?
      { 'removed' => removed, 'status' => status(model) }
    end

    # Lo elegido por pieza: {id de pieza => 'door' | 'drawer' | 'sliding' | 'none'}. Un valor dañado se ignora (no se adivina).
    def roles(model)
      stored = stored_roles(model)
      return {} unless stored
      stored.select { |id, role| id.is_a?(String) && (ROLES.include?(role) || (role.is_a?(String) && role.start_with?(PART_OF))) }
    end

    # RB-05 (0.8.46): el atributo completo, con lo que esta versión no reconoce (roles de una versión más nueva,
    # piezas de otro análisis). {} si no hay nada guardado; nil si está dañado o no es un objeto JSON.
    def stored_roles(model)
      stored_object(model, ROLES_KEY)
    end

    def stored_object(model, key)
      raw = model.get_attribute(DICTIONARY, key)
      return {} if raw.nil?
      return nil unless raw.is_a?(String) && raw.bytesize <= 1_000_000
      value = JSON.parse(raw)
      value.is_a?(Hash) ? value : nil
    rescue JSON::ParserError
      nil
    end

    def height?(value)
      value.is_a?(Numeric) && !value.is_a?(Complex) && value.finite? && value.between?(0, 10_000)
    end

    def stored_setups(model)
      stored_object(model, SETUPS_KEY)
    end

    # 0.8.65: lo guardado que esta versión entiende, por pieza.
    def setups(model)
      (stored_setups(model) || {}).each_with_object({}) do |(id, value), found|
        next unless value.is_a?(Hash)
        known = value.select { |field, content| SETUP_FIELDS.key?(field) && SETUP_FIELDS[field].call(content) }
        found[id] = known unless known.empty?
      end
    end

    # Lo guardado con esos cambios ({id => campos completos, o nil para olvidar}); nil si no cambia nada. Los campos que esta
    # versión no conoce quedan como estaban.
    def setups_with(model, changes)
      current = stored_setups(model)
      raise ExportError, DAMAGED_SETUPS unless current
      updated = current.dup
      changes.each do |id, fields|
        own = updated[id].is_a?(Hash) ? updated[id].reject { |field, _| SETUP_FIELDS.key?(field) } : {}
        own = own.merge(fields || {})
        own.empty? ? updated.delete(id) : updated[id] = own
      end
      raise ExportError, 'Demasiadas piezas elegidas.' if updated.length > MAX_ROLES
      updated == current ? nil : updated
    end

    # 0.8.65 Ventana Herrajes: cierre, tipo y alturas de esas piezas. `changes`: {id => {campo => valor, o nil para sacarlo}}.
    def set_setups(model, document, changes)
      raise ExportError, 'Primero generá las guías en Muebles.' unless document.is_a?(Hash) && document['furniture'].is_a?(Array)
      raise ExportError, 'Elección de herrajes inválida.' unless changes.is_a?(Hash) && !changes.empty? && changes.length <= MAX_ROLES &&
        changes.values.all? { |fields| fields.is_a?(Hash) && fields.all? { |field, value| SETUP_FIELDS.key?(field) && (value.nil? || SETUP_FIELDS[field].call(value)) } }
      pieces = []
      Exporter.each_node(document['furniture']) { |node| pieces << node['id'] if node['mesh'] }
      raise ExportError, 'Esa pieza ya no está en Piezas: volvé a generar.' unless (changes.keys - pieces).empty?
      now = setups(model)
      updated = setups_with(model, changes.map { |id, fields| [id, (now[id] || {}).merge(fields).compact] }.to_h)
      operation(model, 'Tipo y altura de herrajes') { model.set_attribute(DICTIONARY, SETUPS_KEY, JSON.generate(updated)) } if updated
      { 'setups' => setups(model) }
    end

    # Elige (o con `role` nil, quita la elección) para esas piezas de los muebles generados. Una operación de Deshacer;
    # sin cambios no abre ninguna.
    def set_roles(model, document, ids, role)
      raise ExportError, 'Primero generá las guías en Muebles.' unless document.is_a?(Hash) && document['furniture'].is_a?(Array)
      raise ExportError, 'Elegí piezas.' unless ids.is_a?(Array) && !ids.empty? && ids.length <= MAX_ROLES && ids.all? { |id| id.is_a?(String) }
      raise ExportError, 'Elección de herrajes inválida.' unless role.nil? || ROLES.include?(role)
      pieces = []
      Exporter.each_node(document['furniture']) { |node| pieces << node['id'] if node['mesh'] }
      raise ExportError, 'Esa pieza ya no está en Piezas: volvé a generar.' unless (ids - pieces).empty?
      # RB-05: se reescribe el atributo completo cambiando solo las piezas elegidas; lo que esta versión no entiende
      # queda como estaba. Un atributo dañado no se pisa (como la guía): se avisa y no se escribe nada.
      updated = roles_with(model, ids.map { |id| [id, role] }.to_h)
      operation(model, 'Herrajes de una pieza') { model.set_attribute(DICTIONARY, ROLES_KEY, JSON.generate(updated)) } if updated
      { 'roles' => roles(model) }
    end

    def validate(document, request)
      raise ExportError, 'Primero generá las guías en Muebles.' unless document.is_a?(Hash) && document['furniture'].is_a?(Array)
      raise ExportError, 'Elegí qué muebles.' unless request.is_a?(Array) && !request.empty? && request.length <= Exporter::MAX_FURNITURE
      roots = document['furniture'].map { |root| [root['id'], root] }.to_h
      total = 0
      plan = request.map do |entry|
        raise ExportError, 'Lista de herrajes inválida.' unless entry.is_a?(Hash) && entry['id'].is_a?(String) && entry['placements'].is_a?(Array)
        root = roots[entry['id']]
        raise ExportError, 'Ese mueble ya no está en Piezas: volvé a generar.' unless root
        pieces = []; sliding = []
        Exporter.each_node([root]) do |node|
          next unless node['mesh']
          pieces << node['id']
          sliding << node['id'] if node['name'].to_s.match?(HardwarePlan::SLIDING)
        end
        total += entry['placements'].length
        raise ExportError, "Son más de #{MAX_PLACEMENTS} herrajes de una vez: colocalos por mueble." if total > MAX_PLACEMENTS
        entry['placements'].each { |placement| check_placement!(placement, pieces) }
        only = entry['pieceIds']
        unless only.nil? || (only.is_a?(Array) && !only.empty? && (only - pieces).empty? && entry['placements'].all? { |placement| only.include?(placement['pieceId']) })
          raise ExportError, 'Esa pieza ya no está en Piezas: volvé a generar.'
        end
        { id: entry['id'], name: root['name'].to_s[0, 80], placements: entry['placements'], pieces: pieces, only: only, sliding: sliding }
      end
      raise ExportError, 'Hay un mueble repetido en la lista de herrajes.' unless plan.map { |entry| entry[:id] }.uniq.length == plan.length
      plan
    end

    def check_placement!(placement, pieces)
      raise ExportError, 'Lista de herrajes inválida.' unless placement.is_a?(Hash) && KINDS.include?(placement['kind']) && SIDES[placement['kind']].include?(placement['side'])
      raise ExportError, 'Esa pieza ya no está en Piezas: volvé a generar.' unless pieces.include?(placement['pieceId'])
      length = placement['lengthMm']
      raise ExportError, 'Lista de herrajes inválida.' unless placement['type'].nil? || (placement['kind'] == 'runner' && placement['type'] == 'hidden') || (placement['kind'] == 'rail' && HardwarePlan::RAIL_TYPES.key?(placement['type'])) || (placement['kind'] == 'handle' && HANDLE_RGB.key?(placement['type']))
      wide = placement['widthMm']
      raise ExportError, 'Lista de herrajes inválida.' unless wide.nil? || (placement['kind'] == 'rail' && wide.is_a?(Numeric) && wide.finite? && RAIL_WIDTHS.cover?(wide))
      raise ExportError, 'Lista de herrajes inválida.' unless placement['codo'].nil? || (placement['kind'] == 'hinge' && [9, 18].include?(placement['codo']))
      raise ExportError, 'Lista de herrajes inválida.' unless placement['spec'].nil? || (placement['spec'].is_a?(String) && placement['spec'].length <= 60)
      if placement['kind'] == 'runner'
        raise ExportError, 'Largo de corredera inválido.' unless length.is_a?(Numeric) && length.finite? && length.between?(100, 1000)
      elsif placement['kind'] == 'rail'
        raise ExportError, 'Largo de riel inválido.' unless length.is_a?(Numeric) && length.finite? && length.between?(RAIL_MIN, RAIL_MAX)
      elsif placement['kind'] == 'led'
        raise ExportError, 'Largo de perfil LED inválido.' unless length.is_a?(Numeric) && length.finite? && length.between?(RAIL_MIN, RAIL_MAX)
      elsif placement['kind'] == 'piston'
        raise ExportError, 'Largo de pistón inválido.' unless length.is_a?(Numeric) && length.finite? && PISTON_LENGTHS.cover?(length)
      elsif placement['kind'] == 'handle'
        raise ExportError, 'Tirador inválido.' unless length.is_a?(Numeric) && length.finite? && HANDLE_CENTERS.cover?(length) && placement['type']
      else
        raise ExportError, 'Lista de herrajes inválida.' unless length.nil?
        height = placement['heightMm']
        raise ExportError, 'Altura de bisagra inválida.' unless height.nil? || height?(height)
      end
      raise ExportError, 'Ubicación de herraje inválida.' unless matrix?(placement['matrix'])
    end

    # Rotación pura (ejes unitarios, perpendiculares y derechos) y traslación en rango, como arma la UI.
    def matrix?(value)
      return false unless value.is_a?(Array) && value.length == 16 && value.all? { |n| n.is_a?(Numeric) && n.finite? }
      return false unless value.values_at(3, 7, 11).all? { |n| n.abs < 1e-6 } && (value[15] - 1).abs < 1e-6
      x, y, z = [0, 4, 8].map { |i| value[i, 3] }
      dot = ->(a, b) { a.zip(b).sum { |p, q| p * q } }
      return false unless [x, y, z].all? { |axis| (dot.call(axis, axis) - 1).abs < 1e-3 }
      return false unless [[x, y], [y, z], [x, z]].all? { |a, b| dot.call(a, b).abs < 1e-3 }
      cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
      dot.call(cross, z) > 0 && value[12, 3].all? { |n| n.abs <= 1_000_000 }
    end

    def transformation(matrix)
      Geom::Transformation.new(matrix[0, 12].map(&:to_f) + matrix[12, 3].map { |n| n.to_f * MM } + [1.0])
    end

    def tag(model)
      model.layers[TAG] || model.layers.add(TAG)
    end

    # Una definición por forma y largo, reutilizada entre muebles y colocaciones. `type`: en una bisagra, su codo.
    def definition(model, kind, length, type = nil, width = nil)
      # Los rieles de la 0.8.63 eran más anchos y las ocultas de la 0.8.65, más altas: llevan otra clave para no reutilizar su forma.
      return front_definition(model, kind, length) if HardwarePlan::FRONTS.include?(kind)
      codo = type || 0 if kind == 'hinge'
      key = codo ? "hinge-codo#{codo}" : "#{kind}-#{"#{type}-" if type}#{length.round}#{'-18' if kind == 'rail'}#{'-22' if type == 'hidden'}"
      key = "rail-#{type}-#{[length, width || RAIL[:half] * 2].map { |n| n.to_f.round(1) }.join('x')}" if kind == 'rail' && type
      found = model.definitions.find { |item| item.respond_to?(:get_attribute) && item.get_attribute(DICTIONARY, 'definition') == key && item.get_attribute(DICTIONARY, 'version') == VERSION }
      return found if found
      name = { 'rail' => 'Riel', 'piston' => 'Pistón', 'led' => 'Perfil LED' }.fetch(kind, type == 'hidden' ? 'Corredera oculta' : 'Corredera')
      created = model.definitions.add(codo ? "Planos Santo · Bisagra codo #{codo}" : "Planos Santo · #{name} #{"#{HardwarePlan::RAIL_TYPES[type][:name]} " if kind == 'rail' && type}#{length.round} mm")
      created.set_attribute(DICTIONARY, 'definition', key)
      created.set_attribute(DICTIONARY, 'version', VERSION)
      if kind == 'hinge'
        cylinder(created.entities, HINGE_CUP[:center], HINGE_CUP[:radius], HINGE_CUP[:depth])
        hinge_boxes(codo).each { |low, high| box(created.entities, low, high) }
      else
        solids(kind, length, type, width).each { |low, high| box(created.entities, low, high) }
      end
      created
    end

    # 0.9.3: un tirador por distancia entre agujeros (0: de botón) y una sola cerradura.
    def front_definition(model, kind, length)
      key = kind == 'lock' ? 'lock' : "handle-#{HardwarePlan.text(length)}"
      found = model.definitions.find { |item| item.respond_to?(:get_attribute) && item.get_attribute(DICTIONARY, 'definition') == key && item.get_attribute(DICTIONARY, 'version') == VERSION }
      return found if found
      created = model.definitions.add("Planos Santo · #{kind == 'lock' ? 'Cerradura' : length.zero? ? 'Tirador botón' : "Tirador #{HardwarePlan.text(length)} mm"}")
      created.set_attribute(DICTIONARY, 'definition', key)
      created.set_attribute(DICTIONARY, 'version', VERSION)
      if kind == 'lock' then cylinder(created.entities, [0.0, LOCK[:out], 0.0], LOCK[:radius], LOCK[:depth])
      elsif length.zero? then cylinder(created.entities, [0.0, HANDLE[:knob_out], 0.0], HANDLE[:knob], HANDLE[:knob_out])
      else solids(kind, length).each { |low, high| box(created.entities, low, high) }
      end
      created
    end

    # El brazo y la base de una bisagra.
    def hinge_boxes(codo)
      face = HINGE_FACES.fetch(codo || 0)
      [[[face + 3, 0.0, -8.0], [40.0, 45.0, 8.0]], [[face, 20.0, -20.0], [face + 3, 60.0, 20.0]]]
    end

    # Las cajas de una corredera, un riel o un pistón, en sus ejes. La vista previa de la herramienta dibuja las mismas.
    def solids(kind, length, type = nil, width = nil)
      if kind == 'piston'
        joint = length * PISTON[:part]
        return [[PISTON[:body], 0.0, joint], [PISTON[:rod], joint, length.to_f]].map { |half, from, to| [[from, -half, -half], [to, half, half]] }
      end
      if kind == 'lock' then r = LOCK[:radius]; return [[[-r, LOCK[:out] - LOCK[:depth], -r], [r, LOCK[:out], r]]] end
      if kind == 'handle'
        r = HANDLE[:knob]; leg = HANDLE[:leg]; out = HANDLE[:out]; bar = HANDLE[:bar]; half = length / 2.0
        return [[[-r, 0.0, -r], [r, HANDLE[:knob_out], r]]] if length.zero?
        return [-half, half].map { |x| [[x - leg, 0.0, -leg], [x + leg, out, leg]] } + [[[-half - HANDLE[:tip], out, -bar], [half + HANDLE[:tip], out + bar * 2, bar]]]
      end
      if kind == 'led'
        return [[LED[:half], 0.0, LED[:body]], [LED[:cover], LED[:body], LED[:height]]].map { |half, from, to| [[0.0, -half, from], [length.to_f, half, to]] }
      end
      shape = kind == 'rail' ? RAIL : type == 'hidden' ? HIDDEN_RUNNER : RUNNER
      shape = { half: (width || RAIL[:half] * 2) / 2.0, height: HardwarePlan::RAIL_TYPES[type][:height] } if kind == 'rail' && type
      [[[0.0, -shape[:half], 0.0], [length.to_f, shape[:half], shape[:height]]]]
    end

    def point(values)
      Geom::Point3d.new(*values.map { |n| n * MM })
    end

    # Cada sólido en su propio grupo para que las caras que se tocan no se fundan.
    def box(entities, min, max)
      solid = entities.add_group.entities
      z = min[2]
      face = solid.add_face(point([min[0], min[1], z]), point([max[0], min[1], z]), point([max[0], max[1], z]), point([min[0], max[1], z]))
      raise ExportError, 'SketchUp no pudo dibujar un herraje.' unless face
      face.reverse! if face.normal.z < 0
      face.pushpull((max[2] - min[2]) * MM)
    end

    # Cazoleta: cilindro desde la cara interior de la puerta (y = 0) hacia adentro de la puerta (-y).
    def cylinder(entities, center, radius, depth)
      solid = entities.add_group.entities
      edges = solid.add_circle(point(center), Geom::Vector3d.new(0, 1, 0), radius * MM, 24)
      face = solid.add_face(edges)
      raise ExportError, 'SketchUp no pudo dibujar un herraje.' unless face
      face.reverse! if face.normal.y > 0
      face.pushpull(depth * MM)
    end

    # Cualquier error aborta: el modelo queda como estaba.
    def operation(model, name)
      raise ExportError, 'SketchUp no pudo iniciar la operación.' unless model.start_operation(name, true)
      committed = false
      begin
        yield
        raise ExportError, 'SketchUp no pudo confirmar la operación.' unless model.commit_operation
        committed = true
      rescue StandardError => error
        reason = error.is_a?(ExportError) ? error.message : 'SketchUp rechazó la geometría.'
        raise ExportError, "#{name}: #{reason} El modelo quedó como estaba."
      ensure
        model.abort_operation unless committed
      end
    end
  end
end
