// Profile fixtures for engine tests. JSON is imported (not read with node:fs) so the same tests
// also run inside Hermes (R-04 harness).
import enJson from '../../../content/profiles/en.json';
import yoJson from '../../../content/profiles/yo.json';
import zzJson from '../../../content/profiles/zz-synthetic.json';

export const enProfileJson: unknown = enJson;
export const yoProfileJson: unknown = yoJson;
export const zzProfileJson: unknown = zzJson;

export const cloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
