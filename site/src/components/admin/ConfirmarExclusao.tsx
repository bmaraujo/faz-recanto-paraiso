/**
 * Exclusão definitiva de uma casa (UC-A02, A5). Para não ser feita por engano, o admin precisa
 * digitar o nome da casa. O servidor ainda valida (RN14): casa com reservas ou bloqueios futuros
 * é recusada com a orientação de desativar.
 */
import { useState } from "preact/hooks";

import { useAdmin } from "./contexto";
import { Erro } from "./Estados";

export function ConfirmarExclusao({
  casaId,
  nome,
  aoExcluir,
  aoCancelar,
}: {
  casaId: string;
  nome: string;
  aoExcluir: () => void;
  aoCancelar: () => void;
}) {
  const { cliente } = useAdmin();
  const [digitado, definirDigitado] = useState("");
  const [ocupado, definirOcupado] = useState(false);
  const [falha, definirFalha] = useState<unknown>(undefined);
  const confere = digitado.trim() === nome;
  const idDoCampo = `confirmar-exclusao-${casaId}`;

  async function excluir(): Promise<void> {
    // O botão já fica desligado sem o nome; isto garante o mesmo se alguém acionar o formulário por outro caminho.
    if (!confere || ocupado) return;
    definirOcupado(true);
    definirFalha(undefined);
    try {
      await cliente.excluirCasa(casaId);
      aoExcluir();
    } catch (erro) {
      definirFalha(erro);
      definirOcupado(false);
    }
  }

  return (
    <form
      class="confirmar-exclusao"
      onSubmit={(evento) => {
        evento.preventDefault();
        void excluir();
      }}
    >
      <p>
        Excluir <strong>{nome}</strong> apaga a casa, os preços e as fotos, e não dá para desfazer. Para continuar,
        digite o nome da casa.
      </p>
      <label for={idDoCampo} class="visualmente-oculto">
        Nome da casa para confirmar a exclusão
      </label>
      <input
        id={idDoCampo}
        class="campo__controle"
        type="text"
        value={digitado}
        autocomplete="off"
        onInput={(evento) => definirDigitado(evento.currentTarget.value)}
      />
      <div class="confirmar-exclusao__botoes">
        <button type="submit" class="botao botao--perigo botao--pequeno" disabled={!confere || ocupado}>
          {ocupado ? "Excluindo…" : "Excluir definitivamente"}
        </button>
        <button type="button" class="botao botao--contorno botao--pequeno" onClick={aoCancelar} disabled={ocupado}>
          Cancelar
        </button>
      </div>
      <div aria-live="polite">{falha !== undefined && <Erro erro={falha} aoTentarNovamente={() => void excluir()} />}</div>
    </form>
  );
}
