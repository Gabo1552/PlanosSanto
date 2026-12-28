# Entrega 0.8.59 — el material se crea aunque SketchUp no escriba la miniatura, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.59-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.58: corrige la falla que encontró la autoprueba en SketchUp 26.2, donde un material de foto no se creaba si SketchUp no escribía su miniatura. El TXT no cambia. Validar con `docs/validacion-0859/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.58 — medidas, herrajes y nombres que confundían, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.58-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.57: Largo y Ancho van en el mismo orden en la hoja A4 y en el TXT; dos piezas con el recorte en distinto lugar no se juntan; las puertas y frentes fijos o falsos no suman herrajes; las correderas de islas se miden con el lugar real; la puerta de un esquinero ya no se propone como divisor; Maderera avisa si dos muebles tienen el mismo módulo; y los estantes regulables se eligen de una lista. El TXT no cambia. Validar con `docs/validacion-0858/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.58-Validacion-Local.zip`).

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.57 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
