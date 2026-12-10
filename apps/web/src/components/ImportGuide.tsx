import { useState } from "react";
import { download } from "../download";
import { conversionPrompt, exampleProposals, proposalSchema } from "../import-guide";

/** Self-contained help panel: place it next to the JSON import action. */
export function ImportGuide() {
  const [copied, setCopied] = useState("");
  const saveJson = (name: string, value: unknown) => download(name, JSON.stringify(value, null, 2), "application/json;charset=utf-8");
  return <section aria-labelledby="import-guide-title" className="import-guide">
    <h2 id="import-guide-title">Importar horarios con JSON</h2>
    <p>Puede importar una propuesta, una lista de propuestas o un objeto con <code>proposals</code>. También puede exportar un horario existente para usarlo como plantilla.</p>
    <div className="actions">
      <button type="button" onClick={() => saveJson("esquema-horarios.json", proposalSchema)}>Descargar esquema JSON</button>{" "}
      <button type="button" onClick={() => saveJson("ejemplos-horarios.json", exampleProposals)}>Descargar ejemplos</button>
    </div>
    <p>El esquema describe el formato. Al importar, la aplicación también comprueba las referencias a grupos, las fechas y otras relaciones entre campos. Los ejemplos ilustran el formato; no son recomendaciones de turnos.</p>
    <h3>Códigos y fechas</h3>
    <p><strong>D</strong>: turno diurno que empieza ese día. <strong>N</strong>: nocturno que empieza ese día. <strong>A</strong>: administrativo. <strong>L</strong>: libre. <strong>O</strong>: sin turno nuevo, pero con horas del nocturno anterior. L y O se calculan a partir de las horas trabajadas.</p>
    <p>Una semana tiene siete letras de lunes a domingo. <code>startDate</code> debe ser un lunes en formato <code>AAAA-MM-DD</code>. No mueva el inicio de un turno nocturno al día siguiente.</p>
    <h3>Formas admitidas</h3>
    <ul>
      <li><strong>Patrón semanal:</strong> <code>rows</code> contiene una semana por puesto rotativo. Los grupos avanzan por las filas; <code>admin</code> describe el grupo administrativo y sus cambios.</li>
      <li><strong>Línea:</strong> <code>line.weeks</code> es el ciclo compartido y <code>line.offsets</code> indica la posición inicial de cada grupo. Use <code>rows: []</code>.</li>
      <li><strong>Fechas concretas:</strong> con <code>rows: []</code>, <code>admin.enabled: false</code> y <code>explicit</code>, indique cada inicio de turno con fecha, grupo y código. Este formato no inventa repeticiones fuera de los datos. Las fechas sin entrada se tratan como sin inicio de turno.</li>
    </ul>
    <p>Si el primer día contiene el final de un turno nocturno anterior, incluya su inicio y use <code>analysisFrom</code> para señalar el primer día real. <code>overrides</code> permite registrar excepciones y prevalece sobre <code>explicit</code>. Hay una sola definición de hora y duración por código; no todos los horarios se pueden representar fielmente.</p>
    <h3>Instrucciones para convertir con un agente</h3>
    <p>Copie estas instrucciones, adjunte el horario y comparta los ejemplos o el esquema con el agente. Revise el resultado antes de importarlo.</p>
    <button type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(conversionPrompt); setCopied("Instrucciones copiadas."); }
      catch { setCopied("No se pudo copiar automáticamente. Seleccione el texto y cópielo manualmente."); }
    }}>Copiar instrucciones</button>
    <span role="status"> {copied}</span>
    <details><summary>Ver instrucciones completas</summary>
      <textarea readOnly aria-label="Instrucciones para el agente" value={conversionPrompt} rows={14} style={{ width: "100%", boxSizing: "border-box" }} />
    </details>
  </section>;
}
