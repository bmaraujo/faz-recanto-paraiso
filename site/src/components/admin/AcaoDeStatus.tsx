/**
 * O botão que troca o status da casa em um clique (UC-A02): Ativar / Desativar / Reativar.
 * Serve à lista e ao formulário. Quem decide se pode ativar é o servidor (RN7); quando recusa,
 * esta tela mostra a lista do que falta, na linguagem de quem vai corrigir (E3, E4).
 */
import { useState } from "preact/hooks";

import type { Casa, StatusCasa } from "@recanto/shared";

import { codigoDoErro, ErroAdmin } from "../../lib/admin/apiAdmin";
import { ACAO_DE_STATUS, rotuloDoItemFaltando } from "../../lib/admin/rotulos";

import { useAdmin } from "./contexto";
import { Erro } from "./Estados";

function itensFaltando(erro: unknown): string[] | undefined {
  if (codigoDoErro(erro) !== "CASA_INCOMPLETA" || !(erro instanceof ErroAdmin)) return undefined;
  const faltando = erro.corpo?.detalhes["faltando"];
  return Array.isArray(faltando) ? faltando.filter((item): item is string => typeof item === "string") : [];
}

export function AcaoDeStatus({
  casaId,
  status,
  aoMudar,
}: {
  casaId: string;
  status: StatusCasa;
  aoMudar: (casa: Casa) => void;
}) {
  const { cliente } = useAdmin();
  const [ocupado, definirOcupado] = useState(false);
  const [falha, definirFalha] = useState<unknown>(undefined);
  const acao = ACAO_DE_STATUS[status];

  async function executar(): Promise<void> {
    definirOcupado(true);
    definirFalha(undefined);
    try {
      aoMudar(await cliente.alterarStatusDaCasa(casaId, acao.destino));
    } catch (erro) {
      definirFalha(erro);
    } finally {
      definirOcupado(false);
    }
  }

  const faltando = itensFaltando(falha);

  return (
    <div class="acao-de-status">
      <button type="button" class="botao botao--pequeno" disabled={ocupado} onClick={() => void executar()}>
        {ocupado ? "Aguarde…" : acao.rotulo}
      </button>
      <div aria-live="polite">
        {faltando !== undefined && (
          <div class="mensagem mensagem--erro">
            <p>Ainda não dá para ativar esta casa. Falta:</p>
            <ul>
              {faltando.map((item) => (
                <li key={item}>{rotuloDoItemFaltando(item)}</li>
              ))}
            </ul>
          </div>
        )}
        {falha !== undefined && faltando === undefined && <Erro erro={falha} aoTentarNovamente={() => void executar()} />}
      </div>
    </div>
  );
}
