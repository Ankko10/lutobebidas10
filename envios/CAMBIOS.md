# Registro de cambios

Lo último va arriba. Antes de una revisión nueva, leé "Aprendido" y "Descartado" para no repetir trabajo.

## 31/12/2026: el local en tres celulares a la vez, pedido por Uriel

- La cuenta del local se puede tener abierta en hasta 3 celulares o navegadores (`cupo` en `api/index.js`). El cuarto no entra y ve por qué; si uno de los tres lleva 1 hora sin uso, toma su lugar. Las de los cadetes siguen en uno.
- Los avisos les llegan a los tres; al que pierde su lugar, no.
- Las pantallas del local comparten la lectura durante 4 segundos: cada una consulta cada 5 con entregas en curso, y tres por separado podían pasar los 500 mil comandos gratis por mes de Upstash. Prueba: `pruebas/tres.js`.

## 28/12/2026: la cuenta del local se libera a la hora, pedido por Uriel

- La cuenta del local se puede tomar desde otro celular después de 1 hora sin uso (antes 12). Las de los cadetes siguen en 12 horas (`horasLibre` en `api/index.js`).
- Tener la app abierta a la vista cuenta como uso. La última vez de uso se anota cada 5 minutos (antes 30), para que la hora sea real. Prueba: `pruebas/sesion.js`.

## 28/12/2026: el seguimiento, separado del panel, pedido por Uriel

- El link del cliente pasa a https://lutobebidas.vercel.app/p/<código>: borrando el final se llega al catálogo, no al ingreso. Los links ya enviados se redirigen.
- Acá queda solo `/estado/<código>`, de lectura. La página del cliente no nombra esta dirección.
- Aprendido: nada para clientes en la misma dirección que el panel.

## 28/12/2026: seguimiento para el cliente, pedido por Uriel

- El catálogo agrega al mensaje de los envíos "Seguimiento: <link>". Al pegar el mensaje, el pedido queda unido a ese link sin ningún paso más para el local.
- El cliente ve: esperando confirmación, esperando transferencia, confirmado, en camino, llegó, entregado, no se pudo entregar o cancelado. Nunca ve la dirección, el teléfono, el nombre, el cadete ni las observaciones.
- Definido por Claude: sin "en preparación" (nadie marca ese paso), sin retiros (no se cargan acá) y sin mapa (el GPS se corta si el cadete cierra la app).
- "Enviar seguimiento", al tocar un pedido: abre WhatsApp con el link ya escrito. Todo pedido tiene link, también el cargado a mano. Sin teléfono, WhatsApp pregunta a qué chat mandarlo.
- Si el mismo mensaje se carga dos veces, el link sigue al pedido que quede. Los terminados guardan su final 90 días.
- Prueba: `pruebas/seguimiento.js`.

## 26/12/2026 (noche): una sola barra para la dirección, pedido por Uriel

- Al abrir "Pedido nuevo" se ve solo "Dirección o mensaje". El mapa aparece cuando hay una dirección y "Dirección" al tocar Corregir, al editar o si el mensaje no se entendió.

## 26/12/2026 (noche): escribir la dirección o pegar el mensaje, pedido por Uriel

- El primer cuadro muestra en gris "San Martín 2500 / o copiar mensaje de wsp" y se llama "Dirección o mensaje".
- Antes leía letra por letra: al escribir "San Martín 25" se cerraba con la altura incompleta. Ahora lo pegado se lee al instante y lo escrito, al tocar Enter o salir del cuadro. Prueba: `pruebas/escribir.js`.

## 27/12/2026: una cuenta en un solo celular, pedido por Uriel

