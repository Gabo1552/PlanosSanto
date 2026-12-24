# Candidata 0.8.54 — Arreglos pendientes

Base: 0.8.53 (`7fad84a`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: lo que la revisión de la 0.8.52 dejó para después. Una parte sale de comparar el código con lo que la documentación de SketchUp dice de verdad.

## Pincel, dibujo y ventana

1. **Las barras del pincel miden lo mismo en SketchUp 2025 y 2026 que en 2024** con la pantalla de Windows al 125 % o más. Antes salían agrandadas dos veces.
2. **Con un mueble abierto, el resaltado queda donde está la pieza.** Con la pieza misma abierta, el pincel pide cerrar el grupo en vez de decir que no es una placa.
3. La veta automática se calcula bien con un mueble girado y abierto. Antes podía salir para el otro lado.
4. En SketchUp 2026.2, la ventana se puede cerrar después de haber contestado «No».
5. Tab y los números 1 a 6 del pincel funcionan aunque SketchUp para Windows informe mal las teclas modificadoras.
6. Si SketchUp rechaza una corrección en «Dibujar pieza», la pieza anterior no se pierde y el mensaje dice cómo quedó de verdad.
7. El cuentagotas de la paleta toma un material heredado del grupo si ya está vinculado.

## Biblioteca y archivos

8. **Biblioteca dañada:** Materiales muestra la última copia buena, con fecha y cantidad de fichas, y la restaura solo si se confirma. El archivo dañado queda aparte.
9. **Dos SketchUp abiertos:** si el otro guardó otra ficha, la propia se guarda igual. Si cambió la misma, se ve qué dice ahora y qué se escribió, y se elige.
10. La copia de la biblioteca, el paquete ZIP y el informe de materiales se guardan enteros o no se guardan, y reemplazan un archivo anterior como el PDF y el CSV. No dejan elegir los archivos propios de Planos Santo como destino.
11. Los errores al guardar dicen qué hacer: sin permiso, sin lugar, sin red, nombre largo o archivo abierto.
12. El buscador de Materiales y el de la biblioteca en el Taller encuentran las palabras en cualquier orden y sin acentos.

## Planos y nombres

13. **En Exterior, las notas, los códigos y las cotas por pieza van solo sobre lo que se ve.** Lo demás va en Interior. Si se imprime solo Exterior, se avisa qué nota queda sin flecha; el texto sale igual. Las cotas totales no cambian.
14. En el PDF, las líneas ya no tachan los códigos.
15. **Un nombre de más de 80 caracteres se acorta por el medio,** así «…módulo M5» y «…módulo M6» se distinguen. Guardar la guía no cambia en SketchUp un nombre que nadie editó.
16. En Windows, al abrir otro modelo y volver, se ofrece seguir con lo que no estaba guardado. Se comprueba que sea el mismo archivo.
17. Piezas y Maderera tardan menos en obras grandes. Con 2400 piezas simuladas, de 14,5 a 5 segundos.

## Autoprueba

18. «Probar en este SketchUp…» hace 15 comprobaciones: suma el resaltado con un grupo abierto. El informe anota la medida y la escala de la vista.

## TXT de la maderera

Igual que en la 0.8.53 en los modelos de prueba. La única diferencia posible es una pieza con nombre de más de 80 caracteres: el detalle conserva el final, con un guion en el medio, en vez de cortarse.

## Pruebas

- Nuevas: `archivos_0854_test.rb`, `materiales-archivos-0854.spec.ts`, `volver-modelo-0854.spec.ts`, `exterior-visible-0854.test.ts` y `nombres-largos-0854.test.ts`, más casos en pincel, dibujo, veta, cierre de la ventana y autoprueba.
- Se corrigieron dobles que tapaban errores: vista en píxeles lógicos, coordenadas con un grupo abierto, cierre en 2026.2, teclas modificadoras, temporizador que se repite y operación encadenada.
- Pruebas anteriores que cambiaron: las que pedían códigos o cotas de piezas tapadas en Exterior, las que fijaban que un archivo no se reemplaza y las de una corrección fallida en «Dibujar pieza».
- Resultado local: 903 pruebas unitarias, 411 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan. En las dos primeras pasadas falló una de pantalla cada vez, y las dos eran de la prueba: una exigía que el informe de materiales no reemplazara un archivo anterior, y otra apretaba Tab mientras la paleta aplicaba un material. Se corrigieron y se repitió la serie completa.

## Límites

- **Nada se probó dentro de SketchUp ni en Windows.** Los errores de disco, permiso y red están simulados.
- El arreglo del cierre en 2026.2 es una suposición: la documentación no dice que alcance.
- El arreglo de las teclas cubre un caso posible, no uno confirmado.
- Con grupos abiertos uno dentro de otro, la documentación no aclara cómo se informa lo de afuera.
- Imprimiendo solo Exterior, una cota por pieza de una pieza tapada no se dibuja y no se avisa. La medida está en la tabla.
- Dos nombres largos que solo difieren en el medio pueden verse iguales en el PDF. En Muebles se ve el entero.
- Un modelo que nunca se guardó como archivo no se puede reconocer al volver.
