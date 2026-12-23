import { Component, type ReactNode } from "react";

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {};
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="p-9">
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-muted">{messageOf(this.state.error)}</p>
        <button type="button" className="mt-4 font-semibold text-accent" onClick={() => location.reload()}>
          Reload Helpmi
        </button>
      </div>
    );
  }
}
