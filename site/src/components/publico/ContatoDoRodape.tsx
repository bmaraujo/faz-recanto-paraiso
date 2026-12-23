/**
 * Coluna "Contato" do rodapé (UC-P07). Só aparece quando há um número de WhatsApp
 * utilizável: sem ele (A4) ou com a configuração fora do ar, o rodapé não promete um
 * canal que não existe. A configuração já é pedida pelo botão flutuante e fica em
 * cache, então esta ilha não gera outra requisição.
 */
import { useConfigPublica } from "../../lib/useConfigPublica";
import { useContextoWhatsApp } from "../../lib/useContextoWhatsApp";
import { montarMensagem, montarUrlWhatsApp } from "../../lib/whatsapp";

/** Aceita só algo com forma de e-mail; o valor vem da API e vira `href`, então não confiamos nele. */
const FORMA_DE_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export function ContatoDoRodape() {
  const estado = useConfigPublica();
  const contexto = useContextoWhatsApp({ tipo: "lista" });

  if (estado.situacao !== "ok") return null;
  const urlWhatsApp = montarUrlWhatsApp(estado.dados.whatsapp, montarMensagem(contexto));
  const email = FORMA_DE_EMAIL.test(estado.dados.emailContato) ? estado.dados.emailContato : undefined;
  if (urlWhatsApp === undefined && email === undefined) return null;

  return (
    <div>
      <h2>Contato</h2>
      <p>
        {urlWhatsApp !== undefined && (
          <>
            WhatsApp:{" "}
            <a href={urlWhatsApp} target="_blank" rel="noopener noreferrer">
              fale com o proprietário
            </a>
            .
          </>
        )}
        {urlWhatsApp !== undefined && email !== undefined && <br />}
        {email !== undefined && (
          <>
            E-mail: <a href={`mailto:${email}`}>{email}</a>
          </>
        )}
      </p>
    </div>
  );
}
