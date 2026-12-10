import { Component, type ReactNode } from "react";

/** Keeps a crash in one panel from blanking the whole app. Give it a `key` that changes with the view to reset it. */
export class ErrorBoundary extends Component<{ children: ReactNode; label?: string }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error) {
    console.error(error);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="hero fail" role="alert">
        <div className="hero-icon">✕</div>
        <div>
          <div className="hero-title">No se pudo mostrar {this.props.label ?? "esta sección"}</div>
          <div className="hero-sub">{this.state.error.message}</div>
          <button style={{ marginTop: 8 }} onClick={() => this.setState({ error: null })}>Reintentar</button>
        </div>
      </div>
    );
  }
}
