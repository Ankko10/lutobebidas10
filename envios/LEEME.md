# Luto Envíos
Página para cargar pedidos con envío, asignarlos a los cadetes y seguirlos. Está aparte de la página de Luto.

- `public/`: pantallas (`app.js`), mapa y recorridos (`mapa.js`, `mapa.json`), lectura de mensajes de WhatsApp (`leer.js`).
- `api/index.js`: ingreso, permisos y pedidos. Guarda en Upstash Redis.
- La página del cliente está en el catálogo (`seguir.html` y `seguir.js`, en `/p/<código>`) y lee `/estado/<código>` de acá por medio de `vercel.json`. El código lo arma el catálogo, viaja en el mensaje de WhatsApp y `leer.js` lo toma al pegarlo.
- `construir.mjs`: arma la salida para Vercel.
- `public/letra.woff2`: Montserrat 800 (licencia SIL OFL 1.1). `public/vaso.webp`: el vaso del logo, sin las letras.
- `public/sw.js`: abre sin señal y muestra los avisos.

Variables en Vercel (nunca en este repositorio): `USUARIOS`, `SECRETO`, `AVISOS` (`{"pub","priv"}`, claves P-256 en base64url para las notificaciones) y las que agrega Upstash (`KV_REST_API_URL`, `KV_REST_API_TOKEN`).
`USUARIOS` es un JSON: `{"local":{"rol":"local","hash":"sal:hash"},"cadete1":{"rol":"cadete","c":0,"hash":"sal:hash"}}`, con hash scrypt de 32 bytes en hexadecimal.

`ALIAS` (opcional): si está, el cliente que paga por transferencia lo ve para copiar en su seguimiento.

Los pedidos terminados salen de la pantalla a las 12 horas y se borran a los 90 días.
Mapa: © colaboradores de OpenStreetMap, Overture Maps Foundation.
