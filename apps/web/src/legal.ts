import { ARTICLES } from "./legal-text";

/**
 * Where every legal parameter of the pay model comes from, quoted verbatim (see `legal-text.ts`).
 * Not legal advice: it shows what the law says next to what the model does, so a labour lawyer can check the gap.
 */

export interface LegalSource {
  id: "ct" | "dl208" | "dl339";
  title: string;
  detail: string;
  url: string;
}

export const RETRIEVED = "2026-12-09";

export const SOURCES: Record<LegalSource["id"], LegalSource> = {
  ct: {
    id: "ct",
    title: "Código de Trabajo de El Salvador (D.L. No. 15, 23/06/1972; D.O. No. 142, Tomo 236, 31/07/1972)",
    detail:
      "Texto consolidado publicado por el Órgano Judicial (Centro de Documentación Judicial), con reformas hasta la n.º (30): D.L. n.º 669 del 23/09/2026, D.O. n.º 177, tomo 452, 24/09/2026. Comparado con la versión consolidada de 2009 de la Universidad de El Salvador: los artículos citados coinciden salvo el art. 198, reformado por D.L. n.º 399 (13/06/2013; D.O. n.º 125, tomo 400, 09/07/2013).",
    url: "https://www.jurisprudencia.gob.sv/DocumentosBoveda/D/2/1970-1979/1972/07/886E0.PDF",
  },
  dl208: {
    id: "dl208",
    title: "Decreto Legislativo No. 208 (28/11/2012): 17 de junio, Día del Padre",
    detail: "No forma parte del Código de Trabajo. Publicado por el Órgano Judicial.",
    url: "https://www.jurisprudencia.gob.sv/DocumentosBoveda/D/2/2010-2019/2012/12/9DCC7.PDF",
  },
  dl339: {
    id: "dl339",
    title: "Decreto Legislativo No. 339 (14/04/2016): 10 de mayo, Día de la Madre",
    detail: "No forma parte del Código de Trabajo. Extiende el asueto del 10 de mayo al sector privado y deroga el D.L. n.º 205 de 1983. Publicado por el Órgano Judicial.",
    url: "https://www.jurisprudencia.gob.sv/DocumentosBoveda/D/2/2010-2019/2016/04/B815C.PDF",
  },
};

export type LegalStatus = "matches" | "reading" | "differs" | "notModelled";

export const STATUS_LABEL: Record<LegalStatus, { label: string; chip: "pass" | "warn" | "fail" | "" }> = {
  matches: { label: "El modelo coincide con el texto", chip: "pass" },
  reading: { label: "Nuestra interpretación: el texto no lo resuelve", chip: "warn" },
  differs: { label: "El modelo difiere del texto", chip: "fail" },
  notModelled: { label: "No incluido en las cifras de pago", chip: "" },
};

export interface Citation {
  /** Key in ARTICLES, e.g. "161" or "DL208". */
  key: string;
  source: LegalSource["id"];
  /** Paragraph indexes to quote; omitted = the whole article. Skipped paragraphs show as […]. */
  paras?: number[];
}

export interface LegalRule {
  topic: string;
  /** What the model does, in plain words. */
  model: string;
  status: LegalStatus;
  /** Why the status is what it is, and what to ask the lawyer. */
  note?: string;
  cites: Citation[];
}

const ct = (key: string, paras?: number[]): Citation => ({ key, source: "ct", paras });

