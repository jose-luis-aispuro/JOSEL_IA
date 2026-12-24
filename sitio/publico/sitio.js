'use strict';
/* Conecta la página de JOSEL (web/app.js) con el servidor del sitio: hace las veces de window.claude. */
(() => {
  const error = (codigo, mensaje, extra) => Object.assign(new Error(mensaje || codigo), { code: codigo, mensaje, ...extra });
  async function api(metodo, ruta, datos) {
    let r; try { r = await fetch('/api/' + ruta, { method: metodo, headers: { 'X-Josel': '1', ...(datos ? { 'Content-Type': 'application/json' } : {}) }, body: datos && JSON.stringify(datos) }); } catch { throw error('red', 'No hay conexión con el servidor. Lo que escribiste sigue aquí; intenta de nuevo.'); }
    if (r.ok) return r.json();
    throw await rechazo(r);
  }
  async function rechazo(r) {
    const e = await r.json().catch(() => ({}));
    if (e.codigo === 'sesion') location.href = '/entrar'; if (e.codigo === 'cambiar') location.href = '/clave';
    return error(e.codigo || 'servidor', e.mensaje || 'El servidor no respondió bien. Intenta de nuevo.');
  }

  async function sample(mensajes, op) {
    let texto = '';
    try {
      const r = await fetch('/api/preguntar', { method: 'POST', signal: op.signal, headers: { 'X-Josel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ mensajes }) });
      if (!r.ok) throw await rechazo(r);
      const lector = r.body.pipeThrough(new TextDecoderStream()).getReader(); let resto = '';
      for (;;) {
        const { done, value } = await lector.read(); if (done) break;
        const l = (resto + value).split('\n'); resto = l.pop();
        for (const x of l) {
          const m = JSON.parse(x);
          if (m.texto) { texto += m.texto; op.onText({ text: texto }); }
          else if (m.reinicia) texto = '';
          else if (m.paso) op.onPaso(m.paso);
          else if (m.error) throw error(m.error.codigo, m.error.mensaje, { text: texto });
          else if (m.fin) return { text: texto, truncated: m.fin.cortada };
        }
      }
      throw error('red', 'Se cortó la conexión. Vuelve a intentarlo.', { text: texto });
    } catch (e) {
      if (op.signal.aborted) throw error('cancelled', '', { text: texto });
      throw e.code && e.mensaje !== undefined ? e : error('red', 'Hubo una falla de conexión. Tu pregunta sigue abajo; vuelve a intentarlo.', { text: texto });
    }
  }

  /* Colecciones: lectura al abrir, después de cada cambio propio y cada minuto en las compartidas. */
  const foto = l => ({ docs: l.map(x => ({ id: x.id, data: () => x })), metadata: { fromCache: false } });
  let nombres = {}, correcciones = null; const oyentes = {};
  async function leerCorrecciones() {
    const c = await (correcciones ||= api('GET', 'correcciones').finally(() => { correcciones = null; })); nombres = c.nombres;
    for (const k of ['propuestas', 'decisiones']) oyentes[k]?.(foto(c[k]));
  }
  setInterval(() => { if (!document.hidden && oyentes.decisiones) leerCorrecciones().catch(() => { }); }, 6e4);
  const privada = {
    orderBy: () => privada, limit: () => privada,
    onSnapshot(cb, mal) { api('GET', 'historial').then(l => cb(foto(l)), mal); },
    doc: id => ({ set: d => api('PUT', 'historial/' + id, d), delete: () => api('DELETE', 'historial/' + id) }),
  };
  const db = {
    collection: k => k.startsWith('data/users/') ? privada : { onSnapshot(cb, mal) { oyentes[k] = cb; leerCorrecciones().catch(mal); } },
    doc(ruta) {
      const [k, id] = ruta.split('/'), cambia = async d => { await api('PUT', k === 'propuestas' ? 'propuestas' : 'decisiones/' + id, d); await leerCorrecciones().catch(() => { }); };
      return { set: cambia, update: cambia };
    },
  };
  const yo = api('GET', 'yo');
  const user = { id: async () => (await yo).id, isOwner: async () => (await yo).admin, profiles: async ids => Object.fromEntries(ids.map(i => [i, { name: nombres[i] }])) };
  const partes = { sample, db, user };
  window.claude = { sitio: true, use: async k => partes[k] };

  yo.then(u => {
    const p = document.createElement('div'); p.id = 'cuenta-usuario';
    const a = (t, h) => Object.assign(document.createElement('a'), { textContent: t, href: h });
    const salir = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Salir', onclick: async () => { await api('POST', 'salir').catch(() => { }); location.href = '/entrar'; } });
    p.append(Object.assign(document.createElement('b'), { textContent: u.nombre }), ...(u.admin ? [a('Administrar', '/admin')] : []), a('Contraseña', '/clave'), salir);
    document.getElementById('riel').append(p);
  }).catch(() => { });
})();
