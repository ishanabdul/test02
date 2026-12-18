import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Problems } from "../common/problem.js";
import { dateOnly, Uuid } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { branchToday } from "../enrolments/enrolments.service.js";
import { D, money } from "../finance/ledger.js";
import type { NotificationLog } from "../generated/prisma/client.js";
import { MESSAGE_CHANNEL, type MessageChannel } from "./ports.js";
import { render, TEMPLATES, type TemplateKey } from "./templates.js";

export const StudentMessageBody = z.strictObject({ template: z.enum(["fee_reminder", "membership_ending"]) });
export const MessageQuery = z.object({ branchId: Uuid.optional(), studentId: Uuid.optional() });

const dto = (n: NotificationLog & { student?: { firstName: string; lastName: string } | null }) => ({
  id: n.id,
  branchId: n.branchId,
  studentId: n.studentId,
  studentName: n.student ? `${n.student.firstName} ${n.student.lastName}` : null,
  guardianId: n.guardianId,
  channel: n.channel,
  template: n.templateKey,
  templateLabel: TEMPLATES[n.templateKey as TemplateKey]?.label ?? n.templateKey,
  recipient: n.recipient,
  body: n.body,
  status: n.status,
  skipReason: n.skipReason,
  provider: n.provider,
  createdAt: n.createdAt.toISOString(),
});

type Target = { studentId: string; vars: Record<string, string> };

/**
 * Messages to guardians (NTF-001..003). Each guardian gets WhatsApp only with a recorded opt-in,
 * otherwise email if there is an address; anyone else is logged as skipped. Every attempt is logged.
 * With the "log" provider nothing is sent: the entry says "simulated".
 */
