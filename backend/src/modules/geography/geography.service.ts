import { Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '../../common/error-codes';
import {
  AdminCityRow, AdministrativeDistrictRow, AreaRow, CityRow, DistrictRow, GeographyRepository, GovernorateRow,
} from './geography.repository';
import {
  AdministrativeDistrictResponseDto, AreaResponseDto, CityResponseDto,
  DistrictResponseDto, GovernorateResponseDto,
} from './dto/geography-response.dto';

@Injectable()
export class GeographyService {
  constructor(private readonly repo: GeographyRepository) {}

  async listGovernorates(): Promise<GovernorateResponseDto[]> {
    return (await this.repo.listGovernorates()).map((g) => this.toGovernorate(g));
  }

  async listAdministrativeDistricts(governorateId: string): Promise<AdministrativeDistrictResponseDto[]> {
    const governorates = await this.repo.listGovernorates();
    if (!governorates.some((g) => g.id === governorateId)) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Governorate not found' });
    }
    return (await this.repo.listAdministrativeDistricts(governorateId))
      .map((d) => this.toAdministrativeDistrict(d));
  }

  async listCitiesByGovernorate(governorateId: string): Promise<CityResponseDto[]> {
    const governorates = await this.repo.listGovernorates();
    if (!governorates.some((g) => g.id === governorateId)) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Governorate not found or not verified' });
    }
    return (await this.repo.listCitiesByGovernorate(governorateId)).map((c) => this.toCity(c));
  }

  async listCitiesForAdmin(): Promise<Array<CityResponseDto & {
    governorateId: string | null; geographyStatus: 'verified' | 'legacy_unverified';
  }>> {
    return (await this.repo.listCitiesForAdmin()).map((c: AdminCityRow) => ({
      ...this.toCity(c),
      governorateId: c.governorate_id,
      geographyStatus: c.geography_status,
    }));
  }

  async listCities(): Promise<CityResponseDto[]> {
    return (await this.repo.listCities()).map((c) => this.toCity(c));
  }
  async getCity(id: string): Promise<CityResponseDto> {
    const c = await this.repo.findCity(id);
    if (!c) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'City not found' });
    return this.toCity(c);
  }
  async listDistricts(cityId: string): Promise<DistrictResponseDto[]> {
    if (!(await this.repo.findCity(cityId))) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: 'City not found' });
    }
    return (await this.repo.listDistricts(cityId)).map((d) => this.toDistrict(d));
  }
  async getDistrict(id: string): Promise<DistrictResponseDto> {
    const d = await this.repo.findDistrict(id);
    if (!d) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'District not found' });
    return this.toDistrict(d);
  }
  async listAreas(districtId: string): Promise<AreaResponseDto[]> {
    if (!(await this.repo.findDistrict(districtId))) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: 'District not found' });
    }
    return (await this.repo.listAreas(districtId)).map((a) => this.toArea(a));
  }
  async getArea(id: string): Promise<AreaResponseDto> {
    const a = await this.repo.findArea(id);
    if (!a) throw new NotFoundException({ code: ErrorCode.NotFound, message: 'Area not found' });
    return this.toArea(a);
  }
  async search(query: string): Promise<{
    cities: CityResponseDto[]; districts: DistrictResponseDto[]; areas: AreaResponseDto[];
  }> {
    const r = await this.repo.search(query);
    return {
      cities: r.cities.map((c) => this.toCity(c)),
      districts: r.districts.map((d) => this.toDistrict(d)),
      areas: r.areas.map((a) => this.toArea(a)),
    };
  }

  private toGovernorate(g: GovernorateRow): GovernorateResponseDto {
    return { id: g.id, countryCode: g.country_code, nameAr: g.name_ar, nameEn: g.name_en, slug: g.slug };
  }
  private toAdministrativeDistrict(d: AdministrativeDistrictRow): AdministrativeDistrictResponseDto {
    return { id: d.id, governorateId: d.governorate_id, nameAr: d.name_ar, nameEn: d.name_en, slug: d.slug };
  }
  private toCity(c: CityRow): CityResponseDto {
    return {
      id: c.id, countryCode: c.country_code, nameAr: c.name_ar, nameEn: c.name_en,
      slug: c.slug, latitude: Number(c.latitude), longitude: Number(c.longitude), timezone: c.timezone,
    };
  }
  private toDistrict(d: DistrictRow): DistrictResponseDto {
    return {
      id: d.id, cityId: d.city_id, nameAr: d.name_ar, nameEn: d.name_en, slug: d.slug,
      latitude: d.latitude !== null ? Number(d.latitude) : null,
      longitude: d.longitude !== null ? Number(d.longitude) : null,
    };
  }
  private toArea(a: AreaRow): AreaResponseDto {
    return {
      id: a.id, districtId: a.district_id, nameAr: a.name_ar, nameEn: a.name_en, slug: a.slug,
      latitude: a.latitude !== null ? Number(a.latitude) : null,
      longitude: a.longitude !== null ? Number(a.longitude) : null,
    };
  }

  async createGovernorate(input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string},actorId:string,actorRole:string|null) {
    const row=await this.repo.createGovernorate(input,actorId,actorRole);
    return {id:row.id,countryCode:row.country_code,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,sourceName:row.source_name,sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async updateGovernorate(id:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string;isActive:boolean},actorId:string,actorRole:string|null) {
    const row=await this.repo.updateGovernorate(id,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Governorate not found'});
    return {id:row.id,countryCode:row.country_code,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,sourceName:row.source_name,sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async createAdministrativeDistrict(governorateId:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string},actorId:string,actorRole:string|null) {
    const row=await this.repo.createAdministrativeDistrict(governorateId,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Active sourced governorate not found'});
    return {id:row.id,governorateId:row.governorate_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,sourceName:row.source_name,sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async updateAdministrativeDistrict(id:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string;isActive:boolean},actorId:string,actorRole:string|null) {
    const row=await this.repo.updateAdministrativeDistrict(id,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Administrative district not found'});
    return {id:row.id,governorateId:row.governorate_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,sourceName:row.source_name,sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }


  async listGovernoratesForAdmin() {
    return (await this.repo.listGovernoratesForAdmin()).map((g:any)=>({
      id:g.id,countryCode:g.country_code,nameAr:g.name_ar,nameEn:g.name_en,slug:g.slug,
      sourceName:g.source_name,sourceUrl:g.source_url,sourceUpdatedAt:g.source_updated_at,isActive:g.is_active,
    }));
  }

  async listAdministrativeDistrictsForAdmin(governorateId:string) {
    return (await this.repo.listAdministrativeDistrictsForAdmin(governorateId)).map((d:any)=>({
      id:d.id,governorateId:d.governorate_id,nameAr:d.name_ar,nameEn:d.name_en,slug:d.slug,
      sourceName:d.source_name,sourceUrl:d.source_url,sourceUpdatedAt:d.source_updated_at,isActive:d.is_active,
    }));
  }


  async listCitiesForAdminAll() {
    return (await this.repo.listCitiesForAdminAll()).map((r:any)=>({
      id:r.id,countryCode:r.country_code,governorateId:r.governorate_id,nameAr:r.name_ar,nameEn:r.name_en,
      slug:r.slug,latitude:Number(r.latitude),longitude:Number(r.longitude),timezone:r.timezone,
      sourceName:r.source_name,sourceUrl:r.source_url,sourceUpdatedAt:r.source_updated_at,isActive:r.is_active,
      geographyStatus:r.geography_status,
    }));
  }

  async listDeliveryLocalitiesForAdmin(cityId:string) {
    return (await this.repo.listDeliveryLocalitiesForAdmin(cityId)).map((r:any)=>({
      id:r.id,cityId:r.city_id,nameAr:r.name_ar,nameEn:r.name_en,slug:r.slug,localityType:r.locality_type,
      latitude:r.latitude===null?null:Number(r.latitude),longitude:r.longitude===null?null:Number(r.longitude),
      sourceName:r.source_name,sourceUrl:r.source_url,sourceUpdatedAt:r.source_updated_at,isActive:r.is_active,
      sourceStatus:r.source_status,
    }));
  }

  async listAreasForAdmin(districtId:string) {
    return (await this.repo.listAreasForAdmin(districtId)).map((r:any)=>({
      id:r.id,districtId:r.district_id,nameAr:r.name_ar,nameEn:r.name_en,slug:r.slug,localityType:r.locality_type,
      latitude:r.latitude===null?null:Number(r.latitude),longitude:r.longitude===null?null:Number(r.longitude),
      sourceName:r.source_name,sourceUrl:r.source_url,sourceUpdatedAt:r.source_updated_at,isActive:r.is_active,
      sourceStatus:r.source_status,
    }));
  }

  async createCity(input:any,actorId:string,actorRole:string|null) {
    const row=await this.repo.createCity(input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Active sourced governorate not found'});
    return {id:row.id,governorateId:row.governorate_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,
      latitude:Number(row.latitude),longitude:Number(row.longitude),timezone:row.timezone,sourceName:row.source_name,
      sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async updateCity(id:string,input:any,actorId:string,actorRole:string|null) {
    const row=await this.repo.updateCity(id,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'City or active sourced governorate not found'});
    return {id:row.id,governorateId:row.governorate_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,
      latitude:Number(row.latitude),longitude:Number(row.longitude),timezone:row.timezone,sourceName:row.source_name,
      sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async createDeliveryLocality(cityId:string,input:any,actorId:string,actorRole:string|null) {
    const row=await this.repo.createDeliveryLocality(cityId,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Active sourced city not found'});
    return {id:row.id,cityId:row.city_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,
      localityType:row.locality_type,sourceName:row.source_name,sourceUrl:row.source_url,
      sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async updateDeliveryLocality(id:string,input:any,actorId:string,actorRole:string|null) {
    const row=await this.repo.updateDeliveryLocality(id,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Delivery locality not found'});
    return {id:row.id,cityId:row.city_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,
      localityType:row.locality_type,sourceName:row.source_name,sourceUrl:row.source_url,
      sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async createArea(districtId:string,input:any,actorId:string,actorRole:string|null) {
    const row=await this.repo.createArea(districtId,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Active sourced delivery locality not found'});
    return {id:row.id,districtId:row.district_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,
      sourceName:row.source_name,sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

  async updateArea(id:string,input:any,actorId:string,actorRole:string|null) {
    const row=await this.repo.updateArea(id,input,actorId,actorRole);
    if(!row) throw new NotFoundException({code:ErrorCode.NotFound,message:'Area not found'});
    return {id:row.id,districtId:row.district_id,nameAr:row.name_ar,nameEn:row.name_en,slug:row.slug,
      sourceName:row.source_name,sourceUrl:row.source_url,sourceUpdatedAt:row.source_updated_at,isActive:row.is_active};
  }

}
