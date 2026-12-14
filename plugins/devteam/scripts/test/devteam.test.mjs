// Pruebas de devteam.mjs. Ejecutar con: node --test plugins/devteam/scripts/test/devteam.test.mjs
// Los proyectos de ejemplo son inventados: el repositorio es publico.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  main, parsearCabecera, serializarCabecera, validarSpec, traducirEstado, slugDeCelda,
  leerIndiceAnterior, planearMigracion, comprobarTarea, estadoProyecto, revisarProyecto,
  textoInicio, MARCA_INDICE, hoy, esArchivoPlataforma,
} from '../devteam.mjs';

function proyecto(archivos = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-test-'));
  fs.mkdirSync(path.join(root, '.devteam', 'tasks'), { recursive: true });
  for (const [rel, contenido] of Object.entries(archivos)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, contenido);
  }
  return root;
}

async function cli(root, ...argv) {
  let out = '';
  let err = '';
  const codigo = await main(['--root', root, ...argv], { out: (s) => { out += s; }, err: (s) => { err += s; } }, {});
  return { codigo, out, err };
}

const leer = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// ---------------------------------------------------------------- cabecera

test('parsea y vuelve a escribir la cabecera sin perder nada', () => {
  const texto = [
    '---',
    'slug: pago-tarjeta',
    'titulo: "Pago: con tarjeta"   # comentario',
    'estado: parcial',
    'depende: [cobro-base, "con, coma"]',
    'cerrada:',
    'verificacion:',
    '  pruebas: ok',
    '  e2e: pendiente',
    'falta: probar en el telefono',
    '---',
    '',
    '# Pago',
    'cuerpo',
  ].join('\n');
  const { data, body, errores } = parsearCabecera(texto);
  assert.deepEqual(errores, []);
  assert.equal(data.titulo, 'Pago: con tarjeta');
  assert.deepEqual(data.depende, ['cobro-base', 'con, coma']);
  assert.equal(data.cerrada, '');
  assert.deepEqual(data.verificacion, { pruebas: 'ok', e2e: 'pendiente' });
  assert.equal(body, '# Pago\ncuerpo');
  const otra = parsearCabecera(serializarCabecera(data) + '\n' + body);
  assert.deepEqual(otra.data, data);
});

test('sin cabecera devuelve data null y conserva el cuerpo', () => {
  const r = parsearCabecera('# viejo\ntexto');
  assert.equal(r.data, null);
  assert.equal(r.body, '# viejo\ntexto');
});

test('acepta finales de linea de Windows', () => {
  const r = parsearCabecera('---\r\nslug: a-b\r\nestado: pendiente\r\n---\r\ncuerpo\r\n');
  assert.equal(r.data.slug, 'a-b');
});

test('validarSpec detecta valores fuera de lista y slug distinto', () => {
  const e = validarSpec({ slug: 'otro', estado: 'hecha', nivel: 'enorme', verificacion: { e2e: 'quizas' }, creada: '18/11/2026' }, 'mi-tarea');
  assert.ok(e.some((x) => x.includes('no coincide')));
  assert.ok(e.some((x) => x.startsWith('estado')));
  assert.ok(e.some((x) => x.startsWith('nivel')));
  assert.ok(e.some((x) => x.startsWith('verificacion.e2e')));
  assert.ok(e.some((x) => x.startsWith('creada')));
});

// ---------------------------------------------------------------- new, set, index

test('new crea el spec con cabecera valida y regenera el indice', async () => {
  const root = proyecto();
  const r = await cli(root, 'new', 'exportar-pdf', '--titulo', 'Exportar facturas a PDF', '--origen', 'plan 2026-11-18', '--nivel', 'estandar', '--gravedad', 'alta', '--pantallas', 'si');
  assert.equal(r.codigo, 0, r.err);
  const { data } = parsearCabecera(leer(root, '.devteam/tasks/exportar-pdf/spec.md'));
  assert.equal(data.estado, 'pendiente');
  assert.equal(data.verificacion.e2e, 'pendiente');
  assert.equal(data.creada, hoy());
  const indice = leer(root, '.devteam/tasks/index.md');
  assert.ok(indice.startsWith(MARCA_INDICE));
  assert.match(indice, /\[exportar-pdf\]\(exportar-pdf\/spec\.md\) — Exportar facturas a PDF \| alta \| estandar \| — \| pendiente \|/);
});

test('new rechaza un slug que ya tiene cabecera y adopta uno sin cabecera', async () => {
  const root = proyecto({ '.devteam/tasks/vieja-tarea/spec.md': '# vieja\n\ncuerpo original\n' });
  assert.equal((await cli(root, 'new', 'vieja-tarea')).codigo, 0);
  assert.match(leer(root, '.devteam/tasks/vieja-tarea/spec.md'), /cuerpo original/);
  assert.equal((await cli(root, 'new', 'vieja-tarea')).codigo, 1);
});

test('set cambia campos anidados, fija la fecha de cierre y valida', async () => {
  const root = proyecto();
  await cli(root, 'new', 'a-b');
  assert.equal((await cli(root, 'set', 'a-b', 'estado=cerrada', 'verificacion.pruebas=ok', 'depende=x-y,z-w')).codigo, 0);
  const { data } = parsearCabecera(leer(root, '.devteam/tasks/a-b/spec.md'));
  assert.equal(data.cerrada, hoy());
  assert.equal(data.verificacion.pruebas, 'ok');
  assert.deepEqual(data.depende, ['x-y', 'z-w']);
  const mal = await cli(root, 'set', 'a-b', 'estado=terminadisima');
  assert.equal(mal.codigo, 1);
  assert.match(mal.err, /estado/);
});

test('index se niega a pisar un indice del formato anterior', async () => {
  const root = proyecto({ '.devteam/tasks/index.md': '| Fecha | Tarea | Estado |\n|---|---|---|\n| 2026-10-01 | x-y | cerrada |\n' });
  const r = await cli(root, 'index');
  assert.equal(r.codigo, 2);
  assert.match(leer(root, '.devteam/tasks/index.md'), /x-y/);
});

// ---------------------------------------------------------------- check

async function tareaCerrable(root, slug, extra = []) {
  await cli(root, 'new', slug);
  fs.writeFileSync(path.join(root, '.devteam/tasks', slug, 'log.md'), 'Hecho.\nEntorno de pruebas usado: ninguno\n');
  await cli(root, 'set', slug, 'estado=cerrada', 'verificacion.pruebas=ok', ...extra);
}

