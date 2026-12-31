import type { BoardData, BoardPlayer, BoardRole, BoardScope } from "./bigBoard";

/**
 * Prioridade = nível + raridade + idade + custo + hierarquia, tudo na escala do nível.
 * Os pesos de cada objetivo são escolha da comissão (ver README).
 */
export type BoardGoal = "agora" | "equilibrio" | "revenda";

export const GOALS: Record<BoardGoal, { label: string; note: string; rarity: number; years: number; resale: number; resaleCap: number; cost: number }> = {
  agora: { label: "Ganhar agora", note: "conta o próximo ano, com o custo pesando pouco", rarity: 0.5, years: 1, resale: 0, resaleCap: 0, cost: 0.02 },
  equilibrio: { label: "Equilíbrio", note: "olha os próximos 3 anos e parte da mudança no valor de revenda", rarity: 0.5, years: 3, resale: 0.04, resaleCap: 1.5, cost: 0.04 },
  revenda: { label: "Revenda", note: "olha os próximos 4 anos e dá muito peso à mudança no valor: veterano cai, jovem sobe", rarity: 0.35, years: 4, resale: 0.3, resaleCap: Infinity, cost: 0.05 },
};

export const PROFILE_LABEL: Record<string, string> = {
  construtor: "Construtor", defensivo: "Defensivo", ofensivo: "Ofensivo", boxtobox: "Box-to-box", contencao: "Contenção",
  combativo: "Combativo", defensor_area: "Defensor de Área", driblador: "Driblador", meia_ponta: "Meia Ponta",
  ruptura: "Ruptura", alvo: "Alvo", finalizador: "Finalizador", movel: "Móvel",
};

/** Mudança média do nível até o ano seguinte, por idade (7.947 pares de temporadas 2022–26, suavizada). */
const AGE_DRIFT: [number, number][] = [
  [18, 0.063], [20, 0.048], [22, 0.032], [24, 0.016], [26, 0.003], [28, -0.006],
  [30, -0.027], [32, -0.045], [34, -0.052], [36, -0.058], [40, -0.06],
];
/** Reposição: média em volta do 30º da posição e do 15º do perfil. */
const ROLE_SPARE = 30;
const PROFILE_SPARE = 15;
/** Nível a partir do qual o atleta conta como "bom" na tela de raridade. */
export const GOOD_LEVEL = 6.8;
export const SIMILAR_GAP = 0.1;
/** Diferença de preço abaixo disto não pesa na decisão do clube. */
export const PRICE_FLOOR: Record<BoardScope, number> = { "serie-a": 2e6, "serie-b": 5e5, "serie-c": 2e5 };
const COST_CAP = 1.5;

export type Priority = {
  total: number;
  rarity: number;
  age: number;
  cost: number;
  career: number;
  /** valor esperado (€) para nível, idade e posição */
  expected: number | null;
  /** atletas do mesmo perfil com nível igual ou até 0,10 menor (no perfil mais escasso que ele cobre) */
  similar: number;
};

export type ProfileSupply = { role: BoardRole; profile: string; players: BoardPlayer[]; good: number; drop: number };

export type Supply = { scope: BoardScope; roles: Map<BoardRole, number>; profiles: Map<string, { spare: number; levels: number[] }>; list: ProfileSupply[] };

const clamp = (value: number, cap: number) => Math.max(-cap, Math.min(cap, value));
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
/** Níveis em ordem decrescente → média de 7 em volta da k-ésima colocação. */
const around = (levels: number[], k: number) =>
  levels.length >= k - 3 ? mean(levels.slice(k - 4, k + 3)) : levels[levels.length - 1];

export const coversOf = (player: BoardPlayer) => Object.entries(player.cv ?? {});

function drift(age: number): number {
  if (age <= AGE_DRIFT[0][0]) return AGE_DRIFT[0][1];
  for (let i = 1; i < AGE_DRIFT.length; i++) {
    const [to, end] = AGE_DRIFT[i];
    if (age > to) continue;
    const [from, start] = AGE_DRIFT[i - 1];
    return start + ((end - start) * (age - from)) / (to - from);
  }
  return AGE_DRIFT[AGE_DRIFT.length - 1][1];
}

function lnExpected(model: BoardData["value_model"], level: number, age: number, role: BoardRole): number {
  const c = model.coef;
  const d = level - 6.7;
  const a = age - 26;
  const index = model.roles.indexOf(role);
  return c[0] + c[1] * d + c[2] * d * d + c[3] * a + c[4] * a * a + (index > 0 ? c[4 + index] : 0);
}

/** Oferta do board por posição e perfil. `players` vem ordenado por nível. */
export function boardSupply(players: BoardPlayer[], scope: BoardScope): Supply {
  const roles = new Map<BoardRole, number[]>();
  const profiles = new Map<string, BoardPlayer[]>();
  const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => map.set(key, map.get(key) ?? []).get(key)!.push(value);
  for (const player of players) {
    push(roles, player.ro, player.s);
    for (const [profile] of coversOf(player)) push(profiles, `${player.ro}|${profile}`, player);
  }
  const list: ProfileSupply[] = [];
  const spare = new Map<string, { spare: number; levels: number[] }>();
  for (const [key, group] of profiles) {
    const levels = group.map((player) => player.s);
    const [role, profile] = key.split("|") as [BoardRole, string];
    const value = around(levels, PROFILE_SPARE);
    spare.set(key, { spare: value, levels });
    list.push({ role, profile, players: group, good: levels.filter((level) => level >= GOOD_LEVEL).length, drop: levels[0] - value });
  }
  return { scope, roles: new Map([...roles].map(([role, levels]) => [role, around(levels, ROLE_SPARE)])), profiles: spare, list };
}

export function priorityOf(data: BoardData, supply: Supply, goal: BoardGoal, career: boolean, player: BoardPlayer): Priority {
  const mode = GOALS[goal];
  const covers = coversOf(player).map(([profile, share]) => ({ share, ...supply.profiles.get(`${player.ro}|${profile}`)! }));
  const byRole = Math.max(0, player.s - supply.roles.get(player.ro)!);
  const spare = covers.reduce((sum, item) => sum + item.share * item.spare, 0);
  const rarity = mode.rarity * (covers.length ? (byRole + 2 * Math.max(0, player.s - spare)) / 3 : byRole);

  let age = 0;
  let cost = 0;
  let expected: number | null = null;
  if (player.b) {
    const years = Number(data.season) - player.b;
    let ahead = 0;
    let sum = 0;
    let inThree = 0;
    for (let i = 0; i < Math.max(mode.years, 3); i++) {
      ahead += drift(years + i);
      if (i < mode.years) sum += ahead;
      if (i < 3) inThree = ahead;
    }
    const now = lnExpected(data.value_model, player.s, years, player.ro);
    const later = lnExpected(data.value_model, player.s + inThree, years + 3, player.ro);
    age = sum / mode.years + mode.resale * clamp(later - now, mode.resaleCap);
    expected = Math.exp(now);
    if (player.v && !player.ve) {
      const floor = PRICE_FLOOR[supply.scope];
      cost = -mode.cost * clamp(Math.log(Math.max(floor, player.v)) - Math.log(Math.max(floor, expected)), COST_CAP);
    }
  }
  const bonus = career ? (player.h ?? 0) : 0;
  const similar = covers.length
    ? Math.min(...covers.map((item) => item.levels.filter((level) => level >= player.s - SIMILAR_GAP).length - 1))
    : 0;
  return { total: player.s + rarity + age + cost + bonus, rarity, age, cost, career: bonus, expected, similar };
}
