import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { shutdownServer } from './shutdown.js';

describe('server shutdown', () => {
  it('closes the HTTP listener and database', async () => {
    const server = createServer();
    const database = { close: vi.fn() };
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    await shutdownServer(server, database);

    expect(server.listening).toBe(false);
    expect(database.close).toHaveBeenCalledOnce();
  });
});
