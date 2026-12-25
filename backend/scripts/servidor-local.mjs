// Backend local para testar o site sem a AWS: sobe o DynamoDB Local (Docker), empacota as duas
// Lambdas, as serve em http://127.0.0.1:3000 e semeia uma casa de exemplo.
//
//   npm run dev:local -w backend        (e, no site, PUBLIC_API_PROXY e PUBLIC_ADMIN_API_PROXY = http://127.0.0.1:3000)
//
// SÓ PARA DESENVOLVIMENTO. Duas diferenças de propósito em relação à produção:
//  - a autenticação do admin é trocada por um stub que aceita qualquer `Bearer` (o Cognito não existe
//    aqui). Por isso o servidor escuta APENAS em 127.0.0.1. O stub vive neste script, nunca em `src/`;
//  - S3 não existe: o upload de fotos não funciona (a foto semeada não carrega).
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { CreateTableCommand, DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { build } from "esbuild";

const PORTA = 3000;
const ENDPOINT = "http://localhost:8000";
const TABELA = "recanto-paraiso-local";
const COMPOSE = ["compose", "-f", "../docker-compose.yml"];

process.env.DYNAMODB_ENDPOINT = ENDPOINT;
process.env.AWS_REGION = "sa-east-1";
process.env.AWS_ACCESS_KEY_ID = "local";
process.env.AWS_SECRET_ACCESS_KEY = "local";
process.env.TABELA = TABELA;

const docker = (...args) => spawnSync("docker", [...COMPOSE, ...args], { stdio: "inherit" });

async function esperarDynamoDbLocal() {
  for (let i = 0; i < 60; i += 1) {
    try {
      await fetch(ENDPOINT);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("DynamoDB Local não respondeu em 30 s.");
}

// Troca `lib/auth` por um stub (ver o cabeçalho). O resto do código é o de produção.
const stubDeAutenticacao = {
  name: "stub-de-autenticacao-local",
  setup(b) {
    b.onResolve({ filter: /\/lib\/auth(\.js)?$/ }, () => ({ path: "auth-local", namespace: "auth-local" }));
    b.onLoad({ filter: /.*/, namespace: "auth-local" }, () => ({
      loader: "js",
      contents: `
        export const criarVerificadorAdmin = () => ({});
        export const exigirAdmin = async () => ({ sub: "admin-local" });
      `,
    }));
  },
};

async function empacotar(pasta, nome) {
  const saida = join(pasta, `${nome}.mjs`);
  await build({
    entryPoints: [new URL(`../src/handlers/${nome}.ts`, import.meta.url).pathname],
    outfile: saida,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    plugins: [stubDeAutenticacao],
    banner: { js: 'import { createRequire as __r } from "node:module"; const require = __r(import.meta.url);' },
    logLevel: "warning",
  });
  return (await import(pathToFileURL(saida).href)).handler;
}

function evento(req, corpo, url) {
  const consulta = url.search.slice(1);
  return {
    version: "2.0",
    routeKey: "$default",
    rawPath: url.pathname,
    rawQueryString: consulta,
    queryStringParameters: consulta === "" ? undefined : Object.fromEntries(url.searchParams),
    headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), String(v)])),
    body: corpo === "" ? undefined : corpo,
    isBase64Encoded: false,
    requestContext: {
      accountId: "local",
      apiId: "local",
      domainName: "127.0.0.1",
      domainPrefix: "local",
      http: { method: req.method, path: url.pathname, protocol: "HTTP/1.1", sourceIp: "127.0.0.1", userAgent: req.headers["user-agent"] ?? "" },
      requestId: "local",
      routeKey: "$default",
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
  };
}

async function criarTabela(cliente) {
  await cliente.send(new DeleteTableCommand({ TableName: TABELA })).catch(() => undefined);
  await cliente.send(
    new CreateTableCommand({
      TableName: TABELA,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: ["PK", "SK", "GSI1PK", "GSI1SK"].map((n) => ({ AttributeName: n, AttributeType: "S" })),
      KeySchema: [
        { AttributeName: "PK", KeyType: "HASH" },
        { AttributeName: "SK", KeyType: "RANGE" },
      ],
      GlobalSecondaryIndexes: [
        {
          IndexName: "GSI1",
          KeySchema: [
            { AttributeName: "GSI1PK", KeyType: "HASH" },
            { AttributeName: "GSI1SK", KeyType: "RANGE" },
          ],
          Projection: { ProjectionType: "ALL" },
        },
      ],
    }),
  );
}

const PRECOS = {
  diariaBaseCentavos: 50_000,
  diariaFimDeSemanaCentavos: 65_000,
  diasFimDeSemana: ["SEX", "SAB"],
  temporadas: [],
  feriados: [],
  minNoitesPadrao: 2,
  maxNoites: 60,
  taxaLimpezaCentavos: 25_000,
  hospedesInclusos: 6,
  capacidadeMaxima: 8,
  valorHospedeExtraPorNoiteCentavos: 5_000,
};

