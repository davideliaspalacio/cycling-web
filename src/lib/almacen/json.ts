import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import type {
  Abono,
  CodigoConUsos,
  CodigoReferido,
  CorreoEnviado,
  CorreoSeguido,
  EstadoEntrega,
  Inscripcion,
  ResumenCorreos,
  EnvioMasivo,
  PlantillaGuardada,
  UsuarioPanel,
} from "../tipos";
import { CODIGO_ETAPA_HISTORICA } from "../catalogo";

/**
 * Almacén en archivo JSON — el respaldo para cuando no hay DATABASE_URL.
 *
 * Sirve para levantar el proyecto y ver la demo completa sin base de datos.
 * No aguanta producción: no hay transacciones ni concurrencia real, y en un
 * contenedor sin volumen el archivo se pierde en cada despliegue. La versión
 * de verdad está en `postgres.ts`; `index.ts` escoge entre las dos.
 */

const DIR = path.join(process.cwd(), ".datos");
const ARCHIVO_INSCRIPCIONES = path.join(DIR, "inscripciones.json");
const ARCHIVO_CORREOS = path.join(DIR, "correos.json");
const ARCHIVO_ABONOS = path.join(DIR, "abonos.json");
const ARCHIVO_CODIGOS = path.join(DIR, "codigos.json");
const ARCHIVO_MASIVOS = path.join(DIR, "masivos.json");
const ARCHIVO_PLANTILLAS = path.join(DIR, "plantillas.json");
const ARCHIVO_USUARIOS = path.join(DIR, "usuarios.json");

type Tabla<T> = { registros: T[] };

let cola: Promise<unknown> = Promise.resolve();
/** Serializa las escrituras para que dos requests no se pisen el archivo. */
function enFila<T>(fn: () => Promise<T>): Promise<T> {
  const siguiente = cola.then(fn, fn);
  cola = siguiente.catch(() => undefined);
  return siguiente;
}

async function leer<T>(archivo: string): Promise<Tabla<T>> {
  try {
    const crudo = await fs.readFile(archivo, "utf8");
    return JSON.parse(crudo) as Tabla<T>;
  } catch {
    return { registros: [] };
  }
}

async function escribir<T>(archivo: string, tabla: Tabla<T>): Promise<void> {
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(archivo, JSON.stringify(tabla, null, 2), "utf8");
}

/* ---------------------------------- Inscripciones --------------------------------- */

/**
 * Rellena lo que un archivo escrito antes de las etapas no trae.
 *
 * Mismo criterio que en Postgres: la etapa de respaldo es la **primera** y no
 * la activa —un registro viejo es de la etapa 1, y suponer la activa le
 * cambiaría los planes de pago—, y el precio de lista se deduce de lo que debe
 * más lo que se le descontó. Nada de esto reescribe el archivo: es al leer.
 */
function hidratar(ins: Inscripcion): Inscripcion {
  const descuento = ins.descuento ?? 0;
  return {
    ...ins,
    etapa: ins.etapa ?? CODIGO_ETAPA_HISTORICA,
    descuento,
    precioBase: ins.precioBase ?? ins.total + descuento,
  };
}

export async function listarInscripciones(): Promise<Inscripcion[]> {
  const { registros } = await leer<Inscripcion>(ARCHIVO_INSCRIPCIONES);
  return registros
    .map(hidratar)
    .sort((a, b) => b.creadaEn.localeCompare(a.creadaEn));
}

export async function guardarInscripcion(
  inscripcion: Inscripcion,
): Promise<Inscripcion> {
  return enFila(async () => {
    const tabla = await leer<Inscripcion>(ARCHIVO_INSCRIPCIONES);
    const i = tabla.registros.findIndex((r) => r.id === inscripcion.id);
    const conFecha = { ...inscripcion, actualizadaEn: new Date().toISOString() };
    if (i >= 0) tabla.registros[i] = conFecha;
    else tabla.registros.push(conFecha);
    await escribir(ARCHIVO_INSCRIPCIONES, tabla);
    return conFecha;
  });
}

