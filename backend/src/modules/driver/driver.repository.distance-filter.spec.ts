import { DriverRepository } from './driver.repository';

describe('DriverRepository manual order distance eligibility', () => {
  it('filters available-order discovery to active online drivers with fresh GPS within 30 km', async () => {
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ count: '0' }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }),
    };
    const repository = new DriverRepository(db as any);

    await repository.listAvailableOrdersForDriver(
      '22222222-2222-4222-8222-222222222222',
      { page: 1, limit: 20 } as any,
    );

    for (const [sql, params] of db.query.mock.calls) {
      expect(sql).toContain("dispatch_driver.status = 'active'");
      expect(sql).toContain("dispatch_driver.availability = 'online'");
      expect(sql).toContain('active_order.driver_id = dispatch_driver.user_id');
      expect(sql).toContain("'driverAssigned'");
      expect(sql).toContain("dispatch_driver.last_location_at >= now() - interval '15 minutes'");
      expect(sql).toContain(') <= 30');
      expect(params[0]).toBe('22222222-2222-4222-8222-222222222222');
    }
  });
});
