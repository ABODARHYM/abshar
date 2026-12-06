import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { toOffset } from '../../common/pagination.dto';
import { AdminUserQueryDto } from './dto/admin-user-query.dto';
import { AdminOrderQueryDto } from './dto/admin-order-query.dto';

@Injectable()
export class AdminRepository {
  constructor(private readonly db: DatabaseService) {}

  // ───── Dashboard ─────

  async getDashboard(): Promise<{
    total_users: string;
    active_users: string;
    total_stores: string;
    active_stores: string;
    total_drivers: string;
    active_drivers: string;
    total_orders: string;
    pending_orders: string;
    delivered_orders: string;
    cancelled_orders: string;
    total_revenue: string;
    today_orders: string;
    today_revenue: string;
    revenue_by_currency: Array<{ currency: string; total_revenue: string; today_revenue: string }>;
  }> {
    const r = await this.db.query<{
      total_users: string;
      active_users: string;
      total_stores: string;
      active_stores: string;
      total_drivers: string;
      active_drivers: string;
      total_orders: string;
      pending_orders: string;
      delivered_orders: string;
      cancelled_orders: string;
      today_orders: string;
    }>(`
      SELECT
        (SELECT COUNT(*)::text FROM users WHERE deleted_at IS NULL AND is_test IS NOT TRUE) AS total_users,
        (SELECT COUNT(*)::text FROM users WHERE status = 'active' AND deleted_at IS NULL AND is_test IS NOT TRUE) AS active_users,
        (SELECT COUNT(*)::text FROM stores WHERE deleted_at IS NULL AND is_test IS NOT TRUE) AS total_stores,
        (SELECT COUNT(*)::text FROM stores WHERE status = 'active' AND deleted_at IS NULL AND is_test IS NOT TRUE) AS active_stores,
        (SELECT COUNT(*)::text FROM drivers d JOIN users u ON u.id = d.user_id WHERE u.is_test IS NOT TRUE) AS total_drivers,
        (SELECT COUNT(*)::text FROM drivers d JOIN users u ON u.id = d.user_id WHERE d.status = 'active' AND u.is_test IS NOT TRUE) AS active_drivers,
        (SELECT COUNT(*)::text FROM orders WHERE is_test IS NOT TRUE) AS total_orders,
        (SELECT COUNT(*)::text FROM orders WHERE status = 'pending' AND is_test IS NOT TRUE) AS pending_orders,
        (SELECT COUNT(*)::text FROM orders WHERE status = 'delivered' AND is_test IS NOT TRUE) AS delivered_orders,
        (SELECT COUNT(*)::text FROM orders WHERE status = 'cancelled' AND is_test IS NOT TRUE) AS cancelled_orders,
        (SELECT COUNT(*)::text FROM orders
          WHERE is_test IS NOT TRUE AND created_at >= ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Aden')::date::timestamp AT TIME ZONE 'Asia/Aden')
        ) AS today_orders
    `);
    const revenue = await this.db.query<{
      currency: string;
      total_revenue: string;
      today_revenue: string;
    }>(`
      SELECT
        COALESCE(NULLIF(BTRIM(currency), ''), 'UNKNOWN') AS currency,
        COALESCE(SUM(total), 0)::text AS total_revenue,
        COALESCE(SUM(total) FILTER (
          WHERE delivered_at >= ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Aden')::date::timestamp AT TIME ZONE 'Asia/Aden')
        ), 0)::text AS today_revenue
      FROM orders
      WHERE status = 'delivered' AND is_test IS NOT TRUE
      GROUP BY COALESCE(NULLIF(BTRIM(currency), ''), 'UNKNOWN')
      ORDER BY currency
    `);
    return {
      ...r.rows[0],
      total_revenue: revenue.rows.length === 1 ? revenue.rows[0].total_revenue : '0',
      today_revenue: revenue.rows.length === 1 ? revenue.rows[0].today_revenue : '0',
      revenue_by_currency: revenue.rows,
    };
  }

  // ───── Users ─────