export async function inscripcionPorReferencia(
  referencia: string,
): Promise<Inscripcion | undefined> {
  const { registros } = await leer<Inscripcion>(ARCHIVO_INSCRIPCIONES);
  const base = referencia.split("-").slice(0, 2).join("-").toUpperCase();
  const fila = registros.find((r) => r.referencia === base);
  return fila && hidratar(fila);
}

export async function inscripcionPorId(id: string): Promise<Inscripcion | undefined> {
  const { registros } = await leer<Inscripcion>(ARCHIVO_INSCRIPCIONES);
  const fila = registros.find((r) => r.id === id);
  return fila && hidratar(fila);
}

/** Búsqueda del portal del ciclista: documento + correo. */
export async function buscarInscripcion(
  identificacion: string,
  correo: string,
): Promise<Inscripcion | undefined> {
  const { registros } = await leer<Inscripcion>(ARCHIVO_INSCRIPCIONES);
  const fila = registros.find(
    (r) =>
      r.ciclista.identificacion.trim() === identificacion.trim() &&
      r.ciclista.correo.trim().toLowerCase() === correo.trim().toLowerCase(),
  );
  return fila && hidratar(fila);
}

export async function inscripcionDuplicada(
  identificacion: string,
): Promise<Inscripcion | undefined> {
  const { registros } = await leer<Inscripcion>(ARCHIVO_INSCRIPCIONES);
  const fila = registros.find(
    (r) =>
      r.ciclista.identificacion.trim() === identificacion.trim() &&
      r.estado !== "BORRADOR",
  );
  return fila && hidratar(fila);
}

/**
 * Equivalente al reclamo atómico de Postgres, pero aquí no hay transacciones:
 * es best-effort. Otra razón para no usar este almacén en producción.
 */
export async function reclamarCuota(
  inscripcionId: string,
  numero: number,
  minutosAbandono = 15,
): Promise<{ intentos: number } | null> {
  return enFila(async () => {
    const tabla = await leer<Inscripcion>(ARCHIVO_INSCRIPCIONES);
    const ins = tabla.registros.find((r) => r.id === inscripcionId);
    const cuota = ins?.cuotas.find((c) => c.numero === numero);
    if (!ins || !cuota || cuota.estado === "PAGADA") return null;
    const viejo =
      !cuota.transaccionId &&
      (!cuota.ultimoIntentoEn ||
        Date.now() - new Date(cuota.ultimoIntentoEn).getTime() >
          minutosAbandono * 60_000);
    if (cuota.estado === "EN_PROCESO" && !viejo) return null;
    cuota.estado = "EN_PROCESO";
    cuota.intentos += 1;
    cuota.ultimoIntentoEn = new Date().toISOString();
    await escribir(ARCHIVO_INSCRIPCIONES, tabla);
    return { intentos: cuota.intentos };
  });
}

/* ------------------------------------- Abonos -------------------------------------- */

/**
 * Los abonos van en su propio archivo, no dentro de la inscripción.
 *
 * Es el mismo criterio que en Postgres: guardar una inscripción no puede
 * arrastrar ni pisar las evidencias y su historial de revisión. Aquí además
 * hay una razón práctica — `guardarInscripcion` reescribe el registro completo
 * desde un objeto en memoria, y un objeto que se leyó antes de la revisión la
 * borraría al volver a guardarse.
 */

export async function crearAbono(abono: Abono): Promise<Abono> {
  return enFila(async () => {
    const tabla = await leer<Abono>(ARCHIVO_ABONOS);
    tabla.registros.push(abono);
    await escribir(ARCHIVO_ABONOS, tabla);
    return abono;
  });
}

export async function abonosDe(inscripcionId: string): Promise<Abono[]> {
  const { registros } = await leer<Abono>(ARCHIVO_ABONOS);
  return registros
    .filter((a) => a.inscripcionId === inscripcionId)
    .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
}

export async function abonoPorId(id: string): Promise<Abono | undefined> {
  const { registros } = await leer<Abono>(ARCHIVO_ABONOS);
  return registros.find((a) => a.id === id);
}

