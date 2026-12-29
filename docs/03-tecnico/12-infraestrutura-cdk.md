# 12 — Infraestrutura (AWS CDK)

Tudo é provisionado por código. Nenhum recurso criado à mão no console — exceto os
dois itens listados em "fora do CDK".

Ver [ADR-005](../adr/ADR-005-cdk-como-iac.md) para a escolha de CDK sobre SAM.

## Organização

```
infra/
├─ bin/app.ts                     entrada: instancia as stacks por stage
├─ lib/
│  ├─ stack-dados.ts              DynamoDB, SSM
│  ├─ stack-auth.ts               Cognito User Pool, App Client, domínio, grupo
│  ├─ stack-backend.ts            Lambdas, Function URLs, IAM, EventBridge, SES
│  ├─ stack-frontend.ts           S3 (site + mídia) e a política de leitura do CloudFront
│  ├─ stack-cdn.ts                CloudFront, CloudFront Function (aliases quando há `certificadoArn`)
│  ├─ stack-dns.ts                zona e registros do domínio próprio no Route 53 (só `prod`)
│  ├─ stack-certificado.ts        certificado ACM em `us-east-1` (só `prod`)
│  ├─ stack-observabilidade.ts    alarmes, Budgets, SNS
│  └─ constructs/
│     ├─ lambda-node.ts           construct padrão de Lambda (runtime, arm64, log, env)
│     └─ parametro-seguro.ts      referência a SecureString do SSM
├─ test/                          testes de snapshot e asserções de segurança
├─ cdk.json
└─ package.json
```

### Por que várias stacks e não uma

| Stack | Motivo da separação |
|---|---|
| `dados` | Contém a tabela. **Nunca** deve ser destruída junto com o resto. `RETAIN` + deletion protection |
| `auth` | O User Pool, se recriado, perde o usuário admin. Isolar reduz o risco |
| `frontend` | O bucket S3. Nasce antes do `backend` (que escreve fotos nele) |
| `cdn` | A distribuição CloudFront (mudanças levam ~15 min de deploy; isolar evita prender o deploy do backend). **Fica à parte do `frontend`** porque depende do `backend` (Function URLs) e o `backend` depende do bucket: juntos seriam uma dependência circular. Pelo mesmo motivo a política do bucket que libera o CloudFront mora no `frontend` e casa por padrão de ARN (`distribution/*` da conta), não pela distribuição específica |
| `backend` | Onde quase todo deploy acontece. Rápido e frequente |
| `observabilidade` | Depende das outras; muda raramente |

Dependências explícitas via props (passando construtos ou nomes), nunca por
`Fn::ImportValue` manual. Exports entre stacks travam recursos — o CDK resolve isso
quando as stacks estão no mesmo app.

## Stages

```ts
// bin/app.ts
const app = new cdk.App();
for (const stage of ["dev", "prod"] as const) {
  const config = carregarConfig(stage);     // infra/config/<stage>.ts
  // ... instancia as 5 stacks com sufixo -<stage>
}
```

| Diferença | `dev` | `prod` |
|---|---|---|
| Domínio | CloudFront padrão (`d111.cloudfront.net`) | `fazendarecantodoparaiso.com.br` (no ar desde 2026-12-29; `www` redireciona para a raiz) |
| PITR do DynamoDB | desligado | **ligado** |
| Deletion protection | desligado | **ligado** |
| `RemovalPolicy` da tabela | `DESTROY` | **`RETAIN`** |
| SES | sandbox, remetente verificado por e-mail | domínio verificado, fora do sandbox |
| Retenção de log | 7 dias | 14 dias |
| Concorrência reservada | 2 | 5 |
| Alerta de orçamento | — | US$ 5/mês |
| iCal | desativado | conforme configuração |

> `RemovalPolicy.RETAIN` na tabela de `prod` é obrigatório. É a diferença entre um
> `cdk destroy` acidental apagar a infraestrutura e apagar **todas as reservas**.

## Recursos

### Stack `dados`

