"use client";

import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { 
      hasError: false, 
      error: null, 
      errorInfo: null,
      copied: false 
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo);
    this.setState({ errorInfo });
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null, copied: false });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  handleCopyReport = () => {
    const errorStr = this.state.error ? this.state.error.toString() : 'Unknown Error';
    const componentStack = this.state.errorInfo ? this.state.errorInfo.componentStack : 'No component stack trace available';
    
    const report = `### 🚨 CRM CRASH REPORT
- **Error:** ${errorStr}
- **URL:** ${window.location.href}
- **Timestamp:** ${new Date().toLocaleString()}
- **User Agent:** ${navigator.userAgent}

#### 📋 Component Stack Trace:
\`\`\`javascript
${componentStack.trim()}
\`\`\`
`;

    navigator.clipboard.writeText(report).then(() => {
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 3000);
    }).catch(err => {
      console.error('Failed to copy report to clipboard:', err);
      alert('Failed to copy report. Please copy the error details below manually.');
    });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }
      return (
        <div className="crm-saas-card error-boundary-card px-8 py-10 my-8 border-rose-500/30 shadow-md flex flex-col items-center justify-center text-center min-h-[320px]">
          
          <div className="w-16 h-16 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 ring-8 ring-rose-500/10 flex items-center justify-center mb-5">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-8 h-8">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
            </svg>
          </div>
          
          <h3 className="m-0 mb-2 text-[1.35rem] font-bold text-ink">
            This section failed to load
          </h3>
          
          <p className="m-0 mb-7 text-[0.925rem] text-muted max-w-[450px] leading-relaxed">
            An error occurred while rendering this component. You can reload this section or copy the error report for quick debugging.
          </p>

          {this.state.error && (
            <details className="w-full max-w-[550px] text-left mb-8 text-[0.825rem] bg-raised p-4 rounded-xl border border-solid border-line">
              <summary className="cursor-pointer text-muted hover:text-ink font-semibold outline-none select-none transition-colors">
                🔍 View Technical Error Details
              </summary>
              <pre className="m-0 mt-3 overflow-x-auto whitespace-pre-wrap break-all text-rose-600 dark:text-rose-400 bg-surface p-3 rounded-lg border border-solid border-line font-mono leading-snug">
                {this.state.error.toString()}
                {this.state.errorInfo && (
                  <div className="mt-3 border-t border-dashed border-line pt-3 text-muted">
                    <strong>Component Stack:</strong>
                    <div className="max-h-[150px] overflow-y-auto mt-1 text-xs">
                      {this.state.errorInfo.componentStack}
                    </div>
                  </div>
                )}
              </pre>
            </details>
          )}
          
          <div className="flex gap-3 justify-center flex-wrap">
            <button 
              type="button"
              onClick={this.handleCopyReport}
              className={`error-btn-copy px-5 py-2.5 text-sm rounded-xl border-0 cursor-pointer font-semibold inline-flex items-center gap-2 transition-all duration-200 shadow-sm text-white ${
                this.state.copied
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600'
              }`}
            >
              {this.state.copied ? (
                <>
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-4 h-4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                  Copied Report!
                </>
              ) : (
                <>
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 7.5V6.108c0-1.135.845-2.098 1.976-2.192.373-.03.748-.057 1.123-.08M15.75 18H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08M15.75 18.75v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a3.375 3.375 0 00-3.375 3.375v1.875m7.5 0H9m1.5-12h-.008v-.008H10.5v.008zm5.25 9.75h-.008v-.008H15.75v.008zm0-3h-.008v-.008H15.75v.008zm0-3h-.008v-.008H15.75v.008zm-9-4.5h.008v.008H6.75V6.75z" />
                  </svg>
                  Copy Report for AI
                </>
              )}
            </button>

            <button 
              type="button"
              onClick={this.handleRetry}
              className="crm-saas-btn-secondary error-btn-retry px-5 py-2.5 text-sm border border-solid cursor-pointer inline-flex items-center gap-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
              Retry
            </button>

            <button 
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.location.reload();
                }
              }}
              className="crm-saas-btn-primary error-btn-reload px-5 py-2.5 text-sm border-0 cursor-pointer inline-flex items-center gap-2"
              title="Reload page to get latest version updates"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              Reload Page (Update App)
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
