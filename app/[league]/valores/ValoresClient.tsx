"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ScoutTopbar } from "@/components/ScoutTopbar";
import { SCOUT_APP_URL } from "@/lib/paths";
import { LEAGUES, type LeagueId } from "@/lib/leagues";
import {
  VALOR_GROUPS,
  VALOR_GROUP_LABEL,
  formatEur,
  type ValorPlayer,
  type ValorSide,
  type ValorSummary,
} from "@/lib/valores";

const LEAGUE_NAME = new Map(LEAGUES.map((league) => [league.id, league.name]));

type SideFilter = "todos" | ValorSide;
type SortKey =
  | "name"
  | "position"
  | "age"
  | "rating"
  | "minutes"
  | "contract"
  | "caps"
  | "tm"
  | "sada"
  | "ratio"
  | "resale";

const SIDE_META: Record<ValorSide, { label: string; hint: string }> = {
  acima: { label: "Acima do valor", hint: "produção acima do que o mercado paga" },
  neutro: { label: "Em linha", hint: "preço de mercado condiz com a produção" },
  abaixo: { label: "Abaixo do valor", hint: "preço TM carrega prêmio de reputação/potencial" },
  sem_tm: { label: "Sem valor TM", hint: "estimativa SADA preenche o mercado" },
};

const SORT_DIR_DEFAULT: Record<SortKey, 1 | -1> = {
  name: 1,
  position: 1,
  age: 1,
  rating: -1,
  minutes: -1,
  contract: -1,
  caps: -1,
  tm: -1,
  sada: -1,
  ratio: -1,
  resale: -1,
};

function sortValue(player: ValorPlayer, key: SortKey): string | number {
  switch (key) {
    case "name":
      return player.name.toLowerCase();
    case "position":
      return player.position;
    case "age":
      return player.age ?? 999;
    case "rating":
      return player.rating;
    case "minutes":
      return player.minutes;
    case "contract":
      return player.contractYears ?? -1;
    case "caps":
      return player.caps ?? -1;
    case "tm":
      return player.marketValueEur ?? -1;
    case "sada":
      return player.sadaValue;
    case "ratio":
      return player.ratio ?? -1;
    case "resale":
      return player.resaleScore ?? -1;
  }
}

const SIDE_SHORT: Record<ValorSide, string> = {
  acima: "Acima",
  neutro: "Em linha",
  abaixo: "Abaixo",
  sem_tm: "Sem TM",
};

/** Multiplicador em linguagem simples: +66% / −40% / ×2,4. */
function effectLabel(multiplier: number): string {
  if (multiplier >= 2) return `×${multiplier.toFixed(1).replace(".", ",")}`;
  const pct = Math.round((multiplier - 1) * 100);
  return pct >= 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}

const MAX_BAR_LOG = Math.log(3);

function marketVerdict(player: ValorPlayer): string {
  if (player.marketValueEur == null || player.ratio == null) {
    return "Sem valor no Transfermarkt — o Valor SADA serve de referência de mercado.";
  }
  const ratio = player.ratio.toFixed(1).replace(".", ",");
  if (player.side === "acima") {
    return `O modelo vê ${ratio}× o valor TM: o perfil e a produção valem mais do que o mercado registra — possível barganha.`;
  }
  if (player.side === "abaixo") {
    return `O TM vale ${(1 / player.ratio).toFixed(1).replace(".", ",")}× o modelo: o preço carrega reputação, potencial ou contexto que os dados não captam.`;
  }
  return `Valor TM dentro da faixa esperada (${ratio}× do modelo): o preço condiz com o perfil.`;
}

