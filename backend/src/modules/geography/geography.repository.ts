import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

export interface GovernorateRow {
  id: string; country_code: string; name_ar: string; name_en: string; slug: string;
}
export interface AdministrativeDistrictRow {
  id: string; governorate_id: string; name_ar: string; name_en: string; slug: string;
}
export interface CityRow {
  id: string; country_code: string; name_ar: string; name_en: string; slug: string;
  latitude: string | number; longitude: string | number; timezone: string;
  is_active: boolean; sort_order: number;
}
export interface DistrictRow {
  id: string; city_id: string; name_ar: string; name_en: string; slug: string;
  latitude: string | number | null; longitude: string | number | null;
  is_active: boolean; sort_order: number;
}
export interface AreaRow {
  id: string; district_id: string; name_ar: string; name_en: string; slug: string;
  latitude: string | number | null; longitude: string | number | null;
  is_active: boolean; sort_order: number;
}
export interface AdminCityRow extends CityRow {
  governorate_id: string | null;
  geography_status: 'verified' | 'legacy_unverified';
  source_name: string | null; source_url: string | null; source_updated_at: string | null;
}

@Injectable()
export class GeographyRepository {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Public administrative geography is exposed only when an active record has
   * complete source provenance. Empty/unverified staging tables stay empty;
   * no names are inferred or seeded by the API.
   */
  async listGovernorates(): Promise<GovernorateRow[]> {
    const r = await this.db.query<GovernorateRow>(
      `SELECT id, country_code, name_ar, name_en, slug
       FROM governorates
       WHERE is_active = true
         AND NULLIF(BTRIM(source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(source_url), '') IS NOT NULL
         AND source_updated_at IS NOT NULL
       ORDER BY sort_order ASC, name_ar ASC`,
    );
    return r.rows;
  }

  async listAdministrativeDistricts(governorateId: string): Promise<AdministrativeDistrictRow[]> {
    const r = await this.db.query<AdministrativeDistrictRow>(
      `SELECT ad.id, ad.governorate_id, ad.name_ar, ad.name_en, ad.slug
       FROM administrative_districts ad
       JOIN governorates g ON g.id = ad.governorate_id
       WHERE ad.governorate_id = $1 AND ad.is_active = true
         AND NULLIF(BTRIM(ad.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(ad.source_url), '') IS NOT NULL
         AND ad.source_updated_at IS NOT NULL
         AND g.is_active = true
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       ORDER BY ad.sort_order ASC, ad.name_ar ASC`,
      [governorateId],
    );
    return r.rows;
  }

  /**
   * Admin-only list for operational setup. Active legacy cities remain selectable
   * by authorized operators without becoming visible in public geography APIs.
   */
  async listCitiesForAdmin(): Promise<AdminCityRow[]> {
    const r = await this.db.query<AdminCityRow>(
      `SELECT c.id, c.country_code, c.name_ar, c.name_en, c.slug,
              c.latitude, c.longitude, c.timezone, c.is_active, c.sort_order,
              c.governorate_id,
              CASE WHEN g.id IS NOT NULL AND g.is_active = true
                AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
                AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
                AND g.source_updated_at IS NOT NULL
                THEN 'verified' ELSE 'legacy_unverified' END AS geography_status
       FROM cities c
       LEFT JOIN governorates g ON g.id = c.governorate_id
       WHERE c.is_active = true
       ORDER BY c.sort_order ASC, c.name_ar ASC`,
    );
    return r.rows;
  }

  /**
   * A selectable city must be explicitly attached to an active, sourced
   * governorate. Legacy operational cities without that link remain in the
   * database for historical/address and delivery-zone references.
   */
  async listCities(): Promise<CityRow[]> {
    const r = await this.db.query<CityRow>(
      `SELECT c.id, c.country_code, c.name_ar, c.name_en, c.slug,
              c.latitude, c.longitude, c.timezone, c.is_active, c.sort_order
       FROM cities c
       JOIN governorates g ON g.id = c.governorate_id
       WHERE c.is_active = true AND g.is_active = true
         AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
         AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       ORDER BY c.sort_order ASC, c.name_ar ASC`,
    );
    return r.rows;
  }

