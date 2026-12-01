/**
 * De lo que escribe una persona al HTML que viaja en el correo.
 *
 * Hay dos modos, y la diferencia importa:
 *
 * **simple** — el de siempre y el que debería usar todo el mundo. El texto se
 * escapa **entero y primero**, y solo después se reconocen unas pocas marcas
 * (`**negrita**`, listas, enlaces). Como el escapado va antes, nada de lo que
 * teclee la persona puede convertirse en HTML: ni una etiqueta a medias, ni un
 * `<` suelto. Una campaña escrita así no puede salir rota.
 *
 * **html** — para pegar un diseño hecho en otra herramienta. Aquí el escapado
 * no existe, porque el objetivo es justo que el HTML sea HTML. A cambio se
 * limpia lo que nunca debería viajar en un correo (scripts, formularios,
 * manejadores de eventos) y se asume el riesgo que el modo simple elimina: una
 * etiqueta mal cerrada rompe el correo de todo el mundo y la vista previa es
 * la única defensa.
 */

const ENLACE_SEGURO = /^https?:\/\//i;

/** Escapa el texto de una persona antes de que toque el HTML. */
export function escapar(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* --------------------------- Estilos en línea ----------------------------- */
/*
 * Todo va en `style=`, no en clases. El correo no lleva hoja de estilos: Gmail
 * recorta el <style> del <head> en varias de sus vistas, y Outlook ignora la
 * mitad. Lo único que se respeta en todas partes son los atributos en línea.
 */
const FUENTE =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Helvetica,Arial,sans-serif";
const TINTA = "#12263a";
const RIO = "#1f7a8c";
const GRIS = "#5b7083";

const ESTILO_P = `margin:0 0 16px;font-family:${FUENTE};font-size:15px;line-height:1.62;color:#2b4257`;
const ESTILO_H = `margin:26px 0 10px;font-family:${FUENTE};font-size:19px;font-weight:800;letter-spacing:-0.02em;color:${TINTA}`;
const ESTILO_LI = `margin:0 0 7px;font-family:${FUENTE};font-size:15px;line-height:1.55;color:#2b4257`;
const ESTILO_A = `color:${RIO};font-weight:700;text-decoration:underline`;
const ESTILO_IMG =
  "display:block;width:100%;max-width:540px;height:auto;margin:18px 0;border:3px solid " +
  TINTA +
  ";border-radius:16px";

/** Las marcas que se reconocen dentro de una línea ya escapada. */
function enLinea(escapado: string): string {
  return (
    escapado
      // ![pie](url) antes que el enlace, porque comparten la forma.
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt: string, url: string) =>
        ENLACE_SEGURO.test(desescaparUrl(url))
          ? `<img src="${desescaparUrl(url)}" alt="${alt}" style="${ESTILO_IMG}">`
          : "",
      )
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, texto: string, url: string) =>
        ENLACE_SEGURO.test(desescaparUrl(url))
          ? `<a href="${desescaparUrl(url)}" style="${ESTILO_A}">${texto}</a>`
          : texto,
      )
      .replace(/\*\*([^*]+)\*\*/g, `<strong style="color:${TINTA}">$1</strong>`)
      .replace(/(^|[\s(])_([^_]+)_(?=[\s.,;:!?)]|$)/g, "$1<em>$2</em>")
  );
}

/**
 * El escapado convirtió `&` en `&amp;`, y una URL con parámetros los lleva.
 * Dentro de un `href` hay que devolverlos, o el enlace se rompe justo en las
 * direcciones con `?a=1&b=2`, que son las de cualquier mapa o formulario.
 */
function desescaparUrl(url: string): string {
  return url.replace(/&amp;/g, "&");
}

