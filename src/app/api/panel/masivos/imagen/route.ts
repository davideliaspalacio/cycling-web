import { NextResponse, type NextRequest } from "next/server";
import {
  MAX_BYTES_IMAGEN,
  subirImagenCampana,
  tipoDeImagen,
} from "@/lib/almacenamiento";
import { COOKIE_SESION, leerSesion } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/**
 * Sube una imagen para meterla en un correo y devuelve su dirección.
 *
 * El tipo se decide **por los primeros bytes del archivo**, no por lo que diga
 * el navegador en `file.type`: ese campo lo pone el cliente y un `.exe`
 * renombrado a `.jpg` llega diciendo que es una imagen. Es el mismo criterio
 * que ya usan las evidencias de pago.
 */
export async function POST(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const formulario = await peticion.formData().catch(() => null);
  const archivo = formulario?.get("archivo");
  if (!(archivo instanceof File)) {
    return NextResponse.json({ error: "No llegó ninguna imagen." }, { status: 422 });
  }

  if (archivo.size > MAX_BYTES_IMAGEN) {
    return NextResponse.json(
      {
        error: `La imagen pesa ${(archivo.size / 1024 / 1024).toFixed(1)} MB y el máximo son ${MAX_BYTES_IMAGEN / 1024 / 1024} MB. Una imagen muy pesada hace que el correo tarde en abrir en el móvil.`,
      },
      { status: 413 },
    );
  }

  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const tipo = tipoDeImagen(bytes);
  if (!tipo) {
    return NextResponse.json(
      { error: "Ese archivo no es una imagen (JPG, PNG, WEBP o GIF)." },
      { status: 422 },
    );
  }

  try {
    const { url } = await subirImagenCampana(bytes, tipo);
    return NextResponse.json({ url, marca: `![imagen](${url})` });
  } catch (error) {
    return NextResponse.json(
      {
        error: `No se pudo subir: ${error instanceof Error ? error.message : error}`,
      },
      { status: 502 },
    );
  }
}
