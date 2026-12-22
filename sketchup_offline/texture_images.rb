# frozen_string_literal: true
require 'base64'
require 'tmpdir'
require_relative 'catalog_store'

module PlanosSanto
  # 0.8.40: la imagen real de la textura de cada material que pinta el plano, para que la guía A4 y el visor dibujen
  # la textura y no su color promedio. Solo lectura: Texture#write a una carpeta temporal propia; no toca el modelo.
  # Un material sin textura, una imagen que el navegador no sabe leer (TIFF, TGA…) o una demasiado pesada queda en
  # `skipped` y el plano lo sigue pintando con su color.
  # 0.8.46 (RB-13): antes cada textura se escribía a resolución completa (una foto 4K de enchapado son decenas de MB
  # en %TEMP% y segundos con SketchUp congelado) y recién después se comparaba con los topes. Ahora primero se mira
  # el tamaño en píxeles (Texture#image_width/height): hasta MAX_SIDE se escribe como antes; más grande se achica a
  # MAX_SIDE con ImageRep (lo mismo que hace la ventana, ui/textures.ts) y solo eso se escribe; si no se puede
  # achicar, se escribe completa hasta FALLBACK_PIXELS y si no queda con su color. Alcanzado MAX_TOTAL, el resto no
  # se lee. Sin caché en Ruby: la imagen de un material puede cambiar con el mismo nombre de archivo, y la ventana ya
  # guarda lo leído hasta la próxima generación.
  module TextureImages
    MAX_IDS = 200
    MAX_BYTES = 8 * 1024 * 1024
    MAX_TOTAL = 30 * 1024 * 1024
    # Lo que dibuja la ventana (ui/textures.ts MAX_SIDE): más resolución no se ve ni en el visor ni en el PDF.
    MAX_SIDE = 1024
    # Para achicar hay que leer los píxeles: 25 MP a 32 bits son 100 MB en memoria. Más que eso, solo color.
    MAX_SOURCE_PIXELS = 25_000_000
    # Sin ImageRep (o si falla), una imagen grande se escribe completa solo hasta 2048 × 2048.
    FALLBACK_PIXELS = 2048 * 2048
    ID = /\Amaterial-\d+\z/.freeze
    EXTENSIONS = %w[.png .jpg .jpeg .bmp .gif .webp].freeze

    module_function

    def collect(model, ids)
      unless ids.is_a?(Array) && ids.length <= MAX_IDS && ids.all? { |id| id.is_a?(String) && ID.match?(id) }
        raise ExportError, 'Solicitud de texturas inválida.'
      end
      by_id = {}
      model.materials.each { |material| by_id["material-#{material.entityID}"] = material }
      textures = {}
      skipped = []
      total = 0
      Dir.mktmpdir('planos-santo-texturas', LocalFiles.tmpdir) do |dir|
        ids.uniq.each_with_index do |id, index|
          texture = by_id[id] && by_id[id].texture
          # The total is already spent: the rest is not even read.
          bytes = texture && total < MAX_TOTAL ? texture_bytes(texture, dir, index) : nil
          type = bytes && mime(bytes)
          if type.nil? || bytes.bytesize > MAX_BYTES || total + bytes.bytesize > MAX_TOTAL
            skipped << id
            next
          end
          total += bytes.bytesize
          textures[id] = { 'mime' => type, 'data' => Base64.strict_encode64(bytes) }
        end
      end
      { 'textures' => textures, 'skipped' => skipped }
    end

    # Size first, then the cheapest file the editor can draw.
    def texture_bytes(texture, dir, index)
      width, height = pixels(texture)
      if width && height && [width, height].max > MAX_SIDE
        return nil if width * height > MAX_SOURCE_PIXELS
        small = downscaled(texture, File.join(dir, "textura-#{index}-chica#{small_extension(texture)}"))
        return small if small
        return nil if width * height > FALLBACK_PIXELS
      end
      image_bytes(texture, File.join(dir, "textura-#{index}#{extension(texture)}"))
    end

    # Pixel size of the image (not the texture size in model units); nil when the API does not say.
    def pixels(texture)
      return nil unless texture.respond_to?(:image_width) && texture.respond_to?(:image_height)
      width = texture.image_width
      height = texture.image_height
      width.is_a?(Integer) && height.is_a?(Integer) && width.positive? && height.positive? ? [width, height] : nil
    rescue StandardError
      nil
    end

    # Nearest-pixel reduction to `side` on the longest edge, from Texture#image_rep (SketchUp 2018+), colorized as
    # SketchUp paints it. Rows are copied with the source layout (bits per pixel, order and direction), so the image
    # keeps its look; only 24 and 32 bit images. nil when the API is missing or anything does not add up.
    def downscaled(texture, path, side: MAX_SIDE)
      return nil unless texture.respond_to?(:image_rep) && defined?(Sketchup::ImageRep)
      rep = texture.image_rep(true)
      width = rep.width.to_i
      height = rep.height.to_i
      bits = rep.bits_per_pixel.to_i
      return nil unless [24, 32].include?(bits) && width.positive? && height.positive? && width * height <= MAX_SOURCE_PIXELS
      size = bits / 8
      stride = width * size + rep.row_padding.to_i
      data = rep.data.to_s
      return nil if data.bytesize < stride * (height - 1) + width * size
      scale = [side.fdiv([width, height].max), 1.0].min
      target_width = [(width * scale).round, 1].max
      target_height = [(height * scale).round, 1].max
      columns = Array.new(target_width) { |x| x * width / target_width }
      rows = if size == 4
               Array.new(target_height) { |y| data.byteslice((y * height / target_height) * stride, width * 4).unpack('V*').values_at(*columns).pack('V*') }
             else
               offsets = columns.flat_map { |x| [x * 3, x * 3 + 1, x * 3 + 2] }
               Array.new(target_height) { |y| data.byteslice((y * height / target_height) * stride, width * 3).unpack('C*').values_at(*offsets).pack('C*') }
             end
      small = Sketchup::ImageRep.new
      small.set_data(target_width, target_height, bits, 0, rows.join)
      small.save_file(path)
      File.file?(path) && File.size(path).positive? ? File.binread(path) : nil
    rescue StandardError
      nil
    end

    # The texture as SketchUp paints it (colorized when the material tints it).
    def image_bytes(texture, path)
      texture.write(path, true)
      File.file?(path) && File.size(path).positive? ? File.binread(path) : nil
    rescue StandardError
      nil
    end

    def extension(texture)
      name = texture.respond_to?(:filename) ? texture.filename.to_s : ''
      ext = File.extname(name).downcase
      EXTENSIONS.include?(ext) ? ext : '.png'
    end

    # A reduced photo goes as JPEG (small); an image that may carry transparency keeps PNG.
    def small_extension(texture)
      %w[.png .gif .webp].include?(extension(texture)) ? '.png' : '.jpg'
    end

    # By content, never by file name: only formats the editor can decode.
    def mime(bytes)
      head = bytes.byteslice(0, 12).to_s.b
      return 'image/png' if head.start_with?("\x89PNG\r\n\x1A\n".b)
      return 'image/jpeg' if head.start_with?("\xFF\xD8\xFF".b)
      return 'image/gif' if head.start_with?('GIF8'.b)
      return 'image/bmp' if head.start_with?('BM'.b)
      return 'image/webp' if head.start_with?('RIFF'.b) && head.byteslice(8, 4) == 'WEBP'.b
      nil
    end
  end
end
