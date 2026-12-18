// A viewer that fails to load or draw shows the shared failed state; Try again mounts it afresh (a lazy module that
// failed to download is asked for again, not remembered as failed).
import { Component, type ReactNode } from "react"
import { Failed } from "../loaded"

interface Props {
  children: ReactNode
  onRetry: () => void
}

export class ViewerBoundary extends Component<Props, { failed: boolean; reason?: string }> {
  override state: { failed: boolean; reason?: string } = { failed: false }
  static getDerivedStateFromError(error: unknown) {
    return { failed: true, reason: error instanceof Error ? error.message : undefined }
  }
  override componentDidCatch(error: unknown) {
    console.error("viewer", error)
  }
  override render() {
    return this.state.failed ? <Failed onRetry={this.props.onRetry} {...(this.state.reason ? { detail: this.state.reason } : {})} /> : this.props.children
  }
}
