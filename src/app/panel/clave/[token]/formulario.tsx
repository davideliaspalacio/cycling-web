"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Boton, Campo } from "@/components/ui";

/**
 * Elegir la contraseña.
 *
 * Se pide dos veces porque es la única oportunidad: si se teclea mal y nadie
 * lo nota, la persona queda fuera y hace falta otra invitación. El largo
 * mínimo lo comprueba también el servidor — esto es comodidad, no la defensa.
 */
export function FormularioClave({
  token,
  usuario,
}: {
  token: string;
  usuario: string;
}) {
  const router = useRouter();
  const [uno, setUno] = useState("");
  const [dos, setDos] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);

  async function guardar() {
    setError(null);
    if (uno !== dos) {
      setError("Las dos contraseñas no son iguales.");
      return;
    }
    if (uno.length < 10) {
      setError("La contraseña tiene que tener al menos 10 caracteres.");
      return;
    }
    setEnviando(true);
    try {
      const r = await fetch("/api/panel/invitacion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, contrasena: uno }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) {
        setError(d.error ?? "No se pudo guardar.");
        return;
      }
      setListo(true);
      setTimeout(() => router.push("/panel/entrar"), 1800);
    } catch {
      setError("No se pudo conectar. Inténtalo otra vez.");
    } finally {
      setEnviando(false);
    }
  }

  if (listo) {
    return (
      <p className="mt-6 rounded-2xl border-[3px] border-tinta bg-turquesa px-4 py-3 text-[0.95rem] font-semibold">
        Listo. Entra con <strong className="raya-mono">{usuario}</strong> y tu
        contraseña nueva. Te llevamos al formulario…
      </p>
    );
  }

  return (
    <div className="mt-6 flex flex-col gap-4">
      <Campo
        id="clave1"
        etiqueta="Tu contraseña"
        obligatorio
        ayuda="Mínimo 10 caracteres. Una frase que recuerdes es mejor que una palabra rara y corta."
      >
        <input
          id="clave1"
          type="password"
          className="campo"
          autoComplete="new-password"
          value={uno}
          onChange={(e) => setUno(e.target.value)}
        />
      </Campo>

      <Campo id="clave2" etiqueta="Escríbela otra vez" obligatorio>
        <input
          id="clave2"
          type="password"
          className="campo"
          autoComplete="new-password"
          value={dos}
          onChange={(e) => setDos(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void guardar();
          }}
        />
      </Campo>

      {error && (
        <p
          role="alert"
          className="rounded-2xl border-[3px] border-tinta bg-alerta px-4 py-3 text-[0.88rem] font-semibold text-nube"
        >
          {error}
        </p>
      )}

      <Boton type="button" onClick={guardar} disabled={enviando || !uno || !dos}>
        {enviando ? "Guardando…" : "Guardar y entrar"}
      </Boton>
    </div>
  );
}
