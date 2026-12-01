import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  borrarPlantilla,
  guardarPlantilla,
  listarPlantillas,
} from "@/lib/almacen";
import { COOKIE_SESION, leerSesion } from "@/lib/sesion";
import type { PlantillaGuardada } from "@/lib/tipos";

export const dynamic = "force-dynamic";

/**
 * Los correos guardados con nombre para volver a usarlos.
 *
 * Una plantilla **no guarda a quién va**. La audiencia es la decisión que hay
 * que volver a tomar cada vez —el recordatorio de cuota de este mes no va a
 * los mismos que el del mes pasado— y heredarla sin darse cuenta es justo el
 * error que no se puede deshacer.
 */

const esquema = z.object({
  nombre: z.string().trim().min(3, "Ponle un nombre a la plantilla.").max(80),
  asunto: z.string().trim().min(1).max(160),
  titulo: z.string().trim().min(1).max(120),
  cuerpo: z.string().trim().min(1).max(200_000),
  botonTexto: z.string().trim().max(60).optional(),
  botonUrl: z.string().trim().url().optional(),
  formato: z.enum(["simple", "html"]).default("simple"),
});

export async function GET(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  return NextResponse.json({ plantillas: await listarPlantillas() });
}

export async function POST(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const parseo = esquema.safeParse(await peticion.json().catch(() => null));
  if (!parseo.success) {
    return NextResponse.json(
      { error: parseo.error.issues[0]?.message ?? "Faltan datos." },
      { status: 422 },
    );
  }
  const plantilla: PlantillaGuardada = {
    id: randomUUID(),
    ...parseo.data,
    creadoEn: new Date().toISOString(),
    creadoPor: sesion.nombre,
  };
  // Guardar con un nombre que ya existe lo pisa: quien lo hace está
  // corrigiendo la de antes, no descubriendo que ya existe.
  await guardarPlantilla(plantilla);
  return NextResponse.json({ plantillas: await listarPlantillas() });
}

export async function DELETE(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const id = new URL(peticion.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Falta el id." }, { status: 422 });
  }
  await borrarPlantilla(id);
  return NextResponse.json({ plantillas: await listarPlantillas() });
}
