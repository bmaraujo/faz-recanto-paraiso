/**
 * Botão flutuante de WhatsApp (UC-P07): um link `wa.me`, sem script de terceiro.
 * A mensagem acompanha a página (`lib/whatsapp.ts`). Sem número configurado, ou se a
 * configuração não carrega, o botão simplesmente não aparece (A4) — nada quebra.
 */
import { useConfigPublica } from "../../lib/useConfigPublica";
import { useContextoWhatsApp } from "../../lib/useContextoWhatsApp";
import { montarMensagem, montarUrlWhatsApp } from "../../lib/whatsapp";

interface Props {
  /** O que a página declara de si no HTML; a ilha da casa pode refiná-lo depois. */
  contextoInicial: "home" | "lista";
}

export function BotaoWhatsApp({ contextoInicial }: Props) {
  const estado = useConfigPublica();
  const contexto = useContextoWhatsApp({ tipo: contextoInicial });

  if (estado.situacao !== "ok") return null;
  const url = montarUrlWhatsApp(estado.dados.whatsapp, montarMensagem(contexto));
  if (url === undefined) return null;

  return (
    <a class="botao whatsapp-flutuante" href={url} target="_blank" rel="noopener noreferrer">
      Falar no WhatsApp
    </a>
  );
}
