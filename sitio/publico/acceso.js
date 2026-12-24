'use strict';
const f = document.forms[0], err = f.querySelector('.err'), v = i => document.getElementById(i).value;
f.onsubmit = async e => {
  e.preventDefault(); err.textContent = '';
  const entrar = f.id === 'entrar', b = f.querySelector('button');
  if (!entrar && v('nueva') !== v('otra')) { err.textContent = 'Las contraseñas nuevas no coinciden.'; return; }
  b.disabled = true;
  try {
    const r = await fetch(entrar ? '/api/entrar' : '/api/clave', { method: 'POST', headers: { 'X-Josel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(entrar ? { usuario: v('usuario'), clave: v('clave') } : { actual: v('actual'), nueva: v('nueva') }) });
    const x = await r.json().catch(() => ({}));
    if (r.ok) { location.href = x.cambiar ? '/clave' : '/'; return; }
    if (x.codigo === 'sesion') { location.href = '/entrar'; return; }
    err.textContent = x.mensaje || 'El servidor no respondió. Intenta de nuevo.';
  } catch { err.textContent = 'No hay conexión con el servidor. Intenta de nuevo.'; }
  b.disabled = false;
};
