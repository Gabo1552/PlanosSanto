# Entrega 0.8.50 — zócalos a lo largo y menos trabas en todas las secciones, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.50-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.49: la veta de los zócalos va a lo largo; actualizar y generar no cierran la guía ni pierden lo editado; una pieza renombrada en SketchUp entra a la guía con aviso; el PDF ofrece «Guardar y exportar»; los avisos llevan a donde se corrige; Pintar y Dibujar pieza piden menos pasos. En el TXT cambia solo la línea de los zócalos con veta. **Las correderas agregadas a mano ahora se leen en pares: revisar las cargadas por unidad.** Validar con `docs/validacion-0850/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.50-Validacion-Local.zip`).

---

# Entrega 0.8.49 — los 19 problemas graves de la revisión por sección, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.49-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.48: entrar a Muebles no achica la guía y el módulo escrito a mano se conserva; ver una pieza en SketchUp no bloquea el resto; se puede crear la ficha de un canto sin guardar la guía; un canto sin vincular sale «?» en el PDF y «Revisar» en Piezas; Maderera separa los cantos por ancho y avisa las piezas sin ubicar; herrajes por nombre más precisos; el doble clic en Pintar elige el material correcto. El TXT no cambia. Escribir otro módulo cambia el nombre del grupo en SketchUp si ya traía uno. Validar con `docs/validacion-0849/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.49-Validacion-Local.zip`).

---

# Entrega 0.8.48 — los cantos siempre a la vista en Muebles, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.48-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.47: Muebles muestra los cantos en todas las filas, dice por qué cuando no los puede leer y marca los pintados con un material que no es de tipo canto; volver a generar ya no los borra, y lo pesado fuera de los muebles elegidos no impide leerlos. En un modelo muy grande el TXT de Maderera puede llevar cantos que antes salían en 0: revisarlo antes de pedir. Validar con `docs/validacion-0848/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.48-Validacion-Local.zip`).

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.47 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
