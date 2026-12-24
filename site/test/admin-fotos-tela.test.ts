// @vitest-environment happy-dom
/**
 * A aba "Fotos" (UC-A03) contra uma API falsa e um navegador simulado: edição por campo, principal,
 * ordem, exclusão e o envio de ponta a ponta (preparo → S3 → descrição → registro).
 */
import type { Casa, Foto } from "@recanto/shared";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";

import { assentar, botao, digitar, erroDeApi, esperar, guardarSessaoDeAdmin, json, simularRede, type ChamadaDeRede, type Rota } from "./apoio-admin";

const ID = "01HQAAAAAAAAAAAAAAAAAAAAAA";
const foto = (n: number, extra: Partial<Foto> = {}): Foto => ({
  fotoId: `01HRFOTO${String(n).padStart(18, "0")}`,
  chave: `midia/casas/${ID}/f${String(n)}.webp`,
  largura: 1600,
  altura: 1200,
  bytes: 100_000,
  legenda: "",
  textoAlternativo: `Descrição ${String(n)}`,
  ordem: n * 10,
  principal: n === 1,
  enviadaEm: "2026-10-11T18:04:00-03:00",
  ...extra,
});

const CASA_BASE: Casa = {
  casaId: ID,
  slug: "casa-do-lago",
  nome: "Casa do Lago",
  status: "RASCUNHO",
  ordem: 10,
  destaque: false,
  resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
  descricao: "## Sobre a casa\n\nUma casa de madeira, com varanda para o lago e espaço para toda a família.",
  capacidadeMaxima: 8,
  hospedesInclusos: 6,
  quartos: 3,
  banheiros: 2,
  camas: [],
  comodidades: [],
  localizacao: { enderecoPublico: "Zona rural, Município X - UF" },
  fotos: [],
  tokenIcal: "token",
  publicacaoPendente: false,
  versao: 3,
  criadoEm: "2026-10-01T10:00:00-03:00",
  atualizadoEm: "2026-10-11T18:04:00-03:00",
  atualizadoPor: "sub-1",
};

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";
const corpo = (c: ChamadaDeRede) => c.corpo as Record<string, unknown>;

/** A "casa" do servidor: cada alteração muda a versão, como o backend de verdade. */
function servidor(fotosIniciais: Foto[]) {
  const estado = { fotos: [...fotosIniciais], versao: 3 };
  const casa = (): Casa => ({ ...CASA_BASE, fotos: estado.fotos, versao: estado.versao, publicacaoPendente: estado.versao > 3 });
  const rotas: Rota[] = [
    (c) => (c.metodo === "GET" && c.caminho === `/api/admin/casas/${ID}` ? json(casa()) : undefined),
    (c) => {
      if (c.metodo === "PUT" && c.caminho.endsWith("/fotos/ordem")) {
        const ordem = corpo(c)["ordem"] as string[];
        estado.fotos = ordem.map((id, i) => ({ ...(estado.fotos.find((f) => f.fotoId === id) as Foto), ordem: (i + 1) * 10 }));
        estado.versao += 1;
        return json({ fotos: estado.fotos });
      }
      return undefined;
    },
    (c) => {
      const m = /\/fotos\/([^/]+)$/.exec(c.caminho);
      if (m === null || c.metodo === "POST") return undefined;
      const id = decodeURIComponent(m[1] ?? "");
      if (c.metodo === "DELETE") estado.fotos = estado.fotos.filter((f) => f.fotoId !== id);
      if (c.metodo === "PUT") {
        const alteracao = corpo(c) as Partial<Foto>;
        estado.fotos = estado.fotos.map((f) => ({
          ...f,
          ...(f.fotoId === id ? alteracao : {}),
          ...(alteracao.principal === true && f.fotoId !== id ? { principal: false } : {}),
        }));
      }
      estado.versao += 1;
      return json({ fotos: estado.fotos });
    },
  ];
  return { estado, rotas };
}

async function abrirFotos(rotas: Rota[]): Promise<ChamadaDeRede[]> {
  const chamadas = simularRede(rotas);
  window.history.replaceState(null, "", `/admin/casas/${ID}`);
  render(h(AppAdmin, {}), raiz);
  await esperar(() => texto().includes("Salvar alterações"), () => texto());
  botao(raiz, "Fotos").click();
  await esperar(() => texto().includes("Fotos de Casa do Lago"), () => texto());
  return chamadas;
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  guardarSessaoDeAdmin();
  raiz = document.createElement("div");
  document.body.append(raiz);
  vi.spyOn(window.location, "assign").mockImplementation(vi.fn() as never);
});

afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("aba Fotos", () => {
  it("casa nova não tem a aba (as fotos precisam do identificador da casa)", async () => {
    simularRede([]);
    window.history.replaceState(null, "", "/admin/casas/nova");
    render(h(AppAdmin, {}), raiz);
    await esperar(() => texto().includes("Criar casa"), () => texto());
    expect([...raiz.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim())).not.toContain("Fotos");
  });

  it("mostra as fotos em ordem, a principal marcada e o contador", async () => {
    const { rotas } = servidor([foto(2), foto(1), foto(3)]);
    await abrirFotos(rotas);

    expect(texto()).toContain("3 de 40");
    expect(texto()).toContain("★ Principal");
    const descricoes = [...raiz.querySelectorAll<HTMLInputElement>('#painel-fotos input[id$="-texto"]')].map((i) => i.value);
    expect(descricoes).toEqual(["Descrição 1", "Descrição 2", "Descrição 3"]);
  });

  it("sem fotos: explica em vez de ficar vazio", async () => {
    const { rotas } = servidor([]);
    await abrirFotos(rotas);
    expect(texto()).toContain("ainda não tem fotos");
  });

  it("foto sem texto alternativo é sinalizada (bloqueia a ativação)", async () => {
    const { rotas } = servidor([foto(1, { textoAlternativo: "" })]);
    await abrirFotos(rotas);
    expect(texto()).toContain("Falta descrever esta foto");
  });

  it("a aba fica fora do formulário: Enter numa legenda não salva a casa", async () => {
    const { rotas } = servidor([foto(1)]);
    await abrirFotos(rotas);
    expect(raiz.querySelector("form.formulario-casa")?.contains(document.getElementById("painel-fotos"))).toBe(false);
  });
});

describe("editar", () => {
  it("A5: o texto alternativo é salvo ao sair do campo, e só se mudou", async () => {
    const { rotas } = servidor([foto(1)]);
    const chamadas = await abrirFotos(rotas);
    const campo = document.querySelector<HTMLInputElement>('#painel-fotos input[id$="-texto"]') as HTMLInputElement;

    campo.dispatchEvent(new Event("blur")); // saiu sem mudar nada
    await assentar();
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(false);

    digitar(campo.id, "  Casa de madeira com varanda  ");
    await assentar();
    campo.dispatchEvent(new Event("blur"));
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());
    expect(corpo(chamadas.find((c) => c.metodo === "PUT") as ChamadaDeRede)).toEqual({ textoAlternativo: "Casa de madeira com varanda" });
  });

  it("E7: texto alternativo vazio não é enviado e o campo avisa", async () => {
    const { rotas } = servidor([foto(1)]);
    const chamadas = await abrirFotos(rotas);
    const campo = document.querySelector<HTMLInputElement>('#painel-fotos input[id$="-texto"]') as HTMLInputElement;
    digitar(campo.id, "   ");
    await assentar();
    campo.dispatchEvent(new Event("blur"));
    await esperar(() => texto().includes("este texto é obrigatório"), () => texto());
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(false);
  });

  it("legenda vazia é aceita (limpar a legenda)", async () => {
    const { rotas } = servidor([foto(1, { legenda: "Fachada" })]);
    const chamadas = await abrirFotos(rotas);
    const campo = document.querySelector<HTMLInputElement>('#painel-fotos input[id$="-legenda"]') as HTMLInputElement;
    digitar(campo.id, "");
    await assentar();
    campo.dispatchEvent(new Event("blur"));
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());
    expect(corpo(chamadas.find((c) => c.metodo === "PUT") as ChamadaDeRede)).toEqual({ legenda: "" });
  });

  it("tornar principal: a anterior perde a marca", async () => {
    const { rotas } = servidor([foto(1), foto(2)]);
    const chamadas = await abrirFotos(rotas);
    botao(raiz, "Tornar principal").click();
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());
    expect(corpo(chamadas.find((c) => c.metodo === "PUT") as ChamadaDeRede)).toEqual({ principal: true });
    await esperar(() => raiz.querySelectorAll(".foto-cartao__principal").length === 1 && !!raiz.querySelector('li:nth-child(2) .foto-cartao__principal'), () => texto());
  });

  it("falha ao gravar: mostra o erro no cartão", async () => {
    const { rotas } = servidor([foto(1), foto(2)]);
    const chamadas = await abrirFotos([(c) => (c.metodo === "PUT" ? erroDeApi(500, "ERRO", "x") : undefined), ...rotas]);
    botao(raiz, "Tornar principal").click();
    await esperar(() => texto().includes("Não conseguimos falar com o servidor"), () => texto());
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(true);
  });
});

