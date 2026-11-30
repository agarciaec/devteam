---
description: Entra a una URL, recorre todas sus opciones o lo que le pidas, y documenta en detalle que hace y como se usa, como base para desarrollar; es un punto de arranque como kickoff
argument-hint: <url> [que recorrer] [rapida|estandar|completa] [entorno de pruebas mio]
---

# Explorar una aplicacion web y documentarla

Vas a entrar a una aplicacion web que esta en marcha, recorrerla como un usuario y escribir **que hace,
para quien y como se usa**, con el detalle suficiente para construir algo a partir de ella: recrearla,
reemplazarla, migrar desde ella o tomarla como referencia de una funcionalidad. Es el equivalente de
`/spec` cuando no tienes el codigo, solo la aplicacion funcionando.

Peticion del usuario: $ARGUMENTS

La salida tiene **el mismo formato que `/spec`** (`.devteam/spec/<fecha>/`), asi que `/kickoff` la usa
directamente para proponer la tecnologia del proyecto nuevo, y `/planear` para desglosarla en tareas
en un proyecto que ya existe.

## Reglas que no cambian

1. **Solo mirar, por defecto.** Se puede abrir menus, pestanas, ventanas, desplegables y acordeones,
   navegar, buscar, filtrar, ordenar y paginar, y anotar los campos de cada formulario. **No se pulsa
   nunca** nada que guarde, envie, cree, borre, anule, confirme, pague, invite, suscriba o publique,
   ni se escribe en formularios que guarden solos. No se aceptan terminos ni condiciones, y en los
   avisos de cookies se eligen solo las esenciales.
2. **Entorno de pruebas del usuario.** Solo si el usuario dice expresamente que la URL es un entorno
   de pruebas suyo (local, desarrollo, staging), se pueden enviar formularios para ver validaciones,
   mensajes y resultados. Siempre con datos inventados, nunca datos personales reales. Nunca pagos
   reales ni envios a destinatarios reales. Nunca se borra algo que no creo el propio recorrido. Cada
   envio se anota en `acciones.md`, para poder deshacerlo.
3. **Las credenciales las pone el usuario.** Nunca escribas una contrasena, un codigo de un solo uso
   ni un dato de pago. Si hace falta iniciar sesion, el usuario lo hace el mismo (Fase 1). La sesion
   guardada vive fuera del proyecto y se borra al terminar.
4. **Solo sitios que el usuario puede usar asi**: suyos, de su cliente o publicos. Si las condiciones
   del sitio o su `robots.txt` prohiben el acceso automatizado, para y dilo. Ritmo de persona: una
   pagina cada vez, con pausas, sin paralelismo y con un limite de paginas. **Ante un CAPTCHA o una
   deteccion de bots, para**: no se evita ni se resuelve.
5. **Se describe, no se copia.** Ni textos largos, ni imagenes, ni logotipos, ni marca: la
   funcionalidad y el patron de uso, con palabras propias. Lo que se ve de datos de personas no entra
   en ningun documento; los ejemplos se inventan y las cantidades se dan como totales.
6. **No se escribe codigo de la aplicacion.** Todo lo que se escribe va en `.devteam/`.

Si el directorio tiene una ficha cuyo `hosts_produccion` incluye esta URL, la guardia de comandos
bloqueara el recorrido, y es correcto: esa ficha protege las pruebas de ese proyecto. Ejecuta
`/explorar` desde la carpeta del proyecto nuevo.

## Fase 0: Preparacion

1. **La URL.** Si no viene en la peticion, pidela. Separa tambien el alcance (un modulo, un flujo, o
   "todo"), el nivel y si el usuario dijo que es un entorno de pruebas suyo.
2. **Donde estas.** En una carpeta vacia, esto es el arranque de un proyecto nuevo: al final se
   ofrece `/kickoff`. En un proyecto que ya existe, la exploracion es material de referencia, por
   ejemplo el sistema antiguo o una funcionalidad que se quiere igualar, y al final se ofrece
   `/planear`. Lee `.devteam/context.md` si existe.
3. **Herramienta de navegador**, en este orden:
   - Playwright ejecutado con un script de Node (`npx playwright`), para el inventario;
   - un servidor MCP de navegador (Playwright o las herramientas de desarrollo de Chrome), para lo
     que el script no alcance.

   Si no hay ninguno, indica como anadirlo, igual que `/uitest`:
   `claude mcp add playwright -s user -- npx -y @playwright/mcp@latest`, y despues una sesion nueva.
   Sin navegador solo se pueden leer paginas publicas sin JavaScript: dilo y pregunta si sigues asi.
