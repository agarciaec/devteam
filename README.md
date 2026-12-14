# devteam

Equipo de agentes especializados para desarrollo fullstack, disponible en cualquier proyecto.

Este repositorio es a la vez el marketplace (`devteam-local`) y el plugin (`devteam`).

Incluye un segundo plugin, [`gamedev`](plugins/gamedev/README.md), para proyectos de videojuegos:
GDD, lore, mecanicas, niveles, enemigos, dialogos, balance, playtest, assets, localizacion y
pitch, y agentes de jugabilidad y motor que `/feature` convoca a traves de la seccion
`## Especialistas adicionales` de `context.md`. Se instala aparte con
`claude plugin install gamedev@devteam-local`.

## Uso rapido

El ciclo completo, de instalar a trabajar.

| Paso | Cuando | Comando |
|---|---|---|
| 1. Instalar | Una vez por maquina | `claude plugin marketplace add agarciaec/devteam` |
| 1b. Migrar | Una vez por proyecto que ya usaba el equipo antes de la 0.14 | `/migrar` |
| 2. Presentar el proyecto | Una vez por proyecto | `/kickoff` si es nuevo, `/onboard` si ya existe |
| 2b. Revisar su salud | Tras el onboarding y cada cierto tiempo | `/audit` |
| 2c. Revisar la interfaz | Cuando la interfaz se queda vieja o incomoda | `/redesign` |
| 2d. Probar la interaccion | Antes de una version, tras un rediseno, o si algo no responde | `/uitest` |
| 2e. Especificar para recrear | Cuando vas a rehacer la aplicacion con otra tecnologia | `/spec` |
| 2f. Aprender de una web | Cuando partes de una aplicacion web que ya funciona y no tienes su codigo | `/explorar <url>` |
| 2g. Planificar solicitudes | Antes de pedir varias cosas, algo grande o algo vago | `/planear <lo que quieres>` |
| 3. Trabajar | Cada funcionalidad o arreglo | `/feature <que quieres>` |
| 3b. Trabajar sin estar presente | Cuando hay muchas tareas pendientes y no puedes estar pendiente | `/sprint` |
| 4. Publicar | Al terminar cada cambio | `/ship` |
| 5. Versionar | Al cerrar una version | `/release` |
| 6. Retomar | Al volver dias despues | `/standup` |

**1. Instalar.** Una sola vez en cada maquina. Los agentes aparecen al abrir una sesion nueva de
Claude Code.

```bash
claude plugin marketplace add agarciaec/devteam
claude plugin install devteam@devteam-local
```

**1b. Migrar un proyecto que ya usaba el equipo.** Solo hace falta en proyectos cuyo `.devteam/` se
creo antes de la 0.14, con el indice en texto libre y los specs sin cabecera. No tienes que
recordarlo: al abrir una sesion en uno de ellos, el resumen de inicio avisa de que usa el formato
anterior, `/feature` y `/standup` te proponen migrar, y `/sprint` no arranca hasta hacerlo. Sin migrar
falta el harness: el estado de las tareas no se puede comprobar al cerrar, y la guardia no conoce tus
servidores de produccion.

```
/migrar
```

Se hace en una sesion, una vez, y va en este orden:

1. **Simulacro.** No cambia nada: te muestra cuantos specs reciben cabecera, que tareas del indice
   no tenian carpeta y se crearan, como traduce cada estado escrito a mano y la lista de lo que no
   supo interpretar.
2. **Te pregunta** si aplicar, revisar antes alguna duda o cancelar. Si `.devteam/` tiene cambios sin
   confirmar en git, te lo dice antes.
3. **Aplica.** Los cuerpos de los specs no se tocan y el indice anterior queda guardado entero en
   `tasks/index-anterior.md`; el nuevo `tasks/index.md` se genera desde las cabeceras.
4. **Completa la cabecera de la ficha** con lo que no se puede deducir, en una sola tanda de
   preguntas: si las pruebas usan una copia local de produccion o datos sinteticos, el prefijo de los
   contenedores del proyecto y los servidores de produccion que la guardia debe bloquear. Te propone
   los que encuentra en la configuracion; nunca los inventa.
5. **Adelgaza la ficha.** Si pasa de 150 lineas, mueve a `.devteam/ref/` las recetas largas (entorno
   de pruebas, despliegue, sistemas) y deja en `context.md` un resumen con el puntero. Si hay
   demasiadas trampas o lecciones, te **propone** cuales unir o quitar, con el antes y el despues, y
   solo las toca si confirmas.
6. **Comprueba y confirma.** Ejecuta `devteam lint` y `devteam status`, te dice cuantas tareas
   quedaron en cada estado, y si hay git propone un commit local solo con `.devteam/`. No hace push.

La traduccion de estados es **conservadora**, porque el objetivo es que el indice no diga "cerrada"
de algo que no lo esta:

| Estado escrito a mano | Queda como |
|---|---|
| "cerrada", "hecha", "integrada", "terminada" y similares | `cerrada` |
| Cerrada pero "falta verlo en navegador", "sin prueba visual", "falta probar en telefono" | `parcial`, con eso en `falta` |
| Cerrada que solo espera commit, push o despliegue | `cerrada`, con la nota en `falta`: es una accion tuya, no trabajo pendiente |
| Algo que no se entiende | `pendiente` o `parcial`, y aparece en la lista de dudas |
| Carpeta con `log.md` pero sin spec | `parcial`, para que la revises |
| Carpeta que solo guarda salidas de pruebas | Se deja como esta |

Despues de migrar, las tareas `parciales` son tu lista real de lo que quedo sin verificar: el inicio de
sesion las muestra, y se retoman con `/feature <slug>` o en tanda con `/sprint`.

**2. Presentar el proyecto al equipo.** Los agentes no saben nada de tu proyecto hasta que existe
su ficha, asi que este paso va primero. Se hace una vez y sirve para siempre.

En un proyecto que **ya existe**, el equipo lo reconoce solo: lee el codigo y las dependencias,
deduce lenguaje, framework, base de datos y comandos, te pregunta lo que no puede deducir, y
escribe `.devteam/context.md` y `CLAUDE.md`.

```
/onboard
```

En un proyecto **nuevo**, el flujo se invierte: le cuentas que quieres construir, el equipo propone
stack y estructura justificando que descarta, tu decides, y solo entonces crea el esqueleto y
comprueba que arranca.

```
/kickoff una API para gestionar reservas de canchas deportivas
```

**2b. Revisar la salud del proyecto entero.** En un proyecto existente, `/audit` es el paso natural
despues de `/onboard`, y conviene repetirlo cada cierto tiempo o antes de una version importante.
Primero ejecuta build, pruebas, linter y arranque para tener una linea base real; despues cada
especialista revisa su capa en paralelo; y al final se hace una revision cruzada de donde se tocan
las capas, que es donde suele estar el problema: el frontend llama a un endpoint que ya no existe, un
modelo no coincide con su migracion, el codigo lee una variable de entorno que nadie documento.

```
/audit
```
```
/audit modulo de facturacion
```

