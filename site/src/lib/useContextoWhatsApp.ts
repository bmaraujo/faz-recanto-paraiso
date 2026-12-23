import { useEffect, useState } from "preact/hooks";

import { assinarContextoWhatsApp, lerContextoWhatsApp, type ContextoWhatsApp } from "./whatsapp";

/** O contexto atual do WhatsApp, atualizado quando outra ilha o muda. */
export function useContextoWhatsApp(padrao: ContextoWhatsApp): ContextoWhatsApp {
  const [contexto, definirContexto] = useState<ContextoWhatsApp>(() => {
    const atual = lerContextoWhatsApp();
    return atual.tipo === "casa" ? atual : padrao;
  });

  useEffect(() => assinarContextoWhatsApp(definirContexto), []);
  return contexto;
}
