package main

import (
	"encoding/json"
	"testing"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waHistorySync"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
)

type book struct {
	phones map[string]string // hidden id → phone
	names  map[string]string
}

func (b book) phoneOf(lid types.JID) types.JID {
	if phone := b.phones[lid.User]; phone != "" {
		return types.NewJID(phone, types.DefaultUserServer)
	}
	return types.JID{}
}
func (b book) nameOf(jid types.JID) string { return b.names[jid.User] }
func (b book) isMe(jid types.JID) bool     { return jid.User == "100" || jid.User == "900" }

func jid(s string) types.JID {
	j, err := types.ParseJID(s)
	if err != nil {
		panic(err)
	}
	return j
}

func TestAddress(t *testing.T) {
	known := book{phones: map[string]string{"77": "5511"}}
	for _, c := range []struct {
		name, jid, other, chat, alt string
		ok                          bool
	}{
		{"a phone", "5511@s.whatsapp.net", "", "5511@s.whatsapp.net", "", true},
		{"a phone's device", "5511:12@s.whatsapp.net", "", "5511@s.whatsapp.net", "", true},
		{"a phone with its hidden id", "5511@s.whatsapp.net", "77@lid", "5511@s.whatsapp.net", "77@lid", true},
		{"a hidden id with its phone", "88@lid", "5522@s.whatsapp.net", "5522@s.whatsapp.net", "88@lid", true},
		{"a hidden id met before", "77@lid", "", "5511@s.whatsapp.net", "77@lid", true},
		{"a hidden id alone", "88@lid", "", "88@lid", "", true},
		{"a group", "123-456@g.us", "", "", "", false},
		{"a group with a new id", "120363000000000000@g.us", "", "", "", false},
		{"status", "status@broadcast", "", "", "", false},
		{"a channel", "123@newsletter", "", "", "", false},
		{"a bot", "123@bot", "", "", "", false},
		{"WhatsApp itself", "0@s.whatsapp.net", "", "", "", false},
		{"the chat with oneself", "100@s.whatsapp.net", "", "", "", false},
		{"oneself by hidden id", "900@lid", "", "", "", false},
	} {
		other := types.JID{}
		if c.other != "" {
			other = jid(c.other)
		}
		chat, alt, ok := address(jid(c.jid), other, known)
		if chat != c.chat || alt != c.alt || ok != c.ok {
			t.Errorf("%s: got %q %q %v", c.name, chat, alt, ok)
		}
	}
}

func incoming(m *waE2E.Message) *events.Message {
	return &events.Message{
		Info: types.MessageInfo{
			MessageSource: types.MessageSource{Chat: jid("5511@s.whatsapp.net"), Sender: jid("5511@s.whatsapp.net")},
			ID:            "ABC", PushName: "mari", Timestamp: time.Unix(1700000000, 0),
		},
		Message: m,
	}
}

func TestReadMessage(t *testing.T) {
	m, ok := readMessage(incoming(&waE2E.Message{Conversation: proto.String("oi")}), book{})
	if want := (message{ID: "ABC", Chat: "5511@s.whatsapp.net", At: 1700000000000, Kind: "text", Text: "oi", Name: "mari"}); !ok || m != want {
		t.Fatalf("got %+v", m)
	}
	m, _ = readMessage(incoming(&waE2E.Message{Conversation: proto.String("oi")}), book{names: map[string]string{"5511": "Maria Souza"}})
	if m.Name != "Maria Souza" {
		t.Errorf("the saved name comes first, got %q", m.Name)
	}

	mine := incoming(&waE2E.Message{Conversation: proto.String("já vou")})
	mine.Info.IsFromMe, mine.Info.PushName = true, "me"
	mine.Info.Chat, mine.Info.RecipientAlt = jid("77@lid"), jid("5511@s.whatsapp.net")
	if m, ok = readMessage(mine, book{}); !ok || !m.FromMe || m.Chat != "5511@s.whatsapp.net" || m.Alt != "77@lid" || m.Name != "" {
		t.Errorf("the person's own message: got %+v", m)
	}

	once := incoming(&waE2E.Message{ImageMessage: &waE2E.ImageMessage{Caption: proto.String("secret")}})
	once.IsViewOnce = true
	if m, ok = readMessage(once, book{}); !ok || m.Kind != "image" || m.Text != "" {
		t.Errorf("view once: got %+v", m)
	}

	edit := incoming(&waE2E.Message{Conversation: proto.String("oi!")})
	edit.IsEdit = true
	if _, ok = readMessage(edit, book{}); ok {
		t.Error("an edit is not a new message")
	}
}

