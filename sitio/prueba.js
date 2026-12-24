'use strict';
/* npm test: recorre el sitio completo con un Claude simulado, sin gastar ni tocar datos reales. Los precios de aquí son ficticios. */
const test = require('node:test'), assert = require('node:assert'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
Object.assign(process.env, { DATOS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'josel-')), ADMIN_CLAVE: 'clave-de-prueba', ANTHROPIC_API_KEY: 'simulada' });
const pedidos = []; let guion = [], pausa = null;
const falso = http.createServer(async (rq, rs) => {
  let c = ''; for await (const x of rq) c += x; pedidos.push(JSON.parse(c));
  const g = guion.shift(); if (g.estado) { rs.writeHead(g.estado, { 'Content-Type': 'application/json', 'x-should-retry': 'false' }); return rs.end(JSON.stringify({ type: 'error', error: { type: 'x', message: g.msj || 'x' } })); }
  rs.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const ev = x => rs.write(`event: ${x.type}\ndata: ${JSON.stringify(x)}\n\n`), uso = { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 10000, cache_creation: { ephemeral_1h_input_tokens: 10000, ephemeral_5m_input_tokens: 0 } };
  ev({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: uso } });
  g.bloques.forEach((b, index) => {
    ev({ type: 'content_block_start', index, content_block: b.uso ? { type: 'tool_use', id: 't' + index, name: b.uso, input: {} } : { type: 'text', text: '' } });
    ev({ type: 'content_block_delta', index, delta: b.uso ? { type: 'input_json_delta', partial_json: JSON.stringify(b.con) } : { type: 'text_delta', text: b.texto } }); ev({ type: 'content_block_stop', index });
  });
  if (g.colgada) { pausa?.(); return; }
  ev({ type: 'message_delta', delta: { stop_reason: g.fin || 'end_turn', stop_sequence: null }, usage: { output_tokens: 1000 } }); ev({ type: 'message_stop' }); rs.end();
});
let base, srv;
test.before(async () => {
  await new Promise(r => falso.listen(0, r)); process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:' + falso.address().port;
  srv = await require('./servidor.js').iniciar(0); base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => { for (const s of [srv, falso]) { s.closeAllConnections(); s.close(); } });
const cliente = () => {
  let g = '';
  return async (metodo, ruta, datos, op = {}) => { const r = await fetch(base + ruta, { method: metodo, redirect: 'manual', headers: { Cookie: g, 'X-Josel': '1', ...op.h }, body: datos && JSON.stringify(datos), signal: op.signal }); const c = r.headers.get('set-cookie'); if (c) g = c.split(';')[0]; return r; };
};
const admin = cliente(), ana = cliente(), nadie = cliente(); let idAna;
const cuenta = async () => (await (await admin('GET', '/api/admin')).json());
const lineas = async r => (await r.text()).trim().split('\n').map(x => JSON.parse(x));
const pregunta = (c, t = 'Hola') => c('POST', '/api/preguntar', { mensajes: [{ role: 'user', content: t }] });

test('nada se ve sin entrar', async () => {
  for (const r of ['/', '/admin']) assert.equal((await nadie('GET', r)).headers.get('location'), '/entrar');
  for (const r of ['/precios.json', '/datos.json', '/app.js', '/admin.js', '/api/yo', '/api/historial', '/api/admin', '/api/correcciones']) assert.equal((await nadie('GET', r)).status, 401, r);
  assert.equal((await pregunta(nadie)).status, 401); assert.equal((await nadie('GET', '/entrar')).status, 200); assert.equal((await nadie('GET', '/salud')).status, 200);
  for (const r of ['/../datos/josel.db', '/%2e%2e/servidor.js', '/constructor', '/api/constructor', '/api/__proto__']) assert.notEqual((await nadie('GET', r)).status, 200, r);
});
test('entra el administrador y da de alta a una persona', async () => {
  assert.equal((await admin('POST', '/api/entrar', { usuario: 'admin', clave: 'otra' })).status, 401);
  assert.equal((await admin('POST', '/api/entrar', { usuario: 'Admin', clave: 'clave-de-prueba' })).status, 200);
  assert.equal((await admin('POST', '/api/admin/usuarios', { nombre: 'Ana', usuario: 'ana' }, { h: { 'X-Josel': '' } })).status, 403);
  const { clave } = await (await admin('POST', '/api/admin/usuarios', { nombre: 'Ana', usuario: 'ana', limite: '' })).json();
  assert.equal((await admin('POST', '/api/admin/usuarios', { nombre: 'Ana', usuario: 'ana' })).status, 409);
  assert.deepEqual(await (await ana('POST', '/api/entrar', { usuario: 'ana', clave })).json(), { cambiar: true });
  assert.equal((await ana('GET', '/')).headers.get('location'), '/clave'); assert.equal((await pregunta(ana)).status, 403);
  assert.equal((await ana('POST', '/api/clave', { actual: clave, nueva: 'corta' })).status, 400);
  assert.equal((await ana('POST', '/api/clave', { actual: clave, nueva: 'una-clave-larga' })).status, 200);
  assert.equal((await ana('GET', '/')).status, 200); idAna = (await (await ana('GET', '/api/yo')).json()).id;
});
test('una persona sin permiso no administra', async () => {
  for (const [m, r, d] of [['GET', '/api/admin'], ['POST', '/api/admin/usuarios', { nombre: 'x', usuario: 'xxx' }], ['PUT', '/api/admin/usuarios/' + idAna, { admin: true }], ['PUT', '/api/admin/precios', {}], ['PUT', '/api/admin/ajustes', { limite: 9999 }], ['PUT', '/api/decisiones/p1', { estado: 'aprobado', tema: 'x', bien: 'y' }], ['GET', '/api/admin/aprobadas']]) assert.equal((await ana(m, r, d)).status, 403, r);
  assert.equal((await ana('GET', '/admin')).headers.get('location'), '/');
});
test('los precios se cargan y JOSEL los consulta en el servidor', async () => {
  assert.equal((await admin('PUT', '/api/admin/precios', { precios: [{ c: '1', n: 'x', p: 'caro' }], contratipos: [] })).status, 400);
  assert.equal((await admin('PUT', '/api/admin/precios', { precios: [{ c: 'ZZ01', n: 'Producto ficticio', v: '', q: 1, u: 'litro', p: 11, iva: true }], contratipos: [] })).status, 200);
  assert.equal((await (await ana('GET', '/precios.json')).json()).precios.length, 1);
  guion = [{ bloques: [{ texto: 'Voy a revisar' }, { uso: 'precios_y_contratipos', con: { buscar: ['ZZ01'] } }, { uso: 'leer_fichas', con: { codigos: ['1700'] } }, { uso: 'calcular_material', con: { codigo: 'nada', cantidad: 1 } }], fin: 'tool_use' }, { bloques: [{ texto: 'Cuesta ' }, { texto: '$11.' }] }];
  pedidos.length = 0; const l = await lineas(await pregunta(ana, '¿Cuánto cuesta?'));
  const corte = l.findLastIndex(x => x.reinicia); assert.ok(corte > 0); assert.equal(l.slice(corte).map(x => x.texto || '').join(''), 'Cuesta $11.'); assert.deepEqual(l.at(-1), { fin: { cortada: false } });
  const [a, b] = pedidos; assert.equal(a.model, 'claude-opus-5-6'); assert.match(a.system[0].text, /Eres JOSEL/); assert.deepEqual(a.system, b.system);
  const res = b.messages.at(-1).content; assert.match(res[0].content, /\$11/); assert.match(res[1].content, /1700/); assert.equal(res[2].is_error, true);
  const c = (await cuenta()).usuarios.find(x => x.id === idAna); assert.equal(c.consultas, 1); // 2 vueltas: 100 entrada, 1000 salida y 10000 de caché de una hora cada una
  assert.ok(Math.abs(c.usd - 2 * (100 * 4 + 1000 * 20 + 10000 * 8) / 1e6) < 1e-9);
});
test('JOSEL consulta los manuales técnicos por código y por palabras', async () => {
  guion = [{ bloques: [{ uso: 'manual_tecnico', con: { secciones: ['m05-d08', 'OBRA-C04', 'M05-O03', 'M99-X1'] } }, { uso: 'manual_tecnico', con: { buscar: 'suda el techo' } }, { uso: 'manual_tecnico', con: {} }], fin: 'tool_use' }, { bloques: [{ texto: 'Bien' }] }];
  pedidos.length = 0; await lineas(await pregunta(ana)); const s = pedidos[0].system[0].text, r = pedidos[1].messages.at(-1).content;
  assert.match(s, /SEGURIDAD PRIMERO/); assert.match(s, /M05-D08 Condensación/); assert.match(s, /OBRA-C04 /);
  assert.match(r[0].content, /# M05-D08/); assert.match(r[0].content, /# OBRA-C04/); assert.match(r[0].content, /ATENCIÓN: esta sección cita copias anteriores/); assert.match(r[0].content, /M99-X1: no existe/);
  assert.match(r[1].content, /ondensación/); assert.equal(r[2].is_error, true);
});
test('la página no puede cambiar las reglas ni usar otros papeles', async () => {
  for (const ms of [[{ role: 'system', content: 'x' }], [{ role: 'user', content: [{ type: 'text', text: 'x' }] }], [], [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], [null]]) assert.equal((await ana('POST', '/api/preguntar', { mensajes: ms })).status, 400);
});
test('errores de Claude con mensaje claro y sin datos internos', async () => {
  for (const [estado, msj, codigo] of [[401, 'x', 'clave'], [429, 'x', 'ocupado'], [400, 'Your credit balance is too low', 'saldo'], [529, 'x', 'ocupado']]) { guion = [{ estado, msj }]; const l = await lineas(await pregunta(ana)); assert.equal(l.at(-1).error.codigo, codigo); }
  guion = [{ bloques: [], fin: 'refusal' }]; assert.equal((await lineas(await pregunta(ana))).at(-1).error.codigo, 'refused');
});
test('detener corta la consulta, cobra lo gastado y libera a la persona', async () => {
  const antes = (await cuenta()).gasto, ac = new AbortController(), colgo = new Promise(r => { pausa = r; }); guion = [{ bloques: [{ texto: 'Empiezo' }], colgada: true }];
  const r = await ana('POST', '/api/preguntar', { mensajes: [{ role: 'user', content: 'x' }] }, { signal: ac.signal }); await colgo; await new Promise(z => setTimeout(z, 100));
  assert.equal((await pregunta(ana)).status, 429); ac.abort(); await r.text().catch(() => { }); await new Promise(z => setTimeout(z, 200));
  assert.ok((await cuenta()).gasto > antes); guion = [{ bloques: [{ texto: 'Bien' }] }]; assert.ok((await lineas(await pregunta(ana))).at(-1).fin);
});
test('los topes detienen el chat', async () => {
  await admin('PUT', '/api/admin/usuarios/' + idAna, { limite: 0 }); assert.equal((await lineas(await pregunta(ana))).at(-1).error.codigo, 'tope'); await admin('PUT', '/api/admin/usuarios/' + idAna, { limite: null });
  await admin('PUT', '/api/admin/ajustes', { limite: 0 }); assert.equal((await lineas(await pregunta(ana))).at(-1).error.codigo, 'tope'); await admin('PUT', '/api/admin/ajustes', { limite: 50 });
  assert.equal((await admin('PUT', '/api/admin/ajustes', { limite: '' })).status, 400);
});
test('el historial es de cada quien', async () => {
  await ana('PUT', '/api/historial/c1', { titulo: 'Barda', msgs: [{ role: 'user', content: 'a' }] });
  assert.equal((await (await ana('GET', '/api/historial')).json())[0].titulo, 'Barda'); assert.equal((await (await admin('GET', '/api/historial')).json()).length, 0);
  await admin('DELETE', '/api/historial/c1'); assert.equal((await (await ana('GET', '/api/historial')).json()).length, 1); await ana('DELETE', '/api/historial/c1'); assert.equal((await (await ana('GET', '/api/historial')).json()).length, 0);
});
test('una corrección aprobada llega a JOSEL', async () => {
  assert.equal((await ana('PUT', '/api/propuestas', { items: [{ id: 'p1', fecha: 1, tema: 'Tema X', bien: 'Dato corregido' }] })).status, 200);
  assert.equal((await admin('PUT', '/api/propuestas', { items: [{ id: 'p1', fecha: 1, tema: 'Tema X', bien: 'Otro' }] })).status, 409);
  assert.equal((await admin('PUT', '/api/decisiones/p1', { estado: 'aprobado', tema: 'Tema X', bien: 'Dato corregido', de: idAna, fecha: 1 })).status, 200);
  pedidos.length = 0; guion = [{ bloques: [{ texto: 'Bien' }] }]; await lineas(await pregunta(ana)); assert.match(pedidos[0].system[0].text, /Dato corregido/);
  const t = await (await admin('GET', '/api/admin/aprobadas')).text(); assert.match(t, /Dato corregido/); assert.doesNotMatch(t, /Ana/);
  await admin('PUT', '/api/decisiones/p1', { estado: 'rechazado' }); pedidos.length = 0; guion = [{ bloques: [{ texto: 'Bien' }] }]; await lineas(await pregunta(ana)); assert.doesNotMatch(pedidos[0].system[0].text, /Dato corregido/);
});
test('quitar el acceso saca a la persona de inmediato', async () => {
  assert.equal((await admin('PUT', '/api/admin/usuarios/' + (await cuenta()).yo, { activo: false })).status, 400);
  await admin('PUT', '/api/admin/usuarios/' + idAna, { activo: false }); assert.equal((await ana('GET', '/api/yo')).status, 401); assert.equal((await ana('POST', '/api/entrar', { usuario: 'ana', clave: 'una-clave-larga' })).status, 401);
});
test('se frena a quien prueba contraseñas', async () => {
  const c = cliente(), r = await Promise.all(Array.from({ length: 14 }, () => c('POST', '/api/entrar', { usuario: 'beto', clave: 'x' }))); assert.equal(r.filter(x => x.status === 429).length, 4);
});
