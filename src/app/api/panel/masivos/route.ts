import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  crearEnvioMasivo,
  listarEnviosMasivos,
  listarInscripciones,
} from "@/lib/almacen";
import {
  describirFiltro,
  destinatariosDe,
  externosQueFaltan,
  parsearCorreos,
} from "@/lib/masivos";
import { COOKIE_SESION, leerSesion } from "@/lib/sesion";
import type { EnvioMasivo, FiltroAudiencia } from "@/lib/tipos";

export const dynamic = "force-dynamic";

/**
 * Las campañas de correo masivo: listarlas y crear una.
 *
 * Crear **no manda nada**. Deja la campaña en BORRADOR con su audiencia ya
 * congelada, y el envío va por `[id]`, en lotes. Separarlo en dos pasos es a
 * propósito: entre "escribí el correo" y "sale a 700 personas" tiene que
 * haber una pantalla de por medio, porque lo segundo no se deshace.
 */

const esquemaFiltro = z.object({
  etapa: z.string().max(40).optional(),
  estados: z.array(z.string().max(40)).max(10).optional(),
  categorias: z.array(z.string().max(40)).max(40).optional(),
  soloConSaldo: z.boolean().optional(),
});

const esquemaCampana = z.object({
  asunto: z.string().trim().min(4, "El asunto es muy corto.").max(160),
  titulo: z.string().trim().min(3, "Falta el titular.").max(120),
  cuerpo: z.string().trim().min(20, "El mensaje es muy corto.").max(200_000),
  botonTexto: z.string().trim().max(60).optional(),
  botonUrl: z.string().trim().url("El enlace del botón no es válido.").optional(),
  filtro: esquemaFiltro.default({}),
  /** La lista pegada a mano, tal cual; aquí se parte y se valida. */
  listaExterna: z.string().max(200_000).optional(),
  formato: z.enum(["simple", "html"]).default("simple"),
});

export async function GET(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const envios = await listarEnviosMasivos();
  return NextResponse.json({
    envios: envios.map((e) => ({ ...e, filtroLegible: describirFiltro(e.filtro) })),
  });
}

export async function POST(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const parseo = esquemaCampana.safeParse(
    await peticion.json().catch(() => null),
  );
  if (!parseo.success) {
    return NextResponse.json(
      { error: parseo.error.issues[0]?.message ?? "Datos incompletos." },
      { status: 422 },
    );
  }
  const datos = parseo.data;

  // Un botón a medias no se pinta, y es mejor decirlo que dejar un hueco.
  if (Boolean(datos.botonTexto) !== Boolean(datos.botonUrl)) {
    return NextResponse.json(
      { error: "El botón necesita texto y enlace, o ninguno de los dos." },
      { status: 422 },
    );
  }

  const inscripciones = await listarInscripciones();
  const filtro = datos.filtro as FiltroAudiencia;
  const destinatarios = destinatariosDe(inscripciones, filtro);

  /*
   * Los externos se guardan ya limpios y sin los que están entre los
   * inscritos alcanzados: quien se inscribió **y** está en la lista vieja
   * recibiría el correo dos veces, y el de la lista es el peor de los dos
   * porque no lleva su nombre ni el enlace a su inscripción.
   */
  const { validos } = parsearCorreos(datos.listaExterna ?? "");
  const externos = externosQueFaltan(validos, destinatarios);

  if (destinatarios.length + externos.length === 0) {
    return NextResponse.json(
      { error: "No hay nadie a quien escribirle: ni el filtro alcanza a nadie ni la lista trae direcciones válidas." },
      { status: 422 },
    );
  }

  const envio: EnvioMasivo = {
    id: randomUUID(),
    asunto: datos.asunto,
    titulo: datos.titulo,
    cuerpo: datos.cuerpo,
    botonTexto: datos.botonTexto,
    botonUrl: datos.botonUrl,
    filtro,
    externos,
    formato: datos.formato,
    destinatarios: destinatarios.length + externos.length,
    estado: "BORRADOR",
    creadoEn: new Date().toISOString(),
    creadoPor: sesion.nombre,
  };

  await crearEnvioMasivo(envio);
  return NextResponse.json({ envio, filtroLegible: describirFiltro(filtro) });
}
