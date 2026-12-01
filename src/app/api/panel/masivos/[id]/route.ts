import { NextResponse, type NextRequest } from "next/server";
import {
  envioMasivoPorId,
  listarInscripciones,
  marcarEnvioMasivo,
  yaRecibieronMasivo,
} from "@/lib/almacen";
import { enviarCorreo, MODO_CORREO } from "@/lib/correos/enviar";
import { correoMasivo, correoMasivoSuelto } from "@/lib/correos/plantillas";
import { destinatariosDe, externosQueFaltan } from "@/lib/masivos";
import type { Inscripcion } from "@/lib/tipos";
import { COOKIE_SESION, leerSesion } from "@/lib/sesion";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * El envío de una campaña, por lotes.
 *
 * ── Por qué por lotes y no de una ──────────────────────────────────────────
 * Una función de Vercel se corta a los 300 segundos. A 700 destinatarios no
 * hay ritmo que quepa, así que cada POST manda un lote y devuelve cuánto
 * falta; la pantalla vuelve a llamar hasta que no quede nadie. Eso además da
 * una barra de progreso de verdad y permite cerrar el navegador a mitad y
 * seguir después: lo que manda es quién tiene ya su fila en `correos`.
 *
 * ── Por qué se puede reintentar sin miedo ──────────────────────────────────
 * `yaRecibieronMasivo` es la lista de quien ya la tiene. Un lote que se corte
 * a la mitad, un navegador que reintente o alguien que recargue no duplican
 * nada: los que ya salieron no vuelven a entrar.
 *
 * ── El ritmo ───────────────────────────────────────────────────────────────
 * Gmail limita a los dominios que sueltan ráfagas, y este ya tiene un historial
 * de meses callado seguido de 62 correos de golpe. 600 ms entre envíos son
 * unos 100 por minuto: 700 personas en siete minutos, que para un aviso que se
 * manda una vez al mes es perfectamente razonable.
 */

const POR_LOTE = 40;
const PAUSA_MS = 600;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Un destinatario, venga de donde venga.
 *
 * `ins` existe para los inscritos y no para las direcciones de la lista que ya
 * tenía la organización. Esa diferencia decide qué plantilla se usa: la de
 * inscrito saluda por su nombre y enlaza a su inscripción; la suelta no puede
 * hacer ninguna de las dos y en cambio explica por qué le llega y cómo salirse.
 */
type Destino = { correo: string; ins?: Inscripcion };

async function cargar(id: string) {
  const envio = await envioMasivoPorId(id);
  if (!envio) return null;
  const [inscripciones, yaRecibieron] = await Promise.all([
    listarInscripciones(),
    yaRecibieronMasivo(id),
  ]);

  const alcanzados = destinatariosDe(inscripciones, envio.filtro);
  // Se vuelve a filtrar aunque ya se guardó filtrado: entre que se creó la
  // campaña y que se manda puede haberse inscrito alguien de la lista vieja.
  const sueltos = externosQueFaltan(envio.externos ?? [], alcanzados);

  const todos: Destino[] = [
    ...alcanzados.map((ins) => ({ correo: ins.ciclista.correo, ins })),
    ...sueltos.map((correo) => ({ correo })),
  ];
  const faltan = todos.filter(
    (d) => !yaRecibieron.has(d.correo.trim().toLowerCase()),
  );
  return { envio, todos, yaRecibieron, faltan };
}

/** Cómo va la campaña. Lo llama la barra de progreso. */
export async function GET(
  peticion: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const { id } = await params;
  const datos = await cargar(id);
  if (!datos) {
    return NextResponse.json({ error: "No existe esa campaña." }, { status: 404 });
  }
  return NextResponse.json({
    envio: datos.envio,
    total: datos.todos.length,
    enviados: datos.yaRecibieron.size,
    faltan: datos.faltan.length,
  });
}

/** Manda un lote. La pantalla vuelve a llamar mientras `faltan` sea > 0. */
export async function POST(
  peticion: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  if (MODO_CORREO !== "zeptomail") {
    return NextResponse.json(
      {
        error: `El correo está en modo "${MODO_CORREO}". Sin llave no sale nada.`,
      },
      { status: 503 },
    );
  }

  const { id } = await params;
  const datos = await cargar(id);
  if (!datos) {
    return NextResponse.json({ error: "No existe esa campaña." }, { status: 404 });
  }
  const { envio, todos, yaRecibieron, faltan } = datos;

  if (envio.estado === "CANCELADO") {
    return NextResponse.json(
      { error: "Esa campaña está cancelada." },
      { status: 409 },
    );
  }

  if (faltan.length === 0) {
    if (envio.estado !== "ENVIADO") await marcarEnvioMasivo(id, "ENVIADO");
    return NextResponse.json({
      total: todos.length,
      enviados: yaRecibieron.size,
      faltan: 0,
      terminado: true,
    });
  }

  if (envio.estado === "BORRADOR") await marcarEnvioMasivo(id, "ENVIANDO");

  const lote = faltan.slice(0, POR_LOTE);
  let salieron = 0;
  const errores: { referencia: string; error: string }[] = [];

  for (const destino of lote) {
    try {
      await enviarCorreo({
        para: destino.correo,
        plantilla: destino.ins ? "masivo" : "masivo-lista",
        contenido: destino.ins
          ? correoMasivo(destino.ins, envio)
          : correoMasivoSuelto(envio),
        referencia: destino.ins?.referencia,
        envioMasivoId: envio.id,
      });
      salieron += 1;
    } catch (error) {
      // Uno que falle no para la campaña: se queda sin fila, así que el
      // siguiente lote lo vuelve a intentar por sí solo.
      errores.push({
        referencia: destino.ins?.referencia ?? destino.correo,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await dormir(PAUSA_MS);
  }

  const restantes = faltan.length - salieron;
  if (restantes === 0) await marcarEnvioMasivo(id, "ENVIADO");

  return NextResponse.json({
    total: todos.length,
    enviados: yaRecibieron.size + salieron,
    faltan: restantes,
    terminado: restantes === 0,
    errores,
  });
}

/** Cancelar: deja de mandar. Lo ya enviado no se puede recoger. */
export async function DELETE(
  peticion: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const { id } = await params;
  await marcarEnvioMasivo(id, "CANCELADO");
  return NextResponse.json({ ok: true });
}
