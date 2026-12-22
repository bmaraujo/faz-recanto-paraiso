/**
 * Botão flutuante de WhatsApp (UC-P07): um link `wa.me`, sem script de terceiro.
 * A mensagem acompanha a página (`lib/whatsapp.ts`). Sem número configurado, ou se a
 * configuração não carrega, o botão simplesmente não aparece (A4) — nada quebra.
 */
import { useEffect, useState } from "preact/hooks";

import { obterConfigPublica } from "../../lib/api";
import { useRecurso } from "../../lib/useRecurso";
import {
  assinarContextoWhatsApp,
  lerContextoWhatsApp,
  montarMensagem,
  montarUrlWhatsApp,
  type ContextoWhatsApp,
} from "../../lib/whatsapp";

interface Props {
  /** O que a página declara de si no HTML; a ilha da casa pode refiná-lo depois. */
  contextoInicial: "home" | "lista";
}

export function BotaoWhatsApp({ contextoInicial }: Props) {
  const { estado } = useRecurso(obterConfigPublica, []);
  const [contexto, definirContexto] = useState<ContextoWhatsApp>(() =>
    lerContextoWhatsApp().tipo === "casa" ? lerContextoWhatsApp() : { tipo: contextoInicial },
  );

  useEffect(() => assinarContextoWhatsApp(definirContexto), []);

  if (estado.situacao !== "ok") return null;
  const url = montarUrlWhatsApp(estado.dados.whatsapp, montarMensagem(contexto));
  if (url === undefined) return null;

  return (
    <a class="botao whatsapp-flutuante" href={url} target="_blank" rel="noopener noreferrer">
      Falar no WhatsApp
    </a>
  );
}
