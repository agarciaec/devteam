#!/usr/bin/env node
// devteam: la parte del plugin que se ejecuta como codigo y no como instruccion.
// Lee y escribe el estado estructurado de .devteam/ (cabeceras de spec.md, indice
// generado) y atiende los hooks de Claude Code. Node >= 18, un archivo, sin dependencias.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ESTADOS = ['pendiente', 'en-curso', 'cerrada', 'parcial', 'bloqueada', 'abandonada'];
export const NIVELES = ['ligero', 'estandar', 'completo'];
export const GRAVEDADES = ['critica', 'alta', 'media', 'baja', '-'];
const SI_NO = ['si', 'no'];
const VALORES_VERIFICACION = {
  pruebas: ['ok', 'fallo', 'no-ejecutadas', 'no-aplica', 'desconocido'],
  e2e: ['ok', 'pendiente', 'no-aplica', 'desconocido'],
  dispositivo: ['ok', 'pendiente', 'no-aplica', 'desconocido'],
  arranque: ['ok', 'pendiente', 'no-aplica', 'desconocido'],
};

// Archivos que cambian como se construye o arranca la aplicacion: si un commit los toca, no basta
// con las pruebas; hay que levantarla como en el despliegue (verificacion.arranque).
const RE_PLATAFORMA = [
  /(^|\/)(Dockerfile[^/]*|[^/]+\.dockerfile|\.dockerignore|(docker-)?compose[^/]*\.ya?ml)$/i,
  /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|requirements[^/]*\.txt|pyproject\.toml|uv\.lock|poetry\.lock|Pipfile(\.lock)?|go\.(mod|sum)|Cargo\.(toml|lock)|composer\.(json|lock)|Gemfile(\.lock)?|pom\.xml|build\.gradle(\.kts)?|[^/]+\.csproj|Directory\.(Packages|Build)\.props)$/i,
  /(^|\/)(settings(\/[^/]+)?\.py|settings\.py|appsettings[^/]*\.json|\.env\.(example|sample|template)|Procfile|[^/]*entrypoint[^/]*|supervisord[^/]*\.conf|nginx[^/]*\.conf|[^/]+\.service|crontab[^/]*|celery\.py|wsgi\.py|asgi\.py|Program\.cs|Startup\.cs)$/i,
  /(^|\/)(settings|migrations|Migrations|alembic|deploy|db\/migrate)\//,
];

export function esArchivoPlataforma(f) {
  return RE_PLATAFORMA.some((re) => re.test(f));
}
const ORDEN_CLAVES = ['slug', 'titulo', 'estado', 'nivel', 'origen', 'gravedad', 'depende', 'creada',
  'cerrada', 'rama', 'commit', 'toca_pantallas', 'verificacion', 'entorno', 'falta'];
const ORDEN_FICHA = ['modo_consumo', 'datos_prueba', 'prefijo_contenedores', 'hosts_produccion', 'datos_sensibles'];
const MODOS = ['economico', 'equilibrado', 'maximo'];
const DATOS_PRUEBA = ['copia-produccion', 'sinteticos'];
const RANGO_GRAVEDAD = { critica: 0, alta: 1, media: 2, baja: 3, '-': 4, '': 5 };
export const DIAS_CADUCIDAD = 21;
const DIAS_REANUDAR = 7;
export const LIMITES = { trampas: 25, lecciones: 20, lineas: 150 };
export const MARCA_INDICE = '<!-- generado por devteam index: no editar a mano; el estado vive en la cabecera de cada spec.md -->';
const PERMITIDOS_RAIZ = new Set(['context.md', 'decisions.md', 'decisions-historico.md', 'tasks', 'audits',
  'runs', 'uitest', 'plans', 'spec', 'redesign', 'ref']);

// ---------------------------------------------------------------- utilidades

export function hoy(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function diasDesde(fecha, ahora = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return null;
  const [y, m, d] = fecha.split('-').map(Number);
  const desde = new Date(y, m - 1, d);
  const hasta = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  return Math.round((hasta - desde) / 86400000);
}

const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const normalizar = (s) => sinAcentos(s).toLowerCase().trim();
const leer = (p) => fs.readFileSync(p, 'utf8').replace(/^﻿/, '');
const quitarAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

// ---------------------------------------------------------------- cabecera YAML restringida
// Solo admite "clave: valor", listas "[a, b]" y un nivel de anidado. Es a proposito:
// un formato pequeno que un script puede validar sin dependencias.

function quitarComentario(s) {
  let comilla = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (comilla) { if (c === comilla) comilla = null; continue; }
    if (c === '"' || c === "'") { comilla = c; continue; }
    if (c === '#' && (i === 0 || s[i - 1] === ' ' || s[i - 1] === '\t')) return s.slice(0, i).trim();
  }
  return s.trim();
}

function sinComillas(s) {
  const t = s.trim();
  if (t.length >= 2 && ((t[0] === '"' && t.at(-1) === '"') || (t[0] === "'" && t.at(-1) === "'"))) return t.slice(1, -1);
  return t;
}

function partirLista(s) {
  const items = [];
  let actual = '';
  let comilla = null;
  for (const c of s) {
    if (comilla) { if (c === comilla) comilla = null; actual += c; continue; }
    if (c === '"' || c === "'") { comilla = c; actual += c; continue; }
    if (c === ',') { items.push(actual); actual = ''; continue; }
    actual += c;
  }
  items.push(actual);
  return items.map(sinComillas).map((x) => x.trim()).filter(Boolean);
}

function leerValor(s) {
  const t = s.trim();
  if (t.startsWith('[') && t.endsWith(']')) return partirLista(t.slice(1, -1));
  return sinComillas(t);
}

export function parsearCabecera(texto) {
  const t = String(texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!t.startsWith('---\n')) return { data: null, body: t, errores: [] };
  const lineas = t.split('\n');
  let fin = -1;
  for (let i = 1; i < lineas.length; i++) if (lineas[i].trim() === '---') { fin = i; break; }
  if (fin < 0) return { data: null, body: t, errores: ['cabecera sin cerrar: falta la linea ---'] };
  const data = {};
  const errores = [];
  let padre = null;
  for (let i = 1; i < fin; i++) {
    const raw = lineas[i];
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const m = raw.match(/^(\s*)([A-Za-z_][\w-]*)\s*:(?:[ \t]+(.*)|[ \t]*)$/);
    if (!m) { errores.push(`linea ${i + 1}: se esperaba "clave: valor"`); continue; }
    const [, sangria, clave, resto = ''] = m;
    const limpio = quitarComentario(resto);
    if (sangria.length === 0) {
      data[clave] = leerValor(limpio);
      padre = limpio === '' ? clave : null;
    } else if (padre) {
      if (typeof data[padre] !== 'object' || Array.isArray(data[padre])) data[padre] = {};
      data[padre][clave] = leerValor(limpio);
    } else {
      errores.push(`linea ${i + 1}: "${clave}" esta sangrada sin una clave padre`);
    }
  }
  const body = lineas.slice(fin + 1).join('\n').replace(/^\n+/, '');
  return { data, body, errores };
}

