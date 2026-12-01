import type {
  EstadoInscripcion,
  FiltroAudiencia,
  Inscripcion,
} from "./tipos";

/**
 * A quién le toca un envío masivo.
 *
 * Vive aparte del almacén y de las rutas porque lo usan tres sitios que tienen
 * que coincidir exactamente: el contador que ve quien escribe la campaña, el
 * número que se congela al crearla y el lote que se manda. Si el contador
 * dijera 700 y el envío saliera a 680, nadie sabría cuál de los dos mintió.
 *
 * **Una lista vacía significa «todos», no «ninguno».** El caso normal es
 * escribirle a todo el mundo, y obligar a marcar los seis estados para eso es
 * una trampa en la que se cae un martes a las once de la noche.
 */

/** Los estados que se ofrecen para filtrar, con el nombre que entiende la gente. */
export const ESTADOS_AUDIENCIA: { codigo: EstadoInscripcion; nombre: string }[] =
  [
    { codigo: "PENDIENTE_PAGO", nombre: "Sin pagar todavía" },
    { codigo: "EN_VERIFICACION", nombre: "Esperando revisión" },
    { codigo: "AL_DIA", nombre: "Al día con sus cuotas" },
    { codigo: "EN_MORA", nombre: "En mora" },
    { codigo: "COMPLETA", nombre: "Ya pagó todo" },
  ];

/**
 * BORRADOR nunca entra, aunque se pida.
 *
 * Una inscripción en borrador es alguien que abrió el formulario y no lo
 * terminó. No ha aceptado nada ni ha dado permiso para que le escriban, y en
 * muchos casos el correo está a medio teclear. Escribirle es, además de
 * inútil, la forma más rápida de que un dominio nuevo acabe marcado como spam.
 */
function esAlcanzable(ins: Inscripcion): boolean {
  if (ins.estado === "BORRADOR") return false;
  const correo = ins.ciclista.correo?.trim();
  return Boolean(correo && correo.includes("@"));
}

export function destinatariosDe(
  inscripciones: Inscripcion[],
  filtro: FiltroAudiencia,
): Inscripcion[] {
  const estados = filtro.estados?.length ? new Set(filtro.estados) : null;
  const categorias = filtro.categorias?.length
    ? new Set(filtro.categorias)
    : null;

  const vistos = new Set<string>();

  return inscripciones.filter((ins) => {
    if (!esAlcanzable(ins)) return false;
    if (filtro.etapa && ins.etapa !== filtro.etapa) return false;
    if (estados && !estados.has(ins.estado)) return false;
    if (categorias && !categorias.has(ins.categoriaCodigo)) return false;
    if (filtro.soloConSaldo && ins.pagado >= ins.total) return false;

    /*
     * Una dirección, un correo. Pasa de verdad: una pareja que se inscribe con
     * el mismo correo, o alguien que inscribe a sus dos hijos. Recibir el
     * mismo aviso dos veces no informa el doble, molesta el doble.
     */
    const clave = ins.ciclista.correo.trim().toLowerCase();
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
}

/** Cómo se describe un filtro en una frase, para el historial del panel. */
export function describirFiltro(filtro: FiltroAudiencia): string {
  const partes: string[] = [];
  if (filtro.etapa) {
    partes.push(filtro.etapa === "ETAPA_1" ? "primera etapa" : "segunda etapa");
  }
  if (filtro.estados?.length) {
    partes.push(
      filtro.estados
        .map(
          (e) =>
            ESTADOS_AUDIENCIA.find((x) => x.codigo === e)?.nombre.toLowerCase() ??
            e,
        )
        .join(", "),
    );
  }
  if (filtro.categorias?.length) {
    partes.push(`${filtro.categorias.length} categoría(s)`);
  }
  if (filtro.soloConSaldo) partes.push("solo con saldo pendiente");
  return partes.length ? partes.join(" · ") : "todos los inscritos";
}
