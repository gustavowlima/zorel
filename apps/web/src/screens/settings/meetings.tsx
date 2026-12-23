import { t } from "@zorel/i18n"
import { meetingNotesModel } from "@zorel/client"
import type { MeetingSpeechModelId } from "@zorel/client"
import { Download, Trash } from "@zorel/icons"
import { Button, Dialog, DialogActions, DialogForm, Field, ProgressMeter, Select, SettingRow, SettingsGroup, Skeleton, Switch } from "@zorel/ui"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
import { defineMessages } from "../../state/messages"
import { useResource } from "../../state/resource"
import { mm } from "../agenda/meeting-bot-messages"
import { MeetingAccountDialog, meetingAccountText } from "../browser/meeting-account-dialog"
import { defaultChoice, ModelPicker } from "../chat/model-picker"
import { ActionToast, type ActionFeedback } from "../toast"
import { Failed } from "../../components/loaded"
import { SetStack } from "./parts"

export const meetingsText = defineMessages({
  en: {
    title: "Meetings",
    enable: "Enable meeting bot",
    enableHint: "Allow people on this server to send Zorel Notes to Google Meet. The speech model downloads on first use.",
    administrator: "A server administrator manages this setting.",
    browser: "Browser",
    account: "Zorel Notes account",
    accountDisconnected: "Google sign-in for the bot in meetings.",
    accountConnected: "Google account connected.",
    browserHint: "Checks that the browser can start with isolation. Zorel downloads Chromium if a supported browser is missing.",
    check: "Check browser",
    checking: "Checking browser…",
    ready: "Browser ready",
    saveFailed: "Couldn't save the meeting bot setting.",
    checkFailed: "Couldn't check the meeting bot browser.",
    models: "Models",
    speech: "Transcription model",
    speechHint: "Runs on this server: the audio never leaves it. Choose one, download it, and delete the ones you don't use.",
    "model.parakeet-v3": "Parakeet v3",
    "model.parakeet-v3.hint": "Best accuracy. 25 languages, including Portuguese and English.",
    "model.parakeet-v3.needs": "Needs about 1.5 GB of memory. Keeps up with the call on 2 CPU cores.",
    "model.whisper-turbo": "Whisper Turbo",
    "model.whisper-turbo.hint": "Whisper's most accurate model, multilingual. A 1 GB download, and slower than Parakeet on a CPU.",
    "model.whisper-turbo.needs": "Needs about 3 GB of memory. On 2 CPU cores it may fall behind a long call: better with 4 or more.",
    "model.whisper-small": "Whisper Small",
    "model.whisper-small.hint": "A middle step: more accurate than Base, lighter than Turbo. Multilingual.",
    "model.whisper-small.needs": "Needs about 1 GB of memory. Keeps up with the call on 2 CPU cores.",
    "model.whisper-base": "Whisper Base",
    "model.whisper-base.hint": "Smaller and faster, for modest machines. Multilingual, less accurate.",
    "model.whisper-base.needs": "Needs about 0.5 GB of memory. Fast on any machine.",
    "model.openrouter": "OpenRouter (cloud)",
    "model.openrouter.hint": "No download and fast, but each piece of meeting audio is sent to OpenRouter to be transcribed. It uses your OpenRouter key.",
    "model.openrouter.needs": "Uses no memory here: it needs the internet.",
    cloud: "Cloud",
    needModel: "Choose a model to transcribe with.",
    openRouterModel: "OpenRouter model",
    openRouterModelHint: "The model that listens to the audio and writes the text. Only models that accept audio are listed.",
    pickModel: "Choose a model",
    recommended: "Recommended",
    useRecommended: "Use the recommended",
    audioPrice: "US$ {price} per million audio tokens",
    modelGone: "This model is no longer in OpenRouter's catalog. Choose another.",
    modelsFailed: "Couldn't load OpenRouter's models.",
    setupOpenRouter: "Set up OpenRouter",
    openRouterTitle: "Connect OpenRouter",
    openRouterHint: "The key is kept in the system keychain and also serves the chat and the agents. Meeting audio is sent to OpenRouter only while this option is chosen.",
    noKey: "Add your OpenRouter key in Settings first.",
    size: "{size} MB",
    download: "Download",
    retry: "Try again",
    downloading: "Downloading {percent}%",
    installed: "Downloaded",
    cloudReady: "Ready",
    missing: "Not downloaded",
    remove: "Delete",
    downloadFailed: "The download failed. Check the connection and try again.",
    downloadStarted: "Download started.",
    removed: "Model deleted.",
    removeFailed: "Couldn't delete the model.",
    modelFailed: "Couldn't change the model.",
    summary: "Summary model",
    summaryHint: "The AI model that writes the notes and points when a meeting ends, and that Revise with AI starts with. The transcript is sent to it. Automatic uses the first one available (Claude Sonnet, then Codex). You can still pick another there.",
    summaryAuto: "Automatic",
    summaryAutoHint: "The first available: Claude Sonnet, then Codex",
    autoNotes: "Write notes when the meeting ends",
    autoNotesHint: "A model reads the transcript and writes the notes and the points (decisions, actions, questions, risks). Off: you generate them from the meeting page."
  },
  "pt-BR": {
    title: "Reuniões",
    enable: "Ativar bot de reuniões",
    enableHint: "Permite que as pessoas deste servidor enviem o Zorel Notes ao Google Meet. O modelo de voz é baixado no primeiro uso.",
    administrator: "Um administrador do servidor gerencia esta configuração.",
    browser: "Navegador",
    account: "Conta do Zorel Notes",
    accountDisconnected: "Login do Google usado pelo bot nas reuniões.",
    accountConnected: "Conta Google conectada.",
    browserHint: "Verifica se o navegador consegue iniciar com isolamento. O Zorel baixa o Chromium se faltar um navegador compatível.",
    check: "Verificar navegador",
    checking: "Verificando navegador…",
    ready: "Navegador pronto",
    saveFailed: "Não foi possível salvar a configuração do bot.",
    checkFailed: "Não foi possível verificar o navegador do bot.",
    models: "Modelos",
    speech: "Modelo de transcrição",
    speechHint: "Roda neste servidor: o áudio não sai dele. Escolha um, baixe e exclua os que não usa.",
    "model.parakeet-v3": "Parakeet v3",
    "model.parakeet-v3.hint": "Maior precisão. 25 idiomas, incluindo português e inglês.",
    "model.parakeet-v3.needs": "Usa cerca de 1,5 GB de memória. Acompanha a chamada com 2 núcleos de CPU.",
    "model.whisper-turbo": "Whisper Turbo",
    "model.whisper-turbo.hint": "O modelo mais preciso do Whisper, multilíngue. Download de 1 GB e mais lento que o Parakeet na CPU.",
    "model.whisper-turbo.needs": "Usa cerca de 3 GB de memória. Com 2 núcleos pode ficar atrás numa chamada longa: melhor com 4 ou mais.",
    "model.whisper-small": "Whisper Small",
    "model.whisper-small.hint": "Um meio-termo: mais preciso que o Base e mais leve que o Turbo. Multilíngue.",
    "model.whisper-small.needs": "Usa cerca de 1 GB de memória. Acompanha a chamada com 2 núcleos de CPU.",
    "model.whisper-base": "Whisper Base",
    "model.whisper-base.hint": "Menor e mais rápido, para máquinas modestas. Multilíngue, menos preciso.",
    "model.whisper-base.needs": "Usa cerca de 0,5 GB de memória. Rápido em qualquer máquina.",
    "model.openrouter": "OpenRouter (nuvem)",
    "model.openrouter.hint": "Sem download e rápido, mas cada trecho de áudio da reunião é enviado ao OpenRouter para ser transcrito. Usa a sua chave do OpenRouter.",
    "model.openrouter.needs": "Não usa memória aqui: precisa de internet.",
    cloud: "Nuvem",
    needModel: "Escolha um modelo para transcrever.",
    openRouterModel: "Modelo no OpenRouter",
    openRouterModelHint: "O modelo que ouve o áudio e escreve o texto. Só aparecem modelos que aceitam áudio.",
    pickModel: "Escolha um modelo",
    recommended: "Recomendado",
    useRecommended: "Usar o recomendado",
    audioPrice: "US$ {price} por milhão de tokens de áudio",
    modelGone: "Este modelo não está mais no catálogo do OpenRouter. Escolha outro.",
    modelsFailed: "Não foi possível carregar os modelos do OpenRouter.",
    setupOpenRouter: "Configurar OpenRouter",
    openRouterTitle: "Conectar o OpenRouter",
    openRouterHint: "A chave fica no chaveiro do sistema e também serve ao chat e aos agentes. O áudio das reuniões só é enviado ao OpenRouter enquanto esta opção estiver escolhida.",
    noKey: "Adicione antes a sua chave do OpenRouter nas Configurações.",
    size: "{size} MB",
    download: "Baixar",
    retry: "Tentar de novo",
    downloading: "Baixando {percent}%",
    installed: "Baixado",
    cloudReady: "Pronto",
    missing: "Não baixado",
    remove: "Excluir",
    downloadFailed: "O download falhou. Verifique a conexão e tente de novo.",
    downloadStarted: "Download iniciado.",
    removed: "Modelo excluído.",
    removeFailed: "Não foi possível excluir o modelo.",
    modelFailed: "Não foi possível trocar o modelo.",
    summary: "Modelo de resumo",
    summaryHint: "O modelo de IA que escreve as notas e os pontos quando a reunião termina, e com que a revisão com IA começa. A transcrição é enviada a ele. Automático usa o primeiro disponível (Claude Sonnet, depois Codex). Você ainda pode escolher outro lá.",
    summaryAuto: "Automático",
    summaryAutoHint: "O primeiro disponível: Claude Sonnet, depois Codex",
    autoNotes: "Escrever as notas ao fim da reunião",
    autoNotesHint: "Um modelo lê a transcrição e escreve as notas e os pontos (decisões, ações, perguntas, riscos). Desligado: você gera pela página da reunião."
  }
})

