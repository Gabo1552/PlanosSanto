# frozen_string_literal: true
require 'date'
require 'json'
require_relative 'material_resolver'
require_relative 'ocl_reader'

module PlanosSanto
  # Del modelo pintado al TXT (0.8.16): el pedido se propone solo al abrirlo desde lo pintado y nunca pide
  # tildes de revisión. Cada propuesta deja en el borrador su línea de base (`proposed`): lo que el taller
  # cambió a mano se reconoce porque difiere de esa base y se conserva cuando el modelo, la biblioteca o el
  # perfil cambian; lo que no tocó sigue al modelo. Nunca escribe el SKP; SupplierOrder valida lo físico.
  class OrderProposal
    SIDES=%w[Arriba Abajo Izquierda Derecha].freeze
    DETAIL_CODES=%w[none module_piece].freeze
    # 0.8.44 (SAL-03): opción interna de la maderera (nunca viene de un borrador guardado): el detalle lleva el código
    # módulo·pieza cuando el mueble lo tiene. Sin módulo, o con el código repetido, el detalle queda como antes. Nunca
    # frena: si con el código pasa los 80 caracteres, se acorta el nombre y el código queda entero.
    CODE_IF_ANY='module_piece_if_any'
    MAX_DETAIL=80
    MAX_LINKS=500
    MAX_ROWS=20_000
    TOLERANCE=0.1
    # Fields the model proposes, in groups that are kept or followed as a whole.
    PROPOSED={'detail'=>%w[detail],'orientation'=>%w[axes frontSign flipX flipY],'material'=>%w[materialId],
              'edges'=>%w[principalId secondaryId edgeMap edgeBindings],'grain'=>%w[grainPolicy],'dimensions'=>%w[dimensionRule cutBase cutHeight]}.freeze
    # «Aplicar a otras piezas»: fields copied per group. Nothing is invalidated: there are no ticks left.
    GROUPS={'material'=>%w[materialId],'edges'=>%w[principalId secondaryId edgeMap edgeBindings],'grain'=>%w[grainPolicy],'dimensions'=>%w[dimensionRule cutBase cutHeight]}.freeze
    NOTE_GROUPS=%w[orientation material edges].freeze
    # 0.8.49: motivos de Cutlist.side_paint por los que un 0 no quiere decir «sin canto» (los demás: sin pintar o el
    # mismo material que la placa). Los mismos que Muebles y Piezas muestran como «Revisar» o «Sin leer».
    REVIEW_REASONS=%w[scan shape untyped painted partial board].freeze

    # report: el recorrido de OclReader o un lambda que lo captura recién cuando hace falta.
    def initialize(service,report,catalog,today: Date.today)
      @service=service;@report_source=report;@catalog=catalog;@today=today
      @geometry=service.proposal['geometry']
    end

    # Library item a painted material is bound to (Planos Santo native binding). The id and kind are what
    # the order needs; the ficha's own data may change after painting (completing it is not a new binding).
    def self.bound_item(material,catalog)
      binding=material['native_binding']
      return nil unless material['native_status']=='valid' && binding
      catalog['items'].find { |item| item['id']==binding['catalogId'] && item['kind']==binding['kind'] }
    end

    # 0.8.53: ficha de placa a la que está vinculado un material del recorrido, esté o no en la biblioteca.
    def self.sheet_key(material)
      material && material['category']=='sheet' && material['native_status']=='valid' ? material.dig('native_binding','catalogId') : nil
    end
    # Las caras grandes de una pieza del recorrido: las de los dos planos del lado más chico (MaterialResolver.broad_axis),
    # sin fondos de ranuras ni de agujeros. Una pieza que no es una caja no tiene caras justo ahí: se toman las paralelas.
    def self.big_faces(piece,materials)
      faces=piece ? piece['faces'] : [];points=faces.flat_map { |face| Array(face['vertices_mm']) }
      return [] if points.empty?
      low,high=points.transpose.map(&:min),points.transpose.map(&:max);lengths=piece['axis_lengths_mm'] || high.zip(low).map { |a,b| a-b }
      on=lambda do |axis|
        flat=faces.select { |face| face['normal_local'].is_a?(Array) && face['normal_local'][axis].to_f.abs>0.999 }
        outer=flat.select { |face| [low,high].any? { |side| Array(face['vertices_mm']).all? { |point| (point[axis]-side[axis]).abs<=0.01 } } }
        outer.empty? ? flat : outer
      end
      on.call(MaterialResolver.broad_axis(lengths) { |axis| edges_only?(on.call(axis),materials) })
    end
    def self.edges_only?(faces,materials)
      shown=MaterialResolver.shown_materials(face_ids(faces))
      shown.any? && shown.all? { |id| materials[id] && materials[id]['category']=='edge' }
    end
    def self.face_ids(faces);faces.map { |face| [face['front_material_id'],face['back_material_id']] };end
    # Placas de la pieza (MaterialResolver.boards) como materiales del recorrido. materials: id → material.
    def self.boards(piece,materials)
      return [] unless piece
      MaterialResolver.boards(face_ids(big_faces(piece,materials)),face_ids(piece['faces'])) { |id| sheet_key(materials[id]) }.map { |id| materials[id] }
    end

    # Campos opcionales del borrador (no de las filas): vínculos de cantos, código en el detalle y línea de base.
    def self.check_extras!(draft)
      links=draft.fetch('edgeLinks',[])
      valid=links.is_a?(Array) && links.length<=MAX_LINKS && links.all? { |l| l.is_a?(Hash) && l.keys.sort==%w[catalogId name observedId] && l.values.all? { |v| v.is_a?(String) && v.length<=200 } && !l['observedId'].empty? && !l['catalogId'].empty? }
      raise ExportError,'Tabla de vínculos de cantos inválida: tocá «Actualizar desde el modelo» en Maderera.' unless valid && links.map { |l| l['observedId'] }.uniq.length==links.length
      raise ExportError,'Opción de código en el detalle inválida.' unless DETAIL_CODES.include?(draft.fetch('detailCode','none'))
      proposed=draft.fetch('proposed',{})
      shape=proposed.is_a?(Hash) && proposed.length<=MAX_ROWS && proposed.all? do |id,entry|
        id.is_a?(String) && entry.is_a?(Hash) && entry['values'].is_a?(Hash) && [nil,true,false].include?(entry['mirrored']) && entry.fetch('edgeBlockers',[]).is_a?(Array) && entry.fetch('edgeBlockers',[]).all?(String) &&
          entry.fetch('notes',[]).is_a?(Array) && entry.fetch('notes',[]).all? { |n| n.is_a?(Hash) && NOTE_GROUPS.include?(n['group']) && n['text'].is_a?(String) }
      end
      raise ExportError,'Propuesta de la maderera dañada: tocá «Actualizar desde el modelo» en Maderera.' unless shape
      nil
    end

    def self.baseline(draft,id)
      entry=draft.is_a?(Hash) && draft['proposed'].is_a?(Hash) ? draft['proposed'][id] : nil
      entry.is_a?(Hash) && entry['values'].is_a?(Hash) ? entry : nil
    end
    # True while the row still holds what the model proposed for that group.
    def self.same_group?(row,values,group);PROPOSED.fetch(group).all? { |key| values.key?(key) && row[key]==values[key] };end
    # Physical face [axis, bound] of each side of the 2D view, same rule as OclReader.projected_edges.
    def self.side_faces(view,mirrored)
      axes=view['axes']
      return nil unless axes.is_a?(Array) && axes.size==2 && axes.uniq.size==2 && axes.all? { |v| v.is_a?(Integer) && v.between?(0,2) } && [-1,1].include?(view['frontSign'])
      u,v=axes;parity=[[0,1],[1,2],[2,0]].include?(axes) ? 1 : -1
      flip_x=(view['flipX']==true) ^ (view['frontSign']*parity*(mirrored ? -1 : 1)<0)
      [[v,view['flipY']==true ? 0 : 1],[v,view['flipY']==true ? 1 : 0],[u,flip_x ? 1 : 0],[u,flip_x ? 0 : 1]]
    end
    # Edge map of one view expressed in another: every edge stays on its physical face.
    def self.remap_edges(before,after,map,mirrored)
      from=side_faces(before,mirrored);to=side_faces(after,mirrored)
      return map unless from && to && map.is_a?(Array)
      to.map { |face| index=from.index(face);index ? map[index] : 0 }
    end
    # The edges are still the model's own, even if the view was turned (the map then follows the faces).
    def self.edges_follow?(row,entry)
      values=entry['values']
      return false unless %w[principalId secondaryId edgeBindings edgeMap].all? { |key| values.key?(key) } && %w[principalId secondaryId edgeBindings].all? { |key| row[key]==values[key] }
      return row['edgeMap']==values['edgeMap'] if PROPOSED['orientation'].all? { |key| row[key]==values[key] }
      row['edgeMap']==remap_edges(values,row,values['edgeMap'],entry['mirrored']==true)
    end
    def self.follows?(row,entry,group);group=='edges' ? edges_follow?(row,entry) : same_group?(row,entry['values'],group);end
    # «Más de dos cantos por pieza» (se mantiene): blocks while the edges are still the model's own.
    def self.edge_blockers(draft,row)
      entry=baseline(draft,row['id'])
      entry && edges_follow?(row,entry) ? Array(entry['edgeBlockers']).grep(String) : []
    end
    # Non-blocking notes of the proposal that still apply (their group was not edited by hand).
    def self.notes(draft,row)
      entry=baseline(draft,row['id']);return [] unless entry
      Array(entry['notes']).select { |note| note.is_a?(Hash) && PROPOSED.key?(note['group']) && follows?(row,entry,note['group']) }.map { |note| note['text'] }
    end
    def self.edge_source(draft,row)
      entry=baseline(draft,row['id'])
      entry && edges_follow?(row,entry) ? 'model' : 'manual'
    end
    # 0.8.44 (FUN-08): lados con un canto pintado que no está vinculado a un canto de la biblioteca (van con 0 en el
    # TXT), en la vista actual de la fila: [{'side'=>0..3,'name'=>material pintado}]. Solo mientras los cantos de la fila
    # sigan siendo los del modelo; si se asignaron a mano, ya no se cuentan.
    def self.unlinked_edges(draft,row);marked_sides(draft,row,'unlinkedEdges');end
    # 0.8.49: lados (0..3) que van con 0 en el TXT sin que se sepa que no llevan canto: sin vincular, sin leer o pintados
    # con un material que no es canto. El PDF los marca con «?»; el TXT y las cuentas de Maderera no los miran.
    def self.review_sides(draft,row)
      marked_sides(draft,row,'printReview').map { |entry| entry['side'] }.select { |side| Array(row['edgeMap'])[side]==0 }
    end
    def self.marked_sides(draft,row,key)
      entry=baseline(draft,row['id']);return [] unless entry && edges_follow?(row,entry)
      list=Array(entry[key]).select { |e| e.is_a?(Hash) && e['side'].is_a?(Integer) && e['side'].between?(0,3) }
      return [] if list.empty?
      mask=[nil,nil,nil,nil];list.each { |e| mask[e['side']]=e['name'].to_s }
      same=PROPOSED['orientation'].all? { |key| row[key]==entry['values'][key] }
      mapped=same ? mask : remap_edges(entry['values'],row,mask,entry['mirrored']==true)
      mapped.each_with_index.filter_map { |name,side| {'side'=>side,'name'=>name} if name.is_a?(String) }
    end

    # 0.8.49: lados que van con 0 en el TXT aunque tengan algo pintado o sin leer: [{'side','reason','materialId','name'}].
    #   unlinked: canto sin vincular · missing: su ficha ya no está · untyped: material que no es canto · partial: canto en
    #   una parte del lado o más de uno · unpainted: sin pintar · unread: no se pudo leer.
    # Solo informa (Maderera lo nombra); como arriba, vale mientras los cantos de la fila sigan siendo los del modelo.
    def self.edge_review(draft,row)
      entry=baseline(draft,row['id']);return [] unless entry && edges_follow?(row,entry)
      Array(entry['edgeReview']).select { |e| e.is_a?(Hash) && e['reason'].is_a?(String) }
    end

    # Punto 10: cruza un borrador guardado con la propuesta nueva por id de fila. Las filas que siguen
    # existiendo conservan cada grupo editado a mano; las nuevas quedan propuestas; las que desaparecieron se quitan.
    # painted_board (0.8.53, Maderera): una placa pintada clara manda sobre la guardada; la elegida a mano queda para las
    # piezas sin una. La fila propuesta trae placa solo si está pintada clara.
    def self.merge(stored,fresh,painted_board: false)
      stored=SupplierOrder.normalize(stored)
      plan=JSON.parse(JSON.generate(fresh))
      old_rows=stored['rows'].select { |row| row.is_a?(Hash) && row['id'].is_a?(String) }.to_h { |row| [row['id'],row] }
      fresh_ids=plan['rows'].map { |row| row['id'] }
      stats={'kept'=>0,'added'=>0,'removed'=>(old_rows.keys-fresh_ids).length}
      plan['rows'].map! do |row|
        old=old_rows[row['id']]
        unless old
          stats['added']+=1;next row
        end
        merged=row.merge(old.slice('include','excludeReason'))
        entry=baseline(stored,row['id'])
        # 0.8.26: con veta, la base es el eje de la veta. Una orientación guardada (de antes, o con otra veta)
        # que no lo respete sigue al modelo; los cantos y cortes editados a mano se pasan a la vista nueva.
        grain=plan.dig('proposed',row['id'],'grainAxis');painted=painted_board && !row['materialId'].to_s.empty?
        regrain=grain.is_a?(Integer) && old['axes'].is_a?(Array) && old['axes'].length==2 && old['axes'][0]!=grain && (painted || [row['materialId'],'',nil].include?(old['materialId']))
        follows_orientation=true;edited=false
        PROPOSED.each do |group,fields|
          mine=entry ? !same_group?(old,entry['values'],group) : !blank_group?(old,group)
          mine=false if (group=='orientation' && regrain) || (group=='material' && painted)
          # Edges and explicit cuts are relative to the view: a hand-made orientation keeps them too.
          mine ||= %w[edges dimensions].include?(group) && !follows_orientation
          next unless mine
          fields.each { |key| merged[key]=JSON.parse(JSON.generate(old[key])) if old.key?(key) }
          if regrain && group=='edges' && side_faces(old,false)
            merged['edgeMap']=remap_edges(old,merged,old['edgeMap'],plan.dig('proposed',row['id'],'mirrored')==true)
          elsif regrain && group=='dimensions' && old['dimensionRule']=='explicit_cut' && old['axes'].reverse==merged['axes']
            merged['cutBase'],merged['cutHeight']=old['cutHeight'],old['cutBase']
          end
          follows_orientation=false if group=='orientation'
          edited=true
        end
        stats['regrained']=stats.fetch('regrained',0)+1 if regrain
        stats['kept']+=1 if edited || merged['include']!=row['include']
        merged
      end
      plan['profile']=stored['profile'] if stored['profile'].is_a?(Hash)
      plan['detailCode']=stored['detailCode'] if DETAIL_CODES.include?(stored['detailCode'])
      {'plan'=>plan,'merge'=>stats}
    end
    # Draft saved before 0.8.16 (no baseline): a group the taller never filled in follows the model.
    def self.blank_group?(row,group)
      case group
      when 'orientation' then row['axes'].nil? || row['frontSign'].nil?
      when 'material' then row['materialId'].to_s.empty?
      when 'edges' then row['principalId'].nil? && row['secondaryId'].nil? && Array(row['edgeMap']).all? { |v| v==0 }
      when 'detail' then row['detail'].to_s.strip.empty?
      when 'grain' then row['grainPolicy']!='rotate'
      when 'dimensions' then row['dimensionRule']!='explicit_cut'
      else true
      end
    end

    # Código compuesto M03·P07 desde la guía guardada: módulo del mueble y código de la pieza.
    # Sin módulo no se inventa uno; esa pieza queda sin código.
    # Un mismo código en dos piezas (dos muebles con el mismo módulo) queda vacío: se bloquea, no se usa.
    def self.codes(document,guide)
      found=coded_furniture(document,guide).each_with_object({}) do |entry,out|
        entry['pieces'].each { |id,code| out[id]="#{entry['module']}·#{code}" }
      end
      repeated=found.values.tally.select { |_,count| count>1 }.keys
      found.transform_values { |code| repeated.include?(code) ? '' : code }
    end
    # Muebles de la guía con módulo: {'module','name','pieces'=>{id=>código}}. El nombre es el de la ventana, como en Piezas.
    def self.coded_furniture(document,guide)
      roots=document.fetch('furniture',[]).to_h { |node| [node['id'],node] };names=guide['names'].is_a?(Hash) ? guide['names'] : {}
      Array(guide['furniture']).filter_map do |furniture|
        root=roots[furniture['id']];next unless root
        module_code=furniture.dig('naming','moduleCode').to_s.upcase
        module_code=root['name'].to_s[/(?:\A|[^\p{L}\p{N}])(M\d{1,3})(?![\p{L}\p{N}])/i,1].to_s.upcase unless module_code.match?(/\AM\d{1,3}\z/)
        next if module_code.empty?
        {'module'=>module_code,'name'=>(names[furniture['id']] || root['name']).to_s.strip,'pieces'=>furniture['pieces'].to_h { |piece| [piece['id'],piece['code']] }}
      end
    end
    # 0.8.58: módulos que están en más de un mueble y dejan sin código a piezas del TXT (`ids`): [{'module','furniture'=>
    # nombres}]. Solo informa: Maderera lo avisa antes de exportar. Un pedido que no imprime códigos no tiene qué avisar.
    def self.repeated_modules(document,guide,draft,ids)
      return [] unless %w[module_piece module_piece_if_any].include?(draft['detailCode'])
      codes=codes(document,guide);lost=ids.select { |id| codes[id]=='' }.to_h { |id| [id,true] }
      coded_furniture(document,guide).group_by { |entry| entry['module'] }.sort.filter_map do |code,list|
        {'module'=>code,'furniture'=>list.map { |entry| entry['name'] }} if list.length>1 && list.any? { |entry| entry['pieces'].any? { |id,_| lost[id] } }
      end
    end
    def self.detail_text(draft,row,codes)
      mode=draft['detailCode']
      code=%w[module_piece module_piece_if_any].include?(mode) && codes && codes[row['id']]
      return row['detail'] unless code && !code.empty?
      return "#{code} #{row['detail']}" unless mode==CODE_IF_ANY
      name=row['detail'].to_s.strip
      name.empty? ? code : "#{code} #{name[0,MAX_DETAIL-code.length-1].rstrip}"
    end
    def self.detail_reasons(draft,row,codes)
      mode=draft.fetch('detailCode','none')
      raise ExportError,'Opción de código en el detalle inválida.' unless DETAIL_CODES.include?(mode) || mode==CODE_IF_ANY
      return [] unless mode=='module_piece'
      code=codes && codes[row['id']]
      return ['Falta el código módulo·pieza: guardá la guía con el módulo (por ejemplo M01) y los códigos de pieza, o desactivá el código en el detalle.'] unless code
      return ['El código módulo·pieza se repite en otro mueble: corregí el módulo en la guía para que cada mueble tenga el suyo.'] if code.empty?
      return [] if detail_text(draft,row,codes).length<=MAX_DETAIL
      ["El detalle con código (#{code}) supera #{MAX_DETAIL} caracteres: acortalo a #{MAX_DETAIL-code.length-1} caracteres."]
    end

    # Metros de canto por SKU y rol de un lote, con la regla del presupuesto: arriba/abajo suman la base y
    # izquierda/derecha la altura. El bloque recibe la fila y devuelve [base, altura] en mm.
    def self.edge_totals(rows,catalog)
      totals={}
      rows.each do |row|
        base,height=yield(row)
        row['edgeMap'].each_with_index do |role,index|
          next unless [1,2].include?(role)
          id=row[role==1 ? 'principalId' : 'secondaryId']
          entry=totals[[id,role]] ||= {'catalogId'=>id,'sku'=>catalog['items'].find { |item| item['id']==id }&.fetch('sku',nil),'role'=>role==1 ? 'principal' : 'secondary','metres'=>0.0,'sides'=>0,'pieces'=>[]}
          entry['metres']+=(index<2 ? base : height)/1000.0;entry['sides']+=1;entry['pieces'] |= [row['id']]
        end
      end
      totals.values.map { |entry| entry.merge('metres'=>entry['metres'].round(3),'pieces'=>entry['pieces'].length) }
    end

    # Propuesta desde el modelo para todas las filas (o las elegidas). Escribe la línea de base de cada fila.
    def propose(draft,ids: nil)
      plan=SupplierOrder.normalize(copy(draft));links=links(plan);results={};staged={}
      plan['proposed']=plan['proposed'].is_a?(Hash) ? plan['proposed'] : {}
      plan['rows'].each do |row|
        next unless ids.nil? || ids.include?(row['id'])
        stage=stage(row,links)
        if stage
          staged[row['id']]=stage
        else
          plan['proposed'][row['id']]={'values'=>values(row),'mirrored'=>@geometry.fetch(row['id'])['mirrored']==true,'edgeBlockers'=>[],'notes'=>[]}
          results[row['id']]={'status'=>'abstained','notes'=>['Pieza no rectangular: no se propone; excluila o corregila en el modelo.']}
        end
      end
      ranking=Hash.new(0)
      staged.each_value { |stage| stage['sides'].each_with_index { |id,index| ranking[id]+=stage['lengths'][index<2 ? 0 : 1] if id.is_a?(String) } unless stage['blocked'] }
      plan['rows'].each do |row|
        stage=staged[row['id']];next unless stage
        row.merge!(patch(row,stage,ranking))
        plan['proposed'][row['id']]={'values'=>values(row),'mirrored'=>@geometry.fetch(row['id'])['mirrored']==true,'edgeBlockers'=>stage['blockers'],'notes'=>stage['notes']}
        # 0.8.26: base que exige la veta; OrderProposal.merge no conserva una orientación vieja que la contradiga.
        plan['proposed'][row['id']]['grainAxis']=stage['grainAxis'] if stage['grainAxis']
        plan['proposed'][row['id']]['unlinkedEdges']=stage['unlinked'] unless stage['unlinked'].empty?
        plan['proposed'][row['id']]['printReview']=stage['printReview'] unless stage['printReview'].empty?
        plan['proposed'][row['id']]['boards']=stage['boards'] if stage['boards'].length>1
        review=stage['blocked'] ? [] : stage['review']+unread_review(row['id'],stage)
        plan['proposed'][row['id']]['edgeReview']=review unless review.empty?
        results[row['id']]={'status'=>'proposed','notes'=>stage['notes'].map { |note| note['text'] }}
      end
      rows=plan['rows'].filter_map do |row|
        result=results[row['id']];next unless result
        {'id'=>row['id'],'detail'=>row['detail'],'status'=>result['status'],'notes'=>result['notes']}
      end
      summary={'proposed'=>rows.count { |r| r['status']=='proposed' },'abstained'=>rows.count { |r| r['status']=='abstained' },'withNotes'=>rows.count { |r| !r['notes'].empty? }}
      {'plan'=>plan,'proposal'=>{'rows'=>rows,'edgeMaterials'=>edge_materials(plan,links),'summary'=>summary}}
    end

    # Copia grupos de datos a filas equivalentes o elegidas. Ya no hay verificaciones que invalidar.
    def apply(draft,source_id,target_ids,groups)
      plan=SupplierOrder.normalize(copy(draft));source=plan['rows'].find { |row| row['id']==source_id }
      raise ExportError,'La pieza de origen no está en el pedido.' unless source
      counts={'applied'=>0,'edgesSkipped'=>0,'cutsSwapped'=>0,'dimensionsSkipped'=>0}
      plan['rows'].each do |row|
        next if row['id']==source_id || !target_ids.include?(row['id'])
        patch={}
        patch['materialId']=source['materialId'] if groups['material']
        if groups['edges']
          if same_view?(source,row)
            patch.merge!(source.slice('principalId','secondaryId'),'edgeMap'=>source['edgeMap'].dup,
              'edgeBindings'=>(row['edgeBindings'].reject { |b| source['edgeBindings'].any? { |s| s['observedId']==b['observedId'] } }+source['edgeBindings']).map(&:dup))
          else
            counts['edgesSkipped']+=1
          end
        end
        patch.merge!(source.slice('grainPolicy')) if groups['grain']
        if groups['dimensions']
          cut=cut_for(source,row,counts)
          cut ? patch.merge!(cut) : counts['dimensionsSkipped']+=1
        end
        changed=patch.reject { |key,value| row[key]==value }
        next if changed.empty?
        row.merge!(changed)
        counts['applied']+=1
      end
      counts.merge('plan'=>plan)
    end

    private

    def report;@report ||= @report_source.respond_to?(:call) ? @report_source.call : @report_source;end
    def copy(draft);JSON.parse(JSON.generate(draft));end
    def values(row);PROPOSED.values.flatten.to_h { |key| [key,JSON.parse(JSON.generate(row[key]))] };end
    def sheet(id);id.is_a?(String) && !id.empty? ? @catalog['items'].find { |item| item['id']==id && item['kind']=='sheet' } : nil;end
    def edge(id);id.is_a?(String) && !id.empty? ? @catalog['items'].find { |item| item['id']==id && item['kind']=='edge' } : nil;end
    def pieces;@pieces ||= OclReader.by_path(report);end
    def piece(id);pieces[id];end
    def known;@known ||= report['materials'].to_h { |material| [material['id'],material] };end
    def used_materials(id)
      piece=piece(id);return [] unless piece
      ids=piece['faces'].flat_map { |face| [face['front_material_id'],face['back_material_id']] }.compact.uniq
      report['materials'].select { |material| ids.include?(material['id']) }
    end
    def links(plan);Array(plan['edgeLinks']).to_h { |link| [link['observedId'],link['catalogId']] };end
    # Canto de biblioteca de un material observado: el vínculo nativo manda; si no hay, la tabla del borrador.
    def edge_for(material,links)
      native=material['native_status']=='valid' && material['native_binding']
      return [self.class.bound_item(material,@catalog)&.then { |item| item['kind']=='edge' ? item : nil },true] if native
      [edge(links[material['id']]),false]
    end
    def note(group,text);{'group'=>group,'text'=>text};end

    def stage(row,links)
      g=@geometry.fetch(row['id']);return nil unless g['rectangular']
      notes=[];blockers=[];lengths=g['lengths'];observed=piece(row['id'])
      sheets=self.class.boards(observed,known);names=sheets.map { |m| (self.class.bound_item(m,@catalog) || m)['name'].to_s }
      board=sheets.size==1 ? self.class.bound_item(sheets.first,@catalog) : nil
      notes << note('material',"La pieza muestra placas distintas: #{names.join(' / ')}. Pintala con una sola.") if sheets.size>1
      notes << note('material','La placa pintada ya no está en la biblioteca: elegí la placa.') if sheets.size==1 && !board
      board ||= sheet(row['materialId'])
      notes << note('material','Sin placa pintada: pintá la pieza con una placa de la biblioteca o elegila acá.') if board.nil? && sheets.empty?
      thickness=thickness_axis(lengths,board,observed)
      u,v=([0,1,2]-[thickness]).sort_by { |i| [-lengths[i],i] }
      # 0.8.26: con veta, la base (u) es el eje de la veta de la pieza (Grain: automático o elegido en Piezas),
      # así el largo del TXT y de la optimización va en el sentido de la veta de la placa.
      grain=grain_axis(g,board,thickness)
      u,v=grain,([0,1,2]-[thickness,grain]).first if grain
      if board && board['grain']==true
        notes << note('orientation',"Veta: #{g['grainReview']}") if grain && g['grainReview']
        notes << note('orientation','La veta de la pieza cae en el eje del espesor de la placa: revisá ejes y espesor; se tomó el lado más largo.') if g['grainAxis'].is_a?(Integer) && !grain
        notes << note('orientation','Largo igual al ancho: revisá qué lado es la base en la vista 2D.') if !g['grainAxis'].is_a?(Integer) && (lengths[u]-lengths[v]).abs<=TOLERANCE
      end
      notes << note('orientation','Instancia espejada en el modelo: revisá la cara vista en la vista 2D.') if g['mirrored']
      orientation={'axes'=>[u,v],'frontSign'=>[[0,1],[1,2],[2,0]].include?([u,v]) ? 1 : -1,'flipX'=>false,'flipY'=>false}
      observation=OclReader.projected_edges(report,row.merge(orientation),g,pieces:pieces)
      labels=observation['materials'].to_h { |m| [m['id'],m['name']] };bindings=[];unlinked=[];review=[];unread=[]
      sides=observation['sides'].each_with_index.map do |side,index|
        next 0 if side['status']=='observed_no_edge'
        if side['status']!='observed_edge' || side['materialIds'].size!=1
          notes << note('edges',"#{SIDES[index]}: no se pudo leer el canto del modelo; quedó sin canto. Revisalo o asignalo a mano.")
          unread << [index,side];next 0
        end
        id=side['materialIds'].first;material=report['materials'].find { |m| m['id']==id }
        item,native=edge_for(material,links)
        unless item
          notes << note('edges',native ? "#{SIDES[index]}: el canto pintado «#{labels[id]}» ya no está en la biblioteca; quedó sin canto." : "#{SIDES[index]}: vinculá «#{labels[id]}» con un canto en «Cantos pintados sin vínculo»; mientras tanto quedó sin canto.")
          unlinked << {'side'=>index,'name'=>labels[id].to_s}
          review << {'side'=>index,'reason'=>native ? 'missing' : 'unlinked','materialId'=>id,'name'=>labels[id].to_s}
          next 0
        end
        bindings << {'observedId'=>id,'catalogId'=>item['id']};item['id']
      end
      print_review=print_review_sides(row,observation,sides,unlinked)
      skus=sides.grep(String).uniq
      blocked=skus.length>2
      blockers << "La pieza tiene #{skus.length} cantos distintos pintados (#{skus.map { |id| edge(id)['sku'].to_s.strip.empty? ? edge(id)['name'] : edge(id)['sku'] }.join(', ')}): el TXT de la maderera admite como máximo 2 por pieza (principal y secundario). Repintá la pieza con 2 cantos como máximo." if blocked
      {'orientation'=>orientation,'board'=>board,'boards'=>names,'sides'=>blocked ? [0,0,0,0] : sides,'bindings'=>bindings.uniq,'blocked'=>blocked,
       'lengths'=>[lengths[u],lengths[v]],'notes'=>notes,'blockers'=>blockers,'grainAxis'=>grain,'unlinked'=>blocked ? [] : unlinked,'printReview'=>blocked ? [] : print_review,'review'=>review,'unread'=>unread}
    end
    # Los lados en 0 que no se sabe si llevan canto, con la misma lectura que Muebles y Piezas (Cutlist.side_paint).
    def print_review_sides(row,observation,sides,unlinked)
      require_relative 'cutlist' unless defined?(Cutlist)
      piece=piece(row['id']);big=self.class.big_faces(piece,known);context={'materials'=>known}
      sides.each_index.filter_map do |index|
        next unless sides[index]==0
        found=unlinked.find { |entry| entry['side']==index }
        next found if found
        paint=Cutlist.side_paint(observation['sides'][index],piece,big,context)
        {'side'=>index,'name'=>Array(paint['paintedNames']).join(' / ')} if REVIEW_REASONS.include?(paint['reason'])
      end
    end
    # Qué tienen pintado los lados sin leer, con la misma lectura que Muebles y Piezas (Cutlist.side_paint).
    def unread_review(id,stage)
      return [] if stage['unread'].empty?
      require_relative 'cutlist'
      observed=piece(id);big=self.class.big_faces(observed,known)
      stage['unread'].flat_map do |index,side|
        paint=Cutlist.side_paint(side,observed,big,{'materials'=>known})
        used=side['faceMaterials'].flat_map { |face| [face['front_material_id'],face['back_material_id']] }.compact.uniq
        reason={'untyped'=>'untyped','partial'=>'partial','painted'=>'partial','unpainted'=>'unpainted'}.fetch(paint['reason'],'unread')
        painted=used.filter_map { |used_id| {'materialId'=>used_id,'name'=>known[used_id]['name'].to_s} if known[used_id] && Array(paint['paintedNames']).include?(known[used_id]['name'].to_s) }
        painted=[{'materialId'=>nil,'name'=>''}] if painted.empty?
        painted.map { |material| {'side'=>index,'reason'=>reason}.merge(material) }
      end
    end
    # Eje de la veta si la placa tiene veta y el eje es uno de los dos lados de la placa; si no, nil.
    def grain_axis(g,board,thickness)
      axis=g['grainAxis']
      board && board['grain']==true && axis.is_a?(Integer) && axis!=thickness && axis.between?(0,2) ? axis : nil
    end
    # Eje del espesor: el lado más chico. 0.8.53: un listón más angosto que su placa (700 × 18 × 10 en una de 18) tiene el
    # espesor en el lado que sí está en la ficha; si las caras de ese lado llevan canto, el canto dice que no es el espesor.
    def thickness_axis(lengths,board,observed)
      list=board ? SupplierOrder.thicknesses(board) : []
      by_size=(0..2).sort_by { |i| [lengths[i],i] }
      by_size.find { |i| CatalogStore.in_list?(list,lengths[i]) && !edge_on?(observed,i) } || by_size.first
    end
    def edge_on?(observed,axis)
      observed && observed['faces'].any? do |face|
        face['normal_local'].is_a?(Array) && face['normal_local'][axis].to_f.abs>0.999 && face.values_at('front_material_id','back_material_id').any? { |id| known[id] && known[id]['category']=='edge' }
      end
    end
    def patch(row,stage,ranking)
      roles=stage['sides'].grep(String).uniq.sort_by { |id| [-ranking[id],id] }
      edge_map=stage['sides'].map { |id| id.is_a?(String) ? roles.index(id)+1 : 0 }
      kept=row['edgeBindings'].reject { |b| stage['bindings'].any? { |s| s['observedId']==b['observedId'] } }
      board=stage['board']
      stage['orientation'].merge('materialId'=>board ? board['id'] : row['materialId'],'principalId'=>roles[0],'secondaryId'=>roles[1],'edgeMap'=>edge_map,
        'edgeBindings'=>kept+stage['bindings'],'grainPolicy'=>'locked','dimensionRule'=>'finished_accepted','cutBase'=>nil,'cutHeight'=>nil)
    end
    def edge_materials(plan,links)
      found={}
      plan['rows'].each do |row|
        next unless row['include']
        used_materials(row['id']).each do |material|
          next unless material['category']=='edge'
          entry=found[material['id']] ||= begin
            item,native=edge_for(material,links)
            {'observedId'=>material['id'],'name'=>material['name'],'native'=>native ? true : false,'catalogId'=>item && item['id'],'pieces'=>0}
          end
          entry['pieces']+=1
        end
      end
      found.values
    end

    def same_view?(a,b);a['axes'] && a['axes']==b['axes'] && %w[frontSign flipX flipY].all? { |key| a[key]==b[key] };end
    def equivalent?(a,b)
      ga=@geometry[a['id']];gb=@geometry[b['id']]
      return false unless ga && gb && ga['mirrored']==gb['mirrored'] && ga['rectangular']==gb['rectangular']
      ga['lengths'].sort.zip(gb['lengths'].sort).all? { |x,y| (x-y).abs<=TOLERANCE }
    end
    # Medidas a copiar al destino, o nil si un corte explícito no corresponde a esa pieza.
    def cut_for(source,row,counts)
      return {'dimensionRule'=>source['dimensionRule'],'cutBase'=>nil,'cutHeight'=>nil} unless source['dimensionRule']=='explicit_cut'
      return nil unless equivalent?(source,row) && source['axes'] && row['axes']
      base=@geometry[source['id']]['lengths'][source['axes'][0]];target=@geometry[row['id']]['lengths']
      cut=[source['cutBase'],source['cutHeight']]
      if (base-target[row['axes'][0]]).abs>TOLERANCE && (base-target[row['axes'][1]]).abs<=TOLERANCE
        cut.reverse!;counts['cutsSwapped']+=1
      end
      {'dimensionRule'=>'explicit_cut','cutBase'=>cut[0],'cutHeight'=>cut[1]}
    end
  end
end
