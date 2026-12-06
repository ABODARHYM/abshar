import { AdminRepository } from './admin.repository';

describe('AdminRepository active superAdmin protection', () => {
  function makeRepo(results: Array<{ rows?: any[]; rowCount?: number }>) {
    const client = {
      query: jest.fn().mockImplementation(async () => results.shift() ?? { rows: [], rowCount: 0 }),
    };
    const db = {
      transaction: jest.fn(async (work: (tx: typeof client) => Promise<any>) =>
        work(client),
      ),
    };
    return { repo: new AdminRepository(db as any), client, db };
  }

  it('prevents suspending the last active superAdmin', async () => {
    const { repo, client } = makeRepo([
      { rows: [], rowCount: 1 }, // advisory transaction lock
      { rows: [{ status: 'active', is_super_admin: true }], rowCount: 1 },
      { rows: [{ count: '1' }], rowCount: 1 },
    ]);

    await expect(repo.updateUserStatus('user-1', 'suspended')).resolves.toBe('last_super_admin');
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(String(client.query.mock.calls[0][0])).toContain('pg_advisory_xact_lock');
    expect(String(client.query.mock.calls[2][0])).toContain("r.code = 'superAdmin'");
  });

  it('allows suspending one superAdmin when another active superAdmin remains', async () => {
    const { repo, client } = makeRepo([
      { rows: [], rowCount: 1 },
      { rows: [{ status: 'active', is_super_admin: true }], rowCount: 1 },
      { rows: [{ count: '2' }], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);

    await expect(repo.updateUserStatus('user-1', 'suspended')).resolves.toBe('updated');
    expect(client.query).toHaveBeenCalledTimes(4);
    expect(String(client.query.mock.calls[3][0])).toContain('UPDATE users');
  });

  it('prevents removing the superAdmin role from the last active superAdmin', async () => {
    const { repo, client } = makeRepo([
      { rows: [], rowCount: 1 },
      { rows: [{ status: 'active', has_role: true }], rowCount: 1 },
      { rows: [{ count: '1' }], rowCount: 1 },
    ]);

    await expect(repo.removeRole('user-1', 'superAdmin')).resolves.toBe('last_super_admin');
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(String(client.query.mock.calls[0][0])).toContain('pg_advisory_xact_lock');
  });

  it('allows removing a superAdmin role when another active superAdmin remains', async () => {
    const { repo, client } = makeRepo([
      { rows: [], rowCount: 1 },
      { rows: [{ status: 'active', has_role: true }], rowCount: 1 },
      { rows: [{ count: '2' }], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);

    await expect(repo.removeRole('user-1', 'superAdmin')).resolves.toBe('removed');
    expect(client.query).toHaveBeenCalledTimes(4);
    expect(String(client.query.mock.calls[3][0])).toContain('DELETE FROM user_roles');
  });


  it('prevents suspending the last active superAdmin through driver management', async () => {
    const { repo, client } = makeRepo([
      { rows: [], rowCount: 1 }, // shared advisory transaction lock
      { rows: [{ status: 'active', is_super_admin: true }], rowCount: 1 },
      { rows: [{ count: '1' }], rowCount: 1 },
    ]);

    await expect(
      repo.updateDriverStatus('driver-admin-1', 'suspended', 'actor-1', 'superAdmin'),
    ).resolves.toBe('last_super_admin');
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(String(client.query.mock.calls[0][0])).toContain('pg_advisory_xact_lock');
    expect(String(client.query.mock.calls[1][0])).toContain("r.code = 'superAdmin'");
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('UPDATE drivers'))).toBe(false);
  });

  it('allows changing a superAdmin driver status when another active superAdmin remains', async () => {
    const { repo, client } = makeRepo([
      { rows: [], rowCount: 1 },
      { rows: [{ status: 'active', is_super_admin: true }], rowCount: 1 },
      { rows: [{ count: '2' }], rowCount: 1 },
      { rows: [{ status: 'active' }], rowCount: 1 },
      { rows: [], rowCount: 1 },
      { rows: [{ id: 'driver-admin-1' }], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);

    await expect(
      repo.updateDriverStatus('driver-admin-1', 'suspended', 'actor-1', 'superAdmin'),
    ).resolves.toBe(true);
    expect(client.query).toHaveBeenCalledTimes(7);
    expect(String(client.query.mock.calls[0][0])).toContain('pg_advisory_xact_lock');
    expect(String(client.query.mock.calls[5][0])).toContain('UPDATE users');
  });
});
