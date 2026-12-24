'use strict';
/* Sitio de JOSEL: páginas, acceso con usuario y contraseña, y servicios para la página y la administración. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const datos = require('./datos.js');
const chat = require('./chat.js');
const nucleo = require('../web/nucleo.js');

const PROD = process.env.NODE_ENV === 'production', WEB = path.join(__dirname, '../web'), PUB = path.join(__dirname, 'publico');
class Rechazo extends Error { constructor(estado, codigo, mensaje) { super(mensaje); Object.assign(this, { estado, codigo, mensaje }); } }
const no = (estado, mensaje, codigo = 'invalido') => { throw new Rechazo(estado, codigo, mensaje); };

/* ---------- Archivos ---------- */
const TIPO = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8' };
const archivos = {};
function poner(ruta, texto, publico) { const b = Buffer.from(texto); archivos[ruta] = { gz: zlib.gzipSync(b), b, publico, tipo: TIPO[ruta.split('.').pop()] || TIPO.html, etag: '"' + crypto.createHash('sha1').update(b).digest('base64url') + '"' }; }
const lee = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
const FICHAS = JSON.parse(lee(WEB, 'datos.json'));
poner('/', lee(WEB, 'index.html').replace('<script src="nucleo.js">', '<script src="sitio.js"></script>\n<script src="nucleo.js">'));
for (const f of ['app.js', 'nucleo.js', 'datos.json']) poner('/' + f, lee(WEB, f));
poner('/estilo.css', lee(WEB, 'estilo.css') + lee(PUB, 'sitio.css'), true);
poner('/sitio.js', lee(PUB, 'sitio.js'));
poner('/admin', lee(PUB, 'admin.html')); poner('/admin.js', lee(PUB, 'admin.js'));
for (const [r, f] of [['/entrar', 'entrar.html'], ['/clave', 'clave.html'], ['/acceso.js', 'acceso.js']]) poner(r, lee(PUB, f), true);

const VACIO = { precios: [], contratipos: [] };
function ponerPrecios() { const p = datos.ajuste('precios', VACIO); nucleo.cargar(FICHAS, p); poner('/precios.json', JSON.stringify(p)); }
const decisiones = () => datos.todos('SELECT * FROM decisiones').map(d => ({ id: d.id, ...JSON.parse(d.datos) }));
// Aprobadas que aún no están en aprendizaje-pymasa.md (ahí se anota la clave de cada una al registrarla)
const REGISTRADAS = FICHAS.find(x => x.t === 'd' && x.id === 'aprendizajes').md;
const sinRegistrar = () => decisiones().filter(d => d.estado === 'aprobado' && !d.ap && !REGISTRADAS.includes(d.id));
const refrescar = () => nucleo.ponerDecisiones(decisiones());

/* ---------- Peticiones ---------- */
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const galleta = rq => /(?:^|;\s*)josel=([\w-]+)/.exec(rq.headers.cookie || '')?.[1];
const ponerGalleta = (rs, t) => rs.setHeader('Set-Cookie', `josel=${t || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${t ? datos.DIAS * 86400 : 0}${PROD ? '; Secure' : ''}`);
function json(rs, x, estado = 200) { rs.writeHead(estado, { 'Content-Type': TIPO.json, 'Cache-Control': 'no-store' }); rs.end(JSON.stringify(x)); }
async function cuerpo(rq, max = 1e6) {
  const p = []; let n = 0;
  for await (const c of rq) { n += c.length; if (n > max) no(413, 'El contenido es demasiado grande.'); p.push(c); }
  let x; try { x = JSON.parse(Buffer.concat(p).toString() || '{}'); } catch { no(400, 'No se entendió la solicitud.'); }
  if (!x || typeof x !== 'object') no(400, 'No se entendió la solicitud.'); return x;
}
const texto = (x, max, falta) => { const t = typeof x === 'string' ? x.trim().slice(0, max) : ''; if (!t && falta) no(400, falta); return t; };
const ID = /^[\w-]{1,40}$/;

/* Freno a quien prueba contraseñas: por usuario y por dirección, en ventanas de 15 minutos. */
const intentos = new Map();
setInterval(() => { for (const [k, v] of intentos) if (v.vence < Date.now()) intentos.delete(k); }, 6e4).unref();
const pasado = (k, max) => { const v = intentos.get(k); return v && v.vence > Date.now() && v.n >= max; };
const sumar = k => { const v = intentos.get(k); if (v && v.vence > Date.now()) v.n++; else intentos.set(k, { n: 1, vence: Date.now() + 9e5 }); };
const FALSA = '00'.repeat(16) + ':' + '00'.repeat(32);

