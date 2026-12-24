/** Estados que toda tela de dados do admin tem: carregando e erro (sempre com uma saída). */
import { ErroAdmin, mensagemDoErro } from "../../lib/admin/apiAdmin";

import { useAdmin } from "./contexto";

export function Carregando({ quantidade = 3 }: { quantidade?: number }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span class="visualmente-oculto">Carregando…</span>
      <div class="admin-lista" aria-hidden="true">
        {Array.from({ length: quantidade }, (_, indice) => (
          <div class="esqueleto esqueleto--baixo" key={indice} />
        ))}
      </div>
    </div>
  );
}

/**
 * Erro acionável: diz o que houve e dá uma saída. Sessão expirada não é "erro de tela": leva
 * de volta ao login, e depois a esta mesma rota.
 */
export function Erro({ erro, aoTentarNovamente }: { erro: unknown; aoTentarNovamente: () => void }) {
  const { aoSessaoExpirada } = useAdmin();

  if (erro instanceof ErroAdmin && erro.tipo === "SESSAO_EXPIRADA") {
    return (
      <div class="mensagem mensagem--erro" role="alert">
        <p>{mensagemDoErro(erro)}</p>
        <button type="button" class="botao" onClick={aoSessaoExpirada}>
          Entrar novamente
        </button>
      </div>
    );
  }

  return (
    <div class="mensagem mensagem--erro" role="alert">
      <p>{mensagemDoErro(erro)}</p>
      <button type="button" class="botao" onClick={aoTentarNovamente}>
        Tentar novamente
      </button>
    </div>
  );
}
