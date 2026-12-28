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

O **nível** não usa a nota SADA (ela mede volume e estilo: não conta gols, xG, assistências nem
passes-chave). `scripts/big_board_index.py` calcula um índice por posição:

1. Cada medida (`MEASURES`: por 90, % de acerto, GPS, constância) vira z contra a mesma liga, ano e
   posição (600+ min, limite ±2,5; meia só contra meia, ponta só contra ponta quando há 12+ de cada).
2. Cada função tem um peso por medida (`WEIGHTS`, soma 100). xKP, xPV, xP, conduções e constância vêm
   do mapa de ações (2026: Séries A e B, Argentina, Chile, Colômbia, Equador). Sem ele entra a
   equivalente do Wyscout (`fallback`); o que falta sai e as outras medidas ocupam o peso.
   GPS: Séries A e B, Argentina, Chile, Colômbia, Equador e Uruguai (lido dos `family-*.json`).
3. 2024–26 ponderado por minutos (cada ano para trás vale metade), mais a força da liga, encolhido
   para a média da liga (900 min). Nível = 6,7 + 0,3 × z. Goleiros ficam fora.

- **Constância** = % de jogos (45+ min, 8+ jogos) acima do jogo mediano da posição na liga, com o
  rendimento por jogo de `GAME_WEIGHTS`. A oscilação (desvio) não serve: quase não se repete entre
  metades da temporada (r 0,31, contra 0,58) e quem é bom oscila mais.
- **xPV entra por passe**, não por 90: por 90 ele é quase o número de passes (r 0,92–0,96). Passes
  progressivos e para o terço final têm peso próprio.
- **Nota SofaScore não entra** (decisão da comissão). Volume defensivo cru (cortes, bloqueios) também
  não: mede quanto o time é atacado.
- O CSV defensivo da Série A 2026 no sada-test para em 17/08 e o da B em 13/10; as recuperações vêm do
  mapa (temporada completa) e só "vezes driblado" ainda usa esse CSV.

Os pesos são escolha de futebol. Correlação com o valor de mercado (descontada a idade) dentro da
liga, índice × nota SADA: zagueiros 0,35 × 0,15, laterais 0,39 × 0,21, meio-campistas 0,33 × 0,15,
meias 0,28 × 0,14, pontas 0,34 × 0,22, atacantes 0,36 × 0,28. Leia como coerência, não como prova.

**Força da liga = 85% ponte + 15% mercado.** Ponte: 2,2 mil atletas que jogaram em 2+ ligas (efeito
fixo por atleta). Mercado: valor mediano. O peso de 15% é escolha. Prevendo o índice de 2026 de 1.137
atletas que mudaram de liga, só com dados até 2025: correlação 0,27 sem ajuste, 0,33 com a ponte, 0,35
com os 15% de mercado, mas o erro não cai (0,96 / 1,02 / 1,03 desvio). Ligas com menos de 200 atletas
de ponte aparecem como "ajuste incerto".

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
