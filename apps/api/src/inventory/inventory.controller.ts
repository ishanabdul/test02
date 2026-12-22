import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  AdjustBody,
  InventoryService,
  ItemBody,
  MovementQuery,
  ReceiptBody,
  SaleBody,
  StockQuery,
  SupplierBody,
  TransferBody,
  UpdateItemBody,
  UpdateSupplierBody,
} from "./inventory.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T) => {
  res.setHeader("ETag", etag(v.version));
  return v;
};

@Controller()
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @RequireAnyPermission("inventory.read", "inventory.write")
  @ApiDoc({ summary: "The item catalogue" })
  @Get("inventory/items")
  items(@Access() access: AccessContext) {
    return this.inventory.listItems(access);
  }

  @RequirePermission("inventory.catalogue.manage")
  @ApiDoc({ summary: "Add an item to the catalogue (organisation-wide)", body: ItemBody, status: 201 })
  @Post("inventory/items")
  async createItem(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.inventory.createItem(access, parse(ItemBody, body), meta));
  }

  @RequirePermission("inventory.catalogue.manage")
  @ApiDoc({ summary: "Change an item", body: UpdateItemBody, ifMatch: true })
  @Patch("inventory/items/:id")
  async updateItem(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.inventory.updateItem(
        access,
        parse(Uuid, id),
        parseIfMatch(ifMatch),
        parse(UpdateItemBody, body),
        meta,
      ),
    );
  }

  @RequireAnyPermission("inventory.read", "inventory.write")
  @ApiDoc({ summary: "Suppliers" })
  @Get("inventory/suppliers")
  suppliers(@Access() access: AccessContext) {
    return this.inventory.listSuppliers(access);
  }

  @RequirePermission("inventory.catalogue.manage")
  @ApiDoc({ summary: "Add a supplier", body: SupplierBody, status: 201 })
  @Post("inventory/suppliers")
  async createSupplier(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.inventory.createSupplier(access, parse(SupplierBody, body), meta));
  }

  @RequirePermission("inventory.catalogue.manage")
  @ApiDoc({ summary: "Change a supplier", body: UpdateSupplierBody, ifMatch: true })
  @Patch("inventory/suppliers/:id")
  async updateSupplier(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.inventory.updateSupplier(
        access,
        parse(Uuid, id),
        parseIfMatch(ifMatch),
        parse(UpdateSupplierBody, body),
        meta,
      ),
    );
  }

  @RequirePermission("inventory.read")
  @ApiDoc({ summary: "Stock on hand and its value per branch", query: StockQuery })
  @Get("inventory/stock")
  stock(@Access() access: AccessContext, @Query() q: unknown) {
    return this.inventory.stock(access, parse(StockQuery, q));
  }

  @RequirePermission("inventory.read")
  @ApiDoc({ summary: "Latest stock movements (up to 200)", query: MovementQuery })
  @Get("inventory/movements")
  movements(@Access() access: AccessContext, @Query() q: unknown) {
    return this.inventory.movements(access, parse(MovementQuery, q));
  }

  @RequirePermission("inventory.write")
  @ApiDoc({
    summary: "Record stock received (posts stock against the payment method)",
    body: ReceiptBody,
    status: 201,
  })
  @Post("inventory/receipts")
  receive(@Access() access: AccessContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.inventory.receive(access, parse(ReceiptBody, body), meta);
  }

  @RequirePermission("inventory.write")
  @ApiDoc({
    summary: "Give stock out or correct a count (a reason is required)",
    body: AdjustBody,
    status: 201,
  })
  @Post("inventory/adjustments")
  adjust(@Access() access: AccessContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.inventory.adjust(access, parse(AdjustBody, body), meta);
  }

  @RequirePermission("inventory.write")
  @ApiDoc({
    summary: "Move stock between two branches (needs stock rights at both)",
    body: TransferBody,
    status: 201,
  })
  @Post("inventory/transfers")
  transfer(@Access() access: AccessContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.inventory.transfer(access, parse(TransferBody, body), meta);
  }

  @RequirePermission("inventory.write")
  @ApiDoc({
    summary: "Sell items to a student (issues an invoice at their home branch)",
    body: SaleBody,
    status: 201,
  })
  @Post("students/:id/sales")
  sell(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    return this.inventory.sell(access, parse(Uuid, id), parse(SaleBody, body), meta);
  }
}