export const LEGAL_RULES: LegalRule[] = [
  {
    topic: "Horas diurnas y nocturnas",
    model: "Una hora entre las 19:00 y las 06:00 es nocturna; las demás son diurnas.",
    status: "matches",
    cites: [ct("161", [0, 1])],
  },
  {
    topic: "Jornada nocturna y duración ordinaria",
    model:
      "Una jornada con más de 4 horas nocturnas es nocturna. Sus primeras 7 horas son ordinarias (8 en jornada diurna); las siguientes son horas extra.",
    status: "matches",
    cites: [ct("161", [2])],
  },
  {
    topic: "Límites semanales: 44 h de día, 39 h de noche",
    model: "Las horas extra se calculan solo por jornada. Las horas que superan el límite semanal no se pagan como extra salvo que también excedan la jornada ordinaria diaria.",
    status: "notModelled",
    note:
      "El art. 142 (último párrafo) indica que las horas que exceden el límite semanal también son extra. Con turnos de 12 horas casi todo el exceso ya cuenta como extra diario, pero el efecto adicional no se calcula.",
    cites: [ct("161", [3]), ct("142", [15])],
  },
  {
    topic: "Recargo nocturno: 25%",
    model: "Una hora ordinaria nocturna se paga a 1.25 veces la hora base (el 25% es editable).",
    status: "matches",
    note: "La ley establece un mínimo («por lo menos»); un contrato puede pagar más.",
    cites: [ct("168")],
  },
  {
    topic: "Horas extra: 100%",
    model: "Una hora extra diurna se paga al doble de la hora base.",
    status: "matches",
    cites: [ct("169", [0])],
  },
  {
    topic: "Horas extra nocturnas: 225% (requiere revisión)",
    model: "Una hora extra nocturna se paga a 1 + 100% + 25% = 2.25 veces la hora base. Es editable; algunas planillas usan 2.5 veces.",
    status: "reading",
    note: "Los arts. 168 y 169 establecen recargos, pero no dicen cómo combinarlos en una hora extra nocturna. El 225% suma ambos recargos a la hora base; el 250% aplica el recargo de horas extra a una hora ya incrementada en 25%.",
    cites: [ct("168"), ct("169", [0])],
  },
  {
    topic: "Hora base: salario diario ÷ 8 de día, ÷ 7 de noche",
    model:
      "El salario diario es el salario mensual dividido entre los días del mes. La hora base es el salario diario ÷ 8 en jornada diurna y ÷ 7 en nocturna; los recargos de una jornada nocturna se calculan sobre la hora base nocturna. También puede elegirse el divisor 8 de la especificación.",
    status: "matches",
    note:
      "A) 2) y B) 2) indican esto para una persona con un solo tipo de jornada. Dos puntos por confirmar: (1) para grupos que rotan entre día y noche, el modelo usa el divisor de cada jornada; (2) el art. 168 calcula el recargo nocturno sobre el salario «para igual trabajo en horas diurnas», por lo que podría aplicarse a la hora base diurna (÷ 8) y no a la nocturna (÷ 7).",
    cites: [ct("142", [0, 1, 3, 10, 12]), ct("161", [2])],
  },
  {
    topic: "El salario mensual ya incluye descansos y festivos",
    model: "El salario mensual cubre las horas ordinarias, el descanso semanal y los festivos no trabajados; solo los recargos son adicionales.",
    status: "matches",
    cites: [ct("174", [1]), ct("191")],
  },
  {
    topic: "Días festivos legales",
    model:
      "11 días al año: 1 de enero; jueves, viernes y sábado santos; 1 y 10 de mayo; 17 de junio; 6 de agosto; 15 de septiembre; 2 de noviembre; 25 de diciembre. Opcionales: 3 y 5 de agosto (San Salvador).",
    status: "matches",
    note:
      "El 10 de mayo y el 17 de junio provienen de decretos separados. Fuera de San Salvador, el art. 190 agrega el día principal de la fiesta local; el modelo no lo incluye.",
    cites: [ct("190"), { key: "DL339", source: "dl339" }, { key: "DL208", source: "dl208" }],
  },
  {
    topic: "Trabajo en festivo: +100%",
    model: "Cada hora trabajada en un festivo agrega el 100% de su valor; una hora extra en festivo recibe el recargo sobre su tarifa de hora extra.",
    status: "matches",
    note: "Algunas planillas pagan 200% (el festivo trabajado además del descanso pagado); el recargo es editable.",
    cites: [ct("192"), ct("194")],
  },
  {
    topic: "Las horas extra deben ser ocasionales",
    model: "Cada turno de 12 horas tiene 4 horas extra de día o 5 de noche durante todo el año, y el modelo las paga. No verifica si esto está permitido.",
    status: "notModelled",
    note:
      "El art. 170 permite horas extra solo ocasionalmente. Para operaciones de 24 horas permite una sola hora extra permanente en la jornada nocturna, aprobada por el Director General de Trabajo. Un horario con 4–5 horas extra permanentes excede ese supuesto: consulta con un abogado y con la Dirección General de Trabajo.",
    cites: [ct("170")],
  },
  {
    topic: "Los descansos cuentan como tiempo de trabajo",
    model: "Los turnos de rotación cuentan completos, sin descontar almuerzo. Un día administrativo (08:00–17:00) cuenta como 8 horas.",
    status: "reading",
    note: "El art. 163 cuenta los descansos dentro de la jornada como trabajo efectivo. Contar el día administrativo como 8 h supone que el almuerzo queda fuera de la jornada; si queda dentro, serían 9 h.",
    cites: [ct("163"), ct("166", [0])],
  },
  {
    topic: "Día de descanso semanal",
    model: "No forma parte de las cifras de pago. Las verificaciones señalan semanas sin día libre (riesgo relacionado con los arts. 171–175).",
    status: "notModelled",
    note:
      "Las empresas de trabajo continuo pueden elegir el día de descanso (art. 173). Trabajar el día designado genera al menos un 50% adicional y un día compensatorio pagado (art. 175), que el modelo no calcula.",
    cites: [ct("171", [0]), ct("173"), ct("175")],
  },
  {
    topic: "Descanso entre jornadas: al menos 8 h",
    model: "No forma parte de las cifras de pago. Las verificaciones exigen 24 h después de una noche y en otros casos, con excepciones de 12–15 h que se pueden desactivar; todos superan las 8 h legales.",
    status: "matches",
    cites: [ct("167")],
  },
  {
    topic: "Aguinaldo: mínimo legal",
    model: "Compensación por prestaciones: se comparan los 30 días de la planilla con el mínimo legal de 15 días (19 o 21 según la antigüedad).",
    status: "matches",
    cites: [ct("196"), ct("198")],
  },
  {
    topic: "Vacaciones: 15 días + 30%",
    model: "Compensación por prestaciones: se comparan los 20 días adicionales de la planilla con el mínimo legal de 4.5 días (30% de 15 días).",
    status: "matches",
    cites: [ct("177")],
  },
];

/** The quoted paragraphs of a citation, with "[…]" where paragraphs are skipped. */
export function quote(c: Citation): string[] {
  const all = ARTICLES[c.key];
  if (!all) throw new Error(`Missing legal text for ${c.key}`);
  if (!c.paras) return all;
  const out: string[] = [];
  let prev = -1;
  for (const i of [...c.paras].sort((a, b) => a - b)) {
    if (i >= all.length) throw new Error(`Paragraph ${i} out of range for ${c.key}`);
    if (i !== prev + 1) out.push("[…]");
    out.push(all[i]);
    prev = i;
  }
  if (prev !== all.length - 1) out.push("[…]");
  return out;
}

export const citeLabel = (c: Citation) => (c.key.startsWith("DL") ? `D.L. No. ${c.key.slice(2)}, Art. 1` : `Código de Trabajo, Art. ${c.key}`);
