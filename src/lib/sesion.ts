// Sin `server-only`: `proxy.ts` corre en su propio contexto y también lo usa.
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

/**
 * Sesión del panel: cookie firmada con HMAC.
 *
 * Hay dos formas de conseguirla y la diferencia importa:
 *
 * **Usuario y contraseña** (`usuarios_panel`). La sesión lleva el usuario, así
 * que `revisado_por` dice quién aprobó de verdad. Es lo que debe usar todo el
 * mundo.
 *
 * **La clave compartida** (`PANEL_CLAVE`), que sigue valiendo. Quien entra así
 * teclea su nombre y ese nombre es lo único que queda: puede poner el que
 * quiera. Se mantiene porque es la puerta de atrás para el día que algo falle
 * con las cuentas y haya que entrar igual — quitarla sin más dejaría a la
 * organización fuera de su propio panel. Las sesiones que vienen de ahí no
 * llevan `usuario`, y por eso no pueden administrar usuarios.
 *
 * Este archivo no importa `server-only` ni toca la base: `proxy.ts` corre en su
 * propio contexto y solo necesita saber si la cookie es válida.
 */

export const COOKIE_SESION = "sx_panel";
const DURACION_HORAS = 12;

/** Sin secreto configurado no hay sesión posible: mejor fallar que fingir. */
function secreto(): string {
  const s = process.env.PANEL_SECRETO;
  if (!s || s.length < 16) {
    throw new Error(
      "Falta PANEL_SECRETO (mínimo 16 caracteres) para firmar la sesión del panel.",
    );
  }
  return s;
}

function firmar(datos: string): string {
  return createHmac("sha256", secreto()).update(datos).digest("base64url");
}

/**
 * Comparación en tiempo constante: una comparación normal filtra la clave.
 *
 * Exportada porque el receptor del webhook de correos compara su propio
 * secreto y tiene exactamente el mismo problema.
 */
export function igualSinFiltrar(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export function claveCorrecta(intento: string): boolean {
  const esperada = process.env.PANEL_CLAVE;
  if (!esperada) return false;
  return igualSinFiltrar(intento, esperada);
}

export type Sesion = {
  nombre: string;
  expira: number;
  /** Ausente en las sesiones abiertas con la clave compartida. */
  usuario?: string;
  rol?: "admin" | "operador";
};

export function crearSesion(
  nombre: string,
  identidad?: { usuario: string; rol: "admin" | "operador" },
): string {
  const cuerpo: Sesion = {
    nombre: nombre.slice(0, 60),
    expira: Date.now() + DURACION_HORAS * 3_600_000,
    ...(identidad ? { usuario: identidad.usuario, rol: identidad.rol } : {}),
  };
  const datos = Buffer.from(JSON.stringify(cuerpo)).toString("base64url");
  return `${datos}.${firmar(datos)}`;
}

export function leerSesion(cookie: string | undefined): Sesion | null {
  if (!cookie) return null;
  const corte = cookie.lastIndexOf(".");
  if (corte < 1) return null;
  const datos = cookie.slice(0, corte);
  const firma = cookie.slice(corte + 1);
  if (!igualSinFiltrar(firma, firmar(datos))) return null;
  try {
    const s = JSON.parse(Buffer.from(datos, "base64url").toString()) as Sesion;
    return s.expira > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/**
 * `true` si esta sesión puede administrar usuarios.
 *
 * La clave compartida no basta: quien entra por ahí no es nadie en concreto, y
 * crear cuentas desde una identidad que no se puede atribuir a una persona
 * vacía el sentido de tener cuentas.
 */
export function puedeAdministrar(sesion: Sesion | null): boolean {
  return Boolean(sesion?.usuario && sesion.rol === "admin");
}

/** Para generar un PANEL_SECRETO al configurar el despliegue. */
export function secretoNuevo(): string {
  return randomBytes(32).toString("base64url");
}