async function semear(admin, publica, db, chaves) {
  const chamar = async (h, metodo, caminho, corpo) => {
    const url = new URL(caminho, "http://127.0.0.1");
    const r = await h({
      ...evento({ method: metodo, headers: { authorization: "Bearer local" } }, "", url),
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    return { status: r.statusCode, corpo: JSON.parse(r.body ?? "{}") };
  };

  await db.send(
    new PutCommand({
      TableName: TABELA,
      Item: { PK: "CONFIG", SK: "GERAL", whatsapp: "+5511900000000", prazoSolicitacaoHoras: 48, horarioCheckin: "14:00", horarioCheckout: "11:00", maxSolicitacoesPendentesPorEmail: 3 },
    }),
  );
  const criada = await chamar(admin, "POST", "/api/admin/casas", {
    nome: "Casa do Lago",
    slug: "casa-do-lago",
    resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
    descricao: "## Sobre a casa\n\nUma casa espaçosa, com varanda de frente para o **lago**.",
    status: "RASCUNHO",
    ordem: 10,
    destaque: true,
    capacidadeMaxima: 8,
    hospedesInclusos: 6,
    quartos: 3,
    banheiros: 2,
    camas: [{ tipo: "CASAL", quantidade: 1, ambiente: "Suíte" }],
    comodidades: ["LAGO", "WIFI"],
    regras: "- Silêncio após as 22h",
    localizacao: { enderecoPublico: "Zona rural, Município X - UF", enderecoCompleto: "Endereço de exemplo, só local", lat: -23.1, lng: -46.6, comoChegar: "Siga pela estrada principal." },
  });
  if (criada.status !== 201) throw new Error(`Não criou a casa de exemplo (${String(criada.status)}): ${JSON.stringify(criada.corpo)}`);
  const casaId = criada.corpo.casaId;
  await chamar(admin, "PUT", `/api/admin/casas/${casaId}/precos`, { ...PRECOS, versao: 0 });
  await db.send(
    new UpdateCommand({
      TableName: TABELA,
      Key: chaves.casa(casaId),
      UpdateExpression: "SET fotos = :f",
      ExpressionAttributeValues: {
        ":f": [{ fotoId: `01HQ${"F".repeat(22)}`, chave: `midia/casas/${casaId}/fachada.webp`, largura: 1600, altura: 1067, bytes: 1000, legenda: "Fachada", textoAlternativo: "Casa de madeira vista do lago", ordem: 10, principal: true, enviadaEm: "2026-10-11T18:04:00-03:00" }],
      },
    }),
  );
  const ativada = await chamar(admin, "POST", `/api/admin/casas/${casaId}/status`, { status: "ATIVA" });

  // Uma pré-reserva de outra pessoa, para ver o estado "reservado" e testar a fila.
  const entrada = new Date(Date.now() + 20 * 86_400_000);
  const dia = (n) => new Date(entrada.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const pedido = await chamar(publica, "POST", "/api/solicitacoes", {
    casaId, checkin: dia(0), checkout: dia(3), hospedes: 4, nome: "Maria Exemplo", email: "maria@exemplo.test", telefone: "(11) 99999-0000", aceiteTermos: true, canal: "WHATSAPP", _t: 10_000,
  });
  return { casaId, ativada: ativada.status, pedido: pedido.status, de: dia(0), ate: dia(3) };
}

docker("up", "-d");
await esperarDynamoDbLocal();

const pasta = mkdtempSync(join(tmpdir(), "recanto-local-"));
const admin = await empacotar(pasta, "api-admin");
const publica = await empacotar(pasta, "api-publica");

// Para semear usamos um cliente próprio (o `db.ts` é TypeScript e já está dentro dos bundles).
const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
const cliente = new DynamoDBClient({ endpoint: ENDPOINT });
const db = DynamoDBDocumentClient.from(cliente, { marshallOptions: { removeUndefinedValues: true } });

await criarTabela(cliente);
const resumo = await semear(admin, publica, db, { casa: (id) => ({ PK: `CASA#${id}`, SK: "META" }) });

const servidor = createServer((req, res) => {
  const pedacos = [];
  req.on("data", (p) => pedacos.push(p));
  req.on("end", async () => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const h = url.pathname.startsWith("/api/admin/") ? admin : publica;
      const r = await h(evento(req, Buffer.concat(pedacos).toString("utf8"), url));
      res.writeHead(r.statusCode ?? 200, r.headers ?? {});
      res.end(r.body ?? "");
    } catch {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ erro: "ERRO_LOCAL", mensagem: "Falha no servidor local." }));
    }
  });
});
servidor.listen(PORTA, "127.0.0.1", () => {
  process.stdout.write(`\nBackend local em http://127.0.0.1:${PORTA}\n`);
  process.stdout.write(`Casa de exemplo: casa-do-lago (id ${resumo.casaId}); ativa=${resumo.ativada}; pré-reserva de outra pessoa=${resumo.pedido} em ${resumo.de} a ${resumo.ate}\n`);
});

function encerrar() {
  servidor.close();
  rmSync(pasta, { recursive: true, force: true });
  docker("down");
  process.exit(0);
}
process.on("SIGINT", encerrar);
process.on("SIGTERM", encerrar);
