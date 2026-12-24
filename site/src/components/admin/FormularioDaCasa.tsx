/**
 * Formulário de criar/editar casa (UC-A02), em abas. Salvar é sempre um clique do admin: nada é
 * salvo sozinho no servidor. O que o admin digita fica num rascunho local (A4), e um salvamento
 * que falha por sessão expirada ou conflito não perde nada.
 */
import type { Casa } from "@recanto/shared";
import { sugerirSlug } from "@recanto/shared/casas";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { codigoDoErro, ErroAdmin, mensagemDoErro } from "../../lib/admin/apiAdmin";
import {
  ABAS,
  abaDoCampo,
  abasComErro,
  errosDoServidor,
  formularioDaCasa,
  formularioVazio,
  sugerirSlugLivre,
  validarFormulario,
  type ErrosDoFormulario,
  type FormularioCasa,
  type IdDaAba,
} from "../../lib/admin/formularioCasa";
import {
  apagarRascunho,
  CHAVE_DA_CASA_NOVA,
  lerRascunho,
  salvarRascunho,
  type Rascunho,
} from "../../lib/admin/rascunhoLocal";
import { formatarAtualizacao, rotuloDoStatus } from "../../lib/admin/rotulos";

import { AbaDeFotos } from "./AbaDeFotos";
import { AbaDePrecos } from "./AbaDePrecos";
import { AcaoDeStatus } from "./AcaoDeStatus";
import { CampoDeAreaDeTexto, CampoDeTexto, CampoSimNao, idDoCampo } from "./CamposDoFormulario";
import { useAdmin } from "./contexto";
import { Erro } from "./Estados";
import { EditorDeCamas, EditorDeDistancias, SeletorDeComodidades } from "./ListasDoFormulario";
import { LinkAdmin } from "./LinkAdmin";

/** Quanto esperar depois da última tecla para gravar o rascunho: não escreve a cada letra. */
const ATRASO_DO_RASCUNHO_MS = 500;

/** Abas que gravam por conta própria, fora do `<form>` da casa. */
const ABAS_DE_CASA_SALVA: ReadonlySet<IdDaAba> = new Set<IdDaAba>(["fotos", "precos"]);

const MARCADOR_DE_CASA_CRIADA = "?criada=1";

const igual = (a: FormularioCasa, b: FormularioCasa): boolean => JSON.stringify(a) === JSON.stringify(b);

