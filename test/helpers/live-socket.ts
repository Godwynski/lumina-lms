import { act } from 'react';
import { vi } from 'vitest';

type LiveOp = 'INSERT' | 'UPDATE' | 'DELETE';
type BroadcastHandler = (message: { event: string; payload: unknown }) => void;
type FakeChannel = {
  topic: string;
  opts: unknown;
  handler?: BroadcastHandler;
  status?: (status: string) => void;
  on: (type: string, filter: unknown, handler: BroadcastHandler) => FakeChannel;
  subscribe: (status?: (status: string) => void) => FakeChannel;
};

/**
 * Stand-in for the Supabase Realtime socket (the external boundary): records joined topics and lets a
 * test deliver Broadcast-from-Database messages exactly as broadcast_change() sends them.
 */
export function createLiveSocket() {
  const channels = new Map<string, FakeChannel>();
  const socket = {
    channels,
    channel: vi.fn((topic: string, opts?: unknown) => {
      const channel: FakeChannel = {
        topic,
        opts,
        on(type, _filter, handler) {
          if (type === 'broadcast') channel.handler = handler;
          return channel;
        },
        subscribe(status) {
          channel.status = status;
          return channel;
        },
      };
      channels.set(topic, channel);
      return channel;
    }),
    removeChannel: vi.fn(async (channel: FakeChannel) => {
      channels.delete(channel.topic);
      return 'ok';
    }),
    /** Delivers one message on `topic` (e.g. 'lumina:staff'). */
    send: async (topic: string, table: string, op: LiveOp, rows: Record<string, unknown>[] = [{}]) => {
      await act(async () => {
        channels.get(topic)?.handler?.({ event: table, payload: { op, rows } });
      });
    },
    /** Reports a (re)join of every topic, as the Realtime client does after connecting. */
    join: async () => {
      await act(async () => {
        for (const channel of [...channels.values()]) channel.status?.('SUBSCRIBED');
      });
    },
    reset: () => {
      channels.clear();
      socket.channel.mockClear();
      socket.removeChannel.mockClear();
    },
  };
  return socket;
}

export type LiveSocket = ReturnType<typeof createLiveSocket>;

/** One shared socket per test file: mock '@/lib/supabase/client' with its channel/removeChannel. */
export const liveSocket = createLiveSocket();
