package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"sync"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types/events"
)

const (
	audioTimeout = 60 * time.Second
	maxAudio     = 5 << 20 // over half an hour of a voice message
	// shortcut: the last recordings of a number, in memory, so an old one or one from before a restart can't be fetched;
	// keep where they are in the session file when photos and files come
	maxKept = 200
)

// recordings remembers where the latest voice messages and audio files are, and the keys that open them. Those never
// leave this program.
type recordings struct {
	mu   sync.Mutex
	kept map[string]*waE2E.AudioMessage
	keys []string // oldest first
}

// Two contacts can use the same message id: a recording is its chat's.
func recordingKey(chat, id string) string { return chat + " " + id }

func (r *recordings) keep(m message, evt *events.Message) {
	audio := evt.Message.GetAudioMessage()
	if audio == nil || evt.IsViewOnce || audio.GetViewOnce() {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.kept == nil {
		r.kept = map[string]*waE2E.AudioMessage{}
	}
	key := recordingKey(m.Chat, m.ID)
	if r.kept[key] == nil {
		r.keys = append(r.keys, key)
	}
	r.kept[key] = audio
	if len(r.keys) > maxKept {
		delete(r.kept, r.keys[0])
		r.keys = r.keys[1:]
	}
}

func (r *recordings) find(chat, id string) *waE2E.AudioMessage {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.kept[recordingKey(chat, id)]
}

func (s *session) audio(chat, id string) (any, error) {
	audio := s.recordings.find(chat, id)
	if audio == nil || audio.GetFileLength() > maxAudio {
		return nil, failed
	}
	client, err := s.online()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.WithValue(context.Background(), limited{}, true), audioTimeout)
	defer cancel()
	data, err := client.Download(ctx, audio)
	if err != nil {
		return nil, failed
	}
	return map[string][]byte{"data": data}, nil // base64, as JSON has it
}

// limited marks a download of something a contact sent: the size they declared may be a lie, and whatsmeow reads it whole.
type limited struct{}

type limiter struct{ http.RoundTripper }

func (l limiter) RoundTrip(r *http.Request) (*http.Response, error) {
	res, err := l.RoundTripper.RoundTrip(r)
	if err == nil && r.Context().Value(limited{}) != nil {
		res.Body = &limitedBody{res.Body, maxAudio + 1024} // and what encrypting adds
	}
	return res, err
}

type limitedBody struct {
	io.ReadCloser
	left int
}

var errTooBig = errors.New("too big")

func (b *limitedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if b.left -= n; b.left < 0 {
		return 0, errTooBig
	}
	return n, err
}
