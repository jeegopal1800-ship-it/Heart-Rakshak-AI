import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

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
    return {
      hasError: true,
      message: error.message || 'अपेक्षित डेटा लोड करने में समस्या आई।',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F7] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E8E3DC] rounded-3xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-[#1C1917]">कुछ तकनीकी समस्या आई है</h1>
            <p className="text-sm text-[#57534E] leading-relaxed">
              Heart Rakshak AI को पुनः लोड करें। यदि समस्या बनी रहे, तो कृपया दोबारा साइन इन करें।
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#991B1B] transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>ऐप पुनः लोड करें</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
