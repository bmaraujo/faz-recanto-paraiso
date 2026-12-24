/**
 * O envio de várias fotos (UC-A03): estado por foto, concorrência 2, falha isolada (E8), presigned
 * vencido (E9), limite de 40, e o registro serializado.
 */
import { describe, expect, it, vi } from "vitest";

import { ErroAdmin } from "../src/lib/admin/apiAdmin";
import { ErroDeEnvio, type PresignedPost } from "../src/lib/admin/envioS3";
import { FilaSerial } from "../src/lib/admin/filaSerial";
import { CONCORRENCIA_DE_UPLOADS, GerenciadorDeUploads, type DependenciasDoGerenciador } from "../src/lib/admin/gerenciadorDeUploads";
import type { MotorDeImagem } from "../src/lib/admin/imagem";

const arquivo = (nome: string, type = "image/jpeg", size = 1000) => {
  const f = new File(["x"], nome, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};

async function ate(condicao: () => boolean, descricao = ""): Promise<void> {
  const limite = Date.now() + 2000;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`Não chegou ao estado esperado. ${descricao}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}

function erroDeApi(status: number, codigo: string): ErroAdmin {
  return new ErroAdmin(status === 409 ? "CONFLITO" : "VALIDACAO", status, { erro: codigo, mensagem: `msg ${codigo}`, detalhes: {} });
}

function montar(opcoes: Partial<DependenciasDoGerenciador> & { falhaNoPreparo?: (nome: string) => boolean } = {}) {
  const decodificar = vi.fn(async (blob: Blob) => {
    void blob;
    return { largura: 100, altura: 100, liberar: () => undefined };
  });
  const motor: MotorDeImagem = {
    decodificar: async (b) => {
      const nome = (b as File).name;
      if (opcoes.falhaNoPreparo?.(nome) === true) throw new Error("ilegível");
      return decodificar(b);
    },
    codificar: async (_i, _l, _a, tipo) => new Blob(["pronto"], { type: tipo }),
  };
  let contador = 0;
  const solicitarUploadDeFoto = vi.fn(
    async (_casaId: string, pedido: { nomeOriginal: string }): Promise<PresignedPost> => ({
      chave: `midia/casas/01A/${pedido.nomeOriginal}-${String(++contador)}.webp`,
      url: "https://s3.exemplo/",
      campos: {},
      expiraEm: "",
    }),
  );
  const registrarFoto = vi.fn(async (_c: string, foto: { chave: string }) => ({ fotoId: "F1", chave: foto.chave }) as never);
  const enviar = vi.fn<NonNullable<DependenciasDoGerenciador["enviar"]>>(async (_p, _b, progresso) => progresso(100));
  const aoRegistrar = vi.fn();
  const revogarUrl = vi.fn();
  let urls = 0;
  const gerenciador = new GerenciadorDeUploads({
    cliente: { solicitarUploadDeFoto, registrarFoto },
    casaId: "01A",
    fila: new FilaSerial(),
    motor,
    quantasJaTem: () => 0,
    limite: 40,
    aoRegistrar,
    enviar,
    criarUrl: () => `blob:${String(++urls)}`,
    revogarUrl,
    ...opcoes,
  });
  const estados = () => Object.fromEntries(gerenciador.itens().map((i) => [i.nome, i.estado]));
  return { gerenciador, solicitarUploadDeFoto, registrarFoto, enviar, aoRegistrar, revogarUrl, decodificar, estados };
}

describe("caminho feliz", () => {
  it("prepara, envia e espera a descrição; ao concluir, registra e sai da lista", async () => {
    const { gerenciador, registrarFoto, aoRegistrar, solicitarUploadDeFoto } = montar();
    expect(gerenciador.adicionar([arquivo("fachada.jpg")])).toBeUndefined();
    await ate(() => gerenciador.itens()[0]?.estado === "aguardando-descricao");

    const item = gerenciador.itens()[0];
    expect(item).toMatchObject({ nome: "fachada.jpg", progresso: 100, miniatura: "blob:1" });
    // O que se pede ao servidor é o arquivo JÁ preparado (WebP), não o original.
    expect(solicitarUploadDeFoto.mock.calls[0]?.[1]).toMatchObject({ contentType: "image/webp", nomeOriginal: "fachada.jpg" });

    await gerenciador.concluir(item?.id ?? "", "  Casa de madeira com varanda  ", " Fachada ");
    expect(registrarFoto).toHaveBeenCalledWith("01A", {
      chave: "midia/casas/01A/fachada.jpg-1.webp",
      textoAlternativo: "Casa de madeira com varanda",
      legenda: "Fachada",
    });
    expect(aoRegistrar).toHaveBeenCalledTimes(1);
    expect(gerenciador.itens()).toEqual([]);
  });

  it("legenda vazia não é enviada", async () => {
    const { gerenciador, registrarFoto } = montar();
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => gerenciador.itens()[0]?.estado === "aguardando-descricao");
    await gerenciador.concluir(gerenciador.itens()[0]?.id ?? "", "Descrição", "   ");
    expect(registrarFoto.mock.calls[0]?.[1]).not.toHaveProperty("legenda");
  });

  it("E7: sem descrição não registra e avisa", async () => {
    const { gerenciador, registrarFoto } = montar();
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => gerenciador.itens()[0]?.estado === "aguardando-descricao");
    await gerenciador.concluir(gerenciador.itens()[0]?.id ?? "", "   ", "");
    expect(registrarFoto).not.toHaveBeenCalled();
    expect(gerenciador.itens()[0]).toMatchObject({ estado: "aguardando-descricao", mensagem: "Descreva a foto para concluir." });
  });
});

describe("concorrência (A1)", () => {
  it(`no máximo ${String(CONCORRENCIA_DE_UPLOADS)} fotos em preparo/envio ao mesmo tempo`, async () => {
    let simultaneos = 0;
    let maximo = 0;
    const liberacoes: (() => void)[] = [];
    const { gerenciador, estados } = montar({
      enviar: async () => {
        simultaneos += 1;
        maximo = Math.max(maximo, simultaneos);
        await new Promise<void>((r) => liberacoes.push(r));
        simultaneos -= 1;
      },
    });
    gerenciador.adicionar(["a", "b", "c", "d", "e"].map((n) => arquivo(`${n}.jpg`)));

    await ate(() => liberacoes.length === 2);
    expect(Object.values(estados()).filter((e) => e === "na-fila")).toHaveLength(3);
    // Libera uma por vez: a próxima da fila entra, e nunca passa de 2.
    while (Object.values(estados()).some((e) => e !== "aguardando-descricao")) {
      liberacoes.shift()?.();
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(maximo).toBe(2);
  });
});

describe("E8: uma falha não derruba as outras", () => {
  it("10 fotos com a 5ª falhando: 9 seguem, 1 fica com 'tentar novamente' só nela", async () => {
    const { gerenciador, estados, decodificar } = montar({ falhaNoPreparo: (nome) => nome === "f5.jpg" });
    gerenciador.adicionar(Array.from({ length: 10 }, (_, i) => arquivo(`f${String(i + 1)}.jpg`)));
    await ate(() => gerenciador.itens().every((i) => i.estado === "aguardando-descricao" || i.estado === "falhou"));

    const porEstado = Object.values(estados());
    expect(porEstado.filter((e) => e === "aguardando-descricao")).toHaveLength(9);
    expect(estados()["f5.jpg"]).toBe("falhou");
    expect(gerenciador.itens().find((i) => i.nome === "f5.jpg")).toMatchObject({ definitivo: false, mensagem: expect.stringContaining("Não conseguimos abrir") });
    expect(decodificar).toHaveBeenCalledTimes(9);
  });

  it("tentar novamente repete só aquela foto, sem refazer o preparo das que já deram certo", async () => {
    let falhar = true;
    const { gerenciador, estados, solicitarUploadDeFoto } = montar({
      enviar: async (_p, _b, progresso) => {
        if (falhar) {
          falhar = false;
          throw new ErroDeEnvio("SEM_CONEXAO");
        }
        progresso(100);
      },
    });
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => estados()["a.jpg"] === "falhou");
    expect(gerenciador.itens()[0]?.mensagem).toContain("falta de conexão");

    gerenciador.tentarNovamente(gerenciador.itens()[0]?.id ?? "");
    await ate(() => estados()["a.jpg"] === "aguardando-descricao");
    expect(solicitarUploadDeFoto).toHaveBeenCalledTimes(2); // pediu outro presigned
  });

  it("não repete o preparo: a imagem já reduzida é aproveitada", async () => {
    let falhar = true;
    const { gerenciador, estados, decodificar } = montar({
      enviar: async (_p, _b, progresso) => {
        if (falhar) {
          falhar = false;
          throw new ErroDeEnvio("TIMEOUT");
        }
        progresso(100);
      },
    });
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => estados()["a.jpg"] === "falhou");
    gerenciador.tentarNovamente(gerenciador.itens()[0]?.id ?? "");
    await ate(() => estados()["a.jpg"] === "aguardando-descricao");
    expect(decodificar).toHaveBeenCalledTimes(1);
  });
});

describe("E9: presigned vencido", () => {
  it("o S3 recusa uma vez: pede outro presigned sozinho e conclui", async () => {
    let chamadas = 0;
    const { gerenciador, estados, solicitarUploadDeFoto } = montar({
      enviar: async (_p, _b, progresso) => {
        chamadas += 1;
        if (chamadas === 1) throw new ErroDeEnvio("RECUSADO", 403);
        progresso(100);
      },
    });
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => estados()["a.jpg"] === "aguardando-descricao");
    expect(solicitarUploadDeFoto).toHaveBeenCalledTimes(2);
  });

  it("recusado duas vezes: falha (sem laço infinito)", async () => {
    const { gerenciador, estados, solicitarUploadDeFoto } = montar({
      enviar: async () => {
        throw new ErroDeEnvio("RECUSADO", 403);
      },
    });
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => estados()["a.jpg"] === "falhou");
    expect(solicitarUploadDeFoto).toHaveBeenCalledTimes(2);
  });

  it("falta de rede NÃO pede outro presigned automaticamente", async () => {
    const { gerenciador, estados, solicitarUploadDeFoto } = montar({
      enviar: async () => {
        throw new ErroDeEnvio("SEM_CONEXAO");
      },
    });
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => estados()["a.jpg"] === "falhou");
    expect(solicitarUploadDeFoto).toHaveBeenCalledTimes(1);
  });
});

describe("arquivos que nem começam", () => {
  it.each([
    ["logo.svg", "image/svg+xml", 1000],
    ["doc.pdf", "application/pdf", 1000],
    ["enorme.jpg", "image/jpeg", 21 * 1024 * 1024],
  ])("%s é recusado no navegador, sem tocar na rede", async (nome, tipo, tamanho) => {
    const { gerenciador, solicitarUploadDeFoto, enviar } = montar();
    gerenciador.adicionar([arquivo(nome, tipo, tamanho)]);
    const item = gerenciador.itens()[0];
    expect(item).toMatchObject({ estado: "falhou", definitivo: true });
    gerenciador.tentarNovamente(item?.id ?? ""); // não adianta tentar
    await new Promise((r) => setTimeout(r, 10));
    expect(gerenciador.itens()[0]?.estado).toBe("falhou");
    expect(solicitarUploadDeFoto).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
  });
});

describe("limite de 40 fotos (RN1)", () => {
  it("conta as que a casa já tem e as que estão chegando", () => {
    const { gerenciador } = montar({ quantasJaTem: () => 38 });
    const aviso = gerenciador.adicionar(["a", "b", "c", "d"].map((n) => arquivo(`${n}.jpg`)));
    expect(gerenciador.itens()).toHaveLength(2);
    expect(aviso).toBe("Limite de 40 fotos por casa: 2 não foram adicionadas.");
  });

  it("no singular", () => {
    const { gerenciador } = montar({ quantasJaTem: () => 39 });
    expect(gerenciador.adicionar([arquivo("a.jpg"), arquivo("b.jpg")])).toBe("Limite de 40 fotos por casa: 1 não foi adicionada.");
  });
});

describe("registro", () => {
  async function pronto(opcoes: Parameters<typeof montar>[0] = {}) {
    const m = montar(opcoes);
    m.gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => m.gerenciador.itens()[0]?.estado === "aguardando-descricao");
    return { ...m, id: m.gerenciador.itens()[0]?.id ?? "" };
  }

  it("falha do servidor: volta a aguardar a descrição, com a mensagem, sem perder o arquivo enviado", async () => {
    const { gerenciador, registrarFoto, id } = await pronto();
    registrarFoto.mockRejectedValueOnce(erroDeApi(422, "LIMITE_FOTOS"));
    await gerenciador.concluir(id, "Descrição", "");
    expect(gerenciador.itens()[0]).toMatchObject({ estado: "aguardando-descricao", mensagem: "msg LIMITE_FOTOS" });

    await gerenciador.concluir(id, "Descrição", ""); // o admin tenta de novo e agora dá certo
    expect(gerenciador.itens()).toEqual([]);
  });

  it("E5: servidor diz que não é imagem de verdade: definitivo, só dá para remover", async () => {
    const { gerenciador, registrarFoto, id, aoRegistrar } = await pronto();
    registrarFoto.mockRejectedValueOnce(erroDeApi(400, "ARQUIVO_INVALIDO"));
    await gerenciador.concluir(id, "Descrição", "");
    expect(gerenciador.itens()[0]).toMatchObject({ estado: "falhou", definitivo: true, mensagem: "Este arquivo não é uma imagem válida." });
    expect(aoRegistrar).not.toHaveBeenCalled();
  });

  it("registros simultâneos passam pela fila, um de cada vez", async () => {
    let simultaneos = 0;
    let maximo = 0;
    const m = montar();
    m.registrarFoto.mockImplementation(async () => {
      simultaneos += 1;
      maximo = Math.max(maximo, simultaneos);
      await new Promise((r) => setTimeout(r, 10));
      simultaneos -= 1;
      return { fotoId: "F" } as never;
    });
    m.gerenciador.adicionar([arquivo("a.jpg"), arquivo("b.jpg"), arquivo("c.jpg")]);
    await ate(() => m.gerenciador.itens().every((i) => i.estado === "aguardando-descricao"));
    await Promise.all(m.gerenciador.itens().map((i) => m.gerenciador.concluir(i.id, "Descrição", "")));
    expect(maximo).toBe(1);
    expect(m.aoRegistrar).toHaveBeenCalledTimes(3);
  });

  it("clicar duas vezes em concluir registra uma vez só", async () => {
    const { gerenciador, registrarFoto, id } = await pronto();
    await Promise.all([gerenciador.concluir(id, "Descrição", ""), gerenciador.concluir(id, "Descrição", "")]);
    expect(registrarFoto).toHaveBeenCalledTimes(1);
  });
});

describe("limpeza", () => {
  it("remover e encerrar liberam as pré-visualizações", async () => {
    const { gerenciador, revogarUrl } = montar();
    gerenciador.adicionar([arquivo("a.jpg"), arquivo("b.jpg")]);
    await ate(() => gerenciador.itens().every((i) => i.estado === "aguardando-descricao"));

    gerenciador.remover(gerenciador.itens()[0]?.id ?? "");
    expect(revogarUrl).toHaveBeenCalledTimes(1);
    gerenciador.encerrar();
    expect(revogarUrl).toHaveBeenCalledTimes(2);
  });

  it("avisa quem assina a cada mudança, e para depois de cancelar a assinatura", async () => {
    const { gerenciador } = montar();
    const ouvinte = vi.fn();
    const cancelar = gerenciador.assinar(ouvinte);
    gerenciador.adicionar([arquivo("a.jpg")]);
    await ate(() => gerenciador.itens()[0]?.estado === "aguardando-descricao");
    expect(ouvinte).toHaveBeenCalled();
    cancelar();
    ouvinte.mockClear();
    gerenciador.remover(gerenciador.itens()[0]?.id ?? "");
    expect(ouvinte).not.toHaveBeenCalled();
  });
});