@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_CHANNEL) private readonly channel: MessageChannel,
  ) {}

  get testMode() {
    return this.channel.isTest;
  }

  async list(access: AccessContext, q: z.infer<typeof MessageQuery>) {
    const scope = access.resolveBranchFilter(
      access.hasAnywhere("message.send") ? "message.send" : "audit.read",
      q.branchId ? [q.branchId] : undefined,
    );
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.notificationLog.findMany({
        where: {
          ...(scope === "all" ? {} : { branchId: { in: [...scope] } }),
          ...(q.studentId ? { studentId: q.studentId } : {}),
        },
        include: { student: { select: { firstName: true, lastName: true } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      return { testMode: this.channel.isTest, provider: this.channel.provider, data: rows.map(dto) };
    });
  }

  /** A fee reminder or membership-ending note about one student, to their guardians. */
  async sendAboutStudent(
    access: AccessContext,
    studentId: string,
    template: "fee_reminder" | "membership_ending",
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.student.findUnique({ where: { id: studentId } });
      if (!s || !access.can("student.read", s.registeredBranchId)) throw Problems.notFound("Student");
      access.requireAt("message.send", s.registeredBranchId);
      const vars: Record<string, string> = {};
      if (template === "fee_reminder") {
        const owed = await tx.$queryRaw<{ currency: string; owed: string }[]>`
          SELECT i.currency, sum(i.total - coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0))::text AS owed
          FROM invoices i WHERE i.student_id = ${studentId}::uuid AND i.status = 'issued'
          GROUP BY i.currency`;
        const parts = owed
          .filter((o) => D(o.owed).gt(0))
          .map((o) => `${o.currency} ${money(o.owed, o.currency)}`);
        if (!parts.length)
          throw Problems.business(
            "NOTHING_OWED",
            "This student owes nothing, so there is nothing to remind about",
          );
        vars.amount = parts.join(" and ");
      } else {
        const today = await branchToday(tx, s.registeredBranchId);
        const m = await tx.membership.findFirst({
          where: { studentId, status: "active", endDate: { gte: new Date(`${today}T00:00:00Z`) } },
          orderBy: { endDate: "asc" },
        });
        if (!m) throw Problems.business("NO_MEMBERSHIP", "This student has no current membership");
        vars.plan = m.planName;
        vars.date = dateOnly(m.endDate)!;
      }
      const results = await this.deliver(
        tx,
        access,
        s.registeredBranchId,
        template,
        [{ studentId, vars }],
        template === "fee_reminder",
      );
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: s.registeredBranchId,
        action: `message.${template}`,
        entity: "student",
        entityId: studentId,
        after: { results: results.map((r) => ({ id: r.id, status: r.status })) },
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return { testMode: this.channel.isTest, data: results };
    });
  }

  /** Tell the guardians of a cancelled session's class members (OD-035: only when staff choose to). */
  async notifyCancellation(access: AccessContext, sessionId: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const [s] = await tx.$queryRaw<
        {
          id: string;
          branch_id: string;
          class_id: string;
          class_name: string;
          local_date: Date;
          start_time: string;
          status: string;
          cancel_reason: string | null;
          timezone: string;
          starts_at: Date;
        }[]
      >`SELECT cs.id, cs.branch_id, cs.class_id, c.name AS class_name, cs.local_date, cs.status, cs.cancel_reason, cs.starts_at,
               b.timezone, to_char(cs.starts_at AT TIME ZONE b.timezone, 'HH24:MI') AS start_time
        FROM class_sessions cs JOIN classes c ON c.id = cs.class_id JOIN branches b ON b.id = cs.branch_id
        WHERE cs.id = ${sessionId}::uuid`;
      if (!s || !(access.can("class.read", s.branch_id) || access.can("class.read_assigned", s.branch_id)))
        throw Problems.notFound("Session");
      access.requireAt("message.send", s.branch_id);
      if (s.status !== "cancelled")
        throw Problems.conflict("NOT_CANCELLED", "Only a cancelled session can be announced");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`notify:${sessionId}`}))`;
      const already = await tx.auditLog.findFirst({
        where: { action: "message.class_cancelled", entityId: sessionId },
      });
      if (already)
        throw Problems.conflict("ALREADY_NOTIFIED", "Guardians were already told about this cancellation");
      const members = await tx.classMember.findMany({
        where: {
          classId: s.class_id,
          joinedOn: { lte: s.local_date },
          OR: [{ leftOn: null }, { leftOn: { gte: s.local_date } }],
        },
        select: { studentId: true },
      });
      const date = dateOnly(s.local_date)!;
      const reason = (s.cancel_reason ?? "").replace(/^Rescheduled: /, "moved to another time, ");
      const results = await this.deliver(
        tx,
        access,
        s.branch_id,
        "class_cancelled",
        [...new Set(members.map((m) => m.studentId))].map((studentId) => ({
          studentId,
          vars: { class: s.class_name, date, time: s.start_time, reason: reason || "no reason given" },
        })),
        false,
      );
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: s.branch_id,
        action: "message.class_cancelled",
        entity: "class_session",
        entityId: sessionId,
        after: { messages: results.length },
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return { testMode: this.channel.isTest, data: results };
    });
  }

  private async deliver(
    tx: Tx,
    access: AccessContext,
    branchId: string,
    template: TemplateKey,
    targets: Target[],
    billing: boolean,
  ) {
    const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId } });
    const out = [];
    for (const t of targets) {
      const student = await tx.student.findUniqueOrThrow({ where: { id: t.studentId } });
      const links = await tx.studentGuardian.findMany({
        where: { studentId: t.studentId, endedAt: null },
        include: { guardian: true },
        orderBy: { createdAt: "asc" },
      });
      // Billing guardians get fee reminders; primary guardians get the rest; else everyone linked.
      const chosen = links.filter((l) => (billing ? l.isBilling : l.isPrimary));
      const to = chosen.length ? chosen : links;
      if (!to.length) {
        out.push(
          await this.log(tx, access, {
            branchId,
            studentId: t.studentId,
            guardianId: null,
            channel: "whatsapp",
            template,
            recipient: null,
            body: "",
            skip: "The student has no guardian on record",
          }),
        );
        continue;
      }
      for (const l of to) {
        const g = l.guardian;
        const body = render(template, {
          ...t.vars,
          guardian: g.fullName,
          student: `${student.firstName} ${student.lastName}`,
          branch: branch.name,
        });
        const channel: "whatsapp" | "email" | null =
          g.preferredChannel === "email" && g.email
            ? "email"
            : g.whatsappOptIn
              ? "whatsapp"
              : g.email
                ? "email"
                : null;
        if (!channel) {
          out.push(
            await this.log(tx, access, {
              branchId,
              studentId: t.studentId,
              guardianId: g.id,
              channel: "whatsapp",
              template,
              recipient: null,
              body,
              skip: "No WhatsApp opt-in and no email address",
            }),
          );
          continue;
        }
        const recipient = channel === "whatsapp" ? g.phone : g.email!;
        const r = await this.channel.send({ channel, templateKey: template, locale: "en", recipient, body });
        out.push(
          await this.log(tx, access, {
            branchId,
            studentId: t.studentId,
            guardianId: g.id,
            channel,
            template,
            recipient,
            body,
            status: r.status,
            providerMessageId: r.providerMessageId,
            error: r.error,
          }),
        );
      }
    }
    return out;
  }

  private async log(
    tx: Tx,
    access: AccessContext,
    d: {
      branchId: string;
      studentId: string | null;
      guardianId: string | null;
      channel: string;
      template: string;
      recipient: string | null;
      body: string;
      skip?: string;
      status?: string;
      providerMessageId?: string | null;
      error?: string | null;
    },
  ) {
    const row = await tx.notificationLog.create({
      data: {
        branchId: d.branchId,
        studentId: d.studentId,
        guardianId: d.guardianId,
        channel: d.channel,
        templateKey: d.template,
        recipient: d.recipient,
        body: d.body,
        status: d.skip ? "skipped" : d.status!,
        skipReason: d.skip ?? null,
        provider: this.channel.provider,
        providerMessageId: d.providerMessageId ?? null,
        error: d.error ?? null,
        createdBy: access.userId,
      },
    });
    return dto(row);
  }
}
