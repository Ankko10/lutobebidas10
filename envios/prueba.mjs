// Prueba en vivo: usa solo pedidos propios y los borra al final.
import { createHmac, createHash } from "node:crypto";
const W = "https://luto-envios.vercel.app", H = { "Content-Type": "application/json" }, e = process.env, ids = [];
const us = JSON.parse(e.USUARIOS), url = e.KV_REST_API_URL, tok = e.KV_REST_API_TOKEN;
const red = (...c) => fetch(url + "/pipeline", { method: "POST", headers: { Authorization: "Bearer " + tok }, body: JSON.stringify(c) }).then((r) => r.json());
const ses = (u) => { const t = Buffer.from(JSON.stringify({ u, m: createHash("sha256").update(us[u].hash).digest("base64url").slice(0, 10), v: Date.now() + 6e5 })).toString("base64url"); return "s=" + t + "." + createHmac("sha256", e.SECRETO).update(t).digest("base64url"); };
const p = async (u, a, d = {}) => { const t = Date.now(), r = await fetch(W + "/api", { method: "POST", headers: { ...H, ...(u ? { Cookie: ses(u) } : {}) }, body: JSON.stringify({ a, ...d }) }); return { s: r.status, j: await r.json(), ms: Date.now() - t }; };
const L = (n, ok, x = "") => console.log(ok ? "BIEN" : "MAL ", n, x);
const antes = Object.fromEntries((await red(["HGETALL", "luto:estado"]))[0].result.reduce((a, x, i, l) => (i % 2 ? a : [...a, [x, l[i + 1]]]), []));
console.log("campos antes:", Object.keys(antes).join() || "vacia");
try {
  let r = await p(null, "entrar", { u: "local", p: "clave-mala" }); L("clave incorrecta", r.s === 401, r.s + " " + r.j.error);
  r = await p(null, "estado"); L("sin sesion", r.s === 401, r.s);
  const nuevo = async (n) => { const x = await p("local", "crear", { cad: 2, o: { calle: "PRUEBA " + n, alt: "1", items: "prueba", cob: n === 1 ? 1 : 0, total: 1000, x: -500, y: 500 } }); const o = x.j.o?.find((o) => o.calle === "PRUEBA " + n); if (o) ids.push(o.id); return x; };
  r = await nuevo(1); L("cargar", r.s === 200 && ids.length === 1, r.ms + " ms"); r = await nuevo(2); L("cargar otro", r.s === 200 && ids.length === 2, r.ms + " ms");
  r = await p("cadete3", "estado"); L("le llega al cadete 3", ids.every((i) => r.j.o.some((o) => o.id === i)), r.ms + " ms");
  r = await p("cadete2", "estado"); L("el cadete 2 no lo ve", !r.j.o.some((o) => ids.includes(o.id)));
  r = await p("cadete3", "gps", { on: true, p: { x: -400, y: 400 } }); r = await p("local", "estado"); L("el local ve el GPS", r.j.c[2].x === -400);
  const st = (r) => ids.map((i) => r.j.o?.find((o) => o.id === i)?.st).join();
  r = await p("cadete3", "ir", { id: ids[0] }); L("salir", st(r) === "camino,pend", st(r));
  r = await p("cadete3", "ok", { id: ids[0], sig: ids[1] }); L("entregar y seguir solo", st(r) === "ok,camino", st(r));
  r = await p("cadete3", "obs", { id: ids[1], t: "prueba" }); L("observacion", r.s === 200);
  r = await p("cadete3", "no", { id: ids[1], t: "prueba" }); L("cancelar", st(r) === "ok,no", st(r));
  r = await p("cadete2", "ok", { id: ids[0] }); L("permisos", r.s === 409 || r.s === 403, r.s);
} catch (x) { console.log("MAL  excepcion", x.message); }
const c = [...ids.map((i) => ["HDEL", "luto:estado", "o:" + i]), antes["c:2"] ? ["HSET", "luto:estado", "c:2", antes["c:2"]] : ["HDEL", "luto:estado", "c:2"], ["DEL", "luto:fallos:local"]];
if (!antes.n) { const [q] = await red(["HGET", "luto:estado", "n"]); if (+q.result === ids.length) c.push(["HDEL", "luto:estado", "n"]); }
await red(...c); console.log("campos despues:", (await red(["HKEYS", "luto:estado"]))[0].result.join() || "vacia");
