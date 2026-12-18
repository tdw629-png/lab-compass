// 사이트 압축 데이터 → JSON (읽기 전용)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { zstdDecompressSync } from 'node:zlib';
import { join } from 'node:path';
const root = process.argv[2];
const assets = join(root, 'public');
const file = readdirSync(assets).find(v => /^reader-[a-f0-9]+\.js$/.test(v));
const src = readFileSync(join(assets, file), 'utf8');
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw Error(a); return s.slice(i + a.length, j); };
const meta = JSON.parse(between(src, ' META=', ', ICONS='));
const inflate = b => zstdDecompressSync(b).toString('utf8');
const nested = p => JSON.parse(inflate(Buffer.from(between(src, p, "'"), 'base64')));
const book = nested("BOOK=JSON.parse(new TextDecoder().decode(fzstd.decompress(Uint8Array.from(atob('");
const delta = nested("const LCRev=JSON.parse(new TextDecoder().decode(fzstd.decompress(decode64('");
const raw = t => inflate(readFileSync(join(assets, 'data', t + '.bin')));
const base = JSON.parse(raw(0));
const table = t => base[t] ?? (base[t] = JSON.parse(raw(t)));
const big = {};
const bigRow = (t, i) => { big[t] ??= raw(t).split('\x03').map(c => c.split('\n')); return big[t].map(c => c[i]); };
function rowsOf(t) {
  const rows = table(t), out = [];
  const total = rows.length + (delta.append[t]?.length ?? 0);
  for (let i = 0; i < total; i++) {
    const key = `${t}-${i}`;
    const row = delta.edits[key] ?? rows[i] ?? delta.append[t]?.[i - rows.length];
    if (row) out.push({ key, row });
  }
  return out;
}
const out = { meta: meta.map(({ name, headers }, t) => ({ t, name, headers })), tables: {}, labLinks: {}, bigRows: {}, flags: {}, metrics: book.board.metrics ?? {} };
for (const t of [2, 3, 6, 7, 9, 10, 11, 12, 13, 15, 16, 17, 18]) out.tables[t] = rowsOf(t);
// 교수 ↔ 자료 연결: 기본 링크(표 이름 → 인덱스) + 추가 링크(키)
const nameToT = Object.fromEntries(meta.map((m, t) => [m.name, t]));
const bigKeys = new Set();
for (const t of [7, 11]) for (const { key } of out.tables[t]) {
  const i = +key.split('-')[1];
  const links = new Set();
  const bl = base.links?.[meta[t].name]?.[i];
  if (bl) for (const [name, idxs] of Object.entries(bl)) for (const j of idxs) links.add(`${nameToT[name]}-${j}`);
  for (const k of delta.links[key] ?? []) links.add(k);
  out.labLinks[key] = [...links];
  for (const k of links) if (+k.split('-')[0] >= 22) bigKeys.add(k);
  out.flags[key] = { hidden: !!book.board.hidden[key], duplicateOf: delta.duplicates[key] ?? book.board.skip[key] ?? null };
}
for (const k of bigKeys) { const [t, i] = k.split('-').map(Number); out.bigRows[k] = bigRow(t, i); }
writeFileSync(process.argv[3], JSON.stringify(out));
console.log('tables', Object.fromEntries(Object.entries(out.tables).map(([t, r]) => [t, r.length])), 'labs with links', Object.keys(out.labLinks).length, 'big linked rows', bigKeys.size,
  'hidden', Object.values(out.flags).filter(f => f.hidden).length, 'dup', Object.values(out.flags).filter(f => f.duplicateOf).length);
