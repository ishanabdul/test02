import { Injectable } from "@nestjs/common";
import { minorUnits } from "@redbelt/shared";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { Problems } from "../common/problem.js";
import { IsoDate, Reason, toDate, Uuid } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { checkPlaces, Amount } from "../finance/finance.schemas.js";
import { money } from "../finance/ledger.js";
import type { FacilityBooking } from "../generated/prisma/client.js";

const Text = (max: number) => z.string().trim().min(1).max(max);
const Instant = z.iso.datetime({
  offset: true,
  message: "Use an ISO date-time such as 2026-12-20T16:00:00+04:00",
});

export const BookingBody = z
  .strictObject({
    facilityId: Uuid,
    startsAt: Instant,
    endsAt: Instant,
    kind: z.enum(["internal", "external"]),
    title: Text(120),
    customerName: z.string().trim().max(120).optional(),
    customerPhone: z.string().trim().max(40).optional(),
    employeeId: Uuid.optional(),
    price: Amount.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => Date.parse(v.endsAt) > Date.parse(v.startsAt), {
    path: ["endsAt"],
    message: "Must be after the start",
  })
  .refine((v) => Date.parse(v.endsAt) - Date.parse(v.startsAt) <= 24 * 3600_000, {
    path: ["endsAt"],
    message: "At most 24 hours",
  })
  .refine((v) => v.kind === "internal" || !!v.customerName, {
    path: ["customerName"],
    message: "Give the customer's name for an outside booking",
  });

export const UpdateBookingBody = z
  .strictObject({
    startsAt: Instant.optional(),
    endsAt: Instant.optional(),
    title: Text(120).optional(),
    customerName: z.string().trim().max(120).nullable().optional(),
    customerPhone: z.string().trim().max(40).nullable().optional(),
    employeeId: Uuid.nullable().optional(),
    price: Amount.optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const CancelBookingBody = z.strictObject({ reason: Reason });

export const BookingQuery = z.object({
  branchId: Uuid.optional(),
  facilityId: Uuid.optional(),
  from: IsoDate,
  to: IsoDate,
  status: z.enum(["booked", "cancelled", "all"]).default("booked"),
});

const dto = (
  b: FacilityBooking & { facility?: { name: string } | null; employee?: { fullName: string } | null },
) => ({
  id: b.id,
  branchId: b.branchId,
  facilityId: b.facilityId,
  facilityName: b.facility?.name ?? null,
  startsAt: b.startsAt.toISOString(),
  endsAt: b.endsAt.toISOString(),
  kind: b.kind,
  title: b.title,
  customerName: b.customerName,
  customerPhone: b.customerPhone,
  employeeId: b.employeeId,
  employeeName: b.employee?.fullName ?? null,
  price: money(b.price, b.currency)!,
  currency: b.currency,
  status: b.status,
  cancelReason: b.cancelReason,
  note: b.note,
  version: b.version,
});

/** Turn the database's overlap refusals into clear answers. */
function overlapProblem(e: unknown): never {
  const m = String((e as Error)?.message ?? "");
  if (m.includes("facility_bookings_no_overlap"))
    throw Problems.conflict("FACILITY_BOOKED", "The facility is already booked at that time");
  if (m.includes("the facility has a class then"))
    throw Problems.conflict("FACILITY_HAS_CLASS", "A class uses the facility at that time");
  throw e;
}

/** Facility bookings: internal use or outside hire, never overlapping bookings or classes (FAC-001..004). */
@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(access: AccessContext, q: z.infer<typeof BookingQuery>) {
    const scope = access.resolveBranchFilter("facility.read", q.branchId ? [q.branchId] : undefined);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.facilityBooking.findMany({
        where: {
          ...(scope === "all" ? {} : { branchId: { in: [...scope] } }),
          ...(q.facilityId ? { facilityId: q.facilityId } : {}),
          ...(q.status === "all" ? {} : { status: q.status }),
          startsAt: { lt: new Date(toDate(q.to).getTime() + 2 * 86_400_000) },
          endsAt: { gt: new Date(toDate(q.from).getTime() - 86_400_000) },
        },
        include: { facility: { select: { name: true } }, employee: { select: { fullName: true } } },
        orderBy: { startsAt: "asc" },
        take: 500,
      });
      return { data: rows.map(dto) };
    });
  }

  async create(access: AccessContext, body: z.infer<typeof BookingBody>, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const f = await tx.facility.findUnique({ where: { id: body.facilityId }, include: { branch: true } });
      if (!f || !access.can("facility.read", f.branchId)) throw Problems.notFound("Facility");
      access.requireAt("booking.write", f.branchId);
      if (!f.isActive) throw Problems.conflict("FACILITY_INACTIVE", "This facility is not in use");
      const currency = f.branch.currency;
      if (body.price && !checkPlaces(body.price, currency))
        throw Problems.validation([
          { path: "price", message: `At most ${minorUnits(currency)} decimal places` },
        ]);
      if (body.employeeId) await this.checkCoach(tx, body.employeeId, f.branchId, body.startsAt);
      try {
        const row = await tx.facilityBooking.create({
          data: {
            branchId: f.branchId,
            facilityId: f.id,
            startsAt: new Date(body.startsAt),
            endsAt: new Date(body.endsAt),
            kind: body.kind,
            title: body.title,
            customerName: body.customerName || null,
            customerPhone: body.customerPhone || null,
            employeeId: body.employeeId ?? null,
            price: body.price ?? "0",
            currency,
            note: body.note || null,
            createdBy: access.userId,
            updatedBy: access.userId,
          },
          include: { facility: { select: { name: true } }, employee: { select: { fullName: true } } },
        });
        await this.log(tx, access, meta, "booking.created", row.id, null, dto(row), row.branchId);
        return dto(row);
      } catch (e) {
        overlapProblem(e);
      }
    });
  }

  async update(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateBookingBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const b = await tx.facilityBooking.findUnique({ where: { id } });
      if (!b || !access.can("facility.read", b.branchId)) throw Problems.notFound("Booking");
      access.requireAt("booking.write", b.branchId);
      await lockVersion(tx, "facility_bookings", id, version, "Booking");
      if (b.status !== "booked")
        throw Problems.conflict("BOOKING_CANCELLED", "A cancelled booking cannot change");
      const startsAt = body.startsAt ? new Date(body.startsAt) : b.startsAt;
      const endsAt = body.endsAt ? new Date(body.endsAt) : b.endsAt;
      if (endsAt <= startsAt || endsAt.getTime() - startsAt.getTime() > 24 * 3600_000)
        throw Problems.validation([
          { path: "endsAt", message: "Must be after the start and within 24 hours" },
        ]);
      if (b.kind === "external" && body.customerName !== undefined && !body.customerName?.trim())
        throw Problems.validation([
          { path: "customerName", message: "An outside booking needs the customer's name" },
        ]);
      if (body.price && !checkPlaces(body.price, b.currency))
        throw Problems.validation([
          { path: "price", message: `At most ${minorUnits(b.currency)} decimal places` },
        ]);
      if (body.employeeId) await this.checkCoach(tx, body.employeeId, b.branchId, startsAt.toISOString());
      try {
        const after = await tx.facilityBooking.update({
          where: { id },
          data: {
            startsAt,
            endsAt,
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.customerName !== undefined ? { customerName: body.customerName || null } : {}),
            ...(body.customerPhone !== undefined ? { customerPhone: body.customerPhone || null } : {}),
            ...(body.employeeId !== undefined ? { employeeId: body.employeeId } : {}),
            ...(body.price !== undefined ? { price: body.price } : {}),
            ...(body.note !== undefined ? { note: body.note || null } : {}),
            version: { increment: 1 },
            updatedAt: new Date(),
            updatedBy: access.userId,
          },
          include: { facility: { select: { name: true } }, employee: { select: { fullName: true } } },
        });
        await this.log(tx, access, meta, "booking.updated", id, dto(b), dto(after), b.branchId);
        return dto(after);
      } catch (e) {
        overlapProblem(e);
      }
    });
  }

  async cancel(access: AccessContext, id: string, version: number, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const b = await tx.facilityBooking.findUnique({ where: { id } });
      if (!b || !access.can("facility.read", b.branchId)) throw Problems.notFound("Booking");
      access.requireAt("booking.write", b.branchId);
      await lockVersion(tx, "facility_bookings", id, version, "Booking");
      if (b.status !== "booked")
        throw Problems.conflict("BOOKING_CANCELLED", "This booking is already cancelled");
      const after = await tx.facilityBooking.update({
        where: { id },
        data: {
          status: "cancelled",
          cancelReason: reason,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
        include: { facility: { select: { name: true } }, employee: { select: { fullName: true } } },
      });
      await this.log(tx, access, meta, "booking.cancelled", id, dto(b), dto(after), b.branchId, reason);
      return dto(after);
    });
  }

  /** A coach or referee given a booking must work at that branch on that day (FAC-003). */
  private async checkCoach(tx: Tx, employeeId: string, branchId: string, at: string) {
    // The branch's own calendar day for that moment, not the UTC day.
    const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { timezone: true } });
    const day = toDate(new Intl.DateTimeFormat("en-CA", { timeZone: branch.timezone }).format(new Date(at)));
    const a = await tx.employeeBranchAssignment.findFirst({
      where: {
        employeeId,
        branchId,
        startDate: { lte: day },
        OR: [{ endDate: null }, { endDate: { gte: day } }],
      },
    });
    if (!a)
      throw Problems.validation([
        { path: "employeeId", message: "Choose someone who works at this branch then" },
      ]);
  }

  private log(
    tx: Tx,
    access: AccessContext,
    meta: RequestMeta,
    action: string,
    id: string,
    before: unknown,
    after: unknown,
    branchId: string,
    reason: string | null = null,
  ) {
    return this.audit.record(tx, {
      actorUserId: access.userId,
      branchId,
      action,
      entity: "facility_booking",
      entityId: id,
      before: before ?? undefined,
      after: after ?? undefined,
      reason,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }
}
