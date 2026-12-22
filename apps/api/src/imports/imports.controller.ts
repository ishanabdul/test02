import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import { CommitBody, ImportsService, RollbackBody, UploadQuery } from "./imports.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T) => {
  res.setHeader("ETag", etag(v.version));
  return v;
};
const csv = (res: Response, name: string, body: string) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  return body;
};

@Controller("imports")
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @RequireAnyPermission("import.run", "import.approve")
  @ApiDoc({ summary: "Imports, newest first (organisation-wide)" })
  @Get()
  list(@Access() access: AccessContext) {
    return this.imports.list(access);
  }

  @RequirePermission("import.run")
  @ApiDoc({ summary: "A CSV template with the columns the student import reads" })
  @Get("template")
  async template(@Access() access: AccessContext, @Res({ passthrough: true }) res: Response) {
    return csv(res, "students-import-template.csv", await this.imports.template(access));
  }

  @RequirePermission("import.run")
  @ApiDoc({
    summary: "Upload a CSV file (Content-Type: text/csv) and check every row; nothing is created yet",
    query: UploadQuery,
    status: 201,
  })
  @Post()
  async upload(
    @Access() access: AccessContext,
    @Query() q: unknown,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.imports.upload(access, parse(UploadQuery, q), body, meta));
  }

  @RequireAnyPermission("import.run", "import.approve")
  @ApiDoc({ summary: "One import with every row and what was found" })
  @Get(":id")
  async get(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.imports.get(access, parse(Uuid, id)));
  }

  @RequireAnyPermission("import.run", "import.approve")
  @ApiDoc({ summary: "Rows that will not be imported, with reasons, as CSV" })
  @Get(":id/rejects")
  async rejects(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return csv(res, "import-rejects.csv", await this.imports.rejects(access, parse(Uuid, id)));
  }

  @RequirePermission("import.approve")
  @ApiDoc({ summary: "Approve and create the checked rows in one go", body: CommitBody, ifMatch: true })
  @HttpCode(200)
  @Post(":id/commit")
  async commit(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.imports.commit(
        access,
        parse(Uuid, id),
        parseIfMatch(ifMatch),
        parse(CommitBody, body ?? {}),
        meta,
      ),
    );
  }

  @RequirePermission("import.run")
  @ApiDoc({ summary: "Drop a checked import without creating anything", ifMatch: true })
  @HttpCode(200)
  @Post(":id/discard")
  async discard(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.imports.discard(access, parse(Uuid, id), parseIfMatch(ifMatch), meta));
  }

  @RequirePermission("import.approve")
  @ApiDoc({
    summary: "Undo an import while nothing depends on it (withdraws; deletes nothing)",
    body: RollbackBody,
    ifMatch: true,
  })
  @HttpCode(200)
  @Post(":id/rollback")
  async rollback(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.imports.rollback(
        access,
        parse(Uuid, id),
        parseIfMatch(ifMatch),
        parse(RollbackBody, body).reason,
        meta,
      ),
    );
  }
}