export function FormularioDaCasa({ casaInicial, recemCriada }: { casaInicial?: Casa; recemCriada?: boolean }) {
  const { cliente, navegar, aoSessaoExpirada } = useAdmin();
  const chaveDoRascunho = casaInicial?.casaId ?? CHAVE_DA_CASA_NOVA;

  // O que está salvo no servidor (e que versão é) - o formulário é comparado a isto para saber se há mudança.
  const [casa, definirCasa] = useState<Casa | undefined>(casaInicial);
  const [salvo, definirSalvo] = useState<FormularioCasa>(() =>
    casaInicial === undefined ? formularioVazio() : formularioDaCasa(casaInicial),
  );
  const [form, definirForm] = useState<FormularioCasa>(salvo);
  const [erros, definirErros] = useState<ErrosDoFormulario>({});
  const [aba, definirAba] = useState<IdDaAba>("identificacao");
  const [salvando, definirSalvando] = useState(false);
  const [falha, definirFalha] = useState<unknown>(undefined);
  const [salvouAgora, definirSalvouAgora] = useState(false);
  const [sugestaoDeSlug, definirSugestaoDeSlug] = useState<string | undefined>(undefined);
  const [focoPendente, definirFocoPendente] = useState<string | undefined>(undefined);
  // Uma casa nova tem o endereço sugerido pelo nome até o admin escrever o seu (RN6).
  const slugEscrito = useRef(casaInicial !== undefined);

  const [rascunhoPendente, definirRascunhoPendente] = useState<Rascunho | undefined>(() => {
    const guardado = lerRascunho(window.localStorage, chaveDoRascunho);
    if (guardado === undefined) return undefined;
    // O rascunho nunca guarda o endereço exato; sem igualar esse campo, todo rascunho pareceria diferente.
    const comEnderecoSalvo = { ...guardado.formulario, enderecoCompleto: salvo.enderecoCompleto };
    return igual(comEnderecoSalvo, salvo) ? undefined : guardado;
  });

  const alterado = !igual(form, salvo);
  const slugTravado = casa !== undefined && casa.status !== "RASCUNHO";

  function mudar<K extends keyof FormularioCasa>(chave: K, valor: FormularioCasa[K]): void {
    definirForm((atual) => ({ ...atual, [chave]: valor }));
    definirSalvouAgora(false);
  }

  function mudarNome(nome: string): void {
    definirForm((atual) => ({ ...atual, nome, ...(slugEscrito.current ? {} : { slug: sugerirSlug(nome) }) }));
    definirSalvouAgora(false);
  }

  function mudarSlug(slug: string): void {
    slugEscrito.current = slug !== "";
    mudar("slug", slug);
    definirSugestaoDeSlug(undefined);
  }

  // Rascunho (A4): grava depois que o admin para de digitar, e apaga quando não há mais o que guardar.
  // Enquanto há um rascunho antigo à espera de decisão, nada é gravado: apagaria o que o admin quer restaurar.
  useEffect(() => {
    if (rascunhoPendente !== undefined) return;
    const espera = window.setTimeout(() => {
      if (alterado) salvarRascunho(window.localStorage, chaveDoRascunho, form, casa?.versao);
      else apagarRascunho(window.localStorage, chaveDoRascunho);
    }, ATRASO_DO_RASCUNHO_MS);
    return () => window.clearTimeout(espera);
  }, [form, alterado, rascunhoPendente, chaveDoRascunho, casa?.versao]);

  // Fechar a aba com mudanças não salvas: o navegador pergunta antes.
  useEffect(() => {
    if (!alterado) return;
    const avisar = (evento: BeforeUnloadEvent): void => evento.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [alterado]);

  // Depois de uma validação que falhou, leva o foco ao primeiro campo com erro (já na aba certa).
  useEffect(() => {
    if (focoPendente === undefined) return;
    document.getElementById(idDoCampo(focoPendente))?.focus();
    definirFocoPendente(undefined);
  }, [focoPendente, aba]);

  function mostrarErros(novos: ErrosDoFormulario): void {
    definirErros(novos);
    const primeiro = Object.keys(novos)[0];
    if (primeiro === undefined) return;
    definirAba(abaDoCampo(primeiro));
    definirFocoPendente(primeiro);
  }

  async function salvar(): Promise<void> {
    if (salvando) return;
    definirFalha(undefined);
    definirSalvouAgora(false);

    const resultado = validarFormulario(form);
    if (!resultado.ok) {
      mostrarErros(resultado.erros);
      return;
    }
    definirErros({});

    definirSalvando(true);
    try {
      const salva =
        casa === undefined
          ? await cliente.criarCasa(resultado.entrada)
          : await cliente.atualizarCasa(casa.casaId, resultado.entrada, casa.versao);

      apagarRascunho(window.localStorage, chaveDoRascunho);
      if (casa === undefined) {
        // Casa nova: a partir daqui o endereço é o da casa salva, e a tela é a de edição.
        navegar(`/admin/casas/${salva.casaId}${MARCADOR_DE_CASA_CRIADA}`, { substituir: true });
        return;
      }
      const recarregado = formularioDaCasa(salva);
      definirCasa(salva);
      definirSalvo(recarregado);
      definirForm(recarregado);
      definirSalvouAgora(true);
    } catch (erro) {
      tratarFalhaAoSalvar(erro);
    } finally {
      definirSalvando(false);
    }
  }

  function tratarFalhaAoSalvar(erro: unknown): void {
    const codigo = codigoDoErro(erro);
    if (codigo === "SLUG_EM_USO") {
      // E1: o aviso fica no campo e já vem uma sugestão para aceitar com um clique.
      definirSugestaoDeSlug(sugerirSlugLivre(form.slug));
      mostrarErros({ slug: "Este endereço já está em uso por outra casa." });
      return;
    }
    if (erro instanceof ErroAdmin && erro.tipo === "VALIDACAO" && codigo === "ENTRADA_INVALIDA") {
      const doServidor = errosDoServidor(erro.corpo?.detalhes["campos"]);
      if (Object.keys(doServidor).length > 0) {
        mostrarErros(doServidor);
        return;
      }
    }
    definirFalha(erro);
  }

  /** Fotos gravam por conta própria e mudam a versão da casa; o formulário não é tocado (não perde o que foi digitado). */
  function atualizarDadosDaGaleria(lida: Casa): void {
    definirCasa((atual) =>
      atual === undefined
        ? atual
        : {
            ...atual,
            fotos: lida.fotos,
            versao: lida.versao,
            publicacaoPendente: lida.publicacaoPendente,
            atualizadoEm: lida.atualizadoEm,
          },
    );
  }

  /** Salvar preços marca a casa como "a publicar" (RN13) sem mudar a versão dela. */
  function marcarPublicacaoPendente(): void {
    definirCasa((atual) => (atual === undefined ? atual : { ...atual, publicacaoPendente: true }));
  }

  function restaurarRascunho(): void {
    if (rascunhoPendente === undefined) return;
    // O endereço exato nunca é guardado no rascunho: o que está salvo continua valendo.
    definirForm({ ...rascunhoPendente.formulario, enderecoCompleto: salvo.enderecoCompleto });
    definirRascunhoPendente(undefined);
  }

  function descartarRascunho(): void {
    apagarRascunho(window.localStorage, chaveDoRascunho);
    definirRascunhoPendente(undefined);
  }

  function recarregarDoServidor(): void {
    // O rascunho local fica guardado: depois de recarregar, a tela oferece restaurá-lo.
    if (casa !== undefined) salvarRascunho(window.localStorage, chaveDoRascunho, form, casa.versao);
    window.location.reload();
  }

  // Fotos e preços precisam do `casaId`: a casa nova só ganha essas abas depois de criada.
  const abasVisiveis = ABAS.filter((item) => !ABAS_DE_CASA_SALVA.has(item.id) || casa !== undefined);
  // A aba de preços só consulta o servidor na primeira vez que o admin a abre.
  const abriuPrecos = useRef(false);
  if (aba === "precos") abriuPrecos.current = true;
  const abasComProblema = useMemo(() => new Set(abasComErro(erros)), [erros]);
  const quantidadeDeErros = Object.keys(erros).length;
  const conflito = codigoDoErro(falha) === "CONFLITO_VERSAO";
  const sessaoExpirada = falha instanceof ErroAdmin && falha.tipo === "SESSAO_EXPIRADA";

  return (
    <section aria-labelledby="titulo-casa">
      <p>
        <LinkAdmin para="/admin/casas">← Voltar para as casas</LinkAdmin>
      </p>
      <div class="admin-titulo">
        <h1 id="titulo-casa">{casa === undefined ? "Nova casa" : casa.nome}</h1>
        {casa !== undefined && (
          <span class={`selo selo--${casa.status.toLowerCase()}`}>{rotuloDoStatus(casa.status)}</span>
        )}
      </div>

      {recemCriada === true && (
        <div class="mensagem" role="status">
          Casa criada como rascunho. Continue preenchendo e, quando estiver pronta, ative-a.
        </div>
      )}

      {casa !== undefined && (
        <div class="painel-de-status">
          <p>
            {casa.publicacaoPendente ? "● Há alterações que ainda não foram publicadas no site. " : ""}
            Atualizada em {formatarAtualizacao(casa.atualizadoEm)}.
          </p>
          <AcaoDeStatus
            casaId={casa.casaId}
            status={casa.status}
            // O status muda a versão no servidor: sem acompanhar, o próximo salvamento seria um falso conflito.
            aoMudar={(atualizada) =>
              definirCasa((atual) =>
                atual === undefined
                  ? atual
                  : {
                      ...atual,
                      status: atualizada.status,
                      versao: atualizada.versao,
                      publicacaoPendente: atualizada.publicacaoPendente,
                      atualizadoEm: atualizada.atualizadoEm,
                    },
              )
            }
          />
          <p class="campo__ajuda">
            Para ativar, a casa também precisa de fotos e preços válidos (abas Fotos e Preços).
          </p>
        </div>
      )}

      {rascunhoPendente !== undefined && (
        <div class="mensagem" role="status">
          <p>
            Você tem alterações não salvas desta casa (guardadas em{" "}
            {rascunhoPendente.salvoEm === "" ? "outro momento" : formatarAtualizacao(rascunhoPendente.salvoEm)}).
            {casa !== undefined && rascunhoPendente.versaoBase !== casa.versao
              ? " A casa foi alterada desde então: confira antes de salvar."
              : ""}
          </p>
          <div class="confirmar-exclusao__botoes">
            <button type="button" class="botao botao--pequeno" onClick={restaurarRascunho}>
              Restaurar
            </button>
            <button type="button" class="botao botao--contorno botao--pequeno" onClick={descartarRascunho}>
              Descartar
            </button>
          </div>
        </div>
      )}

      <div class="abas" role="tablist" aria-label="Seções do cadastro da casa">
        {abasVisiveis.map((item, indice) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`aba-${item.id}`}
            class="aba"
            aria-selected={aba === item.id}
            aria-controls={`painel-${item.id}`}
            tabIndex={aba === item.id ? 0 : -1}
            onClick={() => definirAba(item.id)}
            onKeyDown={(evento) => {
              // Setas movem entre abas (padrão de abas acessíveis).
              const passo = evento.key === "ArrowRight" ? 1 : evento.key === "ArrowLeft" ? -1 : 0;
              if (passo === 0) return;
              evento.preventDefault();
              const proxima = abasVisiveis[(indice + passo + abasVisiveis.length) % abasVisiveis.length];
              if (proxima === undefined) return;
              definirAba(proxima.id);
              document.getElementById(`aba-${proxima.id}`)?.focus();
            }}
          >
            {item.rotulo}
            {abasComProblema.has(item.id) && (
              <>
                <span class="aba__alerta" aria-hidden="true">
                  {" "}
                  ●
                </span>
                <span class="visualmente-oculto"> (tem campos com erro)</span>
              </>
            )}
          </button>
        ))}
      </div>

      <form
        class="formulario-casa"
        hidden={ABAS_DE_CASA_SALVA.has(aba)}
        noValidate
        onSubmit={(evento) => {
          evento.preventDefault();
          void salvar();
        }}
      >
        {/* Todos os painéis ficam montados: trocar de aba não perde nada digitado nem o foco do erro. */}
        <div role="tabpanel" id="painel-identificacao" aria-labelledby="aba-identificacao" hidden={aba !== "identificacao"}>
          <CampoDeTexto chave="nome" rotulo="Nome da casa" obrigatorio valor={form.nome} aoMudar={mudarNome} erro={erros["nome"]} ajuda="De 3 a 80 caracteres." />
          <CampoDeTexto
            chave="slug"
            rotulo="Endereço no site (slug)"
            obrigatorio
            valor={form.slug}
            aoMudar={mudarSlug}
            erro={erros["slug"]}
            desabilitado={slugTravado}
            ajuda={
              slugTravado
                ? "Depois de publicada, o endereço não muda: isso quebraria links compartilhados e o Google."
                : "Sugerido pelo nome. Letras minúsculas, números e hífen (ex.: casa-do-lago)."
            }
          />
          {sugestaoDeSlug !== undefined && (
            <p class="campo__ajuda">
              Que tal <strong>{sugestaoDeSlug}</strong>?{" "}
              <button type="button" class="botao botao--contorno botao--pequeno" onClick={() => mudarSlug(sugestaoDeSlug)}>
                Usar esta sugestão
              </button>
            </p>
          )}
          <CampoDeAreaDeTexto chave="resumo" rotulo="Resumo" obrigatorio linhas={3} valor={form.resumo} aoMudar={(v) => mudar("resumo", v)} erro={erros["resumo"]} ajuda="Uma ou duas frases para o cartão da casa. De 20 a 200 caracteres." />
          <CampoDeTexto chave="ordem" rotulo="Ordem na lista" modo="numeric" valor={form.ordem} aoMudar={(v) => mudar("ordem", v)} erro={erros["ordem"]} ajuda="Casas com número menor aparecem primeiro." />
          <CampoSimNao chave="destaque" rotulo="Casa em destaque" valor={form.destaque} aoMudar={(v) => mudar("destaque", v)} />
        </div>

        <div role="tabpanel" id="painel-casa" aria-labelledby="aba-casa" hidden={aba !== "casa"}>
          <CampoDeAreaDeTexto chave="descricao" rotulo="Descrição" obrigatorio linhas={10} valor={form.descricao} aoMudar={(v) => mudar("descricao", v)} erro={erros["descricao"]} ajuda="Aceita Markdown (## títulos, **negrito**, listas). De 50 a 10.000 caracteres." />
          <div class="campos-em-linha">
            <CampoDeTexto chave="capacidadeMaxima" rotulo="Capacidade máxima" obrigatorio modo="numeric" valor={form.capacidadeMaxima} aoMudar={(v) => mudar("capacidadeMaxima", v)} erro={erros["capacidadeMaxima"]} ajuda="Hóspedes, de 1 a 50." />
            <CampoDeTexto chave="hospedesInclusos" rotulo="Hóspedes inclusos na diária" obrigatorio modo="numeric" valor={form.hospedesInclusos} aoMudar={(v) => mudar("hospedesInclusos", v)} erro={erros["hospedesInclusos"]} ajuda="Não pode passar da capacidade." />
            <CampoDeTexto chave="quartos" rotulo="Quartos" obrigatorio modo="numeric" valor={form.quartos} aoMudar={(v) => mudar("quartos", v)} erro={erros["quartos"]} />
            <CampoDeTexto chave="banheiros" rotulo="Banheiros" obrigatorio modo="numeric" valor={form.banheiros} aoMudar={(v) => mudar("banheiros", v)} erro={erros["banheiros"]} />
          </div>
          <EditorDeCamas camas={form.camas} erros={erros} aoMudar={(camas) => mudar("camas", camas)} />
        </div>

        <div role="tabpanel" id="painel-comodidades" aria-labelledby="aba-comodidades" hidden={aba !== "comodidades"}>
          <SeletorDeComodidades selecionadas={form.comodidades} aoMudar={(c) => mudar("comodidades", c)} erro={erros["comodidades"]} />
        </div>

        <div role="tabpanel" id="painel-regras" aria-labelledby="aba-regras" hidden={aba !== "regras"}>
          <CampoDeAreaDeTexto chave="regras" rotulo="Regras da casa" linhas={8} valor={form.regras} aoMudar={(v) => mudar("regras", v)} erro={erros["regras"]} ajuda="Aceita Markdown. Ex.: uma lista com “- Som até 22h”." />
        </div>

        <div role="tabpanel" id="painel-localizacao" aria-labelledby="aba-localizacao" hidden={aba !== "localizacao"}>
          <CampoDeTexto chave="localizacao.enderecoPublico" rotulo="Endereço público" obrigatorio valor={form.enderecoPublico} aoMudar={(v) => mudar("enderecoPublico", v)} erro={erros["localizacao.enderecoPublico"]} ajuda="É o que aparece no site: município e região, sem o endereço exato." />
          <CampoDeTexto chave="localizacao.enderecoCompleto" rotulo="Endereço completo" valor={form.enderecoCompleto} aoMudar={(v) => mudar("enderecoCompleto", v)} erro={erros["localizacao.enderecoCompleto"]} ajuda="Nunca aparece no site: só vai ao hóspede com reserva confirmada." />
          <div class="campos-em-linha">
            <CampoDeTexto chave="localizacao.lat" rotulo="Latitude" modo="decimal" valor={form.lat} aoMudar={(v) => mudar("lat", v)} erro={erros["localizacao.lat"]} ajuda="Ex.: -21,123456" />
            <CampoDeTexto chave="localizacao.lng" rotulo="Longitude" modo="decimal" valor={form.lng} aoMudar={(v) => mudar("lng", v)} erro={erros["localizacao.lng"]} ajuda="Ex.: -45,123456" />
          </div>
          <CampoDeTexto chave="localizacao.mapaEmbedUrl" rotulo="Endereço do mapa (incorporar)" modo="url" valor={form.mapaEmbedUrl} aoMudar={(v) => mudar("mapaEmbedUrl", v)} erro={erros["localizacao.mapaEmbedUrl"]} ajuda="Só links https do OpenStreetMap ou do Google Maps." />
          <CampoDeAreaDeTexto chave="localizacao.comoChegar" rotulo="Como chegar" linhas={6} valor={form.comoChegar} aoMudar={(v) => mudar("comoChegar", v)} erro={erros["localizacao.comoChegar"]} ajuda="Aceita Markdown." />
          <EditorDeDistancias distancias={form.distancias} erros={erros} aoMudar={(d) => mudar("distancias", d)} />
        </div>

        <div aria-live="polite" class="formulario-casa__avisos">
          {quantidadeDeErros > 0 && (
            <div class="mensagem mensagem--erro" role="alert">
              {quantidadeDeErros === 1 ? "Há 1 campo para corrigir." : `Há ${String(quantidadeDeErros)} campos para corrigir.`} As abas
              marcadas com ● mostram onde.
            </div>
          )}
          {conflito && (
            <div class="mensagem mensagem--erro" role="alert">
              <p>Esta casa foi alterada em outra aba ou dispositivo. Recarregue para ver a versão atual; o que você digitou fica guardado como rascunho.</p>
              <button type="button" class="botao" onClick={recarregarDoServidor}>
                Recarregar
              </button>
            </div>
          )}
          {sessaoExpirada && (
            <div class="mensagem mensagem--erro" role="alert">
              <p>{mensagemDoErro(falha)} O que você digitou fica guardado como rascunho.</p>
              <button type="button" class="botao" onClick={aoSessaoExpirada}>
                Entrar novamente
              </button>
            </div>
          )}
          {falha !== undefined && !conflito && !sessaoExpirada && (
            <Erro erro={falha} aoTentarNovamente={() => void salvar()} />
          )}
          {salvouAgora && (
            <div class="mensagem" role="status">
              Alterações salvas. Elas só aparecem no site depois que o conteúdo for publicado.
            </div>
          )}
        </div>

        <div class="formulario-casa__rodape">
          <button type="submit" class="botao" disabled={salvando}>
            {salvando ? "Salvando…" : casa === undefined ? "Criar casa" : "Salvar alterações"}
          </button>
          {alterado && <span class="campo__ajuda">Há alterações não salvas.</span>}
        </div>
      </form>

      {casa !== undefined && (
        <div role="tabpanel" id="painel-fotos" aria-labelledby="aba-fotos" hidden={aba !== "fotos"}>
          <AbaDeFotos casa={casa} aoAtualizarCasa={atualizarDadosDaGaleria} />
        </div>
      )}

      {casa !== undefined && abriuPrecos.current && (
        <div role="tabpanel" id="painel-precos" aria-labelledby="aba-precos" hidden={aba !== "precos"}>
          <AbaDePrecos casa={casa} aoSalvar={marcarPublicacaoPendente} />
        </div>
      )}
    </section>
  );
}
