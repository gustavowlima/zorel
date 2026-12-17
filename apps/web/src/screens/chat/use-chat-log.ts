// One chat's event stream folded into its view state (the contract's `reduceChat`). Tokens that arrive between two
// frames are one batch: one render per frame, however many deltas came (spec 022 FR-007). Subscribing again (a new
// chat, a reconnect) starts from the next snapshot.
import { useCallback, useEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import type { ChatEvent, ChatState } from "./types"

const { emptyChat, reduceChat } = engine.chats.logic
const nextFrame = (run: () => void): void => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run)
  else setTimeout(run, 16)
}

interface ChatLogHandle {
  chat: ChatState
  /** The stream failed: what it said (the chat shows it, and the history already read stays). */
  failure: string | undefined
  /** A change the screen makes itself (a rewind drops messages, an undo marks them) until the engine's events agree. */
  edit: (change: (state: ChatState) => ChatState) => void
}

export function useChatLog(chatId: string): ChatLogHandle {
  const [chat, setChat] = useState<ChatState>(emptyChat)
  const [failure, setFailure] = useState<string>()
  const queue = useRef<ChatEvent[]>([])
  const scheduled = useRef(false)

  useEffect(() => {
    setChat(emptyChat)
    setFailure(undefined)
    queue.current = []
    let alive = true
    const flush = () => {
      scheduled.current = false
      const events = queue.current
      queue.current = []
      if (alive && events.length > 0) setChat((state) => events.reduce((acc, event) => reduceChat(acc, event), state))
    }
    const stop = engine.chats.subscribe(
      chatId,
      (event) => {
        queue.current.push(event)
        if (!scheduled.current) {
          scheduled.current = true
          nextFrame(flush)
        }
      },
      (error) => alive && setFailure(error.message)
    )
    return () => {
      alive = false
      stop()
    }
  }, [chatId])

  const edit = useCallback((change: (state: ChatState) => ChatState) => setChat(change), [])
  return { chat, failure, edit }
}
