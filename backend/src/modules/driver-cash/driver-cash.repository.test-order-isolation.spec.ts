import { DriverCashRepository } from './driver-cash.repository';

describe('DriverCashRepository test-order isolation', () => {
  it('excludes test-order transactions from driver cash summaries and history', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [{ count: '0' }], rowCount: 1 }) };
    const repo = new DriverCashRepository(db as any);
    await repo.getSummary('driver-1', 'YER');
    await repo.listTransactions('driver-1', { page: 1, limit: 10 });
    expect(String(db.query.mock.calls[0][0])).toContain('o.is_test IS NOT TRUE');
    expect(String(db.query.mock.calls[1][0])).toContain('o.is_test IS NOT TRUE');
    expect(String(db.query.mock.calls[2][0])).toContain('o.is_test IS NOT TRUE');
  });

  it('does not create COD collection or driver earnings for a test order', async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 1 }) };
    const repo = new DriverCashRepository({} as any);
    await repo.recordCashCollection(client as any, {
      driverId: 'driver-1', orderId: 'test-order', amount: 100, currency: 'YER',
    });
    await repo.recordDriverEarning(client as any, {
      driverId: 'driver-1', orderId: 'test-order', amount: 100, currency: 'YER',
    });
    expect(String(client.query.mock.calls[1][0])).toContain('o.is_test IS NOT TRUE');
    expect(String(client.query.mock.calls[3][0])).toContain('o.is_test IS NOT TRUE');
    expect(String(client.query.mock.calls[4][0])).toContain('o.is_test IS NOT TRUE');
  });
});
