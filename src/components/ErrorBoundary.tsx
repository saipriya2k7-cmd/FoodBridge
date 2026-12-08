import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          friendly = parsed.error;
        }
      } catch {
        // Keep plain message
      }
      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <div className="max-w-md w-full glass-card-strong rounded-3xl p-7">
            <h2 className="font-display text-xl font-bold text-[#1F1D1A] mb-2">
              Something went wrong
            </h2>
            <p className="text-sm text-[#5D554A] mb-5 break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-sm font-semibold rounded-xl shadow-md hover:opacity-95 transition-opacity cursor-pointer"
            >
              Reload FoodBridge
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