```
DynamoDB Table
  nome: recanto-paraiso-<stage>
  PK: PK (S), SK: SK (S)
  billing: PAY_PER_REQUEST
  timeToLiveAttribute: ttl
  GSI1: GSI1PK (S) / GSI1SK (S), projeção ALL
  pointInTimeRecovery: stage === "prod"
  deletionProtection: stage === "prod"
  removalPolicy: prod ? RETAIN : DESTROY
  encryption: AWS_MANAGED (grátis)

SSM Parameters (String, criados vazios pelo CDK para documentar o contrato)
  /recanto-paraiso/<stage>/site-url
  /recanto-paraiso/<stage>/origem-cdn-segredo        ← SecureString, criado fora
  /recanto-paraiso/<stage>/github/token              ← SecureString, criado fora
  /recanto-paraiso/<stage>/ical/<casaId>/<canal>     ← SecureString, criado pelo admin
```

Parâmetros `SecureString` **não** são criados pelo CDK (o CDK não suporta criar
SecureString sem expor o valor no template do CloudFormation). São criados por CLI,
uma vez, e documentados no [runbook](../04-operacao/02-runbook.md).

### Stack `auth`

```
UserPool
  signInAliases: { email: true }
  selfSignUpEnabled: false
  passwordPolicy: 12 chars, maiúscula, minúscula, número, símbolo
  mfa: OPTIONAL, TOTP            [DEFINIR]
  accountRecovery: EMAIL_ONLY
  removalPolicy: RETAIN

UserPoolClient
  authFlows: { }                 nenhum fluxo direto habilitado
  oAuth: { flows: { authorizationCodeGrant: true }, scopes: [openid, email] }
  callbackUrls: [<siteUrl>/admin/callback, ...urlsLocaisDeLogin]
  logoutUrls:   [<site>/admin]
  generateSecret: false          ← SPA não guarda segredo
  accessTokenValidity: 1 h
  refreshTokenValidity: 30 dias

UserPoolDomain       prefixo: recanto-paraiso-<stage>
UserPoolGroup        admin
```

> `generateSecret: false` é obrigatório para SPA. Com segredo, o PKCE não funciona e
> o segredo ficaria no código do navegador.

### Stack `backend`

Construct padrão para todas as Lambdas:

```ts
// constructs/lambda-node.ts
new NodejsFunction(this, nome, {
  runtime: lambda.Runtime.NODEJS_LATEST,     // runtime LTS suportado
  architecture: lambda.Architecture.ARM_64,  // Graviton: ~20% mais barato
  memorySize, timeout,
  logRetention: stage === "prod" ? 14 : 7,
  bundling: { minify: true, sourceMap: true, format: "esm",
              externalModules: ["@aws-sdk/*"] },  // o SDK v3 já vem no runtime
  environment: { TABELA, STAGE, SITE_URL, USER_POOL_ID, ... },
  tracing: lambda.Tracing.DISABLED,          // X-Ray custa; não usamos
});
```

| Lambda | Memória | Timeout | Concorrência reservada | Function URL |
|---|---|---|---|---|
| `api-publica` | 256 MB | 10 s | 5 (prod) | sim, `NONE` |
| `api-admin` | 512 MB | 15 s | 2 | sim, `NONE` |
| `cron-diario` | 256 MB | 60 s | 1 | não |
| `cron-ical` | 512 MB | 60 s | 1 | não |
| `publicar-conteudo` | 512 MB | 120 s | 1 | não |

Concorrência reservada baixa é a nossa proteção de custo contra tráfego anormal: é o
teto absoluto de gasto com Lambda. O efeito colateral é que um pico legítimo recebe
`429` — aceitável no volume esperado e muito melhor que uma fatura surpresa.

#### IAM — privilégio mínimo, tabela por tabela

