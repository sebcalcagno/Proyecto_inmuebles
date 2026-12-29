import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const { pending, runDueSearches } = vi.hoisted(() => ({
  pending: [] as (() => Promise<void>)[],
  runDueSearches: vi.fn(async () => []),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (cb: () => Promise<void>) => void pending.push(cb),
}));
vi.mock("../../core/run", () => ({ runDueSearches }));
vi.mock("../../lib/deps", () => ({ runDeps: () => ({}) }));

const { POST } = await import("../../app/api/cron/runs/route");
const call = (authorization?: string) =>
  POST(new NextRequest("https://buscador.test/api/cron/runs", { method: "POST", headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  pending.length = 0;
  runDueSearches.mockClear();
  vi.stubEnv("CRON_SECRET", "s3cret");
});

it("rejects calls without the secret, and every call when it isn't configured", async () => {
  expect((await call()).status).toBe(401);
  expect((await call("Bearer nope")).status).toBe(401);
  vi.stubEnv("CRON_SECRET", "");
  expect((await call("Bearer ")).status).toBe(401);
  expect(pending).toHaveLength(0);
});

it("answers 202 before running the due searches", async () => {
  expect((await call("Bearer s3cret")).status).toBe(202);
  expect(runDueSearches).not.toHaveBeenCalled();
  await pending[0]!();
  expect(runDueSearches).toHaveBeenCalledOnce();
});
