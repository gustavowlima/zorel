// Connect this phone to the team (design spec §5.1, board 12): three ways in — the QR on the computer (main), an invite
// link, the code typed by hand (last) — then "All set" and what's worth knowing first. The phone's key is made here and
// only its public half is sent. Errors show at the top and outline the field at fault; a wrong format only after
// leaving the field. An invite link with the team's fingerprint (zorel://pair?url=…&code=…&fp=…) opens on "Join the
// {team} team". One without it (QA M2-1: anyone can write such a link, and the team name comes from that address)
// first shows the address large and asks before the phone contacts it. Every pairing without the fingerprint (that
// invite, or a code typed by hand: QA revision 5, P2) shows the safety words after joining, to compare with the
// computer's, and the phone is kept only if they match. The QR carries the fingerprint and checks it: no words there.
import { locale, t } from "@zorel/i18n"
import { CameraView, useCameraPermissions } from "expo-camera"
import { getRandomBytes } from "expo-crypto"
import { router, useLocalSearchParams } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { teamOf, useLink } from "../link.tsx"
import { Logo } from "../logo.tsx"
import { BackButton } from "../nav.tsx"
import { claim, type Device, newSecretKey, type Pairing, PairingError, type PairingErrorCode, pairingCode, parseInviteLink, parsePairing, serverInfo, serverOrigin } from "../pairing.ts"
import { needsWords, wordsFor } from "../pairing-words.ts"
import { httpCall } from "../server.ts"
import { claimThroughRelay, relayBaseOf } from "../relay.ts"
import { Base64Url } from "effect/encoding"
import { color, logoSize, margin, radius, space } from "../theme.ts"
import { Button, Choice, Field, MONO, Notice, T, styles as ui } from "../ui.tsx"

type Step = "welcome" | "camera" | "manual" | "check" | "invite" | "connecting" | "words" | "done"
type Problem = PairingErrorCode | "not_zorel" | "words_differ"
const WAIT_S = 60

