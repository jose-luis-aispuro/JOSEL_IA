'use strict';
const $ = i => document.getElementById(i), el = (t, p = {}, ...h) => { const e = Object.assign(document.createElement(t), p); e.append(...h.filter(x => x != null)); return e; };
const usd = x => 'US$' + x.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function api(metodo, ruta, datos) {
  const r = await fetch('/api/admin' + ruta, { method: metodo, headers: { 'X-Josel': '1', 'Content-Type': 'application/json' }, body: datos && (typeof datos === 'string' ? datos : JSON.stringify(datos)) }).catch(() => { throw new Error('No hay conexión con el servidor.'); });
  const x = await r.json().catch(() => ({})); if (x.codigo === 'sesion') location.href = '/entrar'; if (!r.ok) throw new Error(x.mensaje || 'El servidor no respondió bien.'); return x;
}
const intenta = async f => { $('error').textContent = ''; try { return await f(); } catch (e) { $('error').textContent = e.message; $('error').scrollIntoView({ block: 'nearest' }); } };
const muestraClave = x => { if (x?.clave) $('clave').replaceChildren(el('div', { className: 'nueva-clave' }, 'Contraseña temporal de ' + x.usuario + ': ', el('code', { textContent: x.clave }), el('br'), 'Cópiala ahora y dásela en persona o por un medio privado. No se vuelve a mostrar.')); };
const boton = (t, seguro, f) => { const b = el('button', { type: 'button', textContent: t, onclick: () => { if (seguro && !b.dataset.ok) { b.dataset.ok = 1; b.textContent = '¿Seguro?'; setTimeout(() => { delete b.dataset.ok; b.textContent = t; }, 3000); return; } intenta(async () => { muestraClave(await f()); await cargar(); }); } }); return b; };
async function cargar() {
  const d = await api('GET', '');
  if (!d.conectado) $('error').textContent = 'Falta la clave de la API de Claude (ANTHROPIC_API_KEY) en el alojamiento. El chat no funcionará hasta agregarla.';
  $('gasto').textContent = usd(d.gasto) + ' de ' + usd(d.limite); $('barra').value = d.limite ? Math.min(1, d.gasto / d.limite) : 1;
  if (document.activeElement !== $('limite')) $('limite').value = d.limite;
  $('modelo').replaceChildren(...Object.entries(d.modelos).map(([value, textContent]) => el('option', { value, textContent, selected: value === d.modelo })));
  $('hayprecios').textContent = d.precios.precios ? `Hay ${d.precios.precios} precios y ${d.precios.contratipos} contratipos cargados. Para actualizarlos, elige el archivo precios.json nuevo: reemplaza todo lo anterior.` : 'Todavía no hay precios cargados. Elige el archivo precios.json. Solo lo verá quien entre con su usuario.';
  $('aprob').textContent = d.aprobadas ? `Hay ${d.aprobadas} sin registrar en el conocimiento base. JOSEL ya las usa; descárgalas y envíaselas a Claude Code para que queden en el repositorio.` : 'No hay correcciones pendientes de registrar en el conocimiento base.';
  $('personas').replaceChildren(...d.usuarios.map(u => el('div', { className: 'persona' + (u.activo ? '' : ' fuera') },
    el('div', {}, el('strong', { textContent: u.nombre }), el('small', { textContent: u.usuario + (u.admin ? ', administrador' : '') + (u.activo ? u.cambiar ? ', contraseña temporal sin cambiar' : '' : ', sin acceso') })),
    el('div', {}, u.consultas + (u.consultas === 1 ? ' consulta, ' : ' consultas, ') + usd(u.usd), el('small', { textContent: u.limite == null ? 'Sin tope propio' : 'Tope propio de ' + usd(u.limite) })),
    el('div', { className: 'acc' }, u.activo && u.id !== d.yo ? boton('Contraseña nueva', true, () => api('PUT', '/usuarios/' + u.id, { restablecer: true })) : null,
      u.id === d.yo ? null : boton(u.activo ? 'Quitar acceso' : 'Dar acceso', !!u.activo, () => api('PUT', '/usuarios/' + u.id, { activo: !u.activo }))))));
}
$('alta').onsubmit = e => { e.preventDefault(); intenta(async () => { muestraClave(await api('POST', '/usuarios', { nombre: $('nombre').value, usuario: $('usuario').value, limite: $('tope').value, admin: $('esadmin').checked })); $('alta').reset(); await cargar(); }); };
$('ajustes').onsubmit = e => { e.preventDefault(); intenta(async () => { await api('PUT', '/ajustes', { limite: $('limite').value, modelo: $('modelo').value }); await cargar(); }); };
$('archivo').onchange = () => intenta(async () => {
  const f = $('archivo').files[0]; if (!f) return; $('pmsg').textContent = 'Cargando';
  try { const x = await api('PUT', '/precios', await f.text()); $('pmsg').textContent = `Listo: ${x.precios} precios y ${x.contratipos} contratipos.`; await cargar(); } catch (e) { $('pmsg').textContent = ''; throw e; } finally { $('archivo').value = ''; }
});
intenta(cargar);
