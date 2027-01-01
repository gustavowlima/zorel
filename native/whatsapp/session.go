package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"
	_ "modernc.org/sqlite"
)

const (
	sendTimeout   = 60 * time.Second
	logoutTimeout = 15 * time.Second
	quickTimeout  = 10 * time.Second
)

// session is one linked number: the file with its keys, and the connection while there is one.
type session struct {
	out       *writer
	container *sqlstore.Container

	mu     sync.Mutex // connecting, signing out and dropping a connection never overlap
	device *store.Device
	client *whatsmeow.Client // nil: nobody asked to connect, or it ended for good

	recordings recordings
}

func openSession(path string, out *writer) (*session, error) {
	db, err := openFile(path)
	if err != nil {
		return nil, err
	}
	// whatsmeow logs phone numbers and message ids: it gets no logger, here and in the client.
	container := sqlstore.NewWithDB(db, "sqlite3", waLog.Noop)
	s := &session{out: out, container: container}
	ctx := context.Background()
	if err = container.Upgrade(ctx); err == nil {
		s.device, err = container.GetFirstDevice(ctx)
	}
	if err != nil {
		_ = container.Close()
		return nil, err
	}
	return s, nil
}

// openFile makes the session file before SQLite does, so it is the person's alone from its first byte.
func openFile(path string) (*sql.DB, error) {
	path, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	privateFiles()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	_ = file.Close()
	if err := os.Chmod(path, 0o600); err != nil {
		return nil, err
	}
	slashed := filepath.ToSlash(path)
	if !strings.HasPrefix(slashed, "/") {
		slashed = "/" + slashed // C:/… on Windows
	}
	const pragmas = "?_pragma=foreign_keys(1)&_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_txlock=immediate"
	return sql.Open("sqlite", "file://"+(&url.URL{Path: slashed}).EscapedPath()+pragmas)
}

func (s *session) linked() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.device.ID != nil
}

func (s *session) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.dropLocked()
	_ = s.container.Close()
}

func (s *session) dropLocked() {
	if s.client != nil {
		s.client.RemoveEventHandlers()
		s.client.Disconnect()
		s.client = nil
	}
}

func (s *session) call(method string, params json.RawMessage) (any, error) {
	switch method {
	case "connect":
		var p struct {
			Link bool `json:"link"`
		}
		if !read(params, &p) {
			return nil, badRequest
		}
		return nil, s.connect(p.Link)
	case "logout":
		return s.logout()
	case "send":
		var p struct {
			Chat string `json:"chat"`
			ID   string `json:"id"`
			Text string `json:"text"`
		}
		to, ok := types.JID{}, read(params, &p)
		if ok {
			to, ok = parseChat(p.Chat)
		}
		if !ok || p.ID == "" || strings.TrimSpace(p.Text) == "" {
			return nil, badRequest
		}
		return s.send(to, p.ID, p.Text)
	case "typing":
		var p struct {
			Chat string `json:"chat"`
			On   bool   `json:"on"`
		}
		to, ok := types.JID{}, read(params, &p)
		if ok {
			to, ok = parseChat(p.Chat)
		}
		if !ok {
			return nil, badRequest
		}
		return nil, s.typing(to, p.On)
	case "audio":
		var p struct {
			Chat string `json:"chat"`
			ID   string `json:"id"`
		}
		if !read(params, &p) || p.Chat == "" || p.ID == "" {
			return nil, badRequest
		}
		return s.audio(p.Chat, p.ID)
	case "contacts":
		return s.contacts()
	}
	return nil, badRequest
}

func read(params json.RawMessage, into any) bool {
	return len(params) == 0 || json.Unmarshal(params, into) == nil
}

func parseChat(chat string) (types.JID, bool) {
	jid, err := types.ParseJID(chat)
	return jid, err == nil && jid.Device == 0 && isPerson(jid)
}

