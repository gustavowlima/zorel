// Pair this phone with a Zorel server (spec 021 M1, spec 014): type the server's address and a one-time code (an
// invite also asks for the person's name), or scan the QR another of the person's devices shows. The phone's key is
// made here and only its public half is sent.
import { t } from "@zorel/i18n"
import { CameraView, useCameraPermissions } from "expo-camera"
import { getRandomBytes } from "expo-crypto"
import { router, Stack, useTheme } from "expo-router"
import { useRef, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { saveDevice } from "../device-store.ts"
import { claim, type Fetch, newSecretKey, type Pairing, PairingError, pairingCode, parsePairing, serverInfo, serverOrigin } from "../pairing.ts"
import { dropSession } from "../server.ts"
import { Button } from "../ui.tsx"

const http = fetch as unknown as Fetch

export default function Pair() {
  const { colors } = useTheme()
  const [permission, requestPermission] = useCameraPermissions()
  const [scanning, setScanning] = useState(false)
  const [address, setAddress] = useState("")
  const [code, setCode] = useState("")
  const [person, setPerson] = useState("")
  const [askName, setAskName] = useState(false) // the code is an invite: the person's name goes with it
  const [name, setName] = useState(t("mobile.pair.defaultName"))
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const scanned = useRef(false) // the scanner reports the same code many times a second

  const pair = async (p: Pairing) => {
    setBusy(true)
    setError(undefined)
    try {
      // A wrong address says so before any code is spent; a server with no owner yet only takes an invite.
      const info = await serverInfo(p.url, http)
      if (info.needsOwner && !person.trim()) {
        setAskName(true)
        setError(t("mobile.pair.error.name_needed"))
        return
      }
      const device = await claim(p, name.trim() || t("mobile.pair.defaultName"), newSecretKey(getRandomBytes(48)), http, person)
      await saveDevice(device)
      dropSession()
      router.replace("/")
    } catch (e) {
      if (!(e instanceof PairingError)) console.warn("zorel: pairing failed", e)
      if (e instanceof PairingError && e.code === "name_needed") setAskName(true)
      setError(t(`mobile.pair.error.${e instanceof PairingError ? e.code : "refused"}`))
      scanned.current = false
    } finally {
      setBusy(false)
    }
  }
  const pairTyped = () => {
    const url = serverOrigin(address)
    if (!url) return setError(t("mobile.pair.addressInvalid"))
    const typed = pairingCode(code)
    if (!typed) return setError(t("mobile.pair.codeFormat"))
    void pair({ url, code: typed })
  }
  const pairScanned = (text: string) => {
    const p = parsePairing(text)
    if (!p) {
      scanned.current = false
      return setError(t("mobile.pair.invalid"))
    }
    setScanning(false)
    void pair(p)
  }

  const input = [styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]
  const label = [styles.label, { color: colors.text }]
  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: t("mobile.pair.title") }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.body, { color: colors.text }]}>{t("mobile.pair.intro")}</Text>
        <Text style={label}>{t("mobile.pair.address")}</Text>
        <TextInput
          accessibilityLabel={t("mobile.pair.address")}
          placeholder={t("mobile.pair.addressExample")}
          style={input}
          value={address}
          onChangeText={setAddress}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          textContentType="URL"
        />
        <Text style={label}>{t("mobile.pair.code")}</Text>
        <TextInput accessibilityLabel={t("mobile.pair.code")} placeholder={t("mobile.pair.codeExample")} style={input} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={20} />
        {askName ? (
          <>
            <Text style={label}>{t("mobile.pair.person")}</Text>
            <TextInput accessibilityLabel={t("mobile.pair.person")} accessibilityHint={t("mobile.pair.personHint")} style={input} value={person} onChangeText={setPerson} maxLength={80} textContentType="name" autoFocus />
            <Text style={[styles.hint, { color: colors.text }]}>{t("mobile.pair.personHint")}</Text>
          </>
        ) : null}
        <Text style={label}>{t("mobile.pair.name")}</Text>
        <TextInput accessibilityLabel={t("mobile.pair.name")} style={input} value={name} onChangeText={setName} maxLength={60} />
        {error ? (
          <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.notification }]}>
            {error}
          </Text>
        ) : null}
        <Button busy={busy} disabled={!address.trim() || !code.trim() || (askName && !person.trim())} onPress={pairTyped}>
          {t("mobile.pair.pair")}
        </Button>
        {!scanning ? (
          <Button plain disabled={busy} onPress={() => setScanning(true)}>
            {t("mobile.pair.scan")}
          </Button>
        ) : permission?.granted ? (
          <CameraView
            style={styles.camera}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              if (scanned.current || busy) return
              scanned.current = true
              pairScanned(data)
            }}
          />
        ) : (
          <View style={[styles.camera, styles.cameraOff, { borderColor: colors.border }]}>
            <Text style={[styles.body, { color: colors.text }]}>{t("mobile.pair.cameraHint")}</Text>
            <Button onPress={() => void requestPermission()}>{t("mobile.pair.allowCamera")}</Button>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12 },
  body: { fontSize: 16, lineHeight: 22 },
  hint: { fontSize: 14, lineHeight: 20, opacity: 0.7 },
  camera: { height: 280, borderRadius: 16, overflow: "hidden" },
  cameraOff: { borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12, justifyContent: "center" },
  label: { fontSize: 14, fontWeight: "600", marginTop: 8 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 }
})
