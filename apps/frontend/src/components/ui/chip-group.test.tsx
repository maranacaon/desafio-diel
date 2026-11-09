import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChipGroup } from './chip-group';

describe('ChipGroup', () => {
  it('marca somente a opção selecionada e nomeia o grupo', () => {
    const markup = renderToStaticMarkup(
      <ChipGroup label="Status" value="online" onChange={() => undefined}
        options={[{ value: 'todos', label: 'Todos' }, { value: 'online', label: 'Online' }]} />,
    );

    expect(markup).toContain('role="radiogroup"');
    expect(markup).toContain('aria-label="Status"');
    expect(markup.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(markup.match(/aria-checked="false"/g)).toHaveLength(1);
    expect(markup).toContain('Online');
  });
});
