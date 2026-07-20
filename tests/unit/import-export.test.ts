import { describe, expect, it } from 'vitest';
import { buildExport, serializeExport } from '@import-export/exporter';
import { applyImport, previewImport, safeJsonParse } from '@import-export/importer';
import { createModification } from '@rules/factories';
import { makeProfile, makeRule, stateWith } from '../fixtures/state';

function sensitiveRule(profileId: string) {
  return makeRule(profileId, {
    name: 'Auth rule',
    modifications: [
      createModification({
        operation: 'set',
        header: 'Authorization',
        value: 'Bearer supersecret',
        sensitive: true,
        valueStorage: 'local',
      }),
    ],
  });
}

describe('export (spec §9.13, §12.6)', () => {
  it('excludes sensitive values by default', () => {
    const profile = makeProfile();
    const state = stateWith(profile, [sensitiveRule(profile.id)]);
    const file = buildExport(state, {
      profileIds: 'all',
      includeDisabled: true,
      includeSensitiveValues: false,
      pretty: true,
    });
    const json = serializeExport(file, true);
    expect(json).not.toContain('supersecret');
    expect(file.containsSecrets).toBe(false);
    expect(file.profiles[0]?.rules[0]?.modifications[0]?.value).toBeUndefined();
  });

  it('includes sensitive values only on explicit opt-in and flags the file', () => {
    const profile = makeProfile();
    const state = stateWith(profile, [sensitiveRule(profile.id)]);
    const file = buildExport(state, {
      profileIds: 'all',
      includeDisabled: true,
      includeSensitiveValues: true,
      pretty: false,
    });
    expect(file.profiles[0]?.rules[0]?.modifications[0]?.value).toBe('Bearer supersecret');
    expect(file.containsSecrets).toBe(true);
  });

  it('never exports session-stored values', () => {
    const profile = makeProfile();
    const rule = makeRule(profile.id, {
      modifications: [
        createModification({
          operation: 'set',
          header: 'Authorization',
          value: 'should-not-appear',
          sensitive: true,
          valueStorage: 'session',
        }),
      ],
    });
    const file = buildExport(stateWith(profile, [rule]), {
      profileIds: 'all',
      includeDisabled: true,
      includeSensitiveValues: true,
      pretty: false,
    });
    expect(serializeExport(file, false)).not.toContain('should-not-appear');
  });

  it('filters disabled rules unless requested', () => {
    const profile = makeProfile();
    const on = makeRule(profile.id, { enabled: true });
    const off = makeRule(profile.id, { enabled: false });
    const file = buildExport(stateWith(profile, [on, off]), {
      profileIds: 'all',
      includeDisabled: false,
      includeSensitiveValues: false,
      pretty: false,
    });
    expect(file.profiles[0]?.rules).toHaveLength(1);
  });
});

describe('safeJsonParse (spec §12.4)', () => {
  it('rejects oversized input', () => {
    expect(() => safeJsonParse('x'.repeat(2 * 1024 * 1024 + 1))).toThrowError(/2 MB/);
  });
  it('rejects invalid json', () => {
    expect(() => safeJsonParse('{oops')).toThrowError(/not valid JSON/);
  });
  it('rejects prototype pollution keys', () => {
    expect(() => safeJsonParse('{"__proto__": {"x": 1}}')).toThrowError(/forbidden/);
    expect(() => safeJsonParse('{"a": {"constructor": {}}}')).toThrowError(/forbidden/);
    expect(() => safeJsonParse('[{"prototype": 1}]')).toThrowError(/forbidden/);
  });
});