// Which field a refusal is about (its outline turns red).
const culprit = (p: Problem | undefined) => (p === "not_a_server" ? "address" : p === "code_invalid" || p === "too_many" ? "code" : p === "name_needed" ? "person" : undefined)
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
      // A relay address has no open info route: its team is the desktop's own (no owner to make, no name to show).
      const info = relayBaseOf(p.url) ? { needsOwner: false, name: "" } : await serverInfo(p.url, httpCall)
      if ((info.needsOwner || inviteOnly || from === "invite") && !name?.trim()) {
        setPending({ pairing: p, team: info.name })
        setStep("invite")
        return
      }
      const phoneName = phone.trim() || t("mobile.connect.defaultPhoneName")
      const secretKey = newSecretKey(getRandomBytes(48))
      // A relay address pairs through the relay: the phone names its own device id, and the code stays inside the sealed claim.
      const claimed = relayBaseOf(p.url)
        ? await claimThroughRelay(p.url, { code: p.code, name: phoneName, deviceId: Base64Url.encode(getRandomBytes(16)), secretKey })
        : await claim(p, phoneName, secretKey, httpCall, name)
      const device: Device = { ...claimed, team: info.name, person: name?.trim() || undefined }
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
    if (scanned.current || step !== "camera") return
    scanned.current = true
    const p = parsePairing(text)
    if (!p) return fail("not_zorel", "camera")
    void connect(p, "camera")
  }

  const addressError = touched.address && address.trim() && !serverOrigin(address) ? t("mobile.connect.addressInvalid") : culprit(problem) === "address" ? words(problem!) : undefined
  const codeError = touched.code && code.trim() && !pairingCode(code) ? t("mobile.connect.codeFormat") : culprit(problem) === "code" ? words(problem!) : undefined
  const mainLabel = waitLeft > 0 ? t("mobile.connect.wait", { count: waitLeft }) : problem === "unreachable" ? t("mobile.connect.retry") : t("mobile.connect.connect")
  const top = problem && step !== "connecting" ? <Notice tone="danger" text={words(problem)} /> : null

  // What the code step still needs: named above the button, so a dimmed Connect says why it is dim.
  const missing = [!address.trim() && t("mobile.connect.missingAddress"), !code.trim() && t("mobile.connect.missingCode"), inviteOnly && !person.trim() && t("mobile.connect.missingName")].filter(
    (x): x is string => Boolean(x)
  )

  if (step === "connecting")
    return (
      <View style={[styles.screen, styles.middle]} accessibilityLiveRegion="polite">
        <Logo size={logoSize.connect} busy />
        <T kind="lead" tone="secondary" accessibilityRole="text">
          {t("mobile.connect.connecting")}
        </T>
      </View>
    )

  if (step === "done" && done)
    return (
      <View style={[styles.screen, { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.l }]}>
        <ScrollView contentContainerStyle={styles.page}>
          <Logo size={logoSize.connect} />
          <T kind="display" strong="semibold" accessibilityRole="header">
            {done.person ? t("mobile.connect.doneTitle", { name: done.person }) : t("mobile.connect.doneTitleNoName")}
          </T>
          <T kind="body" tone="secondary">
            {t("mobile.connect.doneBody", { team: teamOf(done) })}
          </T>
          {/* What's worth knowing first: only the places this version has (the browser's tip comes with it). */}
          {(["ask", "pending"] as const).map((tip) => (
            <View key={tip} style={styles.tip}>
              <T kind="lead" strong="semibold">
                {t(`mobile.connect.tips.${tip}Title`)}
              </T>
              <T kind="body" tone="muted">
                {t(`mobile.connect.tips.${tip}Body`)}
              </T>
            </View>
          ))}
        </ScrollView>
        <View style={styles.footer}>
          <Button label={t("mobile.connect.start")} onPress={() => router.replace("/")} />
        </View>
      </View>
    )

  if (step === "check" && checking)
    return (
      <Screen key={step} top={insets.top} bottom={insets.bottom} onBack={() => setStep("welcome")}>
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
    )

  if (step === "words" && verify)
    return (
      <Screen key={step} top={insets.top} bottom={insets.bottom}>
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
    )

  if (step === "invite" && pending)
    return (
      <Screen key={step} top={insets.top} bottom={insets.bottom} onBack={() => setStep(back === "invite" ? "welcome" : back)}>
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
    )

  if (step === "camera")
    return (
      <Screen key={step} top={insets.top} bottom={insets.bottom} onBack={() => setStep("welcome")}>
        {top}
        <T kind="display" strong="semibold" accessibilityRole="header">
          {t("mobile.connect.cameraTitle")}
        </T>
        <T kind="body" tone="secondary">
          {t("mobile.connect.cameraBody")}
        </T>
        {permission?.granted ? (
          <CameraView style={styles.camera} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={({ data }) => onScan(data)} />
        ) : (
          <View style={[styles.camera, styles.cameraOff]}>
            <T kind="body" tone="secondary" style={ui.center}>
              {t("mobile.connect.cameraWhy")}
            </T>
            <Button label={t("mobile.connect.allowCamera")} onPress={() => void requestPermission()} />
          </View>
        )}
        <Button label={t("mobile.connect.manual")} variant="link" onPress={() => setStep("manual")} />
      </Screen>
    )

  if (step === "manual")
    return (
      <Screen
        key={step}
        top={insets.top}
        bottom={insets.bottom}
        onBack={() => setStep("welcome")}
        footer={
          <View style={styles.actions}>
            {top}
            {missing.length > 0 && waitLeft === 0 ? <T kind="small" tone="muted">{t("mobile.connect.missing", { fields: missing.join(", ") })}</T> : null}
            <Button label={inviteOnly && waitLeft === 0 && problem !== "unreachable" ? t("mobile.connect.join") : mainLabel} disabled={missing.length > 0 || waitLeft > 0} onPress={typed} />
          </View>
        }
      >
        <Logo size={logoSize.connect} />
        <T kind="display" strong="semibold" accessibilityRole="header">
          {inviteOnly ? t("mobile.connect.inviteManualTitle") : t("mobile.connect.manualTitle")}
        </T>
        <T kind="body" tone="secondary">
          {inviteOnly ? t("mobile.connect.inviteManualBody") : t("mobile.connect.manualBody")}
        </T>
        {/* Each field is a box the person types into, one column with even space between them. */}
        <View style={styles.fields}>
          <Field
            label={t("mobile.connect.address")}
            placeholder={t("mobile.connect.addressExample")}
            hint={t("mobile.connect.addressHint")}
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
          {inviteOnly && (
            <Field
              label={t("mobile.connect.inviteName")}
              placeholder={t("mobile.connect.personExample")}
              hint={t("mobile.connect.personHint")}
              value={person}
              onChangeText={setPerson}
              maxLength={80}
              textContentType="name"
              error={culprit(problem) === "person" ? words(problem!) : undefined}
            />
          )}
          <Field label={t("mobile.connect.phoneName")} value={phone} onChangeText={setPhone} maxLength={60} />
        </View>
      </Screen>
    )

  return (
    <Screen key={step} top={insets.top} bottom={insets.bottom}>
      {top}
      <Logo size={logoSize.connect} />
      <T kind="display" strong="semibold" accessibilityRole="header">
        {t("mobile.connect.welcomeTitle")}
      </T>
      <T kind="body" tone="secondary">
        {t("mobile.connect.welcomeBody")}
      </T>
      <View style={styles.choices}>
        <Choice
          main
          title={t("mobile.connect.scan")}
          hint={t("mobile.connect.scanHint")}
          onPress={() => {
            setProblem(undefined)
            setInviteOnly(false)
            setStep("camera")
          }}
        />
        <Choice
          title={t("mobile.connect.invite")}
          hint={t("mobile.connect.inviteHint")}
          onPress={() => {
            setProblem(undefined)
            setInviteOnly(true)
            setStep("manual")
          }}
        />
      </View>
      <Button
        label={t("mobile.connect.manual")}
        variant="link"
        onPress={() => {
          setProblem(undefined)
          setInviteOnly(false)
          setStep("manual")
        }}
      />
    </Screen>
  )
}

