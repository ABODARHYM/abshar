import { DriverRepository } from './driver.repository';

describe('DriverRepository.findAvailableOrderForDriver', () => {
  it('limits detail lookup to unassigned available orders not rejected by this driver', async () => {
    const db = {
      query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    };
    const repository = new DriverRepository(db as any);

    await expect(
      repository.findAvailableOrderForDriver(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      ),
    ).resolves.toBeNull();

    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('o.driver_id IS NULL');
    expect(sql).toContain("o.status IN ('preparing', 'ready')");
    expect(sql).toContain("da.status = 'rejected'");
    expect(sql).toContain("dispatch_driver.availability = 'online'");
    expect(sql).toContain('active_order.driver_id = dispatch_driver.user_id');
    expect(sql).toContain("'driverAssigned'");
    expect(sql).toContain("dispatch_driver.last_location_at >= now() - interval '15 minutes'");
    expect(sql).toContain(') <= 30');
    expect(params).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ]);
  });
});
