// A screen that throws while drawing shows the shared failed state instead of blanking the app. The frame keeps
// working (sidebar, Back, palette); Try again mounts the screen afresh, and moving to another route resets it
// (the caller passes the pathname as `resetKey`).
import { Component, type ReactNode } from "react"
import { t } from "@zorel/i18n"
import { Failed } from "./loaded"

interface Props {
  children: ReactNode
  /** When this changes the boundary lets go of a past failure (a new route). */
  resetKey?: string
}

interface State {
  failed: boolean
  key: number
}

export class ScreenBoundary extends Component<Props, State> {
  override state: State = { failed: false, key: 0 }
  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }
  override componentDidCatch(error: unknown) {
    console.error("screen", error)
  }
  override componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }
  private retry = () => this.setState((s) => ({ failed: false, key: s.key + 1 }))
  override render() {
    if (this.state.failed) return <Failed text={t("common.screenFailed")} detail={t("common.screenFailedHint")} onRetry={this.retry} />
    return <div key={this.state.key} className="contents">{this.props.children}</div>
  }
}
