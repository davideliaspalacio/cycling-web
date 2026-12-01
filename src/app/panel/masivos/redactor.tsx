"use client";

import { useCallback, useEffect, useState } from "react";
import { Boton, Campo, Chip, Tarjeta } from "@/components/ui";

/**
 * Redactar y mandar un correo masivo.
 *
 * Tres pasos en una sola pantalla, en el orden en que se piensan: a quién,
 * qué le digo, y mandarlo. No son pestañas ni un asistente: quien escribe
 * necesita ver el contador de destinatarios mientras redacta, porque el texto
 * cambia según a cuántos y a quiénes va.
 *
 * ── Lo que esta pantalla evita ─────────────────────────────────────────────
 * Un correo masivo no se puede corregir. Por eso hay tres frenos antes del
 * envío: el contador dice a cuántos va **antes** de escribir, la vista previa
 * enseña el correo tal cual va a llegar, y la prueba lo manda de verdad a una
 * dirección propia. Y el botón final pide confirmación con el número delante.
 *
 * ── Por qué el envío va en un bucle ────────────────────────────────────────
 * El servidor manda de 40 en 40 y dice cuánto falta; esto vuelve a llamar
 * hasta que no quede nadie. Si se cierra la pestaña a mitad, no se pierde
 * nada: el servidor sabe quién ya la recibió, así que al volver y darle de
 * nuevo sigue por donde iba.
 */

type Opcion = { codigo: string; nombre: string };

type Plantilla = {
  id: string;
  nombre: string;
  asunto: string;
  titulo: string;
  cuerpo: string;
  botonTexto?: string;
  botonUrl?: string;
  formato: "simple" | "html";
};

type Cuenta = {
  total: number;
  inscritos: number;
  externos: number;
  /** Los que estaban en la lista pegada y además inscritos. */
  repetidos: number;
  invalidos: string[];
};

type Progreso = {
  total: number;
  enviados: number;
  faltan: number;
  terminado?: boolean;
};