Cada tarea propuesta queda escrita en `.devteam/tasks/<slug>/spec.md`, asi que en otra sesion basta
con `/feature <slug>`. Si la auditoria se hizo con una version anterior del plugin y solo te dejo los
nombres, `/audit tareas` convierte el ultimo informe en specs sin volver a auditar.

Si el proyecto tiene interfaz, ademas **la usa**: `qa-tester` arranca la aplicacion en local y la
recorre en un navegador como un usuario —pulsa botones, rellena formularios con datos validos e
invalidos, ordena, filtra y pagina tablas, abre y cierra ventanas— vigilando errores de consola y
peticiones fallidas. Es lo que encuentra un boton que falla al pulsarlo o una tabla que ordena mal,
que leyendo codigo no se ve. Cada fallo sale con los pasos para reproducirlo y la prueba automatica
que lo detectaria la proxima vez. Necesita poder arrancar la aplicacion en local y una herramienta de
navegador, como Playwright; sin eso, la interfaz queda marcada como no verificada, nunca como
correcta.

No modifica codigo. Entrega un informe con evidencias ordenado por gravedad, lo compara con la
auditoria anterior si la hay, y convierte los hallazgos en tareas que te propone hacer una a una con
`/feature`. En proyectos grandes acota por modulos: una auditoria que intenta abarcarlo todo de una
vez revisa en superficie todo y a fondo nada.

**2c. Revisar y actualizar la interfaz completa.** `/redesign` revisa todas las pantallas —con
capturas de la aplicacion real si se puede arrancar en local—, diagnostica usabilidad, consistencia,
accesibilidad, adaptacion a movil y actualidad, y te pide elegir cuanto cambiar:

- **Pulir**: corregir dentro del diseno actual
- **Evolucionar**: modernizar el sistema de diseno conservando la estructura que los usuarios conocen
- **Redisenar**: direccion visual nueva, con prototipos sobre tus pantallas reales para elegir

```
/redesign
```
```
/redesign hacerla mas productiva para quien la usa todo el dia
```

No toca codigo hasta que decides. Despues lo planifica primero el sistema de diseno y luego pantalla a
pantalla, por orden de valor, y cada etapa se ejecuta con su propio `/feature`: la aplicacion queda
funcionando y publicable en cada paso, nunca un cambio enorme de golpe.

**2d. Probar que la interfaz funciona al usarla.** `/uitest` es la parte de `/audit` dedicada a la
interaccion, sin convocar al resto del equipo: mas rapida y mas barata cuando la duda es solo si los
botones, formularios, tablas y ventanas hacen lo que deben.

```
/uitest
```
```
/uitest flujo de facturacion y pantalla de clientes
```

Comprueba primero que puede hacerse —que la aplicacion arranca en local, que hay navegador y que el
entorno es de pruebas— y si falta algo te dice como resolverlo. Despues toma las pantallas del
enrutador, acuerda contigo cuales recorrer, y `qa-tester` las usa como un usuario. El informe trae una
tabla de cobertura por pantalla, cada fallo con sus pasos para reproducirlo, los errores silenciosos
de consola y red, y lo que no se ejercito. Cada fallo sale con la prueba automatica que lo detectaria,
para que al arreglarlo no pueda volver sin que las pruebas avisen.

"Sin fallos" solo vale para lo que se recorrio: el informe siempre dice que quedo fuera.

**2e. Especificar la aplicacion para rehacerla.** Cuando la decision es reescribir en lugar de
arreglar, `/spec` extrae de la aplicacion actual **que hace, quien la usa y con que reglas**, sin
nombrar ni un framework. Es lo contrario de `/onboard`: no describe el proyecto para trabajar en el,
sino el problema que ese proyecto resuelve, para poder resolverlo otra vez con otra tecnologia.

```
/spec
```
```
/spec completa, modulo de facturacion
```

Deja en `.devteam/spec/<fecha>/` el inventario de funcionalidades, las **reglas de negocio** —lo mas
valioso y lo primero que se pierde al reescribir—, el modelo de dominio conceptual, las pantallas y
los recorridos de cada rol, los permisos, los sistemas externos, una **lista de paridad** verificable
de lo que la nueva version debe reproducir, lo que conviene **no** recrear, las preguntas que solo tu
puedes responder, y el plan por etapas.

No canoniza los defectos: lo que parece un fallo y no una regla te lo pregunta en lugar de copiarlo
a la version nueva. Para arrancarla, copia esa carpeta al proyecto nuevo y ejecuta `/kickoff`
senalandola; ahi es donde se elige la tecnologia, contigo delante.

**2f. Aprender de una aplicacion web.** Cuando no tienes el codigo, solo la aplicacion funcionando
—el sistema antiguo de un cliente, un servicio que quieres reemplazar, una funcionalidad de otro
producto que quieres igualar—, `/explorar` entra a su URL, la recorre como un usuario y escribe que
hace y como se usa. Es el `/spec` de lo que solo se puede ver, y un punto de arranque como `/kickoff`.

```
/explorar https://app.ejemplo.com
```
```
/explorar https://staging.miapp.com solo facturacion, es un entorno de pruebas mio
```

- **Solo mira, por defecto.** Abre menus, pestanas, ventanas y filtros, navega y anota cada
  formulario, pero nunca pulsa guardar, enviar, borrar ni pagar. Solo si dices que la URL es un
  entorno de pruebas tuyo envia formularios, con datos inventados, para ver validaciones y resultados,
  y anota cada envio en `acciones.md`.
- **Las credenciales las pones tu.** Si hace falta iniciar sesion, abre un navegador visible y tu
  entras; la sesion se guarda fuera del proyecto y se borra al terminar. Una sesion por rol.
- **Con respeto al sitio.** Solo sitios tuyos, de tu cliente o publicos; ritmo de persona, con un
  limite de paginas; si el sitio prohibe el acceso automatizado o aparece un CAPTCHA, para. Describe la
  funcionalidad, no copia textos, imagenes ni marca, y ningun dato de personas entra en los documentos.
- **Primero un script, despues el navegador.** Un script de Playwright hace el inventario (rutas,
  menus, formularios con sus campos, tablas por sus columnas) y solo vuelve un resumen; despues se
  recorre lo que solo aparece al interactuar, por orden de importancia.

Deja en `.devteam/spec/<fecha>/` los mismos documentos que `/spec` —pantallas, recorridos, reglas,
modelo de dominio, paridad, preguntas abiertas y plan—, mas `ui-reference.md` con como esta organizada
la interfaz. Cada afirmacion dice si se **observo** o se **infirio**: sin codigo, casi todas las reglas
del servidor son inferidas, y las preguntas abiertas lo reflejan. En una carpeta vacia, el siguiente
paso es `/kickoff`, que lee esa carpeta y propone el stack sin preguntarlo todo otra vez; en un
proyecto que ya existe, `/planear`.

**2g. Planificar lo que vas a pedir.** `/planear` es el modo plan del equipo. Se usa cuando pides
varias cosas a la vez, algo grande, algo vago, o cuando no sabes si ya esta hecho. Se parece al modo
plan de Claude: no se toca el codigo hasta que apruebas. La diferencia es que **parte de lo que el
equipo ya sabe**, en vez de explorar el proyecto de cero.

```
/planear quiero que los clientes puedan descargar sus facturas en PDF y que el admin vea quien las descargo
```