- Si la cuenta está abierta, el segundo celular no entra y ve por qué. Se libera al tocar Salir en el primero; sin señal, Salir avisa y no cierra a medias.
- Celular perdido (definido por Claude): el local cierra la sesión del cadete desde Cadetes, y ese celular deja de recibir avisos. Toda cuenta sin uso durante 12 horas se puede tomar desde otro (la del local, 1 hora desde el 28/12).
- Las sesiones abiertas antes de este cambio siguen: con cada cuenta queda el primer celular que abra la app.
- Aprendido: al abrir, la app manda varios pedidos juntos; si dos anotan la misma sesión a la vez, el segundo tiene que volver a leer antes de rechazar. En iPhone, Safari y la app instalada cuentan como dos lugares distintos. Prueba: `pruebas/sesion.js`.

## 26/12/2026: teléfono del cliente y combos, pedido por Uriel

- La página de pedidos exige el teléfono solo si es envío. Sin él no deja mandar ni copiar. Viaja en el mensaje como "Teléfono: 3425550147", y Envíos lo lee de ahí.
- En Envíos el teléfono está a la vista al cargar (no es obligatorio) y el local puede llamar desde el detalle. El cadete ya podía llamar.
- Los productos se muestran con "2x" y los combos van enmarcados. Es combo si el nombre tiene "+" o dice combo o promo.
- Aprendido: un número sin característica se toma como de Santa Fe (342), y se aceptan 0, 15 y 54. Prueba: `pruebas/telefono.js`.

## 25/12/2026: precio del envío, pedido por Uriel

- Casilla "Precio del envío" con el recomendado en gris. Vacía, se cobra el recomendado; con 0, es sin cargo.
- Escala: menos de 15 cuadras $3.000 y de 15 a 30 $4.000 (dichos por Uriel); después $1.000 más cada 15 cuadras (definido por Claude). Está en `precio()` de `mapa.js`.
- Las cuadras se cuentan de a 100 metros, por calle y por el camino más corto desde el local, sin mirar las manos.
- El total del catálogo no trae el envío: se suma aparte, y el cadete cobra y rinde todo junto. Si el mensaje dice "con envío" al lado del total, no se suma otra vez.
- Un pedido cargado antes de este cambio queda sin envío. Prueba: `pruebas/precio.js`.

## 25/12/2026: elegir a dónde ir, pedido por Uriel

- Antes del usuario y la contraseña se elige Envíos, Catálogo o Editor del catálogo. Con la sesión abierta se entra directo a Envíos.
- El editor es otra página y mantiene su propia contraseña.

## 25/12/2026: correcciones pedidas por Uriel

- "En efectivo" solo aparece si hay plata cobrada: un $0 en las tarjetas vacías confundía.
- El historial (Terminados, Hechos y Otro día) muestra solo lo entregado. Lo borrado o cancelado en camino no aparece. Lo cancelado se sigue guardando 90 días en la base, pero no se muestra.
- Aprendido: no mostrar cifras en cero que no ayudan a decidir nada. Prueba: `pruebas/historial.js`.

## 25/12/2026: revisión con herramientas abiertas

Guías usadas, todas con licencia MIT. Se leyeron y se aplicaron sus reglas; no se copió código ni se agregó ninguna dependencia.

