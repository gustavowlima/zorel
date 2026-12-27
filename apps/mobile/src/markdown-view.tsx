// Draws a reply's Markdown (markdown.ts's model) on the phone's one scale (design spec §11.2; frame 06): paragraphs in
// BODY, every heading in BODY 600 white, lists with muted markers two levels deep, links underlined in accent-text that open
// "Open {host}?" (the text of a link may lie about where it goes), images as a chip that opens the same sheet, inline
// code and code blocks in mono (blocks scroll sideways, keep 14 lines until opened, and copy), quotes, tables that
// scroll, rules. While a reply is written, it's read again at most every 100 ms.
import { t } from "@zorel/i18n"
import { drawingOf } from "@zorel/ui/drawing/svg"
import * as Clipboard from "expo-clipboard"
import { createContext, Fragment, useContext, useEffect, useMemo, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { DrawingBlock } from "./drawing"
import { openLink } from "./open-link"
import { type Block, codePreview, hostOf, type Inline, inlineText, isWebLink, parse } from "./markdown"
import { color, radius, space, type, weight } from "./theme"
import { Button } from "./ui-buttons"
import { Sheet } from "./ui-feedback"
import { styles as ui } from "./ui-styles"
import { MONO, T } from "./ui-text"

const LIVE_MS = 100
const INDENT = space.xl

// While a reply grows, its text is parsed again at most every 100 ms.
function useSettled(text: string, live: boolean): string {
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (!live) return setShown(text)
    const timer = setTimeout(() => setShown(text), LIVE_MS)
    return () => clearTimeout(timer)
  }, [text, live])
  return live ? shown : text
}

export function Markdown({ text, live = false }: { text: string; live?: boolean }) {
  const settled = useSettled(text, live)
  const doc = useMemo(() => parse(settled), [settled])
  const [link, setLink] = useState<string | undefined>(undefined)
  return (
    <View style={styles.doc}>
      <Writing.Provider value={live}>
        <Blocks blocks={doc} onLink={setLink} />
      </Writing.Provider>
      <LinkSheet href={link} onClose={() => setLink(undefined)} />
    </View>
  )
}

function Blocks({ blocks, onLink }: { blocks: ReadonlyArray<Block>; onLink: (href: string) => void }) {
  return (
    <>
      {blocks.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a reply's blocks have no identity besides their order
        <BlockView key={i} block={b} first={i === 0} onLink={onLink} />
      ))}
    </>
  )
}

function BlockView({ block: b, first, onLink }: { block: Block; first: boolean; onLink: (href: string) => void }) {
  switch (b.t) {
    case "p":
      return <Inlines items={b.inlines} onLink={onLink} />
    case "heading":
      return (
        <View style={[styles.heading, first && styles.flushTop]}>
          <Inlines items={b.inlines} onLink={onLink} strong header />
        </View>
      )
    case "list":
      return (
        <View style={[styles.list, b.level === 2 && styles.nested]}>
          {b.items.map((item, i) => {
            const marker = item.check === null ? (b.ordered ? `${b.start + i}.` : "•") : item.check ? "✓" : "○"
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a list's items have no identity besides their order
              <View key={i} style={styles.item}>
                <T kind="body" tone="muted" style={styles.marker}>
                  {marker}
                </T>
                <View style={ui.grow}>
                  <Blocks blocks={item.blocks} onLink={onLink} />
                </View>
              </View>
            )
          })}
        </View>
      )
    case "code":
      return <Code lang={b.lang} text={b.text} />
    case "quote":
      return (
        <View style={styles.quote}>
          <Blocks blocks={b.blocks} onLink={onLink} />
        </View>
      )
    case "table":
      return <Table head={b.head} rows={b.rows} onLink={onLink} />
    case "rule":
      return <View style={styles.rule} accessible accessibilityRole="none" />
  }
}

