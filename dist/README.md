# Entrega 0.8.52 — autoprueba dentro de SketchUp, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.52-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. **Lo primero: en un modelo nuevo y vacío, Extensiones > Planos Santo > «Probar en este SketchUp…» y mandar el informe.** Sobre la 0.8.51: el aviso de TXT viejo no se pierde al salir de Maderera y tiene en cuenta la veta de la placa; una sección plegada de Piezas se imprime entera y la hoja dice si el listado es parcial; el CSV dice por qué un canto quedó «Sin leer». El TXT no cambia. Validar con `docs/validacion-0852/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.52-Validacion-Local.zip`).

---

# Entrega 0.8.51 — limpieza visual de todas las secciones, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.51-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.50: cada dato se muestra una sola vez, los botones y buscadores son iguales en todas las secciones y nada se corta en una ventana angosta; el listado de Piezas se imprime en menos hojas y sin cortar filas; en Interior el pie aclara que la profundidad incluye las puertas. El TXT no cambia. **«Quitar canto» ahora también saca la pintura suelta del borde señalado y lo devuelve a su placa, con un solo Deshacer.** El SKU automático de una ficha creada desde el modelo sigue al nombre. Validar con `docs/validacion-0851/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.51-Validacion-Local.zip`).

---

# Entrega 0.8.50 — zócalos a lo largo y menos trabas en todas las secciones, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.50-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.49: la veta de los zócalos va a lo largo; actualizar y generar no cierran la guía ni pierden lo editado; una pieza renombrada en SketchUp entra a la guía con aviso; el PDF ofrece «Guardar y exportar»; los avisos llevan a donde se corrige; Pintar y Dibujar pieza piden menos pasos. En el TXT cambia solo la línea de los zócalos con veta. **Las correderas agregadas a mano ahora se leen en pares: revisar las cargadas por unidad.** Validar con `docs/validacion-0850/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.50-Validacion-Local.zip`).

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.49 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
