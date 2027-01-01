package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waAdv"
	"go.mau.fi/whatsmeow/types"
)

// Nothing here connects: a session that is not linked refuses before it would.

func open(t *testing.T, path string) *session {
	t.Helper()
	s, err := openSession(path, newWriter(io.Discard))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.close)
	return s
}

func TestTheSessionFileIsThePersonsAlone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "with space, 100% & #1", "n.db")
	open(t, path)
	files, err := filepath.Glob(path + "*")
	if err != nil || len(files) == 0 {
		t.Fatal("no session file where it was asked for")
	}
	if runtime.GOOS == "windows" {
		return
	}
	for _, file := range append(files, filepath.Dir(path)) {
		info, err := os.Stat(file)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm()&0o077 != 0 {
			t.Errorf("%s can be read by others: %v", filepath.Base(file), info.Mode())
		}
	}
}

func TestBeforeLinking(t *testing.T) {
	s := open(t, filepath.Join(t.TempDir(), "n.db"))
	if s.linked() {
		t.Fatal("a new session is linked")
	}
	for _, c := range []struct {
		method, params string
		want           error
	}{
		{"connect", `{}`, notLinked},
		{"connect", `{"link":"yes"}`, badRequest},
		{"send", `{"chat":"5511@s.whatsapp.net","id":"A","text":"oi"}`, notConnected},
		{"send", `{"chat":"5511@s.whatsapp.net","id":"A","text":" "}`, badRequest},
		{"send", `{"chat":"5511@s.whatsapp.net","text":"oi"}`, badRequest},
		{"send", `{"chat":"1-2@g.us","id":"A","text":"oi"}`, badRequest},
		{"send", `{"chat":"status@broadcast","id":"A","text":"oi"}`, badRequest},
		{"send", `{"chat":"5511:3@s.whatsapp.net","id":"A","text":"oi"}`, badRequest},
		{"typing", `{"chat":"5511@s.whatsapp.net","on":true}`, notConnected},
		{"typing", `{"chat":"nobody"}`, badRequest},
		{"audio", `{"chat":"5511@s.whatsapp.net"}`, badRequest},
		{"audio", `{"chat":"5511@s.whatsapp.net","id":"A"}`, failed},
		{"dance", `{}`, badRequest},
	} {
		if _, err := s.call(c.method, json.RawMessage(c.params)); err != c.want {
			t.Errorf("%s %s: got %v", c.method, c.params, err)
		}
	}
	if got, err := s.call("contacts", nil); err != nil || len(got.([]contact)) != 0 {
		t.Errorf("contacts: got %v %v", got, err)
	}
	if got, err := s.call("logout", nil); err != nil || got.(map[string]bool)["told"] {
		t.Errorf("logout: got %v %v", got, err)
	}
}

func TestContactsAreTheAddressBook(t *testing.T) {
	s := open(t, filepath.Join(t.TempDir(), "n.db"))
	ctx := context.Background()
	me := jid("100:1@s.whatsapp.net")
	s.device.ID = &me
	s.device.LID = jid("900:1@lid")
	s.device.Account = &waAdv.ADVSignedDeviceIdentity{
		Details: []byte{}, AccountSignature: make([]byte, 64), AccountSignatureKey: make([]byte, 32), DeviceSignature: make([]byte, 64),
	}
	if err := s.device.Save(ctx); err != nil {
		t.Fatal(err)
	}
	put := func(user types.JID, full, push string) {
		if full != "" {
			if err := s.device.Contacts.PutContactName(ctx, user, full, ""); err != nil {
				t.Fatal(err)
			}
		}
		if push != "" {
			if _, _, err := s.device.Contacts.PutPushName(ctx, user, push); err != nil {
				t.Fatal(err)
			}
		}
	}
	put(jid("5511@s.whatsapp.net"), "Maria", "mari")
	put(jid("5522@s.whatsapp.net"), "", "a stranger")
	put(jid("100@s.whatsapp.net"), "Me", "")
	got, err := s.contacts()
	if err != nil || fmt.Sprint(got) != fmt.Sprint([]contact{{Chat: "5511@s.whatsapp.net", Name: "Maria"}}) {
		t.Fatalf("got %+v %v", got, err)
	}
}

func TestSendCode(t *testing.T) {
	for _, c := range []struct {
		err  error
		want code
	}{
		{whatsmeow.ErrNotConnected, notConnected},
		{fmt.Errorf("%w 463", whatsmeow.ErrServerReturnedError), refused},
		{whatsmeow.ErrMessageTimedOut, unconfirmed},
		{context.DeadlineExceeded, unconfirmed},
		{errors.New("something new"), unconfirmed},
	} {
		if got := sendCode(c.err); got != c.want {
			t.Errorf("%v: got %v", c.err, got)
		}
	}
}

func TestOnlyTheLiveConnectionEndsTheSession(t *testing.T) {
	var out bytes.Buffer
	s := open(t, filepath.Join(t.TempDir(), "n.db"))
	s.out = newWriter(&out)
	old, now := whatsmeow.NewClient(s.device, nil), whatsmeow.NewClient(s.device, nil)
	s.client = now
	s.end(old, "replaced")
	if s.client != now || out.Len() != 0 {
		t.Fatal("an old connection ended the new one")
	}
	s.end(now, "replaced")
	s.end(now, "connect_failed")
	if s.client != nil || out.String() != `{"method":"disconnected","params":{"reason":"replaced","retrying":false}}`+"\n" {
		t.Fatalf("got %s", out.String())
	}
}
