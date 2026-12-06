---
description: Arranca un proyecto nuevo: el equipo propone stack y estructura, lo acuerda contigo y lo crea
argument-hint: Que quieres construir
---

# Arranque de proyecto nuevo

Vas a llevar un proyecto desde la idea hasta un esqueleto que funciona. El equipo propone, tu
decides con el usuario, y solo entonces se crea algo.

Lo que se quiere construir: $ARGUMENTS

**Este comando es para proyectos que no existen todavia.** Si el directorio ya tiene codigo,
para y usa `/onboard`: ese reconoce lo que hay en lugar de proponer algo nuevo. Una carpeta que solo
tiene `.devteam/spec/`, dejada por `/explorar` o copiada de `/spec`, no cuenta como codigo: es el
punto de partida.

---

## Fase 1: Entender que se va a construir

No propongas tecnologia todavia. Primero hay que saber que es esto.

**Si esto recrea un sistema que ya existe**, la mayor parte esta escrita: busca una carpeta de
especificacion (`spec/<fecha>/` de `/spec`, o de `/explorar` si salio de recorrer la aplicacion web)
en el directorio o donde el usuario te la senale. Lee su `overview.md` y su `plan.md` completos, y de
los demas documentos solo lo que condicione la eleccion de tecnologia: volumenes y datos regulados,
sistemas externos, entornos, y si la interfaz es el corazon del sistema. `parity.md` y `rules.md` no
se leen ahora, se leen al implementar cada etapa. Con eso, pregunta solo lo que la especificacion no
cubra y salta al resto de la fase.

Si la especificacion viene de `/explorar`, sus reglas son en buena parte **inferidas** de lo que se
vio, no leidas del codigo. Repasa con el usuario las preguntas de `open-questions.md` que cambien la
eleccion de tecnologia o el alcance de la primera version antes de proponer nada. A `ui-designer`
pasale tambien `ui-reference.md`: es referencia para proponer, no un diseno que calcar.

Pregunta al usuario **en una sola tanda** lo que no se deduzca de su descripcion:

- **Que hace y para quien.** Una aplicacion interna para cinco personas y un producto publico con
  miles de usuarios no se parecen en nada, aunque la descripcion inicial suene igual.
- **Forma**: aplicacion web, API sin interfaz, aplicacion de escritorio, herramienta de linea de
  comandos, proceso automatizado, sitio estatico.
- **Datos**: hay que guardar informacion, de que tipo y cuanta. Hay datos personales o regulados.
- **Usuarios y accesos**: hace falta autenticacion, hay roles distintos.
- **Donde va a vivir**: servidor propio, nube, equipo del cliente, ejecucion local.
- **Restricciones reales**: tecnologia que el usuario ya conoce o quiere usar, sistemas existentes
  con los que hay que integrarse, plazos, presupuesto de infraestructura.
- **Alcance de la primera version**: que tiene que funcionar para considerarlo util.

Pregunta lo que cambie la decision, no todo lo imaginable. Si el usuario no sabe algo, ofrece una
opcion por defecto razonable y sigue.

## Fase 2: Propuesta del equipo

Convoca a `tech-lead` con todo lo recogido. Su encargo es proponer:

- **Stack**: lenguaje y framework de servidor, tecnologia de interfaz, motor de datos, y por que
  cada uno para **este** problema concreto.
- **Estructura de carpetas** y por donde crecera.
- **Piezas minimas de la primera version**, en orden de construccion.
- **Que descarto y por que**: las alternativas serias que considero y el motivo de no elegirlas.

Si el proyecto tiene interfaz, convoca tambien en paralelo a `ui-designer`: como no hay diseno
previo, propondra **dos** direcciones visuales contrastadas, cada una con un prototipo de una sola
pantalla representativa, para que el usuario elija sobre algo que puede ver. La direccion elegida fija
los tokens del sistema de diseno con los que nacera el proyecto. No hace falta prototipar la
aplicacion entera para elegir una direccion.

Convoca a `db-specialist` solo si hay un modelo de datos no trivial, y a `devops` solo si el
despliegue condiciona de verdad la eleccion. Si no, el `tech-lead` cubre ambos puntos en su
propuesta: cada agente que no hace falta es una propuesta entera razonada por nada.

**Si el proyecto tiene interfaz, comprueba que herramientas de diseno hay**: `node <ruta>/devteam.mjs diseno`,
con la ruta de `ls -d ~/.claude/plugins/cache/devteam-local/devteam/*/scripts/devteam.mjs | sort -V | tail -1`.
Aqui todavia no hay inicio de sesion que la de. Pasa a `ui-designer` las rutas y comandos de las que
esten:
- **UI/UX Pro Max**: fundamenta cada direccion con una busqueda distinta de su base.
- **frontend-design**: la hace distintiva.
- **impeccable**: la guia de trabajo nuevo y el detector sobre cada prototipo.