func (s *session) connect(link bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.client != nil {
		return nil
	}
	if s.device.Deleted {
		s.device = s.container.NewDevice()
	}
	linked := s.device.ID != nil
	if !linked && !link {
		return notLinked
	}
	client := whatsmeow.NewClient(s.device, waLog.Noop)
	client.InitialAutoReconnect = linked
	// A message is confirmed to WhatsApp only once it was written out: if this program dies first, it comes again.
	client.SynchronousAck = true
	// The address book arrives in pieces after linking, often later than the conversations it names.
	client.EmitAppStateEventsOnFullSync = true
	client.SetMediaHTTPClient(&http.Client{Transport: limiter{http.DefaultTransport.(*http.Transport).Clone()}})
	client.AddEventHandler(func(evt any) { s.handle(client, evt) })

	var codes <-chan whatsmeow.QRChannelItem
	if !linked {
		var err error
		if codes, err = client.GetQRChannel(context.Background()); err != nil {
			return failed
		}
	}
	if err := client.Connect(); err != nil {
		client.RemoveEventHandlers()
		client.Disconnect()
		return notConnected
	}
	s.client = client
	if codes != nil {
		go s.link(client, codes)
	}
	return nil
}

// link passes QR codes on until the phone reads one. whatsmeow connects again by itself after that.
func (s *session) link(client *whatsmeow.Client, codes <-chan whatsmeow.QRChannelItem) {
	for item := range codes {
		switch item.Event {
		case whatsmeow.QRChannelEventCode:
			s.out.event("qr", qr{Code: item.Code, Expires: time.Now().Add(item.Timeout).UnixMilli()})
		case whatsmeow.QRChannelSuccess.Event:
			return
		case whatsmeow.QRChannelTimeout.Event:
			s.end(client, "qr_timeout")
			return
		case whatsmeow.QRChannelClientOutdated.Event:
			s.end(client, "client_outdated")
			return
		case whatsmeow.QRChannelEventPasskeyRequest:
			s.end(client, "passkey_needed") // only a browser can answer it
			return
		case whatsmeow.QRChannelScannedWithoutMultidevice.Event:
			// The phone must allow linked devices first; the codes keep coming.
		default:
			s.end(client, "pair_failed")
			return
		}
	}
}

// end stops a connection that will not come back by itself, and says why. Only the first reason counts.
func (s *session) end(client *whatsmeow.Client, reason string) {
	s.mu.Lock()
	current := s.client == client
	if current {
		s.dropLocked()
		if reason == "logged_out" {
			_ = client.Store.Delete(context.Background()) // whatsmeow does it too, maybe after the next connect
		}
	}
	s.mu.Unlock()
	if current {
		s.out.event("disconnected", disconnected{Reason: reason})
	}
}

func (s *session) logout() (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	told := false // whether the phone's list of linked devices no longer shows this one
	if s.client != nil && s.client.IsLoggedIn() {
		ctx, cancel := context.WithTimeout(context.Background(), logoutTimeout)
		told = s.client.Logout(ctx) == nil
		cancel()
	}
	s.dropLocked()
	if s.device.ID != nil {
		if s.device.Delete(context.Background()) != nil {
			return nil, failed
		}
	}
	return map[string]bool{"told": told}, nil
}

// online is the connection if a message could leave through it now.
func (s *session) online() (*whatsmeow.Client, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.client == nil || !s.client.IsLoggedIn() {
		return nil, notConnected
	}
	return s.client, nil
}

func (s *session) send(to types.JID, id, text string) (any, error) {
	client, err := s.online()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), sendTimeout)
	defer cancel()
	sent, err := client.SendMessage(ctx, to, &waE2E.Message{Conversation: proto.String(text)}, whatsmeow.SendRequestExtra{ID: id})
	if err != nil {
		return nil, sendCode(err)
	}
	return map[string]int64{"at": sent.Timestamp.UnixMilli()}, nil
}

// sendCode says whether a failed send surely stayed here. When it can't tell, it says so: a message sent twice is worse
// than one a person has to look at.
func sendCode(err error) code {
	switch {
	case errors.Is(err, whatsmeow.ErrNotConnected), errors.Is(err, whatsmeow.ErrNotLoggedIn):
		return notConnected
	case errors.Is(err, whatsmeow.ErrServerReturnedError), errors.Is(err, whatsmeow.ErrRecipientNotOnWhatsApp):
		return refused
	}
	return unconfirmed
}

func (s *session) typing(to types.JID, on bool) error {
	client, err := s.online()
	if err != nil {
		return err
	}
	state := types.ChatPresencePaused
	if on {
		state = types.ChatPresenceComposing
	}
	ctx, cancel := context.WithTimeout(context.Background(), quickTimeout)
	defer cancel()
	if client.SendChatPresence(ctx, to, state, types.ChatPresenceMediaText) != nil {
		return failed
	}
	return nil
}

