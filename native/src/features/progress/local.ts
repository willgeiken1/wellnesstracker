import type { Repository } from '@/data/repository';
import { deleteProgressPhoto, PROGRESS_PHOTOS_FOLDER, PROGRESS_PHOTOS_PENDING_KEY } from '@/core/owner-files';
import type { Row } from '@/data/rows';
import { HEALTH_WEIGHT_KEY as HEALTH_WEIGHT } from '@/features/health/weights';
import { isHealthSource } from '@/data/health-store';
import { validReading } from '@/features/body/model';
import { SAMPLE_PHOTO_COUNT, SAMPLE_WEIGH_MINUTE } from './sample';
import { parseDay } from './model';
import { finite, MEASURE_KEYS, type MeasureKey, type Measured, type Pose, type ProgressPhoto } from './model';

/**
 * What Progress keeps that has no synced table: progress photos (on this phone only: never synced, sent or exported), the
 * neck measurement (the synced measurements table has no neck column) and body fat typed in by hand. All in the
 * repository's local, per-person storage, which is never part of the sync queue.
 */
const PHOTOS = 'progressPhotos', NECK = 'progressNeck', FAT = 'progressBodyFat', REMIND = 'progressPhotoReminder';

export interface StoredPhoto { id: string; day: string; kg: number | null; pose: Pose; uri: string }
function list<T>(repo: Repository, key: string): T[] { try { const v = repo.localGet<T[]>(key); return Array.isArray(v) ? v : []; } catch { return []; } }

export function readPhotos(repo: Repository): ProgressPhoto[] {
  return list<StoredPhoto>(repo, PHOTOS).filter(p => p && typeof p.uri === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.day))
    .map(p => ({ id: p.id, day: p.day, kg: finite(p.kg) ? p.kg : null, pose: (['Front', 'Side', 'Back'] as const).includes(p.pose) ? p.pose : 'Front', uri: p.uri }))
    .sort((a, b) => a.day.localeCompare(b.day));
}
/** The newest day weighed, where its readings came from, and when on that day the newest was taken where this phone knows
 * it: a weight typed in Insight on its own day is timed by when it was saved. Apple Health readings keep only their day
 * here, so they have no time. In Look around first the sample's own reading is this morning's 6:52 AM. Null with none. */
export function lastWeighIn(repo: Repository, upTo?: string): { day: string; at: number | null; from: 'app' | 'health' | 'both' } | null {
  const rows = repo.list('weigh_ins').filter(r => validReading(r) && (upTo == null || String(r.data.day) <= upTo));
  if (!rows.length) return null;
  const day = rows.map(r => String(r.data.day)).sort().at(-1)!, on = rows.filter(r => r.data.day === day).sort((a, b) => b.updated_at - a.updated_at);
  const app = on.some(r => r.data.source === 'app'), health = on.some(r => isHealthSource(r.data.source));
  const newest = on[0];
  let samples: string[] = [];
  if (repo.owner === 'demo') { try { samples = repo.localGet<string[]>('demoSamples') ?? []; } catch { samples = []; } }
  const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // A time only where one reading stands for the day: with two, the day's value is not the newest one's.
  const at = samples.includes(newest.id) ? parseDay(day).setHours(Math.floor(SAMPLE_WEIGH_MINUTE / 60), SAMPLE_WEIGH_MINUTE % 60)
    : on.length === 1 && newest.data.source === 'app' && dayOf(newest.updated_at) === day ? newest.updated_at : null;
  // The sample reads as Apple Health's, as the rest of Look around first shows it.
  if (samples.includes(newest.id)) return { day, at, from: 'health' };
  return { day, at, from: app && health ? 'both' : health ? 'health' : 'app' };
}
/** How many progress photos the Photos screen shows: the ones taken on this phone, and in Look around first the sample's too. */
export function photoCount(repo: Repository, demo: boolean): number {
  return readPhotos(repo).length + (demo ? SAMPLE_PHOTO_COUNT : 0);
}
/**
 * The photo list for a change: throws when the stored list can't be read, so a write never replaces addresses it couldn't
 * see. Those addresses are how departure finds the files to erase.
 */
function listToChange<T>(repo: Repository, key: string): T[] {
  const v = repo.localGet<T[]>(key);
  if (v == null) return [];
  if (!Array.isArray(v)) throw new Error('The saved photo list could not be read.');
  return v;
}
const photosToChange = (repo: Repository) => listToChange<StoredPhoto>(repo, PHOTOS);
export function addPhoto(repo: Repository, photo: StoredPhoto) { repo.localSave(PHOTOS, [...photosToChange(repo), photo]); }

