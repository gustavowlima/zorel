// Pair this phone with a Zorel server (spec 021 M1, spec 014 US7): scan the QR from Settings › Team › Phones (or paste
// its text), name the phone, and claim. The phone's key is made here and only its public half is sent.
import { t } from "@zorel/i18n"
import { CameraView, useCameraPermissions } from "expo-camera"
import { getRandomBytes } from "expo-crypto"
import { router, Stack, useTheme } from "expo-router"
import { useRef, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { saveDevice } from "../device-store.ts"
import { claim, type Fetch, newSecretKey, type Pairing, PairingError, parsePairing } from "../pairing.ts"
import { dropSession } from "../server.ts"
import { Button } from "../ui.tsx"

export default function Pair() {
  const { colors } = useTheme()
  const [permission, requestPermission] = useCameraPermissions()
  const [pasted, setPasted] = useState("")
  const [name, setName] = useState(t("mobile.pair.defaultName"))
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const scanned = useRef(false) // the scanner reports the same code many times a second

  const pair = async (p: Pairing) => {
    setBusy(true)
    setError(undefined)
    try {
      const device = await claim(p, name.trim() || t("mobile.pair.defaultName"), newSecretKey(getRandomBytes(48)), fetch as unknown as Fetch)
      await saveDevice(device)
      dropSession()
      router.replace("/")
    } catch (e) {
      if (!(e instanceof PairingError)) console.warn("zorel: pairing failed", e)
      setError(t(`mobile.pair.error.${e instanceof PairingError ? e.code : "refused"}`))
      scanned.current = false
    } finally {
      setBusy(false)
    }
  }
  const tryText = (text: string) => {
    const p = parsePairing(text)
    if (!p) return setError(t("mobile.pair.invalid"))
    void pair(p)
  }

  const input = [styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]
  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: t("mobile.pair.title") }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.body, { color: colors.text }]}>{t("mobile.pair.intro")}</Text>
        {permission?.granted ? (
          <CameraView
            style={styles.camera}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              if (scanned.current || busy) return
              scanned.current = true
              tryText(data)
            }}
          />
        ) : (
          <View style={[styles.camera, styles.cameraOff, { borderColor: colors.border }]}>
            <Text style={[styles.body, { color: colors.text }]}>{t("mobile.pair.cameraHint")}</Text>
            <Button onPress={() => void requestPermission()}>{t("mobile.pair.allowCamera")}</Button>
          </View>
        )}
        <Text style={[styles.label, { color: colors.text }]}>{t("mobile.pair.name")}</Text>
        <TextInput accessibilityLabel={t("mobile.pair.name")} style={input} value={name} onChangeText={setName} maxLength={60} />
        <Text style={[styles.label, { color: colors.text }]}>{t("mobile.pair.paste")}</Text>
        <TextInput accessibilityLabel={t("mobile.pair.paste")} style={[input, styles.paste]} value={pasted} onChangeText={setPasted} multiline autoCapitalize="none" autoCorrect={false} />
        {error ? <Text style={[styles.body, { color: colors.notification }]}>{error}</Text> : null}
        <Button busy={busy} disabled={!pasted.trim()} onPress={() => tryText(pasted)}>
          {t("mobile.pair.pair")}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12 },
  body: { fontSize: 16, lineHeight: 22 },
  camera: { height: 280, borderRadius: 16, overflow: "hidden" },
  cameraOff: { borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12, justifyContent: "center" },
  label: { fontSize: 14, fontWeight: "600", marginTop: 8 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  paste: { minHeight: 88, textAlignVertical: "top" }
})
