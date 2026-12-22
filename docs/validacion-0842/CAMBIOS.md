# Candidata 0.8.42 — Correcciones críticas de la revisión integral de la 0.8.41

Base: 0.8.41 (`16064f7`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: revisión integral de la 0.8.41 (seis áreas, 114 hallazgos). Esta candidata corrige los críticos y la mayoría de los altos de bajo riesgo. Los identificadores (FUN-, HER-, SAL-, UX-, RB-) son los de esa revisión.

## 1. Las salidas usan los nombres y códigos de la ventana (FUN-01, FUN-02, FUN-13)

- **Qué había:** Piezas, el CSV, el paquete de obra, Herrajes y el TXT de la maderera tomaban nombres y códigos de la **última guía guardada**; Muebles, Planos A4 y el PDF, de lo editado en la ventana. Sin guía guardada el CSV y el paquete salían sin códigos mientras el PDF traía P01, P02; un renombrado sin guardar salía nuevo en el PDF y viejo en el CSV.
- **Cambio:** las acciones `cutlist`, `obra_json`, `maderera_boards` y `maderera_txt` reciben la guía de la ventana (las mismas ediciones que se mandan al guardar o al exportar el PDF), validada igual que al guardar (`GuideStore#window_guide`) y **nunca escrita** en el modelo. Sin ella, todo sigue como antes. Piezas, el CSV y el paquete traen siempre código (`P01` o `M04·P01`, igual que el PDF) y el nombre de mueble editado; el listado se ordena por código.
- Piezas y Herrajes vuelven a leer después de Guardar guía (Ctrl+S), al regenerar y cuando cambian nombres, códigos o módulo (no en cada tecla).
- El aviso y el punto del riel de Herrajes se prenden solo por herrajes agregados a mano sin guardar, y siguen al volver al módulo.
- Si un nombre quedó vacío en Muebles, Piezas y Herrajes muestran «…Corregilo en Muebles.», como el PDF; la maderera usa entonces la guía guardada y mantiene el aviso.

## 2. Pincel en la vista (HER-03, HER-04, HER-05, HER-06, HER-07, HER-10, HER-12, HER-16, HER-17, HER-18)

- **Renombrar u ocultar dentro de un módulo copiado (crítico):** antes cambiaba todas las copias del módulo sin aviso. Ahora, si algún contenedor del camino tiene más de una aparición, pregunta «Esta pieza está dentro de «Bajo 60», que tiene 3 copias. Se va a renombrar en las 3. ¿Seguir?» (lo mismo al ocultar). «No» no toca el modelo.
- El mensaje de renombrar dice si la pieza se separó de sus copias y muestra las notas del plan.
- **Herrajes 3D:** ya no se marcan como piezas sin placa en «Resaltar lo que falta pintar». Al apuntarlos, el globo y el clic dicen «Esto es un herraje dibujado por Planos Santo, no una pieza.».
- **«Solo esta» dentro de un módulo copiado:** el globo lo avisa antes del clic («Está dentro de «Bajo 60» (2 copias): hacé único el módulo para pintar solo esta.») en lugar de prometer y rechazar después.
- **Teclas 1–6:** eligen solo entre los recientes y nunca instalan un material de la biblioteca.
- **Paleta completa:** arranca en «Solo esta» (antes, la primera vez, en «todas las copias»).
- **Transparencia (rayos X):** si la activó el pincel (menú o paleta), vuelve al valor anterior al salir; antes quedaba guardada en el modelo.
- **Cuentagotas:** se cierra si SketchUp deja de informar Alt (Alt+Tab), cuando la plataforma lo informa.
- **Barra de estado:** el resultado de cada acción queda 3 s y después vuelve el resumen.

## 3. Dibujar pieza (HER-21)

- La instancia y la definición llevan el mismo nombre, «Pieza 1», «Pieza 2»… (el primer número libre). Antes: instancia «Pieza» y definición «Pieza#1».

## 4. PDF A4, paquete de obra y Maderera (SAL-01, SAL-10, SAL-11, SAL-12, RB-12, FUN-14, UX-21)

- **PDF que no se generaba:** una medida de 1000 mm o más con decimales («1.200,5») no entraba en su columna y bloqueaba todo el PDF. Ahora las medidas del PDF van sin separador de miles («1200,5», igual que cotas, CSV y TXT); si una celda igual no entra se achica hasta 6,5 pt y, si aun así no entra, la lista pasa a la hoja de detalle con un aviso. Ninguna medida bloquea la exportación.
- **Numeración:** «Hoja 1b de 1» pasa a contar hojas: «Hoja 1b (2 de 3)»; también en el pie y en el selector del visor.
- **Paquete de obra:** las medidas del mueble se redondean a 0,01 mm (19,05 ya no queda en 19).
- **Guardar el paquete de obra:** ya no aparece un «tiempo agotado» falso mientras el diálogo de guardar está abierto.
- **Maderera:** «1 placa» / «1 pieza» en singular; nombres accesibles de tarjetas y enlaces corregidos (axe).

## 5. Herrajes (FUN-03, FUN-06, FUN-09, UX-17)

- **Cajón contado dos veces:** con un frente elegido como cajón (por la forma o a mano) y una «Del Caj» en el mismo mueble salían 2 pares de correderas y 2 tiradores; ahora 1 y 1. Alcanza al panel, el CSV, el paquete de obra y la colocación en 3D.
- **Lado de las bisagras:** se mantiene al ir a otra sección y volver (dura mientras el diálogo está abierto; no se guarda en el modelo).
- **Quitar un herraje a mano:** el foco pasa a la fila siguiente y el aviso ofrece «Deshacer».
- **Exportar sin lo elegido por pieza:** si no se puede leer lo elegido para los herrajes, el CSV y el paquete se exportan igual, con aviso (antes quedaban deshabilitados).

- **Correcciones de la revisión del PR:** una «Del Caj» elegida como cajón no deja sin contar a las otras «Del Caj» del mueble; el lado elegido se olvida al analizar otro modelo (se conserva al volver a analizar el mismo); si la relectura de lo elegido falla, los herrajes salen por el nombre y no con lo leído antes.

## 6. Flujo (UX-01, UX-02, UX-03, UX-08, UX-14, FUN-05, FUN-11)

- «Descartar cambios» solo aparece si hay ediciones del operador; una guía recién generada (o generada sola) ya no la pide. «Sincronizar nombres» es una preferencia y no marca la guía.
- La confirmación de descarte se cancela al cambiar de sección y ya no apaga los atajos: Ctrl+S, Ctrl+Shift+E, Alt+N y «?» la cierran y actúan.
- **Maderera sin guías:** las genera sola como Piezas y Herrajes; si no se puede, un estado vacío neutro con «Generar guías» / «Ir a Muebles» (sin franjas rojas).
- **Atajos:** Alt+1 a Alt+7 en el orden del riel (Inicio, Materiales, Muebles, Piezas, Herrajes, Maderera, Planos A4).
- **Avisos:** como máximo dos a la vez; los de éxito o información se limpian al cambiar de sección.

## 7. Robustez (RB-02, RB-03)

- **Grupo o componente abierto:** analizar, generar, guardar, PDF, Piezas, paquete de obra, Maderera, veta y colocar herrajes responden «Cerrá el grupo o componente que estás editando (Esc o clic afuera) y volvé a intentar.» sin leer el modelo. Dentro de un contexto abierto SketchUp informa las transformaciones en coordenadas globales y las medidas podían salir mal. Pintar, catálogo, leer y quitar herrajes no se bloquean.
- **Guardado con el diálogo abierto:** si el temporizador de SketchUp repite el mismo pedido mientras el diálogo de guardar está abierto, la repetición se ignora y llega el resultado real (antes podía llegar un «Esperá…»).

## Qué se conserva

- Formatos del CSV (BOM, `;`, coma decimal), del TXT (9 columnas, TAB, CRLF) y del paquete `planos-santo.obra.v1`. Cambia el contenido: ahora llevan los códigos y nombres de la ventana.
- Guías guardadas por versiones anteriores cargan igual. No se agregan atributos nuevos al modelo.

## Límites y pendientes

- Todo probado con dobles. Falta SketchUp real, en particular: la pregunta de copias al renombrar u ocultar, el bloqueo con un grupo abierto, Alt en Windows con SketchUp 2022 y la restauración de la transparencia.
- **Efecto del bloqueo con grupo abierto:** «Usar selección de SketchUp» con un mueble elegido dentro de un grupo abierto ahora da el aviso de cerrar el grupo; pintar dentro de un grupo abierto y volver a analizar también lo muestra.
- **Cambio visible:** Piezas y el CSV ordenan por código y siempre traen código. El paquete de obra lleva el nombre de mueble de la ventana (App Santo empareja por nombre).
- **Rendimiento:** Piezas y Herrajes mandan la guía completa en cada lectura y guardar estando en Piezas relee el modelo una vez más. Medir en un modelo grande.
- Quedan para las próximas candidatas: pincel en vista (Ctrl+clic para todas las iguales, fragmentación de definiciones), salidas (id de mueble para App Santo, SKU, unidad, cantos y veta en el CSV, código de módulo en el TXT), sistema visual y vocabulario, y robustez en modelos grandes.