/** The address a new photo's file will have once moved in, as noted before the move. */
const plannedAddress = (id: string) => `${PROGRESS_PHOTOS_FOLDER}/${id.replace(/[^a-zA-Z0-9-]/g, '')}.jpg`;
function unpend(repo: Repository, address: string) {
  // A list that can't be read is left as it is: it may name an earlier file that only it remembers.
  try { repo.localSave(PROGRESS_PHOTOS_PENDING_KEY, listToChange<string>(repo, PROGRESS_PHOTOS_PENDING_KEY).filter(a => a !== address)); } catch { /* a note for a file that is gone or saved is harmless */ }
}
/**
 * Takes in a new photo: notes its file's address first (nothing is moved if that fails), moves the file in, then saves the
 * photo. If the save fails, the file is deleted; a file that can't be deleted keeps its noted address, so departure still
 * finds it and the photo never stays on the phone unknown. Throws when the photo was not saved.
 */
export async function takeInPhoto(repo: Repository, photo: Omit<StoredPhoto, 'uri'>, move: (id: string) => Promise<string>): Promise<StoredPhoto> {
  // Example data keeps no files: one taken there would not carry to an account, and its deletion could not find it.
  if (repo.owner === 'demo') throw new Error('Photos are not kept with example data.');
  const planned = plannedAddress(photo.id);
  // Throws, before anything is moved, when the noted addresses can't be read, rather than write over them.
  repo.localSave(PROGRESS_PHOTOS_PENDING_KEY, [...listToChange<string>(repo, PROGRESS_PHOTOS_PENDING_KEY), planned]);
  const saved = { ...photo, uri: await move(photo.id) };
  try { addPhoto(repo, saved); } catch (e) { if (deleteProgressPhoto(saved.uri)) unpend(repo, planned); throw e; }
  unpend(repo, planned);
  return saved;
}
/** Deletes one progress photo: its file first, then its address. If the file can't be deleted the address stays, so it can be retried. */
export function removePhoto(repo: Repository, id: string) {
  const all = photosToChange(repo), gone = all.find(p => p.id === id);
  if (gone && !deleteProgressPhoto(gone.uri)) return;
  repo.localSave(PHOTOS, all.filter(p => p.id !== id));
}

/** The weekly photo reminder starts off, like every reminder; only a saved On (the person's own choice) turns it on. */
export function readReminder(repo: Repository): boolean { try { return repo.localGet<boolean>(REMIND) === true; } catch { return false; } }
export function saveReminder(repo: Repository, on: boolean) { repo.localSave(REMIND, on); }

/** Whether new Apple Health weigh-ins fill in on their own when Body opens. On unless turned off in Log weight. */
export function readWeightFromHealth(repo: Repository): boolean { try { return repo.localGet<boolean>(HEALTH_WEIGHT) !== false; } catch { return true; } }
export function saveWeightFromHealth(repo: Repository, on: boolean) { repo.localSave(HEALTH_WEIGHT, on); }

/** Tape measurements, oldest first: the synced rows (metres) joined with the neck readings kept here. */
export function readMeasures(repo: Repository): Measured[] {
  const byDay = new Map<string, Measured>();
  const at = (day: string) => { let m = byDay.get(day); if (!m) { m = { day, cm: {} }; byDay.set(day, m); } return m; };
  const rows = repo.list('measurements').filter((r: Row) => r.deleted_at === null && typeof r.data.day === 'string')
    .sort((a, b) => a.updated_at - b.updated_at);
  for (const r of rows) {
    const m = at(String(r.data.day));
    for (const k of ['chest', 'waist', 'hips', 'arm', 'thigh'] as const) { const v = r.data[`${k}_m`]; if (finite(v) && v > 0) m.cm[k] = v * 100; }
  }
  for (const n of list<{ day: string; cm: number }>(repo, NECK)) if (finite(n.cm) && n.cm > 0 && typeof n.day === 'string') at(n.day).cm.neck = n.cm;
  return [...byDay.values()].filter(m => Object.keys(m.cm).length).sort((a, b) => a.day.localeCompare(b.day));
}
/** Saves one day's measurements: one synced row for the tape, the neck here. Values are centimetres. */
export function saveMeasures(repo: Repository, day: string, cm: Partial<Record<MeasureKey, number>>) {
  const m = (k: MeasureKey) => finite(cm[k]) && (cm[k] as number) > 0 ? (cm[k] as number) / 100 : null;
  const existing = repo.list('measurements').find(r => r.deleted_at === null && r.data.day === day);
  repo.save('measurements', { day, waist_m: m('waist'), hips_m: m('hips'), chest_m: m('chest'), arm_m: m('arm'), thigh_m: m('thigh') }, existing?.id);
  if (finite(cm.neck) && cm.neck > 0) repo.localSave(NECK, [...list<{ day: string; cm: number }>(repo, NECK).filter(n => n.day !== day), { day, cm: cm.neck }]);
}
export const MEASURED_KEYS = MEASURE_KEYS;

export function readBodyFat(repo: Repository): { day: string; pct: number }[] {
  return list<{ day: string; pct: number }>(repo, FAT).filter(b => finite(b.pct) && b.pct > 0 && b.pct < 100 && typeof b.day === 'string')
    .sort((a, b) => a.day.localeCompare(b.day));
}
export function saveBodyFat(repo: Repository, day: string, pct: number) {
  repo.localSave(FAT, [...list<{ day: string; pct: number }>(repo, FAT).filter(b => b.day !== day), { day, pct }]);
}