| Lambda | Permissões |
|---|---|
| `api-publica` | `dynamodb:GetItem`, `Query`, `TransactWriteItems`, `PutItem`, `UpdateItem` na tabela e no GSI1; `ses:SendEmail`; `ssm:GetParameter` no prefixo do stage |
| `api-admin` | tudo da anterior, mais `DeleteItem`; `s3:PutObject/GetObject/DeleteObject/HeadObject` **apenas em `midia/casas/*`**; `lambda:InvokeFunction` só em `publicar-conteudo` e `cron-ical` |
| `cron-diario` | `Query`, `GetItem`, `UpdateItem`, `TransactWriteItems`; `ses:SendEmail` |
| `cron-ical` | idem, mais `ssm:GetParameter` no prefixo `ical/` |
| `publicar-conteudo` | `Query`, `GetItem`, `UpdateItem`; `s3:PutObject` em `_dados/*`; `cloudfront:CreateInvalidation`; `ssm:GetParameter` no token do GitHub |

| Regra | Valor |
|---|---|
| `Resource: "*"` | **Proibido**, exceto onde a AWS não suporta ARN (`cloudfront:CreateInvalidation` aceita ARN de distribuição — usar) |
| `dynamodb:Scan` | **Não concedido a ninguém.** Se um código precisar, o modelo está errado |
| `dynamodb:DeleteTable` | Nunca concedido |
| `ses:SendEmail` | Condicionado a `ses:FromAddress` igual ao remetente configurado |
| Acesso ao bucket | Por prefixo. `api-admin` não pode tocar em `index.html` |

> Um teste de infraestrutura (`infra/test/seguranca.test.ts`) deve falhar o build se
> qualquer policy do app contiver `Action: "*"`, `Resource: "*"` em DynamoDB/S3, ou
> `dynamodb:Scan`. É muito mais confiável que revisão manual.

#### EventBridge Scheduler

```
cron-diario:  rate(1 hour)            — ver 01-arquitetura.md
cron-ical:    rate(30 minutes)        — só habilitado se houver canal ativo
```

Usar **EventBridge Scheduler**, não Rules: suporta fuso horário nativamente
(`America/Sao_Paulo`) e é o serviço atual para agendamento.

### Stack `frontend` (bucket) e stack `cdn` (distribuição)

> Implementação atual: o bloco abaixo vale, com estas diferenças — a distribuição está na stack
> `cdn`; domínio próprio e certificado ACM só em `prod` (`dev` segue em `*.cloudfront.net`); não há `errorResponses`
> (ele vale para a distribuição inteira e trocaria o corpo JSON dos 404/403 da API por HTML; o site
> fica com o 404 padrão do S3 até haver outra forma de servir `/404.html` só para ele); a CSP ainda não foi aplicada (o Astro emite script inline
> para hidratar as ilhas — precisa de hash/nonce, ver 05-conformidade/01-seguranca.md); o
> cabeçalho `x-origem-cdn` (ADR-006) ainda não existe.

```
Bucket
  blockPublicAccess: BLOCK_ALL
  encryption: S3_MANAGED
  enforceSSL: true
  removalPolicy: prod ? RETAIN : DESTROY
  lifecycleRules: [{ abortIncompleteMultipartUploadAfter: 7 dias }]

Distribution
  defaultBehavior         → S3 via OAC, cache otimizado, compress: true
  "/_dados/*"             → S3 via OAC, TTL 60 s
  "/midia/*"              → S3 via OAC, TTL 1 ano
  "/api/admin/*"          → Function URL api-admin, CACHE_DISABLED,
                            allowedMethods: ALL,
                            originRequestPolicy: encaminha Authorization + Content-Type
  "/api/*"                → Function URL api-publica, allowedMethods: ALL,
                            política de cache por rota
  defaultRootObject: "index.html"
  errorResponses: nenhum (afetaria os erros JSON da API; ver nota acima)
  responseHeadersPolicy: ver abaixo
  priceClass: PRICE_CLASS_ALL          ← inclui São Paulo; público é só brasileiro
  httpVersion: HTTP2_AND_3
  logging: DESABILITADO                 ← custo de S3 + privacidade
  certificate: ACM em us-east-1         ← única coisa fora de sa-east-1 (ADR-011)
                                        [DEFINIR domínio]

CloudFront Function (viewer-request)   reescrita de URL e rotas de SPA
OAC                                     para o bucket
```

