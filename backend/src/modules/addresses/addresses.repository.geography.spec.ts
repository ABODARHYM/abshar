import { AddressesRepository } from './addresses.repository';

describe('AddressesRepository verified delivery geography', () => {
  it('does not expose an active zone unless its city, governorate and optional locality are sourced', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const repository = new AddressesRepository({ query } as any);

    await expect(repository.findActiveZoneGeography('zone-1')).resolves.toBeNull();

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('JOIN cities c');
    expect(sql).toContain('JOIN governorates g');
    expect(sql).toContain('c.source_updated_at IS NOT NULL');
    expect(sql).toContain('g.source_updated_at IS NOT NULL');
    expect(sql).toContain('d.source_updated_at IS NOT NULL');
    expect(params).toEqual(['zone-1']);
  });

  it('matches an address point only against a verified zone in the requested city', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const repository = new AddressesRepository({ query } as any);

    await expect(repository.findVerifiedZoneForPoint(15.4, 45.3, 'city-1')).resolves.toBeNull();

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('z.city_id = $1::uuid');
    expect(sql).toContain('governorates g');
    expect(sql).toContain('d.source_url');
    expect(sql).not.toContain('z.city_id IS NULL OR');
    expect(params).toEqual(['city-1']);
  });

  it('validates the full address-to-zone ancestry and refuses a missing locality on a locality-scoped zone', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ valid: false }] });
    const repository = new AddressesRepository({ query } as any);

    await expect(repository.validateAddressGeography({
      cityId: 'city-1', districtId: null, areaId: null, zoneId: 'zone-1',
    })).resolves.toBe(false);

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('z.district_id = $2::uuid');
    expect(sql).toContain('ar.source_updated_at IS NOT NULL');
    expect(sql).toContain('g.source_updated_at IS NOT NULL');
    expect(params).toEqual(['city-1', null, null, 'zone-1']);
  });

  it('requires complete ancestry provenance even when an address is saved before zone assignment', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ valid: false }] });
    const repository = new AddressesRepository({ query } as any);

    await expect(repository.validateAddressGeographyWithoutZone({
      cityId: 'city-1', districtId: 'district-1', areaId: 'area-1',
    })).resolves.toBe(false);

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('JOIN governorates g');
    expect(sql).toContain('c.source_name');
    expect(sql).toContain('d.source_name');
    expect(sql).toContain('ar.source_name');
    expect(params).toEqual(['city-1', 'district-1', 'area-1']);
  });
});
