import { FinanceRepository } from './finance.repository';

describe('FinanceRepository test-order isolation', () => {
  it('does not calculate commissions for explicitly marked test orders', async () => {
    const client = { query: jest.fn().mockResolvedValueOnce({ rows: [], rowCount: 0 }) };
    const repo = new FinanceRepository({} as any);
    const result = await repo.computeCommissionForOrder('test-order', client as any);
    expect(result).toBeNull();
    expect(String(client.query.mock.calls[0][0])).toContain('is_test IS NOT TRUE');
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('excludes test orders from settlement eligibility', async () => {
    const client = { query: jest.fn().mockResolvedValueOnce({ rows: [], rowCount: 0 }) };
    const db = { transaction: jest.fn(async (work: (tx: any) => Promise<any>) => work(client)) };
    const repo = new FinanceRepository(db as any);
    const result = await repo.createSettlement({
      partyType: 'store', partyId: 'store-1',
      periodStart: '2026-11-01', periodEnd: '2026-11-07',
      createdBy: 'admin-1', actorRole: 'admin',
    });
    expect(result).toBeNull();
    expect(String(client.query.mock.calls[0][0])).toContain('o.is_test IS NOT TRUE');
  });

  it('excludes test-order transactions from ledger results and counts', async () => {
    const db = { query: jest.fn().mockResolvedValueOnce({ rows: [{ count: '0' }] }).mockResolvedValueOnce({ rows: [] }) };
    const repo = new FinanceRepository(db as any);
    await repo.listLedger({ page: 1, limit: 10 });
    expect(String(db.query.mock.calls[0][0])).toContain('LEFT JOIN orders o');
    expect(String(db.query.mock.calls[0][0])).toContain('o.is_test IS NOT TRUE');
    expect(String(db.query.mock.calls[1][0])).toContain('o.is_test IS NOT TRUE');
  });
});
