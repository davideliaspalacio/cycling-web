"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Boton, Campo, Tarjeta } from "@/components/ui";
import { EVENTO } from "@/lib/catalogo";

/**
 * Entrada al panel de la organización.
 *
 * Dos formas, y la de usuario es la buena: la sesión lleva quién es, así que
 * lo que queda registrado junto a cada aprobación es verdad.
 *
 * La clave compartida sigue aquí, detrás de un enlace pequeño, porque es la
 * puerta de atrás: el día que algo falle con las cuentas, la organización
 * tiene que poder entrar a su propio panel igual. Quien entra así escribe su
 * nombre y ese nombre es lo único que queda — puede poner el que quiera.
 */
export function EntrarAlPanel() {
  const router = useRouter();
  const params = useSearchParams();
  const volver = params.get("volver") ?? "/panel";

  const [modo, setModo] = useState<"usuario" | "clave">("usuario");
  const [usuario, setUsuario] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [nombre, setNombre] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const r = await fetch("/api/panel/sesion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          modo === "usuario" ? { usuario, contrasena } : { nombre, clave },
        ),
      });
      if (!r.ok) {
        const d = (await r.json().catch(() => ({}))) as { error?: string };
        setError(d.error ?? "No se pudo entrar.");
        return;
      }
      router.replace(volver);
      router.refresh();
    } catch {
      setError("No se pudo conectar. Revisa tu internet.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Tarjeta className="p-7">
      <p className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.2em] text-tinta/75">
        {EVENTO.wordmark.inicio} {EVENTO.wordmark.acento}
      </p>
      <h1 className="mt-1 font-display text-2xl font-extrabold text-tinta">
        Panel de la organización
      </h1>
      <p className="mt-2 text-[0.85rem] leading-relaxed text-tinta/75">
        {modo === "usuario"
          ? "Entra con tu usuario. Lo que hagas queda registrado a tu nombre."
          : "Entrada con la clave compartida. Tu nombre queda registrado junto a cada aprobación."}
      </p>

      <form onSubmit={entrar} className="mt-6 flex flex-col gap-4">
        {modo === "usuario" ? (
          <>
            <Campo etiqueta="Tu usuario" id="usuario" obligatorio>
              <input
                id="usuario"
                className="campo raya-mono lowercase"
                autoComplete="username"
                autoCapitalize="none"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                required
              />
            </Campo>
            <Campo etiqueta="Tu contraseña" id="contrasena" obligatorio>
              <input
                id="contrasena"
                type="password"
                className="campo"
                autoComplete="current-password"
                value={contrasena}
                onChange={(e) => setContrasena(e.target.value)}
                required
              />
            </Campo>
          </>
        ) : (
          <>
            <Campo etiqueta="Tu nombre" id="nombre" obligatorio>
              <input
                id="nombre"
                className="campo"
                autoComplete="name"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                required
              />
            </Campo>
            <Campo etiqueta="Clave del panel" id="clave" obligatorio>
              <input
                id="clave"
                type="password"
                className="campo"
                autoComplete="current-password"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                required
              />
            </Campo>
          </>
        )}

        {error && (
          <p
            role="alert"
            className="font-mono text-[0.75rem] font-bold text-alerta"
          >
            {error}
          </p>
        )}

        <Boton type="submit" tono="turquesa" disabled={enviando}>
          {enviando ? "Entrando…" : "Entrar"}
        </Boton>
      </form>

      <button
        type="button"
        onClick={() => {
          setModo((m) => (m === "usuario" ? "clave" : "usuario"));
          setError(null);
        }}
        className="mt-5 font-mono text-[0.7rem] font-bold uppercase tracking-[0.12em] text-rio hover:underline"
      >
        {modo === "usuario"
          ? "Entrar con la clave compartida"
          : "Entrar con mi usuario"}
      </button>
    </Tarjeta>
  );
}
