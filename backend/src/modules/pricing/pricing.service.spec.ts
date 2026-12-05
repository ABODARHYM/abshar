import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PricingService } from './pricing.service';

describe('PricingService distance-tier pricing', () => {
  const zone = {
    id: 'zone-1', city: 'Marib', name_ar: 'المدينة', name_en: 'City',
    base_delivery_fee: 0, fee_per_km: 0, min_order_amount: 0,
    free_delivery_threshold: null, surge_multiplier: 1, fuel_surcharge: 0,
    is_active: true,
  };

  const context = {
    storeId: 'store-1', zoneId: 'zone-1',
    storeLat: 15.4, storeLng: 45.3,
    storeDeliveryFee: 0, storeMinOrderAmount: 0,
    addressLat: 15.41, addressLng: 45.31,
    subtotal: 1000, currency: 'YER',
  };

  function makeService(tiers: any[] = [{
    id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2,
    max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true,
  }], zoneOverride: any = zone) {
    const repo = {
      getZoneById: jest.fn().mockResolvedValue(zoneOverride),
      getActiveVerifiedZoneById: jest.fn().mockResolvedValue(zoneOverride),
      isZoneVerifiedForDelivery: jest.fn().mockResolvedValue(true),
      isZoneGeographyVerified: jest.fn().mockResolvedValue(true),
      getZoneCoverage: jest.fn().mockResolvedValue({"type":"Polygon","coordinates":[[[45.3,15.4],[45.32,15.4],[45.32,15.42],[45.3,15.42],[45.3,15.4]]]}),
      calculateRouteDistanceKm: jest.fn().mockResolvedValue(3.2),
      listActiveDistanceTiers: jest.fn().mockResolvedValue(tiers),
      listDistanceTiers: jest.fn().mockResolvedValue(tiers),
      getPricingSettings: jest.fn().mockResolvedValue({}),
      findAddressForUser: jest.fn().mockResolvedValue({ zone_id: 'zone-1', latitude: 15.41, longitude: 45.31 }),
      updateZoneCoverage: jest.fn().mockResolvedValue(true),
      updateZone: jest.fn().mockResolvedValue({ ...zone, is_active: true }),
      getDistanceTierById: jest.fn().mockResolvedValue({ id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true }),
      createDistanceTier: jest.fn().mockResolvedValue({ id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true }),
      updateDistanceTier: jest.fn().mockResolvedValue({ id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true }),
    };
    return { service: new PricingService(repo as any), repo };
  }

  it('resolves quote coordinates and zone from the authenticated customer address', async () => {
    const { service, repo } = makeService();
    await expect(service.getAddressForQuote('address-1', 'customer-1')).resolves.toEqual({
      zoneId: 'zone-1', addressLat: 15.41, addressLng: 45.31,
    });
    expect(repo.findAddressForUser).toHaveBeenCalledWith('address-1', 'customer-1');
  });

  it('rejects quote lookup when the address is not owned by the customer', async () => {
    const { service, repo } = makeService();
    repo.findAddressForUser.mockResolvedValue(null);
    await expect(service.getAddressForQuote('address-1', 'other-customer')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects quote lookup for an address without a delivery zone', async () => {
    const { service, repo } = makeService();
    repo.findAddressForUser.mockResolvedValue({ zone_id: null, latitude: 15.41, longitude: 45.31 });
    await expect(service.getAddressForQuote('address-1', 'customer-1')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('does not expose unverified legacy zones through the customer detail route', async () => {
    const { service, repo } = makeService();
    repo.getActiveVerifiedZoneById.mockResolvedValue(null);
    await expect(service.getZone('legacy-zone')).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.getActiveVerifiedZoneById).toHaveBeenCalledWith('legacy-zone');
    expect(repo.getZoneById).not.toHaveBeenCalled();
  });

  it('lists inactive and active distance tiers for administrator recovery', async () => {
    const { service, repo } = makeService();
    const tiers = [
      { id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: false },
      { id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true },
    ];
    repo.listDistanceTiers.mockResolvedValue(tiers);
    await expect(service.listDistanceTiers('zone-1')).resolves.toEqual(tiers);
    expect(repo.listDistanceTiers).toHaveBeenCalledWith('zone-1');
  });

  it('calculates the fee from exact route kilometers and the selected band rate', async () => {
    const { service } = makeService();
    const result = await service.calculate(context);
    expect(result.deliveryFee).toBe(800);
    expect(result.originalDeliveryFee).toBe(800);
    expect(result.distanceKm).toBe(3.2);
    expect(result.distanceTierId).toBe('tier-2-4');
    expect(result.zoneId).toBe('zone-1');
    expect(result.source).toBe('zone');
  });

  it('rounds a fractional Yemeni rial to the nearest whole rial', async () => {
    const { service, repo } = makeService();
    repo.calculateRouteDistanceKm.mockResolvedValue(3.202);
    const result = await service.calculate(context);
    expect(result.feePerKm).toBe(250);
    expect(result.originalDeliveryFee).toBe(801);
    expect(result.deliveryFee).toBe(801);
  });

  it('preserves the original per-kilometer fee when the free-delivery threshold waives the customer fee', async () => {
    const { service } = makeService(undefined, { ...zone, free_delivery_threshold: 500 });
    const result = await service.calculate(context);
    expect(result.deliveryFee).toBe(0);
    expect(result.originalDeliveryFee).toBe(800);
    expect(result.isFreeDelivery).toBe(true);
  });

  it('does not use store or global fallback when address has no zone', async () => {
    const { service } = makeService();
    await expect(service.calculate({ ...context, zoneId: null })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks activation of a zone without verified coverage', async () => {
    const { service, repo } = makeService();
    repo.isZoneVerifiedForDelivery.mockResolvedValue(false);
    await expect(service.updateZone('zone-1', { isActive: true }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.updateZone).not.toHaveBeenCalled();
  });

  it('allows activation with at least one active approved distance tier and secure routing', async () => {
    const previous = process.env.ROUTING_API_URL;
    const previousKey = process.env.ROUTING_API_KEY;
    process.env.ROUTING_API_URL = 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/json';
    process.env.ROUTING_API_KEY = 'test-api-key';
    try {
      const { service, repo } = makeService([
        { id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true },
        { id: 'tier-2-plus', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: null, delivery_fee: 0, fee_per_km: 250, is_active: true },
      ]);
      await expect(service.updateZone('zone-1', { isActive: true }, 'admin-1', 'admin')).resolves.toBeDefined();
      expect(repo.updateZone).toHaveBeenCalledWith('zone-1', { isActive: true }, 'admin-1', 'admin');
    } finally {
      if (previous === undefined) delete process.env.ROUTING_API_URL;
      else process.env.ROUTING_API_URL = previous;
      if (previousKey === undefined) delete process.env.ROUTING_API_KEY;
      else process.env.ROUTING_API_KEY = previousKey;
    }
  });

  it('blocks activation when distance bands have a gap or no open-ended final band', async () => {
    const { service, repo } = makeService([
      { id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true },
      { id: 'tier-3-plus', zone_id: 'zone-1', min_distance_km: 3, max_distance_km: null, delivery_fee: 0, fee_per_km: 250, is_active: true },
    ]);
    const previous = process.env.ROUTING_API_URL;
    const previousKey = process.env.ROUTING_API_KEY;
    process.env.ROUTING_API_URL = 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/json';
    process.env.ROUTING_API_KEY = 'test-api-key';
    try {
      await expect(service.updateZone('zone-1', { isActive: true }, 'admin-1', 'admin'))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(repo.updateZone).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.ROUTING_API_URL; else process.env.ROUTING_API_URL = previous;
      if (previousKey === undefined) delete process.env.ROUTING_API_KEY; else process.env.ROUTING_API_KEY = previousKey;
    }
  });

  it('reports only safe readiness metadata for the canonical ORS configuration', () => {
    const previousUrl = process.env.ROUTING_API_URL;
    const previousKey = process.env.ROUTING_API_KEY;
    process.env.ROUTING_API_URL = 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/json';
    process.env.ROUTING_API_KEY = 'never-return-this-secret';
    try {
      const { service } = makeService();
      expect(service.getRoutingProviderStatus()).toEqual({
        provider: 'openrouteservice', configured: true, protocol: 'https',
      });
      expect(JSON.stringify(service.getRoutingProviderStatus())).not.toContain('never-return-this-secret');
    } finally {
      if (previousUrl === undefined) delete process.env.ROUTING_API_URL;
      else process.env.ROUTING_API_URL = previousUrl;
      if (previousKey === undefined) delete process.env.ROUTING_API_KEY;
      else process.env.ROUTING_API_KEY = previousKey;
    }
  });

  it('performs a real routing smoke-test request and returns only safe diagnostics', async () => {
    const previousUrl = process.env.ROUTING_API_URL;
    const previousKey = process.env.ROUTING_API_KEY;
    process.env.ROUTING_API_URL = 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/json';
    process.env.ROUTING_API_KEY = 'do-not-return-this-secret';
    try {
      const { service, repo } = makeService();
      repo.calculateRouteDistanceKm.mockResolvedValue(2.734);
      await expect(service.testRoutingProvider()).resolves.toEqual({
        provider: 'openrouteservice', configured: true, success: true,
        routeDistanceKm: 2.734, latencyMs: expect.any(Number),
        message: 'نجح الاتصال بمزود التوجيه وحُسبت مسافة طريق فعلية.',
      });
      expect(repo.calculateRouteDistanceKm).toHaveBeenCalledWith(52.5163, 13.3777, 52.5219, 13.4132);
      expect(JSON.stringify(await service.testRoutingProvider())).not.toContain('do-not-return-this-secret');
    } finally {
      if (previousUrl === undefined) delete process.env.ROUTING_API_URL; else process.env.ROUTING_API_URL = previousUrl;
      if (previousKey === undefined) delete process.env.ROUTING_API_KEY; else process.env.ROUTING_API_KEY = previousKey;
    }
  });

  it('does not call the provider when routing configuration is incomplete', async () => {
    const previousUrl = process.env.ROUTING_API_URL;
    const previousKey = process.env.ROUTING_API_KEY;
    delete process.env.ROUTING_API_URL;
    delete process.env.ROUTING_API_KEY;
    try {
      const { service, repo } = makeService();
      await expect(service.testRoutingProvider()).resolves.toMatchObject({
        provider: 'openrouteservice', configured: false, success: false,
        routeDistanceKm: null, latencyMs: 0,
      });
      expect(repo.calculateRouteDistanceKm).not.toHaveBeenCalled();
    } finally {
      if (previousUrl === undefined) delete process.env.ROUTING_API_URL; else process.env.ROUTING_API_URL = previousUrl;
      if (previousKey === undefined) delete process.env.ROUTING_API_KEY; else process.env.ROUTING_API_KEY = previousKey;
    }
  });

  it.each([
    'http://api.heigit.org/openrouteservice/v2/directions/driving-car/json',
    'https://api.heigit.org.evil.test/openrouteservice/v2/directions/driving-car/json',
    'https://user:pass@api.heigit.org/openrouteservice/v2/directions/driving-car/json',
    'https://api.heigit.org:8443/openrouteservice/v2/directions/driving-car/json',
    'https://api.heigit.org/openrouteservice/v2/directions/driving-car/json?debug=true',
  ])('rejects non-canonical ORS readiness endpoint %s', (endpoint) => {
    const previousUrl = process.env.ROUTING_API_URL;
    const previousKey = process.env.ROUTING_API_KEY;
    process.env.ROUTING_API_URL = endpoint;
    process.env.ROUTING_API_KEY = 'test-api-key';
    try {
      const { service } = makeService();
      expect(service.getRoutingProviderStatus().configured).toBe(false);
    } finally {
      if (previousUrl === undefined) delete process.env.ROUTING_API_URL;
      else process.env.ROUTING_API_URL = previousUrl;
      if (previousKey === undefined) delete process.env.ROUTING_API_KEY;
      else process.env.ROUTING_API_KEY = previousKey;
    }
  });

  it('blocks activation when a secure routing provider is not configured', async () => {
    const previous = process.env.ROUTING_API_URL;
    delete process.env.ROUTING_API_URL;
    try {
      const { service, repo } = makeService([
        { id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true },
        { id: 'tier-2-plus', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: null, delivery_fee: 0, fee_per_km: 250, is_active: true },
      ]);
      await expect(service.updateZone('zone-1', { isActive: true }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.updateZone).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.ROUTING_API_URL;
      else process.env.ROUTING_API_URL = previous;
    }
  });

  it('requires a valid closed GeoJSON polygon and an audit note before approving coverage', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    await expect(service.updateZoneCoverage({
      zoneId: 'zone-1', status: 'verified', actorId: 'admin-1', actorRole: 'admin', note: 'اعتماد حدود المنطقة',
      geojson: { type: 'Polygon', coordinates: [[[45, 15], [46, 15], [46, 16], [45, 16]]] },
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.updateZoneCoverage).not.toHaveBeenCalled();
  });

  it('rejects self-intersecting delivery coverage polygons', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    await expect(service.updateZoneCoverage({
      zoneId: 'zone-1', status: 'verified', actorId: 'admin-1', actorRole: 'admin', note: 'حدود غير صالحة',
      geojson: { type: 'Polygon', coordinates: [[[45, 15], [46, 16], [45, 16], [46, 15], [45, 15]]] },
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.updateZoneCoverage).not.toHaveBeenCalled();
  });

  it('stores an explicitly approved valid delivery polygon with the administrator identity', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    const geojson = { type: 'Polygon', coordinates: [[[45, 15], [46, 15], [46, 16], [45, 16], [45, 15]]] };
    await expect(service.updateZoneCoverage({
      zoneId: 'zone-1', status: 'verified', actorId: 'admin-1', actorRole: 'admin', note: 'تم التحقق من الحدود', geojson,
    })).resolves.toEqual({ status: 'ok' });
    expect(repo.updateZoneCoverage).toHaveBeenCalledWith(expect.objectContaining({
      zoneId: 'zone-1', status: 'verified', actorId: 'admin-1', geojson,
    }));
  });

  it('rejects a customer location outside the approved zone polygon before routing', async () => {
    const { service, repo } = makeService();
    repo.getZoneCoverage.mockResolvedValue({
      type: 'Polygon', coordinates: [[[45.0, 15.0], [45.1, 15.0], [45.1, 15.1], [45.0, 15.1], [45.0, 15.0]]],
    });
    await expect(service.calculate(context)).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.calculateRouteDistanceKm).not.toHaveBeenCalled();
  });

  it('rejects an unverified legacy zone before requesting a route or charging a fee', async () => {
    const { service, repo } = makeService();
    repo.isZoneVerifiedForDelivery.mockResolvedValue(false);
    await expect(service.calculate(context)).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.calculateRouteDistanceKm).not.toHaveBeenCalled();
    expect(repo.listActiveDistanceTiers).not.toHaveBeenCalled();
  });

  it('does not fall back to straight-line distance when the routing provider is unavailable', async () => {
    const { service, repo } = makeService();
    repo.calculateRouteDistanceKm.mockRejectedValue(new Error('routing unavailable'));
    await expect(service.calculate(context)).rejects.toThrow('routing unavailable');
    expect(repo.listActiveDistanceTiers).not.toHaveBeenCalled();
  });

  it('rejects distances not covered by a configured tier', async () => {
    const { service } = makeService([{
      id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0,
      max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true,
    }]);
    await expect(service.calculate(context)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps an exact upper boundary in the lower approved band', async () => {
    const { service, repo } = makeService([
      { id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true },
      { id: 'tier-4-6', zone_id: 'zone-1', min_distance_km: 4, max_distance_km: 6, delivery_fee: 0, fee_per_km: 250, is_active: true },
    ]);
    repo.calculateRouteDistanceKm.mockResolvedValue(4);
    const result = await service.calculate(context);
    expect(result.deliveryFee).toBe(1000);
    expect(result.distanceTierId).toBe('tier-2-4');
    expect(repo.listActiveDistanceTiers).toHaveBeenCalledWith('zone-1');
  });

  it('moves to the next approved band immediately above an upper boundary', async () => {
    const { service, repo } = makeService([
      { id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true },
      { id: 'tier-4-6', zone_id: 'zone-1', min_distance_km: 4, max_distance_km: 6, delivery_fee: 0, fee_per_km: 250, is_active: true },
    ]);
    repo.calculateRouteDistanceKm.mockResolvedValue(4.01);
    const result = await service.calculate(context);
    expect(result.deliveryFee).toBe(1003);
    expect(result.distanceTierId).toBe('tier-4-6');
  });

  it('selects the next band using exact route distance before rounding the displayed value', async () => {
    const { service, repo } = makeService([
      { id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true },
      { id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true },
    ]);
    repo.calculateRouteDistanceKm.mockResolvedValue(2.001);
    const result = await service.calculate(context);
    expect(result.deliveryFee).toBe(500);
    expect(result.distanceTierId).toBe('tier-2-4');
    expect(result.distanceKm).toBe(2.001);
  });

  it('refuses to approve a coverage polygon linked to an unverified locality', async () => {
    const { service, repo } = makeService(undefined, { ...zone, district_id: 'district-1', is_active: false });
    repo.isZoneGeographyVerified.mockResolvedValue(false);
    await expect(service.updateZoneCoverage({
      zoneId: 'zone-1', status: 'verified', actorId: 'admin-1', actorRole: 'admin',
      note: 'اعتماد حدود المنطقة',
      geojson: { type: 'Polygon', coordinates: [[[45, 15], [46, 15], [46, 16], [45, 16], [45, 15]]] },
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.updateZoneCoverage).not.toHaveBeenCalled();
  });

  it('refuses to configure distance fees for a zone linked to an unverified locality', async () => {
    const { service, repo } = makeService(undefined, { ...zone, district_id: 'district-1' });
    repo.isZoneGeographyVerified.mockResolvedValue(false);
    await expect(service.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 0, maxDistanceKm: 2, feePerKm: 250,
    }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createDistanceTier).not.toHaveBeenCalled();
  });

  it('allows city-level operational zones to configure distance tiers without administrative locality provenance', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    await service.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 0, maxDistanceKm: 2, feePerKm: 250,
    }, 'admin-1', 'admin');
    expect(repo.isZoneGeographyVerified).not.toHaveBeenCalled();
    expect(repo.createDistanceTier).toHaveBeenCalled();
  });

  it('accepts administrator-defined distance bands that differ from the previous presets', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    await service.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 1.25, maxDistanceKm: 3.75, feePerKm: 250,
    }, 'admin-1', 'admin');
    expect(repo.createDistanceTier).toHaveBeenCalledWith({
      zoneId: 'zone-1', minDistanceKm: 1.25, maxDistanceKm: 3.75, feePerKm: 250,
    }, 'admin-1', 'admin');
  });

  it('allows an administrator-defined open-ended distance tier', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    await service.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 17.5, maxDistanceKm: null, feePerKm: 250,
    }, 'admin-1', 'admin');
    expect(repo.createDistanceTier).toHaveBeenCalledWith({
      zoneId: 'zone-1', minDistanceKm: 17.5, maxDistanceKm: null, feePerKm: 250,
    }, 'admin-1', 'admin');
  });

  it('rejects zero-fee tiers and fails closed if a zero-fee tier already exists', async () => {
    const { service, repo } = makeService([
      { id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 0, is_active: true },
    ]);
    await expect(service.calculate(context)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 2, maxDistanceKm: 4, feePerKm: 0,
    }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateDistanceTier('tier-2-4', {
      feePerKm: 0,
    }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createDistanceTier).not.toHaveBeenCalled();
    expect(repo.updateDistanceTier).not.toHaveBeenCalled();
  });

  it('prevents adding distance tiers while their delivery zone is active', async () => {
    const { service, repo } = makeService();
    await expect(service.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 4, maxDistanceKm: null, feePerKm: 250,
    }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createDistanceTier).not.toHaveBeenCalled();
  });

  it('does not reactivate an existing zero-fee tier', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    repo.getDistanceTierById.mockResolvedValue({
      id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2,
      max_distance_km: 4, delivery_fee: 0, fee_per_km: 0, is_active: false,
    });
    await expect(service.updateDistanceTier('tier-2-4', { isActive: true }, 'admin-1', 'admin'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(repo.updateDistanceTier).not.toHaveBeenCalled();
  });

  it('rejects invalid distance ranges before persistence', async () => {
    const { service, repo } = makeService();
    await expect(service.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 4, maxDistanceKm: 4, feePerKm: 250,
    }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateDistanceTier('tier-2-4', {
      minDistanceKm: 5, maxDistanceKm: 4,
    }, 'admin-1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createDistanceTier).not.toHaveBeenCalled();
    expect(repo.updateDistanceTier).not.toHaveBeenCalled();
  });

  it('prevents changing tier boundaries or deactivating a tier while its zone is active', async () => {
    const { service, repo } = makeService();
    await expect(service.updateDistanceTier('tier-2-4', { minDistanceKm: 2.5 }, 'admin-1', 'admin'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.deactivateDistanceTier('tier-2-4', 'admin-1', 'admin'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(repo.updateDistanceTier).not.toHaveBeenCalled();
  });

  it('allows administrators to edit both boundaries while the zone is inactive', async () => {
    const { service, repo } = makeService(undefined, { ...zone, is_active: false });
    await service.updateDistanceTier('tier-2-4', {
      minDistanceKm: 2.5, maxDistanceKm: 5.25,
    }, 'admin-1', 'admin');
    expect(repo.updateDistanceTier).toHaveBeenCalledWith('tier-2-4', {
      minDistanceKm: 2.5, maxDistanceKm: 5.25,
    }, 'admin-1', 'admin');
  });
});
