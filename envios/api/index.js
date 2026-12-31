// API de Luto Envíos. Un solo punto de entrada: POST /api con {a: acción, ...}.
// Variables: USUARIOS (JSON con usuario → rol y hash scrypt), SECRETO (firma de la sesión) AVISOS (claves de las notificaciones) y las de Upstash Redis.
import { scryptSync, timingSafeEqual, createHmac, createHash, createECDH, createPrivateKey, createCipheriv, hkdfSync, randomBytes, randomInt, sign } from "node:crypto";

const DIAS_SESION = 30, HORAS_VISIBLE = 12, DIAS_HISTORIAL = 90, MAX_POR_CADETE = 5, CADETES = 3;
const VIVO = ["pend", "camino", "llego"];
const env = (fin) => { const k = Object.keys(process.env).find((x) => x.endsWith(fin)); return k && process.env[k]; };
class Aviso extends Error { constructor(m, s = 400) { super(m); this.status = s; } }

// ---------- Redis (REST de Upstash) ----------
let copia = null, marcaBase = ""; // Upstash puede leer de una copia atrasada: con su marca, lo que se lee después de guardar ya lo incluye
async function redis(...cmds) {
  const url = env("KV_REST_API_URL") || env("UPSTASH_REDIS_REST_URL"), tok = env("KV_REST_API_TOKEN") || env("UPSTASH_REDIS_REST_TOKEN");
  if (!url || !tok) throw new Aviso("Falta conectar la base de datos.", 503);
  const r = await fetch(url.replace(/\/$/, "") + "/pipeline", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", ...(marcaBase ? { "upstash-sync-token": marcaBase } : {}) }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Aviso("La base de datos no responde. Probá de nuevo.", 503);
  marcaBase = r.headers.get("upstash-sync-token") || marcaBase;
  if (cmds.some((c) => !/^H?GET/.test(c[0]) && c[1] !== LEE && c[1] !== SIGUE)) copia = null; // algo cambió: la próxima lectura va a la base
  return (await r.json()).map((x) => { if (x.error) throw new Error(x.error); return x.result; });
}
const K = "luto:estado"; // hash: "o:<id>" pedido, "c:<n>" cadete, "n" último número, "s:<usuario>" sesiones abiertas, "v" cuántos cambios hubo (así la pantalla descarta una respuesta atrasada)
const CAS = "if redis.call('HGET',KEYS[1],ARGV[1])==ARGV[2] then if ARGV[3]=='' then redis.call('HDEL',KEYS[1],ARGV[1]) else redis.call('HSET',KEYS[1],ARGV[1],ARGV[3]) end redis.call('HINCRBY',KEYS[1],'v',1) return 1 end return 0";

// guarda el pedido y la marca de que ya entró en un solo paso: o quedan los dos o ninguno
const ALTA = "if KEYS[2] and redis.call('EXISTS',KEYS[2])==1 then return 0 end redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]) redis.call('HINCRBY',KEYS[1],'v',1) if KEYS[2] then redis.call('SET',KEYS[2],ARGV[3],'EX',86400) end return 1";

// Seguimiento del cliente: "luto:seg:<código>" guarda el número del pedido o, cuando sale de la pantalla, cómo terminó.
const SEG = /^[a-hjkmnp-z2-9]{12}$/, kSeg = (s) => "luto:seg:" + s, SEG_DURA = String(DIAS_HISTORIAL * 86400);
const SIGUE = "local p=redis.call('GET',KEYS[2]) if not p then return false end return {p,redis.call('HGET',KEYS[1],'o:'..p) or ''}";
const SUELTA = "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) end return 1";
const codigoNuevo = () => Array.from({ length: 12 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join(""); // los cargados a mano no traen código
const enlazar = (o, id) => o.seg && redis(["SET", kSeg(o.seg), String(id), "EX", SEG_DURA]);
const soltar = (o, queda) => ["EVAL", SUELTA, "1", kSeg(o.seg), String(o.id), queda, SEG_DURA];
// lo único que ve el cliente: nunca la dirección, el teléfono, el nombre, el cadete ni las observaciones
function publico(o) {
  const st = o.st === "ok" || o.st === "no" || o.st === "llego" ? o.st : o.st === "camino" || o.st === "pend" && o.sale ? "camino" : o.cob === 2 ? "transf" : "conf";
  return { st, n: o.id, items: o.items, total: o.total ? o.total + (o.envio || 0) : 0, envio: o.envio || 0, cob: o.cob, ...(st === "camino" && o.st === "pend" ? { antes: 1 } : {}), ...(st === "ok" ? { h: o.h } : {}) };
}
async function seguimiento(b) {
  const s = String(b.p || ""); if (!SEG.test(s)) throw new Aviso("Ese link no es válido.", 404);
  const [r] = await redis(["EVAL", SIGUE, "2", K, kSeg(s)]);
  const d = !r ? { st: "espera" } : r[1] ? publico(JSON.parse(r[1])) : r[0].startsWith("{") ? JSON.parse(r[0]) : { st: "espera" };
  return { ...d, ...(d.cob === 2 && d.st !== "ok" && d.st !== "no" && process.env.ALIAS ? { alias: process.env.ALIAS } : {}) };
}

function armar(plano) { // HGETALL → {o:[...], c:[...]}
  const e = { v: 0, s: {}, o: [], c: Array.from({ length: CADETES }, () => ({ on: false })) };
  const p = Array.isArray(plano) ? plano : Object.entries(plano || {}).flat();
  for (let i = 0; i < p.length; i += 2) {
    if (p[i].startsWith("o:")) e.o.push(JSON.parse(p[i + 1]));
    else if (p[i].startsWith("c:")) e.c[+p[i].slice(2)] = JSON.parse(p[i + 1]);
    else if (p[i].startsWith("s:")) e.s[p[i].slice(2)] = p[i + 1];
    else if (p[i] === "v") e.v = +p[i + 1];
  }
  e.o.sort((a, b) => a.id - b.id);
  return e;
}
const leer = async () => armar((await redis(["HGETALL", K]))[0]);
// el local puede tener tres pantallas consultando a la vez: comparten la lectura unos segundos, para no pasar el límite gratis de la base
function leerJuntos() {
  if (!copia || Date.now() - copia.t > 4000) { const c = copia = { t: Date.now(), e: leer() }; c.e.catch(() => { if (copia === c) copia = null; }); }
  return copia.e;
}

// Cambia un pedido sin pisar lo que otro haya guardado en el medio.
async function cambiar(id, fn) {
  const campo = "o:" + (id | 0);
  for (let i = 0; i < 4; i++) {
    const [txt] = await redis(["HGET", K, campo]);
    if (!txt) throw new Aviso("Ese pedido ya no está.", 409);
    const o = JSON.parse(txt), nuevo = fn(o);
    const [ok] = await redis(["EVAL", CAS, "1", K, campo, txt, nuevo === null ? "" : JSON.stringify(o)]);
    if (ok === 1) return o;
  }
  throw new Aviso("Alguien cambió ese pedido al mismo tiempo. Probá de nuevo.", 409);
}

// ---------- Sesión ----------
const usuarios = () => JSON.parse(process.env.USUARIOS || "{}");
const firma = (t) => createHmac("sha256", process.env.SECRETO).update(t).digest("base64url");
const marca = (u) => createHash("sha256").update(u.hash).digest("base64url").slice(0, 10); // cambia si cambia la contraseña
const igual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
function sesion(req) {
  const c = /(?:^|;\s*)s=([^;]+)/.exec(req.headers.cookie || "");
  if (!c) return null;
  const [t, f] = c[1].split(".");
  if (!t || !f || !igual(f, firma(t))) return null;
  const d = JSON.parse(Buffer.from(t, "base64url")), u = usuarios()[d.u];
  return u && d.v > Date.now() && d.m === marca(u) ? { rol: u.rol, c: u.c ?? -1, u: d.u, s: d.s || createHash("sha256").update(t).digest("hex").slice(0, 16) } : null; // las de antes no traen número de sesión: sale de la galleta
}
// Una cuenta de cadete se usa en un celular a la vez; la del local, en hasta tres. Se guarda "sesión|celular|última vez" por cada uno, separadas con ";"; con hora 0 está cerrada.
// Si el celular se perdió, el local cierra la del cadete; cualquier lugar se libera solo tras horasLibre sin usarse.
const esLocal = (u) => usuarios()[u]?.rol === "local", cupo = (u) => (esLocal(u) ? 3 : 1), horasLibre = (u) => (esLocal(u) ? 1 : 12);
const ANOTA = 5 * 6e4, CERRADA = "-|-|0", LEE = "return redis.call('HGET',KEYS[1],ARGV[1])";
// arma la lista q con las sesiones abiertas, salvo la propia
const ABRE = "local q,yo={},false for s,d,t in string.gmatch(redis.call('HGET',KEYS[1],ARGV[1]) or '','([^|;]*)|([^|;]*)|(%d+)') do if s==ARGV[2] then yo=true elseif tonumber(t)>0 then q[#q+1]={s,d,t} end end ";
const GUARDA = "local r={} for i,x in ipairs(q) do r[i]=table.concat(x,'|') end redis.call('HSET',KEYS[1],ARGV[1],#r>0 and table.concat(r,';') or '-|-|0') ";
// devuelve 0 si no hay lugar; si no, la sesión sin uso que se cerró para hacerlo (o vacío)
const TOMA = ABRE + "local n={} for _,x in ipairs(q) do if ARGV[3]=='' or x[2]~=ARGV[3] then n[#n+1]=x end end q=n local sale='' if #q>=tonumber(ARGV[6]) then local m=1 for i,x in ipairs(q) do if tonumber(x[3])<tonumber(q[m][3]) then m=i end end if tonumber(q[m][3])>tonumber(ARGV[5]) then return 0 end sale=table.remove(q,m)[1] end q[#q+1]={ARGV[2],ARGV[3],ARGV[4]} " + GUARDA + "return sale";
const CIERRA = ABRE + "if yo or #q==0 then " + GUARDA + "end return 1";
const celular = (b) => (/^[a-z0-9]{8,40}$/.test(b.cel) ? b.cel : "");
const tomar = async (u, s, cel) => (await redis(["EVAL", TOMA, "1", K, "s:" + u, s, cel, String(Date.now()), String(Date.now() - horasLibre(u) * 36e5), String(cupo(u))]))[0];
const mia = (lista, s) => (lista || "").split(";").find((x) => x.startsWith(s + "|"));
async function vigente(yo, guardada, cel) { // corta si la cuenta ya no está abierta en este celular
  if (!mia(guardada, yo.s)) [guardada] = await redis(["EVAL", LEE, "1", K, "s:" + yo.u]); // la copia leída pudo venir atrasada
  if (!guardada) { // sesión de antes de esta regla: queda con la cuenta la primera que aparece
    if (await tomar(yo.u, yo.s, cel) !== 0) return;
    [guardada] = await redis(["EVAL", LEE, "1", K, "s:" + yo.u]); // otro pedido la anotó recién: puede ser este mismo celular
  }
  const m = mia(guardada, yo.s);
  if (!m) throw new Aviso(guardada && guardada !== CERRADA ? "Tu cuenta se abrió en otro celular." : "Se cerró la sesión. Entrá de nuevo.", 401);
  const [s, d, t] = m.split("|");
  if (Date.now() - t > ANOTA) await redis(["EVAL", CAS, "1", K, "s:" + yo.u, guardada, guardada.replace(m, `${s}|${d || cel}|${Date.now()}`)]);
}
const cerrar = (yo) => redis(["EVAL", CIERRA, "1", K, "s:" + yo.u, yo.s]);
const galleta = (v, seg) => `s=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seg}`;
async function entrar(req, res, b) {
  const n = String(b.u || "").trim().toLowerCase().slice(0, 40), ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const k = "luto:intentos:" + createHash("sha256").update(ip).digest("hex").slice(0, 24);
  const us = usuarios(), u = Object.hasOwn(us, n) ? us[n] : null, ku = "luto:fallos:" + (u ? n : "otro");
  // límite por conexión y también por usuario, para que no se pueda probar desde muchas conexiones a la vez
  const [veces, , fallos] = await redis(["INCR", k], ["EXPIRE", k, "900", "NX"], ["GET", ku]);
  if (veces > 12) throw new Aviso("Demasiados intentos. Esperá 15 minutos.", 429);
  if (+fallos >= 60) throw new Aviso("Demasiados intentos con ese usuario. Esperá una hora.", 429);
  const [sal, hash] = (u ? u.hash : "00:" + "0".repeat(64)).split(":");
  const ok = igual(scryptSync(String(b.p || "").slice(0, 100), Buffer.from(sal, "hex"), 32).toString("hex"), hash);
  if (!u || !ok) { await redis(["INCR", ku], ["EXPIRE", ku, "3600", "NX"]); throw new Aviso("Usuario o contraseña incorrectos.", 401); }
  await redis(["DEL", k]);
  const s = randomBytes(8).toString("hex"), cel = celular(b), [antes] = await redis(["HGET", K, "s:" + n]);
  const sale = await tomar(n, s, cel);
  if (sale === 0) throw new Aviso(u.rol === "local" ? "Esta cuenta ya está abierta en 3 celulares o navegadores. Tocá Salir en uno para usarla acá. Si no podés, se libera el que pase 1 hora sin usarse." : "Esta cuenta está abierta en otro celular o navegador. Tocá Salir ahí para usarla acá. Si no lo tenés, pedile al local que cierre esa sesión.", 409);
  // el celular que se quedó sin la cuenta deja de recibir avisos
  if (u.rol === "local") { if (sale) await callar(sale); } else if (antes && antes.split("|")[1] !== cel) await redis(["DEL", buzon(u.c)]);
  const t = Buffer.from(JSON.stringify({ u: n, s, m: marca(u), v: Date.now() + DIAS_SESION * 864e5 })).toString("base64url");
  res.setHeader("Set-Cookie", galleta(t + "." + firma(t), DIAS_SESION * 86400));
  return { rol: u.rol, c: u.c ?? -1, u: n, s };
}

// ---------- Avisos al celular (Web Push, RFC 8291 y 8292) ----------
const CLAVES = JSON.parse(process.env.AVISOS || "null"), SITIO = "https://luto-envios.vercel.app"; // {pub, priv} en base64url
const DESTINO = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w-]+\.notify\.windows\.com)\//;
export function cifrar(texto, p256dh, auth, fijo = {}) {
  const ec = createECDH("prime256v1"); if (fijo.priv) ec.setPrivateKey(fijo.priv); else ec.generateKeys();
  const mia = ec.getPublicKey(), suya = Buffer.from(p256dh, "base64url"), sal = fijo.sal || randomBytes(16);
  const llave = (clave, s, info, n) => Buffer.from(hkdfSync("sha256", clave, s, info, n));
  const ikm = llave(ec.computeSecret(suya), Buffer.from(auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), suya, mia]), 32);
  const c = createCipheriv("aes-128-gcm", llave(ikm, sal, "Content-Encoding: aes128gcm\0", 16), llave(ikm, sal, "Content-Encoding: nonce\0", 12));
  return Buffer.concat([sal, Buffer.from([0, 0, 16, 0, mia.length]), mia, c.update(texto + "\x02"), c.final(), c.getAuthTag()]);
}
export function permiso(destino, claves = CLAVES) {
  const pub = Buffer.from(claves.pub, "base64url"), b = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const k = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url"), d: claves.priv } });
  const t = b({ typ: "JWT", alg: "ES256" }) + "." + b({ aud: new URL(destino).origin, exp: Math.floor(Date.now() / 1000) + 36000, sub: SITIO });
  return `vapid t=${t}.${sign("sha256", Buffer.from(t), { key: k, dsaEncoding: "ieee-p1363" }).toString("base64url")}, k=${claves.pub}`;
}
const buzon = (c) => "luto:avisos:" + (c < 0 ? "local" : c);
async function notificar({ para, t, b }) { // si falla no afecta al pedido
  try {
    const [h] = await redis(["HGETALL", buzon(para)]), l = Array.isArray(h) ? h : Object.entries(h || {}).flat(), muertos = [];
    await Promise.all(l.map(async (x, i) => {
      if (i % 2) return; const s = JSON.parse(l[i + 1]);
      const r = await fetch(s.e, { method: "POST", signal: AbortSignal.timeout(4000), headers: { Authorization: permiso(s.e), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "3600", Urgency: "high" }, body: cifrar(JSON.stringify({ t, b }), s.k, s.a) }).catch(() => null);
      if (r && (r.status === 404 || r.status === 410)) muertos.push(x);
    }));
    if (muertos.length) await redis(["HDEL", buzon(para), ...muertos]);
  } catch (e) { console.error("aviso", e.message); }
}
async function callar(s) { // los anotados antes de guardar la sesión no se distinguen: se borran y se anotan solos al abrir la app
  const [h] = await redis(["HGETALL", buzon(-1)]), l = Array.isArray(h) ? h : Object.entries(h || {}).flat(), x = l.filter((_, i) => { if (i % 2) return false; const a = JSON.parse(l[i + 1]); return !a.s || a.s === s; });
  if (x.length) await redis(["HDEL", buzon(-1), ...x]);
}
const campoDe = (e) => createHash("sha256").update(e).digest("hex").slice(0, 16);
async function suscribir(b, yo) {
  const s = b.sub || {}, e = String(s.endpoint || "");
  if (e.length > 1000 || !DESTINO.test(e)) throw new Aviso("Este navegador no permite avisos.");
  if (b.quitar) { await redis(["HDEL", buzon(yo.c), campoDe(e)]); return; }
  const k = String(s.keys?.p256dh || ""), a = String(s.keys?.auth || "");
  if (Buffer.from(k, "base64url").length !== 65 || Buffer.from(a, "base64url").length !== 16) throw new Aviso("Este navegador no permite avisos.");
  const [n] = await redis(["HLEN", buzon(yo.c)]); if (n >= 8) await redis(["DEL", buzon(yo.c)]); // quedaron celulares viejos: se vuelven a anotar solos al abrir
  // un celular recibe solo los avisos del usuario con el que entró por última vez
  await redis(...[-1, 0, 1, 2].filter((c) => c !== yo.c).map((c) => ["HDEL", buzon(c), campoDe(e)]), ["HSET", buzon(yo.c), campoDe(e), JSON.stringify({ e, k, a, s: yo.s })], ["EXPIRE", buzon(yo.c), String(60 * 86400)]);
}
const lugarDe = (o) => o.calle + (o.alt ? " " + o.alt : "") + (o.esq ? " y " + o.esq : "");
function aviso(a, o, yo) { // a quién hay que avisarle de cada acción
  if (!o) return null;
  if (yo.rol === "cadete") return a === "obs" || a === "no" ? { para: -1, t: `Cadete ${yo.c + 1}: ` + (a === "no" ? "no se entregó, " + o.mot : o.obs.at(-1).t), b: lugarDe(o) } : null;
  const t = { crear: "Te llegó un pedido", asignar: "Te llegó un pedido", editar: "Cambió un pedido", verif: "Transferencia recibida", borrar: "Se borró un pedido" }[a];
  return t && o.cad >= 0 && VIVO.includes(o.st) ? { para: o.cad, t, b: lugarDe(o) } : null;
}

