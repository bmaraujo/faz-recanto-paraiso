/** Estados que toda ilha de dados tem: carregando, erro e vazio. */
import { ErroApi } from "../../lib/api";

export function Carregando({ quantidade = 1 }: { quantidade?: number }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span class="visualmente-oculto">Carregando…</span>
      <div class="grade" aria-hidden="true">
        {Array.from({ length: quantidade }, (_, indice) => (
          <div class="esqueleto" key={indice} />
        ))}
      </div>
    </div>
  );
}

function textoDoErro(erro: unknown): string {
  if (erro instanceof ErroApi) {
    if (erro.tipo === "TIMEOUT") return "A conexão está lenta e a resposta demorou demais.";
    if (erro.tipo === "REDE") return "Não conseguimos nos conectar. Verifique sua internet.";
  }
  return "Não conseguimos carregar as informações agora.";
}

/** Erro acionável: diz o que houve e dá uma saída (tentar de novo), nunca só "erro". */
export function Erro({ erro, aoTentarNovamente }: { erro: unknown; aoTentarNovamente: () => void }) {
  return (
    <div class="mensagem mensagem--erro" role="alert">
      <p>{textoDoErro(erro)}</p>
      <button type="button" class="botao" onClick={aoTentarNovamente}>
        Tentar novamente
      </button>
    </div>
  );
}
