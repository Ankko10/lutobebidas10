// API de Luto Envíos. Un solo punto de entrada: POST /api con {a: acción, ...}.
// Variables: USUARIOS e INGRESOS (JSON con usuario → rol y hash scrypt), SECRETO (firma de la sesión) AVISOS (claves de las notificaciones) y las de Upstash Redis.
import { scryptSync, timingSafeEqual, createHmac, createHash, createECDH, createPrivateKey, createCipheriv, hkdfSync, randomBytes, sign } from "node:crypto";

const DIAS_SESION = 30, HORAS_VISIBLE = 12, DIAS_HISTORIAL = 90, MAX_POR_CADETE = 5, CADETES = 3;
const VIVO = ["pend", "camino", "llego"];
const env = (fin) => { const k = Object.keys(process.env).find((x) => x.endsWith(fin)); return k && process.env[k]; };
class Aviso extends Error { constructor(m, s = 400) { super(m); this.status = s; } }

// ---------- Redis (REST de Upstash) ----------
let marcaBase = ""; // Upstash puede leer de una copia atrasada: con su marca, lo que se lee después de guardar ya lo incluye
async function redis(...cmds) {
  const url = env("KV_REST_API_URL") || env("UPSTASH_REDIS_REST_URL"), tok = env("KV_REST_API_TOKEN") || env("UPSTASH_REDIS_REST_TOKEN");
  if (!url || !tok) throw new Aviso("Falta conectar la base de datos.", 503);
  const r = await fetch(url.replace(/\/$/, "") + "/pipeline", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", ...(marcaBase ? { "upstash-sync-token": marcaBase } : {}) }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Aviso("La base de datos no responde. Probá de nuevo.", 503);
  marcaBase = r.headers.get("upstash-sync-token") || marcaBase;
  return (await r.json()).map((x) => { if (x.error) throw new Error(x.error); return x.result; });
}
const K = "luto:estado"; // hash: "o:<id>" pedido con envío, "r:<id>" pedido para retirar, "c:<n>" cadete, "n" último número, "s:<usuario>" sesión abierta, "v" cuántos cambios hubo (así la pantalla descarta una respuesta atrasada)
const CAS = "if redis.call('HGET',KEYS[1],ARGV[1])==ARGV[2] then if ARGV[3]=='' then redis.call('HDEL',KEYS[1],ARGV[1]) else redis.call('HSET',KEYS[1],ARGV[1],ARGV[3]) end for i=2,#KEYS do redis.call('HSET',KEYS[i],ARGV[2*i],ARGV[2*i+1]) end redis.call('HINCRBY',KEYS[1],'v',1) return 1 end return 0"; // KEYS[2..]: renglones de ingresos que se guardan en el mismo paso

// guarda el pedido, la marca de que ya entró y su ingreso en un solo paso: o quedan todos o ninguno
const ALTA = "if redis.call('EXISTS',KEYS[2])==1 then return 0 end redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]) redis.call('HINCRBY',KEYS[1],'v',1) redis.call('SET',KEYS[2],ARGV[3],'EX',86400) if KEYS[3] then redis.call('HSET',KEYS[3],ARGV[4],ARGV[5]) end return 1";

function armar(plano) { // HGETALL → {o:[...], c:[...]}
  const e = { v: 0, s: {}, o: [], r: [], c: Array.from({ length: CADETES }, () => ({ on: false })) };
  const p = Array.isArray(plano) ? plano : Object.entries(plano || {}).flat();
  for (let i = 0; i < p.length; i += 2) {
    if (p[i].startsWith("o:")) e.o.push(JSON.parse(p[i + 1]));
    else if (p[i].startsWith("r:")) e.r.push(JSON.parse(p[i + 1]));
    else if (p[i].startsWith("c:")) e.c[+p[i].slice(2)] = JSON.parse(p[i + 1]);
    else if (p[i].startsWith("s:")) e.s[p[i].slice(2)] = p[i + 1];
    else if (p[i] === "v") e.v = +p[i + 1];
  }
  e.o.sort((a, b) => a.id - b.id); e.r.sort((a, b) => a.id - b.id);
  return e;
}
const leer = async () => armar((await redis(["HGETALL", K]))[0]);

// Cambia un pedido sin pisar lo que otro haya guardado en el medio.
async function cambiar(id, fn, yo, mot = "", falso = false) {
  const campo = /^r:\d{1,9}$/.test(id) ? id : "o:" + (id | 0);
  for (let i = 0; i < 4; i++) {
    const [txt] = await redis(["HGET", K, campo]);
    if (!txt) throw new Aviso("Ese pedido ya no está.", 409);
    const o = JSON.parse(txt), nuevo = fn(o), ing = asentar(o, yo, nuevo === null, mot, falso);
    const [ok] = await redis(["EVAL", CAS, String(1 + ing.length), K, ...ing.map((x) => LIBRO + x.d), campo, txt, nuevo === null ? "" : JSON.stringify(o), ...ing.flatMap((x) => [x.i, JSON.stringify(x)])]);
    if (ok === 1) return o;
  }
  throw new Aviso("Alguien cambió ese pedido al mismo tiempo. Probá de nuevo.", 409);
}

// ---------- Ingresos ----------
// Un renglón por cobro confirmado, en "luto:ing:<día>" y sin vencimiento. Nunca se borra: si algo cambia, se anula con el motivo y se anota otro.
// Renglón: g de dónde vino (sin g: envío; "r": retiro; "t": venta en la tienda), i número, d día, h hora, m medio, p productos, e envío, q quién; x motivo, xq y xh si se anuló; c si el pedido se canceló con la plata ya recibida.
const LIBRO = "luto:ing:", BILLETERAS = { mp: "Mercado Pago", nx: "Naranja X" };
const sinVer = (o) => o.cob === 2 || o.cob === 0 && !o.bil; // transferencia que nadie confirmó en una billetera
const diaCaja = (t) => new Date(t - 9 * 36e5).toISOString().slice(0, 10); // el día va de 6 a 6, hora de Argentina
function asentar(o, yo, borrado, mot, falso) { // falso: el pedido estaba repetido o mal cargado, así que esa plata nunca entró; // deja en o.as el ingreso vigente del pedido y devuelve los renglones a guardar
  const m = falso ? "" : o.cob === 0 && o.bil && o.total ? o.bil : o.cob === 1 && o.st === "ok" ? "ef" : "", e = o.envio || 0, a = o.as, q = yo?.u || "", ya = Date.now(), l = [], g = o.ret ? { g: "r" } : {};
  if (borrado) l.push({ i: "b" + o.id, d: diaCaja(ya), h: ya, m: "", p: o.total, e, q, n: o.id, ...g, x: mot || "Sin motivo", xq: q, xh: ya });
  const c = borrado || o.st === "no" ? 1 : 0;
  if (a && (a.m !== m || a.p !== o.total || a.e !== e)) {
    l.push({ ...a, x: falso || !m && mot ? mot : !m ? a.m === "ef" ? "Se reabrió la entrega" : "Se cambió cómo pagó" : a.m !== m ? "Se corrigió el medio de pago" : "Se corrigió el monto", xq: q, xh: ya });
    delete o.as;
  }
  if (m && !o.as) { const h = m === "ef" ? o.h || ya : a && a.m !== "ef" ? a.h : ya; o.na = (o.na || 0) + 1; o.as = { i: o.id + "." + o.na, d: diaCaja(h), h, m, p: o.total, e, q, n: o.id, ...g, ...(c ? { c } : {}) }; l.push(o.as); }
  else if (o.as && (o.as.c || 0) !== c) { o.as = { ...o.as, c }; l.push(o.as); }
  return l;
}
const valores = (h) => (Array.isArray(h) ? h.filter((_, i) => i % 2) : Object.values(h || {})).map((x) => JSON.parse(x));

// ---------- Sesión ----------
const usuarios = () => ({ ...JSON.parse(process.env.USUARIOS || "{}"), ...JSON.parse(process.env.INGRESOS || "{}") });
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
// Una cuenta se usa en un solo celular a la vez. Se guarda "sesión|celular|última vez"; con hora 0 está cerrada.
// Si el celular se perdió, el local cierra la del cadete; cualquier cuenta se libera sola tras HORAS_LIBRE sin usarse.
const HORAS_LIBRE = 12, CERRADA = "-|-|0", LEE = "return redis.call('HGET',KEYS[1],ARGV[1])";
const TOMA = "local s=redis.call('HGET',KEYS[1],ARGV[1]) if s then local d,t=string.match(s,'^[^|]*|([^|]*)|(%d+)$') if tonumber(t)>tonumber(ARGV[3]) and (ARGV[4]=='' or d~=ARGV[4]) then return 0 end end redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]) return 1";
const celular = (b) => (/^[a-z0-9]{8,40}$/.test(b.cel) ? b.cel : "");
const tomar = async (u, s, cel) => (await redis(["EVAL", TOMA, "1", K, "s:" + u, `${s}|${cel}|${Date.now()}`, String(Date.now() - HORAS_LIBRE * 36e5), cel]))[0] === 1;
async function vigente(yo, guardada, cel) { // corta si la cuenta ya no está abierta en este celular
  if (guardada?.split("|")[0] !== yo.s) [guardada] = await redis(["EVAL", LEE, "1", K, "s:" + yo.u]); // la copia leída pudo venir atrasada
  if (!guardada) { // sesión de antes de esta regla: queda con la cuenta la primera que aparece
    if (await tomar(yo.u, yo.s, cel)) return;
    [guardada] = await redis(["EVAL", LEE, "1", K, "s:" + yo.u]); // otro pedido la anotó recién: puede ser este mismo celular
  }
  const [s, d, t] = (guardada || "").split("|");
  if (s !== yo.s) throw new Aviso(+t ? "Tu cuenta se abrió en otro celular." : "Se cerró la sesión. Entrá de nuevo.", 401);
  if (Date.now() - t > 18e5) await redis(["EVAL", CAS, "1", K, "s:" + yo.u, guardada, `${s}|${d || cel}|${Date.now()}`]);
}
async function cerrar(yo) { const [v] = await redis(["HGET", K, "s:" + yo.u]); if (!v || v.startsWith(yo.s + "|")) await redis(["HSET", K, "s:" + yo.u, CERRADA]); }
const galleta = (v, seg) => `s=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seg}`;
const AVISA = ["local", "cadete"]; // los únicos que reciben avisos en el celular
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
  if (!await tomar(n, s, cel)) throw new Aviso("Esta cuenta está abierta en otro celular o navegador. Tocá Salir ahí para usarla acá. " + (u.rol === "cadete" ? "Si no lo tenés, pedile al local que cierre esa sesión." : `Si no lo tenés, se libera a las ${HORAS_LIBRE} horas sin usarse.`), 409);
  if (AVISA.includes(u.rol) && antes && antes.split("|")[1] !== cel) await redis(["DEL", buzon(u.c ?? -1)]); // el celular anterior deja de recibir avisos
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
const campoDe = (e) => createHash("sha256").update(e).digest("hex").slice(0, 16);
async function suscribir(b, yo) {
  if (!AVISA.includes(yo.rol)) return;
  const s = b.sub || {}, e = String(s.endpoint || "");
  if (e.length > 1000 || !DESTINO.test(e)) throw new Aviso("Este navegador no permite avisos.");
  if (b.quitar) { await redis(["HDEL", buzon(yo.c), campoDe(e)]); return; }
  const k = String(s.keys?.p256dh || ""), a = String(s.keys?.auth || "");
  if (Buffer.from(k, "base64url").length !== 65 || Buffer.from(a, "base64url").length !== 16) throw new Aviso("Este navegador no permite avisos.");
  const [n] = await redis(["HLEN", buzon(yo.c)]); if (n >= 8) await redis(["DEL", buzon(yo.c)]); // quedaron celulares viejos: se vuelven a anotar solos al abrir
  // un celular recibe solo los avisos del usuario con el que entró por última vez
  await redis(...[-1, 0, 1, 2].filter((c) => c !== yo.c).map((c) => ["HDEL", buzon(c), campoDe(e)]), ["HSET", buzon(yo.c), campoDe(e), JSON.stringify({ e, k, a })], ["EXPIRE", buzon(yo.c), String(60 * 86400)]);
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
    total: num(p.total, 1e8), con: num(p.con, 1e8), cob: [0, 1, 2].includes(p.cob) ? p.cob : 2, ...(p.cob === 0 && Object.hasOwn(BILLETERAS, p.bil) ? { bil: p.bil } : {}), x: Math.round(x), y: Math.round(y),
    ...(p.envio === undefined ? {} : { envio: num(p.envio, 1e6) }) }; // una pantalla vieja no lo manda: no se pisa el que había
  if (!o.calle || !o.items) throw new Aviso("Falta la calle o qué pidió.");
  if (o.cob === 1 && !o.total) throw new Aviso("Falta el total a cobrar.");
  return o;
}
function retiro(p = {}) { // pedido que se pasa a buscar: sin dirección ni envío
  const o = { nom: txt(p.nom, 60), tel: txt(p.tel, 30), items: txt(p.items, 1500), total: num(p.total, 1e8), cob: [0, 1, 2].includes(p.cob) ? p.cob : 1, ...(p.cob === 0 && Object.hasOwn(BILLETERAS, p.bil) ? { bil: p.bil } : {}) };
  if (!o.items) throw new Aviso("Falta qué pidió."); if (!o.total) throw new Aviso("Falta el total."); if (o.cob === 0 && !o.bil) throw new Aviso("Falta en qué billetera pagó.");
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
  const listos = e.r.filter((o) => o.st === "ok" && Date.now() - o.h > HORAS_VISIBLE * 36e5).slice(0, 40);
  if (listos.length) { await redis(...listos.flatMap((o) => { const k = "luto:ret:" + hoy(o.h); return [["HSET", k, String(o.id), JSON.stringify(o)], ["EXPIRE", k, String(DIAS_HISTORIAL * 86400)], ["HDEL", K, "r:" + o.id]]; })); e = { ...e, r: e.r.filter((o) => !listos.includes(o)) }; }
  const viejo = e.o.filter((o) => (o.st === "ok" && !sinVer(o) && (o.cob !== 1 || o.rend) || o.st === "no" && o.cerr) && Date.now() - o.h > HORAS_VISIBLE * 36e5);
  if (!viejo.length) return e;
  await redis(...viejo.slice(0, 40).flatMap((o) => { const k = "luto:dia:" + hoy(o.h); return [["HSET", k, String(o.id), JSON.stringify(o)], ["EXPIRE", k, String(DIAS_HISTORIAL * 86400)], ["HDEL", K, "o:" + o.id]]; }));
  const [v] = await redis(["HINCRBY", K, "v", "1"]);
  return { ...e, v, o: e.o.filter((o) => !viejo.slice(0, 40).includes(o)) };
}