// contacts is the phone's address book: people the person saved, not everyone who ever wrote.
func (s *session) contacts() (any, error) {
	s.mu.Lock()
	device := s.device
	s.mu.Unlock()
	found := []contact{}
	if device.ID == nil {
		return found, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), quickTimeout)
	defer cancel()
	all, err := device.Contacts.GetAllContacts(ctx)
	if err != nil {
		return nil, failed
	}
	d := people{device}
	seen := map[string]bool{}
	for jid, info := range all {
		name := savedName(info)
		chat, alt, ok := address(jid, types.JID{}, d)
		if name == "" || !ok || seen[chat] {
			continue
		}
		seen[chat] = true
		found = append(found, contact{Chat: chat, Alt: alt, Name: name})
	}
	return found, nil
}

func (s *session) handle(client *whatsmeow.Client, evt any) {
	// A message that breaks the reader must not take the connection down with it, nor print what it held.
	defer func() { _ = recover() }()
	d := people{client.Store}
	switch evt := evt.(type) {
	case *events.Message:
		if m, ok := readMessage(evt, d); ok {
			s.recordings.keep(m, evt)
			s.out.event("message", m)
		}
	case *events.Receipt:
		if r, ok := readReceipt(evt); ok {
			s.out.event("receipt", r)
		}
	case *events.HistorySync:
		for _, c := range readHistory(evt, d) {
			s.out.event("contact", c)
		}
	case *events.Contact:
		name := evt.Action.GetFullName()
		if name == "" {
			name = evt.Action.GetFirstName()
		}
		if chat, alt, ok := address(evt.JID, types.JID{}, d); ok && name != "" {
			s.out.event("contact", contact{Chat: chat, Alt: alt, Name: name})
		}
	case *events.Connected:
		if id := client.Store.ID; id != nil {
			s.out.event("connected", connected{Phone: id.User})
		}
	case *events.Disconnected:
		if client.Store.ID != nil { // while linking, the QR codes' own end says it
			s.out.event("disconnected", disconnected{Reason: "network", Retrying: true})
		}
	// These come on whatsmeow's own goroutines or its queue; ending waits for that queue, so it can't run on it.
	case *events.LoggedOut:
		go s.end(client, "logged_out")
	case *events.StreamReplaced:
		go s.end(client, "replaced")
	case *events.TemporaryBan:
		go s.end(client, "temp_banned")
	case *events.ClientOutdated:
		if client.Store.ID != nil {
			go s.end(client, "client_outdated")
		}
	case *events.ConnectFailure:
		go s.end(client, "connect_failed")
	}
}

// people is a device's own knowledge of its contacts.
type people struct{ device *store.Device }

func (p people) phoneOf(lid types.JID) types.JID {
	ctx, cancel := context.WithTimeout(context.Background(), quickTimeout)
	defer cancel()
	phone, err := p.device.LIDs.GetPNForLID(ctx, lid)
	if err != nil {
		return types.JID{}
	}
	return phone.ToNonAD()
}

func (p people) nameOf(jid types.JID) string {
	ctx, cancel := context.WithTimeout(context.Background(), quickTimeout)
	defer cancel()
	jid = jid.ToNonAD()
	info, err := p.device.Contacts.GetContact(ctx, jid)
	if name := savedName(info); err == nil && name != "" {
		return name
	}
	if jid.Server != types.HiddenUserServer {
		return ""
	}
	if phone := p.phoneOf(jid); !phone.IsEmpty() {
		if info, err := p.device.Contacts.GetContact(ctx, phone); err == nil {
			return savedName(info)
		}
	}
	return ""
}

func (p people) isMe(jid types.JID) bool {
	if p.device.ID == nil {
		return false
	}
	return jid.User == p.device.ID.User && jid.Server == p.device.ID.Server ||
		jid.User == p.device.LID.User && jid.Server == types.HiddenUserServer
}

func savedName(info types.ContactInfo) string {
	if info.FullName != "" {
		return info.FullName
	}
	return info.FirstName
}

func init() {
	// What the phone shows in its list of linked devices.
	store.DeviceProps.Os = proto.String("Zorel")
	store.DeviceProps.PlatformType = waCompanionReg.DeviceProps_DESKTOP.Enum()
}
