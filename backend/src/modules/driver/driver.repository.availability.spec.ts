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
