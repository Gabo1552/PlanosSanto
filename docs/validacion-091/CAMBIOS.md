# Candidata 0.9.1 — las fallas que quedaban de la revisión

Base: 0.8.72. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.67 a la 0.8.72 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

No agrega pantallas. Corrige las fallas menores o menos frecuentes que la revisión con agentes de la 0.8.72 había dejado anotadas. El cambio de número (0.8 a 0.9) no cambia el formato de nada: los archivos y la biblioteca son los mismos.

## Correcciones

### Medidas del taller

1. «Está bien» vale solo para lo que se miró: si después cambia el divisor o aparece otra junta, el aviso vuelve.
2. Tres módulos de 600 sobre una misma base o tapa ya no se leen como uno de 1800.
3. Se usa lo elegido en Herrajes: una hoja corrediza, una puerta que abre hacia arriba, o una pieza con otro nombre marcada como puerta.
4. En un mueble en L se controlan las dos alas.
5. La luz no cuenta un piso con obra adelante ni un estante con una faja de refuerzo pegada.
6. Se avisan los frentes que se pisan más de 20 mm.
7. Se controla un módulo con el piso en ranura, apenas corto o apoyado en el lateral de al lado; un par de hojas desparejo se propone emparejado.
8. Un anafe, un horno o un televisor no se controlan como placa. Los límites aceptan «mm» y guiones.
9. En un modelo nuevo, lo marcado «Está bien» sigue valiendo al guardarlo por primera vez.

### Agujeros y fichas

10. Avisa si la base del pistón cae sobre un estante u otra pieza.
11. Avisa si la corredera telescópica queda por encima o por debajo de la caja del cajón, y dice entre qué alturas va.
12. Un pistón «de fuerza inversa» no se elige para levantar una puerta; «para puertas de 6 kg» no se lee como 60 N; un juego de dos no se compra como si fuera uno.
13. En una puerta armada con varias piezas, la ventana muestra el cierre, el codo y la fuerza que ya tenía.

### Tornillos, barras y patas

14. Un escritorio en L lleva los tornillos de sus dos tapas regrosadas; en un placard con escritorio, los de la tapa del escritorio.
15. Las «patas» de placa de un escritorio cuentan como laterales. Lo que se deja afuera por el nombre se dice en la tarjeta.
16. Un perfil U o un tubo cuadrado se compra con sus dos medidas, y no como redondo.
17. Las fichas «10 a 15 cm» y «25 x 0,8 mm» se leen bien.
18. Un agujero de paso en un lateral no duplica los tornillos de la unión.

### Copia por si se cierra SketchUp

19. «No son de este archivo» vale para lo que había en la copia. Lo que se edite después se vuelve a ofrecer.
20. Recuperar o descartar una copia vieja no borra los muebles que ese archivo no tiene: siguen esperando al autoguardado.
21. Si el mismo archivo se guardó desde otra computadora, la copia pregunta en vez de borrarse o pisar lo guardado.
22. Cerrar un archivo sin guardarlo y volver a abrirlo en el mismo SketchUp ofrece la guía que estaba solo en el modelo.
23. Si la copia no se pudo traer, el aviso dice eso y no que hay una guía más nueva.

## Supuestos a confirmar

- La telescópica se avisa cuando su eje queda a menos de 8 mm del canto de la caja.
- La base del pistón se toma de 24 × 24 mm para ver si choca. Es una estimación: depende del modelo que usen.
- Siguen sin confirmar: 4 tornillos de 30 por frente de cajón, 10 en la tapa regrosada, 4 mm por corte de barra y las dos telescópicas a la par con un lateral más atrás.

## Límites conocidos

- Algunos avisos de medidas dados por buenos en versiones anteriores (módulos y luces entre frentes) pueden aparecer una vez más.
- Con el mismo archivo abierto en dos SketchUp a la vez, el segundo puede ofrecer lo que el primero todavía está editando.
- Una guía guardada y después deshecha con Ctrl+Z puede volver a ofrecerse.
- «Guardar como» encima de un archivo que tenía su propia copia reemplaza esa copia.

## Pruebas

- Resultado local: 1268 pruebas unitarias, 471 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Son pruebas con muebles sintéticos y dobles de SketchUp. **No es SketchUp:** falta comprobarlo ahí.