test('check deja cerrar una tarea completa fuera de git', async () => {
  const root = proyecto();
  await tareaCerrable(root, 'tarea-ok');
  const r = comprobarTarea(root, 'tarea-ok');
  assert.ok(r.ok, r.errores.join('\n'));
});

test('check bloquea pantallas sin e2e, parcial sin falta y log sin entorno', async () => {
  const root = proyecto();
  await cli(root, 'new', 'con-pantalla', '--pantallas', 'si');
  fs.writeFileSync(path.join(root, '.devteam/tasks/con-pantalla/log.md'), 'Hecho.\n');
  await cli(root, 'set', 'con-pantalla', 'estado=cerrada', 'verificacion.pruebas=ok');
  const r = comprobarTarea(root, 'con-pantalla');
  assert.equal(r.ok, false);
  assert.ok(r.errores.some((e) => e.includes('e2e')));
  assert.ok(r.errores.some((e) => e.includes('entorno')));

  await cli(root, 'new', 'a-medias');
  fs.writeFileSync(path.join(root, '.devteam/tasks/a-medias/log.md'), 'Entorno de pruebas usado: ninguno\n');
  await cli(root, 'set', 'a-medias', 'estado=parcial');
  assert.ok(comprobarTarea(root, 'a-medias').errores.some((e) => e.includes('sin falta')));
});

test('check detecta el indice desactualizado', async () => {
  const root = proyecto();
  await tareaCerrable(root, 'tarea-ok');
  const p = path.join(root, '.devteam/tasks/index.md');
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('| cerrada |', '| pendiente |'));
  assert.ok(comprobarTarea(root, 'tarea-ok').errores.some((e) => e.includes('indice')));
});

test('check exige un commit que exista cuando hay git', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('git no disponible');
  const root = proyecto({ 'a.txt': 'x' });
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  git('add', 'a.txt');
  git('commit', '-qm', 'inicial');
  const hash = git('rev-parse', '--short', 'HEAD').stdout.trim();
  await tareaCerrable(root, 'con-git');
  assert.ok(comprobarTarea(root, 'con-git').errores.some((e) => e.includes('sin commit')));
  await cli(root, 'set', 'con-git', 'commit=deadbe1');
  assert.ok(comprobarTarea(root, 'con-git').errores.some((e) => e.includes('no existe')));
  await cli(root, 'set', 'con-git', `commit=${hash}`);
  assert.ok(comprobarTarea(root, 'con-git').ok);
});

test('begin y end marcan y cierran la tarea en curso', async () => {
  const root = proyecto();
  await cli(root, 'new', 'en-marcha');
  await main(['--root', root, 'begin', 'en-marcha'], { out: () => {}, err: () => {} }, { CLAUDE_CODE_SESSION_ID: 'sesion-1' });
  const marca = JSON.parse(leer(root, '.devteam/tasks/en-marcha/.activa'));
  assert.equal(marca.session_id, 'sesion-1');
  assert.equal((await cli(root, 'end', 'en-marcha')).codigo, 1, 'sigue en curso: no puede cerrarse');
  fs.writeFileSync(path.join(root, '.devteam/tasks/en-marcha/log.md'), 'Entorno de pruebas usado: ninguno\n');
  await cli(root, 'set', 'en-marcha', 'estado=cerrada', 'verificacion.pruebas=ok');
  assert.equal((await cli(root, 'end', 'en-marcha')).codigo, 0);
  assert.equal(fs.existsSync(path.join(root, '.devteam/tasks/en-marcha/.activa')), false);
});

test('begin ignora la marca .activa en git', async () => {
  const root = proyecto({ '.devteam/.gitignore': 'tmp/' });
  await cli(root, 'new', 'una');
  await cli(root, 'begin', 'una');
  await cli(root, 'new', 'otra');
  await cli(root, 'begin', 'otra');
  const gi = leer(root, '.devteam/.gitignore');
  assert.match(gi, /^tmp\/$/m, 'conserva lo que habia');
  assert.equal(gi.match(/^\.activa$/gm).length, 1, 'una sola vez');
});