async function entrar(rq, rs) {
  const b = await cuerpo(rq, 5000), usuario = texto(b.usuario, 60).toLowerCase(), clave = String(b.clave || '').slice(0, 200);
  const ip = String(rq.headers['x-forwarded-for'] || rq.socket.remoteAddress).split(',')[0].trim(), ku = 'u:' + usuario, ki = 'i:' + ip;
  if (pasado(ku, 10) || pasado(ki, 40)) no(429, 'Demasiados intentos. Espera 15 minutos.');
  sumar(ku); sumar(ki); // se cuenta antes de comprobar, para que varios intentos a la vez no se salten el freno
  const u = datos.uno('SELECT * FROM usuarios WHERE usuario = ?', usuario), bien = await datos.coincide(clave, u?.clave || FALSA);
  if (!u || !bien || !u.activo) no(401, 'Usuario o contraseña incorrectos.');
  intentos.delete(ku); ponerGalleta(rs, datos.abrirSesion(u.id)); json(rs, { cambiar: !!u.cambiar });
}

async function cambiarClave(rq, rs, u) {
  const b = await cuerpo(rq, 5000), nueva = String(b.nueva || ''), k = 'c:' + u.id;
  if (pasado(k, 10)) no(429, 'Demasiados intentos. Espera 15 minutos.'); sumar(k);
  if (!await datos.coincide(String(b.actual || '').slice(0, 200), u.clave)) no(400, 'La contraseña actual no es correcta.');
  if (nueva.length < 10 || nueva.length > 200) no(400, 'Usa una contraseña de al menos 10 caracteres.');
  if (nueva === b.actual) no(400, 'La contraseña nueva debe ser distinta.');
  await datos.ponerClave(u.id, nueva, 0); intentos.delete(k); ponerGalleta(rs, datos.abrirSesion(u.id)); json(rs, { bien: true });
}

/* ---------- Chat ---------- */
const ocupados = new Set();
async function preguntar(rq, rs, u) {
  const b = await cuerpo(rq), ms = Array.isArray(b.mensajes) ? b.mensajes : [];
  if (!ms.length || ms.length > 13 || ms[0]?.role !== 'user' || ms.at(-1)?.role !== 'user' || !ms.every(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim())) no(400, 'No se entendió la consulta.');
  if (ms.at(-1).content.length > 12000 || ms.reduce((n, m) => n + m.content.length, 0) > 2e5) no(413, 'La consulta es demasiado larga. Empieza una nueva.');
  if (ocupados.has(u.id)) no(429, 'Ya tienes una consulta en curso. Espera a que termine.', 'ocupado');
  ocupados.add(u.id);
  const corte = new AbortController(); rs.on('close', () => corte.abort());
  rs.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  const enviar = x => { if (!rs.writableEnded && !rs.destroyed) rs.write(JSON.stringify(x) + '\n'); };
  const late = setInterval(() => enviar({}), 15000); // mantiene viva la conexión mientras Claude piensa
  try { enviar({ fin: await chat.responder({ usuario: u, mensajes: ms, enviar, senal: corte.signal }) }); }
  catch (e) { const t = chat.traducir(e); if (!e.mensaje) console.error(e); enviar({ error: { codigo: t.codigo, mensaje: t.mensaje } }); }
  finally { clearInterval(late); ocupados.delete(u.id); rs.end(); }
}

