// Arma la salida para Vercel (Build Output API) en .vercel/output del directorio desde el que se ejecuta.
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const aca = dirname(fileURLToPath(import.meta.url)), sale = join(process.cwd(), ".vercel/output"), fn = join(sale, "functions/api.func");
mkdirSync(fn, { recursive: true });
cpSync(join(aca, "public"), join(sale, "static"), { recursive: true });
// cada versión lleva su propia marca, así el celular guarda los archivos y no los vuelve a bajar hasta que cambien
const suma = createHash("sha256"); for (const f of readdirSync(join(aca, "public")).sort()) suma.update(readFileSync(join(aca, "public", f)));
const v = "?v=" + suma.digest("hex").slice(0, 10);
for (const f of ["index.html", "sw.js"]) writeFileSync(join(sale, "static", f), readFileSync(join(aca, "public", f), "utf8").replaceAll("?v=0", v));
cpSync(join(aca, "api/index.js"), join(fn, "index.js"));
writeFileSync(join(fn, "package.json"), '{"type":"module"}');
writeFileSync(join(fn, ".vc-config.json"), JSON.stringify({ runtime: "nodejs24.x", handler: "index.js", launcherType: "Nodejs", shouldAddHelpers: true, maxDuration: 15 }));
const headers = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "Permissions-Policy": "geolocation=(self), camera=(), microphone=()",
};
writeFileSync(join(sale, "config.json"), JSON.stringify({ version: 3, routes: [{ src: "/(.*)", headers, continue: true }, { src: "/(app|mapa|leer|letra)\\.(css|js|json|woff2)", has: [{ type: "query", key: "v" }], headers: { "Cache-Control": "public, max-age=31536000, immutable" }, continue: true }, { src: "/p/([a-z0-9]{12})/?", status: 307, headers: { Location: "https://lutobebidas.vercel.app/p/$1" } }, { src: "/estado/([a-z0-9]{12})", dest: "/api" }, { handle: "filesystem" }] }));
