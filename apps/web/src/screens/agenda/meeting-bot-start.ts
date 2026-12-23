import { meetingKey, type Meeting } from "@zorel/client"
import { useRef, useState } from "react"
import { engine } from "../../engine"
import { errorBody } from "../../state/error-body"
import { mm } from "./meeting-bot-messages"

export function useMeetingBotStart(onSent: (meeting: Meeting) => void, onSignInRequired: () => void) {
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (send: () => Promise<Meeting>) => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    let meeting: Meeting
    try {
      meeting = await send()
    } catch (error) {
      const body = errorBody(error)
      if (body?._tag !== "MeetingStartConflict") setError(mm("failedStart"))
      else if (body.reason === "signin_required") {
        setError(mm("reauthBeforeSending"))
        onSignInRequired()
      } else if (body.reason === "already_active") setError(mm("already_active"))
      else if (body.reason === "retry_unavailable") setError(mm("retryUnavailable"))
      else setError(mm("limit_reached"))
      return
    } finally {
      sending.current = false
      setBusy(false)
    }
    onSent(meeting)
  }

  const start = async (url: string, title?: string) => {
    const link = url.trim()
    if (!meetingKey(link)) {
      setError(mm("invalid"))
      return
    }
    const name = title?.trim().slice(0, 200)
    return submit(() => engine.meetings.start({ url: link, ...(name && { title: name }) }))
  }

  return { busy, error, clearError: () => setError(null), start, retry: (id: string) => submit(() => engine.meetings.retry(id)) }
}