test('set a cerrada sin el minimo avisa y, si no venia en curso, lo anota en log.md', async () => {
  const root = proyecto();
  await cli(root, 'new', 'vieja');
  fs.writeFileSync(path.join(root, '.devteam/tasks/vieja/log.md'), 'Entorno de pruebas usado: ninguno\n');
  await cli(root, 'set', 'vieja', 'estado=parcial', 'falta=verlo en navegador');
  const r = await cli(root, 'set', 'vieja', 'estado=cerrada');
  assert.match(r.out, /aviso: cerrada sin cumplir el minimo/);
  assert.match(leer(root, '.devteam/tasks/vieja/log.md'), /pasa de "parcial" a "cerrada" sin cumplir el minimo \(cerrada con verificacion\.pruebas/);

  await cli(root, 'new', 'en-marcha');
  fs.writeFileSync(path.join(root, '.devteam/tasks/en-marcha/log.md'), 'Entorno de pruebas usado: ninguno\n');
  await cli(root, 'set', 'en-marcha', 'estado=en-curso');
  const r2 = await cli(root, 'set', 'en-marcha', 'estado=cerrada');
  assert.match(r2.out, /aviso: cerrada sin cumplir el minimo/);
  assert.doesNotMatch(leer(root, '.devteam/tasks/en-marcha/log.md'), /sin cumplir/, 'desde en-curso es el flujo normal');

  const r3 = await cli(root, 'set', 'en-marcha', 'verificacion.pruebas=ok');
  assert.doesNotMatch(r3.out, /aviso/, 'ya estaba cerrada: no repite');
});

test('pruebas no-aplica solo vale si no hay codigo ni pantallas', async (t) => {
  const root = proyecto();
  await tareaCerrable(root, 'inventario', ['verificacion.pruebas=no-aplica']);
  assert.ok(comprobarTarea(root, 'inventario').ok, comprobarTarea(root, 'inventario').errores.join('\n'));
  await cli(root, 'set', 'inventario', 'toca_pantallas=si', 'verificacion.e2e=ok');
  assert.ok(comprobarTarea(root, 'inventario').errores.some((e) => e.includes('toca pantallas')));

  if (spawnSync('git', ['--version']).status !== 0) return t.skip('git no disponible');
  const g = proyecto({ 'app.py': 'x = 1\n', 'notas.md': 'hola\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: g, encoding: 'utf8' });
  git('init', '-q');
  git('add', 'app.py');
  git('commit', '-qm', 'codigo');
  const conCodigo = git('rev-parse', '--short', 'HEAD').stdout.trim();
  git('add', 'notas.md');
  git('commit', '-qm', 'docs');
  const soloDocs = git('rev-parse', '--short', 'HEAD').stdout.trim();
  await tareaCerrable(g, 'analisis', ['verificacion.pruebas=no-aplica', `commit=${soloDocs}`]);
  assert.ok(comprobarTarea(g, 'analisis').ok, comprobarTarea(g, 'analisis').errores.join('\n'));
  await cli(g, 'set', 'analisis', `commit=${conCodigo}`);
  assert.ok(comprobarTarea(g, 'analisis').errores.some((e) => e.includes('cambia codigo')));
});

test('reconoce los archivos que cambian como se construye o arranca la aplicacion', () => {
  for (const f of ['Dockerfile', 'docker/Dockerfile.prod', 'docker-compose.override.yml', 'deploy/compose.yml',
    'package.json', 'backend/requirements-dev.txt', 'pyproject.toml', 'src/Api/Api.csproj', 'go.mod',
    'app/settings/base.py', 'config/settings.py', 'src/Web/appsettings.Development.json', '.env.example',
    'docker-entrypoint.sh', 'apps/citas/migrations/0042_auto.py', 'src/Infra/Migrations/2026_Init.cs',
    'deploy/central/cron-cli.sh', 'src/Web/Program.cs', 'proyecto/celery.py']) {
    assert.ok(esArchivoPlataforma(f), f);
  }
  for (const f of ['src/app.py', 'frontend/src/App.tsx', 'tests/test_settings_view.py', 'README.md', 'docs/notas.txt', 'src/components/package-card.tsx']) {
    assert.equal(esArchivoPlataforma(f), false, f);
  }
});

test('cerrar un cambio de plataforma exige el arranque o un motivo escrito', async (t) => {
  const r0 = proyecto();
  await cli(r0, 'new', 'plan-docker', '--plataforma', 'si');
  assert.equal(leer(r0, '.devteam/tasks/plan-docker/spec.md').match(/arranque: (\S+)/)[1], 'pendiente');
  await tareaCerrable(r0, 'plan-docker');
  assert.ok(comprobarTarea(r0, 'plan-docker').errores.some((e) => e.includes('arranque esta pendiente')));

  if (spawnSync('git', ['--version']).status !== 0) return t.skip('git no disponible');
  const g = proyecto({ 'app.py': 'x = 1\n', 'Dockerfile': 'FROM scratch\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: g, encoding: 'utf8' });
  git('init', '-q');
  git('add', 'app.py');
  git('commit', '-qm', 'codigo');
  const soloCodigo = git('rev-parse', '--short', 'HEAD').stdout.trim();
  git('add', 'Dockerfile');
  git('commit', '-qm', 'imagen');
  const conImagen = git('rev-parse', '--short', 'HEAD').stdout.trim();

  await tareaCerrable(g, 'cambio', [`commit=${soloCodigo}`]);
  assert.ok(comprobarTarea(g, 'cambio').ok, 'sin archivos de plataforma basta con las pruebas');
  await cli(g, 'set', 'cambio', `commit=${conImagen}`);
  const r = comprobarTarea(g, 'cambio');
  assert.ok(r.errores.some((e) => e.includes('Dockerfile') && e.includes('verificacion.arranque=ok')), r.errores.join('\n'));
  fs.appendFileSync(path.join(g, '.devteam/tasks/cambio/log.md'), 'Arranque no necesario: solo cambia un comentario de la imagen\n');
  const r2 = comprobarTarea(g, 'cambio');
  assert.ok(r2.ok && r2.avisos.some((a) => a.includes('justifica')), 'con motivo escrito queda como aviso');
  await cli(g, 'set', 'cambio', 'verificacion.arranque=ok');
  assert.ok(comprobarTarea(g, 'cambio').avisos.every((a) => !a.includes('justifica')));
});

test('check avisa si la verificacion dice ok sin registros en logs/', async () => {
  const root = proyecto();
  await tareaCerrable(root, 'sin-evidencia');
  const r = comprobarTarea(root, 'sin-evidencia');
  assert.ok(r.ok, 'es un aviso, no bloquea');
  assert.ok(r.avisos.some((a) => a.includes('logs/')));
  await cli(root, 'run', 'sin-evidencia', 'pruebas', '--', 'node -e "1"');
  assert.equal(comprobarTarea(root, 'sin-evidencia').avisos.some((a) => a.includes('logs/')), false);
});

// ---------------------------------------------------------------- run

test('run guarda la salida y conserva el codigo de salida', async () => {
  const root = proyecto();
  await cli(root, 'new', 'con-pruebas');
  const bien = await cli(root, 'run', 'con-pruebas', 'unitarias', '--', 'node -e "console.log(\'12 passed\')"');
  assert.equal(bien.codigo, 0);
  assert.match(bien.out, /unitarias: OK/);
  assert.match(leer(root, '.devteam/tasks/con-pruebas/logs/unitarias.log'), /12 passed/);
  const mal = await cli(root, 'run', 'con-pruebas', 'e2e', '--', 'node -e "console.error(\'Error: boton roto\'); process.exit(3)"');
  assert.equal(mal.codigo, 3);
  assert.match(mal.out, /FALLO \(codigo 3\)/);
  assert.match(mal.out, /boton roto/);
});

// ---------------------------------------------------------------- estado, lint e inicio

test('status ordena pendientes por gravedad y marca los viejos', async () => {
  const root = proyecto();
  await cli(root, 'new', 'baja-x', '--gravedad', 'baja');
  await cli(root, 'new', 'alta-y', '--gravedad', 'alta');
  await cli(root, 'set', 'baja-x', 'creada=2026-01-01');
  const e = estadoProyecto(root, new Date(2026, 10, 18));
  assert.deepEqual(e.pendientes.map((p) => p.slug), ['alta-y', 'baja-x']);
  assert.equal(e.pendientes[1].revalidar, true);
});

test('lint avisa de fichas largas y archivos sueltos', () => {
  const trampas = Array.from({ length: 30 }, (_, i) => `- trampa ${i}`).join('\n');
  const root = proyecto({
    '.devteam/context.md': `---\nmodo_consumo: equilibrado\n---\n# Ficha\n\n## Trampas conocidas\n${trampas}\n`,
    '.devteam/run_up.log': 'x',
  });
  const r = revisarProyecto(root);
  assert.ok(r.avisos.some((a) => a.includes('Trampas')));
  assert.ok(r.avisos.some((a) => a.includes('run_up.log')));
});

test('el texto de inicio resume y avisa del formato anterior', async () => {
  const root = proyecto({
    '.devteam/context.md': '# Ficha\n\n## Modo de consumo\neconomico\n\n## Entorno de pruebas\nContenedor demo-pg con el dump de backups/.\n',
    '.devteam/tasks/vieja-sin-cabecera/spec.md': '# vieja\n',
  });
  const t = textoInicio(root, '/ruta/devteam.mjs');
  assert.match(t, /Herramienta: node "\/ruta\/devteam\.mjs"/);
  assert.match(t, /Modo de consumo: economico/);
  assert.match(t, /demo-pg/);
  assert.match(t, /Formato anterior/);
  assert.ok(t.split('\n').length <= 40);
});

test('el hook de inicio no hace nada fuera de un proyecto con .devteam', async () => {
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'sin-devteam-'));
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '..', 'devteam.mjs'), 'hook', 'session-start'], { input: JSON.stringify({ cwd: fuera }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

// ---------------------------------------------------------------- migracion

test('traducirEstado es conservador', () => {
  assert.deepEqual(traducirEstado('cerrada'), { estado: 'cerrada', falta: '', dudoso: false });
  assert.equal(traducirEstado('cerrada (sin prueba visual en navegador)').estado, 'parcial');
  assert.equal(traducirEstado('cerrada (sin prueba visual en navegador)').falta, 'sin prueba visual en navegador');
  assert.equal(traducirEstado('cerrada (1203 OK); despliegue manual a cargo del usuario').estado, 'cerrada');
  assert.equal(traducirEstado('cerrada; sin commitear').estado, 'cerrada');
  assert.equal(traducirEstado('**hecha** (integrada en main)').estado, 'cerrada');
  assert.equal(traducirEstado('cerrada 2026-10-13 (rama fix/x, sin commit; sin prueba en navegador)').falta, 'rama fix/x, sin commit; sin prueba en navegador');
  assert.equal(traducirEstado('cerrada; falta UI de configuracion').estado, 'parcial');
  assert.deepEqual(traducirEstado('cerrada (codigo listo); pendiente de desplegar'), { estado: 'cerrada', falta: 'codigo listo); pendiente de desplegar', dudoso: false });
  assert.equal(traducirEstado('cerrada; falta desplegar y probar en telefono').estado, 'parcial');
  assert.equal(traducirEstado('parcial: falta probar en telefono').falta, 'falta probar en telefono');
  assert.equal(traducirEstado('bloqueada: decision legal').estado, 'bloqueada');
  assert.equal(traducirEstado('pendiente (auditoria 2026-09-21)').estado, 'pendiente');
  assert.equal(traducirEstado('corrida hecha').dudoso, true);
});

test('slugDeCelda reconoce enlaces, codigo y texto', () => {
  assert.equal(slugDeCelda('[pago-tarjeta](pago-tarjeta/spec.md)'), 'pago-tarjeta');
  assert.equal(slugDeCelda('`limpieza-deps`'), 'limpieza-deps');
  assert.equal(slugDeCelda('errores-api-2026-11-06 — se cayo el worker'), 'errores-api-2026-11-06');
});

test('lee indices anteriores con columnas distintas', () => {
  const filas = leerIndiceAnterior([
    '# Indice', '',
    '| Fecha | Tarea / evento | Gravedad | Esfuerzo | Depende de | Estado |',
    '|---|---|---|---|---|---|',
    '| 2026-10-27 | [mapa-zonas](mapa-zonas/spec.md) | — | estándar | zonas-backend | parcial: falta build nativo |',
  ].join('\n'));
  assert.equal(filas.length, 1);
  assert.equal(filas[0].nivel, 'estándar');
  assert.equal(filas[0].depende, 'zonas-backend');
});

function proyectoAnterior() {
  return proyecto({
    '.devteam/context.md': '# Ficha\n\n## Modo de consumo\nequilibrado\n\n## Datos sensibles\nHistorias clinicas.\n',
    '.devteam/tasks/index.md': [
      '# Indice de tareas', '',
      '| Fecha | Tarea | Resumen | Estado |',
      '|---|---|---|---|',
      '| 2026-11-17 | menu-recortado | Menu del buscador recortado en la tabla | cerrada |',
      '| 2026-11-14 | aviso-cobertura | Modal de cobertura sin traza | cerrada (sin prueba visual en navegador) |',
      '| 2026-11-10 | cita-atomica | El check-in no era atomico | parcial: faltan citas huerfanas |',
      '| 2026-11-09 | evento-sin-carpeta | Caida del worker nocturno | cerrada (`a1b2c3d`) |',
      '| 2026-11-08 | Una fila sin slug | algo | cerrada |',
      '| 2026-11-01 | revisar-permisos | Permisos de la auditoria | pendiente (auditoria 2026-11-01) |',
    ].join('\n'),
    '.devteam/tasks/menu-recortado/spec.md': '# menu-recortado\n\ncuerpo\n',
    '.devteam/tasks/aviso-cobertura/spec.md': '# aviso\n',
    '.devteam/tasks/cita-atomica/spec.md': '# cita\n',
    '.devteam/tasks/cita-atomica/log.md': 'log\n',
    '.devteam/tasks/revisar-permisos/spec.md': '# permisos\n',
    '.devteam/tasks/huerfana-con-log/spec.md': '# huerfana\n',
    '.devteam/tasks/huerfana-con-log/log.md': 'se trabajo\n',
  });
}

test('el simulacro de migracion no cambia nada y traduce bien', () => {
  const root = proyectoAnterior();
  const antes = leer(root, '.devteam/tasks/index.md');
  const plan = planearMigracion(root);
  assert.equal(leer(root, '.devteam/tasks/index.md'), antes);
  const por = Object.fromEntries(plan.acciones.map((a) => [a.slug, a]));
  assert.equal(por['menu-recortado'].data.estado, 'cerrada');
  assert.equal(por['aviso-cobertura'].data.estado, 'parcial');
  assert.equal(por['aviso-cobertura'].data.verificacion.e2e, 'pendiente');
  assert.equal(por['cita-atomica'].data.estado, 'parcial');
  assert.equal(por['revisar-permisos'].data.origen, 'audit 2026-11-01');
  assert.equal(por['evento-sin-carpeta'].tipo, 'crear');
  assert.equal(por['evento-sin-carpeta'].data.commit, 'a1b2c3d');
  assert.equal(por['huerfana-con-log'].data.estado, 'parcial');
  assert.equal(plan.noInterpretadas.length, 1);
  assert.equal(plan.fichaNueva.modo_consumo, 'equilibrado');
  assert.equal(plan.fichaNueva.datos_sensibles, 'si');
});

test('migrate --apply convierte, conserva cuerpos y el indice anterior', async () => {
  const root = proyectoAnterior();
  const r = await cli(root, 'migrate', '--apply');
  assert.equal(r.codigo, 0, r.err);
  assert.match(leer(root, '.devteam/tasks/menu-recortado/spec.md'), /^---\nslug: menu-recortado[\s\S]*\ncuerpo\n/);
  assert.match(leer(root, '.devteam/tasks/index-anterior.md'), /Una fila sin slug/);
  assert.ok(leer(root, '.devteam/tasks/index.md').startsWith(MARCA_INDICE));
  assert.match(leer(root, '.devteam/tasks/evento-sin-carpeta/spec.md'), /Fila original/);
  assert.match(leer(root, '.devteam/context.md'), /^---\nmodo_consumo: equilibrado/);
  assert.equal(revisarProyecto(root).errores.length, 0, revisarProyecto(root).errores.join('\n'));
  assert.equal((await cli(root, 'migrate')).out.trim(), 'nada que migrar: el proyecto ya usa el formato estructurado');
});

test('migra indices sin cabecera de tabla y carpetas sin spec.md', () => {
  const root = proyecto({
    '.devteam/tasks/index.md': '| 2026-10-27 | usuarios-inactivos | Usuarios inactivos fuera de agendas | parcial |\n| 2026-10-11 | deploy-pull | El despliegue descarga main | cerrada |\n',
    '.devteam/tasks/usuarios-inactivos/log.md': 'log\n',
    '.devteam/tasks/deploy-pull/log.md': 'log\n',
    '.devteam/tasks/solo-con-log/log.md': 'log\n',
  });
  const plan = planearMigracion(root);
  const por = Object.fromEntries(plan.acciones.map((a) => [a.slug, a]));
  assert.equal(por['usuarios-inactivos'].data.estado, 'parcial');
  assert.equal(por['deploy-pull'].data.estado, 'cerrada');
  assert.equal(por['solo-con-log'].data.estado, 'parcial');
  assert.equal(plan.acciones.length, 3);
});

// ---------------------------------------------------------------- guardia de comandos

import { evaluarComando, partirComando, guardia, RE_GUARDIA } from '../devteam.mjs';

const ctxBase = { root: process.cwd(), prefijo: 'demo-', hostsProduccion: ['10.0.0.5', 'db.cliente.com'], sprintActivo: false, archivosSinVersionar: () => [] };
const decide = (cmd, extra = {}) => evaluarComando(cmd, { ...ctxBase, ...extra }).decision;

test('partirComando respeta comillas y separadores', () => {
  assert.deepEqual(partirComando('git commit -m "a; b" && git push origin main'), [['git', 'commit', '-m', 'a; b'], ['git', 'push', 'origin', 'main']]);
  assert.deepEqual(partirComando("echo 'x|y' | grep x"), [['echo', 'x|y'], ['grep', 'x']]);
});

test('la guardia deniega conexiones a produccion y pregunta por otras menciones', () => {
  assert.equal(decide('psql -h 10.0.0.5 -U app sti_db'), 'deny');
  assert.equal(decide('DATABASE_URL=postgres://u:p@db.cliente.com:5432/x npm test'), 'deny');
  assert.equal(decide('ssh admin@db.cliente.com'), 'ask');
  assert.equal(decide('psql -h 127.0.0.1 -p 55440 -U postgres sti_db'), 'allow');
  assert.equal(decide('psql -h 10.0.0.50 x'), 'allow', 'otro host que solo comparte prefijo');
});

test('la guardia deniega saltarse hooks y forzar ramas principales', () => {
  assert.equal(decide('git commit --no-verify -m x'), 'deny');
  assert.equal(decide('git commit -n -m x'), 'deny');
  assert.equal(decide('git push --force origin main'), 'deny');
  assert.equal(decide('git push -f origin HEAD:master'), 'deny');
  assert.equal(decide('git push --force-with-lease origin feat/x'), 'allow');
  assert.equal(decide('git push -f'), 'ask');
  assert.equal(decide('git push origin feat/x'), 'allow');
  assert.equal(decide('git push origin feat/x', { sprintActivo: true }), 'deny');
});

test('la guardia no deja versionar dumps', () => {
  assert.equal(decide('git add backups/sti_db_20261011.dump'), 'deny');
  assert.equal(decide('git add -A', { archivosSinVersionar: () => ['src/a.py', 'backups/x.dump'] }), 'deny');
  assert.equal(decide('git add -A', { archivosSinVersionar: () => ['src/a.py'] }), 'allow');
  assert.equal(decide('git add src/a.py'), 'allow');
  assert.equal(decide('git add demo_prod_2026-11-06.dump2'), 'deny', 'con numero al final');
  assert.equal(decide('git add datos.bak3'), 'deny');
  assert.equal(decide('git add base.backup'), 'deny');
  assert.equal(decide('git add base.sql.bz2'), 'deny');
  assert.equal(decide('git add migracion.sql'), 'allow', 'un .sql suelto es codigo');
});

test('la guardia acepta varios prefijos de contenedores', () => {
  const ctx = { prefijo: ['demo_repair-', 'demo-prodlocal-'] };
  assert.equal(decide('docker rm -f demo_repair-db-1', ctx), 'allow');
  assert.equal(decide('docker rm -f demo-prodlocal-pg', ctx), 'allow');
  assert.equal(decide('docker rm -f demo-otro-pg', ctx), 'ask');
});

test('la guardia pregunta antes de tocar contenedores ajenos o borrar fuera', () => {
  assert.equal(decide('docker rm -f demo-task-x-pg'), 'allow');
  assert.equal(decide('docker rm -f otro-proyecto-db'), 'ask');
  assert.equal(decide('docker volume rm rclinic_pgdata'), 'ask');
  assert.equal(decide('docker stop otro-proyecto-db'), 'allow', 'parar es reversible');
  assert.equal(decide('docker rm -f x', { prefijo: '' }), 'ask');
  assert.equal(decide('docker system prune -af'), 'ask');
  assert.equal(decide('docker compose down -v'), 'ask');
  assert.equal(decide('docker compose down'), 'allow');
  assert.equal(decide('rm -rf node_modules dist'), 'allow');
  assert.equal(decide('rm -rf ~/proyectos'), 'ask');
  assert.equal(decide('rm -rf /'), 'ask');
});

test('la guardia no hace nada con comandos ajenos ni fuera de un proyecto', () => {
  assert.equal(RE_GUARDIA.test('npm test'), false);
  assert.equal(guardia({ tool_input: { command: 'npm test' } }), null);
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'sin-devteam-'));
  assert.equal(guardia({ cwd: fuera, tool_input: { command: 'git push --force origin main' } }), null);
});

test('la guardia lee la ficha y el sprint en curso del proyecto', async () => {
  const root = proyecto({ '.devteam/context.md': '---\nprefijo_contenedores: demo-\nhosts_produccion: [10.9.9.9]\n---\n# Ficha\n' });
  const r = guardia({ cwd: root, tool_input: { command: 'mysql -h 10.9.9.9 app' } });
  assert.equal(r.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(r.hookSpecificOutput.permissionDecisionReason, /produccion/);
  fs.mkdirSync(path.join(root, '.devteam/runs/2026-11-18'), { recursive: true });
  fs.writeFileSync(path.join(root, '.devteam/runs/2026-11-18/run.md'), '---\nestado: en-curso\nsession_id: s-1\n---\n# Sprint\n');
  assert.equal(guardia({ cwd: root, session_id: 's-1', tool_input: { command: 'git push origin feat/x' } }).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(guardia({ cwd: root, session_id: 'otra', tool_input: { command: 'git push origin feat/x' } }), null);
});

// ---------------------------------------------------------------- cierre (Stop)

import { cierre } from '../devteam.mjs';

async function tareaActiva(root, slug, sesion, extra = []) {
  await cli(root, 'new', slug, '--pantallas', 'si');
  await main(['--root', root, 'begin', slug], { out: () => {}, err: () => {} }, { CLAUDE_CODE_SESSION_ID: sesion });
  if (extra.length) await cli(root, 'set', slug, ...extra);
}

test('el cierre no toca tareas en curso: pueden estar esperando al usuario', async () => {
  const root = proyecto();
  await tareaActiva(root, 'esperando-diseno', 's-1');
  assert.equal(cierre({ cwd: root, session_id: 's-1' }), null);
});

test('el cierre bloquea una tarea cerrada sin e2e y luego la rebaja a parcial', async () => {
  const root = proyecto();
  await tareaActiva(root, 'pantalla-sin-e2e', 's-1');
  fs.writeFileSync(path.join(root, '.devteam/tasks/pantalla-sin-e2e/log.md'), 'Entorno de pruebas usado: ninguno\n');
  await cli(root, 'set', 'pantalla-sin-e2e', 'estado=cerrada', 'verificacion.pruebas=ok');

  const primero = cierre({ cwd: root, session_id: 's-1', stop_hook_active: false });
  assert.equal(primero.decision, 'block');
  assert.match(primero.reason, /e2e/);

  assert.equal(cierre({ cwd: root, session_id: 'otra-sesion', stop_hook_active: false }), null, 'otra sesion no se ve afectada');

  const segundo = cierre({ cwd: root, session_id: 's-1', stop_hook_active: true });
  assert.match(segundo.systemMessage, /parcial/);
  const { data } = parsearCabecera(leer(root, '.devteam/tasks/pantalla-sin-e2e/spec.md'));
  assert.equal(data.estado, 'parcial');
  assert.match(data.falta, /cierre sin cumplir/);
  assert.match(leer(root, '.devteam/tasks/pantalla-sin-e2e/log.md'), /no paso la comprobacion/);
  assert.match(leer(root, '.devteam/tasks/index.md'), /\| parcial \|/);
  assert.equal(fs.existsSync(path.join(root, '.devteam/tasks/pantalla-sin-e2e/.activa')), false);
  assert.equal(cierre({ cwd: root, session_id: 's-1' }), null, 'ya no vuelve a bloquear');
});

test('el cierre suelta la marca cuando la tarea cumple', async () => {
  const root = proyecto();
  await tareaActiva(root, 'bien-cerrada', 's-1');
  fs.writeFileSync(path.join(root, '.devteam/tasks/bien-cerrada/log.md'), 'Entorno de pruebas usado: ninguno\n');
  await cli(root, 'set', 'bien-cerrada', 'estado=cerrada', 'verificacion.pruebas=ok', 'verificacion.e2e=ok');
  assert.equal(cierre({ cwd: root, session_id: 's-1' }), null);
  assert.equal(fs.existsSync(path.join(root, '.devteam/tasks/bien-cerrada/.activa')), false);
});

test('el hook de cierre por linea de comandos responde JSON valido', async () => {
  const root = proyecto();
  await tareaActiva(root, 'via-cli', 's-9');
  await cli(root, 'set', 'via-cli', 'estado=parcial');
  const r = spawnSync(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'devteam.mjs'), 'hook', 'stop'],
    { input: JSON.stringify({ cwd: root, session_id: 's-9', stop_hook_active: false }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).decision, 'block');
});

// ---------------------------------------------------------------- ficha en dos niveles

import { planearFicha } from '../devteam.mjs';

test('migrate mueve las recetas largas a ref/ y deja resumen y puntero', async () => {
  const receta = Array.from({ length: 35 }, (_, i) => `- paso ${i}: docker run demo-pg-${i}`).join('\n');
  const root = proyecto({
    '.devteam/context.md': `---\nmodo_consumo: equilibrado\ndatos_prueba: copia-produccion\nprefijo_contenedores: demo-\n---\n# Ficha\n\n## Stack\nDjango\n\n## Entorno de pruebas\nCopia local del dump de backups/ en demo-replica-pg.\n${receta}\n\n## Topologia de produccion\n${receta}\n\n## Lecciones del proyecto\n- una\n`,
  });
  await cli(root, 'new', 'x-y');
  assert.deepEqual(planearFicha(root).map((m) => m.destino), ['entorno-pruebas.md', 'despliegue.md']);
  assert.equal((await cli(root, 'migrate', '--apply')).codigo, 0);
  const ficha = leer(root, '.devteam/context.md');
  assert.match(ficha, /^---\nmodo_consumo: equilibrado/);
  assert.match(ficha, /## Entorno de pruebas\nCopia local del dump/);
  assert.match(ficha, /Receta completa: `\.devteam\/ref\/entorno-pruebas\.md`/);
  assert.doesNotMatch(ficha, /paso 34/);
  assert.match(ficha, /## Lecciones del proyecto\n- una/);
  assert.match(leer(root, '.devteam/ref/entorno-pruebas.md'), /paso 34/);
  assert.match(leer(root, '.devteam/ref/despliegue.md'), /## Topologia de produccion/);
  assert.equal(planearFicha(root).length, 0, 'no vuelve a moverla');
  const t = textoInicio(root, '/r/devteam.mjs');
  assert.match(t, /ref\/entorno-pruebas\.md/);
  assert.match(t, /copia LOCAL de los dumps/);
  assert.match(t, /demo-task-<slug>/);
});

// ---------------------------------------------------------------- impeccable (diseno)

import { buscarImpeccable } from '../devteam.mjs';

function skillImpeccable(dir) {
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: impeccable\n---\n');
  fs.writeFileSync(path.join(dir, 'scripts', 'impeccable'), '#!/bin/sh\n');
}

test('diseno: sin impeccable no anade nada al inicio y lo dice en la herramienta', async () => {
  const root = proyecto({ '.devteam/context.md': '# Ficha\n' });
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-cfg-'));
  assert.equal(buscarImpeccable(root, { configDir: cfg }).disponible, false);
  assert.doesNotMatch(textoInicio(root, '/r/devteam.mjs', new Date(), { configDir: cfg }), /impeccable/);
  let out = '';
  const codigo = await main(['--root', root, 'diseno'], { out: (s) => { out += s; }, err: () => {} }, { CLAUDE_CONFIG_DIR: cfg });
  assert.equal(codigo, 0);
  assert.match(out, /^impeccable +no. Instalar/m);
  assert.match(out, /^shadcn\/ui +no\./m);
});

test('diseno: encuentra el plugin activo por el registro, con PRODUCT.md y DESIGN.md', () => {
  const root = proyecto({ '.devteam/context.md': '# Ficha\n', 'DESIGN.md': '# Diseno\n' });
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-cfg-'));
  const vieja = path.join(cfg, 'plugins', 'cache', 'impeccable', 'impeccable', '4.9.0');
  const nueva = path.join(cfg, 'plugins', 'cache', 'impeccable', 'impeccable', '4.12.0');
  skillImpeccable(path.join(vieja, 'skills', 'impeccable'));
  skillImpeccable(path.join(nueva, 'skills', 'impeccable'));
  fs.writeFileSync(path.join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'impeccable@impeccable': [{ scope: 'user', installPath: nueva, version: '4.12.0' }] } }));
  const i = buscarImpeccable(root, { configDir: cfg });
  assert.equal(i.disponible, true);
  assert.equal(i.origen, 'plugin');
  assert.equal(i.version, '4.12.0');
  assert.equal(i.design, true);
  assert.equal(i.product, false);
  assert.match(i.comando, /^sh ".*4\.12\.0\/skills\/impeccable\/scripts\/impeccable"$/);
  const t = textoInicio(root, '/r/devteam.mjs', new Date(), { configDir: cfg });
  assert.match(t, /Diseno: impeccable disponible \(plugin 4\.12\.0\)/);
  assert.match(t, /DESIGN\.md: si/);
});

test('diseno: sin registro elige la version mas alta de la cache; el skill del proyecto manda', () => {
  const root = proyecto({ '.devteam/context.md': '# Ficha\n' });
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-cfg-'));
  for (const v of ['4.9.0', '4.12.0']) skillImpeccable(path.join(cfg, 'plugins', 'cache', 'mk', 'impeccable', v, 'skills', 'impeccable'));
  assert.equal(buscarImpeccable(root, { configDir: cfg }).version, '4.12.0');
  skillImpeccable(path.join(root, '.claude', 'skills', 'impeccable'));
  assert.equal(buscarImpeccable(root, { configDir: cfg }).origen, 'proyecto');
});

// ---------------------------------------------------------------- falsos positivos que paraban sprints

import { avisosPlugins, quitarHeredocs } from '../devteam.mjs';

test('la guardia ignora redirecciones como si fueran nombres de contenedor', () => {
  assert.deepEqual(partirComando('docker rm -f demo-x >/dev/null 2>&1; echo ok'), [['docker', 'rm', '-f', 'demo-x'], ['echo', 'ok']]);
  assert.deepEqual(partirComando('docker rm demo-x &> log.txt'), [['docker', 'rm', 'demo-x']]);
  assert.equal(decide('docker rm -f demo-task-acceso-be >/dev/null 2>&1'), 'allow');
  assert.equal(decide('docker volume rm demo-v 2> /tmp/err'), 'allow');
  assert.equal(decide('docker rm -f otro-proyecto >/dev/null'), 'ask');
});

test('la guardia no evalua el cuerpo de un heredoc, que se escribe y no se ejecuta', () => {
  const cmd = "cat > correr.sh <<'EOF'\ndocker rm -f $VOL >/dev/null\ndocker volume rm cualquiera\nEOF\nchmod +x correr.sh";
  assert.equal(quitarHeredocs(cmd), "cat > correr.sh <<'EOF'\nchmod +x correr.sh");
  assert.equal(decide(cmd), 'allow');
  // Sin linea de cierre no se quita nada: no se pierde un comando real.
  assert.equal(decide('cat <<EOF\ndocker rm otro'), 'ask');
});

test('la guardia resuelve variables del mismo comando y no juzga las que no puede ver', () => {
  assert.equal(decide('VOL=demo-v; docker volume rm $VOL'), 'allow');
  assert.equal(decide('export VOL=otro-v && docker volume rm "$VOL"'), 'ask');
  assert.equal(decide('P=demo-; docker rm ${P}task-x'), 'allow');
  assert.equal(decide('for c in demo-a demo-b; do docker rm -f $c; done'), 'allow');
  assert.equal(decide('for c in demo-a otro-b; do docker rm -f $c; done'), 'ask');
  assert.equal(decide('docker rm -f $be'), 'allow');
  assert.equal(decide('docker volume rm $(docker volume ls -q)'), 'ask', 'la sustitucion de comandos sigue preguntando');
});

test('en un sprint de la sesion, lo que preguntaria se deniega con motivo en vez de parar', () => {
  const root = proyecto({ '.devteam/context.md': '---\nprefijo_contenedores: demo-\n---\n# Ficha\n' });
  fs.mkdirSync(path.join(root, '.devteam/runs/2026-12-01'), { recursive: true });
  fs.writeFileSync(path.join(root, '.devteam/runs/2026-12-01/run.md'), '---\nestado: en-curso\nsession_id: s-1\n---\n# Sprint\n');
  const enSprint = guardia({ cwd: root, session_id: 's-1', tool_input: { command: 'docker volume rm task_sprint2_media' } }).hookSpecificOutput;
  assert.equal(enSprint.permissionDecision, 'deny');
  assert.match(enSprint.permissionDecisionReason, /sprint en curso/);
  assert.equal(guardia({ cwd: root, session_id: 'otra', tool_input: { command: 'docker volume rm task_sprint2_media' } }).hookSpecificOutput.permissionDecision, 'ask');
});

test('el cierre no bloquea una tarea devuelta a pendiente y le quita la marca', async () => {
  const root = proyecto({ '.devteam/context.md': '# Ficha\n' });
  await tareaActiva(root, 'combos', 's-9', ['estado=pendiente']);
  assert.equal(cierre({ cwd: root, session_id: 's-9' }), null);
  assert.equal(fs.existsSync(path.join(root, '.devteam/tasks/combos/.activa')), false);
});

test('aviso al iniciar si context-mode es 1.x; nada con la 2.x', () => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-cfg-'));
  fs.mkdirSync(path.join(cfg, 'plugins'), { recursive: true });
  const reg = (v) => fs.writeFileSync(path.join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'context-mode@context-mode': [{ version: v, installPath: '/x' }] } }));
  reg('1.0.169');
  assert.match(avisosPlugins({ configDir: cfg })[0], /context-mode 1\.0\.169 reescribe las llamadas a Agent/);
  const root = proyecto({ '.devteam/context.md': '# Ficha\n' });
  assert.match(textoInicio(root, '/r/devteam.mjs', new Date(), { configDir: cfg }), /context-mode 1\.0\.169/);
  reg('2.2.4');
  assert.deepEqual(avisosPlugins({ configDir: cfg }), []);
});