export async function abonosPorRevisar(limite = 100): Promise<Abono[]> {
  const { registros } = await leer<Abono>(ARCHIVO_ABONOS);
  return registros
    .filter((a) => a.estado === "ENVIADA" || a.estado === "EN_REVISION")
    .sort((a, b) => a.creadoEn.localeCompare(b.creadoEn))
    .slice(0, limite);
}

export async function abonosConMismaEvidencia(
  sha256: string,
  exceptoId?: string,
): Promise<Abono[]> {
  const { registros } = await leer<Abono>(ARCHIVO_ABONOS);
  return registros
    .filter((a) => a.evidenciaSha256 === sha256 && a.id !== exceptoId)
    .sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));
}

/**
 * Equivalente al reclamo atómico de Postgres, pero aquí no hay transacciones:
 * es best-effort, igual que `reclamarCuota`. Otra razón para no usar este
 * almacén en producción.
 */
export async function reclamarAbono(
  id: string,
  revisadoPor?: string,
  minutosAbandono = 15,
): Promise<Abono | null> {
  return enFila(async () => {
    const tabla = await leer<Abono>(ARCHIVO_ABONOS);
    const abono = tabla.registros.find((a) => a.id === id);
    if (!abono) return null;
    const abandonado =
      abono.estado === "EN_REVISION" &&
      (!abono.revisadoEn ||
        Date.now() - new Date(abono.revisadoEn).getTime() >
          minutosAbandono * 60_000);
    if (abono.estado !== "ENVIADA" && !abandonado) return null;
    abono.estado = "EN_REVISION";
    abono.revisadoEn = new Date().toISOString();
    if (revisadoPor) abono.revisadoPor = revisadoPor;
    await escribir(ARCHIVO_ABONOS, tabla);
    return abono;
  });
}

export async function resolverAbono(params: {
  id: string;
  estado: Extract<Abono["estado"], "VERIFICADA" | "RECHAZADA">;
  montoAprobado?: number;
  motivoRechazo?: string;
  revisadoPor: string;
}): Promise<Abono | null> {
  return enFila(async () => {
    const tabla = await leer<Abono>(ARCHIVO_ABONOS);
    const abono = tabla.registros.find((a) => a.id === params.id);
    if (!abono) return null;
    if (abono.estado !== "ENVIADA" && abono.estado !== "EN_REVISION") return null;
    abono.estado = params.estado;
    abono.montoAprobado =
      params.estado === "VERIFICADA" ? params.montoAprobado : undefined;
    abono.motivoRechazo =
      params.estado === "RECHAZADA" ? params.motivoRechazo : undefined;
    abono.revisadoPor = params.revisadoPor;
    abono.revisadoEn = new Date().toISOString();
    await escribir(ARCHIVO_ABONOS, tabla);
    return abono;
  });
}

/* ------------------------------------ Correos ------------------------------------- */

export async function registrarCorreo(correo: CorreoEnviado): Promise<void> {
  await enFila(async () => {
    const tabla = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
    tabla.registros.unshift(correo);
    tabla.registros = tabla.registros.slice(0, 200);
    await escribir(ARCHIVO_CORREOS, tabla);
  });
}

export async function listarCorreos(): Promise<CorreoEnviado[]> {
  const { registros } = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
  return registros;
}

/** Ver la nota en `postgres.ts`: no puede tener tope de filas. */
export async function ultimoCorreoPorPlantilla(): Promise<Map<string, string>> {
  const { registros } = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
  const mapa = new Map<string, string>();
  for (const c of registros) {
    if (!c.referencia) continue;
    const clave = `${c.referencia}·${c.plantilla}`;
    const actual = mapa.get(clave);
    if (!actual || c.enviadoEn > actual) mapa.set(clave, c.enviadoEn);
  }
  return mapa;
}

export async function correoPorId(id: string): Promise<CorreoEnviado | undefined> {
  const { registros } = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
  return registros.find((c) => c.id === id);
}

/* ------------------------ Seguimiento de la entrega ----------------------- */
//
// Misma semántica que en `postgres.ts`, resuelta en memoria. Aquí no hay
// concurrencia real que valga, pero las escrituras siguen pasando por `enFila`
// para no perder un evento contra otro que llegue a la vez.

