import { ServiceUnavailableException } from '@nestjs/common';
import { PricingRepository } from './pricing.repository';

describe('PricingRepository road routing provider', () => {
  const originalUrl = process.env.ROUTING_API_URL;
  const originalKey = process.env.ROUTING_API_KEY;
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env.ROUTING_API_URL = 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/json';
    process.env.ROUTING_API_KEY = 'test-api-key';
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.ROUTING_API_URL;
    else process.env.ROUTING_API_URL = originalUrl;
    if (originalKey === undefined) delete process.env.ROUTING_API_KEY;
    else process.env.ROUTING_API_KEY = originalKey;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  const repository = () => new PricingRepository({} as any);

  it('uses the configured HTTPS route endpoint and returns its road distance', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ routes: [{ summary: { distance: 4250 } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }));
    await expect(repository().calculateRouteDistanceKm(15.4, 45.3, 15.41, 45.31)).resolves.toBe(4.25);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://api.heigit.org/openrouteservice/v2/directions/driving-car/json');
    expect(options).toEqual(expect.objectContaining({
      method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json', authorization: 'test-api-key' },
      body: JSON.stringify({ coordinates: [[45.3, 15.4], [45.31, 15.41]], units: 'm' }),
    }));
  });

  it('fails closed when the routing provider is not configured', async () => {
    delete process.env.ROUTING_API_URL;
    await expect(repository().calculateRouteDistanceKm(15.4, 45.3, 15.41, 45.31))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed when the ORS API key is missing', async () => {
    delete process.env.ROUTING_API_KEY;
    await expect(repository().calculateRouteDistanceKm(15.4, 45.3, 15.41, 45.31))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-ORS endpoints', async () => {
    process.env.ROUTING_API_URL = 'https://routing.example.test/route';
    await expect(repository().calculateRouteDistanceKm(15.4, 45.3, 15.41, 45.31))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([null, ' ', -1, 501, 'not-a-number'])(
    'rejects malformed or out-of-range route distance %s',
    async (distanceKm) => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ routes: [{ summary: { distance: typeof distanceKm === 'number' ? distanceKm * 1000 : distanceKm } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      }));
      await expect(repository().calculateRouteDistanceKm(15.4, 45.3, 15.41, 45.31))
        .rejects.toBeInstanceOf(ServiceUnavailableException);
    },
  );

  it.each([403, 429])('logs only sanitized ORS status for HTTP %s failures', async (status) => {
    const instance = repository();
    const warn = jest.spyOn((instance as any).logger, 'warn').mockImplementation(() => undefined);
    fetchMock.mockResolvedValue(new Response('', { status }));
    await expect(instance.calculateRouteDistanceKm(15.4, 45.3, 15.41, 45.31))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`HTTP ${status}`));
    const logged = String(warn.mock.calls[0][0]);
    expect(logged).not.toContain('test-api-key');
    expect(logged).not.toContain('45.3');
  });

  it('rejects non-success provider responses without a distance fallback', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 503 }));
    await expect(repository().calculateRouteDistanceKm(15.4, 45.3, 15.41, 45.31))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});


describe('PricingRepository updateZoneCoverage SQL parameter typing', () => {
  it('updates coverage and writes an actor-aware audit snapshot in one transaction', async () => {
    const clientQuery = jest.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'zone-1', coverage_status: 'unverified' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'zone-1', coverage_status: 'verified' }] })
      .mockResolvedValueOnce({ rows: [] });
    const transaction = jest.fn((work) => work({ query: clientQuery }));
    const repository = new PricingRepository({ transaction } as any);

    await expect(repository.updateZoneCoverage({
      zoneId: 'zone-1',
      geojson: { type: 'Polygon', coordinates: [] },
      status: 'verified',
      actorId: '00000000-0000-4000-8000-000000000001',
      actorRole: 'admin',
      note: 'Reviewed boundary',
    })).resolves.toBe(true);

    const [updateSql, updateParams] = clientQuery.mock.calls[1];
    expect(updateSql).toContain('coverage_status = $3::text');
    expect(updateSql).toContain("CASE WHEN $3::text = 'verified'");
    expect(updateSql).toContain("CASE WHEN $3::text <> 'verified'");
    expect(updateParams[2]).toBe('verified');
    const [auditSql, auditParams] = clientQuery.mock.calls[2];
    expect(auditSql).toContain('pricing.zone.coverage.updated');
    expect(auditSql).toContain('old_value,new_value');
    expect(auditParams[0]).toBe('00000000-0000-4000-8000-000000000001');
    expect(auditParams[1]).toBe('admin');
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});

