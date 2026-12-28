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
- **Big Board** — alvos de todas as ligas numa régua só, vistos por um clube das Séries A, B ou C (`/big-board`)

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

## Big Board (`/big-board`)

Escolha o time e veja os alvos no geral, por liga e por posição. Cada Série enxerga:

- **Série A**: Séries A, B e C + primeiras divisões sul-americanas
- **Série B**: Séries B e C + primeiras divisões sul-americanas + segundas de Argentina e Colômbia
- **Série C**: Séries B e C + segundas divisões sul-americanas

`python scripts/build_big_board.py` lê os clones de `sada-test` e `sada-latinoamerica` ao lado
deste e grava `public/big-board/board.json` (tela) e `data/big-board/ranks.json` nos outros dois
sites (colocação na ficha). Rode depois de rebuild de dados e publique os **três** repositórios.
Com o sada-test rodando local, `--sada-values http://localhost:3311` preenche o valor de quem não
tem Transfermarkt (marcado com `*`).

O **nível** é a nota SADA levada para a régua da Série A (6,70 = atleta médio da posição):
z da nota na liga/ano/posição, 2024–26 ponderado por minutos (0,7 por ano), mais a força da liga,
encolhido para a média da liga (900 min). Só atletas com 600+ min em 2026; goleiros não têm nota.

**Força da liga = 75% ponte + 25% mercado.** Ponte: 2,2 mil atletas que jogaram em 2+ ligas (efeito
fixo por atleta). Mercado: valor mediano. O peso de 25% é escolha, não estimativa: prevendo a nota
de 2026 de quem mudou de liga, sem ajuste erra 0,92 desvio, só ponte 0,96, com 25% de mercado 1,03
(correlações 0,33 / 0,35 / 0,32). Esse teste só vê quem mudou E jogou 600+ min, por isso favorece
desconto pequeno. O contraponto são os minutos: de quem está na Série A no ano seguinte, viram
regulares (1.200+ min) 61% dos que já estavam nela, 43% dos vindos da B e 20% dos vindos de Colômbia
e Uruguai (10 e 15 casos). Ligas com menos de 200 atletas de ponte aparecem como "ajuste incerto".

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