/** Las filas viejas del archivo no tienen el campo: no confirmadas. */
const entregaDe = (c: CorreoEnviado): EstadoEntrega =>
  c.estadoEntrega ?? "SIN_CONFIRMAR";

const RANGO: Record<EstadoEntrega, number> = {
  SIN_CONFIRMAR: 0,
  ENTREGADO: 1,
  ABIERTO: 2,
  QUEJA: 3,
  REBOTADO: 4,
};

export async function correoDelProveedor(pistas: {
  ids: string[];
  destinatario?: string;
  referencia?: string;
}): Promise<{ id: string } | undefined> {
  const { registros } = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
  const ids = new Set(pistas.ids.filter(Boolean));
  const porId = registros.find(
    (c) =>
      ids.has(c.id) ||
      (c.proveedorRequestId ? ids.has(c.proveedorRequestId) : false) ||
      (c.proveedorId ? ids.has(c.proveedorId) : false),
  );
  if (porId) return { id: porId.id };

  if (!pistas.destinatario) return undefined;
  const destino = pistas.destinatario.toLowerCase();
  const candidatos = registros
    .filter(
      (c) =>
        c.para.toLowerCase() === destino &&
        (!pistas.referencia || c.referencia === pistas.referencia),
    )
    .sort((a, b) => b.enviadoEn.localeCompare(a.enviadoEn));
  return candidatos[0] ? { id: candidatos[0].id } : undefined;
}

export async function anotarEntrega(
  id: string,
  evento: {
    estado: Exclude<EstadoEntrega, "SIN_CONFIRMAR">;
    ocurridoEn: string;
    reboteTipo?: "DURO" | "BLANDO";
    reboteMotivo?: string;
    reboteDiagnostico?: string;
  },
): Promise<boolean> {
  return enFila(async () => {
    const tabla = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
    const c = tabla.registros.find((r) => r.id === id);
    if (!c) return false;

    if (evento.estado === "ENTREGADO") c.entregadoEn ??= evento.ocurridoEn;
    if (evento.estado === "ABIERTO") c.abiertoEn ??= evento.ocurridoEn;
    if (evento.estado === "QUEJA") c.quejaEn ??= evento.ocurridoEn;
    if (evento.estado === "REBOTADO") {
      c.rebotadoEn = evento.ocurridoEn;
      c.reboteTipo = evento.reboteTipo;
      c.reboteMotivo = evento.reboteMotivo;
      c.reboteDiagnostico = evento.reboteDiagnostico;
    }
    // Solo sube de rango: una entrega tardía no borra un rebote.
    if (RANGO[evento.estado] > RANGO[entregaDe(c)]) c.estadoEntrega = evento.estado;

    await escribir(ARCHIVO_CORREOS, tabla);
    return true;
  });
}

/** `html` fuera: el listado no lo pinta y aquí son cientos de KB en memoria. */
function sinHtml(c: CorreoEnviado): Omit<CorreoEnviado, "html"> {
  const copia: Record<string, unknown> = { ...c };
  delete copia.html;
  return copia as Omit<CorreoEnviado, "html">;
}

export async function seguimientoCorreos(params: {
  q?: string;
  estado?: EstadoEntrega;
  limite?: number;
} = {}): Promise<CorreoSeguido[]> {
  const [{ registros }, inscripciones] = await Promise.all([
    leer<CorreoEnviado>(ARCHIVO_CORREOS),
    listarInscripciones(),
  ]);
  const porReferencia = new Map(inscripciones.map((i) => [i.referencia, i]));
  const aguja = params.q?.trim().toLowerCase();

  return registros
    .map((c) => {
      const ins = c.referencia ? porReferencia.get(c.referencia) : undefined;
      return {
        ...sinHtml(c),
        estadoEntrega: entregaDe(c),
        ciclista: ins
          ? {
              nombres: ins.ciclista.nombres,
              apellidos: ins.ciclista.apellidos,
              identificacion: ins.ciclista.identificacion,
            }
          : undefined,
      } satisfies CorreoSeguido;
    })
    .filter((c) => {
      if (params.estado && c.estadoEntrega !== params.estado) return false;
      if (!aguja) return true;
      const nombre = c.ciclista
        ? `${c.ciclista.nombres} ${c.ciclista.apellidos}`.toLowerCase()
        : "";
      return (
        c.para.toLowerCase().includes(aguja) ||
        (c.referencia ?? "").toLowerCase().includes(aguja) ||
        c.asunto.toLowerCase().includes(aguja) ||
        nombre.includes(aguja) ||
        (c.ciclista?.identificacion ?? "").includes(aguja)
      );
    })
    .sort((a, b) => b.enviadoEn.localeCompare(a.enviadoEn))
    .slice(0, params.limite ?? 200);
}

