package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
)

func TestARecordingIsSealedForItsOwnSession(t *testing.T) {
	path, secret := "/v/t62.7117-24/1", []byte("the media key")
	heard := func(audio *waE2E.AudioMessage, once bool) *recording {
		return readAudio(&events.Message{Message: &waE2E.Message{AudioMessage: audio}, IsViewOnce: once}, []byte("session"))
	}
	r := heard(&waE2E.AudioMessage{DirectPath: &path, MediaKey: secret, Seconds: proto.Uint32(7), Waveform: append([]byte{0, 50, 200}, make([]byte, 100)...)}, false)
	if r == nil || r.Seconds != 7 || len(r.Wave) != maxWave || r.Wave[1] != 50 || r.Wave[2] != 100 {
		t.Fatalf("got %+v", r)
	}
	if bytes.Contains(r.Ref, secret) || bytes.Contains(r.Ref, []byte(path)) {
		t.Error("the ref can be read")
	}
	where, err := sealer([]byte("session")).Open(nil, nil, r.Ref, nil)
	audio := &waE2E.AudioMessage{}
	if err != nil || proto.Unmarshal(where, audio) != nil || audio.GetDirectPath() != path || !bytes.Equal(audio.MediaKey, secret) {
		t.Errorf("it doesn't open: %v", err)
	}
	if _, err := sealer([]byte("another")).Open(nil, nil, r.Ref, nil); err == nil {
		t.Error("another session opens it")
	}
	for name, r := range map[string]*recording{
		"a view-once message":   heard(&waE2E.AudioMessage{}, true),
		"a view-once recording": heard(&waE2E.AudioMessage{ViewOnce: proto.Bool(true)}, false),
		"a big one":             heard(&waE2E.AudioMessage{FileLength: proto.Uint64(maxAudio + 1)}, false),
		"none":                  heard(nil, false),
	} {
		if r != nil {
			t.Errorf("%s has a ref", name)
		}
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
