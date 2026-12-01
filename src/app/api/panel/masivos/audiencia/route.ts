import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { listarInscripciones } from "@/lib/almacen";
import { describirFiltro, destinatariosDe } from "@/lib/masivos";
import { COOKIE_SESION, leerSesion } from "@/lib/sesion";
import type { FiltroAudiencia } from "@/lib/tipos";

export const dynamic = "force-dynamic";

/**
 * Cuánta gente cae dentro de un filtro.
 *
 * Existe solo para el contador que se mueve mientras se marcan casillas. Ver
 * el número cambiar de 700 a 31 al marcar «en mora» es lo que evita mandarle a
 * todo el mundo un correo que era para unos pocos.
 *
 * Usa `destinatariosDe`, el mismo que el envío, para que el número de la
 * pantalla y el de la campaña no puedan discrepar.
 */
const esquema = z.object({
  etapa: z.string().max(40).optional(),
  estados: z.array(z.string().max(40)).max(10).optional(),
  categorias: z.array(z.string().max(40)).max(40).optional(),
  soloConSaldo: z.boolean().optional(),
});

export async function POST(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const parseo = esquema.safeParse(await peticion.json().catch(() => ({})));
  const filtro = (parseo.success ? parseo.data : {}) as FiltroAudiencia;
  const inscripciones = await listarInscripciones();
  return NextResponse.json({
    total: destinatariosDe(inscripciones, filtro).length,
    legible: describirFiltro(filtro),
  });
}
