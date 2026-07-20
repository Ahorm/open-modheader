import { useState } from 'react';
import { useApp } from '@shared/app-context';
import { send } from '@shared/client';
import { navigate } from '../router';

export function OnboardingPage() {
  const { t } = useApp();
  const [step, setStep] = useState(0);

  const finish = (target: string) => {
    void send('SETTINGS_UPDATE', { settings: { onboardingCompleted: true } }).finally(() =>
      navigate(target),
    );
  };

  return (
    <div className="onboarding">
      <img src="icons/icon-128.png" alt="" width={64} height={64} style={{ borderRadius: 14 }} />
      {step === 0 && (
        <>
          <h1>{t('onboarding.title')}</h1>
          <ul>
            <li>{t('onboarding.point1')}</li>
            <li>{t('onboarding.point2')}</li>
            <li>{t('onboarding.point3')}</li>
          </ul>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => finish('/')}>
              {t('onboarding.skip')}
            </button>
            <button className="btn primary" onClick={() => setStep(1)}>
              {t('onboarding.next')}
            </button>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <h1>{t('onboarding.permTitle')}</h1>
          <ul>
            <li>{t('onboarding.permBody1')}</li>
            <li>{t('onboarding.permBody2')}</li>
            <li>{t('onboarding.permBody3')}</li>
          </ul>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => finish('/')}>
              {t('onboarding.skip')}
            </button>
            <button className="btn primary" onClick={() => finish('/rule/new')}>
              {t('onboarding.cta')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
