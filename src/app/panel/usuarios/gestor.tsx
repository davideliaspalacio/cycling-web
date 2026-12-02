"use client";

import { useEffect, useState } from "react";
import { Boton, Campo, Chip, Tarjeta } from "@/components/ui";
import type { UsuarioPanel } from "@/lib/tipos";

/**
 * Crear, desactivar y volver a invitar.
 *
 * ── El enlace se enseña una vez y hay que copiarlo ─────────────────────────
 * Al crear un usuario sale un enlace de invitación, no una contraseña. Se
 * enseña en pantalla para copiarlo y mandárselo a la persona por donde sea; no
 * se guarda en ninguna lista ni se vuelve a mostrar. Si se pierde, se genera
 * otro con «Volver a invitar» — que es más barato que tener enlaces de acceso
 * guardados en sitios donde nadie se acuerda de que están.
 */
export function GestorUsuarios({ inicial }: { inicial: UsuarioPanel[] }) {
  const [usuarios, setUsuarios] = useState(inicial);
  const [puedoAdministrar, setPuedoAdministrar] = useState<boolean | null>(null);
  const [usuario, setUsuario] = useState("");
  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState<"admin" | "operador">("operador");
  const [enlace, setEnlace] = useState<{ url: string; de: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/panel/usuarios");
        const d = (await r.json()) as {
          usuarios?: UsuarioPanel[];
          puedoAdministrar?: boolean;
        };
        if (d.usuarios) setUsuarios(d.usuarios);
        setPuedoAdministrar(Boolean(d.puedoAdministrar));
      } catch {
        setPuedoAdministrar(false);
      }
    })();
  }, []);

  async function crear() {
    setError(null);
    setEnlace(null);
    setOcupado(true);
    try {
      const r = await fetch("/api/panel/usuarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usuario, nombre, rol }),
      });
      const d = (await r.json()) as {
        usuarios?: UsuarioPanel[];
        enlace?: string;
        error?: string;
      };
      if (!r.ok) {
        setError(d.error ?? "No se pudo crear.");
        return;
      }
      if (d.usuarios) setUsuarios(d.usuarios);
      if (d.enlace) setEnlace({ url: d.enlace, de: nombre });
      setUsuario("");
      setNombre("");
    } catch {
      setError("No se pudo conectar.");
    } finally {
      setOcupado(false);
    }
  }

  async function accion(u: UsuarioPanel, cual: "activar" | "desactivar" | "reinvitar") {
    if (cual === "reinvitar") {
      const ok = window.confirm(
        `Al volver a invitar a ${u.nombre}, su contraseña actual deja de servir y ` +
          "tendrá que elegir una nueva con el enlace. ¿Seguimos?",
      );
      if (!ok) return;
    }
    setError(null);
    setEnlace(null);
    setOcupado(true);
    try {
      const r = await fetch("/api/panel/usuarios", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id, accion: cual }),
      });
      const d = (await r.json()) as {
        usuarios?: UsuarioPanel[];
        enlace?: string;
        error?: string;
      };
      if (!r.ok) {
        setError(d.error ?? "No se pudo.");
        return;
      }
      if (d.usuarios) setUsuarios(d.usuarios);
      if (d.enlace) setEnlace({ url: d.enlace, de: u.nombre });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="mt-6 flex flex-col gap-6">
      {puedoAdministrar === false && (
        <p className="rounded-2xl border-[3px] border-tinta bg-sol px-4 py-3 text-[0.88rem] font-semibold leading-snug">
          Entraste con la clave compartida, así que puedes ver quién tiene
          acceso pero no crear ni quitar usuarios. Para eso hay que entrar con
          una cuenta de administrador.
        </p>
      )}

      {enlace && (
        <Tarjeta tono="sol" className="p-5">
          <p className="text-[0.95rem] font-semibold">
            Enlace para {enlace.de}. Cópialo ahora: no se vuelve a mostrar.
          </p>
          <p className="mt-2 break-all rounded-xl border-[3px] border-tinta bg-nube px-3 py-2 font-mono text-[0.8rem]">
            {enlace.url}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Boton
              type="button"
              tono="nube"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(enlace.url);
                  setCopiado(true);
                  setTimeout(() => setCopiado(false), 2500);
                } catch {
                  /* Si el navegador no deja copiar, ahí está para seleccionarlo. */
                }
              }}
            >
              {copiado ? "Copiado" : "Copiar el enlace"}
            </Boton>
            <span className="text-[0.84rem] text-tinta/75">
              Mándaselo por WhatsApp. Vale 72 horas y se usa una sola vez; ahí
              elige su contraseña y nadie más la sabe.
            </span>
          </div>
        </Tarjeta>
      )}

      {puedoAdministrar !== false && (
        <Tarjeta tono="nube" className="p-6">
          <h3 className="font-mono text-[0.72rem] font-bold uppercase tracking-[0.14em] text-tinta/70">
            Crear un usuario
          </h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Campo id="nombre" etiqueta="Nombre de la persona" obligatorio>
              <input
                id="nombre"
                className="campo"
                maxLength={60}
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Carlos Eduardo Burgos"
              />
            </Campo>
            <Campo
              id="usuario"
              etiqueta="Usuario"
              obligatorio
              ayuda="Con el que va a entrar. Letras, números, punto y guion."
            >
              <input
                id="usuario"
                className="campo raya-mono lowercase"
                maxLength={40}
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                placeholder="carlos"
              />
            </Campo>
            <Campo
              id="rol"
              etiqueta="Permisos"
              ayuda="Administrador puede además crear y quitar usuarios."
            >
              <select
                id="rol"
                className="campo"
                value={rol}
                onChange={(e) => setRol(e.target.value as "admin" | "operador")}
              >
                <option value="operador">Operador</option>
                <option value="admin">Administrador</option>
              </select>
            </Campo>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-2xl border-[3px] border-tinta bg-alerta px-4 py-3 text-[0.88rem] font-semibold text-nube"
            >
              {error}
            </p>
          )}

          <Boton
            type="button"
            className="mt-4"
            onClick={crear}
            disabled={ocupado || !usuario.trim() || !nombre.trim()}
          >
            Crear y generar el enlace
          </Boton>
        </Tarjeta>
      )}

      <div className="flex flex-col gap-3">
        {usuarios.length === 0 && (
          <Tarjeta tono="marea" className="p-6">
            <p className="text-[0.95rem] text-tinta/75">
              Todavía no hay usuarios. Mientras tanto se entra con la clave
              compartida.
            </p>
          </Tarjeta>
        )}
        {usuarios.map((u) => (
          <Tarjeta key={u.id} tono="nube" className="p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <strong className="text-[1.02rem]">{u.nombre}</strong>{" "}
                <span className="raya-mono text-[0.85rem] text-tinta/70">
                  {u.usuario}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Chip tono={u.rol === "admin" ? "sol" : "nube"}>
                  {u.rol === "admin" ? "Administrador" : "Operador"}
                </Chip>
                {!u.activo && <Chip tono="alerta">Desactivado</Chip>}
                {u.invitacionPendiente && <Chip tono="marea">Sin entrar aún</Chip>}
              </div>
            </div>
            <p className="mt-1 text-[0.84rem] text-tinta/70">
              {u.ultimoAcceso
                ? `Última entrada: ${new Date(u.ultimoAcceso).toLocaleString("es-CO")}`
                : "Todavía no ha entrado nunca."}
            </p>
            {puedoAdministrar && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Boton
                  type="button"
                  tono="nube"
                  onClick={() => accion(u, "reinvitar")}
                  disabled={ocupado}
                >
                  {u.tieneContrasena ? "Restablecer contraseña" : "Nuevo enlace"}
                </Boton>
                <Boton
                  type="button"
                  tono="nube"
                  onClick={() => accion(u, u.activo ? "desactivar" : "activar")}
                  disabled={ocupado}
                >
                  {u.activo ? "Quitarle el acceso" : "Devolverle el acceso"}
                </Boton>
              </div>
            )}
          </Tarjeta>
        ))}
      </div>
    </div>
  );
}