// A paragraph's words: bold, italic, struck, inline code, links (underlined: color isn't enough on its own), image chips.
function Inlines({ items, onLink, strong = false, header = false }: { items: ReadonlyArray<Inline>; onLink: (href: string) => void; strong?: boolean; header?: boolean }) {
  const chips = items.filter((i) => i.t === "image")
  return (
    <>
      <T kind="body" strong={strong ? "semibold" : "regular"} selectable accessibilityRole={header ? "header" : undefined}>
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: inline pieces have no identity besides their order
          <Fragment key={i}>{inlineView(item, onLink)}</Fragment>
        ))}
      </T>
      {chips.map((c, i) =>
        c.t === "image" ? (
          <Pressable
            // biome-ignore lint/suspicious/noArrayIndexKey: chips have no identity besides their order
            key={i}
            accessibilityRole="button"
            accessibilityLabel={t("mobile.md.image", { alt: c.alt || t("mobile.md.noAlt"), host: hostOf(c.href) })}
            onPress={() => onLink(c.href)}
            style={styles.chip}
          >
            <T kind="small" tone="secondary" numberOfLines={1}>
              {t("mobile.md.image", { alt: c.alt || t("mobile.md.noAlt"), host: hostOf(c.href) })}
            </T>
          </Pressable>
        ) : null
      )}
    </>
  )
}

function inlineView(item: Inline, onLink: (href: string) => void) {
  switch (item.t) {
    // Inline pieces inherit the paragraph's size, weight and color (a heading stays semibold); they only add theirs.
    case "text":
      return <Text style={[item.strong && styles.strong, item.em && styles.em, item.del && styles.del]}>{item.text}</Text>
    case "code":
      return <Text style={styles.inlineCode}>{item.text}</Text>
    case "link":
      return (
        <Text style={styles.link} accessibilityRole="link" onPress={() => onLink(item.href)}>
          {item.children.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: inline pieces have no identity besides their order
            <Fragment key={i}>{inlineView(c, onLink)}</Fragment>
          ))}
        </Text>
      )
    case "break":
      return "\n"
    case "image":
      return null // drawn as a chip after the paragraph
  }
}

const Writing = createContext(false) // a reply still being written: its drawings wait for the whole text

function Code({ lang, text }: { lang: string; text: string }) {
  const drawing = useContext(Writing) ? undefined : drawingOf(lang, text)
  const code = <CodeBlock lang={lang} text={text} />
  return drawing ? <DrawingBlock kind={drawing} text={text} code={code} /> : code
}

// A code block: its language and Copy on top, mono SMALL without wrapping (it scrolls sideways), 14 lines until opened.
function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const { shown, total, cut } = codePreview(text, open)
  return (
    <View style={styles.code} accessible={false}>
      <View style={styles.codeTop}>
        <T kind="label" strong="semibold" tone="muted" style={ui.grow}>
          {lang || t("mobile.md.code")}
        </T>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copied ? t("mobile.md.copied") : t("mobile.md.copyCode")}
          hitSlop={space.m}
          onPress={() => {
            Clipboard.setStringAsync(text).then(() => setCopied(true), () => {})
          }}
        >
          <T kind="small" strong="semibold" tone={copied ? "success" : "accentText"}>
            {copied ? t("mobile.md.copied") : t("mobile.md.copy")}
          </T>
        </Pressable>
      </View>
      <ScrollView horizontal accessibilityLabel={t("mobile.md.codeOf", { lang: lang || t("mobile.md.code") })}>
        <T kind="small" tone="secondary" selectable style={styles.mono}>
          {shown}
        </T>
      </ScrollView>
      {cut && (
        <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.md.showAll", { count: total })} hitSlop={space.s} onPress={() => setOpen(true)}>
          <T kind="small" strong="semibold" tone="accentText">
            {t("mobile.md.showAll", { count: total })}
          </T>
        </Pressable>
      )}
    </View>
  )
}

const COL_MIN = 96
const COL_MAX = 240

