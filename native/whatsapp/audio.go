package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"io"
	"net/http"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
)

const (
	audioTimeout = 60 * time.Second
	maxAudio     = 5 << 20 // over half an hour of a voice message
	maxWave      = 64      // how many bars WhatsApp draws
)

// recording is a voice message or an audio file, as the other side keeps it. Ref says where it is and holds the keys that
// open it, sealed: only this program, with this session, can read it. So nothing about a message stays here.
type recording struct {
	Ref     []byte `json:"ref"`
	Seconds uint32 `json:"seconds"`
	Wave    []int  `json:"wave"` // 0 to 100, as the sender's phone heard it; may be empty
}

// sealer makes and reads refs. Its key comes from the session's own, so unlinking makes the refs useless.
func sealer(session []byte) cipher.AEAD {
	mac := hmac.New(sha256.New, session)
	mac.Write([]byte("zorel recordings"))
	block, err := aes.NewCipher(mac.Sum(nil))
	if err != nil {
		panic(err)
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		panic(err)
	}
	return aead
}

func readAudio(evt *events.Message, session []byte) *recording {
	audio := evt.Message.GetAudioMessage()
	if audio == nil || evt.IsViewOnce || audio.GetViewOnce() || audio.GetFileLength() > maxAudio {
		return nil
	}
	where, err := proto.Marshal(&waE2E.AudioMessage{DirectPath: audio.DirectPath, MediaKey: audio.MediaKey, FileSHA256: audio.FileSHA256, FileEncSHA256: audio.FileEncSHA256})
	if err != nil {
		return nil
	}
	r := recording{Ref: sealer(session).Seal(nil, nil, where, nil), Seconds: audio.GetSeconds(), Wave: []int{}}
	for _, bar := range audio.GetWaveform()[:min(maxWave, len(audio.GetWaveform()))] {
		r.Wave = append(r.Wave, int(min(bar, 100)))
	}
	return &r
}

func (s *session) audio(ref []byte) (any, error) {
	s.mu.Lock()
	key := s.device.AdvSecretKey
	s.mu.Unlock()
	where, err := sealer(key).Open(nil, nil, ref, nil)
	if err != nil {
		return nil, badRequest
	}
	audio := &waE2E.AudioMessage{}
	if proto.Unmarshal(where, audio) != nil {
		return nil, badRequest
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