function citar(s, enLista = false) {
  if (s === '') return '';
  const necesita = /^[\s"'[#]|\s$|: | #/.test(s) || (enLista && /[,\]]/.test(s));
  if (!necesita) return s;
  if (!s.includes('"')) return `"${s}"`;
  if (!s.includes("'")) return `'${s}'`;
  return `"${s.replace(/"/g, '”')}"`;
}

function escribirValor(v) {
  if (Array.isArray(v)) return `[${v.map((x) => citar(String(x), true)).join(', ')}]`;
  return citar(v == null ? '' : String(v));
}

export function serializarCabecera(data, orden = ORDEN_CLAVES) {
  const claves = [...orden.filter((k) => k in data), ...Object.keys(data).filter((k) => !orden.includes(k))];
  const out = ['---'];
  for (const k of claves) {
    const v = data[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out.push(`${k}:`);
      const sub = [...Object.keys(VALORES_VERIFICACION).filter((s) => s in v), ...Object.keys(v).filter((s) => !(s in VALORES_VERIFICACION))];
      for (const s of sub) out.push(`  ${s}: ${escribirValor(v[s])}`.trimEnd());
    } else {
      out.push(`${k}: ${escribirValor(v)}`.trimEnd());
    }
  }
  out.push('---');
  return out.join('\n') + '\n';
}

export function validarSpec(data, carpeta) {
  const e = [];
  const enLista = (clave, lista) => {
    const v = data[clave];
    if (v !== undefined && v !== '' && !lista.includes(v)) e.push(`${clave} "${v}" no valido (${lista.join(', ')})`);
  };
  if (!data.slug) e.push('falta slug');
  else if (carpeta && data.slug !== carpeta) e.push(`slug "${data.slug}" no coincide con la carpeta "${carpeta}"`);
  if (!ESTADOS.includes(data.estado)) e.push(`estado "${data.estado ?? ''}" no valido (${ESTADOS.join(', ')})`);
  enLista('nivel', NIVELES);
  enLista('gravedad', GRAVEDADES);
  enLista('toca_pantallas', SI_NO);
  for (const f of ['creada', 'cerrada']) {
    if (data[f] && !/^\d{4}-\d{2}-\d{2}$/.test(data[f])) e.push(`${f} "${data[f]}" no tiene formato AAAA-MM-DD`);
  }
  if (data.depende !== undefined && data.depende !== '' && !Array.isArray(data.depende)) e.push('depende debe ser una lista: [a, b]');
  const v = data.verificacion;
  if (v !== undefined && v !== '') {
    if (typeof v !== 'object' || Array.isArray(v)) e.push('verificacion debe tener subclaves: pruebas, e2e, dispositivo, arranque');
    else for (const [k, val] of Object.entries(v)) {
      const lista = VALORES_VERIFICACION[k];
      if (lista && val !== '' && !lista.includes(val)) e.push(`verificacion.${k} "${val}" no valido (${lista.join(', ')})`);
    }
  }
  return e;
}

// ---------------------------------------------------------------- proyecto

export function buscarRaiz(desde = process.cwd()) {
  let d = path.resolve(desde);
  for (;;) {
    const c = path.join(d, '.devteam');
    if (fs.existsSync(c) && fs.statSync(c).isDirectory()) return d;
    const p = path.dirname(d);
    if (p === d) return null;
    d = p;
  }
}

const dirTareas = (root) => path.join(root, '.devteam', 'tasks');
const rutaIndice = (root) => path.join(dirTareas(root), 'index.md');

export function cargarTareas(root) {
  const dir = dirTareas(root);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const spec = path.join(dir, d.name, 'spec.md');
      if (!fs.existsSync(spec)) return null;
      const { data, body, errores } = parsearCabecera(leer(spec));
      return {
        slug: d.name, dir: path.join(dir, d.name), spec, data, body, antiguo: !data,
        errores: data ? [...errores, ...validarSpec(data, d.name)] : errores,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

function indiceGenerado(root) {
  const p = rutaIndice(root);
  if (!fs.existsSync(p)) return null;
  return leer(p).startsWith(MARCA_INDICE);
}

export function leerFicha(root) {
  const p = path.join(root, '.devteam', 'context.md');
  if (!fs.existsSync(p)) return { existe: false, data: {}, texto: '' };
  const texto = leer(p);
  const { data, body, errores } = parsearCabecera(texto);
  const ficha = { existe: true, tieneCabecera: !!data, data: data || {}, texto: body, errores };
  if (!ficha.data.modo_consumo) {
    const modo = seccion(body, /^modo de consumo/).find((l) => l.trim());
    const m = modo && normalizar(modo).match(/economico|equilibrado|maximo/);
    if (m) ficha.data.modo_consumo = m[0];
  }
  return ficha;
}

export function seccion(texto, re) {
  const lineas = String(texto).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let dentro = false;
  for (const l of lineas) {
    if (/^## /.test(l)) { dentro = re.test(normalizar(l.slice(3))); continue; }
    if (dentro) out.push(l);
  }
  return out;
}

const contarEntradas = (lineas) => lineas.filter((l) => /^(-|\*|\d+\.)\s/.test(l)).length;

// ---------------------------------------------------------------- indice

const celda = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim() || '—';

export function generarIndice(tareas) {
  const filas = tareas.map((t) => {
    const d = t.data || {};
    return { slug: t.slug, d, antiguo: t.antiguo, fecha: d.cerrada || d.creada || '' };
  }).sort((a, b) => b.fecha.localeCompare(a.fecha) || a.slug.localeCompare(b.slug));
  const out = [MARCA_INDICE, '# Indice de tareas', '',
    '| Fecha | Tarea | Gravedad | Nivel | Depende de | Estado | Falta |',
    '|---|---|---|---|---|---|---|'];
  for (const f of filas) {
    const d = f.d;
    const tarea = `[${f.slug}](${f.slug}/spec.md)` + (d.titulo ? ` — ${celda(d.titulo)}` : '');
    const dep = Array.isArray(d.depende) ? d.depende.join(', ') : d.depende;
    out.push(`| ${celda(f.fecha)} | ${tarea} | ${celda(d.gravedad)} | ${celda(d.nivel)} | ${celda(dep)} | ${f.antiguo ? 'sin-cabecera' : celda(d.estado)} | ${celda(d.falta)} |`);
  }
  return out.join('\n') + '\n';
}

function regenerarIndice(root, { forzar = false } = {}) {
  const generado = indiceGenerado(root);
  if (generado === false && !forzar) {
    return { ok: false, motivo: 'el indice tiene el formato anterior: migralo primero (devteam migrate, despues --apply)' };
  }
  const tareas = cargarTareas(root);
  fs.mkdirSync(dirTareas(root), { recursive: true });
  fs.writeFileSync(rutaIndice(root), generarIndice(tareas));
  return { ok: true, total: tareas.length, sinCabecera: tareas.filter((t) => t.antiguo).map((t) => t.slug) };
}

const partirFila = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());

function filaDelIndice(root, slug) {
  if (!fs.existsSync(rutaIndice(root))) return null;
  const linea = leer(rutaIndice(root)).split('\n').find((l) => l.includes(`[${slug}](${slug}/spec.md)`));
  return linea ? partirFila(linea) : null;
}

// ---------------------------------------------------------------- tareas: crear y modificar

function escribirSpec(t, data, body) {
  fs.writeFileSync(t, serializarCabecera(data) + '\n' + body.replace(/^\n+/, ''));
}

export function nuevaTarea(root, slug, op = {}) {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) throw new Error(`slug "${slug}" no valido: minusculas, numeros y guiones`);
  const dir = path.join(dirTareas(root), slug);
  const spec = path.join(dir, 'spec.md');
  let body = `# ${op.titulo || slug}\n\n## Que se pide\n\n## Que queda fuera\n\n## Criterios de aceptacion\n\n- [ ] \n`;
  if (fs.existsSync(spec)) {
    const prev = parsearCabecera(leer(spec));
    if (prev.data) throw new Error(`la tarea ${slug} ya existe con cabecera; usa devteam set`);
    body = prev.body;
  }
  const pantallas = op.pantallas === 'si' ? 'si' : 'no';
  const data = {
    slug, titulo: op.titulo || '', estado: 'pendiente', nivel: op.nivel || '', origen: op.origen || 'usuario',
    gravedad: op.gravedad || '-', depende: op.depende ? String(op.depende).split(',').map((s) => s.trim()).filter(Boolean) : [],
    creada: hoy(), cerrada: '', rama: '', commit: '', toca_pantallas: pantallas,
    verificacion: { pruebas: 'no-ejecutadas', e2e: pantallas === 'si' ? 'pendiente' : 'no-aplica', dispositivo: op.dispositivo === 'si' ? 'pendiente' : 'no-aplica', arranque: op.plataforma === 'si' ? 'pendiente' : 'no-aplica' },
    entorno: '', falta: '',
  };
  const errores = validarSpec(data, slug);
  if (errores.length) throw new Error(errores.join('; '));
  fs.mkdirSync(dir, { recursive: true });
  escribirSpec(spec, data, body);
  return { spec, data };
}

export function cambiarTarea(root, slug, asignaciones) {
  const spec = path.join(dirTareas(root), slug, 'spec.md');
  if (!fs.existsSync(spec)) throw new Error(`no existe la tarea ${slug}`);
  const { data, body } = parsearCabecera(leer(spec));
  if (!data) throw new Error(`la tarea ${slug} no tiene cabecera: migra el proyecto o usa devteam new ${slug}`);
  for (const a of asignaciones) {
    const i = a.indexOf('=');
    if (i < 1) throw new Error(`"${a}" no es clave=valor`);
    const clave = a.slice(0, i).trim();
    let valor = a.slice(i + 1).trim();
    if (clave === 'depende') valor = valor === '' || valor === '[]' ? [] : valor.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean);
    if (clave.includes('.')) {
      const [p, s] = clave.split('.');
      if (typeof data[p] !== 'object' || Array.isArray(data[p])) data[p] = {};
      data[p][s] = valor;
    } else {
      data[clave] = valor;
    }
    if (clave === 'estado' && valor === 'cerrada' && !data.cerrada) data.cerrada = hoy();
    if (clave === 'estado' && ['pendiente', 'en-curso'].includes(valor)) data.cerrada = '';
  }
  const errores = validarSpec(data, slug);
  if (errores.length) throw new Error(errores.join('; '));
  escribirSpec(spec, data, body);
  return data;
}

// ---------------------------------------------------------------- comprobacion de cierre

function enGit(root) {
  const r = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() === 'true';
}

function commitExiste(root, c) {
  return spawnSync('git', ['cat-file', '-e', `${c}^{commit}`], { cwd: root }).status === 0;
}

// Archivos de codigo que cambia un commit: todo lo que no es .devteam/ ni documentacion.
function archivosDelCommit(root, c) {
  const r = spawnSync('git', ['show', '--name-only', '--format=', c], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return [];
  return r.stdout.split('\n').map((l) => l.trim()).filter((l) => l && !/^\.devteam\//.test(l));
}

function codigoDelCommit(root, c) {
  return archivosDelCommit(root, c).filter((l) => !/\.(md|txt|rst)$/i.test(l));
}

function plataformaDelCommit(root, c) {
  return archivosDelCommit(root, c).filter((l) => !/\.(md|rst)$/i.test(l) && esArchivoPlataforma(l));
}

function hayRegistros(dir) {
  const logs = path.join(dir, 'logs');
  return fs.existsSync(logs) && fs.readdirSync(logs).some((f) => f.endsWith('.log'));
}

export function comprobarTarea(root, slug) {
  const errores = [];
  const avisos = [];
  const t = cargarTareas(root).find((x) => x.slug === slug);
  if (!t) return { ok: false, errores: [`no existe .devteam/tasks/${slug}/spec.md`], avisos };
  if (t.antiguo) return { ok: false, errores: ['el spec no tiene cabecera: crea la tarea con devteam new o migra el proyecto'], avisos };
  if (t.errores.length) return { ok: false, errores: t.errores.map((e) => `cabecera: ${e}`), avisos };
  const d = t.data;
  const v = typeof d.verificacion === 'object' && d.verificacion ? d.verificacion : {};
  const fijar = (campo) => `devteam set ${slug} ${campo}`;

  if (d.estado === 'en-curso') errores.push(`el estado sigue en "en-curso": fija el estado final (${fijar('estado=cerrada|parcial|bloqueada')})`);
  if (d.estado === 'pendiente') errores.push(`el estado es "pendiente": si se trabajo en ella, fija el estado real (${fijar('estado=...')})`);

  if (d.estado === 'cerrada') {
    const git = enGit(root);
    const commitValido = git && d.commit && commitExiste(root, d.commit);
    if (git) {
      if (!d.commit) errores.push(`cerrada sin commit: haz el commit y registralo (${fijar('commit=<hash>')})`);
      else if (!commitValido) errores.push(`el commit "${d.commit}" no existe en este repositorio`);
    }
    if (v.pruebas === 'no-aplica') {
      // Solo para tareas sin nada que probar: inventarios, analisis, documentacion.
      if (d.toca_pantallas === 'si') errores.push('verificacion.pruebas="no-aplica" en una tarea que toca pantallas: ahi siempre hay algo que probar');
      const codigo = commitValido ? codigoDelCommit(root, d.commit) : [];
      if (codigo.length) errores.push(`verificacion.pruebas="no-aplica" pero el commit cambia codigo (${codigo.slice(0, 3).join(', ')}${codigo.length > 3 ? '...' : ''}): ejecuta las pruebas`);
    } else if (v.pruebas !== 'ok') {
      errores.push(`cerrada con verificacion.pruebas="${v.pruebas ?? ''}": ejecuta las pruebas (devteam run) y registra ${fijar('verificacion.pruebas=ok')}, o deja la tarea parcial (si la tarea no cambia codigo, ${fijar('verificacion.pruebas=no-aplica')})`);
    }
    if ((v.pruebas === 'ok' || v.e2e === 'ok') && !hayRegistros(t.dir)) {
      avisos.push(`verificacion dice "ok" pero tasks/${slug}/logs/ no tiene registros: ejecuta las pruebas con devteam run para que quede la evidencia`);
    }
    if (d.toca_pantallas === 'si' && v.e2e !== 'ok') errores.push(`toca pantallas y verificacion.e2e="${v.e2e ?? ''}": ejecuta el script de extremo a extremo y registra ${fijar('verificacion.e2e=ok')}, o marca la tarea parcial con falta`);
    if (v.dispositivo === 'pendiente') errores.push(`verificacion.dispositivo esta pendiente: pruebala en un dispositivo o emulador, o deja la tarea parcial con falta`);
    const plataforma = commitValido ? plataformaDelCommit(root, d.commit) : [];
    if (v.arranque !== 'ok' && (v.arranque === 'pendiente' || plataforma.length)) {
      const log = path.join(t.dir, 'log.md');
      const motivo = plataforma.length ? `el commit cambia como se construye o arranca la aplicacion (${plataforma.slice(0, 3).join(', ')}${plataforma.length > 3 ? '...' : ''})` : 'verificacion.arranque esta pendiente';
      const exento = plataforma.length && v.arranque !== 'pendiente' && fs.existsSync(log) && /arranque no necesario:\s*\S/i.test(leer(log));
      if (exento) avisos.push(`${motivo}, pero log.md justifica que no hace falta arrancarla: revisa que el motivo se sostiene`);
      else errores.push(`${motivo}: levantala como en el despliegue (construir, migrar, arrancar con sus procesos y comprobar salud y logs) y registra ${fijar('verificacion.arranque=ok')}; si el cambio no afecta al arranque (p. ej. solo una dependencia de desarrollo), escribe en log.md "Arranque no necesario: <motivo>"; si no se pudo, deja la tarea parcial con falta`);
    }
  }
  if (['parcial', 'bloqueada', 'abandonada'].includes(d.estado) && !d.falta) {
    errores.push(`estado "${d.estado}" sin falta: escribe que falta o por que (${fijar('falta="..."')})`);
  }
  if (['cerrada', 'parcial'].includes(d.estado)) {
    const log = path.join(t.dir, 'log.md');
    if (!fs.existsSync(log)) errores.push('falta log.md: que se hizo, que se decidio y que quedo pendiente');
    else if (!d.entorno && !/entorno de pruebas usado/i.test(leer(log))) {
      errores.push(`no consta el entorno de pruebas usado: ${fijar('entorno="..."')} o una linea "Entorno de pruebas usado" en log.md ("ninguno" vale si no hizo falta nada)`);
    }
  }
  const fila = filaDelIndice(root, slug);
  if (indiceGenerado(root)) {
    if (!fila) errores.push('la tarea no esta en el indice: ejecuta devteam index');
    else if (fila[5] !== d.estado) errores.push(`el indice dice "${fila[5]}" y el spec "${d.estado}": ejecuta devteam index`);
  } else {
    avisos.push('el indice no lo genera devteam (formato anterior): no se comprueba la fila');
  }
  return { ok: errores.length === 0, errores, avisos };
}

// Una tarea que se cierra sin cumplir el minimo y sin haberse trabajado en esta sesion (venia
// parcial, bloqueada o pendiente) es un cierre deliberado, p. ej. "partir de cero" tras migrar:
// se permite, pero queda escrito en su log.md. Desde en-curso no se anota: ese es el flujo normal
// de /feature, donde el commit o la verificacion pueden registrarse en el siguiente set, y el hook
// de cierre ya vigila el resultado.
export function anotarCierreSinMinimo(root, slug, anterior, errores) {
  if (!anterior || anterior === 'en-curso') return false;
  const log = path.join(dirTareas(root), slug, 'log.md');
  if (!fs.existsSync(log)) return false;
  // Ojo: el motivo no puede contener "entorno de pruebas usado", que es justo la linea que busca check.
  const motivos = errores.filter((e) => !/indice/.test(e))
    .map((e) => (/entorno de pruebas usado/i.test(e) ? 'sin entorno registrado' : e.split(':')[0])).join('; ');
  fs.appendFileSync(log, `\n- ${hoy()}: pasa de "${anterior}" a "cerrada" sin cumplir el minimo (${motivos}).\n`);
  return true;
}

// La marca .activa es de la sesion, no del proyecto: no debe acabar en un commit.
export function ignorarMarcas(root) {
  const gi = path.join(root, '.devteam', '.gitignore');
  const actual = fs.existsSync(gi) ? leer(gi) : '';
  if (/^\.activa\s*$/m.test(actual)) return false;
  fs.writeFileSync(gi, `${actual}${actual && !actual.endsWith('\n') ? '\n' : ''}# marcas de tarea en curso de cada sesion (devteam begin)\n.activa\n`);
  return true;
}

// ---------------------------------------------------------------- estado del proyecto

export function estadoProyecto(root, ahora = new Date()) {
  const tareas = cargarTareas(root);
  const generado = indiceGenerado(root);
  const antiguos = tareas.filter((t) => t.antiguo);
  const conCabecera = tareas.filter((t) => !t.antiguo);
  const cuenta = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
  for (const t of conCabecera) if (t.data.estado in cuenta) cuenta[t.data.estado]++;
  const pendientes = conCabecera.filter((t) => t.data.estado === 'pendiente').map((t) => {
    const dias = diasDesde(t.data.creada, ahora);
    return { slug: t.slug, gravedad: t.data.gravedad || '', nivel: t.data.nivel || '', dias, revalidar: dias !== null && dias > DIAS_CADUCIDAD, depende: t.data.depende || [] };
  }).sort((a, b) => (RANGO_GRAVEDAD[a.gravedad] ?? 5) - (RANGO_GRAVEDAD[b.gravedad] ?? 5) || (b.dias ?? 0) - (a.dias ?? 0));
  const enCurso = conCabecera.filter((t) => t.data.estado === 'en-curso').map((t) => {
    const marca = path.join(t.dir, '.activa');
    let activa = null;
    try { if (fs.existsSync(marca)) activa = JSON.parse(leer(marca)); } catch { activa = { corrupta: true }; }
    return { slug: t.slug, activa };
  });
  const abiertas = conCabecera.filter((t) => ['parcial', 'bloqueada'].includes(t.data.estado)).map((t) => ({ slug: t.slug, estado: t.data.estado, falta: t.data.falta || '' }));
  const runsDir = path.join(root, '.devteam', 'runs');
  const sprints = !fs.existsSync(runsDir) ? [] : fs.readdirSync(runsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
    const r = path.join(runsDir, d.name);
    const run = path.join(r, 'run.md');
    const cab = fs.existsSync(run) ? parsearCabecera(leer(run)).data : null;
    const terminado = fs.existsSync(path.join(r, 'report.md')) || (cab && cab.estado === 'terminado');
    const dias = diasDesde(fechaDe(fs.existsSync(run) ? run : r), ahora);
    return { run: d.name, terminado, dias, reanudable: dias !== null && dias <= DIAS_REANUDAR, estado: cab?.estado || '', session_id: cab?.session_id || '' };
  }).filter((s) => !s.terminado);
  return {
    formatoAnterior: antiguos.length > 0 || generado === false,
    indiceAnterior: generado === false, sinCabecera: antiguos.map((t) => t.slug),
    total: tareas.length, cuenta, pendientes, enCurso, abiertas, sprints,
  };
}

// ---------------------------------------------------------------- lint

export function revisarProyecto(root) {
  const errores = [];
  const avisos = [];
  const ficha = leerFicha(root);
  if (!ficha.existe) errores.push('no existe .devteam/context.md: ejecuta /devteam:onboard');
  else {
    if (!ficha.tieneCabecera) avisos.push('la ficha no tiene cabecera (modo_consumo, datos_prueba, prefijo_contenedores, hosts_produccion)');
    for (const e of ficha.errores) errores.push(`ficha: ${e}`);
    const d = ficha.data;
    if (d.modo_consumo && !MODOS.includes(d.modo_consumo)) errores.push(`ficha: modo_consumo "${d.modo_consumo}" no valido (${MODOS.join(', ')})`);
    if (d.datos_prueba && !DATOS_PRUEBA.includes(d.datos_prueba)) errores.push(`ficha: datos_prueba "${d.datos_prueba}" no valido (${DATOS_PRUEBA.join(', ')})`);
    if (d.hosts_produccion !== undefined && d.hosts_produccion !== '' && !Array.isArray(d.hosts_produccion)) errores.push('ficha: hosts_produccion debe ser una lista: [host1, host2]');
    const lineas = ficha.texto.split('\n').length;
    if (lineas > LIMITES.lineas) avisos.push(`la ficha tiene ${lineas} lineas (objetivo ${LIMITES.lineas}): poda o mueve las recetas largas a .devteam/ref/`);
    const trampas = contarEntradas(seccion(ficha.texto, /^trampas/));
    if (trampas > LIMITES.trampas) avisos.push(`Trampas conocidas tiene ${trampas} entradas (limite ${LIMITES.trampas}): consolida y poda`);
    const lecciones = contarEntradas(seccion(ficha.texto, /^lecciones/));
    if (lecciones > LIMITES.lecciones) avisos.push(`Lecciones tiene ${lecciones} entradas (limite ${LIMITES.lecciones}): consolida y poda`);
  }
  const raiz = path.join(root, '.devteam');
  if (fs.existsSync(raiz)) {
    for (const n of fs.readdirSync(raiz)) if (!PERMITIDOS_RAIZ.has(n) && !n.startsWith('.')) avisos.push(`archivo suelto en .devteam/: ${n} (los registros van en tasks/<slug>/logs/)`);
  }
  const est = estadoProyecto(root);
  if (est.formatoAnterior) avisos.push(`formato anterior: ${est.sinCabecera.length} spec.md sin cabecera${est.indiceAnterior ? ' e indice en texto libre' : ''}: migralo (devteam migrate)`);
  for (const t of cargarTareas(root)) {
    if (!t.antiguo && t.errores.length) errores.push(`${t.slug}: ${t.errores.join('; ')}`);
    if (!t.antiguo && ['parcial', 'bloqueada'].includes(t.data.estado) && !t.data.falta) avisos.push(`${t.slug}: ${t.data.estado} sin falta`);
  }
  return { ok: errores.length === 0, errores, avisos };
}

// ---------------------------------------------------------------- migracion del formato anterior

const MAPA_COLUMNAS = [
  [/^fecha/, 'fecha'], [/^(tarea|slug|nombre)/, 'tarea'], [/^(gravedad|prioridad|severidad)/, 'gravedad'],
  [/^(esfuerzo|nivel)/, 'nivel'], [/^depende/, 'depende'], [/^estado/, 'estado'],
  [/^(resumen|que hizo|descripcion)/, 'resumen'], [/^origen/, 'origen'],
];
const esSeparador = (l) => /^\|\s*:?-{2,}/.test(l.trim());

export function leerIndiceAnterior(texto) {
  const lineas = String(texto).replace(/\r\n?/g, '\n').split('\n');
  const filas = [];
  let cols = null;
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (!l.trim().startsWith('|')) { cols = null; continue; }
    if (esSeparador(l)) continue;
    const celdas = partirFila(l);
    if (esSeparador(lineas[i + 1] || '')) {
      cols = celdas.map((c) => (MAPA_COLUMNAS.find(([re]) => re.test(normalizar(c))) || [])[1] || null);
      continue;
    }
    // Tabla sin cabecera: si la fila empieza por una fecha, se asume fecha | tarea | ... | estado.
    const columnas = cols || (celdas.length >= 3 && /^\d{4}-\d{2}-\d{2}/.test(celdas[0])
      ? celdas.map((_, j) => (j === 0 ? 'fecha' : j === 1 ? 'tarea' : j === celdas.length - 1 ? 'estado' : 'resumen'))
      : null);
    if (!columnas) continue;
    const fila = { texto: l.trim() };
    celdas.forEach((c, j) => { if (columnas[j] && !(columnas[j] in fila)) fila[columnas[j]] = c; });
    filas.push(fila);
  }
  return filas;
}

export function slugDeCelda(c) {
  if (!c) return null;
  const enlace = c.match(/\[([^\]]+)\]\(([^)]+)\)/);
  if (enlace) {
    const m = enlace[2].match(/([^/\\]+)[/\\]spec\.md$/);
    return (m ? m[1] : enlace[1]).replace(/`/g, '').trim();
  }
  const m = c.replace(/[`*]/g, '').trim().match(/^([A-Za-z0-9][\w.-]*)/);
  return m ? m[1] : null;
}