  async listCitiesByGovernorate(governorateId: string): Promise<CityRow[]> {
    const r = await this.db.query<CityRow>(
      `SELECT c.id, c.country_code, c.name_ar, c.name_en, c.slug,
              c.latitude, c.longitude, c.timezone, c.is_active, c.sort_order
       FROM cities c
       JOIN governorates g ON g.id = c.governorate_id
       WHERE c.governorate_id = $1 AND c.is_active = true AND g.is_active = true
         AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
         AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       ORDER BY c.sort_order ASC, c.name_ar ASC`,
      [governorateId],
    );
    return r.rows;
  }

  async findCity(id: string): Promise<CityRow | null> {
    const r = await this.db.query<CityRow>(
      `SELECT c.id, c.country_code, c.name_ar, c.name_en, c.slug,
              c.latitude, c.longitude, c.timezone, c.is_active, c.sort_order
       FROM cities c
       JOIN governorates g ON g.id = c.governorate_id
       WHERE c.id = $1 AND c.is_active = true AND g.is_active = true
         AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
         AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       LIMIT 1`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async listDistricts(cityId: string): Promise<DistrictRow[]> {
    const r = await this.db.query<DistrictRow>(
      `SELECT d.id, d.city_id, d.name_ar, d.name_en, d.slug, d.latitude, d.longitude, d.is_active, d.sort_order
       FROM districts d
       JOIN cities c ON c.id = d.city_id AND c.is_active = true
       JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
       WHERE d.city_id = $1 AND d.is_active = true
         AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
         AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL
         AND d.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
         AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       ORDER BY d.sort_order ASC, d.name_ar ASC`,
      [cityId],
    );
    return r.rows;
  }

  async findDistrict(id: string): Promise<DistrictRow | null> {
    const r = await this.db.query<DistrictRow>(
      `SELECT d.id, d.city_id, d.name_ar, d.name_en, d.slug, d.latitude, d.longitude, d.is_active, d.sort_order
       FROM districts d
       JOIN cities c ON c.id = d.city_id AND c.is_active = true
       JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
       WHERE d.id = $1 AND d.is_active = true
         AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
         AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL
         AND d.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
         AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       LIMIT 1`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async listAreas(districtId: string): Promise<AreaRow[]> {
    const r = await this.db.query<AreaRow>(
      `SELECT ar.id, ar.district_id, ar.name_ar, ar.name_en, ar.slug, ar.latitude, ar.longitude, ar.is_active, ar.sort_order
       FROM areas ar
       JOIN districts d ON d.id = ar.district_id AND d.is_active = true
       JOIN cities c ON c.id = d.city_id AND c.is_active = true
       JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
       WHERE ar.district_id = $1 AND ar.is_active = true
         AND COALESCE(to_jsonb(ar)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
         AND NULLIF(BTRIM(ar.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(ar.source_url), '') IS NOT NULL
         AND ar.source_updated_at IS NOT NULL
         AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
         AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL
         AND d.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
         AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       ORDER BY ar.sort_order ASC, ar.name_ar ASC`,
      [districtId],
    );
    return r.rows;
  }

  async findArea(id: string): Promise<AreaRow | null> {
    const r = await this.db.query<AreaRow>(
      `SELECT ar.id, ar.district_id, ar.name_ar, ar.name_en, ar.slug, ar.latitude, ar.longitude, ar.is_active, ar.sort_order
       FROM areas ar
       JOIN districts d ON d.id = ar.district_id AND d.is_active = true
       JOIN cities c ON c.id = d.city_id AND c.is_active = true
       JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
       WHERE ar.id = $1 AND ar.is_active = true
         AND COALESCE(to_jsonb(ar)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
         AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
         AND NULLIF(BTRIM(ar.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(ar.source_url), '') IS NOT NULL
         AND ar.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL
         AND d.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
         AND c.source_updated_at IS NOT NULL
         AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
         AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
         AND g.source_updated_at IS NOT NULL
       LIMIT 1`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async search(query: string, limit = 20): Promise<{
    cities: CityRow[]; districts: DistrictRow[]; areas: AreaRow[];
  }> {
    const q = `%${query}%`;
    const [cities, districts, areas] = await Promise.all([
      this.db.query<CityRow>(
        `SELECT c.id, c.country_code, c.name_ar, c.name_en, c.slug,
                c.latitude, c.longitude, c.timezone, c.is_active, c.sort_order
         FROM cities c
         JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
         WHERE c.is_active = true
           AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
           AND c.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
           AND g.source_updated_at IS NOT NULL
           AND (c.name_ar ILIKE $1 OR c.name_en ILIKE $1)
         ORDER BY c.sort_order ASC, c.name_ar ASC LIMIT $2`,
        [q, limit],
      ),
      this.db.query<DistrictRow>(
        `SELECT d.id, d.city_id, d.name_ar, d.name_en, d.slug, d.latitude, d.longitude, d.is_active, d.sort_order
         FROM districts d
         JOIN cities c ON c.id = d.city_id AND c.is_active = true
         JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
         WHERE d.is_active = true
           AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
           AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL
           AND d.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
           AND c.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
           AND g.source_updated_at IS NOT NULL
           AND (d.name_ar ILIKE $1 OR d.name_en ILIKE $1)
         ORDER BY d.sort_order ASC, d.name_ar ASC LIMIT $2`,
        [q, limit],
      ),
      this.db.query<AreaRow>(
        `SELECT ar.id, ar.district_id, ar.name_ar, ar.name_en, ar.slug, ar.latitude, ar.longitude, ar.is_active, ar.sort_order
         FROM areas ar
         JOIN districts d ON d.id = ar.district_id AND d.is_active = true
         JOIN cities c ON c.id = d.city_id AND c.is_active = true
         JOIN governorates g ON g.id = c.governorate_id AND g.is_active = true
         WHERE ar.is_active = true
           AND COALESCE(to_jsonb(ar)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
           AND NULLIF(BTRIM(ar.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(ar.source_url), '') IS NOT NULL
           AND ar.source_updated_at IS NOT NULL
           AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
           AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL
           AND d.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
           AND c.source_updated_at IS NOT NULL
           AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
           AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
           AND g.source_updated_at IS NOT NULL
           AND (ar.name_ar ILIKE $1 OR ar.name_en ILIKE $1)
         ORDER BY ar.sort_order ASC, ar.name_ar ASC LIMIT $2`,
        [q, limit],
      ),
    ]);
    return { cities: cities.rows, districts: districts.rows, areas: areas.rows };
  }

  async createGovernorate(input: { nameAr:string; nameEn:string; slug:string; sourceName:string; sourceUrl:string; sourceUpdatedAt:string }, actorId:string, actorRole:string|null) {
    return this.db.transaction(async client => {
      const inserted = await client.query(
        `INSERT INTO governorates(name_ar,name_en,slug,source_name,source_url,source_updated_at)
         VALUES($1,$2,$3,$4,$5,$6::date) RETURNING *`,
        [input.nameAr,input.nameEn,input.slug,input.sourceName,input.sourceUrl,input.sourceUpdatedAt],
      );
      const row=inserted.rows[0];
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'geography.governorate.created','governorate',$3,NULL,$4::jsonb)`,
        [actorId,actorRole,row.id,JSON.stringify(row)],
      );
      return row;
    });
  }

  async updateGovernorate(id:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string;isActive:boolean},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client => {
      const before=await client.query('SELECT * FROM governorates WHERE id=$1 FOR UPDATE',[id]);
      if(!before.rows[0]) return null;
      const updated=await client.query(
        `UPDATE governorates SET name_ar=$2,name_en=$3,slug=$4,source_name=$5,source_url=$6,
          source_updated_at=$7::date,is_active=$8,updated_at=now() WHERE id=$1 RETURNING *`,
        [id,input.nameAr,input.nameEn,input.slug,input.sourceName,input.sourceUrl,input.sourceUpdatedAt,input.isActive],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'geography.governorate.updated','governorate',$3,$4::jsonb,$5::jsonb)`,
        [actorId,actorRole,id,JSON.stringify(before.rows[0]),JSON.stringify(updated.rows[0])],
      );
      return updated.rows[0];
    });
  }

  async createAdministrativeDistrict(governorateId:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client => {
      const parent=await client.query(
        `SELECT id FROM governorates WHERE id=$1 AND is_active=true
         AND NULLIF(BTRIM(source_name),'') IS NOT NULL AND NULLIF(BTRIM(source_url),'') IS NOT NULL
         AND source_updated_at IS NOT NULL FOR UPDATE`,[governorateId]);
      if(!parent.rows[0]) return null;
      const inserted=await client.query(
        `INSERT INTO administrative_districts(governorate_id,name_ar,name_en,slug,source_name,source_url,source_updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7::date) RETURNING *`,
        [governorateId,input.nameAr,input.nameEn,input.slug,input.sourceName,input.sourceUrl,input.sourceUpdatedAt]);
      const row=inserted.rows[0];
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'geography.administrative_district.created','administrative_district',$3,NULL,$4::jsonb)`,
        [actorId,actorRole,row.id,JSON.stringify(row)]);
      return row;
    });
  }

  async updateAdministrativeDistrict(id:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string;isActive:boolean},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client => {
      const before=await client.query('SELECT * FROM administrative_districts WHERE id=$1 FOR UPDATE',[id]);
      if(!before.rows[0]) return null;
      const updated=await client.query(
        `UPDATE administrative_districts SET name_ar=$2,name_en=$3,slug=$4,source_name=$5,source_url=$6,
         source_updated_at=$7::date,is_active=$8,updated_at=now() WHERE id=$1 RETURNING *`,
        [id,input.nameAr,input.nameEn,input.slug,input.sourceName,input.sourceUrl,input.sourceUpdatedAt,input.isActive]);
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
         VALUES($1,$2,'geography.administrative_district.updated','administrative_district',$3,$4::jsonb,$5::jsonb)`,
        [actorId,actorRole,id,JSON.stringify(before.rows[0]),JSON.stringify(updated.rows[0])]);
      return updated.rows[0];
    });
  }


  async listGovernoratesForAdmin() {
    const r=await this.db.query(
      `SELECT * FROM governorates ORDER BY sort_order ASC,name_ar ASC`,
    );
    return r.rows;
  }

  async listAdministrativeDistrictsForAdmin(governorateId:string) {
    const r=await this.db.query(
      `SELECT * FROM administrative_districts WHERE governorate_id=$1 ORDER BY sort_order ASC,name_ar ASC`,
      [governorateId],
    );
    return r.rows;
  }


  async listCitiesForAdminAll() {
    const r = await this.db.query(
      `SELECT c.*, CASE WHEN g.id IS NOT NULL AND g.is_active = true
        AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
        AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL AND g.source_updated_at IS NOT NULL
        AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
        AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL AND c.source_updated_at IS NOT NULL
        THEN 'verified' ELSE 'legacy_unverified' END AS geography_status
       FROM cities c LEFT JOIN governorates g ON g.id=c.governorate_id
       ORDER BY c.sort_order,c.name_ar`,
    );
    return r.rows;
  }

  async listDeliveryLocalitiesForAdmin(cityId:string) {
    const r=await this.db.query(
      `SELECT * FROM districts WHERE city_id=$1 ORDER BY sort_order,name_ar`,[cityId]);
    return r.rows;
  }

  async listAreasForAdmin(districtId:string) {
    const r=await this.db.query(
      `SELECT * FROM areas WHERE district_id=$1 ORDER BY sort_order,name_ar`,[districtId]);
    return r.rows;
  }

  async createCity(input:{governorateId:string;nameAr:string;nameEn:string;slug:string;latitude:number;longitude:number;timezone:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client=>{
      const parent=await client.query(`SELECT id FROM governorates WHERE id=$1 AND is_active=true
        AND NULLIF(BTRIM(source_name),'') IS NOT NULL AND NULLIF(BTRIM(source_url),'') IS NOT NULL
        AND source_updated_at IS NOT NULL FOR UPDATE`,[input.governorateId]);
      if(!parent.rows[0]) return null;
      const inserted=await client.query(`INSERT INTO cities(country_code,governorate_id,name_ar,name_en,slug,latitude,longitude,timezone,source_name,source_url,source_updated_at)
        VALUES('YE',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date) RETURNING *`,
        [input.governorateId,input.nameAr,input.nameEn,input.slug,input.latitude,input.longitude,input.timezone||'Asia/Aden',input.sourceName,input.sourceUrl,input.sourceUpdatedAt]);
      const row=inserted.rows[0];
      await client.query(`INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
        VALUES($1,$2,'geography.city.created','city',$3,NULL,$4::jsonb)`,
        [actorId,actorRole,row.id,JSON.stringify(row)]);
      return row;
    });
  }

  async updateCity(id:string,input:{governorateId:string;nameAr:string;nameEn:string;slug:string;latitude:number;longitude:number;timezone:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string;isActive:boolean},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client=>{
      const before=await client.query('SELECT * FROM cities WHERE id=$1 FOR UPDATE',[id]);
      if(!before.rows[0]) return null;
      const parent=await client.query(`SELECT id FROM governorates WHERE id=$1 AND is_active=true
        AND NULLIF(BTRIM(source_name),'') IS NOT NULL AND NULLIF(BTRIM(source_url),'') IS NOT NULL
        AND source_updated_at IS NOT NULL FOR UPDATE`,[input.governorateId]);
      if(!parent.rows[0]) return null;
      if(before.rows[0].name_ar !== input.nameAr) {
        await client.query(`INSERT INTO geography_name_aliases(entity_type,entity_id,old_name_ar,normalized_name)
          VALUES('city',$1,$2,LOWER(BTRIM($2))) ON CONFLICT DO NOTHING`,[id,before.rows[0].name_ar]);
      }
      const updated=await client.query(`UPDATE cities SET governorate_id=$2,name_ar=$3,name_en=$4,slug=$5,
        latitude=$6,longitude=$7,timezone=$8,source_name=$9,source_url=$10,source_updated_at=$11::date,
        is_active=$12,updated_at=now() WHERE id=$1 RETURNING *`,
        [id,input.governorateId,input.nameAr,input.nameEn,input.slug,input.latitude,input.longitude,input.timezone||'Asia/Aden',input.sourceName,input.sourceUrl,input.sourceUpdatedAt,input.isActive]);
      await client.query(`INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
        VALUES($1,$2,'geography.city.updated','city',$3,$4::jsonb,$5::jsonb)`,
        [actorId,actorRole,id,JSON.stringify(before.rows[0]),JSON.stringify(updated.rows[0])]);
      return updated.rows[0];
    });
  }

