export function WhyPanel() {
  return (
    <div className="card">
      <h2>Por qué: resultados del análisis</h2>
      <p className="muted">Estas notas provienen del análisis previo de la especificación. Son referencias y no se recalculan aquí, salvo lo que puede comprobar en las secciones de revisión y métricas.</p>
      <ul className="why">
        <li><b>Cuatro grupos rotativos no pueden cumplir las reglas por una cuestión de números.</b> Se necesitan 168 h de cobertura a la semana: cuatro grupos promedian 42 h y al menos uno supera 40 h. Con un grupo administrativo de 40 h son 208 h entre cinco grupos, o 41,6 h. En cuatro semanas cada grupo tiene 7 D, 7 N y 7 días de recuperación, por lo que quedan 7 días libres (1,75 por semana).</li>
        <li><b>La cobertura administrativa completa con 40 h exactas necesita 5,2 grupos.</b> Con cinco falta un 4 %; seis tienen aproximadamente un 13 % de capacidad disponible para vacaciones, incapacidad y formación.</li>
        <li><b>Los descansos cortos (día a día: 12 h) no añaden días libres.</b> Los turnos D y N y la recuperación fijan el número de días libres. El límite de 40 h impide concentrar más turnos por semana. La búsqueda no encontró mejoras con 0–2 días administrativos integrados y encontró un descanso adicional de tres días por cada cinco semanas con tres. Las noches consecutivas sí añadirían días libres, pero están prohibidas deliberadamente.</li>
        <li><b>Con cinco grupos y administración integrada caben como máximo tres días administrativos por semana.</b> Un cuarto día no es viable.</li>
        <li><b>La equidad en feriados puede mejorar con períodos administrativos y cambios planificados.</b> Se cuenta una repetición cuando el mismo grupo trabaja el mismo turno en el mismo feriado en años consecutivos.</li>
        <li><b>Ritmo 5 es rígido: no permite intercambios de un turno por otro.</b> Las fases se entrelazan: cuando otra persona trabaja el turno equivalente, el grupo siempre está trabajando o en O.</li>
      </ul>
      <h3>Supuestos del análisis</h3>
      <ul>
        <li>El límite de 40 h se aplica a las horas de reloj de cada semana de lunes a domingo.</li>
        <li>El turno administrativo cuenta como 8 h (08:00–17:00 menos una hora de almuerzo no pagada).</li>
        <li>Los turnos rotativos de 12 h se cuentan completos, sin descontar almuerzo.</li>
        <li>Las interpretaciones legales del modelo de pago deben confirmarse con un profesional del derecho laboral.</li>
      </ul>
    </div>
  );
}
