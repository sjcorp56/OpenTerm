import { element } from './styles';

export interface LegendValue {
  text: string;
  color: string;
}

export interface LegendEntry {
  id: string;
  title: string;
  values: LegendValue[];
  isHidden: boolean;
}

// One pane's legend: an optional title row and a row per saved study.
export class Legend {
  readonly element: HTMLElement;
  private signature = '';

  constructor(host: HTMLElement) {
    this.element = element('div', 'mc-legend', host);
  }

  destroy(): void {
    this.element.remove();
  }

  place(top: number): void {
    this.element.style.top = `${top + 6}px`;
  }

  update(title: { text: string; values: LegendValue[] } | null, entries: LegendEntry[]): void {
    const signature = JSON.stringify([title?.text, title?.values.length, entries.map((entry) => [entry.id, entry.title, entry.isHidden, entry.values.length])]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.build(title, entries);
    }
    const rows = this.element.children;
    let index = 0;
    if (title) this.fill(rows[index++] as HTMLElement, title.values);
    for (const entry of entries) this.fill(rows[index++] as HTMLElement, entry.values);
  }

  private fill(row: HTMLElement, values: LegendValue[]): void {
    const holder = row.querySelector('.mc-legend-values');
    if (!holder) return;
    values.forEach((value, index) => {
      const span = holder.children[index] as HTMLElement | undefined;
      if (!span) return;
      if (span.textContent !== value.text) span.textContent = value.text;
      span.style.color = value.color;
    });
  }

  private build(title: { text: string; values: LegendValue[] } | null, entries: LegendEntry[]): void {
    this.element.replaceChildren();
    if (title) {
      const row = element('div', 'mc-legend-row is-title', this.element);
      element('span', 'mc-legend-title', row).textContent = title.text;
      const values = element('span', 'mc-legend-values', row);
      for (let index = 0; index < title.values.length; index++) element('span', undefined, values);
    }
    for (const entry of entries) {
      const row = element('div', `mc-legend-row${entry.isHidden ? ' is-hidden' : ''}`, this.element);
      element('span', 'mc-legend-title', row).textContent = entry.title;
      const values = element('span', 'mc-legend-values', row);
      for (let index = 0; index < entry.values.length; index++) element('span', undefined, values);
    }
  }
}
