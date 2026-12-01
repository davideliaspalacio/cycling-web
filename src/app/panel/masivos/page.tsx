import Link from "next/link";
import { listarEnviosMasivos, listarInscripciones } from "@/lib/almacen";
import { CATEGORIAS, ETAPAS } from "@/lib/catalogo";
import { describirFiltro, ESTADOS_AUDIENCIA } from "@/lib/masivos";
import { Tarjeta, TituloSeccion } from "@/components/ui";
import { Redactor } from "./redactor";

export const dynamic = "force-dynamic";

export const metadata = { title: "Correos masivos — Panel" };

/**
 * Escribirle a todos los inscritos.
 *
 * El trabajo de verdad lo hace `redactor.tsx`, que es cliente porque la
 * audiencia se cuenta mientras se marcan filtros y la vista previa se pide sin
 * recargar. Esta página solo reúne lo que hay que saber antes de escribir:
 * cuántos inscritos hay y qué se mandó antes.
 */
export default async function PaginaMasivos() {
  const [inscripciones, envios] = await Promise.all([
    listarInscripciones(),
    listarEnviosMasivos(),
  ]);

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10">
      <Link
        href="/panel"
        className="font-mono text-[0.72rem] font-bold uppercase tracking-[0.14em] text-rio hover:underline"
      >
        ← Volver al panel
      </Link>

      <TituloSeccion
        eyebrow="Correos masivos"
        titulo="Escribirle a los inscritos"
      />

      <p className="mt-3 max-w-2xl text-[0.95rem] leading-relaxed text-tinta/75">
        Un correo a todos, o solo a los que elijas. Se manda poco a poco para
        que no acabe en spam, y <strong>puedes cerrar esta pestaña a mitad</strong>:
        al volver sigue donde iba. Lo que salió no se puede recoger, así que
        mándate una prueba antes.
      </p>

      <Redactor
        totalInscritos={inscripciones.length}
        etapas={ETAPAS.map((e) => ({ codigo: e.codigo, nombre: e.nombre }))}
        estados={ESTADOS_AUDIENCIA}
        categorias={CATEGORIAS.map((c) => ({
          codigo: c.codigo,
          nombre: c.nombre,
        }))}
      />

      <TituloSeccion eyebrow="Historial" titulo="Lo que ya se mandó" />
      {envios.length === 0 ? (
        <Tarjeta tono="marea" className="mt-4 p-6">
          <p className="text-[0.95rem] text-tinta/75">
            Todavía no se ha mandado ningún correo masivo.
          </p>
        </Tarjeta>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {envios.map((e) => (
            <Tarjeta key={e.id} tono="nube" className="p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="text-[1.02rem]">{e.asunto}</strong>
                <span className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.12em] text-tinta/60">
                  {e.estado} · {e.destinatarios} destinatarios
                </span>
              </div>
              <p className="mt-1 text-[0.85rem] text-tinta/70">
                {describirFiltro(e.filtro)} · lo mandó {e.creadoPor} el{" "}
                {new Date(e.creadoEn).toLocaleDateString("es-CO", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
            </Tarjeta>
          ))}
        </div>
      )}
    </main>
  );
}
