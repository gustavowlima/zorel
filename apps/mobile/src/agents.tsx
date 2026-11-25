// Agentes on the phone (frame 10): who is working now (the ring grows from the centre, the line names what they are on,
// amber when they wait for you) and the rest of the team in their hue. A working row opens that conversation; a
// teammate's row starts a conversation with them; "New agent" asks Zorel's own builder in a conversation.
import { type Agent, isTeammate } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { formatAge, t } from "@zorel/i18n"
import { router } from "expo-router"
import { useState } from "react"
import { useChats, PlaceGate } from "./chats.tsx"
import { Face, toneOf } from "./face.tsx"
import { Chevron, Plus } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { PlaceTop } from "./nav.tsx"
import { PlaceScreen, PlaceScroll } from "./place-scroll.tsx"
import { createChat } from "./server.ts"
import { color, face, space } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Empty, Notice } from "./ui-feedback.tsx"
import { Card, Row, Section } from "./ui-lists.tsx"
import { T } from "./ui-text.tsx"

// The text column after a 34 face: the row's padding, the face and the gap.
const INSET = space.l + face.l + space.m

// Opens a conversation with Back saying Agentes.
const open = (id: string, first?: string) => router.push({ pathname: "/chat/[id]", params: first === undefined ? { id, from: "agents" } : { id, from: "agents", first } })

export default function AgentsScreen() {
  return (
    <PlaceGate>
      <AgentList />
    </PlaceGate>
  )
}

// Each agent at work, once: the chat it waits in wins over one it runs in.
function atWork(statuses: Readonly<Record<string, ChatStatus>>): ReadonlyMap<string, ChatStatus> {
  const map = new Map<string, ChatStatus>()
  for (const s of Object.values(statuses)) {
    if (s.state !== "running" && s.state !== "waiting") continue
    for (const id of s.agentIds?.length ? s.agentIds : s.agentId ? [s.agentId] : []) {
      if (map.get(id)?.state !== "waiting") map.set(id, s)
    }
  }
  return map
}

function AgentList() {
  const { device, agents, statuses, report } = useLink()
  const { chats } = useChats()
  const [starting, setStarting] = useState<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const team = agents.filter(isTeammate)
  const working = atWork(statuses)
  const busy = team.filter((a) => working.has(a.id))
  const rest = team.filter((a) => !working.has(a.id))
  const builder = agents.find((a) => a.builtin === "zorel" && !a.archivedAt)
  const lastAt = (a: Agent) => Math.max(0, ...(chats ?? []).filter((c) => c.agentIds.includes(a.id)).map((c) => c.lastAt ?? 0))
  const chatTitle = (id: string) => chats?.find((c) => c.id === id)?.title
  // Talking to an agent starts its conversation, as the box on Recentes does, and opens it.
  const start = (agent: Agent, first?: string) => {
    if (!device || starting) return
    setStarting(agent.id)
    setFailed(false)
    createChat(device, agent).then(
      (chat) => {
        setStarting(undefined)
        open(chat.id, first)
      },
      (e: unknown) => {
        setStarting(undefined)
        setFailed(true)
        report(e)
      }
    )
  }
  const chevron = <Chevron direction="right" size={14} color={color.dim} />
  return (
    <PlaceScreen>
      <PlaceTop title={t("mobile.agents.title")} place="agents" />
      {failed ? <Notice tone="danger" text={t("mobile.agents.failed")} /> : null}
      {team.length === 0 && !builder ? (
        <Empty title={t("mobile.agents.emptyTitle")} body={t("mobile.agents.emptyBody")} />
      ) : (
        <PlaceScroll>
          {busy.length > 0 && (
            <>
              <Section title={t("mobile.agents.working")} count={busy.length} />
              <Card divided inset={INSET}>
                {busy.map((a) => {
                  const s = working.get(a.id)!
                  const waits = s.state === "waiting"
                  return (
                    <Row
                      key={a.id}
                      title={a.name}
                      strong
                      sub={s.label || chatTitle(s.chatId)}
                      subTone="secondary"
                      lead={<Face tone={toneOf(a, agents)} size={face.l} state={waits ? "waiting" : "working"} />}
                      trailing={
                        <>
                          {waits ? (
                            <T kind="small" tone="warning">
                              {t("mobile.agents.waiting")}
                            </T>
                          ) : null}
                          {chevron}
                        </>
                      }
                      onPress={() => open(s.chatId)}
                    />
                  )
                })}
              </Card>
            </>
          )}
          {rest.length > 0 && (
            <>
              <Section title={t("mobile.agents.team")} count={rest.length} />
              <Card divided inset={INSET}>
                {rest.map((a) => {
                  const at = lastAt(a)
                  return (
                    <Row
                      key={a.id}
                      title={a.name}
                      strong
                      sub={a.description || a.title}
                      lead={<Face tone={toneOf(a, agents)} size={face.l} />}
                      trailing={
                        <>
                          <T kind="small" tone="muted">
                            {at ? formatAge(at) : ""}
                          </T>
                          {chevron}
                        </>
                      }
                      label={t("mobile.agents.talkWith", { name: a.name })}
                      onPress={() => start(a)}
                    />
                  )
                })}
              </Card>
            </>
          )}
          {builder && (
            <Button
              label={t("mobile.agents.new")}
              hint={t("mobile.agents.newHint")}
              variant="secondary"
              icon={<Plus size={16} />}
              busy={starting === builder.id}
              onPress={() => start(builder, t("mobile.agents.newPrompt"))}
            />
          )}
        </PlaceScroll>
      )}
    </PlaceScreen>
  )
}
