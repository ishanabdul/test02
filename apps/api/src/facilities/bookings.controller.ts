import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  BookingBody,
  BookingQuery,
  BookingsService,
  CancelBookingBody,
  UpdateBookingBody,
} from "./bookings.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T) => {
  res.setHeader("ETag", etag(v.version));
  return v;
};

@Controller("bookings")
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @RequirePermission("facility.read")
  @ApiDoc({ summary: "Facility bookings between two dates at the caller's branches", query: BookingQuery })
  @Get()
  list(@Access() access: AccessContext, @Query() q: unknown) {
    return this.bookings.list(access, parse(BookingQuery, q));
  }

  @RequirePermission("booking.write")
  @ApiDoc({
    summary: "Book a facility (refused if it overlaps a booking or a class)",
    body: BookingBody,
    status: 201,
  })
  @Post()
  async create(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.bookings.create(access, parse(BookingBody, body), meta));
  }

  @RequirePermission("booking.write")
  @ApiDoc({ summary: "Change a booking", body: UpdateBookingBody, ifMatch: true })
  @Patch(":id")
  async update(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.bookings.update(
        access,
        parse(Uuid, id),
        parseIfMatch(ifMatch),
        parse(UpdateBookingBody, body),
        meta,
      ),
    );
  }

  @RequirePermission("booking.write")
  @ApiDoc({ summary: "Cancel a booking (kept on record)", body: CancelBookingBody, ifMatch: true })
  @HttpCode(200)
  @Post(":id/cancel")
  async cancel(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(CancelBookingBody, body);
    return withEtag(
      res,
      await this.bookings.cancel(access, parse(Uuid, id), parseIfMatch(ifMatch), b.reason, meta),
    );
  }
}
