import { Controller, Get, Query } from "@nestjs/common";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import { Access } from "../common/request.decorators.js";
import { BranchIdsQuery } from "../common/schemas.js";
import { parse } from "../common/validation.js";
import { DashboardService } from "./dashboard.service.js";
import { ApiDoc } from "../openapi/doc.js";
import { OverviewService } from "./overview.service.js";

const DashboardQuery = z.object({ branchId: BranchIdsQuery });

@Controller()
export class OverviewController {
  constructor(
    private readonly overview: OverviewService,
    private readonly dashboard: DashboardService,
  ) {}

  @RequirePermission("branch.read")
  @ApiDoc({ summary: "Home-page summary: branch counts, staff and managers per active branch" })
  @Get("overview")
  get(@Access() access: AccessContext) {
    return this.overview.get(access);
  }

  @RequirePermission("branch.read")
  @ApiDoc({
    summary:
      "Dashboard counts (students, today, attendance, memberships), each limited to its permission's branches",
    query: DashboardQuery,
  })
  @Get("dashboard")
  getDashboard(@Access() access: AccessContext, @Query() query: unknown) {
    return this.dashboard.get(access, parse(DashboardQuery, query).branchId);
  }
}
