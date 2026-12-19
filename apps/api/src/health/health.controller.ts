import { Controller, Get, HttpCode } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../access/decorators.js";
import { ProblemError } from "../common/problem.js";
import { PrismaService } from "../database/prisma.service.js";
import { ApiDoc } from "../openapi/doc.js";

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @SkipThrottle()
  @ApiDoc({ summary: "Liveness and database check" })
  @Get()
  @HttpCode(200)
  async health() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ProblemError(503, "UNAVAILABLE", "Database unavailable");
    }
    return { status: "ok" };
  }
}
