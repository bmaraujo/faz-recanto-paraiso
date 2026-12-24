#!/usr/bin/env bash
# Publica o site (dist/) no bucket S3 e invalida o cache do CloudFront.
#
#   npm run publicar -w site            # stage dev
#   STAGE=prod npm run publicar -w site
#
# Faz upload de arquivos, então roda só por decisão de quem publica (nunca em teste).
# `midia/` (fotos das casas, escritas pela API do admin) é protegida: o `sync --delete`
# nunca apaga o que está fora do `dist/`.
set -euo pipefail

STAGE="${STAGE:-dev}"
REGIAO="sa-east-1"
PASTA="$(cd "$(dirname "$0")/.." && pwd)/dist"

for subpasta in _astro img; do
  [ -d "$PASTA/$subpasta" ] || { echo "dist/$subpasta não existe: build incompleto. Abortado." >&2; exit 1; }
done
[ -f "$PASTA/index.html" ] || { echo "dist/ não existe: rode 'npm run build -w site' antes." >&2; exit 1; }
grep -rq "__DADOS_DE_EXEMPLO__" "$PASTA" && { echo "dist/ contém dados de exemplo (build com PUBLIC_API_MOCK?). Abortado." >&2; exit 1; }

saida() { # <stack> <chave>
  aws cloudformation describe-stacks --region "$REGIAO" --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text
}
BUCKET="$(saida "RecantoParaisoFrontend-$STAGE" NomeDoBucket)"
DISTRIBUICAO="$(saida "RecantoParaisoCdn-$STAGE" IdDaDistribuicao)"
LOGIN_CLIENT_ID="$(saida "RecantoParaisoAuth-$STAGE" UserPoolClientId)"
LOGIN_DOMINIO="$(saida "RecantoParaisoAuth-$STAGE" DominioDoLogin)"
[ -n "$BUCKET" ] && [ "$BUCKET" != "None" ] || { echo "Bucket não encontrado." >&2; exit 1; }
[ -n "$DISTRIBUICAO" ] && [ "$DISTRIBUICAO" != "None" ] || { echo "Distribuição não encontrada (stack cdn no ar?)." >&2; exit 1; }

# O login do admin (UC-A01). Valida o formato ANTES de qualquer upload: um valor estranho aqui
# viraria o endereço para onde o admin é mandado digitar a senha. A SPA valida de novo ao ler.
[[ "$LOGIN_DOMINIO" =~ ^[a-z0-9][a-z0-9-]*\.auth\.[a-z0-9-]+\.amazoncognito\.com$ ]] \
  || { echo "Domínio do login não encontrado ou inválido (stack auth no ar?)." >&2; exit 1; }
[[ "$LOGIN_CLIENT_ID" =~ ^[a-z0-9]{10,64}$ ]] \
  || { echo "App Client do login não encontrado ou inválido (stack auth no ar?)." >&2; exit 1; }

# `midia/` são as fotos das casas (escritas pela API do admin) e `admin/config.json` é gravado por
# este script depois dos syncs: nenhum dos dois vem do `dist/`, e o `--delete` não pode levá-los.
NAO_APAGAR=(--exclude "midia/*" --exclude "admin/config.json")

# 1) Arquivos com hash no nome: nunca mudam, cache de 1 ano. SEM `--delete`: o HTML antigo
# ainda pode estar em cache (navegador/CloudFront) e apontar para os assets da versão anterior.
# Os antigos são pequenos; a limpeza fica por conta de uma lifecycle rule ou de uma rodada futura.
aws s3 sync "$PASTA/_astro" "s3://$BUCKET/_astro" --region "$REGIAO" \
  --cache-control "public, max-age=31536000, immutable"

# 2) Imagens do site (nome fixo): 1 dia.
aws s3 sync "$PASTA/img" "s3://$BUCKET/img" --region "$REGIAO" --delete \
  --cache-control "public, max-age=86400"

# 3) HTML e o resto: 5 minutos, para um deploy aparecer rápido.
aws s3 sync "$PASTA" "s3://$BUCKET" --region "$REGIAO" --delete "${NAO_APAGAR[@]}" \
  --exclude "_astro/*" --exclude "img/*" \
  --cache-control "public, max-age=300"

# 4) Configuração do login do admin, lida pela SPA em /admin/config.json. Não é segredo (domínio da
# Hosted UI e id do App Client são públicos; a proteção é o PKCE). Fica FORA do `dist/` para o build
# ser o mesmo em dev e prod. `no-cache`: trocar de ambiente não pode ficar preso em cache.
ARQUIVO_CONFIG="$(mktemp)"
trap 'rm -f "$ARQUIVO_CONFIG"' EXIT
printf '{"dominioLogin":"%s","clientId":"%s"}\n' "$LOGIN_DOMINIO" "$LOGIN_CLIENT_ID" > "$ARQUIVO_CONFIG"
aws s3 cp "$ARQUIVO_CONFIG" "s3://$BUCKET/admin/config.json" --region "$REGIAO" \
  --content-type "application/json" --cache-control "no-cache"

aws cloudfront create-invalidation --distribution-id "$DISTRIBUICAO" --paths "/*" \
  --query "Invalidation.Status" --output text