function detalleDe(texto) {
  return String(texto || '').trim().replace(/^[*_\s]+/, '').replace(/^\S+\s*/, '')
    .replace(/^\d{4}-\d{2}-\d{2}\s*/, '').replace(/^[(:;,\-—\s]+/, '').replace(/[)*_\s]+$/, '').trim().slice(0, 200);
}

// Sinonimos con que los indices anteriores daban una tarea por terminada.
const RE_CERRADA = /^(cerrad|hech|integrad|confirmad|terminad|completad|resuelt|entregad|finalizad)/;

export function traducirEstado(texto) {
  const t = normalizar(texto).replace(/^[*_\s]+/, '');
  const detalle = detalleDe(texto);
  const hayNota = /(sin (prueba|verific|probar|commit|ver\b|push|desplegar)|falta|no verificad|no probad|pendiente de|sin commitear)/.test(t);
  const faltaVerificar = /(sin (prueba|verific|probar|ver\b)|no verificad|no probad|navegador|visual|telefono|dispositivo|falta (probar|verlo|ver\b|prueba))/.test(t);
  // Commit, push o despliegue pendientes son acciones del usuario, no trabajo sin hacer:
  // la tarea queda cerrada con la nota. Lo que falta verificar o construir la deja parcial.
  const accionDelUsuario = /(despleg|deploy|publicar|publicacion|\bota\b|subir|push|commit)/.test(t)
    && !/falta(?!\s+(desplegar|publicar|subir|hacer push|el push|push|commit))/.test(t);
  if (RE_CERRADA.test(t)) {
    if (!hayNota) return { estado: 'cerrada', falta: '', dudoso: false };
    if (faltaVerificar) return { estado: 'parcial', falta: detalle || 'detalle no registrado', dudoso: false };
    if (accionDelUsuario) return { estado: 'cerrada', falta: detalle, dudoso: false };
    return { estado: 'parcial', falta: detalle || 'detalle no registrado', dudoso: false };
  }
  if (/^parcial/.test(t)) return { estado: 'parcial', falta: detalle || 'sin detalle en el indice anterior', dudoso: !detalle };
  if (/^bloquead/.test(t)) return { estado: 'bloqueada', falta: detalle || 'motivo no registrado', dudoso: !detalle };
  if (/^pendiente/.test(t)) return { estado: 'pendiente', falta: '', dudoso: false };
  if (/^(abandonad|descartad|cancelad)/.test(t)) return { estado: 'abandonada', falta: detalle || 'motivo no registrado', dudoso: false };
  if (/^(en curso|en-curso)/.test(t)) return { estado: 'parcial', falta: 'estaba en curso al migrar: revisar', dudoso: true };
  if (/cerrad/.test(t)) return { estado: 'cerrada', falta: '', dudoso: true };
  return { estado: 'pendiente', falta: '', dudoso: true };
}

