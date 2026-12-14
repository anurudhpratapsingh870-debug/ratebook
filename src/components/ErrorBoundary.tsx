import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('quota exceeded')) {
          readable =
            'Daily Firestore quota reached. Quota resets at midnight Pacific time, or you can continue auditing files locally in Compare mode.';
        } else if (parsed.error.toLowerCase().includes('insufficient permissions')) {
          readable =
            'Permission denied while accessing workspace records. Sign in with a verified Google account and try again.';
        } else {
          readable = parsed.error;
        }
      }
    } catch {
      // Keep raw error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('RateBook ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F7F7F5] text-[#111318] flex items-center justify-center px-4">
          <div className="max-w-md w-full rb-surface rounded-xl p-6 space-y-4">
            <div className="font-display text-xs font-semibold text-[#BE123C]">
              Workspace Notice
            </div>
            <h1 className="font-display text-xl font-semibold text-[#111318]">
              Something interrupted the ledger
            </h1>
            <p className="text-sm text-[#475569] leading-relaxed">{this.state.message}</p>
            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="rb-btn-ink px-5 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rb-btn-secondary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                Reload App
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