const volcar = (o, d) => { if (d.cob !== 0) delete o.bil; Object.assign(o, d); };
const anotado = (o, ing, k) => ["EVAL", ALTA, String(2 + ing.length), K, k, ...ing.map((x) => LIBRO + x.d), (o.ret ? "r:" : "o:") + o.id, JSON.stringify(o), String(o.id), ...ing.flatMap((x) => [x.i, JSON.stringify(x)])];
const medio = (m) => { if (m !== "ef" && !Object.hasOwn(BILLETERAS, m)) throw new Aviso("Elegí cómo pagó."); return m; };
const esRetiro = (id) => { if (!/^r:\d{1,9}$/.test(id)) throw new Aviso("Retiro inválido."); return id; };
const UNA = "if redis.call('HSETNX',KEYS[2],ARGV[1],ARGV[2])==1 then redis.call('HINCRBY',KEYS[1],'v',1) end return 1"; // la misma venta mandada dos veces queda una sola
// lo que se cobra en el mostrador: retiros y ventas en el momento. Lo puede hacer la caja o el local
const MOSTRADOR = {
  retirar: (b, yo) => cambiar(esRetiro(b.id), (o) => {
    if (o.st === "ok") return; // ya estaba: se mandó dos veces
    if (sinVer(o) || o.cob === 1) { const m = medio(b.m); o.enMano = 1; o.cob = m === "ef" ? 1 : 0; if (m !== "ef") o.bil = m; }
    o.st = "ok"; o.h = cuando(b);
  }, yo),
  volver: (b, yo) => cambiar(esRetiro(b.id), (o) => { if (o.st !== "ok") return; o.st = "esp"; o.h = 0; if (o.enMano) { o.cob = 1; delete o.bil; delete o.enMano; } }, yo, "Se deshizo el retiro"),
  async vender(b, yo) {
    const p = num(b.p, 1e8), h = cuando(b), k = txt(b.k, 40); if (!p) throw new Aviso("Falta el monto."); if (!/^\w+$/.test(k)) throw new Aviso("Venta inválida.");
    const x = { i: "t" + k, d: diaCaja(h), h, m: medio(b.m), p, e: 0, q: yo.u, g: "t" };
    await redis(["EVAL", UNA, "2", K, LIBRO + x.d, x.i, JSON.stringify(x)]);
  },
  async anular(b, yo) { // solo ventas de la tienda; lo demás se corrige desde su pedido
    const i = txt(b.i, 41), d = String(b.d), t = txt(b.t, 120); if (!/^t\w+$/.test(i) || !/^\d{4}-\d\d-\d\d$/.test(d)) throw new Aviso("Venta inválida."); if (!t) throw new Aviso("Falta el motivo.");
    const [v] = await redis(["HGET", LIBRO + d, i]); if (!v) throw new Aviso("No encuentro esa venta.", 409);
    const x = JSON.parse(v); if (x.x) return;
    await redis(["HSET", LIBRO + d, i, JSON.stringify({ ...x, x: t, xq: yo.u, xh: Date.now() })], ["HINCRBY", K, "v", "1"]);
  },
};
const LOCAL = {
  ...MOSTRADOR,
  async retiro(b, yo) { // cargar un pedido para retirar, o editarlo si trae id
    const d = retiro(b.o); if (b.id) { await cambiar(esRetiro(b.id), (o) => { if (o.st === "ok") throw new Aviso("Ese pedido ya se retiró.", 409); volcar(o, d); }, yo); return; }
    const k = "luto:alta:" + (txt(b.k, 40) || randomBytes(9).toString("hex")), [ya] = await redis(["GET", k]);
    if (ya) { await cambiar("r:" + ya, (o) => { if (o.st !== "ok") volcar(o, d); }, yo); return; }
    const [id] = await redis(["HINCRBY", K, "n", "1"]), o = { id, ret: 1, t: Date.now(), ...d, st: "esp", h: 0 };
    await redis(anotado(o, asentar(o, yo), k));
  },
  quitar: (b, yo) => cambiar(esRetiro(b.id), (o) => { if (o.st === "ok") throw new Aviso("Ya se retiró, no se puede borrar.", 409); return null; }, yo, txt(b.t, 120), !!b.falso && !!b.t),
  async crear(b, yo) {
    const d = pedido(b.o), c = b.cad ?? -1, k = b.k ? ["luto:alta:" + txt(b.k, 40)] : ["luto:alta:" + randomBytes(9).toString("hex")];
    const [ya] = b.k ? await redis(["GET", ...k]) : [];
    if (ya) { // ya había entrado y se perdió la respuesta: vale lo último que se escribió
      await lugar(c, +ya);
      await cambiar(ya, (o) => { if (o.st !== "sin" && o.st !== "pend") return; volcar(o, d); if (o.cad !== c) poner(o, c); }, yo); return;
    }
    await lugar(c);
    const [id] = await redis(["HINCRBY", K, "n", "1"]);
    const o = { id, t: Date.now(), ...d, obs: [] }; poner(o, c);
    const [ok] = await redis(anotado(o, asentar(o, yo), k[0]));
    return ok === 1 ? o : undefined;
  },
  editar: (b, yo) => { const d = pedido(b.o); return cambiar(b.id, (o) => { if (o.rend || o.st === "ok" || o.st === "no") throw new Aviso("Ese pedido ya terminó.", 409); if (o.st === "llego" && (o.x !== d.x || o.y !== d.y)) o.st = "camino"; volcar(o, d); }, yo); },
  borrar: (b, yo) => cambiar(b.id, (o) => { if (o.st === "ok") throw new Aviso("Ya se entregó, no se puede borrar.", 409); return null; }, yo, txt(b.t, 120), !!b.falso && !!b.t),
  async asignar(b, yo) { await lugar(b.cad, b.id); return cambiar(b.id, (o) => { if (o.st === "pend" && o.cad === b.cad) return; if (!["sin", "pend", "no"].includes(o.st)) throw new Aviso("El cadete ya salió con ese pedido.", 409); poner(o, b.cad); }, yo); },
  async verif(b, yo) { // confirma en qué billetera entró; también sirve para corregirla
    if (!Object.hasOwn(BILLETERAS, b.bil)) throw new Aviso("Elegí en qué billetera entró. Si no te aparece, cerrá la app y volvé a abrirla.");
    let nueva; const o = await cambiar(b.id, (o) => {
      if (o.cob === 1 && !(o.ret && o.st === "esp")) throw new Aviso("Ese pedido figura en efectivo.", 409);
      nueva = sinVer(o); if (!o.total) o.total = num(b.total, 1e8); if (!o.total) throw new Aviso("Falta el total.");
      o.cob = 0; o.bil = b.bil;
    }, yo);
    return nueva ? o : undefined; // al corregir la billetera no se le avisa otra vez al cadete
  },
  cerrar: (b, yo) => cambiar(b.id, (o) => { if (o.st === "no") o.cerr = true; }, yo),
  visto: (b) => cambiar(b.id, (o) => { o.obs.slice(0, b.n ?? 99).forEach((x) => { x.v = 1; }); }),
  async cortar(b) { // cierra la sesión de un cadete, por si perdió el celular o la dejó abierta
    const l = Object.entries(usuarios()).filter(([, u]) => u.rol === "cadete" && u.c === b.c).map(([n]) => n); if (!l.length) throw new Aviso("Cadete inválido.");
    await redis(...l.map((n) => ["HSET", K, "s:" + n, CERRADA]), ["DEL", buzon(b.c)], ["HSET", K, "c:" + b.c, JSON.stringify({ on: false })], ["HINCRBY", K, "v", "1"]);
  },
  async rinde(b, yo) { for (const o of (await leer()).o) if (o.cad === b.c && o.st === "ok" && o.cob === 1 && !o.rend && (!Array.isArray(b.ids) || b.ids.includes(o.id))) await cambiar(o.id, (x) => { x.rend = Date.now(); }, yo); },
};
const CAJA = { ...MOSTRADOR, verif: (b, yo) => LOCAL.verif({ ...b, id: esRetiro(b.id) }, yo) };
const propio = (yo, id, fn) => cambiar(id, (o) => { if (o.cad !== yo.c) throw new Aviso("Ese pedido ya no es tuyo.", 409); return fn(o); }, yo);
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
  async ok(b, yo) { await propio(yo, b.id, (o) => { debe(o, "camino", "llego");
    if (o.cob && [1, 2].includes(b.med)) { if (b.med === 1 && !o.total) throw new Aviso("Falta el total. Avisale al local."); o.cob = b.med; } // en la puerta pagó distinto a lo anotado
    o.st = "ok"; o.h = cuando(b); }); await seguir(b, yo); },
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
  if (rol === "caja") return { yo: { rol, c: -1 }, v: e.v, ahora: Date.now(), bils: BILLETERAS, o: [], c: [], r: e.r, dia: diaCaja(Date.now()), ing: e.ing || [] };
  if (rol === "jefe") return { yo: { rol, c: -1 }, v: e.v, ahora: Date.now(), bils: BILLETERAS, o: [], c: [], dia: diaCaja(Date.now()), ing: e.ing || [], // sin datos de clientes
    por: [...e.o, ...e.r].filter((o) => sinVer(o) && o.st !== "no").map((o) => ({ n: o.id, p: o.total, e: o.envio || 0, ok: o.st === "ok" ? 1 : 0 })),
    mano: e.c.map((_, c) => e.o.filter((o) => o.cad === c && o.st === "ok" && o.cob === 1 && !o.rend).reduce((s, o) => s + o.total + (o.envio || 0), 0)) };
  const yo = { rol, c: mio };
  if (rol === "local") { // ses: el cadete tiene su cuenta abierta en algún celular
    const us = Object.entries(usuarios()), abierta = (i) => us.some(([n, x]) => x.rol === "cadete" && x.c === i && +(e.s[n] || "").split("|")[2]);
    return { yo, v: e.v, ahora: Date.now(), av: CLAVES?.pub, bils: BILLETERAS, r: e.r, o: e.o, c: e.c.map((c, i) => ({ ...c, ses: abierta(i) })) };
  }
  return { yo, v: e.v, ahora: Date.now(), av: CLAVES?.pub, o: e.o.filter((o) => o.cad === yo.c), c: e.c.map((c, i) => (i === yo.c ? c : { on: false })) };
}