Lee la ficha, las decisiones vigentes, el indice de tareas y los informes anteriores, y con eso:
desglosa lo que pediste en tareas, detecta **lo que ya esta hecho o ya esta pendiente** para no
duplicarlo, avisa si algo **choca con una decision vigente** y por que se tomo, localiza donde se
tocaria, y te pregunta solo lo que no puede saber. Cuanto investiga sigue tu modo de consumo: en
economico lo hace la sesion sola, sin agentes.

Despues del plan, con tu aprobacion, deja cada tarea escrita como `spec.md` pendiente. Se ejecutan con
`/feature <slug>` una a una, o todas sin estar delante con `/sprint`. No usa el modo plan integrado de
Claude porque ese lanza agentes que exploran sin conocer la ficha, y aqui lo primero es leer lo ya
escrito.

**3. Trabajar.** Es el comando del dia a dia. Una orden, y el equipo explora, disena, implementa y
verifica, con el esfuerzo ajustado al tamano de la tarea: un cambio pequeno lo resuelve la sesion sin
convocar a nadie, y el equipo completo se reserva para lo grande o arriesgado. Ver
[Controlar el consumo](#controlar-el-consumo).

```
/feature permitir cancelar una reserva hasta 2 horas antes
```

Se para en dos sitios a esperarte: tras el diseno, para resolver ambiguedades antes de escribir
codigo, y al final, para contarte que se verifico y con que resultado real.

**Si la tarea toca pantallas**, en esa primera parada no solo lees un diseno: `ui-designer` te deja
un prototipo `mockup.html` que abres en el navegador, con datos realistas, sus estados de carga,
vacio y error, y las animaciones reales. Lo apruebas o lo corriges *antes* de que se escriba codigo,
y `frontend` implementa exactamente eso. En un proyecto que ya tiene diseno, respeta su sistema
visual; en uno nuevo o en un rediseno, te propone dos o tres direcciones contrastadas para elegir.

**Las pruebas se ejecutan siempre, y completas.** El equipo no se salta las pruebas porque "no haya
nada arriba": si Docker esta parado, lo arranca; levanta la base de datos y los servicios que las
pruebas necesitan, y la aplicacion y su frontend en segundo plano, esperando a que respondan. Si algo
no se puede levantar, busca un sustituto (base de datos en memoria, doble de pruebas para un servicio
externo) antes de rendirse, y solo lo que de verdad no se pudo ejecutar se declara *no ejecutado*, con
el comando y su error. Todo contra servicios locales o de pruebas, nunca produccion.

**El entorno se reutiliza, no se recicla.** Si ya esta arriba y sano, se usa tal cual: nada de
recrearlo, bajarlo al terminar ni borrar sus volumenes, que es lo que mas tiempo costaba. El dump se
restaura una vez en una plantilla y cada tarea **clona** de ella su copia de datos (segundos, no
minutos), que dura toda la tarea y se borra al cerrarla. Las pruebas van por escalones: mientras se
itera, las de lo tocado; antes de cerrar, **una vez**, la bateria **entera de cada capa** —servidor,
cliente y extremo a extremo con la aplicacion arriba—, sin repetirla sobre el mismo codigo. Y si el
cambio toca como se construye o arranca (imagen, composicion, dependencias, ajustes, migraciones,
arranque, procesos en segundo plano), la **prueba de arranque**: construir y levantar la pila completa
como en el despliegue, con su planificador y trabajadores, sobre la copia de la tarea, y comprobar
salud, procesos vivos y logs sin errores. `devteam check` la exige cuando el commit toca esos
archivos. La receta de cada proyecto queda en la
seccion `## Entorno de pruebas` de su ficha: `/onboard` la deduce y la marca *sin verificar*, y el
primer `/feature`, `/audit` o `/uitest` la comprueba y la corrige.

Esa seccion es la **unica memoria** que pasa de una sesion a otra: los registros de tareas antiguas
son historia y no se cargan. Por eso el cierre de cada tarea que uso un entorno **siempre** la deja
actualizada —contenedores, base de pruebas, dump y como se restaura—, y el `log.md` anota que entorno
uso. Si aun asi una sesion no sabe que base usar, antes de rendirse la **recupera** de las tres tareas
recientes (`log.md`, `qa.md`, `run.log`), de `docker ps -a` y del `git log`; si sigue sin estar claro,
te pregunta una cosa concreta en vez de adivinar una base o seguir sin probar.

**Es una tarea por invocacion**, pero una tarea puede abarcar varias cosas si comparten contrato:
listar, crear y cancelar reservas es una sola funcionalidad. Si le pides cosas inconexas, las
desglosa, te propone el orden y las hace una a una en lugar de mezclarlas en un unico contrato.

**3b. Ejecutar las tareas pendientes de corrido.** `/audit`, `/uitest` y `/redesign` dejan tareas
pendientes, y `/feature` se para a preguntarte en cada una. `/sprint` es para cuando hay **muchas
tareas por completar y no puedes estar pendiente**. Se usa **sin argumentos**:

```
/sprint
```

Sin argumentos significa "decide tu". El equipo **organiza y recomienda el plan entero**: que tareas
entran y en que orden, con que nivel de esfuerzo, cuantas caben en esta tanda segun tu modo de
consumo, y cuales dejar fuera —las que no son codigo, como subir un respaldo remoto, las que
necesitan credenciales reales o las de alto riesgo irreversible—, cada una con el motivo y el comando
que si sirve. Tambien elige una respuesta recomendada para cada duda de cada tarea.

Tu solo apruebas. La primera pregunta es **"aprobar el plan tal cual"** (lo normal: cero preguntas
mas), **"revisar las decisiones una por una"** o **"ajustar el plan"**. Con la aprobacion, trabaja sin
interrumpirte hasta el informe. Una respuesta recomendada nunca autoriza algo irreversible ni
inventa una regla: si no hay respuesta segura, su recomendacion es saltar esa parte y reportarla.

Los argumentos existen solo para forzar una eleccion: `/sprint criticas`, `/sprint max 3` o
`/sprint <slug> <slug>`.

- **Cada tarea la hace un agente `implementer` nuevo**, uno a la vez, en su propia rama y con su
  commit local. La sesion solo orquesta y no lee codigo, asi que no arrastra el historial de una
  tarea a la siguiente, y si se agotan los limites a mitad puedes reanudar.
- **Dimensiona la tanda por ti.** En economico o equilibrado propone 3 o 4 tareas por vez y deja las
  demas ordenadas para el siguiente `/sprint`: una tanda corta que se cierra entera vale mas que una
  larga que se queda a medias.
- **Lo que no puede avanzar se salta, no se adivina.** Una decision de producto, de dinero o de
  seguridad, o una credencial que falta, deja esa parte bloqueada y documentada; el resto de la
  tarea y las demas tareas siguen. Las decisiones menores las asume y te las lista.
- **Nada se publica.** Sin `push`, sin `merge`, sin saltar hooks, sin tocar produccion. Al final
  tienes un informe con el estado de cada tarea y, arriba del todo, **lo que necesita tu
  intervencion**; despues publicas cada rama con `/ship`.
- **Consume mas que una tarea suelta**, porque cada una arranca un implementador en frio mas su
  verificacion. Con Claude Pro no hace falta que lo acotes tu: en economico o equilibrado ya propone tandas de 3 o 4 tareas.

**4. Publicar.** Con la tarea verificada, `/ship` la lleva a GitHub: sincroniza con el remoto,
resuelve conflictos volviendo a probar, redacta el commit con la convencion del repositorio, sube
la rama y abre el pull request. Te pide confirmacion antes de cada paso que sale de tu maquina, y
se detiene si encuentra secretos en el diff o si la verificacion no paso.

```
/ship
```

`/feature` ya crea una rama propia para cada tarea al empezar, desde la principal actualizada, asi
que al llegar aqui el trabajo esta aislado. Nunca confirma ni sube nada por su cuenta.

**5. Versionar.** Cuando quieres cerrar una version: `/release` reune lo cambiado desde el ultimo
tag, propone el numero segun lo que cambio —un contrato de API incompatible es version mayor aunque
el cambio parezca pequeno—, escribe el CHANGELOG para quien usa el software, y crea tag y release
con tu confirmacion.

```
/release
```

**6. Retomar y consultar.** Cuando vuelves a un proyecto y no recuerdas donde lo dejaste, o cuando
necesitas buscar algo en el historial.

```
/standup
```
```
/standup por que elegimos esta autenticacion
```

Tambien puedes llamar a un especialista directamente, sin pasar por `/feature`, cuando ya sabes lo
que necesitas: *"usa el security-auditor sobre el login"* o *"que el db-specialist revise por que
esta consulta va lenta"*.

Y con el uso, el equipo mejora: cada `/feature` deja escrito en la ficha lo que aprendio del
proyecto, asi que la siguiente tarea empieza sabiendo mas que la anterior.

## Controlar el consumo

El texto del plugin cuesta poco: unos 3.000 tokens fijos por sesion y entre 1.000 y 2.500 por cada
agente que se invoca. Lo que agota los limites es el trabajo: cada agente arranca en frio y vuelve a
leer el proyecto, y manejar el navegador cuesta miles de tokens por pantalla. Por eso `/feature`
ajusta el esfuerzo a la tarea en lugar de usar siempre el equipo entero, y ningun agente usa Opus por
defecto: `tech-lead`, `ui-designer` y `security-auditor` corren en Sonnet salvo en modo maximo o en
seguridad sobre datos sensibles.

**Niveles de `/feature`.** Los elige solo segun el tamano y el riesgo, y te dice cual uso:

| Nivel | Para | Que hace |
|---|---|---|
| Ligero | Cambios acotados en una capa: la mayoria | Sin subagentes: explora e implementa la sesion directamente; verificacion segun el modo de consumo |
| Estandar | Funcionalidades que cruzan capas | Un explorador como mucho, `tech-lead` solo si hay contrato, implementa la sesion; verificacion segun el modo |
| Completo | Autenticacion, pagos, datos sensibles, cambios grandes | El equipo entero, como describe el ciclo |

Puedes forzarlo en la propia peticion:

```
/feature ligero: cambiar el texto del boton de guardar
```
```
/feature completo: nuevo flujo de pagos con tarjeta
```

**Modo de consumo del proyecto.** En `.devteam/context.md`, el apartado `## Modo de consumo` fija
ademas cuantos agentes entran en la verificacion (Fase 4), independientemente del nivel:

| Modo | Verificacion en ligero | Verificacion en estandar |
|---|---|---|
| Economico | La sesion revisa su propio diff y ejecuta las pruebas | Igual, mas `security-auditor` si hay datos sensibles |
| Equilibrado | Igual que economico | Como mucho **un** agente: `code-reviewer`, o `security-auditor` si hay datos sensibles |
| Maximo | `code-reviewer` | `code-reviewer` + `qa-tester`, mas `security-auditor` si aplica |

En nivel completo entra siempre el equipo de verificacion completo, en cualquier modo. `/onboard`
pregunta que plan de Claude usas y sugiere el modo; en fichas creadas antes de esta version, anade el
apartado a mano:

```markdown
## Modo de consumo
equilibrado
```

Con **Claude Pro**, equilibrado es el punto de partida razonable; si haces desarrollo constante,
economico. Tras el primer dia de uso normal, revisa `/usage`: si el consumo semanal sigue alto,
economico es el siguiente paso.

**Habitos que ahorran mas que cualquier ajuste del plugin:**

- **Sonnet como modelo de la sesion principal**, salvo que la tarea necesite de verdad el criterio
  de Opus. La sesion es quien mas texto procesa: es el mayor gasto de todos, y el plugin no lo puede
  ajustar por ti.
- **Una tarea por sesion.** Al terminar un `/feature`, empieza una sesion nueva o limpia el contexto
  con `/clear`; el propio comando te lo recuerda al cerrar. Cada mensaje de una sesion larga vuelve a
  cargar todo lo anterior: la decima tarea de una misma sesion cuesta mucho mas que la primera. Lo
  que el equipo aprendio ya esta escrito en la ficha, asi que no pierdes nada al empezar de cero.
  Si le pides varias tareas inconexas de una vez en economico o equilibrado, `/feature` hace la
  primera y te entrega el resto como comandos para abrir en sesiones nuevas, en lugar de encadenarlas.
- **Peticiones concretas.** "Arregla el filtro de fecha de la tabla de facturas" cuesta una fraccion
  de "revisa la pantalla de facturas", porque no obliga a explorar.
- **`/audit`, `/redesign` y `/uitest` son caros por naturaleza**: recorren todo. Tienen sentido de vez
  en cuando, no a diario; acotalos a un modulo cuando puedas.
- **Todos los comandos siguen las mismas reglas de ahorro:**

  | Comando | Como ahorra |
  |---|---|
  | `/feature` | Niveles ligero, estandar y completo; presupuesto de verificacion segun el modo de consumo; salidas largas a `run.log` |
  | `/audit` | Niveles rapida (sin especialistas), estandar (solo capas con indicios) y completa; las salidas largas van a archivo |
  | `/onboard` | Deduce de manifiestos, configuracion y muestras, no leyendo todo el codigo |
  | `/kickoff` | Dos direcciones visuales sobre una pantalla, y solo los agentes que condicionan la decision |
  | `/redesign` | Capturas por script a disco, prototipos acotados, sin prototipos en el nivel pulir |
  | `/uitest` | Recorrido escrito como pruebas y ejecutado, navegador interactivo solo para lo que falte |
  | `/ship`, `/release` | La sesion hace el trabajo de git; `git-manager` solo para conflictos o casos enredados |
  | `/planear` | Lee lo ya escrito antes que el codigo; sin agentes en economico, uno como mucho en equilibrado; solo escribe en `.devteam/` |
  | `/sprint` | La sesion no lee codigo y no arrastra historial entre tareas; dimensiona la tanda segun el modo de consumo y respeta el presupuesto de verificacion |
  | `/spec` | Niveles rapida (sin especialistas), estandar y completa; en economico, solo los cuatro documentos que nadie puede deducir despues |
  | `/explorar` | El inventario lo hace un script y solo vuelve su resumen; limite de paginas por nivel; navegador interactivo y capturas solo para lo que el script no alcanza |
  | `/standup` | Se apoya en el indice y en `log.md`, sin abrir informes enteros |

  Ningun comando usa Opus por defecto: solo en modo maximo, o en seguridad sobre datos sensibles.

- **Pruebas con script antes que navegador interactivo.** `qa-tester` ya prefiere escribir el
  recorrido como prueba de Playwright y ejecutarlo: le vuelve solo el resultado, y la prueba queda.

## Actualizar el plugin

Para traer los cambios publicados desde la ultima vez:

```bash
claude plugin marketplace update devteam-local
claude plugin update devteam
```

Los cambios se aplican al abrir una sesion nueva. Si vienes de una version anterior a la 0.14,
ejecuta `/migrar` en cada proyecto la primera vez que lo abras: ver el paso
[1b del uso rapido](#uso-rapido).

En un servidor sin navegador, donde el registro no pueda resolver credenciales, clona el
repositorio a mano y apunta el marketplace a esa ruta:

```bash
git clone https://github.com/agarciaec/devteam.git /opt/devteam
claude plugin marketplace add /opt/devteam
```

## Comandos

| Comando | Para que |
|---|---|
| `/kickoff <idea>` | **Proyecto nuevo.** El equipo propone stack y estructura, lo acuerda contigo, crea el esqueleto y registra las decisiones. |
| `/onboard` | **Proyecto existente.** Reconoce el stack y genera `context.md`, `decisions.md` y `CLAUDE.md`. |
| `/audit [area]` | Revision global de salud y consistencia: ejecuta, revisa cada capa en paralelo y cruza donde se tocan. No modifica codigo; devuelve informe y tareas. |
| `/redesign [objetivo]` | Revisa toda la interfaz, te hace elegir el nivel de cambio (pulir, evolucionar, redisenar) y lo planifica por etapas. |
| `/uitest [pantallas]` | Recorre la interfaz en un navegador como un usuario y comprueba que botones, formularios, tablas y ventanas funcionan. No modifica codigo. |
| `/planear <solicitudes>` | **Modo plan del equipo.** Desglosa lo que pides en tareas usando la ficha, las decisiones y el indice; detecta lo ya hecho, lo duplicado y lo que choca con decisiones vigentes; te pregunta lo que no sabe y, con tu aprobacion, deja los specs pendientes. No toca codigo. |
| `/sprint` | **Muchas tareas pendientes, sin estar presente.** Sin argumentos: el equipo organiza y recomienda el plan (que entra, orden, tanda, que dejar fuera) y tu lo apruebas de una vez; despues un `implementer` por tarea, en serie y en su rama, sin interrumpirte. Lo que no avanza se salta y se reporta al final. No publica nada. |
| `/spec [area]` | **Para recrear la aplicacion con otra tecnologia.** Extrae que hace, quien lo usa y con que reglas, sin nombrar ni un framework, mas la lista de paridad y el plan por etapas. No modifica codigo. |
| `/explorar <url> [alcance]` | **Para partir de una aplicacion web sin su codigo.** La recorre como un usuario, solo mirando salvo que sea tu entorno de pruebas, y documenta pantallas, recorridos, reglas observadas e inferidas, modelo de dominio, paridad y plan, en el formato de `/spec`. Punto de arranque para `/kickoff`. |
| `/feature <descripcion>` | Ciclo completo: exploracion, diseno, implementacion y verificacion en paralelo. Desglosa en tareas si le pides cosas inconexas. |
| `/ship` | Sincroniza, hace commit, sube la rama y abre el pull request, con tu confirmacion en cada paso que publica. |
| `/release [version]` | Calcula el numero de version, actualiza el CHANGELOG, y crea tag y release. |
| `/migrar` | Convierte un proyecto con el formato anterior de `.devteam` (indice en texto libre, specs sin cabecera) al estructurado que leen la herramienta y los hooks. Simulacro primero, sin perder nada. |
| `/standup` | Donde quedo el trabajo y que falta. Con un tema, busca en el historial: `/standup por que elegimos esta autenticacion`. |

## Agentes

| Agente | Modelo | Para que |
|---|---|---|
| `tech-lead` | sonnet (opus en maximo o completo) | Arquitectura, eleccion de stack y contrato de API |
| `backend` | sonnet | Lado servidor en cualquier lenguaje y framework |
| `ui-designer` | sonnet (opus en maximo) | Experiencia y diseno visual: flujos, sistema de diseno, animacion, prototipo navegable; usa las herramientas de diseno instaladas (impeccable, frontend-design, UI/UX Pro Max, Frontend-Design-Audit) |
| `frontend` | sonnet | Interfaz en cualquier framework, o sin ninguno |
| `db-specialist` | sonnet | Modelado, migraciones, consultas e indices |
| `qa-tester` | sonnet | Pruebas automaticas, y recorrido de la aplicacion en marcha en un navegador como un usuario |
| `code-reviewer` | sonnet | Defectos de correctitud sobre el diff |
| `security-auditor` | sonnet (opus en maximo o datos sensibles) | OWASP, secretos, datos sensibles |
| `devops` | sonnet | Construccion, despliegue, contenedores, entorno |
| `automation-bot` | sonnet | Automatizacion de navegador y procesos desatendidos |
| `docs-writer` | haiku | README, CHANGELOG, CLAUDE.md |
| `git-manager` | sonnet | Ramas, commits, sincronizacion, pull requests, versiones y conflictos |
| `implementer` | sonnet | Implementa una tarea de punta a punta sin preguntar, con commit local; solo lo convoca `/sprint` |

Ningun agente usa Opus por defecto: solo entra explicitamente en modo maximo, en `tech-lead` de
nivel completo, o en `security-auditor` sobre datos sensibles.

## Principio de diseno: generico por oficio, especializado por proyecto

Los agentes saben de su oficio, no de una tecnologia concreta ni de un proyecto concreto.
`backend` sabe de transacciones, validacion y errores, lo mismo en Python que en Node o .NET;
`frontend` sabe de estado, accesibilidad y ciclo de vida, lo mismo en Angular que en React o en
HTML sin framework alguno. Ninguno trae incrustado un stack, un dominio de negocio ni un
inventario de repositorios.

Por eso no hay un agente por framework: lo que un especialista aporta es criterio, y el criterio
es lo que se transfiere entre tecnologias. Lo que cambia es como se escribe, y eso lo averigua
leyendo el proyecto.

**Lo que los especializa es `.devteam/context.md`**, la ficha de cada proyecto, que todos leen al
arrancar; y `decisions.md`, que lee el `tech-lead` antes de disenar. La consecuencia practica es
que mejorar esa ficha mejora a todos los agentes a la vez.

## De donde sale el contexto de cada proyecto

**En un proyecto que ya existe**, `/onboard` lo deduce leyendo el codigo: manifiestos de
dependencias, archivos de configuracion, estructura de carpetas y el propio codigo. De ahi salen
el lenguaje y framework del servidor, la tecnologia de interfaz, el motor de base de datos, los
comandos reales de construccion, ejecucion y prueba, y las convenciones que sigue el proyecto.
Lo que no se puede deducir —si el proyecto esta activo, donde se despliega, que partes son
delicadas— te lo pregunta. Cuando un dato no se averigua, se escribe "desconocido": un dato
inventado en la ficha se propaga a todos los agentes.

`/onboard` anota ademas en `decisions.md` las decisiones de arquitectura que ya estan tomadas y
condicionan el proyecto. Muchas veces su motivo no esta escrito en ninguna parte y solo lo sabe
quien lo hizo: en ese caso se anota la decision y se marca el motivo como desconocido, porque una
decision sin motivo conocido es justo la que alguien deshace sin querer.

**En un proyecto nuevo** no hay nada que leer, asi que el flujo se invierte: `/kickoff` te pregunta
que vas a construir y para quien, el equipo **propone** stack y estructura justificando cada
eleccion y diciendo que descarto, tu decides, y solo entonces se crea el esqueleto. Tanto la ficha
como las decisiones se escriben a partir de lo acordado, que es el unico momento en que el motivo
de cada eleccion esta fresco.

El criterio de eleccion es el mismo en todo el equipo: en un proyecto que ya existe manda la
consistencia con lo que hay; cuando de verdad hay que elegir algo nuevo, lo actual y mantenido,
proporcionado al tamano real del problema, y nada de dependencias para lo que la plataforma ya
resuelve.

El apartado de la ficha que mas conviene cuidar es **que datos sensibles maneja el proyecto**: de
el dependen el auditor de seguridad y el especialista de datos para calibrar su exigencia, asi que
un "ninguna" equivocado le baja la guardia a todo el equipo.

## Como mejora con el uso

La palabra "aprender" promete algo que no ocurre: el modelo no se reentrena con tu uso, y ningun
agente recuerda nada de la sesion anterior. Lo que si hace el equipo es **escribir lo que descubre**
en la ficha del proyecto, que todos leen antes de trabajar. El aprendizaje es un archivo, y por eso
funciona: se puede leer, corregir y borrar.

Al cerrar cada tarea, `/feature` actualiza `context.md`: corrige lo que resulto ser falso, anade las
trampas que costo descubrir, y anota en **Lecciones del proyecto** lo que cambiara lo que alguien
haga la proxima vez — el defecto que aparecio dos veces, el supuesto que resulto equivocado. Si la
tarea fijo una decision de arquitectura que seguira vigente, va a `decisions.md`; y en cualquier
caso deja su fila en `tasks/index.md`.

Lo que hace que esto sirva es la disciplina de **no anotarlo todo**. Esa seccion la leen todos los
agentes en cada arranque, asi que cada entrada inutil cuesta atencion en todas las tareas futuras.
Entra solo lo especifico de este proyecto, que vaya a ser relevante otra vez y que no este ya
escrito; el conocimiento general no entra, porque los agentes ya lo traen. Y se poda al escribir.

La otra mitad es la correccion dentro de la tarea: aplicar un arreglo no lo da por bueno, hay que
volver a ejecutar lo que fallaba. Y tras dos intentos fallidos el equipo para y lo cuenta con la
salida real, en lugar de probar variaciones a ciegas.

`/standup` avisa si una tarea se cerro dejando hallazgos abiertos sin anotar ninguna leccion:
significa que ese aprendizaje se perdio.

## Como funciona

Los subagentes de Claude Code no se comunican entre si: cada uno arranca en frio y reporta a la
sesion principal. El equipo se construye sobre tres mecanismos reales:

- La sesion principal actua de tech lead y es **la unica que escribe codigo fuente**, asi que dos
  agentes nunca colisionan sobre el mismo archivo. La unica excepcion es `/sprint`, que delega cada
  tarea en un `implementer`, pero **uno solo y en serie**: la regla de fondo, nunca dos escritores a
  la vez, se mantiene.
- El paralelismo es real cuando varios agentes se lanzan **en un mismo mensaje**.
- El handoff se hace por archivos, en la carpeta `.devteam/` de cada proyecto.

La pieza central es `contract.md`: el contrato de API y tipos que el `tech-lead` acuerda **antes**
de implementar. Con el, backend y frontend pueden trabajar a la vez sin esperarse.

El detalle esta en la skill `devteam-protocol`.

## Estructura de `.devteam/` en cada proyecto

```
.devteam/
├── context.md              # estado actual: stack, comandos, trampas, lecciones
├── decisions.md            # decisiones de arquitectura vigentes y su motivo
├── decisions-historico.md  # decisiones superadas: por que se dejaron
├── ref/                    # recetas largas de consulta: entorno de pruebas, despliegue, sistemas
├── audits/<fecha>/         # historia: linea base, informes por capa y report.md de cada /audit
├── redesign/<fecha>/       # historia: capturas, diagnostico, prototipos y plan de cada /redesign
├── uitest/<fecha>/         # historia: cobertura, fallos con reproduccion y report.md de cada /uitest
├── spec/<fecha>/           # especificacion para recrear (de /spec o /explorar): overview, reglas, dominio, paridad y plan
├── plans/<fecha>/          # historia: plan de cada /planear, con las tareas propuestas, el orden y el coste
├── runs/<fecha>/           # historia: estado (permite reanudar) e informe de cada /sprint
└── tasks/
    ├── index.md            # generado desde las cabeceras de los spec.md: no se edita a mano
    └── <slug>/             # historia: foto del momento, no se actualiza
        ├── spec.md         # cabecera con el estado + que se pide y criterios de aceptacion
        ├── logs/           # salidas de pruebas y construccion (devteam run)
        ├── design.md       # decision de arquitectura
        ├── contract.md     # endpoints, esquemas, tipos
        ├── ui.md           # especificacion visual, si la tarea toca pantallas
        ├── mockup.html     # prototipo navegable para aprobar antes de implementar
        ├── findings/       # un informe por especialista
        └── log.md          # bitacora de cierre
```

**Lo que esta vivo y lo que es historia.** El codigo, `context.md` y `decisions.md` describen el
proyecto de hoy y se mantienen al dia. Todo lo que hay dentro de `tasks/<slug>/` es una foto del
momento y no se actualiza nunca: sirve para saber que se decidio entonces y por que, jamas para
saber como funciona algo ahora. Un contrato de hace ocho meses no lleva ningun aviso de estar
obsoleto, y esa es la trampa.

**El historial no encarece las sesiones.** Las carpetas de tareas no se cargan en contexto: los
agentes leen `context.md` y la tarea en curso, nada mas. Puedes acumular doscientas tareas sin que
el coste por sesion cambie. El riesgo no es el peso, sino que con veinte tareas los nombres de
carpeta dejen de decir nada; para eso esta `tasks/index.md`, que `/standup` usa para buscar en
lugar de abrir carpetas a ciegas.

## Harness: lo que se comprueba solo

Hasta la 0.13 el plugin era solo texto: reglas que el modelo debia recordar. El analisis de varios
proyectos reales mostro que casi todos los fallos eran reglas escritas que no se aplicaron —tareas
cerradas "sin verificar en navegador", indices con estados en texto libre, fichas que crecian sin
poda—. Desde la 0.14, lo comprobable lo comprueba codigo:

- **Estado estructurado.** Cada `spec.md` lleva una cabecera con su estado, nivel, dependencias,
  commit, verificacion y lo que falta; el indice se genera de ahi.
- **La herramienta `devteam`** (`plugins/devteam/scripts/devteam.mjs`, Node 18 o superior, sin
  dependencias) crea y actualiza tareas, ejecuta las pruebas guardando la salida en
  `tasks/<slug>/logs/`, y **comprueba el cierre**: sin commit, sin pruebas en `ok` o con pantallas
  tocadas y sin prueba de extremo a extremo, la tarea no se puede dar por cerrada; queda `parcial`
  con lo que falta.
- **Al iniciar sesion**, un hook inyecta en pocas lineas el modo de consumo, el entorno de pruebas,
  los pendientes con su antiguedad (los de mas de 21 dias se revalidan antes de ejecutarlos), lo
  parcial y los sprints a medias. En proyectos sin `.devteam/` no hace nada.
- **`/migrar`** convierte un proyecto con el formato anterior, con simulacro previo y sin perder nada:
  el indice anterior queda guardado entero.
- **Guardia antes de cada comando de shell.** Lo inequivoco se **deniega**: conectarse a un host que
  la ficha declara en `hosts_produccion`, `--no-verify`, forzar el push a `main`/`master`/`develop`,
  hacer push durante un `/sprint` y versionar dumps o respaldos (`.dump`, `.dump2`, `.bak`,
  `.backup`, `.sql.gz` y la carpeta `backups/`). Lo que puede ser legitimo se **pregunta**: borrar
  contenedores o volumenes sin el `prefijo_contenedores` del proyecto (varios proyectos comparten
  maquina; si usa varios prefijos, van como lista), `docker ... prune`, `compose down -v` y borrados recursivos fuera del
  proyecto. Tarda unos 70 ms por comando y no lee nada si el comando no le concierne. No juzga lo
  que no se ejecuta: los destinos de las redirecciones (`>/dev/null`, `2>&1`) ni el cuerpo de un
  heredoc que escribe un script. Resuelve las variables asignadas en el mismo comando y no pregunta por
  las que no puede ver. **Durante un `/sprint` no pregunta nunca**, porque nadie va a responder:
  deniega con el motivo y el modelo sigue por otro camino o lo anota para el informe.
- **Comprobacion de cierre al terminar cada turno.** Si una tarea de la sesion dice estar cerrada,
  parcial o bloqueada sin cumplir el minimo (commit, pruebas en `ok`, prueba de extremo a extremo si
  toca pantallas, prueba de arranque si el commit cambia como se construye o arranca, que falta si es
  parcial), el turno no termina: se le devuelve al modelo lo que
  falta. Si insiste, deja pasar, pero la tarea queda como `parcial` con el motivo en su `log.md`: el
  indice nunca dice "cerrada" sin serlo. Las tareas que siguen "en curso" no se tocan, porque pueden
  estar esperando tu respuesta. Una tarea devuelta a `pendiente` tampoco: no dice estar terminada. Cerrar a mano una tarea que venia parcial o pendiente sin cumplir el
  minimo se permite, pero la herramienta avisa y lo anota en su `log.md`.
- **Verificacion con evidencia.** `ok` en las pruebas debe venir de una ejecucion con `devteam run`,
  cuya salida queda en `logs/`; si no la hay, `check` avisa. Una tarea que no cambia codigo
  (inventario, analisis) registra `no-aplica`, que la herramienta rechaza si el commit toca codigo o
  la tarea toca pantallas.
- **Prueba de arranque cuando el cambio toca la plataforma.** Si el commit de una tarea cambia
  imagenes, composicion, dependencias, ajustes, migraciones, scripts de arranque o despliegue, o
  procesos en segundo plano, `check` exige `verificacion.arranque=ok`: la aplicacion se levanto como
  en el despliegue y sus procesos siguieron vivos. Si el cambio de verdad no afecta al arranque, una
  linea `Arranque no necesario: <motivo>` en `log.md` lo convierte en aviso. Al crear la tarea,
  `devteam new ... --plataforma si` la deja pendiente desde el principio.
- **Ficha en dos niveles.** `context.md` es el nucleo que lee todo agente en cada arranque, con un
  objetivo de 150 lineas, 25 trampas y 20 lecciones que `devteam lint` vigila. Las recetas largas
  —como levantar el entorno de pruebas, como desplegar— van a `.devteam/ref/` y en la ficha queda su
  resumen y el puntero. `/migrar` las mueve solo; consolidar trampas y lecciones lo propone el modelo
  y lo aplica con tu confirmacion. Las decisiones sustituidas pasan a `decisions-historico.md`.
- **Pruebas contra una copia local de produccion**, por defecto cuando hay dumps del proyecto en la
  maquina: el dump restaurado una vez en una plantilla y una copia clonada de ella por tarea, solo en `127.0.0.1`, credenciales desechables, el
  `.env` real anulado, y en informes y logs solo conteos y agregados. Los dumps los pones tu: el
  equipo nunca se conecta a produccion para obtenerlos, y la guardia impide versionarlos. Sin dumps,
  datos sinteticos (`datos_prueba` en la cabecera de la ficha).

**Otros plugins con hooks.** context-mode 1.x reescribia cada llamada a Agent despues de que el modo
automatico la revisaba, y el clasificador la rechazaba: los `/sprint` no podian lanzar al
`implementer`. La 2.x ya no lo hace (necesita Node 24.15 o superior). Si el inicio de sesion detecta
la 1.x, avisa y propone actualizarla.

El repositorio del plugin tiene su propio `pre-commit` (`.githooks/`): no deja confirmar cambios de
un plugin sin subir su version, ni un README que no cuadre con los comandos, ni la herramienta con
sus pruebas en rojo. Se activa una vez por clon con `git config core.hooksPath .githooks`.

## Herramientas de diseno

devteam no trae herramientas de diseno propias ni las instala: **detecta las que haya y las usa**.
Ninguna es obligatoria, y sin ellas el equipo trabaja como siempre. `node <ruta>/devteam.mjs diseno`
dice cuales ve y como instalar las que faltan.

| Herramienta | Que aporta | Donde la usa devteam | Instalacion (una vez, para todos los proyectos) |
|---|---|---|---|
| [impeccable](https://github.com/pbakaus/impeccable) | Guias por encargo y detector determinista de defectos visuales | Todo el trabajo de interfaz: es la base | `/plugin marketplace add pbakaus/impeccable` y `/plugin install impeccable@impeccable` |
| [frontend-design](https://github.com/anthropics/claude-plugins-official) (Anthropic) | Direccion estetica distintiva, lejos de lo que parece plantilla | Direcciones nuevas en `/kickoff` y en el nivel 3 de `/redesign` | `/plugin install frontend-design@claude-plugins-official` |
| [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Base local de estilos, paletas, tipografias, graficos y reglas de UX por stack; genera tokens | Fundamentar direcciones y sistemas; dudas concretas del stack en `frontend` | `/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill` y `/plugin install ui-ux-pro-max@ui-ux-pro-max-skill`. Necesita Python 3 |
| [Frontend-Design-Audit](https://github.com/mistyhx/frontend-design-audit) | Revision de usabilidad con 15 principios y severidad de 0 a 4, sobre codigo o URL | Diagnosticos de `/audit` y `/redesign` | `/plugin marketplace add mistyhx/frontend-design-audit` y `/plugin install frontend-design-audit@frontend-design-audit` |
| [shadcn/ui](https://ui.shadcn.com) | Componentes React/Tailwind accesibles que se copian al proyecto como codigo propio; CLI para buscarlos, leer su codigo y documentacion, y anadirlos | Solo en proyectos que ya lo usan (`components.json`); adoptarlo se propone en `/kickoff` o `/redesign` | No se instala en Claude: es del proyecto (`npx shadcn@latest init`). MCP opcional: `npx shadcn@latest mcp init --client claude`. Gratis, MIT, sin clave de API |

Cuando hay alguna, **el inicio de sesion** anade una linea "Diseno: ..." con sus rutas y comandos. La
sesion se la pasa a `ui-designer`, `frontend` e `implementer` en las tareas con pantallas. Los agentes
leen sus guias como documentos: no pueden invocarlas como skills.

Cada una tiene su papel, para no hacer dos veces lo mismo. En los diagnosticos, el detector de
impeccable cubre lo mecanico, Frontend-Design-Audit la usabilidad y las guias de impeccable la
calidad visual. Las severidades se traducen a las del equipo: P0 y 4 son `critica`, P1 y 3 `alta`,
P2 y 2 `media`, P3 y 1 `baja`. En modo economico, solo el detector y una guia.

Cuidados:

- **De Frontend-Design-Audit solo se usa la evaluacion.** Su paso de implementar los arreglos no
  entra en `/audit` ni en `/redesign`, que no tocan codigo: los arreglos salen como tareas.
- **frontend-design no pasa por encima de un sistema existente.** Su "riesgo estetico" vale para
  presentaciones y direcciones nuevas; en una herramienta de uso diario se traduce en precision.
- **UI/UX Pro Max necesita Python 3** (en Windows no viene instalado). Si falta, devteam lo dice y no usa
  su buscador; los agentes no instalan Python por su cuenta.
- **shadcn/ui es una decision del proyecto, no del equipo.** Solo cuenta si existe `components.json`;
  adoptarlo en un proyecto que no lo usa lo decide el usuario en `/kickoff` o `/redesign` (niveles 2
  y 3) y queda en `decisions.md`. Cualquier agente consulta (`search`, `view`, `docs`, `info --json`)
  con el ejecutor del proyecto (npx, pnpm dlx o bunx). `add` lo ejecuta la sesion principal, o el
  `implementer` en `/sprint`, siempre tras `--dry-run` para no pisar un componente personalizado, y
  solo de los registros declarados en `components.json`; otro registro o una URL necesitan
  confirmacion. `init`, `migrate`, `apply` y `preset` nunca sin el usuario. Los colores van a sus
  variables de tema.

### impeccable en detalle

[impeccable](https://github.com/pbakaus/impeccable) (Paul Bakaus, Apache 2.0) da a un agente
vocabulario y guias de diseno (`critique`, `audit`, `polish`, `bolder`, `quieter`, `layout`,
`typeset`...) y un **detector determinista** de unas sesenta reglas que encuentra lo generico de las
interfaces hechas por IA y los fallos mecanicos: contraste, texto diminuto, desbordes, imagenes rotas,
deriva del sistema de diseno. El detector no usa modelo ni clave de API.

Tambien se puede instalar por proyecto, con `npx impeccable install` desde su raiz. Con impeccable
instalado:

- **El inicio de sesion** anade una linea con la ruta de sus guias, su detector y si existen
  `PRODUCT.md` y `DESIGN.md`. La sesion se la pasa a `ui-designer`, `frontend` e `implementer` en las
  tareas con pantallas.
- **`ui-designer`** clasifica cada pantalla (en una aplicacion de gestion, casi siempre "Operate":
  precision y contencion), sigue la guia que corresponde al encargo, lee su suelo de calidad antes de
  prototipar y pasa el detector a cada `mockup.html` antes de entregarlo. Sigue escribiendo solo en
  `.devteam/`.
- **`frontend` e `implementer`** leen el mismo suelo de calidad antes de escribir interfaz y pasan el
  detector a los archivos que cambian. En `/feature` queda en `logs/diseno.log` con `devteam run`.
- **`/redesign`** mide con el detector el codigo y las pantallas en local antes del diagnostico, que
  se hace con sus guias de `critique` y `audit` y gravedades de P0 a P3. El sistema de diseno nuevo
  queda en `DESIGN.md`.
- **`/kickoff`** disena las direcciones visuales con su guia de trabajo nuevo y deja `PRODUCT.md` y
  `DESIGN.md` en la raiz. **`/onboard`** apunta a ellos desde la ficha en lugar de copiarlos.
- **`/audit` y `/uitest`** suman el detector sobre la carpeta de la interfaz o sobre las URL locales.

Su propio hook revisa cada archivo de interfaz que se edita y hace una pasada completa al final del
turno. Convive con los de devteam: el suyo avisa de defectos de diseno, el de devteam vigila el
cierre de la tarea.

Dos cuidados:

- **`DESIGN.md` no es `design.md`.** El primero, en la raiz del proyecto, es el sistema visual de
  impeccable. El segundo, en `tasks/<slug>/`, es la arquitectura de la tarea que escribe `tech-lead`.
- **Su modo `live`** abre el servidor de desarrollo con un panel para probar variantes. Si nadie
  sondea el chat, aplica los cambios lanzando otro agente **sin permisos ni sandbox**. Los agentes de
  devteam no lo usan. Si lo usas tu, arranca con `IMPECCABLE_LIVE_COPY_AGENT=chat` en el entorno.
  Nunca contra un sitio desplegado.

## Modificar el equipo

Edita los archivos de `plugins/devteam/` y confirma el cambio. Los agentes se recargan al abrir
una sesion nueva. La maquina donde vive el repositorio tiene el marketplace registrado como
directorio local, asi que ahi los cambios se ven sin pasar por GitHub; las demas consumen la
version publicada y la traen con `marketplace update` y `plugin update`.

**Sube la version en cada publicacion, o los cambios no llegaran a las demas maquinas.** Claude Code
guarda una copia del plugin en una carpeta con su numero de version, y `plugin update` solo la
renueva cuando ese numero cambia. Si publicas cambios sin tocar `version` en
`plugins/devteam/.claude-plugin/plugin.json`, las otras maquinas creen que ya estan al dia y se
quedan con la copia vieja. Despues de subir la version, etiqueta y publica:

```bash
claude plugin tag plugins/devteam --push
```

Dos cosas que conviene respetar al modificarlo:

- **No incrustes contexto de un proyecto concreto en un agente.** Si hace falta que sepa algo del
  proyecto, va en su `context.md`, no en el prompt.
- **No crees agentes por tecnologia.** Un agente por framework reintroduce el problema que la
  fusion de `frontend` y `backend` vino a resolver.

Lo que mas conviene ajustar con el uso son los `description` de los agentes: son lo unico que la
sesion principal lee para decidir a quien convocar. Si un especialista no se convoca cuando
deberia, el problema casi siempre esta ahi.
