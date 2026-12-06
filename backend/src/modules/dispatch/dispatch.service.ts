import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DispatchRepository, DriverNearbyRow } from './dispatch.repository';
import { NotificationsService } from '../notifications/notifications.service';
import { DispatchResultDto, NearbyDriverDto } from './dto/smart-dispatch.dto';

// ═══════════════ Constants ═══════════════

const ALL_ELIGIBLE_DRIVERS_LIMIT = 2_147_483_647; // PostgreSQL LIMIT max; effectively unbounded
const OFFER_TTL_SECONDS = 30;     // 30 ثانية للعرض
const MAX_ROUNDS = 3;             // 3 جولات قبل الـ broadcast

@Injectable()
export class DispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DispatchService.name);
  private expiryTimer?: ReturnType<typeof setInterval>;
  private processingExpiredOffers = false;

  constructor(
    private readonly repo: DispatchRepository,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.expiryTimer = setInterval(() => { void this.cleanupExpiredOffers(); }, 10_000);
  }

  onModuleDestroy(): void {
    if (this.expiryTimer) clearInterval(this.expiryTimer);
  }

  /**
   * 🎯 Smart Dispatch — يستدعيه StoreOwner عند markReady
   *
   * 1. يحسب الجولة الحالية
   * 2. يرسل العرض فورًا إلى جميع المندوبين المؤهلين في نطاق المتجر
   * 3. بعد استنفاد الجولات، يستمر التوزيع عبر Broadcast للمؤهلين الجدد
   */
  async dispatchOrder(params: {
    orderId: string;
    orderNumber: string;
    storeId: string;
    deliveryArea: string;
  }): Promise<DispatchResultDto> {
    // 1) معلومات المتجر
    const store = await this.repo.getStoreInfo(params.storeId);
    if (!store) {
      this.logger.warn(`Store ${params.storeId} not found`);
      return this.emptyResult(params.orderId);
    }
    const storeLat = store.latitude == null ? Number.NaN : Number(store.latitude);
    const storeLng = store.longitude == null ? Number.NaN : Number(store.longitude);
    if (
      !Number.isFinite(storeLat) || !Number.isFinite(storeLng) ||
      storeLat < -90 || storeLat > 90 || storeLng < -180 || storeLng > 180
    ) {
      this.logger.warn(`Store ${params.storeId} has missing or invalid coordinates; dispatch skipped`);
      return this.emptyResult(params.orderId);
    }

    // Avoid creating duplicate offers when dispatch was already started during preparation.
    const activeOffers = await this.repo.getActiveOffers(params.orderId);
    const currentRound = await this.repo.getCurrentRound(params.orderId);
    if (activeOffers.length > 0) {
      return {
        orderId: params.orderId,
        roundNumber: currentRound,
        driversOffered: activeOffers.length,
        driversTier: currentRound > MAX_ROUNDS ? 2 : 1,
        usesBroadcast: currentRound > MAX_ROUNDS,
        estimatedRadius: 0,
      };
    }
    const nextRound = currentRound + 1;

    // 3) المندوبون الذين عُرض عليهم سابقًا
    const offeredIds = await this.repo.getOfferedDriverIds(params.orderId);

    // 4) هل وصلنا للحد الأقصى من الجولات → broadcast
    if (nextRound > MAX_ROUNDS) {
      return this.broadcastToAll({
        ...params,
        storeLat,
        storeLng,
        excludedDriverIds: offeredIds,
        roundNumber: nextRound,
      });
    }

    // 5) احصل على جميع المندوبين المؤهلين في نطاق المتجر
    const drivers = await this.repo.findNearbyAvailableDrivers({
      storeLat: Number(store.latitude),
      storeLng: Number(store.longitude),
      excludeDriverIds: offeredIds,
      limit: ALL_ELIGIBLE_DRIVERS_LIMIT,
    });

    if (drivers.length === 0) {
      this.logger.warn(`No available drivers for order ${params.orderNumber}`);
      return this.emptyResult(params.orderId, nextRound);
    }

    // 6) أنشئ عرضًا لكل مندوب + إشعار
    const expiresAt = new Date(Date.now() + OFFER_TTL_SECONDS * 1000);
    let offered = 0;

    for (const d of drivers) {
      let offerCreated = false;
      try {
        const created = await this.repo.createOffer({
          orderId: params.orderId,
          driverId: d.user_id,
          expiresAt,
          roundNumber: nextRound,
          tier: 1,
          distanceKm: Number(d.distance_km),
          mode: 'auto',
        });
        if (!created) break;
        offerCreated = true;

        await this.notifications.notifyDriverNewTask(
          d.user_id,
          params.orderNumber,
          store.name_ar,
          params.deliveryArea,
          Number(d.distance_km),
          OFFER_TTL_SECONDS,
          params.orderId,
        );

        offered++;
      } catch {
        // Do not strand an active offer when its notification could not be queued.
        if (offerCreated) {
          try {
            await this.repo.removeOffer(params.orderId, d.user_id);
          } catch {
            this.logger.error(
              `Failed to roll back an unnotified offer for order ${params.orderNumber}`,
            );
          }
        }
        this.logger.warn(
          `Failed to create or notify an offer for order ${params.orderNumber}`,
        );
      }
    }

    this.logger.log(
      `[SmartDispatch] Round ${nextRound} — offered to ${offered} drivers for order ${params.orderNumber}`,
    );

    return {
      orderId: params.orderId,
      roundNumber: nextRound,
      driversOffered: offered,
      driversTier: 1,
      usesBroadcast: false,
      estimatedRadius: drivers.length > 0 ? Number(drivers[drivers.length - 1].distance_km) : 0,
    };
  }

  /**
   * 📣 Broadcast — لكل المندوبين المتاحين
   */
  private async broadcastToAll(params: {
    orderId: string;
    orderNumber: string;
    storeId: string;
    storeLat: number;
    storeLng: number;
    deliveryArea: string;
    excludedDriverIds: string[];
    roundNumber: number;
  }): Promise<DispatchResultDto> {
    const drivers = await this.repo.findNearbyAvailableDrivers({
      storeLat: params.storeLat,
      storeLng: params.storeLng,
      excludeDriverIds: params.excludedDriverIds,
      limit: ALL_ELIGIBLE_DRIVERS_LIMIT,
    });

    if (drivers.length === 0) {
      this.logger.warn(`No drivers for broadcast order ${params.orderNumber}`);
      return this.emptyResult(params.orderId, params.roundNumber, true);
    }

    const expiresAt = new Date(Date.now() + 120 * 1000); // 2 دقيقة للـ broadcast
    let offered = 0;

    for (const d of drivers) {
      let offerCreated = false;
      try {
        const created = await this.repo.createOffer({
          orderId: params.orderId,
          driverId: d.user_id,
          expiresAt,
          roundNumber: params.roundNumber,
          tier: 2,
          distanceKm: Number(d.distance_km),
          mode: 'auto',
        });
        if (!created) break;
        offerCreated = true;

        await this.notifications.notifyDriverNewTask(
          d.user_id,
          params.orderNumber,
          'متجر',
          params.deliveryArea,
          Number(d.distance_km),
          120,
          params.orderId,
        );

        offered++;
      } catch {
        if (offerCreated) {
          try {
            await this.repo.removeOffer(params.orderId, d.user_id);
          } catch {
            this.logger.error(
              `Failed to roll back an unnotified broadcast offer for order ${params.orderNumber}`,
            );
          }
        }
        this.logger.warn(
          `Broadcast offer creation or notification failed for order ${params.orderNumber}`,
        );
      }
    }

    this.logger.log(
      `[SmartDispatch] BROADCAST to ${offered} drivers for order ${params.orderNumber}`,
    );

    return {
      orderId: params.orderId,
      roundNumber: params.roundNumber,
      driversOffered: offered,
      driversTier: 2,
      usesBroadcast: true,
      estimatedRadius: drivers.length > 0 ? Number(drivers[drivers.length - 1].distance_km) : 0,
    };
  }

  /**
   * عند قبول مندوب → احذف كل العروض الأخرى + الإشعارات
   */
  async onDriverAccepted(orderId: string, driverId: string): Promise<void> {
    // 1) احذف إشعارات ORDER_READY لكل المندوبين
    await this.notifications.removeOrderReadyNotifications(orderId);

    // 2) احذف كل العروض الأخرى
    const removed = await this.repo.removeAllOffersForOrder(orderId);
    this.logger.log(
      `[SmartDispatch] Driver ${driverId} accepted — removed ${removed} other offers`,
    );

    // 3) أعد إسناد هذا المندوب (assignment مُسجَّل بالفعل في driver.service)
  }

  /**
   * إلغاء توزيع الطلب (إذا أُلغي من المتجر)
   */
  async cancelDispatch(orderId: string): Promise<void> {
    await this.notifications.removeOrderReadyNotifications(orderId);
    await this.repo.removeAllOffersForOrder(orderId);
    this.logger.log(`[SmartDispatch] Cancelled dispatch for order ${orderId}`);
  }

  /**
   * تنظيف العروض المنتهية — يُستدعى دوريًا (cron)
   */
  async cleanupExpiredOffers(): Promise<number> {
    if (this.processingExpiredOffers) return 0;
    this.processingExpiredOffers = true;
    try {
      const { expiredCount, orders } = await this.repo.expireOffersAndFindReadyOrders();
      for (const order of orders) {
        try {
          await this.dispatchOrder(order);
        } catch (err) {
          this.logger.warn(`Redispatch failed for order ${order.orderNumber}: ${(err as Error).message}`);
        }
      }
      if (expiredCount > 0) {
        this.logger.log(`[SmartDispatch] Expired ${expiredCount} offers; retried ${orders.length} ready orders`);
      }
      return expiredCount;
    } catch (err) {
      this.logger.error(`Expired-offer processing failed: ${(err as Error).message}`);
      return 0;
    } finally {
      this.processingExpiredOffers = false;
    }
  }

  /**
   * أرجع المندوبين القريبين (لأغراض debugging/admin)
   */
  async getNearbyDrivers(params: {
    storeId: string;
    limit?: number;
  }): Promise<NearbyDriverDto[]> {
    const store = await this.repo.getStoreInfo(params.storeId);
    if (!store || store.latitude == null || store.longitude == null) return [];
    const storeLat = Number(store.latitude);
    const storeLng = Number(store.longitude);
    if (
      !Number.isFinite(storeLat) || !Number.isFinite(storeLng) ||
      storeLat < -90 || storeLat > 90 || storeLng < -180 || storeLng > 180
    ) return [];

    const drivers = await this.repo.findNearbyAvailableDrivers({
      storeLat,
      storeLng,
      limit: params.limit ?? 10,
    });

    return drivers.map((d) => ({
      driverId: d.user_id,
      fullName: d.full_name,
      distanceKm: Number(d.distance_km),
      ratingAvg: Number(d.rating_avg),
      availability: d.availability,
    }));
  }

  // ═══════════════ Helpers ═══════════════

  private emptyResult(
    orderId: string,
    roundNumber = 0,
    broadcast = false,
  ): DispatchResultDto {
    return {
      orderId,
      roundNumber,
      driversOffered: 0,
      driversTier: broadcast ? 2 : 1,
      usesBroadcast: broadcast,
      estimatedRadius: 0,
    };
  }
}
