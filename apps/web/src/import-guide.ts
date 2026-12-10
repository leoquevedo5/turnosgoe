/** JSON Schema for the interchange formats accepted by proposalsFromJson. Cross-field references are
 * additionally checked by the importer, because JSON Schema cannot express all of them. */
export const proposalSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Horario de rotación",
  description: "Una propuesta, una lista de propuestas o un objeto con la propiedad proposals.",
  oneOf: [
    { $ref: "#/$defs/proposal" },
    { type: "array", minItems: 1, items: { $ref: "#/$defs/proposal" } },
    { type: "object", required: ["proposals"], properties: { proposals: { type: "array", minItems: 1, items: { $ref: "#/$defs/proposal" } } } },
  ],
  $defs: {
    date: { type: "string", format: "date", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    groups: { oneOf: [{ type: "string", pattern: "^[A-Za-z0-9]+$" }, { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", pattern: "^[A-Za-z0-9]$" } }] },
    week: { type: "string", pattern: "^[DNALO]{7}$" },
    lineWeek: { type: "string", pattern: "^(A|[DNALO]{7})$" },
    offsets: { type: "object", additionalProperties: { type: "integer" } },
    shift: { type: "object", required: ["start", "hours"], properties: { start: { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" }, hours: { type: "number", exclusiveMinimum: 0, maximum: 24 }, span: { type: "number", exclusiveMinimum: 0, maximum: 24 } } },
    entry: { type: "object", required: ["date", "group", "code"], properties: { date: { $ref: "#/$defs/date" }, group: { type: "string", pattern: "^[A-Za-z0-9]$" }, code: { enum: ["D", "N", "A", "L", "O"] } } },
    stints: { oneOf: [
      { type: "object", required: ["type", "first", "length"], properties: { type: { const: "fixed" }, first: { type: "integer", minimum: 1 }, length: { type: "integer", minimum: 1 } } },
      { type: "object", required: ["type", "lengths"], properties: { type: { enum: ["list", "periodic"] }, lengths: { type: "array", minItems: 1, items: { type: "integer", minimum: 1 } } } },
      { type: "object", required: ["type", "day"], properties: { type: { const: "monthly" }, day: { type: "integer", minimum: 1, maximum: 31 }, everyMonths: { type: "integer", minimum: 1 }, first: { $ref: "#/$defs/date" } } },
      { type: "object", required: ["type", "dates"], properties: { type: { const: "dates" }, dates: { type: "array", items: { $ref: "#/$defs/date" } } } },
    ] },
    admin: { type: "object", required: ["enabled"], properties: { enabled: { type: "boolean" }, embedded: { type: "boolean" }, order: { type: "string" }, handover: { enum: ["skipMondayAfterNight", "returningCoversSunday"] }, stints: { $ref: "#/$defs/stints" } } },
    line: { type: "object", required: ["weeks"], properties: { weeks: { type: "array", minItems: 1, items: { $ref: "#/$defs/lineWeek" } }, offsets: { $ref: "#/$defs/offsets" }, stintLength: { type: "integer", minimum: 1 } } },
    adjustment: { type: "object", required: ["year", "delta", "monday", "codes"], properties: { year: { type: "integer" }, delta: { type: "integer" }, monday: { $ref: "#/$defs/date" }, codes: { type: "object", additionalProperties: { $ref: "#/$defs/week" } } } },
    proposal: {
      type: "object",
      required: ["groups"],
      anyOf: [{ required: ["rows", "admin"] }, { required: ["line"], properties: { line: { type: "array", minItems: 1, items: { $ref: "#/$defs/lineWeek" } } } }],
      properties: {
        id: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 }, status: { enum: ["recommended", "backup", "draft"] }, notes: { type: "string" },
        groups: { $ref: "#/$defs/groups" }, rows: { type: "array", items: { $ref: "#/$defs/week" } }, startDate: { $ref: "#/$defs/date" }, analysisFrom: { $ref: "#/$defs/date" },
        initialAdmin: { type: "string" }, initialSlots: { $ref: "#/$defs/offsets" }, admin: { $ref: "#/$defs/admin" },
        line: { oneOf: [{ $ref: "#/$defs/line" }, { type: "array", minItems: 1, items: { $ref: "#/$defs/lineWeek" } }] },
        adminOrder: { type: "string" }, stintWeeks: { type: "integer", minimum: 1 }, stintLength: { type: "integer", minimum: 1 }, groupStartWeek: { $ref: "#/$defs/offsets" }, offsets: { $ref: "#/$defs/offsets" },
        shiftTypes: { type: "object", properties: { D: { $ref: "#/$defs/shift" }, N: { $ref: "#/$defs/shift" }, A: { $ref: "#/$defs/shift" } }, additionalProperties: false },
        explicit: { type: "array", items: { $ref: "#/$defs/entry" } }, overrides: { type: "array", items: { $ref: "#/$defs/entry" } }, adjustments: { type: "array", items: { $ref: "#/$defs/adjustment" } },
      },
    },
  },
} as const;

export const exampleProposals = {
  proposals: [
    { id: "ejemplo-patron", name: "Ejemplo: patrón semanal", groups: "AB", rows: ["DDDDDDD", "NNNNNNN"], startDate: "2027-01-04", admin: { enabled: false } },
    { id: "ejemplo-linea", name: "Ejemplo: línea", groups: "AB", rows: [], startDate: "2027-01-04", admin: { enabled: false }, line: { weeks: ["DDDDDDD", "NNNNNNN"], offsets: { A: 0, B: 1 } } },
    { id: "ejemplo-fechado", name: "Ejemplo: horario con fechas", groups: "AB", rows: [], startDate: "2027-01-04", analysisFrom: "2027-01-04", admin: { enabled: false }, explicit: [{ date: "2027-01-04", group: "A", code: "D" }, { date: "2027-01-04", group: "B", code: "N" }] },
  ],
};

export const conversionPrompt = `Convierte el horario adjunto al formato JSON de la aplicación de turnos. Examina todas las tablas, fechas, horas, notas, rotaciones y excepciones. Conserva fielmente lo recibido: no corrijas incumplimientos ni inventes datos, posiciones, fechas o ciclos. Si falta información para una conversión fiel, pregunta; si el formato no puede representarlo, explica la limitación. Entrega un archivo JSON UTF-8 válido, sin comentarios ni cercos de Markdown, y explica fuera del archivo cualquier supuesto.

Usa un objeto por propuesta, una lista o {"proposals":[...]}. Cada objeto tiene id y name únicos, groups (por ejemplo "ABCDE"), rows y admin. Las semanas contienen exactamente siete códigos de lunes a domingo: D es turno diurno que INICIA ese día; N es nocturno que INICIA ese día; A es administrativo; L es libre; O es el día posterior a un nocturno sin turno nuevo. L y O se calculan según horas trabajadas; no traslades al día siguiente el inicio de un nocturno. startDate es el lunes inicial AAAA-MM-DD.

Elige la representación con evidencia:
1. Patrón semanal: rows contiene una semana por puesto rotativo. El puesto s usa rows[(semana+s) módulo número de filas]. Indica los grupos y, si corresponde, initialAdmin, initialSlots y admin: {"enabled":true,"order":"ABDEC","stints":{"type":"fixed","first":3,"length":3},"handover":"skipMondayAfterNight"}. También se admiten stints list, periodic, monthly y dates. No inventes el orden ni la asignación inicial.
2. Línea: solo si todos los grupos siguen el mismo ciclo conocido. Usa rows: [], admin y line: {"weeks":["DNOLLDN","OLLDNOL"],"offsets":{"A":0,"B":1}}. La semana de un grupo es weeks[(semana+offset) módulo longitud]. "A" como semana completa significa AAAAALL. Indica las posiciones iniciales conocidas.
3. Horario fechado sin ciclo probado: usa rows: [], admin: {"enabled":false} y explicit: [{"date":"2027-01-04","group":"A","code":"D"}]. Incluye cada inicio de turno suministrado y aclara el período; las fechas o grupos sin entrada se tratan como sin turno. No inventes repetición. Si el primer día incluye el final de una noche anterior, incluye el inicio del domingo anterior y establece analysisFrom al primer día real.

Los horarios por defecto son D 08:00 por 12 h, N 20:00 por 12 h y A 08:00 por 8 h contabilizadas y 9 h transcurridas. Si difieren, incluye shiftTypes, por ejemplo {"D":{"start":"08:00","hours":8},"N":{"start":"16:00","hours":16},"A":{"start":"08:00","hours":8,"span":9}}. Solo existe una definición horaria por código: si no basta para representar los datos, indícalo. Las excepciones conocidas pueden ponerse en overrides con la misma forma que explicit. Las excepciones prevalecen sobre explicit.

Antes de entregar, revisa fechas reales, que startDate sea lunes, los grupos, los códigos, las horas y los inicios nocturnos. No afirmes que cumple cobertura o leyes sin comprobarlo en la aplicación. Describe los datos faltantes y cualquier limitación de representación.`;
