package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
)

func TestTheLatestRecordingsAreKept(t *testing.T) {
	var r recordings
	said := func(chat, id string, audio *waE2E.AudioMessage, once bool) {
		r.keep(message{Chat: chat, ID: id}, &events.Message{Message: &waE2E.Message{AudioMessage: audio}, IsViewOnce: once})
	}
	one, two := &waE2E.AudioMessage{}, &waE2E.AudioMessage{}
	said("5511", "A", one, false)
	said("5522", "A", two, false) // another contact with the same id
	said("5511", "B", &waE2E.AudioMessage{}, true)
	said("5511", "C", &waE2E.AudioMessage{ViewOnce: proto.Bool(true)}, false)
	said("5511", "D", nil, false)
	if r.find("5511", "A") != one || r.find("5522", "A") != two {
		t.Error("a recording is not its chat's")
	}
	for _, id := range []string{"B", "C", "D"} {
		if r.find("5511", id) != nil {
			t.Errorf("%s was kept", id)
		}
	}
	for i := range maxKept {
		said("5533", fmt.Sprint(i), one, false)
		said("5533", fmt.Sprint(i), one, false) // it came again
	}
	if r.find("5511", "A") != nil || r.find("5533", "0") == nil || len(r.kept) != maxKept || len(r.keys) != maxKept {
		t.Errorf("%d kept", len(r.kept))
	}
}

func TestARecordingBiggerThanItSaidIsCutOff(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(make([]byte, maxAudio+2048))
	}))
	defer server.Close()
	client := http.Client{Transport: limiter{http.DefaultTransport}}
	get := func(ctx context.Context) (int, error) {
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, server.URL, nil)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		return len(data), err
	}
	if _, err := get(context.WithValue(context.Background(), limited{}, true)); !errors.Is(err, errTooBig) {
		t.Errorf("got %v", err)
	}
	if n, err := get(context.Background()); err != nil || n != maxAudio+2048 { // the phone's own history can be big
		t.Errorf("got %d, %v", n, err)
	}
}
