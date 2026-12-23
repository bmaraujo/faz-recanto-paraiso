/**
 * Coluna "Contato" do rodapé (UC-P07). Só aparece quando há um número de WhatsApp
 * utilizável: sem ele (A4) ou com a configuração fora do ar, o rodapé não promete um
 * canal que não existe. A configuração já é pedida pelo botão flutuante e fica em
 * cache, então esta ilha não gera outra requisição.
 */
import { useConfigPublica } from "../../lib/useConfigPublica";
import { useContextoWhatsApp } from "../../lib/useContextoWhatsApp";
import { montarMensagem, montarUrlWhatsApp } from "../../lib/whatsapp";

export function ContatoDoRodape() {
  const estado = useConfigPublica();
  const contexto = useContextoWhatsApp({ tipo: "lista" });

  if (estado.situacao !== "ok") return null;
  const url = montarUrlWhatsApp(estado.dados.whatsapp, montarMensagem(contexto));
  if (url === undefined) return null;

  return (
    <div>
      <h2>Contato</h2>
      <p>
        Dúvidas e reservas:{" "}
        <a href={url} target="_blank" rel="noopener noreferrer">
          fale com o proprietário pelo WhatsApp
        </a>
        .
      </p>
    </div>
  );
}
