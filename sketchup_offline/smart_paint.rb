# frozen_string_literal: true
require_relative 'native_paint'
require_relative 'ocl_reader'
require_relative 'hardware_model'
require_relative 'paint_materials'
require_relative 'piece_grain'

module PlanosSanto
  # Entire gestures/batches are validated before opening ONE native operation.
  # It never calls NativePaint#apply in a loop and never changes OCL attributes.
  class SmartPaint
    attr_reader :native
    def initialize(model,catalog:)
      @model=model;@catalog=catalog;@native=NativePaint.new(model,catalog:catalog)
    end
    def cancel;@draft=nil;{'cancelled'=>true};end
    # 0.8.42 (HER-06): the hardware Planos Santo draws is left out of the
    # inventory like the exporter does; say so instead of «pieza hoja válida».
    HARDWARE='Esto es un herraje dibujado por Planos Santo, no una pieza.'.freeze
    def hardware_path?(piece_id)
      entities=@model.entities.to_a
      piece_id.split('/').each do |id|
        entity=entities.find { |e| (e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance)) && e.respond_to?(:persistent_id) && e.persistent_id.to_s==id }
        return false unless entity
        return true if HardwareModel.group?(entity)
        entities=(entity.is_a?(Sketchup::Group) ? entity.entities : entity.definition.entities).to_a
      end
      false
    rescue StandardError
      false
    end
    def material_choices(data)
      kind=data['mode']=='edge' ? 'edge' : data['mode']=='sheet' ? 'sheet' : nil
      return [] unless kind
      @model.materials.to_a.filter_map do |material|
        binding=MaterialResolver.observe_binding(material)['binding']
        next unless binding && binding['kind']==kind
        begin
          @native.material_for('catalogId'=>binding['catalogId'],'materialUuid'=>binding['uuid'],'mode'=>kind)
          {'catalogId'=>binding['catalogId'],'materialUuid'=>binding['uuid'],'name'=>material.respond_to?(:display_name) ? material.display_name.to_s : material.name.to_s}
        rescue ExportError
          nil
        end
      end
    end
    # The kind stored in the material itself (ficha link, else OpenCutList).
    def stored_kind(material)
      return {'category'=>'unknown'} unless material
      own=MaterialResolver.observe_binding(material)
      raw=material.respond_to?(:get_attribute) ? material.get_attribute('ladb_opencutlist','type',nil) : nil
      status=P1Diagnostics::Scanner.new(@model).ocl_status
      compatible=status['namespace_present'] && status['version']==OclReader::COMPATIBILITY['version'] && status['build']==OclReader::COMPATIBILITY['build']
      MaterialResolver.resolve({'planos_santo_observed'=>own,'opencutlist_observed'=>{'type'=>raw}},ocl_compatible:compatible)
    end
    # The same kind, with its ficha checked against this computer's library.
    def source_category(material)
      resolved=stored_kind(material)
      if resolved['confidence']=='native_binding'
        binding=resolved['native_binding']
        @native.material_for({'catalogId'=>binding['catalogId'],'materialUuid'=>binding['uuid'],'mode'=>binding['kind']})
      end
      resolved['category']
    end
    # 0.8.53: «Quitar canto» asks only the material, like the hover: its ficha
    # may not be in this computer's library.
    def edge?(material);stored_kind(material)['category']=='edge';end
    def source_stamp(material)
      return nil unless material
      [material.entityID.to_s,@native.material_signature(material),MaterialResolver.observe_binding(material),
       material.respond_to?(:get_attribute) ? material.get_attribute('ladb_opencutlist','type',nil) : nil]
    end
    def inherited(node)
      (node['_parents']+[node['_entity']]).reverse.find { |e| e.material }&.material
    end
    def sheet_explicit?(data)
      [data['catalogId'],data['materialUuid']].any? { |value| !value.nil? && value!='' }
    end
    def finish_request?(data)
      data['removeFinish']==true && data['immediate']==true && data['scope']=='unique' && data.fetch('edgeCount',1)==1 && !sheet_explicit?(data)
    end
    def sheet_for(node,data)
      if sheet_explicit?(data)
        material,=@native.material_for(data.merge('mode'=>'sheet'))
        return material
      end
      candidates=@native.boards(node,inherited(node))
      raise ExportError,'Placa de restauración ambigua o ausente. Elegí explícitamente una placa aprobada de la biblioteca.' unless candidates.length==1
      candidates.first
    end
    def texture_uv(face,point,front,helper)
      uvq=front ? helper.get_front_UVQ(point) : helper.get_back_UVQ(point)
      values=uvq.to_a.map(&:to_f)
      raise ExportError,'Coordenadas de textura no válidas; revisá el mapeo en SketchUp.' unless values.length==3 && values.all?(&:finite?) && values[2].abs>1e-10
      [values[0]/values[2],values[1]/values[2]]
    end
    def texture_helper(face,front)
      face.get_UVHelper(front,!front,Sketchup.create_texture_writer)
    end
    def texture_mapping(operation)
      face=operation[:face];front=operation[:side]=='front'
      source=(front ? face.material : face.back_material) || inherited(operation[:node])
      destination=operation[:material]
      return nil unless destination # 0.9.3: al despintar no queda textura que ubicar
      return nil unless source&.texture || destination.texture
      raise ExportError,'No se puede comprobar el posicionamiento de textura con esta API; revisalo manualmente.' unless face.respond_to?(:texture_positioned?) && face.respond_to?(:texture_projected?)
      raise ExportError,'Textura proyectada: requiere revisión manual; no se modificó el mapeo.' if face.respond_to?(:texture_projected?) && face.texture_projected?(front)
      return nil unless face.texture_positioned?(front)
      supported=source&.texture && destination.texture && face.respond_to?(:texture_projected?) && face.respond_to?(:get_UVHelper) && face.respond_to?(:position_material) && Sketchup.respond_to?(:create_texture_writer) && defined?(Geom::Point3d)
      raise ExportError,'No se puede preservar este posicionamiento de textura; elegí una textura compatible o revisá la cara manualmente.' unless supported
      old_size=[source.texture.width.to_f,source.texture.height.to_f]
      new_size=[destination.texture.width.to_f,destination.texture.height.to_f]
      raise ExportError,'Escala de textura inválida; no se modificó la pieza.' unless (old_size+new_size).all? { |v| v.finite? && v>0 }
      mesh=face.mesh(0);points=mesh.points
      triangle=mesh.polygons.find { |p| p.length==3 }
      raise ExportError,'La textura necesita una cara planar triangulable.' unless triangle
      indices=triangle.map { |i| i.abs-1 };basis=indices.map { |i| points[i].to_a.map(&:to_f) }
      a,b,c=basis;u=b.zip(a).map { |x,y| x-y };v=c.zip(a).map { |x,y| x-y }
      uu=u.sum { |x| x*x };vv=v.sum { |x| x*x };uv=u.zip(v).sum { |x,y| x*y };den=uu*vv-uv*uv
      raise ExportError,'No hay tres puntos de textura independientes.' unless den.abs>1e-14
      helper=texture_helper(face,front);coords=points.map { |point| texture_uv(face,point,front,helper) }
      base_uv=indices.map { |i| coords[i] }
      points.each_with_index do |point,i|
        d=point.to_a.zip(a).map { |x,y| x-y };du=d.zip(u).sum { |x,y| x*y };dv=d.zip(v).sum { |x,y| x*y }
        s=(du*vv-dv*uv)/den;t=(dv*uu-du*uv)/den
        expected=2.times.map { |axis| base_uv[0][axis]+s*(base_uv[1][axis]-base_uv[0][axis])+t*(base_uv[2][axis]-base_uv[0][axis]) }
        raise ExportError,'Mapeo de textura no afín o distorsionado; requiere revisión manual.' unless expected.zip(coords[i]).all? { |x,y| (x-y).abs<=1e-5 }
      end
      {'points'=>basis,'uv'=>base_uv.map { |pair| 2.times.map { |axis| pair[axis]*old_size[axis]/new_size[axis] } },'oldSize'=>old_size,'newSize'=>new_size,'sourceUV'=>coords}
    end
    def restore_texture(operation)
      mapping=operation[:textureMapping]
      return unless mapping
      front=operation[:side]=='front';face=operation[:face]
      pairs=mapping['points'].zip(mapping['uv']).flat_map { |point,uv| [Geom::Point3d.new(*point),Geom::Point3d.new(uv[0],uv[1],0)] }
      result=face.position_material(operation[:material],pairs,front)
      raise ExportError,'SketchUp no pudo preservar el posicionamiento de textura; se revirtió el lote.' if result==false
      helper=texture_helper(face,front)
      mapping['points'].zip(mapping['uv']).each do |point,expected|
        actual=texture_uv(face,Geom::Point3d.new(*point),front,helper)
        raise ExportError,'El posicionamiento de textura cambió inesperadamente; se revirtió el lote.' unless actual.zip(expected).all? { |x,y| (x-y).abs<=1e-5 }
      end
    end
    # 0.9.3: «Sin material» despinta, solo con el pincel y pedido a propósito (`unpaint`): que falte el material sigue
    # siendo un error. En cantos es «Quitar canto»; en piezas saca la placa con el mismo alcance que pintar.
    def unpaint_request(data)
      raise ExportError,'Pedido para despintar inválido.' unless data['immediate']==true && %w[sheet edge].include?(data['mode']) && !sheet_explicit?(data)
      data['mode']=='edge' ? data.reject { |key,_| key=='unpaint' }.merge('mode'=>'remove_edge') : data
    end
    # light: only for apply_immediate, which validates and commits in the same
    # call; a preview token that is applied later keeps the full signature.
    def plan(data,light:false)
      if data.is_a?(Hash) && (data['immediate']==true || data['immediatePiece']==true)
        raise ExportError,'Modo de pintura inmediata inválido.' unless %w[sheet edge remove_edge].include?(data['mode'])
        # Hito 2 (PINTURA-02): every copy of the definition only with the
        # authorization in the SAME request; otherwise one isolated occurrence.
        data=data.merge('immediate'=>true,'side'=>'both','scope'=>data['scope']=='all' && data['allowShared']==true ? 'all' : 'unique')
        data=data.merge('immediatePiece'=>true,'paintScope'=>'piece') if data['mode']=='sheet'
      end
      data=unpaint_request(data) if data.is_a?(Hash) && data['unpaint']==true
      clearing=data.is_a?(Hash) && data['unpaint']==true
      raise ExportError,'Solicitud de pintura inteligente inválida.' unless data.is_a?(Hash) && %w[sheet edge remove_edge replace].include?(data['mode']) && %w[front back both].include?(data['side']) && %w[all unique].include?(data['scope'])
      targets=data['targets']
      raise ExportError,'Elegí entre 1 y 500 piezas con sus caras.' unless targets.is_a?(Array) && targets.length.between?(1,500)
      snapshot=NameManager.new(@model).inventory(geometry:!light);operations={};proofs=[];warnings=[];paths=[];sources=[]
      targets.each do |target|
        raise ExportError,'Destino de pintado inválido.' unless target.is_a?(Hash) && target['pieceId'].is_a?(String) && target['faceIds'].is_a?(Array) && !target['faceIds'].empty? && target['faceIds'].length<=2000 && target['faceIds'].uniq==target['faceIds']
        node=snapshot[:index][target['pieceId']]
        unless node && node['role']=='piece'
          raise ExportError,HARDWARE if !node && hardware_path?(target['pieceId'])
          raise ExportError,'Elegí una pieza hoja válida.'
        end
        request_data=data['immediate']==true ? data.merge('axes'=>@native.automatic_axes(node)) : data
        # Copies may carry different non-uniform scales: one click must mean the
        # same faces in every occurrence, or it would paint a broad face as an edge.
        if data['immediate']==true && data['scope']=='all'
          @native.affected_paths(node,snapshot).each do |path|
            raise ExportError,'Las copias tienen distinta orientación de espesor; usá Solo esta.' unless @native.automatic_axes(snapshot[:index].fetch(path))==request_data['axes']
          end
        end
        faces=target['faceIds'].map { |id| @native.faces(node).find { |f| @native.face_id(f)==id } || (raise ExportError,'La cara ya no pertenece a la pieza.') }
        faces=@native.expanded_faces(node,faces,request_data);also=[]
        mode=data['mode']=='replace' ? data['replacementKind'] : data['mode']
        raise ExportError,'Elegí el mismo tipo de material para el reemplazo.' if data['mode']=='replace' && !%w[sheet edge].include?(mode)
        if mode=='remove_edge'
          @native.validate_edge!(node,faces,request_data)
          material=sheet_for(node,data);mode='sheet'
          if data['scope']=='all' && !sheet_explicit?(data)
            @native.affected_paths(node,snapshot).each do |path|
              candidate=sheet_for(snapshot[:index].fetch(path),data)
              raise ExportError,'Las apariciones compartidas tienen placas de restauración distintas. Elegí una placa explícita o aislá las piezas.' unless MaterialResolver.sheet_id(candidate)==MaterialResolver.sheet_id(material)
            end
          end
        elsif !clearing
          material,=@native.material_for(data.merge('mode'=>mode))
        end
        source=nil
        if data['mode']=='replace'
          raise ExportError,'Elegí el UUID exacto del material de origen.' unless data['sourceMaterialUuid'].is_a?(String)
          matches=@model.materials.to_a.select { |m| MaterialResolver.observe_binding(m).dig('binding','uuid')==data['sourceMaterialUuid'] }
          raise ExportError,'El material de origen está ausente o duplicado.' unless matches.length==1
          source=matches.first
          raise ExportError,'El material de origen y el reemplazo deben ser del mismo tipo aprobado.' unless source_category(source)==mode
          sources << source_stamp(source)
        end
        binding=clearing ? {} : MaterialResolver.read_binding(material)
        if data['mode']=='sheet' && data['paintScope']=='piece'
          copies=data['scope']=='all' ? @native.affected_paths(node,snapshot).map { |path| snapshot[:index].fetch(path) } : [node]
          also=@native.matching_sides(node,faces,copies.map { |copy| inherited(copy) },clearing ? :none : binding['uuid'])
        end
        sides=data['side']=='both' ? %w[front back] : [data['side']]
        sides.each do |side|
          eligible=faces.select do |face|
            own=side=='front' ? face.material : face.back_material
            current=own || inherited(node)
            sources << source_stamp(current)
            next false if clearing && own.nil? # lo heredado es del grupo: no se toca
            next false if data['immediatePiece']==true && @native.edge_material?(current)
            if data['mode']=='remove_edge'
              # 0.8.51: the pointed border, alone and on request, may lose plain paint too (its own, never inherited).
              next true if finish_request?(data) && @native.loose_paint?(side=='front' ? face.material : face.back_material)
              next false if data['immediate']==true && !edge?(current)
              raise ExportError,'La cara/lado no tiene un canto reconocido. Revisá la selección; no se quitarán materiales desconocidos.' unless edge?(current)
            end
            data['mode']!='replace' || current.equal?(source)
          end
          carried=also.select { |_face,which| which==side }.map(&:first);eligible+=carried
          next if eligible.empty? || (data['mode']=='replace' && source.equal?(material))
          if data['scope']=='all' && %w[remove_edge replace].include?(data['mode'])
            @native.affected_paths(node,snapshot).each do |path|
              occurrence=snapshot[:index].fetch(path)
              eligible.each do |face|
                effective=(side=='front' ? face.material : face.back_material) || inherited(occurrence)
                sources << source_stamp(effective)
                valid=data['mode']=='remove_edge' ? edge?(effective) : effective.equal?(source)
                raise ExportError,'Las apariciones compartidas no tienen el mismo origen en esa cara/lado. Aislá las piezas antes de quitar o reemplazar materiales.' unless valid
              end
            end
          end
          request={'pieceId'=>node['id'],'faceIds'=>eligible.map { |f| @native.face_id(f) },'side'=>side,'scope'=>data['scope'],
                   'mode'=>mode,'axes'=>request_data['axes'],'catalogId'=>binding['catalogId'],'materialUuid'=>binding['uuid']}
          restored=clearing ? :none : data['mode']=='remove_edge' && !sheet_explicit?(data) ? material : nil
          prepared=@native.prepare_application(request,snapshot:snapshot,known:restored);proofs << prepared
          paths.concat(prepared[:affected])
          warnings.concat(prepared[:public]['warnings']) unless data['immediate']==true
          eligible.each do |face|
            # All occurrences share the same underlying face; unique targets must
            # keep their per-instance plans independent until make_unique.
            key=[data['scope']=='unique' ? node['_entity'].object_id : nil,face.object_id,side]
            existing=operations[key]
            raise ExportError,'El lote contiene planes contradictorios para la misma cara compartida.' if existing && !existing[:material].equal?(material)
            operations[key]={face:face,node:node,side:side,material:material,prepared:prepared,carried:carried.include?(face)} unless existing
          end
        end
      end
      operations.each_value do |operation|
        operation[:textureMapping]=texture_mapping(operation)
      rescue ExportError
        raise unless operation[:carried] # a side follows the broad faces: its old photo position never stops them
      end
      # Empty replacement remains a validated no-op, never an empty Undo entry.
      {data:JSON.parse(JSON.generate(data)),signature:snapshot[:signature],catalog:Digest::SHA256.hexdigest(JSON.generate(@catalog.read)),
       operations:operations.values,proofs:proofs,paths:paths.uniq.sort,warnings:warnings.uniq,sources:sources,snapshot:snapshot}
    end
    def public_plan(prepared)
      {'affectedPaths'=>prepared[:paths],'faceCount'=>prepared[:operations].map { |o| [o[:node]['id'],@native.face_id(o[:face])] }.uniq.length,
       'warnings'=>prepared[:warnings],'operationCount'=>prepared[:operations].length,
       'expandedTargets'=>prepared[:operations].group_by { |operation| operation[:node]['id'] }.map { |id,ops| {'pieceId'=>id,'faceIds'=>ops.map { |operation| @native.face_id(operation[:face]) }.uniq} },
       'sharedCount'=>prepared[:proofs].map { |p| p[:public]['sharedCount'] }.max || 0,
       'uniqueAvailable'=>!prepared[:proofs].empty? && prepared[:proofs].all? { |p| p[:public]['uniqueAvailable'] }}
    end
    def preview(data,light:false)
      @draft=nil;prepared=plan(data,light:light);token=SecureRandom.hex(24)
      @draft=prepared.merge(token:token)
      public_plan(prepared).merge('token'=>token)
    end
    # One safe native gesture. Planning and commit run in the same synchronous
    # call, so the plan is committed directly: re-planning (a second full
    # inventory and material validation) could not observe any change (0.8.8).
    def apply_immediate(data)
      raise ExportError,'Solicitud de pintura inmediata inválida.' unless data.is_a?(Hash)
      preview(data.merge('immediate'=>true),light:true)
      draft=@draft;@draft=nil
      raise ExportError,'No se pudo preparar el pintado.' unless draft
      raise ExportError,'Hay otra aplicación de pintura en curso.' if @applying
      @applying=true
      begin
        commit(draft,draft)
      ensure
        @applying=false
      end
    end
    def unchanged?(operation)
      current=operation[:side]=='front' ? operation[:face].material : operation[:face].back_material
      current.equal?(operation[:material])
    end
    def apply(data)
      draft=@draft;@draft=nil
      raise ExportError,'Confirmá una vista previa vigente de pintura inteligente.' unless draft && data.is_a?(Hash) && data['token']==draft[:token] && data['confirmed']==true
      raise ExportError,'Hay otra aplicación de pintura en curso.' if @applying
      @applying=true
      begin
        current=plan(draft[:data])
        raise ExportError,'El modelo, la biblioteca o los materiales cambiaron; volvé a previsualizar.' unless current[:signature]==draft[:signature] && current[:catalog]==draft[:catalog] && current[:sources]==draft[:sources] && current[:paths]==draft[:paths] && current[:operations].map { |o| o[:textureMapping] }==draft[:operations].map { |o| o[:textureMapping] }
        raise ExportError,'El material de destino cambió; volvé a previsualizar.' unless current[:proofs].map { |p| [p[:catalog],p[:binding],p[:appearance]] }==draft[:proofs].map { |p| [p[:catalog],p[:binding],p[:appearance]] }
        commit(current,draft)
      ensure
        @applying=false
      end
    end
    # Paints a validated plan inside an operation that is already open.
    def paint(current,scope)
      operations=current[:operations];snapshot=current[:snapshot]
      if scope=='unique'
        operations.group_by { |o| o[:node]['_entity'].object_id }.each_value do |group|
          node=group.first[:node]
          next unless @native.affected_paths(node,snapshot).length>1
          original=group.map { |o| o[:face] }.uniq
          isolated=@native.isolate_faces(node,original)
          mapping=original.zip(isolated).to_h
          group.each { |o| o[:face]=mapping.fetch(o[:face]) }
        end
      end
      operations.each do |operation|
        face=operation[:face];material=operation[:material]
        operation[:side]=='front' ? face.material=material : face.back_material=material
        raise ExportError,'SketchUp no aceptó el material de una cara; se revirtió el lote.' unless unchanged?(operation)
        restore_texture(operation)
      end
    end
    # Opens exactly one native operation for a validated plan.
    def commit(current,draft)
      started=false
      begin
        operations=current[:operations]
        # Every target face already has its material: isolating a shared piece
        # would only add a definition and an empty Undo entry (audit F-PINT-A).
        if operations.all? { |o| unchanged?(o) }
          return public_plan(current).merge('changed'=>false,'noChanges'=>true,'message'=>'Sin cambios: no se creó una operación Undo.')
        end
        raise ExportError,'No se pudo iniciar la operación de pintura inteligente.' unless @model.start_operation(draft[:data]['unpaint']==true ? 'Despintar Planos Santo' : 'Pintura inteligente Planos Santo',true)
        started=true
        paint(current,draft[:data]['scope'])
        raise ExportError,'No se pudo confirmar el lote de pintura.' unless @model.commit_operation
        started=false
        public_plan(current).merge('changed'=>true,'noChanges'=>false,'unique'=>draft[:data]['scope']=='unique')
      rescue StandardError
        @model.abort_operation if started
        raise
      end
    end
  end

  # 0.8.62 · Cambiar el canto desde la fila de la pieza en Muebles: cada lado con su canto (o sin canto), en una sola
  # operación que también instala lo que falte. Los lados llegan como los dice Piezas (eje local y tope de cada pieza);
  # validar, repartir entre las copias y aislar una pieza lo hace SmartPaint, igual que con el pincel.
  class EdgeBands
    OPERATION='Cambiar cantos Planos Santo'.freeze
    NARROW='En esta pieza el canto es más ancho que la cara: cambialo con el pincel (Pintar › Canto).'.freeze
    NO_EDGE='En un lado elegido no hay un canto para sacar: está sin pintar o con un material que no es de tipo canto. Revisalo con el pincel; no se cambió nada.'.freeze
    def initialize(model,catalog:,directory: nil)
      @model=model;@catalog=catalog;@directory=directory || MaterialPolicy.directory(catalog)
      @smart=SmartPaint.new(model,catalog:catalog);@native=@smart.native
    end

    # Cuántas piezas comparten componente con esas, y si la primera se puede separar. No escribe.
    def status(ids)
      snapshot=NameManager.new(@model).inventory(geometry:false);nodes=nodes_for(ids,snapshot)
      paths=nodes.flat_map { |node| @native.affected_paths(node,snapshot) }.uniq
      {'pieceIds'=>nodes.map { |node| node['id'] },'affectedPaths'=>paths,'uniqueAvailable'=>paths.length>1 && @native.unique_available?(nodes.first,snapshot)}
    end

    # data: targets [{pieceId, sides:[{axis,bound,catalogId|nil}]}], scope 'all' | 'unique' (entonces, una sola pieza).
    def apply(data)
      targets,scope=request(data)
      snapshot=NameManager.new(@model).inventory(geometry:false);nodes=nodes_for(targets.map { |target| target['pieceId'] },snapshot)
      seen={};jobs=Hash.new { |hash,id| hash[id]=[] }
      targets.zip(nodes).each do |target,node|
        # Con todas las copias, alcanza con una por componente: las caras son las mismas.
        next if scope=='all' && seen[node['_entity'].definition]
        seen[node['_entity'].definition]=true
        frame=@native.boundary_frame(node,'axes'=>@native.automatic_axes(node))
        target['sides'].each do |side|
          raise ExportError,NARROW unless frame[:axes].include?(side['axis'])
          faces=frame[:groups][[side['axis'],side['bound']]]
          raise ExportError,NativePaint::SIDE_GAP if faces.empty?
          jobs[side['catalogId']] << {'pieceId'=>node['id'],'faceIds'=>faces.map { |face| @native.face_id(face) }}
        end
      end
      alone=scope=='unique' || nodes.all? { |node| @native.affected_paths(node,snapshot).length==1 }
      base={'immediate'=>true,'side'=>'both','edgeCount'=>1,'scope'=>alone ? 'unique' : 'all','allowShared'=>!alone}
      merged=nil;ids=jobs.keys.compact
      write=lambda do |ready|
        plans=jobs.map do |id,list|
          material=id && MaterialResolver.read_binding(ready.fetch(id))
          plan=@smart.plan(base.merge(id ? {'mode'=>'edge','catalogId'=>id,'materialUuid'=>material['uuid']} : {'mode'=>'remove_edge','removeFinish'=>alone}).merge('targets'=>join(list)),light:true)
          raise ExportError,NO_EDGE if id.nil? && list.any? { |target| target['faceIds'].none? { |face| plan[:operations].any? { |op| op[:node]['id']==target['pieceId'] && @native.face_id(op[:face])==face } } }
          plan
        end
        merged=plans.first.merge(operations:plans.flat_map { |plan| plan[:operations] },proofs:plans.flat_map { |plan| plan[:proofs] },paths:plans.flat_map { |plan| plan[:paths] }.uniq.sort,warnings:[])
        changing=merged[:operations].reject { |op| @smart.unchanged?(op) }
        @smart.paint(merged,alone ? 'unique' : 'all') if changing.any?
        changing.any?
      end
      changed=ids.empty? ? single(write) : installing(ids,write)
      @smart.public_plan(merged).slice('affectedPaths','faceCount').merge('changed'=>changed,'noChanges'=>!changed)
    end

    private

    def join(list);list.group_by { |row| row['pieceId'] }.map { |id,rows| {'pieceId'=>id,'faceIds'=>rows.flat_map { |row| row['faceIds'] }.uniq} };end
    def single(write)
      raise ExportError,'No se pudo iniciar el cambio de cantos.' unless @model.start_operation(OPERATION,true)
      started=true;changed=write.call({})
      # Sin cambios no queda un paso de Deshacer vacío.
      return false unless changed
      raise ExportError,'No se pudo confirmar el cambio de cantos.' unless @model.commit_operation
      started=false;true
    ensure
      @model.abort_operation if started
    end
    def installing(ids,write)
      changed=false
      PaintMaterials.new(@model,catalog:@catalog,directory:@directory).within(ids,OPERATION) { |ready| changed=write.call(ready) }
      changed
    end
    def nodes_for(ids,snapshot)
      raise ExportError,'Elegí una pieza.' unless ids.is_a?(Array) && ids.length.between?(1,500) && ids.uniq==ids && ids.all? { |id| id.is_a?(String) }
      ids.map do |id|
        node=snapshot[:index][id]
        raise ExportError,'La pieza ya no está en el modelo. Esperá a que se actualice y volvé a intentar.' unless node && node['role']=='piece'
        node
      end
    end
    def request(data)
      raise ExportError,'Pedido de cantos inválido.' unless data.is_a?(Hash) && %w[all unique].include?(data['scope']) && data['targets'].is_a?(Array) && !data['targets'].empty?
      targets=data['targets']
      raise ExportError,'Pedido de cantos inválido.' unless (data['scope']=='all' || targets.length==1) && targets.all? { |target| target.is_a?(Hash) && target['sides'].is_a?(Array) && target['sides'].length.between?(1,4) && target['sides'].all? { |side| side?(side) } && target['sides'].map { |side| side.values_at('axis','bound') }.uniq.length==target['sides'].length }
      [targets,data['scope']]
    end
    def side?(side)
      side.is_a?(Hash) && [0,1,2].include?(side['axis']) && %w[min max].include?(side['bound']) && side.key?('catalogId') && (side['catalogId'].nil? || (side['catalogId'].is_a?(String) && !side['catalogId'].empty?))
    end
  end

  # 0.8.56 · «Cambiar por otro…»: una placa por otra placa (o un canto por otro canto) en toda la obra o en los muebles
  # elegidos. La placa de cada pieza la dicen sus caras grandes (NativePaint#boards, la regla de Maderera y Piezas) y se
  # compara por ficha, no por material. En esas piezas cambia todo lado que muestre la placa vieja: el pintado y el que la
  # hereda del grupo, que queda pintado en la pieza como hace el pincel (el grupo no se toca). Los cantos quedan, salvo los
  # que la persona pida cambiar en `edges`.
  # Las caras viven en la definición: se pinta una vez para todas las copias, y solo si todas cambian. Lo que no se puede
  # cambiar vuelve en `skipped` con su motivo. #preview no escribe; #apply instala lo que falte y pinta en una operación.
  class MaterialChange
    OPERATION='Cambiar material Planos Santo'.freeze
    MAX_NAMES=100
    LOCKED='Bloqueadas en SketchUp: desbloquealas para cambiarlas.'.freeze
    LOCKED_COPY='Comparten componente con una copia bloqueada en SketchUp.'.freeze
    COPIES='Comparten componente con copias que muestran otro material: hacelas únicas en SketchUp o pintalas con el pincel.'.freeze
    OUTSIDE='Comparten componente con copias que no están en ningún mueble del modelo. En SketchUp, usá Ventana › Información del modelo › Estadísticas › Purgar lo no utilizado.'.freeze
    TWO='Sus caras grandes muestran dos placas distintas: pintalas con el pincel.'.freeze
    OTHER='Su placa es otra: tienen este material solo en caras chicas o en el dorso.'.freeze
    MIXED='Tienen piezas adentro y caras sueltas: agrupá esas caras.'.freeze
    LOOSE='Caras sueltas, fuera de todo mueble: agrupalas para que sean una pieza.'.freeze
    # Reemplaza a la placa nueva mientras no está instalada: alcanza para saber si la posición de la textura se conserva.
    Stand=Struct.new(:texture)

    def initialize(model,catalog:,directory: nil)
      @model=model;@catalog=catalog;@directory=directory || MaterialPolicy.directory(catalog)
      @smart=SmartPaint.new(model,catalog:catalog);@native=@smart.native
      @grain=PieceGrain.new(model,catalog:catalog);@manager=NameManager.new(model)
    end
    def cancel;@draft=nil;{'cancelled'=>true};end

    # data: fromId, toId (sin él, solo cuenta dónde está), edges {canto actual => ficha nueva}, roots (ids de muebles o nil).
    def preview(data)
      @draft=nil;current=plan(data)
      return current[:public] unless current[:to] && current[:ops].any?
      token=SecureRandom.hex(24);@draft={data:JSON.parse(JSON.generate(data)),stamp:current[:stamp],token:token}
      current[:public].merge('token'=>token)
    end

    def apply(data)
      draft=@draft;@draft=nil
      raise ExportError,'Revisá de nuevo el cambio antes de aplicarlo.' unless draft && data.is_a?(Hash) && data['token']==draft[:token] && data['confirmed']==true
      current=plan(draft[:data])
      raise ExportError,'El modelo o la biblioteca cambiaron desde que lo revisaste. Volvé a revisarlo; no se cambió nada.' unless current[:stamp]==draft[:stamp]
      before=@model.materials.to_a.length
      materials.within(current[:ops].map { |op| op[:to] },OPERATION) { |ready| paint(current[:ops],ready) }
      current[:public].merge('changed'=>true,'installed'=>@model.materials.to_a.length>before)
    end

    private

    def materials;PaintMaterials.new(@model,catalog:@catalog,directory:@directory);end

    # Dentro de la operación. Primero se leen todas las posiciones: pintar una cara borra la que tenía.
    def paint(ops,ready)
      ops=ops.map do |op|
        material=ready.fetch(op[:to]);full=op.merge(material:material)
        next full unless material.texture
        next full.merge(textureMapping:@smart.texture_mapping(full)) if op[:keep]
        next full unless op[:orient]
        full.merge(grainMapping:Grain.mapping(op[:face],material,op[:orient][:scales],op[:orient][:axis],front:op[:side]=='front',mirrored:op[:orient][:mirrored]))
      end
      ops.each do |op|
        op[:side]=='front' ? op[:face].material=op[:material] : op[:face].back_material=op[:material]
        raise ExportError,'SketchUp no aceptó el material de una cara; no se cambió nada.' unless @smart.unchanged?(op)
        @smart.restore_texture(op)
        Grain.apply_mapping(op[:face],op[:material],op[:grainMapping],op[:side]=='front')
      end
      true
    end

    def ficha(items,id,kind=nil)
      item=id.is_a?(String) && items[id]
      raise ExportError,'La ficha del material ya no existe en la biblioteca.' unless item
      raise ExportError,"«#{item['name']}» no está clasificada como placa ni canto." unless %w[sheet edge].include?(item['kind'])
      raise ExportError,kind=='sheet' ? 'Una placa se cambia por otra placa.' : 'Un canto se cambia por otro canto.' if kind && item['kind']!=kind
      item
    end

    def request(data,items)
      raise ExportError,'Elegí el material que se cambia y el nuevo.' unless data.is_a?(Hash)
      from=ficha(items,data['fromId']);to=data['toId'] ? ficha(items,data['toId'],from['kind']) : nil
      raise ExportError,'Elegí un material distinto del actual.' if to && to['id']==from['id']
      edges=data['edges'] || {}
      raise ExportError,'Los cantos elegidos no son válidos.' unless edges.is_a?(Hash) && edges.all? { |old,new| old.is_a?(String) && new.is_a?(String) && old!=new } && (edges.empty? || from['kind']=='sheet')
      edges.each_value { |id| ficha(items,id,'edge') }
      roots=data['roots']
      raise ExportError,'Elegí al menos un mueble.' unless roots.nil? || (roots.is_a?(Array) && !roots.empty? && roots.all? { |id| id.is_a?(String) })
      [from,to,edges,roots]
    end

    # Un nombre para cada material: su ficha de placa o de canto; un canto sin ficha, su propio material; nada para el resto.
    def ref(material)
      return nil unless material
      @refs.fetch(material.entityID) do
        binding=MaterialResolver.observe_binding(material)['binding']
        edge=@native.edge_material?(material)
        @refs[material.entityID]=binding && binding['kind']==(edge ? 'edge' : 'sheet') ? [binding['kind'],binding['catalogId']] : (edge ? ['edge',"material:#{material.entityID}"] : nil)
      end
    end
    def edge?(material);(ref(material) || [])[0]=='edge';end

    # [cara, lado] que muestran `id`. Una cara con canto de un lado no se pinta del otro: taparía el canto heredado.
    def sides(faces,base,id,kind)
      faces.flat_map do |face|
        own=[face.material,face.back_material];held=kind=='sheet' && own.any? { |material| edge?(material) }
        %w[front back].each_with_index.filter_map do |side,index|
          [face,side] if own[index] ? ref(own[index])==[kind,id] : !held && ref(base)==[kind,id]
        end
      end
    end

    # Placas a la vista y espesor físico de una aparición. Copias con la misma escala y la misma herencia dan lo mismo.
    def look(node,base,key)
      scales=Grain.scales(@native.world(node['_parents']+[node['_entity']]).to_a).map { |scale| scale.round(6) }
      @looks[[key,scales,base&.entityID]] ||= begin
        broad=@native.broad_faces(node,base)
        sizes=@native.physical_sizes(node,@native.geometry(node)['localBounds'])
        axis=broad.any? ? Grain.face_axis(broad.first) : nil
        {boards:@native.boards(node,base,{},broad).map { |material| ref(material) },broad:broad,thickness:axis ? sizes[axis] : sizes.min}
      end
    end

    def plan(data)
      @refs={};@looks={}
      catalog=@catalog.read;items=catalog['items'].to_h { |item| [item['id'],item] }
      from,to,edges,roots=request(data,items);kind=from['kind']
      ready=target_materials([to && to['id'],*edges.values].compact)
      snapshot=@manager.inventory;names=snapshot[:roots].to_h { |root| [root['id'],root['displayName']] }
      raise ExportError,'Uno de los muebles elegidos ya no está en el modelo. Volvé a revisarlo.' if roots && !(roots-names.keys).empty?
      chosen=(roots || names.keys).to_h { |id| [id,true] }
      result={ops:[],pieces:[],skipped:[],edges:{},furniture:Hash.new(0),thickness:Hash.new { |hash,size| hash[size]=[] },narrow:Hash.new { |hash,id| hash[id]=[] },turned:[]}
      loose=sides(@model.entities.select { |entity| entity.is_a?(Sketchup::Face) },nil,from['id'],kind).map(&:first).uniq.length
      result[:skipped] << [LOOSE,[{'id'=>'','name'=>loose==1 ? '1 cara' : "#{loose} caras",'furniture'=>''}]] if loose>0 && roots.nil?
      groups=snapshot[:index].values.select { |node| %w[piece mixed].include?(node['role']) }.group_by { |node| @manager.definition_key(node['_entity'].definition) }
      groups.each { |key,nodes| definition(key,nodes,from,to,edges,items,ready,snapshot,chosen,names,result) }
      open_result(result,from,to,edges,items,names,snapshot,catalog)
    end

    # Los materiales nuevos que ya están en el modelo; uno que no se puede pintar frena acá, antes de contar nada.
    def target_materials(ids)
      ids.uniq.to_h do |id|
        state=materials.state(id)
        raise ExportError,state ? state['message'] : 'La ficha del material ya no existe en la biblioteca.' unless state && PaintMaterials::PAINT_STATES.include?(state['state'])
        [id,state['materialId'] && @model.materials.to_a.find { |material| material.entityID.to_s==state['materialId'] }]
      end
    end

    def definition(key,nodes,from,to,edges,items,ready,snapshot,chosen,names,result)
      kind=from['kind'];faces=@native.faces(nodes.first)
      rows=nodes.map do |node|
        base=@smart.inherited(node);found=sides(faces,base,from['id'],kind)
        next {node:node,state:nil} if found.empty?
        next {node:node,state:MIXED} if node['role']=='mixed'
        begin
          seen=look(node,base,key)
        rescue ExportError => error
          next {node:node,state:error.message}
        end
        state=kind=='edge' || seen[:boards]==[[kind,from['id']]] ? :yes : seen[:boards].include?([kind,from['id']]) ? TWO : OTHER
        {node:node,base:base,sides:found,seen:seen,state:state}
      end
      yes=rows.select { |row| row[:state]==:yes }
      yes.each { |row| result[:furniture][root(row[:node])]+=1 }
      inside=lambda { |row| chosen.key?(root(row[:node])) }
      skip=lambda { |reason,list| result[:skipped] << [reason,list.map { |row| named(row[:node],names) }] unless list.empty? }
      rows.select(&inside).select { |row| row[:state].is_a?(String) }.group_by { |row| row[:state] }.each { |reason,list| skip.call(reason,list) }
      mine=yes.select(&inside)
      return if mine.empty?
      locked=lambda { |row| (row[:node]['_parents']+[row[:node]['_entity']]).any? { |entity| @manager.locked?(entity) } }
      if mine.any?(&locked)
        skip.call(LOCKED,mine.select(&locked))
        return skip.call(LOCKED_COPY,mine.reject(&locked))
      end
      left=rows.reject(&inside)
      unless left.empty?
        others=left.map { |row| names[root(row[:node])] }.uniq
        return skip.call("Son el mismo componente que hay en #{others.first(2).map { |name| "«#{name}»" }.join(' y ')}#{others.length>2 ? " y #{others.length-2} más" : ''}, que no elegiste.",mine)
      end
      return skip.call(LOCKED_COPY,mine) if rows.any?(&locked)
      same=lambda { |list| list.map { |face,side| [face.object_id,side] } }
      return skip.call(COPIES,mine) unless yes.length==rows.length && rows.map { |row| same.call(row[:sides]) }.uniq.length==1
      return skip.call(OUTSIDE,mine) if outside?(nodes,snapshot)
      bands=kind=='sheet' ? bands(faces,rows) : {}
      return skip.call(COPIES,mine) if bands.any? { |id,found| edges.key?(id) && found.nil? }
      ops=[[from,to,mine.first[:sides]],*edges.filter_map { |old,new| bands[old] && [items[old],items[new],bands[old]] }].flat_map do |old,new,found|
        new ? found.map { |face,side| {face:face,side:side,node:mine.first[:node],from:old,to:new['id']} } : []
      end
      begin
        textures(ops,items,ready,rows,result)
      rescue ExportError => error
        return skip.call(error.message,mine)
      end
      result[:ops].concat(ops)
      mine.each do |row|
        result[:pieces] << row[:node];size=row[:seen][:thickness]
        result[:thickness][size.round(1)] << row[:node] if kind=='sheet' && to && !CatalogStore.in_list?(CatalogStore.thicknesses_of(to),size)
        bands.each_key { |id| (result[:edges][id] ||= []) << row[:node] }
        [kind=='edge' && to ? to['id'] : nil,*edges.values_at(*bands.keys)].compact.uniq.each do |id|
          widths=CatalogStore.widths_of(items[id])
          result[:narrow][id] << row[:node] if widths.any? && widths.none? { |width| width+0.1>=size }
        end
      end
    end

    # Los cantos que tienen estas piezas: canto => sus lados, o nil si no son los mismos en todas las copias.
    def bands(faces,rows)
      ids=rows.flat_map { |row| [*faces.flat_map { |face| [face.material,face.back_material] },row[:base]] }.uniq.filter_map { |material| ref(material) if edge?(material) }.uniq.map(&:last)
      ids.each_with_object({}) do |id,found|
        lists=rows.map { |row| sides(faces,row[:base],id,'edge') }.uniq { |list| list.map { |face,side| [face.object_id,side] } }
        found[id]=lists.length==1 ? lists.first : nil if lists.any?(&:any?)
      end
    end

    # Mismo criterio que el pincel: la posición de una textura se conserva y una textura proyectada no se toca. Además, si
    # la placa nueva tiene veta y la vieja no la mostraba, se acomoda a la veta de la pieza, como «Girar veta» en Piezas.
    def textures(ops,items,ready,rows,result)
      broad=rows.first[:seen][:broad];placed=nil;turned=false
      ops.each do |op|
        dest=ready[op[:to]];new=items[op[:to]];front=op[:side]=='front'
        next if dest && !dest.texture
        source=(front ? op[:face].material : op[:face].back_material) || @smart.inherited(op[:node])
        strict=broad.include?(op[:face]) || new['kind']=='edge'
        begin
          if source.texture && op[:face].respond_to?(:texture_projected?) && op[:face].texture_projected?(front)
            raise ExportError,'Tienen la textura proyectada: quitá la proyección en SketchUp (clic derecho › Textura).'
          end
          kept=source.texture && op[:from] && op[:from]['grain']==true && op[:face].respond_to?(:texture_positioned?) && op[:face].texture_positioned?(front)
          if new['kind']=='sheet' && new['grain']==true && !kept
            placed ||= rows.map { |row| @grain.placement(row[:node]) }
            axis=Grain.face_axis(op[:face])
            if placed.all? && axis
              if placed.map { |one| one[:axis] }.uniq.length>1
                turned=true
              elsif axis!=placed.first[:axis]
                op[:orient]=@grain.same_placement?(placed) ? placed.first : placed.first.merge(scales:[1.0,1.0,1.0])
                next
              end
            end
          end
          op[:keep]=!@smart.texture_mapping(op.merge(material:dest || Stand.new(source.texture))).nil? if source.texture
        rescue ExportError
          raise if strict
        end
      end
      result[:turned] << rows.first[:node] if turned
    end

    # Copias en definiciones sin colocar: no se ven en el modelo y también cambiarían.
    def outside?(nodes,snapshot)
      nodes.flat_map { |node| node['_parents']+[node['_entity']] }.map(&:definition).uniq.any? do |definition|
        definition.respond_to?(:instances) && definition.instances.any? { |entity| @manager.valid?(entity) && !snapshot[:occurrences].key?(entity.persistent_id.to_s) }
      end
    end

    def root(node);node['id'].split('/',2).first;end
    def named(node,names);{'id'=>node['id'],'name'=>node['displayName'],'furniture'=>node['_parents'].empty? ? '' : names[root(node)]};end
    def hidden?(node)
      (node['_parents']+[node['_entity']]).any? { |entity| entity.hidden? || (entity.layer && !entity.layer.visible?) }
    end
    def mm(value);(value==value.to_i ? value.to_i.to_s : value.to_s).tr('.',',');end
    def count(number);number==1 ? '1 pieza' : "#{number} piezas";end

    def warnings(result,from,to,edges,items)
      return [] unless to
      list=result[:thickness].sort.map do |size,nodes|
        sizes=CatalogStore.thicknesses_of(to)
        "#{count(nodes.length)} #{nodes.length==1 ? 'mide' : 'miden'} #{mm(size)} mm y #{sizes.empty? ? "«#{to['name']}» no tiene espesores cargados" : "«#{to['name']}» viene en #{sizes.map { |value| mm(value) }.join(', ')} mm"}. Las medidas del modelo no cambian."
      end
      list+=result[:narrow].map { |id,nodes| "«#{items[id]['name']}» es más angosto que el espesor de #{count(nodes.length)}." }
      swaps=(from['kind']=='edge' ? {from['id']=>to['id']} : edges.select { |old,_| result[:edges].key?(old) }).map { |old,new| [items[old],items[new]] }
      swaps.each do |old,new|
        next unless old && old['thicknessMm'].is_a?(Numeric) && new['thicknessMm'].is_a?(Numeric) && (old['thicknessMm']-new['thicknessMm']).abs>0.001
        list << "«#{new['name']}» tiene #{mm(new['thicknessMm'])} mm de espesor y «#{old['name']}», #{mm(old['thicknessMm'])} mm."
      end
      hidden=result[:pieces].count { |node| hidden?(node) }
      list << "#{count(hidden)} #{hidden==1 ? 'está oculta' : 'están ocultas'} en SketchUp y también #{hidden==1 ? 'cambia' : 'cambian'}." if hidden>0
      result[:turned].each { |node| list << "«#{node['displayName']}»: sus copias llevan la veta para lados distintos. Revisala en Piezas." }
      list
    end

    def open_result(result,from,to,edges,items,names,snapshot,catalog)
      pieces=result[:pieces];per=pieces.map { |node| root(node) }.tally
      skipped=result[:skipped].group_by(&:first).map { |reason,rows| list=rows.flat_map(&:last);{'reason'=>reason,'count'=>list.length,'pieces'=>list.first(MAX_NAMES)} }
      public={'from'=>from.slice('id','name','kind'),'to'=>to && to.slice('id','name','kind'),'pieceCount'=>pieces.length,'furnitureCount'=>per.length,
              'furniture'=>names.filter_map { |id,name| {'id'=>id,'name'=>name,'pieces'=>result[:furniture][id],'changing'=>per[id].to_i} if result[:furniture].key?(id) },
              'edges'=>result[:edges].map { |id,nodes| {'id'=>id,'name'=>items[id] ? items[id]['name'] : edge_name(id),'pieces'=>nodes.length} }.sort_by { |row| [-row['pieces'],row['name']] },
              'skipped'=>skipped.sort_by { |row| [-row['count'],row['reason']] },'skippedCount'=>skipped.sum { |row| row['count'] },
              'warnings'=>warnings(result,from,to,edges,items)}
      bindings=@model.materials.to_a.map { |material| [material.entityID,MaterialResolver.observe_binding(material)] }
      stamp=Digest::SHA256.hexdigest(JSON.generate([snapshot[:signature],catalog,bindings,public,result[:ops].map { |op| [op[:node]['id'],@native.face_id(op[:face]),op[:side],op[:to],op[:keep],op[:orient]] }]))
      {ops:result[:ops],to:to,stamp:stamp,public:public}
    end

    # Un canto sin ficha en esta biblioteca: el nombre que tiene en el modelo.
    def edge_name(id)
      found=@model.materials.to_a.find { |material| (ref(material) || [])[1]==id }
      found ? found.display_name.to_s : 'Canto sin ficha'
    end
  end
end