| Guía | Versión | Para qué sirvió |
|---|---|---|
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | 82d613b | Sensación de app en el celular, movimiento y datos extremos |
| [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) | 434b7f9 | Reglas de formularios, textos y botones |
| [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) | afa8da9 | Velocidad y seguridad (no pidió cambios) |
| [kishorkukreja/awesome-supply-chain](https://github.com/kishorkukreja/awesome-supply-chain) | be997b2 | Última milla: horario de llegada y aviso al cliente |
| [upstash/redis-js](https://github.com/upstash/redis-js) | d7261e2 | Uso de la base (no pidió cambios) |

Cambios:

- Logística: cada parada del viaje muestra en cuánto llega, contando las entregas de antes (3 minutos cada una).
- Logística: lo asignado después de que el cadete salió va al final, como "próxima salida". Antes se mezclaba con lo que ya llevaba encima.
- Logística: la sugerencia de cadete cuenta que tiene que terminar y volver al local a buscar el pedido.
- Logística: el local puede avisar la demora también a los clientes que siguen; el WhatsApp del cadete se abre con el mensaje escrito.
- Diseño: un texto largo sin espacios (un link pegado) ya no desborda la pantalla. Montos de siete cifras entran en su lugar.
- Diseño: cambiar de sección es más rápido (de 0,6 a 0,4 segundos como máximo). Mantener apretado un botón ya no selecciona el texto.
- Sistema: si se cierra un pedido a medio cargar, aparece "Seguir" y no se pierde lo escrito.
- Sistema: un aviso repetido del mismo pedido vuelve a sonar. En Android el teclado ya no tapa el botón de guardar.

Descartado, con el motivo:

- Cambiar el orden de entrega para priorizar al que más espera: en 1.500 viajes simulados con el mapa real, las entregas de más de 45 minutos bajaban de 43,6 % a 43,1 % y el recorrido se alargaba.
- Firma o foto de entrega, horarios a elección y puntos de retiro: agregan pasos que nadie pidió.
- Lectura desde copias regionales de la base: hay un solo local.

Aprendido:

- Probar siempre con un link pegado, 600 letras sin espacios y montos de siete cifras: `pruebas/exigida.js`.
- Mirar las capturas aunque las pruebas pasen: el primer arreglo de textos largos partía "Terminados" en dos renglones.
- Un pedido con `sale` es el que el cadete lleva encima. Orden, demora y sugerencia tienen que distinguirlo.
- Sin ubicación o antes de salir no se muestra ninguna demora.
- Las demoras son estimadas con velocidades fijas por tipo de calle. Falta compararlas con viajes reales.

## 2026-12-27: links del catálogo

- "Catálogo" y "Editor del catálogo" abren https://lutobebidas.vercel.app, también al compartir. El link de github.io sigue activo.

## 2026-12-31: nombre de quien recibe

- El catálogo pide el nombre en los envíos y lo manda como "Nombre: ...". `leer.js` lo toma de esa línea y el cadete lo ve debajo de la dirección, donde ya se mostraba.
- La app abierta busca versión nueva cada 5 minutos y se actualiza sola: al dejar de mirarla o tras 30 segundos sin tocarla. Espera si hay un pedido abierto, un cambio sin mandar, un campo en uso o no hay señal. Prueba: `pruebas/actualiza.js`.

## 2026-12-31: deslizar para actualizar

- Desde arriba de todo, deslizar el dedo hacia abajo (unos 135 píxeles) baja la pantalla y muestra la flecha, como el inicio de Twitter; al soltar trae los pedidos y busca versión nueva. Si se suelta antes, no hace nada. No se activa sobre el mapa, la barra de abajo ni con un pedido abierto. Prueba: `pruebas/deslizar.js`.
- Se apagó el gesto propio de Chrome (`overscroll-behavior`), que recargaba todo y se superponía.

## 2027-01-01: el teléfono, a la vista del cadete

- El cadete ve el número debajo del nombre y lo toca para llamar. Antes solo estaba el botón "Llamar", que desaparecía si el pedido no tenía teléfono. Ahora en ese caso dice "Sin teléfono cargado".
- `leer.js` reconoce también "tel 4555014", "cel: 11 5555 0147" y parecidos en mensajes escritos a mano. Antes se perdían o iban a parar a lo pedido.

## 2027-01-01: total de cada día

- En Terminados, debajo de la lista, el local ve por día (hoy, ayer y el que busque): entregados, pedidos, envíos y total. Suma lo archivado y lo que sigue en pantalla, sin repetir, y solo lo entregado. El día es el de Argentina en que se entregó. No cambia el servidor. Prueba: `pruebas/totales.js`.
- "Otro día" ahora trae también lo entregado hace menos de 12 horas, que todavía no está archivado.
- Uriel no quiso un PDF dentro de la app: se hizo y se sacó sin publicar.