type Settings = Awaited<ReturnType<typeof engine.meetings.settings>>

/** The OpenRouter key, asked where it is needed: the same key and call as Providers, in a dialog. */
function OpenRouterKeyDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState("")
  const [error, setError] = useState<string>()
  const submit = async () => {
    setError(undefined)
    try {
      await engine.settings.setKey("OPENROUTER_API_KEY", value.trim())
      onSaved()
    } catch {
      setError(t("keys.saveFailed"))
    }
  }
  return (
    <Dialog title={meetingsText("openRouterTitle")} isOpen onClose={onClose} size="sm">
      <DialogForm onSubmit={(event) => { event.preventDefault(); if (value.trim()) void submit() }}>
        <Field label={t("providers.pasteKey", { name: "OpenRouter" })} description={meetingsText("openRouterHint")} type="password" autoComplete="off"
          placeholder={t("keys.paste")} value={value} onChange={setValue} autoFocus validationBehavior="aria" {...(error !== undefined && { error })} />
        <DialogActions>
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={!value.trim()}>{t("common.save")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

type Change = (run: () => Promise<unknown>, message?: string, failure?: "modelFailed" | "removeFailed" | "downloadFailed") => Promise<void>

/** The transcription model: a selector, and beside it what the chosen one needs (download, its progress, or delete). */
function SpeechModelRow({ settings, onChange }: { settings: Settings; onChange: Change }) {
  const [keyDialog, setKeyDialog] = useState(false)
  const models = settings.speechModels ?? []
  const chosen = models.find((model) => model.id === settings.speechModel) ?? models[0]
  if (!chosen) return null
  const id = chosen.id as MeetingSpeechModelId
  const name = meetingsText(`model.${id}`)
  const percent = Math.round((chosen.progress ?? 0) * 100)
  const options = models.map((model) => ({
    id: model.id,
    label: meetingsText(`model.${model.id}`),
    hint: model.cloud
      ? `${meetingsText("cloud")} · ${meetingsText(!model.installed ? "noKey" : settings.openRouterModel ? "cloudReady" : "needModel")}`
      : `${meetingsText("size", { size: model.sizeMb })} · ${meetingsText(model.installed ? "installed" : "missing")}`
  }))
  const noKey = chosen.cloud && !chosen.installed
  const failed = (chosen.failed && !chosen.installed) || noKey
  return (
    <>
    <SettingRow title={meetingsText("speech")} tone={failed ? "warning" : undefined}
      hint={noKey ? meetingsText("noKey") : failed ? meetingsText("downloadFailed") : `${meetingsText(`model.${id}.hint`)} ${meetingsText(`model.${id}.needs`)} ${meetingsText("speechHint")}`}
      control={
        <>
          <Select size="sm" label={meetingsText("speech")} value={chosen.id} options={options}
            onChange={(next) => {
              void onChange(() => engine.meetings.setSpeechModel(next as MeetingSpeechModelId))
              if (models.find((model) => model.id === next)?.cloud && !models.find((model) => model.id === next)?.installed) setKeyDialog(true)
            }} />
          {chosen.cloud ? (noKey ? <Button size="sm" variant="primary" onPress={() => setKeyDialog(true)}>{meetingsText("setupOpenRouter")}</Button> : null) : chosen.downloading ? (
            <div className="flex w-40 items-center gap-2">
              <ProgressMeter kind="share" share={chosen.progress ?? 0} label={meetingsText("downloading", { percent })} />
              <span className="text-small text-fg-muted tabular-nums" role="status">{percent}%</span>
            </div>
          ) : chosen.installed ? (
            <Button size="sm" aria-label={`${meetingsText("remove")} ${name}`} onPress={() => void onChange(() => engine.meetings.removeSpeechModel(id), meetingsText("removed"), "removeFailed")}>
              <Trash size={16} aria-hidden />{meetingsText("remove")}
            </Button>
          ) : (
            <Button size="sm" variant="primary" aria-label={`${meetingsText("download")} ${name}`} onPress={() => void onChange(() => engine.meetings.downloadSpeechModel(id), meetingsText("downloadStarted"), "downloadFailed")}>
              <Download size={16} aria-hidden />{meetingsText(chosen.failed ? "retry" : "download")}
            </Button>
          )}
          {keyDialog && <OpenRouterKeyDialog onClose={() => setKeyDialog(false)} onSaved={() => { setKeyDialog(false); void onChange(async () => undefined) }} />}
        </>
      } />
    {chosen.cloud && chosen.installed && <OpenRouterModelRow value={settings.openRouterModel ?? null} onChange={onChange} />}
    </>
  )
}

/** The OpenRouter model that transcribes: a selector over the catalog's models that take audio. The recommended one is offered, never assumed. */
function OpenRouterModelRow({ value, onChange }: { value: string | null; onChange: Change }) {
  const { state, reload } = useResource(() => engine.meetings.openRouterAudioModels())
  const models = state.kind === "ready" ? state.data : []
  const recommended = models.find((model) => model.recommended)
  const gone = state.kind === "ready" && value !== null && !models.some((model) => model.id === value)
  const options = models.map((model) => ({
    id: model.id,
    label: model.name,
    hint: [model.recommended ? meetingsText("recommended") : null, model.audioPrice === null ? null : meetingsText("audioPrice", { price: model.audioPrice.toFixed(2) })].filter(Boolean).join(" · ") || undefined
  }))
  const pick = (id: string) => void onChange(() => engine.meetings.setOpenRouterModel(id))
  return (
    <SettingRow title={meetingsText("openRouterModel")} tone={gone || value === null || state.kind === "failed" ? "warning" : undefined}
      hint={state.kind === "failed" ? meetingsText("modelsFailed") : gone ? meetingsText("modelGone") : value === null ? meetingsText("needModel") : meetingsText("openRouterModelHint")}
      control={state.kind === "failed" ? (
        <Button size="sm" onPress={reload}>{t("common.retry")}</Button>
      ) : state.kind === "ready" ? (
        <>
          <Select size="sm" label={meetingsText("openRouterModel")} value={gone ? null : value} options={options} placeholder={meetingsText("pickModel")} onChange={pick} />
          {value === null && recommended && <Button size="sm" variant="primary" onPress={() => pick(recommended.id)}>{meetingsText("useRecommended")}</Button>}
        </>
      ) : null} />
  )
}

/** The model Revise with AI starts with: the app's model picker, with each account's usage, narrowed to the models notes can use. */
function SummaryModelRow({ summaryModel, onChange }: { summaryModel: string | null; onChange: Change }) {
  return (
    <SettingRow title={meetingsText("summary")} hint={meetingsText("summaryHint")} control={
      <>
        <ModelPicker value={{ ...defaultChoice(), model: summaryModel ?? "", pinned: summaryModel !== null }} automatic automaticHint={meetingsText("summaryAutoHint")} showEffort={false} above={false}
          accept={(model) => model.available && meetingNotesModel(model) && !model.id.endsWith("…")}
          onChange={(choice) => void onChange(() => engine.meetings.setSummaryModel(choice.pinned ? choice.model : null))} />
      </>
    } />
  )
}

export default function MeetingSettings() {
  const { state, reload, setData } = useResource<Settings>(() => engine.meetings.settings(), ["agenda"])
  const [signIn, setSignIn] = useState(false)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [feedback, setFeedback] = useState<ActionFeedback>()
  const dismissFeedback = useCallback(() => setFeedback(undefined), [])
  const settings = state.kind === "ready" ? state.data : undefined

  const save = async (enabled: boolean) => {
    setSaving(true)
    dismissFeedback()
    try {
      setData(await engine.meetings.setEnabled(enabled))
    } catch {
      setFeedback({ message: meetingsText("saveFailed"), tone: "error" })
    } finally {
      setSaving(false)
    }
  }

  // While a model downloads, ask the server for its progress every second.
  const downloading = settings?.speechModels?.some((model) => model.downloading) ?? false
  useEffect(() => {
    if (!downloading) return
    const timer = setInterval(() => { void engine.meetings.settings().then(setData, () => undefined) }, 1000)
    return () => clearInterval(timer)
  }, [downloading, setData])

  const change = async (run: () => Promise<unknown>, message?: string, failure: "modelFailed" | "removeFailed" | "downloadFailed" = "modelFailed") => {
    dismissFeedback()
    try {
      await run()
      setData(await engine.meetings.settings())
      if (message) setFeedback({ message })
    } catch {
      setFeedback({ message: meetingsText(failure), tone: "error" })
    }
  }

  const check = async () => {
    setChecking(true)
    dismissFeedback()
    try {
      const { status } = await engine.meetings.checkBrowser()
      setFeedback(status === "ready" ? { message: meetingsText("ready") } : { message: mm(status), tone: "error" })
    } catch {
      setFeedback({ message: meetingsText("checkFailed"), tone: "error" })
    } finally {
      setChecking(false)
    }
  }

  if (!settings) {
    return state.kind === "failed" ? <Failed onRetry={reload} text={t("common.loadFailed")} /> : <Skeleton rows={4} label={t("common.loading")} />
  }

  return (
    <SetStack>
      <SettingsGroup title={mm("title")}>
        <SettingRow title={meetingsText("enable")} hint={meetingsText(settings.canEdit ? "enableHint" : "administrator")} control={
          <Switch aria-label={meetingsText("enable")} isSelected={settings.enabled} isDisabled={!settings.canEdit || saving} onChange={(value) => void save(value)}>{null}</Switch>
        } />
        {settings.accountConfigured !== undefined && (
          <SettingRow title={meetingsText("account")} hint={settings.accountNeedsSignIn ? meetingAccountText("sessionNeedsSignIn") : meetingsText(settings.accountConfigured ? "accountConnected" : "accountDisconnected")} control={
            <Button size="sm" onPress={() => setSignIn(true)}>{meetingAccountText(settings.accountConfigured || settings.accountNeedsSignIn ? "reauthenticate" : "authenticate")}</Button>
          } />
        )}
        {settings.canEdit && <SettingRow title={meetingsText("browser")} hint={meetingsText("browserHint")} control={
          <Button size="sm" isDisabled={checking} onPress={() => void check()}>{meetingsText(checking ? "checking" : "check")}</Button>
        } />}
      </SettingsGroup>
      {settings.canEdit && settings.speechModels && (
        <SettingsGroup title={meetingsText("models")}>
          <SpeechModelRow settings={settings} onChange={change} />
          <SummaryModelRow summaryModel={settings.summaryModel ?? null} onChange={change} />
          <SettingRow title={meetingsText("autoNotes")} hint={meetingsText("autoNotesHint")} control={
            <Switch aria-label={meetingsText("autoNotes")} isSelected={settings.autoNotes ?? true} onChange={(value) => void change(() => engine.meetings.setAutoNotes(value))}>{null}</Switch>
          } />
        </SettingsGroup>
      )}
      {signIn && <MeetingAccountDialog onClose={() => setSignIn(false)} onSaved={(verified) => {
        setSignIn(false)
        setData({ ...settings, accountConfigured: true, accountNeedsSignIn: false })
        setFeedback({ message: meetingAccountText(verified ? "connected" : "sessionSavedUnverified") })
      }} />}
      {feedback && <ActionToast feedback={feedback} onClose={dismissFeedback} />}
    </SetStack>
  )
}