func TestContent(t *testing.T) {
	for _, c := range []struct {
		name string
		m    *waE2E.Message
		kind string
		text string
	}{
		{"nothing", nil, "", ""},
		{"text with a link", &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String("a")}}, "text", "a"},
		{"photo", &waE2E.Message{ImageMessage: &waE2E.ImageMessage{Caption: proto.String("b")}}, "image", "b"},
		{"voice", &waE2E.Message{AudioMessage: &waE2E.AudioMessage{PTT: proto.Bool(true)}}, "voice", ""},
		{"song", &waE2E.Message{AudioMessage: &waE2E.AudioMessage{}}, "audio", ""},
		{"file", &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{FileName: proto.String("c.pdf")}}, "document", "c.pdf"},
		{"poll", &waE2E.Message{PollCreationMessageV3: &waE2E.PollCreationMessage{Name: proto.String("d")}}, "poll", "d"},
		{"reaction", &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Text: proto.String("👍")}}, "", ""},
		{"deletion", &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{}}, "", ""},
	} {
		if kind, text := content(c.m); kind != c.kind || text != c.text {
			t.Errorf("%s: got %q %q", c.name, kind, text)
		}
	}
}

func TestReadReceipt(t *testing.T) {
	from := types.MessageSource{Chat: jid("5511@s.whatsapp.net")}
	at := time.Unix(1700000000, 0)
	for kind, state := range map[types.ReceiptType]string{
		types.ReceiptTypeDelivered: "delivered", types.ReceiptTypeRead: "read", types.ReceiptTypePlayed: "read",
		types.ReceiptTypeSender: "", types.ReceiptTypeRetry: "", types.ReceiptTypeReadSelf: "",
	} {
		r, ok := readReceipt(&events.Receipt{MessageSource: from, MessageIDs: []string{"A"}, Timestamp: at, Type: kind})
		if ok != (state != "") || r.State != state {
			t.Errorf("%q: got %+v %v", kind, r, ok)
		}
	}
	group := types.MessageSource{Chat: jid("1-2@g.us"), IsGroup: true}
	if _, ok := readReceipt(&events.Receipt{MessageSource: group, MessageIDs: []string{"A"}, Type: types.ReceiptTypeRead}); ok {
		t.Error("a group's receipt came through")
	}
}

func TestHistoryGivesNoMessage(t *testing.T) {
	got := readHistory(&events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{
		{ID: proto.String("5511@s.whatsapp.net"), Name: proto.String("Maria"), ConversationTimestamp: proto.Uint64(1700000000),
			Messages: []*waHistorySync.HistorySyncMsg{{}}},
		{ID: proto.String("88@lid"), PnJID: proto.String("5522@s.whatsapp.net"), LastMsgTimestamp: proto.Uint64(1700000001)},
		{ID: proto.String("5533@s.whatsapp.net")}, // never talked to
		{ID: proto.String("1-2@g.us"), Name: proto.String("Family"), ConversationTimestamp: proto.Uint64(1700000000)},
	}}}, book{})
	out, _ := json.Marshal(got)
	want := `[{"chat":"5511@s.whatsapp.net","name":"Maria","lastAt":1700000000000},{"chat":"5522@s.whatsapp.net","alt":"88@lid","lastAt":1700000001000}]`
	if string(out) != want {
		t.Fatalf("got %s", out)
	}
}