/* ---------- Historial y correcciones ---------- */
const partes = d => ({ tema: texto(d.tema, 160, 'Falta el producto o tema.'), bien: texto(d.bien, 3000, 'Falta lo correcto.'), dijo: texto(d.dijo, 3000), cuando: texto(d.cuando, 600), sust: texto(d.sust, 600) });
const propuestas = () => datos.todos('SELECT * FROM propuestas').map(p => ({ id: p.uid, items: JSON.parse(p.items) }));
const API = {
  'GET /api/yo': (rq, rs, u) => json(rs, { id: u.id, nombre: u.nombre, admin: !!u.admin }),
  'POST /api/salir': (rq, rs) => { datos.cerrarSesion(galleta(rq)); ponerGalleta(rs, ''); json(rs, {}); },
  'POST /api/clave': cambiarClave,
  'POST /api/preguntar': preguntar,
  'GET /api/historial': (rq, rs, u) => json(rs, datos.todos('SELECT id, datos FROM historial WHERE uid = ? ORDER BY ts DESC LIMIT 60', u.id).map(h => ({ id: h.id, ...JSON.parse(h.datos) }))),
  'PUT /api/historial/:': async (rq, rs, u, id) => {
    const b = await cuerpo(rq), ms = Array.isArray(b.msgs) ? b.msgs.slice(0, 400).map(m => ({ role: m?.role === 'user' ? 'user' : 'assistant', content: String(m?.content ?? ''), ...(m?.corte ? { corte: String(m.corte).slice(0, 200) } : {}) })) : no(400, 'No se entendió la consulta.');
    datos.hacer('INSERT INTO historial VALUES (?, ?, ?, ?) ON CONFLICT (uid, id) DO UPDATE SET ts = excluded.ts, datos = excluded.datos', u.id, id, Date.now(), JSON.stringify({ titulo: texto(b.titulo, 80) || 'Consulta', ts: Date.now(), msgs: ms }));
    datos.hacer('DELETE FROM historial WHERE uid = ? AND id NOT IN (SELECT id FROM historial WHERE uid = ? ORDER BY ts DESC LIMIT 200)', u.id, u.id); json(rs, {});
  },
  'DELETE /api/historial/:': (rq, rs, u, id) => { datos.hacer('DELETE FROM historial WHERE uid = ? AND id = ?', u.id, id); json(rs, {}); },
  'GET /api/correcciones': (rq, rs) => json(rs, { propuestas: propuestas(), decisiones: decisiones(), nombres: Object.fromEntries(datos.todos('SELECT id, nombre FROM usuarios').map(x => [x.id, x.nombre])) }),
  'PUT /api/propuestas': async (rq, rs, u) => {
    const b = await cuerpo(rq), items = (Array.isArray(b.items) ? b.items : no(400, 'No se entendió la corrección.')).slice(-100).map(i => ({ id: ID.test(i?.id) ? i.id : no(400, 'No se entendió la corrección.'), fecha: Number(i.fecha) || Date.now(), ...partes(i) }));
    const ajenas = new Set(propuestas().filter(p => p.id !== u.id).flatMap(p => p.items.map(i => i.id))); if (items.some(i => ajenas.has(i.id))) no(409, 'Esa corrección ya existe.');
    datos.hacer('INSERT INTO propuestas VALUES (?, ?) ON CONFLICT (uid) DO UPDATE SET items = excluded.items', u.id, JSON.stringify(items)); json(rs, {});
  },
};
/* ---------- Administración ---------- */
const temporal = () => { const A = 'abcdefghjkmnpqrstuvwxyz23456789', g = () => Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); return [g(), g(), g()].join('-'); };
const monto = (x, vacio) => { if (vacio && (x === null || x === '')) return null; const n = Number(x); if (x === '' || x === null || !(n >= 0 && n <= 100000)) no(400, 'Escribe una cantidad válida en dólares.'); return n; };
function limpiarPrecios(b) {
  const lista = (l, campos, falta) => (Array.isArray(l) ? l : no(400, falta)).map((x, i) => { if (!x || !x.c || !x.n) no(400, `${falta} Revisa el renglón ${i + 1}.`); return Object.fromEntries(campos.filter(k => x[k] != null && ['string', 'number', 'boolean'].includes(typeof x[k])).map(k => [k, x[k]])); });
  const precios = lista(b.precios, ['c', 's', 'n', 'v', 'q', 'u', 'p', 'iva', 'l', 'vig', 'nota'], 'El archivo no trae la lista de precios como se esperaba.'), contratipos = lista(b.contratipos, ['c', 'n', 'm', 'p', 'niv', 'nota'], 'El archivo no trae la lista de contratipos como se esperaba.');
  const malo = precios.find(x => typeof x.p !== 'number' || !(x.p > 0)); if (malo) no(400, 'Hay un precio que no es un número: ' + malo.c + ' ' + malo.n);
  for (const x of [...precios, ...contratipos]) x.c = String(x.c);
  return { actualizado: texto(b.actualizado, 40), precios, contratipos };
}
const ADMIN = {
  'PUT /api/decisiones/:': async (rq, rs, u, id) => {
    const b = await cuerpo(rq), previa = datos.uno('SELECT datos FROM decisiones WHERE id = ?', id), d = { ...(previa ? JSON.parse(previa.datos) : {}), ...b };
    if (!['aprobado', 'rechazado'].includes(d.estado)) no(400, 'No se entendió la decisión.');
    const x = { estado: d.estado, ...partes(d), de: ID.test(d.de) ? d.de : u.id, fecha: Number(d.fecha) || Date.now(), resuelto: Date.now(), ...(/^AP-\d+$/.test(d.ap) ? { ap: d.ap } : {}) };
    datos.hacer('INSERT INTO decisiones VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET datos = excluded.datos', id, JSON.stringify(x)); refrescar(); json(rs, {});
  },
  'GET /api/admin': (rq, rs, u) => {
    const p = datos.ajuste('precios', VACIO), uso = Object.fromEntries(datos.todos('SELECT uid, total(usd) usd, count(DISTINCT consulta) n FROM uso WHERE ts >= ? GROUP BY uid', datos.mes()).map(x => [x.uid, x]));
    json(rs, { yo: u.id, conectado: !!process.env.ANTHROPIC_API_KEY, gasto: datos.gasto(), limite: datos.ajuste('limite', 50), modelo: datos.ajuste('modelo', chat.MODELO), modelos: chat.MODELOS,
      precios: { actualizado: p.actualizado || '', precios: p.precios.length, contratipos: p.contratipos.length },
      aprobadas: sinRegistrar().length,
      usuarios: datos.todos('SELECT id, usuario, nombre, admin, activo, cambiar, limite FROM usuarios ORDER BY activo DESC, nombre').map(x => ({ ...x, usd: uso[x.id]?.usd || 0, consultas: uso[x.id]?.n || 0 })) });
  },
  'POST /api/admin/usuarios': async (rq, rs) => {
    const b = await cuerpo(rq), usuario = texto(b.usuario, 60).toLowerCase(), nombre = texto(b.nombre, 80, 'Escribe el nombre.');
    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(usuario)) no(400, 'El usuario lleva de 3 a 40 letras sin acentos, números, punto o guion.');
    if (datos.uno('SELECT 1 FROM usuarios WHERE usuario = ?', usuario)) no(409, 'Ese usuario ya existe.');
    const clave = temporal(); await datos.crearUsuario({ usuario, nombre, admin: b.admin === true, clave, limite: monto(b.limite ?? null, true) }); json(rs, { usuario, clave });
  },
  'PUT /api/admin/usuarios/:': async (rq, rs, yo, id) => {
    const b = await cuerpo(rq), u = datos.uno('SELECT * FROM usuarios WHERE id = ?', id) || no(404, 'Ese usuario ya no existe.');
    if (id === yo.id && (b.activo === false || b.admin === false)) no(400, 'No puedes quitarte el acceso a ti mismo.');
    if ('limite' in b) datos.hacer('UPDATE usuarios SET limite = ? WHERE id = ?', monto(b.limite, true), id);
    if ('admin' in b) datos.hacer('UPDATE usuarios SET admin = ? WHERE id = ?', b.admin ? 1 : 0, id);
    if ('activo' in b) { datos.hacer('UPDATE usuarios SET activo = ? WHERE id = ?', b.activo ? 1 : 0, id); if (!b.activo) datos.cerrarTodas(id); }
    if (b.restablecer) { const clave = temporal(); await datos.ponerClave(id, clave, 1); return json(rs, { usuario: u.usuario, clave }); }
    json(rs, {});
  },
  'PUT /api/admin/ajustes': async (rq, rs) => {
    const b = await cuerpo(rq), limite = 'limite' in b ? monto(b.limite) : null; if ('modelo' in b && !chat.MODELOS[b.modelo]) no(400, 'Modelo no disponible.');
    if ('limite' in b) datos.ajustar('limite', limite); if ('modelo' in b) datos.ajustar('modelo', b.modelo); json(rs, {});
  },
  'PUT /api/admin/precios': async (rq, rs) => { const p = limpiarPrecios(await cuerpo(rq, 5e6)); datos.ajustar('precios', p); ponerPrecios(); json(rs, { precios: p.precios.length, contratipos: p.contratipos.length }); },
  'GET /api/admin/aprobadas': (rq, rs) => { // para registrarlas en aprendizaje-pymasa.md: sin nombres de personas
    const t = sinRegistrar().map(d => `## ${d.tema}\n- Lo correcto: ${d.bien}` + (d.dijo ? `\n- Respuesta anterior: ${d.dijo}` : '') + (d.cuando ? `\n- Cuándo aplica: ${d.cuando}` : '') + (d.sust ? `\n- Sustento: ${d.sust}` : '') + `\n- Clave en el sitio: ${d.id}`).join('\n\n');
    rs.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename="correcciones-aprobadas.md"', 'Cache-Control': 'no-store' }); rs.end('# Aprendizaje Pymasa: correcciones aprobadas en el sitio\n\n' + t + '\n');
  },
};

