import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags, ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUrl, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { AuthUser } from '../../auth/auth.types';
import { GeographyService } from './geography.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator';

class CreateGeographyRecordDto {
  @ApiProperty({ minLength: 2, maxLength: 120 })
  @IsString() @MinLength(2) @MaxLength(120)
  nameAr!: string;

  @ApiProperty({ minLength: 2, maxLength: 120 })
  @IsString() @MinLength(2) @MaxLength(120)
  nameEn!: string;

  @ApiProperty({ pattern: 'lowercase-ascii-slug' })
  @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  slug!: string;

  @ApiProperty({ minLength: 2, maxLength: 160 })
  @IsString() @MinLength(2) @MaxLength(160)
  sourceName!: string;

  @ApiProperty({ format: 'uri', description: 'HTTPS source URL' })
  @IsUrl({ protocols: ['https'], require_protocol: true })
  sourceUrl!: string;

  @ApiProperty({ format: 'date' })
  @IsDateString({ strict: true })
  sourceUpdatedAt!: string;
}


class CreateCityDto extends CreateGeographyRecordDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() governorateId!: string;
  @ApiProperty({ minimum: -90, maximum: 90 }) @IsNumber() @Min(-90) @Max(90) latitude!: number;
  @ApiProperty({ minimum: -180, maximum: 180 }) @IsNumber() @Min(-180) @Max(180) longitude!: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() timezone?: string;
}
class UpdateCityDto extends CreateCityDto {
  @ApiProperty() @IsBoolean() isActive!: boolean;
}
class CreateDeliveryLocalityDto extends CreateGeographyRecordDto {
  @ApiProperty({ enum: ['administrative_district','neighborhood','locality','delivery_zone'] })
  @IsIn(['administrative_district','neighborhood','locality','delivery_zone'])
  localityType!: string;
}
class UpdateDeliveryLocalityDto extends CreateDeliveryLocalityDto {
  @ApiProperty() @IsBoolean() isActive!: boolean;
}
class UpdateAreaDto extends CreateGeographyRecordDto {
  @ApiProperty() @IsBoolean() isActive!: boolean;
}

class UpdateGeographyRecordDto extends CreateGeographyRecordDto {
  @ApiProperty()
  @IsBoolean()
  isActive!: boolean;
}

@ApiTags('geography')
@Controller('geography')
export class GeographyController {
  constructor(private readonly service: GeographyService) {}

  @Get('admin/governorates')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  @ApiOperation({ summary: 'List all administrative governorates for management, including inactive records' })
  listGovernoratesForAdmin() { return this.service.listGovernoratesForAdmin(); }

