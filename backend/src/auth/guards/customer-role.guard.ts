import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ErrorCode } from '../../common/error-codes';
import { AuthUser } from '../auth.types';

/**
 * Restricts customer self-service endpoints to accounts carrying the customer role.
 * Unlike PermissionsGuard, this guard intentionally does not grant superAdmin bypass.
 */
@Injectable()
export class CustomerRoleGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = request.user;

    if (!user || !user.roles?.includes('customer')) {
      throw new ForbiddenException({
        code: ErrorCode.Forbidden,
        message: 'هذه الخدمة مخصصة لحسابات العملاء فقط',
      });
    }

    return true;
  }
}
