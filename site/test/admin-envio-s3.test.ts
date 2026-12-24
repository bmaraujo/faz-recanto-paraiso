// @vitest-environment happy-dom
/** Envio da foto ao S3 (presigned POST): ordem dos campos, progresso e classificação das falhas. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { enviarParaS3, ErroDeEnvio, type PresignedPost } from "../src/lib/admin/envioS3";

const PRESIGNED: PresignedPost = {
  chave: "midia/casas/01A/foto.webp",
  url: "https://bucket.s3.sa-east-1.amazonaws.com/",
  campos: { key: "midia/casas/01A/foto.webp", "Content-Type": "image/webp", policy: "p", "x-amz-signature": "s" },
  expiraEm: "2026-10-11T18:09:00-03:00",
};

class XhrFalso {
  static ultimo: XhrFalso;
  metodo = "";
  url = "";
  timeout = 0;
  status = 0;
  corpo: FormData | undefined;
  upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  ontimeout?: () => void;
  constructor() {
    XhrFalso.ultimo = this;
  }
  open(metodo: string, url: string) {
    this.metodo = metodo;
    this.url = url;
  }
  send(corpo: FormData) {
    this.corpo = corpo;
  }
}

afterEach(() => vi.unstubAllGlobals());

function iniciar(aoProgredir = vi.fn()) {
  vi.stubGlobal("XMLHttpRequest", XhrFalso);
  const promessa = enviarParaS3(PRESIGNED, new Blob(["conteudo"], { type: "image/webp" }), aoProgredir);
  return { promessa, xhr: XhrFalso.ultimo, aoProgredir };
}

describe("enviarParaS3", () => {
  it("POST na URL do presigned, com os campos da policy e o arquivo POR ÚLTIMO", async () => {
    const { promessa, xhr } = iniciar();
    xhr.status = 204;
    xhr.onload?.();
    await promessa;

    expect(xhr.metodo).toBe("POST");
    expect(xhr.url).toBe(PRESIGNED.url);
    const nomes = [...(xhr.corpo as FormData).keys()];
    expect(nomes).toEqual([...Object.keys(PRESIGNED.campos), "file"]);
    expect(nomes.at(-1)).toBe("file");
  });

  it("informa o progresso real e termina em 100", async () => {
    const { promessa, xhr, aoProgredir } = iniciar();
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
    xhr.upload.onprogress?.({ lengthComputable: false, loaded: 0, total: 0 }); // sem total: ignora
    xhr.status = 204;
    xhr.onload?.();
    await promessa;
    expect(aoProgredir.mock.calls.map((c) => c[0])).toEqual([25, 100]);
  });

  it("tem limite de tempo (nunca fica pendurado)", () => {
    const { xhr } = iniciar();
    expect(xhr.timeout).toBeGreaterThan(0);
  });

  it.each([403, 400, 500])("status %d é recusa (o chamador pede outro presigned)", async (status) => {
    const { promessa, xhr } = iniciar();
    xhr.status = status;
    xhr.onload?.();
    await expect(promessa).rejects.toMatchObject({ tipo: "RECUSADO", status });
  });

  it("queda de rede e timeout são diferentes", async () => {
    const a = iniciar();
    a.xhr.onerror?.();
    await expect(a.promessa).rejects.toMatchObject({ tipo: "SEM_CONEXAO" });
    const b = iniciar();
    b.xhr.ontimeout?.();
    const erro = await b.promessa.catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroDeEnvio);
    expect((erro as ErroDeEnvio).tipo).toBe("TIMEOUT");
  });
});