/** Explicação do valor: atleta médio da base → efeito de cada grupo → Valor SADA. */
function ValorExplain({ player, baseValue }: { player: ValorPlayer; baseValue: number }) {
  const steps = VALOR_GROUPS.map((group) => ({
    group,
    label: VALOR_GROUP_LABEL[group],
    reason: player.reasons[group],
    log: player.factors[group],
  })).sort((a, b) => Math.abs(b.log) - Math.abs(a.log));
  const major = steps.filter((step) => Math.abs(step.log) >= Math.log(1.03));
  const minor = steps.filter((step) => Math.abs(step.log) < Math.log(1.03));
  const minorLog = minor.reduce((sum, step) => sum + step.log, 0);
  let running = baseValue;

  return (
    <div className="valores-explain">
      <section className="valores-explain-main">
        <header className="valores-explain-head">
          <h4>
            Por que <strong>{formatEur(player.sadaValue)}</strong>?
          </h4>
          <p>
            Partimos do atleta médio da base e aplicamos o efeito de cada característica, da mais
            forte para a mais fraca.
          </p>
        </header>
        <ol className="valores-steps">
          <li className="valores-step valores-step-start">
            <span className="valores-step-label">Atleta médio da base</span>
            <span className="valores-step-reason">ponto de partida do modelo</span>
            <span className="valores-step-bar" aria-hidden />
            <span className="valores-step-effect" />
            <span className="valores-step-total">{formatEur(baseValue)}</span>
          </li>
          {major.map((step) => {
            running *= Math.exp(step.log);
            const width = Math.min(1, Math.abs(step.log) / MAX_BAR_LOG) * 50;
            const up = step.log > 0;
            return (
              <li key={step.group} className={`valores-step ${up ? "up" : "down"}`}>
                <span className="valores-step-label">{step.label}</span>
                <span className="valores-step-reason">{step.reason}</span>
                <span className="valores-step-bar" aria-hidden>
                  <i style={up ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }} />
                </span>
                <span className="valores-step-effect">{effectLabel(Math.exp(step.log))}</span>
                <span className="valores-step-total">{formatEur(running)}</span>
              </li>
            );
          })}
          {minor.length ? (
            <li className="valores-step valores-step-minor">
              <span className="valores-step-label">Outros</span>
              <span className="valores-step-reason">
                {minor.map((step) => step.label).join(", ")} — efeito pequeno
              </span>
              <span className="valores-step-bar" aria-hidden />
              <span className="valores-step-effect">{effectLabel(Math.exp(minorLog))}</span>
              <span className="valores-step-total">{formatEur((running *= Math.exp(minorLog)))}</span>
            </li>
          ) : null}
          <li className="valores-step valores-step-end">
            <span className="valores-step-label">Valor SADA</span>
            <span className="valores-step-reason">
              80% dos atletas parecidos ficam entre {formatEur(player.sadaLow)} e{" "}
              {formatEur(player.sadaHigh)}
            </span>
            <span className="valores-step-bar" aria-hidden />
            <span className="valores-step-effect" />
            <span className="valores-step-total">{formatEur(player.sadaValue)}</span>
          </li>
        </ol>
      </section>

      <aside className="valores-explain-side">
        <div className={`valores-market valores-market-${player.side}`}>
          <span className="valores-market-title">Mercado</span>
          <div className="valores-market-values">
            <div>
              <small>Transfermarkt</small>
              <strong>{formatEur(player.marketValueEur)}</strong>
            </div>
            <div>
              <small>SADA</small>
              <strong>{formatEur(player.sadaValue)}</strong>
            </div>
          </div>
          <p>{marketVerdict(player)}</p>
        </div>
        <dl className="valores-facts">
          <div>
            <dt>Ano</dt>
            <dd>
              {player.competitions
                .map((c) => `${LEAGUE_NAME.get(c.league) ?? c.league} ${minutesK(c.minutes)}`)
                .join(" + ")}
            </dd>
          </div>
          <div>
            <dt>Contrato</dt>
            <dd>{player.contractUntil ? `até ${player.contractUntil}` : "não registrado"}</dd>
          </div>
          {player.loanOwner ? (
            <div>
              <dt>Empréstimo</dt>
              <dd>do {player.loanOwner}</dd>
            </div>
          ) : null}
          {player.resaleScore != null ? (
            <div>
              <dt>Revenda</dt>
              <dd>{player.resaleScore}% de chance de salto na próxima temporada</dd>
            </div>
          ) : null}
        </dl>
      </aside>
    </div>
  );
}

function minutesK(minutes: number): string {
  return `${(minutes / 1000).toFixed(1).replace(".", ",")}k`;
}

const NATIONAL_LEAGUES: LeagueId[] = ["serie-a", "serie-b", "serie-c", "serie-d"];

/**
 * Perfil do atleta no SADA Scout (sada-test). Liga nacional da página ou,
 * em estaduais, a série nacional que o atleta jogou no ano. Nome, nascimento
 * e clube vão junto: o sada-test cai neles quando o id da linha difere.
 */
function profileHref(p: ValorPlayer, leagueId: LeagueId): string | null {
  if (!p.positionFamily) return null;
  const league = NATIONAL_LEAGUES.includes(leagueId)
    ? leagueId
    : p.competitions.find((c) => NATIONAL_LEAGUES.includes(c.league))?.league;
  if (!league) return null;
  const params = new URLSearchParams({ atleta_nome: p.name });
  if (league === leagueId) params.set("atleta", p.playerId);
  if (p.age != null) params.set("atleta_nasc", String(2026 - p.age));
  params.set("atleta_clube", p.club);
  return `${SCOUT_APP_URL}/${league}/posicao/${p.positionFamily}?${params.toString()}`;
}

