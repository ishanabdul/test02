import { type DynamicModule, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AccessService } from "./access/access.service.js";
import { AuditController } from "./audit/audit.controller.js";
import { AuditService } from "./audit/audit.service.js";
import { AuthController } from "./auth/auth.controller.js";
import { CatalogueController } from "./catalogue/catalogue.controller.js";
import { AttendanceController } from "./attendance/attendance.controller.js";
import { AttendanceService } from "./attendance/attendance.service.js";
import { BillingService } from "./finance/billing.service.js";
import { FinanceController } from "./finance/finance.controller.js";
import { PayrollController } from "./payroll/payroll.controller.js";
import { BookingsController } from "./facilities/bookings.controller.js";
import { BookingsService } from "./facilities/bookings.service.js";
import { InventoryController } from "./inventory/inventory.controller.js";
import { InventoryService } from "./inventory/inventory.service.js";
import { AccountingExportService } from "./integrations/accounting-export.service.js";
import { makeGateway, makeMessageChannel } from "./integrations/adapters.js";
import { IntegrationsController } from "./integrations/integrations.controller.js";
import { MessagesService } from "./integrations/messages.service.js";
import { OnlinePaymentsService } from "./integrations/online-payments.service.js";
import { MESSAGE_CHANNEL, PAYMENT_GATEWAY } from "./integrations/ports.js";
import { ImportsController } from "./imports/imports.controller.js";
import { ImportsService } from "./imports/imports.service.js";
import { PayrollService } from "./payroll/payroll.service.js";
import { FinanceService } from "./finance/finance.service.js";
import { MembershipsController } from "./memberships/memberships.controller.js";
import { MembershipsService } from "./memberships/memberships.service.js";
import { ClassesController } from "./classes/classes.controller.js";
import { EnrolmentsController } from "./enrolments/enrolments.controller.js";
import { EnrolmentsService } from "./enrolments/enrolments.service.js";
import { ClassesService } from "./classes/classes.service.js";
import { CatalogueService } from "./catalogue/catalogue.service.js";
import { AuthGuard } from "./auth/auth.guard.js";
import { AuthService } from "./auth/auth.service.js";
import { SessionService } from "./auth/session.service.js";
import { BranchesController } from "./branches/branches.controller.js";
import { BranchesService } from "./branches/branches.service.js";
import { ProblemFilter } from "./common/problem.filter.js";
import { ENV, type Env } from "./config/env.js";
import { PrismaService } from "./database/prisma.service.js";
import { HealthController } from "./health/health.controller.js";
import { OverviewController } from "./overview/overview.controller.js";
import { DashboardService } from "./overview/dashboard.service.js";
import { OverviewService } from "./overview/overview.service.js";
import { StaffController } from "./staff/staff.controller.js";
import { StaffService } from "./staff/staff.service.js";
import { StudentsController } from "./students/students.controller.js";
import { StudentsService } from "./students/students.service.js";
import { UsersController } from "./users/users.controller.js";
import { UsersService } from "./users/users.service.js";

/** Every HTTP controller (also used to build the OpenAPI document). */
export const CONTROLLERS = [
  HealthController,
  AuthController,
  BranchesController,
  StaffController,
  UsersController,
  AuditController,
  OverviewController,
  StudentsController,
  CatalogueController,
  ClassesController,
  EnrolmentsController,
  AttendanceController,
  MembershipsController,
  FinanceController,
  PayrollController,
  BookingsController,
  InventoryController,
  IntegrationsController,
  ImportsController,
] as const;

@Module({})
export class AppModule {
  static forRoot(env: Env, opts: { throttle?: boolean } = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        // In-memory rate limiting per instance. A shared Redis store is needed once the API runs
        // on more than one instance (docs/DEPLOYMENT.md).
        ThrottlerModule.forRoot({
          throttlers: [{ name: "default", ttl: 60_000, limit: 300 }],
          skipIf: () => opts.throttle === false,
        }),
      ],
      controllers: [...CONTROLLERS],
      providers: [
        { provide: ENV, useValue: env },
        PrismaService,
        AccessService,
        AuditService,
        SessionService,
        AuthService,
        BranchesService,
        StaffService,
        UsersService,
        OverviewService,
        DashboardService,
        StudentsService,
        CatalogueService,
        ClassesService,
        EnrolmentsService,
        AttendanceService,
        MembershipsService,
        BillingService,
        FinanceService,
        PayrollService,
        BookingsService,
        InventoryService,
        MessagesService,
        OnlinePaymentsService,
        AccountingExportService,
        ImportsService,
        { provide: PAYMENT_GATEWAY, useValue: makeGateway(env) },
        { provide: MESSAGE_CHANNEL, useValue: makeMessageChannel(env) },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ProblemFilter },
      ],
    };
  }
}
