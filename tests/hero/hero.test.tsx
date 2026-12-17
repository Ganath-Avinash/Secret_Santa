import { renderToString } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import Nav from '../../src/sections/hero/Nav';

describe('Nav', () => {
  const html = renderToString(<Nav />);
  it('is a labelled landmark with a collapsed disclosure', () => {
    expect(html).toContain('aria-label="Primary"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="nav-links"');
  });
  it('links every story anchor', () => {
    for (const h of ['#how', '#privacy', '#rules', '#aws', '#faq']) expect(html).toContain(`href="${h}"`);
  });
});
