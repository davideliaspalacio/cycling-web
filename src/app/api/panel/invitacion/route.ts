import { NextResponse } from "next/server";
import { z } from "zod";
import { ponerContrasena, usuarioPorToken } from "@/lib/almacen";
import {
  hashDeContrasena,
  problemaDeContrasena,
} from "@/lib/usuarios";

export const dynamic = "force-dynamic";

/**
 * Donde una persona invitada elige su contraseña.
 *
 * **Es pública a propósito**, y tiene que serlo: quien la usa todavía no tiene
 * cuenta con la que autenticarse. Lo que la protege es el token, 32 bytes al
 * azar que caducan a las 72 horas y se queman al usarse. `src/proxy.ts` deja
 * esta ruta fuera de su matcher por lo mismo que deja fuera el webhook de
 * correos: redirigir a quien viene a crear su contraseña al formulario de
 * entrada sería un bucle.
 *
 * El GET existe para que la pantalla sepa a quién pertenece el enlace y pueda
 * saludar por su nombre. No dice nada más: ni el correo, ni el rol, ni si esa
 * persona ya tenía contraseña antes.
 */

const esquema = z.object({
  token: z.string().min(20).max(200),
  contrasena: z.string().min(1).max(200),
});

const CADUCADO =
  "Ese enlace ya no sirve: o se usó, o pasaron las 72 horas. Pídele a quien te lo mandó que te genere uno nuevo.";

export async function GET(peticion: Request) {
  const token = new URL(peticion.url).searchParams.get("token") ?? "";
  const usuario = await usuarioPorToken(token);
  if (!usuario) {
    return NextResponse.json({ error: CADUCADO }, { status: 404 });
  }
  return NextResponse.json({
    nombre: usuario.nombre,
    usuario: usuario.usuario,
  });
}

export async function POST(peticion: Request) {
  const parseo = esquema.safeParse(await peticion.json().catch(() => null));
  if (!parseo.success) {
    return NextResponse.json({ error: "Faltan datos." }, { status: 422 });
  }

  const problema = problemaDeContrasena(parseo.data.contrasena);
  if (problema) {
    return NextResponse.json({ error: problema }, { status: 422 });
  }

  const { hash, sal } = await hashDeContrasena(parseo.data.contrasena);
  // Guardar la contraseña y quemar el token van en la misma sentencia: entre
  // dos, cabría un segundo uso del enlace.
  const listo = await ponerContrasena(parseo.data.token, hash, sal);
  if (!listo) {
    return NextResponse.json({ error: CADUCADO }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
