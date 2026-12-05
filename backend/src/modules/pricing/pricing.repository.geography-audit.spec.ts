import { PricingRepository } from './pricing.repository';

describe('PricingRepository delivery geography and pricing audit boundaries', () => {
  it('allows a city-level operational draft while retaining verified locality checks', async () => {
    const clientQuery = jest.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'zone-1', city_id: 'city-1', district_id: 'district-1', is_active: false }] })
      .mockResolvedValueOnce({ rows: [] });
    const transaction = jest.fn((work: (client: { query: jest.Mock }) => unknown) => work({ query: clientQuery }));
    const repository = new PricingRepository({ transaction } as any);

    await repository.createZone({
      cityId: 'city-1', districtId: 'district-1', nameAr: 'نطاق', nameEn: 'Zone',
    }, 'admin-1', 'admin');

    const [insertSql, insertParams] = clientQuery.mock.calls[0];
    expect(insertSql).toContain('JOIN governorates g ON g.id = c.governorate_id');
    expect(insertSql).not.toContain('c.source_updated_at IS NOT NULL');
    expect(insertSql).not.toContain('g.source_updated_at IS NOT NULL');
    expect(insertSql).toContain('d.city_id = c.id');
    expect(insertSql).toContain("COALESCE(to_jsonb(d)->>'source_status'");
    expect(insertParams).toEqual(['city-1', 'district-1', 'نطاق', 'Zone']);
    const [auditSql, auditParams] = clientQuery.mock.calls[1];
    expect(auditSql).toContain('pricing.delivery_zone.created');
    expect(auditParams.slice(0, 3)).toEqual(['admin-1', 'admin', 'zone-1']);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('requires active city ancestry and a sourced locality only when a locality is attached', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ eligible: true }] });
    const repository = new PricingRepository({ query } as any);
    await expect(repository.isZoneGeographyVerified('zone-1')).resolves.toBe(true);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('JOIN cities c');
    expect(sql).toContain('JOIN governorates g');
    expect(sql).not.toContain('c.source_url');
    expect(sql).not.toContain('g.source_url');
    expect(sql).toContain('d.source_updated_at');
    expect(params).toEqual(['zone-1']);
  });

  it('records a distance-tier creation audit in the same transaction', async () => {
    const row = {
      id: 'tier-1', zone_id: 'zone-1', min_distance_km: 0,
      max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true,
    };
    const clientQuery = jest.fn()
      .mockResolvedValueOnce({ rows: [{ is_active: false }] })
      .mockResolvedValueOnce({ rows: [row] })
      .mockResolvedValueOnce({ rows: [] });
    const transaction = jest.fn((work: (client: { query: jest.Mock }) => unknown) => work({ query: clientQuery }));
    const repository = new PricingRepository({ transaction } as any);

    await expect(repository.createDistanceTier({
      zoneId: 'zone-1', minDistanceKm: 0, maxDistanceKm: 2, feePerKm: 250,
    }, 'admin-1', 'finance')).resolves.toEqual(row);

    expect(clientQuery.mock.calls[0][0]).toContain('FROM delivery_zones WHERE id = $1 FOR UPDATE');
    expect(clientQuery.mock.calls[1][0]).toContain('INSERT INTO delivery_zone_distance_tiers');
    expect(clientQuery.mock.calls[2][0]).toContain('pricing.distance_tier.created');
    expect(clientQuery.mock.calls[2][1]).toEqual(['admin-1', 'finance', 'tier-1', JSON.stringify(row)]);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('records old and new tier snapshots when an administrator edits a band', async () => {
    const before = {
      id: 'tier-1', zone_id: 'zone-1', min_distance_km: 0,
      max_distance_km: 2, delivery_fee: 0, fee_per_km: 250, is_active: true,
    };
    const after = { ...before, fee_per_km: 300 };
    const clientQuery = jest.fn()
      .mockResolvedValueOnce({ rows: [{ zone_id: 'zone-1' }] })
      .mockResolvedValueOnce({ rows: [{ is_active: false }] })
      .mockResolvedValueOnce({ rows: [before] })
      .mockResolvedValueOnce({ rows: [after] })
      .mockResolvedValueOnce({ rows: [] });
    const transaction = jest.fn((work: (client: { query: jest.Mock }) => unknown) => work({ query: clientQuery }));
    const repository = new PricingRepository({ transaction } as any);

    await expect(repository.updateDistanceTier('tier-1', { feePerKm: 300 }, 'admin-1', 'admin'))
      .resolves.toEqual(after);

    expect(clientQuery.mock.calls[0][0]).toContain('SELECT zone_id FROM delivery_zone_distance_tiers');
    expect(clientQuery.mock.calls[1][0]).toContain('FROM delivery_zones WHERE id = $1 FOR UPDATE');
    expect(clientQuery.mock.calls[2][0]).toContain('FROM delivery_zone_distance_tiers WHERE id = $1 FOR UPDATE');
    expect(clientQuery.mock.calls[4][0]).toContain('pricing.distance_tier.updated');
    expect(clientQuery.mock.calls[4][1]).toEqual([
      'admin-1', 'admin', 'tier-1', JSON.stringify(before), JSON.stringify(after),
    ]);
  });
});