> **`priceClass: PRICE_CLASS_ALL`.** A classe de preço não decide *quem* acessa o
> site — decide de quais edges o CloudFront serve. A `PRICE_CLASS_100` cobre América do
> Norte e Europa: o visitante brasileiro continuaria acessando normalmente, só seria
> atendido por um edge nos EUA. Edges da América do Sul entram apenas na
> `PRICE_CLASS_ALL` (❓ confirmar na documentação da AWS).
>
> Com a origem em `sa-east-1` ([ADR-011](../adr/ADR-011-regiao-sa-east-1.md)) e público
> exclusivamente brasileiro, a classe 100 seria o pior dos dois mundos: o conteúdo
> estático viajaria ao exterior para voltar, e cada rota sem cache
> (`POST /api/cotacao`, `POST /api/solicitacoes`) pagaria uma travessia Brasil ↔ EUA
> **extra** para acabar em São Paulo.
>
> **Custo:** o egress por GB na América do Sul é mais caro (❓ tipicamente ~2-3× a
> tarifa dos EUA — verificar na calculadora). No volume previsto (~5 GB/mês) tudo cabe
> no free tier do CloudFront, então a diferença esperada é **US$ 0,00**. A tarifa mais
> alta só passa a importar se o tráfego estourar o free tier — e aí o gatilho é
> comprimir as fotos, não voltar a servir do exterior. Ver
> [custos](../04-operacao/03-custos.md).

#### Pegadinha: OAC + Function URL + POST

Documentada em [01 — Arquitetura](./01-arquitetura.md). Resumo:
**não use OAC nas origens de Function URL**. Use `FunctionUrlAuthType.NONE` e valide
na Lambda. Um comentário no CDK deve registrar isso, porque "Function URL sem OAC"
parece um erro de segurança para quem revisa sem contexto.

#### Response Headers Policy

```
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
X-Frame-Options: DENY
Permissions-Policy: geolocation=(), camera=(), microphone=(), payment=()
Content-Security-Policy: ver 05-conformidade/01-seguranca.md
```

### Stack `observabilidade`

```
SNS Topic  alertas-<stage>  → assinatura por e-mail do admin

Alarmes (ver 13-observabilidade.md):
  Erros da api-publica, api-admin, crons
  Throttle das Lambdas
  Erros de sistema do DynamoDB
  Taxa de bounce/complaint do SES
  Taxa de 5xx do CloudFront

AWS Budgets (só prod)
  US$ 5/mês, alerta em 80% do previsto e em 100% do real → e-mail
```

## Fora do CDK (deliberadamente)