  async listUsers(query: AdminUserQueryDto): Promise<{ rows: any[]; total: number }> {
    const where: string[] = ['u.deleted_at IS NULL'];
    const params: unknown[] = [];
    let i = 1;

    if (query.status) {
      where.push(`u.status = $${i++}`);
      params.push(query.status);
    }
    if (query.search) {
      where.push(`(u.email ILIKE $${i} OR u.phone ILIKE $${i} OR u.full_name ILIKE $${i})`);
      params.push(`%${query.search}%`);
      i++;
    }
    if (query.roleCode) {
      where.push(`EXISTS (
        SELECT 1 FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = u.id AND r.code = $${i++}
      )`);
      params.push(query.roleCode);
    }

    const whereSql = 'WHERE ' + where.join(' AND ');

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users u ${whereSql}`,
      params,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const offset = toOffset(query);
    const rowsRes = await this.db.query(
      `
      SELECT
        u.id, u.email, u.phone, u.full_name, u.status,
        COALESCE(
          (SELECT array_agg(r.code ORDER BY r.code)
           FROM user_roles ur JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id = u.id),
          '{}'
        ) AS roles,
        u.last_login_at, u.created_at
      FROM users u
      ${whereSql}
      ORDER BY u.created_at DESC
      LIMIT $${i++} OFFSET $${i++}
      `,
      [...params, query.limit, offset],
    );

    return { rows: rowsRes.rows, total };
  }

  async findUserById(userId: string): Promise<any | null> {
    const r = await this.db.query(
      `
      SELECT
        u.id, u.email, u.phone, u.full_name, u.status, u.locale,
        u.email_verified_at, u.phone_verified_at, u.last_login_at, u.created_at,
        COALESCE(
          (SELECT array_agg(r.code ORDER BY r.code)
           FROM user_roles ur JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id = u.id),
          '{}'
        ) AS roles
      FROM users u
      WHERE u.id = $1 AND u.deleted_at IS NULL
      LIMIT 1
      `,
      [userId],
    );
    return r.rows[0] ?? null;
  }

  async updateUserStatus(
    userId: string,
    status: string,
  ): Promise<'updated' | 'not_found' | 'last_super_admin'> {
    return this.db.transaction(async (client) => {
      // Serialize all operations that could remove the final active superAdmin.
      await client.query(`SELECT pg_advisory_xact_lock(2026120601)`);

      const target = await client.query<{
        status: string;
        is_super_admin: boolean;
      }>(
        `SELECT
           u.status,
           EXISTS (
             SELECT 1
             FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id
             WHERE ur.user_id = u.id AND r.code = 'superAdmin'
           ) AS is_super_admin
         FROM users u
         WHERE u.id = $1 AND u.deleted_at IS NULL
         FOR UPDATE`,
        [userId],
      );
      if (!target.rows[0]) return 'not_found';

      if (
        target.rows[0].is_super_admin &&
        target.rows[0].status === 'active' &&
        status !== 'active'
      ) {
        const count = await client.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id AND r.code = 'superAdmin'
           WHERE u.status = 'active' AND u.deleted_at IS NULL`,
        );
        if (Number(count.rows[0]?.count ?? 0) <= 1) {
          return 'last_super_admin';
        }
      }

      const updated = await client.query(
        `UPDATE users SET status = $1
         WHERE id = $2 AND deleted_at IS NULL`,
        [status, userId],
      );
      return (updated.rowCount ?? 0) > 0 ? 'updated' : 'not_found';
    });
  }

  async findRoleByCode(code: string): Promise<{ id: number } | null> {
    const r = await this.db.query<{ id: number }>(
      `SELECT id FROM roles WHERE code = $1 LIMIT 1`,
      [code],
    );
    return r.rows[0] ?? null;
  }

  async assignRole(userId: string, roleId: number, assignedBy: string): Promise<void> {
    await this.db.query(
      `INSERT INTO user_roles (user_id, role_id, assigned_by)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [userId, roleId, assignedBy],
    );
  }

  async removeRole(
    userId: string,
    roleCode: string,
  ): Promise<'removed' | 'not_assigned' | 'last_super_admin'> {
    return this.db.transaction(async (client) => {
      if (roleCode === 'superAdmin') {
        // Same transaction-scoped lock as updateUserStatus to prevent races.
        await client.query(`SELECT pg_advisory_xact_lock(2026120601)`);

        const target = await client.query<{
          status: string;
          has_role: boolean;
        }>(
          `SELECT
             u.status,
             EXISTS (
               SELECT 1
               FROM user_roles ur
               JOIN roles r ON r.id = ur.role_id
               WHERE ur.user_id = u.id AND r.code = 'superAdmin'
             ) AS has_role
           FROM users u
           WHERE u.id = $1 AND u.deleted_at IS NULL
           FOR UPDATE`,
          [userId],
        );
        if (!target.rows[0]?.has_role) return 'not_assigned';

        if (target.rows[0].status === 'active') {
          const count = await client.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count
             FROM users u
             JOIN user_roles ur ON ur.user_id = u.id
             JOIN roles r ON r.id = ur.role_id AND r.code = 'superAdmin'
             WHERE u.status = 'active' AND u.deleted_at IS NULL`,
          );
          if (Number(count.rows[0]?.count ?? 0) <= 1) {
            return 'last_super_admin';
          }
        }
      }

      const removed = await client.query(
        `DELETE FROM user_roles
         WHERE user_id = $1
           AND role_id = (SELECT id FROM roles WHERE code = $2)`,
        [userId, roleCode],
      );
      return (removed.rowCount ?? 0) > 0 ? 'removed' : 'not_assigned';
    });
  }

  async listRoles(): Promise<any[]> {
    const r = await this.db.query(
      `SELECT id, code, name_ar, name_en, description FROM roles ORDER BY id ASC`,
    );
    return r.rows;
  }

  // ───── Stores ─────

  async listStores(query: AdminUserQueryDto): Promise<{ rows: any[]; total: number }> {
    const where: string[] = ['s.deleted_at IS NULL'];
    const params: unknown[] = [];
    let i = 1;

    if (query.status) {
      where.push(`s.status = $${i++}`);
      params.push(query.status);
    }
    if (query.search) {
      where.push(`(s.name_ar ILIKE $${i} OR s.name_en ILIKE $${i})`);
      params.push(`%${query.search}%`);
      i++;
    }

    const whereSql = 'WHERE ' + where.join(' AND ');

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM stores s ${whereSql}`,
      params,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const offset = toOffset(query);
    const rowsRes = await this.db.query(
      `
      SELECT
        s.id, s.name_ar, s.name_en, s.status, s.is_open,
        u.email AS owner_email,
        s.rating_avg, s.rating_count, s.created_at
      FROM stores s
      LEFT JOIN users u ON u.id = s.owner_user_id
      ${whereSql}
      ORDER BY s.created_at DESC
      LIMIT $${i++} OFFSET $${i++}
      `,
      [...params, query.limit, offset],
    );

    return { rows: rowsRes.rows, total };
  }

  async updateStoreStatus(storeId: string, status: string): Promise<boolean> {
    const r = await this.db.query(
      `UPDATE stores SET status = $1 WHERE id = $2 AND deleted_at IS NULL`,
      [status, storeId],
    );
    return (r.rowCount ?? 0) > 0;
  }

  // ───── Drivers ─────

  async listDrivers(query: AdminUserQueryDto): Promise<{ rows: any[]; total: number }> {
    const where: string[] = ['1=1'];
    const params: unknown[] = [];
    let i = 1;

    if (query.status) {
      where.push(`d.status = $${i++}`);
      params.push(query.status);
    }
    if (query.search) {
      where.push(`(u.full_name ILIKE $${i} OR u.phone ILIKE $${i} OR u.email ILIKE $${i})`);
      params.push(`%${query.search}%`);
      i++;
    }

    const whereSql = 'WHERE ' + where.join(' AND ');

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM drivers d JOIN users u ON u.id = d.user_id ${whereSql}`,
      params,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const offset = toOffset(query);
    const rowsRes = await this.db.query(
      `
      SELECT
        d.user_id, u.full_name, u.email, u.phone,
        d.vehicle_type, d.status, d.availability,
        d.rating_avg, d.rating_count, z.name_ar AS zone_name
      
      FROM drivers d
      JOIN users u ON u.id = d.user_id
      LEFT JOIN delivery_zones z ON z.id = d.zone_id
      ${whereSql}
      ORDER BY d.created_at DESC
      LIMIT $${i++} OFFSET $${i++}
      `,
      [...params, query.limit, offset],
    );

    return { rows: rowsRes.rows, total };
  }

  async listActiveDeliveryZones(): Promise<Array<{ id: string; city: string; name_ar: string }>> {
    const r = await this.db.query<{ id: string; city: string; name_ar: string }>(
      `SELECT id, city, name_ar FROM delivery_zones WHERE is_active = true ORDER BY city, name_ar`,
    );
    return r.rows;
  }

  async createDriverAccount(params: {
    fullName: string;
    phone: string;
    email: string | null;
    passwordHash: string;
    vehicleType: string;
    vehiclePlate: string | null;
    zoneId: string | null;
    actorId: string;
    actorRole: string | null;
  }): Promise<{ userId: string }> {
    return this.db.transaction(async (client) => {
      if (params.zoneId) {
        const zone = await client.query(
          `SELECT id FROM delivery_zones WHERE id = $1 AND is_active = true LIMIT 1`,
          [params.zoneId],
        );
        if (!zone.rows[0]) {
          const error = new Error('منطقة التوصيل غير موجودة أو غير نشطة') as Error & { code?: string };
          error.code = 'INVALID_DELIVERY_ZONE';
          throw error;
        }
      }

      const role = await client.query<{ id: number }>(
        `SELECT id FROM roles WHERE code = 'driver' LIMIT 1`,
      );
      if (!role.rows[0]) throw new Error('Default driver role is missing');

      const user = await client.query<{ id: string }>(
        `
        INSERT INTO users (email, phone, password_hash, full_name, status, locale)
        VALUES ($1, $2, $3, $4, 'pending', 'ar')
        RETURNING id
        `,
        [params.email, params.phone, params.passwordHash, params.fullName],
      );
      const userId = user.rows[0].id;

      await client.query(
        `INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1, $2, $3)`,
        [userId, role.rows[0].id, params.actorId],
      );

      await client.query(
        `
        INSERT INTO drivers (user_id, zone_id, vehicle_type, vehicle_plate, status, availability)
        VALUES ($1, $2, $3, $4, 'pending', 'offline')
        `,
        [userId, params.zoneId, params.vehicleType, params.vehiclePlate],
      );

      await client.query(
        `
        INSERT INTO audit_logs
          (actor_user_id, actor_role, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'driver.create', 'driver', $3, $4::jsonb)
        `,
        [
          params.actorId,
          params.actorRole,
          userId,
          JSON.stringify({
            fullName: params.fullName,
            phone: params.phone,
            email: params.email,
            vehicleType: params.vehicleType,
            zoneId: params.zoneId,
            status: 'pending',
          }),
        ],
      );

      return { userId };
    });
  }

  async updateDriverStatus(
    userId: string,
    status: string,
    actorId: string,
    actorRole: string | null,
  ): Promise<boolean | 'last_super_admin'> {
    return this.db.transaction(async (client) => {
      // Use the same lock order as updateUserStatus/removeRole so driver management
      // cannot bypass the last-active-superAdmin invariant or deadlock those paths.
      await client.query(`SELECT pg_advisory_xact_lock(2026120601)`);

      const target = await client.query<{
        status: string;
        is_super_admin: boolean;
      }>(
        `SELECT
           u.status,
           EXISTS (
             SELECT 1 FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id
             WHERE ur.user_id = u.id AND r.code = 'superAdmin'
           ) AS is_super_admin
         FROM users u
         WHERE u.id = $1 AND u.deleted_at IS NULL
         FOR UPDATE`,
        [userId],
      );
      if (!target.rows[0]) return false;

      if (
        target.rows[0].is_super_admin &&
        target.rows[0].status === 'active' &&
        status !== 'active'
      ) {
        const count = await client.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id AND r.code = 'superAdmin'
           WHERE u.status = 'active' AND u.deleted_at IS NULL`,
        );
        if (Number(count.rows[0]?.count ?? 0) <= 1) {
          return 'last_super_admin';
        }
      }

      const current = await client.query<{ status: string }>(
        `SELECT status FROM drivers WHERE user_id = $1 FOR UPDATE`,
        [userId],
      );
      if (!current.rows[0]) return false;

      await client.query(
        `UPDATE drivers SET status = $1, availability = 'offline' WHERE user_id = $2`,
        [status, userId],
      );

      const user = await client.query(
        `UPDATE users SET status = $1 WHERE id = $2 AND deleted_at IS NULL RETURNING id`,
        [status, userId],
      );
      if (!user.rows[0]) {
        throw new Error('Driver user record is missing; status update rolled back');
      }

      await client.query(
        `INSERT INTO audit_logs
          (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, $2, 'driver.status.update', 'driver', $3, $4::jsonb, $5::jsonb)`,
        [actorId, actorRole, userId, JSON.stringify({ status: current.rows[0].status }), JSON.stringify({ status })],
      );
      return true;
    });
  }

  // ───── Orders ─────

  async listOrders(query: AdminOrderQueryDto): Promise<{ rows: any[]; total: number }> {
    const where: string[] = ['1=1'];
    const params: unknown[] = [];
    let i = 1;

    if (query.status) {
      where.push(`o.status = $${i++}`);
      params.push(query.status);
    }
    if (query.search) {
      where.push(`(o.order_number ILIKE $${i} OR o.recipient_name ILIKE $${i})`);
      params.push(`%${query.search}%`);
      i++;
    }

    const whereSql = 'WHERE ' + where.join(' AND ');

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM orders o ${whereSql}`,
      params,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const offset = toOffset(query);
    const rowsRes = await this.db.query(
      `
      SELECT
        o.id, o.order_number, o.status,
        o.recipient_name AS customer_name,
        s.name_ar AS store_name,
        du.full_name AS driver_name,
        o.total, o.currency, o.created_at
      FROM orders o
      LEFT JOIN stores s ON s.id = o.store_id
      LEFT JOIN users du ON du.id = o.driver_id
      ${whereSql}
      ORDER BY o.created_at DESC
      LIMIT $${i++} OFFSET $${i++}
      `,
      [...params, query.limit, offset],
    );

    return { rows: rowsRes.rows, total };
  }

  async findOrderById(orderId: string): Promise<any | null> {
    const r = await this.db.query(
      `
      SELECT
        o.id, o.order_number, o.status,
        o.recipient_name, o.recipient_phone,
        o.delivery_address_text, o.delivery_latitude, o.delivery_longitude,
        o.payment_method, o.payment_status, o.currency,
        o.subtotal, o.delivery_fee, o.discount_total, o.total,
        o.customer_notes, o.cancel_reason, o.reject_reason,
        o.placed_at, o.accepted_at, o.ready_at, o.picked_up_at, o.delivered_at, o.cancelled_at,
        o.created_at,
        s.name_ar AS store_name,
        cu.full_name AS customer_name, cu.email AS customer_email, cu.phone AS customer_phone,
        du.full_name AS driver_name, du.phone AS driver_phone
      FROM orders o
      LEFT JOIN stores s ON s.id = o.store_id
      LEFT JOIN users cu ON cu.id = o.customer_id
      LEFT JOIN users du ON du.id = o.driver_id
      WHERE o.id = $1
      LIMIT 1
      `,
      [orderId],
    );
    return r.rows[0] ?? null;
  }

  // ───── Audit Logs ─────

  async listAuditLogs(query: AdminUserQueryDto): Promise<{ rows: any[]; total: number }> {
    const where: string[] = ['1=1'];
    const params: unknown[] = [];
    let i = 1;

    if (query.search) {
      where.push(`(action ILIKE $${i} OR entity_type ILIKE $${i})`);
      params.push(`%${query.search}%`);
      i++;
    }

    const whereSql = 'WHERE ' + where.join(' AND ');

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM audit_logs ${whereSql}`,
      params,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const offset = toOffset(query);
    const rowsRes = await this.db.query(
      `
      SELECT id, actor_user_id, actor_role, action, entity_type, entity_id,
             old_value, new_value, ip_address, user_agent, device_info, request_id, created_at
      FROM audit_logs
      ${whereSql}
      ORDER BY created_at DESC
      LIMIT $${i++} OFFSET $${i++}
      `,
      [...params, query.limit, offset],
    );

    return { rows: rowsRes.rows, total };
  }

  // ───── Audit Helper ─────

  async writeAuditLog(params: {
    actorUserId: string;
    actorRole: string | null;
    action: string;
    entityType: string;
    entityId?: string;
    oldValue?: unknown;
    newValue?: unknown;
    ip?: string;
    userAgent?: string;
  }): Promise<void> {
    await this.db.query(
      `
      INSERT INTO audit_logs
        (actor_user_id, actor_role, action, entity_type, entity_id,
         old_value, new_value, ip_address, user_agent)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `,
      [
        params.actorUserId,
        params.actorRole ?? null,
        params.action,
        params.entityType,
        params.entityId ?? null,
        params.oldValue ? JSON.stringify(params.oldValue) : null,
        params.newValue ? JSON.stringify(params.newValue) : null,
        params.ip ?? null,
        params.userAgent ?? null,
      ],
    );
  }

  /**
   * إلغاء الطلب من قبل الإدارة (transaction).
   */
  async cancelOrderAsAdmin(
    orderId: string,
    actorId: string,
    reasonCode: string,
    note: string | null,
  ): Promise<any | null> {
    return this.db.transaction(async (client) => {
      const cur = await client.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const current = cur.rows[0];
      if (!current) return null;

      const upd = await client.query(
        `
        UPDATE orders
        SET status = 'cancelled_by_admin',
            cancelled_at = now(),
            cancelled_by = $1,
            cancellation_actor = 'admin',
            cancellation_reason_code = $2::cancellation_reason,
            cancellation_note = $3,
            cancel_reason = $4
        WHERE id = $5
        RETURNING *
        `,
        [actorId, reasonCode, note, note ?? reasonCode, orderId],
      );

      await client.query(
        `
        INSERT INTO order_status_history
          (order_id, from_status, to_status, changed_by, actor_role, note)
        VALUES ($1, $2, 'cancelled_by_admin', $3, 'admin', $4)
        `,
        [orderId, current.status, actorId, note ?? reasonCode],
      );

      return upd.rows[0] ?? null;
    });
  }
}