4. **Pregunta en una sola tanda** lo que el sitio no puede decirte, con una opcion recomendada en cada
   pregunta:
   - **Para que se explora**: recrearla con otra tecnologia, reemplazarla, migrar sus datos, o
     tomarla como referencia de algo concreto. Cambia que se documenta a fondo.
   - **Si hace falta iniciar sesion** y con que roles. Cada rol es un recorrido: pregunta cuales
     importan.
   - **Si es un entorno de pruebas suyo**, cuando no lo haya dicho. Sin un si explicito, es solo
     mirar.
   - **Que importa mas** y que se puede dejar fuera.
5. **Nivel**: el que pida el usuario; si no, el del modo de consumo de la ficha (economico es rapida,
   maximo es completa); si no hay ficha, estandar. Anuncialo.

   | Nivel | Paginas como maximo | Quien recorre | Documentos |
   |---|---|---|---|
   | Rapida | 30 | El script y la sesion | overview, capabilities, screens, open-questions y un plan corto |
   | Estandar | 100 | El script, y `qa-tester` para lo que este no alcance | Todos los de la Fase 4 |
   | Completa | 300 | Igual, con cada rol | Todos, con `ui-designer` y `db-specialist` |

6. Crea `.devteam/spec/<fecha>/`, con sufijo `-2` si ya existe, y escribe `explorar.md`: URL, alcance,
   nivel, roles, modo (solo mirar o entorno de pruebas) y fecha.

## Fase 1: Iniciar sesion, si hace falta

El script abre un **navegador visible** en la pagina de inicio de sesion y espera. El usuario inicia
sesion el mismo, incluido el segundo factor si lo hay, y avisa. El script guarda entonces el estado de
la sesion en la carpeta temporal del sistema, **fuera del proyecto**, y lo reutiliza en el recorrido.
Si hay varios roles, una sesion por rol, cada una iniciada por el usuario.

Si no se puede abrir un navegador visible, por ejemplo en un servidor sin pantalla, explora solo la
parte publica y dilo. No pidas la contrasena para escribirla tu.

## Fase 2: Inventario con script

Escribe un script de Playwright en `.devteam/spec/<fecha>/inventario/explorar.mjs`. Queda ahi para
repetir el inventario mas adelante. Hace un recorrido en anchura **solo dentro del mismo dominio**,
con una pausa de un segundo entre paginas y el limite del nivel. **No sigue** enlaces de cerrar sesion
ni enlaces cuyo texto o ruta sea una accion: eliminar, borrar, anular, dar de baja, confirmar, pagar,
`?action=`, `/delete` y similares.

Por cada pagina guarda en `inventario/paginas.json`:

- la ruta, con los identificadores normalizados (`/clientes/:id`), y su titulo;
- los encabezados y los menus de navegacion;
- los botones y enlaces por su texto;
- los formularios con cada campo: etiqueta, tipo, si es obligatorio y sus opciones;
- las tablas por sus columnas y el numero de filas, **sin los valores de las celdas**;
- los errores de consola y las peticiones que fallan.

Quita de las URL los parametros que parezcan credenciales o datos personales (tokens, correos,
documentos).

A tu contexto solo vuelve un resumen: cuantas paginas, el mapa de rutas agrupado por seccion, cuantos
formularios y tablas, y lo que no se pudo abrir. El detalle queda en el JSON y se consulta por partes.

## Fase 3: Recorrido dirigido

El script no ve lo que solo aparece al interactuar: menus que se abren al pulsar, pestanas, ventanas,
asistentes de varios pasos, filtros, ordenacion, paginacion, estados vacios y mensajes de error. Eso se
recorre ahora, **pantalla por pantalla y por orden de importancia**, empezando por lo que el usuario
dijo que importa mas.

- En rapida lo haces tu, solo en las pantallas principales.
- En estandar y completa, convoca a `qa-tester` con estas reglas, el modo, la ruta de la sesion
  guardada, la lista de pantallas y la ruta de su informe: `.devteam/spec/<fecha>/observed.md`. Debe
  hacerlo primero con script. El navegador interactivo, solo para lo que el script no sepa hacer.
  Capturas solo de las pantallas clave, como mucho diez, guardadas en `capturas/` y sin datos de
  personas visibles.
