# frozen_string_literal: true
require 'json'
require 'digest'
require 'fileutils'
require 'tmpdir'
require_relative 'release'
require_relative 'session'
require_relative 'workshop'
require_relative 'paint_materials'
require_relative 'photo_material'
require_relative 'smart_paint'
require_relative 'smart_paint_tool'
require_relative 'draw_component_tool'
require_relative 'piece_grain'
require_relative 'hardware_model'
require_relative 'hardware_brush_tool'
require_relative 'recovery_store'
require_relative 'model_watch'

module PlanosSanto
  # «Probar en este SketchUp» (0.8.52). Las pruebas del repositorio corren con dobles de la API; esto corre las mismas
  # funciones contra el SketchUp real del taller y deja un informe de texto para mandar.
  #
  # Reglas: solo en un modelo nuevo y vacío (sin guardar, con la figura de escala como mucho); nunca abre, cierra ni
  # guarda un modelo; usa una biblioteca de materiales temporal, nunca la del taller; al terminar borra lo que dibujó.
  # El informe no lleva rutas, nombre de usuario ni datos de la biblioteca.
  #
  # Cada comprobación es una lista de pasos que corren de a uno con UI.start_timer: Deshacer y los observadores de
  # SketchUp trabajan entre un paso y otro. Un paso que devuelve :again se repite hasta PATIENCE segundos.
  class SelfTest
    class Failure < StandardError; end
    class Skip < StandardError; end

    TITLE='Planos Santo · Probar en este SketchUp'
    MM=1/25.4
    PAUSE=0.15
    PATIENCE=4.0
    OPERATION='Prueba de Planos Santo'
    DICTIONARIES=[GuideStore::DICTIONARY,HardwareModel::DICTIONARY,Workshop::DICT,ProjectMaterials::DICTIONARY].freeze
    # El mueble de prueba queda lejos del origen, donde las plantillas ponen la figura de escala.
    ORIGIN=[5000.0,5000.0,0.0].freeze
    FURNITURE='Mueble de prueba'
    # 0.8.72: dos muebles para lo nuevo desde la 0.8.67. [clave, nombre, medidas, posición], en mm.
    LIFT_FURNITURE='Alacena de prueba'
    LIFT_PIECES=[
      ['pata1','Pata 100 mm',[40.0,40.0,100.0],[40.0,40.0,0.0]],['pata2','Pata 100 mm',[40.0,40.0,100.0],[820.0,40.0,0.0]],
      ['pata3','Pata 100 mm',[40.0,40.0,100.0],[40.0,480.0,0.0]],['pata4','Pata 100 mm',[40.0,40.0,100.0],[820.0,480.0,0.0]],
      ['piso','Piso',[900.0,560.0,18.0],[0.0,0.0,100.0]],['techo','Techo',[900.0,560.0,18.0],[0.0,0.0,802.0]],
      ['izq','Lateral',[18.0,560.0,684.0],[0.0,0.0,118.0]],['der','Lateral',[18.0,560.0,684.0],[882.0,0.0,118.0]],
      ['barral','Barral',[864.0,25.0,25.0],[18.0,268.0,300.0]],['puerta','Puerta',[896.0,18.0,400.0],[2.0,-18.0,418.0]]
    ].freeze
    SLIDING_FURNITURE='Placard de prueba'
    SLIDING_PIECES=[
      ['piso2','Piso',[900.0,560.0,18.0],[0.0,0.0,0.0]],['techo2','Techo',[900.0,560.0,18.0],[0.0,0.0,718.0]],
      ['izq2','Lateral',[18.0,560.0,700.0],[0.0,0.0,18.0]],['der2','Lateral',[18.0,560.0,700.0],[882.0,0.0,18.0]],
      ['estante2','Estante',[864.0,500.0,18.0],[18.0,60.0,350.0]],
      ['hoja1','Puerta corrediza',[460.0,18.0,696.0],[18.0,2.0,20.0]],['hoja2','Puerta corrediza',[460.0,18.0,696.0],[422.0,24.0,20.0]]
    ].freeze
    # Contado a mano sobre esos dos muebles, con las cantidades de fábrica. De 50: 2 por unión en 4 uniones de la alacena y 6 del
    # placard. De 15: 4 por cada una de las 2 bisagras y los 2 pistones.
    EXPECTED_SCREWS={'50'=>20,'15'=>16}.freeze
    EXPECTED_BARS={'Barral 25 × 25 mm'=>[[864]],'Riel superior de corrediza'=>[[460,460]],'Riel inferior de corrediza'=>[[460,460]]}.freeze
    EXPECTED_FORCE=120
    # Abrir la ventana por primera vez puede tardar bastante más que un aviso de SketchUp.
    WINDOW_PATIENCE=20.0
    # id => [nombre, medidas de la caja en x, y, z (mm), posición dentro del mueble]. Los dos laterales son copias.
    PIECES={
      'left'=>['Lateral',[18.0,560.0,720.0],[0.0,0.0,0.0]],
      'right'=>['Lateral',[18.0,560.0,720.0],[582.0,0.0,0.0]],
      'shelf'=>['Estante',[564.0,540.0,18.0],[18.0,0.0,300.0]],
      'plinth'=>['Zócalo',[564.0,18.0,100.0],[18.0,40.0,0.0]]
    }.freeze
    # Lo que la maderera tiene que recibir de ese mueble con la placa con veta y un canto al frente (dirección -y) de
    # laterales y estante. Laterales: veta a lo alto (720) y canto en ese lado. Estante y zócalo: veta a lo largo.
    # cant, base, altura, detalle, rota, arriba, abajo, izquierda, derecha.
    EXPECTED_TXT=[
      %w[2 720 560 Lateral 0],
      %w[1 564 540 Estante 0],
      %w[1 564 100 Zócalo 0]
    ].freeze

    Check=Struct.new(:id,:title,:needs,:steps)
    Result=Struct.new(:id,:title,:status,:detail,:seconds,:notes)
    STATUS={'pass'=>'PASA','fail'=>'FALLA','skip'=>'NO SE PUDO PROBAR'}.freeze

    class << self
      attr_reader :running

      # Desde el menú. `blocked`: motivo del controlador para no empezar (ventana abierta, herramienta activa…).
      def launch(blocked: nil)
        return tell('La prueba ya está corriendo. Esperá el informe.') if @running
        model=Sketchup.active_model
        reason=blocked || block_reason(model)
        return tell(reason) if reason
        return nil unless accept?
        @running=new(model)
        @running.start { |test| @running=nil;deliver(test) }
        @running
      rescue StandardError => error
        @running=nil
        tell("No se pudo empezar la prueba (#{error.class}). No se tocó nada.")
      end

      NEW_MODEL='Abrí un modelo nuevo (Archivo > Nuevo) y volvé a elegir «Probar en este SketchUp».'
      # Solo un modelo recién creado: sin archivo, sin nada dibujado (salvo la figura de escala) y sin datos nuestros.
      def block_reason(model)
        return "No hay un modelo abierto. #{NEW_MODEL}" unless model
        return "La prueba dibuja y borra un mueble: no corre en un modelo guardado. #{NEW_MODEL}" unless model.path.to_s.empty?
        entities=model.entities.to_a
        figure=entities.length==1 && entities.first.is_a?(Sketchup::ComponentInstance) && !entities.first.is_a?(Sketchup::Group)
        return "Este modelo ya tiene algo dibujado. #{NEW_MODEL}" unless entities.empty? || figure
        open=model.respond_to?(:active_path) ? model.active_path.to_a : []
        return "Hay un grupo o componente abierto. #{NEW_MODEL}" unless open.empty?
        return "Este modelo ya tiene datos de Planos Santo. #{NEW_MODEL}" unless dictionaries(model).empty?
        nil
      end

      def dictionaries(model)
        found=model.respond_to?(:attribute_dictionaries) ? model.attribute_dictionaries : nil
        found ? found.map(&:name) & DICTIONARIES : []
      end

      private

      def accept?
        text="Va a dibujar un mueble de prueba en este modelo vacío, pintarlo, renombrarlo, deshacer y exportar un TXT. " \
          "Tarda alrededor de un minuto.\n\nNo usa ni cambia tu biblioteca de materiales. Al terminar borra lo que dibujó " \
          "y te pide dónde guardar el informe.\n\nMientras corre, no toques SketchUp."
        UI.messagebox(text,constant(:MB_OKCANCEL,1),TITLE)==constant(:IDOK,1)
      end

      def constant(name,fallback);Object.const_defined?(name) ? Object.const_get(name) : fallback;end
      def tell(text);UI.messagebox(text,constant(:MB_OK,0),TITLE);nil;end

      def deliver(test)
        report=test.report
        saved=save(report)
        ending=saved ? 'Mandame ese archivo.' : 'No se guardó el informe: quedó en la consola de Ruby (Extensiones > Desarrollador > Consola Ruby).'
        puts(report) unless saved
        UI.messagebox("#{test.summary}\n\n#{ending}\n\nCerrá este modelo sin guardar.",constant(:MB_MULTILINE,constant(:MB_OK,0)),TITLE)
      rescue StandardError => error
        puts(report.to_s)
        tell("La prueba terminó, pero no se pudo guardar el informe (#{error.message}). Quedó en la consola de Ruby.")
      end

      def save(report)
        name="prueba-planos-santo-#{Release::VERSION}-#{Time.now.strftime('%Y%m%d-%H%M')}.txt"
        chosen=UI.savepanel('Guardar el informe de la prueba',nil,name)
        return nil unless chosen
        target=LocalFiles.export_target(chosen,'.txt')
        return nil unless target
        # BOM: el Bloc de notas de cualquier Windows lo abre con los acentos bien.
        LocalFiles.write_atomic("\uFEFF#{report}".gsub(/\r?\n/,"\r\n").encode('UTF-8').b,target,'.txt')
      end
    end

    attr_reader :results

    def initialize(model,timers: UI,folder: __dir__)
      @model=model;@timers=timers;@folder=folder;@results=[];@notes=[];@info={}
    end

    def start(&done)
      @done=done;@started=clock
      @first_entities=@model.entities.to_a;@first_materials=@model.materials.to_a
      @first_definitions=@model.definitions.to_a;@first_layers=@model.layers.map(&:name)
      @directory=LocalFiles.utf8(Dir.mktmpdir('planos-santo-prueba-',LocalFiles.tmpdir))
      @library=File.join(@directory,'Biblioteca ñandú');FileUtils.mkdir_p(@library)
      @info=environment
      @queue=checks
      next_check
      self
    end

    def finished?;@finished==true;end

    # --- Motor -----------------------------------------------------------------------------------------------

    def next_check
      @check=@queue.shift
      return finish unless @check
      @steps=@check.steps.dup;@notes=[];@begun=clock;@waiting_since=nil
      missing=Array(@check.needs).reject { |id| passed?(id) }
      return record('skip',"Depende de «#{title_of(missing.first)}», que no pasó.") unless missing.empty?
      later { step }
    end

    def step
      raise Failure,CHANGED unless same_model?
      current=@steps.first
      return record('pass',nil) unless current
      if current.call==:again
        @waiting_since||=clock
        raise Failure,(@expected || 'SketchUp no respondió a tiempo.') if clock-@waiting_since>(@check.id=='window' ? WINDOW_PATIENCE : PATIENCE)
      else
        @steps.shift;@waiting_since=nil;@expected=nil
      end
      later { step }
    rescue Skip => reason
      record('skip',reason.message)
    rescue Failure => failure
      record('fail',failure.message)
    rescue StandardError,NotImplementedError => error
      record('fail',"#{error.class}: #{error.message}#{place(error)}")
    end

    def record(status,detail)
      @results << Result.new(@check.id,@check.title,status,detail && clean(detail),clock-@begun,@notes.map { |note| clean(note) })
      return stop(CHANGED) unless same_model?
      begin
        clear
      rescue StandardError => error
        return stop("No se pudo limpiar el modelo de prueba (#{error.class}: #{error.message}).")
      end
      later { next_check }
    end

    CHANGED='Se cambió, abrió o guardó un modelo durante la prueba: no se tocó nada más.'
    # En Windows, abrir otro archivo puede reusar el mismo objeto Model: también se mira que siga sin guardar y que lo que
    # había al empezar siga ahí. Sin eso, la limpieza podría borrar un modelo ajeno.
    def same_model?
      Sketchup.active_model.equal?(@model) && @model.path.to_s.empty? && @first_entities.all?(&:valid?)
    end

    def stop(reason)
      @queue.each { |check| @results << Result.new(check.id,check.title,'skip',clean(reason),0.0,[]) }
      @queue=[];finish
    end

    def finish
      close
    rescue StandardError => error
      @info['Limpieza final']=clean("incompleta (#{error.class}: #{error.message})")
    ensure
      FileUtils.remove_entry(@directory,true) if @directory
      @seconds=clock-@started;@finished=true
      @done&.call(self)
    end

    # Antes de SketchUp 2023.1 un temporizador de una vez se repite mientras hay un diálogo abierto (UI.start_timer):
    # se para adentro y corre una sola vez, para no repetir un paso.
    def later
      ran=false;id=nil
      id=@timers.start_timer(PAUSE,false) do
        next if ran
        ran=true;@timers.stop_timer(id) if id && @timers.respond_to?(:stop_timer)
        yield
      end
    end
    def clock;Process.clock_gettime(Process::CLOCK_MONOTONIC);end
    def passed?(id);@results.any? { |row| row.id==id && row.status=='pass' };end
    def title_of(id);(@results.find { |row| row.id==id } || checks.find { |row| row.id==id })&.title || id;end
    def note(text);@notes << text;end
    def verify(condition,message);condition ? true : raise(Failure,message);end
    # Un paso que se repite hasta que se cumpla; `message` es lo que falló si nunca se cumple.
    def eventually(message=nil)
      lambda do
        answer=yield
        next nil if answer==true
        @expected=answer.is_a?(String) ? answer : message
        :again
      end
    end

    def place(error)
      line=Array(error.backtrace).find { |entry| entry.include?(@folder) && !entry.include?('self_test.rb') } || Array(error.backtrace).first
      line ? " (#{File.basename(line.to_s.split(':in ').first)})" : ''
    end

    # Nada del informe identifica la computadora ni al operador.
    def clean(text)
      result=text.to_s.encode('UTF-8',invalid: :replace,undef: :replace).scrub
      [[@directory,'<prueba>'],[@folder,'<planos_santo>'],[LocalFiles.tmpdir,'<temporales>'],[home,'<usuario>']].each do |path,label|
        next if path.to_s.length<4
        [path.to_s,path.to_s.tr('/','\\')].uniq.each { |form| result=result.gsub(form,label) }
      end
      result
    end
    def home
      LocalFiles.utf8(Dir.home)
    rescue StandardError
      nil
    end

    # --- Limpieza --------------------------------------------------------------------------------------------

    # Después de cada comprobación: cierra el grupo abierto, suelta la herramienta y borra lo que se dibujó.
    def clear
      @watch&.detach;@watch=nil
      close_window
      @model.active_path=nil if @model.respond_to?(:active_path=) && !@model.active_path.to_a.empty?
      @model.select_tool(nil) if @tool
      @tool=nil
      restore_camera
      @model.selection.clear
      drawn=@model.entities.to_a-@first_entities
      made=@model.definitions.to_a-@first_definitions
      names=self.class.dictionaries(@model)
      @furniture=@ids=nil
      return if drawn.empty? && made.empty? && names.empty?
      operation do
        drawn.each { |entity| entity.erase! if entity.valid? }
        made.each { |definition| forget(definition) } if @model.definitions.respond_to?(:remove)
        names.each { |name| @model.attribute_dictionaries.delete(name) }
      end
    end

    # Una definición que SketchUp no deja quitar queda sin uso en un modelo que se cierra sin guardar: no corta la prueba.
    def forget(definition)
      @model.definitions.remove(definition) if definition.valid?
    rescue ArgumentError
      nil
    end

    def close
      @watch&.detach;close_window
      return unless same_model?
      clear
      materials=@model.materials.to_a-@first_materials
      tags=@model.layers.reject { |layer| @first_layers.include?(layer.name) }
      return if materials.empty? && tags.empty?
      operation do
        materials.each { |material| @model.materials.remove(material) }
        tags.each { |layer| @model.layers.remove(layer) } if @model.layers.respond_to?(:remove)
      end
    end

    def operation(name=OPERATION)
      raise Failure,'SketchUp no pudo iniciar la operación.' unless @model.start_operation(name,true)
      done=false
      begin
        value=yield
        raise Failure,'SketchUp no pudo confirmar la operación.' unless @model.commit_operation
        done=true
        value
      ensure
        @model.abort_operation unless done
      end
    end

    # --- Comprobaciones --------------------------------------------------------------------------------------

    def checks
      [
        Check.new('files','Archivos de la extensión',nil,[method(:check_files)]),
        Check.new('units','Lectura de medidas escritas',nil,[method(:check_units)]),
        Check.new('draw','Dibujar pieza: clic, medidas, corrección y Deshacer',nil,draw_steps),
        Check.new('mirror','Dibujar pieza dentro de un grupo espejado',nil,mirror_steps),
        Check.new('highlight','Resaltado del pincel con un grupo abierto',nil,highlight_steps),
        Check.new('materials','Crear e instalar materiales (color y foto)',nil,[method(:create_materials),method(:install_materials)]),
        Check.new('sheet','Pintar una placa y Deshacer','materials',sheet_steps),
        Check.new('edges','Pintar 1, 2 y 4 cantos y Deshacer','materials',[1,2,4].flat_map { |count| edge_steps(count) }),
        Check.new('remove','Quitar canto: con ficha y pintura suelta','materials',remove_steps),
        Check.new('copy','Pintar «solo esta» en una pieza copiada','materials',copy_steps),
        Check.new('names','Nombres en instancia y definición y Deshacer',nil,name_steps),
        Check.new('grain','Girar la veta de una pieza y Deshacer','materials',grain_steps),
        Check.new('txt','Análisis y TXT de la maderera','materials',[method(:paint_furniture),method(:check_txt)]),
        Check.new('hardware','Colocar y quitar herrajes y Deshacer',nil,hardware_steps),
        Check.new('lift','Pistones: fuerza, lugar y Deshacer',nil,lift_steps),
        Check.new('window','Cuentas de la ventana: tornillos, barras, rieles, patas y medidas',nil,window_steps),
        Check.new('recovery','Copia por si se cierra SketchUp',nil,recovery_steps),
        Check.new('watch','Avisos de cambio del modelo (actualizar solo)',nil,watch_steps)
      ]
    end

    def check_files
      path=File.join(@folder,'manifest.json')
      raise Skip,'No es una instalación desde el RBZ (falta manifest.json).' unless File.file?(path)
      manifest=JSON.parse(LocalFiles.read_utf8(path));root=File.dirname(@folder)
      wrong=manifest.fetch('files').reject do |name,hash|
        file=File.join(root,name);File.file?(file) && Digest::SHA256.file(file).hexdigest==hash
      end
      extra=Dir.glob('*.rb',base:@folder).sort.reject { |name| manifest['files'].key?("planos_santo/#{name}") }
      note("Sobran archivos de otra versión: #{extra.join(', ')}.") unless extra.empty?
      verify(manifest['version']==Release::VERSION,"El manifiesto dice #{manifest['version']} y corre la #{Release::VERSION}.")
      verify(wrong.empty?,"Faltan o cambiaron #{wrong.length} archivos: #{wrong.keys.first(6).map { |name| File.basename(name) }.join(', ')}. Reinstalá el RBZ.")
      note("#{manifest['files'].length} archivos iguales al RBZ.")
      nil
    end

    UNIT_SAMPLES=['600','600mm','60cm','600,5','600.5','1.200','1200'].freeze
    # Informa cómo lee SketchUp lo que se escribe: depende de la unidad del modelo y de la configuración de Windows.
    def check_units
      read=UNIT_SAMPLES.to_h { |text| [text,millimeters(text)] }
      note(read.map { |text,value| "«#{text}» = #{value ? "#{number(value)} mm" : 'no lo entiende'}" }.join(' · '))
      verify(near?(read['600mm'],600),'SketchUp no lee «600mm» como 600 mm.')
      verify(near?(read['60cm'],600),'SketchUp no lee «60cm» como 600 mm.')
      note('Sin unidad, «600» no son 600 mm en este modelo: la unidad de la plantilla no es milímetros.') unless near?(read['600'],600)
      note('«1.200» no se lee como 1200 mm: escribí las medidas sin punto de miles.') unless near?(read['1.200'],1200)
      nil
    end

    def millimeters(text)
      text.to_l.to_f/MM
    rescue ArgumentError
      nil
    end
    def near?(value,expected,tolerance=0.01);value.is_a?(Numeric) && (value-expected).abs<=tolerance;end
    def number(value);value.round(3).to_s.sub(/\.0+\z/,'').tr('.',',');end

    # --- Dibujar pieza ---

    def draw_steps
      point=ORIGIN
      [
        lambda { @before=state;look_at(point);use_draw_tool },
        lambda { click(point) },
        lambda { type('600mm;400mm;18mm');expect_piece([600,400,18]) },
        lambda do
          unless near?(millimeters('500'),500)
            note('No se probó escribir «500x400» sin unidad: el modelo no está en milímetros.')
            next
          end
          type('500x400');expect_piece([500,400,18])
        end,
        undo_step,
        undone('Un solo Deshacer no quitó la pieza dibujada y corregida.')
      ]
    end

    def mirror_steps
      point=[ORIGIN[0]-300.0,ORIGIN[1]+300.0,0.0]
      [
        lambda do
          raise Skip,'Esta versión de SketchUp no deja abrir un grupo desde la extensión (hace falta 2020).' unless @model.respond_to?(:active_path=)
          @group=operation do
            group=@model.entities.add_group
            box(group.entities,'Base',[100.0,100.0,18.0],[0.0,0.0,0.0])
            group.transformation=placed(ORIGIN,mirror:true);group
          end
          look_at(point);@model.active_path=[@group];nil
        end,
        eventually('El grupo espejado no se abrió.') { @model.active_path.to_a==[@group] },
        lambda { use_draw_tool },
        lambda { click(point) },
        lambda { type('600mm;400mm;18mm') },
        lambda do
          @drawn_message=tool_says;@model.select_tool(nil);@tool=nil;@model.active_path=nil
        end,
        eventually('El grupo espejado no se cerró.') { @model.active_path.to_a.empty? },
        lambda do
          pieces=instances(@group.definition.entities)
          verify(pieces.length==2,"Dentro del grupo hay #{pieces.length-1} piezas nuevas; tenía que haber 1. #{@drawn_message}")
          low,high=world_box(pieces.find { |piece| piece.name.to_s!='Base' },@group.transformation)
          size=low.zip(high).map { |a,b| (b-a) }
          verify(near?(size[2],18),"La pieza mide #{size.map { |v| number(v) }.join(' × ')} mm; el espesor tenía que ir en el eje azul.")
          verify(near?(low[2],0,0.5) && near?(high[2],18,0.5),"La pieza quedó entre z=#{number(low[2])} y z=#{number(high[2])} mm: tenía que ir hacia arriba.")
          nil
        end
      ]
    end

    # Un estante girado y corrido dentro de un grupo girado y corrido. Con el grupo abierto SketchUp informa el estante en
    # coordenadas del mundo: el resaltado tiene que seguir en el mismo lugar. Solo calcula, no elige el pincel ni pinta.
    def highlight_steps
      center=nil
      open=lambda do |what,path|
        [lambda { @model.active_path=path.call;nil },eventually("No se abrió #{what}.") { @model.active_path.to_a==path.call }]
      end
      [
        lambda do
          raise Skip,'Esta versión de SketchUp no deja abrir un grupo desde la extensión (hace falta 2020).' unless @model.respond_to?(:active_path=)
          @group,@board=operation do
            group=@model.entities.add_group
            piece=box(group.entities,'Estante',[600.0,400.0,18.0],[0.0,0.0,0.0])
            piece.transformation=turned([300.0,100.0,50.0],60);group.transformation=turned(ORIGIN,30)
            [group,piece]
          end
          center=highlight_center(@group.transformation*@board.transformation)
          away=highlight_away(center);verify(away<0.5,"Con el grupo cerrado, el resaltado quedó a #{number(away)} mm de la pieza.")
          bars_note;nil
        end,
        *open.call('el grupo',lambda { [@group] }),
        lambda do
          away=highlight_away(center);verify(away<0.5,"Con el grupo abierto, el resaltado quedó a #{number(away)} mm de la pieza.")
          verify(brush.refusal_for(board_target).nil?,'Con el grupo abierto, el pincel no deja pintar la pieza.');nil
        end,
        *open.call('la pieza',lambda { [@group,@board] }),
        lambda { verify(brush.refusal_for(board_target)==OpenContext::PIECE,'Con la pieza abierta, el pincel no pide cerrar el grupo.');nil },
        lambda { @model.active_path=nil;nil },
        eventually('El grupo no se cerró.') { @model.active_path.to_a.empty? }
      ]
    end
    def turned(at,degrees)
      angle=degrees*Math::PI/180;c=Math.cos(angle);s=Math.sin(angle)
      Geom::Transformation.new([c,s,0.0,0.0, -s,c,0.0,0.0, 0.0,0.0,1.0,0.0, *at.map { |value| value*MM },1.0])
    end
    def brush
      SmartPaintTool.new(@model,service:nil,options:{'mode'=>'sheet','side'=>'both','scope'=>'unique','allowShared'=>false,'immediate'=>true},on_event:lambda { |_| },guard:lambda {},
        swatches:lambda { |_mode| [] },pick_material:lambda { |_id,_mode| })
    end
    def board_face;@board.definition.entities.grep(Sketchup::Face).find { |face| direction(face)=='+z' } || raise(Failure,'La pieza no tiene cara de arriba.');end
    def board_target;{'pieceId'=>'','faceIds'=>[],'_instances'=>[@group,@board],'_face'=>board_face};end
    def middle(points);points.map(&:to_a).transpose.map { |values| values.minmax.sum/2/MM };end
    def highlight_center(world);middle(board_face.vertices.map { |vertex| world*vertex.position });end
    def highlight_away(center)
      tool=brush;tool.build_overlay(board_target)
      Math.sqrt(middle(tool.instance_variable_get(:@triangles)).zip(center).sum { |a,b| (a-b)**2 })
    end
    # Desde SketchUp 2025 la vista ya mide en píxeles lógicos: si las barras ocuparan de más, se ve acá.
    def bars_note
      view=@model.active_view;bands=brush.ui_layout(view)&.fetch(:bands)
      return unless bands && bands[:strip]
      note("Las barras del pincel ocupan #{number(bands[:top][3]-bands[:top][1]+bands[:strip][3]-bands[:strip][1])} de #{view.vpheight} px de alto de la vista.")
    end

    def look_at(point)
      view=@model.active_view;camera=view.camera
      @camera||=Sketchup::Camera.new(camera.eye,camera.target,camera.up,camera.perspective?).tap do |copy|
        camera.perspective? ? copy.fov=camera.fov : copy.height=camera.height
      end
      target=point3d(point)
      eye=point3d([point[0]-1200.0,point[1]-1800.0,point[2]+1800.0])
      view.camera=Sketchup::Camera.new(eye,target,Geom::Vector3d.new(0,0,1))
      nil
    end
    def restore_camera
      return unless @camera
      @model.active_view.camera=@camera;@camera=nil
    end

    def use_draw_tool
      @tool=DrawComponentTool.new(@model);@model.select_tool(@tool)
      nil
    end

    # Un clic de verdad: el punto del modelo pasa a la pantalla y la herramienta lo busca con su InputPoint.
    def click(point)
      verify(@tool.active?,'SketchUp no activó la herramienta de dibujo.')
      view=@model.active_view;screen=view.screen_coords(point3d(point))
      verify(screen,'SketchUp no ubicó el punto en la pantalla.')
      @tool.onLButtonDown(0,screen.x.round,screen.y.round,view)
      verify(@tool.phase==:rectangle,"El clic no marcó la primera esquina: #{tool_says}")
      @corner=@tool.origin.to_a.map { |value| value/MM }
      verify(near?(@corner[2],point[2],0.5),"El clic en el piso cayó a #{number(@corner[2])} mm de altura.")
      # Con la pantalla escalada (125 %, 150 %) el píxel pedido y el del clic pueden no coincidir: importa que caiga en el piso.
      away=Math.sqrt(@corner.zip(point).sum { |a,b| (a-b)**2 })
      note("El clic cayó a #{number(away)} mm del punto pedido (escala de pantalla).") if away>15
      nil
    end
    # La herramienta informa sus errores en la barra de estado, que la API no deja leer: se toma su último mensaje.
    def tool_says;@tool.instance_variable_get(:@message).to_s;end
    def type(text);@tool.onUserText(text,@model.active_view);nil;end

    def expect_piece(size)
      made=@model.entities.to_a-@first_entities
      verify(made.length==1 && made.first.is_a?(Sketchup::ComponentInstance),"Se esperaba 1 componente nuevo y hay #{made.length}. #{tool_says}")
      low,high=world_box(made.first);real=low.zip(high).map { |a,b| b-a }
      verify(real.sort.zip(size.sort).all? { |a,b| near?(a,b) },"La pieza mide #{real.map { |v| number(v) }.join(' × ')} mm; tenía que medir #{size.join(' × ')}.")
      verify(near?(low[2],@corner[2],0.5) && near?(high[2]-low[2],size[2]),'La pieza no quedó apoyada en el piso con el espesor hacia arriba.')
      verify(made.first.definition.entities.grep(Sketchup::Face).length==6,'La pieza no tiene 6 caras.')
      nil
    end

    # --- Materiales ---

    BOARD={'sku'=>'PRUEBA-1','thicknessMm'=>18,'thicknessesMm'=>[18],'lengthMm'=>2750,'widthMm'=>1830}.freeze
    TEXTURE=[600.0,300.0].freeze

    def create_materials
      @catalog=CatalogStore.new(directory:@library)
      photo=File.join(@directory,'Roble de prueba.png');FileUtils.cp(File.join(@folder,'icons','main-32.png'),photo)
      photos=PhotoMaterial.new(@model,catalog:@catalog,directory:@library);picked=photos.pick(photo)
      made=photos.create(picked['token'],'revision'=>picked['revision'],'name'=>'Prueba roble','kind'=>'sheet','thicknessMm'=>18,'action'=>'new',
        'confirmed'=>true,'textureWidthMm'=>TEXTURE[0],'textureHeightMm'=>TEXTURE[1])
      current=@catalog.read
      items=current['items'].map { |item| item['id']==made['catalogId'] ? item.merge(BOARD).merge('grain'=>true) : item }
      items << @catalog.new_item('Prueba blanco','sheet').merge(BOARD).merge('sku'=>'PRUEBA-2','grain'=>false)
      items << @catalog.new_item('Prueba canto','edge').merge('sku'=>'PRUEBA-3','thicknessMm'=>0.45,'widthMm'=>22,'widthsMm'=>[22])
      saved=@catalog.save(items,current['revision'])
      @cards=saved['items'].to_h { |item| [{'Prueba roble'=>'wood','Prueba blanco'=>'white','Prueba canto'=>'edge'}[item['name']],item['id']] }
      paints=paint_materials
      paints.assign_color(@cards['white'],[240,240,235]);paints.assign_color(@cards['edge'],[180,60,40])
      nil
    end

    def install_materials
      @uuids=@cards.to_h { |key,id| [key,paint_materials.prepare(id,key=='edge' ? 'edge' : 'sheet').fetch('materialUuid')] }
      verify(@uuids.values.uniq.length==3,'Los materiales instalados comparten vínculo.')
      texture=material('wood').texture
      verify(texture,'El material de la foto quedó sin textura.')
      note("Miniatura de SketchUp con una imagen de #{texture.image_width} px: #{[32,256,512].map { |side| "#{side} #{native_thumbnail?(side) ? 'sí' : 'no'}" }.join(' · ')}.")
      size=[texture.width,texture.height].map { |value| value.to_f/MM }
      verify(size.zip(TEXTURE).all? { |a,b| near?(a,b,0.5) },"La textura mide #{size.map { |v| number(v) }.join(' × ')} mm; tenía que medir #{TEXTURE.map { |v| number(v) }.join(' × ')}.")
      nil
    end

    # 0.8.59: solo informa. Si SketchUp no escribe un tamaño, la extensión arma la miniatura con la foto.
    def native_thumbnail?(side)
      path=File.join(@directory,"miniatura-#{side}.png")
      material('wood').write_thumbnail(path,side)!=false && File.size?(path) ? true : false
    rescue StandardError
      false
    end
    def paint_materials;PaintMaterials.new(@model,catalog:@catalog,directory:@library);end
    def material(key)
      @model.materials.to_a.find { |row| MaterialResolver.observe_binding(row).dig('binding','uuid')==@uuids[key] } || raise(Failure,'Falta un material de la prueba en el modelo.')
    end

    # --- Pintura ---

    def paint(key,mode,piece,direction,options={})
      face=face_of(piece,direction)
      request={'mode'=>mode,'scope'=>'unique','allowShared'=>false,'targets'=>[{'pieceId'=>@ids[piece],'faceIds'=>[face.persistent_id.to_s]}]}
      request.merge!('catalogId'=>@cards[key],'materialUuid'=>@uuids[key]) if key
      result=SmartPaint.new(@model,catalog:@catalog).apply_immediate(request.merge(options))
      verify(result['changed'],'La pintura no cambió nada.')
      result
    end

    def sheet_steps
      [
        lambda { furniture;@before=state;paint('wood','sheet','shelf','+z');nil },
        lambda do
          painted=painted_directions('shelf',material('wood'))
          verify(painted==%w[+z -z],"Quedaron pintadas las caras #{painted.join(', ')}; tenían que ser las dos anchas.")
          verify(back_too?('shelf',%w[+z -z]),'El dorso de las caras no quedó pintado.')
          nil
        end,
        undo_step,undone('Un solo Deshacer no despintó la placa.'),
        lambda do
          operation { wood=material('wood');faces('shelf').each { |face| face.material=wood;face.back_material=wood } }
          @before=state;paint('white','sheet','shelf','+z');nil
        end,
        lambda do
          painted=painted_directions('shelf',material('white'))
          verify(painted==DIRECTIONS.keys.sort && back_too?('shelf',DIRECTIONS.keys),"Al repintar una pieza pintada entera cambiaron solo las caras #{painted.join(', ')}: tenían que ser las seis.");nil
        end,
        undo_step,undone('Un solo Deshacer no devolvió la placa anterior.'),
        # 0.9.3: el pincel sin material despinta.
        lambda do
          @before=state;paint(nil,'sheet','shelf','+z','unpaint'=>true)
          left=faces('shelf').select { |face| face.material || face.back_material }.map { |face| direction(face) }
          verify(left.empty?,"Al despintar quedaron con material las caras #{left.join(', ')}.");nil
        end,
        undo_step,undone('Un solo Deshacer no devolvió la placa despintada.')
      ]
    end

    EDGE_FACES={1=>%w[-y],2=>%w[+y -y],4=>%w[+x +y -x -y]}.freeze
    def edge_steps(count)
      [
        lambda { furniture unless @furniture;@before=state;paint('edge','edge','shelf','-y','edgeCount'=>count);nil },
        lambda do
          painted=painted_directions('shelf',material('edge'))
          verify(painted==EDGE_FACES[count],"Con #{count} se pintaron los cantos #{painted.join(', ')}; tenían que ser #{EDGE_FACES[count].join(', ')}.")
          nil
        end,
        undo_step,undone("Un solo Deshacer no quitó la pintura de #{count} #{count==1 ? 'canto' : 'cantos'}.")
      ]
    end

    REMOVE={'edgeCount'=>1,'removeFinish'=>true}.freeze
    def remove_steps
      removed=lambda do |what|
        verify(painted_directions('shelf',material('wood')).include?('-y'),"Quitar canto no dejó la placa donde estaba #{what}.");nil
      end
      [
        lambda { furniture;paint('wood','sheet','shelf','+z');paint('edge','edge','shelf','-y','edgeCount'=>1);nil },
        lambda { @before=state;paint(nil,'remove_edge','shelf','-y',REMOVE);removed.call('el canto') },
        undo_step,undone('Un solo Deshacer no devolvió el canto quitado.'),
        lambda do
          operation do
            loose=@model.materials.add('Prueba pintura suelta');loose.color=Sketchup::Color.new(90,140,200)
            face_of('shelf','-y').material=loose
          end
          @before=state;paint(nil,'remove_edge','shelf','-y',REMOVE);removed.call('la pintura suelta')
        end,
        undo_step,undone('Un solo Deshacer no devolvió la pintura suelta.')
      ]
    end

    def copy_steps
      [
        lambda do
          furniture;verify(entity('left').definition.equal?(entity('right').definition),'Las copias de la prueba no comparten definición.')
          @before=state;paint('white','sheet','left','-x');nil
        end,
        lambda do
          white=material('white')
          verify(painted_directions('left',white)==%w[+x -x],'La pieza elegida no quedó pintada.')
          verify(painted_directions('right',white).empty?,'También se pintó la copia: «solo esta» tenía que separarla.')
          verify(!entity('left').definition.equal?(entity('right').definition),'La pieza pintada no quedó como componente único.')
          nil
        end,
        undo_step,undone('Un solo Deshacer no volvió a unir la pieza con su copia.')
      ]
    end

    # --- Nombres, veta y TXT ---

    def name_steps
      [
        lambda do
          furniture;session=analyze;@before=state
          pieces=nodes(session).each_with_index.map { |node,i| {'id'=>node['id'],'name'=>"Prueba #{node['name']} #{i+1}",'code'=>format('P%02d',i+1)} }
          @named=pieces.to_h { |piece| [piece['id'],piece['name']] }
          session.save([{'id'=>root_id,'explosion'=>0,'zoom'=>1,'pieces'=>pieces,'notes'=>[]}],0,sync_names:true)
          nil
        end,
        lambda do
          @ids.each do |key,id|
            piece=entity(key);want=@named.fetch(id)
            verify(piece.name.to_s==want,"La instancia dice «#{piece.name}» y tenía que decir «#{want}».")
            verify(piece.definition.name.to_s==want,"La definición dice «#{piece.definition.name}» y tenía que decir «#{want}».")
          end
          nil
        end,
        undo_step,undone('Un solo Deshacer no volvió a los nombres anteriores.')
      ]
    end

    def grain_steps
      [
        lambda do
          furniture;paint_all('wood');@before=state
          axis=grain_axis('plinth');verify(axis==0,'La veta automática del zócalo no va a lo largo.')
          @print=ModelWatch.fingerprint(@model)
          PieceGrain.new(@model,catalog:@catalog).change([@ids['plinth']],'rotate');nil
        end,
        lambda do
          verify(grain_axis('plinth')==2,'Girar no cambió la veta del zócalo.')
          turn=texture_turn(face_of('plinth','-y'),2)
          @turned=ModelWatch.fingerprint(@model)
          verify(@turned!=@print,'Girar la veta no cambió la huella del modelo: la ventana no se enteraría.')
          verify(near?(turn[0].abs,100/TEXTURE[0],0.01) && near?(turn[1],0,0.01),
            "La textura no acompañó el giro: en 100 mm a lo alto avanza #{turn.map { |v| number(v) }.join(' y ')} de foto.")
          nil
        end,
        undo_step,undone('Un solo Deshacer no volvió la veta atrás.'),
        lambda { verify(ModelWatch.fingerprint(@model)!=@turned,'Deshacer la veta no cambió la huella del modelo: la ventana no se enteraría.');nil }
      ]
    end

    # Cuánto avanza la foto (u, v) en 100 mm por ese eje local.
    def texture_turn(face,axis)
      helper=face.get_UVHelper(true,false,Sketchup.create_texture_writer)
      from=face.vertices.map(&:position).min_by { |point| point.to_a[axis] };to=from.to_a.dup;to[axis]+=100*MM
      first,second=[from,Geom::Point3d.new(*to)].map { |point| uvq=helper.get_front_UVQ(point).to_a;[uvq[0]/uvq[2],uvq[1]/uvq[2]] }
      [second[0]-first[0],second[1]-first[1]]
    end

    def paint_furniture
      furniture;paint_all('wood')
      %w[left right shelf].each { |piece| paint('edge','edge',piece,'-y','edgeCount'=>1) }
      nil
    end

    def check_txt
      session=analyze;workshop=Workshop.new(@model,session,directory:@library)
      boards=workshop.boards['boards']
      verify(boards.length==1,"Maderera armó #{boards.length} placas; tenía que ser 1. #{boards.map { |board| board['name'] }.join(', ')}")
      prepared=workshop.board_export(boards.first['key'],false)
      # Una carpeta y un archivo con acentos y raya, como los nombres de las obras.
      target=Workshop.write_txt(prepared['content'],File.join(@library,'Cocina Ñandú – prueba.txt'))
      text=File.binread(target).force_encoding(Encoding::UTF_8)
      verify(text.valid_encoding? && text.end_with?("\r\n"),'El TXT no quedó en UTF-8 con saltos de Windows.')
      rows=text.split("\r\n").map { |line| line.split("\t") }
      note("TXT: #{rows.map { |row| row.join(' ') }.join(' | ')}")
      verify(rows.all? { |row| row.length==9 },'El TXT no tiene 9 columnas.')
      verify(rows.map { |row| row.first(5) }.sort==EXPECTED_TXT.sort,'Las cantidades, medidas o nombres del TXT no son los del mueble de prueba.')
      rows.each do |row|
        edges=row.last(4);long=edges.first(2).sort;short=edges.last(2).sort
        want=row[3]=='Zócalo' ? %w[0 0] : %w[0 1]
        verify(long==want && short==%w[0 0],"Los cantos de «#{row[3]}» salieron #{edges.join(' ')}: tenía que llevar #{want.include?('1') ? 'uno solo, en un lado largo' : 'ninguno'}.")
      end
      nil
    end

    # --- Herrajes y avisos ---

    # Bisagra en la cara interior del lateral izquierdo: x hacia el fondo, z hacia arriba.
    def hinge
      origin=ORIGIN.zip([18.0,0.0,100.0]).map { |a,b| a+b }
      {'pieceId'=>@ids['left'],'kind'=>'hinge','side'=>'left','lengthMm'=>nil,'matrix'=>[0.0,1.0,0.0,0.0,-1.0,0.0,0.0,0.0,0.0,0.0,1.0,0.0,*origin,1.0]}
    end

    # 0.8.65: una corredera oculta y un pistón, con la misma ubicación: acá importa que SketchUp dibuje las formas nuevas.
    def new_shapes
      [{'kind'=>'runner','lengthMm'=>450,'type'=>'hidden','spec'=>'hidden 10 a 4'},{'kind'=>'piston','lengthMm'=>174,'spec'=>'both 254 80 a 25'}].map { |shape| hinge.merge(shape) }
    end

    def hardware_steps
      place=lambda { HardwareModel.place(@model,@session.document,[{'id'=>root_id,'placements'=>[hinge]}])['placed'] }
      hinges=lambda { HardwareModel.status(@model).sum { |row| row['hinges'] } }
      [
        lambda { furniture;analyze;@before=state;verify(place.call==1 && hinges.call==1,'La bisagra no quedó colocada.');nil },
        lambda do
          verify(NativeSession.new(@model).scan['tree']['roots'].none? { |root| root['name'].include?('Herrajes') },'El grupo de herrajes aparece como mueble.');nil
        end,
        undo_step,undone('Un solo Deshacer no quitó los herrajes.'),
        lambda do
          place.call;removed=HardwareModel.remove(@model)['removed']
          verify(removed==1 && hinges.call==0,'Quitar herrajes no los sacó.');nil
        end,
        lambda do
          HardwareModel.place(@model,@session.document,[{'id'=>root_id,'placements'=>new_shapes}]);row=HardwareModel.status(@model).first || {}
          verify(row.values_at('runners','pistons')==[1,1],'La corredera oculta o el pistón no quedaron colocados.')
          verify(HardwareModel.remove(@model)['removed']==2,'Quitar herrajes no sacó la corredera oculta y el pistón.');nil
        end
      ]
    end

    # 0.8.72: la herramienta Herrajes sobre una puerta que abre hacia arriba, con las piezas medidas por SketchUp.
    def lift_steps
      plan=nil
      [
        lambda do
          lift_furniture;@before=state;plan=put_pistons
          verify(plan[:load][:force]==EXPECTED_FORCE,"Eligió pistones de #{plan[:load][:force] || '?'} N; tenían que ser de #{EXPECTED_FORCE}.");nil
        end,
        lambda do
          row=HardwareModel.status(@model).first || {}
          verify(row.values_at('hinges','pistons')==[2,2],"Quedaron #{row['hinges'].to_i} bisagras y #{row['pistons'].to_i} pistones; tenían que ser 2 y 2.")
          verify(HardwareModel.setups(@model).dig(@ids['puerta'],'lift')==true,'No quedó guardado que la puerta abre hacia arriba.')
          top=ORIGIN[2]+818.0;want=plan[:pistonAt].map { |at| top-at }
          centers=pistons.map do |group,item|
            low,high=world_box(item,group.transformation)
            # Las puntas van en diagonal: la caja del dibujo pasa cada una en menos de lo que mide su radio.
            verify(near?(low[2],want[0],10) && near?(high[2],want[1],10),"Un pistón va de #{number(low[2])} a #{number(high[2])} mm de alto; tenía que ir de #{number(want[0])} a #{number(want[1])}.")
            (low[0]+high[0])/2-ORIGIN[0]
          end
          verify(centers.sort.zip([30.0,870.0]).all? { |a,b| near?(a,b,1) },"Los pistones quedaron a #{centers.sort.map { |x| number(x) }.join(' y ')} mm del costado; tenían que quedar a 30 y 870.");nil
        end,
        undo_step,undone('Un solo Deshacer no quitó los pistones.')
      ]
    end
    def put_pistons
      tool=HardwareBrushTool.new(@model,on_event:lambda { |_| },guard:lambda {},options:{'kind'=>'piston'})
      plan=tool.send(:plan_for,tool.send(:target_of,@ids['puerta']))
      verify(plan[:placements],"No calculó los pistones: #{plan[:error] || plan[:neutral]}")
      tool.send(:put_on,plan);plan
    end
    def pistons
      HardwareModel.groups(@model).flat_map { |group| HardwareModel.items(group).map { |item| [group,item] } }.select { |_group,item| item.get_attribute(HardwareModel::DICTIONARY,'kind')=='piston' }
    end

    # 0.8.72: tornillos, barras y medidas las calcula la ventana, no Ruby: se abre una página chica del RBZ con las mismas cuentas.
    def window_steps
      reply=nil
      [
        lambda do
          raise Skip,'Esta versión de SketchUp no tiene ventanas HtmlDialog.' unless defined?(UI::HtmlDialog)
          raise Skip,'No es una instalación desde el RBZ (falta ui/check.js).' unless File.file?(File.join(@folder,'ui','check.js'))
          lift_furniture;sliding_furniture;put_pistons;reply=nil;@page_ready=false
          @page=UI::HtmlDialog.new(dialog_title:TITLE,scrollable:false,resizable:false,width:420,height:160,style:UI::HtmlDialog::STYLE_DIALOG)
          @page.set_file(File.join(@folder,'ui','check.html'))
          @page.add_action_callback('ready') { |_context| @page_ready=true }
          @page.add_action_callback('result') { |_context,raw| reply=JSON.parse(raw.to_s) }
          @opened=clock;@page.show;nil
        end,
        eventually('La ventana no terminó de abrir.') { @page_ready },
        lambda do
          note("La ventana abrió en #{number((clock-@opened).round(1))} s.")
          session=NativeSession.new(@model);session.scan;session.generate([root_id,@sliding.persistent_id.to_s])
          input=JSON.generate('document'=>session.document,'roles'=>HardwareModel.roles(@model),'setups'=>HardwareModel.setups(@model))
          @page.execute_script("window.PlanosSantoCheck(JSON.parse(#{JSON.generate(input)}))");nil
        end,
        eventually('La ventana no devolvió las cuentas.') { !reply.nil? },
        lambda { close_window;check_window(reply);nil }
      ]
    end
    def close_window
      page=@page;@page=nil
      page.close if page && page.visible?
    end
    def check_window(reply)
      verify(!reply['error'],"La ventana no pudo hacer las cuentas: #{reply['error']}")
      bought=reply.fetch('shopping');quantity=lambda { |name| bought.select { |item| item['name'].include?(name) }.sum { |item| item['quantity'] } }
      note("Chromium #{reply['browser']}. Compra: #{bought.map { |item| "#{item['quantity']} #{item['name']}" }.join(' · ')}.")
      note('En esta computadora las «Cantidades del taller» están cambiadas; la prueba usa las de fábrica.') if reply['ownAmounts']
      screws=reply.fetch('screws')
      verify(screws==EXPECTED_SCREWS,"Contó tornillos #{screws.map { |mm,n| "#{n} de #{mm}" }.join(' y ')}; tenían que ser #{EXPECTED_SCREWS.map { |mm,n| "#{n} de #{mm}" }.join(' y ')}.")
      EXPECTED_BARS.each do |name,cuts|
        item=bought.find { |row| row['name']==name }
        verify(item && item['quantity']==cuts.length && item['bars']==cuts,"«#{name}» salió #{item ? "#{item['quantity']} con cortes #{item['bars'].inspect}" : 'sin contar'}; tenía que ser #{cuts.length} con cortes #{cuts.inspect}.")
      end
      verify(quantity.call('Pata')==4,"Contó #{quantity.call('Pata')} patas; tenían que ser 4.")
      verify(quantity.call('Pistón')==2,"Contó #{quantity.call('Pistón')} pistones; tenían que ser 2.")
      measures=reply.fetch('measures')
      verify(measures.length==1 && measures.first.include?('864'),"Medidas del taller avisó #{measures.empty? ? 'nada' : measures.join(' | ')}; tenía que avisar solo los 864 de luz del estante.")
    end

    # 0.8.72: guarda la copia en la carpeta temporal y la lee como otro SketchUp que abre el mismo archivo.
    def recovery_steps
      path=nil;edited=nil
      store=lambda { |token| RecoveryStore.new(directory:@library,token:token) }
      find=lambda { |scope,where=path| store.call('despues').find(key:where,path:where,roots:scope[:roots],sizes:scope[:sizes],revision:scope[:revision],stamp:scope[:stamp]) }
      [
        lambda do
          path=File.join(@directory,'Cocina Ñandú.skp')
          furniture;session=analyze;scope=session.recovery_scope;@before=state
          edited=[{'id'=>root_id,'explosion'=>0,'zoom'=>1,'pieces'=>nodes(session).map { |node| {'id'=>node['id'],'name'=>"Editada #{node['name']}",'code'=>'P01'} },'notes'=>[]}]
          store.call('antes').keep(key:path,path:path,name:'Cocina Ñandú.skp',revision:scope[:revision],furniture:edited,sizes:scope[:sizes],base:scope[:stamp])
          verify(state==@before,'Guardar la copia cambió el modelo.');nil
        end,
        lambda do
          scope=analyze.recovery_scope;found=find.call(scope)
          verify(found && found['kind']=='own',"Al reabrir el archivo la copia #{found ? "volvió como «#{found['kind']}»" : 'no apareció'}.")
          verify(found['furniture']==edited,'La copia volvió distinta de como se guardó.')
          other=find.call(scope,File.join(@directory,'Placard.skp'));verify(other.nil?,'La copia se ofreció en un archivo que no tiene nada que ver.');nil
        end,
        lambda do
          scope=analyze.recovery_scope;moved=scope.merge(sizes:scope[:sizes].transform_values { |size| size.map { |n| n+100 } })
          found=find.call(moved);verify(found && found['kind']=='changed','Con el mueble de otra medida, la copia no pide confirmación.')
          back=find.call(scope);verify(back && back['kind']=='own','Con las medidas de antes, la copia ya no vuelve sola.')
          store.call('despues').saved(path);verify(find.call(scope).nil?,'Después de guardar, la copia sigue apareciendo.');nil
        end
      ]
    end

    def watch_steps
      seen=nil
      hear=lambda { |kind,what| eventually("SketchUp no avisó #{what}.") { seen.include?(kind) } }
      [
        lambda { furniture;seen=[];@watch=ModelWatch.new(@model,on_change:lambda { |kinds| seen.concat(kinds) },timers:@timers).attach;nil },
        lambda { seen.clear;@moved=clock;operation { entity('shelf').name='Estante movido' };nil },
        hear.call('model','que cambió una pieza'),
        lambda { note("El aviso llegó en #{number((clock-@moved).round(1))} s.");seen.clear;@model.selection.add(@furniture);nil },
        hear.call('selection','que cambió la selección'),
        lambda { seen.clear;nil },
        undo_step,
        hear.call('undo','que se usó Deshacer')
      ]
    end

    # --- El mueble de prueba ---

    def furniture
      @furniture=operation do
        group=@model.entities.add_group;group.name=FURNITURE;made={}
        @ids=PIECES.to_h do |key,(name,size,at)|
          made[name]=piece=box(group.entities,name,size,at,made[name]&.definition)
          [key,piece.persistent_id.to_s]
        end
        group.transformation=placed(ORIGIN);group
      end
      @ids=@ids.transform_values { |id| "#{root_id}/#{id}" }
      nil
    end
    def group_of(name,rows,at)
      operation do
        group=@model.entities.add_group;group.name=name;made={}
        @ids=(@ids || {}).merge(rows.to_h { |key,label,size,spot| made[[label,size]]=piece=box(group.entities,label,size,spot,made[[label,size]]&.definition);[key,piece.persistent_id.to_s] }.transform_values { |id| "#{group.persistent_id}/#{id}" })
        group.transformation=placed(at);group
      end
    end
    def lift_furniture;@furniture=group_of(LIFT_FURNITURE,LIFT_PIECES,ORIGIN);nil;end
    def sliding_furniture;@sliding=group_of(SLIDING_FURNITURE,SLIDING_PIECES,[ORIGIN[0]+1500,ORIGIN[1],ORIGIN[2]]);nil;end
    def root_id;@furniture.persistent_id.to_s;end

    def box(entities,name,size,at,definition=nil)
      unless definition
        definition=@model.definitions.add(name);w,h,t=size.map { |value| value*MM }
        face=definition.entities.add_face([0,0,0],[w,0,0],[w,h,0],[0,h,0])
        face.reverse! if face.normal.z<0
        face.pushpull(t)
      end
      piece=entities.add_instance(definition,placed(at));piece.name=name;piece
    end

    def placed(at,mirror: false)
      Geom::Transformation.new([mirror ? -1.0 : 1.0,0.0,0.0,0.0, 0.0,1.0,0.0,0.0, 0.0,0.0,1.0,0.0, *at.map { |value| value*MM },1.0])
    end
    def point3d(at);Geom::Point3d.new(*at.map { |value| value*MM });end
    def instances(entities);entities.grep(Sketchup::ComponentInstance);end

    # Deshacer puede dejar objetos viejos: la pieza se busca siempre por su identificador.
    def entity(key)
      group=@model.entities.to_a.find { |row| row.respond_to?(:persistent_id) && row.persistent_id.to_s==@ids[key].split('/').first }
      id=@ids[key].split('/').last
      (group && instances(group.definition.entities).find { |row| row.persistent_id.to_s==id }) || raise(Failure,"No se encontró la pieza «#{PIECES[key].first}» del mueble de prueba.")
    end

    DIRECTIONS={'+x'=>[1,0,0],'-x'=>[-1,0,0],'+y'=>[0,1,0],'-y'=>[0,-1,0],'+z'=>[0,0,1],'-z'=>[0,0,-1]}.freeze
    def direction(face);DIRECTIONS.find { |_name,axis| face.normal.to_a.zip(axis).all? { |a,b| (a-b).abs<1e-6 } }&.first;end
    def faces(key);entity(key).definition.entities.grep(Sketchup::Face);end
    def face_of(key,name);faces(key).find { |face| direction(face)==name } || raise(Failure,"La pieza no tiene cara #{name}.");end
    def painted_directions(key,paint);faces(key).select { |face| face.material==paint }.map { |face| direction(face) }.sort;end
    def back_too?(key,names);names.all? { |name| face=face_of(key,name);face.back_material==face.material };end
    def paint_all(key);{'left'=>'-x','right'=>'-x','shelf'=>'+z','plinth'=>'-y'}.each { |piece,side| paint(key,'sheet',piece,side) };end

    def analyze
      @session=NativeSession.new(@model);@session.scan;@session.generate([root_id]);@session
    end
    def nodes(session);list=[];Exporter.each_node(session.document['furniture']) { |node| list << node if node['mesh'] };list;end
    def grain_axis(key);nodes(analyze).find { |node| node['id']==@ids[key] }.dig('metadata','grainAxis');end

    # Caja en mm en el modelo; `parent`: la transformación del grupo que la contiene, ya cerrado.
    def world_box(piece,parent=nil)
      world=parent ? parent*piece.transformation : piece.transformation
      points=world_points(piece.definition.entities,world)
      raise Failure,'La pieza no tiene geometría.' if points.empty?
      [points.transpose.map(&:min),points.transpose.map(&:max)]
    end

    # Con lo que haya en grupos de adentro (los herrajes dibujados son así).
    def world_points(entities,world)
      entities.to_a.flat_map do |item|
        case item
        when Sketchup::Face then item.vertices.map { |vertex| (world*vertex.position).to_a.map { |value| value/MM } }
        when Sketchup::ComponentInstance,Sketchup::Group then world_points(item.definition.entities,world*item.transformation)
        else []
        end
      end
    end

    # --- Deshacer ---

    def undo_step;lambda { Sketchup.undo;nil };end
    def undone(message)
      eventually do
        now=state
        next true if now==@before
        extra=(now-@before).first(2);lost=(@before-now).first(2)
        "#{message}#{" Quedó: #{extra.join('; ')}." unless extra.empty?}#{" Falta: #{lost.join('; ')}." unless lost.empty?}"
      end
    end

    # Todo lo que la extensión puede cambiar, en líneas comparables: geometría, nombres, pintura y atributos.
    def state
      lines=[]
      walk=lambda do |entities,path|
        entities.each do |item|
          case item
          when Sketchup::Face
            corners=item.vertices.map { |vertex| vertex.position.to_a.map { |value| (value/MM).round(2)+0.0 } }.sort
            lines << "#{path} cara #{direction(item)} #{corners.first.join(',')}..#{corners.last.join(',')} frente=#{paint_name(item.material)} dorso=#{paint_name(item.back_material)}"
          when Sketchup::ComponentInstance,Sketchup::Group
            label="#{path}/#{item.name}"
            lines << "#{label} definición=#{item.definition.name} compartida=#{item.definition.instances.length} material=#{paint_name(item.material)} veta=#{item.get_attribute(Grain::DICT,Grain::KEY)} " \
              "en=#{item.transformation.to_a.map { |value| value.round(4)+0.0 }.join(',')}"
            walk.call(item.definition.entities,label)
          end
        end
      end
      walk.call(@model.entities.to_a-@first_entities,'')
      lines << "guía=#{Digest::SHA256.hexdigest(@model.get_attribute(GuideStore::DICTIONARY,GuideStore::KEY).to_s)[0,8]}"
      lines.sort
    end
    def paint_name(value);value ? value.display_name.to_s : '-';end

    # --- Informe ---

    def environment
      ocl=P1Diagnostics::Scanner.new(@model).ocl_status
      region=defined?(Sketchup::RegionalSettings) ? Sketchup::RegionalSettings : nil
      view=@model.active_view
      {'Planos Santo'=>Release::VERSION,'SketchUp'=>Sketchup.version.to_s,'Sistema'=>Sketchup.respond_to?(:platform) ? Sketchup.platform.to_s : RUBY_PLATFORM,
       'Ruby'=>RUBY_VERSION,'600 sin unidad'=>(value=millimeters('600')) ? "#{number(value)} mm" : 'no se entiende',
       'Separador decimal'=>region.respond_to?(:decimal_separator) ? region.decimal_separator : 'sin dato',
       'Escala de pantalla'=>UI.respond_to?(:scale_factor) ? UI.scale_factor.to_s : 'sin dato',
       'Escala de esta vista'=>view_scale(view),
       'Vista'=>view.respond_to?(:vpwidth) ? "#{number(view.vpwidth)} × #{number(view.vpheight)} px" : 'sin dato',
       'Vista en píxeles de la pantalla'=>view.respond_to?(:device_width) ? "#{number(view.device_width)} × #{number(view.device_height)} px" : 'sin dato',
       'OpenCutList'=>ocl['namespace_present'] ? "instalado #{ocl['version']}" : 'no está cargado'}
    end

    # UI.scale_factor(view) existe desde SketchUp 2025: la escala del monitor donde está la vista.
    def view_scale(view)
      Sketchup.version.to_i>=25 && UI.respond_to?(:scale_factor) ? UI.scale_factor(view).to_s : 'sin dato'
    rescue ArgumentError,TypeError
      'sin dato'
    end

    def count(status);@results.count { |row| row.status==status };end
    def summary
      bad=@results.select { |row| row.status!='pass' }
      ["#{count('pass')} de #{@results.length} comprobaciones pasaron.",*bad.first(8).map { |row| "#{STATUS[row.status]}: #{row.title}" }].join("\n")
    end

    def report
      lines=["PRUEBA DE PLANOS SANTO #{Release::VERSION} DENTRO DE SKETCHUP",Time.now.strftime('%d/%m/%Y %H:%M'),
        "#{count('pass')} pasan · #{count('fail')} fallan · #{count('skip')} no se pudieron probar · #{number((@seconds || 0).round(1))} s",'']
      lines.concat(@info.map { |key,value| "#{key}: #{value}" }) << ''
      @results.each do |row|
        lines << "[#{STATUS[row.status]}] #{row.title} (#{number(row.seconds.round(1))} s)"
        lines << "    #{row.detail}" if row.detail
        row.notes.each { |text| lines << "    · #{text}" }
      end
      (lines+['','Este informe no incluye rutas, nombres de usuario ni datos de tu biblioteca.']).join("\n")+"\n"
    end
  end
end