async function atender(rq, rs) {
  const ruta = new URL(rq.url, 'http://x').pathname;
  for (const [k, v] of Object.entries({ 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Robots-Tag': 'noindex', ...(PROD ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}) })) rs.setHeader(k, v);
  if (ruta === '/salud') { datos.uno('SELECT 1'); return json(rs, { bien: true }); }
  if (ruta.startsWith('/api/')) {
    // Este encabezado no lo puede mandar otro sitio en nombre del usuario.
    if (rq.method !== 'GET' && rq.headers['x-josel'] !== '1') no(403, 'Solicitud no permitida.');
    if (rq.method === 'POST' && ruta === '/api/entrar') return entrar(rq, rs);
    const u = datos.deSesion(galleta(rq)); if (!u) no(401, 'Tu sesión venció. Vuelve a entrar.', 'sesion');
    if (u.cambiar && !['/api/clave', '/api/salir'].includes(ruta)) no(403, 'Primero cambia tu contraseña temporal.', 'cambiar');
    const m = /^(\/api\/(?:admin\/)?\w+)\/([\w-]{1,40})$/.exec(ruta), k = rq.method + ' ', con = m && k + m[1] + '/:';
    const fijo = k + ruta, buscar = t => Object.hasOwn(t, fijo) ? [t[fijo]] : con && Object.hasOwn(t, con) ? [t[con], m[2]] : null;
    let f = buscar(API); if (!f && (f = buscar(ADMIN)) && !u.admin) no(403, 'Solo el administrador puede hacer eso.');
    if (!f) no(404, 'No existe.'); return f[0](rq, rs, u, f[1]);
  }
  if (!['GET', 'HEAD'].includes(rq.method)) no(405, 'No permitido.');
  const a = Object.hasOwn(archivos, ruta) ? archivos[ruta] : null;
  if (!a || !a.publico) {
    const u = datos.deSesion(galleta(rq)), ir = !u ? '/entrar' : u.cambiar ? '/clave' : !a || (ruta.startsWith('/admin') && !u.admin) ? '/' : null;
    if (ir) { if (ruta.includes('.')) no(u ? 404 : 401, 'No disponible.'); rs.writeHead(302, { Location: ir, 'Cache-Control': 'no-store' }); return rs.end(); }
  }
  rs.setHeader('Cache-Control', 'private, no-cache'); rs.setHeader('ETag', a.etag); rs.setHeader('Vary', 'Accept-Encoding');
  if (rq.headers['if-none-match']?.replace(/^W\//, '') === a.etag) { rs.writeHead(304); return rs.end(); }
  const gz = /\bgzip\b/.test(rq.headers['accept-encoding'] || ''), b = gz ? a.gz : a.b;
  rs.writeHead(200, { 'Content-Type': a.tipo, 'Content-Length': b.length, ...(gz ? { 'Content-Encoding': 'gzip' } : {}) }); rs.end(rq.method === 'HEAD' ? undefined : b);
}

const servidor = http.createServer((rq, rs) => atender(rq, rs).catch(e => {
  if (!(e instanceof Rechazo)) console.error(e);
  if (rs.headersSent) return rs.end();
  if (e.estado === 413) rs.setHeader('Connection', 'close');
  json(rs, { codigo: e.codigo || 'error', mensaje: e instanceof Rechazo ? e.mensaje : 'Algo falló en el servidor. Intenta de nuevo.' }, e.estado || 500);
}));
async function iniciar(puerto = process.env.PORT || 3000) {
  await datos.prepararAdmin(); ponerPrecios(); refrescar();
  if (!process.env.ANTHROPIC_API_KEY) console.error('Falta ANTHROPIC_API_KEY: el chat no funcionará hasta agregarla.');
  await new Promise(r => servidor.listen(puerto, '0.0.0.0', r)); console.log('JOSEL listo en el puerto ' + servidor.address().port); return servidor;
}
process.on('SIGTERM', () => { servidor.close(() => process.exit(0)); setTimeout(() => process.exit(0), 8000).unref(); });
if (require.main === module) iniciar();
module.exports = { iniciar };
