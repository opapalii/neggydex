// Se comparan las formas mostradas, sin aplicar objetos, naturaleza o entrenamiento.
export function compare(root, left, right, stats, matchups, typeName) {
  const table = document.createElement('table');
  table.createCaption().textContent = 'Estadísticas base';
  const header = table.createTHead().insertRow();
  for (const text of ['Atributo', left.name, right.name]) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = text;
    header.append(cell);
  }
  const body = table.createTBody();
  const values = [left, right].map(entry =>
    Object.fromEntries(entry.stats.map(s => [s.stat.name, s.base_stat])));
  function row(label, a, b) {
    const line = body.insertRow();
    const title = document.createElement('th');
    title.scope = 'row';
    title.textContent = label;
    line.append(title);
    for (const value of [a, b]) {
      const cell = line.insertCell();
      cell.textContent = value ?? '—';
      if (typeof value === 'number' && a !== b && value === Math.max(a, b)) {
        cell.className = 'higher';
        cell.textContent += ' ↑';
      }
    }
  }
  row('Tipo', ...[left, right].map(e => e.types.map(typeName).join(' / ')));
  for (const [key, [label]] of Object.entries(stats)) row(label, ...values.map(v => v[key]));
  row('Total', ...values.map(v => Object.values(v).reduce((a, b) => a + b, 0)));
  const defenses = [left, right].map(e => Object.entries(matchups(e.types)));
  for (const [title, matches] of [['Débil', n => n > 1], ['Resiste', n => n > 0 && n < 1], ['Inmune', n => n === 0]]) {
    row(title, ...defenses.map(entries => entries.filter(([, n]) => matches(n))
      .map(([type, n]) => typeName(type) + ' ×' + n.toLocaleString('es')).join(', ') || '—'));
  }
  root.replaceChildren(table);
  root.scrollIntoView({block: 'nearest'});
}