describe('PricingRepository zone activation eligibility', () => {
  it('checks verified coverage independently of the current active flag', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ eligible: true }] });
    const repository = new PricingRepository({ query } as any);

    await expect(repository.isZoneVerifiedForDelivery('zone-1')).resolves.toBe(true);

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("coverage_status = 'verified'");
    expect(sql).toContain('coverage_verified_at IS NOT NULL');
    expect(sql).toContain('coverage_verified_by IS NOT NULL');
    expect(sql).not.toContain('z.is_active');
    expect(params).toEqual(['zone-1']);
  });
});


describe('PricingRepository administrator distance-tier listing', () => {
  it('returns active and inactive tiers in deterministic distance order', async () => {
    const rows = [
      { id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: false },
      { id: 'tier-2-4', zone_id: 'zone-1', min_distance_km: 2, max_distance_km: 4, delivery_fee: 0, fee_per_km: 250, is_active: true },
    ];
    const query = jest.fn().mockResolvedValue({ rows });
    const repository = new PricingRepository({ query } as any);
    await expect(repository.listDistanceTiers('zone-1')).resolves.toEqual(rows);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('WHERE zone_id = $1');
    expect(sql).toContain('ORDER BY min_distance_km ASC, created_at ASC');
    expect(sql).not.toContain('is_active = true');
    expect(params).toEqual(['zone-1']);
  });
});

describe('PricingRepository distance-tier activation serialization', () => {
  it('locks the zone and refuses tier creation after activation', async () => {
    const clientQuery = jest.fn().mockResolvedValueOnce({ rows: [{ is_active: true }] });
    const transaction = jest.fn((work) => work({ query: clientQuery }));
    const repository = new PricingRepository({ transaction } as any);

    await expect(repository.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 4, maxDistanceKm: null, feePerKm: 250,
    }, 'admin-1', 'admin')).rejects.toMatchObject({
      code: '23514', constraint: 'delivery_zones_distance_tiers_zone_inactive',
    });
    expect(clientQuery).toHaveBeenCalledTimes(1);
    expect(clientQuery.mock.calls[0][0]).toContain('FOR UPDATE');
  });

  it('locks the zone before refusing boundary changes to an active tier', async () => {
    const clientQuery = jest.fn()
      .mockResolvedValueOnce({ rows: [{ zone_id: 'zone-1' }] })
      .mockResolvedValueOnce({ rows: [{ is_active: true }] });
    const transaction = jest.fn((work) => work({ query: clientQuery }));
    const repository = new PricingRepository({ transaction } as any);

    await expect(repository.updateDistanceTier('tier-2-4', {
      minDistanceKm: 2.5,
    }, 'admin-1', 'admin')).rejects.toMatchObject({
      code: '23514', constraint: 'delivery_zones_active_distance_tier_boundaries',
    });
    expect(clientQuery).toHaveBeenCalledTimes(2);
    expect(clientQuery.mock.calls[1][0]).toContain('FOR UPDATE');
  });

  it('rechecks complete tier coverage under the zone lock before activation', async () => {
    const clientQuery = jest.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'zone-1', is_active: false }] })
      .mockResolvedValueOnce({ rows: [
        { id: 'tier-0-2', zone_id: 'zone-1', min_distance_km: 0, max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true },
        { id: 'tier-3-plus', zone_id: 'zone-1', min_distance_km: 3, max_distance_km: null, delivery_fee: 0, fee_per_km: 250, is_active: true },
      ] });
    const transaction = jest.fn((work) => work({ query: clientQuery }));
    const repository = new PricingRepository({ transaction } as any);

    await expect(repository.updateZone('zone-1', { isActive: true }, 'admin-1', 'admin'))
      .rejects.toMatchObject({ code: '23514', constraint: 'delivery_zones_distance_tiers_complete' });
    expect(clientQuery).toHaveBeenCalledTimes(2);
    expect(clientQuery.mock.calls[0][0]).toContain('FOR UPDATE');
    expect(clientQuery.mock.calls[1][0]).toContain('FOR UPDATE');
  });
});
