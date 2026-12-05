import { DriverRepository } from './driver.repository';
describe('DriverRepository single active task availability', () => {
  it('rejects acceptance when the driver is already busy', async () => {
    const client = { query: jest.fn().mockResolvedValueOnce({ rows: [{ status: 'ready', driver_id: null }] }).mockResolvedValueOnce({ rows: [{ status: 'active', availability: 'busy' }] }) };
    const db = { transaction: jest.fn(async (work: (client: any) => Promise<unknown>) => work(client)) };
    const repository = new DriverRepository(db as any);
    await expect(repository.acceptOrder('order-1', 'driver-1')).resolves.toBeNull();
    expect(client.query).toHaveBeenCalledTimes(2);
    expect(client.query.mock.calls[1][0]).toContain('availability');
    expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE');
  });
  it('rejects an online driver if an active order already exists in the database', async () => {
    const client = { query: jest.fn()
      .mockResolvedValueOnce({ rows: [{ status: 'ready', driver_id: null }] })
      .mockResolvedValueOnce({ rows: [{ status: 'active', availability: 'online', has_active_order: true }] }) };
    const db = { transaction: jest.fn(async (work: (client: any) => Promise<unknown>) => work(client)) };
    const repository = new DriverRepository(db as any);
    await expect(repository.acceptOrder('order-2', 'driver-1')).resolves.toBeNull();
    expect(client.query).toHaveBeenCalledTimes(2);
  });

  it('keeps a driver busy while an order is active, even if the app requests online', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const repository = new DriverRepository(db as any);
    await repository.updateAvailability('driver-1', 'online');
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('CASE');
    expect(sql).toContain("THEN 'busy'");
    expect(sql).toContain("'driverArrivedCustomer'");
    expect(params).toEqual(['online', 'driver-1']);
  });
});


describe('DriverRepository available-order visibility', () => {
  it('does not list new orders for busy drivers or drivers with an active task', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [{ count: '0' }] }) };
    const repository = new DriverRepository(db as any);
    await repository.listAvailableOrdersForDriver('driver-1', { page: 1, limit: 10 } as any);
    const countSql = db.query.mock.calls[0][0];
    expect(countSql).toContain("active_driver.availability = 'online'");
    expect(countSql).toContain('active_order.driver_id = $1');
    expect(countSql).toContain("active_order.status IN ('driverAssigned'");
  });
});
