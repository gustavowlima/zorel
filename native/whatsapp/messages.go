package main

import (
	"strings"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
)

// What goes out, as PROTOCOL.md says it. Times are milliseconds since 1970.

type ready struct {
	Protocol int    `json:"protocol"`
	Version  string `json:"version"`
	Linked   bool   `json:"linked"`
}

type qr struct {
	Code    string `json:"code"`
	Expires int64  `json:"expires"`
}

type connected struct {
	Phone string `json:"phone"`
}

type disconnected struct {
	Reason   string `json:"reason"`
	Retrying bool   `json:"retrying"`
}

type message struct {
	ID     string `json:"id"`
	Chat   string `json:"chat"`
	Alt    string `json:"alt,omitempty"`
	FromMe bool   `json:"fromMe"`
	At     int64  `json:"at"`
	Kind   string `json:"kind"`
	Text   string `json:"text"`
	Name   string `json:"name,omitempty"`

	Audio *recording `json:"audio,omitempty"`
}

type receipt struct {
	IDs   []string `json:"ids"`
	State string   `json:"state"`
	At    int64    `json:"at"`
}

type contact struct {
	Chat   string `json:"chat"`
	Alt    string `json:"alt,omitempty"`
	Name   string `json:"name,omitempty"`
	LastAt int64  `json:"lastAt,omitempty"`
}

// directory is what the session file knows about people.
type directory interface {
	phoneOf(lid types.JID) types.JID
	nameOf(jid types.JID) string
	isMe(jid types.JID) bool
}

// address names a one-to-one chat. WhatsApp knows a person by phone number and by a hidden id ("lid"), and uses either:
// the phone number is the name here whenever it is known, with the hidden id beside it. ok is false for everything that
// is not a person: groups, status, channels, bots, WhatsApp's own account, and the chat with oneself.
func address(jid, other types.JID, d directory) (chat, alt string, ok bool) {
	jid, other = jid.ToNonAD(), other.ToNonAD()
	if !isPerson(jid) || d.isMe(jid) {
		return "", "", false
	}
	if jid.Server == types.HiddenUserServer {
		if other.Server != types.DefaultUserServer {
			other = d.phoneOf(jid)
		}
		if isPerson(other) && other.Server == types.DefaultUserServer {
			return other.String(), jid.String(), true
		}
		return jid.String(), "", true
	}
	if other.Server == types.HiddenUserServer && isPerson(other) {
		return jid.String(), other.String(), true
	}
	return jid.String(), "", true
}

func isPerson(jid types.JID) bool {
	if jid.Server != types.DefaultUserServer && jid.Server != types.HiddenUserServer {
		return false
	}
	return isNumber(jid.User) && jid.User != "0" && !jid.IsBot()
}

func isNumber(s string) bool {
	return s != "" && strings.Trim(s, "0123456789") == ""
}

func readMessage(evt *events.Message, d directory) (message, bool) {
	other := evt.Info.SenderAlt
	if evt.Info.IsFromMe {
		other = evt.Info.RecipientAlt
	}
	chat, alt, ok := address(evt.Info.Chat, other, d)
	if !ok || evt.IsEdit {
		return message{}, false
	}
	kind, text := content(evt.Message)
	if kind == "" {
		return message{}, false
	}
	if evt.IsViewOnce {
		text = "" // sent to be seen once: that it came is all that stays
	}
	m := message{ID: evt.Info.ID, Chat: chat, Alt: alt, FromMe: evt.Info.IsFromMe, At: evt.Info.Timestamp.UnixMilli(), Kind: kind, Text: text}
	if m.Name = d.nameOf(evt.Info.Chat); m.Name == "" && !m.FromMe {
		m.Name = evt.Info.PushName
	}
	return m, true
}

// content is what a person would see: the kind of message, and its words if it has any. An empty kind is not a message
// (a reaction, a vote, an edit, a key).
func content(m *waE2E.Message) (kind, text string) {
	switch {
	case m == nil:
		return "", ""
	case m.Conversation != nil:
		return "text", m.GetConversation()
	case m.ExtendedTextMessage != nil:
		return "text", m.ExtendedTextMessage.GetText()
	case m.ImageMessage != nil:
		return "image", m.ImageMessage.GetCaption()
	case m.VideoMessage != nil:
		return "video", m.VideoMessage.GetCaption()
	case m.PtvMessage != nil:
		return "video", ""
	case m.AudioMessage != nil:
		if m.AudioMessage.GetPTT() {
			return "voice", ""
		}
		return "audio", ""
	case m.DocumentMessage != nil:
		if caption := m.DocumentMessage.GetCaption(); caption != "" {
			return "document", caption
		}
		return "document", m.DocumentMessage.GetFileName()
	case m.StickerMessage != nil:
		return "sticker", ""
	case m.LocationMessage != nil:
		return "location", m.LocationMessage.GetName()
	case m.LiveLocationMessage != nil:
		return "location", ""
	case m.ContactMessage != nil:
		return "contact", m.ContactMessage.GetDisplayName()
	case m.ContactsArrayMessage != nil:
		return "contact", m.ContactsArrayMessage.GetDisplayName()
	case m.ButtonsResponseMessage != nil:
		return "text", m.ButtonsResponseMessage.GetSelectedDisplayText()
	case m.ListResponseMessage != nil:
		return "text", m.ListResponseMessage.GetTitle()
	case m.TemplateButtonReplyMessage != nil:
		return "text", m.TemplateButtonReplyMessage.GetSelectedDisplayText()
	}
	for _, poll := range []*waE2E.PollCreationMessage{m.PollCreationMessage, m.PollCreationMessageV2, m.PollCreationMessageV3, m.PollCreationMessageV5, m.PollCreationMessageV6} {
		if poll != nil {
			return "poll", poll.GetName()
		}
	}
	return "", ""
}

func readReceipt(evt *events.Receipt) (receipt, bool) {
	if evt.IsFromMe || !isPerson(evt.Chat.ToNonAD()) || len(evt.MessageIDs) == 0 {
		return receipt{}, false
	}
	r := receipt{IDs: evt.MessageIDs, At: evt.Timestamp.UnixMilli()}
	switch evt.Type {
	case types.ReceiptTypeDelivered:
		r.State = "delivered"
	case types.ReceiptTypeRead, types.ReceiptTypePlayed:
		r.State = "read"
	default:
		return receipt{}, false
	}
	return r, true
}

// readHistory keeps, of the history the phone sends after linking, who was talked to and when. The messages in it are
// dropped here and never reach the other side.
func readHistory(evt *events.HistorySync, d directory) []contact {
	var found []contact
	for _, c := range evt.Data.GetConversations() {
		jid, err := types.ParseJID(c.GetID())
		if err != nil {
			continue
		}
		other, _ := types.ParseJID(c.GetPnJID())
		if jid.Server != types.HiddenUserServer {
			other, _ = types.ParseJID(c.GetLidJID())
		}
		at := max(c.GetConversationTimestamp(), c.GetLastMsgTimestamp())
		chat, alt, ok := address(jid, other, d)
		if !ok || at == 0 {
			continue
		}
		name := d.nameOf(jid)
		for _, n := range []string{c.GetName(), c.GetDisplayName()} {
			if name == "" {
				name = n
			}
		}
		found = append(found, contact{Chat: chat, Alt: alt, Name: name, LastAt: time.Unix(int64(at), 0).UnixMilli()})
	}
	return found
}