| Item | Por quê | Como fazer |
|---|---|---|
| Usuário admin do Cognito | Senha não pode passar pelo IaC | CLI, uma vez — ver [auth](./08-autenticacao-e-autorizacao.md) |
| Parâmetros `SecureString` do SSM | O CDK exporia o valor no template | `aws ssm put-parameter --type SecureString` |
| Verificação de domínio no SES | Depende de registros DNS externos `[DEFINIR]` | Console + DNS |
| Saída do sandbox do SES | Chamado de suporte | Console. **Bloqueador de produção** |
| Provedor OIDC do GitHub (`token.actions.githubusercontent.com`) | A AWS permite **um por URL e por conta**, e ele já existe (usado por outro projeto). A stack `cicd` o **importa**, não o cria | Já existe; ver [CI/CD](#cicd) |

Cada item acima está no [runbook](../04-operacao/02-runbook.md) com o comando exato.

## stack-dns

Zona pública do `fazendarecantodoparaiso.com.br` no Route 53 (`RecantoParaisoDns-prod`), criada só quando o stage tem `dominio` na configuração. Registro do domínio no Registro.br, que aponta para os quatro servidores da saída `ServidoresDns`.

- Implantada **à mão** (`cdk deploy --context stage=prod RecantoParaisoDns-prod --exclusively`), fora do workflow, como a `cicd`.
- `RETAIN`: recriar a zona troca os servidores e derruba o domínio.
- Custo recorrente de uma zona hospedada (aprovado pelo proprietário; confira o preço atual no site da AWS).
- Com `certificadoArn` na configuração, cria `A` e `AAAA` (alias) para a raiz e o `www`.

## stack-certificado

Certificado ACM para a raiz e o `www`, em `us-east-1` ([ADR-011](../adr/ADR-011-regiao-sa-east-1.md)), validado por DNS. Implantada à mão. O ARN é copiado para `config/prod.ts` (sem referência entre regiões).

### Ligar o domínio (nesta ordem)

1. O Registro.br precisa já apontar para a zona e não pode haver `DS` publicado: `dig NS <domínio>` e `dig DS <domínio>`.
2. `cdk deploy --context stage=prod RecantoParaisoCertificado-prod --exclusively`.
3. Preencher `CERTIFICADO_ARN` em `config/prod.ts`, abrir PR e publicar a release: a `cdn` ganha os aliases, o `www` redireciona (301) para a raiz e o `siteUrl` passa a ser o domínio.
4. Depois do deploy: `cdk deploy --context stage=prod RecantoParaisoDns-prod --exclusively` cria os registros.

Entre os passos 3 e 4 o site continua no endereço do CloudFront, mas o login do admin só volta após o 4.

## CI/CD

O deploy é disparado ao **publicar uma release** no GitHub ([ADR-013](../adr/ADR-013-deploy-por-release-com-oidc.md)).
O repositório é **público**, então a fronteira de segurança é a role que o workflow assume.

```
CI (PR e push na main)   lint, typecheck, testes unitários e de integração. SEM credenciais AWS.
release publicada        verificar -> deploy-dev (automático) -> deploy-prod (APROVAÇÃO MANUAL)
```

Pré-lançamentos (`v1.2.0-rc.1`) vão só até o `dev`. O `prod` só roda para release comum.

**Stack `cicd`** (`infra/lib/stack-cicd.ts`, uma por stage, `RecantoParaisoDeploy-<stage>`):

| Controle | Valor |
|---|---|
| Autenticação | OIDC, **sem chave AWS guardada** no GitHub; credenciais de 1 hora |
| Quem assume | `sub` **exato** `repo:bmaraujo@8039621/faz-recanto-paraiso@1414627077:environment:<stage>` (formato **imutável**, com os ids numéricos; o formato só com nomes é recusado) + `aud=sts.amazonaws.com`. `StringEquals`, nunca curinga |
| Isolamento | A role de `dev` não assume a de `prod` (Environments diferentes). **Mas** `dev` e `prod` estão na mesma conta e usam as mesmas roles do bootstrap do CDK, então um job com a role de `dev` consegue implantar stacks de `prod`. Por isso o Environment `dev` também precisa de restrição (ver configuração abaixo) |
| Permissões | Assumir só `cdk-hnb659fds-deploy-role` e `file-publishing-role`; ler a versão do bootstrap (SSM); `DescribeStacks` das stacks `frontend`, `cdn` e `auth`; `s3:ListBucket/PutObject/DeleteObject` no bucket do site; `cloudfront:CreateInvalidation` em **uma** distribuição |
| Proteção da mídia | `Deny` de `PutObject`/`DeleteObject` em `midia/*` (fotos das casas), mesmo que o script erre |
| Sem | `AdministratorAccess`, `Action: *`, IAM/DynamoDB/Lambda direto (tudo passa pelo CloudFormation) |

**Exports entre stacks.** A `cicd` recebe o bucket e a distribuição por referência, então o CloudFormation exporta o ARN do bucket e o id da distribuição. Enquanto a `cicd` existir, uma mudança em `frontend`/`cdn` que altere esses valores (ex.: substituir a distribuição) falha com "export in use". Nesse caso: remover a referência (ou destruir a `cicd` do stage), implantar a mudança e implantar a `cicd` de novo.

**Quem implanta a `cicd`:** uma pessoa, à mão (`cdk deploy RecantoParaisoCicd-<stage>`). O workflow
**não** a implanta: quem altera a role não pode ser a própria role.

**Limite honesto.** Quem consegue rodar código no workflow consegue, via `cdk deploy`, usar a role de
execução do CloudFormation do bootstrap, que é administradora. As permissões acima limitam o que a role
faz *diretamente*, mas a defesa real é **quem consegue disparar o workflow**: Environment `prod` com
aprovação, `main` protegida, 2FA na conta do GitHub e permissão de escrita só para quem deve.

**Defesas do workflow** (`.github/workflows/deploy.yml`):
- gatilho só em `release`; **nunca** `pull_request_target`;
- `permissions: {}` por padrão; `id-token: write` só nos jobs de deploy;
- valores da release (tag, nome, corpo) nunca entram direto em `run:` (passam por `env:` e a tag é validada);
- o commit da release precisa estar na `main`; o checkout usa o SHA do evento (mover a tag depois não troca o código);
- `npm ci --ignore-scripts` nos jobs de deploy e credenciais AWS pedidas **depois** do build. Os jobs de deploy têm `id-token: write`, então um script de instalação de pacote poderia pedir o token OIDC sozinho; sem scripts, a instalação só baixa arquivos. Resta o risco de código de dependência rodar durante o build/`cdk deploy`: a defesa é o `package-lock.json` revisado na `main`;
- a tag precisa concordar com a marcação de pré-lançamento (`-rc.N` só como pré-lançamento), senão `verificar` falha;
- `concurrency` por job de deploy (`deploy-dev`, `deploy-prod`). Limite do GitHub: só uma execução fica na fila por grupo, então uma terceira release cancela a segunda que ainda não começou;
- actions fixadas por SHA do commit; `concurrency` impede dois deploys simultâneos.

**Configuração no GitHub (feita por uma pessoa, não está no código):**
1. Environments `dev` e `prod`, **ambos** restritos a deployment branches/tags (`main` e `v*`). `prod` também com revisor obrigatório. Sem a restrição em `dev`, qualquer branch usa a role de `dev` e, pelo bootstrap compartilhado, alcança `prod` sem a aprovação.
2. Variável `AWS_ROLE_ARN` em cada Environment, com o ARN da saída `ArnDaRoleDeDeploy` da stack `cicd` do stage.
3. Proteção da `main` (PR obrigatório, checks do CI) e aprovação de workflows para quem não é colaborador.

## Testes de infraestrutura

`infra/test/`:

| Teste | Verifica |
|---|---|
| `snapshot.test.ts` | Template não muda sem intenção |
| `seguranca.test.ts` | Nenhum `Action: "*"`; nenhum `dynamodb:Scan`; bucket sem acesso público; `enforceSSL`; Function URL com `NONE` **e** a Lambda com o env de validação de JWT |
| `cache.test.ts` | `/api/solicitacoes/*` com **TTL 0**; `/midia/*` com TTL longo; `/api/admin/*` com cache desabilitado |
| `retencao.test.ts` | Tabela de `prod` com `RETAIN` e PITR; log groups com retenção definida |
| `custo.test.ts` | Nenhum NAT Gateway, ALB, RDS, EC2, WAF ou Secrets Manager no template |

O `custo.test.ts` é a forma mais eficaz de defender a meta de US$ 3/mês: um recurso
caro adicionado por descuido falha o build, em vez de aparecer na fatura.

## Comandos

```bash
cd infra
npm run build
npx cdk diff  --context stage=dev
npx cdk deploy --context stage=dev --all
npx cdk deploy --context stage=prod --all --require-approval broadening
```

`--require-approval broadening` em `prod` exige confirmação quando o deploy amplia
permissões de IAM. Nunca use `--require-approval never` em `prod`.

Ordem na primeira aplicação: `dados` → `auth` → `backend` → `frontend` → `observabilidade`.
O CDK resolve a ordem automaticamente com `--all`; a lista serve para diagnóstico quando
algo falha no meio.
