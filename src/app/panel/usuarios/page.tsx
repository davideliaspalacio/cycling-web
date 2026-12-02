import Link from "next/link";
import { listarUsuarios } from "@/lib/almacen";
import { TituloSeccion } from "@/components/ui";
import { GestorUsuarios } from "./gestor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Usuarios — Panel" };

/** Quién entra al panel y con qué permisos. */
export default async function PaginaUsuarios() {
  const usuarios = await listarUsuarios();

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-10">
      <Link
        href="/panel"
        className="font-mono text-[0.72rem] font-bold uppercase tracking-[0.14em] text-rio hover:underline"
      >
        ← Volver al panel
      </Link>

      <TituloSeccion eyebrow="Acceso" titulo="Quién entra al panel" />

      <p className="mt-3 max-w-2xl text-[0.95rem] leading-relaxed text-tinta/75">
        Cada persona con su usuario. Así, cuando alguien aprueba un
        comprobante o corrige un dato, queda registrado quién fue de verdad y
        no un nombre que se tecleó al entrar.
      </p>

      <GestorUsuarios inicial={usuarios} />
    </main>
  );
}
