# SADA Elencos

App de elencos do SADA (Sistema de Análise de Dados de Atletas), extraído do
[sada-test](https://github.com/waltfilipe/sada-test) apenas com as
funcionalidades de elenco:

Dois ambientes:

**Elencos** (dia a dia da comissão)

- **Elenco** — escalação do clube por minutos, campinho editável (`/elenco`). Cada atleta aparece
  como o *compilado do ano*: minutos/gols somados e nota/perfil ponderados por minutos entre as
  competições (ex.: Série A + estadual). Reservas ficam listados sob o titular de cada vaga.
- **Time Sombra** — times sombra por liga ou combinados (`/time-sombra`)

**LAB** (estudo — `/lab`)

- **Elencos Prévios** — elencos de temporadas anteriores (2022–2025) (`/lab/elencos-previos`)
- **Saltos** — atletas que subiram de divisão ou foram ao exterior, com destino conferido no
  cache de perfis do Transfermarkt (`/{liga}/saltos`)
- **Valores** — precificação própria (`/{liga}/valores`), modelo v5 por atleta (ver abaixo)

Ligas: Série A–D do Brasileirão e Estaduais Nv1–Nv4 (site Brasil) e as ligas da
América Latina (site latam, rotas `/latam/elenco` e `/latam/time-sombra`).

## América Latina (`/latam/*`)

As ligas do [sada-latinoamerica](https://github.com/waltfilipe/sada-latinoamerica)
não são copiadas para cá: `lib/latamRemote.server.ts` busca as linhas
(`/api/search-rows?slim=1`) e o índice de clubes (`/api/club-index`) no site
latam, com cache de 6 h na borda. Escudos e logos das ligas também vêm de lá.
Origem: `NEXT_PUBLIC_SADA_LATAM_ORIGIN` (padrão `https://sada-latinoamerica.vercel.app`).
Liga nova no latam = entrada em `LATAM_LEAGUE_IDS`/`LATAM_SOURCE` (`lib/leagues.ts`).
O time sombra "Todas as competições" da América Latina usa o escopo `latam-todas`
(o `todas` é do Brasil); LAB (prévios, saltos, valores) é só do Brasil.

## Rodar

```bash
npm install
npm run dev        # desenvolvimento
npm run build      # build de produção
npm run typecheck  # tsc --noEmit
```

Deploy: Vercel (framework Next.js, `vercel.json` incluído). Os dados vivem em
`data/` (JSONs por liga/temporada) e são servidos pelas rotas `/api/*` e
páginas estáticas.

## Valor SADA (v5)

Um valor por **atleta**, não por competição: minutos de todas as competições do ano, nota
ponderada por minutos e divisão nacional do clube — o mesmo jogador vale o mesmo na Série A e
no estadual. Regressão ridge sobre ln(valor TM) com desempenho (nota, G+A/90), idade × divisão,
contrato, minutos de Série A em 2022–25, seleção, vinda do exterior, posição, perfil, G12
(inclusive dono do passe em empréstimos) e posição do clube na tabela. A página mostra a faixa
de 80% (resíduos da validação cruzada) e o efeito de cada grupo vs o atleta médio.

- Variáveis: `valorFeatures` em `lib/valores.server.ts`
- Coeficientes: `data/cross-season/valor-model.json`
- Recalibrar (com `npm run dev` rodando):

```bash
python3 scripts/calibrate_valor_v5.py http://localhost:3000/api/valores/features
```

O endpoint `/api/valores/features` só responde fora de produção. O script usa só a biblioteca
padrão do Python e grava as métricas de validação cruzada no próprio JSON.

## Mount nos apps SADA (`/elencos/*`)

O app roda com `basePath: "/elencos"` para ser montado no domínio de cada app
SADA (Brasileirão, Sulamérica, Europa…) via rewrite:

```ts
// next.config.ts do app scout
async rewrites() {
  return [{ source: "/elencos/:path*", destination: "https://sada-elencos.vercel.app/elencos/:path*" }];
}
```

## Sync do time sombra (nuvem)

O estado do time sombra é compartilhado entre os apps via
`GET/PUT /elencos/api/shadow/{scope}` (`scope` = id da liga, `todas`,
`estaduais`). Backend: Upstash Redis (REST, sem dependência extra).

**Ativar**: criar um store Upstash/Redis no projeto Vercel e definir:

- `KV_REST_API_URL`
- `KV_REST_API_TOKEN`

Sem as vars, o endpoint responde `enabled:false` e cada app cai no
`localStorage` local (degradação silenciosa).
