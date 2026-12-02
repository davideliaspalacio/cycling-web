/**
 * Crea el primer administrador del panel.
 *
 * Existe por un huevo y gallina: crear usuarios desde la web exige ser
 * administrador, y el primer día no hay ninguno. En vez de abrir un agujero en
 * la web para resolverlo —una ruta que cree admins sin estar autenticado es
 * una puerta abierta para siempre—, se resuelve una sola vez desde aquí, que
 * solo puede correr quien ya tiene el DATABASE_URL.
 *
 * No pide contraseña: imprime un enlace de invitación. La persona la elige al
 * abrirlo y nadie más llega a saberla, ni quien corre este script.
 *
 *   node --env-file=.env.local scripts/crear-admin.mjs <usuario> "<nombre>"
 */
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

const [, , usuarioCrudo, nombre] = process.argv;

if (!usuarioCrudo || !nombre) {
  console.error(
    'Uso: node --env-file=.env.local scripts/crear-admin.mjs <usuario> "<Nombre Apellido>"',
  );
  process.exit(1);
}

const usuario = usuarioCrudo
  .normalize("NFD")
  .replace(/[̀-ͯ]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9._-]/g, "")
  .slice(0, 40);

if (usuario.length < 3) {
  console.error("El usuario necesita al menos 3 caracteres válidos.");
  process.exit(1);
}

/*
 * El dominio real, no `URL_PUBLICA`. Este script se corre desde la máquina de
 * alguien, donde esa variable apunta a localhost, y el enlace que imprimía
 * entonces era `http://localhost:3000/...`: inservible para la persona a la
 * que hay que mandárselo. Es el mismo error que ya se coló una vez en los
 * enlaces de los correos. Se puede forzar otro con BASE_INVITACION.
 */
const base = process.env.BASE_INVITACION ?? "https://www.santanderxtreme.com";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

try {
  const token = randomBytes(32).toString("base64url");
  const expira = new Date(Date.now() + 72 * 3_600_000).toISOString();

  await pool.query(
    `INSERT INTO usuarios_panel
       (id, usuario, nombre, rol, token_invitacion, token_expira, creado_por)
     VALUES ($1,$2,$3,'admin',$4,$5,$6)`,
    [randomUUID(), usuario, nombre, token, expira, "script"],
  );

  console.log(`\nAdministrador creado: ${nombre} (${usuario})\n`);
  console.log("Mándale este enlace. Vale 72 horas y se usa una sola vez:\n");
  console.log(`  ${base}/panel/clave/${token}\n`);
  console.log("Ahí elige su contraseña. Nadie más la va a saber.\n");
} catch (error) {
  if (/unique|duplicate/i.test(error.message)) {
    console.error(`\nYa existe un usuario «${usuario}».`);
    console.error("Para darle un enlace nuevo, usa «Volver a invitar» en /panel/usuarios.\n");
  } else {
    console.error("\nNo se pudo crear:", error.message, "\n");
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
