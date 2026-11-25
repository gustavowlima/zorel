// A meeting (spec 031 A9): a full page with back. Time, the call's link with Entrar, and the people with their answers.
// It shows the item the Agenda opened it with (agenda.ts keeps it by id); without one (the app restarted) it says so.
import { formatTime, type MessageKey, t } from "@zorel/i18n"
import { useLocalSearchParams } from "expo-router"
import { StyleSheet } from "react-native"
import { formatDay, openedItem } from "../../agenda.ts"
import { PlaceGate } from "../../chats.tsx"
import { BackTop } from "../../nav.tsx"
import { openLink } from "../../open-link.ts"
import { PlaceScreen, PlaceScroll } from "../../place-scroll.tsx"
import { Button } from "../../ui-buttons.tsx"
import { Empty } from "../../ui-feedback.tsx"
import { Card, Row, Section } from "../../ui-lists.tsx"
import { T } from "../../ui-text.tsx"

export default function Meeting() {
  return (
    <PlaceGate>
      <Page />
    </PlaceGate>
  )
}

// A person's answer in words; none for an answer the catalog doesn't know.
const answerOf = (a: string | undefined) => {
  if (!a) return undefined
  const key = `mobile.agenda.answer.${a}` as MessageKey
  const text = t(key)
  return text === key ? undefined : text
}

function Page() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const item = openedItem(id)
  const link = item?.link
  const when = item ? `${formatDay(item.start, { weekday: "long", day: "numeric", month: "long" })} · ${formatTime(item.start, item.start)} – ${formatTime(item.end, item.end)}` : undefined
  return (
    <PlaceScreen>
      <BackTop place={t("mobile.agenda.title")} title={item?.title ?? t("mobile.agenda.meeting")} sub={when} />
      <PlaceScroll>
        {!item ? (
          <Empty title={t("mobile.agenda.notFound")} />
        ) : (
          <>
            {link ? (
              <>
                <Button label={t("mobile.agenda.join")} onPress={() => void openLink(link)} />
                <T kind="small" tone="dim" numberOfLines={1} style={styles.link}>
                  {link}
                </T>
              </>
            ) : null}
            {item.people?.length ? (
              <>
                <Section title={t("mobile.agenda.people")} count={item.people.length} />
                <Card divided>
                  {item.people.map((p) => (
                    <Row key={p.email} title={p.name ?? p.email} sub={p.name ? p.email : undefined} time={answerOf(p.answer)} />
                  ))}
                </Card>
              </>
            ) : null}
          </>
        )}
      </PlaceScroll>
    </PlaceScreen>
  )
}

const styles = StyleSheet.create({ link: { textAlign: "center" } })
