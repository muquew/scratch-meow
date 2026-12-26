import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useStore } from '../game/store';
import { exportCode, SAVE_KEY, serialize } from '../game/save';
import { copyText, storageSet } from '../platform/native';
import { t } from '../i18n';

interface State {
  error: Error | null;
  copied: boolean;
  confirmReset: boolean;
}

/**
 * Last line of defence: if rendering ever throws, show a recovery screen instead of a blank page.
 * Kept dependency-light with inline styles so it still works if the app's own UI is what broke.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, copied: false, confirmReset: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('guaguamiao crashed', error, info.componentStack);
  }

  private copySave = async () => {
    let code = '';
    try {
      code = exportCode(useStore.getState().snapshot());
    } catch {
      /* nothing to export */
    }
    const ok = !!code && (await copyText(code));
    this.setState({ copied: ok });
  };

  private reset = async () => {
    if (!this.state.confirmReset) {
      this.setState({ confirmReset: true });
      return;
    }
    useStore.getState().resetAll();
    await storageSet(SAVE_KEY, serialize(useStore.getState().snapshot()));
    location.hash = '';
    location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    const btn = {
      minHeight: 48, borderRadius: 14, border: '3px solid #2b1a14', background: '#fffaf1', fontWeight: 900, fontSize: 16,
      width: '100%', cursor: 'pointer', color: '#2b1a14',
    } as const;
    return (
      <div role="alert" style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: '#b92f25', color: '#fff', overflowY: 'auto', padding: '48px 20px', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ maxWidth: 420, margin: '0 auto', display: 'grid', gap: 12 }}>
          <div style={{ fontSize: 56, textAlign: 'center' }}>🙀</div>
          <h1 style={{ margin: 0, fontSize: 24, textAlign: 'center' }}>{t('刮刮喵遇到了一点问题')}</h1>
          <p style={{ margin: 0, lineHeight: 1.5 }}>{t('你的进度还在。可以先复制存档码留底，再重新加载；如果反复出现，可以清空进度重新开始。')}</p>
          <button style={{ ...btn, background: '#ffc83d' }} onClick={() => location.reload()}>
            {t('重新加载')}
          </button>
          <button style={btn} onClick={this.copySave}>
            {this.state.copied ? t('已复制存档码 ✔') : t('复制存档码')}
          </button>
          <button style={{ ...btn, color: '#b92f25' }} onClick={this.reset}>
            {this.state.confirmReset ? t('再点一次：确认清空全部进度') : t('清空进度重新开始')}
          </button>
          <small style={{ opacity: 0.75, wordBreak: 'break-all' }}>{String(this.state.error.message).slice(0, 200)}</small>
        </div>
      </div>
    );
  }
}
