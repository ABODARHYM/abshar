import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { PaginationQueryDto, toOffset } from '../../common/pagination.dto';
import {
  NotificationRow,
  CreateNotificationInput,
  PushSubscriptionRow,
} from './notifications.types';

@Injectable()
export class NotificationsRepository {
  constructor(private readonly db: DatabaseService) {}

  // ═══════════════════════════════════════════════════
  // NEW API (PHASE 8)
  // ═══════════════════════════════════════════════════
  async create(
    client: PoolClient | null,
    input: CreateNotificationInput,
  ): Promise<NotificationRow> {
    const sql = `
      INSERT INTO notifications
        (user_id, title, body, type, category, priority, icon, action_url, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `;
    const params = [
      input.userId,
      input.title,
      input.body,
      input.type ?? 'SYSTEM',
      input.category ?? 'general',
      input.priority ?? 'normal',
      input.icon ?? null,
      input.actionUrl ?? null,
      JSON.stringify(input.metadata ?? {}),
    ];
    const exec = client
      ? (s: string, p: any[]) => client.query(s, p)
      : (s: string, p: any[]) => this.db.query(s, p);
    const r = await exec(sql, params);
    return r.rows[0];
  }

  async createWithPushOutbox(
    input: CreateNotificationInput,
    payload: { title: string; body: string; actionUrl?: string; icon?: string; image?: string; priority?: string },
  ): Promise<NotificationRow> {
    return this.db.transaction(async (client) => {
      const notification = await this.create(client, input);
      await client.query(
        `INSERT INTO notification_push_outbox (notification_id, user_id, payload) VALUES ($1, $2, $3::jsonb)`,
        [notification.id, input.userId, JSON.stringify({ ...payload, tag: 'absher-' + notification.id })],
      );
      return notification;
    });
  }

  async claimPushOutbox(limit = 20): Promise<Array<{ id: string; user_id: string; payload: Record<string, any>; attempts: number; delivered_endpoints: string[] }>> {
    const r = await this.db.query<{ id: string; user_id: string; payload: Record<string, any>; attempts: number; delivered_endpoints: string[] }>(
      `WITH picked AS (
         SELECT id FROM notification_push_outbox
         WHERE (status = 'pending' AND next_attempt_at <= now())
            OR (status = 'processing' AND locked_at < now() - interval '2 minutes')
         ORDER BY next_attempt_at ASC, created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE notification_push_outbox o
       SET status = 'processing', locked_at = now(), attempts = o.attempts + 1, updated_at = now()
       FROM picked
       WHERE o.id = picked.id
       RETURNING o.id, o.user_id, o.payload, o.attempts, o.delivered_endpoints`
      , [limit],
    );
    return r.rows;
  }

  async markPushOutboxProgress(id: string, acceptedEndpoints: string[]): Promise<void> {
    if (acceptedEndpoints.length === 0) return;
    await this.db.query(
      `UPDATE notification_push_outbox
       SET delivered_endpoints = ARRAY(
             SELECT DISTINCT endpoint
             FROM unnest(delivered_endpoints || $2::text[]) AS t(endpoint)
           ),
           updated_at = now()
       WHERE id = $1`,
      [id, acceptedEndpoints],
    );
  }

  async markPushOutboxSent(id: string): Promise<void> {
    await this.db.query(
      `UPDATE notification_push_outbox SET status = 'sent', sent_at = now(), locked_at = NULL, last_error = NULL, updated_at = now() WHERE id = $1`,
      [id],
    );
  }

  async markPushOutboxFailed(id: string, attempts: number, error: string): Promise<void> {
    await this.db.query(
      `UPDATE notification_push_outbox
       SET status = CASE WHEN $2 >= 20 THEN 'failed' ELSE 'pending' END,
           next_attempt_at = CASE WHEN $2 >= 20 THEN next_attempt_at
             ELSE now() + make_interval(secs => LEAST(3600, 5 * power(2, LEAST($2::int, 10)))::int) END,
           locked_at = NULL, last_error = LEFT($3, 2000), updated_at = now()
       WHERE id = $1`
      , [id, attempts, error],
    );
  }

