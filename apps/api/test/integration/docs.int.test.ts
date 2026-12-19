import request from "supertest";
import { inject } from "vitest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.factory.js";
import { loadEnv } from "../../src/config/env.js";

async function appFor(nodeEnv: "test" | "production") {
  const env = loadEnv({
    NODE_ENV: nodeEnv,
    DATABASE_URL: inject("appUrl"),
    WEB_ORIGINS: "http://localhost:3000",
  });
  const app = await createApp(env, { throttle: false, logger: false });
  await app.init();
  return app;
}

describe("GET /api/docs (OpenAPI)", () => {
  it("is served outside production", async () => {
    const app = await appFor("test");
    const res = await request(app.getHttpServer()).get("/api/docs").expect(200);
    expect(res.body.openapi).toBe("3.1.0");
    expect(res.body.paths["/api/v1/overview"].get["x-permission"]).toBe("branch.read");
    await app.close();
  });

  it("is not served in production", async () => {
    const app = await appFor("production");
    expect((await request(app.getHttpServer()).get("/api/docs")).status).toBe(404);
    await app.close();
  });
});
