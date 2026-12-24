'use strict';
/* Usuarios, sesiones, historial, correcciones, precios y consumo. Todo vive en un archivo SQLite dentro de DATOS_DIR. */
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const DIR = process.env.DATOS_DIR || path.join(__dirname, 'datos');
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
const bd = new DatabaseSync(path.join(DIR, 'josel.db'));
bd.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS usuarios (id TEXT PRIMARY KEY, usuario TEXT UNIQUE NOT NULL, nombre TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1, clave TEXT NOT NULL, cambiar INTEGER NOT NULL DEFAULT 1, limite REAL, creado INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sesiones (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES usuarios(id), vence INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS historial (uid TEXT NOT NULL REFERENCES usuarios(id), id TEXT NOT NULL, ts INTEGER NOT NULL, datos TEXT NOT NULL, PRIMARY KEY (uid, id));
CREATE TABLE IF NOT EXISTS propuestas (uid TEXT PRIMARY KEY REFERENCES usuarios(id), items TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS decisiones (id TEXT PRIMARY KEY, datos TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ajustes (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS uso (uid TEXT NOT NULL, ts INTEGER NOT NULL, consulta TEXT NOT NULL, modelo TEXT NOT NULL, tokens INTEGER NOT NULL, usd REAL NOT NULL);
CREATE INDEX IF NOT EXISTS uso_ts ON uso (ts);`);

const cache = new Map();
const q = sql => { let s = cache.get(sql); if (!s) cache.set(sql, s = bd.prepare(sql)); return s; };
const uno = (sql, ...p) => q(sql).get(...p), todos = (sql, ...p) => q(sql).all(...p), hacer = (sql, ...p) => q(sql).run(...p);

async function cifrar(clave) { const sal = crypto.randomBytes(16); return sal.toString('hex') + ':' + (await scrypt(clave, sal, 32)).toString('hex'); }
async function coincide(clave, guardada) { const [s, h] = guardada.split(':'); return crypto.timingSafeEqual(await scrypt(clave, Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex')); }
const ajuste = (k, def) => { const r = uno('SELECT v FROM ajustes WHERE k = ?', k); return r ? JSON.parse(r.v) : def; };
const ajustar = (k, v) => hacer('INSERT INTO ajustes VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v));

const resumen = t => crypto.createHash('sha256').update(t).digest('hex');
const DIAS = 30;
function abrirSesion(uid) {
  const t = crypto.randomBytes(32).toString('base64url');
  hacer('DELETE FROM sesiones WHERE vence < ?', Date.now());
  hacer('INSERT INTO sesiones VALUES (?, ?, ?)', resumen(t), uid, Date.now() + DIAS * 864e5); return t;
}
const deSesion = t => t ? uno('SELECT u.* FROM sesiones s JOIN usuarios u ON u.id = s.uid WHERE s.id = ? AND s.vence > ? AND u.activo = 1', resumen(t), Date.now()) : undefined;
const cerrarSesion = t => hacer('DELETE FROM sesiones WHERE id = ?', resumen(t));
const cerrarTodas = uid => hacer('DELETE FROM sesiones WHERE uid = ?', uid);

async function crearUsuario({ usuario, nombre, admin = 0, clave, cambiar = 1, limite = null }) {
  const id = 'u' + crypto.randomBytes(8).toString('hex');
  hacer('INSERT INTO usuarios (id, usuario, nombre, admin, clave, cambiar, limite, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, usuario, nombre, admin ? 1 : 0, await cifrar(clave), cambiar ? 1 : 0, limite, Date.now()); return id;
}
async function ponerClave(uid, clave, cambiar) { hacer('UPDATE usuarios SET clave = ?, cambiar = ? WHERE id = ?', await cifrar(clave), cambiar ? 1 : 0, uid); cerrarTodas(uid); }

/* ADMIN_CLAVE crea al administrador la primera vez. Si después cambia en el alojamiento, restablece su contraseña. */
async function prepararAdmin() {
  const clave = process.env.ADMIN_CLAVE || '', usuario = (process.env.ADMIN_USUARIO || 'admin').toLowerCase(), aplicada = ajuste('adminClave');
  const u = uno('SELECT * FROM usuarios WHERE usuario = ?', usuario);
  if (u && (!clave || (aplicada && await coincide(clave, aplicada)))) return;
  if (clave.length < 10) { console.error('Falta ADMIN_CLAVE (mínimo 10 caracteres): no hay administrador y nadie puede entrar.'); return; }
  if (u) { await ponerClave(u.id, clave, 0); hacer('UPDATE usuarios SET admin = 1, activo = 1 WHERE id = ?', u.id); }
  else await crearUsuario({ usuario, nombre: 'Administrador', admin: 1, clave, cambiar: 0 });
  ajustar('adminClave', await cifrar(clave));
}

const mes = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const gasto = uid => (uid ? uno('SELECT total(usd) t FROM uso WHERE ts >= ? AND uid = ?', mes(), uid) : uno('SELECT total(usd) t FROM uso WHERE ts >= ?', mes())).t;

module.exports = { uno, todos, hacer, coincide, cifrar, ajuste, ajustar, abrirSesion, deSesion, cerrarSesion, cerrarTodas, crearUsuario, ponerClave, prepararAdmin, gasto, mes, DIAS };