export function Redactor({
  totalInscritos,
  etapas,
  estados,
  categorias,
}: {
  totalInscritos: number;
  etapas: Opcion[];
  estados: { codigo: string; nombre: string }[];
  categorias: Opcion[];
}) {
  const [etapa, setEtapa] = useState("");
  const [marcados, setMarcados] = useState<string[]>([]);
  const [cats, setCats] = useState<string[]>([]);
  const [soloConSaldo, setSoloConSaldo] = useState(false);
  const [listaExterna, setListaExterna] = useState("");
  const [formato, setFormato] = useState<"simple" | "html">("simple");
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [nombrePlantilla, setNombrePlantilla] = useState("");
  const [subiendo, setSubiendo] = useState(false);

  const [asunto, setAsunto] = useState("");
  const [titulo, setTitulo] = useState("");
  const [cuerpo, setCuerpo] = useState("");
  const [botonTexto, setBotonTexto] = useState("");
  const [botonUrl, setBotonUrl] = useState("");

  const [cuantos, setCuantos] = useState<Cuenta | null>(null);
  const [vista, setVista] = useState<{ ins: string; suelto: string } | null>(
    null,
  );
  /** Cuál de las dos versiones se está mirando. */
  const [verSuelto, setVerSuelto] = useState(false);
  const [correoPrueba, setCorreoPrueba] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [progreso, setProgreso] = useState<Progreso | null>(null);

  const filtro = useCallback(
    () => ({
      etapa: etapa || undefined,
      estados: marcados.length ? marcados : undefined,
      categorias: cats.length ? cats : undefined,
      soloConSaldo: soloConSaldo || undefined,
    }),
    [etapa, marcados, cats, soloConSaldo],
  );

  /*
   * El contador se recalcula solo al tocar cualquier filtro. El cuerpo se arma
   * aquí dentro, con los valores del estado, y no se lee de `filtro`: así la
   * petición usa siempre los valores de esta misma pasada y no los de la
   * anterior, y las dependencias del efecto son las de verdad.
   */
  useEffect(() => {
    let cancelado = false;
    /*
     * Medio segundo de espera: la lista externa se escribe o se pega, y sin
     * esto cada tecla de un pegado de 300 direcciones sería una consulta.
     */
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/panel/masivos/audiencia", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            etapa: etapa || undefined,
            estados: marcados.length ? marcados : undefined,
            categorias: cats.length ? cats : undefined,
            soloConSaldo: soloConSaldo || undefined,
            listaExterna: listaExterna || undefined,
          }),
        });
        const d = (await r.json()) as Cuenta;
        if (!cancelado && typeof d.total === "number") setCuantos(d);
      } catch {
        if (!cancelado) setCuantos(null);
      }
    }, 500);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [etapa, marcados, cats, soloConSaldo, listaExterna]);

  function alternar(lista: string[], valor: string): string[] {
    return lista.includes(valor)
      ? lista.filter((x) => x !== valor)
      : [...lista, valor];
  }

  function cuerpoCampana() {
    return {
      asunto: asunto.trim(),
      titulo: titulo.trim() || asunto.trim(),
      cuerpo: cuerpo.trim(),
      botonTexto: botonTexto.trim() || undefined,
      botonUrl: botonUrl.trim() || undefined,
      filtro: filtro(),
      listaExterna: listaExterna || undefined,
      formato,
    };
  }

  async function verVistaPrevia(enviarA?: string) {
    setError(null);
    setAviso(null);
    if (!asunto.trim() || !cuerpo.trim()) {
      setError("Escribe al menos el asunto y el mensaje.");
      return;
    }
    setOcupado(true);
    try {
      const r = await fetch("/api/panel/masivos/vista-previa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...cuerpoCampana(), enviarA }),
      });
      const d = (await r.json()) as {
        html?: string;
        htmlSuelto?: string;
        error?: string;
        pruebaEnviadaA?: string | null;
        ejemplo?: string;
      };
      if (!r.ok) {
        setError(d.error ?? "No se pudo generar la vista previa.");
        return;
      }
      setVista(
        d.html && d.htmlSuelto ? { ins: d.html, suelto: d.htmlSuelto } : null,
      );
      if (d.pruebaEnviadaA) {
        setAviso(`Prueba enviada a ${d.pruebaEnviadaA}. Revisa tu bandeja.`);
      } else if (d.ejemplo) {
        setAviso(`Así le llegaría a ${d.ejemplo}.`);
      }
    } catch {
      setError("No se pudo conectar.");
    } finally {
      setOcupado(false);
    }
  }

  async function mandar() {
    setError(null);
    setAviso(null);
    if (!asunto.trim() || !cuerpo.trim()) {
      setError("Escribe al menos el asunto y el mensaje.");
      return;
    }
    const n = cuantos?.total ?? 0;
    if (n === 0) {
      setError("Con ese filtro no hay nadie a quien escribirle.");
      return;
    }
    const seguro = window.confirm(
      `Vas a mandar "${asunto.trim()}" a ${n} persona(s).\n\n` +
        "Esto no se puede deshacer ni corregir después. ¿Seguimos?",
    );
    if (!seguro) return;

    setOcupado(true);
    try {
      const r = await fetch("/api/panel/masivos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpoCampana()),
      });
      const d = (await r.json()) as { envio?: { id: string }; error?: string };
      if (!r.ok || !d.envio) {
        setError(d.error ?? "No se pudo crear la campaña.");
        setOcupado(false);
        return;
      }
      await enviarPorLotes(d.envio.id);
    } catch {
      setError("No se pudo conectar.");
      setOcupado(false);
    }
  }

  /** Llama al servidor lote a lote hasta que no quede nadie. */
  async function enviarPorLotes(id: string) {
    let seguir = true;
    let vueltas = 0;
    while (seguir) {
      vueltas += 1;
      // Tope de seguridad: 100 vueltas son 4.000 destinatarios. Si se llega
      // ahí es que algo no avanza, y un bucle infinito en el navegador de
      // alguien es peor que parar y que lo retome a mano.
      if (vueltas > 100) {
        setError(
          "El envío se detuvo por seguridad tras muchos lotes. Vuelve a entrar para continuar.",
        );
        break;
      }
      try {
        const r = await fetch(`/api/panel/masivos/${id}`, { method: "POST" });
        const d = (await r.json()) as Progreso & { error?: string };
        if (!r.ok) {
          setError(d.error ?? "El envío se interrumpió.");
          break;
        }
        setProgreso(d);
        seguir = d.faltan > 0;
      } catch {
        setError(
          "Se perdió la conexión a mitad del envío. Nada se duplicó: vuelve a entrar y continúa.",
        );
        break;
      }
    }
    setOcupado(false);
  }

  /* -------------------------- Plantillas guardadas ------------------------ */

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const r = await fetch("/api/panel/masivos/plantillas");
        const d = (await r.json()) as { plantillas?: Plantilla[] };
        if (!cancelado && d.plantillas) setPlantillas(d.plantillas);
      } catch {
        /* Sin plantillas se puede escribir igual; no vale un error en pantalla. */
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  function cargarPlantilla(p: Plantilla) {
    setAsunto(p.asunto);
    setTitulo(p.titulo);
    setCuerpo(p.cuerpo);
    setBotonTexto(p.botonTexto ?? "");
    setBotonUrl(p.botonUrl ?? "");
    setFormato(p.formato);
    setNombrePlantilla(p.nombre);
    setVista(null);
    // La audiencia NO se carga: es la decisión que hay que volver a tomar cada
    // vez, y heredarla sin darse cuenta manda el correo a quien no tocaba.
    setAviso(
      `Cargada "${p.nombre}". Revisa a quién le va: eso no se guarda en la plantilla.`,
    );
  }

  async function guardarComoPlantilla() {
    setError(null);
    setAviso(null);
    const nombre = nombrePlantilla.trim();
    if (nombre.length < 3) {
      setError("Ponle un nombre a la plantilla para poder guardarla.");
      return;
    }
    if (!asunto.trim() || !cuerpo.trim()) {
      setError("Escribe al menos el asunto y el mensaje.");
      return;
    }
    setOcupado(true);
    try {
      const r = await fetch("/api/panel/masivos/plantillas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre,
          asunto: asunto.trim(),
          titulo: titulo.trim() || asunto.trim(),
          cuerpo: cuerpo.trim(),
          botonTexto: botonTexto.trim() || undefined,
          botonUrl: botonUrl.trim() || undefined,
          formato,
        }),
      });
      const d = (await r.json()) as { plantillas?: Plantilla[]; error?: string };
      if (!r.ok) {
        setError(d.error ?? "No se pudo guardar.");
        return;
      }
      setPlantillas(d.plantillas ?? []);
      setAviso(`Guardada como "${nombre}".`);
    } catch {
      setError("No se pudo conectar.");
    } finally {
      setOcupado(false);
    }
  }

  async function borrarPlantilla(p: Plantilla) {
    if (!window.confirm(`¿Borrar la plantilla "${p.nombre}"?`)) return;
    setOcupado(true);
    try {
      const r = await fetch(`/api/panel/masivos/plantillas?id=${p.id}`, {
        method: "DELETE",
      });
      const d = (await r.json()) as { plantillas?: Plantilla[] };
      if (d.plantillas) setPlantillas(d.plantillas);
    } finally {
      setOcupado(false);
    }
  }

  /* ------------------------------- Imágenes ------------------------------- */

  async function subirImagen(archivo: File) {
    setError(null);
    setAviso(null);
    setSubiendo(true);
    try {
      const cuerpoForm = new FormData();
      cuerpoForm.append("archivo", archivo);
      const r = await fetch("/api/panel/masivos/imagen", {
        method: "POST",
        body: cuerpoForm,
      });
      const d = (await r.json()) as { marca?: string; error?: string };
      if (!r.ok || !d.marca) {
        setError(d.error ?? "No se pudo subir la imagen.");
        return;
      }
      // Se añade al final en vez de en el cursor: saber dónde está el cursor
      // dentro de un textarea es frágil, y moverla una línea es trivial.
      setCuerpo((c) => `${c.trimEnd()}\n\n${d.marca}\n`);
      setAviso("Imagen añadida al final del mensaje. Muévela donde la quieras.");
    } catch {
      setError("No se pudo subir la imagen.");
    } finally {
      setSubiendo(false);
    }
  }

  const puedeMandar = Boolean(
    asunto.trim() && cuerpo.trim() && (cuantos?.total ?? 0) > 0,
  );

  return (
    <div className="mt-6 flex flex-col gap-6">
      {/* ---------------------------- A quién ---------------------------- */}
      <Tarjeta tono="nube" className="p-6">
        <h3 className="font-mono text-[0.72rem] font-bold uppercase tracking-[0.14em] text-tinta/70">
          1 · A quién le llega
        </h3>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo id="etapa" etiqueta="Etapa" ayuda="Vacío = las dos.">
            <select
              id="etapa"
              className="campo"
              value={etapa}
              onChange={(e) => setEtapa(e.target.value)}
            >
              <option value="">Todas las etapas</option>
              {etapas.map((e) => (
                <option key={e.codigo} value={e.codigo}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>

          <Campo
            id="saldo"
            etiqueta="Solo a quien debe dinero"
            ayuda="Útil para recordatorios de cuota."
          >
            <label className="flex items-center gap-2 text-[0.95rem]">
              <input
                type="checkbox"
                checked={soloConSaldo}
                onChange={(e) => setSoloConSaldo(e.target.checked)}
              />
              Solo con saldo pendiente
            </label>
          </Campo>
        </div>

        <p className="mt-5 font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] text-tinta/60">
          Cómo van de pago — sin marcar nada, van todos
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {estados.map((e) => (
            <button
              key={e.codigo}
              type="button"
              onClick={() => setMarcados((m) => alternar(m, e.codigo))}
              className={`rounded-full border-[3px] border-tinta px-3 py-1.5 text-[0.82rem] font-semibold ${
                marcados.includes(e.codigo) ? "bg-turquesa" : "bg-transparent"
              }`}
            >
              {e.nombre}
            </button>
          ))}
        </div>

        <p className="mt-5 font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] text-tinta/60">
          Categorías — sin marcar nada, van todas
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {categorias.map((c) => (
            <button
              key={c.codigo}
              type="button"
              onClick={() => setCats((m) => alternar(m, c.codigo))}
              className={`rounded-full border-[3px] border-tinta px-3 py-1.5 text-[0.78rem] font-semibold ${
                cats.includes(c.codigo) ? "bg-turquesa" : "bg-transparent"
              }`}
            >
              {c.nombre}
            </button>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Chip tono={cuantos?.total === 0 ? "alerta" : "sol"}>
            {cuantos === null ? "contando…" : `${cuantos.total} en total`}
          </Chip>
          {cuantos && (
            <span className="text-[0.85rem] text-tinta/75">
              {cuantos.inscritos} de {totalInscritos} inscritos
              {cuantos.externos > 0 && ` · ${cuantos.externos} de tu lista`}
              {cuantos.repetidos > 0 &&
                ` · ${cuantos.repetidos} de la lista ya están inscritos y no se repiten`}
            </span>
          )}
          {cuantos?.total === 0 && (
            <span className="text-[0.85rem] font-semibold text-tinta/70">
              Así no hay nadie a quien escribirle.
            </span>
          )}
        </div>

        <div className="mt-6 border-t-[3px] border-tinta pt-5">
          <Campo
            id="lista-externa"
            etiqueta="Tu propia lista de correos (opcional)"
            ayuda="Pega las direcciones que ya tenías: de ediciones anteriores, de interesados, de donde sea. Separadas por comas, por espacios o una por línea."
          >
            <textarea
              id="lista-externa"
              className="campo min-h-28 resize-y font-mono text-[0.85rem]"
              value={listaExterna}
              onChange={(e) => setListaExterna(e.target.value)}
              placeholder={"juan@gmail.com, maria@hotmail.com\npedro@yahoo.com"}
            />
          </Campo>
          {cuantos?.invalidos && cuantos.invalidos.length > 0 && (
            <p className="mt-2 rounded-2xl border-[3px] border-tinta bg-sol px-4 py-3 text-[0.84rem] font-semibold leading-snug">
              {cuantos.invalidos.length} no parecen correos y se van a ignorar:{" "}
              <span className="font-mono">
                {cuantos.invalidos.slice(0, 8).join(", ")}
                {cuantos.invalidos.length > 8 && "…"}
              </span>
              . El resto sí se manda; corrige estos si quieres incluirlos.
            </p>
          )}
          {(cuantos?.externos ?? 0) > 0 && (
            <p className="mt-2 text-[0.82rem] leading-relaxed text-tinta/70">
              A los de tu lista les llega el mismo mensaje, pero sin su nombre
              ni el enlace a su inscripción —no tienen— y con una línea que
              explica por qué lo reciben y cómo pedir la baja. Eso último evita
              que te marquen como spam y te hundan la entrega de los demás.
            </p>
          )}
        </div>
      </Tarjeta>

      {/* ----------------------------- Qué dice --------------------------- */}
      <Tarjeta tono="nube" className="p-6">
        <h3 className="font-mono text-[0.72rem] font-bold uppercase tracking-[0.14em] text-tinta/70">
          2 · Qué dice
        </h3>

        {plantillas.length > 0 && (
          <div className="mt-4 rounded-2xl border-[3px] border-tinta bg-marea/40 p-4">
            <p className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] text-tinta/70">
              Tus plantillas
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {plantillas.map((p) => (
                <span
                  key={p.id}
                  className="flex items-center gap-1 rounded-full border-[3px] border-tinta bg-nube px-3 py-1"
                >
                  <button
                    type="button"
                    onClick={() => cargarPlantilla(p)}
                    className="text-[0.82rem] font-semibold hover:underline"
                  >
                    {p.nombre}
                  </button>
                  <button
                    type="button"
                    aria-label={`Borrar la plantilla ${p.nombre}`}
                    onClick={() => borrarPlantilla(p)}
                    className="px-1 text-[0.9rem] font-bold text-tinta/50 hover:text-alerta"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <p className="mt-2 text-[0.8rem] text-tinta/70">
              Al cargar una, se trae el texto pero <strong>no a quién va</strong>.
              Eso se vuelve a elegir cada vez.
            </p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {[
            ["simple", "Texto con formato"],
            ["html", "HTML (avanzado)"],
          ].map(([valor, texto]) => (
            <button
              key={valor}
              type="button"
              onClick={() => {
                setFormato(valor as "simple" | "html");
                setVista(null);
              }}
              className={`rounded-full border-[3px] border-tinta px-3 py-1.5 text-[0.82rem] font-semibold ${
                formato === valor ? "bg-turquesa" : "bg-transparent"
              }`}
            >
              {texto}
            </button>
          ))}
        </div>

        {formato === "html" && (
          <p className="mt-3 rounded-2xl border-[3px] border-tinta bg-sol px-4 py-3 text-[0.84rem] font-semibold leading-snug">
            Modo avanzado. Lo que pegues se manda como HTML: si una etiqueta
            queda mal cerrada, el correo sale roto para todo el mundo y no se
            puede corregir después. Se quita lo que nunca debe ir en un correo
            (scripts, formularios), pero el resto es tu responsabilidad.{" "}
            <strong>Mándate una prueba antes, sí o sí.</strong> Si pegas un
            diseño completo, se manda tal cual y pierde el pie con los datos del
            evento.
          </p>
        )}

        <div className="mt-4 flex flex-col gap-4">
          <Campo
            id="asunto"
            etiqueta="Asunto"
            obligatorio
            ayuda="Lo que se ve en la bandeja de entrada. Corto y claro."
          >
            <input
              id="asunto"
              className="campo"
              maxLength={160}
              value={asunto}
              onChange={(e) => setAsunto(e.target.value)}
              placeholder="Entrega de kits: fechas y lugar"
            />
          </Campo>

          <Campo
            id="titulo"
            etiqueta="Titular"
            ayuda="El texto grande dentro del correo. Si lo dejas vacío, se usa el asunto."
          >
            <input
              id="titulo"
              className="campo"
              maxLength={120}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ya puedes reclamar tu kit"
            />
          </Campo>

          <Campo
            id="cuerpo"
            etiqueta="El mensaje"
            obligatorio
            ayuda={
              formato === "simple"
                ? "Escribe normal. Una línea en blanco entre párrafos."
                : "Pega aquí tu HTML. Puede ser un trozo o un diseño completo."
            }
          >
            <>
              <textarea
                id="cuerpo"
                className={`campo min-h-48 resize-y ${formato === "html" ? "font-mono text-[0.82rem]" : ""}`}
                maxLength={200_000}
                value={cuerpo}
                onChange={(e) => setCuerpo(e.target.value)}
                placeholder={
                  formato === "html"
                    ? '<h1>Entrega de kits</h1>\n<p>La entrega es el viernes...</p>'
                    : "Hola, te escribimos del Santander Xtreme.\n\n" +
                      "La entrega de kits será el **viernes 2 de julio** de 9 a 6 en el parque principal de Barichara.\n\n" +
                      "- Lleva tu documento\n- Llega antes de las 5\n\n" +
                      "Nos vemos en la línea de salida."
                }
              />

              <div className="mt-2 flex flex-wrap items-center gap-3">
                <label className="cursor-pointer rounded-full border-[3px] border-tinta bg-nube px-3 py-1.5 text-[0.82rem] font-semibold">
                  {subiendo ? "Subiendo…" : "Añadir una imagen"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    disabled={subiendo}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void subirImagen(f);
                      e.target.value = "";
                    }}
                  />
                </label>
                <span className="text-[0.8rem] text-tinta/60">
                  JPG, PNG, WEBP o GIF, hasta 3 MB.
                </span>
              </div>

              {formato === "simple" && (
                <div className="mt-3 rounded-2xl border-[3px] border-tinta bg-marea/40 px-4 py-3 text-[0.82rem] leading-relaxed">
                  <strong>Cómo dar formato</strong>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    <li>
                      <code className="raya-mono">**negrita**</code> → <strong>negrita</strong>
                    </li>
                    <li>
                      <code className="raya-mono">_cursiva_</code> → <em>cursiva</em>
                    </li>
                    <li>
                      <code className="raya-mono">## Un subtítulo</code> (en su propia línea)
                    </li>
                    <li>
                      <code className="raya-mono">- cada línea</code> para una lista con viñetas
                    </li>
                    <li>
                      <code className="raya-mono">[el texto](https://...)</code> para un enlace
                    </li>
                  </ul>
                </div>
              )}
            </>
          </Campo>

          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              id="boton-texto"
              etiqueta="Botón (opcional)"
              ayuda="El texto del botón. Déjalo vacío si no quieres botón."
            >
              <input
                id="boton-texto"
                className="campo"
                maxLength={60}
                value={botonTexto}
                onChange={(e) => setBotonTexto(e.target.value)}
                placeholder="Ver el recorrido"
              />
            </Campo>
            <Campo
              id="boton-url"
              etiqueta="Enlace del botón"
              ayuda="Tiene que empezar por https://"
            >
              <input
                id="boton-url"
                className="campo"
                value={botonUrl}
                onChange={(e) => setBotonUrl(e.target.value)}
                placeholder="https://www.santanderxtreme.com/recorrido"
              />
            </Campo>
          </div>
        </div>
      </Tarjeta>

      {/* ----------------------- Revisar y mandar ------------------------- */}
      <Tarjeta tono="nube" className="p-6">
        <h3 className="font-mono text-[0.72rem] font-bold uppercase tracking-[0.14em] text-tinta/70">
          3 · Revisar y mandar
        </h3>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Boton
            type="button"
            tono="nube"
            onClick={() => verVistaPrevia()}
            disabled={ocupado}
          >
            Ver cómo queda
          </Boton>

          <div className="flex items-end gap-2">
            <Campo
              id="prueba"
              etiqueta="Mandarme una prueba"
              ayuda="Llega con [PRUEBA] en el asunto y no cuenta para nadie."
            >
              <input
                id="prueba"
                className="campo"
                type="email"
                value={correoPrueba}
                onChange={(e) => setCorreoPrueba(e.target.value)}
                placeholder="tucorreo@gmail.com"
              />
            </Campo>
            <Boton
              type="button"
              tono="nube"
              className="mb-1"
              onClick={() => verVistaPrevia(correoPrueba.trim())}
              disabled={ocupado || !correoPrueba.trim()}
            >
              Enviar prueba
            </Boton>
          </div>
        </div>

        {aviso && (
          <p className="mt-4 rounded-2xl border-[3px] border-tinta bg-sol px-4 py-3 text-[0.88rem] font-semibold">
            {aviso}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-2xl border-[3px] border-tinta bg-alerta px-4 py-3 text-[0.88rem] font-semibold text-nube"
          >
            {error}
          </p>
        )}

        {vista && (
          <div className="mt-5">
            <div className="flex flex-wrap items-center gap-3">
              <p className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] text-tinta/60">
                Vista previa
              </p>
              {/*
                Dos pestañas, no una: a un inscrito y a alguien de la lista les
                llegan correos distintos, y el segundo solo se puede revisar si
                se puede ver.
              */}
              {[
                [false, "Como lo ve un inscrito"],
                [true, "Como lo ve tu lista"],
              ].map(([valor, texto]) => (
                <button
                  key={String(valor)}
                  type="button"
                  onClick={() => setVerSuelto(valor as boolean)}
                  className={`rounded-full border-[3px] border-tinta px-3 py-1 text-[0.78rem] font-semibold ${
                    verSuelto === valor ? "bg-turquesa" : "bg-transparent"
                  }`}
                >
                  {texto as string}
                </button>
              ))}
            </div>
            <iframe
              title="Vista previa del correo"
              srcDoc={verSuelto ? vista.suelto : vista.ins}
              sandbox=""
              className="mt-2 h-[460px] w-full rounded-2xl border-[3px] border-tinta bg-white"
            />
          </div>
        )}

        {progreso && (
          <div className="mt-5">
            <div className="flex items-baseline justify-between">
              <strong className="text-[0.95rem]">
                {progreso.terminado
                  ? "Enviado"
                  : `Enviando… ${progreso.enviados} de ${progreso.total}`}
              </strong>
              <span className="font-mono text-[0.75rem] text-tinta/70">
                faltan {progreso.faltan}
              </span>
            </div>
            <div className="mt-2 h-4 w-full overflow-hidden rounded-full border-[3px] border-tinta bg-nube">
              <div
                className="h-full bg-turquesa transition-[width] duration-500"
                style={{
                  width: `${progreso.total ? Math.round((progreso.enviados / progreso.total) * 100) : 0}%`,
                }}
              />
            </div>
            {progreso.terminado && (
              <p className="mt-3 text-[0.9rem] font-semibold">
                Listo: {progreso.enviados} correos enviados. Puedes ver si
                llegaron en{" "}
                <a href="/panel/correos" className="underline">
                  ¿Llegaron los correos?
                </a>
              </p>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-end gap-2 border-t-[3px] border-tinta pt-5">
          <Campo
            id="nombre-plantilla"
            etiqueta="Guardar esto como plantilla"
            ayuda="Para reusarlo otro día sin reescribirlo. Si repites el nombre, se actualiza."
          >
            <input
              id="nombre-plantilla"
              className="campo"
              maxLength={80}
              value={nombrePlantilla}
              onChange={(e) => setNombrePlantilla(e.target.value)}
              placeholder="Recordatorio de cuota vencida"
            />
          </Campo>
          <Boton
            type="button"
            tono="nube"
            className="mb-1"
            onClick={guardarComoPlantilla}
            disabled={ocupado || !nombrePlantilla.trim()}
          >
            Guardar plantilla
          </Boton>
        </div>

        <div className="mt-6 border-t-[3px] border-tinta pt-5">
          <Boton
            type="button"
            onClick={mandar}
            disabled={ocupado || !puedeMandar}
          >
            {ocupado && progreso
              ? "Enviando…"
              : `Mandar a ${cuantos?.total ?? 0} persona(s)`}
          </Boton>
          <p className="mt-2 text-[0.82rem] text-tinta/70">
            Se manda poco a poco, unos 100 por minuto, para que no acabe en
            spam. Puedes cerrar la pestaña: al volver continúa donde iba.
          </p>
        </div>
      </Tarjeta>
    </div>
  );
}
