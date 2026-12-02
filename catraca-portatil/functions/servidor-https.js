import { createServer } from "node:https";
import { fileURLToPath } from "node:url";
import express from "express";
import { criarApi } from "./api.js";

const pastaPublica = fileURLToPath(new URL("../public/", import.meta.url));
export function criarServidorHttps(tls, dependencias) {
  const app = express();
  const api = criarApi(dependencias);
  app.disable("x-powered-by");

  app.use((_req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(self), microphone=()",
      "X-Content-Type-Options": "nosniff",
    });
    next();
  });
  app.get("/", (_req, res) => res.redirect("/login.html"));
  app.get("/seed.html", (_req, res) => res.sendStatus(404));

  app.all(
    /^\/api\/catraca\//,
    express.raw({ type: () => true, limit: 160 * 1024, inflate: false }),
    (req, res) => {
      req.rawBody = req.body ?? Buffer.alloc(0);
      return api(req, res);
    },
  );

  app.use(express.static(pastaPublica, { dotfiles: "deny", index: false }));
  app.use((_req, res) => res.status(404).end());
  app.use((erro, _req, res, next) => {
    if (res.headersSent) return next(erro);
    const status = [400, 413, 415].includes(erro.status) ? erro.status : 500;
    return res
      .set("Cache-Control", "no-store")
      .status(status)
      .json({ mensagem: status === 413 ? "Captura acima de 160 KiB." : "Falha na requisição." });
  });

  const servidor = createServer({ ...tls, minVersion: "TLSv1.2" }, app);
  servidor.requestTimeout = 15_000;
  servidor.headersTimeout = 10_000;
  return servidor;
}
