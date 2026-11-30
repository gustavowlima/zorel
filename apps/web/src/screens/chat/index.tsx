// The chat screen (route "chat/:chatId"): the transcript side of a chat, ported from the GPUI client's screens/chat*.rs.
import { useParams } from "react-router"
import "./chat.css"
import { ChatScreen } from "./chat-screen"

export default function Chat() {
  const { chatId } = useParams()
  // A new chat starts clean: nothing of the last one stays (its state, its open rows, its queue).
  return chatId ? <ChatScreen key={chatId} chatId={chatId} /> : null
}
