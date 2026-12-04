import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer } from "../../src/http/server.js";
import { createTestApp } from "../helpers.js";

// starts the API on a free port with the test app and gives back small helpers to call it
export async function startApi() {
  const server: Server = await new Promise((resolve) => {
    const s = createServer(createTestApp()).listen(0, () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://localhost:${port}`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
    const res = await fetch(baseUrl + path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  }

  return {
    get: (path: string) => call("GET", path),
    post: (path: string, body?: unknown) => call("POST", path, body),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export type Api = Awaited<ReturnType<typeof startApi>>;
