import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep UI clean without leaking stack traces
  }

  render() {
    if (this.state.hasError) {
      const isEn =
        typeof localStorage !== 'undefined' && localStorage.getItem('mos_studio_lang') === 'en';
      return (
        <div className="flex h-[100dvh] w-full items-center justify-center bg-[var(--surface-canvas)] p-6 text-[var(--text-primary)]">
          <div className="surface-card w-full max-w-md space-y-4 rounded-2xl p-6 text-center">
            <h1 className="text-[16px] font-semibold">
              {isEn ? 'Something went wrong' : 'Đã xảy ra lỗi hiển thị'}
            </h1>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {isEn
                ? 'MOS Desk encountered an unexpected error. Your local study data is safe.'
                : 'MOS Desk gặp sự cố ngoài ý muốn. Dữ liệu học tập cục bộ của bạn vẫn an toàn.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563eb] px-4 text-xs font-medium text-white transition-colors hover:bg-[#1d4ed8]"
            >
              {isEn ? 'Reload MOS Desk' : 'Tải lại ứng dụng'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