// ---------- Datos ----------
const txt = (v, n) => String(v ?? "").trim().slice(0, n);
const num = (v, max) => { const n = Math.round(+v); return Number.isFinite(n) && n >= 0 && n <= max ? n : 0; };
function pedido(p = {}) {
  const x = +p.x, y = +p.y;
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 4e4 || Math.abs(y) > 4e4) throw new Aviso("Marcá el lugar en el mapa.");
  const o = { calle: txt(p.calle, 80), alt: txt(p.alt, 10), esq: txt(p.esq, 80), ref: txt(p.ref, 160), nom: txt(p.nom, 60), tel: txt(p.tel, 30), items: txt(p.items, 1500),
    total: num(p.total, 1e8), con: num(p.con, 1e8), cob: [0, 1, 2].includes(p.cob) ? p.cob : 2, x: Math.round(x), y: Math.round(y),
    ...(p.envio === undefined ? {} : { envio: num(p.envio, 1e6) }), ...(SEG.test(p.seg) ? { seg: p.seg } : {}) }; // una pantalla vieja no lo manda: no se pisa el que había
  if (!o.calle || !o.items) throw new Aviso("Falta la calle o qué pidió.");
  if (o.cob === 1 && !o.total) throw new Aviso("Falta el total a cobrar.");
  return o;
}
async function lugar(c, sin) {
  if (!Number.isInteger(c) || c < -1 || c >= CADETES) throw new Aviso("Cadete inválido.");
  if (c >= 0 && (await leer()).o.filter((o) => o.cad === c && VIVO.includes(o.st) && o.id !== sin).length >= MAX_POR_CADETE) throw new Aviso(`Ese cadete ya tiene ${MAX_POR_CADETE} pedidos.`, 409);
}
const poner = (o, c) => { o.cad = c; o.st = c < 0 ? "sin" : "pend"; o.h = 0; o.mot = ""; delete o.cerr; delete o.sale; };
const cuando = (b) => { const n = +b.h, a = Date.now(); return n > a - 432e5 && n <= a ? Math.round(n) : a; }; // la hora del toque, aunque haya llegado más tarde
const hoy = (t) => new Date(t - 3 * 36e5).toISOString().slice(0, 10); // fecha en Argentina
async function archivar(e) { // lo terminado hace rato pasa al historial, así la pantalla sigue liviana
  const viejo = e.o.filter((o) => (o.st === "ok" && (o.cob !== 1 || o.rend) || o.st === "no" && o.cerr) && Date.now() - o.h > HORAS_VISIBLE * 36e5);
  if (!viejo.length) return e;
  await redis(...viejo.slice(0, 40).flatMap((o) => { const k = "luto:dia:" + hoy(o.h); return [...(o.seg ? [soltar(o, JSON.stringify(publico(o)))] : []), ["HSET", k, String(o.id), JSON.stringify(o)], ["EXPIRE", k, String(DIAS_HISTORIAL * 86400)], ["HDEL", K, "o:" + o.id]]; }));
  const [v] = await redis(["HINCRBY", K, "v", "1"]);
  return { ...e, v, o: e.o.filter((o) => !viejo.slice(0, 40).includes(o)) };
}

