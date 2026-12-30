# Entrega 0.8.67 — fuerza de los pistones según el peso de la puerta, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.67-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.66: en las puertas que abren hacia arriba calcula el peso, elige la fuerza de los pistones con la tabla de Häfele, avisa si no alcanza y la pasa a la compra. La ficha de un pistón tiene que decir su fuerza en el nombre. El TXT no cambia. Validar con `docs/validacion-0867/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.66 — codo de las bisagras, control de la caja y medidas de ficha, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.66-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.65: cada puerta lleva bisagra codo 0, 9 o 18 según cuánto tapa del lateral, Herrajes avisa si la caja del cajón no da para la corredera elegida, y la corredera oculta y el pistón van con medidas de ficha de Häfele. No se consiguió la de Grupo Euro: comparar con la plantilla antes de perforar. El TXT no cambia. Validar con `docs/validacion-0866/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.65 — correderas ocultas, cierre, alturas y pistones, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.65-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.64: las correderas son telescópicas u ocultas, bisagras y correderas llevan cierre común o suave, se escribe la altura de cada una y las puertas que abren hacia arriba llevan pistones. Las medidas de ocultas y pistones son una guía general: confirmarlas con la ficha. El TXT no cambia. Validar con `docs/validacion-0865/VALIDACION_LOCAL.md`.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.64 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
