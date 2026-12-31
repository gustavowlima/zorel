package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
)

func answers(t *testing.T, input string, call func(string, json.RawMessage) (any, error)) []string {
	t.Helper()
	var out bytes.Buffer
	serve(strings.NewReader(input), newWriter(&out), call)
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	slices.Sort(lines) // requests run side by side
	return lines
}

func TestEveryRequestGetsOneAnswer(t *testing.T) {
	got := answers(t, `{"id":1,"method":"ok"}`+"\n"+`{"id":2,"method":"nothing"}`+"\n"+`{"id":3,"method":"known"}`+"\n", func(method string, _ json.RawMessage) (any, error) {
		switch method {
		case "ok":
			return map[string]int{"at": 5}, nil
		case "known":
			return nil, notConnected
		}
		return nil, nil
	})
	want := []string{`{"id":1,"result":{"at":5}}`, `{"id":2,"result":{}}`, `{"id":3,"error":{"message":"not_connected"}}`}
	if !slices.Equal(got, want) {
		t.Fatalf("got %q", got)
	}
}

func TestAnErrorsOwnTextNeverLeaves(t *testing.T) {
	got := answers(t, `{"id":1,"method":"a"}`+"\n"+`{"id":2,"method":"b"}`+"\n", func(method string, _ json.RawMessage) (any, error) {
		if method == "a" {
			return nil, errors.New("no session for 5511999990000")
		}
		panic("5511999990000")
	})
	want := []string{`{"id":1,"error":{"message":"failed"}}`, `{"id":2,"error":{"message":"failed"}}`}
	if !slices.Equal(got, want) {
		t.Fatalf("got %q", got)
	}
}

func TestLinesThatAreNoRequestAreSkipped(t *testing.T) {
	got := answers(t, "\nnot json\n{\"method\":\"x\"}\n{\"id\":7,\"method\":\"x\"}\n", func(string, json.RawMessage) (any, error) { return nil, nil })
	if !slices.Equal(got, []string{`{"id":7,"result":{}}`}) {
		t.Fatalf("got %q", got)
	}
}
