/**
 * docs:check — validates the documentation contract.
 *
 * Run as part of CI. Failures block merge; the silo + fixture model only
 * works if it stays well-formed.
 *
 * What it enforces today (Phase 1):
 *
 * 1. Every silo file under `docs/silos/` (except README.md) contains all
 *    ten templated sections in the right order.
 * 2. Every fixture under `docs/fixtures/scenarios/<silo-id>/*.json` has a
 *    valid shape: { id, silo, description, input.operations, expect } and
 *    the `silo` field matches an existing silo file.
 * 3. Fixture ids are globally unique.
 * 4. Every silo file declared in section 6 (Dependencies) refers to a real
 *    silo id present in `docs/silos/`.
 *
 * Phase 2 will extend with: public-symbol coverage check (every export has
 * a silo entry), conformance-checklist completeness, ADR cross-references.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const SILO_DIR = join(ROOT, 'docs', 'silos');
const FIXTURE_DIR = join(ROOT, 'docs', 'fixtures', 'scenarios');

const REQUIRED_SECTIONS = [
  '## 1. Purpose',
  '## 2. Inputs & Outputs',
  '## 3. Invariants',
  '## 4. Algorithm / Behavior',
  '## 5. Edge Cases',
  '## 6. Dependencies',
  '## 7. SQL Mapping',
  '## 8. Fixtures',
  '## 9. Conformance Checklist',
  '## 10. Port Notes',
] as const;

interface SiloMeta {
  readonly id: string; // e.g. "03-query-builder"
  readonly path: string;
}

interface FixtureMeta {
  readonly id: string;
  readonly silo: string;
  readonly path: string;
}

interface Issue {
  readonly file: string;
  readonly message: string;
}

const issues: Issue[] = [];

function addIssue(file: string, message: string): void {
  issues.push({ file: relative(ROOT, file), message });
}

function listFiles(dir: string, predicate: (name: string) => boolean): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of entries) {
    const full = join(dir, name);
    const s = statSync(full);
    if (s.isDirectory()) {
      out.push(...listFiles(full, predicate));
    } else if (predicate(name)) {
      out.push(full);
    }
  }
  return out;
}

function loadSilos(): SiloMeta[] {
  const out: SiloMeta[] = [];
  for (const file of listFiles(SILO_DIR, (n) => n.endsWith('.md') && n !== 'README.md')) {
    const base = file.split(/[\\/]/).pop() ?? '';
    const id = base.replace(/\.md$/, '');
    out.push({ id, path: file });
  }
  return out;
}

function checkSiloSections(silo: SiloMeta): void {
  const text = readFileSync(silo.path, 'utf8');
  let lastIdx = -1;
  for (const heading of REQUIRED_SECTIONS) {
    const idx = text.indexOf(heading);
    if (idx === -1) {
      addIssue(silo.path, `missing section "${heading}"`);
    } else if (idx <= lastIdx) {
      addIssue(silo.path, `section "${heading}" appears out of order`);
    } else {
      lastIdx = idx;
    }
  }
}

function checkSiloDependencies(silo: SiloMeta, knownIds: ReadonlySet<string>): void {
  const text = readFileSync(silo.path, 'utf8');
  const depHeader = '## 6. Dependencies';
  const start = text.indexOf(depHeader);
  if (start === -1) return;
  const nextSection = text.indexOf('\n## ', start + depHeader.length);
  const block = text.slice(start, nextSection === -1 ? undefined : nextSection);

  // Pull `XX-name` ids from inline `code` references in the block.
  const matches = block.matchAll(/`(\d{2}-[a-z0-9-]+)`/g);
  for (const m of matches) {
    const ref = m[1];
    if (ref === undefined) continue;
    if (!knownIds.has(ref)) {
      addIssue(silo.path, `Dependencies references unknown silo "${ref}"`);
    }
  }
}

function loadFixtures(): FixtureMeta[] {
  const out: FixtureMeta[] = [];
  const seenIds = new Set<string>();
  const files = listFiles(FIXTURE_DIR, (n) => n.endsWith('.json'));
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      addIssue(file, `invalid JSON: ${(e as Error).message}`);
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      addIssue(file, 'fixture must be a JSON object');
      continue;
    }
    const obj = parsed as Record<string, unknown>;
    const id = obj['id'];
    const silo = obj['silo'];
    const description = obj['description'];
    const input = obj['input'];
    const expect = obj['expect'];
    if (typeof id !== 'string' || id.length === 0) {
      addIssue(file, 'fixture missing required string "id"');
      continue;
    }
    if (typeof silo !== 'string' || silo.length === 0) {
      addIssue(file, 'fixture missing required string "silo"');
      continue;
    }
    if (typeof description !== 'string' || description.length === 0) {
      addIssue(file, 'fixture missing required string "description"');
    }
    if (typeof input !== 'object' || input === null) {
      addIssue(file, 'fixture missing required object "input"');
    } else if (!Array.isArray((input as { readonly operations?: unknown }).operations)) {
      addIssue(file, 'fixture "input.operations" must be an array');
    }
    if (typeof expect !== 'object' || expect === null) {
      addIssue(file, 'fixture missing required object "expect"');
    }
    if (seenIds.has(id)) {
      addIssue(file, `duplicate fixture id "${id}"`);
    } else {
      seenIds.add(id);
    }
    out.push({ id, silo, path: file });
  }
  return out;
}

function checkFixturesAgainstSilos(
  fixtures: readonly FixtureMeta[],
  knownIds: ReadonlySet<string>,
): void {
  for (const f of fixtures) {
    if (!knownIds.has(f.silo)) {
      addIssue(f.path, `fixture "silo": "${f.silo}" does not match any silo file`);
    }
  }
}

/* ─── main ───────────────────────────────────────────────────────── */

const silos = loadSilos();
const knownSiloIds = new Set(silos.map((s) => s.id));

if (silos.length === 0) {
  addIssue(SILO_DIR, 'no silo files found');
}

for (const silo of silos) {
  checkSiloSections(silo);
  checkSiloDependencies(silo, knownSiloIds);
}

const fixtures = loadFixtures();
checkFixturesAgainstSilos(fixtures, knownSiloIds);

if (issues.length > 0) {
  console.error(`docs:check found ${String(issues.length)} issue(s):\n`);
  for (const i of issues) {
    console.error(`  ${i.file}: ${i.message}`);
  }
  process.exitCode = 1;
} else {
  console.log(
    `docs:check OK — ${String(silos.length)} silo(s), ${String(fixtures.length)} fixture(s).`,
  );
}
