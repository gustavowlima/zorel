// The chat screen (route "chat/:chatId"): the transcript side of a chat, ported from the GPUI client's screens/chat*.rs.
import { Navigate, useParams, useSearchParams } from "react-router"
import { paths } from "../../shell/navigation"
import { useShell } from "../../shell/store"
import "./chat.css"
import { ChatScreen } from "./chat-screen"

export default function Chat() {
  const { chatId } = useParams()
  const { desk } = useShell()
  const [params] = useSearchParams()
  // The chat an agent answers a customer from opens as that conversation, wherever the link was; its panel links to the agent's own side.
  const conversation = chatId && !params.has("work") ? desk.conversationOf.get(chatId) : undefined
  if (conversation) return <Navigate to={paths.desk(conversation)} replace />
  // A new chat starts clean: nothing of the last one stays (its state, its open rows, its queue).
  return chatId ? <ChatScreen key={chatId} chatId={chatId} /> : null
}