// ---------------------------------------------------------------- herramientas de diseno

import { buscarHerramientasDiseno, textoDiseno } from '../devteam.mjs';

function pluginFalso(cfg, clave, version, rels) {
  const [nombre, mk] = clave.split('@');
  const dir = path.join(cfg, 'plugins', 'cache', mk, nombre, version);
  for (const r of rels) {
    const d = path.join(dir, ...r.split('/'));
    fs.mkdirSync(path.join(d, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${nombre}\n---\n`);
  }
  return { [clave]: [{ scope: 'user', installPath: dir, version }] };
}

test('diseno: detecta las herramientas y shadcn/ui del proyecto y arma una sola linea de inicio', () => {
  const root = proyecto({ '.devteam/context.md': '# Ficha\n', 'PRODUCT.md': '# P\n' });
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-cfg-'));
  const plugins = {
    ...pluginFalso(cfg, 'frontend-design@claude-plugins-official', '1.1.1', ['skills/frontend-design']),
    ...pluginFalso(cfg, 'ui-ux-pro-max@ui-ux-pro-max-skill', '2.15.0', ['.claude/skills/ui-ux-pro-max']),
    ...pluginFalso(cfg, 'frontend-design-audit@frontend-design-audit', '1.0.0', ['.claude/skills/frontend-design-audit']),
  };
  fs.writeFileSync(path.join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins }));
  fs.writeFileSync(path.join(root, 'components.json'), '{}');
  fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), '');
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { shadcn: { command: 'npx', args: ['shadcn@latest', 'mcp'] } } }));
  const d = buscarHerramientasDiseno(root, { configDir: cfg, python: 'python3' });
  assert.equal(d.impeccable.disponible, false);
  assert.equal(d.frontendDesign.version, '1.1.1');
  assert.match(d.uiuxProMax.comando, /^python3 ".*ui-ux-pro-max\/scripts\/search\.py"$/);
  assert.equal(d.designAudit.disponible, true);
  assert.deepEqual([d.shadcn.disponible, d.shadcn.runner, d.shadcn.mcp], [true, 'pnpm dlx shadcn@latest', true]);
  const t = textoDiseno(d);
  assert.match(t, /^Diseno: frontend-design \(plugin 1\.1\.1\)/);
  assert.match(t, /UI\/UX Pro Max \(plugin 2\.15\.0\): python3/);
  assert.match(t, /Frontend-Design-Audit/);
  assert.match(t, /shadcn\/ui en el proyecto \(components\.json\): pnpm dlx shadcn@latest search/);
  assert.match(t, /PRODUCT\.md: si, DESIGN\.md: no/);
  assert.match(textoInicio(root, '/r/devteam.mjs', new Date(), { configDir: cfg, python: 'python3' }), /Diseno: frontend-design/);
});

test('diseno: UI/UX Pro Max sin Python lo dice en vez de dar un comando que falla', () => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-cfg-'));
  const plugins = pluginFalso(cfg, 'ui-ux-pro-max@ui-ux-pro-max-skill', '2.15.0', ['.claude/skills/ui-ux-pro-max']);
  fs.writeFileSync(path.join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins }));
  const d = buscarHerramientasDiseno(null, { configDir: cfg, python: '' });
  assert.equal(d.uiuxProMax.comando, '');
  assert.match(textoDiseno(d), /instalado pero sin Python 3/);
});

test('diseno: shadcn/ui solo cuenta si el proyecto tiene components.json; npx por defecto', () => {
  const root = proyecto({ '.devteam/context.md': '# Ficha\n', 'package.json': '{"dependencies":{"react":"19"}}' });
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'devteam-cfg-'));
  assert.equal(buscarHerramientasDiseno(root, { configDir: cfg }).shadcn.disponible, false);
  fs.writeFileSync(path.join(root, 'components.json'), '{}');
  const d = buscarHerramientasDiseno(root, { configDir: cfg });
  assert.deepEqual([d.shadcn.runner, d.shadcn.mcp, d.alguna], ['npx shadcn@latest', false, true]);
});
