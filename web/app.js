'use strict';
const $ = i => document.getElementById(i);
const el = (tag, props = {}, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos.filter(h => h != null)); return e; };
const REPO = 'https://github.com/jose-luis-aispuro/JOSEL_IA/blob/main/';
const enlace = o => /^https:/.test(o) ? o : REPO + encodeURI(o);

let sample = null, db = null, user = null, uid = null, dueno = false;
let conv = { id: null, titulo: '', msgs: [] }, corriendo = null, filtro = '', abierta = null;
let historial = [], propuestas = [], nombres = {};

/* ---------- Texto con formato (solo nodos, nunca HTML) ---------- */
function linea(s) {
  const out = document.createDocumentFragment();
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\[((?:Fichas?|HDS|AP-|Conocimiento|Manual|Precios|Contratipos)[^\]]*)\]|<br>/g;
  let i = 0, m;
  while ((m = re.exec(s))) {
    out.append(s.slice(i, m.index)); i = re.lastIndex;
    if (m[1]) out.append(el('strong', {}, linea(m[1])));
    else if (m[2]) out.append(el('code', { textContent: m[2] }));
    else if (m[3]) out.append(/^https:\/\//.test(m[4]) ? el('a', { href: m[4], target: '_blank', rel: 'noopener', textContent: m[3] }) : m[3]);
    else if (m[5]) {
      const cods = m[5].startsWith('Ficha') ? [...new Set(m[5].match(/\d{4}(?:-[SB])?/g) || [])].filter(c => buscarFicha(c)) : [];
      const man = m[5].startsWith('Manual') ? [...new Set(m[5].match(/(?:M0\d|OBRA)-[A-Z]?\d+/g) || [])].map(buscarManual).filter(Boolean) : [];
      if (man.length) { if (man.length > 1) out.append('['); man.forEach((x, k) => out.append(k ? ', ' : '', el('button', { type: 'button', className: 'cita', textContent: 'Manual ' + x.cod, onclick: () => abrirFicha(x) }))); if (man.length > 1) out.append(']'); }
      else if (!cods.length) out.append(el('span', { className: 'fte', textContent: '[' + m[5] + ']' }));
      else if (cods.length === 1) out.append(cita(cods[0], m[5]));
      else { out.append('['); cods.forEach((c, k) => out.append(k ? ', ' : '', cita(c, 'Ficha ' + c))); out.append(']'); }
    } else out.append(el('br'));
  }
  out.append(s.slice(i)); return out;
}
const cita = (c, t) => el('button', { type: 'button', className: 'cita', textContent: t, onclick: () => abrirFicha(buscarFicha(c)) });
function formato(txt) {
  const L = String(txt).replace(/\r/g, '').split('\n'), out = document.createDocumentFragment();
  const celdas = l => l.trim().replace(/^\||\|$/g, '').split('|').map(x => x.trim());
  for (let i = 0; i < L.length;) {
    const l = L[i]; let m;
    if (!l.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(l)) { i++; continue; }
    if ((m = l.match(/^(#{1,5})\s+(.*)/))) { out.append(el('h' + Math.min(4, Math.max(2, m[1].length)), {}, linea(m[2]))); i++; continue; }
    if (/^\s*\|/.test(l) && /^\s*\|?[\s:|-]+$/.test(L[i + 1] || '')) {
      const t = el('table', {}, el('thead', {}, el('tr', {}, ...celdas(l).map(c => el('th', {}, linea(c)))))), b = el('tbody');
      for (i += 2; i < L.length && /^\s*\|/.test(L[i]); i++) b.append(el('tr', {}, ...celdas(L[i]).map(c => el('td', {}, linea(c)))));
      t.append(b); out.append(el('div', { className: 'tw' }, t)); continue;
    }
    const li = /^(\s*)([-*•]|\d+[.)])\s+(.*)/;
    if ((m = l.match(li))) {
      const orden = /\d/.test(m[2]), lista = el(orden ? 'ol' : 'ul'); if (orden) lista.start = parseInt(m[2]);
      let ult = null;
      for (; i < L.length; i++) {
        const k = L[i].match(li);
        if (k && k[1].length > 1 && ult) { let s = ult.querySelector(':scope>ul'); if (!s) ult.append(s = el('ul')); s.append(el('li', {}, linea(k[3]))); }
        else if (k && /\d/.test(k[2]) === orden) lista.append(ult = el('li', {}, linea(k[3])));
        else if (L[i].trim() && /^\s{2,}/.test(L[i]) && ult) ult.append(el('br'), linea(L[i].trim()));
        else if (!L[i].trim() && li.test(L[i + 1] || '') && /\d/.test(L[i + 1].match(li)[2]) === orden) continue;
        else break;
      }
      out.append(lista); continue;
    }
    const p = [];
    while (i < L.length && L[i].trim() && !/^(#{1,5}\s|\s*\|)/.test(L[i]) && !(p.length && li.test(L[i]))) p.push(L[i++].trim());
    if (!p.length) p.push(L[i++]);
    out.append(el('p', {}, linea(p.join(' '))));
  }
  return out;
}

/* ---------- Fichas ---------- */
function abrirFicha(f) {
  if (!f) return; abierta = f.id;
  $('f-tit').textContent = f.cods[0] + ' ' + f.nombre;
  $('f-acc').replaceChildren(
    el('button', { type: 'button', textContent: f.t === 'm' ? 'Preguntar sobre este tema' : 'Preguntar sobre este producto', onclick: () => { $('ficha').close(); location.hash = 'consulta'; $('texto').value = 'Sobre el ' + f.cods[0] + ' ' + f.nombre + ': '; ajustar(); $('texto').focus(); } }),
    f.calc && el('button', { type: 'button', textContent: 'Calcular material', onclick: () => { $('ficha').close(); $('c-prod').value = f.id + '|0'; cambioProd(); location.hash = 'calculadora'; } }) || '',
    f.orig ? el('a', { href: enlace(f.orig), target: '_blank', rel: 'noopener', textContent: f.t === 'h' ? 'Abrir hoja de seguridad' : 'Abrir PDF original' }) : '');
  const com = comercialDe(f.cods), nota = f.t === 'm' && (f.cat ? 'Esta sección cita copias anteriores de fichas. Para datos de un producto, consulta su ficha en el catálogo.' : 'Manual técnico pendiente de validar por un responsable técnico.');
  $('f-cuerpo').replaceChildren(...(nota ? [el('p', {}, el('small', { textContent: nota }))] : []), ...(com ? [formato(com)] : []), formato(f.md ? (com ? '## Ficha técnica\n' : '') + f.md.replace(/^# .*\n/, '') : 'Este producto no tiene ficha técnica cargada. No dar datos técnicos hasta recibirla.'));
  if (!$('ficha').open) $('ficha').showModal(); $('ficha').scrollTop = 0;
}
$('f-x').onclick = () => $('ficha').close();
$('ficha').onclose = () => { abierta = null; };
$('ficha').onclick = e => { if (e.target === $('ficha')) $('ficha').close(); };

function pintarCatalogo() {
  const q = $('q').value.trim(), solo = { 'Solo hoja de seguridad': 'h', 'Sin ficha, con precio': 'p' }[filtro];
  let r = filtro === 'Manuales técnicos' ? MAN.map(f => [puntuar(f, q), f]).filter(x => x[0] > 0) : [...FICHAS, ...HDS, ...SOLOP].filter(f => !filtro || (solo ? f.t === solo : f.area === filtro)).map(f => [puntuar(f, q), f]).filter(x => x[0] > 0);
  if (q) r.sort((a, b) => b[0] - a[0]);
  $('cuenta').textContent = filtro === 'Manuales técnicos' ? MAN.length + ' temas de obra, patología, humedades y química.' + (q ? ' Mostrando ' + r.length + '.' : '') : FICHAS.length + ' productos con ficha técnica, ' + HDS.length + ' solo con hoja de seguridad' + (SOLOP.length ? ' y ' + SOLOP.length + ' con precio o contratipo, sin ficha.' : '.') + (q || filtro ? ' Mostrando ' + r.length + '.' : '');
  $('productos').replaceChildren(...r.map(([, f]) => {
    const h = f.t === 'h' && !comercialDe(f.cods), sf = f.t === 'h', b = el(h ? 'a' : 'button', { className: 'prod' });
    if (h) Object.assign(b, { href: enlace(f.orig), target: '_blank', rel: 'noopener' }), b.style.cssText = 'color:inherit;text-decoration:none'; else { b.type = 'button'; b.onclick = () => abrirFicha(f); }
    b.append(el('b', { textContent: f.cods.length > 3 && !sf ? f.cods[0] + ' y ' + (f.cods.length - 1) + ' más' : f.cods.join(', ') }),
      el('span', {}, el('strong', { textContent: f.nombre }), el('small', { textContent: sf ? 'Sin ficha técnica. Abre la hoja de seguridad.' : f.res }), !sf && /contiene plomo/i.test(f.res) ? el('span', {}, el('br'), el('span', { className: 'etq', textContent: 'Contiene plomo' })) : null),
      el('small', { textContent: sf ? 'Hoja de seguridad' : f.t === 'p' ? 'Sin ficha técnica' : f.area + ', ' + f.rev }));
    return b;
  }));
  if (!r.length) $('productos').append(el('p', { textContent: 'No hay productos con esa búsqueda. Prueba con el código o una sola palabra.' }));
}
function pintarFiltros() {
  $('filtros').replaceChildren(...['', ...new Set(FICHAS.map(f => f.area)), 'Solo hoja de seguridad', ...(SOLOP.length ? ['Sin ficha, con precio'] : []), ...(MAN.length ? ['Manuales técnicos'] : [])].map(a => { const b = el('button', { type: 'button', textContent: a || 'Todos', onclick: () => { filtro = a; pintarFiltros(); pintarCatalogo(); } }); b.setAttribute('aria-pressed', String(filtro === a)); return b; }));
}

/* ---------- Calculadora ---------- */
const elegido = () => { const [id, i] = $('c-prod').value.split('|'); const f = FICHAS.find(x => x.id === id); return f && [f, f.calc[+i]]; };
function cambioProd() { const s = elegido(); if (s) $('c-manos').value = s[1].manos; pintarCalc(); }
function pintarCalc() {
  const s = elegido(); if (!s) return; const [f, v] = s, ml = v.m === 'ml';
  $('l-area').textContent = ml ? 'Longitud (m lineales)' : 'Superficie (m²)'; $('d-manos').hidden = ml; $('d-ancho').hidden = !ml; $('c-manos').disabled = FIJAS.includes(v.m);
  const a = +$('c-area').value, m = Math.round(+$('c-manos').value), w = +$('c-merma').value, an = +$('c-ancho').value;
  if (!(a > 0) || !(m > 0) || !(w >= 0 && w <= 80) || (ml && !(an > 0))) return $('res').replaceChildren(el('p', { textContent: 'Escribe la superficie, las manos y una merma de 0 a 80 %.' }));
  const r = calcular(f, v, a, m, w, an), igual = num(r.lo) === num(r.hi);
  $('res').replaceChildren(el('h2', { textContent: 'Material necesario' }), el('div', { className: 'g', textContent: (igual ? num(r.hi) : num(r.lo) + ' a ' + num(r.hi)) + ' ' + r.u }), el('p', { className: 'op', textContent: r.op }),
    r.alerta ? el('div', { className: 'al', textContent: r.alerta }) : '', r.compra ? el('div', { className: 'compra' }, el('strong', { textContent: 'Compra sugerida: ' }), r.compra, el('br'), el('small', { textContent: 'Cubre el consumo más alto del rango.' })) : '',
    ...r.notas.map(n => el('p', { className: 'op', textContent: n })), el('button', { type: 'button', className: 'sec', textContent: 'Ver ficha', onclick: () => abrirFicha(f) }));
}

/* ---------- Consulta ---------- */
const ERR = { rate_limited: 'Se alcanzó el límite de uso de tu cuenta de Claude o hay demasiadas consultas. Espera un momento y vuelve a preguntar.', session_expired: 'Tu sesión de Claude venció. Vuelve a entrar y repite la consulta.', refused: 'No puedo responder esa consulta. Intenta plantearla de otra forma.', prompt_too_large: 'La consulta es demasiado larga. Empieza una nueva.', empty_completion: 'No obtuve respuesta. Intenta con una pregunta más concreta.' };
// En el sitio propio (sitio/), sitio.js pone window.claude con sitio: true y el chat corre en el servidor.
const SITIO = !!window.claude?.sitio;
const SINIA = SITIO ? 'JOSEL no está disponible en este momento. El catálogo y la calculadora sí funcionan.' : 'Para preguntar a JOSEL, abre esta página con tu cuenta de Claude y permite que use Claude. El catálogo y la calculadora funcionan sin eso.';
function aviso(t) { $('aviso').textContent = t || ''; $('aviso').hidden = !t; }
function ajustar() { const t = $('texto'); t.style.height = 'auto'; t.style.height = Math.min(180, t.scrollHeight + 3) + 'px'; }
function pintarMsg(m, i) {
  if (m.role === 'user') return el('div', { className: 'yo', textContent: m.content });
  const d = el('article', { className: 'el' }, el('div', { className: 'md' }, formato(m.content)));
  if (m.corte) d.append(el('p', { className: 'err', textContent: m.corte }));
  const copiar = el('button', { type: 'button', textContent: 'Copiar', onclick: async () => { try { await navigator.clipboard.writeText(m.content); copiar.textContent = 'Copiado'; } catch { copiar.textContent = 'No se pudo copiar'; } setTimeout(() => copiar.textContent = 'Copiar', 1800); } });
  d.append(el('div', { className: 'acc' }, copiar, el('button', { type: 'button', textContent: 'Corregir esta respuesta', onclick: () => { $('a-dijo').value = m.content.slice(0, 3000); $('a-tema').value = (conv.msgs[i - 1]?.content || '').slice(0, 160); location.hash = 'aprendizajes'; setTimeout(() => $('a-bien').focus(), 50); } })));
  return d;
}
function pintarChat() { $('inicio').hidden = conv.msgs.length > 0; $('mensajes').hidden = !conv.msgs.length; $('mensajes').replaceChildren(...conv.msgs.map(pintarMsg)); $('chat').scrollTop = conv.msgs.length ? $('chat').scrollHeight : 0; pintarHist(); }
async function preguntar(t) {
  t = t.trim(); if (!t || corriendo) return; if (!sample) return aviso(SINIA); aviso('');
  if (!conv.id) conv = { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), titulo: t.slice(0, 80), msgs: [] };
  const c = conv; c.msgs.push({ role: 'user', content: t }); $('texto').value = ''; if (!matchMedia('(pointer:fine)').matches) $('texto').blur(); ajustar(); pintarChat();
  const paso = el('div', { className: 'pasos', textContent: 'Pensando' }), md = el('div', { className: 'md' }), caja = el('article', { className: 'el' }, md, paso); $('mensajes').append(caja); $('chat').scrollTop = $('chat').scrollHeight;
  corriendo = new AbortController(); $('enviar').textContent = 'Detener'; $('enviar').classList.add('det');
  let ult = 0, pend = null;
  const pinta = x => { const ch = $('chat'), abajo = ch.scrollHeight - ch.scrollTop - ch.clientHeight < 90; md.replaceChildren(formato(x)); paso.textContent = 'Escribiendo'; if (abajo) ch.scrollTop = ch.scrollHeight; };
  try {
    const corte = c.msgs.slice(-13);
    while (corte[0].role !== 'user') corte.shift();
    const msgs = corte.map(({ role, content }) => ({ role, content }));
    const op = { signal: corriendo.signal, modelTier: 'default', onText: ({ text }) => { clearTimeout(pend); const n = Date.now(); if (n - ult > 150) { ult = n; pinta(text); } else pend = setTimeout(() => pinta(text), 150); } };
    let ctx = '';
    if (SITIO) op.onPaso = x => { paso.textContent = x; };
    else if (ctx = contexto(), (await sample.limits().catch(() => null))?.tools) op.tools = herramientas(x => { paso.textContent = x; });
    else { op.cache = false; ctx += '\n\nNo hay herramientas en esta vista. Fichas relacionadas:\n\n' + FICHAS.map(f => [puntuar(f, t), f]).sort((a, b) => b[0] - a[0]).slice(0, 6).map(x => x[1].md).join('\n\n=====\n\n') + '\n\nSecciones relacionadas de los manuales:\n\n' + MAN.map(f => [puntuar(f, t), f]).sort((a, b) => b[0] - a[0]).slice(0, 4).map(x => '# ' + x[1].cod + ' ' + x[1].nombre + '\n' + x[1].md).join('\n\n=====\n\n'); }
    const r = await sample(SITIO ? msgs : [{ role: 'user', content: ctx }, ...msgs], op);
    c.msgs.push({ role: 'assistant', content: r.text, ...(r.truncated ? { corte: 'La respuesta quedó cortada. Pide que continúe.' } : {}) });
  } catch (e) {
    const cod = e?.code;
    if (e?.text) c.msgs.push({ role: 'assistant', content: e.text, corte: cod === 'cancelled' ? 'Detenida. La respuesta está incompleta.' : 'La respuesta se interrumpió y está incompleta.' });
    else { c.msgs.pop(); if (conv === c && !$('texto').value) $('texto').value = t; if (!c.msgs.length) c.id = null; }
    if (cod !== 'cancelled') { if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(cod)) { sample = null; aviso(SINIA); } else aviso(e?.mensaje || ERR[cod] || 'Hubo una falla de conexión. Tu pregunta sigue abajo; vuelve a intentarlo.'); if (!cod) console.error(e); }
  } finally {
    clearTimeout(pend); corriendo = null; $('enviar').textContent = 'Preguntar'; $('enviar').classList.remove('det');
    if (conv === c) { const arriba = c.msgs.length; pintarChat(); const y = [...document.querySelectorAll('.yo')].pop(); if (arriba && y) $('chat').scrollTop = y.offsetTop - $('chat').offsetTop - 12; ajustar(); }
    guardar(c);
  }
}
const privado = () => db.collection('data/users/' + uid);
async function guardar(c) {
  if (!c.id || !c.msgs.length) return; c.ts = Date.now();
  if (!historial.some(h => h.id === c.id)) historial.unshift(c); pintarHist();
  if (!db || !uid) return; while (JSON.stringify(c.msgs).length > 200000) c.msgs.shift();
  try { await privado().doc(c.id).set({ titulo: c.titulo, ts: c.ts, msgs: JSON.parse(JSON.stringify(c.msgs)) }); } catch { $('histnota').textContent = 'No se pudo guardar esta consulta. Seguirá aquí mientras no cierres la página.'; }
}
function pintarHist() {
  historial.sort((a, b) => b.ts - a.ts);
  $('lista').replaceChildren(...historial.map(h => {
    const b = el('button', { type: 'button', className: 'b', textContent: 'Borrar', onclick: async () => { if (b.dataset.ok) { historial = historial.filter(x => x.id !== h.id); if (conv.id === h.id) nueva(); else pintarHist(); if (db && uid) try { await privado().doc(h.id).delete(); } catch { } } else { b.dataset.ok = 1; b.textContent = '¿Seguro?'; setTimeout(() => { delete b.dataset.ok; b.textContent = 'Borrar'; }, 3000); } } });
    return el('li', { className: h.id === conv.id ? 'act' : '' }, el('button', { type: 'button', className: 't', textContent: h.titulo, title: h.titulo, onclick: () => { if (corriendo) return aviso('Espera a que termine la respuesta o deténla.'); conv = h; aviso(''); location.hash = 'consulta'; pintarChat(); } }), b);
  }));
}
function nueva() { if (corriendo) return aviso('Espera a que termine la respuesta o deténla.'); conv = { id: null, titulo: '', msgs: [] }; aviso(''); location.hash = 'consulta'; pintarChat(); $('texto').focus(); }
$('nueva').onclick = nueva;
$('caja').onsubmit = e => { e.preventDefault(); if (corriendo) corriendo.abort(); else preguntar($('texto').value); };
$('texto').oninput = ajustar;
$('texto').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); if (!corriendo) preguntar(e.target.value); } };
const MUESTRAS = [['Muro con salitre', 'Pintura que se cae y sales blancas', '#b4502e', 'Tengo una barda con salitre y la pintura se está cayendo. ¿Qué sistema recomiendas?'], ['Losa con goteras', 'Impermeabilizante y cantidad', '#d9d4c7', 'Losa de concreto de 80 m² con goteras y grietas finas. ¿Qué impermeabilizante recomiendas y cuánto material necesito?'], ['Metal con óxido', 'Preparación, primario y acabado', '#4d5a66', 'Tengo una estructura de acero con óxido cerca del mar. ¿Cómo la preparo y qué le aplico?'], ['Señalamiento vial', 'Cajones, franjas y flechas', '#ffc400', 'Voy a pintar 300 metros lineales de franja de 10 cm en un estacionamiento de concreto. ¿Qué pintura conviene?'], ['Pintura de casa', 'Interior, exterior y lavable', '#6fb1d8', 'Un cliente quiere pintar 120 m² de muros interiores que se puedan lavar. Compara las opciones.'], ['Piso y epóxico', 'Concreto, químicos e inmersión', '#0f7a6a', '¿Cuándo conviene el Osel Lock 475 en un piso de concreto y cómo se aplica?']];
$('muestras').append(...MUESTRAS.map(([t, s, c, q]) => { const i = el('i'); i.style.background = c; return el('button', { type: 'button', onclick: () => { $('texto').value = q; preguntar(q); } }, i, el('span', {}, el('b', { textContent: t }), s)); }));

/* ---------- Aprendizajes ---------- */
const decision = id => decisiones.find(d => d.id === id);
function pintarApr() {
  const todas = propuestas.flatMap(p => p.items.map(i => ({ ...i, de: p.uid }))).sort((a, b) => b.fecha - a.fecha), pend = todas.filter(p => !decision(p.id)), apr = aprobados(), rech = decisiones.filter(d => d.estado === 'rechazado');
  $('npend').hidden = !(dueno && pend.length); $('npend').textContent = pend.length;
  const tarjeta = (p, ...b) => el('article', { className: 'ap' }, el('h3', { textContent: (p.ap ? p.ap + ' · ' : '') + p.tema }), el('p', { textContent: p.bien }), p.cuando ? el('p', {}, el('strong', { textContent: 'Aplica: ' }), p.cuando) : null, p.sust ? el('p', {}, el('strong', { textContent: 'Sustento: ' }), p.sust) : null,
    p.dijo ? el('details', {}, el('summary', { textContent: 'Lo que respondió JOSEL' }), el('p', { textContent: p.dijo })) : null, el('small', { textContent: (nombres[p.de] || 'Alguien del equipo') + ', ' + new Date(p.fecha).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) }), b.filter(Boolean).length ? el('div', { className: 'acc' }, ...b.filter(Boolean)) : null);
  const bot = (t, f) => { const b = el('button', { type: 'button', textContent: t, onclick: async () => { b.disabled = true; try { await f(); } catch { b.disabled = false; b.textContent = 'No se guardó, reintentar'; } } }); return b; };
  const decide = (p, estado) => bot(estado === 'aprobado' ? 'Aprobar' : 'Rechazar', () => db.doc('decisiones/' + p.id).set({ estado, tema: p.tema, bien: p.bien, dijo: p.dijo || '', cuando: p.cuando || '', sust: p.sust || '', de: p.de, fecha: p.fecha, resuelto: Date.now() }));
  const ofic = DOC.aprendizajes?.match(/^## AP-\d+/gm)?.length ? [el('div', { className: 'md' }, formato(DOC.aprendizajes.split('\n---\n').slice(1).join('\n')))] : [];
  $('listas').replaceChildren(el('h2', { textContent: 'Por aprobar' }), ...(pend.length ? pend.map(p => tarjeta(p, dueno && decide(p, 'aprobado'), dueno && decide(p, 'rechazado'), p.de === uid && bot('Retirar', () => guardarProp(misItems().filter(i => i.id !== p.id))))) : [el('p', { textContent: 'No hay propuestas pendientes.' })]),
    el('h2', { textContent: 'En uso' }), ...ofic, ...(apr.length ? apr.map(p => tarjeta(p, dueno && bot('Dejar de usar', () => db.doc('decisiones/' + p.id).update({ estado: 'rechazado', resuelto: Date.now() })))) : ofic.length ? [] : [el('p', { textContent: 'Todavía no hay correcciones aprobadas.' })]),
    ...(rech.length ? [el('details', {}, el('summary', { textContent: 'Rechazadas o retiradas (' + rech.length + ')' }), ...rech.map(p => tarjeta(p, dueno && bot('Volver a usar', () => db.doc('decisiones/' + p.id).update({ estado: 'aprobado', resuelto: Date.now() })))))] : []));
}
const misItems = () => propuestas.find(p => p.uid === uid)?.items || [];
let propLista = false;
const guardarProp = items => db.doc('propuestas/' + uid).set({ items: JSON.parse(JSON.stringify(items)) });
$('fapr').onsubmit = async e => {
  e.preventDefault(); const v = i => $(i).value.trim(), m = $('a-msg'); if (!v('a-tema') || !v('a-bien')) return;
  if (!db || !uid || !propLista) { m.textContent = 'No se puede guardar en este momento. ' + (SITIO ? 'Revisa tu conexión' : 'Abre la página con tu cuenta de Claude') + ' y vuelve a intentarlo; lo que escribiste sigue aquí.'; return; }
  $('a-env').disabled = true; m.textContent = 'Guardando';
  try {
    await guardarProp([...misItems(), { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), fecha: Date.now(), tema: v('a-tema'), dijo: v('a-dijo'), bien: v('a-bien'), cuando: v('a-cuando'), sust: v('a-sust') }]);
    $('fapr').reset(); m.textContent = dueno ? 'Guardada. Apruébala en la lista para que JOSEL la use.' : 'Enviada. JOSEL la usará cuando la aprueben.';
  } catch (x) { m.textContent = x?.mensaje || (x?.code === 'invalid_argument') ? x.mensaje || 'Tu acceso es solo de lectura. Pide que te compartan la página como Colaborador.' : 'No se guardó. Lo que escribiste sigue aquí; intenta de nuevo.'; } finally { $('a-env').disabled = false; }
};
async function resolverNombres() { const ids = [...new Set([...propuestas.map(p => p.uid), ...decisiones.map(d => d.de)])].filter(Boolean); if (!user || !ids.length) return; const ps = await user.profiles(ids).catch(() => ({})); for (const i of ids) nombres[i] = ps[i]?.name || ''; pintarApr(); }

/* ---------- Navegación y arranque ---------- */
if (innerWidth < 620) $('texto').placeholder = 'Describe el caso';
const VISTAS = ['consulta', 'catalogo', 'calculadora', 'aprendizajes'];
function ir() { const v = VISTAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'consulta'; document.body.dataset.v = v; for (const x of VISTAS) $('v-' + x).hidden = x !== v; for (const a of document.querySelectorAll('nav a')) a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }
addEventListener('hashchange', ir); ir();
$('q').oninput = pintarCatalogo; $('c-prod').onchange = cambioProd; $('fcalc').oninput = e => { if (e.target.id !== 'c-prod') pintarCalc(); }; $('fcalc').onsubmit = e => e.preventDefault();
const CAMPOS = ['texto', 'q', 'c-prod', 'c-area', 'c-manos', 'c-merma', 'c-ancho', 'a-tema', 'a-dijo', 'a-bien', 'a-cuando', 'a-sust'];
window.claude?.hot?.snapshot(() => ({ campos: Object.fromEntries(CAMPOS.map(i => [i, $(i).value])), conv: JSON.parse(JSON.stringify(conv)), filtro, abierta }));
async function iniciar(prev) {
  try { const r = await fetch('datos.json'); if (!r.ok) throw 0; D = await r.json(); } catch { $('inicio').append(el('p', { className: 'err', textContent: 'No se pudieron cargar las fichas. Recarga la página.' })); $('enviar').disabled = true; return; }
  try { const r = await fetch('precios.json'); if (r.ok) COM = await r.json(); } catch { }
  cargar(D, COM);
  for (const f of FICHAS) (f.calc || []).forEach((v, i) => $('c-prod').append(el('option', { value: f.id + '|' + i, textContent: (f.cods.length > 2 ? f.cods[0] + ' y otros' : f.cods.join('/')) + ' ' + f.nombre + (v.n ? ', ' + v.n : '') })));
  $('c-prod').value = FICHAS.find(f => f.cods.includes('1200')).id + '|0'; cambioProd();
  if (prev?.campos) { for (const i of CAMPOS) if (prev.campos[i]) $(i).value = prev.campos[i]; if (prev.conv?.msgs) conv = prev.conv; filtro = prev.filtro || ''; pintarCalc(); if (prev.abierta) abrirFicha([...FICHAS, ...SOLOP].find(f => f.id === prev.abierta)); }
  if (conv.msgs.at(-1)?.role === 'user') { const u = conv.msgs.pop(); if (!$('texto').value) $('texto').value = u.content; if (!conv.msgs.length) conv.id = null; }
  pintarFiltros(); pintarCatalogo(); pintarChat(); pintarApr(); ajustar();
  if (!window.claude?.use) return aviso(SINIA);
  claude.use('sample').then(s => { sample = s; if (!s) aviso(SINIA); });
  [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  if (user) { uid = await user.id(); dueno = (await user.isOwner()) ?? false; }
  if (!db || !uid) { $('histnota').textContent = 'El historial no se guarda en esta vista.'; return; }
  const falla = () => { $('histnota').textContent = 'No se pudo leer lo guardado. Recarga para intentarlo de nuevo.'; };
  privado().orderBy('ts', 'desc').limit(60).onSnapshot(s => { const g = s.docs.map(d => { const x = JSON.parse(JSON.stringify(d.data())); return { id: d.id, titulo: x.titulo || 'Consulta', ts: x.ts || 0, msgs: x.msgs || [] }; }); historial = [...g.map(h => h.id === conv.id ? conv.msgs.length >= h.msgs.length ? Object.assign(conv, { ts: h.ts }) : h : h), ...(conv.id && conv.ts && !g.some(h => h.id === conv.id) && s.metadata.fromCache ? [conv] : [])]; pintarHist(); }, falla);
  db.collection('propuestas').onSnapshot(s => { propuestas = s.docs.map(d => ({ uid: d.id, items: d.data().items || [] })); if (!s.metadata.fromCache) propLista = true; pintarApr(); resolverNombres(); }, falla);
  db.collection('decisiones').onSnapshot(s => { decisiones = s.docs.map(d => ({ id: d.id, ...d.data() })); pintarApr(); resolverNombres(); }, falla);
}
window.claude?.hot?.ready ? claude.hot.ready(iniciar) : iniciar(window.claude?.hot?.data ?? {});
