import type { Chat } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { EFFORTS, entries, entryOf, modelName, noteOf, pick, providerTakesEffort, triggerLabel, validId, type ModelChoice } from "@zorel/ui/model-picker"
import { useState } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import { ConfirmAct } from "./confirm"
import { useLink } from "./link"
import { listAccounts, listModels, setChatModel } from "./server"
import { margin, space } from "./theme"
import { Button } from "./ui-buttons"
import { Field } from "./ui-controls"
import { Notice, Sheet, SkeletonRows } from "./ui-feedback"
import { Card, Row, Section } from "./ui-lists"
import { useLoad } from "./use-load"
import { modelPatch } from "./view"

export function ModelPicker({ chat, onChange, onSaving }: { chat: Chat; onChange: (chat: Chat) => void; onSaving: (saving: boolean) => void }) {
  const { device, report } = useLink()
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState(false)
  const [query, setQuery] = useState("")
  const [provider, setProvider] = useState<string>()
  const [effort, setEffort] = useState(chat.effort)
  const [busy, setBusy] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [signing, setSigning] = useState<ModelChoice | undefined>(undefined) // another account: asks the phone's lock
  const catalog = useLoad(async (d) => {
    const [models, accounts] = await Promise.all([listModels(d), listAccounts(d)])
    return { models, accounts }
  }, [])
  const { models = [], accounts = [] } = catalog.data ?? {}
  const value: ModelChoice = { model: chat.model, accountId: chat.accountId, pinned: chat.modelPinned, effort: chat.effort }
  const options = entries(accounts, models)
  const current = options[entryOf(options, value) ?? -1]
  const entry = options.find((option) => option.key === provider)
  const typed = query.trim()
  const searching = typed.length > 0
  const label = triggerLabel(value, true, accounts, models)
  const choose = async (choice: ModelChoice) => {
    if (!device || busy) return
    const patch = modelPatch(chat, choice)
    if ("accountId" in patch) {
      setOpen(false)
      setSigning(choice)
      return
    }
    setBusy(true)
    onSaving(true)
    setSaveFailed(false)
    try {
      onChange(await setChatModel(device, chat.id, patch))
      setOpen(false)
    } catch (error) {
      report(error)
      setSaveFailed(true)
    } finally {
      setBusy(false)
      onSaving(false)
    }
  }
  return (
    <>
      <Button label={label} variant="secondary" compact onPress={() => {
        setCustom(value.pinned)
        setQuery("")
        setProvider(current?.key)
        setEffort(value.effort)
        setSaveFailed(false)
        setOpen(true)
        catalog.reload()
      }} />
      <Sheet open={open} onClose={() => !busy && setOpen(false)} title={t("model.choose")} closeLabel={t("mobile.cancel")}>
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          {saveFailed && <Notice tone="danger" text={t("mobile.model.saveFailed")} />}
          <Card divided inset={margin.card}>
            <Row title={t("model.automatic")} sub={t("model.automaticHint")} selected={!value.pinned} onPress={() => void choose({ ...value, pinned: false })} />
            <Row title={t("model.customMode")} sub={value.pinned ? label : t("model.customModeHint")} selected={value.pinned} onPress={() => setCustom(!custom)} />
          </Card>
          {custom && (
            <View style={styles.content}>
              <Field label={t("model.search")} value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} />
              {catalog.failed ? <Notice tone="danger" text={t("common.loadFailed")} action={{ label: t("common.retry"), onPress: catalog.reload }} /> : !catalog.data && <SkeletonRows count={2} label={t("mobile.recent.loading")} />}
              {!searching && <Card divided>
                {options.map((option) => <Row key={option.key} title={option.label} sub={option.account?.identity ?? undefined} selected={option.key === provider} onPress={() => setProvider(option.key)} />)}
              </Card>}
              {entry && !searching && providerTakesEffort(entry.provider) && <>
                <Section title={t("model.effort")} />
                <Card divided>
                  {EFFORTS.map((level) => <Row key={level} title={t(`model.effortLevel.${level}`)} selected={(effort ?? "default") === level} onPress={() => setEffort(level === "default" ? null : level)} />)}
                </Card>
              </>}
              <Card divided>
                {(searching ? options : entry ? [entry] : []).flatMap((option) => option.available || option.account?.limitedUntil != null ? option.models.filter((model) => !searching || `${option.label} ${model} ${modelName(`${option.provider}/${model}`, models)}`.toLowerCase().includes(typed.toLowerCase())).map((model) => {
                  const choice = pick(option, model, { ...value, effort })
                  return <Row key={`${option.key}/${model}`} title={modelName(choice.model, models)} sub={searching ? option.label : noteOf(choice.model, models)} selected={value.pinned && current?.key === option.key && value.model === choice.model} onPress={() => void choose(choice)} />
                }) : [])}
                {entry && !searching && !entry.available && entry.account?.limitedUntil == null && <Row title={t(entry.kind === "subscription" ? "model.signedOut" : "model.unavailable")} />}
                {validId(typed) && <Row title={typed} sub={t("model.customHint")} onPress={() => void choose({ model: typed, pinned: true, accountId: null, effort: null })} />}
              </Card>
            </View>
          )}
        </ScrollView>
      </Sheet>
      <ConfirmAct
        open={signing !== undefined}
        title={t("mobile.model.accountTitle")}
        consequence={signing ? t("mobile.model.accountBody", { model: triggerLabel(signing, true, accounts, models) }) : ""}
        verb={t("mobile.model.accountVerb")}
        onConfirm={async (c) => {
          if (device && signing) onChange(await setChatModel(device, chat.id, modelPatch(chat, signing), c))
        }}
        onClose={() => setSigning(undefined)}
      />
    </>
  )
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 480 },
  content: { paddingHorizontal: margin.list, paddingTop: space.m, gap: space.s }
})
