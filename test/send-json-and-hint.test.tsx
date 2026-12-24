import * as React from 'react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, renderClient } from './helpers/render';
import { InfoHint } from '@/components/common/Hint';
import { parseProgramList } from '@/lib/actions/policy-constants';
import { sendJson } from '@/lib/send-json';

afterEach(() => {
  cleanupClients();
  vi.unstubAllGlobals();
});

describe('sendJson', () => {
  const answer = (response: Response) => {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('sends the body as JSON and returns the answer', async () => {
    const fetchMock = answer(Response.json({ id: 'c1' }));
    await expect(sendJson('/api/x', 'PUT', { name: 'A' }, 'Failed')).resolves.toEqual({ id: 'c1' });
    expect(fetchMock).toHaveBeenCalledWith('/api/x', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"name":"A"}' });
  });

  it('sends no body when there is none', async () => {
    const fetchMock = answer(Response.json({}));
    await sendJson('/api/x', 'POST', undefined, 'Failed');
    expect(fetchMock).toHaveBeenCalledWith('/api/x', { method: 'POST' });
  });

  it.each([
    ['the error text', Response.json({ error: 'Name taken' }, { status: 409 }), 'Name taken'],
    ['the message text', Response.json({ message: 'Not allowed' }, { status: 403 }), 'Not allowed'],
    ['the fallback for a blank reason', Response.json({ error: ' ' }, { status: 500 }), 'Could not save'],
    ['the fallback for an HTML error page', new Response('<html>Bad gateway</html>', { status: 502 }), 'Could not save'],
  ])('throws %s', async (_name, response, message) => {
    answer(response);
    await expect(sendJson('/api/x', 'POST', {}, 'Could not save')).rejects.toThrow(message);
  });
});

describe('parseProgramList', () => {
  it.each([
    ['["BSIT"," BSCS ",""]', ['BSIT', 'BSCS']],
    ['BSIT, BSCS,,', ['BSIT', 'BSCS']],
    ['[1,{"name":"x"},"BSIT"]', ['BSIT']],
    ['[broken', ['[broken']],
    ['', []],
  ])('reads %s', (value, names) => expect(parseProgramList(value)).toEqual(names));
});

describe('InfoHint', () => {
  it('opens on a tap, which plain tooltips ignore, and closes with Escape', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const { container } = await renderClient(<InfoHint label="Subject info">A short headline</InfoHint>);
    const button = container.querySelector('button[aria-label="Subject info"]')!;
    expect(document.body).not.toHaveTextContent('A short headline');

    await act(async () => { button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' })); });
    await clickElement(button);
    expect(document.body).toHaveTextContent('A short headline');

    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(document.body).not.toHaveTextContent('A short headline');
  });
});