- **En modo entorno de pruebas**, se envian los formularios con datos inventados para documentar sus
  validaciones, sus mensajes, el resultado y a donde lleva. Cada envio va a `acciones.md`.

Por cada pantalla se anota:

- para que sirve y quien entra;
- que informacion muestra;
- que acciones ofrece y a donde lleva cada una;
- los campos con su significado y su validacion visible;
- sus estados: vacio, cargando, error, sin permiso.

## Fase 4: Documentacion

Los mismos documentos que `/spec`, con la misma regla: **comportamiento, no implementacion**. Ni la
tecnologia del sitio ni los nombres de sus componentes, salvo que condicionen el comportamiento.

Cada afirmacion lleva su origen. **Observado**: se vio, con la pantalla y la accion entre parentesis.
**Inferido**: se deduce de lo visto, pero no se comprobo. Sin codigo, casi todas las reglas del
servidor son inferidas, y eso tiene que notarse.

- `overview.md`: la puerta de entrada, con la estructura de la Fase 2 de `/spec`. Incluye el origen
  (URL, fecha, roles recorridos y modo).
- `capabilities.md`: las funcionalidades por area: que hace cada una, quien y que necesita.
- `screens.md`: el inventario de pantallas de la Fase 3.
- `flows.md`: los recorridos completos de cada rol, paso a paso, incluidos los caminos de error.
- `rules.md`: las reglas que se ven: validaciones, calculos con resultado visible, estados y sus
  transiciones, y limites. Separa lo observado de lo inferido.
- `data.md`: el modelo de dominio inferido de lo que se muestra y se pide. Entidades, atributos con
  su significado, relaciones y cardinalidades.
- `access.md`: los roles recorridos y que ve y puede hacer cada uno. Solo si hubo mas de uno.
- `environment.md`: los sistemas externos que se ven: inicio de sesion con terceros, pagos, mapas,
  correo, exportaciones e importaciones, y los formatos de archivo.
- `ui-reference.md`: como esta organizada la interfaz, descrito y no copiado. Estructura de
  navegacion, patrones de pantalla (listado y detalle, asistente, panel), densidad, y lo que funciona
  bien o mal al usarla. `ui-designer` lo lee en `/kickoff` para proponer, no para calcar.
- `parity.md`: lo que el desarrollo nuevo tiene que reproducir, una linea verificable por
  comportamiento, ordenada por importancia.
- `gaps.md`: lo que se vio roto o incomodo y no conviene repetir, y lo que el sitio no hace y haria
  falta.
- `open-questions.md`: mas largo que en `/spec`, y es lo honesto. Lo que no se pudo alcanzar
  (pantallas de roles sin sesion, acciones que no se ejecutaron por ser solo mirar), lo que pasa en el
  servidor y no se ve, y las reglas inferidas que hay que confirmar. Cada pregunta dirigida a quien
  puede responderla.

En rapida escribe solo `overview`, `capabilities`, `screens` y `open-questions`. En completa,
`ui-designer` escribe `flows.md` y `ui-reference.md`, y `db-specialist` escribe `data.md`, convocados
en paralelo con el inventario y `observed.md` como fuente. Todos en `sonnet`; solo en modo maximo
`ui-designer` va con `model` `opus`.

## Fase 5: Plan

Como en `/spec`: `tech-lead` escribe `plan.md` con etapas por funcionalidad, orden segun el modelo de
dominio, migracion de datos si la hay y riesgos. **No elige tecnologia**: eso lo hace `/kickoff` con
el usuario. En rapida, el plan lo escribes tu en media pagina.

## Cierre

1. **Borra la sesion guardada** de la carpeta temporal y confirmalo.
2. Resume en pocas lineas:
   - que se recorrio: paginas, pantallas, roles y modo;
   - que quedo fuera y por que;
   - las preguntas abiertas que necesitan respuesta;
   - las etapas del plan.

   Si se envio algo en modo entorno de pruebas, recuerda `acciones.md`.
3. **Siguiente paso:**
   - En una carpeta sin codigo, ofrece `/kickoff`. Leera `.devteam/spec/<fecha>/` y propondra el stack
     a partir de lo explorado, sin preguntarlo todo otra vez.
   - En un proyecto que ya existe, ofrece `/planear`, senalando la carpeta, para convertir lo que se
     quiera igualar en tareas.