describe('import round-trip', () => {
  const exportState = () => {
    const profile = makeProfile({ name: 'QA' });
    const rule = makeRule(profile.id, { name: 'Env header', enabled: true });
    return stateWith(profile, [rule]);
  };

  it('previews and applies a valid export with new internal ids', () => {
    const original = exportState();
    const json = serializeExport(
      buildExport(original, { profileIds: 'all', includeDisabled: true, includeSensitiveValues: false, pretty: true }),
      true,
    );
    const preview = previewImport(json);
    expect(preview.profileCount).toBe(1);
    expect(preview.ruleCount).toBe(1);

    const target = stateWith(makeProfile({ name: 'Existing' }), []);
    const merged = applyImport(target, preview.file, {
      mode: 'merge',
      importDisabled: false,
      includeSecrets: false,
    });
    expect(merged.profiles).toHaveLength(2);
    expect(merged.rules).toHaveLength(1);
    // New internal IDs (spec §12.4).
    expect(merged.profiles.map((p) => p.id)).not.toContain(original.profiles[0]!.id);
    expect(merged.rules[0]!.id).not.toBe(original.rules[0]!.id);
    expect(merged.rules[0]!.source).toBe('import');
  });

  it('replace mode drops existing data', () => {
    const original = exportState();
    const json = serializeExport(
      buildExport(original, { profileIds: 'all', includeDisabled: true, includeSensitiveValues: false, pretty: false }),
      false,
    );
    const preview = previewImport(json);
    const target = stateWith(makeProfile({ name: 'Old' }), [makeRule('x')]);
    const replaced = applyImport(target, preview.file, {
      mode: 'replace',
      importDisabled: true,
      includeSecrets: false,
    });
    expect(replaced.profiles).toHaveLength(1);
    expect(replaced.profiles[0]?.name).toBe('QA');
    expect(replaced.profiles[0]?.enabled).toBe(false); // importDisabled
    expect(replaced.rules[0]?.enabled).toBe(false);
  });

  it('drops sensitive values on import unless explicitly included', () => {
    const profile = makeProfile();
    const state = stateWith(profile, [sensitiveRule(profile.id)]);
    const json = serializeExport(
      buildExport(state, { profileIds: 'all', includeDisabled: true, includeSensitiveValues: true, pretty: false }),
      false,
    );
    const preview = previewImport(json);
    expect(preview.containsSecrets).toBe(true);

    const applied = applyImport(stateWith(makeProfile(), []), preview.file, {
      mode: 'merge',
      importDisabled: false,
      includeSecrets: false,
    });
    const mod = applied.rules[0]!.modifications[0]!;
    expect(mod.value).toBe('');
  });

  it('rejects rules with CR/LF header values via schema', () => {
    const bad = JSON.stringify({
      format: 'modheader',
      formatVersion: 1,
      containsSecrets: false,
      profiles: [
        {
          name: 'X',
          rules: [
            {
              name: 'bad',
              condition: { urlMatchMode: 'domain_subdomains', urlValue: 'example.com' },
              modifications: [{ target: 'request', operation: 'set', header: 'X-A\r\nEvil', value: '1' }],
            },
          ],
        },
      ],
    });
    expect(() => previewImport(bad)).toThrowError(/format/);
  });

  it('rejects unknown operation types', () => {
    const bad = JSON.stringify({
      format: 'modheader',
      formatVersion: 1,
      containsSecrets: false,
      profiles: [
        {
          name: 'X',
          rules: [
            {
              name: 'bad',
              condition: { urlMatchMode: 'domain_subdomains', urlValue: 'example.com' },
              modifications: [{ target: 'request', operation: 'inject', header: 'X-A', value: '1' }],
            },
          ],
        },
      ],
    });
    expect(() => previewImport(bad)).toThrowError(/format/);
  });

  it('strips control characters from imported names', () => {
    const json = JSON.stringify({
      format: 'modheader',
      formatVersion: 1,
      containsSecrets: false,
      profiles: [
        {
          name: 'Pro\u0000file',
          rules: [
            {
              name: 'Ru\u0007le',
              condition: { urlMatchMode: 'domain_subdomains', urlValue: 'example.com' },
              modifications: [{ target: 'request', operation: 'set', header: 'X-A', value: '1' }],
            },
          ],
        },
      ],
    });
    const preview = previewImport(json);
    const applied = applyImport(stateWith(makeProfile(), []), preview.file, {
      mode: 'merge',
      importDisabled: false,
      includeSecrets: false,
    });
    expect(applied.profiles.at(-1)?.name).toBe('Profile');
    expect(applied.rules[0]?.name).toBe('Rule');
  });

  it('downgrades imported current_tab rules to browser_session', () => {
    const json = JSON.stringify({
      format: 'modheader',
      formatVersion: 1,
      containsSecrets: false,
      profiles: [
        {
          name: 'X',
          rules: [
            {
              name: 'tab rule',
              scope: 'current_tab',
              condition: { urlMatchMode: 'domain_subdomains', urlValue: 'example.com' },
              modifications: [{ target: 'request', operation: 'set', header: 'X-A', value: '1' }],
            },
          ],
        },
      ],
    });
    const preview = previewImport(json);
    const applied = applyImport(stateWith(makeProfile(), []), preview.file, {
      mode: 'merge',
      importDisabled: false,
      includeSecrets: false,
    });
    expect(applied.rules[0]?.scope).toBe('browser_session');
  });
});