const LOCAL = {
  async crear(b) {
    const d = pedido(b.o), c = b.cad ?? -1, k = b.k ? ["luto:alta:" + txt(b.k, 40)] : [];
    const [ya] = k.length ? await redis(["GET", ...k]) : [];
    if (ya) { // ya había entrado y se perdió la respuesta: vale lo último que se escribió
      await lugar(c, +ya);
      const q = await cambiar(ya, (o) => { if (o.st !== "sin" && o.st !== "pend") return; Object.assign(o, d); if (o.cad !== c) poner(o, c); }); await enlazar(q, ya); return;
    }
    await lugar(c);
    const [id] = await redis(["HINCRBY", K, "n", "1"]);
    const o = { id, t: Date.now(), seg: codigoNuevo(), ...d, obs: [] }; poner(o, c);
    const [ok] = await redis(["EVAL", ALTA, String(1 + k.length), K, ...k, "o:" + id, JSON.stringify(o), String(id)]);
    if (ok === 1) await enlazar(o, id);
    return ok === 1 ? o : undefined;
  },
  editar: (b) => { const d = pedido(b.o); return cambiar(b.id, (o) => { if (o.rend || o.st === "ok" || o.st === "no") throw new Aviso("Ese pedido ya terminó.", 409); if (o.st === "llego" && (o.x !== d.x || o.y !== d.y)) o.st = "camino"; Object.assign(o, d); }); },
  async borrar(b) {
    const o = await cambiar(b.id, (o) => { if (o.st === "ok") throw new Aviso("Ya se entregó, no se puede borrar.", 409); return null; });
    if (o.seg) { const otro = (await leer()).o.find((x) => x.seg === o.seg); await redis(soltar(o, otro ? String(otro.id) : '{"st":"baja"}')); } // cargado dos veces: el link sigue al que quedó
    return o;
  },
  async asignar(b) { await lugar(b.cad, b.id); return cambiar(b.id, (o) => { if (o.st === "pend" && o.cad === b.cad) return; if (!["sin", "pend", "no"].includes(o.st)) throw new Aviso("El cadete ya salió con ese pedido.", 409); poner(o, b.cad); }); },
  verif: (b) => cambiar(b.id, (o) => { if (o.cob === 2) o.cob = 0; }),
  cerrar: (b) => cambiar(b.id, (o) => { if (o.st === "no") o.cerr = true; }),
  visto: (b) => cambiar(b.id, (o) => { o.obs.slice(0, b.n ?? 99).forEach((x) => { x.v = 1; }); }),
  async cortar(b) { // cierra la sesión de un cadete, por si perdió el celular o la dejó abierta
    const l = Object.entries(usuarios()).filter(([, u]) => u.rol === "cadete" && u.c === b.c).map(([n]) => n); if (!l.length) throw new Aviso("Cadete inválido.");
    await redis(...l.map((n) => ["HSET", K, "s:" + n, CERRADA]), ["DEL", buzon(b.c)], ["HSET", K, "c:" + b.c, JSON.stringify({ on: false })], ["HINCRBY", K, "v", "1"]);
  },
  async rinde(b) { for (const o of (await leer()).o) if (o.cad === b.c && o.st === "ok" && o.cob === 1 && !o.rend && (!Array.isArray(b.ids) || b.ids.includes(o.id))) await cambiar(o.id, (x) => { x.rend = Date.now(); }); },
};
const propio = (yo, id, fn) => cambiar(id, (o) => { if (o.cad !== yo.c) throw new Aviso("Ese pedido ya no es tuyo.", 409); return fn(o); });
const debe = (o, ...st) => { if (!st.includes(o.st)) throw new Aviso("Ese pedido cambió. Fijate cómo quedó.", 409); };
// después de cerrar una entrega arranca sola la siguiente del mismo viaje
const seguir = async (b, yo) => { if (Number.isInteger(b.sig)) try { await propio(yo, b.sig, (o) => { if (o.st === "pend" && o.sale) o.st = "camino"; }); } catch (e) { if (!(e instanceof Aviso)) throw e; } };
const CADETE = {
  async ir(b, yo) {
    const l = (await leer()).o.filter((o) => o.cad === yo.c && VIVO.includes(o.st)), sigue = l.some((o) => o.st !== "pend");
    if (!l.some((o) => o.id === b.id)) throw new Aviso("Ese pedido cambió. Fijate cómo quedó.", 409);
    // al salir se lleva todo lo que tiene; lo que le asignen después queda para la próxima salida
    for (const o of l) if (o.id !== b.id && (o.st !== "pend" || !sigue)) await propio(yo, o.id, (x) => { if (VIVO.includes(x.st)) { x.st = "pend"; x.sale = 1; } });
    await propio(yo, b.id, (o) => { debe(o, "pend", "camino"); o.st = "camino"; o.sale = 1; });
  },
  llegue: (b, yo) => propio(yo, b.id, (o) => { debe(o, "camino", "llego"); o.st = "llego"; }),
  async ok(b, yo) { await propio(yo, b.id, (o) => { debe(o, "camino", "llego"); o.st = "ok"; o.h = cuando(b); }); await seguir(b, yo); },
  async no(b, yo) { const r = await propio(yo, b.id, (o) => { debe(o, "camino", "llego"); o.mot = txt(b.t, 300); if (!o.mot) throw new Aviso("Falta el motivo."); o.st = "no"; o.h = cuando(b); }); await seguir(b, yo); return r; },
  async reabrir(b, yo) {
    await propio(yo, b.id, (o) => { debe(o, "ok", "no"); if (o.rend || o.cerr) throw new Aviso("El local ya lo cerró.", 409); o.st = "llego"; o.h = 0; o.mot = ""; });
    for (const o of (await leer()).o) if (o.cad === yo.c && o.id !== b.id && ["camino", "llego"].includes(o.st)) await propio(yo, o.id, (x) => { if (VIVO.includes(x.st)) x.st = "pend"; });
  },
  obs: (b, yo) => propio(yo, b.id, (o) => { const t = txt(b.t, 300); if (!t) throw new Aviso("Escribí la observación."); if (b.k && o.obs.some((x) => x.k === b.k)) return; if (o.obs.length > 30) throw new Aviso("Ese pedido ya tiene muchas observaciones."); o.obs.push({ t, h: cuando(b), ...(b.k ? { k: txt(b.k, 40) } : {}) }); }),
  async gps(b, yo, e) { // e: lo que se acaba de leer, para no consultar la base dos veces
    const p = b.p, bien = p && Number.isFinite(+p.x) && Number.isFinite(+p.y) && Math.abs(p.x) < 1e6 && Math.abs(p.y) < 1e6;
    const c = { on: !!b.on, u: Date.now(), ...(b.av ? { av: 1 } : {}), ...(bien ? { x: Math.round(p.x), y: Math.round(p.y), t: Date.now() } : {}) };
    const { x, y, t } = e.c[yo.c]; if (!bien && t) Object.assign(c, { x, y, t });
    await redis(["HSET", K, "c:" + yo.c, JSON.stringify(c)]); e.c[yo.c] = c;
  },
};
function vista(e, { rol, c: mio }) {
  const yo = { rol, c: mio };
  if (rol === "local") { // ses: el cadete tiene su cuenta abierta en algún celular
    const us = Object.entries(usuarios()), abierta = (i) => us.some(([n, x]) => x.rol === "cadete" && x.c === i && +(e.s[n] || "").split("|")[2]);
    return { yo, v: e.v, ahora: Date.now(), av: CLAVES?.pub, o: e.o, c: e.c.map((c, i) => ({ ...c, ses: abierta(i) })) };
  }
  return { yo, v: e.v, ahora: Date.now(), av: CLAVES?.pub, o: e.o.filter((o) => o.cad === yo.c), c: e.c.map((c, i) => (i === yo.c ? c : { on: false })) };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const cli = req.method === "GET" && /^\/estado\/([a-z0-9]{12})$/.exec(String(req.url).split("?")[0]);
    if (cli) return res.status(200).json(await seguimiento({ p: cli[1] })); // el seguimiento del cliente: solo lectura y sin sesión
    if (req.method !== "POST") throw new Aviso("Método no permitido.", 405);
    if (!/^application\/json/.test(req.headers["content-type"] || "")) throw new Aviso("Formato inválido.", 415);
    const org = req.headers.origin; if (org && new URL(org).host !== req.headers.host) throw new Aviso("Origen no permitido.", 403);
    if (!process.env.SECRETO || !process.env.USUARIOS) throw new Aviso("Falta configurar los usuarios.", 503);
    const b = req.body && typeof req.body === "object" ? req.body : {}, a = String(b.a || "");
    if (a === "entrar") { const yo = await entrar(req, res, b); return res.status(200).json(vista(await leer(), yo)); }
    if (a === "salir") { const yo = sesion(req); if (yo) await cerrar(yo); res.setHeader("Set-Cookie", galleta("", 0)); return res.status(200).json({}); }
    if (a === "seguir") return res.status(200).json(await seguimiento(b)); // sin usuario: alcanza con el código del link
    const yo = sesion(req); if (!yo) throw new Aviso("Entrá con tu usuario.", 401);
    // consultar y mandar la ubicación ya leen todo: la sesión sale de ahí, sin otra consulta
    let e = a === "estado" && yo.rol === "local" ? await leerJuntos() : a === "estado" || a === "gps" ? await leer() : null;
    await vigente(yo, e ? e.s[yo.u] : (await redis(["HGET", K, "s:" + yo.u]))[0], celular(b));
    if (a === "dia") {
      if (yo.rol !== "local") throw new Aviso("No permitido.", 403);
      if (!/^\d{4}-\d\d-\d\d$/.test(b.d)) throw new Aviso("Fecha inválida.");
      const [h] = await redis(["HGETALL", "luto:dia:" + b.d]), p = Array.isArray(h) ? h.filter((_, i) => i % 2) : Object.values(h || {});
      return res.status(200).json({ o: p.map((x) => JSON.parse(x)) });
    }
    let av = null;
    if (a === "avisos") await suscribir(b, yo);
    else if (a !== "estado") { const A = yo.rol === "local" ? LOCAL : CADETE; if (!Object.hasOwn(A, a)) throw new Aviso("No permitido.", 403); av = CLAVES && aviso(a, await A[a](b, yo, e), yo); }
    e = e || await leer(); if (yo.rol === "local" && a === "estado") e = await archivar(e);
    if (av) { // se manda después de responder, para no demorar la pantalla
      const p = notificar(av), seguirVivo = globalThis[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil;
      if (seguirVivo) seguirVivo(p); else await p;
    }
    return res.status(200).json(vista(e, yo));
  } catch (err) {
    if (!(err instanceof Aviso)) console.error(err);
    return res.status(err.status || 500).json({ error: err instanceof Aviso ? err.message : "Algo falló. Probá de nuevo." });
  }
}
