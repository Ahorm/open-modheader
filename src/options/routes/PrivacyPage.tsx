import { useApp } from '@shared/app-context';

export function PrivacyPage() {
  const { t } = useApp();
  return (
    <div style={{ maxWidth: 640 }}>
      <h2>{t('privacy.title')}</h2>
      <div className="card">
        <p style={{ lineHeight: 1.7, margin: 0 }}>{t('privacy.body')}</p>
      </div>
    </div>
  );
}
