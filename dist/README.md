# Entrega 0.8.61 — altura de bisagras, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.61-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.60: en Herrajes se escribe la altura de cada bisagra, se dibuja ahí en el modelo y la guía suma una hoja con los agujeros de las puertas y los laterales. El TXT no cambia. Validar con `docs/validacion-0861/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.60 — más simple, APROBADA POR EL TALLER

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.60-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.59: la hoja impresa no repite el corte ni los avisos; cada sección tiene un solo botón principal; «Actualizar desde el modelo» está en Opciones; y Planos A4 arma las guías al abrirla. El TXT no cambia. Validar con `docs/validacion-0860/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.59 — el material se crea aunque SketchUp no escriba la miniatura, COMPROBADA EN SKETCHUP

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.59-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.58: corrige la falla que encontró la autoprueba en SketchUp 26.2, donde un material de foto no se creaba si SketchUp no escribía su miniatura. El TXT no cambia. La autoprueba pasó completa en SketchUp 26.2 y las medidas se compararon a mano. Detalle en `docs/validacion-0859/VALIDACION_LOCAL.md`.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.59 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
