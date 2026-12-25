import { act, type ReactNode } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UserDetailClient } from '@/app/(authenticated)/users/[id]/UserDetailClient';
import type { User } from '@/lib/types';
import { liveSocket, withLive } from './helpers/realtime';
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), fetch: vi.fn() }));
vi.mock('next/navigation', () => { const router = { refresh: mocks.refresh }; return { useRouter: () => router }; });
vi.mock('@/lib/supabase/client', async () => {
  const { liveSocket } = await import('./helpers/live-socket');
  return { createClient: () => ({ channel: liveSocket.channel, removeChannel: liveSocket.removeChannel }) };
});
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, disabled, children }: { value: string; onValueChange: (value: string) => void; disabled?: boolean; children: ReactNode }) => <select value={value} disabled={disabled} onChange={event => onValueChange(event.target.value)}>{children}</select>,
  SelectTrigger: () => null, SelectValue: () => null, SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, disabled }: { value: string; disabled?: boolean }) => <option value={value} disabled={disabled}>{value}</option>,
}));
const initial: User = { id: 'u1', name: 'Assistant', email: 'assistant@example.test', role: 'library_staff', status: 'ACTIVE', department: 'Library', student_id: null, address: null, phone: null, avatarUrl: null, joined: 'Nov 2026', updatedAt: '2026-11-13T00:00:00Z', permissions: {} };
let root: Root;
let host: HTMLDivElement;
const save = () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Save Changes')!;
async function edit(selector: string, value: string) {
  const el = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
  const prototype = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); });
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.fetch.mockReset(); mocks.refresh.mockReset();
  vi.stubGlobal('fetch', mocks.fetch);
  host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('disables Save initially, after reverting a role change, and immediately after a successful save', async () => {
  await act(async () => root.render(<UserDetailClient initialUser={initial} currentRole="super_admin" />));
  expect(save()).toBeDisabled();
  await edit('select', 'patron'); expect(save()).toBeEnabled();
  await edit('select', 'library_staff'); expect(save()).toBeDisabled();
  await edit('select', 'patron');
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, user: { ...initial, role: 'patron' } }) });
  await act(async () => save().click());
  const [, request] = mocks.fetch.mock.calls.find(([url]) => url === '/api/users')!;
  expect(JSON.parse(request.body)).toMatchObject({ student_id: '', address: '', phone: '' });
  expect(save()).toBeDisabled();
  await edit('select', 'library_staff'); expect(save()).toBeEnabled();
  await edit('select', 'patron'); expect(save()).toBeDisabled();
});
it('syncs refreshed profile props without manufacturing unsaved changes or overwriting edits', async () => {
  await act(async () => root.render(<UserDetailClient initialUser={initial} currentRole="super_admin" />));
  const updated = { ...initial, name: 'Updated assistant', permissions: { view_admin_dashboard: false } };
  await act(async () => root.render(<UserDetailClient initialUser={updated} currentRole="super_admin" />));
  expect(host.querySelector('input')).toHaveValue('Updated assistant');
  expect(save()).toBeDisabled();
  await edit('input', 'Unsaved name');
  await act(async () => root.render(<UserDetailClient initialUser={{ ...updated, phone: '09123456789' }} currentRole="super_admin" />));
  expect(host.querySelector('input')).toHaveValue('Unsaved name');
  expect(host.querySelector('input[placeholder="Contact number"]')).toHaveValue('09123456789');
  expect(save()).toBeEnabled();
});
it('labels the assistant permission Inventory (default OFF) and does not dirty the form when toggled back off', async () => {
  await act(async () => root.render(<UserDetailClient initialUser={initial} currentRole="super_admin" />));
  await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.includes('Manage Assistant Permissions'))!.click());
  const toggle = document.querySelector<HTMLButtonElement>('[aria-labelledby="perm-manage_inventory-label"]')!;
  expect(document.getElementById('perm-manage_inventory-label')).toHaveTextContent('Inventory');
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  await act(async () => toggle.click()); expect(save()).toBeEnabled();
  await act(async () => toggle.click()); expect(save()).toBeDisabled();
});

