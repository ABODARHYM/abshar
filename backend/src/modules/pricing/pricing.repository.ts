import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

function pricingPointInCoverage(value: unknown, longitude: number, latitude: number): boolean {
  const geometry = value as { type?: unknown; coordinates?: unknown };
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return false;
  const polygons: any[] = geometry.type === 'Polygon' ? [geometry.coordinates]
    : (Array.isArray(geometry.coordinates) ? geometry.coordinates : []);
  const insideRing = (ring: number[][]): boolean => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
      const cross = (longitude - xi) * (yj - yi) - (latitude - yi) * (xj - xi);
      if (Math.abs(cross) < 1e-10 && longitude >= Math.min(xi, xj) - 1e-10
        && longitude <= Math.max(xi, xj) + 1e-10 && latitude >= Math.min(yi, yj) - 1e-10
        && latitude <= Math.max(yi, yj) + 1e-10) return true;
      if (((yi > latitude) !== (yj > latitude))
        && longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  return polygons.some((polygon) => Array.isArray(polygon) && Array.isArray(polygon[0])
    && insideRing(polygon[0]) && !polygon.slice(1).some((hole: number[][]) => insideRing(hole)));
}

export interface DistanceTierRow {
  id: string;
  zone_id: string;
  min_distance_km: string | number;
  max_distance_km: string | number | null;
  delivery_fee: string | number;
  fee_per_km: string | number;
  is_active: boolean;
}

export interface ZoneRow {
  id: string;
  city: string;
  name_ar: string;
  name_en: string;
  city_id?: string | null;
  district_id?: string | null;
  base_delivery_fee: string | number;
  fee_per_km: string | number;
  min_order_amount: string | number;
  free_delivery_threshold: string | number | null;
  surge_multiplier: string | number;
  fuel_surcharge: string | number;
  is_active: boolean;
  coverage_geojson?: unknown | null;
  coverage_status?: 'unverified' | 'verified' | 'rejected';
  coverage_verified_at?: Date | null;
  district_source_status?: string | null;
  district_name_ar?: string | null;
  city_source_status?: string | null;
  governorate_source_status?: string | null;
  governorate_name_ar?: string | null;
}

@Injectable()
export class PricingRepository {
  private readonly logger = new Logger(PricingRepository.name);

  constructor(private readonly db: DatabaseService) {}

  async getStoreQuoteDetails(storeId: string): Promise<{
    id: string; latitude: string | number; longitude: string | number;
    delivery_fee: string | number; min_order_amount: string | number; currency: string;
  } | null> {
    const store = await this.db.query<{
      id: string; latitude: string | number; longitude: string | number;
      delivery_fee: string | number; min_order_amount: string | number;
    }>(
      `SELECT id, latitude, longitude, delivery_fee, min_order_amount
       FROM stores WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [storeId],
    );
    if (!store.rows[0]) return null;
    const currency = await this.db.query<{ value: unknown }>(
      `SELECT value FROM settings WHERE key = 'currency' LIMIT 1`,
    );
    return { ...store.rows[0], currency: String(currency.rows[0]?.value ?? 'USD').replace(/"/g, '') };
  }
  /**
   * ابحث عن zone مناسق حسب إحداثيات (اختياري: city).
   * حالياً: نختار zone يطابق city (لو متوفر)، وإلا نختار أول zone نشط.
   */
  async findZoneForLocation(params: {
    city?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<ZoneRow | null> {
    if (!Number.isFinite(params.latitude) || !Number.isFinite(params.longitude)) return null;
    const r = await this.db.query<ZoneRow & { coverage_geojson: unknown }>(
      `SELECT z.id, z.city, z.name_ar, z.name_en, z.city_id, z.district_id,
              z.base_delivery_fee, z.fee_per_km, z.min_order_amount,
              z.free_delivery_threshold, z.surge_multiplier, z.fuel_surcharge,
              z.is_active, z.coverage_geojson
       FROM delivery_zones z
       JOIN cities c ON c.id = z.city_id AND c.is_active = true
       JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
       LEFT JOIN districts d ON d.id = z.district_id AND d.city_id = c.id
       WHERE z.is_active = true AND z.coverage_status = 'verified'
         AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
         AND (z.district_id IS NULL OR (d.id IS NOT NULL AND d.is_active = true
           AND COALESCE(to_jsonb(d)->>'source_status','legacy_unverified') IN ('verified','community_verified')
           AND NULLIF(BTRIM(d.source_name),'') IS NOT NULL AND NULLIF(BTRIM(d.source_url),'') IS NOT NULL AND d.source_updated_at IS NOT NULL))
         AND z.coverage_geojson IS NOT NULL AND z.coverage_verified_at IS NOT NULL
         AND z.coverage_verified_by IS NOT NULL
         AND length(trim(coalesce(z.coverage_verification_note, ''))) >= 8
         AND ($1::text IS NULL OR z.city = $1)
       ORDER BY z.city ASC, z.name_ar ASC`,
      [params.city ?? null],
    );
    const matches = r.rows.filter((zone) => pricingPointInCoverage(
      zone.coverage_geojson, params.longitude!, params.latitude!,
    ));
    return matches.length === 1 ? matches[0] : null;
  }

  async findAddressForUser(addressId: string, userId: string): Promise<{
    zone_id: string | null;
    latitude: string | number;
    longitude: string | number;
  } | null> {
    const r = await this.db.query<{
      zone_id: string | null;
      latitude: string | number;
      longitude: string | number;
    }>(
      `SELECT zone_id, latitude, longitude
       FROM addresses
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
       LIMIT 1`,
      [addressId, userId],
    );
    return r.rows[0] ?? null;
  }
  async getZoneCoverage(zoneId: string): Promise<unknown | null> {
    const r = await this.db.query<{ coverage_geojson: unknown | null }>(
      `SELECT coverage_geojson FROM delivery_zones
       WHERE id = $1 AND is_active = true AND coverage_status = 'verified'
       LIMIT 1`, [zoneId],
    );
    return r.rows[0]?.coverage_geojson ?? null;
  }

  async isZoneGeographyVerified(zoneId: string): Promise<boolean> {
    const r = await this.db.query<{ eligible: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM delivery_zones z
         JOIN cities c ON c.id = z.city_id AND c.is_active = true
         JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
         LEFT JOIN districts d ON d.id = z.district_id AND d.city_id = c.id
         WHERE z.id = $1
           AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
           AND (z.district_id IS NULL OR (d.id IS NOT NULL AND d.is_active = true
             AND COALESCE(to_jsonb(d)->>'source_status','legacy_unverified') IN ('verified','community_verified')
             AND NULLIF(BTRIM(d.source_name),'') IS NOT NULL AND NULLIF(BTRIM(d.source_url),'') IS NOT NULL AND d.source_updated_at IS NOT NULL))
       ) AS eligible`, [zoneId],
    );
    return r.rows[0]?.eligible === true;
  }

  async isZoneVerifiedForDelivery(zoneId: string): Promise<boolean> {
    const r = await this.db.query<{ eligible: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM delivery_zones z
         JOIN cities c ON c.id = z.city_id AND c.is_active = true
         JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
         LEFT JOIN districts d ON d.id = z.district_id AND d.city_id = c.id
         WHERE z.id = $1 AND z.coverage_status = 'verified' AND z.coverage_geojson IS NOT NULL
           AND z.coverage_verified_at IS NOT NULL AND z.coverage_verified_by IS NOT NULL
           AND length(trim(coalesce(z.coverage_verification_note, ''))) >= 8
           AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL AND c.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL AND g.source_updated_at IS NOT NULL
           AND (z.district_id IS NULL OR (d.id IS NOT NULL AND d.is_active = true
             AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
             AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL AND d.source_updated_at IS NOT NULL))
       ) AS eligible`, [zoneId],
    );
    return r.rows[0]?.eligible === true;
  }

  async updateZoneCoverage(input: {
    zoneId: string; geojson: Record<string, unknown> | null;
    status: 'unverified' | 'verified' | 'rejected'; actorId: string; actorRole: string | null; note: string;
  }): Promise<boolean> {
    return this.db.transaction(async (client) => {
      const before = await client.query('SELECT * FROM delivery_zones WHERE id = $1 FOR UPDATE', [input.zoneId]);
      if (!before.rows[0]) return false;
      const updated = await client.query(
        `UPDATE delivery_zones SET coverage_geojson = $2::jsonb, coverage_status = $3::text,
           coverage_verified_at = CASE WHEN $3::text = 'verified' THEN now() ELSE NULL END,
           coverage_verified_by = CASE WHEN $3::text = 'verified' THEN $4::uuid ELSE NULL END,
           coverage_verification_note = $5,
           is_active = CASE WHEN $3::text <> 'verified' THEN false ELSE is_active END,
           updated_at = now() WHERE id = $1 RETURNING *`,
        [input.zoneId, input.geojson ? JSON.stringify(input.geojson) : null, input.status, input.actorId, input.note],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'pricing.zone.coverage.updated','delivery_zone',$3,$4::jsonb,$5::jsonb)`,
        [input.actorId, input.actorRole, input.zoneId, JSON.stringify(before.rows[0]), JSON.stringify(updated.rows[0])],
      );
      return updated.rows.length > 0;
    });
  }

  async listDistanceTiers(zoneId: string): Promise<DistanceTierRow[]> {
    const r = await this.db.query<DistanceTierRow>(
      `SELECT id, zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km, is_active
       FROM delivery_zone_distance_tiers
       WHERE zone_id = $1
       ORDER BY min_distance_km ASC, created_at ASC`,
      [zoneId],
    );
    return r.rows;
  }

  async listActiveDistanceTiers(zoneId: string): Promise<DistanceTierRow[]> {
    const r = await this.db.query<DistanceTierRow>(
      `SELECT id, zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km, is_active
       FROM delivery_zone_distance_tiers
       WHERE zone_id = $1 AND is_active = true
       ORDER BY min_distance_km ASC`,
      [zoneId],
    );
    return r.rows;
  }

  async getDistanceTierById(id: string): Promise<DistanceTierRow | null> {
    const r = await this.db.query<DistanceTierRow>(
      `SELECT id, zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km, is_active
       FROM delivery_zone_distance_tiers WHERE id = $1 LIMIT 1`, [id],
    );
    return r.rows[0] ?? null;
  }

  async createDistanceTier(input: {
    zoneId: string; minDistanceKm: number; maxDistanceKm: number | null; feePerKm: number;
  }, actorId: string, actorRole: string | null): Promise<DistanceTierRow> {
    return this.db.transaction(async (client) => {
      // Serialize tier creation with zone activation. updateZone locks this same row
      // and validates the complete tier chain before changing is_active to true.
      const zone = await client.query<{ is_active: boolean }>(
        'SELECT is_active FROM delivery_zones WHERE id = $1 FOR UPDATE', [input.zoneId],
      );
      if (!zone.rows[0]) throw new Error('Delivery zone not found');
      if (zone.rows[0].is_active) {
        const error = new Error('Distance tiers cannot be added while the delivery zone is active') as Error & {
          code: string; constraint: string;
        };
        error.code = '23514';
        error.constraint = 'delivery_zones_distance_tiers_zone_inactive';
        throw error;
      }
      const inserted = await client.query<DistanceTierRow>(
        `INSERT INTO delivery_zone_distance_tiers (zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km)
         VALUES ($1, $2, $3, 0, $4)
         RETURNING id, zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km, is_active`,
        [input.zoneId, input.minDistanceKm, input.maxDistanceKm, input.feePerKm],
      );
      const row = inserted.rows[0];
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'pricing.distance_tier.created','delivery_distance_tier',$3,NULL,$4::jsonb)`,
        [actorId, actorRole, row.id, JSON.stringify(row)],
      );
      return row;
    });
  }

  async updateDistanceTier(id: string, fields: {
    minDistanceKm?: number; maxDistanceKm?: number | null; feePerKm?: number; isActive?: boolean;
  }, actorId: string, actorRole: string | null): Promise<DistanceTierRow | null> {
    const columns: Array<[string, unknown]> = [
      ['min_distance_km', fields.minDistanceKm],
      ['max_distance_km', fields.maxDistanceKm],
      ['fee_per_km', fields.feePerKm],
      ['is_active', fields.isActive],
    ];
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [column, value] of columns) {
      if (value !== undefined) { values.push(value); sets.push(`${column} = $${values.length}`); }
    }
    return this.db.transaction(async (client) => {
      const owner = await client.query<{ zone_id: string }>(
        'SELECT zone_id FROM delivery_zone_distance_tiers WHERE id = $1', [id],
      );
      if (!owner.rows[0]) return null;
      // Keep the lock order consistent with zone activation and tier creation.
      const zone = await client.query<{ is_active: boolean }>(
        'SELECT is_active FROM delivery_zones WHERE id = $1 FOR UPDATE', [owner.rows[0].zone_id],
      );
      if (!zone.rows[0]) return null;
      if (zone.rows[0].is_active
          && (fields.minDistanceKm !== undefined || fields.maxDistanceKm !== undefined || fields.isActive !== undefined)) {
        const error = new Error('Distance tier boundaries and activation cannot change while the zone is active') as Error & {
          code: string; constraint: string;
        };
        error.code = '23514';
        error.constraint = 'delivery_zones_active_distance_tier_boundaries';
        throw error;
      }
      const before = await client.query<DistanceTierRow>(
        `SELECT id, zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km, is_active
         FROM delivery_zone_distance_tiers WHERE id = $1 FOR UPDATE`, [id]);
      if (!before.rows[0]) return null;
      let updated = before.rows[0];
      if (sets.length) {
        values.push(id);
        const result = await client.query<DistanceTierRow>(
          `UPDATE delivery_zone_distance_tiers SET ${sets.join(', ')}, updated_at = now()
           WHERE id = $${values.length}
           RETURNING id, zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km, is_active`, values,
        );
        updated = result.rows[0];
      }
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'pricing.distance_tier.updated','delivery_distance_tier',$3,$4::jsonb,$5::jsonb)`,
        [actorId, actorRole, id, JSON.stringify(before.rows[0]), JSON.stringify(updated)],
      );
      return updated;
    });
  }

  async listZonesForAdmin(): Promise<ZoneRow[]> {
    const r = await this.db.query<ZoneRow>(
      `SELECT z.id, z.city, z.name_ar, z.name_en, z.city_id, z.district_id,
              z.base_delivery_fee, z.fee_per_km, z.min_order_amount,
              z.free_delivery_threshold, z.surge_multiplier, z.fuel_surcharge,
              z.is_active, z.coverage_status, z.coverage_verified_at,
              d.source_status AS district_source_status, d.name_ar AS district_name_ar,
              CASE WHEN c.id IS NOT NULL AND c.is_active = true AND g.is_active = true
                AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
                AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
                THEN 'verified' ELSE 'legacy_unverified' END AS city_source_status,
              g.name_ar AS governorate_name_ar,
              CASE WHEN g.id IS NOT NULL AND g.is_active = true
                AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
                THEN 'verified' ELSE 'legacy_unverified' END AS governorate_source_status
       FROM delivery_zones z
       LEFT JOIN cities c ON c.id = z.city_id
       LEFT JOIN governorates g ON g.id = c.governorate_id
       LEFT JOIN districts d ON d.id = z.district_id AND d.city_id = c.id
       ORDER BY z.city ASC, z.name_ar ASC`,
    );
    return r.rows;
  }

  async createZone(input: { cityId: string; districtId?: string | null; nameAr: string; nameEn: string }, actorId: string, actorRole: string | null): Promise<ZoneRow | null> {
    return this.db.transaction(async (client) => {
      const inserted = await client.query<ZoneRow>(
        `INSERT INTO delivery_zones (
           city, name_ar, name_en, city_id, district_id,
           base_delivery_fee, fee_per_km, min_order_amount, free_delivery_threshold,
           surge_multiplier, fuel_surcharge, is_active
         )
         SELECT c.name_ar, $3, $4, c.id, d.id, 0, 0, 0, NULL, 1, 0, false
         FROM cities c JOIN governorates g ON g.id = c.governorate_id
         LEFT JOIN districts d ON d.id = $2::uuid AND d.city_id = c.id
         WHERE c.id = $1 AND c.is_active = true AND g.is_active = true
           AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
           AND ($2::uuid IS NULL OR (d.id IS NOT NULL AND d.is_active = true
             AND COALESCE(to_jsonb(d)->>'source_status','legacy_unverified') IN ('verified','community_verified')
             AND NULLIF(BTRIM(d.source_name),'') IS NOT NULL AND NULLIF(BTRIM(d.source_url),'') IS NOT NULL AND d.source_updated_at IS NOT NULL))
         RETURNING *`,
        [input.cityId, input.districtId ?? null, input.nameAr.trim(), input.nameEn.trim()],
      );
      const row = inserted.rows[0];
      if (!row) return null;
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'pricing.delivery_zone.created','delivery_zone',$3,NULL,$4::jsonb)`,
        [actorId, actorRole, row.id, JSON.stringify(row)],
      );
      return row;
    });
  }

  async getZoneById(id: string): Promise<ZoneRow | null> {
    const r = await this.db.query<ZoneRow>(
      `
      SELECT z.id, z.city, z.name_ar, z.name_en, z.city_id, z.district_id,
             z.base_delivery_fee, z.fee_per_km, z.min_order_amount,
             z.free_delivery_threshold, z.surge_multiplier, z.fuel_surcharge,
             z.is_active, z.coverage_status, z.coverage_verified_at,
             d.source_status AS district_source_status
      FROM delivery_zones z
      LEFT JOIN districts d ON d.id = z.district_id
      WHERE z.id = $1
      LIMIT 1
      `,
      [id],
    );
    return r.rows[0] ?? null;
  }

  /**
   * Public single-zone lookup mirrors listActiveZones: inactive and legacy
   * unverified rows must never expose old base/per-km values as customer fees.
   * Admin workflows continue to use getZoneById for the full legacy record.
   */
  async getActiveVerifiedZoneById(id: string): Promise<ZoneRow | null> {
    const r = await this.db.query<ZoneRow>(
      `SELECT z.id, z.city, z.name_ar, z.name_en, z.city_id, z.district_id,
              z.base_delivery_fee, z.fee_per_km, z.min_order_amount,
              z.free_delivery_threshold, z.surge_multiplier, z.fuel_surcharge,
              z.is_active, z.coverage_status, z.coverage_verified_at
       FROM delivery_zones z
       JOIN cities c ON c.id = z.city_id AND c.is_active = true
       JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
       LEFT JOIN districts d ON d.id = z.district_id AND d.city_id = c.id
       WHERE z.id = $1 AND z.is_active = true AND z.coverage_status = 'verified'
         AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
         AND (z.district_id IS NULL OR (d.id IS NOT NULL AND d.is_active = true
           AND COALESCE(to_jsonb(d)->>'source_status','legacy_unverified') IN ('verified','community_verified')
           AND NULLIF(BTRIM(d.source_name),'') IS NOT NULL AND NULLIF(BTRIM(d.source_url),'') IS NOT NULL AND d.source_updated_at IS NOT NULL))
         AND z.coverage_geojson IS NOT NULL
         AND z.coverage_verified_at IS NOT NULL AND z.coverage_verified_by IS NOT NULL
         AND length(trim(coalesce(z.coverage_verification_note, ''))) >= 8
       LIMIT 1`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async listActiveZones(): Promise<ZoneRow[]> {
    const r = await this.db.query<ZoneRow>(
      `
      SELECT z.id, z.city, z.name_ar, z.name_en, z.city_id, z.district_id,
             z.base_delivery_fee, z.fee_per_km, z.min_order_amount,
             z.free_delivery_threshold, z.surge_multiplier, z.fuel_surcharge,
             z.is_active
      FROM delivery_zones z
      JOIN cities c ON c.id = z.city_id AND c.is_active = true
      JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
      LEFT JOIN districts d ON d.id = z.district_id AND d.city_id = c.id
      WHERE z.is_active = true AND z.coverage_status = 'verified'
        AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
        AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
        AND (z.district_id IS NULL OR (d.id IS NOT NULL AND d.is_active = true
          AND COALESCE(to_jsonb(d)->>'source_status','legacy_unverified') IN ('verified','community_verified')
          AND NULLIF(BTRIM(d.source_name),'') IS NOT NULL AND NULLIF(BTRIM(d.source_url),'') IS NOT NULL AND d.source_updated_at IS NOT NULL))
        AND z.coverage_geojson IS NOT NULL
        AND z.coverage_verified_at IS NOT NULL AND z.coverage_verified_by IS NOT NULL
        AND length(trim(coalesce(z.coverage_verification_note, ''))) >= 8
      ORDER BY z.city ASC, z.name_ar ASC
      `,
    );
    return r.rows;
  }

  /**
   * Road distance from the configured routing provider.
   * ROUTING_API_URL must be the HeiGIT ORS driving-car JSON directions endpoint.
   * Sends [longitude, latitude] coordinates and reads routes[0].summary.distance in meters.
   * No straight-line fallback is permitted for charging.
   */
  async calculateRouteDistanceKm(
    originLat: number, originLng: number, destinationLat: number, destinationLng: number,
  ): Promise<number> {
    const endpoint = process.env.ROUTING_API_URL?.trim();
    if (!endpoint) {
      throw new ServiceUnavailableException({
        code: 'ROUTING_NOT_CONFIGURED',
        message: 'خدمة حساب مسافة الطريق غير مهيأة؛ لا يمكن تأكيد رسوم التوصيل حالياً.',
      });
    }
    let url: URL;
    try { url = new URL(endpoint); } catch {
      throw new ServiceUnavailableException({ code: 'ROUTING_CONFIG_INVALID', message: 'إعداد خدمة التوجيه غير صالح.' });
    }
    const apiKey = process.env.ROUTING_API_KEY?.trim();
    if (url.origin !== 'https://api.heigit.org'
        || url.pathname !== '/openrouteservice/v2/directions/driving-car/json'
        || url.username || url.password || url.search || url.hash || !apiKey) {
      throw new ServiceUnavailableException({
        code: 'ROUTING_CONFIG_INVALID',
        message: 'يجب إعداد عنوان ORS الرسمي ومفتاح API صالحين عبر إعدادات الخدمة.',
      });
    }
    let providerStatus: number | null = null;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: apiKey,
        },
        body: JSON.stringify({
          coordinates: [
            [originLng, originLat],
            [destinationLng, destinationLat],
          ],
          units: 'm',
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      providerStatus = response.status;
      if (!response.ok) throw new Error('ORS_REQUEST_FAILED');
      const data = await response.json() as {
        routes?: Array<{ summary?: { distance?: unknown } }>;
      };
      const meters = data?.routes?.[0]?.summary?.distance;
      const distance = typeof meters === 'number' ? meters / 1000 : Number.NaN;
      if (!Number.isFinite(distance) || distance < 0 || distance > 500) {
        throw new Error('ORS returned an invalid or missing route distance');
      }
      return distance;
    } catch (error) {
      const errorType = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `ORS directions request failed${providerStatus === null ? '' : ` (HTTP ${providerStatus})`}; ${errorType}`,
      );
      throw new ServiceUnavailableException({
        code: 'ROUTING_UNAVAILABLE',
        message: 'تعذر حساب مسافة الطريق من مزود التوجيه؛ لم يتم استخدام مسافة خط مستقيم أو رسوم بديلة.',
      });
    }
  }

  /**
   * Haversine distance (km).
   */
  async calculateDistanceKm(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): Promise<number> {
    const r = await this.db.query<{ distance_km: string }>(
      `SELECT haversine_km($1, $2, $3, $4)::numeric(10,4)::text AS distance_km`,
      [lat1, lon1, lat2, lon2],
    );
    return parseFloat(r.rows[0]?.distance_km ?? '0');
  }

  /**
   * اقرأ كل pricing settings مرة واحدة.
   */
  async getPricingSettings(): Promise<Record<string, number>> {
    const r = await this.db.query<{ key: string; value: any }>(
      `SELECT key, value FROM settings WHERE key LIKE 'pricing.%'`,
    );

    const out: Record<string, number> = {};
    for (const row of r.rows) {
      const shortKey = row.key.replace('pricing.', '');
      const v = row.value;
      if (typeof v === 'number') out[shortKey] = v;
      else if (typeof v === 'string') out[shortKey] = parseFloat(v);
      else if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        const num = Object.values(v)[0];
        out[shortKey] = typeof num === 'number' ? num : parseFloat(String(num ?? 0));
      } else {
        out[shortKey] = 0;
      }
    }

    return out;
  }

  async updateZone(
    id: string,
    fields: {
      baseDeliveryFee?: number; feePerKm?: number; minOrderAmount?: number;
      freeDeliveryThreshold?: number | null; surgeMultiplier?: number; fuelSurcharge?: number; isActive?: boolean;
    },
    actorId: string, actorRole: string | null,
  ): Promise<ZoneRow | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    const map: Array<[string, unknown]> = [
      ['base_delivery_fee', fields.baseDeliveryFee], ['fee_per_km', fields.feePerKm],
      ['min_order_amount', fields.minOrderAmount], ['free_delivery_threshold', fields.freeDeliveryThreshold],
      ['surge_multiplier', fields.surgeMultiplier], ['fuel_surcharge', fields.fuelSurcharge], ['is_active', fields.isActive],
    ];
    for (const [col, val] of map) {
      if (val !== undefined) { params.push(val); sets.push(`${col} = $${params.length}`); }
    }
    if (!sets.length) return this.getZoneById(id);
    return this.db.transaction(async (client) => {
      const before = await client.query('SELECT * FROM delivery_zones WHERE id = $1 FOR UPDATE', [id]);
      if (!before.rows[0]) return null;
      if (fields.isActive === true) {
        const tierResult = await client.query<DistanceTierRow>(
          `SELECT id, zone_id, min_distance_km, max_distance_km, delivery_fee, fee_per_km, is_active
           FROM delivery_zone_distance_tiers
           WHERE zone_id = $1 AND is_active = true
           ORDER BY min_distance_km ASC FOR UPDATE`, [id],
        );
        const active = tierResult.rows;
        let complete = active.length > 0 && Number(active[0].min_distance_km) === 0;
        for (let index = 0; complete && index < active.length; index++) {
          const tier = active[index];
          const min = Number(tier.min_distance_km);
          const max = tier.max_distance_km === null ? null : Number(tier.max_distance_km);
          const fee = Number(tier.fee_per_km);
          if (!Number.isFinite(min) || min < 0 || !Number.isFinite(fee) || fee <= 0
              || (max !== null && (!Number.isFinite(max) || max <= min))) {
            complete = false;
          } else if (max === null) {
            complete = index === active.length - 1;
          } else if (index === active.length - 1 || Number(active[index + 1].min_distance_km) !== max) {
            complete = false;
          }
        }
        if (!complete) {
          const error = new Error('Active delivery zones require contiguous positive per-kilometer-rate distance tiers from zero to an open-ended final tier') as Error & {
            code: string; constraint: string;
          };
          error.code = '23514';
          error.constraint = 'delivery_zones_distance_tiers_complete';
          throw error;
        }
      }
      params.push(id);
      const result = await client.query<ZoneRow>(
        `UPDATE delivery_zones SET ${sets.join(', ')}, updated_at = now()
         WHERE id = $${params.length} RETURNING *`, params,
      );
      const updated = result.rows[0];
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'pricing.delivery_zone.updated','delivery_zone',$3,$4::jsonb,$5::jsonb)`,
        [actorId, actorRole, id, JSON.stringify(before.rows[0]), JSON.stringify(updated)],
      );
      return updated;
    });
  }

  async updatePricingSettings(
    settings: Record<string, number>,
    updatedBy: string,
  ): Promise<number> {
    let count = 0;
    for (const [key, value] of Object.entries(settings)) {
      const r = await this.db.query(
        `
        INSERT INTO settings (key, value, updated_by, updated_at)
        VALUES ($1, $2::jsonb, $3, now())
        ON CONFLICT (key) DO UPDATE SET
          value = EXCLUDED.value,
          updated_by = EXCLUDED.updated_by,
          updated_at = now()
        `,
        [`pricing.${key}`, JSON.stringify(value), updatedBy],
      );
      if ((r.rowCount ?? 0) > 0) count++;
    }
    return count;
  }
}
