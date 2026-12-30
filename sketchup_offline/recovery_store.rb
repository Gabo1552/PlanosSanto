# frozen_string_literal: true
require 'json'
require 'digest'
require 'time'
require 'fileutils'
require 'securerandom'
require_relative 'catalog_store'

module PlanosSanto
  # 0.8.69 «No perder trabajo»: copia de lo editado en la ventana que todavía no está en el SKP. Queda en la carpeta de datos
  # de esta computadora; nunca escribe en el modelo. Si SketchUp se cierra, al abrir el mismo archivo la ventana la vuelve a
  # aplicar por ids, como «Actualizar y conservar cambios». Cada modelo (clave) tiene hasta cuatro archivos:
  #   cambios  · lo editado y sin guardar.
  #   guia     · lo guardado en el modelo abierto que todavía no llegó al SKP.
  #   anterior · cambios de antes de una guía más nueva o (0.8.72, 'changed') de muebles que ya no miden igual: esperan que el
  #              operador decida, y mientras tanto lo nuevo se copia aparte.
  #   resto    · la copia completa cuando este archivo no tenía todos sus muebles: solo se ofrece en otro (el autoguardado).
  class RecoveryStore
    FOLDER='recuperacion'
    VERSION=1
    LIMIT=8*1024*1024
    KEEP_DAYS=60
    MAX_FILES=60
    SLOTS=%w[cambios guia anterior resto].freeze
    # Identifica este SketchUp: lo guardado en el modelo y todavía no en el archivo sigue vivo mientras no se cierre.
    TOKEN=SecureRandom.hex(8)

    # 0.9.1: qué guía es, además de su número: en dos computadoras puede haber dos guías distintas con el mismo.
    def self.stamp(guide);Digest::SHA256.hexdigest(JSON.generate([guide['workCode'],guide['furniture']]))[0,32];end

    # id de cada pieza => medidas en décimas de mm. Los ids se repiten entre modelos: con las medidas se reconoce el mueble.
    def self.sizes(roots)
      sizes={}
      Exporter.each_node(roots) do |node|
        box=node['mesh'] && node.dig('metadata','localBounds')
        sizes[node['id']]=box ? box['max'].zip(box['min']).map { |a,b| ((a-b)*10).round } : [] if node['mesh']
      end
      sizes
    end

    def initialize(directory:,token: TOKEN)
      @folder=File.join(LocalFiles.utf8(directory),FOLDER);@token=token
    end

    # Devuelve cuándo se escribió. `base` (0.9.1): la guía del modelo en ese momento (stamp).
    def keep(key:,path:,name:,revision:,furniture:,sizes:,work_code: nil,slot: 'cambios',base: nil,now: Time.now)
      raise ExportError,'La copia no tiene muebles.' unless revision.is_a?(Integer) && revision>=0 && entries?(furniture)
      old=read(key,slot);ids=furniture.flat_map { |f| f['pieces'].map { |piece| piece['id'] } }
      # 0.8.72: lo editado en un mueble que salió del modelo sigue en la copia, con las medidas que tenía.
      sizes=old['sizes'].merge(sizes) if old
      copy={'key'=>key,'path'=>path,'name'=>name.to_s[0,200],'at'=>now.iso8601,'revision'=>revision,'session'=>@token,'workCode'=>work_code,
            'furniture'=>furniture,'sizes'=>sizes.slice(*ids),
            # 0.9.1: «No son de este archivo» se contestó por lo que había; lo que se edite después se vuelve a ofrecer.
            'base'=>base,'declined'=>old && old['furniture']==furniture ? Array(old['declined']) : []}
      write(copy,key,slot);prune(now)
      copy['at']
    end

    # «Descartar»: lo guardado en el modelo abierto por este SketchUp no se toca; lo que volvió de otro, sí.
    def drop(key)
      remove(key,'cambios');guide=read(key,'guia')
      remove(key,'guia') unless guide && guide['session']==@token
      true
    end
    # La guía llegó al SKP. Lo que espera respuesta sigue esperando.
    def saved(key);%w[cambios guia].each { |slot| remove(key,slot) };true;end
    def remove(key,slot);FileUtils.rm_f(file(key,slot));end

    # El modelo cambió de archivo con la copia todavía pendiente («Guardar como»): va con él.
    def move(from,to,path,name)
      return if from==to
      SLOTS.each do |slot|
        copy=read(from,slot) or next
        write(copy.merge('key'=>to,'path'=>path,'name'=>name),to,slot);remove(from,slot)
      end
    end

    # Lo que falta en el modelo que se abrió, o nil. kind: own (de este archivo, sigue a la guía que tiene) · changed (igual,
    # pero ningún mueble mide lo mismo o alguno cambió) · older (de este archivo, pero la guía se guardó después) · other
    # (los mismos muebles en otro archivo: AutoSave_, recuperado, copia) · absent (0.8.72: de este archivo, que no tiene ninguno de
    # sus muebles: solo se avisa). Solo «own» vuelve sin preguntar.
    # 0.9.1: `stamp`, la guía que tiene el archivo. Sin él (o en una copia de antes) decide solo el número.
    def find(key:,path:,roots:,sizes:,revision:,stamp: nil)
      adopt(key,sizes) if path.empty?
      guide=read(key,'guia')
      if guide && guide['session']==@token then guide=nil
      elsif guide && revision>=guide['revision'] && !another?(guide,stamp) # Llegó al archivo.
        remove(key,'guia');guide=nil
      end
      edits=read(key,'cambios')
      # 0.9.1: el archivo tiene otra guía con ese número o uno mayor (se guardó en otra computadora): se pregunta.
      lost=guide && revision>=guide['revision']
      if lost || (edits && !guide && (revision>edits['revision'] || (revision==edits['revision'] && another?(edits,stamp))))
        prior=[guide,edits].compact.reject { |copy| copy['used'] };write(whole(prior),key,'anterior') unless prior.empty?
        %w[cambios guia].each { |slot| remove(key,slot) if slot=='cambios' || lost };guide=edits=nil
      end
      # Los muebles pueden haber vuelto a medir lo mismo.
      if !edits && !guide && (prior=read(key,'anterior')) && prior['changed'] && revision<=prior['revision']
        edits=prior.reject { |name,_| name=='changed' };write(edits,key,'cambios');remove(key,'anterior')
      end
      mine=[guide,edits].compact
      if (own=offer(mine,'own',roots))
        write(whole(mine),key,'resto') if own['missing']>0
        return own if own['furniture'].all? { |f| mine.any? { |copy| measures?(f,copy,sizes) } }
        write(whole(mine).merge('changed'=>true),key,'anterior');%w[cambios guia].each { |slot| remove(key,slot) }
        return own.merge('kind'=>'changed')
      end
      # 0.8.72: ninguno de sus muebles está acá (el SKP es de antes de dibujarlos): esperan al autoguardado.
      # 'parts' dice qué copias son las del aviso: «Descartar» no toca lo que se edite después.
      write(whole(mine).merge('parts'=>mine.map { |copy| copy['at'] }),key,'resto') unless mine.empty?
      older=(prior=read(key,'anterior')) && offer([prior],prior['changed'] ? 'changed' : 'older',roots) and return older
      found=all.select do |copy|
        copy['key']!=key && (copy['slot']!='anterior' || copy['changed']) && !copy['used'] && !(copy['slot']=='guia' && copy['session']==@token) && revision<=copy['revision'] &&
          !Array(copy['declined']).include?(key) && related?(copy['path'],path) && same?(copy,sizes)
      end
      best=found.max_by { |copy| copy['at'] } or return absent(mine)
      offer(%w[resto anterior guia cambios].map { |slot| found.find { |copy| copy['key']==best['key'] && copy['slot']==slot } }.compact,'other',roots)
    end

    # «Recuperar» en la ventana. La de otro archivo queda para el suyo y no se ofrece en ningún otro.
    # `roots` (0.9.1): lo que hay en este modelo.
    def take(from,kind,key,path,name,roots=nil)
      return (answered(key,roots) if %w[older changed].include?(kind)) if from==key
      copies=SLOTS.map { |slot| [slot,read(from,slot)] }.select(&:last)
      return if copies.empty?
      return move(from,key,path,name) if copies.first.last['path'].empty?
      copies.each { |slot,copy| slot=='resto' ? remove(from,slot) : write(copy.merge('used'=>true),from,slot) }
    end
    # «Descartar» o «No son de este archivo» sin haberla traído.
    def decline(from,kind,key,roots=nil)
      if from!=key
        SLOTS.each { |slot| (copy=read(from,slot)) && write(copy.merge('declined'=>(Array(copy['declined'])+[key]).uniq.last(20)),from,slot) }
      elsif %w[older changed].include?(kind) then answered(key,roots)
      elsif kind=='absent'
        parts=Array((read(key,'resto') || {})['parts'])
        %w[cambios guia].each { |slot| (copy=read(key,slot)) && parts.include?(copy['at']) && remove(key,slot) }
        remove(key,'resto')
      else drop(key)
      end
      true
    end

    private

    def another?(copy,stamp);!!(copy['base'] && stamp && copy['base']!=stamp);end
    # 0.9.1: contestado el aviso, los muebles que este archivo no tiene siguen esperando al autoguardado.
    def answered(key,roots)
      prior=read(key,'anterior');remove(key,'anterior')
      left=prior && roots ? prior['furniture'].reject { |f| roots.include?(f['id']) } : []
      return if left.empty?
      left=prior.reject { |name,_| name=='changed' }.merge('furniture'=>left,'sizes'=>prior['sizes'].slice(*left.flat_map { |f| f['pieces'].map { |piece| piece['id'] } }))
      write(whole([read(key,'resto'),left].compact.sort_by { |copy| copy['at'] }),key,'resto')
    end
    def file(key,slot);File.join(@folder,"#{Digest::SHA256.hexdigest(key)[0,32]}-#{slot}.json");end
    def files;Dir.children(@folder).select { |name| name.end_with?('.json') }.map { |name| File.join(@folder,name) };rescue SystemCallError;[];end
    def all;files.map { |target| (copy=parse(target)) && copy.merge('slot'=>File.basename(target,'.json').split('-').last) }.compact;end
    def entries?(list)
      list.is_a?(Array) && !list.empty? && list.length<=GuideStore::MAX_FURNITURE &&
        list.all? { |f| f.is_a?(Hash) && f['id'].is_a?(String) && f['pieces'].is_a?(Array) && f['pieces'].all? { |piece| piece.is_a?(Hash) } && f['notes'].is_a?(Array) }
    end
    def write(copy,key,slot)
      body=JSON.generate(copy)
      raise ExportError,'La copia supera 8 MB.' if body.bytesize>LIMIT
      FileUtils.mkdir_p(@folder)
      LocalFiles.write_atomic(JSON.generate('version'=>VERSION,'hash'=>Digest::SHA256.hexdigest(body),'body'=>body),file(key,slot),'.json')
    end

    # Una copia cortada, tocada a mano o de otra versión no se usa.
    def read(key,slot);parse(file(key,slot));end
    def parse(target)
      return nil unless File.file?(target) && File.size(target)<=LIMIT*2
      wrap=JSON.parse(File.binread(target).force_encoding(Encoding::UTF_8))
      return nil unless wrap.is_a?(Hash) && wrap['version']==VERSION && wrap['body'].is_a?(String) && Digest::SHA256.hexdigest(wrap['body'])==wrap['hash']
      copy=JSON.parse(wrap['body'])
      copy if copy.is_a?(Hash) && %w[key path at].all? { |name| copy[name].is_a?(String) } && copy['revision'].is_a?(Integer) && copy['sizes'].is_a?(Hash) && entries?(copy['furniture'])
    rescue JSON::ParserError,SystemCallError,EncodingError
      nil
    end

    # Un modelo sin guardar no tiene ruta: su copia se busca por las piezas y pasa a la clave de esta vez.
    def adopt(key,sizes)
      return if SLOTS.any? { |slot| File.file?(file(key,slot)) }
      found=all.select { |copy| copy['path'].empty? && same?(copy,sizes) }.max_by { |copy| copy['at'] }
      move(found['key'],key,'',found['name']) if found
    end
    def same?(copy,sizes)
      ids=copy['sizes']
      !ids.empty? && ids.count { |id,size| sizes[id]==size }*10>=ids.length*8
    end
    def related?(left,right)
      return true if left.empty? || right.empty?
      a,b=[left,right].map { |path| File.basename(path,'.skp') }
      a.include?(b) || b.include?(a)
    end
    # Al menos una pieza mide lo mismo: en un archivo viejo, un mueble dibujado después puede haber tomado ese id.
    def measures?(furniture,copy,sizes)
      mine=copy['sizes'].slice(*furniture['pieces'].map { |piece| piece['id'] })
      mine.empty? ? copy['furniture'].include?(furniture) : mine.any? { |id,size| sizes[id]==size }
    end
    # Las copias llegan de la más vieja a la más nueva: manda la última. Un mueble y otro que lo contiene no van juntos.
    def merge(copies)
      copies.reverse.flat_map { |copy| copy['furniture'] }.each_with_object([]) do |f,list|
        list << f unless list.any? { |other| other['id']==f['id'] || other['id'].start_with?("#{f['id']}/") || f['id'].start_with?("#{other['id']}/") }
      end
    end
    def whole(copies)
      copies.last.merge('furniture'=>merge(copies),'sizes'=>copies.map { |copy| copy['sizes'] }.reduce(:merge),'revision'=>copies.map { |copy| copy['revision'] }.max)
    end
    def offer(copies,kind,roots)
      return nil if copies.empty?
      last=whole(copies);furniture=last['furniture'].select { |f| roots.include?(f['id']) }
      return nil if furniture.empty?
      last.slice('path','name','at','workCode','revision').merge('from'=>last['key'],'kind'=>kind,'furniture'=>furniture,'missing'=>last['furniture'].length-furniture.length)
    end

    def absent(copies)
      return nil if copies.empty?
      last=whole(copies);last.slice('path','name','at','workCode','revision').merge('from'=>last['key'],'kind'=>'absent','furniture'=>[],'missing'=>last['furniture'].length)
    end

    def prune(now)
      rows=files.map { |name| [name,File.mtime(name)] }.sort_by { |_,time| time }.reverse
      rows.each_with_index { |(name,time),index| FileUtils.rm_f(name) if index>=MAX_FILES || now-time>KEEP_DAYS*86_400 }
    rescue SystemCallError
      nil
    end
  end
end
