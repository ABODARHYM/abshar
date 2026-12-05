import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '../../common/error-codes';
import { DistanceTierRow, PricingRepository, ZoneRow } from './pricing.repository';
import { DeliveryQuoteDto, ZoneResponseDto } from './dto/pricing-response.dto';

export interface PricingContext {
  storeId: string;
  zoneId?: string | null;
  storeLat: number;
  storeLng: number;
  storeDeliveryFee: number;
  storeMinOrderAmount: number;
  addressLat: number;
  addressLng: number;
  subtotal: number;
  city?: string;
  currency: string;
}

interface PricingResult {
  /** Customer-paid fee after threshold discounts. */
  deliveryFee: number;
  /** Full configured tier fee before free-delivery discounts; used for driver earnings. */
  originalDeliveryFee: number;
  distanceKm: number;
  baseFee: number;
  distanceFee: number;
  fuelSurcharge: number;
  surgeMultiplier: number;
  total: number;
  freeDeliveryThreshold: number | null;
  isFreeDelivery: boolean;
  source: 'zone' | 'store' | 'global';
  zoneId: string | null;
  zoneName: string | null;
  distanceTierId: string | null;
  distanceTierMinKm: number;
  distanceTierMaxKm: number | null;
  distanceTierFee: number;
  feePerKm: number;
  distanceSource: 'routing_api';
}

