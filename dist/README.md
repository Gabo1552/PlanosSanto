# Entrega 0.8.64 — rieles del ancho de cada corrediza, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.64-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.63: al tocar una puerta con Corrediza, los rieles de arriba y abajo miden lo mismo que esa puerta; con dos o tres hojas, cada una lleva los suyos. El botón «Pintar» se lee con el cursor encima. Lo demás no cambia. Validar con `docs/validacion-0864/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.63 — herrajes como el pincel e interfaces más limpias, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.63-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.62: la herramienta «Herrajes» se usa como la de pintar: se elige Puerta, Cajón, Corrediza o Quitar en la vista y cada clic en una pieza crea sus herrajes según su tamaño, sin generar guías antes. Reemplaza a «Colocar tocando». Se ordenaron todas las secciones y la hoja A4. El TXT y las medidas no cambian. Validar con `docs/validacion-0863/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.62 — cantos desde la pieza y herrajes tocando, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.62-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.61: en Muebles se ve y se cambia el canto de cada lado desde la fila de la pieza; en Herrajes, «Colocar tocando» pone solo las bisagras o las correderas de la pieza tocada; se reconocen los listones y la obra admite tres caracteres. El TXT no cambia. Validar con `docs/validacion-0862/VALIDACION_LOCAL.md`.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.61 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
