import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { toOffset } from '../../common/pagination.dto';
import { OrderQueryDto } from './dto/order-query.dto';
import { canActorCancel, OrderStatus } from './order-state-machine';

export interface OrderRow {
  id: string;
  order_number: string;
  customer_id: string;
  store_id: string;
  store_name: string | null;
  driver_id: string | null;
  status: string;
  payment_method: string;
  payment_status: string;
  currency: string;
  subtotal: string | number;
  delivery_fee: string | number;
  discount_total: string | number;
  total: string | number;
  customer_notes: string | null;
  delivery_address_text: string;
  recipient_name: string;
  recipient_phone: string;
  placed_at: Date | null;
  delivered_at: Date | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  reject_reason: string | null;
  cancellation_actor?: string | null;
  cancellation_reason_code?: string | null;
  cancellation_note?: string | null;
  created_at: Date;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  variant_name: string | null;
  unit_price: string | number;
  quantity: number;
  line_total: string | number;
  notes: string | null;
}

@Injectable()
export class OrdersRepository {
  constructor(private readonly db: DatabaseService) {}

  async create(
    customerId: string,
    payload: {
      storeId: string;
      currency: string;
      deliveryFee: number;
      originalDeliveryFee: number;
      deliveryPricingSnapshot: {
        distanceKm: number; zoneId: string; zoneName: string | null; distanceTierId: string;
        distanceTierMinKm: number; distanceTierMaxKm: number | null; distanceTierFee: number;
        feePerKm: number; distanceSource: string; roundingMode: string; pricingVersion: number; currency: string;
        originalDeliveryFee: number; customerDeliveryFee: number;
      };
      subtotal: number;
      discountTotal: number;
      total: number;
      addressSnapshot: {
        addressText: string;
        latitude: number;
        longitude: number;
        recipientName: string;
        recipientPhone: string;
        addressId: string;
      };
      customerNotes?: string;
      idempotencyKey: string;
      couponId?: string | null;
      items: Array<{
        productId: string;
        variantId?: string;
        productName: string;
        variantName?: string;
        unitPrice: number;
        quantity: number;
        lineTotal: number;
        notes?: string;
      }>;
    },
  ): Promise<OrderRow> {
    return this.db.transaction(async (client: PoolClient) => {
      // Serialize order creation with referral application for this customer.
      // Referral application takes the same user-row lock before checking order history.
      const customerLock = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE id = $1 FOR UPDATE',
        [customerId],
      );
      if (customerLock.rowCount === 0) {
        throw new Error('CUSTOMER_NOT_FOUND');
      }

      // Coupon validation and consumption are atomic with order creation.
      // The coupon row lock serializes usage-limit checks and coupon edits.
      if (payload.couponId) {
        const locked = await client.query<{
          is_active: boolean;
          starts_at: Date | null;
          expires_at: Date | null;
          usage_limit: number | null;
          per_user_limit: number | null;
          used_count: number;
          store_id: string | null;
          min_order_amount: number | string;
          type: string;
          value: number | string;
          max_discount_amount: number | string | null;
          scope: 'general' | 'products';
        }>(
          `SELECT is_active, starts_at, expires_at, usage_limit, per_user_limit,
                  used_count, store_id, min_order_amount, type, value,
                  max_discount_amount, scope
           FROM coupons WHERE id = $1 FOR UPDATE`,
          [payload.couponId],
        );
        const coupon = locked.rows[0];
        const now = new Date();
        if (!coupon || !coupon.is_active ||
            (coupon.starts_at && coupon.starts_at > now) ||
            (coupon.expires_at && coupon.expires_at <= now) ||
            (coupon.store_id && coupon.store_id !== payload.storeId) ||
            (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit)) {
          throw new Error('COUPON_USAGE_LIMIT_REACHED');
        }

        let eligibleSubtotal = payload.subtotal;
        if (coupon.scope === 'products') {
          const selectedProducts = await client.query<{ product_id: string }>(
            'SELECT product_id FROM coupon_products WHERE coupon_id = $1',
            [payload.couponId],
          );
          const selectedIds = new Set(selectedProducts.rows.map((row) => row.product_id));
          eligibleSubtotal = payload.items.reduce(
            (sum, item) => sum + (selectedIds.has(item.productId) ? item.lineTotal : 0),
            0,
          );
          if (eligibleSubtotal <= 0) {
            throw new Error('COUPON_TERMS_CHANGED');
          }
        }
        if (eligibleSubtotal < Number(coupon.min_order_amount)) {
          throw new Error('COUPON_TERMS_CHANGED');
        }

        let expectedDiscount = 0;
        if (coupon.type === 'free_delivery') {
          if (payload.discountTotal !== 0 || payload.deliveryFee !== 0) {
            throw new Error('COUPON_TERMS_CHANGED');
          }
        } else if (coupon.type === 'percentage') {
          expectedDiscount = eligibleSubtotal * Number(coupon.value) / 100;
          if (coupon.max_discount_amount !== null) {
            expectedDiscount = Math.min(expectedDiscount, Number(coupon.max_discount_amount));
          }
        } else if (coupon.type === 'fixed') {
          expectedDiscount = Math.min(Number(coupon.value), eligibleSubtotal);
        } else {
          throw new Error('COUPON_TERMS_CHANGED');
        }
        expectedDiscount = Math.min(expectedDiscount, eligibleSubtotal);
        if (coupon.type !== 'free_delivery' &&
            (Math.abs(expectedDiscount - payload.discountTotal) > 0.01 ||
             payload.deliveryFee !== payload.originalDeliveryFee)) {
          throw new Error('COUPON_TERMS_CHANGED');
        }

        if (coupon.per_user_limit !== null) {
          const usage = await client.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count
             FROM coupon_usage WHERE coupon_id = $1 AND user_id = $2`,
            [payload.couponId, customerId],
          );
          if (Number(usage.rows[0]?.count ?? 0) >= coupon.per_user_limit) {
            throw new Error('COUPON_USAGE_LIMIT_REACHED');
          }
        }
      }

      // 1) إنشاء الطلب
      const orderRes = await client.query<OrderRow>(
        `
        INSERT INTO orders (
          customer_id, store_id, status, payment_method, payment_status,
          currency, subtotal, delivery_fee, original_delivery_fee, discount_total, total,
          customer_notes, delivery_address_id, delivery_address_text,
          delivery_latitude, delivery_longitude,
          recipient_name, recipient_phone, idempotency_key, coupon_id,
          delivery_distance_km, delivery_zone_id, delivery_distance_tier_id,
          delivery_distance_source, delivery_pricing_version, delivery_pricing_snapshot,
          original_delivery_fee_verified, is_test
        )
        VALUES (
          $1, $2, 'pending', 'cash_on_delivery', 'pending',
          $3, $4, $5, $6, $7, $8,
          $9, $10, $11,
          $12, $13,
          $14, $15, $16, $17,
          $18, $19, $20, $21, $22, $23::jsonb, TRUE,
          (EXISTS (SELECT 1 FROM users u WHERE u.id = $1 AND u.is_test IS TRUE)
           OR EXISTS (SELECT 1 FROM stores s WHERE s.id = $2 AND s.is_test IS TRUE))
        )
        RETURNING *
        `,
        [
          customerId,
          payload.storeId,
          payload.currency,
          payload.subtotal,
          payload.deliveryFee,
          payload.originalDeliveryFee,
          payload.discountTotal,
          payload.total,
          payload.customerNotes ?? null,
          payload.addressSnapshot.addressId,
          payload.addressSnapshot.addressText,
          payload.addressSnapshot.latitude,
          payload.addressSnapshot.longitude,
          payload.addressSnapshot.recipientName,
          payload.addressSnapshot.recipientPhone,
          payload.idempotencyKey,
          payload.couponId ?? null,
          payload.deliveryPricingSnapshot.distanceKm,
          payload.deliveryPricingSnapshot.zoneId,
          payload.deliveryPricingSnapshot.distanceTierId,
          payload.deliveryPricingSnapshot.distanceSource,
          payload.deliveryPricingSnapshot.pricingVersion,
          JSON.stringify(payload.deliveryPricingSnapshot),
        ],
      );
      const order = orderRes.rows[0];

      // 2) إضافة العناصر
      for (const item of payload.items) {
        await client.query(
          `
          INSERT INTO order_items (
            order_id, product_id, variant_id, product_name, variant_name,
            unit_price, quantity, line_total, notes
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          `,
          [
            order.id,
            item.productId,
            item.variantId ?? null,
            item.productName,
            item.variantName ?? null,
            item.unitPrice,
            item.quantity,
            item.lineTotal,
            item.notes ?? null,
          ],
        );
      }

      // 3) تسجيل الحالة الأولى
      await client.query(
        `
        INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, actor_role)
        VALUES ($1, NULL, 'pending', $2, 'customer')
        `,
        [order.id, customerId],
      );

      // Record coupon consumption before commit; any failure rolls back the order too.
      if (payload.couponId) {
        await client.query(
          `INSERT INTO coupon_usage (coupon_id, user_id, order_id, discount_amount)
           VALUES ($1, $2, $3, $4)`,
          [payload.couponId, customerId, order.id, payload.discountTotal],
        );
        await client.query(
          `UPDATE coupons SET used_count = used_count + 1, updated_at = now()
           WHERE id = $1`,
          [payload.couponId],
        );
      }

      return order;
    });
  }

  async findByIdempotencyKey(
    customerId: string,
    key: string,
  ): Promise<OrderRow | null> {
    const r = await this.db.query<OrderRow>(
      `
      SELECT o.*, s.name_ar AS store_name
      FROM orders o
      LEFT JOIN stores s ON s.id = o.store_id
      WHERE o.customer_id = $1 AND o.idempotency_key = $2
      LIMIT 1
      `,
      [customerId, key],
    );
    return r.rows[0] ?? null;
  }

  async findByNumber(orderNumber: string): Promise<OrderRow | null> {
    const r = await this.db.query<OrderRow>(
      `
      SELECT o.*, s.name_ar AS store_name
      FROM orders o
      LEFT JOIN stores s ON s.id = o.store_id
      WHERE o.order_number = $1
      LIMIT 1
      `,
      [orderNumber],
    );
    return r.rows[0] ?? null;
  }

  async listMyOrders(
    customerId: string,
    query: OrderQueryDto,
  ): Promise<{ rows: OrderRow[]; total: number }> {
    const where: string[] = ['o.customer_id = $1'];
    const params: unknown[] = [customerId];
    let i = 2;

    if (query.status) {
      where.push(`o.status = $${i++}`);
      params.push(query.status);
    }
    if (query.search) {
      where.push(`o.order_number ILIKE $${i++}`);
      params.push(`%${query.search}%`);
    }

    const whereSql = 'WHERE ' + where.join(' AND ');

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM orders o ${whereSql}`,
      params,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const offset = toOffset(query);
    const limit = query.limit;

    const rowsRes = await this.db.query<OrderRow>(
      `
      SELECT o.*, s.name_ar AS store_name
      FROM orders o
      LEFT JOIN stores s ON s.id = o.store_id
      ${whereSql}
      ORDER BY o.created_at DESC
      LIMIT $${i++} OFFSET $${i++}
      `,
      [...params, limit, offset],
    );

    return { rows: rowsRes.rows, total };
  }

  async findByIdForCustomer(
    id: string,
    customerId: string,
  ): Promise<OrderRow | null> {
    const r = await this.db.query<OrderRow>(
      `
      SELECT o.*, s.name_ar AS store_name
      FROM orders o
      LEFT JOIN stores s ON s.id = o.store_id
      WHERE o.id = $1 AND o.customer_id = $2
      LIMIT 1
      `,
      [id, customerId],
    );
    return r.rows[0] ?? null;
  }

  async listItems(orderId: string): Promise<OrderItemRow[]> {
    const r = await this.db.query<OrderItemRow>(
      `
      SELECT id, order_id, product_id, variant_id, product_name, variant_name,
             unit_price, quantity, line_total, notes
      FROM order_items
      WHERE order_id = $1
      ORDER BY id ASC
      `,
      [orderId],
    );
    return r.rows;
  }

  /**
   * إلغاء الطلب من قبل العميل.
   * يستخدم Order State Machine لتحديد الحالة الجديدة.
   */
  async cancelByCustomer(
    id: string,
    customerId: string,
    reasonCode: string,
    note: string | null,
  ): Promise<OrderRow | null> {
    return this.db.transaction(async (client: PoolClient) => {
      // 1) اقفل الطلب
      const cur = await client.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
        [id, customerId],
      );
      const current = cur.rows[0];
      if (!current) return null;

      // Revalidate the actor's permission while holding the row lock.
      // The service-level check alone is vulnerable to a concurrent status change.
      if (!canActorCancel(current.status as OrderStatus, 'customer')) {
        throw new Error(
          `Cannot transition from "${current.status}" to "cancelled_by_customer"`,
        );
      }

      // 2) حدّث الطلب
      const upd = await client.query<OrderRow>(
        `
        UPDATE orders
        SET status = 'cancelled_by_customer',
            cancelled_at = now(),
            cancelled_by = $1,
            cancellation_actor = 'customer',
            cancellation_reason_code = $3::cancellation_reason,
            cancellation_note = $4,
            cancel_reason = $5
        WHERE id = $2
        RETURNING *,
          (SELECT name_ar FROM stores WHERE id = orders.store_id) AS store_name
        `,
        [customerId, id, reasonCode, note, note ?? reasonCode],
      );

      // 3) history
      await client.query(
        `
        INSERT INTO order_status_history
          (order_id, from_status, to_status, changed_by, actor_role, note)
        VALUES ($1, $2, 'cancelled_by_customer', $3, 'customer', $4)
        `,
        [id, current.status, customerId, note ?? reasonCode],
      );

      return upd.rows[0] ?? null;
    });
  }

  // ───── helpers يستخدمها Service للتحقق ─────

  async getStoreForOrder(storeId: string): Promise<{
    id: string;
    name_ar: string;
    delivery_fee: string | number;
    min_order_amount: string | number;
    is_open: boolean;
    accepts_orders: boolean;
    status: string;
    latitude: string | number | null;
    longitude: string | number | null;
    deleted_at: Date | null;
  } | null> {
    const r = await this.db.query<{
      id: string;
      name_ar: string;
      delivery_fee: string | number;
      min_order_amount: string | number;
      is_open: boolean;
      accepts_orders: boolean;
      status: string;
      latitude: string | number | null;
      longitude: string | number | null;
      deleted_at: Date | null;
    }>(
      `
      SELECT id, name_ar, delivery_fee, min_order_amount, is_open,
             accepts_orders, status, latitude, longitude, deleted_at
      FROM stores WHERE id = $1 LIMIT 1
      `,
      [storeId],
    );
    return r.rows[0] ?? null;
  }

  async getAddressForUser(
    addressId: string,
    userId: string,
  ): Promise<{
    id: string;
    address_line: string;
    building: string | null;
    floor: string | null;
    apartment: string | null;
    landmark: string | null;
    latitude: string | number;
    longitude: string | number;
    zone_id: string | null;
    user_id: string;
    deleted_at: Date | null;
  } | null> {
    const r = await this.db.query<{
      id: string;
      address_line: string;
      building: string | null;
      floor: string | null;
      apartment: string | null;
      landmark: string | null;
      latitude: string | number;
      longitude: string | number;
      zone_id: string | null;
      user_id: string;
      deleted_at: Date | null;
    }>(
      `
      SELECT id, address_line, building, floor, apartment, landmark,
             latitude, longitude, zone_id, user_id, deleted_at
      FROM addresses WHERE id = $1 AND user_id = $2 LIMIT 1
      `,
      [addressId, userId],
    );
    return r.rows[0] ?? null;
  }

  async getProductsForOrder(
    productIds: string[],
  ): Promise<
    Array<{
      id: string;
      store_id: string;
      name_ar: string;
      base_price: string | number;
      is_available: boolean;
      deleted_at: Date | null;
    }>
  > {
    if (productIds.length === 0) return [];
    const r = await this.db.query<{
      id: string;
      store_id: string;
      name_ar: string;
      base_price: string | number;
      is_available: boolean;
      deleted_at: Date | null;
    }>(
      `
      SELECT id, store_id, name_ar, base_price, is_available, deleted_at
      FROM products
      WHERE id = ANY($1::uuid[])
      `,
      [productIds],
    );
    return r.rows;
  }

  async getCurrency(): Promise<string> {
    const r = await this.db.query<{ value: string }>(
      `SELECT value FROM settings WHERE key = 'currency' LIMIT 1`,
    );
    const v = r.rows[0]?.value;
    return typeof v === 'string' ? v : 'USD';
  }

  async getUserInfo(userId: string): Promise<{
    full_name: string;
    phone: string | null;
  } | null> {
    const r = await this.db.query<{
      full_name: string;
      phone: string | null;
    }>(
      `SELECT full_name, phone FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    return r.rows[0] ?? null;
  }

  // ═══════════════ Helpers ═══════════════

  async getStoreOwnerId(storeId: string): Promise<string | null> {
    const r = await this.db.query<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM stores WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [storeId],
    );
    return r.rows[0]?.owner_user_id ?? null;
  }
}
