// Connect this phone to the team (design spec §5.1, board 12): three ways in — the QR on the computer (main), an invite
// link, the code typed by hand (last) — then "All set" and what's worth knowing first. The phone's key is made here and
// only its public half is sent. Errors show at the top and outline the field at fault; a wrong format only after
// leaving the field. An invite link with the team's fingerprint (zorel://pair?url=…&code=…&fp=…) opens on "Join the
// {team} team". One without it (QA M2-1: anyone can write such a link, and the team name comes from that address)
// first shows the address large and asks before the phone contacts it. Every pairing without the fingerprint (that
// invite, or a code typed by hand: QA revision 5, P2) shows the safety words after joining, to compare with the
// computer's, and the phone is kept only if they match. The QR carries the fingerprint and checks it: no words there.
import { locale, t } from "@zorel/i18n"
import { installationId } from "../device-store.ts"
import { claimThroughRelay, relayBaseOf } from "../relay.ts"
import { CameraView, useCameraPermissions } from "expo-camera"
import { getRandomBytes } from "expo-crypto"
import { router, useLocalSearchParams } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { teamOf, useLink } from "../link.tsx"
import { Logo } from "../logo.tsx"
import { BubbleGlyph, Check, ClockGlyph, InboxGlyph } from "../icons.tsx"
import { BackButton, BackTop } from "../nav.tsx"
import { claim, type Device, newSecretKey, type Pairing, PairingError, type PairingErrorCode, pairingCode, parseInviteLink, parsePairing, serverInfo, serverOrigin } from "../pairing.ts"
import { needsWords, wordsFor } from "../pairing-words.ts"
import { httpCall, setSuggestionsSetting } from "../server.ts"
import { color, logoSize, margin, radius, size, space } from "../theme.ts"

// The scanner's square and its corner marks (frame 01).
const FINDER = 250
const CORNER_GAP = 22
const CORNER_W = 4
import { LockGlyph } from "../work-glyphs.tsx"
import { Button } from "../ui-buttons.tsx"
import { Field } from "../ui-controls.tsx"
import { Notice } from "../ui-feedback.tsx"
import { styles as ui } from "../ui-styles.ts"
import { MONO, T } from "../ui-text.tsx"

type Step = "welcome" | "manual" | "check" | "invite" | "connecting" | "words" | "done" | "suggest"
type Problem = PairingErrorCode | "not_zorel" | "words_differ"
const WAIT_S = 60

// Which field a refusal is about (its outline turns red).
const culprit = (p: Problem | undefined) => (p === "not_a_server" ? "address" : p === "code_invalid" || p === "too_many" ? "code" : p === "name_needed" ? "person" : undefined)
// A phone's id for a computer that pairs it through the relay: random, and unique enough for one computer's list.
const computerName = (d: Device) => (relayBaseOf(d.server) ? t("mobile.connect.doneComputer") : teamOf(d))
// What the computer shows about this phone: its model and system (never its location). expo-device is a native module, so
// a dev client built before it existed has none: then the claim goes without them, and the app still pairs.
function phoneFacts(): { model?: string | undefined; os?: string | undefined } {
  try {
    const device = require("expo-device") as typeof import("expo-device")
    return {
      model: device.modelName ?? device.deviceName ?? undefined,
      os: device.osName ? `${device.osName} ${device.osVersion ?? ""}`.trim() : undefined
    }
  } catch {
    return {}
  }
}
// The answer of the suggestions step goes to the computer, then Home opens either way.
async function answerSuggestions(device: Device, enabled: boolean) {
  try {
    await setSuggestionsSetting(device, enabled)
  } catch (e) {
    console.warn("zorel: saving the suggestions choice failed", e)
  }
  router.replace("/")
}
const newDeviceId = () => [...getRandomBytes(12)].map((b) => b.toString(16).padStart(2, "0")).join("")
const words = (p: Problem) => (p === "not_zorel" ? t("mobile.connect.notZorel") : p === "words_differ" ? t("mobile.connect.wordsDiffer") : t(`mobile.connect.error.${p}`))

