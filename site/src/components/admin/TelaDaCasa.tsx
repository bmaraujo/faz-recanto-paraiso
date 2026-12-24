/** Tela de uma casa: carrega a casa pedida (ou abre em branco, na rota de nova casa) e mostra o formulário. */
import { useRecurso } from "../../lib/useRecurso";

import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";
import { FormularioDaCasa } from "./FormularioDaCasa";

export function TelaDeNovaCasa() {
  return <FormularioDaCasa />;
}

export function TelaDaCasa({ casaId }: { casaId: string }) {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(() => cliente.obterCasa(casaId), [cliente, casaId]);
  // `?criada=1` é posto por quem acabou de criar a casa, só para dar boas-vindas à tela de edição.
  const recemCriada = new URLSearchParams(window.location.search).get("criada") === "1";

  if (estado.situacao === "carregando") return <Carregando quantidade={1} />;
  if (estado.situacao === "erro") return <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />;
  return <FormularioDaCasa casaInicial={estado.dados} recemCriada={recemCriada} />;
}
