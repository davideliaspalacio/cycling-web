import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { listarInscripciones } from "@/lib/almacen";
import { enviarCorreo, MODO_CORREO } from "@/lib/correos/enviar";
import { correoMasivo, correoMasivoSuelto } from "@/lib/correos/plantillas";
import { destinatariosDe } from "@/lib/masivos";
import { COOKIE_SESION, leerSesion } from "@/lib/sesion";
import type { FiltroAudiencia, Inscripcion } from "@/lib/tipos";

export const dynamic = "force-dynamic";

/**
 * Ver cómo queda el correo, y mandárselo a uno mismo antes de soltarlo.
 *
 * Es la pieza que convierte "escribí algo y le di a enviar" en algo que se
 * puede revisar. Un correo masivo no se puede corregir después: el error de
 * dedo sale a 700 personas a la vez y la única forma de pillarlo es verlo.
 *
 * La vista previa se arma con **un destinatario real del filtro**, no con un
 * ejemplo inventado, para que el nombre y el enlace al portal sean los que de
 * verdad van a salir. Si el filtro no devuelve a nadie, se usa cualquiera: lo
 * que se está revisando es el texto, no la audiencia.
 */

const esquema = z.object({
  asunto: z.string().trim().min(1).max(160),
  titulo: z.string().trim().min(1).max(120),
  cuerpo: z.string().trim().min(1).max(200_000),
  botonTexto: z.string().trim().max(60).optional(),
  botonUrl: z.string().trim().url().optional(),
  filtro: z
    .object({
      etapa: z.string().max(40).optional(),
      estados: z.array(z.string().max(40)).max(10).optional(),
      categorias: z.array(z.string().max(40)).max(40).optional(),
      soloConSaldo: z.boolean().optional(),
    })
    .default({}),
  formato: z.enum(["simple", "html"]).default("simple"),
  /** Si viene, además de la vista previa manda una prueba a esa dirección. */
  enviarA: z.string().trim().email().optional(),
});

export async function POST(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const parseo = esquema.safeParse(await peticion.json().catch(() => null));
  if (!parseo.success) {
    return NextResponse.json(
      { error: "Falta el asunto, el titular o el mensaje." },
      { status: 422 },
    );
  }
  const datos = parseo.data;

  const inscripciones = await listarInscripciones();
  const alcanzados = destinatariosDe(
    inscripciones,
    datos.filtro as FiltroAudiencia,
  );
  const ejemplo: Inscripcion | undefined = alcanzados[0] ?? inscripciones[0];
  if (!ejemplo) {
    return NextResponse.json(
      { error: "Todavía no hay ninguna inscripción con la que hacer la vista previa." },
      { status: 422 },
    );
  }

  const contenido = correoMasivo(ejemplo, datos);
  /*
   * El de la lista se devuelve siempre, no solo cuando hay externos: quien
   * está a punto de escribirle a gente que no se ha inscrito tiene que poder
   * ver ese correo antes, y son dos correos distintos de verdad —uno saluda
   * por el nombre y enlaza a su inscripción, el otro no puede y en cambio
   * explica por qué le llega.
   */
  const contenidoSuelto = correoMasivoSuelto(datos);

  if (datos.enviarA) {
    if (MODO_CORREO !== "zeptomail") {
      return NextResponse.json(
        { error: `El correo está en modo "${MODO_CORREO}". La prueba no saldría.` },
        { status: 503 },
      );
    }
    try {
      // La prueba sale en la versión que corresponda a lo que se va a mandar:
      // si la campaña es solo para una lista externa, probar con la de
      // inscritos enseñaría un correo que nadie va a recibir.
      const paraProbar = alcanzados.length > 0 ? contenido : contenidoSuelto;
      await enviarCorreo({
        para: datos.enviarA,
        plantilla: "masivo-prueba",
        contenido: {
          ...paraProbar,
          asunto: `[PRUEBA] ${paraProbar.asunto}`,
        },
        // Sin `referencia` ni `envioMasivoId` a propósito: una prueba no puede
        // contar como que ese ciclista ya recibió la campaña.
      });
    } catch (error) {
      return NextResponse.json(
        {
          error: `No se pudo mandar la prueba: ${error instanceof Error ? error.message : error}`,
        },
        { status: 502 },
      );
    }
  }

  return NextResponse.json({
    html: contenido.html,
    htmlSuelto: contenidoSuelto.html,
    asunto: contenido.asunto,
    destinatarios: alcanzados.length,
    ejemplo: `${ejemplo.ciclista.nombres} ${ejemplo.ciclista.apellidos}`,
    pruebaEnviadaA: datos.enviarA ?? null,
  });
}