describe("ordem", () => {
  it("o primeiro não sobe e o último não desce (botões desligados)", async () => {
    const { rotas } = servidor([foto(1), foto(2)]);
    await abrirFotos(rotas);
    const antes = [...raiz.querySelectorAll("button")].filter((b) => b.textContent?.startsWith("Mover para antes"));
    const depois = [...raiz.querySelectorAll("button")].filter((b) => b.textContent?.startsWith("Mover para depois"));
    expect(antes.map((b) => b.disabled)).toEqual([true, false]);
    expect(depois.map((b) => b.disabled)).toEqual([false, true]);
  });

  it("mover para depois envia a lista COMPLETA na nova ordem, e a tela segue o servidor", async () => {
    const { rotas } = servidor([foto(1), foto(2), foto(3)]);
    const chamadas = await abrirFotos(rotas);
    (([...raiz.querySelectorAll("button")].filter((b) => b.textContent?.startsWith("Mover para depois")))[0] as HTMLButtonElement).click();
    await esperar(() => chamadas.some((c) => c.caminho.endsWith("/fotos/ordem")), () => texto());

    expect(corpo(chamadas.find((c) => c.caminho.endsWith("/fotos/ordem")) as ChamadaDeRede)["ordem"]).toEqual([foto(2).fotoId, foto(1).fotoId, foto(3).fotoId]);
    await esperar(
      () => [...raiz.querySelectorAll<HTMLInputElement>('#painel-fotos input[id$="-texto"]')].map((i) => i.value).join() === "Descrição 2,Descrição 1,Descrição 3",
      () => texto(),
    );
  });
});

describe("excluir (A6)", () => {
  it("pede confirmação; confirmado, apaga e a foto sai da grade", async () => {
    const { rotas } = servidor([foto(1), foto(2)]);
    const chamadas = await abrirFotos(rotas);

    botao(raiz, "Excluir").click();
    await esperar(() => texto().includes("não dá para desfazer"), () => texto());
    expect(chamadas.some((c) => c.metodo === "DELETE")).toBe(false);

    botao(raiz, "Excluir foto").click();
    await esperar(() => texto().includes("1 de 40"), () => texto());
    expect(chamadas.find((c) => c.metodo === "DELETE")?.caminho).toBe(`/api/admin/casas/${ID}/fotos/${foto(1).fotoId}`);
  });

  it("cancelar não apaga", async () => {
    const { rotas } = servidor([foto(1)]);
    const chamadas = await abrirFotos(rotas);
    botao(raiz, "Excluir").click();
    await esperar(() => texto().includes("não dá para desfazer"), () => texto());
    botao(raiz, "Cancelar").click();
    await esperar(() => !texto().includes("não dá para desfazer"), () => texto());
    expect(chamadas.some((c) => c.metodo === "DELETE")).toBe(false);
  });
});

describe("não dá falso conflito no formulário", () => {
  it("depois de mexer em fotos, salvar a casa usa a versão nova", async () => {
    const { rotas } = servidor([foto(1), foto(2)]);
    const chamadas = await abrirFotos([
      (c) => (c.metodo === "PUT" && c.caminho === `/api/admin/casas/${ID}` ? json({ ...CASA_BASE, versao: 99 }) : undefined),
      ...rotas,
    ]);
    botao(raiz, "Tornar principal").click(); // servidor: versão 3 → 4
    await esperar(() => chamadas.filter((c) => c.metodo === "GET" && c.caminho.endsWith(ID)).length >= 2, () => texto());
    await assentar();

    botao(raiz, "Identificação").click();
    digitar("campo-nome", "Casa do Lago Azul");
    await assentar();
    botao(raiz, "Salvar alterações").click();
    await esperar(() => chamadas.some((c) => c.metodo === "PUT" && c.caminho === `/api/admin/casas/${ID}`), () => texto());
    expect(corpo(chamadas.find((c) => c.metodo === "PUT" && c.caminho === `/api/admin/casas/${ID}`) as ChamadaDeRede)["versao"]).toBe(4);
  });
});

