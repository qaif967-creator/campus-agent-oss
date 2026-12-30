/**
 * Multi-school configuration loader.
 * To adapt Campus Agent (小獬) to your own university, copy `schools/_template/school.config.json`,
 * update the school metadata and JWXT URLs, and switch the import below.
 */
import activeSchoolConfig from '../../../schools/swupl/school.config.json';

export interface BuildingAlias {
  alias: string;
  canonicalName: string;
  roomPrefix: string;
}

export interface SchoolConfig {
  schoolId: string;
  schoolName: string;
  shortName: string;
  appName: string;
  sealChar: string;
  packageId: string;
  theme: {
    accent: string;
    accentDeep: string;
    accentSoft: string;
    paperBg: string;
    hairline: string;
  };
  jwxt: {
    vendor: 'zfsoft' | 'qiangzhi' | 'shuwei' | 'custom';
    baseUrl: string;
    allowedDomains: string[];
    casLoginUrl: string;
    readonlyMode: boolean;
  };
  buildings: BuildingAlias[];
  defaultBuilding: string;
  kbDocsDir: string;
}

export const SCHOOL_CONFIG: SchoolConfig = activeSchoolConfig as SchoolConfig;

export function getJwxtBaseUrl(): string {
  return SCHOOL_CONFIG.jwxt.baseUrl.replace(/\/+$/, '');
}
