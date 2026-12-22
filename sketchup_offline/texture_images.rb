# frozen_string_literal: true
require 'base64'
require 'tmpdir'
require_relative 'catalog_store'

module PlanosSanto
  # 0.8.40: la imagen real de la textura de cada material que pinta el plano, para que la guía A4 y el visor dibujen
  # la textura y no su color promedio. Solo lectura: Texture#write a una carpeta temporal propia; no toca el modelo.
  # Un material sin textura, una imagen que el navegador no sabe leer (TIFF, TGA…) o una demasiado pesada queda en
  # `skipped` y el plano lo sigue pintando con su color.
  module TextureImages
    MAX_IDS = 200
    MAX_BYTES = 8 * 1024 * 1024
    MAX_TOTAL = 30 * 1024 * 1024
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
          bytes = texture && image_bytes(texture, File.join(dir, "textura-#{index}#{extension(texture)}"))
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