  async listMine(
    userId: string,
    q: PaginationQueryDto & { category?: string; unreadOnly?: boolean },
  ): Promise<{ rows: NotificationRow[]; total: number; unreadCount: number }> {
    const filters: string[] = ['user_id = $1'];
    const params: any[] = [userId];
    let idx = 2;

    if (q.category) {
      filters.push(`category = $${idx++}`);
      params.push(q.category);
    }
    if (q.unreadOnly) {
      filters.push(`is_read = false`);
    }

    const where = filters.join(' AND ');

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM notifications WHERE ${where}`,
      params,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const limit = q.limit ?? 20;
    const offset = toOffset(q);

    const rows = await this.db.query<NotificationRow>(
      `
      SELECT * FROM notifications
      WHERE ${where}
      ORDER BY
        CASE priority
          WHEN 'urgent' THEN 1
          WHEN 'high' THEN 2
          WHEN 'normal' THEN 3
          WHEN 'low' THEN 4
          ELSE 5
        END,
        created_at DESC
      LIMIT $${idx++} OFFSET $${idx}
      `,
      [...params, limit, offset],
    );

    const unreadCount = await this.unreadCount(userId);

    return { rows: rows.rows, total, unreadCount };
  }

  async unreadCount(userId: string): Promise<number> {
    const r = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM notifications WHERE user_id = $1 AND is_read = false`,
      [userId],
    );
    return parseInt(r.rows[0]?.count ?? '0', 10);
  }

  async markRead(userId: string, id: string): Promise<boolean> {
    const r = await this.db.query(
      `UPDATE notifications SET is_read = true, read_at = now()
       WHERE id = $1 AND user_id = $2 AND is_read = false`,
      [id, userId],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async markAllRead(userId: string): Promise<number> {
    const r = await this.db.query(
      `UPDATE notifications SET is_read = true, read_at = now()
       WHERE user_id = $1 AND is_read = false`,
      [userId],
    );
    return r.rowCount ?? 0;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const r = await this.db.query(
      `DELETE FROM notifications WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    return (r.rowCount ?? 0) > 0;
  }

  // ═══════════════════════════════════════════════════
  // LEGACY API — يطابق النسخة القديمة
  // ═══════════════════════════════════════════════════
  async list(
    userId: string,
    query: { page: number; limit: number; unreadOnly?: boolean },
  ): Promise<{ rows: NotificationRow[]; total: number; unreadCount: number }> {
    return this.listMine(userId, {
      sortOrder: "desc",
      page: query.page,
      limit: query.limit,
      unreadOnly: query.unreadOnly,
    });
  }

  async markAsRead(userId: string, id: string): Promise<boolean> {
    return this.markRead(userId, id);
  }

  async markAllAsRead(userId: string): Promise<number> {
    return this.markAllRead(userId);
  }

  async remove(userId: string, id: string): Promise<boolean> {
    return this.delete(userId, id);
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.unreadCount(userId);
  }

  async deleteByOrderAndType(orderId: string, type: string): Promise<number> {
    const r = await this.db.query(
      `DELETE FROM notifications
       WHERE type = $2 AND (metadata->>'orderId') = $1`,
      [orderId, type],
    );
    return r.rowCount ?? 0;
  }

  async getStoreOwnerId(storeId: string): Promise<string | null> {
    const r = await this.db.query<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM stores WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [storeId],
    );
    return r.rows[0]?.owner_user_id ?? null;
  }
  async getAvailableDriversForStore(
    storeId: string,
    limit: number,
  ): Promise<{ user_id: string }[]> {
    // Do not broadcast city-wide offers to stale or geographically unrelated drivers.
    // Stores and drivers already expose latitude/longitude in the existing schema.
    const r = await this.db.query<{ user_id: string }>(
      `
      SELECT d.user_id
      FROM drivers d
      JOIN stores s ON s.id = $1
      WHERE d.availability = 'online'
        AND d.status = 'active'
        AND s.latitude IS NOT NULL
        AND s.longitude IS NOT NULL
        AND d.last_latitude IS NOT NULL
        AND d.last_longitude IS NOT NULL
        AND d.last_location_at >= now() - interval '15 minutes'
        AND EXISTS (
          SELECT 1 FROM push_subscriptions ps
          WHERE ps.user_id = d.user_id
            AND ps.is_active = true
        )
        AND (
          6371 * acos(
            LEAST(1, GREATEST(-1,
              cos(radians(s.latitude)) * cos(radians(d.last_latitude))
              * cos(radians(d.last_longitude) - radians(s.longitude))
              + sin(radians(s.latitude)) * sin(radians(d.last_latitude))
            ))
          )
        ) <= 30
      ORDER BY (
        6371 * acos(
          LEAST(1, GREATEST(-1,
            cos(radians(s.latitude)) * cos(radians(d.last_latitude))
            * cos(radians(d.last_longitude) - radians(s.longitude))
            + sin(radians(s.latitude)) * sin(radians(d.last_latitude))
          ))
        )
      ) ASC
      LIMIT $2
      `,
      [storeId, limit],
    );
    return r.rows;
  }

  // ═══════════════════════════════════════════════════
  // PUSH SUBSCRIPTIONS
  // ═══════════════════════════════════════════════════
  async savePushSubscription(
    userId: string,
    data: { endpoint: string; p256dh: string; auth: string; userAgent?: string },
  ): Promise<PushSubscriptionRow> {
    // endpoint = متصفح/جهاز واحد. عند اشتراك مستخدم جديد من نفس الجهاز نعطّل اشتراك أي مستخدم سابق
    // حتى لا تصل إشعارات المستخدم السابق (طلباته/عناوينه) إلى من يستخدم الجهاز الآن.
    const r = await this.db.query<PushSubscriptionRow>(
      `
      WITH released AS (
        UPDATE push_subscriptions
           SET is_active = false, updated_at = now()
         WHERE endpoint = $2 AND user_id <> $1 AND is_active = true
      )
      INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (user_id, endpoint) DO UPDATE
      SET p256dh = EXCLUDED.p256dh,
          auth = EXCLUDED.auth,
          user_agent = EXCLUDED.user_agent,
          is_active = true,
          updated_at = now()
      RETURNING *
      `,
      [userId, data.endpoint, data.p256dh, data.auth, data.userAgent ?? null],
    );
    return r.rows[0];
  }

  async listPushSubscriptions(userId: string): Promise<PushSubscriptionRow[]> {
    const r = await this.db.query<PushSubscriptionRow>(
      `SELECT * FROM push_subscriptions WHERE user_id = $1 AND is_active = true AND user_agent = 'ABSHER BI Android UnifiedPush'`,
      [userId],
    );
    return r.rows;
  }

  async removePushSubscription(userId: string, endpoint: string): Promise<void> {
    await this.db.query(
      `UPDATE push_subscriptions SET is_active = false, updated_at = now()
       WHERE user_id = $1 AND endpoint = $2`,
      [userId, endpoint],
    );
  }

  async markPushUsed(endpoint: string): Promise<void> {
    await this.db.query(
      `UPDATE push_subscriptions SET last_used_at = now() WHERE endpoint = $1`,
      [endpoint],
    );
  }

  // ═══════════════════════════════════════════════════
  // DEVICE TOKENS
  // ═══════════════════════════════════════════════════
  async saveDeviceToken(
    userId: string,
    token: string,
    platform: 'web' | 'android' | 'ios',
  ): Promise<void> {
    await this.db.query(
      `
      INSERT INTO device_tokens (user_id, token, platform)
      VALUES ($1, $2, $3)
      ON CONFLICT (token) DO UPDATE
      SET user_id = EXCLUDED.user_id,
          platform = EXCLUDED.platform,
          is_active = true,
          updated_at = now()
      `,
      [userId, token, platform],
    );
  }
}