  async createDeliveryLocality(cityId:string,input:{nameAr:string;nameEn:string;slug:string;localityType:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client=>{
      const parent=await client.query(`SELECT c.id FROM cities c JOIN governorates g ON g.id=c.governorate_id
        WHERE c.id=$1 AND c.is_active=true AND g.is_active=true
        AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
        AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
        FOR UPDATE OF c`,[cityId]);
      if(!parent.rows[0]) return null;
      const inserted=await client.query(`INSERT INTO districts(city_id,name_ar,name_en,slug,locality_type,source_status,source_name,source_url,source_updated_at)
        VALUES($1,$2,$3,$4,$5,'verified',$6,$7,$8::date) RETURNING *`,
        [cityId,input.nameAr,input.nameEn,input.slug,input.localityType,input.sourceName,input.sourceUrl,input.sourceUpdatedAt]);
      const row=inserted.rows[0];
      await client.query(`INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
        VALUES($1,$2,'geography.delivery_locality.created','district',$3,NULL,$4::jsonb)`,
        [actorId,actorRole,row.id,JSON.stringify(row)]);
      return row;
    });
  }

  async updateDeliveryLocality(id:string,input:{nameAr:string;nameEn:string;slug:string;localityType:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string;isActive:boolean},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client=>{
      const before=await client.query('SELECT * FROM districts WHERE id=$1 FOR UPDATE',[id]);
      if(!before.rows[0]) return null;
      if(input.isActive) {
        const parent=await client.query(`SELECT c.id FROM cities c JOIN governorates g ON g.id=c.governorate_id
          WHERE c.id=$1 AND c.is_active=true AND g.is_active=true
          AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
          AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL`,
          [before.rows[0].city_id]);
        if(!parent.rows[0]) return null;
      }
      if(before.rows[0].name_ar !== input.nameAr) {
        await client.query(`INSERT INTO geography_name_aliases(entity_type,entity_id,old_name_ar,normalized_name)
          VALUES('district',$1,$2,LOWER(BTRIM($2))) ON CONFLICT DO NOTHING`,[id,before.rows[0].name_ar]);
      }
      const updated=await client.query(`UPDATE districts SET name_ar=$2,name_en=$3,slug=$4,locality_type=$5,
        source_status='verified',source_name=$6,source_url=$7,source_updated_at=$8::date,is_active=$9,updated_at=now()
        WHERE id=$1 RETURNING *`,
        [id,input.nameAr,input.nameEn,input.slug,input.localityType,input.sourceName,input.sourceUrl,input.sourceUpdatedAt,input.isActive]);
      await client.query(`INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
        VALUES($1,$2,'geography.delivery_locality.updated','district',$3,$4::jsonb,$5::jsonb)`,
        [actorId,actorRole,id,JSON.stringify(before.rows[0]),JSON.stringify(updated.rows[0])]);
      return updated.rows[0];
    });
  }

  async createArea(districtId:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client=>{
      const parent=await client.query(`SELECT d.id FROM districts d JOIN cities c ON c.id=d.city_id JOIN governorates g ON g.id=c.governorate_id
        WHERE d.id=$1 AND d.is_active=true AND c.is_active=true AND g.is_active=true
        AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
        AND NULLIF(BTRIM(d.source_name),'') IS NOT NULL AND NULLIF(BTRIM(d.source_url),'') IS NOT NULL AND d.source_updated_at IS NOT NULL
        AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL
        FOR UPDATE OF d`,[districtId]);
      if(!parent.rows[0]) return null;
      const inserted=await client.query(`INSERT INTO areas(district_id,name_ar,name_en,slug,locality_type,source_status,source_name,source_url,source_updated_at)
        VALUES($1,$2,$3,$4,'locality','verified',$5,$6,$7::date) RETURNING *`,
        [districtId,input.nameAr,input.nameEn,input.slug,input.sourceName,input.sourceUrl,input.sourceUpdatedAt]);
      const row=inserted.rows[0];
      await client.query(`INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
        VALUES($1,$2,'geography.area.created','area',$3,NULL,$4::jsonb)`,
        [actorId,actorRole,row.id,JSON.stringify(row)]);
      return row;
    });
  }

  async updateArea(id:string,input:{nameAr:string;nameEn:string;slug:string;sourceName:string;sourceUrl:string;sourceUpdatedAt:string;isActive:boolean},actorId:string,actorRole:string|null) {
    return this.db.transaction(async client=>{
      const before=await client.query('SELECT * FROM areas WHERE id=$1 FOR UPDATE',[id]);
      if(!before.rows[0]) return null;
      if(input.isActive) {
        const parent=await client.query(`SELECT d.id FROM districts d JOIN cities c ON c.id=d.city_id
          JOIN governorates g ON g.id=c.governorate_id
          WHERE d.id=$1 AND d.is_active=true AND c.is_active=true AND g.is_active=true
          AND NULLIF(BTRIM(d.source_name),'') IS NOT NULL AND NULLIF(BTRIM(d.source_url),'') IS NOT NULL AND d.source_updated_at IS NOT NULL
          AND NULLIF(BTRIM(c.source_name),'') IS NOT NULL AND NULLIF(BTRIM(c.source_url),'') IS NOT NULL AND c.source_updated_at IS NOT NULL
          AND NULLIF(BTRIM(g.source_name),'') IS NOT NULL AND NULLIF(BTRIM(g.source_url),'') IS NOT NULL AND g.source_updated_at IS NOT NULL`,
          [before.rows[0].district_id]);
        if(!parent.rows[0]) return null;
      }
      if(before.rows[0].name_ar !== input.nameAr) {
        await client.query(`INSERT INTO geography_name_aliases(entity_type,entity_id,old_name_ar,normalized_name)
          VALUES('area',$1,$2,LOWER(BTRIM($2))) ON CONFLICT DO NOTHING`,[id,before.rows[0].name_ar]);
      }
      const updated=await client.query(`UPDATE areas SET name_ar=$2,name_en=$3,slug=$4,source_status='verified',
        source_name=$5,source_url=$6,source_updated_at=$7::date,is_active=$8,updated_at=now()
        WHERE id=$1 RETURNING *`,
        [id,input.nameAr,input.nameEn,input.slug,input.sourceName,input.sourceUrl,input.sourceUpdatedAt,input.isActive]);
      await client.query(`INSERT INTO audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,old_value,new_value)
        VALUES($1,$2,'geography.area.updated','area',$3,$4::jsonb,$5::jsonb)`,
        [actorId,actorRole,id,JSON.stringify(before.rows[0]),JSON.stringify(updated.rows[0])]);
      return updated.rows[0];
    });
  }

}
