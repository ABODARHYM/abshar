import { FinanceRepository } from './finance.repository';

describe('FinanceRepository mixed test-order settlements', () => {
  it('keeps settlements visible and labels those containing test orders', async () => {
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ count: '1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'settlement-1', has_test_orders: true }] })
        .mockResolvedValueOnce({ rows: [{ id: 'settlement-1', has_test_orders: true }] }),
    };
    const repo = new FinanceRepository(db as any);
    const list = await repo.listSettlements({ page: 1, limit: 10 });
    const detail = await repo.findSettlementById('settlement-1');

    expect(list.total).toBe(1);
    expect(list.rows[0].has_test_orders).toBe(true);
    expect(detail.has_test_orders).toBe(true);
    expect(String(db.query.mock.calls[1][0])).toContain('AS has_test_orders');
    expect(String(db.query.mock.calls[1][0])).not.toContain('NOT EXISTS');
    expect(String(db.query.mock.calls[2][0])).toContain('AS has_test_orders');
    expect(String(db.query.mock.calls[2][0])).not.toContain('NOT EXISTS');
  });
});
