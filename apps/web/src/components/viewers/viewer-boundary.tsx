// A viewer that fails to load or draw shows the shared failed state; Try again mounts it afresh (a lazy module that
// failed to download is asked for again, not remembered as failed).
import { Component, type ReactNode } from "react"
import { Failed } from "../loaded"

interface Props {
  children: ReactNode
  onRetry: () => void
}

export class ViewerBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override componentDidCatch(error: unknown) {
    console.error("viewer", error)
  }
  override render() {
    return this.state.failed ? <Failed onRetry={this.props.onRetry} /> : this.props.children
  }
}