function Table({ head, rows, onLink }: { head: ReadonlyArray<ReadonlyArray<Inline>>; rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Inline>>>; onLink: (href: string) => void }) {
  return (
    <ScrollView horizontal style={styles.table}>
      <View>
        <View style={styles.tr}>
          {head.map((cell, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity besides their order
            <View key={i} style={styles.td}>
              <T kind="label" strong="semibold" tone="muted">
                {inlineText(cell)}
              </T>
            </View>
          ))}
        </View>
        {rows.map((row, r) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity besides their order
          <View key={r} style={[styles.tr, styles.trLine]}>
            {row.map((cell, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity besides their order
              <View key={i} style={styles.td}>
                <T kind="body">
                  {cell.map((c, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: inline pieces have no identity besides their order
                    <Fragment key={j}>{inlineView(c, onLink)}</Fragment>
                  ))}
                </T>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

// "Open {host}?" with the host whole: Open · Copy link · Cancel. Shared by links and image chips. Only a web link
// opens (QA MD1); another scheme says it doesn't open from here and can only be copied.
export function LinkSheet({ href, onClose }: { href: string | undefined; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (href) setCopied(false)
  }, [href])
  const web = href !== undefined && isWebLink(href)
  return (
    <Sheet
      open={href !== undefined}
      onClose={onClose}
      title={href ? (web ? t("mobile.md.openTitle", { host: hostOf(href) }) : t("mobile.md.notWebTitle")) : ""}
      closeLabel={t("mobile.cancel")}
    >
      {href ? (
        <T kind="small" tone="muted" selectable numberOfLines={3}>
          {href.replace(/\p{Cf}/gu, "")}
        </T>
      ) : null}
      {!web && href ? (
        <T kind="body" tone="secondary">
          {t("mobile.md.notWebBody")}
        </T>
      ) : null}
      {web && (
        <Button
          label={t("mobile.md.open")}
          onPress={() => {
            if (href && isWebLink(href)) void openLink(href)
            onClose()
          }}
        />
      )}
      <Button
        variant="secondary"
        label={copied ? t("mobile.md.copied") : t("mobile.md.copyLink")}
        onPress={() => {
          if (href) Clipboard.setStringAsync(href).then(() => setCopied(true), () => {})
        }}
      />
      <Button variant="link" label={t("mobile.cancel")} onPress={onClose} />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  doc: { gap: space.s + 2 },
  heading: { marginTop: space.l - space.m, marginBottom: space.xs - space.m },
  flushTop: { marginTop: 0 },
  list: { gap: space.xs },
  nested: { paddingLeft: INDENT },
  item: { flexDirection: "row", gap: space.s },
  marker: { minWidth: space.l, fontVariant: ["tabular-nums"] },
  strong: { fontWeight: weight.semibold },
  em: { fontStyle: "italic" },
  del: { textDecorationLine: "line-through" },
  link: { color: color.accentText, textDecorationLine: "underline" },
  inlineCode: { fontFamily: MONO, fontSize: type.small.fontSize, color: color.text, backgroundColor: color.code, borderRadius: space.xs },
  chip: { alignSelf: "flex-start", paddingHorizontal: space.m, paddingVertical: space.xs, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  code: { gap: space.s, paddingVertical: space.s + 1, paddingHorizontal: space.m, borderRadius: radius.card, backgroundColor: color.code },
  codeTop: { flexDirection: "row", alignItems: "center", gap: space.s },
  mono: { fontFamily: MONO, ...type.small },
  quote: { paddingLeft: space.m, borderLeftWidth: 2, borderLeftColor: color.borderStrong, gap: space.s },
  table: { flexGrow: 0 },
  tr: { flexDirection: "row" },
  trLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  td: { minWidth: COL_MIN, maxWidth: COL_MAX, paddingVertical: space.s, paddingRight: space.m },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.border, marginVertical: space.l - space.m }
})
