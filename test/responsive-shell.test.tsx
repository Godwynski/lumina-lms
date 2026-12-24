import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import postcss, { type AtRule, type Rule } from 'postcss';
import tailwindcss from 'tailwindcss';
import tailwindConfig from '../tailwind.config';
import { cleanupClients, clickElement, renderClient, typeIntoInput } from './helpers/render';
import { SidebarProvider, SidebarTrigger, Sidebar, SidebarMenuButton } from '@/components/ui/sidebar';
import { LuminaTable } from '@/components/common/LuminaTable';
import { EmailText } from '@/components/common/EmailText';
import { PatronId } from '@/components/common/PatronId';
import { Button, type ButtonProps } from '@/components/ui/button';
import { ImageCropper } from '@/components/settings/profile/ImageCropper';
import globalStyles from '../app/globals.css?inline';
import { SortableTableHeader } from '@/components/common/TableSort';
import { ISBNLookupBar } from '@/components/catalog/add/ISBNLookupBar';
import { CardButton } from '@/components/ui/card-action';
import { FineSettlementDialog } from '@/components/common/FineSettlementDialog';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ToolbarSearchField } from '@/components/common/ToolbarSearchField';
import CatalogLoading from '@/app/(authenticated)/student-catalog/loading';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, writable: true, configurable: true });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: width <= Number(/max-width: ([\d.]+)rem/.exec(query)?.[1] ?? -1) * 16,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  cleanupClients();
  setWidth(1024);
  document.cookie = 'sidebar_state=; max-age=0; path=/';
});

/** The CSS this project's Tailwind setup really produces for some classes, as [media query, declarations]. */
async function cssFor(classes: string) {
  const { root } = await postcss([
    tailwindcss({ ...tailwindConfig, content: [{ raw: `<i class="${classes}"></i>` }] }),
  ]).process('@tailwind utilities', { from: undefined });
  const found: [string, string][] = [];
  root.walkRules((rule: Rule) => {
    if (!rule.selector.startsWith('.')) return; // the animation plugin always adds its keyframes
    const media = rule.parent?.type === 'atrule' ? (rule.parent as AtRule).params : '';
    found.push([media, rule.nodes.map(String).join(';')]);
  });
  return found;
}

describe('touch: variant', () => {
  it('covers phone width and any finger-driven screen, such as a tablet', async () => {
    expect(await cssFor('touch:min-h-11')).toEqual([
      ['(max-width: 39.998rem), (pointer: coarse)', 'min-height: 2.75rem'],
    ]);
  });

  it('comes after the plain class, so the finger size wins over the mouse size', async () => {
    const css = await cssFor('h-9 touch:h-11');
    expect(css.map(([, declarations]) => declarations)).toEqual(['height: 2.25rem', 'height: 2.75rem']);
  });
});

