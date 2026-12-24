/**
 * Aba "Fotos" de uma casa (UC-A03). As fotos são gravadas na hora, uma a uma (não pelo botão
 * "Salvar" do formulário), então esta aba vive fora do `<form>`: Enter numa legenda não salva a casa.
 *
 * Toda gravação passa por uma fila de uma tarefa por vez: elas disputam a versão da casa no banco.
 * Depois de cada uma, a casa é lida de novo para a tela saber a versão nova (senão o próximo
 * "Salvar" do formulário daria um falso conflito).
 */
import type { Casa, Foto } from "@recanto/shared";
import { LIMITE_FOTOS_POR_CASA } from "@recanto/shared/casas";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { mensagemDoErro } from "../../lib/admin/apiAdmin";
import { FilaSerial } from "../../lib/admin/filaSerial";
import { GerenciadorDeUploads, type ItemDeUpload } from "../../lib/admin/gerenciadorDeUploads";
import { criarMotorDoNavegador } from "../../lib/admin/imagem";

import { CartaoDeFoto } from "./CartaoDeFoto";
import { CartaoDeUpload } from "./CartaoDeUpload";
import { useAdmin } from "./contexto";

export function AbaDeFotos({ casa, aoAtualizarCasa }: { casa: Casa; aoAtualizarCasa: (casa: Casa) => void }) {
  const { cliente } = useAdmin();
  const entradaDeArquivos = useRef<HTMLInputElement>(null);
  const entradaDaCamera = useRef<HTMLInputElement>(null);
  const [aviso, definirAviso] = useState<string | undefined>(undefined);
  const [itens, definirItens] = useState<ItemDeUpload[]>([]);

  const fotos = useMemo(() => [...casa.fotos].sort((a, b) => a.ordem - b.ordem), [casa.fotos]);

  // Os callbacks do gerenciador nascem uma vez; leem o que é atual por estas referências.
  const totalAtual = useRef(casa.fotos.length);
  totalAtual.current = casa.fotos.length;
  const atualizarCasa = useRef(aoAtualizarCasa);
  atualizarCasa.current = aoAtualizarCasa;

  const fila = useMemo(() => new FilaSerial(), [casa.casaId]);

  /** Relê a casa para saber a versão nova e as fotos como o servidor as deixou. */
  const recarregar = useMemo(
    () => async (): Promise<void> => {
      atualizarCasa.current(await cliente.obterCasa(casa.casaId));
    },
    [cliente, casa.casaId],
  );

  const gerenciador = useMemo(
    () =>
      new GerenciadorDeUploads({
        cliente,
        casaId: casa.casaId,
        fila,
        motor: criarMotorDoNavegador(),
        quantasJaTem: () => totalAtual.current,
        limite: LIMITE_FOTOS_POR_CASA,
        aoRegistrar: () => void recarregar().catch(() => definirAviso("A foto foi salva, mas não conseguimos atualizar a tela. Recarregue a página.")),
      }),
    [cliente, casa.casaId, fila, recarregar],
  );

  useEffect(() => {
    const cancelar = gerenciador.assinar(() => definirItens(gerenciador.itens()));
    return () => {
      cancelar();
      gerenciador.encerrar();
    };
  }, [gerenciador]);

  /** Grava uma alteração na galeria, na fila, e relê a casa. Quem chama mostra o erro no cartão. */
  const alterar = (operacao: () => Promise<unknown>): Promise<void> =>
    fila.executar(async () => {
      await operacao();
      await recarregar();
    });

  function escolher(arquivos: FileList | null, entrada: HTMLInputElement | null): void {
    if (arquivos !== null && arquivos.length > 0) definirAviso(gerenciador.adicionar([...arquivos]));
    // Sem limpar, escolher de novo o mesmo arquivo não dispara nada.
    if (entrada !== null) entrada.value = "";
  }

  function mover(indice: number, passo: -1 | 1): Promise<void> {
    const ordem = fotos.map((foto) => foto.fotoId);
    const destino = indice + passo;
    const [movida] = ordem.splice(indice, 1);
    if (movida === undefined || destino < 0 || destino > ordem.length) return Promise.resolve();
    ordem.splice(destino, 0, movida);
    return alterar(() => cliente.reordenarFotos(casa.casaId, ordem));
  }

  const total = fotos.length + itens.length;
  const cheia = total >= LIMITE_FOTOS_POR_CASA;

  return (
    <section aria-labelledby="titulo-fotos">
      <div class="admin-titulo">
        <h2 id="titulo-fotos">Fotos de {casa.nome}</h2>
        <p class="campo__ajuda" aria-live="polite">
          {fotos.length} de {LIMITE_FOTOS_POR_CASA}
        </p>
      </div>

      <div class="fotos__acoes">
        <button type="button" class="botao" disabled={cheia} onClick={() => entradaDeArquivos.current?.click()}>
          Adicionar fotos
        </button>
        {/* No celular, abre a câmera traseira direto (A2). No computador, abre o seletor de arquivos. */}
        <button type="button" class="botao botao--contorno" disabled={cheia} onClick={() => entradaDaCamera.current?.click()}>
          Tirar foto
        </button>
        <input ref={entradaDeArquivos} class="visualmente-oculto" type="file" multiple accept="image/jpeg,image/png,image/webp" tabIndex={-1} aria-hidden="true" onChange={(e) => escolher(e.currentTarget.files, e.currentTarget)} />
        <input ref={entradaDaCamera} class="visualmente-oculto" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" onChange={(e) => escolher(e.currentTarget.files, e.currentTarget)} />
      </div>
      {aviso !== undefined && (
        <p class="mensagem mensagem--erro" role="alert">
          {aviso}
        </p>
      )}
      {cheia && <p class="campo__ajuda">Limite de {LIMITE_FOTOS_POR_CASA} fotos atingido. Exclua alguma para adicionar outra.</p>}

      {fotos.length === 0 && itens.length === 0 && (
        <p class="mensagem">Esta casa ainda não tem fotos. A primeira que você marcar como principal aparece em destaque no site.</p>
      )}

      <ul class="fotos__grade">
        {fotos.map((foto: Foto, indice) => (
          <CartaoDeFoto
            key={foto.fotoId}
            foto={foto}
            primeira={indice === 0}
            ultima={indice === fotos.length - 1}
            aoEditar={(alteracao) => alterar(() => cliente.editarFoto(casa.casaId, foto.fotoId, alteracao))}
            aoMover={(passo) => mover(indice, passo)}
            aoExcluir={() => alterar(() => cliente.excluirFoto(casa.casaId, foto.fotoId))}
            mensagemDoErro={mensagemDoErro}
          />
        ))}
        {itens.map((item) => (
          <CartaoDeUpload
            key={item.id}
            item={item}
            aoConcluir={(texto, legenda) => void gerenciador.concluir(item.id, texto, legenda)}
            aoTentarNovamente={() => gerenciador.tentarNovamente(item.id)}
            aoRemover={() => gerenciador.remover(item.id)}
          />
        ))}
      </ul>
      {fotos.length > 1 && (
        <p class="campo__ajuda">Use “Mover” para reordenar. A primeira foto da lista abre a galeria no site.</p>
      )}
    </section>
  );
}