export async function resumenCorreos(desde: string): Promise<ResumenCorreos> {
  const { registros } = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
  const cuenta = (fn: (c: CorreoEnviado) => boolean) =>
    registros.filter(fn).length;
  return {
    total: registros.length,
    hoy: cuenta((c) => c.enviadoEn >= desde),
    // Abierto implica entregado: quien lo abrió, lo recibió.
    entregados: cuenta((c) => ["ENTREGADO", "ABIERTO"].includes(entregaDe(c))),
    rebotados: cuenta((c) => entregaDe(c) === "REBOTADO"),
    quejas: cuenta((c) => entregaDe(c) === "QUEJA"),
    // Un correo simulado o que nunca salió no está "sin confirmar": no hay
    // nada que confirmar. Se cuentan aparte.
    sinConfirmar: cuenta(
      (c) =>
        entregaDe(c) === "SIN_CONFIRMAR" &&
        c.proveedor !== "sin-configurar" &&
        c.proveedor !== "simulacion",
    ),
    noSalieron: cuenta((c) => c.proveedor === "sin-configurar"),
    simulados: cuenta((c) => c.proveedor === "simulacion"),
  };
}

/* --------------------------- Códigos de referido --------------------------- */

/**
 * Misma interfaz que en Postgres, con las mismas reglas: el código llega ya
 * normalizado, se desactiva en vez de borrarse, y borrar solo se admite sin
 * usos. Lo que no hay aquí es atomicidad de verdad —`enFila` serializa las
 * escrituras de este proceso y nada más—, que es la razón de siempre para no
 * usar este almacén en producción.
 */

export async function codigoPorTexto(
  codigo: string,
): Promise<CodigoReferido | undefined> {
  const { registros } = await leer<CodigoReferido>(ARCHIVO_CODIGOS);
  return registros.find((c) => c.codigo === codigo);
}

export async function listarCodigos(): Promise<CodigoConUsos[]> {
  const [{ registros }, inscripciones] = await Promise.all([
    leer<CodigoReferido>(ARCHIVO_CODIGOS),
    listarInscripciones(),
  ]);
  return registros
    .slice()
    .sort(
      (a, b) =>
        Number(b.activo) - Number(a.activo) ||
        b.creadoEn.localeCompare(a.creadoEn),
    )
    .map((c) => ({
      ...c,
      inscripciones: inscripciones
        .filter((i) => i.codigoReferido === c.codigo)
        .map((i) => ({
          referencia: i.referencia,
          nombres: i.ciclista.nombres,
          apellidos: i.ciclista.apellidos,
          creadaEn: i.creadaEn,
          descuento: i.descuento ?? 0,
          total: i.total,
        })),
    }));
}

export async function crearCodigo(params: {
  codigo: string;
  propietario: string;
  creadoPor: string;
}): Promise<CodigoReferido | null> {
  return enFila(async () => {
    const tabla = await leer<CodigoReferido>(ARCHIVO_CODIGOS);
    if (tabla.registros.some((c) => c.codigo === params.codigo)) return null;
    const nuevo: CodigoReferido = {
      codigo: params.codigo,
      propietario: params.propietario,
      activo: true,
      usos: 0,
      creadoEn: new Date().toISOString(),
      creadoPor: params.creadoPor,
    };
    tabla.registros.push(nuevo);
    await escribir(ARCHIVO_CODIGOS, tabla);
    return nuevo;
  });
}

