import { ForbiddenException } from '@nestjs/common';
import { CustomerRoleGuard } from './customer-role.guard';

describe('CustomerRoleGuard', () => {
  const context = (user?: any) => ({
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as any;

  it('allows an authenticated customer role', () => {
    expect(new CustomerRoleGuard().canActivate(context({
      id: 'customer-1', roles: ['customer'], permissions: [],
    }))).toBe(true);
  });

  it('rejects a superAdmin without the customer role', () => {
    expect(() => new CustomerRoleGuard().canActivate(context({
      id: 'admin-1', roles: ['superAdmin'], permissions: [],
    }))).toThrow(ForbiddenException);
  });

  it('rejects other authenticated roles', () => {
    expect(() => new CustomerRoleGuard().canActivate(context({
      id: 'driver-1', roles: ['driver'], permissions: [],
    }))).toThrow(ForbiddenException);
  });

  it('rejects a missing user', () => {
    expect(() => new CustomerRoleGuard().canActivate(context())).toThrow(ForbiddenException);
  });
});
