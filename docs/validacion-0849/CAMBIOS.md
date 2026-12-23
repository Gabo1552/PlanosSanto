# Candidata 0.8.49 — Los 19 problemas graves de la revisión por sección

Base: 0.8.48 (`aa73052`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: una revisión de las ocho secciones con la interfaz real sobre un SketchUp simulado. Los problemas ya estaban en versiones anteriores, salvo el texto «Sin canto» del punto 5.

## Muebles y ventana

1. **Elegidos.** Entrar a Muebles con algo seleccionado en SketchUp reemplazaba lo elegido, y al guardar la guía quedaba con menos muebles. Ahora se respeta lo tildado a mano. La guía guardada abre completa, suma lo seleccionado y muestra ese mueble. Sin nada elegido, abre la selección, como antes.
2. **Módulo a mano.** Si el nombre del mueble ya traía un módulo, el escrito a mano se perdía al releer. Ahora escribir M08 en «SB M7 Bajo» deja «SB M08 Bajo», también en SketchUp al guardar.
3. **Ver una pieza en SketchUp** dejaba su grupo abierto y bloqueaba guardar, PDF, veta y Maderera. Ese grupo se cierra solo con la próxima acción. Uno que abrió el operador, o donde cambió algo, no se toca.
4. **Ctrl+S y Ctrl+Shift+E** funcionan desde cualquier campo, también desde una lista.
5. **Lado pintado con otra placa:** decía «Sin canto». Ahora dice «Revisar» con el nombre de la placa, en Muebles, Piezas y el PDF. En el TXT sigue sin canto.

## Materiales

6. **Ficha y vínculo con la guía sin guardar:** se permiten. Solo escriben el vínculo del material, en una operación de Deshacer, y conservan lo editado. Pintar sigue pidiendo guardar.
7. **Ficha de canto creada desde un material:** carga los espesores y anchos estándar. Si falta algo para Maderera, el aviso lo dice. El precio que se cargaba ahí se perdía; ahora se guarda.
8. **Precio:** «1500.50» se guardaba como 150050. El punto separa miles solo en grupos de tres. Lo dudoso da error en el campo.

## Planos A4 y Piezas

9. **PDF con placa y cantos:** un canto sin vincular o sin leer salía «0 = sin canto». Sale «?» con su leyenda, y el cartel de la hoja lo cuenta.
10. **Piezas** marca «Revisar» en la fila, con el material y el motivo, y lleva a Materiales. No suma esos metros.

## Maderera (el TXT no cambia)

11. El aviso de cantos nombra el material y las piezas, y abre su ficha.
12. **Total de cantos:** una fila por canto y ancho de rollo. Antes sumaba juntos 22 y 45 mm.
13. **Placas a comprar:** «1 + 1 pieza sin ubicar». Antes podía decir 0. El aviso se repite al exportar.
14. **Espesor fuera de la ficha:** se marca, sin bloquear.
15. **Ajustes de corte:** aceptan coma o punto y se aplican al salir o con Enter. Lo inválido vuelve al último valor, con el motivo.

## Herrajes y Pintar

16. Se reconocen «Frente de cajón», «Frentes de cajones» y variantes.
17. «Refuerzo puerta», «Marco puerta» y similares ya no suman bisagras. La corrediza lleva tirador sin bisagras, con un aviso. Cada pieza tiene «No lleva herrajes», que se puede deshacer.
18. No se sugiere un contrafrente como frente, ni una pieza detrás del frente ya reconocido de su cajón. Una puerta con un cajón interior detrás se sigue sugiriendo.
19. **Pintar:** el doble clic elegía otro material porque la lista se reordenaba. El aviso de espesor nunca aparecía: ahora compara con todos los espesores de la ficha.

## Pruebas

- Nuevas en Ruby: cierre del grupo mostrado (tres casos), lado pintado con otra placa, lados para revisar y texto exacto del TXT, ficha y vínculo con la guía sin guardar, espesores en el pincel.
- Nuevas en Vitest: qué abre Muebles, módulo en el nombre, marca «?», «Revisar», tabla por ancho, precio, nombres de herrajes.
- Nuevas en Playwright: `muebles-0849`, `cantos-revisar-0849` y `materiales-guia-sin-guardar`, más casos en Maderera, Herrajes y Pintar.
- Cambiadas porque fijaban lo anterior: atajos en listas y notas, bloqueo del vínculo por guía sin guardar, canto nuevo sin medidas, valores con coma y textos de avisos de Maderera, y fichas irreales del pincel.
- Treinta y tres TXT de tres casos, iguales byte a byte antes y después.

## Límites

- Renombrar el módulo a mano cambia el nombre del grupo en SketchUp cuando ese nombre ya traía uno.
- Con una guía de muchos muebles, entrar a Muebles los lee todos; antes leía solo los seleccionados.
- «No lleva herrajes» saca los de la fila entera, no los de una sola copia.
- El sistema de la puerta corrediza se agrega a mano.
- El CSV de Piezas no cambió: sigue diciendo «Sin leer», sin el motivo.
- Los zócalos largos con veta siguen saliendo verticales, por la regla general.
- El cierre del grupo y las coordenadas con un grupo abierto se probaron solo con dobles.