it('refreshes on a live change to this account and keeps an edited field when the saved profile arrives', async () => {
  vi.useFakeTimers();
  try {
    await act(async () => root.render(withLive(<UserDetailClient initialUser={initial} currentRole="super_admin" />)));
    await edit('input', 'Draft assistant');
    mocks.refresh.mockClear();
    await liveSocket.send('lumina:staff', 'profiles', 'UPDATE', [{ id: 'someone-else', status: 'ACTIVE' }]);
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(mocks.refresh).not.toHaveBeenCalled();
    await liveSocket.send('lumina:staff', 'profiles', 'UPDATE', [{ id: initial.id, status: 'ACTIVE' }]);
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
  // The refreshed server data arrives as a new initialUser.
  const saved = { ...initial, name: 'Server assistant', department: 'Research', permissions: { view_admin_dashboard: false } };
  await act(async () => root.render(withLive(<UserDetailClient initialUser={saved} currentRole="super_admin" />)));
  expect(host.querySelector('input')).toHaveValue('Draft assistant');
  expect(host.querySelector('input[placeholder="e.g. IT, Admin"]')).toHaveValue('Research');
  expect(save()).toBeEnabled();
  await edit('input', 'Server assistant'); expect(save()).toBeDisabled();
});
it('keeps a failed save dirty and preserves edits made while a save is in flight', async () => {
  await act(async () => root.render(<UserDetailClient initialUser={initial} currentRole="super_admin" />));
  await edit('input', 'First edit');
  mocks.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ ok: false, message: 'Save failed' }) });
  await act(async () => save().click()); expect(save()).toBeEnabled();
  let finish: (response: unknown) => void = () => {};
  mocks.fetch.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => save().click());
  await edit('input', 'Second edit');
  await act(async () => finish({ ok: true, json: async () => ({ ok: true, user: { ...initial, name: 'First edit' } }) }));
  expect(host.querySelector('input')).toHaveValue('Second edit');
  expect(save()).toBeEnabled();
  await edit('input', 'First edit'); expect(save()).toBeDisabled();
});

it('persists manage_inventory toggle on save for super_admin and disables permission toggles for librarian (WP10 Part B)', async () => {
  await act(async () => root.render(<UserDetailClient initialUser={initial} currentRole="super_admin" />));
  await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.includes('Manage Assistant Permissions'))!.click());
  const toggle = document.querySelector<HTMLButtonElement>('[aria-labelledby="perm-manage_inventory-label"]')!;
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  await act(async () => toggle.click());
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  await act(async () => Array.from(document.body.querySelectorAll('button')).find(button => button.textContent?.includes('Done'))!.click());

  mocks.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ ok: true, user: { ...initial, permissions: { manage_inventory: true } } }),
  });
  await act(async () => save().click());
  const [, req] = mocks.fetch.mock.calls.find(([url]) => url === '/api/users')!;
  expect(JSON.parse(req.body)).toMatchObject({ permissions: { manage_inventory: true } });
  expect(save()).toBeDisabled();

  await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.includes('Manage Assistant Permissions'))!.click());
  expect(document.querySelector<HTMLButtonElement>('[aria-labelledby="perm-manage_inventory-label"]')).toHaveAttribute('aria-checked', 'true');
  await act(async () => Array.from(document.body.querySelectorAll('button')).find(button => button.textContent?.includes('Done'))!.click());

  // Librarian cannot toggle permissions and saves profile edits without sending permissions
  await act(async () => root.render(<UserDetailClient initialUser={initial} currentRole="librarian" />));
  await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.includes('Manage Assistant Permissions'))!.click());
  const libToggle = document.querySelector<HTMLButtonElement>('[aria-labelledby="perm-manage_inventory-label"]')!;
  expect(libToggle).toBeDisabled();
  await act(async () => Array.from(document.body.querySelectorAll('button')).find(button => button.textContent?.includes('Done'))!.click());

  await edit('input[placeholder="Full name"]', 'Renamed Staff');
  mocks.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ ok: true, user: { ...initial, name: 'Renamed Staff' } }),
  });
  await act(async () => save().click());
  const patchCalls = mocks.fetch.mock.calls.filter(([url]) => url === '/api/users');
  const [, libReq] = patchCalls[patchCalls.length - 1];
  expect(JSON.parse(libReq.body)).not.toHaveProperty('permissions');
});

it('lets staff save other edits while an older saved number stays, but checks a changed number (09 + 11 digits)', async () => {
  const legacy = { ...initial, phone: '8123456' };
  await act(async () => root.render(<UserDetailClient initialUser={legacy} currentRole="super_admin" />));
  await edit('input[placeholder="Full name"]', 'Renamed Staff');
  mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, user: { ...legacy, name: 'Renamed Staff' } }) });
  await act(async () => save().click());
  expect(mocks.fetch.mock.calls.filter(([url]) => url === '/api/users')).toHaveLength(1);

  // A pasted number with dashes is kept whole and cleaned, not cut off at 11 characters.
  const phone = host.querySelector<HTMLInputElement>('input[placeholder="Contact number"]')!;
  expect(phone.maxLength).toBeGreaterThanOrEqual(17);
  await edit('input[placeholder="Contact number"]', '0917-123-4567');
  expect(phone).toHaveValue('09171234567');
  await edit('input[placeholder="Contact number"]', '+63 917 123 4567');
  expect(phone).toHaveValue('09171234567');

  // A changed number that is too short is stopped before saving.
  await edit('input[placeholder="Contact number"]', '0917123');
  await act(async () => save().click());
  expect(mocks.fetch.mock.calls.filter(([url]) => url === '/api/users')).toHaveLength(1);
});

