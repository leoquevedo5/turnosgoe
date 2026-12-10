import { useState } from "react";
import { LEGAL_RULES, RETRIEVED, SOURCES, STATUS_LABEL, citeLabel, quote, type LegalStatus } from "../legal";

const ORDER: LegalStatus[] = ["differs", "reading", "notModelled", "matches"];

/** Plain text of the whole legal basis, for pasting into an email to a lawyer. */
function asText(): string {
  const lines: string[] = ["Turnos: fundamento legal del modelo de pagos", ""];
  for (const r of LEGAL_RULES) {
    lines.push(`## ${r.topic}  [${STATUS_LABEL[r.status].label}]`, `Modelo: ${r.model}`);
    if (r.note) lines.push(`Nota: ${r.note}`);
    for (const c of r.cites) {
      lines.push("", `${citeLabel(c)}:`);
      for (const p of quote(c)) lines.push(`  "${p}"`);
    }
    lines.push("");
  }
  lines.push("Fuentes (consultadas el " + RETRIEVED + "):");
  for (const s of Object.values(SOURCES)) lines.push(`- ${s.title}. ${s.detail} ${s.url}`);
  return lines.join("\n");
}

export function LegalBasis() {
  const [filter, setFilter] = useState<LegalStatus | "all">("all");
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const counts = Object.fromEntries(ORDER.map((s) => [s, LEGAL_RULES.filter((r) => r.status === s).length])) as Record<LegalStatus, number>;
  const rules = [...LEGAL_RULES].filter((r) => filter === "all" || r.status === filter).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asText());
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    setTimeout(() => setCopied(null), 3000);
  };

  return (
    <section className="card legal" aria-label="Fundamento legal">
      <div className="cmp-toolbar-inline">
        <h2>Fundamento legal: el texto de la ley</h2>
        <span style={{ flex: 1 }} />
        <button onClick={copy}>{copied === "ok" ? "Copiado" : copied === "fail" ? "No se pudo copiar" : "Copiar todo como texto"}</button>
      </div>
      <p className="muted">
        Cada parámetro legal del modelo de pago aparece junto al artículo del que proviene, citado literalmente. «[…]» indica párrafos omitidos.
        Los números entre paréntesis, como «(16)», pertenecen al texto publicado y señalan el decreto de reforma. Esto no es asesoría legal:
        consulta con un abogado laboralista los puntos marcados en rojo o amarillo.
      </p>
      <div className="seg seg-sm" role="group" aria-label="Mostrar">
        <button className={filter === "all" ? "on" : ""} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Todos ({LEGAL_RULES.length})</button>
        {ORDER.map((s) => (
          <button key={s} className={filter === s ? "on" : ""} aria-pressed={filter === s} onClick={() => setFilter(s)} disabled={!counts[s]}>
            {STATUS_LABEL[s].label} ({counts[s]})
          </button>
        ))}
      </div>

      <div className="legal-list">
        {rules.map((r) => (
          <article key={r.topic} className={`legal-rule ${r.status}`}>
            <header>
              <h3>{r.topic}</h3>
              <span className={`chip ${STATUS_LABEL[r.status].chip}`}>{STATUS_LABEL[r.status].label}</span>
            </header>
            <p><b>Modelo:</b> {r.model}</p>
            {r.note && <p className="legal-note">{r.note}</p>}
            {r.cites.map((c) => (
              <figure key={c.key} className="legal-quote">
                <blockquote lang="es" cite={SOURCES[c.source].url}>
                  {quote(c).map((p, i) => <p key={i} className={p === "[…]" ? "muted" : ""}>{p}</p>)}
                </blockquote>
                <figcaption>
                  — {citeLabel(c)}. <a href={SOURCES[c.source].url} target="_blank" rel="noreferrer">Fuente</a>
                </figcaption>
              </figure>
            ))}
          </article>
        ))}
      </div>

      <h3>Fuentes</h3>
      <ul className="legal-sources">
        {Object.values(SOURCES).map((s) => (
          <li key={s.id}>
            <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>. {s.detail}
          </li>
        ))}
      </ul>
      <p className="muted small">Consultado el {RETRIEVED}. El texto se copió de los PDF publicados mediante un programa. Comprueba si existen reformas posteriores antes de usarlo.</p>
    </section>
  );
}
