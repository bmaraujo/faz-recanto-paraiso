/**
 * Raiz do backoffice: carrega a configuração do login, cuida do ciclo de entrada (UC-A01) e só
 * então mostra a tela da rota. O que é "dado" mora nas telas; aqui só há acesso.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";

import { ClienteAdmin } from "../../lib/admin/apiAdmin";
import { obterConfigAdmin } from "../../lib/admin/config";
import type { ConfigAdmin, TipoErroLogin } from "../../lib/admin/sessao";
import { ErroLogin, Sessao, ambienteDoNavegador } from "../../lib/admin/sessao";
import { resolverRotaDoAdmin } from "../../lib/admin/rotaDoAdmin";
import { useRota } from "../../lib/admin/useRota";
import { useRecurso } from "../../lib/useRecurso";

import { ContextoAdmin, type ContextoDoAdmin } from "./contexto";
import { LayoutAdmin } from "./LayoutAdmin";
import { LinkAdmin } from "./LinkAdmin";
import { TelaDaFila } from "./TelaDaFila";
import { TelaDeBloqueios } from "./TelaDeBloqueios";
import { TelaDeConfig } from "./TelaDeConfig";
import { TelaDeReservaManual } from "./TelaDeReservaManual";
import { TelaDeReservas } from "./TelaDeReservas";
import { TelaDaCasa, TelaDeNovaCasa } from "./TelaDaCasa";
import { TelaDeCasas } from "./TelaDeCasas";

type Fase =
  | { tipo: "verificando" }
  | { tipo: "erro-login"; erro: TipoErroLogin }
  | { tipo: "sem-conexao" }
  | { tipo: "sem-permissao" }
  | { tipo: "pronto" };

const MENSAGEM_DO_ERRO_DE_LOGIN: Record<TipoErroLogin, string> = {
  ESTADO_INVALIDO: "Não foi possível concluir o login.",
  NEGADO: "Não foi possível concluir o login.",
  CODIGO_INVALIDO: "Não foi possível concluir o login.",
  SERVICO_INDISPONIVEL: "Não conseguimos acessar o serviço de login. Tente em alguns instantes.",
};

function Aviso({ children }: { children: preact.ComponentChildren }) {
  return (
    <main class="admin-conteudo admin-principal admin-aviso">
      <div class="mensagem" role="status">
        {children}
      </div>
    </main>
  );
}

function AvisoDeErro({ texto, botao, aoClicar }: { texto: string; botao: string; aoClicar: () => void }) {
  return (
    <main class="admin-conteudo admin-principal admin-aviso">
      <div class="mensagem mensagem--erro" role="alert">
        <p>{texto}</p>
        <button type="button" class="botao" onClick={aoClicar}>
          {botao}
        </button>
      </div>
    </main>
  );
}

function AppComConfig({ config }: { config: ConfigAdmin }) {
  const { caminho, navegar } = useRota();
  const sessao = useMemo(() => new Sessao(config, ambienteDoNavegador()), [config]);
  const cliente = useMemo(() => new ClienteAdmin(sessao), [sessao]);
  const [fase, definirFase] = useState<Fase>({ tipo: "verificando" });
  const [tentativa, definirTentativa] = useState(0);
  const tratandoCallback = useRef(false);

  /** Vai para a Hosted UI e, depois do login, volta para `destino` (A6). */
  const entrar = useCallback(
    async (destino: string): Promise<void> => {
      definirFase({ tipo: "verificando" });
      try {
        window.location.assign(await sessao.iniciarLogin(destino));
      } catch {
        definirFase({ tipo: "erro-login", erro: "SERVICO_INDISPONIVEL" });
      }
    },
    [sessao],
  );

  const rota = resolverRotaDoAdmin(caminho);

  useEffect(() => {
    let ativo = true;

    async function decidir(): Promise<void> {
      if (rota.nome === "callback") {
        if (tratandoCallback.current) return;
        tratandoCallback.current = true;
        try {
          const { destino } = await sessao.concluirLogin(window.location.search);
          // Troca a URL do callback (com o code) pela rota pedida; o efeito roda de novo e libera a tela.
          navegar(destino, { substituir: true });
        } catch (erro) {
          if (ativo) definirFase({ tipo: "erro-login", erro: erro instanceof ErroLogin ? erro.tipo : "SERVICO_INDISPONIVEL" });
        } finally {
          tratandoCallback.current = false;
        }
        return;
      }

      const token = await sessao.obterToken();
      if (!ativo) return;
      if (token.tipo === "sem-conexao") {
        definirFase({ tipo: "sem-conexao" });
      } else if (token.tipo === "sem-sessao") {
        await entrar(`${window.location.pathname}${window.location.search}`);
      } else {
        // Só para explicar (E2); quem autoriza de verdade é o servidor, em toda chamada.
        definirFase(sessao.identidade()?.ehAdmin === false ? { tipo: "sem-permissao" } : { tipo: "pronto" });
      }
    }

    void decidir();
    return () => {
      ativo = false;
    };
  }, [caminho, tentativa, sessao]);

  // `/admin` sozinho não é uma tela: leva à lista de casas.
  useEffect(() => {
    if (fase.tipo === "pronto" && rota.nome === "inicio") navegar("/admin/casas", { substituir: true });
  }, [fase.tipo, rota.nome]);

  const contexto: ContextoDoAdmin = useMemo(
    () => ({
      cliente,
      identidade: sessao.identidade(),
      navegar,
      aoSessaoExpirada: () => void entrar(`${window.location.pathname}${window.location.search}`),
      sair: () => window.location.assign(sessao.sair()),
    }),
    [cliente, sessao, navegar, entrar, fase.tipo],
  );

  switch (fase.tipo) {
    case "verificando":
      return <Aviso>Entrando…</Aviso>;
    case "erro-login":
      return (
        <AvisoDeErro
          texto={MENSAGEM_DO_ERRO_DE_LOGIN[fase.erro]}
          botao="Tentar novamente"
          aoClicar={() => void entrar("/admin")}
        />
      );
    case "sem-conexao":
      return (
        <AvisoDeErro
          texto="Não conseguimos nos conectar. Verifique sua internet e tente novamente."
          botao="Tentar novamente"
          aoClicar={() => definirTentativa((n) => n + 1)}
        />
      );
    case "sem-permissao":
      return (
        <AvisoDeErro
          texto="Sua conta não tem permissão para acessar o backoffice."
          botao="Sair"
          aoClicar={() => window.location.assign(sessao.sair())}
        />
      );
    case "pronto":
      break;
  }

  return (
    <ContextoAdmin.Provider value={contexto}>
      <LayoutAdmin caminho={caminho}>
        {rota.nome === "casas" && <TelaDeCasas />}
        {rota.nome === "bloqueios" && <TelaDeBloqueios />}
        {rota.nome === "reservas" && <TelaDeReservas />}
        {rota.nome === "fila" && <TelaDaFila />}
        {rota.nome === "config" && <TelaDeConfig />}
        {rota.nome === "reserva-nova" && <TelaDeReservaManual />}
        {rota.nome === "reserva" && <TelaDeReservaManual key={rota.reservaId} reservaId={rota.reservaId} />}
        {rota.nome === "casa-nova" && <TelaDeNovaCasa />}
        {/* A chave refaz a tela inteira ao trocar de casa: nenhum estado de uma vaza para a outra. */}
        {rota.nome === "casa" && <TelaDaCasa key={rota.casaId} casaId={rota.casaId} />}
        {rota.nome === "desconhecida" && (
          <section>
            <h1>Página não encontrada</h1>
            <p>Esse endereço não existe no backoffice.</p>
            <p>
              <LinkAdmin para="/admin/casas">Ir para as casas</LinkAdmin>
            </p>
          </section>
        )}
      </LayoutAdmin>
    </ContextoAdmin.Provider>
  );
}

export function AppAdmin() {
  const { estado, tentarNovamente } = useRecurso(() => obterConfigAdmin(), []);

  if (estado.situacao === "carregando") return <Aviso>Carregando…</Aviso>;
  if (estado.situacao === "erro") {
    return (
      <AvisoDeErro
        texto="Não foi possível carregar a configuração de acesso. Tente novamente em instantes."
        botao="Tentar novamente"
        aoClicar={tentarNovamente}
      />
    );
  }
  return <AppComConfig config={estado.dados} />;
}
