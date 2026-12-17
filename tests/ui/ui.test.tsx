import { renderToStaticMarkup as r } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Button, Card, Chip, Disclosure, Kbd, SectionHeading, StatusBanner, Surface, VisuallyHidden } from '../../src/ui';

describe('ui primitives', () => {
  it('Button renders type=button by default and variants', () => {
    const h = r(<Button variant="ghost">Go</Button>);
    expect(h).toContain('<button');
    expect(h).toContain('type="button"');
    expect(h).not.toContain('aria-busy');
  });
  it('Button loading sets aria-busy and aria-disabled', () => {
    const h = r(<Button loading>Save</Button>);
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain('aria-disabled="true"');
  });
  it('Button disabled sets aria-disabled and 40% opacity', () => {
    const h = r(<Button disabled>X</Button>);
    expect(h).toContain('aria-disabled="true"');
    expect(h).toContain('opacity-40');
  });
  it('Button with href renders an anchor', () => {
    const h = r(<Button href="#a">Link</Button>);
    expect(h).toContain('<a ');
    expect(h).toContain('href="#a"');
  });
  it('Chip renders icon hidden from AT', () => {
    const h = r(<Chip icon={<i />}>12C</Chip>);
    expect(h).toContain('aria-hidden="true"');
    expect(h).toContain('12C');
  });
  it('StatusBanner has role=status', () => {
    expect(r(<StatusBanner>All set</StatusBanner>)).toContain('role="status"');
  });
  it('SectionHeading renders kicker only when given', () => {
    expect(r(<SectionHeading id="x">T</SectionHeading>)).not.toContain('<p');
    const h = r(<SectionHeading id="x" kicker="01">T</SectionHeading>);
    expect(h).toContain('<p');
    expect(h).toContain('<h2 id="x"');
  });
  it('Disclosure uses native details/summary', () => {
    const h = r(<Disclosure summary="Q" defaultOpen>A</Disclosure>);
    expect(h).toContain('<details');
    expect(h).toContain('<summary');
    expect(h).toContain(' open');
  });
  it('Card, Surface, Kbd, VisuallyHidden render', () => {
    expect(r(<Card title="T">b</Card>)).toContain('<h3');
    expect(r(<Surface notch>b</Surface>)).toContain('clip-path');
    expect(r(<Kbd>Esc</Kbd>)).toContain('<kbd');
    expect(r(<VisuallyHidden>hi</VisuallyHidden>)).toContain('sr-only');
  });
  it('uses no raw hex colours', async () => {
    const fs = await import('node:fs');
    for (const f of fs.readdirSync('src/ui')) {
      expect(fs.readFileSync(`src/ui/${f}`, 'utf8'), f).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });
});