/** Convierte el texto con marcas simples en el HTML del cuerpo del correo. */
export function renderSimple(texto: string): string {
  const bloques = texto.split(/\n\s*\n/);
  const salida: string[] = [];

  for (const bloque of bloques) {
    const lineas = bloque.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lineas.length === 0) continue;

    // Una lista es un bloque donde TODAS las líneas empiezan por guion. Si
    // solo algunas lo hacen es un párrafo que empieza con un guion, y
    // convertirlo en lista a medias queda peor que no hacer nada.
    const esLista = lineas.every((l) => /^[-*]\s+/.test(l));
    if (esLista) {
      const items = lineas
        .map(
          (l) =>
            `<li style="${ESTILO_LI}">${enLinea(escapar(l.replace(/^[-*]\s+/, "")))}</li>`,
        )
        .join("");
      salida.push(
        `<ul style="margin:0 0 16px;padding-left:22px">${items}</ul>`,
      );
      continue;
    }

    if (/^#{1,3}\s+/.test(lineas[0]) && lineas.length === 1) {
      salida.push(
        `<h2 style="${ESTILO_H}">${enLinea(escapar(lineas[0].replace(/^#{1,3}\s+/, "")))}</h2>`,
      );
      continue;
    }

    const cuerpo = lineas
      .map((l) => enLinea(escapar(l)))
      .join("<br>");
    // Una imagen sola no va dentro de un párrafo: <p> le mete margen por
    // debajo y en Outlook la desplaza.
    if (/^<img /.test(cuerpo) && !/<\/?(br|a|strong|em)/.test(cuerpo)) {
      salida.push(cuerpo);
    } else {
      salida.push(`<p style="${ESTILO_P}">${cuerpo}</p>`);
    }
  }

  return salida.join("");
}

/* ------------------------------ Modo avanzado ----------------------------- */

/**
 * Limpia el HTML pegado de lo que no debe viajar en un correo.
 *
 * No es un aislante contra alguien malicioso: quien pega esto ya entró al
 * panel con la clave de la organización y puede hacer cosas peores. Es contra
 * lo que se cuela sin querer al copiar de un editor visual — el script de
 * seguimiento de la herramienta, un `onclick` que allí hacía algo y aquí no, un
 * `<form>` que ningún cliente de correo va a respetar.
 *
 * Que un cliente de correo encuentre eso y decida mandar el correo a spam es
 * mucho más probable que cualquier ataque, y le cuesta la entrega a todos.
 */
export function limpiarHtml(html: string): string {
  return (
    html
      // Etiquetas que se llevan su contenido por delante.
      .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
      .replace(/<iframe[\s\S]*?<\/iframe\s*>/gi, "")
      .replace(/<object[\s\S]*?<\/object\s*>/gi, "")
      .replace(/<embed[\s\S]*?>/gi, "")
      .replace(/<\/?(form|input|button|select|textarea)\b[^>]*>/gi, "")
      // Manejadores de eventos: onclick, onload, onerror…
      .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
      .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
      .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, "")
      // Esquemas que no pintan nada bueno en un correo. `data:image` se queda:
      // es como se incrusta una imagen pequeña y es inofensivo.
      .replace(/(href|src)\s*=\s*"\s*javascript:[^"]*"/gi, '$1="#"')
      .replace(/(href|src)\s*=\s*'\s*javascript:[^']*'/gi, "$1='#'")
      .replace(/(href|src)\s*=\s*"\s*data:(?!image\/)[^"]*"/gi, '$1="#"')
  );
}

/** `true` si lo pegado es un documento entero y no un trozo. */
export function esDocumentoCompleto(html: string): boolean {
  return /<html[\s>]|<body[\s>]|<!doctype/i.test(html);
}

/**
 * El cuerpo del correo, en el modo que toque.
 *
 * Devuelve además si hay que envolverlo con la cabecera y el pie de la marca.
 * Un diseño completo pegado de otra herramienta ya trae los suyos, y meterlo
 * dentro de los nuestros daría dos cabeceras y dos pies.
 */
export function renderCuerpo(
  texto: string,
  formato: "simple" | "html",
): { html: string; documentoCompleto: boolean } {
  if (formato === "html") {
    const limpio = limpiarHtml(texto);
    return { html: limpio, documentoCompleto: esDocumentoCompleto(limpio) };
  }
  return { html: renderSimple(texto), documentoCompleto: false };
}

export const PIE_GRIS = GRIS;
export const FUENTE_CORREO = FUENTE;
