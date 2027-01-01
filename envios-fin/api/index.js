// Fin del servicio: no lee ni escribe la base. El 401 hace que una app que quedó abierta cierre la sesión y muestre este texto.
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // la página de seguimiento del catálogo entiende el 404 y deja de consultar
  if (String(req.url).startsWith("/estado/")) return res.status(404).json({ error: "El seguimiento ya no está disponible." });
  return res.status(401).json({ error: "Fin del servicio. Ya no se puede iniciar sesión." });
}
