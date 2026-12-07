import { Component, type ReactNode } from "react";
import { hideFocus, hidePanel, inFocus, inPanel } from "../desktop";

/** Instead of a blank page when something breaks, or `error` kept the app from starting: what
 * happened, and a way to start over. Local data is kept, so nothing made here is lost by reloading.
 * The panel and the pomodoro's floating window can also be shut from here: they have no title bar to
 * close them by, and a page that cannot draw has no button of its own to close them with. */
export class ErrorBoundary extends Component<{ error?: Error; children?: ReactNode }, { error: Error | null; details: boolean }> {
  state = { error: this.props.error ?? null, details: false };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  /** Hides this window; the timer in the pomodoro's goes on in the main window either way
   * (`apps/desktop/src-tauri/src/focus.rs`). */
  private shut = () => void (inFocus ? hideFocus() : hidePanel());

  render() {
    if (!this.state.error) return this.props.children;
    const own = inFocus || inPanel;
    return (
      <div className="login">
        <div className="login-card">
          <div className="login-brand">
            <h1>页面出错</h1>
            <p>本机数据未受影响，重新加载即可继续。</p>
          </div>
          <button className="filled-btn" onClick={() => location.reload()}>
            重新加载
          </button>
          {own && (
            <button className="text-btn error-shut" onClick={this.shut}>
              关掉这个窗口
            </button>
          )}
          {/* For telling the developer: it means little to the user. */}
          <div className="login-local">
            <button className="text-btn" onClick={() => this.setState({ details: !this.state.details })}>
              {this.state.details ? "收起错误详情" : "错误详情"}
            </button>
            {this.state.details && <p className="error-details">{this.state.error.message}</p>}
          </div>
        </div>
      </div>
    );
  }
}