@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);

  constructor(private readonly repo: PricingRepository) {}

  async getStoreQuoteDetails(storeId: string) {
    const store = await this.repo.getStoreQuoteDetails(storeId);
    if (!store) {
      throw new NotFoundException({
        code: ErrorCode.NotFound,
        message: 'المتجر غير موجود أو غير متاح.',
      });
    }
    return {
      storeId: store.id,
      storeLat: Number(store.latitude),
      storeLng: Number(store.longitude),
      storeDeliveryFee: Number(store.delivery_fee),
      storeMinOrderAmount: Number(store.min_order_amount),
      currency: store.currency,
    };
  }

  /**
   * Calculate delivery only from an active, administrator-approved zone,
   * a verified coverage polygon, a configured road route, and one administrator-configured tier.
   * There is deliberately no store/global fee fallback.
   */
  async calculate(ctx: PricingContext): Promise<PricingResult> {
    if (!ctx.zoneId) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'عنوان التوصيل غير مرتبط بمنطقة توصيل. يرجى تحديد المنطقة قبل الطلب.',
      });
    }
    if (!Number.isFinite(ctx.storeLat) || ctx.storeLat < -90 || ctx.storeLat > 90
        || !Number.isFinite(ctx.storeLng) || ctx.storeLng < -180 || ctx.storeLng > 180
        || !Number.isFinite(ctx.addressLat) || ctx.addressLat < -90 || ctx.addressLat > 90
        || !Number.isFinite(ctx.addressLng) || ctx.addressLng < -180 || ctx.addressLng > 180
        || (ctx.storeLat === 0 && ctx.storeLng === 0)) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'تعذر تحديد المسافة لعدم اكتمال إحداثيات المتجر أو العنوان.',
      });
    }

    const zone = await this.repo.getZoneById(ctx.zoneId);
    if (!zone || !zone.is_active) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'منطقة التوصيل غير موجودة أو غير مفعّلة.',
      });
    }

    if (!(await this.repo.isZoneVerifiedForDelivery(zone.id))) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'منطقة التوصيل غير موثقة أو لم تعتمدها الإدارة بعد؛ لا يمكن احتساب رسوم عليها.',
      });
    }

    const coverage = await this.repo.getZoneCoverage(zone.id);
    if (!coverage || !this.isPointInsideCoverage(coverage, ctx.addressLng, ctx.addressLat)) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'موقع العنوان خارج نطاق التوصيل المعتمد لهذه المنطقة.',
        details: [{ field: 'addressLocation', constraints: ['outside_verified_delivery_coverage'] }],
      });
    }

    const routeDistanceKm = await this.repo.calculateRouteDistanceKm(
      ctx.storeLat, ctx.storeLng, ctx.addressLat, ctx.addressLng,
    );
    if (!Number.isFinite(routeDistanceKm) || routeDistanceKm < 0) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'تعذر التحقق من مسافة الطريق؛ لا يمكن احتساب رسوم التوصيل.',
      });
    }
    // Use the unrounded route distance for tier selection to avoid undercharging
    // when a route is just above a band boundary; round only the displayed snapshot.
    const distanceKm = Math.round(routeDistanceKm * 1000) / 1000;

    const tiers = await this.repo.listActiveDistanceTiers(zone.id);
    const tier = tiers.find((item) => {
      const min = Number(item.min_distance_km);
      const max = item.max_distance_km === null ? null : Number(item.max_distance_km);
      return (min === 0 ? routeDistanceKm >= 0 : routeDistanceKm > min)
        && (max === null || routeDistanceKm <= max);
    });

    if (!tier) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'لا توجد شريحة رسوم توصيل تغطي المسافة إلى هذا العنوان. يرجى التواصل مع الإدارة.',
        details: [{ field: 'deliveryDistance', constraints: ['no active distance tier for this zone'] }],
      });
    }

    const settings = await this.repo.getPricingSettings();
    const freeThreshold = zone.free_delivery_threshold !== null
      ? Number(zone.free_delivery_threshold)
      : (settings['free_delivery_threshold'] > 0 ? settings['free_delivery_threshold'] : null);
    const isFreeDelivery = freeThreshold !== null && ctx.subtotal >= freeThreshold;
    const feePerKm = Number(tier.fee_per_km);
    if (!Number.isFinite(feePerKm) || feePerKm <= 0) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'شريحة المسافة لا تحتوي على سعر موجب لكل كيلومتر؛ لا يمكن إنشاء عرض سعر أو طلب قبل اعتماد السعر.',
      });
    }
    const originalDeliveryFee = Math.round(routeDistanceKm * feePerKm);
    const finalFee = isFreeDelivery ? 0 : originalDeliveryFee;
    const total = Math.round((ctx.subtotal + finalFee) * 100) / 100;

    return {
      deliveryFee: finalFee,
      originalDeliveryFee,
      distanceKm,
      baseFee: 0,
      distanceFee: originalDeliveryFee,
      fuelSurcharge: 0,
      surgeMultiplier: 1,
      total,
      freeDeliveryThreshold: freeThreshold,
      isFreeDelivery,
      source: 'zone',
      zoneId: zone.id,
      zoneName: zone.name_ar,
      distanceTierId: tier.id,
      distanceTierMinKm: Number(tier.min_distance_km),
      distanceTierMaxKm: tier.max_distance_km === null ? null : Number(tier.max_distance_km),
      distanceTierFee: originalDeliveryFee,
      feePerKm,
      distanceSource: 'routing_api',
    };
  }

  async getAddressForQuote(addressId: string, userId: string) {
    const address = await this.repo.findAddressForUser(addressId, userId);
    if (!address) {
      throw new NotFoundException({
        code: ErrorCode.NotFound,
        message: 'عنوان التوصيل غير موجود أو لا يتبع حسابك.',
      });
    }
    if (!address.zone_id) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: 'عنوان التوصيل غير مرتبط بمنطقة توصيل.',
      });
    }
    return {
      zoneId: address.zone_id,
      addressLat: Number(address.latitude),
      addressLng: Number(address.longitude),
    };
  }
  /**
   * حساب سعر توصيل معروض للعميل (بدون إنشاء طلب).
   */
  async quote(ctx: PricingContext): Promise<DeliveryQuoteDto> {
    const r = await this.calculate(ctx);

    return {
      deliveryFee: r.deliveryFee,
      distanceKm: r.distanceKm,
      baseFee: r.baseFee,
      distanceFee: r.distanceFee,
      fuelSurcharge: r.fuelSurcharge,
      surgeMultiplier: r.surgeMultiplier,
      subtotal: ctx.subtotal,
      total: r.total,
      freeDeliveryThreshold: r.freeDeliveryThreshold,
      isFreeDelivery: r.isFreeDelivery,
      source: r.source,
      zoneId: r.zoneId,
      zoneName: r.zoneName,
      distanceTierId: r.distanceTierId,
      feePerKm: r.feePerKm,
      currency: ctx.currency,
    };
  }


  async listZonesForAdmin(): Promise<ZoneRow[]> {
    return this.repo.listZonesForAdmin();
  }

  async createZone(input: { cityId: string; districtId?: string | null; nameAr: string; nameEn: string }, actorId: string, actorRole: string | null): Promise<ZoneRow> {
    try {
      const row = await this.repo.createZone(input, actorId, actorRole);
      if (!row) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'المدينة أو الحي غير موجود أو غير موثق.' });
      return row;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException({ code: ErrorCode.Conflict, message: 'اسم منطقة التوصيل مستخدم بالفعل داخل المدينة والحي المحددين.' });
      }
      throw error;
    }
  }

  async updateZoneCoverage(input: {
    zoneId: string; geojson: Record<string, unknown> | null;
    status: 'unverified' | 'verified' | 'rejected'; actorId: string; actorRole: string | null; note: string;
  }): Promise<{ status: string }> {
    const zone = await this.repo.getZoneById(input.zoneId);
    if (!zone) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Delivery zone not found' });
    if (input.status === 'verified') {
      if (zone.is_active) {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'أوقف المنطقة أولاً قبل تعديل حدودها أو إعادة اعتمادها.' });
      }
      if (zone.district_id && !(await this.repo.isZoneGeographyVerified(zone.id))) {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'لا يمكن اعتماد نطاق مرتبط بحي قبل توثيق الحي. يمكن اعتماد نطاق مستقل على مستوى المدينة بعد توثيق حدوده التشغيلية.' });
      }
      if (zone.district_id && zone.district_source_status !== 'verified' && zone.district_source_status !== 'community_verified') {
        throw new BadRequestException({
          code: ErrorCode.ValidationFailed,
          message: 'هذه المنطقة مرتبطة بسجل حي قديم غير موثق. أنشئ منطقة تشغيلية جديدة مستقلة عن السجل القديم بدلاً من اعتمادها.',
        });
      }
      if (!input.geojson || !this.isValidCoverageGeometry(input.geojson)) {
        throw new BadRequestException({
          code: ErrorCode.ValidationFailed,
          message: 'حدود التغطية غير صالحة. استخدم GeoJSON من نوع Polygon أو MultiPolygon بحلقات مغلقة وإحداثيات صحيحة.',
        });
      }
      if (input.note.trim().length < 8) {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed, message: 'أدخل ملاحظة توثيق لا تقل عن 8 أحرف.' });
      }
    }
    if (input.status === 'rejected' && !input.note.trim()) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed, message: 'سبب رفض نطاق التغطية مطلوب.' });
    }
    const updated = await this.repo.updateZoneCoverage(input);
    if (!updated) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Delivery zone not found' });
    return { status: 'ok' };
  }

  private isValidCoverageGeometry(value: Record<string, unknown>): boolean {
    const geometryType = value.type;
    const raw = value.coordinates;
    if (geometryType !== 'Polygon' && geometryType !== 'MultiPolygon') return false;
    const polygons: unknown[] = geometryType === 'Polygon' ? [raw] : (Array.isArray(raw) ? raw : []);
    if (!polygons.length) return false;
    const validPosition = (p: unknown): p is [number, number] =>
      Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
      && p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;
    for (const polygon of polygons) {
      if (!Array.isArray(polygon) || polygon.length === 0) return false;
      for (const ring of polygon) {
        if (!Array.isArray(ring) || ring.length < 4 || !ring.every(validPosition)) return false;
        const positions = ring as [number, number][];
        const first = positions[0], last = positions[positions.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) return false;
        let twiceArea = 0;
        for (let i = 0; i < positions.length - 1; i++) {
          twiceArea += positions[i][0] * positions[i + 1][1] - positions[i + 1][0] * positions[i][1];
        }
        if (Math.abs(twiceArea) < 1e-10) return false;
        const orient = (a: number[], b: number[], d: number[]) =>
          (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
        const intersects = (a: number[], b: number[], d: number[], e: number[]) => {
          const o1 = orient(a, b, d), o2 = orient(a, b, e);
          const o3 = orient(d, e, a), o4 = orient(d, e, b);
          return ((o1 > 1e-10 && o2 < -1e-10) || (o1 < -1e-10 && o2 > 1e-10))
            && ((o3 > 1e-10 && o4 < -1e-10) || (o3 < -1e-10 && o4 > 1e-10));
        };
        const segments = positions.length - 1;
        for (let i = 0; i < segments; i++) {
          for (let j = i + 1; j < segments; j++) {
            if (j === i + 1 || (i === 0 && j === segments - 1)) continue;
            if (intersects(positions[i], positions[i + 1], positions[j], positions[j + 1])) return false;
          }
        }
      }
    }
    return true;
  }

  private isPointInsideCoverage(value: unknown, longitude: number, latitude: number): boolean {
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return false;
    const geometry = value as { type?: unknown; coordinates?: unknown };
    if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return false;
    const polygons: any[] = geometry.type === 'Polygon'
      ? [geometry.coordinates]
      : (Array.isArray(geometry.coordinates) ? geometry.coordinates : []);
    const insideRing = (ring: number[][]): boolean => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
        const cross = (longitude - xi) * (yj - yi) - (latitude - yi) * (xj - xi);
        if (Math.abs(cross) < 1e-10 && longitude >= Math.min(xi, xj) - 1e-10
          && longitude <= Math.max(xi, xj) + 1e-10 && latitude >= Math.min(yi, yj) - 1e-10
          && latitude <= Math.max(yi, yj) + 1e-10) return true;
        const intersects = ((yi > latitude) !== (yj > latitude))
          && (longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi);
        if (intersects) inside = !inside;
      }
      return inside;
    };
    return polygons.some((polygon) => {
      if (!Array.isArray(polygon) || !Array.isArray(polygon[0])) return false;
      if (!insideRing(polygon[0])) return false;
      return !polygon.slice(1).some((hole: number[][]) => insideRing(hole));
    });
  }

  async listDistanceTiers(zoneId: string): Promise<DistanceTierRow[]> {
    const zone = await this.repo.getZoneById(zoneId);
    if (!zone) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Delivery zone not found' });
    }
    return this.repo.listDistanceTiers(zoneId);
  }

  async createDistanceTier(input: {
    zoneId: string; minDistanceKm: number; maxDistanceKm: number | null; feePerKm: number;
  }, actorId: string, actorRole: string | null): Promise<DistanceTierRow> {
    if (!Number.isFinite(input.minDistanceKm) || input.minDistanceKm < 0
        || (input.maxDistanceKm !== null
          && (!Number.isFinite(input.maxDistanceKm) || input.maxDistanceKm <= input.minDistanceKm))
        || !Number.isFinite(input.feePerKm) || input.feePerKm <= 0) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed,
        message: 'حدود المسافة غير صالحة. يجب أن تكون البداية صفراً أو أكثر، والنهاية أكبر من البداية، أو اترك النهاية مفتوحة. سعر الكيلومتر يجب أن يكون أكبر من صفر.' });
    }
    const zone = await this.repo.getZoneById(input.zoneId);
    if (!zone) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Delivery zone not found' });
    }
    if (zone.is_active) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed,
        message: 'أوقف منطقة التوصيل أولاً قبل إضافة شرائح مسافة جديدة.' });
    }
    if (zone.district_id && !(await this.repo.isZoneGeographyVerified(zone.id))) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed,
        message: 'لا يمكن إعداد رسوم هذه المنطقة قبل توثيق المحافظة والمدينة والحي المرتبط بها.' });
    }
    try {
      return await this.repo.createDistanceTier(input, actorId, actorRole);
    } catch (error) {
      const e = error as { code?: string; constraint?: string };
      if (e.constraint === 'delivery_zones_distance_tiers_zone_inactive') {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'أوقف منطقة التوصيل أولاً قبل إضافة شرائح مسافة جديدة.' });
      }
      if (e.code === '23514' || e.code === '23505') {
        throw new BadRequestException({
          code: ErrorCode.ValidationFailed,
          message: 'شريحة المسافة تتداخل مع شريحة نشطة أخرى في المنطقة نفسها.',
        });
      }
      throw error;
    }
  }

  async updateDistanceTier(id: string, fields: {
    minDistanceKm?: number; maxDistanceKm?: number | null; feePerKm?: number; isActive?: boolean;
  }, actorId: string, actorRole: string | null): Promise<DistanceTierRow> {
    const current = await this.repo.getDistanceTierById(id);
    if (!current) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Distance tier not found' });
    const onlyDeactivation = fields.isActive === false && Object.keys(fields).every((key) => key === 'isActive');
    const zone = await this.repo.getZoneById(current.zone_id);
    if (!zone) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Delivery zone not found' });
    if (!onlyDeactivation && zone.district_id && !(await this.repo.isZoneGeographyVerified(current.zone_id))) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed,
        message: 'لا يمكن تعديل أو تفعيل شريحة منطقة جغرافيتها غير موثقة؛ يمكن إيقاف الشريحة فقط.' });
    }
    if (zone.is_active && (fields.minDistanceKm !== undefined || fields.maxDistanceKm !== undefined || fields.isActive !== undefined)) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed,
        message: 'أوقف منطقة التوصيل أولاً قبل تغيير حدود الشريحة أو حالتها؛ يمكن تعديل سعر الكيلومتر فقط أثناء التشغيل.' });
    }
    const nextMin = fields.minDistanceKm ?? Number(current.min_distance_km);
    const nextMax = fields.maxDistanceKm !== undefined
      ? fields.maxDistanceKm : (current.max_distance_km === null ? null : Number(current.max_distance_km));
    if (!Number.isFinite(nextMin) || nextMin < 0
        || (nextMax !== null && (!Number.isFinite(nextMax) || nextMax <= nextMin))
        || (fields.feePerKm !== undefined && (!Number.isFinite(fields.feePerKm) || fields.feePerKm <= 0))
        || (!onlyDeactivation && (!Number.isFinite(fields.feePerKm ?? Number(current.fee_per_km))
          || (fields.feePerKm ?? Number(current.fee_per_km)) <= 0))) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed,
        message: 'حدود المسافة غير صالحة. يجب أن تكون البداية صفراً أو أكثر، والنهاية أكبر من البداية، أو اترك النهاية مفتوحة.' });
    }
    try {
      const row = await this.repo.updateDistanceTier(id, fields, actorId, actorRole);
      if (!row) {
        throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Distance tier not found' });
      }
      return row;
    } catch (error) {
      const e = error as { code?: string; constraint?: string };
      if (e.constraint === 'delivery_zones_active_distance_tier_boundaries') {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'أوقف منطقة التوصيل أولاً قبل تغيير حدود الشريحة أو حالتها؛ يمكن تعديل سعر الكيلومتر فقط أثناء التشغيل.' });
      }
      if (e.code === '23514' || e.code === '23505') {
        throw new BadRequestException({
          code: ErrorCode.ValidationFailed,
          message: 'تعديل الشريحة يسبب تداخلاً مع شريحة نشطة أخرى.',
        });
      }
      throw error;
    }
  }

  async deactivateDistanceTier(id: string, actorId: string, actorRole: string | null): Promise<{ status: string }> {
    const current = await this.repo.getDistanceTierById(id);
    if (!current) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Distance tier not found' });
    const zone = await this.repo.getZoneById(current.zone_id);
    if (zone?.is_active) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed,
        message: 'أوقف منطقة التوصيل أولاً قبل إيقاف شريحة؛ يجب الحفاظ على تغطية المسافات أثناء التشغيل.' });
    }
    const row = await this.repo.updateDistanceTier(id, { isActive: false }, actorId, actorRole);
    if (!row) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Distance tier not found' });
    }
    return { status: 'ok' };
  }

  async listZones(): Promise<ZoneResponseDto[]> {
    const rows = await this.repo.listActiveZones();
    return rows.map((z) => this.toZoneResponse(z));
  }

  async getZone(id: string): Promise<ZoneResponseDto> {
    // This route is customer-readable. Keep full legacy records on the
    // permission-protected admin list only; never reveal unverified fee fields.
    const z = await this.repo.getActiveVerifiedZoneById(id);
    if (!z) {
      throw new NotFoundException({
        code: ErrorCode.NotFound,
        message: 'Zone not found',
      });
    }
    return this.toZoneResponse(z);
  }

  private hasCompleteDistanceTierCoverage(tiers: DistanceTierRow[]): boolean {
    const active = tiers.filter((tier) => tier.is_active)
      .slice().sort((a, b) => Number(a.min_distance_km) - Number(b.min_distance_km));
    if (!active.length || Number(active[0].min_distance_km) !== 0) return false;
    for (let index = 0; index < active.length; index++) {
      const tier = active[index];
      const min = Number(tier.min_distance_km);
      const max = tier.max_distance_km === null ? null : Number(tier.max_distance_km);
      const fee = Number(tier.fee_per_km);
      if (!Number.isFinite(min) || min < 0 || !Number.isFinite(fee) || fee <= 0
          || (max !== null && (!Number.isFinite(max) || max <= min))) return false;
      if (max === null) return index === active.length - 1;
      if (index === active.length - 1 || Number(active[index + 1].min_distance_km) !== max) return false;
    }
    return false;
  }

  async updateZone(
    id: string,
    dto: {
      baseDeliveryFee?: number;
      feePerKm?: number;
      minOrderAmount?: number;
      freeDeliveryThreshold?: number | null;
      surgeMultiplier?: number;
      fuelSurcharge?: number;
      isActive?: boolean;
    },
    actorId: string, actorRole: string | null,
  ): Promise<ZoneResponseDto> {
    if (dto.isActive === true) {
      if (!(await this.repo.isZoneVerifiedForDelivery(id))) {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'لا يمكن تفعيل المنطقة قبل توثيق تسلسلها الجغرافي واعتماد حدود التغطية.' });
      }
      const activeTiers = await this.repo.listActiveDistanceTiers(id);
      if (!this.hasCompleteDistanceTierCoverage(activeTiers)) {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'لا يمكن تفعيل المنطقة قبل تغطية المسافات من صفر كم إلى نهاية مفتوحة بشرائح متصلة، بسعر موجب لكل كيلومتر في كل شريحة.' });
      }
      const routingStatus = this.getRoutingProviderStatus();
      if (!routingStatus.configured) {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'لا يمكن تفعيل التوصيل قبل إعداد عنوان HTTPS صالح وآمن لمزود مسافة الطريق.' });
      }
    }
    let z: ZoneRow | null;
    try {
      z = await this.repo.updateZone(id, dto, actorId, actorRole);
    } catch (error) {
      const e = error as { code?: string; constraint?: string };
      if (e.constraint === 'delivery_zones_distance_tiers_complete') {
        throw new BadRequestException({ code: ErrorCode.ValidationFailed,
          message: 'لا يمكن تفعيل المنطقة قبل تغطية المسافات من صفر كم إلى نهاية مفتوحة بشرائح متصلة، برسوم موجبة لكل شريحة.' });
      }
      throw error;
    }
    if (!z) {
      throw new NotFoundException({
        code: ErrorCode.NotFound,
        message: 'Zone not found',
      });
    }
    return this.toZoneResponse(z);
  }

  getRoutingProviderStatus(): { provider: 'openrouteservice'; configured: boolean; protocol: 'https' | 'missing_or_invalid' } {
    const endpoint = process.env.ROUTING_API_URL?.trim();
    const apiKey = process.env.ROUTING_API_KEY?.trim();
    try {
      const parsed = new URL(endpoint ?? '');
      const configured = parsed.origin === 'https://api.heigit.org'
        && parsed.pathname === '/openrouteservice/v2/directions/driving-car/json'
        && !parsed.username && !parsed.password && !parsed.search && !parsed.hash
        && Boolean(apiKey);
      return { provider: 'openrouteservice', configured, protocol: configured ? 'https' : 'missing_or_invalid' };
    } catch {
      return { provider: 'openrouteservice', configured: false, protocol: 'missing_or_invalid' };
    }
  }

  /**
   * Performs a real, non-mutating provider request using fixed public test coordinates.
   * The result intentionally excludes endpoint details, credentials, and raw provider errors.
   */
  async testRoutingProvider(): Promise<{
    provider: 'openrouteservice';
    configured: boolean;
    success: boolean;
    routeDistanceKm: number | null;
    latencyMs: number;
    message: string;
  }> {
    const readiness = this.getRoutingProviderStatus();
    if (!readiness.configured) {
      return {
        provider: 'openrouteservice', configured: false, success: false,
        routeDistanceKm: null, latencyMs: 0,
        message: 'إعداد مزود التوجيه غير مكتمل؛ لم يتم إرسال أي طلب خارجي.',
      };
    }
    const startedAt = Date.now();
    try {
      // Brandenburg Gate to Alexanderplatz, Berlin; fixed provider smoke-test route.
      const routeDistanceKm = await this.repo.calculateRouteDistanceKm(
        52.5163, 13.3777, 52.5219, 13.4132,
      );
      return {
        provider: 'openrouteservice', configured: true, success: true,
        routeDistanceKm: Math.round(routeDistanceKm * 1000) / 1000,
        latencyMs: Date.now() - startedAt,
        message: 'نجح الاتصال بمزود التوجيه وحُسبت مسافة طريق فعلية.',
      };
    } catch {
      return {
        provider: 'openrouteservice', configured: true, success: false,
        routeDistanceKm: null, latencyMs: Date.now() - startedAt,
        message: 'تعذر الاتصال بمزود التوجيه أو حساب المسافة؛ لم تُستخدم مسافة بديلة.',
      };
    }
  }

  async getSettings(): Promise<Record<string, number>> {
    return this.repo.getPricingSettings();
  }

  async updateSettings(
    actorId: string,
    settings: Record<string, number>,
  ): Promise<{ updated: number }> {
    const n = await this.repo.updatePricingSettings(settings, actorId);
    return { updated: n };
  }

  private toZoneResponse(z: ZoneRow): ZoneResponseDto {
    return {
      id: z.id,
      city: z.city,
      cityId: z.city_id ?? null,
      districtId: z.district_id ?? null,
      nameAr: z.name_ar,
      nameEn: z.name_en,
      baseDeliveryFee: Number(z.base_delivery_fee),
      feePerKm: Number(z.fee_per_km),
      minOrderAmount: Number(z.min_order_amount),
      freeDeliveryThreshold:
        z.free_delivery_threshold !== null
          ? Number(z.free_delivery_threshold)
          : null,
      surgeMultiplier: Number(z.surge_multiplier),
      fuelSurcharge: Number(z.fuel_surcharge),
      isActive: z.is_active,
    };
  }
}
