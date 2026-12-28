# Candidata 0.8.61 — Altura de bisagras

Base: 0.8.60 (`cddf592`), aprobada por el taller. Estado de esta candidata: **pendiente de comprobar en SketchUp**.

Antes la altura de las bisagras era fija: la primera y la última a 100 mm de las puntas y el resto parejo. No se podía cambiar ni salía impresa. El TXT, las medidas y las cantidades no cambian.

## En Herrajes

1. Cada puerta muestra la altura de sus bisagras, del canto de abajo de la puerta al centro de cada una.
2. «Cambiar» deja escribir cada altura. «Automáticas» vuelve atrás.
3. «Usar en las otras puertas igual de altas» copia las alturas dentro del mueble.
4. Avisa si una bisagra choca con un estante u otra pieza, si a esa altura no hay lateral donde atornillar la base, o si dos quedan a menos de 60 mm.
5. El lado y las alturas se guardan con la guía.

## En el modelo

1. «Colocar en el modelo» dibuja cada bisagra a la altura escrita.
2. Si después cambiás una altura, avisa que hay que volver a colocar.

## La hoja de agujeros

1. Sale al final del mueble cuando cambiás una altura. Con las automáticas también se puede pedir: «Sumar a la guía la hoja de agujeros».
2. Trae todas las puertas con bisagras del mueble, vistas por la cara de adentro, con la altura de cada cazoleta.
3. Trae cada lateral o divisor por la cara que se agujerea, con la altura del centro de cada base **medida desde el canto de abajo de esa pieza**.
4. Si varias puertas llevan el mismo código y distintos agujeros, dice dónde va cada una: «a 452 de la izquierda».
5. La hoja 1 no cambia.

## Límites conocidos

- **Las distancias al canto son fijas:** 22 mm del canto de la puerta al centro de la cazoleta y 37 mm del frente del lateral al centro de la base. Si la puerta entra entre los laterales, a los 37 se les suma lo que entra. Confirmarlas con la bisagra que se usa antes de agujerear.
- La cantidad de bisagras sigue saliendo del alto de la puerta. No se puede cambiar.
- Si la puerta cambia y las alturas escritas ya no sirven (otra cantidad de bisagras, o alguna queda fuera de la puerta), vuelven las automáticas y lo avisa.
- Las puertas rebatibles llevan las bisagras arriba y la extensión las calcula de costado. La hoja lo avisa si la puerta es más ancha que alta.
- Una guía con esta hoja no abre en versiones anteriores a la 0.8.61. Si no se usa, la guía sigue abriendo.

## Pruebas

- Resultado local: 1064 pruebas unitarias, 437 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Las cuentas se compararon con muebles sintéticos hechos a mano, derechos, girados y espejados. Se probó con dobles de SketchUp, no dentro de SketchUp.