  @Get('admin/governorates/:id/administrative-districts')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  @ApiOperation({ summary: 'List all administrative districts for management, including inactive records' })
  listAdministrativeDistrictsForAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listAdministrativeDistrictsForAdmin(id);
  }

  @Post('admin/governorates')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  @ApiOperation({ summary: 'Create a sourced administrative governorate and audit the change' })
  createGovernorate(@CurrentUser() user: AuthUser, @Body() dto: CreateGeographyRecordDto) {
    return this.service.createGovernorate(dto, user.id, user.roles[0] ?? null);
  }

  @Patch('admin/governorates/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  @ApiOperation({ summary: 'Update or deactivate a sourced governorate without deleting it' })
  updateGovernorate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateGeographyRecordDto) {
    return this.service.updateGovernorate(id, dto, user.id, user.roles[0] ?? null);
  }

  @Post('admin/governorates/:id/administrative-districts')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  @ApiOperation({ summary: 'Create a sourced administrative district under a verified governorate' })
  createAdministrativeDistrict(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateGeographyRecordDto) {
    return this.service.createAdministrativeDistrict(id, dto, user.id, user.roles[0] ?? null);
  }

  @Patch('admin/administrative-districts/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  @ApiOperation({ summary: 'Update or deactivate an administrative district without deleting it' })
  updateAdministrativeDistrict(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateGeographyRecordDto) {
    return this.service.updateAdministrativeDistrict(id, dto, user.id, user.roles[0] ?? null);
  }

  @Get('governorates')
  @ApiOperation({ summary: 'List active administrative governorates with complete source provenance' })
  listGovernorates() { return this.service.listGovernorates(); }

  @Get('governorates/:id/administrative-districts')
  @ApiOperation({ summary: 'List active, sourced administrative districts in a verified governorate' })
  listAdministrativeDistricts(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listAdministrativeDistricts(id);
  }

  @Get('governorates/:id/cities')
  @ApiOperation({ summary: 'List selectable cities belonging to a verified governorate' })
  listCitiesByGovernorate(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listCitiesByGovernorate(id);
  }

  @Get('admin/cities')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  @ApiOperation({ summary: 'List active cities for authorized operational setup, including legacy unverified records' })
  listCitiesForAdmin() { return this.service.listCitiesForAdminAll(); }

  @Get('admin/cities/:id/delivery-localities')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  listDeliveryLocalitiesForAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listDeliveryLocalitiesForAdmin(id);
  }

  @Post('admin/cities')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  createCity(@CurrentUser() user: AuthUser, @Body() dto: CreateCityDto) {
    return this.service.createCity(dto, user.id, user.roles[0] ?? null);
  }

  @Patch('admin/cities/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  updateCity(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCityDto) {
    return this.service.updateCity(id, dto, user.id, user.roles[0] ?? null);
  }

  @Post('admin/cities/:id/delivery-localities')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  createDeliveryLocality(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateDeliveryLocalityDto) {
    return this.service.createDeliveryLocality(id, dto, user.id, user.roles[0] ?? null);
  }

  @Patch('admin/delivery-localities/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  updateDeliveryLocality(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDeliveryLocalityDto) {
    return this.service.updateDeliveryLocality(id, dto, user.id, user.roles[0] ?? null);
  }

  @Get('admin/delivery-localities/:id/areas')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  listAreasForAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listAreasForAdmin(id);
  }

  @Post('admin/delivery-localities/:id/areas')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  createArea(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateGeographyRecordDto) {
    return this.service.createArea(id, dto, user.id, user.roles[0] ?? null);
  }

  @Patch('admin/areas/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('zones.manage')
  updateArea(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAreaDto) {
    return this.service.updateArea(id, dto, user.id, user.roles[0] ?? null);
  }

  @Get('cities')
  @ApiOperation({ summary: 'List selectable cities linked to an active, sourced governorate' })
  listCities() { return this.service.listCities(); }

  @Get('cities/:id')
  @ApiOperation({ summary: 'Get a selectable city linked to an active, sourced governorate' })
  getCity(@Param('id', ParseUUIDPipe) id: string) { return this.service.getCity(id); }

  @Get('cities/:id/districts')
  @ApiOperation({ summary: 'List verified delivery localities in a selectable city' })
  listDistricts(@Param('id', ParseUUIDPipe) id: string) { return this.service.listDistricts(id); }

  @Get('districts/:id')
  @ApiOperation({ summary: 'Get a verified delivery locality in a selectable city' })
  getDistrict(@Param('id', ParseUUIDPipe) id: string) { return this.service.getDistrict(id); }

  @Get('districts/:id/areas')
  @ApiOperation({ summary: 'List verified areas in a verified delivery locality' })
  listAreas(@Param('id', ParseUUIDPipe) id: string) { return this.service.listAreas(id); }

  @Get('areas/:id')
  @ApiOperation({ summary: 'Get a verified area in a verified delivery locality' })
  getArea(@Param('id', ParseUUIDPipe) id: string) { return this.service.getArea(id); }

  @Get('search')
  @ApiQuery({ name: 'q', required: true })
  @ApiOperation({ summary: 'Search only verified, selectable cities and delivery localities' })
  search(@Query('q') q: string) { return this.service.search(q || ''); }
}