describe('navigation', () => {
  const nav = (
    <SidebarProvider>
      <SidebarTrigger />
      <Sidebar><SidebarMenuButton>Catalog</SidebarMenuButton></Sidebar>
    </SidebarProvider>
  );

  it.each([320, 768, 1023])('is a drawer at %ipx, so the page keeps the full width', async (width) => {
    setWidth(width);
    const { container } = await renderClient(nav);

    expect(container.querySelector('aside')).toBeNull();
    expect(document.body.textContent).not.toContain('Catalog');

    await clickElement(container.querySelector('[data-sidebar="trigger"]'));
    const drawer = document.querySelector('[role="dialog"]');
    expect(drawer?.textContent).toContain('Catalog');
    // Never as wide as the screen: some of the page stays visible to tap and close it.
    expect(drawer).toHaveClass('w-72', 'max-w-[calc(100vw-2.5rem)]');
  });

  it.each([1024, 1920])('is a column at %ipx that the trigger shrinks to icons', async (width) => {
    setWidth(width);
    const { container } = await renderClient(nav);

    const column = container.querySelector('aside');
    expect(column).toHaveAttribute('data-state', 'expanded');
    await clickElement(container.querySelector('[data-sidebar="trigger"]'));
    expect(column).toHaveAttribute('data-state', 'collapsed');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('gives each link a finger-sized row on touch and a shorter one for a mouse', async () => {
    const { container } = await renderClient(nav);
    expect(container.querySelector('[data-slot="sidebar-menu-button"]')).toHaveClass('h-9', 'touch:h-11');
  });
});

describe('shared pieces', () => {
  it('lets a table wider than its card scroll instead of cutting columns off', async () => {
    const { container } = await renderClient(
      <LuminaTable data={[{ id: 1, name: 'Ana' }]} columns={[{ header: 'Name', accessor: 'name' }]} />
    );
    expect(container.querySelector('table')?.parentElement).toHaveClass('overflow-x-auto');
  });

  it('puts card details in two columns on a phone and as many as fit on a tablet, with every value kept', async () => {
    const { container } = await renderClient(
      <LuminaTable data={[{ id: 1, name: 'Ana', program: 'BSIT', due: 'Dec 5' }]}
        columns={[{ header: 'Name', accessor: 'name' }, { header: 'Program', accessor: 'program' }, { header: 'Due', accessor: 'due' }]} />
    );
    const details = container.querySelector('.grid')!;
    // Never more than two on a phone, and one where large text leaves no room for two.
    expect(details).toHaveClass('grid-cols-[repeat(auto-fit,minmax(max(6rem,40%),1fr))]', 'sm:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]');
    expect(details).toHaveTextContent('ProgramBSITDueDec 5');
  });

  it('gives sort headers a tap area larger than their text', async () => {
    const onToggle = vi.fn();
    const { container } = await renderClient(<SortableTableHeader onToggle={onToggle}>Name</SortableTableHeader>);
    const button = container.querySelector('button');
    expect(button).toHaveClass('tap-area');
    await clickElement(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('breaks a long email before the @ and keeps its text the same', async () => {
    const { container } = await renderClient(<EmailText email="juan.delacruz@alabang.sti.edu.ph" />);
    expect(container.textContent).toBe('juan.delacruz@alabang.sti.edu.ph');
    expect(container.querySelector('wbr')?.nextSibling?.textContent).toBe('@alabang.sti.edu.ph');
  });

  it.each(['', 'no-at-sign', '@starts-with-at'])('prints %j as it is', async (email) => {
    const { container } = await renderClient(<EmailText email={email} />);
    expect(container.textContent).toBe(email);
    expect(container.querySelector('wbr')).toBeNull();
  });

  it('keeps a margin beside a dialog whatever maximum width it asks for', async () => {
    await renderClient(
      <Dialog open><DialogContent aria-describedby={undefined} className="sm:max-w-2xl"><DialogTitle>Title</DialogTitle></DialogContent></Dialog>
    );
    expect(document.querySelector('[role="dialog"]')).toHaveClass('w-[calc(100%-2rem)]', 'sm:max-w-2xl', 'overflow-y-auto');
  });

  it('keeps a dialog as wide as its box when a word inside is longer', async () => {
    await renderClient(
      <Dialog open><DialogContent aria-describedby={undefined}><DialogTitle>Title</DialogTitle></DialogContent></Dialog>
    );
    expect(document.querySelector('[role="dialog"]')).toHaveClass('grid', 'grid-cols-1');
    // grid-cols-1 is minmax(0, 1fr): the column may be narrower than its longest word.
    expect(await cssFor('grid-cols-1')).toEqual([['', 'grid-template-columns: repeat(1, minmax(0, 1fr))']]);
  });

  it('ends a long chosen option with "…" inside its box', async () => {
    const { container } = await renderClient(
      <Select value="a">
        <SelectTrigger aria-label="Program"><SelectValue>BS Tourism and International Hospitality Management</SelectValue></SelectTrigger>
        <SelectContent><SelectItem value="a">BS Tourism</SelectItem></SelectContent>
      </Select>
    );
    const trigger = container.querySelector('button[aria-label="Program"]')!;
    const truncate = '[&>[data-slot=select-value]]:truncate';
    expect(trigger).toHaveClass(truncate);
    expect(trigger.querySelector(':scope > [data-slot="select-value"]')).toHaveTextContent('BS Tourism and International Hospitality Management');
    const { root } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: `<i class="${truncate}"></i>` }] })])
      .process('@tailwind utilities', { from: undefined });
    expect(root.toString()).toContain('text-overflow: ellipsis');
  });

  it('wraps a long chosen name when the picker asks for it, and keeps the open list inside the screen', async () => {
    Element.prototype.scrollIntoView ??= () => {}; // jsdom has none; the picker calls it when it opens
    const onChange = vi.fn();
    const long = 'BS Tourism and International Hospitality Management';
    const { container } = await renderClient(
      <Select defaultValue="a" onValueChange={onChange}>
        <SelectTrigger wrap aria-label="Program" className="h-10 min-h-11 w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="a">{long}</SelectItem><SelectItem value="b">BS Information Technology</SelectItem></SelectContent>
      </Select>
    );
    const trigger = container.querySelector('button[aria-label="Program"]')!;
    expect(trigger).toHaveTextContent(long);
    // The box grows with the name, whatever fixed height the caller gave it.
    expect(trigger).toHaveClass('h-auto', 'min-h-11', 'whitespace-normal', 'text-left');
    expect(trigger).not.toHaveClass('h-10');
    expect(trigger.className).not.toMatch(/truncate|whitespace-nowrap/);

    await act(async () => { trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(document.querySelector('[data-slot="select-content"]')).toHaveClass('max-w-[var(--radix-select-content-available-width)]');
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual([long, 'BS Information Technology']);
    await clickElement(options[1]);
    expect(onChange).toHaveBeenCalledWith('b');
    expect(trigger).toHaveTextContent('BS Information Technology');
  });

  it('ends a long placeholder with "…" instead of cutting it mid-letter', async () => {
    const { container } = await renderClient(<Input placeholder="Search timeline, borrower, book, barcode..." />);
    expect(container.querySelector('input')).toHaveClass('text-ellipsis');
  });

  it('shows a shorter hint in a search box too narrow for the full one, and the full one again once it fits', async () => {
    const resized = new Map<Element, (entries: { contentRect: { width: number } }[]) => void>();
    vi.stubGlobal('ResizeObserver', class {
      constructor(private notify: (entries: { contentRect: { width: number } }[]) => void) {}
      observe(element: Element) { resized.set(element, this.notify); }
      disconnect() { for (const [element, notify] of resized) if (notify === this.notify) resized.delete(element); }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: (text: string) => ({ width: text.length * 8 }) } as never);
    const full = 'Search by title, author, or ISBN...'; // 35 letters, 280px here
    const onClear = vi.fn();
    const search = (value: string, shortPlaceholder?: string) => (
      <ToolbarSearchField label="Search" placeholder={full} shortPlaceholder={shortPlaceholder} value={value} onChange={vi.fn()} onClear={onClear} />
    );
    const { container, rerender, unmount } = await renderClient(search('', 'Title, author, or ISBN'));
    const field = container.querySelector('input')!;
    const resizeTo = async (width: number) => {
      await act(async () => resized.get(field)?.([{ contentRect: { width } }]));
      return field.placeholder;
    };
    expect(field.placeholder).toBe(full);
    expect(await resizeTo(279)).toBe('Title, author, or ISBN');
    expect(await resizeTo(280)).toBe(full); // exactly enough room

    // Clearing still puts the cursor back in the box.
    await rerender(search('dune', 'Title, author, or ISBN'));
    await clickElement(container.querySelector('button[aria-label="Clear search"]'));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(field);

    // A box with only one hint is not measured, and leaving the page stops the measuring.
    await rerender(search(''));
    expect(resized.size).toBe(0);
    await rerender(search('', 'Title'));
    expect(resized.size).toBe(1);
    unmount();
    expect(resized.size).toBe(0);
  });

  it('fits the hint in a form field too, without losing what is typed', async () => {
    const resized = new Map<Element, (entries: { contentRect: { width: number } }[]) => void>();
    vi.stubGlobal('ResizeObserver', class {
      constructor(private notify: (entries: { contentRect: { width: number } }[]) => void) {}
      observe(element: Element) { resized.set(element, this.notify); }
      unobserve() {}
      disconnect() {}
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: (text: string) => ({ width: text.length * 8 }) } as never);
    const onIsbnChange = vi.fn();
    const { container } = await renderClient(<ISBNLookupBar isbn="" onIsbnChange={onIsbnChange} onFetchData={vi.fn()} isbnLoading={false} />);
    const field = container.querySelector('input')!;
    expect(field.placeholder).toBe('Enter ISBN-10 or ISBN-13');
    await act(async () => resized.get(field)!([{ contentRect: { width: 162 } }]));
    expect(field.placeholder).toBe('ISBN-10 or ISBN-13');
    await typeIntoInput(field, '9780132350884');
    expect(onIsbnChange).toHaveBeenLastCalledWith('9780132350884');
  });

  it('keeps the field in use clear of the page header and of a save bar at the bottom', () => {
    const room: string[] = [];
    postcss.parse(globalStyles).walkDecls('scroll-padding-block', (declaration) => { room.push(declaration.value); });
    expect(room).toEqual(['4.5rem 6rem']);
  });

  it('draws the focus outline inside full-width rows and cards, where the edge of their box would cut it', async () => {
    const onRowClick = vi.fn();
    const onOpen = vi.fn();
    const { container } = await renderClient(<>
      <LuminaTable data={[{ id: 1, name: 'Ana' }]} columns={[{ header: 'Name', accessor: 'name' }]} onRowClick={onRowClick} />
      <CardButton onClick={onOpen}>Open</CardButton>
    </>);
    const row = container.querySelector('[tabindex="0"]');
    expect(row).toHaveClass('focus-visible:-outline-offset-2');
    await clickElement(row);
    expect(onRowClick).toHaveBeenCalledWith({ id: 1, name: 'Ana' });
    const card = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Open')!;
    expect(card).toHaveClass('focus-visible:-outline-offset-2');
    await clickElement(card);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(await cssFor('focus-visible:-outline-offset-2')).toEqual([['', 'outline-offset: -2px']]);
  });

  it('caps the sidebar at a share of the window, so large browser text cannot squeeze the page', async () => {
    const { container } = await renderClient(<SidebarProvider><p>Page</p></SidebarProvider>);
    const wrapper = container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
    expect(wrapper.style.getPropertyValue('--sidebar-width')).toBe('min(16rem, 31.5vw)');
    // Normal text keeps the full 256px from the first width that shows the sidebar beside the page.
    expect(1024 * 0.315).toBeGreaterThan(16 * 16);
  });

  it('puts a side column beside the page only where the page itself is wide enough for the text size', async () => {
    const { css } = await postcss([
      tailwindcss({ ...tailwindConfig, content: [{ raw: '<i class="grid-cols-1 lg:[@container(min-width:42rem)]:grid-cols-3"></i>' }] }),
    ]).process('@tailwind utilities', { from: undefined });
    // One column first, then three, but only inside both the window rule and the page-width rule.
    expect(css.replace(/\s+/g, ' ')).toMatch(
      /repeat\(1, .*@media \(min-width: 64rem\) ?\{ ?@container ?\(min-width:42rem\) ?\{[^{]*\{ ?grid-template-columns: repeat\(3, /,
    );
  });

  it('measures a full-height screen without the part a phone hides under its address bar', async () => {
    const { container } = await renderClient(<SidebarProvider><p>Page</p></SidebarProvider>);
    expect(container.querySelector('p')!.closest('.min-h-svh')).not.toBeNull();
    expect(await cssFor('min-h-svh')).toEqual([['', 'min-height: 100svh']]);
  });

  it('leaves the whole search box for its hint: no hidden Safari parts taking room', async () => {
    const hidden: string[] = [];
    postcss.parse(globalStyles).walkRules((rule) => {
      if (rule.nodes.some((node) => String(node) === 'display: none')) hidden.push(...rule.selectors.filter((selector) => selector.includes('search')));
    });
    expect(hidden).toEqual(['input[type="search"]::-webkit-search-decoration', 'input[type="search"]::-webkit-search-cancel-button']);
  });

  it('gives larger browser text the layout of a narrower window, and leaves normal text where it was', async () => {
    // In a media query a browser reads "rem" as its text-size setting, so 24px text on a 1366px laptop
    // counts as 57rem and gets the tablet layout. At the normal 16px these are Tailwind's usual widths.
    const widths = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
    for (const [name, px] of Object.entries(widths)) {
      expect(await cssFor(`${name}:p-1`)).toEqual([[`(min-width: ${px / 16}rem)`, 'padding: 0.25rem']]);
    }
  });

  it('sizes small labels in the unit that follows the browser text size', async () => {
    const { container } = await renderClient(<StatusBadge status="ACTIVE" />);
    const badge = container.querySelector('span')!;
    const size = badge.className.split(/\s+/).find((name) => name.startsWith('text-['))!;
    expect(await cssFor(size)).toEqual([['', 'font-size: 0.6875rem']]); // 11px at normal text
  });

  it('lets large text grow only as far as a small phone has room for', () => {
    const sizes: string[] = [];
    postcss.parse(globalStyles).walkRules('html', (rule) => rule.walkDecls('font-size', (decl) => { sizes.push(decl.value); }));
    expect(sizes).toEqual(['min(100%, 6.7vw)']);
    const shown = (setting: number, width: number) => Math.min(setting, width * 0.067);
    for (const width of [240, 280, 320, 360, 1366]) expect(shown(16, width)).toBe(16);
    for (const width of [360, 390, 1024]) expect(shown(24, width)).toBe(24);
    expect(shown(24, 320)).toBeCloseTo(21.4, 1);
  });

  it('gives date fields the room Chrome keeps empty before the calendar icon', () => {
    const margins: string[] = [];
    postcss.parse(globalStyles).walkRules('input::-webkit-calendar-picker-indicator', (rule) => {
      rule.walkDecls('margin-inline-start', (declaration) => { margins.push(declaration.value); });
    });
    expect(margins).toEqual(['0']);
    // On a small phone with very large text the icon is pinned to the edge, so the box never cuts it off.
    const pinned: string[] = [];
    postcss.parse(globalStyles).walkAtRules('media', (media) => {
      if (media.params === '(max-width: 15rem)') media.walkDecls((decl) => { pinned.push(`${(decl.parent as Rule).selector} { ${String(decl)} }`); });
    });
    expect(pinned).toEqual([
      'input[type="date"] { position: relative }',
      'input[type="date"]::-webkit-calendar-picker-indicator { position: absolute }',
      'input[type="date"]::-webkit-calendar-picker-indicator { inset-inline-end: 0.5rem }',
    ]);
  });

  it.each([
    ['LIB-2026-52B27C71', ['LIB-', '2026-', '52B27C71']],
    ['FAC.ERNESTO.GATDULA', ['FAC.', 'ERNESTO.', 'GATDULA']],
    ['STU381781', ['STU381781']],
    ['', ['']],
  ])('lets the ID "%s" wrap only after a dot or a dash', async (id, pieces) => {
    const { container } = await renderClient(<p><PatronId id={id} /></p>);
    const line = container.querySelector('p')!;
    expect(line.textContent).toBe(id);
    expect(line.innerHTML.split('<wbr>')).toEqual(pieces);
  });

  it.each<[ButtonProps['size']]>([['default'], ['sm'], ['lg']])('gives a %s button label the padding room on a folded 280px phone', async (size) => {
    const { container } = await renderClient(<Button size={size}>Download 2 rows not imported</Button>);
    expect(container.querySelector('button')).toHaveClass('max-[18.6875rem]:px-2');
    expect(await cssFor('px-4 max-[18.6875rem]:px-2')).toEqual([
      ['', 'padding-left: 1rem;padding-right: 1rem'],
      ['(max-width: 18.6875rem)', 'padding-left: 0.5rem;padding-right: 0.5rem'],
    ]);
  });

  it('lets each photo cropper button take the width its label needs', async () => {
    const onCancel = vi.fn();
    await renderClient(<ImageCropper image="data:image/png;base64,AA==" onCancel={onCancel} onCropComplete={vi.fn()} />);
    const buttons = [...document.querySelectorAll('[data-slot="dialog-footer"] button')];
    expect(buttons.map((item) => item.textContent)).toEqual(['Cancel', 'Save Changes']);
    for (const item of buttons) expect(item).toHaveClass('flex-auto', 'max-[18.6875rem]:tracking-normal');
    await clickElement(buttons[0]);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows a catalog loading picture that fits any width', async () => {
    const { container } = await renderClient(<CatalogLoading />);
    const bars = container.querySelectorAll('.w-full');
    expect(bars.length).toBeGreaterThan(1);
    expect(container.innerHTML).not.toMatch(/\bw-(\d{2,}|\[)/);
  });

  it('offers every way to settle a fine when the buttons are stacked on a phone', async () => {
    const onResolve = vi.fn();
    await renderClient(
      <FineSettlementDialog open onOpenChange={vi.fn()} title="Penalty Settlement" description="" fineAmount={25} allowReturnOnly onReturnOnly={vi.fn()} onResolve={onResolve} />
    );
    const labels = Array.from(document.querySelectorAll('[data-slot="dialog-footer"] button'), (button) => button.textContent);
    expect(labels).toEqual(['Cancel', 'Return Only (Pay Later)', 'Mark as Condoned', 'Mark as Paid (₱25.00)']);
    // Four long labels wrap to another row instead of leaving the dialog.
    const footer = document.querySelector('[data-slot="dialog-footer"]')!;
    expect(footer).toHaveClass('md:flex-wrap');
    for (const group of footer.children) expect(group).toHaveClass('sm:flex-wrap');
    expect(document.querySelector('[role="dialog"] textarea')).toHaveClass('max-sm:min-h-28');
    await clickElement(document.querySelector('[data-slot="dialog-footer"] div:last-child button:last-child'));
    expect(onResolve).toHaveBeenCalledWith('PAID', '', undefined);
  });
});
