import 'server-only';
import { many, one, type Db } from './db';
import { env } from './env';
import { brokerageChecks, listingChecks } from './validation';

export async function publishChecks(c: Db, id: string) {
  const l = await one<any>(c, 'select * from bsn.listings where id = $1', [id]);
  const b = await one<any>(c, 'select * from bsn.buildings where id = $1', [l.building_id]);
  const spaces = await many<any>(c, 'select s.* from bsn.listing_spaces ls join bsn.spaces s on s.id = ls.space_id where ls.listing_id = $1', [id]);
  const st = await one<any>(c, 'select * from bsn.settings');
  const assignee = await one<{ id: string | null }>(c, 'select bsn.building_primary($1) as id', [l.building_id]);
  const photos = await one<{ n: number }>(c,
    "select count(*)::int as n from bsn.media where building_id = $1 and kind = 'photo' and visibility = 'public' and usage_rights <> 'unconfirmed'", [l.building_id]);
  return [...brokerageChecks(st, env.isProduction), ...listingChecks(b, l, spaces, !!assignee?.id, photos!.n)];
}