export default function Connect() {
  const insets = useSafeAreaInsets()
  const { signIn } = useLink()
  const params = useLocalSearchParams<{ url?: string; code?: string; fp?: string }>()
  const [step, setStep] = useState<Step>("welcome")
  const [back, setBack] = useState<Step>("welcome") // where a refusal returns to
  const [inviteOnly, setInviteOnly] = useState(false) // "I got an invite": the name goes with the code
  const [address, setAddress] = useState("")
  const [code, setCode] = useState("")
  const [person, setPerson] = useState("")
  const [phone, setPhone] = useState(t("mobile.connect.defaultPhoneName"))
  const [touched, setTouched] = useState({ address: false, code: false })
  const [problem, setProblem] = useState<Problem | undefined>(undefined)
  const [pending, setPending] = useState<{ pairing: Pairing; team: string | undefined } | undefined>(undefined)
  const [done, setDone] = useState<Device | undefined>(undefined)
  const [checking, setChecking] = useState<Pairing | undefined>(undefined) // a link without fp, before any contact
  const [verify, setVerify] = useState<{ device: Device; words: ReadonlyArray<string>; invite: boolean } | undefined>(undefined)
  const [waitUntil, setWaitUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [permission, requestPermission] = useCameraPermissions()
  const scanned = useRef(false) // the scanner reports the same code many times a second

  // Too many tries: the button waits a minute, counting down.
  useEffect(() => {
    if (waitUntil <= now) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [waitUntil, now])
  const waitLeft = Math.max(0, Math.ceil((waitUntil - now) / 1000))

  const fail = (p: Problem, returnTo: Step) => {
    setProblem(p)
    if (p === "too_many") {
      setWaitUntil(Date.now() + WAIT_S * 1000)
      setNow(Date.now())
    }
    scanned.current = false
    setStep(returnTo)
  }

  const connect = async (p: Pairing, from: Step, name?: string) => {
    setProblem(undefined)
    setBack(from)
    setStep("connecting")
    try {
      // A wrong address says so before any code is spent; a team with no owner yet, or an invite, takes a name.
      // A computer on the sealed link (/s/<id>) claims the code through its relay path; a team server has its own API.
      const computer = relayBaseOf(p.url) !== undefined
      const info = computer ? undefined : await serverInfo(p.url, httpCall)
      if (info && (info.needsOwner || inviteOnly || from === "invite") && !name?.trim()) {
        setPending({ pairing: p, team: info.name })
        setStep("invite")
        return
      }
      const phoneName = phone.trim() || t("mobile.connect.defaultPhoneName")
      const secretKey = newSecretKey(getRandomBytes(48))
      const claimed = computer
        ? await claimThroughRelay(p.url, { code: p.code, name: phoneName, deviceId: newDeviceId(), secretKey, installationId: await installationId(), ...phoneFacts() })
        : await claim(p, phoneName, secretKey, httpCall, name, await installationId())
      const device: Device = { ...claimed, team: info?.name, person: name?.trim() || undefined }
      // Without the team's fingerprint (an invite without it, a code typed by hand): kept only once the person sees the
      // same words as the computer.
      if (needsWords(p)) {
        const safety = wordsFor(device.fingerprint, p.code, locale())
        if (!safety) throw new PairingError("wrong_server")
        setVerify({ device, words: safety, invite: from === "invite" || inviteOnly })
        setStep("words")
        return
      }
      await signIn(device)
      setDone(device)
      setStep("done")
    } catch (e) {
      if (!(e instanceof PairingError)) console.warn("zorel: connecting failed", e)
      const code = e instanceof PairingError ? e.code : "refused"
      if (code === "name_needed") {
        setPending({ pairing: p, team: undefined })
        setProblem(code)
        setStep("invite")
        return
      }
      fail(code, from)
    }
  }

  // Opened by an invite link: straight to "Join the {team} team".
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per link
  useEffect(() => {
    if (!params.url || !params.code) return
    const query = Object.entries(params)
      .filter(([, v]) => typeof v === "string")
      .map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`)
      .join("&")
    const p = parseInviteLink(`zorel://pair?${query}`)
    if (!p) return setProblem("code_invalid")
    if (!p.fp) {
      // Nothing is asked of that address until the person says it's the right one.
      setChecking(p)
      setStep("check")
      return
    }
    void connect(p, "invite")
  }, [params.url, params.code])

  const typed = () => {
    const url = serverOrigin(address)
    const c = pairingCode(code)
    setTouched({ address: true, code: true })
    if (!url || !c) return
    void connect({ url, code: c }, "manual", inviteOnly ? person : undefined)
  }
  const onScan = (text: string) => {
    if (scanned.current || step !== "welcome") return
    scanned.current = true
    const p = parsePairing(text)
    if (!p) return fail("not_zorel", "welcome")
    void connect(p, "welcome")
  }

  const addressError = touched.address && address.trim() && !serverOrigin(address) ? t("mobile.connect.addressInvalid") : culprit(problem) === "address" ? words(problem!) : undefined
  const codeError = touched.code && code.trim() && !pairingCode(code) ? t("mobile.connect.codeFormat") : culprit(problem) === "code" ? words(problem!) : undefined
  const mainLabel = waitLeft > 0 ? t("mobile.connect.wait", { count: waitLeft }) : problem === "unreachable" ? t("mobile.connect.retry") : t("mobile.connect.connect")
  const top = problem && step !== "connecting" ? <Notice tone="danger" text={words(problem)} /> : null
  const typeCode = (invite: boolean) => {
    setProblem(undefined)
    setInviteOnly(invite)
    setStep("manual")
  }

  // One screen per step. A step whose data is missing (an invite refused before any team answered, say) shows welcome.
  const screens: Record<Step, () => React.ReactNode> = {
    connecting: () => (
      <View style={[styles.screen, styles.middle]} accessibilityLiveRegion="polite">
        <Logo size={logoSize.connect} busy />
        <T kind="lead" tone="secondary" accessibilityRole="text">
          {t("mobile.connect.connecting")}
        </T>
      </View>
    ),

    done: () =>
      done && (
        <View style={[styles.screen, { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.l }]}>
          <ScrollView contentContainerStyle={styles.page}>
            <View style={styles.successBadge} accessibilityRole="image" accessibilityLabel={t("mobile.connect.doneTitleNoName")}>
              <Check size={26} color={color.success} />
            </View>
            <T kind="display" strong="semibold" accessibilityRole="header">
              {done.person ? t("mobile.connect.doneTitle", { name: done.person }) : t("mobile.connect.doneTitleNoName")}
            </T>
            <T kind="body" tone="secondary">
              {t("mobile.connect.doneBody", { team: computerName(done) })}
            </T>
            {/* The computer the phone now reaches: a status row, not the address. */}
            <View style={styles.summary}>
              <View style={styles.summaryDot} />
              <View style={ui.grow}>
                <T kind="lead" strong="medium">
                  {computerName(done)}
                </T>
                <T kind="small" tone="success">
                  {t("mobile.connect.connectedNow")}
                </T>
              </View>
            </View>
            {/* What's worth knowing first: only the places this version has (the browser's tip comes with it). */}
            <T kind="label" strong="semibold" tone="muted" style={styles.sectionLabel}>
              {t("mobile.connect.tipsHeading")}
            </T>
            {[
              { id: "ask" as const, icon: <BubbleGlyph size={18} color={color.accentText} /> },
              { id: "pending" as const, icon: <InboxGlyph size={18} color={color.warning} /> }
            ].map((tip) => (
              <View key={tip.id} style={styles.tip}>
                <View style={styles.tipTile}>{tip.icon}</View>
                <View style={ui.grow}>
                  <T kind="lead" strong="semibold">
                    {t(`mobile.connect.tips.${tip.id}Title`)}
                  </T>
                  <T kind="body" tone="muted">
                    {t(`mobile.connect.tips.${tip.id}Body`)}
                  </T>
                </View>
              </View>
            ))}
          </ScrollView>
          <View style={styles.footer}>
            <Button label={t("mobile.connect.start")} onPress={() => setStep("suggest")} />
          </View>
        </View>
      ),

    // Frame 18b: the last question after "All set". Both answers go to the computer and on to Home; a failed write is
    // only logged, because it can be changed later in Settings › Suggestions.
    suggest: () =>
      done && (
        <View style={[styles.screen, { paddingBottom: insets.bottom + space.l }]}>
          <BackTop place={t("mobile.connect.doneTitleNoName")} title={t("mobile.connect.suggestFirst")} sub={t("suggest.title")} onBack={() => setStep("done")} />
          <ScrollView contentContainerStyle={styles.page}>
            <T kind="display" strong="bold" accessibilityRole="header">
              {t("suggest.title")}
            </T>
            <T kind="lead" tone="muted">
              {t("suggest.lede")}
            </T>
            {[
              { id: "reads" as const, icon: <InboxGlyph size={18} color={color.accentText} /> },
              { id: "when" as const, icon: <ClockGlyph size={18} color={color.secondary} /> },
              { id: "only" as const, icon: <LockGlyph size={18} color={color.secondary} /> }
            ].map((row) => (
              <View key={row.id} style={styles.tip}>
                <View style={styles.tipTile}>{row.icon}</View>
                <View style={ui.grow}>
                  <T kind="lead" strong="semibold">
                    {t(`suggest.${row.id}.title`)}
                  </T>
                  <T kind="body" tone="muted">
                    {t(`suggest.${row.id}.hint`)}
                  </T>
                </View>
              </View>
            ))}
          </ScrollView>
          <View style={styles.footer}>
            <Button label={t("suggest.enable")} onPress={() => void answerSuggestions(done, true)} />
            <Button variant="ghost" label={t("suggest.skip")} onPress={() => void answerSuggestions(done, false)} />
            <T kind="small" tone="dim" style={ui.center}>
              {t("suggest.later")}
            </T>
          </View>
        </View>
      ),

    check: () =>
      checking && (
        <Screen top={insets.top} bottom={insets.bottom} onBack={() => setStep("welcome")}>
          <T kind="display" strong="semibold" accessibilityRole="header">
            {t("mobile.connect.checkTitle")}
          </T>
          <View style={styles.address} accessible accessibilityLabel={t("mobile.connect.checkAddress", { address: checking.url.replace(/^https?:\/\//, "") })}>
            <T kind="title" strong="semibold" selectable style={styles.mono}>
              {checking.url.replace(/^https?:\/\//, "")}
            </T>
          </View>
          <T kind="body" tone="secondary">
            {t("mobile.connect.checkBody")}
          </T>
          <Button label={t("mobile.connect.checkContinue")} onPress={() => void connect(checking, "invite")} />
          <Button variant="link" label={t("mobile.cancel")} onPress={() => setStep("welcome")} />
        </Screen>
      ),

    words: () =>
      verify && (
        <Screen top={insets.top} bottom={insets.bottom}>
          <T kind="display" strong="semibold" accessibilityRole="header">
            {t("mobile.connect.wordsTitle")}
          </T>
          <T kind="body" tone="secondary">
            {t(verify.invite ? "mobile.connect.wordsBody" : "mobile.connect.wordsBodyCode", { count: verify.words.length })}
          </T>
          <View style={styles.words} accessibilityRole="list">
            {verify.words.map((w, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a word can come twice; its place is what tells them apart
              <View key={i} style={styles.word} accessible accessibilityLabel={t("mobile.connect.word", { n: i + 1, count: verify.words.length, word: w })}>
                <T kind="small" tone="muted">
                  {i + 1}
                </T>
                <T kind="lead" strong="semibold">
                  {w}
                </T>
              </View>
            ))}
          </View>
          <T kind="small" tone="muted">
            {t("mobile.connect.secure", { address: verify.device.server.replace(/^https?:\/\//, "") })}
          </T>
          <Button
            label={t("mobile.connect.wordsSame")}
            onPress={async () => {
              await signIn(verify.device)
              setDone(verify.device)
              setVerify(undefined)
              setStep("done")
            }}
          />
          <Button
            variant="secondary"
            label={t("mobile.connect.wordsDifferent")}
            onPress={() => {
              // Not kept: the phone forgets this pairing and says what to do.
              setVerify(undefined)
              fail("words_differ", "welcome")
            }}
          />
        </Screen>
      ),

    invite: () =>
      pending && (
        <Screen top={insets.top} bottom={insets.bottom} onBack={() => setStep(back === "invite" ? "welcome" : back)}>
          {top}
          <Logo size={logoSize.connect} />
          <T kind="display" strong="semibold" accessibilityRole="header">
            {t("mobile.connect.inviteTitle", { team: pending.team || teamOf({ server: pending.pairing.url }) })}
          </T>
          <T kind="body" tone="secondary">
            {t("mobile.connect.inviteBody")}
          </T>
          <Field label={t("mobile.connect.inviteName")} value={person} onChangeText={setPerson} maxLength={80} textContentType="name" autoFocus error={culprit(problem) === "person" ? words(problem!) : undefined} />
          <Button label={t("mobile.connect.join")} disabled={!person.trim() || waitLeft > 0} onPress={() => void connect(pending.pairing, "invite", person)} />
          <T kind="small" tone="muted" style={ui.center}>
            {t("mobile.connect.secure", { address: pending.pairing.url.replace(/^https?:\/\//, "") })}
          </T>
        </Screen>
      ),

    manual: () => (
      <Screen top={insets.top} bottom={insets.bottom} onBack={() => setStep("welcome")}>
        {top}
        <T kind="display" strong="semibold" accessibilityRole="header">
          {t("mobile.connect.manualTitle")}
        </T>
        <T kind="body" tone="secondary">
          {t("mobile.connect.manualBody")}
        </T>
        <Field
          label={t("mobile.connect.address")}
          placeholder={t("mobile.connect.addressExample")}
          value={address}
          onChangeText={setAddress}
          onBlur={() => setTouched((x) => ({ ...x, address: true }))}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          textContentType="URL"
          error={addressError}
        />
        <Field
          label={t("mobile.connect.code")}
          placeholder={t("mobile.connect.codeExample")}
          value={code}
          onChangeText={setCode}
          onBlur={() => setTouched((x) => ({ ...x, code: true }))}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={20}
          error={codeError}
        />
        {inviteOnly && <Field label={t("mobile.connect.person")} value={person} onChangeText={setPerson} maxLength={80} textContentType="name" error={culprit(problem) === "person" ? words(problem!) : undefined} />}
        <Field label={t("mobile.connect.phoneName")} value={phone} onChangeText={setPhone} maxLength={60} />
        <Button label={mainLabel} disabled={!address.trim() || !code.trim() || (inviteOnly && !person.trim()) || waitLeft > 0} onPress={typed} />
      </Screen>
    ),

    // Frame 01: the scanner is the way in; an invite link and the code typed by hand sit at the bottom.
    welcome: () => (
      <View style={[styles.screen, { paddingTop: insets.top + space.l, paddingBottom: insets.bottom + space.s }]}>
        {top}
        <ScrollView contentContainerStyle={styles.welcome}>
          <Logo size={logoSize.connect} />
          <T kind="display" strong="bold" accessibilityRole="header" style={[ui.center, styles.title]}>
            {t("mobile.connect.welcomeTitle")}
          </T>
          <T kind="lead" tone="muted" style={ui.center}>
            {t("mobile.connect.welcomeBody")}
          </T>
          <View style={styles.finder}>
            {permission?.granted ? (
              <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={({ data }) => onScan(data)} />
            ) : (
              <View style={styles.finderOff}>
                <T kind="small" tone="secondary" style={ui.center}>
                  {t("mobile.connect.cameraWhy")}
                </T>
                <Button compact variant="secondary" label={t("mobile.connect.allowCamera")} onPress={() => void requestPermission()} />
              </View>
            )}
            {CORNERS.map((c) => (
              <View key={c} pointerEvents="none" style={[styles.corner, styles[c]]} />
            ))}
          </View>
          {permission?.granted ? (
            <T kind="section" tone="muted" accessibilityLiveRegion="polite">
              {t("mobile.connect.looking")}
            </T>
          ) : null}
        </ScrollView>
        <View style={styles.alt}>
          <Button variant="secondary" label={t("mobile.connect.invite")} onPress={() => typeCode(true)} />
          <Button variant="ghost" label={t("mobile.connect.manual")} onPress={() => typeCode(false)} />
          <View style={styles.lock} accessible accessibilityLabel={t("mobile.connect.keyStays")}>
            <LockGlyph size={12} color={color.dim} />
            <T kind="small" tone="dim">
              {t("mobile.connect.keyStays")}
            </T>
          </View>
        </View>
      </View>
    )
  }

  return screens[step]() || screens.welcome()
}

const CORNERS = ["tl", "tr", "bl", "br"] as const

// A connecting screen: 24 of margin, a back icon when there's somewhere to go back to (the steps aren't routes, so it
// goes back a step), scrolling above the keyboard.
function Screen({ top, bottom, onBack, children }: { top: number; bottom: number; onBack?: () => void; children: React.ReactNode }) {
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.bar, { paddingTop: top + space.s }]}>{onBack ? <BackButton place={t("mobile.connect.welcomeTitle")} onPress={onBack} /> : null}</View>
      <ScrollView contentContainerStyle={[styles.page, { paddingBottom: bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  middle: { alignItems: "center", justifyContent: "center", gap: space.l },
  bar: { minHeight: space.s, paddingHorizontal: margin.connect },
  page: { gap: space.l, paddingHorizontal: margin.connect, paddingTop: space.l },
  choices: { gap: space.m, marginTop: space.s },
  welcome: { flexGrow: 1, alignItems: "center", gap: space.s, paddingHorizontal: margin.connect },
  title: { marginTop: space.l },
  finder: { width: FINDER, height: FINDER, marginTop: space.xl, marginBottom: space.xs + 2, borderRadius: radius.sheet, overflow: "hidden", backgroundColor: color.code },
  finderOff: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.m, padding: space.xxl },
  corner: { position: "absolute", width: size.touch, height: size.touch, borderColor: color.text },
  tl: { left: CORNER_GAP, top: CORNER_GAP, borderLeftWidth: CORNER_W, borderTopWidth: CORNER_W, borderTopLeftRadius: radius.card },
  tr: { right: CORNER_GAP, top: CORNER_GAP, borderRightWidth: CORNER_W, borderTopWidth: CORNER_W, borderTopRightRadius: radius.card },
  bl: { left: CORNER_GAP, bottom: CORNER_GAP, borderLeftWidth: CORNER_W, borderBottomWidth: CORNER_W, borderBottomLeftRadius: radius.card },
  br: { right: CORNER_GAP, bottom: CORNER_GAP, borderRightWidth: CORNER_W, borderBottomWidth: CORNER_W, borderBottomRightRadius: radius.card },
  alt: { gap: space.s, paddingHorizontal: margin.connect, paddingTop: space.l },
  lock: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs + 2, marginTop: space.xs },
  tip: { flexDirection: "row", alignItems: "center", gap: space.m, padding: space.l, borderRadius: radius.card, backgroundColor: color.surface },
  tipTile: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: color.fillFaint },
  successBadge: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: color.successSoft },
  summary: { flexDirection: "row", alignItems: "center", gap: space.m, padding: space.l, borderRadius: radius.card, backgroundColor: color.surface },
  summaryDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.success },
  sectionLabel: { marginTop: space.s },
  footer: { gap: space.s, paddingHorizontal: margin.connect },
  address: { padding: space.l, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.warning },
  mono: { fontFamily: MONO },
  words: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  word: { width: "31%", flexGrow: 1, gap: space.xs / 2, padding: space.m, borderRadius: radius.control, backgroundColor: color.surface }
})
