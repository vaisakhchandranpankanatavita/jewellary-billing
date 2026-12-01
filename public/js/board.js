// A job board: one column per stage, and one clear next step on every card.
import { el, date, today, status } from './ui.js';

export function dueText(due) {
  const days = Math.round((Date.parse(due) - Date.parse(today())) / 86400000);
  if (days < 0) return { text: `Overdue by ${-days} ${days === -1 ? 'day' : 'days'}`, late: true };
  if (days === 0) return { text: 'Due today', late: false };
  if (days === 1) return { text: 'Due tomorrow', late: false };
  return { text: days <= 14 ? `Due in ${days} days` : `Due ${date(due)}`, late: false };
}

// columns: [[status, title, emptyText]]. card(row) returns { title, sub, facts, next, more }.
export function board(columns, rows, card) {
  return el('div', { className: 'board' }, columns.map(([key, title, emptyText]) => {
    const inColumn = rows.filter((r) => r.status === key);
    return el('section', { className: `lane lane-${key}`, 'aria-label': title },
      el('h2', {}, title, el('span', {}, String(inColumn.length))),
      inColumn.length ? inColumn.map((row) => {
        const view = card(row);
        const due = dueText(row.due_date);
        return el('article', { className: 'job' },
          el('div', { className: 'job-top' }, el('small', {}, row.number),
            due.late ? status('overdue') : null),
          el('h3', {}, view.title),
          el('p', { className: 'muted' }, view.sub),
          el('p', { className: due.late ? 'warning' : '' }, due.text),
          view.facts && el('p', { className: 'figure' }, view.facts),
          view.next,
          el('div', { className: 'job-more' }, view.more));
      }) : el('p', { className: 'lane-empty' }, emptyText));
  }));
}

// Switch between the board and the full list, remembering nothing between visits.
export function viewSwitch(current, onChange) {
  return el('div', { className: 'chips', role: 'group', 'aria-label': 'View' },
    [['board', 'Board'], ['list', 'All records']].map(([key, label]) => el('button', {
      type: 'button', className: 'chip', 'aria-pressed': String(current === key), onclick: () => onChange(key),
    }, label)));
}
