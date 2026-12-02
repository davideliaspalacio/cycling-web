import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  cambiarEstadoUsuario,
  crearUsuario,
  listarUsuarios,
  reinvitarUsuario,
} from "@/lib/almacen";
import { COOKIE_SESION, leerSesion, puedeAdministrar } from "@/lib/sesion";
import { nuevoIdUsuario, normalizarUsuario, tokenDeInvitacion } from "@/lib/usuarios";

export const dynamic = "force-dynamic";

/**
 * Las cuentas del panel: crear, desactivar y volver a invitar.
 *
 * ── Quién puede ────────────────────────────────────────────────────────────
 * Solo una sesión de un usuario con rol `admin`. **La clave compartida no
 * basta**, aunque abra el panel: quien entra por ahí no es nadie en concreto, y
 * crear cuentas desde una identidad que no se puede atribuir a una persona
 * vacía el sentido de tener cuentas.
 *
 * Eso deja un huevo y gallina el primer día, cuando todavía no hay ningún
 * admin. Se resuelve una sola vez con `scripts/crear-admin.mjs`, que corre
 * desde la máquina de quien tiene el DATABASE_URL — no por la web.
 *
 * ── Qué devuelve al crear ──────────────────────────────────────────────────
 * Un enlace de invitación, no una contraseña. La contraseña la elige la
 * persona al abrirlo y nadie más llega a saberla. Una contraseña que alguien
 * teclea en un chat o en un WhatsApp queda ahí para siempre y hay que rotarla;
 * un enlace que caduca a las 72 horas y se quema al usarlo, no.
 */

const esquemaNuevo = z.object({
  usuario: z.string().trim().min(3, "El usuario es muy corto.").max(40),
  nombre: z.string().trim().min(3, "Escribe el nombre de la persona.").max(60),
  rol: z.enum(["admin", "operador"]).default("operador"),
});

function urlBase(): string {
  return process.env.URL_PUBLICA ?? "https://www.santanderxtreme.com";
}

export async function GET(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!sesion) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  // Ver la lista no es administrarla: saber quién tiene acceso es justo lo
  // que debería poder mirar cualquiera que entre al panel.
  return NextResponse.json({
    usuarios: await listarUsuarios(),
    puedoAdministrar: puedeAdministrar(sesion),
  });
}

export async function POST(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!puedeAdministrar(sesion)) {
    return NextResponse.json(
      {
        error:
          "Para crear usuarios hay que entrar con una cuenta de administrador, no con la clave compartida.",
      },
      { status: 403 },
    );
  }

  const parseo = esquemaNuevo.safeParse(await peticion.json().catch(() => null));
  if (!parseo.success) {
    return NextResponse.json(
      { error: parseo.error.issues[0]?.message ?? "Faltan datos." },
      { status: 422 },
    );
  }

  const usuario = normalizarUsuario(parseo.data.usuario);
  if (usuario.length < 3) {
    return NextResponse.json(
      { error: "El usuario solo admite letras, números, punto, guion y guion bajo." },
      { status: 422 },
    );
  }

  const { token, expira } = tokenDeInvitacion();
  try {
    await crearUsuario({
      id: nuevoIdUsuario(),
      usuario,
      nombre: parseo.data.nombre,
      rol: parseo.data.rol,
      token,
      tokenExpira: expira,
      creadoPor: sesion!.nombre,
    });
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    if (/unique|duplicate/i.test(mensaje)) {
      return NextResponse.json(
        { error: `Ya existe un usuario «${usuario}».` },
        { status: 409 },
      );
    }
    throw error;
  }

  return NextResponse.json({
    usuarios: await listarUsuarios(),
    enlace: `${urlBase()}/panel/clave/${token}`,
    expira,
  });
}

/** Activar, desactivar o volver a invitar. */
export async function PATCH(peticion: NextRequest) {
  const sesion = leerSesion(peticion.cookies.get(COOKIE_SESION)?.value);
  if (!puedeAdministrar(sesion)) {
    return NextResponse.json(
      { error: "Hace falta una cuenta de administrador." },
      { status: 403 },
    );
  }
  const cuerpo = (await peticion.json().catch(() => ({}))) as {
    id?: string;
    accion?: "activar" | "desactivar" | "reinvitar";
  };
  if (!cuerpo.id || !cuerpo.accion) {
    return NextResponse.json({ error: "Faltan datos." }, { status: 422 });
  }

  if (cuerpo.accion === "reinvitar") {
    /*
     * Reinvitar borra la contraseña anterior. Es lo que se hace cuando alguien
     * la olvidó o cuando se sospecha que se filtró: si la vieja siguiera
     * valiendo, el enlace nuevo no arreglaría nada.
     */
    const { token, expira } = tokenDeInvitacion();
    await reinvitarUsuario(cuerpo.id, token, expira);
    return NextResponse.json({
      usuarios: await listarUsuarios(),
      enlace: `${urlBase()}/panel/clave/${token}`,
      expira,
    });
  }

  await cambiarEstadoUsuario(cuerpo.id, cuerpo.accion === "activar");
  return NextResponse.json({ usuarios: await listarUsuarios() });
}
