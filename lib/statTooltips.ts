/**
 * Tooltips ⓘ exibidos ao lado dos títulos de aspectos/stats.
 * Chave = label do aspecto (como vem nos dados) ou título exibido.
 */
export const STAT_TOOLTIPS: Record<string, string> = {
  "Saldo Defensivo":
    "Saldo entre o que o atleta faz de bom sem a bola e o que entrega ao adversário, com Erros Totais (quanto menos, melhor) ao lado. Selo só quando os dois ficam acima da média.",
  "Índice do Saldo":
    "Duelos vencidos, interceptações, rebatidas e chutes bloqueados/90 menos faltas e duelos perdidos/90 (sem contar duas vezes o duelo que virou falta), com ajuste por minutagem e z-scores com teto de ±3. Positivo = acima da média da posição; negativo = abaixo.",
  "Ações sem Bola/90":
    "Soma por 90 minutos de duelos defensivos vencidos, recuperações de bola, interceptações, rebatidas e chutes bloqueados.",
  Recuperações:
    "Bolas recuperadas por 90 minutos: posse retomada após disputa, segunda bola ou bola solta.",
  "Passes Criativos":
    "Soma de Passes em Profundidade/90 + Passes Inteligentes/90 (through balls e smart passes): bolas que quebram linhas e criam chances de finalização.",
};
