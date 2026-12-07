// Owner-operated, read-only preservation diagnostic. Snapshots are private.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');

function compare(before, after) {
  if (before.version !== 1 || after.version !== 1 || before.breed !== after.breed) throw Error('Incompatible snapshots.');
  const old = new Map(before.records.map(r => [r.key, r]));
  const now = new Map(after.records.map(r => [r.key, r]));
  if (old.size !== before.records.length || now.size !== after.records.length) throw Error('Duplicate record fingerprints.');
  let added = 0, missing = 0, changed = 0;
  const changedFields = {};
  for (const [key, r] of now) {
    const previous = old.get(key);
    if (!previous) { added++; continue; }
    if (previous.hash !== r.hash) {
      changed++;
      for (const field of new Set([...Object.keys(previous.fields), ...Object.keys(r.fields)])) {
        if (previous.fields[field] !== r.fields[field]) changedFields[field] = (changedFields[field] || 0) + 1;
      }
    }
  }
  for (const key of old.keys()) if (!now.has(key)) missing++;
  return { beforeCount: old.size, afterCount: now.size, added, missing, changed, changedFields, beforeAggregate: before.aggregate, afterAggregate: after.aggregate, beforeColor: before.color, afterColor: after.color };
}

async function main() {
  if (process.argv[2] === '--self-test') {
    const a = { version: 1, breed: 'XX', aggregate: 'a', color: 'c', records: [{ key: '1', hash: 'a', fields: { x: 'a', y: 'b' } }, { key: '2', hash: 'b', fields: {} }] };
    const b = { version: 1, breed: 'XX', aggregate: 'b', color: 'c', records: [{ key: '1', hash: 'c', fields: { x: 'z', y: 'b' } }, { key: '3', hash: 'd', fields: {} }] };
    assert.deepEqual(compare(a, a).changedFields, {});
    const { added, missing, changed, changedFields } = compare(a, b);
    assert.deepEqual({ added, missing, changed, changedFields }, { added: 1, missing: 1, changed: 1, changedFields: { x: 1 } });
    console.log('Preservation diagnostic self-test passed.'); return;
  }
  const [mode, breed, path] = process.argv.slice(2);
  if (!['snapshot', 'compare'].includes(mode) || !/^[A-Z]{2}$/.test(breed || '') || !path || process.argv.length !== 5) throw Error('Usage: snapshot|compare BREED PRIVATE_SNAPSHOT_PATH');
  const before = mode === 'compare' ? JSON.parse(fs.readFileSync(path, 'utf8')) : null;
  const db = new PrismaClient();
  try {
    const snapshot = await db.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const rows = await tx.$queryRawUnsafe(`SELECT md5(d.id) AS key, md5((to_jsonb(d)-ARRAY['colorGenotype','colorPhenotype','colorDatasetRevision','updatedAt'])::text) AS hash, (SELECT jsonb_object_agg(e.key,md5(e.value::text)) FROM jsonb_each(to_jsonb(d)-ARRAY['colorGenotype','colorPhenotype','colorDatasetRevision','updatedAt']) e) AS fields FROM "Dog" d WHERE d."breedCode2"=$1 ORDER BY d.id`, breed);
      const [s] = await tx.$queryRawUnsafe(`SELECT count(*)::int AS count,md5(string_agg(md5((to_jsonb(d)-ARRAY['colorGenotype','colorPhenotype','colorDatasetRevision','updatedAt'])::text),'' ORDER BY d.id)) AS aggregate,md5(string_agg(md5(jsonb_build_array(d."colorGenotype",d."colorPhenotype",d."colorDatasetRevision")::text),'' ORDER BY d.id)) AS color FROM "Dog" d WHERE d."breedCode2"=$1`, breed);
      return { version: 1, breed, aggregate: s.aggregate, color: s.color, records: rows };
    }, { timeout: 60000 });
    if (mode === 'snapshot') {
      fs.writeFileSync(path, JSON.stringify(snapshot), { flag: 'wx', mode: 0o600 });
      console.log(JSON.stringify({ breed, count: snapshot.records.length, aggregate: snapshot.aggregate, color: snapshot.color }));
    } else console.log(JSON.stringify({ breed, ...compare(before, snapshot) }));
  } finally { await db.$disconnect(); }
}
main().catch(() => { console.error('Preservation diagnostic failed; check inputs, database access, and private snapshot path.'); process.exitCode = 1; });