Si no hay ninguna, ofrece instalarlas una vez y sigue sin ellas si el usuario no quiere.

Si el stack propuesto es React con Tailwind, `tech-lead` valora **shadcn/ui** como base de
componentes. Sus componentes se copian al proyecto como codigo propio, sin dependencia de una
libreria cerrada. Si el usuario lo elige, en la Fase 4 se inicia con `npx shadcn@latest init`, y los
tokens de la direccion elegida van a sus variables de tema. Su MCP es opcional
(`npx shadcn@latest mcp init --client claude`): la CLI ya basta para los agentes.

`tech-lead` y `ui-designer` ya corren en `sonnet` por defecto; no hace falta pasar el modelo. Solo en
**modo maximo** convocalos con `model` `opus`.

**En modo economico**, ademas convoca solo a `tech-lead` de los dos, y a `ui-designer` con una sola
direccion y su prototipo: si no convence, se pide otra.

El criterio de eleccion es el del equipo: **tecnologia actual y mantenida, proporcionada al tamano
real del problema**. Nada de una arquitectura distribuida para algo que usan diez personas, ni de
una dependencia para lo que la plataforma ya resuelve. Y si el usuario ya domina una tecnologia
que encaja razonablemente, eso pesa: un stack que el mantiene vale mas que uno teoricamente mejor
que no va a poder sostener.

## Fase 3: Acuerdo

**Presenta la propuesta al usuario y espera su decision. No crees nada antes.**

Esta es una eleccion que condiciona el proyecto durante anos y es cara de deshacer, asi que
merece una parada explicita. Presenta:

- La recomendacion, en pocas lineas y sin jerga innecesaria
- Que gana y que pierde con ella
- Las alternativas descartadas, en una linea cada una
- Las decisiones que siguen abiertas y que el usuario deberia zanjar ahora

Si el usuario prefiere otra cosa, es su proyecto: ajusta la propuesta y sigue. Si su eleccion
tiene un inconveniente serio, dilo una vez, con claridad, y luego acompanala.

## Fase 4: Crear el esqueleto

Ya con el acuerdo, crea el proyecto. **Escribe tu, la sesion principal**; los especialistas te
pasan el contenido, como en cualquier otra tarea del equipo.

1. **Control de versiones primero**: `git init` y un `.gitignore` adecuado al stack, antes de
   escribir codigo. Asi todo lo demas es reversible desde el primer momento. Acuerda con el usuario
   la rama principal, la convencion de commits y si habra remoto; crear el repositorio en GitHub o
   GitLab publica algo, asi que pide confirmacion y pregunta si debe ser privado o publico.
2. **Estructura minima que arranca**: no un andamiaje enorme, sino lo suficiente para ejecutar
   algo y ver que responde.
3. **Configuracion por entorno** desde el principio, con su archivo de ejemplo. Anadirla despues
   siempre implica sacar valores que ya se colaron en el codigo.
4. **Una prueba que pasa**, por minima que sea: deja el camino abierto para las siguientes.
5. **`.devteam/context.md`**: aqui se escribe a partir de las decisiones tomadas, no de la
   deteccion. Misma estructura que genera `/onboard`, incluido el apartado de datos sensibles y la
   seccion de lecciones, que arranca vacia. Estrena esa seccion con las decisiones de stack y su
   motivo: dentro de seis meses, saber **por que** se eligio algo vale mas que saber que se eligio.
6. **`.devteam/decisions.md`**: estrenalo con las decisiones de stack que se acaban de tomar, cada
   una con su fecha, su motivo y la alternativa descartada. Es el archivo que evita que dentro de un
   ano nadie sepa por que el proyecto es como es, y el unico momento en que estas decisiones estan
   frescas es ahora.
7. **`CLAUDE.md`** con los comandos reales y las convenciones acordadas.
8. **Con impeccable y un proyecto con interfaz**: `PRODUCT.md` en la raiz, con lo que se recogio en
   la Fase 1 (para quien es, que hace, restricciones), y `DESIGN.md` con los tokens y componentes de la
   direccion elegida (con UI/UX Pro Max, los tokens salen de su `--tokens css` o `dtcg`). Los dos se versionan, y la ficha apunta a ellos en lugar de copiarlos: asi las
   guias de impeccable y el equipo leen lo mismo. Anade al `.gitignore` las entradas de `.impeccable/`
   que indica su README (capturas, caches y configuracion local).

## Fase 5: Comprobar que arranca de verdad

Ejecuta la instalacion de dependencias, el arranque y las pruebas. **Pega la salida real.**

Un esqueleto que no compila es peor que no tener nada, porque el proximo que llegue no sabra si
esta roto por su culpa. Si algo falla, arreglalo antes de dar el arranque por terminado.

## Cierre

Resume: que se decidio y por que, que se creo, que comandos usar para trabajar, y cual es el
siguiente paso concreto, que normalmente sera `/feature` con la primera funcionalidad.