export async function cambiarActivoCodigo(
  codigo: string,
  activo: boolean,
): Promise<CodigoReferido | undefined> {
  return enFila(async () => {
    const tabla = await leer<CodigoReferido>(ARCHIVO_CODIGOS);
    const c = tabla.registros.find((x) => x.codigo === codigo);
    if (!c) return undefined;
    c.activo = activo;
    await escribir(ARCHIVO_CODIGOS, tabla);
    return c;
  });
}

export async function sumarUsoDeCodigo(
  codigo: string,
): Promise<CodigoReferido | null> {
  return enFila(async () => {
    const tabla = await leer<CodigoReferido>(ARCHIVO_CODIGOS);
    const c = tabla.registros.find((x) => x.codigo === codigo);
    if (!c || !c.activo) return null;
    c.usos += 1;
    await escribir(ARCHIVO_CODIGOS, tabla);
    return c;
  });
}

export async function borrarCodigo(
  codigo: string,
): Promise<"BORRADO" | "CON_USOS" | "NO_EXISTE"> {
  const inscripciones = await listarInscripciones();
  if (inscripciones.some((i) => i.codigoReferido === codigo)) return "CON_USOS";
  return enFila(async () => {
    const tabla = await leer<CodigoReferido>(ARCHIVO_CODIGOS);
    const antes = tabla.registros.length;
    tabla.registros = tabla.registros.filter((c) => c.codigo !== codigo);
    if (tabla.registros.length === antes) return "NO_EXISTE";
    await escribir(ARCHIVO_CODIGOS, tabla);
    return "BORRADO";
  });
}

/* ---------------------------- Envíos masivos ------------------------------ */

export async function crearEnvioMasivo(envio: EnvioMasivo): Promise<void> {
  const { registros } = await leer<EnvioMasivo>(ARCHIVO_MASIVOS);
  registros.push(envio);
  await escribir(ARCHIVO_MASIVOS, { registros });
}

export async function listarEnviosMasivos(): Promise<EnvioMasivo[]> {
  const { registros } = await leer<EnvioMasivo>(ARCHIVO_MASIVOS);
  return [...registros].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
}

export async function envioMasivoPorId(
  id: string,
): Promise<EnvioMasivo | undefined> {
  const { registros } = await leer<EnvioMasivo>(ARCHIVO_MASIVOS);
  return registros.find((e) => e.id === id);
}

export async function marcarEnvioMasivo(
  id: string,
  estado: EnvioMasivo["estado"],
): Promise<void> {
  const { registros } = await leer<EnvioMasivo>(ARCHIVO_MASIVOS);
  const envio = registros.find((e) => e.id === id);
  if (!envio) return;
  envio.estado = estado;
  if (estado === "ENVIADO" || estado === "CANCELADO") {
    envio.terminadoEn = new Date().toISOString();
  }
  await escribir(ARCHIVO_MASIVOS, { registros });
}

/** Ver la nota en `postgres.ts`: es lo que hace reintentable un lote. */
export async function yaRecibieronMasivo(id: string): Promise<Set<string>> {
  const { registros } = await leer<CorreoEnviado>(ARCHIVO_CORREOS);
  return new Set(
    registros
      .filter((c) => c.envioMasivoId === id)
      .map((c) => c.para.trim().toLowerCase()),
  );
}

/* --------------------------- Plantillas guardadas -------------------------- */