describe("enviar fotos", () => {
  /** O navegador simulado: decodifica, desenha e codifica; o XHR do S3 responde 204. */
  function simularNavegador() {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 4000, height: 3000, close: vi.fn() })));
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return { drawImage: vi.fn() };
        }
        async convertToBlob(opcoes: { type: string }) {
          return new Blob(["imagem"], { type: opcoes.type });
        }
      },
    );
    const envios: FormData[] = [];
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload: Record<string, unknown> = {};
        status = 204;
        timeout = 0;
        onload?: () => void;
        onerror?: () => void;
        open() {}
        send(corpoEnviado: FormData) {
          envios.push(corpoEnviado);
          setTimeout(() => this.onload?.(), 0);
        }
      },
    );
    URL.createObjectURL = vi.fn(() => "blob:miniatura");
    URL.revokeObjectURL = vi.fn();
    return envios;
  }

  function escolher(entrada: HTMLInputElement, arquivos: File[]): void {
    Object.defineProperty(entrada, "files", { value: arquivos, configurable: true });
    entrada.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const entradaDeArquivos = () => raiz.querySelector('#painel-fotos input[type="file"][multiple]') as HTMLInputElement;

  it("de ponta a ponta: prepara, envia ao S3, pede a descrição, registra e a foto entra na grade", async () => {
    const envios = simularNavegador();
    const { estado, rotas } = servidor([]);
    const chamadas = await abrirFotos([
      (c) =>
        c.metodo === "POST" && c.caminho.endsWith("/fotos/upload")
          ? json({ chave: `midia/casas/${ID}/nova-abc.webp`, url: "https://bucket.s3.exemplo/", campos: { key: `midia/casas/${ID}/nova-abc.webp`, "Content-Type": "image/webp" }, expiraEm: "" })
          : undefined,
      (c) => {
        if (c.metodo === "POST" && c.caminho.endsWith("/fotos")) {
          estado.fotos = [foto(1, { chave: `midia/casas/${ID}/nova-abc.webp`, textoAlternativo: String(corpo(c)["textoAlternativo"]) })];
          estado.versao += 1;
          return json(estado.fotos[0], 201);
        }
        return undefined;
      },
      ...rotas,
    ]);

    escolher(entradaDeArquivos(), [new File(["x"], "fachada.jpg", { type: "image/jpeg" })]);
    await esperar(() => texto().includes("Foto enviada. Descreva-a para concluir."), () => texto());

    // O pedido ao servidor é do arquivo JÁ preparado: WebP, não o JPEG original.
    expect(corpo(chamadas.find((c) => c.caminho.endsWith("/fotos/upload")) as ChamadaDeRede)).toMatchObject({ contentType: "image/webp", nomeOriginal: "fachada.jpg" });
    // O S3 recebe os campos da policy e o arquivo por último.
    expect([...(envios[0] as FormData).keys()]).toEqual(["key", "Content-Type", "file"]);

    // Sem descrição, não conclui.
    botao(raiz, "Concluir").click();
    await esperar(() => texto().includes("Descreva a foto para concluir."), () => texto());
    expect(chamadas.some((c) => c.metodo === "POST" && c.caminho.endsWith(`${ID}/fotos`))).toBe(false);

    digitar(`${raiz.querySelector<HTMLInputElement>('#painel-fotos form input[id$="-texto"]')?.id ?? ""}`, "Casa de madeira com varanda");
    await assentar();
    botao(raiz, "Concluir").click();
    await esperar(() => texto().includes("1 de 40"), () => texto());

    const registro = chamadas.find((c) => c.metodo === "POST" && c.caminho === `/api/admin/casas/${ID}/fotos`) as ChamadaDeRede;
    expect(corpo(registro)).toEqual({ chave: `midia/casas/${ID}/nova-abc.webp`, textoAlternativo: "Casa de madeira com varanda" });
    expect(texto()).not.toContain("Foto enviada. Descreva-a");
  });

  it("E1: um SVG é recusado na hora, sem rede", async () => {
    simularNavegador();
    const { rotas } = servidor([]);
    const chamadas = await abrirFotos(rotas);
    const antes = chamadas.length;
    escolher(entradaDeArquivos(), [new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })]);
    await esperar(() => texto().includes("não é uma foto aceita"), () => texto());
    expect(chamadas.length).toBe(antes);
    expect(texto()).not.toContain("Tentar novamente"); // não adianta repetir
  });

  it("E8: o envio de uma foto falha (S3 fora do ar): ela mostra 'Tentar novamente' e a outra segue", async () => {
    simularNavegador();
    let n = 0;
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload: Record<string, unknown> = {};
        status = 204;
        timeout = 0;
        onload?: () => void;
        onerror?: () => void;
        open() {}
        send() {
          n += 1;
          const falha = n === 1;
          setTimeout(() => (falha ? this.onerror?.() : this.onload?.()), 0);
        }
      },
    );
    const { rotas } = servidor([]);
    await abrirFotos([
      (c) => (c.metodo === "POST" && c.caminho.endsWith("/fotos/upload") ? json({ chave: `midia/casas/${ID}/x-${String(n)}.webp`, url: "https://b/", campos: {}, expiraEm: "" }) : undefined),
      ...rotas,
    ]);
    escolher(entradaDeArquivos(), [new File(["x"], "a.jpg", { type: "image/jpeg" }), new File(["y"], "b.jpg", { type: "image/jpeg" })]);

    await esperar(() => texto().includes("Tentar novamente") && texto().includes("Foto enviada. Descreva-a"), () => texto());
    expect(texto()).toContain("falta de conexão");
  });
});
