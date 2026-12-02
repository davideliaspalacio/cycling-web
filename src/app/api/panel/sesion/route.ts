import { NextResponse } from "next/server";
import { anotarAcceso, usuarioParaEntrar } from "@/lib/almacen";
import { COOKIE_SESION, claveCorrecta, crearSesion } from "@/lib/sesion";
import { contrasenaCorrecta, normalizarUsuario } from "@/lib/usuarios";

/**
 * Entrar al panel. Ni la clave ni la contraseña vuelven en la respuesta.
 *
 * Dos puertas, y la primera es la buena:
 *
 * 1. **Usuario y contraseña.** La sesión lleva quién es, así que lo que quede
 *    en `revisado_por` es verdad y no lo que alguien tecleó.
 *
 * 2. **La clave compartida**, que sigue valiendo y es la puerta de atrás: el
 *    día que algo falle con las cuentas, la organización tiene que poder
 *    entrar a su propio panel igual. Quien entra así escribe su nombre y ese
 *    nombre es lo único que queda, así que no puede administrar usuarios.
 *
 * ── Por qué todos los fallos dicen lo mismo ────────────────────────────────
 * «Usuario o contraseña incorrectos» tanto si el usuario no existe, como si
 * está desactivado, como si la contraseña está mal. Distinguirlos le confirma
 * a quien prueba cuáles de los nombres que se inventó existen de verdad, que
 * es justo la mitad del trabajo de entrar sin permiso.
 */
const FALLO = "Usuario o contraseña incorrectos.";

function conCookie(valor: string) {
  const respuesta = NextResponse.json({ ok: true });
  respuesta.cookies.set(COOKIE_SESION, valor, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 12 * 3600,
  });
  return respuesta;
}

export async function POST(peticion: Request) {
  const cuerpo = (await peticion.json().catch(() => ({}))) as {
    clave?: string;
    nombre?: string;
    usuario?: string;
    contrasena?: string;
  };

  /* ----------------------- Con usuario y contraseña ---------------------- */
  if (cuerpo.usuario?.trim()) {
    const usuario = normalizarUsuario(cuerpo.usuario);
    const contrasena = cuerpo.contrasena ?? "";
    const ficha = await usuarioParaEntrar(usuario);

    /*
     * Se comprueba la contraseña aunque el usuario no exista, contra un hash
     * que no es de nadie. Si no, un usuario inexistente respondería al
     * instante y uno real tardaría lo que tarda scrypt, y esa diferencia de
     * tiempo basta para ir descubriendo qué nombres existen.
     */
    const vale =
      ficha?.activo === true &&
      (await contrasenaCorrecta(contrasena, ficha.hash, ficha.sal));

    if (!ficha) {
      await contrasenaCorrecta(
        contrasena,
        "0".repeat(128),
        "0".repeat(32),
      ).catch(() => false);
    }

    if (!vale || !ficha) {
      return NextResponse.json({ error: FALLO }, { status: 401 });
    }

    await anotarAcceso(ficha.id);
    return conCookie(
      crearSesion(ficha.nombre, { usuario: ficha.usuario, rol: ficha.rol }),
    );
  }

  /* ------------------------- Con la clave compartida --------------------- */
  if (!cuerpo.nombre?.trim()) {
    return NextResponse.json({ error: "Escribe tu nombre." }, { status: 400 });
  }
  if (!cuerpo.clave || !claveCorrecta(cuerpo.clave)) {
    return NextResponse.json({ error: "Clave incorrecta." }, { status: 401 });
  }
  return conCookie(crearSesion(cuerpo.nombre.trim()));
}

/** Salir. */
export async function DELETE() {
  const respuesta = NextResponse.json({ ok: true });
  respuesta.cookies.set(COOKIE_SESION, "", { path: "/", maxAge: 0 });
  return respuesta;
}