function gravedadDe(c) {
  const n = normalizar(c);
  if (/^critic/.test(n)) return 'critica';
  if (/^alt/.test(n)) return 'alta';
  if (/^medi/.test(n)) return 'media';
  if (/^baj/.test(n)) return 'baja';
  return '-';
}

function nivelDe(c) {
  const n = normalizar(c);
  return NIVELES.find((x) => n.startsWith(x)) || '';
}

function origenDe(texto) {
  const n = normalizar(texto);
  const m = n.match(/(auditoria|audit|plan|uitest|redesign)\s*\(?\s*(\d{4}-\d{2}-\d{2})/);
  if (!m) return 'usuario';
  return `${m[1] === 'auditoria' ? 'audit' : m[1]} ${m[2]}`;
}

function datosDeFila(fila, slug, cuerpo, fechaCarpeta) {
  const textoEstado = fila?.estado || '';
  const todo = `${fila?.texto || ''} ${cuerpo?.slice(0, 400) || ''}`;
  const tr = fila ? traducirEstado(textoEstado) : { estado: 'pendiente', falta: '', dudoso: true };
  const n = normalizar(todo);
  const pantallas = /(pantalla|navegador|visual|modal|grid|interfaz|\bui\b|formulario|boton|vista|frontend|css)/.test(n) ? 'si' : 'no';
  const movil = /(telefono|dispositivo|android|\bios\b|nativo|movil)/.test(n);
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(fila?.fecha || '') ? fila.fecha : fechaCarpeta;
  const rama = textoEstado.match(/`?((?:feat|fix|feature|bugfix|hotfix|chore|refactor|bloqueada|integracion|release)\/[\w./-]+)`?/);
  const commit = (textoEstado.match(/`([0-9a-f]{7,40})`/) || textoEstado.match(/\b([0-9a-f]{7,40})\b/) || [])[1];
  const commitValido = commit && /\d/.test(commit) && /[a-f]/.test(commit) ? commit : '';
  const visualPendiente = tr.estado === 'parcial' && /(navegador|visual|pantalla|verlo)/.test(normalizar(tr.falta));
  const titulo = (fila?.resumen || fila?.tarea || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*]/g, '').replace(new RegExp(`^${slug}\\s*[—-]?\\s*`), '').trim().slice(0, 120)
    || ((cuerpo || '').match(/^#\s+(.+)$/m) || [])[1]?.trim().slice(0, 120) || '';
  const depende = !fila?.depende || /^[—–-]?$/.test(fila.depende.trim()) ? [] : fila.depende.split(/[,;]/).map(slugDeCelda).filter((s) => s && s.includes('-'));
  return {
    data: {
      slug, titulo, estado: tr.estado, nivel: nivelDe(fila?.nivel || ''), origen: fila?.origen ? origenDe(fila.origen) : origenDe(fila?.texto || ''),
      gravedad: gravedadDe(fila?.gravedad || ''), depende, creada: fecha, cerrada: tr.estado === 'cerrada' ? fecha : '',
      rama: rama ? rama[1] : '', commit: commitValido, toca_pantallas: pantallas,
      verificacion: {
        pruebas: tr.estado === 'cerrada' ? 'desconocido' : 'no-ejecutadas',
        e2e: pantallas === 'no' ? 'no-aplica' : visualPendiente ? 'pendiente' : 'desconocido',
        dispositivo: !movil ? 'no-aplica' : tr.estado === 'parcial' ? 'pendiente' : 'desconocido',
      },
      entorno: '', falta: tr.falta,
    },
    dudoso: tr.dudoso,
  };
}

function fechaDe(p) {
  try { return hoy(fs.statSync(p).mtime); } catch { return hoy(); }
}

export function planearMigracion(root) {
  const tareas = cargarTareas(root);
  const indice = rutaIndice(root);
  const generado = indiceGenerado(root);
  const filas = generado === false ? leerIndiceAnterior(leer(indice)) : [];
  const porSlug = new Map();
  const noInterpretadas = [];
  const dudas = [];
  const existentes = new Set(fs.existsSync(dirTareas(root)) ? fs.readdirSync(dirTareas(root)) : []);
  for (const f of filas) {
    const s = slugDeCelda(f.tarea);
    const valido = s && (existentes.has(s) || /^[a-z0-9][a-z0-9._-]*-[a-z0-9._-]+$/.test(s));
    if (!valido) { noInterpretadas.push(f.texto.slice(0, 160)); continue; }
    if (porSlug.has(s)) { dudas.push({ slug: s, motivo: 'aparece varias veces en el indice: se usa la primera fila' }); continue; }
    porSlug.set(s, f);
  }
  const acciones = [];
  for (const t of tareas.filter((x) => x.antiguo)) {
    const fila = porSlug.get(t.slug);
    const r = datosDeFila(fila, t.slug, t.body, fechaDe(t.dir));
    if (!fila) {
      const conLog = fs.existsSync(path.join(t.dir, 'log.md'));
      r.data.estado = conLog ? 'parcial' : 'pendiente';
      r.data.falta = conLog ? 'sin fila en el indice anterior: revisar el estado real' : '';
      r.data.cerrada = '';
      dudas.push({ slug: t.slug, motivo: `sin fila en el indice: queda ${r.data.estado}` });
    } else if (r.dudoso) {
      dudas.push({ slug: t.slug, motivo: `estado "${(fila.estado || '').slice(0, 60)}" interpretado como ${r.data.estado}` });
    }
    acciones.push({ tipo: 'cabecera', slug: t.slug, data: r.data, estadoAnterior: fila?.estado || '' });
  }
  for (const [s, f] of porSlug) {
    if (existentes.has(s) && tareas.some((t) => t.slug === s)) continue;
    const r = datosDeFila(f, s, '', /^\d{4}-\d{2}-\d{2}$/.test(f.fecha || '') ? f.fecha : hoy());
    if (r.dudoso) dudas.push({ slug: s, motivo: `estado "${(f.estado || '').slice(0, 60)}" interpretado como ${r.data.estado}` });
    acciones.push({ tipo: 'crear', slug: s, data: r.data, fila: f.texto, estadoAnterior: f.estado || '' });
  }
  // Carpetas de tarea sin spec.md ni fila en el indice: sin esto desaparecerian del indice nuevo.
  for (const s of existentes) {
    const dir = path.join(dirTareas(root), s);
    if (porSlug.has(s) || tareas.some((t) => t.slug === s) || !fs.statSync(dir).isDirectory()) continue;
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(s) || !fs.readdirSync(dir).length) continue;
    // Una carpeta que solo guarda salidas de pruebas no es una tarea con estado conocido: se deja como esta.
    if (!fs.existsSync(path.join(dir, 'log.md'))) continue;
    const r = datosDeFila(null, s, '', fechaDe(dir));
    r.data.estado = 'parcial';
    r.data.falta = 'sin spec.md ni fila en el indice anterior: revisar el estado real en log.md';
    dudas.push({ slug: s, motivo: 'carpeta sin spec.md ni fila: queda parcial para revisar' });
    acciones.push({ tipo: 'crear', slug: s, data: r.data, fila: '(sin fila en el indice anterior; ver log.md)', estadoAnterior: '' });
  }
  const ficha = leerFicha(root);
  const fichaNueva = ficha.existe && !ficha.tieneCabecera ? {
    modo_consumo: ficha.data.modo_consumo || '', datos_prueba: '', prefijo_contenedores: '', hosts_produccion: [],
    datos_sensibles: seccion(ficha.texto, /^datos sensibles/).some((l) => l.trim()) ? 'si' : '',
  } : null;
  const traducciones = {};
  for (const a of acciones) {
    const k = `${normalizar(a.estadoAnterior).split(/[\s(:;,]/)[0] || '(sin fila)'} -> ${a.data.estado}`;
    traducciones[k] = (traducciones[k] || 0) + 1;
  }
  const fichaRef = planearFicha(root);
  return {
    necesaria: acciones.length > 0 || generado === false || !!fichaNueva || fichaRef.length > 0,
    acciones, traducciones, dudas, noInterpretadas, fichaNueva, fichaRef, indiceAnterior: generado === false,
  };
}

// ---------------------------------------------------------------- ficha en dos niveles
// context.md es el nucleo que lee todo agente al arrancar; las recetas largas se mueven a
// .devteam/ref/ y en el nucleo queda un resumen con el puntero.

const DESTINOS_REF = [
  [/^(entorno de pruebas|entorno de desarrollo|entorno local)/, 'entorno-pruebas.md', 8],
  [/^(topologia|despliegue|produccion|servidores|infraestructura)/, 'despliegue.md', 8],
  [/^sistemas/, 'sistemas.md', 8],
];

function partirSecciones(body) {
  const lineas = body.split('\n');
  const prefacio = [];
  const secciones = [];
  for (const l of lineas) {
    if (/^## /.test(l)) secciones.push({ titulo: l.slice(3).trim(), lineas: [] });
    else if (secciones.length) secciones.at(-1).lineas.push(l);
    else prefacio.push(l);
  }
  return { prefacio, secciones };
}

export function planearFicha(root) {
  const p = path.join(root, '.devteam', 'context.md');
  if (!fs.existsSync(p)) return [];
  const { body } = parsearCabecera(leer(p));
  // Una ficha que ya cabe en el objetivo no se toca salvo por una receta muy larga: mover lo
  // que no estorba solo hace que haya que abrir dos archivos.
  const larga = body.split('\n').length > LIMITES.lineas;
  const movimientos = [];
  for (const s of partirSecciones(body).secciones) {
    const destino = DESTINOS_REF.find(([re]) => re.test(normalizar(s.titulo)));
    if (!destino) continue;
    if (s.lineas.some((l) => /\.devteam\/ref\//.test(l))) continue;
    const n = s.lineas.filter((l) => l.trim()).length;
    if ((larga && n > destino[2]) || n > 30) movimientos.push({ titulo: s.titulo, destino: destino[1], lineas: n });
  }
  return movimientos;
}

function resumenDe(lineas) {
  const utiles = [];
  let enCodigo = false;
  for (const l of lineas) {
    if (/^\s*```/.test(l)) { enCodigo = !enCodigo; continue; }
    if (enCodigo || !l.trim() || /^\s*\|/.test(l) || /^\s*</.test(l)) continue;
    utiles.push(l);
    if (utiles.length === 3) break;
  }
  return utiles;
}

export function aplicarFicha(root, movimientos) {
  if (!movimientos.length) return;
  const p = path.join(root, '.devteam', 'context.md');
  const { data, body } = parsearCabecera(leer(p));
  const { prefacio, secciones } = partirSecciones(body);
  const dirRef = path.join(root, '.devteam', 'ref');
  fs.mkdirSync(dirRef, { recursive: true });
  const salida = [...prefacio];
  for (const s of secciones) {
    const m = movimientos.find((x) => x.titulo === s.titulo);
    if (!m) { salida.push(`## ${s.titulo}`, ...s.lineas); continue; }
    const ref = path.join(dirRef, m.destino);
    const previo = fs.existsSync(ref) ? leer(ref).replace(/\n*$/, '\n\n') : `# ${m.destino.replace(/\.md$/, '').replace(/-/g, ' ')}\n\nMovido desde context.md el ${hoy()}. Se lee cuando hace falta, no en cada arranque.\n\n`;
    fs.writeFileSync(ref, `${previo}## ${s.titulo}\n${s.lineas.join('\n').replace(/\n*$/, '\n')}`);
    salida.push(`## ${s.titulo}`, ...resumenDe(s.lineas), '', `Receta completa: \`.devteam/ref/${m.destino}\`. Leela antes de levantar o probar nada.`, '');
  }
  const cuerpo = salida.join('\n').replace(/\n{3,}/g, '\n\n');
  fs.writeFileSync(p, (data ? serializarCabecera(data, ORDEN_FICHA) + '\n' : '') + cuerpo);
}

export function aplicarMigracion(root, plan) {
  for (const a of plan.acciones) {
    const dir = path.join(dirTareas(root), a.slug);
    const spec = path.join(dir, 'spec.md');
    let body;
    if (a.tipo === 'crear') {
      fs.mkdirSync(dir, { recursive: true });
      body = `# ${a.data.titulo || a.slug}\n\nMigrado del indice anterior. Fila original:\n\n> ${a.fila}\n`;
    } else {
      const prev = parsearCabecera(leer(spec));
      if (prev.data) continue;
      body = prev.body;
    }
    escribirSpec(spec, a.data, body);
  }
  if (plan.indiceAnterior) {
    let destino = path.join(dirTareas(root), 'index-anterior.md');
    if (fs.existsSync(destino)) destino = path.join(dirTareas(root), `index-anterior-${hoy()}.md`);
    fs.copyFileSync(rutaIndice(root), destino);
  }
  if (plan.fichaNueva) {
    const p = path.join(root, '.devteam', 'context.md');
    fs.writeFileSync(p, serializarCabecera(plan.fichaNueva, ORDEN_FICHA) + '\n' + leer(p));
  }
  aplicarFicha(root, plan.fichaRef || []);
  return regenerarIndice(root, { forzar: true });
}

// ---------------------------------------------------------------- run

const RE_ERROR = /(error|fail|fallo|exception|traceback|assert|panic|fatal|✗|✘|ERR!)/i;

export async function ejecutar(root, slug, etiqueta, comando, io) {
  const dirTarea = path.join(dirTareas(root), slug);
  if (!fs.existsSync(dirTarea)) { io.err(`no existe la tarea ${slug}\n`); return 2; }
  const etq = etiqueta.replace(/[^\w.-]/g, '-');
  const dirLogs = path.join(dirTarea, 'logs');
  fs.mkdirSync(dirLogs, { recursive: true });
  const log = path.join(dirLogs, `${etq}.log`);
  const fd = fs.openSync(log, 'w');
  const t0 = Date.now();
  const shell = process.platform === 'win32' ? true : (fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh');
  const codigo = await new Promise((res) => {
    const p = spawn(comando, { cwd: process.cwd(), shell, stdio: ['ignore', fd, fd] });
    p.on('error', (e) => { fs.writeSync(fd, `\n[devteam run] no se pudo ejecutar: ${e.message}\n`); res(127); });
    p.on('close', (c) => res(c ?? 1));
  });
  fs.closeSync(fd);
  const lineas = quitarAnsi(leer(log)).split('\n').filter((l) => l.trim());
  const seg = ((Date.now() - t0) / 1000).toFixed(1);
  const rel = path.relative(process.cwd(), log) || log;
  const recorta = (l) => (l.length > 300 ? l.slice(0, 300) + '…' : l);
  if (codigo === 0) {
    io.out(`[devteam run] ${etq}: OK en ${seg}s, ${lineas.length} lineas -> ${rel}\n`);
    io.out(lineas.slice(-5).map(recorta).join('\n') + (lineas.length ? '\n' : ''));
  } else {
    io.out(`[devteam run] ${etq}: FALLO (codigo ${codigo}) en ${seg}s, ${lineas.length} lineas -> ${rel}\n`);
    const err = lineas.filter((l) => RE_ERROR.test(l));
    const muestra = (err.length ? err : lineas).slice(-25).map(recorta);
    io.out(`--- ${err.length ? 'lineas de error' : 'final de la salida'} ---\n${muestra.join('\n')}\n`);
  }
  return codigo;
}

// ---------------------------------------------------------------- herramientas de diseno
// Integracion opcional con herramientas de diseno de terceros. devteam no las instala: si estan, pasa
// su ruta a ui-designer, frontend e implementer, que leen sus guias y ejecutan sus scripts.
//   impeccable            guias por encargo y detector determinista (pbakaus/impeccable)
//   frontend-design       direccion estetica de lo nuevo (Anthropic, claude-plugins-official)
//   ui-ux-pro-max         base consultable de estilos, paletas, tipografias y reglas UX; necesita Python 3
//   frontend-design-audit auditoria de usabilidad con 15 principios y severidad 0-4 (mistyhx)
//   shadcn/ui             componentes React/Tailwind como codigo propio, si el proyecto lo usa (components.json)

function compararVersion(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

const HERRAMIENTAS = [
  { id: 'impeccable', plugin: 'impeccable', skill: 'impeccable', rel: ['skills/impeccable'], scripts: true },
  { id: 'frontendDesign', plugin: 'frontend-design', skill: 'frontend-design', rel: ['skills/frontend-design'] },
  { id: 'uiuxProMax', plugin: 'ui-ux-pro-max', skill: 'ui-ux-pro-max', rel: ['.claude/skills/ui-ux-pro-max', 'skills/ui-ux-pro-max', 'src/ui-ux-pro-max'], scripts: true },
  { id: 'designAudit', plugin: 'frontend-design-audit', skill: 'frontend-design-audit', rel: ['.claude/skills/frontend-design-audit', 'skills/frontend-design-audit'] },
];

function configDe(op) {
  return op.configDir || process.env.CLAUDE_CONFIG_DIR || path.join(op.home || os.homedir(), '.claude');
}

function registroPlugins(configDir) {
  try { return JSON.parse(fs.readFileSync(path.join(configDir, 'plugins', 'installed_plugins.json'), 'utf8')).plugins || {}; } catch { return {}; }
}

// Busca el skill en el proyecto, en el plugin instalado (registro y cache) y en los skills del usuario.
export function buscarSkill(root, h, op = {}) {
  const configDir = configDe(op);
  const esSkill = (d) => d && fs.existsSync(path.join(d, 'SKILL.md')) && (!h.scripts || fs.existsSync(path.join(d, 'scripts')));
  const candidatos = [];
  if (root) candidatos.push({ origen: 'proyecto', dir: path.join(root, '.claude', 'skills', h.skill) });
  const enPlugin = (raiz, version) => { for (const r of h.rel) candidatos.push({ origen: 'plugin', version, dir: path.join(raiz, ...r.split('/')) }); };
  for (const [clave, lista] of Object.entries(op.registro || registroPlugins(configDir))) {
    if (!clave.startsWith(`${h.plugin}@`)) continue;
    for (const i of [].concat(lista).sort((x, y) => compararVersion(y?.version, x?.version))) if (i?.installPath) enPlugin(i.installPath, i.version);
  }
  try {
    const cache = path.join(configDir, 'plugins', 'cache');
    for (const mk of fs.readdirSync(cache)) {
      const base = path.join(cache, mk, h.plugin);
      if (!fs.existsSync(base)) continue;
      for (const v of fs.readdirSync(base).sort(compararVersion).reverse()) enPlugin(path.join(base, v), v);
    }
  } catch { /* sin cache */ }
  candidatos.push({ origen: 'usuario', dir: path.join(configDir, 'skills', h.skill) });
  const hallado = candidatos.find((c) => esSkill(c.dir));
  return hallado ? { disponible: true, origen: hallado.origen, version: hallado.version || '', skill: hallado.dir } : { disponible: false };
}

const barras = (p) => p.split(path.sep).join('/');

function buscarPython(op) {
  if (op.python !== undefined) return op.python;
  for (const p of ['python3', 'python']) {
    const r = spawnSync(p, ['--version'], { encoding: 'utf8', timeout: 3000 });
    if (r.status === 0 && /Python 3/.test(`${r.stdout}${r.stderr}`)) return p;
  }
  return '';
}

// shadcn/ui: no es una herramienta de la maquina sino una decision del proyecto. Se usa cuando el
// proyecto tiene components.json; su CLI (search, view, docs, info, add --dry-run) sirve a cualquier
// agente sin MCP. El MCP del proyecto (.mcp.json), si esta, es una comodidad de la sesion principal.
export function buscarShadcn(root, op = {}) {
  if (!root || !fs.existsSync(path.join(root, 'components.json'))) return { disponible: false };
  const hay = (f) => fs.existsSync(path.join(root, f));
  let pm = '';
  try { pm = String(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).packageManager || ''); } catch { /* sin package.json */ }
  const runner = /^pnpm/.test(pm) || hay('pnpm-lock.yaml') ? 'pnpm dlx shadcn@latest'
    : /^bun/.test(pm) || hay('bun.lock') || hay('bun.lockb') ? 'bunx --bun shadcn@latest'
    : 'npx shadcn@latest';
  let mcp = false;
  try { mcp = /shadcn/.test(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8')); } catch { /* sin .mcp.json */ }
  const skill = [path.join(root, '.claude', 'skills', 'shadcn'), path.join(configDe(op), 'skills', 'shadcn')].find((d) => fs.existsSync(path.join(d, 'SKILL.md'))) || '';
  return { disponible: true, origen: 'proyecto', runner, mcp, skill };
}

export function buscarHerramientasDiseno(root, op = {}) {
  const configDir = configDe(op);
  const o = { ...op, registro: op.registro || registroPlugins(configDir) };
  const r = { product: !!root && fs.existsSync(path.join(root, 'PRODUCT.md')), design: !!root && fs.existsSync(path.join(root, 'DESIGN.md')) };
  for (const h of HERRAMIENTAS) r[h.id] = buscarSkill(root, h, o);
  if (r.impeccable.disponible) {
    const lanzador = path.join(r.impeccable.skill, 'scripts', 'impeccable');
    Object.assign(r.impeccable, { lanzador, comando: `sh "${barras(lanzador)}"` });
  }
  if (r.uiuxProMax.disponible) {
    const python = buscarPython(op);
    Object.assign(r.uiuxProMax, { python, comando: python ? `${python} "${barras(path.join(r.uiuxProMax.skill, 'scripts', 'search.py'))}"` : '' });
  }
  r.shadcn = buscarShadcn(root, o);
  r.alguna = HERRAMIENTAS.some((h) => r[h.id].disponible) || r.shadcn.disponible;
  return r;
}

// Compatibilidad: la forma anterior, solo impeccable.
export function buscarImpeccable(root, op = {}) {
  const r = buscarHerramientasDiseno(root, { ...op, python: '' });
  return { ...r.impeccable, product: r.product, design: r.design };
}

// Plugins con versiones que rompen el trabajo desatendido. context-mode 1.x reescribe cada llamada a
// Agent despues de que el modo automatico la revisa, y el clasificador la rechaza: los /sprint no
// pueden lanzar al implementer. La 2.x ya no lo hace.
export function avisosPlugins(op = {}) {
  const configDir = op.configDir || process.env.CLAUDE_CONFIG_DIR || path.join(op.home || os.homedir(), '.claude');
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(configDir, 'plugins', 'installed_plugins.json'), 'utf8'));
    const avisos = [];
    for (const [clave, lista] of Object.entries(reg.plugins || {})) {
      if (!clave.startsWith('context-mode@')) continue;
      const v = [].concat(lista).map((i) => i?.version).filter(Boolean).sort(compararVersion).pop() || '';
      if (/^[01]\./.test(v)) avisos.push(`Aviso: context-mode ${v} reescribe las llamadas a Agent y el modo automatico las rechaza ("a hook changed this call's input"): /sprint no podra lanzar al implementer. Propon al usuario actualizarlo (claude plugin marketplace update context-mode y claude plugin update ${clave}; la 2.x necesita Node 24.15 o superior). Si un lanzamiento se rechaza por eso, no lo reintentes: dilo.`);
    }
    return avisos;
  } catch { return []; }
}

export function textoDiseno(d) {
  if (!d.alguna) return '';
  const p = [];
  const ver = (x) => `${x.origen}${x.version ? ` ${x.version}` : ''}`;
  if (d.impeccable.disponible) p.push(`impeccable disponible (${ver(d.impeccable)}): guias en ${barras(d.impeccable.skill)} (SKILL.md y reference/), detector ${d.impeccable.comando} detect --json <archivos o URL local>`);
  if (d.frontendDesign.disponible) p.push(`frontend-design (${ver(d.frontendDesign)}): ${barras(path.join(d.frontendDesign.skill, 'SKILL.md'))}`);
  if (d.uiuxProMax.disponible) p.push(d.uiuxProMax.comando ? `UI/UX Pro Max (${ver(d.uiuxProMax)}): ${d.uiuxProMax.comando} "<consulta>" [--design-system | --domain ux|style|typography|color|chart | --stack <stack>]` : `UI/UX Pro Max instalado pero sin Python 3: su buscador no se puede usar`);
  if (d.designAudit.disponible) p.push(`Frontend-Design-Audit (${ver(d.designAudit)}): ${barras(path.join(d.designAudit.skill, 'SKILL.md'))}`);
  if (d.shadcn.disponible) p.push(`shadcn/ui en el proyecto (components.json): ${d.shadcn.runner} search|view|docs|info --json|add --dry-run, solo registros de components.json${d.shadcn.skill ? `, guia ${barras(path.join(d.shadcn.skill, 'SKILL.md'))}` : ''}`);
  return `Diseno: ${p.join('; ')}. PRODUCT.md: ${d.product ? 'si' : 'no'}, DESIGN.md: ${d.design ? 'si' : 'no'}. Pasa esta linea a ui-designer, frontend e implementer cuando la tarea toque pantallas.`;
}

// ---------------------------------------------------------------- hooks

export function textoInicio(root, rutaScript, ahora = new Date(), op = {}) {
  const e = estadoProyecto(root, ahora);
  const f = leerFicha(root);
  const L = [];
  L.push(`devteam: este proyecto tiene .devteam/. Herramienta: node "${rutaScript}" <subcomando> (new, set, index, status, check, run, begin, end, lint, migrate). Crea, actualiza y cierra tareas con ella y ejecuta las pruebas con "run"; no edites a mano el indice ni las cabeceras de los spec.md.`);
  if (e.formatoAnterior) {
    L.push(`Formato anterior: ${e.sinCabecera.length} spec.md sin cabecera${e.indiceAnterior ? ' e indice en texto libre' : ''}. Antes de crear o cerrar tareas, propon al usuario /devteam:migrar (simulacro y despues confirmacion).`);
  }
  L.push(`Modo de consumo: ${f.data.modo_consumo || 'sin declarar'}. Datos de prueba: ${f.data.datos_prueba || 'sin declarar'}${f.data.datos_sensibles === 'si' ? ' (datos sensibles: nunca copies datos personales a informes ni logs)' : ''}.`);
  if (f.data.datos_prueba === 'copia-produccion') {
    L.push(`Las pruebas usan una copia LOCAL de los dumps de produccion: solo en 127.0.0.1, el dump se restaura una vez en una plantilla y cada tarea usa una copia clonada de ella (${[].concat(f.data.prefijo_contenedores || [])[0] || '<prefijo>'}task-<slug>), que dura toda la tarea y se borra al cerrarla, credenciales desechables, el .env real anulado con variables exportadas. Los dumps los pone el usuario: nunca conectes a produccion para obtenerlos. En informes, specs y logs solo conteos y agregados, nunca datos personales.`);
  }
  const receta = seccion(f.texto, /^entorno de pruebas/).map((l) => l.trim()).filter((l) => l && !l.startsWith('<') && !l.startsWith('```') && !l.startsWith('|'));
  L.push(receta.length
    ? `Entorno de pruebas (resumen; la receta completa esta en ${fs.existsSync(path.join(root, '.devteam', 'ref', 'entorno-pruebas.md')) ? '.devteam/ref/entorno-pruebas.md' : 'la seccion "Entorno de pruebas" de la ficha'}): ${receta.filter((l) => !/^Receta completa/.test(l)).slice(0, 2).join(' ').slice(0, 300)}`
    : 'Entorno de pruebas: sin receta en la ficha. Antes de probar, recuperala de las tareas recientes (log.md, logs/) y de docker ps -a, y escribela.');
  L.push('Pruebas: el entorno compartido se reutiliza (si esta sano no se recrea, y al terminar no se baja ni se borran sus volumenes). Mientras iteras, las pruebas de lo tocado; la bateria completa, una vez antes de cerrar; si el cambio toca como se construye o arranca, ademas el arranque como en despliegue (verificacion.arranque).');
  const c = e.cuenta;
  const viejos = e.pendientes.filter((p) => p.revalidar).length;
  L.push(`Tareas: ${c.pendiente} pendientes${viejos ? ` (${viejos} con mas de ${DIAS_CADUCIDAD} dias: revalida su evidencia antes de ejecutarlas)` : ''}, ${c.parcial} parciales, ${c.bloqueada} bloqueadas, ${c.cerrada} cerradas.`);
  for (const p of e.pendientes.slice(0, 5)) L.push(`- pendiente ${p.slug} [${p.gravedad || '-'}, ${p.nivel || 'sin nivel'}, ${p.dias ?? '?'} dias]`);
  for (const t of e.enCurso) L.push(`- en curso ${t.slug}${t.activa?.desde ? ` desde ${t.activa.desde.slice(0, 16)}` : ''}`);
  for (const a of e.abiertas.slice(0, 3)) L.push(`- ${a.estado} ${a.slug}: ${a.falta.slice(0, 120)}`);
  for (const s of e.sprints.filter((x) => x.reanudable)) L.push(`Sprint sin terminar: runs/${s.run} (hace ${s.dias} dias). Si el usuario quiere continuarlo: /devteam:sprint (ofrece reanudar).`);
  const dis = textoDiseno(buscarHerramientasDiseno(root, op));
  if (dis) L.splice(3, 0, dis);
  for (const a of avisosPlugins(op)) L.push(a);
  for (const a of revisarProyecto(root).avisos.filter((x) => !x.startsWith('formato anterior')).slice(0, 3)) L.push(`Aviso: ${a}`);
  return L.slice(0, 40).join('\n');
}

// ---------------------------------------------------------------- guardia de comandos
// Solo deniega lo inequivoco (un host de produccion declarado, saltarse hooks, forzar la rama
// principal, publicar en un sprint, versionar dumps). Lo que puede ser legitimo, lo pregunta.

// Filtro rapido: si el comando no menciona nada de esto, la guardia no hace ni lee nada.
export const RE_GUARDIA = /(psql|mysql|mariadb|mongo|sqlcmd|pg_dump|pg_restore|redis-cli|ssh|scp|rsync|curl|wget|:\/\/|_HOST=|--no-verify|\bgit\b|docker|podman|\brm\b)/i;

// El cuerpo de un heredoc (cat > x <<'EOF' ... EOF) se escribe en un archivo, no se ejecuta: no se
// evalua. Solo se quita si aparece la linea de cierre; si no, se deja todo para no perder nada.
export function quitarHeredocs(cmd) {
  const lineas = cmd.split('\n');
  const out = [];
  for (let i = 0; i < lineas.length; i++) {
    out.push(lineas[i]);
    const m = lineas[i].match(/(?<!<)<<(-?)\s*(['"]?)([A-Za-z_][\w.-]*)\2/);
    if (!m) continue;
    const fin = lineas.findIndex((l, j) => j > i && (m[1] ? l.replace(/^\t+/, '') : l) === m[3]);
    if (fin > i) i = fin;
  }
  return out.join('\n');
}

export function partirComando(cmdOriginal) {
  const cmd = quitarHeredocs(cmdOriginal);
  const segmentos = [];
  let tokens = [];
  let actual = '';
  let comilla = null;
  let enToken = false;
  let saltar = false; // el destino de una redireccion (>/dev/null, 2>&1) no es un argumento
  const cerrarToken = () => { if (enToken) { if (saltar) saltar = false; else tokens.push(actual); } actual = ''; enToken = false; };
  const cerrarSegmento = () => { cerrarToken(); saltar = false; if (tokens.length) segmentos.push(tokens); tokens = []; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (comilla) { if (c === comilla) comilla = null; else actual += c; continue; }
    if (c === '"' || c === "'") { comilla = c; enToken = true; continue; }
    if (c === '\\' && i + 1 < cmd.length) { actual += cmd[++i]; enToken = true; continue; }
    if (c === '>' || c === '<' || (c === '&' && cmd[i + 1] === '>')) {
      if (enToken && /^\d+$/.test(actual)) { actual = ''; enToken = false; } else cerrarToken();
      while ('<>&|'.includes(cmd[i + 1] || ' ')) i++;
      saltar = true;
      continue;
    }
    if (c === ';' || c === '\n' || c === '|' || c === '&') {
      cerrarSegmento();
      if ((c === '|' || c === '&') && cmd[i + 1] === c) i++;
      continue;
    }
    if (/\s/.test(c)) { cerrarToken(); continue; }
    actual += c;
    enToken = true;
  }
  cerrarSegmento();
  return segmentos;
}

const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Dumps y respaldos, tambien con numero al final (.dump2, .bak3) y comprimidos.
const RE_DUMP = /(\.(dump|dmp|bak|backup|pgdump)\d*$|\.sql\.(gz|zip|bz2|xz|7z)$|(^|[/\\])backups?([/\\]|$))/i;
const RAMAS_PRINCIPALES = /^(\+?(refs\/heads\/)?(main|master|develop|trunk|produccion|production))$/;

function contiene(ruta, base) {
  const r = path.resolve(base, ruta);
  const rel = path.relative(base, r);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// ctx: { root, prefijo (texto o lista), hostsProduccion: [], sprintActivo: bool, archivosSinVersionar: () => [] }
export function evaluarComando(cmd, ctx) {
  const hosts = (ctx.hostsProduccion || []).filter(Boolean);
  const prefijos = [].concat(ctx.prefijo || []).map((p) => String(p).trim()).filter(Boolean);
  for (const h of hosts) {
    const re = new RegExp(`(^|[^\\w.-])${escaparRe(h)}([^\\w.-]|$)`, 'i');
    if (!re.test(cmd)) continue;
    if (/(psql|mysql|mariadb|mongo|mongosh|sqlcmd|pg_dump|pg_restore|redis-cli|:\/\/|_HOST=)/i.test(cmd)) {
      return { decision: 'deny', motivo: `el comando apunta a "${h}", declarado como produccion en hosts_produccion de la ficha. Las pruebas van contra la copia local o los contenedores de prueba del proyecto, nunca contra produccion.` };
    }
    return { decision: 'ask', motivo: `el comando menciona "${h}", declarado como produccion en la ficha. Confirma que es una accion tuya y no una prueba.` };
  }
  // Variables asignadas en el mismo comando (VOL=x, export VOL=x, for v in a b) para poder juzgar
  // "docker rm $VOL". Una variable que no se puede resolver aqui no se juzga: preguntar por cada una
  // detenia los sprints sin aportar nada.
  const vars = new Map();
  const segs = partirComando(cmd);
  for (const seg of segs) {
    const s = seg[0] === 'export' || seg[0] === 'local' || seg[0] === 'declare' ? seg.slice(1) : seg;
    for (const tok of s) { const m = tok.match(/^([A-Za-z_]\w*)=(.*)$/s); if (m) vars.set(m[1], [m[2]]); else break; }
    if (seg[0] === 'for' && seg[2] === 'in') vars.set(seg[1], seg.slice(3));
  }
  const expandir = (n) => {
    if (!n.includes('$') || /\$\(|`/.test(n)) return [n]; // literal, o sustitucion de comandos: se juzga tal cual
    const sola = n.match(/^\$\{?([A-Za-z_]\w*)\}?$/);
    if (sola && vars.has(sola[1])) return vars.get(sola[1]).filter((v) => !v.includes('$'));
    let desconocida = false;
    const r = n.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (_, v) => {
      const val = vars.get(v);
      if (!val || val.length !== 1 || val[0].includes('$')) { desconocida = true; return ''; }
      return val[0];
    });
    return desconocida ? [] : [r];
  };
  // "do docker rm x", "then sudo docker rm x", "FOO=1 docker rm x": el programa es docker.
  const PREVIOS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{', '(', 'sudo', 'nohup', 'time', 'command', 'exec', 'env']);
  for (const segCompleto of segs) {
    let k = 0;
    while (k < segCompleto.length && (PREVIOS.has(segCompleto[k]) || /^[A-Za-z_]\w*=/.test(segCompleto[k]))) k++;
    const seg = segCompleto.slice(k).map((x) => x.replace(/^\(+|\)+$/g, '') || x);
    const [prog, ...args] = seg;
    if (!prog) continue;
    const base = path.basename(prog).toLowerCase();
    if (base === 'git') {
      const sub = args.find((a) => !a.startsWith('-'));
      if (args.includes('--no-verify') || (sub === 'commit' && args.includes('-n'))) {
        return { decision: 'deny', motivo: 'saltarse los hooks de git (--no-verify) no esta permitido: si un hook falla, arregla la causa o deja la tarea parcial y reportalo.' };
      }
      if (sub === 'push') {
        if (ctx.sprintActivo) {
          return { decision: 'deny', motivo: 'hay un /sprint en curso en esta sesion y el sprint no publica nada: los commits quedan locales y el usuario los sube despues con /ship.' };
        }
        const forzado = args.some((a) => a === '-f' || a === '--force' || a.startsWith('--force-with-lease') || /^\+/.test(a));
        const destinos = args.filter((a) => !a.startsWith('-')).slice(2);
        const refs = args.filter((a) => !a.startsWith('-')).slice(1);
        if (forzado && refs.some((r) => RAMAS_PRINCIPALES.test(r.split(':').pop()))) {
          return { decision: 'deny', motivo: 'forzar el push a una rama principal reescribe historial que otros ya tienen: no se hace.' };
        }
        if (forzado && !destinos.length) {
          return { decision: 'ask', motivo: 'push forzado sin rama explicita: confirma que la rama actual no es compartida.' };
        }
      }
      if (sub === 'add') {
        const rutas = args.filter((a) => !a.startsWith('-') && a !== 'add');
        const directas = rutas.filter((r) => RE_DUMP.test(r));
        if (directas.length) {
          return { decision: 'deny', motivo: `${directas.join(', ')} parece un dump o un respaldo de datos: nunca se versiona. Anadelo a .gitignore.` };
        }
        const masivo = args.includes('-A') || args.includes('--all') || rutas.includes('.') || rutas.includes('*');
        if (masivo && ctx.archivosSinVersionar) {
          const dumps = ctx.archivosSinVersionar().filter((r) => RE_DUMP.test(r));
          if (dumps.length) {
            return { decision: 'deny', motivo: `git add masivo incluiria datos: ${dumps.slice(0, 5).join(', ')}. Anadelos a .gitignore o anade solo los archivos de la tarea.` };
          }
        }
      }
    }
    if (base === 'docker' || base === 'podman' || base === 'docker-compose') {
      const resto = base === 'docker-compose' ? ['compose', ...args] : args;
      const sinFlags = resto.filter((a) => !a.startsWith('-'));
      const [s1, s2] = sinFlags;
      if (['system', 'volume', 'container', 'image', 'network', 'builder'].includes(s1) && s2 === 'prune') {
        return { decision: 'ask', motivo: `"docker ${s1} prune" borra recursos de todos los proyectos de esta maquina, no solo de este.` };
      }
      if (s1 === 'compose' && s2 === 'down' && resto.some((a) => a === '-v' || a === '--volumes')) {
        return { decision: 'ask', motivo: '"compose down -v" borra los volumenes, con sus datos. Confirma que son solo de pruebas.' };
      }
      const destructivo = (s1 === 'rm' || s1 === 'kill' || s1 === 'rmi') ? sinFlags.slice(1)
        : ((s1 === 'container' && ['rm', 'kill'].includes(s2)) || (s1 === 'volume' && s2 === 'rm')) ? sinFlags.slice(2) : null;
      const nombres = destructivo ? destructivo.flatMap(expandir) : null;
      if (nombres && nombres.length) {
        const ajenos = prefijos.length ? nombres.filter((n) => !prefijos.some((p) => n.startsWith(p))) : nombres;
        if (ajenos.length) {
          return { decision: 'ask', motivo: prefijos.length
            ? `${ajenos.join(', ')} no lleva el prefijo de este proyecto (${prefijos.map((p) => `"${p}"`).join(' o ')}): puede ser de otro proyecto de la maquina.`
            : `la ficha no declara prefijo_contenedores, asi que no se puede saber si ${ajenos.join(', ')} es de este proyecto.` };
        }
      }
    }
    if (base === 'rm' && args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === '--recursive')) {
      const objetivos = args.filter((a) => !a.startsWith('-'));
      const fuera = objetivos.filter((o) => /^(~|\$HOME|\$\{HOME\})/.test(o) || o === '/' || o === '*' || (ctx.root && !contiene(o, process.cwd()) && !contiene(o, ctx.root)));
      if (fuera.length) {
        return { decision: 'ask', motivo: `borrado recursivo fuera del proyecto: ${fuera.join(', ')}.` };
      }
    }
  }
  return { decision: 'allow' };
}

function sprintActivoDe(root, sessionId) {
  if (!sessionId) return false;
  return estadoProyecto(root).sprints.some((s) => s.estado === 'en-curso' && s.session_id === sessionId);
}

export function guardia(entrada) {
  const cmd = entrada?.tool_input?.command;
  if (typeof cmd !== 'string' || !RE_GUARDIA.test(cmd)) return null;
  const root = buscarRaiz(entrada.cwd || process.cwd());
  if (!root) return null;
  const f = leerFicha(root).data;
  const r = evaluarComando(cmd, {
    root,
    prefijo: Array.isArray(f.prefijo_contenedores) || typeof f.prefijo_contenedores === 'string' ? f.prefijo_contenedores : '',
    hostsProduccion: Array.isArray(f.hosts_produccion) ? f.hosts_produccion : [],
    sprintActivo: /\bgit\b[\s\S]*\bpush\b/.test(cmd) && sprintActivoDe(root, entrada.session_id),
    archivosSinVersionar: () => {
      const g = spawnSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
      return g.status === 0 ? g.stdout.split('\n').filter(Boolean) : [];
    },
  });
  if (r.decision === 'allow') return null;
  // En un /sprint de esta sesion nadie va a responder: preguntar lo deja parado horas. Se deniega
  // con el motivo, y el modelo sigue por otro camino o lo deja anotado para el informe.
  if (r.decision === 'ask' && sprintActivoDe(root, entrada.session_id)) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `devteam: ${r.motivo} Hay un /sprint en curso y nadie puede confirmarlo: no lo hagas ahora. Si es un recurso de esta tarea, usa nombres con el prefijo del proyecto; si no, dejalo anotado para el informe y sigue con lo demas.` } };
  }
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: r.decision, permissionDecisionReason: `devteam: ${r.motivo}` } };
}

// ---------------------------------------------------------------- cierre (Stop)
// Stop salta al final de cada turno, tambien cuando /feature se para a esperar al usuario. Por eso
// solo actua sobre tareas de esta sesion que dicen estar terminadas y no lo estan: una tarea
// "en-curso" puede estar esperando una respuesta y no se toca.

export function cierre(entrada) {
  const sesion = entrada?.session_id;
  if (!sesion) return null;
  const root = buscarRaiz(entrada.cwd || process.cwd());
  if (!root) return null;
  const pendientes = [];
  for (const t of cargarTareas(root)) {
    const marca = path.join(t.dir, '.activa');
    if (!fs.existsSync(marca)) continue;
    let activa;
    try { activa = JSON.parse(leer(marca)); } catch { continue; }
    if (activa.session_id !== sesion || t.antiguo || t.data.estado === 'en-curso') continue;
    // Devuelta a pendiente (o abandonada): no dice estar terminada, asi que no hay cierre que vigilar.
    if (t.data.estado === 'pendiente' || t.data.estado === 'abandonada') { fs.rmSync(marca, { force: true }); continue; }
    const r = comprobarTarea(root, t.slug);
    if (r.ok) { fs.rmSync(marca, { force: true }); continue; }
    pendientes.push({ t, marca, errores: r.errores });
  }
  if (!pendientes.length) return null;

  if (!entrada.stop_hook_active) {
    const detalle = pendientes.map(({ t, errores }) => `- ${t.slug} (${t.data.estado}):\n${errores.map((e) => `    - ${e}`).join('\n')}`).join('\n');
    return {
      decision: 'block',
      reason: `devteam: hay tareas que dicen estar terminadas y no pasan la comprobacion de cierre:\n${detalle}\nArregla lo que falta, o deja el estado honesto con devteam set <slug> estado=parcial falta="...". Despues, devteam end <slug>.`,
    };
  }

  // Segundo intento: no se atrapa la sesion, pero el estado queda diciendo la verdad.
  const avisos = [];
  for (const { t, marca, errores } of pendientes) {
    const falta = `cierre sin cumplir el minimo: ${errores.map((e) => e.split(':')[0]).join('; ')}`.slice(0, 200);
    const asignaciones = t.data.estado === 'cerrada' ? ['estado=parcial', `falta=${t.data.falta ? `${t.data.falta}; ${falta}` : falta}`]
      : !t.data.falta ? [`falta=${falta}`] : [];
    try { if (asignaciones.length) cambiarTarea(root, t.slug, asignaciones); } catch (e) { registrarErrorHook(e); }
    fs.appendFileSync(path.join(t.dir, 'log.md'), `\n- ${hoy()}: el cierre no paso la comprobacion de devteam y se dejo asi:\n${errores.map((e) => `  - ${e}`).join('\n')}\n`);
    fs.rmSync(marca, { force: true });
    avisos.push(`${t.slug}${asignaciones.some((a) => a === 'estado=parcial') ? ' quedo como parcial' : ''}`);
  }
  regenerarIndice(root);
  return { systemMessage: `devteam: ${avisos.join(', ')}: el cierre no paso la comprobacion (detalle en su log.md).` };
}

function registrarErrorHook(e) {
  try {
    fs.appendFileSync(path.join(os.homedir(), '.claude', 'devteam-hooks.log'), `${new Date().toISOString()} ${e?.stack || e}\n`);
  } catch { /* sin registro posible: no bloquear */ }
}

function leerEntradaHook() {
  try {
    if (process.stdin.isTTY) return {};
    const t = fs.readFileSync(0, 'utf8');
    return t.trim() ? JSON.parse(t) : {};
  } catch { return {}; }
}

async function hook(nombre, io, entrada = leerEntradaHook()) {
  try {
    if (nombre === 'pre-bash' || nombre === 'stop') {
      const r = nombre === 'stop' ? cierre(entrada) : guardia(entrada);
      if (r) io.out(JSON.stringify(r));
      return 0;
    }
    const root = buscarRaiz(entrada.cwd || process.cwd());
    if (!root) return 0;
    if (nombre === 'session-start') {
      const texto = textoInicio(root, rutaDeEsteScript());
      io.out(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: texto } }));
    }
    return 0;
  } catch (e) {
    registrarErrorHook(e);
    return 0;
  }
}

// ---------------------------------------------------------------- linea de comandos

function rutaDeEsteScript() {
  return fileURLToPath(import.meta.url);
}

function parsearArgs(argv) {
  const pos = [];
  const op = {};
  let resto = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { resto = argv.slice(i + 1); break; }
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (v !== undefined) op[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) op[k] = argv[++i];
      else op[k] = true;
    } else pos.push(a);
  }
  return { pos, op, resto };
}

const AYUDA = `devteam <subcomando>
  new <slug> [--titulo T] [--origen O] [--nivel ligero|estandar|completo] [--gravedad G] [--depende a,b] [--pantallas si|no] [--dispositivo si|no] [--plataforma si|no]
  set <slug> clave=valor ...      p. ej. estado=cerrada commit=abc1234 verificacion.e2e=ok depende=a,b falta="..."
  index                            regenera tasks/index.md desde las cabeceras
  status [--json]                  pendientes con antiguedad, en curso, parciales, sprints sin terminar
  check <slug>                     comprueba que la tarea puede darse por cerrada
  run <slug> <etiqueta> -- <cmd>   ejecuta y guarda la salida en tasks/<slug>/logs/<etiqueta>.log
  begin <slug> | end <slug>        marca o cierra la tarea en curso de esta sesion
  lint [--json]                    limites de la ficha y coherencia de .devteam/
  migrate [--apply] [--json]       convierte el formato anterior (sin --apply solo simula)
  diseno [--json]                  herramientas de diseno instaladas (impeccable, frontend-design, UI/UX Pro Max,
                                   Frontend-Design-Audit, shadcn/ui en el proyecto), PRODUCT.md y DESIGN.md
  hook session-start               uso interno de los hooks
Opcion comun: --root <dir> (por defecto, el directorio con .devteam/ mas cercano).`;

export async function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }, env = process.env) {
  const { pos, op, resto } = parsearArgs(argv);
  const [cmd, ...args] = pos;
  if (!cmd || cmd === 'help' || op.help) { io.out(AYUDA + '\n'); return cmd ? 0 : 1; }
  if (cmd === 'hook') return hook(args[0], io);
  if (cmd === 'diseno') {
    // No exige .devteam/: sirve tambien antes de /onboard o /kickoff.
    const dir = op.root ? path.resolve(op.root) : (buscarRaiz(env.DEVTEAM_ROOT || process.cwd()) || process.cwd());
    const d = buscarHerramientasDiseno(dir, { configDir: env.CLAUDE_CONFIG_DIR || undefined });
    if (op.json) { io.out(JSON.stringify(d, null, 2) + '\n'); return 0; }
    const fila = (nombre, x, detalle, instalar) => io.out(`${nombre.padEnd(22)} ${x.disponible ? `si (${x.origen}${x.version ? ` ${x.version}` : ''})${detalle ? `: ${detalle}` : ''}` : `no. Instalar: ${instalar}`}\n`);
    fila('impeccable', d.impeccable, d.impeccable.comando, '/plugin marketplace add pbakaus/impeccable; /plugin install impeccable@impeccable');
    fila('frontend-design', d.frontendDesign, d.frontendDesign.skill, '/plugin install frontend-design@claude-plugins-official');
    fila('UI/UX Pro Max', d.uiuxProMax, d.uiuxProMax.disponible ? (d.uiuxProMax.comando || 'falta Python 3 para su buscador') : '', '/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill; /plugin install ui-ux-pro-max@ui-ux-pro-max-skill (necesita Python 3)');
    fila('Frontend-Design-Audit', d.designAudit, d.designAudit.skill, '/plugin marketplace add mistyhx/frontend-design-audit; /plugin install frontend-design-audit@frontend-design-audit');
    fila('shadcn/ui', d.shadcn, d.shadcn.disponible ? `${d.shadcn.runner}${d.shadcn.mcp ? '; MCP en .mcp.json' : ''}` : '', 'es una decision del proyecto (React con Tailwind): se propone en /kickoff o /redesign y se inicia con npx shadcn@latest init; su MCP, opcional, con npx shadcn@latest mcp init --client claude');
    io.out(`PRODUCT.md: ${d.product ? 'si' : 'no'}  DESIGN.md: ${d.design ? 'si' : 'no'}\n`);
    return 0;
  }
  const root = op.root ? path.resolve(op.root) : buscarRaiz(env.DEVTEAM_ROOT || process.cwd());
  if (!root) { io.err('no hay .devteam/ en este directorio ni en los superiores: ejecuta /devteam:onboard\n'); return 2; }
  const json = (o) => io.out(JSON.stringify(o, null, 2) + '\n');
  const indexar = () => {
    const r = regenerarIndice(root);
    if (!r.ok) io.err(`aviso: no se regenero el indice: ${r.motivo}\n`);
    return r;
  };
  try {
    switch (cmd) {
      case 'new': {
        if (!args[0]) throw new Error('falta el slug');
        const r = nuevaTarea(root, args[0], op);
        indexar();
        io.out(`tarea creada: ${path.relative(root, r.spec)}\n`);
        return 0;
      }
      case 'set': {
        if (!args[0] || args.length < 2) throw new Error('uso: set <slug> clave=valor ...');
        const anterior = cargarTareas(root).find((t) => t.slug === args[0])?.data?.estado || '';
        const d = cambiarTarea(root, args[0], args.slice(1));
        indexar();
        io.out(`${args[0]}: estado ${d.estado}\n`);
        if (d.estado === 'cerrada' && anterior !== 'cerrada') {
          const r = comprobarTarea(root, args[0]);
          if (!r.ok) {
            io.out(`aviso: cerrada sin cumplir el minimo:\n${r.errores.map((e) => `- ${e}`).join('\n')}\n`);
            if (anotarCierreSinMinimo(root, args[0], anterior, r.errores)) io.out(`queda anotado en tasks/${args[0]}/log.md\n`);
          }
        }
        return 0;
      }
      case 'index': {
        const r = regenerarIndice(root);
        if (!r.ok) { io.err(r.motivo + '\n'); return 2; }
        io.out(`indice regenerado: ${r.total} tareas${r.sinCabecera.length ? `; sin cabecera: ${r.sinCabecera.join(', ')}` : ''}\n`);
        return 0;
      }
      case 'status': {
        const e = estadoProyecto(root);
        if (op.json) { json(e); return 0; }
        const c = e.cuenta;
        io.out(`${e.total} tareas: ${c.pendiente} pendientes, ${c['en-curso']} en curso, ${c.parcial} parciales, ${c.bloqueada} bloqueadas, ${c.cerrada} cerradas, ${c.abandonada} abandonadas\n`);
        if (e.formatoAnterior) io.out(`formato anterior: ${e.sinCabecera.length} specs sin cabecera${e.indiceAnterior ? ', indice en texto libre' : ''}\n`);
        for (const p of e.pendientes) io.out(`pendiente  ${p.slug} [${p.gravedad || '-'}, ${p.nivel || '-'}, ${p.dias ?? '?'} dias${p.revalidar ? ', revalidar' : ''}]${p.depende.length ? ` depende de ${p.depende.join(', ')}` : ''}\n`);
        for (const t of e.enCurso) io.out(`en curso   ${t.slug}\n`);
        for (const a of e.abiertas) io.out(`${a.estado.padEnd(10)} ${a.slug}: ${a.falta}\n`);
        for (const s of e.sprints) io.out(`sprint sin terminar: runs/${s.run} (hace ${s.dias ?? '?'} dias${s.reanudable ? '' : ', probablemente abandonado'})\n`);
        return 0;
      }
      case 'check': {
        if (!args[0]) throw new Error('falta el slug');
        const r = comprobarTarea(root, args[0]);
        if (r.ok) io.out(`${args[0]}: OK, se puede cerrar\n`);
        else io.out(`${args[0]}: NO se puede cerrar todavia\n${r.errores.map((e) => `- ${e}`).join('\n')}\n`);
        for (const a of r.avisos) io.out(`aviso: ${a}\n`);
        return r.ok ? 0 : 1;
      }
      case 'run': {
        if (args.length < 2 || !resto || !resto.length) throw new Error('uso: run <slug> <etiqueta> -- <comando>');
        return await ejecutar(root, args[0], args[1], resto.length === 1 ? resto[0] : resto.join(' '), io);
      }
      case 'begin': {
        if (!args[0]) throw new Error('falta el slug');
        cambiarTarea(root, args[0], ['estado=en-curso']);
        const marca = { session_id: env.CLAUDE_CODE_SESSION_ID || '', desde: new Date().toISOString() };
        fs.writeFileSync(path.join(dirTareas(root), args[0], '.activa'), JSON.stringify(marca));
        ignorarMarcas(root);
        indexar();
        io.out(`${args[0]}: en curso${marca.session_id ? '' : ' (sin session_id: el cierre no se vigilara por sesion)'}\n`);
        return 0;
      }
      case 'end': {
        if (!args[0]) throw new Error('falta el slug');
        indexar();
        const r = comprobarTarea(root, args[0]);
        if (!r.ok) { io.out(`${args[0]}: NO se puede cerrar todavia\n${r.errores.map((e) => `- ${e}`).join('\n')}\n`); return 1; }
        fs.rmSync(path.join(dirTareas(root), args[0], '.activa'), { force: true });
        io.out(`${args[0]}: cierre comprobado (${cargarTareas(root).find((t) => t.slug === args[0]).data.estado})\n`);
        for (const a of r.avisos) io.out(`aviso: ${a}\n`);
        return 0;
      }
      case 'lint': {
        const r = revisarProyecto(root);
        if (op.json) { json(r); return r.ok ? 0 : 1; }
        for (const e of r.errores) io.out(`error: ${e}\n`);
        for (const a of r.avisos) io.out(`aviso: ${a}\n`);
        if (r.ok && !r.avisos.length) io.out('sin observaciones\n');
        return r.ok ? 0 : 1;
      }
      case 'migrate': {
        const plan = planearMigracion(root);
        if (!plan.necesaria) { io.out('nada que migrar: el proyecto ya usa el formato estructurado\n'); return 0; }
        if (op.apply) {
          const r = aplicarMigracion(root, plan);
          io.out(`migrado: ${plan.acciones.length} tareas con cabecera; indice regenerado (${r.total} tareas)${plan.indiceAnterior ? '; el indice anterior queda en tasks/index-anterior.md' : ''}${plan.fichaNueva ? '; ficha con cabecera nueva' : ''}\n`);
          return 0;
        }
        if (op.json) { json({ ...plan, acciones: plan.acciones.map((a) => ({ tipo: a.tipo, slug: a.slug, estado: a.data.estado, falta: a.data.falta })) }); return 0; }
        const crear = plan.acciones.filter((a) => a.tipo === 'crear').length;
        io.out(`SIMULACRO (no se ha cambiado nada)\n`);
        io.out(`- ${plan.acciones.length - crear} spec.md recibirian cabecera; ${crear} tareas del indice sin carpeta se crearian con la fila original\n`);
        io.out(`- traduccion de estados:\n${Object.entries(plan.traducciones).sort((a, b) => b[1] - a[1]).map(([k, n]) => `    ${n} x ${k}`).join('\n')}\n`);
        if (plan.dudas.length) io.out(`- a revisar (${plan.dudas.length}):\n${plan.dudas.slice(0, 40).map((d) => `    ${d.slug}: ${d.motivo}`).join('\n')}\n`);
        if (plan.noInterpretadas.length) io.out(`- filas sin slug reconocible (quedan en index-anterior.md, no se pierden): ${plan.noInterpretadas.length}\n${plan.noInterpretadas.slice(0, 10).map((f) => `    ${f}`).join('\n')}\n`);
        if (plan.fichaNueva) io.out(`- la ficha recibiria cabecera: modo_consumo=${plan.fichaNueva.modo_consumo || '?'}; faltaria completar datos_prueba, prefijo_contenedores y hosts_produccion\n`);
        if (plan.fichaRef.length) io.out(`- la ficha moveria a .devteam/ref/, dejando un resumen y el puntero: ${plan.fichaRef.map((m) => `"${m.titulo}" (${m.lineas} lineas) -> ${m.destino}`).join('; ')}\n`);
        io.out('Para aplicarlo: devteam migrate --apply\n');
        return 0;
      }
      default:
        io.err(`subcomando desconocido: ${cmd}\n${AYUDA}\n`);
        return 2;
    }
  } catch (e) {
    io.err(`error: ${e.message}\n`);
    return 1;
  }
}

function esEjecucionDirecta() {
  try { return fs.realpathSync(process.argv[1] || '') === fs.realpathSync(rutaDeEsteScript()); } catch { return false; }
}

if (esEjecucionDirecta()) {
  // Si quien lee la salida cierra la tuberia (| head), terminar sin traza.
  process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(process.exitCode ?? 0); });
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { process.stderr.write(`${e?.stack || e}\n`); process.exitCode = 1; });
}
