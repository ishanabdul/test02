import { Controller, Get } from "@nestjs/common";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import { Access } from "../common/request.decorators.js";
import { OverviewService } from "./overview.service.js";
import { ApiDoc } from "../openapi/doc.js";

@Controller("overview")
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @RequirePermission("branch.read")
  @ApiDoc({ summary: "Home-page summary: branch counts, staff and managers per active branch" })
  @Get()
  get(@Access() access: AccessContext) {
    return this.overview.get(access);
  }
}
