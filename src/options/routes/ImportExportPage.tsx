import { useState } from 'react';
import type { ImportPreviewData } from '@core/messages';
import { useApp } from '@shared/app-context';
import { send } from '@shared/client';
import { EXPORT_FILE_NAME } from '@import-export/exporter';

export function ImportExportPage() {
  const { t } = useApp();
  const [includeDisabled, setIncludeDisabled] = useState(true);
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const [pretty, setPretty] = useState(true);
  const [importJson, setImportJson] = useState('');
  const [preview, setPreview] = useState<ImportPreviewData | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [importDisabled, setImportDisabled] = useState(false);
  const [includeSecretsImport, setIncludeSecretsImport] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const doExport = async () => {
    setMessage(null);
    try {
      const data = await send<'EXPORT_CREATE', { json: string; containsSecrets: boolean }>(
        'EXPORT_CREATE',
        {
          profileIds: 'all',
          includeDisabled,
          includeSensitiveValues: includeSensitive,
          pretty,
        },
      );
      const blob = new Blob([data.json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = EXPORT_FILE_NAME;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Error' });
    }
  };

  const doPreview = async (json: string) => {
    setMessage(null);
    setPreview(null);
    try {
      setPreview(await send<'IMPORT_PREVIEW', ImportPreviewData>('IMPORT_PREVIEW', { json }));
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Error' });
    }
  };

  const doCommit = async () => {
    if (!preview) return;
    setMessage(null);
    try {
      await send('IMPORT_COMMIT', {
        token: preview.token,
        mode,
        importDisabled,
        includeSecrets: includeSecretsImport,
      });
      setPreview(null);
      setImportJson('');
      setMessage({ kind: 'info', text: 'OK' });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Error' });
    }
  };

  return (
    <div style={{ maxWidth: 700 }}>
      <h2>{t('io.title')}</h2>
      {message && <div className={`banner ${message.kind}`}>{message.text}</div>}

      <section className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>{t('io.exportTitle')}</h3>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={includeDisabled}
            onChange={(e) => setIncludeDisabled(e.target.checked)}
          />
          {t('io.includeDisabled')}
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={includeSensitive}
            onChange={(e) => setIncludeSensitive(e.target.checked)}
          />
          {t('io.includeSensitive')}
        </label>
        {includeSensitive && <div className="banner warning">{t('editor.sensitiveNotice')}</div>}
        <label className="checkbox-row">
          <input type="checkbox" checked={pretty} onChange={(e) => setPretty(e.target.checked)} />
          {t('io.pretty')}
        </label>
        <button className="btn primary" onClick={() => void doExport()}>
          {t('io.download')}
        </button>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>{t('io.importTitle')}</h3>
        <div className="muted" style={{ marginBottom: 6 }}>
          {t('io.importPaste')}
        </div>
        <input
          type="file"
          accept="application/json,.json"
          aria-label={t('io.importTitle')}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            void file.text().then((text) => {
              setImportJson(text);
              void doPreview(text);
            });
          }}
        />
        <textarea
          className="input mono"
          rows={6}
          style={{ marginTop: 8 }}
          value={importJson}
          onChange={(e) => setImportJson(e.target.value)}
          aria-label="JSON"
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button
            className="btn"
            onClick={() => void doPreview(importJson)}
            disabled={!importJson.trim()}
          >
            {t('io.importPreviewBtn')}
          </button>
        </div>

        {preview && (
          <div style={{ marginTop: 12 }}>
            <h4 style={{ margin: '0 0 6px' }}>{t('io.importPreview')}</h4>
            <div>
              {t('io.rulesCount')}: <strong>{preview.rules}</strong>
            </div>
            {preview.containsSecrets && (
              <div className="banner warning">
                {t('io.containsSecrets')}. {t('io.secretsWarning')}
              </div>
            )}
            {preview.warnings.map((w, i) => (
              <div key={i} className="banner warning">
                {w}
              </div>
            ))}
            {preview.requiredOrigins.length > 0 && (
              <div className="banner info">
                {t('editor.requiredOrigins')}:{' '}
                <span className="mono">{preview.requiredOrigins.join(', ')}</span>
              </div>
            )}
            <div className="row" style={{ marginTop: 6 }}>
              <label className="checkbox-row">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === 'merge'}
                  onChange={() => setMode('merge')}
                />
                {t('io.merge')}
              </label>
              <label className="checkbox-row">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === 'replace'}
                  onChange={() => setMode('replace')}
                />
                {t('io.replace')}
              </label>
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={importDisabled}
                onChange={(e) => setImportDisabled(e.target.checked)}
              />
              {t('io.importDisabled')}
            </label>
            {preview.containsSecrets && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeSecretsImport}
                  onChange={(e) => setIncludeSecretsImport(e.target.checked)}
                />
                {t('io.includeSecretsImport')}
              </label>
            )}
            <button className="btn primary" onClick={() => void doCommit()}>
              {t('io.commit')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
