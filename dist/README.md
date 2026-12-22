# Entrega 0.8.47 — una sola vista, código solo de la elegida y actualización automática, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.47-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.46: el visor de Muebles muestra solo el código de la pieza elegida; Planos A4 tiene un único selector de vistas y abre en Interior con las cotas totales; los cambios de SketchUp se leen solos conservando lo que no se guardó, y la franja de análisis desactualizado solo aparece si falla tres veces. Las guías viejas de dos vistas abren en Interior; una guía guardada con «Exterior + interior» en esta versión no la abre una anterior. Validar con `docs/validacion-0847/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.46). Producción no aprobada; SketchUp 2022 sin probar.

---

# Entrega 0.8.46 — robustez: guardado, modelos grandes y archivos, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.46-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.45: guardar la guía ya no falla por un objeto pesado fuera del mueble, se conservan los datos de otra versión u otra PC, abrir Materiales no escribe en el modelo y los nombres ya puestos pasan a la definición cuando es seguro; el pincel admite hasta 50.000 apariciones y el análisis 20.000, Piezas y Herrajes no releen si nada cambió, las texturas grandes se achican y los respaldos se podan; al releer el modelo se pueden conservar los cambios sin guardar y ninguna exportación pisa un archivo sin preguntar. Sigue el tope de 200.000 vértices o triángulos del análisis. Validar con `docs/validacion-0846/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.45). Producción no aprobada; SketchUp 2022 sin probar.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.45 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
