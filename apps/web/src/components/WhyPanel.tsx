export function WhyPanel() {
  return (
    <div className="card">
      <h2>Why: analysis facts</h2>
      <p className="muted">These come from the prior Python analysis in the specification. They are reference notes, not recomputed by this app, except where the Checks and Metrics tabs let you verify them.</p>
      <ul className="why">
        <li><b>4 rotating groups can't meet the rules, by counting alone.</b> Every week has 168 h of coverage, so 4 groups average 42 h and at least one exceeds 40 h every week. With a 40 h admin group it's 208 h over 5 groups, or 41.6 h. Free days: every 4 weeks a group has 7 D, 7 N and 7 recovery days, leaving 7 free days (1.75 a week).</li>
        <li><b>Full admin coverage at exactly 40 h needs 5.2 groups.</b> 5 groups is 4% short; 6 groups has about 13% spare capacity, which can cover vacations, sick leave and training.</li>
        <li><b>Short rests (day→day 12 h) don't add free days.</b> The free-day count is fixed by D, N and their recovery days. The 40 h cap (at most 3 shifts per calendar week) blocks the denser packing that short rests would allow. Search results: no gain with 0–2 embedded admin days, and +1 three-day break per 5 weeks with 3. The only rest relaxation that adds free days is back-to-back nights, which is deliberately forbidden.</li>
        <li><b>With 5 groups and embedded admin, at most 3 admin days a week fit.</b> A 4th is infeasible.</li>
        <li><b>Holiday fairness can be improved with admin stints and planned swaps.</b> Repeats count only when the same group works the same shift on the same holiday in consecutive years.</li>
        <li><b>Ritmo 5 is rigid: no 1-for-1 trades are possible.</b> The groups' phases interlock: when a partner works the matching shift you are always working or on O.</li>
      </ul>
      <h3>Assumptions kept visible</h3>
      <ul>
        <li>The 40 h cap is per Mon–Sun week by clock hours.</li>
        <li>Admin counts as 8 h (08:00–17:00 minus 1 h unpaid lunch).</li>
        <li>12 h rotation shifts count in full; there is no lunch deduction.</li>
        <li>The legal readings in the pay model must be confirmed with a labour lawyer.</li>
      </ul>
    </div>
  );
}