export function ValoresClient({
  leagueId,
  leagueName,
  players,
  summary,
}: {
  leagueId: LeagueId;
  leagueName: string;
  players: ValorPlayer[];
  summary: ValorSummary;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState("todas");
  const [profile, setProfile] = useState("todos");
  const [side, setSide] = useState<SideFilter>("todos");
  const [sortKey, setSortKey] = useState<SortKey>("sada");
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [open, setOpen] = useState<string | null>(null);

  const positions = useMemo(
    () => [...new Set(players.map((p) => p.position))].sort(),
    [players],
  );
  const profiles = useMemo(
    () =>
      [
        ...new Set(
          players
            .filter((p) => position === "todas" || p.position === position)
            .map((p) => p.profile)
            .filter((s): s is string => Boolean(s)),
        ),
      ].sort(),
    [players, position],
  );

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((dir) => (dir === 1 ? -1 : 1));
    } else {
      setSortKey(key);
      setSortDir(SORT_DIR_DEFAULT[key]);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return players
      .filter(
        (p) =>
          (!q || p.name.toLowerCase().includes(q) || p.club.toLowerCase().includes(q)) &&
          (position === "todas" || p.position === position) &&
          (profile === "todos" || p.profile === profile) &&
          (side === "todos" || p.side === side),
      )
      .sort((a, b) => {
        const va = sortValue(a, sortKey);
        const vb = sortValue(b, sortKey);
        const cmp =
          typeof va === "string"
            ? va.localeCompare(vb as string, "pt-BR")
            : va - (vb as number);
        return cmp * sortDir;
      });
  }, [players, query, position, profile, side, sortKey, sortDir]);

  function th(key: SortKey, label: string, numeric = true) {
    const active = sortKey === key;
    return (
      <th
        className={`valores-th ${numeric ? "num" : ""} ${active ? "sorted" : ""}`}
        onClick={() => toggleSort(key)}
        aria-sort={active ? (sortDir === 1 ? "ascending" : "descending") : undefined}
      >
        {label}
        <span className="valores-sort-arrow">{active ? (sortDir === 1 ? "▲" : "▼") : "↕"}</span>
      </th>
    );
  }

  return (
    <div className="scout-root profile-page">
      <ScoutTopbar active="valores" />

      <div className="saltos-page valores-page">
        <header className="saltos-hero">
          <span className="saltos-eyebrow">{leagueName} · temporada 2026</span>
          <h1>Valores SADA</h1>
          <p>
            Modelo v5 espelho de mercado, um valor por atleta: o ano inteiro conta (minutos de
            todas as competições, nota ponderada) e a divisão vem do clube — o mesmo atleta vale
            o mesmo no estadual e na série nacional. Entram desempenho, idade × divisão,
            contrato, carreira na Série A, seleção, posição, perfil e clube. O valor
            Transfermarkt é a régua de comparação; a faixa abaixo do Valor SADA cobre 80% dos
            casos. A coluna Revenda estima a chance de subir de divisão ou ir ao exterior.
          </p>
        </header>

        <div className="valores-strip">
          <span>
            <strong>{summary.total}</strong> atletas
          </span>
          <span>
            <strong>{summary.comTm}</strong> com valor TM
          </span>
          <span className="valores-strip-acima">
            <strong>{summary.acima}</strong> acima do valor
          </span>
          <span className="valores-strip-abaixo">
            <strong>{summary.abaixo}</strong> abaixo do valor
          </span>
          <span>
            mediana <strong>{formatEur(summary.medianSada)}</strong>
          </span>
        </div>

        <div className="saltos-filters valores-filters">
          <label className="saltos-filter valores-filter-search">
            <span>Buscar</span>
            <input
              type="search"
              placeholder="Nome ou clube…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="saltos-filter saltos-filter-select">
            <span>Série</span>
            <select value={leagueId} onChange={(e) => router.push(`/${e.target.value}/valores`)}>
              {LEAGUES.map((league) => (
                <option key={league.id} value={league.id}>
                  {league.name}
                </option>
              ))}
            </select>
          </label>
          <label className="saltos-filter saltos-filter-select">
            <span>Posição</span>
            <select
              value={position}
              onChange={(e) => {
                setPosition(e.target.value);
                setProfile("todos");
              }}
            >
              <option value="todas">Todas</option>
              {positions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="saltos-filter saltos-filter-select">
            <span>Perfil</span>
            <select value={profile} onChange={(e) => setProfile(e.target.value)}>
              <option value="todos">Todos</option>
              {profiles.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <div className="saltos-filter saltos-filter-dest">
            <span>Mercado</span>
            <div className="saltos-seg">
              {(
                [
                  ["todos", "Todos"],
                  ["acima", "Acima"],
                  ["abaixo", "Abaixo"],
                  ["sem_tm", "Sem TM"],
                ] as [SideFilter, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={side === value ? "active" : ""}
                  onClick={() => setSide(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <span className="saltos-count">{filtered.length} atletas</span>
        </div>

        <div className="valores-table-wrap">
          <table className="valores-table">
            <thead>
              <tr>
                {th("name", "Atleta", false)}
                {th("position", "Posição", false)}
                {th("age", "Idade")}
                {th("rating", "Rating")}
                {th("minutes", "Min")}
                {th("contract", "Contrato")}
                {th("caps", "Seleção")}
                {th("tm", "Valor TM")}
                <th
                  className={`valores-th num valores-sada-col ${sortKey === "sada" ? "sorted" : ""}`}
                  onClick={() => toggleSort("sada")}
                  aria-sort={sortKey === "sada" ? (sortDir === 1 ? "ascending" : "descending") : undefined}
                >
                  Valor SADA
                  <span className="valores-sort-arrow">
                    {sortKey === "sada" ? (sortDir === 1 ? "▲" : "▼") : "↕"}
                  </span>
                </th>
                {th("ratio", "Mercado")}
                {th("resale", "Revenda")}
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const isOpen = open === p.playerId;
                return [
                  <tr
                    key={p.playerId}
                    className={`valores-row ${isOpen ? "open" : ""}`}
                    onClick={() => setOpen(isOpen ? null : p.playerId)}
                  >
                    <td>
                      <div className="valores-ath">
                        {p.photo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.photo} alt="" className="valores-photo" loading="lazy" />
                        ) : (
                          <div className="valores-photo valores-photo-empty" aria-hidden>
                            <i className="fa-solid fa-user" />
                          </div>
                        )}
                        <div>
                          {profileHref(p, leagueId) ? (
                            <a
                              className="valores-name-link"
                              href={profileHref(p, leagueId)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir perfil no SADA Scout"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <strong>{p.name}</strong>
                              <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
                                <path d="M6 3H3v10h10v-3M9 3h4v4M13 3 7 9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </a>
                          ) : (
                            <strong>{p.name}</strong>
                          )}
                          <span className="valores-club">{p.club}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="valores-pos">
                        {p.position}
                        {p.profile ? <em>{p.profile}</em> : null}
                      </span>
                    </td>
                    <td className="num">{p.age ?? "—"}</td>
                    <td className="num">{p.rating.toFixed(1)}</td>
                    <td className="num" title={p.competitions.length > 1 ? "Minutos do ano em todas as competições" : undefined}>
                      {minutesK(p.minutes)}
                      {p.competitions.length > 1 ? <span className="valores-multi">+{p.competitions.length - 1}</span> : null}
                    </td>
                    <td className="num">
                      {p.contractYears != null
                        ? p.contractYears < 1
                          ? "<1 ano"
                          : `${p.contractYears.toFixed(1).replace(".", ",")}a`
                        : "—"}
                    </td>
                    <td className="num">
                      {p.caps != null && p.caps > 0 ? (
                        <span className="valores-caps" title={p.capsTeam ?? "Seleção"}>
                          {p.caps} caps
                        </span>
                      ) : p.exAbroad ? (
                        <span className="valores-abroad" title={`Veio de ${p.exAbroad}`}>
                          ex-Ext
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="num valores-tm">{formatEur(p.marketValueEur)}</td>
                    <td className="num valores-sada-col">
                      <strong>{formatEur(p.sadaValue)}</strong>
                      <span className="valores-range" title="Faixa de 80% da estimativa">
                        {formatEur(p.sadaLow)}–{formatEur(p.sadaHigh)}
                      </span>
                    </td>
                    <td className="num">
                      <span className={`valores-badge valores-badge-${p.side}`} title={SIDE_META[p.side].hint}>
                        {p.side === "acima" && p.ratio != null
                          ? `▲ ${p.ratio.toFixed(1)}×`
                          : p.side === "abaixo" && p.ratio != null
                            ? `▼ ${(1 / p.ratio).toFixed(1)}×`
                            : SIDE_SHORT[p.side]}
                      </span>
                    </td>
                    <td className="num">
                      {p.resaleScore != null ? (
                        <span
                          className={`valores-resale ${p.resaleScore >= 25 ? "hot" : p.resaleScore >= 15 ? "warm" : ""}`}
                          title="Probabilidade de subir de divisão ou ir ao exterior na próxima temporada (modelo treinado em saltos 2022–2024)"
                        >
                          {p.resaleScore}%
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>,
                  isOpen ? (
                    <tr key={`${p.playerId}-detail`} className="valores-detail-row">
                      <td colSpan={11}>
                        <ValorExplain player={p} baseValue={summary.baseValue} />
                      </td>
                    </tr>
                  ) : null,
                ];
              })}
            </tbody>
          </table>
          {filtered.length === 0 ? (
            <div className="scout-empty">Nenhum atleta com esses filtros.</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