it('approves or archives without losing edits, stays open when the server refuses, and checks a changed number first', async () => {
  const button = (text: string) => Array.from(document.body.querySelectorAll('button')).filter(item => item.textContent?.trim() === text).pop()!;
  const patches = () => mocks.fetch.mock.calls.filter(([url]) => url === '/api/users').map(([, request]) => JSON.parse(request.body));
  const pending = { ...initial, status: 'PENDING' };
  await act(async () => root.render(<UserDetailClient initialUser={pending} currentRole="super_admin" />));

  // A changed number that is too short is stopped here too, not only by Save Changes.
  await edit('input[placeholder="Contact number"]', '0917123');
  // Visible geometry, so the closing dialog could hand the focus back to its button.
  button('Verify & Approve').getClientRects = () => [{ width: 100, height: 32 }] as unknown as DOMRectList;
  await act(async () => { button('Verify & Approve').focus(); button('Verify & Approve').click(); });
  await act(async () => button('Confirm & Activate').click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(patches()).toHaveLength(0);
  // The dialog closes on the field to correct.
  expect(document.body).not.toHaveTextContent('ID Verification');
  expect(document.activeElement).toBe(document.querySelector('input[placeholder="Contact number"]'));
  expect(document.querySelector('[role="alert"]')).toHaveTextContent('Contact number must start with 09 and have 11 digits.');
  await edit('input[placeholder="Contact number"]', '');

  await act(async () => button('Verify & Approve').click());
  mocks.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ ok: false, message: 'Patron ID is already used' }) });
  await act(async () => button('Confirm & Activate').click());
  expect(document.body).toHaveTextContent('ID Verification');
  mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, user: { ...pending, status: 'ACTIVE' } }) });
  await act(async () => button('Confirm & Activate').click());
  expect(patches().at(-1)).toMatchObject({ id: 'u1', status: 'ACTIVE' });
  expect(document.body).not.toHaveTextContent('ID Verification');
  expect(document.body).not.toHaveTextContent('Pending identity verification');

  // Archiving sends the saved values, and keeps what was typed but not saved.
  await edit('input[placeholder="Full name"]', 'Half-typed name');
  await act(async () => button('Archive').click());
  mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, user: { ...pending, status: 'ARCHIVED' } }) });
  await act(async () => button('Archive').click());
  expect(patches().at(-1)).toMatchObject({ name: 'Assistant', status: 'ARCHIVED' });
  expect(host.querySelectorAll('select')[1]).toHaveValue('ARCHIVED');
  expect(host).toHaveTextContent('Unsaved ChangesDisplay name');
  expect(host.querySelector('input[placeholder="Full name"]')).toHaveValue('Half-typed name');
  expect(save()).toBeEnabled();
});

it('names what changed, discards it in one step, and puts a refused value at its field', async () => {
  await act(async () => root.render(<UserDetailClient initialUser={initial} currentRole="super_admin" />));
  const discard = () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Discard');
  const name = () => host.querySelector<HTMLInputElement>('input[placeholder="Full name"]')!;
  expect(host).toHaveTextContent('No Unsaved Changes');
  expect(host).toHaveTextContent('Status Active');
  expect(discard()).toBeUndefined();

  await edit('input[placeholder="Full name"]', 'Another name');
  await edit('input[placeholder="Contact number"]', '0917123');
  expect(host).toHaveTextContent('Unsaved Changes');
  expect(host).toHaveTextContent('Display name, Phone number');

  await act(async () => save().click());
  expect(host.querySelector('[role="alert"]')).toHaveTextContent('Contact number must start with 09 and have 11 digits.');
  expect(document.activeElement).toBe(host.querySelector('#user-phone'));
  expect(host.querySelector('#user-phone')).toHaveAttribute('aria-invalid', 'true');

  await act(async () => discard()!.click());
  expect(name()).toHaveValue(initial.name);
  expect(host).not.toHaveTextContent('Contact number must start with 09');
  expect(host.querySelector('#user-phone')).not.toHaveAttribute('aria-invalid');
  expect(save()).toBeDisabled();

  await edit('input[placeholder="Full name"]', '  ');
  await act(async () => save().click());
  expect(host.querySelector('[role="alert"]')).toHaveTextContent('Display name is required.');
  expect(document.activeElement).toBe(name());
  expect(mocks.fetch.mock.calls.filter(([url]) => url === '/api/users')).toHaveLength(0);
});
