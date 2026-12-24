'use strict';
/* Consulta a Claude: el contexto, las herramientas y la clave se quedan en el servidor. */
const sdk = require('@anthropic-ai/sdk');
const Anthropic = sdk.default || sdk;
const nucleo = require('../web/nucleo.js');
const datos = require('./datos.js');

const MODELOS = { 'claude-opus-5-6': 'Opus 5.6, el más capaz', 'claude-sonnet-5-6': 'Sonnet 5.6, la mitad del costo por token' };
const MODELO = 'claude-opus-5-6', VUELTAS = 8;
/* US$ por millón de tokens: entrada, salida, lectura de caché. Los demás son los modelos de respaldo que la API puede usar. Precios de diciembre de 2026. */
const PRECIO = { 'claude-opus-5-6': [4, 20, .2], 'claude-opus-5-5': [4, 20, .2], 'claude-opus-5': [5, 25, .5], 'claude-opus-4-8': [5, 25, .5], 'claude-sonnet-5-6': [2, 10, .1], 'claude-sonnet-5-5': [2, 10, .1], 'claude-sonnet-5': [2, 10, .2] };
const CARO = [10, 50, 1];
function costo(u, modelo) {
  const [e, s, l] = PRECIO[modelo] || CARO, h = u.cache_creation?.ephemeral_1h_input_tokens || 0, w = u.cache_creation_input_tokens || 0;
  return ((u.input_tokens || 0) * e + (u.output_tokens || 0) * s + (u.cache_read_input_tokens || 0) * l + h * e * 2 + Math.max(0, w - h) * e * 1.25) / 1e6;
}
const tokens = u => (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
function anotar(uid, consulta, msg, cortada) {
  if (!msg?.usage) return;
  const partes = msg.usage.iterations?.length ? msg.usage.iterations : [msg.usage];
  for (const p of partes) {
    // Si se detuvo a medias no llega el conteo final de salida: se estima por el texto recibido.
    const u = cortada ? { ...p, output_tokens: Math.max(p.output_tokens || 0, Math.ceil(JSON.stringify(msg.content || '').length / 3)) } : p, m = p.model || msg.model;
    datos.hacer('INSERT INTO uso VALUES (?, ?, ?, ?, ?, ?)', uid, Date.now(), consulta, m, tokens(u), costo(u, m));
  }
}

const falla = (codigo, mensaje) => Object.assign(new Error(mensaje), { codigo, mensaje });
let cliente;
function revisar(u) {
  if (!process.env.ANTHROPIC_API_KEY) throw falla('sin_clave', 'JOSEL todavía no tiene conexión con Claude. Avisa al administrador: falta la clave de la API.');
  if (datos.gasto() >= datos.ajuste('limite', 50)) throw falla('tope', 'Se alcanzó el tope de gasto del mes. Avisa al administrador. El catálogo y la calculadora siguen funcionando.');
  if (u.limite != null && datos.gasto(u.id) >= u.limite) throw falla('tope', 'Llegaste a tu tope de consultas de este mes. Pide al administrador que lo amplíe.');
}
function traducir(e) {
  if (e.mensaje) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return falla('clave', 'La conexión con Claude fue rechazada. Avisa al administrador: hay que revisar la clave de la API.');
  if (e instanceof Anthropic.PaymentRequiredError || (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message))) return falla('saldo', 'Se agotó el saldo de la cuenta de Claude. Avisa al administrador.');
  if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.OverloadedError || e.status === 529) return falla('ocupado', 'Hay demasiadas consultas en este momento. Espera un minuto y vuelve a intentarlo.');
  if (e instanceof Anthropic.BadRequestError && /too long|too large/i.test(e.message)) return falla('larga', 'La consulta es demasiado larga. Empieza una nueva.');
  return falla('conexion', 'Hubo una falla de conexión con Claude. Vuelve a intentarlo.');
}

/* mensajes: solo texto, alternando usuario y JOSEL. enviar: {paso}, {texto} (se agrega) o {reinicia} (descarta lo escrito hasta ahí). */
async function responder({ usuario, mensajes, enviar, senal }) {
  revisar(usuario);
  cliente ||= new Anthropic({ timeout: 5 * 60e3 });
  const model = MODELOS[datos.ajuste('modelo')] ? datos.ajuste('modelo') : MODELO, consulta = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const lista = nucleo.herramientas(paso => enviar({ paso }));
  const tools = lista.map(h => ({ name: h.name, description: h.description, input_schema: h.inputSchema }));
  // El contexto casi nunca cambia: se guarda una hora en caché para no pagarlo completo en cada pregunta.
  const system = [{ type: 'text', text: nucleo.contexto(), cache_control: { type: 'ephemeral', ttl: '1h' } }];
  const messages = mensajes.map(({ role, content }) => ({ role, content }));
  for (let v = 1, reintentos = 0; ; v++) {
    const st = cliente.beta.messages.stream({
      model, max_tokens: 16000, system, tools, messages, cache_control: { type: 'ephemeral' }, output_config: { effort: 'medium' },
      ...(v > VUELTAS ? { tool_choice: { type: 'none' } } : {}),
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    }, { signal: senal });
    let escrito = false, msg;
    st.on('text', d => { escrito = true; enviar({ texto: d }); });
    try { msg = await st.finalMessage(); } catch (e) {
      anotar(usuario.id, consulta, st.currentMessage, true);
      if (senal.aborted) throw falla('detenida', 'Detenida.');
      if (escrito || e instanceof Anthropic.APIError || reintentos++ >= 1) { console.error('Claude:', e.status || '', e.message); throw traducir(e); }
      v--; continue;
    }
    anotar(usuario.id, consulta, msg);
    if (msg.stop_reason === 'refusal') throw falla('refused', 'No puedo responder esa consulta. Intenta plantearla de otra forma.');
    const usos = msg.content.filter(b => b.type === 'tool_use');
    if (msg.stop_reason !== 'tool_use' || !usos.length) {
      if (!msg.content.some(b => b.type === 'text' && b.text.trim())) throw falla('vacia', 'No obtuve respuesta. Intenta con una pregunta más concreta.');
      return { cortada: msg.stop_reason === 'max_tokens' };
    }
    if (escrito) enviar({ reinicia: true });
    messages.push({ role: 'assistant', content: msg.content });
    messages.push({ role: 'user', content: usos.map(b => {
      try {
        const h = lista.find(x => x.name === b.name); if (!h) throw new Error('Herramienta desconocida');
        const r = h.execute(b.input || {}); return { type: 'tool_result', tool_use_id: b.id, content: typeof r === 'string' ? r || 'Sin resultados.' : JSON.stringify(r) };
      } catch (e) { return { type: 'tool_result', tool_use_id: b.id, is_error: true, content: String(e.message).slice(0, 300) }; }
    }) });
    enviar({ paso: 'Preparando la respuesta' });
  }
}
module.exports = { responder, traducir, MODELOS, MODELO, costo };
