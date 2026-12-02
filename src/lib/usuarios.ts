import "server-only";
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

/**
 * Contraseñas de los usuarios del panel.
 *
 * ── Cómo se guardan ────────────────────────────────────────────────────────
 * No se guardan. Se guarda `scrypt(contraseña, sal)` y la sal, distinta por
 * usuario. Quien lea la base entera no puede saber la contraseña de nadie, y
 * dos personas con la misma contraseña tienen hashes distintos — sin sal,
 * verlas iguales ya delata una de las dos.
 *
 * scrypt y no SHA: SHA está hecho para ser rápido, que es exactamente lo que
 * no se quiere aquí. scrypt es lento y gasta memoria a propósito, así que
 * probar millones de contraseñas contra un volcado robado deja de ser gratis.
 * Viene en Node, sin dependencias.
 *
 * ── Cómo se entrega una cuenta ─────────────────────────────────────────────
 * Con un enlace de un solo uso, no con una contraseña. Una contraseña que
 * alguien teclea en un chat o en un correo queda ahí para siempre y hay que
 * rotarla; un enlace que caduca y se quema al usarlo, no. Quien lo abre elige
 * su contraseña y nadie más llega a saberla, yo incluido.
 */

/** Coste de scrypt. 64 bytes de salida es lo que recomienda la propia API. */
const LARGO_HASH = 64;

/** Cuánto vive una invitación. Lo bastante para un fin de semana. */
export const HORAS_INVITACION = 72;

export const LARGO_MINIMO_CONTRASENA = 10;

export async function hashDeContrasena(
  contrasena: string,
): Promise<{ hash: string; sal: string }> {
  const sal = randomBytes(16).toString("hex");
  const derivada = (await scryptAsync(
    contrasena,
    sal,
    LARGO_HASH,
  )) as Buffer;
  return { hash: derivada.toString("hex"), sal };
}

/** Comprueba una contraseña contra su hash, en tiempo constante. */
export async function contrasenaCorrecta(
  contrasena: string,
  hash: string | undefined,
  sal: string | undefined,
): Promise<boolean> {
  if (!hash || !sal) return false;
  const derivada = (await scryptAsync(contrasena, sal, LARGO_HASH)) as Buffer;
  const guardada = Buffer.from(hash, "hex");
  if (guardada.length !== derivada.length) return false;
  return timingSafeEqual(guardada, derivada);
}

/**
 * Qué le falta a una contraseña para servir.
 *
 * Un largo mínimo y poco más, a propósito. Las reglas de "una mayúscula, un
 * número y un símbolo" producen `Password1!` en todas partes: se cumplen con
 * lo primero que se le ocurre a cualquiera y lo que de verdad protege es el
 * largo. Se rechazan además las cuatro o cinco que todo el mundo escribe.
 */
const DEMASIADO_COMUNES = [
  "contrasena",
  "contraseña",
  "password",
  "12345678",
  "1234567890",
  "santanderxtreme",
  "qwertyuiop",
];

export function problemaDeContrasena(contrasena: string): string | null {
  if (contrasena.length < LARGO_MINIMO_CONTRASENA) {
    return `La contraseña tiene que tener al menos ${LARGO_MINIMO_CONTRASENA} caracteres.`;
  }
  const plana = contrasena.toLowerCase().replace(/\s+/g, "");
  if (DEMASIADO_COMUNES.some((c) => plana.includes(c))) {
    return "Esa contraseña es de las que se prueban primero. Elige otra.";
  }
  return null;
}

/** Un token de invitación: 32 bytes al azar, imposibles de adivinar. */
export function tokenDeInvitacion(): { token: string; expira: string } {
  return {
    token: randomBytes(32).toString("base64url"),
    expira: new Date(Date.now() + HORAS_INVITACION * 3_600_000).toISOString(),
  };
}

/** El nombre de usuario, normalizado: minúsculas y sin adornos. */
export function normalizarUsuario(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 40);
}

export function nuevoIdUsuario(): string {
  return randomUUID();
}
