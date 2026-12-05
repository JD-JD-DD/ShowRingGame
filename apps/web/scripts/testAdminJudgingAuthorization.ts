import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const routes = [
  ["app/api/admin/show-blocks/[blockId]/judge/route.ts", "judgeShowBlock", { blockId: "block" }],
  ["app/api/admin/show-days/[showDayId]/breeds/[breedCode2]/judge/route.ts", "judgeShowDayBreed", { showDayId: "day", breedCode2: "AB" }],
  ["app/api/admin/shows/[showId]/judge/route.ts", "judgeShowDay", { showId: "day" }],
] as const;

async function main() {
  for (const [path, serviceName, params] of routes) {
    for (const scenario of ["anonymous", "missing", "player", "banned", "closed", "admin"] as const) {
      let serviceCalls = 0;
      let userReads = 0;
      const userId = scenario === "anonymous" ? null : "user";
      const user = scenario === "missing" ? null : {
        isAdmin: scenario !== "player",
        moderationStatus: scenario === "banned" ? "BANNED" : "ACTIVE",
        kennel: { moderationStatus: scenario === "closed" ? "CLOSED" : "ACTIVE" },
      };
      const modules: Record<string, unknown> = {
        "next/server": { NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) } },
        "@/lib/session": { peekSessionUserId: async () => userId },
        "@/lib/db": { db: { user: { findUnique: async () => { userReads++; return user; } } } },
        "@/lib/gameClock": { getCurrentEpoch: () => 123 },
        "@/server/services/judging.service": { [serviceName]: async () => { serviceCalls++; return { eligibleEntryCount: 1 }; } },
      };
      const exports: { POST?: (request: Request, context: { params: Promise<typeof params> }) => Promise<{ status: number }> } = {};
      const source = readFileSync(resolve(process.cwd(), path), "utf8");
      const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
      runInNewContext(compiled, { exports, require: (id: string) => { assert.ok(id in modules, `unexpected import ${id}`); return modules[id]; }, console, URL });
      assert.ok(exports.POST);
      const response = await exports.POST(new Request("http://localhost/test", { method: "POST" }), { params: Promise.resolve(params) });
      assert.equal(response.status, scenario === "anonymous" ? 401 : scenario === "admin" ? 200 : 403, `${path}: ${scenario}`);
      assert.equal(serviceCalls, scenario === "admin" ? 1 : 0, `${path}: ${scenario} service calls`);
      assert.equal(userReads, scenario === "anonymous" ? 0 : 1, `${path}: ${scenario} user reads`);
    }
  }
  console.log("Admin judging authorization checks passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
