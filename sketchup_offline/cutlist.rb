# frozen_string_literal: true
require 'json'
require 'tempfile'
require_relative 'catalog_store'
require_relative 'supplier_order'
require_relative 'ocl_reader'
require_relative 'order_proposal'
require_relative 'guide_store'
require_relative 'workshop'
require_relative 'piece_grain'

module PlanosSanto
  # Vista «Piezas»: lista de corte de los muebles generados, agrupada por material y espesor real de la pieza
  # (0.8.20: una ficha de placa vale para todos sus espesores; «Melamina 18» y «Melamina 15» son dos secciones
  # del mismo material). Cada pieza lleva `thicknessMm` (eje menor) y `thicknessInList` para el despiece.
  # Solo lectura: no escribe el SKP, la guía ni el borrador del pedido. Reutiliza lo que ya calcula
  # el pedido (SupplierOrder#proposal para la geometría, OrderProposal#stage para ejes, placa y
  # cantos por lado, OclReader para lo pintado en cada cara) en vez de volver a interpretarlo.
  module Cutlist
    SIDES=%w[arr aba izq der].freeze
    TOLERANCE=0.1
    # Tira de canto por lado: arriba y abajo corren a lo largo de la pieza; izquierda y derecha, a lo ancho.
    # 0.8.44 (SAL-13): el vocabulario de la tabla de Muebles y del TXT (Arr·Aba·Izq·Der); antes «Longitud/Ancho del borde 1/2».
    STRIP_LABELS={'arr'=>'Largo superior','aba'=>'Largo inferior','izq'=>'Ancho izquierdo','der'=>'Ancho derecho'}.freeze
    CSV_MAX_BYTES=5*1024*1024

    # Punto de entrada del controlador: arma el pedido como Workshop#order, sin validarlo.
    # window: la guía de la ventana ya validada (GuideStore#window_guide), con lo editado sin guardar; sin ella, la
    # última guía guardada (0.8.42: las dos dan nombres y códigos por la misma cuenta).
    def self.for_model(model,session,directory:,window: nil)
      raise ExportError,'Primero generá las guías en Muebles.' unless session&.document
      session.check_current!
      workshop=Workshop.new(model,session,directory:directory)
      catalog=CatalogStore.new(directory:directory).read
      report=begin
        OclReader.capture(model,roots:session.document.fetch('furniture',[]).map { |root| root['id'] })
      rescue P1Diagnostics::LimitError,ArgumentError => error
        raise ExportError,error.message
      end
      service=SupplierOrder.new(session.document,session.fingerprint,catalog,
        material_proposal:lambda { |id| workshop.native_proposal(report,id,catalog) },maderera:workshop.active_maderera)
      guide=window || begin
        GuideStore.new(model).read
      rescue ExportError
        {}
      end
      # 0.8.26: por qué una fila no puede girar su veta (bloqueada, compartida sin poder aislarse, textura
      # proyectada…). Solo lectura: un recorrido de nombres sin geometría y ninguna operación. La biblioteca
      # ya leída arriba sirve para todas las filas: no se vuelve a leer por fila.
      grain=PieceGrain.new(model,catalog:CatalogStore.new(directory:directory))
      snapshot=nil
      check=lambda do |ids|
        snapshot ||= NameManager.new(model).inventory(geometry:false)
        grain.blocker(ids,snapshot:snapshot,catalog:catalog)
      end
      # 0.8.50: «Está bien» solo guarda la elección: puede servir aunque la pieza no se pueda girar.
      confirm=lambda do |ids|
        snapshot ||= NameManager.new(model).inventory(geometry:false)
        grain.blocker(ids,snapshot:snapshot,catalog:catalog,mode:'keep')
      end
      build(session.document,service,report,catalog,guide:guide,stored:stored_draft(model),grain_check:check,confirm_check:confirm).merge('namesFrom'=>window ? 'window' : 'saved')
    end

    # Exportar CSV: la UI arma el texto (lo que se ve en la pestaña) y Ruby solo lo valida y lo escribe
    # completo o nada, con BOM UTF-8 para que Excel respete las tildes.
    def self.write_csv(text,target)
      raise ExportError,'CSV de piezas inválido.' unless text.is_a?(String) && text.bytesize.between?(1,CSV_MAX_BYTES)
      body=text.dup.force_encoding(Encoding::UTF_8)
      raise ExportError,'CSV de piezas inválido.' unless body.valid_encoding? && !body.include?("\0")
      target=target.to_s
      target+='.csv' unless target.downcase.end_with?('.csv')
      bytes="﻿"+body.delete_prefix("﻿")
      LocalFiles.write_atomic(bytes,target,'.csv')
      {'path'=>target,'bytes'=>bytes.bytesize}
    end

    # Nombre sugerido del archivo: «Piezas-<modelo>.csv» sin caracteres que Windows no acepta.
    def self.csv_file_name(name,prefix='Piezas')
      clean=name.to_s.gsub(/[\\\/:*?"<>|\x00-\x1f]/,' ').strip.squeeze(' ')[0,80].to_s.strip
      clean.empty? ? "#{prefix}.csv" : "#{prefix}-#{clean}.csv"
    end

    # Borrador del pedido guardado en el modelo, si se puede leer. Sirve para respetar la placa elegida
    # a mano, los vínculos de cantos y la veta; si está dañado o viejo se ignora (no bloquea la vista).
    def self.stored_draft(model)
      raw=model.respond_to?(:get_attribute) ? model.get_attribute(Workshop::DICT,Workshop::KEY) : nil
      return nil unless raw.is_a?(String) && raw.bytesize<=8*1024*1024
      parsed=JSON.parse(raw)
      parsed.is_a?(Hash) ? parsed : nil
    rescue JSON::ParserError
      nil
    end

    # document: el documento generado (muebles y piezas); service: SupplierOrder; report: OclReader.
    def self.build(document,service,report,catalog,guide: {},stored: nil,grain_check: nil,confirm_check: nil)
      proposal=service.proposal;geometry=proposal['geometry']
      fresh=stored.is_a?(Hash) && stored['fingerprint']==proposal['fingerprint'] && stored['catalogRevision']==proposal['catalogRevision'] && stored['rows'].is_a?(Array)
      saved=fresh ? stored['rows'].select { |row| row.is_a?(Hash) && row['id'].is_a?(String) }.to_h { |row| [row['id'],row] } : {}
      links=fresh ? Array(stored['edgeLinks']).select { |link| link.is_a?(Hash) }.to_h { |link| [link['observedId'],link['catalogId']] } : {}
      planner=OrderProposal.new(service,report,catalog)
      codes=begin
        OrderProposal.codes(document,guide)
      rescue StandardError
        {}
      end
      guide_pieces={}
      Array(guide['furniture']).each { |furniture| Array(furniture['pieces']).each { |piece| guide_pieces[piece['id']]=piece if piece.is_a?(Hash) } }
      # Nombre de mueble editado en la ventana (guía sin guardar); sin él, el del grupo en SketchUp.
      names=guide['names'].is_a?(Hash) ? guide['names'] : {}
      furniture_name=lambda { |root| names[root['id']].is_a?(String) ? names[root['id']] : root['name'] }
      roots={};nodes={}
      document.fetch('furniture',[]).each do |root|
        Exporter.each_node([root]) { |node| next unless node['mesh'];roots[node['id']]=root;nodes[node['id']]=node }
      end
      context={'materials'=>report['materials'].to_h { |material| [material['id'],material] },
               'pieces'=>report['pieces'].to_h { |piece| [piece['path'].join('/'),piece] },
               'items'=>catalog['items'].to_h { |item| [item['id'],item] },'catalog'=>catalog,'report'=>report,'links'=>links}
      entries=proposal['rows'].map do |row|
        id=row['id'];kept=saved[id] || {}
        work=row.merge(kept['materialId'].is_a?(String) && !kept['materialId'].empty? ? {'materialId'=>kept['materialId']} : {})
        guide_piece=guide_pieces[id];code=codes[id].to_s
        code=guide_piece['code'].to_s if code.empty? && guide_piece
        name=guide_piece && !guide_piece['name'].to_s.strip.empty? ? guide_piece['name'] : nodes[id]['name']
        piece(work,kept,geometry.fetch(id),planner,context).merge('code'=>code,'name'=>name,'furnitureId'=>roots[id]['id'],'furnitureName'=>furniture_name.call(roots[id]))
      end
      pieces=group(entries)
      pieces.each do |piece|
        piece['grainBlock']=grain_block(piece,grain_check)
        # Una veta dudosa: ¿se puede dejar fija como está?
        piece['grainConfirm']=grain_block(piece,confirm_check).nil? if piece['grainReview'] && confirm_check
      end
      order=document.fetch('furniture',[]).each_with_index.to_h { |root,index| [root['id'],index] }
      pieces.sort_by! { |piece| [order[piece['furnitureId']] || 0,piece['code'].empty? ? 1 : 0,natural(piece['code']),piece['name'].to_s,piece['id']] }
      {'schema'=>1,'complete'=>report['complete']==true,'readOnly'=>true,'modelName'=>(document['name'] || document['modelName']).to_s,'unit'=>'mm',
       'furniture'=>document.fetch('furniture',[]).map { |root| {'id'=>root['id'],'name'=>furniture_name.call(root)} },
       'sections'=>sections(pieces,context),'edgeSections'=>edge_sections(pieces,context),'pieces'=>pieces}
    end

    # Una pieza física: medidas por ejes del pedido, placa de las caras grandes y canto de cada lado.
    def self.piece(row,kept,g,planner,context)
      id=row['id'];lengths=g['lengths']
      stage=g['rectangular'] ? planner.send(:stage,row,context['links']) : nil
      u,v=stage ? stage['orientation']['axes'] : (0..2).sort_by { |i| [-lengths[i],i] }.first(2)
      w=([0,1,2]-[u,v]).first
      observed=context['pieces'][id]
      big=OrderProposal.big_faces(observed,context['materials'])
      # Dos materiales de la misma ficha son la misma placa (0.8.53).
      big_ids=MaterialResolver.shown_materials(OrderProposal.face_ids(big)).uniq { |id| paint_key(id,context) }
      board=stage ? stage['board'] : unrectangular_board(observed,context)
      material=material_for(board,big_ids,context)
      thickness=lengths[w].round(2)
      # Una pieza no rectangular no tiene ejes del pedido: los lados se miran igual, solo para decir qué está pintado.
      orientation=stage ? stage['orientation'] : {'axes'=>[u,v],'frontSign'=>[[0,1],[1,2],[2,0]].include?([u,v]) ? 1 : -1,'flipX'=>false,'flipY'=>false}
      observation=OclReader.projected_edges(context['report'],row.merge(orientation),g,pieces:context['pieces'])
      edges=SIDES.each_with_index.map do |side,index|
        edge=edge_side(side,stage && stage['sides'][index],stage && observation['sides'][index],context).merge('lengthMm'=>lengths[index<2 ? u : v].round(2))
        key=edge_key(edge)
        if %w[unknown none].include?(edge['status'])
          paint=side_paint(observation['sides'][index],observed,big,context)
          # Un lado «sin canto» solo lleva motivo si está pintado con otra placa (0.8.49): sigue sin canto en el pedido.
          edge=edge.merge(paint) if edge['status']=='unknown' || paint['reason']=='board'
        end
        key ? edge.merge('edgeKey'=>key) : edge
      end
      along=grain(board,g,u,v);grained=along && along!='none'
      # 0.8.62: qué lado local (eje y tope) es cada canto, por pieza física: las iguales pueden estar espejadas.
      {'id'=>id,'edgeSides'=>{id=>observation['sides'].map { |side| [side['axis'],side['bound']] }},'strips'=>strips(edges,thickness,g['rectangular']==true,context),'ids'=>[id],'definitionId'=>observed && observed['definition_id'],'quantity'=>1,
       'lengthMm'=>lengths[u].round(2),'widthMm'=>lengths[v].round(2),'thicknessMm'=>thickness,
       'rectangular'=>g['rectangular']==true,'mirrored'=>g['mirrored']==true,'material'=>material,'thicknessInList'=>thickness_in_list(board,thickness),
       'sectionKey'=>"#{section_source_key(material)}|#{format('%.1f',SupplierOrder.thickness_tenths(thickness)/10.0)}",'edges'=>edges,
       # 0.8.26: veta de la pieza (eje local, automática o manual, sentido en el mueble y aviso si es ambigua).
       'grain'=>along,'grainAxis'=>grained ? g['grainAxis'] : nil,'grainSource'=>grained ? g['grainSource'] : nil,
       'grainDirection'=>grained ? g['grainDirection'] : nil,'grainReview'=>grained ? g['grainReview'] : nil,'notes'=>stage ? (stage['notes'].map { |note| note['text'] }+stage['blockers']).uniq : ['Geometría no rectangular: medidas aproximadas por la caja de la pieza; cantos sin leer.']}
    end

    # ¿El espesor real de la pieza está entre los de la ficha? nil sin ficha de placa o sin lista. Fuera de la lista
    # no bloquea: la pieza se lista con su espesor y la sección lo marca, con un clic para agregarlo a la ficha.
    def self.thickness_in_list(board,thickness)
      list=board && board['kind']=='sheet' ? CatalogStore.thicknesses_of(board) : []
      list.empty? ? nil : CatalogStore.in_list?(list,thickness)
    end

    # Con qué se comparan dos pinturas: la ficha de placa, si el material tiene una; si no, el material.
    def self.paint_key(id,context);OrderProposal.sheet_key(context['materials'][id]) || id;end

    # Sin ejes del pedido (pieza no rectangular): la misma regla de placa, con una ficha vigente.
    def self.unrectangular_board(observed,context)
      sheets=OrderProposal.boards(observed,context['materials'])
      sheets.size==1 ? OrderProposal.bound_item(sheets.first,context['catalog']) : nil
    end

    def self.material_for(board,ids,context)
      if board
        format=board['lengthMm'].is_a?(Numeric) && board['widthMm'].is_a?(Numeric) ? [board['lengthMm'],board['widthMm']] : nil
        return {'source'=>'catalog','catalogId'=>board['id'],'name'=>board['name'],'sku'=>board['sku'],'thicknessesMm'=>CatalogStore.thicknesses_of(board),
                'format'=>format,'grain'=>[true,false].include?(board['grain']) ? board['grain'] : nil}
      end
      found=ids.filter_map { |id| context['materials'][id] }
      return nil if found.empty?
      if found.size==1 && found[0]['category']=='hardware'
        item=OrderProposal.bound_item(found[0],context['catalog'])
        return {'source'=>'catalog','catalogId'=>item['id'],'name'=>item['name'],'sku'=>item['sku'],'category'=>'hardware'} if item
      end
      return {'source'=>'model','observedId'=>found[0]['id'],'name'=>found[0]['name'],'category'=>found[0]['category'],'linked'=>!found[0]['native_binding'].nil?} if found.size==1
      {'source'=>'mixed','observedIds'=>found.map { |material| material['id'] }.sort,'name'=>found.map { |material| material['name'] }.join(' / ')}
    end

    def self.section_source_key(material)
      return 'none' unless material
      case material['source']
      when 'catalog' then "catalog:#{material['catalogId']}"
      when 'model' then "model:#{material['observedId']}"
      else "mixed:#{material['observedIds'].join(',')}"
      end
    end

    # value: lo que resolvió OrderProposal#stage (id de canto de biblioteca, 0 sin canto o nil sin resolver).
    def self.edge_side(side,value,observed,context)
      if value.is_a?(String) && (item=context['items'][value])
        return {'side'=>side,'status'=>'catalog','catalogId'=>item['id'],'sku'=>item['sku'],'name'=>item['name']}
      end
      # The order proposal leaves unreadable or unlinked sides at 0 (no edge) with a note: the cutlist
      # still shows what the model says (painted edge without a sheet, or not readable).
      return {'side'=>side,'status'=>'none'} if value==0 && (!observed || observed['status']=='observed_no_edge')
      return {'side'=>side,'status'=>'unknown'} if observed && observed['status']=='unresolved'
      ids=observed ? Array(observed['materialIds']) : []
      edges=ids.filter_map { |id| context['materials'][id] }
      return {'side'=>side,'status'=>'unknown'} if edges.empty?
      {'side'=>side,'status'=>'observed','observedIds'=>edges.map { |material| material['id'] },'name'=>edges.map { |material| material['name'] }.join(' / ')}
    end

    # 0.8.48: por qué un lado quedó «sin leer» y qué tiene pintado, para que Muebles lo muestre. Solo informa: no cambia
    # el estado del lado, las tiras ni el pedido.
    #   scan: la pieza no entró en el recorrido · shape: no hay una cara plana en ese lado · unpainted: sin pintar
    #   same: el mismo material que las caras grandes · untyped: pintado con un material que no es de tipo canto
    #   painted: todas sus caras tienen el mismo canto · partial: canto solo en una parte, o más de uno
    #   board: pintado con una placa distinta de la de las caras grandes (0.8.49; cuenta la cara a la vista, no el dorso)
    # Se mira frente y dorso de cada cara. El dorso que comparten las caras grandes es el fondo de la pieza, no un canto.
    def self.side_paint(side,observed,big,context)
      return {'reason'=>'scan'} unless observed
      faces=side['faceMaterials']
      return {'reason'=>'shape'} if faces.empty?
      type=lambda { |id| context['materials'][id] && context['materials'][id]['category'] }
      key=lambda { |id| paint_key(id,context) }
      fronts=big.filter_map { |face| face['front_material_id'] || face['back_material_id'] }.map(&key);backs=fronts+big.filter_map { |face| face['back_material_id'] }.map(&key)
      others=[];boards=[]
      shown=faces.map do |face|
        front,back=face['front_material_id'],face['back_material_id'];ids=[front,back].compact.uniq;edges=ids.select { |id| type.call(id)=='edge' }
        next edges if edges.any?
        visible=front || back
        boards << visible if visible && type.call(visible)=='sheet' && !fronts.include?(key.call(visible))
        others << front if front && !fronts.include?(key.call(front))
        others << back if back && !(front ? backs : fronts).include?(key.call(back))
        ids
      end
      return {'reason'=>'unpainted'} if shown.all?(&:empty?)
      edges=shown.flatten.uniq.select { |id| type.call(id)=='edge' }
      others=others.uniq.reject { |id| type.call(id)=='sheet' }
      return {'reason'=>'board','paintedNames'=>painted_names(boards.uniq,context)} if edges.empty? && others.empty? && boards.any?
      return {'reason'=>'same'} if edges.empty? && others.empty?
      reason=edges.empty? ? 'untyped' : (edges.size==1 && shown.all? { |ids| ids==edges } ? 'painted' : 'partial')
      {'reason'=>reason,'paintedNames'=>painted_names(edges.empty? ? others : edges,context)}
    end

    def self.painted_names(ids,context)
      ids.filter_map { |id| context['materials'][id] && context['materials'][id]['name'].to_s }
    end

    # Clave estable del canto para agruparlo: la ficha si existe; si no, los materiales pintados.
    def self.edge_key(edge)
      return "catalog:#{edge['catalogId']}" if edge['status']=='catalog' && edge['catalogId']
      return "model:#{edge['observedIds'].sort.join(',')}" if edge['status']=='observed' && Array(edge['observedIds']).any?
      nil
    end

    # Una tira por lado con canto. El ancho de la tira sale de los anchos estándar de la ficha: el más angosto que
    # cubre el espesor de la pieza (o el más ancho si ninguno cubre: el canto se refila, no es un aviso). Sin anchos
    # en la ficha se toma el espesor de la pieza (lo que el canto cubre) y la tira queda marcada como aproximada.
    def self.strips(edges,thickness,rectangular,context)
      edges.filter_map do |edge|
        next unless edge['edgeKey']
        item=edge['status']=='catalog' ? context['items'][edge['catalogId']] : nil
        width=item ? strip_width(CatalogStore.widths_of(item),thickness) : nil
        {'side'=>edge['side'],'label'=>STRIP_LABELS.fetch(edge['side']),'edgeKey'=>edge['edgeKey'],'lengthMm'=>edge['lengthMm'],
         'widthMm'=>width || thickness,'widthApprox'=>width.nil?,'approximate'=>!rectangular}
      end
    end

    def self.strip_width(widths,thickness)
      return nil if widths.empty?
      widths.find { |width| width+TOLERANCE>=thickness } || widths.max
    end

    def self.measure?(value)
      value.is_a?(Numeric) && value.finite? && value.positive?
    end

    # La veta: la ficha dice si la placa tiene veta y la pieza (Grain, en la geometría del pedido) en qué eje.
    # 0.8.26: es la única fuente; el «grainAxis» u/v de un pedido guardado antes de 0.8.16 ya no se lee. El
    # largo (u) de una pieza rectangular con veta es su eje de veta: «length». «width» queda para el caso
    # raro en que la veta no pudo ser la base (cae en el eje que la placa toma como espesor).
    def self.grain(board,g,u,v)
      return nil unless board && [true,false].include?(board['grain'])
      return 'none' unless board['grain']
      g['grainAxis'].is_a?(Integer) && g['grainAxis']==v && g['grainAxis']!=u ? 'width' : 'length'
    end
    # Motivo por el que «Girar veta 90°» y «Veta automática» no se pueden usar en la fila, o nil.
    def self.grain_block(piece,check)
      return nil unless piece['grain'] && piece['grain']!='none'
      return 'Pieza no rectangular: la veta no se puede orientar.' unless piece['rectangular']
      return 'No se pudo leer la veta de la pieza: volvé a generar Piezas.' unless piece['grainAxis'].is_a?(Integer)
      check ? check.call(piece['ids']) : nil
    rescue StandardError => error
      error.is_a?(ExportError) ? error.message : 'No se pudo revisar la veta de esta pieza en el modelo.'
    end

    # Piezas idénticas del mismo mueble en una fila: misma definición, nombre, material, medidas, cantos y veta.
    def self.group(entries)
      groups={}
      entries.each do |entry|
        signature=[entry['furnitureId'],entry['definitionId'] || entry['id'],entry['name'],entry['sectionKey'],entry['lengthMm'],entry['widthMm'],entry['thicknessMm'],
                   entry['edges'].map { |edge| [edge['status'],edge['catalogId'],edge['observedIds'],edge['reason'],edge['paintedNames']] },entry['grain'],entry['rectangular'],entry['grainAxis'],entry['grainSource'],entry['grainReview']]
        found=groups[signature]
        if found
          found['ids'] << entry['id'];found['idCodes'] << entry['code'];found['edgeSides'].merge!(entry['edgeSides']);found['quantity']+=1;found['codes'] |= [entry['code']] unless entry['code'].empty?
          found['notes'] |= entry['notes']
        else
          # idCodes (0.8.35): código de cada pieza física alineado con ids, para el paquete de obra.
          groups[signature]=entry.merge('edgeSides'=>entry['edgeSides'].dup,'codes'=>entry['code'].empty? ? [] : [entry['code']],'idCodes'=>[entry['code']])
        end
      end
      groups.values.each do |entry|
        entry['codes'].sort_by! { |code| natural(code) }
        entry['code']=entry['codes'].first.to_s
        entry['id']=entry['ids'].first
        entry.delete('definitionId')
      end
    end

    def self.sections(pieces,context={})
      found={}
      pieces.each do |piece|
        found[piece['sectionKey']] ||= begin
          material=piece['material']
          base={'key'=>piece['sectionKey'],'thicknessMm'=>piece['thicknessMm']}
          if material.nil? then base.merge('source'=>'none','name'=>'Sin material','kind'=>'unknown','colorRgb'=>nil,'missing'=>[])
          else base.merge('source'=>material['source'],'name'=>material['name'],'sku'=>material['sku'],'catalogId'=>material['catalogId'],
                          'standardThicknessesMm'=>material['thicknessesMm'],'thicknessInList'=>piece['thicknessInList'],'format'=>material['format'],'grain'=>material['grain'],
                          'kind'=>section_kind(material),'colorRgb'=>material_color(material,context),'missing'=>material_missing(material,context))
          end
        end
      end
      grouped=pieces.group_by { |piece| piece['sectionKey'] }
      found.each_value { |section| section['totals']=sheet_totals(grouped[section['key']]) }
      rank={'catalog'=>0,'model'=>1,'mixed'=>2,'none'=>3}
      found.values.sort_by { |section| [rank[section['source']],section['name'].to_s.downcase,section['thicknessMm']] }
    end

    # Placa con ficha, o material del modelo que OpenCutList marca como placa. Lo demás no se sabe («?»).
    def self.section_kind(material)
      return 'hardware' if material['category']=='hardware'
      return 'sheet' if material['source']=='catalog'
      material['source']=='model' && material['category']=='sheet' ? 'sheet' : 'unknown'
    end

    # Datos que le faltan a la ficha (CatalogStore.missing). Un material del modelo sin vínculo no tiene ficha.
    def self.material_missing(material,context)
      case material['source']
      when 'catalog'
        item=context.fetch('items',{})[material['catalogId']]
        item ? CatalogStore.missing(item) : ['ficha']
      when 'model' then ['ficha']
      else []
      end
    end

    # Color de muestra (RGB del material de SketchUp): el vinculado a la ficha o el pintado.
    def self.material_color(material,context)
      materials=context.fetch('materials',{})
      found=case material['source']
            when 'catalog' then bound_material(material['catalogId'],context)
            when 'model' then materials[material['observedId']]
            when 'mixed' then materials[Array(material['observedIds']).first]
            end
      color_of(found)
    end

    def self.bound_material(catalog_id,context)
      context.fetch('materials',{}).values.find { |found| found['native_status']=='valid' && found.dig('native_binding','catalogId')==catalog_id }
    end

    def self.color_of(material)
      rgb=material && material['color_rgb']
      rgb.is_a?(Array) && rgb.size>=3 && rgb.first(3).all? { |value| value.is_a?(Integer) && value.between?(0,255) } ? rgb.first(3) : nil
    end

    # Totales de una sección de placas: piezas, metros de largo, m² y m³ netos (medidas finales × cantidad).
    def self.sheet_totals(pieces)
      pieces=Array(pieces)
      {'pieces'=>pieces.sum { |piece| piece['quantity'] },
       'lengthM'=>(pieces.sum { |piece| piece['lengthMm']*piece['quantity'] }/1000.0).round(3),
       'areaM2'=>(pieces.sum { |piece| piece['lengthMm']*piece['widthMm']*piece['quantity'] }/1e6).round(3),
       'volumeM3'=>(pieces.sum { |piece| piece['lengthMm']*piece['widthMm']*piece['thicknessMm']*piece['quantity'] }/1e9).round(4)}
    end

    # Una sección por canto (ficha o material pintado) con sus totales: tiras, metros, m² y m³.
    # El m³ solo se da si la ficha tiene espesor; el m² usa el ancho de cada tira (aproximado sin ficha).
    def self.edge_sections(pieces,context)
      found={}
      pieces.each do |piece|
        piece['strips'].each do |strip|
          edge=piece['edges'].find { |candidate| candidate['side']==strip['side'] }
          entry=found[strip['edgeKey']] ||= edge_info(edge,strip['edgeKey'],context).merge('list'=>[])
          entry['list'] << [piece,strip]
        end
      end
      found.values.map do |entry|
        list=entry.delete('list')
        thickness=entry['thicknessMm']
        # Con anchos estándar, el ancho de la sección es el de sus tiras si es uno solo (22 o 45); con los dos, ninguno.
        widths=list.map { |_piece,strip| strip['widthMm'] }.uniq
        entry['widthMm']=widths.length==1 ? widths.first : nil unless Array(entry['widthsMm']).empty?
        length=list.sum { |piece,strip| strip['lengthMm']*piece['quantity'] }
        area=list.sum { |piece,strip| strip['lengthMm']*strip['widthMm']*piece['quantity'] }
        entry.merge('widthApprox'=>list.any? { |_piece,strip| strip['widthApprox'] },
                    'totals'=>{'strips'=>list.sum { |piece,_strip| piece['quantity'] },'lengthM'=>(length/1000.0).round(3),'areaM2'=>(area/1e6).round(3),
                               'volumeM3'=>thickness ? (area*thickness/1e9).round(5) : nil})
      end.sort_by { |entry| [entry['source']=='catalog' ? 0 : 1,entry['name'].to_s.downcase,entry['key']] }
    end

    def self.edge_info(edge,key,context)
      if edge['status']=='catalog'
        item=context.fetch('items',{})[edge['catalogId']] || {}
        {'key'=>key,'source'=>'catalog','kind'=>'edge','name'=>edge['name'],'sku'=>edge['sku'],'catalogId'=>edge['catalogId'],
         'thicknessMm'=>measure?(item['thicknessMm']) ? item['thicknessMm'] : nil,'widthMm'=>nil,'widthsMm'=>item.empty? ? [] : CatalogStore.widths_of(item),
         'colorRgb'=>color_of(bound_material(edge['catalogId'],context)),'missing'=>item.empty? ? ['ficha'] : CatalogStore.missing(item)}
      else
        {'key'=>key,'source'=>'model','kind'=>'edge','name'=>edge['name'],'sku'=>nil,'catalogId'=>nil,'observedIds'=>edge['observedIds'],'thicknessMm'=>nil,'widthMm'=>nil,
         'colorRgb'=>color_of(context.fetch('materials',{})[edge['observedIds'].first]),'missing'=>['ficha']}
      end
    end

    def self.natural(text)
      text.to_s.scan(/\d+|\D+/).map { |part| part.match?(/\A\d+\z/) ? [0,part.to_i,''] : [1,0,part.downcase] }
    end
  end
end
