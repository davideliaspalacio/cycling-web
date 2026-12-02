import { usuarioPorToken } from "@/lib/almacen";
import { Tarjeta, TituloSeccion } from "@/components/ui";
import { FormularioClave } from "./formulario";

export const dynamic = "force-dynamic";
export const metadata = { title: "Crea tu contraseña — Santander Xtreme" };

/**
 * Donde una persona invitada elige su contraseña.
 *
 * El token se comprueba aquí, en el servidor, antes de pintar nada: así quien
 * abre un enlace caducado ve el motivo en vez de un formulario que va a
 * fallar al enviarlo.
 */
export default async function PaginaClave({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const usuario = await usuarioPorToken(token);

  if (!usuario) {
    return (
      <main className="mx-auto w-full max-w-lg px-5 py-16">
        <Tarjeta tono="nube" className="p-8">
          <TituloSeccion eyebrow="Acceso" titulo="Ese enlace ya no sirve" />
          <p className="mt-4 text-[0.95rem] leading-relaxed text-tinta/75">
            O ya se usó, o pasaron las 72 horas desde que se creó. Los dos
            casos son a propósito: un enlace que entra al panel no puede quedar
            dando vueltas en un chat para siempre.
          </p>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-tinta/75">
            Pídele a quien te lo mandó que te genere uno nuevo desde{" "}
            <strong>Panel → Usuarios</strong>.
          </p>
        </Tarjeta>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-lg px-5 py-16">
      <Tarjeta tono="nube" className="p-8">
        <TituloSeccion
          eyebrow="Acceso al panel"
          titulo={`Hola, ${usuario.nombre.split(" ")[0]}`}
        />
        <p className="mt-3 text-[0.95rem] leading-relaxed text-tinta/75">
          Tu usuario es <strong className="raya-mono">{usuario.usuario}</strong>.
          Elige una contraseña y ya puedes entrar. Nadie más la va a saber: no
          se guarda en ninguna parte en claro, ni nosotros podemos verla.
        </p>
        <FormularioClave token={token} usuario={usuario.usuario} />
      </Tarjeta>
    </main>
  );
}