const conIngresos = async (e, yo) => { if (yo.rol === "jefe" || yo.rol === "caja") e.ing = valores((await redis(["HGETALL", LIBRO + diaCaja(Date.now())]))[0]); return e; };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "POST") throw new Aviso("Método no permitido.", 405);
    if (!/^application\/json/.test(req.headers["content-type"] || "")) throw new Aviso("Formato inválido.", 415);
    const org = req.headers.origin; if (org && new URL(org).host !== req.headers.host) throw new Aviso("Origen no permitido.", 403);
    if (!process.env.SECRETO || !process.env.USUARIOS) throw new Aviso("Falta configurar los usuarios.", 503);
    const b = req.body && typeof req.body === "object" ? req.body : {}, a = String(b.a || "");
    if (a === "entrar") { const yo = await entrar(req, res, b); return res.status(200).json(vista(await conIngresos(await leer(), yo), yo)); }
    if (a === "salir") { const yo = sesion(req); if (yo) await cerrar(yo); res.setHeader("Set-Cookie", galleta("", 0)); return res.status(200).json({}); }
    const yo = sesion(req); if (!yo) throw new Aviso("Entrá con tu usuario.", 401);
    // consultar y mandar la ubicación ya leen todo: la sesión sale de ahí, sin otra consulta
    let e = a === "estado" || a === "gps" ? await leer() : null;
    await vigente(yo, e ? e.s[yo.u] : (await redis(["HGET", K, "s:" + yo.u]))[0], celular(b));
    if (a === "dia") {
      if (yo.rol !== "local") throw new Aviso("No permitido.", 403);
      if (!/^\d{4}-\d\d-\d\d$/.test(b.d)) throw new Aviso("Fecha inválida.");
      return res.status(200).json({ o: valores((await redis(["HGETALL", "luto:dia:" + b.d]))[0]) });
    }
    if (a === "ingresos") { // los jefes miran cualquier período de hasta un mes
      if (yo.rol !== "jefe") throw new Aviso("No permitido.", 403);
      const t = Date.parse(b.d), n = b.n | 0; if (!/^\d{4}-\d\d-\d\d$/.test(b.d) || !t || n < 1 || n > 31) throw new Aviso("Fecha inválida.");
      const dias = Array.from({ length: n }, (_, i) => new Date(t + i * 864e5).toISOString().slice(0, 10));
      return res.status(200).json({ ing: (await redis(...dias.map((d) => ["HGETALL", LIBRO + d]))).flatMap(valores) });
    }
    let av = null;
    if (a === "avisos") await suscribir(b, yo);
    else if (a !== "estado") { const A = { local: LOCAL, cadete: CADETE, caja: CAJA }[yo.rol] || {}; if (!Object.hasOwn(A, a)) throw new Aviso("No permitido.", 403); av = CLAVES && aviso(a, await A[a](b, yo, e), yo); }
    e = e || await leer(); if (yo.rol === "local" && a === "estado") e = await archivar(e);
    await conIngresos(e, yo);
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