// A connecting screen: 24 of margin, a back icon when there's somewhere to go back to (the steps aren't routes, so it
// goes back a step), scrolling above the keyboard.
// A step of the pairing: it fades in when it replaces the last one (the step's key makes React mount it anew).
// `footer`: the step's main action, pinned at the bottom above the home indicator (it stays in reach while the page scrolls).
function Screen({ top, bottom, onBack, footer, children }: { top: number; bottom: number; onBack?: () => void; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Animated.View entering={FadeIn.duration(200)} style={styles.screen}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={[styles.bar, { paddingTop: top + space.s }]}>{onBack ? <BackButton place={t("mobile.connect.welcomeTitle")} onPress={onBack} /> : null}</View>
        <ScrollView contentContainerStyle={[styles.page, { paddingBottom: bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? <View style={[styles.stickyFooter, { paddingBottom: bottom + space.l }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  middle: { alignItems: "center", justifyContent: "center", gap: space.l },
  bar: { minHeight: space.s, paddingHorizontal: margin.connect },
  page: { gap: space.l, paddingHorizontal: margin.connect, paddingTop: space.l },
  choices: { gap: space.m, marginTop: space.s },
  fields: { gap: space.l },
  actions: { gap: space.m },
  stickyFooter: { paddingHorizontal: margin.connect, paddingTop: space.m },
  camera: { height: 300, borderRadius: radius.card, overflow: "hidden" },
  cameraOff: { borderWidth: 1, borderColor: color.borderStrong, backgroundColor: color.surface, padding: space.l, gap: space.m, justifyContent: "center" },
  tip: { gap: space.xs, padding: space.l, borderRadius: radius.card, backgroundColor: color.surface },
  footer: { paddingHorizontal: margin.connect },
  address: { padding: space.l, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.warning },
  mono: { fontFamily: MONO },
  words: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  word: { width: "31%", flexGrow: 1, gap: space.xs / 2, padding: space.m, borderRadius: radius.control, backgroundColor: color.surface }
})