export async function listarPlantillas(): Promise<PlantillaGuardada[]> {
  const { registros } = await leer<PlantillaGuardada>(ARCHIVO_PLANTILLAS);
  return [...registros].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Ver la nota en `postgres.ts`: guardar con el mismo nombre pisa, no falla. */
export async function guardarPlantilla(p: PlantillaGuardada): Promise<void> {
  const { registros } = await leer<PlantillaGuardada>(ARCHIVO_PLANTILLAS);
  const sinLaVieja = registros.filter((x) => x.nombre !== p.nombre);
  sinLaVieja.push(p);
  await escribir(ARCHIVO_PLANTILLAS, { registros: sinLaVieja });
}

export async function borrarPlantilla(id: string): Promise<void> {
  const { registros } = await leer<PlantillaGuardada>(ARCHIVO_PLANTILLAS);
  await escribir(ARCHIVO_PLANTILLAS, {
    registros: registros.filter((x) => x.id !== id),
  });
}

/* ---------------------------- Usuarios del panel --------------------------- */
/*
 * El espejo del almacén de Postgres, para que la demo local corra sin base.
 * Guarda el hash y la sal igual que allá: aquí tampoco hay contraseñas en
 * claro, aunque el archivo esté en el disco de quien clona el repo.
 */

type FilaUsuarioJson = UsuarioPanel & {
  hash?: string;
  sal?: string;
  token?: string;
  tokenExpira?: string;
};

const sinSecretos = (u: FilaUsuarioJson): UsuarioPanel => ({
  id: u.id,
  usuario: u.usuario,
  nombre: u.nombre,
  rol: u.rol,
  activo: u.activo,
  tieneContrasena: Boolean(u.hash && u.sal),
  invitacionPendiente: Boolean(u.token),
  invitacionExpira: u.tokenExpira,
  ultimoAcceso: u.ultimoAcceso,
  creadoEn: u.creadoEn,
  creadoPor: u.creadoPor,
});

export async function listarUsuarios(): Promise<UsuarioPanel[]> {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  return registros.map(sinSecretos).sort((a, b) =>
    a.activo === b.activo
      ? a.usuario.localeCompare(b.usuario)
      : a.activo
        ? -1
        : 1,
  );
}

export async function crearUsuario(params: {
  id: string;
  usuario: string;
  nombre: string;
  rol: UsuarioPanel["rol"];
  token: string;
  tokenExpira: string;
  creadoPor: string;
}): Promise<void> {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  registros.push({
    id: params.id,
    usuario: params.usuario,
    nombre: params.nombre,
    rol: params.rol,
    activo: true,
    tieneContrasena: false,
    invitacionPendiente: true,
    invitacionExpira: params.tokenExpira,
    creadoEn: new Date().toISOString(),
    creadoPor: params.creadoPor,
    token: params.token,
    tokenExpira: params.tokenExpira,
  });
  await escribir(ARCHIVO_USUARIOS, { registros });
}

export async function usuarioParaEntrar(usuario: string) {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  const u = registros.find((x) => x.usuario === usuario);
  if (!u) return undefined;
  return {
    id: u.id,
    usuario: u.usuario,
    nombre: u.nombre,
    rol: u.rol,
    activo: u.activo,
    hash: u.hash,
    sal: u.sal,
  };
}

export async function usuarioPorToken(
  token: string,
): Promise<UsuarioPanel | undefined> {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  const u = registros.find(
    (x) =>
      x.token === token &&
      x.activo &&
      (x.tokenExpira ?? "") > new Date().toISOString(),
  );
  return u ? sinSecretos(u) : undefined;
}

export async function ponerContrasena(
  token: string,
  hash: string,
  sal: string,
): Promise<boolean> {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  const u = registros.find(
    (x) =>
      x.token === token &&
      x.activo &&
      (x.tokenExpira ?? "") > new Date().toISOString(),
  );
  if (!u) return false;
  u.hash = hash;
  u.sal = sal;
  delete u.token;
  delete u.tokenExpira;
  await escribir(ARCHIVO_USUARIOS, { registros });
  return true;
}

export async function anotarAcceso(id: string): Promise<void> {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  const u = registros.find((x) => x.id === id);
  if (!u) return;
  u.ultimoAcceso = new Date().toISOString();
  await escribir(ARCHIVO_USUARIOS, { registros });
}

export async function cambiarEstadoUsuario(
  id: string,
  activo: boolean,
): Promise<void> {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  const u = registros.find((x) => x.id === id);
  if (!u) return;
  u.activo = activo;
  await escribir(ARCHIVO_USUARIOS, { registros });
}

export async function reinvitarUsuario(
  id: string,
  token: string,
  expira: string,
): Promise<void> {
  const { registros } = await leer<FilaUsuarioJson>(ARCHIVO_USUARIOS);
  const u = registros.find((x) => x.id === id);
  if (!u) return;
  u.token = token;
  u.tokenExpira = expira;
  delete u.hash;
  delete u.sal;
  await escribir(ARCHIVO_USUARIOS, { registros });
}
