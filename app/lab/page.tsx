import Link from "next/link";
import { ScoutTopbar } from "@/components/ScoutTopbar";

export const dynamic = "force-static";

const TOOLS = [
  {
    href: "/lab/big-board",
    icon: "fa-list-ol",
    kicker: "Alvos",
    title: "Big Board",
    text: "Atletas de todas as ligas numa lista só, por prioridade: nível, raridade, idade, custo e hierarquia, vistos pelo seu clube.",
  },
  {
    href: "/lab/elencos-previos",
    icon: "fa-clock-rotate-left",
    kicker: "Histórico",
    title: "Elencos Prévios",
    text: "O time mais usado de cada clube nas temporadas 2022–2026, com os atletas de hoje mais parecidos com cada titular.",
  },
  {
    href: "/saltos",
    icon: "fa-arrow-trend-up",
    kicker: "Trajetórias",
    title: "Saltos",
    text: "Quem subiu de divisão ou foi para o exterior — e o que os números diziam antes do salto.",
  },
  {
    href: "/valores",
    icon: "fa-tag",
    kicker: "Mercado",
    title: "Valores",
    text: "Precificação própria do SADA: espelho de mercado, contrato ponderado por minutos e potencial de revenda.",
  },
] as const;

export default function LabHome() {
  return (
    <div className="scout-root lab-page">
      <ScoutTopbar active="lab" />
      <main className="lab-main">
        <header className="lab-hero">
          <span className="lab-badge">
            <i className="fa-solid fa-flask" aria-hidden="true" /> LAB
          </span>
          <h1>Ambiente de estudo</h1>
          <p>
            Separado do elenco e do time sombra: aqui ficam as análises para comparar alvos, pesquisar o passado, entender
            trajetórias e calibrar valores — nada do que você faz no LAB altera o elenco salvo.
          </p>
        </header>
        <div className="lab-cards">
          {TOOLS.map((tool) => (
            <Link key={tool.href} href={tool.href} className="lab-card">
              <span className="lab-card-icon">
                <i className={`fa-solid ${tool.icon}`} aria-hidden="true" />
              </span>
              <span className="lab-card-kicker">{tool.kicker}</span>
              <strong>{tool.title}</strong>
              <p>{tool.text}</p>
              <span className="lab-card-go">
                Abrir <i className="fa-solid fa-arrow-right" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
