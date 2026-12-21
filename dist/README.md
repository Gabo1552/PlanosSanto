# Entrega 0.8.42 — correcciones críticas de la revisión integral, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.42-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.41: el CSV, el paquete de obra, Piezas, Herrajes y el TXT usan los mismos nombres y códigos que el PDF (lo que se ve en la ventana, aunque no esté guardado); el pincel pregunta antes de renombrar u ocultar una pieza dentro de un módulo copiado y deja de tratar los herrajes 3D como piezas; el PDF A4 ya no se bloquea con medidas de 1000 mm o más con decimales; un cajón ya no cuenta correderas y tiradores dos veces; no se puede analizar con un grupo abierto; menos confirmaciones innecesarias, Maderera sin errores la primera vez y atajos Alt+1…7 en el orden del riel. Validar con `docs/validacion-0842/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.41). Producción no aprobada; SketchUp 2022 sin probar.

---

# Entrega 0.8.41 — Herrajes aparte, nombre en instancia y definición, visor de placas, pintura con el material actual e interfaz más limpia, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.41-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.40: módulo «Herrajes» propio con herrajes agregados a mano por mueble (se guardan con la guía y suman al CSV y al paquete de obra); el nombre de la pieza va a la instancia y a la definición (solo se separan las piezas que se renombran); Maderera con visor de placas a escala, miniaturas y ajustes plegables; el pincel muestra de qué está pintada la pieza bajo el cursor y qué aplica el clic; Inicio, Materiales, Muebles, Planos A4 y Piezas con menos texto y botones. Validar con `docs/validacion-0841/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.40). Producción no aprobada; SketchUp 2022 sin probar.

---

# Entrega 0.8.40 — el plano con la textura real del material, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.40-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.39: el PDF A4 y el visor de Planos A4 dibujan la imagen real de la textura de cada material (recortada a cada cara, con la misma orientación y escala que en SketchUp) en lugar de su color promedio. Si no hay imagen o no se puede leer, la cara sigue con su color. Solo lee el modelo. Validar con `docs/validacion-0840/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.39). Producción no aprobada; SketchUp 2022 sin probar.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.39 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
