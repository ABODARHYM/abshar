import 'reflect-metadata';

jest.mock('../../auth/guards/jwt-auth.guard', () => ({
  JwtAuthGuard: class JwtAuthGuard {},
}));
jest.mock('../../auth/guards/permissions.guard', () => ({
  PermissionsGuard: class PermissionsGuard {},
}));
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PERMISSIONS_KEY } from '../../auth/decorators/require-permission.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { PricingService } from './pricing.service';
import { PricingController } from './pricing.controller';

describe('PricingController public and administrative access', () => {
  const store = {
    storeId: 'store-1',
    storeLat: 15.3,
    storeLng: 44.2,
    storeDeliveryFee: 0,
    storeMinOrderAmount: 0,
    currency: 'YER',
  };
  const quoteResult = { deliveryFee: 250, distanceKm: 3.2, total: 1250 } as any;
  let service: jest.Mocked<Pick<PricingService, 'getStoreQuoteDetails' | 'quote' | 'testRoutingProvider'>>;
  let controller: PricingController;

  beforeEach(() => {
    service = {
      getStoreQuoteDetails: jest.fn().mockResolvedValue(store),
      quote: jest.fn().mockResolvedValue(quoteResult),
      testRoutingProvider: jest.fn().mockResolvedValue({
        provider: 'openrouteservice', configured: true, success: true,
        routeDistanceKm: 2.7, latencyMs: 120, message: 'ok',
      }),
    };
    controller = new PricingController(service as unknown as PricingService);
  });

  it('serves a coordinate-based quote without authentication metadata', async () => {
    const query = {
      storeId: 'store-1',
      zoneId: 'zone-1',
      addressLat: 15.31,
      addressLng: 44.21,
      subtotal: 1000,
    };

    await expect(controller.quote(query as any)).resolves.toBe(quoteResult);
    expect(service.getStoreQuoteDetails).toHaveBeenCalledWith('store-1');
    expect(service.quote).toHaveBeenCalledWith({
      ...store,
      zoneId: 'zone-1',
      addressLat: 15.31,
      addressLng: 44.21,
      subtotal: 1000,
    });
    expect(Reflect.getMetadata(GUARDS_METADATA, PricingController)).toBeUndefined();
    expect(Reflect.getMetadata(GUARDS_METADATA, PricingController.prototype.quote)).toBeUndefined();
  });

  it('rejects incomplete public quote coordinates before reading store data', async () => {
    await expect(controller.quote({
      storeId: 'store-1',
      zoneId: 'zone-1',
      addressLat: 15.31,
    } as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.getStoreQuoteDetails).not.toHaveBeenCalled();
  });

  it('keeps public zone reads unauthenticated', () => {
    for (const method of ['listZones', 'getZone']) {
      expect(Reflect.getMetadata(GUARDS_METADATA, (PricingController.prototype as any)[method])).toBeUndefined();
    }
  });

  it('protects every administrative pricing endpoint with JWT and permission guards', () => {
    const requirements: Record<string, string> = {
      getRoutingProviderStatus: 'zones.manage',
      testRoutingProvider: 'zones.manage',
      listZonesForAdmin: 'zones.manage',
      createZone: 'zones.manage',
      updateZone: 'zones.manage',
      updateZoneCoverage: 'zones.manage',
      listDistanceTiers: 'zones.manage',
      createDistanceTier: 'zones.manage',
      updateDistanceTier: 'zones.manage',
      deactivateDistanceTier: 'zones.manage',
      getSettings: 'settings.manage',
      updateSettings: 'settings.manage',
    };

    for (const [method, permission] of Object.entries(requirements)) {
      const handler = (PricingController.prototype as any)[method];
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
        JwtAuthGuard,
        PermissionsGuard,
      ]);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([permission]);
    }
  });
});
